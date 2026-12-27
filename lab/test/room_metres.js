"use strict";
// The strongest check of the room count we can have, because the two sides were written by different people: one picker,
// one day, the metres the engine's picker walks against the metres lab/lib/roomCount.js counts, over 20 rooms drawn by a
// seed and the three rules for places (docs/design/two-rooms.md step 2; layout-study.md section 9 for how people move).
// They must agree up to differences that are named and counted here, each from the floor's own numbers:
//   U  each issued plan walks on from I/O to the unload place at the packing table (in the plan, not in the count):
//      plan = the count's walk over the plan's own stops + U, to 1e-9 on every trip.
//   A, B  each trip begins at the picker's staging place (to I/O, A) and ends there (from the unload place, B).
//   D  picking.js leads the last leg to the table along I/O's row to 1.6 m short of it and then straight (not the
//      plan's L): D = U - that walk, saved once a trip.
//   U + A + B - D is the count's PACKING_LEGS_M (10.84 m), counted once a trip: checked on every run, the same in every room
//      since the tables and the waiting places stand centred on I/O, the waiting places fixed whatever the staffing (floorPlan.js).
//   L  a leg along a cross aisle walks on its keep-right lane, 0.5 m beside the line, and steps on and off it: at most
//      0.6 m a leg (scripts/test_tote.js A). The leftover, walked - plans - trips x (A + B - D), lies in [0, 0.6 x legs].
//   Trips. Phase 1 makes them equal by construction (one wave of the whole day, released at once): the engine's trips are
//      the count's, one by one (the same orders in the same order), and their walks add up to the count's metres, except
//      trips that hold a piece of an order larger than the tote: the engine cuts such an order in file order, the count
//      along the walk (nearest packing first). Every other trip walks exactly the count's metres for it, and every trip with
//      a piece of a large order walks exactly what the count gives for the same pieces cut in file order (to 1e-6 m).
//   Phase 2 runs the job exactly as `people` builds it (waves of 24 lines or 30 min, released as the orders arrive): the
//      engine never puts two waves in one tote. The count is then made again wave by wave; the engine's trips must
//      equal that, as in phase 1, and the difference to the one-day count is what waves cost.
// Rules and days: best sellers on webshop.csv 2026-11-03 (ranked by its other day), scattered (a seed per room) and a
// given list (the places of another seed, written out) on orders.csv 2025-12-01 (18 of its 60 orders are larger than a tote).
// Rooms: 20 drawn by seed 20261227 from the form's range as it was (4-12 aisles, 3-10 bays, 1.2-2.4 m, 1-6 shelves, 2/3/6/10 products a
// shelf); a draw that cannot hold orders.csv's 117 products is drawn again and counted. 120 runs, one process, a few minutes.
// --wide (2026-12-27, the form widened): 20 rooms drawn by seed 20261229 from 1-20 aisles and 2-25 bays, each with a side
// outside the old range (a draw inside it is drawn again), the rest as above.
// Usage: node lab/test/room_metres.js [--rooms=N] [--wide] [--quiet]. Exit 1 when a term does not hold.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { fillRoom, productsWarehouse } = require("../lib/roomFill");
const rc = require("../lib/roomCount");
const { open } = require("../lib/question");
const { freeze } = require("../lib/spec");
const E = require("../lib/engine");
const { polylineLength } = require("../../src/core/footwear/routing");

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? Number(a.slice(k.length + 3)) : d; };
const ROOMS = arg("rooms", 20), quiet = process.argv.includes("--quiet");
const root = path.resolve(__dirname, "../..");
const sample = (f) => fs.readFileSync(path.join(root, "lab/samples", f), "utf8");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "room-metres-"));
const EPS = 1e-6;

// ---------- the rooms ----------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const WIDE = process.argv.includes("--wide"), r = mulberry32(WIDE ? 20261229 : 20261227), pick = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
const rooms = [];
let redrawn = 0;
while (rooms.length < ROOMS) {
  const aisles = WIDE ? pick(1, 20) : pick(4, 12), bays = WIDE ? pick(2, 25) : pick(3, 10);
  if (WIDE && aisles >= 4 && aisles <= 12 && bays >= 3 && bays <= 10) continue; // the old range: the plain draw covers it
  const room = { aisles, aisleLengthM: +(bays * 1.2).toFixed(1), aisleWidthM: pick(12, 24) / 10, levels: pick(1, 6), productsPerShelf: [2, 3, 6, 10][pick(0, 3)] };
  if (room.aisles * 2 * Math.round(room.aisleLengthM / 1.2) * room.levels * room.productsPerShelf < 117) { redrawn++; continue; }
  rooms.push(room);
}

// ---------- one run, watched ----------
let walked = 0, px = null, pz = null;
const step0 = E.World.prototype.step;
E.World.prototype.step = function () { const p = this.sim.pickers[0]; if (px === null) { px = p.x; pz = p.z; } step0.call(this); walked += Math.hypot(p.x - px, p.z - pz); px = p.x; pz = p.z; };

function run(file, wanted, room, places, oneWave) {
  // The count cuts a file into calendar days, people at the shop's start and cutoff (docs/design/workday.md): the day is named
  // midnight to midnight here (start 00:00, cutoff 24:00), until both take the day from orderDay.js.
  const text = sample(file), input = { start: "00:00", cutoff: "24:00", ...(wanted && { day: wanted }), ...(oneWave && { linesPerWave: 500, waveWindowMin: 1440 }) };
  const q = open({ text, encoding: null }, input, productsWarehouse(text));
  const day = q.forDay(q.asks.find((a) => !wanted || a?.day === wanted) ?? q.asks[0]);
  const fill = fillRoom(room, text, { day: day.day ? day.day.used : null, places, start: q.start, cutoff: q.cutoff });
  const name = `${path.basename(file, ".csv")}.csv`;
  fs.writeFileSync(path.join(tmp, name), day.text);
  const base = q.base(name, day, { packers: 1 });
  if (oneWave) base.release = { mode: "asap" };
  const { job, inputs } = freeze({ ...base, pickers: 1, packers: 1, seed: 11001, layout: fill.layout }, tmp);
  walked = 0; px = null;
  let sim = null;
  const record = E.runJob(job, inputs, (w) => { sim = w.sim; });
  return { fill, record, sim, walked };
}

/** The count's trips and metres, by its own next fit, for the orders of each engine wave (or the whole day). */
function countByWaves(fill, sim) {
  const placeOf = Object.fromEntries(fill.layout.placement.map(([id, p]) => [p, id])), d = fill.day, byId = new Map(d.orders.map((o) => [o.id, o]));
  const out = { trips: [], metres: 0 };
  for (const w of sim.waves) {
    const orders = w[3].map(([id]) => byId.get(String(id)));
    const inputs = { days: [{ day: d.day }], sales: new Map(d.products.map((p) => [p, new Map()])), ordersByDay: new Map([[d.day, orders.map((o) => ({ id: o.id, time: o.time, lines: o.lines }))]]), products: d.products };
    const day = rc.prepareDay(inputs, d.day, { toteUnits: d.toteUnits });
    const c = rc.countRoom(formOf(fill.count.room), day, { rule: "given", list: placeOf });
    if (!c.ok) throw Error("count by wave: " + c.problems.join("; "));
    out.metres += c.walking.metres;
    // A trip without a piece of a large order visits every row of its orders: its walk is fixed by the count's places.
    const locs = new Map(rc.placesOf(c.room, c.geometry).locs.map((l) => [l.id, l]));
    const at = (stops, sku) => { const loc = locs.get(placeOf[sku]), v = stops.get(loc.aisle); if (!v) stops.set(loc.aisle, [loc.x, loc.x]); else { v[0] = Math.min(v[0], loc.x); v[1] = Math.max(v[1], loc.x); } };
    for (const t of day.trips) {
      const big = t.some(([k]) => day.orders[k].units > d.toteUnits), stops = new Map(), file = new Map();
      for (const [k, from, n] of t) {
        const o = day.orders[k];
        if (o.units <= d.toteUnits) { for (const l of o.lines) { at(stops, l.sku); at(file, l.sku); } continue; }
        // The engine's cut (routing.js batchStops): the order's units in file order, tote-sized pieces.
        const units = o.lines.flatMap((l) => Array(l.qty).fill(l.sku));
        for (const sku of units.slice(from, from + n)) at(file, sku);
      }
      out.trips.push({ orders: t.map(([k]) => day.orders[k].id), big, length: big ? null : rc.tripLength(stops, c.geometry), fileLength: rc.tripLength(file, c.geometry) });
    }
  }
  return out;
}
const formOf = (rm) => ({ aisles: rm.aisles, aisleLengthM: rm.aisleLengthM, aisleWidthM: rm.aisleWidthM, levels: rm.levels, productsPerShelf: rm.productsPerShelf });

/** Every term for one run; failures are sentences. */
function terms(label, { fill, record, sim, walked: walkedM }, countTrips, countMetres) {
  const fails = [], g = fill.count.geometry, t = sim.traffic, io = sim.io;
  if (record.status !== "ok" || !record.finished) fails.push(`the run is ${record.status}, finished ${record.finished}`);
  const plans = [...sim.issuedPlans.values()].flat().map((p) => p.plan);
  const spot = t.packingQueueSpot(0), U = Math.abs(spot.x - io.x) + Math.abs(spot.z - io.z);
  const A = polylineLength(t.stagingApproachWaypoints(0)), B = polylineLength([spot, ...t.stagingReturnWaypoints(0, spot.x, spot.z)]);
  const D = U - ((Math.abs(spot.x - io.x) - 1.6) + Math.hypot(1.6, Math.abs(spot.z - io.z)));
  if (Math.abs(U + A + B - D - rc.PACKING_LEGS_M) > 1e-9) fails.push(`packing legs: U + A + B - D = ${(U + A + B - D).toFixed(4)} m, the count has ${rc.PACKING_LEGS_M.toFixed(4)} m a trip`);
  const countAisles = countMetres - countTrips.length * rc.PACKING_LEGS_M; // the count without its packing legs
  let planSum = 0, engineSum = 0, legs = 0, worstU = 0;
  const lengths = plans.map((pl) => {
    const stops = new Map();
    for (const s of pl.stops) { const a = Number(s.locId.slice(0, 2)) - 1, x = s.slot.x, v = stops.get(a); if (!v) stops.set(a, [x, x]); else { v[0] = Math.min(v[0], x); v[1] = Math.max(v[1], x); } }
    const c = rc.tripLength(stops, g);
    worstU = Math.max(worstU, Math.abs(pl.totalDistance - c - U));
    planSum += pl.totalDistance; engineSum += c;
    const w = [{ x: io.x, z: io.z }, ...pl.waypoints];
    legs += 1 + w.filter((q, i) => i && Math.abs(q.x - w[i - 1].x) < 1e-9 && [g.backX, g.frontX].some((x) => Math.abs(q.x - x) < 1e-9) && Math.abs(q.z - w[i - 1].z) > 1e-9).length;
    return { orders: [...new Set(pl.stops.map((s) => String(s.orderId)))], length: c };
  });
  if (worstU > 1e-9) fails.push(`U: a plan differs from the count's walk over its stops + U (${U.toFixed(2)} m) by ${worstU.toExponential(2)} m`);
  const left = walkedM - planSum - plans.length * (A + B - D);
  if (left < -EPS || left > 0.6 * legs + EPS) fails.push(`L: ${left.toFixed(3)} m left over is outside [0, 0.6 x ${legs} lane legs]`);
  // Trips one by one: the same orders in the same order; equal walks except where a piece of a large order rides.
  const n = Math.min(plans.length, countTrips.length);
  let sameOrders = plans.length === countTrips.length, bigTrips = 0, bigDiff = 0;
  for (let i = 0; i < n; i++) {
    const a = lengths[i].orders.slice().sort().join(), b = [...new Set(countTrips[i].orders)].sort().join();
    if (a !== b) sameOrders = false;
    if (countTrips[i].big) {
      bigTrips++;
      if (Math.abs(lengths[i].length - countTrips[i].fileLength) > EPS) fails.push(`trip ${i + 1}: a large order cut in file order walks ${countTrips[i].fileLength.toFixed(3)} m by the count, the engine ${lengths[i].length.toFixed(3)} m`);
    }
    else if (Math.abs(lengths[i].length - countTrips[i].length) > EPS) { sameOrders = false; fails.push(`trip ${i + 1}: no large order, the engine walks ${lengths[i].length.toFixed(3)} m and the count ${countTrips[i].length.toFixed(3)} m`); }
  }
  const diff = engineSum - countAisles;
  if (!sameOrders) fails.push(`trips: ${plans.length} in the engine against ${countTrips.length} counted, or not the same orders one by one`);
  if (!countTrips.some((x) => x.big) && Math.abs(diff) > EPS) fails.push(`trips: same trips, no large order, and still ${diff.toFixed(3)} m apart`);
  bigDiff = diff; // all of it sits in trips with a piece of a large order (the trips without one are equal, checked above)
  return { label, fails, trips: plans.length, countTrips: countTrips.length, bigTrips, U, A, B, D, legs, left, walked: walkedM, planSum, engineSum, countMetres, countLegs: countTrips.length * rc.PACKING_LEGS_M, diff, bigDiff };
}

// ---------- the runs ----------
const RULES = [
  { name: "sellers", file: "people/webshop.csv", day: "2026-11-03", places: () => ({ rule: "sellers" }) },
  { name: "scattered", file: "orders.csv", day: null, places: (i) => ({ rule: "scattered", seed: 101 + i }) },
  { name: "given", file: "orders.csv", day: null, places: (i, room) => {
    const from = fillRoom(room, sample("orders.csv"), { places: { rule: "scattered", seed: 7001 + i } });
    return { rule: "given", list: Object.fromEntries(from.layout.placement.map(([id, p]) => [p, id])) };
  } },
];
const rows = [];
let failed = 0;
rooms.forEach((room, i) => {
  for (const rule of RULES) {
    const places = rule.places(i, room);
    // Phase 1: one wave of the day, at once.
    const one = run(rule.file, rule.day, room, places, true);
    const c1 = countByWaves(one.fill, one.sim);
    const p1 = terms(`room ${i + 1} ${rule.name} one wave`, one, c1.trips, one.fill.count.walking.metres);
    // Phase 2: as people builds it.
    const two = run(rule.file, rule.day, room, places, false);
    const c2 = countByWaves(two.fill, two.sim);
    const p2 = terms(`room ${i + 1} ${rule.name} people's waves`, two, c2.trips, c2.metres);
    p2.waveCost = c2.metres - two.fill.count.walking.metres; p2.waves = two.sim.waves.length; p2.dayTrips = two.fill.day.trips.length;
    for (const p of [p1, p2]) {
      rows.push({ room, rule: rule.name, ...p });
      if (p.fails.length) { failed++; console.log(`FAIL ${p.label} ${JSON.stringify(room)}: ${p.fails.join("; ")}`); }
      else if (!quiet) console.log(`ok   ${p.label}: ${p.trips} trips, walked ${p.walked.toFixed(1)} m = count ${p.countMetres.toFixed(1)} (of it ${p.trips} x packing legs U ${p.U.toFixed(2)} + A ${p.A.toFixed(2)} + B ${p.B.toFixed(2)} - D ${p.D.toFixed(2)})${Math.abs(p.diff) > EPS ? ` ${p.diff >= 0 ? "+" : ""}${p.diff.toFixed(1)} (large orders cut otherwise)` : ""} + lanes ${p.left.toFixed(1)} on ${p.legs} legs${p.waveCost !== undefined ? `; waves (${p.waves}) cost ${p.waveCost >= 0 ? "+" : ""}${p.waveCost.toFixed(1)} m, ${p.trips - p.dayTrips >= 0 ? "+" : ""}${p.trips - p.dayTrips} trips` : ""}`);
    }
  }
});

// ---------- the sums ----------
const sum = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
const ph1 = rows.filter((x) => /one wave/.test(x.label)), ph2 = rows.filter((x) => /people/.test(x.label));
const share = (xs, f) => (100 * sum(xs, f) / sum(xs, (x) => x.walked)).toFixed(1);
console.log(`\n${rows.length} runs over ${rooms.length} rooms (${redrawn} draws too small for 117 products, drawn again), ${failed} failed.`);
for (const [name, xs] of [["one wave", ph1], ["people's waves", ph2]]) {
  console.log(`${name}: walked ${sum(xs, (x) => x.walked).toFixed(0)} m; the count's ${sum(xs, (x) => x.countMetres).toFixed(0)} m (${share(xs, (x) => x.countMetres)} %), of it packing legs ${sum(xs, (x) => x.countLegs).toFixed(0)} m (${share(xs, (x) => x.countLegs)} %, U + A + B - D ${Math.min(...xs.map((x) => x.U + x.A + x.B - x.D)).toFixed(4)} to ${Math.max(...xs.map((x) => x.U + x.A + x.B - x.D)).toFixed(4)} m a trip in all ${new Set(xs.map((x) => JSON.stringify(x.room))).size} rooms); lanes ${sum(xs, (x) => x.left).toFixed(0)} m (${share(xs, (x) => x.left)} %); large orders cut otherwise ${sum(xs, (x) => x.bigDiff).toFixed(1)} m (${share(xs, (x) => x.bigDiff)} %)`);
}
const big = ph1.filter((x) => x.rule !== "sellers");
console.log(`large orders: ${big.filter((x) => Math.abs(x.diff) > EPS).length} of ${big.length} runs on orders.csv differ, by ${Math.min(...big.map((x) => x.diff)).toFixed(1)} to ${Math.max(...big.map((x) => x.diff)).toFixed(1)} m (${Math.min(...big.map((x) => 100 * x.diff / x.countMetres)).toFixed(1)} to ${Math.max(...big.map((x) => 100 * x.diff / x.countMetres)).toFixed(1)} % of the count)`);
console.log(`waves (people's job against one wave of the day, by the count): ${Math.min(...ph2.map((x) => 100 * x.waveCost / (x.countMetres - x.waveCost))).toFixed(1)} to ${Math.max(...ph2.map((x) => 100 * x.waveCost / (x.countMetres - x.waveCost))).toFixed(1)} % more metres`);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `room_metres: ${failed} failed` : "room_metres: every term holds");
process.exitCode = failed ? 1 : 0;
