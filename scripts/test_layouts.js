#!/usr/bin/env node
"use strict";
// Layout sweep: lab layouts (lab/lib/layout.js) run under the full movement watch of scripts/test_liveness.js
// (gridlock 600 s, silent stops over 3 s, aisle locks, forklift gap, places). A run fails on any finding the liveness
// sweep fails on, on a pick location no aisle reaches (geometryProblems), and on a ledger that does not close; W, O and
// D fail the sweep only above 1% of the runs, as in test_liveness.js. A run that deadlocks stays a failed run.
//
//   --quick  (default) seeds 1 and 2, 6 pickers, 1 h: the CAD plan, 2/3/4 east bays (the old stall), the small 2+2 layout,
//            10 west bays, 14 north rows, 1 south row (the centre corridor ends close south of I/O), and 2 east bays at
//            8 pickers. About a minute with 2 jobs.
//   --full   every range end and the steps between (east 2-10, west 2-10, north and south rows, reserve 1, mixed),
//            seeds 1-4, 6 and 8 pickers, 2 h. For the supervisor: about 224 runs.
//   --check-plan  builds every layout of the chosen form once (no run) and reports any that is refused or unreached.
// Usage: node scripts/test_layouts.js [--quick | --full] [--check-plan] [--filter=json,...] [--jobs=N] [--json=file]
const { fork } = require("node:child_process");
const fs = require("node:fs");

const arg = (name, def) => {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : def;
};
const SMALL = { northAisles: 2, southAisles: 2, westBays: 3, eastBays: 3 };

// --filter=a,b keeps the runs whose layout, written as JSON, equals one of them, e.g. --filter='{"eastBays":2}'.
function plan() {
  const keep = arg("filter", "") ? arg("filter", "").split(/,(?=\{)/) : null;
  const all = planAll();
  return keep ? all.filter((c) => keep.includes(JSON.stringify(c.layout))) : all;
}

function planAll() {
  if (!process.argv.includes("--full")) {
    const one = (layout, pickers = 6) => [1, 2].map((seed) => ({ layout, seed, pickers, hours: 1 }));
    return [one({}), one({ eastBays: 2 }), one({ eastBays: 3 }), one({ eastBays: 4 }), one(SMALL), one({ westBays: 10 }), one({ northAisles: 14 }), one({ southAisles: 1 }), one({ eastBays: 2 }, 8)].flat();
  }
  const layouts = [{}];
  for (let n = 2; n <= 10; n++) layouts.push({ eastBays: n });
  for (let n = 2; n <= 10; n++) if (n !== 6) layouts.push({ westBays: n });
  layouts.push({ northAisles: 2 }, { northAisles: 4 }, { northAisles: 12 }, { northAisles: 14 }, { southAisles: 1 }, { southAisles: 3 }, { reserveLevels: 1 });
  layouts.push(SMALL, { westBays: 2, eastBays: 2 }, { westBays: 10, eastBays: 10, northAisles: 14 });
  const out = [];
  for (const layout of layouts) for (const pickers of [6, 8]) for (let seed = 1; seed <= 4; seed++) out.push({ layout, seed, pickers, hours: 2 });
  return out;
}

// The lab engine takes createMovementWatch when it is first loaded: swap it for the full watch before that, once.
let watch = null;
function fullWatch() {
  const mw = require("./lib/movementWatch"), orig = mw.createMovementWatch;
  mw.createMovementWatch = () => (watch = orig({ gridlockSec: 600, silentSec: 3, checkLocks: true, checkForkliftGap: true, checkPlaces: true }));
}

function runOne(cfg) {
  watch = null;
  const { freeze } = require("../lab/lib/spec"), { runJob } = require("../lab/lib/engine"), { geometryProblems } = require("../lab/lib/layout");
  const { job, inputs } = freeze({ layout: cfg.layout, seed: cfg.seed, hours: cfg.hours, pickers: cfg.pickers });
  let problems = [], streak = 0;
  const rec = runJob(job, inputs, (w) => { problems = Object.keys(cfg.layout).length ? geometryProblems(w.sim) : []; streak = w.sim.traffic.maxBackoffStreak; });
  if (!watch) throw Error("the lab run did not use the full watch");
  const f = [];
  for (const p of problems) f.push("GEO " + p);
  if (watch.g1) f.push(`G1 from ${watch.g1.at.toFixed(0)} s${watch.g1.recoveredAt === null ? ", never recovered" : ""}: ${watch.g1.agents.join(" ")}`);
  for (const e of watch.episodes) f.push(`G1b ${e.agent} from ${e.at.toFixed(0)} s to ${e.end === null ? "end" : e.end.toFixed(0)} (${e.reason})`);
  for (const e of watch.forkliftEpisodes) f.push(`G1f ${e.agent} from ${e.at.toFixed(0)} s (${e.reason})`);
  for (const e of watch.silentEpisodes.slice(0, 3)) f.push(`W ${e.agent} silent from ${e.at.toFixed(1)} s in ${e.phase} at (${e.x.toFixed(2)}, ${e.z.toFixed(2)})`);
  if (watch.lockViolationTicks) f.push(`L ${watch.lockViolationTicks} ticks, first: ${JSON.stringify(watch.lockViolations[0])}`);
  if (watch.overtakes) f.push(`O ${watch.overtakes} aisle entries past an earlier waiter`);
  if (watch.personHitTicks) f.push(`P ${watch.personHitTicks} ticks, first: ${JSON.stringify(watch.personHits[0])}`);
  for (const k of ["C", "K", "J", "X", "D", "S"]) if (watch.found[k].ticks) f.push(`${k} ${watch.found[k].ticks} ticks, first: ${JSON.stringify(watch.found[k].first)}`);
  if (watch.gapViolationTicks) f.push(`V ${watch.gapViolationTicks} ticks of overlapping forklifts`);
  if (streak > 3) f.push(`B ${streak} back-offs in a row for one wait cycle`); // as test_liveness.js MAX_BACKOFF_STREAK
  if (rec.ledgerClosure !== 0) f.push(`U ledger does not close: ${rec.ledgerClosure}`);
  return { ...cfg, failures: f, picked: rec.metrics.pickedLines, short: rec.metrics.shortLines, status: rec.status };
}

if (process.argv.includes("--check-plan")) {
  const { freeze } = require("../lab/lib/spec"), { World } = require("../lab/lib/engine"), { geometryProblems } = require("../lab/lib/layout");
  const seen = new Set();
  let bad = 0;
  for (const c of plan()) {
    const key = JSON.stringify(c.layout);
    if (seen.has(key)) continue;
    seen.add(key);
    let why = [];
    try { const { job, inputs } = freeze({ layout: c.layout, seed: 1, hours: 0.1, pickers: c.pickers }); why = geometryProblems(new World(job, inputs).sim); } catch (e) { why = [e.message]; }
    if (why.length) bad++;
    console.log(`${why.length ? "FAIL" : "ok  "} ${key}${why.length ? ": " + why.join("; ") : ""}`);
  }
  console.log(`Layout plan: ${seen.size} layouts, ${bad} refused or unreached`);
  if (bad) process.exitCode = 1;
} else if (process.argv[2] === "--worker") {
  fullWatch();
  // A run that throws is a failed run with its error, so the sweep still ends with its summary.
  process.on("message", (cfg) => {
    const c0 = process.cpuUsage();
    let r;
    try { r = runOne(cfg); } catch (e) { r = { ...cfg, failures: ["E " + String(e && e.stack || e).split("\n").slice(0, 3).join(" | ")], picked: 0, short: 0, status: "error" }; }
    const c = process.cpuUsage(c0); r.cpuSec = (c.user + c.system) / 1e6; process.send(r);
  });
} else {
  const cfgs = plan(), jobs = Math.max(1, Math.min(cfgs.length, Number(arg("jobs", "2"))));
  const results = [], t0 = Date.now(), queue = [...cfgs];
  let next = 0, live = 0;
  const name = (c) => `${JSON.stringify(c.layout)} ${c.pickers}P seed ${c.seed} ${c.hours}h`;
  const finish = () => {
    results.sort((a, b) => cfgs.indexOf(cfgs.find((c) => name(c) === name(a))) - cfgs.indexOf(cfgs.find((c) => name(c) === name(b))));
    const soft = (f) => /^(W|O|D) /.test(f);
    const hard = results.filter((r) => r.failures.some((f) => !soft(f))), softRuns = results.filter((r) => r.failures.length && r.failures.every(soft));
    for (const r of results) console.log(`${r.failures.length ? "FAIL" : "ok  "} ${name(r).padEnd(70)} ${String(r.picked).padStart(5)} picked ${String(r.short).padStart(4)} short ${r.cpuSec.toFixed(1).padStart(6)} s CPU`);
    for (const r of results.filter((x) => x.failures.length)) { console.log(`FAIL ${name(r)}`); for (const f of r.failures) console.log("    " + f); }
    const cpu = results.reduce((n, r) => n + r.cpuSec, 0), simH = results.reduce((n, r) => n + r.hours, 0);
    console.log(`Layout sweep: ${results.length} runs, ${jobs} jobs, ${((Date.now() - t0) / 1000).toFixed(0)} s wall, ${cpu.toFixed(0)} s CPU (${(cpu / simH).toFixed(1)} s per simulated hour); ${hard.length} failed, ${softRuns.length} with W/O/D only`);
    if (arg("json", "")) fs.writeFileSync(arg("json", ""), JSON.stringify(results, null, 1));
    if (hard.length || softRuns.length > 0.01 * results.length) process.exitCode = 1;
  };
  for (let j = 0; j < jobs; j++) {
    const child = fork(__filename, ["--worker"]);
    live++;
    const feed = () => { if (next < queue.length) child.send(queue[next++]); else { child.kill(); if (--live === 0) finish(); } };
    child.on("message", (r) => { results.push(r); feed(); });
    child.on("exit", (code) => { if (code) { console.error(`worker exited ${code}`); process.exitCode = 1; } });
    feed();
  }
}
