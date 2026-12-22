"use strict";
/* The play page: nothing but the puzzle. Board, pad, notes, Prove it, and the
   proof output — which scrolls inside its own area while the board stays put.
   Mode comes from ?mode=daily|free; level/difficulty come from the home page's
   saved choices (fs-tier / fs-band). Everything explanatory lives on home. */

const params = new URLSearchParams(location.search);
let mode = params.get("mode") === "free" ? "free" : "daily";
let tier = (() => { try { const t = +localStorage.getItem("fs-tier"); return t >= 1 && t <= 4 ? t : 2; } catch (_) { return 2; } })();
let practiceBand = (() => { try { return localStorage.getItem("fs-band") || "Any"; } catch (_) { return "Any"; } })();

let puzzle = [], solution = [], givens = [], entries = [], certTrace = [];
let notes = [];
let notesMode = false;
let proofsAsked = 0;
let selected = -1;
let proof = null;
let history = [], future = [];

const grid = document.getElementById("grid"), pad = document.getElementById("pad");
const cells = [];
for (let i = 0; i < 81; i++) {
  const el = document.createElement("div");
  el.className = "cell"; el.setAttribute("role", "gridcell"); el.tabIndex = -1;
  if (C(i) === 2 || C(i) === 5) el.classList.add("br3");
  if (R(i) === 2 || R(i) === 5) el.classList.add("bb3");
  el.addEventListener("click", () => { select(i); });
  grid.appendChild(el); cells.push(el);
}
grid.tabIndex = 0;
grid.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z")) {
    if (e.shiftKey) redo(); else undo();
    e.preventDefault(); return;
  }
  if ((e.ctrlKey || e.metaKey) && (e.key === "y" || e.key === "Y")) { redo(); e.preventDefault(); return; }
  if (e.key === "n" || e.key === "N") { toggleNotes(); e.preventDefault(); return; }
  if (selected < 0) { if (e.key.startsWith("Arrow")) { select(0); e.preventDefault(); } return; }
  let i = selected;
  if (e.key === "ArrowUp" && R(i) > 0) i -= 9; else if (e.key === "ArrowDown" && R(i) < 8) i += 9;
  else if (e.key === "ArrowLeft" && C(i) > 0) i -= 1; else if (e.key === "ArrowRight" && C(i) < 8) i += 1;
  else if (/^[1-9]$/.test(e.key)) { enter(+e.key); e.preventDefault(); return; }
  else if (e.key === "Backspace" || e.key === "Delete" || e.key === "0") { enter(0); e.preventDefault(); return; }
  else return;
  select(i); e.preventDefault();
});

for (let d = 1; d <= 9; d++) {
  const b = document.createElement("button");
  b.innerHTML = `<span>${d}</span><span class="rem" id="rem${d}">9</span>`;
  b.addEventListener("click", () => enter(d));
  pad.appendChild(b);
}
const eb = document.createElement("button");
eb.innerHTML = `<span>⌫</span><span class="rem">erase</span>`;
eb.addEventListener("click", () => enter(0));
pad.appendChild(eb);

function announce(msg) { const el = document.getElementById("srStatus"); if (el) el.textContent = msg; }
function board() { const b = puzzle.slice(); for (let i = 0; i < 81; i++) if (entries[i]) b[i] = entries[i]; return b; }
function select(i) { selected = i; render(); cells[i].focus({ preventScroll: true }); }

function toggleNotes() {
  notesMode = !notesMode;
  const b = document.getElementById("notesBtn");
  b.classList.toggle("on", notesMode);
  b.setAttribute("aria-pressed", String(notesMode));
}
document.getElementById("notesBtn").addEventListener("click", toggleNotes);

let autoCandidates = (() => { try { return localStorage.getItem("fs-autocand") === "1"; } catch (_) { return false; } })();
function setAutoCandidates(on) {
  autoCandidates = on;
  try { localStorage.setItem("fs-autocand", on ? "1" : "0"); } catch (_) {}
  const b = document.getElementById("autoCandBtn");
  b.classList.toggle("on", on);
  b.setAttribute("aria-pressed", String(on));
  const nb = document.getElementById("notesBtn");
  nb.disabled = on;
  if (on && notesMode) toggleNotes();
  render();
}
document.getElementById("autoCandBtn").addEventListener("click", () => setAutoCandidates(!autoCandidates));

/* ---------- undo / redo ---------- */
function snapshot() { return { entries: entries.slice(), notes: notes.map(s => new Set(s)) }; }
function restore(snap) { entries = snap.entries.slice(); notes = snap.notes.map(s => new Set(s)); }
function pushHistory() {
  history.push(snapshot());
  if (history.length > 200) history.shift();
  future = [];
  updateUndoButtons();
}
function updateUndoButtons() {
  document.getElementById("undoBtn").disabled = history.length === 0;
  document.getElementById("redoBtn").disabled = future.length === 0;
}
function undo() {
  if (!history.length) return;
  future.push(snapshot());
  restore(history.pop());
  proof = null; render(); checkDone(); saveDaily(); updateUndoButtons();
}
function redo() {
  if (!future.length) return;
  history.push(snapshot());
  restore(future.pop());
  proof = null; render(); checkDone(); saveDaily(); updateUndoButtons();
}
document.getElementById("undoBtn").addEventListener("click", undo);
document.getElementById("redoBtn").addEventListener("click", redo);

function placeEntry(i, d) {
  entries[i] = d; notes[i] = new Set();
  PEERS[i].forEach(p => notes[p].delete(d));
}
function enter(d) {
  if (selected < 0 || givens[selected]) return;
  pushHistory();
  if (notesMode && d !== 0 && !entries[selected]) {
    if (notes[selected].has(d)) notes[selected].delete(d); else notes[selected].add(d);
  } else if (d === 0) {
    if (entries[selected]) entries[selected] = 0; else notes[selected] = new Set();
  } else if (entries[selected] === d) {
    entries[selected] = 0;
  } else {
    placeEntry(selected, d);
  }
  proof = null;
  render();
  checkDone();
  saveDaily();
}

function conflicts(bd) {
  const bad = new Set();
  UNITS.forEach(u => {
    const seen = {};
    u.forEach(i => { const v = bd[i]; if (!v) return; if (seen[v] !== undefined) { bad.add(i); bad.add(seen[v]); } seen[v] = i; });
  });
  return bad;
}

function render() {
  const bd = board(), bad = conflicts(bd);
  const autoCands = autoCandidates ? initCands(bd) : null;
  const selVal = selected >= 0 ? bd[selected] : 0;
  const counts = {}; for (let d = 1; d <= 9; d++) counts[d] = 0;
  bd.forEach(v => { if (v) counts[v]++; });
  for (let d = 1; d <= 9; d++) {
    const el = document.getElementById("rem" + d);
    const remaining = 9 - counts[d];
    el.textContent = remaining; el.parentElement.classList.toggle("done", counts[d] >= 9);
    el.parentElement.setAttribute("aria-label", `Enter ${d}, ${remaining} remaining`);
  }
  for (let i = 0; i < 81; i++) {
    const el = cells[i]; const v = bd[i];
    el.setAttribute("aria-label",
      `Row ${R(i) + 1}, column ${C(i) + 1}: ${v ? v + (givens[i] ? ", given" : "") : "empty"}`);
    el.className = "cell" + (C(i) === 2 || C(i) === 5 ? " br3" : "") + (R(i) === 2 || R(i) === 5 ? " bb3" : "");
    const marks = autoCands ? (autoCands[i] || null) : (notes[i].size ? notes[i] : null);
    if (v) {
      el.textContent = v;
      if (givens[i]) el.classList.add("given"); else el.classList.add("entry");
    } else if (marks) {
      el.innerHTML = `<div class="marks">` +
        Array.from({ length: 9 }, (_, k) => `<span>${marks.has(k + 1) ? k + 1 : ""}</span>`).join("") + `</div>`;
    } else {
      el.textContent = "";
    }
    if (i === selected) el.classList.add("sel");
    if (selVal && v === selVal && i !== selected) el.classList.add("same");
    if (bad.has(i)) el.classList.add("conflict");
  }
  renderProof();
}

/* ---------- proof ladder ---------- */
const stageLabel = document.getElementById("stageLabel");
const stages = [document.getElementById("stage1"), document.getElementById("stage2"), document.getElementById("stage3")];
const proofActions = document.getElementById("proofActions");
const proveBtn = document.getElementById("proveBtn");

function buildProof() {
  const wrong = []; for (let i = 0; i < 81; i++) if (entries[i] && entries[i] !== solution[i]) wrong.push(i);
  if (wrong.length) return { stage: 1, error: wrong };
  const b = board().slice(), cands = initCands(b), elims = [];
  while (true) {
    const st = findStep(b, cands, tier);
    if (!st) return { stage: 1, stuck: true };
    if (st.kind === "place") return { stage: 1, ladder: { elims, place: st } };
    elims.push(st); applyStep(b, cands, st);
  }
}
proveBtn.addEventListener("click", () => {
  if (!proof) { proof = buildProof(); if (proof.ladder) { proofsAsked++; saveDaily(); } }
  else if (proof.stage < 3 && !proof.error && !proof.stuck) proof.stage++;
  render();
  announceProof();
  document.getElementById("proofArea").scrollTop = 0;
});
function announceProof() {
  if (!proof) return;
  if (proof.error) { announce(`Proof blocked: ${proof.error.map(cellName).join(", ")} contradict the solution. Clear them and ask again.`); return; }
  if (proof.stuck) { announce("No further placements are needed."); return; }
  const pl = proof.ladder.place;
  if (proof.stage === 1) announce(`Proof stage 1 of 3: the next provable cell is row ${R(pl.cell) + 1}, column ${C(pl.cell) + 1}.`);
  else if (proof.stage === 2) announce("Proof stage 2 of 3: the evidence cells are highlighted.");
  else announce(`Proof stage 3 of 3. ${pl.why}`);
}

function infoDot(t) {
  return `<button class="info-dot" type="button" data-tech-info="${t.id}" aria-label="What is ${t.name}? See it on an example board">i</button>`;
}

function renderProof() {
  stages.forEach(s => s.classList.remove("show"));
  proofActions.innerHTML = "";
  const panelEl = document.getElementById("proofPanel");
  if (!proof) {
    stageLabel.textContent = "No proof requested";
    proveBtn.textContent = "Prove it";
    panelEl.hidden = true;
    return;
  }
  panelEl.hidden = false;
  if (proof.error) {
    stageLabel.textContent = "Proof blocked";
    stages[2].classList.add("show"); stages[2].classList.add("err");
    stages[2].innerHTML = `A proof can’t be built from here: <strong>${proof.error.map(cellName).join(", ")}</strong> ${proof.error.length > 1 ? "contradict" : "contradicts"} the certified solution. Fair Sudoku never lies to you — clear the flagged ${proof.error.length > 1 ? "cells" : "cell"} and ask again.`;
    proof.error.forEach(i => cells[i].classList.add("p-wrong"));
    proveBtn.textContent = "Prove it";
    return;
  }
  if (proof.stuck) {
    stageLabel.textContent = "Board complete?";
    stages[2].classList.add("show");
    stages[2].textContent = "No further placements are needed — the remaining cells are forced.";
    return;
  }
  stages[2].classList.remove("err");
  const { elims, place: pl } = proof.ladder;
  stageLabel.textContent = "Stage " + proof.stage + " of 3";
  proveBtn.textContent = proof.stage === 1 ? "Show the evidence" : proof.stage === 2 ? "Show the reasoning" : "Prove it";
  cells[pl.cell].classList.add("p-target");
  stages[0].classList.add("show");
  if (proof.stage >= 2) {
    pl.unit.forEach(i => { if (i !== pl.cell) cells[i].classList.add("p-unit"); });
    pl.evidence.forEach(i => { if (i !== pl.cell) cells[i].classList.add("p-evidence"); });
    elims.forEach(st => st.evidence.forEach(i => cells[i].classList.add("p-evidence")));
    stages[1].classList.add("show");
  }
  if (proof.stage >= 3) {
    const t = TECHS.find(t => t.id === pl.tech);
    learnTech(pl.tech); elims.forEach(st => learnTech(st.tech));
    let html = `<div class="tech-name">${t.name}${infoDot(t)}</div><div>${pl.why}</div>`;
    if (elims.length) {
      html += `<div style="margin-top:8px; color:var(--muted); font-size:.82rem;">First, ${elims.length} supporting elimination${elims.length > 1 ? "s" : ""}: ` +
        elims.map(st => `<em>${TECHS.find(x => x.id === st.tech).name.toLowerCase()}</em> removing ${st.digits.join(", ")} in ${st.cells.map(cellName).join(", ")}`).join("; ") + ".</div>";
    }
    stages[2].innerHTML = html; stages[2].classList.add("show");
    const b = document.createElement("button");
    b.className = "btn primary"; b.textContent = `Place the ${pl.digit} in ${cellName(pl.cell)}`;
    b.addEventListener("click", () => { pushHistory(); placeEntry(pl.cell, pl.digit); proof = null; render(); checkDone(); saveDaily(); });
    proofActions.appendChild(b);
  }
}

/* ---------- top chip ---------- */
function renderChip() {
  const L = LEVELS.find(L => L.id === tier);
  document.getElementById("playChip").textContent =
    (mode === "daily" ? `Daily #${dailyNumber()}` : "Practice") + ` · ${L.label}`;
}

function checkDone() {
  const bd = board();
  const done = bd.every((v, i) => v === solution[i]);
  document.getElementById("qedPanel").classList.toggle("show", done);
  document.getElementById("proofPanel").hidden = done || !proof;
  if (done) {
    document.getElementById("qedText").textContent =
      `Solved with pure logic — ${proofsAsked === 0 ? "no proofs needed" : proofsAsked + " proof" + (proofsAsked > 1 ? "s" : "") + " asked"}, 0 guesses.`;
    document.getElementById("shareBtn").hidden = (mode !== "daily");
    document.getElementById("againBtn").hidden = (mode !== "free");
    recordDailyResult();
    announce("Solved with pure logic. Not a single guess.");
  }
  return done;
}

/* ---------- share card ---------- */
function shareText() {
  const L = LEVELS.find(L => L.id === tier);
  const st = streaks();
  const lines = [
    `Fair Sudoku · Daily #${dailyNumber()}`,
    `Level: ${L.label}`,
    `Solved by pure logic · ${proofsAsked === 0 ? "no proofs asked" : proofsAsked + " proof" + (proofsAsked > 1 ? "s" : "") + " asked"} · 0 guesses`,
  ];
  if (st.current >= 2) lines.push(`🔥 ${st.current}-day streak`);
  return lines.join("\n");
}
async function makeShareCanvas() {
  const S = 1080, cv = document.createElement("canvas");
  cv.width = S; cv.height = S;
  const g = cv.getContext("2d");
  const L = LEVELS.find(L => L.id === tier);
  const st = streaks();
  const band = bandOf(certTrace, tier);
  const TEAL = "#0E7C66", DEEP = "#0A4F42", GOLD = "#D9A441", CREAM = "#F5F7F4", SOFT = "#B9D8CE";
  try { await Promise.all([document.fonts.load("italic 600 84px Newsreader"), document.fonts.load("600 34px 'Instrument Sans'")]); } catch (_) {}
  const grad = g.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0, TEAL); grad.addColorStop(1, DEEP);
  g.fillStyle = grad; g.fillRect(0, 0, S, S);
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillStyle = SOFT; g.font = "600 30px 'Instrument Sans', sans-serif";
  g.fillText("F A I R   S U D O K U", S / 2, 150);
  g.fillStyle = CREAM; g.font = "italic 600 96px Newsreader, serif";
  g.fillText(`Daily #${dailyNumber()}`, S / 2, 300);
  g.fillStyle = SOFT; g.font = "400 34px 'Instrument Sans', sans-serif";
  g.fillText(dailyDateStr(), S / 2, 372);
  g.strokeStyle = GOLD; g.lineWidth = 26; g.lineCap = "round"; g.lineJoin = "round";
  g.beginPath(); g.moveTo(S / 2 - 96, 500); g.lineTo(S / 2 - 26, 566); g.lineTo(S / 2 + 104, 452); g.stroke();
  g.fillStyle = CREAM; g.font = "italic 600 64px Newsreader, serif";
  g.fillText("Solved by pure logic", S / 2, 662);
  g.fillStyle = GOLD; g.font = "600 40px 'Instrument Sans', sans-serif";
  const proofs = proofsAsked === 0 ? "no proofs asked" : `${proofsAsked} proof${proofsAsked > 1 ? "s" : ""} asked`;
  g.fillText(`0 guesses  ·  ${proofs}`, S / 2, 748);
  g.fillStyle = SOFT; g.font = "400 34px 'Instrument Sans', sans-serif";
  g.fillText(`${L.label} level  ·  ${band}`, S / 2, 806);
  if (st.current >= 2) {
    g.fillStyle = CREAM; g.font = "600 44px 'Instrument Sans', sans-serif";
    g.fillText(`🔥 ${st.current}-day streak`, S / 2, 900);
  }
  g.fillStyle = SOFT; g.font = "600 32px 'Instrument Sans', sans-serif";
  g.fillText("fairsudoku.com", S / 2, 1000);
  return cv;
}
function flashBtn(btn, msg) { btn.textContent = msg; setTimeout(() => { btn.textContent = "Share result"; }, 1800); }
document.getElementById("shareBtn").addEventListener("click", async e => {
  const btn = e.currentTarget, text = shareText();
  let blob = null;
  try { const cv = await makeShareCanvas(); blob = await new Promise(r => cv.toBlob(r, "image/png")); } catch (_) {}
  if (blob && navigator.canShare) {
    const file = new File([blob], "fair-sudoku.png", { type: "image/png" });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], text }); return; } catch (err) { if (err && err.name === "AbortError") return; }
    }
  }
  if (blob && navigator.clipboard && window.ClipboardItem) {
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); flashBtn(btn, "Image copied!"); return; } catch (_) {}
  }
  if (blob) {
    try { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `fair-sudoku-daily-${dailyNumber()}.png`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(a.href); flashBtn(btn, "Image saved"); return; } catch (_) {}
  }
  try { await navigator.clipboard.writeText(text); flashBtn(btn, "Copied!"); } catch (_) { flashBtn(btn, "Copy failed"); }
});

/* ---------- daily persistence ---------- */
function dailyKey() { return `fs-daily-${dailyDateStr()}-t${tier}`; }
function saveDaily() {
  if (mode !== "daily") return;
  try {
    localStorage.setItem(dailyKey(), JSON.stringify({
      pz: puzzle.join("").slice(0, 20),
      entries, notes: notes.map(s => [...s]), proofsAsked,
    }));
  } catch (_) {}
}
function loadDaily() {
  try {
    const raw = localStorage.getItem(dailyKey());
    if (!raw) return false;
    const s = JSON.parse(raw);
    if (s.pz !== puzzle.join("").slice(0, 20)) return false; // saved for a different puzzle
    if (!Array.isArray(s.entries) || s.entries.length !== 81) return false;
    if (!Array.isArray(s.notes) || s.notes.length !== 81) return false;
    const loadedEntries = s.entries.map(v => Number(v) || 0);
    const loadedNotes = s.notes.map(a => new Set(Array.isArray(a) ? a.map(Number) : []));
    entries = loadedEntries;
    notes = loadedNotes;
    proofsAsked = Number(s.proofsAsked) || 0;
    return true;
  } catch (_) { return false; }
}

/* ---------- techniques learned (recorded here, displayed on home) ---------- */
let techsLearned = (() => { try { return new Set(JSON.parse(localStorage.getItem("fs-techs") || "[]")); } catch (_) { return new Set(); } })();
function learnTech(id) {
  if (!id || techsLearned.has(id)) return;
  techsLearned.add(id);
  try { localStorage.setItem("fs-techs", JSON.stringify([...techsLearned])); } catch (_) {}
  const t = TECHS.find(x => x.id === id);
  if (t) announce(`New technique learned: ${t.name}.`);
}

/* ---------- stats (recorded here, displayed on home) ---------- */
function loadStats() {
  try { return JSON.parse(localStorage.getItem("fs-stats")) || { results: {} }; }
  catch (_) { return { results: {} }; }
}
function recordDailyResult() {
  if (mode !== "daily") return;
  const s = loadStats();
  if (s.results[dailyDateStr()]) return;
  s.results[dailyDateStr()] = { tier, proofsAsked };
  try { localStorage.setItem("fs-stats", JSON.stringify(s)); } catch (_) {}
}
function streaks() {
  const s = loadStats();
  const dates = Object.keys(s.results).sort();
  let best = 0, run = 0, prev = null;
  dates.forEach(d => {
    const t = Date.parse(d + "T00:00:00Z");
    run = (prev !== null && t - prev === 86400000) ? run + 1 : 1;
    best = Math.max(best, run); prev = t;
  });
  let current = 0;
  for (let t = todayUTC(); ; t -= 86400000) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (s.results[d]) current++;
    else if (t === todayUTC()) continue;
    else break;
  }
  const all = Object.values(s.results);
  return { current, best, solved: all.length, flawless: all.filter(r => !r.proofsAsked).length };
}

/* ---------- puzzle source ---------- */
let bank = null, bankLoad = null;
let usedPuzzles = (() => { try { return new Set(JSON.parse(localStorage.getItem("fs-used") || "[]")); } catch (_) { return new Set(); } })();
function loadBank() {
  if (bankLoad) return bankLoad;
  bankLoad = fetch("puzzles/bank.json").then(r => r.ok ? r.json() : null).catch(() => null).then(b => { bank = b; return b; });
  return bankLoad;
}
function saveUsed() {
  try { localStorage.setItem("fs-used", JSON.stringify([...usedPuzzles].slice(-2000))); } catch (_) {}
}
function pickFromBank(t, band) {
  if (!bank || !bank.tiers || !bank.tiers[t]) return null;
  let pool = bank.tiers[t];
  if (band && band !== "Any") pool = pool.filter(p => p.band === band);
  if (!pool.length) return null;
  const fresh = pool.filter(p => !usedPuzzles.has(p.p));
  const choose = fresh.length ? fresh : pool;
  const pz = choose[Math.floor(Math.random() * choose.length)];
  usedPuzzles.add(pz.p); saveUsed();
  return { puzzle: [...pz.p].map(Number), solution: [...pz.s].map(Number) };
}

/* The daily comes from the precomputed calendar (mined hard, weekday-ramped);
   live generation is only the fallback past the table's horizon. */
let dailiesTable;
async function loadDailies() {
  if (dailiesTable !== undefined) return dailiesTable;
  try {
    const r = await fetch("puzzles/dailies.json");
    dailiesTable = r.ok ? await r.json() : null;
  } catch (_) { dailiesTable = null; }
  return dailiesTable;
}

let genToken = 0;
async function newPuzzle() {
  if (mode === "free" && !requirePremium("Unlimited practice puzzles")) { location.href = "index.html"; return; }
  const myToken = ++genToken;
  const reqTier = tier;
  grid.classList.add("loading");
  let g;
  if (mode === "daily") {
    const tbl = await loadDailies();
    if (myToken !== genToken) return;
    const ent = tbl && tbl.dailies && tbl.dailies[`${dailyNumber()}-${reqTier}`];
    g = ent ? { puzzle: [...ent.p].map(Number), solution: [...ent.s].map(Number) }
            : await dailyGenerateAsync(reqTier);
  } else {
    await loadBank();
    if (myToken !== genToken) return;
    g = pickFromBank(reqTier, practiceBand) || await generateAsync(reqTier);
  }
  if (myToken !== genToken) return;
  grid.classList.remove("loading");

  puzzle = g.puzzle; solution = g.solution;
  certTrace = solveHuman(puzzle, reqTier).steps;
  givens = puzzle.map(v => !!v);
  entries = new Array(81).fill(0);
  notes = Array.from({ length: 81 }, () => new Set());
  proofsAsked = 0;
  selected = -1; proof = null;
  history = []; future = []; updateUndoButtons();
  if (mode === "daily") loadDaily();
  renderChip(); render(); checkDone();
  const L = LEVELS.find(l => l.id === reqTier);
  const band = bandOf(certTrace, reqTier);
  announce(`${mode === "daily" ? "Daily puzzle" : "Practice puzzle"} loaded. ${L.label} level, ${band}.`);
}
document.getElementById("againBtn").addEventListener("click", () => {
  document.getElementById("qedPanel").classList.remove("show");
  newPuzzle();
});

(() => {
  const b = document.getElementById("autoCandBtn");
  b.classList.toggle("on", autoCandidates);
  b.setAttribute("aria-pressed", String(autoCandidates));
  document.getElementById("notesBtn").disabled = autoCandidates;
})();
newPuzzle();
