#!/usr/bin/env node
// Wave tapes for the dispatch-planning study (docs/experiment-design.md, section 9).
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
// CLI: node scripts/research/wave_tapes.js   prints the partition summary and runs the disjointness checks.
const assert = require("node:assert/strict");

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
  function pick(part, seed, nDays) {
    const list = parts[part];
    assert(list, `unknown partition ${part}`);
    const n = Math.min(nDays, list.length);
    // Deterministic start from the seed (no rng state shared with the simulator).
    const start = (Math.imul((seed >>> 0) + 0x9e3779b9, 2654435761) >>> 0) % (list.length - n + 1);
    const chosen = list.slice(start, start + n);
    const tapeWaves = [];
    for (const d of chosen) for (const w of byDay.get(d)) tapeWaves.push(w);
    return { part, seed, days: chosen, waves: tapeWaves, lines: tapeWaves.reduce((s, w) => s + w[2].length, 0) };
  }
  return { ...parts, days, byDay, demandTrain, pick };
}

module.exports = { buildTapes, dayOf, SPLIT };

if (require.main === module) {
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
