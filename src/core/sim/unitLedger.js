// Dock-to-dock unit conservation ledger (pure: no three.js, no DOM, no rng, never mutates the sim).
// Answers "where is every pair of shoes?" for a WarehouseSim at any tick:
//
//   initialStock + received + sources == sum(stages) + sum(sinks)      closure = left - right = 0
//
// Every stage is read from physical state: rack levels, the staging bin, tote boxes, consolidation
// records, active pack jobs, the outbound handling units (cartons in cages, pallets, lots, truck loads)
// and the shipped manifests, plus three named exception holds. Sources are event counters in
// sim.unitFlow. There are no sinks: no path deletes a pair. A pair is counted in exactly one stage.
// docs/architecture.md ("Unit ledger") lists where each transition happens.

const STAGES = [
  "racks", // trueInventory.levels (all 4 levels, face + reserve)
  "receivingStaging", // sim.stagingUnits
  "pickerTrolleys", // tote boxes on any of the 8 pickers (active or not)
  "cancelReturnHold", // batch-cancelled pairs whose SKU had no rack room (sim.holds)
  "packQueue", // consolidation: packing.ecomQueues + b2bQueues record counts
  "exceptionHold", // pack-queue exceptions and refused cartons (sim.holds)
  "packStations", // activeJob.count over all stations (enabled or not)
  "bayA_openCage",
  "bayA_readyCages",
  "bayB_openPallet", // includes a pallet that is being wrapped
  "bayB_readyPallets", // wrapped, waiting for the shuttle
  "bayB_shuttle",
  "bayC_overflow",
  "truckA_loaded", // on a docked or departing truck (the order ships when its last carton departs)
  "truckB_loaded",
  "truckC_loaded",
  "shipped", // left the building (manifests of departed trucks)
  "receivingHold", // putaway excess that did not fit its cell (sim.holds)
];
// Only in the handled packing flow (subsystems/packers.js), so the ledger of the default flow keeps its keys.
const HANDLED_STAGES = ["packedAtStation", "packerCarts"];
// Only in the flow "line" (subsystems/line.js, dockWork.js), beside those two. dockMoving: in the hands of a dock worker,
// in a cage on its way or on the pallet jack.
const LINE_STAGES = ["takeAwayLine", "buildArea", "dockLanes", "dockMoving"];
// Only with the setting scanRule "physical" (subsystems/scanning.js).
const SCAN_STAGES = ["pickerHands"]; // out of the cell, not yet in the tote
const SOURCES = ["initialStock", "received", "phantomPickOnEmptyCell"];
const SINKS = [];

const sumUnits = (entries) => entries.reduce((n, s) => n + s.units, 0);
const minSince = (list) => {
  let m = null;
  for (const t of list) if (t !== null && t !== undefined && (m === null || t < m)) m = t;
  return m;
};

// ages: false leaves out oldestAgeSec (the entry time of the oldest pair per stage), for a caller that checks the
// ledger every tick and never reads the ages (scripts/test_unit_conservation.js); everything else is the same.
function unitLedger(sim, { scanCells = false, ages = true } = {}) {
  const uf = sim.unitFlow;
  const pk = sim.packing;
  const ob = sim.outbound;
  const queueRecs = [...pk.ecomQueues.values(), ...pk.b2bQueues.values()];
  const jobs = sim.packStations.map((st) => st.activeJob).filter(Boolean);
  const toteBoxes = [];
  for (const p of sim.pickers) for (const t of p.allocator.totes) for (const b of t.boxes) toteBoxes.push(b);
  const H = sim.holds;
  // Downstream of the pack station every stage is read from the handling-unit entities.
  const unitsOf = (c) => (c ? c.cartons.reduce((n, x) => n + x.units, 0) : 0);
  const loadUnits = (tr) => (tr.load ? tr.load.containers.reduce((n, c) => n + unitsOf(c), 0) : 0);
  const shippedByBay = { A: 0, B: 0, C: 0 };
  for (const m of ob.manifests) for (const c of m.containers) shippedByBay[m.bay] += unitsOf(c);

  const stages = {
    racks: sim.trueInventory.levels.reduce((n, l) => n + l.qty, 0),
    receivingStaging: sim.stagingUnits,
    pickerTrolleys: toteBoxes.length,
    cancelReturnHold: sumUnits(H.cancelReturnHold),
    packQueue: queueRecs.reduce((n, r) => n + r.count, 0),
    exceptionHold: sumUnits(H.exceptionHold),
    packStations: jobs.reduce((n, j) => n + j.count, 0),
    bayA_openCage: unitsOf(ob.bayA.openCage),
    bayA_readyCages: ob.bayA.readyCages.reduce((n, c) => n + unitsOf(c), 0),
    bayB_openPallet: unitsOf(ob.bayB.openPallet) + unitsOf(ob.bayB.wrapPallet),
    bayB_readyPallets: ob.bayB.readyPallets.reduce((n, c) => n + unitsOf(c), 0),
    bayB_shuttle: unitsOf(ob.bayB.shuttle.load),
    bayC_overflow: unitsOf(ob.bayC.lot),
    truckA_loaded: loadUnits(ob.bayA.truck),
    truckB_loaded: loadUnits(ob.bayB.truck),
    truckC_loaded: loadUnits(ob.bayC.truck),
    shipped: shippedByBay.A + shippedByBay.B + shippedByBay.C,
    receivingHold: sumUnits(H.receivingHold),
  };
  const handled = sim.traffic.packLine !== undefined;
  if (handled) {
    stages.packedAtStation = sim.packStations.reduce((n, s) => n + sumUnits(s.outgoing), 0);
    stages.packerCarts = sim.packStations.reduce((n, s) => n + sumUnits(s.packer.load), 0);
  }
  const line = sim.line;
  if (line) {
    stages.takeAwayLine = line.belt.items.reduce((n, o) => n + o.carton.units, 0);
    stages.buildArea = line.places.reduce((n, p) => n + unitsOf(p.container), 0);
    stages.dockLanes = [...line.lanes.B, ...line.lanes.C].reduce((n, s) => n + unitsOf(s.container), 0);
    stages.dockMoving = movingUnits(line).reduce((n, c) => n + unitsOf(c), 0);
  }
  const scans = sim.pda !== undefined;
  if (scans) stages.pickerHands = sim.pickers.filter((p) => p.held).length;
  if (sim.config.liftRule === "two-stop") stages.forkliftCases = sim.forklifts.reduce((n,f)=>n+(f.rackCargo?.pairs || 0),0);
  const sources = {
    initialStock: uf.initialStock,
    received: uf.received,
    phantomPickOnEmptyCell: uf.sources.phantomPickOnEmptyCell,
  };
  const sinks = {};

  const inTotal = SOURCES.reduce((n, k) => n + sources[k], 0);
  const stageTotal = STAGES.reduce((n, k) => n + stages[k], 0) + (handled ? HANDLED_STAGES.reduce((n, k) => n + stages[k], 0) : 0) +
    (line ? LINE_STAGES.reduce((n, k) => n + stages[k], 0) : 0) +
    (scans ? SCAN_STAGES.reduce((n, k) => n + stages[k], 0) : 0) + (stages.forkliftCases || 0);
  const sinkTotal = SINKS.reduce((n, k) => n + sinks[k], 0);

  const out = {
    simTime: +sim.simTime.toFixed(2),
    closure: inTotal - stageTotal - sinkTotal,
    sources,
    stages,
    sinks,
    shippedByBay,
    cancelReturnedToRack: uf.cancelReturnedToRack,
    cancelReturnedPhantom: uf.cancelReturnedPhantom,
  };
  if (ages) out.oldestAgeSec = oldestAges(sim, stages, toteBoxes, H, queueRecs, jobs, ob);
  // O(cells) cross-check: rack levels must equal the sum over every cell.
  if (scanCells) {
    let cells = 0;
    for (const list of sim.trueInventory.locations.values()) for (const c of list) cells += c.qty;
    out.rackCellSum = cells;
  }
  return out;
}

// What the dock workers have in their hands or on wheels, as containers.
function movingUnits({ workers, jack }) {
  const out = jack.load ? [jack.load] : [];
  for (const w of workers) {
    if (w.carton) out.push({ cartons: [w.carton], enteredAt: w.carton.packedAt });
    if (w.rig && w.rig !== jack && w.rig.load) out.push(w.rig.load);
  }
  return out;
}

// Entry time of the oldest pair still in each stage (racks and shipped have none), as its age in seconds.
function oldestAges(sim, stages, toteBoxes, H, queueRecs, jobs, ob) {
  const stagingSince = minSince(sim.stagingPallets.filter((p) => p.status !== "done").map((p) => p.arrivedAt));
  const entered = (list) => minSince(list.filter((c) => c && c.cartons.length).map((c) => c.enteredAt));
  const since = {
    receivingStaging: stages.receivingStaging > 0 ? stagingSince : null,
    pickerTrolleys: minSince(toteBoxes.map((b) => b.pickedAt)),
    cancelReturnHold: minSince(H.cancelReturnHold.map((e) => e.since)),
    exceptionHold: minSince(H.exceptionHold.map((e) => e.since)),
    receivingHold: minSince(H.receivingHold.map((e) => e.since)),
    packQueue: minSince(queueRecs.filter((r) => r.count > 0).map((r) => r.since)),
    packStations: minSince(jobs.map((j) => j.since)),
    bayA_openCage: entered([ob.bayA.openCage]),
    bayA_readyCages: entered(ob.bayA.readyCages),
    bayB_openPallet: entered([ob.bayB.openPallet, ob.bayB.wrapPallet]),
    bayB_readyPallets: entered(ob.bayB.readyPallets),
    bayB_shuttle: entered([ob.bayB.shuttle.load]),
    bayC_overflow: entered([ob.bayC.lot]),
    truckA_loaded: stages.truckA_loaded > 0 ? ob.bayA.truck.load.enteredAt : null,
    truckB_loaded: stages.truckB_loaded > 0 ? ob.bayB.truck.load.enteredAt : null,
    truckC_loaded: stages.truckC_loaded > 0 ? ob.bayC.truck.load.enteredAt : null,
  };
  if (stages.packerCarts !== undefined) {
    since.packedAtStation = minSince(sim.packStations.flatMap((s) => s.outgoing.map((c) => c.packedAt)));
    since.packerCarts = minSince(sim.packStations.flatMap((s) => s.packer.load.map((c) => c.packedAt)));
  }
  if (sim.line) {
    const { belt, places, lanes } = sim.line;
    since.takeAwayLine = minSince(belt.items.map((o) => o.carton.packedAt));
    since.buildArea = entered(places.map((p) => p.container));
    since.dockLanes = entered([...lanes.B, ...lanes.C].map((s) => s.container));
    since.dockMoving = entered(movingUnits(sim.line));
  }
  const oldestAgeSec = {};
  if (stages.forkliftCases !== undefined) since.forkliftCases = minSince(sim.forklifts.filter(f=>f.rackCargo).map(f=>f.rackCargo.since));
  for (const [k, t] of Object.entries(since)) oldestAgeSec[k] = t === null ? 0 : +(sim.simTime - t).toFixed(1);
  return oldestAgeSec;
}

module.exports = { unitLedger, STAGES, SOURCES, SINKS };
