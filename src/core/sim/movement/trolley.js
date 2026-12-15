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
const CRAB_MAX = Math.PI / 3; // rad, C: largest angle between walking direction and bar while crabbing sideways
const BODY_TURN_RATE = 2.4; // rad/s, C: body turn in place = unloaded turn (movement/index.js)
const REGRIP_S = 0.75; // s, C: let go of the handle, take it again behind/in front
const REVERSE_COS = -0.5; // goal more than 120 deg from the trolley side = turn back
const BACK_SPEED = 0.5; // m/s, C: stepping backwards holding the handle (a slow, careful pace)
const CRAB_SPEED = 0.5; // m/s, C: side-step with the trolley on its castors (as BACK_SPEED)
const CRAB_REACH = 0.8; // m, C: side-steps only for the last stretch to the aisle-entry pivot point
const WEDGE_S = 3; // s, C: no headway (0.3 m) for this long while trying to walk = the trolley is wedged
const BACKOUT_S = 2; // s, C: then roll it back along the bar this long before trying to come round again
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
  if (m.type === "turnin") {
    // Aisle entry from the pivot point: first the trolley pivots on its own centre until it lies along the bar,
    // then the body turns in place and the bar turns with it (rigid, as main) until it points into the aisle
    // (pushing) or out of it (trailing). Each tick is clearance-checked; blocked = wait this tick.
    const p0 = Math.atan2(T.z - z, T.x - x);
    const mode = state.tc.mode;
    const hOf = (p) => wrap(state.tc.end < 0 ? p + Math.PI : p);
    const barTo = mode === "pull" ? wrap(m.to + Math.PI) : m.to;
    if (Math.abs(wrap(hOf(p0) - T.heading)) > 1e-9) {
      const th = toward(T.heading, hOf(p0), TROLLEY_YAW_RATE * dt);
      if (!trolleyClear(T.x, T.z, th, racks)) { m.blocked = (m.blocked || 0) + 1; if (m.blocked > 40) state.tc.man = null; return scripted(state, x, z, bodyH, make(T.x, T.z, T.heading, mode, "turnin")); }
      return scripted(state, x, z, bodyH, make(T.x, T.z, th, mode, "turnin"));
    }
    const p = toward(p0, barTo, BODY_TURN_RATE * dt);
    const next = make(x + L * Math.cos(p), z + L * Math.sin(p), hOf(p), mode, "turnin");
    const hb = mode === "pull" ? wrap(p + Math.PI) : p;
    if (!trolleyClear(next.x, next.z, next.heading, racks) || !sweepClear({ x, z }, T, { x, z }, next, racks)) {
      m.blocked = (m.blocked || 0) + 1;
      if (m.blocked > 40) state.tc.man = null; // 10 s: give the tick back to the general rules
      return scripted(state, x, z, bodyH, make(T.x, T.z, T.heading, mode, "turnin"));
    }
    if (Math.abs(wrap(barTo - p)) < 1e-9) state.tc.man = null;
    return scripted(state, x, z, toward(bodyH, hb, BODY_TURN_RATE * dt), next);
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
  return tickManoeuvre(grid, state, x, z, dt, speed, racks);
}

// --------------------------------------------------------------------------------------- before the kernel
// Decide what this tick is. Returns { result } for a scripted tick, { goal } to override the kernel's goal,
// or null to let the kernel walk normally. `goal` is the effective goal routeStep computed.
function beforeStep(grid, state, x, z, goal, dt, speed, racks) {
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
  if (inAisle && gd > 0.35) {
    if (mode === "push" && cos < REVERSE_COS) {
      return { result: startManoeuvre(grid, state, x, z, { type: "reverse", to: "pull", hb: Math.atan2(gz, gx), wait: REGRIP_S }, dt, speed, racks) };
    }
    if (mode === "pull" && cos > -REVERSE_COS) {
      return { result: startManoeuvre(grid, state, x, z, { type: "reverse", to: "push", hb: Math.atan2(bz, bx), wait: REGRIP_S }, dt, speed, racks) };
    }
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
    // Trolley still in the aisle: keep walking straight on, away from it, until it is out. Once it is out
    // and no swing fits, the picker walks its route with the trolley rigid behind it (afterStep, rigid
    // trailing) and the swing is tried again every tick.
    if (aisleAt(grid, T.x, T.z)) return { goal: { x: x - (bx / bd) * 1.0, z: z - (bz / bd) * 1.0, stopIndex: -1 }, straight: true };
  }
  return null;
}

// Where the two-body model applies (option B): the body or the trolley centre in a picking aisle cell (the
// aisle and its mouth), a manoeuvre running, or the trolley parked. Everywhere else (corridors, open floor)
// the trolley is held rigid on the body heading: ahead when pushing, behind when pulling (trailing).
function ownZone(grid, state, x, z) {
  const T = state.trolley;
  return Boolean(T.parked || state.tc.man || aisleAt(grid, x, z) || (state.tc.mode === "pull" && aisleAt(grid, T.x, T.z)));
}

// ---------------------------------------------------------------------------------------- after the kernel
// Couple the trolley to the body step the kernel proposes; returns the (possibly held) body position.
function afterStep(grid, state, x, z, result, dt, racks) {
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
  const own = ownZone(grid, state, x, z) || ownZone(grid, state, bp.x, bp.z);
  state.tc.model = own ? "own" : "rigid";
  if (!own) {
    // Rigid (main's push, and trailing when pulling): the bar lies on the body heading (behind it when
    // pulling). The kernel turns a cart body at most 2.4 rad/s, so this is the bar's bound too; if the rigid
    // pose or its sweep is not clear, the two-body candidates below decide this tick instead.
    const want = mode === "pull" ? wrap(hb + Math.PI) : hb;
    const lim = TROLLEY_YAW_RATE * dt;
    cands.push([bp, toward(p0, want, lim)]);
    // Main's articulation round a rack end (rackClearance.computeTrolleyPose): part of the way from the
    // previous bar, or a little either side of the heading; same bar length, within the yaw bound.
    for (const f of [0.25, 0.5, 0.75, 1.0]) cands.push([bp, toward(p0, wrap(want + wrap(p0 - want) * f), lim)]);
    for (const o of [0.2, -0.2, 0.4, -0.4]) cands.push([bp, toward(p0, wrap(want + o), lim)]);
  }
  if (mode === "push") {
    // Bar target: the body heading, or in a corridor or aisle the lane axis when the heading is within 45 deg
    // of it (a lane change or a step aside crabs the trolley sideways on its castors instead of turning it).
    let target = hb;
    const axis = laneAxis(grid, x, z);
    if (axis !== null) {
      const a = Math.cos(hb - axis) >= 0 ? axis : wrap(axis + Math.PI);
      if (Math.abs(wrap(hb - a)) <= Math.PI / 4) target = a;
    }
    const diff = wrap(target - p0);
    if (Math.abs(diff) < 0.5) state.tc.alt = 0;
    const max = SWING_RATE * dt;
    const step = state.tc.alt ? state.tc.alt * Math.min(max, 2 * Math.PI - Math.abs(diff)) : clamp(diff, -max, max);
    const p1 = wrap(p0 + step);
    // Walking: the bar has (nearly) reached its target and the body is within CRAB_MAX of it.
    if (Math.abs(wrap(target - p1)) <= PUSH_HOLD && Math.abs(wrap(hb - p1)) <= CRAB_MAX) cands.push([bp, p1]);
    if (Math.abs(diff) <= PUSH_HOLD && Math.abs(wrap(hb - p0)) <= CRAB_MAX) cands.push([bp, p0]);
    // The body waits while the trolley comes round (the long way round if the short way is blocked).
    cands.push([b0, p1]);
    if (!state.tc.alt && Math.abs(diff) > 2.0) cands.push([b0, wrap(p0 - Math.sign(diff) * max), -Math.sign(diff)]);
    // The bar cannot come round (a rack end is in the way): push straight on along the bar by the part of the
    // step that goes that way; the body turns back to the bar.
    const along = (bp.x - b0.x) * Math.cos(p0) + (bp.z - b0.z) * Math.sin(p0);
    // Its nose is in an aisle mouth the picker is not in, and it cannot come round: roll it back out of the
    // mouth along the bar first (pushing it further in would only wedge it deeper).
    // Or the picker has made no headway for WEDGE_S although the kernel wants to walk: back out for BACKOUT_S.
    if ((state.tc.backT || 0) > 0) state.tc.backT -= dt;
    const mouth = Math.abs(diff) > PUSH_HOLD && ((aisleAt(grid, T.x, T.z) && !aisleAt(grid, x, z)) || state.tc.backT > 0);
    if (mouth) cands.push([{ x: b0.x - BACK_SPEED * dt * Math.cos(p0), z: b0.z - BACK_SPEED * dt * Math.sin(p0), straight: true }, p0]);
    if (along > 1e-6) cands.push([{ x: b0.x + along * Math.cos(p0), z: b0.z + along * Math.sin(p0), straight: true }, p0]);
    // The step leads away from the trolley and it cannot come round (its nose is in an aisle mouth or against
    // a rack end): step back holding the handle, so it rolls straight out along the bar, then swing.
    if (along < -1e-6 && !mouth) {
      const back = Math.min(-along, BACK_SPEED * dt);
      cands.push([{ x: b0.x - back * Math.cos(p0), z: b0.z - back * Math.sin(p0), straight: true }, p0]);
    }
    cands.push([b0, p0]);
  } else {
    const dx = T.x - bp.x, dz = T.z - bp.z;
    cands.push([bp, Math.hypot(dx, dz) > 1e-9 ? Math.atan2(dz, dx) : p0]);
    cands.push([b0, p0]);
  }
  let chosen = null;
  for (const [b, p, alt] of cands) {
    const tx = b.x + L * Math.cos(p), tz = b.z + L * Math.sin(p);
    const target = headingTarget(grid, tx, tz, state.tc.end < 0 ? p + Math.PI : p);
    for (const th of [toward(T.heading, target, TROLLEY_YAW_RATE * dt), T.heading]) {
      const next = make(tx, tz, th, mode, null);
      if (trolleyClear(tx, tz, th, racks) && sweepClear(b0, T, b, next, racks)) { chosen = { b, next, alt }; break; }
    }
    if (chosen) break;
  }
  if (!chosen && !own) {
    // Rigid and nothing above is clear: main's pose (rackClearance.computeTrolleyPose: articulation round a
    // rack end, else projected clear). The body is never held by its own trolley outside the aisles.
    const want = mode === "pull" ? wrap(hb + Math.PI) : hb;
    const r = RC.computeTrolleyPose(bp.x, bp.z, want, T, null, racks, {});
    chosen = { b: bp, next: make(r.x, r.z, state.tc.end < 0 ? r.heading + Math.PI : r.heading, mode, null), rigidFallback: true };
  }
  if (!chosen) chosen = { b: b0, next: make(T.x, T.z, T.heading, mode, null) }; // previous pose: always clear
  if (chosen.alt) state.tc.alt = chosen.alt;
  if (chosen.b.straight) {
    const ph = Math.atan2(chosen.next.z - chosen.b.z, chosen.next.x - chosen.b.x);
    result.heading = state.heading = q(toward(result.heading, ph, BODY_TURN_RATE * dt));
    state.vx = q((chosen.b.x - x) / dt);
    state.vz = q((chosen.b.z - z) / dt);
  }
  const wants = Math.hypot(bp.x - b0.x, bp.z - b0.z) > 0.02;
  const went = Math.hypot(chosen.b.x - (state.tc.anchor ? state.tc.anchor.x : x), chosen.b.z - (state.tc.anchor ? state.tc.anchor.z : z));
  if (!wants || went > 0.3) { state.tc.anchor = { x: chosen.b.x, z: chosen.b.z }; state.tc.noprog = 0; }
  else if ((state.tc.noprog = (state.tc.noprog || 0) + dt) >= WEDGE_S && mode === "push") {
    state.tc.backT = BACKOUT_S;
    state.tc.noprog = 0;
  }
  if (chosen.b === b0 && (bp.x !== b0.x || bp.z !== b0.z)) {
    state.vx = 0;
    state.vz = 0;
    result.held = true;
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
// Aisle entry: at the pivot point, turn the trolley into the aisle (heading `to` is the aisle direction).
function startTurnIn(grid, state, x, z, to, dt, speed, racks) {
  ensure(state, x, z);
  return startManoeuvre(grid, state, x, z, { type: "turnin", to }, dt, speed, racks);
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

// Side-step to (gx, gz) at CRAB_SPEED: body and trolley translate together, neither turns. Returns the
// scripted result, or null if the translated trolley or body would touch a rack.
function crabTo(grid, state, x, z, gx, gz, dt, racks) {
  ensure(state, x, z);
  const T = state.trolley;
  if (T.parked || state.tc.man) return null;
  const dx = gx - x, dz = gz - z, d = Math.hypot(dx, dz);
  const st = Math.min(d, CRAB_SPEED * dt);
  const ux = d > 1e-9 ? dx / d : 0, uz = d > 1e-9 ? dz / d : 0;
  const nx = x + ux * st, nz = z + uz * st;
  const next = make(T.x + ux * st, T.z + uz * st, T.heading, state.tc.mode, null);
  if (!bodyClear(nx, nz, racks) || !trolleyClear(next.x, next.z, next.heading, racks) || !sweepClear({ x, z }, T, { x: nx, z: nz }, next, racks)) return null;
  return scripted(state, nx, nz, state.heading ?? 0, next);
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
  ownZone,
  crabTo,
  startTurnIn,
  CRAB_REACH,
};
