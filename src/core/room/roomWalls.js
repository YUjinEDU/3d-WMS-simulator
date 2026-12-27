"use strict";
const { FOLD_TABLE_MARGIN, FOLD_WAIT_MARGIN } = require("../sim/floorPlan");
// The walls of the visitor's room in 3D (docs/design/room-in-3d.md, "Scene"): the form's drawing, widened only by what the crew uses.

/**
 * Across, the shelving's width (the form's aisles); along, the floor's own back and front. The engine's hall is wider: it holds all
 * eight tables and all eight waiting places, whatever the crew. The engine gives the traffic only the staffed tables
 * (subsystems/packing.js), and a picker waits at its own place (its index) or, queued beyond the tables, at the place of its
 * position in the queue, which is below the crew's size too; the sim's pickers beyond the crew stand at the other places all day
 * and are not drawn. So these walls hold the shelving, the staffed tables and the first `pickers` waiting places. In a narrow room
 * that row along the front is longer than the shelving is wide. extra: metres wider than the drawing (0 in most rooms).
 * f: the block floor (roomLayout(...).layout.floor); pickers: the crew's pickers.
 */
function wallsOf(f, pickers) {
  const z0 = Math.min(...f.racks.map((r) => r.z0)), z1 = Math.max(...f.racks.map((r) => r.z1));
  const used = [...f.tables.slice(0, f.staffed).flatMap((t) => [t.z0 - FOLD_TABLE_MARGIN, t.z1 + FOLD_TABLE_MARGIN]), ...f.staging.slice(0, Math.max(1, pickers | 0)).flatMap((s) => [s.z - FOLD_WAIT_MARGIN, s.z + FOLD_WAIT_MARGIN])];
  // the margins are the fold's (floorPlan.js), so a crew the room holds (roomHolds) stands inside the drawing's walls
  const north = Math.min(z0, ...used), south = Math.max(z1, ...used);
  return { west: f.walls.west, east: f.walls.east, north, south, extra: +((south - north) - (z1 - z0)).toFixed(2) };
}

module.exports = { wallsOf };
