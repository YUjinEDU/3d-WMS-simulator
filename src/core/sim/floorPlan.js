"use strict";
// The floor as data: the cross aisles (the engine calls them corridors: LC, CC, RC, running along z), the two blocks of
// picking aisles between them, I/O, the packing zone, the hall and the dock doors. One builder for the headless runs
// and the browser (footwear/building.js, FootwearSimulator.js), so there is one copy of the floor geometry.
// The sim holds it as `sim.floor`, an input (scripts/research/sim_clone.js INPUT_FIELDS): it never changes in a run.
//
// profile "cad": the plan as the engine has always read it. A corridor is a band of x over the whole hall, and the racks
//   that movement walks round are derived from the corridors (movement/rackClearance.js racksForGrid). Golden runs.
// profile "generated" (lab/lib/layout.js): a corridor is a region that ends a little past its last row, and the racks are
//   taken from the locations. The benches stay where the packing zone puts them (south of the east block): once RC ends
//   at its last row they stand on open floor (counterfactual in docs/design/layout-study.md). See docs/design/layout-study.md.
const IN = 0.0254;
const RACK_DEPTH = 60 * IN;
const CORRIDOR_HALF_W = 1.15; // m: half the band the traffic grid counts as corridor (TrafficGrid classify)
const AISLE_Z_TOL = 0.78;     // m: how far from an aisle line still counts as that aisle (TrafficGrid)
const BENCH_X = [2.4, 7.2, 12.6, 17.8]; // m east of the packing zone's west edge, both rows (WarehouseSim.computeAnchors)
const RACK_ENVELOPE = 0.005; // m added round a rack from the locations, as movement/rackClearance.js derives them

// Bays as the racks stand: both faces of a double-faced rack share one frame (footwear/layout.js computeBays).
function baysOf(locs) {
  const bayMap = new Map();
  for (const l of locs) {
    const key = `${l.rackZ.toFixed(2)}|${l.bayIndex}`;
    if (!bayMap.has(key)) bayMap.set(key, { x0: Infinity, x1: -Infinity, z: l.rackZ });
    const b = bayMap.get(key);
    b.x0 = Math.min(b.x0, l.sx - l.sw / 2);
    b.x1 = Math.max(b.x1, l.sx + l.sw / 2);
  }
  return [...bayMap.values()];
}

// I/O, hall, doors and packing zone from the locations, the support points and the CAD file.
function floorGeometry({ locs, supportPoints, T, cad }) {
  const bays = baysOf(locs);
  const sceneBounds = {
    minX: Math.min(...bays.map((b) => b.x0)),
    maxX: Math.max(...bays.map((b) => b.x1)),
    minZ: Math.min(...bays.map((b) => b.z)) - RACK_DEPTH / 2,
    maxZ: Math.max(...bays.map((b) => b.z)) + RACK_DEPTH / 2,
  };
  const cc8 = supportPoints.find((p) => p.label === "CC-08");
  const io = cc8 ? { x: T.x(cc8.x), z: T.z(cc8.y) } : { x: 0, z: 0 };

  const hall = cad && cad.hall;
  const bounds = hall
    ? { west: hall.west, east: hall.east, north: -hall.north, south: -hall.south }
    : { west: sceneBounds.minX - 5, east: sceneBounds.maxX + 20, north: sceneBounds.minZ - 6, south: sceneBounds.maxZ + 12 };
  const BD = bounds.south - bounds.north;
  const doorZs = cad && cad.dockDoors && cad.dockDoors.length
    ? cad.dockDoors.map((d) => -d.y).sort((a, b) => a - b)
    : [0.165, 0.255, 0.346].map((f) => bounds.north + BD * f);

  const rightSouth = Math.max(...bays.filter((b) => b.x0 > io.x).map((b) => b.z)) + RACK_DEPTH / 2;
  const zone = {
    x0: io.x + 1.8,
    x1: io.x + 10.5,
    z0: Math.max(io.z, rightSouth) + 1.6,
    z1: Math.max(io.z, rightSouth) + 7.6,
  };
  return { io, zone, bounds, doorZs, sceneBounds };
}

// One corridor from its support points: x of the first point, z of every point (TrafficGrid always read it so).
function corridorOf(supportPoints, T, id) {
  const pts = supportPoints.filter((p) => p.label.startsWith(id + "-"));
  if (!pts.length) return null;
  const zs = pts.map((p) => T.z(p.y)).sort((a, b) => a - b);
  return { id, x: T.x(pts[0].x), zs, z0: -Infinity, z1: Infinity };
}

// Ground footprints of the racks, from the locations: one rectangle per run of touching bays at one rack line.
// Only bays with a level-1 location stand on the floor: the CAD bays 25/26 bridge the centre aisle at levels 3-4.
function racksOf(locs) {
  const byZ = new Map();
  for (const b of baysOf(locs.filter((l) => l.level === 1))) {
    const k = b.z.toFixed(3);
    if (!byZ.has(k)) byZ.set(k, []);
    byZ.get(k).push(b);
  }
  const out = [];
  for (const list of byZ.values()) {
    list.sort((a, b) => a.x0 - b.x0);
    let cur = null;
    for (const b of list) {
      if (cur && b.x0 <= cur.x1 + 0.2) cur.x1 = Math.max(cur.x1, b.x1);
      else out.push((cur = { x0: b.x0, x1: b.x1, z0: b.z - RACK_DEPTH / 2, z1: b.z + RACK_DEPTH / 2, z: b.z, side: "" }));
    }
  }
  for (const r of out) { r.x0 -= RACK_ENVELOPE; r.x1 += RACK_ENVELOPE; r.z0 -= RACK_ENVELOPE; r.z1 += RACK_ENVELOPE; }
  return out.sort((a, b) => a.z - b.z || a.x0 - b.x0);
}

/**
 * The floor model. supportPoints, T: the plan; io, zone, bounds, doorZs: as floorGeometry gives them (the same objects
 * are kept, so sim.io === sim.floor.io). locs: needed for profile "generated" (its racks).
 */
function buildFloor({ supportPoints, T, io, zone, bounds, doorZs, locs = null, profile = "cad" }) {
  const lc = corridorOf(supportPoints, T, "LC"), cc = corridorOf(supportPoints, T, "CC"), rc = corridorOf(supportPoints, T, "RC");
  const corridors = [lc, cc, rc];
  if (corridors.some((c) => !c)) throw new Error("floor: the plan needs LC-, CC- and RC- support points");
  const leftRows = lc.zs, rightRows = rc.zs.length ? rc.zs : lc.zs;
  const generated = profile === "generated";
  if (generated) {
    // A corridor runs as far as the rows it serves, plus the width of an aisle: past that it is open floor.
    for (const c of corridors) { c.z0 = c.zs[0] - AISLE_Z_TOL; c.z1 = c.zs[c.zs.length - 1] + AISLE_Z_TOL; }
  }
  const benchX = BENCH_X.map((dx) => zone.x0 + dx);
  return {
    profile,
    corridors,
    blocks: [
      { id: "L", west: 0, east: 1, rows: leftRows },
      { id: "R", west: 1, east: 2, rows: rightRows },
    ],
    // io, zone and bounds are inputs of the sim already; doorZs is not (sim.doorZs is state), so the floor keeps a copy:
    // anything the floor holds counts as input in the state digest (sim_clone.js).
    io, packing: zone, bounds, doorZs: doorZs ? doorZs.slice() : [], benchX,
    racks: generated && locs ? racksOf(locs) : null,
  };
}

module.exports = { buildFloor, floorGeometry, racksOf, baysOf, CORRIDOR_HALF_W, AISLE_Z_TOL };
