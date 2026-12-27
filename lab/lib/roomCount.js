"use strict";
// What a room holds and how far people walk in it for a day of orders, counted without the simulator. Pure: data in, data
// out; no files, no engine, no DOM, no node: module, so the page can call it on every key press (docs/design/two-rooms.md,
// step 2). A day of 2,000 order rows in a room of 8,000 places takes a few milliseconds (lab/test/test_room_count.js times it).
//
//   const days = dayInputs(items);                       // readTable(text).items -> sales by product and day, orders by day
//   const day = prepareDay(days, "2010-12-06");          // once per file and day: the trips (they do not depend on the room)
//   const r = countRoom(room, day, { rule: "sellers" }); // per key press: fit, floor, walking, the products that carry the day
//   const c = compareRooms(now, changed, day, places);   // both, the differences, and where products go in the changed room
//
// room: { aisles 1-20, aisleLengthM (whole 1.2 m bays, 2-25), aisleWidthM 1.2-2.4, levels 1-6, productsPerShelf (default 6),
//         buildingWidthM, buildingDepthM (optional: inside the walls; width along the wall packing stands at, depth from it to
//         the back wall), productsKept (optional: how many different products the shop holds, if more than the file shows),
//         packingAt: "pilot" (default) | "middle", packing: "middle" (default) | "left" | "right" (where the table stands on the
//         front wall, PACKING_SIDES) }
// places: { rule: "sellers" | "fronts" | "scattered" | "given", seed (scattered, default 1), list ({ product: place id }, given) }
//   Two readings of "best sellers next to packing", both ranked by the sales of the other days: "sellers", the pilot's (each
//   product to the free place nearest packing by the walk there, so the aisles beside packing fill first, front to back), and
//   "fronts" (the front bays of all aisles fill first, the aisles nearest packing first within a row of bays).
//
// The geometry is the pilot's single block (branch YUjinEDU/product-layout-study, src/core/sim/floorPlan.js BLOCK and
// buildBlockFloor, src/core/sim/blockLayout.js), written down once in PILOT below and compared with the pilot's own numbers
// by lab/test/test_room_count.js as soon as both are in one tree. Coordinates as the pilot's: x along the aisles from the
// back wall to the front (packing), z across them; an aisle has a face of shelves on each side; one cross aisle at the back,
// one at the front, packing beyond the front one.
//
// How orders become trips (the engine's batchStops in footwear/routing.js with the pilot's tripUnits 4, written again):
//   1. The day's orders in time order (ties: order number), so the order of rows in the file changes nothing.
//   2. An order of more units than a tote holds is cut into tote-sized pieces, its units taken in walk order (the place
//      nearest packing first); the engine cuts in file order. A row of 3 is 3 units of the tote and one visit to the place.
//   3. Next fit: a piece that does not fit in the open tote (by its boxes, its 8 orders or its 9 compartments) closes it, and a new trip begins. The engine also never puts two
//      waves in one tote; here the day is one wave (a trip of 4 units crosses a wave boundary at most once per wave).
// Which way through the aisles (the engine's planWaveRoute/solveSide, which the study's `shipped` policy takes as
// candidate 0): the visited aisles in order across the block, both directions tried; each aisle either in and back out on the
// side it was entered (as far as its farthest place) or walked through to the other cross aisle, chosen by a small dynamic
// programme; start and end at packing on the front cross aisle. With packingAt "pilot" packing stands where the pilot puts
// I/O: on the front cross aisle level with the middle aisle (the south of the two middle ones when there is an even number),
// and the walk may cross to the back along that aisle as the engine does. With "middle" it stands at the middle of the
// front; with an even number of aisles that is level with a rack, and no crossing is offered there.
// The packing legs are counted once a trip, packingLegsOf below: from the first waiting place to I/O, from I/O to the
// table, and back to the waiting place, as the pilot walks them. The pilot stands the tables centred on I/O and the waiting
// places beside it (floorPlan.js buildBlockFloor), so the legs are the same with any number of packers and in every room
// wide enough to hold the first table and waiting place where they stand; a narrower room folds them inside its width.
// They are those of the first picker at the first table. Not counted: the walk to a table further out
// (with 3 or more packers, when the first two are busy) and from a waiting place further out (the third picker and on).
// What is not counted: picking time in the walking, the keep-right lanes of the cross aisles (at most 0.6 m a leg),
// waiting for others. The time each aisle is occupied (occupancy: visits,
// further units and the least walking inside it) is counted apart, with the seconds at a place that prepareDay is given.

const { TROLLEY_TOTES, TOTAL_COMPARTMENTS, TOTE_CAPACITY } = require("../../src/core/footwear/routing"); // the trip's limits, the engine's numbers
const { buildBlockFloor } = require("../../src/core/sim/floorPlan"); // where the first table and waiting place stand (packingLegsOf)
const { workdays } = require("./orderDay"); // the day of work of an order: one definition (docs/design/workday.md)
const PILOT = Object.freeze({
  faceDepth: 0.5,       // m, one shelf face (floorPlan.js BLOCK.faceDepth)
  bayLen: 1.2,          // m, one shelf bay along the aisle (BLOCK.bayLen; lab/lib/layout.js BAY_LEN_M)
  backCross: 1.5,       // m clear, the cross aisle at the back (BLOCK.backCross)
  frontCross: 2.5,      // m clear, the cross aisle at the front (BLOCK.frontCross)
  packDepth: 4.0,       // m, front cross aisle to the front wall: the packing strip (BLOCK.packDepth)
  productsPerShelf: 6,  // products on one shelf of one bay (blockLayout.js CELLS_PER_SHELF)
  shelfRank: Object.freeze([2, 3, 1, 4, 5, 6]), // shelves filled first at equal distance (blockLayout.js shelfRank)
  tableFromWall: 0.6,   // m, the packing table's centre from the wall beyond packing (BLOCK.tableFromWall)
  unloadFromTable: 0.9, // m, the unload place before the table (BLOCK.unloadFromTable)
  tablePitch: 1.8,      // m between tables; the first is half of it beside I/O (BLOCK.tablePitch)
  stagingGap: 1.2,      // m from I/O's row to the first waiting place (BLOCK.stagingGap)
  stagingFromCross: 0.5, // m into the packing strip: the column of the waiting places (BLOCK.stagingFromCross)
  walkway: 1.3,         // m from the front cross aisle's edge: the line people walk in the packing strip (BLOCK.walkway)
  lead: 1.6,            // m, the last leg to the table goes straight from this far short of it (subsystems/picking.js)
});
// One trip's packing legs, in metres: waiting place to I/O (east to the walkway, along it to I/O's row, west to I/O), I/O to
// the unload place (along I/O's row to `lead` short of it, then straight), back to the waiting place (to the walkway, along
// it, west to the place). They are those of the first picker at the first table, read off the floor the engine builds
// (floorPlan.js buildBlockFloor): the tables and waiting places stand round I/O, and in a narrow room the fold moves the
// first of them inside the room's width (two-rooms.md, "the waiting places"), so the legs are a property of the room.
// PACKING_LEGS_M is their length wherever nothing folded (10.84 m: the first table half a pitch beside I/O, the first
// waiting place stagingGap from it). lab/test/test_room_count.js measures them on the pilot's floor; room_metres.js in the engine.
const LEGS = new Map(); // "aisles width side" -> metres
function legsOf(dzWait, dzTable) {
  const P = PILOT, dx = P.frontCross / 2 + P.packDepth - P.tableFromWall - P.unloadFromTable;
  const toWalkway = P.packDepth - P.tableFromWall - P.unloadFromTable - P.walkway, inStrip = P.walkway - P.stagingFromCross;
  return (inStrip + Math.abs(dzWait) + P.frontCross / 2 + P.walkway) + (dx - P.lead + Math.hypot(P.lead, Math.abs(dzTable))) + (toWalkway + Math.abs(dzWait - dzTable) + inStrip);
}
const PACKING_LEGS_M = legsOf(PILOT.stagingGap, PILOT.tablePitch / 2);
function packingLegsOf(room) {
  const side = room.packingAt === "middle" ? "middle" : room.packing ?? "middle", key = [room.aisles, room.aisleWidthM, side].join(" ");
  if (!LEGS.has(key)) {
    const f = buildBlockFloor({ aisles: room.aisles, bays: 2, aisleWidth: room.aisleWidthM, packing: "front-" + side });
    if (LEGS.size > 256) LEGS.clear();
    LEGS.set(key, legsOf(f.staging[0].z - f.io.z, f.tables[0].z - f.io.z));
  }
  return LEGS.get(key);
}
// The form's range, the one place it is written (lab/lib/layout.js and roomWords.js read it): 1 to 20 aisles of 2.4 to 30 m,
// the small shops the page is for (two-rooms.md "the form's limits"); width 1.2 to 2.4 m with its reasons there.
// carry: shoe boxes one person takes on a trip. 24 at most: the simulated trip holds at most 27 boxes and 8 orders
// (dispatch.js, footwear/routing.js TROLLEY_CAPACITY and TROLLEY_TOTES, fixed in the engine) and closes at 24 units of orders
// (the wave, orders.js DEFAULTS.linesPerWave), so more is not simulated (measured 2026-12-27: 47 trips at 24, 27 and 48 on
// morning_peak). The 8 orders close a trip in the count too (prepareDay; two-rooms.md, "what people carry").
const LIMITS = Object.freeze({ carry: [1, 24], aisles: [1, 20], bays: [2, 25], aisleWidthM: [1.2, 2.4], levels: [1, 6], productsPerShelf: [1, 40] });
const WALK_SPEED = 1.2;  // m/s with a tote (the task's number; the pilot's TOTE.speed is a setting, walkSpeedTote)
const TOTE_UNITS = 4;    // shoe boxes a tote holds (lab/lib/layout.js BLOCK_RULES.tripUnits)
const CARRIES = 0.1;     // a product on more than this share of the trips carries the day (two-rooms.md decision 2)
// Seconds at a place, for the time an aisle is occupied. VISIT_SEC: the mean of the engine's draws for one visit
// (src/core/sim/parameters.js samplePickComponents with the defaults of PARAMETER_SPECS): search triangular(3, searchTime 6.2,
// 15) = 8.07 s, touch at waist height triangular(0.82, 1, 1.22 x touchTimeMid 4.0) = 4.05 s, scan triangular(2,
// scanConfirmTime 3.0, 4) = 3.00 s; 15.1 s. Left out so that it stays a lower limit: the slower low and high shelves (touch
// 4.8 and 5.2 s) and interruptions (interruptionProb 9.5 % of visits, median 44 s). UNIT_SEC: each further unit of the same
// visit (src/core/sim/visitUnit.js VISIT_UNIT_SEC, measured on a real pick log). The test compares both with the engine's.
const VISIT_SEC = 15.1;
const UNIT_SEC = 0.9;
const EPS = 1e-9;

const two = (n) => String(n).padStart(2, "0");
const naturalLess = (a, b) => {
  const da = /^\d+$/.test(a), db = /^\d+$/.test(b);
  if (da && db && a.length !== b.length) return a.length < b.length;
  return a < b;
};
const byNatural = (a, b) => (a === b ? 0 : naturalLess(a, b) ? -1 : 1);
const byKey = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// ---------- the room ----------

/** The room as the form gives it -> { room, problems }: problems are sentences, and the room is null when there are any. */
function normalizeRoom(input = {}) {
  const v = { productsPerShelf: PILOT.productsPerShelf, packingAt: "pilot", packing: "middle", ...input }, problems = [];
  const num = (k) => typeof v[k] === "number" && Number.isFinite(v[k]);
  const whole = (k, [lo, hi], what) => { if (!Number.isInteger(v[k]) || v[k] < lo || v[k] > hi) problems.push(`${k} is ${JSON.stringify(v[k])}; it must be ${what}, a whole number from ${lo} to ${hi}`); };
  whole("aisles", LIMITS.aisles, "how many aisles");
  whole("levels", LIMITS.levels, "how many shelves one above the other");
  whole("productsPerShelf", LIMITS.productsPerShelf, "how many different products stand on one shelf of 1.2 m");
  let bays = NaN;
  if (!num("aisleLengthM")) problems.push(`aisleLengthM is ${JSON.stringify(v.aisleLengthM)}; it must be the length of an aisle in metres`);
  else {
    bays = Math.round(v.aisleLengthM / PILOT.bayLen);
    if (Math.abs(bays * PILOT.bayLen - v.aisleLengthM) > 1e-6) {
      const lo = Math.floor(v.aisleLengthM / PILOT.bayLen) * PILOT.bayLen, hi = Math.ceil(v.aisleLengthM / PILOT.bayLen) * PILOT.bayLen;
      problems.push(`aisleLengthM ${v.aisleLengthM} m is not a whole number of 1.2 m shelf bays; say ${lo.toFixed(1)} or ${hi.toFixed(1)} m`);
    } else if (bays < LIMITS.bays[0] || bays > LIMITS.bays[1]) problems.push(`aisleLengthM ${v.aisleLengthM} m is ${bays} bays; it must be ${LIMITS.bays[0]} to ${LIMITS.bays[1]} bays (${(LIMITS.bays[0] * PILOT.bayLen).toFixed(1)} to ${(LIMITS.bays[1] * PILOT.bayLen).toFixed(1)} m)`);
  }
  if (!num("aisleWidthM") || v.aisleWidthM < LIMITS.aisleWidthM[0] - EPS || v.aisleWidthM > LIMITS.aisleWidthM[1] + EPS) problems.push(`aisleWidthM is ${JSON.stringify(v.aisleWidthM)}; it must be the metres clear between the shelves, 1.2 to 2.4`);
  for (const k of ["buildingWidthM", "buildingDepthM"]) if (v[k] !== undefined && v[k] !== null && !(num(k) && v[k] > 0)) problems.push(`${k} is ${JSON.stringify(v[k])}; it must be metres inside the walls, or left out`);
  if ((v.buildingWidthM == null) !== (v.buildingDepthM == null)) problems.push("give the building's inside width and depth both, or neither");
  if (v.productsKept !== undefined && v.productsKept !== null && !(Number.isInteger(v.productsKept) && v.productsKept >= 0)) problems.push(`productsKept is ${JSON.stringify(v.productsKept)}; it must be a whole number of products, or left out`);
  if (v.packingAt !== "pilot" && v.packingAt !== "middle") problems.push(`packingAt is ${JSON.stringify(v.packingAt)}; it must be "pilot" or "middle"`);
  if (!PACKING_SIDES.includes(v.packing)) problems.push(`packing is ${JSON.stringify(v.packing)}; it must be ${PACKING_SIDES.join(", ")}: where the packing table stands on the front wall`);
  else if (v.packing !== "middle" && v.packingAt !== "pilot") problems.push(`packing ${v.packing} stands at an end of the front wall; packingAt "middle" is a reading of the middle only`);
  if (problems.length) return { room: null, problems };
  return {
    room: { aisles: v.aisles, bays, aisleLengthM: bays * PILOT.bayLen, aisleWidthM: v.aisleWidthM, levels: v.levels, productsPerShelf: v.productsPerShelf,
      building: v.buildingWidthM == null ? null : { widthM: v.buildingWidthM, depthM: v.buildingDepthM }, productsKept: v.productsKept ?? null, packingAt: v.packingAt, packing: v.packing },
    problems,
  };
}

/** The lines of the block, in the pilot's arithmetic (floorPlan.js buildBlockFloor), so the numbers agree to the last bit. */
function geometryOf(room) {
  const B = PILOT, d = B.faceDepth, w = room.aisleWidthM, pitch = w + 2 * d, depth = room.aisles * pitch, len = room.bays * B.bayLen;
  const rackX0 = B.backCross, rackX1 = rackX0 + len, backX = B.backCross / 2, frontX = rackX1 + B.frontCross / 2;
  const rows = Array.from({ length: room.aisles }, (_, i) => d + w / 2 + i * pitch);
  const pilotZ = rows[room.packing === "left" ? 0 : room.packing === "right" ? room.aisles - 1 : Math.floor(room.aisles / 2)]; // floorPlan.js buildBlockFloor's I/O
  const ioZ = room.packingAt === "middle" ? depth / 2 : pilotZ;
  const ioRow = rows.findIndex((z) => Math.abs(z - ioZ) < EPS); // the aisle level with packing, or -1
  return { pitch, rows, rackX0, rackX1, backX, frontX, span: frontX - backX, ioZ, ioRow, widthM: depth, depthM: rackX1 + B.frontCross + B.packDepth, legsM: packingLegsOf(room) };
}

/**
 * The places in walk order: shelves (aisle, side, bay, shelf) sorted as the pilot ranks them (blockLayout.js: one-way
 * distance from I/O along the front cross aisle and into the aisle, then waist-high shelves first, then the id), each with
 * productsPerShelf cells. Ids are the pilot's: "03-S-07-2" is aisle 3, south face, bay 7 from the back, shelf 2.
 */
const PLACES = new Map(); // room form -> its places (frozen: the same for every count of that room)
function placesOf(room, g) {
  const key = [room.aisles, room.bays, room.aisleWidthM, room.levels, room.productsPerShelf, room.packingAt, room.packing].join(" ");
  const known = PLACES.get(key);
  if (known) return known;
  if (PLACES.size > 64) PLACES.clear();
  const B = PILOT, locs = [];
  for (let i = 0; i < room.aisles; i++) for (const side of ["N", "S"]) for (let b = 0; b < room.bays; b++) for (let s = 1; s <= room.levels; s++) {
    const sx = g.rackX0 + (b + 0.5) * B.bayLen;
    locs.push({ id: `${two(i + 1)}-${side}-${two(b + 1)}-${s}`, aisle: i, x: sx, shelf: s, cost: (g.rackX1 - sx) + Math.abs(g.rows[i] - g.ioZ) });
  }
  const rank = (s) => B.shelfRank.indexOf(s);
  locs.sort((a, b) => a.cost - b.cost || rank(a.shelf) - rank(b.shelf) || (a.id < b.id ? -1 : 1));
  const walkIndex = new Map(locs.map((l, k) => [l.id, Object.freeze(l) && k]));
  const out = Object.freeze({ locs: Object.freeze(locs), walkIndex, slots: locs.length * room.productsPerShelf });
  PLACES.set(key, out);
  return out;
}

// ---------- the day ----------

/**
 * readTable(text).items -> { days: [{ day, orders, units }], sales: Map product -> Map day -> { units, lines, first }, ordersByDay: Map day -> orders,
 * products: [all product keys], workday }. The day of an order is the shop's day of work, from orderDay.js (workdays, the one
 * definition people, why and check_orders use): the day of its last row, or the next one when it was placed after the
 * cutoff; a file whose orders come in round the clock is cut at 08:00. A file without dates is one day, null.
 * workday: { start, cutoff } (minutes, as splitDays takes them) -> also returned: { start, cutoff, assumed, roundTheClock, late }.
 */
function dayInputs(items, workday = {}) {
  const wd = workdays(items, { start: workday.start ?? null, cutoff: workday.cutoff ?? null });
  const byOrder = new Map();
  for (const it of items) {
    let o = byOrder.get(it.order);
    if (!o) { const w = wd.orders.get(it.order); byOrder.set(it.order, o = { id: String(it.order), time: null, day: w && w.time !== null && w.time !== undefined ? w.day ?? null : null, late: !!(w && w.late), lines: [] }); }
    o.lines.push({ sku: it.sku, qty: it.qty, time: it.time ?? null });
    if (it.time !== null && it.time !== undefined && (o.time === null || it.time < o.time)) o.time = it.time;
  }
  const sales = new Map(), ordersByDay = new Map();
  for (const o of byOrder.values()) {
    if (!ordersByDay.has(o.day)) ordersByDay.set(o.day, []);
    ordersByDay.get(o.day).push({ id: o.id, time: o.time, late: o.late, lines: o.lines.map(({ sku, qty }) => ({ sku, qty })) });
    for (const l of o.lines) {
      let m = sales.get(l.sku);
      if (!m) sales.set(l.sku, m = new Map());
      let d = m.get(o.day);
      if (!d) m.set(o.day, d = { units: 0, lines: 0, first: null });
      d.units += l.qty; d.lines++;
      if (l.time !== null && (d.first === null || l.time < d.first)) d.first = l.time;
    }
  }
  const days = [...ordersByDay.entries()].map(([day, orders]) => ({ day, orders: orders.length, units: orders.reduce((n, o) => n + o.lines.reduce((u, l) => u + l.qty, 0), 0) }))
    .sort((a, b) => (a.day === b.day ? 0 : a.day === null ? -1 : b.day === null ? 1 : a.day < b.day ? -1 : 1));
  let late = 0;
  for (const o of byOrder.values()) if (o.late) late++;
  return { days, sales, ordersByDay, products: [...sales.keys()].sort(byKey), workday: { start: wd.start, cutoff: wd.cutoff, assumed: wd.assumed, roundTheClock: wd.roundTheClock, nightPct: Math.round(wd.night * 1000) / 10, late } };
}

/**
 * The days a comparison is made on: every day of the file but the first and the last (often cut short), oldest first, `n`
 * of them evenly spaced (index round((k + 0.5) * days / n)); a file of one or two days: all of them. -> { dated, chosen }
 */
function chooseDays(inputs, n) {
  const dated = inputs.days.filter((d) => d.day !== null), inner = dated.length > 2 ? dated.slice(1, -1) : inputs.days;
  return { dated, chosen: inner.length <= n ? inner : Array.from({ length: n }, (_, k) => inner[Math.min(inner.length - 1, Math.round((k + 0.5) * inner.length / n))]) };
}

// A sale's stamp: day, then time, as text that sorts as they do ("~" sorts after every stamp: no sale).
const stampOf = (d, t) => `${d ?? ""} ${t === null ? "" : t.toFixed(3).padStart(12, "0")}`;
const TOTALS = new WeakMap(); // inputs -> Map product -> { units, lines, first, firstDay, second } over all days
function salesTotals(inputs) {
  let m = TOTALS.get(inputs);
  if (m) return m;
  m = new Map();
  for (const p of inputs.products) {
    const t = { units: 0, lines: 0, first: "~", firstDay: undefined, second: "~" };
    for (const [d, x] of inputs.sales.get(p)) {
      t.units += x.units; t.lines += x.lines;
      const f = stampOf(d, x.first);
      if (f < t.first) { t.second = t.first; t.first = f; t.firstDay = d; } else if (f < t.second) t.second = f;
    }
    m.set(p, t);
  }
  TOTALS.set(inputs, m);
  return m;
}

/**
 * One day, ready for any room: the orders in time order, the trips as pieces of orders (the same in every room), and the
 * sales of the other days (never the day answered) for the best-sellers rule. toteUnits: shoe boxes a tote holds.
 */
function prepareDay(inputs, day, { toteUnits = TOTE_UNITS, visitSec = VISIT_SEC, unitSec = UNIT_SEC } = {}) {
  for (const [k, v] of [["visitSec", visitSec], ["unitSec", unitSec]]) if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 600) throw Error(`${k} is ${JSON.stringify(v)}; it must be seconds at a place, 0 to 600`);
  if (!Number.isInteger(toteUnits) || toteUnits < 1) throw Error(`toteUnits is ${JSON.stringify(toteUnits)}; it must be a whole number of shoe boxes, 1 or more`);
  const raw = inputs.ordersByDay.get(day ?? null);
  if (!raw || !raw.length) throw Error(`the file has no orders on ${day ?? "its one day"}`);
  // In time order; orders placed after the last cutoff waited for the start, so they go first (workdays: late).
  const orders = raw.map((o) => ({ id: o.id, time: o.time, late: !!o.late, units: o.lines.reduce((n, l) => n + l.qty, 0), lines: o.lines }))
    .sort((a, b) => (b.late ? 1 : 0) - (a.late ? 1 : 0) || (a.time ?? 0) - (b.time ?? 0) || byNatural(a.id, b.id));
  // Next fit over tote-sized pieces (routing.js batchStops): a piece is [order index, first unit, units]. A trip closes when
  // the next piece would pass toteUnits, or would be its (TROLLEY_TOTES + 1)-th order, or would need more than
  // TOTAL_COMPARTMENTS compartments of TOTE_CAPACITY boxes (each order in its own); byOrders: trips closed by the orders.
  const trips = [], inTrip = new Map(); // order index -> units in the open trip
  let cur = [], used = 0, slots = 0, byOrders = 0;
  const slotsOf = (u) => Math.ceil(u / TOTE_CAPACITY);
  orders.forEach((o, k) => {
    for (let at = 0; at < o.units; at += toteUnits) {
      const n = Math.min(toteUnits, o.units - at), had = inTrip.get(k) ?? 0;
      const orderFull = !had && inTrip.size + 1 > TROLLEY_TOTES, slotsFull = slots - slotsOf(had) + slotsOf(had + n) > TOTAL_COMPARTMENTS;
      if (cur.length && (used + n > toteUnits || orderFull || slotsFull)) {
        if (used + n <= toteUnits) byOrders++;
        trips.push(cur); cur = []; used = 0; slots = 0; inTrip.clear();
      }
      const before = inTrip.get(k) ?? 0;
      cur.push([k, at, n]); used += n; slots += slotsOf(before + n) - slotsOf(before); inTrip.set(k, before + n);
    }
  });
  if (cur.length) trips.push(cur);
  // Sales of each product on the other days: what "best sellers next to packing" can know without hindsight; and on all
  // days, the order a scattered map is drawn from. Both rank by units, then rows, then the first sale, so that a product's
  // name decides only between products that sold exactly alike (renaming then moves nothing else).
  // All days are summed once per file (salesTotals); the other days are all days less the one answered, and their first
  // sale is the earliest of the product's days unless that is the day answered, then the second earliest.
  const others = new Map(), all = new Map(), totals = salesTotals(inputs), key = day ?? null;
  let otherDays = 0;
  for (const d of inputs.days) if (d.day !== key) otherDays++;
  for (const p of inputs.products) {
    const t = totals.get(p), x = inputs.sales.get(p).get(key);
    all.set(p, { units: t.units, lines: t.lines, first: t.first });
    others.set(p, x ? { units: t.units - x.units, lines: t.lines - x.lines, first: t.firstDay === key ? t.second : t.first } : { units: t.units, lines: t.lines, first: t.first });
  }
  const rows = orders.reduce((n, o) => n + o.lines.length, 0), units = orders.reduce((n, o) => n + o.units, 0);
  return { day: day ?? null, orders, trips, byOrders, toteUnits, visitSec, unitSec, products: inputs.products, others, all, otherDays, rows, units };
}

// ---------- where products stand ----------

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const bySales = (m) => (a, b) => { const x = m.get(a), y = m.get(b); return y.units - x.units || y.lines - x.lines || (x.first < y.first ? -1 : x.first > y.first ? 1 : 0) || byKey(a, b); };
/** Products in the order they take the places along the walk, by a rule that needs no room: sellers or scattered. */
// The order products take places in depends only on the day and the rule (and the seed), not on the room: kept per day.
const RANKS = new WeakMap();
function rankProducts(day, places) {
  let m = RANKS.get(day);
  if (!m) RANKS.set(day, m = new Map());
  const key = places.rule === "scattered" ? `scattered ${places.seed ?? 1}` : places.rule === "fronts" ? "sellers" : places.rule;
  let r = m.get(key);
  if (!r) { r = rankOnce(day, places); if (r.order) Object.freeze(r.order); m.set(key, r); }
  return r;
}
function rankOnce(day, places) {
  const all = day.products.slice();
  if (places.rule === "sellers" || places.rule === "fronts") {
    if (!day.otherDays) return { problem: "best sellers next to packing needs other days in the file to tell them by; this file has one day, and that day's own sales would be hindsight. Give a location list, or use scattered" };
    return { order: all.sort(bySales(day.others)) };
  }
  if (places.rule === "scattered") {
    const seed = places.seed ?? 1;
    if (!Number.isInteger(seed)) return { problem: `seed is ${JSON.stringify(seed)}; it must be a whole number` };
    all.sort(bySales(day.all)); // drawn from an order that does not depend on names (the draw is uniform whatever the order)
    const r = mulberry32(seed);
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
    return { order: all };
  }
  return { problem: `the rule for places is ${JSON.stringify(places.rule)}; it must be "sellers", "fronts", "scattered" or "given"` };
}

/** Product -> walk slot (index in walk order of the cells), and the problems; slot k is shelf locs[floor(k / perShelf)]. */
/**
 * The places in use, as walk slots in walk order: the first `limit`, less `emptyBack` taken from the back bay rows (bay 1
 * first, the farthest from packing first within a row), as when a room has a few more places than it should hold.
 */
function usableSlots(room, pl, limit = pl.slots, emptyBack = 0) {
  const per = room.productsPerShelf, empty = new Set();
  if (emptyBack > 0) {
    const back = pl.locs.map((l, k) => ({ k, bay: Number(l.id.split("-")[2]), cost: l.cost, id: l.id }))
      .sort((a, b) => a.bay - b.bay || b.cost - a.cost || (a.id < b.id ? 1 : -1));
    for (const l of back) { for (let c = per - 1; c >= 0 && empty.size < emptyBack; c--) empty.add(l.k * per + c); if (empty.size >= emptyBack) break; }
  }
  const out = [];
  for (let k = 0; k < Math.min(limit, pl.slots); k++) if (!empty.has(k)) out.push(k);
  return out;
}

function placeProducts(room, pl, day, places, carry = null) {
  const from = carry && carry.slotOf;
  const usable = carry && (carry.limit !== undefined || carry.emptyBack) ? usableSlots(room, pl, carry.limit ?? pl.slots, carry.emptyBack ?? 0) : null;
  const slotAt = (k) => (usable ? usable[k] : k), limit = usable ? usable.length : pl.slots;
  const per = room.productsPerShelf, slotOf = new Map(), problems = [];
  if (places.rule === "given" && !from) {
    const list = places.list ?? {}, taken = new Map();
    for (const p of Object.keys(list).sort(byKey)) {
      const k = pl.walkIndex.get(list[p]);
      if (k === undefined) { problems.push(`${p} stands at "${list[p]}", which is not a place in this room`); continue; }
      const n = taken.get(k) ?? 0;
      if (n >= per) { problems.push(`more than ${per} products stand on shelf ${list[p]}`); continue; }
      taken.set(k, n + 1); slotOf.set(p, k * per + n);
    }
    const missing = new Set();
    for (const o of day.orders) for (const l of o.lines) if (!slotOf.has(l.sku)) missing.add(l.sku);
    if (missing.size) problems.push(`${missing.size} product${missing.size === 1 ? "" : "s"} of the day ${missing.size === 1 ? "has" : "have"} no place in the list (${[...missing].sort(byKey).slice(0, 3).join(", ")}${missing.size > 3 ? ", ..." : ""})`);
    return { slotOf, problems };
  }
  if (from) {
    // The changed room: every product keeps its number along the walk (the 40th place from packing stays the 40th). When
    // the changed room has fewer places, the last ones close up at its end, in the same order: the k-th of P products takes
    // min(its number, places - (P - k)), which keeps the order and changes nothing in a room as large as the first.
    const entries = [...from.entries()].sort((a, b) => a[1] - b[1] || byKey(a[0], b[0])), P = entries.length;
    // limit: only the first `limit` places along the walk in use (the farthest ones left empty).
    if (P > limit) return { slotOf, problems: ["the changed room has fewer places than there are products"] };
    if (carry.kept !== undefined) {
      // Closed up (closeUpOf): all kept products on the nearest places, in their order along the walk. Where the products
      // nobody ordered stood is not known, so they are taken as spread evenly between the ordered ones: the i-th ordered
      // product at place k had k - i of the others' places before it, of which a share (kept - P) / (places - P) is filled.
      const f = carry.places > P ? Math.max(0, carry.kept - P) / (carry.places - P) : 0;
      entries.forEach(([p, k], i) => slotOf.set(p, slotAt(i + Math.floor((k - i) * f + 1e-9))));
      return { slotOf, problems };
    }
    entries.forEach(([p, k], i) => slotOf.set(p, slotAt(Math.min(k, limit - (P - i)))));
    return { slotOf, problems };
  }
  const ranked = rankProducts(day, places);
  if (ranked.problem) return { slotOf, problems: [ranked.problem] };
  if (places.rule === "scattered") {
    // Scattered over the whole room, not only its front: the products in their seeded order take seeded places.
    const r = mulberry32((places.seed ?? 1) ^ 0x5bd1e995), perm = Array.from({ length: pl.slots }, (_, k) => k);
    for (let i = perm.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
    ranked.order.forEach((p, k) => { if (k < pl.slots) slotOf.set(p, perm[k]); });
  } else if (places.rule === "fronts") {
    // The front bays of every aisle first: the slots by bay from the front, then by the distance across to packing, then as
    // the walk order ranks them (waist-high shelves first, the id); only the slots in use.
    const inUse = usable ? new Set(usable) : null, order = frontSlots(room, pl).filter((k) => !inUse || inUse.has(k));
    ranked.order.forEach((p, k) => { if (k < order.length) slotOf.set(p, order[k]); });
  } else ranked.order.forEach((p, k) => { if (k < limit) slotOf.set(p, slotAt(k)); });
  return { slotOf, problems };
}

/**
 * A counted room's products closed up towards packing, as the carry of countRoom: every product it keeps (the file's and
 * the ones nobody ordered, room.productsKept) on the places nearest packing, the far ones left empty.
 */
const closeUpOf = (a) => ({ slotOf: a.slotOf, limit: a.fit.products, kept: a.fit.products, places: a.fit.places });

/** The slots in the order "fronts" fills them: bay rows from the front, within a row the aisles nearest packing first. */
function frontSlots(room, pl) {
  const per = room.productsPerShelf, bay = (l) => Number(l.id.split("-")[2]), across = (l) => Math.round((l.cost - (room.bays - bay(l) + 0.5) * PILOT.bayLen) * 1e6);
  const k = pl.locs.map((l, i) => ({ i, bay: bay(l), across: across(l) })).sort((a, b) => b.bay - a.bay || a.across - b.across || a.i - b.i);
  const out = [];
  for (const { i } of k) for (let c = 0; c < per; c++) out.push(i * per + c);
  return out;
}

// ---------- the walk ----------

/**
 * One trip's walk in metres. stops: Map aisle -> [min x, max x] of its places. The engine's planWaveRoute for one block:
 * both sweeps across the block, a dynamic programme over (entered from, left by) the front or the back cross aisle.
 */
function tripLength(stops, g) {
  const aisles = [...stops.keys()].sort((a, b) => a - b);
  const cross = g.ioRow >= 0; // the walk may go to the back along the aisle level with packing
  const n = aisles.length, cx0 = g.frontX, cx1 = g.backX;
  let best = Infinity;
  // Both sweeps (aisles in rising order, then falling); dp0 / dp1: the least walk so far, left by the front / the back.
  for (let dir = 0; dir < 2; dir++) {
    let dp0 = Infinity, dp1 = Infinity, prev = -1;
    for (let k = 0; k < n; k++) {
      const a = aisles[dir === 0 ? k : n - 1 - k], z = g.rows[a], st = stops.get(a), minX = st[0], maxX = st[1];
      let next0 = Infinity, next1 = Infinity;
      for (let exit = 0; exit < 2; exit++) for (let entry = 0; entry < 2; entry++) {
        let total;
        if (k === 0) total = entry === 0 ? Math.abs(z - g.ioZ) : cross ? g.span + Math.abs(z - g.ioZ) : Infinity;
        else total = (entry === 0 ? dp0 : dp1) + Math.abs(z - g.rows[prev]);
        total += entry !== exit ? g.span : entry === 0 ? 2 * Math.abs(minX - cx0) : 2 * Math.abs(maxX - cx1);
        if (exit === 0) { if (total < next0) next0 = total; } else if (total < next1) next1 = total;
      }
      dp0 = next0; dp1 = next1; prev = a;
    }
    const back = Math.abs(g.ioZ - g.rows[prev]);
    const end = Math.min(dp0 + back, cross ? dp1 + back + g.span : Infinity);
    if (end < best - 1e-6) best = end;
  }
  return best;
}

// ---------- fit ----------

function fitOf(room, g, slots, products) {
  const spare = slots - products, b = room.building;
  const inside = b ? g.widthM <= b.widthM + EPS && g.depthM <= b.depthM + EPS : null;
  const turned = b && !inside ? g.widthM <= b.depthM + EPS && g.depthM <= b.widthM + EPS : false;
  return { places: slots, products, spare, holds: spare >= 0, floor: { widthM: g.widthM, depthM: g.depthM, areaM2: g.widthM * g.depthM }, building: b, fitsBuilding: inside, fitsTurned: turned };
}

/** The smallest single change that makes the room hold its products inside the building, or null when none does. */
function smallestChange(room, products) {
  const tries = [];
  const attempt = (key, to, words) => {
    const { room: r } = normalizeRoom({ ...formOf(room), [key]: to });
    if (!r) return;
    const g = geometryOf(r), f = fitOf(r, g, r.aisles * 2 * r.bays * r.levels * r.productsPerShelf, products);
    if (f.holds && f.fitsBuilding !== false) tries.push({ key, from: formOf(room)[key], to, words, places: f.places, spare: f.spare, floor: f.floor });
  };
  const g0 = geometryOf(room), f0 = fitOf(room, g0, room.aisles * 2 * room.bays * room.levels * room.productsPerShelf, products);
  if (!f0.holds) {
    for (let k = 1; room.aisles + k <= LIMITS.aisles[1]; k++) attempt("aisles", room.aisles + k, `${k} aisle${k === 1 ? "" : "s"} more`);
    for (let k = 1; room.levels + k <= LIMITS.levels[1]; k++) attempt("levels", room.levels + k, `${k} ${k === 1 ? "shelf" : "shelves"} more in each bay`);
    for (let k = 1; room.bays + k <= LIMITS.bays[1]; k++) attempt("aisleLengthM", +((room.bays + k) * PILOT.bayLen).toFixed(1), `aisles ${(k * PILOT.bayLen).toFixed(1)} m longer`);
    // Least floor first (a shelf more needs none), then the fewest steps of that kind.
    tries.sort((a, b) => a.floor.areaM2 - b.floor.areaM2 || a.places - b.places);
  } else if (f0.fitsBuilding === false) {
    for (let k = 1; room.aisles - k >= LIMITS.aisles[0]; k++) attempt("aisles", room.aisles - k, `${k} aisle${k === 1 ? "" : "s"} fewer`);
    for (let k = 1; room.bays - k >= LIMITS.bays[0]; k++) attempt("aisleLengthM", +((room.bays - k) * PILOT.bayLen).toFixed(1), `aisles ${(k * PILOT.bayLen).toFixed(1)} m shorter`);
    for (let w = Math.round(room.aisleWidthM * 10) - 1; w >= LIMITS.aisleWidthM[0] * 10; w--) attempt("aisleWidthM", w / 10, `aisles ${(w / 10).toFixed(1)} m wide`);
    // The most places kept first, then the least floor.
    tries.sort((a, b) => b.places - a.places || a.floor.areaM2 - b.floor.areaM2);
  } else return null;
  // One try per kind of change: the smallest step of it that works.
  const seen = new Set(), options = tries.filter((t) => (seen.has(t.key) ? false : seen.add(t.key)));
  return { best: options[0] ?? null, options };
}

function formOf(room) {
  return { aisles: room.aisles, aisleLengthM: room.aisleLengthM, aisleWidthM: room.aisleWidthM, levels: room.levels, productsPerShelf: room.productsPerShelf, packingAt: room.packingAt, packing: room.packing,
    ...(room.building && { buildingWidthM: room.building.widthM, buildingDepthM: room.building.depthM }), ...(room.productsKept !== null && { productsKept: room.productsKept }) };
}

// ---------- the count ----------

/**
 * One room and one day. Returns { ok, problems, room, fit, change, walking, occupancy, carriers, assumed }; walking is null when the
 * room cannot hold the products or a place is missing (problems say why). `carry`: internal, { slotOf, limit }: another
 * room's places carried over (each product keeps its number along the walk), with only the first `limit` places in use.
 */
function countRoom(input, day, places = { rule: "sellers" }, carry = null) {
  const { room, problems } = normalizeRoom(input);
  if (!room) return { ok: false, problems };
  const g = geometryOf(room), pl = placesOf(room, g);
  const listed = places.rule === "given" && places.list ? Object.keys(places.list).length : 0;
  const products = Math.max(day.products.length, listed, room.productsKept ?? 0);
  const fit = fitOf(room, g, pl.slots, products);
  const change = fit.holds && fit.fitsBuilding !== false ? null : smallestChange(room, products);
  const out = { ok: false, problems: [], room, geometry: g, fit, change, walking: null, carriers: null, slotOf: null, assumed: assumedOf(room, day, places) };
  if (!fit.holds) { out.problems.push(`the room holds ${fit.places} products and the file has ${products}: ${-fit.spare} places are missing`); return out; }
  const placed = placeProducts(room, pl, day, places, carry);
  if (placed.problems.length) { out.problems.push(...placed.problems); return out; }
  const { slotOf } = placed, per = room.productsPerShelf, locs = new Map();
  for (const [p, s] of slotOf) locs.set(p, pl.locs[Math.floor(s / per)]);
  const locOf = (p) => locs.get(p);
  // The pieces of an order larger than a tote: its units in walk order (nearest packing first).
  const unitsOf = day.orders.map((o) => {
    if (o.units <= day.toteUnits) return null;
    // By distance from packing (to the micrometre, so a room and its mirror image cut alike), then by name; a line's units stay together.
    const ls = o.lines.map((l) => ({ sku: l.sku, qty: l.qty, near: Math.round(locOf(l.sku).cost * 1e6) }));
    ls.sort((a, b) => a.near - b.near || byKey(a.sku, b.sku));
    const u = [];
    for (const l of ls) for (let q = 0; q < l.qty; q++) u.push(l.sku);
    return u;
  });
  let metres = 0;
  const visits = new Map(); // product -> trips that visit it
  // Per aisle: visits, units, and the least walking inside it, between the rack ends, that the trip's places there need
  // whichever way it goes: walked through, or in and back out from the front or from the back. A visit is a row, as the
  // engine makes one stop of each row (batchStops); the piece of a large order cut into totes is a row of its own. Rows never
  // merge, so the time at places never falls when orders are added, wherever in the day.
  const inAisle = Array.from({ length: room.aisles }, () => ({ visits: 0, units: 0, walkM: 0, trips: 0, products: new Map() }));
  const len = g.rackX1 - g.rackX0;
  // One set of maps for all trips (cleared at each), so a day of thousands of trips makes little garbage.
  const stops = new Map(), seen = new Set(), piece = new Map();
  const visit = (p, l) => {
    if (seen.has(p)) return;
    seen.add(p); visits.set(p, (visits.get(p) ?? 0) + 1);
    const s = stops.get(l.aisle);
    if (!s) stops.set(l.aisle, [l.x, l.x]); else { if (l.x < s[0]) s[0] = l.x; if (l.x > s[1]) s[1] = l.x; }
  };
  const row = (p, q) => { const l = locOf(p), A = inAisle[l.aisle]; A.visits++; A.units += q; A.products.set(p, (A.products.get(p) ?? 0) + 1); visit(p, l); };
  for (const trip of day.trips) {
    stops.clear(); seen.clear();
    for (const [k, at, n] of trip) {
      const o = day.orders[k];
      if (unitsOf[k]) {
        piece.clear();
        for (let i = at; i < at + n; i++) piece.set(unitsOf[k][i], (piece.get(unitsOf[k][i]) ?? 0) + 1);
        for (const [p, q] of piece) row(p, q);
      } else for (const l of o.lines) row(l.sku, l.qty);
    }
    for (const [a, [minX, maxX]] of stops) { inAisle[a].walkM += Math.min(len, 2 * (g.rackX1 - minX), 2 * (maxX - g.rackX0)); inAisle[a].trips++; }
    metres += tripLength(stops, g) + g.legsM;
  }
  const trips = day.trips.length, seconds = metres / WALK_SPEED;
  out.ok = true;
  out.slotOf = slotOf;
  out.walking = { trips, orders: day.orders.length, units: day.units, metres, perOrderM: metres / day.orders.length, perTripM: metres / trips, seconds, minutes: seconds / 60, speed: WALK_SPEED, packingLegsM: trips * g.legsM };
  out.occupancy = occupancyOf(inAisle, out.walking, day, pl, slotOf, per);
  out.carriers = [...visits.entries()].filter(([, n]) => n > CARRIES * trips).sort((a, b) => b[1] - a[1] || byKey(a[0], b[0]))
    .map(([product, n]) => ({ product, trips: n, share: n / trips, place: locOf(product).id }));
  return out;
}

/**
 * How long somebody is in each aisle over the day: its visits x visitSec, its further units x unitSec, and the least walking
 * inside it (between the rack ends) that each trip's places there need, at WALK_SPEED. Not counted: the cross aisles, a walk
 * to the back along the aisle level with packing, and what the engine adds (slower shelves, interruptions, waiting). So when
 * only one person fits in an aisle, the busiest aisle alone needs at least `minutes`, whatever the number of people and
 * whichever way they walk: a lower limit for the finish, given these trips and at visitSec a visit (the engine's people
 * are 0.80 to 1.20 times as fast, 1 on average, a new one 0.68; a fast one takes 12.6 s). It never falls when orders are
 * added later in the day; an order put in earlier can push two rows into one tote and lower an aisle's walking, never its
 * time at places (lab/test/room_count_cases.js has both). workedMinutes: the people-minutes of the day
 * (all walking at WALK_SPEED plus all time at places); share = busiest / worked, so with more than 1 / share people the
 * busiest aisle, not the crew, sets that limit.
 */
function occupancyOf(inAisle, walking, day, pl, slotOf, per) {
  const atPlaces = (A) => A.visits * day.visitSec + (A.units - A.visits) * day.unitSec;
  const perAisle = inAisle.map((A, i) => ({ aisle: i + 1, visits: A.visits, units: A.units, trips: A.trips, walkM: A.walkM, atPlacesMin: atPlaces(A) / 60, walkMin: A.walkM / WALK_SPEED / 60, minutes: (atPlaces(A) + A.walkM / WALK_SPEED) / 60 }));
  const worked = (walking.seconds + inAisle.reduce((s, A) => s + atPlaces(A), 0)) / 60;
  let b = 0;
  perAisle.forEach((x, i) => { if (x.minutes > perAisle[b].minutes + EPS) b = i; });
  const top = inAisle[b];
  const products = [...top.products].sort((x, y) => y[1] - x[1] || byKey(x[0], y[0])).slice(0, 5)
    .map(([product, n]) => ({ product, visits: n, shareOfVisits: n / top.visits, place: pl.locs[Math.floor(slotOf.get(product) / per)].id }));
  // The aisle the most trips go into (the first of equals), and their share of the day's trips: more than half, and people
  // would queue for it where they cannot pass (two-rooms.md, "the packing table at an end").
  let t = 0;
  perAisle.forEach((x, i) => { if (x.trips > perAisle[t].trips) t = i; });
  return { visitSec: day.visitSec, unitSec: day.unitSec, workedMinutes: worked, perAisle, busiest: { ...perAisle[b], share: worked > 0 ? perAisle[b].minutes / worked : 0, products },
    mostTrips: { aisle: t + 1, trips: perAisle[t].trips, share: walking.trips > 0 ? perAisle[t].trips / walking.trips : 0 } };
}

function assumedOf(room, day, places) {
  return [
    `One block of ${room.aisles} aisles, ${room.aisleLengthM.toFixed(1)} m long and ${room.aisleWidthM} m wide, shelves ${PILOT.faceDepth} m deep, a ${PILOT.backCross} m cross aisle at the back and a ${PILOT.frontCross} m one at the front, packing ${PILOT.packDepth} m deep beyond it.`,
    `People carry a tote of ${day.toteUnits} shoe boxes and walk at ${WALK_SPEED} m/s; orders go into totes in time order, and an order of more than ${day.toteUnits} is split along the walk.`,
    "Each trip starts and ends at packing; the way through the aisles is the shortest of the engine's: across the block one way or the other, every aisle in and out or walked through.",
    places.rule === "sellers" ? "Best sellers by the other days of the file stand nearest packing, the shelves at waist height first."
      : places.rule === "fronts" ? "Best sellers by the other days of the file stand at the front of every aisle, the aisles nearest packing first, the shelves at waist height first."
      : places.rule === "scattered" ? `Products stand scattered (seed ${places.seed ?? 1}).` : "Products stand where the location list puts them.",
    `Each trip also walks ${packingLegsOf(room).toFixed(2)} m at packing, from the waiting place to the table and back. Not counted: picking time, waiting for others.`,
    "The floor is the block and its packing strip; the pilot's hall is wider when its eight packing tables and waiting places reach past the block (about 22 m), and that is not counted here.",
  ];
}

/**
 * Two rooms on one day: both counts, the differences (changed minus now), and for a list or a scattered map where each
 * product goes in the changed room (each keeps its number along the walk; `moves`). Under best sellers both rooms are
 * filled by the same ranking. So the two rooms differ only in their shape, never in a new draw of the map.
 *
 * parts: the difference in two parts that add up to it. A middle room has the aisles, width and shelves of one room and as
 * many places as the other: the larger room's aisles shortened to the fewest whole bays that still hold the smaller room's
 * number of places, the few places over that left empty in its back bay row (bay 1, the farthest from packing first). When
 * the changed room is the smaller, the middle room is the room now shortened, "places" = middle - now and "shape" =
 * changed - middle; else it is the changed room shortened, "shape" = middle - now and "places" = changed - middle. Where a
 * room with whole bays and exactly that number of places exists, the middle room is that room (nothing left empty) and
 * parts.exact is true. Otherwise part of a bay row stands empty, and the split is not to be trusted: on UCI, from 8 aisles of
 * 9.6 m to 6 of 12 m, it gave the shape +2.6 % while an exact pair of the same change (8 x 7.2 m against 6 x 9.6 m) walks
 * 0.9 % less (scripts/room_changes.js d and d2).
 * Products in the middle room are carried over from the room now as into the changed room (a list or a scattered map), or
 * ranked as in both (best sellers).
 * opts: { parts: true | "exact" (only when the room in between is a real one) | false, closeUp: true | false }, to leave out
 * what will not be shown (both counted by default); moves: false leaves out the list of products that move.
 * closeUp: the room now with its products closed up towards packing in their order along the walk, the spare places all at
 * the far end: what leaving the farthest places empty gives without moving a shelf (null when the room has no spare place).
 */
// keep (default true): when only the table moves (packing), the products stay on their shelves, carried by place id; false:
// placed again by the rule for the moved table (what the caller asks when the change also names where products stand).
/**
 * The room now and the changed room, the products carried into the changed one as "What if" carries them: a moved table
 * (keep) leaves them on their shelves; a list and a map in no order keep their order along the walk; best sellers fill both
 * rooms by the same ranking, which is the same thing. target, when the change places them by another rule: "closed-up" (the
 * products of the room now on the nearest places, closeUpOf; best sellers stand so already) or that rule's places. One
 * function for compareRooms, rooms.js compare and people in a changed room (roomFill.js, question.js), so all three put a
 * product on the same shelf. -> { a, b (countRoom's answers, with slotOf), carried (a list or a map in no order), kept (the
 * table moved, the shelves kept) }
 */
function carryInto(now, changed, day, places = { rule: "sellers" }, { keep = true, target = null } = {}) {
  const a = countRoom(now, day, places), carried = places.rule === "given" || places.rule === "scattered";
  if (target === "closed-up") return { a, b: carried ? countRoom(changed, day, places, closeUpOf(a)) : countRoom(changed, day, places), carried, kept: false };
  if (target) return { a, b: countRoom(changed, day, target), carried, kept: false };
  const tableMoved = (now.packing ?? "middle") !== (changed.packing ?? "middle");
  if (tableMoved && keep && a.ok) {
    const pl = placesOf(a.room, a.geometry), per = a.room.productsPerShelf, list = {};
    for (const [p, s] of a.slotOf) list[p] = pl.locs[Math.floor(s / per)].id;
    return { a, b: countRoom(changed, day, { rule: "given", list }), carried, kept: true };
  }
  return { a, b: carried && a.ok ? countRoom(changed, day, places, { slotOf: a.slotOf, limit: undefined }) : countRoom(changed, day, places), carried, kept: false };
}

function compareRooms(now, changed, day, places = { rule: "sellers" }, { parts: wantParts = true, closeUp: wantCloseUp = true, moves: wantMoves = true, keep = true } = {}) {
  const { a, b, carried, kept } = carryInto(now, changed, day, places, { keep });
  if (kept) {
    const strip = (r) => { const { slotOf, ...rest } = r; return rest; };
    const walk = (x, y) => ({ metres: y.walking.metres - x.walking.metres, perOrderM: y.walking.perOrderM - x.walking.perOrderM, perTripM: y.walking.perTripM - x.walking.perTripM, minutes: y.walking.minutes - x.walking.minutes });
    const diff = b.ok ? { places: b.fit.places - a.fit.places, spare: b.fit.spare - a.fit.spare, widthM: 0, depthM: 0, ...walk(a, b) } : null;
    return { now: strip(a), changed: strip(b), diff, parts: null, closeUp: null, moves: wantMoves && b.ok ? [] : null };
  }
  // A list and a scattered map were carried over (products keep their order along the walk), best sellers ranked the same (carryInto).
  const walk = (x, y) => ({ metres: y.walking.metres - x.walking.metres, perOrderM: y.walking.perOrderM - x.walking.perOrderM, perTripM: y.walking.perTripM - x.walking.perTripM, minutes: y.walking.minutes - x.walking.minutes });
  const diff = a.ok && b.ok ? {
    places: b.fit.places - a.fit.places, spare: b.fit.spare - a.fit.spare, widthM: b.fit.floor.widthM - a.fit.floor.widthM, depthM: b.fit.floor.depthM - a.fit.floor.depthM, ...walk(a, b),
  } : null;
  let parts = null, closeUp = null;
  if (a.ok && b.ok) {
    const smaller = b.fit.places < a.fit.places, big = smaller ? a : b, target = Math.min(a.fit.places, b.fit.places);
    const perBay = big.room.aisles * 2 * big.room.levels * big.room.productsPerShelf;
    const bays = Math.max(LIMITS.bays[0], Math.min(big.room.bays, Math.ceil(target / perBay)));
    const emptyBack = bays * perBay - target;
    // Equal numbers of places: the middle room is the larger room itself (so the places part is exactly 0).
    const same = target === big.fit.places;
    const shape = same ? big.room : { ...formOf(big.room), aisleLengthM: bays === big.room.bays ? big.room.aisleLengthM : +(bays * PILOT.bayLen).toFixed(1) };
    // opts.parts "exact": the room in between only when it is a real one (what the page shows); false: none.
    const m = !wantParts || (wantParts === "exact" && emptyBack !== 0) ? null : same ? big : countRoom(shape, day, places, { slotOf: carried ? a.slotOf : null, emptyBack });
    if (m && m.ok) {
      const placesPart = smaller ? walk(a, m) : walk(m, b), shapePart = smaller ? walk(m, b) : walk(a, m);
      // exact: the middle room is a real room of whole bays with exactly that number of places. When part of a bay row is left
      // empty instead, the split was not close to an exact pair (docs/design/two-rooms.md), and the page does not show it.
      parts = { exact: emptyBack === 0, middle: { shapeOf: smaller ? "now" : "changed", aisles: big.room.aisles, bays, placesInUse: target, emptyBack, metres: m.walking.metres }, places: placesPart, shape: shapePart };
    }
    if (!wantCloseUp) closeUp = null;
    else if (a.fit.spare > 0 && carried) {
      const c = countRoom(now, day, places, closeUpOf(a));
      if (c.ok) closeUp = { walking: c.walking, diff: walk(a, c), placesInUse: a.fit.products };
    } else if (a.fit.spare > 0) closeUp = { walking: a.walking, diff: walk(a, a), placesInUse: a.fit.products }; // best sellers stand closed up already (both readings)
  }
  let moves = null;
  if (wantMoves && places.rule !== "sellers" && places.rule !== "fronts" && a.ok && b.ok) {
    const per = (r) => r.room.productsPerShelf, locs = (r) => placesOf(r.room, r.geometry).locs;
    const la = locs(a), lb = locs(b);
    moves = [...a.slotOf.keys()].sort(byKey).map((p) => ({ product: p, from: la[Math.floor(a.slotOf.get(p) / per(a))].id, to: lb[Math.floor(b.slotOf.get(p) / per(b))].id }));
  }
  const strip = (r) => { const { slotOf, ...rest } = r; return rest; };
  return { now: strip(a), changed: strip(b), diff, parts, closeUp, moves };
}

// Where the packing table stands on the front wall, as the page draws the room (packing at the bottom, aisle 1 on the left):
// in the middle (level with the middle aisle), or at the left or right end (level with aisle 1 or the last); floorPlan.js
// "front-middle", "front-left", "front-right".
const PACKING_SIDES = Object.freeze(["middle", "left", "right"]);
const ORDERS_A_TRIP = TROLLEY_TOTES; // orders one trip takes at most, each in its own box (the engine's number)
module.exports = { PILOT, PACKING_LEGS_M, packingLegsOf, LIMITS, ORDERS_A_TRIP, PACKING_SIDES, WALK_SPEED, TOTE_UNITS, CARRIES, VISIT_SEC, UNIT_SEC, chooseDays, normalizeRoom, geometryOf, placesOf, dayInputs, prepareDay, rankProducts, countRoom, carryInto, compareRooms, closeUpOf, tripLength, smallestChange };
