"use strict";
// The pace's arithmetic (lab/lib/pace.js, docs/design/pace.md section 2) without the engine: its parts, both ways and its
// bounds. lab/test/room_pace.js checks it against the engine (by hand, 18 runs). Usage: node lab/test/test_pace.js
const fs = require("node:fs");
const path = require("node:path");
const { fillRoom, productsWarehouse } = require("../lib/roomFill");
const { open } = require("../lib/question");
const pace = require("../lib/pace");
const { buildDefaultParams, pickMeanSec } = require("../../src/core/sim/parameters");

const root = path.resolve(__dirname, "../..");
let failed = 0;
const check = (ok, what) => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}`); };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(b));

function partsOf(file, room, carry) {
  const text = fs.readFileSync(path.join(root, "lab/samples", file), "utf8");
  const q = open({ text, encoding: null }, {}, productsWarehouse(text)), day = q.forDay(q.asks[0]);
  const fill = fillRoom(room, text, { day: day.day ? day.day.used : null, places: { rule: "scattered", seed: 1 }, start: q.start, cutoff: q.cutoff, toteUnits: carry });
  return { fill, parts: pace.paceParts(fill.day, fill.count, { ...buildDefaultParams(), ...q.base(path.basename(file), day, { packers: 2 }).rules, tripUnits: carry }) };
}
const ROOM = { aisles: 6, aisleLengthM: 7.2, aisleWidthM: 1.5, levels: 4, productsPerShelf: 6 };
const P = buildDefaultParams();

// 1. Both ways: the seconds a pick for a pace give that pace back, at the bounds and the engine's own mean.
const { fill, parts } = partsOf("people/morning_peak.csv", ROOM, 4);
for (const s of [pace.PICK_SEC.lo, pickMeanSec(P), 30, pace.PICK_SEC.hi]) check(near(pace.pickSecFor(parts, pace.perHourFor(parts, s)), s, 1e-9), `${s.toFixed(2)} s a pick -> ${pace.perHourFor(parts, s).toFixed(1)} lines an hour -> back`);
const b = pace.paceBounds(parts);
check(b.lo < b.hi && pace.pickSecFor(parts, b.hi * 1.001) === null && pace.pickSecFor(parts, b.lo * 0.999) === null && pace.pickSecFor(parts, (b.lo + b.hi) / 2) !== null,
  `outside ${b.lo.toFixed(1)} to ${b.hi.toFixed(1)} lines an hour is refused, inside is not`);
check(pace.perHourFor(parts, 5) > pace.perHourFor(parts, 20), "a quicker pick, more lines an hour");

// 2. The parts. No order larger than the tote: the engine's cut is the count's, so the walk is the count's to the micrometre.
const small = partsOf("people/single_lines.csv", ROOM, 4);
check(small.fill.day.orders.every((o) => o.units <= 4) && near(small.parts.seconds.walk, small.fill.count.walking.seconds, 1e-9), `single_lines, tote 4 (no order larger): walk ${small.parts.seconds.walk.toFixed(1)} s = the count's ${small.fill.count.walking.seconds.toFixed(1)} s`);
const long = partsOf("people/long_orders.csv", ROOM, 4);
check(long.parts.seconds.walk > long.fill.count.walking.seconds, `long_orders, tote 4: cut in file order as the engine does, the walk is longer than the count's along the walk (${long.parts.seconds.walk.toFixed(0)} > ${long.fill.count.walking.seconds.toFixed(0)} s)`);
check(parts.lines === fill.day.rows && parts.picks <= parts.lines && parts.trips === fill.day.trips.length, `lines ${parts.lines} = the file's rows; picks ${parts.picks}; trips ${parts.trips} = the count's`);
const cart = partsOf("people/morning_peak.csv", ROOM, 24).parts;
check(cart.trips < parts.trips && cart.perLine < parts.perLine, `a cart of 24: fewer trips (${cart.trips} < ${parts.trips}), less a line besides the pick (${cart.perLine.toFixed(1)} < ${parts.perLine.toFixed(1)} s)`);

// 3. The shelf: the engine draws the low touch on shelves 1 and 2, the high one above (picking.js makeStop); none at waist.
const low = pace._internals.touchAt(1, P), high = pace._internals.touchAt(3, P);
check(near(low, pace._internals.touchAt(2, P)) && near(high, pace._internals.touchAt(6, P)) && near(low, P.touchTimeLow * 3.04 / 3) && near(high, P.touchTimeHigh * 3.04 / 3), `touch ${low.toFixed(3)} s on shelves 1-2, ${high.toFixed(3)} s on 3-6`);
const one = partsOf("people/morning_peak.csv", { ...ROOM, levels: 1 }, 4).parts;
check(near(one.shelf, (one.picks / one.lines) * (1 + (low - P.touchTimeMid * 3.04 / 3) / pickMeanSec(P)), 1e-9), `one shelf: every pick at the low touch, weight ${one.shelf.toFixed(4)}`);

console.log(failed ? `test_pace: ${failed} failed` : "test_pace: all passed");
process.exit(failed ? 1 : 0);
