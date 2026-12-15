"""Scrapes SignSuisse (https://www.sgb-fss.ch/signsuisse), the Swiss Federation
of the Deaf's sign lexicon, for French-Swiss sign (LSF-SR) videos.

Word lookup goes through the JSON endpoint the site's own search box calls
(`index.php?eID=signsuisse_search`); each lexicon entry page is then
server-rendered HTML holding the sign video (`#video-main`), an optional
example-sentence video (`#video-example`) and the definition text, so a plain
HTTP GET plus BeautifulSoup is enough.

`search_word` returns the same shape as `elix_scraper.search_word`, so the
app can show results from both sources the same way.
"""
from __future__ import annotations

import re
import unicodedata
from urllib.parse import urljoin, urlparse

import requests
from bs4 import BeautifulSoup

from elix_scraper import Meaning

BASE_URL = "https://www.sgb-fss.ch"
SEARCH_URL = f"{BASE_URL}/signsuisse/index.php"
HEADERS = {"User-Agent": "Elixcopter/1.0 (personal LSF flashcard study tool)"}
LANG = "fr"

# How many exact-match entries to fetch for one query (homonyms in different
# categories each have their own entry page).
MAX_ENTRIES = 5

_ENTRY_PATH_RE = re.compile(r"^/signsuisse/(?:[a-z]{2}/)?lexikon/\d+(?:/|$)")


def is_entry_url(text: str) -> bool:
    """True if `text` is a link to a SignSuisse lexicon entry page."""
    try:
        parsed = urlparse(text.strip())
    except ValueError:
        return False
    return (
        parsed.scheme in ("http", "https")
        and parsed.hostname in ("www.sgb-fss.ch", "sgb-fss.ch")
        and bool(_ENTRY_PATH_RE.match(parsed.path))
    )


def _normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", text).strip().lower()


def _clean_video_url(src: str) -> str:
    # The site appends a media fragment ("#t=0.1") to show a poster frame;
    # drop it so the same video always maps to the same URL.
    return urljoin(BASE_URL, src).split("#", 1)[0]


def _section_text(container, heading: str) -> str:
    """Text of the paragraph right after the <h2> whose text is `heading`."""
    for h2 in container.select("h2"):
        if h2.get_text(" ", strip=True).lower() == heading.lower():
            nxt = h2.find_next_sibling()
            if nxt is not None and nxt.name == "p":
                return nxt.get_text(" ", strip=True)
    return ""


def fetch_entry(url: str) -> list[Meaning]:
    """Parse one lexicon entry page into Meanings: the sign itself and, when
    the page has one, the example-sentence video as a separate option.
    """
    resp = requests.get(url, headers=HEADERS, timeout=15)
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "lxml")

    root = soup.select_one(".showaction") or soup
    title_el = root.select_one("h1")
    if title_el is None:
        return []
    back = title_el.select_one("a.backarrow")
    if back is not None:
        back.decompose()
    word = title_el.get_text(" ", strip=True).lower()

    definition = _section_text(root, "Définition") or _section_text(root, "Périphrase / Synonyme")
    category_el = root.select_one(".hiddeninfo.maincategories")
    category = category_el.get_text(" ", strip=True) if category_el else ""

    meanings: list[Meaning] = []

    main_videos = [
        _clean_video_url(s["src"])
        for s in root.select("video#video-main source[src]")
    ]
    if main_videos:
        meanings.append(
            Meaning(
                word=word,
                part_of_speech=category,
                definition=definition,
                source_url=url,
                video_urls=main_videos,
            )
        )

    example_videos = [
        _clean_video_url(s["src"])
        for s in root.select("video#video-example source[src]")
    ]
    if example_videos:
        example_doc = root.select_one(".example_doc")
        example_text = _section_text(example_doc, "Exemple") if example_doc else ""
        meanings.append(
            Meaning(
                word=word,
                part_of_speech=category,
                definition=f"Exemple : {example_text}" if example_text else "Phrase d'exemple",
                source_url=url,
                video_urls=example_videos,
            )
        )

    return meanings


def _search_index(word: str) -> list[dict]:
    resp = requests.get(
        SEARCH_URL,
        params={
            "eID": "signsuisse_search",
            "sword": word,
            "lang": LANG,
            "category": "pleaseselect",
            "curlang": LANG,
        },
        headers=HEADERS,
        timeout=15,
    )
    resp.raise_for_status()
    data = resp.json()
    if not isinstance(data, dict):  # the endpoint answers `null` for empty input
        return []
    return [i for i in data.get("items") or [] if i.get("name") and i.get("link")]


def search_word(word: str) -> dict:
    """Look up a word (or a pasted entry URL) on SignSuisse.

    Returns {"word", "url", "meanings", "suggestions"} like elix_scraper:
    `meanings` holds the entries whose name matches the query exactly
    (ignoring case and accents); `suggestions` lists the other close matches
    the site proposes.
    """
    if is_entry_url(word):
        url = word.strip().split("#", 1)[0]
        return {
            "word": word,
            "url": url,
            "meanings": [m.to_dict() for m in fetch_entry(url)],
            "suggestions": [],
        }

    items = _search_index(word)
    target = _normalize(word)
    exact = [i for i in items if _normalize(i["name"]) == target][:MAX_ENTRIES]

    meanings: list[Meaning] = []
    for item in exact:
        meanings.extend(fetch_entry(item["link"]))

    suggestions: list[str] = []
    seen = {target}
    for item in items:
        name = item["name"].lower()
        if _normalize(name) not in seen:
            seen.add(_normalize(name))
            suggestions.append(name)

    return {
        "word": word,
        "url": exact[0]["link"] if exact else f"{BASE_URL}/signsuisse/fr/",
        "meanings": [m.to_dict() for m in meanings],
        "suggestions": suggestions[:20],
    }
