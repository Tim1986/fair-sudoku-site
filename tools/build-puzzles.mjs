#!/usr/bin/env node
/* Mine-and-grade puzzle pipeline (replaces build-bank.mjs).
   WHY: tier-constrained carving can only produce singles-dominated puzzles —
   our old "Tough" averaged ~6 advanced steps out of ~60. Genuinely hard
   puzzles are rare minimal puzzles, so we mine uniqueness-carved candidates in
   bulk, grade each with the human solver, bucket by its MINIMAL fair tier, and
   rank by hardness (advanced-technique weight + placement droughts).

   Outputs:
   - puzzles/bank.json     practice pool per tier, banded Gentle/Steady/Tough
   - puzzles/dailies.json  day→tier→puzzle for DAYS days, with a weekday ramp:
                           Monday gentlest … Sunday toughest (NYT-style)
   Also prints tier-relative DIFFICULTY_CUTS to bake into engine.js.

   Deterministic (seeded). Usage: node tools/build-puzzles.mjs [days] [bankPerTier]
   Full run takes ~30–60 min; progress prints every 500 candidates. */

import { createRequire } from "node:module";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const E = require(join(root, "js/engine.js"));

const DAYS = Number(process.argv[2]) || 365;
const BANK_PER_TIER = Number(process.argv[3]) || 60;
const FIRST_DAY = 1;                 // cover the whole calendar from Daily #1
const QUOTA = DAYS + BANK_PER_TIER;  // per tier
const MAX_CANDIDATES = 60000;
const SEED_BASE = 20261222;

const pools = { 1: [], 2: [], 3: [], 4: [] };
const seen = new Set();
let mined = 0, discardedChains = 0;
const t0 = Date.now();

function minimalFairTier(puzzle) {
  for (let t = 1; t <= 4; t++) {
    const r = E.solveHuman(puzzle, t);
    if (r.solved) return { tier: t, steps: r.steps };
  }
  return null; // needs chains — unfair by definition, discard
}

while (mined < MAX_CANDIDATES && [1, 2, 3, 4].some(t => pools[t].length < QUOTA)) {
  const rand = E.mulberry32(SEED_BASE + mined);
  mined++;
  const sol = E.fullGrid(rand);
  const puzzle = E.carveUnique(sol, rand);
  const key = puzzle.join("");
  if (seen.has(key)) continue;
  seen.add(key);
  const graded = minimalFairTier(puzzle);
  if (!graded) { discardedChains++; continue; }
  if (pools[graded.tier].length >= QUOTA * 2) continue; // plenty already
  pools[graded.tier].push({ p: key, s: sol.join(""), h: E.hardnessOf(graded.steps) * 100 + E.difficultyScore(graded.steps), sc: E.difficultyScore(graded.steps) });
  if (mined % 500 === 0) {
    const fill = [1, 2, 3, 4].map(t => `${t}:${pools[t].length}/${QUOTA}`).join(" ");
    console.log(`mined ${mined}  (${((Date.now() - t0) / 60000).toFixed(1)} min)  pools ${fill}  chains-discarded ${discardedChains}`);
  }
}

for (const t of [1, 2, 3, 4]) {
  pools[t].sort((a, b) => a.h - b.h);
  if (pools[t].length < QUOTA) {
    console.warn(`tier ${t}: only ${pools[t].length}/${QUOTA} — topping up with tier-carved easies`);
    let salt = 0;
    while (pools[t].length < QUOTA) {
      const g = E.generate(t, E.mulberry32(SEED_BASE + 900000 + t * 10000 + salt++), 0);
      const graded = minimalFairTier(g.puzzle);
      if (!graded || graded.tier !== t) continue;
      const key = g.puzzle.join("");
      if (seen.has(key)) continue; seen.add(key);
      pools[t].push({ p: key, s: g.solution.join(""), h: E.hardnessOf(graded.steps) * 100 + E.difficultyScore(graded.steps), sc: E.difficultyScore(graded.steps) });
    }
    pools[t].sort((a, b) => a.h - b.h);
  }
}

/* ---- cuts: terciles of the FULL pool (runtime band labels use these) ---- */
const cuts = {};
for (const t of [1, 2, 3, 4]) {
  const hs = pools[t].map(x => x.h);
  const q = f => hs[Math.floor(hs.length * f)] ?? hs[hs.length - 1];
  cuts[t] = [q(1 / 3), q(2 / 3)];
}
const bandFor = (t, h) => h <= cuts[t][0] ? "Gentle" : h <= cuts[t][1] ? "Steady" : "Tough";

/* ---- bank FIRST, so its Tough band is the absolute top of the pool ----
   Gentle: spread over the bottom third; Steady: spread over the middle third;
   Tough: the hardest N outright. Dailies then ramp over what remains. */
const bank = { generated: new Date().toISOString().slice(0, 10), tiers: {} };
const bankIdx = {};
for (const t of [1, 2, 3, 4]) {
  const pool = pools[t], n = pool.length, third = Math.floor(n / 3);
  const per = Math.floor(BANK_PER_TIER / 3);
  const idx = new Set();
  for (let i = 0; i < per; i++) idx.add(Math.floor(i * (third - 1) / Math.max(1, per - 1)));
  for (let i = 0; i < per; i++) idx.add(third + Math.floor(i * (third - 1) / Math.max(1, per - 1)));
  for (let i = 0; i < BANK_PER_TIER - 2 * per; i++) idx.add(n - 1 - i);
  bankIdx[t] = idx;
  bank.tiers[t] = [...idx].sort((a, b) => a - b).map(i => {
    const x = pool[i];
    return { p: x.p, s: x.s, sc: x.sc, h: x.h, band: i >= n - (BANK_PER_TIER - 2 * per) ? "Tough" : bandFor(t, x.h) };
  });
}

/* ---- dailies: weekday ramp over the remaining pool ---- */
// Daily #1 = 2026-09-09 (a Wednesday). Weekday → target percentile.
const RAMP = { 1: 0.05, 2: 0.2, 3: 0.4, 4: 0.55, 5: 0.75, 6: 0.9, 0: 0.98 }; // Mon..Sat,Sun
const EPOCH = Date.UTC(2026, 8, 9);
const dailies = {};
for (const t of [1, 2, 3, 4]) {
  const rest = pools[t].filter((_, i) => !bankIdx[t].has(i));
  const used = new Set();
  for (let day = FIRST_DAY; day < FIRST_DAY + DAYS; day++) {
    const weekday = new Date(EPOCH + (day - 1) * 86400000).getUTCDay();
    const target = Math.floor(RAMP[weekday] * (rest.length - 1));
    let pick = -1;
    for (let off = 0; off < rest.length; off++) {
      for (const cand of [target - off, target + off]) {
        if (cand >= 0 && cand < rest.length && !used.has(cand)) { pick = cand; break; }
      }
      if (pick >= 0) break;
    }
    used.add(pick);
    dailies[`${day}-${t}`] = { p: rest[pick].p, s: rest[pick].s, h: rest[pick].h, band: bandFor(t, rest[pick].h) };
  }
}

mkdirSync(join(root, "puzzles"), { recursive: true });
writeFileSync(join(root, "puzzles/bank.json"), JSON.stringify(bank));
writeFileSync(join(root, "puzzles/dailies.json"), JSON.stringify({ firstDay: FIRST_DAY, days: DAYS, dailies }));

console.log(`\nDone in ${((Date.now() - t0) / 60000).toFixed(1)} min — mined ${mined}, chains discarded ${discardedChains}`);
for (const t of [1, 2, 3, 4]) {
  const L = E.LEVELS.find(l => l.id === t);
  const pool = pools[t];
  const adv = x => { const r = E.solveHuman([...x.p].map(Number), t); return r.steps.filter(s => E.TECHS.find(q => q.id === s.tech).tier >= 2).length; };
  const tough = bank.tiers[t].filter(x => x.band === "Tough");
  console.log(`${L.label.padEnd(9)} pool=${pool.length} hardness ${pool[0]?.h}–${pool[pool.length - 1]?.h} | bank Tough advanced-steps min=${Math.min(...tough.map(adv))} avg=${(tough.reduce((a, b) => a + adv(b), 0) / tough.length).toFixed(1)}`);
}
console.log(`\nBake into engine.js: DIFFICULTY_CUTS (hardness-based) = ${JSON.stringify(cuts)}`);
