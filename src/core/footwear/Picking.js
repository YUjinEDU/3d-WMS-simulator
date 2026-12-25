// 3D View/Controller for picking agents driven directly by the unified WarehouseSim core.
// Wave picking, inventory updates, traffic reservations, and timing live strictly in WarehouseSim;
// this module renders picker rigs, trolleys, flying shoe boxes, walked floor trails, and pick numbers,
// plus handles single-box manual click inspection ("Pick box").
import { phase, waitLabel } from "../session/labels";
import {
  BoxGeometry, BufferGeometry, Color, DoubleSide, Float32BufferAttribute,
  Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Vector3,
} from "three";
import { renderUnload } from "./unloading";
import { clearHandling, handheld, maskSlot, reachPalm, renderHandling } from "./handling";
import { pick } from "./inventory";
import { createHumanPicker } from "./human";
import { makePickingTrolley } from "./props";
import { planWaveRoute } from "./routing";
import { TrafficGrid } from "./TrafficGrid";
import PickNumbers from "./PickNumbers";
import { cardboardTexture } from "./textures";
import { FIXED_DT, buildDefaultParams } from "../sim";
import { racksForGrid } from "../sim/movement/rackClearance";
import { renderedPose } from "./renderPose";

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
const tmpHandleL = new Vector3();
const tmpHandleR = new Vector3();

function visibleSlot(stop) {
  let top;
  for (const slot of stop.loc.cartons || []) {
    if (slot.cells[0] !== stop.cell.index || stop.loc.heldSlots?.has(slot)) continue;
    if (!top || slot.layer>top.layer || (slot.layer===top.layer && slot.column>top.column)) top=slot;
  }
  return top;
}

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
    device: handheld(rig,parcel),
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
      clearHandling(p);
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
    this.status.textContent = "";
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
    clearHandling(u);
    u.grabFrom = null;
    u.rig.visible = true;
    u.rig.position.set(sp.x, 0, sp.z);
    u.rig.rotation.y = sp.heading;
    u.routeVersion = sp.routeVersion || 0;
    u.routeVisual.setRoute(sp.waypoints, 0);
    this.sim.hoverDirty = true;
  }

  handleGrab(sp, stop) {
    const u = this.pickers[sp.index];
    if (!u || !stop) return;
    const w = this.sim;
    const liveSlot = visibleSlot(stop);
    const col = liveSlot
      ? w.cartonColor(stop.loc, liveSlot, stop.cell.index).clone()
      : new Color(0xb5875a);
    maskSlot(u,w.stock,stop.loc,liveSlot);
    u.grabColor = col;
    u.grabFrom = liveSlot
      ? { x: liveSlot.x, y: liveSlot.y, z: liveSlot.z }
      : { x: stop.slot.x, y: stop.slot.y, z: stop.slot.z ?? stop.loc.sz };
    u.parcel.material.color.copy(col);
    u.parcel.visible = true;
    u.parcel.position.set(u.grabFrom.x, u.grabFrom.y, u.grabFrom.z);
  }

  handleReturn(sp) {
    const u = this.pickers[sp.index];
    if (!u) return;
    clearHandling(u);
    u.grabFrom = u.grabColor = null;
    this.sim.hoverDirty = true;
  }

  handlePickComplete(sp, stop, compIdx) {
    const u = this.pickers[sp.index];
    if (!u || !stop) return;
    const col = u.grabColor || new Color(0xb5875a);
    clearHandling(u);
    u.grabFrom = null;
    u.trolley.placeOrderBox(stop.orderId || "ORD", col, compIdx);
    u.routeVisual.refreshProgress(sp.step);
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
    clearHandling(u);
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
      if (u.phase === "unload") u.human.group.rotation.y = 0;
      u.active = sp.active;
      if (u.phase === "transfer" && (sp.phase !== "transfer" || !sp.active)) this.handleReturn(sp);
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

      // Render-only interpolation between the last two fixed ticks (renderPose.js, shared with the audit).
      // The trolley is drawn strictly from the simulation-owned physical pose; an in-between pose that would
      // cut a rack corner is never drawn (it backs off to the latest clear one), see renderPose.js.
      const mState = simCore.traffic && simCore.traffic.motion && simCore.traffic.motion.states
        ? simCore.traffic.motion.states.get(sp.id)
        : null;
      const pose = renderedPose(sp, mState, alpha, racksForGrid(simCore.traffic));
      const moving = pose.moving;
      const rx = pose.x;
      const rz = pose.z;
      const rHeading = pose.heading;
      const rStride = moving && sp.prevStride !== undefined
        ? sp.prevStride + (sp.stride - sp.prevStride) * alpha
        : sp.stride;

      u.rig.visible = true;
      u.rig.position.set(rx, 0, rz);
      u.rig.rotation.y = rHeading;

      // Falls back to the parked pose or the nominal push offset before the first step.
      const simTrolley = pose.trolley;
      const park = sp.phase === "to_staging" ? null : sp.park;
      if (simTrolley) {
        u.rig.updateMatrixWorld(true);
        u.trolley.group.position.copy(u.rig.worldToLocal(tmpVec.set(simTrolley.x, 0, simTrolley.z)));
        u.trolley.group.rotation.y = -simTrolley.h - rHeading;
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
        const dh = sp.prevHeading !== undefined
          ? Math.atan2(Math.sin(sp.heading - sp.prevHeading), Math.cos(sp.heading - sp.prevHeading))
          : 0;
        const rawTurn = moving ? dh / FIXED_DT : 0;
        u.smoothTurn = (u.smoothTurn || 0) * 0.72 + rawTurn * 0.28;
        if (sp.isBlocked) {
          u.human.updatePose({ mode: "idle", blend: 0.28 });
        } else {
          u.human.updatePose({ mode: "walk", stride: rStride, turnRate: u.smoothTurn, blend: 0.42 });
          if (sp.phase !== "to_staging") u.routeVisual.addTrailPoint(sp.x, sp.z, sp.step);
        }
        // Couple hands onto the trolley push-bar naturally — NEVER bend arms behind the back!
        const holdingCart = !park && !(simTrolley && simTrolley.parked);
        let wantBodyYaw = 0;
        if (holdingCart) {
          const pulling = Boolean(simTrolley && simTrolley.mode === "pull");
          u.rig.updateMatrixWorld(true);
          u.trolley.group.updateMatrixWorld(true);
          if (!pulling) {
            // Pushing: naturally turn the picker's body toward the cart handle during turns/U-turns
            // so the picker steers facing the cart with both hands comfortably in front of the chest.
            tmpVec.set(-0.59, 0, 0).applyMatrix4(u.trolley.group.matrixWorld);
            const dxH = tmpVec.x - rx, dzH = tmpVec.z - rz;
            if (Math.hypot(dxH, dzH) > 0.12) {
              const handleYaw = Math.atan2(-dzH, dxH);
              const rel = Math.atan2(Math.sin(handleYaw - rHeading), Math.cos(handleYaw - rHeading));
              wantBodyYaw = Math.max(-0.85, Math.min(0.85, rel));
            }
            u.smoothBodyYaw = (u.smoothBodyYaw || 0) * 0.65 + wantBodyYaw * 0.35;
            u.human.group.rotation.y = u.smoothBodyYaw;
            u.human.group.updateMatrixWorld(true);

            tmpHandleL.set(-0.59, 1.02, -0.19).applyMatrix4(u.trolley.group.matrixWorld);
            tmpHandleR.set(-0.59, 1.02, 0.19).applyMatrix4(u.trolley.group.matrixWorld);
            const locL = u.human.group.worldToLocal(tmpHandleL.clone());
            const locR = u.human.group.worldToLocal(tmpHandleR.clone());
            const inFront = locL.x > 0.22 && locL.x < 0.70 && locR.x > 0.22 && locR.x < 0.70
              && Math.abs(locL.z) < 0.38 && Math.abs(locR.z) < 0.38 && locL.z < locR.z;
            if (inFront) {
              reachPalm(u.human, "L", tmpHandleL);
              reachPalm(u.human, "R", tmpHandleR);
            }
          } else {
            // Pulling: real warehouse posture — face forward with torso turned slightly (~30 deg)
            // so the trailing right hand pulls from the side (never behind the back) while the left arm swings freely.
            u.smoothBodyYaw = (u.smoothBodyYaw || 0) * 0.7;
            u.human.group.rotation.y = u.smoothBodyYaw;
            const m = u.human.map;
            const swing = Math.sin(rStride * 3.85);
            m.spine.rotation.z = -0.06;
            m.spine.rotation.y = -0.16;
            m.chest.rotation.y = -0.24;
            m.neck.rotation.y = 0.18;
            m.head.rotation.y = 0.22;
            m.shoulderL.rotation.z = -swing * 0.28;
            m.forearmL.rotation.z = 0.22 + Math.max(0, swing) * 0.16;
            m.fingersL.rotation.z = 0.25;
            m.shoulderR.rotation.z = -0.18;
            m.shoulderR.rotation.x = -0.12;
            m.forearmR.rotation.z = 0.20;
            m.fingersR.rotation.z = 0.58;
          }
        } else {
          u.smoothBodyYaw = (u.smoothBodyYaw || 0) * 0.7;
          u.human.group.rotation.y = u.smoothBodyYaw;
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
          if (sp.pda?.stage === "done" || (elapsed < lookEnd && !sp.pickedCurrent)) {
            clearHandling(u);
            u.human.updatePose({mode:"search",reach:elapsed,targetY:stop.slot.y,shelfSide:side});
          } else {
            const {stage,since,span,why} = sp.pda || {};
            if (sp.activeChannel!=="paper_list") u.device.display(simCore,sp);
            const progress = span>0 ? Math.max(0,Math.min(1,(elapsed-since)/span)) : sp.pda?.progress || 0;
            const source = u.grabFrom || visibleSlot(stop) || { ...stop.slot, z: stop.loc.sz };
            const scan = Math.max(0,(elapsed-lookEnd-c.touch)/Math.max(.25,sp.pickDuration-lookEnd-c.touch));
            const reach = sp.pickedCurrent ? 1 : Math.min(.999,stage==="approach" ? progress : 2*t);
            const returning = stage==="retry" && why==="sku";
            const pull = returning ? 1-progress : stage==="held" ? progress : sp.pickedCurrent && stage ? 1 : Math.max(0,2*t-1);
            const place = stage ? (stage==="place" ? progress : 0) : sp.retryPending ? 0 : Math.max(0,(scan-.42)/.58);
            // Reading a shelf tag must never change what is printed on the box.
            renderHandling(u,source,stop.orderId || "ORD",sp.held?.code || stop.cell.key,reach,pull,place,
              stage ? stage==="scan" : scan>0 && !place,stage==="retry" || sp.retryPending,
              sp.activeChannel==="paper_list",stage==="retry" && !returning ? progress : 0,
              stage==="retry" ? why : sp.pda?.fault);
          }
        }
      } else if (sp.phase === "unload") {
        u.human.group.position.set(0, 0, 0);
        if (!simTrolley) u.trolley.group.position.set(1.02, 0, 0);
        u.parcel.visible = false;
        const state = simCore.unloadState?.(sp);
        if (state) {
          const t = Math.min(1,state.t + alpha * FIXED_DT * state.total / sp.unloadDuration);
          renderUnload(u,{...state,t},simCore.packStations[state.table]);
        }
        else u.human.updatePose({mode: simCore.traffic.packLine ? "idle" : "unload", unloadT:sp.elapsed*.9});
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
      renderHandling(p,stop.slot,"MANUAL",stop.cell.key,Math.min(1,t/.28),Math.max(0,(t-.28)/.25),
        Math.max(0,(t-.7)/.3),t>=.53 && t<.7,false);
      if (t >= 1) {
        clearHandling(p);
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
      let statusText = p.phase === "off_shift" ? "근무 종료" : p.phase === "break" ? "휴식" : "대기";
      if (p.active) {
        if (p.manual) {
          statusText = `수동 피킹 ${p.last?.loc?.id || ""} · ${phase[p.phase] || p.phase}`;
        } else if (p.phase === "setup") {
          statusText = `웨이브 #${p.waveId} · 작업 준비`;
        } else if (p.phase === "to_staging") {
          statusText = "대기 장소로 복귀";
        } else if (p.phase === "unload") {
          statusText = `웨이브 #${p.waveId} · 포장대에 내리는 중 · ${p.trolley.count}켤레 남음`;
        } else if (p.phase === "queue_unload") {
          statusText = `웨이브 #${p.waveId} · 포장대 자리 대기 · ${p.trolley.count}켤레`;
        } else if (p.phase === "break") {
          statusText = "휴식";
        } else {
          const curStop = p.orderedStops[p.stopCursor];
          const meta = curStop ? p.trolley.getOrderMeta(curStop.orderId) : null;
          const orderTag = meta ? ` · 주문 ${meta.orderOrdinal}/${meta.orderTotal} · 토트 ${meta.toteLabel}` : "";
          statusText = `웨이브 #${p.waveId} · 피킹 ${p.stopCursor}/${p.orderedStops.length}곳${orderTag} · ${p.trolley.count}켤레`;
        }
        if (p.isBlocked && p.blockedReason) {
          statusText += ` · ${waitLabel(p.blockedReason)}`;
        }
      }
      const st = this.traffic.agentStats.get(p.agentId);
      return {
        id: p.agentId,
        label: "피커 " + p.agentId,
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
