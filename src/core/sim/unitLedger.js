// Dock-to-dock unit conservation ledger (pure: no three.js, no DOM, no rng, never mutates the sim).
// Answers "where is every pair of shoes?" for a WarehouseSim at any tick:
//
//   initialStock + received + sources == sum(stages) + sum(sinks)      closure = left - right = 0
//
// Stages are read from physical state (rack levels, staging bin, totes, queue records, active jobs,
// outbound unit slots); sources and sinks are event counters in sim.unitFlow. A pair is counted in
// exactly one stage. Units on an outbound truck move to "shipped" when the truck reaches "away".
// docs/architecture.md ("Unit ledger") lists where each transition is counted.

const STAGES = [
  "racks", // trueInventory.levels (all 4 levels, face + reserve)
  "receivingStaging", // sim.stagingUnits
  "pickerTrolleys", // pairs in totes on any of the 8 pickers (active or not)
  "packQueue", // packing.ecomQueues + b2bQueues record counts
  "packStations", // activeJob.count over all stations (enabled or not)
  "bayA_openCage",
  "bayA_readyCages",
  "bayB_openPallet", // includes a pallet that is being wrapped
  "bayB_readyPallets", // wrapped, waiting for the shuttle
  "bayB_shuttle",
  "bayC_overflow",
  "truckA_loaded", // on a docked or departing truck (WMS already SHIPPED at load time)
  "truckB_loaded",
  "truckC_loaded",
  "shipped", // left the building
];
const SOURCES = ["initialStock", "received", "phantomPickOnEmptyCell", "stagingClampCreated"];
const SINKS = ["putawayExcessDiscarded", "packQueueExceptionDropped", "cancelledTrolleyCleared"];

const sumUnits = (slots) => slots.reduce((n, s) => n + s.units, 0);
const minSince = (list) => {
  let m = null;
  for (const t of list) if (t !== null && t !== undefined && (m === null || t < m)) m = t;
  return m;
};

function unitLedger(sim, { scanCells = false } = {}) {
  const uf = sim.unitFlow;
  const pk = sim.packing;
  const queueRecs = [...pk.ecomQueues.values(), ...pk.b2bQueues.values()];
  const jobs = sim.packStations.map((st) => st.activeJob).filter(Boolean);

  const stages = {
    racks: sim.trueInventory.levels.reduce((n, l) => n + l.qty, 0),
    receivingStaging: sim.stagingUnits,
    pickerTrolleys: sumUnits(uf.trolley),
    packQueue: queueRecs.reduce((n, r) => n + r.count, 0),
    packStations: jobs.reduce((n, j) => n + j.count, 0),
    bayA_openCage: uf.cageA.units,
    bayA_readyCages: sumUnits(uf.readyCagesA),
    bayB_openPallet: uf.palletB.units,
    bayB_readyPallets: sumUnits(uf.readyPalletsB),
    bayB_shuttle: uf.shuttleB.units,
    bayC_overflow: uf.bayC.units,
    truckA_loaded: uf.trucks.A.units,
    truckB_loaded: uf.trucks.B.units,
    truckC_loaded: uf.trucks.C.units,
    shipped: uf.shipped,
  };
  const sources = {
    initialStock: uf.initialStock,
    received: uf.received,
    phantomPickOnEmptyCell: uf.sources.phantomPickOnEmptyCell,
    stagingClampCreated: uf.sources.stagingClampCreated,
  };
  const sinks = { ...uf.sinks };

  const inTotal = SOURCES.reduce((n, k) => n + sources[k], 0);
  const stageTotal = STAGES.reduce((n, k) => n + stages[k], 0);
  const sinkTotal = SINKS.reduce((n, k) => n + sinks[k], 0);

  // Entry time of the oldest pair still in each stage (racks and shipped have none).
  const stagingSince = minSince(sim.stagingPallets.filter((p) => p.status !== "done").map((p) => p.arrivedAt));
  const since = {
    receivingStaging: stages.receivingStaging > 0 ? stagingSince : null,
    pickerTrolleys: minSince(uf.trolley.filter((s) => s.units > 0).map((s) => s.since)),
    packQueue: minSince(queueRecs.filter((r) => r.count > 0).map((r) => r.since)),
    packStations: minSince(jobs.map((j) => j.since)),
    bayA_openCage: uf.cageA.units > 0 ? uf.cageA.since : null,
    bayA_readyCages: minSince(uf.readyCagesA.filter((s) => s.units > 0).map((s) => s.since)),
    bayB_openPallet: uf.palletB.units > 0 ? uf.palletB.since : null,
    bayB_readyPallets: minSince(uf.readyPalletsB.filter((s) => s.units > 0).map((s) => s.since)),
    bayB_shuttle: uf.shuttleB.units > 0 ? uf.shuttleB.since : null,
    bayC_overflow: uf.bayC.units > 0 ? uf.bayC.since : null,
    truckA_loaded: uf.trucks.A.units > 0 ? uf.trucks.A.since : null,
    truckB_loaded: uf.trucks.B.units > 0 ? uf.trucks.B.since : null,
    truckC_loaded: uf.trucks.C.units > 0 ? uf.trucks.C.since : null,
  };
  const oldestAgeSec = {};
  for (const [k, t] of Object.entries(since)) oldestAgeSec[k] = t === null ? 0 : +(sim.simTime - t).toFixed(1);

  const out = {
    simTime: +sim.simTime.toFixed(2),
    closure: inTotal - stageTotal - sinkTotal,
    sources,
    stages,
    sinks,
    shippedByBay: { ...uf.shippedByBay },
    cancelReturnedToRack: uf.cancelReturnedToRack,
    oldestAgeSec,
  };
  // O(cells) cross-check: rack levels must equal the sum over every cell.
  if (scanCells) {
    let cells = 0;
    for (const list of sim.trueInventory.locations.values()) for (const c of list) cells += c.qty;
    out.rackCellSum = cells;
  }
  return out;
}

module.exports = { unitLedger, STAGES, SOURCES, SINKS };
