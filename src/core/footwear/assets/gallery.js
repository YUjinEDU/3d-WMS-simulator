// Debug asset gallery (?debug&assets). Lays out every Phase 6C/6D asset with its animation running in
// its own full-screen renderer (so the simulator's idle-render suppression and draw-call count are not
// involved). Lighting copies FootwearSimulator.addLights(). Test handle: window.__assets.
// Gallery time runs as a time-lapse (TIME_LAPSE x real time) so slow real-pace cycles are visible.
import {
  Box3, Color, DirectionalLight, Fog, Group, HemisphereLight, Mesh, MeshLambertMaterial, Object3D, PCFSoftShadowMap,
  PerspectiveCamera, PlaneBufferGeometry, Scene, Vector3, WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { concreteTexture } from "../textures";
import { createHumanPicker } from "../human";
import { AISLE_CLEAR, LEVEL_BASES } from "../layout";
import {
  C, Kit, makeOrderPicker, makeCaseLoad, orderPickerLiftForLevel, ORDER_PICKER, makeCounterbalanceForklift, makeElectricPalletJack,
  makeTrailer, makeRollCage, makeStagingLanes, makePalletBuild, makeStretchWrap, makeDockLeveller, dockPositions,
  alignTrailerToDock, alignLevellerToDock, makeInboundStaging, makeQcTable, makeReceivingDesk, makeLpnTag,
  makeEcomPackStation, makeB2BCartonStation, meshCount,
} from "./index";

const TIME_LAPSE = 1; // pose functions below already compress real-pace cycles into a few seconds
const tri = (t, period) => { const p = (t / period) % 1; return p < 0.5 ? p * 2 : 2 - p * 2; };
const ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));

// Two rack faces with beams at the CAD level heights, 1.47 m apart, to show the order picker fit.
function mockAisle(length = 7.5) {
  const k = new Kit();
  for (const s of [-1, 1]) {
    const x = s * (AISLE_CLEAR / 2 + 0.05);
    for (let z = -length / 2; z <= length / 2 + 0.01; z += 3.75) k.box(0.08, LEVEL_BASES[4], 0.08, x, LEVEL_BASES[4] / 2, z, 0x2a5d9f);
    for (const y of LEVEL_BASES.slice(0, 4)) k.box(0.05, 0.12, length, x, y - 0.06, 0, C.orange);
    k.box(0.07, 0.004, length, s * (AISLE_CLEAR / 2 - 0.15), 0.004, 0, C.yellow); // keep-clear floor line
  }
  return k.mesh();
}

// Dock wall section with a door opening at x = 0 (outside = +x).
function mockDockWall(width = 9) {
  const k = new Kit();
  for (const s of [-1, 1]) k.box(0.2, 5, (width - 3.2) / 2, 0.1, 2.5, s * (1.6 + (width - 3.2) / 4), 0xd5d9dc);
  k.box(0.2, 1.4, 3.2, 0.1, 4.3, 0, 0xd5d9dc);
  k.box(0.22, 0.3, 3.4, 0.1, 3.6, 0, C.charcoal);       // rolled-up door drum
  k.box(6, 1.2, width, -3, -0.6, 0, 0xb9bcbf);          // hall floor slab = dock height (the yard is 1.2 m lower)
  return k.mesh();
}

function exhibits(cad) {
  const list = [];
  const add = (name, x, z, build, view) => list.push({ name, x, z, build, view });

  add("order-picker", 0, 0, (g) => {
    g.add(mockAisle());
    const op = makeOrderPicker();
    op.setLoad(makeCaseLoad({ cases: 4 }));
    op.setBeacon(true);
    g.add(op.group);
    return { api: op, pose(t) { op.setLift(orderPickerLiftForLevel(4) * ease(tri(t, 12) * 1.4 - 0.2)); op.setDriving(0); } };
  }, { pos: [1.6, 3.4, -8.5], target: [0, 2.6, 0] });

  add("forklift", 8, 0, (g) => {
    const fl = makeCounterbalanceForklift();
    const pb = makePalletBuild({ seed: 3 });
    pb.setCount(15);
    fl.setLoad(pb.group);
    g.add(fl.group);
    return { api: fl, pose(t) { fl.setForkHeight(1.6 * ease(tri(t, 10) * 1.3 - 0.15)); fl.setSteer(0.6 * Math.sin(t * 0.7)); fl.setDriving(1.2); } };
  }, { pos: [-3.6, 2.6, -3.8], target: [0, 1.0, -0.6] });

  add("pallet-jack", 14, 0, (g) => {
    const pj = makeElectricPalletJack();
    const pb = makePalletBuild({ seed: 5 });
    pb.setCount(10);
    pj.setLoad(pb.group);
    pb.group.rotation.y = Math.PI / 2;
    g.add(pj.group);
    return { api: pj, pose(t) { pj.setLift(ease(tri(t, 6) * 1.4 - 0.2)); pj.setSteer(0.5 * Math.sin(t * 0.6)); pj.setDriving(1.0); } };
  }, { pos: [2.4, 1.9, -2.6], target: [0, 0.4, -0.2] });

  add("trailer-dock", 26, -2, (g) => {
    // dock A from the CAD, shifted to the gallery origin (only the door's local frame is used)
    g.position.y = 1.2; // raise the dock so the trailer wheels stand on the gallery floor (yard)
    const docks = dockPositions(cad) || [];
    const dock = docks[0] ? { ...docks[0], x: 0, z: 0 } : { letter: "A", x: 0, z: 0, width: 3.2 };
    g.add(mockDockWall());
    const lev = makeDockLeveller();
    alignLevellerToDock(lev, dock);
    g.add(lev.group);
    const tr = makeTrailer({ type: "semi" });
    alignTrailerToDock(tr, dock);
    tr.setCutaway(true);
    g.add(tr.group);
    return { api: tr, extra: lev, pose(t) {
      tr.setDoors(ease(t / 3));
      lev.setDeploy(ease((t - 2) / 2));
      tr.setPalletCount(Math.floor(Math.max(0, t - 3) / 0.3) % (tr.capacity + 6));
    } };
  }, { pos: [-5.5, 7.5, 9], target: [5, 1.2, 0] });

  add("box-truck", 26, 12, (g) => {
    const tr = makeTrailer({ type: "box", seed: 9 });
    tr.group.rotation.y = Math.PI / 2;
    tr.group.position.y = 1.1; // standing on the gallery floor (not at a dock)
    tr.setDoors(1);
    g.add(tr.group);
    return { api: tr, pose(t) { tr.setPalletCount(Math.floor(t / 1.2) % (tr.capacity + 4)); } };
  }, { pos: [-5, 4.2, 4.5], target: [3, 1.6, 0] });

  add("roll-cage", 0, 10, (g) => {
    const cages = [0, 1, 2].map((i) => { const c = makeRollCage({ seed: 3 + i }); c.group.position.x = (i - 1) * 1.15; g.add(c.group); return c; });
    return { api: cages[0], pose(t) { cages.forEach((c, i) => c.setCount(Math.floor(((t * 4 + i * 15) % (c.capacity + 8))))); } };
  }, { pos: [1.2, 2.3, -3.2], target: [0, 0.9, 0] });

  add("staging-lanes", 8, 10, (g) => {
    const lanes = makeStagingLanes();
    g.add(lanes.group);
    const builds = [];
    for (let lane = 0; lane < 3; lane++) for (let p = 0; p < 2 + lane % 2; p++) {
      const pb = makePalletBuild({ seed: lane * 7 + p });
      pb.setCount(25 - p * 6 - lane * 3);
      const s = lanes.spotLocal(lane, p + 1);
      pb.group.position.set(s.x, 0, s.z);
      pb.group.rotation.y = Math.PI / 2;
      g.add(pb.group);
      builds.push(pb);
    }
    return { api: lanes, pose() {} };
  }, { pos: [-5.0, 4.6, 4.6], target: [0.5, 0.5, 0] });

  add("pallet-build", 14, 10, (g) => {
    const pb = makePalletBuild({ seed: 2 });
    g.add(pb.group);
    return { api: pb, pose(t) { pb.setCount(Math.floor(t * 2.5) % (pb.capacity + 4)); } };
  }, { pos: [2.2, 2.4, 2.4], target: [0, 0.8, 0] });

  add("stretch-wrap", 20, 10, (g) => {
    const sw = makeStretchWrap({ height: 1.75 });
    const pb = makePalletBuild({ seed: 4 });
    pb.setCount(25);
    sw.load.add(pb.group);
    g.add(sw.group);
    return { api: sw, pose(t) {
      const p = (t % 12) / 9; // gallery cycle: 9 s wrap + 3 s hold (real cycle STRETCH_WRAP.duration = 90 s)
      sw.setProgress(Math.min(1, p));
      sw.load.rotation.y = sw.film.rotation.y = p < 1 ? t * 1.3 : 0;
    } };
  }, { pos: [2.6, 2.6, 3.2], target: [-0.3, 0.9, 0] });

  add("receiving", 0, 20, (g) => {
    const st = makeInboundStaging();
    g.add(st.group);
    const qc = makeQcTable();
    qc.group.position.set(-1.5, 0, 3.4);
    g.add(qc.group);
    const desk = makeReceivingDesk();
    desk.group.position.set(2.0, 0, 3.4);
    g.add(desk.group);
    const inspector = createHumanPicker(2);
    qc.anchor.add(inspector.group);
    const tag = makeLpnTag("LPN4210000");
    tag.position.set(st.spotLocal(0, 0).x, 2.1, st.spotLocal(0, 0).z);
    g.add(tag);
    return { api: st, pose(t) {
      st.setTotal(Math.min(st.capacity, 3 + Math.floor(t / 1.5) % (st.capacity - 2)));
      inspector.updatePose({ mode: "unload", unloadT: t * 0.25 });
    } };
  }, { pos: [6.0, 4.8, 8.0], target: [0, 0.6, 1.2] });

  add("pack-ecom", 12, 20, (g) => {
    const st = makeEcomPackStation();
    g.add(st.group);
    const packer = createHumanPicker(0);
    st.packerAnchor.add(packer.group);
    let last = -1;
    return { api: st, pose(t, dt) {
      packer.updatePose({ mode: "unload", unloadT: t * 0.3 });
      const cycle = Math.floor(t / 4);
      if (cycle !== last) { last = cycle; st.setOnBench(true); if (cycle % 2) st.dispatchParcel(); st.setQueue(2 + cycle % 5); }
      if (cycle % 11 === 10) st.setOutgoing(0);
      st.update(dt);
    } };
  }, { pos: [1.4, 2.4, 3.4], target: [0.1, 0.95, 0] });

  add("pack-b2b", 20, 20, (g) => {
    const st = makeB2BCartonStation();
    g.add(st.group);
    const packer = createHumanPicker(1);
    st.packerAnchor.add(packer.group);
    let last = -1;
    return { api: st, pose(t) {
      packer.updatePose({ mode: "unload", unloadT: t * 0.3 });
      const k = Math.floor(t / 0.9);
      if (k !== last) {
        last = k;
        if (st.cartonFill >= 6) { if (st.closeCarton() < 0 || st.pallet.count >= st.pallet.capacity) st.setPalletCount(4); }
        else st.setCartonFill(st.cartonFill + 1);
      }
    } };
  }, { pos: [0.6, 2.5, 3.6], target: [0.4, 0.95, 0] });

  return list;
}

export default function startGallery(sim) {
  const cad = sim && sim.meta ? sim.meta.cad : null;
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  const el = renderer.domElement;
  Object.assign(el.style, { position: "fixed", left: "0", top: "0", width: "100vw", height: "100vh", zIndex: 9000 });
  document.body.appendChild(el);
  const hud = document.createElement("div");
  Object.assign(hud.style, { position: "fixed", left: "12px", top: "10px", zIndex: 9001, font: "13px Arial", color: "#fff", background: "rgba(13,59,102,.85)", padding: "6px 10px", borderRadius: "4px" });
  document.body.appendChild(hud);

  const scene = new Scene();
  scene.background = new Color(0xdfe3e8);
  scene.fog = new Fog(0xdfe3e8, 80, 220);
  const tex = concreteTexture().clone();
  tex.needsUpdate = true;
  tex.repeat.set(12, 12);
  const floorGeo = new PlaneBufferGeometry(72, 72);
  floorGeo.rotateX(-Math.PI / 2);
  const floor = new Mesh(floorGeo, new MeshLambertMaterial({ map: tex }));
  floor.position.set(14, 0, 10);
  floor.receiveShadow = true;
  scene.add(floor);
  // lights: same values as FootwearSimulator.addLights(), shadow frustum fitted to the gallery
  scene.add(new HemisphereLight(0xf6f8ff, 0x88735e, 0.64));
  const center = new Vector3(14, 0, 10);
  const key = new DirectionalLight(0xfff1db, 0.78);
  key.position.copy(center).add(new Vector3(-27, 42, 28));
  const target = new Object3D();
  target.position.copy(center);
  scene.add(target);
  key.target = target;
  key.castShadow = true;
  key.shadow.mapSize.set(4096, 4096);
  Object.assign(key.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 140 });
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  scene.add(key);
  const fill = new DirectionalLight(0xd7e7ff, 0.22);
  fill.position.copy(center).add(new Vector3(40, 50, -60));
  scene.add(fill);

  const items = exhibits(cad).map((e) => {
    const group = new Group();
    group.name = "exhibit-" + e.name;
    group.position.set(e.x, 0, e.z);
    const built = e.build(group);
    scene.add(group);
    return { ...e, group, ...built };
  });

  const camera = new PerspectiveCamera(50, 1, 0.05, 400);
  const controls = new OrbitControls(camera, el);
  const overview = { pos: [-12, 28, 46], target: [13, 0, 10] };
  function look(v, origin = [0, 0, 0]) {
    camera.position.set(v.pos[0] + origin[0], v.pos[1], v.pos[2] + origin[2]);
    controls.target.set(v.target[0] + origin[0], v.target[1], v.target[2] + origin[2]);
    controls.update();
  }
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  window.addEventListener("resize", resize);
  look(overview);

  let t = 0, current = null;
  function pose(dt) {
    for (const it of items) {
      it.pose(t, dt);
      if (it.api && it.api.update) it.api.update(dt, dt);
    }
  }
  function render() {
    renderer.render(scene, camera);
    const { calls, triangles } = renderer.info.render;
    hud.textContent = `Asset gallery · ${current || "overview"} · t=${t.toFixed(1)} s · ${calls} draw calls · ${triangles} tris`;
    return { calls, triangles };
  }
  let running = true, prev = performance.now();
  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.1, (now - prev) / 1000) * TIME_LAPSE;
    prev = now;
    t += dt;
    pose(dt);
    controls.update();
    render();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  const api = {
    renderer, scene, camera, items,
    names: items.map((i) => i.name),
    pause() { running = false; },
    resume() { if (!running) { running = true; prev = performance.now(); requestAnimationFrame(loop); } },
    // deterministic: advance gallery time to `time` in fixed steps, then render
    setTime(time, step = 0.1) {
      if (time < t) { t = 0; }
      while (t < time - 1e-6) { const dt = Math.min(step, time - t); t += dt; pose(dt); }
      return render();
    },
    focus(name) {
      current = name === "overview" ? null : name;
      const it = items.find((i) => i.name === name);
      if (!it) look(overview);
      else look(it.view, [it.x, 0, it.z]);
      return render();
    },
    // draw calls with only this exhibit visible (floor + lights included), shadows included
    drawCalls(name) {
      items.forEach((i) => { i.group.visible = !name || i.name === name; });
      floor.visible = !name;
      const r = render();
      items.forEach((i) => { i.group.visible = true; });
      floor.visible = true;
      return r.calls;
    },
    dims: { orderPicker: ORDER_PICKER },
    dockPositions: dockPositions(cad),
    // measured envelope of a bare order picker (no operator, no load), lowered and fully raised
    measureOrderPicker() {
      const op = makeOrderPicker({ operator: false });
      const box = new Box3().setFromObject(op.group);
      const lowered = { width: box.max.x - box.min.x, length: box.max.z - box.min.z, height: box.max.y };
      op.setLift(ORDER_PICKER.maxLift);
      const raised = new Box3().setFromObject(op.group);
      return { ...lowered, raisedHeight: raised.max.y, forkTopRaised: ORDER_PICKER.forkTopLowered + ORDER_PICKER.maxLift };
    },
    // meshes (= draw calls) of each asset alone, without operator, load, mock aisle or wall
    bareCalls() {
      const n = (o) => meshCount(o.group || o);
      return {
        orderPicker: n(makeOrderPicker({ operator: false })), forklift: n(makeCounterbalanceForklift({ operator: false })),
        palletJack: n(makeElectricPalletJack()), semiTrailer: n(makeTrailer({ type: "semi" })), boxTruck: n(makeTrailer({ type: "box" })),
        rollCage: n(makeRollCage()), stagingLanes: n(makeStagingLanes()), palletBuild: n(makePalletBuild()),
        stretchWrap: n(makeStretchWrap()), dockLeveller: n(makeDockLeveller()), inboundStaging: n(makeInboundStaging()),
        qcTable: n(makeQcTable()), receivingDesk: n(makeReceivingDesk()), ecomStation: n(makeEcomPackStation()), b2bStation: n(makeB2BCartonStation()),
      };
    },
  };
  window.__assets = api;
  return api;
}
