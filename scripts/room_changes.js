"use strict";
// Changes a shop would think of, by the count alone (lab/lib/roomCount.js), on the days of scripts/room_days.js, and a check
// of how roomCount splits a difference (parts: from the number of places in use, from the shape) against a room in between.
//
//   node scripts/room_changes.js <orders file, or "footwear"> [--days 20] [--seeds 5] [--json]
//
// The method, fixed before the first run (2026-12-27):
// - Days and the room now A: as room_days.js (scripts/lib/roomDays.js): every day but the first and the last, 20 evenly
//   spaced; A has 8 aisles of 12 m, 1.5 m clear, 6 products a shelf, the fewest shelves that hold every product of the file.
//   Best sellers by the other days; scattered with seeds 1 to `--seeds` (5), the map drawn in A and carried over. Every
//   number is a share of A's walking that day; a rule's number for a day is the mean over its seeds; given as the mean over the
//   days and the range of the days.
// - Part 1, the split checked. B: 9 aisles, each as short as still holds the products (the table's changed room). C: 8 aisles
//   with as many places as B (exists when 9 x B's bays is a multiple of 8; for both files B has 8 bays, so C has 9). The exact
//   split is A to C (only fewer places, as compareRooms(A, C) gives it) and C to B (only the shape, compareRooms(C, B), the map
//   drawn again in C). roomCount's split of A to B has the parts "places" and "shape". Reported: both splits, and the
//   difference between them in percentage points.
// - Part 2, changes from A, each as the whole difference and its two parts, and A closed up (no shelf moved):
//     a. one aisle more, each shorter: B
//     b. wider aisles, 2.0 m instead of 1.5 (the same places)
//     c. one shelf less high: A's shelves less one; if that no longer holds the products, more aisles and then longer
//        aisles until it does, the fewest places that hold, preferring as many places as A (UCI and footwear both give
//        12 aisles; it is said which)
//     d. two aisles fewer and longer: from A' = 8 aisles of 9.6 m (A is at the form's 12 m already), 6 aisles of 12 m, with
//        A' and the shelves of A' chosen as A's are; the parts are against A'
//   A change "moves walking" when the mean over the days of a part is more than 2 % either way; the days on which a part
//   passes 2 % are counted as well.
// Changed after the first run (2026-12-27), and why: roomCount's first middle room was A with only B's number of places in
// use, the farthest along the walk left empty. That leaves a ragged edge near packing (places in use reach far down the
// aisles in front of packing and stop short in the outer ones), and charged B's straight back edge as a cost of shape. It was
// not close on UCI: places -4.7 % against -3.3 % from A to C (gap -1.4 points, days -1.9 to -0.6), shape +1.7 % against +0.3 %
// (gap +1.5). On footwear the gaps were +0.5 and -0.3 points. The middle room is now the larger room's aisles shortened to the
// fewest whole bays that hold the smaller room's places, the few left over empty in the back bay row; where C exists it is C.
// The method above is otherwise unchanged; the second run is the one reported.
// Added after the second run (2026-12-27, asked by a review of it): d2, two aisles fewer and longer with exactly as many
// places, so that no room in between is needed: 8 aisles of 6 bays against 6 aisles of 8 bays, shelves and products a
// shelf chosen as A's are (the fewest that hold, for 8 aisles of 6 bays). Its places part is 0 by construction. Each
// change's two rooms are printed.
const path = require("node:path");
const rc = require("../lab/lib/roomCount");
const { load, chooseDays, nowRoom, baysToHold, placesOf } = require("./lib/roomDays");

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; };
const file = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--") && args[i - 1] !== "--json"));
if (!file) { console.error("usage: node scripts/room_changes.js <orders file, or footwear> [--days 20] [--seeds 5] [--json]"); process.exit(2); }
const DAYS = Number(opt("days", 20)), SEEDS = Number(opt("seeds", 5)), MARGIN = 0.02;

const { inputs } = load(file);
const { chosen } = chooseDays(inputs, DAYS);
const P = inputs.products.length;
const A = nowRoom(P);
const bB = baysToHold(A, 9, P), B = { ...A, aisles: 9, aisleLengthM: +(bB * 1.2).toFixed(1) };
const C = Number.isInteger(9 * bB / 8) ? { ...A, aisleLengthM: +((9 * bB / 8) * 1.2).toFixed(1) } : null;
// c: one shelf less; then the fewest places that hold, as many aisles as needed (as close to A's places as possible).
function shelfLess() {
  const levels = A.levels - 1;
  if (levels < 1) return null;
  let best = null;
  for (let a = A.aisles; a <= 12; a++) for (let b = 3; b <= 10; b++) {
    const r = { ...A, aisles: a, aisleLengthM: +(b * 1.2).toFixed(1), levels }, n = placesOf(r);
    if (n >= P && (!best || Math.abs(n - placesOf(A)) < Math.abs(placesOf(best) - placesOf(A)) || (n === placesOf(best) && a < best.aisles))) best = r;
  }
  return best;
}
const A2 = nowRoom(P, 8, 8), D = { ...A2, aisles: 6, aisleLengthM: 12 };
const E = nowRoom(P, 8, 6), E2 = { ...E, aisles: 6, aisleLengthM: 9.6 };
const CHANGES = [
  { key: "a", words: "one aisle more, each shorter", from: A, to: B },
  { key: "b", words: "wider aisles, 2.0 m", from: A, to: { ...A, aisleWidthM: 2.0 } },
  { key: "c", words: "one shelf less high", from: A, to: shelfLess() },
  { key: "d", words: "two aisles fewer, 12 m long (from 8 aisles of 9.6 m)", from: A2, to: placesOf(D) >= P ? D : null },
  { key: "d2", words: "two aisles fewer and longer, as many places (8 x 7.2 m to 6 x 9.6 m)", from: E, to: E2 },
];

const avg = (x) => x.reduce((a, b) => a + b, 0) / x.length;
const stat = (x) => ({ mean: avg(x), min: Math.min(...x), max: Math.max(...x), over: x.filter((v) => Math.abs(v) > MARGIN).length });
const rules = (day) => [["sellers", day.otherDays ? [1] : []], ["scattered", Array.from({ length: SEEDS }, (_, k) => k + 1)]];

const check = { sellers: { mine: { places: [], shape: [] }, exact: { places: [], shape: [] } }, scattered: { mine: { places: [], shape: [] }, exact: { places: [], shape: [] } } };
const changes = CHANGES.map((c) => ({ ...c, sellers: { whole: [], places: [], shape: [], closeUp: [] }, scattered: { whole: [], places: [], shape: [], closeUp: [] } }));
for (const d of chosen) {
  const day = rc.prepareDay(inputs, d.day);
  for (const [rule, seeds] of rules(day)) {
    if (!seeds.length) continue;
    if (C) {
      const mp = [], ms = [], ep = [], es = [];
      for (const seed of seeds) {
        const pl = { rule, seed }, ab = rc.compareRooms(A, B, day, pl), ac = rc.compareRooms(A, C, day, pl), cb = rc.compareRooms(C, B, day, pl), w = ab.now.walking.metres;
        mp.push(ab.parts.places.metres / w); ms.push(ab.parts.shape.metres / w); ep.push(ac.diff.metres / w); es.push(cb.diff.metres / w);
      }
      check[rule].mine.places.push(avg(mp)); check[rule].mine.shape.push(avg(ms)); check[rule].exact.places.push(avg(ep)); check[rule].exact.shape.push(avg(es));
    }
    for (const c of changes) {
      if (!c.to) continue;
      const parts = seeds.map((seed) => { const x = rc.compareRooms(c.from, c.to, day, { rule, seed }), w = x.now.walking.metres; return [x.diff.metres / w, x.parts.places.metres / w, x.parts.shape.metres / w, x.closeUp ? x.closeUp.diff.metres / w : NaN]; });
      ["whole", "places", "shape", "closeUp"].forEach((k, i) => c[rule][k].push(avg(parts.map((p) => p[i]))));
    }
  }
}
const roomWords = (r) => `${r.aisles} x ${r.aisleLengthM} m, ${r.aisleWidthM} m wide, ${r.levels} shelves of ${r.productsPerShelf}`;
const pct = (x) => `${x >= 0 ? "+" : ""}${(100 * x).toFixed(1)} %`, show = (s) => (s && Number.isFinite(s.mean) ? `${pct(s.mean)} (${pct(s.min)} to ${pct(s.max)})` : "-");
const out = {
  file: path.basename(file), products: P, days: chosen.length, A, B, C, A2,
  check: Object.fromEntries(Object.entries(check).filter(([, v]) => v.mine.places.length).map(([rule, v]) => [rule, {
    mine: { places: stat(v.mine.places), shape: stat(v.mine.shape) }, exact: { places: stat(v.exact.places), shape: stat(v.exact.shape) },
    gap: { places: stat(v.mine.places.map((x, i) => x - v.exact.places[i])), shape: stat(v.mine.shape.map((x, i) => x - v.exact.shape[i])) },
  }])),
  changes: changes.map((c) => ({ key: c.key, words: c.words, from: c.from, to: c.to, placesFrom: placesOf(c.from), placesTo: c.to ? placesOf(c.to) : null,
    ...Object.fromEntries(["sellers", "scattered"].map((rule) => [rule, Object.fromEntries(Object.entries(c[rule]).map(([k, x]) => [k, x.filter(Number.isFinite).length ? stat(x.filter(Number.isFinite)) : null]))])) })),
  cpuSec: process.cpuUsage().user / 1e6,
};
if (args.includes("--json")) { console.log(JSON.stringify(out, null, 1)); process.exit(0); }
console.log(`${out.file}: ${P} products, ${chosen.length} days; A ${JSON.stringify(A)} (${placesOf(A)} places), B 9 x ${bB} bays (${placesOf(B)}), C ${C ? `8 x ${9 * bB / 8} bays (${placesOf(C)})` : "none"}`);
console.log("\nThe split of A to B: roomCount's parts against the room C in between (share of A's walking; mean of the days, range)");
console.log("| rule | places: roomCount | places: A to C | gap | shape: roomCount | shape: C to B | gap |\n|---|---:|---:|---:|---:|---:|---:|");
for (const [rule, v] of Object.entries(out.check)) console.log(`| ${rule} | ${show(v.mine.places)} | ${show(v.exact.places)} | ${show(v.gap.places)} | ${show(v.mine.shape)} | ${show(v.exact.shape)} | ${show(v.gap.shape)} |`);
console.log("\nChanges (whole = places + shape; days over 2 % in brackets after the range)");
console.log("| change | places | rule | whole | from the places | from the shape | A closed up |\n|---|---|---|---:|---:|---:|---:|");
for (const c of out.changes) for (const rule of ["sellers", "scattered"]) {
  const v = c[rule], cell = (s) => (s ? `${show(s)} [${s.over}]` : "-");
  console.log(`| ${c.key}. ${c.words} | ${c.placesFrom} to ${c.placesTo ?? "does not hold"} (${roomWords(c.from)} to ${c.to ? roomWords(c.to) : "-"}) | ${rule} | ${cell(v.whole)} | ${cell(v.places)} | ${cell(v.shape)} | ${cell(v.closeUp)} |`);
}
console.log(`cpu ${out.cpuSec.toFixed(1)} s`);
