#!/usr/bin/env node
"use strict";
// Fork oracle validation (docs/study1-harness2c.md sec. 1; review finding 5). Development seeds, training tapes.
//
//   1. The state digest sees what the first fingerprint did not: a tampered queue order, aisle lock, WMS map entry
//      and random-stream word (count unchanged) each change the digest and name the field; the first fingerprint
//      (KPIs, draw counts, positions) misses the last three.
//   2. Shared inputs: every object reachable from them is shared (a stop's loc IS the sim.locs entry in the clone),
//      their digest is unchanged by a fork evaluation, and a write through a clone is caught.
//   3. Functions shared between clones are exactly the documented whitelist.
//   4. The entry-label logger installed on a clone is passive (J, both terms, digest identical with and without).
//   5. Process and tier independence: one dispatch evaluated warmed (in this process, after other forks), in a
//      fresh process, and in a fresh process with V8's optimising tiers off give bit-identical J and terms.
//   6. Regression (the case that once returned another candidate's value): the first, single-loop evaluator
//      (commit 3ceb65c, copied below as legacyEvalCandidate) run over seed 1015 as the production run does fails the
//      order check on this simulator; the current evaluator, over the same dispatches in the same process, passes,
//      and its values equal a fresh process with the optimising tiers off.
//
//   node scripts/test_fork_oracle.js            all (about 5 min)
//   node scripts/test_fork_oracle.js --quick    1-4 only
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const FO = require("./research/fork_oracle");
const { cloneSim, stateDigest, inputsDigest, sharedFunctionPaths } = require("./research/sim_clone");
const { FIXED_DT } = require("../src/core/sim");

const quick = process.argv.includes("--quick");
const ORACLE = path.join(__dirname, "research", "fork_oracle.js");
const TIERS_OFF = ["--no-maglev", "--no-turbofan"];

// The first fingerprint (fork_oracle.js before this change), for the comparison in check 1.
function legacyFingerprint(sim) {
  return JSON.stringify({ t: sim.simTime, k: sim.getKpis(), counts: sim.streams.counts(),
    p: sim.pickers.map((p) => [p.id, p.x, p.z, p.phase, p.active, p.stopCursor, p.step, p.elapsed]),
    f: sim.forklifts.map((f) => [f.id, f.x, f.z, f.phase]) });
}

// ------------------------------------------------------------------------------------------------ 1
const sim = FO.buildF0(1001, "train", 2);
while (sim.simTime < 1800 - 1e-9) sim.step(FIXED_DT);
while (sim.pendingBatches.length < 2 && sim.simTime < 7000) sim.step(FIXED_DT); // a queue with two entries to swap
const d0 = stateDigest(sim);
const tampers = {
  "queue order (pendingBatches[0] <-> [1])": { field: "pendingBatches", f: (c) => { assert(c.pendingBatches.length >= 2, "need two pending batches"); const [a, b] = c.pendingBatches; c.pendingBatches[0] = b; c.pendingBatches[1] = a; } },
  "aisle lock (a free aisle's forklift = FL1)": { field: "traffic", f: (c) => { const a = [...c.traffic.aisles.values()].find((x) => !x.forklift); a.forklift = "FL1"; } },
  "WMS map entry (one confirmTimes entry dropped)": { field: "wms", f: (c) => { const k = c.wms.confirmTimes.keys().next().value; c.wms.confirmTimes.delete(k); } },
  "random-stream word (one state word flipped, count unchanged)": { field: "streams", f: (c) => { const r = [...c.streams.records.values()].find((x) => x.state); r.state[0] ^= 1; } },
};
for (const [name, t] of Object.entries(tampers)) {
  const c = cloneSim(sim).copy;
  assert.equal(stateDigest(c).all, d0.all, "an untouched clone must have the original's digest");
  const lf0 = legacyFingerprint(c);
  t.f(c);
  const d = stateDigest(c);
  const differ = Object.keys(d.fields).filter((k) => d.fields[k] !== d0.fields[k]);
  assert.notEqual(d.all, d0.all, `digest missed: ${name}`);
  assert(differ.includes(t.field), `${name}: expected field ${t.field} among ${differ}`);
  console.log(`digest catches ${name}: fields ${differ.join(", ")}; first fingerprint ${legacyFingerprint(c) === lf0 ? "MISSED it" : "caught it"}  ok`);
}

// ------------------------------------------------------------------------------------------------ 2
{
  const c = cloneSim(sim).copy;
  const locs = new Set(c.locs);
  const stops = c.pendingBatches.flatMap((b) => b.stops);
  assert(stops.length > 0 && stops.every((s) => locs.has(s.loc)), "a stop's loc in the clone is not the shared sim.locs entry");
  assert.equal(c.locs, sim.locs);
  console.log(`shared inputs: all ${stops.length} pending stops of the clone point at the shared sim.locs entries (identity kept)  ok`);
  const i0 = inputsDigest(sim);
  const d = FO.passOne; // keep the reference: pass one is also used below
  void d;
  const base = cloneSim(sim).copy;
  while (base.simTime < 1900 - 1e-9) base.step(FIXED_DT);
  assert.equal(inputsDigest(sim), i0, "advancing a clone changed the shared inputs");
  const t2 = cloneSim(sim).copy;
  t2.locs[0].sx += 1; // a write through a clone lands in the shared object: must be caught
  assert.notEqual(inputsDigest(sim), i0, "a write to a shared input was not caught by inputsDigest");
  t2.locs[0].sx -= 1;
  assert.equal(inputsDigest(sim), i0);
  console.log("shared inputs: unchanged by advancing a clone 100 s; a write through a clone is caught  ok");
}

// ------------------------------------------------------------------------------------------------ 3
{
  const fns = sharedFunctionPaths(sim);
  assert.deepEqual(fns, Object.keys(FO.FUNCTION_WHITELIST).sort(), `functions shared between clones: ${fns.join(", ")}`);
  console.log(`functions shared between clones = the whitelist (${fns.length}: ${fns.join(", ")})  ok`);
}

// ------------------------------------------------------------------------------------------------ 4
{
  const found = FO.passOne(1001, "train", 2).filter((x) => x.cls === "eligible");
  const dd = found[0];
  const s = FO.buildF0(1001, "train", 2);
  for (let i = 1; i < dd.tick; i++) s.step(FIXED_DT);
  const base = cloneSim(s).copy;
  const plain = FO.evalCandidate(base, dd, 1);
  const lab = FO.evalCandidate(base, dd, 1, { labels: true });
  assert.equal(lab.J, plain.J); assert.equal(lab.completion, plain.completion); assert.equal(lab.othersWait, plain.othersWait);
  assert.equal(lab.fp, plain.fp, "the entry logger changed the clone's state");
  assert(lab.labels.entries.length > 0, "no entry labels for the focal trip");
  assert(lab.labels.input && lab.labels.input.observation.level === "L2");
  const rows = FO.labelRows("x", { ...dd, seed: 1001 }, [FO.evalCandidate(base, dd, 0, { labels: true }), lab].map((r, i) => ({ ...r, k: i })), s.planning);
  assert(rows.features.every((r) => !("waitedSec" in r) && !("J" in r)), "a label leaked into the features file");
  assert(rows.labels.every((r) => !("observation" in r)), "features in the labels file");
  console.log(`entry labels: logger passive on the clone (J ${plain.J.toFixed(2)}, digest identical); ${lab.labels.entries.length} focal entry attempts; ` +
    `${rows.features.length} feature rows, ${rows.labels.length} label rows, disjoint  ok`);
}

if (quick) { console.log("fork oracle tests (quick): PASS"); process.exit(0); }

// ------------------------------------------------------------------------------------------------ 5
function child(execArgv, job) {
  const out = path.join(os.tmpdir(), `fork_test_${process.pid}_${Math.random().toString(36).slice(2)}.json`);
  const r = spawnSync(process.execPath, [...execArgv, ORACLE, "--child", JSON.stringify({ ...job, out })], { stdio: "inherit" });
  assert.equal(r.status, 0, "child failed");
  const res = JSON.parse(fs.readFileSync(out, "utf8")); fs.unlinkSync(out);
  return res;
}
const key = (s) => JSON.stringify([s.J, s.completion, s.othersWait, s.othersMotionWait]);
{
  const warmed = FO.runSeed(1003, { hours: 4, perSeed: 3, reverse: false });
  const s = warmed.samples[warmed.samples.length - 1];
  const only = [{ t: s.t, picker: s.picker }];
  const fresh = child([], { seed: 1003, tape: "train", perSeed: 3, only, reverse: false }).samples[0];
  const tiers = child(TIERS_OFF, { seed: 1003, tape: "train", perSeed: 3, only, reverse: false }).samples[0];
  assert.equal(key(fresh), key(s), "fresh process differs from the warmed one");
  assert.equal(key(tiers), key(s), "optimising tiers off differs from the warmed process");
  console.log(`seed 1003 @ ${s.t} ${s.picker}: warmed (3rd fork in process) = fresh process = tiers off (${TIERS_OFF.join(" ")}), J ${s.J.map((x) => x.toFixed(2)).join(" / ")}  ok`);
}

// ------------------------------------------------------------------------------------------------ 6
// The first evaluator, verbatim apart from its dependencies (commit 3ceb65c, scripts/research/fork_oracle.js).
function legacyEvalCandidate(base, d, k) {
  const c = cloneSim(base).copy;
  c.dispatchPolicy = FO.forcing(d.picker, d.t, k);
  const waitOf = (x, id) => { const st = x.traffic.agentStats.get(id); return st ? st.waitTime : 0; };
  const others = c.pickers.slice(0, c.pickerCount).map((p) => p.id).filter((id) => id !== d.picker);
  const w0 = Object.fromEntries(others.map((id) => [id, waitOf(c, id)]));
  const hEnd = d.t + FO.H_SEC;
  let batchId = null, endT = null, othersWait = null;
  while (c.simTime < hEnd + FO.H_SEC - 1e-9) {
    c.step(FIXED_DT);
    if (batchId === null && c.simTime >= d.t) {
      const list = c.issuedPlans.get(d.picker);
      const e = list && list[list.length - 1];
      if (!e || Math.abs(e.plan.dispatchTime - d.t) > 1e-9) throw new Error(`fork: the forced dispatch of ${d.picker} at ${d.t} did not happen`);
      batchId = e.batchId;
    }
    if (endT === null && batchId !== null && c.wms.batchEndTimes.has(batchId)) endT = c.wms.batchEndTimes.get(batchId).t;
    if (othersWait === null && c.simTime >= hEnd - 1e-9) othersWait = others.reduce((s, id) => s + waitOf(c, id) - w0[id], 0);
    if (othersWait !== null && endT !== null) break;
  }
  const censored = endT === null;
  const completion = (censored ? c.simTime : endT) - d.t;
  return { k, J: completion + othersWait, completion, othersWait };
}
{
  // The production order: pass one, then pass two stepping one sim and forking at each sampled tick, forward then
  // reverse. Both evaluators run on the same bases, in this process.
  const seed = 1015;
  const found = FO.passOne(seed, "train", 4);
  const eligible = found.filter((x) => x.cls === "eligible");
  const sample = Array.from({ length: 10 }, (_, j) => eligible[Math.floor((j + 0.5) * eligible.length / 10)]);
  const s2 = FO.buildF0(seed, "train", 4);
  const legacyBad = [], cur = [];
  let i = 0;
  for (const d of sample) {
    while (i < d.tick - 1) { s2.step(FIXED_DT); i++; }
    const base = cloneSim(s2).copy;
    const lf = [], lr = [];
    for (let k = 0; k < d.nCand; k++) lf.push(legacyEvalCandidate(base, d, k));
    for (let k = d.nCand - 1; k >= 0; k--) lr.unshift(legacyEvalCandidate(base, d, k));
    if (lf.some((r, k) => key(r) !== key(lr[k]))) legacyBad.push({ d, fwd: lf.map((r) => r.J), rev: lr.map((r) => r.J) });
    const f = [], r = [];
    for (let k = 0; k < d.nCand; k++) f.push(FO.evalCandidate(base, d, k, { noFingerprint: true }));
    for (let k = d.nCand - 1; k >= 0; k--) r.unshift(FO.evalCandidate(base, d, k, { noFingerprint: true }));
    assert(f.every((x, k) => key(x) === key(r[k])), `current evaluator: order check failed at ${d.t} ${d.picker}`);
    cur.push({ d, J: f.map((x) => x.J), key: JSON.stringify(f.map(key)) });
  }
  console.log(`seed ${seed}: legacy single-loop evaluator fails the order check at ${legacyBad.length}/10 sampled dispatches` +
    (legacyBad.length ? ` (first: ${legacyBad[0].d.t} ${legacyBad[0].d.picker}, forward J ${legacyBad[0].fwd.map((x) => x.toFixed(2)).join("/")}, reverse ${legacyBad[0].rev.map((x) => x.toFixed(2)).join("/")})` : "") +
    `; current evaluator passes at 10/10`);
  // The current evaluator's values at the dispatches the legacy one got wrong equal a fresh process, tiers off.
  const check = legacyBad.length ? legacyBad.map((b) => b.d) : [sample[sample.length - 1]];
  const tiers = child(TIERS_OFF, { seed, tape: "train", perSeed: 10, only: check.map((d) => ({ t: d.t, picker: d.picker })), reverse: false }).samples;
  for (const t of tiers) {
    const c = cur.find((x) => Math.abs(x.d.t - t.t) < 1e-9 && x.d.picker === t.picker);
    assert.equal(JSON.stringify(t.J), JSON.stringify(c.J), `tiers-off J differs at ${t.t} ${t.picker}`);
  }
  console.log(`current evaluator at ${check.length} dispatch(es) = fresh process with tiers off  ok`);
  if (!legacyBad.length) console.log("NOTE: the legacy failure did not reproduce in this process; the regression is then only the tiers-off equality above");
}
console.log("fork oracle tests: PASS");
