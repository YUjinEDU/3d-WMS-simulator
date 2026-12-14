// 3D View/Controller for picking agents driven directly by the unified WarehouseSim core.
// Wave picking, inventory updates, traffic reservations, and timing live strictly in WarehouseSim;
// this module renders picker rigs, trolleys, flying shoe boxes, walked floor trails, and pick numbers,
// plus handles single-box manual click inspection ("Pick box").
import {
  BoxGeometry, BufferGeometry, Color, DoubleSide, Float32BufferAttribute,
  Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Vector3,
} from "three";
import { pick } from "./inventory";
import { createHumanPicker } from "./human";
import { makePickingTrolley } from "./props";
import { planWaveRoute } from "./routing";
import { TrafficGrid } from "./TrafficGrid";
import PickNumbers from "./PickNumbers";
import { cardboardTexture } from "./textures";
import { FIXED_DT, buildDefaultParams } from "../sim";

export const MAX_PICKERS = 8;
export const WALK_SPEED = buildDefaultParams().walkSpeedTrolley;

export const PICKER_COLORS = [
  0x00b4a6, 0xe88c24, 0x4c7cf0, 0xd946ef,
  0x10b981, 0xf43f5e, 0x0ea5e9, 0x84cc16,
];
export const PICKER_CSS = [
  "#00a396", "#e07b18", "#3c6be6", "#c026d3",
  "#059669", "#e11d48", "#0284c7", "#65a30d",
];
export const PICKER_MUTED = [
  0x88b8b4, 0xcab094, 0x98add8, 0xc99bd1,
  0x8ebea9, 0xd598a4, 0x8cb8cc, 0xafc28b,
];

const parcelGeo = new BoxGeometry(0.35, 0.145, 0.27);
const tmpVec = new Vector3();

// Flat floor ribbon showing BOTH planned route (muted guide) and actual walked path (bright trail)
// in 1 single draw call per active picker.
function createRouteVisual(scene, colorHex, mutedHex) {
  const group = new Group();
  group.visible = false;

  const ribbonGeo = new BufferGeometry();
  const ribbonMat = new MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.85,
    side: DoubleSide,
    depthWrite: false,
  });
  const ribbon = new Mesh(ribbonGeo, ribbonMat);
  ribbon.frustumCulled = false;
  ribbon.renderOrder = 2;
  group.add(ribbon);

  scene.add(group);
  const bright = new Color(colorHex);
  const muted = new Color(mutedHex);
  const plannedCol = new Color(colorHex).lerp(new Color(0xffffff), 0.35);
  let cachedPts = [];
  let cachedTrail = [];

  function appendRibbon(pts, halfW, y, colA, colB, splitIdx, positions, colors, indices, vRef) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 1e-4) continue;
      const nx = (-dz / len) * halfW;
      const nz = (dx / len) * halfW;
      const ex = (dx / len) * halfW;
      const ez = (dz / len) * halfW;
      const c = i < splitIdx ? colA : colB;
      const quad = [
        [a.x - ex + nx, y, a.z - ez + nz],
        [a.x - ex - nx, y, a.z - ez - nz],
        [b.x + ex + nx, y, b.z + ez + nz],
        [b.x + ex - nx, y, b.z + ez - nz],
      ];
      for (const p of quad) {
        positions.push(p[0], p[1], p[2]);
        colors.push(c.r, c.g, c.b);
      }
      const v0 = vRef.v;
      indices.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
      vRef.v += 4;
    }
  }

  function rebuild(completedWaypoints = 0) {
    if ((!cachedPts || cachedPts.length < 2) && cachedTrail.length < 2) {
      group.visible = false;
      return;
    }
    group.visible = true;
    const positions = [];
    const colors = [];
    const indices = [];
    const vRef = { v: 0 };

    if (cachedPts && cachedPts.length >= 2) {
      appendRibbon(cachedPts, 0.10, 0.032, muted, plannedCol, completedWaypoints, positions, colors, indices, vRef);
    }
    if (cachedTrail.length >= 2) {
      appendRibbon(cachedTrail, 0.145, 0.040, bright, bright, cachedTrail.length, positions, colors, indices, vRef);
    }

    ribbonGeo.setAttribute("position", new Float32BufferAttribute(positions, 3));
    ribbonGeo.setAttribute("color", new Float32BufferAttribute(colors, 3));
    ribbonGeo.setIndex(indices);
    ribbonGeo.computeBoundingSphere();
  }

  function setRoute(waypoints, completedWaypoints = 0) {
    cachedPts = waypoints || [];
    cachedTrail = [];
    rebuild(completedWaypoints);
  }

  function addTrailPoint(x, z, completedWaypoints = 0) {
    const last = cachedTrail[cachedTrail.length - 1];
    if (last && Math.hypot(x - last.x, z - last.z) < 0.45) return;
    cachedTrail.push({ x, z });
    if (cachedTrail.length > 260) cachedTrail.shift();
    rebuild(completedWaypoints);
  }

  function refreshProgress(completedWaypoints) {
    if (group.visible) rebuild(completedWaypoints);
  }

  function clear() {
    cachedPts = [];
    cachedTrail = [];
    group.visible = false;
  }

  return { group, setRoute, addTrailPoint, refreshProgress, clear };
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

  const colorHex = PICKER_COLORS[index % PICKER_COLORS.length];
  const mutedHex = PICKER_MUTED[index % PICKER_MUTED.length];
  const routeVisual = createRouteVisual(sim.scene, colorHex, mutedHex);
  return {
    index,
    agentId: "P" + (index + 1),
    colorHex,
    mutedHex,
    rig,
    human,
    trolley,
    parcel,
    routeVisual,
    active: false,
    manual: false,
    phase: "idle",
    waypoints: [],
    orderedStops: [],
    step: 0,
    stopCursor: 0,
    stride: 0,
    elapsed: 0,
    pickedCurrent: false,
    grabFrom: null,
    grabColor: null,
    walkedDistance: 0,
    plannedDistance: 0,
    idealDuration: 0,
    actualDuration: 0,
    isBlocked: false,
    blockedReason: "",
    waveId: null,
    waveTotalLines: 0,
    waveShortCount: 0,
    routeVersion: 0,
    last: null,
    cell: null,
    job: null,
    currentStop: null,
    shelfSide: 0,
  };
}

export default class Picking {
  constructor(sim, status) {
    this.sim = sim;
    this.status = status;
    this.simCore = null;
    // Temporary TrafficGrid until Replay attaches the unified WarehouseSim.traffic
    this.traffic = new TrafficGrid({
      supportPoints: sim.meta.supportPoints,
      T: sim.T,
      io: sim.io,
      zone: sim.building.zone,
      bounds: sim.building.bounds,
      doorZs: sim.building.doorZs,
    });
    sim.traffic = this.traffic;
    this.pickNumbers = new PickNumbers(sim.scene);
    // Start with picker 0 allocated so idle overview keeps minimal draw calls; expand lazily up to 8.
    this.pickers = [createPickerUnit(sim, 0)];
    this.reset();
  }

  attachSim(simCore) {
    this.simCore = simCore;
    this.traffic = simCore.traffic;
    this.sim.traffic = simCore.traffic;
  }

  ensurePool(count) {
    const target = Math.max(1, Math.min(MAX_PICKERS, count));
    while (this.pickers.length < target) {
      const unit = createPickerUnit(this.sim, this.pickers.length);
      const spot = this.traffic.stagingSpot(unit.index);
      unit.rig.position.set(spot.x, 0, spot.z);
      unit.rig.rotation.y = spot.heading;
      unit.rig.visible = false;
      this.pickers.push(unit);
    }
  }

  get active() { return this.pickers.some((p) => p.active); }
  get rig() { return this.pickers[0].rig; }
  get phase() { return this.pickers[0].phase; }
  get last() { return this.pickers[0].last; }
  get cell() { return this.pickers[0].cell; }
  get job() { return this.pickers[0].job; }

  activeCount() {
    return this.pickers.filter((p) => p.active).length;
  }

  reset() {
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
      p.grabFrom = null;
      p.grabColor = null;
      p.walkedDistance = 0;
      p.plannedDistance = 0;
      p.idealDuration = 0;
      p.actualDuration = 0;
      p.isBlocked = false;
      p.blockedReason = "";
      p.waveId = null;
      p.waveTotalLines = 0;
      p.waveShortCount = 0;
      p.last = null;
      p.cell = null;
      p.job = null;
      p.currentStop = null;
      p.rig.visible = i === 0;
      const spot = this.traffic.stagingSpot(i);
      p.rig.position.set(spot.x, 0, spot.z);
      p.rig.rotation.y = spot.heading;
      p.routeVersion = 0;
      p.human.group.position.set(0, 0, 0);
      p.trolley.group.position.set(1.02, 0, 0);
      p.human.updatePose({ mode: "idle" });
    });
    this.pickNumbers.update(this.pickers, false, 26);
    this.status.textContent = "Pick a box on level 1 or 2, or press Play / Step wave";
    this.sim.hoverDirty = true;
  }

  // ---------- Unified WarehouseSim observer callbacks (pure view updates) ----------
  handleWaveStart(sp) {
    this.ensurePool(sp.index + 1);
    const u = this.pickers[sp.index];
    u.manual = false;
    u.active = true;
    u.phase = sp.phase;
    u.waveId = sp.waveId;
    u.waveTotalLines = sp.waveTotalLines;
    u.waveShortCount = sp.waveShortCount;
    u.waypoints = sp.waypoints;
    u.orderedStops = sp.orderedStops;
    u.step = sp.step;
    u.stopCursor = 0;
    u.plannedDistance = sp.plannedDistance;
    u.walkedDistance = 0;
    u.trolley.clear();
    u.trolley.assignOrders(sp.orderedStops);
    u.parcel.visible = false;
    u.grabFrom = null;
    u.rig.visible = true;
    u.rig.position.set(sp.x, 0, sp.z);
    u.rig.rotation.y = sp.heading;
    u.routeVersion = sp.routeVersion || 0;
    u.routeVisual.setRoute(sp.waypoints, 0);
    this.status.textContent = `Wave #${sp.waveId} · 0/${sp.orderedStops.length} picks (${sp.plannedDistance.toFixed(0)} m)`;
    this.sim.hoverDirty = true;
  }

  handleGrab(sp, stop) {
    const u = this.pickers[sp.index];
    if (!u || !stop) return;
    const w = this.sim;
    const liveSlot = stop.loc.cartons && stop.loc.cartons
      .filter((s) => s.cells[0] === stop.cell.index)
      .sort((a, b) => b.layer - a.layer || b.column - a.column)[0];
    const col = liveSlot
      ? w.cartonColor(stop.loc, liveSlot, stop.cell.index).clone()
      : new Color(0xb5875a);
    u.grabColor = col;
    u.grabFrom = liveSlot
      ? { x: liveSlot.x, y: liveSlot.y, z: liveSlot.z }
      : { x: stop.loc.sx, y: stop.slot.y, z: stop.loc.sz };
    u.parcel.material.color.copy(col);
    u.parcel.visible = true;
    u.parcel.position.set(u.grabFrom.x, u.grabFrom.y, u.grabFrom.z);
  }

  handlePickComplete(sp, stop, compIdx) {
    const u = this.pickers[sp.index];
    if (!u || !stop) return;
    const col = u.grabColor || new Color(0xb5875a);
    u.parcel.visible = false;
    u.grabFrom = null;
    u.human.group.position.set(0, 0, 0);
    u.trolley.group.position.set(1.02, 0, 0);
    u.trolley.placeOrderBox(stop.orderId || "ORD", col, compIdx);
    u.routeVisual.refreshProgress(sp.step);
    this.status.textContent = `Wave #${sp.waveId} · ${sp.stopCursor + 1}/${sp.orderedStops.length} picks (${sp.walkedDistance.toFixed(0)}/${sp.plannedDistance.toFixed(0)} m)`;
    this.sim.hoverDirty = true;
  }

  handleUnloadBox(sp) {
    const u = this.pickers[sp.index];
    if (!u) return;
    u.trolley.popNextOrderBox();
  }

  handleWaveComplete(sp) {
    const u = this.pickers[sp.index];
    if (!u) return;
    u.trolley.clear();
    u.parcel.visible = false;
    u.grabFrom = null;
    u.routeVisual.clear();
    u.active = sp.active;
    u.phase = sp.phase;
    u.rig.position.set(sp.x, 0, sp.z);
    u.rig.rotation.y = sp.heading;
    u.rig.visible = sp.phase !== "off_shift";
    u.human.group.position.set(0, 0, 0);
    u.trolley.group.position.set(1.02, 0, 0);
    u.human.updatePose({ mode: "idle" });
    this.sim.hoverDirty = true;
  }

  shelfSideFor(rig, stop) {
    const sx = stop.loc.sx;
    const sz = stop.loc.sz;
    const dx = sx - rig.position.x;
    const dz = sz - rig.position.z;
    let delta = Math.atan2(-dz, dx) - rig.rotation.y;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    return delta;
  }

  // Render every wave picker directly from WarehouseSim.pickers (zero duplicate sim logic).
  // Applies render-only interpolation between previous and current fixed tick poses.
  syncFromSim(simCore) {
    if (!simCore) return;
    const activeMax = Math.max(1, simCore.pickerCount);
    const anyVisibleAbove0 = simCore.pickers.some((sp, i) => i > 0 && i < activeMax && (sp.active || sp.phase !== "off_shift"));
    if (anyVisibleAbove0) this.ensurePool(activeMax);
    const alpha = Math.max(0, Math.min(1, (simCore._accum || 0) / FIXED_DT));

    for (let i = 0; i < this.pickers.length; i++) {
      const u = this.pickers[i];
      if (u.manual && u.active) continue;
      const sp = simCore.pickers[i];
      if (!sp) continue;

      u.trolley.group.rotation.y = 0;
      u.active = sp.active;
      u.phase = sp.phase;
      u.step = sp.step;
      u.stopCursor = sp.stopCursor;
      u.waypoints = sp.waypoints;
      u.orderedStops = sp.orderedStops;
      u.walkedDistance = sp.walkedDistance;
      u.plannedDistance = sp.plannedDistance;
      u.idealDuration = sp.idealDuration;
      u.actualDuration = sp.actualDuration;
      u.isBlocked = sp.isBlocked;
      u.blockedReason = sp.blockedReason;
      u.waveId = sp.waveId;
      u.waveTotalLines = sp.waveTotalLines;
      u.waveShortCount = sp.waveShortCount;

      if (sp.active && sp.phase !== "to_staging" && sp.routeVersion && sp.routeVersion !== u.routeVersion) {
        u.routeVersion = sp.routeVersion;
        u.routeVisual.setRoute(sp.waypoints, sp.step);
      }

      if (!sp.active) {
        u.rig.position.set(sp.x, 0, sp.z);
        u.rig.rotation.y = sp.heading;
        u.rig.visible = sp.phase !== "off_shift" && i < activeMax;
        u.parcel.visible = false;
        u.human.group.position.set(0, 0, 0);
        u.trolley.group.position.set(1.02, 0, 0);
        u.human.updatePose({ mode: "idle" });
        continue;
      }

      const moving = !sp.isBlocked &&
        (sp.phase === "travel" || sp.phase === "queue_unload" || sp.phase === "to_staging") &&
        sp.prevX !== undefined;
      const rx = moving ? sp.prevX + (sp.x - sp.prevX) * alpha : sp.x;
      const rz = moving ? sp.prevZ + (sp.z - sp.prevZ) * alpha : sp.z;
      const dh = moving
        ? Math.atan2(Math.sin(sp.heading - sp.prevHeading), Math.cos(sp.heading - sp.prevHeading))
        : 0;
      const rHeading = moving ? sp.prevHeading + dh * alpha : sp.heading;
      const rStride = moving && sp.prevStride !== undefined
        ? sp.prevStride + (sp.stride - sp.prevStride) * alpha
        : sp.stride;

      u.rig.visible = true;
      u.rig.position.set(rx, 0, rz);
      u.rig.rotation.y = rHeading;

      // Render the trolley strictly from the simulation-owned physical pose (interpolated
      // between ticks), falling back to parked pose or nominal push offset before first step.
      const mState = simCore.traffic && simCore.traffic.motion && simCore.traffic.motion.states
        ? simCore.traffic.motion.states.get(sp.id)
        : null;
      const simTrolley = mState && mState.trolley ? mState.trolley : null;
      const prevTrolley = mState && mState.prevTrolley ? mState.prevTrolley : null;
      const park = sp.phase === "to_staging" ? null : sp.park;
      if (simTrolley) {
        const interpTrolley = moving && prevTrolley && prevTrolley.parked === simTrolley.parked;
        const tx = interpTrolley ? prevTrolley.x + (simTrolley.x - prevTrolley.x) * alpha : simTrolley.x;
        const tz = interpTrolley ? prevTrolley.z + (simTrolley.z - prevTrolley.z) * alpha : simTrolley.z;
        const dth = interpTrolley
          ? Math.atan2(Math.sin(simTrolley.heading - prevTrolley.heading), Math.cos(simTrolley.heading - prevTrolley.heading))
          : 0;
        const th = interpTrolley ? prevTrolley.heading + dth * alpha : simTrolley.heading;
        u.rig.updateMatrixWorld(true);
        u.trolley.group.position.copy(u.rig.worldToLocal(tmpVec.set(tx, 0, tz)));
        u.trolley.group.rotation.y = -th - rHeading;
      } else if (park) {
        u.rig.updateMatrixWorld(true);
        u.trolley.group.position.copy(u.rig.worldToLocal(tmpVec.set(park.x, 0, park.z)));
        u.trolley.group.rotation.y = -park.heading - rHeading;
      } else {
        u.trolley.group.position.set(1.02, 0, 0);
        u.trolley.group.rotation.y = 0;
      }

      if (sp.phase === "travel" || sp.phase === "queue_unload" || sp.phase === "to_staging") {
        u.human.group.position.set(0, 0, 0);
        u.parcel.visible = false;
        if (sp.isBlocked) {
          u.human.updatePose({ mode: "idle" });
        } else {
          u.human.updatePose({ mode: "walk", stride: rStride });
          if (sp.phase !== "to_staging") u.routeVisual.addTrailPoint(sp.x, sp.z, sp.step);
        }
      } else if (sp.phase === "transfer") {
        const stop = sp.orderedStops[sp.stopCursor];
        if (stop) {
          // Play each sim component at its own pace instead of stretching one reach over the
          // whole pick: look for the bin (search + interruption), reach and place (touch), scan.
          // elapsed advances at 4 Hz; render it between the last two ticks like positions.
          const c = sp.pickComponents;
          const elapsed = Math.max(0, sp.elapsed - FIXED_DT * (1 - alpha));
          const lookEnd = c.search + (c.interruption || 0);
          const t = Math.min(1, Math.max(0, (elapsed - lookEnd) / Math.max(0.5, c.touch)));
          const side = this.shelfSideFor(u.rig, stop);
          const faceSign = side >= 0 ? -1 : 1;
          const stepCurve = Math.sin(Math.PI * Math.min(1, t / 0.85));
          u.human.group.position.z = faceSign * 0.22 * stepCurve;
          if (elapsed < lookEnd) u.human.updatePose({ mode: "search", reach: elapsed, targetY: stop.slot.y, shelfSide: side });
          else if (t < 1) u.human.updatePose({ mode: "pick", reach: t, targetY: stop.slot.y, shelfSide: side });
          else u.human.updatePose({ mode: "scan" });
          if (sp.pickedCurrent && u.grabFrom) {
            const frac = Math.min(1, Math.max(0, (t - 0.55) / 0.45));
            const localDest = u.trolley.nextSlotForOrder(stop.orderId || "ORD");
            const dest = u.trolley.group.localToWorld(tmpVec.set(localDest.x, localDest.y, localDest.z));
            u.parcel.visible = true;
            u.parcel.position.set(u.grabFrom.x, u.grabFrom.y, u.grabFrom.z).lerp(dest, frac);
            u.parcel.position.y += Math.sin(Math.PI * frac) * 0.28;
            u.parcel.rotation.y = u.rig.rotation.y;
          }
        }
      } else if (sp.phase === "unload") {
        u.human.group.position.set(0, 0, 0);
        if (!simTrolley) u.trolley.group.position.set(1.02, 0, 0);
        u.parcel.visible = false;
        u.human.updatePose({ mode: "unload", unloadT: sp.elapsed * 0.9 });
      } else {
        u.human.group.position.set(0, 0, 0);
        if (!simTrolley) u.trolley.group.position.set(1.02, 0, 0);
        u.parcel.visible = false;
        u.human.updatePose({ mode: "idle" });
      }
    }
  }

  // ---------- Lightweight manual 1-box click inspection ("Pick box") ----------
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
      orderId: "MANUAL",
      aisleZ: w.T.z(loc.aisleY),
    };
    const route = planWaveRoute([stop], w.meta.supportPoints, w.T, w.io, null);

    p.active = true;
    p.manual = true;
    p.phase = "outbound";
    p.rig.visible = true;
    p.rig.position.set(w.io.x, 0, w.io.z);
    p.trolley.clear();
    p.trolley.assignOrders(route.orderedStops);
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
    p.isBlocked = false;
    p.blockedReason = "";
    p.last = { loc, slot: stop.slot, k: cell.index };
    p.cell = cell;
    p.job = null;
    p.currentStop = null;
    p.routeVisual.setRoute(p.waypoints, 0);
    this.status.textContent = "Picking " + loc.id + " · simulated";
    if (manual) w.inspectLocation(loc, true);
    w.hoverDirty = true;
  }

  updateManual(dt) {
    const p = this.pickers[0];
    if (!p.active || !p.manual) return;
    const w = this.sim;

    if (p.phase === "transfer") {
      const stop = p.currentStop;
      p.elapsed += dt;
      const t = Math.min(1, p.elapsed / 2.0);
      const side = this.shelfSideFor(p.rig, stop);
      const faceSign = side >= 0 ? -1 : 1;
      const stepCurve = Math.sin(Math.PI * Math.min(1, t / 0.85));
      p.trolley.group.position.z = -faceSign * 0.24 * Math.min(1, t * 4);
      p.human.group.position.z = faceSign * 0.22 * stepCurve;
      p.human.updatePose({ mode: "pick", reach: t, targetY: stop.slot.y, shelfSide: side });

      if (!p.pickedCurrent && t >= 0.28) {
        p.pickedCurrent = true;
        const job = pick(w.inventory, stop.cell, {});
        p.job = job;
        w.stock.sync(stop.cell.loc, stop.slot);
        p.parcel.material.color.copy(stop.color);
        p.parcel.visible = true;
        p.parcel.position.set(stop.slot.x, stop.slot.y, stop.slot.z);
        w.hoverDirty = true;
      }
      if (p.pickedCurrent) {
        const u = Math.min(1, (t - 0.28) / 0.72);
        const localDest = p.trolley.nextSlotForOrder("MANUAL");
        const dest = p.trolley.group.localToWorld(tmpVec.set(localDest.x, localDest.y, localDest.z));
        p.parcel.position.set(stop.slot.x, stop.slot.y, stop.slot.z).lerp(dest, u);
        p.parcel.position.y += Math.sin(Math.PI * u) * 0.30;
      }
      if (t >= 1) {
        p.human.group.position.set(0, 0, 0);
        p.trolley.group.position.set(1.02, 0, 0);
        p.parcel.visible = false;
        p.trolley.placeOrderBox("MANUAL", stop.color);
        p.stopCursor++;
        p.step++;
        p.phase = "return";
        this.status.textContent = "Returning to CC-08 · simulated";
      }
      return;
    }

    if (p.step >= p.waypoints.length) {
      p.routeVisual.clear();
      p.trolley.clear();
      p.parcel.visible = false;
      p.active = false;
      p.manual = false;
      p.phase = "idle";
      p.human.updatePose({ mode: "idle" });
      this.status.textContent = "CC-08 · " + w.inventory.kpi.picked + " simulated picks";
      w.hoverDirty = true;
      return;
    }

    const wp = p.waypoints[p.step];
    const dx = wp.x - p.rig.position.x;
    const dz = wp.z - p.rig.position.z;
    const dist = Math.hypot(dx, dz);
    const travel = Math.min(dist, 1.8 * dt);
    if (dist > 1e-4) {
      p.rig.rotation.y = Math.atan2(-dz, dx);
      p.rig.position.x += (dx / dist) * travel;
      p.rig.position.z += (dz / dist) * travel;
      p.stride += travel;
      p.walkedDistance += travel;
      p.routeVisual.addTrailPoint(p.rig.position.x, p.rig.position.z, p.step);
      p.human.updatePose({ mode: "walk", stride: p.stride });
    }
    if (Math.hypot(wp.x - p.rig.position.x, wp.z - p.rig.position.z) <= 0.14 || travel >= dist - 1e-5) {
      p.rig.position.set(wp.x, 0, wp.z);
      if (wp.stopIndex >= 0) {
        p.currentStop = p.orderedStops[wp.stopIndex];
        p.phase = "transfer";
        p.elapsed = 0;
        p.pickedCurrent = false;
      } else {
        p.step++;
      }
    }
  }

  getAgentList() {
    return this.pickers.map((p) => {
      let statusText = p.phase === "off_shift" ? "Off shift" : p.phase === "break" ? "On scheduled shift rest break" : "Idle at staging";
      if (p.active) {
        if (p.manual) {
          statusText = `Manual pick ${p.last?.loc?.id || ""} · ${p.phase}`;
        } else if (p.phase === "setup") {
          statusText = `Wave #${p.waveId} · Wave setup at staging (pick list & PDA)`;
        } else if (p.phase === "to_staging") {
          statusText = "Returning to staging";
        } else if (p.phase === "unload") {
          statusText = `Wave #${p.waveId} · Unloading by order (${p.trolley.count} left)`;
        } else if (p.phase === "queue_unload") {
          statusText = `Wave #${p.waveId} · Waiting for packing table · Carrying ${p.trolley.count} boxes`;
        } else if (p.phase === "break") {
          statusText = "On scheduled shift rest break";
        } else {
          const curStop = p.orderedStops[p.stopCursor];
          const meta = curStop ? p.trolley.getOrderMeta(curStop.orderId) : null;
          const orderTag = meta ? ` · Order ${meta.orderOrdinal}/${meta.orderTotal} · tote ${meta.toteLabel}` : "";
          statusText = `Wave #${p.waveId} · Stop ${p.stopCursor}/${p.orderedStops.length}${orderTag} · Carrying ${p.trolley.count} boxes`;
        }
        if (p.isBlocked && p.blockedReason) {
          statusText += ` · WAIT (${p.blockedReason})`;
        }
      }
      const st = this.traffic.agentStats.get(p.agentId);
      return {
        id: p.agentId,
        label: "Picker " + p.agentId,
        kind: "picker",
        color: PICKER_CSS[p.index % PICKER_CSS.length],
        pos: p.rig.position,
        heading: p.rig.rotation.y,
        active: p.active,
        visible: p.rig.visible,
        isBlocked: p.active && p.isBlocked,
        blockedReason: p.blockedReason,
        stats: st || null,
        statusText,
        object: p.rig,
      };
    });
  }
}
