"use strict";
// lab/lib/roomCount.js, about ten seconds: node lab/test/test_room_count.js
// The hand cases (room_count_cases.js), then: the engine's own route on the same places, a brute-force shortest tour, the
// relations that must hold, the pilot's geometry when it is in this tree, the time a key press takes, the published
// formulas, and four planted errors that these checks must catch (mutate_room_count.js).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const rc = require("../lib/roomCount");
const { cases, near, itemsOf, prep, rng, shuffle, FOUR, NARROW, WIDE } = require("./room_count_cases");
const { planWaveRoute } = require("../../src/core/footwear/routing");
const formulas = require("./room_count_formulas");

let failed = 0;
const run = (name, fn) => {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message.split("\n").join("\n     ")}`); }
};
for (const [name, fn] of cases) run(name, fn);

// Random trips of 1 to 4 places in a room: Map aisle -> [min x, max x], and the places themselves.
function randomTrip(room, g, r, n) {
  const places = [];
  for (let k = 0; k < n; k++) {
    const aisle = Math.floor(r() * room.aisles), bay = Math.floor(r() * room.bays);
    places.push({ aisle, x: g.rackX0 + (bay + 0.5) * rc.PILOT.bayLen });
  }
  const stops = new Map();
  for (const p of places) { const s = stops.get(p.aisle); if (!s) stops.set(p.aisle, [p.x, p.x]); else { s[0] = Math.min(s[0], p.x); s[1] = Math.max(s[1], p.x); } }
  return { places, stops };
}
const ROOMS = [];
// Over the form's range (1 to 20 aisles of 2.4 to 30 m since 2026-12-27) and inside it.
for (const aisles of [1, 2, 3, 4, 5, 7, 8, 12, 13, 20]) for (const aisleLengthM of [2.4, 3.6, 7.2, 12, 30]) for (const aisleWidthM of [1.2, 1.8, 2.4]) ROOMS.push({ aisles, aisleLengthM, aisleWidthM, levels: 2 });

run("the engine's route (routing.js planWaveRoute) on the same places: equal", () => {
  // One block as planWaveRoute reads it: LC is the back line, CC the front, no third line (every place is west of CC).
  let n = 0;
  for (const input of ROOMS) for (const packing of rc.PACKING_SIDES) {
    const room = rc.normalizeRoom({ ...input, packing }).room, g = rc.geometryOf(room), r = rng(room.aisles * 1000 + room.bays * 10 + room.aisleWidthM * 10 + rc.PACKING_SIDES.indexOf(packing));
    const floor = { corridors: [{ x: g.backX }, { x: g.frontX }, { x: Infinity }] }, T = { x: (v) => v, z: (v) => v };
    for (let t = 0; t < 60; t++) {
      const { places, stops } = randomTrip(room, g, r, 1 + (t % 4));
      const engine = planWaveRoute(places.map((p, k) => ({ loc: { sx: p.x, aisleY: g.rows[p.aisle], id: String(k) }, slot: { x: p.x } })), floor, T, { x: g.frontX, z: g.ioZ }).totalDistance;
      near(rc.tripLength(stops, g), engine, 1e-6, `${JSON.stringify(input)} packing ${packing} trip ${t}`);
      n++;
    }
  }
  console.log(`     ${n} random trips in ${ROOMS.length} rooms, the table in the middle and at both ends: the count equals the engine's route to 1e-6 m`);
});

// The shortest tour on the walking graph, by a different program: nodes on the two cross-aisle lines and the places,
// Floyd-Warshall, then every order of the places. Never longer than the count; how often the count is longer is printed.
function shortestTour(room, g, places) {
  const nodes = [], id = (x, z) => { const k = nodes.findIndex((p) => Math.abs(p.x - x) < 1e-9 && Math.abs(p.z - z) < 1e-9); return k >= 0 ? k : nodes.push({ x, z }) - 1; };
  const edges = [], link = (a, b) => edges.push([a, b, Math.abs(nodes[a].x - nodes[b].x) + Math.abs(nodes[a].z - nodes[b].z)]);
  const home = id(g.frontX, g.ioZ);
  const frontZ = [...new Set([...g.rows, g.ioZ])].sort((a, b) => a - b);
  for (let k = 1; k < frontZ.length; k++) link(id(g.frontX, frontZ[k - 1]), id(g.frontX, frontZ[k]));
  for (let k = 1; k < g.rows.length; k++) link(id(g.backX, g.rows[k - 1]), id(g.backX, g.rows[k]));
  const stopIds = places.map((p) => id(p.x, g.rows[p.aisle]));
  g.rows.forEach((z, a) => {
    const xs = [g.backX, ...places.filter((p) => p.aisle === a).map((p) => p.x), g.frontX].sort((u, v) => u - v);
    for (let k = 1; k < xs.length; k++) link(id(xs[k - 1], z), id(xs[k], z));
  });
  const N = nodes.length, D = Array.from({ length: N }, (_, i) => Array.from({ length: N }, (_, j) => (i === j ? 0 : Infinity)));
  for (const [a, b, w] of edges) { D[a][b] = Math.min(D[a][b], w); D[b][a] = Math.min(D[b][a], w); }
  for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (D[i][k] + D[k][j] < D[i][j]) D[i][j] = D[i][k] + D[k][j];
  const targets = [...new Set(stopIds)];
  let best = Infinity;
  const perm = (left, at, sum) => { if (!left.length) { best = Math.min(best, sum + D[at][home]); return; } left.forEach((t, k) => perm([...left.slice(0, k), ...left.slice(k + 1)], t, sum + D[at][t])); };
  perm(targets, home, 0);
  return best;
}

run("a brute-force shortest tour is never longer; the count's gap to it is printed", () => {
  let n = 0, longer = 0, worst = 0, sumGap = 0, sumBest = 0;
  for (const input of ROOMS) for (const [packingAt, packing] of [["pilot", "middle"], ["middle", "middle"], ["pilot", "left"], ["pilot", "right"]]) {
    const room = rc.normalizeRoom({ ...input, packingAt, packing }).room, g = rc.geometryOf(room), r = rng(7 + room.aisles * 31 + room.bays + (packingAt === "middle" ? 99 : 0) + (packing === "middle" ? 0 : packing === "left" ? 7 : 13));
    for (let t = 0; t < 40; t++) {
      const { places, stops } = randomTrip(room, g, r, 1 + (t % 4));
      const count = rc.tripLength(stops, g), best = shortestTour(room, g, places);
      assert.ok(count >= best - 1e-9, `the count ${count} is shorter than the shortest tour ${best}`);
      n++; sumGap += count - best; sumBest += best;
      if (count > best + 1e-9) { longer++; worst = Math.max(worst, (count - best) / best); }
    }
  }
  console.log(`     ${n} trips of 1-4 places: the count is the shortest in ${n - longer}, longer in ${longer} (by ${(100 * sumGap / sumBest).toFixed(2)} % of all walking, at most ${(100 * worst).toFixed(1)} % on one trip)`);
});

// A day of random orders over a file of several days, for the relations.
function randomFile(seed, { orders = 120, products = 300, days = 4 } = {}) {
  const r = rng(seed), rows = [];
  for (let d = 0; d < days; d++) for (let o = 0; o < orders; o++) {
    const lines = 1 + Math.floor(r() * r() * 6), day = `2026-01-0${d + 2}`;
    for (let l = 0; l < lines; l++) rows.push([`D${d}O${o}`, "p" + Math.floor(products * r() * r()), 1 + Math.floor(r() * r() * 3), day, o]);
  }
  return rows;
}
const ANSWER = "2026-01-05";

run("relations: equal rooms give exactly 0, for every rule", () => {
  const day = prep(randomFile(1));
  for (const room of [FOUR, NARROW, WIDE, { aisles: 12, aisleLengthM: 12, aisleWidthM: 2.4, levels: 6 }]) {
    for (const places of [{ rule: "sellers" }, { rule: "fronts" }, { rule: "scattered", seed: 1 }, { rule: "scattered", seed: 2 }]) {
      const c = rc.compareRooms(room, { ...room }, day, places);
      for (const [k, v] of Object.entries(c.diff)) assert.ok(v === 0, `${places.rule}: ${k} differs by ${v}`);
    }
    const now = rc.countRoom(room, day, { rule: "scattered", seed: 5 }), list = {};
    const locs = rc.placesOf(now.room, now.geometry).locs;
    for (const [p, k] of now.slotOf) list[p] = locs[Math.floor(k / now.room.productsPerShelf)].id;
    const c = rc.compareRooms(room, { ...room }, day, { rule: "given", list });
    for (const [k, v] of Object.entries(c.diff)) assert.ok(v === 0, `given: ${k} differs by ${v}`);
    assert.ok(c.moves.every((m) => m.from === m.to), "nothing moves between equal rooms");
  }
});

run("relations: an aisle's occupied minutes never fall when orders are added, and do not depend on who walks which trip", () => {
  const listOf = (r) => { const locs = rc.placesOf(r.room, r.geometry).locs, l = {}; for (const [p, k] of r.slotOf) l[p] = locs[Math.floor(k / r.room.productsPerShelf)].id; return l; };
  const rows = randomFile(11, { orders: 160 });
  let n = 0, rose = 0, fell = 0;
  for (const room of [FOUR, NARROW, { aisles: 8, aisleLengthM: 8.4, aisleWidthM: 1.5, levels: 3 }]) for (const rule of ["sellers", "scattered"]) {
    // The products stand where they stand: the map of the whole day, given as a list to every part of the day.
    const full = rc.countRoom(room, prep(rows), { rule, seed: 3 }), places = { rule: "given", list: listOf(full) };
    let last = null;
    for (const cut of [20, 60, 100, 140, 160]) {
      const part = prep(rows.filter((x) => x[3] !== ANSWER || x[4] < cut)), o = rc.countRoom(room, part, places).occupancy;
      // Visits, units and the least walking inside each aisle never fall (next fit: orders added later leave the earlier
      // trips as they were, and a trip given more places needs at least as much inside each aisle); so neither does the busiest.
      if (last) {
        o.perAisle.forEach((a, i) => { assert.ok(a.minutes >= last.perAisle[i].minutes - 1e-12, `${rule}, aisle ${a.aisle}: ${a.minutes} after ${last.perAisle[i].minutes} (${cut} orders)`); });
        assert.ok(o.busiest.minutes >= last.busiest.minutes - 1e-12);
        if (o.busiest.minutes > last.busiest.minutes) rose++;
      }
      assert.ok(o.busiest.minutes <= o.workedMinutes + 1e-12 && o.busiest.share > 0 && o.busiest.share <= 1);
      last = o; n++;
    }
    // Orders added earlier in the day: the time at places never falls (a row is a visit whichever tote it lands in); the
    // walking can (two rows pushed into one tote: the pencil case), and how often it does is printed.
    last = null;
    for (const cut of [140, 100, 60, 20, 0]) {
      const o = rc.countRoom(room, prep(rows.filter((x) => x[3] !== ANSWER || x[4] >= cut)), places).occupancy;
      if (last) o.perAisle.forEach((a, i) => {
        assert.ok(a.atPlacesMin >= last.perAisle[i].atPlacesMin - 1e-12, `${rule}, aisle ${a.aisle}: time at places fell`);
        if (a.minutes < last.perAisle[i].minutes - 1e-12) fell++;
      });
      last = o;
    }
    // Who walks which trip, and in what order: the trips handed out differently (here reversed and shuffled) change nothing.
    // The count takes no number of people at all.
    const day = prep(rows), o = rc.countRoom(room, day, places).occupancy;
    // (Equal to 1e-9 min: the same sums taken in another order.)
    for (const trips of [day.trips.slice().reverse(), shuffle(day.trips, rng(4))]) {
      const x = rc.countRoom(room, { ...day, trips }, places).occupancy;
      assert.deepEqual(x.perAisle.map((a) => [a.visits, a.units]), o.perAisle.map((a) => [a.visits, a.units]));
      x.perAisle.forEach((a, i) => near(a.minutes, o.perAisle[i].minutes, 1e-9, `${rule}, aisle ${a.aisle}, trips in another order`));
      near(x.workedMinutes, o.workedMinutes, 1e-9, "worked");
      assert.deepEqual([x.busiest.aisle, x.busiest.products], [o.busiest.aisle, o.busiest.products]);
    }
  }
  assert.ok(rose > 0, "the busiest aisle rose somewhere as orders were added");
  console.log(`     ${n} parts of days in 3 rooms: no aisle's minutes fell as later orders were added (the busiest rose ${rose} times); with earlier orders added, the time at places never fell and an aisle's minutes fell ${fell} times (they can: the pencil case)`);
});

run("the seconds at a place are the engine's: the mean of its draws for one visit, and its further unit", () => {
  const { PARAMETER_SPECS } = require("../../src/core/sim/parameters.js"), { VISIT_UNIT_SEC } = require("../../src/core/sim/visitUnit.js");
  const v = (k) => PARAMETER_SPECS.find((s) => s.key === k).value, tri = (a, m, b) => (a + m + b) / 3;
  // samplePickComponents: search triangular(3, searchTime, 15), touch triangular(0.82, 1, 1.22 x touchTimeMid), scan triangular(2, scanConfirmTime, 4).
  const mean = tri(3, v("searchTime"), 15) + v("touchTimeMid") * tri(0.82, 1, 1.22) + tri(2, v("scanConfirmTime"), 4);
  near(rc.VISIT_SEC, +mean.toFixed(1), 1e-9, `VISIT_SEC against the engine's mean ${mean.toFixed(3)} s`);
  assert.equal(rc.UNIT_SEC, VISIT_UNIT_SEC);
  assert.ok(v("touchTimeLow") > v("touchTimeMid") && v("touchTimeHigh") > v("touchTimeMid"), "waist height is the fastest shelf");
});

run("relations: the difference in two parts, from the number of places and from the shape", () => {
  const day = prep(randomFile(5));
  const rooms = [{ aisles: 8, aisleLengthM: 8.4, aisleWidthM: 1.5, levels: 3 }, { aisles: 9, aisleLengthM: 7.2, aisleWidthM: 1.5, levels: 3 }, { aisles: 8, aisleLengthM: 8.4, aisleWidthM: 2.0, levels: 3 },
    { aisles: 7, aisleLengthM: 8.4, aisleWidthM: 1.5, levels: 3 }, { aisles: 6, aisleLengthM: 9.6, aisleWidthM: 1.5, levels: 4 }];
  let n = 0;
  for (const places of [{ rule: "sellers" }, { rule: "fronts" }, { rule: "scattered", seed: 2 }, { rule: "scattered", seed: 7 }]) for (const now of rooms) for (const changed of rooms) {
    const c = rc.compareRooms(now, changed, day, places);
    // The parts add up to the whole, to 1e-9 m.
    for (const k of ["metres", "perOrderM", "perTripM", "minutes"]) near(c.parts.places[k] + c.parts.shape[k], c.diff[k], 1e-9, `${places.rule}: parts of ${k}`);
    // Equal numbers of places: the first part is exactly 0. Equal rooms: both are.
    if (c.now.fit.places === c.changed.fit.places) assert.equal(c.parts.places.metres, 0, "equal places, places part");
    if (now === changed) { assert.equal(c.parts.shape.metres, 0); assert.equal(c.diff.metres, 0); }
    // Exact when the middle room is a real room of whole bays (none of a bay row left empty); always so for equal places.
    assert.equal(c.parts.exact, c.parts.middle.emptyBack === 0);
    if (c.now.fit.places === c.changed.fit.places) assert.ok(c.parts.exact);
    // Best sellers already stand closed up from packing: the close-up gain is 0. (The places part is not 0 under best
    // sellers: the middle room has shorter aisles than the larger room.)
    if ((places.rule === "sellers" || places.rule === "fronts") && c.closeUp) assert.equal(c.closeUp.diff.metres, 0);
    n++;
  }
  console.log(`     ${n} pairs of rooms: the parts add up, equal places give 0 for the first part, equal rooms 0 for both`);
});

run("relations: longer aisles and wider aisles never walk less for the same places", () => {
  const day = prep(randomFile(2));
  for (const base of [{ aisles: 5, aisleLengthM: 3.6, aisleWidthM: 1.2, levels: 6 }, { aisles: 8, aisleLengthM: 4.8, aisleWidthM: 1.5, levels: 5 }]) {
    const now = rc.countRoom(base, day, { rule: "scattered", seed: 3 }), list = {}, locs = rc.placesOf(now.room, now.geometry).locs;
    for (const [p, k] of now.slotOf) list[p] = locs[Math.floor(k / now.room.productsPerShelf)].id;
    // Bay numbers count from the back, so a longer aisle keeps every place's id and moves it further from packing.
    let last = -Infinity;
    for (let bays = now.room.bays; bays <= 10; bays++) { const m = rc.countRoom({ ...base, aisleLengthM: +(bays * 1.2).toFixed(1) }, day, { rule: "given", list }).walking.metres; assert.ok(m >= last - 1e-9, `${bays} bays: ${m} < ${last}`); last = m; }
    last = -Infinity;
    for (let w = 12; w <= 24; w++) { const m = rc.countRoom({ ...base, aisleWidthM: w / 10 }, day, { rule: "given", list }).walking.metres; assert.ok(m >= last - 1e-9, `${w / 10} m: ${m} < ${last}`); last = m; }
  }
  // Under best sellers the places are filled again in each room; it holds there too on this day (printed, not a law).
  const s = [3.6, 6, 8.4, 12].map((L) => rc.countRoom({ aisles: 6, aisleLengthM: L, aisleWidthM: 1.5, levels: 4 }, day, { rule: "sellers" }).walking.metres);
  console.log(`     best sellers, 6 aisles of 3.6 / 6 / 8.4 / 12 m: ${s.map((m) => m.toFixed(1)).join(" / ")} m`);
});

run("relations: best sellers, either reading, never walk more than scattered on days that sell like the days before", () => {
  // randomFile draws every day from the same sales, so the answered day sells like the others. Each reading against the
  // shortest of five scattered maps; the busiest aisle's share under each is printed.
  let worst = { sellers: 0, fronts: 0 };
  const share = { sellers: [], fronts: [], scattered: [] };
  for (const seed of [1, 2, 3]) for (const room of [FOUR, NARROW, { aisles: 8, aisleLengthM: 12, aisleWidthM: 1.5, levels: 2 }, { aisles: 12, aisleLengthM: 3.6, aisleWidthM: 1.5, levels: 2 }]) {
    const day = prep(randomFile(seed)), sc = [1, 2, 3, 4, 5].map((k) => rc.countRoom(room, day, { rule: "scattered", seed: k }));
    const best = Math.min(...sc.map((c) => c.walking.metres));
    share.scattered.push(...sc.map((c) => c.occupancy.busiest.share));
    for (const rule of ["sellers", "fronts"]) {
      const c = rc.countRoom(room, day, { rule });
      assert.ok(c.walking.metres <= best, `${rule}, ${room.aisles} aisles, file ${seed}: ${c.walking.metres} m against ${best} m scattered`);
      worst[rule] = Math.max(worst[rule], c.walking.metres / best); share[rule].push(c.occupancy.busiest.share);
    }
  }
  const pct = (x) => `${(100 * x.reduce((a, b) => a + b, 0) / x.length).toFixed(0)} %`;
  console.log(`     at most ${(100 * worst.sellers).toFixed(0)} % (beside packing first) and ${(100 * worst.fronts).toFixed(0)} % (fronts) of the best scattered map; busiest aisle's share ${pct(share.sellers)} / ${pct(share.fronts)} / ${pct(share.scattered)}`);
});

run("relations: the order of rows and the names of products change nothing", () => {
  const rows = randomFile(3), day = prep(rows), r = rng(33);
  const shuffled = prep(shuffle(rows, r));
  const room = { aisles: 7, aisleLengthM: 7.2, aisleWidthM: 1.5, levels: 4 };
  for (const places of [{ rule: "sellers" }, { rule: "fronts" }, { rule: "scattered", seed: 4 }]) {
    assert.equal(rc.countRoom(room, shuffled, places).walking.metres, rc.countRoom(room, day, places).walking.metres, `${places.rule}: shuffled rows`);
  }
  // Names that keep their order (a prefix): exactly equal under every rule.
  const renamed = prep(rows.map(([o, p, ...rest]) => [o, "shop-" + p, ...rest]));
  for (const places of [{ rule: "sellers" }, { rule: "fronts" }, { rule: "scattered", seed: 4 }]) {
    assert.equal(rc.countRoom(room, renamed, places).walking.metres, rc.countRoom(room, day, places).walking.metres, `${places.rule}: renamed`);
  }
  // Names in another order: a name decides only between products that sold exactly alike (units, rows, first sale); what
  // that moves is printed. It is a residue of the relation, not a pass.
  const names = new Map(shuffle([...new Set(rows.map((x) => x[1]))], r).map((p, k) => [p, "q" + String(k).padStart(4, "0")]));
  const mixed = prep(rows.map(([o, p, ...rest]) => [o, names.get(p), ...rest]));
  const alike = (m) => { const c = new Map(), key = (p) => { const x = m.get(p); return `${x.units}|${x.lines}|${x.first}`; }; for (const p of day.products) c.set(key(p), (c.get(key(p)) ?? 0) + 1); return day.products.filter((p) => c.get(key(p)) > 1).length; };
  const moved = ["sellers", "scattered"].map((rule) => { const a = rc.countRoom(room, day, { rule, seed: 4 }).walking.metres, b = rc.countRoom(room, mixed, { rule, seed: 4 }).walking.metres; return `${rule} ${((b - a) / a * 100).toFixed(2)} %`; });
  console.log(`     names reordered: ${moved.join(", ")} (products that sold exactly alike: ${alike(day.others)} of ${day.products.length} on the other days, ${alike(day.all)} on all days)`);
});

run("relations: a room and its mirror image walk the same (packing in the middle)", () => {
  const day = prep(randomFile(4));
  const mirror = (id, n) => { const [a, side, ...rest] = id.split("-"); return [String(n + 1 - Number(a)).padStart(2, "0"), side === "N" ? "S" : "N", ...rest].join("-"); };
  const lines = [];
  for (const aisles of [5, 6, 7, 8]) for (const packingAt of ["pilot", "middle"]) {
    const room = { aisles, aisleLengthM: 7.2, aisleWidthM: 1.5, levels: 4, packingAt };
    const now = rc.countRoom(room, day, { rule: "scattered", seed: 6 }), list = {}, back = {}, locs = rc.placesOf(now.room, now.geometry).locs;
    for (const [p, k] of now.slotOf) { list[p] = locs[Math.floor(k / now.room.productsPerShelf)].id; back[p] = mirror(list[p], aisles); }
    const a = rc.countRoom(room, day, { rule: "given", list }).walking.metres, b = rc.countRoom(room, day, { rule: "given", list: back }).walking.metres;
    if (aisles % 2 || packingAt === "middle") near(b, a, 1e-6, `${aisles} aisles, packing ${packingAt}`);
    else lines.push(`${aisles} aisles ${((b - a) / a * 100).toFixed(2)} %`);
  }
  console.log(`     with the pilot's I/O on the south of the two middle aisles the mirror walks differently: ${lines.join(", ")}`);
});

run("the pilot's geometry, when its branch is in this tree", () => {
  // ROOM_COUNT_PILOT=<a folder holding the pilot's src/core> runs this against another tree (e.g. git archive of its branch).
  const root = process.env.ROOM_COUNT_PILOT ? path.resolve(process.env.ROOM_COUNT_PILOT) : path.join(__dirname, "../..");
  const floorFile = path.join(root, "src/core/sim/floorPlan.js"), layoutFile = path.join(root, "src/core/sim/blockLayout.js");
  const plan = require(floorFile);
  if (!plan.buildBlockFloor || !fs.existsSync(layoutFile)) { console.log("     skipped: src/core/sim/floorPlan.js has no buildBlockFloor yet (branch YUjinEDU/product-layout-study is not merged); PILOT is written from it by hand"); return; }
  for (const k of ["faceDepth", "bayLen", "backCross", "frontCross", "packDepth", "tableFromWall", "unloadFromTable", "tablePitch", "walkway", "stagingGap", "stagingFromCross"]) assert.equal(rc.PILOT[k], plan.BLOCK[k], `BLOCK.${k}`);
  const { ToteGrid } = require(path.join(root, "src/core/sim/movement/toteGrid.js"));
  const { polylineLength } = require(path.join(root, "src/core/footwear/routing.js"));
  const legs = [];
  const { buildBlockLayout, CELLS_PER_SHELF } = require(layoutFile);
  assert.equal(rc.PILOT.productsPerShelf, CELLS_PER_SHELF);
  // Every room with the table in the middle and at both ends of the front wall (floorPlan.js packing front-middle/-left/-right).
  for (const input of ROOMS) for (const side of rc.PACKING_SIDES) {
    const packing = "front-" + side, room = rc.normalizeRoom({ ...input, levels: 4, packing: side }).room, g = rc.geometryOf(room), f = plan.buildBlockFloor({ aisles: room.aisles, bays: room.bays, aisleWidth: room.aisleWidthM, packing });
    assert.deepEqual([g.rows, g.backX, g.frontX, g.ioZ, g.widthM, g.rackX0, g.rackX1], [f.aisles.map((a) => a.z), f.corridors[0].x, f.corridors[1].x, f.io.z, f.racks.at(-1).z1, f.racks[0].x0, f.racks[0].x1]);
    near(g.depthM, f.walls.east - f.walls.west, 1e-9, "west wall to the front wall");
    // The same places in the same order: the pilot fills by demand; give it a demand that is the walk order.
    const pl = rc.placesOf(room, g), n = pl.slots, refs = Array.from({ length: n }, (_, k) => "R" + k), demand = Object.fromEntries(refs.map((x, k) => [x + "|1", n - k]));
    const { layout } = buildBlockLayout({ aisles: room.aisles, bays: room.bays, aisleWidth: room.aisleWidthM, levels: 4, packing }, refs, demand);
    const at = new Map();
    for (const l of layout.locs) for (const [ref] of l.cells) at.set(ref, l.id);
    for (let k = 0; k < n; k += 7) assert.equal(at.get(k), pl.locs[Math.floor(k / room.productsPerShelf)].id, `place ${k}`);
    // The packing legs of one trip on the pilot's floor with one table (room_metres.js: U + A + B - D, picking.js' lead).
    const one = buildBlockLayout({ aisles: room.aisles, bays: room.bays, aisleWidth: room.aisleWidthM, levels: 4, tables: 1, packing }, [], {}).layout;
    const t = new ToteGrid(one); t.packTables = one.floor.tables.slice(0, 1);
    const io = one.floor.io, spot = t.packingQueueSpot(0), dx = Math.abs(spot.x - io.x), dz = Math.abs(spot.z - io.z);
    const m = polylineLength(t.stagingApproachWaypoints(0)) + (dx - rc.PILOT.lead) + Math.hypot(rc.PILOT.lead, dz) + polylineLength([spot, ...t.stagingReturnWaypoints(0, spot.x, spot.z)]);
    near(m, g.legsM, 1e-9, `packing legs, ${room.aisles} aisles of ${room.aisleWidthM} m, packing ${side}`); legs.push(m);
  }
  console.log(`     the pilot's BLOCK, floors and place order (${root === path.join(__dirname, "../..") ? "this tree" : root}) agree with PILOT in ${ROOMS.length} rooms, each with the table in the middle and at both ends; the packing legs as the engine walks them in all of them, ${Math.min(...legs).toFixed(4)} to ${Math.max(...legs).toFixed(4)} m a trip (${rc.PACKING_LEGS_M.toFixed(4)} m where nothing folded)`);
});

run("a key press: 2,000 order rows in a room of 8,640 places, well under 50 ms", () => {
  const r = rng(9), rows = [];
  for (let k = 0; k < 2000; k++) rows.push([`O${Math.floor(k / 2.5)}`, "p" + Math.floor(5000 * r() * r()), 1 + Math.floor(r() * 2), ANSWER, Math.floor(k / 2.5)]);
  for (let k = 0; k < 5000; k++) rows.push(["H" + k, "p" + k, 1, "2026-01-04"]);
  const day = prep(rows), room = { aisles: 12, aisleLengthM: 12, aisleWidthM: 1.5, levels: 6 };
  const times = [];
  for (let k = 0; k < 7; k++) { const t0 = process.hrtime.bigint(); rc.countRoom({ ...room, aisleWidthM: 1.2 + k / 10 }, day, { rule: "sellers" }); times.push(Number(process.hrtime.bigint() - t0) / 1e6); }
  times.sort((a, b) => a - b);
  const t0 = process.hrtime.bigint(); prep(rows); const prepMs = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log(`     countRoom median ${times[3].toFixed(1)} ms (slowest ${times[6].toFixed(1)} ms, the first one warms up); prepareDay once per day ${prepMs.toFixed(1)} ms`);
  assert.ok(times[3] < 50, `${times[3]} ms`);
});

run("published formulas: the closed forms against random places", () => formulas.check());

// Four planted errors: each must make the cases above fail.
for (const mutant of ["front-cross-aisle", "one-way", "hindsight", "packing-legs"]) {
  run(`a planted error is caught: ${mutant}`, () => {
    const r = spawnSync(process.execPath, [path.join(__dirname, "mutate_room_count.js"), mutant], { encoding: "utf8" });
    assert.equal(r.status, 0, `the cases did not catch it:\n${r.stdout}${r.stderr}`);
    console.log(`     ${r.stdout.trim().split("\n").at(-1)}`);
  });
}

console.log(failed ? `test_room_count: ${failed} failed` : "test_room_count: all passed");
process.exit(failed ? 1 : 0);
