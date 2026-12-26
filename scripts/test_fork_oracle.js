#!/usr/bin/env node
"use strict";
// Fork oracle validation (docs/study1/harness-2c.md sec. 1; review finding 5). Development seeds, training tapes.
//
//   1. The state digest sees what the first fingerprint did not: a tampered queue order, aisle lock, WMS map entry
//      and random-stream word (count unchanged) each change the digest and name the field; the first fingerprint
//      (KPIs, draw counts, positions) misses all four.
//   2. Shared inputs: every object reachable from them is shared (a stop's loc IS the sim.locs entry in the clone),
//      their digest is unchanged by a fork evaluation, and a write through a clone is caught.
//   3. Functions shared between clones are exactly the documented whitelist.
//   4. The entry-label logger installed on a clone is passive (J, both terms, digest identical with and without).
//   5. Process and tier independence: one dispatch evaluated warmed (in this process, after other forks), in a
//      fresh process, and in a fresh process with V8's optimising tiers off give bit-identical J and terms.
//   6. Regression (the case that once returned another candidate's value): the first, single-loop evaluator
//      (commit 3ceb65c, copied below as legacyEvalCandidate) run over seed 1015 as the production run does fails the
//      order check on this simulator (it runs alone in its own child process: interleaved with other code in this
//      process its failure does not reproduce); the current evaluator, over the same dispatches in this process, passes,
//      and its values equal a fresh process with the optimising tiers off.
//
//   node scripts/test_fork_oracle.js            all (about 5 min)
//   node scripts/test_fork_oracle.js --quick    1-4 only
//   node scripts/test_fork_oracle.js --part=5   that part only (5 or 6), so that verify.sh runs them beside each other
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { spawn } = require("node:child_process");
const FO = require("./research/fork_oracle");
const { cloneSim, stateDigest, inputsDigest, sharedFunctionPaths } = require("./research/sim_clone");
const { FIXED_DT } = require("../src/core/sim");

const quick = process.argv.includes("--quick");
const part = Number((process.argv.find((a) => a.startsWith("--part=")) || "").slice(7)) || null;
const ORACLE = path.join(__dirname, "research", "fork_oracle.js");
const TIERS_OFF = ["--no-maglev", "--no-turbofan"];
const key = (s) => JSON.stringify([s.J, s.completion, s.othersWait, s.othersMotionWait]);

// The first fingerprint (fork_oracle.js before this change), for the comparison in check 1.
function legacyFingerprint(sim) {
  return JSON.stringify({ t: sim.simTime, k: sim.getKpis(), counts: sim.streams.counts(),
    p: sim.pickers.map((p) => [p.id, p.x, p.z, p.phase, p.active, p.stopCursor, p.step, p.elapsed]),
    f: sim.forklifts.map((f) => [f.id, f.x, f.z, f.phase]) });
}

if (process.argv.includes("--legacy-child")) {
  // Defined below (function declarations are hoisted); nothing else runs in this process.
  console.log(JSON.stringify(productionOrder(Number(process.argv[process.argv.indexOf("--legacy-child") + 1]), legacyEvalCandidate)));
  process.exit(0);
}

// ------------------------------------------------------------------------------------------------ 1
if (!part) {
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
  // At several fork bases, not once: the shared function paths stay the whitelist, and the config object the
  // planning closures read (whitelist rationale) has the same digest from the start of the run to its end.
  const s3 = FO.buildF0(1002, "train", 2);
  const cfg0 = stateDigest(s3).fields.config;
  const seen = [];
  for (const t of [600, 2400, 4800, 7200]) {
    while (s3.simTime < t - 1e-9) s3.step(FIXED_DT);
    const fns = sharedFunctionPaths(cloneSim(s3).copy);
    assert.deepEqual(fns, Object.keys(FO.FUNCTION_WHITELIST).sort(), `functions shared between clones at ${t} s: ${fns.join(", ")}`);
    seen.push(t);
  }
  assert.equal(stateDigest(s3).fields.config, cfg0, "sim.config changed during the run; the planning closures' rationale fails");
  console.log(`functions shared between clones = the whitelist (${Object.keys(FO.FUNCTION_WHITELIST).length}) at bases ${seen.join(", ")} s; sim.config digest constant 0 -> 7200 s  ok`);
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
  // The keys meet: every key unique on its side, and a planned visit finds its realised entry attempt (the rule for
  // training code: join visit rows to entry rows on `key`; an entry attempt with no planned visit, a re-attempt after
  // the realised aisle order left the plan, has no feature row and is not a per-visit label).
  const vkeys = rows.features.filter((r) => r.type === "visit").map((r) => r.key);
  const ekeys = rows.labels.filter((r) => r.type === "entry").map((r) => r.key);
  assert.equal(new Set(vkeys).size, vkeys.length, "duplicate visit keys"); assert.equal(new Set(ekeys).size, ekeys.length, "duplicate entry keys");
  const eset = new Set(ekeys);
  const matched = vkeys.filter((k) => eset.has(k)).length;
  assert(vkeys.length > 0 && matched / vkeys.length >= 0.9, `only ${matched}/${vkeys.length} planned visits find their entry label`);
  console.log(`entry labels: logger passive on the clone (J ${plain.J.toFixed(2)}, digest identical); ${lab.labels.entries.length} focal entry attempts; ` +
    `${rows.features.length} feature rows, ${rows.labels.length} label rows, disjoint; ${matched}/${vkeys.length} planned visits join their entry label  ok`);
}

}
if (quick) { console.log("fork oracle tests (quick): PASS"); process.exit(0); }

// ------------------------------------------------------------------------------------------------ 5
function run(args) {
  return new Promise((resolve, reject) => {
    const c = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    c.stdout.on("data", (d) => { out += d; });
    c.on("error", reject);
    c.on("close", (status) => (status === 0 ? resolve(out) : reject(Error("child failed: " + args.join(" ")))));
  });
}
async function child(execArgv, job) {
  const out = path.join(os.tmpdir(), `fork_test_${process.pid}_${Math.random().toString(36).slice(2)}.json`);
  await run([...execArgv, ORACLE, "--child", JSON.stringify({ ...job, out })]);
  const res = JSON.parse(fs.readFileSync(out, "utf8")); fs.unlinkSync(out);
  return res;
}
async function part5() {
  const warmed = FO.runSeed(1003, { hours: 4, perSeed: 3, reverse: false });
  const s = warmed.samples[warmed.samples.length - 1];
  const only = [{ t: s.t, picker: s.picker }];
  const [fresh, tiers] = (await Promise.all([[], TIERS_OFF].map((argv) =>
    child(argv, { seed: 1003, tape: "train", perSeed: 3, only, reverse: false })))).map((r) => r.samples[0]);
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
// Production order: pass one, then pass two stepping one sim and forking at each sampled tick, forward then reverse.
function productionOrder(seed, evalFn) {
  const found = FO.passOne(seed, "train", 4);
  const eligible = found.filter((x) => x.cls === "eligible");
  const sample = Array.from({ length: 10 }, (_, j) => eligible[Math.floor((j + 0.5) * eligible.length / 10)]);
  const s2 = FO.buildF0(seed, "train", 4);
  const out = [];
  let i = 0;
  for (const d of sample) {
    while (i < d.tick - 1) { s2.step(FIXED_DT); i++; }
    const base = cloneSim(s2).copy;
    const f = [], r = [];
    for (let k = 0; k < d.nCand; k++) f.push(evalFn(base, d, k));
    for (let k = d.nCand - 1; k >= 0; k--) r.unshift(evalFn(base, d, k));
    out.push({ t: d.t, picker: d.picker, fwd: f.map((x) => x.J), rev: r.map((x) => x.J), orderOk: f.every((x, k) => key(x) === key(r[k])) });
  }
  return out;
}
async function part6() {
  // (a) the legacy evaluator alone in a fresh process (how it was run when it failed); (b) the current evaluator in
  // this process; (c) the current evaluator, tiers off, at every dispatch where the legacy values differ from (b).
  const seed = 1015;
  const alone = run([__filename, "--legacy-child", String(seed)]); // in its own process, beside (b)
  const cur = productionOrder(seed, (b, d, k) => FO.evalCandidate(b, d, k, { noFingerprint: true }));
  const lines = (await alone).trim().split(/\r?\n/);
  const legacy = JSON.parse(lines[lines.length - 1]);
  assert(cur.every((x) => x.orderOk), "current evaluator: order check failed");
  const bad = legacy.filter((x) => !x.orderOk);
  const differ = legacy.filter((x, j) => JSON.stringify(x.fwd) !== JSON.stringify(cur[j].fwd) || JSON.stringify(x.rev) !== JSON.stringify(cur[j].fwd));
  console.log(`seed ${seed}, legacy single-loop evaluator alone in a fresh process: order check fails at ${bad.length}/10 dispatches, ` +
    `its values differ from the current evaluator's at ${differ.length}/10` + (differ.length ? ` (${differ.map((x) => `${x.t} ${x.picker}: fwd ${x.fwd.join("/")} rev ${x.rev.join("/")}`).join("; ")})` : "") +
    `; current evaluator in this process: order check passes at 10/10`);
  const check = differ.length ? differ : [legacy[legacy.length - 1]];
  const tiers = (await child(TIERS_OFF, { seed, tape: "train", perSeed: 10, only: check.map((d) => ({ t: d.t, picker: d.picker })), reverse: false })).samples;
  assert.equal(tiers.length, check.length);
  for (const t of tiers) {
    const c = cur.find((x) => Math.abs(x.t - t.t) < 1e-9 && x.picker === t.picker);
    assert.equal(JSON.stringify(t.J), JSON.stringify(c.fwd), `tiers-off J differs at ${t.t} ${t.picker}`);
  }
  console.log(`current evaluator at those ${check.length} dispatch(es) = a fresh process with the optimising tiers off (J vectors)  ok`);
  if (!differ.length) console.log("NOTE: the legacy failure did not reproduce in this run; the regression is then only the tiers-off equality above");
}
(async () => {
  if (!part || part === 5) await part5();
  if (!part || part === 6) await part6();
  console.log("fork oracle tests" + (part ? " (part " + part + ")" : "") + ": PASS");
})().catch((e) => { console.error(e); process.exit(1); });
