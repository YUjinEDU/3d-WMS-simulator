// Procedural material-handling vehicles (Phase 6C/6D asset layer). ALL ILLUSTRATIVE: proportions follow
// typical published spec sheets for each truck class, not a specific make or the dataset.
// Conventions: local origin on the floor, forward (forks / travel direction) = -z, +y up.
// Every factory returns { group, ...setters, update(dt) }; no internal timers.
import { CircleBufferGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial } from "three";
import { AISLE_CLEAR, LEVEL_BASES, LARGE_BOX } from "../layout";
import { cardboardTexture } from "../textures";
import { createHumanPicker } from "../human";
import { C, Kit, instanced, setInstance, commit, rng } from "./kit";

// ---------------------------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------------------------

// Rotating/flashing amber warning beacon: own material so it can flash without touching the body.
function makeBeacon(parent, x, y, z) {
  const k = new Kit();
  k.cyl(0.05, 0.04, x, y + 0.02, z, C.black, "y", 12);
  k.cyl(0.045, 0.09, x, y + 0.085, z, 0xffffff, "y", 12, 0.035);
  const material = new MeshBasicMaterial({ color: 0x6b4a00, vertexColors: true });
  const mesh = k.mesh(material, { cast: false, receive: false });
  parent.add(mesh);
  let on = false, t = 0;
  return {
    mesh,
    set(v) { on = !!v; if (!on) material.color.setHex(0x6b4a00); },
    get on() { return on; },
    update(realDt) { // wall-clock dt: a strobe must not alias at 20x / 60x sim speed
      if (!on) return;
      t += realDt;
      material.color.setHex(Math.sin(t * Math.PI * 2 * 1.6) > 0 ? 0xffb000 : 0x7a4f00); // ~1.6 Hz flash
    },
  };
}

// Blue "safety spot" projected on the floor ahead of a travelling truck (common on modern trucks).
function makeBlueSpot(parent, z) {
  const m = new Mesh(new CircleBufferGeometry(0.22, 20), new MeshBasicMaterial({ color: 0x2f7dff, transparent: true, opacity: 0.75, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(0, 0.012, z);
  m.visible = false;
  parent.add(m);
  return m;
}

// Seated pose for createHumanPicker() (bones: thigh/shin rotation.z > 0 swings the leg forward).
export function seatHuman(human, seatTop) {
  human.updatePose({ mode: "idle" });
  const m = human.map;
  m.thighL.rotation.z = m.thighR.rotation.z = 1.45;
  m.shinL.rotation.z = m.shinR.rotation.z = -1.35;
  m.footL.rotation.z = m.footR.rotation.z = -0.1;
  m.spine.rotation.z = 0.04;
  m.shoulderL.rotation.z = m.shoulderR.rotation.z = 0.62;
  m.forearmL.rotation.z = m.forearmR.rotation.z = 0.75;
  human.group.position.y = seatTop + 0.06 - 0.92; // pelvis bone sits 0.92 m above the figure origin
}

// Telescopic mast stages: stage k rises by k/(n-1) of the top-stage offset (illustrative kinematics).
function mastStages(stages, h, topNeeded, loweredTop) {
  const off = Math.max(0, topNeeded - loweredTop);
  stages.forEach((s, i) => { s.position.y = (off * (i + 1)) / stages.length; });
  return off;
}

function mastRails(k, { x, z, h, y0 = 0.05, w = 0.09, d = 0.13, color = C.charcoal, cross = true }) {
  for (const sx of [-1, 1]) k.box(w, h, d, sx * x, y0 + h / 2, z, color);
  if (cross) {
    k.box(2 * x + w, 0.07, d * 0.8, 0, y0 + h - 0.06, z, color);
    k.box(2 * x + w, 0.05, d * 0.8, 0, y0 + 0.35, z, color);
  }
}

// Illustrative speeds (typical spec-sheet class values) for pacing setLift / setForkHeight / travel in the
// sim; setters are instantaneous, so move towards a target with approach() at simulated dt.
export const VEHICLE_SPEEDS = {
  orderPicker: { travel: 2.5, travelElevated: 0.7, lift: 0.35, lower: 0.45 },  // m/s
  forklift: { travel: 3.0, travelLoaded: 2.2, lift: 0.45, lower: 0.5 },
  palletJack: { travel: 1.5, travelLoaded: 1.3, liftTime: 2.0 },               // liftTime: s for full 12 cm
};
export const approach = (current, target, rate, dt) =>
  current < target ? Math.min(target, current + rate * dt) : Math.max(target, current - rate * dt);

// ---------------------------------------------------------------------------------------------
// 1. Narrow-aisle man-up order picker / stock picker
// ---------------------------------------------------------------------------------------------
// Operator platform and forks rise together on a triplex mast, so the operator works levels 3-4
// (LEVEL_BASES 2.51 m / 4.42 m) from inside the 1.47 m CAD aisle. Width is the critical figure.
export const ORDER_PICKER = {
  width: 1.0,               // chassis = base legs = platform gates (overall envelope, no part wider)
  length: 3.05,             // power unit rear (+1.30) to fork tips (-1.75)
  loweredHeight: 3.15,      // top of lowered mast
  guardHeight: 2.5,         // overhead guard above the floor when lowered
  platformLowered: 0.2,     // operator floor, lowered
  forkTopLowered: 0.25,     // fork / deck top, lowered (lift 0)
  forkLength: 1.07,
  forkSpread: 0.56,         // outer width over both forks
  maxLoadWidth: 1.0,        // loads wider than the truck would rub the rack faces
  maxLift: 4.25,            // lift travel; fork top then = 4.50 m (just above the level-4 beam, 4.42 m)
  aisleClear: AISLE_CLEAR,  // 1.473 m (58 in, CAD)
};
ORDER_PICKER.clearancePerSide = (ORDER_PICKER.aisleClear - ORDER_PICKER.width) / 2; // 0.237 m
// Lift that puts the fork top 3 cm above a rack level's beam (to slide a case on/off).
export const orderPickerLiftForLevel = (level) =>
  Math.min(ORDER_PICKER.maxLift, Math.max(0, LEVEL_BASES[level - 1] + 0.03 - ORDER_PICKER.forkTopLowered));

export function makeOrderPicker({ operator = true, variant = 0 } = {}) {
  const P = ORDER_PICKER, W = P.width, hw = W / 2;
  const group = new Group();
  group.name = "order-picker";

  // --- base: power unit (+z), base legs with load wheels (-z), outer mast ---
  const b = new Kit();
  b.box(W, 0.98, 0.95, 0, 0.6, 0.83, C.yellow);                    // power unit / battery cover
  b.box(W - 0.02, 0.12, 0.97, 0, 0.12, 0.83, C.black);              // rubber skirt
  b.box(W - 0.1, 0.02, 0.85, 0, 1.1, 0.85, C.charcoal);             // top cover pad
  b.box(0.5, 0.5, 0.02, 0, 0.62, 1.31, C.grey);                     // battery access panel
  for (const sx of [-1, 1]) b.box(0.08, 0.05, 0.01, sx * 0.32, 0.95, 1.31, C.red);   // tail lamps
  b.box(W, 0.06, 0.08, 0, 0.05, 1.3, C.rubber);                     // rear bumper strip
  for (const sx of [-1, 1]) {
    b.box(0.14, 0.11, 1.55, sx * 0.43, 0.075, -0.97, C.yellowDark); // base legs (outriggers)
    b.box(0.13, 0.02, 1.4, sx * 0.43, 0.14, -0.93, C.black);         // leg top stripe
    b.box(0.14, 0.06, 0.08, sx * 0.43, 0.06, -1.76, C.black);        // toe
    for (const z of [-1.55, -0.62]) b.wheel(0.055, 0.07, sx * 0.43, 0.055, z, 0x2b6cb0, C.galvDark); // poly load wheels
  }
  b.wheel(0.18, 0.12, 0, 0.18, 0.95, C.rubber, C.galv);             // drive wheel (under the cover)
  mastRails(b, { x: 0.39, z: 0.3, h: 3.1, color: C.charcoal });     // outer mast channel
  b.box(0.06, 2.6, 0.06, 0.3, 1.6, 0.36, C.black);                  // hose / cable track
  // floor-level hazard chevrons on the power-unit corners
  for (const sx of [-1, 1]) b.box(0.02, 0.5, 0.3, sx * (hw - 0.012), 0.55, 1.1, C.black); // inside the 1.0 m envelope
  const base = b.mesh();
  group.add(base);

  // --- mast stages 2 and 3 (nested, slightly narrower) ---
  const stages = [0.34, 0.29].map((x, i) => {
    const k = new Kit();
    mastRails(k, { x, z: 0.3 - 0.02 * (i + 1), h: 3.05, y0: 0.08, w: 0.07, d: 0.1, color: i ? 0x3b4046 : 0x34393e });
    const m = k.mesh();
    group.add(m);
    return m;
  });

  // --- carriage: operator platform, gates, console, overhead guard, forks/deck ---
  const carriage = new Group();
  carriage.name = "carriage";
  const c = new Kit();
  const pf = P.platformLowered;
  c.box(W, 0.1, 0.84, 0, pf - 0.05, -0.2, C.charcoal);               // platform floor plate
  c.box(W - 0.06, 0.012, 0.76, 0, pf + 0.006, -0.2, 0x3e4349);       // anti-slip mat
  c.box(W, 0.04, 0.05, 0, pf - 0.07, -0.63, C.yellow);              // platform front edge
  for (const sx of [-1, 1]) {
    // side gates / guard rails (operator restraint while elevated)
    c.box(0.04, 1.05, 0.04, sx * (hw - 0.02), pf + 0.52, -0.6, C.yellow);
    c.box(0.04, 1.05, 0.04, sx * (hw - 0.02), pf + 0.52, 0.18, C.yellow);
    c.box(0.04, 0.04, 0.82, sx * (hw - 0.02), pf + 1.05, -0.21, C.yellow);
    c.box(0.03, 0.03, 0.82, sx * (hw - 0.02), pf + 0.55, -0.21, C.yellow);
    // guard posts up to the overhead guard
    c.box(0.06, 2.3, 0.06, sx * (hw - 0.04), pf + 1.15, 0.17, C.charcoal);
  }
  // operator console (faces the rack / forks), joystick and display
  c.box(0.82, 0.12, 0.3, 0, pf + 1.0, -0.5, C.charcoal);
  c.box(0.82, 0.95, 0.06, 0, pf + 0.5, -0.62, C.yellow);
  c.box(0.2, 0.13, 0.03, -0.2, pf + 1.12, -0.47, C.black);
  c.box(0.18, 0.11, 0.005, -0.2, pf + 1.12, -0.455, C.screen);
  c.cyl(0.02, 0.12, 0.22, pf + 1.12, -0.48, C.black, "y", 8);
  c.sphere(0.035, 0.22, pf + 1.19, -0.48, C.red, 8);
  // overhead guard (mesh roof) at 2.3 m above the platform floor
  c.box(W, 0.05, 0.86, 0, pf + 2.3, -0.21, C.charcoal);
  for (let i = 0; i < 5; i++) c.box(0.03, 0.06, 0.82, -0.36 + i * 0.18, pf + 2.27, -0.21, C.black);
  c.box(0.8, 0.5, 0.12, 0, pf + 0.55, 0.22, C.charcoal);             // carriage plate to the mast
  // forks (pick deck) with a load backrest
  const ft = P.forkTopLowered;
  for (const sx of [-1, 1]) c.box(0.12, 0.05, P.forkLength, sx * (P.forkSpread / 2 - 0.06), ft - 0.025, -0.62 - P.forkLength / 2, C.charcoal);
  c.box(0.9, 0.05, 0.05, 0, ft + 0.55, -0.66, C.charcoal);
  c.box(0.9, 0.05, 0.05, 0, ft + 0.25, -0.66, C.charcoal);
  const body = c.mesh();
  carriage.add(body);
  const beacon = makeBeacon(carriage, 0.32, pf + 2.33, -0.05);
  group.add(carriage);
  const spot = makeBlueSpot(group, -2.6);

  let human = null;
  if (operator) {
    human = createHumanPicker(variant);
    human.group.rotation.y = Math.PI / 2;      // figure faces +x; turn to face the forks (-z)
    human.group.position.set(0, pf, -0.15);
    human.updatePose({ mode: "idle" });
    carriage.add(human.group);
  }

  const loadAnchor = new Group();
  loadAnchor.position.set(0, ft, -0.62 - P.forkLength / 2);
  carriage.add(loadAnchor);

  let lift = 0, speed = 0, load = null;
  const api = {
    group, carriage, loadAnchor, operator: human, dims: P,
    get lift() { return lift; },
    setLift(h) {
      lift = Math.max(0, Math.min(P.maxLift, h));
      carriage.position.y = lift;
      mastStages(stages, lift, pf + 2.45 + lift, P.loweredHeight);
      return lift;
    },
    // mesh|null: placed with its origin on the fork top centre (case / small pallet <= 1.0 m wide).
    setLoad(mesh) {
      if (load) loadAnchor.remove(load);
      load = mesh || null;
      if (load) loadAnchor.add(load);
      return load;
    },
    get load() { return load; },
    setDriving(v) { speed = v; spot.visible = Math.abs(v) > 0.05; },
    setBeacon(on) { beacon.set(on); },
    update(dt, realDt = dt) {
      beacon.update(realDt);
      if (human && Math.abs(speed) < 0.05) human.updatePose({ mode: "idle" });
    },
  };
  api.setLift(0);
  return api;
}

// A case load for the order picker: two LARGE_BOX cases on a 0.8 x 1.2 m EUR pallet (0.8 m across,
// so the load stays inside the 1.0 m truck envelope).
export function makeCaseLoad({ cases = 4 } = {}) {
  const g = new Group();
  const k = new Kit();
  for (let i = 0; i < 3; i++) k.box(0.8, 0.022, 0.1, 0, 0.133, -0.55 + i * 0.55, C.wood);
  for (let i = 0; i < 5; i++) k.box(0.1 + (i === 2 ? 0 : 0), 0.022, 1.2, -0.35 + i * 0.175, 0.133, 0, C.wood);
  for (const x of [-0.35, 0, 0.35]) for (const z of [-0.55, 0, 0.55]) k.box(0.1, 0.078, 0.14, x, 0.083, z, C.woodDark);
  g.add(k.mesh());
  const mat = new MeshLambertMaterial({ map: cardboardTexture() });
  const box = instanced(mat, 8);
  const r = rng(11);
  let n = 0;
  for (let i = 0; i < cases; i++) {
    const layer = Math.floor(i / 2), row = i % 2;
    // LARGE_BOX: 0.787 (d) across the 0.8 m pallet, 0.47 (w) along it, 0.416 high
    setInstance(box, n++, 0, 0.144 + LARGE_BOX.h * (layer + 0.5), -0.3 + row * 0.6, LARGE_BOX.d, LARGE_BOX.h, LARGE_BOX.w, [0xb88b58, 0xa77b4f, 0xc49a6c][Math.floor(r() * 3)]);
  }
  commit(box, n);
  g.add(box);
  g.userData.setCases = count => { box.count = Math.min(n,Math.max(0,count)); };
  return g;
}

// ---------------------------------------------------------------------------------------------
// 2. Counterbalance forklift (open areas only: receiving, docks, loading)
// ---------------------------------------------------------------------------------------------
// Typical 2.5 t electric 4-wheel counterbalance class. Too wide and too long to turn in a 1.47 m aisle.
export const FORKLIFT = {
  width: 1.17, length: 2.35, lengthWithForks: 3.42, guardHeight: 2.15, mastLowered: 2.45,
  forkLength: 1.07, forkSpread: 0.9, maxForkHeight: 3.3, wheelbase: 1.4,
  frontWheelR: 0.32, rearWheelR: 0.25, maxSteer: 1.35,
  minAisleRightAngleStack: 3.9, // typical spec figure for this class
};

export function makeCounterbalanceForklift({ operator = true, variant = 1 } = {}) {
  const F = FORKLIFT;
  const group = new Group();
  group.name = "forklift";
  const frontZ = -0.55, rearZ = frontZ + F.wheelbase;

  const b = new Kit();
  // chassis and body panels
  b.box(1.1, 0.5, 1.9, 0, 0.5, 0.2, C.yellow);
  b.box(1.12, 0.14, 1.92, 0, 0.2, 0.2, C.black);                    // lower frame
  b.box(1.17, 0.12, 0.5, 0, 0.78, -0.45, C.yellow);                  // front fenders / step
  b.box(0.7, 0.04, 0.4, 0, 0.84, -0.48, C.charcoal);                 // floor plate
  // battery hood (electric) with seat
  b.box(1.0, 0.25, 0.95, 0, 0.88, 0.38, C.yellow);
  b.box(0.95, 0.02, 0.9, 0, 1.01, 0.38, C.charcoal);
  b.box(0.5, 0.1, 0.46, 0, 1.08, 0.42, C.black);                     // seat cushion
  b.box(0.48, 0.5, 0.1, 0, 1.38, 0.66, C.black);                     // backrest
  for (const sx of [-1, 1]) b.box(0.06, 0.18, 0.35, sx * 0.27, 1.2, 0.42, C.black); // armrests
  // counterweight (rounded rear) with tail lamps and grab handle
  b.box(1.16, 0.72, 0.42, 0, 0.62, 1.12, C.grey);
  b.cyl(0.58, 0.72, 0, 0.62, 1.25, C.grey, "y", 24);
  b.box(1.0, 0.06, 0.06, 0, 1.12, 1.42, C.black);
  for (const sx of [-1, 1]) b.box(0.1, 0.06, 0.02, sx * 0.4, 0.86, 1.6, C.red);
  // dashboard, steering column and wheel
  b.box(0.75, 0.3, 0.2, 0, 1.0, -0.62, C.charcoal);
  b.box(0.06, 0.35, 0.06, 0, 1.25, -0.42, C.black, { rx: -0.5 });
  b.torus(0.15, 0.018, 0, 1.43, -0.32, C.black, { rx: -1.1 });
  for (let i = 0; i < 3; i++) b.box(0.015, 0.2, 0.015, 0.28 + i * 0.05, 1.2, -0.58, C.black, { rx: -0.3 }); // hydraulic levers
  // overhead guard
  for (const sx of [-1, 1]) {
    b.box(0.06, 1.45, 0.06, sx * 0.52, 1.5, -0.58, C.black, { rx: 0.08 });
    b.box(0.07, 1.25, 0.07, sx * 0.52, 1.52, 0.9, C.black);
  }
  b.box(1.1, 0.05, 1.55, 0, F.guardHeight, 0.15, C.black);
  for (let i = 0; i < 6; i++) b.box(1.04, 0.04, 0.03, 0, F.guardHeight - 0.04, -0.5 + i * 0.26, C.charcoal);
  // lights
  for (const sx of [-1, 1]) {
    b.box(0.12, 0.08, 0.06, sx * 0.48, F.guardHeight - 0.08, -0.65, C.charcoal);
    b.box(0.1, 0.06, 0.01, sx * 0.48, F.guardHeight - 0.08, -0.685, 0xfff6d0);
  }
  // outer mast (tilt is not modelled; mast stays vertical)
  mastRails(b, { x: 0.36, z: -0.86, h: F.mastLowered - 0.05, color: C.charcoal });
  b.box(0.06, 1.9, 0.06, -0.2, 1.1, -0.83, C.black);                 // lift cylinder
  b.box(0.06, 1.9, 0.06, 0.2, 1.1, -0.83, C.black);
  // fixed axle hubs
  b.box(1.0, 0.12, 0.12, 0, F.frontWheelR, frontZ, C.black);
  b.box(0.9, 0.1, 0.12, 0, F.rearWheelR, rearZ, C.black);
  group.add(b.mesh());

  // inner mast stage
  const ik = new Kit();
  mastRails(ik, { x: 0.31, z: -0.9, h: F.mastLowered - 0.1, y0: 0.08, w: 0.07, d: 0.1, color: 0x34393e });
  const inner = ik.mesh();
  group.add(inner);

  // carriage with forks and load backrest
  const carriage = new Group();
  const ck = new Kit();
  ck.box(1.0, 0.1, 0.06, 0, 0.42, -0.97, C.charcoal);
  ck.box(1.0, 0.1, 0.06, 0, 0.1, -0.97, C.charcoal);
  for (let i = 0; i < 6; i++) ck.box(0.04, 1.15, 0.04, -0.45 + i * 0.18, 0.68, -0.97, C.charcoal);  // load backrest
  ck.box(1.0, 0.05, 0.05, 0, 1.25, -0.97, C.charcoal);
  for (const sx of [-1, 1]) {
    const fx = sx * (F.forkSpread / 2 - 0.06);
    ck.box(0.12, 0.5, 0.045, fx, 0.27, -1.02, C.galvDark);           // fork shank
    ck.box(0.12, 0.045, F.forkLength, fx, 0.0225, -1.04 - F.forkLength / 2, C.galvDark); // fork blade
  }
  carriage.add(ck.mesh());
  const loadAnchor = new Group();
  loadAnchor.position.set(0, 0.045, -1.05 - F.forkLength / 2);
  carriage.add(loadAnchor);
  group.add(carriage);

  // wheels: front pair on a common axle (1 mesh spins), rear steer wheels each on a kingpin
  const fk = new Kit();
  for (const sx of [-1, 1]) fk.wheel(F.frontWheelR, 0.22, sx * 0.46, 0, 0, C.rubber, C.grey);
  const front = fk.mesh();
  front.position.set(0, F.frontWheelR, frontZ);
  group.add(front);
  const rear = [-1, 1].map((sx) => {
    const pivot = new Group();
    pivot.position.set(sx * 0.4, F.rearWheelR, rearZ);
    const wk = new Kit();
    wk.wheel(F.rearWheelR, 0.17, 0, 0, 0, C.rubber, C.grey);
    const spin = wk.mesh();
    pivot.add(spin);
    group.add(pivot);
    return { pivot, spin };
  });

  const beacon = makeBeacon(group, 0, F.guardHeight + 0.025, 0.6);
  const spot = makeBlueSpot(group, 3.2); // reversing spot behind the truck
  let human = null;
  if (operator) {
    human = createHumanPicker(variant);
    human.group.rotation.y = Math.PI / 2;
    human.group.position.set(0, 0, 0.36);
    seatHuman(human, 1.13);
    group.add(human.group);
  }

  let forkH = 0, speed = 0, steer = 0, load = null;
  const api = {
    group, carriage, loadAnchor, operator: human, dims: F,
    get forkHeight() { return forkH; },
    setForkHeight(h) {
      forkH = Math.max(0, Math.min(F.maxForkHeight, h));
      carriage.position.y = forkH;
      mastStages([inner], forkH, forkH + 1.35, F.mastLowered);
      return forkH;
    },
    setLoad(mesh) {
      if (load) loadAnchor.remove(load);
      load = mesh || null;
      if (load) loadAnchor.add(load);
      return load;
    },
    get load() { return load; },
    // Rear-wheel steer angle in radians (positive turns the truck to its left when driving forward).
    setSteer(a) {
      steer = Math.max(-F.maxSteer, Math.min(F.maxSteer, a));
      rear.forEach((r) => { r.pivot.rotation.y = -steer; });
    },
    setDriving(v) { speed = v; spot.visible = v < -0.05; },
    setBeacon(on) { beacon.set(on); },
    update(dt, realDt = dt) { // wheel spin is cosmetic: wall clock, so it does not alias at 60x
      front.rotation.x -= (speed * realDt) / F.frontWheelR;
      rear.forEach((r) => { r.spin.rotation.x -= (speed * realDt) / F.rearWheelR; });
      beacon.update(realDt);
    },
  };
  api.setForkHeight(0);
  api.setBeacon(true);
  return api;
}

// ---------------------------------------------------------------------------------------------
// 3. Electric pallet jack (walkie, pedestrian-controlled)
// ---------------------------------------------------------------------------------------------
export const PALLET_JACK = {
  width: 0.72, length: 1.75, forkLength: 1.15, forkSpread: 0.56, forkLowered: 0.085, forkRaised: 0.205,
  tillerPivot: { y: 0.32, z: 0.52 },
};

export function makeElectricPalletJack() {
  const J = PALLET_JACK;
  const group = new Group();
  group.name = "pallet-jack";
  // chassis / power head (fixed height)
  const b = new Kit();
  b.box(0.72, 0.62, 0.42, 0, 0.42, 0.42, C.yellow);                 // power head + battery
  b.box(0.74, 0.12, 0.44, 0, 0.1, 0.42, C.black);
  b.box(0.6, 0.02, 0.36, 0, 0.74, 0.42, C.charcoal);
  b.box(0.3, 0.12, 0.02, 0.12, 0.55, 0.632, C.charcoal);            // battery gauge panel
  b.box(0.08, 0.04, 0.005, 0.07, 0.57, 0.643, 0x28c76f);
  b.box(0.04, 0.12, 0.04, -0.2, 0.8, 0.5, C.red);                   // emergency stop key
  for (const sx of [-1, 1]) b.cyl(0.05, 0.05, sx * 0.28, 0.05, 0.55, 0x2b6cb0, "x", 12); // stabiliser casters
  group.add(b.mesh());

  // forks (rise with lift) incl. tandem load rollers drawn inside the blade
  const forks = new Group();
  const fk = new Kit();
  for (const sx of [-1, 1]) {
    const x = sx * (J.forkSpread / 2 - 0.08);
    fk.box(0.16, 0.06, J.forkLength, x, 0.03, 0.21 - J.forkLength / 2 - 0.02, C.yellowDark);
    fk.box(0.17, 0.02, 0.1, x, 0.01, -0.94, C.black);              // fork tip entry rollers
    fk.cyl(0.04, 0.1, x, -0.035, -0.82, 0x2b6cb0, "x", 10);         // load roller (stays on floor visually)
  }
  fk.box(0.6, 0.35, 0.06, 0, 0.19, 0.2, C.yellow);                   // fork frame backplate
  forks.add(fk.mesh());
  forks.position.y = J.forkLowered - 0.06;
  const loadAnchor = new Group();
  loadAnchor.position.set(0, 0.06, -0.35);
  forks.add(loadAnchor);
  group.add(forks);

  // tiller: steering head (drive wheel turns with it) + tilting arm
  const steerPivot = new Group();
  steerPivot.position.set(0, 0, J.tillerPivot.z);
  const dk = new Kit();
  dk.wheel(0.115, 0.08, 0, 0.115, 0, C.rubber, C.grey);
  const drive = dk.mesh();
  steerPivot.add(drive);
  const arm = new Group();
  arm.position.y = J.tillerPivot.y; // handle head ~1.2 m above the floor
  const ak = new Kit();
  ak.box(0.06, 0.9, 0.06, 0, 0.45, 0, C.black);
  ak.box(0.3, 0.12, 0.1, 0, 0.94, 0, C.charcoal);                    // handle head with butterfly controls
  for (const sx of [-1, 1]) ak.box(0.06, 0.05, 0.14, sx * 0.17, 0.94, 0, C.yellow);
  ak.box(0.08, 0.04, 0.04, 0, 1.0, -0.06, 0x2f7dff);                // belly-reversing button
  const armMesh = ak.mesh();
  arm.add(armMesh);
  arm.rotation.x = 0.35; // tiller tilted towards the operator (+z) in the drive zone
  steerPivot.add(arm);
  group.add(steerPivot);

  let lift = 0, speed = 0, load = null;
  const api = {
    group, loadAnchor, dims: J,
    // t in [0,1]: lowered -> raised (12 cm of lift)
    setLift(t) {
      lift = Math.max(0, Math.min(1, t));
      forks.position.y = J.forkLowered - 0.06 + lift * (J.forkRaised - J.forkLowered);
    },
    get lift() { return lift; },
    setLoad(mesh) {
      if (load) loadAnchor.remove(load);
      load = mesh || null;
      if (load) loadAnchor.add(load);
      return load;
    },
    setSteer(a) { steerPivot.rotation.y = Math.max(-1.4, Math.min(1.4, a)); },
    setTillerTilt(a) { arm.rotation.x = a; },
    setDriving(v) { speed = v; },
    update(dt, realDt = dt) { drive.rotation.x -= (speed * realDt) / 0.115; },
  };
  return api;
}

// ---------------------------------------------------------------------------------------------
// 4. Semi-trailer (with tractor) or box truck at a dock door
// ---------------------------------------------------------------------------------------------
// Local frame: rear door sill centre at z = 0 on the dock floor plane (y = 0 = trailer bed),
// body extends to +z, so the open rear (-z) faces the building. Wheels hang below y = 0 because the
// simulator's hall floor is the dock floor; see alignTrailerToDock() in outbound.js.
// Slot grid: 1.2 x 1.0 m pallets, 2 across (1.2 m across the width) x N deep, loaded nose first.
export const TRAILER_TYPES = {
  semi: { name: "13.6 m semi-trailer", length: 13.6, width: 2.55, height: 4.0, inner: { length: 13.4, width: 2.46, height: 2.7 }, bedHeight: 1.2, rows: 13, across: 2 },
  box: { name: "7.2 m box truck", length: 7.4, width: 2.5, height: 3.6, inner: { length: 7.1, width: 2.42, height: 2.4 }, bedHeight: 1.1, rows: 7, across: 2 },
};
export const PALLET_SLOT = { across: 1.2, along: 1.0 };

export function makeTrailer({ type = "semi", tractor = true, seed = 5 } = {}) {
  const T = TRAILER_TYPES[type];
  const L = T.length, W = T.width, IW = T.inner.width, IH = T.inner.height, bed = T.bedHeight;
  const group = new Group();
  group.name = "trailer-" + type;
  const wallT = (W - IW) / 2;
  const bodyColor = type === "semi" ? C.trailer : 0xf4f5f6;

  // static: floor, chassis, wheels, nose wall, left wall (+x), rear frame
  const s = new Kit();
  s.box(W, 0.12, L, 0, -0.06, L / 2, C.charcoal);                       // floor deck
  s.box(IW, 0.01, T.inner.length, 0, 0.005, L / 2, 0x8a6a48);           // hardwood floor boards
  s.box(W, IH + 0.25, 0.1, 0, IH / 2 + 0.1, L - 0.05, bodyColor);       // nose wall
  s.box(wallT, IH + 0.2, L, W / 2 - wallT / 2, IH / 2 + 0.1, L / 2, bodyColor);  // +x side wall
  for (let i = 0; i < Math.floor(L / 0.6); i++) s.box(0.02, IH, 0.06, IW / 2 - 0.01, IH / 2, 0.4 + i * 0.6, 0xcfd4d8); // logistic posts
  // rear door frame (always visible)
  for (const sx of [-1, 1]) s.box(0.12, IH + 0.25, 0.12, sx * (W / 2 - 0.06), IH / 2 + 0.1, 0.06, C.galvDark);
  s.box(W, 0.2, 0.12, 0, IH + 0.15, 0.06, C.galvDark);
  s.box(W, 0.16, 0.14, 0, -0.08, 0.07, C.black);                         // rear sill
  // under-ride bar, lights, chassis rails
  s.box(W - 0.2, 0.12, 0.12, 0, -bed + 0.5, 0.15, C.red);
  for (const sx of [-1, 1]) {
    s.box(0.22, 0.12, 0.04, sx * (W / 2 - 0.25), -0.25, 0.0, C.red);
    s.box(0.18, 0.3, L - 1.2, sx * 0.5, -0.27, L / 2 + 0.3, C.black);
  }
  // wheels / axles: semi = tri-axle at the rear, box truck = rear axle + front axle under the cab
  const wr = 0.5;
  const axleZs = type === "semi" ? [1.6, 2.95, 4.3] : [1.6];
  for (const z of axleZs) for (const sx of [-1, 1]) {
    s.wheel(wr, 0.28, sx * (W / 2 - 0.3), -bed + wr, z, C.rubber, C.galv);
    s.wheel(wr, 0.28, sx * (W / 2 - 0.6), -bed + wr, z, C.rubber, C.galv);
  }
  if (type === "semi") {
    // landing gear legs + king-pin plate; optional tractor unit
    for (const sx of [-1, 1]) s.box(0.12, bed - 0.2, 0.12, sx * 0.9, -bed / 2 - 0.05, L - 3.0, C.black);
    if (tractor) {
      const tz = L - 1.8; // fifth wheel under the trailer nose
      s.box(2.45, 0.35, 6.2, 0, -bed + 0.85, tz + 1.8, C.black);           // tractor frame
      for (const z of [tz - 0.1, tz + 1.25]) for (const sx of [-1, 1]) s.wheel(wr, 0.3, sx * 0.95, -bed + wr, z, C.rubber, C.galv);
      const cz = tz + 3.8;
      s.box(2.45, 2.9, 2.3, 0, -bed + 2.3, cz, C.cab);                     // cab
      s.box(2.4, 0.9, 0.02, 0, -bed + 2.85, cz + 1.16, C.glass);           // windscreen
      s.box(2.46, 0.55, 2.32, 0, -bed + 0.85, cz, C.charcoal);             // bumper / steps
      for (const z of [cz]) for (const sx of [-1, 1]) s.wheel(wr, 0.3, sx * 0.95, -bed + wr, z - 0.2, C.rubber, C.galv);
      for (const sx of [-1, 1]) s.box(0.04, 0.45, 0.25, sx * 1.3, -bed + 2.7, cz + 0.9, C.black); // mirrors
    }
  } else {
    // integral cab for the box truck
    const cz = L + 1.1;
    s.box(2.3, 1.2, 2.2, 0, -bed + 0.7, cz, C.charcoal);
    s.box(2.3, 1.55, 2.0, 0, -bed + 2.05, cz - 0.1, 0xf4f5f6);
    s.box(2.2, 0.8, 0.02, 0, -bed + 2.2, cz + 0.91, C.glass);
    for (const sx of [-1, 1]) s.wheel(wr, 0.3, sx * (W / 2 - 0.35), -bed + wr, cz, C.rubber, C.galv);
  }
  const shell = s.mesh();
  group.add(shell);

  // cutaway part: roof + -x side wall (hidden to look inside)
  const ck = new Kit();
  ck.box(W, 0.12, L, 0, IH + 0.26, L / 2, bodyColor);
  ck.box(wallT, IH + 0.2, L, -(W / 2 - wallT / 2), IH / 2 + 0.1, L / 2, bodyColor);
  ck.box(0.01, 0.5, L - 1, -W / 2 - 0.005, IH * 0.55, L / 2, type === "semi" ? 0x2c5f8a : 0xd64545); // livery stripe
  const cutaway = ck.mesh();
  group.add(cutaway);

  // rear swing doors, hinged at the outer posts; opened = folded 270 deg against the sides
  const doors = [-1, 1].map((sx) => {
    const hinge = new Group();
    hinge.position.set(sx * (W / 2), 0, 0);
    const dk = new Kit();
    const dw = W / 2 - 0.01;
    dk.box(dw, IH + 0.1, 0.05, -sx * dw / 2, IH / 2 + 0.05, -0.03, bodyColor);
    for (const y of [0.4, IH - 0.3]) dk.box(0.04, 0.08, 0.04, -sx * (dw - 0.25), y, -0.07, C.galvDark);   // lock bars
    dk.box(0.03, IH, 0.03, -sx * (dw - 0.25), IH / 2, -0.08, C.galv);
    hinge.add(dk.mesh());
    group.add(hinge);
    return { hinge, sx };
  });

  // cargo: instanced pallets, stacked cartons, stretch-wrap film
  const capacity = T.rows * T.across;
  const pk = new Kit();
  for (let i = 0; i < 5; i++) pk.box(1.2, 0.022, 0.13, 0, 0.133, -0.43 + i * 0.215, C.wood);
  for (const x of [-0.55, 0, 0.55]) pk.box(0.1, 0.078, 1.0, x, 0.083, 0, C.woodDark);
  for (const z of [-0.43, 0, 0.43]) pk.box(1.2, 0.022, 0.13, 0, 0.033, z, C.wood);
  const palletMesh = instanced(new MeshLambertMaterial({ color: 0xffffff, vertexColors: true }), capacity, { geometry: pk.geometry() });
  const cargoMesh = instanced(new MeshLambertMaterial({ map: cardboardTexture() }), capacity);
  const wrapMesh = instanced(new MeshLambertMaterial({ color: 0xe6eef4, transparent: true, opacity: 0.28, depthWrite: false }), capacity, { cast: false });
  group.add(palletMesh, cargoMesh, wrapMesh);

  const r = rng(seed);
  const loads = Array.from({ length: capacity }, () => ({ h: 0.9 + r() * 0.75, color: [0xb88b58, 0xa77b4f, 0xc49a6c, 0xb0844f][Math.floor(r() * 4)] }));
  // slot i: row from the nose (i / across), side (i % across)
  const slotLocal = (i) => {
    const row = Math.floor(i / T.across), side = i % T.across;
    return {
      x: (side - (T.across - 1) / 2) * PALLET_SLOT.across * 1.01,
      y: 0,
      z: L - 0.15 - (row + 0.5) * PALLET_SLOT.along * 1.01,
    };
  };
  let count = 0;
  function sync() {
    for (let i = 0; i < count; i++) {
      const p = slotLocal(i), ld = loads[i];
      setInstance(palletMesh, i, p.x, p.y, p.z, 1, 1, 1, 0xffffff); // 1.2 m across, 1.0 m along the slot
      setInstance(cargoMesh, i, p.x, 0.144 + ld.h / 2, p.z, 1.16, ld.h, 0.96, ld.color);
      setInstance(wrapMesh, i, p.x, 0.144 + ld.h / 2, p.z, 1.2, ld.h + 0.03, 1.0, 0xffffff);
    }
    commit(palletMesh, count);
    commit(cargoMesh, count);
    commit(wrapMesh, count);
  }

  let doorT = 0;
  const api = {
    group, dims: T, capacity, slotLocal,
    get count() { return count; },
    // returns the slot index filled, or -1 when full
    addPallet() { if (count >= capacity) return -1; count++; sync(); return count - 1; },
    removePallet() { if (!count) return -1; count--; sync(); return count; },
    setPalletCount(n) { count = Math.max(0, Math.min(capacity, n | 0)); sync(); },
    // t in [0,1]: closed -> fully open (doors folded back against the sides)
    setDoors(t) {
      doorT = Math.max(0, Math.min(1, t));
      doors.forEach(({ hinge, sx }) => { hinge.rotation.y = -sx * doorT * Math.PI * 1.5; }); // swing out (-z), fold back along the side
    },
    get doors() { return doorT; },
    setCutaway(on) { cutaway.visible = !on; },
    update() {},
  };
  api.setDoors(0);
  api.setPalletCount(0);
  return api;
}
