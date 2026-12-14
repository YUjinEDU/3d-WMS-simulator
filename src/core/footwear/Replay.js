import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshLambertMaterial, Vector3 } from "three";
import {
  RECEIPT_BATCH_SIZE,
  createInventory,
  skuDemandAhead,
  planReplenishment,
  isFaceOnly,
  needsReceipt,
  needsUrgentFaceReceipt,
  pick,
  replenish,
  batchReceive,
  batchReplenishTasks,
  totals,
} from "./inventory";
import { CASE_CAPACITY, PICK_CAPACITY } from "./layout";
import { makeForklift, makePallet } from "./props";
import { TROLLEY_CAPACITY, batchStops } from "./routing";
import PackingStation from "./PackingStation";
import { cardboardTexture } from "./textures";

const MAP_COLORS = ["#009e91", "#df7d1a", "#3c6be6"];

function receivingTruck() {
  const group = new Group();
  const box = (x, y, z, w, h, d, color) => {
    const mesh = new Mesh(new BoxGeometry(w, h, d), new MeshLambertMaterial({ color }));
    mesh.position.set(x, y, z);
    group.add(mesh);
  };
  box(0, 1.53, 0, 4.7, 2.1, 2.2, 0xe4edf0);
  box(3.1, 1.23, 0, 1.5, 1.7, 2.18, 0x117473);
  box(3.35, 1.68, 0, 1.04, 0.65, 2.2, 0x294356);
  box(-2.36, 1.53, 0, 0.05, 1.9, 2, 0x36495a);
  for (const x of [-1.6, 2.9]) {
    const axle = new Mesh(new CylinderGeometry(0.34, 0.34, 2.25, 16), new MeshLambertMaterial({ color: 0x212933 }));
    axle.position.set(x, 0.34, 0);
    axle.rotation.x = Math.PI / 2;
    group.add(axle);
  }
  for (const z of [-0.94, 0.94]) box(-2.41, 0.7, z, 0.06, 0.19, 0.16, 0xe44a28);
  box(-2.4, 1.04, 0, 0.06, 0.78, 1.8, 0xbb905f);
  box(-2.4, 0.59, 0, 0.07, 0.12, 1.95, 0x8f693b);
  return group;
}

// Expand compact wave order groups [[orderId, qty], ...] into per-line orderIds.
function expandOrderIds(waveId, lineCount, orderGroups) {
  const ids = [];
  if (Array.isArray(orderGroups) && orderGroups.length) {
    for (const [oid, qty] of orderGroups) {
      for (let i = 0; i < qty && ids.length < lineCount; i++) ids.push(String(oid));
    }
  }
  while (ids.length < lineCount) ids.push("W" + waveId);
  return ids;
}

// Realistic wave-batch picking simulation (up to 27 items per trolley trip along LC/CC/RC graph),
// demand-driven SKU-level aisle-batched forklift replenishment, batched receiving, and illustrative
// packing/consolidation to outbound shipping bays.
export default class Replay {
  constructor(w, panel, status) {
    this.w = w;
    this.data = w.meta.replay;
    this.status = status;
    this.panel = panel;
    this.speed = 1;
    this.mapWrapped = false;
    this.lift = makeForklift();
    this.carriage = this.lift.getObjectByName("carriage");
    this.case = new Mesh(new BoxGeometry(0.787, 0.416, 0.47),
      new MeshLambertMaterial({ color: 0xb88755, map: cardboardTexture() }));
    this.case.position.set(0, 0.3, -1.6);
    this.pallet = makePallet();
    this.pallet.position.set(0, 0.08, -1.6);
    this.carriage.add(this.case, this.pallet);
    this.truck = receivingTruck();
    this.door = w.building.group.getObjectByName("dock-A");
    w.scene.add(this.truck, this.lift);
    this.packing = new PackingStation(w);

    this.play = panel.querySelector("[data-play]");
    this.play.onclick = () => {
      this.stepping = false;
      if (this.busy || this.running) this.paused = !this.paused;
      else { this.running = true; this.paused = false; }
      this.display();
    };
    panel.querySelector("select").onchange = (e) => {
      this.speed = Number(e.target.value);
      this.display();
    };
    panel.querySelector("[data-step]").onclick = () => {
      this.paused = false;
      this.stepping = true;
      this.stepDispatched = false;
      this.running = true;
      this.display();
    };
    panel.querySelector("[data-reset]").onclick = () => this.reset();
    panel.querySelector("[data-replay]").onclick = () => {
      if (!this.manualCell) return;
      const { loc, index } = this.manualCell;
      this.reset();
      const slot = loc.cartons.find((s) => s.cells[0] === index);
      if (slot) this.manual({ loc, slot });
    };
    this.reset(false);
  }

  get busy() {
    return this.w.picking.active || !!this.service || this.replenishQueue.length > 0 || this.pendingBetweenWaveReceipt;
  }

  targetPickers() {
    if (this.stepping || this.speed <= 1) return 1;
    if (this.speed <= 5) return 2;
    return 3;
  }

  pendingReplenishKeys() {
    const keys = new Set();
    for (const t of this.replenishQueue) keys.add(t.key);
    if (this.tripTasks) for (const t of this.tripTasks) keys.add(t.key);
    return keys;
  }

  ensureMapHook() {
    if (this.mapWrapped || typeof this.w.drawMap !== "function") return;
    const baseDraw = this.w.drawMap;
    this.w.drawMap = () => {
      baseDraw();
      this.drawMapOverlay();
    };
    this.mapWrapped = true;
  }

  drawMapOverlay() {
    const canvas = this.panel.querySelector("canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const w = this.w;
    const { west, east, north, south } = w.building.bounds;
    const scale = Math.min(310 / (east - west), 330 / (south - north));
    const mx = (v) => 170 + (v - (east + west) / 2) * scale;
    const mz = (v) => 180 + (v - (north + south) / 2) * scale;

    for (const p of w.picking.pickers) {
      if (!p.active || p.waypoints.length < 2) continue;
      const color = MAP_COLORS[p.index % MAP_COLORS.length];
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.32;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(mx(p.waypoints[0].x), mz(p.waypoints[0].z));
      for (let i = 1; i < p.waypoints.length; i++) {
        ctx.lineTo(mx(p.waypoints[i].x), mz(p.waypoints[i].z));
      }
      ctx.stroke();

      const startIdx = Math.min(p.step, p.waypoints.length - 1);
      ctx.globalAlpha = 0.95;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(mx(p.rig.position.x), mz(p.rig.position.z));
      for (let i = startIdx; i < p.waypoints.length; i++) {
        ctx.lineTo(mx(p.waypoints[i].x), mz(p.waypoints[i].z));
      }
      ctx.stroke();

      ctx.fillStyle = color;
      for (let i = p.stopCursor; i < p.orderedStops.length; i++) {
        const s = p.orderedStops[i];
        ctx.beginPath();
        ctx.arc(mx(s.slot.x), mz(s.aisleZ), 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(mx(p.rig.position.x), mz(p.rig.position.z), 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(mx(p.rig.position.x), mz(p.rig.position.z), 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Active replenishment forklift marker on mini-map
    if (this.service && this.lift.visible) {
      ctx.save();
      ctx.fillStyle = "#f2b400";
      ctx.strokeStyle = "#1c242b";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mx(this.lift.position.x), mz(this.lift.position.z), 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  reset(resetInventory = true) {
    const w = this.w;
    this.running = this.paused = this.stepping = this.stepDispatched = false;
    this.wave = this.line = this.seconds = 0;
    this.steps = [];
    this.replenishQueue = [];
    this.pendingReceiptSkus = new Set();
    this.pendingBetweenWaveReceipt = false;
    this.tripTasks = [];
    this.pendingBatches = [];
    this.activeWaves = new Map();
    this.reserved = new Map();
    this.completedWaves = 0;
    this.totalWaveDistance = 0;
    this.lastWaveDistance = 0;
    this.lastWaveInfo = null;
    this.service = this.manualCell = null;
    this.manualActive = false;
    this.truck.visible = this.lift.visible = false;
    if (this.door) this.door.visible = true;
    if (this.job) this.job.source.loc.inTransit = null;
    this.job = null;
    w.picking.reset();
    if (this.packing) this.packing.reset();
    if (resetInventory) {
      w.inventory = createInventory(w.locs, w.meta.refs, this.data.demand, 9173, {
        pickCapacity: PICK_CAPACITY,
        caseCapacity: CASE_CAPACITY,
      });
      w.stock.reset();
      w.applyStyle();
    }
    this.display();
  }

  manual(hit) {
    if (this.running || this.busy) { this.status.textContent = "Finish or reset the current trip first"; return; }
    this.ensureMapHook();
    this.paused = false;
    this.manualActive = true;
    this.w.picking.start(hit);
    if (this.w.picking.active) this.manualCell = this.w.picking.cell;
    else this.manualActive = false;
    this.display();
  }

  // Choose an available face cell accounting for active reservations (deterministic order).
  reserveFace(key) {
    const group = this.w.inventory.sku.get(key);
    if (!group) return null;
    for (const cell of group.face) {
      const taken = this.reserved.get(cell) || 0;
      if (cell.qty - taken > 0) {
        this.reserved.set(cell, taken + 1);
        return cell;
      }
    }
    return null;
  }

  releaseReservation(cell) {
    const taken = this.reserved.get(cell) || 0;
    if (taken <= 1) this.reserved.delete(cell);
    else this.reserved.set(cell, taken - 1);
  }

  enqueueReplenishment(task) {
    if (!task) return;
    if (this.tripTasks.some((t) => t.key === task.key)) return;
    if (this.replenishQueue.some((t) => t.key === task.key)) return;
    this.replenishQueue.push(task);
  }

  // Demand ahead for a SKU across currently active waves + next unreleased wave.
  knownDemandFor(key) {
    const map = skuDemandAhead(this.data.waves, this.data.skus, this.wave, 1);
    let need = map.get(key) || 0;
    // Also include remaining unpicked stops in currently active pickers
    for (const p of this.w.picking.pickers) {
      if (!p.active || p.manual) continue;
      for (let i = p.stopCursor; i < p.orderedStops.length; i++) {
        if (p.orderedStops[i].cell.key === key) need++;
      }
    }
    return need;
  }

  // Check if an inbound truck is due between waves before releasing the next wave:
  // urgent when the next wave needs a face-only SKU at face 0, or when pendingReceiptSkus hits batch size.
  checkBetweenWaveReceipt() {
    const w = this.w;
    const nextWave = this.data.waves[this.wave];
    let urgentFace = false;
    if (nextWave) {
      const nextNeed = skuDemandAhead(this.data.waves, this.data.skus, this.wave, 1);
      for (const [key, need] of nextNeed) {
        if (!isFaceOnly(w.inventory, key)) continue;
        if (needsUrgentFaceReceipt(w.inventory, key, need)) {
          this.pendingReceiptSkus.add(key);
          urgentFace = true;
        } else if (needsReceipt(w.inventory, key, need)) {
          this.pendingReceiptSkus.add(key);
        }
      }
    }
    return urgentFace || this.pendingReceiptSkus.size >= RECEIPT_BATCH_SIZE;
  }

  // Prepare the next wave into <=27-item trolley batch(es) with real Customer_Order.csv order IDs.
  prepareNextWave() {
    const w = this.w;
    const wave = this.data.waves[this.wave];
    if (!wave) return false;
    const [waveId, date, lineSkuIds, orderGroups] = wave;
    const orderIds = expandOrderIds(waveId, lineSkuIds.length, orderGroups);
    const waveNeed = skuDemandAhead(this.data.waves, this.data.skus, this.wave, 2);
    this.wave++;

    // Demand-driven SKU check before releasing the wave: queue refills for SKUs that cannot cover demand
    for (const [key, need] of waveNeed) {
      const task = planReplenishment(w.inventory, key, need);
      if (task) this.enqueueReplenishment(task);
      if (isFaceOnly(w.inventory, key) && needsReceipt(w.inventory, key, need)) {
        this.pendingReceiptSkus.add(key);
      }
    }

    const pendingKeys = this.pendingReplenishKeys();
    const stops = [];
    let shortCount = 0;
    const slotOffsets = new Map();
    for (let i = 0; i < lineSkuIds.length; i++) {
      const key = this.data.skus[lineSkuIds[i]];
      const orderId = orderIds[i];
      const cell = this.reserveFace(key);
      if (!cell) {
        pick(w.inventory, null, { key, pendingReplenishKeys: pendingKeys });
        const retry = planReplenishment(w.inventory, key, waveNeed.get(key) || 1);
        if (retry) this.enqueueReplenishment(retry);
        if (isFaceOnly(w.inventory, key) && needsReceipt(w.inventory, key, waveNeed.get(key) || 1)) {
          this.pendingReceiptSkus.add(key);
        }
        shortCount++;
        continue;
      }
      const candidates = cell.loc.cartons
        .filter((s) => s.cells[0] === cell.index)
        .sort((a, b) => b.layer - a.layer || b.column - a.column);
      const used = slotOffsets.get(cell) || 0;
      slotOffsets.set(cell, used + 1);
      const slot = candidates[Math.min(used, candidates.length - 1)] || candidates[0];
      if (!slot) {
        this.releaseReservation(cell);
        pick(w.inventory, null, { key, pendingReplenishKeys: pendingKeys });
        shortCount++;
        continue;
      }
      stops.push({
        loc: cell.loc,
        slot: { ...slot, cells: [...slot.cells] },
        cell,
        orderId,
        color: w.cartonColor(cell.loc, slot, cell.index).clone(),
      });
    }

    const totalLines = lineSkuIds.length;
    if (!stops.length) {
      this.completedWaves++;
      this.lastWaveDistance = 0;
      this.lastWaveInfo = { waveId, date, done: totalLines, total: totalLines, short: shortCount, dist: 0 };
      this.display();
      return true;
    }

    const batches = batchStops(stops, TROLLEY_CAPACITY);
    const tracker = {
      waveId,
      date,
      totalLines,
      pickedLines: 0,
      shortLines: shortCount,
      plannedDistance: 0,
      pendingTrips: batches.length,
    };
    this.activeWaves.set(waveId, tracker);
    for (const batch of batches) {
      this.pendingBatches.push({ tracker, stops: batch });
    }
    return true;
  }

  dispatchWaves() {
    const w = this.w;
    if (this.service === "receive" || this.pendingBetweenWaveReceipt) return;
    const limit = this.targetPickers();
    while (this.running && w.picking.activeCount() < limit) {
      if (!this.pendingBatches.length) {
        if (this.stepping && this.stepDispatched) break;
        if (this.checkBetweenWaveReceipt()) {
          this.pendingBetweenWaveReceipt = true;
          break;
        }
        if (!this.prepareNextWave()) {
          if (!this.busy) this.running = false;
          break;
        }
        if (this.stepping) this.stepDispatched = true;
        if (!this.pendingBatches.length) {
          if (this.stepping) break;
          continue;
        }
      }
      const pickerUnit = w.picking.idlePicker();
      if (!pickerUnit) break;
      const { tracker, stops } = this.pendingBatches.shift();
      const dist = w.picking.startWave(pickerUnit, {
        waveId: tracker.waveId,
        totalLines: tracker.totalLines,
        shortCount: tracker.shortLines,
        stops,
        getPickOpts: (stop) => ({
          key: stop.cell.key,
          knownDemand: this.knownDemandFor(stop.cell.key),
          pendingReplenishKeys: this.pendingReplenishKeys(),
        }),
        onPick: (stop, job) => {
          this.releaseReservation(stop.cell);
          tracker.pickedLines++;
          this.enqueueReplenishment(job);
          if (isFaceOnly(w.inventory, stop.cell.key) && needsReceipt(w.inventory, stop.cell.key, this.knownDemandFor(stop.cell.key))) {
            this.pendingReceiptSkus.add(stop.cell.key);
          }
          this.display();
        },
        onUnloadBox: (color, orderId) => {
          this.packing.receiveBox(color, orderId);
          this.display();
        },
        onComplete: () => {
          tracker.pendingTrips--;
          if (tracker.pendingTrips <= 0) {
            this.activeWaves.delete(tracker.waveId);
            this.completedWaves++;
            this.totalWaveDistance += tracker.plannedDistance;
            this.lastWaveDistance = tracker.plannedDistance;
            this.lastWaveInfo = {
              waveId: tracker.waveId,
              date: tracker.date,
              done: tracker.pickedLines + tracker.shortLines,
              total: tracker.totalLines,
              short: tracker.shortLines,
              dist: tracker.plannedDistance,
            };
          }
          this.display();
        },
      });
      tracker.plannedDistance += dist;
      this.display();
    }
  }

  display() {
    const { kpi, levels } = this.w.inventory;
    const activePickers = this.w.picking.pickers.filter((p) => p.active);
    const primary = activePickers[0] || null;
    const nextWave = this.data.waves[this.wave];
    const shownId = primary?.waveId || this.lastWaveInfo?.waveId || (nextWave ? nextWave[0] : "Complete");
    const shownDate = (primary && this.activeWaves.get(primary.waveId)?.date) || this.lastWaveInfo?.date || (nextWave ? nextWave[1] : "");
    const mins = Math.floor(this.seconds / 60);
    this.play.textContent = (this.running || this.busy) && !this.paused ? "Pause" : "Play";
    const pickerTag = activePickers.length > 1 ? ` · ${activePickers.length} pickers` : "";
    this.panel.querySelector(".fw_clock").textContent =
      "#" + shownId + "  " + String(shownDate || "").replace("T", " ") +
      "  +" + mins + ":" + String(Math.floor(this.seconds % 60)).padStart(2, "0") + pickerTag;

    let progHtml = "";
    if (primary && !primary.manual && this.activeWaves.has(primary.waveId)) {
      const tr = this.activeWaves.get(primary.waveId);
      const done = tr.pickedLines + tr.shortLines;
      const pct = tr.totalLines ? Math.round((100 * done) / tr.totalLines) : 100;
      const avg = this.completedWaves ? (this.totalWaveDistance / this.completedWaves).toFixed(0) : tr.plannedDistance.toFixed(0);
      progHtml =
        `Wave #${tr.waveId}: <b>${done} / ${tr.totalLines}</b> lines (${primary.trolley.count} on cart)<br>` +
        `<div style="height:4px;background:#cde0de;border-radius:2px;margin:2px 0 4px;overflow:hidden"><div style="height:100%;width:${pct}%;background:#007d73"></div></div>` +
        `Travel: <b>${primary.walkedDistance.toFixed(0)} / ${primary.plannedDistance.toFixed(0)} m</b> &middot; avg ${avg} m/wave<br>`;
    } else if (this.lastWaveInfo) {
      const avg = this.completedWaves ? (this.totalWaveDistance / this.completedWaves).toFixed(0) : "0";
      progHtml =
        `Wave #${this.lastWaveInfo.waveId}: <b>${this.lastWaveInfo.done} / ${this.lastWaveInfo.total}</b> lines<br>` +
        `Last wave: <b>${this.lastWaveDistance.toFixed(0)} m</b> &middot; avg ${avg} m/wave<br>`;
    } else {
      const firstLen = nextWave ? nextWave[2].length : 0;
      progHtml = `Wave #${shownId}: <b>0 / ${firstLen}</b> lines &middot; max ${TROLLEY_CAPACITY}/cart<br>`;
    }

    const openRefills = this.replenishQueue.length + (this.service === "replenish" ? this.tripTasks.length : 0);
    const shortTip = "no pick face / unslotted come from the dataset's slotting, not from stock";
    const shortDetail = kpi.short
      ? ` <span title="${shortTip}">(${kpi.shortWaitingReplenish} wait &middot; ${kpi.shortStockout} out &middot; ${kpi.shortNoPickFace} no pick face &middot; ${kpi.shortUnslotted} unslotted)</span>`
      : "";
    const pk = this.packing;
    const packLine = pk
      ? `Packing (illus.): <b>${pk.waitingBoxes}</b> wait · ${pk.cartonsPacked} ctns · ${pk.palletsShipped} plts<br>`
      : "";

    const truckTip = `Inbound receipts: ${kpi.received} pairs total (${kpi.receivedToFace} direct to pick face)`;
    this.panel.querySelector(".fw_stats").innerHTML =
      progHtml +
      `<b>${kpi.picked}</b> pairs &middot; ${kpi.filled} filled &middot; <strong title="${shortTip}">${kpi.short} short</strong>${shortDetail}<br>` +
      `Refill: <b>${openRefills}</b> open &middot; ${kpi.forkliftTrips} trips &middot; <span title="${truckTip}">${kpi.receipts} trucks</span><br>` +
      packLine +
      levels.map((l, i) => "L" + (i + 1) + " " + Math.round(100 * l.qty / l.max) + "%").join(" &nbsp;");
  }

  // Start a batched inbound truck delivery (between waves only).
  // For face-only SKUs, targets the pick-face location directly; otherwise targets reserve.
  startPendingReceipt() {
    const inv = this.w.inventory;
    const keys = [...this.pendingReceiptSkus];
    let primaryKey = keys.find((k) => {
      const g = inv.sku.get(k);
      return g && !g.reserve.length && g.face.length && totals(g.face).qty < totals(g.face).max;
    });
    if (!primaryKey) {
      primaryKey = keys.find((k) => {
        const g = inv.sku.get(k);
        return g && (g.reserve.length || g.face.length);
      });
    }
    if (!primaryKey) {
      this.pendingReceiptSkus.clear();
      this.pendingBetweenWaveReceipt = false;
      return false;
    }
    const grp = inv.sku.get(primaryKey);
    const dest = grp.reserve.length
      ? grp.reserve[0]
      : (grp.face.find((c) => c.qty < c.max) || grp.face[0]);
    this.tripTasks = [];
    this.job = { key: primaryKey, source: dest, target: dest, targets: grp.face };
    this.steps = ["receive"];
    this.beginService();
    return true;
  }

  // Dequeue the next aisle-batched forklift replenishment trip (or between-waves receiving truck).
  startNextForkliftTrip() {
    if (this.service) return;
    const pickingNow = this.w.picking.active;

    // Between-waves inbound receipt (urgent face-only or full batch) waits until pickers finish.
    if (this.pendingBetweenWaveReceipt) {
      if (pickingNow) return;
      if (this.startPendingReceipt()) return;
    }

    if (!this.replenishQueue.length) {
      if (!pickingNow && this.pendingReceiptSkus.size >= RECEIPT_BATCH_SIZE) {
        this.startPendingReceipt();
      }
      return;
    }

    // Batch tasks sharing the same reserve aisle into ONE forklift trip
    const batches = batchReplenishTasks(this.replenishQueue);
    // Never start an inbound truck mid-pick: prefer a stocked reserve batch while pickers are active.
    let chosen = pickingNow
      ? batches.find((b) => b.every((t) => t.source.qty > 0))
      : batches[0];
    if (!chosen) {
      if (pickingNow) return;
      chosen = batches[0];
    }
    const chosenSet = new Set(chosen);
    this.replenishQueue = this.replenishQueue.filter((t) => !chosenSet.has(t));
    this.tripTasks = chosen;
    this.job = chosen[0];

    // If any task in this trip has empty reserve, run a batched receiving truck first (guaranteed between waves)
    const urgent = chosen.filter((t) => t.source.qty === 0).map((t) => t.key);
    if (urgent.length) {
      urgent.forEach((k) => this.pendingReceiptSkus.add(k));
      this.steps = ["receive", "replenish"];
    } else {
      this.steps = ["replenish"];
    }
    this.beginService();
  }

  beginService() {
    const { source, target } = this.job;
    const w = this.w;
    this.service = this.steps.shift();
    this.elapsed = 0;
    const inbound = this.service === "receive";
    if (!inbound) {
      source.loc.inTransit = source.loc.cartons.find((s) => s.cells[0] === source.index);
      w.stock.drawRow(source.loc.stockRow);
    }
    this.lift.visible = true;
    this.truck.visible = this.pallet.visible = inbound;
    if (this.door) this.door.visible = !inbound;
    this.case.position.y = inbound ? 0.45 : 0.3;
    const dock = new Vector3(w.building.bounds.east - 6, 0, w.building.doorZs[0]);
    const approach = (l) => new Vector3(l.sx, 0, w.T.z(l.aisleY));
    const start = inbound ? dock : approach(source.loc);
    const end = inbound ? approach(source.loc) : approach(target.loc);
    this.points = [start, new Vector3(w.io.x, 0, start.z), new Vector3(w.io.x, 0, end.z), end];
    if (inbound) this.points.splice(1, 1, new Vector3(dock.x, 0, end.z));
    this.moveLift(0);
    if (!w.picking.active) {
      const batchNote = this.tripTasks.length > 1 ? ` (+${this.tripTasks.length - 1} in aisle)` : "";
      const destLabel = source.loc.level <= 2 ? `face ${source.loc.id}` : source.loc.id;
      this.status.textContent = inbound
        ? `Inbound truck (${Math.max(1, this.pendingReceiptSkus.size)} SKUs) → ${destLabel}`
        : `Refill ${source.loc.id} → ${target.loc.id}${batchNote}`;
    }
  }

  moveLift(dt) {
    const w = this.w, { source, target } = this.job;
    const inbound = this.service === "receive";
    const t = Math.min(1, (this.elapsed += dt) / 8);
    const [dock] = this.points;
    if (inbound) {
      const offset = 4 * Math.max(0, 1 - t * 7, (t - 0.8) * 5);
      this.truck.position.set(dock.x + 4.1 + offset, 0, dock.z);
    }
    const u = Math.max(0, Math.min(3, (t - 0.22) * 5.5));
    const i = Math.min(2, Math.floor(u));
    const a = this.points[i], b = this.points[i + 1];
    this.lift.position.lerpVectors(a, b, u - i);
    this.lift.rotation.y = t < 0.22 ? (inbound ? -Math.PI / 2 : source.loc.facing < 0 ? Math.PI : 0)
      : t > 0.77 ? ((inbound ? source : target).loc.facing < 0 ? Math.PI : 0)
      : Math.atan2(a.x - b.x, a.z - b.z);
    this.carriage.position.y = 0.1 + (inbound ? 0.55 : source.loc.base) * Math.max(0, 1 - t / 0.22) +
      (inbound ? source.loc.base : target.loc.base) * Math.max(0, (t - 0.77) / 0.23);
    if (t < 1) return;

    source.loc.inTransit = null;
    if (inbound) {
      const batchKeys = this.pendingReceiptSkus.size ? [...this.pendingReceiptSkus] : [source.key];
      batchReceive(w.inventory, batchKeys);
      const synced = new Set();
      for (const k of batchKeys) {
        const g = w.inventory.sku.get(k);
        if (!g) continue;
        for (const c of [...g.reserve, ...g.face]) {
          if (!synced.has(c.loc)) { synced.add(c.loc); w.stock.sync(c.loc); }
        }
      }
      this.pendingReceiptSkus.clear();
      this.pendingBetweenWaveReceipt = false;
    } else {
      const tasks = this.tripTasks.length ? this.tripTasks : [this.job];
      const synced = new Set();
      let movedAny = false;
      for (const task of tasks) {
        const moved = replenish(w.inventory, task);
        if (moved > 0) movedAny = true;
        if (!synced.has(task.source.loc)) { synced.add(task.source.loc); w.stock.sync(task.source.loc); }
        for (const tgt of (task.targets || [task.target])) {
          if (!synced.has(tgt.loc)) { synced.add(tgt.loc); w.stock.sync(tgt.loc); }
        }
        if (needsReceipt(w.inventory, task.key)) this.pendingReceiptSkus.add(task.key);
      }
      if (movedAny) w.inventory.kpi.forkliftTrips++;
    }

    this.truck.visible = this.lift.visible = false;
    if (this.door) this.door.visible = true;
    this.service = null;
    if (this.steps.length) {
      this.beginService();
    } else {
      this.job = null;
      this.tripTasks = [];
      if (!w.picking.active) this.status.textContent = "Completed · " + target.loc.id;
    }
    this.display();
  }

  getForkliftAgent() {
    const taskCount = this.tripTasks.length || (this.job ? 1 : 0);
    const recvDest = this.job?.source?.loc
      ? `${this.job.source.loc.level <= 2 ? "face " : ""}${this.job.source.loc.id}`
      : "";
    const statusText = this.service === "receive"
      ? `Receiving inbound truck → ${recvDest} (${Math.max(1, this.pendingReceiptSkus.size)} SKUs)`
      : this.service === "replenish"
        ? `Refill ${this.job?.source?.loc?.id || ""} → ${this.job?.target?.loc?.id || ""}${taskCount > 1 ? ` (${taskCount} tasks in aisle)` : ""}`
        : `Idle (${this.replenishQueue.length} open refill tasks)`;
    return {
      id: "FL",
      label: "Forklift FL",
      kind: "forklift",
      color: "#eab308",
      pos: this.lift.position,
      // Forklift local forward is -Z; convert to +X heading convention for camera/marker
      heading: this.lift.rotation.y + Math.PI / 2,
      active: !!this.service && this.lift.visible,
      visible: this.lift.visible,
      statusText,
      object: this.lift,
    };
  }

  // Unified list of trackable/clickable agents for Top-View markers and Follow Camera.
  getAgents() {
    const list = [...this.w.picking.getAgentList(), this.getForkliftAgent()];
    if (this.packing) {
      list.push(this.packing.getPackerAgent(), this.packing.getDispatchAgent());
    }
    return list;
  }

  update(dt) {
    this.ensureMapHook();
    if (this.paused || (!this.running && !this.busy && (!this.packing || (!this.packing.waitingBoxes && !this.packing.activeJob && !this.packing.dispatch)))) return;
    const w = this.w;
    let remaining = dt * this.speed;
    while (remaining > 0 && (this.running || this.busy || (this.packing && (this.packing.waitingBoxes || this.packing.activeJob || this.packing.dispatch)))) {
      const step = Math.min(0.1, remaining);
      remaining -= step;
      this.seconds += step;

      // 1. Dispatch waves to idle pickers (when running)
      if (this.running && !this.manualActive) {
        this.dispatchWaves();
      }

      // 2. Advance active pickers
      if (w.picking.active) {
        w.picking.update(step);
        if (this.manualActive && !w.picking.active) {
          this.manualActive = false;
          if (w.picking.job) this.enqueueReplenishment(w.picking.job);
          else this.status.textContent = "CC-08 · Face still covers demand (no forklift needed)";
          this.display();
        }
      }

      // 3. Advance concurrent forklift replenishment & receiving
      if (this.service) {
        this.moveLift(step);
      } else {
        this.startNextForkliftTrip();
      }

      // 4. Advance illustrative packing consolidation & outbound pallet dispatch
      if (this.packing) {
        this.packing.update(step);
      }

      // 5. End Step-wave once the single wave & its replenishments are complete
      if (this.stepping && this.stepDispatched && !this.pendingBatches.length && !w.picking.active && !this.service && !this.replenishQueue.length) {
        this.running = false;
        this.stepping = false;
        this.display();
        break;
      }
    }

    if (this.tick !== Math.floor(this.seconds)) {
      this.tick = Math.floor(this.seconds);
      this.display();
    }
    w.hoverDirty = true;
  }
}
