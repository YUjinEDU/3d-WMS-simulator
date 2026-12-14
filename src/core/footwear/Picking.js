import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute,
  Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, Vector3,
} from "three";
import { pick } from "./inventory";
import { createHumanPicker } from "./human";
import { makePickingTrolley } from "./props";
import { planWaveRoute } from "./routing";
import { cardboardTexture } from "./textures";

const PICKER_COLORS = [0x00b4a6, 0xe88c24, 0x4c7cf0];
const PICKER_CSS = ["#00a396", "#e07b18", "#3c6be6"];
const PICKER_MUTED = [0x88b8b4, 0xcab094, 0x98add8];
const markerGeo = new CylinderGeometry(0.30, 0.30, 0.02, 12);
const parcelGeo = new BoxGeometry(0.35, 0.145, 0.27);
const tmpVec = new Vector3();
const tmpMat = new Matrix4();

// Flat floor ribbon + upcoming-stop markers for one active wave route (2 draw calls when visible).
function createRouteVisual(scene, colorHex, mutedHex) {
  const group = new Group();
  group.visible = false;

  const ribbonGeo = new BufferGeometry();
  const ribbonMat = new MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.86,
    side: DoubleSide,
    depthWrite: false,
  });
  const ribbon = new Mesh(ribbonGeo, ribbonMat);
  ribbon.frustumCulled = false;
  ribbon.renderOrder = 2;
  group.add(ribbon);

  const markerMat = new MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9, depthWrite: false });
  const markers = new InstancedMesh(markerGeo, markerMat, 36);
  markers.count = 0;
  markers.frustumCulled = false;
  markers.renderOrder = 3;
  group.add(markers);

  scene.add(group);
  const bright = new Color(colorHex);
  const muted = new Color(mutedHex);
  let cachedPts = [];
  let cachedStops = [];

  function setRoute(waypoints, orderedStops, completedWaypoints = 0, completedStops = 0) {
    cachedPts = waypoints;
    cachedStops = orderedStops;
    if (!waypoints || waypoints.length < 2) {
      group.visible = false;
      return;
    }
    group.visible = true;
    const halfW = 0.17;
    const y = 0.036;
    const positions = [];
    const colors = [];
    const indices = [];
    let vCount = 0;

    for (let i = 0; i < waypoints.length - 1; i++) {
      const a = waypoints[i], b = waypoints[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 1e-4) continue;
      const nx = (-dz / len) * halfW;
      const nz = (dx / len) * halfW;
      // Extend corners slightly by halfW so 90-degree turns join cleanly without gaps
      const ex = (dx / len) * halfW;
      const ez = (dz / len) * halfW;
      const c = i < completedWaypoints ? muted : bright;
      const pts = [
        [a.x - ex + nx, y, a.z - ez + nz],
        [a.x - ex - nx, y, a.z - ez - nz],
        [b.x + ex + nx, y, b.z + ez + nz],
        [b.x + ex - nx, y, b.z + ez - nz],
      ];
      for (const p of pts) {
        positions.push(p[0], p[1], p[2]);
        colors.push(c.r, c.g, c.b);
      }
      indices.push(vCount, vCount + 1, vCount + 2, vCount + 1, vCount + 3, vCount + 2);
      vCount += 4;
    }

    ribbonGeo.setAttribute("position", new Float32BufferAttribute(positions, 3));
    ribbonGeo.setAttribute("color", new Float32BufferAttribute(colors, 3));
    ribbonGeo.setIndex(indices);
    ribbonGeo.computeBoundingSphere();

    let mCount = 0;
    for (let i = completedStops; i < orderedStops.length && mCount < 36; i++) {
      const s = orderedStops[i];
      tmpMat.makeTranslation(s.slot.x, 0.044, s.aisleZ);
      markers.setMatrixAt(mCount++, tmpMat);
    }
    markers.count = mCount;
    markers.instanceMatrix.needsUpdate = true;
  }

  function refreshProgress(completedWaypoints, completedStops) {
    if (group.visible) setRoute(cachedPts, cachedStops, completedWaypoints, completedStops);
  }

  function clear() {
    cachedPts = [];
    cachedStops = [];
    group.visible = false;
    markers.count = 0;
  }

  return { group, setRoute, refreshProgress, clear };
}

function createPickerUnit(sim, index) {
  const rig = new Group();
  const human = createHumanPicker(index);
  rig.add(human.group);
  const trolley = makePickingTrolley();
  trolley.group.position.set(1.02, 0, 0);
  rig.add(trolley.group);

  const parcel = new Mesh(parcelGeo, new MeshLambertMaterial({ map: cardboardTexture() }));
  parcel.castShadow = true;
  parcel.visible = false;
  sim.scene.add(rig, parcel);

  const routeVisual = createRouteVisual(sim.scene, PICKER_COLORS[index], PICKER_MUTED[index]);
  return {
    index,
    colorHex: PICKER_COLORS[index],
    rig,
    human,
    trolley,
    parcel,
    routeVisual,
    active: false,
    manual: false,
    phase: "idle", // "idle" | "outbound" | "travel" | "transfer" | "return" | "unload"
    waypoints: [],
    orderedStops: [],
    step: 0,
    stopCursor: 0,
    stride: 0,
    elapsed: 0,
    pickedCurrent: false,
    unloadTablePos: null,
    unloadTotal: 0,
    unloadRemaining: 0,
    walkedDistance: 0,
    plannedDistance: 0,
    waveId: null,
    waveTotalLines: 0,
    waveShortCount: 0,
    loadedOrderIds: [],
    getPickOpts: null,
    onPick: null,
    onUnloadBox: null,
    onComplete: null,
    last: null,
    cell: null,
    job: null,
    currentStop: null,
    shelfSide: 0,
  };
}

// Manages up to 3 concurrent realistic wave-batch pickers (and single-box manual picks).
export default class Picking {
  constructor(sim, status) {
    this.sim = sim;
    this.status = status;
    this.pickers = [0, 1, 2].map((i) => createPickerUnit(sim, i));
    this.reset();
  }

  // Backward-compatible accessors for primary picker (picker 0)
  get active() { return this.pickers.some((p) => p.active); }
  get rig() { return this.pickers[0].rig; }
  get phase() { return this.pickers[0].phase; }
  get last() { return this.pickers[0].last; }
  get cell() { return this.pickers[0].cell; }
  get job() { return this.pickers[0].job; }

  activeCount() {
    return this.pickers.filter((p) => p.active).length;
  }

  idlePicker() {
    return this.pickers.find((p) => !p.active) || null;
  }

  // Packing station drop-off slots beside the north row of packing tables
  unloadSlotFor(index) {
    const z = this.sim.building.zone;
    return {
      stop: { x: z.x0 + 1.6 + index * 2.6, z: z.z0 - 0.55 },
      table: new Vector3(z.x0 + 1.6 + index * 2.6, 1.04, z.z0 + 1.2),
    };
  }

  reset() {
    const io = this.sim.io;
    this.pickers.forEach((p, i) => {
      p.active = false;
      p.manual = false;
      p.phase = "idle";
      p.parcel.visible = false;
      p.trolley.clear();
      p.routeVisual.clear();
      p.waypoints = [];
      p.orderedStops = [];
      p.step = 0;
      p.stopCursor = 0;
      p.stride = 0;
      p.elapsed = 0;
      p.pickedCurrent = false;
      p.walkedDistance = 0;
      p.plannedDistance = 0;
      p.waveId = null;
      p.waveTotalLines = 0;
      p.waveShortCount = 0;
      p.loadedOrderIds = [];
      p.getPickOpts = null;
      p.onPick = null;
      p.onUnloadBox = null;
      p.onComplete = null;
      p.last = null;
      p.cell = null;
      p.job = null;
      p.currentStop = null;
      p.rig.visible = i === 0;
      p.rig.position.set(io.x, 0, io.z);
      p.rig.rotation.y = 0;
      p.human.updatePose({ mode: "idle" });
    });
    this.status.textContent = "Pick a box on level 1 or 2, or press Play / Step wave";
    this.sim.hoverDirty = true;
  }

  // Manual 1-box pick (kept compatible with Pick box click & automated checks).
  start(hit, manual = true) {
    const p = this.pickers[0];
    if (this.active) return;
    const w = this.sim;
    if (!hit || hit.loc.level > 2 || (manual && w.viewMode !== "boxes")) {
      this.status.textContent = "Choose a shoe box on level 1 or 2 in Boxes view";
      return;
    }
    const { loc, slot } = hit;
    const cell = w.inventory.locations.get(loc.id)[slot.cells[0]];
    const color = w.cartonColor(loc, slot, cell.index).clone();
    const stop = {
      loc,
      slot: { ...slot, cells: [...slot.cells] },
      cell,
      color,
      aisleZ: w.T.z(loc.aisleY),
    };
    const route = planWaveRoute([stop], w.meta.supportPoints, w.T, w.io, null);

    p.active = true;
    p.manual = true;
    p.phase = "outbound";
    p.rig.visible = true;
    p.rig.position.set(w.io.x, 0, w.io.z);
    p.trolley.clear();
    p.parcel.visible = false;
    p.waypoints = route.waypoints;
    p.orderedStops = route.orderedStops;
    p.step = 1;
    p.stopCursor = 0;
    p.stride = 0;
    p.elapsed = 0;
    p.pickedCurrent = false;
    p.walkedDistance = 0;
    p.plannedDistance = route.totalDistance;
    p.unloadTablePos = null;
    p.waveId = null;
    p.waveTotalLines = 1;
    p.waveShortCount = 0;
    p.last = { loc, slot: stop.slot, k: cell.index };
    p.cell = cell;
    p.job = null;
    p.currentStop = null;
    p.loadedOrderIds = [];
    p.getPickOpts = null;
    p.onPick = null;
    p.onUnloadBox = null;
    p.onComplete = null;
    p.routeVisual.setRoute(p.waypoints, p.orderedStops, 0, 0);
    this.status.textContent = "Picking " + loc.id + " · simulated";
    if (manual) w.inspectLocation(loc, true);
    w.hoverDirty = true;
  }

  // Start a realistic wave-batch picking tour (up to 27 items per trolley) on a specific picker unit.
  startWave(pickerUnit, { waveId, totalLines, shortCount, stops, getPickOpts, onPick, onUnloadBox, onComplete }) {
    const p = pickerUnit;
    const w = this.sim;
    const drop = this.unloadSlotFor(p.index);
    const enriched = stops.map((s) => ({ ...s, aisleZ: w.T.z(s.loc.aisleY) }));
    const route = planWaveRoute(enriched, w.meta.supportPoints, w.T, w.io, drop.stop);

    p.active = true;
    p.manual = false;
    p.phase = "travel";
    p.rig.visible = true;
    p.rig.position.set(w.io.x, 0, w.io.z);
    p.trolley.clear();
    p.loadedOrderIds = [];
    p.parcel.visible = false;
    p.waypoints = route.waypoints;
    p.orderedStops = route.orderedStops;
    p.step = 1;
    p.stopCursor = 0;
    p.stride = 0;
    p.elapsed = 0;
    p.pickedCurrent = false;
    p.walkedDistance = 0;
    p.plannedDistance = route.totalDistance;
    p.unloadTablePos = drop.table;
    p.unloadTotal = 0;
    p.unloadRemaining = 0;
    p.waveId = waveId;
    p.waveTotalLines = totalLines;
    p.waveShortCount = shortCount;
    p.getPickOpts = getPickOpts || null;
    p.onPick = onPick;
    p.onUnloadBox = onUnloadBox || null;
    p.onComplete = onComplete;
    p.last = null;
    p.cell = null;
    p.job = null;
    p.currentStop = null;
    p.routeVisual.setRoute(p.waypoints, p.orderedStops, 0, 0);
    this.status.textContent = `Wave #${waveId} · 0/${p.orderedStops.length} picks (${route.totalDistance.toFixed(0)} m)`;
    w.hoverDirty = true;
    return route.totalDistance;
  }

  // Exact local yaw turn (radians in [-PI, PI]) needed for the picker to face the target box on the shelf.
  shelfSideFor(p, stop) {
    const dx = stop.slot.x - p.rig.position.x;
    const dz = stop.slot.z - p.rig.position.z;
    let delta = Math.atan2(-dz, dx) - p.rig.rotation.y;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    return delta;
  }

  updatePicker(p, dt) {
    const w = this.sim;

    // ---------- 1. Picking / Box Transfer at shelf ----------
    if (p.phase === "transfer") {
      const stop = p.currentStop;
      const duration = p.manual ? 2.0 : 1.7;
      p.elapsed += dt;
      const t = Math.min(1, p.elapsed / duration);
      p.human.updatePose({
        mode: "pick",
        reach: t,
        targetY: stop.slot.y,
        shelfSide: p.shelfSide,
      });

      if (!p.pickedCurrent && t >= 0.28) {
        p.pickedCurrent = true;
        // Resolve the actual live slot on the rack right as the picker grabs it
        const liveSlot = stop.loc.cartons.find((s) => s.cells[0] === stop.cell.index && s.layer === stop.slot.layer && s.column === stop.slot.column)
          || stop.loc.cartons.filter((s) => s.cells[0] === stop.cell.index).sort((a, b) => b.layer - a.layer || b.column - a.column)[0]
          || stop.slot;
        stop.grabSlot = liveSlot;
        const pickOpts = p.getPickOpts ? p.getPickOpts(stop) : {};
        const job = pick(w.inventory, stop.cell, pickOpts);
        p.job = job;
        w.stock.sync(stop.cell.loc, liveSlot);
        if (p.onPick) p.onPick(stop, job);
        p.parcel.material.color.copy(stop.color);
        p.parcel.visible = true;
        p.parcel.position.set(liveSlot.x, liveSlot.y, liveSlot.z);
        w.hoverDirty = true;
      }

      if (p.pickedCurrent) {
        const u = Math.min(1, (t - 0.28) / 0.72);
        const slot = stop.grabSlot || stop.slot;
        const localDest = p.trolley.nextSlotLocal();
        const dest = p.trolley.group.localToWorld(tmpVec.set(localDest.x, localDest.y, localDest.z));
        p.parcel.position.set(slot.x, slot.y, slot.z).lerp(dest, u);
        p.parcel.position.y += Math.sin(Math.PI * u) * 0.30;
        p.parcel.rotation.y = p.rig.rotation.y;
      }

      if (t >= 1) {
        p.parcel.visible = false;
        p.trolley.pushBox(stop.color);
        p.loadedOrderIds.push(stop.orderId || ("W" + (p.waveId || "0")));
        p.stopCursor++;
        p.routeVisual.refreshProgress(p.step, p.stopCursor);
        p.step++;
        if (p.stopCursor >= p.orderedStops.length) {
          p.phase = "return";
          if (p.manual) {
            this.status.textContent = "Returning to CC-08 · simulated";
          } else {
            this.status.textContent = `Wave #${p.waveId} · ${p.stopCursor}/${p.orderedStops.length} picked · returning to packing`;
          }
        } else {
          p.phase = p.manual ? "outbound" : "travel";
          this.status.textContent = `Wave #${p.waveId} · ${p.stopCursor}/${p.orderedStops.length} picks (${p.walkedDistance.toFixed(0)}/${p.plannedDistance.toFixed(0)} m)`;
        }
      }
      return;
    }

    // ---------- 2. Unloading trolley at packing station ----------
    if (p.phase === "unload") {
      const boxTime = 0.24;
      const totalDur = Math.max(1.8, p.unloadTotal * boxTime);
      p.elapsed += dt;
      const t = Math.min(1, p.elapsed / totalDur);
      p.human.updatePose({ mode: "unload", unloadT: p.elapsed * 0.9 });

      const targetLeft = Math.max(0, Math.ceil((1 - t) * p.unloadTotal));
      while (p.trolley.count > targetLeft) {
        const c = p.trolley.popBox();
        const oid = p.loadedOrderIds.pop();
        if (c) {
          p.parcel.material.color.copy(c);
          if (p.onUnloadBox) p.onUnloadBox(c, oid);
        }
      }
      if (p.unloadTotal > 0 && t < 1 && p.unloadTablePos) {
        const frac = (p.elapsed % boxTime) / boxTime;
        const from = p.trolley.group.localToWorld(tmpVec.set(0, 1.05, 0));
        p.parcel.visible = true;
        p.parcel.position.copy(from).lerp(p.unloadTablePos, frac);
        p.parcel.position.y += Math.sin(Math.PI * frac) * 0.28;
      } else {
        p.parcel.visible = false;
      }

      if (t >= 1) {
        p.trolley.clear();
        p.parcel.visible = false;
        p.routeVisual.clear();
        p.active = false;
        p.phase = "idle";
        p.rig.position.set(w.io.x, 0, w.io.z);
        p.rig.rotation.y = 0;
        p.rig.visible = p.index === 0;
        p.human.updatePose({ mode: "idle" });
        this.status.textContent = `Wave #${p.waveId} unloaded · ${w.inventory.kpi.picked} simulated picks`;
        if (p.onComplete) p.onComplete(p);
        w.hoverDirty = true;
      }
      return;
    }

    // ---------- 3. Walking along support-point waypoints ----------
    if (p.step >= p.waypoints.length) {
      if (!p.manual && p.trolley.count > 0) {
        p.phase = "unload";
        p.elapsed = 0;
        p.unloadTotal = p.trolley.count;
        p.rig.rotation.y = -Math.PI / 2; // face the packing tables (+Z)
        this.status.textContent = `Wave #${p.waveId} · unloading ${p.unloadTotal} boxes at packing`;
        return;
      }
      p.routeVisual.clear();
      p.trolley.clear();
      p.parcel.visible = false;
      p.active = false;
      p.phase = "idle";
      p.rig.visible = p.index === 0;
      p.human.updatePose({ mode: "idle" });
      this.status.textContent = "CC-08 · " + w.inventory.kpi.picked + " simulated picks";
      if (p.onComplete) p.onComplete(p);
      w.hoverDirty = true;
      return;
    }

    const wp = p.waypoints[p.step];
    const dx = wp.x - p.rig.position.x;
    const dz = wp.z - p.rig.position.z;
    const distance = Math.hypot(dx, dz);
    const speed = 1.65; // realistic trolley-pushing walking speed (m/s)
    const travel = Math.min(distance, dt * speed);
    if (distance > 1e-4) {
      p.rig.rotation.y = Math.atan2(-dz, dx);
      p.rig.position.x += (dx / distance) * travel;
      p.rig.position.z += (dz / distance) * travel;
    }
    p.stride += travel;
    p.walkedDistance += travel;
    p.human.updatePose({ mode: "walk", stride: p.stride });

    if (travel < distance - 1e-5) return;

    // Reached waypoint p.step
    if (wp.stopIndex >= 0) {
      const stop = p.orderedStops[wp.stopIndex];
      p.currentStop = stop;
      p.last = { loc: stop.loc, slot: stop.slot, k: stop.cell.index };
      p.cell = stop.cell;
      p.shelfSide = this.shelfSideFor(p, stop);
      p.phase = "transfer";
      p.elapsed = 0;
      p.pickedCurrent = false;
      p.routeVisual.refreshProgress(p.step, p.stopCursor);
      return;
    }

    p.step++;
    p.routeVisual.refreshProgress(p.step, p.stopCursor);
  }

  getAgentList() {
    return this.pickers.map((p) => {
      let statusText = "Idle at I/O (CC-08)";
      if (p.active) {
        if (p.manual) {
          statusText = `Manual pick ${p.last?.loc?.id || ""} · ${p.phase}`;
        } else if (p.phase === "unload") {
          statusText = `Wave #${p.waveId} · Unloading at packing (${p.trolley.count} left)`;
        } else if (p.phase === "return") {
          statusText = `Wave #${p.waveId} · Returning to packing · Carrying ${p.trolley.count} boxes`;
        } else {
          statusText = `Wave #${p.waveId} · Stop ${p.stopCursor}/${p.orderedStops.length} · Carrying ${p.trolley.count} boxes`;
        }
      }
      return {
        id: "P" + (p.index + 1),
        label: "Picker P" + (p.index + 1),
        kind: "picker",
        color: PICKER_CSS[p.index % PICKER_CSS.length],
        pos: p.rig.position,
        heading: p.rig.rotation.y,
        active: p.active,
        visible: p.rig.visible,
        statusText,
        object: p.rig,
      };
    });
  }

  update(dt) {
    for (const p of this.pickers) {
      if (p.active) this.updatePicker(p, dt);
    }
  }
}
