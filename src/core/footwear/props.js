// Decorative warehouse equipment built from primitives. None of it comes from the dataset
// except the idea that pickers use trolleys (paper sec. 3.3) and levels 3-4 are served by forklifts.
import {
  BoxGeometry, CanvasTexture, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, MeshLambertMaterial, MeshPhongMaterial, MeshStandardMaterial, PlaneBufferGeometry,
  DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, ShaderMaterial,
} from "three";
import { cardboardTexture } from "./textures";
import { instancedBoxes } from "./util3d";
import { OrderToteAllocator, TOTE_COLORS, TOTE_LABELS } from "./routing";

const mats = {};
const mat = (key, make) => mats[key] || (mats[key] = make());
export const sharedLambert = (color) => mat(`l${color}`, () => new MeshLambertMaterial({ color }));
const lambert = sharedLambert;
export const sharedCardboard = (color) => mat(`c${color}`, () => new MeshLambertMaterial({ color, map: cardboardTexture() }));
const cardboard = sharedCardboard;
const brushed = () => mat("brushed", () => new MeshStandardMaterial({ color: 0xaab8c1, roughness: 0.45, metalness: 0.3 }));
const wrapMat = () => mat("wrap", () => new MeshPhongMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, shininess: 90, depthWrite: false }));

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
  const w = box(g, 1.22, layers * 0.41 + 0.02, 1.02, 0, 0.144 + (layers * 0.41) / 2, 0, wrapMat(), false);
  w.receiveShadow = false;
  return g;
}

export function makePackingTable() {
  const g = new Group();
  const top = lambert(0xc8b38e), steel = brushed(), black = lambert(0x1c1c1c);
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

// ---------- Dynamic wave-picking trolley (3 shelves, 8 color-coded labeled order totes A-H + spill I) ----------
// Local origin on the floor at trolley center; push handle is on the -X end so the picker at x=0 grips it.
const TROLLEY_SHELF_YS = [0.20, 0.57, 0.94];
export const TROLLEY_BOX = { w: 0.285, h: 0.135, d: 0.232 };
// Compartment index 0..8 -> [shelfIdx, col] (top shelf 0..2, mid shelf 3..5, bottom shelf 6..8)
const COMPARTMENT_LAYOUT = [
  [2, 0], [2, 1], [2, 2],
  [1, 0], [1, 1], [1, 2],
  [0, 0], [0, 1], [0, 2],
];

export function compartmentCenterLocal(compIdx) {
  const [shelfIdx, col] = COMPARTMENT_LAYOUT[Math.max(0, Math.min(8, compIdx))];
  return {
    x: -0.36 + col * 0.36,
    y: TROLLEY_SHELF_YS[shelfIdx],
    z: 0,
  };
}

export function compartmentSlotLocal(compIdx, slotInTote) {
  const base = compartmentCenterLocal(compIdx);
  const k = Math.max(0, Math.min(3, slotInTote));
  const row = k % 2;
  const layer = Math.floor(k / 2);
  return {
    x: base.x,
    y: base.y + 0.024 + TROLLEY_BOX.h / 2 + layer * (TROLLEY_BOX.h + 0.004),
    z: -0.125 + row * 0.25,
  };
}

export function trolleySlotLocal(index) {
  const idx = Math.max(0, Math.min(35, index));
  return compartmentSlotLocal(Math.floor(idx / 4), idx % 4);
}

const trolleyWheelGeo = new CylinderGeometry(0.06, 0.06, 0.04, 12);
trolleyWheelGeo.rotateX(Math.PI / 2);
const trolleyBoxGeo = new BoxGeometry(TROLLEY_BOX.w, TROLLEY_BOX.h, TROLLEY_BOX.d);
const unitBoxGeo = new BoxGeometry(1, 1, 1);

// Shared 9-tile canvas atlas for crisp tote letter tags ("A".."I") — 1 draw call per active trolley.
let sharedToteTagTex = null;
function toteTagTexture() {
  if (sharedToteTagTex) return sharedToteTagTex;
  const c = document.createElement("canvas");
  c.width = 576; // 9 * 64
  c.height = 64;
  const g = c.getContext("2d");
  for (let i = 0; i < 9; i++) {
    const ox = i * 64;
    const colHex = "#" + TOTE_COLORS[i].toString(16).padStart(6, "0");
    g.fillStyle = "#ffffff";
    g.fillRect(ox + 2, 4, 60, 56);
    g.fillStyle = colHex;
    g.fillRect(ox + 6, 8, 52, 48);
    g.fillStyle = "#ffffff";
    g.font = 'bold 36px "Pretendard Variable", Segoe UI, Arial, sans-serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(TOTE_LABELS[i], ox + 32, 34);
  }
  sharedToteTagTex = new CanvasTexture(c);
  sharedToteTagTex.minFilter = LinearFilter;
  sharedToteTagTex.magFilter = LinearFilter;
  sharedToteTagTex.flipY = false;
  return sharedToteTagTex;
}

function createToteTagMesh() {
  const base = new PlaneBufferGeometry(0.11, 0.09);
  const geo = new InstancedBufferGeometry();
  geo.index = base.index;
  geo.attributes.position = base.attributes.position;
  geo.attributes.uv = base.attributes.uv;
  base.dispose();

  const max = 18; // 9 compartments x 2 sides (+Z and -Z)
  const posArr = new Float32Array(max * 3);
  const tileArr = new Float32Array(max);
  const aPos = new InstancedBufferAttribute(posArr, 3);
  const aTile = new InstancedBufferAttribute(tileArr, 1);
  geo.setAttribute("aOffset", aPos);
  geo.setAttribute("aTile", aTile);
  geo.instanceCount = 0;

  const mat = new ShaderMaterial({
    uniforms: { uMap: { value: toteTagTexture() } },
    vertexShader: `
      attribute vec3 aOffset;
      attribute float aTile;
      varying vec2 vUv;
      void main() {
        vec3 p = position + aOffset;
        vUv = vec2((aTile + uv.x) / 9.0, 1.0 - uv.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      varying vec2 vUv;
      void main() {
        gl_FragColor = texture2D(uMap, vUv);
      }
    `,
    side: DoubleSide,
  });

  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, posArr, tileArr, aPos, aTile };
}

export function makePickingTrolley() {
  const g = new Group();
  const frameItems = [];
  for (const x of [-0.54, 0.54]) for (const z of [-0.27, 0.27]) {
    frameItems.push({ x, y: 0.56, z, sx: 0.032, sy: 0.98, sz: 0.032 });
  }
  // Push-handle at -X end (height 1.02 m, right at picker hand height)
  frameItems.push({ x: -0.59, y: 1.02, z: 0, sx: 0.032, sy: 0.032, sz: 0.57 });
  for (const z of [-0.27, 0.27]) {
    frameItems.push({ x: -0.565, y: 1.02, z, sx: 0.07, sy: 0.030, sz: 0.030 });
    frameItems.push({ x: -0.54, y: 0.98, z, sx: 0.032, sy: 0.09, sz: 0.032 });
  }
  // Caster mounting brackets & side rails
  for (const x of [-0.46, 0.46]) for (const z of [-0.26, 0.26]) {
    frameItems.push({ x, y: 0.135, z, sx: 0.055, sy: 0.09, sz: 0.048 });
  }
  // Dedicated PBR materials (never shared with non-instanced Meshes — avoids Three.js r124 shader cache conflict)
  g.add(instancedBoxes(new MeshStandardMaterial({ color: 0xb2bac2, roughness: 0.36, metalness: 0.48 }), frameItems));

  // Rubberized dark grip sleeves on the handle bar & corner rubber bumpers
  const rubberItems = [
    { x: -0.59, y: 1.02, z: -0.18, sx: 0.040, sy: 0.040, sz: 0.16 },
    { x: -0.59, y: 1.02, z: 0.18, sx: 0.040, sy: 0.040, sz: 0.16 },
  ];
  for (const x of [-0.56, 0.56]) for (const z of [-0.29, 0.29]) {
    rubberItems.push({ x, y: 0.20, z, sx: 0.045, sy: 0.042, sz: 0.045 });
  }
  g.add(instancedBoxes(new MeshStandardMaterial({ color: 0x22262a, roughness: 0.85, metalness: 0.05 }), rubberItems));

  const shelfItems = TROLLEY_SHELF_YS.map((y) => ({ x: 0, y, z: 0, sx: 1.12, sy: 0.024, sz: 0.58 }));
  g.add(instancedBoxes(new MeshStandardMaterial({ color: 0x454d55, roughness: 0.52, metalness: 0.28 }), shelfItems));

  const wheels = [];
  const hubs = [];
  for (const x of [-0.46, 0.46]) for (const z of [-0.26, 0.26]) {
    wheels.push({ x, y: 0.06, z, sx: 1, sy: 1, sz: 1 });
    hubs.push({ x, y: 0.06, z, sx: 0.45, sy: 0.45, sz: 1.12 });
  }
  g.add(instancedBoxes(new MeshStandardMaterial({ color: 0x181a1c, roughness: 0.82, metalness: 0.08 }), wheels, { geometry: trolleyWheelGeo }));
  g.add(instancedBoxes(new MeshStandardMaterial({ color: 0x8e969e, roughness: 0.35, metalness: 0.65 }), hubs, { geometry: trolleyWheelGeo }));

  // 4-walled color-coded open-top order tote bins (5 parts x 9 totes = 45 instances in 1 draw call)
  const toteMat = new MeshLambertMaterial({ color: 0xffffff });
  const toteTrays = new InstancedMesh(unitBoxGeo, toteMat, 45);
  toteTrays.setColorAt(0, new Color(TOTE_COLORS[0]));
  toteTrays.count = 0;
  toteTrays.visible = false;
  toteTrays.frustumCulled = false;
  g.add(toteTrays);

  // Crisp letter tags ("A".."H") mounted on both +Z and -Z faces of every active tote (1 draw call)
  const tagMesh = createToteTagMesh();
  g.add(tagMesh.mesh);

  const loadedMat = new MeshLambertMaterial({ map: cardboardTexture() });
  const loaded = new InstancedMesh(trolleyBoxGeo, loadedMat, 36);
  loaded.setColorAt(0, new Color(0xffffff)); // allocate instanceColor before first shader compile
  loaded.count = 0;
  loaded.castShadow = true;
  loaded.receiveShadow = true;
  loaded.frustumCulled = false;
  g.add(loaded);

  const allocator = new OrderToteAllocator();
  const m = new Matrix4();
  const c = new Color();
  const legacyColors = [];
  let orderMode = false;

  function syncToteVisuals() {
    if (!orderMode || !allocator.totes.length) {
      toteTrays.count = 0;
      toteTrays.visible = false;
      tagMesh.mesh.visible = false;
      tagMesh.mesh.geometry.instanceCount = 0;
      return;
    }
    let idx = 0;
    let tagN = 0;
    const wallH = 0.20;
    const wallT = 0.015;
    for (const tote of allocator.totes) {
      const base = compartmentCenterLocal(tote.index);
      c.setHex(tote.colorHex);
      // 1. Tote floor base
      m.makeScale(0.335, 0.014, 0.55);
      m.setPosition(base.x, base.y + 0.018, 0);
      toteTrays.setMatrixAt(idx, m);
      toteTrays.setColorAt(idx, c);
      idx++;
      // 2 & 3. Front (+Z) and back (-Z) colored bin walls (boxes sit cleanly INSIDE these walls!)
      for (const sz of [-0.272, 0.272]) {
        m.makeScale(0.335, wallH, wallT);
        m.setPosition(base.x, base.y + 0.018 + wallH / 2, sz);
        toteTrays.setMatrixAt(idx, m);
        toteTrays.setColorAt(idx, c);
        idx++;
      }
      // 4 & 5. Left (-X) and right (+X) colored bin side dividers
      for (const sx of [-0.162, 0.162]) {
        m.makeScale(wallT, wallH, 0.55);
        m.setPosition(base.x + sx, base.y + 0.018 + wallH / 2, 0);
        toteTrays.setMatrixAt(idx, m);
        toteTrays.setColorAt(idx, c);
        idx++;
      }
      // Letter tags on both +Z and -Z exterior faces of the colored tote wall
      const tileIdx = Math.max(0, TOTE_LABELS.indexOf(tote.baseLabel));
      for (const sz of [-0.286, 0.286]) {
        tagMesh.posArr[tagN * 3] = base.x;
        tagMesh.posArr[tagN * 3 + 1] = base.y + 0.12;
        tagMesh.posArr[tagN * 3 + 2] = sz;
        tagMesh.tileArr[tagN] = tileIdx;
        tagN++;
      }
    }
    toteTrays.count = idx;
    toteTrays.visible = idx > 0;
    toteTrays.instanceMatrix.needsUpdate = true;
    if (toteTrays.instanceColor) toteTrays.instanceColor.needsUpdate = true;

    tagMesh.mesh.geometry.instanceCount = tagN;
    tagMesh.mesh.visible = tagN > 0;
    tagMesh.aPos.needsUpdate = true;
    tagMesh.aTile.needsUpdate = true;
  }

  function syncBoxes() {
    if (orderMode) {
      let n = 0;
      for (const tote of allocator.totes) {
        for (let i = 0; i < tote.boxes.length && n < 36; i++) {
          const p = compartmentSlotLocal(tote.index, i);
          m.makeTranslation(p.x, p.y, p.z);
          loaded.setMatrixAt(n, m);
          loaded.setColorAt(n, c.copy(tote.boxes[i].color));
          n++;
        }
      }
      loaded.count = n;
    } else {
      loaded.count = legacyColors.length;
      for (let i = 0; i < legacyColors.length; i++) {
        const p = trolleySlotLocal(i);
        m.makeTranslation(p.x, p.y, p.z);
        loaded.setMatrixAt(i, m);
        loaded.setColorAt(i, c.copy(legacyColors[i]));
      }
    }
    loaded.instanceMatrix.needsUpdate = true;
    if (loaded.instanceColor) loaded.instanceColor.needsUpdate = true;
  }

  return {
    group: g,
    loaded,
    toteTrays,
    allocator,
    get count() { return orderMode ? allocator.totalBoxes : legacyColors.length; },
    clear() {
      orderMode = false;
      allocator.reset();
      legacyColors.length = 0;
      loaded.count = 0;
      toteTrays.count = 0;
      toteTrays.visible = false;
      tagMesh.mesh.visible = false;
      tagMesh.mesh.geometry.instanceCount = 0;
    },
    assignOrders(stops) {
      orderMode = true;
      legacyColors.length = 0;
      allocator.assignBatch(stops);
      syncToteVisuals();
      syncBoxes();
      return allocator.totes;
    },
    getOrderMeta(orderId) {
      return orderMode ? allocator.getOrderMeta(orderId) : null;
    },
    nextSlotForOrder(orderId) {
      if (!orderMode) return trolleySlotLocal(legacyColors.length);
      const peek = allocator.peekSlotFor(orderId);
      const pos = compartmentSlotLocal(peek.compartmentIndex, peek.slotInTote);
      return { ...pos, compartmentIndex: peek.compartmentIndex, tote: peek.tote };
    },
    placeOrderBox(orderId, color, targetCompartmentIndex = null) {
      if (!orderMode) {
        if (legacyColors.length < 36) legacyColors.push(color.clone());
        syncBoxes();
        return null;
      }
      const res = allocator.placeBox(orderId, color.clone(), targetCompartmentIndex);
      syncBoxes();
      return res;
    },
    popNextOrderBox() {
      if (!orderMode) {
        if (!legacyColors.length) return null;
        const out = legacyColors.pop();
        syncBoxes();
        return { color: out, orderId: "ORD", toteLabel: "A" };
      }
      const item = allocator.popNextBoxByOrder();
      syncBoxes();
      return item;
    },
    pushBox(color) {
      if (legacyColors.length >= 36) return;
      orderMode = false;
      legacyColors.push(color.clone());
      syncBoxes();
    },
    popBox() {
      if (!legacyColors.length) return null;
      const out = legacyColors.pop();
      syncBoxes();
      return out;
    },
    nextSlotLocal() { return trolleySlotLocal(legacyColors.length); },
  };
}

// ---------- Additional illustrative warehouse equipment (batched by building.js) ----------

// Vertical stack of empty wooden EUR pallets (h = count * 0.144 m)
export function makeEmptyPalletStack(count = 7) {
  const g = new Group();
  const wood = lambert(0xb48c5c), woodDark = lambert(0x8f6c43);
  for (let n = 0; n < count; n++) {
    const base = n * 0.144;
    for (let i = 0; i < 4; i++) box(g, 1.2, 0.022, 0.15, 0, base + 0.133, -0.42 + i * 0.28, wood);
    for (const x of [-0.55, 0, 0.55]) box(g, 0.1, 0.078, 1.0, x, base + 0.083, 0, woodDark);
    for (const z of [-0.42, 0.42]) box(g, 1.2, 0.022, 0.14, 0, base + 0.033, z, wood);
  }
  return g;
}

// Palletized flat-packed corrugated carton blanks + strapping bands
export function makeCartonMaterialStack({ height = 1.25 } = {}) {
  const g = makePallet();
  const kraft = lambert(0xad8152), kraftLight = lambert(0xc49a6c), strap = lambert(0x1f2428);
  const layers = Math.max(3, Math.round(height / 0.14));
  const step = height / layers;
  for (let i = 0; i < layers; i++) {
    box(g, 1.14, step - 0.008, 0.94, 0, 0.144 + (i + 0.5) * step, 0, i % 2 ? kraftLight : kraft);
  }
  for (const x of [-0.32, 0.32]) box(g, 0.025, height + 0.02, 0.96, x, 0.144 + height / 2, 0, strap, false);
  return g;
}

// Industrial forklift battery charger cabinet with status LEDs and cable hook
export function makeBatteryCharger() {
  const g = new Group();
  const cabinet = lambert(0x2f4356), accent = lambert(0xf2b400), dark = lambert(0x1c1c1c), led = lambert(0x28c76f);
  box(g, 0.72, 1.48, 0.62, 0, 0.74, 0, cabinet);
  box(g, 0.74, 0.14, 0.64, 0, 1.44, 0, accent);
  box(g, 0.52, 0.28, 0.04, 0, 1.14, 0.31, dark, false);         // control panel
  box(g, 0.14, 0.06, 0.05, -0.12, 1.18, 0.31, led, false);      // green ready LED
  box(g, 0.28, 0.24, 0.08, 0, 0.62, 0.33, dark);                // coiled cable reel
  return g;
}

// Manual/electric walkie pallet jack (local forward = -Z)
export function makePalletJack() {
  const g = new Group();
  const orange = lambert(0xe86f1c), dark = lambert(0x222629), black = lambert(0x161616);
  box(g, 0.54, 0.36, 0.42, 0, 0.22, 0.48, orange);              // hydraulic body
  for (const x of [-0.18, 0.18]) box(g, 0.15, 0.06, 1.15, x, 0.08, -0.25, orange); // forks
  box(g, 0.05, 0.92, 0.05, 0, 0.74, 0.60, dark);                // tiller shaft
  box(g, 0.34, 0.05, 0.08, 0, 1.18, 0.60, black);               // handle grip
  cyl(g, 0.08, 0.12, 0, 0.08, 0.55, black, "x", 10);            // steer wheel
  return g;
}

// Turntable pallet stretch-wrapper machine (illustrative consolidation equipment)
export function makeStretchWrapper() {
  const g = new Group();
  const yellow = lambert(0xf2b400), grey = lambert(0x4d545b), steel = brushed(), film = lambert(0xdce6ee);
  cyl(g, 0.85, 0.09, 0, 0.045, 0, grey, "y", 20);               // turntable base
  box(g, 0.34, 2.35, 0.38, -1.02, 1.18, 0, yellow);             // vertical mast
  box(g, 0.48, 0.12, 0.56, -1.02, 0.06, 0, grey);               // mast plinth
  box(g, 0.24, 0.52, 0.30, -0.78, 1.12, 0, grey);               // film carriage
  cyl(g, 0.08, 0.48, -0.74, 1.12, 0.16, film, "y", 12);         // stretch film roll
  box(g, 0.36, 0.42, 0.24, -1.02, 1.42, 0.24, steel);           // operator control box
  const p = makeWrappedPallet({ layers: 2, colour: 0xb88b58 });
  p.position.set(0, 0.09, 0);
  g.add(p);
  return g;
}

// Gravity roller conveyor section (length 2.4 m along X, width 0.62 m)
export function makeConveyorSection({ length = 2.4, withBoxes = true } = {}) {
  const g = new Group();
  const frame = lambert(0x2f5a78), steel = brushed();
  for (const z of [-0.31, 0.31]) {
    box(g, length, 0.09, 0.04, 0, 0.82, z, frame);              // side rails
    for (const x of [-length / 2 + 0.18, length / 2 - 0.18]) {
      box(g, 0.05, 0.80, 0.05, x, 0.40, z, frame);              // legs
    }
  }
  const rollers = Math.max(4, Math.floor(length / 0.22));
  for (let i = 0; i < rollers; i++) {
    const x = -length / 2 + 0.12 + (i / (rollers - 1)) * (length - 0.24);
    box(g, 0.045, 0.045, 0.58, x, 0.84, 0, steel, false);
  }
  if (withBoxes) {
    box(g, 0.38, 0.16, 0.34, -0.45, 0.94, 0, cardboard(0xb58757));
    box(g, 0.38, 0.16, 0.34, 0.55, 0.94, 0.02, cardboard(0xc49a6c));
  }
  return g;
}

// Stacked plastic return/sortation totes
export function makeToteStack({ count = 4, color = 0x2c5f8a } = {}) {
  const g = new Group();
  const tote = lambert(color), rim = lambert(0x1d3f5c);
  for (let i = 0; i < count; i++) {
    const y = i * 0.27;
    box(g, 0.60, 0.24, 0.40, 0, y + 0.12, 0, tote);
    box(g, 0.63, 0.03, 0.43, 0, y + 0.25, 0, rim, false);
  }
  return g;
}

// Standing supervisor / dispatch / QC podium with monitor
export function makeSupervisorStand() {
  const g = new Group();
  const frame = lambert(0x3a4754), top = lambert(0xc8b38e), black = lambert(0x1c1c1c);
  box(g, 0.95, 1.05, 0.62, 0, 0.525, 0, frame);
  box(g, 1.02, 0.04, 0.68, 0, 1.07, 0, top);
  box(g, 0.05, 0.24, 0.05, -0.18, 1.20, -0.14, black);
  box(g, 0.48, 0.30, 0.03, -0.18, 1.38, -0.12, black);
  box(g, 0.43, 0.25, 0.005, -0.18, 1.38, -0.102, mat("screen", () => new MeshBasicMaterial({ color: 0x4f86c6 })), false);
  box(g, 0.28, 0.02, 0.22, 0.22, 1.10, 0.08, lambert(0xf0f2f4), false); // manifest clipboard
  return g;
}
