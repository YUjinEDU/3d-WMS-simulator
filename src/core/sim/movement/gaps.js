"use strict";
// How much room there is between two pickers with their trolleys.
const { BODY_RADIUS, TROLLEY_HALF_L, TROLLEY_HALF_W } = require("./rackClearance");

// Distance from a point to a trolley box (0 inside).
function toBox(px, pz, t) {
  const c = Math.cos(t.heading), s = Math.sin(t.heading), dx = px - t.x, dz = pz - t.z;
  return Math.hypot(Math.max(0, Math.abs(dx * c + dz * s) - TROLLEY_HALF_L), Math.max(0, Math.abs(dz * c - dx * s) - TROLLEY_HALF_W));
}
// Gap between two trolley boxes (separating axes; negative when they overlap).
function boxGap(a, b) {
  const ax = [Math.cos(a.heading), Math.sin(a.heading)], bx = [Math.cos(b.heading), Math.sin(b.heading)], d = [b.x - a.x, b.z - a.z];
  const dot = (u, v) => Math.abs(u[0] * v[0] + u[1] * v[1]), side = (u) => [-u[1], u[0]];
  return Math.max(...[ax, side(ax), bx, side(bx)].map((n) => dot(d, n) - TROLLEY_HALF_L * (dot(ax, n) + dot(bx, n)) - TROLLEY_HALF_W * (dot(side(ax), n) + dot(side(bx), n))));
}
// Room between two pickers with their trolleys (negative = overlap depth).
function room(body, cart, other, theirs) {
  return Math.min(
    Math.hypot(body.x - other.x, body.z - other.z) - 2 * BODY_RADIUS,
    cart ? toBox(other.x, other.z, cart) - BODY_RADIUS : Infinity,
    theirs ? toBox(body.x, body.z, theirs) - BODY_RADIUS : Infinity,
    cart && theirs ? boxGap(cart, theirs) : Infinity
  );
}

module.exports = { room };
