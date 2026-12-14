#!/usr/bin/env node
// Headless high-speed runner for the unified WarehouseSim core (src/core/sim/WarehouseSim.js).
// Uses CAD-calibrated layoutData.js matching the browser 3D view bit-for-bit.
// Usage: node scripts/sim_headless.js [--hours 4 | --minutes 15] [--pickers 6] [--packers 4] [--forklifts 2] [--strategy CLASS-BASED] [--realism on|off] [--seed 9173] [--rng legacy|isolated] [--stock-seed N] [--json]
//        [--policy shipped|frozen-shortest] [--freeze-plan] [--fifo-batch]   (dispatch policy hook; omitted = shipped)

const { WarehouseSim, FIXED_DT, buildHeadlessLayout, attachPickTimeCollector } = require("../src/core/sim");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }

function arg(name, fallback) {
  const idx = process.argv.indexOf("--" + name);
  return idx >= 0 && process.argv[idx + 1] !== undefined ? process.argv[idx + 1] : fallback;
}

const hasFlag = (name) => process.argv.includes("--" + name);
const minutesArg = arg("minutes", null);
const hours = minutesArg !== null ? Number(minutesArg) / 60 : Math.max(0.05, Number(arg("hours", 4)));
const totalSeconds = minutesArg !== null ? Number(minutesArg) * 60 : hours * 3600;
const pickerCount = Math.max(1, Math.min(8, Number(arg("pickers", 6))));
const packStationCount = Math.max(1, Math.min(8, Number(arg("packers", 4))));
const forkliftCount = Math.max(1, Math.min(2, Number(arg("forklifts", 2))));
const strategy = String(arg("strategy", "CLASS-BASED")).toUpperCase();
const realismEnabled = String(arg("realism", "on")).toLowerCase() !== "off";
const seed = Number(arg("seed", 9173));
const jsonOnly = hasFlag("json");
const rngMode = arg("rng", null); // omitted: the sim's default random-stream mode
const stockSeed = arg("stock-seed", null); // omitted: the stock seed follows the run seed
const dispatch = {};
if (arg("policy", null) !== null) dispatch.dispatchPolicy = String(arg("policy"));
if (hasFlag("freeze-plan")) dispatch.freezePlan = true;
if (hasFlag("fifo-batch")) dispatch.fifoBatch = true;
const dt = FIXED_DT;

if (!data.strategies[strategy]) {
  console.error(`Unknown strategy "${strategy}". Available: ${Object.keys(data.strategies).join(", ")}`);
  process.exit(1);
}

const layout = buildHeadlessLayout(data, strategy, cad);

const t0 = Date.now();
const sim = new WarehouseSim({
  ...layout,
  refs: data.refs,
  demand,
  waves,
  skus,
  pickerCount,
  packStationCount,
  forkliftCount,
  realism: { enabled: realismEnabled, seed, ...(rngMode ? { rngMode } : {}), ...(stockSeed !== null ? { stockSeed: Number(stockSeed) } : {}), ...dispatch },
});

const pickCollector = attachPickTimeCollector(sim);

const steps = Math.round(totalSeconds / dt);
for (let i = 0; i < steps; i++) {
  sim.step(dt);
  sim.traffic.verifyInvariants();
}
const elapsedMs = Date.now() - t0;
const kpis = sim.getKpis();
kpis.pickTimeDistribution = pickCollector.summarize();
const assert = require("node:assert/strict");
assert.equal(sim.simTime, steps * dt);
assert.equal(kpis.completedTrips, sim.completedTrips);
assert(kpis.inventory.picked > 0 && kpis.productivity.linesPerHourPerPicker > 0);
assert(Number.isFinite(kpis.productivity.linesPerHourPerPicker));
assert(kpis.wms.ordersPacked <= kpis.wms.ordersPicked, "ordersPacked must not exceed ordersPicked");
assert(kpis.wms.ordersShipped <= kpis.wms.ordersPacked, "ordersShipped must not exceed ordersPacked");
if (hours >= 1) assert(kpis.completedTrips > 0);

if (jsonOnly) {
  console.log(JSON.stringify(kpis));
} else {
  console.log(`=== Headless WarehouseSim (${strategy}, ${hours.toFixed(2)}h, ${pickerCount}P + ${packStationCount}PK + ${forkliftCount}FL, realism=${realismEnabled ? "ON" : "OFF"}, seed=${seed}) ===`);
  console.log(`Wall time: ${elapsedMs} ms (${(totalSeconds / Math.max(0.001, elapsedMs / 1000)).toFixed(0)}x realtime)`);
  console.log(JSON.stringify(kpis, null, 2));
  console.log("Recent events (last 5):");
  for (const ev of sim.bus.recentEvents(5)) {
    console.log(`  [+${ev.simTime}s] (${ev.layer}) ${ev.type} ${ev.actorId}: ${ev.detail}`);
  }
}
