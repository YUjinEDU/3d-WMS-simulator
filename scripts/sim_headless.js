#!/usr/bin/env node
// Headless high-speed runner for the unified WarehouseSim core (src/core/sim/WarehouseSim.js).
// Uses CAD-calibrated layoutData.js matching the browser 3D view bit-for-bit.
// Usage: node scripts/sim_headless.js [--hours 4 | --minutes 15] [--pickers 6] [--packers 4] [--forklifts 2] [--strategy CLASS-BASED] [--realism on|off] [--seed 9173] [--rng legacy|isolated] [--stock-seed N] [--json]
//        [--policy shipped|frozen-shortest] [--freeze-plan] [--fifo-batch]   (dispatch policy hook; omitted = shipped)
//        [--rule packRule=due-first,...]   (work rules, docs/work-rules-ko.md)

const { WarehouseSim, FIXED_DT, buildHeadlessLayout, attachPickTimeCollector } = require("../src/core/sim");
const { profiles, engineOptions, range } = require("../src/core/session/scenario");
const defaults = profiles.headless;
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
const hours = minutesArg !== null ? Number(minutesArg) / 60 : Number(arg("hours", defaults.hours));
range("hours", hours, FIXED_DT / 3600, Number.MAX_SAFE_INTEGER / 3600, false);
const totalSeconds = minutesArg !== null ? Number(minutesArg) * 60 : hours * 3600;
const pickerCount = Number(arg("pickers", defaults.pickers));
const packStationCount = Number(arg("packers", defaults.packers));
const forkliftCount = Number(arg("forklifts", defaults.forklifts));
const strategy = String(arg("strategy", defaults.strategy)).toUpperCase();
const realismFlag = String(arg("realism", "on")).toLowerCase();
if (!["on","off"].includes(realismFlag)) throw Error("--realism on|off");
const realismEnabled = realismFlag === "on";
const seed = Number(arg("seed", 9173));
const jsonOnly = hasFlag("json");
const rngMode = arg("rng", null); // omitted: the sim's default random-stream mode
const stockSeed = arg("stock-seed", null); // omitted: the stock seed follows the run seed
const dispatch = {};
if (arg("policy", null) !== null) dispatch.dispatchPolicy = String(arg("policy"));
if (hasFlag("freeze-plan")) dispatch.freezePlan = true;
if (hasFlag("fifo-batch")) dispatch.fifoBatch = true;
// --rule packRule=due-first,countRule=busy-first (docs/work-rules-ko.md)
const workRules = Object.fromEntries(String(arg("rule", "")).split(",").filter(Boolean).map((r) => r.split("=")));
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
  ...engineOptions({strategy, pickers:pickerCount, packers:packStationCount, forklifts:forkliftCount,
    seed, stockSeed:stockSeed === null ? seed : Number(stockSeed), rngMode:rngMode ?? "isolated",
    dispatchPolicy: dispatch.dispatchPolicy ?? "shipped", freezePlan: !!dispatch.freezePlan,
    fifoBatch: !!dispatch.fifoBatch, settings: {enabled:realismEnabled, facePolicy:arg("face-policy","original"), ...workRules}}),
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
if (hours >= 1) assert(kpis.inventory.picked > 0 && kpis.productivity.linesPerHourPerPicker > 0);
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
