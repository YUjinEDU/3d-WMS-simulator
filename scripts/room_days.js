"use strict";
// "One aisle more, each shorter" on many days of a real order file, by the count alone (lab/lib/roomCount.js): who wins under
// best sellers and under scattered places, how often the two disagree, and how often one product carries more than a tenth
// of the trips. The table in docs/design/two-rooms.md ("How often can the page name a winner?") is this script's output.
//
//   node scripts/room_days.js <orders file: csv or xlsx, or "footwear" for data/waves.json> [--days 20] [--seeds 10] [--margin 0.02] [--products all|stock] [--boxes given|row] [--json]
//
// The method, fixed before the first run (2026-12-27):
// - Days: every day of the file but its first and last (often cut short), oldest first; `--days` of them, evenly spaced
//   (index round((k + 0.5) * n / days)), so nobody picks them by hand.
// - The room now: 8 aisles of 12 m (10 bays), 1.5 m clear, 6 products a shelf, and the fewest shelves (up to 6) that hold
//   every product of the file; above 5,760 products, 7 products a shelf and so on. (UCI: 6 shelves, 5,760 places for 4,984.) The changed room: 9 aisles, each as short as still holds
//   every product of the file (whole 1.2 m bays, never longer than now), the same width, shelves and products a shelf.
// - Best sellers: by the sales of all the file's other days. Scattered: seeds 1 to `--seeds`, the same seed in both rooms.
// - A verdict: "changed" when the changed room walks more than `--margin` (2 %) less than now, "now" when more than 2 %
//   more, else "same". Under scattered a room wins only when the mean difference over the seeds passes the margin and every
//   seed has the same sign; else "cannot tell".
// - The rules disagree when their verdicts differ; they are opposite when one says "changed" and the other "now".
// - Correction after the first run (2026-12-27, before anything was published): the scattered map was drawn again in the
//   changed room, so a seed compared two unrelated maps. It is now drawn once in the room now and carried over (products
//   keep their order along the walk, as a list does), and the order it is drawn from no longer depends on product names.
// - A carrier: a product on more than a tenth of the day's trips (roomCount CARRIES).
// - `--products stock` leaves out rows whose product code does not start with a digit (UCI: POST, DOT, M, C2, BANK
//   CHARGES, AMAZONFEE, ...: postage, fees and manual lines, not shelf products); `all` (default) counts them as products.
// - "footwear": the repository's own days of the footwear warehouse (data/waves.json, derived from the public dataset):
//   a wave's lines with their order numbers as the engine expands them (wms/mapping.js expandWaveOrders), one shoe box a
//   line, the wave's clock time. A file of one day has no other days: best sellers is then refused and only scattered runs.
// - Added for the second run (2026-12-27, fixed before it): every difference also in its two parts (roomCount compareRooms
//   parts: from the number of places in use, from the shape; they add up to it) and the room now closed up towards packing
//   (closeUp: the spare places all at the far end, no shelf moved), each as a share of the room now's walking, scattered as the
//   mean over the seeds. The verdicts are given for the whole and for the shape alone, by the same 2 % rule. The run reported
//   uses compareRooms' second room in between (the room now with its aisles one bay shorter, 8 aisles of 9 bays: a real room
//   with exactly the changed room's places, parts.exact), not the first (farthest places along the walk left empty), which
//   was not close (scripts/room_changes.js header).
// - `--boxes row` counts every row as one shoe box whatever its quantity (a row as one visit and one place in the tote);
//   `given` (default) counts the quantity.
const path = require("node:path");
const rc = require("../lab/lib/roomCount");
const { load, chooseDays, nowRoom, baysToHold } = require("./lib/roomDays");

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; };
const file = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--") && args[i - 1] !== "--json"));
if (!file) { console.error("usage: node scripts/room_days.js <orders file> [--days 20] [--seeds 10] [--margin 0.02] [--products all|stock] [--boxes given|row] [--json]"); process.exit(2); }
const DAYS = Number(opt("days", 20)), SEEDS = Number(opt("seeds", 10)), MARGIN = Number(opt("margin", 0.02)), PRODUCTS = opt("products", "all"), BOXES = opt("boxes", "given");

const t0 = Date.now();
const { inputs, note } = load(file, { products: PRODUCTS, boxes: BOXES }), info = { note };
const { dated, chosen } = chooseDays(inputs, DAYS);
const products = inputs.products.length;
const NOW = nowRoom(products);
const CHANGED = { ...NOW, aisles: 9, aisleLengthM: +((baysToHold(NOW, 9, products) ?? 10) * 1.2).toFixed(1) };

const verdict = (now, changed) => { const d = (changed - now) / now; return d < -MARGIN ? "changed" : d > MARGIN ? "now" : "same"; };
const rows = [];
for (const d of chosen) {
  const day = rc.prepareDay(inputs, d.day);
  const s = day.otherDays ? rc.compareRooms(NOW, CHANGED, day, { rule: "sellers" }) : null;
  const diffs = [], shapes = [], placeParts = [], ups = [];
  let scNow = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const c = rc.compareRooms(NOW, CHANGED, day, { rule: "scattered", seed }), w = c.now.walking.metres;
    diffs.push(c.diff.metres / w); shapes.push(c.parts.shape.metres / w); placeParts.push(c.parts.places.metres / w); ups.push(c.closeUp ? c.closeUp.diff.metres / w : NaN); scNow += w;
  }
  const avg = (x) => x.reduce((a, b) => a + b, 0) / x.length;
  const shapeSame = shapes.every((x) => x < 0) || shapes.every((x) => x > 0), shapeMean = avg(shapes);
  const scShape = Math.abs(shapeMean) > MARGIN && shapeSame ? (shapeMean < 0 ? "changed" : "now") : Math.abs(shapeMean) <= MARGIN && shapes.every((x) => Math.abs(x) <= MARGIN) ? "same" : "cannot tell";
  const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length, same = diffs.every((x) => x < 0) || diffs.every((x) => x > 0);
  const sc = Math.abs(mean) > MARGIN && same ? (mean < 0 ? "changed" : "now") : Math.abs(mean) <= MARGIN && diffs.every((x) => Math.abs(x) <= MARGIN) ? "same" : "cannot tell";
  const sv = s ? verdict(s.now.walking.metres, s.changed.walking.metres) : "refused";
  const anyNow = s ? s.now : rc.countRoom(NOW, day, { rule: "scattered", seed: 1 });
  rows.push({
    day: d.day, orders: day.orders.length, rows: day.rows, units: day.units, trips: day.trips.length,
    sellers: s ? { nowKm: s.now.walking.metres / 1000, diff: s.diff.metres / s.now.walking.metres, verdict: sv, places: s.parts.places.metres / s.now.walking.metres, shape: s.parts.shape.metres / s.now.walking.metres,
      shapeVerdict: verdict(s.now.walking.metres, s.now.walking.metres + s.parts.shape.metres), closeUp: s.closeUp ? s.closeUp.diff.metres / s.now.walking.metres : NaN } : { nowKm: NaN, diff: NaN, verdict: sv, places: NaN, shape: NaN, shapeVerdict: sv, closeUp: NaN },
    scattered: { nowKm: scNow / SEEDS / 1000, mean, min: Math.min(...diffs), max: Math.max(...diffs), verdict: sc, places: avg(placeParts), shape: shapeMean, shapeMin: Math.min(...shapes), shapeMax: Math.max(...shapes), shapeVerdict: scShape, closeUp: avg(ups) },
    disagree: s !== null && sv !== sc, opposite: (sv === "changed" && sc === "now") || (sv === "now" && sc === "changed"),
    named: [sv, sc].filter((v) => v === "changed" || v === "now").length, // how many of the two rules name a winner
    carriers: anyNow.carriers.map((c) => ({ product: c.product, share: c.share })),
  });
}
const pct = (x) => `${x >= 0 ? "+" : ""}${(100 * x).toFixed(1)} %`;
const out = {
  file: path.basename(file), note: info.note ?? null, products, days: dated.length, chosen: rows.length, now: NOW, changed: CHANGED, options: { DAYS, SEEDS, MARGIN, PRODUCTS, BOXES },
  rows, cpuSec: process.cpuUsage().user / 1e6, wallSec: (Date.now() - t0) / 1000,
  summary: {
    sellers: count(rows.map((r) => r.sellers.verdict)), scattered: count(rows.map((r) => r.scattered.verdict)),
    disagree: rows.filter((r) => r.disagree).length, opposite: rows.filter((r) => r.opposite).length, withCarrier: rows.filter((r) => r.carriers.length).length,
    bothSame: rows.filter((r) => r.named === 2 && !r.disagree).length, onlyOne: rows.filter((r) => r.named === 1).length, neither: rows.filter((r) => r.named === 0).length,
    carriers: count(rows.flatMap((r) => r.carriers.map((c) => c.product))),
    shapeVerdicts: { sellers: count(rows.map((r) => r.sellers.shapeVerdict)), scattered: count(rows.map((r) => r.scattered.shapeVerdict)) },
    ranges: Object.fromEntries(["sellers", "scattered"].map((rule) => [rule, Object.fromEntries(["diff", "places", "shape", "closeUp"].map((k) => {
      const x = rows.map((r) => (k === "diff" && rule === "scattered" ? r.scattered.mean : r[rule][k])).filter((v) => Number.isFinite(v));
      return [k, x.length ? { mean: x.reduce((a, b) => a + b, 0) / x.length, min: Math.min(...x), max: Math.max(...x) } : null];
    }))])),
  },
};
function count(list) { const m = {}; for (const x of list) m[x] = (m[x] ?? 0) + 1; return m; }
if (args.includes("--json")) { console.log(JSON.stringify(out, null, 1)); process.exit(0); }
console.log(`${out.file}: ${products} products, ${dated.length} days, ${rows.length} chosen; now ${JSON.stringify(NOW)}, ${NOW.levels} shelves; changed 9 aisles of ${CHANGED.aisleLengthM} m; ${PRODUCTS} products, boxes ${BOXES}`);
console.log("| day | orders | units | trips | km now (best sellers) | best sellers: whole = places + shape; closed up | scattered: whole (range) = places + shape; closed up | verdicts whole; shape | carriers |");
console.log("|---|---:|---:|---:|---:|---:|---:|---|---|");
for (const r of rows) console.log(`| ${r.day} | ${r.orders} | ${r.units} | ${r.trips} | ${r.sellers.nowKm.toFixed(1)} | ${pct(r.sellers.diff)} = ${pct(r.sellers.places)} + ${pct(r.sellers.shape)}; ${pct(r.sellers.closeUp)} | ${pct(r.scattered.mean)} (${pct(r.scattered.min)} to ${pct(r.scattered.max)}) = ${pct(r.scattered.places)} + ${pct(r.scattered.shape)}; ${pct(r.scattered.closeUp)} | ${r.sellers.verdict} / ${r.scattered.verdict}; ${r.sellers.shapeVerdict} / ${r.scattered.shapeVerdict} | ${r.carriers.map((c) => `${c.product} ${(100 * c.share).toFixed(0)} %`).join(", ")} |`);
console.log(JSON.stringify(out.summary), `cpu ${out.cpuSec.toFixed(1)} s`);
