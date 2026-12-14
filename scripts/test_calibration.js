// Calibration wiring test: each sourced parameter in PARAMETER_SPECS that drives a process must
// actually set that process's pace in the sim (no stale hard-coded constant shadowing it).
// One 4 h, 3-picker run (seed 9173) observes forklift speed, inbound unload pace, pallet wrap,
// trailer loading and rest breaks; two constructor checks cover crowd slowdown and pack stations.
const assert = require("node:assert/strict");
const { WarehouseSim, FIXED_DT, buildHeadlessLayout, buildDefaultParams } = require("../src/core/sim");
const { crowdSlowdown } = require("../src/core/sim/parameters");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }

const layout = buildHeadlessLayout(data, "CLASS-BASED", cad);
const make = (opts = {}, realism = {}) => new WarehouseSim({
  ...layout, refs: data.refs, demand, waves, skus,
  pickerCount: 3, forkliftCount: 2, ...opts,
  realism: { enabled: true, seed: 9173, ...realism },
});
const P = buildDefaultParams();
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

const sim = make({ packStationCount: 4 });
const fork = { max: 0 };
const unloadGaps = [];
const wraps = [];
let fullWraps = 0;
const loadDwell = [];
const breakStarts = new Map(); // picker id -> sim times a break began
const lastPhase = new Map();
let prevPending = null, lastUnloadAt = null, wasWrapping = false, loadStart = null;
const prevFl = sim.forklifts.map((f) => ({ x: f.x, z: f.z }));
for (let t = 0; t < (4 * 3600) / FIXED_DT; t++) {
  sim.step(FIXED_DT);
  // Forklift travel speed (per-tick displacement)
  sim.forklifts.forEach((f, i) => {
    fork.max = Math.max(fork.max, Math.hypot(f.x - prevFl[i].x, f.z - prevFl[i].z) / FIXED_DT);
    prevFl[i] = { x: f.x, z: f.z };
  });
  for (const p of sim.pickers.slice(0, 3)) {
    if (p.phase === "break" && lastPhase.get(p.id) !== "break") breakStarts.set(p.id, [...(breakStarts.get(p.id) || []), sim.simTime]);
    lastPhase.set(p.id, p.phase);
  }
  // Inbound unload: gap between consecutive pallets coming off the same truck
  const tr = sim.inboundTruck;
  const pending = tr.state === "unloading" ? tr.pendingPallets.length : null;
  if (pending !== null && prevPending !== null && pending < prevPending) {
    if (lastUnloadAt !== null) unloadGaps.push(sim.simTime - lastUnloadAt);
    lastUnloadAt = sim.simTime;
  }
  if (pending === null) lastUnloadAt = null;
  prevPending = pending;
  // Pallet wrap duration (sampled when wrapping starts)
  const bayB = sim.outbound.bayB;
  // Every wrap, full or partial, normalised by the fill factor the sampler applies (max(0.5, min(1, fill))),
  // so the check does not depend on how many pallets happen to fill before a carrier cut-off.
  if (bayB.wrapping && !wasWrapping) {
    const fill = Math.max(0.5, Math.min(1, bayB.cartonsOnPallet / 8));
    wraps.push(bayB.wrapTimer / fill);
    if (bayB.cartonsOnPallet >= 8) fullWraps++;
  }
  wasWrapping = bayB.wrapping;
  // Trailer loading dwell per pallet (pallet jack in "load")
  const sh = bayB.shuttle;
  if (sh.phase === "load" && loadStart === null) loadStart = sim.simTime;
  if (sh.phase !== "load" && loadStart !== null) { loadDwell.push(sim.simTime - loadStart); loadStart = null; }
}

const tol = FIXED_DT + 1e-6;
console.log(`forklift max ${fork.max.toFixed(2)} m/s | unload gaps ${unloadGaps.length} mean ${unloadGaps.length ? mean(unloadGaps).toFixed(1) : "-"} s | ` +
  `wraps ${wraps.length} (${fullWraps} full) mean fill-normalised ${wraps.length ? mean(wraps).toFixed(0) : "-"} s | trailer loads ${loadDwell.length} mean ${loadDwell.length ? mean(loadDwell).toFixed(1) : "-"} s | ` +
  `breaks/picker ${sim.pickers.slice(0, 3).map((p) => p.breakCount).join(",")}`);

assert(fork.max <= P.forkliftTravelSpeed * 1.05, `forklift ${fork.max.toFixed(2)} m/s exceeds forkliftTravelSpeed ${P.forkliftTravelSpeed}`);
assert(fork.max >= P.forkliftTravelSpeed * 0.9, `forklift never reaches forkliftTravelSpeed (max ${fork.max.toFixed(2)})`);

assert(unloadGaps.length >= 1, "expected an inbound unload interval");
for (const g of unloadGaps) assert(Math.abs(g - 3600 / P.inboundUnloadRate) <= tol, `unload gap ${g}s vs ${3600 / P.inboundUnloadRate}s from inboundUnloadRate`);

assert(wraps.length >= 3, "expected outbound pallet wraps");
for (const w of wraps) assert(w >= 0.5 * P.palletWrapTime - 1e-6 && w <= 1.5 * P.palletWrapTime + 1e-6, `wrap ${w}s outside 0.5-1.5x palletWrapTime`);
assert(Math.abs(mean(wraps) - P.palletWrapTime) <= 0.25 * P.palletWrapTime, `mean wrap ${mean(wraps).toFixed(0)}s far from palletWrapTime ${P.palletWrapTime}`);

assert(loadDwell.length >= 2, "expected trailer loads at bay B");
for (const d of loadDwell) assert(d >= P.trailerLoadTime / 26 - tol, `trailer load dwell ${d}s below trailerLoadTime/26`);

for (const p of sim.pickers.slice(0, 3))
  assert(p.breakCount * 900 <= P.legalBreakPer4h, `${p.id} took ${p.breakCount * 900}s of breaks in 4 h (legalBreakPer4h ${P.legalBreakPer4h})`);
assert(sim.pickers.slice(0, 3).some((p) => p.breakCount > 0), "no picker took a rest break in 4 h");
// Break starts are at least one break interval apart (breaks only begin back at staging, so later is fine).
for (const [id, starts] of breakStarts)
  for (let i = 1; i < starts.length; i++)
    assert(starts[i] - starts[i - 1] >= sim.breakIntervalSec() - tol, `${id} breaks ${starts[i] - starts[i - 1]}s apart, interval ${sim.breakIntervalSec()}s`);
assert([...breakStarts.values()].some((s) => s.length >= 2), "need a picker with two breaks to check the interval");

// Wrap time: with the triangular sampler pinned at its median, a full pallet takes palletWrapTime
// and a quarter pallet takes the 50 % floor.
const wrapSim = make();
wrapSim.streams.get = () => () => 0.5; // every stream pinned at 0.5 (wrap draws from outbound.wrap#B)
assert(Math.abs(wrapSim.sampleWrapTime(1) - P.palletWrapTime) < 1e-9, `full-pallet wrap ${wrapSim.sampleWrapTime(1)}s vs ${P.palletWrapTime}s`);
assert(Math.abs(wrapSim.sampleWrapTime(0.25) - 0.5 * P.palletWrapTime) < 1e-9, "partial-pallet wrap floor");

// Crowd slowdown follows walkSpeedCrowded (non-default value so a stale default cannot pass).
const crowded = make({}, { walkSpeedCrowded: 0.8 });
assert.equal(crowded.traffic.motion.crowdSlowdown, crowdSlowdown(crowded.config));
assert(Math.abs(crowded.traffic.motion.crowdSlowdown - (P.walkSpeedTrolley / 0.8 - 1) / 2) < 1e-9);

// Default packing stations come from packStationsCount.
assert.equal(make({}, { packStationsCount: 6 }).packStationCount, 6);

console.log("Calibration wiring: forklift speed, unload pace, wrap, trailer load, breaks, crowd, pack stations passed");
