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
}

backToSetupBtn.addEventListener("click", showSessionSetup);
newSessionBtn.addEventListener("click", showSessionSetup);

startSessionBtn.addEventListener("click", () => {
  const mode = document.querySelector('input[name="mode"]:checked').value;
  const sizeValue = sessionSizeSelect.value;
  session = { mode, target: sizeValue === "all" ? null : parseInt(sizeValue, 10), reviewed: 0 };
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

  const res = await fetch(`/api/review/next?mode=${session.mode}`);
  const data = await res.json();

  if (!data.card) {
    if (session.reviewed > 0) {
      showPanel(reviewSessionComplete);
      sessionCompleteText.textContent = `Session terminée — ${session.reviewed} carte(s) revue(s), plus aucune carte due 🎉`;
      return;
    }
    showPanel(reviewEmpty);
    nextDueInfo.textContent = data.next_due_at
      ? `Prochaine carte due le ${new Date(data.next_due_at).toLocaleString("fr-FR")}.`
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
  revealBtn.textContent = session.mode === "produce" ? "Afficher la vidéo" : "Afficher la réponse";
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

revealBtn.addEventListener("click", () => {
  reviewWord.hidden = false;
  reviewDef.hidden = false;
  reviewVideoPlaceholder.hidden = true;
  if (!reviewVideo.getAttribute("src") && currentCard) {
    reviewVideo.src = currentCard.video_src;
  }
  reviewVideo.hidden = false;
  gradeButtons.hidden = false;
  revealBtn.hidden = true;
});

let submittingGrade = false;

gradeButtons.addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-grade]");
  if (!btn || !currentCard || submittingGrade) return;
  submittingGrade = true;
  gradeButtons.classList.add("disabled");
  try {
    await fetch(`/api/review/${currentCard.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grade: btn.dataset.grade, mode: session.mode }),
    });
    session.reviewed += 1;
    await loadNextReview();
  } finally {
    submittingGrade = false;
    gradeButtons.classList.remove("disabled");
  }
});

// ---------- Deck ----------
const deckList = document.getElementById("deck-list");
const deckStats = document.getElementById("deck-stats");

const PROFICIENCY_ORDER = ["new", "learning", "weak", "strong"];
const MODES = ["recognize", "produce"];

async function loadDeck() {
  deckList.innerHTML = "Chargement…";
  deckStats.innerHTML = "";
  const res = await fetch("/api/cards");
  const cards = await res.json();
  deckList.innerHTML = "";

  renderDeckStats(cards);

  if (cards.length === 0) {
    deckList.innerHTML = "<p class='muted'>Aucune carte pour le moment.</p>";
    return;
  }
  cards.forEach((card) => deckList.appendChild(buildDeckCard(card)));
}

const MODE_LABEL = { recognize: "Vidéo → Mot", produce: "Mot → Signe" };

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
  const cardSource = sourceFromUrl(card.source_url) || sourceFromUrl(card.video_url);
  if (cardSource) {
    const sourceLabel = document.createElement("span");
    sourceLabel.className = "source-label";
    sourceLabel.textContent = SOURCE_LABEL[cardSource];
    header.appendChild(sourceLabel);
  }
  el.appendChild(header);

  const def = document.createElement("div");
  def.className = "def";
  def.textContent = card.definition;
  el.appendChild(def);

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
