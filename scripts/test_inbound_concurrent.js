// Picking continues during inbound (decided 2026-12-15). Over a 4 h CLASS-BASED run (the slotting that needs
// receipts; RANDOM has none in 4 h) at 4 and 8 pickers:
//   1. no picker stands idle with work pending (a released trip, or a wave still to release) while an inbound
//      truck is at the dock or pallets wait in Receiving Staging, beyond the one tick a picker that has just
//      finished a trip waits for the next dispatch pass (dispatch runs before pickers in step());
//   2. total picker idle time (shift time with no trip, no break, no wait) is under 2% of shift time;
//   3. the run actually exercises the case: inbound is active for part of it and put-aways complete.
const assert = require("node:assert/strict");
const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../src/core/sim");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }

const SIM_SECONDS = 4 * 3600;
const layout = buildHeadlessLayout(data, "CLASS-BASED", cad);

function run(pickerCount, seed = 9173) {
  const sim = new WarehouseSim({
    ...layout, refs: data.refs, demand, waves, skus,
    pickerCount, packStationCount: 4, forkliftCount: 2,
    realism: { enabled: true, seed },
  });
  const idleTicks = new Map(); // picker id -> consecutive ticks idle with work pending during inbound
  let inboundTicks = 0, worst = null;
  for (let tick = 0, steps = Math.round(SIM_SECONDS / FIXED_DT); tick < steps; tick++) {
    sim.step(FIXED_DT);
    const inbound = sim.inboundTruck.state !== "away" || sim.stagingPallets.some((p) => p.status !== "done");
    if (inbound) inboundTicks++;
    const workPending = sim.pendingBatches.length > 0 || (sim.config.autoRelease && sim.waveCursor < sim.waves.length);
    for (let i = 0; i < pickerCount; i++) {
      const p = sim.pickers[i];
      const idle = !p.active && (p.phase === "idle" || p.phase === "off_shift");
      const n = inbound && workPending && idle ? (idleTicks.get(p.id) || 0) + 1 : 0;
      idleTicks.set(p.id, n);
      if (n > 1 && !worst) worst = { id: p.id, t: sim.simTime, truck: sim.inboundTruck.state, batches: sim.pendingBatches.length };
    }
  }
  assert(!worst,
    `${pickerCount}P seed ${seed}: picker ${worst && worst.id} idle with work pending during inbound at t=${worst && worst.t}s ` +
    `(truck ${worst && worst.truck}, ${worst && worst.batches} released trips)`);
  const ts = sim.timeSplit;
  const shiftSec = sim.simTime * pickerCount;
  const idlePct = 100 - (100 * (ts.travel + ts.search + ts.pick + ts.setup + ts.other + ts.wait + ts.breakTime)) / shiftSec;
  const k = sim.getKpis();
  assert(inboundTicks > 0 && k.inbound.putawaysCompleted > 0,
    `${pickerCount}P: the run must exercise inbound (inbound ticks ${inboundTicks}, put-aways ${k.inbound.putawaysCompleted})`);
  assert(idlePct < 2, `${pickerCount}P seed ${seed}: picker idle ${idlePct.toFixed(2)}% of shift time, expected < 2%`);
  console.log(
    `${pickerCount}P CLASS-BASED 4h seed ${seed}: idle ${idlePct.toFixed(2)}% of shift, inbound active ${((100 * inboundTicks * FIXED_DT) / sim.simTime).toFixed(1)}% of run, ` +
    `receipts ${k.inventory.receipts}, put-aways ${k.inbound.putawaysCompleted} (d2s ${k.inbound.dockToStockAvg}s), short ${k.inventory.short}, picked ${k.inventory.picked}`,
  );
}

for (const P of [4, 8]) run(P);
console.log("Inbound concurrency: picking continues during inbound at 4 and 8 pickers");
