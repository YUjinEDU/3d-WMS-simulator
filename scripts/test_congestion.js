// Multi-hour deterministic congestion, aisle-reservation, forklift-safety, and dual-layer WMS test
// running on the unified WarehouseSim core (src/core/sim/WarehouseSim.js).
// Forklift traffic comes strictly from REAL demand-driven inventory replenishment & receiving tasks.
const assert = require("node:assert/strict");
const { WarehouseSim } = require("../src/core/sim");
const { TrafficGrid } = require("../src/core/footwear/TrafficGrid");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");

const SIM_HOURS = 4;
const SIM_SECONDS = SIM_HOURS * 3600; // 14,400 simulated seconds
const DT = 0.25;

// Build CAD-compatible transform & enriched CLASS-BASED locations
const M = 3.75 / 50;
const xs = data.locations.map((l) => l.x).concat(data.supportPoints.map((p) => p.x));
const ys = data.locations.map((l) => l.y).concat(data.supportPoints.map((p) => p.y));
const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
const T = { x: (x) => (x - cx) * M, z: (y) => -(y - cy) * M, len: (u) => u * M };
const aisleYs = data.supportPoints.filter((p) => p.label.startsWith("LC")).map((p) => p.y);
const cc8 = data.supportPoints.find((p) => p.label === "CC-08");
const io = { x: T.x(cc8.x), z: T.z(cc8.y) };
const locs = data.locations.map((l) => ({
  ...l,
  cells: data.strategies["CLASS-BASED"][l.id].cells,
  sx: T.x(l.x),
  sz: T.z(l.y),
  aisleY: aisleYs.reduce((b, y) => (Math.abs(y - l.y) < Math.abs(b - l.y) ? y : b), aisleYs[0]),
  slotY: l.level === 1 ? 0.65 : 1.75,
}));
const rightSouthZ = Math.max(...locs.filter((l) => l.sx > io.x).map((l) => l.sz)) + 0.8;
const zone = { x0: io.x + 1.8, x1: io.x + 10.5, z0: Math.max(io.z, rightSouthZ) + 1.6, z1: Math.max(io.z, rightSouthZ) + 7.6 };
const bounds = { west: T.x(Math.min(...xs)) - 3, east: T.x(Math.max(...xs)) + 18, north: T.z(Math.max(...ys)) - 4, south: T.z(Math.min(...ys)) + 10 };

function createSim({ pickerCount, forkliftCount = 2, seed = 9173, realism = true }) {
  return new WarehouseSim({
    locs,
    refs: data.refs,
    demand,
    waves,
    skus,
    supportPoints: data.supportPoints,
    T,
    io,
    zone,
    bounds,
    doorZs: [io.z - 8, io.z, io.z + 8],
    pickerCount,
    forkliftCount,
    realism: { enabled: realism, seed },
  });
}

function runUnifiedSim({ pickerCount, duration = SIM_SECONDS, ...options }) {
  const sim = createSim({ pickerCount, ...options });
  const initialStock = sim.trueInventory.levels.reduce((n, l) => n + l.qty, 0);
  const guard = sim.traffic.detectAndResolveDeadlocks.bind(sim.traffic);
  let checks = 0, lastTrip = 0, observedTrips = 0;
  sim.traffic.detectAndResolveDeadlocks = () => {
    checks++;
    return guard();
  };
  const steps = Math.floor(duration / DT);
  for (let tick = 0; tick < steps; tick++) {
    sim.step(DT);
    // Strict safety & occupancy invariants every tick
    sim.traffic.verifyInvariants();
    assert.equal(checks, tick + 1, "deadlock check missing");
    const occupied = new Set();
    for (const keys of sim.traffic.agentCells.values()) for (const key of keys) {
      assert(!occupied.has(key), "duplicate aisle reservation " + key);
      occupied.add(key);
    }
    const stock = sim.trueInventory.levels.reduce((n, l) => n + l.qty, 0);
    assert.equal(stock + sim.trueInventory.kpi.picked, initialStock + sim.trueInventory.kpi.received);
    if (sim.completedTrips > observedTrips || sim.pickers.slice(0, pickerCount).every((p) => p.phase === "break")) {
      observedTrips = sim.completedTrips;
      lastTrip = sim.simTime;
    }
    // Liveness check: system must keep completing trips (calibrated realistic pace: ~10 min/trip)
    assert(sim.simTime - lastTrip < 1400,
      `System-wide stall detected at t=${sim.simTime}s for ${pickerCount}P`);
  }

  // Exact physical pair conservation on TRUE stock
  const endStock = sim.trueInventory.levels.reduce((n, l) => n + l.qty, 0);
  assert.equal(
    endStock + sim.trueInventory.kpi.picked,
    initialStock + sim.trueInventory.kpi.received,
    "Physical trueInventory must conserve pairs exactly"
  );

  if (options.realism === false) {
    for (const cells of sim.trueInventory.locations.values()) for (const cell of cells) {
      assert.equal(sim.wms.getSystemQty(cell), cell.qty, "unexplained stock drift");
    }
  }
  return sim.getKpis();
}

// Run 4-hour congestion scaling benchmark across 1, 3, 6, and 8 pickers with REAL replenishment forklifts
const results = [];
for (const n of [1, 3, 6, 8]) {
  const kpi = runUnifiedSim({ pickerCount: n, forkliftCount: 2, duration: SIM_SECONDS, realism: true });
  results.push(kpi);
  assert(kpi.completedTrips >= n * 10, `Expected steady throughput for ${n} pickers, got ${kpi.completedTrips}`);
  assert(kpi.traffic.avgActual >= kpi.traffic.avgIdeal - 15.0, "Actual wave time should track ideal + congestion");
  // Calibration check (Addendum 4): realistic manual cart picking lands in 60-120 lines/h per picker
  assert(
    kpi.productivity.linesPerHourPerPicker >= 60 && kpi.productivity.linesPerHourPerPicker <= 120,
    `Expected 60-120 lines/h per picker, got ${kpi.productivity.linesPerHourPerPicker} (${n}P)`
  );
  assert(kpi.forkliftTrips < 120, `Forklift trips should reflect real demand, got ${kpi.forkliftTrips}`);
  const ts = kpi.productivity.timeSplitPct;
  const parts = [ts.travel, ts.search, ts.pick, ts.setup, ts.other, ts.wait];
  assert(parts.every(v => v >= 0 && v <= 100));
  assert(Math.abs(parts.reduce((a,b) => a+b) - 100) <= 0.31);
  assert(ts.travel > ts.pick && ts.search > 0 && ts.setup > 0);
  assert(kpi.forkliftTrips > 0);
  const avgSecPerBlock = kpi.traffic.blockedEvents ? (kpi.traffic.waitTime / kpi.traffic.blockedEvents).toFixed(1) : "0.0";
  console.log(
    `${n}P + 2FL (${SIM_HOURS}h, calibrated): trips=${kpi.completedTrips} picked=${kpi.inventory.picked} ` +
    `rate=${kpi.productivity.linesPerHourPerPicker} lines/h util=${kpi.productivity.utilizationPct}% ` +
    `flTrips=${kpi.forkliftTrips} trucks=${kpi.inventory.receipts} | ` +
    `split(trv/srch/pck/set/oth/wt)=${ts.travel}/${ts.search}/${ts.pick}/${ts.setup}/${ts.other}/${ts.wait}% ` +
    `(${kpi.traffic.blockedEvents} blk, ${avgSecPerBlock}s/blk) | ` +
    `ideal=${kpi.traffic.avgIdeal}s vs actual=${kpi.traffic.avgActual}s | ` +
    `invAcc=${kpi.wms.inventoryAccuracy.locationAccuracyPct}% bo=${kpi.wms.backordersOpen} sup=${kpi.wms.supervisorInterventions}`
  );
}

// Congestion must grow meaningfully with picker count (6P & 8P wait more than 1P)
assert(results[2].traffic.waitPct > results[0].traffic.waitPct, "6 pickers must exhibit higher congestion wait % than 1 picker");
assert(results[3].traffic.blockedEvents > results[1].traffic.blockedEvents, "8 pickers must have more blocked events than 3 pickers");

// Determinism check: running 6P + 2FL twice produces byte-identical KPIs
const repeat6 = runUnifiedSim({ pickerCount: 6, forkliftCount: 2, duration: SIM_SECONDS, realism: true });
assert.deepEqual(repeat6, results[2], "Unified WarehouseSim must be 100% deterministic");
console.log("Determinism check (6P + 2FL, 4h): EXACT MATCH");

// Different stock fills can mask a fixed simulator RNG in end-of-run KPIs.
function stream(seed) {
  const sim = createSim({ pickerCount: 1, seed, realism: false });
  return Array.from({ length: 8 }, () => sim.rng());
}
assert.deepEqual(stream(12345), stream(12345));
assert.notDeepEqual(stream(12345), stream(9173));

// Realism-off baseline check: with realism=false, zero phantom/unrecorded drift -> 100% inventory accuracy
const ideal3 = runUnifiedSim({ pickerCount: 3, forkliftCount: 2, duration: 3600, realism: false });
assert.equal(ideal3.wms.inventoryAccuracy.locationAccuracyPct, 100, "With realism off, system and physical stock must stay 100% aligned");
assert.equal(ideal3.wms.exceptions.wrongScans, 0);
assert.equal(ideal3.wms.exceptions.unrecordedMoves, 0);
console.log("Realism-OFF check (3P, 1h): 100% inventory accuracy, 0 exceptions");

// Unit check: synthetic circular wait (P2 -> P4 -> P1 -> P2) must be resolved deterministically via P1 backoff
{
  const tg = new TrafficGrid({
    supportPoints: data.supportPoints,
    T,
    io,
    zone,
    bounds,
    doorZs: [io.z],
  });
  tg.recordWait("P2", io.x, io.z, 0.25, "P4", "synthetic");
  tg.recordWait("P4", io.x, io.z, 0.25, "P1", "synthetic");
  tg.recordWait("P1", io.x, io.z, 0.25, "P2", "synthetic");
  const victims = tg.detectAndResolveDeadlocks();
  assert.deepEqual(victims, ["P1"], "Deadlock guard must deterministically select lowest-ID agent P1 to back off");
  assert.equal(tg.deadlocksResolved, 1);
  assert(tg.waitState.get("P1").backoffTimer > 0);
  console.log("Deadlock guard unit check (P2 -> P4 -> P1 -> P2): resolved deterministically via P1 backoff");
}
