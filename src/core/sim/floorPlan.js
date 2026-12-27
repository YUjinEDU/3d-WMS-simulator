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
const { buildRackFootprints } = require("./movement/rackClearance");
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

// Ground footprints of the racks, from the locations: the footprints the collision audit checks against
// (movement/rackClearance.js buildRackFootprints: level-1 bays only, as the CAD bays 25/26 bridge the centre aisle at
// levels 3-4), each with the envelope the derived racks have.
function racksOf(locs) {
  return buildRackFootprints(locs).map((r) => ({ x0: r.x0 - RACK_ENVELOPE, x1: r.x1 + RACK_ENVELOPE, z0: r.z0 - RACK_ENVELOPE, z1: r.z1 + RACK_ENVELOPE, z: r.z }));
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
  // No zone (a grid built for a movement scene): no benches; TrafficGrid falls back to its own zone, as it always did.
  const benchX = zone ? BENCH_X.map((dx) => zone.x0 + dx) : [];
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

// ---------- profile "block": the pilot (docs/design/layout-study.md section 8) ----------
// One block of shelving, a back cross aisle (the engine's LC) and a front one (CC) with I/O in its middle, packing beyond
// the front. Aisles run along x; x grows from the west wall towards the front, z from the north wall. Every dimension the
// form does not give is here, and each is a guess until measured:
const BLOCK = Object.freeze({
  faceDepth: 0.5,    // m, depth of one shelf face (shop shelving is 0.4-0.6 m deep); a rack between two aisles is two faces
  bayLen: 1.2,       // m, one shelf bay along the aisle (common lengths 0.9-1.25 m)
  backCross: 1.5,    // m clear, the cross aisle at the back
  frontCross: 2.5,   // m clear, the cross aisle at the front, where I/O is
  packDepth: 4.0,    // m from the front cross aisle to the east wall: the packing strip
  tableFromWall: 0.6, // m, table centre from the east wall (a 1.6 x 0.8 m table against it)
  unloadFromTable: 0.9, // m west of a table's centre: where the picker stands to unload its tote
  tablePitch: 1.8,   // m between tables along z, centred on the front of the block, the middle ones first
  stagingPitch: 0.9, // m between waiting places of idle pickers along their column
  stagingGap: 1.2,   // m from I/O's row to the first waiting place, south (the second one as far north)
  stagingFromCross: 0.5, // m into the packing strip from the front cross aisle's edge: the column of the waiting places
  tableW: 0.8,       // m, a table from the wall (x); 1.6 m along it (z)
  tableL: 1.6,
  walkway: 1.3,      // m from the front cross aisle's edge: the line people walk along in the packing strip
  wallColumn: 0.53,  // m: rackClearance.solidsForGrid puts a wall column this deep inside the hall bounds, so the bounds
                     // lie that far outside the walls the floor has (the watch's walls are then where these are)
  tables: 8,         // one place per pack station of the sim
  staging: 8,
});

// Everything a block floor is, from the form values alone: aisles (count), bays (per aisle), aisleWidth (m, clear between
// the faces). Hand numbers: scripts/test_floor.js section 6.
// Racks: one single face against each long wall and a double rack between neighbouring aisles, so the
// block is aisles x (aisleWidth + 2 faceDepth) deep. Returned in the shape of buildFloor, plus what only a block has.
// packing: where the tables stand on the front wall. "front-middle" (the default) as before; "front-left" level with aisle 1
// (the first row, z smallest) and "front-right" level with the last aisle: left and right as the page draws the room (packing
// at the bottom, aisle 1 on the left), which is also left and right standing at the table looking at the shelves.
const PACKING = Object.freeze(["front-middle", "front-left", "front-right"]);
const FOLD_STEP = 0.05; // m: the places a folded table or waiting place may take along the front
const FOLD_TABLE_MARGIN = 0.3; // m a table's end keeps from a side wall
const FOLD_WAIT_MARGIN = 0.4;  // m a waiting place (a body of 0.6 m) keeps from a side wall: its half and 0.1 m
const FOLD_WAIT_CLEAR = 0.6;   // m a waiting place keeps from I/O's row, the walk to the tables (scripts/test_floor.js: a body's width)

/**
 * zs: the places along z (today's, in their order); depth: the shelving's width; margin: how far a place keeps from the side walls
 * (its half length and the walls' clearance); pitch: the least distance between two places; from: I/O's row; inward: +1, or -1 at
 * the right end; clear: how far a place keeps from I/O's row, which everybody walks along to the tables (0 for the tables);
 * away(z): whether a place there keeps out of the other ways people walk. In their order (the first are the ones a crew uses): a place inside [margin, depth - margin] and a pitch from the
 * places before it stays; any other takes the free place nearest `from` (the inward side first on a tie), on a grid of FOLD_STEP
 * from the wall; one with no free place keeps its old place beyond the side (further out while another stands there). When
 * all places fit, nothing moves.
 */
/** Metres from the point (x, z) to the segment a-b. */
function segmentDistance(x, z, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L)) : 0;
  return Math.hypot(x - a.x - t * dx, z - a.z - t * dz);
}

function foldInto(zs, depth, margin, pitch, from, inward, clear = 0, away = () => true) {
  const EPS = 1e-9, fits = (z) => z - margin >= -EPS && z + margin <= depth + EPS && Math.abs(z - from) >= clear - EPS && away(z), out = [];
  const free = (z) => out.every((t) => Math.abs(t - z) >= pitch - EPS);
  for (let k = 0; k < zs.length; k++) {
    if (fits(zs[k]) && free(zs[k])) { out.push(zs[k]); continue; }
    let best = null;
    for (let i = 0, z = margin; z <= depth - margin + EPS; i++, z = margin + i * FOLD_STEP) {
      if (!free(z) || !fits(z)) continue;
      const far = Math.abs(z - from), side = (z - from) * inward;
      if (best === null || far < best.far - EPS || (Math.abs(far - best.far) <= EPS && side > best.side)) best = { z: +z.toFixed(6), far, side };
    }
    if (best) { out.push(best.z); continue; }
    // no free place inside: its old place beyond the side, or further out a pitch at a time while another stands there
    let z = zs[k];
    const out_ = Math.sign(z - from) || inward;
    while (!free(z)) z = +(z + out_ * pitch).toFixed(6);
    out.push(z);
  }
  return out;
}
function buildBlockFloor({ aisles, bays, aisleWidth, tables: staffed = BLOCK.tables, packing = "front-middle" }) {
  if (!PACKING.includes(packing)) throw Error(`block floor: packing ${JSON.stringify(packing)}; it must be one of ${PACKING.join(", ")}`);
  const B = BLOCK, d = B.faceDepth, w = aisleWidth, pitch = w + 2 * d, depth = aisles * pitch, len = bays * B.bayLen;
  const rackX0 = B.backCross, rackX1 = rackX0 + len, backX = B.backCross / 2, frontX = rackX1 + B.frontCross / 2;
  const packX0 = rackX1 + B.frontCross, eastWall = packX0 + B.packDepth;
  const rows = Array.from({ length: aisles }, (_, i) => d + w / 2 + i * pitch); // aisle centre lines
  const aisleList = rows.map((z, i) => ({ id: "L:" + i, index: i, z, z0: z - w / 2, z1: z + w / 2, x0: rackX0, x1: rackX1 }));
  // Rack rows: row 0 and row `aisles` are single faces on the walls, the others double.
  const racks = [];
  for (let r = 0; r <= aisles; r++) {
    const z0 = r === 0 ? 0 : r * pitch - d, z1 = r === aisles ? depth : r * pitch + d;
    racks.push({ x0: rackX0, x1: rackX1, z0, z1, z: (z0 + z1) / 2 });
  }
  // I/O on the middle aisle row (the south one of the two middle rows when there are an even number): the route solver
  // crosses between the cross aisles along I/O's row (routing.js solveSide), which must be an aisle, not a rack.
  // Tables, unload places, staging and doors are centred on I/O, not on the depth of the block (two-rooms.md, "the packing
  // legs"): the walk from I/O to a table and back is then the same in every room. With an odd number of aisles I/O is
  // the middle of the block anyway; with an even number everything at packing stands half an aisle pitch further south.
  // At an end of the front wall I/O is level with the outer aisle, and the tables and waiting places stand round it as they
  // stand round I/O in the middle (mirrored at the right end, so the first table and waiting place are on the inside): every
  // walk at packing is the middle's, so the packing legs and the clearances are the same; the even-numbered tables and
  // places stand beyond the side of the shelves, and the hall holds them (two-rooms.md, "the packing table at an end").
  const inward = packing === "front-right" ? -1 : 1;
  const io = { x: frontX, z: rows[packing === "front-left" ? 0 : packing === "front-right" ? aisles - 1 : Math.floor(aisles / 2)] }, mid = io.z;
  // Tables against the east wall, centred on I/O, the middle ones first: + 0.9, - 0.9, + 2.7, ...
  // Always eight places, one per pack station the sim keeps (only the staffed ones are used); the hall holds all eight.
  // A place that stands beyond the side of the shelving folds in (docs/design/two-rooms.md, "the front folds into the width"): to
  // the free place inside the width nearest I/O, the inside first at an end, at least a pitch from every other. A place that fits
  // stays where it was, so a room whose places all fit is the floor it always was; one the width cannot hold stays beyond the side.
  const tableZ = foldInto(Array.from({ length: B.tables }, (_, k) => mid + (Math.floor(k / 2) + 0.5) * B.tablePitch * (k % 2 ? -1 : 1) * inward), depth, B.tableL / 2 + FOLD_TABLE_MARGIN, B.tablePitch, mid, inward);
  const tables = tableZ.map((z) => {
    const x = eastWall - B.tableFromWall;
    return { x, z, x0: x - B.tableW / 2, x1: x + B.tableW / 2, z0: z - B.tableL / 2, z1: z + B.tableL / 2 };
  });
  // Idle pickers wait at fixed places, whatever the staffing and the room (two-rooms.md, "the waiting places"): a column 0.5 m
  // into the packing strip, 1.2 m south of I/O's row, 1.2 m north, then 0.9 m further each. West of where anybody walks to a
  // table (picking.js leads along I/O's row to 1.6 m short of the unload place, 0.9 m into the strip, then straight) and of
  // the walkway people come back along (1.3 m into the strip); a packer more staffs a table, it moves nobody's place.
  const n = Math.max(1, Math.min(B.tables, staffed));
  // A waiting place also keeps a body's width from the last leg to every table it may serve, as picking.js leads it: along I/O's row to 1.6 m
  // short of the unload place, then straight to it (with the tables folded far along the front, that leg runs close to the column).
  // Only the tables inside the width count: one beyond the side is never staffed by a crew the room holds (roomHolds).
  const inWidth = (t) => t.z0 >= FOLD_TABLE_MARGIN - 1e-9 && t.z1 <= depth - FOLD_TABLE_MARGIN + 1e-9;
  const waitX = packX0 + B.stagingFromCross, legs = tables.filter(inWidth).map((t) => [{ x: t.x - B.unloadFromTable - 1.6, z: io.z }, { x: t.x - B.unloadFromTable, z: t.z }]);
  const clearOfLegs = (z) => legs.every(([a, b]) => segmentDistance(waitX, z, a, b) >= FOLD_WAIT_CLEAR - 1e-9);
  const stagingZ = foldInto(Array.from({ length: B.staging }, (_, k) => io.z + (k % 2 ? -1 : 1) * inward * (B.stagingGap + Math.floor(k / 2) * B.stagingPitch)), depth, FOLD_WAIT_MARGIN, B.stagingPitch, io.z, inward, FOLD_WAIT_CLEAR, clearOfLegs);
  const staging = stagingZ.map((z) => ({ x: waitX, z }));
  // The hall holds the block, all eight tables and the waiting places, so it does not change with the staffing either.
  const north = Math.min(0, ...tables.map((t) => t.z0 - 0.3), ...staging.map((s) => s.z - 0.6)), south = Math.max(depth, ...tables.map((t) => t.z1 + 0.3), ...staging.map((s) => s.z + 0.6));
  const walls = { west: 0, east: eastWall, north, south }; // the hall; bounds one wall column further out (see BLOCK)
  const bounds = { west: -B.wallColumn, east: eastWall, north: north - B.wallColumn, south: south + B.wallColumn };
  const corridor = (id, x, width) => ({ id, x, zs: rows.slice(), z0: id === "CC" ? north : 0, z1: id === "CC" ? south : depth, width });
  return {
    profile: "block",
    corridors: [corridor("LC", backX, B.backCross), corridor("CC", frontX, B.frontCross)],
    blocks: [{ id: "L", west: 0, east: 1, rows: rows.slice() }],
    io, packing: { x0: packX0, x1: eastWall, z0: north, z1: south }, bounds, walls, walkX: packX0 + B.walkway, staffed: n,
    // No dock doors in the pilot (the simple packing flow ends at the tables); three places on the east wall keep the
    // sim's anchors defined.
    doorZs: [mid - 1, mid, mid + 1], benchX: [],
    racks, aisleWidth: w, aisles: aisleList, tables, staging,
    unload: tables.map((t) => ({ x: t.x - B.unloadFromTable, z: t.z })),
  };
}

/**
 * The crew a block room has room for (docs/design/two-rooms.md, "the crew a room holds"): the packers of the tables and the
 * pickers of the waiting places that stand inside the shelving's width once the front has folded, counted from the first (the
 * staffed tables and a crew's waiting places are always the first ones). A pure function of the room: the engine, the people
 * answer, the form and the 3D room ask it. A larger crew still plays when it is asked for; its places beyond these stand beyond
 * the side of the shelves.
 */
function roomHolds({ aisles, aisleWidth, packing = "front-middle" }) {
  const f = buildBlockFloor({ aisles, bays: 2, aisleWidth, packing }), depth = aisles * (aisleWidth + 2 * BLOCK.faceDepth), EPS = 1e-9;
  const lead = (list, inside) => { const k = list.findIndex((p) => !inside(p)); return k < 0 ? list.length : k; };
  return {
    packers: lead(f.tables, (t) => t.z0 >= FOLD_TABLE_MARGIN - EPS && t.z1 <= depth - FOLD_TABLE_MARGIN + EPS),
    pickers: lead(f.staging, (s) => s.z >= FOLD_WAIT_MARGIN - EPS && s.z <= depth - FOLD_WAIT_MARGIN + EPS),
  };
}

module.exports = { buildFloor, floorGeometry, racksOf, baysOf, buildBlockFloor, roomHolds, FOLD_TABLE_MARGIN, FOLD_WAIT_MARGIN, BLOCK, PACKING, CORRIDOR_HALF_W, AISLE_Z_TOL };
