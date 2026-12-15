#!/usr/bin/env node
// Wave tapes for the dispatch-planning study (docs/study1/experiment-design.md, section 9).
// A tape is a contiguous run of dataset days handed to WarehouseSim as its `waves`, so a run never sees
// waves outside its partition (release, replenishment lookahead and receipts all read sim.waves only).
// Days are assigned to train / validation / test in contiguous blocks, in dataset order, so no day is
// shared. The stock "heat" input (demand per SKU) is computed from training days only, so the synthetic
// initial stock of a validation or test run carries no information from its own period.
//
//   const { buildTapes } = require("./wave_tapes");
//   const tapes = buildTapes(wavesJson);            // { train, val, test, demandTrain, days }
//   const tape = tapes.pick("test", seed, 12);      // 12 consecutive days chosen by seed inside the partition
//   new WarehouseSim({ ..., waves: tape.waves, demand: tapes.demandTrain })
//
// Tape blocks (docs/study1/harness-2b.md): each partition is cut, in day order, into non-overlapping blocks of
// whole days holding at least BLOCK_MIN_WAVES waves (the last remainder joins the previous block). A 4 h run
// released at most 164 waves in the probes of docs/study1/harness-2b.md (no-conflict F0; M2-L2 140, F0 136),
// and replenishment looks 2 waves ahead, so a run stays inside its block with about 20% margin. Study seeds are assigned to blocks by scripts/research/study1_registry.js;
// `pick` returns the registered block for a registered seed and refuses a seed registered to another partition.
// Seeds the registry does not list keep the old seed-hash 12-day window (legacy tapes, diagnostics only).
//
// CLI: node scripts/research/wave_tapes.js   prints the partition summary and runs the disjointness checks.
//      node scripts/research/wave_tapes.js --blocks [--summary]   block table; --summary adds lines per wave,
//      aisle concentration and unslotted share for train and validation blocks (never test).
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const BLOCK_MIN_WAVES = 200;

const SPLIT = { train: 0.6, val: 0.15, test: 0.25 }; // share of days, contiguous, in this order

function dayOf(wave) { return String(wave[1]).slice(0, 10); }

function buildTapes(wavesJson, split = SPLIT) {
  const { waves, skus } = wavesJson;
  const days = [];
  const byDay = new Map();
  for (const w of waves) {
    const d = dayOf(w);
    if (!byDay.has(d)) { byDay.set(d, []); days.push(d); }
    byDay.get(d).push(w);
  }
  // Dataset order is chronological; keep it and verify.
  for (let i = 1; i < days.length; i++) assert(days[i] > days[i - 1], `days out of order at ${days[i]}`);
  const nTrain = Math.floor(days.length * split.train);
  const nVal = Math.floor(days.length * split.val);
  const parts = {
    train: days.slice(0, nTrain),
    val: days.slice(nTrain, nTrain + nVal),
    test: days.slice(nTrain + nVal),
  };
  const demandTrain = {};
  for (const d of parts.train) for (const w of byDay.get(d)) for (const idx of w[2]) {
    const k = skus[idx];
    demandTrain[k] = (demandTrain[k] || 0) + 1;
  }
  const blocks = {};
  for (const p of Object.keys(parts)) blocks[p] = cutBlocks(parts[p], byDay, p);
  function blockWaves(b) { const out = []; for (const d of b.days) for (const w of byDay.get(d)) out.push(w); return out; }
  function pick(part, seed, nDays) {
    const list = parts[part];
    assert(list, `unknown partition ${part}`);
    const unit = require("./study1_registry").unitOf(seed);
    if (unit) {
      assert.equal(unit.part, part, `seed ${seed} is registered to a ${unit.part} block (role ${unit.role}), not ${part}`);
      const b = blocks[part][unit.block];
      assert(b, `seed ${seed}: block ${unit.block} not in ${part}`);
      const tapeWaves = blockWaves(b);
      return { part, seed, days: b.days.slice(), waves: tapeWaves, lines: tapeWaves.reduce((s, w) => s + w[2].length, 0), blockId: b.id, hash: tapeHash(tapeWaves) };
    }
    const n = Math.min(nDays, list.length);
    // Deterministic start from the seed (no rng state shared with the simulator).
    const start = (Math.imul((seed >>> 0) + 0x9e3779b9, 2654435761) >>> 0) % (list.length - n + 1);
    const chosen = list.slice(start, start + n);
    const tapeWaves = [];
    for (const d of chosen) for (const w of byDay.get(d)) tapeWaves.push(w);
    return { part, seed, days: chosen, waves: tapeWaves, lines: tapeWaves.reduce((s, w) => s + w[2].length, 0), blockId: `${part}-legacy-${chosen[0]}`, hash: tapeHash(tapeWaves) };
  }
  return { ...parts, days, byDay, demandTrain, pick, blocks, blockWaves };
}

// Greedy cut of a partition's days (in order) into blocks of >= BLOCK_MIN_WAVES waves. Only day lists and wave
// counts are read, so cutting the test partition opens no test result.
function cutBlocks(dayList, byDay, part, minWaves = BLOCK_MIN_WAVES) {
  const out = [];
  let cur = [], n = 0;
  for (const d of dayList) {
    cur.push(d); n += byDay.get(d).length;
    if (n >= minWaves) { out.push({ days: cur, waves: n }); cur = []; n = 0; }
  }
  if (cur.length) { if (out.length) { const last = out[out.length - 1]; last.days.push(...cur); last.waves += n; } else out.push({ days: cur, waves: n }); }
  return out.map((b, i) => ({ id: `${part}-b${String(i).padStart(2, "0")}`, index: i, part, days: b.days, waves: b.waves }));
}

// Content hash of a tape: the exact waves handed to the simulator.
function tapeHash(waves) { return crypto.createHash("sha256").update(JSON.stringify(waves)).digest("hex").slice(0, 16); }

module.exports = { buildTapes, cutBlocks, tapeHash, dayOf, SPLIT, BLOCK_MIN_WAVES };

// Per-block demand summary, train and validation only (the test partition is never summarised): lines per wave,
// share of lines whose SKU has no pick face (unslotted), and aisle concentration (Herfindahl index of lines over
// picking aisles, and the top aisle's share) under the fixed RANDOM slotting, over the first `prefix` waves (a
// 4 h run releases 64-164).
function blockSummary(t, block, sim, prefix = 120) {
  const waves = t.blockWaves(block).slice(0, prefix);
  const skus = require("../../data/waves.json").skus;
  const byAisle = new Map();
  let lines = 0, unslotted = 0;
  for (const w of waves) for (const idx of w[2]) {
    lines++;
    const g = sim.trueInventory.sku.get(skus[idx]);
    const cell = g && g.face.length ? g.face[0] : null;
    if (!cell) { unslotted++; continue; }
    const a = String(Math.round(cell.loc.aisleY * 100) / 100);
    byAisle.set(a, (byAisle.get(a) || 0) + 1);
  }
  const slotted = lines - unslotted;
  const shares = [...byAisle.values()].map((n) => n / slotted);
  return { id: block.id, days: `${block.days[0]}..${block.days[block.days.length - 1]}`, nDays: block.days.length, waves: block.waves,
    prefixWaves: waves.length, linesPerWave: lines / waves.length, unslottedShare: unslotted / lines,
    aisleHHI: shares.reduce((s, x) => s + x * x, 0), topAisleShare: Math.max(...shares), aisles: byAisle.size };
}

module.exports.blockSummary = blockSummary;

if (require.main === module && process.argv.includes("--blocks")) {
  const t = buildTapes(require("../../data/waves.json"));
  const reg = require("./study1_registry");
  reg.checkAgainstTapes(t);
  const owner = new Map();
  for (const u of reg.UNITS) if (u.role !== "diag") owner.set(u.blockId, u.role);
  let sim = null;
  if (process.argv.includes("--summary")) sim = require("./log_entries").buildSim({ strategy: "RANDOM", pickers: 6, seed: 1, hours: 4, realism: true, forklifts: 2, packers: 4 }, null).sim;
  const rows = [];
  for (const p of ["train", "val", "test"]) for (const b of t.blocks[p]) {
    const reps = reg.UNITS.filter((u) => u.blockId === b.id && u.role === owner.get(b.id)).length;
    const diag = reg.UNITS.filter((u) => u.blockId === b.id && u.role === "diag").length;
    const row = { id: b.id, role: owner.get(b.id) || "-", reps, diag, days: `${b.days[0]}..${b.days[b.days.length - 1]}`, nDays: b.days.length, waves: b.waves };
    if (sim && p !== "test") Object.assign(row, blockSummary(t, b, sim));
    rows.push(row);
  }
  if (process.argv.includes("--json")) console.log(JSON.stringify(rows, null, 1));
  else {
    const f = (x, d = 2) => (typeof x === "number" ? x.toFixed(d) : x === undefined ? "" : String(x));
    console.log("| block | role | seeds | diag seeds | days | n days | waves | lines/wave | unslotted | aisle HHI | top aisle |");
    console.log("|---|---|---|---|---|---|---|---|---|---|---|");
    for (const r of rows) console.log(`| ${r.id} | ${r.role} | ${r.reps} | ${r.diag || ""} | ${r.days} | ${r.nDays} | ${r.waves} | ${f(r.linesPerWave, 1)} | ${f(r.unslottedShare, 3)} | ${f(r.aisleHHI, 4)} | ${f(r.topAisleShare, 3)} |`);
  }
} else if (require.main === module) {
  const wavesJson = require("../../data/waves.json");
  const t = buildTapes(wavesJson);
  const count = (list) => list.reduce((s, d) => s + t.byDay.get(d).length, 0);
  const lines = (list) => list.reduce((s, d) => s + t.byDay.get(d).reduce((a, w) => a + w[2].length, 0), 0);
  for (const p of ["train", "val", "test"]) {
    console.log(`${p.padEnd(5)} ${String(t[p].length).padStart(3)} days  ${t[p][0]} .. ${t[p][t[p].length - 1]}  ${count(t[p])} waves  ${lines(t[p])} lines`);
  }
  // Checks: partitions cover all days once, wave ids and orders are disjoint across partitions.
  const all = [...t.train, ...t.val, ...t.test];
  assert.equal(all.length, t.days.length);
  assert.equal(new Set(all).size, all.length);
  const ids = (list) => new Set(list.flatMap((d) => t.byDay.get(d).map((w) => String(w[0]))));
  const orders = (list) => new Set(list.flatMap((d) => t.byDay.get(d).flatMap((w) => (w[3] || []).map((o) => String(o[0])))));
  const inter = (a, b) => [...a].filter((x) => b.has(x)).length;
  const [wi, oi] = [["train", "val"], ["train", "test"], ["val", "test"]].reduce((acc, [a, b]) => {
    acc[0].push(`${a}/${b} ${inter(ids(t[a]), ids(t[b]))}`);
    acc[1].push(`${a}/${b} ${inter(orders(t[a]), orders(t[b]))}`);
    return acc;
  }, [[], []]);
  console.log("shared wave ids:", wi.join(", "));
  console.log("shared order ids:", oi.join(", "));
  for (const [a, b] of [["train", "val"], ["train", "test"], ["val", "test"]]) assert.equal(inter(ids(t[a]), ids(t[b])), 0, "wave ids overlap");
  // A 4 h run consumes roughly 60-110 waves at 6-8 pickers; a tape must be long enough.
  const tape = t.pick("test", 301, 12);
  console.log(`example tape: test, seed 301, ${tape.days.length} days ${tape.days[0]}..${tape.days[tape.days.length - 1]}, ${tape.waves.length} waves, ${tape.lines} lines`);
  const starts = new Set(Array.from({ length: 100 }, (_, i) => t.pick("test", 301 + i, 12).days[0]));
  console.log(`distinct tape starts over 100 test seeds: ${starts.size}`);
  console.log("wave tapes: PASS");
}
