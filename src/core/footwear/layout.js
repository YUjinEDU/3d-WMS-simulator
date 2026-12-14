// Geometry of the footwear warehouse in metres.
//
// Dataset coordinates are abstract units. The metre factor below is DERIVED, not a dataset field:
// a shelving unit (bay) is 3 picking slots spaced 16 units apart and the paper (Data in Brief 61,
// 2025, sec. 3.1) gives the unit length as 3.66 m -> 3.66 / 48 m per unit (one slot = 1.22 m).
export const M_PER_UNIT = 3.66 / 48;

// Paper sec. 3.1: unit base 3.66 m x 1.52 m; levels 1-2 are 1.03 m high (picking, 3 compartments),
// levels 3-4 are 1.79 m high (replenishment, large boxes, forklift access).
export const RACK_DEPTH = 1.52;
export const LEVEL_HEIGHTS = [1.03, 1.03, 1.79, 1.79];
export const FLOOR_CLEARANCE = 0.12; // first beam above the floor
export const LEVEL_BASES = LEVEL_HEIGHTS.reduce(
  (acc, h, i) => acc.concat(acc[i] + h),
  [FLOOR_CLEARANCE]
); // [0.12, 1.15, 2.18, 3.97, 5.76]
export const RACK_TOP = LEVEL_BASES[4];
export const DECK_T = 0.03; // wire deck thickness

// Paper sec. 3.1 box formats.
export const SMALL_BOX = { w: 0.381, d: 0.381, h: 0.152 }; // picking compartments (levels 1-2)
export const LARGE_BOX = { w: 0.787, d: 0.47, h: 0.416 }; // replenishment zones (levels 3-4)
export const SMALL_PER_LARGE = 6; // "each large box can contain up to six small boxes"

export function createTransform(locations, supportPoints) {
  const xs = locations.map((l) => l.x).concat(supportPoints.map((p) => p.x));
  const ys = locations.map((l) => l.y).concat(supportPoints.map((p) => p.y));
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  // dataset y grows "up" in the official layout drawing; the default camera looks towards -Z,
  // so y -> -Z keeps the same orientation (verified against Layout_Z1.0.svg).
  return {
    x: (x) => (x - cx) * M_PER_UNIT,
    z: (y) => -(y - cy) * M_PER_UNIT,
    len: (u) => u * M_PER_UNIT,
  };
}

// Physical aisles are the LC-xx support-point lines. Each rack row faces the nearest one.
export function enrichLocations(locations, supportPoints, T) {
  const aisleYs = supportPoints.filter((p) => p.label.startsWith("LC")).map((p) => p.y);
  return locations.map((l) => {
    const aisleY = aisleYs.reduce((best, y) => (Math.abs(y - l.y) < Math.abs(best - l.y) ? y : best), aisleYs[0]);
    // +1 / -1: direction (scene z) from the rack centre towards the aisle the location is picked from
    const facing = Math.sign(T.z(aisleY) - T.z(l.y)) || 1;
    return {
      ...l,
      sx: T.x(l.x),
      sz: T.z(l.y),
      sw: T.len(l.w),
      base: LEVEL_BASES[l.level - 1] + DECK_T,
      height: LEVEL_HEIGHTS[l.level - 1] - DECK_T - 0.08, // usable height under the next beam
      facing,
      aisleY,
    };
  });
}

// Synthetic capacity: 3 x 3 x 6 small boxes or 4 x 3 x 4 reserve cases.
// Each SKU gets three pick positions and two or three reserve positions.
export function boxSlots(loc) {
  const front = loc.sz + loc.facing * (RACK_DEPTH / 2);
  const small = loc.level <= 2;
  const size = small ? SMALL_BOX : LARGE_BOX;
  return Array.from({ length: small ? 54 : 48 }, (_, k) => {
    const cell = k % 18;
    const col = small ? cell % 3 : k % 4;
    const layer = small ? Math.floor(cell / 3) : Math.floor(k / 12);
    const depth = small ? Math.floor(k / 18) : Math.floor(k / 4) % 3;
    return {
      cells: [cell], size, ordinal: Math.floor(k / 18),
      x: loc.sx + (col - (small ? 1 : 1.5)) * (small ? size.w : size.w + 0.05),
      y: loc.base + (layer + 0.5) * size.h,
      z: front - loc.facing * ((depth + 0.5) * size.d + 0.02),
    };
  });
}

// Racks: one frame per (zone, bay) - the 3 slots of levels 1-2 plus the wide slot of levels 3-4.
export function computeBays(locs) {
  const bays = {};
  locs.forEach((l) => {
    const key = `${l.zone}-${l.bay}`;
    const b = bays[key] || (bays[key] = { key, x0: Infinity, x1: -Infinity, z: l.sz, minLevel: 4, facing: l.facing });
    b.x0 = Math.min(b.x0, l.sx - l.sw / 2);
    b.x1 = Math.max(b.x1, l.sx + l.sw / 2);
    b.minLevel = Math.min(b.minLevel, l.level);
  });
  return Object.values(bays);
}

// Continuous rack rows (same z, contiguous bays) - used for end protectors and floor lines.
export function computeRows(bays) {
  const byZ = {};
  bays.filter((b) => b.minLevel === 1).forEach((b) => {
    const k = b.z.toFixed(2);
    (byZ[k] = byZ[k] || []).push(b);
  });
  const rows = [];
  Object.values(byZ).forEach((list) => {
    list.sort((a, b) => a.x0 - b.x0);
    let cur = null;
    list.forEach((b) => {
      if (cur && b.x0 - cur.x1 < 0.6) cur.x1 = Math.max(cur.x1, b.x1);
      else rows.push((cur = { x0: b.x0, x1: b.x1, z: b.z, facing: b.facing }));
    });
  });
  return rows;
}

export function sceneBounds(bays) {
  return {
    minX: Math.min(...bays.map((b) => b.x0)),
    maxX: Math.max(...bays.map((b) => b.x1)),
    minZ: Math.min(...bays.map((b) => b.z)) - RACK_DEPTH / 2,
    maxZ: Math.max(...bays.map((b) => b.z)) + RACK_DEPTH / 2,
  };
}
