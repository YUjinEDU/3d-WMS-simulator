"use strict";
// "One aisle more, each shorter" on many days of a real order file, by the count alone (lab/lib/roomCount.js): who wins under
// best sellers and under scattered places, how often the two disagree, and how often one product carries more than a tenth
// of the trips. The table in docs/design/two-rooms.md ("How often can the page name a winner?") is this script's output.
//
//   node scripts/room_days.js <orders file: csv or xlsx> [--days 20] [--seeds 10] [--margin 0.02] [--products all|stock] [--boxes given|row] [--json]
//
// The method, fixed before the first run (2026-12-27):
// - Days: every day of the file but its first and last (often cut short), oldest first; `--days` of them, evenly spaced
//   (index round((k + 0.5) * n / days)), so nobody picks them by hand.
// - The room now: 8 aisles of 12 m (10 bays), 1.5 m clear, 6 shelves, 6 products a shelf (5,760 places), unless the file has
//   more products than that, then 7 products a shelf and so on. The changed room: 9 aisles, each as short as still holds
//   every product of the file (whole 1.2 m bays, never longer than now), the same width, shelves and products a shelf.
// - Best sellers: by the sales of all the file's other days. Scattered: seeds 1 to `--seeds`, the same seed in both rooms.
// - A verdict: "changed" when the changed room walks more than `--margin` (2 %) less than now, "now" when more than 2 %
//   more, else "same". Under scattered a room wins only when the mean difference over the seeds passes the margin and every
//   seed has the same sign; else "cannot tell".
// - The rules disagree when their verdicts differ; they are opposite when one says "changed" and the other "now".
// - A carrier: a product on more than a tenth of the day's trips (roomCount CARRIES).
// - `--products stock` leaves out rows whose product code does not start with a digit (UCI: POST, DOT, M, C2, BANK
//   CHARGES, AMAZONFEE, ...: postage, fees and manual lines, not shelf products); `all` (default) counts them as products.
// - `--boxes row` counts every row as one shoe box whatever its quantity (a row as one visit and one place in the tote);
//   `given` (default) counts the quantity.
const path = require("node:path");
const { readTextInfo } = require("../lab/lib/spec");
const { readTable } = require("../lab/lib/orders");
const rc = require("../lab/lib/roomCount");

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; };
const file = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--") && args[i - 1] !== "--json"));
if (!file) { console.error("usage: node scripts/room_days.js <orders file> [--days 20] [--seeds 10] [--margin 0.02] [--products all|stock] [--boxes given|row] [--json]"); process.exit(2); }
const DAYS = Number(opt("days", 20)), SEEDS = Number(opt("seeds", 10)), MARGIN = Number(opt("margin", 0.02)), PRODUCTS = opt("products", "all"), BOXES = opt("boxes", "given");

const t0 = Date.now();
const info = readTextInfo(path.resolve(file), process.cwd());
const table = readTable(info.text, { keepBig: true });
if (table.errors.length) { console.error(table.errors.slice(0, 3).join("\n")); process.exit(1); }
let items = table.items;
if (PRODUCTS === "stock") items = items.filter((it) => /^\d/.test(it.sku));
if (BOXES === "row") items = items.map((it) => ({ ...it, qty: 1 }));
const inputs = rc.dayInputs(items);
const dated = inputs.days.filter((d) => d.day !== null), inner = dated.slice(1, -1);
const chosen = inner.length <= DAYS ? inner : Array.from({ length: DAYS }, (_, k) => inner[Math.min(inner.length - 1, Math.round((k + 0.5) * inner.length / DAYS))]);
const products = inputs.products.length;
let per = 6;
while (8 * 2 * 10 * 6 * per < products) per++;
const NOW = { aisles: 8, aisleLengthM: 12, aisleWidthM: 1.5, levels: 6, productsPerShelf: per };
let bays = 1;
while (9 * 2 * bays * 6 * per < products) bays++;
const CHANGED = { ...NOW, aisles: 9, aisleLengthM: +(Math.min(10, Math.max(3, bays)) * 1.2).toFixed(1) };

const verdict = (now, changed) => { const d = (changed - now) / now; return d < -MARGIN ? "changed" : d > MARGIN ? "now" : "same"; };
const rows = [];
for (const d of chosen) {
  const day = rc.prepareDay(inputs, d.day);
  const s = rc.compareRooms(NOW, CHANGED, day, { rule: "sellers" });
  const diffs = [];
  let scNow = 0;
  for (let seed = 1; seed <= SEEDS; seed++) { const c = rc.compareRooms(NOW, CHANGED, day, { rule: "scattered", seed }); diffs.push(c.diff.metres / c.now.walking.metres); scNow += c.now.walking.metres; }
  const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length, same = diffs.every((x) => x < 0) || diffs.every((x) => x > 0);
  const sc = Math.abs(mean) > MARGIN && same ? (mean < 0 ? "changed" : "now") : Math.abs(mean) <= MARGIN && diffs.every((x) => Math.abs(x) <= MARGIN) ? "same" : "cannot tell";
  const sv = verdict(s.now.walking.metres, s.changed.walking.metres);
  rows.push({
    day: d.day, orders: day.orders.length, rows: day.rows, units: day.units, trips: day.trips.length,
    sellers: { nowKm: s.now.walking.metres / 1000, diff: s.diff.metres / s.now.walking.metres, verdict: sv },
    scattered: { nowKm: scNow / SEEDS / 1000, mean, min: Math.min(...diffs), max: Math.max(...diffs), verdict: sc },
    disagree: sv !== sc, opposite: (sv === "changed" && sc === "now") || (sv === "now" && sc === "changed"),
    carriers: s.now.carriers.map((c) => ({ product: c.product, share: c.share })),
  });
}
const pct = (x) => `${x >= 0 ? "+" : ""}${(100 * x).toFixed(1)} %`;
const out = {
  file: path.basename(file), note: info.note ?? null, products, days: dated.length, chosen: rows.length, now: NOW, changed: CHANGED, options: { DAYS, SEEDS, MARGIN, PRODUCTS, BOXES },
  rows, cpuSec: process.cpuUsage().user / 1e6, wallSec: (Date.now() - t0) / 1000,
  summary: {
    sellers: count(rows.map((r) => r.sellers.verdict)), scattered: count(rows.map((r) => r.scattered.verdict)),
    disagree: rows.filter((r) => r.disagree).length, opposite: rows.filter((r) => r.opposite).length, withCarrier: rows.filter((r) => r.carriers.length).length,
    carriers: count(rows.flatMap((r) => r.carriers.map((c) => c.product))),
  },
};
function count(list) { const m = {}; for (const x of list) m[x] = (m[x] ?? 0) + 1; return m; }
if (args.includes("--json")) { console.log(JSON.stringify(out, null, 1)); process.exit(0); }
console.log(`${out.file}: ${products} products, ${dated.length} days, ${rows.length} chosen; now ${JSON.stringify(NOW)}, changed 9 aisles of ${CHANGED.aisleLengthM} m; ${PRODUCTS} products, boxes ${BOXES}`);
console.log("| day | orders | units | trips | km now (best sellers) | changed, best sellers | changed, scattered: mean (range) | verdicts | carriers |");
console.log("|---|---:|---:|---:|---:|---:|---:|---|---|");
for (const r of rows) console.log(`| ${r.day} | ${r.orders} | ${r.units} | ${r.trips} | ${r.sellers.nowKm.toFixed(1)} | ${pct(r.sellers.diff)} | ${pct(r.scattered.mean)} (${pct(r.scattered.min)} to ${pct(r.scattered.max)}) | ${r.sellers.verdict} / ${r.scattered.verdict}${r.disagree ? " (differ)" : ""} | ${r.carriers.map((c) => `${c.product} ${(100 * c.share).toFixed(0)} %`).join(", ")} |`);
console.log(JSON.stringify(out.summary), `cpu ${out.cpuSec.toFixed(1)} s`);
