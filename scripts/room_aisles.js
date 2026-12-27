"use strict";
// How long the busiest aisle is occupied over a day, by the count alone (lab/lib/roomCount.js occupancy), on the days of
// scripts/room_days.js: the lower limit for the finish when only one person fits in an aisle.
//
//   node scripts/room_aisles.js <orders file, or "footwear"> [--days 20] [--seeds 10] [--products all|stock] [--boxes given|row] [--json]
//
// The method, fixed before the first run (2026-12-27):
// - Days and the room: as room_days.js (scripts/lib/roomDays.js): every day but the first and the last, 20 evenly spaced; the
//   room now, 8 aisles of 12 m, 1.5 m clear, 6 products a shelf, the fewest shelves that hold every product of the file.
//   Seconds at a place: roomCount's defaults (15.1 s a visit, 0.9 s each further unit; from the engine's parameters).
// - Rules: best sellers by the other days (one map), and scattered with seeds 1 to `--seeds` (10 maps).
// - Per day and map: the busiest aisle (which, its minutes, its visits), the people-minutes worked, the share, 1 / share
//   (the number of people above which the busiest aisle and not the crew sets the limit when one person fits), and the share
//   of the aisle's visits that its most visited product makes.
// - Reported over the days, mean (range): for best sellers; for scattered, the mean over the maps; and how much the map
//   decides: on each day the largest over the smallest busiest-aisle minutes of the 10 scattered maps, and best sellers'
//   minutes over the scattered mean.
const path = require("node:path");
const rc = require("../lab/lib/roomCount");
const { load, chooseDays, nowRoom } = require("./lib/roomDays");

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; };
const file = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--") && args[i - 1] !== "--json"));
if (!file) { console.error("usage: node scripts/room_aisles.js <orders file, or footwear> [--days 20] [--seeds 10] [--products all|stock] [--boxes given|row] [--json]"); process.exit(2); }
const DAYS = Number(opt("days", 20)), SEEDS = Number(opt("seeds", 10));
const { inputs } = load(file, { products: opt("products", "all"), boxes: opt("boxes", "given") });
const { chosen } = chooseDays(inputs, DAYS);
const A = nowRoom(inputs.products.length);

const avg = (x) => x.reduce((a, b) => a + b, 0) / x.length;
const stat = (x) => ({ mean: avg(x), min: Math.min(...x), max: Math.max(...x) });
const one = (o) => ({ aisle: o.busiest.aisle, minutes: o.busiest.minutes, visits: o.busiest.visits, worked: o.workedMinutes, share: o.busiest.share, people: 1 / o.busiest.share,
  topProduct: o.busiest.products[0] ? o.busiest.products[0].shareOfVisits : 0, product: o.busiest.products[0]?.product ?? null });
const days = [];
for (const d of chosen) {
  const day = rc.prepareDay(inputs, d.day);
  const sellers = day.otherDays ? one(rc.countRoom(A, day, { rule: "sellers" }).occupancy) : null;
  const scattered = Array.from({ length: SEEDS }, (_, k) => one(rc.countRoom(A, day, { rule: "scattered", seed: k + 1 }).occupancy));
  const mins = scattered.map((s) => s.minutes);
  days.push({ day: d.day, orders: day.orders.length, units: day.units, sellers, scattered: { minutes: avg(mins), share: avg(scattered.map((s) => s.share)), people: avg(scattered.map((s) => s.people)), worked: scattered[0].worked,
    topProduct: avg(scattered.map((s) => s.topProduct)), aisles: [...new Set(scattered.map((s) => s.aisle))].sort((a, b) => a - b), spread: Math.max(...mins) / Math.min(...mins) },
    sellersOverScattered: sellers ? sellers.minutes / avg(mins) : null });
}
const S = days.filter((x) => x.sellers);
const out = {
  file: path.basename(file), products: inputs.products.length, room: A, days: days.length, seeds: SEEDS, visitSec: rc.VISIT_SEC, unitSec: rc.UNIT_SEC,
  sellers: S.length ? { minutes: stat(S.map((x) => x.sellers.minutes)), worked: stat(S.map((x) => x.sellers.worked)), share: stat(S.map((x) => x.sellers.share)), people: stat(S.map((x) => x.sellers.people)), topProduct: stat(S.map((x) => x.sellers.topProduct)), aisles: [...new Set(S.map((x) => x.sellers.aisle))].sort((a, b) => a - b) } : null,
  scattered: { minutes: stat(days.map((x) => x.scattered.minutes)), worked: stat(days.map((x) => x.scattered.worked)), share: stat(days.map((x) => x.scattered.share)), people: stat(days.map((x) => x.scattered.people)), topProduct: stat(days.map((x) => x.scattered.topProduct)), spread: stat(days.map((x) => x.scattered.spread)) },
  sellersOverScattered: S.length ? stat(S.map((x) => x.sellersOverScattered)) : null,
  perDay: days, cpuSec: process.cpuUsage().user / 1e6,
};
if (args.includes("--json")) { console.log(JSON.stringify(out, null, 1)); process.exit(0); }
const f = (s, d = 1, u = "") => `${s.mean.toFixed(d)}${u} (${s.min.toFixed(d)} to ${s.max.toFixed(d)})`, p = (s) => `${(100 * s.mean).toFixed(1)} % (${(100 * s.min).toFixed(1)} to ${(100 * s.max).toFixed(1)})`;
console.log(`${out.file}: ${out.products} products, ${days.length} days, room ${JSON.stringify(A)}; ${rc.VISIT_SEC} s a visit, ${rc.UNIT_SEC} s a further unit`);
console.log("| rule | busiest aisle, min | people-minutes worked | share | people above which it limits | its top product's share of visits |\n|---|---:|---:|---:|---:|---:|");
if (out.sellers) console.log(`| best sellers (aisles ${out.sellers.aisles.join(", ")}) | ${f(out.sellers.minutes)} | ${f(out.sellers.worked, 0)} | ${p(out.sellers.share)} | ${f(out.sellers.people)} | ${p(out.sellers.topProduct)} |`);
console.log(`| scattered, mean of ${SEEDS} maps | ${f(out.scattered.minutes)} | ${f(out.scattered.worked, 0)} | ${p(out.scattered.share)} | ${f(out.scattered.people)} | ${p(out.scattered.topProduct)} |`);
console.log(`How much the map decides: largest over smallest of the ${SEEDS} scattered maps ${f(out.scattered.spread, 2)}; best sellers over scattered ${out.sellersOverScattered ? f(out.sellersOverScattered, 2) : "-"}`);
console.log(`cpu ${out.cpuSec.toFixed(1)} s`);
