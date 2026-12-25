// Selective pallet-style shelving: powder-coated blue uprights with steel baseplates & cross-ties,
// safety-orange step beams at the real level heights, galvanised wire decks, location labels, yellow protectors.
import { DoubleSide, Group, MeshLambertMaterial, MeshStandardMaterial } from "three";
import { instancedBoxes, aabb } from "./util3d";
import { DECK_T, LEVEL_BASES, RACK_DEPTH, RACK_TOP } from "./layout";
import { wireDeckTexture } from "./textures";

export function buildRacks(bays, rows, locs) {
  const group = new Group();
  const colliders = [];
  const posts = [], ties = [], baseplates = [], beams = [], decks = [], labels = [], protectors = [], dividers = [];
  const d = RACK_DEPTH;

  bays.forEach((b) => {
    const firstLevel = b.minLevel - 1; // bays 25/26 bridge the centre aisle: levels 3-4 only
    // full-height uprights; overhead bridging bays stand on legs at the aisle edges
    const postH = RACK_TOP + 0.1;
    [b.x0 - 0.04, b.x1 + 0.04].forEach((x) => {
      [-d / 2, d / 2].forEach((dz) => {
        posts.push({ x, y: postH / 2, z: b.z + dz, sx: 0.08, sy: postH, sz: 0.07 });
        baseplates.push({ x, y: 0.009, z: b.z + dz, sx: 0.15, sy: 0.018, sz: 0.14 });
      });
      // Horizontal frame tie-bars connecting front & back uprights at each shelf height
      for (let lv = firstLevel; lv <= 4; lv++) {
        ties.push({ x, y: LEVEL_BASES[lv] - 0.05, z: b.z, sx: 0.032, sy: 0.036, sz: d - 0.08 });
      }
    });
    for (let lv = firstLevel; lv <= 4; lv++) {
      const y = LEVEL_BASES[lv] - 0.05;
      [-d / 2, d / 2].forEach((dz) => beams.push({ x: (b.x0 + b.x1) / 2, y, z: b.z + dz, sx: b.x1 - b.x0, sy: 0.1, sz: 0.05 }));
      if (lv < 4) dividers.push({ x: (b.x0 + b.x1) / 2, y: (LEVEL_BASES[lv] + LEVEL_BASES[lv + 1]) / 2, z: b.z, sx: b.x1 - b.x0, sy: LEVEL_BASES[lv + 1] - LEVEL_BASES[lv] - 0.12, sz: 0.012 });
      if (lv < 4) decks.push({ x: (b.x0 + b.x1) / 2, y: LEVEL_BASES[lv] + DECK_T / 2 - 0.005, z: b.z, sx: b.x1 - b.x0, sy: DECK_T, sz: d });
    }
    if (firstLevel === 0) colliders.push(aabb(b.x0 - 0.1, b.x1 + 0.1, b.z - d / 2 - 0.1, b.z + d / 2 + 0.1));
  });

  // white location label on the pick-face beam under each location
  locs.forEach((l) => {
    labels.push({ x: l.sx, y: LEVEL_BASES[l.level - 1] - 0.05, z: l.rackZ + l.facing * (d / 2 + 0.03), sx: 0.16, sy: 0.06, sz: 0.01 });
  });

  // yellow end-of-row protectors on both ends of every ground-level rack run
  rows.forEach((r) => {
    [r.x0 - 0.2, r.x1 + 0.2].forEach((x) =>
      protectors.push({ x, y: 0.2, z: r.z, sx: 0.12, sy: 0.4, sz: d + 0.15 }));
  });

  group.add(instancedBoxes(new MeshStandardMaterial({ color: 0x1c4e9a, roughness: 0.42, metalness: 0.35 }), posts.concat(ties)));
  group.add(instancedBoxes(new MeshStandardMaterial({ color: 0x464f58, roughness: 0.46, metalness: 0.55 }), baseplates, { cast: false }));
  group.add(instancedBoxes(new MeshStandardMaterial({ color: 0xec6d16, roughness: 0.36, metalness: 0.30 }), beams));
  const deckTex = wireDeckTexture().clone();
  deckTex.needsUpdate = true;
  deckTex.repeat.set(14, 6);
  group.add(instancedBoxes(new MeshLambertMaterial({ color: 0xffffff, map: deckTex, alphaTest: 0.5, side: DoubleSide }), decks, { cast: true }));
  // wire-mesh storage divider along the rack centre line (CAD side view)
  group.add(instancedBoxes(new MeshLambertMaterial({ color: 0xc9cdd2, map: deckTex, alphaTest: 0.5, side: DoubleSide }), dividers, { cast: false }));
  group.add(instancedBoxes(new MeshLambertMaterial({ color: 0xf7f7f2 }), labels, { cast: false }));
  group.add(instancedBoxes(new MeshStandardMaterial({ color: 0xf4c400, roughness: 0.44, metalness: 0.25 }), protectors));
  return { group, colliders };
}
