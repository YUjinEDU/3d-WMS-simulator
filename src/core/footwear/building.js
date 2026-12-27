// The building shell and everything around the racks.
// With the CAD extract (data/cad_layout.json) the hall walls, the three east dock doors and the depth
// of the south office strip come from the dataset drawing. Without it the shell is schematic, after
// the paper's Fig. 3: building much wider than the rack blocks, Shipping Bays A/B/C on
// the right-hand (+X) wall, rooms along the bottom (+Z) wall, open floor in the lower right, single
// I/O point in the centre (CC-08). Dimensions of the shell, columns, lights, props are illustrative.
import {
  BoxGeometry, CanvasTexture, CylinderGeometry, InstancedMesh, Matrix4, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  MeshPhongMaterial, MeshStandardMaterial, PlaneGeometry,
} from "three";
import { instancedBoxes, aabb } from "./util3d";
import { RACK_DEPTH } from "./layout";
import {
  concreteTexture, concreteRoughnessTexture, wallPanelTexture, dockDoorTexture, hazardTexture, signTexture,
} from "./textures";
import { doorSignMaps } from "./assets/line";
import {
  makeTrolley, makePackingTable, makeFireStation, makeBollard, makeBin,
} from "./props";
import { populateZones } from "./zones";
import { controlRoom } from "./controlRoom";

export const WALL_H = 10;

const lambert = (color, extra = {}) => new MeshLambertMaterial({ color, ...extra });

// Polished concrete in slabs with saw-cut joints: the hall's floor (6 m slabs) and the room's (src/core/room/roomScene.js).
export function concreteMaterial(rx, ry) {
  return new MeshStandardMaterial({
    color: 0xffffff,
    map: texClone(concreteTexture(), rx, ry),
    roughnessMap: texClone(concreteRoughnessTexture(), rx, ry),
    roughness: 0.68,
    metalness: 0.08,
  });
}

// Soft contact shading and pools of light in one floor-sized canvas (no extra lights or shadow passes): a dim veil over the
// floor B (x west..east, z north..south), cleared in a pool round every lamp, then a blurred shade under every rect [x, z, w, d].
export function bakeFloorShade(B, lamps, rects, { width = 1024, height = 2048, pool = 4.4 } = {}) {
  const BW = B.east - B.west, BD = B.south - B.north;
  const mask = document.createElement("canvas");
  mask.width = width;
  mask.height = height;
  const ctx = mask.getContext("2d");
  ctx.scale(mask.width / BW, mask.height / BD);
  ctx.translate(-B.west, -B.north);
  ctx.fillStyle = "#18263636";
  ctx.fillRect(B.west, B.north, BW, BD);
  ctx.globalCompositeOperation = "destination-out";
  for (const { x, z } of lamps) {
    const light = ctx.createRadialGradient(x, z, 0, x, z, pool);
    light.addColorStop(0, "#000e");
    light.addColorStop(1, "#0000");
    ctx.fillStyle = light;
    ctx.fillRect(x - pool, z - pool, pool * 2, pool * 2);
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.shadowBlur = 9;
  ctx.shadowColor = "#101e2aa0";
  ctx.fillStyle = "#101e2a55";
  for (const [x, z, w, d] of rects) ctx.fillRect(x, z, w, d);
  return { mask, ctx };
}

export function texClone(tex, rx, ry) {
  const t = tex.clone();
  t.needsUpdate = true;
  t.repeat.set(rx, ry);
  return t;
}

function place(parent, obj, x, y, z, ry = 0) {
  obj.position.set(x, y, z);
  obj.rotation.y = ry;
  parent.add(obj);
  return obj;
}

// double-sided readable sign board
function sign(parent, text, { x, y, z, ry = 0, w = 1.4, h = 0.5, bg, fg, hangTo = null }) {
  const m = new Mesh(new BoxGeometry(w, h, 0.05), new MeshBasicMaterial({ map: signTexture(text, { bg, fg }) }));
  m.position.set(x, y, z);
  m.rotation.y = ry;
  parent.add(m);
  if (hangTo) {
    const rod = lambert(0x555555);
    [-w / 3, w / 3].forEach((dx) => {
      const r = new Mesh(new BoxGeometry(0.02, hangTo - y - h / 2, 0.02), rod);
      const cx = Math.cos(ry) * dx, cz = -Math.sin(ry) * dx;
      r.position.set(x + cx, (hangTo + y + h / 2) / 2, z + cz);
      parent.add(r);
    });
  }
  return m;
}

// Batch opaque primitive props after placement. Keep the switchable roof,
// transparent surfaces and existing instances separate. mark: told where a mesh with userData.swap went.
function batchProps(group, ceiling, mark) {
  group.updateMatrixWorld(true);
  const batches = new Map();
  group.children.filter(child => child !== ceiling).forEach(child => child.traverse(mesh => {
    if (!mesh.isMesh || mesh.isInstancedMesh || mesh.material.transparent) return;
    const geo = mesh.geometry;
    const box = geo.type === "BoxGeometry";
    if (!box && geo.type !== "CylinderGeometry") return;
    const shape = box ? "box" : JSON.stringify(geo.parameters);
    const key = [shape, mesh.material.id, mesh.castShadow, mesh.receiveShadow].join("|");
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(mesh);
  }));
  batches.forEach(meshes => {
    if (meshes.length < 2) return;
    const first = meshes[0];
    const box = first.geometry.type === "BoxGeometry";
    const batch = new InstancedMesh(box ? new BoxGeometry() : first.geometry, first.material.clone(), meshes.length);
    batch.name = "static-prop-batch";
    batch.castShadow = first.castShadow;
    batch.receiveShadow = first.receiveShadow;
    batch.frustumCulled = false;
    meshes.forEach((mesh, i) => {
      const matrix = mesh.matrixWorld.clone();
      if (box) {
        const { width, height, depth } = mesh.geometry.parameters;
        matrix.multiply(new Matrix4().makeScale(width, height, depth));
      }
      batch.setMatrixAt(i, matrix);
      if (mesh.userData.swap) mark(batch, i, matrix);
      mesh.userData.batched = true;
      mesh.parent.remove(mesh);
    });
    group.add(batch);
  });
}

// floor: the floor model (sim/floorPlan.js): hall, doors and packing zone come from it, never computed here.
export function buildBuilding({ bounds, bays, io, aisleSigns, cad, floor: plan }) {
  const group = new Group();
  const ceiling = new Group(); // hidden when the camera is above the roof, so the overview stays clear
  group.add(ceiling);
  const colliders = [];

  // scene z = -plan y (north is -z)
  const B = plan.bounds;
  const BW = B.east - B.west, BD = B.south - B.north;
  const cx = (B.west + B.east) / 2, cz = (B.north + B.south) / 2;
  const H = WALL_H;

  // ---------- floor ----------
  const floorGeo = new PlaneGeometry(BW, BD);
  floorGeo.rotateX(-Math.PI / 2);
  const floor = new Mesh(floorGeo, concreteMaterial(BW / 6, BD / 6));
  floor.position.set(cx, 0, cz);
  floor.receiveShadow = true;
  group.add(floor);

  // Dock door Z centres from CAD (needed here so the east wall leaves real openings at Bays A/B/C)
  const doorZs = plan.doorZs.slice(); // a copy: the sim keeps doorZs as its own state

  // ---------- walls (north/south/west single-sided inward; east wall has real openings at Bays A/B/C) ----------
  const wallTex = wallPanelTexture();
  const walls = [
    { len: BW, x: cx, z: B.north, ry: 0 },
    { len: BW, x: cx, z: B.south, ry: Math.PI },
    { len: BD, x: B.west, z: cz, ry: Math.PI / 2 },
  ];
  walls.forEach((w) => {
    const wall = new Mesh(new PlaneGeometry(w.len, H), lambert(0xffffff, { map: texClone(wallTex, w.len / 4, H / 4) }));
    place(group, wall, w.x, H / 2, w.z, w.ry);
    wall.receiveShadow = true;
    const plinth = new Mesh(new PlaneGeometry(w.len, 1.0), lambert(0x8e9296));
    const nx = Math.sin(w.ry) * 0.02, nz = Math.cos(w.ry) * 0.02;
    place(group, plinth, w.x + nx, 0.5, w.z + nz, w.ry);
  });

  // East dock wall: solid 0.16 m panels between & above the 3.2 x 3.65 m dock doors so open bays show real trailers
  const eastPanels = [];
  const eastPlinths = [];
  const doorHalfW = 1.65;
  const doorTop = 3.70;
  let zCursor = B.north;
  for (const dz of doorZs) {
    const zStart = Math.max(zCursor, dz - doorHalfW);
    if (zStart - zCursor > 0.1) {
      const span = zStart - zCursor;
      const mz = (zCursor + zStart) / 2;
      eastPanels.push({ x: B.east + 0.015, y: H / 2, z: mz, sx: 0.05, sy: H, sz: span });
      eastPlinths.push({ x: B.east - 0.02, y: 0.5, z: mz, sx: 0.04, sy: 1.0, sz: span });
    }
    // Header panel above the open dock doorway
    eastPanels.push({ x: B.east + 0.015, y: (doorTop + H) / 2, z: dz, sx: 0.05, sy: H - doorTop, sz: doorHalfW * 2 });
    zCursor = dz + doorHalfW;
  }
  if (B.south - zCursor > 0.1) {
    const span = B.south - zCursor;
    const mz = (zCursor + B.south) / 2;
    eastPanels.push({ x: B.east + 0.015, y: H / 2, z: mz, sx: 0.05, sy: H, sz: span });
    eastPlinths.push({ x: B.east - 0.02, y: 0.5, z: mz, sx: 0.04, sy: 1.0, sz: span });
  }
  group.add(instancedBoxes(lambert(0xd6dadf), eastPanels, { cast: false, receive: true }));
  group.add(instancedBoxes(lambert(0x8e9296), eastPlinths, { cast: false, receive: true }));

  // The ground outside (yard, road, landscape) and the building seen from there are exterior.js.
  colliders.push(aabb(B.west - 1, B.west + 0.4, B.north - 1, B.south + 1), aabb(B.east - 0.4, B.east + 1, B.north - 1, B.south + 1),
    aabb(B.west - 1, B.east + 1, B.north - 1, B.north + 0.4), aabb(B.west - 1, B.east + 1, B.south - 0.4, B.south + 1));

  // ---------- roof, girders, purlins, sprinkler mains, high-bay lights ----------
  const roof = new Mesh(new PlaneGeometry(BW, BD), lambert(0xeef0f2, { map: texClone(wallTex, BW / 4, BD / 4) }));
  roof.rotation.x = Math.PI / 2; // faces down: invisible from above
  roof.position.set(cx, H, cz);
  ceiling.add(roof);
  const girders = [], purlins = [], pipes = [];
  for (let z = B.north + 3.8; z < B.south; z += 7.6) girders.push({ x: cx, y: H - 0.55, z, sx: BW, sy: 0.7, sz: 0.22 });
  for (let x = B.west + 1.25; x < B.east; x += 2.5) purlins.push({ x, y: H - 0.12, z: cz, sx: 0.1, sy: 0.2, sz: BD });
  for (let z = B.north + 1.9; z < B.south; z += 7.6) pipes.push({ x: cx, y: H - 1.25, z, sx: BW, sy: 0.1, sz: 0.1 });
  ceiling.add(instancedBoxes(new MeshStandardMaterial({ color: 0x76828d, roughness: 0.48, metalness: 0.35 }), girders, { cast: false }));
  ceiling.add(instancedBoxes(new MeshStandardMaterial({ color: 0x9aa3ab, roughness: 0.50, metalness: 0.30 }), purlins, { cast: false }));
  ceiling.add(instancedBoxes(new MeshStandardMaterial({ color: 0xb8222d, roughness: 0.40, metalness: 0.25 }), pipes, { cast: false }));

  const lamps = [];
  const aisleZs = [...new Set(aisleSigns.map((s) => s.z.toFixed(2)))].map(Number);
  aisleZs.forEach((z) => { for (let x = bounds.minX + 2; x < bounds.maxX; x += 6) lamps.push({ x, z }); });
  for (let x = bounds.maxX + 4; x < B.east - 2; x += 6) for (let z = B.north + 4; z < B.south - 2; z += 7) lamps.push({ x, z });
  for (let x = B.west + 4; x < bounds.maxX; x += 7) for (let z = bounds.maxZ + 3; z < B.south - 8; z += 6) lamps.push({ x, z });
  const lampY = 8.2;
  const housingGeo = new CylinderGeometry(0.32, 0.22, 0.25, 16);
  const lensGeo = new CylinderGeometry(0.21, 0.21, 0.02, 16);
  ceiling.add(instancedBoxes(lambert(0x5d646b), lamps.map((p) => ({ x: p.x, y: lampY + 0.12, z: p.z, sx: 1, sy: 1, sz: 1 })), { cast: false, geometry: housingGeo }));
  ceiling.add(instancedBoxes(new MeshBasicMaterial({ color: 0xfffbea }), lamps.map((p) => ({ x: p.x, y: lampY - 0.01, z: p.z, sx: 1, sy: 1, sz: 1 })), { cast: false, receive: false, geometry: lensGeo }));
  ceiling.add(instancedBoxes(lambert(0x444444), lamps.map((p) => ({ x: p.x, y: (lampY + H) / 2, z: p.z, sx: 0.02, sy: H - lampY, sz: 0.02 })), { cast: false }));

  // ---------- structural columns along the walls and in the open east area ----------
  const cols = [];
  for (let x = B.west + 7.6; x < B.east - 1; x += 7.6) { cols.push({ x, z: B.north + 0.25 }); cols.push({ x, z: B.south - 0.25 }); }
  for (let z = B.north + 7.6; z < B.south - 1; z += 7.6) {
    cols.push({ x: B.west + 0.25, z });
    if (doorZs.every(dz => Math.abs(z - dz) > 2.7)) cols.push({ x: B.east - 0.25, z });
  }
  const colX = bounds.maxX + 6;
  // In line with the racks: the trucks come out of the aisles between them.
  const zs = [...aisleZs].sort((a, b) => a - b), racks = zs.slice(1).map((z, i) => (z + zs[i]) / 2);
  const inLine = (z) => racks.reduce((a, b) => (Math.abs(b - z) < Math.abs(a - z) ? b : a));
  for (let z = B.north + 7.6; z < B.south - 9; z += 7.6) {
    if (Math.abs(z - io.z) > 6) cols.push({ x: colX, z: inLine(z), interior: true });
  }
  group.add(instancedBoxes(new MeshStandardMaterial({ color: 0x6b7986, roughness: 0.46, metalness: 0.38 }), cols.map((c) => ({ x: c.x, y: H / 2, z: c.z, sx: 0.4, sy: H, sz: 0.4 }))));
  group.add(instancedBoxes(lambert(0xffffff, { map: texClone(hazardTexture(), 1, 2) }), cols.map((c) => ({ x: c.x, y: 0.6, z: c.z, sx: 0.55, sy: 1.2, sz: 0.55 }))));
  cols.filter((c) => c.interior).forEach((c) => colliders.push(aabb(c.x - 0.4, c.x + 0.4, c.z - 0.4, c.z + 0.4)));
  cols.filter((c, i) => i % 3 === 0 && !c.interior).forEach((c) => {
    const inward = c.z === B.north + 0.25 ? 0.4 : c.z === B.south - 0.25 ? -0.4 : 0;
    const inX = c.x === B.west + 0.25 ? 0.4 : c.x === B.east - 0.25 ? -0.4 : 0;
    // Keep the centre of the office display wall clear.
    const officeColumn = c.z === B.south-.25 && Math.abs(c.x-(B.west+13.65))<2.5;
    place(group, makeFireStation(), officeColumn? B.west+17.69 : c.x + inX, 0, c.z + inward);
  });

  // ---------- floor markings ----------
  const lines = [], white = [], green = [];
  // What is not in packFlow "line" (gone), and what is only there (instead). Both stay in the same instanced batches as
  // everything else, so that the other flows cost no draw call more; setFlow shrinks the instances that are out.
  const swap = { props: [], colliders: [], white: [], instances: [] };
  const mark = (mesh, i, matrix, instead = false) => swap.instances.push({ mesh, i, matrix: matrix.clone(), instead });
  const markItems = (mesh, items) => items.forEach((it, i) => {
    if (!it.swap) return;
    const matrix = new Matrix4();
    mesh.getMatrixAt(i, matrix);
    mark(mesh, i, matrix, it.swap === "instead");
  });
  // yellow line along every rack face (keep-clear edge of the picking aisle)
  const rowsByZ = {};
  bays.filter((b) => b.minLevel === 1).forEach((b) => {
    const k = `${b.z.toFixed(2)}`;
    const r = rowsByZ[k] || (rowsByZ[k] = { x0: Infinity, x1: -Infinity, z: b.z, f: b.facing });
    r.x0 = Math.min(r.x0, b.x0); r.x1 = Math.max(r.x1, b.x1);
  });
  // double-faced racks: a keep-clear line on both faces
  Object.values(rowsByZ).forEach((r) => [-1, 1].forEach((f) =>
    lines.push({ x: (r.x0 + r.x1) / 2, y: 0.005, z: r.z + f * (RACK_DEPTH / 2 + 0.15), sx: r.x1 - r.x0, sy: 0.004, sz: 0.07 })));

  // ---------- I/O picking station (centre, CC-08) ----------
  const zone = plan.packing;
  const hz = lambert(0xffffff, { map: texClone(hazardTexture(), 12, 1) });
  const zx = (zone.x0 + zone.x1) / 2, zz = (zone.z0 + zone.z1) / 2, zw = zone.x1 - zone.x0, zd = zone.z1 - zone.z0;
  group.add(instancedBoxes(hz, [
    { x: zx, y: 0.006, z: zone.z0, sx: zw, sy: 0.004, sz: 0.15 },
    { x: zx, y: 0.006, z: zone.z1, sx: zw, sy: 0.004, sz: 0.15 },
    { x: zone.x0, y: 0.006, z: zz, sx: 0.15, sy: 0.004, sz: zd },
    { x: zone.x1, y: 0.006, z: zz, sx: 0.15, sy: 0.004, sz: zd },
  ], { cast: false }));
  // the I/O point itself
  group.add(instancedBoxes(lambert(0x138a8a), [{ x: io.x, y: 0.006, z: io.z, sx: 1.6, sy: 0.004, sz: 1.6 }], { cast: false }));
  // Packing stations (2 E-com + 2 B2B, up to 8 UI-adjustable) are placed dynamically by PackingStation.js
  // using src/core/footwear/assets/packing.js so their benches, tote queues, and pallets match live sim state.
  colliders.push(aabb(zone.x0 + 0.8, zone.x1 - 0.4, zone.z0 + 0.7, zone.z0 + 2.0));
  sign(group, "I/O  PICKING STATION", { x: zx, y: 4.6, z: zone.z0 - 0.2, w: 4.2, h: 0.8, bg: "#138a8a", hangTo: H - 0.6 });
  place(group, makeBin(0x2c5f8a), zone.x1 - 0.6, 0, zone.z0 + 0.6);

  // ---------- shipping bays A/B/C on the east wall + staging lanes ----------

  const doorMat = lambert(0xffffff, { map: dockDoorTexture() });
  const baySigns = [];
  doorZs.forEach((dz, k) => {
    const letter = "ABC"[k];
    const door = new Mesh(new PlaneGeometry(3.2, 3.4), doorMat);
    door.name = "dock-" + letter;
    place(group, door, B.east - 0.08, 1.7 + 0.25, dz, -Math.PI / 2);
    group.add(instancedBoxes(lambert(0x222222), [
      { x: B.east - 0.1, y: 2.0, z: dz - 1.75, sx: 0.12, sy: 3.9, sz: 0.25 },
      { x: B.east - 0.1, y: 2.0, z: dz + 1.75, sx: 0.12, sy: 3.9, sz: 0.25 },
      { x: B.east - 0.1, y: 3.85, z: dz, sx: 0.12, sy: 0.3, sz: 3.7 },
    ]));
    group.add(instancedBoxes(lambert(0x8d949a), [{ x: B.east - 1.3, y: 0.012, z: dz, sx: 2.2, sy: 0.02, sz: 2.4 }], { cast: false })); // leveller
    group.add(instancedBoxes(hz, [
      { x: B.east - 1.3, y: 0.006, z: dz - 1.35, sx: 2.4, sy: 0.004, sz: 0.2 },
      { x: B.east - 1.3, y: 0.006, z: dz + 1.35, sx: 2.4, sy: 0.004, sz: 0.2 },
    ], { cast: false }));
    baySigns.push(sign(group, `SHIPPING BAY ${letter}`, { x: B.east - 0.12, y: 4.6, z: dz, ry: -Math.PI / 2, w: 3.0, h: 0.6, bg: "#0d3b66" }));
    [-2.1, 2.1].forEach((o) => place(group, makeBollard(), B.east - 0.6, 0, dz + o));
    // staging: 2 lanes x 4 pallet positions per bay, outlined in white
    for (let lane = 0; lane < 2; lane++) for (let j = 0; j < 4; j++) {
      const px = B.east - 4.0 - j * 1.7, pz = dz + (lane - 0.5) * 1.6;
      (k ? swap.white : white).push({ x: px, y: 0.005, z: pz - 0.6, sx: 1.4, sy: 0.004, sz: 0.05 }, { x: px, y: 0.005, z: pz + 0.6, sx: 1.4, sy: 0.004, sz: 0.05 },
        { x: px - 0.7, y: 0.005, z: pz, sx: 0.05, sy: 0.004, sz: 1.2 }, { x: px + 0.7, y: 0.005, z: pz, sx: 0.05, sy: 0.004, sz: 1.2 });
      // Empty: the pallets here are the simulation's own (PackingGoods.js).
    }
  });
  sign(ceiling, "STAGING / SHIPPING", { x: B.east - 7, y: 6.4, z: doorZs[1], ry: -Math.PI / 2, w: 4.5, h: 0.8, bg: "#1f2933", hangTo: H - 0.6 });

  // ---------- offices along the south wall (rooms in Fig. 3) ----------
  const offDepth = cad && cad.offices ? cad.offices.y1 - cad.offices.y0 : 7.2; // CAD: south room strip
  const off = { x0: B.west + 0.3, x1: B.west + 27, z0: B.south - offDepth, z1: B.south - 0.3, h: 3.3 };
  const ow = off.x1 - off.x0, od = off.z1 - off.z0, ox = (off.x0 + off.x1) / 2, oz = (off.z0 + off.z1) / 2;
  const whiteWall = lambert(0xf1efe9), trim = lambert(0x9da5ad);
  group.add(instancedBoxes(whiteWall, [
    { x: ox, y: 0.5, z: off.z0, sx: ow, sy: 1.0, sz: 0.15 },             // front wall, below the windows
    { x: ox, y: off.h - 0.45, z: off.z0, sx: ow, sy: 0.9, sz: 0.15 },    // above the windows
    { x: off.x1, y: off.h / 2, z: oz, sx: 0.15, sy: off.h, sz: od },     // east end wall
    { x: off.x0 + ow / 3, y: off.h / 2, z: oz, sx: 0.1, sy: off.h, sz: od }, // partitions
    { x: off.x0 + (2 * ow) / 3, y: off.h / 2, z: oz, sx: 0.1, sy: off.h, sz: od },
  ]));
  group.add(instancedBoxes(lambert(0x5f6870), [{ x: ox, y: off.h + 0.06, z: oz, sx: ow + 0.3, sy: 0.12, sz: od + 0.3 }]));
  const glass = new MeshPhongMaterial({ color: 0x9cc3e0, transparent: true, opacity: 0.35, shininess: 100, side: DoubleSide, depthWrite: false });
  const g = new Mesh(new BoxGeometry(ow, 1.4, 0.04), glass);
  g.position.set(ox, 1.7, off.z0);
  group.add(g);
  const mullions = [];
  for (let x = off.x0 + 1.5; x < off.x1; x += 1.5) mullions.push({ x, y: 1.7, z: off.z0, sx: 0.06, sy: 1.4, sz: 0.08 });
  group.add(instancedBoxes(trim, mullions));
  const doors = [off.x0 + ow / 6, off.x0 + ow / 2, off.x0 + (5 * ow) / 6];
  group.add(instancedBoxes(lambert(0x5b6670), doors.map((x) => ({ x, y: 1.05, z: off.z0 - 0.04, sx: 1.0, sy: 2.1, sz: 0.06 }))));
  // desks visible through the windows
  const desks = [], screens = [];
  const officeView = controlRoom(group,off);
  doors.filter(dx=>dx!==doors[1]).forEach((dx) => [-2.6, 2.6].forEach((o) => {
    desks.push({ x: dx + o, y: 0.74, z: oz + 0.8, sx: 1.6, sy: 0.04, sz: 0.8 });
    screens.push({ x: dx + o, y: 1.05, z: oz + 1.05, sx: 0.55, sy: 0.33, sz: 0.03 });
  }));
  group.add(instancedBoxes(lambert(0xb9a789), desks));
  group.add(instancedBoxes(lambert(0x1c1c1c), screens));
  sign(group, "OFFICE", { x: doors[1], y: 2.75, z: off.z0 - 0.1, w: 1.6, h: 0.45, bg: "#0d3b66" });
  colliders.push(aabb(off.x0 - 0.2, off.x1 + 0.2, off.z0 - 0.2, off.z1 + 0.5));
  // pedestrian walkway in front of the offices with a guard rail
  green.push({ x: ox + 3, y: 0.005, z: off.z0 - 1.1, sx: ow + 6, sy: 0.004, sz: 1.5 });
  white.push({ x: ox + 3, y: 0.006, z: off.z0 - 1.85, sx: ow + 6, sy: 0.004, sz: 0.08 });
  const rail = [];
  for (let x = off.x0 + 2; x < off.x1 + 6; x += 2) {
    if (doors.some((d) => Math.abs(d - x) < 1.2)) continue;
    rail.push({ x, y: 0.55, z: off.z0 - 2.0, sx: 0.08, sy: 1.1, sz: 0.08 });
  }
  rail.push({ x: ox + 3, y: 1.05, z: off.z0 - 2.0, sx: ow + 6, sy: 0.08, sz: 0.08 });
  group.add(instancedBoxes(lambert(0xf2c200), rail));
  [off.x0 + 3, off.x1 - 2].forEach((x) => place(group, makeBin(x > ox ? 0x2f6f4e : 0x6b7075), x, 0, off.z0 - 2.6));

  // personnel exits with illuminated EXIT signs
  const exits = [
    { x: B.west + 0.06, z: cz, ry: Math.PI / 2 },
    { x: off.x1 + 6, z: B.south - 0.06, ry: Math.PI },
  ];
  exits.forEach((e) => {
    const d = new Mesh(new PlaneGeometry(1.1, 2.2), lambert(0x4c5a66));
    place(group, d, e.x, 1.1, e.z, e.ry);
    const s = new Mesh(new PlaneGeometry(0.7, 0.25), new MeshBasicMaterial({ map: signTexture("EXIT", { bg: "#0b8a3e", font: "bold 130px Arial" }) }));
    const nx = Math.sin(e.ry) * 0.02, nz = Math.cos(e.ry) * 0.02;
    place(group, s, e.x + nx, 2.5, e.z + nz, e.ry);
  });

  // Empty trolley parking in the open floor south of the packing station, clear of the corridor and of who waits beside it.
  const parkZ = (zone.z1 + off.z0) / 2;
  for (let row = 0; row < 2; row++) {
    const z = parkZ + row * 3.5;
    for (let i = 3; i < 10; i++) {
      const x = zone.x0 + 1 + i * 1.1;
      white.push({ x: x - 0.55, y: 0.005, z, sx: 0.06, sy: 0.004, sz: 1.8 });
      if ((row + i) % 4 === 0) continue;
      place(group, makeTrolley(), x, 0, z, Math.PI / 2);
      colliders.push(aabb(x - 0.3, x + 0.3, z - 0.55, z + 0.55));
    }
    lines.push({ x: zone.x0 + 7.6, y: 0.005, z: z + 0.9, sx: 7.7, sy: 0.004, sz: 0.09 });
  }

  // Illustrative pedestrian lane and crossing between offices and dispatch.
  const laneX = B.east - 4;
  const startZ = doorZs[2] + 4;
  const endZ = off.z0 - 1.1;
  green.push({ x: (off.x1 + 6 + laneX) / 2, y: 0.005, z: endZ, sx: laneX - off.x1 - 6, sy: 0.004, sz: 1.5 },
    { x: laneX, y: 0.005, z: (startZ + endZ) / 2, sx: 1.5, sy: 0.004, sz: endZ - startZ });
  for (let x = bounds.maxX + 1; x < colX - 1; x += 0.55)
    white.push({ x, y: 0.01, z: endZ, sx: 0.28, sy: 0.004, sz: 1.45 });

  populateZones({ group, ceiling, colliders, bounds, B, io, zone, doorZs, off, colX, lines, white, green, sign, wallH: H, swap, markItems });
  white.push(...swap.white.map((it) => ({ ...it, swap: "gone" })));

  for (const [material, items] of [[lambert(0xf2c200), lines], [lambert(0xf4f4f4), white]]) {
    const mesh = instancedBoxes(material, items, { cast: false });
    markItems(mesh, items);
    group.add(mesh);
  }
  group.add(instancedBoxes(lambert(0x2e8b57), green, { cast: false }));
  colliders.push(...swap.colliders);

  // ---------- aisle signs hanging at both ends of each picking aisle ----------
  aisleSigns.forEach((s) =>
    sign(ceiling, s.text, { x: s.x, y: 5.6, z: s.z, ry: Math.PI / 2, w: 1.5, h: 0.55, bg: "#f2c200", fg: "#111111", hangTo: H - 0.6 }));

  // Soft contact shading and pools of light in one floor-sized texture.
  // Bake once, without hundreds of additional lights or shadow passes.
  const { mask, ctx } = bakeFloorShade(B, lamps, bays.map((b) => [b.x0, b.z - 0.76, b.x1 - b.x0, 1.52]));
  const under = document.createElement("canvas"); // without the contact shades, to redraw them for another flow
  under.width = mask.width; under.height = mask.height;
  under.getContext("2d").drawImage(mask, 0, 0);
  const contacts = (boxes) => { for (const c of boxes) ctx.fillRect(c.minX, c.minZ, c.maxX - c.minX, c.maxZ - c.minZ); };
  contacts(colliders);
  const shadeMap = new CanvasTexture(mask);
  const shade = new Mesh(floorGeo, new MeshBasicMaterial({ map: shadeMap, transparent: true, depthWrite: false }));
  shade.position.set(cx, 0.002, cz);
  group.add(shade);
  const swapMeshes = [];
  swap.props.forEach((prop) => prop.traverse((o) => { if (o.isMesh) { o.userData.swap = true; swapMeshes.push(o); } }));
  batchProps(group, ceiling, mark);
  const alone = swapMeshes.filter((o) => !o.userData.batched); // of a kind no batch was made of

  // packFlow "line" (PackingLine.js): the props that stand on its ways go, and the dock signs name what each door does.
  let flow = "";
  const signMaps = baySigns.map((m) => m.material.map);
  const gone = swap.colliders.map((c) => ({ ...c }));
  const none = new Matrix4().makeScale(0, 0, 0);
  const showSwap = (line) => {
    for (const s of swap.instances) {
      s.mesh.setMatrixAt(s.i, s.instead === line ? s.matrix : none);
      s.mesh.instanceMatrix.needsUpdate = true;
    }
    for (const o of alone) o.visible = !line;
  };
  showSwap(false);
  const setFlow = (next) => {
    if (next === flow) return;
    flow = next;
    const line = flow === "line";
    showSwap(line);
    baySigns.forEach((m, i) => { m.material.map = line ? doorSignMaps()[i] : signMaps[i]; });
    // Walk mode keeps the same boxes: the ones that are gone are moved out of the world.
    swap.colliders.forEach((c, i) => Object.assign(c, line ? { minX: 1e9, maxX: 1e9, minZ: 1e9, maxZ: 1e9 } : gone[i]));
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.shadowColor = "transparent";
    ctx.clearRect(0, 0, mask.width, mask.height);
    ctx.drawImage(under, 0, 0);
    ctx.restore();
    contacts(colliders.filter((c) => c.minX < 1e8));
    shadeMap.needsUpdate = true;
  };
  return { group, ceiling, colliders, bounds: B, zone, doorZs, office: off, officeView, setFlow };
}
