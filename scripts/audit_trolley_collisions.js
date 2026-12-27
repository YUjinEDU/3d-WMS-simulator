#!/usr/bin/env node
"use strict";
// Trolley / body / forklift collision and same-direction-queueing audit.
// DIAGNOSTIC ONLY: reads WarehouseSim state after every 0.25 s tick and never writes to it.
// (The only instance-level hooks are pass-through wrappers on traffic.walk / traffic.tryStepPicker that record
// their return values; --verify-passive proves the KPIs are bit-identical with and without them.)
//
// Sections
//   A  overlap counts + worst penetration by location kind / phase / pose source, plus a port of the renderer's
//      interpolation (Picking.syncFromSim) evaluated at sub-tick alpha  (renderer = emulated, not run in a browser)
//   B  every >=150 deg heading reversal: swept trolley area vs racks, clearance, duration, pivot/slide/teleport
//   C  same-direction waiting (<0.15 m/s within 3 m behind a picker heading the same way) + passable-width analysis
//   D  trace around the first single-file moment, and around the "screenshot" state (wave 33168, P1 stop 7/8)
//
// Usage
//   node scripts/audit_trolley_collisions.js [--strategy RANDOM] [--pickers 3] [--seed 9173] [--hours 4]
//        [--packers 4] [--forklifts 2] [--realism on|off] [--trace] [--trace-file out.txt] [--trace-stride 4] [--json] [--out file.json]
//        [--arm F0|M1-L1|M2-L1|M3-L1]   (dispatch with a study-1 arm instead of the shipped policy)
//   node scripts/audit_trolley_collisions.js --matrix [--jobs 4] [--trace-stride 4] [--json]   (2 seeds x 2 strategies x 3/6/8 pickers)
//   (--trace-stride thins the non-screenshot trace windows; the screenshot window is always tick-by-tick)
//   node scripts/audit_trolley_collisions.js --gate [--hours 4] [--jobs 4]   (reduced matrix; exits 1 if any trolley-rack or body-rack overlap, sim pose or rendered)
//   node scripts/audit_trolley_collisions.js --selftest | --verify-passive

const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");
const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../src/core/sim");
const RC = require("../src/core/sim/movement/rackClearance");
const RP = require("../src/core/footwear/renderPose");
const { CORRIDOR_HALF_W } = require("../src/core/footwear/TrafficGrid");

// ------------------------------------------------------------------------------------------------ args
// Rack-safe X bounds for a corridor centreline cx (keeps body + N/S trolley clear of rack ends).
function corridorSafeXBounds(grid, cx, racks) {
  const halfW = grid.corridorUsableHalfW || 0.87;
  let minX = cx - halfW;
  let maxX = cx + halfW;
  const pad = RC.TROLLEY_HALF_W + 0.05; // 0.38 m: clears both 0.28 m body and 0.33 m trolley half-width
  for (let i = 0; i < racks.length; i++) {
    const r = racks[i];
    if (r.x1 <= cx && r.x1 > cx - 2.5) minX = Math.max(minX, r.x1 + pad);
    if (r.x0 >= cx && r.x0 < cx + 2.5) maxX = Math.min(maxX, r.x0 - pad);
  }
  if (minX > maxX) {
    const mid = (minX + maxX) / 2;
    return { minX: mid, maxX: mid };
  }
  return { minX, maxX };
}

function arg(name, fallback) {
  const i = process.argv.indexOf("--" + name);
  return i >= 0 && process.argv[i + 1] !== undefined && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : fallback;
}
const flag = (n) => process.argv.includes("--" + n);

// ------------------------------------------------------------------------------------------------ constants
const BODY_R = RC.BODY_RADIUS; // 0.28
const T_OFF = RC.TROLLEY_OFFSET; // 1.02
const T_HL = RC.TROLLEY_HALF_L; // 0.60
// The most a trolley turns in a tick (movement/cart.js TURN, 1.25 rad/s). Written out here, not read from the engine, so
// that a change of the coupling fails the gate.
const T_TURN = 1.25 * FIXED_DT;
const T_HW = RC.TROLLEY_HALF_W; // 0.33
// ORDER_PICKER (src/core/footwear/assets/vehicles.js:89-91): width 1.0, power-unit rear +1.30, fork tips -1.75 along local -Z.
// Replay.syncForklifts: rotation.y = fl.heading - PI/2, so world forward = (cos(-fl.heading), sin(-fl.heading)).
const FL_HL = 1.525, FL_HW = 0.5, FL_CENTRE = 0.225;
const EPS = 1e-6;
const MOVING_PHASES = new Set(["travel", "queue_unload", "to_staging"]); // Picking.syncFromSim `moving` gate
const YAW_TICK_LIMIT = 2.4 * FIXED_DT; // movement/index.js: max turn rate 2.4 rad/s (narrowTurn from rest)
const WAIT_SPEED = 0.15; // m/s
const WAIT_REACH = 3.0; // m behind leader
const PASS_PERSON = 0.56 + 2 * 0.05; // body disc + 5 cm each side
const PASS_TROLLEY = 0.66 + 2 * 0.05; // trolley width + 5 cm each side
const ALPHAS = [0.25, 0.5, 0.75];
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const deg = (r) => (r * 180) / Math.PI;

// ------------------------------------------------------------------------------------------------ geometry (independent of src helpers)
function obb(x, z, h, hl, hw) { return { x, z, h, hl, hw, c: Math.cos(h), s: Math.sin(h) }; }
function aabbObb(b) { return obb((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, 0, (b.x1 - b.x0) / 2, (b.z1 - b.z0) / 2); }
function corners(o) {
  const out = [];
  for (const [a, b] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
    const lx = a * o.hl, lz = b * o.hw;
    out.push([o.x + lx * o.c - lz * o.s, o.z + lx * o.s + lz * o.c]);
  }
  return out;
}
// Separating-axis penetration depth between two oriented rectangles (0 when separated).
function satPen(A, B) {
  const dx = B.x - A.x, dz = B.z - A.z;
  const axes = [[A.c, A.s], [-A.s, A.c], [B.c, B.s], [-B.s, B.c]];
  let min = Infinity;
  for (let i = 0; i < 4; i++) {
    const ax = axes[i][0], az = axes[i][1];
    const rA = A.hl * Math.abs(A.c * ax + A.s * az) + A.hw * Math.abs(-A.s * ax + A.c * az);
    const rB = B.hl * Math.abs(B.c * ax + B.s * az) + B.hw * Math.abs(-B.s * ax + B.c * az);
    const pen = rA + rB - Math.abs(dx * ax + dz * az);
    if (pen <= 0) return 0;
    if (pen < min) min = pen;
  }
  return min;
}
function circleObbPen(cx, cz, r, o) {
  const dx = cx - o.x, dz = cz - o.z;
  const lx = dx * o.c + dz * o.s, lz = -dx * o.s + dz * o.c;
  const qx = clamp(lx, -o.hl, o.hl), qz = clamp(lz, -o.hw, o.hw);
  const d = Math.hypot(lx - qx, lz - qz);
  if (d > 0) return Math.max(0, r - d);
  return r + Math.min(o.hl - Math.abs(lx), o.hw - Math.abs(lz));
}
function pointSeg(px, pz, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az;
  const t = clamp(((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz || 1), 0, 1);
  return Math.hypot(px - (ax + t * vx), pz - (az + t * vz));
}
// Signed clearance: negative = penetration depth, positive = separation distance.
function obbGap(A, B) {
  const pen = satPen(A, B);
  if (pen > 0) return -pen;
  const ca = corners(A), cb = corners(B);
  let best = Infinity;
  for (const [P, Q] of [[ca, cb], [cb, ca]]) {
    for (const p of P) for (let i = 0; i < 4; i++) {
      const q0 = Q[i], q1 = Q[(i + 1) % 4];
      best = Math.min(best, pointSeg(p[0], p[1], q0[0], q0[1], q1[0], q1[1]));
    }
  }
  return best;
}
function pointInObb(px, pz, o) {
  const dx = px - o.x, dz = pz - o.z;
  return Math.abs(dx * o.c + dz * o.s) <= o.hl && Math.abs(-dx * o.s + dz * o.c) <= o.hw;
}
const nearBox = (cx, cz, R, b) => !(cx + R < b.x0 || cx - R > b.x1 || cz + R < b.z0 || cz - R > b.z1);

function rackSet(name, rects) {
  return { name, rects: rects.map((r) => ({ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1, obb: aabbObb(r) })) };
}
function maxTrolleyRackPen(set, o) {
  let max = 0;
  const R = Math.hypot(o.hl, o.hw);
  for (const r of set.rects) {
    if (!nearBox(o.x, o.z, R, r)) continue;
    const p = satPen(o, r.obb);
    if (p > max) max = p;
  }
  return max;
}
function maxBodyRackPen(set, x, z) {
  let max = 0;
  for (const r of set.rects) {
    if (!nearBox(x, z, BODY_R, r)) continue;
    const p = circleObbPen(x, z, BODY_R, r.obb);
    if (p > max) max = p;
  }
  return max;
}
function minTrolleyRackGap(set, o) {
  let min = Infinity;
  const R = Math.hypot(o.hl, o.hw) + 2.5;
  for (const r of set.rects) {
    if (!nearBox(o.x, o.z, R, r)) continue;
    const g = obbGap(o, r.obb);
    if (g < min) min = g;
  }
  return min;
}

// ------------------------------------------------------------------------------------------------ tiny stats helpers
const q = (arr, p) => {
  if (!arr.length) return null;
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
const sum = (a) => a.reduce((x, y) => x + y, 0);
const r3 = (v) => (v === null || v === undefined || !Number.isFinite(v) ? v : Math.round(v * 1000) / 1000);

class OverlapStats {
  constructor() { this.cls = new Map(); this.cur = new Set(); this.prev = new Set(); }
  get(cls) {
    let c = this.cls.get(cls);
    if (!c) { c = { ticks: 0, episodes: 0, worst: 0, byKind: {}, byPhase: {}, bySrc: {}, extra: {} }; this.cls.set(cls, c); }
    return c;
  }
  bump(map, key, depth) {
    const e = map[key] || (map[key] = { ticks: 0, worst: 0 });
    e.ticks++;
    if (depth > e.worst) e.worst = depth;
  }
  add(cls, pair, kind, phase, src, depth, extraKey) {
    const c = this.get(cls);
    const key = cls + "|" + pair;
    if (!this.prev.has(key) && !this.cur.has(key)) c.episodes++;
    this.cur.add(key);
    c.ticks++;
    if (depth > c.worst) c.worst = depth;
    this.bump(c.byKind, kind, depth);
    this.bump(c.byPhase, phase, depth);
    this.bump(c.bySrc, src, depth);
    if (extraKey) this.bump(c.extra, extraKey, depth);
  }
  endTick() { this.prev = this.cur; this.cur = new Set(); }
}

// ------------------------------------------------------------------------------------------------ preflight
function need(cond, what) {
  if (!cond) throw new Error(`audit: required sim field missing: ${what}. This script reads main-branch fields only.`);
}
function checkSim(sim) {
  need(Array.isArray(sim.pickers) && sim.pickers.length >= 1, "sim.pickers[]");
  need(Number.isFinite(sim.pickerCount), "sim.pickerCount");
  need(Array.isArray(sim.locs), "sim.locs");
  const p = sim.pickers[0];
  for (const k of ["id", "x", "z", "heading", "prevX", "prevZ", "prevHeading", "phase", "active", "isBlocked", "blockedReason",
    "waveId", "stopCursor", "orderedStops", "waypoints", "step", "returnWaypoints", "returnStep"]) need(k in p, `sim.pickers[i].${k}`);
  need(Array.isArray(sim.forklifts), "sim.forklifts[]");
  for (const k of ["id", "x", "z", "heading", "active"]) need(k in sim.forklifts[0], `sim.forklifts[i].${k}`);
  const tg = sim.traffic;
  need(tg && tg.motion && tg.motion.states instanceof Map, "sim.traffic.motion.states (Map)");
  for (const f of ["classify", "walk", "tryStepPicker", "verifyInvariants"]) need(typeof tg[f] === "function", `sim.traffic.${f}()`);
  for (const k of ["lcX", "ccX", "rcX", "aisleZs", "zone", "overtakesByKind"]) need(tg[k] !== undefined, `sim.traffic.${k}`);
  need(typeof sim.getKpis === "function", "sim.getKpis()");
}
function checkMotionState(st) {
  for (const k of ["trolley", "heading", "ux", "uz"]) need(st && k in st, `motion.state(id).${k}`);
}

// ------------------------------------------------------------------------------------------------ one audited run
function buildSim(cfg, data, extra) {
  const layout = buildHeadlessLayout(data.footwear, cfg.strategy, data.cad);
  return new WarehouseSim({
    ...layout, refs: data.footwear.refs, demand: data.waves.demand, waves: data.waves.waves, skus: data.waves.skus,
    pickerCount: cfg.pickers, packStationCount: cfg.packers, forkliftCount: cfg.forklifts,
    realism: { enabled: cfg.realism, seed: cfg.seed }, ...(extra || {}),
  });
}

// Emulation of Picking.syncFromSim for one active picker at interpolation fraction `alpha`.
// `r` is a picker record: { x, z, prevX, prevZ, heading, prevHeading, moving, src, tr:{x,z,h,parked}, prevTr }.
// The body lerp, the fallback branches and the three.js conversion are ported here; the trolley interpolation
// is the renderer's own function (src/core/footwear/renderPose.js). legacy=true reproduces the pre-fix
// renderer (straight position lerp plus shortest-arc heading, no clearance check).
function emulateRender(r, alpha, gridRacks, legacy = false, onBackoff = null) {
  const blend = legacy ? r.moving : r.prevX !== undefined; // the renderer before the fix blended only who walked
  const bp = blend ? (legacy ? { x: r.prevX + (r.x - r.prevX) * alpha, z: r.prevZ + (r.z - r.prevZ) * alpha } : RP.interpolateBody(r.prevX, r.prevZ, r.x, r.z, alpha, gridRacks)) : { x: r.x, z: r.z };
  const rx = bp.x;
  const rz = bp.z;
  const dh = blend ? wrap(r.heading - r.prevHeading) : 0;
  const rHeading = blend ? r.prevHeading + dh * alpha : r.heading;
  const bodyH = -rHeading;
  let tx, tz, th, parked = r.tr.parked;
  if (r.src.startsWith("sim")) {
    const interp = blend && r.prevTr && r.prevTr.parked === r.tr.parked;
    tx = interp ? r.prevTr.x + (r.tr.x - r.prevTr.x) * alpha : r.tr.x;
    tz = interp ? r.prevTr.z + (r.tr.z - r.prevTr.z) * alpha : r.tr.z;
    th = interp ? r.prevTr.h + wrap(r.tr.h - r.prevTr.h) * alpha : r.tr.h;
    if (interp && !legacy) {
      const q = RP.interpolateTrolley({ x: r.prevTr.x, z: r.prevTr.z, heading: r.prevTr.h, parked: r.prevTr.parked }, { x: r.tr.x, z: r.tr.z, heading: r.tr.h, parked: r.tr.parked }, alpha, gridRacks);
      if (q.backedOff && onBackoff) onBackoff(q, tx, tz, th);
      tx = q.x; tz = q.z; th = q.h;
    }
  } else if (r.src === "fallback-park") {
    tx = r.tr.x; tz = r.tr.z; th = r.tr.h;
  } else {
    tx = rx + T_OFF * Math.cos(bodyH); tz = rz + T_OFF * Math.sin(bodyH); th = bodyH;
  }
  return { r, body: { x: rx, z: rz }, bodyH, tr: { x: tx, z: tz, h: th, parked } };
}

// --arm <id>: the run dispatches with a study-1 arm (scripts/research/run_arm.js buildArmPolicy, tracked coefficients)
// instead of the shipped policy, to measure the overlap classes per arm (docs/study1/decisions-2026-12-19.md item 1).
function armPolicy(cfg) {
  const built = require("./research/run_arm").buildArmPolicy({ arm: cfg.arm, seed: cfg.seed });
  return built;
}
function auditRun(cfg, data) {
  const built = cfg.arm ? armPolicy(cfg) : null;
  const sim = buildSim(cfg, data, built ? { dispatchPolicy: built.policy } : undefined);
  if (built && built.params) {
    const { predictorParams } = require("../src/core/sim/planning/predictors");
    require("node:assert/strict").deepEqual(built.params, predictorParams(sim.config), "audit --arm: predictor parameters differ from the sim's config");
  }
  checkSim(sim);
  const tg = sim.traffic;
  const motion = tg.motion;
  const nP = sim.pickerCount;
  const steps = Math.round((cfg.hours * 3600) / FIXED_DT);
  const dt = FIXED_DT;

  // ---- racks: layout-derived (what is drawn; test_movement.js's reference) and grid-derived (what routeStep clears against)
  const locsSet = rackSet("locs", RC.buildRackFootprints(sim.locs));
  const gridSet = rackSet("grid", RC.racksForGrid(tg));
  const rackDiff = compareRackSets(locsSet.rects, gridSet.rects);
  const gridRacks = RC.racksForGrid(tg);
  const locsRacks = locsSet.rects;

  // ---- passive instrumentation (pass-through)
  const lastWalk = new Map(), lastGrid = new Map();
  const ow = tg.walk.bind(tg), ot = tg.tryStepPicker.bind(tg);
  tg.walk = function (...a) { const r = ow(...a); lastWalk.set(a[0], r); return r; };
  tg.tryStepPicker = function (...a) { const r = ot(...a); lastGrid.set(a[0], r); return r; };

  // ---- location classification (goal-aware aisle mouth)
  const H = CORRIDOR_HALF_W;
  const edges = [tg.lcX + H, tg.ccX - H, tg.ccX + H, tg.rcX - H];
  const stg = tg.stagingZone();
  const zone = tg.zone;
  const pack = { x0: zone.x0 - 1.0, x1: Math.max(zone.x1, stg.x1) + 0.5, z0: zone.z0 - 4.5, z1: Math.max(zone.z1, stg.z1) + 0.5 };
  const inPack = (x, z) => x >= pack.x0 && x <= pack.x1 && z >= pack.z0 && z <= pack.z1;
  const corridorId = (x) => (Math.abs(x - tg.lcX) <= H ? "LC" : Math.abs(x - tg.ccX) <= H ? "CC" : Math.abs(x - tg.rcX) <= H ? "RC" : null);
  function locKind(sp) {
    if (inPack(sp.x, sp.z)) return "packing";
    const cur = tg.classify(sp.x, sp.z);
    let wp = null;
    if (sp.phase === "travel") wp = sp.waypoints[sp.step];
    else if (sp.phase === "to_staging") wp = sp.returnWaypoints[sp.returnStep];
    if (cur.kind === "aisle") {
      let d = Infinity;
      for (const e of edges) d = Math.min(d, Math.abs(sp.x - e));
      return d <= 1.5 ? "aisle-mouth" : "aisle";
    }
    if (cur.kind === "corridor") {
      if (wp && Math.hypot(wp.x - sp.x, wp.z - sp.z) <= 3.0 && tg.classify(wp.x, wp.z).kind === "aisle") return "aisle-mouth";
      return "corridor";
    }
    return "open";
  }

  // ---- result accumulators
  const A = new OverlapStats();
  const R = {}; // rendered-frame stats per alpha
  const RL = {}; // the same frames drawn by the pre-fix renderer (straight lerp), for before/after
  const backoff = {}; // frames where the clearance back-off changed the drawn trolley pose, per alpha
  for (const a of ALPHAS) { R[a] = new OverlapStats(); RL[a] = new OverlapStats(); }
  const consist = { offsetByMech: {}, offsetOver5cm: {}, offsetOver25cm: {}, head5: {}, head30: {}, head90: {}, ticks: 0, byKindTicks: {} };
  const renderVsSim = { ticks: 0, over5cm: 0, over5deg: 0, maxPos: 0, maxAng: 0, interpJumps: { n: 0, byKind: {} } };
  const jumps = { trolleyHeading: { total: 0, parkChange: 0, other: 0, byKind: {}, byPhase: {}, worst: 0 }, pickerHeading: { total: 0, byKind: {}, byPhase: {}, worst: 0 } };
  const time = { activeSec: 0, movingSec: 0, byKind: {}, pickerTicks: 0 };
  const reversals = [];
  const otherReversals = [];
  const revByKind = {};
  const waits = newWaitAcc();
  const episodeLog = [];
  const traces = [];
  const firstTrigger = { singleFile: null, screenshot: null, screenshotSingleFile: null, longWait: null };
  let pendingLongWait = null, curTick = 0;
  const RING_EXTRA = 41;
  const ring = [];
  const openWindows = [];
  const doTrace = cfg.trace;
  const WIN = Math.round(30 / dt);

  // E: coupling-mode checks (routeStep tmode / rev). A reversal is tracked from the tick the motion state shows
  // state.rev until the tick it is gone; the trolley pose of the tick before it started is the reference.
  const coup = { reversals: 0, unfinished: 0, maxDispCm: 0, maxDhDeg: 0, notToggled: 0, heldTicks: 0, offOver1cm: 0, maxOffCm: 0, overTurn: 0, maxTurn: 0,
    pullTicks: 0, pushTicks: 0, pullMovingTicks: 0, movingTicks: 0, revSec: 0, examples: [] };
  const coupTk = Array.from({ length: nP }, () => ({ last: null, ref: null, mode0: null, t0: 0 }));
  const prevTrObj = new Array(nP).fill(null);
  const rev = Array.from({ length: nP }, () => ({ lastRec: null, lastH: 0, turning: false, calm: 0, accum: 0, recs: [], dhs: [], turnEnd: 0 }));
  const waitEp = new Array(nP).fill(null);
  let motionChecked = false;

  for (let tick = 1; tick <= steps; tick++) {
    lastWalk.clear(); lastGrid.clear(); curTick = tick;
    sim.step(dt);
    tg.verifyInvariants();
    const t = sim.simTime;

    // ---- build per-picker records for the visible, active pickers
    const recs = [];
    for (let i = 0; i < nP; i++) {
      const sp = sim.pickers[i];
      if (!sp.active || sp.phase === "off_shift") { prevTrObj[i] = null; resetTrackers(i); continue; }
      const st = motion.states.get(sp.id) || null;
      if (st && st.trolley && !motionChecked) { checkMotionState(st); motionChecked = true; }
      const moving = !sp.isBlocked && MOVING_PHASES.has(sp.phase) && sp.prevX !== undefined;
      const bodyH = -sp.heading;
      let tr, src;
      if (st && st.trolley) {
        tr = { x: st.trolley.x, z: st.trolley.z, h: st.trolley.heading, parked: !!st.trolley.parked };
        src = prevTrObj[i] === st.trolley ? "sim-stale" : "sim-fresh";
        prevTrObj[i] = st.trolley;
      } else {
        tr = { x: sp.x + T_OFF * Math.cos(bodyH), z: sp.z + T_OFF * Math.sin(bodyH), h: bodyH, parked: false }; src = "fallback-nominal";
        prevTrObj[i] = null;
      }
      const pt = st && st.trolleyFresh && st.prevTrolley ? { x: st.prevTrolley.x, z: st.prevTrolley.z, h: st.prevTrolley.heading, parked: !!st.prevTrolley.parked } : null;
      const rec = {
        i, id: sp.id, phase: sp.phase, x: sp.x, z: sp.z, prevX: sp.prevX, prevZ: sp.prevZ, heading: sp.heading, prevHeading: sp.prevHeading,
        bodyH, moving, isBlocked: sp.isBlocked, reason: sp.blockedReason || "", tr, src, prevTr: pt, st,
        kind: locKind(sp), speed: Math.hypot(sp.x - sp.prevX, sp.z - sp.prevZ) / dt, wave: sp.waveId, stopCursor: sp.stopCursor,
        stops: sp.orderedStops ? sp.orderedStops.length : 0, parkOn: !!(st && st.park), t,
        ux: st && st.ux !== undefined ? st.ux : Math.cos(bodyH), uz: st && st.uz !== undefined ? st.uz : Math.sin(bodyH),
        mech: mechOf(sp),
      };
      recs.push(rec);
      time.pickerTicks++;
      time.activeSec += dt;
      time.byKind[rec.kind] = (time.byKind[rec.kind] || 0) + dt;
      if (MOVING_PHASES.has(sp.phase)) time.movingSec += dt;
    }
    const fls = [];
    for (const fl of sim.forklifts) {
      if (!fl.active) continue;
      const wh = -fl.heading;
      const fc = tg.classify(fl.x, fl.z);
      const lockTag = fc.kind === "aisle" ? (tg.aisles.get(fc.aisleId) && tg.aisles.get(fc.aisleId).forklift === fl.id ? "in aisle, lock held" : "in aisle, NO lock on it") : fc.kind;
      fls.push({ id: fl.id, tag: `${fl.phase} / ${lockTag}`, o: obb(fl.x + FL_CENTRE * Math.cos(wh), fl.z + FL_CENTRE * Math.sin(wh), wh, FL_HL, FL_HW) });
    }

    // ---- A: sim-pose frame (alpha = 1) and rendered frames (alpha < 1)
    const simFrame = recs.map((r) => ({ r, body: { x: r.x, z: r.z }, bodyH: r.bodyH, tr: r.tr }));
    evalFrame(simFrame, fls, A, true);
    A.endTick();
    for (const a of ALPHAS) {
      const f = recs.map((r) => renderPicker(r, a));
      evalFrame(f, fls, R[a], true);
      R[a].endTick();
      evalFrame(recs.map((r) => renderPicker(r, a, true)), fls, RL[a], false);
      RL[a].endTick();
    }
    // renderer-vs-sim and picker/trolley consistency at the tick instant
    for (const r of recs) {
      const f = renderPicker(r, 1);
      renderVsSim.ticks++;
      const dpos = Math.hypot(f.tr.x - r.tr.x, f.tr.z - r.tr.z), dang = Math.abs(wrap(f.tr.h - r.tr.h));
      const bpos = Math.hypot(f.body.x - r.x, f.body.z - r.z);
      renderVsSim.maxPos = Math.max(renderVsSim.maxPos, dpos, bpos); renderVsSim.maxAng = Math.max(renderVsSim.maxAng, dang);
      if (dpos > 0.05 || bpos > 0.05) renderVsSim.over5cm++;
      if (dang > 5 * Math.PI / 180) renderVsSim.over5deg++;
      if (!r.tr.parked) {
        consist.ticks++;
        const off = Math.abs(Math.hypot(r.tr.x - r.x, r.tr.z - r.z) - T_OFF);
        const hd = Math.abs(wrap(r.tr.h - r.bodyH));
        const k = r.kind + "/" + r.phase + "/" + r.src;
        if (off > 0.05) { inc(consist.offsetOver5cm, k); inc(consist.offsetByMech, shortMech(r.mech)); }
        if (off > 0.25) inc(consist.offsetOver25cm, k);
        if (hd > 5 * Math.PI / 180) inc(consist.head5, k);
        if (hd > 30 * Math.PI / 180) inc(consist.head30, k);
        if (hd > Math.PI / 2) inc(consist.head90, k);
      }
    }

    // ---- E: the rig: the picker at the bar, a bounded turn per tick, the trolley still while the picker turns round
    for (const r of recs) {
      const ck = coupTk[r.i];
      const st = r.st;
      const mode = st && st.tmode === "pull" ? "pull" : "push";
      if (!r.tr.parked && r.src !== "fallback-nominal") {
        coup.heldTicks++;
        const off = Math.hypot(r.tr.x - T_OFF * Math.cos(r.tr.h) - r.x, r.tr.z - T_OFF * Math.sin(r.tr.h) - r.z);
        const turned = ck.last ? Math.abs(wrap(r.tr.h - ck.last.tr.h)) : 0;
        if (off > 0.01) coup.offOver1cm++;
        if (turned > T_TURN + 1e-6) coup.overTurn++;
        coup.maxOffCm = Math.max(coup.maxOffCm, r3(off * 100));
        coup.maxTurn = Math.max(coup.maxTurn, r3(turned));
        if (mode === "pull") coup.pullTicks++; else coup.pushTicks++;
        if (r.moving && r.speed > 0.05) { coup.movingTicks++; if (mode === "pull") coup.pullMovingTicks++; }
      }
      const inRev = Boolean(st && st.rev);
      if (inRev && !ck.ref && ck.last) { ck.ref = ck.last.tr; ck.mode0 = ck.last.mode; ck.t0 = r.t; }
      if (ck.ref) {
        const d = Math.hypot(r.tr.x - ck.ref.x, r.tr.z - ck.ref.z) * 100;
        const h = Math.abs(wrap(r.tr.h - ck.ref.h)) * 180 / Math.PI;
        coup.maxDispCm = Math.max(coup.maxDispCm, r3(d));
        coup.maxDhDeg = Math.max(coup.maxDhDeg, r3(h));
        if ((d >= 1 || h >= 1) && coup.examples.length < 10) coup.examples.push({ t: r.t, picker: r.id, dCm: r3(d), dhDeg: r3(h) });
        if (!inRev) {
          coup.reversals++;
          coup.revSec += r.t - ck.t0 + dt;
          if (mode === ck.mode0) coup.notToggled++;
          ck.ref = null;
        }
      }
      ck.last = { tr: r.tr, mode };
    }

    // ---- per-picker trackers: heading jumps, reversals
    for (const r of recs) {
      const tkr = rev[r.i];
      if (!tkr.lastRec) { tkr.lastRec = r; tkr.lastH = r.bodyH; continue; }
      const prevRec = tkr.lastRec;
      // trolley heading jump (teleport) between consecutive ticks, only if both ticks are real sim poses
      if (r.src.startsWith("sim") && prevRec.src.startsWith("sim")) {
        const dth = Math.abs(wrap(r.tr.h - prevRec.tr.h));
        if (dth > YAW_TICK_LIMIT + 0.02 && r.src === "sim-fresh") {
          const J = jumps.trolleyHeading;
          J.total++; if (r.tr.parked !== prevRec.tr.parked) J.parkChange++; else J.other++;
          inc(J.byKind, r.kind); inc(J.byPhase, r.phase); J.worst = Math.max(J.worst, dth);
        }
      }
      const dh = wrap(r.bodyH - tkr.lastH);
      if (Math.abs(dh) > YAW_TICK_LIMIT + 0.05) {
        const J = jumps.pickerHeading; J.total++; inc(J.byKind, r.kind); inc(J.byPhase, r.phase); J.worst = Math.max(J.worst, Math.abs(dh));
      }
      tkr.lastH = r.bodyH;
      if (Math.abs(dh) > 0.03) {
        if (!tkr.turning) { tkr.turning = true; tkr.accum = 0; tkr.recs = [prevRec]; tkr.dhs = [0]; }
        tkr.accum += dh; tkr.calm = 0; tkr.recs.push(r); tkr.dhs.push(dh); tkr.turnEnd = tkr.recs.length - 1;
      } else if (tkr.turning) {
        tkr.recs.push(r); tkr.dhs.push(0);
        if (++tkr.calm >= 4) closeTurn(tkr);
      }
      tkr.lastRec = r;
    }

    // ---- C: same-direction waiting
    stepWaiting(recs);

    // ---- D: triggers + trace windows
    const shotP1 = recs.find((r) => r.id === "P1" && String(r.wave) === "33168" && r.stopCursor === 7);
    if (shotP1 && !firstTrigger.screenshot) firstTrigger.screenshot = { tick, t, wave: shotP1.wave, stops: shotP1.stops, kind: shotP1.kind, phase: shotP1.phase };
    const wantAny = !firstTrigger.singleFile, wantShot = Boolean(shotP1) && !firstTrigger.screenshotSingleFile;
    let sf = null;
    if (wantAny || wantShot) sf = findSingleFile(recs);
    if (sf && wantAny) firstTrigger.singleFile = { tick, t, ...sf };
    if (sf && wantShot) firstTrigger.screenshotSingleFile = { tick, t, ...sf };
    if (doTrace) {
      const row = { t, tick, rows: recs.map(traceRow) };
      for (const w of openWindows) if (w.remaining > 0) { w.rows.push(row); w.remaining--; }
      ring.push(row); if (ring.length > WIN + RING_EXTRA + 2) ring.shift();
      const open = (label, offset, desc) => {
        const idx = Math.max(0, ring.length - 1 - offset);
        const rows = ring.slice(Math.max(0, idx - WIN), ring.length);
        openWindows.push({ label, desc, trigTick: ring[idx].tick, rows, remaining: WIN - (ring.length - 1 - idx) });
      };
      if (sf && wantShot) open("SCREENSHOT CASE: first single-file moment while P1 is at stop 7/" + (shotP1.stops) + " of wave 33168 - " + sf.desc, 0);
      if (sf && wantAny) open("first single-file moment overall - " + sf.desc, 0);
      if (pendingLongWait) { open("first same-direction wait >= 10 s (window centred on its start) - " + pendingLongWait.desc, pendingLongWait.offset); pendingLongWait = null; }
    }
  }
  flushAllTurns();
  flushAllWaits();
  const kpis = sim.getKpis();

  // ------------------------------------------------------------------ helpers (closures over run state)
  function inc(o, k, n = 1) { o[k] = (o[k] || 0) + n; }
  function shortMech(m) { return String(m).split(" (")[0].split(":")[0]; }
  function mechOf(sp) {
    const w = lastWalk.get(sp.id), g = lastGrid.get(sp.id);
    if (w && w.yielding) return "making room or giving way (routeStep)";
    if (w && w.stoppedBehind && w.travel < 0.02) return "follower-stop (following.js)";
    if (g && g.allowed === false) {
      const r = g.reason || "";
      if (/forklift/.test(r)) return "forklift aisle lock";
      if (/aisle (busy|queue)/.test(r)) return "aisle entry rule (TrafficGrid)";
      if (/queued behind/.test(r)) return "cell reservation (TrafficGrid)";
      if (/backoff/.test(r)) return "deadlock backoff";
      if (/acknowledg/.test(r)) return "yield acknowledgement";
      return "grid-other: " + r;
    }
    if (sp.isBlocked) return "blocked-other: " + (sp.blockedReason || "");
    return "no block (speed limit)";
  }
  function renderPicker(r, alpha, legacy = false) {
    return emulateRender(r, alpha, gridRacks, legacy, ALPHAS.includes(alpha) ? (q, tx, tz, th) => {
      const B = backoff[alpha] || (backoff[alpha] = { frames: 0, sumM: 0, maxM: 0, maxDeg: 0, atPrev: 0, simStepOver60cm: 0, simYawOver1rad: 0 });
      const dm = Math.hypot(q.x - tx, q.z - tz);
      B.frames++;
      if (Math.hypot(r.tr.x - r.prevTr.x, r.tr.z - r.prevTr.z) > 0.6) B.simStepOver60cm++;
      if (Math.abs(wrap(r.tr.h - r.prevTr.h)) > 1) B.simYawOver1rad++;
      B.sumM += dm; B.maxM = Math.max(B.maxM, dm); B.maxDeg = Math.max(B.maxDeg, deg(Math.abs(wrap(q.h - th)))); if (q.alphaUsed === 0) B.atPrev++;
    } : null);
  }
  function evalFrame(frame, fls, S, full) {
    const n = frame.length;
    const os = frame.map((f) => obb(f.tr.x, f.tr.z, f.tr.h, T_HL, T_HW));
    for (let a = 0; a < n; a++) {
      const fa = frame[a], ra = fa.r, oa = os[a];
      const ctx = [ra.kind, ra.phase, ra.src];
      for (const set of [locsSet, gridSet]) {
        const tp = maxTrolleyRackPen(set, oa);
        if (tp > EPS) S.add("trolley-rack:" + set.name, ra.id, ...ctx, tp);
        const bp = maxBodyRackPen(set, fa.body.x, fa.body.z);
        if (bp > EPS) S.add("body-rack:" + set.name, ra.id, ...ctx, bp);
      }
      const sp = circleObbPen(fa.body.x, fa.body.z, BODY_R, oa);
      if (sp > EPS) S.add("trolley-body:self", ra.id, ...ctx, sp, (fa.tr.parked ? "trolley parked (picker on foot)" : "trolley pushed") + " / " + ra.phase + " / " + ra.kind);
      if (!full) continue;
      for (let b = 0; b < n; b++) {
        if (b === a) continue;
        const fb = frame[b];
        const p = circleObbPen(fb.body.x, fb.body.z, BODY_R, oa);
        if (p > EPS) S.add("trolley-body:other", ra.id + ">" + fb.r.id, ...ctx, p, "owner " + ra.mech + " -> victim " + fb.r.phase);
        if (b > a) {
          const tp2 = satPen(oa, os[b]);
          if (tp2 > EPS) S.add("trolley-trolley", ra.id + "~" + fb.r.id, ...ctx, tp2, shortMech(ra.mech) + " + " + shortMech(fb.r.mech));
          const d = Math.hypot(fa.body.x - fb.body.x, fa.body.z - fb.body.z);
          if (d < 2 * BODY_R - EPS) S.add("body-body", ra.id + "~" + fb.r.id, ...ctx, 2 * BODY_R - d, shortMech(ra.mech) + " + " + shortMech(fb.r.mech));
        }
      }
      for (const fl of fls) {
        const p = satPen(fl.o, oa);
        if (p > EPS) S.add("forklift-trolley", fl.id + ">" + ra.id, ...ctx, p, fl.tag);
        const pb = circleObbPen(fa.body.x, fa.body.z, BODY_R, fl.o);
        if (pb > EPS) S.add("forklift-body", fl.id + ">" + ra.id, ...ctx, pb, fl.tag);
      }
    }
  }
  function traceRow(r) {
    return {
      id: r.id, ph: r.phase, k: r.kind, x: r.x, z: r.z, h: deg(r.bodyH), tx: r.tr.x, tz: r.tr.z, th: deg(r.tr.h), pk: r.tr.parked,
      src: r.src, v: r.speed, why: r.reason, mech: r.mech, sc: r.stopCursor, wave: r.wave,
      dist: Math.hypot(r.tr.x - r.x, r.tr.z - r.z),
    };
  }
  function findSingleFile(recs) {
    for (let a = 0; a < recs.length; a++) for (let b = a + 1; b < recs.length; b++) {
      const A1 = recs[a], B1 = recs[b];
      const okPhase = (ph) => ph === "travel" || ph === "transfer";
      if (!okPhase(A1.phase) || !okPhase(B1.phase)) continue;
      const ca = tg.classify(A1.x, A1.z), cb = tg.classify(B1.x, B1.z);
      let seg = null, axisX = true;
      if (ca.kind === "aisle" && cb.kind === "aisle" && ca.aisleId === cb.aisleId) seg = ca.aisleId;
      else if (ca.kind === "corridor" && cb.kind === "corridor" && corridorId(A1.x) === corridorId(B1.x)) { seg = corridorId(A1.x); axisX = false; }
      if (!seg) continue;
      const dx = B1.x - A1.x, dz = B1.z - A1.z;
      const along = axisX ? Math.abs(dx) : Math.abs(dz), lat = axisX ? Math.abs(dz) : Math.abs(dx);
      if (along > 6 || lat > 0.9) continue;
      if (A1.ux * B1.ux + A1.uz * B1.uz < 0.5) continue;
      return { desc: `${A1.id}+${B1.id} in ${seg} (${axisX ? "aisle" : "corridor"}), gap ${along.toFixed(2)} m`, ids: [A1.id, B1.id], seg };
    }
    return null;
  }
  function resetTrackers(i) {
    if (coupTk[i].ref) coup.unfinished++;
    coupTk[i].ref = null; coupTk[i].last = null; coupTk[i].post = null;
    const tkr = rev[i];
    if (tkr.turning) closeTurn(tkr);
    tkr.lastRec = null; tkr.turning = false; tkr.recs = []; tkr.dhs = [];
    if (waitEp[i]) closeWait(i);
  }
  function flushAllTurns() { for (const tkr of rev) if (tkr.turning) closeTurn(tkr); }
  function flushAllWaits() { for (let i = 0; i < nP; i++) if (waitEp[i]) closeWait(i); }

  // ---------------------------------------------------------------- B: reversals
  function closeTurn(tkr) {
    const recs = tkr.recs.slice(0, tkr.turnEnd + 1), dhs = tkr.dhs.slice(0, tkr.turnEnd + 1);
    const net = tkr.accum;
    tkr.turning = false; tkr.recs = []; tkr.dhs = []; tkr.calm = 0; tkr.accum = 0;
    if (Math.abs(net) < 2.618 || recs.length < 2) return;
    // location at the moment the cumulative rotation first passes 90 deg
    let cum = 0, kind90 = recs[recs.length - 1].kind;
    for (let k = 1; k < recs.length; k++) { cum += dhs[k]; if (Math.abs(cum) >= Math.PI / 2) { kind90 = recs[k].kind; break; } }
    const ev = analyseReversal(recs, net, kind90);
    inc(revByKind, kind90);
    if (kind90 === "aisle") reversals.push(ev);
    else otherReversals.push({ kind: kind90, ...compactEv(ev) });
  }
  function compactEv(ev) { return { t: ev.t, picker: ev.picker, durationS: ev.durationS, netDeg: ev.netDeg, simPoseSelfOverlapTicks: ev.simPoseSelfOverlapTicks, simPoseSelfWorstCm: ev.simPoseSelfWorstCm, sweepOverlapSamples: ev.sweep.overlapSamples, sweepWorstPenCm: ev.sweep.worstPenCm, minClearanceCm: ev.sweep.minClearanceCm }; }
  function analyseReversal(recs, net, kind) {
    const first = recs[1], last = recs[recs.length - 1];
    const ticks = recs.length - 1;
    const pivot = { "about-picker": 0, "about-own-centre": 0, "slide(centre moves, offset!=1.02)": 0, "no-rotation": 0, "teleport(heading>yaw limit)": 0 };
    let jumpPos = 0, maxDth = 0, maxPickerStep = 0, maxCentreStep = 0, selfTicks = 0, selfWorst = 0, parkedTicks = 0;
    const staleTicks = recs.slice(1).filter((r) => r.src !== "sim-fresh").length;
    for (let k = 1; k < recs.length; k++) {
      const a = recs[k - 1], b = recs[k];
      const dth = Math.abs(wrap(b.tr.h - a.tr.h));
      const dc = Math.hypot(b.tr.x - a.tr.x, b.tr.z - a.tr.z);
      const dp = Math.hypot(b.x - a.x, b.z - a.z);
      const off = Math.abs(Math.hypot(b.tr.x - b.x, b.tr.z - b.z) - T_OFF);
      maxDth = Math.max(maxDth, dth); maxPickerStep = Math.max(maxPickerStep, dp); maxCentreStep = Math.max(maxCentreStep, dc);
      if (b.tr.parked) parkedTicks++;
      let cls;
      if (dth > YAW_TICK_LIMIT + 0.02) cls = "teleport(heading>yaw limit)";
      else if (dth > 0.03) cls = off <= 0.05 ? "about-picker" : dc <= 0.05 ? "about-own-centre" : "slide(centre moves, offset!=1.02)";
      else cls = "no-rotation";
      pivot[cls]++;
      if (dc > dp + 0.8) jumpPos++;
      const o = obb(b.tr.x, b.tr.z, b.tr.h, T_HL, T_HW);
      const sp = circleObbPen(b.x, b.z, BODY_R, o);
      if (sp > EPS) { selfTicks++; selfWorst = Math.max(selfWorst, sp); }
    }
    // swept (renderer-interpolated) sub-tick sampling at 0.05 s
    const poses = [];
    let overlapSamples = 0, worstPen = 0, minClear = Infinity, gridWorst = 0, selfSub = 0, selfSubWorst = 0, samples = 0;
    for (let k = 1; k < recs.length; k++) {
      const b = recs[k];
      for (let j = 1; j <= 5; j++) {
        const f = renderPicker(b, j / 5);
        const o = obb(f.tr.x, f.tr.z, f.tr.h, T_HL, T_HW);
        samples++;
        poses.push(o);
        const pen = maxTrolleyRackPen(locsSet, o);
        if (pen > EPS) { overlapSamples++; if (pen > worstPen) worstPen = pen; }
        gridWorst = Math.max(gridWorst, maxTrolleyRackPen(gridSet, o));
        const g = minTrolleyRackGap(locsSet, o);
        if (g < minClear) minClear = g;
        const sp = circleObbPen(f.body.x, f.body.z, BODY_R, o);
        if (sp > EPS) { selfSub++; if (sp > selfSubWorst) selfSubWorst = sp; }
      }
    }
    const area = overlapSamples ? sweptRackArea(poses) : 0;
    let turnStart = 1, turnEnd = recs.length - 1;
    return {
      t: r3(first.t - dt), picker: first.id, kind, netDeg: r3(deg(net)), ticks, durationS: r3((turnEnd - turnStart + 1) * dt),
      meanPickerSpeed: r3(sum(recs.slice(1).map((r) => r.speed)) / ticks), maxPickerStepM: r3(maxPickerStep),
      pivot, maxTrolleyYawPerTickDeg: r3(deg(maxDth)), maxTrolleyCentreStepM: r3(maxCentreStep), positionJumps: jumpPos,
      parkedTicks, staleTicks, simPoseSelfOverlapTicks: selfTicks, simPoseSelfWorstCm: r3(selfWorst * 100),
      sweep: {
        samples, overlapSamples, worstPenCm: r3(worstPen * 100), gridRacksWorstPenCm: r3(gridWorst * 100),
        minClearanceCm: r3(minClear * 100), sweptOverlapAreaM2: r3(area), selfOverlapSamples: selfSub, selfWorstCm: r3(selfSubWorst * 100),
      },
      pos: { x: r3(first.x), z: r3(first.z), x1: r3(last.x), z1: r3(last.z) }, aisle: tg.classify(first.x, first.z).aisleId,
    };
  }
  function sweptRackArea(poses) {
    // area of (union of swept trolley rectangles) ∩ (rack runs), 2 cm raster
    const step = 0.02;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const o of poses) {
      const R = Math.hypot(o.hl, o.hw);
      minX = Math.min(minX, o.x - R); maxX = Math.max(maxX, o.x + R); minZ = Math.min(minZ, o.z - R); maxZ = Math.max(maxZ, o.z + R);
    }
    let cells = 0;
    for (const r of locsSet.rects) {
      const x0 = Math.max(r.x0, minX), x1 = Math.min(r.x1, maxX), z0 = Math.max(r.z0, minZ), z1 = Math.min(r.z1, maxZ);
      if (x1 <= x0 || z1 <= z0) continue;
      for (let x = x0 + step / 2; x < x1; x += step) for (let z = z0 + step / 2; z < z1; z += step) {
        for (let k = 0; k < poses.length; k++) { if (pointInObb(x, z, poses[k])) { cells++; break; } }
      }
    }
    return cells * step * step;
  }

  // ---------------------------------------------------------------- C: waiting
  function newCore() {
    return { secByKindStatus: {}, secByMech: {}, secByKind: {}, totalSec: 0, widthHist: {}, passPerson: {}, passTrolley: {}, passPersonPhys: {}, passTrolleyPhys: {}, freeWidths: [] };
  }
  function newWaitAcc() { return { all: newCore(), lane: newCore(), lock: newCore(), episodes: [] }; }
  // lane = follower is held back by the picker/trolley physically ahead of it (following.js, cell reservation, speed limit behind it);
  // lock = follower waits for an aisle / forklift lock, a backoff, or makes room for somebody (going around the leader would not help).
  function groupOf(mech) { return /making room|aisle entry|forklift|backoff|acknowledg|blocked-other/.test(mech) ? "lock" : "lane"; }
  function leaderStatus(L) {
    if (L.parkOn) return "parked trolley";
    if (L.phase === "transfer") return "picking at shelf";
    if (L.phase === "unload") return "unloading";
    if (L.phase === "setup") return "setup at I/O";
    if (L.isBlocked || L.speed < WAIT_SPEED) return "queued itself";
    return "moving";
  }
  function stepWaiting(recs) {
    const seen = new Set();
    for (const F of recs) {
      if (!MOVING_PHASES.has(F.phase) || F.speed >= WAIT_SPEED) continue;
      const fl = FLead(F, recs);
      if (!fl) continue;
      const { L, along, lat } = fl;
      seen.add(F.i);
      const status = leaderStatus(L);
      const w = freeWidth(F, L);
      const kind = F.kind;
      const grp = groupOf(F.mech);
      const bucket = w.tag ? w.tag : w.sim === Infinity ? "unbounded (open floor / crossing)" : w.sim < 0.40 ? "<0.40" : w.sim < 0.56 ? "0.40-0.56" : w.sim < PASS_PERSON ? "0.56-0.66" : w.sim < PASS_TROLLEY ? "0.66-0.76" : ">=0.76";
      for (const core of [waits.all, waits[grp]]) {
        W_add(core.secByKindStatus, kind + " / " + status, dt);
        W_add(core.secByMech, F.mech, dt);
        W_add(core.secByKind, kind, dt);
        core.totalSec += dt;
        W_add(core.widthHist, kind + " / " + bucket, dt);
        if (w.sim >= PASS_PERSON) W_add(core.passPerson, kind, dt);
        if (w.sim >= PASS_TROLLEY) W_add(core.passTrolley, kind, dt);
        if (w.phys >= PASS_PERSON) W_add(core.passPersonPhys, kind, dt);
        if (w.phys >= PASS_TROLLEY) W_add(core.passTrolleyPhys, kind, dt);
        core.freeWidths.push(Math.min(w.sim, 9.99));
      }
      let ep = waitEp[F.i];
      if (ep && ep.leader !== L.id) { closeWait(F.i); ep = null; }
      if (!ep) ep = waitEp[F.i] = { f: F.id, leader: L.id, t0: F.t - dt, ticks: 0, kind, status, mech: F.mech, grp, widths: [], physWidths: [], statuses: {}, kinds: {}, gap: along };
      ep.ticks++; ep.widths.push(Math.min(w.sim, 9.99)); ep.physWidths.push(Math.min(w.phys, 9.99));
      if (ep.ticks === 40 && !firstTrigger.longWait) {
        firstTrigger.longWait = { tick: curTick, t: F.t, f: F.id, leader: L.id, kind, status, mech: F.mech };
        pendingLongWait = { offset: 39, desc: `${F.id} waits behind ${L.id} (${kind}, leader ${status}, ${F.mech})` };
      }
      if (!ep.detail) ep.detail = { fx: r3(F.x), fz: r3(F.z), lx: r3(L.x), lz: r3(L.z), lAisle: cl0(L), lTrParked: L.tr.parked, lTrDist: r3(Math.hypot(L.tr.x - L.x, L.tr.z - L.z)), lTrH: r3(deg(L.tr.h)), lBodyH: r3(deg(L.bodyH)), lPhase: L.phase, gap: r3(along) };
      W_add(ep.statuses, status, 1); W_add(ep.kinds, kind, 1);
    }
    for (let i = 0; i < nP; i++) if (waitEp[i] && !seen.has(i)) closeWait(i);
  }
  function W_add(o, k, v) { o[k] = (o[k] || 0) + v; }
  function cl0(L) { const c = tg.classify(L.x, L.z); return c.aisleId || c.kind; }
  function FLead(F, recs) {
    let best = null;
    for (const L of recs) {
      if (L === F) continue;
      const dx = L.x - F.x, dz = L.z - F.z;
      const along = dx * F.ux + dz * F.uz, lat = dz * F.ux - dx * F.uz;
      if (along <= 0.05 || along > WAIT_REACH || Math.abs(lat) > 1.2) continue;
      if (F.ux * L.ux + F.uz * L.uz < 0.5) continue;
      if (!best || along < best.along) best = { L, along, lat };
    }
    return best;
  }
  function closeWait(i) {
    const ep = waitEp[i];
    waitEp[i] = null;
    if (!ep) return;
    const med = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
    const dom = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])[0][0];
    const rec = { detail: ep.detail, group: ep.grp, f: ep.f, leader: ep.leader, t0: r3(ep.t0), sec: ep.ticks * dt, kind: dom(ep.kinds), status: dom(ep.statuses), mech: ep.mech, medFreeSimM: r3(med(ep.widths)), medFreePhysM: r3(med(ep.physWidths)) };
    waits.episodes.push(rec);
  }
  // Free lateral width beside the leader and its trolley: sim-enforced band and physical rack-to-rack band.
  function freeWidth(F, L) {
    const alongX = Math.abs(F.ux) >= Math.abs(F.uz);
    const cl = tg.classify(L.x, L.z);
    const o = obb(L.tr.x, L.tr.z, L.tr.h, T_HL, T_HW);
    const ext = (axisX) => {
      const tr = axisX ? Math.abs(o.c) * o.hl + Math.abs(o.s) * o.hw : Math.abs(o.s) * o.hl + Math.abs(o.c) * o.hw;
      const c = axisX ? o.x : o.z, b = axisX ? L.x : L.z;
      return [Math.min(c - tr, b - BODY_R), Math.max(c + tr, b + BODY_R)];
    };
    if (cl.kind === "aisle" && alongX) {
      const band = RC.aisleClearBand(L.x, cl.cz, locsRacks);
      const [lo, hi] = ext(false);
      if (!Number.isFinite(band.width)) return { sim: Infinity, phys: Infinity, bandW: Infinity, tag: "one-sided outer aisle" };
      const w = Math.max(lo - band.northFace, band.southFace - hi);
      return { sim: Math.max(0, w), phys: Math.max(0, w), bandW: band.width };
    }
    if (cl.kind === "corridor" && !alongX) {
      const cX = [tg.lcX, tg.ccX, tg.rcX].reduce((a, b) => (Math.abs(a - L.x) < Math.abs(b - L.x) ? a : b));
      const sb = corridorSafeXBounds(tg, cX, gridRacks);
      const simLo = sb.minX - BODY_R, simHi = sb.maxX + BODY_R;
      let pLo = cX - H, pHi = cX + H; // fall back to classifier width when no rack bounds that side
      let haveLo = false, haveHi = false, bestLo = -Infinity, bestHi = Infinity;
      for (const r of locsRacks) {
        if (L.z < r.z0 - 0.3 || L.z > r.z1 + 0.3) continue;
        if (r.x1 <= L.x && r.x1 > bestLo && r.x1 > cX - 4) { bestLo = r.x1; haveLo = true; }
        if (r.x0 >= L.x && r.x0 < bestHi && r.x0 < cX + 4) { bestHi = r.x0; haveHi = true; }
      }
      if (haveLo) pLo = bestLo; if (haveHi) pHi = bestHi;
      const [lo, hi] = ext(true);
      return { sim: Math.max(0, Math.max(lo - simLo, simHi - hi)), phys: Math.max(0, Math.max(lo - pLo, pHi - hi)), bandW: simHi - simLo };
    }
    return { sim: Infinity, phys: Infinity, bandW: Infinity };
  }

  // ------------------------------------------------------------------ assemble result
  return {
    cfg: { ...cfg },
    sanity: { rackSets: { locs: locsSet.rects.length, grid: gridSet.rects.length, ...rackDiff }, pack, edges, kpiLinesPerHourPerPicker: r3(kpis.productivity.linesPerHourPerPicker), completedTrips: kpis.completedTrips },
    time: { pickerTicks: time.pickerTicks, activeSec: r3(time.activeSec), movingSec: r3(time.movingSec), byKind: Object.fromEntries(Object.entries(time.byKind).map(([k, v]) => [k, r3(v)])) },
    A: { sim: dumpStats(A), rendered: Object.fromEntries(ALPHAS.map((a) => [a, dumpStats(R[a])])), renderedLegacy: Object.fromEntries(ALPHAS.map((a) => [a, dumpStats(RL[a])])), renderBackoff: backoff, renderVsSim, consistency: consist, jumps },
    B: summariseReversals(reversals, otherReversals, revByKind),
    C: summariseWaits(waits, time),
    E: { ...coup, revSecMean: coup.reversals ? r3(coup.revSec / coup.reversals) : null,
      pullShareOfHeld: coup.heldTicks ? r3(coup.pullTicks / coup.heldTicks) : null,
      pullShareOfMoving: coup.movingTicks ? r3(coup.pullMovingTicks / coup.movingTicks) : null },
    D: { firstSingleFile: firstTrigger.singleFile, screenshot: firstTrigger.screenshot, screenshotSingleFile: firstTrigger.screenshotSingleFile, longWait: firstTrigger.longWait, windows: openWindows.map((w) => ({ label: w.label, trigTick: w.trigTick, rows: w.rows })) },
    overtakesByKind: { ...tg.overtakesByKind },
    traffic: { deadlocksResolved: tg.deadlocksResolved, totalBlockedEvents: tg.totalBlockedEvents, totalWaitTime: r3(tg.totalWaitTime) },
  };
}

// ------------------------------------------------------------------------------------------------ result shaping
function dumpStats(S) {
  const out = {};
  for (const [cls, c] of S.cls) {
    const dim = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { ticks: v.ticks, worstCm: r3(v.worst * 100) }]));
    out[cls] = { ticks: c.ticks, episodes: c.episodes, worstCm: r3(c.worst * 100), byKind: dim(c.byKind), byPhase: dim(c.byPhase), bySrc: dim(c.bySrc), extra: dim(c.extra) };
  }
  return out;
}
function compareRackSets(locs, grid) {
  let maxEdge = 0, unmatched = 0;
  for (const l of locs) {
    let best = null, bestOv = 0;
    for (const g of grid) {
      const ox = Math.min(l.x1, g.x1) - Math.max(l.x0, g.x0), oz = Math.min(l.z1, g.z1) - Math.max(l.z0, g.z0);
      if (ox > 0 && oz > 0 && ox * oz > bestOv) { bestOv = ox * oz; best = g; }
    }
    if (!best) { unmatched++; continue; }
    maxEdge = Math.max(maxEdge, Math.abs(l.x0 - best.x0), Math.abs(l.x1 - best.x1), Math.abs(l.z0 - best.z0), Math.abs(l.z1 - best.z1));
  }
  return { maxEdgeDiffM: r3(maxEdge), locsRacksWithoutGridMatch: unmatched };
}
function summariseReversals(inAisle, others, byKind) {
  const dur = inAisle.map((e) => e.durationS), clr = inAisle.map((e) => e.sweep.minClearanceCm);
  const pivotTotals = {};
  for (const e of inAisle) for (const [k, v] of Object.entries(e.pivot)) pivotTotals[k] = (pivotTotals[k] || 0) + v;
  const dominant = {};
  for (const e of inAisle) { const d = Object.entries(e.pivot).filter(([k]) => k !== "no-rotation").sort((a, b) => b[1] - a[1])[0]; if (d) dominant[d[0]] = (dominant[d[0]] || 0) + 1; }
  return {
    reversalsByKind: byKind,
    inAisle: {
      count: inAisle.length, durationS: { p50: q(dur, 0.5), p90: q(dur, 0.9), max: dur.length ? Math.max(...dur) : null },
      eventsWithSweptRackOverlap: inAisle.filter((e) => e.sweep.overlapSamples > 0).length,
      worstSweptPenCm: inAisle.length ? Math.max(...inAisle.map((e) => e.sweep.worstPenCm)) : null,
      totalSweptOverlapAreaM2: r3(sum(inAisle.map((e) => e.sweep.sweptOverlapAreaM2))),
      maxSweptOverlapAreaM2: inAisle.length ? Math.max(...inAisle.map((e) => e.sweep.sweptOverlapAreaM2)) : null,
      minClearanceCm: { min: clr.length ? Math.min(...clr) : null, p50: q(clr, 0.5), p10: q(clr, 0.1) },
      simPoseOverlapEvents: inAisle.filter((e) => e.sweep.minClearanceCm < 0).length,
      simPoseSelfOverlapTicksInEvents: sum(inAisle.map((e) => e.simPoseSelfOverlapTicks)),
      simPoseSelfOverlapTicksInOtherKindReversals: sum(others.map((e) => e.simPoseSelfOverlapTicks || 0)),
      eventsWithTrolleyThroughOwnBody: inAisle.filter((e) => e.sweep.selfOverlapSamples > 0 || e.simPoseSelfOverlapTicks > 0).length,
      worstSelfOverlapCm: inAisle.length ? Math.max(...inAisle.map((e) => Math.max(e.sweep.selfWorstCm, e.simPoseSelfWorstCm))) : null,
      pivotTickTotals: pivotTotals, dominantMode: dominant,
      eventsWithHeadingTeleport: inAisle.filter((e) => e.pivot["teleport(heading>yaw limit)"] > 0).length,
      eventsWithPositionJump: inAisle.filter((e) => e.positionJumps > 0).length,
      eventsWithParkedTrolleyTicks: inAisle.filter((e) => e.parkedTicks > 0).length,
      eventsWithStaleTicks: inAisle.filter((e) => e.staleTicks > 0).length,
      events: inAisle.slice(0, 400),
    },
    otherReversalsSample: others.slice(0, 20),
    otherReversalsCount: others.length,
  };
}
function summariseWaits(w, time) {
  const rnd = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, r3(v)]));
  const epStats = (list) => {
    const eps = list.map((e) => e.sec);
    const buckets = { "<=1s": 0, "1-3s": 0, "3-10s": 0, "10-30s": 0, ">30s": 0 }, secBuckets = { "<=1s": 0, "1-3s": 0, "3-10s": 0, "10-30s": 0, ">30s": 0 };
    for (const s of eps) { const k = s <= 1 ? "<=1s" : s <= 3 ? "1-3s" : s <= 10 ? "3-10s" : s <= 30 ? "10-30s" : ">30s"; buckets[k]++; secBuckets[k] += s; }
    return { n: eps.length, meanS: eps.length ? r3(sum(eps) / eps.length) : null, p50: q(eps, 0.5), p90: q(eps, 0.9), max: eps.length ? Math.max(...eps) : null, buckets, secondsByBucket: rnd(secBuckets) };
  };
  const core = (c, list) => {
    const fw = c.freeWidths;
    return {
      totalSec: r3(c.totalSec), shareOfActiveTime: r3(c.totalSec / time.activeSec), shareOfMovingPhaseTime: r3(c.totalSec / Math.max(1, time.movingSec)),
      secByKind: rnd(c.secByKind), secByKindAndLeader: rnd(c.secByKindStatus), secByMechanism: rnd(c.secByMech), freeWidthHistogramSec: rnd(c.widthHist),
      passableSec: { personSimBand: rnd(c.passPerson), personTrolleySimBand: rnd(c.passTrolley), personPhysBand: rnd(c.passPersonPhys), personTrolleyPhysBand: rnd(c.passTrolleyPhys) },
      freeWidthQuantilesM: { p10: r3(q(fw, 0.1)), p50: r3(q(fw, 0.5)), p90: r3(q(fw, 0.9)) }, episodes: epStats(list),
    };
  };
  return {
    ...core(w.all, w.episodes),
    laneBlocked: core(w.lane, w.episodes.filter((e) => e.group === "lane")),
    lock: core(w.lock, w.episodes.filter((e) => e.group === "lock")),
    episodeSample: w.episodes.slice(0, 60),
    episodesFull: w.episodes,
  };
}

// ------------------------------------------------------------------------------------------------ text rendering
function table(headers, rows) {
  const all = [headers, ...rows].map((r) => r.map((c) => (c === null || c === undefined ? "-" : String(c))));
  const w = headers.map((_, i) => Math.max(...all.map((r) => r[i].length)));
  const line = (r) => "| " + r.map((c, i) => (i === 0 ? c.padEnd(w[i]) : c.padStart(w[i]))).join(" | ") + " |";
  return [line(all[0]), "|" + w.map((n, i) => (i === 0 ? ":" + "-".repeat(n + 1) : "-".repeat(n + 1) + ":")).join("|") + "|", ...all.slice(1).map(line)].join("\n");
}
const KINDS = ["aisle", "aisle-mouth", "corridor", "open", "packing"];
const PHASES = ["travel", "transfer", "queue_unload", "unload", "to_staging", "setup"];
const CLASS_ORDER = ["trolley-rack:locs", "trolley-rack:grid", "body-rack:locs", "body-rack:grid", "trolley-trolley", "trolley-body:other", "trolley-body:self", "body-body", "forklift-trolley", "forklift-body"];
function cell(e) { return e ? `${e.ticks} / ${e.worstCm}` : "0"; }

function renderText(res) {
  const L = [];
  const c = res.cfg;
  L.push(`=== AUDIT ${c.strategy} ${c.pickers}P ${c.packers}PK ${c.forklifts}FL seed=${c.seed} ${c.hours}h realism=${c.realism ? "on" : "off"} ===`);
  L.push(`active picker-ticks ${res.time.pickerTicks} (${res.time.activeSec} s; moving-phase ${res.time.movingSec} s); KPI ${res.sanity.kpiLinesPerHourPerPicker} lines/h/picker, ${res.sanity.completedTrips} trips`);
  L.push(`rack sets: locs=${res.sanity.rackSets.locs} runs, grid-derived=${res.sanity.rackSets.grid} runs, max edge diff ${res.sanity.rackSets.maxEdgeDiffM} m, locs runs w/o grid match ${res.sanity.rackSets.locsRacksWithoutGridMatch}`);
  L.push("");
  L.push("A1. Sim-pose overlaps by location kind  (cell = overlap picker-ticks / worst depth cm)");
  L.push(table(["class", "total", "episodes", "worst cm", ...KINDS], CLASS_ORDER.map((k) => {
    const e = res.A.sim[k];
    return [k, e ? e.ticks : 0, e ? e.episodes : 0, e ? e.worstCm : 0, ...KINDS.map((x) => (e && e.byKind[x] ? cell(e.byKind[x]) : "0"))];
  })));
  L.push("");
  L.push("A2. Sim-pose overlaps by picker phase (ticks / worst cm), owner = first object (trolley owner)");
  L.push(table(["class", ...PHASES], CLASS_ORDER.map((k) => { const e = res.A.sim[k]; return [k, ...PHASES.map((x) => (e && e.byPhase[x] ? cell(e.byPhase[x]) : "0"))]; })));
  L.push("");
  L.push("A3. Sim-pose overlaps by pose source (sim-fresh = recomputed this tick, sim-stale = last walk pose reused, fallback-* = renderer's no-sim-pose branches)");
  const SRCS = ["sim-fresh", "sim-stale", "fallback-nominal"];
  L.push(table(["class", ...SRCS], CLASS_ORDER.map((k) => { const e = res.A.sim[k]; return [k, ...SRCS.map((x) => (e && e.bySrc[x] ? cell(e.bySrc[x]) : "0"))]; })));
  const tb = res.A.sim["trolley-body:other"];
  if (tb && Object.keys(tb.extra).length) {
    L.push("");
    L.push("A4. trolley-vs-other-body overlaps split by owner's blocking mechanism and victim's phase (ticks / worst cm)");
    L.push(table(["owner mechanism | victim phase", "ticks / worst cm"], Object.entries(tb.extra).sort((a, b) => b[1].ticks - a[1].ticks).slice(0, 12).map(([k, v]) => [k, `${v.ticks} / ${v.worstCm}`])));
  }
  for (const k of ["trolley-trolley", "body-body", "forklift-body", "forklift-trolley"]) {
    const e = res.A.sim[k];
    if (e && Object.keys(e.extra).length) L.push(`  ${k} by cause: ` + Object.entries(e.extra).sort((a, b) => b[1].ticks - a[1].ticks).slice(0, 6).map(([x, v]) => `${x} ${v.ticks}/${v.worstCm}cm`).join("; "));
  }
  const sf = res.A.sim["trolley-body:self"];
  if (sf && Object.keys(sf.extra).length) L.push("  own trolley through own body: " + Object.entries(sf.extra).map(([k, v]) => `${k} ${v.ticks} ticks / ${v.worstCm} cm`).join("; "));
  L.push("");
  L.push("A5. Renderer emulation (Picking.syncFromSim port; NOT a browser run)");
  L.push(`  alpha=1 vs sim pose: ${res.A.renderVsSim.over5cm} ticks >5 cm, ${res.A.renderVsSim.over5deg} ticks >5 deg (max ${r3(res.A.renderVsSim.maxPos)} m / ${r3(deg(res.A.renderVsSim.maxAng))} deg) of ${res.A.renderVsSim.ticks}`);
  L.push(table(["frame", "trolley-rack(locs) ticks/worst cm", "body-rack(locs)", "trolley-body:self", "trolley-trolley", "trolley-body:other", "body-body"],
    [["sim (alpha=1)", ...["trolley-rack:locs", "body-rack:locs", "trolley-body:self", "trolley-trolley", "trolley-body:other", "body-body"].map((k) => cell(res.A.sim[k]))],
      ...Object.entries(res.A.rendered).map(([a, st]) => [`rendered alpha=${a}`, ...["trolley-rack:locs", "body-rack:locs", "trolley-body:self", "trolley-trolley", "trolley-body:other", "body-body"].map((k) => cell(st[k]))])]));
  L.push(table(["frame (trolley-rack, locs set)", "ticks / worst cm", "grid set"],
    Object.keys(res.A.rendered).flatMap((a) => [
      [`legacy straight lerp, alpha=${a}`, cell(res.A.renderedLegacy[a]["trolley-rack:locs"]), cell(res.A.renderedLegacy[a]["trolley-rack:grid"])],
      [`renderer (back-off), alpha=${a}`, cell(res.A.rendered[a]["trolley-rack:locs"]), cell(res.A.rendered[a]["trolley-rack:grid"])],
    ])));
  for (const [a, b] of Object.entries(res.A.renderBackoff)) L.push(`  back-off alpha=${a}: ${b.frames} frames drawn behind the straight lerp (mean ${r3(b.sumM / b.frames * 100)} cm, max ${r3(b.maxM * 100)} cm, max ${r3(b.maxDeg)} deg; ${b.atPrev} held at the previous tick pose; in ${b.simStepOver60cm} the sim itself moved the trolley more than 60 cm in that tick, in ${b.simYawOver1rad} turned it more than 1 rad)`);
  for (const a of Object.keys(res.A.rendered)) {
    const e = res.A.renderedLegacy[a]["trolley-rack:locs"];
    if (e) L.push(`  legacy straight lerp alpha=${a} trolley-rack overlaps by kind: ${Object.entries(e.byKind).map(([k, v]) => `${k} ${v.ticks}/${v.worstCm}cm`).join(", ")}; by phase: ${Object.entries(e.byPhase).map(([k, v]) => `${k} ${v.ticks}`).join(", ")}; by src: ${Object.entries(e.bySrc).map(([k, v]) => `${k} ${v.ticks}`).join(", ")}`);
  }
  const cs = res.A.consistency;
  const tot = (o) => Object.values(o).reduce((x, y) => x + y, 0);
  L.push(`  unparked trolley vs picker (tick instants, ${cs.ticks} picker-ticks): centre distance off 1.02 m by >5 cm: ${tot(cs.offsetOver5cm)}, by >25 cm: ${tot(cs.offsetOver25cm)}; heading differs from picker by >5 deg: ${tot(cs.head5)}, >30 deg: ${tot(cs.head30)}, >90 deg: ${tot(cs.head90)}`);
  const topK = (o, n = 6) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k}=${v}`).join(", ") || "-";
  L.push(`    offset>5cm top (kind/phase/src): ${topK(cs.offsetOver5cm)}`);
  L.push(`    offset>5cm by blocking mechanism: ${topK(cs.offsetByMech)}`);
  L.push(`    heading>30deg top: ${topK(cs.head30)}`);
  const j = res.A.jumps;
  L.push(`  trolley heading jumps > yaw limit per tick: ${j.trolleyHeading.total} (park/unpark transitions ${j.trolleyHeading.parkChange}, same park state ${j.trolleyHeading.other}; worst ${r3(deg(j.trolleyHeading.worst))} deg; by kind ${topK(j.trolleyHeading.byKind)})`);
  L.push(`  picker heading jumps > yaw limit per tick: ${j.pickerHeading.total} (worst ${r3(deg(j.pickerHeading.worst))} deg; by kind ${topK(j.pickerHeading.byKind)}; by phase ${topK(j.pickerHeading.byPhase)})`);
  L.push("");
  const B = res.B, bi = B.inAisle;
  L.push("B. 180-degree reversals (net heading change >= 150 deg inside one turn)");
  L.push(`  reversals by location kind: ${JSON.stringify(B.reversalsByKind)}`);
  L.push(table(["metric", "in-aisle reversals"], [
    ["count", bi.count], ["duration s p50 / p90 / max", `${bi.durationS.p50} / ${bi.durationS.p90} / ${bi.durationS.max}`],
    ["events whose swept trolley area overlaps racks", bi.eventsWithSweptRackOverlap],
    ["worst swept penetration cm", bi.worstSweptPenCm], ["total / max swept overlap area m2", `${bi.totalSweptOverlapAreaM2} / ${bi.maxSweptOverlapAreaM2}`],
    ["min clearance cm (min / p10 / p50)", `${bi.minClearanceCm.min} / ${bi.minClearanceCm.p10} / ${bi.minClearanceCm.p50}`],
    ["events with trolley passing through own body", bi.eventsWithTrolleyThroughOwnBody],
    ["sim-pose own-body overlap ticks inside in-aisle reversal turns / inside other-kind reversal turns", `${bi.simPoseSelfOverlapTicksInEvents} / ${bi.simPoseSelfOverlapTicksInOtherKindReversals}`], ["worst own-body overlap cm", bi.worstSelfOverlapCm],
    ["dominant rotation mode (events)", JSON.stringify(bi.dominantMode)], ["rotation-mode ticks", JSON.stringify(bi.pivotTickTotals)],
    ["events with heading teleport / position jump", `${bi.eventsWithHeadingTeleport} / ${bi.eventsWithPositionJump}`],
    ["events with parked-trolley ticks / stale-pose ticks", `${bi.eventsWithParkedTrolleyTicks} / ${bi.eventsWithStaleTicks}`],
  ]));
  L.push("");
  const C = res.C;
  if (res.E) {
    const E = res.E;
    const selfAisle = ((res.A.sim["trolley-body:self"] || {}).byKind || {}).aisle;
    L.push("E. Coupling mode (routeStep push/pull; gated in --gate)");
    L.push(`  in-aisle reversals (mode toggles): ${E.reversals} (unfinished at a reset ${E.unfinished}), mean ${E.revSecMean} s from stop to walking on; mode not toggled: ${E.notToggled}`);
    L.push(`  trolley pose change while the picker turns round at the bar: max ${E.maxDispCm} cm, max ${E.maxDhDeg} deg (gate: < 1 cm, < 1 deg)` + (E.examples.length ? ` first: ${JSON.stringify(E.examples[0])}` : ""));
    L.push(`  held trolley: picker off the bar by > 1 cm in ${E.offOver1cm} of ${E.heldTicks} ticks, max ${E.maxOffCm} cm (gate: 0); turned > ${r3(T_TURN)} rad in one tick ${E.overTurn} times, max ${E.maxTurn} (gate: 0)`);
    L.push(`  own-body overlap ticks with the picker in an aisle (sim pose): ${selfAisle ? selfAisle.ticks : 0} (gate: 0)`);
    L.push(`  pull share: ${E.pullShareOfHeld} of held-trolley ticks, ${E.pullShareOfMoving} of moving ticks`);
    L.push("");
  }
  L.push("C. Same-direction waiting (< 0.15 m/s, leader <= 3 m ahead heading the same way; picker-seconds)");
  L.push(`  ALL: ${C.totalSec} s = ${(C.shareOfActiveTime * 100).toFixed(2)} % of active picker time, ${(C.shareOfMovingPhaseTime * 100).toFixed(2)} % of moving-phase (travel/queue/return) time; overtakes ${JSON.stringify(res.overtakesByKind)}`);
  L.push(`  lane-blocked (following.js / cell reservation / speed limit behind leader): ${C.laneBlocked.totalSec} s = ${(C.laneBlocked.shareOfActiveTime * 100).toFixed(2)} % of active time;  lock (aisle or forklift lock, making room, backoff): ${C.lock.totalSec} s = ${(C.lock.shareOfActiveTime * 100).toFixed(2)} %`);
  for (const [name, g] of [["lane-blocked", C.laneBlocked], ["lock", C.lock]]) {
    L.push("");
    L.push(`C-${name}. by location kind | leader activity`);
    L.push(table(["location kind / leader activity", "seconds"], Object.entries(g.secByKindAndLeader).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v])));
    L.push(table(["blocking mechanism (follower)", "seconds"], Object.entries(g.secByMechanism).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v])));
    const pk = (o, k) => o[k] || 0;
    L.push(table(["kind", "wait s", "passable: person (sim band)", "person+trolley (sim band)", "person (phys band)", "person+trolley (phys band)"],
      Object.keys(g.secByKind).map((k) => [k, g.secByKind[k], pk(g.passableSec.personSimBand, k), pk(g.passableSec.personTrolleySimBand, k), pk(g.passableSec.personPhysBand, k), pk(g.passableSec.personTrolleyPhysBand, k)])));
    L.push(table(["kind / free lateral width beside leader+trolley (sim band)", "seconds"], Object.entries(g.freeWidthHistogramSec).sort().map(([k, v]) => [k, v])));
    L.push(`  free width quantiles (m): p10 ${g.freeWidthQuantilesM.p10}, p50 ${g.freeWidthQuantilesM.p50}, p90 ${g.freeWidthQuantilesM.p90}; thresholds: person ${r3(PASS_PERSON)} m, person+trolley ${r3(PASS_TROLLEY)} m`);
    L.push(`  episodes: n=${g.episodes.n}, mean ${g.episodes.meanS} s, p50 ${g.episodes.p50}, p90 ${g.episodes.p90}, max ${g.episodes.max}; counts ${JSON.stringify(g.episodes.buckets)}; seconds ${JSON.stringify(g.episodes.secondsByBucket)}`);
  }
  L.push("");
  L.push("D. Trace anchors");
  L.push(`  first single-file moment: ${res.D.firstSingleFile ? `${res.D.firstSingleFile.desc} at t=${res.D.firstSingleFile.t}s` : "none in this run"}`);
  L.push(`  screenshot state (P1 wave 33168, stop 7): ${res.D.screenshot ? `t=${res.D.screenshot.t}s kind=${res.D.screenshot.kind} phase=${res.D.screenshot.phase} stops=${res.D.screenshot.stops}` : "not reached"}`);
  L.push(`  first single-file moment while P1 at stop 7: ${res.D.screenshotSingleFile ? `${res.D.screenshotSingleFile.desc} at t=${res.D.screenshotSingleFile.t}s` : "none"}`);
  L.push(`  first same-direction wait >= 10 s: ${res.D.longWait ? `t=${res.D.longWait.t}s ${res.D.longWait.f} behind ${res.D.longWait.leader} (${res.D.longWait.kind}; leader ${res.D.longWait.status}; ${res.D.longWait.mech})` : "none"}`);
  return L.join("\n");
}

// the screenshot window is always printed tick-by-tick; other windows honour --trace-stride
function traceStrideFor(win) {
  return /SCREENSHOT/.test(win.label) ? 1 : Math.max(1, Math.floor(Number(arg("trace-stride", 1))) || 1);
}

function renderTrace(win, stride = 1) {
  const out = [`# ${win.label}  (trigger tick ${win.trigTick}, window ${win.rows.length} ticks = ${(win.rows.length * FIXED_DT).toFixed(1)} s)`];
  out.push("# per picker: id phase kind | body x z heading(deg, world, +x=0 +z=90) | trolley x z heading(deg) [P=parked] | v m/s | cursor | blockedReason / mechanism");
  for (let ri = 0; ri < win.rows.length; ri++) {
    if (ri % stride !== 0) continue;
    const r = win.rows[ri];
    const cols = r.rows.map((p) => `${p.id} ${p.ph.slice(0, 6)} ${p.k.slice(0, 5)} | ${p.x.toFixed(2)} ${p.z.toFixed(2)} ${p.h.toFixed(0)} | ${p.tx.toFixed(2)} ${p.tz.toFixed(2)} ${p.th.toFixed(0)}${p.pk ? "P" : " "} | ${p.v.toFixed(2)} | s${p.sc} | ${p.why || "-"}${p.v < 0.15 && p.mech && !/no block/.test(p.mech) ? " <" + p.mech + ">" : ""}`);
    out.push(`t=${r.t.toFixed(2).padStart(8)}  ` + cols.join("  ||  "));
  }
  return out.join("\n");
}

// ------------------------------------------------------------------------------------------------ selftest / passivity
function selftest() {
  let fails = 0;
  const ck = (name, cond) => { if (!cond) { fails++; console.log("FAIL", name); } else console.log("ok  ", name); };
  const a = obb(0, 0, 0, 0.6, 0.33), b = obb(1.0, 0, 0, 0.6, 0.33);
  ck("rect-rect overlap depth 0.2", Math.abs(satPen(a, b) - 0.2) < 1e-9);
  ck("rect-rect separated", satPen(a, obb(1.3, 0, 0, 0.6, 0.33)) === 0);
  ck("rotated rect corner overlap", satPen(a, obb(0.9, 0.55, Math.PI / 4, 0.6, 0.33)) > 0);
  ck("rect-rect clearance 10 cm", Math.abs(obbGap(a, obb(1.3, 0, 0, 0.6, 0.33)) - 0.1) < 1e-9);
  ck("circle inside box", circleObbPen(0, 0, 0.28, a) > 0.28);
  ck("circle touching", Math.abs(circleObbPen(0.6 + 0.28 - 0.05, 0, 0.28, a) - 0.05) < 1e-9);
  ck("circle clear", circleObbPen(1.0, 0, 0.28, a) === 0);
  ck("forklift rect ahead-offset", Math.abs(corners(obb(0, 0, 0, FL_HL, FL_HW))[0][0] - FL_HL) < 1e-9);
  // cross-check against src helper (independent implementations must agree)
  let maxDiff = 0, n = 0;
  let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < 20000; i++) {
    const box = { x0: -1 + rnd(), x1: 1 + rnd(), z0: -0.7 + rnd() * 0.3, z1: 0.7 + rnd() * 0.3 };
    const x = (rnd() - 0.5) * 5, z = (rnd() - 0.5) * 3, h = (rnd() - 0.5) * 6.4;
    const mine = satPen(obb(x, z, h, T_HL, T_HW), aabbObb(box));
    const theirs = RC.obbAABBOverlap(x, z, h, T_HL, T_HW, box);
    maxDiff = Math.max(maxDiff, Math.abs(mine - theirs)); n++;
    const cm = circleObbPen(x, z, BODY_R, aabbObb(box)), ct = RC.circleAABBOverlap(x, z, BODY_R, box);
    const inside = x > box.x0 && x < box.x1 && z > box.z0 && z < box.z1; // src returns r for a centre inside the box; mine adds depth
    if (!inside) maxDiff = Math.max(maxDiff, Math.abs(cm - ct)); else if (!(cm >= ct)) maxDiff = Math.max(maxDiff, 1);
  }
  ck(`SAT/circle agree with rackClearance.js on ${n} random poses (max diff ${maxDiff.toExponential(2)})`, maxDiff < 1e-9);
  console.log(fails ? `${fails} FAILED` : "selftest passed");
  process.exit(fails ? 1 : 0);
}
function verifyPassive(data) {
  const cfg = { strategy: "RANDOM", pickers: 3, seed: 9173, hours: 0.5, packers: 4, forklifts: 2, realism: true };
  const plain = buildSim(cfg, data);
  const n = Math.round(cfg.hours * 3600 / FIXED_DT);
  for (let i = 0; i < n; i++) { plain.step(FIXED_DT); plain.traffic.verifyInvariants(); }
  const a = JSON.stringify(plain.getKpis());
  // instrumented run: reuse auditRun's own code path
  const captured = {};
  const origGet = WarehouseSim.prototype.getKpis;
  WarehouseSim.prototype.getKpis = function () { const k = origGet.call(this); captured.k = JSON.stringify(k); return k; };
  auditRun({ ...cfg, trace: false }, data);
  WarehouseSim.prototype.getKpis = origGet;
  const same = a === captured.k;
  console.log(`passivity: KPIs of ${cfg.hours} h instrumented run ${same ? "IDENTICAL to" : "DIFFER from"} un-instrumented run (${a.length} bytes)`);
  process.exit(same ? 0 : 1);
}

// ------------------------------------------------------------------------------------------------ matrix driver
function runMatrix(opts) {
  const strategies = String(arg("strategies", "CLASS-BASED,RANDOM")).split(",");
  const seeds = String(arg("seeds", "9173,1")).split(",").map(Number);
  const pickers = String(arg("pickerset", opts.pickerDefault || "3,6,8")).split(",").map(Number);
  const jobs = Number(arg("jobs", 4));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "trolley-audit-"));
  const list = [];
  for (const s of strategies) for (const seed of seeds) for (const p of pickers) list.push({ strategy: s, seed, pickers: p });
  const results = [];
  let next = 0, running = 0;
  return new Promise((resolve, reject) => {
    const launch = () => {
      while (running < jobs && next < list.length) {
        const j = list[next++];
        const out = path.join(tmp, `${j.strategy}_${j.pickers}_${j.seed}.json`);
        const isRef = j.strategy === "RANDOM" && j.pickers === 3 && j.seed === 9173;
        const args = [__filename, "--strategy", j.strategy, "--pickers", String(j.pickers), "--seed", String(j.seed), "--hours", String(opts.hours), "--out", out, "--quiet"];
        if (isRef && !opts.noTrace) args.push("--trace");
        running++;
        const ch = spawn(process.execPath, args, { stdio: ["ignore", "inherit", "inherit"] });
        ch.on("exit", (code) => {
          running--;
          if (code !== 0) return reject(new Error(`child failed for ${JSON.stringify(j)} (exit ${code})`));
          results.push(JSON.parse(fs.readFileSync(out, "utf8")));
          if (results.length === list.length) resolve(results); else launch();
        });
      }
    };
    launch();
  });
}
function summaryLine(r) {
  const s = r.A.sim, g = (k) => (s[k] ? `${s[k].ticks}/${s[k].worstCm}` : "0");
  const bi = r.B.inAisle, C = r.C, ln = C.laneBlocked;
  const tot = (o) => r3(Object.values(o).reduce((x, y) => x + y, 0));
  return [r.cfg.strategy, r.cfg.pickers, r.cfg.seed, g("trolley-rack:locs"), g("body-rack:locs"), g("trolley-rack:grid"), g("trolley-trolley"), g("trolley-body:other"), g("trolley-body:self"), g("body-body"), g("forklift-trolley"), g("forklift-body"),
    bi.count, `${bi.eventsWithSweptRackOverlap}/${bi.worstSweptPenCm}`, bi.eventsWithTrolleyThroughOwnBody, bi.eventsWithHeadingTeleport,
    C.totalSec, (C.shareOfActiveTime * 100).toFixed(2) + "%", ln.totalSec, (ln.shareOfActiveTime * 100).toFixed(2) + "%", `${ln.episodes.n} (p50 ${ln.episodes.p50}s, max ${ln.episodes.max}s)`,
    `${tot(ln.passableSec.personSimBand)}/${tot(ln.passableSec.personTrolleySimBand)}`];
}
const SUMMARY_HEAD = ["strategy", "P", "seed", "trolley-rack (locs)", "body-rack (locs)", "trolley-rack (grid)", "trolley-trolley", "trolley-body other", "trolley-body self", "body-body", "FL-trolley", "FL-body",
  "in-aisle reversals", "swept-overlap ev/worst cm", "ev thru own body", "ev w/ heading teleport", "all wait s", "all wait share", "lane-blocked s", "lane share", "lane episodes", "lane passable s (person / +trolley)"];

// ------------------------------------------------------------------------------------------------ main
function loadData() {
  const footwear = require("../data/footwear.json");
  const waves = require("../data/waves.json");
  let cad = null; try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }
  return { footwear, waves, cad };
}
// Regression gate (--gate): the classes that are already clean must stay clean, in the sim pose AND in the
// frames the renderer draws between ticks. Nobody's body, trolley or truck may be in another's in the sim pose either.
const GATED = ["trolley-rack:locs", "trolley-rack:grid", "body-rack:locs", "body-rack:grid"];
const FINDING_CLASSES = ["trolley-trolley", "trolley-body:other", "trolley-body:self", "body-body", "forklift-trolley", "forklift-body"];
function runGate(results) {
  const frames = [["sim", (r) => r.A.sim], ...ALPHAS.map((a) => [`render a=${a}`, (r) => r.A.rendered[a]])];
  const violations = [];
  const rows = [];
  let totalRev = 0;
  for (const r of results) {
    const tag = `${r.cfg.strategy} ${r.cfg.pickers}P seed ${r.cfg.seed}`;
    // a gate that saw nothing proves nothing
    if (!(r.time.pickerTicks > 5000 && r.A.renderVsSim.ticks > 5000)) violations.push(`${tag}: only ${r.time.pickerTicks} active picker-ticks sampled`);
    const cells = frames.map(([name, pick]) => {
      const st = pick(r);
      const n = GATED.reduce((acc, k) => acc + (st[k] ? st[k].ticks : 0), 0);
      for (const k of GATED) if (st[k] && st[k].ticks > 0) violations.push(`${tag}: ${k} in ${name}: ${st[k].ticks} picker-ticks, worst ${st[k].worstCm} cm`);
      return n;
    });
    for (const k of FINDING_CLASSES) if (r.A.sim[k] && r.A.sim[k].ticks > 0) violations.push(`${tag}: ${k}: ${r.A.sim[k].ticks} picker-ticks, worst ${r.A.sim[k].worstCm} cm`);
    // The rig (section E): the trolley stays where it is while the picker turns round, the picker stays at the bar, the
    // trolley turns no faster than it can be turned, and it never overlaps its own picker while the picker is in an aisle.
    const E = r.E;
    if (E.maxDispCm >= 1 || E.maxDhDeg >= 1) violations.push(`${tag}: a reversal moved the trolley ${E.maxDispCm} cm / ${E.maxDhDeg} deg`);
    if (E.notToggled) violations.push(`${tag}: ${E.notToggled} reversals ended in the same mode`);
    if (E.offOver1cm) violations.push(`${tag}: picker off the bar by > 1 cm in ${E.offOver1cm} ticks (max ${E.maxOffCm} cm)`);
    if (E.overTurn) violations.push(`${tag}: trolley turned > ${r3(T_TURN)} rad in one tick ${E.overTurn} times (max ${E.maxTurn})`);
    if (!E.heldTicks) violations.push(`${tag}: no held trolley seen: the check of the bar saw nothing`);
    const selfAisle = ((r.A.sim["trolley-body:self"] || {}).byKind || {}).aisle;
    if (selfAisle && selfAisle.ticks) violations.push(`${tag}: own-body overlap in aisles: ${selfAisle.ticks} ticks, worst ${selfAisle.worstCm} cm`);
    totalRev += E.reversals;
    rows.push([tag, r.time.pickerTicks, ...cells, `${E.reversals} / ${E.maxDispCm} cm / ${E.maxDhDeg} deg`, `${E.offOver1cm} / ${E.overTurn} (max ${E.maxTurn})`, selfAisle ? selfAisle.ticks : 0, FINDING_CLASSES.map((k) => `${k.replace("trolley-", "t-")}=${(r.A.sim[k] || { ticks: 0 }).ticks}`).join(" ")]);
  }
  if (!totalRev) violations.push("no in-aisle reversal in any run: the coupling checks saw nothing");
  console.log("Collision gate: trolley-rack and body-rack overlap ticks (locs and grid rack sets) must be 0 in the sim pose and in rendered frames, overlap of pickers, trolleys and trucks with each other in the sim pose;");
  console.log("coupling gate: every in-aisle reversal leaves the trolley within 1 cm / 1 deg, the picker stays at the bar (1 cm), the trolley turns at most 0.313 rad in a tick, no own-body overlap in aisles");
  console.log(table(["run", "picker-ticks", ...frames.map((f) => f[0]), "reversals / max disp / max dh", "off bar / over-turned", "self in aisle", "each other (sim pose ticks)"], rows));
  if (violations.length) { console.log(["", "GATE FAILED:", ...violations.map((v) => "  " + v)].join("\n")); return 1; }
  console.log(`\nGATE PASSED (${results.length} runs)`);
  return 0;
}

if (require.main === module) (async function main() {
  if (flag("gate")) {
    const results = await runMatrix({ hours: Math.max(0.05, Number(arg("hours", 4))), pickerDefault: "3,8", noTrace: true });
    results.sort((a, b) => a.cfg.strategy.localeCompare(b.cfg.strategy) || a.cfg.seed - b.cfg.seed || a.cfg.pickers - b.cfg.pickers);
    process.exit(runGate(results));
  }
  if (flag("selftest")) return selftest();
  const data = loadData();
  if (flag("verify-passive")) return verifyPassive(data);
  const hours = Math.max(0.05, Number(arg("hours", 4)));
  if (flag("matrix")) {
    const results = await runMatrix({ hours });
    results.sort((a, b) => a.cfg.strategy.localeCompare(b.cfg.strategy) || a.cfg.seed - b.cfg.seed || a.cfg.pickers - b.cfg.pickers);
    if (flag("json")) { console.log(JSON.stringify(results.map((r) => { const c = JSON.parse(JSON.stringify(r)); delete c.C.episodesFull; c.B.inAisle.events = c.B.inAisle.events.slice(0, 40); return c; }))); return; }
    const ref = results.find((r) => r.cfg.strategy === "RANDOM" && r.cfg.pickers === 3 && r.cfg.seed === 9173);
    if (ref) { console.log(renderText(ref)); for (const w of ref.D.windows) console.log("\n" + renderTrace(w, traceStrideFor(w))); }
    console.log("\n=== SUMMARY (cell = overlap ticks / worst cm) ===");
    console.log(table(SUMMARY_HEAD, results.map(summaryLine)));
    return;
  }
  const strategy = String(arg("strategy", "RANDOM")).toUpperCase();
  if (!data.footwear.strategies[strategy]) { console.error(`Unknown strategy "${strategy}". Available: ${Object.keys(data.footwear.strategies).join(", ")}`); process.exit(1); }
  const cfg = {
    strategy, pickers: clamp(Number(arg("pickers", 3)), 1, 8), packers: clamp(Number(arg("packers", 4)), 1, 8), forklifts: clamp(Number(arg("forklifts", 2)), 1, 2),
    seed: Number(arg("seed", 9173)), hours, realism: String(arg("realism", "on")).toLowerCase() !== "off", trace: flag("trace"),
    arm: arg("arm", null),
  };
  const t0 = Date.now();
  const res = auditRun(cfg, data);
  res.wallMs = Date.now() - t0;
  const outFile = arg("out", null);
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(res));
  if (flag("quiet")) return;
  if (flag("json")) { const c = JSON.parse(JSON.stringify(res)); delete c.C.episodesFull; console.log(JSON.stringify(c)); return; }
  console.log(renderText(res));
  console.log(`\nwall time ${res.wallMs} ms`);
  const traceFile = arg("trace-file", null);
  const blocks = res.D.windows.map((w) => renderTrace(w, traceStrideFor(w))).join("\n\n");
  if (traceFile) fs.writeFileSync(traceFile, blocks + "\n"); else if (blocks) console.log("\n" + blocks);
})().catch((e) => { console.error(e.stack || e.message); process.exit(1); });

module.exports = { emulateRender };
