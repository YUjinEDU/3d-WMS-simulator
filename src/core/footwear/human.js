// Procedural articulated human warehouse picker (~1.75 m tall) built as a single SkinnedMesh.
// Smoothly shaded lofted anatomy with vertex colors (hi-vis vest with reflective bands, work shirt,
// trousers, steel-toe boots, safety cap) and a 17-bone skeleton supporting walk, crouch/overhead
// reach-and-pick, and packing-station unloading animations. 1 draw call per picker.
import {
  Bone, BufferGeometry, Color, Float32BufferAttribute, Group, MeshLambertMaterial,
  Skeleton, SkinnedMesh, Uint16BufferAttribute,
} from "three";

const PALETTES = [
  { vest: 0xb2cc18, shirt: 0x1c344d, pants: 0x26313e, boot: 0x3b2a1e, skin: 0xc28a64, hair: 0x241b15, cap: 0x172e44 },
  { vest: 0xe36b18, shirt: 0x243d52, pants: 0x233042, boot: 0x2c241e, skin: 0xd4a682, hair: 0x3a2a1d, cap: 0x2a323b },
  { vest: 0xaec71a, shirt: 0x2b333b, pants: 0x484138, boot: 0x35251a, skin: 0x8f6041, hair: 0x191512, cap: 0x154050 },
];

// Bone indices in the 17-bone skeleton:
// 0:root(pelvis), 1:spine, 2:chest, 3:neck, 4:head,
// 5:shoulderL, 6:forearmL, 7:handL, 8:shoulderR, 9:forearmR, 10:handR,
// 11:thighL, 12:shinL, 13:footL, 14:thighR, 15:shinR, 16:footR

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

  const shoulderL = b("shoulderL", 0, 0.16, -0.205, chest);
  const forearmL = b("forearmL", 0, -0.28, 0, shoulderL);
  const handL = b("handL", 0, -0.25, 0, forearmL);

  const shoulderR = b("shoulderR", 0, 0.16, 0.205, chest);
  const forearmR = b("forearmR", 0, -0.28, 0, shoulderR);
  const handR = b("handR", 0, -0.25, 0, forearmR);

  const thighL = b("thighL", 0, -0.02, -0.10, root);
  const shinL = b("shinL", 0, -0.41, 0, thighL);
  const footL = b("footL", 0, -0.40, 0, shinL);

  const thighR = b("thighR", 0, -0.02, 0.10, root);
  const shinR = b("shinR", 0, -0.41, 0, thighR);
  const footR = b("footR", 0, -0.40, 0, shinR);

  const bones = [
    root, spine, chest, neck, head,
    shoulderL, forearmL, handL, shoulderR, forearmR, handR,
    thighL, shinL, footL, thighR, shinR, footR,
  ];
  return {
    bones,
    map: {
      root, spine, chest, neck, head,
      shoulderL, forearmL, handL, shoulderR, forearmR, handR,
      thighL, shinL, footL, thighR, shinR, footR,
    },
  };
}

// Geometry accumulator for smooth vertex-colored, skinned lofted anatomy.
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
  // Each ring: { y, rx, rz, cx=0, cz=0, color: hex | fn(angle, cosA, sinA), weights, capBottom?, capTop? }
  // Angle a=0 is +X (front), a=PI/2 is +Z (right), a=PI is -X (back), a=-PI/2 is -Z (left).
  function addLoft(rings, segs = 16, capBottom = true, capTop = true) {
    // Arms and legs are authored from the joint down. Generate triangles from
    // bottom to top for both so front-face culling never cuts away the boots.
    if (rings[0].y > rings[rings.length-1].y) {
      rings = rings.slice().reverse();
      [capBottom,capTop] = [capTop,capBottom];
    }
    const startIdx = pos.length / 3;
    for (const r of rings) {
      const cx = r.cx || 0, cz = r.cz || 0;
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const x = cx + ca * r.rx;
        const z = cz + sa * r.rz;
        const c = typeof r.color === "function" ? r.color(a, ca, sa) : r.color;
        addVertex(x, r.y, z, c, r.weights);
      }
    }
    for (let i = 0; i < rings.length - 1; i++) {
      const a0 = startIdx + i * segs;
      const b0 = startIdx + (i + 1) * segs;
      for (let s = 0; s < segs; s++) {
        const sn = (s + 1) % segs;
        // At angle zero, up crossed with the ring tangent (+Z) points out (+X).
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

  // Soft ovoid / ellipsoidal detail (nose, ears, thumb, cap visor)
  function addEllipsoid(cx, cy, cz, rx, ry, rz, colorHex, weights, segs = 10, stacks = 6) {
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

  return { addLoft, addEllipsoid, finish };
}

function buildHumanGeometry(pal) {
  const b = builder();
  const REFLECT = 0xdbe4ea;
  const TRIM = 0x2c3a44;
  const BELT = 0x1c1c1e;
  const SOLE = 0x18191b;
  const SKIN_DARK = new Color(pal.skin).multiplyScalar(0.84).getHex();

  // Helper for hi-vis vest coloring: vertical reflective straps, V-neck collar opening, dark zipper seam & trim
  const vestColor = (y) => (a, ca, sa) => {
    const front = ca > 0.35;
    if (front && Math.abs(sa) < (y > 1.32 ? 0.36 : 0.09)) return pal.shirt;
    // Horizontal silver reflective stripes bordered by subtle dark trim
    if ((y >= 1.07 && y <= 1.115) || (y >= 1.225 && y <= 1.268)) return REFLECT;
    if (Math.abs(y - 1.03) < 0.015 || Math.abs(y - 1.13) < 0.014 || Math.abs(y - 1.28) < 0.014) return TRIM;
    // Vertical reflective shoulder stripes (front and back)
    if (y > 1.12 && Math.abs(Math.abs(sa) - 0.56) < 0.14 && Math.abs(ca) > 0.45) return REFLECT;
    return pal.vest;
  };

  // ---------- 1. Pelvis, Torso, Hi-Vis Vest, Collar & Neck ----------
  b.addLoft([
    { y: 0.85, rx: 0.095, rz: 0.148, color: pal.pants, weights: [[0, 1]] },
    { y: 0.91, rx: 0.118, rz: 0.172, color: pal.pants, weights: [[0, 0.9], [1, 0.1]] },
    { y: 0.97, rx: 0.116, rz: 0.168, color: pal.pants, weights: [[0, 0.65], [1, 0.35]] },
    { y: 1.00, rx: 0.115, rz: 0.164, color: BELT, weights: [[0, 0.35], [1, 0.65]] },
    { y: 1.03, rx: 0.114, rz: 0.162, color: pal.vest, weights: [[1, 0.9], [0, 0.1]] },
    { y: 1.077, rx: 0.116, rz: 0.165, color: vestColor(1.067), weights: [[1, 0.85], [2, 0.15]] },
    { y: 1.08, rx: 0.116, rz: 0.165, color: vestColor(1.09), weights: [[1, 0.85], [2, 0.15]] },
    { y: 1.12, rx: 0.120, rz: 0.170, color: vestColor(1.11), weights: [[1, 0.65], [2, 0.35]] },
    { y: 1.123, rx: 0.120, rz: 0.170, color: vestColor(1.14), weights: [[1, 0.65], [2, 0.35]] },
    { y: 1.17, rx: 0.125, rz: 0.180, color: vestColor(1.17), weights: [[1, 0.4], [2, 0.6]] },
    { y: 1.227, rx: 0.130, rz: 0.192, color: vestColor(1.21), weights: [[1, 0.15], [2, 0.85]] },
    { y: 1.23, rx: 0.130, rz: 0.192, color: vestColor(1.24), weights: [[1, 0.15], [2, 0.85]] },
    { y: 1.27, rx: 0.132, rz: 0.200, color: vestColor(1.26), weights: [[2, 1]] },
    { y: 1.273, rx: 0.132, rz: 0.200, color: vestColor(1.29), weights: [[2, 1]] },
    { y: 1.34, rx: 0.126, rz: 0.212, cx: 0.005, color: vestColor(1.34), weights: [[2, 1]] },
    { y: 1.40, rx: 0.108, rz: 0.200, cx: 0.004, color: vestColor(1.40), weights: [[2, 0.9], [3, 0.1]] },
    { y: 1.44, rx: 0.072, rz: 0.108, cx: 0.005, color: pal.shirt, weights: [[2, 0.4], [3, 0.6]] },
    { y: 1.47, rx: 0.056, rz: 0.060, cx: 0.008, color: pal.skin, weights: [[3, 0.85], [4, 0.15]] },
    { y: 1.53, rx: 0.052, rz: 0.054, cx: 0.010, color: pal.skin, weights: [[3, 0.3], [4, 0.7]] },
  ], 36, true, true);

  // ---------- 2. Head, Hair & Safety Cap ----------
  const headColor = (y) => (a, ca, sa) => {
    if (y >= 1.655) return pal.cap;
    if (y >= 1.635 && ca > -0.25) return pal.cap;
    if (ca < -0.18 && y >= 1.565) return pal.hair; // hair at back/sides
    return pal.skin;
  };
  b.addLoft([
    { y: 1.520, rx: 0.056, rz: 0.054, cx: 0.016, color: SKIN_DARK, weights: [[4, 1]] },
    { y: 1.545, rx: 0.082, rz: 0.068, cx: 0.022, color: pal.skin, weights: [[4, 1]] },
    { y: 1.585, rx: 0.094, rz: 0.076, cx: 0.016, color: headColor(1.585), weights: [[4, 1]] },
    { y: 1.625, rx: 0.098, rz: 0.079, cx: 0.012, color: headColor(1.625), weights: [[4, 1]] },
    { y: 1.658, rx: 0.100, rz: 0.082, cx: 0.010, color: pal.cap, weights: [[4, 1]] },
    { y: 1.700, rx: 0.092, rz: 0.077, cx: 0.008, color: pal.cap, weights: [[4, 1]] },
    { y: 1.735, rx: 0.064, rz: 0.056, cx: 0.006, color: pal.cap, weights: [[4, 1]] },
    { y: 1.752, rx: 0.024, rz: 0.022, cx: 0.005, color: pal.cap, weights: [[4, 1]] },
  ], 18, true, true);
  // Face details stay on the head bone, including at close camera distances.
  for (const side of [-1,1]) {
    b.addEllipsoid(.103,1.615,.029*side,.004,.005,.007,0x302620,[[4,1]],8,4);
    b.addEllipsoid(.102,1.629,.031*side,.003,.003,.014,pal.hair,[[4,1]],8,4);
  }
  b.addEllipsoid(.105,1.566,0,.003,.002,.017,0x794737,[[4,1]],8,4);
  // Subtle nose & ears
  b.addEllipsoid(0.108, 1.602, 0, 0.020, 0.022, 0.013, pal.skin, [[4, 1]], 8, 5);
  b.addEllipsoid(0.004, 1.608, -0.079, 0.014, 0.026, 0.010, SKIN_DARK, [[4, 1]], 8, 5);
  b.addEllipsoid(0.004, 1.608, 0.079, 0.014, 0.026, 0.010, SKIN_DARK, [[4, 1]], 8, 5);
  // Cap visor (smooth curved brim projecting forward)
  b.addEllipsoid(0.105, 1.662, 0, 0.072, 0.011, 0.074, pal.cap, [[4, 1]], 12, 4);

  // ---------- 3. Arms (L & R) ----------
  for (const side of [-1, 1]) {
    const z0 = side * 0.205;
    const bSh = side < 0 ? 5 : 8;
    const bEl = side < 0 ? 6 : 9;
    const bHd = side < 0 ? 7 : 10;
    b.addLoft([
      { y: 1.430, rx: 0.048, rz: 0.046, cz: z0 * 0.94, color: pal.shirt, weights: [[2, 0.35], [bSh, 0.65]] },
      { y: 1.390, rx: 0.060, rz: 0.056, cz: z0, color: pal.shirt, weights: [[bSh, 1]] },
      { y: 1.300, rx: 0.053, rz: 0.050, cz: z0 * 1.03, color: pal.shirt, weights: [[bSh, 1]] },
      { y: 1.215, rx: 0.050, rz: 0.048, cz: z0 * 1.04, color: pal.shirt, weights: [[bSh, 0.95], [bEl, 0.05]] }, // polo sleeve hem
      { y: 1.205, rx: 0.044, rz: 0.042, cz: z0 * 1.04, color: pal.skin, weights: [[bSh, 0.85], [bEl, 0.15]] },
      { y: 1.120, rx: 0.043, rz: 0.041, cz: z0 * 1.04, color: pal.skin, weights: [[bSh, 0.45], [bEl, 0.55]] }, // elbow
      { y: 1.020, rx: 0.042, rz: 0.039, cz: z0 * 1.03, color: pal.skin, weights: [[bEl, 1]] },
      { y: 0.920, rx: 0.034, rz: 0.031, cz: z0 * 1.01, color: pal.skin, weights: [[bEl, 0.85], [bHd, 0.15]] }, // wrist
      { y: 0.870, rx: 0.038, rz: 0.025, cx: 0.008, cz: z0 * 1.00, color: pal.skin, weights: [[bHd, 1]] }, // palm
      { y: 0.805, rx: 0.032, rz: 0.018, cx: 0.010, cz: z0 * 0.99, color: pal.skin, weights: [[bHd, 1]] }, // fingers
      { y: 0.785, rx: 0.016, rz: 0.012, cx: 0.010, cz: z0 * 0.99, color: SKIN_DARK, weights: [[bHd, 1]] },
    ], 12, true, true);
    // Thumb
    b.addEllipsoid(0.036, 0.845, z0 - side * 0.014, 0.014, 0.026, 0.012, pal.skin, [[bHd, 1]], 8, 4);
  }

  // ---------- 4. Legs & Steel-Toe Work Boots (L & R) ----------
  for (const side of [-1, 1]) {
    const z0 = side * 0.102;
    const bTh = side < 0 ? 11 : 14;
    const bSn = side < 0 ? 12 : 15;
    const bFt = side < 0 ? 13 : 16;
    b.addLoft([
      { y: 0.915, rx: 0.088, rz: 0.082, cz: z0, color: pal.pants, weights: [[0, 0.35], [bTh, 0.65]] },
      { y: 0.780, rx: 0.086, rz: 0.078, cz: z0, color: pal.pants, weights: [[bTh, 1]] },
      { y: 0.620, rx: 0.074, rz: 0.068, cz: z0, color: pal.pants, weights: [[bTh, 0.9], [bSn, 0.1]] },
      { y: 0.490, rx: 0.066, rz: 0.062, cx: 0.008, cz: z0, color: pal.pants, weights: [[bTh, 0.45], [bSn, 0.55]] }, // knee
      { y: 0.350, rx: 0.066, rz: 0.060, cx: -0.004, cz: z0, color: pal.pants, weights: [[bSn, 1]] }, // calf
      { y: 0.180, rx: 0.056, rz: 0.052, cz: z0, color: pal.pants, weights: [[bSn, 0.9], [bFt, 0.1]] },
      { y: 0.120, rx: 0.055, rz: 0.052, cz: z0, color: pal.pants, weights: [[bSn, 0.6], [bFt, 0.4]] }, // trouser hem
      { y: 0.105, rx: 0.054, rz: 0.048, cz: z0, color: pal.boot, weights: [[bFt, 1]] }, // boot collar
      { y: 0.055, rx: 0.074, rz: 0.052, cx: 0.032, cz: z0, color: pal.boot, weights: [[bFt, 1]] },
      { y: 0.025, rx: 0.118, rz: 0.056, cx: 0.056, cz: z0, color: pal.boot, weights: [[bFt, 1]] }, // boot upper + toe
      { y: 0.020, rx: 0.122, rz: 0.058, cx: 0.056, cz: z0, color: SOLE, weights: [[bFt, 1]] },
      { y: 0.000, rx: 0.120, rz: 0.056, cx: 0.056, cz: z0, color: SOLE, weights: [[bFt, 1]] }, // sole
    ], 14, true, true);
  }

  return b.finish();
}

const geoCache = [];
const sharedMat = new MeshLambertMaterial({
  color: 0xffffff,
  vertexColors: true,
  skinning: true,
});

export function createHumanPicker(variant = 0) {
  const idx = variant % PALETTES.length;
  const geo = geoCache[idx] || (geoCache[idx] = buildHumanGeometry(PALETTES[idx]));
  const { bones, map } = createSkeleton();
  const mesh = new SkinnedMesh(geo, sharedMat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.add(bones[0]);
  mesh.bind(new Skeleton(bones));

  const group = new Group();
  group.add(mesh);

  function resetBones() {
    for (const bone of bones) bone.rotation.set(0, 0, 0);
    map.root.position.set(0, 0.92, 0);
  }

  // Update skeleton pose smoothly.
  // mode: "idle" | "walk" | "pick" | "unload"
  function updatePose({ mode = "idle", stride = 0, reach = 0, targetY = 1.0, shelfSide = 0, unloadT = 0 } = {}) {
    resetBones();
    if (mode === "walk") {
      const p = stride * 3.85;
      const sL = Math.sin(p), sR = Math.sin(p + Math.PI);
      const cL = Math.cos(p), cR = Math.cos(p + Math.PI);
      map.root.position.y = 0.92 + Math.abs(Math.sin(p)) * 0.024;
      map.root.rotation.y = 0;
      map.spine.rotation.z = -0.09; // natural slight forward lean while pushing trolley
      map.chest.rotation.y = sL * 0.05;
      map.head.rotation.z = 0.06;

      // Legs: realistic hip swing + swing-phase knee flexion + ankle leveling
      map.thighL.rotation.z = sL * 0.42;
      map.thighR.rotation.z = sR * 0.42;
      map.shinL.rotation.z = -Math.max(0.04, (-cL * 0.48 + 0.22));
      map.shinR.rotation.z = -Math.max(0.04, (-cR * 0.48 + 0.22));
      map.footL.rotation.z = Math.max(-0.22, Math.min(0.24, -map.thighL.rotation.z * 0.45 - map.shinL.rotation.z * 0.5));
      map.footR.rotation.z = Math.max(-0.22, Math.min(0.24, -map.thighR.rotation.z * 0.45 - map.shinR.rotation.z * 0.5));

      // Arms extended forward gripping the trolley push-bar (at x ~ +0.44, y ~ 1.04)
      map.shoulderL.rotation.z = 0.52 + sR * 0.03;
      map.shoulderR.rotation.z = 0.52 + sL * 0.03;
      map.forearmL.rotation.z = 0.56;
      map.forearmR.rotation.z = 0.56;
      return;
    }

    if (mode === "search") {
      // Hands on the push bar, body half-turned to the shelf, head sweeping the bin labels
      // (looking for the size). `reach` doubles as elapsed seconds here.
      map.root.position.y = 0.92;
      map.root.rotation.y = shelfSide * 0.38;
      map.spine.rotation.z = -0.05;
      map.chest.rotation.y = shelfSide * 0.10;
      map.head.rotation.y = shelfSide * (0.30 + 0.16 * Math.sin(reach * 1.7));
      map.head.rotation.z = (targetY < 0.85 ? -0.30 : targetY > 1.55 ? 0.22 : -0.06) + 0.06 * Math.sin(reach * 1.1);
      map.shoulderL.rotation.z = 0.48;
      map.shoulderR.rotation.z = 0.48;
      map.forearmL.rotation.z = 0.44;
      map.forearmR.rotation.z = 0.44;
      return;
    }

    if (mode === "scan") {
      // Holding the handheld at chest height while the RF confirm comes back.
      map.root.position.y = 0.92;
      map.spine.rotation.z = -0.04;
      map.head.rotation.z = -0.28;
      map.shoulderL.rotation.z = 0.48;
      map.forearmL.rotation.z = 0.44;
      map.shoulderR.rotation.z = 0.62;
      map.forearmR.rotation.z = 1.25;
      return;
    }

    if (mode === "pick") {
      // Smooth 2-stage picking gesture:
      // 0..0.5: turn toward shelf + crouch/reach for box
      // 0.5..1.0: pull box back and turn toward trolley to place it
      const grab = reach < 0.5 ? Math.sin((reach / 0.5) * (Math.PI / 2)) : Math.cos(((reach - 0.5) / 0.5) * (Math.PI / 2));
      const place = reach > 0.45 ? Math.sin(Math.min(1, (reach - 0.45) / 0.55) * Math.PI) : 0;
      const turn = shelfSide * grab;

      const crouch = Math.max(0, Math.min(1, (0.95 - targetY) / 0.72)) * grab;
      const high = Math.max(0, Math.min(1, (targetY - 1.38) / 0.68)) * grab;

      map.root.position.y = 0.92 - crouch * 0.25;
      map.root.rotation.y = turn * 0.72;
      map.spine.rotation.y = turn * 0.16;
      map.chest.rotation.y = turn * 0.12;

      // Knee bend when crouching for low Level-1 boxes
      map.thighL.rotation.z = crouch * 0.62;
      map.thighR.rotation.z = crouch * 0.55;
      map.shinL.rotation.z = -crouch * 1.12;
      map.shinR.rotation.z = -crouch * 1.02;
      map.footL.rotation.z = crouch * 0.50;
      map.footR.rotation.z = crouch * 0.47;

      // Torso forward lean for low/mid reach, slight tilt back for high Level-2 boxes
      map.spine.rotation.z = -(0.12 + crouch * 0.38) * grab + high * 0.09 - place * 0.10;
      map.head.rotation.z = high * 0.30 - crouch * 0.12;
      map.head.rotation.y = shelfSide * 0.20 * grab;

      // Compensate for spine forward pitch so arms visibly reach forward/outward to the shelf box
      const spineComp = -map.spine.rotation.z;
      const worldReach = 0.72 + (1 - crouch) * 0.42 + high * 0.85;
      const shAngle = 0.48 * (1 - grab) + (spineComp + worldReach) * grab + place * 0.32;
      map.shoulderL.rotation.z = shAngle;
      map.shoulderR.rotation.z = shAngle;
      map.shoulderL.rotation.x = 0.18 * grab; // inward clasp around carton
      map.shoulderR.rotation.x = -0.18 * grab;
      map.forearmL.rotation.z = 0.44 * (1 - grab) + (0.28 - high * 0.12) * grab + place * 0.24;
      map.forearmR.rotation.z = 0.44 * (1 - grab) + (0.28 - high * 0.12) * grab + place * 0.24;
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
      return;
    }

    // Idle: hands resting on trolley handle bar
    map.spine.rotation.z = -0.04;
    map.shoulderL.rotation.z = 0.48;
    map.shoulderR.rotation.z = 0.48;
    map.forearmL.rotation.z = 0.54;
    map.forearmR.rotation.z = 0.54;
  }

  updatePose({ mode: "idle" });
  return { group, mesh, bones, map, updatePose };
}
