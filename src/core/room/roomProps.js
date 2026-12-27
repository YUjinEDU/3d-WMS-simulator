"use strict";
// What of the hall's furniture the visitor's room in 3D stands on the floor, and where (docs/design/room-in-3d.md, "The scene"): only on
// something the engine has as solid, never where a person walks. A rack's end guards stand inside the rack's ends, a sign's pole on the end
// upright of the rack beside its aisle, a bench on a staffed table's own top. scripts/test_room_day.js holds every picker of the crew clear
// of all of them on every frame. Pure: no three.js, no DOM.

const GUARD = { len: 0.08, h: 0.3, in: 0.005 }; // m along the rack, high, in from the rack's end
const POLE = 0.04;                              // m square, on the rack's end upright (0.03 in from the end)

/** The furniture's footprints on the floor: [{ kind, x0, x1, z0, z1, x?, z? }]. f: the block floor (roomLayout(...).layout.floor). */
function propsOf(f) {
  const out = [];
  for (const r of f.racks) for (const x of [r.x0 + GUARD.in + GUARD.len / 2, r.x1 - GUARD.in - GUARD.len / 2]) {
    out.push({ kind: "guard", x, z: r.z, x0: x - GUARD.len / 2, x1: x + GUARD.len / 2, z0: r.z0 + 0.02, z1: r.z1 - 0.02 });
  }
  for (const a of f.aisles) for (const x of [a.x0 + 0.03, a.x1 - 0.03]) {
    const z = a.z0 - 0.03;
    out.push({ kind: "pole", x, z, x0: x - POLE / 2, x1: x + POLE / 2, z0: z - POLE / 2, z1: z + POLE / 2 });
  }
  for (const tb of f.tables.slice(0, f.staffed)) out.push({ kind: "bench", x: tb.x, z: tb.z, x0: tb.x0, x1: tb.x1, z0: tb.z0, z1: tb.z1 });
  return out;
}

module.exports = { propsOf, GUARD, POLE };
