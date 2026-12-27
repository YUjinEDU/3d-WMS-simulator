// Shared building blocks for the procedural asset layer (Phase 6C/6D).
// Kit: collects box / cylinder / sphere / quad parts with a colour each and merges them into ONE
// vertex-coloured BufferGeometry, so a rigid part of an asset costs one draw call (plus its shadow pass).
// Everything here is illustrative modelling; no third-party models or images.
import {
  BoxBufferGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderBufferGeometry, Euler, InstancedMesh,
  Matrix3, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneBufferGeometry, Quaternion, SphereBufferGeometry,
  TorusBufferGeometry, Vector3,
} from "three";

// Palette (illustrative, chosen to read as real equipment under the simulator's warm key light).
export const C = {
  yellow: 0xf2b400, yellowDark: 0xc99400, black: 0x1d1f21, rubber: 0x141414, charcoal: 0x2e3236, grey: 0x5b6268,
  galv: 0xa9b4bb, galvDark: 0x7f8a92, steel: 0xc3ccd2, orange: 0xe86f1c, red: 0xc8102e, blue: 0x2c5f8a, green: 0x2f8a4e,
  wood: 0xb48c5c, woodDark: 0x8f6c43, kraft: 0xb88b58, kraftLight: 0xc9a173, white: 0xf2f2f0, paper: 0xfafaf5,
  glass: 0x9fb8c8, amber: 0xffa000, screen: 0x4f86c6, trailer: 0xe9ecef, cab: 0x1f5fa8, skin: 0xc28a64,
};

// Shared matte vertex-colour material. Never used on an InstancedMesh (r124 shader cache note in props.js).
let bodyMaterial = null;
export function bodyMat() {
  return bodyMaterial || (bodyMaterial = new MeshLambertMaterial({ color: 0xffffff, vertexColors: true }));
}

const tmpColor = new Color();
const tmpM = new Matrix4();
const tmpQ = new Quaternion();
const tmpE = new Euler();
const tmpP = new Vector3();
const tmpS = new Vector3();
const normalM = new Matrix3();

export class Kit {
  constructor() { this.parts = []; }

  // geometry: any indexed BufferGeometry. opts: rx/ry/rz (radians), sx/sy/sz scale.
  add(geometry, color, x = 0, y = 0, z = 0, { rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
    tmpQ.setFromEuler(tmpE.set(rx, ry, rz));
    tmpM.compose(tmpP.set(x, y, z), tmpQ, tmpS.set(sx, sy, sz));
    this.parts.push({ geometry, color, matrix: tmpM.clone() });
    return this;
  }

  box(w, h, d, x, y, z, color, rot) { return this.add(new BoxBufferGeometry(w, h, d), color, x, y, z, rot); }

  // axis: "y" (default), "x" or "z"
  cyl(r, h, x, y, z, color, axis = "y", seg = 16, rTop = r) {
    const rot = axis === "x" ? { rz: Math.PI / 2 } : axis === "z" ? { rx: Math.PI / 2 } : {};
    return this.add(new CylinderBufferGeometry(rTop, r, h, seg), color, x, y, z, rot);
  }

  sphere(r, x, y, z, color, seg = 12) { return this.add(new SphereBufferGeometry(r, seg, Math.max(6, seg >> 1)), color, x, y, z); }

  torus(r, tube, x, y, z, color, rot) { return this.add(new TorusBufferGeometry(r, tube, 6, 16), color, x, y, z, rot); }

  // Wheel: tyre plus hub, axle along x.
  wheel(r, width, x, y, z, tyre = C.rubber, hub = C.galvDark) {
    this.cyl(r, width, x, y, z, tyre, "x", 18);
    this.cyl(r * 0.55, width + 0.01, x, y, z, hub, "x", 12);
    return this;
  }

  // Box frame made of square bars (e.g. roll cage, gate). Edges only.
  frame(w, h, d, x, y, z, bar, color) {
    const hw = w / 2 - bar / 2, hh = h / 2 - bar / 2, hd = d / 2 - bar / 2;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.box(bar, h, bar, x + sx * hw, y, z + sz * hd, color);
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) this.box(w, bar, bar, x, y + sy * hh, z + sz * hd, color);
      for (const sx of [-1, 1]) this.box(bar, bar, d, x + sx * hw, y + sy * hh, z, color);
    }
    return this;
  }

  get empty() { return this.parts.length === 0; }

  geometry() { return mergeParts(this.parts); }

  // One Mesh with the shared vertex-colour material (or a caller material).
  mesh(material = bodyMat(), { cast = true, receive = true } = {}) {
    const m = new Mesh(this.geometry(), material);
    m.castShadow = cast;
    m.receiveShadow = receive;
    return m;
  }
}

// Concatenate transformed parts; adds a per-vertex colour attribute.
export function mergeParts(parts) {
  let vCount = 0, iCount = 0;
  for (const p of parts) {
    vCount += p.geometry.attributes.position.count;
    iCount += p.geometry.index ? p.geometry.index.count : p.geometry.attributes.position.count;
  }
  const pos = new Float32Array(vCount * 3), nor = new Float32Array(vCount * 3), uv = new Float32Array(vCount * 2), col = new Float32Array(vCount * 3);
  const index = new (vCount > 65535 ? Uint32Array : Uint16Array)(iCount);
  let vo = 0, io = 0;
  const v = new Vector3();
  for (const p of parts) {
    const g = p.geometry, a = g.attributes, n = a.position.count;
    normalM.getNormalMatrix(p.matrix);
    tmpColor.set(p.color);
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(a.position, i).applyMatrix4(p.matrix);
      pos.set([v.x, v.y, v.z], (vo + i) * 3);
      v.fromBufferAttribute(a.normal, i).applyMatrix3(normalM).normalize();
      nor.set([v.x, v.y, v.z], (vo + i) * 3);
      if (a.uv) uv.set([a.uv.getX(i), a.uv.getY(i)], (vo + i) * 2);
      col.set([tmpColor.r, tmpColor.g, tmpColor.b], (vo + i) * 3);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) index[io + i] = g.index.getX(i) + vo;
    else for (let i = 0; i < n; i++) index[io + i] = vo + i;
    io += g.index ? g.index.count : n;
    vo += n;
    g.dispose();
  }
  const out = new BufferGeometry();
  out.setAttribute("position", new BufferAttribute(pos, 3));
  out.setAttribute("normal", new BufferAttribute(nor, 3));
  out.setAttribute("uv", new BufferAttribute(uv, 2));
  out.setAttribute("color", new BufferAttribute(col, 3));
  out.setIndex(new BufferAttribute(index, 1));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

const unitBox = new BoxBufferGeometry(1, 1, 1);

// InstancedMesh with its own material, colour buffer allocated before the first shader compile.
export function instanced(material, max, { geometry = unitBox, cast = true, receive = true } = {}) {
  const mesh = new InstancedMesh(geometry, material, Math.max(1, max));
  mesh.setColorAt(0, tmpColor.set(0xffffff));
  mesh.count = 0;
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  mesh.frustumCulled = false;
  return mesh;
}

// Write one instance (axis-aligned box, optional yaw).
export function setInstance(mesh, i, x, y, z, sx, sy, sz, color, ry = 0) {
  tmpQ.setFromEuler(tmpE.set(0, ry, 0));
  tmpM.compose(tmpP.set(x, y, z), tmpQ, tmpS.set(sx, sy, sz));
  mesh.setMatrixAt(i, tmpM);
  if (color !== undefined) mesh.setColorAt(i, tmpColor.set(color));
}

export function commit(mesh, count) {
  mesh.count = count;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

// Deterministic PRNG (stable screenshots).
export function rng(seed = 1) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}

// Label atlas: many short texts in one canvas texture -> one draw call for all labels of an asset.
// style: { bg, fg, border } per label or shared. Returns { texture, rect(i) -> [u0, v0, u1, v1] }.
export function labelAtlas(labels, { cellW = 256, cellH = 96, cols = 4, font = 'bold 44px "Pretendard Variable", Arial' } = {}) {
  const rows = Math.ceil(labels.length / cols);
  const canvas = document.createElement("canvas");
  canvas.width = cellW * cols;
  canvas.height = cellH * Math.max(1, rows);
  const g = canvas.getContext("2d");
  labels.forEach((l, i) => {
    const { text, sub = "", bg = "#ffffff", fg = "#111111", barcode = false } = typeof l === "string" ? { text: l } : l;
    const x = (i % cols) * cellW, y = Math.floor(i / cols) * cellH;
    g.fillStyle = bg;
    g.fillRect(x, y, cellW, cellH);
    g.strokeStyle = fg;
    g.lineWidth = 4;
    g.strokeRect(x + 3, y + 3, cellW - 6, cellH - 6);
    g.fillStyle = fg;
    g.textAlign = "center";
    g.textBaseline = "middle";
    let size = parseInt(font.match(/(\d+)px/)[1], 10);
    g.font = font;
    while (g.measureText(text).width > cellW - 20 && size > 12) { size -= 2; g.font = font.replace(/\d+px/, `${size}px`); }
    const textY = barcode ? y + cellH * 0.28 : sub ? y + cellH * 0.38 : y + cellH / 2;
    g.fillText(text, x + cellW / 2, textY);
    if (sub) {
      g.font = font.replace(/\d+px/, `${Math.round(size * 0.55)}px`).replace("bold ", "");
      g.fillText(sub, x + cellW / 2, y + cellH * (barcode ? 0.88 : 0.74));
    }
    if (barcode) { // illustrative barcode stripes, deterministic from the text
      let h = 7;
      for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      let bx = x + 18;
      while (bx < x + cellW - 18) {
        h = (h * 1103515245 + 12345) >>> 0;
        const w = 2 + (h % 4);
        if ((h >> 3) % 3) g.fillRect(bx, y + cellH * 0.46, w, cellH * 0.3);
        bx += w + 2;
      }
    }
  });
  const texture = new CanvasTexture(canvas);
  texture.anisotropy = 4;
  return {
    texture,
    rect(i) {
      const c = i % cols, r = Math.floor(i / cols);
      return [c / cols, 1 - (r + 1) / Math.max(1, rows), (c + 1) / cols, 1 - r / Math.max(1, rows)];
    },
  };
}

// Kit of quads textured from an atlas: kit.quad(...) then kit.mesh(atlasMaterial).
export class QuadKit extends Kit {
  // Plane of w x h facing +z before rotation; uvRect from labelAtlas().rect(i).
  quad(w, h, x, y, z, uvRect, rot = {}) {
    const g = new PlaneBufferGeometry(w, h);
    const [u0, v0, u1, v1] = uvRect;
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) ? u1 : u0, uv.getY(i) ? v1 : v0);
    return this.add(g, 0xffffff, x, y, z, rot);
  }
}

export function atlasMaterial(texture, { lit = false, transparent = false } = {}) {
  return lit
    ? new MeshLambertMaterial({ map: texture, transparent })
    : new MeshBasicMaterial({ map: texture, transparent });
}

// Count draw calls of one object tree (meshes x [1 + shadow pass]); used by the gallery.
export function meshCount(root) {
  let n = 0;
  root.traverse((o) => { if ((o.isMesh || o.isSprite) && o.visible) n++; });
  return n;
}
