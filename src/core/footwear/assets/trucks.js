// The three trucks of the yard, one for each kind in core/sim/yard/site.js TRUCKS. ILLUSTRATIVE models: the footprint
// (rear, wheelbase, hitch, front, width) is site.js's, the rest follows the classes in the yard research notes
// (Korean 11 t and 5 t wing / box bodies, 40 ft container semi; grade B/C) and no make in particular. The cargo floor of
// all three is 1.2 m over the ground so that it meets the hall floor (real 5 t bodies sit a little lower, B).
//
// Frame of every body: +x forward, +y up, origin on the ground at the point a pose names (last axle of a trailer or
// rigid truck; the joint for a tractor). Scene headings are atan2(dz, dx) with z south, hence rotation.y = -heading.
//
// makeTruck(kind, { color, seed }) -> {
//   group            add to the scene; stays at the origin, pose() places the bodies in it
//   pose(p)          p as driveIn(...).pose(t) / driveOut(...).pose(t) gives it
//   setDoors(t)      0 closed .. 1 folded back along the sides
//   setBrakeLights(on), setReverse(on), setIndicator(-1 left | 0 | 1 right)
//   update(dt)       blinks the indicators; returns true if a lamp changed
//   bed              Group: origin at the rear sill, on the cargo floor; +x into the truck, z across
//   capacity, slotLocal(i) -> {x, y, z} in bed (slot 0 nearest the nose), setPalletCount(n)
//   setCutaway(on)   takes off the roof and the side wall on the right (+z) }
import {
  ExtrudeBufferGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneBufferGeometry, Quaternion,
  Shape, Vector2, Vector3, Color,
} from "three";
import { TRUCKS, DOCK_HEIGHT } from "../../sim/yard/site";
import { Kit, instanced, commit, rng } from "./kit";

const FLOOR = DOCK_HEIGHT;
const C = {
  white: 0xeef0ee, silver: 0xc3c9cd, rib: 0xaab1b6, frame: 0x2b2e31, black: 0x17181a, tyre: 0x151515, hub: 0xb4bbc0,
  glass: 0x1d2c38, grey: 0x565d63, lining: 0xc9cbc6, wood: 0x96744e, kraft: 0xbb8d5a, tape: 0xd8c7a4, steel: 0x8d959c,
};

const BODIES = {
  wing11: { cab: [5.75, 7.98], cabTop: 3.2, box: 5.6, inner: [2.34, 2.48], wheel: 0.52, rearAxles: [-0.68, 0.68], color: C.white, shell: C.silver, rib: C.rib },
  box5: { cab: [4.0, 6.18], cabTop: 2.92, box: 3.85, inner: [2.26, 2.35], wheel: 0.48, rearAxles: [0], color: C.white, shell: 0x2f5c86, rib: 0x274f75 },
  container: { box: 9.24, inner: [2.35, 2.39], width: 2.44, wheel: 0.52, rearAxles: [-1.31, 0, 1.31], cab: [2.35, 4.78], cabTop: 3.2 },
};
const TRACTOR_COLORS = { red: 0xa82a26, white: C.white };

// Wheels, lamps, doors and cargo are instanced; these materials are used by nothing else (r124, see props.js).
let solidMat = null, lampMat = null, blobMat = null;
const materials = () => {
  solidMat = solidMat || new MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
  lampMat = lampMat || new MeshBasicMaterial({ color: 0xffffff });
  blobMat = blobMat || new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
};

const tmpM = new Matrix4(), tmpQ = new Quaternion(), tmpQ2 = new Quaternion(), tmpP = new Vector3(), tmpS = new Vector3(1, 1, 1);
const tmpC = new Color(), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);

const box = (k, x0, x1, y0, y1, z0, z1, color) => k.box(x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, color);

function add(parent, mesh) {
  mesh.castShadow = false; // the shadow map is still: a moving truck has a blob under it instead
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}

function blob(parent, x0, x1, width) {
  const g = new PlaneBufferGeometry(x1 - x0 + 0.3, width + 0.3);
  g.rotateX(-Math.PI / 2);
  const m = add(parent, new Mesh(g, blobMat));
  m.position.set((x0 + x1) / 2, 0.02, 0);
}

// items: {x, z, steer: takes the front wheels' angle}; radius r.
function wheels(parent, items, r) {
  const k = new Kit();
  k.cyl(r, 0.3, 0, 0, 0, C.tyre, "z", 20);
  k.cyl(r * 0.6, 0.312, 0, 0, 0, C.hub, "z", 14);
  k.cyl(r * 0.2, 0.34, 0, 0, 0, C.grey, "z", 8);
  for (let i = 0; i < 5; i++) { // bolts, so that the turning shows
    const a = i * Math.PI * 0.4;
    k.cyl(0.035, 0.33, Math.cos(a) * r * 0.4, Math.sin(a) * r * 0.4, 0, C.frame, "z", 6);
  }
  const mesh = add(parent, instanced(solidMat, items.length, { geometry: k.geometry() }));
  items.forEach((_, i) => mesh.setColorAt(i, tmpC.set(0xffffff)));
  const place = (roll, steer) => {
    for (let i = 0; i < items.length; i++) {
      const w = items[i];
      tmpQ.setFromAxisAngle(Y, w.steer ? -steer : 0).multiply(tmpQ2.setFromAxisAngle(Z, roll));
      mesh.setMatrixAt(i, tmpM.compose(tmpP.set(w.x, r, w.z), tmpQ, tmpS.set(1, 1, 1)));
    }
    commit(mesh, items.length);
  };
  place(0, 0);
  return { r, place };
}

// Both wheels of an axle; twin tyres at the back.
const axle = (x, width, twin, steer = false) => [-1, 1].flatMap((s) => (twin
  ? [{ x, z: s * (width / 2 - 0.17), steer }, { x, z: s * (width / 2 - 0.49), steer }]
  : [{ x, z: s * (width / 2 - 0.18), steer }]));

const LAMP = { brake: [0x57100d, 0xff2a1f], reverse: [0x7d848a, 0xffffff], left: [0x6e4207, 0xffa514], right: [0x6e4207, 0xffa514], head: [0xe8edf2, 0xe8edf2], marker: [0xb8731a, 0xb8731a] };

// items: {kind, x, y, z, sx, sy, sz}
function lamps(parent, items) {
  const mesh = add(parent, instanced(lampMat, items.length));
  items.forEach((l, i) => mesh.setMatrixAt(i, tmpM.compose(tmpP.set(l.x, l.y, l.z), tmpQ.identity(), tmpS.set(l.sx, l.sy, l.sz))));
  const show = (brake, reverse, left, right) => {
    for (let i = 0; i < items.length; i++) {
      const l = items[i];
      const on = l.kind === "brake" ? brake : l.kind === "reverse" ? reverse : l.kind === "left" ? left : l.kind === "right" && right;
      mesh.setColorAt(i, tmpC.set(LAMP[l.kind][on ? 1 : 0]));
    }
    mesh.instanceColor.needsUpdate = true;
  };
  items.forEach((_, i) => mesh.setColorAt(i, tmpC.set(0xffffff)));
  show(false, false, false, false);
  commit(mesh, items.length);
  return { show };
}

// Lamps on the tail at x, and the side flashers.
function tailLamps(x, y, half) {
  const out = [];
  for (const s of [-1, 1]) {
    const side = s < 0 ? "left" : "right"; // heading +x, the left is -z
    out.push({ kind: "brake", x: x + 0.012, y, z: s * (half - 0.2), sx: 0.02, sy: 0.11, sz: 0.2 });
    out.push({ kind: side, x: x + 0.012, y, z: s * (half - 0.43), sx: 0.02, sy: 0.11, sz: 0.16 });
    out.push({ kind: "reverse", x: x + 0.012, y, z: s * (half - 0.62), sx: 0.02, sy: 0.09, sz: 0.12 });
  }
  return out;
}

// A cab-over cab between back x0 and nose x1 with its front lamps.
function cabOver(k, x0, x1, width, top, color, wheelX, r) {
  const hw = width / 2, sill = 2 * r + 0.04;
  const shape = new Shape([[x0, sill], [x1 - 0.1, sill], [x1 - 0.04, 1.55], [x1 - 0.1, 2.08], [x1 - 0.33, top - 0.22], [x1 - 0.6, top], [x0 + 0.12, top], [x0, top - 0.15]].map(([x, y]) => new Vector2(x, y)));
  const g = new ExtrudeBufferGeometry(shape, { depth: width - 0.06, bevelEnabled: false });
  g.translate(0, 0, -(width - 0.06) / 2);
  k.add(g, color);
  const rake = Math.atan2(0.23, top - 0.22 - 2.08), screen = Math.hypot(0.23, top - 0.22 - 2.08);
  k.box(0.02, screen - 0.06, width - 0.34, x1 - 0.205, (2.08 + top - 0.22) / 2, 0, C.glass, { rz: rake });
  for (const s of [-1, 1]) {
    const z = s * (hw - 0.02);
    box(k, x0 + 0.55, x1 - 0.42, 2.08, top - 0.32, z - 0.008, z + 0.008, C.glass);
    box(k, x0 + 0.45, x0 + 0.47, sill + 0.05, top - 0.25, z - 0.006, z + 0.006, C.grey); // door seam
    box(k, x0 + 0.6, x0 + 0.8, 1.86, 1.92, z, z + s * 0.025, C.frame); // handle
    box(k, x1 - 0.36, x1 - 0.3, 2.25, 2.31, s * hw, s * (hw + 0.24), C.frame); // mirror arm
    box(k, x1 - 0.4, x1 - 0.28, 1.95, 2.6, s * (hw + 0.14), s * (hw + 0.3), C.black);
    // mudguard over the front wheel, steps behind it
    box(k, wheelX - r - 0.08, wheelX + r + 0.08, 2 * r + 0.01, sill, s * (hw - 0.4), s * (hw - 0.01), C.black);
    box(k, x0 + 0.05, wheelX - r - 0.1, 0.55, 0.62, s * (hw - 0.32), s * (hw - 0.04), C.steel);
    box(k, x0 + 0.05, wheelX - r - 0.1, 0.84, 0.9, s * (hw - 0.34), s * (hw - 0.06), C.steel);
    box(k, x0 + 0.05, wheelX - r - 0.1, 0.55, sill, s * (hw - 0.36), s * (hw - 0.33), C.frame);
  }
  box(k, x1 - 0.07, x1 - 0.035, 1.18, 1.72, -hw + 0.32, hw - 0.32, C.frame); // grille
  for (const y of [1.3, 1.45, 1.6]) box(k, x1 - 0.036, x1 - 0.028, y, y + 0.04, -hw + 0.38, hw - 0.38, C.steel);
  box(k, x1 - 0.3, x1 - 0.02, 0.6, sill - 0.005, -hw + 0.04, hw - 0.04, C.grey); // bumper
  box(k, x1 - 0.022, x1 - 0.012, 0.66, 0.84, -0.27, 0.27, C.white); // number plate, blank
  const out = [];
  for (const s of [-1, 1]) {
    out.push({ kind: "head", x: x1 - 0.018, y: 0.92, z: s * (hw - 0.3), sx: 0.02, sy: 0.13, sz: 0.34 });
    out.push({ kind: s < 0 ? "left" : "right", x: x1 - 0.018, y: 0.92, z: s * (hw - 0.085), sx: 0.02, sy: 0.13, sz: 0.07 });
  }
  return out;
}

// The cargo space: floor, walls, roof, rear frame, and two swing doors. x0: tail, x1: front wall (outside).
function cargoSpace({ x0, x1, width, inner: [iw, ih], shell, rib, ribStep, ribOut }) {
  const hw = width / 2, t = (width - iw) / 2, top = FLOOR + ih, rear = x0 + 0.08;
  const fixed = new Kit(), cut = new Kit();
  box(fixed, x0, x1, FLOOR - 0.12, FLOOR, -hw, hw, C.wood);
  box(fixed, x0, x1, FLOOR - 0.14, FLOOR - 0.012, -hw - 0.008, -hw, C.frame);
  box(fixed, x0, x1, FLOOR - 0.14, FLOOR - 0.012, hw, hw + 0.008, C.frame);
  box(fixed, x1 - 0.07, x1, FLOOR, top + 0.08, -hw, hw, shell);
  box(fixed, x1 - 0.085, x1 - 0.07, FLOOR, top, -iw / 2, iw / 2, C.lining);
  const wall = (k, s) => {
    box(k, rear, x1 - 0.07, FLOOR, top, s * (hw - t), s * hw, shell);
    box(k, rear, x1 - 0.085, FLOOR, top, s * (hw - t - 0.006), s * (hw - t), C.lining);
    for (const y of [0.55, 1.25]) box(k, rear, x1 - 0.1, FLOOR + y, FLOOR + y + 0.09, s * (hw - t - 0.016), s * (hw - t - 0.006), C.steel); // lashing rails
    for (let x = rear + 0.25; x < x1 - 0.2; x += ribStep) box(k, x, x + ribStep * 0.4, FLOOR + 0.06, top - 0.02, s * hw, s * (hw + ribOut), rib);
    box(k, rear, x1, top, top + 0.1, s * (hw - 0.05), s * (hw + 0.012), C.steel); // roof rail
    box(k, rear, x1, FLOOR, FLOOR + 0.08, s * hw, s * (hw + 0.022), C.steel);
  };
  wall(fixed, -1);
  wall(cut, 1);
  box(cut, rear, x1, top + 0.001, top + 0.09, -hw + 0.001, hw - 0.001, shell);
  for (const s of [-1, 1]) box(fixed, rear, rear + 0.08, FLOOR, top, s * (hw - t), s * (hw - 0.001), C.steel); // rear posts
  box(fixed, rear, rear + 0.08, top - 0.07, top - 0.002, -hw + t, hw - t, C.steel);

  const dw = hw - 0.008, dk = new Kit();
  box(dk, 0, 0.045, 0, ih + 0.09, -dw / 2, dw / 2, shell);
  for (const z of [-dw * 0.22, dw * 0.22]) {
    box(dk, -0.012, -0.001, 0.05, ih + 0.04, z - 0.015, z + 0.015, C.steel); // lock rods
    box(dk, -0.02, -0.001, 0.95, 1.02, z - 0.02, z + 0.18, C.frame);
  }
  for (let y = 0.35; y < ih; y += 0.6) box(dk, -0.006, 0, y, y + 0.05, -dw / 2 + 0.03, dw / 2 - 0.03, rib);
  return { fixed, cut, door: dk.geometry(), hingeX: x0 + 0.03, hingeZ: hw + 0.002, dw };
}

function swingDoors(parent, space) {
  const mesh = add(parent, instanced(solidMat, 2, { geometry: space.door }));
  const place = (t) => {
    [-1, 1].forEach((s, i) => {
      // hinged at the outer corner, swung out behind and on to lie along the side
      tmpQ.setFromAxisAngle(Y, s * t * Math.PI * 1.5);
      tmpP.set(0, 0, -s * space.dw / 2).applyQuaternion(tmpQ);
      tmpP.x += space.hingeX; tmpP.y += FLOOR; tmpP.z += s * space.hingeZ;
      mesh.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS.set(1, 1, 1)));
    });
    commit(mesh, 2);
  };
  for (let i = 0; i < 2; i++) mesh.setColorAt(i, tmpC.set(0xffffff));
  place(0);
  return place;
}

// Underrun bar, lamp board and mud flaps under a tail at x0.
function tailGear(k, x0, width, r, lastAxle) {
  const hw = width / 2;
  box(k, x0 + 0.05, x0 + 0.16, 0.45, 0.56, -hw + 0.2, hw - 0.2, C.frame);
  for (const s of [-1, 1]) {
    box(k, x0 + 0.06, x0 + 0.14, 0.56, 0.9, s * 0.5 - 0.04, s * 0.5 + 0.04, C.frame);
    box(k, lastAxle - r - 0.14, lastAxle - r - 0.11, 0.35, 2 * r + 0.02, s * (hw - 0.66), s * (hw - 0.02), C.black);
    box(k, x0 + 0.01, x0 + 0.02, 0.91, 1.05, s * (hw - 0.72), s * (hw - 0.08), C.black);
  }
  box(k, x0 + 0.02, x0 + 0.1, 0.9, 1.06, -hw + 0.04, hw - 0.04, C.frame);
}

// Outline of the open rear end above the dock floor, for the curtains round it.
export const rearOf = (kind) => ({ width: BODIES[kind].width || TRUCKS[kind].width, top: BODIES[kind].inner[1] + 0.06 });

export function makeTruck(kind, { color, seed = 5 } = {}) {
  const v = TRUCKS[kind], d = BODIES[kind];
  if (!v || !d) throw Error("no truck of kind " + kind);
  materials();
  const group = new Group();
  group.name = "truck-" + kind;
  const body = new Group(), tractor = v.hitch ? new Group() : null;
  group.add(body);
  if (tractor) group.add(tractor);
  const semi = Boolean(tractor), width = d.width || v.width, x0 = -v.rear, x1 = d.box;
  const tone = color === "white" || color === "red" ? color : "red";
  const r = d.wheel, wheelSets = [], lampSets = [];

  const space = cargoSpace({
    x0, x1, width, inner: d.inner,
    shell: semi ? (tone === "white" ? 0x8a3b2e : 0x3d6076) : d.shell,
    rib: semi ? (tone === "white" ? 0x76301f : 0x315066) : d.rib,
    ribStep: semi ? 0.28 : kind === "wing11" ? 0.42 : 0.36, ribOut: semi ? 0.022 : 0.008,
  });
  const k = space.fixed;
  tailGear(k, x0, width, r, Math.min(...d.rearAxles));
  const tail = tailLamps(x0, 0.98, width / 2);
  const marker = [];
  for (let x = x0 + 1; x < x1 - 0.3; x += 2.4) for (const s of [-1, 1]) marker.push({ kind: "marker", x, y: FLOOR - 0.08, z: s * (width / 2 + 0.014), sx: 0.1, sy: 0.05, sz: 0.012 });

  if (!semi) {
    const [c0, c1] = d.cab;
    for (const s of [-1, 1]) {
      box(k, x0 + 0.2, c1 - 0.35, 0.72, FLOOR - 0.14, s * 0.36, s * 0.5, C.frame); // chassis rails
      for (const y of [0.55, 0.75]) box(k, Math.max(...d.rearAxles) + r + 0.15, v.wheelbase - r - 0.2, y, y + 0.09, s * (width / 2 - 0.06), s * (width / 2 - 0.03), C.steel); // side guards
    }
    k.cyl(0.29, 1.1, v.wheelbase - r - 1.0, 0.72, -width / 2 + 0.42, C.steel, "x", 14); // fuel tank
    box(k, v.wheelbase - r - 1.7, v.wheelbase - r - 0.6, 0.5, 0.95, width / 2 - 0.7, width / 2 - 0.12, C.frame); // tool box
    if (kind === "wing11") for (let x = x0 + 0.4; x < x1; x += 2.3) box(k, x, x + 0.1, FLOOR + d.inner[1] + 0.09, FLOOR + d.inner[1] + 0.12, -0.14, 0.14, C.frame); // wing hinges
    const front = cabOver(k, c0, c1, width, d.cabTop, color === "red" ? TRACTOR_COLORS.red : d.color, v.wheelbase, r);
    wheelSets.push({ set: wheels(body, [...d.rearAxles.flatMap((x) => axle(x, width, true)), ...axle(v.wheelbase, width, false, true)], r), of: body });
    lampSets.push(lamps(body, [...tail, ...marker, ...front]));
    blob(body, x0, c1, width);
  } else {
    // skeletal trailer: two rails and cross members; thin over the tractor's wheels
    for (const s of [-1, 1]) {
      box(k, x0 + 0.2, 6.6, 0.8, FLOOR - 0.14, s * 0.4, s * 0.52, C.frame);
      box(k, 6.6, x1, 1.065, FLOOR - 0.14, s * 0.4, s * 0.52, C.frame);
      box(k, 6.0, 6.18, 0.3, 0.8, s * 0.8, s * 0.94, C.steel); // landing legs, wound up
      box(k, 5.92, 6.26, 0.24, 0.3, s * 0.74, s * 1.0, C.frame);
      box(k, 6.04, 6.14, 0.72, 0.8, s * 0.5, s * 0.82, C.frame);
      box(k, 2.0, 5.6, 0.62, 0.72, s * (width / 2 - 0.08), s * (width / 2 - 0.04), C.steel); // side guard
      for (const x of [2.2, 5.4]) box(k, x - 0.03, x + 0.03, 0.66, 0.86, s * 0.52, s * (width / 2 - 0.08), C.frame);
      for (const x of d.rearAxles) box(k, x - 0.6, x + 0.6, 2 * r + 0.005, FLOOR - 0.145, s * (width / 2 - 0.6), s * (width / 2 - 0.02), C.black);
    }
    for (let x = x0 + 0.6; x < x1; x += 1.5) box(k, x - 0.05, x + 0.05, 1.07, FLOOR - 0.141, -width / 2 + 0.05, width / 2 - 0.05, C.frame);
    wheelSets.push({ set: wheels(body, d.rearAxles.flatMap((x) => axle(x, width, true)), r), of: body });
    lampSets.push(lamps(body, [...tail, ...marker]));
    blob(body, x0, x1, width);

    const t = new Kit(), [c0, c1] = d.cab, paint = TRACTOR_COLORS[tone];
    for (const s of [-1, 1]) {
      box(t, -0.9, c1 - 0.4, 0.72, 0.96, s * 0.3, s * 0.44, C.frame);
      box(t, -0.72, 0.72, 2 * r + 0.004, 2 * r + 0.016, s * 0.64, s * (width / 2 - 0.02), C.black); // drive mudguards
      t.cyl(0.3, 0.9, 1.45, 0.72, s * (width / 2 - 0.4), C.hub, "x", 14); // tanks
    }
    t.cyl(0.55, 0.07, 0, 1.01, 0, C.black, "y", 18); // fifth wheel
    box(t, -0.55, 0.55, 0.96, 0.99, -0.62, 0.62, C.frame);
    const front = cabOver(t, c0, c1, width, d.cabTop, paint, v.wheelbase, r);
    box(t, c0 + 0.1, c1 - 0.7, d.cabTop, d.cabTop + 0.32, -width / 2 + 0.2, width / 2 - 0.2, paint); // roof deflector
    add(tractor, t.mesh());
    wheelSets.push({ set: wheels(tractor, [...axle(0, width, true), ...axle(v.wheelbase, width, false, true)], r), of: tractor });
    lampSets.push(lamps(tractor, [...front, ...tailLamps(-0.95, 0.84, 0.95)]));
    blob(tractor, -1, c1, width);
  }
  add(body, space.fixed.mesh());
  const cutaway = add(body, space.cut.mesh());
  const placeDoors = swingDoors(body, space);

  const bed = new Group();
  bed.name = "bed";
  bed.position.set(x0, FLOOR, 0);
  body.add(bed);

  // cargo: wrapped pallets, two across
  const length = x1 - x0 - 0.15, rows = Math.floor(length / 1.12), capacity = rows * 2;
  const pk = new Kit();
  for (const z of [-0.45, 0, 0.45]) { box(pk, -0.53, 0.53, 0, 0.025, z - 0.07, z + 0.07, C.wood); box(pk, -0.53, 0.53, 0.025, 0.105, z - 0.05, z + 0.05, 0x7a5c3c); }
  box(pk, -0.53, 0.53, 0.105, 0.14, -0.53, 0.53, C.wood);
  for (let l = 0; l < 3; l++) {
    box(pk, -0.51, 0.51, 0.142 + l * 0.34, 0.474 + l * 0.34, -0.51, 0.51, C.kraft);
    box(pk, -0.512, 0.512, 0.27 + l * 0.34, 0.33 + l * 0.34, -0.09, 0.09, C.tape);
  }
  const cargo = add(bed, instanced(solidMat, capacity, { geometry: pk.geometry() }));
  cargo.visible = false;
  const slotLocal = (i) => ({ x: length - (Math.floor(i / 2) + 0.5) * 1.12 + 0.06, y: 0, z: ((i % 2) - 0.5) * 1.12 });
  const rand = rng(seed);
  for (let i = 0; i < capacity; i++) {
    const s = slotLocal(i), h = 0.82 + rand() * 0.3;
    cargo.setMatrixAt(i, tmpM.compose(tmpP.set(s.x, 0, s.z), tmpQ.identity(), tmpS.set(1, h, 1)));
    cargo.setColorAt(i, tmpC.setScalar(0.88 + rand() * 0.12));
  }

  let brake = false, reverse = false, indicator = 0, clock = 0, lit = false, rolled = NaN, steered = 0, heading = 0;
  const showLamps = () => { for (const set of lampSets) set.show(brake, reverse, lit && indicator < 0, lit && indicator > 0); };
  const stand = (part, x, z, h) => { part.position.set(x, -DOCK_HEIGHT, z); part.rotation.y = -h; };

  const api = {
    group, bed, capacity, slotLocal, kind,
    pose(p) {
      stand(body, p.x, p.z, p.heading);
      let steer = p.steer;
      if (tractor) {
        stand(tractor, p.cab.x, p.cab.z, p.cab.heading);
        // The front wheels of the tractor: from how its heading has turned over the way rolled since the last pose.
        const ds = p.travel - rolled, dh = Math.atan2(Math.sin(p.cab.heading - heading), Math.cos(p.cab.heading - heading));
        if (Math.abs(ds) < 1e-3) steer = steered;
        else {
          steer = Math.abs(ds) < 3 ? Math.max(-0.7, Math.min(0.7, Math.atan(v.wheelbase * dh / ds))) : 0;
          heading = p.cab.heading;
        }
      }
      if (p.travel === rolled && steer === steered) return;
      for (const w of wheelSets) w.set.place(-p.travel / w.set.r, steer);
      rolled = p.travel;
      steered = steer;
    },
    setDoors(t) { placeDoors(Math.max(0, Math.min(1, t))); },
    setBrakeLights(on) { if (brake !== Boolean(on)) { brake = Boolean(on); showLamps(); } },
    setReverse(on) { if (reverse !== Boolean(on)) { reverse = Boolean(on); showLamps(); } },
    setIndicator(side) {
      if (indicator === side) return;
      indicator = side;
      clock = 0;
      lit = side !== 0;
      showLamps();
    },
    update(dt) {
      if (!indicator) return false;
      clock = (clock + dt) % 0.7;
      const on = clock < 0.35;
      if (on === lit) return false;
      lit = on;
      showLamps();
      return true;
    },
    setPalletCount(n) {
      cargo.count = Math.max(0, Math.min(capacity, n | 0));
      cargo.visible = cargo.count > 0;
    },
    setCutaway(on) { cutaway.visible = !on; },
  };
  return api;
}
