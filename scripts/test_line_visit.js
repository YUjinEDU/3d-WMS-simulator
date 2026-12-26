// lineRule "visit" against a hand-made wave whose answer is known (subsystems/picking.js furtherUnit, dispatch.js limitVisits).
// O1 3 of a; O2 2 of b and 1 of a; O3 5 of c: 11 units, 4 visits (O1 a, O2 b, O2 a, O3 c), 7 further units.
// One picker, realism off (no interruption, no wrong scan), stock "enough" (all on the face, no reach truck).
// Checks: units picked and packed, visits, the time of every pick to 1e-9 s (the first unit of a visit draws the same
// time as in original, event-keyed streams; a further unit is unitSec / speed), the ledger closed, and the trip limits.
// Usage: node scripts/test_line_visit.js   (about 5 s, one process)
const assert = require("node:assert/strict");
const { WarehouseSim, FIXED_DT, buildHeadlessLayout, unitLedger } = require("../src/core/sim");
const { VISIT_UNIT_SEC } = require("../src/core/sim/subsystems/picking");
const data = require("../data/footwear.json");
const { demand, skus } = require("../data/waves.json");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }

const layout = buildHeadlessLayout(data, "RANDOM", cad);
// sku indices 0, 1, 2 of the dataset's list: a, b, c
const WAVE = ["W1", "", [0, 0, 0, 1, 1, 0, 2, 2, 2, 2, 2], [["O1", 3], ["O2", 3], ["O3", 5]]];

function run(rules) {
  const sim = new WarehouseSim({ ...layout, refs: data.refs, demand, waves: [WAVE], skus, pickerCount: 1, packStationCount: 2, forkliftCount: 0,
    realism: { enabled: false, seed: 7, stockRule: "enough", ...rules } });
  const picks = [];
  let last = null;
  for (let t = 0; t < 2 * 3600 / FIXED_DT; t++) {
    sim.step(FIXED_DT);
    const p = sim.pickers[0];
    if (p.phase === "transfer" && p.pickComponents !== last) {
      last = p.pickComponents;
      picks.push({ key: p.orderedStops[p.stopCursor].taskKey, total: last.total, further: sim.furtherUnit(p, p.stopCursor), factor: p.pickFactor, trip: sim.completedTrips });
    }
    if (sim.wms.metrics.ordersPacked === 3) break;
  }
  const packed = sim.packStations.reduce((n, s) => n + s.unitsPacked, 0), ledger = unitLedger(sim, { scanCells: true });
  return { picks, picked: sim.trueInventory.kpi.picked, packed, orders: sim.wms.metrics.ordersPacked, trips: new Set(picks.map((x) => x.trip)).size, closure: ledger.closure, sinks: ledger.sinks };
}

const one = run({}), visit = run({ lineRule: "visit", unitSec: 2 });
for (const [name, r] of [["original", one], ["visit", visit]]) {
  assert.deepEqual([r.picked, r.packed, r.orders, r.closure, r.picks.length], [11, 11, 3, 0, 11], name);
}
assert.equal(one.picks.filter((x) => x.further).length, 0, "original has no further unit");
assert.equal(visit.picks.filter((x) => !x.further).length, 4, "visits");
const first = new Map(one.picks.map((x) => [x.key, x.total])), f = visit.picks[0].factor;
for (const x of visit.picks) assert.ok(Math.abs(x.total - (x.further ? 2 / f : first.get(x.key))) < 1e-9, "pick time " + JSON.stringify(x));
const sum = (xs) => xs.reduce((n, x) => n + x.total, 0);
const want = visit.picks.filter((x) => !x.further).reduce((n, x) => n + first.get(x.key), 0) + 7 * 2 / f;
assert.ok(Math.abs(sum(visit.picks) - want) < 1e-6);
console.log(`handling, one picker (speed ${f.toFixed(3)}): original ${sum(one.picks).toFixed(1)} s for 11 picks; visit ${sum(visit.picks).toFixed(1)} s for 4 visits + 7 units of ${(2 / f).toFixed(2)} s`);

// unitSec is read: 5 s a further unit.
const slow = run({ lineRule: "visit", unitSec: 5 });
for (const x of slow.picks) if (x.further) assert.ok(Math.abs(x.total - 5 / f) < 1e-9);

// Trip limits: at most 2 visits a trip gives 2 trips (4 visits), at most 4 units a trip at least 3 (11 units); all units still picked.
const byVisits = run({ lineRule: "visit", tripVisits: 2 }), byUnits = run({ lineRule: "visit", tripUnits: 4 }), whole = run({ lineRule: "visit" });
assert.equal(whole.trips, 1, "11 units fit one trolley");
for (const x of whole.picks) if (x.further) assert.ok(Math.abs(x.total - VISIT_UNIT_SEC / f) < 1e-9, "default unit time");
assert.equal(VISIT_UNIT_SEC, 0.9, "the measured default (docs/data/unit-time.md)");
assert.equal(byVisits.trips, 2, "tripVisits 2");
assert.ok(byUnits.trips >= 3, "tripUnits 4: " + byUnits.trips);
for (const r of [byVisits, byUnits, whole]) assert.deepEqual([r.picked, r.packed, r.closure], [11, 11, 0]);
console.log(`trips: whole ${whole.trips}, tripVisits 2 -> ${byVisits.trips}, tripUnits 4 -> ${byUnits.trips}`);
console.log("line visit: PASS");
