"use strict";

const { sharesFloor } = require("./vehicles");
const { parkingPlan } = require("./parking");
const { room: pickerRoom } = require("./corners");
const {
  racksForGrid,
  aisleClearBand,
  corridorSafeXBounds,
  resolveBodyRackClearance,
  computeTrolleyPose,
  TROLLEY_OFFSET,
  TROLLEY_HALF_L,
} = require("./rackClearance");

function nearestCorridorX(grid, x) {
  return [grid.lcX, grid.ccX, grid.rcX].reduce((a, b) => (Math.abs(a - x) < Math.abs(b - x) ? a : b));
}

// Coupling mode (docs/movement-behaviour.md): "push", the trolley TROLLEY_OFFSET ahead of the picker along its
// heading, or "pull", the same distance behind. The pose itself is stateless (computeTrolleyPose); only the
// mode is carried, on the motion state, and it changes only in an in-aisle reversal (below).
const BODY_TURN_RATE = 2.4; // rad/s, C: the kernel's unloaded / narrow-turn-from-rest yaw limit (movement/index.js)
const REGRIP_S = 0.75; // s, C: let go of the handle and take it again on the other side of the body
const REVERSE_MIN_DX = 0.35; // m: a goal at least this far along the aisle decides the travel direction
// m from the aisle line to the first waiting place at an aisle people may meet in: clear of both lanes and of the
// trolley of whoever waits there facing it.
const MEETING_POCKET = 2.9;
// m: a refuge walk in an aisle steers along the axis until this little of it is left (below REVERSE_MIN_DX, so the
// first step after any reversal is on the axis), then steps to its point.
const AXIS_FINISH = 0.2;

// The agent a motion kernel step sees (movement/index.js step). Every call site builds it with the same keys in the
// same order (this one, the route walk below, vehicles.js advance), so the kernel sees one hidden class; a key a
// site does not use is undefined, which the kernel reads as it read an absent one.
function stepAgent(id, x, z) {
  return { id, x, z, vehicle: undefined, junction: undefined, cart: true, narrow: true, narrowTurn: true, queue: undefined,
    passThrough: undefined, nextGoal: undefined, inStaging: undefined, load: undefined, turning: undefined };
}

const MUTUAL_HOLD_S = 4; // s, C: two people nose to nose sort it out within a few seconds

function finalizeStep(grid, state, result, racks, opts) {
  const clearBody = resolveBodyRackClearance(result.nx, result.nz, racks);
  result.nx = clearBody.x;
  result.nz = clearBody.z;
  state.prevTrolley = state.trolley || null;
  state.trolley = computeTrolleyPose(
    result.nx,
    result.nz,
    result.heading,
    state.prevTrolley,
    state.park || null,
    racks,
    { ...opts, sign: state.tmode === "pull" ? -1 : 1, bodyInAisle: grid.classify(result.nx, result.nz).kind === "aisle" }
  );
  // In autonomous mode, never step a trolley or body into another aisle picker's space
  // (e.g. a trailing cart entering R:9 while the leader turns out, or two carts meeting across L:k/R:k).
  if (opts && opts.nav && opts.allPeers && result.travel > 0 && !state.refuge) {
    const ox = opts.ox, oz = opts.oz, id = opts.id;
    if (grid.classify(result.nx, result.nz).kind === "aisle") {
      const states = grid.motion.states;
      const mvx = result.nx - ox, mvz = result.nz - oz;
      let blocker = null;
      let worstOverlap = -Infinity;
      for (let i = 0; i < opts.allPeers.length; i++) {
        const p = opts.allPeers[i];
        if (!p || p.id === id || p.vehicle || p.offRoute || p.load === 0 || p.active === false) continue;
        if (grid.classify(p.x, p.z).kind !== "aisle") continue;
        const ps = states.get(p.id);
        if (ps && ps.refuge) continue;
        const pt = ps ? ps.trolley : null;
        // Only hold when moving toward the peer (prevents mutual deadlock when the leader turns/leaves).
        const px = p.x - ox, pz = p.z - oz, toward = mvx * px + mvz * pz;
        if (toward <= 1e-6) continue;
        // Two that hold for each other would stand for ever. The one whose step leads mostly past the other goes on at
        // once (it turns out of the aisle, the other walks up behind it). Nose to nose, out of L:k and R:k at the same
        // moment, neither step does: after a while the first of the two goes, and the trolleys touch in the corridor.
        const held = grid.waitState.get(p.id);
        if (held && held.blockedBy === id && (toward < 0.5 * Math.hypot(mvx, mvz) * Math.hypot(px, pz) ||
          (held.blockedFor > MUTUAL_HOLD_S && id < p.id))) continue;
        const nextGap = pickerRoom({ x: result.nx, z: result.nz }, state.trolley, p, pt);
        if (nextGap < 0.06) {
          const curGap = pickerRoom({ x: ox, z: oz }, state.prevTrolley, p, pt);
          if (nextGap < curGap - 1e-6 && -nextGap > worstOverlap) {
            worstOverlap = -nextGap;
            blocker = p.id;
          }
        }
      }
      if (blocker) {
        result.nx = ox;
        result.nz = oz;
        result.travel = 0;
        state.vx = 0;
        state.vz = 0;
        state.trolley = state.prevTrolley;
        result.yielding = true;
        result.limiter = blocker;
        if (opts.dt) grid.recordWait(id, ox, oz, opts.dt, blocker, `yield to ${blocker}`);
      }
    }
  }
  result.trolley = state.trolley;
  state.trolleyFresh = true;
  return result;
}

// In-aisle reversal. With the body in a picking aisle the trolley lies on the aisle axis on one side of it.
// A goal along the aisle on the other side than the current mode allows (push: travel towards the trolley;
// pull: travel away from it) is a reversal: the picker stops, turns its body in place through PI at
// BODY_TURN_RATE, re-grips for REGRIP_S and walks on in the other mode. The trolley pose is held unchanged the
// whole time, and the toggled mode with the turned heading gives the same pose afterwards (computeTrolleyPose).
function startReversal(grid, state, x, z, goal) {
  const T = state.trolley;
  if (state.rev || !T || T.parked || state.park) return false;
  // Only with body and trolley in the same aisle and the bar on its axis: at a mouth the bar is still swinging
  // in or out of the corridor, and a walk along the corridor past aisle mouths must not toggle the mode.
  const c = grid.classify(x, z);
  if (c.kind !== "aisle" || grid.classify(T.x, T.z).aisleId !== c.aisleId) return false;
  if (Math.abs(T.z - z) > 0.01 || Math.abs(Math.sin(T.heading)) > 0.02) return false;
  const dx = goal.x - x;
  if (Math.abs(dx) < REVERSE_MIN_DX) return false;
  const side = Math.sign(T.x - x) || 1;
  const want = Math.sign(dx) === side ? "push" : "pull";
  if (want === (state.tmode || "push")) return false;
  state.rev = { to: want, hb: dx > 0 ? 0 : Math.PI, wait: REGRIP_S };
  return true;
}
function reversalTick(grid, state, x, z, dt) {
  const r = state.rev;
  const h0 = state.heading ?? r.hb;
  const d = Math.atan2(Math.sin(r.hb - h0), Math.cos(r.hb - h0));
  const step = Math.max(-BODY_TURN_RATE * dt, Math.min(BODY_TURN_RATE * dt, d));
  const h = Math.round((h0 + step) * 1e10) / 1e10;
  if (Math.abs(d - step) < 1e-9) r.wait -= dt;
  if (r.wait <= 1e-9) {
    state.tmode = r.to;
    state.rev = null;
  }
  state.heading = h;
  state.vx = 0;
  state.vz = 0;
  state.prevTrolley = state.trolley;
  return { nx: x, nz: z, travel: 0, heading: h, ttc: Infinity, stoppedBehind: null, limiter: null, trolley: state.trolley, yielding: undefined, reversing: true };
}

// Half-width of the band around a waiting picker in which a forklift's route counts as "in its corridor":
// fork tips 1.75 m ahead of the reference point plus the 2.03 m lateral strip in which a vehicle stops for a
// pedestrian (movement/index.js: 0.5 + 0.28 + CLEARANCE 1.25).
const TRUCK_BAND = 1.75 + 2.03;
// Seconds a peer may be held behind a pocket waiter before the waiter backs off one slot.
const CROWD_SECONDS = 1.0;

// Aisle-opening refuge (step 2.5a, rule D in docs/movement-behaviour.md). A picker standing in a forklift's
// corridor lane cannot step aside inside the corridor: a vehicle stops for a pedestrian whose centre is within
// VEHICLE_STRIP of its lane (movement/index.js: truck half-width 0.5 + body radius 0.28 + CLEARANCE 1.25 =
// 2.03 m), and the cross-corridor racks are only 1.7-2.0 m from the lane. So the picker steps into the nearest
// qualifying aisle opening until the truck has passed:
//   depth   the body centre VEHICLE_STRIP from the lane, on the aisle centreline. The trolley is pushed
//           TROLLEY_OFFSET ahead, i.e. deeper into the aisle, so it is further from the lane than the body;
//           on the centreline both clear the racks (0.66 m trolley in a 1.47 m aisle).
//   turn    the picker first walks along the corridor to REFUGE_PIVOT from the corridor centre, level with the
//           opening, then straight in: the pushed trolley (1.62 m reach) then stays inside the rack ends.
//   which   no forklift in, routed through or bound for the aisle; not where the truck turns; no picker inside
//           (one could be heading out through that mouth); not claimed by another refuge. Nearest first, up to
//           REFUGE_MAX_DIST along the corridor; with none, the picker clears the stretch along the corridor.
//   back    once the truck has passed, the picker steps out to the pivot point and walks back along the
//           corridor to where it left its route, then carries on.
const VEHICLE_STRIP = 0.5 + 0.28 + 1.25;
const BODY_R = 0.28;
// Refuge depth from the lane: the strip, plus the 0.10 m arrival tolerance of a walk, plus the truck's lateral
// tracking error about its path (measured up to 0.09 m: forklift x 1.81-1.94 on a lane at 1.90).
const REFUGE_OFFSET = VEHICLE_STRIP + 0.10 + 0.10;
const REFUGE_PIVOT = 0.35;
const REFUGE_MAX_DIST = 6.0; // two aisle pitches (3.0-3.8 m)
const PIVOT_KEEP = 1.96 + 0.28 + 0.1; // forklift turn disc (forkliftTraffic PIVOT_R) + body + gap

function truckLane(t, x) {
  // x of the truck's next leg that runs along the corridor at x (null: it only crosses it).
  const pts = [{ x: t.x, z: t.z }, ...(t.path || []).slice(t.pathIdx || 0)];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (Math.abs(b.x - a.x) < 0.3 && Math.abs(b.z - a.z) > 0.3 && Math.abs(a.x - x) < TRUCK_BAND) return { x: (a.x + b.x) / 2, pts };
  }
  return null;
}

function truckStretch(t, x) {
  // z range of the truck's remaining route within the band around x (null when it no longer comes by).
  const pts = [{ x: t.x, z: t.z }, ...(t.path || []).slice(t.pathIdx || 0)];
  let lo = Infinity, hi = -Infinity;
  const note = (zz) => { lo = Math.min(lo, zz); hi = Math.max(hi, zz); };
  if (Math.abs(t.x - x) < TRUCK_BAND) note(t.z);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dx = b.x - a.x;
    let t0 = 0, t1 = 1;
    if (Math.abs(dx) < 1e-9) { if (Math.abs(a.x - x) >= TRUCK_BAND) continue; }
    else {
      const u = (x - TRUCK_BAND - a.x) / dx, v = (x + TRUCK_BAND - a.x) / dx;
      t0 = Math.max(0, Math.min(u, v)); t1 = Math.min(1, Math.max(u, v));
      if (t0 > t1) continue;
    }
    note(a.z + (b.z - a.z) * t0); note(a.z + (b.z - a.z) * t1);
  }
  return lo <= hi ? { lo, hi } : null;
}

function chooseRefuge(grid, id, x, z, truck, lane, pull = false) {
  const cx = nearestCorridorX(grid, x);
  const corners = lane.pts.slice(1, -1).filter((p) => Math.abs(p.x - lane.x) < 0.3);
  const crossesRow = (az) => lane.pts.some((p, i) => i > 0 && Math.abs(p.z - az) < 0.78 && Math.abs(lane.pts[i - 1].z - az) < 0.78);
  const rows = [];
  for (const side of [-1, 1]) {
    const zs = side > 0 && Math.abs(cx - grid.ccX) < 0.5 ? grid.rightAisleZs : grid.aisleZs;
    for (const az of zs) rows.push({ side, az });
  }
  rows.sort((a, b) => Math.abs(a.az - z) - Math.abs(b.az - z) || a.side - b.side);
  for (const { side, az } of rows) {
    if (Math.abs(az - z) > REFUGE_MAX_DIST) break;
    // Pulling, the trolley trails towards the lane: the body goes in deeper by how much further the trolley's
    // near end reaches back than the body (1.02 + 0.60 - 0.28 m), and the body itself must be in the aisle.
    const rx = lane.x + side * (REFUGE_OFFSET + (pull ? TROLLEY_OFFSET + TROLLEY_HALF_L - BODY_R : 0));
    const here = grid.classify(rx, az);
    const deep = grid.classify(rx + side * (pull ? BODY_R : TROLLEY_OFFSET + TROLLEY_HALF_L), az);
    if (here.kind !== "aisle" || deep.aisleId !== here.aisleId) continue;
    const a = grid.getAisle(here.aisleId);
    if (a.forklift || a.forkliftWaiters.size || a.pickers.size || grid.forkliftBound.has(here.aisleId)) continue;
    const r = grid.activeRefuge(a);
    if (r && r.id !== id) continue;
    if (corners.some((p) => Math.abs(p.z - az) < PIVOT_KEEP) || crossesRow(az)) continue;
    return { aisleId: here.aisleId, x: rx, z: az, pivotX: cx + side * REFUGE_PIVOT, truck: truck.id, back: { x, z }, out: false };
  }
  return null;
}

// One tick of the refuge: walk in, stand, or step back out once the truck has passed. Returns null when the
// picker has no refuge (any more).
function refugeStep(grid, id, x, z, peers, dt, speed, state, racks) {
  const r = state.refuge;
  if (!r) return null;
  const truck = peers.find((p) => p.id === r.truck);
  const st = truck && truckStretch(truck, x);
  const stay = st && r.z >= st.lo - 2.5 && r.z <= st.hi + 2.5 && grid.now - r.since < 300;
  const reason = `refuge for forklift ${r.truck}`;
  let target;
  if (stay) {
    grid.claimRefuge(r.aisleId, id);
    target = Math.abs(z - r.z) > 0.12 && grid.classify(x, z).kind !== "aisle" ? { x: r.pivotX, z: r.z } : { x: r.x, z: r.z };
  } else {
    if (!r.out && (Math.hypot(x - r.pivotX, z - r.z) <= 0.10 || grid.classify(x, z).aisleId !== r.aisleId)) {
      r.out = true;
      grid.releaseRefuge(r.aisleId, id);
    }
    if (r.out && Math.hypot(x - r.back.x, z - r.back.z) <= 0.10) {
      state.refuge = null;
      return null;
    }
    if (!r.out) grid.claimRefuge(r.aisleId, id);
    target = r.out ? r.back : { x: r.pivotX, z: r.z };
  }
  // Body and trolley in one aisle with the bar on its axis: steer along the axis while more than AXIS_FINISH
  // of it is left, as a route walk in an aisle does, then step to the point itself. The refuge spot, its pivot
  // and the way back lie off the lane the body walks (lane bias), and a diagonal step, the first one after a
  // reversal included (a reversal needs REVERSE_MIN_DX > AXIS_FINISH ahead), would swing a pulled trolley round
  // the body (CLASS-BASED 8P seed 1, t=4663.5: 24.5 cm / 13.8 deg). Arrival is judged on the point itself.
  const T = state.trolley;
  const here = grid.classify(x, z);
  const aim = T && !T.parked && here.kind === "aisle" && grid.classify(T.x, T.z).aisleId === here.aisleId &&
    Math.abs(T.z - z) <= 0.01 && Math.abs(Math.sin(T.heading)) <= 0.02 && Math.abs(target.x - x) > AXIS_FINISH
    ? { x: target.x, z } : target;
  if (Math.hypot(target.x - x, target.z - z) <= 0.10) {
    grid.motion.stop(id);
    grid.recordWait(id, x, z, dt, r.truck, reason);
    return finalizeStep(grid, state, { nx: x, nz: z, travel: 0, heading: state.heading ?? 0, ttc: Infinity, stoppedBehind: undefined, limiter: undefined, trolley: undefined, yielding: true, reversing: undefined }, racks, { inAisle: true });
  }
  if (startReversal(grid, state, x, z, target)) {
    grid.recordWait(id, x, z, dt, r.truck, reason);
    return { ...reversalTick(grid, state, x, z, dt), yielding: true };
  }
  const m = grid.motion.step(stepAgent(id, x, z), [], aim, dt, speed);
  grid.recordWait(id, m.nx, m.nz, dt, r.truck, reason);
  return finalizeStep(grid, state, { ...m, yielding: true }, racks, { inAisle: grid.classify(m.nx, m.nz).kind === "aisle" });
}

// One step inside an aisle where pickers may meet (autonomy.js, move rule "autonomous"): autonomy.js says where to walk
// or whom to wait for, the motion kernel does the walking.
function sharedStep(grid, id, x, z, goal, dest, aisle, peers, dt, speed, state, racks, meta) {
  const nav = grid.nav, exit = dest.aisleId === aisle.id ? 0 : goal.x < (aisle.west + aisle.east) / 2 ? -1 : 1;
  const foot = Boolean(meta && meta.load === 0); // the walk back after a cancelled batch, without a trolley
  let u = nav.units.get(id);
  nav.corners.end(id, true); // straight in the lane now
  if (u && (u.aisle !== aisle || u.state === "out")) { nav.release(id); u = undefined; }
  if (!u) u = nav.join(id, aisle, x, z, state.trolley, foot, Math.sign(goal.x - x) || 1);
  const way = nav.drive(u, { x, z, trolley: state.trolley, foot }, { x: goal.x, lane: meta && meta.side > 0 ? 1 : 0, exit }, dt, speed);
  if (way.hold || way.arrived) {
    grid.motion.stop(id);
    if (way.hold) grid.recordWait(id, x, z, dt, way.who, `two-lane aisle: ${way.why} (${way.who})`);
    return finalizeStep(grid, state, { nx: x, nz: z, travel: 0, heading: state.heading ?? 0, ttc: Infinity, stoppedBehind: undefined,
      limiter: undefined, trolley: undefined, yielding: way.hold, reversing: undefined, arrived: way.arrived || false }, racks, { inAisle: true });
  }
  if (!foot && startReversal(grid, state, x, z, way)) return { ...reversalTick(grid, state, x, z, dt), arrived: false };
  // The claims keep the others in the aisle apart; on the way out the people in the corridor count as well.
  const near = way.leaving ? peers.filter((p) => nav.units.get(p.id)?.aisle !== aisle && sharesFloor(grid, { aisleId: aisle.id }, p)) : [];
  const m = grid.motion.step(stepAgent(id, x, z), near, way, dt, speed);
  return finalizeStep(grid, state, { ...m, arrived: false }, racks, { inAisle: true });
}

// Asks for a place in an aisle people may meet in. Null when this picker holds one, else { who, text }.
function askIn(grid, id, x, z, goal, dest, meeting, state, meta) {
  const nav = grid.nav, u = nav.units.get(id);
  if (u && u.state === "entering" && u.aisle === meeting) return null;
  nav.release(id);
  if (grid.closed && grid.closed.has(meeting.id)) return { who: null, text: "aisle closed" };
  const refuge = grid.aisles.has(meeting.id) && grid.activeRefuge(grid.aisles.get(meeting.id));
  if (refuge && refuge.id !== id) return { who: refuge.id, text: `refuge of ${refuge.id} in aisle mouth` };
  const no = nav.enter(id, meeting, x, z, Math.sign(goal.x - x) || 1, grid.classify(goal.x, goal.z).aisleId ? goal.x : null,
    Boolean(meta && meta.load === 0), state.tmode === "pull");
  return no && { who: no.who, text: `two-lane aisle: ${no.why} (${no.who})` };
}

// The corner this picker comes to, walked as a curve when there is room (corners.js). Null: none, or not now.
function cornerStep(grid, id, x, z, goal, route, step, cur, meeting, peers, dt, speed, state, racks, meta) {
  const { corners, units } = grid.nav;
  const agent = { ...stepAgent(id, x, z), narrow: false, narrowTurn: false, passThrough: true, load: meta?.load, turning: true };
  let arrived;
  if (!corners.curves.has(id)) {
    if (cur.kind === "aisle" || !route || state.park || state.rev || state.heading == null || !(meta && meta.load)) return null;
    const u = units.get(id), out = u && u.state === "out";
    if (meeting && u && u.state === "entering") return enterTurn(grid, id, x, z, goal, meeting, u, agent, peers, dt, speed, state, racks);
    // Coming out of an aisle people meet in: its end point is behind this picker already (autonomy.js passed).
    const at = out ? step - 1 : step, corner = route[at], next = route[at + 1];
    if (!corner || !next || corner.stopIndex >= 0) return null;
    const alongX = Math.abs(next.x - corner.x) > Math.abs(next.z - corner.z), leg = alongX ? next.x - corner.x : next.z - corner.z;
    const before = alongX ? corner.z - z : corner.x - x;
    if (Math.abs(leg) < 2.5 || Math.abs(alongX ? next.z - corner.z : next.x - corner.x) > 0.3) return null;
    if (!out && (Math.abs(before) > 3 || Math.abs(alongX ? corner.x - x : corner.z - z) > 1.2)) return null;
    const cx = nearestCorridorX(grid, corner.x), inside = alongX ? grid.classify(corner.x + Math.sign(leg) * 2.5, next.z).aisleId : null;
    let line;
    if (!alongX) {
      const { minX, maxX } = corridorSafeXBounds(grid, cx, racks);
      line = Math.max(minX, Math.min(maxX, cx + Math.max(-0.78, Math.min(0.78, grid.laneBiasFor(id) * 0.65 - Math.sign(leg) * 0.22))));
    } else if (!inside) line = corner.z;
    else {
      if (grid.nav.shared(inside) || !aisleFree(grid, id, inside, corner, peers) || parkingPlan(route, at + 1)) return null;
      line = aisleClearBand(corner.x + Math.sign(leg) * 2.5, grid.classify(corner.x + Math.sign(leg) * 2.5, next.z).cz, racks).midZ;
    }
    const way = Math.sign(alongX ? line - z : line - x);
    if (!way) return null;
    const d1 = alongX ? { x: 0, z: way } : { x: way, z: 0 }, d2 = alongX ? { x: Math.sign(leg), z: 0 } : { x: 0, z: Math.sign(leg) };
    const from = alongX ? null : grid.aisleIdAt(corner.x - way * 1.5, z);
    if (!corners.look(id, { x, z, heading: state.heading, pull: state.tmode === "pull" }, d1, d2, line,
      { deep: Boolean(inside), blind: Boolean(from) && !grid.nav.shared(from), corridorX: cx }, peers, speed, racks)) return null;
    if (inside) grid.noteAisleWaiter(id, inside); // its turn: later pickers queue behind it
    arrived = !out || undefined;
  }
  const m = corners.step(id, x, z, agent, peers, dt);
  if (!m) return null;
  m.arrived = arrived;
  return finalizeStep(grid, state, m, racks, { inAisle: false, nav: true, allPeers: peers, id, ox: x, oz: z, dt });
}

// From the corridor into an aisle people meet in, which is only done on a curve: a trolley turned on the spot would
// swing through the other lane or into a rack end. Until there is room for one the picker walks up to where the
// smallest begins and waits there.
function enterTurn(grid, id, x, z, goal, meeting, u, agent, peers, dt, speed, state, racks) {
  const { corners } = grid.nav, dir = Math.sign(goal.x - x) || 1, turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  // Turned in already, or straight across from the aisle opposite.
  if (u.turned || ((Math.abs(z - meeting.lanes[u.lane]) < 0.2 || Math.abs(z - meeting.mid) < 0.2) && Math.abs(turn(state.heading - (dir > 0 ? 0 : Math.PI))) < 0.3)) { u.turned = true; return null; }
  const cx = nearestCorridorX(grid, x), pull = state.tmode === "pull", d2 = { x: dir, z: 0 };
  const d1 = { x: 0, z: Math.sign(u.turnZ - z) || 1 };
  const found = corners.look(id, { x, z, heading: state.heading, pull }, d1, d2, u.turnZ, { deep: true, blind: false, corridorX: cx }, peers, speed, racks);
  if (found) {
    u.enterHeld = 0;
    const m = corners.step(id, x, z, agent, peers, dt);
    return m && finalizeStep(grid, state, m, racks, { inAisle: false, nav: true, allPeers: peers, id, ox: x, oz: z, dt });
  }
  // Where the smallest curve begins, a little early and on the far side of the corridor.
  const { minX, maxX } = corridorSafeXBounds(grid, cx, racks), start = { x: Math.max(minX, Math.min(maxX, cx - dir * 0.25)), z: u.turnZ - d1.z * (corners.smallest(id) + 0.12) };
  if (Math.hypot(start.x - x, start.z - z) > 0.1) {
    u.enterHeld = 0;
    const m = grid.motion.step({ ...agent, passThrough: undefined }, peers, start, dt, speed);
    m.nx = Math.max(minX, Math.min(maxX, m.nx)); // turning round it must not swerve into the aisle beside it
    return finalizeStep(grid, state, m, racks, { inAisle: false, nav: true, allPeers: peers, id, ox: x, oz: z, dt });
  }
  // If held at the curve start too long (e.g. a peer queued behind this picker blocks the curve),
  // walk straight to the aisle mouth at u.turnZ and turn in on the spot instead of deadlocking.
  if ((u.enterHeld = (u.enterHeld || 0) + dt) > 5) {
    const mouth = { x: Math.max(minX, Math.min(maxX, cx)), z: u.turnZ };
    if (Math.hypot(mouth.x - x, mouth.z - z) > 0.15) {
      const m = grid.motion.step({ ...agent, passThrough: undefined }, peers, mouth, dt, speed);
      m.nx = Math.max(minX, Math.min(maxX, m.nx));
      return finalizeStep(grid, state, m, racks, { inAisle: false, nav: true, allPeers: peers, id, ox: x, oz: z, dt });
    }
    u.turned = true;
    u.enterHeld = 0;
    return null;
  }
  const off = turn(Math.atan2(d1.z, 0) - state.heading), who = grid.nav.views.get(id)?.options.find((o) => o.who)?.who ?? null;
  grid.motion.stop(id);
  grid.recordWait(id, x, z, dt, who, `corner: ${who}`);
  const heading = Math.round((state.heading + Math.max(-BODY_TURN_RATE * dt, Math.min(BODY_TURN_RATE * dt, off))) * 1e10) / 1e10;
  state.heading = heading;
  return finalizeStep(grid, state, { nx: x, nz: z, travel: 0, heading, ttc: Infinity, stoppedBehind: null, limiter: who,
    trolley: undefined, yielding: true, reversing: undefined, arrived: undefined }, racks, { inAisle: false });
}

// Nobody in the aisle, waiting for it or turning to it at its end: only then is a curve into it begun, because whoever
// has to wait on one is in the way.
function aisleFree(grid, id, aisleId, corner, peers) {
  const a = grid.getAisle(aisleId);
  if (peers.some((p) => p.id !== id && p.destination && Math.hypot(p.x - corner.x, p.z - corner.z) < 3.5 &&
    grid.aisleIdAt(p.destination.x, p.destination.z) === aisleId)) return false;
  return !a.pickers.size && !a.forklift && !a.forkliftWaiters.size && !grid.activeRefuge(a) && !grid.forkliftBound.has(aisleId) &&
    !(grid.closed && grid.closed.has(aisleId)) && !grid.queuedAhead(aisleId, id);
}

function routeStep(grid, id, x, z, goal, peers, dt, speed, queue = false, route, step, meta = null) {
  const allPeers = peers;
  const cur = grid.classify(x, z);
  const nav = queue ? undefined : grid.nav;
  let dest = grid.classify(goal.x, goal.z);
  // A leg from one corridor to the next runs through an aisle.
  if (nav && cur.kind === "corridor" && dest.kind === "corridor" && Math.abs(goal.x - x) > 3) dest = grid.classify((x + goal.x) / 2, goal.z);
  const meeting = nav && nav.shared(dest.aisleId);
  const narrow = cur.kind === "aisle" || dest.kind === "aisle";
  const state = grid.motion.state(id);
  const racks = racksForGrid(grid);
  if (!queue) {
    // Standing aside for a truck (rule D) is not leaving the aisle queue: renew the place (rule F).
    if (state.refuge && dest.aisleId) grid.touchAisleWaiter(id, dest.aisleId);
  }
  // A reversal in progress finishes first (the body turns in place, the trolley stays put). A queued picker
  // keeps renewing its place meanwhile (rule F).
  if (state.rev) {
    const a = grid.aisles.get(dest.aisleId);
    if (dest.aisleId && !queue && !(a && a.pickers.has(id))) grid.touchAisleWaiter(id, dest.aisleId);
    if (state.refuge) {
      // Turning round in a refuge is still standing aside for the truck (rule D).
      grid.recordWait(id, x, z, dt, state.refuge.truck, `refuge for forklift ${state.refuge.truck}`);
      return { ...reversalTick(grid, state, x, z, dt), yielding: true };
    }
    return reversalTick(grid, state, x, z, dt);
  }
  if (!queue) {
    const refuge = refugeStep(grid, id, x, z, peers, dt, speed, state, racks);
    if (refuge) return refuge;
  }
  if (nav && cur.aisleId && nav.shared(cur.aisleId)) return sharedStep(grid, id, x, z, goal, dest, nav.shared(cur.aisleId), peers, dt, speed, state, racks, meta);
  const aisle = grid.aisles.get(dest.aisleId);
  // A forklift stopped by this picker while it stands waiting asks it to clear the way (clearFor, set by
  // TrafficGrid.requestClear); the picker then treats that forklift like one working its own aisle.
  const clearFor = state.clearFor && grid.now < state.clearFor.until ? state.clearFor.id : null;
  const aisleVehicle = aisle && (aisle.forklift || aisle.forkliftWaiters.values().next().value);
  const vehicle = aisleVehicle || clearFor;
  let opposed = !meeting && aisle && aisle.pickers.size && !aisle.pickers.has(id) &&
    (aisle.mode === "uturn" || aisle.dir !== Math.sign(goal.x - x));
  // Rule F (TrafficGrid.noteAisleWaiter): a queued picker renews its place while it walks to its aisle, and
  // a picker with someone queued ahead for that aisle waits in a rack-end pocket instead of at the mouth.
  const inDest = Boolean(aisle && aisle.pickers.has(id));
  if (dest.aisleId && !inDest && !queue) grid.touchAisleWaiter(id, dest.aisleId);
  const ahead = dest.aisleId && !inDest && !queue && cur.kind === "corridor" ? grid.queuedAhead(dest.aisleId, id) : null;

  // An aisle people may meet in is entered one by one, when there is a free place inside (autonomy.js enter).
  let refused = null;
  if (meeting && !vehicle && !ahead) {
    refused = askIn(grid, id, x, z, goal, dest, meeting, state, meta);
    opposed = Boolean(refused);
    if (!refused) state.entry = null;
  } else if (meeting) nav.release(id);

  // A turning picker may be just outside the corridor classifier when the
  // lock closes. Clear the approach there too or both parties wait forever.
  if (!queue && (cur.kind === "corridor" || (vehicle && cur.kind === "open")) && (vehicle || opposed || ahead)) {
    // The forklift this picker stands in the way of comes first; otherwise the one working its aisle.
    if (nav) nav.corners.end(id, false);
    const blocker = clearFor || vehicle || (refused ? refused.who : opposed ? aisle.pickers.values().next().value : ahead);
    // Standing aside for a truck outside the aisle (body and trolley): it is out of the truck's way, so it gives
    // the aisle up (TrafficGrid.leaveAisleIfOut) and the truck may enter; it queues to come back in.
    if (vehicle) grid.leaveAisleIfOut(id, x, z, state.trolley);
    // Waiting for its own aisle (not merely out of a passing truck's way): hold a place in its queue.
    if (dest.aisleId && (aisleVehicle || opposed || ahead)) grid.noteAisleWaiter(id, dest.aisleId);
    const waitReason = vehicle ? "clear vehicle approach" : refused ? refused.text : opposed ? "give way at aisle end" : `aisle queue (${ahead})`;
    const truck = vehicle && peers.find((p) => p.id === blocker);
    // Keep the trucks' remaining corridor stretch clear: from where each is now to the end of its route (an
    // aisle turn included), plus the mouth of the aisle a forklift works. A picker inside the stretch walks
    // on to the end the stopped truck is driving towards, so it moves away from it instead of towards it;
    // one outside stays on its side.
    const anchorZ = dest.aisleId ? dest.cz : z;
    let lo = aisleVehicle ? anchorZ : Infinity, hi = aisleVehicle ? anchorZ : -Infinity;
    for (const tid of new Set([clearFor, aisleVehicle])) {
      const t = tid && peers.find((p) => p.id === tid);
      if (!t) continue;
      // Clip each leg of the remaining route to the band |x' - x| < TRUCK_BAND: a leg along the corridor adds
      // its stretch, a leg crossing it (an aisle row through the corridor) adds the crossing, and a stop near
      // an aisle end (fork tips out in the corridor) adds that row.
      const pts = [{ x: t.x, z: t.z }, ...(t.path || []).slice(t.pathIdx || 0)];
      const note = (zz) => { lo = Math.min(lo, zz); hi = Math.max(hi, zz); };
      if (Math.abs(t.x - x) < TRUCK_BAND) note(t.z);
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const dx = b.x - a.x;
        let t0 = 0, t1 = 1;
        if (Math.abs(dx) < 1e-9) { if (Math.abs(a.x - x) >= TRUCK_BAND) continue; }
        else {
          const u = (x - TRUCK_BAND - a.x) / dx, v = (x + TRUCK_BAND - a.x) / dx;
          t0 = Math.max(0, Math.min(u, v)); t1 = Math.min(1, Math.max(u, v));
          if (t0 > t1) continue;
        }
        note(a.z + (b.z - a.z) * t0); note(a.z + (b.z - a.z) * t1);
      }
    }
    if (lo > hi) { lo = hi = anchorZ; }
    let side, edge;
    if (z < lo - 0.5) { side = -1; edge = lo; }
    else if (z > hi + 0.5) { side = 1; edge = hi; }
    else if (truck && Math.abs(truck.x - x) < TRUCK_BAND) {
      side = truck.z <= (lo + hi) / 2 ? 1 : -1; // walk away from the truck
      edge = side > 0 ? hi : lo;
    } else { side = z < anchorZ ? -1 : 1; edge = side > 0 ? hi : lo; }
    const rank = peers.filter((p) => !p.vehicle && !p.offRoute && p.id < id && Math.abs(p.x - x) < 1.5 &&
      Math.abs(p.z - edge) < 5 && (p.z < edge ? -1 : 1) === side).length;
    const cx = nearestCorridorX(grid, x);
    const { minX, maxX } = corridorSafeXBounds(grid, cx, racks);
    const entryDir = Math.sign(goal.x - cx) || -1;
    // Step aside into the rack-end pocket on the aisle side of the corridor so through-traffic can pass,
    // staying strictly inside rack-safe corridor bounds.
    const rawPocketX = cur.kind === "corridor" ? cx + entryDir * 0.68 : x;
    const pocketX = cur.kind === "corridor" ? Math.max(minX, Math.min(maxX, rawPocketX)) : x;
    if (dest.aisleId) {
      const band = aisleClearBand(goal.x, dest.cz, racks);
      state.entry = { x: Math.max(minX, Math.min(maxX, cx + entryDir * 0.35)), z: band.midZ };
    }
    // (state.entry above still brings the picker back through its aisle mouth afterwards.)
    // Standing in the truck's corridor lane: step into an aisle opening (rule D) when one qualifies.
    const lane = truck && cur.kind === "corridor" && z >= lo - 0.5 && z <= hi + 0.5 ? truckLane(truck, x) : null;
    if (lane && Math.abs(x - lane.x) < VEHICLE_STRIP) {
      const ref = chooseRefuge(grid, id, x, z, truck, lane, state.tmode === "pull");
      if (ref) {
        state.refuge = { ...ref, since: grid.now };
        const step = refugeStep(grid, id, x, z, peers, dt, speed, state, racks);
        if (step) return step;
      }
    }
    // A picker the kernel has held behind this waiter for over CROWD_SECONDS (its turn into an aisle across
    // the corridor sweeps the pocket) gets one more pocket slot of room: this waiter backs off by 1.18 m.
    const crowded = [...grid.waitState].some(([pid, w]) => pid !== id && w.blockedBy === id && w.blockedFor > CROWD_SECONDS &&
      (w.reason === `queued behind ${id}` || w.reason === `corner: ${id}`));
    const refuge = { x: pocketX, z: edge + side * ((vehicle ? 3.55 : meeting ? MEETING_POCKET : 1.35) + (rank + (crowded ? 1 : 0)) * 1.18) };

    // Once settled at the refuge pocket, hold cleanly instead of orbiting at 0.002 m/s.
    if (Math.hypot(refuge.x - x, refuge.z - z) <= 0.10) {
      grid.motion.stop(id);
      const heading = state.heading ?? (side < 0 ? Math.PI / 2 : -Math.PI / 2);
      grid.recordWait(id, x, z, dt, blocker, waitReason);
      return finalizeStep(grid, state, { nx: x, nz: z, travel: 0, heading, ttc: Infinity, stoppedBehind: undefined, limiter: undefined, trolley: undefined, yielding: true, reversing: undefined }, racks, { inAisle: false });
    }

    const m = grid.motion.step(stepAgent(id, x, z), [], refuge, dt, speed);
    if (cur.kind === "corridor") {
      m.nx = Math.max(minX, Math.min(maxX, m.nx));
    }
    grid.recordWait(id, m.nx, m.nz, dt, blocker, waitReason);
    return finalizeStep(grid, state, { ...m, yielding: true }, racks, { inAisle: false });
  }

  // Rejoin through the aisle mouth instead of cutting across the rack
  // between the waiting bay and the first pick.
  if (state.entry && !queue && Math.abs(z - state.entry.z) > 0.12) {
    const m = grid.motion.step(stepAgent(id, x, z), [], state.entry, dt, speed);
    return finalizeStep(grid, state, m, racks, { inAisle: false });
  }
  state.entry = null;

  if (nav) {
    const curve = cornerStep(grid, id, x, z, goal, route, step, cur, meeting, peers, dt, speed, state, racks, meta);
    if (curve) return curve;
  }

  if (state.park && (!route || step > state.park.exit)) state.park = null;
  if (route && !state.park && !meeting && dest.kind === "aisle" && cur.kind === "corridor") {
    state.park = parkingPlan(route, step);
    // The trolley is set down in the mouth and taken again from its handle side: pushing afterwards.
    if (state.park) state.tmode = "push";
  }
  const onFoot = Boolean(state.park);
  if (cur.aisleId) peers = peers.filter((p) => sharesFloor(grid, cur, p));

  const passThrough = Boolean(!queue && route && step < route.length - 1 && !(goal.stopIndex >= 0));
  const nextGoal = passThrough ? route[step + 1] : null;
  const nextIsAisle = Boolean(nextGoal && grid.classify(nextGoal.x, nextGoal.z).kind === "aisle");
  const inStaging = typeof grid.isInStaging === "function" ? grid.isInStaging(x, z) : false;

  let effectiveGoal = goal;
  let effectivePassThrough = passThrough;
  let narrowTurn = false;
  let aisleMidZ;

  if (!queue && cur.kind === "aisle") {
    const band = aisleClearBand(x, cur.cz, racks);
    aisleMidZ = band.midZ;
    const isNarrowAisle = band.width < 2.2;
    narrowTurn = isNarrowAisle;
    const distToGoal = Math.hypot(goal.x - x, goal.z - z);
    if (dest.kind === "corridor" && isNarrowAisle) {
      // Drive straight out of the narrow aisle along aisleMidZ before turning in the corridor.
      effectiveGoal = { ...goal, z: aisleMidZ };
    } else if (dest.kind === "aisle" && isNarrowAisle && distToGoal > 0.5) {
      effectiveGoal = { ...goal, z: aisleMidZ };
    }
  } else if (!queue && cur.kind !== "aisle" && dest.kind === "aisle") {
    // Entering a narrow aisle from a cross-aisle: align with aisleMidZ in the corridor first
    // so neither body nor pushed trolley clips the rack corner, then pivot straight into the aisle.
    const inside = meeting && nav.units.get(id);
    aisleMidZ = inside ? meeting.lanes[inside.lane] : aisleClearBand(goal.x, dest.cz, racks).midZ;
    narrowTurn = true;
    const cx = nearestCorridorX(grid, x);
    const { minX, maxX } = corridorSafeXBounds(grid, cx, racks);
    if (inside) {
      effectiveGoal = { x: x + Math.sign(goal.x - x) * 1.2, z }; // turned in already (enterTurn): over to its lane inside
    } else if (!onFoot && Math.abs(z - aisleMidZ) > 0.14 && Math.abs(x - cx) < 0.9) {
      const alignX = Math.max(minX, Math.min(maxX, cx));
      effectiveGoal = { x: alignX, z: aisleMidZ, stopIndex: -1 };
      effectivePassThrough = false;
    } else {
      effectiveGoal = { ...goal, z: aisleMidZ };
    }
  } else if (!queue && cur.kind === "corridor" && dest.kind === "corridor") {
    const cx = nearestCorridorX(grid, goal.x);
    const { minX, maxX } = corridorSafeXBounds(grid, cx, racks);
    if (!nextIsAisle || Math.abs(goal.z - nextGoal.z) > 0.6) {
      const bias = typeof grid.laneBiasFor === "function" ? grid.laneBiasFor(id) : 0;
      const dz = goal.z - z;
      const keepRightX = Math.abs(dz) > 0.5 ? -Math.sign(dz) * 0.22 : 0;
      const rawX = cx + Math.max(-0.78, Math.min(0.78, bias * 0.65 + keepRightX));
      effectiveGoal = { ...goal, x: Math.max(minX, Math.min(maxX, rawX)) };
    } else {
      // Approaching an aisle-mouth turn waypoint: prepare on the rack-clear side within arriveTol (0.30 m).
      const entryDir = Math.sign(nextGoal.x - cx) || 1;
      const band = aisleClearBand(nextGoal.x, nextGoal.z, racks);
      const desiredX = cx === grid.ccX ? cx : cx - entryDir * 0.18;
      effectiveGoal = { ...goal, x: Math.max(minX, Math.min(maxX, desiredX)), z: band.midZ };
    }
  }

  if (!onFoot && startReversal(grid, state, x, z, effectiveGoal)) return reversalTick(grid, state, x, z, dt);

  const neighbours = onFoot ? peers.concat({ ...state.park, parked: true, vx: 0, vz: 0 }) : peers;
  const result = grid.motion.step({
    id, x, z, vehicle: undefined, junction: undefined, cart: !onFoot, narrow, narrowTurn, queue,
    passThrough: effectivePassThrough, nextGoal, inStaging,
    load: meta?.load || 0, turning: meta?.turning || false,
  }, neighbours, effectiveGoal, dt, speed);

  if (cur.kind === "corridor" && dest.kind === "corridor") {
    const cx = nearestCorridorX(grid, x);
    const { minX, maxX } = corridorSafeXBounds(grid, cx, racks);
    result.nx = Math.max(minX, Math.min(maxX, result.nx));
  }

  return finalizeStep(grid, state, result, racks, {
    inAisle: cur.kind === "aisle" || dest.kind === "aisle",
    aisleMidZ,
    nav: Boolean(nav),
    allPeers,
    id,
    ox: x,
    oz: z,
    dt,
  });
}

module.exports = { routeStep };
