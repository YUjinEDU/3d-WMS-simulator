"use strict";

// Two-body picker + trolley model (step 2.5b-1). The trolley has its own persistent pose (centre x, z and
// heading) carried from tick to tick on the picker's motion state; it is no longer recomputed from the
// picker's heading.
//
// Heading convention: the trolley heading points from its handle end to its nose. The picker always holds
// the handle end, so the heading is (close to) the bearing from the body centre to the trolley centre in
// both modes and does not flip when the picker changes grip.
//
// Coupling: the body centre and the trolley centre are COUPLING_LENGTH (1.02 m) apart whenever the trolley
// is held. Because the trolley's half-diagonal plus the body radius (0.685 + 0.28 = 0.965 m) is less than
// 1.02 m, a held trolley can never overlap its own picker, whatever the angle between them.
//   push  the trolley is ahead along the direction of travel. The bearing body->trolley turns towards the
//         body heading at most SWING_RATE (the trolley centre is swung round the picker at walking pace);
//         the body waits while the bearing lags its heading by more than PUSH_HOLD.
//   pull  the trolley is behind. It trails like a trailer on a 1.02 m bar: the centre moves only along the
//         bar towards the body, so it never moves further than the body in a tick.
// In both modes the trolley heading turns about the trolley's own centre (four swivel castors) towards the
// bar bearing, or in a picking aisle towards the aisle axis, at most TROLLEY_YAW_RATE.
//
// Mode rule (deterministic):
//   1. In a picking aisle, a goal more than 120 deg away from the trolley's side of the picker is a
//      reversal: the picker stops, turns its body in place (BODY_TURN_RATE), re-grips (REGRIP_S) and walks
//      on in the other mode. The trolley's pose does not change at all during the switch.
//   2. Pull exists only between such a reversal and the first place outside the aisle where the trolley can
//      be swung round: there the picker turns to face it, re-grips, and walks a circle round it while it
//      pivots on its own centre, until the trolley points along the next leg (push). Until such a swing is
//      clear the picker keeps walking straight on, away from the trolley.
//   3. Everywhere else the picker pushes.
// Every accepted pose, and the straight-line sweep of the coupled pose between ticks, is clear of the racks;
// if no candidate is clear the body waits and the trolley keeps its pose.

const RC = require("./rackClearance");

const L = RC.TROLLEY_OFFSET; // coupling length, same in push and pull (C: one handle, one grip distance)
const HL = RC.TROLLEY_HALF_L + RC.CLEARANCE_MARGIN;
const HW = RC.TROLLEY_HALF_W + RC.CLEARANCE_MARGIN;
const HALF_DIAG = Math.hypot(RC.TROLLEY_HALF_L, RC.TROLLEY_HALF_W); // 0.685 m
const TROLLEY_YAW_RATE = 2.4; // rad/s, C: same limit as an unloaded turn (movement/index.js)
const SWING_SPEED = 1.15; // m/s, C: trolley centre swung round the picker at no more than walking pace
const SWING_RATE = SWING_SPEED / L; // rad/s, about 1.13
const PUSH_HOLD = 0.25; // rad, C: the body waits while the trolley bearing lags its target by more
const CRAB_MAX = Math.PI / 2 + 0.05; // rad, C: four swivel castors: a pushed trolley can be crabbed sideways
const BODY_TURN_RATE = 2.4; // rad/s, C: body turn in place = unloaded turn (movement/index.js)
const REGRIP_S = 0.75; // s, C: let go of the handle, take it again behind/in front
const REVERSE_COS = -0.5; // goal more than 120 deg from the trolley side = turn back
const TURN_GOAL = 1.2; // m, C: a goal at least this far off the bar axis is a new route leg (a turn), nearer is a lane shift
const HELD_ESCAPE_S = 2.0; // s, C: held by its own trolley this long, the picker tries a turn, then the other grip
const LANE_TRIM = 0.3; // rad: a bar within this of the lane axis is trimmed onto it while walking
const BACK_SPEED = 0.5; // m/s, C: stepping backwards holding the handle (a slow, careful pace)
const SWEEP_SAMPLES = 4; // sub-samples of the coupled pose between ticks checked against the racks

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const q = (v) => Math.round(v * 1e10) / 1e10;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const toward = (a, target, max) => wrap(a + clamp(wrap(target - a), -max, max));

function make(x, z, heading, mode, man) {
  return { x: q(x), z: q(z), heading: q(wrap(heading)), parked: mode === "parked", mode, man: man || null };
}

function trolleyClear(x, z, h, racks) {
  return !racks.length || RC.trolleyRackOverlap(x, z, h, racks, HL, HW).pen === 0;
}
function bodyClear(x, z, racks) {
  return !racks.length || RC.bodyRackOverlap(x, z, racks).pen === 0;
}

// Coupled pose between two ticks at fraction s: body lerp, bar length lerp, bar bearing and trolley heading
// along the shortest arc. This is the path the sim checks and the renderer draws (renderPose.js).
function coupledAt(b0, t0, b1, t1, s) {
  const bx = b0.x + (b1.x - b0.x) * s;
  const bz = b0.z + (b1.z - b0.z) * s;
  const r0 = Math.hypot(t0.x - b0.x, t0.z - b0.z), r1 = Math.hypot(t1.x - b1.x, t1.z - b1.z);
  const p0 = Math.atan2(t0.z - b0.z, t0.x - b0.x), p1 = Math.atan2(t1.z - b1.z, t1.x - b1.x);
  const r = r0 + (r1 - r0) * s;
  const p = p0 + wrap(p1 - p0) * s;
  return { bx, bz, x: bx + r * Math.cos(p), z: bz + r * Math.sin(p), h: t0.heading + wrap(t1.heading - t0.heading) * s };
}

function sweepClear(b0, t0, b1, t1, racks) {
  if (!racks.length) return true;
  for (let k = 1; k < SWEEP_SAMPLES; k++) {
    const c = coupledAt(b0, t0, b1, t1, k / SWEEP_SAMPLES);
    if (!trolleyClear(c.x, c.z, c.h, racks)) return false;
  }
  return true;
}

function aisleAt(grid, x, z) {
  return grid.classify(x, z).kind === "aisle";
}
// Lane axis of the cell the body is in: corridors run along z, picking aisles along x; null elsewhere.
function laneAxis(grid, x, z) {
  const k = grid.classify(x, z).kind;
  return k === "corridor" ? Math.PI / 2 : k === "aisle" ? 0 : null;
}

// Heading the trolley steers to: the bar bearing, or in a picking aisle the aisle axis (aisles run along x).
function headingTarget(grid, x, z, bearing) {
  if (aisleAt(grid, x, z)) return Math.cos(bearing) >= 0 ? 0 : Math.PI;
  return bearing;
}

function ensure(state, x, z, seedHeading) {
  // end: which end the picker holds (+1 handle end, -1 nose end after re-taking a parked trolley from the
  // deep side); the trolley heading then steers to the bar bearing + PI. alt: swing the long way round.
  if (!state.tc) state.tc = { mode: "push", man: null, alt: 0, end: 1 };
  if (!state.trolley) {
    const h = state.heading ?? (Number.isFinite(seedHeading) ? seedHeading : 0);
    state.trolley = make(x + L * Math.cos(h), z + L * Math.sin(h), h, "push", null);
    state.prevTrolley = null;
  }
}

// Called once per routeStep before anything moves: the rollback point if WarehouseSim vetoes the step.
function save(state) {
  state.tsave = {
    trolley: state.trolley, prevTrolley: state.prevTrolley,
    tc: state.tc ? { ...state.tc, man: state.tc.man ? { ...state.tc.man } : null } : state.tc,
    park: state.park ? { ...state.park } : state.park,
  };
}
function rollback(state) {
  const s = state.tsave;
  if (!s) return;
  state.trolley = s.trolley;
  state.prevTrolley = s.prevTrolley;
  state.tc = s.tc;
  state.park = s.park;
  state.tsave = null;
}

function commit(state, next) {
  state.prevTrolley = state.trolley;
  state.trolley = next;
}

// Scripted tick (manoeuvre): the body stays at (x, z) or moves to (nx, nz) as given, the kernel is at rest.
function scripted(state, nx, nz, heading, next) {
  state.heading = q(wrap(heading));
  state.vx = 0;
  state.vz = 0;
  commit(state, next);
  return { nx: q(nx), nz: q(nz), travel: 0, heading: state.heading, ttc: Infinity, stoppedBehind: null, limiter: null, trolley: next };
}

// ---------------------------------------------------------------------------------------------- swing check
// Rigid rotation of picker + trolley about the trolley centre from bar bearing p0 by `delta` (signed).
function swingClear(cx, cz, p0, h0, delta, racks) {
  const n = Math.max(2, Math.ceil(Math.abs(delta) / 0.06));
  for (let k = 1; k <= n; k++) {
    const d = (delta * k) / n;
    const p = p0 + d;
    if (!trolleyClear(cx, cz, h0 + d, racks)) return false;
    if (!bodyClear(cx - L * Math.cos(p), cz - L * Math.sin(p), racks)) return false;
  }
  return true;
}

// Pivot point check for an aisle entry: picker at (x, z) on the aisle centre line turns its pushed trolley
// from either corridor direction (+z or -z) into the aisle (dir +1 = +x): every bar bearing on the way is clear.
function pivotClear(x, z, dir, racks) {
  if (!bodyClear(x, z, racks)) return false;
  const a1 = dir > 0 ? 0 : Math.PI;
  for (const a0 of [Math.PI / 2, -Math.PI / 2]) {
    const delta = wrap(a1 - a0);
    for (let k = 0; k <= 30; k++) {
      const p = a0 + (delta * k) / 30;
      if (!trolleyClear(x + L * Math.cos(p), z + L * Math.sin(p), p, racks)) return false;
    }
  }
  return true;
}

// Push direction after a pull-out: the axis direction (corridors and aisles run along x and z) closest to
// the way from the trolley to the goal.
function pushDirection(T, goal) {
  const vx = goal.x - T.x, vz = goal.z - T.z;
  if (Math.abs(vx) >= Math.abs(vz)) return vx >= 0 ? 0 : Math.PI;
  return vz >= 0 ? Math.PI / 2 : -Math.PI / 2;
}

// One tick of a planned push swing about the standing picker at (x, z): bar bearing turns by at most
// SWING_RATE*dt in direction m.dir, trolley heading follows the bar at TROLLEY_YAW_RATE. null if not clear.
function planPivotStep(state, x, z, T, m, dt, racks) {
  const p0 = Math.atan2(T.z - z, T.x - x);
  const d = m.dir * Math.min(m.rest, SWING_RATE * dt);
  const p = p0 + d;
  const tx = x + L * Math.cos(p), tz = z + L * Math.sin(p);
  const th = toward(T.heading, state.tc.end < 0 ? p + Math.PI : p, TROLLEY_YAW_RATE * dt);
  const next = make(tx, tz, th, "push", null);
  if (!trolleyClear(tx, tz, th, racks) || !sweepClear({ x, z }, T, { x, z }, next, racks)) return null;
  return { p, tx, tz, th, rest: m.rest - Math.abs(d) };
}
// Simulate a whole planned swing (every tick, as tickManoeuvre will run it): true if every pose is clear.
function pivotFeasible(state, x, z, delta, dt, racks) {
  let T = state.trolley;
  const m = { dir: Math.sign(delta), rest: Math.abs(delta) };
  for (let k = 0; k < 200 && m.rest > 1e-9; k++) {
    const s = planPivotStep(state, x, z, T, m, dt, racks);
    if (!s) return false;
    m.rest = s.rest;
    T = make(s.tx, s.tz, s.th, "push", null);
  }
  return m.rest <= 1e-9;
}

const axisSnap = (a) => Math.round(a / (Math.PI / 2)) * (Math.PI / 2);

// A push turn of the bar to direction D, planned whole from where the picker stands: the trolley swung about
// its own centre with the picker walking round it (swingClear), or about the picker (pivotFeasible); each the
// short way first. Returns the manoeuvre, or null if no turn is clear from here.
function planTurn(state, x, z, D, pickerFirst, dt, racks) {
  const T = state.trolley;
  const p0 = Math.atan2(T.z - z, T.x - x);
  const dd = wrap(D - p0);
  if (Math.abs(dd) < 1e-6) return null;
  const dirs = [dd, dd > 0 ? dd - 2 * Math.PI : dd + 2 * Math.PI];
  const own = () => {
    for (const d of dirs) if (swingClear(T.x, T.z, p0, T.heading, d, racks)) return { type: "swing", to: D, dir: Math.sign(d) };
    return null;
  };
  const piv = () => {
    for (const d of dirs) if (pivotFeasible(state, x, z, d, dt, racks)) return { type: "pivot", dir: Math.sign(d), rest: Math.abs(d) };
    return null;
  };
  return pickerFirst ? piv() || own() : own() || piv();
}

// ---------------------------------------------------------------------------------------------- manoeuvres
function tickManoeuvre(grid, state, x, z, dt, speed, racks) {
  const T = state.trolley;
  const m = state.tc.man;
  const bodyH = state.heading ?? 0;
  if (m.type === "reverse" || m.type === "regrip") {
    // Body turns in place, then re-grips. The trolley does not move.
    const h = toward(bodyH, m.hb, BODY_TURN_RATE * dt);
    if (Math.abs(wrap(m.hb - h)) < 1e-9) m.wait -= dt; // turned: re-grip time runs
    if (m.wait <= 1e-9) {
      state.tc.mode = m.to;
      state.tc.man = m.then || null;
      if (m.type === "regrip") { state.park = null; state.tc.end = m.end; }
    }
    const mode = state.tc.mode;
    return scripted(state, x, z, h, make(T.x, T.z, T.heading, mode, m.type));
  }
  if (m.type === "pivot") {
    // Planned push swing (beforeStep): the picker stands and swings the trolley round itself on the bar; the
    // trolley heading follows the bar on its castors; the body turns with the bar. Checked whole when planned.
    const s = planPivotStep(state, x, z, T, m, dt, racks);
    if (!s) {
      state.tc.man = null; // blocked after all (a pose changed): stop here, normal steering resumes
      return scripted(state, x, z, bodyH, make(T.x, T.z, T.heading, "push", null));
    }
    m.rest = s.rest;
    if (m.rest < 1e-9) state.tc.man = null;
    return scripted(state, x, z, toward(bodyH, s.p, BODY_TURN_RATE * dt), make(s.tx, s.tz, s.th, "push", "pivot"));
  }
  if (m.type === "swing") {
    // The picker walks round the trolley holding the handle; the trolley pivots on its own centre.
    const p0 = Math.atan2(T.z - z, T.x - x);
    const TAU = 2 * Math.PI;
    let rest = (((m.dir * (m.to - p0)) % TAU) + TAU) % TAU; // angle still to go in the swing direction
    if (rest > TAU - 1e-9) rest = 0;
    const rate = Math.min(TROLLEY_YAW_RATE, Math.max(0.3, speed) / L);
    const d = m.dir * Math.min(rest, rate * dt);
    const p = p0 + d;
    const bx = T.x - L * Math.cos(p), bz = T.z - L * Math.sin(p);
    const th = T.heading + d;
    if (!trolleyClear(T.x, T.z, th, racks) || !bodyClear(bx, bz, racks)) {
      state.tc.man = null; // blocked after all (should not happen: checked when started): stay, push from here
      return scripted(state, x, z, bodyH, make(T.x, T.z, T.heading, state.tc.mode, null));
    }
    if (rest - Math.abs(d) < 1e-9) state.tc.man = null;
    return scripted(state, bx, bz, p, make(T.x, T.z, th, "push", "swing"));
  }
  if (m.type === "place") {
    // Parking: turn the trolley into the aisle about the picker, then step sideways with it to the park
    // pose (swivel castors), then let go. m.h is the bar bearing into the aisle; the trolley heading is that
    // bearing, or its reverse when the picker holds the nose end.
    const p0 = Math.atan2(T.z - z, T.x - x);
    const thEnd = wrap(state.tc.end < 0 ? m.h + Math.PI : m.h);
    if (m.stage === 0) {
      const h = toward(bodyH, m.h, BODY_TURN_RATE * dt);
      const p = toward(p0, m.h, SWING_RATE * dt);
      const th = toward(T.heading, state.tc.end < 0 ? p + Math.PI : p, TROLLEY_YAW_RATE * dt); // follows the bar
      const tx = x + L * Math.cos(p), tz = z + L * Math.sin(p);
      const next = make(tx, tz, th, "push", "place");
      if (!trolleyClear(tx, tz, th, racks) || !sweepClear({ x, z }, T, { x, z }, next, racks)) {
        return scripted(state, x, z, h, make(T.x, T.z, T.heading, "push", "place"));
      }
      if (Math.abs(wrap(m.h - p)) < 1e-9 && Math.abs(wrap(thEnd - th)) < 1e-9 && Math.abs(wrap(m.h - h)) < 1e-9) m.stage = 1;
      return scripted(state, x, z, h, next);
    }
    const dx = m.gx - x, dz = m.gz - z, dist = Math.hypot(dx, dz);
    const step = Math.min(dist, Math.max(0.3, speed) * dt);
    const nx = dist > 1e-9 ? x + (dx / dist) * step : x, nz = dist > 1e-9 ? z + (dz / dist) * step : z;
    const tx = nx + L * Math.cos(m.h), tz = nz + L * Math.sin(m.h);
    if (!trolleyClear(tx, tz, thEnd, racks) || !bodyClear(nx, nz, racks)) {
      // Cannot slide it there: let go where it stands.
      state.tc.man = null;
      state.park.phase = "away";
      return scripted(state, x, z, m.h, make(T.x, T.z, T.heading, "parked", null));
    }
    const done = dist - step < 1e-9;
    if (done) {
      state.tc.man = null;
      state.park.phase = "away";
    }
    return scripted(state, nx, nz, m.h, make(tx, tz, thEnd, done ? "parked" : "push", "place"));
  }
  state.tc.man = null;
  return null;
}

function startManoeuvre(grid, state, x, z, man, dt, speed, racks) {
  state.tc.man = man;
  state.tc.held = 0;
  return tickManoeuvre(grid, state, x, z, dt, speed, racks);
}

// --------------------------------------------------------------------------------------- before the kernel
// Decide what this tick is. Returns { result } for a scripted tick, { goal } to override the kernel's goal,
// or null to let the kernel walk normally. `goal` is the effective goal routeStep computed.
function beforeStep(grid, state, x, z, goal, dt, speed, racks, opts = {}) {
  ensure(state, x, z);
  if (state.tc.man) {
    const r = tickManoeuvre(grid, state, x, z, dt, speed, racks);
    if (r) return { result: r };
  }
  const T = state.trolley;
  if (T.parked) return null;
  const gx = goal.x - x, gz = goal.z - z, gd = Math.hypot(gx, gz);
  const bx = T.x - x, bz = T.z - z, bd = Math.hypot(bx, bz) || 1;
  const cos = gd > 1e-9 ? (gx * bx + gz * bz) / (gd * bd) : 0;
  const inAisle = aisleAt(grid, x, z);
  const mode = state.tc.mode;
  const stuck = (state.tc.held || 0) >= HELD_ESCAPE_S;
  if (inAisle && gd > 0.35) {
    if (mode === "push" && cos < REVERSE_COS) {
      return { result: startManoeuvre(grid, state, x, z, { type: "reverse", to: "pull", hb: Math.atan2(gz, gx), wait: REGRIP_S }, dt, speed, racks) };
    }
    if (mode === "pull" && cos > -REVERSE_COS) {
      return { result: startManoeuvre(grid, state, x, z, { type: "reverse", to: "push", hb: Math.atan2(bz, bx), wait: REGRIP_S }, dt, speed, racks) };
    }
  }
  if (mode === "push" && !inAisle && !opts.rigid) {
    // Route-driven turns (the bar never chases the body heading). The bar direction changes only here:
    //   - a new leg: the goal lies TURN_GOAL or more off the bar axis (nearer is a lane shift: crab), or the
    //     trolley centre has reached the corner waypoint and the next leg (opts.next) turns, or routeStep
    //     says the picker stands at an aisle-entry pivot point (opts.entry);
    //   - goal behind the bar: turn round and pull (as in an aisle);
    //   - 90 deg: swing the trolley about its own centre (the picker walks round it) or about the picker,
    //     whichever is clear (about the picker first at an aisle entry: pivotX is checked for that). Neither
    //     clear: walk on, crabbing, and try again on the next tick.
    const p0 = Math.atan2(bz, bx);
    const ux = Math.cos(p0), uz = Math.sin(p0);
    const off = Math.abs(gx * -uz + gz * ux), ahead = gx * ux + gz * uz;
    let aim = null;
    if (gd > 0.35 && (off >= TURN_GOAL || ahead < -TURN_GOAL || opts.entry || stuck)) aim = Math.atan2(gz, gx);
    const n = opts.next;
    if (n && (goal.x - T.x) * ux + (goal.z - T.z) * uz < 0.1 && Math.hypot(n.x - goal.x, n.z - goal.z) > 0.3) {
      // A 90 deg corner turns once the trolley is on it; a U-turn leg is pushed on to its waypoint first.
      const leg = Math.atan2(n.z - goal.z, n.x - goal.x);
      if (Math.abs(wrap(axisSnap(leg) - p0)) < 2.4) aim = leg;
    }
    if (aim !== null) {
      const D = wrap(axisSnap(aim));
      const dd = wrap(D - p0);
      if (Math.abs(dd) > 2.4) {
        return { result: startManoeuvre(grid, state, x, z, { type: "reverse", to: "pull", hb: aim, wait: REGRIP_S }, dt, speed, racks) };
      }
      if (Math.abs(dd) > 0.3) {
        const man = planTurn(state, x, z, D, Boolean(opts.entry) || aisleAt(grid, goal.x, goal.z), dt, racks);
        if (man) return { result: startManoeuvre(grid, state, x, z, man, dt, speed, racks) };
      }
    }
    if (stuck && gd > 0.35) {
      // Held for HELD_ESCAPE_S and no turn is clear: change grip, turn round and pull towards the goal.
      return { result: startManoeuvre(grid, state, x, z, { type: "reverse", to: "pull", hb: Math.atan2(gz, gx), wait: REGRIP_S }, dt, speed, racks) };
    }
  }
  if (mode === "pull" && stuck && gd > 0.35) {
    return { result: startManoeuvre(grid, state, x, z, { type: "reverse", to: "push", hb: Math.atan2(bz, bx), wait: REGRIP_S }, dt, speed, racks) };
  }
  if (mode === "pull" && !inAisle) {
    if (!aisleAt(grid, T.x, T.z)) {
      // Swing round to push once it is clear: turn to face the trolley, re-grip, walk round it.
      const p0 = Math.atan2(bz, bx);
      const to = pushDirection(T, goal);
      const delta = wrap(to - p0);
      const opts = Math.abs(delta) < 1e-6 ? [0] : [delta, delta > 0 ? delta - 2 * Math.PI : delta + 2 * Math.PI];
      for (const d of opts) {
        if (d === 0 || swingClear(T.x, T.z, p0, T.heading, d, racks)) {
          const then = d === 0 ? null : { type: "swing", to, dir: Math.sign(d) };
          return { result: startManoeuvre(grid, state, x, z, { type: "reverse", to: "push", hb: p0, wait: REGRIP_S, then }, dt, speed, racks) };
        }
      }
    }
    // Trolley still in the aisle: walk straight on, away from it, until it is out. Out of the aisle but the
    // swing is not clear yet: walk on towards the goal, the trolley trailing.
    if (aisleAt(grid, T.x, T.z)) return { goal: { x: x - (bx / bd) * 1.0, z: z - (bz / bd) * 1.0, stopIndex: -1 }, straight: true };
    return null;
  }
  return null;
}

// ---------------------------------------------------------------------------------------- after the kernel
// Couple the trolley to the body step the kernel proposes; returns the (possibly held) body position.
function afterStep(grid, state, x, z, result, dt, racks, opts = {}) {
  ensure(state, x, z);
  const T = state.trolley;
  if (T.parked) {
    commit(state, make(T.x, T.z, T.heading, "parked", null));
    result.trolley = state.trolley;
    return result;
  }
  const mode = state.tc.mode;
  const b0 = { x, z };
  const bp = { x: result.nx, z: result.nz };
  const hb = result.heading;
  const p0 = Math.atan2(T.z - z, T.x - x);
  const cands = [];
  if (mode === "push") {
    // The bar keeps its bearing (turns are manoeuvres, beforeStep); walking, it is only trimmed onto the
    // lane axis when within LANE_TRIM of it. The trolley translates with the body on its castors, sideways
    // too (a lane shift, a step into a pocket). Waiting (opts.rigid): no trim.
    let p1 = p0;
    const axis = opts.rigid ? null : laneAxis(grid, x, z);
    if (axis !== null) {
      const a = Math.cos(p0 - axis) >= 0 ? axis : wrap(axis + Math.PI);
      const diff = wrap(a - p0);
      if (Math.abs(diff) <= LANE_TRIM) p1 = wrap(p0 + clamp(diff, -SWING_RATE * dt, SWING_RATE * dt));
    }
    if (Math.abs(wrap(hb - p1)) <= CRAB_MAX || opts.rigid) cands.push([bp, p1]);
    if (p1 !== p0 && (Math.abs(wrap(hb - p0)) <= CRAB_MAX || opts.rigid)) cands.push([bp, p0]);
    // Blocked sideways: push straight on along the bar by the part of the step that goes that way, or step
    // back holding the handle so the trolley rolls straight out along the bar (nose in an aisle mouth).
    const along = (bp.x - b0.x) * Math.cos(p0) + (bp.z - b0.z) * Math.sin(p0);
    if (along > 1e-6) cands.push([{ x: b0.x + along * Math.cos(p0), z: b0.z + along * Math.sin(p0), straight: true }, p0]);
    if (along < -1e-6) {
      const back = Math.min(-along, BACK_SPEED * dt);
      cands.push([{ x: b0.x - back * Math.cos(p0), z: b0.z - back * Math.sin(p0), straight: true }, p0]);
    }
    if (p1 !== p0) cands.push([b0, p1]);
    cands.push([b0, p0]);
  } else {
    const dx = T.x - bp.x, dz = T.z - bp.z;
    cands.push([bp, Math.hypot(dx, dz) > 1e-9 ? Math.atan2(dz, dx) : p0]);
    cands.push([b0, p0]);
  }
  let chosen = null;
  for (const [b, p] of cands) {
    const tx = b.x + L * Math.cos(p), tz = b.z + L * Math.sin(p);
    const target = headingTarget(grid, tx, tz, state.tc.end < 0 ? p + Math.PI : p);
    for (const th of [toward(T.heading, target, TROLLEY_YAW_RATE * dt), T.heading]) {
      const next = make(tx, tz, th, mode, null);
      if (trolleyClear(tx, tz, th, racks) && sweepClear(b0, T, b, next, racks)) { chosen = { b, next }; break; }
    }
    if (chosen) break;
  }
  if (!chosen) chosen = { b: b0, next: make(T.x, T.z, T.heading, mode, null) }; // previous pose: always clear
  if (chosen.b.straight) {
    const ph = Math.atan2(chosen.next.z - chosen.b.z, chosen.next.x - chosen.b.x);
    result.heading = state.heading = q(toward(result.heading, ph, BODY_TURN_RATE * dt));
    state.vx = q((chosen.b.x - x) / dt);
    state.vz = q((chosen.b.z - z) / dt);
  }
  if (chosen.b === b0 && Math.hypot(bp.x - b0.x, bp.z - b0.z) > 1e-4) {
    state.vx = 0;
    state.vz = 0;
    result.held = true;
    result.limiter = result.limiter || "own trolley"; // a named stop (WarehouseSim.noteMotionStop)
    state.tc.held = (state.tc.held || 0) + dt;
  } else if (Math.hypot(chosen.b.x - x, chosen.b.z - z) > 0.01 * dt) {
    state.tc.held = 0;
  }
  result.nx = chosen.b.x;
  result.nz = chosen.b.z;
  result.travel = Math.hypot(result.nx - x, result.nz - z);
  commit(state, chosen.next);
  result.trolley = state.trolley;
  return result;
}

// ------------------------------------------------------------------------------------------------- parking
// Start parking: the picker stands at the aisle-entry pivot point. Turn the trolley into the aisle, slide it
// sideways with the picker to the park pose, let go.
function startPark(grid, state, x, z, park, dt, speed, racks) {
  ensure(state, x, z);
  return startManoeuvre(grid, state, x, z, { type: "place", stage: 0, h: park.heading, gx: park.gx, gz: park.gz }, dt, speed, racks);
}
// Grip point to take the parked trolley again: the end nearer the picker, on the trolley axis, 1.02 m from its
// centre. Returns { x, z, end } (end +1 = handle end, -1 = nose end).
function gripPoint(T, x, z) {
  const ux = Math.cos(T.heading), uz = Math.sin(T.heading);
  const end = (x - T.x) * ux + (z - T.z) * uz > 0 ? -1 : 1;
  return { x: T.x - end * L * ux, z: T.z - end * L * uz, end };
}
// Take the parked trolley again at that grip point. At the handle end the picker came back past it, so it
// turns its back to the trolley and pulls it out; at the nose end the trolley is between the picker and the
// way out, so the picker faces it and pushes it out.
function startRegrip(grid, state, x, z, dt, speed, racks) {
  const T = state.trolley;
  const g = gripPoint(T, x, z);
  const toT = Math.atan2(T.z - z, T.x - x);
  const pull = g.end > 0;
  state.tc.mode = "parked";
  return startManoeuvre(grid, state, x, z, { type: "regrip", to: pull ? "pull" : "push", end: g.end, hb: pull ? toT + Math.PI : toT, wait: REGRIP_S }, dt, speed, racks);
}

// WarehouseSim refused the body step (cell lock, queue): the trolley stays with the body.
function reject(state) {
  rollback(state);
}

module.exports = {
  COUPLING_LENGTH: L,
  TROLLEY_YAW_RATE,
  SWING_SPEED,
  SWING_RATE,
  PUSH_HOLD,
  BODY_TURN_RATE,
  REGRIP_S,
  TURN_GOAL,
  HELD_ESCAPE_S,
  BACK_SPEED,
  HALF_DIAG,
  coupledAt,
  ensure,
  save,
  reject,
  beforeStep,
  afterStep,
  startPark,
  startRegrip,
  gripPoint,
  trolleyClear,
  bodyClear,
  swingClear,
  pivotClear,
};
