"use strict";
// A picker with its trolley, moved as one thing (docs/sim/movement-behaviour.md, "The trolley is what is steered").
// The state is the trolley: its centre and its heading (state.trolley). The picker stands TROLLEY_OFFSET behind it, at the
// bar: it pushes (tmode "push", walks towards the trolley) or pulls (tmode "pull", walks away from it). In a tick the
// trolley rolls along its heading, turns about its own centre while the picker walks round it, and is nudged a little to
// one side. All three are bounded, so neither can jump, and a step that would touch a rack is not taken.
const { BODY_RADIUS, TROLLEY_OFFSET, TROLLEY_HALF_L, TROLLEY_HALF_W, bodyRackOverlap, trolleyRackOverlap } = require("./rackClearance");

const TURN = 1.25; // rad/s, C: 90 degrees in 1.3 s, 1.3 m/s along the arc the picker walks
const NUDGE = 0.3; // m/s sideways, C: straightening a trolley up on its swivel castors
const HASTE = 1.25; // the picker's own speed may exceed the trolley's by this in a bend
const LEAN = 0.7, STRAIGHT = 0.35; // rad: how far the body is turned from the bar while it walks the trolley round; a step this little off the way it faces does not turn it
const BODY_TURN = 2.4, LEANING = 0.8; // rad/s: the whole body, and against the bar
const GAP = 0.01; // m kept to a rack
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lim) => Math.max(-lim, Math.min(lim, v));
const round = (v) => Math.round(v * 1e10) / 1e10;

const facingOf = (state) => (state.tmode === "pull" ? wrap(state.trolley.heading + Math.PI) : state.trolley.heading);
const bodyOf = (cx, cz, heading) => ({ x: round(cx - TROLLEY_OFFSET * Math.cos(heading)), z: round(cz - TROLLEY_OFFSET * Math.sin(heading)) });

// The trolley a picker takes at the start: ahead of it, the way it faces.
function ensureCart(state, x, z, heading) {
  if (state.trolley) return state.trolley;
  const h = round(state.heading ?? heading);
  state.tmode = "push";
  state.trolley = { x: round(x + TROLLEY_OFFSET * Math.cos(h)), z: round(z + TROLLEY_OFFSET * Math.sin(h)), heading: h, parked: false };
  return state.trolley;
}

function rackDepth(body, cart, racks) {
  if (!racks.length) return 0;
  return bodyRackOverlap(body.x, body.z, racks, BODY_RADIUS + GAP).pen +
    trolleyRackOverlap(cart.x, cart.z, cart.heading, racks, TROLLEY_HALF_L + GAP, TROLLEY_HALF_W + GAP).pen;
}

// roll: m along the way it faces, turn: rad, nudge: { x, z } m. Returns { body, cart } or null when it meets a rack.
function place(state, T, roll, turn, nudge, racks, now) {
  const face = wrap(facingOf(state) + turn), heading = round(wrap(T.heading + turn));
  const cart = { x: round(T.x + roll * Math.cos(face) + nudge.x), z: round(T.z + roll * Math.sin(face) + nudge.z), heading, parked: false };
  const body = bodyOf(cart.x, cart.z, heading);
  return rackDepth(body, cart, racks) <= now + 1e-9 ? { body, cart, face, roll } : null;
}

// One tick. want: { roll, turn, nudge }. What does not fit between the racks is tried in parts.
function moveCart(state, x, z, want, racks, dt, pace) {
  const T = state.trolley, faced = facingOf(state), turn = clamp(want.turn, TURN * dt), none = { x: 0, z: 0 };
  const n = Math.hypot(want.nudge.x, want.nudge.z), k = n > NUDGE * dt ? NUDGE * dt / n : 1, nudge = { x: want.nudge.x * k, z: want.nudge.z * k };
  // In a bend the picker walks further than the trolley rolls.
  const arc = TROLLEY_OFFSET * Math.abs(turn), most = Math.max(TROLLEY_OFFSET * TURN, pace * HASTE) * dt;
  const roll = Math.min(want.roll, Math.sqrt(Math.max(0, most * most - arc * arc)));
  const now = rackDepth({ x, z }, T, racks);
  const to = place(state, T, roll, turn, nudge, racks, now) || place(state, T, roll, turn, none, racks, now) || place(state, T, 0, turn, nudge, racks, now) ||
    place(state, T, roll, 0, nudge, racks, now) || (roll > 0 && place(state, T, roll, 0, none, racks, now)) || place(state, T, 0, turn, none, racks, now) || place(state, T, 0, 0, nudge, racks, now) || { body: { x, z }, cart: { ...T }, face: facingOf(state), roll: 0 };
  state.prevTrolley = T;
  state.prevHeading = state.heading ?? to.face;
  state.trolley = to.cart;
  state.trolleyFresh = true;
  // The body looks where it walks, as far as both hands on the bar allow.
  const dx = to.body.x - x, dz = to.body.z - z, step = Math.hypot(dx, dz), was = state.heading ?? to.face;
  const off = step > 0.02 ? wrap(Math.atan2(dz, dx) - to.face) : 0;
  const look = Math.abs(off) < STRAIGHT || Math.abs(off) > 2.2 ? 0 : clamp(off - Math.sign(off) * STRAIGHT, LEAN); // over 2.2: a step backwards
  const leans = wrap(was - faced), lean = leans + clamp(look - leans, LEANING * dt); // no swinging about from step to step
  state.heading = round(wrap(was + clamp(wrap(to.face + lean - was), BODY_TURN * dt)));
  state.vx = round(to.roll / dt * Math.cos(to.face));
  state.vz = round(to.roll / dt * Math.sin(to.face));
  return to;
}

module.exports = { TURN, NUDGE, wrap, round, facingOf, bodyOf, ensureCart, moveCart };
