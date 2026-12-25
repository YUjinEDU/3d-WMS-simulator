"use strict";

// Physical rack footprints, body/trolley clearance checks, and sim-owned trolley kinematics.
// Pure JS (no three.js); shared by routeStep, WarehouseSim tests, and render sync.

const RACK_DEPTH = 60 * 0.0254; // 1.524 m (CAD selective pallet shelving depth)
const HALF_RACK_DEPTH = RACK_DEPTH / 2; // 0.762 m
const BODY_RADIUS = 0.28; // m
const TROLLEY_OFFSET = 1.02; // m nominal push distance from picker centre to trolley centre
const TROLLEY_ARM_REACH = 0.46; // m picker centre to trolley handle bar (pivot hinge)
const TROLLEY_HANDLE_LEN = TROLLEY_OFFSET - TROLLEY_ARM_REACH; // 0.56 m handle bar to trolley centre
const TROLLEY_MAX_ARTIC = 0.52; // rad (~30 deg) max articulation between picker heading and trolley heading
const TROLLEY_HALF_L = 0.60; // m (1.20 m trolley length)
const TROLLEY_HALF_W = 0.33; // m (0.66 m trolley width)
const CLEARANCE_MARGIN = 0.015; // m safety buffer against rack faces
const RACK_CLEARANCE_ENABLED = true;

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Build exact ground-level (level === 1) rack run AABBs from layout locations.
function buildRackFootprints(locs) {
  const bayMap = new Map();
  for (const l of locs) {
    if (l.level !== 1) continue;
    const key = `${l.rackZ.toFixed(2)}|${l.bayIndex}`;
    if (!bayMap.has(key)) bayMap.set(key, { x0: Infinity, x1: -Infinity, z: l.rackZ });
    const b = bayMap.get(key);
    b.x0 = Math.min(b.x0, l.sx - l.sw / 2);
    b.x1 = Math.max(b.x1, l.sx + l.sw / 2);
  }
  const byZ = new Map();
  for (const b of bayMap.values()) {
    const zk = b.z.toFixed(3);
    if (!byZ.has(zk)) byZ.set(zk, []);
    byZ.get(zk).push(b);
  }
  const rects = [];
  for (const list of byZ.values()) {
    list.sort((a, b) => a.x0 - b.x0);
    let cur = {
      x0: list[0].x0,
      x1: list[0].x1,
      z0: list[0].z - HALF_RACK_DEPTH,
      z1: list[0].z + HALF_RACK_DEPTH,
      z: list[0].z,
    };
    for (let i = 1; i < list.length; i++) {
      if (list[i].x0 - cur.x1 < 0.5) {
        cur.x1 = Math.max(cur.x1, list[i].x1);
      } else {
        rects.push(cur);
        cur = {
          x0: list[i].x0,
          x1: list[i].x1,
          z0: list[i].z - HALF_RACK_DEPTH,
          z1: list[i].z + HALF_RACK_DEPTH,
          z: list[i].z,
        };
      }
    }
    rects.push(cur);
  }
  rects.sort((a, b) => a.z - b.z || a.x0 - b.x0);
  return rects;
}

// Derive ground-level rack footprints from TrafficGrid geometry (cached per grid).
// Mirrors the CAD layout (1.524 m rack depth, asymmetric LC/RC vs CC clearances).
function racksForGrid(grid) {
  if (!grid) return [];
  if (Array.isArray(grid.racks)) return grid.racks;
  if (grid._derivedRacks) return grid._derivedRacks;

  const zs = grid.leftAisleZs || grid.aisleZs || [];
  if (zs.length < 2) {
    grid._derivedRacks = [];
    return grid._derivedRacks;
  }

  // Only derive full warehouse racks when corridor spans match real rack blocks (> 5 m wide).
  const leftSpan = grid.ccX - grid.lcX;
  const rightSpan = grid.rcX - grid.ccX;
  if (leftSpan < 5 || rightSpan < 5) {
    grid._derivedRacks = [];
    return grid._derivedRacks;
  }

  // CAD rack X bounds relative to LC/CC/RC support lines (with 5 mm conservative envelope).
  const leftX0 = grid.lcX + 0.888;
  const leftX1 = grid.ccX - 2.012;
  const rightX0 = grid.ccX + 1.712;
  const rightX1 = grid.rcX - 0.888;
  const rightMaxZ = grid.rightMaxZ ?? Infinity;

  const rects = [];
  for (let i = 0; i < zs.length - 1; i++) {
    const zA = zs[i];
    const zB = zs[i + 1];
    const gap = zB - zA;
    let rz = null;
    let allowRight = true;
    if (gap >= 2.5 && gap <= 3.35) {
      // Standard narrow aisle pitch (~2.997 m). North block (z < 0) is shifted +0.067 m vs support line.
      rz = (zA + zB) / 2 + (zB < 0 ? 0.067 : 0);
    } else if (gap > 3.35 && gap < 4.5) {
      // Wide middle cross-aisle transitions.
      if (zA < 0 && zB > 0) {
        rz = zA + 0.803 + HALF_RACK_DEPTH;
      } else {
        rz = zB - 0.737 - HALF_RACK_DEPTH;
        allowRight = false;
      }
    }
    if (rz === null) continue;
    const z0 = rz - HALF_RACK_DEPTH - 0.004;
    const z1 = rz + HALF_RACK_DEPTH + 0.004;
    if (leftX1 > leftX0 + 0.5) {
      rects.push({ x0: leftX0, x1: leftX1, z0, z1, z: rz, side: "L" });
    }
    if (allowRight && rightX1 > rightX0 + 0.5 && z1 <= rightMaxZ + 0.85) {
      rects.push({ x0: rightX0, x1: rightX1, z0, z1, z: rz, side: "R" });
    }
  }
  grid._derivedRacks = rects;
  return rects;
}

// True clear Z-band [minZ, maxZ] and midpoint for an aisle at (x, cz).
function aisleClearBand(x, cz, racks) {
  let northFace = -Infinity;
  let southFace = Infinity;
  for (let i = 0; i < racks.length; i++) {
    const r = racks[i];
    if (x < r.x0 - 0.6 || x > r.x1 + 0.6) continue;
    if (r.z1 <= cz + 0.25 && r.z1 > northFace) northFace = r.z1;
    if (r.z0 >= cz - 0.25 && r.z0 < southFace) southFace = r.z0;
  }
  if (northFace > -Infinity && southFace < Infinity && southFace > northFace) {
    return { northFace, southFace, midZ: (northFace + southFace) / 2, width: southFace - northFace };
  }
  return { northFace, southFace, midZ: cz, width: Infinity };
}

// Rack-safe X bounds for a corridor centreline cx (keeps body + N/S trolley clear of rack ends).
function corridorSafeXBounds(grid, cx, racks) {
  const halfW = grid.corridorUsableHalfW || 0.87;
  let minX = cx - halfW;
  let maxX = cx + halfW;
  if (!RACK_CLEARANCE_ENABLED || !racks.length) return { minX, maxX };
  const pad = TROLLEY_HALF_W + 0.05; // 0.38 m: clears both 0.28 m body and 0.33 m trolley half-width
  for (let i = 0; i < racks.length; i++) {
    const r = racks[i];
    if (r.x1 <= cx && r.x1 > cx - 2.5) minX = Math.max(minX, r.x1 + pad);
    if (r.x0 >= cx && r.x0 < cx + 2.5) maxX = Math.min(maxX, r.x0 - pad);
  }
  if (minX > maxX) {
    const mid = (minX + maxX) / 2;
    return { minX: mid, maxX: mid };
  }
  return { minX, maxX };
}

// Circle (cx, cz, r) vs AABB overlap depth (> 0 means overlap).
function circleAABBOverlap(cx, cz, r, box) {
  const nx = Math.max(box.x0, Math.min(cx, box.x1));
  const nz = Math.max(box.z0, Math.min(cz, box.z1));
  const d = Math.hypot(cx - nx, cz - nz);
  return Math.max(0, r - d);
}

// Oriented box (cx, cz, h, hl, hw) vs AABB overlap depth via SAT (> 0 means overlap).
// Also returns pushout vector (px, pz) to separate the OBB from the AABB.
function obbAABBPenetration(cx, cz, h, hl, hw, box) {
  const bx = (box.x0 + box.x1) / 2;
  const bz = (box.z0 + box.z1) / 2;
  const bhx = (box.x1 - box.x0) / 2;
  const bhz = (box.z1 - box.z0) / 2;
  const dx = cx - bx;
  const dz = cz - bz;
  const ch = Math.cos(h);
  const sh = Math.sin(h);

  const axes = [
    [1, 0],
    [0, 1],
    [ch, sh],
    [-sh, ch],
  ];
  let minPen = Infinity;
  let bestAx = 0;
  let bestAz = 0;
  for (let i = 0; i < 4; i++) {
    const ax = axes[i][0];
    const az = axes[i][1];
    const proj = dx * ax + dz * az;
    const dist = Math.abs(proj);
    const rBox = bhx * Math.abs(ax) + bhz * Math.abs(az);
    const rObb = hl * Math.abs(ch * ax + sh * az) + hw * Math.abs(-sh * ax + ch * az);
    const pen = rBox + rObb - dist;
    if (pen <= 0) return null;
    if (pen < minPen) {
      minPen = pen;
      const sign = proj >= 0 ? 1 : -1;
      bestAx = ax * sign;
      bestAz = az * sign;
    }
  }
  return { pen: minPen, px: bestAx * minPen, pz: bestAz * minPen };
}

// True when the OBB overlaps at least one rack: the same per-axis tests as obbAABBPenetration (a rack is hit when
// no axis has pen <= 0), so `!obbHitsAnyRack(...)` equals `trolleyRackOverlap(...).pen === 0`. Hot path of
// computeTrolleyPose: the trig and the box-independent OBB radii are computed once per pose, not once per rack,
// nothing is allocated, and it stops at the first hit. Axes 0 and 1 drop the `* 0` terms, which change no
// value (x + ±0 === x, and only the sign of a zero, which Math.abs removes); axes 2 and 3 keep the expressions.
function obbHitsAnyRack(cx, cz, h, hl, hw, racks) {
  const ch = Math.cos(h);
  const sh = Math.sin(h);
  const a2x = ch, a2z = sh, a3x = -sh, a3z = ch;
  const rObb0 = hl * Math.abs(ch) + hw * Math.abs(-sh);
  const rObb1 = hl * Math.abs(sh) + hw * Math.abs(ch);
  const rObb2 = hl * Math.abs(ch * a2x + sh * a2z) + hw * Math.abs(-sh * a2x + ch * a2z);
  const rObb3 = hl * Math.abs(ch * a3x + sh * a3z) + hw * Math.abs(-sh * a3x + ch * a3z);
  const abs2x = Math.abs(a2x), abs2z = Math.abs(a2z), abs3x = Math.abs(a3x), abs3z = Math.abs(a3z);
  for (let i = 0; i < racks.length; i++) {
    const box = racks[i];
    const bhx = (box.x1 - box.x0) / 2;
    const dx = cx - (box.x0 + box.x1) / 2;
    if (bhx + rObb0 - Math.abs(dx) <= 0) continue;
    const bhz = (box.z1 - box.z0) / 2;
    const dz = cz - (box.z0 + box.z1) / 2;
    if (bhz + rObb1 - Math.abs(dz) <= 0) continue;
    if (bhx * abs2x + bhz * abs2z + rObb2 - Math.abs(dx * a2x + dz * a2z) <= 0) continue;
    if (bhx * abs3x + bhz * abs3z + rObb3 - Math.abs(dx * a3x + dz * a3z) <= 0) continue;
    return true;
  }
  return false;
}

function obbAABBOverlap(cx, cz, h, hl, hw, box) {
  const res = obbAABBPenetration(cx, cz, h, hl, hw, box);
  return res ? res.pen : 0;
}

function bodyRackOverlap(x, z, racks, r = BODY_RADIUS) {
  let maxPen = 0;
  let hit = null;
  for (let i = 0; i < racks.length; i++) {
    const pen = circleAABBOverlap(x, z, r, racks[i]);
    if (pen > maxPen) {
      maxPen = pen;
      hit = racks[i];
    }
  }
  return { pen: maxPen, box: hit };
}

function trolleyRackOverlap(tx, tz, th, racks, hl = TROLLEY_HALF_L, hw = TROLLEY_HALF_W) {
  let maxPen = 0;
  let hit = null;
  for (let i = 0; i < racks.length; i++) {
    const pen = obbAABBOverlap(tx, tz, th, hl, hw, racks[i]);
    if (pen > maxPen) {
      maxPen = pen;
      hit = racks[i];
    }
  }
  return { pen: maxPen, box: hit };
}

// Push a picker body disc out of any overlapping rack AABB along the minimum separation vector.
function resolveBodyRackClearance(x, z, racks, margin = CLEARANCE_MARGIN) {
  if (!RACK_CLEARANCE_ENABLED || !racks.length) return { x, z, adjusted: false };
  const r = BODY_RADIUS + margin;
  let nx = x;
  let nz = z;
  let adjusted = false;
  for (let iter = 0; iter < 3; iter++) {
    let any = false;
    for (let i = 0; i < racks.length; i++) {
      const box = racks[i];
      const cx = Math.max(box.x0, Math.min(nx, box.x1));
      const cz = Math.max(box.z0, Math.min(nz, box.z1));
      const dx = nx - cx;
      const dz = nz - cz;
      // Math.hypot(dx, dz) >= max(|dx|, |dz|), so a box this far away on one axis cannot pass `d < r`.
      if (dx >= r || dx <= -r || dz >= r || dz <= -r) continue;
      const d = Math.hypot(dx, dz);
      if (d < r) {
        any = true;
        adjusted = true;
        if (d > 1e-6) {
          const push = r - d;
          nx += (dx / d) * push;
          nz += (dz / d) * push;
        } else {
          // Centre is strictly inside the box: push to nearest face.
          const dLeft = nx - box.x0;
          const dRight = box.x1 - nx;
          const dNorth = nz - box.z0;
          const dSouth = box.z1 - nz;
          const m = Math.min(dLeft, dRight, dNorth, dSouth);
          if (m === dNorth) nz = box.z0 - r;
          else if (m === dSouth) nz = box.z1 + r;
          else if (m === dLeft) nx = box.x0 - r;
          else nx = box.x1 + r;
        }
      }
    }
    if (!any) break;
  }
  return {
    x: Math.round(nx * 1e10) / 1e10,
    z: Math.round(nz * 1e10) / 1e10,
    adjusted,
  };
}

// Push a trolley OBB out of any overlapping rack AABB via SAT.
function pushTrolleyClear(tx, tz, th, racks, margin = CLEARANCE_MARGIN) {
  let x = tx;
  let z = tz;
  const hl = TROLLEY_HALF_L + margin;
  const hw = TROLLEY_HALF_W + margin;
  for (let iter = 0; iter < 4; iter++) {
    let worst = null;
    for (let i = 0; i < racks.length; i++) {
      const p = obbAABBPenetration(x, z, th, hl, hw, racks[i]);
      if (p && (!worst || p.pen > worst.pen)) worst = p;
    }
    if (!worst) break;
    x += worst.px;
    z += worst.pz;
  }
  return { x, z };
}

// Compute the physical simulation trolley pose (x, z, heading, parked) with guaranteed rack clearance.
// When pushing smoothly in the clear, the trolley sits TROLLEY_OFFSET ahead along heading.
// At tight corners or narrow-aisle pivots, the trolley articulates/swivels within clear space
// so neither body nor trolley ever penetrates rack geometry.
// Trolley pose from the picker's pose (stateless, recomputed every tick). The trolley centre is TROLLEY_OFFSET
// from the body centre along the bar bearing: the heading when pushing (opts.sign +1, trolley ahead), the
// heading + PI when pulling (opts.sign -1, trolley behind). The trolley heading is that bar bearing in both
// modes, so a push <-> pull toggle with the body turned through PI leaves the trolley pose unchanged.
// With the body in a picking aisle (opts.bodyInAisle) the bar lies on the aisle axis (aisles run along x) on
// the side the bearing points to, at the body's z: the trolley heading is the aisle axis, not the body heading.
// Clearance candidates keep the bar length: an aisle-centre-line candidate, part of the way back to the
// previous bar, or a little either side; then a SAT projection as the last resort.
function computeTrolleyPose(x, z, heading, prevTrolley, park, racks, opts = {}) {
  const margin = CLEARANCE_MARGIN;
  if (park) {
    let px = park.x;
    let pz = park.z;
    const ph = park.heading;
    if (RACK_CLEARANCE_ENABLED && racks.length) {
      const cl = pushTrolleyClear(px, pz, ph, racks, margin);
      px = cl.x;
      pz = cl.z;
    }
    return {
      x: Math.round(px * 1e10) / 1e10,
      z: Math.round(pz * 1e10) / 1e10,
      heading: Math.round(ph * 1e10) / 1e10,
      parked: true,
    };
  }

  const L = TROLLEY_OFFSET;
  const bearing = (opts.sign ?? 1) < 0 ? wrapAngle(heading + Math.PI) : heading;
  // Aisle side of the bar when the body is in an aisle: the side the trolley is already on (it changes only by
  // walking out of the aisle; a reversal toggles the mode instead), else the side the bearing points to. A
  // sideways step (heading across the aisle) therefore never flips the trolley through the picker.
  let side = Math.cos(bearing) >= 0 ? 1 : -1;
  if (opts.bodyInAisle && prevTrolley && !prevTrolley.parked && Math.abs(prevTrolley.x - x) > 0.5) side = Math.sign(prevTrolley.x - x);
  const YAW_LIMIT = 2.4 * 0.25;
  let tx, tz, th;
  if (opts.bodyInAisle) {
    tx = x + side * L;
    tz = z;
    th = side > 0 ? 0 : Math.PI;
  } else if (prevTrolley && !prevTrolley.parked) {
    // Separated pivot centres: the picker holds the handle bar at TROLLEY_ARM_REACH,
    // and the cart pivots around its own wheel axle as the handle translates and steers.
    const hx = x + TROLLEY_ARM_REACH * Math.cos(bearing);
    const hz = z + TROLLEY_ARM_REACH * Math.sin(bearing);
    const pc = Math.cos(prevTrolley.heading);
    const ps = Math.sin(prevTrolley.heading);
    const phx = prevTrolley.x - TROLLEY_HANDLE_LEN * pc;
    const phz = prevTrolley.z - TROLLEY_HANDLE_LEN * ps;
    const dhx = hx - phx;
    const dhz = hz - phz;
    const stepDist = Math.hypot(dhx, dhz);
    const vLat = -dhx * ps + dhz * pc;
    const alignRate = stepDist > 0.01 ? Math.min(0.42, 0.14 + stepDist * 0.65) : 0.28;
    const diff = wrapAngle(bearing - prevTrolley.heading);
    const casterSteer = Math.max(-0.22, Math.min(0.22, -vLat * 0.45));
    const delta = Math.max(-YAW_LIMIT, Math.min(YAW_LIMIT, diff * alignRate + casterSteer * 0.5));
    th = wrapAngle(prevTrolley.heading + delta);
    const artic = wrapAngle(th - bearing);
    if (Math.abs(artic) > TROLLEY_MAX_ARTIC) {
      th = wrapAngle(bearing + Math.sign(artic) * TROLLEY_MAX_ARTIC);
    }
    tx = hx + TROLLEY_HANDLE_LEN * Math.cos(th);
    tz = hz + TROLLEY_HANDLE_LEN * Math.sin(th);
  } else {
    tx = x + L * Math.cos(bearing);
    tz = z + L * Math.sin(bearing);
    th = bearing;
  }
  const out = (px, pz, ph) => ({
    x: Math.round(px * 1e10) / 1e10,
    z: Math.round(pz * 1e10) / 1e10,
    heading: Math.round(wrapAngle(ph) * 1e10) / 1e10,
    parked: false,
  });

  if (!RACK_CLEARANCE_ENABLED || !racks.length) return out(tx, tz, th);

  const hl = TROLLEY_HALF_L + margin;
  const hw = TROLLEY_HALF_W + margin;
  const clear = (c) => !obbHitsAnyRack(c.x, c.z, c.h, hl, hw, racks);
  const onBar = (a) => ({ x: x + L * Math.cos(a), z: z + L * Math.sin(a), h: wrapAngle(a), a });
  const nominal = { x: tx, z: tz, h: th, a: Math.atan2(tz - z, tx - x) };
  // Previous bar bearing; the bar turns at most YAW_LIMIT per tick about the picker while it articulates round
  // a rack end (the kernel turns a cart body no faster, movement/index.js), so it does not jump back and forth.
  const prevBar = prevTrolley && !prevTrolley.parked ? Math.atan2(prevTrolley.z - z, prevTrolley.x - x) : null;
  const near = (c) => prevBar === null || Math.abs(wrapAngle(c.a - prevBar)) <= YAW_LIMIT + 1e-9;
  if (near(nominal) && clear(nominal)) return out(nominal.x, nominal.z, nominal.h);

  // Articulate the bar round a rack end before falling back to SAT projection. Every candidate keeps the
  // body-to-trolley distance at TROLLEY_OFFSET, so the trolley never passes through its own picker.
  if (opts.inAisle && opts.aisleMidZ !== undefined) {
    // In a narrow aisle a 1.20 x 0.66 m cart fits at any angle when centred on aisleMidZ (diagonal 1.369 m <
    // 1.472 m clear width): trolley centre on the centre line, on the side the bar points to.
    const dz = opts.aisleMidZ - z;
    if (Math.abs(dz) < L) {
      const sx = opts.bodyInAisle ? side : (Math.cos(th) >= 0 ? 1 : -1);
      const ax = x + sx * Math.sqrt(L * L - dz * dz);
      const c = { x: ax, z: opts.aisleMidZ, h: opts.bodyInAisle ? th : Math.atan2(dz, ax - x), a: Math.atan2(dz, ax - x) };
      if (near(c) && clear(c)) return out(c.x, c.z, c.h);
    }
  }
  // Within the yaw bound of the previous bar: the clear bar closest to the wanted bearing.
  if (prevBar !== null) {
    const fan = [];
    // Sort key computed once per candidate (the comparator returns the same values, so the stable sort gives
    // the same order).
    for (let j = -12; j <= 12; j++) {
      const c = onBar(prevBar + j * 0.05);
      c.key = Math.abs(wrapAngle(c.a - nominal.a));
      fan.push(c);
    }
    fan.sort((p, q) => p.key - q.key);
    for (const c of fan) if (clear(c)) return out(c.x, c.z, c.h);
  }
  // Nothing clear within the bound: the clear bar closest to the wanted bearing anywhere round the picker.
  if (clear(nominal)) return out(nominal.x, nominal.z, nominal.h);
  for (let j = 1; j <= 63; j++) {
    for (const sgn of [1, -1]) {
      const c = onBar(nominal.a + sgn * j * 0.05);
      if (clear(c)) return out(c.x, c.z, c.h);
    }
  }

  // Fallback: project the trolley out of the rack AABB via SAT, keeping its heading.
  const pushed = pushTrolleyClear(tx, tz, th, racks, margin);
  return out(pushed.x, pushed.z, th);
}

module.exports = {
  RACK_DEPTH,
  HALF_RACK_DEPTH,
  BODY_RADIUS,
  TROLLEY_OFFSET,
  TROLLEY_HALF_L,
  TROLLEY_HALF_W,
  CLEARANCE_MARGIN,
  buildRackFootprints,
  racksForGrid,
  aisleClearBand,
  corridorSafeXBounds,
  circleAABBOverlap,
  obbAABBOverlap,
  bodyRackOverlap,
  trolleyRackOverlap,
  resolveBodyRackClearance,
  computeTrolleyPose,
};
