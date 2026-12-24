"use strict";

// Rack bays run along X. Bucket static walk bounds by Z once, then query only crossed rows.
function buildClearance(racks) {
  const bands = new Map();
  for (const box of racks) {
    for (let i = Math.floor(box.minZ); i <= Math.floor(box.maxZ); i++) {
      if (!bands.has(i)) bands.set(i, []);
      bands.get(i).push(box);
    }
  }
  // Parameter of first entry on the closed segment, minus a near-plane margin.
  return (x, z, dx, dz) => {
    let best = 1;
    const first = Math.floor(Math.min(z, z + dz));
    const last = Math.floor(Math.max(z, z + dz));
    for (let i = first; i <= last; i++) {
      const boxes = bands.get(i);
      if (!boxes) continue;
      for (const b of boxes) {
        if (!dx && (x < b.minX || x > b.maxX)) continue;
        if (!dz && (z < b.minZ || z > b.maxZ)) continue;
        const x0 = dx ? (b.minX - x) / dx : -Infinity;
        const x1 = dx ? (b.maxX - x) / dx : Infinity;
        const z0 = dz ? (b.minZ - z) / dz : -Infinity;
        const z1 = dz ? (b.maxZ - z) / dz : Infinity;
        const enter = Math.max(0, Math.min(x0, x1), Math.min(z0, z1));
        const exit = Math.min(1, Math.max(x0, x1), Math.max(z0, z1));
        if (enter <= exit) best = Math.min(best, Math.max(0, enter - 0.12 / Math.max(0.01, Math.hypot(dx, dz))));
      }
    }
    return best;
  };
}
module.exports = { buildClearance };
