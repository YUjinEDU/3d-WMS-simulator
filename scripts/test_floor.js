#!/usr/bin/env node
"use strict";
// The floor model (src/core/sim/floorPlan.js) against numbers written by hand, not against its own compiler.
//   1. CAD plan: the old reading is kept (a corridor is a band of x over the whole hall; the golden runs rely on it).
//   2. A small generated layout (2 + 2 aisle rows, 3 bays a side) and the same with 10 west bays: counts, rack extents,
//      7 more bays = 7 x 147.6 in between the west and centre cross aisles.
//   3. Point labels where pickers used to stall (docs/design/layout-study.md, section 4), just past a corridor's end,
//      inside a rack, and in an east row that the east block does not have.
//   4. Every rack in sim.locs is solid for movement; a corridor ends where the racks it serves end; no anchor stands in
//      a rack, an aisle or a cross aisle it does not belong to.
//   5. One end-to-end run with an order file: the pick faces in the first and the last bay are walked to and picked, a
//      SKU without a pick face is short, and the ledger closes, so a run that does not walk cannot pass.
//   6. The pilot's block floor (profile "block", floorPlan.js buildBlockFloor) by hand: 4 aisles of 5 bays, 1.5 m clear:
//      rack extents, aisle lines, I/O, tables, the way from I/O to three named places and back (routing.planWaveRoute),
//      and from packing to I/O and back to it
//      in metres added up by hand; every leg runs along an aisle row or a cross aisle and crosses no rack.
// Usage: node scripts/test_floor.js    (about 10 s, one simulator process)
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { World, runJob } = require("../lab/lib/engine");
const { freeze } = require("../lab/lib/spec");
const { racksForGrid, trolleyRackOverlap } = require("../src/core/sim/movement/rackClearance");

const BAY_M = 147.6 * 0.0254; // one bay of the CAD plan, 3.749 m
const RUN_GAP = 5 * 0.0254;   // a run of n bays is n bays less one upright gap: 5 in (3 CAD bays: 11.12 m)
const SMALL = { northAisles: 2, southAisles: 2, westBays: 3, eastBays: 3 };
const world = (layout) => { const { job, inputs } = freeze({ layout, seed: 1, hours: 0.2, pickers: 2 }); return new World(job, inputs); };
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(3)}, expected ${b.toFixed(3)} (±${tol})`);
const inside = (r, x, z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
let checks = 0;
const ok = (name) => { checks++; console.log("ok  " + name); };

// ---------- 1. CAD plan ----------
{
  const s = world({}).sim, t = s.traffic;
  assert.equal(s.floor.profile, "cad");
  assert.equal(t.corridorZ, undefined);
  assert.equal(t.racks, undefined, "the CAD plan derives its racks from the corridors, as before");
  // The east corridor is still a band of x south of I/O, where the east block has no rows (the reading the goldens keep).
  assert.equal(t.corridorAt(t.rcX, 10), "RC");
  assert.equal(t.classify(t.rcX, 10).kind, "corridor");
  ok("CAD plan keeps the old corridor reading");
}

// ---------- 2. counts and extents by hand ----------
const small = world(SMALL).sim, wide = world({ ...SMALL, westBays: 10 }).sim;
{
  const t = small.traffic;
  assert.equal(small.floor.profile, "generated");
  // 2 north rows + the I/O row + 2 south rows on the west; the east block only north of I/O (as on the CAD plan): 2 + 1.
  assert.equal(t.aisleZs.length, 5);
  assert.equal(t.rightAisleZs.length, 3);
  near(t.rightAisleZs[2], small.io.z, 0.01, "east block ends at the I/O row");
  // Racks: one rack line between two neighbouring rows, west 4 lines, east 2. West 3 bays on the floor; east 3 counts the
  // bay above the centre aisle (levels 3-4 only, lab/lib/layout.js), so 2 on the floor.
  const racks = racksForGrid(t), west = racks.filter((r) => r.x1 < t.ccX), east = racks.filter((r) => r.x0 > t.ccX);
  assert.equal(west.length, 4);
  assert.equal(east.length, 2);
  for (const r of west) near(r.x1 - r.x0, 3 * BAY_M - RUN_GAP, 0.02, "west rack, 3 bays");
  for (const r of east) near(r.x1 - r.x0, 2 * BAY_M - RUN_GAP, 0.02, "east rack, 2 floor bays");
  // 7 more west bays: the west cross aisle moves 7 x 147.6 in, the west racks grow by as much, nothing else moves.
  const tw = wide.traffic, wideWest = racksForGrid(tw).filter((r) => r.x1 < tw.ccX);
  near(t.lcX - tw.lcX, 7 * BAY_M, 0.005, "west cross aisle moved");
  near(tw.ccX, t.ccX, 1e-9, "centre cross aisle");
  near(tw.rcX, t.rcX, 1e-9, "east cross aisle");
  for (let i = 0; i < 4; i++) near((wideWest[i].x1 - wideWest[i].x0) - (west[i].x1 - west[i].x0), 7 * BAY_M, 0.02, "west rack length");
  // 3 east bays instead of 6: the east cross aisle is 3 bays west of the CAD one (23.08 m).
  near(t.rcX, 23.08 - 3 * BAY_M, 0.02, "east cross aisle with 3 bays");
  ok("counts, rack extents and cross-aisle spacing match 147.6 in per bay");
}

// ---------- 3. point labels ----------
for (const [name, s] of [["small", small], ["eastBays 3", world({ eastBays: 3 }).sim], ["eastBays 2", world({ eastBays: 2 }).sim]]) {
  const t = s.traffic, kind = (x, z) => t.classify(x, z).kind;
  // Where pickers stalled at 3 and 4 east bays (a bench approach and a staging waypoint in the endless RC strip).
  for (const [x, z] of [[10.86, 4.22], [8.66, 12.37], [10.86, 5.97 - 1.45]]) assert.notEqual(kind(x, z), "corridor", `${name}: (${x}, ${z}) is open floor, not RC`);
  // Just inside and just past the end of the east corridor.
  assert.equal(t.corridorAt(t.rcX, t.rightMaxZ - 0.1), "RC", `${name}: RC at its last row`);
  assert.equal(t.corridorAt(t.rcX, t.rightMaxZ + 0.1), null, `${name}: past the end of RC`);
  // The east cross aisle at the I/O row is still a cross aisle (it is where the east block's last aisle opens).
  assert.equal(t.corridorAt(t.rcX, s.io.z), "RC");
  // Inside a rack: neither aisle nor corridor, and solid.
  const rack = racksForGrid(t).find((r) => r.x0 > t.ccX);
  assert.equal(kind((rack.x0 + rack.x1) / 2, rack.z), "open", `${name}: inside a rack`);
  // An east point at a west row the east block does not have: no aisle (it used to get a phantom "R:k" id).
  const southRow = t.aisleZs[t.aisleZs.length - 1];
  assert.equal(t.aisleIdAt((t.ccX + t.rcX) / 2, southRow), null, `${name}: no east aisle at a west-only row`);
  ok(`${name}: labels at the stall points, the corridor end, a rack and a missing east row`);
}

// ---------- 4. racks solid, corridors end at the racks, anchors in their own place ----------
for (const [name, s] of [["CAD", world({}).sim], ["small", small], ["eastBays 2", world({ eastBays: 2 }).sim], ["eastBays 4", world({ eastBays: 4 }).sim]]) {
  const t = s.traffic, racks = racksForGrid(t);
  // Solid as movement sees it: a trolley set down on the location hits a rack in the collision test routeStep uses.
  const loose = s.locs.filter((l) => l.level === 1 && !trolleyRackOverlap(l.sx, l.rackZ, 0, racks).box);
  assert.equal(loose.length, 0, `${name}: ${loose.length} level-1 locations a trolley could stand on, e.g. ${loose[0]?.id}`);
  // A cross aisle is free floor along its whole line (the CAD bays 25/26 stand above the centre one at levels 3-4 only).
  for (const c of s.floor.corridors) for (let z = Math.max(c.zs[0], c.z0); z <= c.zs[c.zs.length - 1]; z += 0.25) {
    assert.ok(!racks.some((r) => inside(r, c.x, z)), `${name}: ${c.id} is blocked by a rack at z ${z.toFixed(2)}`);
  }
  if (s.floor.profile === "generated") {
    // The outermost aisle row lies one aisle half-width (0.74 m) past the last rack face; the corridor one tolerance
    // (0.78 m) past that row: 1.52 m in all.
    const ends = (blockRacks) => [Math.min(...blockRacks.map((r) => r.z0)), Math.max(...blockRacks.map((r) => r.z1))];
    const [wz0, wz1] = ends(racks.filter((r) => r.x1 < t.ccX)), [ez0, ez1] = ends(racks.filter((r) => r.x0 > t.ccX));
    const [lc, cc, rc] = s.floor.corridors;
    for (const [c, z0, z1] of [[lc, wz0, wz1], [cc, Math.min(wz0, ez0), Math.max(wz1, ez1)], [rc, ez0, ez1]]) {
      near(z0 - c.z0, 1.52, 0.06, `${name}: ${c.id} north end past its racks`);
      // RC's south end is the I/O row: the east block's last aisle opens there towards I/O and packing.
      if (c !== rc) near(c.z1 - z1, 1.52, 0.06, `${name}: ${c.id} south end past its racks`);
      else near(c.z1, s.io.z + 0.78, 0.01, `${name}: RC ends at the I/O row`);
    }
  }
  // Anchors: tables, their unload and waiting spots, staging spots and the I/O queue stand on no rack and in no aisle;
  // none but the I/O queue and the waiting place next to the centre corridor stands in a cross aisle.
  const anchors = [
    ...s.anchors.packTables.map((k, i) => ["table " + i, k, false]),
    ...Array.from({ length: t.packTables.length + 7 }, (_, i) => ["packing queue " + i, t.packingQueueSpot(i), true]),
    ...Array.from({ length: 8 }, (_, i) => ["staging " + i, t.stagingSpot(i), false]),
    ...Array.from({ length: 8 }, (_, i) => ["I/O queue " + i, t.ioQueueSpot(i), true]),
  ];
  for (const [what, p, centreOk] of anchors) {
    assert.ok(!racks.some((r) => inside(r, p.x, p.z)), `${name}: ${what} (${p.x.toFixed(2)}, ${p.z.toFixed(2)}) stands in a rack`);
    // Known, old, kept for the goldens: the waiting place at table z - 2.3 (TrafficGrid.waitSpot, at ccX + 1.45,
    // I/O z + 0.7) stands in the first 0.3 m of the east aisle at the I/O row. Nothing else may stand in an aisle.
    const mouth = p.isActiveSlot === false && t.aisleIdAt(p.x, p.z) === t.aisleIdAt(t.ccX + 1.5, s.io.z) && p.x < t.ccX + 1.5;
    if (!mouth) assert.equal(t.aisleIdAt(p.x, p.z), null, `${name}: ${what} (${p.x.toFixed(2)}, ${p.z.toFixed(2)}) stands in aisle ${t.aisleIdAt(p.x, p.z)}`);
    const c = t.corridorAt(p.x, p.z);
    if (s.floor.profile === "generated") assert.ok(c === null || (centreOk && c === "CC"), `${name}: ${what} (${p.x.toFixed(2)}, ${p.z.toFixed(2)}) stands in ${c}`);
  }
  ok(`${name}: racks solid${s.floor.profile === "generated" ? ", corridor ends" : ""}, anchors in place`);
}

// ---------- 5. end to end: first and last bay, a short line, the ledger ----------
{
  // Physical stock (stock is synthetic: a slotted cell may be empty). A SKU in stock at exactly one pick face, so the
  // WMS cannot take it from a nearer place: one in the first bay, one in the last. A SKU with no pick face is short.
  const t = small.traffic, inv = small.trueInventory;
  const onlyAt = (l) => [...inv.sku].find(([, s]) => s.face.length && s.face.every((c) => c.loc === l && c.qty > 0))?.[0];
  const faces = small.locs.filter((l) => l.level <= 2 && t.aisleIdAt(l.sx, small.T.z(l.aisleY)));
  const minX = Math.min(...faces.map((l) => l.sx)), maxX = Math.max(...faces.map((l) => l.sx));
  const first = faces.find((l) => l.sx < minX + 1 && onlyAt(l)), last = faces.find((l) => l.sx > maxX - 1 && onlyAt(l));
  assert.ok(first && last, "a SKU in stock at one place only, in the first and in the last bay");
  const reserveOnly = [...inv.sku].find(([, s]) => !s.face.length && s.reserve.some((c) => c.qty > 0))?.[0];
  assert.ok(reserveOnly, "the small layout has a SKU held only in reserve");
  assert.ok(first.sx < t.lcX + 2 && last.sx > t.rcX - 2, "first bay at the west cross aisle, last at the east one");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "floor-")), file = path.join(dir, "orders.csv");
  fs.writeFileSync(file, `order,sku,qty\nA,${onlyAt(first)},1\nB,${onlyAt(last)},1\nC,${reserveOnly},1\n`);
  // Worker errors off (rules.enabled false): a pick without its RF scan would be recorded short although walked to.
  const { job, inputs } = freeze({ layout: SMALL, seed: 1, hours: 2, pickers: 1, orders: { file }, rules: { enabled: false } });
  let picks = null;
  const rec = runJob(job, inputs, (w) => { picks = w.picks(); });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(rec.status, "ok", JSON.stringify(rec.stuck));
  assert.equal(rec.ledgerClosure, 0, "every pair is accounted for, dock to dock");
  const at = new Set(picks.map((p) => p.location));
  assert.ok(at.has(first.id), `the first bay ${first.id} was picked; picked at ${[...at].join(", ")}`);
  assert.ok(at.has(last.id), `the last bay ${last.id} was picked`);
  assert.equal(rec.metrics.pickedLines, 2);
  assert.equal(rec.metrics.shortLines, 1, "the SKU without a pick face is short");
  // It walked: from I/O to the far west bay and to the far east one and back takes this long at 1.6 m/s at the most.
  const metres = 2 * (small.io.x - first.sx) + 2 * (last.sx - small.io.x);
  assert.ok(rec.finished && rec.metrics.finishedAtMin * 60 >= metres / 1.6, `done after ${rec.metrics.finishedAtMin} min, faster than walking ${metres.toFixed(0)} m`);
  ok(`orders: ${first.id} and ${last.id} picked, 1 short, ledger closed`);
}
// ---------- 6. the pilot's block floor by hand ----------
{
  const { buildBlockFloor } = require("../src/core/sim/floorPlan");
  const { buildBlockLayout } = require("../src/core/sim/blockLayout");
  const { planWaveRoute, polylineLength } = require("../src/core/footwear/routing");
  // 4 aisles, 5 bays, 1.5 m clear. Faces 0.5 m deep, so an aisle pitch is 1.5 + 2 x 0.5 = 2.5 m and the block 10 m deep;
  // 5 bays of 1.2 m = 6 m long, from x 1.5 (behind it the 1.5 m back cross aisle) to 7.5 (then the 2.5 m front one).
  const f = buildBlockFloor({ aisles: 4, bays: 5, aisleWidth: 1.5 });
  const eq = (a, b, what) => near(a, b, 1e-9, what);
  assert.equal(f.profile, "block");
  assert.deepEqual(f.racks.map((r) => [r.z0, r.z1]), [[0, 0.5], [2, 3], [4.5, 5.5], [7, 8], [9.5, 10]], "rack rows: a single face on each wall, double between");
  for (const r of f.racks) { eq(r.x0, 1.5, "rack west end"); eq(r.x1, 7.5, "rack east end"); }
  assert.deepEqual(f.aisles.map((a) => [a.z0, a.z, a.z1]), [[0.5, 1.25, 2], [3, 3.75, 4.5], [5.5, 6.25, 7], [8, 8.75, 9.5]], "aisle lines, 1.5 m between the faces");
  eq(f.corridors[0].x, 0.75, "back cross aisle line"); eq(f.corridors[1].x, 8.75, "front cross aisle line");
  assert.equal(f.corridors.length, 2, "no third cross aisle");
  assert.deepEqual([f.io.x, f.io.z], [8.75, 6.25], "I/O on the front cross aisle, on the south of the two middle rows");
  // Tables 0.6 m off the east wall at x 10 + 4 = 14, centred on I/O (z 6.25, not the block's middle 5), the middle ones first:
  // 7.15, 5.35, then 8.95, whose south end (9.75) is closer than 0.3 m to the side wall at 10, so it folds in to the free place
  // nearest I/O, 3.55, and the fourth, whose place that was, to the next one, 1.75 (floorPlan.js foldInto).
  assert.deepEqual(f.tables.slice(0, 4).map((t) => [t.x, t.z]), [[13.4, 7.15], [13.4, 5.35], [13.4, 3.55], [13.4, 1.75]]);
  ok("block floor: racks, aisle lines, cross aisles, I/O and tables by hand");

  // Three named places: their numbers by hand, then the way from I/O and back.
  const { layout } = buildBlockLayout({ aisles: 4, bays: 5, aisleWidth: 1.5, levels: 4 }, [], {});
  const byId = new Map(layout.locs.map((l) => [l.id, l]));
  const place = (id, sx, sz, aisleZ) => {
    const l = byId.get(id); assert.ok(l, id);
    eq(l.sx, sx, id + " x"); eq(l.sz, sz, id + " face z"); eq(l.aisleY, aisleZ, id + " aisle");
    return { loc: l, slot: { x: l.sx, y: l.base }, orderId: id, taskKey: id };
  };
  // Aisle 1 north face, bay 1, shelf 2: x 1.5 + 0.6, face 0.25 m north of the aisle's north edge 0.5.
  const A = place("01-N-01-2", 2.1, 0.25, 1.25);
  // Aisle 2 south face, bay 5, shelf 1: x 1.5 + 4.5 x 1.2, face south of the aisle edge 4.5.
  const B = place("02-S-05-1", 6.9, 4.75, 3.75);
  // Aisle 4 north face, bay 3, shelf 4.
  const C = place("04-N-03-4", 4.5, 7.75, 8.75);
  const T = layout.T, io = layout.io;
  const walk = (stops) => planWaveRoute(stops, f, T, io);
  // Each alone, the shortest by hand, in and back out of its aisle from the front (I/O at z 6.25):
  //   A: 5 along the front + 2 x (8.75 - 2.1) in the aisle + 5 back = 23.3 (through the aisle to the back and round: 26)
  //   B: 2.5 + 2 x 1.85 + 2.5 = 8.7     C: 2.5 + 2 x 4.25 + 2.5 = 13.5
  for (const [s, m] of [[A, 23.3], [B, 8.7], [C, 13.5]]) near(walk([s]).totalDistance, m, 1e-6, "I/O to " + s.loc.id + " and back");
  // All three: C in and out (2.5 + 8.5), along the front to aisle 2 (5), through it to the back (8), along the back to
  // aisle 1 (2.5), through it to the front (8), back to I/O (5) = 39.5; every way in and out of each aisle: 40.5.
  const all = walk([A, B, C]);
  near(all.totalDistance, 39.5, 1e-6, "I/O to the three places and back");
  near(polylineLength(all.waypoints), 39.5, 1e-6, "the waypoints add up to it");
  assert.deepEqual(all.orderedStops.map((s) => s.loc.id).sort(), ["01-N-01-2", "02-S-05-1", "04-N-03-4"]);
  // Every leg is straight along an aisle row (z on a row, x between the cross aisles) or along a cross aisle (x on its
  // line): checked against the hand numbers above, not against the floor's own lists, and no point is in a rack.
  const rows = [1.25, 3.75, 6.25, 8.75], lines = [0.75, 8.75], racksZ = [[0, 0.5], [2, 3], [4.5, 5.5], [7, 8], [9.5, 10]];
  const w = all.waypoints;
  for (let i = 1; i < w.length; i++) {
    const a = w[i - 1], b = w[i];
    const alongRow = Math.abs(a.z - b.z) < 1e-9 && rows.some((z) => Math.abs(z - a.z) < 1e-9);
    const alongLine = Math.abs(a.x - b.x) < 1e-9 && lines.some((x) => Math.abs(x - a.x) < 1e-9);
    assert.ok(alongRow || alongLine, `leg ${i} (${a.x},${a.z}) -> (${b.x},${b.z}) is on an aisle row or a cross aisle`);
    for (const p of [a, b]) assert.ok(!(p.x > 1.5 && p.x < 7.5 && racksZ.some(([z0, z1]) => p.z >= z0 && p.z <= z1)), `(${p.x},${p.z}) is not in a rack`);
  }
  ok("block floor: I/O to three named places and back, 23.3 / 8.7 / 13.5 m alone, 39.5 m together");

  // From packing and back to it (one table staffed, the pilot's tote picker, sim/movement/toteGrid.js). Table 1 at
  // (13.4, 7.15) (I/O's row 6.25 + 0.9); its unload place 0.9 m west, (12.5, 7.15); the first waiting place 0.5 m into the
  // packing strip and 1.2 m south of I/O's row, (10.5, 7.45), whatever the staffing; the walkway at x 10 + 1.3 = 11.3.
  const { ToteGrid } = require("../src/core/sim/movement/toteGrid");
  const one = buildBlockLayout({ aisles: 4, bays: 5, aisleWidth: 1.5, levels: 4, tables: 1 }, [], {}).layout;
  const g = new ToteGrid(one);
  g.packTables = one.floor.tables.slice(0, 1);
  const spot = g.packingQueueSpot(0), home = g.stagingSpot(0);
  eq(spot.x, 12.5, "unload place x"); eq(spot.z, 7.15, "unload place z"); eq(home.x, 10.5, "staging x"); eq(home.z, 7.45, "staging z");
  // Staging to I/O: 0.8 east to the walkway, 1.2 north along it to I/O's row, 2.55 west to I/O = 4.55. Unload place back
  // to staging: 1.2 to the walkway, 0.3 south, 0.8 west = 2.3. I/O to the unload place: 3.75 east and 0.9 south, at
  // least hypot(3.75, 0.9) = 3.856 in a straight line (picking.js leads the walk; scripts/test_tote.js walks it).
  near(polylineLength(g.stagingApproachWaypoints(0)), 4.55, 1e-9, "staging to I/O");
  near(polylineLength([spot, ...g.stagingReturnWaypoints(0, spot.x, spot.z)]), 2.3, 1e-9, "unload place to staging");
  // So packing to A, B or C alone and back: 4.55 + 23.3 / 8.7 / 13.5 + 3.86 + 2.3 = 34.0 / 19.4 / 24.2 m at least.
  // The waiting places do not move with the staffing: the same with all eight tables staffed.
  const eight = buildBlockLayout({ aisles: 4, bays: 5, aisleWidth: 1.5, levels: 4, tables: 8 }, [], {}).layout.floor;
  assert.deepEqual(eight.staging, one.floor.staging, "waiting places with 8 tables staffed");
  assert.deepEqual(eight.walls, one.floor.walls, "the hall with 8 tables staffed");
  // Nobody stands in a way: a body (0.6 m across) at any of the eight waiting places (the crew's, and the far ones where the sim's
  // pickers beyond the crew stand all day) clears, for the crew the room holds (roomHolds), by a body's
  // width every way somebody else walks there with every table it holds staffed: the last leg to each unload place as
  // picking.js leads it (along I/O's row, or a second row's own, to 1.6 m short, then straight), the unload places, and every
  // other picker's walk from its waiting place to I/O and from each unload place back to its waiting place. Packing in the
  // middle and at either end of the front wall (front-left / front-right), in 1 to 6 aisles of 1.2 to 2.4 m: the rooms whose front
  // folds in.
  const BODY = 0.6, segDist = (p, a, b) => {
    const dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / L)) : 0;
    return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
  };
  const ways = (i) => {
    const out = [];
    for (let k = 0; k < held.packers; k++) {
      const drop = g8.packingQueueSpot(k), row = g8.rowLane(k) !== null ? drop.z : io8.z;
      out.push([`the last leg to table ${k + 1}`, [{ x: g8.ccX, z: row }, { x: drop.x - 1.6, z: row }, drop]], [`table ${k + 1}'s unload place`, [drop, drop]]);
      for (let j = 0; j < held.pickers; j++) if (j !== i) out.push([`picker ${j + 1} back from table ${k + 1}`, [drop, ...g8.stagingReturnWaypoints(j, drop.x, drop.z)]]);
    }
    for (let j = 0; j < held.pickers; j++) if (j !== i) out.push([`picker ${j + 1} to I/O`, g8.stagingApproachWaypoints(j)]);
    return out;
  };
  let tightest = Infinity, g8, io8, held;
  const { roomHolds } = require("../src/core/sim/floorPlan");
  const floors = [1.2, 1.5, 1.8, 2.4].flatMap((w) => [1, 2, 3, 4, 5, 6].flatMap((a) => [[a, w, "front-middle"], [a, w, "front-left"], [a, w, "front-right"]]));
  for (const [aisles, width, packing] of floors) {
    held = roomHolds({ aisles, aisleWidth: width, packing });
    const lay = buildBlockLayout({ aisles, bays: 5, aisleWidth: width, levels: 4, tables: held.packers, packing }, [], {}).layout;
    g8 = new ToteGrid(lay); g8.packTables = lay.floor.tables.slice(0, held.packers); io8 = lay.floor.io;
    for (let i = 0; i < lay.floor.staging.length; i++) { // the crew's places and the far ones, where the sim's pickers beyond the crew stand all day
      const s = g8.stagingSpot(i);
      for (const [name, w] of ways(i)) for (let n = 0; n + 1 < w.length; n++) {
        const d = segDist(s, w[n], w[n + 1]);
        tightest = Math.min(tightest, d);
        assert.ok(d >= BODY - 1e-9, `${aisles} aisles of ${width} m, ${packing}: waiting place ${i + 1} (${s.x}, ${s.z}) is ${d.toFixed(2)} m from ${name}`);
      }
    }
  }
  ok(`block floor: no waiting place (the crew's or a far one, where the sim's pickers beyond the crew stand) is in a way the crew the room holds walks, packing in the middle and at both ends, 1 to 6 aisles of 1.2 to 2.4 m (the nearest ${tightest.toFixed(2)} m, a body is ${BODY} m)`);
  ok("block floor: from staging by packing to I/O 4.55 m, unload place back to staging 2.3 m; waiting places and hall the same with 1 or 8 tables");
  // The crew a room holds (roomHolds): the leading tables 0.3 m and waiting places 0.4 m inside the room's width, so the
  // first place that is not is where the crew stops. By hand: 1 aisle of 1.2 m (2.2 m wide) holds one table (1.6 m long and
  // 0.3 m from each side wall) and two waiting places; 2 aisles of 1.2 m in the middle 2 and 3; 6 of 1.5 m (the form's
  // default) 7 and 8; at an end of the front 2 aisles of 1.2 m hold 1 and 3. A room never holds fewer as it gets wider
  // or gets another aisle, and it does not depend on the aisles' length.
  const HAND = [[1, 1.2, "front-middle", 1, 2], [2, 1.2, "front-middle", 2, 3], [3, 1.2, "front-middle", 2, 4], [4, 1.2, "front-middle", 3, 7],
    [6, 1.5, "front-middle", 7, 8], [7, 1.5, "front-middle", 8, 8], [2, 2.4, "front-middle", 3, 5], [2, 1.2, "front-left", 1, 3],
    [2, 1.2, "front-right", 1, 3], [3, 1.5, "front-left", 3, 7], [12, 1.5, "front-left", 8, 8]];
  for (const [aisles, aisleWidth, packing, packers, pickers] of HAND) assert.deepEqual(roomHolds({ aisles, aisleWidth, packing }), { packers, pickers }, `${aisles} aisles of ${aisleWidth} m, ${packing}`);
  const { buildBlockFloor: blockFloor, FOLD_TABLE_MARGIN, FOLD_WAIT_MARGIN } = require("../src/core/sim/floorPlan");
  for (const packing of ["front-middle", "front-left", "front-right"]) for (const aisleWidth of [1.2, 1.5, 1.8, 2.1, 2.4]) for (let aisles = 1; aisles <= 20; aisles++) {
    const h = roomHolds({ aisles, aisleWidth, packing }), at = `${aisles} aisles of ${aisleWidth} m, ${packing}`;
    assert.ok(h.packers >= 1 && h.pickers >= 2, `${at} holds ${h.packers} and ${h.pickers}`);
    for (const [other, why] of [[aisles > 1 && roomHolds({ aisles: aisles - 1, aisleWidth, packing }), "an aisle fewer"], [aisleWidth > 1.2 && roomHolds({ aisles, aisleWidth: +(aisleWidth - 0.3).toFixed(1), packing }), "0.3 m narrower aisles"]])
      if (other) assert.ok(other.packers <= h.packers && other.pickers <= h.pickers, `${at} holds ${h.packers}/${h.pickers}, with ${why} ${other.packers}/${other.pickers}`);
    const f = blockFloor({ aisles, bays: 25, aisleWidth, packing }), depth = f.racks.at(-1).z1;
    f.tables.slice(0, h.packers).forEach((t, k) => assert.ok(t.z0 >= FOLD_TABLE_MARGIN - 1e-9 && t.z1 <= depth - FOLD_TABLE_MARGIN + 1e-9, `${at}: table ${k + 1} of the crew outside the width`));
    f.staging.slice(0, h.pickers).forEach((s, k) => assert.ok(s.z >= FOLD_WAIT_MARGIN - 1e-9 && s.z <= depth - FOLD_WAIT_MARGIN + 1e-9, `${at}: waiting place ${k + 1} of the crew outside the width`));
    assert.deepEqual(roomHolds({ aisles, aisleWidth, packing }), h, `${at}: the same answer twice`);
  }
  ok("block floor: the crew a room holds (roomHolds) by hand in 11 rooms; at least 1 table and 2 waiting places, never fewer in a wider room or with another aisle, every place of the crew inside the width (1 to 20 aisles of 1.2 to 2.4 m, packing in the middle and at both ends)");
}
console.log(`test_floor: ${checks} checks passed`);
