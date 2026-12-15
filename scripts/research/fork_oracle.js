#!/usr/bin/env node
"use strict";
// Fork oracle for study 1 (docs/experiment-design.md sec. 7, docs/study1-pilot.md): how much is there to gain
// from route choice at a dispatch, pointwise, for that state, candidate list, objective and continuation.
//
// At sampled dispatches of an F0 run: clone the full simulator just before the tick in which the dispatch
// happens, issue each candidate in its own clone (a fresh forcing policy per clone: candidate k for this picker
// at this time, F0 = candidate 0 for every later dispatch, same name, level and flags as F0), run each clone on,
// and score it by the objective
//   J = (completion time of this trip - dispatch time) + sum over the OTHER pickers of the wait seconds they
//       accrue (TrafficGrid agentStats.waitTime) in [dispatch, dispatch + H],     H = 1800 s.
// Completion is the WMS batch completion of the focal trip (InformationLayer.batchEndTimes). If the trip is not
// complete by dispatch + H, the clone runs on until it is (at most another H; still open = censored at 2H).
// Random draws are coupled by event identity (per-entity event streams), so a candidate changes only what its
// route changes.
// Checks, per sampled dispatch: (1) replay: the clone forced to F0's own choice reproduces the original run
// exactly at dispatch + H (KPIs, every picker's position and state, per-stream draw counts); (2) order: the
// candidates evaluated in reverse order, each from a fresh clone of the untouched base, give identical results.
//
//   node scripts/research/fork_oracle.js --seeds 1001-1020 --per-seed 10 [--jobs 16] [--out research/study1/out/fork]
//   node scripts/research/fork_oracle.js --selftest
const fs = require("node:fs");
const path = require("node:path");
const { fork } = require("node:child_process");

const REPO = path.resolve(__dirname, "..", "..");
const H_SEC = 1800;
const argv = process.argv;
const arg = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };

function buildF0(seed, tape, hours) {
  const { buildSim } = require("./log_entries");
  const { frozenShortest } = require("../../src/core/sim/planning/dispatchPolicies");
  const { TAPE_DAYS } = require("./study1_registry");
  return buildSim({ strategy: "RANDOM", pickers: 6, seed, hours, realism: true, forklifts: 2, packers: 4, tape, tapeDays: TAPE_DAYS },
    null, { realism: { batchCancelProb: 0 }, dispatchPolicy: frozenShortest }).sim;
}

function forcing(pickerId, now, k) {
  const { frozenShortest } = require("../../src/core/sim/planning/dispatchPolicies");
  return Object.freeze({ ...frozenShortest, choose: (input) => (input.picker.id === pickerId && input.now === now ? k : 0) });
}

// Everything a replay must reproduce.
function fingerprint(sim) {
  return JSON.stringify({ t: sim.simTime, k: sim.getKpis(), counts: sim.streams.counts(),
    p: sim.pickers.map((p) => [p.id, p.x, p.z, p.phase, p.active, p.stopCursor, p.step, p.elapsed]),
    f: sim.forklifts.map((f) => [f.id, f.x, f.z, f.phase]) });
}
// The replay check. Kept as one function so a test can feed it a tampered replay.
function replayMatches(replayFp, originalFp) {
  return replayFp === originalFp;
}

const waitOf = (sim, id) => { const s = sim.traffic.agentStats.get(id); return s ? s.waitTime : 0; };

// Run one forked candidate from a fresh clone of `base`. Returns J and its parts, plus the fingerprint at t+H.
function evalCandidate(base, d, k, opts = {}) {
  const { cloneSim } = require("./sim_clone");
  const { FIXED_DT } = require("../../src/core/sim");
  const c = cloneSim(base).copy;
  c.dispatchPolicy = forcing(d.picker, d.t, k);
  if (opts.tamper) opts.tamper(c);
  const others = c.pickers.slice(0, c.pickerCount).map((p) => p.id).filter((id) => id !== d.picker);
  const w0 = Object.fromEntries(others.map((id) => [id, waitOf(c, id)]));
  const hEnd = d.t + H_SEC;
  // Three plain stepping phases; every result is read from the clone's own state after its phase, never
  // accumulated in loop locals. (An earlier single loop that tracked batchId/endT/othersWait in locals gave
  // stale values from a previous call under V8's optimising tiers on Node 26.8.1: same fingerprint, J of
  // another candidate. With --no-maglev or --no-turbofan it was correct. See docs/study1-pilot.md.)
  while (c.simTime < d.t - 1e-9) c.step(FIXED_DT);
  const list = c.issuedPlans.get(d.picker);
  const e = list && list[list.length - 1];
  if (!e || Math.abs(e.plan.dispatchTime - d.t) > 1e-9) throw new Error(`fork: the forced dispatch of ${d.picker} at ${d.t} did not happen`);
  const batchId = e.batchId;
  if (opts.check) opts.check(c, e);
  while (c.simTime < hEnd - 1e-9) c.step(FIXED_DT);
  const othersWait = others.reduce((s, id) => s + waitOf(c, id) - w0[id], 0);
  const fp = fingerprint(c);
  while (!c.wms.batchEndTimes.has(batchId) && c.simTime < hEnd + H_SEC - 1e-9) c.step(FIXED_DT);
  const end = c.wms.batchEndTimes.get(batchId);
  const censored = !end;
  const completion = (censored ? c.simTime : end.t) - d.t;
  return { k, J: completion + othersWait, completion, othersWait, censored, fp };
}

// One seed: pass 1 finds the dispatches, pass 2 forks at the sampled ones.
function runSeed(seed, { tape = "train", hours = 4, perSeed = 10, warmupSec = 1200, onlyFirst = 0 } = {}) {
  const { FIXED_DT } = require("../../src/core/sim");
  const { cloneSim } = require("./sim_clone");
  const steps = Math.round(hours * 3600 / FIXED_DT);
  // pass 1
  const s1 = buildF0(seed, tape, hours);
  const found = [];
  for (let i = 1; i <= steps; i++) {
    const before = s1.dispatchLog.length;
    s1.step(FIXED_DT);
    for (let j = before; j < s1.dispatchLog.length; j++) {
      const e = s1.dispatchLog[j];
      found.push({ tick: i, t: e.dispatchTime, picker: e.pickerId, nCand: e.nCandidates });
    }
  }
  const eligible = found.filter((d) => d.nCand >= 2 && d.t >= warmupSec && d.t <= hours * 3600 - 2 * H_SEC);
  // deterministic, evenly spread sample
  const n = Math.min(perSeed, eligible.length);
  const sample = Array.from({ length: n }, (_, j) => eligible[Math.floor((j + 0.5) * eligible.length / n)]);
  const want = onlyFirst ? sample.slice(0, onlyFirst) : sample;
  // pass 2
  const s2 = buildF0(seed, tape, hours);
  const pendingReplay = new Map(); // tick -> [{ rec, fp }]
  const out = [];
  const byTick = new Map();
  for (const d of want) { if (!byTick.has(d.tick)) byTick.set(d.tick, []); byTick.get(d.tick).push(d); }
  const lastTick = Math.max(...want.map((d) => d.tick)) + Math.round(H_SEC / FIXED_DT);
  for (let i = 1; i <= Math.min(steps, lastTick); i++) {
    if (byTick.has(i)) {
      const base = cloneSim(s2).copy;
      for (const d of byTick.get(i)) {
        const fwd = [], rev = [];
        for (let k = 0; k < d.nCand; k++) fwd.push(evalCandidate(base, d, k));
        for (let k = d.nCand - 1; k >= 0; k--) rev.unshift(evalCandidate(base, d, k));
        const orderOk = fwd.every((r, k) => r.J === rev[k].J && r.fp === rev[k].fp);
        const Js = fwd.map((r) => r.J);
        const best = Math.min(...Js), worst = Math.max(...Js);
        const rank0 = Js.filter((x) => x < Js[0] - 1e-9).length + 1; // 1 = F0 is (one of) the best
        const rec = { seed, t: d.t, picker: d.picker, nCand: d.nCand, J: Js, completion: fwd.map((r) => r.completion), othersWait: fwd.map((r) => r.othersWait),
          censored: fwd.map((r) => r.censored), orderMismatch: fwd.map((r, k) => (r.J === rev[k].J && r.fp === rev[k].fp ? null : { revJ: rev[k].J, revCompletion: rev[k].completion, revOthersWait: rev[k].othersWait, fpSame: r.fp === rev[k].fp })), spread: worst - best, f0Rank: rank0, f0Regret: Js[0] - best, orderOk, replayOk: null };
        out.push(rec);
        const tick = i - 1 + Math.round(H_SEC / FIXED_DT) + 0; // the original reaches d.t + H after this many ticks
        if (!pendingReplay.has(tick)) pendingReplay.set(tick, []);
        pendingReplay.get(tick).push({ rec, fp: fwd[0].fp, tTarget: d.t + H_SEC });
      }
    }
    s2.step(FIXED_DT);
    for (const [tick, list] of pendingReplay) {
      for (const pr of list) {
        if (pr.rec.replayOk === null && s2.simTime >= pr.tTarget - 1e-9) pr.rec.replayOk = replayMatches(pr.fp, fingerprint(s2));
      }
      if (list.every((pr) => pr.rec.replayOk !== null)) pendingReplay.delete(tick);
    }
  }
  return { seed, dispatches: found.length, eligible: eligible.length, oneCandidate: found.filter((d) => d.nCand < 2).length, samples: out };
}

function summarize(all) {
  const S = all.flatMap((r) => r.samples);
  const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  const spreads = S.map((s) => s.spread), regrets = S.map((s) => s.f0Regret);
  const rankHist = {};
  for (const s of S) rankHist[s.f0Rank] = (rankHist[s.f0Rank] || 0) + 1;
  return {
    samples: S.length, seeds: all.length, horizonSec: H_SEC,
    replayOk: S.filter((s) => s.replayOk === true).length, orderOk: S.filter((s) => s.orderOk).length,
    censoredCandidates: S.reduce((n, s) => n + s.censored.filter(Boolean).length, 0),
    spreadSec: { mean: spreads.reduce((a, b) => a + b, 0) / S.length, median: q(spreads, 0.5), p90: q(spreads, 0.9), max: Math.max(...spreads), zeroShare: S.filter((s) => s.spread < 1e-9).length / S.length },
    f0RegretSec: { mean: regrets.reduce((a, b) => a + b, 0) / S.length, median: q(regrets, 0.5), p90: q(regrets, 0.9) },
    f0BestShare: S.filter((s) => s.f0Rank === 1).length / S.length, f0RankHist: rankHist,
    dispatchesTotal: all.reduce((n, r) => n + r.dispatches, 0), oneCandidateDispatches: all.reduce((n, r) => n + r.oneCandidate, 0),
  };
}

// ------------------------------------------------------------------------------------------------ selftest
function selftest() {
  const assert = require("node:assert/strict");
  const { cloneSim } = require("./sim_clone");
  const r = runSeed(1001, { hours: 2, perSeed: 2, warmupSec: 1200, onlyFirst: 1 });
  const s = r.samples[0];
  assert(s, "no sampled dispatch");
  console.log(`seed 1001, dispatch of ${s.picker} at ${s.t} s: ${s.nCand} candidates, J ${s.J.map((x) => x.toFixed(1)).join(" / ")} s, spread ${s.spread.toFixed(1)} s, F0 rank ${s.f0Rank}`);
  assert.equal(s.replayOk, true, "replaying F0's choice did not reproduce the original run");
  assert.equal(s.orderOk, true, "the fork result depends on the order the candidates are tried in");
  console.log("replay of F0's choice reproduces the original run at dispatch + H; reversed candidate order gives identical results  ok");
  // Negative control: a replay with one extra draw on a picker stream must be caught by the replay check.
  const { FIXED_DT } = require("../../src/core/sim");
  const sim = buildF0(1001, "train", 2);
  while (sim.simTime < s.t - FIXED_DT - 1e-9) sim.step(FIXED_DT);
  const base = cloneSim(sim).copy;
  const d = { t: s.t, picker: s.picker };
  const clean = evalCandidate(base, d, 0);
  const tampered = evalCandidate(base, d, 0, { tamper: (c) => { c.streams.get("pick.damage", "P1")(); } });
  assert.equal(replayMatches(clean.fp, clean.fp), true);
  assert.equal(replayMatches(tampered.fp, clean.fp), false, "the replay check accepted a tampered replay");
  console.log("negative control: a replay with one extra random draw is rejected by the replay check  ok");
  console.log("fork oracle selftest: PASS");
}

// ------------------------------------------------------------------------------------------------ main
if (require.main === module) {
  if (argv.includes("--selftest")) selftest();
  else if (argv.includes("--child")) {
    const job = JSON.parse(arg("child"));
    const r = runSeed(job.seed, job);
    fs.writeFileSync(job.out, JSON.stringify(r));
  } else {
    const { assertDevelopment, ROLES } = require("./study1_registry");
    const seeds = (arg("seeds", "1001-1020").match(/^(\d+)-(\d+)$/) || []).length
      ? (([, a, b]) => Array.from({ length: b - a + 1 }, (_, i) => +a + i))(arg("seeds", "1001-1020").match(/^(\d+)-(\d+)$/))
      : arg("seeds").split(",").map(Number);
    const tape = arg("tape", ROLES.dev.tape);
    for (const s of seeds) assertDevelopment(s, tape);
    const outDir = path.resolve(arg("out", path.join(REPO, "research", "study1", "out", "fork")));
    fs.mkdirSync(outDir, { recursive: true });
    const perSeed = Number(arg("per-seed", 10)), jobs = Number(arg("jobs", 16));
    const queue = seeds.slice();
    let running = 0, failed = 0;
    const t0 = Date.now();
    const next = () => {
      if (!queue.length) {
        if (running) return;
        const all = seeds.map((s) => JSON.parse(fs.readFileSync(path.join(outDir, `fork_s${s}.json`), "utf8")));
        const sum = summarize(all);
        fs.writeFileSync(path.join(outDir, "summary.json"), JSON.stringify(sum, null, 1));
        console.log(JSON.stringify(sum, null, 1));
        console.log(`fork oracle: ${((Date.now() - t0) / 1000).toFixed(0)} s, ${failed} failed`);
        process.exit(failed || sum.replayOk !== sum.samples || sum.orderOk !== sum.samples ? 1 : 0);
      }
      const seed = queue.shift(); running++;
      const out = path.join(outDir, `fork_s${seed}.json`);
      if (fs.existsSync(out) && !argv.includes("--force")) { running--; return next(); }
      const c = fork(__filename, ["--child", JSON.stringify({ seed, tape, perSeed, out })], { stdio: ["ignore", "ignore", "inherit", "ipc"] });
      c.on("exit", (code) => { running--; if (code) { failed++; console.error("FAILED seed", seed); } next(); });
    };
    for (let i = 0; i < jobs; i++) next();
  }
}

module.exports = { runSeed, evalCandidate, replayMatches, fingerprint, summarize, H_SEC };
