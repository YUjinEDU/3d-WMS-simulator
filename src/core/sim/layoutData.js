// Pure CommonJS CAD-calibrated layout builder mirroring src/core/footwear/layout.js + building.js.
// Guarantees headless Node runners (sim_headless.js, test_congestion.js) and the browser 3D view
// pass bit-identical coordinates, bounds, I/O, packing zone, and dock doorZs into WarehouseSim.

const IN = 0.0254;
const BAY_PITCH = 147.6 * IN;
const X_PER_UNIT = BAY_PITCH / 50;
const RACK_DEPTH = 60 * IN;
const FACE_DEPTH = 30 * IN;
const LEVEL_BASES = [9, 54, 99, 174, 240].map((h) => h * IN);
const LEVEL_HEIGHTS = LEVEL_BASES.slice(1).map((h, i) => h - LEVEL_BASES[i]);
const DECK_T = 0.03;
const { floorGeometry, buildFloor } = require("./floorPlan");

function buildHeadlessLayout(data, strategyName = "CLASS-BASED", cad = null) {
  const strategy = data.strategies[strategyName];
  if (!strategy) throw new Error(`Unknown strategy "${strategyName}"`);
  const locations = data.locations.map((l) => ({ ...l, cells: strategy[l.id].cells }));
  const supportPoints = data.supportPoints;

  const rows = [...new Set(locations.map((l) => l.y))].sort((a, b) => a - b);
  const pairs = [];
  for (let i = 0; i < rows.length; i++) {
    if (i + 1 < rows.length && rows[i + 1] - rows[i] <= 40) { pairs.push([rows[i], rows[i + 1]]); i++; }
    else pairs.push([rows[i], rows[i]]);
  }
  const dataC = pairs.map(([a, b]) => (a + b) / 2);
  let planC = cad && cad.rackCentresY;
  if (!planC || planC.length !== dataC.length) {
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
  const T = {
    x: (x) => planX0 + (x - x0) * X_PER_UNIT,
    z: (y) => -interp(y),
    len: (u) => u * X_PER_UNIT,
    bayIndex: (x) => Math.floor((x - x0) / 50),
    rackZ: (y) => -planC[pairOf.get(y)],
    paired: (y) => pairs[pairOf.get(y)][0] !== pairs[pairOf.get(y)][1],
  };

  const aisleYs = supportPoints.filter((p) => p.label.startsWith("LC")).map((p) => p.y);
  const locs = locations.map((l) => {
    const aisleY = aisleYs.reduce((best, y) => (Math.abs(y - l.y) < Math.abs(best - l.y) ? y : best), aisleYs[0]);
    const rackZ = T.rackZ(l.y);
    const facing = Math.sign(T.z(aisleY) - rackZ) || 1;
    const single = !T.paired(l.y);
    return {
      ...l,
      sx: T.x(l.x),
      bayIndex: T.bayIndex(l.x),
      rackZ,
      sz: rackZ + facing * (single ? 0 : FACE_DEPTH / 2),
      depth: single ? RACK_DEPTH : FACE_DEPTH,
      sw: l.w >= 40 ? BAY_PITCH - 0.1 : (BAY_PITCH - 0.1) / 3,
      base: LEVEL_BASES[l.level - 1] + DECK_T,
      height: LEVEL_HEIGHTS[l.level - 1] - (l.level < 4 ? DECK_T + 0.1 : 0),
      facing,
      aisleY,
    };
  });

  // io, bounds, zone, doorZs and the floor model: one builder for this and the browser (floorPlan.js).
  const { io, zone, bounds, doorZs } = floorGeometry({ locs, supportPoints, T, cad });
  const floor = buildFloor({ supportPoints, T, io, zone, bounds, doorZs, locs, profile: (cad && cad.floorProfile) || "cad" });

  return { T, locs, supportPoints, io, zone, bounds, doorZs, floor };
}

module.exports = { buildHeadlessLayout };
