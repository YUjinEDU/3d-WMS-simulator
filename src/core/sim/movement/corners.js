"use strict";
// Corners walked as a curve (move rule "autonomous", docs/sim/autonomous-movement-ko.md). Before a route point where the
// way turns by a right angle, a picker looks for the widest quarter circle on which its body and trolley stay clear of
// racks and people, and walks it without stopping. No room for any: it turns on the spot as before. Only turning
// points are cut, never a point where work is done.
//
// The curve gives the place and the heading, the motion kernel the speed (people in the way, acceleration), so what
// was checked is what is walked.
const { BODY_RADIUS, TROLLEY_OFFSET, TROLLEY_HALF_L, TROLLEY_HALF_W, bodyRackOverlap, trolleyRackOverlap, racksForGrid } = require("./rackClearance");
const { EDGE } = require("./space");

const RADII = [1.5, 1.2, 0.9, 0.6]; // m, C: a pushed trolley is walked round about 1 m of floor
const LATERAL = 0.9; // m/s2 across the curve: speed at most sqrt(LATERAL * radius)
const BLIND = 0.8; // m/s out of a one-lane aisle, where nobody in the corridor is seen before
const LEAD = 0.35; // m of straight floor a curve may begin with (a tick at 1.4 m/s)
const TAIL = 0.3; // m straight on after it that must be free as well
const STEP = 0.12; // m between two places checked
const RACK_GAP = 0.03; // m left to a rack
const GAP = 0.12; // m left to a person or a trolley
const NEAR = 5; // m within which people matter; a forklift moving this near means no curve
const TRUCK = 3; // m to a forklift standing still
const GIVE_UP = 2; // s held on a curve before it is left

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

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

// Place and heading s metres along a curve: lead, quarter circle, straight on.
function at(c, s) {
  const arc = c.r * Math.PI / 2, along = Math.min(s, c.lead), on = Math.max(0, Math.min(arc, s - c.lead)), after = Math.max(0, s - c.lead - arc);
  const a = on / c.r, f = along + c.r * Math.sin(a), g = c.r * (1 - Math.cos(a)) + after;
  const h = Math.atan2(c.d1.z, c.d1.x) + a * Math.sign(c.d1.x * c.d2.z - c.d1.z * c.d2.x);
  return { x: c.x + c.d1.x * f + c.d2.x * g, z: c.z + c.d1.z * f + c.d2.z * g, heading: wrap(h) };
}

class Corners {
  constructor(nav) {
    this.nav = nav;
    this.curves = new Map(); // picker id -> the curve it walks
  }

  // Who the picker would touch between s metres and the end of the curve, or null. People are taken to walk on as they
  // do now; "rack" for the racks (checked once, before the curve begins).
  meets(id, curve, s, pace, peers, racks) {
    const states = this.nav.grid.motion.states, sign = curve.pull ? -1 : 1;
    const people = peers.filter((p) => p.id !== id && p.active !== false && Math.hypot(p.x - curve.x, p.z - curve.z) < NEAR);
    const truck = people.find((p) => p.vehicle && (Math.hypot(p.vx, p.vz) > 0.05 || Math.hypot(p.x - curve.x, p.z - curve.z) < TRUCK));
    if (truck) return truck.id;
    const now = [];
    for (let q = s; q <= curve.len + TAIL; q += STEP) {
      const b = at(curve, q), t = Math.max(0, q - s) / pace;
      const cart = { x: b.x + sign * TROLLEY_OFFSET * Math.cos(b.heading), z: b.z + sign * TROLLEY_OFFSET * Math.sin(b.heading), heading: b.heading };
      if (racks && (bodyRackOverlap(b.x, b.z, racks, BODY_RADIUS + RACK_GAP).pen > 0 ||
        trolleyRackOverlap(cart.x, cart.z, cart.heading, racks, TROLLEY_HALF_L + RACK_GAP, TROLLEY_HALF_W + RACK_GAP).pen > 0)) return "rack";
      for (let i = 0; i < people.length; i++) {
        const p = people[i], mx = p.vx * t, mz = p.vz * t, own = states.get(p.id)?.trolley;
        const left = room(b, cart, { x: p.x + mx, z: p.z + mz }, own && { x: own.x + (own.parked ? 0 : mx), z: own.z + (own.parked ? 0 : mz), heading: own.heading });
        if (q === s) now[i] = left; // standing close already: moving off is fine, coming closer is not
        if (left < Math.min(GAP, now[i] - 0.02)) return p.id;
      }
    }
    return null;
  }

  smallest(id) { return RADII[RADII.length - 1] * this.nav.style(id).corner; }

  // The z on which to turn into a two-lane aisle: its lane when some curve onto it passes the racks, else the middle.
  line(id, z, d2, aisle, lane, pull) {
    const x = (d2.x > 0 ? aisle.west : aisle.east) - d2.x * 0.1, racks = racksForGrid(this.nav.grid);
    const to = aisle.lanes[lane], d1 = { x: 0, z: Math.sign(to - z) || 1 };
    const fits = RADII.map((r) => r * this.nav.style(id).corner).some((r) => {
      const c = { x, z: to - d1.z * r, d1, d2, r, lead: 0, len: r * Math.PI / 2, pull };
      return r <= EDGE + 0.08 && !this.meets(id, c, 0, 1, [], racks);
    });
    return fits ? to : aisle.mid;
  }

  // Looks for a curve from here onto the line the way goes on along. me: { x, z, heading, pull }; d1 / d2: unit
  // directions before and after the corner; line: the x (or z) of the way after it; deep: true when that way is an
  // aisle, where the picker has to be straight before it is between the racks.
  look(id, me, d1, d2, line, { deep, blind, corridorX }, peers, speed, racks) {
    if (Math.abs(wrap(me.heading - Math.atan2(d1.z, d1.x))) > 0.25) return null;
    const left = d1.x ? (line - me.x) * d1.x : (line - me.z) * d1.z, size = this.nav.style(id).corner;
    const options = [];
    let curve = null;
    for (const base of RADII) {
      const r = base * size;
      if (left > r + LEAD) break; // not there yet: a wide curve is still possible later
      if (left < r) continue;
      const c = { x: me.x, z: me.z, d1, d2, r, lead: left - r, len: left - r + r * Math.PI / 2, s: 0, before: 0, pull: me.pull, held: 0, v: Math.min(speed, Math.sqrt(LATERAL * r), blind ? BLIND : Infinity) };
      const end = at(c, c.len);
      const who = deep && Math.abs(end.x - corridorX) > EDGE - 0.02 ? "rack" : this.meets(id, c, 0, c.v, peers, racks);
      options.push({ key: `curve ${base}`, ok: !who, why: who ? (who === "rack" ? "rack" : "person") : null, who: who === "rack" ? null : who });
      if (!who) { curve = c; break; }
    }
    if (!options.length) return null;
    const { curves } = this.nav.tally(id), grid = this.nav.grid;
    if (curve) {
      this.curves.set(id, curve);
      curves.tried++;
      const key = RADII.find((base) => Math.abs(base * size - curve.r) < 1e-9);
      curves.radius[key] = (curves.radius[key] || 0) + 1;
    }
    const path = curve ? [0, 0.25, 0.5, 0.75, 1].map((k) => at(curve, k * curve.len)) : [me];
    this.nav.views.set(id, { at: grid.now, place: null, kind: "corner", chosen: curve ? options[options.length - 1].key : "turn",
      options: [...options, { key: "turn", ok: true, why: null, who: null }], path: path.map(({ x, z }) => ({ x, z })) });
    return curve;
  }

  // One tick on the curve: a result for routeStep, or null when there is none (any more).
  step(id, x, z, agent, peers, dt) {
    const c = this.curves.get(id);
    if (!c) return null;
    const grid = this.nav.grid, on = (s) => { const p = at(c, s); return Math.hypot(p.x - x, p.z - z) < 0.02; };
    // The sim may refuse a step (somebody else's floor): then the picker still stands where it was.
    if (!on(c.s)) {
      if (!on(c.before)) return this.end(id, false);
      c.s = c.before;
    }
    if (c.s >= c.len - 1e-6) return this.end(id, true);
    const who = this.meets(id, c, c.s, c.v, peers, null);
    if (who) {
      if ((c.held += dt) > GIVE_UP) return this.end(id, false);
      grid.motion.stop(id);
      grid.recordWait(id, x, z, dt, who, `corner: ${who}`);
      return { nx: x, nz: z, travel: 0, heading: at(c, c.s).heading, ttc: Infinity, stoppedBehind: null, limiter: who,
        trolley: undefined, yielding: true, reversing: undefined, arrived: undefined };
    }
    c.held = 0;
    const m = grid.motion.step(agent, peers, at(c, c.s + 0.5), dt, c.v), state = grid.motion.state(id);
    c.before = c.s;
    c.s = Math.min(c.len, c.s + m.travel);
    const p = at(c, c.s), v = (c.s - c.before) / dt, round = (n) => Math.round(n * 1e10) / 1e10;
    m.nx = round(p.x); m.nz = round(p.z); m.travel = c.s - c.before;
    m.heading = state.heading = round(p.heading);
    state.vx = round(v * Math.cos(p.heading)); state.vz = round(v * Math.sin(p.heading));
    return m;
  }

  // Leaves the curve. Always null, so that the caller goes on without one.
  end(id, finished) {
    if (this.curves.delete(id)) this.nav.tally(id).curves[finished ? "done" : "stopped"]++;
    return null;
  }
}

module.exports = { Corners, room };
