"use strict";

const { sharesFloor } = require("./vehicles");
const { TURN, NUDGE, wrap, facingOf, bodyOf, ensureCart, moveCart } = require("./cart");
const { room: pickerRoom } = require("./gaps");
const { TRUCK_CLOSE, trucksNear, clearOf, fromWay, truckGap, shufflePlace, wayOut } = require("./aside");
const { racksForGrid, solidsForGrid, tableRect, aisleClearBand, trolleyRackOverlap, TROLLEY_OFFSET, TROLLEY_HALF_L, TROLLEY_HALF_W } = require("./rackClearance");

function nearestCorridorX(grid, x) {
  return [grid.lcX, grid.ccX, grid.rcX].reduce((a, b) => (Math.abs(a - x) < Math.abs(b - x) ? a : b));
}

// Push or pull (docs/sim/movement-behaviour.md): the picker walks towards its trolley or away from it (cart.js). It
// changes only where the picker stops and turns its body round while the trolley stays (turnBack).
const BODY_TURN_RATE = 2.4; // rad/s, C: the kernel's unloaded / narrow-turn-from-rest yaw limit (movement/index.js)
const REGRIP_S = 0.75; // s, C: let go of the handle and take it again on the other side of the body
const REVERSE_MIN_DX = 0.35; // m: a goal at least this far behind decides the travel direction
const BEHIND = 2.2; // rad: a way on this far round is taken by turning back, not by swinging the trolley round
const CURVE = 0.9; // m, C: widest arc the trolley is steered round a corner on; the smallest is a turn on the spot
const TIGHT = 0.35; // m
const STEP_BACK = 1.2; // m, C: this far a picker steps back with the trolley instead of turning round
const LATERAL = 0.9; // m/s2 across an arc: speed at most sqrt(LATERAL * radius)
const LOOK = 3; // m ahead on the line it steers for, C
const LOOK_NEAR = 1.1; // and in an aisle of two lanes, where it has to be over by the end of its place
const GENTLE = 0.15; // rad it turns at most in a tick to get over to a line beside it, C
const LANE = 0.6; // m from the middle of a corridor to the middle of each of its two lanes
const EDGE = 1.0; // m from the corridor's line that a trolley's middle keeps within
// m from the aisle line to the first waiting place at an aisle people may meet in: clear of both lanes and of the
// trolley of whoever waits there facing it.
const MEETING_POCKET = 2.9;
// The agent a motion kernel step sees (movement/index.js step). Every call site builds it with the same keys in the
// same order (this one, the route walk below, vehicles.js advance), so the kernel sees one hidden class; a key a
// site does not use is undefined, which the kernel reads as it read an absent one.
function stepAgent(id, x, z) {
  return { id, x, z, vehicle: undefined, junction: undefined, cart: true, narrow: true, narrowTurn: true, queue: undefined,
    passThrough: undefined, nextGoal: undefined, inStaging: undefined, load: undefined, turning: undefined };
}


// The picker stands: its trolley stands with it.
function stand(state, x, z, heading, extra) {
  state.prevTrolley = state.trolley;
  state.prevHeading = heading;
  state.trolleyFresh = true;
  state.heading = heading;
  state.vx = state.vz = 0;
  return { nx: x, nz: z, travel: 0, heading, ttc: Infinity, stoppedBehind: undefined, limiter: undefined, trolley: state.trolley,
    yielding: undefined, reversing: undefined, arrived: false, vetoed: undefined, ...extra };
}

// Nobody walks into anybody: a step that brings body or trolley closer than GAP to another picker's, and closer than they
// are, is not taken. Who is in the way makes room (makeRoom), or this one goes another way round.
const GAP = 0.06, CLOSE = 0.02; // m; CLOSE: shuffling past, slowly
// Right of way: who comes out of an aisle or works in it before who is outside, then the lower number.
const rankOf = (grid, id) => (grid.agentAisle.has(id) || grid.motion.state(id).inRow ? 0 : 1000) + (Number(String(id).slice(1)) || 0);
// Pickers step one after the other: who has stepped in this tick stands where its trolley is now, not where the list of
// this tick (p) has it. Two who both looked at the list alone would step into each other.
function standsNow(p, cart) {
  if (!cart) return p;
  const at = bodyOf(cart.x, cart.z, cart.heading);
  return Math.hypot(at.x - p.x, at.z - p.z) < 0.7 ? at : p;
}
function keepOff(grid, ctx, before, result, wish) {
  const { id, x, z, dt, state, everybody, speed } = ctx;
  const states = grid.motion.states;
  let who = null, worst = Infinity;
  if (result.travel > 1e-6 || state.trolley !== before.trolley) for (let i = 0; i < everybody.length; i++) {
    const p = everybody[i];
    if (p.vehicle && p.id !== id && Math.abs(p.x - x) < 6 && Math.abs(p.z - z) < 6) {
      const h = states.get(p.id).heading ?? 0, gap = truckGap(p.x, p.z, h, { x: result.nx, z: result.nz }, state.trolley);
      if (gap < (ctx.rank === undefined ? 0.12 : TRUCK_CLOSE) && gap < worst && gap < truckGap(p.x, p.z, h, { x, z }, before.trolley) - 1e-6) { who = p.id; worst = gap; }
      continue;
    }
    if (p.id === id || p.active === false || Math.abs(p.x - x) > 4 || Math.abs(p.z - z) > 4) continue;
    const s = states.get(p.id), theirs = s ? s.trolley : null, them = standsNow(p, theirs), gap = pickerRoom({ x: result.nx, z: result.nz }, state.trolley, them, theirs);
    if (gap >= (ctx.rank === undefined ? GAP : CLOSE) || gap >= worst) continue;
    const now = pickerRoom({ x, z }, before.trolley, them, theirs);
    if (gap >= now - 1e-6) continue; // further apart
    who = p.id; worst = gap;
  }
  // Nobody in the way and yet no step: a rack end is. It frees itself (makeRoom).
  state.stuckFor = !who && !result.limiter && result.travel < 1e-3 && Math.abs(wrap(state.trolley.heading - before.trolley.heading)) < 1e-3 ? state.stuckFor + dt : 0;
  // Held up: by whom, for how long, and which way it would go.
  const by = who || (result.travel < 0.02 && Math.abs(wrap(state.trolley.heading - before.trolley.heading)) < 0.02 ? result.limiter : null);
  state.truckFor = by && by[0] === "F" ? state.truckFor + dt : 0;
  if (by && by[0] === "P") {
    state.heldFor = state.heldBy ? state.heldFor + dt : dt;
    state.heldBy = by;
    state.heldRank = ctx.rank ?? rankOf(grid, id);
    // The very step that was refused, and the way on.
    state.wish = wish && [{ body: { x: result.nx, z: result.nz }, cart: state.trolley }, ...wayAhead(before.trolley, state.tmode, wish, dt, speed)];
  } else free(state);
  if (!who) return result;
  // Not taken at all: everything the step changed goes back.
  state.trolley = before.trolley;
  state.over = before.over;
  state.overAt = before.overAt;
  grid.motion.stop(id);
  return stand(state, x, z, before.heading, { limiter: who, stoppedBehind: null, yielding: result.yielding, vetoed: true });
}
// s its trolley has been within half a metre although it wants on; not while it waits for its turn at an aisle.
function lingers(grid, { state }) {
  const now = grid.now, a = state.still, { x, z } = state.trolley;
  if (!a || now - a.seen > 1 || Math.hypot(a.x - x, a.z - z) > 0.5 || (state.idle && now - state.idle.at < 1)) state.still = { x, z, since: now, seen: now };
  else a.seen = now;
  return now - state.still.since;
}
function free(state) {
  state.heldBy = undefined;
  state.heldFor = 0;
  state.wish = undefined;
}

// Where body and trolley would be over the next two seconds, going on as they want to now.
function wayAhead(T, tmode, wish, dt, speed) {
  const side = wish.nudge ? Math.hypot(wish.nudge.x, wish.nudge.z) : 0;
  const out = [], on = tmode === "pull" ? -1 : 1;
  const most = TURN * dt, turn = Math.max(-most, Math.min(most, wish.turn || 0)), roll = Math.abs(wish.turn) > 1e-3 && !wish.roll ? 0 : Math.max(wish.roll, 0.8 * speed * dt);
  let { x, z, heading } = T, left = Math.abs(wish.turn || 0);
  for (let k = 1; k <= 8; k++) {
    if (left > 0) heading += turn;
    left -= Math.abs(turn);
    const go = left > 0 ? roll : Math.max(roll, 0.8 * speed * dt);
    x += on * go * Math.cos(heading);
    z += on * go * Math.sin(heading);
    const over = side && Math.max(0, Math.min(NUDGE * dt, side - (k - 1) * NUDGE * dt)) / side;
    if (over) { x += wish.nudge.x * over; z += wish.nudge.z * over; }
    if (k === 1 || k % 2 === 0) out.push({ body: bodyOf(x, z, heading), cart: { x, z, heading } });
  }
  return out;
}

// And straight on from there, some metres further.
function wayOn({ cart }, tmode) {
  const on = tmode === "pull" ? -1 : 1, c = on * Math.cos(cart.heading), s = on * Math.sin(cart.heading);
  return [0.8, 1.6, 2.4, 3.2, 4].map((d) => { const x = cart.x + d * c, z = cart.z + d * s; return { body: bodyOf(x, z, cart.heading), cart: { x, z, heading: cart.heading } }; });
}

// Somebody with the right of way is held up by this picker: it shuffles aside, a few steps on or back or over to one side,
// and stands there until they are past. When the place it needs is taken, whoever stands there makes room in turn, for the
// same right of way (priority inheritance). First goes who has the lower number; who only waits makes room for everybody.
const ASK_S = 1; // s held up before somebody is asked
const FACE_S = 4; // s two hold each other up in front of the last row before one steps back
const GIVEN_S = 8; // s a place aside is held at most
const SHUFFLE = 0.5; // m/s
const LINGER_S = 15; // s
const STUCK_S = 2; // s at a rack end before a picker straightens its trolley up
// A way round of its own that has brought it back to where it was is not tried again at once: each time it stands longer.
const AGAIN_S = 5, AGAIN_MAX_S = 30; // s
function inVain(grid, { tried: t, trolley: T }) {
  return Boolean(t) && Math.hypot(t.x - T.x, t.z - T.z) < 0.8 && grid.now - t.at < Math.min(AGAIN_MAX_S, AGAIN_S * 2 ** t.times);
}

function makeRoom(grid, ctx) {
  const { id, x, z, dt, state, racks, solids, everybody } = ctx, states = grid.motion.states, mine = state.idle && grid.now - state.idle.at < 1 ? state.idle : null;
  const other = state.heldBy && states.get(state.heldBy);
  // Between racks there is no other way; in front of the last row there is.
  const his = other && other.trolley, still = Boolean(his) && grid.now - other.walkedAt > 0.6;
  const open = atFront(grid, x, z) && atFront(grid, state.trolley.x, state.trolley.z), bound = (state.inRow || (grid.agentAisle.has(id) && !outside(grid, ctx, state.trolley))) && !open;
  // Behind somebody at work who stands, or whose trolley stands, where this one has to or its trolley: that takes as long
  // as it takes.
  const cart = ctx.goal.x + Math.sign(state.trolley.x - x) * TROLLEY_OFFSET;
  const turn = still && ctx.goal.stopIndex >= 0 && atFront(grid, his.x, his.z) && (Math.min(Math.abs(his.x - ctx.goal.x), Math.abs(bodyOf(his.x, his.z, his.heading).x - ctx.goal.x)) < 1.5 || Math.abs(his.x - cart) < 2 * TROLLEY_HALF_L + 0.05) && Math.abs(ctx.goal.z - grid.io.z) < 0.3 && grid.agentAisle.has(state.heldBy);
  // Who lets a truck pass goes on in a moment.
  const waits = Boolean(other && other.given) && other.given.to[0] === "F" && state.heldFor < TRUCK_WAIT_S;
  const resting = still && !turn && !waits && state.heldFor > STUCK_S && (!grid.agentAisle.has(state.heldBy) || atFront(grid, his.x, his.z));
  // A step on, a step back, over and over; or the trolley swung to and fro on the spot.
  const lost = (lingers(grid, ctx) > LINGER_S || (state.swing && state.swing.times >= SWINGS && grid.now - state.swing.at < SWING_S)) && !turn;
  // Askew against a rack end on its way in, nobody near: that is not waiting, wherever it is.
  const jammed = state.stuckFor > STUCK_S && Math.abs(Math.sin(2 * state.trolley.heading)) > 0.05;
  if ((state.stuckFor > STUCK_S || resting || lost) && !state.given && (!bound || jammed) && !(mine && outside(grid, ctx, state.trolley)) && grid.now > state.noWay && !inVain(grid, state)) {
    // A rack end, or somebody who rests or gets ready there: it works its own way round, to where the way on is free.
    // Not while it waits for its turn out of everybody's way: it stands well there.
    const near = everybody.filter((p) => !p.vehicle && p.id !== id && Math.hypot(p.x - x, p.z - z) < 7), trucks = everybody.filter((p) => p.vehicle && Math.hypot(p.x - x, p.z - z) < 8);
    const goal = ctx.goal, leg = state.leg && state.leg.x === goal.x && state.leg.z === goal.z ? state.leg : null;
    // By the bays the way on is one of their lanes, not the floor between two who rest there.
    const stg = grid.stagingZone(), lane = Math.abs(goal.z - stg.laneZ) < 0.1 || Math.abs(goal.x - stg.laneX) < 0.1;
    const free = (far) => (body, cart, fits) => {
      // The trolley behind or ahead of it: it takes the bar from the other side when that is all it takes.
      const front = (goal.x - cart.x) * Math.cos(cart.heading) + (goal.z - cart.z) * Math.sin(cart.heading), on = Math.sign(front) || 1;
      const c = on * Math.cos(cart.heading), s = on * Math.sin(cart.heading), left = Math.abs(front);
      if (Math.abs(Math.sin(2 * cart.heading)) > 0.05 || left < 0.4 || (leg && leg.alongX !== Math.abs(c) > 0.7) || !(jammed || outside(grid, body, cart))) return false;
      if (lane && Math.abs((goal.x - cart.x) * s - (goal.z - cart.z) * c) > 1.2) return false;
      for (let d = 0.3; d <= Math.min(left, far); d += 0.3) {
        const to = { x: cart.x + d * c, z: cart.z + d * s, heading: cart.heading };
        if (!fits(to, bodyOf(to.x, to.z, to.heading))) return false;
      }
      return true;
    };
    // Room for some metres on, not into the next corner, if there is such a place.
    const found = wayOut(grid, id, state, free(3.5), near, solids, trucks) || wayOut(grid, id, state, free(1.5), near, solids, trucks, lost ? 25000 : undefined) || wayOut(grid, id, state, free(1.5), near.filter((p) => !movable(grid, states.get(p.id), p, rankOf(grid, id))), solids, trucks);
    // A hand's breadth further on is where it is stuck already: whoever stands there is asked, then. To one side it may be
    // all it takes past the end of a trolley.
    const at = found && found[found.length - 1], T = state.trolley, over = at ? Math.abs((at.z - T.z) * Math.cos(T.heading) - (at.x - T.x) * Math.sin(T.heading)) : 0;
    const way = found && ((jammed && found.length > 1) || (lost && over > 0.1) || Math.hypot(at.x - T.x, at.z - T.z) > 0.2 || Math.abs(wrap(at.heading - T.heading)) > 0.2) ? found : null;
    const t = state.tried, again = t && grid.now - t.at < 2 * AGAIN_MAX_S && Math.hypot(t.x - T.x, t.z - T.z) < 0.8;
    // It has just come back from there.
    const same = way && again && grid.now - t.at < AGAIN_MAX_S && Math.hypot(at.x - t.to.x, at.z - t.to.z) < 0.2 && Math.abs(wrap(at.heading - t.to.heading)) < 0.2;
    state.stuckFor = 0;
    if (way && !same) {
      state.still = undefined;
      state.tried = { x: again ? t.x : T.x, z: again ? t.z : T.z, to: { x: at.x, z: at.z, heading: at.heading }, at: grid.now, times: again ? t.times + 1 : 0 };
      state.given = { ...way[way.length - 1], first: undefined, to: id, rank: rankOf(grid, id), since: grid.now, way, row: false };
    } else state.noWay = grid.now + (lost ? 10 : 2);
  }
  if (state.given && state.given.to === id) {
    const g = state.given, m = shuffleTo(grid, ctx, g, null, "finding a way round");
    if (grid.now - g.since > 2 * GIVEN_S || state.stuckFor > STUCK_S || Math.hypot(g.x - state.trolley.x, g.z - state.trolley.z) + Math.abs(wrap(g.heading - state.trolley.heading)) < 0.04) state.given = state.swing = undefined; // from here on afresh
    return m;
  }
  // In an aisle everybody goes the same way, one behind the other: who is in one goes on, and is not pushed along.
  // Under way to a place it was given it stays with what held when it got it.
  let row = state.given ? state.given.row : (state.inRow && !mine) || (atTheFace(grid, ctx) && !outside(grid, ctx, state.trolley)), T = state.trolley, now = grid.now;
  const cx = nearestCorridorX(grid, x), inAt = (body, cart) => (Math.abs(body.x - cx) > Math.abs(cart.x - cx) ? body.x : cart.x);
  const first = grid.agentQueuedAisle.get(id) || grid.claims.get(id);
  let by = null, rank = Infinity, inMouth = false;
  for (const p of everybody) {
    const s = p.vehicle || p.id === id ? null : states.get(p.id);
    if (!s || s.heldBy !== id || s.heldFor <= ASK_S || !s.wish || s.heldRank >= rank) continue;
    // Face to face out of two aisles: one goes back into its own; the other one when that one cannot.
    // So does whoever stands in the mouth of an aisle somebody comes out of.
    const mouth = state.inRow && !grid.agentAisle.has(id) && grid.agentAisle.has(p.id);
    const facing = mouth || state.inRow && (s.inRow || grid.agentAisle.has(p.id)) && (Math.abs(p.z - z) > 0.9 || (inAt(p, s.trolley) - cx) * (inAt(ctx, T) - cx) < 0);
    // Each in the other's way in front of the last row: one steps back.
    const both = state.heldBy === p.id ? Math.min(state.heldFor, s.heldFor) : 0;
    const locked = !state.inRow ? (state.given && state.given.to === p.id) || both > FACE_S
      // Head to head with one of them still in a row: after a while the later one goes back, or the other when it cannot.
      : both > ROW_S * (s.heldRank < rankOf(grid, id) ? 1 : 2) || Boolean(state.given && state.given.to === p.id);
    if (row && !facing && !locked && s.heldRank !== TRUCK_RANK) continue;
    // Two who wait for the same aisle send nobody away, unless one of them is still coming out of another.
    if (mine ? !s.given && !s.inRow && !grid.agentAisle.has(p.id) && s.idle && now - s.idle.at < 1 && s.idle.key === mine.key : s.heldRank >= rankOf(grid, id) && s.noPlace <= now && !inShared(grid, p.id) && Math.min(s.heldFor, state.heldFor) < LATE_S && !mouth) continue;
    // Who waits in the queue behind it waits for it to go in, and does not send it away.
    if (!mine && s.idle && now - s.idle.at < 1 && s.idle.key === first) continue;
    // Nor does who waits for it to be gone from the mouth.
    if (!mine && state.out && s.idle && now - s.idle.at < 1 && s.idle.key === state.out.aisleId) continue;
    by = p; rank = s.heldRank; inMouth = mouth;
  }
  // Out into the corridor and to one side; in front of the last row over to the open side, when there was no room on or back.
  if (by && !state.given && (inMouth || (row && !state.inRow && now > state.noPlace && now - state.noPlace < NO_ROOM_S))) row = false;
  // A truck that comes goes before everybody on foot.
  const ways = trucksNear(grid, everybody, row ? null : id, x, z, state.given && state.given.to[0] === "F" ? state.given.to : state.truckFor > 3 && blockerOf(grid, id), id, state.given && state.given.to), inWay = ways.find((w) => !clearOf(w, { x, z }, T));
  if (row && !by && !(state.given && state.given.to[0] === "F") && (!inWay || fromWay(inWay, x, z) > 4)) { state.given = undefined; return null; }
  if (inWay) rank = TRUCK_RANK;
  let g = state.given;
  const who = inWay ? inWay.id : by && by.id, wish = by && states.get(by.id).wish, theirs = by && states.get(by.id).trolley;
  const offTruck = (body, cart) => ways.every((w) => clearOf(w, body, cart));
  const offThem = (body, cart) => !by || (pickerRoom(body, cart, by, theirs) >= 0.1 && wish.every((w) => pickerRoom(body, cart, w.body, w.cart) >= 0.1));
  // Out of its way for good if there is such a place, not on ahead of it.
  const later = by && wish.length > 1 ? wayOn(wish[wish.length - 1], states.get(by.id).tmode) : [];
  const offLater = (body, cart) => offThem(body, cart) && later.every((w) => pickerRoom(body, cart, w.body, w.cart) >= 0.1);
  if (g && !state.inRow) grid.dropClaim(id); // it does not hold an aisle meanwhile
  const done = g && Math.hypot(g.x - T.x, g.z - T.z) < 0.05;
  if (who && now > state.noPlace && (!g || now - g.since > (g.way ? 2 : 1) * GIVEN_S || !offTruck(bodyOf(g.x, g.z, g.heading), g) || (done && !offThem({ x, z }, T)))) {
    const near = everybody.filter((p) => !p.vehicle && p.id !== id && Math.hypot(p.x - x, p.z - z) < 7);
    // The mouth of an aisle will do when there is nothing else.
    const atMouth = (_, body, cart) => !isInRow(grid, { racks, x: body.x, z: body.z, state: { trolley: cart } });
    const trucks = everybody.filter((p) => p.vehicle && Math.hypot(p.x - x, p.z - z) < 8);
    // Who asks for the room cannot step away itself: they would wait for each other.
    const fixed = near.filter((p) => (by && p.id === by.id) || !movable(grid, states.get(p.id), p, rank));
    const find = (clear, others, ok = outside) => shufflePlace(grid, id, state, (body, cart) => clear(body, cart) && (row || ok(grid, body, cart)), others, solids, row, trucks);
    const both = (body, cart) => offTruck(body, cart) && offThem(body, cart);
    const vain = g && !done && !g.way;
    const long = (body, cart) => offTruck(body, cart) && offLater(body, cart);
    // Not pushed along in front of somebody who comes after it: some metres on, it works itself out of their way for good.
    if (by && !(state.drift && state.drift.to === who && now - state.drift.at < 2 * GIVEN_S)) state.drift = { to: who, x, z, at: now };
    if (by) state.drift.at = now;
    const off = by && !row && Math.hypot(state.drift.x - x, state.drift.z - z) > DRIFT &&
      wayOut(grid, id, state, (body, cart) => long(body, cart) && outside(grid, body, cart), near, solids, trucks);
    const at = off ? null : !vain && (find(long, near) || find(long, fixed) || find(both, near)) || find(both, fixed) || (inWay && ((by && find(offTruck, fixed)) || find(offTruck, fixed, atMouth))) || (by && !inWay && find(both, fixed, atMouth));
    const way = off || (!at || vain) && !row && wayOut(grid, id, state, (body, cart) => both(body, cart) && outside(grid, body, cart), near, solids, trucks);
    if (at && !way) g = state.given = { ...at, to: who, rank, since: now, way: undefined, row };
    else if (way) g = state.given = { ...way[way.length - 1], first: undefined, to: who, rank, since: now, way, row };
    else { g = state.given = undefined; state.noPlace = now + 1; }
  }
  if (!g) return null;
  if (g.to[0] === "P") {
    const p = everybody.find((q) => q.id === g.to);
    if (now - g.since > (g.way ? 2 : 1) * GIVEN_S || !p || (!by && apart(ctx, T, p, states.get(p.id).trolley) > GONE)) { state.given = undefined; return null; }
    return shuffleTo(grid, ctx, g, g.to, `making room for ${g.to}`);
  }
  if (!inWay) { // out of the truck's way: it stands until the truck has gone by
    const way = ways.find((w) => w.id === g.to);
    // Not back into it a moment later, while the truck stands there waiting to turn off, or out of the aisle in front of it.
    const intoIt = way && now - g.since < (row ? GIVEN_S : TRUCK_WAIT_S) && wayOn({ cart: T }, state.tmode).concat(aStep({ cart: T })).some((w) => !clearOf(way, w.body, w.cart));
    // It stands there and waits for an aisle somebody works in: past it, then.
    const held = grid.waitState.get(g.to), stands = held && held.kind === "grid" && held.blockedBy && held.blockedBy !== id && held.blockedFor > TRUCK_WAIT_S && now - g.since > TRUCK_WAIT_S;
    // Or it waits for this one to be done in its aisle: on with that, not waiting for each other.
    const forMe = row && held && held.kind === "grid" && held.blockedBy === id && now - g.since > GIVEN_S;
    if (!intoIt && (stands || forMe || !way || Math.min(fromWay(way, x, z), fromWay(way, T.x, T.z)) > PASSES)) { state.given = undefined; return null; }
  }
  // Clear of it: no longer in the way of a truck that waits for the floor in front of the last row.
  const front = grid.front();
  if (front && done && !inWay) grid.getAisle(front.id).through.delete(id);
  return shuffleTo(grid, ctx, g, g.to, `aside for forklift ${g.to}`);
}
// A step on, a step back.
const aStep = ({ cart: { x, z, heading } }) => [-0.8, -0.4, -0.2, 0.2, 0.4].map((d) => { const X = x + d * Math.cos(heading), Z = z + d * Math.sin(heading); return { body: bodyOf(X, Z, heading), cart: { x: X, z: Z, heading } }; });
// Between the others of a two-lane aisle (autonomy.js) nobody makes room.
// On the open floor in front of the last row, its pick line and what is a step nearer to the rack included.
const atFront = (grid, x, z) => { const f = grid.front(); return Boolean(f) && z > f.line - 0.9 && z < f.line + 3.5 && x > grid.ccX + 1.6 && x < grid.rcX - 1.6; };
const inShared = (grid, id) => { const at = grid.agentAisle.get(id); return Boolean(at && grid.nav && grid.nav.shared(at.aisleId)); };
const blockerOf = (grid, id) => { const w = grid.waitState.get(id); return w && w.blockedBy; };
const TRUCK_RANK = -1;
const askedForTruck = (grid, id, x, z, everybody) => everybody.some((p) => {
  const s = p.vehicle || Math.abs(p.x - x) > 4 || Math.abs(p.z - z) > 4 ? null : grid.motion.states.get(p.id);
  return Boolean(s && s.heldBy === id && s.heldRank === TRUCK_RANK && s.heldFor > ROOM_S);
});
const TRUCK_WAIT_S = 45; // s somebody waits clear of a truck's way before trying again
const PLACE_KEPT_S = 15; // s held up before it loses its place in a queue
const AFTER_YOU_S = 10; // s held up by somebody in the same queue before letting them go first
const ROW_S = 15; // s
const NO_ROOM_S = 5; // s after a search that found no room to step on or back
const ROOM_S = 3; // s in the way of a truck at the end of a two-lane aisle before going back in
const LATE_S = 20; // s two are held up before it no longer matters who goes first: whoever can makes room
const DRIFT = 2; // m, C
const GONE = 3; // m between two pickers, trolleys included: the one that was made room for is past
const apart = (a, A, b, B) => Math.min(Math.hypot(a.x - b.x, a.z - b.z), Math.hypot(A.x - b.x, A.z - b.z), B ? Math.min(Math.hypot(a.x - B.x, a.z - B.z), Math.hypot(A.x - B.x, A.z - B.z)) : Infinity);
const PASSES = 2.4; // m from its way: a truck is still going past

// One tick of shuffling the trolley to g = { x, z, heading, rank }, as it stands; standing there when it is reached.
function shuffleTo(grid, ctx, g, who, reason) {
  if (g.first !== undefined) { // turned on the spot first
    const T = ctx.state.trolley, left = wrap(g.first - T.heading);
    if (Math.abs(left) > 0.02) g = { x: T.x, z: T.z, heading: g.first, rank: g.rank };
    else g.first = undefined;
  }
  if (g.way) { // by a way of several moves
    const T = ctx.state.trolley, near = (w) => Math.hypot(w.x - T.x, w.z - T.z) < 0.02 && Math.abs(wrap(w.heading - T.heading)) < 0.02;
    while (g.way.length > 1 && near(g.way[0])) g.way.shift();
    g = { ...g.way[0], rank: g.rank };
  }
  const { id, x, z, dt, state, solids } = ctx;
  state.over = 0; // how far it kept beside its line before does not count from here
  const T = state.trolley, face = facingOf(state), dx = g.x - T.x, dz = g.z - T.z, on = dx * Math.cos(face) + dz * Math.sin(face), over = -dx * Math.sin(face) + dz * Math.cos(face);
  const before = { trolley: T, heading: state.heading ?? face, over: state.over, overAt: state.overAt }, turn = wrap(g.heading - T.heading);
  const done = (m) => { if (reason) { grid.recordWait(id, m.nx, m.nz, dt, who, reason); m.yielding = true; } return m; };
  if (Math.abs(on) < 0.02 && Math.abs(over) < 0.02 && Math.abs(turn) < 0.02) return done(stand(state, x, z, before.heading));
  // Some way back: it turns round at the bar and walks there forwards.
  if (on < -1.2 && Math.abs(turn) < 0.1) { turnBack(state); return done(reversalTick(state, x, z, dt)); }
  // Straight there, all of it ending together (aside.js wayFree looked at that way).
  if (Math.abs(on) < 0.1 && swingsBack(grid, state, turn)) return done(stand(state, x, z, before.heading));
  const part = Math.min(1, dt / Math.max(Math.abs(on) / SHUFFLE, Math.abs(over) / NUDGE, Math.abs(turn) / TURN)), want = { turn: turn * part, roll: on * part };
  const moved = moveCart(state, x, z, { ...want, nudge: { x: -over * part * Math.sin(face), z: over * part * Math.cos(face) } }, solids, dt, ctx.speed);
  return done(keepOff(grid, { ...ctx, rank: g.rank }, before, { nx: moved.body.x, nz: moved.body.z, travel: Math.hypot(moved.body.x - x, moved.body.z - z), heading: state.heading,
    ttc: Infinity, stoppedBehind: undefined, limiter: undefined, trolley: state.trolley, yielding: undefined, reversing: undefined, arrived: false }, want));
}
// Can be asked to make room itself: walking or waiting, and of lower right of way.
const movable = (grid, s, p, rank) => Boolean(s && s.trolley && grid.now - s.walkedAt < 0.6 && (rank === TRUCK_RANK || !grid.agentAisle.has(p.id)) && (rankOf(grid, p.id) > rank || (s.idle && grid.now - s.idle.at < 1)));

// Turning back: the picker stops, turns its body in place through PI at BODY_TURN_RATE, takes the bar again for REGRIP_S
// and walks on in the other mode. The trolley does not move meanwhile.
function turnBack(state) {
  state.rev = { to: state.tmode === "pull" ? "push" : "pull", hb: wrap(facingOf(state) + Math.PI), wait: REGRIP_S };
}
function reversalTick(state, x, z, dt) {
  const r = state.rev, h0 = state.heading ?? r.hb, d = wrap(r.hb - h0);
  const step = Math.max(-BODY_TURN_RATE * dt, Math.min(BODY_TURN_RATE * dt, d));
  if (Math.abs(d - step) < 1e-9) r.wait -= dt;
  if (r.wait <= 1e-9) {
    state.tmode = r.to;
    state.rev = null;
  }
  return stand(state, x, z, Math.round(wrap(h0 + step) * 1e10) / 1e10, { stoppedBehind: null, limiter: null, reversing: true });
}

// --- Steering -------------------------------------------------------------------------------------------------------
// A way is a line along x or z the trolley's middle keeps to, walked in one direction: { along: "x" | "z", at, dir }.

const headingOn = (line) => (line.along === "x" ? (line.dir > 0 ? 0 : Math.PI) : line.dir * Math.PI / 2);

// The two lanes of the corridor at cx: their middle and how far each is from it.
function lanes(cx, racks) {
  let lo = cx - EDGE, hi = cx + EDGE;
  for (const k of racks) {
    if (k.x1 <= cx) lo = Math.max(lo, k.x1 + TROLLEY_HALF_W + 0.05);
    if (k.x0 >= cx) hi = Math.min(hi, k.x0 - TROLLEY_HALF_W - 0.05);
  }
  return { lo, hi, mid: (lo + hi) / 2, off: Math.min(LANE, (hi - lo) / 2) };
}
// Where to walk in it, keeping right. dir: way along z; id only shifts a picker a hand's breadth.
function laneX(grid, id, cx, dir, racks) {
  const { mid, off } = lanes(cx, racks);
  return mid - dir * (off + grid.laneBiasFor(id) * 0.15);
}

// Turn and roll of this tick to get onto a line and along it. roll: m the motion kernel allows.
// Null when the way on lies behind.
function steer(T, face, line, roll, dt, curve, behind, look) {
  const to = headingOn(line), off = line.at - (line.along === "x" ? T.z : T.x), a = wrap(to - face);
  // Across the way on: the side of the line it is on (positive: to the left of the way, turning that way).
  const left = line.along === "x" ? off * line.dir : -off * line.dir;
  if (Math.abs(a) > behind) return null;
  // Steering needs way on: standing still, the trolley is not swung about. The last foot to the line it drifts over on its
  // castors; only for what is more than that it is turned, and that much less the nearer it gets.
  if (Math.abs(a) <= 0.5) {
    const most = Math.min(look < LOOK ? TURN : GENTLE, roll / TIGHT), more = Math.sign(left) * Math.max(0, Math.abs(left) - DRIFT_OVER), turn = wrap(to + Math.atan2(more, look) - face);
    return { turn: Math.abs(a) <= 0.2 && !more ? a : Math.max(-most, Math.min(most, turn)), roll, over: left };
  }
  // Heading for the line at an angle: one arc that ends on it, r = off / (1 - cos a).
  const towards = -Math.sin(a) * left > 0.05 * Math.abs(left) && Math.abs(left) > 0.04;
  // Not on away from it while it looks back: round first.
  if (towards && Math.abs(a) > 1.7) return { turn: a, roll: 0 };
  const r = towards ? Math.abs(left) / (1 - Math.cos(a)) : 0;
  const widest = curve < TIGHT ? 0.03 : curve;
  if (r > (Math.abs(a) > 1.4 ? widest + 0.02 : 2 * widest)) return { turn: 0, roll: Math.min(roll, Math.max(0.05, (r - widest) * (1 - Math.cos(a)) / Math.max(0.2, Math.abs(Math.sin(a))))) };
  if (r < TIGHT) return { turn: a, roll: 0 };
  const go = Math.min(roll, Math.sqrt(LATERAL * r) * dt, TURN * dt * r);
  return { turn: Math.sign(a) * go / r, roll: go };
}

const DRIFT_OVER = 0.25; // m, C
const SWING_S = 2, SWINGS = 2; // s, times, C
function swingsBack(grid, state, turn) {
  if (Math.abs(turn) < 0.05) return false;
  const s = state.swing, sign = Math.sign(turn);
  if (s && s.sign !== sign && grid.now - s.at < SWING_S) return true;
  const T = state.trolley, here = s && s.sign !== sign && grid.now - s.at < 2 * SWING_S && Math.hypot(T.x - s.x, T.z - s.z) < 0.3;
  state.swing = { sign, at: grid.now, times: here ? s.times + 1 : s && s.sign === sign ? s.times : 0, x: T.x, z: T.z };
  return false;
}

// Past somebody: the kernel's wish to keep `by` metres to the right of where the trolley is becomes a shift of the line,
// which grows and goes back at walking pace and in a corridor never leaves its lanes.
const SHIFT = 0.6; // m/s
const SIDE_S = 2; // s it keeps to the side it has chosen, C
function beside(grid, { id, state, racks, dt, everybody, solids }, line, by) {
  const cx = nearestCorridorX(grid, line.at), truck = line.along === "x" ? truckOnLane(grid, state, line, everybody) : Math.abs(line.at - cx) < 1.2 && truckInLane(grid, state, line, cx, racks, everybody);
  if (truck) { state.over = 0; return { ...line, at: truck }; }
  const T = state.trolley, right = line.along === "x" ? line.dir : -line.dir, now = line.along === "x" ? T.z : T.x;
  const other = by && state.overDir && Math.sign(by) !== state.overDir && grid.now - state.overAt < SIDE_S; // not left and right in turn
  let to = by ? now + by * right - line.at : 0, lane = false;
  if (line.along === "z") {
    const { lo, hi, mid, off } = lanes(nearestCorridorX(grid, line.at), racks);
    lane = Math.abs(line.at - mid) < off + 0.2;
    if (lane) to = Math.max(lo, mid - off - 0.1, Math.min(hi, mid + off + 0.1, line.at + to)) - line.at;
  } else to = Math.max(-0.8, Math.min(0.8, to));
  // Not over into a rack or a table, or into somebody who stands beside the line.
  const h = headingOn(line), ahead = (over) => [0.6, 1.4, 2.2].map((d) => (line.along === "x" ? { x: T.x + line.dir * d, z: line.at + over, heading: h } : { x: line.at + over, z: T.z + line.dir * d, heading: h }));
  // Where there is no room to go further over it stays as far over as it is, and is not back on its line at every other step.
  const rack = (over) => ahead(over).some((c) => trolleyRackOverlap(c.x, c.z, h, solids).pen > 0);
  if (to && !lane && rack(to)) to = state.over && !rack(state.over) ? state.over : 0;
  const stands = (by || state.over) && everybody.filter((p) => { const s = p.vehicle || p.id === id ? null : grid.motion.states.get(p.id); return s && s.trolley && grid.now - s.walkedAt > 0.6 && Math.abs(p.x - T.x) < 5 && Math.abs(p.z - T.z) < 5; });
  const into = (over) => ahead(over).some((c) => stands.some((p) => pickerRoom(bodyOf(c.x, c.z, h), c, p, grid.motion.states.get(p.id).trolley) < 0.05));
  // Somebody just passed: a moment longer on that side; and no answer to every hand's breadth.
  if (other) to = state.over;
  else if (by) { state.overAt = grid.now; state.overDir = Math.sign(by); }
  else if (state.overAt !== undefined && grid.now - state.overAt < 1) to = state.over;
  if (Math.abs(to - state.over) < 0.12 && to) to = state.over;
  if (to && stands && stands.length && into(to) && !into(0)) to = into(state.over) ? 0 : state.over;
  state.over += Math.max(-SHIFT * dt, Math.min(SHIFT * dt, to - state.over));
  if (Math.abs(state.over) < 1e-9) state.over = 0;
  return state.over ? { ...line, at: line.at + state.over } : line;
}

// Past a truck that stands in the corridor: as close to the racks on this side as it takes. The line, or 0.
function truckInLane(grid, state, line, cx, racks, everybody) {
  const T = state.trolley;
  for (const f of everybody) {
    if (!f.vehicle) continue;
    const along = (f.z - T.z) * line.dir;
    if (Math.abs(f.x - cx) > 1.2 || along < -3.5 || along > 6 || Math.abs(Math.cos(grid.motion.state(f.id).heading ?? 0)) > 0.3) continue;
    let lo = cx - 1.5, hi = cx + 1.5;
    for (const k of racks) {
      if (k.x1 <= cx) lo = Math.max(lo, k.x1 + TROLLEY_HALF_W + 0.05);
      if (k.x0 >= cx) hi = Math.min(hi, k.x0 - TROLLEY_HALF_W - 0.05);
    }
    const off = 0.5 + TROLLEY_HALF_W + 0.17, at = line.at < f.x ? f.x - off : f.x + off;
    return Math.max(lo, Math.min(hi, line.at < f.x ? Math.min(line.at, at) : Math.max(line.at, at)));
  }
  return 0;
}

// And past one on the lane between the packing tables and the bays, which trucks drive a little further north.
function truckOnLane(grid, state, line, everybody) {
  if (Math.abs(line.at - grid.stagingZone().laneZ) > 0.1) return 0;
  const T = state.trolley;
  for (const f of everybody) {
    const along = f.vehicle ? (f.x - T.x) * line.dir : Infinity, off = f.z - line.at;
    if (off < 0.1 && off > -1.1 && along > -3.5 && along < 6 && Math.abs(Math.sin(grid.motion.state(f.id).heading ?? 0)) < 0.3) return f.z + 0.5 + TROLLEY_HALF_W + 0.27;
  }
  return 0;
}

const gaveWay = (grid, p, id) => { const s = p.vehicle ? null : grid.motion.states.get(p.id); return Boolean(s && s.given && s.given.to === id); };

// Which line it takes depends on how it stands, and a step changes that: it does not go back to the line it has just left,
// but on along the new one, to where that was to end. Returns [line, left].
const COURSE_S = 4, COURSE_M = 1; // s, m, C
function onCourse(grid, { state, x, z }, line, left, waits) {
  const T = state.trolley, c = state.course, at = line.along === "x" ? T.x : T.z, same = (l) => l && l.along === line.along && l.dir === line.dir;
  const near = c && grid.now - c.seen < 1 && Math.hypot(c.x - x, c.z - z) < COURSE_M;
  if (!waits && near && !same(c.line) && same(c.was) && grid.now - c.since < COURSE_S) {
    const rest = (c.end - (c.line.along === "x" ? T.x : T.z)) * c.line.dir;
    if (rest > 0.05) { c.seen = grid.now; return [c.line, rest]; }
  }
  if (near && same(c.line)) { c.line = line; c.end = at + line.dir * Math.min(left, 99); c.seen = grid.now; }
  else state.course = { line, was: near ? c.line : null, end: at + line.dir * Math.min(left, 99), since: grid.now, seen: grid.now, x, z };
  return [line, left];
}

// Beside somebody at rest (on a break, at its bay), its way on the other side: which way along x that is, else 0.
const REST_S = 3; // s
function awayFromRest(grid, T, line, p) {
  const s = p.vehicle ? null : grid.motion.states.get(p.id), left = line.along === "x" ? line.dir : line.at - T.x;
  return s && grid.now - s.walkedAt > REST_S && Math.abs(left) > 0.05 && (p.x - T.x) * left < 0 ? left : 0;
}

// One tick along a line. left: m still to go for the trolley's middle (Infinity: walk on at the end). rigid: the trolley
// is in line already and stays so (an aisle); it is only pushed over sideways. to: where the picker itself has to stand.
// keep: no room beside the line to walk round somebody. waits: to where it waits for its turn, which is not put off.
function follow(grid, ctx, line, left, { rigid = false, to = null, safe = null, curve = CURVE, look = LOOK, keep = false, waits = false } = {}) {
  const { id, x, z, peers, dt, speed, state, racks, solids, agent, goal } = ctx, T = state.trolley, face = facingOf(state);
  if (!rigid && !to) [line, left] = onCourse(grid, ctx, line, left, waits);
  // The motion kernel gives the speed (people ahead, acceleration, braking to the end) and how far to keep to one side
  // of somebody. It is asked for the way along the line; turning is this module's.
  const far = Math.max(0, Math.min(left, 12)), way = headingOn(line);
  const looks = state.heading, before = { trolley: T, heading: looks ?? face, over: state.over, overAt: state.overAt, roomAt: state.roomAt };
  state.heading = undefined;
  // Who made room for this one is not in front of it any more: the steps themselves keep clear (keepOff).
  const others = peers.some((p) => gaveWay(grid, p, id)) ? peers.filter((p) => !gaveWay(grid, p, id)) : peers;
  const m = grid.motion.step(agent, others, { x: x + far * Math.cos(way), z: z + far * Math.sin(way) }, dt, speed);
  const aside = far > 0.3 ? wrap(m.heading - way) : 0;
  state.destination = goal;
  state.heading = looks ?? face;
  const nudge = { x: 0, z: 0 };
  let want, aim = wrap(way - face); // aim: how far it still has to turn
  if (rigid) {
    want = { turn: Math.abs(line.at - (line.along === "x" ? T.z : T.x)) < 0.6 ? wrap(way - face) : 0, roll: m.travel };
    if (line.along === "x") nudge.z = line.at - T.z; else nudge.x = line.at - T.x;
  } else {
    const past = keep ? line : beside(grid, ctx, line, Math.abs(aside) > 0.04 ? Math.tan(aside) : 0);
    // Once it steps back it goes on doing so, not a step back and a step on in turn.
    const backs = state.backs && grid.now - state.backs.at < 1 && Math.abs(wrap(state.backs.way - way)) < 0.1;
    want = steer(T, face, past, m.travel, dt, curve, backs ? BEHIND - 1 : BEHIND, look);
    // At the end of the way and still askew: straight, on the spot.
    if (want && left < 0.02 && !want.turn && want.roll < 0.01) want = { turn: wrap(way - face), roll: 0 };
    // Behind somebody it stands, and does not step from side to side.
    if (want && want.roll < 0.005 && m.limiter) { state.over = before.over; want.over = 0; }
    if (want && want.over) {
      if (past.along === "x") nudge.z = past.at - T.z; else nudge.x = past.at - T.x;
    }
  }
  if (to) { nudge.x = to.x - x; nudge.z = to.z - z; }
  if (!want) {
    // The way on lies behind: a few steps back, the trolley following; for more, unless it just did, it turns round.
    const just = state.turned && grid.now - state.turned.at < 6 && Math.hypot(state.turned.x - x, state.turned.z - z) < 0.6;
    if (left > STEP_BACK && !just) {
      state.turned = { x, z, at: grid.now };
      turnBack(state);
      return reversalTick(state, x, z, dt);
    }
    state.backs = { way, at: grid.now };
    aim = wrap(way + Math.PI - face);
    want = { turn: aim, roll: -Math.min(SHUFFLE * dt, Math.max(left, 0.02)) };
  }
  // Making room to turn beside a rack: that first, not on again after every hand's breadth.
  const rest = wrap(way - face);
  if (!rigid && want.roll > 0 && Math.abs(rest) > 0.5 && grid.now - state.roomAt < 0.6) want = { turn: want.turn || rest, roll: 0 };
  // Nobody swings a trolley to and fro on the spot: turned one way, it is not turned back at once.
  if (Math.abs(want.roll) < 0.01 && swingsBack(grid, state, want.turn)) {
    grid.motion.stop(id);
    return stand(state, x, z, before.heading, { ttc: m.ttc, stoppedBehind: m.stoppedBehind, limiter: m.limiter });
  }
  const wish = { turn: want.turn, roll: want.roll, nudge };
  const go = (w) => {
    let moved = moveCart(state, x, z, { ...w, nudge }, solids, dt, speed);
    // Beside a rack on open floor it does not go on just because it cannot turn: away from the rack first.
    // Nor while it makes room to turn: it would be back where it cannot after every step.
    const open = Math.abs(T.x - nearestCorridorX(grid, T.x)) > 2, turns = Math.abs(wrap(state.trolley.heading - T.heading)) > 1e-3;
    const making = grid.now - before.roomAt < 0.6, bent = Math.abs(want.turn) > (making ? 0.02 : 0.1) && !turns && (making || (open && line.along === "z"));
    if (w === want && (want.roll > 0.01 || Math.abs(want.turn) > 0.01) && !rigid && (bent || Math.hypot(moved.body.x - x, moved.body.z - z) < 1e-3)) {
      state.trolley = T;
      state.heading = before.heading;
      state.roomAt = grid.now;
      // A rack end is in the way: over sideways to where there is room to turn, turning as far as it goes.
      const at = safe || (line.along === "x" ? { x: Math.abs(T.z - line.at) < 0.05 ? T.x + line.dir : T.x, z: line.at } : { x: turnRoom(nearestCorridorX(grid, line.at), line.at, x - T.x, racks, !grid.aisleZs.some((cz) => Math.abs(cz - T.z) < 0.12)), z: open ? T.z + line.dir : T.z });
      const over = { x: at.x - T.x, z: at.z - T.z };
      // Or on along the line first: the corner of a packing table behind the picker.
      const on = solids === racks ? [] : line.along === "z" ? [{ x: over.x, z: line.dir }, { x: 0, z: line.dir }] : [{ x: line.dir, z: 0 }];
      for (const n of [over, { x: over.x, z: 0 }, { x: 0, z: over.z }, ...on]) {
        state.trolley = T;
        state.heading = before.heading;
        moved = moveCart(state, x, z, { roll: 0, turn: aim, nudge: n }, solids, dt, speed);
        if (Math.hypot(moved.body.x - x, moved.body.z - z) > 1e-3) break;
      }
    }
    return keepOff(grid, ctx, before, { nx: moved.body.x, nz: moved.body.z, travel: Math.hypot(moved.body.x - x, moved.body.z - z), heading: state.heading,
      ttc: m.ttc, stoppedBehind: m.stoppedBehind, limiter: m.limiter, trolley: state.trolley, yielding: undefined, reversing: undefined, arrived: false,
      vetoed: undefined }, wish);
  };
  const by = state.heldBy, held = state.heldFor, { vx, vz, over, overAt } = state, first = go(want);
  if (!first.vetoed) return first;
  // Too close to somebody for a whole step: a shorter one, not a stop and a new start in turn.
  if (want.roll > 0.03 || (Math.abs(want.turn) > 0.1 && Math.abs(want.roll) < 0.01)) {
    const refused = { by: state.heldBy, held: state.heldFor, rank: state.heldRank, wish: state.wish };
    for (const part of [0.5, 0.25]) {
      state.trolley = T;
      state.heading = before.heading;
      state.heldBy = by; state.heldFor = held;
      state.over = over; state.overAt = overAt; // it goes to that side with a shorter step as well
      const m1 = go({ turn: want.turn * part, roll: want.roll * part });
      if (m1.vetoed || m1.travel < 1e-3) { state.over = before.over; continue; }
      state.vx = vx * part; state.vz = vz * part;
      return m1;
    }
    state.heldBy = refused.by; state.heldFor = refused.held; state.heldRank = refused.rank; state.wish = refused.wish;
  }
  if (rigid) return first;
  // Only the step to one side does not go: on without it.
  const theirs = { by: state.heldBy, held: state.heldFor, rank: state.heldRank, wish: state.wish };
  if (!to && want.roll > 0.01 && Math.hypot(nudge.x, nudge.z) > 0.01) {
    const side = { ...nudge };
    nudge.x = nudge.z = 0;
    state.trolley = T;
    state.heading = before.heading;
    state.heldBy = by; state.heldFor = held;
    const m1 = go(want);
    if (!m1.vetoed && m1.travel > 1e-3) { state.over = 0; return m1; }
    Object.assign(nudge, side);
    state.heldBy = theirs.by; state.heldFor = theirs.held; state.heldRank = theirs.rank; state.wish = theirs.wish;
  }
  // No room to turn on the spot among those at rest beside the corridor: over sideways, the way it wants to go, to where there is.
  const near = theirs.by && !to && Math.abs(want.turn) > 0.1 && Math.abs(want.roll) < 0.01 && peers.find((p) => p.id === theirs.by);
  const shift = near && (line.along === "x" && Math.abs(T.x - nearestCorridorX(grid, T.x)) > 1.5 ? line.dir : awayFromRest(grid, T, line, near));
  if (shift && !near.vehicle && Math.hypot(near.vx || 0, near.vz || 0) < 0.05) {
    const side = { ...nudge };
    nudge.x = shift; nudge.z = 0;
    state.trolley = T;
    state.heading = before.heading;
    state.heldBy = by; state.heldFor = held;
    const m1 = go({ turn: 0, roll: 0 });
    if (!m1.vetoed && m1.travel > 1e-3) return m1;
    Object.assign(nudge, side);
    state.heldBy = theirs.by; state.heldFor = theirs.held; state.heldRank = theirs.rank; state.wish = theirs.wish;
  }
  if (Math.abs(want.turn) < 0.01 || Math.abs(want.roll) < 0.01) return first;
  // Turning while it walks does not go because of somebody: straight on may, or turning alone.
  for (const w of [{ turn: 0, roll: want.roll }, { turn: want.turn, roll: 0 }]) {
    // Turning alone only towards the way on, not to and fro.
    if (!w.roll && Math.abs(wrap(way - face - want.turn)) > Math.abs(wrap(way - face)) - 1e-6) continue;
    // Nor on over the room it has just made to turn, across its way.
    if (w.roll && Math.abs(rest) > 1 && grid.now - before.roomAt < 3) continue;
    state.trolley = T;
    state.heading = before.heading;
    state.heldBy = by; state.heldFor = held;
    const other = go(w);
    if (!other.vetoed && other.travel > 1e-3) return other;
  }
  state.heldBy = theirs.by; state.heldFor = theirs.held; state.heldRank = theirs.rank; state.wish = theirs.wish;
  return first;
}

// The line of the aisle with centre cz at x: the middle between its racks.
const rowAt = (grid, x, cz, racks) => {
  const front = grid.front();
  return front && x > grid.ccX && Math.abs(cz - grid.rightAisleZs[grid.rightAisleZs.length - 1]) < 0.1 ? front.line : aisleClearBand(x, cz, racks).midZ;
};
const onAxis = (T, at) => Math.abs(Math.sin(T.heading)) < 1e-6 && Math.abs(T.z - at) < 0.15;

// Between the racks, where there is only on and back. (The grid counts the mouth of an aisle as the aisle as well, and the
// floor in front of the last row, which has racks on one side only. The outermost aisles have as well, but are aisles.)
function inRow(grid, racks, x, z) {
  if (!racks.length) return grid.classify(x, z).kind === "aisle"; // a layout without rack shapes
  let north = false, south = false;
  for (const k of racks) {
    if (x < k.x0 - 0.1 || x > k.x1 + 0.1) continue;
    if (k.z1 <= z + 0.4 && z - k.z1 < 1.6) north = true;
    if (k.z0 >= z - 0.4 && k.z0 - z < 1.6) south = true;
  }
  return south || (north && x < grid.ccX);
}
// Working in front of the last row: a member of that aisle, not somebody going through.
const atTheFace = (grid, ctx) => { const front = grid.front(); return Boolean(front && ctx.mine && ctx.mine.aisleId === front.id); };
// Out of the aisles and their mouths, and off the line people pick on in front of the last row.
function clearFloor(grid, x, z) {
  const cell = grid.classify(x, z), front = grid.front();
  if (cell.kind === "open" && (z < grid.aisleZs[0] - 1 || (x > grid.lcX + 1.2 && x < grid.ccX - 1.2))) return false; // beside the outermost aisles
  return cell.kind !== "aisle" || Boolean(front && cell.aisleId === front.id && z > front.line + 0.35);
}
const outside = (grid, body, cart) => clearFloor(grid, body.x, body.z) && clearFloor(grid, cart.x, cart.z);
function isInRow(grid, { racks, x, z, state: { trolley: T } }) { // body or either end of the trolley
  const c = TROLLEY_HALF_L * Math.cos(T.heading), s = TROLLEY_HALF_L * Math.sin(T.heading);
  return inRow(grid, racks, x, z) || inRow(grid, racks, T.x + c, T.z + s) || inRow(grid, racks, T.x - c, T.z - s);
}

// The aisle the picker or its trolley is in, or null.
function aisleOf(grid, x, z, T) {
  const a = grid.classify(x, z);
  if (a.kind === "aisle") return a;
  const b = grid.classify(T.x, T.z);
  return b.kind === "aisle" ? b : null;
}

// The aisle it is coming out of: still in line with it, one end not yet past the racks.
function comingOut(grid, x, z, T) {
  for (const e of [-0.4, 0.4]) {
    const a = grid.classify(x + e, z);
    if (a.kind === "aisle" && Math.abs(Math.sin(T.heading)) < 1e-6) return a;
  }
  return null;
}

// Along an aisle until the picker stands at gx.
function alongAisle(grid, ctx, at, gx, tol = 0.1) {
  const { state, x, z, dt } = ctx, need = gx - x, dir = Math.sign(need) || 1, face = facingOf(state);
  if (Math.abs(need) <= tol) return stand(state, x, z, face, { arrived: true });
  if (Math.cos(face) * dir < 0) {
    if (Math.abs(need) > REVERSE_MIN_DX) {
      turnBack(state);
      return reversalTick(state, x, z, dt);
    }
    return follow(grid, ctx, { along: "x", at, dir: -dir }, 0, { rigid: true, to: { x: gx, z } }); // a step back, facing as it does
  }
  const m = follow(grid, ctx, { along: "x", at, dir }, Math.abs(need), { rigid: true });
  m.arrived = Math.abs(gx - m.nx) <= tol;
  return m;
}

// Room to turn at an aisle end: how far from the rack faces the trolley's middle has to be. Whoever is between the racks
// with the picker on the inner side (pushed out, pulled in) turns only where the picker clears the rack end.
const ROOM_IN = 1.1, ROOM = 0.7, ROOM_OFF = 1.33; // m; OFF: not in the middle of the row, so the rack end is nearer
function turnX(cx, dir, pulls, racks) { // dir: from the corridor to the aisle; pulls: the picker is on the aisle's side
  let face = cx + dir * 1.2;
  for (const k of racks) {
    if (dir > 0 && k.x0 >= cx && k.x0 < cx + 2.5) face = k.x0;
    if (dir < 0 && k.x1 <= cx && k.x1 > cx - 2.5) face = k.x1;
  }
  return face - dir * (pulls ? ROOM_IN : ROOM);
}

// The place across the corridor at cx nearest to x where the trolley can be turned; the picker stands at `body` from it,
// and swings round on that side.
function turnRoom(cx, x, body, racks, off) {
  const room = off ? ROOM_OFF : ROOM_IN;
  if (Math.abs(x - cx) > 2) return x;
  let lo = -Infinity, hi = Infinity;
  for (const k of racks) {
    if (k.x1 <= cx && k.x1 > cx - 3) lo = Math.max(lo, k.x1 + (body < -0.3 ? room : ROOM));
    if (k.x0 >= cx && k.x0 < cx + 3) hi = Math.min(hi, k.x0 - (body > 0.3 ? room : ROOM));
  }
  return Math.max(lo, Math.min(hi, x));
}

// Into the aisle row at `at` from outside, dir +1 / -1 along x.
function intoAisle(grid, ctx, at, dir, gx) {
  const { state, x, racks, id } = ctx, T = state.trolley, off = at - T.z, cx = nearestCorridorX(grid, T.x), pull = state.tmode === "pull";
  const face = facingOf(state), heads = Math.sin(face) * off > 0, last = turnX(cx, dir, pull, racks), way = Math.sign(off) || 1;
  const keep = laneX(grid, id, cx, way, racks), lane = pull && (last - keep) * dir < 0 ? last : keep;
  const curve = Math.max(0, Math.min(CURVE, (last - T.x) * dir)), begin = curve < TIGHT ? 0.03 : curve;
  // Along the corridor first, when the row is not where it is heading or still far; the other way about when only that
  // spares it turning back.
  const ax = Math.abs(wrap(face - (dir > 0 ? 0 : Math.PI))), az = Math.abs(wrap(face - way * Math.PI / 2));
  let first = Math.abs(off) > begin + 0.02 && (Math.abs(off) > CURVE || ax > (heads ? 1.4 : 0.5));
  if (Math.abs(off) < 1.5 && (ax > BEHIND) !== (az > BEHIND)) first = ax > BEHIND;
  if (first) {
    // Off the corridor, where it made room for somebody: back to it first, the racks are between.
    if (Math.max(Math.abs(T.x - cx), Math.abs(x - cx) - 0.6) > 1.55 && !atFront(grid, T.x, T.z)) return follow(grid, ctx, { along: "x", at: T.z, dir: Math.sign(cx - T.x) }, Infinity);
    return follow(grid, ctx, { along: "z", at: lane, dir: way }, Math.max(0.05, Math.abs(off) - begin + 0.02));
  }
  return follow(grid, ctx, { along: "x", at, dir }, Math.max(0.3, Math.abs(gx - x)), { curve, safe: { x: last, z: at } });
}

// The lane to walk in, in front of the last row, while somebody stands at the racks between here and its place; else 0.
function outerLane(grid, { id, x, goal, state, everybody }, front) {
  const dir = Math.sign(goal.x - x), T = state.trolley;
  if (Math.abs(goal.x - x) < 0.8) return 0;
  for (const p of everybody) {
    const s = p.vehicle || p.id === id || p.active === false ? null : grid.motion.states.get(p.id), C = s && s.trolley;
    if (!C || grid.now - s.walkedAt < 0.6 || Math.abs(C.z - front.line) > 0.4 || !atFront(grid, p.x, p.z)) continue;
    // From its near end to its far end: this one's rear end still beside it, or still to come.
    const far = Math.max((p.x - x) * dir + BODY_R, (C.x - x) * dir + TROLLEY_HALF_L), rear = Math.min(-BODY_R, (T.x - x) * dir - TROLLEY_HALF_L);
    const near = Math.min((p.x - x) * dir - BODY_R, (C.x - x) * dir - TROLLEY_HALF_L);
    if (far > rear && near < Math.min(Math.abs(goal.x - x), 5)) return dir > 0 ? front.east : front.west;
  }
  return 0;
}

// From among the packing tables back to the floor north of them, to a place there: straight north, or first along to where
// no table is in the way. Null when it is out there already.
function fromTables(grid, ctx) {
  const { z, goal, state, solids, racks } = ctx, T = state.trolley;
  if (T.x < grid.ccX + 1 || solids === racks) return null;
  let edge = Infinity, x = T.x;
  for (const t of grid.packTables) edge = Math.min(edge, tableRect(t).z0);
  if (goal.z > edge || (T.z < edge - 0.4 && z < edge - 0.3)) return null; // between two of them it cannot turn: out, both
  // The nearest line no table is on; two of them stand too close together for a trolley.
  const pad = TROLLEY_HALF_W + 0.06, on = (X) => grid.packTables.some((t) => { const k = tableRect(t); return k.z0 < T.z && X > k.x0 - pad + 1e-6 && X < k.x1 + pad - 1e-6; });
  const ends = grid.packTables.map(tableRect), first = Math.min(...ends.map((k) => k.x0)) - pad, room = 0.3; // at the end of the row, room to turn as well
  // South of them and next to the corridor: by the corridor, like everybody else.
  if (goal.x < first && T.x < first + 1 && Math.min(T.z - TROLLEY_HALF_L, z - BODY_R) > Math.max(...ends.map((k) => k.z1))) return null;
  if (T.x > first - room && T.x < first + 1) x = first - room;
  else if (on(T.x)) {
    let best = Infinity;
    for (const t of grid.packTables) {
      const k = tableRect(t);
      for (const X of [k.x0 - pad, k.x1 + pad]) if (Math.abs(X - T.x) < best && !on(X)) { best = Math.abs(X - T.x); x = X; }
    }
  }
  const line = Math.abs(x - T.x) > 0.5 ? { along: "x", at: T.z, dir: Math.sign(x - T.x) } : { along: "z", at: x, dir: -1 };
  return { ...follow(grid, ctx, line, Infinity, { keep: true }), arrived: false };
}

// Walks towards the route point `goal`; next: the one after it, or null. at: line of the goal's aisle (a lane of it when
// people may meet there). Sets arrived.
function walkTo(grid, ctx, dest, next, at) {
  const { x, z, goal, state, racks, id, mine } = ctx, T = state.trolley;
  const out0 = mine ? null : fromTables(grid, ctx);
  if (out0) return out0;
  if (dest.kind === "aisle") {
    // In front of the last row, past whoever stands at the racks on the way to its place: in the lanes further out.
    const f0 = grid.front(), lane = f0 && dest.aisleId === f0.id && atFront(grid, T.x, T.z) ? outerLane(grid, ctx, f0) : 0;
    if (lane) return { ...follow(grid, ctx, { along: "x", at: lane, dir: Math.sign(goal.x - x) || 1 }, Infinity), arrived: false };
    if (mine && mine.aisleId === dest.aisleId && onAxis(T, at)) return alongAisle(grid, ctx, at, goal.x);
    // From the mouth of another one as well; from between its racks it walks out first.
    const f = grid.front();
    const cx = nearestCorridorX(grid, T.x), past = mine && (goal.x - x) * (goal.x - cx) < 0; // past: it is there and has walked on beyond its place
    if (f && dest.aisleId === f.id && (!mine || mine.aisleId === f.id) && (past || Math.abs(T.x - cx) > 1.7)) {
      // Beside the place already: over to the line sideways.
      const there = Math.abs(goal.x - x) < 0.6 && Math.abs(at - T.z) < 0.6 && Math.abs(Math.sin(T.heading)) < 0.2;
      // Beside it at an angle: straight and in, in one go.
      if (!there && Math.abs(goal.x - x) < 0.8 && Math.abs(at - T.z) < 1.9 && Math.abs(Math.sin(T.heading)) < 0.8) {
        const h = Math.cos(T.heading) < 0 ? Math.PI : 0;
        return { ...shuffleTo(grid, ctx, { x: goal.x + TROLLEY_OFFSET * Math.cos(h), z: at, heading: h, rank: rankOf(grid, id) }, null, ""), arrived: false };
      }
      // Beside it, further out or across: up to the racks first, then in. By where the trolley is, which stays where it is
      // while the picker walks round it.
      const over = at - T.z;
      if (!there && Math.abs(goal.x - T.x) < 1.3 && (Math.abs(over) >= 1.9 || Math.abs(Math.sin(T.heading)) >= 0.8)) {
        const h = T.x < goal.x ? Math.PI : 0, X = goal.x + TROLLEY_OFFSET * Math.cos(h);
        if (Math.abs(over) < 1.3) return { ...shuffleTo(grid, ctx, { x: X, z: at, heading: h, rank: rankOf(grid, id) }, null, ""), arrived: false };
        return { ...follow(grid, ctx, { along: "z", at: X, dir: Math.sign(over) }, Math.abs(over) - 1.2), arrived: false };
      }
      const m = follow(grid, ctx, { along: "x", at, dir: there ? Math.sign(Math.cos(facingOf(state))) : Math.sign(goal.x - x) || 1 }, there ? 0 : Math.max(0.3, Math.abs(goal.x - x)), { rigid: there, to: there ? { x: goal.x, z: z + at - T.z } : null });
      if (there) m.arrived = Math.abs(goal.x - m.nx) <= 0.1 && Math.abs(at - state.trolley.z) <= 0.1;
      return m;
    }
    if (!mine || mine.aisleId === dest.aisleId || !onAxis(T, rowAt(grid, mine.cx, mine.cz, racks))) return intoAisle(grid, ctx, at, Math.sign(goal.x - nearestCorridorX(grid, x)) || 1, goal.x);
  }
  // Out of an aisle, along it until the trolley is in the corridor.
  const leaving = mine || comingOut(grid, x, z, T), front = grid.front(), from = leaving && ctx.passing && leaving.aisleId === front.id ? null : leaving;
  // Out of a two-lane aisle in the lane it is in.
  const out = from && (grid.nav && grid.nav.shared(from.aisleId) ? T.z : rowAt(grid, from.cx, from.cz, racks));
  if (from && onAxis(T, out)) {
    const line = out, cx = nearestCorridorX(grid, dest.kind === "corridor" ? goal.x : x), dir = Math.sign(cx - from.cx) || 1;
    const turns = Math.abs(goal.z - from.cz) > 0.5 || !next ? goal.z - T.z : next.z - goal.z, on = Math.abs(turns) < 0.3;
    const free = turnX(cx, -dir, state.tmode !== "pull", racks), lane = laneX(grid, id, cx, Math.sign(turns), racks);
    const to = on ? cx : dir * Math.max(dir * free, dir * lane - CURVE), need = (to - T.x) * dir;
    if (need <= 0.02) return stepOn(grid, ctx, goal, next, racks);
    if (Math.cos(facingOf(state)) * dir < 0) { turnBack(state); return reversalTick(state, x, z, ctx.dt); }
    const m = follow(grid, ctx, { along: "x", at: line, dir }, Infinity, { rigid: true });
    m.arrived = !(goal.stopIndex >= 0) && Math.abs(goal.z - T.z) < 1 && (to - state.trolley.x) * dir <= 0.02;
    return m;
  }
  return stepOn(grid, ctx, goal, next, racks);
}

// The line to walk along past the packing tables, on this side of them or to a place south of them.
function southOfTables(grid, { solids, racks, state }, line, goal) {
  if (line.along !== "x" || solids === racks) return line;
  const T = state.trolley, pad = TROLLEY_HALF_W + 0.06;
  let { at } = line;
  for (const t of grid.packTables) {
    const k = tableRect(t);
    if (Math.min(T.x, goal.x) >= k.x1 || Math.max(T.x, goal.x) <= k.x0) continue;
    // North of them it stays there until it is past; south of them as well, behind the people at the benches.
    if (at > k.z0 - pad && T.z < k.z0 - pad + 0.05) return { ...line, at: Math.min(T.z, k.z0 - pad) };
    if (line.at < k.z1 + pad && T.z > k.z1 + pad - 0.05) at = Math.max(at, T.z, k.z1 + 0.9);
    if (goal.z > k.z1 + pad && T.z > k.z0) at = Math.max(at, k.z1 + pad);
  }
  return at === line.at ? line : { ...line, at };
}

// The row of packing tables is between it and its point (sent aside to the north of them): round the nearer end, down the
// corridor there. No trolley fits between two tables.
function roundTables(grid, { solids, racks, state }, goal) {
  const T = state.trolley;
  if (solids === racks || !grid.packTables.length || T.z < grid.io.z + 0.5) return null;
  const pad = TROLLEY_HALF_W + 0.06, all = grid.packTables.map(tableRect);
  const x0 = Math.min(...all.map((k) => k.x0)), x1 = Math.max(...all.map((k) => k.x1));
  const z0 = Math.min(...all.map((k) => k.z0)), z1 = Math.max(...all.map((k) => k.z1));
  // Between the two rows it comes from the central corridor only.
  const lane = grid.rowLane(grid.packTables.length - 1);
  if (lane !== null && Math.abs(goal.z - lane) < 0.1 && goal.x > x0 && goal.x < x1) {
    // Sent there standing across it: straight first, back towards the corridor. In between the tables nobody turns.
    // Not in the middle of the turn into the lane, less askew the nearer it is to the tables: that one goes on.
    if (Math.abs(T.z - lane) < 0.9) {
      const on = state.course && state.course.line.at === lane && state.course.line.dir < 0; // at it already: until it is straight
      return T.x < x0 && T.x > x0 - 1.7 && Math.abs(Math.sin(T.heading)) > (on ? 0.3 : Math.max(0.3, 0.55 + 0.7 * (x0 - 1 - T.x))) ? { along: "x", at: lane, dir: -1 } : null;
    }
    if (T.x < grid.ccX + 0.9) return { along: "z", at: grid.ccX, dir: Math.sign(lane - T.z) };
    return { along: "x", at: T.z < z0 ? Math.min(T.z, z0 - pad) : T.z > z1 ? Math.max(T.z, z1 + pad) : T.z, dir: -1 };
  }
  if (goal.x < x0 || goal.x > x1 || goal.z < z1 + pad || T.z > z1 - 0.3) return null;
  const west = nearestCorridorX(grid, x0), east = nearestCorridorX(grid, x1);
  const cx = Math.abs(T.x - west) + Math.abs(goal.x - west) <= Math.abs(T.x - east) + Math.abs(goal.x - east) ? west : east;
  // Beside the corridor already, or north of the tables on the way to it.
  if (T.x < x0 - pad ? cx === west : T.x > x1 + pad && cx === east) return { along: "z", at: cx, dir: 1 };
  // Between the two rows by mistake: back out of the west end, or on to the east end when it is well in.
  if (lane !== null && Math.abs(T.z - lane) < 0.9) return { along: "x", at: lane, dir: T.x < x0 + 3 ? -1 : 1 };
  return T.z < z0 ? { along: "x", at: Math.min(T.z, z0 - pad), dir: Math.sign(cx - T.x) } : null;
}

// Which way first to a point that lies askew: the longer one, and that one to its end, not the two in turn.
function legOf(state, goal, dx, dz, lane, bays) {
  const leg = state.leg, same = leg && leg.x === goal.x && leg.z === goal.z;
  // Beside a corridor or the lane between the bays there are racks or people at rest on the way: back to it first.
  const off = Math.abs(dx) > 1.55 || (bays && Math.abs(dx) > 1.6);
  let alongX = lane || bays ? off || Math.abs(dx) > (bays && same && leg.alongX ? CURVE : 1.6) : Math.abs(dx) > Math.abs(dz);
  if (!bays && !(lane && off) && same && leg.alongX !== alongX && Math.abs(leg.alongX ? dx : dz) > 1) alongX = leg.alongX;
  if (!same || leg.alongX !== alongX) state.leg = { x: goal.x, z: goal.z, alongX };
  return alongX;
}

// Corridors and open floor.
function stepOn(grid, ctx, goal, next, racks) {
  const { x, z, state, id, last } = ctx, T = state.trolley, cx = nearestCorridorX(grid, goal.x);
  const front = grid.front();
  const row = (way) => (front && goal.x > grid.ccX + 1 && Math.abs(goal.z - grid.io.z) < 0.3 ? (way > 0 ? front.east : front.west) : front && goal.x < grid.rcX - 1 && (last ? last.x : x) > grid.ccX + 1 && Math.abs(goal.z - grid.io.z) < 0.3 ? front.west : goal.z);
  const lane = (way) => (Math.abs(goal.x - cx) < 0.6 && way ? laneX(grid, id, cx, way, racks) : goal.x);
  const past = roundTables(grid, ctx, goal);
  if (past) return { ...follow(grid, ctx, past.along === "z" ? { ...past, at: laneX(grid, id, past.at, past.dir, racks) } : past, Infinity), arrived: false };
  if (!next) { // the end of the way: the picker, not the trolley, stands at the point
    // A place to wait in is one for the trolley: who comes pulling it stands at its far end.
    const c = Math.cos(T.heading);
    if (goal.wait && (Math.abs(c) > 0.5 ? c < 0 : state.tmode === "pull")) goal = { ...goal, x: goal.x + 2 * TROLLEY_OFFSET };
    const from = last || { x, z }, alongX = goal.alongX || Math.abs(goal.x - from.x) >= Math.abs(goal.z - from.z);
    const dir = goal.alongX || Math.sign(alongX ? goal.x - from.x : goal.z - from.z) || 1, face = facingOf(state);
    const line = alongX ? { along: "x", at: goal.z, dir } : { along: "z", at: goal.x, dir };
    const left = alongX ? (goal.x - x) * dir : (goal.z - z) * dir, side = alongX ? goal.z - z : goal.x - x;
    // A place to rest in: the trolley in line with the others, on the side where it is.
    if (goal.bay && Math.hypot(left, side) < 0.8 && Math.abs(Math.sin(T.heading)) > 0.05) {
      const h = Math.cos(T.heading) < 0 ? Math.PI : 0;
      return shuffleTo(grid, ctx, { x: goal.x + TROLLEY_OFFSET * Math.cos(h), z: goal.z, heading: h, rank: rankOf(grid, id) }, null, "");
    }
    // Sent on past the row of its place: back by the lane it is reached from, not through who rests in the rows between.
    // Once on its way into the row it is a little further off before it goes back.
    const leg = state.leg, inRow = goal.bay && leg && leg.x === goal.x && leg.z === goal.z && leg.alongX;
    if (goal.bay && last && Math.abs(goal.z - T.z) > (inRow ? CURVE + 0.4 : CURVE) && Math.abs(last.z - goal.z) < 0.3) {
      state.leg = { x: goal.x, z: goal.z, alongX: false };
      const on = Math.sign(goal.z - T.z), cz = nearestCorridorX(grid, last.x), at = Math.abs(last.x - cz) < 0.6 ? laneX(grid, id, cz, on, racks) : last.x;
      const back = Math.abs(at - T.x) > 1.2 ? { along: "x", at: T.z, dir: Math.sign(at - T.x) } : { along: "z", at, dir: on };
      return { ...follow(grid, ctx, back, Infinity), arrived: false };
    }
    if (goal.bay && !inRow) state.leg = { x: goal.x, z: goal.z, alongX: true };
    if (Math.abs(left) <= 0.08 && Math.abs(side) <= 0.08) return stand(state, x, z, face, { arrived: true });
    // Next to it, whichever way it looks: the rest is a side step.
    if (goal.alongX ? Math.abs(left) < 0.3 && Math.abs(side) < 0.8 && Math.abs(Math.sin(face)) < 0.3 : Math.hypot(left, side) < 0.8) {
      const z0 = Math.abs(Math.sin(face)) > Math.SQRT1_2, near = { along: z0 ? "z" : "x", at: z0 ? goal.x : goal.z, dir: Math.sign(z0 ? Math.sin(face) : Math.cos(face)) };
      const m = follow(grid, ctx, near, 0, { rigid: true, to: goal });
      m.arrived = Math.hypot(goal.x - m.nx, goal.z - m.nz) <= 0.11;
      return m;
    }
    // It lies to one side: there first.
    if (Math.abs(side) > 1.2 && Math.abs(left) < 1.5) {
      return { ...follow(grid, ctx, { along: alongX ? "z" : "x", at: alongX ? T.x : T.z, dir: Math.sign(side) }, Math.abs(side)), arrived: false };
    }
    // Past it: back there, walking on when it looks that way already.
    if (left < -0.6 || (left < -0.08 && Math.abs(wrap(headingOn(line) - face)) > Math.PI / 2)) return follow(grid, ctx, { ...line, dir: -dir }, -left);
    // The last bit: straighten up and shuffle to the point.
    if (left <= 0.5 && Math.abs(wrap(headingOn(line) - face)) < 0.6 && Math.abs(side) < (left < 0.3 ? 1.2 : 0.6)) {
      const m = follow(grid, ctx, line, Math.max(0, left), { rigid: true, to: left > 0.3 ? null : goal });
      m.arrived = Math.hypot(goal.x - m.nx, goal.z - m.nz) <= 0.11;
      return m;
    }
    return follow(grid, ctx, line, Math.max(0, left));
  }
  const own = nearestCorridorX(grid, T.x);
  // The racks are between, or the packing tables: down the corridor it stands in first.
  if (goal.z > grid.io.z - 1 && T.z < grid.io.z + (goal.z > grid.io.z + 3 ? 0.5 : -1.5) && Math.abs(T.x - own) < 2 && Math.abs(goal.x - own) > 2) {
    return { ...follow(grid, ctx, { along: "z", at: laneX(grid, id, own, 1, racks), dir: 1 }, Infinity), arrived: false };
  }
  // Off the lane between the bays (sent aside): back to it before it goes along it, not slantwise through who rests there.
  const stg = grid.stagingZone(), dx = goal.x - T.x, dz = goal.z - T.z, bays = Math.abs(goal.x - stg.laneX) < 0.1 && Math.abs(dz) > 2;
  // From beside the bays to the lane north of them: by the corridor.
  if (bays && dz < 0 && T.x < stg.x0 && goal.z < stg.slotZ0 - 0.5) return { ...follow(grid, ctx, { along: "z", at: laneX(grid, id, own, -1, racks), dir: -1 }, Infinity), arrived: false };
  const alongX = legOf(state, goal, dx, dz, Math.abs(goal.x - cx) < 0.6, bays);
  // Beside the point and the way goes on in the other direction (out of a two-lane aisle): not to the point first.
  if (!alongX && Math.abs(dz) < 1 && Math.abs(next.x - goal.x) < 0.3 && dz * (next.z - goal.z) < 0) return stand(state, x, z, state.heading ?? facingOf(state), { arrived: true, passing: true });
  const line = alongX ? { along: "x", at: bays || (Math.abs(goal.x - cx) < 0.6 && Math.abs(dz) > 2) ? T.z : row(Math.sign(dx)), dir: Math.sign(dx) || 1 } : { along: "z", at: lane(Math.sign(dz)), dir: Math.sign(dz) || 1 };
  const left = alongX ? Math.abs((Math.abs(next.z - goal.z) > 0.5 ? lane(Math.sign(next.z - goal.z)) : goal.x) - T.x) : Math.abs(dz);
  const bends = alongX ? Math.abs(next.z - goal.z) > 0.3 : Math.abs(next.x - goal.x) > 0.3, near = bends ? CURVE + 0.02 : 0.4;
  if (left <= near) return stand(state, x, z, state.heading ?? facingOf(state), { arrived: true, passing: true });
  const m = follow(grid, ctx, southOfTables(grid, ctx, line, goal), Infinity), P = state.trolley;
  m.arrived = Math.abs(alongX ? left - Math.abs(P.x - T.x) : goal.z - P.z) <= near && !m.reversing;
  return m;
}

// Seconds a peer may be held behind a waiter before the waiter gives it more room.
const CROWD_SECONDS = 1.0;
const BODY_R = 0.28;

// One step inside an aisle where pickers may meet (autonomy.js, move rule "autonomous"): autonomy.js says where to walk
// or whom to wait for, the motion kernel does the walking.
function sharedStep(grid, ctx, dest, aisle, meta) {
  const { id, x, z, goal, dt, speed, state, everybody } = ctx, T = state.trolley, nav = grid.nav, face = facingOf(state);
  const exit = dest.aisleId === aisle.id ? 0 : goal.x < (aisle.west + aisle.east) / 2 ? -1 : 1;
  let u = nav.units.get(id);
  if (u && (u.aisle !== aisle || u.state === "out")) { nav.release(id); u = undefined; }
  if (!u) u = nav.join(id, aisle, x, z, T, Math.sign(goal.x - x) || 1);
  const way = nav.drive(u, { x, z, trolley: T }, { x: goal.x, lane: meta && meta.side > 0 ? 1 : 0, exit }, dt, speed);
  if (way.hold || way.arrived) {
    grid.motion.stop(id);
    free(state);
    if (way.hold) grid.recordWait(id, x, z, dt, way.who, `two-lane aisle: ${way.why} (${way.who})`);
    return stand(state, x, z, state.heading ?? face, { yielding: way.hold, arrived: way.arrived || false });
  }
  const dx = way.x - x, dir = Math.abs(dx) > 0.02 ? Math.sign(dx) : Math.sign(Math.cos(face)) || 1, line = { along: "x", at: way.z, dir };
  if (Math.cos(face) * dir < 0) {
    if (exit || Math.abs(goal.x - x) > REVERSE_MIN_DX) { turnBack(state); return reversalTick(state, x, z, dt); }
    return follow(grid, ctx, { ...line, dir: -dir }, 0, { rigid: true, to: { x: way.x, z } }); // a step back, facing the same way
  }
  // The claims keep the others in the aisle apart; on the way out the people in the corridor count as well.
  const peers = way.leaving ? everybody.filter((p) => nav.units.get(p.id)?.aisle !== aisle && sharesFloor(grid, { aisleId: aisle.id }, p)) : [];
  // At its place but for the lane: the trolley is pushed over sideways.
  const over = Math.abs(dx) < 0.15;
  return { ...follow(grid, { ...ctx, peers }, line, over ? 0 : Math.abs(dx), { rigid: over, to: over ? { x: way.x, z: z + way.z - T.z } : null, look: LOOK_NEAR }), arrived: false };
}

// Asks for a place in an aisle people may meet in. Null when this picker holds one, else { who, text }.
function askIn(grid, id, x, z, goal, meeting, state) {
  const nav = grid.nav, u = nav.units.get(id);
  // Its place was measured with the trolley on this side of it: turned round since, it asks again.
  if (u && u.state === "entering" && u.aisle === meeting && u.pull === (state.tmode === "pull")) return null;
  nav.release(id);
  if (grid.closed && grid.closed.has(meeting.id)) return { who: null, text: "aisle closed" };
  const no = nav.enter(id, meeting, x, z, Math.sign(goal.x - x) || 1, grid.classify(goal.x, goal.z).aisleId ? goal.x : null, state.tmode === "pull");
  return no && { who: no.who, text: `two-lane aisle: ${no.why} (${no.who})` };
}

// Where along a corridor a picker waits for an aisle: clear of its mouth, on the side it comes from, in the lane that leads
// there and behind whoever waits already (the kernel's following distance). Its trolley reaches towards the mouth when it
// faces it.
const REACH = TROLLEY_OFFSET + TROLLEY_HALF_L; // m from the picker to the far end of its trolley
const MOUTH = 1.35; // m from the line of an aisle to the nearest thing that waits for it
const TRUCK_MOUTH = 2.2; // m the same when a truck will come out
const LOOK_AHEAD = 6; // m before an aisle from which it is seen whether it is free

// Who goes into the aisle before it and is not far enough inside yet to leave room for one more trolley behind.
const awayFrom = (cz, body, cart) => Math.min(Math.abs(body.z - cz) - BODY_R, Math.abs(cart.z - cz) - TROLLEY_HALF_L * Math.abs(Math.sin(cart.heading)) - TROLLEY_HALF_W * Math.abs(Math.cos(cart.heading))) > 0.8;
const BEHIND_ROOM = 2.6; // m from the rack face: a picker with its trolley
function inTheMouth(grid, ctx, want, wantX, everybody) {
  if (grid.passesFront && grid.front() && want.aisleId === grid.front().id) return null;
  const cx = nearestCorridorX(grid, ctx.x), dir = Math.sign(wantX - cx) || 1, face = turnX(cx, dir, false, ctx.racks) + dir * ROOM;
  const aisle = grid.aisles.get(want.aisleId);
  if (!aisle) return null;
  // Who has come out of it goes clear of the mouth first. Who waits there, for the next aisle, makes room when asked.
  for (const p of everybody) {
    if (p.vehicle || p.id === ctx.id || Math.abs(p.x - cx) > 2.2 || Math.abs(p.z - want.cz) > 3) continue;
    const s = grid.motion.state(p.id);
    // It cannot get away from the mouth because of this one: in, then.
    if (s.heldBy === ctx.id && s.heldFor > AFTER_YOU_S) continue;
    if (s.out && s.out.aisleId === want.aisleId && s.trolley && (s.inRow || !(s.idle && grid.now - s.idle.at < 1)) && !awayFrom(s.out.cz, p, s.trolley)) return p.id;
  }
  for (const pid of aisle.pickers) {
    if (pid === ctx.id) continue;
    const p = everybody.find((q) => q.id === pid), cart = p && grid.motion.state(pid).trolley;
    if (p && Math.min((p.x - face) * dir, cart ? (cart.x - face) * dir : Infinity) < BEHIND_ROOM && Math.abs(p.x - cx) < 9) return pid;
  }
  return null;
}

function giveWay(grid, ctx, { dest, vehicle, blocker, reason, crowded }) {
  const { id, x, z, peers, dt, state, racks, cur } = ctx, T = state.trolley, face = facingOf(state);
  // Once it has chosen a side it stays there (turning round moves the body, not the pair).
  const kept = state.entry && state.entry.key === dest.aisleId && grid.now - state.entry.seen < 1 ? state.entry : null;
  const side = kept ? kept.side : (z + T.z) / 2 < dest.cz ? -1 : 1, cx = nearestCorridorX(grid, x);
  // Coming out of another aisle, still across the corridor: away from this one, and past the mouth it stands in.
  const from = Math.abs(Math.cos(face)) > 0.7 && Math.abs(T.x - cx) < 1.3 && (ctx.mine || (cur.kind === "aisle" ? cur : null) || state.out), across = Boolean(from);
  const past = from && (from.cz - dest.cz) * side > 0.5 ? (from.cz - dest.cz) * side + 0.8 : kept ? kept.past : 0;
  state.entry = { key: dest.aisleId, side, past, seen: grid.now, on: 0 };
  let at = cur.kind === "corridor" || across ? laneX(grid, id, cx, -side, racks) : T.x;
  // The east end of the packing tables reaches into the corridor's line: past it.
  if (side > 0) for (const t of grid.packTables) { const k = tableRect(t); if (ctx.solids !== racks && k.x0 < cx && at < k.x1 + TROLLEY_HALF_W + 0.06 && k.x1 - cx < 1.5 && k.z1 > dest.cz && k.z0 - dest.cz < 6) at = k.x1 + TROLLEY_HALF_W + 0.06; }
  // The trolley is on the side of the mouth; across, as it will be once it has turned to go away from it.
  const towards = across ? state.tmode === "pull" : (T.z - z) * side < -0.3, body = across ? T.z + (towards ? side : -side) * TROLLEY_OFFSET : z;
  const to = dest.cz + side * Math.max(past + (towards ? REACH : BODY_R), (vehicle ? TRUCK_MOUTH : MOUTH) + (towards ? REACH : BODY_R) + (crowded ? 0.6 : 0)), need = to - body;
  // Far enough away already: it stands where it is. Only a place too near the mouth is left.
  state.idle = { key: dest.aisleId, at: grid.now };
  // Unless it stands in the mouth of another aisle there.
  const blocks = (z - to) * side > 0.3 && cur.kind === "corridor" && !(clearFloor(grid, x, z) && clearFloor(grid, T.x, T.z));
  if (!across && (z - to) * side >= -0.1 && Math.abs(Math.cos(face)) < 0.3 && !blocks) {
    free(state);
    grid.motion.stop(id);
    grid.recordWait(id, x, z, dt, blocker, reason);
    return stand(state, x, z, state.heading ?? face, { yielding: true });
  }
  ctx.agent.narrow = true;
  // All but there, and still askew: it only straightens up along the corridor, the way it is turned already.
  // Where it has to stand depends on which way the trolley points: while it turns it keeps to the way it has begun with.
  const slant = !across && Math.abs(Math.cos(face)) >= 0.3, near = Math.abs(need) < 1.2 && Math.abs(Math.sin(face)) > 0.05;
  const on = (slant && kept && kept.on) || (slant && near ? Math.sign(Math.sin(face)) : Math.sign(need) || side);
  state.entry.on = slant ? on : 0;
  const m = follow(grid, { ...ctx, peers: peers.filter((p) => !p.vehicle) }, { along: "z", at, dir: across ? side : on }, across ? Math.max(0.3, need * side) : slant && on * need < 0 ? 0 : Math.abs(need), { waits: true });
  grid.recordWait(id, m.nx, m.nz, dt, blocker, reason);
  m.yielding = true;
  return m;
}

function routeStep(grid, id, x, z, goal, peers, dt, speed, queue = false, route, step, meta = null) {
  const nav = queue ? undefined : grid.nav;
  let cur = grid.classify(x, z);
  // In front of a two-lane aisle, turning or walking past: that is the corridor still.
  if (nav && cur.aisleId && nav.shared(cur.aisleId) && !nav.inside(id) && Math.abs(x - nearestCorridorX(grid, x)) < 2) cur = { kind: "corridor", aisleId: null, cz: 0 };
  const front = grid.front(), passing = Boolean(front) && grid.passesFront(id, route, step), OPEN = { kind: "open", aisleId: null, cz: 0 };
  let dest = grid.classify(goal.x, goal.z);
  // A leg from one corridor to the next runs through an aisle.
  if (cur.kind === "corridor" && dest.kind === "corridor" && Math.abs(goal.x - x) > 3) dest = grid.classify((x + goal.x) / 2, goal.z);
  const barred = passing && dest.aisleId === front.id && !grid.getAisle(front.id).through.has(id); // a truck may be at work there
  if (passing && !barred && dest.aisleId === front.id) dest = OPEN;
  const narrow = cur.kind === "aisle" || (passing && Math.abs(goal.z - grid.io.z) < 1.8 && x > grid.ccX + 1.2) || (dest.kind === "aisle" && Math.abs(z - goal.z) < 1.2);
  const state = grid.motion.state(id);
  const racks = racksForGrid(grid);
  state.walkedAt = grid.now;
  if (state.out && state.trolley && (Math.abs(x - nearestCorridorX(grid, x)) > 2.5 || awayFrom(state.out.cz, { x, z }, state.trolley))) state.out = undefined;
  ensureCart(state, x, z, state.heading ?? Math.atan2(goal.z - z, goal.x - x));
  const agent = stepAgent(id, x, z);
  agent.narrow = narrow;
  agent.queue = queue;
  agent.inStaging = grid.isInStaging(x, z);
  agent.load = meta?.load || 0;
  agent.turning = meta?.turning || false;
  const everybody = peers;
  if (cur.aisleId && !(passing && cur.aisleId === front.id)) peers = peers.filter((p) => sharesFloor(grid, cur, p));
  const last = route && step > 0 ? route[step - 1] : null;
  const found = aisleOf(grid, x, z, state.trolley), ctx = { id, x, z, goal, peers, dt, speed, state, racks, solids: solidsForGrid(grid), agent, last, mine: null, passing, cur, everybody };
  // At its mouth it is not in the aisle yet, whichever way it looks.
  const mine = ctx.mine = found && (found.aisleId === (front && front.id) ? grid.getAisle(front.id).pickers.has(id) : isInRow(grid, ctx)) ? found : null;
  state.inRow = isInRow(grid, ctx);
  // Off the floor in front of the last row, however it got there (sent aside): a truck may have it.
  if (front && grid.getAisle(front.id).through.has(id) && cur.aisleId !== front.id && grid.classify(state.trolley.x, state.trolley.z).aisleId !== front.id) grid.getAisle(front.id).through.delete(id);
  const next = !queue && route && step < route.length - 1 && !(goal.stopIndex >= 0) ? route[step + 1] : null;
  // The aisle it is about to enter: this point's, or the next one's while it walks up to the corner. So it stops short of
  // the mouth when it has to wait, and does not back out of it.
  let want = dest, wantX = goal.x;
  if (next && dest.kind === "corridor" && Math.abs(goal.x - x) < 5 && Math.abs(goal.z - z) < 2 * LOOK_AHEAD) {
    const cell = grid.classify(next.x, next.z);
    // Who has a place in its queue keeps it in view when it is sent back a little.
    if (cell.aisleId && ((Math.abs(goal.x - x) < 3 && Math.abs(goal.z - z) < LOOK_AHEAD) || grid.agentQueuedAisle.get(id) === cell.aisleId) && !(front && cell.aisleId === front.id && grid.passesFront(id, route, step + 1))) { want = cell; wantX = next.x; }
  }
  // Outside with the trolley it does not hold the aisle it came out of, whatever it waits for there; the one it turns into
  // it keeps.
  const held = queue ? undefined : grid.agentAisle.get(id);
  if (held && held.aisleId !== want.aisleId) grid.leaveAisleIfOut(id, x, z, state.trolley);
  const aisle = grid.aisles.get(want.aisleId), meeting = nav && nav.shared(want.aisleId);
  // A place kept in an aisle but not taken yet goes to a truck that asks for the aisle.
  if (aisle && aisle.forkliftWaiters.size && grid.claims.get(id) === want.aisleId && !grid.agentAisle.has(id) && !state.inRow) grid.dropClaim(id);
  const inDest = Boolean((aisle && aisle.pickers.has(id)) || (mine && mine.aisleId === want.aisleId));
  grid.dropClaim(id, want.aisleId);
  // Rule F (TrafficGrid.noteAisleWaiter): a queued picker renews its place while it walks to its aisle, turns round or
  // stands aside for a truck.
  if (want.aisleId && !queue && (!inDest || !grid.agentAisle.has(id))) grid.touchAisleWaiter(id, want.aisleId);

  // Its route has changed, or it only goes through: no longer in the queue it was in.
  const queued = queue ? undefined : grid.agentQueuedAisle.get(id);
  if (queued && queued !== want.aisleId && (want.aisleId || !route || !route.slice(step, step + 3).some((w) => grid.classify(w.x, w.z).aisleId === queued) || (passing && !barred && queued === front.id))) grid.leaveQueue(id);
  // Sent aside, turning round or on its way back it keeps its place, unless somebody holds it up there.
  else if (queued && (state.given || state.rev || state.heldFor < PLACE_KEPT_S)) grid.touchAisleWaiter(id, queued);

  // Turning back finishes first (the body turns in place, the trolley stays put).
  if (state.rev) {
    const m = reversalTick(state, x, z, dt);
    return m;
  }
  // The body was turned to its work: back to the bar first, on the side of it that the way on asks for.
  if (state.heading != null && Math.abs(wrap(state.heading - facingOf(state))) > 1.1) {
    const face = facingOf(state), T = state.trolley, behind = (goal.x - T.x) * Math.cos(face) + (goal.z - T.z) * Math.sin(face) < -1.5;
    state.rev = behind ? { to: state.tmode === "pull" ? "push" : "pull", hb: wrap(face + Math.PI), wait: 0 } : { to: state.tmode, hb: face, wait: 0 };
    return reversalTick(state, x, z, dt);
  }
  const shares = nav && cur.aisleId && nav.shared(cur.aisleId);
  // Between the others of a two-lane aisle nobody makes room, but for who has to get out of a truck's way at its mouth; what
  // was begun at its end is ended.
  if (!shares || state.truckFor > ROOM_S || state.given || askedForTruck(grid, id, x, z, everybody)) {
    const m = makeRoom(grid, ctx);
    if (m) return m;
  }
  // Its turn, but somebody who waits for the same aisle stands in its way and has nowhere to go: that one goes first.
  if (want.aisleId && !queue && !mine && !barred && !grid.agentAisle.has(id) && state.heldFor > AFTER_YOU_S && grid.agentQueuedAisle.get(state.heldBy) === want.aisleId &&
    !(aisle && aisle.pickers.has(state.heldBy)) && grid.goAhead(state.heldBy, id, want.aisleId)) state.heldFor = 0;
  if (!queue) {
    if (shares) return sharedStep(grid, ctx, dest, shares, meta);
    const vehicle = aisle && !inDest && grid.truckFor(want.aisleId, barred && want.aisleId === front.id);
    let opposed = !meeting && !barred && !inDest && aisle && aisle.pickers.size > 0 && !grid.mayJoin(aisle, grid.inferAisleEntryIntent(route, step, want.aisleId));
    const taken = !vehicle && !barred && !inDest && want.aisleId ? grid.placeTaken(id, want.aisleId, route, step) : null;
    if (taken) opposed = true;
    // A picker with someone queued ahead for its aisle waits beside the mouth instead of in it.
    // From in front of the last row it walks out to the corridor first, unless it waits for an aisle south of it.
    const inFront = Boolean(front) && want.cz < front.line + 1 && atFront(grid, state.trolley.x, state.trolley.z);
    const floor = !inFront && ((!mine && (cur.kind === "corridor" || (cur.kind === "open" && Math.abs(x - nearestCorridorX(grid, x)) < 5))) || (cur.kind === "aisle" && !isInRow(grid, ctx)) || // not between the racks yet
      (mine && Math.abs(goal.z - mine.cz) > 0.5 && Math.abs(state.trolley.x - nearestCorridorX(grid, x)) < 1)); // or about to turn out of another one
    const ahead = want.aisleId && !inDest && !barred && floor ? inTheMouth(grid, ctx, want, wantX, everybody) || grid.queuedAhead(want.aisleId, id) : null;
    // An aisle people may meet in is entered one by one, when there is a free place inside (autonomy.js enter).
    let refused = null;
    if (meeting && !vehicle && !ahead) {
      refused = askIn(grid, id, x, z, { x: wantX, z: want.cz }, meeting, state);
      opposed = Boolean(refused);
    } else if (meeting) nav.release(id);
    if (floor && want.aisleId && (vehicle || opposed || ahead)) {
      const blocker = vehicle || taken || (refused ? refused.who : opposed ? aisle.pickers.values().next().value : ahead);
      // Waiting for its own aisle (not to go through in front of the last row): hold a place in its queue.
      if (!barred) grid.noteAisleWaiter(id, want.aisleId);
      // Somebody held behind this waiter for over CROWD_SECONDS gets one more place of room.
      const crowded = [...grid.waitState].some(([pid, w]) => pid !== id && w.blockedBy === id && w.blockedFor > CROWD_SECONDS && w.reason === `queued behind ${id}`);
      return giveWay(grid, ctx, { dest: want, vehicle, blocker, crowded,
        reason: vehicle ? `forklift ${vehicle} in aisle` : refused ? refused.text : opposed ? "give way at aisle end" : `aisle queue (${ahead})` });
    }
  }
  if (want.aisleId && !queue && !meeting && !inDest && !mine && !barred && cur.kind === "corridor" && !(front && want.cz < front.line + 1 && atFront(grid, state.trolley.x, state.trolley.z))) grid.claimAisle(id, want.aisleId, route, step);
  if (barred) dest = OPEN;
  const lane = nav && dest.kind === "aisle" && nav.shared(dest.aisleId) && nav.units.get(id);
  return walkTo(grid, ctx, dest, next, dest.kind === "aisle" ? (lane && lane.turnZ) || rowAt(grid, dest.cx, dest.cz, racks) : 0); // dest.cx: between the racks also when it goes through to the next corridor
}

module.exports = { routeStep };
