import { BoxGeometry, Color, InstancedMesh, Matrix4, Quaternion, Vector3, Euler } from "three";

const unitBox = new BoxGeometry(1, 1, 1);

// Many boxes of one material in a single draw call. items: {x,y,z, sx,sy,sz, ry?, color?}
export function instancedBoxes(material, items, { cast = true, receive = true, geometry = unitBox } = {}) {
  const mesh = new InstancedMesh(geometry, material, Math.max(items.length, 1));
  mesh.count = items.length;
  const m = new Matrix4();
  const q = new Quaternion();
  const e = new Euler();
  const p = new Vector3();
  const s = new Vector3();
  items.forEach((it, k) => {
    q.setFromEuler(e.set(0, it.ry || 0, 0));
    m.compose(p.set(it.x, it.y, it.z), q, s.set(it.sx, it.sy, it.sz));
    mesh.setMatrixAt(k, m);
    if (it.color !== undefined) mesh.setColorAt(k, it.color instanceof Color ? it.color : new Color(it.color));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false; // instances are spread far beyond the base geometry's bounding sphere
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  return mesh;
}

// Axis-aligned footprint used for walk-mode collisions
export const aabb = (minX, maxX, minZ, maxZ) => ({ minX, maxX, minZ, maxZ });

// small deterministic hash (stable colours per product reference)
export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function disposeObject(obj) {
  obj.traverse((o) => {
    if (o.isInstancedMesh && o.dispose) o.dispose();
    if (o.geometry && o.geometry !== unitBox) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
  });
}
