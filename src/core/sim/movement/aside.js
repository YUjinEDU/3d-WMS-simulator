"use strict";
// Pulling over for a forklift (docs/sim/movement-behaviour.md, rule D). A corridor is 3.7 m wide and a truck 1.0 m: whoever
// stands close to the racks with the trolley in line leaves room for it, and it goes past at walking pace
// (movement/index.js). So a picker in the way of a truck that is coming, or that asks for room, walks to the nearest place
// at the side that is clear of all of the way the truck still has, stands there, and walks on when it has passed.
const { BODY_RADIUS, TROLLEY_OFFSET, TROLLEY_HALF_L, TROLLEY_HALF_W, bodyRackOverlap, trolleyRackOverlap } = require("./rackClearance");
const { room } = require("./gaps");
const { onLeg } = require("./forkliftTraffic");

const FACING = 5, FACED = 11; // m: a truck this near that waits for a picker stands before it; and until the picker is out of its way
const AHEAD = 9; // m of a truck's way that is looked at, C
const HALF = 0.5; // m, half a truck's width
const MAN = HALF + BODY_RADIUS + 0.3; // m from the line a truck drives to a person standing aside
const CART = HALF + 0.2; // m and to a trolley
const TRUCK_CLOSE = 0.04; // m to a truck that somebody works a trolley away from
const PIVOT = 1.96; // m a truck sweeps where it turns (forkliftTraffic.js PIVOT_R)
const TAIL = 1.3, FORKS = 1.75; // m behind and ahead of the point its place is given by

const toLeg = (px, pz, a, b) => {
  const dx = b.x - a.x, dz = b.z - a.z, l = dx * dx + dz * dz, t = l ? Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / l)) : 0;
  return Math.hypot(px - a.x - t * dx, pz - a.z - t * dz);
};

// The floor a truck still needs: legs and turning points, from its tail to its fork tips or AHEAD metres on.
function wayOf(truck, heading) {
  const path = truck.path ? truck.path.slice(truck.pathIdx || 0) : [];
  if (!path.length) return null;
  const pts = [{ x: truck.x, z: truck.z }], turns = [];
  let left = AHEAD;
  for (const p of path) {
    const a = pts[pts.length - 1], d = Math.hypot(p.x - a.x, p.z - a.z);
    if (d < 0.05) continue;
    const k = Math.min(1, left / d);
    pts.push({ x: a.x + (p.x - a.x) * k, z: a.z + (p.z - a.z) * k });
    left -= d;
    if (left <= 0) break;
  }
  if (pts.length < 2) return null;
  // Which way the body points on each leg, and where it turns; at the start: still turning where it stands.
  let body = heading;
  const ends = [TAIL, FORKS];
  for (let i = 1; i < pts.length; i++) {
    const legH = Math.atan2(pts[i].z - pts[i - 1].z, pts[i].x - pts[i - 1].x), next = body === undefined ? legH : onLeg(body, legH);
    if (body !== undefined && Math.abs(Math.sin((next - body) / 2)) > (i === 1 ? 0.03 : 0.25)) turns.push(pts[i - 1]);
    body = next;
    if (i === 1 && next !== legH) ends[0] = FORKS; // backwards: the forks trail
    if (i === pts.length - 1 && next !== legH) ends[1] = TAIL;
  }
  const [p, q] = pts, f = Math.hypot(q.x - p.x, q.z - p.z), e = pts[pts.length - 1], d = pts[pts.length - 2], g = Math.hypot(e.x - d.x, e.z - d.z);
  const legs = [{ x: p.x - (q.x - p.x) / f * ends[0], z: p.z - (q.z - p.z) / f * ends[0] }, ...pts.slice(1, -1), { x: e.x + (e.x - d.x) / g * ends[1], z: e.z + (e.z - d.z) / g * ends[1] }];
  return { id: truck.id, legs, turns };
}

function cornersOf(t) {
  const c = Math.cos(t.heading), s = Math.sin(t.heading), out = [[t.x, t.z]];
  for (const l of [-TROLLEY_HALF_L, TROLLEY_HALF_L]) for (const w of [-TROLLEY_HALF_W, TROLLEY_HALF_W]) out.push([t.x + l * c - w * s, t.z + l * s + w * c]);
  return out;
}

// Can the truck go its way past this body and trolley?
function clearOf(way, body, cart) {
  const box = cart ? cornersOf(cart) : [];
  for (const t of way.turns) {
    if (Math.hypot(body.x - t.x, body.z - t.z) < PIVOT + BODY_RADIUS + 0.1) return false;
    if (box.some(([x, z]) => Math.hypot(x - t.x, z - t.z) < PIVOT + 0.1)) return false;
  }
  for (let i = 1; i < way.legs.length; i++) {
    const a = way.legs[i - 1], b = way.legs[i];
    if (toLeg(body.x, body.z, a, b) < MAN || box.some(([x, z]) => toLeg(x, z, a, b) < CART)) return false;
  }
  return true;
}

// m between a truck (heading h) and a body or trolley, box against box; 0 or less: they touch.
const offBox = (px, pz, bx, bz, h, l0, l1, hw) => {
  const c = Math.cos(h), s = Math.sin(h), u = (px - bx) * c + (pz - bz) * s, v = Math.abs(-(px - bx) * s + (pz - bz) * c) - hw;
  const o = Math.max(l0 - u, u - l1);
  return o > 0 || v > 0 ? Math.hypot(Math.max(0, o), Math.max(0, v)) : Math.max(o, v);
};
function truckGap(x, z, h, body, cart) {
  let gap = offBox(body.x, body.z, x, z, h, -TAIL, FORKS, HALF) - BODY_RADIUS;
  if (!cart) return gap;
  for (const [px, pz] of cornersOf(cart)) gap = Math.min(gap, offBox(px, pz, x, z, h, -TAIL, FORKS, HALF));
  const c = Math.cos(h), s = Math.sin(h);
  for (const l of [-TAIL, 0, FORKS]) for (const w of [-HALF, HALF]) {
    gap = Math.min(gap, offBox(x + l * c - w * s, z + l * s + w * c, cart.x, cart.z, cart.heading, -TROLLEY_HALF_L, TROLLEY_HALF_L, TROLLEY_HALF_W));
  }
  return gap;
}

// Metres from (x, z) to the way a truck still has; where it turns, that is as wide as it sweeps.
const fromWay = (way, x, z) => Math.min(...way.legs.slice(1).map((b, i) => toLeg(x, z, way.legs[i], b)), ...way.turns.map((t) => Math.hypot(x - t.x, z - t.z) - PIVOT + HALF));

// The trucks a picker at (x, z) has to think of: on their way, or stopped by a person or by this one, and near.
function trucksNear(grid, peers, id, x, z, stopped, self, given) {
  const out = [];
  for (const p of peers) {
    if (!p.vehicle) continue;
    const held = grid.waitState.get(p.id), by = held && held.blockedBy;
    if (Math.hypot(p.x - x, p.z - z) > AHEAD + (given === p.id ? 8 : 4)) continue; // aside for it: a step back does not put it out of sight
    // It stands in its own aisle and waits for this picker to come out of another one: come out, then.
    if (by === self && held.kind === "grid" && Math.abs(p.z - z) > 1.5 && Math.min(Math.abs(p.x - grid.ccX), Math.abs(p.x - grid.lcX), Math.abs(p.x - grid.rcX)) > 3.5) continue;
    // The one that has stopped this picker: whatever it does, it is in the way. Also once it is some steps aside for it.
    if (stopped === p.id && Math.hypot(p.x - x, p.z - z) < (given === p.id ? FACED : FACING)) {
      const way = wayOf(p, grid.motion.state(p.id).heading);
      if (way) out.push(way);
      continue;
    }
    if (by && !(typeof by === "string" && by.startsWith("P"))) continue;
    if (by ? held.kind === "grid" && !(by === id && Math.hypot(p.x - x, p.z - z) < (given === p.id ? FACED : FACING)) : given !== p.id && Math.hypot(p.vx, p.vz) < 0.02) continue; // it waits for an aisle: it is not coming now; who is aside for it already stays there while it stops for a moment
    const way = wayOf(p, grid.motion.state(p.id).heading);
    if (way) out.push(way);
  }
  return out;
}

// Can the trolley go straight from T to `to`, turning evenly on the way, without touching a rack or coming closer to anybody
// in people = [{ p, cart, now }] (now: how far off they are at the start)?
function wayFree(T, to, racks, people, trucks) {
  const n = Math.ceil(Math.max(Math.hypot(to.x - T.x, to.z - T.z) / 0.15, Math.abs(to.heading - T.heading) / 0.15));
  for (let i = n; i > 0; i--) {
    const k = i / n, h = T.heading + (to.heading - T.heading) * k, x = T.x + (to.x - T.x) * k, z = T.z + (to.z - T.z) * k;
    if (bodyRackOverlap(x - TROLLEY_OFFSET * Math.cos(h), z - TROLLEY_OFFSET * Math.sin(h), racks, BODY_RADIUS + 0.03).pen > 0) return false;
    if (trolleyRackOverlap(x, z, h, racks, TROLLEY_HALF_L + 0.03, TROLLEY_HALF_W + 0.03).pen > 0) return false;
    if (i === n) continue;
    const cart = { x, z, heading: h }, body = { x: x - TROLLEY_OFFSET * Math.cos(h), z: z - TROLLEY_OFFSET * Math.sin(h) };
    for (const q of people) if (room(body, cart, q.p, q.cart) < Math.min(0.08, Math.max(0.03, q.now - 0.03))) return false;
    for (const q of trucks) if (truckGap(q.x, q.z, q.h, body, cart) < Math.min(0.15, q.now)) return false;
  }
  return true;
}

// Where a picker may walk to on its way round: not into an aisle it has no place in; out of one it stands in, always.
function allowed(grid, id, body, cart) {
  const a = grid.aisleIdAt(body.x, body.z), b = grid.aisleIdAt(cart.x, cart.z);
  const may = (p) => { const at = grid.aisleIdAt(p.x, p.z); return at === null || at === a || at === b || grid.mayStand(id, p.x, p.z); };
  return (t, c) => may(t) && may(c);
}

// The nearest place a picker can shuffle its trolley to that is clear by clear(body, cart) and of everybody in `near`:
// some steps on or back, over to one side, straightened up; or, when there is none, turned on the spot first and then on.
// { x, z, heading, first } of the trolley (first: the heading to turn to before it goes) or null.
// along: only on and back (between racks).
const STEPS = [0, 0.15, -0.15, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.3, -1.3, 1.8, -1.8, 2.4, -2.4, 3, -3, 4, -4, 5, -5, 6.2, -6.2];
const OVERS = [0, 0.15, -0.15, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2, 1.6, -1.6];
const ONLY = [0];
function shufflePlace(grid, id, state, clear, near, racks, along = false, vehicles = []) {
  const T = state.trolley, on = state.tmode === "pull" ? -1 : 1, axis = Math.round(T.heading / (Math.PI / 2)) * Math.PI / 2;
  const T0 = { x: T.x - TROLLEY_OFFSET * Math.cos(T.heading), z: T.z - TROLLEY_OFFSET * Math.sin(T.heading) };
  const people = near.map((p) => { const cart = grid.motion.state(p.id).trolley; return { p, cart, now: room(T0, T, p, cart) }; });
  const trucks = vehicles.map((p) => { const h = grid.motion.state(p.id).heading ?? 0; return { x: p.x, z: p.z, h, now: Math.max(TRUCK_CLOSE + 0.01, truckGap(p.x, p.z, h, T0, T) - 0.01) }; });
  const may = allowed(grid, id, T0, T);
  let best = null, least = Infinity;
  const search = (h, first, from, extra) => {
    const c = Math.cos(h), s = Math.sin(h);
    for (const l of STEPS) for (const w of along ? ONLY : OVERS) {
      const cost = Math.abs(l) * (l * on < 0 ? 1.4 : 1) + Math.abs(w) * 2 + extra;
      if (cost >= least) continue;
      const cart = { x: T.x + l * c - w * s, z: T.z + l * s + w * c, heading: h }, body = { x: cart.x - TROLLEY_OFFSET * c, z: cart.z - TROLLEY_OFFSET * s };
      if (!clear(body, cart) || !may(body, cart)) continue;
      if (people.some((q) => room(body, cart, q.p, q.cart) < 0.1)) continue;
      if (!wayFree(from, cart, racks, people, trucks)) continue;
      best = { ...cart, first }; least = cost;
    }
  };
  search(T.heading, undefined, T, 0);
  if (along) return best;
  if (Math.abs(axis - T.heading) > 0.15) search(axis, undefined, T, 0.4);
  if (!best) for (const turn of [Math.PI / 2, -Math.PI / 2]) {
    const to = { x: T.x, z: T.z, heading: axis + turn };
    if (wayFree(T, to, racks, people, trucks)) search(to.heading, to.heading, to, 2);
  }
  return best;
}

// When no straight way leads to a clear place: the cheapest way there in small moves, as somebody works a trolley out of a
// tight spot: on, back, a step over, a turn on the spot. A search over places CELL apart and headings SECTOR apart, in the
// order of their cost. clear(body, cart, fits): fits(cart, body) tells whether there is room elsewhere. Returns the poses of the trolley on the way, or null.
const CELL = 0.15, SECTOR = Math.PI / 12, REACHES = 4.5; // m, rad, m, C
function wayOut(grid, id, state, clear, near, racks, vehicles, most = 5000) { // most: places looked at, C
  const T = state.trolley, on = state.tmode === "pull" ? -1 : 1;
  const bodyAt = (t) => ({ x: t.x - TROLLEY_OFFSET * Math.cos(t.heading), z: t.z - TROLLEY_OFFSET * Math.sin(t.heading) });
  const T0 = bodyAt(T), close = racks.filter((k) => k.x0 < T.x + 7 && k.x1 > T.x - 7 && k.z0 < T.z + 7 && k.z1 > T.z - 7);
  const people = near.map((p) => { const cart = grid.motion.state(p.id).trolley; return { p, cart, least: Math.min(0.08, Math.max(0.03, room(T0, T, p, cart) - 0.03)) }; });
  const trucks = vehicles.map((p) => { const h = grid.motion.state(p.id).heading ?? 0; return { x: p.x, z: p.z, h, least: Math.min(0.15, Math.max(TRUCK_CLOSE + 0.01, truckGap(p.x, p.z, h, T0, T) - 0.01)) }; });
  const may = allowed(grid, id, T0, T);
  const fits = (t, b) => bodyRackOverlap(b.x, b.z, close, BODY_RADIUS + 0.03).pen <= 0 &&
    trolleyRackOverlap(t.x, t.z, t.heading, close, TROLLEY_HALF_L + 0.03, TROLLEY_HALF_W + 0.03).pen <= 0 &&
    people.every((q) => room(b, t, q.p, q.cart) >= q.least) && trucks.every((q) => truckGap(q.x, q.z, q.h, b, t) >= q.least) && may(b, t);
  // Costs are whole numbers: one list of places for each cost still open. A trolley is pushed sideways a step or two, not
  // for metres: side counts those steps.
  const lists = [[{ t: { x: T.x, z: T.z, heading: T.heading }, from: null, move: 0, side: 0 }]], seen = new Set();
  let looked = 0;
  for (let cost = 0; cost < lists.length && looked < most; cost++) for (const n of lists[cost] || []) {
    const t = n.t, key = `${Math.round((t.x - T.x) / CELL)},${Math.round((t.z - T.z) / CELL)},${Math.round(t.heading / SECTOR * 2) % 48}`;
    if (seen.has(key)) continue;
    seen.add(key);
    looked++;
    const body = bodyAt(t);
    if (n.from && !fits(t, body)) continue;
    if (n.move > 4) { // a rack end between two headings
      const half = { x: t.x, z: t.z, heading: (t.heading + n.from.t.heading) / 2 };
      if (!fits(half, bodyAt(half))) continue;
    }
    if (n.from && clear(body, t, fits) && people.every((q) => room(body, t, q.p, q.cart) >= 0.1)) {
      const way = [];
      // One pose for each move and each quarter turn: which way round it turns is part of the way.
      for (let k = n; k.from; k = k.from) if (!way.length || k.move !== way[0].move || Math.abs(k.t.heading - way[0].heading) > 1.6) way.unshift({ ...k.t, move: k.move });
      return way.map((w) => ({ x: w.x, z: w.z, heading: w.heading }));
    }
    const c = Math.cos(t.heading), s = Math.sin(t.heading), k = t.heading / SECTOR;
    const add = (move, price, x, z, heading) => {
      if (Math.hypot(x - T.x, z - T.z) > REACHES) return;
      const at = cost + price + (n.move && n.move !== move ? 4 : 0);
      (lists[at] ||= []).push({ t: { x, z, heading }, from: n, move, side: move === 3 || move === 4 ? n.side + 1 : 0 });
    };
    add(1, on > 0 ? 5 : 7, t.x + CELL * c, t.z + CELL * s, t.heading);
    add(2, on > 0 ? 7 : 5, t.x - CELL * c, t.z - CELL * s, t.heading);
    const over = n.side < 4 ? 10 : 30;
    add(3, over, t.x - CELL * s, t.z + CELL * c, t.heading);
    add(4, over, t.x + CELL * s, t.z - CELL * c, t.heading);
    add(5, 9, t.x, t.z, (Math.floor(k + 1e-6) + 1) * SECTOR);
    add(6, 9, t.x, t.z, (Math.ceil(k - 1e-6) - 1) * SECTOR);
  }
  return null;
}

module.exports = { TRUCK_CLOSE, wayOut, trucksNear, clearOf, fromWay, truckGap, shufflePlace };
