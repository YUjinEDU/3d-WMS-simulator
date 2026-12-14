// Dock-to-dock unit conservation: every pair of shoes is in exactly one named stage, or left through a
// named source/sink (src/core/sim/unitLedger.js). Observation only; this test never changes the sim.
//
// Hard assertions (always fatal), checked on EVERY tick (0.25 s; the ledger is O(stages + queue records)):
//   closure == 0, no stage or sink negative, shipped and every sink monotone non-decreasing, and three
//   identities against the sim's own counters (picked -> unloaded -> unitsPacked -> outbound) so a
//   leak after sortToOutbound cannot hide. Every 600 ticks and at the end the rack stage is also
//   cross-checked against a full cell scan.
// Findings (printed as tables; fatal only with --strict):
//   F1 units stranded in the pack queue / pack stations for orders the WMS already SHIPPED, split by
//      whether the order spans more than one wave. Main path: releaseNextWave registers expectedLines
//      wave by wave, so wave 1's lines alone take the SO to PICKED -> PACKED -> SHIPPED; a later wave's
//      lines join a SHIPPED SO and cmdCompleteBatch's `status === OPEN` guard never reopens it. Second
//      path through the same gate: pullNextPackingJob takes at most 3/6 boxes per job, the SO is PACKED
//      after the first job and ships by order id before the rest are packed.
//   F1b queued pairs behind OPEN orders with no pending or in-progress work (e.g. after a batch cancel)
//   F2 physical units shipped vs sum of WMS packedQty over SHIPPED orders, split into
//      (a) pairs packed after their order was SHIPPED (pack-verify refused, carton still sorted out) and
//      (b) pairs of SHIPPED orders still in outbound buffers, b = a - (physical - WMS) (exact identity)
//   F3 pairs that sat in one stage longer than DWELL_BOUND_SEC at end of run (pack queue: per order
//      record, aged from its first box, so an upper bound)
//   F4 stages whose end-of-run level grows between the 4 h and 8 h runs
//   F5 named sources/sinks that fired (pairs created or destroyed with no physical destination)
//   F6 WMS so.lines[].qtyPicked vs so.pickedQty
//
// Stress group (same hard assertions; CLASS-BASED, 6 pickers, seed 9173, realism on): batchCancelProb 0.3,
//   parcelCageCapacity 1 (Bay C must carry pairs), mid-run picker/pack-station count changes, and reset().
//
// Usage: node scripts/test_unit_conservation.js [--strict] [--quick]
//   --quick: 2 runs, no 8 h runs, no stress group (used by scripts/mutation/run_mutations.js).
const assert = require("node:assert/strict");
const { WarehouseSim, FIXED_DT, buildHeadlessLayout, unitLedger, LEDGER_STAGES, LEDGER_SINKS, SO_STATUS, TASK_STATUS, BATCH_STATUS } = require("../src/core/sim");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }

const STRICT = process.argv.includes("--strict");
const QUICK = process.argv.includes("--quick");
const DWELL_BOUND_SEC = 3600; // no pair should wait an hour in any single non-rack stage
const SCAN_EVERY = 600;
const layouts = {};

// Orders whose number appears in more than one wave of data/waves.json (F1 split). Wave 1's lines alone
// can take such an SO to PICKED -> PACKED -> SHIPPED (expectedLines is registered wave by wave in
// releaseNextWave); lines of a later wave then join a SHIPPED SO that nothing reopens.
const wavesPerOrder = new Map();
for (const w of waves) for (const [ord] of w[3]) {
  if (!wavesPerOrder.has(ord)) wavesPerOrder.set(ord, new Set());
  wavesPerOrder.get(ord).add(w[0]);
}
const isMultiWave = (id) => (wavesPerOrder.get(String(id))?.size || 0) > 1;

// overrides go into the realism config exactly as the constructor expects: realism: { enabled, seed, ...overrides }
function createSim({ strategy, pickerCount, realism, seed, overrides = {} }) {
  layouts[strategy] = layouts[strategy] || buildHeadlessLayout(data, strategy, cad);
  return new WarehouseSim({
    ...layouts[strategy], refs: data.refs, demand, waves, skus,
    pickerCount, packStationCount: 4, forkliftCount: 2,
    realism: { enabled: realism, seed, ...overrides },
  });
}

// F2(a): count pairs whose pack-verify is refused (test-side wrapper; the sim itself is unchanged).
function wrapPackVerify(sim) {
  const refused = { pairs: 0, nonShipped: 0 };
  const verify = sim.wms.cmdPackVerify.bind(sim.wms);
  sim.wms.cmdPackVerify = (packer, sup, args) => {
    const so = sim.wms.salesOrders.get(String(args.soId));
    const status = so && so.status;
    const r = verify(packer, sup, args);
    if (r && r.ok === false) { refused.pairs += args.count; if (status !== SO_STATUS.SHIPPED) refused.nonShipped += args.count; }
    return r;
  };
  sim.ledgerTestRefused = refused;
}

function checkTick(sim, L, prev, label, tick) {
  const where = `${label} tick ${tick} (t=${L.simTime}s)`;
  // Closure first: it is the primary assertion the ledger mutants must trip.
  if (L.closure !== 0) {
    assert.fail(`closure ${L.closure} at ${where}\n${JSON.stringify({ sources: L.sources, stages: L.stages, sinks: L.sinks })}` +
      (prev ? `\nprevious tick: ${JSON.stringify({ stages: prev.stages, sinks: prev.sinks })}` : ""));
  }
  const s = L.stages;
  const unitsPacked = sim.packStations.reduce((n, st) => n + st.unitsPacked, 0);
  const outbound = s.bayA_openCage + s.bayA_readyCages + s.bayB_openPallet + s.bayB_readyPallets + s.bayB_shuttle +
    s.bayC_overflow + s.truckA_loaded + s.truckB_loaded + s.truckC_loaded + s.shipped;
  assert.equal(sim.trueInventory.kpi.picked + L.sources.phantomPickOnEmptyCell,
    sim.totalUnloadedBoxes + s.pickerTrolleys + L.sinks.cancelledTrolleyCleared, `picked != unloaded + trolleys at ${where}`);
  assert.equal(sim.totalUnloadedBoxes, s.packQueue + s.packStations + unitsPacked + L.sinks.packQueueExceptionDropped,
    `unloaded != queue + stations + unitsPacked at ${where}`);
  assert.equal(unitsPacked, outbound, `unitsPacked != outbound buffers + trucks + shipped at ${where}`);
  if (tick % CARTON_CHECK_EVERY === 0) checkCartonIdentity(sim, where);
  for (const k of LEDGER_STAGES) assert(L.stages[k] >= 0, `stage ${k} negative (${L.stages[k]}) at ${where}`);
  for (const k of LEDGER_SINKS) assert(L.sinks[k] >= 0, `sink ${k} negative at ${where}`);
  if (prev) {
    assert(L.stages.shipped >= prev.stages.shipped, `shipped decreased at ${where}`);
    for (const k of LEDGER_SINKS) assert(L.sinks[k] >= prev.sinks[k], `sink ${k} decreased at ${where}`);
  }
}

// Every carton id sits in exactly one container (open/ready cage, open/wrapped pallet, shuttle, Bay C lot,
// truck load) or one departed-truck manifest, and every container in exactly one place.
const CARTON_CHECK_EVERY = 40; // 10 s; the walk is O(cartons shipped so far)
function* containersOf(sim) {
  const ob = sim.outbound;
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
  assert.equal(seenCarton.size, sim.packing.cartonsPacked, `cartons in containers/manifests != cartonsPacked at ${where}`);
}

// Runs one config, asserting every tick; returns ledger snapshots at each requested hour.
// events: [{ atSec, fn(sim) }] fired after the tick that reaches atSec (elapsed run time, not simTime,
// which restarts at 0 after reset()). fn returning "reset" restarts the monotone checks.
// onTick(sim, L) observes every tick after the hard assertions.
function run(cfg, hoursList, { name = null, events = [], onTick = null } = {}) {
  const sim = createSim(cfg);
  wrapPackVerify(sim);
  const label = name || `${cfg.strategy}/${cfg.pickerCount}P/realism=${cfg.realism ? "on" : "off"}/seed=${cfg.seed}`;
  const snaps = {};
  const maxH = Math.max(...hoursList);
  const steps = Math.round((maxH * 3600) / FIXED_DT);
  const pending = [...events].sort((a, b) => a.atSec - b.atSec);
  let prev = null;
  for (let i = 1; i <= steps; i++) {
    sim.step(FIXED_DT);
    while (pending.length && i * FIXED_DT >= pending[0].atSec) {
      if (pending.shift().fn(sim) === "reset") { wrapPackVerify(sim); prev = null; }
    }
    const scan = i % SCAN_EVERY === 0;
    const L = unitLedger(sim, { scanCells: scan });
    checkTick(sim, L, prev, label, i);
    if (onTick) onTick(sim, L);
    if (scan) assert.equal(L.rackCellSum, L.stages.racks, `rack levels != cell scan at ${label} tick ${i}`);
    prev = L;
    const h = (i * FIXED_DT) / 3600;
    if (hoursList.includes(h)) snaps[h] = { ledger: unitLedger(sim, { scanCells: true }), wms: wmsView(sim), over: overBound(sim) };
  }
  for (const s of Object.values(snaps)) assert.equal(s.ledger.rackCellSum, s.ledger.stages.racks);
  return { label, cfg, snaps, sim: name ? sim : null }; // keep only stress sims alive
}

// WMS-side numbers the findings compare against (read-only).
function wmsView(sim) {
  let packedShipped = 0, shippedOrders = 0, strandedQueue = 0, strandedStation = 0;
  let linePicked = 0, soPicked = 0;
  const strandedOrders = new Set();
  const shipped = (id) => { const so = sim.wms.salesOrders.get(String(id)); return so && so.status === SO_STATUS.SHIPPED; };
  for (const so of sim.wms.salesOrders.values()) {
    soPicked += so.pickedQty || 0;
    for (const ln of so.lines || []) linePicked += ln.qtyPicked || 0;
    if (so.status !== SO_STATUS.SHIPPED) continue;
    shippedOrders++;
    packedShipped += so.packedQty || 0;
  }
  let strandedMulti = 0, strandedSingle = 0;
  const strand = (id, n) => { strandedOrders.add(id); if (isMultiWave(id)) strandedMulti += n; else strandedSingle += n; };
  // F1b: OPEN orders with no pending or in-progress work: no PENDING pick task, no undispatched batch
  // stop, and not in an IN_PROGRESS batch (a trolley still out whose tasks are already PICKED).
  // Their queued pairs can never be packed: pullNextPackingJob only takes PICKED/PACKED orders.
  const queuedWork = new Set();
  for (const b of sim.pendingBatches) for (const s of b.stops) queuedWork.add(String(s.orderId));
  for (const b of sim.wms.pickBatches.values()) {
    if (b.status === BATCH_STATUS.IN_PROGRESS) for (const id of b.orderIds || []) queuedWork.add(String(id));
  }
  const orphanOpen = (id) => {
    const so = sim.wms.salesOrders.get(String(id));
    if (!so || so.status !== SO_STATUS.OPEN || queuedWork.has(String(id))) return false;
    return !so.taskIds.some((tid) => sim.wms.pickTasks.get(tid)?.status === TASK_STATUS.PENDING);
  };
  let orphanPairs = 0, orphanMulti = 0;
  const orphanOrders = new Set();
  for (const rec of [...sim.packing.ecomQueues.values(), ...sim.packing.b2bQueues.values()]) {
    if (rec.count > 0 && shipped(rec.orderId)) { strandedQueue += rec.count; strand(rec.orderId, rec.count); }
    if (rec.count > 0 && orphanOpen(rec.orderId)) {
      orphanPairs += rec.count; orphanOrders.add(rec.orderId);
      if (isMultiWave(rec.orderId)) orphanMulti += rec.count;
    }
  }
  for (const st of sim.packStations) {
    if (st.activeJob && shipped(st.activeJob.orderId)) { strandedStation += st.activeJob.count; strand(st.activeJob.orderId, st.activeJob.count); }
  }
  const ghostBoxes = sim.pickers.reduce((n, p, i) => n + Math.max(0, p.allocator.totalBoxes - sim.unitFlow.trolley[i].units), 0);
  return { refusedPairs: sim.ledgerTestRefused.pairs, refusedNonShipped: sim.ledgerTestRefused.nonShipped, packedShipped, shippedOrders, strandedQueue, strandedStation, strandedOrders: strandedOrders.size,
    strandedMulti, strandedSingle, orphanPairs, orphanMulti, orphanOrders: orphanOrders.size,
    batchCancels: sim.wms.metrics.batchCancels, cancelReturnedToRack: sim.unitFlow.cancelReturnedToRack, linePicked, soPicked, ghostBoxes };
}

// Pairs per stage that entered it more than DWELL_BOUND_SEC ago (read-only walk of sim state).
function overBound(sim) {
  const cut = sim.simTime - DWELL_BOUND_SEC;
  const uf = sim.unitFlow, ob = sim.outbound;
  const old = (slots) => slots.reduce((n, x) => n + (x.units > 0 && x.since !== null && x.since < cut ? x.units : 0), 0);
  const unitsOf = (c) => (c ? c.cartons.reduce((n, x) => n + x.units, 0) : 0);
  const oldC = (list) => list.reduce((n, c) => n + (c && c.cartons.length && c.enteredAt < cut ? unitsOf(c) : 0), 0);
  const oldLoad = (tr) => (tr.load && tr.load.enteredAt !== null && tr.load.enteredAt < cut ? tr.load.containers.reduce((n, c) => n + unitsOf(c), 0) : 0);
  return {
    receivingStaging: sim.stagingPallets.reduce((n, p) => n + (p.status !== "done" && p.arrivedAt < cut ? p.totalQty : 0), 0),
    pickerTrolleys: old(uf.trolley),
    packQueue: [...sim.packing.ecomQueues.values(), ...sim.packing.b2bQueues.values()].reduce((n, r) => n + (r.count > 0 && r.since < cut ? r.count : 0), 0),
    packStations: sim.packStations.reduce((n, st) => n + (st.activeJob && st.activeJob.since < cut ? st.activeJob.count : 0), 0),
    bayA_openCage: oldC([ob.bayA.openCage]), bayA_readyCages: oldC(ob.bayA.readyCages),
    bayB_openPallet: oldC([ob.bayB.openPallet]), bayB_readyPallets: oldC(ob.bayB.readyPallets), bayB_shuttle: oldC([ob.bayB.shuttle.load]),
    bayC_overflow: oldC([ob.bayC.lot]),
    truckA_loaded: oldLoad(ob.bayA.truck), truckB_loaded: oldLoad(ob.bayB.truck), truckC_loaded: oldLoad(ob.bayC.truck),
  };
}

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
console.log(`Hard assertions PASS: closure == 0, no negative stage, shipped/sinks monotone, picked/unloaded/packed identities on every tick of ${results.length} runs ` +
  `(4 h${QUICK ? "" : "; 8 h for 6P realism-on"}) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

// ---- Findings ----
const flagged = [];
const flag = (id, label, msg) => flagged.push(`${id} ${label}: ${msg}`);

const end4 = results.map((r) => ({ label: r.label, L: r.snaps[4].ledger, W: r.snaps[4].wms }));

table("Stage levels at 4 h (pairs)", ["run", "racks", "stag", "troll", "packQ", "packSt", "A.cage", "A.ready", "B.pal", "B.ready", "B.shut", "C.ovf", "trucks", "shipped"],
  end4.map(({ label, L }) => { const s = L.stages; return [label, s.racks, s.receivingStaging, s.pickerTrolleys, s.packQueue, s.packStations,
    s.bayA_openCage, s.bayA_readyCages, s.bayB_openPallet, s.bayB_readyPallets, s.bayB_shuttle, s.bayC_overflow,
    s.truckA_loaded + s.truckB_loaded + s.truckC_loaded, s.shipped]; }));

table("F1 stranded: pairs waiting to be packed for orders the WMS already marked SHIPPED (4 h), split by whether the order spans >1 wave in data/waves.json",
  ["run", "packQ", "stranded", "station", "orders", "% of packQ", "multi-wave", "single-wave"],
  end4.map(({ label, L, W }) => {
    const n = W.strandedQueue + W.strandedStation;
    if (n > 0) flag("F1", label, `${n} pairs of ${W.strandedOrders} SHIPPED orders still in pack queue/stations (${W.strandedMulti} multi-wave, ${W.strandedSingle} single-wave)`);
    return [label, L.stages.packQueue, W.strandedQueue, W.strandedStation, W.strandedOrders,
      L.stages.packQueue ? (100 * W.strandedQueue / L.stages.packQueue).toFixed(1) : "0.0", W.strandedMulti, W.strandedSingle];
  }));
const f1Multi = end4.reduce((n, e) => n + e.W.strandedMulti, 0), f1Single = end4.reduce((n, e) => n + e.W.strandedSingle, 0);
console.log(`  total over ${end4.length} runs: ${f1Multi} multi-wave, ${f1Single} single-wave (${(100 * f1Multi / Math.max(1, f1Multi + f1Single)).toFixed(1)}% multi-wave)`);

const f1bRows = (list) => list.map(({ label, L, W }) => {
  if (W.orphanPairs > 0) flag("F1b", label, `${W.orphanPairs} queued pairs behind ${W.orphanOrders} OPEN orders with no pending or in-progress work`);
  return [label, W.batchCancels, W.cancelReturnedToRack, L.stages.packQueue, W.orphanPairs, W.orphanOrders, W.orphanMulti];
});
const F1B_COLS = ["run", "batchCancels", "cancelReturnedToRack", "packQ", "OPEN-orphan pairs", "orders", "of which multi-wave"];
table("F1b orphaned OPEN: queued pairs whose SO is OPEN with no PENDING task, no IN_PROGRESS or undispatched batch (4 h)", F1B_COLS, f1bRows(end4));

table("F2 shipped: physical pairs (left building + on loaded trucks) vs WMS packedQty over SHIPPED orders (4 h)",
  ["run", "SHIPPED SOs", "WMS packedQty", "left bldg", "+on trucks", "phys - WMS", "(a) packed after SHIPPED", "(b) SHIPPED, still in buffers"],
  end4.map(({ label, L, W }) => {
    const s = L.stages;
    const phys = s.shipped + s.truckA_loaded + s.truckB_loaded + s.truckC_loaded;
    const buffers = s.bayA_openCage + s.bayA_readyCages + s.bayB_openPallet + s.bayB_readyPallets + s.bayB_shuttle + s.bayC_overflow;
    const a = W.refusedPairs;
    const b = a - (phys - W.packedShipped);
    assert.equal(W.refusedNonShipped, 0, `${label}: pack-verify refused for a non-SHIPPED order; F2 identity does not apply`);
    assert(b >= 0 && b <= buffers, `${label}: F2(b) = ${b} outside [0, outbound buffers ${buffers}]`);
    if (a) flag("F2", label, `(a) ${a} pairs packed and shipped after pack-verify was refused (order already SHIPPED)`);
    if (b) flag("F2", label, `(b) ${b} pairs of SHIPPED orders still in outbound buffers`);
    return [label, W.shippedOrders, W.packedShipped, s.shipped, phys, phys - W.packedShipped, a, b];
  }));

const dwellRows = [];
for (const r of results) {
  const { ledger: L, over } = r.snaps[4];
  for (const [k, age] of Object.entries(L.oldestAgeSec)) {
    if (age > DWELL_BOUND_SEC) {
      dwellRows.push([r.label, k, L.stages[k], over[k], age.toFixed(0), (age / 3600).toFixed(2)]);
      flag("F3", r.label, `${over[k]} pairs in ${k} older than ${DWELL_BOUND_SEC} s (oldest ${(age / 3600).toFixed(2)} h)`);
    }
  }
}
table(`F3 dwell: pairs older than ${DWELL_BOUND_SEC} s in one stage at end of 4 h run (pack queue aged per order record = upper bound)`,
  ["run", "stage", "stage pairs", "pairs > bound", "oldest s", "oldest h"], dwellRows.length ? dwellRows : [["(none)", "", "", "", "", ""]]);

const growthRows = [];
for (const r of results) {
  if (!r.snaps[8]) continue;
  const a = r.snaps[4].ledger.stages, b = r.snaps[8].ledger.stages;
  for (const k of LEDGER_STAGES) {
    if (k === "racks" || k === "shipped") continue;
    const d = b[k] - a[k];
    if (d <= 0) continue;
    growthRows.push([r.label, k, a[k], b[k], d]);
    flag("F4", r.label, `${k} grows ${a[k]} -> ${b[k]} pairs from 4 h to 8 h`);
  }
  const w4 = r.snaps[4].wms, w8 = r.snaps[8].wms;
  const st4 = w4.strandedQueue + w4.strandedStation, st8 = w8.strandedQueue + w8.strandedStation;
  growthRows.push([r.label, "(F1 stranded for SHIPPED SOs)", st4, st8, st8 - st4]);
}
if (!QUICK) table("F4 growth: stages whose level is higher at 8 h than at 4 h (one snapshot each; transient buffers can show up here)",
  ["run", "stage", "4 h", "8 h", "delta"], growthRows.length ? growthRows : [["(none)", "", "", "", ""]]);

table("F5 named sources/sinks and other cross-checks (4 h)",
  ["run", "phantomPick", "clampSrc", "putawayExcess", "packQDrop", "cancelCleared", "cancelToRack", "ghostBoxes"],
  end4.map(({ label, L, W }) => {
    const created = L.sources.phantomPickOnEmptyCell + L.sources.stagingClampCreated;
    const destroyed = L.sinks.putawayExcessDiscarded + L.sinks.packQueueExceptionDropped + L.sinks.cancelledTrolleyCleared;
    if (created) flag("F5", label, `${created} pairs created with no physical origin`);
    if (destroyed) flag("F5", label, `${destroyed} pairs destroyed with no physical destination`);
    if (W.ghostBoxes) flag("F5", label, `${W.ghostBoxes} tote boxes on trolleys with no pair behind them (after batch cancel)`);
    return [label, L.sources.phantomPickOnEmptyCell, L.sources.stagingClampCreated, L.sinks.putawayExcessDiscarded,
      L.sinks.packQueueExceptionDropped, L.sinks.cancelledTrolleyCleared, L.cancelReturnedToRack, W.ghostBoxes];
  }));

table("F6 WMS line-level pick record: sum so.lines[].qtyPicked vs sum so.pickedQty (4 h)",
  ["run", "lines.qtyPicked", "so.pickedQty"],
  end4.map(({ label, W }) => {
    if (W.linePicked !== W.soPicked) flag("F6", label, `so.lines[].qtyPicked sums to ${W.linePicked}, so.pickedQty to ${W.soPicked}`);
    return [label, W.linePicked, W.soPicked];
  }));

// ---- Stress group: edge paths the matrix only ever saw at 0 (hard assertions as above, every tick) ----
if (!QUICK) {
  const base = { strategy: "CLASS-BASED", pickerCount: 6, realism: true, seed: 9173 };
  const t1 = Date.now();
  const rows = [];

  // S1 batch cancels
  const s1 = run({ ...base, overrides: { batchCancelProb: 0.3 } }, [4], { name: "S1 batchCancelProb=0.3" });
  assert.equal(s1.sim.config.batchCancelProb, 0.3, "S1 override did not reach sim.config");
  assert(s1.sim.wms.metrics.batchCancels > 5, `S1 override had no effect: ${s1.sim.wms.metrics.batchCancels} cancels`);
  rows.push([s1.label, `batchCancels=${s1.sim.wms.metrics.batchCancels}, cancelReturnedToRack=${s1.snaps[4].ledger.cancelReturnedToRack}, ` +
    `cancelledTrolleyCleared=${s1.snaps[4].ledger.sinks.cancelledTrolleyCleared}, OPEN-orphan pairs=${s1.snaps[4].wms.orphanPairs}`]);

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

  // S3 staffing changes mid-run: frozen trolleys / stations must stay counted
  const frozen = { trolley: 0, station: 0 };
  const s3 = run(base, [4], {
    name: "S3 pickers 6->2->6, stations 4->1->4",
    events: [
      { atSec: 3600, fn: (sim) => sim.setPickerCount(2) },
      { atSec: 5400, fn: (sim) => sim.setPackStationCount(1) },
      { atSec: 7200, fn: (sim) => sim.setPickerCount(6) },
      { atSec: 9000, fn: (sim) => sim.setPackStationCount(4) },
    ],
    onTick: (sim) => {
      frozen.trolley = Math.max(frozen.trolley, sim.unitFlow.trolley.slice(sim.pickerCount).reduce((n, s) => n + s.units, 0));
      frozen.station = Math.max(frozen.station, sim.packStations.filter((st) => !st.enabled && st.activeJob).reduce((n, st) => n + st.activeJob.count, 0));
    },
  });
  rows.push([s3.label, `max pairs on frozen trolleys=${frozen.trolley}, max pairs in disabled stations=${frozen.station}, shipped=${s3.snaps[4].ledger.stages.shipped}`]);

  // S4 reset after 30 min, then 30 min more: unitFlow rebuilt and equal to a fresh sim's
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
  assert(JSON.stringify(atReset) === freshLedger, `S4: unitFlow not rebuilt by reset()\nafter reset: ${JSON.stringify(atReset)}\nfresh:       ${freshLedger}`);
  for (let i = 0; i < 1800 / FIXED_DT; i++) fresh.step(FIXED_DT);
  const same30 = JSON.stringify(s4.snaps[1].ledger.stages) === JSON.stringify(unitLedger(fresh).stages);
  if (!same30) flag("S4", s4.label, "ledger 30 min after reset() differs from a fresh sim at 30 min (reset does not restore full state)");
  rows.push([s4.label, `ledger right after reset == fresh sim: yes; 30 min later == fresh sim at 30 min: ${same30 ? "yes" : "NO"}; shipped=${s4.snaps[1].ledger.stages.shipped}`]);

  console.log(`\nStress group PASS (hard assertions every tick, ${((Date.now() - t1) / 1000).toFixed(1)} s):`);
  for (const [l, d] of rows) console.log(`  ${l}: ${d}`);
  table("F1b under stress S1 (batchCancelProb=0.3, 4 h)", F1B_COLS, f1bRows([{ label: s1.label, L: s1.snaps[4].ledger, W: s1.snaps[4].wms }]));
  const w1 = s1.snaps[4].wms;
  table("F1 under stress S1 (4 h)", ["run", "stranded", "multi-wave", "single-wave"], [[s1.label, w1.strandedQueue + w1.strandedStation, w1.strandedMulti, w1.strandedSingle]]);
}

const byKind = {};
for (const f of flagged) { const k = f.split(" ")[0]; byKind[k] = (byKind[k] || 0) + 1; }
console.log(`\nFindings: ${flagged.length} flagged (${Object.entries(byKind).map(([k, n]) => `${k}: ${n}`).join(", ") || "none"})`);
if (STRICT && flagged.length) {
  for (const f of flagged) console.error("  " + f);
  console.error(`--strict: ${flagged.length} findings`);
  process.exit(1);
}
console.log(STRICT ? "--strict: no findings" : "Findings are informational (run with --strict to make them fatal).");
