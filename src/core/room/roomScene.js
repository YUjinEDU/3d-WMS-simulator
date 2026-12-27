// The visitor's own room as a 3D scene (docs/design/room-in-3d.md): what the engine built from the form's numbers (sim/blockLayout.js,
// floorPlan.js buildBlockFloor), drawn from the sim's own layout, so the picture is the room that ran. Static parts only: floor, walls (the two
// near the first view low, so one sees in), shelving, the staffed packing tables, the floor's lines, the aisle numbers. Stock and people are
// roomStock.js and roomPeople.js; the benches' goods roomBench.js.
//
// Drawn with the hall's own materials (src/core/footwear): its polished concrete with saw-cut joints and the baked contact shade, its wall
// panels and plinth, its rack colours (blue uprights, safety-orange beams carrying the location labels, galvanised wire decks, yellow end
// guards), its yellow keep-clear lines and hazard tape, its bench and its sign boards. Every part stands where the engine has something:
// shelving on the racks, benches on the staffed tables, a sign's pole on a rack's end; nothing stands where a person walks.
//
// The same room as the form's drawing (src/ask/room.js drawingOf): the drawing is a plan with packing at the bottom and the aisles numbered
// 1, 2, 3 ... from its left, which is the engine's z growing to the right. Seen from the packing side in a right-handed 3D world, z growing
// runs to the left, the mirror of the drawing; so everything of the room stands in one group mirrored in z (root.scale.z = -1) and the
// numbers are the drawing's: aisle i of the engine is number i + 1. Text must not be mirrored, so the sign boards stand outside that group
// (roomSigns.js). toWorld() gives a point of the engine in the scene.
import { BoxBufferGeometry, CanvasTexture, Color, DoubleSide, Group, InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, Sprite, SpriteMaterial, Vector3 } from "three";
import { SHELF_Y } from "../sim/blockLayout";
import { BLOCK } from "../sim/floorPlan";
import { createHumanPicker } from "../footwear/human";
import { concreteMaterial, bakeFloorShade } from "../footwear/building";
import { beamLabelTexture, hazardTexture, wallPanelTexture, wireDeckTexture } from "../footwear/textures";
import { Kit, bodyMat } from "../footwear/assets/kit";
import { wallsOf } from "./roomWalls";
import { buildSigns } from "./roomSigns";
import { propsOf, GUARD } from "./roomProps";

export const box = new BoxBufferGeometry(1, 1, 1);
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
  m.frustumCulled = false; // instances spread far beyond the unit box's bounding sphere
  return m;
}

/** A sign that always faces the camera: text on a dark plate (the name over a person's head). */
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

/** A point of the engine (x, height, z) in the scene. */
export const toWorld = (x, y, z, out = new Vector3()) => out.set(x, y, -z);

const repeat = (tex, rx, ry) => { const t = tex.clone(); t.needsUpdate = true; t.repeat.set(rx, ry); return t; };

// A box whose faces carry a texture at `unit` metres a repeat (Kit keeps the uv): the wall panels' ribs the same width on every wall.
function metricBox(sx, sy, sz, unit) {
  const g = new BoxBufferGeometry(sx, sy, sz), uv = g.attributes.uv;
  const faces = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]]; // px nx py ny pz nz, four corners each
  for (let i = 0; i < uv.count; i++) { const [du, dv] = faces[Math.floor(i / 4)]; uv.setXY(i, uv.getX(i) * du / unit, uv.getY(i) * dv / unit); }
  return g;
}

const H = 3, LOW = 0.4, T = 0.18, PLINTH = 1.0; // m: the back and left walls, the two near the first view, their thickness, the plinth

/** The walls of the drawing: panels above a grey plinth on the two high walls, the two low ones plinth only, a cap on each. */
function buildWalls(root, W) {
  const w = W.east - W.west, d = W.south - W.north, cx = (W.west + W.east) / 2, cz = (W.north + W.south) / 2;
  const panels = new Kit(), plinths = new Kit();
  // the back (west) and the left of the drawing (north) full height, the front (east, packing) and the right (south) low
  const high = [{ x: cx, z: W.north - T / 2, sx: w + 2 * T, sz: T }, { x: W.west - T / 2, z: cz, sx: T, sz: d }];
  const low = [{ x: cx, z: W.south + T / 2, sx: w + 2 * T, sz: T }, { x: W.east + T / 2, z: cz, sx: T, sz: d }];
  for (const p of high) {
    panels.add(metricBox(p.sx, H - PLINTH, p.sz, 4), 0xffffff, p.x, PLINTH + (H - PLINTH) / 2, p.z);
    plinths.box(p.sx + 0.02, PLINTH, p.sz + 0.02, p.x, PLINTH / 2, p.z, 0x8e9296);
    plinths.box(p.sx + 0.04, 0.06, p.sz + 0.04, p.x, H + 0.03, p.z, 0x5f6870);
  }
  for (const p of low) {
    plinths.box(p.sx, LOW, p.sz, p.x, LOW / 2, p.z, 0x8e9296);
    plinths.box(p.sx + 0.04, 0.05, p.sz + 0.04, p.x, LOW + 0.025, p.z, 0x5f6870);
  }
  root.add(panels.mesh(new MeshLambertMaterial({ color: 0xffffff, map: wallPanelTexture(), vertexColors: true }), { cast: false }), plinths.mesh(bodyMat(), { cast: false }));
}

/**
 * Shop shelving in the hall's colours on every rack of the floor: blue uprights at every bay end with base plates and frame ties, a
 * safety-orange beam on both long edges under every shelf (the location label of each bay printed on it), a galvanised wire deck per
 * face and shelf, a wire-mesh divider down the middle of a double rack, yellow guards at both ends. One instanced draw per kind of part,
 * so the largest room costs no more draws than the smallest.
 */
function buildShelving(root, f, levels, top) {
  const posts = [], plates = [], ties = [], beams = [], decks = [], dividers = [], guards = [];
  const bays = Math.round((f.racks[0].x1 - f.racks[0].x0) / BLOCK.bayLen), face = BLOCK.faceDepth;
  for (const r of f.racks) {
    const depth = r.z1 - r.z0, len = r.x1 - r.x0, mx = (r.x0 + r.x1) / 2;
    for (let k = 0; k <= bays; k++) {
      const x = r.x0 + k * BLOCK.bayLen + (k === 0 ? 0.03 : k === bays ? -0.03 : 0);
      for (const z of [r.z0 + 0.03, r.z1 - 0.03]) {
        posts.push({ x, y: top / 2, z, sx: 0.055, sy: top, sz: 0.05 });
        plates.push({ x, y: 0.006, z, sx: 0.12, sy: 0.012, sz: 0.11 });
      }
      for (const y of [0.08, top - 0.06]) ties.push({ x, y, z: r.z, sx: 0.03, sy: 0.035, sz: depth - 0.08 });
    }
    for (let s = 0; s < levels; s++) {
      const y = SHELF_Y[s];
      for (const z of [r.z0 + 0.025, r.z1 - 0.025]) beams.push({ x: mx, y: y - 0.04, z, sx: len - 0.02, sy: 0.08, sz: 0.04 });
      // a deck per face: a single rack against a wall is one face, a rack between two aisles two
      const faces = depth > face + 0.01 ? [r.z0 + face / 2, r.z1 - face / 2] : [r.z];
      for (const z of faces) decks.push({ x: mx, y: y - 0.006, z, sx: len - 0.02, sy: 0.012, sz: face - 0.06 });
    }
    if (depth > face + 0.01) dividers.push({ x: mx, y: (SHELF_Y[0] + top) / 2, z: r.z, sx: len - 0.06, sy: top - SHELF_Y[0], sz: 0.01 });
  }
  for (const g of propsOf(f)) if (g.kind === "guard") guards.push({ x: g.x, y: GUARD.h / 2, z: g.z, sx: g.x1 - g.x0, sy: GUARD.h, sz: g.z1 - g.z0 });
  const steel = (color, roughness, metalness) => new MeshStandardMaterial({ color, roughness, metalness });
  const deckTex = repeat(wireDeckTexture(), (bays * BLOCK.bayLen) / 0.2, (face - 0.06) / 0.2);
  const meshTex = repeat(wireDeckTexture(), (bays * BLOCK.bayLen) / 0.4, (top - SHELF_Y[0]) / 0.4); // a coarser mesh: a fine one shimmered
  root.add(
    instanced(steel(0x1c4e9a, 0.42, 0.35), posts.concat(ties)),
    instanced(steel(0x464f58, 0.46, 0.55), plates, { cast: false }),
    instanced(new MeshStandardMaterial({ color: 0xffffff, map: repeat(beamLabelTexture(), bays, 1), roughness: 0.36, metalness: 0.3 }), beams),
    instanced(new MeshLambertMaterial({ color: 0xffffff, map: deckTex, alphaTest: 0.5, side: DoubleSide }), decks),
    instanced(new MeshLambertMaterial({ color: 0xc9cdd2, map: meshTex, alphaTest: 0.5, side: DoubleSide }), dividers, { cast: false }),
    instanced(steel(0xf4c400, 0.44, 0.25), guards),
  );
}

/** The floor: the hall's concrete in 3 m slabs (a shop's floor is cut finer than the hall's 6 m), its baked shade (pools of light along the aisles, contact shade under racks and tables). */
function buildFloor(root, f, W) {
  const w = W.east - W.west + 2 * T, d = W.south - W.north + 2 * T, cx = (W.west + W.east) / 2, cz = (W.north + W.south) / 2;
  const geo = new PlaneGeometry(w, d);
  geo.rotateX(-Math.PI / 2);
  const floor = new Mesh(geo, concreteMaterial(w / 3, d / 3));
  floor.position.set(cx, 0, cz);
  floor.receiveShadow = true;
  root.add(floor);
  const B = { west: cx - w / 2, east: cx + w / 2, north: cz - d / 2, south: cz + d / 2 }, perM = Math.min(48, 2048 / Math.max(w, d));
  const pools = [];
  for (const a of f.aisles) for (let x = a.x0 + 1.2; x < a.x1; x += 2.4) pools.push({ x, z: a.z });
  for (const tb of f.tables.slice(0, f.staffed)) pools.push({ x: tb.x - 1, z: tb.z });
  const rects = [...f.racks.map((r) => [r.x0, r.z0, r.x1 - r.x0, r.z1 - r.z0]), ...f.tables.slice(0, f.staffed).map((tb) => [tb.x0, tb.z0, tb.x1 - tb.x0, tb.z1 - tb.z0])];
  const { mask } = bakeFloorShade(B, pools, rects, { width: Math.round(w * perM), height: Math.round(d * perM), pool: 2.2 });
  const shade = new Mesh(geo, new MeshBasicMaterial({ map: new CanvasTexture(mask), transparent: true, depthWrite: false }));
  shade.position.set(cx, 0.002, cz);
  root.add(shade);
}

/**
 * The floor's lines, the hall's: yellow keep-clear lines along every rack face, hazard tape round the packing strip, a white box at each
 * waiting place, the green walkway on the line people walk along in the packing strip (floorPlan.js walkX) and a white zebra across
 * the front cross aisle on I/O's row, which everybody crosses to the tables.
 */
function buildLines(root, f, W, pickers) {
  const yellow = [], tape = [], white = [], green = [];
  for (const a of f.aisles) for (const z of [a.z0 + 0.1, a.z1 - 0.1]) yellow.push({ x: (a.x0 + a.x1) / 2, y: 0.004, z, sx: a.x1 - a.x0 - 0.1, sy: 0.004, sz: 0.06 });
  const p = f.packing, px = p.x0 + 0.06, n = W.north + 0.1, s = W.south - 0.1;
  // in pieces of about 0.5 m, so the stripes are the same on every edge (the texture repeats once a piece)
  const along = (x0, x1, z) => { const k = Math.max(1, Math.round((x1 - x0) / 0.5)), l = (x1 - x0) / k; for (let i = 0; i < k; i++) tape.push({ x: x0 + (i + 0.5) * l, y: 0.005, z, sx: l, sy: 0.004, sz: 0.12 }); };
  const across = (z0, z1, x) => { const k = Math.max(1, Math.round((z1 - z0) / 0.5)), l = (z1 - z0) / k; for (let i = 0; i < k; i++) tape.push({ x, y: 0.005, z: z0 + (i + 0.5) * l, sx: 0.12, sy: 0.004, sz: l }); };
  across(n, s, px); along(px + 0.06, W.east, n); along(px + 0.06, W.east, s);
  for (const st of f.staging.slice(0, Math.max(1, pickers | 0))) {
    const h = 0.35;
    white.push({ x: st.x, y: 0.005, z: st.z - h, sx: 2 * h, sy: 0.004, sz: 0.04 }, { x: st.x, y: 0.005, z: st.z + h, sx: 2 * h, sy: 0.004, sz: 0.04 },
      { x: st.x - h, y: 0.005, z: st.z, sx: 0.04, sy: 0.004, sz: 2 * h }, { x: st.x + h, y: 0.005, z: st.z, sx: 0.04, sy: 0.004, sz: 2 * h });
  }
  green.push({ x: f.walkX, y: 0.004, z: (W.north + W.south) / 2, sx: 0.9, sy: 0.004, sz: W.south - W.north - 0.5 });
  const a = f.aisles.find((x) => Math.abs(x.z - f.io.z) < 1e-6) || f.aisles[0], zebra = Math.min(1.2, (a.z1 - a.z0) * 0.8);
  for (let x = a.x1 + 0.25; x + 0.25 < f.packing.x0 - 0.15; x += 0.5) white.push({ x: x + 0.125, y: 0.005, z: f.io.z, sx: 0.25, sy: 0.004, sz: zebra });
  root.add(
    instanced(lambert(0x2e8b57), green, { cast: false }),
    instanced(lambert(0xf2c200), yellow, { cast: false }),
    instanced(new MeshLambertMaterial({ color: 0xffffff, map: hazardTexture() }), tape, { cast: false }),
    instanced(lambert(0xf4f4f4), white, { cast: false }),
  );
}

/**
 * The room's static parts. layout: roomLayout(...).layout (the sim's own: floor, locs). levels: the form's shelves. Returns
 * { root, signs, top, centre, span, numbers, walls } with root the mirrored group everything of the room goes into, signs the group of
 * the aisle numbers (not mirrored, in the scene's own coordinates); walls: roomWalls.js for the crew's `pickers`.
 */
export function buildRoom(layout, levels, pickers = 1) {
  const f = layout.floor, W = wallsOf(f, pickers), root = new Group();
  root.scale.z = -1;
  const w = W.east - W.west, d = W.south - W.north, cx = (W.west + W.east) / 2, cz = (W.north + W.south) / 2;
  const top = SHELF_Y[levels - 1] + 0.42;
  buildFloor(root, f, W);
  buildWalls(root, W);
  buildShelving(root, f, levels, top);
  buildLines(root, f, W, pickers);
  const signs = buildSigns(root, f, top, toWorld);
  return { root, signs: signs.group, top, centre: { x: cx, z: cz }, span: Math.max(w, d), size: { w, d }, numbers: signs.numbers, walls: W };
}

/** The packers at the staffed tables, one figure each behind its table (its west edge), facing the table. */
export function buildPackers(layout, root) {
  const f = layout.floor;
  return f.tables.slice(0, f.staffed).map((tb, k) => {
    const h = createHumanPicker(k + 5);
    h.group.position.set(tb.x0 - 0.32, 0, tb.z + (tb.z1 - tb.z0) * 0.28);
    h.group.rotation.y = 0; // the figure faces +x: the table and the wall behind it
    root.add(h.group);
    return { human: h, carton: null, table: tb, index: k };
  });
}
