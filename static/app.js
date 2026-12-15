const tabButtons = document.querySelectorAll(".tab-btn");
const tabPanels = document.querySelectorAll(".tab-panel");

function activateTab(tabName) {
  tabButtons.forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));
  tabPanels.forEach((p) => p.classList.toggle("active", p.id === `tab-${tabName}`));
  if (tabName === "review") showSessionSetup();
  if (tabName === "deck") loadDeck();
}

tabButtons.forEach((btn) => {
  btn.addEventListener("click", () => activateTab(btn.dataset.tab));
});

// ---------- Search & add ----------
const searchForm = document.getElementById("search-form");
const searchInput = document.getElementById("search-input");
const searchStatus = document.getElementById("search-status");
const suggestionsEl = document.getElementById("suggestions");
const resultsEl = document.getElementById("results");
const sourceSelect = document.getElementById("source-select");

const SOURCE_LABEL = { elix: "Elix", signsuisse: "SignSuisse" };

// Remember the chosen dictionary between visits.
sourceSelect.value = localStorage.getItem("elixcopter.source") || "elix";
sourceSelect.addEventListener("change", () => {
  localStorage.setItem("elixcopter.source", sourceSelect.value);
});

// Several videos (some Elix ones, SignSuisse example sentences) open on a
// black frame, so a preview would look empty. A media fragment makes the
// browser show a frame a moment in instead, as SignSuisse does on its site;
// the first play then rewinds so the start of the sign isn't cut off.
function setPreviewSrc(video, url) {
  video.src = `${url}#t=0.5`;
  video.addEventListener("play", () => { video.currentTime = 0; }, { once: true });
}

function sourceFromUrl(url) {
  if (!url) return "";
  if (url.includes("sgb-fss.ch")) return "signsuisse";
  if (url.includes("elix-lsf")) return "elix"; // pages on elix-lsf.fr, videos on an elix-lsf.* bucket
  return "";
}

// Tags applied to every card saved from the Add tab (handy for a word list:
// "unité 3"), remembered between visits.
const saveTagsInput = document.getElementById("save-tags-input");
saveTagsInput.value = localStorage.getItem("elixcopter.saveTags") || "";
saveTagsInput.addEventListener("input", () => {
  localStorage.setItem("elixcopter.saveTags", saveTagsInput.value);
});

function parseTags(raw) {
  const seen = new Set();
  const tags = [];
  raw.split(",").forEach((part) => {
    const tag = part.trim().replace(/\s+/g, " ");
    if (tag && !seen.has(tag.toLocaleLowerCase("fr"))) {
      seen.add(tag.toLocaleLowerCase("fr"));
      tags.push(tag);
    }
  });
  return tags;
}

// Known tags feed the review tag picker, the deck tag filter and the
// autocomplete list used by every tag input.
let knownTags = []; // [{ name, count }]

async function refreshTags() {
  const res = await fetch("/api/tags");
  knownTags = await res.json();
  const datalist = document.getElementById("tag-datalist");
  datalist.innerHTML = "";
  knownTags.forEach((t) => {
    const opt = document.createElement("option");
    opt.value = t.name;
    datalist.appendChild(opt);
  });
  fillTagSelect(document.getElementById("session-tag"), "Toutes les cartes");
  fillTagSelect(document.getElementById("deck-tag-filter"), "Tous les tags");
}

function fillTagSelect(select, allLabel) {
  const previous = select.value;
  select.innerHTML = "";
  const all = document.createElement("option");
  all.value = "";
  all.textContent = allLabel;
  select.appendChild(all);
  knownTags.forEach((t) => {
    const opt = document.createElement("option");
    opt.value = t.name;
    opt.textContent = `${t.name} (${t.count})`;
    select.appendChild(opt);
  });
  // Keep the selection if that tag still exists (case-insensitively).
  const match = knownTags.find((t) => sameTag(t.name, previous));
  select.value = match ? match.name : "";
}

function sameTag(a, b) {
  return a.toLocaleLowerCase("fr") === b.toLocaleLowerCase("fr");
}

searchForm.addEventListener("submit", (e) => {
  e.preventDefault();
  runSearch(searchInput.value.trim());
});

// ---------- Word list mode ----------
const showListModeBtn = document.getElementById("show-list-mode-btn");
const listSetup = document.getElementById("list-setup");
const wordListInput = document.getElementById("word-list-input");
const startListBtn = document.getElementById("start-list-btn");
const cancelListBtn = document.getElementById("cancel-list-btn");

const listQueueBar = document.getElementById("list-queue-bar");
const listQueueProgress = document.getElementById("list-queue-progress");
const listQueueWord = document.getElementById("list-queue-word");
const listPrevBtn = document.getElementById("list-prev-btn");
const listNextBtn = document.getElementById("list-next-btn");
const listQuitBtn = document.getElementById("list-quit-btn");

let wordQueue = null; // { words: string[], index: number }

showListModeBtn.addEventListener("click", () => {
  searchForm.hidden = true;
  showListModeBtn.hidden = true;
  listSetup.hidden = false;
  wordListInput.focus();
});

cancelListBtn.addEventListener("click", () => {
  listSetup.hidden = true;
  searchForm.hidden = false;
  showListModeBtn.hidden = false;
});

startListBtn.addEventListener("click", () => {
  const words = parseWordList(wordListInput.value);
  if (words.length === 0) return;
  wordQueue = { words, index: 0 };
  listSetup.hidden = true;
  showListModeBtn.hidden = true;
  listQueueBar.hidden = false;
  goToQueueIndex(0);
});

function parseWordList(raw) {
  const seen = new Set();
  const words = [];
  raw
    .split(/[\n,]/)
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean)
    .forEach((w) => {
      if (!seen.has(w)) {
        seen.add(w);
        words.push(w);
      }
    });
  return words;
}

function goToQueueIndex(i) {
  wordQueue.index = i;
  const { words, index } = wordQueue;
  listQueueProgress.textContent = `${index + 1} / ${words.length}`;
  listQueueWord.textContent = words[index];
  listPrevBtn.disabled = index === 0;
  listNextBtn.textContent = index === words.length - 1 ? "Terminer ✔" : "Suivant ▶";
  runSearch(words[index]);
}

listPrevBtn.addEventListener("click", () => {
  if (!wordQueue || wordQueue.index === 0) return;
  goToQueueIndex(wordQueue.index - 1);
});

listNextBtn.addEventListener("click", () => {
  if (!wordQueue) return;
  if (wordQueue.index < wordQueue.words.length - 1) {
    goToQueueIndex(wordQueue.index + 1);
  } else {
    quitList("Liste terminée 🎉");
  }
});

listQuitBtn.addEventListener("click", () => quitList());

function quitList(message) {
  wordQueue = null;
  listQueueBar.hidden = true;
  searchForm.hidden = false;
  showListModeBtn.hidden = false;
  wordListInput.value = "";
  suggestionsEl.innerHTML = "";
  resultsEl.innerHTML = "";
  searchStatus.textContent = message || "";
  searchStatus.classList.remove("error");
}

async function runSearch(word) {
  if (!word) return;
  searchInput.value = word;
  searchStatus.textContent = "Recherche en cours…";
  searchStatus.classList.remove("error");
  suggestionsEl.innerHTML = "";
  resultsEl.innerHTML = "";

  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(word)}&source=${encodeURIComponent(sourceSelect.value)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Erreur de recherche");

    // With "Les deux", one dictionary can fail while the other answers.
    const failed = Object.entries(data.errors || {})
      .map(([src, msg]) => `${SOURCE_LABEL[src] || src} indisponible (${msg}).`)
      .join(" ");

    if (data.meanings.length === 0) {
      searchStatus.textContent = data.suggestions.length
        ? `Aucun résultat exact pour « ${word} ». Suggestions :`
        : `Aucun résultat pour « ${word} ».`;
      if (failed) searchStatus.textContent += ` ${failed}`;
      data.suggestions.forEach((s) => {
        const b = document.createElement("button");
        b.textContent = s;
        b.addEventListener("click", () => runSearch(s));
        suggestionsEl.appendChild(b);
      });
      return;
    }

    const videoCount = data.meanings.reduce((n, m) => n + m.video_urls.length, 0);
    searchStatus.textContent = `${videoCount} vidéo(s) trouvée(s) pour « ${data.meanings[0].word} ». Choisissez le bon signe pour chaque sens.`;
    if (failed) searchStatus.textContent += ` ${failed}`;

    data.meanings.forEach((meaning) => {
      meaning.video_urls.forEach((videoUrl, idx) => {
        resultsEl.appendChild(buildMeaningCard(meaning, videoUrl, idx, data.saved[videoUrl]));
      });
    });
  } catch (err) {
    searchStatus.textContent = err.message;
    searchStatus.classList.add("error");
  }
}

function buildMeaningCard(meaning, videoUrl, idx, savedCardId) {
  const card = document.createElement("div");
  card.className = "meaning-card";
  if (savedCardId) card.classList.add("already-saved");

  const pos = document.createElement("div");
  pos.className = "pos";
  pos.textContent = meaning.part_of_speech || "";
  if (savedCardId) {
    const badge = document.createElement("span");
    badge.className = "saved-badge";
    badge.textContent = "✔ Déjà enregistrée";
    pos.appendChild(badge);
  }
  card.appendChild(pos);

  const video = document.createElement("video");
  setPreviewSrc(video, videoUrl);
  video.controls = true;
  video.preload = "metadata";
  card.appendChild(video);

  const def = document.createElement("div");
  def.className = "def";
  def.textContent = meaning.definition;
  card.appendChild(def);

  const source = document.createElement("div");
  source.className = "source";
  const sourceParts = [SOURCE_LABEL[meaning.source] || ""];
  if (meaning.video_urls.length > 1) sourceParts.push(`Variante ${idx + 1}/${meaning.video_urls.length}`);
  source.textContent = sourceParts.filter(Boolean).join(" · ");
  card.appendChild(source);

  if (savedCardId) {
    const goToDeckBtn = document.createElement("button");
    goToDeckBtn.className = "save-btn secondary";
    goToDeckBtn.textContent = "Voir dans Mes cartes";
    goToDeckBtn.addEventListener("click", () => activateTab("deck"));
    card.appendChild(goToDeckBtn);
    return card;
  }

  const saveBtn = document.createElement("button");
  saveBtn.className = "save-btn";
  saveBtn.textContent = "✔ C'est le bon signe — enregistrer";
  saveBtn.addEventListener("click", async () => {
    saveBtn.disabled = true;
    saveBtn.textContent = "Enregistrement…";
    try {
      const res = await fetch("/api/cards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          word: meaning.word,
          part_of_speech: meaning.part_of_speech,
          definition: meaning.definition,
          source_url: meaning.source_url,
          video_url: videoUrl,
          tags: parseTags(saveTagsInput.value),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erreur");
      saveBtn.textContent = "✔ Enregistré dans les cartes";
      card.classList.add("already-saved");
    } catch (err) {
      saveBtn.disabled = false;
      saveBtn.textContent = "Erreur — réessayer";
      console.error(err);
    }
  });
  card.appendChild(saveBtn);

  return card;
}

// ---------- Review ----------
const reviewSetup = document.getElementById("review-setup");
const startSessionBtn = document.getElementById("start-session-btn");
const sessionSizeSelect = document.getElementById("session-size");

const reviewEmpty = document.getElementById("review-empty");
const backToSetupBtn = document.getElementById("back-to-setup-btn");

const reviewSessionComplete = document.getElementById("review-session-complete");
const sessionCompleteText = document.getElementById("session-complete-text");
const newSessionBtn = document.getElementById("new-session-btn");

const reviewCard = document.getElementById("review-card");
const reviewVideo = document.getElementById("review-video");
const reviewVideoPlaceholder = document.getElementById("review-video-placeholder");
const reviewWord = document.getElementById("review-word");
const reviewDef = document.getElementById("review-definition");
const reviewPos = document.getElementById("review-pos");
const reviewProficiency = document.getElementById("review-proficiency");
const sessionProgress = document.getElementById("session-progress");
const revealBtn = document.getElementById("reveal-btn");
const gradeButtons = document.getElementById("grade-buttons");
const nextDueInfo = document.getElementById("next-due-info");

let currentCard = null;
let session = { mode: "recognize", target: null, reviewed: 0 };

function showPanel(panel) {
  [reviewSetup, reviewEmpty, reviewSessionComplete, reviewCard].forEach((p) => (p.hidden = p !== panel));
}

function showSessionSetup() {
  showPanel(reviewSetup);
  refreshTags();
}

backToSetupBtn.addEventListener("click", showSessionSetup);
newSessionBtn.addEventListener("click", showSessionSetup);

startSessionBtn.addEventListener("click", () => {
  const mode = document.querySelector('input[name="mode"]:checked').value;
  const sizeValue = sessionSizeSelect.value;
  const tag = document.getElementById("session-tag").value;
  session = { mode, tag, target: sizeValue === "all" ? null : parseInt(sizeValue, 10), reviewed: 0 };
  loadNextReview();
});

async function loadNextReview() {
  if (session.target !== null && session.reviewed >= session.target) {
    showPanel(reviewSessionComplete);
    sessionCompleteText.textContent = `Session terminée — ${session.reviewed} carte(s) revue(s) 🎉`;
    return;
  }

  reviewWord.hidden = true;
  reviewDef.hidden = true;
  reviewVideo.hidden = true;
  reviewVideo.removeAttribute("src");
  reviewVideoPlaceholder.hidden = true;
  gradeButtons.hidden = true;
  revealBtn.hidden = false;

  const params = new URLSearchParams({ mode: session.mode });
  if (session.tag) params.set("tag", session.tag);
  const res = await fetch(`/api/review/next?${params}`);
  const data = await res.json();

  if (!data.card) {
    if (session.reviewed > 0) {
      showPanel(reviewSessionComplete);
      sessionCompleteText.textContent = `Session terminée — ${session.reviewed} carte(s) revue(s), plus aucune carte due 🎉`;
      return;
    }
    showPanel(reviewEmpty);
    const scope = session.tag ? ` avec le tag « ${session.tag} »` : "";
    nextDueInfo.textContent = data.next_due_at
      ? `Prochaine carte${scope} due le ${new Date(data.next_due_at).toLocaleString("fr-FR")}.`
      : session.tag
        ? `Aucune carte n'a le tag « ${session.tag} ».`
        : "Ajoutez des mots dans l'onglet « Ajouter un mot » pour commencer.";
    return;
  }

  currentCard = data.card;
  showPanel(reviewCard);
  reviewWord.textContent = data.card.word;
  reviewDef.textContent = data.card.definition;
  reviewPos.textContent = data.card.part_of_speech || "";
  reviewProficiency.textContent = proficiencyLabel(data.card.proficiency);
  reviewProficiency.className = `badge proficiency ${data.card.proficiency}`;
  sessionProgress.textContent = session.target !== null ? `${session.reviewed + 1} / ${session.target}` : `${session.reviewed + 1}`;
  document.getElementById("reveal-label").textContent =
    session.mode === "produce" ? "Afficher la vidéo" : "Afficher la réponse";
  reviewCard.classList.toggle("mode-produce", session.mode === "produce");

  if (session.mode === "produce") {
    // Prompt = word + definition (disambiguates homonyms); answer = the sign video.
    // The video's src is only set on reveal, so it can't silently autoplay under the placeholder.
    reviewWord.hidden = false;
    reviewDef.hidden = false;
    reviewVideoPlaceholder.hidden = false;
  } else {
    // Prompt = video only; answer = word + definition.
    reviewVideo.src = data.card.video_src;
    reviewVideo.hidden = false;
  }
}

function proficiencyLabel(p) {
  return { new: "Nouveau", learning: "En cours", weak: "Fragile", strong: "Acquis" }[p] || p;
}

function revealAnswer() {
  if (revealBtn.hidden || !currentCard) return;
  reviewWord.hidden = false;
  reviewDef.hidden = false;
  reviewVideoPlaceholder.hidden = true;
  if (!reviewVideo.getAttribute("src")) {
    reviewVideo.src = currentCard.video_src;
  }
  reviewVideo.hidden = false;
  gradeButtons.hidden = false;
  revealBtn.hidden = true;
}

revealBtn.addEventListener("click", revealAnswer);

let submittingGrade = false;

async function submitGrade(grade) {
  if (gradeButtons.hidden || !currentCard || submittingGrade) return;
  submittingGrade = true;
  gradeButtons.classList.add("disabled");
  try {
    await fetch(`/api/review/${currentCard.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grade, mode: session.mode }),
    });
    session.reviewed += 1;
    await loadNextReview();
  } finally {
    submittingGrade = false;
    gradeButtons.classList.remove("disabled");
  }
}

gradeButtons.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-grade]");
  if (btn) submitGrade(btn.dataset.grade);
});

function replayReviewVideo() {
  if (reviewVideo.hidden || !reviewVideo.getAttribute("src")) return;
  reviewVideo.currentTime = 0;
  reviewVideo.play().catch(() => {});
}

// ---------- Deck ----------
const deckList = document.getElementById("deck-list");
const deckStats = document.getElementById("deck-stats");
const deckCount = document.getElementById("deck-count");
const deckSearch = document.getElementById("deck-search");
const deckTagFilter = document.getElementById("deck-tag-filter");
const deckSourceFilter = document.getElementById("deck-source-filter");
const deckStatusFilter = document.getElementById("deck-status-filter");
const deckSort = document.getElementById("deck-sort");

const PROFICIENCY_ORDER = ["new", "learning", "weak", "strong"];
// For "À travailler d'abord": weakest status first.
const PROFICIENCY_RANK = { weak: 0, new: 1, learning: 2, strong: 3 };
const MODES = ["recognize", "produce"];
const MODE_LABEL = { recognize: "Vidéo → Mot", produce: "Mot → Signe" };

let deckCards = []; // cards as last fetched
// One element per card, kept across filtering and sorting so videos aren't
// reloaded every time the user types in the search field.
const deckElements = new Map();

deckSort.value = localStorage.getItem("elixcopter.deckSort") || "recent";
deckSort.addEventListener("change", () => {
  localStorage.setItem("elixcopter.deckSort", deckSort.value);
  renderDeckList();
});
[deckSearch, deckTagFilter, deckSourceFilter, deckStatusFilter].forEach((el) =>
  el.addEventListener("input", renderDeckList)
);

function normalizeText(text) {
  return (text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function cardSource(card) {
  return sourceFromUrl(card.source_url) || sourceFromUrl(card.video_url);
}

async function loadDeck() {
  deckList.innerHTML = "Chargement…";
  deckStats.innerHTML = "";
  deckCount.textContent = "";
  const [res] = await Promise.all([fetch("/api/cards"), refreshTags()]);
  deckCards = await res.json();
  deckElements.clear();
  deckCards.forEach((card) => deckElements.set(card.id, buildDeckCard(card)));
  renderDeckStats(deckCards);
  renderDeckList();
}

function filteredSortedCards() {
  const words = normalizeText(deckSearch.value).split(/\s+/).filter(Boolean);
  const tag = deckTagFilter.value;
  const source = deckSourceFilter.value;
  const status = deckStatusFilter.value;

  const cards = deckCards.filter((card) => {
    if (tag && !card.tags.some((t) => sameTag(t, tag))) return false;
    if (source && cardSource(card) !== source) return false;
    if (status && !MODES.some((m) => card.progress[m]?.proficiency === status)) return false;
    if (words.length) {
      // Every typed word must appear in the word, definition or a tag.
      const haystack = normalizeText([card.word, card.definition, ...card.tags].join(" "));
      if (!words.every((w) => haystack.includes(w))) return false;
    }
    return true;
  });

  const byWord = (a, b) => a.word.localeCompare(b.word, "fr", { sensitivity: "base" });
  const byDue = (mode) => (a, b) =>
    (a.progress[mode]?.due_at || "").localeCompare(b.progress[mode]?.due_at || "") || byWord(a, b);
  const weakest = (card) => Math.min(...MODES.map((m) => PROFICIENCY_RANK[card.progress[m]?.proficiency] ?? 9));
  const comparators = {
    recent: (a, b) => b.created_at.localeCompare(a.created_at),
    oldest: (a, b) => a.created_at.localeCompare(b.created_at),
    az: byWord,
    za: (a, b) => byWord(b, a),
    weakest: (a, b) => weakest(a) - weakest(b) || byWord(a, b),
    "due-recognize": byDue("recognize"),
    "due-produce": byDue("produce"),
  };
  return cards.sort(comparators[deckSort.value] || comparators.recent);
}

function renderDeckList() {
  if (deckCards.length === 0) {
    deckList.innerHTML = "<p class='muted'>Aucune carte pour le moment.</p>";
    deckCount.textContent = "";
    return;
  }
  const cards = filteredSortedCards();
  deckList.replaceChildren(...cards.map((card) => deckElements.get(card.id)));
  const filtered = cards.length !== deckCards.length;
  deckCount.textContent = filtered ? `${cards.length} carte(s) affichée(s) sur ${deckCards.length}` : "";
  if (cards.length === 0) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "Aucune carte ne correspond à ces critères.";
    deckList.appendChild(empty);
  }
}

function renderDeckStats(cards) {
  deckStats.innerHTML = "";

  const total = document.createElement("div");
  total.className = "stat-pill stat-total";
  total.innerHTML = `<span class="stat-count">${cards.length}</span><span class="stat-label">carte(s) au total</span>`;
  deckStats.appendChild(total);

  MODES.forEach((mode) => {
    const group = document.createElement("div");
    group.className = "stat-group";

    const label = document.createElement("div");
    label.className = "stat-group-label";
    label.textContent = MODE_LABEL[mode];
    group.appendChild(label);

    const row = document.createElement("div");
    row.className = "stat-row";
    const counts = { new: 0, learning: 0, weak: 0, strong: 0 };
    cards.forEach((card) => {
      const p = card.progress[mode]?.proficiency;
      if (counts[p] !== undefined) counts[p] += 1;
    });
    PROFICIENCY_ORDER.forEach((p) => {
      const pill = document.createElement("div");
      pill.className = `stat-pill proficiency ${p}`;
      pill.innerHTML = `<span class="stat-count">${counts[p]}</span><span class="stat-label">${proficiencyLabel(p)}</span>`;
      row.appendChild(pill);
    });
    group.appendChild(row);
    deckStats.appendChild(group);
  });
}

function buildDeckCard(card) {
  const el = document.createElement("div");
  el.className = "deck-card";

  const video = document.createElement("video");
  setPreviewSrc(video, card.video_src);
  video.controls = true;
  video.preload = "metadata";
  el.appendChild(video);

  const header = document.createElement("div");
  header.className = "deck-card-header";
  const h3 = document.createElement("h3");
  h3.textContent = card.word;
  header.appendChild(h3);
  const source = cardSource(card);
  if (source) {
    const sourceLabel = document.createElement("span");
    sourceLabel.className = "source-label";
    sourceLabel.textContent = SOURCE_LABEL[source];
    header.appendChild(sourceLabel);
  }
  el.appendChild(header);

  const def = document.createElement("div");
  def.className = "def";
  def.textContent = card.definition;
  el.appendChild(def);

  el.appendChild(buildTagEditor(card));

  const progressRow = document.createElement("div");
  progressRow.className = "deck-progress-row";
  MODES.forEach((mode) => {
    const p = card.progress[mode];
    const item = document.createElement("div");
    item.className = "deck-progress-item";
    const badge = document.createElement("span");
    badge.className = `badge proficiency ${p.proficiency}`;
    badge.textContent = proficiencyLabel(p.proficiency);
    const label = document.createElement("span");
    label.className = "deck-progress-label";
    label.textContent = MODE_LABEL[mode];
    item.appendChild(label);
    item.appendChild(badge);
    progressRow.appendChild(item);
  });
  el.appendChild(progressRow);

  const metaRow = document.createElement("div");
  metaRow.className = "meta-row";
  const delBtn = document.createElement("button");
  delBtn.className = "delete-btn";
  delBtn.textContent = "Supprimer";
  delBtn.addEventListener("click", async () => {
    if (!confirm(`Supprimer la carte « ${card.word} » ?`)) return;
    await fetch(`/api/cards/${card.id}`, { method: "DELETE" });
    loadDeck();
  });
  metaRow.appendChild(delBtn);
  el.appendChild(metaRow);

  return el;
}

// Tag chips (click = filter by that tag, × = remove) plus an input to add
// tags; Enter or a comma adds what was typed.
function buildTagEditor(card) {
  const wrap = document.createElement("div");
  wrap.className = "tag-editor";

  card.tags.forEach((tag) => {
    const chip = document.createElement("span");
    chip.className = "tag-chip";
    const name = document.createElement("button");
    name.className = "tag-name";
    name.textContent = tag;
    name.title = `Afficher les cartes « ${tag} »`;
    name.addEventListener("click", () => {
      deckTagFilter.value = tag;
      renderDeckList();
    });
    const remove = document.createElement("button");
    remove.className = "tag-remove";
    remove.textContent = "×";
    remove.title = `Retirer le tag « ${tag} »`;
    remove.setAttribute("aria-label", `Retirer le tag ${tag}`);
    remove.addEventListener("click", () => saveCardTags(card, card.tags.filter((t) => t !== tag)));
    chip.append(name, remove);
    wrap.appendChild(chip);
  });

  const input = document.createElement("input");
  input.className = "tag-add";
  input.type = "text";
  input.placeholder = "+ tag";
  input.setAttribute("list", "tag-datalist");
  input.setAttribute("aria-label", `Ajouter un tag à ${card.word}`);
  const commit = () => {
    const added = parseTags(input.value);
    if (added.length === 0) return;
    const merged = [...card.tags];
    added.forEach((t) => {
      if (!merged.some((m) => sameTag(m, t))) merged.push(t);
    });
    saveCardTags(card, merged, true);
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      commit();
    }
  });
  wrap.appendChild(input);
  return wrap;
}

async function saveCardTags(card, tags, refocus = false) {
  const res = await fetch(`/api/cards/${card.id}/tags`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tags }),
  });
  if (!res.ok) return;
  const updated = await res.json();
  card.tags = updated.tags;
  // Swap only this card's tag row, so its video keeps playing.
  const el = deckElements.get(card.id);
  const editor = buildTagEditor(card);
  el.querySelector(".tag-editor").replaceWith(editor);
  if (refocus) editor.querySelector(".tag-add").focus();
  refreshTags();
}

// ---------- Keyboard shortcuts ----------
const shortcutsDialog = document.getElementById("shortcuts-dialog");
document.getElementById("shortcuts-btn").addEventListener("click", () => shortcutsDialog.showModal());

// 1-4 by physical key too: on a French AZERTY keyboard the top row types
// "&é\"'" unless Shift is held, but the key position is still Digit1-4.
function gradeDigit(e) {
  const byCode = /^(?:Digit|Numpad)([1-4])$/.exec(e.code);
  if (byCode) return Number(byCode[1]);
  return ["1", "2", "3", "4"].includes(e.key) ? Number(e.key) : 0;
}

function activeTab() {
  return document.querySelector(".tab-btn.active").dataset.tab;
}

function isTyping(target) {
  return target.closest("input:not([type=radio]):not([type=checkbox]), textarea, select, [contenteditable='true']") !== null;
}

document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || shortcutsDialog.open) return;

  if (isTyping(e.target)) {
    if (e.key === "Escape") e.target.blur();
    return;
  }
  // Let a focused button or video handle its own Space/Enter (e.g. after a
  // mouse click) so one press never triggers two actions.
  const onControl = e.target.closest("button, video, a, summary") !== null;

  if (e.key === "?") {
    e.preventDefault();
    shortcutsDialog.showModal();
    return;
  }
  if (e.key === "/") {
    const field = activeTab() === "deck" ? deckSearch : activeTab() === "add" && !searchForm.hidden ? searchInput : null;
    if (field) {
      e.preventDefault();
      field.focus();
      field.select();
    }
    return;
  }

  if (activeTab() === "add" && wordQueue && !onControl) {
    if (e.key === "ArrowRight") { e.preventDefault(); listNextBtn.click(); }
    if (e.key === "ArrowLeft") { e.preventDefault(); listPrevBtn.click(); }
    return;
  }

  if (activeTab() !== "review") return;

  if (!reviewCard.hidden) {
    if ((e.key === " " || e.key === "Enter") && !onControl) {
      e.preventDefault();
      revealAnswer();
    } else if (gradeDigit(e)) {
      e.preventDefault();
      submitGrade(["again", "hard", "good", "easy"][gradeDigit(e) - 1]);
    } else if (e.key === "r" || e.key === "R") {
      e.preventDefault();
      replayReviewVideo();
    }
    return;
  }
  if (e.key === "Enter" && !onControl) {
    e.preventDefault();
    if (!reviewSetup.hidden) startSessionBtn.click();
    else if (!reviewEmpty.hidden) backToSetupBtn.click();
    else if (!reviewSessionComplete.hidden) newSessionBtn.click();
  }
});
