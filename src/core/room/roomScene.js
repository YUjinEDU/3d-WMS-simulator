// The visitor's own room as a 3D scene (docs/design/room-in-3d.md): what the engine built from the form's numbers (sim/blockLayout.js,
// floorPlan.js buildBlockFloor), drawn from the sim's own layout, so the picture is the room that ran. Static parts only: floor, walls (the two
// near the first view low, so one sees in), shelving, the staffed packing tables, the I/O mark, the aisle numbers. Stock and people are
// roomStock.js and roomPeople.js.
//
// The same room as the form's drawing (src/ask/room.js drawingOf): the drawing is a plan with packing at the bottom and the aisles numbered
// 1, 2, 3 ... from its left, which is the engine's z growing to the right. Seen from the packing side in a right-handed 3D world, z growing
// runs to the left, the mirror of the drawing; so everything of the room stands in one group mirrored in z (root.scale.z = -1) and the
// numbers are the drawing's: aisle i of the engine is number i + 1, written above the back wall as the drawing writes them outside it.
// Sprites are not mirrored (they face the camera), so the numbers read the right way round. toWorld() gives a point of the engine in the scene.
import { BoxGeometry, CanvasTexture, Color, Group, InstancedMesh, Mesh, MeshLambertMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, Sprite, SpriteMaterial, Vector3 } from "three";
import { SHELF_Y } from "../sim/blockLayout";
import { BLOCK } from "../sim/floorPlan";
import { createHumanPicker } from "../footwear/human";

export const box = new BoxGeometry(1, 1, 1);
export const lambert = (color) => new MeshLambertMaterial({ color });
const o = new Object3D(), c = new Color();

/** One InstancedMesh of unit boxes: items { x, y, z, sx, sy, sz, color? } in the engine's metres. */
export function instanced(material, items, { cast = true, receive = true } = {}) {
  const m = new InstancedMesh(box, material, Math.max(1, items.length));
  items.forEach((it, i) => {
    o.position.set(it.x, it.y, it.z); o.scale.set(it.sx, it.sy, it.sz); o.rotation.set(0, 0, 0); o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
    if (it.color !== undefined) m.setColorAt(i, c.set(it.color));
  });
  m.count = items.length;
  m.castShadow = cast; m.receiveShadow = receive;
  return m;
}

/** A sign that always faces the camera: text on a dark plate. */
export function sign(text, { size = 0.5, bg = "#24292f", fg = "#ffffff" } = {}) {
  const cv = document.createElement("canvas"), wide = text.length > 2;
  cv.width = wide ? 256 : 128; cv.height = 128;
  const g = cv.getContext("2d");
  g.fillStyle = bg; g.beginPath(); g.roundRect?.(4, 4, cv.width - 8, 120, 18); if (!g.roundRect) g.rect(4, 4, cv.width - 8, 120); g.fill();
  g.fillStyle = fg; g.font = "bold 84px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, cv.width / 2, 70);
  const tex = new CanvasTexture(cv);
  const s = new Sprite(new SpriteMaterial({ map: tex, depthTest: true }));
  s.scale.set(size * cv.width / 128, size, 1);
  return s;
}

/**
 * The walls as the form draws them: across, the shelving's width (the form's aisles); along, the floor's own back and front.
 * The engine's hall is wider (it holds all eight tables and every waiting place, staffed or not); the walls drawn here hold only
 * what this crew uses, the staffed tables and the first `pickers` waiting places, which in a narrow room may stand beside the
 * shelves. extra: metres wider than the drawing (0 in most rooms).
 */
export function wallsOf(f, pickers = 1) {
  const z0 = Math.min(...f.racks.map((r) => r.z0)), z1 = Math.max(...f.racks.map((r) => r.z1));
  const used = [...f.tables.slice(0, f.staffed).flatMap((t) => [t.z0 - 0.3, t.z1 + 0.3]), ...f.staging.slice(0, Math.max(1, pickers | 0)).flatMap((s) => [s.z - 0.6, s.z + 0.6])];
  const north = Math.min(z0, ...used), south = Math.max(z1, ...used);
  return { west: f.walls.west, east: f.walls.east, north, south, extra: +((south - north) - (z1 - z0)).toFixed(2) };
}

/** A point of the engine (x, height, z) in the scene. */
export const toWorld = (x, y, z, out = new Vector3()) => out.set(x, y, -z);

/**
 * The room's static parts. layout: roomLayout(...).layout (the sim's own: floor, locs). levels: the form's shelves. Returns
 * { root, top, centre, span, numbers, walls } with root the mirrored group everything of the room goes into. pickers: the crew's
 * pickers, whose waiting places the walls must hold.
 */
export function buildRoom(layout, levels, pickers = 1) {
  const f = layout.floor, W = wallsOf(f, pickers), root = new Group();
  root.scale.z = -1;
  const w = W.east - W.west, d = W.south - W.north, cx = (W.west + W.east) / 2, cz = (W.north + W.south) / 2;
  const ground = new Mesh(new PlaneGeometry(w + 0.6, d + 0.6), new MeshStandardMaterial({ color: 0xcfccc4, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(cx, 0, cz); ground.receiveShadow = true;
  root.add(ground);
  // Walls: the back (west) and the left of the drawing (north) full height, the front (east, packing) and the right (south) low.
  const H = 3, low = 0.4, t = 0.18;
  root.add(instanced(lambert(0xf1f1ee), [
    { x: cx, y: H / 2, z: W.north - t / 2, sx: w + 2 * t, sy: H, sz: t }, { x: W.west - t / 2, y: H / 2, z: cz, sx: t, sy: H, sz: d },
    { x: cx, y: low / 2, z: W.south + t / 2, sx: w + 2 * t, sy: low, sz: t }, { x: W.east + t / 2, y: low / 2, z: cz, sx: t, sy: low, sz: d },
  ], { cast: false }));
  // Shelving: uprights at every bay end on both edges of a rack, a board under every shelf, a low kick plate and a thin back.
  // The back stays below the top shelf's boxes and casts no shadow: a full-height back drew grey bands across the aisles from above.
  const uprights = [], boards = [], backs = [], top = SHELF_Y[levels - 1] + 0.42;
  for (const r of f.racks) {
    for (let k = 0; k <= Math.round((r.x1 - r.x0) / BLOCK.bayLen); k++) for (const z of [r.z0 + 0.03, r.z1 - 0.03]) uprights.push({ x: r.x0 + k * BLOCK.bayLen, y: top / 2, z, sx: 0.045, sy: top, sz: 0.045 });
    for (let s = 0; s < levels; s++) boards.push({ x: (r.x0 + r.x1) / 2, y: SHELF_Y[s] - 0.015, z: r.z, sx: r.x1 - r.x0, sy: 0.03, sz: r.z1 - r.z0 - 0.02 });
    boards.push({ x: (r.x0 + r.x1) / 2, y: 0.05, z: r.z, sx: r.x1 - r.x0, sy: 0.1, sz: r.z1 - r.z0 - 0.02 });
    backs.push({ x: (r.x0 + r.x1) / 2, y: (top - 0.1) / 2, z: r.z, sx: r.x1 - r.x0, sy: top - 0.1, sz: 0.015 });
  }
  root.add(instanced(lambert(0x4f6d8f), uprights), instanced(lambert(0xd9dcdf), boards), instanced(lambert(0xe4e6e8), backs, { cast: false }));
  // The packing tables the crew uses (the floor keeps eight places, one per pack station; only the staffed ones are drawn).
  const staffed = f.tables.slice(0, f.staffed), tops = [], legs = [];
  for (const tb of staffed) {
    tops.push({ x: tb.x, y: 0.88, z: tb.z, sx: tb.x1 - tb.x0, sy: 0.04, sz: tb.z1 - tb.z0 });
    for (const [x, z] of [[tb.x0 + 0.05, tb.z0 + 0.05], [tb.x1 - 0.05, tb.z0 + 0.05], [tb.x0 + 0.05, tb.z1 - 0.05], [tb.x1 - 0.05, tb.z1 - 0.05]]) legs.push({ x, y: 0.43, z, sx: 0.04, sy: 0.86, sz: 0.04 });
  }
  root.add(instanced(lambert(0x9a7653), tops), instanced(lambert(0x4a4f57), legs));
  // Yellow lines along the aisle edges, as a floor is marked.
  root.add(instanced(lambert(0xe2b52c), f.aisles.flatMap((a) => [a.z0, a.z1].map((z) => ({ x: (a.x0 + a.x1) / 2, y: 0.003, z, sx: a.x1 - a.x0, sy: 0.004, sz: 0.05 }))), { cast: false }));
  // The drawing's numbers, over each aisle by the back wall.
  const numbers = f.aisles.map((a, i) => { const s = sign(String(i + 1), { size: Math.min(0.55, Math.max(0.3, (a.z1 - a.z0) * 0.35)) }); s.position.set(W.west + 0.35, top + 0.45, a.z); root.add(s); return s; });
  return { root, top, centre: { x: cx, z: cz }, span: Math.max(w, d), size: { w, d }, numbers, walls: W };
}

/** The packers at the staffed tables, one figure each behind its table (its west edge), facing the table. */
export function buildPackers(layout, root) {
  const f = layout.floor;
  return f.tables.slice(0, f.staffed).map((tb, k) => {
    const h = createHumanPicker(k + 5);
    h.group.position.set(tb.x0 - 0.32, 0, tb.z + (tb.z1 - tb.z0) * 0.28);
    h.group.rotation.y = 0; // the figure faces +x: the table and the wall behind it
    const carton = new Mesh(box, lambert(0xb88b58));
    carton.scale.set(0.36, 0.2, 0.28); carton.position.set(tb.x, 1.0, tb.z - 0.25); carton.castShadow = true;
    root.add(h.group, carton);
    return { human: h, carton, table: tb, index: k };
  });
}
