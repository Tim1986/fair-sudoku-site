"use strict";
/* The home page: everything that isn't playing. Level/difficulty selection
   (persisted for the play page), today's-daily status + certificate, record,
   and the optional learning layer. */

let tier = (() => { try { const t = +localStorage.getItem("fs-tier"); return t >= 1 && t <= 4 ? t : 2; } catch (_) { return 2; } })();
let band = (() => { try { return localStorage.getItem("fs-band") || "Any"; } catch (_) { return "Any"; } })();

function infoDot(t) {
  return `<button class="info-dot" type="button" data-tech-info="${t.id}" aria-label="What is ${t.name}? See it on an example board">i</button>`;
}

/* ---------- level + difficulty selection ---------- */
const seg = document.getElementById("levelSeg");
LEVELS.forEach(L => {
  const b = document.createElement("button"); b.textContent = L.label; b.dataset.id = L.id;
  b.addEventListener("click", () => {
    tier = L.id;
    try { localStorage.setItem("fs-tier", String(tier)); } catch (_) {}
    renderSelections(); renderDailyStatus();
  });
  seg.appendChild(b);
});
const diffPills = document.getElementById("diffPills");
["Any", "Gentle", "Steady", "Tough"].forEach(bnd => {
  const el = document.createElement("button");
  el.className = "diff-pill"; el.textContent = bnd; el.dataset.band = bnd;
  el.addEventListener("click", () => {
    band = bnd;
    try { localStorage.setItem("fs-band", band); } catch (_) {}
    renderSelections();
  });
  diffPills.appendChild(el);
});
function renderSelections() {
  seg.querySelectorAll("button").forEach(b => b.classList.toggle("on", +b.dataset.id === tier));
  diffPills.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.band === band));
  const L = LEVELS.find(l => l.id === tier);
  document.getElementById("levelDesc").textContent = `${L.label} — ${L.plain}.`;
  document.getElementById("toughSummary").textContent = `Toughness: ${band}`;
  document.getElementById("techList").innerHTML = TECHS.map(t =>
    `<li class="${t.tier <= tier ? "" : "off"}"><span class="tt-name">${t.name}${infoDot(t)}</span><span class="tt-plain">${t.plain}</span></li>`).join("");
}

/* ---------- today's daily status + certificate ---------- */
function loadStats() {
  try { return JSON.parse(localStorage.getItem("fs-stats")) || { results: {} }; }
  catch (_) { return { results: {} }; }
}
async function renderDailyStatus() {
  const L = LEVELS.find(l => l.id === tier);
  document.getElementById("dailyTitle").textContent = `Today’s daily · #${dailyNumber()}`;
  const status = document.getElementById("dailyStatus");
  const solvedToday = !!loadStats().results[dailyDateStr()];
  status.textContent = solvedToday ? `Solved ✓ · ${L.label} level` : `${L.label} level · checking…`;
  let p = null;
  try {
    const r = await fetch("puzzles/dailies.json");
    if (r.ok) { const tbl = await r.json(); const e = tbl.dailies && tbl.dailies[`${dailyNumber()}-${tier}`]; if (e) p = [...e.p].map(Number); }
  } catch (_) {}
  if (!p) p = (await dailyGenerateAsync(tier)).puzzle;
  const trace = solveHuman(p, tier).steps;
  const bandToday = bandOf(trace, tier);
  status.textContent = (solvedToday ? "Solved ✓ · " : "") + `${L.label} level · ${bandToday} today`;
  document.getElementById("certStamp").textContent =
    `Today’s daily, verified before you see it: ${trace.length} logical steps · ${bandToday} for this level.`;
  const counts = {}; trace.forEach(s => counts[s.tech] = (counts[s.tech] || 0) + 1);
  document.getElementById("certTable").innerHTML = TECHS.filter(t => t.tier <= tier).map(t =>
    `<tr><td><span class="tt-name">${t.name}${infoDot(t)}</span><span class="tt-plain">${t.plain}</span></td><td>${counts[t.id] || 0}</td></tr>`).join("");
}

/* ---------- record ---------- */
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
function renderStats() {
  const st = streaks();
  if (st.solved === 0) {
    // A fresh player shouldn't meet a wall of zeros: show the journal instead.
    document.getElementById("statsRow").innerHTML =
      `<div class="record-empty"><img src="icons/record-empty.png" alt="">` +
      `<p>Your record starts with your first daily.</p></div>`;
    document.getElementById("techMet").hidden = true;
    return;
  }
  document.getElementById("techMet").hidden = false;
  document.getElementById("statsRow").innerHTML = [
    [st.current, "day streak"], [st.best, "best streak"],
    [st.solved, "dailies solved"], [st.flawless, "flawless"],
  ].map(([n, l]) => `<div class="stat"><div class="stat-n">${n}</div><div class="stat-l">${l}</div></div>`).join("");
  let techs = new Set();
  try { techs = new Set(JSON.parse(localStorage.getItem("fs-techs") || "[]")); } catch (_) {}
  const n = TECHS.filter(t => techs.has(t.id)).length;
  const newest = [...techs].map(id => TECHS.find(t => t.id === id)).filter(Boolean).slice(-1)[0];
  document.getElementById("techMet").innerHTML =
    `<span class="tm-count">${n} of ${TECHS.length}</span> techniques met` +
    (newest ? ` · latest: <strong>${newest.name}</strong>${infoDot(newest)}` : "");
}

renderSelections();
renderStats();
renderDailyStatus();
