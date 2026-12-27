"use strict";
// A candle shop's order file, made up here (no third party's data; the shop does not exist). A web shop in the week before
// Christmas: 12 scents in 5 sizes and 5 things beside (65 products, a few best sellers), orders placed by customers round
// the clock, most in the evening. Each working day, Monday 14 to Friday 18 December 2026, is the orders placed since 08:00
// the day before; Monday carries the Sunday, so it is clearly the busiest. The numbers were set once, by what is plausible
// for a small shop at that time of year, and not tuned to an answer:
//   orders a day   Mon 236, Tue 171, Wed 164, Thu 182, Fri 158
//   lines          1 (52 %), 2 (28 %), 3 (13 %), 4 (7 %); one piece a line, two in 1 of 6 (gift boxes: three)
//   products       popularity 1 / rank (the winter scents first), so the first 5 take about a third of the lines
//   hours          customers' times: a morning, a lunch bump, the evening peak 19:00 to 22:00 and a quiet night
//                  (about 6 % between 22:00 and 06:00, as the one real web shop of docs/design/workday.md)
// The README's garage (GARAGE below), the room form's checks (scripts/e2e/room.js) and the page's film use this file.
//   node src/ask/make/candles_csv.js <out.csv>
const fs = require("node:fs");

const SCENTS = ["pine", "cedar", "vanilla", "amber", "cinnamon", "orange", "fig", "lavender", "rose", "sage", "linen", "honey"];
const SIZES = ["tealights", "small", "tin", "large", "pillar"];
const BESIDE = ["gift-box", "wick-trimmer", "matches", "wax-melts", "snuffer"];
const DAYS = [["2026-12-14", 236], ["2026-12-15", 171], ["2026-12-16", 164], ["2026-12-17", 182], ["2026-12-18", 158]];
// Weight of each hour a day's orders were placed in: 08:00 the day before (index 0) to 07:00 this morning (index 23).
const HOURS = [3, 4, 4, 4, 6, 5, 4, 4, 4, 5, 6, 8, 9, 9, 3, 1.5, 0.5, 0.3, 0.2, 0.2, 0.3, 0.8, 2, 3];
const LINES = [[1, 52], [2, 28], [3, 13], [4, 7]];

function csv() {
  let s = 11; // mulberry32: every bit of the draw is used, not only the low ones
  const rand = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (weights) => { let u = rand() * weights.reduce((a, b) => a + b, 0); for (let i = 0; i < weights.length; i++) if ((u -= weights[i]) < 0) return i; return weights.length - 1; };
  // Ranked: the scents in turn, each with its sizes (tealights first), the gift box and the matches in among the first.
  const products = [];
  for (const scent of SCENTS) for (const size of SIZES) products.push(`${scent}-${size}`);
  products.splice(3, 0, BESIDE[0]); products.splice(9, 0, BESIDE[2]); products.push(BESIDE[1], BESIDE[3], BESIDE[4]);
  const popular = products.map((_, i) => 1 / (i + 1));
  const out = ["order,product,qty,time"];
  let n = 1000;
  for (const [date, orders] of DAYS) {
    const from = Date.parse(`${date}T08:00:00Z`) - 24 * 3600e3, placed = [];
    for (let o = 0; o < orders; o++) placed.push(from + (pick(HOURS) * 3600 + Math.floor(rand() * 3600)) * 1e3);
    placed.sort((a, b) => a - b);
    for (const t of placed) {
      const id = `#${++n}`, lines = LINES[pick(LINES.map((l) => l[1]))][0], used = new Set();
      const when = new Date(t).toISOString().slice(0, 16).replace("T", " ");
      while (used.size < lines) {
        const p = products[pick(popular)];
        if (used.has(p)) continue;
        used.add(p);
        out.push(`${id},${p},${rand() < 1 / 6 ? (p === "gift-box" ? 3 : 2) : 1},${when}`);
      }
    }
  }
  return out.join("\n") + "\n";
}
/** The garage of the README, as the form's address (?room=) and as the command line's --room / rooms --now. */
const GARAGE = { address: "4-3.6-1.2-3-6-m-u", room: "aisles=4 length=3.6 width=1.2 shelves=3 per-shelf=6" };

if (require.main === module) {
  const out = process.argv[2];
  if (!out) { console.error("usage: node src/ask/make/candles_csv.js <out.csv>"); process.exit(1); }
  fs.writeFileSync(out, csv());
}
module.exports = { csv, GARAGE };
