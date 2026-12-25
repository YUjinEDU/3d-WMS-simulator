"use strict";
// Measured free width of every picking aisle, for the autonomous move rule (docs/sim/autonomous-movement-ko.md).
// An aisle is cut into segments wherever a rack begins or ends. A segment is as wide as the gap between the two rack
// faces, less the strip people wait in. Two trolleys may meet only where every segment has two known faces and room for
// both; anything unknown counts as one lane.
const { racksForGrid, TROLLEY_HALF_W } = require("./rackClearance");

const EDGE = 1.15; // m: TrafficGrid CORRIDOR_HALF_W, where an aisle begins
// Two trolleys (4 half widths), 0.15 m to each rack, 0.30 m between them and 0.28 m for a person reaching out. C.
const TWO_LANES = 4 * TROLLEY_HALF_W + 0.88;
const REACH = 4; // m from the aisle line within which a rack face bounds the aisle

// The widest strip between two faces that no fixture [z0, z1] cuts.
function freeStrip(north, south, fixtures) {
  let best = [north, north], from = north;
  for (const f of [...fixtures].sort((a, b) => a.z0 - b.z0).concat({ z0: south, z1: south })) {
    const to = Math.min(f.z0, south);
    if (to - from > best[1] - best[0]) best = [from, to];
    from = Math.max(from, f.z1);
  }
  return best;
}

// work: { front: { x0, x1, z }, line: { x0, x1, z0, z1 } }, the row of work spots that closes an aisle with one rack, and
// a floor rectangle people wait in. Both come from the packing layout (WarehouseSim.packingFront).
function measureAisles(grid, work = null) {
  const racks = racksForGrid(grid), out = new Map();
  for (const side of ["L", "R"]) {
    const [west, east] = side === "L" ? [grid.lcX, grid.ccX] : [grid.ccX, grid.rcX];
    grid.aisleZs.forEach((cz, i) => {
      if (side === "R" && cz > grid.rightMaxZ) return;
      const x0 = west + EDGE, x1 = east - EDGE;
      const near = racks.filter((r) => r.x1 > x0 && r.x0 < x1 && Math.abs(r.z - cz) < REACH);
      const bounds = [x0, x1, ...near.flatMap((r) => [r.x0, r.x1]), ...(work ? [work.front.x0, work.front.x1, work.line.x0, work.line.x1] : [])];
      const cuts = [...new Set(bounds)].filter((x) => x >= x0 && x <= x1).sort((a, b) => a - b);
      const segments = [];
      for (let k = 1; k < cuts.length; k++) {
        const a = cuts[k - 1], b = cuts[k], mid = (a + b) / 2, over = (r) => r.x0 < mid && r.x1 > mid;
        let north = -Infinity, south = Infinity, why = "rack";
        for (const r of near.filter(over)) {
          if (r.z1 <= cz + 0.25) north = Math.max(north, r.z1);
          if (r.z0 >= cz - 0.25) south = Math.min(south, r.z0);
        }
        // Beyond the rack ends the aisle opens into the corridor: not a width of the aisle itself.
        if (near.length && (near.every((r) => r.x0 > mid) || near.every((r) => r.x1 < mid))) continue;
        if (work && north > -Infinity && south === Infinity && over(work.front) && work.front.z > cz && work.front.z < cz + REACH) {
          south = work.front.z;
          why = "work";
        }
        if (!Number.isFinite(north) || !Number.isFinite(south)) why = "unknown";
        else if (work && over(work.line)) [north, south] = freeStrip(north, south, [work.line]);
        segments.push({ x0: a, x1: b, z0: north, z1: south, width: south - north, why });
      }
      const has = (w) => segments.some((s) => s.why === w);
      const width = segments.length ? Math.min(...segments.map((s) => s.width)) : Infinity;
      const z0 = Math.max(...segments.map((s) => s.z0)), z1 = Math.min(...segments.map((s) => s.z1));
      const why = !segments.length || has("unknown") ? "unknown" : z1 - z0 >= TWO_LANES ? "two" : has("work") ? "work" : "narrow";
      const id = `${side}:${i}`;
      out.set(id, { id, cz, west, east, width, why, segments, z0, z1, mid: (z0 + z1) / 2, lanes: why === "two" ? [z0 + (z1 - z0) / 4, z1 - (z1 - z0) / 4] : null });
    });
  }
  return out;
}

module.exports = { measureAisles, EDGE, TWO_LANES };
