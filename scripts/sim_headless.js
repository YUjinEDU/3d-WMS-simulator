#!/usr/bin/env node
// Headless high-speed runner for the unified WarehouseSim core (src/core/sim/WarehouseSim.js).
// Usage: node scripts/sim_headless.js [--hours 4] [--pickers 6] [--forklifts 2] [--strategy CLASS-BASED] [--realism on|off] [--seed 9173]

const { WarehouseSim } = require("../src/core/sim");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");

function arg(name, fallback) {
  const idx = process.argv.indexOf("--" + name);
  return idx >= 0 && process.argv[idx + 1] !== undefined ? process.argv[idx + 1] : fallback;
}

const hours = Math.max(0.25, Number(arg("hours", 4)));
const pickerCount = Math.max(1, Math.min(8, Number(arg("pickers", 6))));
const forkliftCount = Math.max(1, Math.min(2, Number(arg("forklifts", 2))));
const strategy = String(arg("strategy", "CLASS-BASED")).toUpperCase();
const realismEnabled = String(arg("realism", "on")).toLowerCase() !== "off";
const seed = Number(arg("seed", 9173));
const dt = 0.25;

if (!data.strategies[strategy]) {
  console.error(`Unknown strategy "${strategy}". Available: ${Object.keys(data.strategies).join(", ")}`);
  process.exit(1);
}

// Build CAD-calibrated layout transform & enriched locations (matching layout.js)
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
  cells: data.strategies[strategy][l.id].cells,
  sx: T.x(l.x),
  sz: T.z(l.y),
  aisleY: aisleYs.reduce((b, y) => (Math.abs(y - l.y) < Math.abs(b - l.y) ? y : b), aisleYs[0]),
  slotY: l.level === 1 ? 0.65 : 1.75,
}));
const rightSouthZ = Math.max(...locs.filter((l) => l.sx > io.x).map((l) => l.sz)) + 0.8;
const zone = { x0: io.x + 1.8, x1: io.x + 10.5, z0: Math.max(io.z, rightSouthZ) + 1.6, z1: Math.max(io.z, rightSouthZ) + 7.6 };
const bounds = { west: T.x(Math.min(...xs)) - 3, east: T.x(Math.max(...xs)) + 18, north: T.z(Math.max(...ys)) - 4, south: T.z(Math.min(...ys)) + 10 };

const t0 = Date.now();
const sim = new WarehouseSim({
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
  realism: { enabled: realismEnabled, seed },
});

const steps = Math.floor((hours * 3600) / dt);
for (let i = 0; i < steps; i++) {
  sim.step(dt);
  sim.traffic.verifyInvariants();
}
const elapsedMs = Date.now() - t0;
const kpis = sim.getKpis();
const assert = require("node:assert/strict");
assert.equal(sim.simTime, steps * dt);
assert.equal(kpis.completedTrips, sim.completedTrips);
assert(kpis.inventory.picked > 0 && kpis.productivity.linesPerHourPerPicker > 0);
assert(Number.isFinite(kpis.productivity.linesPerHourPerPicker));
if (hours >= 1) assert(kpis.completedTrips > 0);

console.log(`=== Headless WarehouseSim (${strategy}, ${hours}h, ${pickerCount}P + ${forkliftCount}FL, realism=${realismEnabled ? "ON" : "OFF"}, seed=${seed}) ===`);
console.log(`Wall time: ${elapsedMs} ms (${((hours * 3600) / Math.max(0.001, elapsedMs / 1000)).toFixed(0)}x realtime)`);
console.log(JSON.stringify(kpis, null, 2));
console.log("Recent events (last 5):");
for (const ev of sim.bus.recentEvents(5)) {
  console.log(`  [+${ev.simTime}s] (${ev.layer}) ${ev.type} ${ev.actorId}: ${ev.detail}`);
}
