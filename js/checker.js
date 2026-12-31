"use strict";
/* Fairness Checker page: paste-anything trial. (Automatic newspaper verdicts paused pending legal review; restore from branch nyt-checker-paused-restore-point.) */

function verdictSummary(v) {
  if (!v.valid) return { fair: false, head: "Invalid puzzle", detail: `Not a proper Sudoku: ${v.reason}.` };
  if (v.fairTier) {
    const L = LEVELS.find(l => l.id === v.fairTier);
    return {
      fair: true,
      head: `FAIR — solvable at the ${L.label} level`,
      detail: `${v.givens} givens. Pure step-by-step logic all the way down (${L.desc}). No guessing required.`,
    };
  }
  return {
    fair: false,
    head: "UNFAIR — humane logic runs out",
    detail: `${v.givens} givens. The full toolkit places ${v.stuck.placed} cell${v.stuck.placed === 1 ? "" : "s"}, then stalls with ${v.stuck.remaining} still empty. Finishing requires chain logic or bifurcation — guessing, by another name.`,
  };
}

function tierRows(v) {
  if (!v.valid || !v.tiers) return "";
  return v.tiers.map(t => {
    const used = Object.entries(t.counts)
      .map(([id, n]) => `<span class="tech-link" data-tech-info="${id}" title="What is this? Tap for an example">${TECHS.find(x => x.id === id).name.toLowerCase()}</span> ×${n}`).join(", ");
    return `<tr class="${t.solved ? "ok" : "fail"}">
      <td>${t.solved ? "✓" : "✗"}</td><td>${t.label}</td>
      <td>${t.solved ? `solves it — ${used}` : "stalls"}</td></tr>`;
  }).join("");
}

/* ---------- pasted puzzles ---------- */
const panel = document.getElementById("verdictPanel");
document.getElementById("checkBtn").addEventListener("click", async () => {
  if (!requirePremium("The paste-anything checker")) return;
  const btn = document.getElementById("checkBtn");
  const raw = document.getElementById("pasteBox").value;
  const p = parsePuzzle(raw);
  panel.hidden = false;
  if (!p) {
    document.getElementById("verdictStamp").className = "verdict-stamp bad";
    document.getElementById("verdictStamp").textContent = "Can’t read that";
    document.getElementById("verdictBody").textContent =
      `Found ${(raw || "").replace(/[^0-9.]/g, "").length} digits/blanks — a puzzle needs exactly 81 (use 0 or “.” for empty cells).`;
    document.getElementById("tierTable").innerHTML = "";
    return;
  }
  btn.disabled = true; btn.textContent = "Deliberating…";
  const v = await verdictAsync(p);
  btn.disabled = false; btn.textContent = "Deliver the verdict";
  showVerdict(v);
});

function showVerdict(v) {
  const s = verdictSummary(v);
  const stamp = document.getElementById("verdictStamp");
  stamp.className = "verdict-stamp " + (s.fair ? "good" : "bad");
  stamp.textContent = s.head;
  document.getElementById("verdictBody").textContent = s.detail;
  document.getElementById("tierTable").innerHTML = tierRows(v);
  panel.hidden = false;
  panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

