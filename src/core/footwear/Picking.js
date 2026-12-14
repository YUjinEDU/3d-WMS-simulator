import {
  BoxGeometry, BufferGeometry, Color, DoubleSide, Float32BufferAttribute,
  Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Vector3,
} from "three";
import { pick } from "./inventory";
import { createHumanPicker } from "./human";
import { makePickingTrolley } from "./props";
import { planWaveRoute, pickDurationForY } from "./routing";
import { TrafficGrid } from "./TrafficGrid";
import PickNumbers from "./PickNumbers";
import { cardboardTexture } from "./textures";

import { buildDefaultParams } from "../sim/parameters";

export const MAX_PICKERS = 8;
export const WALK_SPEED = buildDefaultParams().walkSpeedTrolley; // 1.15 m/s with trolley (DC research, grade B)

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

    // 1. Planned route guide (remaining ahead in lighter tint, passed planned in muted)
    if (cachedPts && cachedPts.length >= 2) {
      appendRibbon(cachedPts, 0.10, 0.032, muted, plannedCol, completedWaypoints, positions, colors, indices, vRef);
    }
    // 2. Actual walked trail (shows free-movement lane offsets, corner cutting & sidestepping)
    if (cachedTrail.length >= 2) {
      appendRibbon(cachedTrail, 0.145, 0.040, bright, bright, cachedTrail.length, positions, colors, indices, vRef);
    }

    ribbonGeo.setAttribute("position", new Float32BufferAttribute(positions, 3));
    ribbonGeo.setAttribute("color", new Float32BufferAttribute(colors, 3));
    ribbonGeo.setIndex(indices);
    ribbonGeo.computeBoundingSphere();
  }

  function setRoute(waypoints, completedWaypoints = 0) {
    cachedPts = waypoints;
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
    phase: "idle", // "idle" | "outbound" | "travel" | "transfer" | "return" | "queue_unload" | "unload"
    waypoints: [],
    orderedStops: [],
    step: 0,
    stopCursor: 0,
    stride: 0,
    elapsed: 0,
    pickDuration: 1.7,
    pickedCurrent: false,
    targetCompartment: null,
    unloadTablePos: null,
    unloadTotal: 0,
    walkedDistance: 0,
    plannedDistance: 0,
    idealDuration: 0,
    actualDuration: 0,
    waveWaitStart: 0,
    waveBlockedStart: 0,
    isBlocked: false,
    blockedReason: "",
    waveId: null,
    waveTotalLines: 0,
    waveShortCount: 0,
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

// Manages up to 8 concurrent realistic wave-batch pickers with order-segregated totes,
// shared single-draw-call numbered floor stop markers, and deterministic congestion/avoidance.
export default class Picking {
  constructor(sim, status) {
    this.sim = sim;
    this.status = status;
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

  ensurePool(count) {
    const target = Math.max(1, Math.min(MAX_PICKERS, count));
    while (this.pickers.length < target) {
      const unit = createPickerUnit(this.sim, this.pickers.length);
      const spot = this.traffic.ioQueueSpot(unit.index);
      unit.rig.position.set(spot.x, 0, spot.z);
      unit.rig.visible = false;
      this.pickers.push(unit);
    }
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

  idlePicker(limit = MAX_PICKERS) {
    this.ensurePool(limit);
    for (let i = 0; i < Math.min(limit, this.pickers.length); i++) {
      if (!this.pickers[i].active) return this.pickers[i];
    }
    return null;
  }

  reset() {
    this.traffic.reset();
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
      p.targetCompartment = null;
      p.walkedDistance = 0;
      p.plannedDistance = 0;
      p.idealDuration = 0;
      p.actualDuration = 0;
      p.isBlocked = false;
      p.blockedReason = "";
      p.waveId = null;
      p.waveTotalLines = 0;
      p.waveShortCount = 0;
      p.getPickOpts = null;
      p.onPick = null;
      p.onUnloadBox = null;
      p.onComplete = null;
      p.last = null;
      p.cell = null;
      p.job = null;
      p.currentStop = null;
      p.rig.visible = i === 0;
      const spot = i === 0 ? this.sim.io : this.traffic.ioQueueSpot(i);
      p.rig.position.set(spot.x, 0, spot.z);
      p.rig.rotation.y = 0;
      p.human.group.position.set(0, 0, 0);
      p.trolley.group.position.set(1.02, 0, 0);
      p.human.updatePose({ mode: "idle" });
    });
    this.pickNumbers.update(this.pickers, false, 26);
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
    p.targetCompartment = null;
    p.walkedDistance = 0;
    p.plannedDistance = route.totalDistance;
    p.idealDuration = route.totalDistance / WALK_SPEED + 2.0;
    p.actualDuration = 0;
    p.isBlocked = false;
    p.blockedReason = "";
    p.unloadTablePos = null;
    p.waveId = null;
    p.waveTotalLines = 1;
    p.waveShortCount = 0;
    p.last = { loc, slot: stop.slot, k: cell.index };
    p.cell = cell;
    p.job = null;
    p.currentStop = null;
    p.getPickOpts = null;
    p.onPick = null;
    p.onUnloadBox = null;
    p.onComplete = null;
    p.routeVisual.setRoute(p.waypoints, 0);
    this.status.textContent = "Picking " + loc.id + " · simulated";
    if (manual) w.inspectLocation(loc, true);
    w.hoverDirty = true;
  }

  // Start a realistic wave-batch picking tour (<=27 items, <=8 distinct customer orders) on a specific picker unit.
  startWave(pickerUnit, { waveId, totalLines, shortCount, stops, getPickOpts, onPick, onUnloadBox, onComplete }) {
    const p = pickerUnit;
    const w = this.sim;
    const slotIdx = p.index % 3;
    const drop = this.traffic.packingQueueSpot(slotIdx);
    const enriched = stops.map((s) => ({ ...s, aisleZ: w.T.z(s.loc.aisleY) }));
    const route = planWaveRoute(enriched, w.meta.supportPoints, w.T, w.io, { x: drop.x, z: drop.z });

    const startSpot = this.activeCount() === 0 ? w.io : this.traffic.ioQueueSpot(p.index);
    const totalPickTime = route.orderedStops.reduce((sum, s) => sum + pickDurationForY(s.slot.y), 0);
    const unloadTime = Math.max(1.8, route.orderedStops.length * 0.24);
    const st = this.traffic.ensureStats(p.agentId);

    p.active = true;
    p.manual = false;
    p.phase = "travel";
    p.rig.visible = true;
    p.rig.position.set(startSpot.x, 0, startSpot.z);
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
    p.targetCompartment = null;
    p.walkedDistance = 0;
    p.plannedDistance = route.totalDistance;
    p.idealDuration = route.totalDistance / WALK_SPEED + totalPickTime + unloadTime;
    p.actualDuration = 0;
    p.waveWaitStart = st.waitTime;
    p.waveBlockedStart = st.blockedEvents;
    p.isBlocked = false;
    p.blockedReason = "";
    p.unloadTablePos = new Vector3(drop.tableX, 1.04, drop.tableZ);
    p.unloadTotal = 0;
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
    p.routeVisual.setRoute(p.waypoints, 0);
    this.status.textContent = `Wave #${waveId} · 0/${p.orderedStops.length} picks (${route.totalDistance.toFixed(0)} m)`;
    w.hoverDirty = true;
    return route.totalDistance;
  }

  shelfSideFor(p, stop) {
    const dx = stop.slot.x - p.rig.position.x;
    const dz = stop.slot.z - p.rig.position.z;
    let delta = Math.atan2(-dz, dx) - p.rig.rotation.y;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    return delta;
  }

  // Snapshot of active moving obstacles for open-area local avoidance.
  collectAvoidancePeers(extraObstacles = []) {
    const list = [];
    for (const p of this.pickers) {
      if (!p.active) continue;
      list.push({ id: p.agentId, active: true, x: p.rig.position.x, z: p.rig.position.z });
    }
    for (const o of extraObstacles) list.push(o);
    return list;
  }

  updatePicker(p, dt, peers) {
    const w = this.sim;
    p.actualDuration += dt;

    // ---------- 1. Picking / Box Transfer at shelf (blocks cell for height-dependent pick time) ----------
    if (p.phase === "transfer") {
      const stop = p.currentStop;
      const duration = p.manual ? 2.0 : p.pickDuration;
      this.traffic.holdForPick(p.agentId, p.rig.position.x, p.rig.position.z, dt);
      p.isBlocked = false;
      p.blockedReason = "";
      p.elapsed += dt;
      const t = Math.min(1, p.elapsed / duration);
      // Realistic aisle picking posture: park trolley slightly to the far side of the 1.47 m aisle
      // while the picker steps sideways toward the target shelf face and returns to load the tote.
      const faceSign = p.shelfSide >= 0 ? -1 : 1; // local Z direction toward target shelf face
      const stepCurve = Math.sin(Math.PI * Math.min(1, t / 0.85));
      p.trolley.group.position.z = -faceSign * 0.24 * Math.min(1, t * 4);
      p.human.group.position.z = faceSign * 0.22 * stepCurve;
      p.human.updatePose({
        mode: "pick",
        reach: t,
        targetY: stop.slot.y,
        shelfSide: p.shelfSide,
      });

      if (!p.pickedCurrent && t >= 0.28) {
        p.pickedCurrent = true;
        const liveSlot = stop.loc.cartons.find((s) => s.cells[0] === stop.cell.index && s.layer === stop.slot.layer && s.column === stop.slot.column)
          || stop.loc.cartons.filter((s) => s.cells[0] === stop.cell.index).sort((a, b) => b.layer - a.layer || b.column - a.column)[0]
          || stop.slot;
        stop.grabSlot = liveSlot;
        const pickOpts = p.getPickOpts ? p.getPickOpts(stop) : {};
        const job = pick(w.inventory, stop.cell, pickOpts);
        p.job = job;
        w.stock.sync(stop.cell.loc, liveSlot);
        if (p.onPick) p.onPick(stop, job);
        const slotInfo = p.trolley.nextSlotForOrder(stop.orderId || "ORD");
        p.targetCompartment = slotInfo.compartmentIndex ?? null;
        p.parcel.material.color.copy(stop.color);
        p.parcel.visible = true;
        p.parcel.position.set(liveSlot.x, liveSlot.y, liveSlot.z);
        w.hoverDirty = true;
      }

      if (p.pickedCurrent) {
        const u = Math.min(1, (t - 0.28) / 0.72);
        const slot = stop.grabSlot || stop.slot;
        const localDest = p.trolley.nextSlotForOrder(stop.orderId || "ORD");
        const dest = p.trolley.group.localToWorld(tmpVec.set(localDest.x, localDest.y, localDest.z));
        p.parcel.position.set(slot.x, slot.y, slot.z).lerp(dest, u);
        p.parcel.position.y += Math.sin(Math.PI * u) * 0.30;
        p.parcel.rotation.y = p.rig.rotation.y;
      }

      if (t >= 1) {
        p.human.group.position.set(0, 0, 0);
        p.trolley.group.position.set(1.02, 0, 0);
        p.parcel.visible = false;
        p.trolley.placeOrderBox(stop.orderId || "ORD", stop.color, p.targetCompartment);
        p.targetCompartment = null;
        p.stopCursor++;
        p.routeVisual.refreshProgress(p.step);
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

    // ---------- 2. Waiting in packing table queue (when all 3 unload tables are occupied) ----------
    if (p.phase === "queue_unload") {
      const qIdx = this.traffic.queueIndex("packing", p.agentId);
      const drop = this.traffic.packingQueueSpot(Math.max(0, qIdx));
      const dx = drop.x - p.rig.position.x;
      const dz = drop.z - p.rig.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.08) {
        const av = this.traffic.computeOpenAvoidance(
          { id: p.agentId, x: p.rig.position.x, z: p.rig.position.z },
          dx, dz, WALK_SPEED, peers
        );
        const stepDist = Math.min(dist, Math.hypot(av.vx, av.vz) * dt);
        if (stepDist > 1e-5) {
          const vlen = Math.hypot(av.vx, av.vz) || 1;
          p.rig.position.x += (av.vx / vlen) * stepDist;
          p.rig.position.z += (av.vz / vlen) * stepDist;
          p.rig.rotation.y = Math.atan2(-av.vz, av.vx);
          p.stride += stepDist;
          p.walkedDistance += stepDist;
          p.human.updatePose({ mode: "walk", stride: p.stride });
        }
      } else {
        p.rig.rotation.y = -Math.PI / 2;
        p.human.updatePose({ mode: "idle" });
      }
      if (drop.isActiveSlot && dist <= 0.14) {
        this.traffic.clearWait(p.agentId);
        p.isBlocked = false;
        p.blockedReason = "";
        p.unloadTablePos = new Vector3(drop.tableX, 1.04, drop.tableZ);
        p.phase = "unload";
        p.elapsed = 0;
        p.unloadTotal = p.trolley.count;
        p.rig.rotation.y = -Math.PI / 2;
        this.status.textContent = `Wave #${p.waveId} · unloading ${p.unloadTotal} boxes by order`;
      } else {
        const blocker = this.traffic.queues.get("packing")?.[0] || "packing";
        this.traffic.recordWait(p.agentId, p.rig.position.x, p.rig.position.z, dt, blocker, "packing queue");
        p.isBlocked = true;
        p.blockedReason = "packing queue";
      }
      return;
    }

    // ---------- 3. Unloading trolley tote-by-tote (per customer order) at packing station ----------
    if (p.phase === "unload") {
      const boxTime = 0.24;
      const totalDur = Math.max(1.8, p.unloadTotal * boxTime);
      this.traffic.clearWait(p.agentId);
      this.traffic.ensureStats(p.agentId).pickTime += dt;
      p.isBlocked = false;
      p.blockedReason = "";
      p.elapsed += dt;
      const t = Math.min(1, p.elapsed / totalDur);
      p.human.updatePose({ mode: "unload", unloadT: p.elapsed * 0.9 });

      const targetLeft = Math.max(0, Math.ceil((1 - t) * p.unloadTotal));
      while (p.trolley.count > targetLeft) {
        const item = p.trolley.popNextOrderBox();
        if (item && item.color) {
          p.parcel.material.color.copy(item.color);
          if (p.onUnloadBox) p.onUnloadBox(item.color, item.orderId, item.toteLabel);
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
        const st = this.traffic.ensureStats(p.agentId);
        const waveWait = st.waitTime - p.waveWaitStart;
        const waveBlocked = st.blockedEvents - p.waveBlockedStart;
        this.traffic.releaseAgent(p.agentId);
        p.trolley.clear();
        p.parcel.visible = false;
        p.routeVisual.clear();
        p.active = false;
        p.phase = "idle";
        const idleSpot = p.index === 0 ? w.io : this.traffic.ioQueueSpot(p.index);
        p.rig.position.set(idleSpot.x, 0, idleSpot.z);
        p.rig.rotation.y = 0;
        p.rig.visible = p.index === 0;
        p.human.updatePose({ mode: "idle" });
        this.status.textContent = `Wave #${p.waveId} unloaded · ${w.inventory.kpi.picked} simulated picks`;
        if (p.onComplete) p.onComplete(p, { ideal: p.idealDuration, actual: p.actualDuration, wait: waveWait, blocked: waveBlocked });
        w.hoverDirty = true;
      }
      return;
    }

    // ---------- 4. Walking along support-point waypoints with cell reservations & local avoidance ----------
    if (p.step >= p.waypoints.length) {
      if (!p.manual && p.trolley.count > 0) {
        this.traffic.releaseAisleCells(p.agentId);
        const qIdx = this.traffic.enqueueShared("packing", p.agentId);
        const drop = this.traffic.packingQueueSpot(qIdx);
        p.unloadTablePos = new Vector3(drop.tableX, 1.04, drop.tableZ);
        if (drop.isActiveSlot) {
          p.rig.position.set(drop.x, 0, drop.z);
          p.phase = "unload";
          p.elapsed = 0;
          p.unloadTotal = p.trolley.count;
          p.rig.rotation.y = -Math.PI / 2;
          this.status.textContent = `Wave #${p.waveId} · unloading ${p.unloadTotal} boxes by order`;
        } else {
          p.phase = "queue_unload";
        }
        return;
      }
      this.traffic.releaseAgent(p.agentId);
      p.routeVisual.clear();
      p.trolley.clear();
      p.parcel.visible = false;
      p.active = false;
      p.phase = "idle";
      p.rig.visible = p.index === 0;
      p.human.updatePose({ mode: "idle" });
      this.status.textContent = "CC-08 · " + w.inventory.kpi.picked + " simulated picks";
      if (p.onComplete) p.onComplete(p, { ideal: p.idealDuration, actual: p.actualDuration, wait: 0, blocked: 0 });
      w.hoverDirty = true;
      return;
    }

    const wp = p.waypoints[p.step];
    const dx = wp.x - p.rig.position.x;
    const dz = wp.z - p.rig.position.z;
    const distance = Math.hypot(dx, dz);

    // Determine whether we are in an open/corridor area (apply local avoidance) or narrow picking aisle (centerline)
    const curCell = this.traffic.classify(p.rig.position.x, p.rig.position.z);
    const wpCell = this.traffic.classify(wp.x, wp.z);
    let stepVx = distance > 1e-4 ? (dx / distance) * WALK_SPEED : 0;
    let stepVz = distance > 1e-4 ? (dz / distance) * WALK_SPEED : 0;

    if (curCell.kind !== "aisle" && wpCell.kind !== "aisle" && !p.manual && distance > 0.25) {
      const av = this.traffic.computeOpenAvoidance(
        { id: p.agentId, x: p.rig.position.x, z: p.rig.position.z },
        dx, dz, WALK_SPEED, peers
      );
      stepVx = av.vx;
      stepVz = av.vz;
    }

    const vLen = Math.hypot(stepVx, stepVz);
    const travel = Math.min(distance, vLen * dt);
    let nx = p.rig.position.x + (vLen > 1e-5 ? (stepVx / vLen) * travel : 0);
    let nz = p.rig.position.z + (vLen > 1e-5 ? (stepVz / vLen) * travel : 0);

    // Clamp lateral sidestepping inside corridors so pickers never clip into rack bays or brush adjacent aisles
    if (curCell.kind === "corridor" && wpCell.kind === "corridor") {
      const corrX = [this.traffic.lcX, this.traffic.ccX, this.traffic.rcX].reduce(
        (best, cx) => (Math.abs(cx - p.rig.position.x) < Math.abs(best - p.rig.position.x) ? cx : best),
        this.traffic.ccX
      );
      nx = Math.max(corrX - 0.55, Math.min(corrX + 0.55, nx));
    }

    // Check discrete cell reservations, narrow-aisle one-way lock, and forklift safety rule
    const stepRes = p.manual
      ? { allowed: true }
      : this.traffic.tryStepPicker(p.agentId, p.rig.position.x, p.rig.position.z, nx, nz, p.waypoints, p.step, dt);

    if (!stepRes.allowed) {
      p.isBlocked = true;
      p.blockedReason = stepRes.reason || "waiting";
      p.human.updatePose({ mode: "idle" });
      return;
    }

    p.isBlocked = false;
    p.blockedReason = "";
    const moved = Math.hypot(nx - p.rig.position.x, nz - p.rig.position.z);
    if (moved > 1e-5) {
      p.rig.rotation.y = Math.atan2(-(nz - p.rig.position.z), nx - p.rig.position.x);
      p.rig.position.x = nx;
      p.rig.position.z = nz;
      p.stride += moved;
      p.walkedDistance += moved;
      p.routeVisual.addTrailPoint(nx, nz, p.step);
      p.human.updatePose({ mode: "walk", stride: p.stride });
    }

    const remAfter = Math.hypot(wp.x - p.rig.position.x, wp.z - p.rig.position.z);
    // Corridor/open corner waypoints (not entering a narrow aisle) accept a wider pass-through radius
    // so sidestepping pickers turn smoothly without orbiting; aisle entrances & stops snap cleanly.
    const nextWp = p.waypoints[p.step + 1];
    const nextIsAisle = Boolean(nextWp && this.traffic.classify(nextWp.x, nextWp.z).kind === "aisle");
    const isCorner = wp.stopIndex < 0 && p.step < p.waypoints.length - 1 && curCell.kind !== "aisle" && !nextIsAisle;
    const arriveTol = isCorner ? 0.85 : 0.14;
    if (remAfter > arriveTol && travel < distance - 1e-5) return;

    // Snap cleanly onto waypoint on arrival for pick stops & aisle entrances
    if (!isCorner) {
      p.rig.position.x = wp.x;
      p.rig.position.z = wp.z;
    }

    if (wp.stopIndex >= 0) {
      const stop = p.orderedStops[wp.stopIndex];
      p.currentStop = stop;
      p.last = { loc: stop.loc, slot: stop.slot, k: stop.cell.index };
      p.cell = stop.cell;
      p.shelfSide = this.shelfSideFor(p, stop);
      p.pickDuration = pickDurationForY(stop.slot.y);
      p.phase = "transfer";
      p.elapsed = 0;
      p.pickedCurrent = false;
      p.routeVisual.refreshProgress(p.step);
      return;
    }

    p.step++;
    p.routeVisual.refreshProgress(p.step);
  }

  getAgentList() {
    return this.pickers.map((p) => {
      let statusText = "Idle at I/O (CC-08)";
      if (p.active) {
        if (p.manual) {
          statusText = `Manual pick ${p.last?.loc?.id || ""} · ${p.phase}`;
        } else if (p.phase === "unload") {
          statusText = `Wave #${p.waveId} · Unloading by order (${p.trolley.count} left)`;
        } else if (p.phase === "queue_unload") {
          statusText = `Wave #${p.waveId} · Waiting for packing table · Carrying ${p.trolley.count} boxes`;
        } else if (p.phase === "return") {
          statusText = `Wave #${p.waveId} · Returning to packing · Carrying ${p.trolley.count} boxes`;
        } else {
          const curStop = p.currentStop || p.orderedStops[p.stopCursor];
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

  update(dt, extraObstacles = []) {
    const peers = this.collectAvoidancePeers(extraObstacles);
    for (const p of this.pickers) {
      if (p.active) this.updatePicker(p, dt, peers);
    }
    this.traffic.detectAndResolveDeadlocks();
  }
}
