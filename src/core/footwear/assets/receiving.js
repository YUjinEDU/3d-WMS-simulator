// Receiving assets (Phase 6C/6D): inbound staging lanes with pallets on the floor, LPN tags, QC table and
// receiving desk. ALL ILLUSTRATIVE (the CAD has no receiving furniture). Process after
// docs/dc-process-research.md sec. 1: unload -> check -> LPN label -> staging -> directed put-away.
import { Group, MeshLambertMaterial, Sprite, SpriteMaterial } from "three";
import { cardboardTexture } from "../textures";
import { C, Kit, QuadKit, instanced, setInstance, commit, rng, labelAtlas, atlasMaterial } from "./kit";
import { palletParts, PALLET_TOP } from "./outbound";

// Illustrative LPN format: LPN + 7 digits.
export const lpnFor = (i, base = 4210000) => `LPN${base + i}`;

// Single LPN tag as a camera-facing sprite (hover / follow close-ups). For many pallets use
// makeInboundStaging(), which draws all tags from one atlas in one draw call.
export function makeLpnTag(text, { size = 0.5 } = {}) {
  const atlas = labelAtlas([{ text, sub: "SSCC / ASN OK", barcode: true }], { cols: 1, cellW: 320, cellH: 140, font: "bold 40px Arial" });
  const s = new Sprite(new SpriteMaterial({ map: atlas.texture, depthWrite: false }));
  s.scale.set(size, size * 140 / 320, 1);
  return s;
}

// ---------------------------------------------------------------------------------------------
// Inbound staging: lanes x positions of floor pallets (instanced), floor tape and LPN tags.
// Lanes run along x, lane i at z = (i - (lanes-1)/2) * laneWidth. setCount(lane, n) / setTotal(n).
// ---------------------------------------------------------------------------------------------
export function makeInboundStaging({ lanes = 3, positions = 5, laneWidth = 1.5, spot = 1.35, seed = 21, labels = ["RCV 1", "RCV 2", "RCV 3", "RCV 4"] } = {}) {
  const group = new Group();
  const cap = lanes * positions;
  const length = positions * spot + 0.4;
  const zOf = (lane) => (lane - (lanes - 1) / 2) * laneWidth;
  const xOf = (pos) => -length / 2 + 0.2 + (pos + 0.5) * spot;

  const tape = new Kit();
  for (let i = 0; i < lanes; i++) {
    for (const s of [-1, 1]) tape.box(length, 0.004, 0.06, 0, 0.004, zOf(i) + s * (laneWidth / 2 - 0.04), 0x2f7dff);
    for (let j = 0; j <= positions; j++) tape.box(0.05, 0.004, laneWidth - 0.2, -length / 2 + 0.2 + j * spot, 0.004, zOf(i), 0xffffff);
  }
  group.add(tape.mesh(undefined, { cast: false }));

  // pallets + loads (cartons as one block per layer pattern, wrap film)
  const pallets = instanced(new MeshLambertMaterial({ color: 0xffffff, vertexColors: true }), cap, { geometry: palletParts(new Kit()).geometry() });
  const cartons = instanced(new MeshLambertMaterial({ map: cardboardTexture() }), cap * 4);
  const wrap = instanced(new MeshLambertMaterial({ color: 0xe6eef4, transparent: true, opacity: 0.25, depthWrite: false }), cap, { cast: false });
  group.add(pallets, cartons, wrap);

  // tags: one atlas, one quad per pallet on its aisle-facing (-z... +x) side
  const atlas = labelAtlas([
    ...Array.from({ length: cap }, (_, i) => ({ text: lpnFor(i), sub: `PO 88${(seed * 37 + i * 13) % 1000} / ${1 + (i % 4)} OF 4`, barcode: true })),
    ...Array.from({ length: lanes }, (_, i) => ({ text: labels[i] || `RCV ${i + 1}`, sub: "INBOUND", bg: "#2f7dff", fg: "#ffffff" })),
  ], { cols: 6, cellW: 256, cellH: 112, font: 'bold 38px "Pretendard Variable", Arial' });
  const tagMat = atlasMaterial(atlas.texture);
  let tagMesh = null;

  const r = rng(seed);
  const loads = Array.from({ length: cap }, () => ({ h: 0.6 + r() * 0.9, mixed: r() < 0.35, color: [0xb88b58, 0xa77b4f, 0xc49a6c, 0xd1b089][Math.floor(r() * 4)] }));
  const counts = new Array(lanes).fill(0);

  let synced = "";
  function sync() {
    const key = counts.join(",");
    if (key === synced) return; // tag geometry is rebuilt only when the pallet counts change
    synced = key;
    let p = 0, c = 0;
    const q = new QuadKit();
    for (let lane = 0; lane < lanes; lane++) {
      for (let pos = 0; pos < counts[lane]; pos++) {
        const i = lane * positions + pos, ld = loads[i];
        const x = xOf(pos), z = zOf(lane);
        setInstance(pallets, p, x, 0, z, 1, 1, 1, 0xffffff, Math.PI / 2);
        if (ld.mixed) { // mixed-SKU pallet: 4 columns of different heights
          [[-0.25, -0.3], [0.25, -0.3], [-0.25, 0.3], [0.25, 0.3]].forEach(([dx, dz], k) => {
            const h = ld.h * (0.7 + 0.1 * k);
            setInstance(cartons, c++, x + dx, PALLET_TOP + h / 2, z + dz, 0.48, h, 0.58, [0xb88b58, 0xc49a6c, 0xa77b4f, 0xd1b089][k]);
          });
        } else {
          setInstance(cartons, c++, x, PALLET_TOP + ld.h / 2, z, 0.98, ld.h, 1.16, ld.color);
        }
        setInstance(wrap, p, x, PALLET_TOP + ld.h / 2, z, 1.02, ld.h + 0.03, 1.2, 0xffffff);
        // LPN tag on the +x face (towards the lane head) and the -z face
        q.quad(0.3, 0.13, x + 0.515, PALLET_TOP + ld.h * 0.6, z, atlas.rect(i), { ry: Math.PI / 2 });
        q.quad(0.3, 0.13, x, PALLET_TOP + ld.h * 0.6, z - 0.615, atlas.rect(i), { ry: Math.PI });
        p++;
      }
      q.quad(1.0, 0.44, length / 2 - 0.05, 0.006, zOf(lane), atlas.rect(cap + lane), { rx: -Math.PI / 2, rz: Math.PI / 2 });
    }
    commit(pallets, p);
    commit(cartons, c);
    commit(wrap, p);
    if (tagMesh) { group.remove(tagMesh); tagMesh.geometry.dispose(); }
    tagMesh = q.mesh(tagMat, { cast: false });
    group.add(tagMesh);
  }

  const api = {
    group, lanes, positions, capacity: cap,
    spotLocal: (lane, pos) => ({ x: xOf(pos), y: 0, z: zOf(lane) }),
    setCount(lane, n) { counts[lane] = Math.max(0, Math.min(positions, n | 0)); sync(); },
    // distribute n pallets lane by lane (unloading order)
    setTotal(n) { for (let i = 0; i < lanes; i++) counts[i] = Math.max(0, Math.min(positions, n - i * positions)); sync(); },
    get total() { return counts.reduce((a, b) => a + b, 0); },
    lpn: (lane, pos) => lpnFor(lane * positions + pos),
    update() {},
  };
  api.setTotal(0);
  return api;
}

// ---------------------------------------------------------------------------------------------
// QC table: steel bench, open inspection carton with shoe boxes, scale, lamp, sample shoe, clipboard.
// ---------------------------------------------------------------------------------------------
export function makeQcTable() {
  const group = new Group();
  const k = new Kit();
  k.box(1.8, 0.04, 0.8, 0, 0.9, 0, 0xd9dcdf);                                   // stainless top
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.05, 0.9, 0.05, sx * 0.85, 0.45, sz * 0.35, C.galvDark);
  k.box(1.7, 0.03, 0.7, 0, 0.22, 0, C.galvDark);
  k.box(1.8, 0.5, 0.03, 0, 1.17, -0.39, 0x3a4754);                             // back panel (pegboard)
  // inspection lamp
  k.box(0.04, 0.5, 0.04, 0.7, 1.15, -0.3, C.charcoal);
  k.box(0.04, 0.04, 0.45, 0.7, 1.4, -0.1, C.charcoal);
  k.cyl(0.11, 0.08, 0.7, 1.36, 0.12, C.charcoal, "y", 14, 0.05);
  k.cyl(0.1, 0.005, 0.7, 1.318, 0.12, 0xfff6d0, "y", 14);
  // scale
  k.box(0.45, 0.05, 0.4, -0.55, 0.945, 0.1, C.steel);
  k.box(0.2, 0.06, 0.02, -0.55, 0.95, 0.31, C.black);
  // open inspection carton + shoe boxes, a shoe on the table
  k.box(0.6, 0.02, 0.4, 0.05, 0.93, 0.05, C.kraft);
  k.box(0.6, 0.3, 0.01, 0.05, 1.07, -0.145, C.kraft);
  k.box(0.6, 0.3, 0.01, 0.05, 1.07, 0.245, C.kraft);
  for (const sx of [-1, 1]) k.box(0.01, 0.3, 0.4, 0.05 + sx * 0.295, 1.07, 0.05, C.kraft);
  for (const sx of [-1, 1]) k.box(0.01, 0.01, 0.4, 0.05 + sx * 0.42, 1.2, 0.05, C.kraft, { rz: sx * 0.9 }); // open flaps
  for (let i = 0; i < 3; i++) k.box(0.18, 0.12, 0.33, -0.12 + i * 0.185, 1.0, 0.05, [0x2f2f2f, 0xb5875a, 0xe9e4da][i]);
  k.box(0.33, 0.12, 0.2, -0.55, 1.03, 0.1, 0xe9e4da);                          // shoe box on the scale
  k.box(0.28, 0.06, 0.1, 0.55, 0.95, 0.22, 0xf0f0f0);                           // sample shoe (sole)
  k.box(0.18, 0.08, 0.09, 0.5, 1.0, 0.22, 0x2c5f8a);                            // shoe upper
  k.box(0.22, 0.01, 0.3, 0.3, 0.925, -0.2, C.paper, { ry: 0.2 });              // inspection sheet
  k.box(0.24, 0.012, 0.32, 0.3, 0.921, -0.2, 0x7a5a3a, { ry: 0.2 });           // clipboard
  k.box(0.12, 0.03, 0.06, -0.2, 0.93, -0.25, C.yellow);                         // handheld scanner
  // reject / hold tote under the table
  k.box(0.6, 0.3, 0.4, -0.5, 0.39, 0, C.red);
  k.box(0.6, 0.3, 0.4, 0.3, 0.39, 0, C.green);
  group.add(k.mesh());
  const anchor = new Group(); // inspector stand point; pre-rotated so a human.js figure (+x forward) faces the table (-z)
  anchor.position.set(0, 0, 0.75);
  anchor.rotation.y = Math.PI / 2;
  group.add(anchor);
  return { group, anchor, update() {} };
}

// ---------------------------------------------------------------------------------------------
// Receiving desk: L-shaped desk with PC, label printer, document trays, ASN binder, chair.
// ---------------------------------------------------------------------------------------------
export function makeReceivingDesk() {
  const group = new Group();
  const k = new Kit();
  const top = 0xc8b38e;
  k.box(1.6, 0.04, 0.75, 0, 0.74, 0, top);
  k.box(0.6, 0.04, 0.6, 1.1, 0.74, 0.08, top);
  for (const x of [-0.77, 0.77, 1.37]) k.box(0.04, 0.72, 0.6, x, 0.36, 0, C.grey);
  k.box(0.4, 0.6, 0.6, -0.55, 0.32, 0, 0x4d545b);                              // drawer unit
  for (let i = 0; i < 3; i++) k.box(0.3, 0.01, 0.01, -0.55, 0.15 + i * 0.2, 0.305, C.galv);
  // PC: monitor, keyboard, tower
  k.box(0.05, 0.25, 0.05, 0.1, 0.88, -0.2, C.black);
  k.box(0.6, 0.36, 0.03, 0.1, 1.12, -0.18, C.black);
  k.box(0.56, 0.32, 0.005, 0.1, 1.12, -0.163, C.screen);
  k.box(0.45, 0.02, 0.15, 0.1, 0.77, 0.1, C.charcoal);
  k.box(0.2, 0.45, 0.45, 0.55, 0.23, 0, C.charcoal);
  // label printer + LPN label roll, scanner cradle, document trays, ASN binder
  k.box(0.25, 0.2, 0.3, 1.1, 0.86, -0.05, 0xe8e8e8);
  k.box(0.12, 0.005, 0.08, 1.1, 0.88, 0.13, C.paper);
  k.box(0.08, 0.12, 0.08, 1.3, 0.82, 0.25, C.black);
  k.box(0.06, 0.03, 0.14, 1.3, 0.9, 0.25, C.yellow);
  for (let i = 0; i < 3; i++) {
    k.box(0.32, 0.01, 0.24, -0.5, 0.77 + i * 0.07, -0.15, C.charcoal);
    k.box(0.22, 0.01, 0.3, -0.5, 0.78 + i * 0.07, -0.15, C.paper);
  }
  k.box(0.06, 0.32, 0.26, -0.15, 0.92, -0.25, C.blue);                         // ASN binder
  // chair
  k.cyl(0.25, 0.04, 0.1, 0.06, 0.6, C.black, "y", 10);
  k.cyl(0.025, 0.4, 0.1, 0.27, 0.6, C.galvDark, "y", 8);
  k.box(0.46, 0.07, 0.45, 0.1, 0.48, 0.6, C.charcoal);
  k.box(0.44, 0.5, 0.06, 0.1, 0.78, 0.82, C.charcoal);
  group.add(k.mesh());
  const anchor = new Group(); // seated clerk position, pre-rotated like the other anchors (figure faces -z)
  anchor.position.set(0.1, 0, 0.55);
  anchor.rotation.y = Math.PI / 2;
  group.add(anchor);
  return { group, anchor, update() {} };
}
