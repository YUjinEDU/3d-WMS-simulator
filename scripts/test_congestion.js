// Multi-hour deterministic congestion, aisle-reservation, forklift-safety, physical Staging put-away,
// multi-packer, omnichannel outbound, and dual-layer WMS test running on the unified WarehouseSim core.
// Forklift traffic comes strictly from REAL demand-driven inventory replenishment & physical Staging put-away.
const assert = require("node:assert/strict");
const { WarehouseSim, FIXED_DT, buildHeadlessLayout, attachPickTimeCollector, buildDefaultParams } = require("../src/core/sim");
const { TrafficGrid } = require("../src/core/footwear/TrafficGrid");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }

const SIM_HOURS = 4;
const SIM_SECONDS = SIM_HOURS * 3600; // 14,400 simulated seconds
const DT = FIXED_DT;

const layout = buildHeadlessLayout(data, "CLASS-BASED", cad);

function createSim({ pickerCount, packStationCount = 4, forkliftCount = 2, seed = 9173, realism = true }) {
  return new WarehouseSim({
    ...layout,
    refs: data.refs,
    demand,
    waves,
    skus,
    pickerCount,
    packStationCount,
    forkliftCount,
    realism: { enabled: realism, seed },
  });
}

// Docking drive + last put-away cycle on top of the unload itself (inferred, C: ~3 min dock, ~5 min put-away, margin).
const RECEIVING_HOLD_ALLOWANCE = 900;

function runUnifiedSim({ pickerCount, duration = SIM_SECONDS, ...options }) {
  const sim = createSim({ pickerCount, ...options });
  const pickCollector = attachPickTimeCollector(sim);
  const initialStock = sim.trueInventory.levels.reduce((n, l) => n + l.qty, 0);
  const guard = sim.traffic.detectAndResolveDeadlocks.bind(sim.traffic);
  let checks = 0, lastTrip = 0, observedTrips = 0;
  let holdStart = -1, holdPallets = 0;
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
    for (let i = 0; i < pickerCount; i++) {
      const st = sim.traffic.motion.states.get(sim.pickers[i].id);
      if (st) {
        const v = Math.hypot(st.vx, st.vz);
        assert(v <= 1.40, `Picker ${sim.pickers[i].id} speed ${v.toFixed(2)} m/s exceeds trolley ceiling 1.40 m/s`);
      }
    }
    const stock = sim.trueInventory.levels.reduce((n, l) => n + l.qty, 0);
    assert.equal(
      stock + sim.stagingUnits + sim.trueInventory.kpi.picked,
      initialStock + sim.trueInventory.kpi.received,
      `Physical conservation violated at t=${sim.simTime}s`
    );
    // Deliberate receiving hold: no picker out and dispatch waiting on a between-wave receipt or an
    // urgent face-only put-away. Like an all-break period it pauses the liveness clock, but each
    // hold must end within the calibrated unload time of its truck plus a docking/put-away allowance.
    const receivingHold = sim.activePickerCount() === 0 && (sim.pendingBetweenWaveReceipt || sim.hasPendingUrgentFacePutaway());
    if (receivingHold) {
      if (holdStart < 0) { holdStart = sim.simTime; holdPallets = 0; }
      holdPallets = Math.max(holdPallets, sim.inboundTruck.pendingPallets.length);
      const bound = (holdPallets * 3600) / sim.config.inboundUnloadRate + RECEIVING_HOLD_ALLOWANCE;
      assert(sim.simTime - holdStart <= bound,
        `Receiving hold ${(sim.simTime - holdStart).toFixed(0)}s exceeds ${bound.toFixed(0)}s (${holdPallets} pallets) at t=${sim.simTime}s for ${pickerCount}P`);
    } else holdStart = -1;
    if (sim.completedTrips > observedTrips || receivingHold || sim.pickers.slice(0, pickerCount).every((p) => p.phase === "break")) {
      observedTrips = sim.completedTrips;
      lastTrip = sim.simTime;
    }
    // Liveness check: system must keep completing trips (calibrated realistic pace: ~10 min/trip)
    assert(sim.simTime - lastTrip < 1400,
      `System-wide stall detected at t=${sim.simTime}s for ${pickerCount}P`);
  }

  // Exact physical pair conservation across racks + physical Staging bin
  const endStock = sim.trueInventory.levels.reduce((n, l) => n + l.qty, 0);
  assert.equal(
    endStock + sim.stagingUnits + sim.trueInventory.kpi.picked,
    initialStock + sim.trueInventory.kpi.received,
    "Physical trueInventory + Staging must conserve pairs exactly"
  );

  if (options.realism === false) {
    for (const cells of sim.trueInventory.locations.values()) for (const cell of cells) {
      assert.equal(sim.wms.getSystemQty(cell), cell.qty, "unexplained stock drift");
    }
  }
  const kpis = sim.getKpis();
  kpis.pickTimeDistribution = pickCollector.summarize();
  return kpis;
}

// Each enabled packer has one drop point. Additional trolleys must wait
// at distinct positions even with a single staffed station.
{
  const sim = createSim({pickerCount:8});
  for (let count=1; count<=8; count++) {
    sim.setPackStationCount(count);
    const grid = sim.traffic;
    let last;
    for (const p of sim.pickers) {
      const index = grid.enqueueShared("packing", p.id);
      const spot = grid.packingQueueSpot(index);
      assert.equal(spot.isActiveSlot, index < count);
      if (index < count) {
        assert.equal(spot.tableX, sim.packStations[index].x);
        assert.equal(spot.tableZ, sim.packStations[index].z);
      } else {
        if (last) {
          const gap = Math.hypot(spot.x-last.x, spot.z-last.z);
          assert(gap >= 1.01 && gap <= 1.2, "packing queue spacing");
        }
        last = spot;
      }
    }
    for (const p of sim.pickers) grid.releaseAgent(p.id);
  }
  // Exercise the overflow road lane and charger even on days with no
  // overflow or low-battery event. Both must use the shared motion kernel.
  const truck = sim.outbound.bayC.truck;
  const start = sim.forklifts[0];
  start.x -= 4;
  start.batteryPct = 10;
  sim.outbound.bayC.itemsWaiting = 8;
  for (let i=0;i<400;i++) {
    sim.stepForklifts(DT);
    sim.stepOutbound(DT);
  }
  assert.equal(start.phase, "charging");
  assert.equal(truck.state, "away");
  assert.equal(sim.outbound.bayC.loadsShipped, 1);
  for (const id of [start.id, truck.id]) assert(sim.traffic.motion.states.get(id)?.clock > 0);
  console.log("Movement integration: 1-8 packers, Bay C departure and charger route passed");
}

// Run 4-hour congestion scaling benchmark across 1, 3, 6, and 8 pickers with REAL replenishment + Staging put-away
const results = [];
for (const n of [1, 3, 6, 8]) {
  const kpi = runUnifiedSim({ pickerCount: n, packStationCount: 4, forkliftCount: 2, duration: SIM_SECONDS, realism: true });
  results.push(kpi);
  assert(kpi.traffic.avgActual >= kpi.traffic.avgIdeal - 15.0, "Actual wave time should track ideal + congestion");
  // Calibration shape & quantile assertions (Phase 7A: SmartWMS p95/p50~8.9, DaRA p90/p50~2.71 lower bound, Leroy 2025):
  const ip = kpi.pickTimeDistribution.interPick;
  const hd = kpi.pickTimeDistribution.handle;
  assert(ip.count >= 200, `Expected >=200 inter-pick samples for ${n}P, got ${ip.count}`);
  assert(ip.p50 >= 14.0 && ip.p50 <= 32.0, `Expected median inter-pick time in [14, 32] s, got ${ip.p50} s (${n}P)`);
  assert(ip.p90ToP50 >= 2.0 && ip.p90ToP50 <= 6.5, `Expected inter-pick p90/p50 in [2.0, 6.5], got ${ip.p90ToP50} (${n}P)`);
  assert(ip.p95ToP50 >= 2.7 && ip.p95ToP50 <= 10.0, `Expected inter-pick p95/p50 in [2.7, 10.0], got ${ip.p95ToP50} (${n}P)`);
  assert(hd.p95ToP50 >= 2.5 && hd.p95ToP50 <= 8.0, `Expected bin-handle p95/p50 right tail in [2.5, 8.0], got ${hd.p95ToP50} (${n}P)`);
  // Traction batteries last about one shift: the energy the busiest truck actually drained over the run must
  // imply >= 5 h from 100 % down to the low-battery charge threshold.
  {
    const usable = 100 - buildDefaultParams().vehicleBatteryLowPct;
    const busiest = Math.max(...kpi.resources.vehicles.map((v) => v.energyUsedPct));
    const enduranceH = (usable * (SIM_SECONDS / 3600)) / Math.max(1e-6, busiest);
    assert(enduranceH >= 5, `Expected forklift battery endurance >= 5 h, got ${enduranceH.toFixed(1)} h (${n}P, ${kpi.resources.chargingEvents} charges)`);
  }
  if (n >= 6) {
    assert(ip.p90ToP50 >= 2.7, `Expected >=6P inter-pick p90/p50 >= DaRA lower bound 2.7, got ${ip.p90ToP50} (${n}P)`);
    assert(ip.p95ToP50 >= 4.0, `Expected >=6P inter-pick p95/p50 >= 4.0, got ${ip.p95ToP50} (${n}P)`);
  }
  assert(
    kpi.productivity.linesPerHourPerPicker >= 60 && kpi.productivity.linesPerHourPerPicker <= 120,
    `Expected mean lines/h inside research range [60, 120], got ${kpi.productivity.linesPerHourPerPicker} (${n}P)`
  );
  assert(kpi.forkliftTrips > 0 && kpi.forkliftTrips < 120, `Forklift trips should reflect real demand, got ${kpi.forkliftTrips}`);
  const ts = kpi.productivity.timeSplitPct;
  const parts = [ts.travel, ts.search, ts.pick, ts.setup, ts.other, ts.wait];
  assert(parts.every((v) => v >= 0 && v <= 100));
  assert(Math.abs(parts.reduce((a, b) => a + b) - 100) <= 0.31);
  assert(ts.travel > ts.pick && ts.search > 0 && ts.setup > 0);
  // Sentry lifecycle invariants: OPEN -> PICKED -> PACKED -> SHIPPED
  assert(kpi.wms.ordersPacked <= kpi.wms.ordersPicked,
    `ordersPacked (${kpi.wms.ordersPacked}) must not exceed ordersPicked (${kpi.wms.ordersPicked}) for ${n}P`);
  assert(kpi.wms.ordersShipped <= kpi.wms.ordersPacked,
    `ordersShipped (${kpi.wms.ordersShipped}) must not exceed ordersPacked (${kpi.wms.ordersPacked}) for ${n}P`);
  // Phase 6C multi-packer & omnichannel outbound checks
  assert(kpi.packing.ecomPacked > 0 && kpi.packing.b2bPacked > 0, `Both E-com and B2B pack stations must process orders (${n}P)`);
  assert(kpi.outbound.trucksDeparted > 0, `Outbound carrier trucks must depart during 4h run (${n}P)`);

  const avgSecPerBlock = kpi.traffic.blockedEvents ? (kpi.traffic.waitTime / kpi.traffic.blockedEvents).toFixed(1) : "0.0";
  console.log(
    `${n}P + 4PK + 2FL (${SIM_HOURS}h, calibrated): trips=${kpi.completedTrips} picked=${kpi.inventory.picked} ` +
    `rate=${kpi.productivity.linesPerHourPerPicker} lines/h util=${kpi.productivity.utilizationPct}% ` +
    `flTrips=${kpi.forkliftTrips} putaway=${kpi.inbound.putawaysCompleted} (d2s=${kpi.inbound.dockToStockAvg}s) | ` +
    `pack(E=${kpi.packing.ecomPacked}/B=${kpi.packing.b2bPacked}, util=${kpi.packing.stationUtilPct}%) ` +
    `out(A=${kpi.outbound.cagesLoadedBayA}cg/B=${kpi.outbound.palletsLoadedBayB}pl/dep=${kpi.outbound.trucksDeparted}) | ` +
    `SO(pkd=${kpi.wms.ordersPicked}/pck=${kpi.wms.ordersPacked}/shp=${kpi.wms.ordersShipped}) | ` +
    `split=${ts.travel}/${ts.search}/${ts.pick}/${ts.setup}/${ts.other}/${ts.wait}% ` +
    `(${kpi.traffic.blockedEvents} blk, ${avgSecPerBlock}s/blk) | ` +
    `pickQ(p5/50/90/95=${ip.p5}/${ip.p50}/${ip.p90}/${ip.p95}s, p90/50=${ip.p90ToP50}, p95/50=${ip.p95ToP50}) | invAcc=${kpi.wms.inventoryAccuracy.locationAccuracyPct}%`
  );
}

// Congestion must grow meaningfully with picker count (6P & 8P wait more than 1P)
assert(results[2].traffic.waitPct > results[0].traffic.waitPct, "6 pickers must exhibit higher congestion wait % than 1 picker");
assert(results[3].traffic.blockedEvents > results[1].traffic.blockedEvents, "8 pickers must have more blocked events than 3 pickers");

// Verify physical Staging -> put-away & outbound trucks actually occurred on 6P 4h run
assert(results[2].inbound.putawaysCompleted > 0, "Expected physical Staging -> rack put-away completions on 6P 4h run");
assert(results[2].outbound.cagesLoadedBayA > 0, "Expected Bay A parcel cages loaded on 6P 4h run");
assert(results[2].outbound.palletsLoadedBayB > 0, "Expected Bay B store pallets loaded on 6P 4h run");

// Determinism check: running 6P + 4PK + 2FL twice produces byte-identical KPIs
const repeat6 = runUnifiedSim({ pickerCount: 6, packStationCount: 4, forkliftCount: 2, duration: SIM_SECONDS, realism: true });
assert.deepEqual(repeat6, results[2], "Unified WarehouseSim must be 100% deterministic");
console.log("Determinism check (6P + 4PK + 2FL, 4h): EXACT MATCH");

// Different stock fills can mask a fixed simulator RNG in end-of-run KPIs.
function stream(seed) {
  const sim = createSim({ pickerCount: 1, seed, realism: false });
  return Array.from({ length: 8 }, () => sim.rng());
}
assert.deepEqual(stream(12345), stream(12345));
assert.notDeepEqual(stream(12345), stream(9173));

// Realism-off baseline check: with realism=false, zero phantom/unrecorded drift -> 100% inventory accuracy
const ideal3 = runUnifiedSim({ pickerCount: 3, packStationCount: 4, forkliftCount: 2, duration: 3600, realism: false });
assert.equal(ideal3.wms.inventoryAccuracy.locationAccuracyPct, 100, "With realism off, system and physical stock must stay 100% aligned");
assert.equal(ideal3.wms.exceptions.wrongScans, 0);
assert.equal(ideal3.wms.exceptions.unrecordedMoves, 0);
assert(ideal3.wms.ordersPacked <= ideal3.wms.ordersPicked);
assert(ideal3.wms.ordersShipped <= ideal3.wms.ordersPacked);
console.log("Realism-OFF check (3P, 1h): 100% inventory accuracy, 0 exceptions");

// Unit check: synthetic circular wait (P2 -> P4 -> P1 -> P2) must be resolved deterministically via P1 backoff
{
  const tg = new TrafficGrid({
    supportPoints: layout.supportPoints,
    T: layout.T,
    io: layout.io,
    zone: layout.zone,
    bounds: layout.bounds,
    doorZs: layout.doorZs,
  });
  tg.recordWait("P2", layout.io.x, layout.io.z, 0.25, "P4", "synthetic");
  tg.recordWait("P4", layout.io.x, layout.io.z, 0.25, "P1", "synthetic");
  tg.recordWait("P1", layout.io.x, layout.io.z, 0.25, "P2", "synthetic");
  const victims = tg.detectAndResolveDeadlocks();
  assert.deepEqual(victims, ["P1"], "Deadlock guard must deterministically select lowest-ID agent P1 to back off");
  assert.equal(tg.deadlocksResolved, 1);
  assert(tg.waitState.get("P1").backoffTimer > 0);
  console.log("Deadlock guard unit check (P2 -> P4 -> P1 -> P2): resolved deterministically via P1 backoff");
}

// Staging exit flow: off_shift when no more work, resume from staging, and break at staging
{
  const simExit = new WarehouseSim({
    locs: layout.locs, refs: data.refs, demand, waves, skus,
    supportPoints: layout.supportPoints, T: layout.T, io: layout.io,
    zone: layout.zone, bounds: layout.bounds, doorZs: layout.doorZs,
    pickerCount: 1, packStationCount: 4, forkliftCount: 2,
    realism: { enabled: true, seed: 9173, autoRelease: false },
  });
  const p = simExit.pickers[0];
  const stg0 = simExit.traffic.stagingSpot(0);
  assert(Math.hypot(p.x - stg0.x, p.z - stg0.z) < 1e-6, "Picker must spawn at staging");
  assert(simExit.releaseNextWave(simExit.supervisor));
  for (let i = 0; i < 6000 && (p.active || p.phase !== "off_shift"); i++) {
    simExit.step(DT);
    if (p.phase === "setup") {
      assert(Math.hypot(p.x - stg0.x, p.z - stg0.z) < 0.25, "Setup must happen at staging");
    }
  }
  assert.equal(p.phase, "off_shift", "Picker must return to staging and go off_shift when no work remains");
  assert.equal(p.active, false);
  assert(Math.hypot(p.x - stg0.x, p.z - stg0.z) < 0.25, "off_shift picker must be at staging");

  // Releasing new work dispatches from staging without teleporting
  assert(simExit.releaseNextWave(simExit.supervisor));
  simExit.step(DT);
  assert.equal(p.phase, "setup");
  assert(Math.hypot(p.x - stg0.x, p.z - stg0.z) < 0.25, "Next wave must dispatch from staging");

  // Break check: when nextBreakAt is reached, picker walks back to staging and enters break there
  p.nextBreakAt = simExit.simTime + 1;
  for (let i = 0; i < 6000 && p.phase !== "break"; i++) simExit.step(DT);
  assert.equal(p.phase, "break", "Picker must walk back to staging for scheduled break");
  assert(Math.hypot(p.x - stg0.x, p.z - stg0.z) < 0.25, "Break must happen at staging");
  console.log("Staging spawn, off_shift exit, resume from staging, and break at staging passed");
}
