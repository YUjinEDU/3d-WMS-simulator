// Movement liveness and visibility watch, shared by scripts/test_unit_conservation.js (G1, G1b) and
// scripts/test_liveness.js (all checks). Observation only: reads sim state after each tick.
//
//   G1   gridlock: no picker or forklift made route progress for gridlockSec while one of them was in a
//        motion phase. Route progress is a change of phase, waypoint, stop or return step (pickers) or of
//        phase, path index or task count (forklifts); position alone does not count, so an agent orbiting a
//        waypoint is caught too.
//   G1b  picker stall: one active picker in a motion phase without route progress for gridlockSec.
//   G1f  forklift stall: one forklift outside idle / lift / charging without route progress for
//        gridlockSec (wait phases included, so a hang moved into a named wait is still a stall).
//   LO   long occupancy wait (not a finding): an agent gridlockSec without route progress whose wait is,
//        now, a wait for an aisle in which a picker is working (that picker made pick progress within the
//        last OCCUPANCY_PICK_SEC: advanced its route (new waypoint or stop), or was picking (phase transfer,
//        for at most the drawn pick duration + TRANSFER_SLACK; one realism pick can last over 120 s)),
//        while itself queued for that aisle (picker: a member of its pickerQueue, i.e. the head or behind
//        it in arrival order; forklift: registered as its waiter) and blocked (waitState.blockedBy) by that
//        working picker or, for a picker, by a queue member ahead of it or the aisle's waiting forklift.
//        Ticks spent in such a wait do not count towards G1b / G1f: a stall is gridlockSec of waiting that is
//        not a long-occupancy wait (an LO episode whose remaining stall time reaches gridlockSec becomes one).
//   O    overtake: a picker enters aisle X while a picker that queued for X earlier still waits for it (also
//        after a lapse from the queue; rule F, TrafficGrid; w.overtakes, w.overtakeExamples). The foot-only
//        return walk to staging is not counted: WarehouseSim lets it into aisle cells without rule F.
//   W    silent stop: an agent in a motion or wait phase that neither moves nor turns and reports no
//        blockedReason for longer than silentSec. Every wait must name what it waits for.
//   L    forklift aisle lock: a forklift whose body is inside aisle X holds X's lock (aisle.forklift === its
//        id), on every tick, idle or not. "Inside" = one of three points on the body axis, 1.0 m behind,
//        0.225 m and 1.45 m ahead of the reference point (rear, box centre, near the fork tips; about 0.3 m
//        inside each end of the 3.05 m body), is classified into the aisle.
//   V    forklift against forklift: the two 1.0 x 3.05 m footprints never overlap.
//
// Pickers watched: the first pickerCount, plus any picker beyond it that is still active (taken off shift
// while out on a trip: it must finish or hand back its trip, see WarehouseSim.setPickerCount).
const MOTION_PHASES = new Set(["travel", "to_staging", "queue_unload", "to_pickup", "to_drop", "to_charger", "to_home"]);
const PICKER_MOVE = new Set(["travel", "to_staging", "queue_unload"]);
const FORKLIFT_WAIT = new Set(["to_pickup", "wait_aisle", "to_drop", "to_charger", "to_home"]);
const FORKLIFT_EXEMPT = new Set(["idle", "lift", "charging"]);
const progressKey = (a) => ("stopCursor" in a
  ? `${a.phase}|${a.step}|${a.stopCursor}|${a.returnStep}`
  : `${a.phase}|${a.pathIdx}|${a.tasks ? a.tasks.length : 0}`);

// Order-picker footprint (src/core/footwear/assets/vehicles.js): width 1.0 m, power unit 1.30 m behind and
// fork tips 1.75 m ahead of the reference point; world forward = (cos(-heading), sin(-heading)).
const FL_HALF_L = 1.525, FL_HALF_W = 0.5, FL_CENTRE = 0.225;
function forkliftBox(fl) {
  const h = -fl.heading, c = Math.cos(h), s = Math.sin(h);
  return { x: fl.x + FL_CENTRE * c, z: fl.z + FL_CENTRE * s, c, s, hl: FL_HALF_L, hw: FL_HALF_W };
}
// Separating-axis penetration depth of two oriented rectangles (0 when they do not overlap).
function overlapDepth(A, B) {
  const dx = B.x - A.x, dz = B.z - A.z;
  let min = Infinity;
  for (const [ax, az] of [[A.c, A.s], [-A.s, A.c], [B.c, B.s], [-B.s, B.c]]) {
    const rA = A.hl * Math.abs(A.c * ax + A.s * az) + A.hw * Math.abs(-A.s * ax + A.c * az);
    const rB = B.hl * Math.abs(B.c * ax + B.s * az) + B.hw * Math.abs(-B.s * ax + B.c * az);
    const pen = rA + rB - Math.abs(dx * ax + dz * az);
    if (pen <= 0) return 0;
    min = Math.min(min, pen);
  }
  return min;
}
function forkliftAisles(grid, fl) {
  const h = -fl.heading, cs = Math.cos(h), sn = Math.sin(h), out = new Set();
  for (const k of [-1.0, 0.225, 1.45]) {
    const c = grid.classify(fl.x + k * cs, fl.z + k * sn);
    if (c.kind === "aisle") out.add(c.aisleId);
  }
  return out;
}

const OCCUPANCY_PICK_SEC = 120;
// A pick in course counts as pick progress for at most its drawn duration (p.pickDuration, set when the
// transfer starts) plus this slack, so an occupant hung in transfer stops excusing its waiters.
const TRANSFER_SLACK = 2;

// Is agent a, now, in a long-occupancy wait? Its recorded blocker (waitState.blockedBy) must be a picker
// working in the aisle a is queued for, or (pickers) a member of that aisle's queue ahead of a, or the
// aisle's waiting forklift, while some occupant is working; or, for a picker inside an aisle, a working
// occupant of that aisle ahead of it. Returns { aisle, occupant } or null.
function occupancyWait(sim, a, t, lastPickAt) {
  const T = sim.traffic;
  const ws = T.waitState.get(a.id);
  const blocker = ws && ws.blockedBy;
  if (!blocker) return null;
  let aid = null, ahead = [];
  const working = (pid) => pid !== a.id && t - (lastPickAt.get(pid) ?? -Infinity) <= OCCUPANCY_PICK_SEC;
  if ("stopCursor" in a) {
    // Inside an aisle, held behind a working occupant of it (a traverse platoon in arrival order).
    for (const [id, ai] of T.aisles) {
      if (ai.pickers.has(a.id)) return ai.pickers.has(blocker) && working(blocker) ? { aisle: id, occupant: blocker } : null;
    }
    aid = T.agentQueuedAisle.get(a.id) || null;
    const q = aid ? T.aisles.get(aid).pickerQueue : [];
    const i = q.indexOf(a.id);
    if (i < 0) return null;
    ahead = q.slice(0, i);
  } else {
    for (const [id, ai] of T.aisles) if (ai.forkliftWaiters.has(a.id)) { aid = id; break; }
  }
  if (!aid) return null;
  const aisle = T.aisles.get(aid);
  if (aisle.pickers.has(blocker)) return working(blocker) ? { aisle: aid, occupant: blocker } : null;
  // A forklift registered as the aisle's waiter goes in before any queued picker (TrafficGrid: no picker
  // enters an aisle a forklift waits for), so for a picker it is ahead in the order too.
  if (!ahead.includes(blocker) && !("stopCursor" in a && aisle.forkliftWaiters.has(blocker))) return null;
  for (const pid of aisle.pickers) if (working(pid)) return { aisle: aid, occupant: pid };
  return null;
}

const samePose = (u, v) => u === v || (u !== u && v !== v);
const watchedPickers = (sim) => sim.pickers.filter((p, i) => i < sim.pickerCount || p.active);

function createMovementWatch({ gridlockSec = 600, silentSec = Infinity, checkLocks = false, checkForkliftGap = false } = {}) {
  const w = {
    pos: new Map(), lastMoveAt: 0, g1: null, stalls: new Map(), episodes: [],
    flStalls: new Map(), forkliftEpisodes: [],
    occupancyEpisodes: [], lastPickAt: new Map(), lastStop: new Map(), keyAt: new Map(), prevT: null,
    queueJoin: new Map(), inAisle: new Map(), overtakes: 0, overtakeExamples: [],
    silent: new Map(), silentEpisodes: [], silentMax: 0, silentHist: new Map(),
    lockViolations: [], lockViolationTicks: 0, gapViolations: [], gapViolationTicks: 0,
  };

  // A reset() restarts the gridlock clock (simTime goes back to 0); per-agent stall records are kept, their
  // keys change with the new phases.
  w.restart = (sim) => {
    w.pos.clear(); w.lastMoveAt = sim.simTime; w.silent.clear(); w.prevT = null; w.queueJoin.clear(); w.inAisle = new Map();
  };

  // Two clocks per agent since its last route progress: the total, and the stall time = total minus the
  // ticks spent in a long-occupancy wait. A stall (G1b / G1f) is gridlockSec of stall time; a wait that has
  // gone gridlockSec in all and is an occupancy wait now is listed as LO. An LO episode whose stall time
  // later reaches gridlockSec ends and becomes a stall.
  function trackStall(sim, map, a, t, inScope, out, dt, key) {
    let st = map.get(a.id);
    if (!st) { st = { key: null, lastAt: t, stallSec: 0, current: null, episodes: [], occWith: null }; map.set(a.id, st); }
    if (key !== st.key) {
      st.key = key; st.lastAt = t; st.stallSec = 0; st.occWith = null;
      if (st.current) { st.current.end = t; st.current = null; }
      return;
    }
    const occ = inScope ? occupancyWait(sim, a, t, w.lastPickAt) : null;
    if (occ) st.occWith = occ; else st.stallSec += dt;
    if (!inScope) return;
    const ep = (kind, at, extra) => ({ agent: a.id, at, end: null, reason: a.blockedReason || a.phase, kind, phase: a.phase, ...extra });
    if (!st.current) {
      if (st.stallSec >= gridlockSec) {
        st.current = ep("stall", st.lastAt, {});
        st.episodes.push(st.current); out.push(st.current);
      } else if (occ && t - st.lastAt >= gridlockSec) {
        st.current = ep("occupancy", st.lastAt, { aisle: occ.aisle, occupant: occ.occupant });
        st.episodes.push(st.current); w.occupancyEpisodes.push(st.current);
      }
    } else if (st.current.kind === "occupancy" && st.stallSec >= gridlockSec) {
      st.current.end = t;
      st.current = ep("stall", st.lastAt, { after: "long occupancy" });
      st.episodes.push(st.current); out.push(st.current);
    }
  }

  function trackSilent(a, t, inScope, dt) {
    // Still = the pose is the one of the previous tick. Compared as numbers, not as a "x|z|heading" string:
    // the same outcome (number strings are equal exactly when the numbers are ===, -0 and 0 alike, or both
    // NaN), without formatting three numbers per agent per tick.
    let s = w.silent.get(a.id);
    if (!s) { s = { x: a.x, z: a.z, h: a.heading, run: 0 }; w.silent.set(a.id, s); }
    const still = samePose(a.x, s.x) && samePose(a.z, s.z) && samePose(a.heading, s.h);
    s.x = a.x; s.z = a.z; s.h = a.heading;
    if (inScope && still && !a.blockedReason) {
      s.run += dt;
      if (s.run > w.silentMax) w.silentMax = s.run;
      if (s.run > silentSec && !s.flagged) {
        s.flagged = { agent: a.id, at: t - s.run, phase: a.phase, x: a.x, z: a.z };
        w.silentEpisodes.push(s.flagged);
      }
    } else {
      if (s.run > 0) {
        const b = Math.min(60, Math.ceil(s.run));
        w.silentHist.set(b, (w.silentHist.get(b) || 0) + 1);
      }
      s.run = 0; s.flagged = null;
    }
  }

  // Overtake (O): a picker enters aisle X (appears in X.pickers) while another picker that joined X's queue
  // before the entrant did still waits for X (an entrant never queued joins now). A join time is kept
  // through a queue lapse while that picker's current waypoint is still in X and it has not entered, so a
  // waiter that lost its place (lapsed) and was passed counts too. Rule F makes this impossible for
  // trolley pickers. Exempt: the foot-only return walk to staging (WarehouseSim, tryStepPicker with
  // hasTrolley false), which enters aisle cells without the rule F check: a known gap outside movement/.
  // w.queueJoin: aisle id -> (picker id -> sim time it joined that aisle's queue), each inner map in insertion
  // order (the order the checks below and the examples list see, as one flat map filtered by aisle would give).
  function trackOvertakes(sim, t) {
    const T = sim.traffic;
    const byId = new Map(sim.pickers.map((p) => [p.id, p]));
    const headingFor = (p) => {
      const wp = p && p.waypoints && p.waypoints[p.step];
      return wp ? T.classify(wp.x, wp.z).aisleId || null : null;
    };
    const nowIn = new Map();
    for (const [aid, aisle] of T.aisles) {
      if (!aisle.pickers.size) continue;
      const joins = w.queueJoin.get(aid);
      for (const pid of aisle.pickers) {
        nowIn.set(pid, aid);
        const p = byId.get(pid);
        if (w.inAisle.get(pid) === aid || (p && p.phase === "to_staging")) continue;
        if (!joins) continue;
        const joinedAt = joins.get(pid) ?? t;
        for (const [m, mj] of joins) {
          if (m === pid || aisle.pickers.has(m) || !(mj < joinedAt)) continue;
          w.overtakes++;
          if (w.overtakeExamples.length < 20) w.overtakeExamples.push({ t, aisle: aid, entrant: pid, overtaken: m, waitingSince: mj, queued: aisle.pickerQueue.includes(m) });
        }
      }
    }
    w.inAisle = nowIn;
    for (const [aid, aisle] of T.aisles) {
      if (!aisle.pickerQueue.length) continue;
      let joins = w.queueJoin.get(aid);
      if (!joins) { joins = new Map(); w.queueJoin.set(aid, joins); }
      for (const m of aisle.pickerQueue) if (!joins.has(m)) joins.set(m, t);
    }
    for (const [aid, joins] of w.queueJoin) {
      const aisle = T.aisles.get(aid);
      if (!aisle) { w.queueJoin.delete(aid); continue; } // aisle records are rebuilt on demand after a reset
      for (const m of [...joins.keys()]) {
        if (aisle.pickerQueue.includes(m)) continue;
        if (!aisle.pickers.has(m) && headingFor(byId.get(m)) === aid) continue;
        joins.delete(m);
      }
      if (!joins.size) w.queueJoin.delete(aid);
    }
  }

  w.tick = (sim, dtArg) => {
    const t = sim.simTime;
    // Time since the previous observed tick (callers pass FIXED_DT; derived here so a missing argument
    // cannot turn the stall clock into NaN).
    const dt = w.prevT === null || t < w.prevT ? (Number(dtArg) || 0) : t - w.prevT;
    w.prevT = t;
    const pickers = watchedPickers(sim);
    const watchedIds = new Set(pickers.map((p) => p.id));
    const agents = [...pickers, ...sim.forklifts];
    // progressKey once per agent per tick (nothing below changes an agent): the movement check, the pick
    // clock and trackStall read the same key.
    const keys = new Map();
    const keyOf = (a) => { let k = keys.get(a); if (k === undefined) { k = progressKey(a); keys.set(a, k); } return k; };
    let moved = false, inMotion = false;
    for (const a of agents) {
      const key = keyOf(a);
      if (w.pos.get(a.id) !== key) { w.pos.set(a.id, key); moved = true; }
      if (MOTION_PHASES.has(a.phase)) inMotion = true;
    }
    // A picker taken off shift and back at staging restarts its clock when it comes back.
    for (const [id, st] of w.stalls) {
      if (watchedIds.has(id)) continue;
      if (st.current) st.current.end = t;
      w.stalls.delete(id);
    }
    for (const p of sim.pickers) {
      const k = keyOf(p);
      if (w.lastStop.get(p.id) !== k) { w.lastStop.set(p.id, k); w.keyAt.set(p.id, t); w.lastPickAt.set(p.id, t); }
      else if (p.phase === "transfer" && t - w.keyAt.get(p.id) <= (p.pickDuration || 0) + TRANSFER_SLACK) w.lastPickAt.set(p.id, t);
    }
    trackOvertakes(sim, t);
    for (const p of pickers) {
      trackStall(sim, w.stalls, p, t, MOTION_PHASES.has(p.phase), w.episodes, dt, keyOf(p));
      trackSilent(p, t, p.active && PICKER_MOVE.has(p.phase), dt);
    }
    for (const fl of sim.forklifts) {
      trackStall(sim, w.flStalls, fl, t, !FORKLIFT_EXEMPT.has(fl.phase), w.forkliftEpisodes, dt, keyOf(fl));
      trackSilent(fl, t, FORKLIFT_WAIT.has(fl.phase), dt);
    }
    if (moved) {
      w.lastMoveAt = t;
      if (w.g1 && w.g1.recoveredAt === null) w.g1.recoveredAt = t;
    }
    if (!w.g1 && inMotion && t - w.lastMoveAt >= gridlockSec) {
      w.g1 = {
        at: w.lastMoveAt, detectedAt: t, recoveredAt: null,
        agents: agents.map((a) => `${a.id}:${a.phase}${a.blockedReason ? `(${a.blockedReason})` : ""}`),
      };
    }
    if (checkLocks) {
      let bad = false;
      for (const fl of sim.forklifts) {
        for (const aid of forkliftAisles(sim.traffic, fl)) {
          const a = sim.traffic.aisles.get(aid);
          if (a && a.forklift === fl.id) continue;
          bad = true;
          if (w.lockViolations.length < 20) {
            w.lockViolations.push({ t, fl: fl.id, phase: fl.phase, aisle: aid, holder: a ? a.forklift : null, pickers: a ? [...a.pickers] : [] });
          }
        }
      }
      if (bad) w.lockViolationTicks++;
    }
    if (checkForkliftGap && sim.forklifts.length > 1) {
      const d = overlapDepth(forkliftBox(sim.forklifts[0]), forkliftBox(sim.forklifts[1]));
      if (d > 0) {
        w.gapViolationTicks++;
        if (w.gapViolations.length < 20) {
          w.gapViolations.push({ t, depth: +d.toFixed(3), a: `${sim.forklifts[0].phase}@${sim.forklifts[0].x.toFixed(1)},${sim.forklifts[0].z.toFixed(1)}`, b: `${sim.forklifts[1].phase}@${sim.forklifts[1].x.toFixed(1)},${sim.forklifts[1].z.toFixed(1)}` });
        }
      }
    }
  };
  return w;
}

module.exports = { createMovementWatch, OCCUPANCY_PICK_SEC, TRANSFER_SLACK, MOTION_PHASES, progressKey, forkliftBox, overlapDepth, forkliftAisles };
