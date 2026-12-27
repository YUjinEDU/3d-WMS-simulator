// Packing stations (Phase 6C/6D). ALL ILLUSTRATIVE: the CAD has no packing area. Steps follow
// docs/dc-process-research.md sec. 5: scan/verify -> choose carton -> dunnage -> label -> manifest/weight -> seal.
// Two types: e-commerce (single pairs: polybag / small box, void fill, parcel chute to an outgoing tote)
// and B2B store replenishment (6 shoe boxes per shipping carton, packing list, carton label, pallet beside).
// Local frame: bench along x, packer stands at +z facing -z (packerAnchor), tote queue rack on -x side.
import { Group, MeshLambertMaterial } from "three";
import { cardboardTexture } from "../textures";
import { C, Kit, instanced, setInstance, commit, rng } from "./kit";
import { SHELF } from "../../sim/shelfLayout";
import { makePalletBuild, palletParts } from "./outbound";

const TOTE = { w: 0.6, d: 0.4, h: 0.24 };

// Incoming tote queue rack: 2-level gravity flow rack sloping towards the packer, totes instanced.
// Shared by both stations; local front (pick end) at +z.
function toteQueueRack(totesMat, { levels = 2, perLevel = 3, seed = 4 } = {}) {
  const group = new Group();
  const k = new Kit();
  const len = perLevel * (TOTE.d + 0.03) + 0.1;
  const ys = [0.55, 1.05].slice(0, levels);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.04, 1.4, 0.04, sx * 0.34, 0.7, sz * len / 2, C.blue);
  ys.forEach((y) => {
    for (const sx of [-1, 1]) k.box(0.04, 0.05, len, sx * 0.32, y, 0, C.blue, { rx: 0.08 });
    for (let i = 0; i < len / 0.08; i++) k.cyl(0.018, 0.62, 0, y + 0.01 - (i * 0.08 - len / 2) * 0.08, -len / 2 + i * 0.08, C.galv, "x", 8);
  });
  group.add(k.mesh());
  const totes = instanced(totesMat, levels * perLevel);
  group.add(totes);
  const colors = [0x2c5f8a, 0x2c5f8a, 0x3d7a4a, 0x2c5f8a, 0xc0392b, 0x2c5f8a];
  const slot = (i) => {
    const lvl = Math.floor(i / perLevel), j = i % perLevel;
    const z = len / 2 - 0.05 - (j + 0.5) * (TOTE.d + 0.03);
    return { x: 0, y: ys[lvl] + 0.03 + TOTE.h / 2 - (z - 0) * 0.08, z };
  };
  let n = 0;
  return {
    group, capacity: levels * perLevel,
    setCount(c) {
      n = Math.max(0, Math.min(levels * perLevel, c | 0));
      for (let i = 0; i < n; i++) { const s = slot(i); setInstance(totes, i, s.x, s.y, s.z, TOTE.w, TOTE.h, TOTE.d, colors[i % colors.length], 0); }
      commit(totes, n);
    },
    get count() { return n; },
  };
}

// The parts of a bench, shared with the visitor's own room (src/core/room/roomBench.js). Local frame: bench along x, its back at -z
// (d 0.8 m: the tools stand 0.25 m in front of the back), the packer at +z.
export function monitor(k, x) {
  k.box(0.05, 0.28, 0.05, x, 1.06, -0.25, C.black);
  k.box(0.5, 0.3, 0.03, x, 1.25, -0.24, C.black);
  k.box(0.46, 0.26, 0.005, x, 1.25, -0.224, C.screen);
}
export function scanner(k, x) {
  k.box(0.1, 0.15, 0.08, x, 0.98, -0.25, C.black);                          // scanner cradle
  k.box(0.06, 0.04, 0.16, x, 1.08, -0.22, C.yellow, { rx: 0.4 });          // handheld scanner
}
export function labelPrinter(k, x, paper) {
  k.box(0.28, 0.2, 0.3, x, 1.02, -0.2, 0xe8e8e8);                           // thermal label printer
  if (paper) k.box(0.1, 0.004, 0.1, x, 1.13, -0.04, C.paper);
}
export function benchScale(k, x) {
  k.box(0.4, 0.05, 0.35, x, 0.945, 0.12, C.steel);                           // bench scale
}
export function tapeDispenser(k, x) {
  k.box(0.24, 0.06, 0.13, x, 0.95, -0.25, 0x23647b);                          // tape dispenser
  k.cyl(0.07, 0.09, x + 0.04, 1.04, -0.25, 0xd6aa59, "z", 12);
}

export function bench(k, { w = 1.8, d = 0.8, top = 0x9aa1a8 } = {}) {
  k.box(w, 0.04, d, 0, 0.9, 0, top);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.05, 0.9, 0.05, sx * (w / 2 - 0.05), 0.45, sz * (d / 2 - 0.05), C.galvDark);
  k.box(w - 0.1, 0.03, d - 0.1, 0, 0.25, 0, C.galvDark);
  // upper shelf + light bar
  for (const sx of [-1, 1]) k.box(0.04, 1.0, 0.04, sx * (w / 2 - 0.05), 1.4, -d / 2 + 0.05, C.galvDark);
  k.box(w, 0.03, 0.32, 0, 1.55, -d / 2 + 0.16, C.galvDark);
  k.box(w - 0.2, 0.04, 0.06, 0, 1.88, -d / 2 + 0.1, 0xfff6d0);
}

// The fixed equipment of each bench, without anything that stands for goods.
function ecomFurniture(k) {
  bench(k);
  // monitor + scanner on stand, label printer, tape dispenser, scale
  monitor(k, -0.45);
  scanner(k, -0.05);
  labelPrinter(k, 0.55, true);
  benchScale(k, 0.1);
  // void fill: paper dunnage dispenser at the right end, paper spilling into a bin
  k.box(0.35, 0.3, 0.35, 0.95, 1.2, -0.1, C.charcoal);
  k.cyl(0.13, 0.32, 0.95, 1.5, -0.1, 0xd8c49e, "x", 14);
  k.box(0.18, 0.25, 0.02, 0.95, 1.0, 0.08, 0xd8c49e, { rx: 0.3 });
  k.box(0.4, 0.5, 0.4, 1.15, 0.25, 0.1, C.charcoal);
  k.sphere(0.16, 1.15, 0.55, 0.1, 0xd8c49e, 8);
  // stock of small mailer boxes and polybags on the shelves
  for (let i = 0; i < 6; i++) k.box(0.32, 0.03, 0.22, -0.6, 0.3 + i * 0.03, 0, C.kraftLight);  // flat mailers under bench
  for (let i = 0; i < 4; i++) k.box(0.3, 0.012, 0.24, 0.25, 1.575 + i * 0.012, -0.24, 0x7f8c99);  // grey polybags
  for (let i = 0; i < 3; i++) k.box(0.28, 0.12, 0.2, -0.3 + i * 0.3 - 0.4, 1.63, -0.24, C.kraft);
}
function storeFurniture(k) {
  bench(k, { w: 2.0, top: 0xc8b38e });
  monitor(k, -0.6);
  labelPrinter(k, 0.75, false);
  k.box(0.32, 0.24, 0.28, -0.15, 1.04, -0.22, 0x3a3a3a);                        // A4 laser printer (packing lists)
  k.box(0.21, 0.005, 0.28, -0.15, 1.165, -0.12, C.paper);
  tapeDispenser(k, 0.4);
  for (let i = 0; i < 10; i++) k.box(0.82, 0.02, 0.6, 0, 0.29 + i * 0.022, 0, C.kraftLight); // flat carton blanks
}

// What a running station consists of besides the goods, which PackingStation.js draws from the engine: the bench, the
// shelf the pickers fill (sim/shelfLayout.js) and the pallet for finished cartons at OUT_SPOT.
export const OUT_SPOT = { x: 1.85, z: 0.1 };
export function makePackBench(type, { outPallet = true } = {}) {
  const group = new Group(), k = new Kit();
  if (type === "ecom") ecomFurniture(k); else storeFurniture(k);
  const { width, depth, decks, top } = SHELF;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.03, top, 0.03, SHELF.x + sx * (width / 2 + 0.015), top / 2, SHELF.z + sz * (depth / 2 - 0.015), C.blue);
  for (const y of [...decks, top]) k.box(width, 0.025, depth, SHELF.x, y - 0.013, SHELF.z, C.galv);
  group.add(k.mesh());
  if (!outPallet) return group; // packFlow "line": finished cartons go onto the line behind the packer
  const p = new Kit();
  palletParts(p);
  const pallet = p.mesh();
  pallet.position.set(OUT_SPOT.x, 0, OUT_SPOT.z);
  pallet.rotation.y = Math.PI / 2;
  group.add(pallet);
  return group;
}

// ---------------------------------------------------------------------------------------------
// E-commerce pack station
// ---------------------------------------------------------------------------------------------
export function makeEcomPackStation({ seed = 9 } = {}) {
  const group = new Group();
  const k = new Kit();
  ecomFurniture(k);
  // outgoing parcel chute: sloped chute at the front-right into an outgoing tote / cage
  k.box(0.45, 0.03, 0.8, 1.25, 0.72, 0.1, C.galv, { rx: 0.0, rz: -0.35 });
  for (const sz of [-1, 1]) k.box(0.45, 0.08, 0.02, 1.25, 0.77, 0.1 + sz * 0.4, C.galv, { rz: -0.35 });
  k.box(0.6, 0.35, 0.8, 1.65, 0.2, 0.1, 0x2c5f8a);                              // outgoing tote (rotated 90)
  group.add(k.mesh());

  // dynamic items: polybag / mailer being packed + parcels in the outgoing tote + sliding parcel
  const items = instanced(new MeshLambertMaterial({ map: cardboardTexture() }), 14);
  group.add(items);
  const queue = toteQueueRack(new MeshLambertMaterial({ color: 0xffffff }));
  queue.group.position.set(-1.35, 0, 0.1);
  group.add(queue.group);

  const packerAnchor = new Group();
  packerAnchor.position.set(-0.1, 0, 0.7);
  packerAnchor.rotation.y = Math.PI / 2; // human.js figures face +x: this turns them to face the bench (-z)
  group.add(packerAnchor);

  const r = rng(seed);
  const outSlots = Array.from({ length: 10 }, (_, i) => ({ x: 1.5 + (i % 2) * 0.27, y: 0.12 + Math.floor(i / 4) * 0.08, z: -0.15 + (Math.floor(i / 2) % 2) * 0.35, ry: r() - 0.5, bag: r() < 0.5 }));
  let out = 0, slide = -1, onBench = true;
  // Typical single-pair e-com order ~ 60-80 s at the bench (research sec. 5: 45-90 s); slide ~1.5 s.
  const SLIDE_T = 1.5;
  function sync() {
    let n = 0;
    if (onBench) setInstance(items, n++, 0.1, 1.03, 0.12, 0.34, 0.12, 0.24, C.kraft);          // mailer on the scale
    for (let i = 0; i < out; i++) {
      const s = outSlots[i];
      if (s.bag) setInstance(items, n++, s.x, s.y + 0.02, s.z, 0.25, 0.05, 0.32, 0x7f8c99, s.ry);
      else setInstance(items, n++, s.x, s.y + 0.05, s.z, 0.24, 0.1, 0.3, C.kraftLight, s.ry);
    }
    if (slide >= 0) {
      const t = slide / SLIDE_T;
      setInstance(items, n++, 1.08 + t * 0.4, 0.86 - t * 0.35, 0.1, 0.3, 0.1, 0.22, C.kraft, 0);
    }
    commit(items, n);
  }
  const api = {
    group, packerAnchor, queue,
    setQueue(n) { queue.setCount(n); },
    setOnBench(v) { onBench = !!v; sync(); },
    setOutgoing(n) { out = Math.max(0, Math.min(outSlots.length, n | 0)); sync(); },
    get outgoing() { return out; },
    // packed parcel slides down the chute into the outgoing tote
    dispatchParcel() { onBench = false; slide = 0; sync(); },
    update(dt) {
      if (slide < 0) return;
      slide += dt;
      if (slide >= SLIDE_T) { slide = -1; out = Math.min(outSlots.length, out + 1); }
      sync();
    },
  };
  queue.setCount(4);
  sync();
  return api;
}

// ---------------------------------------------------------------------------------------------
// B2B carton station: 6 shoe boxes per shipping carton (PackingStation.js convention), packing list,
// carton label, pallet build beside the bench.
// ---------------------------------------------------------------------------------------------
export const B2B_CARTON = { w: 0.6, d: 0.4, h: 0.32, shoeBoxes: 6, shoeBox: { w: 0.33, h: 0.12, d: 0.19 } };

export function makeB2BCartonStation({ seed = 12 } = {}) {
  const group = new Group();
  const k = new Kit();
  storeFurniture(k);
  // open shipping carton on the bench (walls + open flaps)
  const W = B2B_CARTON.w, D = B2B_CARTON.d, H = B2B_CARTON.h, cx = 0.15, cz = 0.12, by = 0.92;
  k.box(W, 0.01, D, cx, by + 0.005, cz, C.kraft);
  for (const s of [-1, 1]) {
    k.box(W, H, 0.008, cx, by + H / 2, cz + s * D / 2, C.kraft);
    k.box(0.008, H, D, cx + s * W / 2, by + H / 2, cz, C.kraft);
    k.box(W, 0.008, D / 2, cx, by + H + 0.07, cz + s * (D / 2 + 0.06), C.kraft, { rx: s * 1.1 });
  }
  // packing list sheet on the bench and an applied carton label on the front of the carton
  k.box(0.21, 0.003, 0.297, -0.3, 0.922, 0.15, C.paper, { ry: -0.15 });
  for (let i = 0; i < 6; i++) k.box(0.15, 0.001, 0.008, -0.3, 0.9245, 0.05 + i * 0.035, 0x555555, { ry: -0.15 });
  k.box(0.15, 0.1, 0.002, cx, by + H * 0.55, cz + D / 2 + 0.005, C.paper);
  k.box(0.12, 0.025, 0.001, cx, by + H * 0.48, cz + D / 2 + 0.007, C.black);
  group.add(k.mesh());

  // shoe boxes filling the carton (2 across x 3 high? -> 3 across x 2 layers of 0.19 x 0.33 boxes)
  const shoeMat = new MeshLambertMaterial({ map: cardboardTexture() });
  const shoes = instanced(shoeMat, 6);
  group.add(shoes);
  const sb = B2B_CARTON.shoeBox;
  const shoeSlots = Array.from({ length: 6 }, (_, i) => ({ x: cx + (i % 3 - 1) * (sb.d + 0.005), y: by + 0.01 + sb.h * (Math.floor(i / 3) + 0.5), z: cz }));
  const r = rng(seed);
  const shoeColors = shoeSlots.map(() => [0xb5875a, 0x2f2f2f, 0xd9792b, 0xe9e4da, 0x365f8c][Math.floor(r() * 5)]);

  // pallet beside the bench (+x end) receiving sealed cartons
  const pallet = makePalletBuild({ seed });
  pallet.group.position.set(1.85, 0, 0.1);
  pallet.group.rotation.y = Math.PI / 2;
  group.add(pallet.group);

  const queue = toteQueueRack(new MeshLambertMaterial({ color: 0xffffff }), { seed });
  queue.group.position.set(-1.45, 0, 0.1);
  group.add(queue.group);

  const packerAnchor = new Group();
  packerAnchor.position.set(0, 0, 0.7);
  packerAnchor.rotation.y = Math.PI / 2;
  group.add(packerAnchor);

  let filled = 0;
  function sync() {
    for (let i = 0; i < filled; i++) { const s = shoeSlots[i]; setInstance(shoes, i, s.x, s.y, s.z, sb.d, sb.h - 0.004, sb.w, shoeColors[i]); }
    commit(shoes, filled);
  }
  const api = {
    group, packerAnchor, queue, pallet,
    setQueue(n) { queue.setCount(n); },
    // 0..6 shoe boxes in the open carton
    setCartonFill(n) { filled = Math.max(0, Math.min(6, n | 0)); sync(); },
    get cartonFill() { return filled; },
    // carton complete: seal, label, move to the pallet; returns the pallet count
    closeCarton() { filled = 0; sync(); return pallet.addCarton(); },
    setPalletCount(n) { pallet.setCount(n); },
    update() {},
  };
  queue.setCount(5);
  pallet.setCount(7);
  sync();
  return api;
}
