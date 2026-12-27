#!/usr/bin/env node
"use strict";
// Golden harness for refactors that must not change behaviour (roadmap step 5.5: WarehouseSim split by subsystem).
//
//   node scripts/test_golden.js [--check]        compare every run with scripts/golden/<run>.json (default)
//   node scripts/test_golden.js --record         write the goldens (only on code whose behaviour is the reference)
//   node scripts/test_golden.js --only=a,b       a subset of the runs (by name)
//   [--jobs=N]                                   child processes at a time (default and maximum 10)
//
// Each run is a fixed headless simulation. At 30, 90 and 240 sim minutes it stores the full getKpis() JSON and the
// strict whole-state digest (scripts/research/sim_clone.js stateDigest with the memo caches, per top-level field),
// plus the per-stream draw counts. A check passes only if every run's output is byte-identical to its golden.
//
// Coverage: every subsystem of the sim (inbound and replenishment, dispatch, picking, forklifts, packing, outbound,
// KPIs) is active in every run (realism on). Plain runs: RANDOM and CLASS-BASED x 4 / 6 / 8 pickers. A stress run
// changes staffing and the order profile mid-run (busy stations closed, channels without a station), forces
// forklift back-offs (retreat, second back-off, stand) and raises the batch-cancel rate, on the legacy random stream. Study runs: development units built exactly as scripts/research/run_arm.js builds them (dispatch
// policy, wave tape, realism) for F0 (11035: the forklift back-off and retreat path), M1-L1, M2-L1, and random-tie
// on the legacy development seed 1018 (the picker-yields-to-forklift path). Test-partition seeds and tapes are
// refused.
const fs = require("node:fs");
const path = require("node:path");
const { fork } = require("node:child_process");

const GOLDEN_DIR = path.join(__dirname, "golden");
const POINTS_MIN = [30, 90, 240];
const MAX_JOBS = 10;

// Predictor coefficients of the study runs, pinned inline (the values these goldens were recorded with) so a retune
// of research/study1/tuned.json changes no golden: the golden checks code; the tuning is an input. Kept out of the
// run descriptors, which the golden files record.
const PINNED_TUNING = {
  "study_M1-L1_s11001": { M1: { kernelSec: 30.91, sameDirWeight: 0.1223, secPerUnit: 21.45, capSec: 236.1 } },
  "study_M2-L1_s11020": { M2: { waitScale: 1.521, setupSd: 57.05, speedSd: 0.156, floorAtNow: false } },
};
const RUNS = [
  { name: "random_4p_s1", strategy: "RANDOM", pickers: 4, seed: 1 },
  { name: "random_6p_s2", strategy: "RANDOM", pickers: 6, seed: 2 },
  { name: "random_8p_s3", strategy: "RANDOM", pickers: 8, seed: 3 },
  { name: "class_4p_s4", strategy: "CLASS-BASED", pickers: 4, seed: 4 },
  { name: "class_6p_s9173", strategy: "CLASS-BASED", pickers: 6, seed: 9173 },
  { name: "class_8p_s1", strategy: "CLASS-BASED", pickers: 8, seed: 1 },
  { name: "stress_class_6p_s5_legacy", strategy: "CLASS-BASED", pickers: 6, seed: 5, rngMode: "legacy", batchCancelProb: 0.05, events: "stress" },
  { name: "study_F0_s11035", arm: "F0", seed: 11035, tape: "train" },
  { name: "study_M1-L1_s11001", arm: "M1-L1", seed: 11001, tape: "train" },
  { name: "study_M2-L1_s11020", arm: "M2-L1", seed: 11020, tape: "train" },
  { name: "study_random-tie_s1018", arm: "random-tie", seed: 1018, tape: "train" },
];

// Mid-run changes of the stress run, from a sim second on (an event with `when` fires at the first tick from then on
// where it returns true): fewer pickers and stations (busy stations close), an order profile switch (a channel left
// without a station), then back up. Forced forklift back-offs as test_movement's retreat fixture pushes them (the
// study seeds no longer reach the 60 s backstop): a retreat, a second back-off with a partner during it, and later
// a back-off with no partner (the 20 s stand).
const trailFar = (f) => (f.trail || []).some((q) => Math.hypot(q.x - f.x, q.z - f.z) >= 3);
const backoffReady = (f) => f.routeTo && f.routeGranted && f.phase.startsWith("to_") && f.pathIdx >= 1 && f.path.length - f.pathIdx >= 1 && trailFar(f);
function forceBackoff(sim, partner) {
  const fl = sim.forklifts.find(backoffReady);
  if (!fl) return false;
  const other = sim.forklifts.find((f) => f !== fl);
  sim.traffic.vehicleBackoffRequests.push({ id: fl.id, others: partner ? [other.id] : [] });
  return true;
}
const EVENTS = {
  stress: [
    { atSec: 1800, when: (sim) => forceBackoff(sim, true) },
    { atSec: 1803, when: (sim) => { const fl = sim.forklifts.find((f) => f.retreat); if (!fl) return false; sim.traffic.vehicleBackoffRequests.push({ id: fl.id, others: [sim.forklifts.find((f) => f !== fl).id] }); return true; } },
    { atSec: 7200, when: (sim) => forceBackoff(sim, false) },
    { atSec: 3600, fn: (sim) => { sim.setPickerCount(3); sim.setPackStationCount(2); } },
    { atSec: 5400, fn: (sim) => sim.setRealismConfig({ orderProfile: "ecom" }) },
    { atSec: 9000, fn: (sim) => { sim.setPickerCount(8); sim.setPackStationCount(5); sim.setRealismConfig({ orderProfile: "omnichannel" }); } },
  ],
};

function assertDevelopment(run) {
  const reg = require("./research/study1_registry");
  if (run.tape === "test") throw new Error(`${run.name}: test tapes are never run here`);
  const role = reg.roleOf(run.seed);
  if (role === "test" || role === "legacy-test" || run.seed >= 15001 && run.seed <= 15999) throw new Error(`${run.name}: seed ${run.seed} is a test-partition seed`);
}

function buildRun(run) {
  const { WarehouseSim, buildHeadlessLayout } = require("../src/core/sim");
  if (run.arm) {
    // As scripts/test_liveness.js (study block) and scripts/research/run_arm.js build it, without probes and loggers.
    const RA = require("./research/run_arm");
    const { buildSim } = require("./research/log_entries");
    const acfg = { ...RA.DEFAULTS, arm: run.arm, seed: run.seed, tape: run.tape, hours: 4, ...(PINNED_TUNING[run.name] ? { tuning: PINNED_TUNING[run.name] } : {}) };
    const built = RA.buildArmPolicy(acfg, {});
    return buildSim({ strategy: acfg.strategy, pickers: acfg.pickers, seed: acfg.seed, hours: acfg.hours, realism: true, forklifts: acfg.forklifts,
      packers: acfg.packers, tape: acfg.tape, tapeDays: acfg.tapeDays }, null, { realism: built.realism, dispatchPolicy: built.policy }).sim;
  }
  const data = require("../data/footwear.json");
  const { demand, waves, skus } = require("../data/waves.json");
  let cad = null;
  try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }
  return new WarehouseSim({
    ...buildHeadlessLayout(data, run.strategy, cad), refs: data.refs, demand, waves, skus,
    pickerCount: run.pickers, packStationCount: 4, forkliftCount: 2,
    realism: { enabled: true, seed: run.seed, ...(run.rngMode ? { rngMode: run.rngMode } : {}), ...(run.batchCancelProb != null ? { batchCancelProb: run.batchCancelProb } : {}) },
  });
}

function runOne(run) {
  assertDevelopment(run);
  const { FIXED_DT } = require("../src/core/sim");
  const { stateDigest } = require("./research/sim_clone");
  const cpu0 = process.cpuUsage();
  const sim = buildRun(run);
  const events = (EVENTS[run.events] || []).map((e) => ({ ...e, step: Math.round(e.atSec / FIXED_DT), done: false }));
  const marks = new Map(POINTS_MIN.map((m) => [Math.round((m * 60) / FIXED_DT), m]));
  const lastStep = Math.max(...marks.keys());
  const points = [];
  for (let i = 1; i <= lastStep; i++) {
    sim.step(FIXED_DT);
    for (const e of events) {
      if (e.done || i < e.step) continue;
      if (e.when) e.done = e.when(sim); else { e.fn(sim); e.done = true; }
    }
    if (marks.has(i)) {
      const d = stateDigest(sim, { strict: true });
      points.push({ min: marks.get(i), simTime: sim.simTime, kpis: sim.getKpis(), streamCounts: sim.streams.counts(), digest: d.all, digestFields: d.fields });
    }
  }
  const cpu = process.cpuUsage(cpu0);
  const out = { name: run.name, run: { ...run, events: run.events || null }, points };
  return { name: run.name, text: JSON.stringify(out, null, 1) + "\n", cpuSec: (cpu.user + cpu.system) / 1e6 };
}

// The first differences between two golden texts: per point, digest fields and KPI paths.
function explain(a, b) {
  const A = JSON.parse(a), B = JSON.parse(b), out = [];
  const walk = (x, y, p) => {
    if (out.length > 12) return;
    if (x && y && typeof x === "object" && typeof y === "object") {
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], p + "." + k);
    } else if (JSON.stringify(x) !== JSON.stringify(y)) out.push(`${p}: golden ${JSON.stringify(x)} now ${JSON.stringify(y)}`);
  };
  for (let i = 0; i < Math.max(A.points.length, B.points.length); i++) {
    const pa = A.points[i] || {}, pb = B.points[i] || {};
    const fields = Object.keys({ ...pa.digestFields, ...pb.digestFields }).filter((k) => (pa.digestFields || {})[k] !== (pb.digestFields || {})[k]);
    if (fields.length) out.push(`t=${pa.min} min: state digest differs in ${fields.join(", ")}`);
    walk(pa.kpis, pb.kpis, `t=${pa.min} min kpis`);
    walk(pa.streamCounts, pb.streamCounts, `t=${pa.min} min streamCounts`);
    if (out.length) break;
  }
  if (!out.length) walk(A.run, B.run, "run");
  return out.length ? out : ["text differs (formatting)"];
}

if (require.main === module && process.argv[2] === "--worker") {
  process.on("message", (run) => { process.send(runOne(run)); process.exit(0); });
} else if (require.main === module) {
  const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
  const record = process.argv.includes("--record");
  const only = arg("only", null);
  const runs = only ? RUNS.filter((r) => only.split(",").includes(r.name)) : RUNS;
  if (only && runs.length !== only.split(",").length) throw new Error(`unknown run in --only=${only}`);
  for (const r of runs) assertDevelopment(r);
  const jobs = Math.max(1, Math.min(MAX_JOBS, Number(arg("jobs", MAX_JOBS)), runs.length));
  const t0 = Date.now();
  const results = new Map();
  let next = 0;
  const startOne = () => new Promise((resolve, reject) => {
    if (next >= runs.length) return resolve();
    const run = runs[next++];
    const c = fork(__filename, ["--worker"], { stdio: ["ignore", "inherit", "inherit", "ipc"] });
    c.on("message", (r) => results.set(r.name, r));
    c.on("exit", (code) => {
      if (!results.has(run.name)) return reject(new Error(`${run.name}: worker exited with ${code} and no result`));
      startOne().then(resolve, reject);
    });
    c.send(run);
  });
  Promise.all(Array.from({ length: jobs }, startOne)).then(() => {
    let fail = 0, cpu = 0;
    if (record) fs.mkdirSync(GOLDEN_DIR, { recursive: true });
    for (const run of runs) {
      const r = results.get(run.name);
      cpu += r.cpuSec;
      const file = path.join(GOLDEN_DIR, run.name + ".json");
      if (record) {
        fs.writeFileSync(file, r.text);
        console.log(`recorded ${run.name} (${r.cpuSec.toFixed(1)} s CPU)`);
        continue;
      }
      if (!fs.existsSync(file)) { fail++; console.log(`FAIL ${run.name}: no golden ${path.relative(process.cwd(), file)}`); continue; }
      const golden = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
      if (golden === r.text) console.log(`ok   ${run.name} (${r.cpuSec.toFixed(1)} s CPU)`);
      else { fail++; console.log(`FAIL ${run.name}:\n  ${explain(golden, r.text).join("\n  ")}`); }
    }
    console.log(`${runs.length} runs, ${cpu.toFixed(1)} s CPU in the runs, ${((Date.now() - t0) / 1000).toFixed(1)} s wall, ${jobs} jobs`);
    if (record) return;
    console.log(fail ? `golden: FAIL (${fail} of ${runs.length} runs differ)` : "golden: PASS (byte-identical)");
    process.exit(fail ? 1 : 0);
  }).catch((e) => { console.error(e.stack || String(e)); process.exit(1); });
}

module.exports = { RUNS, POINTS_MIN, runOne, buildRun };
