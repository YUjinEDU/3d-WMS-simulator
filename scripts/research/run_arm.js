#!/usr/bin/env node
"use strict";
// One run of one study-1 arm (docs/experiment-design.md sec. 3-10, docs/study1-pilot.md) -> one JSON record.
//
//   node scripts/research/run_arm.js --arm M2-L2 --seed 1001 [--tape train --tape-days 12] [--pickers 6]
//        [--strategy RANDOM] [--hours 4] [--warmup-min 20] [--mode normal|no-conflict] [--out file.json]
//        [--tuning research/study1/tuned.json | --tuning-json '{"M1":{...},"M2":{...}}'] [--no-entries]
//   node scripts/research/run_arm.js --matrix --arms F0,M1-L2 --seeds 1001-1020 --tape train
//        [--modes normal,no-conflict] [--jobs 16] --out <dir> [--force]
//   node scripts/research/run_arm.js --selftest
//
// Arms: F0, random-tie, M1-L1, M1-L2, M2-L1, M2-L2, static, shuffled (src/core/sim/planning/studyArms.js);
// reference lines (not arms): shipped, frozen-shipped (shipped with freezePlan).
// Every run: batchCancelProb 0; arms run with fifoBatch and freezePlan (declared by the policy).
//
// Primary endpoint: lines picked in the window [warm-up, end] / (pickers x window hours). A line counts at
// its pick (trueInventory.kpi.picked, incremented when the picker takes the unit), so a trip straddling the
// warm-up boundary contributes the lines it picks after the boundary.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { fork } = require("node:child_process");
const assert = require("node:assert/strict");

const REPO = path.resolve(__dirname, "..", "..");
const STUDY_DIR = path.join(REPO, "research", "study1");
const DEFAULTS = Object.freeze({
  strategy: "RANDOM", pickers: 6, hours: 4, warmupMin: 20, tape: "train", tapeDays: 12, mode: "normal", binMin: 10,
  forklifts: 2, packers: 4, entries: true,
  tuningFile: path.join(STUDY_DIR, "tuned.json"),
  matchedTuningFile: path.join(STUDY_DIR, "tuned_matched.json"),
  staticFile: path.join(STUDY_DIR, "static_table.json"),
  bankFile: path.join(STUDY_DIR, "out", "donor_bank.json"),
});
const REFERENCE = ["shipped", "frozen-shipped"];
const LIVENESS_SEC = 600;

const argv = process.argv;
const arg = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 && argv[i + 1] !== undefined && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const flag = (n) => argv.includes("--" + n);
const list = (s) => String(s).split(",").map((x) => x.trim()).filter(Boolean);
function seedList(s) {
  const out = [];
  for (const part of list(s)) { const m = /^(\d+)-(\d+)$/.exec(part); if (m) for (let k = +m[1]; k <= +m[2]; k++) out.push(k); else out.push(+part); }
  return out;
}
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const fileHash = (f) => (f && fs.existsSync(f) ? sha(fs.readFileSync(f)).slice(0, 16) : null);
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const q = (arr, p) => { if (!arr.length) return null; const s = arr.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

function codeHash() {
  const files = [
    ...fs.readdirSync(path.join(REPO, "src/core/sim/planning")).filter((f) => f.endsWith(".js")).map((f) => "src/core/sim/planning/" + f),
    "src/core/sim/WarehouseSim.js", "src/core/sim/InformationLayer.js", "src/core/footwear/TrafficGrid.js", "src/core/footwear/routing.js",
    "scripts/research/run_arm.js", "scripts/research/no_conflict.js", "scripts/research/log_entries.js", "scripts/research/wave_tapes.js",
  ];
  const h = crypto.createHash("sha256");
  for (const f of files.sort()) h.update(f + "\0" + fs.readFileSync(path.join(REPO, f)));
  return h.digest("hex").slice(0, 16);
}

// Per-level predictor tuning for an arm: tuned.json holds { "M1-L1": {...}, "M1-L2": {...}, "M2-L1": {...}, "M2-L2": {...} }.
// `shuffled` uses the M2-L2 tuning (same predictor, same level). Inline --tuning-json overrides it.
// Matched arms (M1f-*, M2f-*) read ONE set per method from tuned_matched.json { selected: { M1f: {...}, M2f: {...} } },
// the same for all four levels (tuned once at L1, scripts/research/tune.js --matched).
function tuningFor(arm, cfg) {
  if (cfg.tuning) return { tuning: cfg.tuning, source: "inline" };
  const pa = require("../../src/core/sim/planning/studyArms").parseArm(arm);
  if (pa && pa.matched) {
    if (!fs.existsSync(cfg.matchedTuningFile)) return { tuning: {}, source: "defaults" };
    const sel = readJson(cfg.matchedTuningFile).selected[pa.method + "f"];
    if (!sel) return { tuning: {}, source: "defaults" };
    return { tuning: { [pa.method]: sel }, source: path.relative(REPO, cfg.matchedTuningFile) };
  }
  if (!fs.existsSync(cfg.tuningFile)) return { tuning: {}, source: "defaults" };
  const t = readJson(cfg.tuningFile);
  const key = arm === "shuffled" ? "M2-L2" : arm;
  const sel = t.selected && t.selected[key];
  if (!sel) return { tuning: {}, source: "defaults" };
  return { tuning: { [key.slice(0, 2)]: sel }, source: path.relative(REPO, cfg.tuningFile) };
}

function normCfg(o) {
  const c = { ...DEFAULTS, ...o };
  c.pickers = Number(c.pickers); c.seed = Number(c.seed); c.hours = Number(c.hours); c.warmupMin = Number(c.warmupMin);
  c.tapeDays = Number(c.tapeDays); c.binMin = Number(c.binMin);
  return c;
}

// ------------------------------------------------------------------------------------------------ the arm
// The realism options every run passes to the simulator (buildSim adds enabled and seed).
function realismFor(cfg) {
  const realism = { batchCancelProb: 0 };
  if (cfg.arm === "frozen-shipped") realism.freezePlan = true;
  return realism;
}

// The parameters predictor code may read: predictorParams of the configuration the simulator will build
// (WarehouseSim: config = buildDefaultParams(realism)), copied once and frozen. Built before the sim exists,
// so no predictor holds a reference to the live config; runArm asserts after the build that it agrees with it.
function armParams(cfg) {
  const { buildDefaultParams } = require("../../src/core/sim");
  const { predictorParams } = require("../../src/core/sim/planning/predictors");
  return predictorParams(buildDefaultParams({ enabled: true, seed: cfg.seed, ...realismFor(cfg) }));
}

// The dispatch policy of one run, exactly as runArm builds it (scripts/test_observation_leak.js builds a second
// copy through this function to replay decisions on a mutated clone). Returns { policy, realism, tuneInfo,
// inputs, params }; params is null for the reference lines.
function buildArmPolicy(cfgIn, { onDecision = null, donorBank = null } = {}) {
  const cfg = normCfg(cfgIn);
  const { ARM_IDS, makeArm } = require("../../src/core/sim/planning/studyArms");
  if (!ARM_IDS.includes(cfg.arm) && !REFERENCE.includes(cfg.arm)) throw new Error(`unknown arm ${cfg.arm}`);
  const realism = realismFor(cfg);
  const inputs = {};
  if (cfg.tuningFile && fs.existsSync(cfg.tuningFile)) inputs.tuningFile = fileHash(cfg.tuningFile);
  if (REFERENCE.includes(cfg.arm)) return { policy: "shipped", realism, tuneInfo: { source: "n/a" }, inputs, params: null };
  const t = tuningFor(cfg.arm, cfg);
  const params = armParams(cfg);
  const opts = { params, tuning: t.tuning, runId: `${cfg.tape}:${cfg.seed}`, onDecision };
  if (cfg.arm === "static") { opts.staticTable = readJson(cfg.staticFile); inputs.staticTable = fileHash(cfg.staticFile); }
  if (cfg.arm === "shuffled") { opts.donorBank = donorBank || readJson(cfg.bankFile); inputs.donorBank = fileHash(cfg.bankFile); }
  if (t.source !== "defaults" && t.source !== "inline" && t.source.endsWith("tuned_matched.json")) inputs.matchedTuningFile = fileHash(cfg.matchedTuningFile);
  return { policy: makeArm(cfg.arm, opts), realism, tuneInfo: { source: t.source, tuning: t.tuning }, inputs, params };
}


// ------------------------------------------------------------------------------------------------ probes
// Research probes of one run (docs/study1-harness2a.md). Observation only: two pass-through wrappers on sim
// instance methods (releaseNextWave, enqueueReplenishment: call the original with the same arguments, return its
// result, read counters before and after) plus reads after each tick. selftest check 4 proves the run is
// unchanged with and without them. They record:
//   waves     every wave release: tape index, wave id, t, lines, shorts at release by reason (the release cohort)
//   trips     every dispatch: picker, start, end (null = open at the end: censored), cancelled, the issued plan's
//             nominal setup and visits, the drawn setup (incl. departure stagger) and the staging approach length
//   clock     per aisle-entry attempt matched to its issued-plan visit (needs the entry logger): planned arrival
//             (nominal, wait-free) vs the time the picker reached the mouth (wantT), the picker's waits booked
//             since dispatch before this attempt, and the visit's position in the trip
//   replen    every replenishment task accepted into the queue: created, done (null = open at the end: censored)
//   stalls    two detectors on the same run. xy: an active picker in travel / queue_unload / to_staging whose
//             position does not change for LIVENESS_SEC (the pilot's detector, now as episodes). watch:
//             scripts/lib/movementWatch.js (route progress; supported long-occupancy waits exempt; G1 global
//             gridlock, G1b picker stall, G1f forklift stall). Each episode: agent, start, end (null = censored at
//             the run end), the blocker recorded by the traffic layer (waitState.blockedBy) when the episode is
//             detected, and whether that blocker made route progress (movementWatch.progressKey) during it.
function installProbes(sim, pickers, { watch = true } = {}) {
  const { createMovementWatch, progressKey } = require("../lib/movementWatch");
  const P = { waves: [], trips: [], clock: [], replen: [], xy: [], watchEpisodes: [], g1: null };
  const kpiShort = () => { const k = sim.trueInventory.kpi; return { short: k.short, unslotted: k.shortUnslotted, noPickFace: k.shortNoPickFace, waitingReplenish: k.shortWaitingReplenish, stockout: k.shortStockout }; };
  const minus = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] - b[k]]));
  const origRelease = sim.releaseNextWave;
  sim.releaseNextWave = function (...args) {
    const cur = this.waveCursor, s0 = kpiShort();
    const r = origRelease.apply(this, args);
    if (this.waveCursor > cur) {
      const w = this.waves[cur];
      P.waves.push({ idx: cur, waveId: w[0], t: this.simTime, lines: w[2].length, short: minus(kpiShort(), s0) });
    }
    return r;
  };
  const openReplen = new Map();
  const origEnq = sim.enqueueReplenishment;
  sim.enqueueReplenishment = function (task) {
    const r = origEnq.call(this, task);
    if (task && !openReplen.has(task) && this.replenishQueue.includes(task)) {
      const rec = { key: task.key, created: this.simTime, done: null };
      openReplen.set(task, rec); P.replen.push(rec);
    }
    return r;
  };
  const byAgent = new Map([...pickers, ...sim.forklifts].map((a) => [a.id, a]));
  const waitOf = (id) => { const st = sim.traffic.agentStats.get(id); return st ? st.waitTime : 0; };
  const openTrip = new Map(); // picker id -> trip record with its plan-visit cursor
  const tripStart = (p) => {
    const list = sim.issuedPlans.get(p.id), e = list ? list[list.length - 1] : null;
    const plan = e ? e.plan : null;
    const ap = sim.traffic.stagingApproachWaypoints(p.index);
    let approachM = 0;
    for (let k = 1; k < ap.length; k++) approachM += Math.hypot(ap[k].x - ap[k - 1].x, ap[k].z - ap[k - 1].z);
    const t = { picker: p.id, tripSeq: p.tripSeq || null, start: sim.simTime, end: null, cancelled: false, stops: p.orderedStops.length,
      plannedSetupSec: plan ? plan.plannedSetupSec : null, setupSec: p.setupDuration, approachM, plannedEndTime: plan ? plan.plannedEndTime : null,
      _visits: plan ? plan.visits.map((v) => ({ aisleId: v.aisleId, arrivalTime: v.arrivalTime, onUnloadLeg: v.onUnloadLeg })) : [], _cursor: 0, _w0: waitOf(p.id), _n: 0 };
    P.trips.push(t); openTrip.set(p.id, t);
  };
  const tripEnd = (p, info) => {
    const t = openTrip.get(p.id);
    if (!t) return;
    t.end = sim.simTime; t.cancelled = Boolean(info && info.cancelled);
    openTrip.delete(p.id);
  };
  // Entry attempts from the entry logger: matched in order to the open trip's plan visits by aisle.
  const onEntry = (r) => {
    if (r.type !== "entry" || !r.aisle || r.wantT == null) return;
    const t = openTrip.get(r.picker);
    if (!t || r.wantT < t.start) return;
    let j = t._cursor;
    while (j < t._visits.length && t._visits[j].aisleId !== r.aisle) j++;
    if (j >= t._visits.length) return;
    t._cursor = j + 1;
    const v = t._visits[j];
    const upstream = waitOf(r.picker) - t._w0 - (r.waited || 0);
    P.clock.push({ picker: r.picker, tripStart: t.start, visit: j, n: t._n++, aisle: r.aisle, unload: Boolean(v.onUnloadLeg), planned: v.arrivalTime, want: r.wantT,
      waited: r.waited || 0, upstreamWait: Math.max(0, upstream), setupDiff: t.setupSec - t.plannedSetupSec, approachM: t.approachM });
  };
  // Stall detectors.
  const w = watch ? createMovementWatch({ gridlockSec: LIVENESS_SEC }) : null;
  const annotated = new Map(); // episode -> annotation
  const blockerOf = (id) => { const ws = sim.traffic.waitState.get(id); return ws && ws.blockedBy ? ws.blockedBy : null; };
  const annotate = (ep, agentId) => {
    const b = blockerOf(agentId);
    const a = byAgent.get(b);
    const ann = { blocker: b, blockerKey: a ? progressKey(a) : null, blockerProgressed: false };
    annotated.set(ep, ann);
    return ann;
  };
  const xyState = new Map(pickers.map((p) => [p.id, { sec: 0, x: p.x, z: p.z, ep: null }]));
  const MOVING = new Set(["travel", "queue_unload", "to_staging"]);
  const afterTick = () => {
    const now = sim.simTime;
    if (openReplen.size) {
      const live = new Set(sim.replenishQueue);
      for (const fl of sim.forklifts) for (const tk of fl.tasks || []) live.add(tk);
      for (const [task, rec] of openReplen) if (!live.has(task)) { rec.done = now; openReplen.delete(task); }
    }
    for (const p of pickers) {
      const s = xyState.get(p.id);
      const moved = Math.hypot(p.x - s.x, p.z - s.z) > 1e-4;
      s.x = p.x; s.z = p.z;
      if (p.active && MOVING.has(p.phase) && !moved) {
        s.sec += FIXED_DT_PROBE;
        if (!s.ep && s.sec >= LIVENESS_SEC) {
          s.ep = { agent: p.id, start: now - s.sec, detected: now, end: null, phase: p.phase, reason: p.blockedReason || "" };
          Object.assign(s.ep, annotate(s.ep, p.id));
          P.xy.push(s.ep);
        }
      } else {
        if (s.ep) s.ep.end = now;
        s.sec = 0; s.ep = null;
      }
    }
    if (w) {
      w.tick(sim, FIXED_DT_PROBE);
      for (const ep of [...w.episodes, ...w.forkliftEpisodes]) if (!annotated.has(ep)) { Object.assign(ep, annotate(ep, ep.agent), { detected: now }); P.watchEpisodes.push(ep); }
    }
    for (const [ep, ann] of annotated) {
      if (ep.end != null || ann.blockerProgressed || !ann.blocker) continue;
      const a = byAgent.get(ann.blocker);
      if (a && progressKey(a) !== ann.blockerKey) { ann.blockerProgressed = true; ep.blockerProgressed = true; }
    }
  };
  const finish = () => {
    if (w && w.g1) P.g1 = { ...w.g1 };
    P.watchOccupancyEpisodes = w ? w.occupancyEpisodes.length : null;
    for (const t of P.trips) { delete t._visits; delete t._cursor; delete t._w0; delete t._n; }
    return P;
  };
  return { tripStart, tripEnd, onEntry, afterTick, finish, P };
}
const FIXED_DT_PROBE = require("../../src/core/sim").FIXED_DT;

// ------------------------------------------------------------------------------------------------ one run
function runArm(cfgIn, hooks = {}) {
  const cfg = normCfg(cfgIn);
  const { buildSim, EntryLogger, codeVersion } = require("./log_entries");
  const { installNoConflict, installWaitTally } = require("./no_conflict");
  const { FIXED_DT } = require("../../src/core/sim");
  if (cfg.tape === "test" && !cfg.allowTest) throw new Error("run_arm: the test partition needs allowTest (confirmatory run only)");

  const decisions = [];
  const trips = [];
  let simRef = null, logger = null, probes = null;
  const built = buildArmPolicy(cfg, { onDecision: (d) => decisions.push(d), donorBank: hooks.donorBank || null });
  const { policy, realism, tuneInfo, inputs } = built;

  const callbacks = {
    onPickerWaveStart: (p) => { if (probes) probes.tripStart(p); if (logger) logger.onWaveStart(p); },
    onPickerWaveComplete: (p, info) => {
      trips.push({ t: simRef.simTime, picker: p.id, actual: info.actual, ideal: info.ideal, cancelled: Boolean(info.cancelled) });
      if (logger) logger.onWaveComplete(p, info);
      if (probes) probes.tripEnd(p, info);
    },
  };
  const leCfg = { strategy: cfg.strategy, pickers: cfg.pickers, seed: cfg.seed, hours: cfg.hours, realism: true, forklifts: cfg.forklifts, packers: cfg.packers, tape: cfg.tape, tapeDays: cfg.tapeDays };
  const { sim, tape } = buildSim(leCfg, callbacks, { realism, dispatchPolicy: policy });
  simRef = sim;
  if (built.params) {
    const { predictorParams } = require("../../src/core/sim/planning/predictors");
    assert.deepEqual(built.params, predictorParams(sim.config), "run_arm: the frozen predictor parameters differ from the sim's config");
  }
  if (cfg.mode === "no-conflict") installNoConflict(sim);
  else if (cfg.mode !== "normal") throw new Error(`unknown mode ${cfg.mode}`);
  // The entry logger's aisle-membership tracking reads the shared aisle state, which the no-conflict view
  // rewrites; in that mode only the blocker tally is kept.
  const pickers = sim.pickers.slice(0, sim.pickerCount);
  if (cfg.probes !== false) probes = installProbes(sim, pickers, { watch: cfg.watch !== false });
  const emit = (r) => { if (probes) probes.onEntry(r); if (hooks.emit) hooks.emit(r); };
  if (cfg.entries && cfg.mode === "normal") logger = new EntryLogger(sim, leCfg, emit, {});
  const tally = installWaitTally(sim);
  if (hooks.afterBuild) hooks.afterBuild(sim);

  const wip = () => {
    let pendingLines = 0, onTrip = 0, aboard = 0;
    for (const b of sim.pendingBatches) pendingLines += b.stops.length;
    for (const p of pickers) if (p.active && p.orderedStops) { onTrip += Math.max(0, p.orderedStops.length - (p.stopCursor || 0)); }
    const stages = sim.getKpis().unitLedger.stages;
    aboard = stages.pickerTrolleys;
    // Units by ledger stage (racks and shipped left out: stock and output, not work in progress).
    const unitStages = {};
    for (const [k, v] of Object.entries(stages)) if (k !== "racks" && k !== "shipped") unitStages[k] = v;
    return { pendingLines, onTrip, lines: pendingLines + onTrip, aboardUnits: aboard, packQueueOrders: sim.packing.ecomOrder.length + sim.packing.b2bOrder.length,
      unitStages, wavesReleased: sim.waveCursor };
  };
  // Units out of picking and packing: packed = every stage downstream of the pack stations (bays, trucks, shipped).
  const PACKED_STAGES = ["bayA_openCage", "bayA_readyCages", "bayB_openPallet", "bayB_readyPallets", "bayB_shuttle", "bayC_overflow", "truckA_loaded", "truckB_loaded", "truckC_loaded", "shipped"];
  const flow = () => {
    const st = sim.getKpis().unitLedger.stages, k = sim.trueInventory.kpi;
    return { packedUnits: PACKED_STAGES.reduce((n, x) => n + (st[x] || 0), 0), shippedUnits: st.shipped || 0, confirmed: sim.wms.confirmTimes.size,
      short: { short: k.short, unslotted: k.shortUnslotted, noPickFace: k.shortNoPickFace, waitingReplenish: k.shortWaitingReplenish, stockout: k.shortStockout } };
  };
  const counters = () => {
    const k = sim.trueInventory.kpi, m = sim.wms.metrics;
    return { t: sim.simTime, picked: k.picked, short: k.short, replenishments: k.replenishments, ordersShipped: m.ordersShipped,
      completedTrips: sim.completedTrips, waitTime: sim.traffic.getFleetSummary().waitTime, closure: sim.getKpis().unitLedger.closure };
  };
  const waitSnap = () => {
    if (!logger) return null;
    const out = {};
    for (const L of Object.values(logger.ledger)) for (const [k, v] of Object.entries(L.byKind)) out[k] = (out[k] || 0) + v;
    return out;
  };
  const tallySnap = () => JSON.parse(JSON.stringify(tally));

  const steps = Math.round(cfg.hours * 3600 / FIXED_DT);
  const warmStep = Math.round(cfg.warmupMin * 60 / FIXED_DT);
  const binSteps = Math.round(cfg.binMin * 60 / FIXED_DT);
  const bins = [];
  let atWarm = null, wipWarm = null, waitWarm = null, tallyWarm = null, flowWarm = null;
  const stuck = new Map(pickers.map((p) => [p.id, { sec: 0, max: 0, x: p.x, z: p.z }]));
  const liveness = [];
  const MOVING = new Set(["travel", "queue_unload", "to_staging"]);
  let closureMaxAbs = 0;
  const t0 = Date.now();
  for (let i = 1; i <= steps; i++) {
    sim.step(FIXED_DT);
    if (logger) logger.afterTick();
    if (probes) probes.afterTick();
    for (const p of pickers) {
      const s = stuck.get(p.id);
      const moved = Math.hypot(p.x - s.x, p.z - s.z) > 1e-4;
      s.x = p.x; s.z = p.z;
      if (p.active && MOVING.has(p.phase) && !moved) {
        s.sec += FIXED_DT;
        if (s.sec > s.max) s.max = s.sec;
        if (s.sec >= LIVENESS_SEC && s.sec - FIXED_DT < LIVENESS_SEC) liveness.push({ t: sim.simTime, picker: p.id, phase: p.phase, reason: p.blockedReason || "" });
      } else s.sec = 0;
    }
    if (i === warmStep) { atWarm = counters(); wipWarm = wip(); waitWarm = waitSnap(); tallyWarm = tallySnap(); flowWarm = flow(); }
    if (i % binSteps === 0) {
      const c = counters();
      closureMaxAbs = Math.max(closureMaxAbs, Math.abs(c.closure));
      bins.push({ ...c, wip: wip().lines });
    }
    if (hooks.afterTick) hooks.afterTick(sim, i);
  }
  const wallMs = Date.now() - t0;
  const end = counters(), wipEnd = wip(), waitEnd = waitSnap(), tallyEnd = tallySnap(), flowEnd = flow();
  if (logger) logger.finish();
  const probeRec = probes ? probes.finish() : null;
  const windowH = (end.t - atWarm.t) / 3600;
  const d = (k) => end[k] - atWarm[k];
  const sub = (a, b) => { const o = {}; for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) o[k] = +((a[k] || 0) - ((b || {})[k] || 0)).toFixed(2); return o; };

  const winTrips = trips.filter((t) => t.t > atWarm.t && !t.cancelled);
  const winDec = decisions.filter((x) => x.t >= atWarm.t);
  const allDec = decisions;
  const kpis = sim.getKpis();
  const rec = {
    type: "study1.run", version: 1,
    cfg: { arm: cfg.arm, mode: cfg.mode, strategy: cfg.strategy, pickers: cfg.pickers, seed: cfg.seed, tape: cfg.tape, tapeDays: cfg.tapeDays,
      hours: cfg.hours, warmupMin: cfg.warmupMin, binMin: cfg.binMin, batchCancelProb: 0,
      fifoBatch: sim.dispatchFlags().fifoBatch, freezePlan: sim.dispatchFlags().freezePlan, policy: sim.dispatchPolicy.name },
    tape: tape ? { part: tape.part, days: tape.days, waves: tape.waves, lines: tape.lines } : null,
    tuning: tuneInfo,
    primary: { linesPerPickerShiftHour: d("picked") / (cfg.pickers * windowH), linesInWindow: d("picked"), windowHours: windowH },
    secondary: {
      waitSecByKind: logger ? sub(waitEnd, waitWarm) : null,
      waitSecByBlocker: { pickerByPicker: tallyEnd.pickerBlockedByPicker - tallyWarm.pickerBlockedByPicker,
        packingQueue: tallyEnd.pickerBlockedByPickerPackingQueue - tallyWarm.pickerBlockedByPickerPackingQueue,
        forklift: tallyEnd.pickerBlockedByForklift - tallyWarm.pickerBlockedByForklift, other: tallyEnd.pickerOther - tallyWarm.pickerOther,
        pickerByPickerReasons: sub(tallyEnd.byReason, tallyWarm.byReason) },
      waitTimeTotalSec: d("waitTime"),
      trips: { completed: winTrips.length, durationMean: mean(winTrips.map((t) => t.actual)), durationP95: q(winTrips.map((t) => t.actual), 0.95),
        openAtEnd: pickers.filter((p) => p.active && p.phase !== "to_staging").length },
      addedWalkM: { total: winDec.reduce((s, x) => s + x.addedM, 0), perDispatch: mean(winDec.map((x) => x.addedM)) },
      wip: { start: wipWarm, end: wipEnd },
      shorts: d("short"), replenishments: d("replenishments"), ordersShipped: d("ordersShipped"), completedTrips: d("completedTrips"),
      unitLedger: { closureEnd: kpis.unitLedger.closure, closureMaxAbsAtBins: closureMaxAbs },
      liveness: { findings: liveness, maxStuckSec: Math.max(...[...stuck.values()].map((s) => s.max)), maxStallSim: kpis.traffic.maxStall },
    },
    // Guardrail endpoints by cohort, lead times with censoring, both stall detectors, the clock audit
    // (installProbes; summarised by --report). Window = (warm-up, end].
    endpoints: probeRec ? {
      window: { start: atWarm.t, end: end.t },
      confirmedInWindow: [...sim.wms.confirmTimes.values()].filter((t) => t > atWarm.t && t <= end.t).length,
      flow: { start: flowWarm, end: flowEnd },
      waves: probeRec.waves,
      trips: probeRec.trips,
      replen: probeRec.replen,
    } : undefined,
    stalls: probeRec ? { xy: probeRec.xy, watch: probeRec.watchEpisodes, g1: probeRec.g1, watchOccupancyEpisodes: probeRec.watchOccupancyEpisodes, liveSec: LIVENESS_SEC } : undefined,
    clock: probeRec && cfg.clockLog !== false ? probeRec.clock : undefined,
    dispatch: {
      count: allDec.length, inWindow: winDec.length,
      inferMs: { median: q(allDec.map((x) => x.inferMs), 0.5), p95: q(allDec.map((x) => x.inferMs), 0.95), max: allDec.length ? Math.max(...allDec.map((x) => x.inferMs)) : null },
      log: cfg.dispatchLog === false ? undefined : allDec,
    },
    bins,
    hashes: { code: codeHash(), git: codeVersion(), data: { waves: fileHash(path.join(REPO, "data/waves.json")), footwear: fileHash(path.join(REPO, "data/footwear.json")),
      cad: fileHash(path.join(REPO, "data/cad_layout.json")) }, inputs },
    wallMs,
  };
  return { rec, sim };
}

// ------------------------------------------------------------------------------------------------ matrix
function outName(c) { return `${c.arm}__${c.mode || "normal"}__${c.tape}__s${c.seed}.json`; }

async function runMatrix(jobsList, outDir, { jobs = 16, force = false, extra = {}, quiet = false } = {}) {
  const fileOf = (j) => path.join(j.outDir || outDir, outName(j)); // a job may name its own directory
  for (const d of new Set(jobsList.map((j) => j.outDir || outDir))) fs.mkdirSync(d, { recursive: true });
  const queue = jobsList.filter((j) => force || !fs.existsSync(fileOf(j)));
  const total = queue.length;
  let done = 0, failed = 0;
  const t0 = Date.now();
  if (!total) return { done: 0, failed: 0, skipped: jobsList.length };
  await new Promise((resolve) => {
    const next = () => {
      const job = queue.shift();
      if (!job) { if (done + failed === total) resolve(); return; }
      const child = fork(__filename, ["--child", JSON.stringify({ ...extra, ...job }), "--out", fileOf(job)], { stdio: ["ignore", "ignore", "inherit", "ipc"] });
      child.on("exit", (code) => {
        if (code === 0) done++; else { failed++; console.error("FAILED", JSON.stringify(job)); }
        if (!quiet && ((done + failed) % 16 === 0 || done + failed === total)) console.log(`${done + failed}/${total} runs (${failed} failed) in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
        next();
      });
    };
    for (let i = 0; i < Math.min(jobs, total); i++) next();
  });
  return { done, failed, skipped: jobsList.length - total };
}

function loadRuns(dir) {
  return fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => readJson(path.join(dir, f)));
}

module.exports = { runArm, runMatrix, loadRuns, outName, DEFAULTS, REFERENCE, codeHash, buildArmPolicy, armParams, tuningFor };

// ------------------------------------------------------------------------------------------------ selftest
// 1. Wrappers are passive: F0 with the entry logger and tally equals F0 without (KPIs and issued plans).
// 2. Pairing: a zero-weight M1 (secPerUnit 0) reproduces F0 exactly, in normal and no-conflict mode.
// 3. No-conflict: no wait is booked with another picker as blocker (packing queue excepted).
function selftest() {
  const assert = require("node:assert/strict");
  const H = 1.5;
  const fp = (r) => JSON.stringify({ k: r.sim.getKpis(), plans: [...r.sim.issuedPlans.values()].map((l) => l.map((e) => [e.plan.candidateId, e.plan.dispatchTime])) });
  const base = { seed: 1001, tape: "train", hours: H, warmupMin: 20 };
  const a = runArm({ ...base, arm: "F0" });
  const b = runArm({ ...base, arm: "F0", entries: false });
  assert.equal(fp(a), fp(b), "entry logger changed the run");
  console.log(`passive wrappers: F0 with and without the entry logger identical (${a.rec.secondary.trips.completed} trips)  ok`);
  {
    // 4. Probes (wave / replenishment wrappers, stall detectors incl. movementWatch, clock join) are passive too.
    const withP = runArm({ ...base, arm: "M2-L2" });
    const without = runArm({ ...base, arm: "M2-L2", entries: false, probes: false });
    assert.equal(fp(withP), fp(without), "probes changed the run");
    assert(withP.rec.endpoints.waves.length > 0 && withP.rec.clock.length > 0 && withP.rec.endpoints.trips.length > 0, "probes recorded nothing");
    console.log(`passive probes: M2-L2 with probes + logger and with neither identical (${withP.rec.endpoints.waves.length} wave releases, ${withP.rec.clock.length} matched entries)  ok`);
  }
  for (const mode of ["normal", "no-conflict"]) {
    const f = runArm({ ...base, arm: "F0", mode, entries: false });
    const z = runArm({ ...base, arm: "M1-L2", mode, entries: false, tuning: { M1: { secPerUnit: 0 } } });
    assert.equal(JSON.stringify(f.sim.getKpis()), JSON.stringify(z.sim.getKpis()), `${mode}: zero-weight M1 differs from F0`);
    assert(z.rec.dispatch.log.every((x) => x.choice === 0), "zero-weight M1 chose a candidate other than 0");
    console.log(`pairing (${mode}): zero-weight M1 reproduces F0 exactly over ${z.rec.dispatch.count} dispatches  ok`);
    if (mode === "no-conflict") {
      const w = f.rec.secondary.waitSecByBlocker;
      assert.equal(w.pickerByPicker, 0, `no-conflict: ${w.pickerByPicker} s booked with another picker as blocker`);
      console.log(`no-conflict: picker-by-picker wait 0 s, forklift ${w.forklift.toFixed(0)} s, packing queue ${w.packingQueue.toFixed(0)} s  ok`);
    }
  }
  const r = runArm({ ...base, arm: "random-tie", entries: false });
  const ties = r.rec.dispatch.log.filter((x) => x.nShortest > 1);
  assert(ties.length > 0 && r.rec.dispatch.log.every((x) => x.addedM <= 1e-6), "random-tie chose a strictly longer candidate");
  assert(ties.some((x) => x.choice !== 0), "random-tie never left candidate 0");
  console.log(`random-tie: ${ties.length} dispatches with ties, ${ties.filter((x) => x.choice !== 0).length} left candidate 0, none longer  ok`);
  console.log("run_arm selftest: PASS");
}

// ------------------------------------------------------------------------------------------------ main
if (require.main === module) {
  if (flag("selftest")) selftest();
  else if (flag("child")) {
    const cfg = JSON.parse(arg("child"));
    const { rec } = runArm(cfg);
    fs.writeFileSync(arg("out"), JSON.stringify(rec));
  } else if (flag("matrix")) {
    const { assertDevelopment } = require("./study1_registry");
    const arms = list(arg("arms", "F0"));
    const seeds = seedList(arg("seeds", "1001-1020"));
    const modes = list(arg("modes", "normal"));
    const tape = arg("tape", "train");
    for (const s of seeds) assertDevelopment(s, tape);
    const base = { tape, tapeDays: Number(arg("tape-days", 12)), hours: Number(arg("hours", 4)), warmupMin: Number(arg("warmup-min", 20)), pickers: Number(arg("pickers", 6)),
      strategy: arg("strategy", "RANDOM"), entries: !flag("no-entries") };
    const jobsList = [];
    for (const arm of arms) for (const mode of modes) for (const seed of seeds) jobsList.push({ ...base, arm, mode, seed });
    runMatrix(jobsList, path.resolve(arg("out", path.join(STUDY_DIR, "out", "runs"))), { jobs: Number(arg("jobs", 16)), force: flag("force") })
      .then((r) => { console.log(JSON.stringify(r)); process.exit(r.failed ? 1 : 0); });
  } else {
    const cfg = { arm: arg("arm", "F0"), seed: Number(arg("seed", 1001)), tape: arg("tape", "train"), tapeDays: Number(arg("tape-days", 12)), hours: Number(arg("hours", 4)),
      warmupMin: Number(arg("warmup-min", 20)), pickers: Number(arg("pickers", 6)), strategy: arg("strategy", "RANDOM"), mode: arg("mode", "normal"), entries: !flag("no-entries") };
    if (arg("tuning")) cfg.tuningFile = path.resolve(arg("tuning"));
    if (arg("tuning-json")) cfg.tuning = JSON.parse(arg("tuning-json"));
    const { assertDevelopment } = require("./study1_registry");
    assertDevelopment(cfg.seed, cfg.tape);
    const { rec } = runArm(cfg);
    const out = arg("out");
    if (out) { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, JSON.stringify(rec)); }
    const { dispatch, ...brief } = rec;
    console.log(JSON.stringify({ ...brief, bins: undefined, dispatch: { count: dispatch.count, inWindow: dispatch.inWindow, inferMs: dispatch.inferMs } }, null, 1));
  }
}
