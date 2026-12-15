#!/usr/bin/env node
"use strict";
// Fork oracle for study 1 (docs/study1/experiment-design.md sec. 7; docs/study1/pilot.md sec. 5; docs/study1/harness-2c.md
// sec. 1 and 2): how much there is to gain from route choice at a dispatch, pointwise, for that state, candidate
// list, objective and continuation.
//
// At sampled dispatches of an F0 run: clone the full simulator just before the tick in which the dispatch
// happens, issue each candidate in its own clone (a fresh forcing policy per clone: candidate k for this picker
// at this time, F0 = candidate 0 for every later dispatch, same name, level and flags as F0), run each clone on,
// and score it.
//
// The objective J (precise definition, docs/study1/harness-2c.md sec. 1):
//   t0      the dispatch time (sim seconds, end of the tick in which the policy was called)
//   H       1800 s
//   completion = T_end - t0, where T_end is the WMS completion of the focal trip: InformationLayer.batchEndTimes
//           [batchId].t, written by cmdCompleteBatch at the end of the unload at the pack station (so it includes
//           setup, walking, picking, all of the focal picker's own waits, the packing-queue wait and the unload).
//           A trip that the WMS ends as cancelled is flagged (endCancelled). If the trip is not ended by t0 + 2H,
//           T_end := t0 + 2H and the candidate is censored: its completion, J, and any regret or rank that uses
//           it are lower bounds.
//   othersWait = sum over the OTHER staffed pickers of the increase of TrafficGrid agentStats.waitTime over
//           [t0, t0 + H]. waitTime is the lock and queue wait: every TrafficGrid.recordWait (aisle occupancy,
//           aisle queue, forklift in aisle or waiting, refuge of a picker in an aisle mouth, packing queue,
//           acknowledging a yield, ...) and the deadlock back-off seconds (tryStepPicker, booked without a
//           blocker). It EXCLUDES motion waits (recordMotionWait: the movement kernel capped the speed to zero
//           behind a peer), which go to agentStats.motionWaitTime; that term is logged separately as
//           othersMotionWait and is not in J. Forklift waits are not in J.
//   J = completion + othersWait.   Note the two horizons: the others' term stops at t0 + H, completion at 2H.
//
// Checks, per sampled dispatch:
//   (1) replay: the clone forced to F0's own choice reproduces the original run exactly at t0 + 300, 600, ...,
//       t0 + H: a digest of the WHOLE simulator state (sim_clone.stateDigest: every queue, aisle lock, WMS map,
//       random stream word, in insertion order), not a summary;
//   (2) order: the candidates evaluated in reverse order, each from a fresh clone of the untouched base, give
//       identical J, both terms, and state digest at t0 + H;
//   (3) inputs: the shared inputs (sim_clone.INPUT_FIELDS, deep) have the same digest before and after;
//   (4) base: the base clone's state digest is unchanged by evaluating candidates from it;
//   (5) functions: the function-valued properties reachable from the sim state, which clones share by
//       reference, are exactly FUNCTION_WHITELIST.
//
//   node scripts/research/fork_oracle.js --seeds 1001-1020 --per-seed 10 [--jobs 5] [--out research/study1/out/fork2c]
//        [--labels]          per-entry waiting labels and features (separate files; docs/study1/harness-2c.md sec. 1)
//   node scripts/research/fork_oracle.js --compare-processes --seeds 1015,1003 [--out dir]
//        J and both terms: warmed process (whole seed) vs a fresh process per dispatch vs V8 tiers restricted
//   node scripts/research/fork_oracle.js --selftest
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { fork, spawnSync } = require("node:child_process");

const REPO = path.resolve(__dirname, "..", "..");
const H_SEC = 1800;
const CHECK_EVERY_SEC = 300;
const WARMUP_SEC = 1200;
const argv = process.argv;
const arg = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };

// Function-valued properties reachable from an F0 sim's state (sim_clone.sharedFunctionPaths), and why sharing
// them between clones is safe. Anything else refuses to run.
const FUNCTION_WHITELIST = Object.freeze({
  "sim.dispatchPolicy.choose": "replaced in every clone by a fresh forcing policy before the clone steps",
  "sim.ordersOf": "pure: (container) => unique order ids of container.cartons (WarehouseSim constructor)",
  "sim.planning.classify": "closes over the ORIGINAL TrafficGrid but reads only its static geometry (classify)",
  "sim.planning.handlingTime": "closes over the original config object; config is not written during a run",
  "sim.planning.setupSecFor": "closes over the original config object; config is not written during a run",
});
const TIERS_OFF = ["--no-maglev", "--no-turbofan"];

function codeHash() {
  const h = crypto.createHash("sha256");
  for (const f of ["scripts/research/fork_oracle.js", "scripts/research/sim_clone.js", "scripts/research/log_entries.js",
    "src/core/sim/WarehouseSim.js", "src/core/sim/InformationLayer.js", "src/core/footwear/TrafficGrid.js"]) h.update(f + "\0" + fs.readFileSync(path.join(REPO, f)));
  for (const d of ["src/core/sim/movement", "src/core/sim/planning", "src/core/sim/subsystems"]) for (const f of fs.readdirSync(path.join(REPO, d)).sort()) h.update(f + "\0" + fs.readFileSync(path.join(REPO, d, f)));
  return h.digest("hex").slice(0, 16);
}

function buildF0(seed, tape, hours) {
  const { buildSim } = require("./log_entries");
  const { frozenShortest } = require("../../src/core/sim/planning/dispatchPolicies");
  const { TAPE_DAYS } = require("./study1_registry");
  return buildSim({ strategy: "RANDOM", pickers: 6, seed, hours, realism: true, forklifts: 2, packers: 4, tape, tapeDays: TAPE_DAYS },
    null, { realism: { batchCancelProb: 0 }, dispatchPolicy: frozenShortest }).sim;
}

// Candidate k for this picker at this time, 0 for every other dispatch. `onFocal` sees the policy input of the
// focal dispatch (features are taken from it: the allow-listed candidate views and batch, plus an L2 observation).
function forcing(pickerId, now, k, onFocal = null) {
  const { frozenShortest } = require("../../src/core/sim/planning/dispatchPolicies");
  return Object.freeze({ ...frozenShortest, choose: (input) => {
    if (input.picker.id === pickerId && input.now === now) { if (onFocal) onFocal(input); return k; }
    return 0;
  } });
}

// Everything a replay must reproduce: the digest of the whole simulator state (sim_clone.stateDigest), with the
// per-field digests so a mismatch names the field.
function fingerprint(sim) {
  const { stateDigest } = require("./sim_clone");
  const d = stateDigest(sim);
  return JSON.stringify({ t: sim.simTime, all: d.all, fields: d.fields });
}
// The replay check. Kept as one function so a test can feed it a tampered replay.
function replayMatches(replayFp, originalFp) {
  return replayFp === originalFp;
}
function fpDiff(a, b) {
  const A = JSON.parse(a), B = JSON.parse(b);
  return Object.keys({ ...A.fields, ...B.fields }).filter((k) => A.fields[k] !== B.fields[k]).concat(A.t !== B.t ? ["simTime"] : []);
}

const statOf = (sim, id) => sim.traffic.agentStats.get(id) || {};
const waitOf = (sim, id) => statOf(sim, id).waitTime || 0;
const motionWaitOf = (sim, id) => statOf(sim, id).motionWaitTime || 0;

// Run one forked candidate from a fresh clone of `base`. Returns J, its parts, the state digest at t0 + H and,
// for opts.trajectory, the digests at t0 + CHECK_EVERY_SEC, ... For opts.labels, the focal trip's aisle entry
// attempts (log_entries EntryLogger, installed on the clone only) and the dispatch features.
function evalCandidate(base, d, k, opts = {}) {
  const { cloneSim } = require("./sim_clone");
  const { FIXED_DT } = require("../../src/core/sim");
  const c = cloneSim(base).copy;
  let focalInput = null;
  c.dispatchPolicy = forcing(d.picker, d.t, k, opts.labels ? (input) => {
    const { observe } = require("../../src/core/sim/planning/observe");
    focalInput = { candidates: input.candidates, batch: input.batch, observation: observe(c, "L2", d.picker) };
  } : null);
  if (opts.tamper) opts.tamper(c);
  let logger = null;
  const entries = [];
  if (opts.labels) {
    const { EntryLogger } = require("./log_entries");
    logger = new EntryLogger(c, { labels: true }, (r) => { if (r.picker === d.picker && (r.type === "entry" || r.type === "tripEnd")) entries.push(r); }, {});
    c.callbacks.onPickerWaveStart = (p) => logger.onWaveStart(p);
    c.callbacks.onPickerWaveComplete = (p, info) => logger.onWaveComplete(p, info);
    // The logger is attached mid-run: a delayed or paper confirmation queued before it was attached is flushed
    // later and the logger would refuse it ("never queued"). Register such a confirmation as a trip-0 placeholder
    // first (outermost wrapper, sim behaviour untouched); trip-0 records never reach the focal-trip labels.
    const inner = c.wms._applyConfirmPick;
    c.wms._applyConfirmPick = function (actor, args) {
      const ps = logger.ps.get(actor.id);
      if (ps && !logger.inConfirm && !ps.scanQ.some((e) => e.taskId === args.taskId)) {
        ps.scanQ.push({ trip: 0, wave: null, stop: null, aisle: null, taskId: args.taskId, channel: actor.activeChannel || actor.deviceType, pickT: NaN, preAttach: true });
      }
      return inner.call(this, actor, args);
    };
  }
  const step = () => { c.step(FIXED_DT); if (logger) logger.afterTick(); };
  const others = c.pickers.slice(0, c.pickerCount).map((p) => p.id).filter((id) => id !== d.picker);
  const w0 = Object.fromEntries(others.map((id) => [id, waitOf(c, id)]));
  const m0 = Object.fromEntries(others.map((id) => [id, motionWaitOf(c, id)]));
  const hEnd = d.t + H_SEC;
  // Plain stepping phases; every result is read from the clone's own state after its phase, never accumulated in
  // loop locals (docs/study1/pilot.md sec. 6 item 3; test_fork_oracle.js keeps the original case as a regression).
  while (c.simTime < d.t - 1e-9) step();
  const list = c.issuedPlans.get(d.picker);
  const e = list && list[list.length - 1];
  if (!e || Math.abs(e.plan.dispatchTime - d.t) > 1e-9) throw new Error(`fork: the forced dispatch of ${d.picker} at ${d.t} did not happen`);
  const batchId = e.batchId;
  if (opts.check) opts.check(c, e);
  const trajectory = [];
  if (opts.trajectory) {
    for (let m = 1; m * CHECK_EVERY_SEC < H_SEC; m++) {
      while (c.simTime < d.t + m * CHECK_EVERY_SEC - 1e-9) step();
      trajectory.push(fingerprint(c));
    }
  }
  while (c.simTime < hEnd - 1e-9) step();
  const othersWait = others.reduce((s, id) => s + waitOf(c, id) - w0[id], 0);
  const othersMotionWait = others.reduce((s, id) => s + motionWaitOf(c, id) - m0[id], 0);
  const fp = opts.noFingerprint ? null : fingerprint(c);
  if (opts.trajectory) trajectory.push(fp);
  while (!c.wms.batchEndTimes.has(batchId) && c.simTime < hEnd + H_SEC - 1e-9) step();
  const end = c.wms.batchEndTimes.get(batchId);
  const censored = !end;
  const completion = (censored ? c.simTime : end.t) - d.t;
  // Focal lines confirmed by the WMS for this trip (a short or partial pick re-queues the remainder as a new
  // trip, WarehouseSim pendingBatches `/r`, so this can differ between candidates).
  const linesConfirmed = e.taskIds.filter((id) => c.wms.confirmTimes.has(id)).length;
  const out = { k, J: completion + othersWait, completion, othersWait, othersMotionWait, censored, endCancelled: Boolean(end && end.cancelled),
    linesConfirmed, linesPlanned: e.taskIds.length, fp, trajectory: opts.trajectory ? trajectory : undefined };
  if (logger) {
    logger.finish();
    out.labels = { entries: entries.filter((r) => r.type === "entry" && r.trip === 1), input: focalInput, plan: e.plan };
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ labels
// Features and labels for a learned model (docs/study1/experiment-design.md sec. 6: separate stores, joined only in
// training code). Join key: `${sampleId}/${k}/${aisleId}#${occurrence}` (occurrence counts that aisle's visits in
// the candidate's planned order, and that aisle's entry attempts in the realised order). Features use only the
// allow-listed policy input (candidate views, batch) and the focal L2 observation at the dispatch; the planned
// visit timetable is propagated with the nominal planning context (no hidden state).
function labelRows(sampleId, d, fwd, planning) {
  const { propagateCandidate } = require("../../src/core/sim/planning/propagate");
  const features = [], labels = [];
  const input = fwd.find((r) => r.labels && r.labels.input).labels.input;
  features.push({ type: "dispatch", sampleId, seed: d.seed, t: d.t, picker: d.picker, nCand: d.nCand, observation: input.observation, batch: input.batch });
  fwd.forEach((r) => {
    const cand = input.candidates[r.k];
    const prop = propagateCandidate(cand, { startTime: d.t, setupSec: planning.setupSecFor(input.batch.stops.length), speed: planning.speed, classify: planning.classify, handlingTime: planning.handlingTime });
    const occ = new Map();
    features.push({ type: "candidate", sampleId, k: r.k, candidate: cand, plannedDurationSec: prop.durationSec, plannedVisits: prop.visits.length });
    for (const v of prop.visits) {
      const n = (occ.get(v.aisleId) || 0) + 1; occ.set(v.aisleId, n);
      features.push({ type: "visit", key: `${sampleId}/${r.k}/${v.aisleId}#${n}`, sampleId, k: r.k, index: v.index, aisleId: v.aisleId, occurrence: n,
        entryDir: v.entryDir, entrySide: v.entrySide, mode: v.mode, onUnloadLeg: v.onUnloadLeg, plannedArrivalOffsetSec: v.arrivalTime - d.t, plannedInsideSec: v.insideSec, stops: v.stops.length });
    }
    labels.push({ type: "candidate", sampleId, k: r.k, J: r.J, completion: r.completion, othersWait: r.othersWait, othersMotionWait: r.othersMotionWait, censored: r.censored,
      endCancelled: r.endCancelled, linesConfirmed: r.linesConfirmed });
    const occR = new Map();
    for (const en of r.labels.entries) {
      const n = (occR.get(en.aisle) || 0) + 1; occR.set(en.aisle, n);
      labels.push({ type: "entry", key: `${sampleId}/${r.k}/${en.aisle}#${n}`, sampleId, k: r.k, aisleId: en.aisle, occurrence: n,
        wantOffsetSec: en.wantT - d.t, enterOffsetSec: en.enterT === null ? null : en.enterT - d.t, waitedSec: en.waited, gaveUp: Boolean(en.gaveUp), giveUpReason: en.giveUpReason || null,
        censored: Boolean(en.censored), waitByKind: en.waitByKind || null });
    }
  });
  return { features, labels };
}

// ------------------------------------------------------------------------------------------------ one seed
// Pass 1 finds and classifies every dispatch; pass 2 forks at the sampled ones.
function classify(d, hours) {
  if (d.t < WARMUP_SEC) return "preWarmup";
  if (d.nCand < 2) return "single";
  if (d.t > hours * 3600 - 2 * H_SEC) return "boundary";
  return "eligible";
}

function passOne(seed, tape, hours) {
  const { FIXED_DT } = require("../../src/core/sim");
  const steps = Math.round(hours * 3600 / FIXED_DT);
  const s1 = buildF0(seed, tape, hours);
  const found = [];
  for (let i = 1; i <= steps; i++) {
    const before = s1.dispatchLog.length;
    s1.step(FIXED_DT);
    for (let j = before; j < s1.dispatchLog.length; j++) {
      const e = s1.dispatchLog[j];
      found.push({ tick: i, t: e.dispatchTime, picker: e.pickerId, nCand: e.nCandidates, cls: classify({ t: e.dispatchTime, nCand: e.nCandidates }, hours) });
    }
  }
  return found;
}

function runSeed(seed, { tape = "train", hours = 4, perSeed = 10, onlyFirst = 0, only = null, labels = false, reverse = true } = {}) {
  const { FIXED_DT } = require("../../src/core/sim");
  const { cloneSim, stateDigest, inputsDigest, sharedFunctionPaths } = require("./sim_clone");
  const steps = Math.round(hours * 3600 / FIXED_DT);
  const found = passOne(seed, tape, hours);
  const accounting = { total: found.length, preWarmup: 0, single: 0, boundary: 0, eligible: 0 };
  for (const d of found) accounting[d.cls]++;
  const eligible = found.filter((d) => d.cls === "eligible");
  const n = Math.min(perSeed, eligible.length);
  const sample = Array.from({ length: n }, (_, j) => eligible[Math.floor((j + 0.5) * eligible.length / n)]); // deterministic, evenly spread
  let want = onlyFirst ? sample.slice(0, onlyFirst) : sample;
  if (only) want = want.filter((d) => only.some((o) => Math.abs(o.t - d.t) < 1e-9 && o.picker === d.picker));
  accounting.sampled = want.length;
  // pass 2
  const s2 = buildF0(seed, tape, hours);
  const fns = sharedFunctionPaths(s2);
  const unknownFns = fns.filter((f) => !(f in FUNCTION_WHITELIST));
  if (unknownFns.length) throw new Error(`fork: functions shared between clones not in FUNCTION_WHITELIST: ${unknownFns.join(", ")}`);
  const inputs0 = inputsDigest(s2);
  const pendingReplay = []; // { rec, targets: [{ t, fp }] }
  const out = [];
  const labelOut = { features: [], labels: [] };
  const byTick = new Map();
  for (const d of want) { if (!byTick.has(d.tick)) byTick.set(d.tick, []); byTick.get(d.tick).push(d); }
  const lastTick = want.length ? Math.max(...want.map((d) => d.tick)) + Math.round(H_SEC / FIXED_DT) : 0;
  for (let i = 1; i <= Math.min(steps, lastTick); i++) {
    if (byTick.has(i)) {
      const base = cloneSim(s2).copy;
      const baseDigest0 = stateDigest(base).all;
      for (const d of byTick.get(i)) {
        const sampleId = `${seed}@${d.t}/${d.picker}`;
        const fwd = [], rev = [];
        for (let k = 0; k < d.nCand; k++) fwd.push(evalCandidate(base, d, k, { trajectory: k === 0, labels }));
        if (reverse) for (let k = d.nCand - 1; k >= 0; k--) rev.unshift(evalCandidate(base, d, k));
        const same = (a, b) => a.J === b.J && a.completion === b.completion && a.othersWait === b.othersWait && a.fp === b.fp;
        const orderOk = reverse ? fwd.every((r, k) => same(r, rev[k])) : null;
        const Js = fwd.map((r) => r.J);
        let best = 0;
        for (let k = 1; k < Js.length; k++) if (Js[k] < Js[best] - 1e-9) best = k;
        const worst = Math.max(...Js);
        const rank0 = Js.filter((x) => x < Js[0] - 1e-9).length + 1; // 1 = F0 is (one of) the best
        const rec = { sampleId, seed, t: d.t, picker: d.picker, nCand: d.nCand, J: Js, completion: fwd.map((r) => r.completion), othersWait: fwd.map((r) => r.othersWait),
          othersMotionWait: fwd.map((r) => r.othersMotionWait), censored: fwd.map((r) => r.censored), endCancelled: fwd.map((r) => r.endCancelled),
          linesConfirmed: fwd.map((r) => r.linesConfirmed), linesPlanned: fwd[0].linesPlanned,
          orderMismatch: reverse ? fwd.map((r, k) => (same(r, rev[k]) ? null : { revJ: rev[k].J, revCompletion: rev[k].completion, revOthersWait: rev[k].othersWait, fieldsDiffer: fpDiff(r.fp, rev[k].fp) })) : null,
          spread: worst - Js[best], best, f0Rank: rank0, f0Regret: Js[0] - Js[best],
          f0RegretFocal: fwd[0].completion - fwd[best].completion, f0RegretOthers: fwd[0].othersWait - fwd[best].othersWait,
          boundOnly: fwd.some((r) => r.censored), orderOk, replayOk: null, replayFirstMismatch: null, baseUnchanged: null };
        rec.baseUnchanged = stateDigest(base).all === baseDigest0;
        out.push(rec);
        if (labels) { const L = labelRows(sampleId, { ...d, seed }, fwd, s2.planning); labelOut.features.push(...L.features); labelOut.labels.push(...L.labels); }
        pendingReplay.push({ rec, targets: fwd[0].trajectory.map((fp, m) => ({ t: d.t + (m + 1) * CHECK_EVERY_SEC, fp })) });
      }
    }
    s2.step(FIXED_DT);
    for (const pr of pendingReplay) {
      if (pr.rec.replayOk !== null) continue;
      const tg = pr.targets.find((x) => !x.done && s2.simTime >= x.t - 1e-9);
      if (!tg) continue;
      tg.done = true;
      const fpo = fingerprint(s2);
      if (!replayMatches(tg.fp, fpo)) { pr.rec.replayOk = false; pr.rec.replayFirstMismatch = { t: tg.t, fieldsDiffer: fpDiff(tg.fp, fpo) }; }
      else if (pr.targets.every((x) => x.done)) pr.rec.replayOk = true;
    }
  }
  const inputsOk = inputsDigest(s2) === inputs0;
  return { seed, code: codeHash(), node: process.version, execArgv: process.execArgv, dispatches: found.length, accounting, sharedFunctions: fns, inputsOk,
    eligible: eligible.length, oneCandidate: accounting.single, samples: out, labels: labels ? labelOut : undefined };
}

// ------------------------------------------------------------------------------------------------ summary
function summarize(all) {
  const S = all.flatMap((r) => r.samples);
  const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const spreads = S.map((s) => s.spread), regrets = S.map((s) => s.f0Regret);
  const rankHist = {};
  for (const s of S) rankHist[s.f0Rank] = (rankHist[s.f0Rank] || 0) + 1;
  const acc = { total: 0, preWarmup: 0, single: 0, boundary: 0, eligible: 0, sampled: 0 };
  for (const r of all) for (const k of Object.keys(acc)) acc[k] += r.accounting[k];
  const post = acc.total - acc.preWarmup;
  // Per seed, each sampled dispatch stands for eligible/sampled dispatches of that seed. The weighted mean regret
  // over the eligible dispatches, then over every post-warm-up dispatch whose regret is known (single-candidate
  // dispatches have regret 0 by definition; boundary dispatches are unknown and excluded, NOT counted as 0).
  let wSum = 0, wReg = 0, wFoc = 0, wOth = 0;
  for (const r of all) {
    if (!r.samples.length) continue;
    const w = r.accounting.eligible / r.samples.length;
    for (const s of r.samples) { wSum += w; wReg += w * s.f0Regret; wFoc += w * s.f0RegretFocal; wOth += w * s.f0RegretOthers; }
  }
  const eligMean = wSum ? wReg / wSum : null;
  return {
    samples: S.length, seeds: all.length, horizonSec: H_SEC, code: [...new Set(all.map((r) => r.code))],
    replayOk: S.filter((s) => s.replayOk === true).length, orderOk: S.filter((s) => s.orderOk).length,
    baseUnchanged: S.filter((s) => s.baseUnchanged).length, inputsOkSeeds: all.filter((r) => r.inputsOk).length,
    censoredCandidates: S.reduce((n, s) => n + s.censored.filter(Boolean).length, 0), boundOnlySamples: S.filter((s) => s.boundOnly).length,
    endCancelledCandidates: S.reduce((n, s) => n + s.endCancelled.filter(Boolean).length, 0),
    linesConfirmedDifferSamples: S.filter((s) => new Set(s.linesConfirmed).size > 1).length,
    spreadSec: { mean: mean(spreads), median: q(spreads, 0.5), p90: q(spreads, 0.9), max: Math.max(...spreads), zeroShare: S.filter((s) => s.spread < 1e-9).length / S.length },
    f0RegretSec: { mean: mean(regrets), median: q(regrets, 0.5), p90: q(regrets, 0.9),
      meanFocalPart: mean(S.map((s) => s.f0RegretFocal)), meanOthersPart: mean(S.map((s) => s.f0RegretOthers)),
      weightedEligibleMean: eligMean, weightedFocalPart: wSum ? wFoc / wSum : null, weightedOthersPart: wSum ? wOth / wSum : null,
      meanOverKnownPostWarmup: eligMean === null ? null : (eligMean * acc.eligible) / (acc.eligible + acc.single) },
    f0BestShare: S.filter((s) => s.f0Rank === 1).length / S.length, f0RankHist: rankHist,
    accounting: { ...acc, postWarmup: post,
      share: { single: acc.single / post, boundary: acc.boundary / post, eligible: acc.eligible / post, sampledOfEligible: acc.sampled / acc.eligible,
        regretKnown: (acc.single + acc.eligible) / post } },
    dispatchesTotal: acc.total, oneCandidateDispatches: acc.single,
  };
}

// ------------------------------------------------------------------------------------------------ process comparison
// The same dispatches evaluated (a) warmed: in one process after the whole seed, as the production run does;
// (b) fresh: one new process per dispatch, which builds the sim, steps to the dispatch tick and forks only there;
// (c) tiers restricted: (a) under node --no-maglev --no-turbofan. J and both terms must be bit-identical.
function compareProcesses(seeds, outDir, perSeed) {
  fs.mkdirSync(outDir, { recursive: true });
  const res = [];
  for (const seed of seeds) {
    const run = (execArgv, extra, tag) => {
      const out = path.join(outDir, `cmp_${tag}_s${seed}.json`);
      const r = spawnSync(process.execPath, [...execArgv, __filename, "--child", JSON.stringify({ seed, tape: "train", perSeed, out, reverse: false, ...extra })], { stdio: "inherit" });
      if (r.status) throw new Error(`compare: ${tag} seed ${seed} exited ${r.status}`);
      return JSON.parse(fs.readFileSync(out, "utf8"));
    };
    const warmed = run([], {}, "warmed");
    const tiers = run(TIERS_OFF, {}, "tiersOff");
    const fresh = warmed.samples.map((s, j) => run([], { only: [{ t: s.t, picker: s.picker }] }, `fresh${j}`).samples[0]);
    const key = (s) => JSON.stringify([s.J, s.completion, s.othersWait]);
    for (let j = 0; j < warmed.samples.length; j++) {
      const w = warmed.samples[j];
      res.push({ seed, t: w.t, picker: w.picker, nCand: w.nCand, freshSame: key(w) === key(fresh[j]), tiersOffSame: key(w) === key(tiers.samples[j]) });
    }
  }
  return res;
}

// ------------------------------------------------------------------------------------------------ selftest
function selftest() {
  const assert = require("node:assert/strict");
  const { cloneSim } = require("./sim_clone");
  const r = runSeed(1001, { hours: 2, perSeed: 2, onlyFirst: 1 });
  const s = r.samples[0];
  assert(s, "no sampled dispatch");
  console.log(`seed 1001, dispatch of ${s.picker} at ${s.t} s: ${s.nCand} candidates, J ${s.J.map((x) => x.toFixed(1)).join(" / ")} s, spread ${s.spread.toFixed(1)} s, F0 rank ${s.f0Rank}`);
  assert.equal(s.replayOk, true, `replaying F0's choice did not reproduce the original run: ${JSON.stringify(s.replayFirstMismatch)}`);
  assert.equal(s.orderOk, true, "the fork result depends on the order the candidates are tried in");
  assert.equal(s.baseUnchanged, true, "evaluating candidates changed the base clone");
  assert.equal(r.inputsOk, true, "the shared inputs changed during the run");
  console.log("replay of F0's choice reproduces the whole-state digest at t0 + 300 ... t0 + H; reversed order identical; base and shared inputs unchanged  ok");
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
    if (r.labels) {
      const dir = path.dirname(job.out);
      fs.mkdirSync(path.join(dir, "features"), { recursive: true }); fs.mkdirSync(path.join(dir, "labels"), { recursive: true });
      fs.writeFileSync(path.join(dir, "features", `fork_features_s${job.seed}.jsonl`), r.labels.features.map((x) => JSON.stringify(x)).join("\n") + "\n");
      fs.writeFileSync(path.join(dir, "labels", `fork_labels_s${job.seed}.jsonl`), r.labels.labels.map((x) => JSON.stringify(x)).join("\n") + "\n");
      r.labels = { features: r.labels.features.length, labels: r.labels.labels.length };
    }
    fs.writeFileSync(job.out, JSON.stringify(r));
  } else {
    const { assertDevelopment, ROLES } = require("./study1_registry");
    const sArg = arg("seeds", "1001-1020");
    const m = sArg.match(/^(\d+)-(\d+)$/);
    const seeds = m ? Array.from({ length: +m[2] - +m[1] + 1 }, (_, i) => +m[1] + i) : sArg.split(",").map(Number);
    const tape = arg("tape", ROLES.dev.tape);
    for (const s of seeds) assertDevelopment(s, tape);
    const outDir = path.resolve(arg("out", path.join(REPO, "research", "study1", "out", "fork2c")));
    fs.mkdirSync(outDir, { recursive: true });
    const perSeed = Number(arg("per-seed", 10)), jobs = Number(arg("jobs", 5));
    if (argv.includes("--compare-processes")) {
      const res = compareProcesses(seeds, outDir, Number(arg("per-seed", 4)));
      fs.writeFileSync(path.join(outDir, "compare_processes.json"), JSON.stringify(res, null, 1));
      const bad = res.filter((x) => !x.freshSame || !x.tiersOffSame);
      console.log(`compare processes: ${res.length} dispatches; fresh = warmed ${res.filter((x) => x.freshSame).length}/${res.length}; tiers-off = warmed ${res.filter((x) => x.tiersOffSame).length}/${res.length}`);
      process.exit(bad.length ? 1 : 0);
    }
    const labels = argv.includes("--labels");
    const code = codeHash();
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
        const ok = !failed && sum.replayOk === sum.samples && sum.orderOk === sum.samples && sum.baseUnchanged === sum.samples && sum.inputsOkSeeds === sum.seeds;
        process.exit(ok ? 0 : 1);
      }
      const seed = queue.shift(); running++;
      const out = path.join(outDir, `fork_s${seed}.json`);
      // A cached result is reused only if it was made by the same code (hash of the evaluator and the simulator).
      if (fs.existsSync(out) && !argv.includes("--force")) {
        let ok = false;
        try { ok = JSON.parse(fs.readFileSync(out, "utf8")).code === code; } catch (e) { ok = false; }
        if (ok) { running--; return next(); }
      }
      const c = fork(__filename, ["--child", JSON.stringify({ seed, tape, perSeed, out, labels })], { stdio: ["ignore", "ignore", "inherit", "ipc"] });
      c.on("exit", (code2) => { running--; if (code2) { failed++; console.error("FAILED seed", seed); } next(); });
    };
    for (let i = 0; i < jobs; i++) next();
  }
}

module.exports = { runSeed, evalCandidate, replayMatches, fingerprint, fpDiff, summarize, H_SEC, CHECK_EVERY_SEC, FUNCTION_WHITELIST, buildF0, forcing, passOne, labelRows, codeHash };
