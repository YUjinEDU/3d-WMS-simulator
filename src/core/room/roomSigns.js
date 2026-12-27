// The aisle numbers of the visitor's room (docs/design/room-in-3d.md): the hall's yellow aisle signs (building.js, black on #f2c200),
// one at each end of every aisle, the drawing's number (aisle i of the engine is number i + 1). A board hangs from an arm over the aisle's
// middle, above everybody's head and the shelf tops; the arm stands on a pole on the end upright of the rack beside the aisle, so nothing
// stands where a person walks. Text must not be mirrored: the boards stand in the scene's own coordinates (toWorld), outside the room's
// mirrored group; pole and arm are the room's. All numbers are one atlas: one draw for the faces, one for the boards, one for the poles.
import { Group } from "three";
import { Kit, QuadKit, C, bodyMat, labelAtlas, atlasMaterial } from "../footwear/assets/kit";
import { propsOf, POLE } from "./roomProps";

export const SIGN = { bh: 0.28, above: 0.35, lowest: 2.4 }; // m: a board's height; its middle at least this far over the shelf tops and this high

/** root: the room's mirrored group (engine coordinates); f: the block floor; top: the shelving's top. Returns { group, numbers }. */
export function buildSigns(root, f, top, toWorld) {
  const atlas = labelAtlas(f.aisles.map((a, i) => ({ text: String(i + 1), bg: "#f2c200", fg: "#111111" })), { cellW: 192, cellH: 96, cols: 4, font: 'bold 76px "Pretendard Variable", Arial' });
  const faces = new QuadKit(), boards = new Kit(), poles = new Kit(), group = new Group(), at = toWorld(0, 0, 0);
  const hs = Math.max(SIGN.lowest, top + SIGN.above), bh = SIGN.bh, armY = hs + bh / 2 + 0.1;
  const pole = propsOf(f).filter((p) => p.kind === "pole");
  f.aisles.forEach((a, i) => {
    const bw = Math.min(0.66, (a.z1 - a.z0) * 0.55);
    for (const { x, z: postZ } of pole.slice(2 * i, 2 * i + 2)) {
      poles.box(POLE, armY - top + 0.02, POLE, x, (top + armY) / 2, postZ, C.blue);
      poles.box(0.03, 0.03, a.z - postZ + 0.02, x, armY, (postZ + a.z) / 2, C.blue);
      for (const dz of [-bw / 3, bw / 3]) poles.box(0.012, armY - hs - bh / 2, 0.012, x, (armY + hs + bh / 2) / 2, a.z + dz, C.galvDark);
      toWorld(x, hs, a.z, at);
      boards.box(0.03, bh, bw, at.x, at.y, at.z, 0x1d1f21);
      faces.quad(bw - 0.02, bh - 0.02, at.x + 0.017, at.y, at.z, atlas.rect(i), { ry: Math.PI / 2 });
      faces.quad(bw - 0.02, bh - 0.02, at.x - 0.017, at.y, at.z, atlas.rect(i), { ry: -Math.PI / 2 });
    }
  });
  root.add(poles.mesh(bodyMat()));
  group.add(boards.mesh(bodyMat(), { cast: false }), faces.mesh(atlasMaterial(atlas.texture), { cast: false, receive: false }));
  return { group, numbers: f.aisles.map((a, i) => i + 1), height: hs + bh / 2 };
}
