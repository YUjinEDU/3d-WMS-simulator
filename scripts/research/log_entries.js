#!/usr/bin/env node
"use strict";
// Research logger v2: aisle ENTRY ATTEMPTS and WAITS (not occupancy). Script-level only, nothing under src/ changes.
// Motivation: docs/reviews/experiment-design-review-codex-2026-12-15.md finding 3 and docs/study1/experiment-design.md sec. 6.
// An occupied aisle can admit a same-direction picker and an empty aisle can be blocked by a waiting forklift,
// so the label is "how long did this picker wait to get in, and what blocked it".
//
// Technique (as scripts/audit_trolley_collisions.js): pass-through wrappers on instance methods of the running
// simulator. Each wrapper calls the original with the same arguments, returns the original result and only reads
// state through side-effect-free accessors (Map.get, classify, inferAisleEntryIntent). --selftest check 1 proves the
// KPIs are identical with and without them. Everything this script needs from the simulator is listed in DEPENDS.
//
// One JSON-lines file per run (all times are sim seconds, stamped at the END of the 0.25 s tick that did the thing):
//   meta      configuration, aisle list with geometry, wave tape (partition, days), code version
//   dispatch  t, picker, trip, wave, issued route (FULL waypoints incl. the staging approach, ordered stops with
//             aisle/x/side), plannedDist, plannedDur (system's planned duration WITHOUT the drawn setup),
//             candidate {id, rank, issuedEqualsCandidate0, deviated}, hidden {setupSec, idealDurRaw, walkFactor, pickFactor}
//   scan      pick confirmation as the simulator applies it: t (= confirm time), pickT, confirmT, delayed, channel;
//             unrecorded moves: scan:false (a pick with no scan at all)
//   entry     one per aisle entry attempt of a picker: aisle, side (-1 west / +1 east end), dir, mode (traverse|return),
//             wantT, enterT, waited (seconds the simulator counted as waiting), spanSec (enterT - wantT),
//             waitByKind, blockers [{kind,id,sec}], waitAisleEmptySec, gaveUp, censored, ...
//   exit      the picker left the aisle: side, how (walk-out | released | censored), entryT, dwell
//   forklift  ev lock | release | waitStart | waitEnd with forklift id and task kind (replenish | putaway | charge)
//   standin   a picker stepped into an aisle opening to let a forklift pass (rule D): aisle, forklift, toEnter (true only when that is the
//             aisle the picker was heading to), start, end, sec. NOT an entry wait unless toEnter.
//   forkliftWait  a forklift waited (route reserved by X | waiting for X to clear aisle | yield to X): kind, blocker, start, end, sec
//   tripEnd   t, picker, trip, cancelled
//   end       KPIs, unit ledger closure, censoring info, wait ledger per picker
//
// Usage:
//   node scripts/research/log_entries.js --strategy RANDOM --pickers 6 --seed 9173 --hours 4 [--out dir|file.jsonl]
//        [--tape train|val|test --tape-days 12] [--realism on|off] [--forklifts 2] [--packers 4]
//   node scripts/research/log_entries.js --matrix --seeds 1-40 --pickers 3,4,6,8 --strategies RANDOM --jobs 16 --out <dir>
//   node scripts/research/log_entries.js --summarize <file.jsonl>
//   node scripts/research/log_entries.js --selftest [--hours 4]
//   node scripts/research/log_entries.js --deps          (print the simulator internals this script depends on)
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { fork, execFileSync } = require("node:child_process");

const REPO = path.resolve(__dirname, "..", "..");
const SCRIPT_VERSION = 3;

const arg = (name, fallback) => {
  const i = process.argv.indexOf("--" + name);
  return i >= 0 && process.argv[i + 1] !== undefined && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : fallback;
};
const flag = (name) => process.argv.includes("--" + name);
const list = (s) => String(s).split(",").map((x) => x.trim()).filter(Boolean);
function seedList(s) {
  const out = [];
  for (const part of list(s)) {
    const m = /^(\d+)-(\d+)$/.exec(part);
    if (m) for (let k = Number(m[1]); k <= Number(m[2]); k++) out.push(k);
    else out.push(Number(part));
  }
  return out;
}

// Every simulator name this script touches. Re-check after the movement / TrafficGrid branch merges.
const DEPENDS = [
  "src/core/sim: WarehouseSim, FIXED_DT, buildHeadlessLayout, DEVICE_TYPES.PAPER_LIST",
  "src/core/footwear/routing: enumerateRouteCandidates(stops, supportPoints, T, io, unloadPoint) -> [0]",
  "src/core/sim/planning/propagate: aisleVisitsOf(waypoints, classify)  (selftest check 3 only)",
  "WarehouseSim constructor options: refs, demand, waves, skus, pickerCount, packStationCount, forkliftCount, realism{enabled,seed}, callbacks",
  "WarehouseSim callbacks: onPickerWaveStart(p), onPickerWaveComplete(p, info{cancelled})",
  "WarehouseSim fields: pickers[], pickerCount, packStationCount, forklifts[]{id,service}, supportPoints, T.z(), io{x,z}, simTime, routeDeviations, tickCount",
  "WarehouseSim methods: step(dt), getKpis() (.traffic, .inventory, .completedTrips, .unitLedger), resequenceNextAisle(p, lockedAisleId, curX) -> bool [wrapped]",
  "picker fields: id, index, x, z, phase, active, stopCursor, orderedStops[]{slot.x, aisleZ, loc.id, loc.facing, orderId}, waypoints[]{x,z,stopIndex}, step,",
  "    waveId, batchId, pendingItem.stops, plannedDistance, setupDuration, idealDuration, walkFactor, pickFactor, activeChannel, deviceType, stopTaskMap, pickDuration",
  "sim.traffic (TrafficGrid): classify(x,z)->{kind,aisleId,cz}, aisles Map{pickers:Set, dir, mode, forklift, forkliftWaiters:Set, pickerQueue[]},",
  "    agentStats Map{waitTime}, lcX/ccX/rcX, aisleZs, rightMaxZ, packingQueueSpot(i), inferAisleEntryIntent(waypoints, step, aisleId, curX, nx)->{mode:'traverse'|'uturn',dir}",
  "    walk(id,x,z,goal,peers,dt,speed,queue,route,step,meta) [wrapped], tryStepPicker(id,x,z,nx,nz,waypoints,step,dt,{hasTrolley}) -> {allowed,blockedBy,reason} [wrapped],",
  "    recordWait(id,x,z,dt,blockedBy,reason) [wrapped; the single wait ledger], recordMotionWait(...) [wrapped; same args, booked in agentStats.motionWaitTime],",
  "    motion.states Map {refuge:{aisleId}} (read for the stand-in rule), forklift ids sim.forklifts[i].id (their waits become forkliftWait records)",
  "wait REASON STRINGS: the table WAIT_RULES at the top of the file is the single list (a string with no rule -> selftest throws; data runs count it as kind 'unknown')",
  "movement/routeStep.js behaviour: walk() returns yielding:true and calls recordWait for the give-way pocket BEFORE tryStepPicker is reached",
];

// ================================================================================================
// WAIT REASON TABLE - the one place to edit when TrafficGrid / routeStep / WarehouseSim wording changes.
// A wait reaches this script through one of five calls; `via` names which:
//   step    TrafficGrid.recordWait called inside tryStepPicker (a denial at the aisle mouth or inside an aisle)
//   walk    TrafficGrid.recordWait called inside walk()/routeStep (give-way pocket, refuge)
//   sim     TrafficGrid.recordWait called directly by WarehouseSim (car-following stop, packing queue, forklift waits)
//   motion  TrafficGrid.recordMotionWait (a peer capped the speed; booked in agentStats.motionWaitTime, NOT waitTime)
//   backoff the deadlock-guard branch of tryStepPicker (adds to waitTime without recordWait; reason from its return)
// A rule matches when `re` matches the reason, the actor kind is allowed and `via` is listed.
//   kind(c)   blocker kind (a short snake_case name)
//   entry(c)  true: the wait is an aisle-ENTRY wait (picker not yet inside, target aisle c.ctx.target or rule.target(c)); it
//             goes into the picker's pending `entry` record. false/absent: it is booked under its kind in the wait ledger only.
//   cause(c)  optional finer cause, from the aisle state at the moment of the call
//   target(c) optional override of the aisle the wait is about
// c = { reason, via, actor, ps, ctx, A, tg, x, z, blockedBy }: ctx = the wrapper context of this call (target aisle,
// entryAttempt, intent, goalDir), A = state of ctx.target.
// A reason no rule matches: --selftest throws; data runs count it as kind "unknown" and print the strings at the end.
const lockOf = (c) => (c.A && c.A.forklift ? "forklift_lock" : c.A && c.A.forkliftWaiters.size ? "forklift_waiter" : null);
const refugeOf = (c) => { // the refuge record kept by movement state, and whether it is in an aisle this picker is heading to
  const st = c.tg.motion.states.get(c.ps.p.id), r = st && st.refuge;
  if (!r) return { aisle: null, toEnter: false };
  const p = c.ps.p, heading = new Set();
  for (const k of [p.step, p.step + 1]) { const w = p.waypoints && p.waypoints[k]; if (w) heading.add(c.tg.classify(w.x, w.z).aisleId); }
  return { aisle: r.aisleId, toEnter: heading.has(r.aisleId) };
};
const WAIT_RULES = [
  // ---- picker waits at an aisle mouth (tryStepPicker)
  { re: /^forklift \S+ in aisle$/, actor: "picker", via: ["step"], kind: (c) => lockOf(c) || "forklift_waiter", entry: () => true },
  { re: /^refuge of \S+ in aisle mouth$/, actor: "picker", via: ["step"], kind: () => "refuge_in_mouth", entry: () => true },
  { re: /^aisle busy \(/, actor: "picker", via: ["step"], needs: (c) => c.ctx.intent && c.A,
    kind: (c) => (c.A.mode === "traverse" && c.ctx.intent.mode === "traverse" && c.A.dir !== c.ctx.intent.dir ? "opposing_direction" : "picker_in_aisle"),
    cause: (c) => (c.A.mode === "traverse" && c.ctx.intent.mode === "traverse" && c.A.dir !== c.ctx.intent.dir ? "opposing_direction" : c.A.mode !== "traverse" ? "occupant_uturn" : "entrant_uturn"),
    entry: () => true },
  { re: /^aisle queue \(/, actor: "picker", via: ["step"], kind: () => "queue", entry: () => true },
  { re: /^queued behind /, actor: "picker", via: ["step", "sim"],
    kind: (c) => (c.via === "step" ? (c.ctx.entryAttempt ? "cell_reservation" : "aisle_follow") : c.tg.classify(c.x, c.z).kind === "aisle" ? "aisle_follow" : "corridor_follow"),
    entry: (c) => c.via === "step" && c.ctx.entryAttempt },
  // ---- picker waits decided in routeStep before tryStepPicker (walk() returns yielding)
  { re: /^give way at aisle end$/, actor: "picker", via: ["walk"], kind: (c) => (c.ctx.entryAttempt ? "give_way_pocket" : "other_pocket"), entry: (c) => c.ctx.entryAttempt,
    cause: (c) => (c.A && c.A.mode === "uturn" ? "occupant_uturn" : c.A && c.A.dir !== c.ctx.goalDir ? "opposing_direction" : "unknown") },
  // a forklift works / waits for the target aisle: an entry wait. A forklift elsewhere that this picker stands in the way of
  // (clearFor request, or a stretch of corridor to clear): the picker is not waiting for the aisle.
  { re: /^clear vehicle approach$/, actor: "picker", via: ["walk"], kind: (c) => (c.ctx.entryAttempt && lockOf(c)) || "forklift_clear", entry: (c) => Boolean(c.ctx.entryAttempt && lockOf(c)) },
  // stand-in: the picker steps into an aisle opening to let a forklift pass (rule D). It is an entry wait only when that
  // aisle is the one the picker is heading to (current or next waypoint); otherwise it is a stand-in record only.
  { re: /^refuge for forklift \S+$/, actor: "picker", via: ["walk"], kind: () => "forklift_refuge", entry: (c) => refugeOf(c).toEnter,
    target: (c) => refugeOf(c).aisle, cause: (c) => (refugeOf(c).toEnter ? "to_enter_target" : "stand_in") },
  { re: /^acknowledging yield$/, actor: "picker", via: ["step", "walk", "sim"], kind: () => "negotiate" },
  { re: /^yielding \(backoff\)$/, actor: "picker", via: ["backoff"], kind: (c) => (c.ctx && c.ctx.entryAttempt ? "deadlock_backoff" : "other_backoff"), entry: (c) => Boolean(c.ctx && c.ctx.entryAttempt) },
  { re: /^packing queue$/, actor: "picker", via: ["sim"], kind: () => "packing_queue" },
  { re: /^yield to \S+$/, actor: "picker", via: ["motion"], kind: () => "motion_yield" },
  // ---- forklift waits (logged as `forkliftWait` episodes, never as picker entries)
  { re: /^route reserved by \S+$/, actor: "forklift", via: ["sim"], kind: () => "forklift_route_reserved" },
  { re: /^waiting for \S+ to clear aisle$/, actor: "forklift", via: ["sim"], kind: () => "forklift_aisle_wait" },
  { re: /^yield to \S+$/, actor: "forklift", via: ["motion"], kind: () => "forklift_yield" },
];
// every kind a rule above can produce, plus "unknown"; used only for documentation and the selftest
const normReason = (s) => String(s).replace(/\b(P|FL)\d+\b/g, "$1#");

// ------------------------------------------------------------------------------------------------ helpers
const q = (arr, p) => {
  if (!arr.length) return null;
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
const sum = (a) => a.reduce((x, y) => x + y, 0);
const bump = (o, k, v) => { o[k] = (o[k] || 0) + v; };

function codeVersion() {
  const git = (...a) => { try { return execFileSync("git", a, { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch (e) { return null; } };
  const status = git("status", "--porcelain", "--", "src", "scripts", "data");
  return { commit: git("rev-parse", "HEAD") || "unknown", branch: git("rev-parse", "--abbrev-ref", "HEAD"), dirty: status === null ? null : status.length > 0, node: process.version, script: SCRIPT_VERSION };
}

function normCfg(o) {
  return {
    strategy: String(o.strategy || "RANDOM").toUpperCase(), pickers: Number(o.pickers ?? 6), seed: Number(o.seed ?? 9173),
    hours: Number(o.hours ?? 4), realism: o.realism !== false && o.realism !== "off", forklifts: Number(o.forklifts ?? 2),
    packers: Number(o.packers ?? 4), tape: o.tape || null, tapeDays: Number(o.tapeDays ?? 12),
  };
}

// extra (optional, research harness only): { realism: {...} merged into realism, dispatchPolicy } - the default
// (no extra) builds exactly the sim this script always built.
function buildSim(cfg, callbacks, extra = null) {
  const { WarehouseSim, buildHeadlessLayout } = require("../../src/core/sim");
  const data = require("../../data/footwear.json");
  const wavesJson = require("../../data/waves.json");
  let cad = null;
  try { cad = require("../../data/cad_layout.json"); } catch (e) { /* optional */ }
  let waves = wavesJson.waves, demand = wavesJson.demand, tape = null;
  if (cfg.tape) {
    const { buildTapes } = require("./wave_tapes");
    const tapes = buildTapes(wavesJson);
    const t = tapes.pick(cfg.tape, cfg.seed, cfg.tapeDays);
    waves = t.waves;
    demand = tapes.demandTrain; // stock heat from training days only
    tape = { part: t.part, seed: t.seed, days: t.days, waves: t.waves.length, lines: t.lines,
      partitionDays: { train: tapes.train.length, val: tapes.val.length, test: tapes.test.length } };
  }
  const sim = new WarehouseSim({
    ...buildHeadlessLayout(data, cfg.strategy, cad), refs: data.refs, demand, waves, skus: wavesJson.skus,
    pickerCount: cfg.pickers, packStationCount: cfg.packers, forkliftCount: cfg.forklifts,
    realism: { enabled: cfg.realism, seed: cfg.seed, ...(extra && extra.realism ? extra.realism : {}) }, ...(callbacks ? { callbacks } : {}),
    ...(extra && extra.dispatchPolicy ? { dispatchPolicy: extra.dispatchPolicy } : {}),
  });
  return { sim, tape };
}

// ------------------------------------------------------------------------------------------------ the logger
class EntryLogger {
  constructor(sim, cfg, emit, opts = {}) {
    this.sim = sim; this.cfg = cfg; this.emit = emit;
    this.strict = Boolean(opts.strict); // selftest: an unknown wait reason throws; data runs count it as kind "unknown"
    this.unknown = new Map(); // normalised reason -> { count, sec, via }
    this.tg = sim.traffic;
    this.dt = require("../../src/core/sim").FIXED_DT;
    this.checkSim();
    const { DEVICE_TYPES } = require("../../src/core/sim");
    this.PAPER = DEVICE_TYPES.PAPER_LIST;
    this.enumerate = require("../../src/core/footwear/routing").enumerateRouteCandidates;
    this.pickers = sim.pickers.slice(0, sim.pickerCount);
    this.ps = new Map();
    for (const p of this.pickers) {
      this.ps.set(p.id, { p, trip: 0, wave: null, cur: null, pend: null, members: new Set(), enteredNow: new Set(), insideT: new Map(),
        tickW: [], tickM: [], lastWT: 0, lastMT: 0, scanQ: [], entryCount: 0, tripEntryWait: 0, stand: null });
    }
    this.flIds = new Set(sim.forklifts.map((f) => f.id));
    this.flWait = new Map(); // forklift id -> open wait episode
    this.flLedger = {}; // forklift id -> { simTotal, simMotion, unseen, unseenMotion, byKind }
    this.flTick = new Map(); // forklift id -> { w, m } seconds seen by the wrappers this tick
    this.flStat = new Map(); // forklift id -> { wt, mt } previous agentStats values
    for (const id of this.flIds) { this.flLedger[id] = { simTotal: 0, simMotion: 0, unseen: 0, unseenMotion: 0, byKind: {} }; this.flTick.set(id, { w: 0, m: 0 }); this.flStat.set(id, { wt: 0, mt: 0 }); }
    this.fk = new Map(); // aisleId -> { lock, task, waiters:Set }
    this.fkTask = new Map(); // forklift id -> task kind at lock time
    this.logged = {}; // picker -> sum of logged entry waits
    this.ledger = {}; // picker -> { simTotal, simEntry, byKind:{}, unseen }
    for (const p of this.pickers) { this.logged[p.id] = 0; this.ledger[p.id] = { simTotal: 0, simEntry: 0, byKind: {}, entryKinds: {}, otherKinds: {}, unseen: 0, mixedTicks: 0, simMotion: 0, seenMotion: 0, unseenMotion: 0 }; }
    this.counters = { entries: 0, entriesEntered: 0, entriesGaveUp: 0, entriesCensored: 0, exits: 0, scans: 0, scansDelayed: 0, scansUnrecorded: 0, dispatches: 0,
      resequences: 0, standIns: 0, standInsToEnter: 0, forkliftWaits: 0, unexplainedEntries: 0, enteredNotMember: 0, geometryMismatch: 0, deviated: 0, mismatchRoutes: 0, notTrolleyEntries: 0 };
    this.inConfirm = false;
    this.aisleGeom = this.buildAisleGeom();
    this.install();
  }

  checkSim() {
    const need = (c, what) => { if (!c) throw new Error(`log_entries: required simulator member missing: ${what}. This script targets main; re-check DEPENDS after the movement/TrafficGrid merge.`); };
    const s = this.sim, tg = this.tg;
    need(Array.isArray(s.pickers) && Number.isFinite(s.pickerCount), "sim.pickers / sim.pickerCount");
    need(Array.isArray(s.forklifts) && s.forklifts.length >= 0, "sim.forklifts");
    need(Number.isFinite(s.packStationCount) && s.supportPoints && s.T && s.io, "sim.packStationCount / supportPoints / T / io");
    need(typeof s.resequenceNextAisle === "function", "sim.resequenceNextAisle()");
    need(s.wms && ["cmdConfirmPick", "_applyConfirmPick", "noteUnrecordedPhysicalMove"].every((f) => typeof s.wms[f] === "function"), "sim.wms.cmdConfirmPick/_applyConfirmPick/noteUnrecordedPhysicalMove");
    need(tg && tg.aisles instanceof Map && tg.agentStats instanceof Map && tg.waitState instanceof Map, "traffic.aisles / agentStats / waitState (Map)");
    for (const f of ["classify", "walk", "tryStepPicker", "recordWait", "recordMotionWait", "inferAisleEntryIntent", "packingQueueSpot"]) need(typeof tg[f] === "function", `traffic.${f}()`);
    for (const k of ["lcX", "ccX", "rcX", "aisleZs"]) need(tg[k] !== undefined, `traffic.${k}`);
    need(tg.motion && tg.motion.states instanceof Map, "traffic.motion.states (Map; state.refuge.aisleId is read for the refuge rule)");
    need(s.forklifts.every((f) => typeof f.id === "string"), "sim.forklifts[i].id");
    const p = s.pickers[0];
    for (const k of ["id", "index", "x", "z", "phase", "active", "stopCursor", "orderedStops", "waypoints", "step", "waveId", "setupDuration", "idealDuration", "plannedDistance", "walkFactor", "pickFactor"]) need(k in p, `picker.${k}`);
    // a TrafficGrid aisle record must still carry these (create one without side effects: look at an existing one lazily)
  }

  buildAisleGeom() {
    const { CORRIDOR_HALF_W: H } = require("../../src/core/footwear/TrafficGrid");
    const tg = this.tg, r = (v) => Math.round(v * 100) / 100;
    const m = new Map();
    for (const loc of this.sim.locs) {
      if (loc.level !== 1) continue;
      const z = this.sim.T.z(loc.aisleY);
      const c = tg.classify(loc.sx, z);
      if (!c.aisleId) continue;
      const g = m.get(c.aisleId) || { id: c.aisleId, side: c.aisleId[0], z: r(c.cz), x0: Infinity, x1: -Infinity, locations: 0 };
      g.x0 = Math.min(g.x0, r(loc.sx)); g.x1 = Math.max(g.x1, r(loc.sx)); g.locations++;
      m.set(c.aisleId, g);
    }
    for (const g of m.values()) {
      g.mouthWestX = r(g.side === "L" ? tg.lcX + H : tg.ccX + H);
      g.mouthEastX = r(g.side === "L" ? tg.ccX - H : tg.rcX - H);
    }
    return m;
  }

  metaRecord(tape) {
    const tg = this.tg, s = this.sim, r = (v) => Math.round(v * 100) / 100;
    return { type: "meta", version: SCRIPT_VERSION, cfg: this.cfg, tick: require("../../src/core/sim").FIXED_DT, io: { x: r(s.io.x), z: r(s.io.z) },
      corridors: { lcX: r(tg.lcX), ccX: r(tg.ccX), rcX: r(tg.rcX) }, aisles: [...this.aisleGeom.values()], tape, code: codeVersion(),
      timeConvention: "end of the 0.25 s tick", depends: DEPENDS };
  }

  // ---------------------------------------------------------------------------------- wrappers (pass-through)
  install() {
    const L = this, tg = this.tg, sim = this.sim, wms = sim.wms;
    const oWalk = tg.walk.bind(tg), oStep = tg.tryStepPicker.bind(tg), oRec = tg.recordWait.bind(tg);

    tg.walk = function (...a) {
      const ps = L.ps.get(a[0]);
      if (!ps) return oWalk(...a);
      const d = tg.classify(a[3].x, a[3].z);
      const A = d.aisleId ? tg.aisles.get(d.aisleId) : null;
      ps.cur = { via: "walk", target: d.aisleId, entryAttempt: d.kind === "aisle" && !(A && A.pickers.has(a[0])), intent: null, hasTrolley: true, goalDir: Math.sign(a[3].x - a[1]) };
      try { return oWalk(...a); } finally { ps.cur = null; }
    };

    tg.tryStepPicker = function (...a) {
      const ps = L.ps.get(a[0]);
      if (!ps) return oStep(...a);
      const [id, x, z, nx, nz, wps, step, dt, opts] = a;
      const next = tg.classify(nx, nz);
      const A = next.aisleId ? tg.aisles.get(next.aisleId) : null;
      const entryAttempt = next.kind === "aisle" && !(A && A.pickers.has(id));
      const hasTrolley = !(opts && opts.hasTrolley === false);
      const intent = entryAttempt && hasTrolley ? tg.inferAisleEntryIntent(wps, step, next.aisleId, x, nx) : null;
      const pre = A ? { n: A.pickers.size, dir: A.dir, mode: A.mode, forklift: A.forklift, waiters: A.forkliftWaiters.size, queue: A.pickerQueue.length } : { n: 0, dir: 0, mode: "idle", forklift: null, waiters: 0, queue: 0 };
      const ctx = { via: "step", target: next.aisleId, entryAttempt, intent, hasTrolley };
      ps.cur = ctx;
      let res;
      try { res = oStep(...a); } finally { ps.cur = null; }
      if (entryAttempt && res.allowed) L.onEnter(ps, next.aisleId, x, nx, intent, hasTrolley, pre);
      else if (!res.allowed && res.reason === "yielding (backoff)") {
        // deadlock-guard backoff: bypasses recordWait inside the grid (st.waitTime += dt directly)
        ps.cur = ctx;
        try { L.onWait(id, x, z, dt, null, res.reason, "backoff"); } finally { ps.cur = null; }
      }
      return res;
    };

    tg.recordWait = function (id, x, z, dt, blockedBy, reason) {
      const ps = L.ps.get(id);
      L.onWait(id, x, z, dt, blockedBy, reason, ps && ps.cur ? ps.cur.via : "sim");
      return oRec(id, x, z, dt, blockedBy, reason);
    };
    const oMot = tg.recordMotionWait.bind(tg);
    tg.recordMotionWait = function (id, x, z, dt, blockedBy, reason) {
      L.onWait(id, x, z, dt, blockedBy, reason, "motion");
      return oMot(id, x, z, dt, blockedBy, reason);
    };

    const oReseq = sim.resequenceNextAisle.bind(sim);
    sim.resequenceNextAisle = function (p, lockedAisleId, curX) {
      const r = oReseq(p, lockedAisleId, curX);
      if (r) L.onResequence(p, lockedAisleId);
      return r;
    };

    const oConfirm = wms.cmdConfirmPick.bind(wms);
    wms.cmdConfirmPick = function (actor, args) {
      const ps = L.ps.get(actor.id);
      if (!ps) return oConfirm(actor, args);
      const info = L.pickInfo(ps, actor);
      L.inConfirm = true;
      let res;
      try { res = oConfirm(actor, args); } finally { L.inConfirm = false; }
      if (res && res.queued) ps.scanQ.push({ ...info, taskId: args.taskId, channel: actor.activeChannel || actor.deviceType, pickT: sim.simTime });
      else L.onScan(ps, { ...info, taskId: args.taskId, channel: actor.activeChannel || actor.deviceType, pickT: sim.simTime }, sim.simTime);
      return res;
    };
    const oApply = wms._applyConfirmPick.bind(wms);
    wms._applyConfirmPick = function (actor, args) {
      const ps = L.ps.get(actor.id);
      if (ps && !L.inConfirm) { // a flush of delayed / paper confirmations
        const i = ps.scanQ.findIndex((e) => e.taskId === args.taskId);
        if (i < 0) throw new Error(`log_entries: flushed confirmation for task ${args.taskId} was never queued (picker ${actor.id})`);
        const item = ps.scanQ.splice(i, 1)[0];
        L.onScan(ps, item, args.simTime);
      }
      return oApply(actor, args);
    };
    const oUnrec = wms.noteUnrecordedPhysicalMove.bind(wms);
    wms.noteUnrecordedPhysicalMove = function (actor, cell, delta, simTime, note) {
      const ps = L.ps.get(actor.id);
      if (ps) {
        const info = L.pickInfo(ps, actor);
        L.counters.scansUnrecorded++; L.counters.scans++;
        L.emit({ type: "scan", t: simTime, picker: actor.id, ...info, scan: false, kind: "unrecorded", pickT: simTime, confirmT: null, delayed: false });
      }
      return oUnrec(actor, cell, delta, simTime, note);
    };
  }

  pickInfo(ps, actor) {
    const stop = actor.orderedStops[actor.stopCursor];
    const c = stop ? this.tg.classify(stop.slot.x, stop.aisleZ) : null;
    return { trip: ps.trip, wave: actor.waveId, stop: actor.stopCursor, aisle: c ? c.aisleId : null };
  }

  onScan(ps, item, confirmT) {
    const delayed = confirmT - item.pickT > 1e-9 || item.channel === this.PAPER;
    this.counters.scans++; if (delayed) this.counters.scansDelayed++;
    this.emit({ type: "scan", t: confirmT, picker: ps.p.id, trip: item.trip, wave: item.wave, stop: item.stop, aisle: item.aisle, scan: true,
      kind: item.channel === this.PAPER ? "paper" : (delayed ? "batched" : "immediate"), pickT: item.pickT, confirmT, delayed, channel: item.channel });
  }

  // ---------------------------------------------------------------------------------- waits
  aisleOcc(aisleId, selfId) {
    const A = aisleId ? this.tg.aisles.get(aisleId) : null;
    return A ? A.pickers.size - (A.pickers.has(selfId) ? 1 : 0) : 0;
  }

  // Look the reason up in WAIT_RULES (top of the file). Returns the wait without dt / t.
  classifyWait(actor, id, via, reason, blockedBy, x, z) {
    const ps = actor === "picker" ? this.ps.get(id) : null;
    const ctx = ps ? ps.cur : null;
    const A = ctx && ctx.target ? this.tg.aisles.get(ctx.target) : null;
    const c = { reason, via, actor, ps, ctx, A, tg: this.tg, x, z, blockedBy };
    const rule = WAIT_RULES.find((r) => r.actor === actor && r.via.includes(via) && r.re.test(reason) && (!r.needs || r.needs(c)));
    if (!rule) {
      if (this.strict) throw new Error(`log_entries: wait reason "${reason}" (via ${via}, ${actor} ${id}) is not one this script knows. TrafficGrid/routeStep/WarehouseSim wording changed? Add a rule to WAIT_RULES at the top of the file.`);
      // data run: an unknown reason at an aisle mouth is still an entry wait (the picker was denied entry); elsewhere it is not
      return { kind: "unknown", via, cause: null, entry: Boolean(ctx && ctx.entryAttempt && ctx.target), target: ctx ? ctx.target : null, unknownKey: normReason(reason) };
    }
    const target = rule.target ? rule.target(c) : (ctx ? ctx.target : null);
    return { kind: rule.kind(c), via, cause: rule.cause ? rule.cause(c) : null, entry: Boolean(rule.entry && rule.entry(c)), target: target || null };
  }

  onWait(id, x, z, dt, blockedBy, reason, via) {
    const actor = this.ps.has(id) ? "picker" : this.flIds.has(id) ? "forklift" : null;
    if (!actor) return; // another agent kind (none today)
    const W = this.classifyWait(actor, id, via, reason, blockedBy, x, z);
    W.dt = dt; W.t = this.sim.simTime; W.reason = reason; W.id = blockedBy || (via === "backoff" ? null : "queue");
    if (W.unknownKey) {
      const u = this.unknown.get(W.unknownKey) || { count: 0, sec: 0, via };
      u.count++; u.sec += dt; this.unknown.set(W.unknownKey, u);
    }
    if (actor === "picker") this.addWait(this.ps.get(id), W); else this.forkliftWait(id, W);
  }

  addWait(ps, W) {
    const L = this.ledger[ps.p.id];
    bump(L.byKind, W.kind, W.dt);
    if (W.via === "motion") { ps.tickM.push(W); bump(L.otherKinds, W.kind, W.dt); return; } // booked in motionWaitTime, not waitTime
    ps.tickW.push(W);
    const entry = W.entry && W.target;
    bump(entry ? L.entryKinds : L.otherKinds, W.kind, W.dt);
    if (W.kind === "forklift_refuge") this.standTick(ps, W);
    if (!entry) return;
    let pend = ps.pend;
    if (pend && pend.aisle !== W.target) { this.closePending(ps, "retargeted"); pend = null; }
    if (!pend) {
      const occ = this.aisleOcc(W.target, ps.p.id);
      pend = ps.pend = { aisle: W.target, trip: ps.trip, wantT: W.t, waitSec: 0, byKind: {}, byVia: {}, blockers: new Map(), emptySec: 0, ticks: 0, occAtWant: occ, occMax: occ, leg: this.legOf(ps.p) };
    }
    const occ = this.aisleOcc(W.target, ps.p.id);
    pend.waitSec += W.dt; pend.ticks++;
    bump(pend.byKind, W.kind, W.dt); bump(pend.byVia, W.via, W.dt);
    if (occ === 0) pend.emptySec += W.dt;
    if (occ > pend.occMax) pend.occMax = occ;
    const key = W.kind + "|" + (W.id ?? "") + "|" + (W.cause ?? "");
    pend.blockers.set(key, (pend.blockers.get(key) || 0) + W.dt);
  }

  // A picker standing in an aisle opening for a forklift (rule D): one `standin` record per episode.
  standTick(ps, W) {
    const s = ps.stand;
    if (s && s.aisle === W.target && s.forklift === W.id) { s.sec += W.dt; s.lastT = W.t; return; }
    this.closeStand(ps);
    ps.stand = { aisle: W.target, forklift: W.id, toEnter: W.entry, t0: W.t, lastT: W.t, sec: W.dt, trip: ps.trip };
  }

  closeStand(ps, censored = false) {
    const s = ps.stand;
    if (!s) return;
    ps.stand = null;
    this.counters.standIns++; if (s.toEnter) this.counters.standInsToEnter++;
    this.emit({ type: "standin", picker: ps.p.id, trip: s.trip, aisle: s.aisle, forklift: s.forklift, toEnter: s.toEnter, start: s.t0, end: s.lastT, sec: s.sec, censored });
  }

  // Forklift waits (route reserved, waiting for an aisle, yielding to a person): one `forkliftWait` record per episode.
  forkliftWait(id, W) {
    const t = this.flTick.get(id);
    if (W.via === "motion") t.m += W.dt; else t.w += W.dt;
    bump(this.flLedger[id].byKind, W.kind, W.dt);
    const e = this.flWait.get(id);
    if (e && e.kind === W.kind && e.blocker === W.id) { e.sec += W.dt; e.lastT = W.t; return; }
    this.closeFlWait(id);
    this.flWait.set(id, { kind: W.kind, blocker: W.id, reason: normReason(W.reason), t0: W.t, lastT: W.t, sec: W.dt, task: this.taskOf(id) });
  }

  closeFlWait(id, censored = false) {
    const e = this.flWait.get(id);
    if (!e) return;
    this.flWait.delete(id);
    this.counters.forkliftWaits++;
    this.emit({ type: "forkliftWait", forklift: id, kind: e.kind, blocker: e.blocker, reason: e.reason, task: e.task, start: e.t0, end: e.lastT, sec: e.sec, censored });
  }

  legOf(p) {
    if (p.phase === "to_staging") return "return-to-staging";
    return p.stopCursor >= p.orderedStops.length ? "unload" : "pick";
  }

  baseEntry(ps, pend, extra) {
    const blockers = pend ? [...pend.blockers.entries()].map(([k, sec]) => { const [kind, id, cause] = k.split("|"); return { kind, id: id || null, cause: cause || null, sec }; }) : [];
    return { type: "entry", picker: ps.p.id, trip: pend ? pend.trip : ps.trip, wave: ps.wave, aisle: pend ? pend.aisle : null,
      wantT: pend ? pend.wantT : null, waited: pend ? pend.waitSec : 0, waitByKind: pend ? { ...pend.byKind } : {}, waitByVia: pend ? { ...pend.byVia } : {},
      blockers, waitAisleEmptySec: pend ? pend.emptySec : 0, occAtWant: pend ? pend.occAtWant : 0, occMax: pend ? pend.occMax : 0, leg: pend ? pend.leg : this.legOf(ps.p), ...extra };
  }

  emitEntry(ps, rec) {
    this.logged[ps.p.id] += rec.waited;
    this.counters.entries++;
    if (rec.gaveUp) this.counters.entriesGaveUp++; else if (rec.censored) this.counters.entriesCensored++; else this.counters.entriesEntered++;
    ps.tripEntryWait += rec.waited;
    this.emit(rec);
  }

  closePending(ps, reason, t = this.sim.simTime) {
    const pend = ps.pend;
    if (!pend) return;
    ps.pend = null;
    this.emitEntry(ps, this.baseEntry(ps, pend, { t, enterT: null, spanSec: t - pend.wantT + this.dt, gaveUp: true, giveUpReason: reason, censored: false }));
  }

  onResequence(p, lockedAisleId) {
    const ps = this.ps.get(p.id);
    if (!ps) return;
    this.counters.resequences++;
    const t = this.sim.simTime;
    if (ps.pend && ps.pend.aisle === lockedAisleId) { this.closePending(ps, "resequenced"); return; }
    if (ps.pend) this.closePending(ps, "retargeted");
    // gave up before any denial: nothing was waited yet (preemptive look-ahead from the corridor)
    const pend = { aisle: lockedAisleId, trip: ps.trip, wantT: t, waitSec: 0, byKind: {}, byVia: {}, blockers: new Map(), emptySec: 0, ticks: 0, occAtWant: this.aisleOcc(lockedAisleId, p.id), occMax: 0, leg: this.legOf(p) };
    this.emitEntry(ps, this.baseEntry(ps, pend, { t, enterT: null, spanSec: 0, gaveUp: true, giveUpReason: "resequenced", preemptive: true, censored: false }));
  }

  onEnter(ps, aisleId, x, nx, intent, hasTrolley, pre) {
    const t = this.sim.simTime, p = ps.p;
    let pend = ps.pend;
    if (pend && pend.aisle !== aisleId) { this.closePending(ps, "retargeted"); pend = null; }
    ps.pend = null;
    const dir = nx >= x ? 1 : -1;
    if (!hasTrolley) this.counters.notTrolleyEntries++;
    const wantT = pend ? pend.wantT : t;
    this.emitEntry(ps, this.baseEntry(ps, pend || { aisle: aisleId, trip: ps.trip, wantT: t, waitSec: 0, byKind: {}, byVia: {}, blockers: new Map(), emptySec: 0, occAtWant: pre.n, occMax: pre.n, leg: this.legOf(p) }, {
      t, enterT: t, wantT, spanSec: t - wantT, side: dir > 0 ? -1 : 1, dir, mode: intent ? (intent.mode === "uturn" ? "return" : "traverse") : null,
      trolley: hasTrolley, stop: p.stopCursor, gaveUp: false, censored: false,
      aisleAtEnter: { n: pre.n, dir: pre.dir, mode: pre.mode, forkliftLock: pre.forklift, forkliftWaiters: pre.waiters, queue: pre.queue }, followed: pre.n > 0, observed: "step",
    }));
    ps.enteredNow.add(aisleId);
    ps.insideT.set(aisleId, t);
    ps.entryCount++;
  }

  // ---------------------------------------------------------------------------------- dispatch
  onWaveStart(p) {
    const ps = this.ps.get(p.id);
    if (!ps) return;
    const sim = this.sim, tg = this.tg;
    ps.trip++; ps.wave = p.waveId; ps.tripEntryWait = 0; ps.entryCount = 0;
    const batch = p.pendingItem && p.pendingItem.stops;
    if (!Array.isArray(batch)) throw new Error("log_entries: picker.pendingItem.stops missing at onPickerWaveStart");
    const drop = tg.packingQueueSpot(p.index % sim.packStationCount);
    const cands = this.enumerate(batch, sim.supportPoints, sim.T, sim.io, { x: drop.x, z: drop.z });
    const c0 = cands[0];
    const tail = c0.waypoints.slice(1);
    const off = p.waypoints.length - tail.length;
    let tailEq = off >= 1;
    if (tailEq) for (let i = 0; i < tail.length; i++) {
      const w = p.waypoints[off + i], c = tail[i];
      if (w.x !== c.x || w.z !== c.z || w.stopIndex !== c.stopIndex) { tailEq = false; break; }
    }
    let stopsEq = p.orderedStops.length === c0.orderedStops.length;
    const diff = [];
    if (stopsEq) for (let i = 0; i < c0.orderedStops.length; i++) if (p.orderedStops[i] !== c0.orderedStops[i]) diff.push(i);
    let deviated = false;
    if (diff.length) {
      deviated = tailEq && diff.length === 2 && diff[1] === diff[0] + 1 && p.orderedStops[diff[0]] === c0.orderedStops[diff[1]] &&
        p.orderedStops[diff[1]] === c0.orderedStops[diff[0]] && p.orderedStops[diff[0]].aisleZ === p.orderedStops[diff[1]].aisleZ;
      stopsEq = false;
    }
    const equal = tailEq && stopsEq;
    if (deviated) this.counters.deviated++;
    if (!equal && !deviated) this.counters.mismatchRoutes++;
    const cl = (x, z) => tg.classify(x, z).aisleId || null;
    this.counters.dispatches++;
    this.emit({
      type: "dispatch", t: sim.simTime, picker: p.id, trip: ps.trip, wave: p.waveId, batchId: p.batchId,
      waypoints: p.waypoints.map((w) => ({ x: w.x, z: w.z, stopIndex: w.stopIndex })), approachLen: off,
      stops: p.orderedStops.map((s) => ({ aisle: cl(s.slot.x, s.aisleZ), x: s.slot.x, z: s.aisleZ, side: s.loc.facing, loc: s.loc.id, order: s.orderId })),
      plannedDist: p.plannedDistance, plannedDur: p.idealDuration - p.setupDuration,
      candidate: { id: c0.id, rank: 0, count: cands.length, totalDistance: c0.totalDistance, issuedEqualsCandidate0: equal, deviated, ids: cands.map((c) => c.id) },
      unloadWaypointIndex: c0.unloadWaypointIndex,
      hidden: { setupSec: p.setupDuration, idealDurRaw: p.idealDuration, walkFactor: p.walkFactor, pickFactor: p.pickFactor },
    });
  }

  onWaveComplete(p, info) {
    const ps = this.ps.get(p.id);
    if (!ps) return;
    this.closePending(ps, "trip-end");
    this.emit({ type: "tripEnd", t: this.sim.simTime, picker: p.id, trip: ps.trip, wave: ps.wave, cancelled: Boolean(info && info.cancelled), actual: p.actualDuration,
      entries: ps.entryCount, entryWaitSec: ps.tripEntryWait });
  }

  // ---------------------------------------------------------------------------------- per tick (after sim.step)
  afterTick() {
    const sim = this.sim, tg = this.tg, t = sim.simTime;
    // Aisle membership of every logged picker, in one pass over the aisles (each picker's set in aisle order,
    // as a per-picker scan of tg.aisles would build it).
    const memberOf = new Map();
    for (const ps of this.ps.values()) memberOf.set(ps.p.id, new Set());
    for (const [aid, A] of tg.aisles) for (const pid of A.pickers) { const s = memberOf.get(pid); if (s) s.add(aid); }
    for (const ps of this.ps.values()) {
      const p = ps.p;
      // membership diff: entries are already logged by the wrapper; exits and anything unexplained are found here
      const cur = memberOf.get(p.id);
      for (const aid of cur) {
        if (ps.members.has(aid)) continue;
        if (!ps.enteredNow.has(aid)) this.unexplainedEntry(ps, aid, t);
        else if (tg.classify(p.x, p.z).aisleId !== aid) this.counters.geometryMismatch++;
      }
      for (const aid of ps.enteredNow) if (!cur.has(aid)) this.counters.enteredNotMember++;
      for (const aid of ps.members) if (!cur.has(aid)) this.emitExit(ps, aid, t, "walk-out");
      ps.members = cur; ps.enteredNow.clear();
      // independent wait comparator: the simulator's own counter, differenced per tick
      const st = tg.agentStats.get(p.id), wt = st ? st.waitTime : 0;
      const dWait = wt - ps.lastWT; ps.lastWT = wt;
      const L = this.ledger[p.id];
      L.simTotal += dWait;
      const seen = sum(ps.tickW.map((w) => w.dt));
      if (Math.abs(dWait - seen) > 1e-9) L.unseen += dWait - seen;
      if (dWait > 0 && st) {
        // independent of the wrappers' own classification: the simulator's last reason string for this picker
        const last = ps.tickW.length ? ps.tickW[ps.tickW.length - 1] : null;
        const entryReason = /^(forklift \S+ in aisle|aisle busy|aisle queue|give way at aisle end|refuge of \S+ in aisle mouth)/.test(st.reason);
        const followReason = /^queued behind/.test(st.reason);
        if (entryReason && !(last && (last.entry || last.kind === "other_pocket"))) L.reasonDisagree = (L.reasonDisagree || 0) + 1;
        if (followReason && !(last && ["cell_reservation", "aisle_follow", "corridor_follow"].includes(last.kind))) L.reasonDisagree = (L.reasonDisagree || 0) + 1;
        if (/^refuge for forklift/.test(st.reason) && !(last && last.kind === "forklift_refuge")) L.reasonDisagree = (L.reasonDisagree || 0) + 1;
      }
      // motion waits (recordMotionWait) are booked apart from waitTime: second comparator
      const mt = st ? (st.motionWaitTime || 0) : 0, dM = mt - ps.lastMT; ps.lastMT = mt;
      const seenM = sum(ps.tickM.map((w) => w.dt));
      L.simMotion += dM; L.seenMotion += seenM;
      if (Math.abs(dM - seenM) > 1e-9) L.unseenMotion += dM - seenM;
      ps.tickM.length = 0;
      if (ps.stand && ps.stand.lastT < t) this.closeStand(ps);
      if (dWait > 0 && ps.tickW.length) {
        const ent = ps.tickW.filter((w) => w.entry && w.target).length;
        if (ent === ps.tickW.length) L.simEntry += dWait;
        else if (ent) L.mixedTicks++;
      }
      ps.tickW.length = 0;
    }
    // forklift waits: the simulator's own counters vs what the wrappers saw
    for (const id of this.flIds) {
      const st = tg.agentStats.get(id), cur = { wt: st ? st.waitTime : 0, mt: st ? (st.motionWaitTime || 0) : 0 };
      const prev = this.flStat.get(id), tick = this.flTick.get(id), L = this.flLedger[id];
      L.simTotal += cur.wt - prev.wt; L.simMotion += cur.mt - prev.mt;
      if (Math.abs(cur.wt - prev.wt - tick.w) > 1e-9) L.unseen += cur.wt - prev.wt - tick.w;
      if (Math.abs(cur.mt - prev.mt - tick.m) > 1e-9) L.unseenMotion += cur.mt - prev.mt - tick.m;
      this.flStat.set(id, cur); tick.w = 0; tick.m = 0;
      const e = this.flWait.get(id);
      if (e && e.lastT < t) this.closeFlWait(id);
    }
    // forklift aisle locks and waiters
    for (const [aid, A] of tg.aisles) {
      let f = this.fk.get(aid);
      if (!f) { f = { lock: null, task: null, waiters: new Set() }; this.fk.set(aid, f); }
      if (A.forklift !== f.lock) {
        if (f.lock) this.emit({ type: "forklift", t, ev: "release", aisle: aid, forklift: f.lock, task: f.task });
        f.lock = A.forklift || null; f.task = f.lock ? this.taskOf(f.lock) : null;
      }
      for (const w of [...f.waiters]) if (!A.forkliftWaiters.has(w)) { f.waiters.delete(w); this.emit({ type: "forklift", t, ev: "waitEnd", aisle: aid, forklift: w, task: this.taskOf(w) }); }
      for (const w of A.forkliftWaiters) if (!f.waiters.has(w)) { f.waiters.add(w); this.emit({ type: "forklift", t, ev: "waitStart", aisle: aid, forklift: w, task: this.taskOf(w) }); }
      if (f.lock && f.lockEmitted !== f.lock) { f.lockEmitted = f.lock; this.emit({ type: "forklift", t, ev: "lock", aisle: aid, forklift: f.lock, task: f.task }); }
      if (!f.lock) f.lockEmitted = null;
    }
  }

  taskOf(flId) { const f = this.sim.forklifts.find((x) => x.id === flId); return f ? f.service : null; }

  unexplainedEntry(ps, aid, t) {
    this.counters.unexplainedEntries++;
    const p = ps.p;
    this.emitEntry(ps, this.baseEntry(ps, null, { t, enterT: t, wantT: t, spanSec: 0, side: null, dir: null, mode: null, trolley: null, stop: p.stopCursor, aisle: aid,
      gaveUp: false, censored: false, observed: "membership-only", followed: null }));
    ps.insideT.set(aid, t); ps.entryCount++;
  }

  emitExit(ps, aid, t, how) {
    const p = ps.p, g = this.aisleGeom.get(aid);
    let side = null;
    if (how === "walk-out") {
      const c = this.tg.classify(p.x, p.z);
      if (c.kind === "aisle" && c.aisleId === aid) how = "released"; // membership dropped while still between the racks (cancel / trip end)
      else if (g) side = p.x < (g.mouthWestX + g.mouthEastX) / 2 ? -1 : 1;
    }
    const entryT = ps.insideT.get(aid);
    ps.insideT.delete(aid);
    this.counters.exits++;
    this.emit({ type: "exit", t, picker: p.id, trip: ps.trip, aisle: aid, side, how, entryT: entryT ?? null, dwell: entryT === undefined ? null : t - entryT, censored: how === "censored" });
  }

  finish() {
    const sim = this.sim, t = sim.simTime;
    const waiting = [], inside = [];
    for (const ps of this.ps.values()) {
      if (ps.pend) {
        const pend = ps.pend; ps.pend = null;
        waiting.push({ picker: ps.p.id, aisle: pend.aisle, wantT: pend.wantT, waited: pend.waitSec });
        this.emitEntry(ps, this.baseEntry(ps, pend, { t, enterT: null, spanSec: t - pend.wantT + this.dt, gaveUp: false, censored: true }));
      }
    }
    for (const ps of this.ps.values()) for (const aid of ps.members) { inside.push({ picker: ps.p.id, aisle: aid }); this.emitExit(ps, aid, t, "censored"); }
    for (const ps of this.ps.values()) this.closeStand(ps, true);
    for (const id of this.flIds) this.closeFlWait(id, true);
    const k = sim.getKpis();
    const queued = sum([...this.ps.values()].map((ps) => ps.scanQ.length));
    this.emit({ type: "end", t, kpis: { picked: k.inventory.picked, completedTrips: k.completedTrips, waitPct: k.traffic.waitPct, waitTime: k.traffic.waitTime,
        blockedEvents: k.traffic.blockedEvents, deadlocksResolved: k.traffic.deadlocksResolved, maxStall: k.traffic.maxStall },
      unitLedger: k.unitLedger || null, closure: k.unitLedger ? k.unitLedger.closure : null,
      censoring: { waitingAtEnd: waiting, insideAtEnd: inside, pendingDelayedConfirms: queued },
      counters: { ...this.counters, routeDeviationsSim: sim.routeDeviations }, waitLedger: this.ledger, forkliftLedger: this.flLedger, loggedEntryWait: this.logged,
      unknownReasons: Object.fromEntries([...this.unknown.entries()].map(([k, v]) => [k, { count: v.count, sec: v.sec, via: v.via }])) });
    return k;
  }
}

// ------------------------------------------------------------------------------------------------ runs
function runInstrumented(cfgIn, opts = {}) {
  const cfg = normCfg(cfgIn);
  const { FIXED_DT } = require("../../src/core/sim");
  let L = null;
  const records = [];
  const emit = (o) => records.push(o);
  const callbacks = { onPickerWaveStart: (p) => L.onWaveStart(p), onPickerWaveComplete: (p, info) => L.onWaveComplete(p, info) };
  const { sim, tape } = buildSim(cfg, callbacks);
  L = new EntryLogger(sim, cfg, emit, opts);
  records.push(L.metaRecord(tape));
  const steps = Math.round((cfg.hours * 3600) / FIXED_DT);
  for (let i = 0; i < steps; i++) { sim.step(FIXED_DT); L.afterTick(); }
  const kpis = L.finish();
  return { cfg, records, kpis, sim, logger: L };
}

function runPlain(cfgIn) {
  const cfg = normCfg(cfgIn);
  const { FIXED_DT } = require("../../src/core/sim");
  const { sim } = buildSim(cfg, null);
  const steps = Math.round((cfg.hours * 3600) / FIXED_DT);
  for (let i = 0; i < steps; i++) sim.step(FIXED_DT);
  return { cfg, kpis: sim.getKpis(), sim };
}

const fingerprint = (run) => JSON.stringify({ kpis: run.kpis, t: run.sim.simTime, ticks: run.sim.tickCount, routeDeviations: run.sim.routeDeviations,
  pickers: run.sim.pickers.map((p) => [p.id, p.x, p.z, p.phase, p.stopCursor, p.elapsed, p.step]) });

function outFile(cfg, outArg) {
  const name = `entries_${cfg.strategy}_${cfg.pickers}P_s${cfg.seed}_${cfg.hours}h${cfg.tape ? `_${cfg.tape}${cfg.tapeDays}d` : ""}.jsonl`;
  if (outArg && /\.jsonl$/i.test(outArg)) return path.resolve(outArg);
  return path.join(path.resolve(outArg || path.join(os.tmpdir(), "wms-research", "entries")), name);
}
function writeRecords(file, records) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, records.map((r) => JSON.stringify(r)).join("\n") + "\n");
}
function readRecords(file) {
  return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

// ------------------------------------------------------------------------------------------------ summary
function summarize(records) {
  const E = records.filter((r) => r.type === "entry");
  const entered = E.filter((r) => !r.gaveUp && !r.censored);
  const all = E.filter((r) => r.waited > 0);
  const waits = entered.map((r) => r.waited);
  const waiting = entered.filter((r) => r.waited > 0);
  const kindSec = {}, kindSecEmpty = {};
  for (const r of E) for (const [k, v] of Object.entries(r.waitByKind)) bump(kindSec, k, v);
  const totalSec = sum(Object.values(kindSec));
  const empty0 = all.filter((r) => r.occAtWant === 0);
  const emptyAll = all.filter((r) => r.occMax === 0);
  for (const r of all) if (r.waitAisleEmptySec > 0) for (const [k, v] of Object.entries(r.waitByKind)) if (r.occMax === 0) bump(kindSecEmpty, k, v);
  const emptySec = sum(all.map((r) => r.waitAisleEmptySec));
  const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + "%" : "n/a");
  const f2 = (v) => (v === null ? "n/a" : v.toFixed(2));
  const split = (o, tot) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v.toFixed(0)} s (${pct(v, tot)})`).join(", ") || "none";
  const lines = [];
  lines.push(`entries (entered): ${entered.length}   gave up (resequenced etc.): ${E.filter((r) => r.gaveUp).length}   censored (still waiting at end): ${E.filter((r) => r.censored).length}`);
  lines.push(`share of entered with waited > 0: ${pct(waiting.length, entered.length)}   mean waited (all entered): ${f2(waits.length ? sum(waits) / waits.length : null)} s   mean given waited > 0: ${f2(waiting.length ? sum(waiting.map((r) => r.waited)) / waiting.length : null)} s`);
  lines.push(`95th percentile waited (all entered): ${f2(q(waits, 0.95))} s   max: ${f2(waits.length ? Math.max(...waits) : null)} s   (waited = seconds the simulator counted as waiting; span incl. walk-back: mean ${f2(entered.length ? sum(entered.map((r) => r.spanSec)) / entered.length : null)} s)`);
  lines.push(`waited seconds by blocker kind (all entry records, ${totalSec.toFixed(0)} s): ${split(kindSec, totalSec)}`);
  lines.push(`entries with waited > 0 (entered, gave up, censored): ${all.length}`);
  lines.push(`  aisle empty of other pickers when the wait began: ${empty0.length} (${pct(empty0.length, all.length)})`);
  lines.push(`  aisle empty of other pickers for the WHOLE wait:  ${emptyAll.length} (${pct(emptyAll.length, all.length)})`);
  lines.push(`  waited seconds spent while the aisle was empty:   ${emptySec.toFixed(0)} s (${pct(emptySec, totalSec)} of all waited seconds)`);
  lines.push(`  kinds of waits that happened with an empty aisle throughout: ${split(kindSecEmpty, sum(Object.values(kindSecEmpty)))}`);
  const occupied = entered.filter((r) => r.aisleAtEnter && r.aisleAtEnter.n > 0);
  const noWait = occupied.filter((r) => r.waited === 0).length;
  lines.push(`entered an aisle that already held another picker: ${occupied.length} (${pct(occupied.length, entered.length)} of entries); ${noWait} of them (${pct(noWait, occupied.length)}) did not wait at all (same-direction follow), which an occupancy label would have called blocked`);
  const causeSec = {};
  for (const r of E) for (const b of r.blockers) if (b.cause) bump(causeSec, b.kind + ":" + b.cause, b.sec);
  lines.push(`waited seconds by cause where the simulator state names one: ${split(causeSec, sum(Object.values(causeSec)))}`);
  const SI = records.filter((r) => r.type === "standin"), FW = records.filter((r) => r.type === "forkliftWait");
  const fwSec = {};
  for (const r of FW) bump(fwSec, r.kind, r.sec);
  lines.push(`forklift-caused stand-ins (picker steps into an aisle opening; NOT entry waits unless it is the aisle the picker was heading to): ${SI.length} episodes, ${sum(SI.map((r) => r.sec)).toFixed(0)} s, ${SI.filter((r) => r.toEnter).length} of them for the aisle it was heading to`);
  lines.push(`forklift waits (${FW.length} episodes): ${split(fwSec, sum(Object.values(fwSec)))}`);
  const end = records.find((r) => r.type === "end");
  const motion = end ? sum(Object.values(end.waitLedger).map((l) => l.simMotion || 0)) : 0;
  lines.push(`picker motion yields (yield to X, booked outside waitTime): ${motion.toFixed(0)} s`);
  const unk = end && end.unknownReasons ? Object.entries(end.unknownReasons) : [];
  lines.push(unk.length ? `UNKNOWN wait reasons (kind "unknown"): ${unk.map(([k, v]) => `"${k}" x${v.count} (${v.sec.toFixed(0)} s, via ${v.via})`).join("; ")}` : "unknown wait reasons: none");
  return { text: lines.join("\n"), entered: entered.length, waiting: waiting.length, unknown: Object.fromEntries(unk) };
}

// ------------------------------------------------------------------------------------------------ selftest
function geometryOk(rec) { // tail polyline length and stopIndex continuity recomputed from the logged waypoints
  const tail = rec.waypoints.slice(rec.approachLen);
  let d = 0, next = 0, prev = rec.waypoints[rec.approachLen - 1]; // the approach ends at io, where candidate 0 starts
  for (const w of tail) { d += Math.hypot(w.x - prev.x, w.z - prev.z); prev = w; if (w.stopIndex >= 0) { if (w.stopIndex !== next) return false; next++; } }
  return Math.abs(d - rec.candidate.totalDistance) < 1e-6 && next === rec.stops.length;
}

function check2(records, run) { // accounting
  const end = records.find((r) => r.type === "end");
  const E = records.filter((r) => r.type === "entry");
  const rows = [];
  let worst = 0, totalLogged = 0, totalSimEntry = 0, totalSim = 0, spanGap = 0;
  const byKind = {};
  for (const id of Object.keys(end.waitLedger)) {
    const logged = sum(E.filter((r) => r.picker === id).map((r) => r.waited));
    const L = end.waitLedger[id];
    const diff = logged - L.simEntry;
    worst = Math.max(worst, Math.abs(diff));
    totalLogged += logged; totalSimEntry += L.simEntry; totalSim += L.simTotal;
    for (const [k, v] of Object.entries(L.otherKinds)) bump(byKind, k, v);
    rows.push(`${id}: logged ${logged.toFixed(2)} s, simulator entry-reason wait ${L.simEntry.toFixed(2)} s, diff ${diff.toExponential(1)}, all waits ${L.simTotal.toFixed(1)} s, unseen ${L.unseen.toExponential(1)}, mixed ticks ${L.mixedTicks}`);
  }
  for (const e of E) if (!e.gaveUp && !e.censored) spanGap += e.spanSec - e.waited;
  const unseen = sum(Object.values(end.waitLedger).map((l) => Math.abs(l.unseen)));
  const mixed = sum(Object.values(end.waitLedger).map((l) => l.mixedTicks));
  const kpiWait = end.kpis.waitTime;
  const disagree = sum(Object.values(end.waitLedger).map((l) => l.reasonDisagree || 0));
  const unseenM = sum(Object.values(end.waitLedger).map((l) => Math.abs(l.unseenMotion)));
  const flUnseen = sum(Object.values(end.forkliftLedger).map((l) => Math.abs(l.unseen) + Math.abs(l.unseenMotion)));
  const unknown = Object.keys(end.unknownReasons || {}).length;
  const ok = worst <= 1e-6 && unseen <= 1e-6 && unseenM <= 1e-6 && flUnseen <= 1e-6 && mixed === 0 && disagree === 0 && unknown === 0;
  const nonEntry = Object.entries(byKind).map(([k, v]) => `${k} ${v.toFixed(0)} s`).join(", ") || "none";
  return { ok, rows, worst, detail: `max |logged - simulator| per picker ${worst.toExponential(2)} s (tolerance 1e-6); all simulator waits seen by the wrappers (pickers: waitTime unseen ${unseen.toExponential(1)} s, motionWaitTime unseen ${unseenM.toExponential(1)} s; forklifts unseen ${flUnseen.toExponential(1)} s); unknown reasons: ${unknown}; ticks mixing entry and other reasons: ${mixed}; ticks where the simulator's own reason string (agentStats.reason) contradicts the assigned kind: ${disagree}\n` +
    `    totals: logged ${totalLogged.toFixed(1)} s = simulator entry-reason ${totalSimEntry.toFixed(1)} s of ${totalSim.toFixed(1)} s all picker wait (KPI waitTime ${kpiWait}); non-entry wait: ${nonEntry}\n` +
    `    walk-back gap: sum(spanSec - waited) over entered entries = ${spanGap.toFixed(1)} s (time between the first denial and entry that the simulator does not count as wait: leaving the pocket, turning in)\n    ` + rows.join("\n    ") };
}

function check3(records, run) { // pairing, alternation, no pass-by entries
  const errs = [];
  const E = records.filter((r) => r.type === "entry"), X = records.filter((r) => r.type === "exit");
  for (const e of E) if (e.enterT === null && !(e.gaveUp || e.censored)) errs.push(`entry without enterT neither gaveUp nor censored: ${e.picker} ${e.aisle}`);
  const seq = new Map(); // picker|aisle -> expecting "entry" | "exit"
  for (const r of records) {
    if (r.type === "entry" && r.enterT !== null) {
      const k = r.picker + "|" + r.aisle;
      if ((seq.get(k) || "entry") !== "entry") errs.push(`second entry before exit: ${k} at ${r.t}`);
      seq.set(k, "exit");
    } else if (r.type === "exit") {
      const k = r.picker + "|" + r.aisle;
      if (seq.get(k) !== "exit") errs.push(`exit without entry: ${k} at ${r.t}`);
      seq.set(k, "entry");
    }
  }
  for (const [k, v] of seq) if (v === "exit") errs.push(`entry never closed by an exit or censored exit: ${k}`);
  const entered = E.filter((e) => e.enterT !== null).length;
  if (entered !== X.length) errs.push(`entered entries ${entered} != exits ${X.length}`);
  const c = run.logger.counters;
  if (c.unexplainedEntries) errs.push(`${c.unexplainedEntries} membership additions with no tryStepPicker entry (e.g. entry through holdForPick)`);
  if (c.enteredNotMember) errs.push(`${c.enteredNotMember} logged entries whose picker was not a member afterwards`);
  if (c.geometryMismatch) errs.push(`${c.geometryMismatch} entries where the picker's position is not inside the entered aisle`);
  // pass-by: per completed trip, the aisles entered must equal the aisle visits of the issued route (a corridor pass has no visit)
  const { aisleVisitsOf } = require("../../src/core/sim/planning/propagate");
  const tg = run.sim.traffic, cl = (x, z) => tg.classify(x, z).aisleId || null;
  const ends = new Map(records.filter((r) => r.type === "tripEnd").map((r) => [r.picker + "|" + r.trip, r]));
  let tripsChecked = 0, tripsDiffer = 0;
  const examples = [];
  for (const d of records.filter((r) => r.type === "dispatch")) {
    const te = ends.get(d.picker + "|" + d.trip);
    if (!te || te.cancelled) continue;
    const want = aisleVisitsOf(d.waypoints, cl).map((v) => v.aisleId).sort();
    // the on-foot walk back to staging (leg "return-to-staging", no trolley) is not part of the issued route
    const got = E.filter((e) => e.picker === d.picker && e.trip === d.trip && e.enterT !== null && e.leg !== "return-to-staging").map((e) => e.aisle).sort();
    tripsChecked++;
    if (JSON.stringify(want) !== JSON.stringify(got)) { tripsDiffer++; if (examples.length < 3) examples.push(`${d.picker} trip ${d.trip}: route visits [${want}] vs entered [${got}]`); }
  }
  if (tripsDiffer) errs.push(`${tripsDiffer}/${tripsChecked} completed trips entered a different aisle multiset than the issued route visits, e.g. ${examples.join("; ")}`);
  const walkBack = E.filter((e) => e.enterT !== null && e.leg === "return-to-staging");
  if (walkBack.some((e) => e.trolley !== false)) errs.push("a return-to-staging entry carries a trolley");
  const unloadLeg = E.filter((e) => e.enterT !== null && e.leg === "unload").length;
  return { ok: errs.length === 0, detail: `${E.length} entry records (${entered} entered, of which ${unloadLeg} on the unload leg and ${walkBack.length} on-foot walk-backs to staging), ${X.length} exits (${X.filter((x) => x.censored).length} censored at end); ` +
    `${tripsChecked} completed trips: aisles entered == aisle visits of the issued route; ${errs.length ? "ERRORS: " + errs.slice(0, 5).join(" | ") : "alternating, every entry closed, no pass-by entries"}` };
}

function check4(records, run) { // issued route == enumerateRouteCandidates(...)[0]
  const D = records.filter((r) => r.type === "dispatch");
  const bad = D.filter((d) => !(d.candidate.issuedEqualsCandidate0 || d.candidate.deviated) || !geometryOk(d));
  const dev = D.filter((d) => d.candidate.deviated).length;
  const end = records.find((r) => r.type === "end");
  const reseq = end.counters.resequences;
  const crossOk = dev + reseq === end.counters.routeDeviationsSim;
  const ok = bad.length === 0 && crossOk;
  return { ok, detail: `${D.length} dispatches: ${D.length - dev - bad.length} equal candidate 0 exactly (waypoints and ordered stops), ${dev} differ only by the simulator's random same-aisle stop swap (waypoints still candidate 0), ${bad.length} other mismatches; ` +
    `cross-check: swaps ${dev} + resequences ${reseq} = sim.routeDeviations ${end.counters.routeDeviationsSim} ${crossOk ? "OK" : "MISMATCH"}` };
}

function mutate(records) { // negative controls: each tampered log must be caught by the check it targets
  const copy = JSON.parse(JSON.stringify(records));
  return copy;
}

function selftest() {
  const cfg = normCfg({ strategy: "RANDOM", pickers: 6, seed: 9173, hours: Number(arg("hours", 4)) });
  const out = [];
  let allOk = true;
  const report = (name, ok, detail) => { allOk = allOk && ok; out.push(`${ok ? "PASS" : "FAIL"}  ${name}\n    ${detail}`); };
  console.log(`selftest: RANDOM, ${cfg.pickers} pickers, seed ${cfg.seed}, ${cfg.hours} h (instrumented, then un-instrumented)`);
  let t0 = Date.now();
  const inst = runInstrumented(cfg, { strict: true });
  console.log(`  instrumented run ${((Date.now() - t0) / 1000).toFixed(1)} s, ${inst.records.length} records`);
  t0 = Date.now();
  const plain = runPlain(cfg);
  console.log(`  plain run ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const fa = fingerprint({ kpis: inst.kpis, sim: inst.sim }), fb = fingerprint(plain);
  report("1 passive (RANDOM 6P, seed 9173)", fa === fb, `KPIs + final picker state ${fa === fb ? "IDENTICAL" : "DIFFER"} (${fa.length} bytes) between instrumented and plain run`);
  // second configuration: tape path, other strategy and more pickers
  const cfg2 = normCfg({ strategy: "CLASS-BASED", pickers: 8, seed: 301, hours: Math.min(cfg.hours, 2), tape: "test", tapeDays: 12 });
  const i2 = runInstrumented(cfg2, { strict: true }), p2 = runPlain(cfg2);
  const f2a = fingerprint({ kpis: i2.kpis, sim: i2.sim }), f2b = fingerprint(p2);
  report("1b passive (CLASS-BASED 8P, test tape, seed 301)", f2a === f2b, `${f2a === f2b ? "IDENTICAL" : "DIFFER"}; second log has ${i2.records.length} records`);
  const c2 = check2(inst.records, inst), c3 = check3(inst.records, inst), c4 = check4(inst.records, inst);
  report("2 accounting: logged entry waits == simulator's wait for entry reasons", c2.ok, c2.detail);
  report("3 entry/exit pairing, alternation, no pass-by entries", c3.ok, c3.detail);
  report("4 issued route == enumerateRouteCandidates(...)[0]", c4.ok, c4.detail);
  for (const [name, r] of [["2b (second config)", check2(i2.records, i2)], ["3b (second config)", check3(i2.records, i2)], ["4b (second config)", check4(i2.records, i2)]]) report(name, r.ok, r.detail.split("\n")[0]);
  // negative controls
  {
    const m = mutate(inst.records);
    const idx = m.map((r, i) => [r, i]).filter(([r]) => r.type === "entry" && !r.gaveUp && !r.censored).sort((a, b) => b[0].waited - a[0].waited)[0][1];
    m.splice(idx, 1);
    const r2 = check2(m, inst);
    const m3 = mutate(inst.records); m3.splice(m3.findIndex((r) => r.type === "exit"), 1);
    const r3 = check3(m3, inst);
    const m4 = mutate(inst.records); const d = m4.find((r) => r.type === "dispatch"); d.waypoints[d.approachLen + 1].x += 0.5;
    const r4 = check4(m4, inst);
    let throwsReason = false, throwsMissing = false;
    try { inst.logger.classifyWait("picker", "P1", "sim", "mystery wait", null, 0, 0); } catch (e) { throwsReason = /not one this script knows/.test(e.message); }
    try { const fake = Object.create(inst.sim); fake.resequenceNextAisle = undefined; new EntryLogger(fake, cfg, () => {}); } catch (e) { throwsMissing = /required simulator member missing/.test(e.message); }
    report("fail loudly", throwsReason && throwsMissing, `unknown wait reason string -> ${throwsReason ? "throws" : "SILENT"}; missing simulator method -> ${throwsMissing ? "throws" : "SILENT"}`);
    // data-run behaviour: with the refuge and give-way rules removed from the table, a NON-strict run must keep going, count
    // the strings as kind "unknown", leave the simulator untouched and still account for every second.
    {
      const saved = WAIT_RULES.slice();
      for (let i = WAIT_RULES.length - 1; i >= 0; i--) if (/refuge for|give way/.test(WAIT_RULES[i].re.source)) WAIT_RULES.splice(i, 1);
      let u, pu = null;
      try { u = runInstrumented(cfg); } finally { WAIT_RULES.splice(0, WAIT_RULES.length, ...saved); }
      const ue = u.records[u.records.length - 1], uc2 = check2(u.records, u);
      const keys = Object.keys(ue.unknownReasons);
      const sameKpis = fingerprint({ kpis: u.kpis, sim: u.sim }) === fa;
      const unkSec = sum(keys.map((k) => ue.unknownReasons[k].sec));
      const accounted = uc2.worst <= 1e-6 && /unseen 0\.0e\+0 s/.test(uc2.detail);
      report("unknown reasons in a data run (rules removed)", keys.length >= 2 && sameKpis && accounted && !uc2.ok,
        `run completed; ${keys.length} unknown strings counted as kind "unknown" (${unkSec.toFixed(0)} s): ${keys.map((k) => `"${k}" x${ue.unknownReasons[k].count}`).join(", ")}; KPIs ${sameKpis ? "identical" : "DIFFER"}; entry accounting exact ${accounted ? "yes" : "NO"}; check 2 itself ${uc2.ok ? "passed (should fail on unknown)" : "fails on the unknown strings as intended"}`);
    }
    report("negative controls (each tampered log must FAIL its check)", !r2.ok && !r3.ok && !r4.ok, `drop largest-wait entry -> check 2 ${r2.ok ? "missed" : "caught"}; drop one exit -> check 3 ${r3.ok ? "missed" : "caught"}; move a waypoint -> check 4 ${r4.ok ? "missed" : "caught"}`);
  }
  console.log(out.join("\n"));
  const s = summarize(inst.records);
  console.log(`\nsummary, RANDOM ${cfg.pickers} pickers, seed ${cfg.seed}, ${cfg.hours} h:\n${s.text}`);
  const f = outFile(cfg, arg("out"));
  writeRecords(f, inst.records);
  console.log(`\nlog written to ${f}`);
  console.log(allOk ? "\nlog_entries selftest: PASS" : "\nlog_entries selftest: FAIL");
  process.exit(allOk ? 0 : 1);
}

// ------------------------------------------------------------------------------------------------ matrix
async function runMatrix() {
  const outDir = path.resolve(arg("out", path.join(os.tmpdir(), "wms-research", "entries")));
  const strategies = list(arg("strategies", "RANDOM"));
  const pickerCounts = list(arg("pickers", "3,4,6,8")).map(Number);
  const seeds = seedList(arg("seeds", "1-20"));
  const base = { hours: Number(arg("hours", 4)), realism: String(arg("realism", "on")) !== "off", forklifts: Number(arg("forklifts", 2)), packers: Number(arg("packers", 4)),
    tape: arg("tape", null), tapeDays: Number(arg("tape-days", 12)) };
  const jobs = Math.max(1, Number(arg("jobs", Math.max(1, os.cpus().length - 4))));
  const queue = [];
  for (const strategy of strategies) for (const pickers of pickerCounts) for (const seed of seeds) queue.push({ ...base, strategy, pickers, seed });
  const total = queue.length;
  let done = 0, failed = 0;
  const unknownAll = new Map();
  const t0 = Date.now();
  await new Promise((resolve) => {
    const next = () => {
      const job = queue.shift();
      if (!job) { if (done + failed === total) resolve(); return; }
      const child = fork(__filename, ["--child", JSON.stringify(job), "--out", outDir], { stdio: ["ignore", "ignore", "inherit", "ipc"] });
      child.on("message", (m) => { for (const [k, v] of Object.entries(m.unknown || {})) { const u = unknownAll.get(k) || { count: 0, sec: 0, runs: 0 }; u.count += v.count; u.sec += v.sec; u.runs++; unknownAll.set(k, u); } });
      child.on("exit", (code) => {
        if (code === 0) done++; else { failed++; console.error("FAILED", JSON.stringify(job)); }
        if ((done + failed) % 20 === 0 || done + failed === total) console.log(`${done + failed}/${total} runs (${failed} failed) in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
        next();
      });
    };
    for (let i = 0; i < Math.min(jobs, total); i++) next();
  });
  console.log(`wrote ${done} files to ${outDir}`);
  console.log(unknownAll.size ? `UNKNOWN wait reasons (kind "unknown") over all runs: ${[...unknownAll].map(([k, v]) => `"${k}" x${v.count} (${v.sec.toFixed(0)} s, ${v.runs} runs)`).join("; ")}` : "unknown wait reasons: none");
  process.exit(failed ? 1 : 0);
}

module.exports = { EntryLogger, buildSim, normCfg, summarize, codeVersion, WAIT_RULES, DEPENDS };

// ------------------------------------------------------------------------------------------------ main
if (require.main !== module) {
  // used as a module (scripts/research/run_arm.js): no CLI
} else if (flag("deps")) {
  console.log(DEPENDS.join("\n"));
} else if (flag("selftest")) {
  selftest();
} else if (flag("summarize")) {
  console.log(summarize(readRecords(arg("summarize"))).text);
} else if (flag("child")) {
  const cfg = normCfg(JSON.parse(arg("child")));
  const run = runInstrumented(cfg);
  writeRecords(outFile(cfg, arg("out")), run.records);
  if (process.send) process.send({ unknown: run.records[run.records.length - 1].unknownReasons });
} else if (flag("matrix")) {
  runMatrix();
} else {
  const cfg = normCfg({ strategy: arg("strategy"), pickers: arg("pickers"), seed: arg("seed"), hours: arg("hours"), realism: String(arg("realism", "on")) !== "off",
    forklifts: arg("forklifts"), packers: arg("packers"), tape: arg("tape", null), tapeDays: arg("tape-days") });
  const run = runInstrumented(cfg);
  const file = outFile(cfg, arg("out"));
  writeRecords(file, run.records);
  console.log(`${file}: ${run.records.length} records, ${run.kpis.inventory.picked} picked`);
  console.log(summarize(run.records).text);
}
