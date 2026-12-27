// The hall's light, shared with the visitor's own room (src/core/room, docs/design/room-in-3d.md): the procedural environment the PBR racks,
// trolleys and polished floor reflect, the sky and ground fill, the warm key light with soft shadows and the cool fill. The hall
// (FootwearSimulator.js) calls these with its own numbers; the room with its size.
import { BackSide, BoxGeometry, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial, Object3D, PMREMGenerator, Scene } from "three";

export const SKY = 0xdfe3e8; // the background round the building
export const EXPOSURE = 1.06; // ACES tone mapping

/** Lightweight procedural warehouse IBL: a grey box with four strip lights over a darker floor. Returns the environment texture. */
export function warehouseEnvironment(renderer) {
  const pmrem = new PMREMGenerator(renderer);
  const envScene = new Scene();
  envScene.add(new Mesh(new BoxGeometry(20, 10, 20), new MeshBasicMaterial({ color: 0xbec7d2, side: BackSide })));
  const stripGeo = new BoxGeometry(16, 0.15, 0.7);
  const stripMat = new MeshBasicMaterial({ color: 0xfffaf0 });
  for (const z of [-6, -2, 2, 6]) {
    const st = new Mesh(stripGeo, stripMat);
    st.position.set(0, 4.85, z);
    envScene.add(st);
  }
  const envFloor = new Mesh(new BoxGeometry(20, 0.1, 20), new MeshBasicMaterial({ color: 0x7e807d }));
  envFloor.position.set(0, -4.95, 0);
  envScene.add(envFloor);
  const texture = pmrem.fromScene(envScene, 0.04).texture;
  pmrem.dispose();
  return texture;
}

/**
 * The sky/ground fill, the key light and the fill light, added to `scene`. center: a Vector3 the key light aims at; key, fill: the
 * offsets of the two lights from it; shadow: { half, far, size } of the key light's shadow camera. Returns { hemi, key, fill, target }.
 */
export function warehouseLights(scene, center, { key: keyAt, fill: fillAt, shadow }) {
  const hemi = new HemisphereLight(0xf2f6ff, 0x7c7468, 0.68);
  scene.add(hemi);
  const key = new DirectionalLight(0xfff4e0, 0.88);
  key.position.copy(center).add(keyAt);
  const target = new Object3D();
  target.position.copy(center);
  scene.add(target);
  key.target = target;
  key.castShadow = true;
  key.shadow.mapSize.set(shadow.size, shadow.size);
  const s = key.shadow.camera;
  s.left = -shadow.half; s.right = shadow.half; s.top = shadow.half; s.bottom = -shadow.half; s.near = 1; s.far = shadow.far;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  scene.add(key);
  const fill = new DirectionalLight(0xd0e4ff, 0.28);
  fill.position.copy(center).add(fillAt);
  scene.add(fill);
  return { hemi, key, fill, target };
}
