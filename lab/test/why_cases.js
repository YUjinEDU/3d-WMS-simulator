"use strict";
// Hand-made order files whose cause of lateness is known before the run, for the why answer (lab/lib/why.js).
// Used by test_lab.js and by mutate_why.js, which checks that a clock with two stages swapped fails these cases.
// Each case runs in this process (no worker), on three seeds, about a second a run.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { floor, runJob } = require("../lib/engine");
const { freeze } = require("../lib/spec");
const { write } = require("../lib/csv");
const why = require("../lib/why");

const { data, warehouse: { face, demand } } = floor({ strategy: "CLASS-BASED", layout: null }, {});
const popular = [...face].sort((a, b) => (demand[b] || 0) - (demand[a] || 0) || (a < b ? -1 : 1));
const clock = (min) => `2026-11-02 ${String(Math.floor(min / 60)).padStart(2, "0")}:${String(Math.floor(min % 60)).padStart(2, "0")}`;
const SEEDS = [1, 2, 3];
// One pick location with at least four products on it: every order of the "place" case needs it.
const SHELF = data.locations.find((l) => l.level <= 2 && data.strategies["CLASS-BASED"][l.id].cells.length >= 4);
const ON_SHELF = data.strategies["CLASS-BASED"][SHELF.id].cells.slice(0, 4).map(([r, size]) => `${data.refs[r]}|${size}`);

// rows: [order, sku, time or undefined]
const csv = (rows) => write(rows[0][2] === undefined ? ["order", "sku", "qty"] : ["order", "sku", "qty", "time"], rows.map(([o, s, t]) => (t === undefined ? [o, s, 1] : [o, s, 1, t])));
const spreadSkus = (i, n) => Array.from({ length: n }, (_, l) => popular[(i * 7 + l * 31) % 300]);

const CASES = {
  // One packer for eight pickers: the pairs are picked quickly and wait at the bench.
  bench: { pickers: 8, packers: 1, deadlineMin: null, text: csv(Array.from({ length: 40 }, (_, i) => spreadSkus(i, 2).map((s) => [`B${i + 1}`, s])).flat()) },
  // One picker for a morning's orders, all there at the start.
  picker: { pickers: 1, packers: 4, deadlineMin: null, text: csv(Array.from({ length: 40 }, (_, i) => spreadSkus(i, 2).map((s) => [`P${i + 1}`, s])).flat()) },
  // The last orders arrive after the deadline: nothing can put them on time.
  arrival: { pickers: 4, packers: 4, deadlineMin: 75, waveWindowMin: 0, text: csv(Array.from({ length: 12 }, (_, i) => [`A${i + 1}`, popular[i * 13], clock(480 + (i < 9 ? i * 8 : 60 + i * 8))])) },
  // Every order needs four products of one shelf, in trips of one order: everybody goes to the same place.
  place: { pickers: 8, packers: 4, deadlineMin: null, linesPerWave: 4, text: csv(Array.from({ length: 48 }, (_, i) => ON_SHELF.map((s) => [`S${i + 1}`, s, clock(480 + i * 1.5)])).flat()) },
  // Plenty of people and a late deadline: nothing is late.
  onTime: { pickers: 4, packers: 4, deadlineMin: 240, text: csv(Array.from({ length: 10 }, (_, i) => spreadSkus(i, 2).map((s) => [`N${i + 1}`, s])).flat()) },
};

/** The base trial of a case, as the why tool builds it (stock enough, no reach truck, the people tool's shape). */
function trial(c, seed) {
  const timed = /,time\r?\n/.test(c.text.split("\n")[0] + "\n");
  return { orders: { file: "case.csv", linesPerWave: c.linesPerWave ?? 24, waveWindowMin: c.waveWindowMin ?? 30 }, release: { mode: timed ? "arrivals" : "asap" },
    packers: c.packers, hours: 4, forklifts: 0, rules: { stockRule: "enough" }, pickers: c.pickers, seed };
}
/** Runs a case on the seeds here and returns the trials as the why tool keeps them, plus the question. */
function run(name, seeds = SEEDS, onEnd) {
  const c = CASES[name], question = { seeds, pickers: c.pickers, packers: c.packers, deadlineMin: c.deadlineMin, linesPerWave: c.linesPerWave ?? 24, waveWindowMin: c.waveWindowMin ?? 30, namedWaves: false };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "why-case-"));
  fs.writeFileSync(path.join(dir, "case.csv"), c.text);
  const seen = seeds.map((seed) => {
    const { job, inputs } = freeze(trial(c, seed), dir);
    const record = runJob(job, inputs, onEnd);
    return { arm: "base", seed, record, summary: why.summarize(record) };
  });
  fs.rmSync(dir, { recursive: true, force: true });
  return { question, seen, decision: why.decide(question, seen) };
}
// What each case must show, as a list of problems (empty: as known). sim: one finished simulator of the case.
function verify(name, { seen, decision: d }, sim) {
  const out = [], say = (ok, text) => { if (!ok) out.push(`${name}: ${text}`); };
  for (const t of seen) {
    say(t.summary.status === "ok", `try ${t.seed} is ${t.summary.status}`);
    for (const o of t.summary.orders) {
      const sum = Object.values(o.stages).reduce((x, v) => x + v, 0);
      say(Math.abs(sum - (o.endSec - o.atSec)) < 1e-6, `try ${t.seed}, order ${o.id}: stages add up to ${sum} s, not ${o.endSec - o.atSec} s`);
      say(Object.values(o.stages).every((v) => v >= 0), `try ${t.seed}, order ${o.id}: a negative stage`);
    }
  }
  // Every order of the file packed or named, and here (stock enough) packed; the answer says so from the same count.
  for (const t of seen) {
    const oc = t.record.orderOutcome, named = oc ? Object.values(oc.byReason).reduce((x, v) => x + v, 0) : NaN;
    say(Boolean(oc) && oc.packed + named === oc.total && oc.total === t.summary.orders.length, `try ${t.seed}: orders not accounted for (${JSON.stringify(oc && { total: oc.total, packed: oc.packed, byReason: oc.byReason })}, clock ${t.summary.orders.length})`);
    say(Boolean(oc) && oc.packed === oc.total, `try ${t.seed}: ${oc && oc.total - oc.packed} orders never packed (${JSON.stringify(oc?.unpacked.slice(0, 3))})`);
  }
  say(Boolean(d.neverPacked) && ["held", "short", "open"].every((k) => d.neverPacked[k].every((x) => x === 0)), `the answer does not count every order packed: ${JSON.stringify(d.neverPacked)}`);
  // The clock's packed time is the engine's own, for the last try (the simulator handed in).
  for (const o of seen.at(-1).summary.orders) {
    const so = sim.wms.salesOrders.get(o.id);
    say(Boolean(so) && (so.packedAt ?? null) === o.packedSec, `order ${o.id}: packed at ${o.packedSec} s by the clock, ${so?.packedAt} s by the engine`);
  }
  if (name === "bench") say(d.main === "packing" && d.single, `the main suspect is ${d.main}, not packing on most tries`);
  if (name === "picker") say(d.main === "pickers" && d.single, `the main suspect is ${d.main}, not pickers on most tries`);
  if (name === "arrival") say(d.mode === "arrive-late" && d.lost >= 3 * seen.length, `mode ${d.mode}, ${d.lost} orders after the deadline`);
  if (name === "onTime") say(d.mode === "on-time" && d.roomSec > 0, `mode ${d.mode}`);
  if (name === "place") {
    const loc = sim.locs.find((l) => l.id === SHELF.id), aisle = loc && sim.traffic.aisleIdAt(loc.sx, sim.T.z(loc.aisleY));
    say(d.suspects.some((x) => x.cause === "aisles"), "waiting in the aisles is not a suspect");
    say(d.stretch?.place.kind === "aisle" && d.stretch.place.id === aisle, `the worst stretch is at ${JSON.stringify(d.stretch?.place)}, not at aisle ${aisle} of shelf ${SHELF.id}`);
  }
  return out;
}
module.exports = { CASES, SEEDS, run, verify, trial, popular, SHELF, ON_SHELF };
