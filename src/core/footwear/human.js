// Procedural articulated human warehouse worker (~1.76 m tall) built as a single SkinnedMesh.
// High-detail lofted anatomy & warehouse gear (hi-vis vest with pockets, zipper, reflective bands,
// ID badge, utility belt with buckle & holster, cargo trousers with knee pads, steel-toe work boots,
// work gloves, sculpted face & safety cap) and a 23-bone skeleton (including clavicles, fingers,
// and toe-off joints) with exact analytical floor-contact grounding. 1 draw call per worker.
import {
  Bone, BufferGeometry, Color, Float32BufferAttribute, Group, MeshPhongMaterial,
  Skeleton, SkinnedMesh, Uint16BufferAttribute,
} from "three";

const PALETTES = [
  { vest: 0xb6d41c, shirt: 0x1a324b, pants: 0x24303e, boot: 0x3b2a1e, glove: 0x262b30, skin: 0xc68e68, hair: 0x241b15, cap: 0x162c42 },
  { vest: 0xe66d1a, shirt: 0x243d52, pants: 0x252f3d, boot: 0x2c241e, glove: 0x22262b, skin: 0xd6a884, hair: 0x3a2a1d, cap: 0x27303a },
  { vest: 0xaed01e, shirt: 0x2b333b, pants: 0x474036, boot: 0x38261a, glove: 0x282d32, skin: 0x916244, hair: 0x191512, cap: 0x154050 },
  { vest: 0xc2d925, shirt: 0x1f2d3a, pants: 0x2b3540, boot: 0x332419, glove: 0x20252a, skin: 0xdab292, hair: 0x4b3624, cap: 0x1d354d },
  { vest: 0xec7822, shirt: 0x202830, pants: 0x363b42, boot: 0x2a221d, glove: 0x252a2f, skin: 0xb57c58, hair: 0x1f1916, cap: 0x2b3640 },
  { vest: 0xb0cc20, shirt: 0x263849, pants: 0x3d3830, boot: 0x422e20, glove: 0x23282d, skin: 0xcca07c, hair: 0x2e2218, cap: 0x1b3a4a },
];

// Bone indices in the 23-bone skeleton (strict parent-before-child topological order):
//  0:root(pelvis), 1:spine, 2:chest, 3:neck, 4:head,
//  5:clavicleL, 6:shoulderL, 7:forearmL, 8:handL, 9:fingersL,
// 10:clavicleR, 11:shoulderR, 12:forearmR, 13:handR, 14:fingersR,
// 15:thighL, 16:shinL, 17:footL, 18:toeL,
// 19:thighR, 20:shinR, 21:footR, 22:toeR
const B = {
  ROOT: 0, SPINE: 1, CHEST: 2, NECK: 3, HEAD: 4,
  CLAV_L: 5, SH_L: 6, EL_L: 7, HD_L: 8, FG_L: 9,
  CLAV_R: 10, SH_R: 11, EL_R: 12, HD_R: 13, FG_R: 14,
  TH_L: 15, SN_L: 16, FT_L: 17, TO_L: 18,
  TH_R: 19, SN_R: 20, FT_R: 21, TO_R: 22,
};

function createSkeleton() {
  const b = (name, x, y, z, parent = null) => {
    const bone = new Bone();
    bone.name = name;
    bone.position.set(x, y, z);
    if (parent) parent.add(bone);
    return bone;
  };
  const root = b("root", 0, 0.92, 0);
  const spine = b("spine", 0, 0.10, 0, root);
  const chest = b("chest", 0, 0.22, 0, spine);
  const neck = b("neck", 0, 0.21, 0, chest);
  const head = b("head", 0, 0.08, 0, neck);

  // Clavicles preserve exact world shoulder position (0, 1.40, +-0.205) for arm IK.
  const clavicleL = b("clavicleL", 0, 0.16, -0.06, chest);
  const shoulderL = b("shoulderL", 0, 0, -0.145, clavicleL);
  const forearmL = b("forearmL", 0, -0.28, 0, shoulderL);
  const handL = b("handL", 0, -0.25, 0, forearmL);
  const fingersL = b("fingersL", 0.008, -0.065, 0, handL);

  const clavicleR = b("clavicleR", 0, 0.16, 0.06, chest);
  const shoulderR = b("shoulderR", 0, 0, 0.145, clavicleR);
  const forearmR = b("forearmR", 0, -0.28, 0, shoulderR);
  const handR = b("handR", 0, -0.25, 0, forearmR);
  const fingersR = b("fingersR", 0.008, -0.065, 0, handR);

  const thighL = b("thighL", 0, -0.02, -0.102, root);
  const shinL = b("shinL", 0, -0.41, 0, thighL);
  const footL = b("footL", 0, -0.40, 0, shinL);
  const toeL = b("toeL", 0.115, -0.072, 0, footL);

  const thighR = b("thighR", 0, -0.02, 0.102, root);
  const shinR = b("shinR", 0, -0.41, 0, thighR);
  const footR = b("footR", 0, -0.40, 0, shinR);
  const toeR = b("toeR", 0.115, -0.072, 0, footR);

  const bones = [
    root, spine, chest, neck, head,
    clavicleL, shoulderL, forearmL, handL, fingersL,
    clavicleR, shoulderR, forearmR, handR, fingersR,
    thighL, shinL, footL, toeL,
    thighR, shinR, footR, toeR,
  ];
  return {
    bones,
    map: {
      root, spine, chest, neck, head,
      clavicleL, shoulderL, forearmL, handL, fingersL,
      clavicleR, shoulderR, forearmR, handR, fingersR,
      thighL, shinL, footL, toeL,
      thighR, shinR, footR, toeR,
    },
  };
}

// Geometry accumulator for smooth vertex-colored, skinned lofted anatomy & gear.
function builder() {
  const pos = [], col = [], si = [], sw = [], idx = [];
  const tmpColor = new Color();

  function addVertex(x, y, z, colorHex, weights) {
    pos.push(x, y, z);
    tmpColor.setHex(colorHex);
    col.push(tmpColor.r, tmpColor.g, tmpColor.b);
    const ids = [0, 0, 0, 0], wts = [0, 0, 0, 0];
    let sum = 0;
    for (let i = 0; i < Math.min(4, weights.length); i++) {
      ids[i] = weights[i][0];
      wts[i] = weights[i][1];
      sum += weights[i][1];
    }
    if (sum > 0) for (let i = 0; i < 4; i++) wts[i] /= sum;
    else wts[0] = 1;
    si.push(...ids);
    sw.push(...wts);
    return (pos.length / 3) - 1;
  }

  // Loft elliptical rings vertically along Y.
  // Angle a=0 is +X (front), a=PI/2 is +Z (right), a=PI is -X (back), a=-PI/2 is -Z (left).
  function addLoft(rings, segs = 16, capBottom = true, capTop = true) {
    if (rings[0].y > rings[rings.length - 1].y) {
      rings = rings.slice().reverse();
      [capBottom, capTop] = [capTop, capBottom];
    }
    const startIdx = pos.length / 3;
    for (const r of rings) {
      const cx = r.cx || 0, cz = r.cz || 0;
      const shape = r.shape || null;
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const mod = shape ? shape(a, ca, sa) : 1;
        const x = cx + ca * r.rx * mod;
        const z = cz + sa * r.rz * mod;
        const c = typeof r.color === "function" ? r.color(a, ca, sa) : r.color;
        addVertex(x, r.y, z, c, r.weights);
      }
    }
    for (let i = 0; i < rings.length - 1; i++) {
      const a0 = startIdx + i * segs;
      const b0 = startIdx + (i + 1) * segs;
      for (let s = 0; s < segs; s++) {
        const sn = (s + 1) % segs;
        idx.push(a0 + s, b0 + s, b0 + sn);
        idx.push(a0 + s, b0 + sn, a0 + sn);
      }
    }
    if (capBottom) {
      const r = rings[0];
      const c = typeof r.color === "function" ? r.color(0, 1, 0) : r.color;
      const center = addVertex(r.cx || 0, r.y, r.cz || 0, c, r.weights);
      for (let s = 0; s < segs; s++) idx.push(center, startIdx + s, startIdx + ((s + 1) % segs));
    }
    if (capTop) {
      const r = rings[rings.length - 1];
      const c = typeof r.color === "function" ? r.color(0, 1, 0) : r.color;
      const base = startIdx + (rings.length - 1) * segs;
      const center = addVertex(r.cx || 0, r.y, r.cz || 0, c, r.weights);
      for (let s = 0; s < segs; s++) idx.push(center, base + ((s + 1) % segs), base + s);
    }
  }

  function addEllipsoid(cx, cy, cz, rx, ry, rz, colorHex, weights, segs = 12, stacks = 6) {
    const rings = [];
    for (let i = 0; i <= stacks; i++) {
      const t = (i / stacks) * Math.PI - Math.PI / 2;
      const ct = Math.cos(t), st = Math.sin(t);
      rings.push({
        y: cy + st * ry,
        rx: Math.max(0.002, ct * rx),
        rz: Math.max(0.002, ct * rz),
        cx, cz,
        color: colorHex,
        weights,
      });
    }
    addLoft(rings, segs, false, false);
  }

  // Crisp skinned box with outward CCW winding for gear details (pockets, ID badge, buckle, holster).
  function addBox(cx, cy, cz, sx, sy, sz, colorHex, weights) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const faces = [
      [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]],     // +X
      [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]], // -X
      [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]],     // +Y
      [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]], // -Y
      [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]],     // +Z
      [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]], // -Z
    ];
    for (const f of faces) {
      const v0 = addVertex(cx + f[0][0], cy + f[0][1], cz + f[0][2], colorHex, weights);
      const v1 = addVertex(cx + f[1][0], cy + f[1][1], cz + f[1][2], colorHex, weights);
      const v2 = addVertex(cx + f[2][0], cy + f[2][1], cz + f[2][2], colorHex, weights);
      const v3 = addVertex(cx + f[3][0], cy + f[3][1], cz + f[3][2], colorHex, weights);
      idx.push(v0, v1, v2, v0, v2, v3);
    }
  }

  function finish() {
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
    geo.setAttribute("color", new Float32BufferAttribute(col, 3));
    geo.setAttribute("skinIndex", new Uint16BufferAttribute(si, 4));
    geo.setAttribute("skinWeight", new Float32BufferAttribute(sw, 4));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  return { addLoft, addEllipsoid, addBox, finish };
}

function buildHumanGeometry(pal) {
  const b = builder();
  const REFLECT = 0xe4edf2;
  const TRIM = 0x26333d;
  const BELT = 0x1a1c1f;
  const BUCKLE = 0x9aa3ab;
  const SOLE = 0x16181a;
  const WELT = 0x5c4632;
  const PANTS_DARK = new Color(pal.pants).multiplyScalar(0.80).getHex();
  const BOOT_DARK = new Color(pal.boot).multiplyScalar(0.76).getHex();
  const SKIN_DARK = new Color(pal.skin).multiplyScalar(0.84).getHex();
  const CAP_DARK = new Color(pal.cap).multiplyScalar(0.80).getHex();

  // Hi-vis safety vest coloring: dual horizontal reflective bands, vertical shoulder straps,
  // dark front zipper placket, V-neck collar opening, and edge piping.
  const vestColor = (y) => (a, ca, sa) => {
    const front = ca > 0.35;
    if (front && Math.abs(sa) < (y > 1.31 ? 0.38 : 0.06)) return y > 1.31 ? pal.shirt : TRIM;
    if ((y >= 1.07 && y <= 1.115) || (y >= 1.225 && y <= 1.268)) return REFLECT;
    if (Math.abs(y - 1.03) < 0.014 || Math.abs(y - 1.125) < 0.012 || Math.abs(y - 1.278) < 0.012) return TRIM;
    if (y > 1.12 && Math.abs(Math.abs(sa) - 0.56) < 0.13 && Math.abs(ca) > 0.42) return REFLECT;
    return pal.vest;
  };

  // Subtle anatomical chest/back contour
  const torsoShape = (a, ca, sa) => 1 + 0.04 * Math.max(0, ca) * (1 - Math.abs(sa)) - 0.03 * Math.max(0, -ca) * (1 - Math.abs(sa));

  // ---------- 1. Pelvis, Torso, Hi-Vis Vest, Collar & Neck ----------
  b.addLoft([
    { y: 0.84, rx: 0.092, rz: 0.145, color: pal.pants, weights: [[0, 1]] },
    { y: 0.90, rx: 0.118, rz: 0.174, cx: -0.005, color: pal.pants, weights: [[0, 0.92], [1, 0.08]] },
    { y: 0.96, rx: 0.115, rz: 0.168, color: pal.pants, weights: [[0, 0.65], [1, 0.35]] },
    { y: 0.995, rx: 0.117, rz: 0.166, color: BELT, weights: [[0, 0.35], [1, 0.65]] },
    { y: 1.025, rx: 0.115, rz: 0.163, color: pal.vest, weights: [[1, 0.9], [0, 0.1]] },
    { y: 1.075, rx: 0.117, rz: 0.166, color: vestColor(1.065), weights: [[1, 0.85], [2, 0.15]] },
    { y: 1.080, rx: 0.118, rz: 0.167, color: vestColor(1.09), weights: [[1, 0.85], [2, 0.15]] },
    { y: 1.118, rx: 0.121, rz: 0.172, color: vestColor(1.11), weights: [[1, 0.65], [2, 0.35]] },
    { y: 1.123, rx: 0.122, rz: 0.173, color: vestColor(1.14), weights: [[1, 0.65], [2, 0.35]] },
    { y: 1.175, rx: 0.128, rz: 0.184, shape: torsoShape, color: vestColor(1.175), weights: [[1, 0.35], [2, 0.65]] },
    { y: 1.226, rx: 0.133, rz: 0.196, shape: torsoShape, color: vestColor(1.21), weights: [[1, 0.15], [2, 0.85]] },
    { y: 1.230, rx: 0.134, rz: 0.198, shape: torsoShape, color: vestColor(1.24), weights: [[1, 0.15], [2, 0.85]] },
    { y: 1.270, rx: 0.136, rz: 0.205, shape: torsoShape, color: vestColor(1.26), weights: [[2, 1]] },
    { y: 1.274, rx: 0.136, rz: 0.205, shape: torsoShape, color: vestColor(1.29), weights: [[2, 1]] },
    { y: 1.345, rx: 0.128, rz: 0.214, cx: 0.005, shape: torsoShape, color: vestColor(1.345), weights: [[2, 1]] },
    { y: 1.400, rx: 0.106, rz: 0.198, cx: 0.004, color: vestColor(1.40), weights: [[2, 0.88], [3, 0.12]] },
    { y: 1.438, rx: 0.076, rz: 0.112, cx: 0.006, color: pal.shirt, weights: [[2, 0.4], [3, 0.6]] }, // polo collar base
    { y: 1.458, rx: 0.068, rz: 0.076, cx: 0.007, color: pal.shirt, weights: [[2, 0.2], [3, 0.8]] }, // folded collar rim
    { y: 1.472, rx: 0.055, rz: 0.058, cx: 0.008, color: pal.skin, weights: [[3, 0.85], [4, 0.15]] },
    { y: 1.530, rx: 0.051, rz: 0.053, cx: 0.010, color: pal.skin, weights: [[3, 0.25], [4, 0.75]] },
  ], 36, true, true);

  // Gear on torso & belt: buckle, hip PDA holster, radio clip, front vest pockets, chest ID badge
  b.addBox(0.118, 0.995, 0, 0.014, 0.036, 0.052, BUCKLE, [[0, 0.35], [1, 0.65]]);
  b.addBox(0.02, 0.96, 0.178, 0.075, 0.115, 0.038, BELT, [[0, 0.7], [1, 0.3]]); // right-hip PDA holster
  b.addBox(0.02, 0.975, -0.174, 0.048, 0.085, 0.032, TRIM, [[0, 0.7], [1, 0.3]]); // left-hip radio clip
  for (const side of [-1, 1]) {
    // Lower vest utility pockets
    b.addBox(0.116, 1.058, side * 0.088, 0.018, 0.082, 0.084, pal.vest, [[1, 0.85], [2, 0.15]]);
    b.addBox(0.123, 1.096, side * 0.088, 0.010, 0.014, 0.086, TRIM, [[1, 0.85], [2, 0.15]]);
  }
  // Left-chest ID badge card
  b.addBox(0.132, 1.315, -0.078, 0.010, 0.074, 0.052, 0xf2f4f6, [[2, 1]]);
  b.addBox(0.136, 1.342, -0.078, 0.006, 0.018, 0.048, 0x24568c, [[2, 1]]);

  // ---------- 2. Head, Hair, Face & Structured Safety Cap ----------
  const headColor = (y) => (a, ca, sa) => {
    if (y >= 1.655) return pal.cap;
    if (y >= 1.636 && ca > -0.22) return pal.cap;
    if (ca < -0.16 && y >= 1.560) return pal.hair;
    return pal.skin;
  };
  b.addLoft([
    { y: 1.518, rx: 0.054, rz: 0.050, cx: 0.020, color: SKIN_DARK, weights: [[4, 1]] }, // jaw under-chin
    { y: 1.545, rx: 0.084, rz: 0.068, cx: 0.024, color: pal.skin, weights: [[4, 1]] },  // chin / jaw
    { y: 1.585, rx: 0.095, rz: 0.076, cx: 0.017, color: headColor(1.585), weights: [[4, 1]] }, // cheeks
    { y: 1.622, rx: 0.099, rz: 0.080, cx: 0.012, color: headColor(1.622), weights: [[4, 1]] }, // brow
    { y: 1.655, rx: 0.103, rz: 0.084, cx: 0.010, color: CAP_DARK, weights: [[4, 1]] }, // cap sweatband rim
    { y: 1.662, rx: 0.102, rz: 0.084, cx: 0.009, color: pal.cap, weights: [[4, 1]] },
    { y: 1.702, rx: 0.094, rz: 0.078, cx: 0.007, color: pal.cap, weights: [[4, 1]] },
    { y: 1.736, rx: 0.066, rz: 0.058, cx: 0.005, color: pal.cap, weights: [[4, 1]] },
    { y: 1.754, rx: 0.024, rz: 0.022, cx: 0.004, color: CAP_DARK, weights: [[4, 1]] }, // cap crown button
  ], 24, true, true);
  // Face details: sclera + dark iris, brows, mouth, nose bridge, ears, cap emblem & curved brim
  for (const side of [-1, 1]) {
    b.addEllipsoid(0.101, 1.615, 0.030 * side, 0.004, 0.006, 0.010, 0xf2f0ec, [[4, 1]], 8, 4); // sclera
    b.addEllipsoid(0.105, 1.615, 0.030 * side, 0.003, 0.0045, 0.005, 0x261d17, [[4, 1]], 8, 4); // iris
    b.addEllipsoid(0.103, 1.630, 0.031 * side, 0.004, 0.0035, 0.015, pal.hair, [[4, 1]], 8, 4); // brow
    b.addEllipsoid(0.004, 1.606, 0.081 * side, 0.015, 0.026, 0.010, SKIN_DARK, [[4, 1]], 8, 5); // ear
  }
  b.addEllipsoid(0.106, 1.568, 0, 0.004, 0.003, 0.017, 0x824c3b, [[4, 1]], 8, 4); // mouth
  b.addEllipsoid(0.108, 1.601, 0, 0.019, 0.021, 0.012, pal.skin, [[4, 1]], 8, 5); // nose
  b.addEllipsoid(0.108, 1.660, 0, 0.076, 0.010, 0.076, CAP_DARK, [[4, 1]], 14, 4); // curved cap visor
  b.addBox(0.100, 1.692, 0, 0.008, 0.024, 0.036, REFLECT, [[4, 1]]); // reflective cap front emblem

  // ---------- 3. Arms, Clavicle Transition & Articulated Gloved Hands (L & R) ----------
  for (const side of [-1, 1]) {
    const z0 = side * 0.205;
    const bCl = side < 0 ? B.CLAV_L : B.CLAV_R;
    const bSh = side < 0 ? B.SH_L : B.SH_R;
    const bEl = side < 0 ? B.EL_L : B.EL_R;
    const bHd = side < 0 ? B.HD_L : B.HD_R;
    const bFg = side < 0 ? B.FG_L : B.FG_R;
    b.addLoft([
      { y: 1.435, rx: 0.052, rz: 0.050, cz: z0 * 0.90, color: pal.shirt, weights: [[2, 0.25], [bCl, 0.45], [bSh, 0.30]] },
      { y: 1.392, rx: 0.064, rz: 0.058, cz: z0, color: pal.shirt, weights: [[bCl, 0.20], [bSh, 0.80]] }, // deltoid cap
      { y: 1.300, rx: 0.055, rz: 0.052, cz: z0 * 1.03, color: pal.shirt, weights: [[bSh, 1]] },
      { y: 1.215, rx: 0.052, rz: 0.050, cz: z0 * 1.04, color: pal.shirt, weights: [[bSh, 0.95], [bEl, 0.05]] }, // polo sleeve hem
      { y: 1.204, rx: 0.045, rz: 0.043, cz: z0 * 1.04, color: pal.skin, weights: [[bSh, 0.85], [bEl, 0.15]] },
      { y: 1.120, rx: 0.044, rz: 0.042, cz: z0 * 1.04, color: pal.skin, weights: [[bSh, 0.45], [bEl, 0.55]] }, // elbow
      { y: 1.020, rx: 0.044, rz: 0.040, cz: z0 * 1.03, color: pal.skin, weights: [[bEl, 1]] }, // forearm muscle
      { y: 0.922, rx: 0.033, rz: 0.030, cz: z0 * 1.01, color: pal.skin, weights: [[bEl, 0.80], [bHd, 0.20]] }, // wrist
      { y: 0.900, rx: 0.036, rz: 0.032, cz: z0 * 1.01, color: pal.glove, weights: [[bEl, 0.25], [bHd, 0.75]] }, // glove cuff
      { y: 0.855, rx: 0.040, rz: 0.026, cx: 0.008, cz: z0 * 1.00, color: pal.glove, weights: [[bHd, 0.90], [bFg, 0.10]] }, // palm
      { y: 0.815, rx: 0.034, rz: 0.020, cx: 0.010, cz: z0 * 0.99, color: pal.glove, weights: [[bHd, 0.20], [bFg, 0.80]] }, // knuckles
      { y: 0.782, rx: 0.022, rz: 0.015, cx: 0.010, cz: z0 * 0.99, color: BELT, weights: [[bFg, 1]] }, // fingertips
    ], 16, true, true);
    // Articulated thumb
    b.addEllipsoid(0.038, 0.848, z0 - side * 0.016, 0.014, 0.027, 0.012, pal.glove, [[bHd, 0.75], [bFg, 0.25]], 8, 4);
  }

  // ---------- 4. Legs, Cargo Trousers & Sculpted Steel-Toe Work Boots (L & R) ----------
  for (const side of [-1, 1]) {
    const z0 = side * 0.102;
    const bTh = side < 0 ? B.TH_L : B.TH_R;
    const bSn = side < 0 ? B.SN_L : B.SN_R;
    const bFt = side < 0 ? B.FT_L : B.FT_R;
    const bTo = side < 0 ? B.TO_L : B.TO_R;

    // Trousers from hip to ankle cuff
    b.addLoft([
      { y: 0.915, rx: 0.092, rz: 0.086, cz: z0, color: pal.pants, weights: [[0, 0.35], [bTh, 0.65]] },
      { y: 0.780, rx: 0.088, rz: 0.080, cz: z0, color: pal.pants, weights: [[bTh, 1]] },
      { y: 0.620, rx: 0.076, rz: 0.070, cz: z0, color: pal.pants, weights: [[bTh, 0.90], [bSn, 0.10]] },
      { y: 0.490, rx: 0.068, rz: 0.064, cx: 0.010, cz: z0, color: PANTS_DARK, weights: [[bTh, 0.45], [bSn, 0.55]] }, // reinforced knee pad
      { y: 0.440, rx: 0.067, rz: 0.062, cx: 0.006, cz: z0, color: PANTS_DARK, weights: [[bTh, 0.15], [bSn, 0.85]] },
      { y: 0.340, rx: 0.068, rz: 0.061, cx: -0.006, cz: z0, color: pal.pants, weights: [[bSn, 1]] }, // calf contour
      { y: 0.180, rx: 0.058, rz: 0.054, cz: z0, color: pal.pants, weights: [[bSn, 0.92], [bFt, 0.08]] },
      { y: 0.118, rx: 0.058, rz: 0.054, cz: z0, color: pal.pants, weights: [[bSn, 0.65], [bFt, 0.35]] }, // trouser cuff
    ], 16, true, true);

    // Side cargo pocket on outer thigh
    b.addBox(0.0, 0.66, z0 + side * 0.078, 0.085, 0.115, 0.022, PANTS_DARK, [[bTh, 1]]);

    // Work boot: padded collar + ankle + heel counter (skinned to foot bone)
    const bootColor = (y) => (a, ca) => {
      if (y <= 0.022) return SOLE;
      if (y <= 0.032) return WELT;
      if (y >= 0.098) return BOOT_DARK;
      if (ca > 0.65 && y < 0.075) return BOOT_DARK; // laced tongue & steel toe cap shading
      return pal.boot;
    };
    b.addLoft([
      { y: 0.115, rx: 0.055, rz: 0.050, cz: z0, color: BOOT_DARK, weights: [[bSn, 0.25], [bFt, 0.75]] }, // padded collar
      { y: 0.085, rx: 0.060, rz: 0.051, cx: 0.010, cz: z0, color: bootColor(0.085), weights: [[bFt, 1]] },
      { y: 0.052, rx: 0.074, rz: 0.054, cx: 0.024, cz: z0, color: bootColor(0.052), weights: [[bFt, 0.85], [bTo, 0.15]] },
      { y: 0.030, rx: 0.086, rz: 0.057, cx: 0.028, cz: z0, color: WELT, weights: [[bFt, 0.80], [bTo, 0.20]] },
      { y: 0.020, rx: 0.088, rz: 0.058, cx: 0.028, cz: z0, color: SOLE, weights: [[bFt, 0.80], [bTo, 0.20]] },
      { y: 0.000, rx: 0.086, rz: 0.056, cx: 0.028, cz: z0, color: SOLE, weights: [[bFt, 0.80], [bTo, 0.20]] },
    ], 16, true, true);

    // Forefoot & reinforced steel toe cap (skinned to toe bone so heel lifts cleanly on push-off!)
    b.addLoft([
      { y: 0.056, rx: 0.046, rz: 0.050, cx: 0.125, cz: z0, color: pal.boot, weights: [[bFt, 0.30], [bTo, 0.70]] },
      { y: 0.036, rx: 0.062, rz: 0.054, cx: 0.130, cz: z0, color: BOOT_DARK, weights: [[bFt, 0.15], [bTo, 0.85]] }, // steel toe cap
      { y: 0.024, rx: 0.065, rz: 0.055, cx: 0.130, cz: z0, color: WELT, weights: [[bTo, 1]] },
      { y: 0.016, rx: 0.066, rz: 0.056, cx: 0.130, cz: z0, color: SOLE, weights: [[bTo, 1]] },
      { y: 0.000, rx: 0.064, rz: 0.054, cx: 0.130, cz: z0, color: SOLE, weights: [[bTo, 1]] },
    ], 14, true, true);
  }

  return b.finish();
}

const geoCache = [];
const sharedMat = new MeshPhongMaterial({
  color: 0xffffff,
  vertexColors: true,
  skinning: true,
  shininess: 22,
  specular: 0x262a2e,
});

// Exact analytical floor-contact solver: ensures the lowest point of either boot sole
// (heel, ball, or toe tip) rests cleanly at y = 0.002 + extraRise (never clips below y = 0).
function solveGroundY(map, extraRise = 0) {
  let minY = Infinity;
  const hipBase = map.root.position.y - 0.02;
  for (const s of ["L", "R"]) {
    const a1 = map["thigh" + s].rotation.z;
    const a2 = a1 + map["shin" + s].rotation.z;
    const a3 = a2 + map["foot" + s].rotation.z;
    const a4 = a3 + map["toe" + s].rotation.z;
    const yKnee = hipBase - 0.41 * Math.cos(a1);
    const yAnkle = yKnee - 0.40 * Math.cos(a2);
    const s3 = Math.sin(a3), c3 = Math.cos(a3);
    // Boot heel (-0.058, -0.090), ball (+0.115, -0.090), and toe tip (+0.075 ahead of ball along toe bone)
    const yHeel = yAnkle + (-0.058) * s3 - 0.090 * c3;
    const yBall = yAnkle + 0.115 * s3 - 0.090 * c3;
    const yToe = yBall + 0.075 * Math.sin(a4);
    if (yHeel < minY) minY = yHeel;
    if (yBall < minY) minY = yBall;
    if (yToe < minY) minY = yToe;
  }
  map.root.position.y += (0.002 + extraRise) - minY;
}

export function createHumanPicker(variant = 0) {
  const idx = variant % PALETTES.length;
  const geo = geoCache[idx] || (geoCache[idx] = buildHumanGeometry(PALETTES[idx]));
  const { bones, map } = createSkeleton();
  const mesh = new SkinnedMesh(geo, sharedMat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.add(bones[0]);
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));

  const group = new Group();
  group.add(mesh);

  // Previous bone Euler state for smooth state-transition blending (when blend < 1).
  const prevRot = bones.map(() => [0, 0, 0]);
  let hasPrev = false;

  function resetBones() {
    for (const bone of bones) bone.rotation.set(0, 0, 0);
    map.root.position.set(0, 0.92, 0);
  }

  function applyBlend(alpha) {
    if (hasPrev && alpha < 1) {
      const k = Math.max(0.05, Math.min(1, alpha));
      for (let i = 0; i < bones.length; i++) {
        const r = bones[i].rotation, p = prevRot[i];
        r.x = p[0] + (r.x - p[0]) * k;
        r.y = p[1] + (r.y - p[1]) * k;
        r.z = p[2] + (r.z - p[2]) * k;
      }
    }
    for (let i = 0; i < bones.length; i++) {
      const r = bones[i].rotation, p = prevRot[i];
      p[0] = r.x; p[1] = r.y; p[2] = r.z;
    }
    hasPrev = true;
  }

  function groundFeet(extraRise = 0) {
    solveGroundY(map, extraRise);
  }

  // Update skeleton pose smoothly.
  // mode: "idle" | "walk" | "search" | "scan" | "pick" | "unload"
  // turnRate: signed yaw rate (rad/s) for natural corner lean & look-ahead
  // blend: 0..1 smoothing factor (1 = immediate, e.g. for scrubbing/tests)
  function updatePose({ mode = "idle", stride = 0, reach = 0, targetY = 1.0, shelfSide = 0, unloadT = 0, turnRate = 0, blend = 1 } = {}) {
    resetBones();
    const lean = Math.max(-0.18, Math.min(0.18, turnRate * 0.10));
    const lookYaw = Math.max(-0.35, Math.min(0.35, turnRate * 0.22));

    if (mode === "walk") {
      const p = stride * 3.85;
      const sL = Math.sin(p), sR = Math.sin(p + Math.PI);
      const cL = Math.cos(p), cR = Math.cos(p + Math.PI);

      // Natural pelvis counter-rotation, slight lateral shift, and corner banking
      map.root.rotation.y = sL * 0.055;
      map.root.rotation.x = sL * 0.025 + lean * 0.45;
      map.spine.rotation.z = -0.095; // natural forward push lean
      map.spine.rotation.x = lean * 0.55;
      map.chest.rotation.y = -sL * 0.065 + lookYaw * 0.35;
      map.neck.rotation.y = lookYaw * 0.30;
      map.head.rotation.y = lookYaw * 0.35;
      map.head.rotation.z = 0.065;

      // Subtle clavicle protraction while pushing the cart
      map.clavicleL.rotation.y = -0.08 + sR * 0.02;
      map.clavicleR.rotation.y = 0.08 - sL * 0.02;

      // Legs: realistic stance/swing gait with foot-flat stance & articulated toe-off
      for (const [s, sinP, cosP] of [["L", sL, cL], ["R", sR, cR]]) {
        const hip = sinP * 0.40;
        // Swing phase (cosP < 0): stronger knee bend to lift boot clear of floor
        const knee = -Math.max(0.04, (-cosP * 0.52 + 0.18));
        // Stance phase (cosP >= 0): keep sole flat against floor; swing: slight dorsiflexion
        let ankle;
        let toe = 0;
        if (cosP >= 0) {
          ankle = -(hip + knee);
          // Late stance push-off (sinP < -0.15): heel rises slightly while toe stays flat
          if (sinP < -0.15) {
            const pushOff = Math.min(1, (-sinP - 0.15) / 0.85);
            ankle -= pushOff * 0.18;
            toe = pushOff * 0.24;
          }
        } else {
          // Swing phase: keep toe gently lifted so it clears the floor cleanly
          ankle = Math.max(-0.12, Math.min(0.22, -(hip + knee) * 0.65 + 0.08));
          toe = 0.05;
        }
        map["thigh" + s].rotation.z = hip;
        map["shin" + s].rotation.z = knee;
        map["foot" + s].rotation.z = ankle;
        map["toe" + s].rotation.z = toe;
      }

      // Arms extended forward gripping the trolley push-bar (overridden by handle IK when available)
      map.shoulderL.rotation.z = 0.52 + sR * 0.025;
      map.shoulderR.rotation.z = 0.52 + sL * 0.025;
      map.forearmL.rotation.z = 0.56;
      map.forearmR.rotation.z = 0.56;
      map.fingersL.rotation.z = 0.62; // curled around push-bar
      map.fingersR.rotation.z = 0.62;

      applyBlend(blend);
      solveGroundY(map, 0);
      return;
    }

    if (mode === "search") {
      map.root.rotation.y = shelfSide * 0.36;
      map.spine.rotation.z = -0.05;
      map.chest.rotation.y = shelfSide * 0.12;
      map.neck.rotation.y = shelfSide * 0.12;
      map.head.rotation.y = shelfSide * (0.24 + 0.16 * Math.sin(reach * 1.7));
      map.head.rotation.z = (targetY < 0.85 ? -0.30 : targetY > 1.55 ? 0.22 : -0.06) + 0.06 * Math.sin(reach * 1.1);
      map.shoulderL.rotation.z = 0.48;
      map.shoulderR.rotation.z = 0.48;
      map.forearmL.rotation.z = 0.44;
      map.forearmR.rotation.z = 0.44;
      map.fingersL.rotation.z = 0.45;
      map.fingersR.rotation.z = 0.45;
      applyBlend(blend);
      solveGroundY(map, 0);
      return;
    }

    if (mode === "scan") {
      map.spine.rotation.z = -0.04;
      map.head.rotation.z = -0.26;
      map.shoulderL.rotation.z = 0.48;
      map.forearmL.rotation.z = 0.44;
      map.shoulderR.rotation.z = 0.62;
      map.forearmR.rotation.z = 1.25;
      map.fingersR.rotation.z = 0.55;
      applyBlend(blend);
      solveGroundY(map, 0);
      return;
    }

    if (mode === "pick") {
      const grab = reach < 0.5 ? Math.sin((reach / 0.5) * (Math.PI / 2)) : Math.cos(((reach - 0.5) / 0.5) * (Math.PI / 2));
      const place = reach > 0.45 ? Math.sin(Math.min(1, (reach - 0.45) / 0.55) * Math.PI) : 0;
      const turn = shelfSide * grab;

      const crouch = Math.max(0, Math.min(1, (0.95 - targetY) / 0.72)) * grab;
      const high = Math.max(0, Math.min(1, (targetY - 1.38) / 0.68)) * grab;

      map.root.rotation.y = turn * 0.72;
      map.spine.rotation.y = turn * 0.16;
      map.chest.rotation.y = turn * 0.12;
      map.clavicleL.rotation.z = high * 0.14;
      map.clavicleR.rotation.z = high * 0.14;

      // Knee bend when crouching for low Level-1 boxes (solveGroundY keeps boots planted flat!)
      map.thighL.rotation.z = crouch * 0.62;
      map.thighR.rotation.z = crouch * 0.55;
      map.shinL.rotation.z = -crouch * 1.12;
      map.shinR.rotation.z = -crouch * 1.02;
      map.footL.rotation.z = crouch * 0.50;
      map.footR.rotation.z = crouch * 0.47;

      map.spine.rotation.z = -(0.12 + crouch * 0.36) * grab + high * 0.09 - place * 0.10;
      map.head.rotation.z = high * 0.30 - crouch * 0.12;
      map.head.rotation.y = shelfSide * 0.20 * grab;

      const spineComp = -map.spine.rotation.z;
      const worldReach = 0.72 + (1 - crouch) * 0.42 + high * 0.85;
      const shAngle = 0.48 * (1 - grab) + (spineComp + worldReach) * grab + place * 0.32;
      map.shoulderL.rotation.z = shAngle;
      map.shoulderR.rotation.z = shAngle;
      map.shoulderL.rotation.x = 0.18 * grab;
      map.shoulderR.rotation.x = -0.18 * grab;
      map.forearmL.rotation.z = 0.44 * (1 - grab) + (0.28 - high * 0.12) * grab + place * 0.24;
      map.forearmR.rotation.z = 0.44 * (1 - grab) + (0.28 - high * 0.12) * grab + place * 0.24;
      map.fingersL.rotation.z = 0.20 + 0.35 * grab;
      map.fingersR.rotation.z = 0.20 + 0.35 * grab;
      applyBlend(blend);
      solveGroundY(map, 0);
      return;
    }

    if (mode === "unload") {
      const w = Math.sin(unloadT * Math.PI * 2);
      map.spine.rotation.z = -0.12 - Math.abs(w) * 0.08;
      map.chest.rotation.y = w * 0.38;
      map.head.rotation.y = w * 0.25;
      map.shoulderL.rotation.z = 0.72 + Math.abs(w) * 0.25;
      map.shoulderR.rotation.z = 0.72 + Math.abs(w) * 0.25;
      map.forearmL.rotation.z = 0.55;
      map.forearmR.rotation.z = 0.55;
      map.fingersL.rotation.z = 0.45;
      map.fingersR.rotation.z = 0.45;
      applyBlend(blend);
      solveGroundY(map, 0);
      return;
    }

    // Idle: relaxed stance, hands resting on trolley handle bar
    map.spine.rotation.z = -0.04;
    map.shoulderL.rotation.z = 0.48;
    map.shoulderR.rotation.z = 0.48;
    map.forearmL.rotation.z = 0.54;
    map.forearmR.rotation.z = 0.54;
    map.fingersL.rotation.z = 0.52;
    map.fingersR.rotation.z = 0.52;
    applyBlend(blend);
    solveGroundY(map, 0);
  }

  updatePose({ mode: "idle", blend: 1 });
  return { group, mesh, bones, map, updatePose, groundFeet };
}
