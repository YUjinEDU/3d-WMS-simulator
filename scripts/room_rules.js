"use strict";
// The answer that costs no shelf: the same room with its products placed by three rules, by the count alone
// (lab/lib/roomCount.js), on the days of scripts/room_days.js.
//
//   node scripts/room_rules.js <orders file, or "footwear"> [--days 20] [--seeds 5] [--json]
//
// The method, fixed before the first run (2026-12-27):
// - Days and the room: as room_days.js (every day but the first and the last, 20 evenly spaced; the room now, 8 aisles of
//   12 m, 1.5 m clear, 6 products a shelf, the fewest shelves that hold every product of the file).
// - Rules: scattered (seeds 1 to `--seeds`, the mean over them), best sellers beside packing first (roomCount "sellers",
//   the pilot's), best sellers at the front of every aisle ("fronts"); best sellers by the file's other days.
// - Per day and rule: the walking (metres, and minutes at 1.2 m/s for all people together) and the busiest aisle's share
//   of the people-minutes (occupancy, 15.1 s a visit). Reported over the days, mean (range): each best-seller rule against
//   scattered (share of scattered's walking, and minutes a day), fronts against beside packing, and the busiest aisle's
//   share under each rule. A rule "moves walking" when the mean is more than 2 % either way; the days over 2 % are counted.
const path = require("node:path");
const rc = require("../lab/lib/roomCount");
const { load, chooseDays, nowRoom } = require("./lib/roomDays");

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; };
const file = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--") && args[i - 1] !== "--json"));
if (!file) { console.error("usage: node scripts/room_rules.js <orders file, or footwear> [--days 20] [--seeds 5] [--json]"); process.exit(2); }
const DAYS = Number(opt("days", 20)), SEEDS = Number(opt("seeds", 5)), MARGIN = 0.02;
const { inputs } = load(file);
const { chosen } = chooseDays(inputs, DAYS);
const A = nowRoom(inputs.products.length);
const avg = (x) => x.reduce((a, b) => a + b, 0) / x.length;
const stat = (x) => ({ mean: avg(x), min: Math.min(...x), max: Math.max(...x), over: x.filter((v) => Math.abs(v) > MARGIN).length });
const statMin = (x) => ({ mean: avg(x), min: Math.min(...x), max: Math.max(...x) });
const per = [];
for (const d of chosen) {
  const day = rc.prepareDay(inputs, d.day);
  if (!day.otherDays) continue;
  const sc = Array.from({ length: SEEDS }, (_, k) => rc.countRoom(A, day, { rule: "scattered", seed: k + 1 }));
  const s = rc.countRoom(A, day, { rule: "sellers" }), f = rc.countRoom(A, day, { rule: "fronts" });
  const scM = avg(sc.map((c) => c.walking.metres)), min = (m) => m / rc.WALK_SPEED / 60;
  per.push({ day: d.day, scatteredM: scM, sellersM: s.walking.metres, frontsM: f.walking.metres,
    share: { scattered: avg(sc.map((c) => c.occupancy.busiest.share)), sellers: s.occupancy.busiest.share, fronts: f.occupancy.busiest.share },
    sellersVsScattered: (s.walking.metres - scM) / scM, frontsVsScattered: (f.walking.metres - scM) / scM, frontsVsSellers: (f.walking.metres - s.walking.metres) / s.walking.metres,
    minutes: { sellersVsScattered: min(s.walking.metres - scM), frontsVsScattered: min(f.walking.metres - scM), frontsVsSellers: min(f.walking.metres - s.walking.metres) } });
}
const out = {
  file: path.basename(file), products: inputs.products.length, room: A, days: per.length, seeds: SEEDS,
  sellersVsScattered: stat(per.map((x) => x.sellersVsScattered)), frontsVsScattered: stat(per.map((x) => x.frontsVsScattered)), frontsVsSellers: stat(per.map((x) => x.frontsVsSellers)),
  minutes: Object.fromEntries(["sellersVsScattered", "frontsVsScattered", "frontsVsSellers"].map((k) => [k, statMin(per.map((x) => x.minutes[k]))])),
  share: Object.fromEntries(["scattered", "sellers", "fronts"].map((k) => [k, statMin(per.map((x) => x.share[k]))])),
  perDay: per, cpuSec: process.cpuUsage().user / 1e6,
};
if (args.includes("--json")) { console.log(JSON.stringify(out, null, 1)); process.exit(0); }
const p = (s) => `${s.mean >= 0 ? "+" : ""}${(100 * s.mean).toFixed(1)} % (${(100 * s.min).toFixed(1)} to ${(100 * s.max).toFixed(1)})${s.over !== undefined ? ` [${s.over}]` : ""}`;
const m = (s) => `${s.mean.toFixed(0)} min (${s.min.toFixed(0)} to ${s.max.toFixed(0)})`, sh = (s) => `${(100 * s.mean).toFixed(0)} % (${(100 * s.min).toFixed(0)} to ${(100 * s.max).toFixed(0)})`;
console.log(`${out.file}: ${out.products} products, ${per.length} days, room ${JSON.stringify(A)}`);
console.log("| from | to | walking | minutes a day, all people |\n|---|---|---:|---:|");
console.log(`| scattered | beside packing first | ${p(out.sellersVsScattered)} | ${m(out.minutes.sellersVsScattered)} |`);
console.log(`| scattered | fronts | ${p(out.frontsVsScattered)} | ${m(out.minutes.frontsVsScattered)} |`);
console.log(`| beside packing first | fronts | ${p(out.frontsVsSellers)} | ${m(out.minutes.frontsVsSellers)} |`);
console.log(`Busiest aisle's share of the work: scattered ${sh(out.share.scattered)}, beside packing first ${sh(out.share.sellers)}, fronts ${sh(out.share.fronts)}`);
console.log(`cpu ${out.cpuSec.toFixed(1)} s`);
