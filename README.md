# Elixcopter

A small local app for learning sign language vocabulary using
[dico.elix-lsf.fr](https://dico.elix-lsf.fr) (French Sign Language, LSF) and
[SignSuisse](https://www.sgb-fss.ch/signsuisse/fr/) (French-Swiss Sign
Language, LSF-SR).

## What it does

1. **Ajouter un mot** — search a French word. The app fetches the word's page
   on the Elix dictionary and shows every candidate sign video it finds (one
   per meaning/definition, sometimes several sign variants per meaning). Pick
   the correct video and save it — the app downloads the video locally and
   stores the word, its definition, and the source link as a flashcard.
   A selector next to the search box picks the dictionary: **Elix**,
   **SignSuisse**, or **Les deux** (both at once). For SignSuisse you get the
   sign video plus, when the entry has one, its example-sentence video. You
   can also paste a SignSuisse entry link (e.g.
   `https://www.sgb-fss.ch/signsuisse/fr/lexikon/120109/orque`) straight into
   the search box.
2. **Réviser** — spaced-repetition review (SM-2, the algorithm behind Anki).
   Watch the sign, try to recall the word, reveal the answer, then grade
   yourself (À revoir / Difficile / Bien / Facile). Cards you get wrong come
   back sooner and more often; cards you know well are shown less and less.
3. **Mes cartes** — browse and delete saved flashcards. Search by word,
   definition or tag (case- and accent-insensitive), filter by tag,
   dictionary or status, and sort (newest/oldest, A→Z/Z→A, weakest first,
   or next review date per direction).

### Tags

Give cards tags such as `animaux` or `unité 3`:

- on **Ajouter un mot**, the "Tags des cartes enregistrées" field applies its
  comma-separated tags to every card you save (useful with a word list);
- on **Mes cartes**, add tags with the "+ tag" field on a card (Enter or a
  comma), remove one with ×, or click a tag to show only its cards;
- on **Réviser**, the "Cartes" menu limits a session to one tag.

### Keyboard shortcuts

Press `?` in the app (or click ⌨) for the list.

| Key | Action |
| --- | --- |
| `/` | Focus the current tab's search field |
| `←` `→` | Previous / next word in a word list |
| `Enter` | Start a review session |
| `Space` or `Enter` | Reveal the answer (or the video) |
| `1` `2` `3` `4` | Grade: À revoir, Difficile, Bien, Facile (the top-row keys work on AZERTY without Shift) |
| `R` | Replay the review video |
| `Esc` | Leave a text field |

## Setup

Elixcopter uses [uv](https://docs.astral.sh/uv/) for dependency management (`pyproject.toml` + `uv.lock` are checked in).

```bash
uv venv
uv sync
uv run python app.py
```

- `uv venv` creates a local `.venv/`.
- `uv sync` installs the exact locked dependencies into it.
- `uv run python app.py` runs the app inside that environment, no manual activation needed.

Then open http://localhost:5057 in your browser.

<details>
<summary>Without uv</summary>

```bash
pip install -r requirements.txt
python app.py
```

</details>

Videos are downloaded into `media/videos/`, and flashcard data lives in
`data/flashcards.db` (SQLite) — both are gitignored since they're local,
per-user data.
