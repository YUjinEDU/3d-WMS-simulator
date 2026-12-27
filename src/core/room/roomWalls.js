"use strict";
// The walls of the visitor's room in 3D (docs/design/room-in-3d.md, "Scene"): the form's drawing, widened only by what people use.

/**
 * Across, the shelving's width (the form's aisles); along, the floor's own back and front. The engine's hall is wider: it holds all
 * eight tables, staffed or not. These walls hold the shelving, the staffed tables and every waiting place, because idle pickers take
 * the waiting places as they come back, not one each (a garage of 2 aisles and 4 pickers used all eight). In a narrow room that row
 * along the front is longer than the shelving is wide. extra: metres wider than the drawing (0 in most rooms).
 * f: the block floor (roomLayout(...).layout.floor).
 */
function wallsOf(f) {
  const z0 = Math.min(...f.racks.map((r) => r.z0)), z1 = Math.max(...f.racks.map((r) => r.z1));
  const used = [...f.tables.slice(0, f.staffed).flatMap((t) => [t.z0 - 0.3, t.z1 + 0.3]), ...f.staging.flatMap((s) => [s.z - 0.6, s.z + 0.6])];
  const north = Math.min(z0, ...used), south = Math.max(z1, ...used);
  return { west: f.walls.west, east: f.walls.east, north, south, extra: +((south - north) - (z1 - z0)).toFixed(2) };
}

module.exports = { wallsOf };
