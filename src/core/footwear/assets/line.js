// Fixed equipment of the packing flow "line" (docs/sim/packing-line.md): take-away conveyor, build area, turntable wrapper,
// stock of empties, floor lanes at doors B and C. ILLUSTRATIVE like the rest of the packing area (the CAD has none).
// Positions come from the sim state that is handed in; only the furniture's own shape is decided here.
import { CanvasTexture, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneBufferGeometry, RepeatWrapping } from "three";
import { signTexture } from "../textures";
import { C, Kit, QuadKit, labelAtlas, atlasMaterial } from "./kit";
import { t } from "../../words";

export const TURNTABLE_H = 0.06, TURNTABLE_R = 0.64;
const MAST_X = 0.72; // m east of the column
export const PALLET11 = { w: 1.1, top: 0.144 }; // the T11 pallet (1.1 x 1.1 m) of the engine

// Planks of a 1.1 x 1.1 m pallet into a Kit, fork openings along x.
export function pallet11Parts(k, y = 0) {
  for (let i = 0; i < 5; i++) k.box(PALLET11.w, 0.022, 0.15, 0, y + 0.133, -0.475 + i * 0.2375, C.wood);
  for (const z of [-0.5, 0, 0.5]) {
    for (const x of [-0.5, 0, 0.5]) k.box(0.1, 0.078, 0.1, x, y + 0.083, z, C.woodDark);
    k.box(PALLET11.w, 0.022, 0.1, 0, y + 0.033, z, C.wood);
  }
  return k;
}

// Rollers seen from above: one scrolled texture instead of hundreds of turning cylinders.
const ROLLER_PITCH = 0.11;
function rollerTexture() {
  const c = document.createElement("canvas");
  c.width = 32; c.height = 4;
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 32, 0);
  grad.addColorStop(0, "#353b40"); grad.addColorStop(0.18, "#8c979f"); grad.addColorStop(0.48, "#e6ecf0");
  grad.addColorStop(0.75, "#8c979f"); grad.addColorStop(0.86, "#353b40"); grad.addColorStop(1, "#23272b");
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 4);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

// belt: sim.line.belt {x0, x1, z, width, y}. Returns {group, scroll(metres run)}.
export function makeConveyor(belt) {
  const { x0, x1, z, width, y } = belt, len = x1 - x0, mid = (x0 + x1) / 2, hw = width / 2;
  const group = new Group(), k = new Kit();
  for (const s of [-1, 1]) {
    const sz = z + s * (hw + 0.015);
    k.box(len, 0.09, 0.03, mid, y - 0.045, sz, C.blue);                          // side channels
    k.box(len - 0.1, 0.025, 0.012, mid, y + 0.07, sz + s * 0.004, C.galv);       // side guards
    for (let x = x0 + 0.2; x < x1; x += 1.0) k.box(0.02, 0.085, 0.012, x, y + 0.035, sz + s * 0.01, C.galvDark);
  }
  const bays = Math.max(1, Math.round((len - 0.3) / 1.6));
  for (let i = 0; i <= bays; i++) { // legs with feet and a tie
    const x = x0 + 0.15 + i * (len - 0.3) / bays;
    for (const s of [-1, 1]) {
      k.box(0.05, y - 0.09, 0.05, x, (y - 0.09) / 2, z + s * (hw - 0.04), C.galvDark);
      k.box(0.11, 0.012, 0.11, x, 0.006, z + s * (hw - 0.04), C.charcoal);
    }
    k.box(0.035, 0.035, width - 0.08, x, 0.22, z, C.galvDark);
  }
  k.box(len, 0.03, width - 0.04, mid, y - 0.085, z, C.charcoal);                 // pan under the rollers
  // drive: gear motor under the west end
  k.box(0.34, 0.22, 0.26, x0 + 0.55, y - 0.22, z, C.green);
  k.cyl(0.1, 0.24, x0 + 0.82, y - 0.22, z, C.charcoal, "x", 14);
  k.box(0.08, 0.34, 0.03, x0 + 0.45, y - 0.12, z + hw - 0.02, C.yellow);         // chain guard
  // end stop
  k.box(0.035, 0.17, width + 0.04, x1 + 0.018, y + 0.045, z, C.galvDark);
  k.box(0.012, 0.11, width - 0.1, x1 - 0.004, y + 0.055, z, C.rubber);
  // emergency stops on the south side, at both ends
  for (const x of [x0 + 0.2, x1 - 0.55]) {
    k.box(0.12, 0.13, 0.07, x, y - 0.04, z + hw + 0.065, C.yellow);
    k.cyl(0.035, 0.05, x, y - 0.035, z + hw + 0.12, C.red, "z", 14);
  }
  // scanner and label printer on a post beside the end of the line
  const px = x1 - 0.28, pz = z + hw + 0.17;
  k.box(0.05, 1.42, 0.05, px, 0.71, pz, C.charcoal);
  k.box(0.22, 0.012, 0.22, px, 0.006, pz, C.charcoal);
  k.box(0.04, 0.04, 0.34, px, 1.4, pz - 0.15, C.charcoal);                        // arm over the line
  k.box(0.11, 0.07, 0.09, px, 1.36, pz - 0.32, C.black);                          // fixed scanner
  k.box(0.06, 0.008, 0.02, px, 1.322, pz - 0.32, 0xff2a1f);
  k.box(0.34, 0.025, 0.24, px, 0.93, pz + 0.04, C.galv);
  k.box(0.22, 0.15, 0.2, px, 1.02, pz + 0.04, 0xe8e8e8);                          // label printer
  k.box(0.09, 0.003, 0.05, px - 0.13, 1.01, pz + 0.04, C.paper);
  k.box(0.02, 0.18, 0.26, px - 0.01, 1.25, pz + 0.01, C.black);                   // screen, read from the west
  k.box(0.006, 0.15, 0.22, px - 0.024, 1.25, pz + 0.01, C.screen);
  group.add(k.mesh(undefined, { cast: false }));

  const tex = rollerTexture();
  tex.repeat.set(len / ROLLER_PITCH, 1);
  const bedGeo = new PlaneBufferGeometry(len, width);
  bedGeo.rotateX(-Math.PI / 2);
  const bed = new Mesh(bedGeo, new MeshLambertMaterial({ map: tex }));
  bed.position.set(mid, y - 0.004, z);
  bed.receiveShadow = true;
  group.add(bed);
  return { group, scroll(travel) { tex.offset.x = -((travel / ROLLER_PITCH) % 1); } };
}

// Outline of a floor box, painted.
function paint(k, x, z, w, d, color, t = 0.05, y = 0.006) {
  for (const s of [-1, 1]) {
    k.box(w + t, 0.004, t, x, y, z + s * d / 2, color);
    k.box(t, 0.004, d, x + s * w / 2, y, z, color);
  }
}

// A floor decal read by who looks east.
const decal = (q, atlas, i, x, z, w, d) => q.quad(w, d, x, 0.009, z, atlas.rect(i), { rx: -Math.PI / 2, rz: -Math.PI / 2 });

// The build area: marked places, the turntable wrapper of the two pallet places, empties, signs. line: sim.line.
// Returns {group, carriage: the film roll on the mast, colliders}.
export function makeBuildArea(line, wallH) {
  const group = new Group(), k = new Kit(), flat = new Kit();
  const cages = line.places.filter((p) => p.kind === "CAGE"), pallets = line.places.filter((p) => p.kind === "PALLET");
  const colX = line.places[0].x, colliders = [];
  for (const p of line.places) {
    if (p.kind === "CAGE") paint(flat, p.x, p.z, 0.9, 0.94, C.yellow);
    else {
      k.cyl(TURNTABLE_R, TURNTABLE_H - 0.015, p.x, (TURNTABLE_H - 0.015) / 2, p.z, C.charcoal, "y", 32);
      k.cyl(TURNTABLE_R - 0.05, 0.015, p.x, TURNTABLE_H - 0.0075, p.z, C.galvDark, "y", 32);
      colliders.push({ minX: p.x - 0.6, maxX: p.x + 0.6, minZ: p.z - 0.6, maxZ: p.z + 0.6 });
    }
  }
  for (const p of cages) colliders.push({ minX: p.x - 0.4, maxX: p.x + 0.4, minZ: p.z - 0.42, maxZ: p.z + 0.42 });
  // One mast serves both turntables. It stands east of the column in the 0.2 m between the two ways of the pallet jack
  // (the builder walks past the west side).
  const mx = colX + MAST_X, mz = (pallets[0].z + pallets[1].z) / 2;
  k.box(0.16, 2.15, 0.14, mx, 1.075, mz, C.yellow);
  k.box(0.3, 0.03, 0.18, mx, 0.015, mz, C.grey);
  k.box(0.07, 0.3, 0.14, mx + 0.115, 1.3, mz, C.charcoal);                        // control box
  k.box(0.012, 0.05, 0.04, mx + 0.156, 1.37, mz - 0.03, 0x28c76f);
  k.cyl(0.025, 0.03, mx + 0.164, 1.24, mz, C.red, "x", 12);
  k.cyl(0.05, 0.09, mx, 2.2, mz, C.amber, "y", 12);                               // warning lamp
  const ck = new Kit();
  ck.box(0.08, 0.16, 0.12, -0.12, 0, 0, C.charcoal);
  ck.cyl(0.055, 0.42, -0.2, 0, 0, 0xdce6ee, "y", 14);                             // film roll
  const carriage = ck.mesh(undefined, { cast: false });
  carriage.position.set(mx, 0.35, mz);
  group.add(carriage);
  colliders.push({ minX: mx - 0.1, maxX: mx + 0.15, minZ: mz - 0.08, maxZ: mz + 0.08 });
  colliders.push({ minX: line.belt.x1 - 0.42, maxX: line.belt.x1 - 0.14, minZ: line.belt.z + 0.35, maxZ: line.belt.z + 0.62 }); // scanner post

  // Stock of empty pallets and folded cages: by the end of the line, on floor no truck, trolley or person crosses.
  const sx = colX - 3.35, sz = 5.2; // clear of the benches (6 at most) and of the forklifts' cross aisle (z 3)
  for (let i = 0; i < 6; i++) pallet11Parts(shift(k, sx, sz), i * 0.146);
  for (let i = 0; i < 4; i++) { // folded: the two sides swung in against the back
    const x = sx + 0.75 + i * 0.17;
    k.box(0.04, 0.03, 0.72, x, 0.14, sz, C.galvDark);
    for (const s of [-1, 1]) {
      k.box(0.03, 1.6, 0.03, x, 0.98, sz + s * 0.345, C.galv);
      k.cyl(0.05, 0.04, x, 0.06, sz + s * 0.3, C.rubber, "x", 10);
      k.box(0.03, 0.09, 0.03, x, 0.12, sz + s * 0.3, C.galvDark);
    }
    for (let y = 0.3; y < 1.75; y += 0.13) k.box(0.008, 0.008, 0.69, x, y, sz, C.galv);
    for (let z = -0.25; z < 0.3; z += 0.1) k.box(0.008, 1.55, 0.008, x, 0.98, sz + z, C.galv);
  }
  paint(flat, sx + 0.37, sz, 2.0, 1.1, 0xf4f4f4);
  colliders.push({ minX: sx - 0.58, maxX: sx + 1.32, minZ: sz - 0.55, maxZ: sz + 0.55 });

  group.add(k.mesh(undefined, { cast: false }));
  group.add(flat.mesh(undefined, { cast: false }));

  const texts = [
    { text: t("sign.parcel.c1"), bg: "#0e6b60", fg: "#ffffff" }, { text: t("sign.parcel.c2"), bg: "#0e6b60", fg: "#ffffff" },
    { text: t("sign.store.p1"), bg: "#8a4a12", fg: "#ffffff" }, { text: t("sign.store.p2"), bg: "#8a4a12", fg: "#ffffff" },
    { text: t("sign.empty") }, { text: t("fv.workstation"), bg: "#1f2933", fg: "#ffffff" },
  ];
  const atlas = labelAtlas(texts, { cols: 3, font: 'bold 46px "Pretendard Variable", sans-serif' }), q = new QuadKit();
  line.places.forEach((p, i) => decal(q, atlas, i, colX + 1.15, p.z, 0.62, 0.23));
  decal(q, atlas, 4, sx - 0.8, sz, 1.0, 0.32);
  // hanging board over the column, both faces
  const boardZ = (cages[0].z + pallets[1].z) / 2;
  for (const [ry, dx] of [[-Math.PI / 2, -0.012], [Math.PI / 2, 0.012]]) q.quad(2.0, 0.72, colX + dx, 3.5, boardZ, atlas.rect(5), { ry });
  group.add(q.mesh(atlasMaterial(atlas.texture, { transparent: false }), { cast: false, receive: false }));
  const rods = new Kit();
  for (const s of [-0.8, 0.8]) rods.box(0.02, wallH - 0.6 - 3.86, 0.02, colX, (wallH - 0.6 + 3.86) / 2, boardZ + s, C.grey);
  group.add(rods.mesh(undefined, { cast: false }));
  return { group, carriage, colliders };
}

// A Kit seen from another origin (pallet11Parts builds about x = 0, z = 0).
function shift(k, x, z) {
  return { box: (w, h, d, bx, by, bz, color) => k.box(w, h, d, x + bx, by, z + bz, color) };
}

// The marked floor lanes in front of doors B and C. lanes: sim.line.lanes.
export function makeLanes(lanes) {
  const group = new Group(), k = new Kit(), texts = [], q = [];
  for (const bay of ["B", "C"]) {
    const tone = bay === "B" ? C.orange : 0x1fa08f;
    for (const side of [-1, 1]) {
      const spots = lanes[bay].filter((s) => s.side === side);
      const xs = spots.map((s) => s.x), x0 = Math.min(...xs) - 0.6, x1 = Math.max(...xs) + 0.6, z = spots[0].z;
      paint(k, (x0 + x1) / 2, z, x1 - x0, 1.3, tone, 0.07);
      const w = Math.min(1.14, Math.abs(spots[1].x - spots[0].x) - 0.08); // cages stand closer than pallets
      for (const s of spots) paint(k, s.x, s.z, w, 1.16, 0xf4f4f4, 0.025, 0.0055);
      q.push({ x: x0 - 0.32, z });
      texts.push({ text: (bay === "B" ? t("sign.store") : t("sign.parcel")) + bay + (side < 0 ? "-1" : "-2"), bg: bay === "B" ? "#8a4a12" : "#0e6b60", fg: "#ffffff" });
    }
  }
  group.add(k.mesh(undefined, { cast: false }));
  const atlas = labelAtlas(texts, { cols: 2, font: 'bold 52px "Pretendard Variable", sans-serif' }), quads = new QuadKit();
  q.forEach((p, i) => decal(quads, atlas, i, p.x, p.z, 0.95, 0.36));
  group.add(quads.mesh(atlasMaterial(atlas.texture), { cast: false, receive: false }));
  return group;
}

// Door sign textures by role (the sign boards are the building's).
let roleSigns = null;
export const doorSignMaps = () => roleSigns || (roleSigns = [t("sign.door.in"), t("sign.door.store"), t("sign.door.parcel")].map((t) => signTexture(t, { bg: "#0d3b66" })));

export const filmMaterial = () => new MeshLambertMaterial({ color: 0xe8f0f6, transparent: true, opacity: 0.5, depthWrite: false });
export const strapMaterial = () => new MeshBasicMaterial({ color: 0xffffff });
