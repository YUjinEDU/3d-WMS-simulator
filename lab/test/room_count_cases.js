"use strict";
// The cases of lab/lib/roomCount.js: pencil cases worked out by hand, the engine's route on the same places, a brute-force
// shortest tour, and relations that must hold. Used by test_room_count.js and by mutate_room_count.js, which plants an error
// in roomCount.js and checks that these cases catch it. Each case throws (assert) when it fails; `say` prints a line.
const assert = require("node:assert/strict");
const rc = require("../lib/roomCount");

// The packing legs of one trip by hand (scripts/test_floor.js, test_tote.js A): from the first waiting place 0.8 m east to
// the walkway, 1.2 m along it to I/O's row, 2.55 m west to I/O (4.55); from I/O 3.75 - 1.6 m along its row, then straight
// hypot(1.6, 0.9) to the unload place (3.986); back: 1.2 to the walkway, 0.3 along it, 0.8 west to the place (2.3). 10.836 m.
const K = 4.55 + (2.15 + Math.hypot(1.6, 0.9)) + 2.3;
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not ${b} (within ${tol})`);
// A day of orders from compact rows: [order, product, qty, day, minute].
const itemsOf = (rows) => rows.map(([order, sku, qty, day = "2026-01-05", t = 0], row) => ({ line: row + 2, row, order, sku, qty, time: t, day }));
const prep = (rows, day = "2026-01-05", opts) => rc.prepareDay(rc.dayInputs(itemsOf(rows)), day, opts);
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const shuffle = (a, r) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// The test_floor.js room of the pilot (scripts/test_floor.js section 6 on its branch): 4 aisles of 5 bays, 1.5 m clear.
const FOUR = { aisles: 4, aisleLengthM: 6, aisleWidthM: 1.5, levels: 4 };
// The review's rooms (docs/design/two-rooms-review.md): 7 aisles of 6 bays, 2 shelves, 6 products a shelf; 1.2 or 2.4 m clear.
const NARROW = { aisles: 7, aisleLengthM: 7.2, aisleWidthM: 1.2, levels: 2, productsPerShelf: 6 };
const WIDE = { ...NARROW, aisleWidthM: 2.4 };

/** One order of the given places in a room: the metres of its one trip from I/O and back (a list of the places it stands at);
 *  the packing legs, the same on every trip, are left out here and checked on their own below. */
function oneOrder(room, placeIds) {
  const rows = placeIds.map((_, k) => ["O1", "P" + k, 1]), list = Object.fromEntries(placeIds.map((id, k) => ["P" + k, id]));
  const r = rc.countRoom(room, prep(rows, "2026-01-05", { toteUnits: Math.max(4, placeIds.length) }), { rule: "given", list });
  assert.ok(r.ok, r.problems.join("; "));
  assert.equal(r.walking.trips, 1);
  near(r.walking.packingLegsM, K, 1e-12, "one trip, one packing legs");
  return r.walking.metres - K;
}

const cases = [];
const test = (name, run) => cases.push([name, run]);

test("pencil: the pilot's floor by hand, places of one and three", () => {
  // 4 aisles, pitch 1.5 + 2 x 0.5 = 2.5 m, block 10 m wide; bays from x 1.5 to 7.5; back cross aisle line x 0.75, front
  // x 7.5 + 1.25 = 8.75; aisle lines z 1.25, 3.75, 6.25, 8.75; packing (the pilot's I/O) at z 6.25, the south middle aisle.
  const g = rc.geometryOf(rc.normalizeRoom(FOUR).room);
  assert.deepEqual([g.rows, g.backX, g.frontX, g.ioZ, g.widthM], [[1.25, 3.75, 6.25, 8.75], 0.75, 8.75, 6.25, 10]);
  near(g.depthM, 1.5 + 6 + 2.5 + 4, 1e-9, "depth: back cross aisle, racks, front cross aisle, packing strip");
  // 01-N-01-2 (aisle 1, bay 1 at x 2.1): 5 along the front + 2 x (8.75 - 2.1) + 5 back = 23.3; through to the back and round would be 26.
  near(oneOrder(FOUR, ["01-N-01-2"]), 23.3, 1e-9, "one place, deep in a side aisle");
  // 02-S-05-1 (aisle 2, bay 5 at x 6.9): 2.5 + 2 x 1.85 + 2.5 = 8.7.   04-N-03-4 (aisle 4, bay 3 at x 4.5): 2.5 + 2 x 4.25 + 2.5 = 13.5.
  near(oneOrder(FOUR, ["02-S-05-1"]), 8.7, 1e-9, "one place, front bay");
  near(oneOrder(FOUR, ["04-N-03-4"]), 13.5, 1e-9, "one place, middle bay");
  // All three: aisle 4 in and out (2.5 + 8.5), along the front to aisle 2 (5), through it to the back (8), along the back to
  // aisle 1 (2.5), through it to the front (8), back to packing (5) = 39.5. These are the pilot's own hand numbers (test_floor.js).
  near(oneOrder(FOUR, ["01-N-01-2", "02-S-05-1", "04-N-03-4"]), 39.5, 1e-9, "three places");
});

test("pencil: five places, the dynamic programme by hand", () => {
  // The narrow room: pitch 1.2 + 1 = 2.2, aisle lines z 1.1, 3.3, 5.5, 7.7, 9.9, 12.1, 14.3; packing at z 7.7 (aisle 4, the
  // middle one). Bays x 1.5 + (b - 0.5) x 1.2: bay 1 at 2.1, 3 at 4.5, 5 at 6.9, 6 at 8.1. Front line 8.7 + 1.25 = 9.95,
  // back line 0.75, through an aisle 9.2. In and out from the front 2 (9.95 - x): bay 6 3.7, bay 1 15.7, bay 3 10.9, bay 5 6.1;
  // from the back 2 (x - 0.75): bay 6 14.7, bay 1 2.7, bay 3 7.5, bay 5 12.3.
  // Places: aisle 1 bay 6, aisle 2 bay 1, aisle 4 bay 6, aisle 5 bay 3, aisle 7 bay 5.
  // Sweep from aisle 1 up, best (front, back) after each aisle:
  //   aisle 1 (6.6 from packing): front 6.6 + 3.7 = 10.3, back 6.6 + 9.2 = 15.8
  //   aisle 2 (+2.2): front min(10.3 + 15.7, 15.8 + 9.2) + 2.2 = 27.2, back min(10.3 + 9.2, 15.8 + 2.7) + 2.2 = 20.7
  //   aisle 4 (+4.4): front min(27.2 + 3.7, 20.7 + 9.2) + 4.4 = 34.3, back min(27.2 + 9.2, 20.7 + 14.7) + 4.4 = 39.8
  //   aisle 5 (+2.2): front min(34.3 + 10.9, 39.8 + 9.2) + 2.2 = 47.4, back min(34.3 + 9.2, 39.8 + 7.5) + 2.2 = 45.7
  //   aisle 7 (+4.4): front min(47.4 + 6.1, 45.7 + 9.2) + 4.4 = 57.9, back min(47.4 + 9.2, 45.7 + 12.3) + 4.4 = 61.0
  //   home 6.6 from the front: 64.5 (from the back 61.0 + 9.2 + 6.6 = 76.8). Sweeping down gives 64.5 as well.
  // The walk: through aisle 1 to the back, aisle 2 in and out from the back, along the back to aisle 4, through it to the
  // front, aisles 5 and 7 in and out from the front, home. All five from the front alone: 26.4 along it + 40.1 = 66.5.
  near(oneOrder(NARROW, ["01-N-06-1", "02-S-01-1", "04-N-06-2", "05-S-03-1", "07-N-05-2"]), 64.5, 1e-9, "five places");
});

test("pencil: the review's case, 24 trips for one product, both maps", () => {
  // Product 73 by past sales: 72 products sold more on the other days. Each aisle/bay holds 2 faces x 2 shelves x 6 = 24.
  // Narrow: the middle aisle's front bay 0.6 (ranks 1-24), its next bay 1.8 (25-48), the neighbouring aisles' front bays
  // 0.6 + 2.2 = 2.8 (49-96): rank 73 there, 2 x (1.25 + 0.6 + 2.2) = 8.1 a trip. Wide: 0.6, 1.8, 3.0 (49-72), the neighbours'
  // front bays 0.6 + 3.4 = 4.0 (73-120): 2 x (1.25 + 0.6 + 3.4) = 10.5 a trip.
  const rows = [];
  for (let p = 1; p <= 1008; p++) rows.push(["H" + p, `S${String(p).padStart(4, "0")}`, Math.max(1, 2000 - p), "2026-01-04"]);
  for (let k = 1; k <= 24; k++) rows.push(["F" + k, "S0073", 4, "2026-01-05", k]);
  const day = prep(rows);
  assert.equal(day.trips.length, 24);
  const guessed = rc.compareRooms(NARROW, WIDE, day, { rule: "sellers" });
  assert.equal(guessed.now.fit.places, 1008);
  // Each trip also walks the packing legs K, the same in both rooms; the difference stays.
  near(guessed.now.walking.perTripM, 8.1 + K, 1e-9, "narrow, guessed"); near(guessed.changed.walking.perTripM, 10.5 + K, 1e-9, "wide, guessed");
  near(guessed.now.walking.metres, 194.4 + 24 * K, 1e-9, "narrow total"); near(guessed.diff.metres, 252 - 194.4, 1e-9, "the difference");
  // Actual: narrow at the back of the middle aisle, bay 1: 2 x (1.25 + 6.6) = 15.7; wide at its front: 2 x (1.25 + 0.6) = 3.7.
  // The list needs to name only the products the day orders; the others stand anywhere else and do not walk today.
  const at = (room, id) => rc.countRoom(room, day, { rule: "given", list: { S0073: id } });
  near(at(NARROW, "04-N-01-1").walking.perTripM, 15.7 + K, 1e-9, "narrow, actual");
  near(at(WIDE, "04-N-06-1").walking.perTripM, 3.7 + K, 1e-9, "wide, actual");
});

test("trips: next fit by units, big orders cut in totes, rows in any order", () => {
  // Orders of 3, 2, 1, 6 and 1 units: [3] (2 does not fit), [2, 1], [4 of the 6], [2 of the 6, 1].
  const day = prep([["A", "p1", 3, undefined, 1], ["B", "p2", 2, undefined, 2], ["C", "p3", 1, undefined, 3], ["D", "p4", 5, undefined, 4], ["D", "p5", 1, undefined, 4], ["E", "p6", 1, undefined, 5]]);
  assert.deepEqual(day.trips.map((t) => t.map(([, , n]) => n)), [[3], [2, 1], [4], [2, 1]]);
  assert.equal(day.trips.length, 4);
});

test("best sellers never by the day answered", () => {
  // Two files equal on the other days and different on the day answered: the same ranking.
  const other = [["X1", "a", 5, "2026-01-04"], ["X2", "b", 3, "2026-01-04"], ["X3", "c", 1, "2026-01-04"]];
  const d1 = prep([...other, ["T1", "c", 9], ["T2", "a", 1]]), d2 = prep([...other, ["T1", "a", 1], ["T2", "b", 1], ["T3", "c", 1]]);
  assert.deepEqual(rc.rankProducts(d1, { rule: "sellers" }).order, ["a", "b", "c"]);
  assert.deepEqual(rc.rankProducts(d2, { rule: "sellers" }).order, ["a", "b", "c"]);
  // A product sold only today stands behind every product the other days sold.
  const d3 = prep([...other, ["T1", "z", 50]]);
  assert.deepEqual(rc.rankProducts(d3, { rule: "sellers" }).order, ["a", "b", "c", "z"]);
  assert.match(rc.countRoom(FOUR, prep([["T1", "a", 1]]), { rule: "sellers" }).problems[0], /hindsight/);
});

test("fit: places, floor, the building, and the smallest change that would fit", () => {
  const day = prep(Array.from({ length: 400 }, (_, k) => ["O" + k, "p" + k, 1]));
  // 4 aisles x 2 faces x 5 bays x 4 shelves x 6 = 960 places; 4 x 2.5 = 10 m wide, 14 m deep.
  const r = rc.countRoom({ ...FOUR, buildingWidthM: 10, buildingDepthM: 14 }, day, { rule: "scattered" });
  assert.deepEqual([r.fit.places, r.fit.products, r.fit.spare, r.fit.fitsBuilding], [960, 400, 560, true]);
  // 2 shelves and 2 products a shelf: 4 x 2 x 5 x 2 x 2 = 160 places for 400 products, 240 missing. A shelf more gives 240
  // (still short), so: 4 shelves (320), no; 5 shelves 400 yes, with no more floor. 10 aisles: 400 but 25 m wide.
  const small = rc.countRoom({ ...FOUR, levels: 2, productsPerShelf: 2, buildingWidthM: 20, buildingDepthM: 20 }, day, { rule: "scattered" });
  assert.equal(small.ok, false); assert.equal(small.fit.spare, -240); assert.equal(small.walking, null);
  assert.deepEqual([small.change.best.key, small.change.best.to, small.change.best.places], ["levels", 5, 400]);
  // Bays: 10 bays give 4 x 2 x 10 x 2 x 2 = 320, not enough; aisles: 10 aisles are 25 m, over the 20 m building: no aisle option.
  assert.deepEqual(small.change.options.map((o) => o.key), ["levels"]);
  // Too wide for the building: 6 aisles are 15 m in a 12 m building; 4 aisles (10 m) hold 960 >= 400.
  const wide = rc.countRoom({ ...FOUR, aisles: 6, buildingWidthM: 12, buildingDepthM: 20 }, day, { rule: "scattered" });
  assert.equal(wide.fit.fitsBuilding, false); assert.ok(wide.walking, "a room over the edge is still counted, and said");
  // 5 aisles are 12.5 m, over; narrower aisles give 6 x 2.2 = 13.2 m at the least, over; shorter aisles change no width.
  assert.deepEqual([wide.change.best.key, wide.change.best.to, wide.change.options.length], ["aisles", 4, 1]);
});

test("move over: products keep their order along the walk, into a smaller and a larger room", () => {
  // 400 products scattered over 4 aisles x 5 bays x 4 shelves x 6 = 960 places; carried to rooms of 480 and 1,440 places.
  const rows = Array.from({ length: 400 }, (_, k) => ["O" + k, "p" + String(k).padStart(3, "0"), 1, "2026-01-05", k]);
  rows.push(["H", "p000", 1, "2026-01-04"]);
  const day = prep(rows);
  for (const changed of [{ ...FOUR, levels: 2 }, { ...FOUR, aisles: 6 }]) {
    const c = rc.compareRooms(FOUR, changed, day, { rule: "scattered", seed: 3 });
    assert.ok(c.now.ok && c.changed.ok, [...c.now.problems, ...c.changed.problems].join("; "));
    const walk = (room) => { const r = rc.normalizeRoom(room).room; return rc.placesOf(r, rc.geometryOf(r)).walkIndex; };
    const a = walk(FOUR), b = walk(changed);
    const order = (m, key) => c.moves.slice().sort((x, y) => m.get(x[key]) - m.get(y[key]) || (x.product < y.product ? -1 : 1)).map((x) => x.product);
    // Shelves, not cells: products on one shelf share a place; compare shelf numbers along the walk pairwise.
    const before = new Map(c.moves.map((x) => [x.product, a.get(x.from)])), after = new Map(c.moves.map((x) => [x.product, b.get(x.to)]));
    const seq = order(a, "from");
    for (let i = 1; i < seq.length; i++) assert.ok(after.get(seq[i - 1]) <= after.get(seq[i]) || before.get(seq[i - 1]) === before.get(seq[i]), `${seq[i - 1]} and ${seq[i]} change their order (${changed.levels} shelves, ${changed.aisles} aisles)`);
  }
});

test("pencil: how long the busiest aisle is occupied, and its share of the day's work", () => {
  // FOUR: racks from x 1.5 to 7.5 (6 m). P0 at 02-N-05-2 (aisle 2, bay 5, x 6.9), P1 at 02-S-01-1 (aisle 2, bay 1, x 2.1).
  // O1: 3 of P0. O2: 2 of P0 and 1 of P1. A tote of 4: O1 is trip 1, O2 does not fit beside it and is trip 2.
  // Trip 1, aisle 2: one visit, 3 units; least walking inside 2 x (7.5 - 6.9) = 1.2 m (in and out from the front).
  // Trip 2, aisle 2: two visits, 3 units; places at 2.1 and 6.9: from the front 2 x 5.4, from the back 2 x 5.4, through 6 m.
  //   The count's own route goes in and out from the front (10.8 m inside; through would need the long way round), but the
  //   limit takes the least any way needs: 6 m.
  // Aisle 2: 3 visits x 15.1 + 3 further units x 0.9 + 7.2 m / 1.2 m/s = 45.3 + 2.7 + 6 = 54 s = 0.9 min. Other aisles: 0.
  // Walking: trip 1 8.7 m (the pilot's hand number), trip 2 2.5 + 2 x (8.75 - 2.1) + 2.5 = 18.3 m; 27 m, and the packing legs
  // 2 K: (27 + 2 K) / 1.2 s. Worked: that + 45.3 + 2.7 s; the busiest aisle's share 0.9 min of it.
  const rows = [["O1", "P0", 3, "2026-01-05", 0], ["O2", "P0", 2, "2026-01-05", 1], ["O2", "P1", 1, "2026-01-05", 1]];
  const list = { P0: "02-N-05-2", P1: "02-S-01-1" };
  const r = rc.countRoom(FOUR, prep(rows), { rule: "given", list }), o = r.occupancy;
  assert.equal(r.walking.trips, 2);
  near(r.walking.metres, 27 + 2 * K, 1e-9, "walking");
  const worked = ((27 + 2 * K) / 1.2 + 45.3 + 2.7) / 60;
  assert.deepEqual(o.perAisle.map((a) => a.visits), [0, 3, 0, 0]);
  assert.deepEqual(o.perAisle.map((a) => a.units), [0, 6, 0, 0]);
  near(o.perAisle[1].walkM, 7.2, 1e-9, "least walking inside aisle 2");
  near(o.busiest.minutes, 0.9, 1e-9, "aisle 2 occupied");
  assert.equal(o.busiest.aisle, 2);
  near(o.workedMinutes, worked, 1e-9, "people-minutes worked");
  near(o.busiest.share, 0.9 / worked, 1e-9, "share");
  assert.deepEqual(o.busiest.products.map((p) => [p.product, p.visits, p.place]), [["P0", 2, "02-N-05-2"], ["P1", 1, "02-S-01-1"]]);
  // Seconds as given: 10 s a visit and nothing for further units: 30 + 6 = 36 s.
  near(rc.countRoom(FOUR, prep(rows, "2026-01-05", { visitSec: 10, unitSec: 0 }), { rule: "given", list }).occupancy.busiest.minutes, 0.6, 1e-9, "own seconds");
  assert.throws(() => prep(rows, "2026-01-05", { visitSec: -1 }), /visitSec/);
});

test("pencil: an order put in early can lower an aisle's walking, never its time at places", () => {
  // Q, R and Z stand in aisle 1, P in aisle 2 at 02-N-05-2 (1.2 m in and out). Orders Q x3, P, P, R x3 in this order fill
  // the totes [Q3 P] [P R3]: aisle 2 is walked into twice. Put Z x1 in first and they fill [Z Q3] [P P] [R3]: once.
  // Aisle 2 before: 2 visits x 15.1 + 2 x 1.2 m / 1.2 m/s = 32.2 s; after: 30.2 + 1 = 31.2 s. Its time at places (30.2 s)
  // stays: a row is a visit whichever tote it lands in. So "never falls when orders are added" holds for orders added later
  // in the day, and for the time at places wherever they are added.
  const list = { P: "02-N-05-2", Q: "01-N-05-2", R: "01-N-04-2", Z: "01-N-03-2" };
  const rows = [["O1", "Q", 3, "2026-01-05", 1], ["O2", "P", 1, "2026-01-05", 2], ["O3", "P", 1, "2026-01-05", 3], ["O4", "R", 3, "2026-01-05", 4]];
  const a2 = (rs) => rc.countRoom(FOUR, prep(rs), { rule: "given", list }).occupancy.perAisle[1];
  const before = a2(rows), after = a2([["O0", "Z", 1, "2026-01-05", 0], ...rows]);
  near(before.minutes * 60, 32.2, 1e-9, "before"); near(after.minutes * 60, 31.2, 1e-9, "after");
  near(before.atPlacesMin, after.atPlacesMin, 1e-12, "time at places");
});

test("pencil: best sellers at the fronts of all aisles, against the aisles beside packing first", () => {
  // FOUR: 4 aisles of 5 bays, 4 shelves of 6; packing level with aisle 3. P0..P48 sold 100, 99, ... 52 units on the 4th;
  // the 5th, the day answered, has one order of P0 and P48. Aisle 3's front bay holds 2 faces x 4 shelves x 6 = 48 products.
  // Beside packing first (the pilot's): P0-P47 fill aisle 3's front bay, and P48 goes one bay further in, 03-N-04-2 (1.8 m
  //   into the aisle, against 0.6 m in and 2.5 m across for aisle 2 or 4), so the trip is in and out of aisle 3 to bay 4's
  //   middle, x 5.7: 2 x (8.75 - 5.7) = 6.1 m.
  // Fronts: P48 goes to the next front bay, the aisles 2.5 m across first, shelf 2 first, the id first: 02-N-05-2. The trip:
  //   2.5 across to aisle 2, 2 x (8.75 - 6.9) = 3.7 in and out, 2.5 back to aisle 3, 3.7 in and out: 12.4 m. Each with one trip's packing legs.
  const rows = Array.from({ length: 49 }, (_, k) => [`H${k}`, `P${k}`, 100 - k, "2026-01-04", k]);
  rows.push(["A1", "P0", 1, "2026-01-05", 0], ["A1", "P48", 1, "2026-01-05", 0]);
  const day = prep(rows), at = (r, p) => rc.placesOf(r.room, r.geometry).locs[Math.floor(r.slotOf.get(p) / r.room.productsPerShelf)].id;
  const beside = rc.countRoom(FOUR, day, { rule: "sellers" }), front = rc.countRoom(FOUR, day, { rule: "fronts" });
  assert.deepEqual([at(beside, "P0"), at(beside, "P47"), at(beside, "P48")], ["03-N-05-2", "03-S-05-4", "03-N-04-2"]);
  assert.deepEqual([at(front, "P0"), at(front, "P47"), at(front, "P48")], ["03-N-05-2", "03-S-05-4", "02-N-05-2"]);
  // One trip each, and its packing legs K.
  near(beside.walking.metres, 6.1 + K, 1e-9, "beside packing first");
  near(front.walking.metres, 12.4 + K, 1e-9, "fronts");
  assert.throws(() => { const r = rc.countRoom(FOUR, prep([["A", "P0", 1]]), { rule: "fronts" }); if (r.problems.length) throw Error(r.problems[0]); }, /other days/);
});

test("refused in words: numbers the form does not allow", () => {
  const p = rc.countRoom({ aisles: 21, aisleLengthM: 7, aisleWidthM: 3, levels: 9 }, prep([["A", "a", 1]]), { rule: "scattered" }).problems;
  assert.equal(p.length, 4);
  for (const s of p) assert.ok(typeof s === "string" && !/undefined|NaN/.test(s), s);
});

module.exports = { cases, near, itemsOf, prep, rng, shuffle, oneOrder, FOUR, NARROW, WIDE };
