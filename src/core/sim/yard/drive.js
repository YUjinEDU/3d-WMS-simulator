// How a truck drives: a way made of straight stretches and smooth turns, forward and in reverse, and the pose of the
// whole vehicle at any moment. Pure geometry; the simulator takes the time from it, the scene the poses.
//
// The way is that of the last axle (the trailer's, or the rear one of a rigid truck). For a vehicle with one joint
// everything else follows from it: the body looks along the way, and the tractor stands at an angle to the trailer given
// by the curvature there (the last axle is a "flat output" of the vehicle). So no turn may start with a jump in
// curvature: every one winds up, holds and winds down.
const STEP = 0.1; // m between the points a turn is built from

// A turn by `angle` (rad, signed) from heading 0 at the origin: points, headings and curvatures, and the length of the
// tangents from its corner. radius: the tightest; ramp: m over which the steering is wound up.
function buildTurn(angle, radius, ramp) {
  if (Math.abs(angle) > 3) throw Error("a turn right round has no corner");
  const a = Math.abs(angle), side = Math.sign(angle) || 1;
  const k = Math.min(1 / radius, a / ramp), hold = Math.max(0, a / k - ramp); // two ramps turn by k * ramp together
  const length = 2 * ramp + hold, n = Math.max(2, Math.ceil(length / STEP)), ds = length / n;
  const curve = (s) => k * Math.min(1, s / ramp, (length - s) / ramp);
  const pts = [{ s: 0, x: 0, z: 0, h: 0, k: 0 }];
  let x = 0, z = 0, h = 0;
  for (let i = 1; i <= n; i++) {
    const mid = curve((i - 0.5) * ds), h0 = h;
    h += mid * ds;
    x += Math.cos((h0 + h) / 2) * ds;
    z += Math.sin((h0 + h) / 2) * ds;
    pts.push({ s: i * ds, x, z: z * side, h: h * side, k: curve(i * ds) * side });
  }
  // The corner lies where the two straight lines meet.
  const tangent = x - z / Math.tan(a);
  return { pts, length, tangent };
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// One stretch without a change of gear, through `corners` ({x, z, radius?}); the first and last are its ends.
// Headings are those of the vehicle: in reverse it looks against the way.
function buildLeg(corners, { reverse = false, radius, ramp }) {
  if (corners.length < 2) throw Error("a leg needs two ends");
  const pts = [];
  let s = 0, from = corners[0];
  const push = (p) => { pts.push(p); s = p.s; };
  const heading = (p, q) => Math.atan2(q.z - p.z, q.x - p.x);
  push({ s: 0, x: from.x, z: from.z, h: heading(corners[0], corners[1]), k: 0 });
  for (let i = 1; i < corners.length; i++) {
    const at = corners[i], h = heading(corners[i - 1], at), next = corners[i + 1];
    const angle = next ? wrap(heading(at, next) - h) : 0;
    const turn = Math.abs(angle) > 1e-4 ? buildTurn(angle, at.radius || radius, at.ramp || ramp) : null;
    const left = Math.hypot(at.x - from.x, at.z - from.z) - (turn ? turn.tangent : 0);
    if (left < -1e-6) throw Error(`no room for the turn at ${at.x.toFixed(1)}, ${at.z.toFixed(1)}: ${left.toFixed(2)} m`);
    const x0 = from.x + left * Math.cos(h), z0 = from.z + left * Math.sin(h);
    if (left > 1e-6) push({ s: s + left, x: x0, z: z0, h, k: 0 });
    if (!turn) { from = at; continue; }
    const s0 = s;
    for (const p of turn.pts.slice(1)) {
      push({ s: s0 + p.s, x: x0 + p.x * Math.cos(h) - p.z * Math.sin(h), z: z0 + p.x * Math.sin(h) + p.z * Math.cos(h), h: h + p.h, k: p.k });
    }
    from = pts[pts.length - 1];
  }
  return { pts, length: s, reverse };
}

// When it is where on a leg: from standstill to standstill, never faster than the leg allows, than its bends allow, or
// than it can brake for. Returns the seconds it takes and the distance after t of them.
const SIDEWAYS = 0.8; // m/s2 in a bend, a loaded truck in a yard
const GRID = 0.25; // m
function timing(leg, { speed, accel = 0.6, creep = 0 }, bendSpeed = Infinity) {
  const n = Math.max(2, Math.ceil(leg.length / GRID)), ds = leg.length / n, v = [];
  const allowed = typeof speed === "function" ? speed : () => speed;
  for (let i = 0; i <= n; i++) {
    const s = i * ds, k = Math.abs(pointAt(leg, s).k);
    v.push(Math.min(allowed(s), k > 1e-4 ? Math.min(bendSpeed, Math.sqrt(SIDEWAYS / k)) : Infinity, creep && leg.length - s < 2 ? creep : Infinity));
  }
  v[0] = v[n] = 0;
  for (let i = 1; i <= n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * accel * ds));
  for (let i = n - 1; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * accel * ds));
  const at = [0];
  for (let i = 1; i <= n; i++) at.push(at[i - 1] + 2 * ds / (v[i - 1] + v[i]));
  const total = at[n];
  return { total, at: (t) => {
    if (t <= 0) return 0;
    if (t >= total) return leg.length;
    let lo = 0, hi = n;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (at[mid] <= t) lo = mid; else hi = mid; }
    const f = t - at[lo], a = (v[hi] - v[lo]) / (at[hi] - at[lo]);
    return Math.min(hi * ds, lo * ds + v[lo] * f + a * f * f / 2);
  } };
}

// The point of a leg at s: by bisection, straight between two points.
function pointAt(leg, s) {
  const { pts } = leg;
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].s <= s) lo = mid; else hi = mid;
  }
  const a = pts[lo], b = pts[hi], f = b.s > a.s ? Math.max(0, Math.min(1, (s - a.s) / (b.s - a.s))) : 0;
  return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, h: a.h + wrap(b.h - a.h) * f, k: a.k + (b.k - a.k) * f };
}

// A way through several legs ({ corners, speed, reverse, creep, pause }). pause: s it stands after the leg (the driver
// gets out and looks, changes gear). Everything a caller needs is seconds and pose(t).
function buildDrive(legs, vehicle) {
  let from = 0, rolled = 0;
  const parts = legs.map((l) => {
    const leg = buildLeg(l.corners, { reverse: Boolean(l.reverse), radius: l.radius || vehicle.radius, ramp: l.ramp || vehicle.ramp });
    const time = timing(leg, l, vehicle.bend), part = { leg, time, from, rolled };
    from += time.total + (l.pause || 0);
    rolled += leg.reverse ? -leg.length : leg.length;
    return part;
  });
  // travel: m rolled so far, backwards counted down, for the wheels.
  const pose = (t) => {
    let part = parts[0];
    for (const p of parts) if (p.from <= t) part = p;
    const { leg, time } = part, s = time.at(t - part.from), p = pointAt(leg, s);
    return { ...poseOf(vehicle, { x: p.x, z: p.z, h: leg.reverse ? p.h + Math.PI : p.h, k: leg.reverse ? -p.k : p.k }),
      travel: part.rolled + (leg.reverse ? -s : s), reverse: leg.reverse, moving: s > 0 && s < leg.length };
  };
  return { seconds: from, length: parts.reduce((sum, p) => sum + p.leg.length, 0), pose, parts };
}

// The whole vehicle for its last axle at x, z, looking along h with curvature k there (positive: heading grows).
// hitch: m from the last axle to the joint (0 for a rigid truck). cab: the joint and the heading of the tractor.
function poseOf(vehicle, { x, z, h, k }) {
  const heading = wrap(h);
  if (!vehicle.hitch) return { x, z, heading, hitch: 0, steer: Math.atan(vehicle.wheelbase * k), cab: null };
  const hitch = Math.atan(vehicle.hitch * k);
  return { x, z, heading, hitch, steer: 0, cab: { x: x + vehicle.hitch * Math.cos(h), z: z + vehicle.hitch * Math.sin(h), heading: wrap(h + hitch) } };
}

module.exports = { buildTurn, buildLeg, buildDrive, poseOf, timing, pointAt };
