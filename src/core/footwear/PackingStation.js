// 3D View for Phase 6C multi-packer stations (E-com parcel + B2B store carton),
// physical Receiving Staging pallets, Bay A parcel roll cages, Bay B store pallet build/wrap/shuttle,
// and Bay A/B/C carrier trucks & trailers. Pure renderer driven strictly by WarehouseSim state;
// all equipment models come from src/core/footwear/assets/ (all illustrative except CAD dock positions).
import { BoxGeometry, Color, Group, InstancedMesh, Matrix4, MeshLambertMaterial, Vector3 } from "three";
import { createHumanPicker } from "./human";
import { cardboardTexture } from "./textures";
import {
  makeEcomPackStation,
  makeB2BCartonStation,
  makeRollCage,
  makePalletBuild,
  makeStretchWrap,
  makeElectricPalletJack,
  makeTrailer,
  dockPositions,
  alignTrailerToDock,
  palletParts,
  Kit,
} from "./assets";

const MAX_STAGING_VISUAL = 12;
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

    this.palletBuildPos = new Vector3(B.east - 5.7, 0, this.dockB.z - 0.8);

    // 1. Multi-packer stations (lazily populated; default 4: 2 E-com + 2 B2B)
    this.stationViews = []; // { index, type, asset, human, group }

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

    // 3. Bay A Parcel Roll Cages (2x assets/outbound.makeRollCage, synced live to outbound.bayA)
    this.cagesA = [0, 1].map((idx) => {
      const cage = makeRollCage({ seed: 3 + idx * 7 });
      cage.setCount(0);
      cage.group.position.set(B.east - 4.0 - idx * 1.7, 0, this.dockA.z + 0.85);
      cage.group.rotation.y = Math.PI / 2; // open front facing west toward packers
      this.group.add(cage.group);
      return cage;
    });

    // 4. Bay B Store Pallet Build + Stretch Wrap + Electric Pallet Jack Shuttle
    this.palletGroup = new Group();
    this.palletGroup.position.copy(this.palletBuildPos);
    this.palletGroup.rotation.y = Math.PI / 2;
    this.palletBuild = makePalletBuild({ layers: 2, seed: 7 });
    show(this.palletBuild, "setCount", 0);
    this.stretchWrap = makeStretchWrap({ machine: false, height: 0.72 });
    show(this.stretchWrap, "setProgress", 0);
    this.palletGroup.add(this.palletBuild.group, this.stretchWrap.group);
    this.group.add(this.palletGroup);

    this.shuttle = makeElectricPalletJack();
    this.shuttle.group.visible = false;
    this.group.add(this.shuttle.group);

    // 5. Dock Trailers / Trucks (hidden when state === "away" -> 0 draw calls at idle overview!)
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
      if (!view || view.type !== wantType) {
        if (view) this.group.remove(view.group);
        const asset = wantType === "ecom"
          ? makeEcomPackStation({ seed: 9 + i * 3 })
          : makeB2BCartonStation({ seed: 12 + i * 5 });
        // Start clean with 0 queued/packed items at t=0 so empty instanced meshes cost 0 draw calls
        show(asset, "setQueue", 0);
        if (wantType === "ecom") {
          show(asset, "setOnBench", false);
          show(asset, "setOutgoing", 0);
        } else {
          show(asset, "setCartonFill", 0);
          show(asset, "setPalletCount", 0);
        }
        const human = createHumanPicker(i + 2);
        human.updatePose({ mode: "idle" });
        asset.packerAnchor.add(human.group);
        asset.group.position.set(st.x, 0, st.z);
        this.group.add(asset.group);
        view = { index: i, type: wantType, asset, human, group: asset.group, pos: new Vector3(st.x, 0, st.z + 0.7) };
        this.stationViews[i] = view;
      }
      view.group.visible = true;
      view.group.position.set(st.x, 0, st.z);
      view.pos.set(st.x, 0, st.z + 0.7);
    }
    for (let i = count; i < this.stationViews.length; i++) {
      if (this.stationViews[i]) this.stationViews[i].group.visible = false;
    }
  }

  reset(simCore = null) {
    this.stagingKey = "";
    this.stagingPalletMesh.count = 0;
    this.stagingPalletMesh.instanceMatrix.needsUpdate = true;
    this.stagingCargoMesh.count = 0;
    this.stagingCargoMesh.instanceMatrix.needsUpdate = true;

    this.cagesA.forEach((c) => show(c, "setCount", 0));
    show(this.palletBuild, "setCount", 0);
    show(this.stretchWrap, "setProgress", 0);
    this.palletGroup.position.copy(this.palletBuildPos);
    this.palletGroup.rotation.y = Math.PI / 2;
    this.shuttle.group.visible = false;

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
    this.ensureStations(simCore);

    const pk = simCore.packing;
    const ob = simCore.outbound;

    // 1. Update multi-packer stations & human packers
    const ecomWait = pk.ecomOrder.length;
    const b2bWait = pk.b2bOrder.length;
    for (let i = 0; i < simCore.packStationCount; i++) {
      const st = simCore.packStations[i];
      const view = this.stationViews[i];
      if (!view) continue;
      const job = st.activeJob;
      if (job) {
        const frac = Math.min(1, job.elapsed / Math.max(1, job.duration));
        view.human.updatePose({ mode: "unload", unloadT: job.elapsed * 0.85 });
        if (view.type === "ecom") {
          show(view.asset, "setQueue", Math.min(6, Math.max(1, ecomWait)));
          show(view.asset, "setOnBench", true);
          show(view.asset, "setOutgoing", Math.min(10, st.ordersPacked % 11));
        } else {
          show(view.asset, "setQueue", Math.min(6, Math.max(1, b2bWait)));
          show(view.asset, "setCartonFill", Math.max(1, Math.min(6, Math.ceil(frac * job.count))));
          show(view.asset, "setPalletCount", Math.min(12, ob.bayB.cartonsOnPallet + ob.bayB.wrappedPalletsReady * 8));
        }
      } else {
        view.human.updatePose({ mode: "idle" });
        if (view.type === "ecom") {
          show(view.asset, "setQueue", Math.min(6, ecomWait));
          show(view.asset, "setOnBench", false);
          show(view.asset, "setOutgoing", Math.min(10, st.ordersPacked % 11));
        } else {
          show(view.asset, "setQueue", Math.min(6, b2bWait));
          show(view.asset, "setCartonFill", 0);
          show(view.asset, "setPalletCount", Math.min(12, ob.bayB.cartonsOnPallet));
        }
      }
      view.asset.update(simDt);
    }

    // 2. Sync physical Receiving Staging pallets (visible while in QC or ready for FL put-away)
    const visibleStaging = simCore.stagingPallets.filter((p) => p.status === "qc" || p.status === "ready");
    const stagingKey = visibleStaging.map((p) => `${p.id}:${p.status}:${p.x}:${p.z}`).join("|");
    if (stagingKey !== this.stagingKey) {
      this.stagingKey = stagingKey;
      this.syncStaging(visibleStaging);
    }


    // 3. Sync Bay A Parcel Roll Cages (12 parcels per cage -> map visually across 48 cage slots)
    const cageCap = simCore.config.parcelCageCapacity;
    const readyA = ob.bayA.cagesReady;
    const curA = ob.bayA.parcelsInCage;
    // Cage 0 shows first full ready cage (or current filling cage); Cage 1 shows second cage
    if (readyA >= 1) {
      show(this.cagesA[0], "setCount", Math.min(this.cagesA[0].capacity, 32));
      show(this.cagesA[1], "setCount", readyA >= 2 ? 32 : Math.round((curA / cageCap) * 32));
    } else {
      show(this.cagesA[0], "setCount", Math.round((curA / cageCap) * 32));
      show(this.cagesA[1], "setCount", 0);
    }

    // 4. Sync Bay B Store Pallet Build, Stretch Wrap, and Electric Pallet Jack Shuttle
    const bayB = ob.bayB;
    const sh = bayB.shuttle;
    if (sh.active) {
      const loaded = sh.phase !== "return";
      show(this.palletBuild, "setCount", loaded ? 8 : 0);
      show(this.stretchWrap, "setProgress", loaded ? 1 : 0);
      this.palletGroup.position.set(sh.x, 0.10, sh.z);
      this.palletGroup.rotation.y = Math.PI / 2;
      this.shuttle.group.visible = true;
      this.shuttle.group.position.set(
        sh.x + Math.sin(sh.heading) * 0.45,
        0,
        sh.z + Math.cos(sh.heading) * 0.45
      );
      this.shuttle.group.rotation.y = sh.heading;
      this.shuttle.setLift(loaded ? 1 : 0);
      this.shuttle.setDriving(sh.phase === "load" ? 0 : 1.3);
      this.shuttle.update(simDt, realDt);
    } else {
      this.shuttle.group.visible = false;
      this.palletGroup.position.copy(this.palletBuildPos);
      this.palletGroup.rotation.y = Math.PI / 2;
      const shownCartons = bayB.wrappedPalletsReady > 0 ? 8 : bayB.cartonsOnPallet;
      show(this.palletBuild, "setCount", shownCartons);
      if (bayB.wrappedPalletsReady > 0) {
        show(this.stretchWrap, "setProgress", 1);
      } else if (bayB.wrapping) {
        const p = Math.max(0.15, Math.min(1, 1 - bayB.wrapTimer / 90));
        show(this.stretchWrap, "setProgress", p);
      } else {
        show(this.stretchWrap, "setProgress", 0);
      }
    }

    // 5. Sync Dock A, B, C Trailers (aligned to CAD docks; doors open during load/unload; drive +X on departure)
    this.syncDockTruck(this.truckA, this.dockA, this.doorA, simCore.inboundTruck, ob.bayA.truck, ob.bayA.cagesLoaded);
    this.syncDockTruck(this.truckB, this.dockB, this.doorB, null, ob.bayB.truck, Math.max(1, ob.bayB.truck.loadedThisTrip));
    this.syncDockTruck(this.truckC, this.dockC, this.doorC, null, ob.bayC.truck, Math.max(1, ob.bayC.loadsShipped));
  }

  syncDockTruck(trailer, dock, doorMesh, inboundTr, outboundTr, cargoCount) {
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

    if (activeTr.mode === "inbound") {
      const remaining = tr.pendingPallets ? tr.pendingPallets.length : 0;
      show(trailer, "setPalletCount", Math.min(trailer.capacity, Math.max(0, remaining * 2)));
    } else {
      show(trailer, "setPalletCount", Math.min(trailer.capacity, Math.max(0, cargoCount)));
    }
  }

  getPackerAgents(simCore) {
    if (!simCore) return [];
    const list = [];
    for (let i = 0; i < Math.min(simCore.packStationCount, this.stationViews.length); i++) {
      const st = simCore.packStations[i];
      const view = this.stationViews[i];
      if (!view) continue;
      const typeLabel = st.stationType === "ecom" ? "E-com" : st.stationType === "b2b" ? "B2B" : "Mixed";
      const job = st.activeJob;
      const task = job
        ? `${typeLabel} packing Order #${job.orderId} (${job.count} boxes) · ${st.ordersPacked} done`
        : `Idle (${typeLabel} station) · ${st.ordersPacked} done`;
      list.push({
        id: st.id,
        label: `Packer ${st.id} (${typeLabel})`,
        kind: "packer",
        color: st.stationType === "ecom" ? "#0e8a7d" : "#b45309",
        pos: view.pos,
        heading: Math.PI / 2,
        active: !!job,
        visible: view.group.visible,
        statusText: task,
        object: view.group,
      });
    }
    return list;
  }

  getDispatchAgent(simCore) {
    const sh = simCore ? simCore.outbound.bayB.shuttle : null;
    return {
      id: "DS",
      label: "Dispatch Pallet Jack DS",
      kind: "forklift",
      color: "#e67618",
      pos: this.shuttle.group.position,
      heading: this.shuttle.group.rotation.y + Math.PI / 2,
      active: Boolean(sh && sh.active),
      visible: this.shuttle.group.visible,
      statusText: `Loading wrapped store pallet into Bay B trailer · ${simCore ? simCore.packing.palletsShipped : 0} shipped`,
      object: this.shuttle.group,
    };
  }
}
