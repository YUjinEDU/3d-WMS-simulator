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
import { TROLLEY_CAPACITY, TROLLEY_TOTES, batchStops } from "./routing";
import { PICKER_CSS } from "./Picking";
import { groupStopsForDisplay } from "./PickNumbers";
import PackingStation from "./PackingStation";
import { cardboardTexture } from "./textures";
import {
  PARAMETER_SPECS,
  buildDefaultParams,
  classifyOrderChannel,
  ROLES,
  DEVICE_TYPES,
  CYCLE_COUNT_STATUS,
  ADJUSTMENT_STATUS,
  MessageBus,
  InformationLayer,
} from "../sim";

function makeReplayPrng(seed = 9173) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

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
    this.pickerCount = 3;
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
    this.realismConfig = buildDefaultParams();
    this.rng = makeReplayPrng(this.realismConfig.seed);
    this.bus = new MessageBus({ maxHistory: 200 });
    this.wms = new InformationLayer(w.inventory, this.bus, this.rng, this.realismConfig);
    w.bus = this.bus;
    w.wms = this.wms;
    // Precompute true total line count per Customer_Order.csv order for inferred omnichannel classification
    this.orderTotalLines = new Map();
    for (const wave of this.data.waves) {
      for (const [oid, qty] of (wave[3] || [])) {
        const k = String(oid);
        this.orderTotalLines.set(k, (this.orderTotalLines.get(k) || 0) + qty);
      }
    }
    this.supervisor = { id: "SUP1", role: ROLES.SUPERVISOR, deviceId: "SUP-PC-1", deviceType: DEVICE_TYPES.SUPERVISOR_DESKTOP };
    this.receiver = { id: "RCV1", role: ROLES.RECEIVER, deviceId: "RF-RCV-1", deviceType: DEVICE_TYPES.RF_HANDHELD };
    this.packerActor = { id: "PK1", role: ROLES.PACKER, deviceId: "PACK-PC-1", deviceType: DEVICE_TYPES.PACK_PC };
    this.shipperActor = { id: "SHP1", role: ROLES.SHIPPER, deviceId: "PACK-PC-2", deviceType: DEVICE_TYPES.PACK_PC };
    this.forkliftActor = { id: "FL", role: ROLES.REPLENISHER, deviceId: "VMT-FL1", deviceType: DEVICE_TYPES.VEHICLE_TERMINAL };
    this.supervisorTimer = 0;
    this.lastBlockedCount = 0;
    this.cachedAcc = this.wms.computeInventoryAccuracy();
    this.accTick = -1;

    this.packing = new PackingStation(w, {
      onPackOrder: (orderId, count) => {
        const so = this.wms.salesOrders.get(String(orderId));
        const misPicked = Boolean(so && so.misPicked);
        if (so) so.misPicked = false;
        this.wms.cmdPackVerify(this.packerActor, this.supervisor, {
          soId: orderId,
          count,
          misPicked,
          simTime: this.seconds,
        });
      },
      onShipPallet: (orderIds) => {
        this.wms.cmdShipFulfill(this.shipperActor, { orderIds, carrier: "CARRIER-B", simTime: this.seconds });
      },
    });

    this.play = panel.querySelector("[data-play]");
    this.play.onclick = () => {
      this.stepping = false;
      if (this.busy || this.running) this.paused = !this.paused;
      else { this.running = true; this.paused = false; }
      this.display();
    };
    panel.querySelector("[data-speed], select").onchange = (e) => {
      this.speed = Number(e.target.value);
      this.display();
    };
    const pickerSelect = panel.querySelector("[data-pickers]");
    if (pickerSelect) {
      this.pickerCount = Number(pickerSelect.value) || 3;
      pickerSelect.onchange = (e) => {
        this.setPickerCount(Number(e.target.value));
      };
    }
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
    const relBtn = panel.querySelector("[data-release]");
    if (relBtn) {
      relBtn.onclick = () => {
        this.paused = false;
        this.running = true;
        this.prepareNextWave(true);
        this.display();
      };
    }
    const autoBox = panel.querySelector("[data-autorelease]");
    if (autoBox) {
      autoBox.onchange = (e) => {
        this.realismConfig.autoRelease = e.target.checked;
        this.display();
      };
    }
    const realBox = panel.querySelector("[data-realism]");
    if (realBox) {
      realBox.onchange = (e) => {
        this.realismConfig.enabled = e.target.checked;
        this.wms.config.enabled = e.target.checked;
        this.display();
      };
    }
    panel.querySelectorAll("[data-param]").forEach((inp) => {
      inp.oninput = (e) => {
        const key = e.target.dataset.param;
        const pct = Number(e.target.value);
        this.realismConfig[key] = pct / 100;
        this.wms.config[key] = pct / 100;
        const label = panel.querySelector(`[data-val="${key}"]`);
        if (label) label.textContent = pct.toFixed(1) + "%";
      };
    });
    const profSel = panel.querySelector("[data-profile]");
    if (profSel) {
      profSel.onchange = (e) => {
        this.realismConfig.orderProfile = e.target.value;
        this.wms.config.orderProfile = e.target.value;
        this.display();
      };
    }
    const ecomSlider = panel.querySelector("[data-param-int='ecomMaxLines']");
    if (ecomSlider) {
      ecomSlider.oninput = (e) => {
        const v = Math.round(Number(e.target.value));
        this.realismConfig.ecomMaxLines = v;
        this.wms.config.ecomMaxLines = v;
        const lbl = panel.querySelector("[data-val='ecomMaxLines']");
        if (lbl) lbl.textContent = v + "L";
      };
    }
    const accSlider = panel.querySelector("[data-param-acc='locationAccuracyTarget']");
    if (accSlider) {
      accSlider.oninput = (e) => {
        const pct = Number(e.target.value);
        this.realismConfig.locationAccuracyTarget = pct / 100;
        this.realismConfig.phantomInitialRate = +(1 - pct / 100).toFixed(4);
        this.wms.config.locationAccuracyTarget = pct / 100;
        this.wms.config.phantomInitialRate = this.realismConfig.phantomInitialRate;
        const lbl = panel.querySelector("[data-val='locationAccuracyTarget']");
        if (lbl) lbl.textContent = pct.toFixed(1) + "%";
      };
    }
    // Render canonical grounded DC parameters table (grade A / B / C + source)
    const paramsEl = panel.querySelector(".fw_params_list");
    if (paramsEl) {
      const badgeColor = { A: "#047857", B: "#b45309", C: "#475569" };
      paramsEl.innerHTML =
        `<div style="color:#475569;margin-bottom:4px">Grades: <b style="color:#047857">A</b> paper · <b style="color:#b45309">B</b> vendor · <b>C</b> rule of thumb (inferred/illustrative)</div>` +
        PARAMETER_SPECS.map((s) =>
          `<div style="border-bottom:1px solid #edf2f5;padding:2px 0" title="${s.source}">` +
          `<span style="display:inline-block;padding:0 4px;border-radius:3px;color:#fff;font-weight:700;background:${badgeColor[s.grade]}">${s.grade}</span> ` +
          `<b>${s.label}</b>: ${s.value} ${s.unit} <span style="color:#64748b">[${s.range[0]}–${s.range[1]}]</span></div>`
        ).join("");
    }
    this.reset(false);
  }

  get busy() {
    return this.w.picking.active || !!this.service || this.replenishQueue.length > 0 || this.pendingBetweenWaveReceipt;
  }

  setPickerCount(n) {
    this.pickerCount = Math.max(1, Math.min(8, Math.round(Number(n) || 1)));
    const sel = this.panel.querySelector("[data-pickers]");
    if (sel && Number(sel.value) !== this.pickerCount) sel.value = String(this.pickerCount);
    this.display();
  }

  targetPickers() {
    if (this.stepping) return 1;
    return this.pickerCount;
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

    const zoomedIn = Boolean(w.camera?.isOrthographicCamera && w.nav && w.nav.topHalfH < 28);
    for (const p of w.picking.pickers) {
      if (!p.active || p.waypoints.length < 2) continue;
      const color = PICKER_CSS[p.index % PICKER_CSS.length];
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.30;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(mx(p.waypoints[0].x), mz(p.waypoints[0].z));
      for (let i = 1; i < p.waypoints.length; i++) {
        ctx.lineTo(mx(p.waypoints[i].x), mz(p.waypoints[i].z));
      }
      ctx.stroke();

      const startIdx = Math.min(p.step, p.waypoints.length - 1);
      ctx.globalAlpha = 0.92;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(mx(p.rig.position.x), mz(p.rig.position.z));
      for (let i = startIdx; i < p.waypoints.length; i++) {
        ctx.lineTo(mx(p.waypoints[i].x), mz(p.waypoints[i].z));
      }
      ctx.stroke();

      const groups = groupStopsForDisplay(p.orderedStops, p.stopCursor);
      for (const g of groups) {
        const sx = mx(g.x), sz = mz(g.z);
        if (zoomedIn) {
          ctx.globalAlpha = g.done ? 0.45 : 0.96;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(sx, sz, g.label.length > 2 ? 7.5 : 6.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.font = "bold 8px Segoe UI, Arial, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(g.label, sx, sz + 0.5);
        } else if (!g.done) {
          ctx.globalAlpha = 0.9;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(sx, sz, 3.0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.globalAlpha = 1;
      ctx.fillStyle = p.isBlocked ? "#dc2626" : "#ffffff";
      ctx.beginPath();
      ctx.arc(mx(p.rig.position.x), mz(p.rig.position.z), 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(mx(p.rig.position.x), mz(p.rig.position.z), 5.2, 0, Math.PI * 2);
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
    this.totalIdealTime = 0;
    this.totalActualTime = 0;
    this.lastWaveIdeal = 0;
    this.lastWaveActual = 0;
    this.lastWaveInfo = null;
    this.service = this.manualCell = null;
    this.liftAisleLocks = new Set();
    this.liftBlocked = false;
    this.liftBlockedReason = "";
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
    this.rng = makeReplayPrng(this.realismConfig.seed);
    this.bus.reset();
    this.wms.rng = this.rng;
    this.wms.config = this.realismConfig;
    this.wms.reset(w.inventory);
    this.supervisorTimer = 0;
    this.lastBlockedCount = 0;
    this.cachedAcc = this.wms.computeInventoryAccuracy();
    this.accTick = -1;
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
        const grp = w.inventory.sku.get(key);
        const faceCell = grp && grp.face.length ? grp.face[0] : null;
        const verbalOnly = this.realismConfig.enabled && Boolean(faceCell) && this.rng() < (this.realismConfig.verbalReportOnlyProb || 0);
        this.wms.recordWaveShortLine({
          waveId,
          soId: orderId,
          skuKey: key,
          cell: faceCell,
          actor: this.supervisor,
          supervisor: this.supervisor,
          simTime: this.seconds,
          verbalOnly,
          channel: classifyOrderChannel(this.orderTotalLines.get(String(orderId)) || 1, this.realismConfig),
        });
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

    const batches = batchStops(stops, TROLLEY_CAPACITY, TROLLEY_TOTES);
    const tracker = {
      waveId,
      date,
      totalLines,
      pickedLines: 0,
      shortLines: shortCount,
      plannedDistance: 0,
      idealTime: 0,
      actualTime: 0,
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
        if (!this.stepping && !this.realismConfig.autoRelease) break;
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
      const pickerUnit = w.picking.idlePicker(limit);
      if (!pickerUnit) break;
      const { tracker, stops } = this.pendingBatches.shift();
      const pickerActor = {
        id: pickerUnit.agentId,
        role: ROLES.PICKER,
        deviceId: `PDA-${pickerUnit.agentId}`,
        deviceType: pickerUnit.index % 2 === 0 ? DEVICE_TYPES.RF_HANDHELD : DEVICE_TYPES.RING_SCANNER,
        activeChannel: pickerUnit.index % 2 === 0 ? DEVICE_TYPES.RF_HANDHELD : DEVICE_TYPES.RING_SCANNER,
      };
      if (this.realismConfig.enabled && this.rng() < (this.realismConfig.paperFallbackProb || 0)) {
        pickerActor.activeChannel = DEVICE_TYPES.PAPER_LIST;
        this.wms.metrics.paperFallbacks++;
        this.bus.sendMessage({
          simTime: this.seconds,
          fromActor: pickerActor.id,
          toActor: this.supervisor.id,
          deviceId: pickerActor.deviceId,
          channel: DEVICE_TYPES.VOICE_RADIO,
          type: "battery_low_paper_fallback",
          subject: `${pickerActor.id} RF drop on Wave #${tracker.waveId} — paper fallback`,
        });
      }
      const { batchId, stopTaskMap } = this.wms.releaseWaveBatch({
        waveId: tracker.waveId,
        orderIds: stops.map((s) => s.orderId),
        stops,
        actor: pickerActor,
        supervisor: this.supervisor,
        simTime: this.seconds,
        channelForOrder: (oid) => classifyOrderChannel(this.orderTotalLines.get(String(oid)) || 1, this.realismConfig),
      });
      let pickIdx = 0;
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
          // Information Layer: device scan + confirm (with realistic seeded friction)
          const taskId = stopTaskMap.get(pickIdx++) || null;
          if (this.realismConfig.enabled && pickerActor.activeChannel !== DEVICE_TYPES.PAPER_LIST && this.rng() < (this.realismConfig.wrongScanProb || 0)) {
            this.wms.cmdScan(pickerActor, { expectedSku: stop.cell.key, forceWrong: true, simTime: this.seconds });
          }
          if (this.realismConfig.enabled && this.rng() < (this.realismConfig.unrecordedMoveProb || 0)) {
            this.wms.noteUnrecordedPhysicalMove(pickerActor, stop.cell, -1, this.seconds, `Picked ${stop.cell.key} without RF scan`);
          } else {
            this.wms.cmdScan(pickerActor, { expectedSku: stop.cell.key, forceWrong: false, simTime: this.seconds });
            const delayed = this.realismConfig.enabled && (pickerActor.activeChannel === DEVICE_TYPES.PAPER_LIST || this.rng() < (this.realismConfig.batchConfirmProb || 0));
            this.wms.cmdConfirmPick(pickerActor, { taskId, qty: 1, cell: stop.cell, simTime: this.seconds, delayed });
          }
          if (this.realismConfig.enabled && this.rng() < (this.realismConfig.damageProb || 0)) {
            this.wms.cmdDamageAdjustment(pickerActor, this.supervisor, stop.cell, this.seconds);
          }
          if (this.realismConfig.enabled && this.rng() < (this.realismConfig.misPickProb || 0)) {
            const so = this.wms.salesOrders.get(String(stop.orderId));
            if (so) so.misPicked = true;
          }
          this.display();
        },
        onUnloadBox: (color, orderId) => {
          this.packing.receiveBox(color, orderId);
          this.display();
        },
        onComplete: (_p, timing) => {
          this.wms.cmdCompleteBatch(pickerActor, batchId, this.seconds);
          tracker.pendingTrips--;
          if (timing) {
            tracker.idealTime += timing.ideal || 0;
            tracker.actualTime += timing.actual || 0;
          }
          if (tracker.pendingTrips <= 0) {
            this.activeWaves.delete(tracker.waveId);
            this.completedWaves++;
            this.totalWaveDistance += tracker.plannedDistance;
            this.lastWaveDistance = tracker.plannedDistance;
            this.totalIdealTime += tracker.idealTime;
            this.totalActualTime += tracker.actualTime;
            this.lastWaveIdeal = tracker.idealTime;
            this.lastWaveActual = tracker.actualTime;
            this.lastWaveInfo = {
              waveId: tracker.waveId,
              date: tracker.date,
              done: tracker.pickedLines + tracker.shortLines,
              total: tracker.totalLines,
              short: tracker.shortLines,
              dist: tracker.plannedDistance,
              ideal: tracker.idealTime,
              actual: tracker.actualTime,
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
      const timeCmp = this.completedWaves
        ? `${this.lastWaveActual.toFixed(0)}s / ${this.lastWaveIdeal.toFixed(0)}s ideal`
        : `${primary.actualDuration.toFixed(0)}s / ${primary.idealDuration.toFixed(0)}s ideal`;
      progHtml =
        `Wave #${tr.waveId}: <b>${done} / ${tr.totalLines}</b> lines (${primary.trolley.count} on cart)<br>` +
        `<div style="height:4px;background:#cde0de;border-radius:2px;margin:2px 0 4px;overflow:hidden"><div style="height:100%;width:${pct}%;background:#007d73"></div></div>` +
        `Travel: <b>${primary.walkedDistance.toFixed(0)} / ${primary.plannedDistance.toFixed(0)} m</b> &middot; avg ${avg} m<br>` +
        `Wave time: <b>${timeCmp}</b><br>`;
    } else if (this.lastWaveInfo) {
      const avg = this.completedWaves ? (this.totalWaveDistance / this.completedWaves).toFixed(0) : "0";
      const overhead = this.lastWaveIdeal > 0 ? Math.max(0, Math.round(100 * (this.lastWaveActual / this.lastWaveIdeal - 1))) : 0;
      progHtml =
        `Wave #${this.lastWaveInfo.waveId}: <b>${this.lastWaveInfo.done} / ${this.lastWaveInfo.total}</b> lines<br>` +
        `Last wave: <b>${this.lastWaveDistance.toFixed(0)} m</b> (avg ${avg} m) &middot; ${this.lastWaveActual.toFixed(0)}s vs ${this.lastWaveIdeal.toFixed(0)}s ideal (+${overhead}%)<br>`;
    } else {
      const firstLen = nextWave ? nextWave[2].length : 0;
      progHtml = `Wave #${shownId}: <b>0 / ${firstLen}</b> lines &middot; max ${TROLLEY_CAPACITY}/cart · ${TROLLEY_TOTES} totes<br>`;
    }

    const fleet = this.w.traffic ? this.w.traffic.getFleetSummary() : null;
    const waitLabel = fleet && fleet.waitTime > 0 && fleet.waitPct < 1 ? "<1%" : (fleet ? `${fleet.waitPct.toFixed(0)}%` : "0%");
    const activeWaitTag = fleet && fleet.activeBlocked > 0 ? ` · <span style="color:#dc2626"><b>${fleet.activeBlocked} WAIT</b></span>` : "";
    const congLine = fleet && (fleet.walkTime + fleet.pickTime + fleet.waitTime) > 0.05
      ? `Traffic: ${fleet.walkPct.toFixed(0)}% walk &middot; ${fleet.pickPct.toFixed(0)}% pick &middot; <b>${waitLabel} wait</b> (${fleet.blockedEvents} blk · ${fleet.waitTime.toFixed(1)}s)${activeWaitTag}<br>`
      : "";

    const openRefills = this.replenishQueue.length + (this.service === "replenish" ? this.tripTasks.length : 0);
    const shortTip = "no pick face / unslotted come from the dataset's slotting, not from stock";
    const shortDetail = kpi.short
      ? ` <span title="${shortTip}">(${kpi.shortWaitingReplenish} wait &middot; ${kpi.shortStockout} out &middot; ${kpi.shortNoPickFace} no pick face &middot; ${kpi.shortUnslotted} unslotted)</span>`
      : "";
    const pk = this.packing;
    const packLine = pk
      ? `Packing (illus.): <b>${pk.waitingBoxes}</b> wait · ${pk.cartonsPacked} ctns · ${pk.palletsShipped} plts<br>`
      : "";

    // Round 6A Information Layer KPIs (recompute inventory accuracy at most once per sim second)
    const secBucket = Math.floor(this.seconds);
    if (secBucket !== this.accTick) {
      this.accTick = secBucket;
      this.cachedAcc = this.wms.computeInventoryAccuracy();
    }
    const acc = this.cachedAcc;
    const wm = this.wms.metrics;
    const cycleAvg = wm.cycleTimeCount ? `${(wm.cycleTimeSum / wm.cycleTimeCount).toFixed(0)}s` : "—";
    const onTime = wm.ordersShipped ? `${Math.round((100 * wm.ordersOnTime) / wm.ordersShipped)}%` : "100%";
    const boOpen = this.wms.openBackordersCount();
    const ch = this.wms.computeChannelKpis(this.seconds);
    const wmsLine =
      `WMS: InvAcc <b>${acc.locationAccuracyPct.toFixed(1)}%</b> (${acc.driftBins} drift) &middot; ${wm.ordersShipped} ship (${cycleAvg}, ${onTime}) &middot; ${boOpen} BO &middot; ${this.bus.counters.supervisorInterventions} sup<br>` +
      `Channels (inf.): E-com ${ch.ecom.orders} SO (${ch.ecom.lines}L) &middot; B2B ${ch.b2b.orders} SO (${ch.b2b.lines}L)<br>`;

    const truckTip = `Inbound receipts: ${kpi.received} pairs total (${kpi.receivedToFace} direct to pick face)`;
    this.panel.querySelector(".fw_stats").innerHTML =
      progHtml +
      congLine +
      `<b>${kpi.picked}</b> pairs &middot; ${kpi.filled} filled &middot; <strong title="${shortTip}">${kpi.short} short</strong>${shortDetail}<br>` +
      `Refill: <b>${openRefills}</b> open &middot; ${kpi.forkliftTrips} trips &middot; <span title="${truckTip}">${kpi.receipts} trucks</span><br>` +
      packLine +
      wmsLine +
      levels.map((l, i) => "L" + (i + 1) + " " + Math.round(100 * l.qty / l.max) + "%").join(" &nbsp;");

    // Update collapsible event/message log in HUD
    const logCountEl = this.panel.querySelector("[data-log-count]");
    if (logCountEl) logCountEl.textContent = `(${this.bus.counters.eventsTotal})`;
    const logListEl = this.panel.querySelector(".fw_log_list");
    if (logListEl) {
      const recent = this.bus.recentEvents(12).reverse();
      logListEl.innerHTML = recent.length
        ? recent.map((e) => `<div><b>+${e.simTime.toFixed(0)}s</b> [${e.type}] ${e.actorId}: ${e.detail}</div>`).join("")
        : "<div style='color:#64748b'>No events yet</div>";
    }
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

  releaseLiftLocks() {
    if (!this.w.traffic) return;
    for (const aisleId of this.liftAisleLocks) {
      this.w.traffic.releaseForkliftAisle("FL", aisleId);
    }
    this.liftAisleLocks.clear();
    this.liftBlocked = false;
    this.liftBlockedReason = "";
  }

  moveLift(dt) {
    const w = this.w, { source, target } = this.job;
    const inbound = this.service === "receive";
    const traffic = w.traffic;

    // Safety rule: before entering a picking aisle (src or tgt), acquire exclusive forklift aisle lock.
    // Forklift waits cleanly at the aisle end if any picker is currently inside that aisle.
    if (traffic && dt > 0) {
      const destLoc = inbound ? source.loc : (this.elapsed < 3.0 ? source.loc : target.loc);
      const cl = traffic.classify(destLoc.sx, w.T.z(destLoc.aisleY));
      if (cl.aisleId) {
        const res = traffic.requestForkliftAisle("FL", cl.aisleId, this.lift.position.x, this.lift.position.z, dt);
        if (!res.allowed) {
          this.liftBlocked = true;
          this.liftBlockedReason = res.reason;
          return;
        }
        this.liftAisleLocks.add(cl.aisleId);
        // Release source aisle lock once we have transitioned onto target aisle
        for (const held of [...this.liftAisleLocks]) {
          if (held !== cl.aisleId) {
            traffic.releaseForkliftAisle("FL", held);
            this.liftAisleLocks.delete(held);
          }
        }
      }
      this.liftBlocked = false;
      this.liftBlockedReason = "";
    }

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

    this.releaseLiftLocks();
    source.loc.inTransit = null;
    if (inbound) {
      const batchKeys = this.pendingReceiptSkus.size ? [...this.pendingReceiptSkus] : [source.key];
      const skuPairs = [];
      const cellsAndAdds = [];
      for (const k of batchKeys) {
        const g = w.inventory.sku.get(k);
        if (!g) continue;
        const targets = g.reserve.length ? g.reserve : g.face;
        let skuAdd = 0;
        for (const c of targets) {
          const add = c.max - c.qty;
          if (add > 0) { skuAdd += add; cellsAndAdds.push({ cell: c, add }); }
        }
        if (skuAdd > 0) skuPairs.push({ skuKey: k, qty: skuAdd });
      }
      if (skuPairs.length) {
        const varianceShort = this.realismConfig.enabled && this.rng() < (this.realismConfig.receivingVarianceProb || 0) ? 1 : 0;
        this.wms.cmdReceivePo(this.receiver, { skuPairs, varianceShort, simTime: this.seconds });
      }
      batchReceive(w.inventory, batchKeys);
      if (cellsAndAdds.length) {
        this.wms.cmdPutaway(this.forkliftActor, { cellsAndAdds, simTime: this.seconds });
      }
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
        const tgts = task.targets && task.targets.length ? task.targets : [task.target];
        const beforeQtys = tgts.map((x) => x.qty);
        const moved = replenish(w.inventory, task);
        if (moved > 0) {
          movedAny = true;
          const targetDeltas = tgts.map((x, idx) => ({ target: x, pairs: x.qty - beforeQtys[idx] }));
          this.wms.cmdReplenishTransfer(this.forkliftActor, { source: task.source, targetDeltas, simTime: this.seconds });
        }
        if (!synced.has(task.source.loc)) { synced.add(task.source.loc); w.stock.sync(task.source.loc); }
        for (const tgt of tgts) {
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
      isBlocked: !!this.service && this.liftBlocked,
      blockedReason: this.liftBlockedReason,
      statusText: this.liftBlocked ? `${statusText} · WAIT (${this.liftBlockedReason})` : statusText,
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

      // 2. Advance active pickers (passing active forklift as obstacle for corridor/open-area avoidance)
      if (w.picking.active) {
        const extraObs = this.service && this.lift.visible
          ? [{ id: "FL", active: true, x: this.lift.position.x, z: this.lift.position.z }]
          : [];
        w.picking.update(step, extraObs);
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

      // 4b. Scripted supervisor loop: ack messages, enter verbal radio reports, cycle count & approve adjustments
      this.supervisorTimer += step;
      if (this.supervisorTimer >= 12.0) {
        this.supervisorTimer = 0;
        for (const msg of [...this.bus.pendingMessages.values()]) {
          if (msg.toActor === this.supervisor.id && this.seconds - msg.simTime >= 5.0) {
            this.bus.ackMessage(msg.id, this.supervisor.id, this.seconds);
          }
        }
        if (this.wms.verbalPending.length) {
          const item = this.wms.verbalPending.shift();
          if (item.cell) this.wms.createCycleCount(item.cell, this.seconds, item.msgId);
          this.bus.recordSupervisorIntervention(this.seconds, this.supervisor.id, "enter_radio_report", `Entered radio short for ${item.skuKey}`);
        }
        let ccDone = 0;
        for (const cc of this.wms.cycleCounts.values()) {
          if (cc.status !== CYCLE_COUNT_STATUS.PENDING) continue;
          this.wms.cmdCycleCount(this.supervisor, cc.id, this.seconds);
          if (++ccDone >= 2) break;
        }
        let appDone = 0;
        for (const adj of this.wms.adjustments.values()) {
          if (adj.status !== ADJUSTMENT_STATUS.PENDING) continue;
          this.wms.cmdApproveAdjustment(this.supervisor, adj.id, this.seconds);
          if (++appDone >= 3) break;
        }
      }

      // 5. End Step-wave once the single wave & its replenishments are complete
      if (this.stepping && this.stepDispatched && !this.pendingBatches.length && !w.picking.active && !this.service && !this.replenishQueue.length) {
        this.running = false;
        this.stepping = false;
        this.display();
        break;
      }
    }

    const curBlocked = w.traffic ? w.traffic.getFleetSummary().activeBlocked : 0;
    if (this.tick !== Math.floor(this.seconds) || curBlocked !== this.lastBlockedCount) {
      this.tick = Math.floor(this.seconds);
      this.lastBlockedCount = curBlocked;
      this.display();
    }
    w.hoverDirty = true;
  }
}
