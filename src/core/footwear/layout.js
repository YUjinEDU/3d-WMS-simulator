// Geometry of the footwear warehouse in metres, calibrated to the dataset's CAD drawing
// (Full layout.dwg -> data/cad_layout.json, see scripts/extract_cad.py; inches converted to metres).
//
// CAD facts used here:
//  - 16 double-faced racks, 60" (1.524 m) deep with a centre storage divider, 118" (3.0 m) centre pitch,
//    so the clear picking aisle is 58" (1.47 m). The data's paired rows (y and y+32) are the two faces
//    of one rack; each face location is 30" (0.762 m) deep.
//  - Bays 147.6" (3.75 m) apart = 50 data units in x.
//  - Beam heights 9", 54", 99", 174", upright top 240".
//  - Small boxes 15" x 15" x 6", 3 across x 6 high x 2 deep per pick location (36; the 18 CSV cells
//    are the 3 x 6 facings). Large boxes stand 18.5" wide x 31" deep x 16.375" high, 7 across x 4 high
//    x 1 deep per face on levels 3-4 (28).
const IN = 0.0254;
export const BAY_PITCH = 147.6 * IN;
export const X_PER_UNIT = BAY_PITCH / 50;
export const RACK_DEPTH = 60 * IN;
export const FACE_DEPTH = 30 * IN;
export const AISLE_CLEAR = 58 * IN;
export const LEVEL_BASES = [9, 54, 99, 174, 240].map((h) => h * IN); // beam tops, then upright top
export const LEVEL_HEIGHTS = LEVEL_BASES.slice(1).map((h, i) => h - LEVEL_BASES[i]);
export const FLOOR_CLEARANCE = LEVEL_BASES[0];
export const RACK_TOP = LEVEL_BASES[4];
export const DECK_T = 0.03; // wire deck thickness

export const SMALL_BOX = { w: 15 * IN, d: 15 * IN, h: 6 * IN };          // 0.381 x 0.381 x 0.152 (paper)
export const LARGE_BOX = { w: 18.5 * IN, d: 31 * IN, h: 16.375 * IN };   // 0.787 x 0.470 x 0.416, stood on end
export const SMALL_PER_LARGE = 6; // "each large box can contain up to six small boxes"
export const SMALL_GRID = { across: 3, high: 6, deep: 2 };
export const CASE_GRID = { across: 7, high: 4, deep: 1 };
export const PICK_CAPACITY = SMALL_GRID.across * SMALL_GRID.high * SMALL_GRID.deep; // 36 small boxes
export const CASE_CAPACITY = CASE_GRID.across * CASE_GRID.high * CASE_GRID.deep;    // 28 cases
export const FACE_CELL_MAX = SMALL_GRID.deep; // pairs per CSV cell on a pick face (one lane, 2 deep)
// 28 case positions shared by the 18 cells of a reserve location: cells 0-9 get two, 10-17 one
export const caseSlotsForCell = (index) => (index < CASE_CAPACITY - 18 ? 2 : 1);

// Data -> plan metres. x is linear (bay pitch). y goes through the CAD rack centres: the k-th pair
// of data rows maps onto the k-th CAD rack, support points in between are interpolated.
// Scene: x east, z = -plan y (north is -z), origin at the centre of the rack block.
export function createTransform(locations, supportPoints, cad) {
  const rows = [...new Set(locations.map((l) => l.y))].sort((a, b) => a - b);
  const pairs = [];
  for (let i = 0; i < rows.length; i++) {
    if (i + 1 < rows.length && rows[i + 1] - rows[i] <= 40) { pairs.push([rows[i], rows[i + 1]]); i++; }
    else pairs.push([rows[i], rows[i]]);
  }
  const dataC = pairs.map(([a, b]) => (a + b) / 2);
  let planC = cad && cad.rackCentresY;
  if (!planC || planC.length !== dataC.length) {
    // no drawing: same pitch as the CAD (3.0 m per 90 units), centred
    const mid = (dataC[0] + dataC[dataC.length - 1]) / 2;
    planC = dataC.map((c) => (c - mid) * (118 * IN / 90));
  }
  const pairOf = new Map();
  pairs.forEach(([a, b], k) => { pairOf.set(a, k); pairOf.set(b, k); });
  const interp = (y) => {
    const n = dataC.length;
    if (n === 1) return planC[0];
    let k = 0;
    while (k < n - 2 && y > dataC[k + 1]) k++;
    return planC[k] + (y - dataC[k]) * (planC[k + 1] - planC[k]) / (dataC[k + 1] - dataC[k]);
  };
  const xs = locations.map((l) => l.x - l.w / 2 - 0.5);
  const x0 = Math.min(...xs);
  const planX0 = cad ? cad.rackX[0] : -22.5;
  return {
    x: (x) => planX0 + (x - x0) * X_PER_UNIT,
    z: (y) => -interp(y),
    len: (u) => u * X_PER_UNIT,
    bayIndex: (x) => Math.floor((x - x0) / 50),
    rackZ: (y) => -planC[pairOf.get(y)],
    paired: (y) => pairs[pairOf.get(y)][0] !== pairs[pairOf.get(y)][1],
  };
}

// Physical aisles are the LC-xx support-point lines. Each face looks onto the nearest one.
export function enrichLocations(locations, supportPoints, T) {
  const aisleYs = supportPoints.filter((p) => p.label.startsWith("LC")).map((p) => p.y);
  return locations.map((l) => {
    const aisleY = aisleYs.reduce((best, y) => (Math.abs(y - l.y) < Math.abs(best - l.y) ? y : best), aisleYs[0]);
    const rackZ = T.rackZ(l.y);
    // +1 / -1: direction (scene z) from the rack centre towards the aisle the location is picked from
    const facing = Math.sign(T.z(aisleY) - rackZ) || 1;
    const single = !T.paired(l.y);
    return {
      ...l,
      sx: T.x(l.x),
      bayIndex: T.bayIndex(l.x),
      rackZ,
      sz: rackZ + facing * (single ? 0 : FACE_DEPTH / 2), // centre of this face's half of the rack
      depth: single ? RACK_DEPTH : FACE_DEPTH,
      sw: l.w >= 40 ? BAY_PITCH - 0.1 : (BAY_PITCH - 0.1) / 3,
      base: LEVEL_BASES[l.level - 1] + DECK_T,
      // usable height under the next beam; level 4 has none (cases may reach the upright top)
      height: LEVEL_HEIGHTS[l.level - 1] - (l.level < 4 ? DECK_T + 0.1 : 0),
      facing,
      aisleY,
    };
  });
}

// Physical slots of a location, front (aisle side) first. Small: cell = k % 18 (3 x 6 facings),
// depth = k / 18. Large: 7 x 4 cases, one deep.
export function boxSlots(loc) {
  const front = loc.rackZ + loc.facing * (loc.depth === RACK_DEPTH ? RACK_DEPTH / 2 : FACE_DEPTH);
  const small = loc.level <= 2;
  const size = small ? SMALL_BOX : LARGE_BOX;
  const n = small ? PICK_CAPACITY : CASE_CAPACITY;
  return Array.from({ length: n }, (_, k) => {
    const cell = k % 18;
    const col = small ? cell % SMALL_GRID.across : k % CASE_GRID.across;
    const layer = small ? Math.floor(cell / SMALL_GRID.across) : Math.floor(k / CASE_GRID.across);
    const depth = small ? Math.floor(k / 18) : 0;
    const across = small ? SMALL_GRID.across : CASE_GRID.across;
    const gap = small ? 0.005 : 0.02;
    return {
      cells: [cell], size, ordinal: Math.floor(k / 18),
      x: loc.sx + (col - (across - 1) / 2) * (size.w + gap),
      y: loc.base + (layer + 0.5) * size.h,
      z: front - loc.facing * ((depth + 0.5) * size.d + 0.01),
    };
  });
}

// Racks: one frame per physical bay - the 3 slots of levels 1-2 plus the wide slot of levels 3-4, both faces.
export function computeBays(locs) {
  const bays = {};
  locs.forEach((l) => {
    // both faces of a double-faced rack share one frame
    const key = `${l.rackZ.toFixed(2)}|${l.bayIndex}`;
    const b = bays[key] || (bays[key] = { key, x0: Infinity, x1: -Infinity, z: l.rackZ, minLevel: 4, facing: l.facing });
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

// Where the trucks drive and stand outside the aisles: used by the simulation, and kept clear by the scene.
// B: bounds of the building; zone: the packing zone.
export function truckLanes(B, zone, io) {
  const offices = B.south - 7.2, z0 = Math.max(zone.z0, io.z + 2.4), charging = z0 + (offices - 2.8 - z0) * 0.56 + 1.6;
  return {
    east: B.east - 11.2, // x of the lane along the docks
    half: 1.1,           // m, clear on both sides of a lane
    charging,            // z where the charging area begins
    slots: [charging + 2, charging + 5.2], // z of the charging places
    cross: (zone.z1 + offices) / 2 - 2.1,  // z of the lane between the two trunks, south of the packing area
  };
}
