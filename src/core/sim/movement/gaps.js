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
  const ac = Math.cos(a.heading), as = Math.sin(a.heading), bc = Math.cos(b.heading), bs = Math.sin(b.heading), dx = b.x - a.x, dz = b.z - a.z;
  const apart = (nx, nz) => Math.abs(dx * nx + dz * nz) - TROLLEY_HALF_L * (Math.abs(ac * nx + as * nz) + Math.abs(bc * nx + bs * nz)) -
    TROLLEY_HALF_W * (Math.abs(-as * nx + ac * nz) + Math.abs(-bs * nx + bc * nz));
  return Math.max(apart(ac, as), apart(-as, ac), apart(bc, bs), apart(-bs, bc));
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
