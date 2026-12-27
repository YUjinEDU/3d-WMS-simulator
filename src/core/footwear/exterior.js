// Everything outside the hall: the building seen from outside, the three docks, the yard, gates, fence, planting,
// the public road and what stands beyond it. Render only: all positions come from core/sim/yard/site.js (the single
// source of truth), and the hall from its CAD bounds. Shapes, colours and every measure not in site.js are
// ILLUSTRATIVE; grades A (law/standard/maker), B (industry guide) and C (inference) refer to the yard research notes.
//
// HIDE RULE (the overview must keep looking into the hall): the skin of the north, south and west walls and all that
// hangs on it (parapet, windows, downpipes, sign, canopy) is the `shell` group. It is shown exactly when the roof is:
// camera lower than the eaves (WALL_H - 0.2) and not in plan view. So from the ground the building is solid and roofed;
// from any raised view it is open, as before. The skins face outward only, so from inside they are never seen. The east
// (dock) wall was solid from outside already and stays, as do the plinth under the floor and everything on the ground.
import {
  BackSide, BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, ExtrudeBufferGeometry, Group, Shape, Vector2, Matrix4, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, PlaneBufferGeometry, Quaternion, SphereBufferGeometry, Vector3, RepeatWrapping,
} from "three";
import { buildSite } from "../sim/yard/site";
import { Kit, QuadKit, instanced, commit, rng } from "./assets/kit";
import { wallPanelTexture, dockDoorTexture } from "./textures";
import { aabb } from "./util3d";
import { t } from "../words";

export const EAVES = 10;          // = WALL_H of building.js
const PARAPET = 10.8;
const SKIN = 0.1;                 // m the outer skin stands off the hall bounds (east: clear of the wall panels, short of a docked tail at 0.15)
const FAR = 700;                  // m the ground reaches from the hall; the fog ends before it
export const DOOR_NAMES = [t("door.in"), t("door.store"), t("door.parcel")];

const P = {
  concrete: 0xaaa9a3, joint: 0x76766f, asphalt: 0x585b60, road: 0x46494e, paving: 0x9d9890, kerb: 0xbfbdb6, grass: 0x71855a,
  soil: 0x6c6150, white: 0xe9e9e4, yellow: 0xdca81a, green: 0x4d8a68, drain: 0x2f3235,
  wall: 0xdadde0, base: 0x55616d, band: 0x2f5578, parapet: 0x8b939b, trim: 0x6a737c, steel: 0x3a3f45, galv: 0x9aa3a9,
  glass: 0x3f5b72, frame: 0xc9ced2, pvc: 0x23262a, rubber: 0x161718, stripe: 0xe6e6e0, red: 0xb02a2a,
};

// ---------------------------------------------------------------- small geometry helpers
// Flat quads (with a colour and world-scaled UVs) gathered into one geometry.
function quads() {
  const pos = [], nor = [], uv = [], col = [], idx = [], c = new Color();
  return {
    // corners counter-clockwise as seen from the side it faces
    add(p, n, color, uvs) {
      const at = pos.length / 3;
      c.set(color);
      p.forEach((v, i) => { pos.push(...v); nor.push(...n); uv.push(...uvs[i]); col.push(c.r, c.g, c.b); });
      idx.push(at, at + 1, at + 2, at, at + 2, at + 3);
    },
    // a rectangle lying flat
    flat(x0, x1, z0, z1, y, color, tile = 6) {
      this.add([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], [0, 1, 0], color,
        [[x0 / tile, -z1 / tile], [x1 / tile, -z1 / tile], [x1 / tile, -z0 / tile], [x0 / tile, -z0 / tile]]);
    },
    geometry() {
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
      g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
      g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
      g.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
      g.setIndex(pos.length / 3 > 65535 ? new BufferAttribute(new Uint32Array(idx), 1) : new BufferAttribute(new Uint16Array(idx), 1));
      g.computeBoundingSphere();
      g.computeBoundingBox();
      return g;
    },
  };
}

function still(mesh, parent) {
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  parent.add(mesh);
  return mesh;
}

// Fine grain for the ground; the colour comes from the vertices.
function grainTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d"), r = rng(41);
  g.fillStyle = "#f2f2f2";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const v = r() > 0.5 ? 255 : 190;
    g.fillStyle = `rgba(${v},${v},${v},${0.25 + r() * 0.35})`;
    g.fillRect(r() * 254, r() * 254, 1 + r() * 2.5, 1 + r() * 2.5);
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// Every lettering of the outside in one canvas: signs on walls, numbers on the ground.
function lettering() {
  const c = document.createElement("canvas");
  c.width = c.height = 1024;
  const g = c.getContext("2d"), rects = {};
  g.textAlign = "center";
  g.textBaseline = "middle";
  const cell = (key, x, y, w, h, draw) => {
    g.save();
    g.translate(x, y);
    draw(w, h);
    g.restore();
    rects[key] = [(x + 1) / 1024, 1 - (y + h - 1) / 1024, (x + w - 1) / 1024, 1 - (y + 1) / 1024];
  };
  const text = (s, w, h, fg, bg, size) => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
    g.fillStyle = fg;
    let px = size;
    do { g.font = `bold ${px}px "Pretendard Variable", "Malgun Gothic", Arial, sans-serif`; px -= 4; } while (g.measureText(s).width > w - 30 && px > 20);
    g.fillText(s, w / 2, h / 2 + 4);
  };
  cell("company", 0, 0, 1024, 192, (w, h) => text(t("sign.company"), w, h, "#1f4266", "#f4f5f3", 140));
  DOOR_NAMES.forEach((name, i) => cell("door" + i, 0, 200 + i * 128, 512, 120, (w, h) => text(name, w, h, "#ffffff", "#1f4266", 84)));
  [1, 2, 3].forEach((n, i) => cell("n" + i, 512 + i * 128, 200, 128, 160, (w, h) => text(String(n), w, h, "#dca81a", null, 150)));
  cell("speed", 512, 380, 200, 200, () => {
    g.fillStyle = "#c3272b"; g.beginPath(); g.arc(100, 100, 98, 0, 7); g.fill();
    g.fillStyle = "#ffffff"; g.beginPath(); g.arc(100, 100, 76, 0, 7); g.fill();
    g.translate(0, 0); g.fillStyle = "#17191b"; g.font = "bold 92px Arial"; g.fillText("10", 100, 106);
  });
  cell("wait", 512, 600, 384, 128, (w, h) => text(t("sign.wait"), w, h, "#e9e9e4", null, 100));
  cell("entry", 0, 600, 384, 128, (w, h) => text(t("sign.entry"), w, h, "#ffffff", "#2f6f4e", 76));
  cell("exit", 0, 740, 384, 128, (w, h) => text(t("sign.exit"), w, h, "#ffffff", "#8c3a2b", 76));
  cell("office", 400, 740, 512, 128, (w, h) => text(t("sign.office"), w, h, "#ffffff", "#1f2933", 70));
  cell("guard", 0, 880, 384, 120, (w, h) => text(t("sign.guard"), w, h, "#ffffff", "#1f2933", 76));
  cell("staff", 400, 880, 512, 120, (w, h) => text(t("sign.parking"), w, h, "#ffffff", "#24598c", 72));
  const map = new CanvasTexture(c);
  map.anisotropy = 8;
  return { map, rects };
}

function meshTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d");
  g.strokeStyle = "rgba(205,214,205,0.95)";
  g.lineWidth = 3;
  for (let x = 0; x <= 256; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 128); g.stroke(); }
  for (let y = 2; y <= 128; y += 31) { g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke(); }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// ----------------------------------------------------------------
export function buildExterior({ bounds: B, doorZs }) {
  const site = buildSite(B, doorZs);
  const { level: G, east: E, doors, yard, fence, kerb, road, gates, booth, waiting, parking, lane } = site;
  const group = new Group(), shell = new Group();
  group.name = "exterior";
  shell.name = "exterior-shell";
  group.add(shell);
  const colliders = [];
  const solid = new Kit(), trim = new Kit(); // always shown / shown with the roof
  const marks = quads(), shade = quads();
  const letters = lettering(), signs = new QuadKit(), shellSigns = new QuadKit(), flatSigns = new QuadKit();
  const RX = -Math.PI / 2;
  const box = (k, x0, x1, y0, y1, z0, z1, color) => k.box(x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, color);
  const paint = (x0, x1, z0, z1, color, y = G + 0.008) => marks.flat(x0, x1, z0, z1, y, color);
  const dark = (x0, x1, z0, z1, y = G + 0.012) => shade.flat(x0, x1, z0, z1, y, 0x000000);
  // lettering lying on the ground, to be read by someone facing west (towards the docks)
  const onGround = (key, x, z, w, h) => flatSigns.quad(w, h, x, G + 0.016, z, letters.rects[key], { rx: RX, rz: Math.PI / 2 });

  // ---------------------------------------------------------------- ground
  // Rectangles, later ones over earlier ones; cut into cells so that nothing lies on top of anything.
  const PAVE_UP = 0.15; // kerb height, under the 0.25 m maximum (A)
  const roadEnd = FAR;
  const slab = { x0: E, x1: E + 14, z0: doors[0] - 12, z1: doors[doors.length - 1] + 12 };
  const areas = [
    [E, yard.x1, yard.z0, yard.z1, P.asphalt],
    [slab.x0, slab.x1, slab.z0, slab.z1, P.concrete],
    [yard.x1, fence, yard.z0, yard.z1, P.soil],
    [fence, kerb, -roadEnd, roadEnd, P.paving, PAVE_UP],
    [kerb, road.x1, -roadEnd, roadEnd, P.road],
    [road.x1, road.x1 + 2.5, -roadEnd, roadEnd, P.paving, PAVE_UP],
    ...Object.values(gates).map((g) => [yard.x1, kerb, g.z0, g.z1, P.asphalt]),
    // paved ground south of the offices and a service road round the other two sides
    [B.west - 4, E, B.south, B.south + 6, P.paving],
    [B.west - 7, E, B.north - 9, B.north - 1.5, P.asphalt],
    [B.west - 7, B.west - 1.5, B.north - 1.5, B.south + 6, P.asphalt],
    [B.west, B.east, B.north, B.south, null], // the hall has its own floor
  ];
  const ground = quads();
  {
    const uniq = (a) => [...new Set(a)].sort((p, q) => p - q);
    const xs = uniq([B.west - FAR, B.east + FAR, ...areas.flatMap((a) => [a[0], a[1]])]);
    const zs = uniq([-FAR, FAR, ...areas.flatMap((a) => [a[2], a[3]])]);
    for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < zs.length; j++) {
      const x = (xs[i] + xs[i + 1]) / 2, z = (zs[j] + zs[j + 1]) / 2;
      let at = null;
      for (const a of areas) if (x > a[0] && x < a[1] && z > a[2] && z < a[3]) at = a;
      if (at && at[4] === null) continue;
      ground.flat(xs[i], xs[i + 1], zs[j], zs[j + 1], G + (at && at[5] || 0), at ? at[4] : P.grass);
    }
  }
  still(new Mesh(ground.geometry(), new MeshLambertMaterial({ map: grainTexture(), vertexColors: true })), group);

  // kerbs: along the pavements (broken at the gates) and round the planting strip
  const openings = Object.values(gates).map((g) => [g.z0, g.z1]).sort((a, b) => a[0] - b[0]);
  const runs = (z0, z1) => {
    const out = [];
    let z = z0;
    for (const [a, b] of openings) if (a > z && a < z1) { out.push([z, a]); z = b; }
    out.push([z, z1]);
    return out;
  };
  for (const [z0, z1] of runs(-250, 250)) {
    for (const x of [fence + 0.06, kerb - 0.08]) box(solid, x - 0.07, x + 0.07, G - 0.02, G + 0.17, z0, z1, P.kerb);
  }
  for (const x of [road.x1 + 0.08, road.x1 + 2.44]) box(solid, x - 0.07, x + 0.07, G - 0.02, G + 0.17, -250, 250, P.kerb);
  for (const [z0, z1] of runs(yard.z0, yard.z1)) box(solid, yard.x1, yard.x1 + 0.14, G - 0.02, G + 0.13, z0, z1, P.kerb);

  // ---------------------------------------------------------------- road markings (colours and widths: A, rule table 6)
  {
    const z0 = -320, z1 = 320, c = road.centre;
    for (const x of [c - 0.16, c + 0.16]) paint(x - 0.075, x + 0.075, z0, z1, P.yellow); // double yellow centre line
    for (const x of [kerb + 0.35, road.x1 - 0.35]) paint(x - 0.075, x + 0.075, z0, z1, P.white); // edge lines
    const between = [(road.near + road.lanes[0]) / 2, (road.lanes[0] + road.lanes[1]) / 2, (road.lanes[2] + road.lanes[3]) / 2];
    for (const x of between) for (let z = z0; z < z1; z += 8) paint(x - 0.06, x + 0.06, z, z + 3, P.white);
    // zebra crossing and stop lines south of the site
    const cross = yard.z1 + 9;
    for (let x = kerb + 0.8; x < road.x1 - 1.1; x += 1.1) paint(x, x + 0.55, cross, cross + 4, P.white, G + 0.016);
    paint(kerb + 0.5, c - 0.35, cross - 2.3, cross - 2.0, P.white, G + 0.016);
    paint(c + 0.35, road.x1 - 0.5, cross + 6.0, cross + 6.3, P.white, G + 0.016);
  }

  // ---------------------------------------------------------------- yard markings
  // concrete joints every 6 m (C) and the drain channel at the edge of the slab
  for (let x = slab.x0 + 6; x < slab.x1 - 1; x += 6) paint(x - 0.015, x + 0.015, slab.z0, slab.z1, P.joint, G + 0.004);
  for (let z = slab.z0 + 6; z < slab.z1 - 1; z += 6) paint(slab.x0, slab.x1, z - 0.015, z + 0.015, P.joint, G + 0.004);
  paint(E + 13, E + 13.3, slab.z0, slab.z1, P.drain, G + 0.008);
  for (let z = slab.z0 + 0.1; z < slab.z1; z += 0.25) paint(E + 13.04, E + 13.26, z, z + 0.06, P.galv, G + 0.012);
  // bay lines and numbers
  doors.forEach((dz, i) => {
    for (const s of [-1, 1]) paint(E + 2.9, E + 12.9, dz + s * 1.85 - 0.075, dz + s * 1.85 + 0.075, P.yellow);
    onGround("n" + i, E + 11.4, dz, 1.3, 1.6);
  });
  // the one-way lane north past the doors, with arrows; arrows at the gates
  for (const x of [lane - 1.85, lane + 1.85]) for (let z = yard.z0 + 9; z < gates.entry.z - 9; z += 4) paint(x - 0.06, x + 0.06, z, z + 2, P.white);
  const arrow = (x, z, dx, dz) => { // dx, dz: unit direction
    const px = -dz, pz = dx, at = (a, b) => [x + dx * a + px * b, G + 0.008, z + dz * a + pz * b];
    const uv = [[0, 0], [0, 0], [0, 0], [0, 0]];
    marks.add([at(-1.6, -0.14), at(-1.6, 0.14), at(0.4, 0.14), at(0.4, -0.14)], [0, 1, 0], P.white, uv);
    marks.add([at(0.4, -0.55), at(0.4, 0.55), at(1.6, 0), at(1.6, 0)], [0, 1, 0], P.white, uv);
  };
  for (const z of [gates.entry.z - 12, doors[1], doors[0] - 17]) arrow(lane, z, 0, -1);
  arrow(fence - 5.5, gates.entry.z, -1, 0);
  arrow(fence - 5.5, gates.exit.z, 1, 0);
  paint(fence - 3.4, fence - 3.1, gates.exit.z0 + 1, gates.exit.z1 - 1, P.white); // stop line before the road
  // waiting places
  for (const w of waiting) {
    const x0 = w.x - w.width / 2, x1 = w.x + w.width / 2;
    for (const x of [x0, x1]) paint(x - 0.06, x + 0.06, w.z0, w.z1, P.white);
    for (const z of [w.z0, w.z1]) paint(x0 - 0.06, x1 + 0.06, z - 0.06, z + 0.06, P.white);
    onGround("wait", w.x, (w.z0 + w.z1) / 2, 2.6, 0.9);
  }
  // staff car park: one row of 2.5 x 5.0 m stalls with white lines (A), aisle on the gate side
  const stallZ1 = parking.z0 + 5;
  for (let i = 0; i <= 10; i++) paint(parking.x0 + i * 2.5 - 0.06, parking.x0 + i * 2.5 + 0.06, parking.z0, stallZ1, P.white);
  paint(parking.x0, parking.x0 + 25, parking.z0 - 0.06, parking.z0 + 0.06, P.white);
  // walkways: from the car park to the office entrance, and along the dock wall to the personnel door (painted green)
  const officeX = (B.west + 0.3 + B.west + 27) / 2, walkZ = B.south + 1.9;
  const staffDoorZ = doors[doors.length - 1] + 4.6;
  paint(officeX - 0.8, parking.x0 - 0.4, walkZ, walkZ + 1.5, P.green);
  paint(E + 1.5, E + 3.0, staffDoorZ + 3.4, walkZ, P.green);
  for (let x = E + 1.6; x < E + 2.9; x += 0.5) paint(x, x + 0.25, walkZ - 2.4, walkZ - 0.4, P.white, G + 0.012);

  // ---------------------------------------------------------------- facade skin
  const panel = wallPanelTexture().clone();
  panel.needsUpdate = true;
  panel.repeat.set(1, 1);
  const skinMat = new MeshLambertMaterial({ map: panel, vertexColors: true });
  const bands = [[0, 1.2, P.base], [1.2, 8.9, P.wall], [8.9, 9.25, P.band], [9.25, 9.95, P.wall], [9.95, PARAPET, P.parapet]];
  // A face of the building: at(u) is the point u metres along it (left to right seen from outside), n its normal.
  const face = (q, at, n, u0, u1, yMin = 0) => {
    for (const [a, b, color] of bands) {
      const y0 = Math.max(a, yMin), y1 = b;
      if (y1 <= y0) continue;
      const p = at(u0), r = at(u1);
      q.add([[p[0], y0, p[1]], [r[0], y0, r[1]], [r[0], y1, r[1]], [p[0], y1, p[1]]], [n[0], 0, n[1]], color,
        [[u0 / 4, y0 / 4], [u1 / 4, y0 / 4], [u1 / 4, y1 / 4], [u0 / 4, y1 / 4]]);
    }
  };
  const W = B.west - SKIN, Ex = E + SKIN, N = B.north - SKIN, S = B.south + SKIN;
  const outer = quads(), eastSkin = quads();
  face(outer, (u) => [W + u, S], [0, 1], 0, Ex - W);
  face(outer, (u) => [Ex - u, N], [0, -1], 0, Ex - W);
  face(outer, (u) => [W, N + u], [-1, 0], 0, S - N);
  {
    const at = (u) => [Ex, S - u], HALF = 1.65, TOP = 3.7;
    let u = 0;
    for (const dz of [...doors].reverse()) {
      face(eastSkin, at, [1, 0], u, S - dz - HALF);
      face(eastSkin, at, [1, 0], S - dz - HALF, S - dz + HALF, TOP);
      u = S - dz + HALF;
    }
    face(eastSkin, at, [1, 0], u, S - N);
  }
  still(new Mesh(outer.geometry(), skinMat), shell);
  still(new Mesh(eastSkin.geometry(), skinMat), group);

  // plinth from the yard up to the hall floor, all round; on the dock side it stays back behind the bumpers
  const plinth = 0x80858a;
  box(solid, W, Ex - 0.06, G - 0.02, -0.005, S - 0.08, S, plinth);
  box(solid, W, Ex - 0.06, G - 0.02, -0.005, N, N + 0.08, plinth);
  box(solid, W, W + 0.08, G - 0.02, -0.005, N + 0.08, S - 0.08, plinth);
  box(solid, E - 0.06, E + 0.04, G - 0.02, -0.005, N, S, plinth);

  // parapet cap, corner trims, downpipes, high translucent strips
  box(trim, W - 0.06, Ex + 0.06, PARAPET, PARAPET + 0.12, S - 0.12, S + 0.06, P.trim);
  box(trim, W - 0.06, Ex + 0.06, PARAPET, PARAPET + 0.12, N - 0.06, N + 0.12, P.trim);
  box(trim, W - 0.06, W + 0.12, PARAPET, PARAPET + 0.12, N + 0.12, S - 0.12, P.trim);
  box(solid, Ex - 0.12, Ex + 0.06, PARAPET, PARAPET + 0.12, N + 0.12, S - 0.12, P.trim);
  for (const x of [W, Ex]) for (const z of [N, S]) box(trim, x - 0.09, x + 0.09, 0, PARAPET - 0.005, z - 0.09, z + 0.09, P.trim);
  const pipe = (k, x, z, y0) => {
    k.cyl(0.07, 9.9 - y0, x, (9.9 + y0) / 2, z, P.galv, "y", 8);
    k.box(0.3, 0.25, 0.3, x, 10.02, z, P.galv);
  };
  for (let x = B.west + 11; x < E - 5; x += 15.2) pipe(trim, x, N - 0.09, G);
  for (let z = B.north + 11; z < B.south - 5; z += 15.2) pipe(trim, W - 0.09, z, G);
  for (const z of [B.north + 4.2, doors[2] + 14, B.south - 4.5]) pipe(solid, Ex + 0.09, z, G);
  // high windows on the north and west sides: a frame and glazing bars in front of dark translucent panels
  const strip = (k, axis, fixed, out, from, to, y0, y1) => {
    const at = (a0, a1, b0, b1, d0, d1, color) => axis === "x"
      ? box(k, a0, a1, b0, b1, Math.min(fixed + out * d0, fixed + out * d1), Math.max(fixed + out * d0, fixed + out * d1), color)
      : box(k, Math.min(fixed + out * d0, fixed + out * d1), Math.max(fixed + out * d0, fixed + out * d1), b0, b1, a0, a1, color);
    at(from, to, y0, y1, 0.01, 0.04, 0x8fa9bd);
    for (const y of [y0, y1]) at(from - 0.05, to + 0.05, y - 0.05, y + 0.05, 0.01, 0.09, P.frame);
    for (let a = from; a <= to + 0.01; a += (to - from) / Math.round((to - from) / 1.2)) at(a - 0.035, a + 0.035, y0 + 0.05, y1 - 0.05, 0.04, 0.08, P.frame);
  };
  for (let x = B.west + 6; x + 6 < E - 3; x += 11) strip(trim, "x", N, -1, x, x + 6, 6.9, 8.2);
  for (let z = B.north + 6; z + 6 < B.south - 3; z += 11) strip(trim, "z", W, -1, z, z + 6, 6.9, 8.2);
  for (let z = doors[2] + 9; z + 4 < B.south - 4; z += 8) strip(solid, "z", Ex, 1, z, z + 4.4, 3.3, 4.5);

  // ---------------------------------------------------------------- office front (south) and west side door
  const glazing = (k, x0, x1, y0, y1, z) => { // on the south face
    box(k, x0, x1, y0, y1, z + 0.01, z + 0.035, P.glass);
    box(k, x0 + 0.1, x0 + (x1 - x0) * 0.4, y0 + 0.1, y1 - 0.1, z + 0.036, z + 0.042, 0x55748c); // reflection
    for (const y of [y0, y1]) box(k, x0 - 0.06, x1 + 0.06, y - 0.05, y + 0.05, z + 0.01, z + 0.09, P.frame);
    for (const x of [x0, (x0 + x1) / 2, x1]) box(k, x - 0.04, x + 0.04, y0 + 0.05, y1 - 0.05, z + 0.01, z + 0.08, P.frame);
    box(k, x0 - 0.12, x1 + 0.12, y0 - 0.14, y0 - 0.06, z, z + 0.14, P.parapet);
  };
  const offX0 = B.west + 1.2, offX1 = B.west + 26.4;
  for (let x = offX0; x + 2.2 < offX1; x += 3.15) {
    if (Math.abs(x + 1.1 - officeX) > 3.2) glazing(trim, x, x + 2.2, 0.9, 2.6, S);
    glazing(trim, x, x + 2.2, 4.3, 6.0, S);
  }
  box(trim, offX0 - 0.6, offX1 + 0.6, 3.35, 3.55, S, S + 0.06, P.band);
  // entrance: glazed double door under a canopy, steps down to the ground
  box(trim, officeX - 1.5, officeX + 1.5, 0, 2.9, S + 0.005, S + 0.03, P.glass);
  for (const x of [officeX - 1.5, officeX, officeX + 1.5]) box(trim, x - 0.05, x + 0.05, 0, 2.9, S + 0.005, S + 0.08, P.frame);
  for (const y of [2.3, 2.9]) box(trim, officeX - 1.55, officeX + 1.55, y - 0.04, y + 0.04, S + 0.005, S + 0.08, P.frame);
  for (const s of [-1, 1]) box(trim, officeX + s * 0.18 - 0.025, officeX + s * 0.18 + 0.025, 0.8, 1.4, S + 0.09, S + 0.13, P.galv);
  box(trim, officeX - 2.8, officeX + 2.8, 3.0, 3.2, S, S + 1.7, P.steel);
  box(trim, officeX - 2.82, officeX + 2.82, 3.2, 3.26, S, S + 1.72, P.parapet);
  for (const s of [-1, 1]) trim.cyl(0.06, 4.2, officeX + s * 2.6, 0.9, S + 1.55, P.galv, "y", 10);
  shellSigns.quad(3.2, 0.62, officeX, 3.72, S + 0.075, letters.rects.office);
  shellSigns.quad(11, 2.06, officeX, 8.0 - 0.45, S + 0.075, letters.rects.company);
  {
    const steps = 6, rise = -G / steps;
    for (let i = 0; i < steps; i++) box(solid, officeX - 2.2, officeX + 2.2, G - 0.02, G + rise * (steps - i), S + i * 0.3, S + 0.3 + i * 0.3, i ? P.kerb : P.concrete);
    for (const s of [-1, 1]) {
      for (let i = 0; i < steps; i += 2) box(solid, officeX + s * 2.28 - 0.025, officeX + s * 2.28 + 0.025, G, G + rise * (steps - i) + 0.95, S + i * 0.3 + 0.1, S + i * 0.3 + 0.15, P.galv);
      solid.box(0.05, 0.05, Math.hypot(1.8, 1.2), officeX + s * 2.28, G / 2 + 0.95, S + 0.95, P.galv, { rx: Math.atan2(1.2, 1.8) });
    }
    colliders.push(aabb(officeX - 2.4, officeX + 2.4, S, S + 1.8));
  }
  // company sign on the dock front, towards the road
  signs.quad(14, 2.63, Ex + 0.03, 7.0, B.south - 17, letters.rects.company, { ry: Math.PI / 2 });
  box(solid, Ex, Ex + 0.02, 5.6, 8.4, B.south - 24.15, B.south - 9.85, P.frame);
  // floodlights
  for (const z of [...doors, doors[0] - 9]) {
    box(solid, Ex, Ex + 0.28, 5.75, 5.95, z - 0.25, z + 0.25, P.steel);
    box(solid, Ex + 0.05, Ex + 0.25, 5.72, 5.75, z - 0.2, z + 0.2, 0xfff3cf);
  }

  // ---------------------------------------------------------------- docks
  doors.forEach((dz, i) => {
    signs.quad(3.0, 0.7, Ex + 0.012, 4.5, dz, letters.rects["door" + i], { ry: Math.PI / 2 });
    // sill angle at floor level
    box(solid, E + 0.0, E + 0.11, -0.06, -0.008, dz - 1.62, dz + 1.62, P.steel);
    // steel door jambs
    for (const s of [-1, 1]) box(solid, E + 0.07, E + 0.115, 0, 3.7, dz + s * 1.66 - 0.04, dz + s * 1.66 + 0.04, P.steel);
    // bumpers, 0.25 x 0.5 x 0.1 m (B), ending 1 cm short of a docked tail
    for (const s of [-1, 1]) box(solid, E + 0.04, E + 0.14, -0.55, -0.05, dz + s * 1.1 - 0.12, dz + s * 1.1 + 0.12, P.rubber);
    // leveller pit front (the lip itself moves: see below)
    box(solid, E + 0.04, E + 0.055, -0.45, -0.06, dz - 0.95, dz + 0.95, P.steel);
    // curtain shelter 3.5 wide x 0.5 deep (B); the opening clears a 2.5 m body with its doors folded back
    for (const s of [-1, 1]) {
      box(solid, E + 0.1, E + 0.6, -0.1, 3.8, dz + s * 1.6 - 0.15, dz + s * 1.6 + 0.15, P.pvc);
      box(solid, E + 0.601, E + 0.612, 0.05, 3.0, dz + s * 1.52 - 0.05, dz + s * 1.52 + 0.05, P.stripe);
    }
    box(solid, E + 0.1, E + 0.6, 3.05, 3.8, dz - 1.45, dz + 1.45, P.pvc);
    box(solid, E + 0.575, E + 0.6, 2.74, 3.05, dz - 1.43, dz + 1.43, P.pvc); // head curtain, just over a docked roof
    box(solid, E + 0.1, E + 0.66, 3.8, 3.88, dz - 1.8, dz + 1.8, P.parapet);
    for (let k = -1; k <= 1; k++) box(solid, E + 0.601, E + 0.61, 2.76, 3.45, dz + k * 0.72 - 0.015, dz + k * 0.72 + 0.015, P.steel); // flap slits
    // wheel guides: 0.17 m pipe, top 0.32 m (B)
    for (const s of [-1, 1]) {
      const z = dz + s * 1.42;
      solid.cyl(0.085, 2.3, E + 1.45, G + 0.235, z, P.yellow, "x", 10);
      for (const x of [E + 0.45, E + 2.45]) solid.cyl(0.06, 0.2, x, G + 0.1, z, P.yellow, "y", 8);
      solid.cyl(0.085, 0.5, E + 2.82, G + 0.235, z + s * 0.11, P.yellow, "x", 10); // flared mouth
      colliders.push(aabb(E + 0.3, E + 3.05, Math.min(z - s * 0.09, z + s * 0.2), Math.max(z - s * 0.09, z + s * 0.2)));
    }
    // bollards beside the shelter
    for (const s of [-1, 1]) {
      const z = dz + s * 2.3;
      solid.cyl(0.075, 1.0, E + 0.55, G + 0.5, z, P.yellow, "y", 12);
      for (const y of [0.62, 0.86]) solid.cyl(0.078, 0.1, E + 0.55, G + y, z, P.rubber, "y", 12);
      colliders.push(aabb(E + 0.45, E + 0.65, z - 0.1, z + 0.1));
    }
    // signal lamp box, right of the door as one faces it (lenses are instanced below)
    box(solid, Ex, Ex + 0.14, 1.1, 1.62, dz - 2.15, dz - 1.9, P.steel);
    // wheel chock waiting on the wall
    box(solid, Ex, Ex + 0.18, G + 0.25, G + 0.45, dz + 1.92, dz + 2.12, P.yellow);
    dark(E + 0.04, E + 0.75, dz - 1.75, dz + 1.75);
  });

  // personnel door with a landing and a flight of steel stairs down along the wall
  {
    const z = staffDoorZ;
    box(solid, Ex, Ex + 0.025, 0, 2.2, z - 0.55, z + 0.55, 0x55606a);
    box(solid, Ex, Ex + 0.04, 2.2, 2.3, z - 0.65, z + 0.65, P.steel);
    for (const s of [-1, 1]) box(solid, Ex, Ex + 0.04, 0, 2.2, z + s * 0.6 - 0.05, z + s * 0.6 + 0.05, P.steel);
    box(solid, Ex + 0.025, Ex + 0.06, 1.0, 1.06, z + 0.25, z + 0.42, P.galv);
    box(solid, Ex, Ex + 1.25, -0.08, -0.008, z - 0.8, z + 0.8, P.steel); // landing
    for (const zz of [z - 0.75, z + 0.75]) box(solid, Ex + 1.14, Ex + 1.22, G, -0.08, zz - 0.04, zz + 0.04, P.steel);
    const steps = 7, rise = -G / steps;
    for (let i = 1; i < steps; i++) box(solid, Ex + 0.05, Ex + 1.2, -rise * i - 0.05, -rise * i, z + 0.8 + (i - 1) * 0.3, z + 0.8 + i * 0.3, P.galv);
    const run = (steps - 1) * 0.3, slope = Math.atan2(-G, run);
    for (const x of [Ex + 0.04, Ex + 1.22]) solid.box(0.04, 0.2, Math.hypot(run, -G), x, G / 2 - 0.06, z + 0.8 + run / 2, P.steel, { rx: slope });
    solid.box(0.05, 0.05, Math.hypot(run, -G), Ex + 1.22, G / 2 + 0.95, z + 0.8 + run / 2, P.yellow, { rx: slope });
    box(solid, Ex + 1.19, Ex + 1.25, 0.92, 0.98, z - 0.8, z + 0.8, P.yellow);
    for (const [zz, y] of [[z - 0.77, 0], [z + 0.77, 0], [z + 0.8 + run / 2, G / 2], [z + 0.8 + run - 0.05, G]]) box(solid, Ex + 1.19, Ex + 1.25, y, y + 0.93, zz - 0.025, zz + 0.025, P.yellow);
    colliders.push(aabb(E, Ex + 1.3, z - 0.85, z + 0.8 + run));
    dark(E + 0.04, Ex + 1.3, z - 0.8, z + 0.8 + run);
  }

  // moving parts of the docks: closed doors seen from outside, leveller lips, signal lenses
  const doorPlane = new PlaneBufferGeometry(3.24, 3.7);
  doorPlane.rotateY(Math.PI / 2);
  const doorTex = dockDoorTexture();
  const outDoors = instanced(new MeshLambertMaterial({ map: doorTex, color: 0xd6dade }), doors.length, { geometry: doorPlane, cast: false, receive: false });
  const lipGeo = new Kit().box(0.45, 0.018, 1.85, 0.225, 0, 0, P.steel).box(0.07, 0.02, 1.85, 0.414, 0.002, 0, P.yellow).geometry();
  const lips = instanced(new MeshLambertMaterial({ vertexColors: true }), doors.length, { geometry: lipGeo, cast: false, receive: false });
  const lensGeo = new Kit().cyl(0.08, 0.03, 0, 0, 0, 0xffffff, "x", 14).geometry();
  const lenses = instanced(new MeshBasicMaterial({ vertexColors: true }), doors.length * 2, { geometry: lensGeo, cast: false, receive: false });
  const m4 = new Matrix4(), q = new Quaternion(), pos = new Vector3(), one = new Vector3(1, 1, 1), none = new Vector3(0, 0, 0), zAxis = new Vector3(0, 0, 1), tint = new Color();
  const dockState = doors.map(() => null); // docked: null until first written
  function writeDock(i, docked) {
    if (dockState[i] === docked) return false;
    dockState[i] = docked;
    const dz = doors[i];
    outDoors.setMatrixAt(i, m4.compose(pos.set(E + 0.02, 1.85, dz), q.identity(), docked ? none : one));
    // lip: flat onto the truck bed when docked, hanging in front of the pit otherwise
    q.setFromAxisAngle(zAxis, docked ? 0 : -Math.PI / 2);
    lips.setMatrixAt(i, m4.compose(pos.set(E + (docked ? -0.07 : 0.07), docked ? 0.022 : -0.03, dz), q, one));
    q.identity();
    for (let k = 0; k < 2; k++) {
      lenses.setMatrixAt(i * 2 + k, m4.compose(pos.set(Ex + 0.155, k ? 1.23 : 1.49, dz - 2.025), q, one));
      lenses.setColorAt(i * 2 + k, tint.setHex(k ? (docked ? 0x17391f : 0x37d465) : (docked ? 0xf0382c : 0x3d1614)));
    }
    commit(outDoors, doors.length);
    commit(lips, doors.length);
    commit(lenses, doors.length * 2);
    return true;
  }
  for (let i = 0; i < doors.length; i++) { outDoors.setColorAt(i, tint.set(0xffffff)); lips.setColorAt(i, tint); }
  doors.forEach((_, i) => writeDock(i, false));
  for (const m of [outDoors, lips, lenses]) { m.matrixAutoUpdate = false; group.add(m); }

  // ---------------------------------------------------------------- booth, gates, signs, fence
  {
    const { x, z } = booth, h = 2.8;
    box(solid, x - 1.6, x + 1.6, G, G + 0.12, z - 1.6, z + 1.6, P.kerb);
    box(solid, x - 1.5, x + 1.5, G + 0.12, G + 1.1, z - 1.5, z + 1.5, 0xd8dad8);
    box(solid, x - 1.47, x + 1.47, G + 1.1, G + 2.3, z - 1.47, z + 1.47, P.glass);
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) if (sx || sz) box(solid, x + sx * 1.46 - 0.05, x + sx * 1.46 + 0.05, G + 1.1, G + 2.3, z + sz * 1.46 - 0.05, z + sz * 1.46 + 0.05, P.frame);
    box(solid, x - 1.5, x + 1.5, G + 2.3, G + h - 0.12, z - 1.5, z + 1.5, 0xd8dad8);
    box(solid, x - 1.8, x + 1.8, G + h - 0.12, G + h + 0.06, z - 1.8, z + 1.8, P.steel);
    signs.quad(1.4, 0.44, x, G + 2.51, z - 1.512, letters.rects.guard, { ry: Math.PI });
    colliders.push(aabb(x - 1.6, x + 1.6, z - 1.6, z + 1.6));
    dark(x - 1.3, x + 2.4, z - 2.3, z + 1.5, G + 0.014);
  }
  const post = (x, z, key, w, h, y) => { // a sign on a post, lettering on both faces (east and west)
    solid.cyl(0.04, y, x, G + y / 2, z, P.galv, "y", 8);
    colliders.push(aabb(x - 0.06, x + 0.06, z - w / 2, z + w / 2));
    box(solid, x - 0.02, x + 0.02, G + y - h / 2 - 0.02, G + y + h / 2 + 0.02, z - w / 2 - 0.02, z + w / 2 + 0.02, P.galv);
    for (const s of [-1, 1]) signs.quad(w, h, x + s * 0.027, G + y, z, letters.rects[key], { ry: s * Math.PI / 2 });
  };
  post(fence - 0.9, gates.entry.z0 - 0.9, "speed", 0.8, 0.8, 2.3);
  post(fence + 0.9, gates.entry.z0 - 0.9, "entry", 1.5, 0.5, 1.6);
  post(fence + 0.9, gates.exit.z0 - 0.9, "exit", 1.5, 0.5, 1.6);
  post(fence + 0.9, gates.cars.z0 - 0.7, "staff", 2.0, 0.47, 1.5);

  const fenceGeo = quads();
  const fenceRun = (ax, az, bx, bz) => {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.3) return;
    const n = Math.max(1, Math.round(len / 2)), dx = (bx - ax) / n, dz = (bz - az) / n;
    for (let i = 0; i <= n; i++) solid.cyl(0.038, 1.85, ax + dx * i, G + 0.925, az + dz * i, 0x9fae9f, "y", 6); // posts, 76 mm every 2 m (B)
    const yaw = -Math.atan2(bz - az, bx - ax);
    for (const y of [0.22, 1.78]) solid.box(len, 0.035, 0.03, (ax + bx) / 2, G + y, (az + bz) / 2, 0x9fae9f, { ry: yaw });
    const normal = [-(bz - az) / len, 0, (bx - ax) / len];
    fenceGeo.add([[ax, G + 0.15, az], [bx, G + 0.15, bz], [bx, G + 1.8, bz], [ax, G + 1.8, az]], normal, 0xffffff, [[0, 0], [len / 2, 0], [len / 2, 1], [0, 1]]);
  };
  const west = B.west - 9, north = yard.z0, south = yard.z1;
  const gateList = Object.values(gates).sort((a, b) => a.z0 - b.z0);
  {
    let z = north;
    for (const g of gateList) { fenceRun(fence, z, fence, g.z0); z = g.z1; }
    fenceRun(fence, z, fence, south);
    fenceRun(west, north, fence, north);
    fenceRun(west, south, fence, south);
    fenceRun(west, north, west, south);
  }
  // sliding gates standing open: two leaves each, rolled back along the fence on the yard side
  const leaf = (z0, z1, x) => {
    for (const y of [0.18, 1.0, 1.82]) box(solid, x - 0.03, x + 0.03, G + y - 0.035, G + y + 0.035, z0, z1, P.steel);
    for (let z = z0; z <= z1 + 0.01; z += (z1 - z0) / Math.round((z1 - z0) / 0.22)) box(solid, x - 0.012, x + 0.012, G + 0.18, G + 1.86, z - 0.012, z + 0.012, P.galv);
    colliders.push(aabb(x - 0.08, x + 0.08, z0, z1));
  };
  for (const g of gateList) {
    for (const z of [g.z0, g.z1]) {
      box(solid, fence - 0.14, fence + 0.14, G, G + 2.2, z - 0.14, z + 0.14, P.steel);
      colliders.push(aabb(fence - 0.14, fence + 0.14, z - 0.14, z + 0.14));
      box(solid, fence - 0.16, fence + 0.16, G + 2.2, G + 2.28, z - 0.16, z + 0.16, P.yellow);
    }
    const half = (g.z1 - g.z0) / 2;
    leaf(g.z0 - half - 0.2, g.z0 - 0.2, fence - 0.3);
    leaf(g.z1 + 0.2, g.z1 + half + 0.2, fence - 0.3);
    box(solid, fence - 0.34, fence - 0.26, G, G + 0.03, g.z0 - half - 0.2, g.z1 + half + 0.2, P.galv); // track
  }
  const fenceTex = meshTexture();
  still(new Mesh(fenceGeo.geometry(), new MeshBasicMaterial({ map: fenceTex, transparent: true, side: DoubleSide, depthWrite: false, color: 0x8b978c })), group);

  // ---------------------------------------------------------------- light poles and street lights
  const pole = (x, z, h, toward, color = P.galv) => {
    solid.cyl(0.11, h, x, G + h / 2, z, color, "y", 10, 0.07);
    box(solid, Math.min(x, x + toward * 1.1), Math.max(x, x + toward * 1.1), G + h - 0.08, G + h, z - 0.04, z + 0.04, color);
    box(solid, x + toward * 1.1 - 0.35, x + toward * 1.1 + 0.35, G + h - 0.14, G + h - 0.02, z - 0.18, z + 0.18, P.steel);
    box(solid, x + toward * 1.1 - 0.3, x + toward * 1.1 + 0.3, G + h - 0.17, G + h - 0.14, z - 0.14, z + 0.14, 0xfff3cf);
    colliders.push(aabb(x - 0.12, x + 0.12, z - 0.12, z + 0.12));
    dark(x - 0.2, x + 0.45, z - 0.5, z + 0.15, G + (x < fence || x > kerb ? 0.014 : PAVE_UP + 0.014));
  };
  // 10 m poles at most 25 m apart (B) in the planting strip, clear of the gates
  for (const z of [-44, -22, 0, 19]) pole(yard.x1 + 0.9, z, 10, -1);
  pole(parking.x1 + 3, parking.z0 + 1, 7, -1);
  for (let z = -210; z <= 220; z += 35) {
    pole(road.x1 + 1.6, z, 9, -1, 0x6f777d);
    if (z < yard.z0 - 6 || z > yard.z1 + 14) pole(fence + 1.2, z + 17, 9, 1, 0x6f777d);
  }

  // ---------------------------------------------------------------- across the road and around: plain low buildings
  {
    const r = rng(83);
    const block = (x, z, w, d, h, color) => {
      box(solid, x - w / 2, x + w / 2, G - 0.02, G + h, z - d / 2, z + d / 2, color);
      box(solid, x - w / 2 - 0.15, x + w / 2 + 0.15, G + h, G + h + 0.3, z - d / 2 - 0.15, z + d / 2 + 0.15, 0x8c9298);
      for (let y = 2.2; y < h - 1; y += 3.2) box(solid, x - w / 2 - 0.08, x + w / 2 + 0.08, G + y, G + y + 1.0, z - d / 2 - 0.08, z + d / 2 + 0.08, 0x66788a);
    };
    const tones = [0xc7c5bd, 0xb9bfc4, 0xd2cec4, 0xa9adb0, 0xbfb2a3];
    const pick = () => tones[Math.floor(r() * tones.length)];
    for (let z = -190; z <= 190; z += 34) block(road.x1 + 24 + r() * 12, z + r() * 8, 14 + r() * 12, 18 + r() * 10, 5 + r() * 8, pick());
    for (let z = -210; z <= 210; z += 52) block(road.x1 + 72 + r() * 20, z, 22 + r() * 14, 26 + r() * 14, 8 + r() * 10, pick());
    for (let x = west - 10; x < fence - 20; x += 38) {
      block(x + r() * 8, north - 34 - r() * 20, 20 + r() * 12, 18 + r() * 10, 5 + r() * 7, pick());
      block(x + r() * 8, south + 34 + r() * 20, 20 + r() * 12, 18 + r() * 10, 5 + r() * 7, pick());
    }
    for (let z = -110; z <= 110; z += 40) block(west - 30 - r() * 20, z, 18 + r() * 10, 24 + r() * 10, 5 + r() * 7, pick());
  }

  // ---------------------------------------------------------------- trees, shrubs, parked cars
  const r = rng(29);
  const dummyQ = new Quaternion(), up = new Vector3(0, 1, 0), scale = new Vector3();
  const scatter = (geometry, spots, colors) => {
    const mesh = instanced(new MeshLambertMaterial({ vertexColors: true }), spots.length, { geometry, cast: false, receive: false });
    spots.forEach((s, i) => {
      dummyQ.setFromAxisAngle(up, s.ry || 0);
      mesh.setMatrixAt(i, m4.compose(pos.set(s.x, s.y === undefined ? G : s.y, s.z), dummyQ, scale.setScalar(s.s || 1)));
      mesh.setColorAt(i, tint.setHex(colors[Math.floor(r() * colors.length)]));
    });
    commit(mesh, spots.length);
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    return mesh;
  };
  const clearOfGates = (z, pad) => openings.every(([a, b]) => z < a - pad || z > b + pad);
  const trees = [], shrubs = [];
  // planting strip: a tree every 5 m with shrubs between (at least 1.5 m tall: A)
  for (let z = yard.z0 + 2.5; z < yard.z1 - 1; z += 5) {
    const near = [-44, -22, 0, 19].some((p) => Math.abs(p - z) < 2);
    if (clearOfGates(z, 1.6) && !near) trees.push({ x: yard.x1 + 1.05, z, s: 0.72 + r() * 0.1, ry: r() * 6 });
    for (const dz of [1.6, 2.5, 3.4]) if (clearOfGates(z + dz, 0.8) && z + dz < yard.z1) shrubs.push({ x: yard.x1 + 1 + r() * 0.3, z: z + dz, s: 0.8 + r() * 0.4, ry: r() * 6 });
  }
  // the grass round the site
  for (let x = west + 3; x < E - 4; x += 6.5) {
    trees.push({ x: x + r() * 2, z: north + 4 + r() * 3, s: 0.9 + r() * 0.35, ry: r() * 6 });
    if (x > B.west + 4 && Math.abs(x - officeX) > 7) trees.push({ x, z: B.south + 9 + r() * 2, s: 0.8 + r() * 0.3, ry: r() * 6 });
    trees.push({ x: x + r() * 2, z: south - 2.5 - r(), s: 0.85 + r() * 0.3, ry: r() * 6 });
  }
  for (let z = north + 8; z < south - 6; z += 7) trees.push({ x: west + 2.5 + r() * 1.5, z, s: 0.9 + r() * 0.3, ry: r() * 6 });
  for (let x = offX0; x < offX1; x += 1.3) if (Math.abs(x - officeX) > 3.4) shrubs.push({ x, z: B.south + 0.75, s: 0.75 + r() * 0.2, ry: r() * 6 });
  for (let z = -200; z < 200; z += 11) trees.push({ x: road.x1 + 5 + r() * 2, z: z + r() * 3, s: 0.9 + r() * 0.4, ry: r() * 6 });
  const treeKit = new Kit();
  treeKit.cyl(0.13, 1.7, 0, 0.85, 0, 0x8a6f55, "y", 7, 0.09);
  treeKit.sphere(1.0, 0, 2.4, 0, 0xffffff, 9).sphere(0.7, 0.5, 2.05, 0.2, 0xe6e6e6, 8).sphere(0.68, -0.45, 2.2, -0.3, 0xf2f2f2, 8).sphere(0.62, 0.05, 3.2, 0.05, 0xffffff, 8);
  scatter(treeKit.geometry(), trees, [0x5d7f45, 0x6b8c4c, 0x54763f, 0x759250]);
  const shrubKit = new Kit();
  shrubKit.add(new SphereBufferGeometry(0.42, 8, 6), 0xffffff, 0, 0.26, 0, { sy: 0.75 });
  scatter(shrubKit.geometry(), shrubs, [0x4f7040, 0x617f47, 0x486b3b]);
  for (const t of trees) if (Math.abs(t.x - yard.x1 - 1) < 1) dark(t.x - 0.5, t.x + 0.9, t.z - 1.3, t.z + 0.2, G + 0.014);

  // parked cars: nose to the far end of the stall, a few stalls empty
  const car = new Kit();
  const side = (points, width, color) => { // an outline seen from the side, extruded across the car
    const shape = new Shape(points.map(([x, y]) => new Vector2(x, y)));
    const g = new ExtrudeBufferGeometry(shape, { depth: width, bevelEnabled: false });
    g.translate(0, 0, -width / 2);
    car.add(g, color);
  };
  side([[-2.2, 0.35], [2.2, 0.35], [2.25, 0.68], [2.05, 0.8], [1.0, 0.95], [-1.55, 0.98], [-2.18, 0.9], [-2.25, 0.55]], 1.78, 0xffffff); // body
  side([[-1.6, 0.98], [1.05, 0.95], [0.35, 1.4], [-0.8, 1.43]], 1.66, 0x1f2c36); // glazing
  side([[-0.85, 1.41], [0.38, 1.38], [0.25, 1.46], [-0.72, 1.48]], 1.6, 0xffffff); // roof
  for (const sz of [-0.835, 0.835]) car.box(0.09, 0.46, 0.012, -0.28, 1.18, sz, 0xffffff);
  for (const sx of [-1.38, 1.38]) for (const sz of [-0.82, 0.82]) car.cyl(0.34, 0.22, sx, 0.34, sz, 0x141414, "z", 14).cyl(0.2, 0.235, sx, 0.34, sz, 0x9aa0a4, "z", 10);
  for (const sz of [-0.6, 0.6]) { car.box(0.04, 0.12, 0.38, 2.23, 0.64, sz, 0xdfe4e8); car.box(0.04, 0.12, 0.38, -2.22, 0.76, sz, 0x8c1f1f); }
  const cars = [0, 1, 2, 4, 5, 8, 9].map((i) => ({ x: parking.x0 + 1.25 + i * 2.5, z: parking.z0 + 2.55, ry: Math.PI / 2 }));
  scatter(car.geometry(), cars, [0xf0f1f2, 0x2b2e33, 0x8f969c, 0x35507a, 0x7a2e2c, 0xb9bdc1]);
  for (const c of cars) { dark(c.x - 1.05, c.x + 1.15, c.z - 2.3, c.z + 2.1); colliders.push(aabb(c.x - 0.9, c.x + 0.9, c.z - 2.2, c.z + 2.2)); }

  // ---------------------------------------------------------------- merge
  still(solid.mesh(), group);
  still(trim.mesh(), shell);
  const overlay = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  still(new Mesh(marks.geometry(), new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, ...overlay })), group);
  still(new Mesh(shade.geometry(), new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.16, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })), group);
  const signMat = new MeshLambertMaterial({ map: letters.map, alphaTest: 0.35, emissive: 0x333333, emissiveMap: letters.map });
  still(signs.mesh(signMat), group);
  still(shellSigns.mesh(signMat), shell);
  still(flatSigns.mesh(new MeshLambertMaterial({ map: letters.map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })), group);

  // ---------------------------------------------------------------- sky: fades into the fog colour at the horizon
  const skyGeo = new SphereBufferGeometry(480, 24, 12);
  {
    const p = skyGeo.attributes.position, col = new Float32Array(p.count * 3), low = new Color(0xdfe3e8), high = new Color(0xa3c0e2), c = new Color();
    for (let i = 0; i < p.count; i++) {
      c.copy(low).lerp(high, Math.pow(Math.max(0, Math.min(1, p.getY(i) / 300)), 0.8));
      col.set([c.r, c.g, c.b], i * 3);
    }
    skyGeo.setAttribute("color", new BufferAttribute(col, 3));
  }
  const sky = new Mesh(skyGeo, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false, toneMapped: false }));
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  sky.matrixAutoUpdate = false;
  // It travels with the camera. (r124 computes the model-view matrix after this call.)
  sky.onBeforeRender = (renderer, scene, camera) => { sky.matrixWorld.copyPosition(camera.matrixWorld); };
  group.add(sky);
  group.matrixAutoUpdate = false;
  shell.matrixAutoUpdate = false;

  const forced = doors.map(() => null);
  return {
    group, shell, colliders, site,
    reach: { west: B.west - 30, east: road.x1 + 15, north: yard.z0 - 20, south: yard.z1 + 30 },
    // docked: true/false drives the lip, lamp and outer door of door i; null gives it back to the indoor door.
    setDock(i, docked) { forced[i] = docked; },
    // Per frame. indoorDoors: the hall's door panels, hidden while a truck stands there. Returns true if the picture changed.
    update(camera, isTop, indoorDoors) {
      let changed = false;
      const low = !isTop && camera.position.y < EAVES - 0.2;
      if (shell.visible !== low) { shell.visible = low; changed = true; }
      for (let i = 0; i < doors.length; i++) {
        const d = indoorDoors && indoorDoors[i];
        const docked = forced[i] !== null ? forced[i] : Boolean(d) && !d.visible;
        if (writeDock(i, docked)) changed = true;
      }
      return changed;
    },
  };
}
