"use strict";
// The visitor's pace, order lines an hour, to the engine's seconds a pick (settings.pickSec), and back, by arithmetic from
// the count (docs/design/pace.md section 2). Pure: a counted day in, numbers out; no engine run.
//
//   const parts = paceParts(day, counted, params);      // day: roomCount.prepareDay, counted: roomCount.countRoom of it
//   pickSecFor(parts, 72)   -> seconds a pick that make one person pick 72 lines an hour of picking (or null: see bounds)
//   perHourFor(parts, 15.1) -> lines an hour at that pick
//   paceBounds(parts)       -> { lo, hi }: the lines an hour this room and carrier allow at PICK_SEC.lo and .hi
//
// An hour of picking, as the form asks it: from the start of the first trip to the end of the last, breaks not counted.
// A line costs more than its pick: the walk of its trip (roomCount, the packing legs in it), the setup at the start of
// every trip and the unloading at its end, the interruptions, a wrong scan now and then, the further units of a visit.
// Each is the engine's own mean (src/core/sim: dispatch.js setup, picking.js unloading, parameters.js the draws).
const { buildDefaultParams, pickMeanSec } = require("../../src/core/sim/parameters");
const { VISIT_UNIT_SEC } = require("../../src/core/sim/visitUnit");
const { _internals: { clippedLognormalMoments } } = require("../../src/core/sim/planning/predictors");
const { placesOf, tripLength, WALK_SPEED } = require("./roomCount");

// The seconds a pick may take: below about 3 s nobody finds, takes and scans a box; above 60 s it is not shelf picking.
// The seconds a pick the arithmetic takes: 3 to 120 (the engine's pickSec takes up to 120, scenario.js); above `slow` it is
// counted and said to be slow for picking from shelves (a small shop picking by hand, or hours that hold other work).
const PICK_SEC = Object.freeze({ lo: 3, hi: 120, slow: 60 });
const triMean = (a, b, c) => (a + b + c) / 3;

/**
 * Touch at a shelf of the block (1 = the floor shelf), as the engine's draw takes it: a stop's hand height is 0.65 m on the
 * shelves of level 1 and 1.75 m above (picking.js makeStop; blockLayout.js: level 1 is shelves 1 and 2), so the low touch
 * there and the high one above; parameters.js samplePickComponents. No pick in the block is at waist height.
 */
function touchAt(shelf, params) {
  const t = shelf <= 2 ? params.touchTimeLow : params.touchTimeHigh;
  return triMean(t * 0.82, t, t * 1.22);
}

/**
 * The seconds of one counted day that do not move with the pick, and the weight of the pick. day: prepareDay(inputs, d,
 * { toteUnits }); counted: countRoom(room, day, places) with walking. params: the engine's (buildDefaultParams with the
 * run's settings). -> { lines, picks, trips, perLine: seconds a line besides its pick, shelf: picks of a line, each weighed
 * by its shelf (1 = one pick a line, at waist height) }
 */
function paceParts(day, counted, params = buildDefaultParams()) {
  if (!counted || !counted.walking) throw Error("paceParts needs a counted room with walking");
  const unitSec = params.unitSec ?? VISIT_UNIT_SEC, on = params.enabled !== false;
  let picks = 0, setup = 0, unload = 0, touch = 0, metres = 0;
  const setupMean = triMean(60, params.waveSetupTime || 80, 150), waist = triMean(params.touchTimeMid * 0.82, params.touchTimeMid, params.touchTimeMid * 1.22);
  const pickWaist = pickMeanSec(params), { shelfOf, locOf } = placeIndex(counted);
  const stops = new Map(), seen = new Set();
  for (const trip of day.trips) {
    // The engine's trip: a stop for every unit (dispatch.js), the units of an order larger than the tote cut in file order
    // (routing.js batchStops), not along the walk as the count cuts them (on long orders that walks up to a fifth more:
    // two-rooms.md, "large orders"). A pick is drawn once a visit: the first unit of a product for an order on this trip;
    // its further units cost unitSec each (lineRule "visit", picking.js furtherUnit).
    let units = 0;
    const orders = new Set();
    stops.clear(); seen.clear();
    for (const [k, at, n] of trip) {
      orders.add(k); units += n;
      let u = 0;
      for (const l of day.orders[k].lines) {
        const from = u, to = u + l.qty; u = to;
        if (to <= at || from >= at + n) continue;
        const key = k + "\0" + l.sku;
        if (seen.has(key)) continue;
        seen.add(key); picks++;
        touch += touchAt(shelfOf.get(l.sku) ?? 1, params) - waist;
        const loc = locOf.get(l.sku), v = stops.get(loc.aisle);
        if (!v) stops.set(loc.aisle, [loc.x, loc.x]); else { if (loc.x < v[0]) v[0] = loc.x; if (loc.x > v[1]) v[1] = loc.x; }
      }
    }
    metres += tripLength(stops, counted.geometry) + counted.geometry.legsM; // the legs at packing of this room's folded floor (roomCount packingLegsOf)
    setup += setupMean * Math.min(1, Math.max(0.4, units / 18)); // dispatch.js: the setup draw scaled by the trip's stops
    unload += Math.max(6, Math.max(1, orders.size) * (params.unloadPerTote || 6.5)); // picking.js: a tote's unloading
  }
  // The lines of the hour are the file's rows: a row cut over two trips, or two rows of one product, are one line each.
  const lines = day.rows, further = Math.max(0, day.units - picks) * unitSec;
  const i = on && params.interruptionProb > 0 ? params.interruptionProb * clippedLognormalMoments(params.interruptionMedian || 44, params.interruptionSigma || 0.76, 15, params.interruptionMax || 260).m1 : 0;
  const wrong = on ? (params.wrongScanProb || 0) * 2.4 : 0; // InformationLayer.js: a wrong scan costs 2.4 s
  const walk = metres / WALK_SPEED;
  // The picks of a line at the products' own shelves, in picks at waist height (low and high shelves are slower).
  const shelf = (picks + touch / pickWaist) / lines;
  return { lines, picks, trips: day.trips.length, perLine: (walk + setup + unload + further + picks * (i + wrong)) / lines, shelf,
    metres, seconds: { walk, setup, unload, further, interruptions: i * picks, wrongScans: wrong * picks } };
}

/** Where each product stands in a counted room: its place, and its shelf (the place id ends in it: "03-S-07-2"). */
function placeIndex(counted) {
  const shelfOf = new Map(), locOf = new Map(), per = counted.room.productsPerShelf, locs = placesOf(counted.room, counted.geometry).locs;
  for (const [p, s] of counted.slotOf) { const l = locs[Math.floor(s / per)]; locOf.set(p, l); shelfOf.set(p, Number(l.id.split("-")[3])); }
  return { shelfOf, locOf };
}

const perHourFor = (parts, pickSec) => 3600 / (parts.perLine + pickSec * parts.shelf);
function pickSecFor(parts, perHour) {
  const s = (3600 / perHour - parts.perLine) / parts.shelf;
  return s >= PICK_SEC.lo - 1e-9 && s <= PICK_SEC.hi + 1e-9 ? s : null; // the bounds themselves are allowed
}
const paceBounds = (parts) => ({ lo: perHourFor(parts, PICK_SEC.hi), hi: perHourFor(parts, PICK_SEC.lo) });
/**
 * The pace of one counted day with what people carry: the engine's own lines an hour (its mean pick), and the least and the
 * most the room allows; parts for pickSecFor. carry: pieces on a round (tripUnits); unitSec: seconds a further piece, when
 * the file gives one. Used by people (question.js), and by the page's form for its "about N here".
 */
function paceHere(day, counted, carry, unitSec) {
  const params = { ...buildDefaultParams(), tripUnits: carry, lineRule: "visit", ...(unitSec !== undefined && { unitSec }) };
  const parts = paceParts(day, counted, params), b = paceBounds(parts);
  return { parts, own: perHourFor(parts, pickMeanSec(params)), lo: b.lo, hi: b.hi };
}

module.exports = { paceParts, paceHere, perHourFor, pickSecFor, paceBounds, PICK_SEC, _internals: { touchAt } };
