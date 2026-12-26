// Dock-to-dock unit conservation and order lifecycle: every pair of shoes is in exactly one named stage
// (src/core/sim/unitLedger.js), and an order's WMS status follows its physical units. Observation only;
// this test never changes the sim.
//
// Hard assertions (always fatal):
//   every tick (0.25 s): closure == 0, no stage negative, shipped monotone, and three identities against
//     the sim's own counters so a leak cannot hide between stages:
//       I1 kpi.picked + phantom - phantomReturned == unloaded + trolleys + cancelReturnHold
//       I2 unloaded == packQueue + packStations + unitsPacked + exceptionHold(pack-queue route)
//       I3 unitsPacked == outbound buffers + trucks + shipped + exceptionHold(refused cartons)
//   every 40 ticks: carton identity (each carton/container in exactly one place) and the lifecycle:
//     F1  no pair waits in a tote, the pack queue or a pack station for an order that is PACKED/SHIPPED;
//         a station only packs PICKED orders
//     F2  no pack-verify is refused; a SHIPPED order has every carton in a departed-truck manifest and
//         its manifest pairs equal its packedQty; a PACKED order still has a carton in the building
//     T   every active wave tracker's pendingTrips equals its queued + in-flight trips
//   every 600 ticks: rack levels == full cell scan
//   at each snapshot (4 h, 8 h):
//     F1b no queued pair behind an OPEN order with no work left (no PENDING task, no queued or in-flight
//         batch, every wave holding its lines already released)
//     F5  no pair created from nothing (phantomPickOnEmptyCell == 0) and no sink exists
//     F6  sum so.lines[].qtyPicked == sum so.pickedQty
// Findings (printed; F3/F4 fatal only with --strict, G1/G1b/G1f only with --strict-movement):
//   F3 pairs older than DWELL_BOUND_SEC in one stage, unless the stage is a named buffer: consolidation
//      (order still OPEN or pairs of it still aboard: waiting for its own units) or an exception hold
//   F4 stages whose level grows from 4 h to 8 h while pairs in them also exceed the dwell bound (growth of a
//      bounded buffer whose pairs all leave within the bound is explained by that bound)
//   G1 movement gridlock: no active picker or forklift made route progress for GRIDLOCK_SEC while one was
//      in a motion phase (owner: movement layer). On a G1 run, F3/F4 excuse only pairs in the stages
//      pickers and forklifts feed (trolleys, consolidation, receiving staging) that were already there when
//      progress stopped, and only for the stall duration; the prefix before the stop is evaluated normally
//      and outbound/station stages are never excused. Every hard assertion above stays enforced on G1 runs.
//   G1b single picker stall: one active picker in a motion phase without route progress for GRIDLOCK_SEC of
//      stall time; G1f the same for one active forklift (scripts/lib/movementWatch.js). A long-occupancy
//      wait (LO: queued in arrival order for an aisle a picker is working in) is not a stall: it is listed
//      with its duration and excuses nothing.
//      Excuses only pairs on that picker's own trolley, net of its stall time (the larger of the G1 and
//      G1b excuse, never the sum). G1/G1b are the only excuse classes; every excused pair is printed.
//
// Stress group (same hard assertions; CLASS-BASED, 6 pickers, seed 9173, realism on): batchCancelProb 0.3,
//   parcelCageCapacity 1 (Bay C must carry pairs), mid-run picker/pack-station count changes (stations
//   closed while busy), a mid-run orderProfile switch, reset(), and S6: a synthetic freeze that fires G1/G1b
//   plus an injected stranded-pair defect on a stalled trolley, which must still throw F1.
//
// Usage: node scripts/test_unit_conservation.js [--strict] [--strict-movement] [--quick] [--flow=line|handled] [--stock=enough] [--line=visit] [--box=N]
//   --box=N: the same matrix with unitsPerBox N (pieces in one shoe-box place on the trolley).
//   --line=visit: the same matrix with lineRule "visit" (units of one order and SKU at one place are one visit).
//   --stock=enough: the same matrix with stockRule "enough" and no reach truck (every ordered pair on its face from the start).
//   --flow: the same matrix in another packing flow (without the stress group, which is written for the bays of `direct`).
//   --quick: 3 runs (one with forced batch cancels), no 8 h runs, no stress group (used by the mutation runner).
const assert = require("node:assert/strict");
const { WarehouseSim, FIXED_DT, buildHeadlessLayout, unitLedger, LEDGER_STAGES, LEDGER_SINKS, SO_STATUS, TASK_STATUS, BATCH_STATUS } = require("../src/core/sim");
const { expandWaveOrders } = require("../src/core/sim/wms/mapping");
const { createMovementWatch } = require("./lib/movementWatch");
const { containerPlaces } = require("../src/core/session/shipment");
const { orderOutcomes } = require("../src/core/session/orderOutcome");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }

const STRICT = process.argv.includes("--strict");
const QUICK = process.argv.includes("--quick");
const FLOW = (process.argv.find((a) => a.startsWith("--flow=")) || "").slice(7) || null;
const STOCK = (process.argv.find((a) => a.startsWith("--stock=")) || "").slice(8) || null;
const LINE = (process.argv.find((a) => a.startsWith("--line=")) || "").slice(7) || null;
const BOX = Number((process.argv.find((a) => a.startsWith("--box=")) || "").slice(6)) || null;
const STRICT_MOVEMENT = process.argv.includes("--strict-movement");
const GRIDLOCK_SEC = 600; // G1: no picker or forklift progressed for 10 min while one of them should be moving
const DWELL_BOUND_SEC = 3600; // no pair should wait an hour in any single non-rack stage
const SCAN_EVERY = 600;
const CHECK_EVERY = 40; // 10 s; carton identity + lifecycle walk is O(orders + cartons so far)
const layouts = {};

// Wave indices holding each order's generated lines (expandWaveOrders, the rule the sim uses).
const firstWave = new Map(), lastWave = new Map();
waves.forEach((w, i) => {
  for (const oid of expandWaveOrders(w)) {
    if (!firstWave.has(oid)) firstWave.set(oid, i);
    lastWave.set(oid, i);
  }
});
const isMultiWave = (id) => lastWave.get(String(id)) > firstWave.get(String(id));

// overrides go into the realism config exactly as the constructor expects: realism: { enabled, seed, ...overrides }
function createSim({ strategy, pickerCount, realism, seed, overrides = {} }) {
  layouts[strategy] = layouts[strategy] || buildHeadlessLayout(data, strategy, cad);
  return new WarehouseSim({
    ...layouts[strategy], refs: data.refs, demand, waves, skus,
    pickerCount, packStationCount: 4, forkliftCount: STOCK === "enough" ? 0 : 2,
    realism: { enabled: realism, seed, ...(FLOW ? { packFlow: FLOW } : {}), ...(STOCK ? { stockRule: STOCK } : {}), ...(LINE ? { lineRule: LINE } : {}), ...(BOX ? { unitsPerBox: BOX } : {}), ...overrides },
  });
}

// Count pairs whose pack-verify is refused (test-side wrapper; the sim itself is unchanged).
function wrapPackVerify(sim) {
  const refused = { pairs: 0, calls: 0 };
  const verify = sim.wms.cmdPackVerify.bind(sim.wms);
  sim.wms.cmdPackVerify = (packer, sup, args) => {
    const r = verify(packer, sup, args);
    if (r && r.ok === false) { refused.pairs += args.count; refused.calls++; }
    return r;
  };
  sim.ledgerTestRefused = refused;
}

const AFTER_BENCH = ["packedAtStation", "packerCarts", "takeAwayLine", "buildArea", "dockLanes", "dockMoving"]; // stages of the other flows
const holdUnits = (list, pred = () => true) => list.reduce((n, e) => n + (pred(e) ? e.units : 0), 0);

function checkTick(sim, L, prev, label, tick) {
  const where = `${label} tick ${tick} (t=${L.simTime}s)`;
  // Closure first: it is the primary assertion the ledger mutants must trip.
  if (L.closure !== 0) {
    assert.fail(`closure ${L.closure} at ${where}\n${JSON.stringify({ sources: L.sources, stages: L.stages, sinks: L.sinks })}` +
      (prev ? `\nprevious tick: ${JSON.stringify({ stages: prev.stages })}` : ""));
  }
  const s = L.stages;
  const H = sim.holds;
  const unitsPacked = sim.packStations.reduce((n, st) => n + st.unitsPacked, 0);
  const outbound = s.bayA_openCage + s.bayA_readyCages + s.bayB_openPallet + s.bayB_readyPallets + s.bayB_shuttle +
    s.bayC_overflow + s.truckA_loaded + s.truckB_loaded + s.truckC_loaded + s.shipped +
    AFTER_BENCH.reduce((n, k) => n + (s[k] || 0), 0);
  const refusedHeld = holdUnits(H.exceptionHold, (e) => e.cartonId);
  assert.equal(sim.trueInventory.kpi.picked + L.sources.phantomPickOnEmptyCell - L.cancelReturnedPhantom,
    sim.totalUnloadedBoxes + s.pickerTrolleys + s.cancelReturnHold, `I1 picked != unloaded + trolleys + cancelReturnHold at ${where}`);
  assert.equal(sim.totalUnloadedBoxes, s.packQueue + s.packStations + unitsPacked + (s.exceptionHold - refusedHeld),
    `I2 unloaded != queue + stations + unitsPacked + queue exceptions at ${where}`);
  assert.equal(unitsPacked, outbound + refusedHeld, `I3 unitsPacked != outbound + refused cartons at ${where}`);
  for (const k of LEDGER_STAGES) assert(L.stages[k] >= 0, `stage ${k} negative (${L.stages[k]}) at ${where}`);
  assert.equal(LEDGER_SINKS.length, 0, "the ledger must have no sinks");
  if (prev) assert(L.stages.shipped >= prev.stages.shipped, `shipped decreased at ${where}`);
  if (tick % CHECK_EVERY === 0) {
    checkCartonIdentity(sim, where);
    checkLifecycle(sim, where);
  }
}

// Every carton id sits in exactly one container (open/ready cage, open/wrapped pallet, shuttle, Bay C lot,
// truck load) or one departed-truck manifest, and every container in exactly one place.
function* containersOf(sim) {
  const ob = sim.outbound;
  if (FLOW) {
    for (const { container, stage, place, truck } of containerPlaces(sim)) yield [stage === "shipped" ? `manifest ${truck.truckId}#${truck.trip}` : place, container];
    return;
  }
  yield ["bayA.openCage", ob.bayA.openCage];
  for (const c of ob.bayA.readyCages) yield ["bayA.readyCages", c];
  yield ["bayB.openPallet", ob.bayB.openPallet];
  for (const c of ob.bayB.readyPallets) yield ["bayB.readyPallets", c];
  if (ob.bayB.shuttle.load) yield ["bayB.shuttle", ob.bayB.shuttle.load];
  yield ["bayC.lot", ob.bayC.lot];
  for (const bay of ["bayA", "bayB", "bayC"]) {
    const load = ob[bay].truck.load;
    if (load) for (const c of load.containers) yield [`${bay}.truck`, c];
  }
  for (const m of ob.manifests) for (const c of m.containers) yield [`manifest ${m.truckId}#${m.trip}`, c];
}
function checkCartonIdentity(sim, where) {
  const seenContainer = new Map(), seenCarton = new Map();
  for (const [place, c] of containersOf(sim)) {
    assert(!seenContainer.has(c.id), `container ${c.id} in both ${seenContainer.get(c.id)} and ${place} at ${where}`);
    seenContainer.set(c.id, place);
    for (const x of c.cartons) {
      assert(!seenCarton.has(x.id), `carton ${x.id} in both ${seenCarton.get(x.id)} and ${place} at ${where}`);
      assert(Number.isInteger(x.units) && x.units > 0, `carton ${x.id} has ${x.units} units at ${where}`);
      seenCarton.set(x.id, place);
    }
  }
  const refusedCartons = sim.holds.exceptionHold.filter((e) => e.cartonId).length;
  assert.equal(seenCarton.size + refusedCartons, sim.packing.cartonsPacked, `cartons in containers/manifests/holds != cartonsPacked at ${where}`);
}

// Order lifecycle follows the physical units (F1, F2 and wave trackers, hard).
function checkLifecycle(sim, where) {
  const so = (id) => sim.wms.salesOrders.get(String(id));
  const statusOf = (id) => so(id)?.status;
  const mustBe = (id, allowed, what, tag = "F1") => {
    const st = statusOf(id);
    assert(allowed.includes(st), `${tag} ${what} for order ${id} which is ${st} (allowed ${allowed.join("/")}) at ${where}`);
  };
  for (const p of sim.pickers) for (const t of p.allocator.totes) for (const b of t.boxes) mustBe(b.orderId, [SO_STATUS.OPEN, SO_STATUS.PICKED], "pair on a trolley");
  for (const rec of [...sim.packing.ecomQueues.values(), ...sim.packing.b2bQueues.values()]) {
    if (rec.count > 0) mustBe(rec.orderId, [SO_STATUS.OPEN, SO_STATUS.PICKED], `${rec.count} pairs in the pack queue`);
  }
  for (const st of sim.packStations) if (st.activeJob) mustBe(st.activeJob.orderId, [SO_STATUS.PICKED], `${st.activeJob.count} pairs at ${st.id}`);

  // F2: cartons in the building vs departed manifests, per order.
  assert.equal(sim.ledgerTestRefused.calls, 0, `F2 ${sim.ledgerTestRefused.calls} pack-verify call(s) refused (${sim.ledgerTestRefused.pairs} pairs) at ${where}`);
  const shippedUnits = new Map(), inBuilding = new Set();
  for (const [place, c] of containersOf(sim)) {
    const departed = place.startsWith("manifest");
    for (const x of c.cartons) {
      if (departed) shippedUnits.set(x.orderId, (shippedUnits.get(x.orderId) || 0) + x.units);
      else {
        inBuilding.add(x.orderId);
        mustBe(x.orderId, [SO_STATUS.PICKED, SO_STATUS.PACKED], `carton ${x.id} still in ${place}`, "F2");
      }
    }
  }
  for (const o of sim.wms.salesOrders.values()) {
    if (o.status === SO_STATUS.SHIPPED) {
      assert.equal(shippedUnits.get(o.id) || 0, o.packedQty, `F2 SHIPPED order ${o.id}: manifest pairs != packedQty at ${where}`);
    } else if (o.status === SO_STATUS.PACKED) {
      assert(inBuilding.has(o.id), `F2 PACKED order ${o.id} has no carton left in the building but is not SHIPPED at ${where}`);
    }
  }

  // Wave trackers: each pending trip is either queued or on a trolley whose batch is IN_PROGRESS.
  for (const tr of sim.activeWaves.values()) {
    const queued = sim.pendingBatches.filter((b) => b.tracker === tr).length;
    const inFlight = sim.pickers.filter((p) => p.tracker === tr && sim.wms.pickBatches.get(p.batchId)?.status === BATCH_STATUS.IN_PROGRESS).length;
    assert.equal(tr.pendingTrips, queued + inFlight, `wave ${tr.waveId}: pendingTrips ${tr.pendingTrips} != queued ${queued} + in flight ${inFlight} at ${where}`);
    assert(tr.pickedLines + tr.shortLines <= tr.totalLines, `wave ${tr.waveId}: picked+short > total at ${where}`);
  }
}

/// Runs one config, asserting every tick; returns ledger snapshots at each requested hour.
// events: [{ atSec, fn(sim) }] fired after the tick that reaches atSec (elapsed run time, not simTime,
// which restarts at 0 after reset()). fn returning "reset" restarts the monotone checks.
// onTick(sim, L) observes every tick after the hard assertions.
// G1 movement gridlock and G1b picker stall (observation only), detected by scripts/lib/movementWatch.js (shared
// with scripts/test_liveness.js): G1 = no active picker and no forklift made route progress (phase, waypoint,
// stop or return step; position alone does not count, so a picker orbiting a waypoint is caught too) for
// GRIDLOCK_SEC while at least one of them is in a motion phase; G1b = one picker in a motion phase without
// route progress for GRIDLOCK_SEC. The first G1 is recorded with the time of the last progress, every agent's
// phase and blockedReason, and the stage levels and over-bound pairs from the last 10 s checkpoint before
// progress stopped.
function run(cfg, hoursList, { name = null, events = [], onTick = null } = {}) {
  const sim = createSim(cfg);
  wrapPackVerify(sim);
  const label = name || `${cfg.strategy}/${cfg.pickerCount}P/realism=${cfg.realism ? "on" : "off"}/seed=${cfg.seed}`;
  const snaps = {};
  const maxH = Math.max(...hoursList);
  const steps = Math.round((maxH * 3600) / FIXED_DT);
  const pending = [...events].sort((a, b) => a.atSec - b.atSec);
  let prev = null;
  const mv = createMovementWatch({ gridlockSec: GRIDLOCK_SEC });
  mv.checkpoint = null;
  for (let i = 1; i <= steps; i++) {
    sim.step(FIXED_DT);
    while (pending.length && i * FIXED_DT >= pending[0].atSec) {
      if (pending.shift().fn(sim) === "reset") { wrapPackVerify(sim); prev = null; mv.restart(sim); mv.checkpoint = null; }
    }
    const scan = i % SCAN_EVERY === 0;
    // Per tick without the per-stage ages (oldestAgeSec): nothing here reads them; the snapshots below take the
    // full ledger.
    const L = unitLedger(sim, { scanCells: scan, ages: false });
    checkTick(sim, L, prev, label, i);
    if (onTick) onTick(sim, L, mv);
    if (scan) assert.equal(L.rackCellSum, L.stages.racks, `rack levels != cell scan at ${label} tick ${i}`);
    prev = L;

    const hadG1 = Boolean(mv.g1);
    mv.tick(sim, FIXED_DT);
    if (!hadG1 && mv.g1) {
      Object.assign(mv.g1, {
        frozen: mv.checkpoint ? mv.checkpoint.stages : { ...L.stages },
        overAtStop: mv.checkpoint ? mv.checkpoint.over : overBound(sim),
        checkpointAt: mv.checkpoint ? mv.checkpoint.t : sim.simTime,
      });
    }
    // Checkpoint every 10 s while progress is recent, so the G1 "before the stop" view is at most 10 s old.
    if (i % CHECK_EVERY === 0 && sim.simTime - mv.lastMoveAt <= CHECK_EVERY * FIXED_DT) mv.checkpoint = { t: sim.simTime, stages: { ...L.stages }, over: overBound(sim) };

    const h = (i * FIXED_DT) / 3600;
    if (hoursList.includes(h)) {
      const excused = new Map();
      const snap = { ledger: unitLedger(sim, { scanCells: true }), wms: wmsView(sim), over: overBound(sim), overPost: overBound(sim, mv.g1, mv.stalls, excused), excused };
      checkSnapshot(sim, snap, `${label} at ${h} h`);
      snaps[h] = snap;
    }
  }
  return { label, cfg, snaps, outcome: checkOutcomes(sim, label), g1: mv.g1, stalls: mv.episodes, flStalls: mv.forkliftEpisodes, occupancy: mv.occupancyEpisodes, endT: sim.simTime, sim: name ? sim : null }; // keep only stress sims alive
}

// O1: every order of the run is packed or named with a reason (orderOutcome.js), and the orders named "held" are
// exactly the orders in exceptionHold. O2 (stockRule "enough"): no order is held or left with nothing picked.
function checkOutcomes(sim, where) {
  const o = orderOutcomes(sim, undefined, Infinity);
  const named = Object.values(o.byReason).reduce((a, b) => a + b, 0);
  assert.equal(o.packed + named, o.total, `O1 ${o.total} orders, ${o.packed} packed + ${named} named at end of ${where}`);
  assert.equal(o.total, sim.orderLines.size, `O1 outcome covers ${o.total} of ${sim.orderLines.size} orders at end of ${where}`);
  const heldIds = new Set(sim.holds.exceptionHold.filter((h) => h.orderId != null).map((h) => String(h.orderId)));
  const namedHeld = o.unpacked.filter((u) => u.reason === "held").map((u) => u.id);
  assert.deepEqual([...namedHeld].sort(), [...heldIds].sort(), `O1 held orders differ from exceptionHold at end of ${where}`);
  // Independent of orderOutcome's own reading: the WMS counts each order once when its last carton is verified.
  const heldPacked = namedHeld.filter((id) => sim.wms.salesOrders.get(id)?.packedAt != null).length;
  assert.equal(o.packed + heldPacked, sim.wms.metrics.ordersPacked, `O1 ${o.packed} packed + ${heldPacked} held after packing != ${sim.wms.metrics.ordersPacked} counted by the WMS at end of ${where}`);
  assert.equal(o.byReason.other, 0, `O1 ${o.byReason.other} orders in a state orderOutcome does not know at end of ${where}: ${JSON.stringify(o.unpacked.filter((u) => u.reason === "other").slice(0, 3))}`);
  assert.equal(o.byReason["not-released"], [...sim.orderLines.keys()].filter((id) => !sim.wms.salesOrders.has(String(id))).length, `O1 not-released != orders with no sales order at end of ${where}`);
  if (STOCK === "enough") {
    assert.equal(o.byReason.held, 0, `O2 ${o.byReason.held} orders held under stockRule enough at end of ${where}: ${JSON.stringify(o.unpacked.filter((u) => u.reason === "held").slice(0, 5))}`);
    // An order for products with no pick shelf in the layout is short whatever the stock (dataset SKUs not slotted).
    const short = o.unpacked.filter((u) => u.reason === "nothing" && u.detail !== "no shelf");
    assert.equal(short.length, 0, `O2 ${short.length} orders short although their products have a shelf, under stockRule enough at end of ${where}: ${short.slice(0, 5).map((u) => u.id)}`);
  }
  return o;
}

// F1b, F5, F6 (hard at every snapshot).
function checkSnapshot(sim, { ledger: L, wms: W }, where) {
  assert.equal(L.rackCellSum, L.stages.racks, `rack levels != cell scan at ${where}`);
  assert.equal(W.orphanPairs, 0, `F1b ${W.orphanPairs} queued pairs behind ${W.orphanOrders} OPEN orders with no work left at ${where}`);
  assert.equal(L.sources.phantomPickOnEmptyCell, 0, `F5 ${L.sources.phantomPickOnEmptyCell} pairs created by a pick on an empty cell at ${where}`);
  assert.equal(W.linePicked, W.soPicked, `F6 so.lines[].qtyPicked sums to ${W.linePicked}, so.pickedQty to ${W.soPicked} at ${where}`);
}

// WMS-side numbers the findings compare against (read-only).
function wmsView(sim) {
  let packedShipped = 0, shippedOrders = 0, linePicked = 0, soPicked = 0;
  const statusCount = {};
  for (const so of sim.wms.salesOrders.values()) {
    statusCount[so.status] = (statusCount[so.status] || 0) + 1;
    soPicked += so.pickedQty || 0;
    for (const ln of so.lines || []) linePicked += ln.qtyPicked || 0;
    if (so.status !== SO_STATUS.SHIPPED) continue;
    shippedOrders++;
    packedShipped += so.packedQty || 0;
  }
  // F1b: an OPEN order is orphaned when nothing can still resolve it: no PENDING pick task, no queued or
  // in-flight batch for it, and every wave holding its lines already released.
  const queuedWork = new Set();
  for (const b of sim.pendingBatches) for (const s of b.stops) queuedWork.add(String(s.orderId));
  for (const b of sim.wms.pickBatches.values()) {
    if (b.status === BATCH_STATUS.IN_PROGRESS) for (const id of b.orderIds || []) queuedWork.add(String(id));
  }
  const orphanOpen = (id) => {
    const so = sim.wms.salesOrders.get(String(id));
    if (!so || so.status !== SO_STATUS.OPEN || queuedWork.has(String(id))) return false;
    if ((lastWave.get(String(id)) ?? -1) >= sim.waveCursor) return false; // lines in a wave not yet released
    if (so.pickedQty === 0 && sim.wms.isOrderResolved(so)) return false; // goes to exceptionHold on the next poll
    return !so.taskIds.some((tid) => sim.wms.pickTasks.get(tid)?.status === TASK_STATUS.PENDING);
  };
  let orphanPairs = 0, consolidating = 0, consolidatingMulti = 0;
  const orphanOrders = new Set();
  for (const rec of [...sim.packing.ecomQueues.values(), ...sim.packing.b2bQueues.values()]) {
    if (rec.count <= 0) continue;
    if (orphanOpen(rec.orderId)) { orphanPairs += rec.count; orphanOrders.add(rec.orderId); }
    if (isConsolidating(sim, rec.orderId)) {
      consolidating += rec.count;
      if (isMultiWave(rec.orderId)) consolidatingMulti += rec.count;
    }
  }
  return { refusedPairs: sim.ledgerTestRefused.pairs, packedShipped, shippedOrders, orphanPairs, orphanOrders: orphanOrders.size,
    consolidating, consolidatingMulti, statusCount, batchCancels: sim.wms.metrics.batchCancels,
    cancelReturnedToRack: sim.unitFlow.cancelReturnedToRack, linePicked, soPicked };
}

// Pairs per stage that entered it more than DWELL_BOUND_SEC ago (read-only walk of sim state). The pack
// queue is split into "consolidating" (order still OPEN or some of its pairs still aboard a trolley:
// waiting for its own units, the named buffer) and "ready" (order PICKED with nothing aboard: waiting only
// for a station, aged from when it became ready).
// With a G1 record g, the result is the UNEXCUSED count: in the stages pickers and forklifts feed
// (G1_EXCUSABLE), a pair that was already there when progress stopped has the stall (until recovery, or
// until now) taken off its age; every other stage is aged normally.
const G1_EXCUSABLE = new Set(["pickerTrolleys", "packQueueConsolidating", "receivingStaging"]);
function overBound(sim, g = null, stalls = null, audit = null) {
  const cut = sim.simTime - DWELL_BOUND_SEC;
  const stall = g ? (g.recoveredAt === null ? sim.simTime : g.recoveredAt) - g.at : 0;
  const staleIn = (k) => (t) => {
    if (t === null || t === undefined) return false;
    return g && G1_EXCUSABLE.has(k) && t < g.at ? t + stall < cut : t < cut;
  };
  const stale = staleIn("");
  const ob = sim.outbound;
  const unitsOf = (c) => (c ? c.cartons.reduce((n, x) => n + x.units, 0) : 0);
  const oldC = (list) => list.reduce((n, c) => n + (c && c.cartons.length && stale(c.enteredAt) ? unitsOf(c) : 0), 0);
  const oldLoad = (tr) => (tr.load && stale(tr.load.enteredAt) ? tr.load.containers.reduce((n, c) => n + unitsOf(c), 0) : 0);
  const oldHold = (list) => list.reduce((n, e) => n + (stale(e.since) ? e.units : 0), 0);
  let trolley = 0, consolidating = 0, ready = 0;
  const staleConsol = staleIn("packQueueConsolidating");
  // G1b: a pair on a stalled picker's trolley has that picker's stall time (after the pick) taken off its
  // age. A pair covered by both G1 and G1b gets the larger excuse, not the sum. audit (Map) collects every
  // excused trolley pair per picker and excuse kind.
  const stalledFor = (p, t) => {
    const st = stalls && stalls.get(p.id);
    if (!st) return 0;
    // Stall episodes only: a long-occupancy wait (movementWatch LO) is not a movement fault and excuses nothing.
    return st.episodes.filter((e) => e.kind === "stall").reduce((n, e) => n + Math.max(0, (e.end === null ? sim.simTime : e.end) - Math.max(e.at, t)), 0);
  };
  for (const p of sim.pickers) for (const t of p.allocator.totes) for (const b of t.boxes) {
    if (!stale(b.pickedAt)) continue;
    const g1Off = g && b.pickedAt < g.at ? stall : 0, g1bOff = stalledFor(p, b.pickedAt);
    if (b.pickedAt + Math.max(g1Off, g1bOff) < cut) { trolley++; continue; }
    if (audit) { const k = `${p.id}|${g1bOff >= g1Off ? "G1b" : "G1"}`; audit.set(k, (audit.get(k) || 0) + 1); }
  }
  for (const r of [...sim.packing.ecomQueues.values(), ...sim.packing.b2bQueues.values()]) {
    if (r.count <= 0) continue;
    const so = sim.wms.salesOrders.get(r.orderId);
    if (isConsolidating(sim, r.orderId)) { if (staleConsol(r.since)) consolidating += r.count; }
    else if (stale(Math.max(r.since, so && so.pickedAt !== null ? so.pickedAt : r.since))) ready += r.count;
  }
  const line = sim.line, oldCartons = (list) => list.reduce((n, c) => n + (stale(c.packedAt) ? c.units : 0), 0);
  return {
    ...(FLOW ? { packedAtStation: oldCartons(sim.packStations.flatMap((st) => st.outgoing)), packerCarts: oldCartons(sim.packStations.flatMap((st) => st.packer.load)) } : {}),
    ...(line ? { takeAwayLine: oldCartons(line.belt.items.map((o) => o.carton)), buildArea: oldC(line.places.map((p) => p.container)),
      dockLanes: oldC([...line.lanes.B, ...line.lanes.C].map((x) => x.container)),
      dockMoving: oldC([line.jack.load, ...line.workers.map((w) => w.rig && w.rig !== line.jack && w.rig.load)].filter(Boolean)) + oldCartons(line.workers.map((w) => w.carton).filter(Boolean)) } : {}),
    receivingStaging: sim.stagingPallets.reduce((n, p) => n + (p.status !== "done" && staleIn("receivingStaging")(p.arrivedAt) ? p.totalQty : 0), 0),
    pickerTrolleys: trolley,
    packQueue: ready,
    packQueueConsolidating: consolidating,
    packStations: sim.packStations.reduce((n, st) => n + (st.activeJob && stale(st.activeJob.since) ? st.activeJob.count : 0), 0),
    bayA_openCage: oldC([ob.bayA.openCage]), bayA_readyCages: oldC(ob.bayA.readyCages),
    bayB_openPallet: oldC([ob.bayB.openPallet]), bayB_readyPallets: oldC(ob.bayB.readyPallets), bayB_shuttle: oldC([ob.bayB.shuttle.load]),
    bayC_overflow: oldC([ob.bayC.lot]),
    truckA_loaded: oldLoad(ob.bayA.truck), truckB_loaded: oldLoad(ob.bayB.truck), truckC_loaded: oldLoad(ob.bayC.truck),
    cancelReturnHold: oldHold(sim.holds.cancelReturnHold), exceptionHold: oldHold(sim.holds.exceptionHold), receivingHold: oldHold(sim.holds.receivingHold),
  };
}
const isConsolidating = (sim, id) => sim.wms.salesOrders.get(String(id))?.status === SO_STATUS.OPEN || (sim.orderAboard.get(String(id)) || 0) > 0;
// Named buffers with a stated bound (docs/architecture.md, "Unit ledger"): the exception holds are parked
// pairs awaiting a supervisor, never drained by the sim; consolidation is bounded by the order's own
// last line (it leaves as soon as the order is PICKED).
const NAMED_BUFFERS = new Set(["cancelReturnHold", "exceptionHold", "receivingHold", "packQueueConsolidating"]);

const pad = (v, w) => String(v).padStart(w);
const padE = (v, w) => String(v).padEnd(w);
function table(title, cols, rows) {
  console.log(`\n${title}`);
  const widths = cols.map((c, i) => Math.max(c.length, ...rows.map((r) => String(r[i]).length)));
  console.log("  " + cols.map((c, i) => (i === 0 ? padE(c, widths[i]) : pad(c, widths[i]))).join("  "));
  for (const r of rows) console.log("  " + r.map((v, i) => (i === 0 ? padE(v, widths[i]) : pad(v, widths[i]))).join("  "));
}

// ---- Matrix ----
const configs = [];
if (QUICK) {
  configs.push({ strategy: "CLASS-BASED", pickerCount: 6, realism: true, seed: 9173 });
  configs.push({ strategy: "RANDOM", pickerCount: 3, realism: false, seed: 1 });
} else {
  for (const seed of [9173, 1]) for (const strategy of ["CLASS-BASED", "RANDOM"])
    for (const realism of [true, false]) for (const pickerCount of [1, 3, 6, 8])
      configs.push({ strategy, pickerCount, realism, seed });
}
// 8 h extension for the default staffing (6 pickers, realism on): the 4 h snapshot is the same run's prefix.
const isLong = (c) => !QUICK && c.pickerCount === 6 && c.realism;

const t0 = Date.now();
const results = configs.map((c) => run(c, isLong(c) ? [4, 8] : [4]));
const allRuns = [...results];
const syntheticRuns = []; // S6a: printed in the audit table only (its G1/G1b are induced by the test, not flagged)
if (QUICK) {
  // Forced batch cancels so the cancel/re-queue path is exercised by every quick (mutation) run.
  const qc = run({ strategy: "CLASS-BASED", pickerCount: 6, realism: true, seed: 9173, overrides: { batchCancelProb: 0.3 } }, [2], { name: "QUICK batchCancelProb=0.3 (2 h)" });
  allRuns.push(qc);
  assert(qc.sim.wms.metrics.batchCancels > 3, `quick cancel run had only ${qc.sim.wms.metrics.batchCancels} batch cancels`);
}
console.log(`Hard assertions PASS on ${results.length}${QUICK ? " + 1 forced-cancel" : ""} runs (4 h${QUICK ? "" : "; 8 h for 6P realism-on"}) in ${((Date.now() - t0) / 1000).toFixed(1)} s:\n` +
  "  every tick: closure == 0, no negative stage, shipped monotone, identities I1-I3\n" +
  "  every 10 s: carton identity, F1 (no pair waits for a PACKED/SHIPPED order), F2 (ship only when every carton\n" +
  "              has departed; manifest pairs == packedQty; no refused pack-verify), wave trackers balance\n" +
  "  snapshots:  F1b (no orphaned OPEN order), F5 (no pair from nothing, no sink), F6 (line qtyPicked == pickedQty)\n" +
  `  run end:    O1 (every order packed or named; held == exceptionHold)${STOCK === "enough" ? ", O2 (none held, none short that has a shelf)" : ""}`);
{
  const sum = (k) => results.reduce((n, r) => n + (k === "packed" || k === "packedShort" ? r.outcome[k] : r.outcome.byReason[k]), 0);
  console.log(`  orders at run end, all runs: ${sum("packed")} packed (${sum("packedShort")} with a short line), ` +
    ["held", "nothing", "packing", "picking", "not-released", "other"].map((k) => `${sum(k)} ${k}`).join(", "));
  const noShelf = results.reduce((n, r) => n + r.outcome.unpacked.filter((u) => u.detail === "no shelf").length, 0);
  console.log(`    of the "nothing" orders, ${noShelf} ask only for products with no pick shelf in the layout`);
  for (const r of results) if (r.outcome.byReason.held) console.log(`    ${r.label}: ${r.outcome.byReason.held} held (${[...new Set(r.outcome.unpacked.filter((u) => u.reason === "held").map((u) => u.detail))].join("; ")})`);
}

// ---- Findings ----
const flagged = [];
const flag = (id, label, msg) => flagged.push(`${id} ${label}: ${msg}`);

const end4 = results.map((r) => ({ label: r.label, L: r.snaps[4].ledger, W: r.snaps[4].wms }));

table("Stage levels at 4 h (pairs)", ["run", "racks", "stag", "troll", "cRetH", "packQ", "excH", "packSt", "A.cage", "A.ready", "B.pal", "B.ready", "B.shut", "C.ovf", "trucks", "shipped", "rcvH"],
  end4.map(({ label, L }) => { const s = L.stages; return [label, s.racks, s.receivingStaging, s.pickerTrolleys, s.cancelReturnHold, s.packQueue, s.exceptionHold, s.packStations,
    s.bayA_openCage, s.bayA_readyCages, s.bayB_openPallet, s.bayB_readyPallets, s.bayB_shuttle, s.bayC_overflow,
    s.truckA_loaded + s.truckB_loaded + s.truckC_loaded, s.shipped, s.receivingHold]; }));

table("Order lifecycle at 4 h: WMS status counts; pack queue split into consolidating (order OPEN or pairs aboard) and ready; departed pairs include partly shipped orders",
  ["run", "OPEN", "PICKED", "PACKED", "SHIPPED", "packQ", "consolidating", "of which multi-wave", "pairs departed", "packedQty of SHIPPED"],
  end4.map(({ label, L, W }) => [label, W.statusCount.OPEN || 0, W.statusCount.PICKED || 0, W.statusCount.PACKED || 0, W.statusCount.SHIPPED || 0,
    L.stages.packQueue, W.consolidating, W.consolidatingMulti, L.stages.shipped, W.packedShipped]));

const GRIDLOCK_LABEL = "movement gridlock (owner: movement)";
// F3 rows for one run at hour h. On a G1 run, pairs already in their stage when movement stopped are
// excused at h; the run's prefix is evaluated normally from the over-bound pairs at the stop.
function dwellRowsFor(r, h) {
  const rows = [];
  const { over, overPost } = r.snaps[h];
  if (r.g1) {
    for (const [k, n] of Object.entries(r.g1.overAtStop)) {
      if (n <= 0) continue;
      const named = NAMED_BUFFERS.has(k);
      rows.push([r.label, `before gridlock (t=${r.g1.checkpointAt.toFixed(0)} s)`, k, n, named ? "named buffer" : "UNEXPLAINED"]);
      if (!named) flag("F3", r.label, `${n} pairs in ${k} older than ${DWELL_BOUND_SEC} s before the gridlock`);
    }
  }
  for (const [k, n] of Object.entries(over)) {
    if (n <= 0) continue;
    const post = overPost[k], excused = n - post;
    if (excused > 0) rows.push([r.label, `${h} h`, k, excused, GRIDLOCK_LABEL]);
    if (post <= 0) continue;
    const named = NAMED_BUFFERS.has(k);
    rows.push([r.label, `${h} h`, k, post, named ? "named buffer" : "UNEXPLAINED"]);
    if (!named) flag("F3", r.label, `${post} pairs in ${k} older than ${DWELL_BOUND_SEC} s at ${h} h`);
  }
  return rows;
}
const DWELL_COLS = ["run", "when", "stage", "pairs > bound", "verdict"];
const dwellRows = results.flatMap((r) => dwellRowsFor(r, 4));
table(`F3 dwell: pairs older than ${DWELL_BOUND_SEC} s in one stage at end of 4 h run (consolidation aged per order record = upper bound)`,
  DWELL_COLS, dwellRows.length ? dwellRows : [["(none)", "", "", "", ""]]);

// F4: a stage whose level grows from 4 h to 8 h is accumulation only if pairs also age past the dwell
// bound; a bounded buffer whose pairs all leave within the bound is explained by that bound.
const growthRows = [];
for (const r of results) {
  if (!r.snaps[8]) continue;
  const a = r.snaps[4], b = r.snaps[8];
  const level = (s) => ({ ...s.ledger.stages, packQueue: s.ledger.stages.packQueue - s.wms.consolidating, packQueueConsolidating: s.wms.consolidating });
  const la = level(a), lb = level(b);
  for (const k of Object.keys(la)) {
    if (k === "racks" || k === "shipped") continue;
    const d = lb[k] - la[k];
    if (d <= 0) continue;
    let verdict;
    if (NAMED_BUFFERS.has(k)) verdict = "named buffer";
    else if (!b.over[k]) verdict = `bounded: no pair over ${DWELL_BOUND_SEC} s at 8 h`;
    else if (!b.overPost[k]) verdict = GRIDLOCK_LABEL;
    else { verdict = "UNEXPLAINED"; flag("F4", r.label, `${k} grows ${la[k]} -> ${lb[k]} pairs from 4 h to 8 h with ${b.overPost[k]} pairs over the dwell bound`); }
    growthRows.push([r.label, k, la[k], lb[k], d, verdict]);
  }
  const rows8 = dwellRowsFor(r, 8);
  for (const row of rows8) growthRows.push([row[0], `${row[2]} (dwell at 8 h)`, "", row[3], "", row[4]]);
}
if (!QUICK) table("F4 growth: stages whose level is higher at 8 h than at 4 h, plus the dwell check at 8 h",
  ["run", "stage", "4 h", "8 h", "delta", "verdict"], growthRows.length ? growthRows : [["(none)", "", "", "", "", ""]]);

table("F5 named exception stages (4 h): pairs parked instead of deleted (refused cartons are fatal under F2)",
  ["run", "exceptionHold", "cancelReturnHold", "receivingHold", "cancelReturnedToRack"],
  end4.map(({ label, L }) => [label, L.stages.exceptionHold, L.stages.cancelReturnHold, L.stages.receivingHold, L.cancelReturnedToRack]));

// ---- Stress group: edge paths the matrix only ever saw at 0 (hard assertions as above, every tick) ----
if (!QUICK && !FLOW) {
  const base = { strategy: "CLASS-BASED", pickerCount: 6, realism: true, seed: 9173 };
  const t1 = Date.now();
  const rows = [];
  const stressEnds = [];

  // S1 batch cancels: totes cleared at cancel time, lines re-queued for the same wave tracker
  const s1 = run({ ...base, overrides: { batchCancelProb: 0.3 } }, [4], { name: "S1 batchCancelProb=0.3" });
  assert.equal(s1.sim.config.batchCancelProb, 0.3, "S1 override did not reach sim.config");
  assert(s1.sim.wms.metrics.batchCancels > 5, `S1 override had no effect: ${s1.sim.wms.metrics.batchCancels} cancels`);
  rows.push([s1.label, `batchCancels=${s1.sim.wms.metrics.batchCancels}, cancelReturnedToRack=${s1.snaps[4].ledger.cancelReturnedToRack}, ` +
    `cancelReturnHold=${s1.snaps[4].ledger.stages.cancelReturnHold}, waves completed=${s1.sim.completedWaves}/${s1.sim.releasedWaves}`]);
  stressEnds.push(s1);

  // S2 Bay C overflow
  const seenC = { bayC: 0, truckC: 0 };
  const s2 = run({ ...base, overrides: { parcelCageCapacity: 1 } }, [4], {
    name: "S2 parcelCageCapacity=1",
    onTick: (sim, L) => { seenC.bayC = Math.max(seenC.bayC, L.stages.bayC_overflow); seenC.truckC = Math.max(seenC.truckC, L.stages.truckC_loaded); },
  });
  const shippedC = s2.snaps[4].ledger.shippedByBay.C;
  assert.equal(s2.sim.config.parcelCageCapacity, 1, "S2 override did not reach sim.config");
  assert(seenC.bayC > 0, "S2: bayC_overflow never non-zero");
  assert(seenC.truckC > 0, "S2: truckC_loaded never non-zero");
  assert(shippedC > 0, "S2: no pair shipped through Bay C");
  rows.push([s2.label, `max bayC_overflow=${seenC.bayC}, max truckC_loaded=${seenC.truckC}, shippedByBay.C=${shippedC}, Bay C cartons=${s2.sim.outbound.bayC.cartonsTotal}`]);
  stressEnds.push(s2);

  // S3 staffing changes mid-run: frozen trolleys stay counted; a station closed while busy hands its job back
  // Stations 2-4 close at the first tick after 30 min where one of them is busy, so the hand-back path runs
  // (before the picker cut, which freezes pickers 3-6 in the aisles and stalls the rest: a G1 run).
  const frozen = { trolley: 0, returnedJobs: 0, closedAt: null };
  const s3 = run(base, [4], {
    name: "S3 pickers 6->2->6, stations 4->1->4",
    events: [
      { atSec: 3600, fn: (sim) => sim.setPickerCount(2) },
      { atSec: 7200, fn: (sim) => sim.setPickerCount(6) },
      { atSec: 9000, fn: (sim) => sim.setPackStationCount(4) },
    ],
    onTick: (sim) => {
      frozen.trolley = Math.max(frozen.trolley, sim.pickers.slice(sim.pickerCount).reduce((n, p) => n + p.allocator.totalBoxes, 0));
      if (frozen.closedAt === null && sim.simTime >= 1800 && sim.simTime < 9000) {
        const busy = sim.packStations.slice(1, 4).filter((st) => st.activeJob).length;
        if (busy) {
          frozen.returnedJobs = busy;
          frozen.closedAt = sim.simTime;
          sim.setPackStationCount(1);
          assert(sim.packStations.every((st) => st.enabled || !st.activeJob), "S3: a closed station still holds a job");
        }
      }
    },
  });
  assert(frozen.returnedJobs > 0, "S3: no station was busy between 30 min and 2.5 h (the closed-while-busy path was not exercised)");
  rows.push([s3.label, `max pairs on frozen trolleys=${frozen.trolley}, busy stations closed at t=${frozen.closedAt.toFixed(0)} s: ${frozen.returnedJobs}, shipped=${s3.snaps[4].ledger.stages.shipped}`]);
  stressEnds.push(s3);

  // S5 orderProfile switch mid-run: orders keep their pinned channel; a channel left without a station is
  // drained by the stations that remain, so its queued pairs are not stranded.
  const s5 = run(base, [4], {
    name: "S5 orderProfile omnichannel->ecom->b2b_store",
    events: [
      { atSec: 3600, fn: (sim) => sim.setRealismConfig({ orderProfile: "ecom" }) },
      { atSec: 9000, fn: (sim) => sim.setRealismConfig({ orderProfile: "b2b_store" }) },
    ],
  });
  const ready5 = s5.snaps[4].over.packQueue;
  assert.equal(ready5, 0, `S5: ${ready5} ready (PICKED) pairs waited over ${DWELL_BOUND_SEC} s after the profile switches`);
  rows.push([s5.label, `b2b pairs shipped=${s5.snaps[4].ledger.shippedByBay.B}, ecom pairs shipped=${s5.snaps[4].ledger.shippedByBay.A}, ready pairs over bound=0`]);
  stressEnds.push(s5);

  // S6 the G1/G1b excuses cannot hide a conservation defect. A synthetic freeze (pickers, forklifts and
  // packing skip their step from 30 min on) makes G1 and G1b fire without touching movement/.
  // (a) 2 h: trolley pairs older than the bound are excused (the detectors and the excuse work).
  // (b) the same run, and once G1 and G1b are active, the order of a pair on a stalled picker's trolley
  //     (an excused stage) is marked SHIPPED: the old stranded-pair defect. F1 must still throw.
  const FROZEN = ["stepPickers", "stepForklifts", "stepPacking"];
  const freezeAt = { atSec: 1800, fn: (sim) => { for (const m of FROZEN) sim[m] = () => {}; } };
  const s6 = run(base, [2], { name: "S6a synthetic freeze from 1800 s", events: [freezeAt] });
  syntheticRuns.push(s6);
  const s6x = s6.snaps[2];
  assert(s6.g1 && s6.stalls.length > 0, "S6a: the synthetic freeze did not trigger G1 and G1b");
  assert(s6x.over.pickerTrolleys > 0 && s6x.overPost.pickerTrolleys === 0 && s6x.excused.size > 0, "S6a: frozen trolley pairs were not excused");
  let injected = null;
  assert.throws(() => run(base, [2], {
    name: "S6b synthetic freeze + order SHIPPED with pairs on a stalled trolley",
    events: [freezeAt],
    onTick: (sim, L, mv) => {
      if (injected || !mv.g1 || !mv.episodes.length) return;
      const p = sim.pickers.find((x) => mv.episodes.some((e) => e.agent === x.id) && x.allocator.totalBoxes > 0);
      const box = p && p.allocator.totes.flatMap((t) => t.boxes)[0];
      if (!box) return;
      injected = { order: box.orderId, picker: p.id, t: sim.simTime };
      sim.wms.salesOrders.get(String(box.orderId)).status = SO_STATUS.SHIPPED;
    },
  }), /^AssertionError.*F1 pair on a trolley/, "S6b: a SHIPPED order with pairs on a stalled trolley was not caught");
  assert(injected, "S6b: no defect was injected (no stalled picker with pairs aboard)");
  rows.push([s6.label, `G1 from ${s6.g1.at.toFixed(0)} s, G1b episodes=${s6.stalls.length}, trolley pairs over bound=${s6x.over.pickerTrolleys}, excused=${s6x.over.pickerTrolleys - s6x.overPost.pickerTrolleys}`]);
  rows.push(["S6b same + defect injected", `order ${injected.order} on ${injected.picker} set SHIPPED at t=${injected.t.toFixed(0)} s: F1 assertion thrown (excuses do not cover conservation)`]);

  // S4 reset after 30 min, then 30 min more: ledger state rebuilt and equal to a fresh sim's
  let atReset = null;
  const fresh = createSim(base);
  const freshLedger = JSON.stringify(unitLedger(fresh));
  const s4 = run(base, [1], {
    name: "S4 reset() at 30 min + 30 min",
    events: [{ atSec: 1800, fn: (sim) => { sim.reset(); atReset = unitLedger(sim); return "reset"; } }],
  });
  assert(atReset, "S4: reset event did not fire");
  // atReset is read inside the event, right after reset() and before the next step, so it must equal
  // the ledger of a sim that was constructed and never stepped.
  assert(JSON.stringify(atReset) === freshLedger, `S4: ledger state not rebuilt by reset()\nafter reset: ${JSON.stringify(atReset)}\nfresh:       ${freshLedger}`);
  for (let i = 0; i < 1800 / FIXED_DT; i++) fresh.step(FIXED_DT);
  const same30 = JSON.stringify(s4.snaps[1].ledger.stages) === JSON.stringify(unitLedger(fresh).stages);
  if (!same30) flag("S4", s4.label, "ledger 30 min after reset() differs from a fresh sim at 30 min (reset does not restore full state)");
  rows.push([s4.label, `ledger right after reset == fresh sim: yes; 30 min later == fresh sim at 30 min: ${same30 ? "yes" : "NO"}; shipped=${s4.snaps[1].ledger.stages.shipped}`]);

  console.log(`\nStress group PASS (hard assertions every tick, ${((Date.now() - t1) / 1000).toFixed(1)} s):`);
  for (const [l, d] of rows) console.log(`  ${l}: ${d}`);
  const sRows = stressEnds.flatMap((s) => dwellRowsFor(s, 4));
  table(`F3 dwell under stress (4 h)`, DWELL_COLS, sRows.length ? sRows : [["(none)", "", "", "", ""]]);
  allRuns.push(...stressEnds, s4);
}

// G1 movement gridlock: always printed, fatal only with --strict-movement (owner: movement layer).
const g1Rows = [];
for (const r of allRuns) {
  if (!r.g1) continue;
  const g = r.g1;
  const frozen = Object.entries(g.frozen).filter(([k, n]) => n > 0 && k !== "racks" && k !== "shipped").map(([k, n]) => `${k}=${n}`).join(" ");
  g1Rows.push([r.label, g.at.toFixed(0), g.detectedAt.toFixed(0), g.recoveredAt === null ? "never" : g.recoveredAt.toFixed(0), g.agents.join(" "), frozen]);
  flag("G1", r.label, `no picker or forklift progressed from t=${g.at.toFixed(0)} s (${g.recoveredAt === null ? "never recovered" : `recovered at ${g.recoveredAt.toFixed(0)} s`})`);
}
table(`G1 movement gridlock: no active picker or forklift made route progress for >= ${GRIDLOCK_SEC} s while one was in a motion phase (owner: movement; fatal only with --strict-movement)`,
  ["run", "last progress s", "detected s", "recovered s", "agents (phase(blockedReason))", "pairs per stage at the stop"],
  g1Rows.length ? g1Rows : [["(none)", "", "", "", "", ""]]);

// G1b / G1f stalls: one picker in a motion phase (G1b) or one active forklift (G1f) without route progress
// for >= GRIDLOCK_SEC of stall time (movementWatch: waiting that is not a long-occupancy wait). Always printed
// with durations, fatal only with --strict-movement. Every pair excused by G1 or G1b is listed below.
const dur = (e, r) => ((e.end === null ? r.endT : e.end) - e.at).toFixed(0);
const g1bRows = [];
for (const r of allRuns) for (const [kind, list] of [["G1b", r.stalls || []], ["G1f", r.flStalls || []]]) for (const e of list) {
  g1bRows.push([r.label, kind, e.agent, e.at.toFixed(0), e.end === null ? "never" : e.end.toFixed(0), dur(e, r), e.reason + (e.after ? `, after ${e.after}` : "")]);
  flag(kind, r.label, `${e.agent} made no route progress from t=${e.at.toFixed(0)} s for ${dur(e, r)} s (${e.end === null ? "never recovered" : `recovered at ${e.end.toFixed(0)} s`}; ${e.reason})`);
}
table(`G1b / G1f stall: one active picker in a motion phase (G1b) or one active forklift (G1f) made no route progress for >= ${GRIDLOCK_SEC} s that was not a long-occupancy wait (owner: movement; fatal only with --strict-movement)`,
  ["run", "kind", "agent", "stalled from s", "recovered s", "duration s", "blockedReason"], g1bRows.length ? g1bRows : [["(none)", "", "", "", "", "", ""]]);
// LO long-occupancy waits: queued (in arrival order) for an aisle in which a picker is working. Not a
// finding and excuses nothing; listed so long waits stay visible.
const loRows = [];
for (const r of allRuns) for (const e of r.occupancy || []) loRows.push([r.label, e.agent, e.at.toFixed(0), dur(e, r), e.aisle, e.occupant, e.reason]);
table(`LO long-occupancy waits (>= ${GRIDLOCK_SEC} s queued for an aisle a picker is working in; not findings, excuse nothing)`,
  ["run", "agent", "from s", "duration s", "aisle", "worked by", "blockedReason"], loRows.length ? loRows : [["(none)", "", "", "", "", "", ""]]);
const auditRows = [];
for (const r of [...allRuns, ...syntheticRuns]) for (const [h, s] of Object.entries(r.snaps)) {
  const win = (from, to) => `${from.toFixed(0)}-${to === null ? "end" : to.toFixed(0)}`;
  for (const [k, n] of s.excused || []) {
    const [agent, kind] = k.split("|");
    const eps = (r.stalls || []).filter((e) => e.agent === agent);
    const window = kind === "G1" ? win(r.g1.at, r.g1.recoveredAt) : eps.map((e) => win(e.at, e.end)).join(",");
    auditRows.push([r.label, `${h} h`, agent, kind, "pickerTrolleys", n, window, kind === "G1" ? "all agents" : eps.map((e) => e.reason).join(",")]);
  }
  for (const k of ["packQueueConsolidating", "receivingStaging"]) {
    const n = (s.over[k] || 0) - (s.overPost[k] || 0);
    if (n > 0) auditRows.push([r.label, `${h} h`, "all", "G1", k, n, win(r.g1.at, r.g1.recoveredAt), "all agents"]);
  }
}
table("Excused pairs (audit): every pair whose F3/F4 dwell was excused by G1 or G1b; all other findings stay hard on these runs",
  ["run", "when", "agent", "excuse", "stage", "pairs", "stall window s", "blockedReason"], auditRows.length ? auditRows : [["(none)", "", "", "", "", "", "", ""]]);

const byKind = {};
for (const f of flagged) { const k = f.split(" ")[0]; byKind[k] = (byKind[k] || 0) + 1; }
console.log(`\nFindings: ${flagged.length} flagged (${Object.entries(byKind).map(([k, n]) => `${k}: ${n}`).join(", ") || "none"})`);
const movement = (f) => /^G1[bf]? /.test(f);
const fatal = flagged.filter((f) => (movement(f) ? STRICT_MOVEMENT : STRICT));
if (fatal.length) {
  for (const f of fatal) console.error("  " + f);
  console.error(`${[STRICT && "--strict", STRICT_MOVEMENT && "--strict-movement"].filter(Boolean).join(" ") || "findings"}: ${fatal.length} fatal findings`);
  process.exit(1);
}
console.log(STRICT || STRICT_MOVEMENT ? `${[STRICT && "--strict", STRICT_MOVEMENT && "--strict-movement"].filter(Boolean).join(" ")}: no fatal findings` :
  "Findings are informational (--strict makes F3/F4 fatal, --strict-movement makes G1, G1b and G1f fatal).");
