"use strict";

// Forklift traffic rules (step 2.5a). Pure geometry plus the per-tick driving step; WarehouseSim owns the
// service phases, TrafficGrid owns the locks and the route reservations.
//
// 1. Aisle locks follow the body. Three points on the body axis decide which aisles a forklift is "in":
//    BODY_SAMPLES metres from the reference point along its heading (rear, centre, near the fork tips; each
//    about 0.3 m inside the 1.0 x 3.05 m footprint, src/core/footwear/assets/vehicles.js). Before any of them
//    enters an aisle the forklift holds that aisle's lock; while waiting for it, it stops short of the aisle.
//    A lock is released once no sample point is inside the aisle and the path ahead does not re-enter it.
//    The pickup aisle of a replenishment is therefore locked like any other.
// 2. Forklift against forklift: route reservation. A forklift may leave a stop only after it reserves the
//    whole route to its next stop: every leg as a capsule of radius ROUTE_R around the path, a pivot disc of
//    radius PIVOT_R at every corner where it turns in place, and its footprint at both ends (plus the disc at
//    the end when it turns there, which it keeps while it works: it turns back out on the same spot). Two
//    reservations never overlap (plus RESERVE_GAP). While it drives, its reservation shrinks to the rest of
//    the route; at rest it holds its footprint. Reservations are granted atomically, so two forklifts never
//    meet head-on in a 2.3 m corridor, where they cannot pass, and never pivot into each other.
const BODY_SAMPLES = [-1.0, 0.225, 1.45];
const FOOT_REAR = -0.8, FOOT_FRONT = 1.25; // footprint capsule axis (box centre +0.225 m, +-1.025 m)
const ROUTE_R = 0.71; // covers the 0.5 m half-width corners of the 3.05 m body (sqrt(0.5^2 + 0.5^2))
// Pivot disc: must contain the footprint capsule in every heading (FOOT_FRONT + ROUTE_R = 1.96 m; the body
// corner itself is at sqrt(1.75^2 + 0.5^2) = 1.82 m), so a forklift that holds its disc never meets another
// forklift's footprint when it turns there.
const PIVOT_R = FOOT_FRONT + ROUTE_R;
const RESERVE_GAP = 0.10;
const LOCK_LOOKAHEAD = 6.0; // > braking distance at 1.65 m/s and 0.65 m/s^2 (2.1 m) + fork overhang 1.75 m
const STOP_SHORT = 0.25; // stop this far (along the path) before the first pose that would enter a locked aisle
const PIVOT_MIN = 0.18; // movement/index.js: vehicles pivot from rest above 0.18 rad heading error

// Forklift heading convention: fl.heading = -kernel heading; world forward = (cos(-h), sin(-h)).
const worldHeading = (fl) => -fl.heading;

function segDist(ax, az, bx, bz, cx, cz, dx, dz) {
  // Distance between segments AB and CD in the plane.
  const ux = bx - ax, uz = bz - az, vx = dx - cx, vz = dz - cz, wx = ax - cx, wz = az - cz;
  const a = ux * ux + uz * uz, b = ux * vx + uz * vz, c = vx * vx + vz * vz, d = ux * wx + uz * wz, e = vx * wx + vz * wz;
  const D = a * c - b * b;
  let sN, sD = D, tN, tD = D;
  if (a < 1e-12 && c < 1e-12) return Math.hypot(wx, wz);
  if (a < 1e-12) { sN = 0; sD = 1; tN = e; tD = c; }
  else if (c < 1e-12) { tN = 0; tD = 1; sN = Math.min(Math.max(-d, 0), a); sD = a; } // point CD: clamp onto AB
  else if (D < 1e-12) { sN = 0; sD = 1; tN = e; tD = c; }
  else {
    sN = b * e - c * d; tN = a * e - b * d;
    if (sN < 0) { sN = 0; tN = e; tD = c; } else if (sN > sD) { sN = sD; tN = e + b; tD = c; }
  }
  if (tN < 0) { tN = 0; sN = Math.min(Math.max(-d, 0), a); sD = a; }
  else if (tN > tD) { tN = tD; sN = Math.min(Math.max(b - d, 0), a); sD = a; }
  const sc = Math.abs(sN) < 1e-12 ? 0 : sN / sD, tc = Math.abs(tN) < 1e-12 ? 0 : tN / tD;
  return Math.hypot(wx + sc * ux - tc * vx, wz + sc * uz - tc * vz);
}

function footprint(x, z, h) {
  const c = Math.cos(h), s = Math.sin(h);
  return { ax: x + FOOT_REAR * c, az: z + FOOT_REAR * s, bx: x + FOOT_FRONT * c, bz: z + FOOT_FRONT * s, r: ROUTE_R };
}

// Reservation shape of a forklift at (x, z, heading h) driving `path` from index `idx` (empty path: footprint).
// finalPivot: the service turns the body at the end of the path (lift faces the rack).
function routeShape(x, z, h, path, idx, finalPivot = false) {
  const shape = [footprint(x, z, h)];
  let px = x, pz = z, ph = h;
  for (let i = idx; i < path.length; i++) {
    const q = path[i];
    const len = Math.hypot(q.x - px, q.z - pz);
    if (len < 0.10) continue;
    const legH = Math.atan2(q.z - pz, q.x - px);
    if (Math.abs(Math.atan2(Math.sin(legH - ph), Math.cos(legH - ph))) > PIVOT_MIN) {
      shape.push({ ax: px, az: pz, bx: px, bz: pz, r: PIVOT_R });
    }
    shape.push({ ax: px, az: pz, bx: q.x, bz: q.z, r: ROUTE_R });
    px = q.x; pz = q.z; ph = legH;
  }
  if (px !== x || pz !== z) shape.push(footprint(px, pz, ph));
  if (finalPivot) shape.push({ ax: px, az: pz, bx: px, bz: pz, r: PIVOT_R });
  return shape;
}

function shapesConflict(a, b) {
  for (const p of a) for (const q of b) {
    if (segDist(p.ax, p.az, p.bx, p.bz, q.ax, q.az, q.bx, q.bz) < p.r + q.r + RESERVE_GAP) return true;
  }
  return false;
}

// Aisles under the body sample points of a pose.
function aislesAt(grid, x, z, h, out = new Set()) {
  const c = Math.cos(h), s = Math.sin(h);
  for (const k of BODY_SAMPLES) {
    const id = grid.aisleIdAt(x + k * c, z + k * s);
    if (id) out.add(id);
  }
  return out;
}

// Aisles the body enters along the path within `reach` metres, with the path distance at which each is
// first entered. Pivots in place at corners are sampled every 15 degrees.
function aislesAhead(grid, x, z, h, path, idx, reach = LOCK_LOOKAHEAD) {
  const found = new Map();
  // aislesAt inlined (no Set per sample pose): the same lookups in the same order, and the same keys enter
  // `found` in the same order (an aisle seen twice in one pose was skipped by the Set, here by found.has).
  const note = (px, pz, ph, s) => {
    const c = Math.cos(ph), sn = Math.sin(ph);
    for (let i = 0; i < BODY_SAMPLES.length; i++) {
      const k = BODY_SAMPLES[i];
      const id = grid.aisleIdAt(px + k * c, pz + k * sn);
      if (id && !found.has(id)) found.set(id, s);
    }
  };
  let px = x, pz = z, ph = h, s = 0;
  for (let i = idx; i < path.length && s <= reach; i++) {
    const q = path[i];
    const len = Math.hypot(q.x - px, q.z - pz);
    if (len < 0.10) continue;
    const legH = Math.atan2(q.z - pz, q.x - px);
    const dh = Math.atan2(Math.sin(legH - ph), Math.cos(legH - ph));
    if (Math.abs(dh) > PIVOT_MIN) {
      const n = Math.ceil(Math.abs(dh) / (Math.PI / 12));
      for (let k = 1; k <= n; k++) note(px, pz, ph + (dh * k) / n, s);
    }
    for (let d = 0.25; d <= len + 1e-9 && s + d <= reach; d += 0.25) {
      note(px + ((q.x - px) * d) / len, pz + ((q.z - pz) * d) / len, legH, s + d);
    }
    s += len; px = q.x; pz = q.z; ph = legH;
  }
  return found;
}

// Point on the path at distance `dist` from (x, z), or null when the path is shorter.
function pointAlong(x, z, path, idx, dist) {
  let px = x, pz = z, left = dist;
  for (let i = idx; i < path.length; i++) {
    const q = path[i];
    const len = Math.hypot(q.x - px, q.z - pz);
    if (len >= left) return { x: px + ((q.x - px) * left) / Math.max(len, 1e-9), z: pz + ((q.z - pz) * left) / Math.max(len, 1e-9), idx: i };
    left -= len; px = q.x; pz = q.z;
  }
  return null;
}

module.exports = {
  BODY_SAMPLES, ROUTE_R, PIVOT_R, LOCK_LOOKAHEAD, STOP_SHORT,
  worldHeading, routeShape, shapesConflict, aislesAt, aislesAhead, pointAlong, footprint, segDist,
};
