#!/usr/bin/env node
"use strict";
// One run of one study-1 arm (docs/study1/experiment-design.md sec. 3-10, docs/study1/pilot.md) -> one JSON record.
//
//   node scripts/research/run_arm.js --arm M2-L2 --seed 1001 [--tape train --tape-days 12] [--pickers 6]
//        [--strategy RANDOM] [--hours 4] [--warmup-min 20] [--mode normal|no-conflict] [--out file.json]
//        [--tuning research/study1/tuned.json | --tuning-json '{"M1":{...},"M2":{...}}'] [--no-entries]
//   node scripts/research/run_arm.js --matrix --arms F0,M1-L2 --seeds 1001-1020 --tape train
//        [--modes normal,no-conflict] [--jobs 16] --out <dir> [--force]
//   node scripts/research/run_arm.js --selftest
//
// Arms: F0, random-tie, M1-L1, M1-L2, M2-L1, M2-L2, static, shuffled, M3-L1 (--m3-model <file>, default
// research/study1/m3_model.json) (src/core/sim/planning/studyArms.js); random-cand is the M3 data behaviour policy;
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
  ...require("../../src/core/session/scenario").profiles.study1, tape: "train", tapeDays: 12, mode: "normal", binMin: 10,
  entries: true,
  tuningFile: path.join(STUDY_DIR, "tuned.json"),
  matchedTuningFile: path.join(STUDY_DIR, "tuned_matched.json"),
  staticFile: path.join(STUDY_DIR, "static_table.json"),
  bankFile: path.join(STUDY_DIR, "out", "donor_bank.json"),
  m3File: path.join(STUDY_DIR, "m3_model.json"), // M3-L1 weights (research/m3/train_m3.py); a job may name another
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
    // The simulator's methods by subsystem (moved out of WarehouseSim.js in roadmap step 5.5).
    ...fs.readdirSync(path.join(REPO, "src/core/sim/subsystems")).filter((f) => f.endsWith(".js")).map((f) => "src/core/sim/subsystems/" + f),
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

// The fitted control inputs (static table, donor bank; scripts/research/fit_controls.js) must come from the CURRENT
// fit role (its seeds and tape blocks, scripts/research/study1_registry.js). A study run (a registered unit) refuses
// a stale fit; other runs (mechanics tests on legacy seeds) proceed and record the input as stale.
// The forced back-off count, read from whichever KPI path the movement task exposes; null when absent.
function forcedBackoffsOf(kpis) {
  const v = [kpis && kpis.forcedBackoffs, kpis && kpis.traffic && kpis.traffic.forcedBackoffs, kpis && kpis.movement && kpis.movement.forcedBackoffs]
    .find((x) => x != null);
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function fitStale(obj, cfg, file) {
  const reg = require("./study1_registry");
  const f = (obj && obj.fittedOn) || {};
  const current = JSON.stringify(f.seeds || null) === JSON.stringify(reg.ROLES.fit.seeds) && JSON.stringify(f.blocks || null) === JSON.stringify(reg.ROLES.fit.blocks);
  if (current) return false;
  if (reg.unitOf(cfg.seed)) throw new Error(`run_arm: ${path.relative(REPO, file)} was fitted on ${f.seeds ? `seeds ${f.seeds[0]}-${f.seeds[f.seeds.length - 1]}` : "an unknown fit"}, not the current fit role; rerun node scripts/research/fit_controls.js`);
  return true;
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
  const opts = { params, tuning: t.tuning, runId: `${cfg.tape}:${cfg.seed}`, onDecision, clockOffsetSec: cfg.clockOffsetSec };
  if (cfg.arm === "static") { opts.staticTable = readJson(cfg.staticFile); inputs.staticTable = fileHash(cfg.staticFile); inputs.staticStale = fitStale(opts.staticTable, cfg, cfg.staticFile); }
  if (cfg.arm === "shuffled") { opts.donorBank = donorBank || readJson(cfg.bankFile); inputs.donorBank = fileHash(cfg.bankFile); inputs.donorBankStale = fitStale(opts.donorBank, cfg, cfg.bankFile); }
  if (cfg.arm === "M3-L1") { opts.m3Model = readJson(cfg.m3File); inputs.m3Model = fileHash(cfg.m3File); inputs.m3ModelStale = fitStale(opts.m3Model, cfg, cfg.m3File); }
  if (t.source !== "defaults" && t.source !== "inline" && t.source.endsWith("tuned_matched.json")) inputs.matchedTuningFile = fileHash(cfg.matchedTuningFile);
  return { policy: makeArm(cfg.arm, opts), realism, tuneInfo: { source: t.source, tuning: t.tuning }, inputs, params };
}


// ------------------------------------------------------------------------------------------------ probes
// Research probes of one run (docs/study1/harness-2a.md). Observation only: two pass-through wrappers on sim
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
  let seenEp = 0, seenFlEp = 0;
  const newEpisode = (ep, now) => { if (!annotated.has(ep)) { Object.assign(ep, annotate(ep, ep.agent), { detected: now }); P.watchEpisodes.push(ep); } };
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
      // The watch only appends to its episode lists: look at the new tail of each (picker list first, as the
      // concatenation [...w.episodes, ...w.forkliftEpisodes] ordered them).
      for (; seenEp < w.episodes.length; seenEp++) newEpisode(w.episodes[seenEp], now);
      for (; seenFlEp < w.forkliftEpisodes.length; seenFlEp++) newEpisode(w.forkliftEpisodes[seenFlEp], now);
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
    // movementWatch's long-occupancy waits (exempt from stall time): agent, start, end (null = open at the run end),
    // the aisle and the working occupant it waited for.
    P.watchOccupancy = w ? w.occupancyEpisodes.map((e) => ({ agent: e.agent, start: e.at, end: e.end, aisle: e.aisle || null, occupant: e.occupant || null, reason: e.reason })) : null;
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
    const k = sim.trueInventory.kpi, m = sim.wms.metrics, kp = sim.getKpis();
    return { t: sim.simTime, picked: k.picked, short: k.short, replenishments: k.replenishments, ordersShipped: m.ordersShipped,
      completedTrips: sim.completedTrips, waitTime: sim.traffic.getFleetSummary().waitTime, closure: kp.unitLedger.closure,
      forcedBackoffs: forcedBackoffsOf(kp) };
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
  if (!Number.isSafeInteger(steps) || !Number.isSafeInteger(warmStep) || warmStep < 0 ||
      steps <= warmStep || !Number.isSafeInteger(cfg.pickers) || cfg.pickers < 1) {
    throw Error("Study 1 requires positive staffing and 0 <= warmup < duration in ticks");
  }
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
      fifoBatch: sim.dispatchFlags().fifoBatch, freezePlan: sim.dispatchFlags().freezePlan, policy: sim.dispatchPolicy.name,
      clockOffsetSec: typeof policy === "object" && policy.clockOffsetSec != null ? policy.clockOffsetSec : null },
    tape: tape ? { part: tape.part, days: tape.days, waves: tape.waves, lines: tape.lines } : null,
    tuning: tuneInfo,
    // study1_window_rate_v1 (preserve the published field name)
    primary: { linesPerPickerShiftHour: d("picked") / (cfg.pickers * windowH), linesInWindow: d("picked"), windowHours: windowH },
    secondary: {
      // Forced back-offs (a movement KPI being added on main): whole-run count and the count in the window; null while
      // the simulator does not report it.
      forcedBackoffs: { total: end.forcedBackoffs, inWindow: end.forcedBackoffs == null || atWarm.forcedBackoffs == null ? null : end.forcedBackoffs - atWarm.forcedBackoffs },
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
    stalls: probeRec ? { xy: probeRec.xy, watch: probeRec.watchEpisodes, g1: probeRec.g1, watchOccupancyEpisodes: probeRec.watchOccupancyEpisodes,
      watchOccupancy: probeRec.watchOccupancy, liveSec: LIVENESS_SEC } : undefined,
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

// Cached records are reused only when their provenance manifest matches (scripts/research/provenance.js); a record
// whose manifest is missing or differs is refused with the file names (rerun with force to overwrite it). Every job
// is checked against the role the matrix was started with (`role`, or the role of its seeds, which must be one).
async function runMatrix(jobsList, outDir, { jobs = 16, force = false, extra = {}, quiet = false, role = null } = {}) {
  const prov = require("./provenance");
  const fileOf = (j) => path.join(j.outDir || outDir, outName(j)); // a job may name its own directory
  const roles = new Set(jobsList.map((j) => prov.assertJobRole({ ...extra, ...j }, role)));
  if (roles.size > 1) throw new Error(`runMatrix: one role per matrix, got ${[...roles].join(", ")}`);
  const mRole = [...roles][0];
  const expOf = (j) => prov.expected({ ...extra, ...j }, { role: mRole });
  for (const d of new Set(jobsList.map((j) => j.outDir || outDir))) fs.mkdirSync(d, { recursive: true });
  const refused = [];
  const queue = jobsList.filter((j) => {
    if (force) return true;
    const c = prov.check(fileOf(j), expOf(j));
    if (c.ok) return false;
    if (c.reason !== "missing output") refused.push(`${path.relative(REPO, fileOf(j))}: ${c.reason}${c.fields.length ? " (" + c.fields.join(", ") + ")" : ""}`);
    return true;
  });
  if (refused.length) throw new Error(`runMatrix: ${refused.length} cached record(s) refused (pass force to rerun over them):\n  ${refused.slice(0, 20).join("\n  ")}`);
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
        let ok = code === 0;
        // The child seals its own record (see --child); the parent re-checks it against the manifest it expects.
        if (ok) { const c = prov.check(fileOf(job), expOf(job)); if (!c.ok) { ok = false; console.error(`${path.relative(REPO, fileOf(job))}: ${c.reason} ${c.fields.join(", ")}`); } }
        if (ok) done++; else { failed++; console.error("FAILED", JSON.stringify(job)); if (!prov.check(fileOf(job), expOf(job)).ok) prov.setAside(fileOf(job)); }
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

module.exports = { runFailure, forcedBackoffsOf, runArm, runMatrix, loadRuns, outName, DEFAULTS, REFERENCE, codeHash, buildArmPolicy, armParams, tuningFor, report, kmQuantile, cohortDiff, runSummary };


// ------------------------------------------------------------------------------------------------ report
// node scripts/research/run_arm.js --report <dir> [--json out.json]: tables over the runs in <dir> (normal mode),
// paired by seed against F0 and within the matched contrasts. Intervals: seed-level percentile bootstrap,
// B = 10000, one resample vector of seeds shared by every arm and contrast (as pilot.js).
function lcg(seed) { let st = seed >>> 0 || 1; return () => (st = (Math.imul(st, 1664525) + 1013904223) >>> 0) / 4294967296; }
const sdOf = (a) => { const m = mean(a); return a.length > 1 ? Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)) : 0; };
const qi = (a, p) => { const s = a.slice().sort((x, y) => x - y); const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
// Kaplan-Meier quantile of durations with right censoring: smallest t with S(t) <= 1 - p; null if S never falls that far.
function kmQuantile(items, p) {
  const s = items.slice().sort((a, b) => a.d - b.d || a.c - b.c);
  let atRisk = s.length, S = 1;
  for (let i = 0; i < s.length;) {
    const t = s[i].d; let ev = 0, n = 0;
    while (i < s.length && s[i].d === t) { if (!s[i].c) ev++; n++; i++; }
    if (ev) { S *= 1 - ev / atRisk; if (S <= 1 - p + 1e-12) return t; }
    atRisk -= n;
  }
  return null;
}
function runSummary(r) {
  const e = r.endpoints, w = e ? e.window : null;
  const out = { y: r.primary.linesPerPickerShiftHour };
  if (!e) return out;
  const inW = (t) => t > w.start && t <= w.end;
  const relW = e.waves.filter((x) => inW(x.t));
  out.linesReleased = relW.reduce((n, x) => n + x.lines, 0);
  out.wavesReleased = relW.length;
  for (const k of ["short", "unslotted", "noPickFace", "waitingReplenish", "stockout"]) out["shortAtRelease_" + k] = relW.reduce((n, x) => n + x.short[k], 0);
  const sw = (k) => e.flow.end.short[k] - e.flow.start.short[k];
  out.shortsWindow = sw("short");
  out.shortsNotAtRelease = sw("short") - out.shortAtRelease_short;
  out.physicalPicks = r.primary.linesInWindow;
  out.confirmed = e.confirmedInWindow;
  out.packedUnits = e.flow.end.packedUnits - e.flow.start.packedUnits;
  out.shippedUnits = e.flow.end.shippedUnits - e.flow.start.shippedUnits;
  out.wipLinesStart = r.secondary.wip.start.lines; out.wipLinesEnd = r.secondary.wip.end.lines;
  const unitsWip = (x) => Object.values(x.unitStages || {}).reduce((n, v) => n + v, 0);
  out.wipUnitsStart = unitsWip(r.secondary.wip.start); out.wipUnitsEnd = unitsWip(r.secondary.wip.end);
  const trips = e.trips.filter((t) => inW(t.start));
  const tItems = trips.map((t) => ({ d: (t.end == null ? w.end : t.end) - t.start, c: t.end == null }));
  // Work in progress by stage at both window boundaries: lines waiting for a picker, lines on a trip, units by ledger stage.
  for (const [tag, x] of [["Start", r.secondary.wip.start], ["End", r.secondary.wip.end]]) {
    out[`wip${tag}_pendingLines`] = x.pendingLines; out[`wip${tag}_onTripLines`] = x.onTrip;
    for (const [k, v] of Object.entries(x.unitStages || {})) out[`wip${tag}_units_${k}`] = v;
  }
  out.tripsDispatched = trips.length; out.tripsCensored = tItems.filter((x) => x.c).length;
  out.tripLeadMedian = kmQuantile(tItems, 0.5); out.tripLeadP90 = kmQuantile(tItems, 0.9);
  const rep = e.replen.filter((x) => inW(x.created));
  const rItems = rep.map((x) => ({ d: (x.done == null ? w.end : x.done) - x.created, c: x.done == null }));
  out.replenRequests = rep.length; out.replenCensored = rItems.filter((x) => x.c).length;
  out.replenLeadMedian = kmQuantile(rItems, 0.5); out.replenLeadP90 = kmQuantile(rItems, 0.9);
  return out;
}
function stallSummary(r) {
  const S = r.stalls; if (!S) return null;
  const T = r.cfg.hours * 3600;
  const one = (eps) => {
    const pick = eps.filter((x) => /^P/.test(x.agent));
    return { episodes: eps.length, pickerEpisodes: pick.length, distinctAgents: new Set(eps.map((x) => x.agent)).size,
      atRiskSec: eps.reduce((n, x) => n + ((x.end == null ? T : x.end) - (x.start != null ? x.start : x.at)), 0),
      recovered: eps.filter((x) => x.end != null).length, censored: eps.filter((x) => x.end == null).length,
      blockerPicker: eps.filter((x) => x.blocker && /^P/.test(x.blocker)).length, blockerForklift: eps.filter((x) => x.blocker && /^FL/i.test(x.blocker)).length,
      blockerNone: eps.filter((x) => !x.blocker).length, blockerProgressed: eps.filter((x) => x.blockerProgressed).length,
      maxSec: eps.length ? Math.max(...eps.map((x) => (x.end == null ? T : x.end) - (x.start != null ? x.start : x.at))) : 0 };
  };
  return { xy: one(S.xy), watch: one(S.watch), g1: S.g1 ? { at: S.g1.at, recoveredAt: S.g1.recoveredAt } : null };
}
// The frozen failure rule (docs/study1/experiment-design.md section 10 and 10a item 10): a run fails when movementWatch's
// global gridlock G1 is not recovered, or a picker stall is still open (censored) at the run end. The run stays in
// the analysis with its measured throughput. The frozen text does not name the detector for the picker stall; both
// readings are returned: `failed` reads it as movementWatch (2A's proposal that position-detector episodes are long
// waits, not frozen), `failedEither` as either detector. Which one is primary is for the coordinator to confirm.
// `watchForkliftCensored` counts forklift stalls still open at the run end. The frozen rule does not count them (two
// M3 test runs lost their replenishment that way, results-2026-12-19.md); it is reported beside the rule, and a new
// study has to decide before its test whether it fails a run.
// Returns null when the record has no stall probes (it cannot be classified).
function runFailure(r) {
  const S = r.stalls; if (!S) return null;
  const open = (eps, who) => (eps || []).filter((x) => who.test(x.agent) && x.end == null).length;
  const g1Unrecovered = !!(S.g1 && S.g1.recoveredAt == null);
  const watchCensored = open(S.watch, /^P/);
  const xyCensored = open(S.xy, /^P/);
  return { failed: g1Unrecovered || watchCensored > 0, failedEither: g1Unrecovered || watchCensored > 0 || xyCensored > 0, g1Unrecovered,
    watchPickerCensored: watchCensored, xyPickerCensored: xyCensored, watchForkliftCensored: open(S.watch, /^FL/) };
}
function clockSummary(runs) {
  // runs: records of one arm. Rows: entries matched to plan visits. delta = wantT - planned (nominal, wait-free).
  const rows = runs.flatMap((r) => (r.clock || []).map((c) => ({ ...c, offset: r.cfg.clockOffsetSec || 0 }))).filter((c) => !c.unload);
  const bins = [["0", (n) => n === 0], ["1", (n) => n === 1], ["2", (n) => n === 2], ["3-4", (n) => n >= 3 && n <= 4], ["5+", (n) => n >= 5]];
  const st = (a) => (a.length ? { n: a.length, bias: mean(a), sd: sdOf(a), median: qi(a, 0.5), p10: qi(a, 0.1), p90: qi(a, 0.9) } : { n: 0 });
  const out = {};
  for (const [name, f] of bins) {
    const sel = rows.filter((c) => f(c.visit));
    out[name] = { raw: st(sel.map((c) => c.want - c.planned)), netOfWaits: st(sel.map((c) => c.want - c.planned - c.upstreamWait)),
      // against the clock the arm scored with: the nominal plan moved by the run's clockOffsetSec
      netOfWaitsCorrected: st(sel.map((c) => c.want - c.planned - c.upstreamWait - (c.offset || 0))) };
  }
  const first = rows.filter((c) => c.visit === 0);
  out.firstVisitDecomposition = { setupDiff: st(first.map((c) => c.setupDiff)), approachM: st(first.map((c) => c.approachM)),
    residualAfterSetupDiff: st(first.map((c) => c.want - c.planned - c.upstreamWait - c.setupDiff)) };
  return out;
}
// Release cohorts of one paired unit (arm run ra against F0 run rb): waves both released (same tape index) and waves
// only one released, with the shorts at release by reason on each. null when a record has no probes.
function cohortDiff(ra, rb) {
  if (!ra.endpoints || !rb.endpoints) return null;
  const wa = new Map(ra.endpoints.waves.map((x) => [x.idx, x])), wb = new Map(rb.endpoints.waves.map((x) => [x.idx, x]));
  const sum = (list, k) => list.reduce((n, x) => n + x.short[k], 0);
  const common = [...wa.keys()].filter((k) => wb.has(k));
  const onlyA = [...wa.keys()].filter((k) => !wb.has(k)).map((k) => wa.get(k)), onlyB = [...wb.keys()].filter((k) => !wa.has(k)).map((k) => wb.get(k));
  const row = { commonWaves: common.length, onlyArm: onlyA.length, onlyF0: onlyB.length,
    linesOnlyArm: onlyA.reduce((n, x) => n + x.lines, 0), linesOnlyF0: onlyB.reduce((n, x) => n + x.lines, 0) };
  for (const k of ["short", "unslotted", "noPickFace", "waitingReplenish", "stockout"]) {
    row[`dCommon_${k}`] = sum(common.map((c) => wa.get(c)), k) - sum(common.map((c) => wb.get(c)), k);
    row[`dExtra_${k}`] = sum(onlyA, k) - sum(onlyB, k);
  }
  row.f0Common_short = sum(common.map((c) => wb.get(c)), "short");
  row.dAllRelease_short = sum([...wa.values()], "short") - sum([...wb.values()], "short");
  row.dAll_short = (ra.endpoints.flow.end.short.short) - (rb.endpoints.flow.end.short.short);
  return row;
}

function report(dir) {
  const runs = loadRuns(dir).filter((r) => r.cfg.mode === "normal");
  const arms = [...new Set(runs.map((r) => r.cfg.arm))];
  const seeds = [...new Set(runs.map((r) => r.cfg.seed))].sort((a, b) => a - b);
  const get = (arm) => seeds.map((s) => runs.find((r) => r.cfg.arm === arm && r.cfg.seed === s) || null);
  const B = 10000, rnd = lcg(777);
  const idx = Array.from({ length: B }, () => seeds.map(() => Math.floor(rnd() * seeds.length)));
  const ci = (d) => { const ms = idx.map((ix) => mean(ix.map((i) => d[i]))); return [qi(ms, 0.025), qi(ms, 0.975)]; };
  const sums = Object.fromEntries(arms.map((a) => [a, get(a).map((r) => (r ? runSummary(r) : null))]));
  const complete = (a) => sums[a].every(Boolean);
  const contrast = (a, b, k = "y") => {
    if (!sums[a] || !sums[b] || !complete(a) || !complete(b)) return null;
    const va = sums[a].map((x) => x[k]), vb = sums[b].map((x) => x[k]);
    if (va.some((x) => x == null) || vb.some((x) => x == null)) return { mean: null, note: "undefined in some run (KM quantile not reached)" };
    const d = va.map((x, i) => x - vb[i]);
    const [lo, hi] = ci(d);
    return { mean: mean(d), lo, hi, sd: sdOf(d), base: mean(vb) };
  };
  const out = { dir: path.relative(REPO, dir), seeds, arms, n: runs.length, primary: {}, contrasts: {}, endpoints: {}, clock: {}, stalls: {}, failures: {}, forcedBackoffs: {} };
  for (const a of arms) out.primary[a] = { mean: complete(a) ? mean(sums[a].map((x) => x.y)) : null, vsF0: a === "F0" ? null : contrast(a, "F0") };
  const C = [];
  for (const m of ["M1f", "M2f"]) C.push([`${m}-L1E`, `${m}-L1`, "completion only"], [`${m}-L1S`, `${m}-L1`, "scans only"], [`${m}-L2`, `${m}-L1E`, "scans given completion"],
    [`${m}-L2`, `${m}-L1S`, "completion given scans"], [`${m}-L2`, `${m}-L1`, "both"]);
  C.push(["M2-L2", "M2-L1", "package (separately tuned)"], ["M1-L2", "M1-L1", "package (separately tuned)"]);
  for (const [a, b, what] of C) { const c = contrast(a, b); if (c) out.contrasts[`${a} - ${b}`] = { what, ...c }; }
  for (const m of ["M1f", "M2f"]) {
    const L = (l) => `${m}-${l}`;
    if ([L("L1"), L("L1E"), L("L1S"), L("L2")].every((a) => sums[a] && complete(a))) {
      const d = seeds.map((_, i) => sums[L("L2")][i].y - sums[L("L1E")][i].y - sums[L("L1S")][i].y + sums[L("L1")][i].y);
      const [lo, hi] = ci(d);
      out.contrasts[`${m} interaction`] = { what: "L2 - L1E - L1S + L1", mean: mean(d), lo, hi, sd: sdOf(d) };
    }
  }
  const EK = ["linesReleased", "wavesReleased", "shortAtRelease_short", "shortAtRelease_unslotted", "shortAtRelease_noPickFace", "shortAtRelease_waitingReplenish", "shortAtRelease_stockout",
    "shortsWindow", "shortsNotAtRelease", "physicalPicks", "confirmed", "packedUnits", "shippedUnits", "wipLinesStart", "wipLinesEnd", "wipUnitsStart", "wipUnitsEnd",
    "tripsDispatched", "tripsCensored", "tripLeadMedian", "tripLeadP90", "replenRequests", "replenCensored", "replenLeadMedian", "replenLeadP90"];
  for (const a of arms) {
    if (!complete(a) || sums[a][0].linesReleased === undefined) continue;
    out.endpoints[a] = {};
    for (const k of EK) {
      const v = sums[a].map((x) => x[k]);
      out.endpoints[a][k] = { mean: v.some((x) => x == null) ? null : mean(v), nullRuns: v.filter((x) => x == null).length, vsF0: a === "F0" ? null : contrast(a, "F0", k) };
    }
  }
  out.wipStageKeys = [...new Set(Object.values(sums).flatMap((v) => (v[0] ? Object.keys(v[0]).filter((k) => /^wip(Start|End)_/.test(k)) : [])))];
  for (const a of arms) {
    if (!complete(a) || !out.endpoints[a]) continue;
    for (const k of out.wipStageKeys) {
      const v = sums[a].map((x) => (x[k] == null ? 0 : x[k]));
      out.endpoints[a][k] = { mean: mean(v), vsF0: a === "F0" ? null : contrast(a, "F0", k) };
    }
  }
  // Release cohorts against F0, per seed: waves released by both runs (common tape index) and by one only.
  out.cohorts = {};
  for (const a of arms) {
    if (a === "F0" || !complete(a) || !complete("F0")) continue;
    const per = seeds.map((s, i) => { const row = cohortDiff(get(a)[i], get("F0")[i]); return row ? { seed: s, ...row } : null; });
    if (per.some((x) => !x)) continue;
    const agg = {};
    for (const k of Object.keys(per[0]).filter((k) => k !== "seed")) { const v = per.map((x) => x[k]); const [lo, hi] = ci(v); agg[k] = { mean: mean(v), lo, hi }; }
    // Design 10a item 9: the shorts guardrail is judged on the common waves, flagged when the paired change exceeds
    // 2% of F0's common-wave shorts (either direction, as section 10).
    const rel = agg.f0Common_short.mean ? agg.dCommon_short.mean / agg.f0Common_short.mean : null;
    out.cohorts[a] = { perSeed: per, mean: agg, commonShortsRel: rel, commonShortsFlag: rel != null && Math.abs(rel) > 0.02 };
  }
  for (const a of arms) out.clock[a] = clockSummary(get(a).filter(Boolean));
  for (const a of arms) {
    const per = get(a).map((r, i) => (r ? { seed: seeds[i], y: r.primary.linesPerPickerShiftHour, ...stallSummary(r) } : null)).filter(Boolean);
    const tot = (det, k) => per.reduce((n, x) => n + (x[det] ? x[det][k] : 0), 0);
    const K = ["episodes", "pickerEpisodes", "atRiskSec", "recovered", "censored", "blockerPicker", "blockerForklift", "blockerNone", "blockerProgressed"];
    out.stalls[a] = { perSeed: per, total: Object.fromEntries(["xy", "watch"].map((det) => [det, { ...Object.fromEntries(K.map((k) => [k, tot(det, k)])),
      seedsWithEpisode: per.filter((x) => x[det] && x[det].episodes).length, maxSec: Math.max(0, ...per.map((x) => (x[det] ? x[det].maxSec : 0))),
      distinctAgentsSum: tot(det, "distinctAgents") }])), g1Seeds: per.filter((x) => x.g1).map((x) => ({ seed: x.seed, at: x.g1.at, recoveredAt: x.g1.recoveredAt })) };
  }
  // Failed runs per arm (frozen rule, runFailure) with a paired comparison against F0 on the seeds both ran:
  // the mean paired difference of the failure indicator with its bootstrap interval, and the discordant pairs.
  const fails = Object.fromEntries(arms.map((a) => [a, get(a).map((r) => (r ? runFailure(r) : null))]));
  for (const a of arms) {
    const v = fails[a];
    const known = v.filter(Boolean);
    const row = { runs: v.filter((x, i) => get(a)[i]).length, unclassified: v.filter((x, i) => get(a)[i] && !x).length,
      failed: known.filter((x) => x.failed).length, failedEither: known.filter((x) => x.failedEither).length, g1Unrecovered: known.filter((x) => x.g1Unrecovered).length,
      watchPickerCensoredRuns: known.filter((x) => x.watchPickerCensored > 0).length, xyPickerCensoredRuns: known.filter((x) => x.xyPickerCensored > 0).length,
      watchForkliftCensoredRuns: known.filter((x) => x.watchForkliftCensored > 0).length,
      failedSeeds: seeds.filter((s, i) => v[i] && v[i].failed), vsF0: null };
    if (a !== "F0" && fails.F0 && v.every(Boolean) && fails.F0.every(Boolean)) {
      const d = v.map((x, i) => (x.failed ? 1 : 0) - (fails.F0[i].failed ? 1 : 0));
      const [lo, hi] = ci(d);
      row.vsF0 = { mean: mean(d), lo, hi, armOnly: d.filter((x) => x === 1).length, f0Only: d.filter((x) => x === -1).length };
      const de = v.map((x, i) => (x.failedEither ? 1 : 0) - (fails.F0[i].failedEither ? 1 : 0));
      const [elo, ehi] = ci(de);
      row.eitherVsF0 = { mean: mean(de), lo: elo, hi: ehi };
    }
    out.failures[a] = row;
  }
  // Forced back-offs per run (secondary.forcedBackoffs; null while the simulator does not report the counter).
  for (const a of arms) {
    const rs = get(a).filter(Boolean);
    const w = rs.map((r) => (r.secondary && r.secondary.forcedBackoffs ? r.secondary.forcedBackoffs.inWindow : null));
    const t = rs.map((r) => (r.secondary && r.secondary.forcedBackoffs ? r.secondary.forcedBackoffs.total : null));
    const ok = w.filter((x) => x != null);
    out.forcedBackoffs[a] = { runs: rs.length, reported: ok.length, inWindowMean: ok.length ? mean(ok) : null, inWindowMax: ok.length ? Math.max(...ok) : null,
      totalMean: t.some((x) => x != null) ? mean(t.filter((x) => x != null)) : null, perSeed: rs.map((r, i) => ({ seed: r.cfg.seed, inWindow: w[i], total: t[i] })) };
  }
  return out;
}
function printReport(o) {
  const f = (x, d = 2) => (x == null || !Number.isFinite(x) ? "-" : x.toFixed(d));
  const c = (x, d = 2) => (x ? `${f(x.mean, d)} [${f(x.lo, d)}, ${f(x.hi, d)}]` : "-");
  console.log(`# ${o.dir}: ${o.n} runs, ${o.arms.length} arms, seeds ${o.seeds[0]}-${o.seeds[o.seeds.length - 1]} (${o.seeds.length})\n`);
  console.log("| Arm | lines/picker-h | vs F0 [95% CI] | SD diff |\n|---|---|---|---|");
  for (const a of o.arms) console.log(`| ${a} | ${f(o.primary[a].mean)} | ${c(o.primary[a].vsF0)} | ${f(o.primary[a].vsF0 && o.primary[a].vsF0.sd)} |`);
  console.log("\n| Contrast | what | mean [95% CI] | SD |\n|---|---|---|---|");
  for (const [k, v] of Object.entries(o.contrasts)) console.log(`| ${k} | ${v.what} | ${c(v)} | ${f(v.sd)} |`);
  console.log("\n| Arm | position | n | raw bias s | raw SD | net-of-waits bias | net SD | net p10 / p90 | net bias vs the arm's clock |\n|---|---|---|---|---|---|---|---|---|");
  for (const a of o.arms) for (const [pos, v] of Object.entries(o.clock[a])) {
    if (pos === "firstVisitDecomposition") continue;
    console.log(`| ${a} | ${pos} | ${v.raw.n} | ${f(v.raw.bias, 1)} | ${f(v.raw.sd, 1)} | ${f(v.netOfWaits.bias, 1)} | ${f(v.netOfWaits.sd, 1)} | ${f(v.netOfWaits.p10, 1)} / ${f(v.netOfWaits.p90, 1)} | ${f(v.netOfWaitsCorrected.bias, 1)} |`);
  }
  console.log("\n| Arm | detector | episodes (picker) | seeds | agents (sum over seeds) | time at risk s | max s | recovered / censored | blocker picker / forklift / none | blocker progressed | G1 global |\n|---|---|---|---|---|---|---|---|---|---|---|");
  for (const a of o.arms) for (const det of ["xy", "watch"]) {
    const t = o.stalls[a].total[det];
    console.log(`| ${a} | ${det} | ${t.episodes} (${t.pickerEpisodes}) | ${t.seedsWithEpisode} | ${t.distinctAgentsSum} | ${f(t.atRiskSec, 0)} | ${f(t.maxSec, 0)} | ${t.recovered} / ${t.censored} | ${t.blockerPicker} / ${t.blockerForklift} / ${t.blockerNone} | ${t.blockerProgressed} | ${det === "watch" ? o.stalls[a].g1Seeds.map((g) => `${g.seed}@${f(g.at, 0)}${g.recoveredAt == null ? " unrecovered" : ""}`).join(", ") || "none" : ""} |`);
  }
  console.log("\n| Arm | runs | failed (movementWatch reading) | failed (either detector) | unrecovered G1 | watch picker stall open at end | xy picker episode open at end (long wait) | watch forklift stall open at end (not in the rule) | failed minus F0 [95% CI] (arm only / F0 only) | failed (either) minus F0 | forced back-offs in window, mean (max; runs reporting) |\n|---|---|---|---|---|---|---|---|---|---|---|");
  for (const a of o.arms) {
    const F = o.failures[a], B = o.forcedBackoffs[a];
    console.log(`| ${a} | ${F.runs}${F.unclassified ? ` (${F.unclassified} without probes)` : ""} | ${F.failed}${F.failedSeeds.length ? ` (${F.failedSeeds.join(", ")})` : ""} | ${F.failedEither} | ${F.g1Unrecovered} | ${F.watchPickerCensoredRuns} | ${F.xyPickerCensoredRuns} | ${F.watchForkliftCensoredRuns} | ${F.vsF0 ? `${c(F.vsF0, 3)} (${F.vsF0.armOnly} / ${F.vsF0.f0Only})` : "-"} | ${F.eitherVsF0 ? c(F.eitherVsF0, 3) : "-"} | ${B.reported ? `${f(B.inWindowMean, 1)} (${f(B.inWindowMax, 0)}; ${B.reported}/${B.runs})` : `null (0/${B.runs})`} |`);
  }
  const EK = ["linesReleased", "shortAtRelease_short", "shortAtRelease_unslotted", "shortAtRelease_waitingReplenish", "shortAtRelease_stockout", "shortsNotAtRelease", "physicalPicks", "confirmed", "packedUnits", "shippedUnits",
    "wipLinesStart", "wipLinesEnd", "wipUnitsEnd", "tripsCensored", "tripLeadMedian", "tripLeadP90", "replenRequests", "replenCensored", "replenLeadMedian", "replenLeadP90"];
  console.log(`\n| Arm | ${EK.join(" | ")} |\n|---|${EK.map(() => "---").join("|")}|`);
  for (const a of Object.keys(o.endpoints)) console.log(`| ${a} | ${EK.map((k) => (a === "F0" ? f(o.endpoints[a][k].mean, 1) : c(o.endpoints[a][k].vsF0, 1))).join(" | ")} |`);
  // WIP by stage at both boundaries (stages that are zero in every run of every arm are left out).
  const others = Object.keys(o.endpoints).filter((a) => a !== "F0");
  const WK = (o.wipStageKeys || []).filter((k) => o.endpoints.F0 && o.endpoints.F0[k] && Object.keys(o.endpoints).some((a) => o.endpoints[a][k] && o.endpoints[a][k].mean !== 0));
  if (WK.length) {
    console.log(`\n| WIP stage | F0 mean | ${others.map((a) => `${a} vs F0 [95% CI]`).join(" | ")} |\n|---|---|${others.map(() => "---").join("|")}|`);
    for (const k of WK) console.log(`| ${k.replace(/^wip/, "").replace("_units_", " units ").replace("_", " ")} | ${f(o.endpoints.F0[k].mean, 1)} | ${others.map((a) => c(o.endpoints[a][k].vsF0, 1)).join(" | ")} |`);
  }
  console.log("\n| Arm vs F0 | common waves | only arm / only F0 | d shorts on common waves | d shorts on extra waves | of which unslotted (common / extra) | waiting replen. (common / extra) | stockout (common / extra) | d all release shorts | common-wave shorts vs F0 (flag > 2%) |\n|---|---|---|---|---|---|---|---|---|---|");
  for (const [a, v] of Object.entries(o.cohorts)) {
    const m = v.mean;
    console.log(`| ${a} | ${f(m.commonWaves.mean, 1)} | ${f(m.onlyArm.mean, 1)} / ${f(m.onlyF0.mean, 1)} | ${c(m.dCommon_short, 1)} | ${c(m.dExtra_short, 1)} | ${f(m.dCommon_unslotted.mean, 1)} / ${f(m.dExtra_unslotted.mean, 1)} | ${f(m.dCommon_waitingReplenish.mean, 1)} / ${f(m.dExtra_waitingReplenish.mean, 1)} | ${f(m.dCommon_stockout.mean, 1)} / ${f(m.dExtra_stockout.mean, 1)} | ${c(m.dAllRelease_short, 1)} | ${v.commonShortsRel == null ? "-" : `${(100 * v.commonShortsRel).toFixed(1)}%${v.commonShortsFlag ? " FLAG" : ""}`} |`);
  }
}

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
  else if (flag("report")) {
    const o = report(path.resolve(arg("report")));
    if (arg("json")) fs.writeFileSync(path.resolve(arg("json")), JSON.stringify(o, null, 1));
    printReport(o);
  }
  else if (flag("child")) {
    // A matrix child: the job carries its role; the manifest is computed before the run and sealed after it.
    const prov = require("./provenance");
    const cfg = JSON.parse(arg("child"));
    const role = prov.assertJobRole(cfg, cfg.role);
    const exp = prov.expected(cfg, { role });
    const { rec } = runArm(cfg);
    fs.writeFileSync(arg("out"), JSON.stringify(rec));
    prov.seal(arg("out"), exp);
  } else if (flag("matrix")) {
    // Role and seed checks happen in runMatrix (one role per matrix, inferred from the seeds or --role).
    const arms = list(arg("arms", "F0"));
    const seeds = seedList(arg("seeds", "1001-1020"));
    const modes = list(arg("modes", "normal"));
    const tape = arg("tape", "train");
    const base = { tape, tapeDays: Number(arg("tape-days", 12)), hours: Number(arg("hours", DEFAULTS.hours)), warmupMin: Number(arg("warmup-min", DEFAULTS.warmupMin)), pickers: Number(arg("pickers", DEFAULTS.pickers)),
      strategy: arg("strategy", DEFAULTS.strategy), entries: !flag("no-entries") };
    if (arg("clock-offset") !== undefined) base.clockOffsetSec = Number(arg("clock-offset"));
    if (arg("m3-model")) base.m3File = path.resolve(arg("m3-model"));
    const jobsList = [];
    for (const arm of arms) for (const mode of modes) for (const seed of seeds) jobsList.push({ ...base, arm, mode, seed });
    runMatrix(jobsList, path.resolve(arg("out", path.join(STUDY_DIR, "out", "runs"))), { jobs: Number(arg("jobs", 6)), force: flag("force"), role: arg("role", null) })
      .then((r) => { console.log(JSON.stringify(r)); process.exit(r.failed ? 1 : 0); });
  } else {
    const cfg = { arm: arg("arm", "F0"), seed: Number(arg("seed", 1001)), tape: arg("tape", "train"), tapeDays: Number(arg("tape-days", 12)), hours: Number(arg("hours", DEFAULTS.hours)),
      warmupMin: Number(arg("warmup-min", DEFAULTS.warmupMin)), pickers: Number(arg("pickers", DEFAULTS.pickers)), strategy: arg("strategy", DEFAULTS.strategy), mode: arg("mode", "normal"), entries: !flag("no-entries") };
    if (arg("tuning")) cfg.tuningFile = path.resolve(arg("tuning"));
    if (arg("tuning-json")) cfg.tuning = JSON.parse(arg("tuning-json"));
    if (arg("m3-model")) cfg.m3File = path.resolve(arg("m3-model"));
    // Single run: role checked (--role, or the role of the seed); with --out the record is sealed with its manifest,
    // an existing verified record is reused, and an existing record whose manifest is missing or differs is
    // refused unless --force.
    const prov = require("./provenance");
    if (arg("clock-offset") !== undefined) cfg.clockOffsetSec = Number(arg("clock-offset"));
    cfg.role = prov.assertJobRole(cfg, arg("role", null));
    const out = arg("out") ? path.resolve(arg("out")) : null;
    const exp = prov.expected(cfg, { role: cfg.role });
    let rec;
    if (out && fs.existsSync(out) && !flag("force")) {
      const c = prov.check(out, exp);
      if (!c.ok) throw new Error(`run_arm: refusing existing ${path.relative(REPO, out)}: ${c.reason}${c.fields.length ? " (" + c.fields.join(", ") + ")" : ""}; pass --force to overwrite`);
      rec = readJson(out);
      console.error(`reusing verified ${path.relative(REPO, out)} (manifest ${c.manifestHash})`);
    } else {
      rec = runArm(cfg).rec;
      if (out) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(rec)); prov.seal(out, exp); }
    }
    const { dispatch, ...brief } = rec;
    console.log(JSON.stringify({ ...brief, bins: undefined, dispatch: { count: dispatch.count, inWindow: dispatch.inWindow, inferMs: dispatch.inferMs } }, null, 1));
  }
}
