// lineRule "visit" against a hand-made wave whose answer is known (subsystems/picking.js furtherUnit, dispatch.js limitVisits).
// O1 3 of a; O2 2 of b and 1 of a; O3 5 of c: 11 units, 4 visits (O1 a, O2 b, O2 a, O3 c), 7 further units.
// One picker, realism off (no interruption, no wrong scan), stock "enough" (all on the face, no reach truck).
// Checks: units picked and packed, visits, the first unit's time to 1e-9 s (the same draw as in original, event-keyed
// streams), each visit's clock time to half a second (first unit + unitSec / speed per further unit), the ledger
// closed, the scan rule physical, and the trip limits.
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
  let last = null, open = null;
  for (let t = 0; t < 2 * 3600 / FIXED_DT; t++) {
    sim.step(FIXED_DT);
    const p = sim.pickers[0], now = sim.simTime;
    const inPick = p.phase === "transfer" ? p.pickComponents : null;
    if (open && inPick !== open.comps) { open.end = now; open = null; } // the clock time a pick ends (first tick after it)
    if (inPick && inPick !== last) {
      last = inPick;
      open = { key: p.orderedStops[p.stopCursor].taskKey, total: last.total, further: sim.furtherUnit(p, p.stopCursor), factor: p.pickFactor, trip: sim.completedTrips, start: now, end: null, comps: last };
      picks.push(open);
    }
    if (sim.wms.metrics.ordersPacked === 3) break;
  }
  const packed = sim.packStations.reduce((n, s) => n + s.unitsPacked, 0), ledger = unitLedger(sim, { scanCells: true });
  return { picks, picked: sim.trueInventory.kpi.picked, packed, orders: sim.wms.metrics.ordersPacked, trips: new Set(picks.map((x) => x.trip)).size, closure: ledger.closure };
}
// Visits of a run: [first unit, ...further units], in pick order.
const visitsOf = (picks) => picks.reduce((out, x) => { if (x.further) out.at(-1).push(x); else out.push([x]); return out; }, []);

const one = run({}), visit = run({ lineRule: "visit", unitSec: 2 });
for (const [name, r] of [["original", one], ["visit", visit]]) {
  assert.deepEqual([r.picked, r.packed, r.orders, r.closure, r.picks.length], [11, 11, 3, 0, 11], name);
}
assert.equal(one.picks.filter((x) => x.further).length, 0, "original has no further unit");
assert.equal(visit.picks.filter((x) => !x.further).length, 4, "visits");
const first = new Map(one.picks.map((x) => [x.key, x.total])), f = visit.picks[0].factor;
// The first unit of a visit draws the same pick time as in original (event-keyed streams).
for (const x of visit.picks) if (!x.further) assert.ok(Math.abs(x.total - first.get(x.key)) < 1e-9, "pick time " + JSON.stringify(x));
// On the clock, from the start of a visit to the end of its last unit: its first unit's time + unitSec / speed for each
// further unit, within a tick at either end (0.25 s each), however the ticks fall and the step to the same place takes.
// A further unit cannot take less than two ticks (its pick, then the step to the same place): 0.5 s, the floor of
// unitSec on the clock. Above it (the measured 0.9 s is 1.04 s at this speed) the ticks are taken back.
const FLOOR = 2 * FIXED_DT;
function clockCheck(run, unit, label) {
  const rows = visitsOf(run.picks).map((v) => ({ units: v.length, clock: v.at(-1).end - v[0].start, want: first.get(v[0].key) + (v.length - 1) * Math.max(FLOOR, unit / f) }));
  for (const r of rows) assert.ok(Math.abs(r.clock - r.want) <= 0.5 + 1e-9, `${label}: visit of ${r.units} on the clock ${r.clock} s, want ${r.want.toFixed(2)} s`);
  return rows;
}
const rows = clockCheck(visit, 2, "unitSec 2");
// The same in original: each unit is a full pick, and steps between picks at one place cost ticks of their own.
const oneClock = visitsOf(visit.picks).map((v) => { const ps = one.picks.filter((x) => v.some((y) => y.key === x.key)); return ps.at(-1).end - ps[0].start; });
console.log(`one picker (speed ${f.toFixed(3)}), clock per visit: visit ${rows.map((r) => r.clock.toFixed(2) + " s for " + r.units).join(", ")}; ` +
  `want ${rows.map((r) => r.want.toFixed(2)).join(", ")}; original ${oneClock.map((c) => c.toFixed(2)).join(", ")}`);

// unitSec is read: 5 s, and 0 (each further unit then costs the floor).
clockCheck(run({ lineRule: "visit", unitSec: 5 }), 5, "unitSec 5");
const zero = clockCheck(run({ lineRule: "visit", unitSec: 0 }), 0, "unitSec 0");
console.log(`unitSec 0: ${zero.map((r) => r.clock.toFixed(2) + " s for " + r.units).join(", ")}`);
// The scan rule physical: a further unit has its box checked in no time; every unit still in tote and pack.
const physical = run({ lineRule: "visit", scanRule: "physical" });
assert.deepEqual([physical.picked, physical.packed, physical.orders, physical.closure], [11, 11, 3, 0], "scanRule physical");
assert.equal(visitsOf(physical.picks).length, 4, "scanRule physical visits");

// Trip limits: at most 2 visits a trip gives 2 trips (4 visits), at most 4 units a trip at least 3 (11 units); all units still picked.
const byVisits = run({ lineRule: "visit", tripVisits: 2 }), byUnits = run({ lineRule: "visit", tripUnits: 4 }), whole = run({ lineRule: "visit" });
assert.equal(whole.trips, 1, "11 units fit one trolley");
clockCheck(whole, VISIT_UNIT_SEC, "default unit time");
assert.equal(VISIT_UNIT_SEC, 0.9, "the measured default (docs/data/unit-time.md)");
assert.equal(byVisits.trips, 2, "tripVisits 2");
assert.ok(byUnits.trips >= 3, "tripUnits 4: " + byUnits.trips);
for (const r of [byVisits, byUnits, whole]) assert.deepEqual([r.picked, r.packed, r.closure], [11, 11, 0]);
console.log(`trips: whole ${whole.trips}, tripVisits 2 -> ${byVisits.trips}, tripUnits 4 -> ${byUnits.trips}`);
// Fixed at reset(): a recording refuses a change of lineRule mid-run, and a visit run records its settings so a replay
// gets them back (initialOf leaves out settings the run does not have, such as unitSec when absent).
const { Recording } = require("../src/core/session/recording");
const rsim = new WarehouseSim({ ...layout, refs: data.refs, demand, waves: [WAVE], skus, pickerCount: 1, packStationCount: 2, forkliftCount: 0,
  realism: { enabled: false, seed: 7, stockRule: "enough", lineRule: "visit", tripVisits: 3 } });
const rec = new Recording(rsim, "RANDOM");
assert.deepEqual([rec.initial.settings.lineRule, rec.initial.settings.tripVisits, "unitSec" in rec.initial.settings], ["visit", 3, false]);
assert.throws(() => rec.issue(rsim, "settings", { lineRule: "original" }), /실행 중에 바꿀 수 없습니다/);
rec.issue(rsim, "settings", { unitSec: 1.5 }); // a live setting: read at the next further unit
assert.equal(rsim.config.unitSec, 1.5);
console.log("line visit: PASS");
