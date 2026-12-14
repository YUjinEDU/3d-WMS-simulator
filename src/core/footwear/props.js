// Decorative warehouse equipment built from primitives. None of it comes from the dataset
// except the idea that pickers use trolleys (paper sec. 3.3) and levels 3-4 are served by forklifts.
import {
  BoxGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshPhongMaterial, MeshStandardMaterial,
} from "three";
import { cardboardTexture } from "./textures";

const mats = {};
const mat = (key, make) => mats[key] || (mats[key] = make());
const lambert = (color) => mat(`l${color}`, () => new MeshLambertMaterial({ color }));
const cardboard = (color) => mat(`c${color}`, () => new MeshLambertMaterial({ color, map: cardboardTexture() }));

function box(parent, w, h, d, x, y, z, material, shadow = true) {
  const m = new Mesh(new BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function cyl(parent, r, h, x, y, z, material, axis = "y", seg = 16) {
  const m = new Mesh(new CylinderGeometry(r, r, h, seg), material);
  m.position.set(x, y, z);
  if (axis === "x") m.rotation.z = Math.PI / 2;
  if (axis === "z") m.rotation.x = Math.PI / 2;
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

// Counterbalance forklift. Local forward = -z. forkHeight lifts the carriage.
export function makeForklift({ forkHeight = 0.1, load = false } = {}) {
  const g = new Group();
  const yellow = lambert(0xf2b400), dark = lambert(0x2b2b2b), grey = lambert(0x555b61), black = lambert(0x111111);
  box(g, 1.1, 0.75, 2.0, 0, 0.62, 0.1, yellow);               // chassis
  box(g, 1.12, 0.65, 0.45, 0, 0.75, 1.0, grey);               // counterweight
  box(g, 0.5, 0.35, 0.45, 0, 1.15, 0.45, black);              // seat
  box(g, 0.45, 0.5, 0.08, 0, 1.4, 0.7, black);                // backrest
  cyl(g, 0.17, 0.04, 0, 1.45, -0.15, black, "y");            // steering wheel
  [[-0.5, -0.45], [0.5, -0.45], [-0.5, 0.85], [0.5, 0.85]].forEach(([x, z]) => box(g, 0.06, 1.25, 0.06, x, 1.62, z, dark));
  box(g, 1.1, 0.05, 1.4, 0, 2.25, 0.2, dark);                 // overhead guard
  box(g, 0.25, 0.12, 0.25, 0, 2.33, 0.6, lambert(0xff8c00));  // beacon
  [[-0.42, -0.55], [0.42, -0.55], [-0.42, 0.75], [0.42, 0.75]].forEach(([x, z], i) =>
    cyl(g, i < 2 ? 0.3 : 0.25, 0.24, x + Math.sign(x) * 0.08, i < 2 ? 0.3 : 0.25, z, black, "x"));
  // mast
  [-0.35, 0.35].forEach((x) => box(g, 0.09, 2.6, 0.13, x, 1.4, -0.95, grey));
  box(g, 0.8, 0.08, 0.13, 0, 2.65, -0.95, grey);
  const carriage = new Group();
  carriage.position.set(0, forkHeight, 0);
  box(carriage, 0.9, 0.5, 0.06, 0, 0.3, -1.05, dark);
  [-0.25, 0.25].forEach((x) => box(carriage, 0.12, 0.05, 1.1, x, 0.05, -1.6, dark));
  if (load) {
    const p = makeWrappedPallet({ layers: 2 });
    p.position.set(0, 0.08, -1.6);
    carriage.add(p);
  }
  carriage.name = "carriage";
  g.add(carriage);
  return g;
}

// Order-picking trolley (paper: waves are limited to 27 items by trolley capacity).
export function makeTrolley({ boxes = 0, seed = 1 } = {}) {
  const g = new Group();
  const frame = lambert(0x9aa1a8), shelf = lambert(0x4d545b), black = lambert(0x161616);
  [[-0.48, -0.26], [0.48, -0.26], [-0.48, 0.26], [0.48, 0.26]].forEach(([x, z]) => {
    box(g, 0.03, 1.0, 0.03, x, 0.6, z, frame);
    cyl(g, 0.06, 0.04, x, 0.06, z, black, "x", 10);
  });
  [0.2, 0.55, 0.9].forEach((y) => box(g, 1.0, 0.02, 0.56, 0, y, 0, shelf));
  box(g, 0.03, 0.03, 0.56, 0.52, 1.05, 0, frame);              // handle
  [-0.26, 0.26].forEach((z) => box(g, 0.08, 0.03, 0.03, 0.5, 1.05, z, frame));
  let s = seed;
  const colours = [0xb58757, 0x2e2e2e, 0xd9792b, 0xc49a6c];
  for (let i = 0; i < boxes; i++) {
    s = (s * 48271) % 2147483647;
    const level = [0.2, 0.55, 0.9][Math.floor(i / 6) % 3];
    const k = i % 6;
    box(g, 0.36, 0.15, 0.25, -0.3 + (k % 3) * 0.3, level + 0.09 + Math.floor(k / 3) * 0.155, -0.13 + (Math.floor(k / 3) % 2) * 0.0, cardboard(colours[s % colours.length]));
  }
  return g;
}

export function makePallet() {
  const g = new Group();
  const wood = lambert(0xb48c5c), woodDark = lambert(0x8f6c43);
  for (let i = 0; i < 5; i++) box(g, 1.2, 0.022, 0.13, 0, 0.133, -0.43 + i * 0.215, wood);
  [-0.55, 0, 0.55].forEach((x) => box(g, 0.1, 0.078, 1.0, x, 0.083, 0, woodDark));
  [-0.43, 0, 0.43].forEach((z) => box(g, 1.2, 0.022, 0.13, 0, 0.033, z, wood));
  return g;
}

// pallet with stretch-wrapped large cartons (staging area for shipping)
export function makeWrappedPallet({ layers = 3, colour = 0xb88b58 } = {}) {
  const g = makePallet();
  const c = cardboard(colour);
  for (let l = 0; l < layers; l++) {
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      box(g, 0.58, 0.4, 0.48, -0.3 + i * 0.6, 0.144 + 0.2 + l * 0.41, -0.25 + j * 0.5, c);
    }
  }
  const wrap = mat("wrap", () => new MeshPhongMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, shininess: 90, depthWrite: false }));
  const w = box(g, 1.22, layers * 0.41 + 0.02, 1.02, 0, 0.144 + (layers * 0.41) / 2, 0, wrap, false);
  w.receiveShadow = false;
  return g;
}

export function makePackingTable() {
  const g = new Group();
  const top = lambert(0xc8b38e), steel = mat("brushed", () => new MeshStandardMaterial({ color: 0xaab8c1, roughness: 0.45, metalness: 0.3 })), black = lambert(0x1c1c1c);
  box(g, 1.8, 0.04, 0.8, 0, 0.9, 0, top);
  [[-0.85, -0.35], [0.85, -0.35], [-0.85, 0.35], [0.85, 0.35]].forEach(([x, z]) => box(g, 0.05, 0.9, 0.05, x, 0.45, z, steel));
  box(g, 1.7, 0.03, 0.7, 0, 0.25, 0, steel);
  box(g, 1.8, 0.04, 0.3, 0, 1.55, -0.25, steel);              // upper shelf
  [-0.85, 0.85].forEach((x) => box(g, 0.04, 0.7, 0.04, x, 1.25, -0.35, steel));
  box(g, 0.05, 0.3, 0.05, -0.45, 1.07, -0.2, black);          // monitor stand
  box(g, 0.55, 0.34, 0.03, -0.45, 1.3, -0.18, black);
  box(g, 0.5, 0.29, 0.005, -0.45, 1.3, -0.164, mat("screen", () => new MeshBasicMaterial({ color: 0x4f86c6 })), false);
  box(g, 0.3, 0.18, 0.25, 0.45, 1.01, -0.2, lambert(0xe8e8e8)); // label printer
  cyl(g, 0.12, 0.3, 0.6, 1.72, -0.25, lambert(0xd4b483), "x"); // tape roll on the shelf
  // Bench scale, printer feed, tape dispenser and flat packing blanks.
  box(g, 0.47, 0.05, 0.43, 0.1, 0.945, 0.15, steel);
  box(g, 0.2, 0.03, 0.01, 0.1, 0.945, 0.37, black);
  box(g, 0.2, 0.024, 0.02, 0.45, 1.03, -0.068, black);
  box(g, 0.15, 0.005, 0.11, 0.45, 1.02, -0.02, lambert(0xffffff));
  box(g, 0.24, 0.06, 0.13, 0.66, 0.95, 0.22, lambert(0x23647b));
  cyl(g, 0.074, 0.09, 0.70, 1.04, 0.22, lambert(0xd6aa59), "z");
  for (let i = 0; i < 9; i++) box(g, 0.82, 0.026, 0.53, -0.25, 0.285 + i * 0.03, 0, lambert(0xad8152));
  box(g, 0.38, 0.15, 0.38, 0.1, 1.045, 0.15, cardboard(0xb58757));
  box(g, 0.38, 0.15, 0.38, 0.1, 1.195, 0.15, cardboard(0x2e2e2e));
  return g;
}

export function makeFireStation() {
  const g = new Group();
  const red = lambert(0xc8102e);
  cyl(g, 0.08, 0.5, 0, 0.55, 0, red);
  cyl(g, 0.03, 0.08, 0, 0.84, 0, lambert(0x111111));
  box(g, 0.32, 0.32, 0.02, 0, 1.35, 0, red, false);
  box(g, 0.2, 0.2, 0.025, 0, 1.35, 0, lambert(0xffffff), false);
  return g;
}

export function makeBollard() {
  const g = new Group();
  cyl(g, 0.08, 1.0, 0, 0.5, 0, lambert(0xf2c200), "y", 12);
  cyl(g, 0.082, 0.12, 0, 0.75, 0, lambert(0x111111), "y", 12);
  return g;
}

export function makeBin(color = 0x2f6f4e) {
  const g = new Group();
  cyl(g, 0.3, 0.9, 0, 0.45, 0, lambert(color), "y", 18);
  return g;
}
