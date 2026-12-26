"use strict";

// Physical rack footprints, body/trolley clearance checks, and sim-owned trolley kinematics.
// Pure JS (no three.js); shared by routeStep, WarehouseSim tests, and render sync.

const RACK_DEPTH = 60 * 0.0254; // 1.524 m (CAD selective pallet shelving depth)
const HALF_RACK_DEPTH = RACK_DEPTH / 2; // 0.762 m
const BODY_RADIUS = 0.28; // m
const TROLLEY_OFFSET = 1.02; // m nominal push distance from picker centre to trolley centre
const TROLLEY_HALF_L = 0.60; // m (1.20 m trolley length)
const TROLLEY_HALF_W = 0.33; // m (0.66 m trolley width)
const CLEARANCE_MARGIN = 0.015; // m safety buffer against rack faces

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
// What nobody walks through: the racks, the packing tables with their shelf and pallet, the walls with their columns.
// The racks alone (racksForGrid) are what the aisles and corridors are measured by.
const TABLE = { x0: -1.78, x1: 2.35, z0: -0.66, z1: 0.7 }; // m from its middle (assets/packing.js makePackBench)
const WALL = 0.53; // m, a column in front of it included (building.js)
// A table that says its own extent (the block floor's, floorPlan.js buildBlockFloor) is that; else the CAD bench.
const tableRect = (t) => (t.x0 !== undefined ? { x0: t.x0, x1: t.x1, z0: t.z0, z1: t.z1 } : { x0: t.x + TABLE.x0, x1: t.x + TABLE.x1, z0: t.z + TABLE.z0, z1: t.z + TABLE.z1 });
// What a picker walks round in the packing area: each table, or with a take-away line the row of benches, the way of the
// packers behind it and the line as one.
function tableBlocks(grid) {
  const all = grid.packTables.map(tableRect), belt = grid.fixtures && grid.fixtures[0];
  return belt && all.length ? [{ x0: all[0].x0, x1: belt.x1, z0: all[0].z0, z1: belt.z1 }] : all;
}
function solidsForGrid(grid) {
  const racks = racksForGrid(grid), tables = grid.packTables;
  if (grid._solids && grid._solidsTables === tables) return grid._solids;
  const out = [...racks];
  if (racks.length && tables) for (const t of tables) out.push(tableRect(t));
  if (racks.length && grid.fixtures) { // the take-away line, from the benches on, and the build area (lineLayout.js)
    out.push(...grid.fixtures);
    if (tables && tables.length) out.push({ ...grid.fixtures[0], z0: tableRect(tables[0]).z1 });
  }
  const b = racks.length ? grid.bounds : null;
  if (b) out.push({ x0: b.west - 5, x1: b.west + WALL, z0: b.north, z1: b.south }, { x0: b.west, x1: b.east, z0: b.north - 5, z1: b.north + WALL }, { x0: b.west, x1: b.east, z0: b.south - WALL, z1: b.south + 5 });
  grid._solids = out;
  grid._solidsTables = tables;
  return out;
}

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

function obbAABBOverlap(cx, cz, h, hl, hw, box) {
  const res = obbAABBPenetration(cx, cz, h, hl, hw, box);
  return res ? res.pen : 0;
}

function bodyRackOverlap(x, z, racks, r = BODY_RADIUS) {
  let maxPen = 0;
  let hit = null;
  const far = r + 1e-9; // out of reach along one axis, a rounding error aside
  for (let i = 0; i < racks.length; i++) {
    const box = racks[i];
    if (x < box.x0 - far || x > box.x1 + far || z < box.z0 - far || z > box.z1 + far) continue;
    const pen = circleAABBOverlap(x, z, r, box);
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
  // obbAABBPenetration with its axes written out: the same numbers, and most racks end at the first comparison.
  const ch = Math.cos(th), sh = Math.sin(th);
  const ex = hl * Math.abs(ch) + hw * Math.abs(sh), ez = hl * Math.abs(sh) + hw * Math.abs(ch);
  const el = hl * Math.abs(ch * ch + sh * sh) + hw * Math.abs(-sh * ch + ch * sh);
  const ew = hl * Math.abs(ch * -sh + sh * ch) + hw * Math.abs(-sh * -sh + ch * ch);
  for (let i = 0; i < racks.length; i++) {
    const box = racks[i];
    const bhx = (box.x1 - box.x0) / 2, dx = tx - (box.x0 + box.x1) / 2, px = bhx + ex - Math.abs(dx);
    if (px <= 0) continue;
    const bhz = (box.z1 - box.z0) / 2, dz = tz - (box.z0 + box.z1) / 2, pz = bhz + ez - Math.abs(dz);
    if (pz <= 0) continue;
    const pl = bhx * Math.abs(ch) + bhz * Math.abs(sh) + el - Math.abs(dx * ch + dz * sh);
    if (pl <= 0) continue;
    const pw = bhx * Math.abs(sh) + bhz * Math.abs(ch) + ew - Math.abs(dx * -sh + dz * ch);
    if (pw <= 0) continue;
    const pen = Math.min(px, pz, pl, pw);
    if (pen > maxPen) {
      maxPen = pen;
      hit = racks[i];
    }
  }
  return { pen: maxPen, box: hit };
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
  solidsForGrid,
  tableRect,
  tableBlocks,
  aisleClearBand,
  circleAABBOverlap,
  obbAABBOverlap,
  bodyRackOverlap,
  trolleyRackOverlap,
};
