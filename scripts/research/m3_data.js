#!/usr/bin/env node
"use strict";
// Training data for M3 (docs/study1/m3.md; design sec. 6 and 9). FIT role only (scripts/research/study1_registry.js:
// train partition, odd blocks); never dev, tune or test units.
//
// For every fit unit and every behaviour policy (F0; random-cand, a uniform draw among all candidates, so the
// data contains routes no predictor would choose; random-tie, a uniform draw among the shortest) one 4 h run. At each dispatch the policy wrapper records the
// focal picker's L1 predictorView (identity-free, with the executed-clock offset every arm scores with) and the
// chosen candidate. Each realised aisle-entry attempt of that trip (entry logger) is matched in order to the
// issued plan's visits by aisle. After the run, every trip is propagated through the SHARED engine
// (propagateCandidate) with waitAt returning the realised wait of each visit: the features of a visit are then
// taken at the arrival time "nominal plan + realised waits before it", which is the form of the query an arm
// asks at decision time ("nominal plan + predicted waits before it"). Features come from planning/m3.js
// (featuresOf), the same function the arm runs.
//
// Label: seconds the simulator counted as waiting at that entry (all blockers: pickers, forklifts, refuge), summed
// over give-up re-attempts at the same mouth. Censored entries (still waiting at the run end) end the trip's rows.
// Feature store and label store are separate files, joined on `key` only inside the training code:
//   <out>/features/<policy>__s<seed>.jsonl   { key, block, policy, seed, q, aisleId, set }
//   <out>/labels/<policy>__s<seed>.jsonl     { key, y }
//   <out>/index.json                         source hash, fit units, feature version, row counts
//
//   node scripts/research/m3_data.js [--jobs 5] [--out research/study1/out/m3data]
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { fork } = require("node:child_process");

const REPO = path.resolve(__dirname, "..", "..");
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i >= 0 ? process.argv[i + 1] : d; };
const OUT = path.resolve(arg("out", path.join(REPO, "research", "study1", "out", "m3data")));
const POLICIES = ["F0", "random-cand", "random-tie"]; // F0, a uniform draw among all candidates, a uniform draw among the shortest
const HOURS = 4;

function child(policy, seed) {
  const { runArm } = require("./run_arm");
  const { ROLES, assertRole } = require("./study1_registry");
  const { observe, predictorView } = require("../../src/core/sim/planning/observe");
  const { propagateCandidate } = require("../../src/core/sim/planning/propagate");
  const m3 = require("../../src/core/sim/planning/m3");
  const unit = assertRole("fit", seed, ROLES.fit.tape);
  const trips = [];
  const latest = new Map(); // picker id -> open trip record
  let simRef = null;
  const emit = (r) => {
    if (r.type === "tripEnd") { const d = latest.get(r.picker); if (d) d.closed = true; return; }
    if (r.type !== "entry" || !r.aisle || r.wantT == null) return;
    const d = latest.get(r.picker);
    if (!d || d.closed || r.wantT < d.t) return;
    let j = d.cursor;
    while (j < d.aisles.length && d.aisles[j] !== r.aisle) j++;
    if (j >= d.aisles.length) { d.unmatched++; return; }
    const prev = d.labels[j];
    if (r.censored) { d.labels[j] = { y: null, censored: true }; d.cursor = j + 1; return; }
    const y = (prev && prev.y != null ? prev.y : 0) + (Number(r.waited) || 0);
    d.labels[j] = { y, censored: false };
    if (!r.gaveUp) d.cursor = j + 1; // a give-up is re-attempted at the same mouth: keep the cursor, add the waits
  };
  const res = runArm({ arm: policy, seed, tape: ROLES.fit.tape, hours: HOURS, warmupMin: 20, dispatchLog: false }, {
    emit,
    afterBuild: (sim) => {
      simRef = sim;
      const pol = sim.dispatchPolicy;
      sim.dispatchPolicy = Object.freeze({ ...pol, choose: (input) => {
        const choice = pol.choose(input);
        const view = predictorView(observe(sim, "L1", input.picker.id), { clockOffsetSec: pol.clockOffsetSec });
        const cand = input.candidates[choice];
        const ctx = { startTime: input.now, setupSec: input.planning.setupSecFor(input.batch.stops.length) + pol.clockOffsetSec };
        const nominal = propagateCandidate(cand, { ...ctx, speed: input.planning.speed, classify: input.planning.classify, handlingTime: input.planning.handlingTime });
        const d = { t: input.now, picker: input.picker.id, view, cand, ctx, aisles: nominal.visits.map((v) => v.aisleId), labels: [], cursor: 0, unmatched: 0, closed: false };
        latest.set(input.picker.id, d);
        trips.push(d);
        return choice;
      } });
    },
  });
  if (!res || !res.rec) throw new Error("run failed");
  const planning = simRef.planning;
  const feats = [], labs = [];
  let unmatchedVisits = 0, censoredTrips = 0;
  for (const d of trips) {
    const index = m3.indexPeers(d.view);
    let stop = false;
    propagateCandidate(d.cand, { ...d.ctx, speed: planning.speed, classify: planning.classify, handlingTime: planning.handlingTime,
      waitAt: (v) => {
        const lab = d.labels[v.index];
        if (stop) return 0;
        if (!lab) { unmatchedVisits++; return 0; }
        if (lab.censored) { stop = true; censoredTrips++; return 0; }
        const key = `${policy}/${seed}/${d.picker}/${d.t}/${v.index}`;
        const f = m3.featuresOf(d.view, index, v);
        feats.push({ key, block: unit.blockId, policy, seed, q: f.q, aisleId: f.aisleId, set: f.set });
        labs.push({ key, y: lab.y });
        return lab.y;
      } });
  }
  const name = `${policy}__s${seed}.jsonl`;
  fs.writeFileSync(path.join(OUT, "features", name), feats.map((x) => JSON.stringify(x)).join("\n") + "\n");
  fs.writeFileSync(path.join(OUT, "labels", name), labs.map((x) => JSON.stringify(x)).join("\n") + "\n");
  process.send({ policy, seed, block: unit.blockId, trips: trips.length, plannedVisits: trips.reduce((n, d) => n + d.aisles.length, 0), rows: feats.length, unmatchedVisits, censoredTrips,
    unmatchedEntries: trips.reduce((n, d) => n + d.unmatched, 0), lph: res.rec.primary.linesPerPickerShiftHour });
}

async function main() {
  const { ROLES } = require("./study1_registry");
  const prov = require("./provenance");
  const m3 = require("../../src/core/sim/planning/m3");
  for (const d of ["features", "labels"]) fs.mkdirSync(path.join(OUT, d), { recursive: true });
  const jobsN = Number(arg("jobs", 5));
  const queue = POLICIES.flatMap((p) => ROLES.fit.seeds.map((s) => [p, s]));
  const results = [];
  let failed = 0;
  const t0 = Date.now();
  await new Promise((resolve) => {
    let running = 0;
    const next = () => {
      if (!queue.length) { if (!running) resolve(); return; }
      const [p, s] = queue.shift(); running++;
      const c = fork(__filename, ["--child", p, String(s), "--out", OUT], { stdio: ["ignore", "ignore", "inherit", "ipc"] });
      c.on("message", (m) => results.push(m));
      c.on("exit", (code) => { running--; if (code) { failed++; console.error("FAILED", p, s); } next(); });
    };
    for (let i = 0; i < jobsN; i++) next();
  });
  if (failed) { console.error(`${failed} runs failed`); process.exit(1); }
  results.sort((a, b) => a.policy.localeCompare(b.policy) || a.seed - b.seed);
  const h = crypto.createHash("sha256");
  for (const r of results) for (const d of ["features", "labels"]) h.update(fs.readFileSync(path.join(OUT, d, `${r.policy}__s${r.seed}.jsonl`)));
  const index = { kind: "study1.m3data", featureVersion: m3.FEATURE_VERSION, source: prov.sourceHash().hash, node: process.version,
    data: prov.dataHash(), fittedOn: { role: "fit", seeds: ROLES.fit.seeds, blocks: ROLES.fit.blocks }, policies: POLICIES,
    queryNames: m3.QUERY_NAMES, peerNames: m3.PEER_NAMES, maxSet: m3.MAX_SET, storeHash: h.digest("hex").slice(0, 20),
    rows: results.reduce((n, r) => n + r.rows, 0), runs: results, wallSec: (Date.now() - t0) / 1000 };
  fs.writeFileSync(path.join(OUT, "index.json"), JSON.stringify(index, null, 1));
  console.log(`${results.length} runs, ${index.rows} rows, store ${index.storeHash}, ${index.wallSec.toFixed(0)} s`);
}

if (process.argv[2] === "--child") child(process.argv[3], Number(process.argv[4]));
else main().catch((e) => { console.error(e); process.exit(1); });
