import io
import re
import sqlite3
import tempfile
import unicodedata
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

from flask import Flask, jsonify, request, send_file, send_from_directory

import db
import elix_scraper
import signsuisse_scraper
import srs

BASE_DIR = Path(__file__).parent
VIDEO_DIR = BASE_DIR / "media" / "videos"
VIDEO_DIR.mkdir(parents=True, exist_ok=True)

app = Flask(__name__, static_folder="static", static_url_path="")
db.init_db()

# Dictionaries the app can search. Each scraper's search_word() returns
# {"word", "url", "meanings", "suggestions"}.
SOURCES = {
    "elix": elix_scraper.search_word,
    "signsuisse": signsuisse_scraper.search_word,
}
SOURCE_LABELS = {"elix": "Elix", "signsuisse": "SignSuisse"}
# Only download videos from the dictionaries above. Elix serves its pages
# from dico.elix-lsf.fr but its videos from an OVH object-storage bucket.
VIDEO_HOSTS = {
    "dico.elix-lsf.fr",
    "elix-lsf.s3.rbx.io.cloud.ovh.net",
    "www.sgb-fss.ch",
}


def slugify(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    text = re.sub(r"[^a-zA-Z0-9]+", "-", text).strip("-").lower()
    return text or "mot"


@app.get("/")
def index():
    return app.send_static_file("index.html")


@app.get("/api/search")
def api_search():
    word = request.args.get("q", "").strip()
    if not word:
        return jsonify({"error": "missing query"}), 400
    source = request.args.get("source", "elix")
    if signsuisse_scraper.is_entry_url(word):
        source = "signsuisse"  # a pasted SignSuisse link only makes sense there
    if source == "all":
        sources = list(SOURCES)
    elif source in SOURCES:
        sources = [source]
    else:
        return jsonify({"error": "source must be one of elix/signsuisse/all"}), 400

    result = {"word": word, "meanings": [], "suggestions": [], "errors": {}}
    for name in sources:
        try:
            part = SOURCES[name](word)
        except Exception as exc:  # noqa: BLE001 - surface scrape failures to the UI
            result["errors"][name] = str(exc)
            continue
        for meaning in part["meanings"]:
            meaning["source"] = name
            result["meanings"].append(meaning)
        for suggestion in part["suggestions"]:
            if suggestion not in result["suggestions"]:
                result["suggestions"].append(suggestion)
    if len(result["errors"]) == len(sources):
        message = " ; ".join(f"{SOURCE_LABELS[n]} : {e}" for n, e in result["errors"].items())
        return jsonify({"error": message}), 502

    all_urls = {u for m in result["meanings"] for u in m["video_urls"]}
    saved = {}
    if all_urls:
        conn = db.get_conn()
        try:
            placeholders = ",".join("?" for _ in all_urls)
            rows = conn.execute(
                f"SELECT id, video_url FROM cards WHERE video_url IN ({placeholders})",
                tuple(all_urls),
            ).fetchall()
            saved = {r["video_url"]: r["id"] for r in rows}
        finally:
            conn.close()
    result["saved"] = saved
    return jsonify(result)


@app.post("/api/cards")
def api_create_card():
    data = request.get_json(force=True)
    word = (data.get("word") or "").strip()
    video_url = (data.get("video_url") or "").strip()
    definition = (data.get("definition") or "").strip()
    part_of_speech = (data.get("part_of_speech") or "").strip()
    source_url = (data.get("source_url") or "").strip()
    tags = db.clean_tags(data.get("tags"))

    if not word or not video_url:
        return jsonify({"error": "word and video_url are required"}), 400
    parsed = urlparse(video_url)
    if parsed.scheme != "https" or parsed.hostname not in VIDEO_HOSTS:
        return jsonify({"error": "video_url must come from a supported dictionary"}), 400

    conn = db.get_conn()
    try:
        existing = conn.execute(
            "SELECT id FROM cards WHERE video_url = ?", (video_url,)
        ).fetchone()
        if existing:
            return jsonify({"error": "This video is already saved as a flashcard", "id": existing["id"]}), 409

        slug = slugify(word)
        # Pick the first free number: counting existing cards isn't enough,
        # since deleting one can leave a gap and we'd overwrite another video.
        n = 1
        while (VIDEO_DIR / f"{slug}-{n}.mp4").exists():
            n += 1
        filename = f"{slug}-{n}.mp4"
        dest_path = VIDEO_DIR / filename

        elix_scraper.download_video(video_url, str(dest_path))

        now = srs.now_iso()
        cur = conn.execute(
            """
            INSERT INTO cards (word, part_of_speech, definition, source_url, video_url, video_path, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (word, part_of_speech, definition, source_url, video_url, f"videos/{filename}", now),
        )
        card_id = cur.lastrowid
        db.set_card_tags(conn, card_id, tags)
        for mode in db.MODES:
            conn.execute(
                "INSERT INTO progress (card_id, mode, due_at) VALUES (?, ?, ?)",
                (card_id, mode, now),
            )
        conn.commit()
        card = conn.execute("SELECT * FROM cards WHERE id = ?", (card_id,)).fetchone()
        return jsonify(deck_card_to_dict(conn, card)), 201
    finally:
        conn.close()


@app.get("/api/cards")
def api_list_cards():
    conn = db.get_conn()
    try:
        rows = conn.execute("SELECT * FROM cards ORDER BY created_at DESC").fetchall()
        tags = db.tags_by_card(conn)
        return jsonify([deck_card_to_dict(conn, r, tags.get(r["id"], [])) for r in rows])
    finally:
        conn.close()


@app.put("/api/cards/<int:card_id>/tags")
def api_set_card_tags(card_id: int):
    data = request.get_json(force=True)
    if not isinstance(data.get("tags"), list):
        return jsonify({"error": "tags must be a list"}), 400
    conn = db.get_conn()
    try:
        card = conn.execute("SELECT * FROM cards WHERE id = ?", (card_id,)).fetchone()
        if not card:
            return jsonify({"error": "not found"}), 404
        db.set_card_tags(conn, card_id, db.clean_tags(data["tags"]))
        conn.commit()
        return jsonify(deck_card_to_dict(conn, card))
    finally:
        conn.close()


@app.get("/api/tags")
def api_list_tags():
    """All tags in use, with how many cards carry each."""
    conn = db.get_conn()
    try:
        rows = conn.execute(
            """
            SELECT MIN(tag) AS name, COUNT(*) AS count FROM card_tags
            GROUP BY tag COLLATE NOCASE ORDER BY name COLLATE NOCASE
            """
        ).fetchall()
        return jsonify([dict(r) for r in rows])
    finally:
        conn.close()


@app.delete("/api/cards/<int:card_id>")
def api_delete_card(card_id: int):
    conn = db.get_conn()
    try:
        row = conn.execute("SELECT * FROM cards WHERE id = ?", (card_id,)).fetchone()
        if not row:
            return jsonify({"error": "not found"}), 404
        video_file = BASE_DIR / "media" / row["video_path"]
        conn.execute("DELETE FROM cards WHERE id = ?", (card_id,))
        conn.commit()
        if video_file.exists():
            video_file.unlink()
        return jsonify({"ok": True})
    finally:
        conn.close()


@app.get("/api/review/next")
def api_review_next():
    mode = request.args.get("mode", "recognize")
    if mode not in db.MODES:
        return jsonify({"error": "mode must be one of recognize/produce"}), 400
    # Optional: only review cards carrying this tag.
    tag = request.args.get("tag", "").strip()
    tag_filter = ""
    tag_params: tuple = ()
    if tag:
        tag_filter = "AND EXISTS (SELECT 1 FROM card_tags t WHERE t.card_id = progress.card_id AND t.tag = ?)"
        tag_params = (tag,)

    conn = db.get_conn()
    try:
        now = srs.now_iso()
        row = conn.execute(
            f"""
            SELECT cards.*, progress.ease_factor, progress.interval_days, progress.repetitions,
                   progress.lapses, progress.due_at, progress.last_reviewed_at
            FROM cards JOIN progress ON progress.card_id = cards.id
            WHERE progress.mode = ? AND progress.due_at <= ? {tag_filter}
            ORDER BY progress.due_at ASC LIMIT 1
            """,
            (mode, now, *tag_params),
        ).fetchone()
        if not row:
            next_due = conn.execute(
                f"SELECT due_at FROM progress WHERE mode = ? {tag_filter} ORDER BY due_at ASC LIMIT 1",
                (mode, *tag_params),
            ).fetchone()
            return jsonify({"card": None, "next_due_at": next_due["due_at"] if next_due else None})
        card = review_card_to_dict(row)
        card["tags"] = db.tags_by_card(conn, [row["id"]]).get(row["id"], [])
        return jsonify({"card": card, "next_due_at": None})
    finally:
        conn.close()


@app.post("/api/review/<int:card_id>")
def api_review_submit(card_id: int):
    data = request.get_json(force=True)
    grade = data.get("grade")
    mode = data.get("mode", "recognize")
    if grade not in srs.GRADE_QUALITY:
        return jsonify({"error": "grade must be one of again/hard/good/easy"}), 400
    if mode not in db.MODES:
        return jsonify({"error": "mode must be one of recognize/produce"}), 400

    conn = db.get_conn()
    try:
        row = conn.execute(
            "SELECT * FROM progress WHERE card_id = ? AND mode = ?", (card_id, mode)
        ).fetchone()
        if not row:
            return jsonify({"error": "not found"}), 404

        result = srs.schedule(grade, row["ease_factor"], row["interval_days"], row["repetitions"])
        conn.execute(
            """
            UPDATE progress SET ease_factor=?, interval_days=?, repetitions=?, due_at=?,
                                 last_reviewed_at=?, lapses = lapses + ?
            WHERE card_id=? AND mode=?
            """,
            (
                result["ease_factor"],
                result["interval_days"],
                result["repetitions"],
                result["due_at"],
                result["last_reviewed_at"],
                result["lapse"],
                card_id,
                mode,
            ),
        )
        conn.commit()
        updated = conn.execute(
            """
            SELECT cards.*, progress.ease_factor, progress.interval_days, progress.repetitions,
                   progress.lapses, progress.due_at, progress.last_reviewed_at
            FROM cards JOIN progress ON progress.card_id = cards.id
            WHERE cards.id = ? AND progress.mode = ?
            """,
            (card_id, mode),
        ).fetchone()
        return jsonify(review_card_to_dict(updated))
    finally:
        conn.close()


@app.get("/media/<path:filename>")
def media(filename: str):
    return send_from_directory(BASE_DIR / "media", filename)


@app.get("/api/backup")
def api_backup():
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        if db.DB_PATH.exists():
            zf.writestr("data/flashcards.db", _consistent_db_snapshot())
        for video_file in sorted(VIDEO_DIR.glob("*.mp4")):
            zf.write(video_file, arcname=f"media/videos/{video_file.name}")

    buffer.seek(0)
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    return send_file(
        buffer,
        mimetype="application/zip",
        as_attachment=True,
        download_name=f"elixcopter-backup-{timestamp}.zip",
    )


def _consistent_db_snapshot() -> bytes:
    """Copy the SQLite file via the backup API rather than reading its bytes
    directly, so a concurrent write from another request can't land us a
    torn/inconsistent copy.
    """
    source = sqlite3.connect(db.DB_PATH)
    try:
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir) / "flashcards.db"
            dest = sqlite3.connect(tmp_path)
            try:
                source.backup(dest)
            finally:
                dest.close()
            return tmp_path.read_bytes()
    finally:
        source.close()


def review_card_to_dict(row) -> dict:
    """Flat shape used during an active review session (single mode's progress)."""
    d = dict(row)
    d["proficiency"] = srs.proficiency(row["ease_factor"], row["repetitions"], row["lapses"])
    d["video_src"] = f"/media/{row['video_path']}"
    return d


def deck_card_to_dict(conn, row, tags=None) -> dict:
    """Shape used for the deck listing: card info, tags, and both modes' progress."""
    d = dict(row)
    d["video_src"] = f"/media/{row['video_path']}"
    d["tags"] = tags if tags is not None else db.tags_by_card(conn, [row["id"]]).get(row["id"], [])
    progress_rows = conn.execute(
        "SELECT * FROM progress WHERE card_id = ?", (row["id"],)
    ).fetchall()
    progress = {}
    for p in progress_rows:
        progress[p["mode"]] = {
            "ease_factor": p["ease_factor"],
            "interval_days": p["interval_days"],
            "repetitions": p["repetitions"],
            "lapses": p["lapses"],
            "due_at": p["due_at"],
            "last_reviewed_at": p["last_reviewed_at"],
            "proficiency": srs.proficiency(p["ease_factor"], p["repetitions"], p["lapses"]),
        }
    d["progress"] = progress
    return d


if __name__ == "__main__":
    app.run(debug=True, port=5057)
