// Outbound assets (Phase 6C/6D): roll cages, staging lanes, pallet build, stretch wrap, dock leveller and
// trailer-to-door alignment. ALL ILLUSTRATIVE except the dock door positions, which come from the CAD
// extract (data/cad_layout.json: hall.east and dockDoors[].y / width), mapped exactly like building.js.
// Animation durations are in simulated seconds, so update(dt) works at 1x / 5x / 20x / 60x sim speed.
import { BoxBufferGeometry, Group, Mesh, MeshLambertMaterial } from "three";
import { cardboardTexture } from "../textures";
import { C, Kit, QuadKit, instanced, setInstance, commit, rng, labelAtlas, atlasMaterial } from "./kit";

const kraftColors = [0xb88b58, 0xa77b4f, 0xc49a6c, 0xb0844f, 0xd1b089];

// Pallet (1.2 x 1.0 m, 0.144 m high) merged into a Kit.
export function palletParts(k, x = 0, y = 0, z = 0) {
  for (let i = 0; i < 5; i++) k.box(1.2, 0.022, 0.13, x, y + 0.133, z - 0.43 + i * 0.215, C.wood);
  for (const px of [-0.55, 0, 0.55]) k.box(0.1, 0.078, 1.0, x + px, y + 0.083, z, C.woodDark);
  for (const pz of [-0.43, 0, 0.43]) k.box(1.2, 0.022, 0.13, x, y + 0.033, z + pz, C.wood);
  return k;
}
export const PALLET_TOP = 0.144;

// ---------------------------------------------------------------------------------------------
// Roll cage (parcel cage): 0.8 x 0.7 x 1.8 m galvanised mesh cage on castors, fills with parcels.
// ---------------------------------------------------------------------------------------------
export const ROLL_CAGE = { width: 0.8, depth: 0.7, height: 1.8, deckY: 0.2, capacity: 48 };

export function makeRollCage({ seed = 3 } = {}) {
  const R = ROLL_CAGE;
  const group = new Group();
  const k = new Kit();
  const w = R.width, d = R.depth, top = R.height;
  k.box(w, 0.04, d, 0, R.deckY - 0.02, 0, C.galvDark);                          // deck
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    k.box(0.03, top - R.deckY, 0.03, sx * (w / 2 - 0.015), (top + R.deckY) / 2, sz * (d / 2 - 0.015), C.galv);
    k.cyl(0.05, 0.04, sx * (w / 2 - 0.08), 0.06, sz * (d / 2 - 0.08), C.rubber, "x", 10); // castors
    k.box(0.03, 0.09, 0.03, sx * (w / 2 - 0.08), 0.13, sz * (d / 2 - 0.08), C.galvDark);
  }
  // mesh panels on 3 sides (back + 2 sides), 0.1 m grid of 6 mm wire
  for (let y = R.deckY + 0.1; y < top; y += 0.13) {
    k.box(w, 0.008, 0.008, 0, y, d / 2 - 0.015, C.galv);
    for (const sx of [-1, 1]) k.box(0.008, 0.008, d, sx * (w / 2 - 0.015), y, 0, C.galv);
  }
  for (let x = -w / 2 + 0.1; x < w / 2; x += 0.1) k.box(0.008, top - R.deckY, 0.008, x, (top + R.deckY) / 2, d / 2 - 0.015, C.galv);
  for (let z = -d / 2 + 0.1; z < d / 2; z += 0.1) for (const sx of [-1, 1]) k.box(0.008, top - R.deckY, 0.008, sx * (w / 2 - 0.015), (top + R.deckY) / 2, z, C.galv);
  // front: two retaining straps (open side faces -z)
  for (const y of [0.8, 1.35]) k.box(w, 0.03, 0.01, 0, y, -d / 2 + 0.01, C.yellow);
  group.add(k.mesh());

  // parcels: deterministic mixed sizes packed in layers
  const parcels = instanced(new MeshLambertMaterial({ map: cardboardTexture() }), R.capacity);
  group.add(parcels);
  const r = rng(seed);
  const slots = [];
  let y = R.deckY, filled = 0;
  while (slots.length < R.capacity && y < top - 0.15) {
    const h = 0.12 + r() * 0.12;
    for (let ix = 0; ix < 3; ix++) for (let iz = 0; iz < 2; iz++) {
      if (slots.length >= R.capacity) break;
      const sw = 0.18 + r() * 0.06, sd = 0.24 + r() * 0.07;
      slots.push({ x: -0.25 + ix * 0.25, y: y + h / 2, z: -0.15 + iz * 0.31, sx: sw, sy: h * (0.85 + r() * 0.15), sz: sd, ry: (r() - 0.5) * 0.25, color: kraftColors[Math.floor(r() * kraftColors.length)] });
    }
    y += h + 0.005;
  }
  const capacity = slots.length;
  function sync() {
    for (let i = 0; i < filled; i++) { const s = slots[i]; setInstance(parcels, i, s.x, s.y, s.z, s.sx, s.sy, s.sz, s.color, s.ry); }
    commit(parcels, filled);
  }
  return {
    group, capacity, dims: R,
    get count() { return filled; },
    addParcel() { if (filled >= capacity) return -1; filled++; sync(); return filled - 1; },
    setCount(n) { filled = Math.max(0, Math.min(capacity, n | 0)); sync(); },
    setFill(f) { this.setCount(Math.round(f * capacity)); },
    update() {},
  };
}

// ---------------------------------------------------------------------------------------------
// Outbound staging lanes with lane labels (floor tape + floor decals + hanging lane boards).
// ---------------------------------------------------------------------------------------------
export const DEFAULT_LANES = [
  { label: "BAY A", sub: "PARCEL", color: "#d64545" },
  { label: "BAY B", sub: "STORE", color: "#2c5f8a" },
  { label: "BAY C", sub: "LTL / DIRECT", color: "#2f8a4e" },
];

// Lanes run along -x (towards the dock wall when placed by the dock) with `positions` pallet spots.
export function makeStagingLanes({ lanes = DEFAULT_LANES, positions = 4, laneWidth = 1.5, spot = 1.3, boards = true } = {}) {
  const group = new Group();
  const tape = new Kit();
  const total = lanes.length * laneWidth;
  const length = positions * spot + 0.6;
  lanes.forEach((_, i) => {
    const z = -total / 2 + (i + 0.5) * laneWidth;
    for (const sz of [-1, 1]) tape.box(length, 0.004, 0.06, 0, 0.004, z + sz * (laneWidth / 2 - 0.04), C.yellow);
    for (let j = 0; j <= positions; j++) tape.box(0.05, 0.004, laneWidth - 0.2, -length / 2 + 0.3 + j * spot, 0.004, z, 0xffffff);
  });
  group.add(tape.mesh(undefined, { cast: false }));

  const atlas = labelAtlas(lanes.map((l) => ({ text: l.label, sub: l.sub, bg: l.color, fg: "#ffffff" })), { cols: lanes.length });
  const q = new QuadKit();
  lanes.forEach((l, i) => {
    const z = -total / 2 + (i + 0.5) * laneWidth;
    q.quad(1.1, 0.42, length / 2 - 0.1, 0.006, z, atlas.rect(i), { rx: -Math.PI / 2, rz: Math.PI / 2 }); // floor decal at the lane head
    if (boards) {
      q.quad(1.1, 0.42, length / 2 + 0.2, 3.0, z, atlas.rect(i), { ry: Math.PI / 2 });                       // hanging board, both faces
      q.quad(1.1, 0.42, length / 2 + 0.19, 3.0, z, atlas.rect(i), { ry: -Math.PI / 2 });
    }
  });
  group.add(q.mesh(atlasMaterial(atlas.texture), { cast: false }));
  if (boards) {
    const h = new Kit();
    lanes.forEach((_, i) => {
      const z = -total / 2 + (i + 0.5) * laneWidth;
      for (const dz of [-0.4, 0.4]) h.box(0.015, 1.5, 0.015, length / 2 + 0.195, 3.95, z + dz, C.grey);
    });
    group.add(h.mesh(undefined, { cast: false }));
  }
  const spotLocal = (lane, pos) => ({ x: -length / 2 + 0.3 + (pos + 0.5) * spot, y: 0, z: -total / 2 + (lane + 0.5) * laneWidth });
  return { group, lanes, positions, spotLocal, update() {} };
}

// ---------------------------------------------------------------------------------------------
// Pallet build: instanced carton stack on a pallet, setCount(n).
// ---------------------------------------------------------------------------------------------
// Default carton = the 6-shoe-box B2B shipping carton (0.6 x 0.4 x 0.32 m, illustrative), 5 per layer
// in an interlocking pattern, 5 layers = 25 cartons (~1.75 m total height).
export const SHIP_CARTON = { w: 0.6, d: 0.4, h: 0.32 };

export function cartonLayout({ carton = SHIP_CARTON, layers = 5 } = {}) {
  const { w, d, h } = carton;
  const out = [];
  for (let l = 0; l < layers; l++) {
    const f = l % 2 ? -1 : 1; // interlock: mirror every other layer
    const y = PALLET_TOP + h * (l + 0.5);
    // 3 cartons turned (d across x w deep) + 2 cartons (w across) exactly cover the 1.2 x 1.0 m pallet
    for (const x of [-d, 0, d]) out.push({ x, y, z: f * (-0.5 + w / 2), sx: d - 0.01, sy: h - 0.005, sz: w - 0.01 });
    for (const x of [-w / 2, w / 2]) out.push({ x, y, z: f * (0.5 - d / 2), sx: w - 0.01, sy: h - 0.005, sz: d - 0.01 });
  }
  return out;
}

export function makePalletBuild({ carton = SHIP_CARTON, layers = 5, labelled = true, seed = 7 } = {}) {
  const group = new Group();
  group.add(palletParts(new Kit()).mesh());
  const slots = cartonLayout({ carton, layers });
  const cartons = instanced(new MeshLambertMaterial({ map: cardboardTexture() }), slots.length);
  group.add(cartons);
  const r = rng(seed);
  const colors = slots.map(() => kraftColors[Math.floor(r() * 3)]);
  let n = 0;
  function sync() {
    for (let i = 0; i < n; i++) { const s = slots[i]; setInstance(cartons, i, s.x, s.y, s.z, s.sx, s.sy, s.sz, colors[i]); }
    commit(cartons, n);
  }
  return {
    group, capacity: slots.length, slots,
    get count() { return n; },
    setCount(k) { n = Math.max(0, Math.min(slots.length, k | 0)); sync(); },
    addCarton() { if (n >= slots.length) return -1; n++; sync(); return n - 1; },
    // top of the current stack (for the stretch-wrap height or a forklift target)
    get height() { return n ? slots[n - 1].y + carton.h / 2 : PALLET_TOP; },
    update() {},
  };
}

// ---------------------------------------------------------------------------------------------
// Stretch-wrap animation: translucent film growing in height while the film carriage rises.
// ---------------------------------------------------------------------------------------------
// Typical turntable cycle ~ 90 s (research doc sec. 6: 1-3 min per pallet incl. wrap; illustrative).
export const STRETCH_WRAP = { duration: 90, rpm: 12 };

export function makeStretchWrap({ width = 1.22, depth = 1.02, height = 1.8, base = PALLET_TOP - 0.06, duration = STRETCH_WRAP.duration, machine = true } = {}) {
  const group = new Group();
  // film: an open box (4 sides) of height 1, scaled in y
  const geo = new BoxBufferGeometry(width, 1, depth);
  geo.translate(0, 0.5, 0);
  // drop the top / bottom faces (groups 2 and 3 in BoxBufferGeometry: +y, -y)
  const idx = geo.index.array, keep = [];
  geo.groups.forEach((g, gi) => { if (gi !== 2 && gi !== 3) for (let i = g.start; i < g.start + g.count; i++) keep.push(idx[i]); });
  geo.setIndex(keep);
  geo.clearGroups();
  const film = new Mesh(geo, new MeshLambertMaterial({ color: 0xe8f0f6, transparent: true, opacity: 0.32, depthWrite: false }));
  film.position.y = base;
  film.scale.y = 0.0001;
  film.visible = false;
  film.renderOrder = 2;
  group.add(film);

  let carriage = null, mastX = -(width / 2 + 0.55);
  if (machine) {
    const k = new Kit();
    k.cyl(0.85, 0.09, 0, 0.045, 0, C.grey, "y", 28);                     // turntable
    k.box(0.34, 2.4, 0.38, mastX, 1.2, 0, C.yellow);                      // mast
    k.box(0.5, 0.12, 0.6, mastX, 0.06, 0, C.grey);
    k.box(0.36, 0.42, 0.24, mastX, 1.4, 0.32, C.charcoal);                // control box
    k.box(0.1, 0.06, 0.01, mastX, 1.5, 0.445, 0x28c76f);
    group.add(k.mesh());
    const ck = new Kit();
    ck.box(0.26, 0.5, 0.3, 0.2, 0, 0, C.charcoal);
    ck.cyl(0.075, 0.5, 0.38, 0, 0.1, 0xdce6ee, "y", 14);                   // film roll
    carriage = ck.mesh();
    carriage.position.set(mastX, 0.4, 0);
    group.add(carriage);
  }

  const load = new Group();        // add the pallet build here so it turns with the table
  load.position.y = machine ? 0.09 : 0;
  group.add(load);
  film.position.y += load.position.y;

  let t = 0, running = false, progress = 0;
  const api = {
    group, load, film, duration,
    get progress() { return progress; },
    get running() { return running; },
    // 0..1: film height fraction (also usable directly without play())
    setProgress(p) {
      progress = Math.max(0, Math.min(1, p));
      film.visible = progress > 0;
      film.scale.y = Math.max(0.0001, height * progress);
      if (carriage) carriage.position.y = load.position.y + base + 0.25 + (height - 0.25) * progress;
    },
    setHeight(h) { height = h; api.setProgress(progress); },
    play() { t = 0; running = true; api.setProgress(0); },
    stop() { running = false; },
    update(dt, realDt = dt) { // progress follows sim time; the table spin is cosmetic (wall clock, no aliasing)
      if (!running) return;
      t += dt;
      api.setProgress(t / duration);
      load.rotation.y += realDt * (STRETCH_WRAP.rpm / 60) * Math.PI * 2;
      film.rotation.y = load.rotation.y;
      if (t >= duration) { running = false; load.rotation.y = film.rotation.y = 0; }
    },
  };
  return api;
}

// ---------------------------------------------------------------------------------------------
// Dock leveller: steel pit frame, hinged deck plate and front lip that bridges to the trailer bed.
// ---------------------------------------------------------------------------------------------
// Local: dock wall at x = 0 (outside is +x), plate extends inward along -x. 2.0 m wide x 2.5 m long.
export const DOCK_LEVELLER = { width: 2.0, length: 2.5, lip: 0.4 };

export function makeDockLeveller() {
  const D = DOCK_LEVELLER;
  const group = new Group();
  const k = new Kit();
  k.box(D.length + 0.1, 0.02, D.width + 0.1, -D.length / 2, 0.002, 0, C.charcoal);                  // pit frame
  for (const sz of [-1, 1]) k.box(D.length, 0.01, 0.12, -D.length / 2, 0.006, sz * (D.width / 2 + 0.1), C.yellow); // edge paint
  for (const sz of [-1, 1]) k.box(0.25, 0.35, 0.12, 0.12, 0.25, sz * 1.2, C.black);              // bumpers
  group.add(k.mesh(undefined, { cast: false }));

  const plate = new Group();     // hinged at the back edge (x = -length)
  plate.position.set(-D.length, 0.02, 0);
  const pk = new Kit();
  pk.box(D.length, 0.04, D.width, D.length / 2, 0, 0, C.galvDark);
  for (let i = 0; i < 12; i++) pk.box(0.02, 0.006, D.width - 0.1, 0.1 + i * 0.2, 0.023, 0, C.galv); // tread
  for (const sz of [-1, 1]) pk.box(D.length, 0.045, 0.06, D.length / 2, 0.002, sz * (D.width / 2 - 0.03), C.yellow);
  plate.add(pk.mesh());
  const lip = new Group();
  lip.position.x = D.length;
  const lk = new Kit();
  lk.box(D.lip, 0.03, D.width - 0.04, D.lip / 2, 0, 0, C.galv);
  lip.add(lk.mesh());
  plate.add(lip);
  group.add(plate);

  let deploy = 0;
  return {
    group, dims: D,
    // t in [0,1]: stored (flat, lip hanging) -> deployed (lip extended onto the trailer bed)
    setDeploy(t) {
      deploy = Math.max(0, Math.min(1, t));
      const raise = Math.sin(deploy * Math.PI) * 0.12;            // plate rises then settles
      plate.rotation.z = Math.atan2(raise, D.length);
      lip.rotation.z = -Math.PI / 2 * (1 - deploy);               // lip folds from hanging to flat
    },
    get deploy() { return deploy; },
    update() {},
  };
}

// ---------------------------------------------------------------------------------------------
// Dock positions from the CAD extract and trailer alignment.
// ---------------------------------------------------------------------------------------------
// Same mapping as building.js: scene z = -plan y, doors sorted by z ascending and lettered A, B, C,
// door plane at x = hall.east. Without CAD falls back to building.js's wall fractions.
export function dockPositions(cad, fallbackBounds = null) {
  if (cad && cad.hall && cad.dockDoors && cad.dockDoors.length) {
    const east = cad.hall.east;
    return cad.dockDoors
      .map((d) => ({ z: -d.y, width: d.width }))
      .sort((a, b) => a.z - b.z)
      .map((d, i) => ({ letter: "ABC"[i] || String(i), x: east, z: d.z, width: d.width }));
  }
  if (!fallbackBounds) return [];
  const { east, north, south } = fallbackBounds;
  return [0.165, 0.255, 0.346].map((f, i) => ({ letter: "ABC"[i], x: east, z: north + (south - north) * f, width: 3.2 }));
}

// Place a trailer from vehicles.makeTrailer() at a dock: rear sill against the door (gap m outside the
// wall), bed flush with the hall floor (the scene floor is the dock floor), open end facing -x.
export function alignTrailerToDock(trailer, dock, { gap = 0.15 } = {}) {
  const g = trailer.group || trailer;
  g.position.set(dock.x + gap, 0, dock.z);
  g.rotation.set(0, Math.PI / 2, 0); // local -z (rear) -> world -x (building)
  return g;
}

// Place a leveller at a dock (pit inside the hall, lip towards the trailer).
export function alignLevellerToDock(leveller, dock) {
  const g = leveller.group || leveller;
  g.position.set(dock.x, 0, dock.z);
  g.rotation.set(0, 0, 0);
  return g;
}
