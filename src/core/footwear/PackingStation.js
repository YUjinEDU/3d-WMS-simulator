// 3D view of the packing and shipping area: pack stations with their packers, the pallets on Receiving Staging, the pallet
// jack, the people pushing cages, and the dock trailers. Goods come only from packingView (session/packingView.js) and are
// drawn by PackingGoods.js. A pure observer of WarehouseSim; equipment models are illustrative (assets/).
import { BoxGeometry, Color, Group, InstancedMesh, Matrix4, MeshLambertMaterial, Vector3 } from "three";
import { createHumanPicker } from "./human";
import { cardboardTexture } from "./textures";
import { packerWork, dockWork } from "../session/packerText";
import { packingView } from "../session/packingView";
import PackingGoods from "./PackingGoods";
import PackingLine from "./PackingLine";
import { FIXED_DT } from "../sim/WarehouseSim";
import { makePackBench, makeElectricPalletJack, makeTrailer, dockPositions, alignTrailerToDock, palletParts, Kit } from "./assets";
import { t } from "../words";

const MAX_STAGING_VISUAL = 12;
// Hand cart of a packer on the way to the bay. Local +x = walking direction.
function makeCart() {
  const k = new Kit();
  k.box(0.95, 0.05, 0.6, 0.85, 0.2, 0, 0x5b6470);
  for (const sx of [0.45, 1.25]) for (const sz of [-0.24, 0.24]) k.cyl(0.07, 0.04, sx, 0.08, sz, 0x22262b, "z", 12);
  for (const sz of [-0.26, 0.26]) k.box(0.04, 0.85, 0.04, 0.4, 0.62, sz, 0x8d97a3);
  k.box(0.04, 0.04, 0.56, 0.4, 1.04, 0, 0x8d97a3);
  return k.mesh();
}
const mix = (a, b, f) => a + (b - a) * f;
const turn = (a, b, f) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * f;

const tmpMat = new Matrix4();
const tmpCol = new Color();

// Asset setters rebuild instance buffers and flag a GPU upload; call them only when the shown value changes.
function show(target, method, value) {
  const memo = target.__shown || (target.__shown = {});
  if (memo[method] === value) return;
  memo[method] = value;
  target[method](value);
}

export default class PackingStation {
  constructor(w) {
    this.w = w;
    this.group = new Group();
    w.scene.add(this.group);

    const B = w.building.bounds;
    const docks = dockPositions(w.meta.cad, B);
    this.dockA = docks[0] || { letter: "A", x: B.east, z: w.building.doorZs[0] };
    this.dockB = docks[1] || { letter: "B", x: B.east, z: w.building.doorZs[1] };
    this.dockC = docks[2] || { letter: "C", x: B.east, z: w.building.doorZs[2] };

    this.doorA = w.building.group.getObjectByName("dock-A");
    this.doorB = w.building.group.getObjectByName("dock-B");
    this.doorC = w.building.group.getObjectByName("dock-C");

    this.goods = new PackingGoods(this.group);
    this.view = this.before = null; // packingView of the last two ticks
    this.pushers = {}; // bay -> the person who pushes its cages or its lot
    this.line = new PackingLine(w, this.group, this.goods); // packFlow "line"
    this.lineState = null;

    // 1. Multi-packer stations (lazily populated; default 4: 2 E-com + 2 B2B)
    this.stationViews = []; // { index, type, bench, human, walker, cart, pos, heading }

    // 2. Receiving Staging dynamic pallets (2 shared instanced meshes -> 0 draw calls when empty!)
    const palGeo = palletParts(new Kit()).geometry();
    this.stagingPalletMesh = new InstancedMesh(
      palGeo,
      new MeshLambertMaterial({ color: 0xffffff, vertexColors: true }),
      MAX_STAGING_VISUAL
    );
    this.stagingPalletMesh.setColorAt(0, new Color(0xffffff));
    this.stagingPalletMesh.count = 0;
    this.stagingPalletMesh.frustumCulled = false;

    this.stagingCargoMesh = new InstancedMesh(
      new BoxGeometry(1.12, 0.92, 0.94),
      new MeshLambertMaterial({ map: cardboardTexture() }),
      MAX_STAGING_VISUAL
    );
    this.stagingCargoMesh.setColorAt(0, new Color(0xb88b58));
    this.stagingCargoMesh.count = 0;
    this.stagingCargoMesh.castShadow = true;
    this.stagingCargoMesh.receiveShadow = true;
    this.stagingCargoMesh.frustumCulled = false;
    this.group.add(this.stagingPalletMesh, this.stagingCargoMesh);

    // 3. Electric pallet jack of Bay B
    this.shuttle = makeElectricPalletJack();
    this.shuttle.group.visible = false;
    this.group.add(this.shuttle.group);

    // 4. Dock Trailers / Trucks (hidden when state === "away" -> 0 draw calls at idle overview!)
    this.truckA = makeTrailer({ type: "box", tractor: true, seed: 11 });
    alignTrailerToDock(this.truckA, this.dockA, { gap: 0.15 });
    this.truckA.group.visible = false;
    this.group.add(this.truckA.group);

    this.truckB = makeTrailer({ type: "semi", tractor: true, seed: 5 });
    alignTrailerToDock(this.truckB, this.dockB, { gap: 0.15 });
    this.truckB.setCutaway(true); // cutaway side so loaded store pallets are clearly visible inside the trailer!
    this.truckB.group.visible = false;
    this.group.add(this.truckB.group);

    this.truckC = makeTrailer({ type: "box", tractor: true, seed: 17 });
    alignTrailerToDock(this.truckC, this.dockC, { gap: 0.15 });
    this.truckC.group.visible = false;
    this.group.add(this.truckC.group);

    this.stagingKey = "";
  }

  ensureStations(simCore) {
    const count = simCore.packStationCount;
    for (let i = 0; i < count; i++) {
      const st = simCore.packStations[i];
      const wantType = st.stationType === "ecom" ? "ecom" : "b2b";
      let view = this.stationViews[i];
      const inLine = Boolean(this.lineState); // no place for finished cartons beside the bench
      if (!view || view.type !== wantType || view.inLine !== inLine) {
        if (view) this.group.remove(view.group, view.walker);
        const bench = makePackBench(wantType, { outPallet: !inLine }), human = createHumanPicker(i + 2), walker = new Group(), cart = makeCart();
        human.updatePose({ mode: "idle" });
        cart.visible = false;
        walker.add(cart, human.group);
        this.group.add(bench, walker);
        view = { walker, cart, inLine, heading: Math.PI / 2, index: i, type: wantType, human, group: bench, pos: new Vector3(st.x, 0, st.z + 0.7) };
        this.stationViews[i] = view;
      }
      view.walker.visible = view.group.visible = true;
      view.group.position.set(st.x, 0, st.z);
      if (!st.packer) { // direct flow: at the bench for good
        view.pos.set(st.x, 0, st.z + 0.7);
        view.heading = Math.PI / 2;
        view.walker.position.copy(view.pos);
        view.walker.rotation.y = view.heading;
      }
    }
    for (let i = count; i < this.stationViews.length; i++) {
      // A closed station's packer may still be on the way back.
      if (this.stationViews[i]) {
        this.stationViews[i].group.visible = false;
        this.stationViews[i].walker.visible = Boolean(simCore.packStations[i].packer) && simCore.packStations[i].packer.phase !== "idle";
      }
    }
  }

  reset(simCore = null) {
    this.stagingKey = "";
    this.stagingPalletMesh.count = 0;
    this.stagingPalletMesh.instanceMatrix.needsUpdate = true;
    this.stagingCargoMesh.count = 0;
    this.stagingCargoMesh.instanceMatrix.needsUpdate = true;

    this.view = this.before = null;
    this.line.reset();
    this.goods.begin();
    this.goods.end();
    this.shuttle.group.visible = false;
    for (const p of Object.values(this.pushers)) p.group.visible = false;

    this.truckA.group.visible = false;
    this.truckB.group.visible = false;
    this.truckC.group.visible = false;
    if (this.doorA) this.doorA.visible = true;
    if (this.doorB) this.doorB.visible = true;
    if (this.doorC) this.doorC.visible = true;

    if (simCore) this.syncFromSim(simCore, 0, 0);
  }

  // Rebuild Receiving Staging instance buffers (only when the visible pallet set changes).
  syncStaging(visibleStaging) {
    let sn = 0;
    for (let i = 0; i < visibleStaging.length && sn < MAX_STAGING_VISUAL; i++) {
      const pal = visibleStaging[i];
      tmpMat.makeTranslation(pal.x, 0, pal.z);
      this.stagingPalletMesh.setMatrixAt(sn, tmpMat);
      this.stagingPalletMesh.setColorAt(sn, tmpCol.setHex(0xffffff));

      const cargoH = Math.max(0.45, Math.min(1.15, 0.35 + (pal.totalQty / 36) * 0.75));
      tmpMat.makeScale(1, cargoH / 0.92, 1).setPosition(pal.x, 0.144 + cargoH / 2, pal.z);
      this.stagingCargoMesh.setMatrixAt(sn, tmpMat);
      // Warm amber tint while undergoing QC/LPN inspection; crisp kraft once QC-passed & ready for put-away
      this.stagingCargoMesh.setColorAt(sn, tmpCol.setHex(pal.status === "qc" ? 0xd99b43 : 0xb88b58));
      sn++;
    }
    this.stagingPalletMesh.count = sn;
    this.stagingCargoMesh.count = sn;
    this.stagingPalletMesh.instanceMatrix.needsUpdate = true;
    this.stagingCargoMesh.instanceMatrix.needsUpdate = true;
    if (this.stagingPalletMesh.instanceColor) this.stagingPalletMesh.instanceColor.needsUpdate = true;
    if (this.stagingCargoMesh.instanceColor) this.stagingCargoMesh.instanceColor.needsUpdate = true;
  }

  syncFromSim(simCore, simDt = 0, realDt = 0) {
    if (!simCore) return;
    const state = this.lineState = this.line.state(simCore);
    this.line.setOn(Boolean(state));
    this.ensureStations(simCore);

    // Goods and people move between the last two ticks.
    if (!this.view || this.tick !== simCore.tickCount || this.core !== simCore) {
      this.before = this.core === simCore && simCore.tickCount - this.tick === 1 ? this.view : null;
      this.view = packingView(simCore);
      this.tick = simCore.tickCount;
      this.core = simCore;
    }
    const f = Math.max(0, Math.min(1, (simCore._accum || 0) / FIXED_DT)), { goods, view } = this;

    // 1. Pack stations and their packers. The packer of a station closed since may still be walking.
    goods.begin();
    simCore.packStations.forEach((real, i) => {
      const st = state ? state.packStations[i] : real;
      if (this.stationViews[i]) this.syncPacker(simCore, st, this.stationViews[i], view.stations[i], state ? state.f : f);
      goods.station(real, view.stations[i], i, real.packer && this.stationViews[i], !state);
    });

    // 2. Sync physical Receiving Staging pallets (visible while in QC or ready for FL put-away)
    const visibleStaging = simCore.stagingPallets.filter((p) => p.status === "qc" || p.status === "ready");
    const stagingKey = visibleStaging.map((p) => `${p.id}:${p.status}:${p.x}:${p.z}`).join("|");
    if (stagingKey !== this.stagingKey) {
      this.stagingKey = stagingKey;
      this.syncStaging(visibleStaging);
    }

    // packFlow "line" draws its containers, people, jack and trucks itself.
    if (state) {
      this.line.sync(state, simDt, realDt);
      goods.end();
      for (const p of Object.values(this.pushers)) p.group.visible = false;
      this.shuttle.group.visible = false;
      for (const t of [this.truckA, this.truckB, this.truckC]) t.group.visible = false;
      return;
    }

    // 3. Cages, pallets and the lot: in their bay, on the way, in the truck
    const was = new Map(this.before ? this.before.containers.map((c) => [c.id, c]) : []);
    for (const c of view.containers) {
      const p = was.get(c.id) || c;
      goods.container(c, mix(p.x, c.x, f), mix(p.z, c.z, f));
    }
    goods.end();
    this.syncPushers(view, f);
    this.syncJack(simCore, simDt, realDt, f);

    // 4. Sync Dock A, B, C Trailers (aligned to CAD docks; doors open during load/unload; drive +X on departure)
    this.syncDockTruck(this.truckA, this.dockA, this.doorA, simCore.inboundTruck, simCore.outbound.bayA.truck);
    this.syncDockTruck(this.truckB, this.dockB, this.doorB, null, simCore.outbound.bayB.truck);
    this.syncDockTruck(this.truckC, this.dockC, this.doorC, null, simCore.outbound.bayC.truck);
  }

  // The person at its engine position between the last two ticks, with what it carries.
  syncPacker(simCore, st, view, goods, f) {
    const w = st.packer, job = st.activeJob;
    if (!w) return view.human.updatePose(job ? { mode: "unload", unloadT: job.elapsed * 0.85 } : { mode: "idle" });
    view.heading = turn(w.prevHeading, w.heading, f);
    view.pos.set(mix(w.prevX, w.x, f), 0, mix(w.prevZ, w.z, f));
    view.walker.position.copy(view.pos);
    view.walker.rotation.y = view.heading;
    const cart = w.phase === "carry" || w.phase === "place" || w.phase === "back" && w.path.length > 1 || w.phase === "load" && w.path.length <= w.pathIdx;
    view.cart.visible = cart;
    this.goods.carried(goods, view.pos, view.heading, cart);
    if (this.lineState && this.linePacker(w, st, view, f)) return;
    if (w.pathIdx < w.path.length && Math.abs(w.stride - w.prevStride) > 1e-4) view.human.updatePose({ mode: "walk", stride: mix(w.prevStride, w.stride, f) });
    else if (w.phase === "pack" && job) view.human.updatePose({ mode: "unload", unloadT: job.elapsed * 0.85 });
    else if (w.phase === "grab" || w.phase === "load" || w.phase === "place") view.human.updatePose({ mode: "unload", unloadT: w.timer * 0.9 });
    else view.human.updatePose({ mode: "idle" });
  }

  // Walking to the line or sliding a carton onto it (packFlow "line").
  linePacker(w, st, view, f) {
    if (w.phase !== "put") return false;
    const walking = Math.abs(w.stride - w.prevStride) > 1e-4;
    view.human.updatePose(walking ? { mode: "walk", stride: mix(w.prevStride, w.stride, f) } : { mode: "idle" });
    return this.line.packerPut(st, view, this.lineState.line, f);
  }

  // Bay A cages and the Bay C lot are pushed by hand; who does it waits beside the door in between.
  syncPushers(view, f) {
    for (const p of Object.values(this.pushers)) p.group.visible = false;
    view.people.forEach((now, i) => {
      const p = this.pushers[now.bay] || (this.pushers[now.bay] = createHumanPicker(i + 1));
      if (!p.group.parent) this.group.add(p.group);
      const was = this.before && this.before.people.find((q) => q.bay === now.bay) || now;
      p.group.visible = true;
      p.group.position.set(mix(was.x, now.x, f), 0, mix(was.z, now.z, f));
      p.group.rotation.y = turn(was.heading, now.heading, f);
      p.updatePose(now.walking ? { mode: "walk", stride: now.stride < was.stride ? now.stride : mix(was.stride, now.stride, f) } : { mode: "idle" });
    });
  }

  syncJack(simCore, simDt, realDt, f) {
    const now = this.view.jack, was = this.before ? this.before.jack : now, h = turn(was.heading, now.heading, f), body = 0.45;
    this.shuttle.group.visible = now.active || Boolean(simCore.traffic.packLine);
    this.shuttle.group.position.set(mix(was.x, now.x, f) + Math.sin(h) * body, 0, mix(was.z, now.z, f) + Math.cos(h) * body);
    this.shuttle.group.rotation.y = h;
    this.shuttle.setLift(now.loaded ? 1 : 0);
    this.shuttle.setDriving(now.moving ? 1.3 : 0);
    this.shuttle.update(simDt, realDt);
  }

  syncDockTruck(trailer, dock, doorMesh, inboundTr, outboundTr) {
    // At Dock A, show whichever truck is active (inbound receiving truck OR outbound parcel truck)
    const activeTr = inboundTr && inboundTr.state !== "away"
      ? { mode: "inbound", tr: inboundTr }
      : (outboundTr && outboundTr.state !== "away" ? { mode: "outbound", tr: outboundTr } : null);

    if (!activeTr) {
      trailer.group.visible = false;
      if (doorMesh) doorMesh.visible = true;
      return;
    }

    const tr = activeTr.tr;
    trailer.group.visible = true;
    const dockX = dock.x + 0.15;
    // Map sim truck.x (dock.x + 3.2 when docked, greater when docking/departing) to exact dock alignment
    const offset = Math.max(0, tr.x - (dock.x + 3.2));
    trailer.group.position.set(dockX + offset, 0, dock.z);
    trailer.group.rotation.set(0, Math.PI / 2, 0);

    const isAtDock = tr.state === "unloading" || tr.state === "loading";
    show(trailer, "setDoors", isAtDock ? 1 : 0);
    if (doorMesh) doorMesh.visible = !isAtDock;

    // What leaves is drawn carton by carton (PackingGoods); this is only the pallets still to be unloaded.
    const remaining = activeTr.mode === "inbound" && tr.pendingPallets ? tr.pendingPallets.length : 0;
    show(trailer, "setPalletCount", Math.min(trailer.capacity, remaining));
  }

  getPackerAgents(simCore) {
    if (!simCore) return [];
    const list = [];
    for (let i = 0; i < this.stationViews.length; i++) {
      const st = simCore.packStations[i];
      const view = this.stationViews[i];
      if (!view) continue;
      const typeLabel = st.stationType === "ecom" ? t("ship.ecom") : st.stationType === "b2b" ? t("ship.b2b") : t("ps.mixed");
      const work = packerWork(simCore, st);
      if (i >= simCore.packStationCount && !work.active) continue;
      list.push({
        id: st.id,
        label: t("ps.label", { id: st.id, typeLabel }),
        kind: "packer",
        color: st.stationType === "ecom" ? "#0e8a7d" : "#b45309",
        pos: view.pos,
        heading: view.heading,
        active: work.active,
        visible: view.group.visible || view.walker.visible,
        statusText: [work.state, work.order && t("mon.order", { order: work.order }), work.detail].filter(Boolean).join(" · "),
        object: view.group,
      });
    }
    return list;
  }

  // The dock workers of packFlow "line", to follow and to mark on the plan.
  getDockAgents(simCore) {
    const state = simCore && this.lineState;
    if (!state) return [];
    return state.line.workers.map((worker) => {
      const v = this.line.workers.get(worker.id);
      const work = dockWork(simCore, worker);
      return v && {
        id: worker.id, label: t("ps.dockworker", { id: worker.id }), kind: "packer", dock: true, color: "#7c3aed", pos: v.pos, heading: v.heading,
        active: work.active, visible: true, statusText: [work.state, work.detail].filter(Boolean).join(" · "), object: v.group,
      };
    }).filter(Boolean);
  }

  getDispatchAgent(simCore) {
    const sh = simCore ? simCore.outbound.bayB.shuttle : null;
    return {
      id: "DS",
      label: t("ps.carrier"),
      kind: "forklift",
      color: "#e67618",
      pos: this.shuttle.group.position,
      heading: this.shuttle.group.rotation.y + Math.PI / 2,
      active: Boolean(sh && sh.active),
      visible: this.shuttle.group.visible,
      statusText: t("ps.loading", { count: simCore ? simCore.packing.palletsShipped : 0 }),
      object: this.shuttle.group,
    };
  }
}
