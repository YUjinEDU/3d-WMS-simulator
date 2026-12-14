// Unified deterministic discrete-event / fixed-step warehouse simulation core.
// Pure JS (zero Three.js dependency): runs identically headless in Node (sim_headless.js,
// test_congestion.js, test_inventory.js) and behind the 3D browser renderer (Replay.js / Picking.js).
//
// Two-layer architecture:
//   1. Physical layer: TRUE stock (inventory.js), physical walking/picking/totes/traffic (TrafficGrid.js),
//      real demand-driven replenishment vehicles, packing/shipping stations.
//   2. Information layer: WMS SYSTEM stock & Sentry-aligned entities/statuses (InformationLayer.js),
//      device-channel commands (RF handheld, ring scanner, VMT, pack PC, supervisor desktop, paper, radio),
//      and typed actor/supervisor messaging + audit log (MessageBus.js).

const {
  RECEIPT_BATCH_SIZE,
  createInventory,
  chooseFace,
  skuDemandAhead,
  planReplenishment,
  isFaceOnly,
  needsReceipt,
  needsUrgentFaceReceipt,
  pick,
  replenish,
  batchReceive,
  batchReplenishTasks,
} = require("../footwear/inventory");
const {
  TROLLEY_CAPACITY,
  TROLLEY_TOTES,
  OrderToteAllocator,
  pickDurationForY,
  planWaveRoute,
  batchStops,
} = require("../footwear/routing");
const { TrafficGrid } = require("../footwear/TrafficGrid");
const {
  ROLES,
  DEVICE_TYPES,
  CYCLE_COUNT_STATUS,
  ADJUSTMENT_STATUS,
} = require("./constants");
const {
  buildDefaultParams,
  classifyOrderChannel,
  sampleTriangular,
  sampleNormalClipped,
  samplePickComponents,
} = require("./parameters");
const { MessageBus } = require("./MessageBus");
const { InformationLayer } = require("./InformationLayer");

const WALK_SPEED = 1.15; // DC research (B): 1.0-1.4 m/s with trolley (replaces old 1.65 m/s)
const CARTONS_PER_PALLET = 8;
const SMALL_PER_LARGE = 6;

function makePrng(seed = 9173) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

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

class WarehouseSim {
  constructor({
    locs,
    refs,
    demand,
    waves,
    skus,
    supportPoints,
    T,
    io,
    zone,
    bounds,
    doorZs,
    pickCapacity = 36,
    caseCapacity = 28,
    pickerCount = 3,
    forkliftCount = 2,
    realism = {},
  }) {
    this.locs = locs;
    this.refs = refs;
    this.demand = demand;
    this.waves = waves;
    this.skus = skus;
    this.supportPoints = supportPoints;
    this.T = T;
    this.io = io;
    this.zone = zone;
    this.bounds = bounds;
    this.doorZs = doorZs || [io.z];
    this.pickCapacity = pickCapacity;
    this.caseCapacity = caseCapacity;
    this.pickerCount = Math.max(1, Math.min(8, pickerCount));
    this.forkliftCount = Math.max(1, Math.min(2, forkliftCount));
    this.config = buildDefaultParams(realism);

    this.traffic = new TrafficGrid({ supportPoints, T, io, zone, bounds, doorZs: this.doorZs });
    this.bus = new MessageBus({ maxHistory: 350 });
    // Precompute true total line count per real Customer_Order.csv order across all waves (for omnichannel classification)
    this.orderTotalLines = new Map();
    for (const w of waves) {
      const og = w[3] || [];
      for (const [oid, qty] of og) {
        const k = String(oid);
        this.orderTotalLines.set(k, (this.orderTotalLines.get(k) || 0) + qty);
      }
    }
    this.reset();
  }

  channelForOrder(orderId) {
    const total = this.orderTotalLines.get(String(orderId)) || 1;
    return classifyOrderChannel(total, this.config);
  }

  setRealismConfig(patch) {
    this.config = { ...this.config, ...patch };
  }

  setPickerCount(n) {
    this.pickerCount = Math.max(1, Math.min(8, Math.round(Number(n) || 1)));
  }

  reset() {
    this.simTime = 0;
    this.tickCount = 0;
    this.rng = makePrng(this.config.seed || 9173);
    this.traffic.reset();
    this.bus.reset();

    // Physical Layer TRUE stock
    this.trueInventory = createInventory(this.locs, this.refs, this.demand, this.config.seed || 9173, {
      pickCapacity: this.pickCapacity,
      caseCapacity: this.caseCapacity,
    });
    // Information Layer WMS SYSTEM stock & Sentry entities
    this.wms = new InformationLayer(this.trueInventory, this.bus, this.rng, this.config);

    // Actors with roles & devices
    this.supervisor = { id: "SUP1", role: ROLES.SUPERVISOR, deviceId: "SUP-PC-1", deviceType: DEVICE_TYPES.SUPERVISOR_DESKTOP };
    this.receiver = { id: "RCV1", role: ROLES.RECEIVER, deviceId: "RF-RCV-1", deviceType: DEVICE_TYPES.RF_HANDHELD };
    this.packer = { id: "PK1", role: ROLES.PACKER, deviceId: "PACK-PC-1", deviceType: DEVICE_TYPES.PACK_PC };
    this.shipper = { id: "SHP1", role: ROLES.SHIPPER, deviceId: "PACK-PC-2", deviceType: DEVICE_TYPES.PACK_PC };

    this.pickers = Array.from({ length: 8 }, (_, i) => {
      // Batt & Gallino 2018 (A): N(1, 0.1) clipped to +-20%; optional new/trainee picker 25-40% slower
      const isNewPicker = this.config.includeNewPicker && (i === 3 || i === 7);
      const speedFactor = this.config.humanVariance
        ? (isNewPicker
          ? this.config.newPickerFactor
          : sampleNormalClipped(this.rng, 1.0, this.config.pickerSpeedSd || 0.10, 0.80, 1.20))
        : 1.0;
      const dev = i % 2 === 0 ? DEVICE_TYPES.RF_HANDHELD : DEVICE_TYPES.RING_SCANNER;
      return {
        id: "P" + (i + 1),
        index: i,
        role: ROLES.PICKER,
        deviceId: `PDA-P${i + 1}`,
        deviceType: dev,
        activeChannel: dev,
        isNewPicker,
        walkFactor: speedFactor,
        pickFactor: speedFactor,
        active: false,
        phase: "idle", // "idle" | "setup" | "travel" | "transfer" | "queue_unload" | "unload" | "break"
        x: this.io.x,
        z: this.io.z,
        waypoints: [],
        orderedStops: [],
        step: 0,
        stopCursor: 0,
        elapsed: 0,
        setupDuration: 0,
        pickDuration: 12.0,
        pickComponents: { search: 6, touch: 3.5, scan: 2.5 },
        retryPending: false,
        // Shift break schedule (Korean Labour Standards Act: 30 min per 4 h -> ~82-85% utilization)
        nextBreakAt: 4200 + i * 260,
        breakCount: 0,
        breakRemaining: 0,
        waveId: null,
        batchId: null,
        stopTaskMap: null,
        pickedCells: [],
        idealDuration: 0,
        actualDuration: 0,
        stalledSeconds: 0,
        allocator: new OrderToteAllocator(),
      };
    });

    // de Koster (2007) time breakdown accumulators across active picker time (excluding shift breaks)
    this.timeSplit = {
      travel: 0,
      search: 0,
      pick: 0,    // touch/reach + scan/confirm
      setup: 0,   // wave start: pick list, trolley, PDA login
      other: 0,   // unload, short re-search, retries
      wait: 0,    // congestion wait
      breakTime: 0,
    };
    this.routeDeviations = 0;

    // Real demand-driven replenishment & receiving forklifts
    this.forklifts = Array.from({ length: this.forkliftCount }, (_, i) => ({
      id: "FL" + (i + 1),
      index: i,
      role: ROLES.REPLENISHER,
      deviceId: `VMT-FL${i + 1}`,
      deviceType: DEVICE_TYPES.VEHICLE_TERMINAL,
      active: false,
      service: null, // null | "replenish" | "receive"
      phase: "idle", // "idle" | "wait_aisle" | "working"
      tasks: [],
      batchKeys: [],
      aisleId: null,
      x: this.bounds ? this.bounds.east - 6 : this.io.x + 15,
      z: this.doorZs[0] || this.io.z,
      elapsed: 0,
      duration: 8.0,
      tripsDone: 0,
    }));

    // Wave & replenishment queues
    this.waveCursor = 0;
    this.releasedWaves = 0;
    this.pendingBatches = [];
    this.reserved = new Map();
    this.replenishQueue = [];
    this.pendingReceiptSkus = new Set();
    this.pendingBetweenWaveReceipt = false;
    this.supervisorTimer = 0;

    // Packing & shipping state
    this.packing = {
      orderQueues: new Map(), // orderId -> { orderId, count }
      orderOrder: [],
      activeJob: null,
      waitingBoxes: 0,
      cartonsPacked: 0,
      cartonsOnPallet: 0,
      palletOrders: new Set(),
      palletsShipped: 0,
      dispatchTimer: 0,
    };

    // Aggregate timing metrics
    this.completedTrips = 0;
    this.completedWaves = 0;
    this.totalIdealTime = 0;
    this.totalActualTime = 0;
    this.totalUnloadedBoxes = 0;
    this.maxStall = 0;
    this.lastProgressTime = 0;
  }

  // Reserve a physical face cell accounting for active multi-picker reservations.
  reserveFace(key) {
    const group = this.trueInventory.sku.get(key);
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

  pendingReplenishKeys() {
    const keys = new Set();
    for (const t of this.replenishQueue) keys.add(t.key);
    for (const fl of this.forklifts) {
      if (fl.service === "replenish") for (const t of fl.tasks) keys.add(t.key);
    }
    return keys;
  }

  enqueueReplenishment(task) {
    if (!task) return;
    if (this.replenishQueue.some((t) => t.key === task.key)) return;
    for (const fl of this.forklifts) {
      if (fl.service === "replenish" && fl.tasks.some((t) => t.key === task.key)) return;
    }
    this.replenishQueue.push(task);
  }

  // Check if an inbound receipt truck is due between waves (never mid-pick).
  checkBetweenWaveReceipt() {
    const nextWave = this.waves[this.waveCursor];
    let urgentFace = false;
    if (nextWave) {
      const nextNeed = skuDemandAhead(this.waves, this.skus, this.waveCursor, 1);
      for (const [key, need] of nextNeed) {
        if (!isFaceOnly(this.trueInventory, key)) continue;
        if (needsUrgentFaceReceipt(this.trueInventory, key, need)) {
          this.pendingReceiptSkus.add(key);
          urgentFace = true;
        } else if (needsReceipt(this.trueInventory, key, need)) {
          this.pendingReceiptSkus.add(key);
        }
      }
    }
    return urgentFace || this.pendingReceiptSkus.size >= RECEIPT_BATCH_SIZE;
  }

  // Explicit Supervisor Order Release hook (called automatically if config.autoRelease, or manually from UI).
  releaseNextWave(supervisorActor = this.supervisor) {
    if (this.waveCursor >= this.waves.length) return false;
    const wave = this.waves[this.waveCursor];
    const [waveId, date, lineSkuIds, orderGroups] = wave;
    const orderIds = expandOrderIds(waveId, lineSkuIds.length, orderGroups);
    const waveNeed = skuDemandAhead(this.waves, this.skus, this.waveCursor, 2);
    this.waveCursor++;
    this.releasedWaves++;

    for (const [key, need] of waveNeed) {
      const task = planReplenishment(this.trueInventory, key, need);
      if (task) this.enqueueReplenishment(task);
      if (isFaceOnly(this.trueInventory, key) && needsReceipt(this.trueInventory, key, need)) {
        this.pendingReceiptSkus.add(key);
      }
    }

    const pendingKeys = this.pendingReplenishKeys();
    const stops = [];
    let shortCount = 0;

    for (let i = 0; i < lineSkuIds.length; i++) {
      const key = this.skus[lineSkuIds[i]];
      const orderId = orderIds[i];
      const cell = this.reserveFace(key);
      if (!cell) {
        pick(this.trueInventory, null, { key, pendingReplenishKeys: pendingKeys });
        const retry = planReplenishment(this.trueInventory, key, waveNeed.get(key) || 1);
        if (retry) this.enqueueReplenishment(retry);
        if (isFaceOnly(this.trueInventory, key) && needsReceipt(this.trueInventory, key, waveNeed.get(key) || 1)) {
          this.pendingReceiptSkus.add(key);
        }
        // Record short on SO, spawn -BO backorder in WAITING_STOCK, send alert & queue cycle count
        const grp = this.trueInventory.sku.get(key);
        const faceCell = grp && grp.face.length ? grp.face[0] : null;
        const verbalOnly = this.config.enabled && Boolean(faceCell) && this.rng() < (this.config.verbalReportOnlyProb || 0);
        this.wms.recordWaveShortLine({
          waveId,
          soId: orderId,
          skuKey: key,
          cell: faceCell,
          actor: supervisorActor,
          supervisor: this.supervisor,
          simTime: this.simTime,
          verbalOnly,
          channel: this.channelForOrder(orderId),
        });
        shortCount++;
        continue;
      }
      stops.push({
        loc: cell.loc,
        slot: { x: cell.loc.sx, y: cell.loc.slotY !== undefined ? cell.loc.slotY : (cell.loc.level === 1 ? 0.65 : 1.75) },
        cell,
        orderId,
        aisleZ: this.T.z(cell.loc.aisleY),
      });
    }

    if (!stops.length) {
      this.completedWaves++;
      return true;
    }

    const batches = batchStops(stops, TROLLEY_CAPACITY, TROLLEY_TOTES);
    for (const batch of batches) {
      this.pendingBatches.push({ waveId, date, totalLines: lineSkuIds.length, shortCount, stops: batch });
    }
    return true;
  }

  activePickerCount() {
    let n = 0;
    for (let i = 0; i < this.pickerCount; i++) {
      if (this.pickers[i].active) n++;
    }
    return n;
  }

  // Advance the entire unified warehouse simulation by `dt` seconds (pure deterministic fixed step).
  step(dt) {
    this.tickCount++;
    this.simTime += dt;

    // 1. Supervisor loop: order release, message acks, verbal radio entry, cycle counts & adjustment approval
    this.stepSupervisor(dt);

    // 2. Dispatch released wave batches to idle pickers (pauses during between-waves inbound receipt)
    this.stepDispatch();

    // 3. Real demand-driven replenishment & inbound receiving forklifts (strict aisle safety lock!)
    this.stepForklifts(dt);

    // 4. Advance physical & information layers for all active pickers
    this.stepPickers(dt);

    // 5. Packing verification, cartonization, and outbound shipping fulfillment
    this.stepPacking(dt);

    // 6. Deterministic deadlock guard
    this.traffic.detectAndResolveDeadlocks();
  }

  stepSupervisor(dt) {
    this.supervisorTimer += dt;
    if (this.supervisorTimer < 12.0) return;
    this.supervisorTimer = 0;

    // Acknowledge pending messages
    for (const msg of [...this.bus.pendingMessages.values()]) {
      if (msg.toActor === this.supervisor.id && this.simTime - msg.simTime >= 5.0) {
        this.bus.ackMessage(msg.id, this.supervisor.id, this.simTime);
      }
    }

    // Enter any off-system verbal/radio short reports into WMS -> create cycle count
    if (this.wms.verbalPending.length) {
      const item = this.wms.verbalPending.shift();
      if (item.cell) this.wms.createCycleCount(item.cell, this.simTime, item.msgId);
      this.bus.recordSupervisorIntervention(
        this.simTime,
        this.supervisor.id,
        "enter_radio_report",
        `Entered radio short at ${item.cell?.loc?.id || item.skuKey} and queued cycle count`
      );
    }

    // Execute up to 2 pending cycle counts per supervisor cycle (reconciling physical vs system drift!)
    let countsDone = 0;
    for (const cc of this.wms.cycleCounts.values()) {
      if (cc.status !== CYCLE_COUNT_STATUS.PENDING) continue;
      this.wms.cmdCycleCount(this.supervisor, cc.id, this.simTime);
      if (++countsDone >= 2) break;
    }

    // Approve pending CYCLE_COUNT / DAMAGE adjustments (brings inventory accuracy back up)
    let approved = 0;
    for (const adj of this.wms.adjustments.values()) {
      if (adj.status !== ADJUSTMENT_STATUS.PENDING) continue;
      this.wms.cmdApproveAdjustment(this.supervisor, adj.id, this.simTime);
      if (++approved >= 3) break;
    }
  }

  stepDispatch() {
    const anyReceiving = this.forklifts.some((fl) => fl.service === "receive");
    if (anyReceiving || this.pendingBetweenWaveReceipt) return;

    while (this.activePickerCount() < this.pickerCount) {
      if (!this.pendingBatches.length) {
        if (!this.config.autoRelease) break;
        if (this.checkBetweenWaveReceipt()) {
          this.pendingBetweenWaveReceipt = true;
          break;
        }
        if (!this.releaseNextWave(this.supervisor)) break;
        if (!this.pendingBatches.length) continue;
      }

      const p = this.pickers.slice(0, this.pickerCount).find((x) => !x.active && x.phase !== "break");
      if (!p) break;

      const { waveId, stops } = this.pendingBatches.shift();
      const drop = this.traffic.packingQueueSpot(p.index % 3);
      const route = planWaveRoute(stops, this.supportPoints, this.T, this.io, { x: drop.x, z: drop.z });
      // ~5% of tours deviate slightly from planned sequence (Leroy et al. 2025, grade B)
      if (this.config.enabled && route.orderedStops.length >= 3 && this.rng() < (this.config.routeDeviationProb || 0)) {
        let swapped = false;
        for (let k = 0; k < route.orderedStops.length - 1; k++) {
          if (route.orderedStops[k].aisleZ === route.orderedStops[k + 1].aisleZ) {
            const tmp = route.orderedStops[k];
            route.orderedStops[k] = route.orderedStops[k + 1];
            route.orderedStops[k + 1] = tmp;
            swapped = true;
            break;
          }
        }
        if (swapped) this.routeDeviations++;
      }
      const start = this.activePickerCount() === 0 ? this.io : this.traffic.ioQueueSpot(p.index);

      // Seeded paper-list fallback when handheld battery/signal drops
      const paperFallback = this.config.enabled && this.rng() < (this.config.paperFallbackProb || 0);
      p.activeChannel = paperFallback ? DEVICE_TYPES.PAPER_LIST : p.deviceType;
      if (paperFallback) {
        this.wms.metrics.paperFallbacks++;
        this.bus.sendMessage({
          simTime: this.simTime,
          fromActor: p.id,
          toActor: this.supervisor.id,
          deviceId: p.deviceId,
          channel: DEVICE_TYPES.VOICE_RADIO,
          type: "battery_low_paper_fallback",
          subject: `${p.id} battery/RF drop on Wave #${waveId} — switching to paper pick list`,
        });
      }

      const { batchId, stopTaskMap } = this.wms.releaseWaveBatch({
        waveId,
        orderIds: route.orderedStops.map((s) => s.orderId),
        stops: route.orderedStops,
        actor: p,
        supervisor: this.supervisor,
        simTime: this.simTime,
        channelForOrder: (oid) => this.channelForOrder(oid),
      });

      // Wave setup time at I/O (pick list, trolley pickup, PDA login: 60-180 s, scaled proportionally for partial split trips)
      const scaleFrac = Math.min(1, Math.max(0.4, route.orderedStops.length / 18));
      const setupSec = sampleTriangular(this.rng, 60, this.config.waveSetupTime || 80, 150) * scaleFrac / p.pickFactor;
      const walkBase = (this.config.walkSpeedTrolley || WALK_SPEED) * p.walkFactor;
      const avgStopSec = ((this.config.searchTime || 7.5) + (this.config.touchTimeMid || 3.5) + (this.config.scanConfirmTime || 2.8)) / p.pickFactor;
      const distinctTotes = new Set(route.orderedStops.map((s) => s.orderId)).size;
      const unloadEst = Math.max(8, distinctTotes * (this.config.unloadPerTote || 6.5));

      p.active = true;
      p.phase = "setup";
      p.setupDuration = setupSec;
      p.x = start.x;
      p.z = start.z;
      p.waypoints = route.waypoints;
      p.orderedStops = route.orderedStops;
      p.step = 1;
      p.stopCursor = 0;
      p.elapsed = 0;
      p.retryPending = false;
      p.stalledSeconds = 0;
      p.waveId = waveId;
      p.batchId = batchId;
      p.stopTaskMap = stopTaskMap;
      p.pickedCells = [];
      p.allocator.assignBatch(route.orderedStops);
      p.idealDuration = setupSec + route.totalDistance / walkBase + route.orderedStops.length * avgStopSec + unloadEst;
      p.actualDuration = 0;
    }
  }

  stepForklifts(dt) {
    const pickingNow = this.activePickerCount() > 0;

    // 1. Advance active forklifts
    for (const fl of this.forklifts) {
      if (!fl.active) continue;
      if (fl.phase === "wait_aisle") {
        const res = this.traffic.requestForkliftAisle(fl.id, fl.aisleId, fl.x, fl.z, dt);
        if (!res.allowed) continue;
        fl.phase = "working";
        fl.elapsed = 0;
        this.traffic.motion.states.delete(fl.id);
        fl.destination = fl.tasks[0]?.target.loc.sx ?? fl.x;
      }
      if (fl.phase === "working" && Math.abs(fl.destination - fl.x) > .08) {
        const motion = this.traffic.motion;
        const nearby = motion.snapshot(this.pickers.filter(p => p.active).map(({id,x,z}) => ({id,x,z})));
        const m = motion.step({ id: fl.id, vehicle: true, junction: Math.abs(fl.x-this.io.x) < 1.5,
          x: fl.x, z: fl.z }, nearby, { x: fl.destination, z: fl.z }, dt, 1.6);
        fl.x = m.nx;
        fl.z = m.nz;
        if (Math.abs(fl.destination-fl.x) <= .08) motion.stop(fl.id);
        continue;
      }
      if (fl.phase === "working") {
        fl.elapsed += dt;
        if (fl.elapsed < fl.duration) continue;

        // Complete service & update BOTH physical trueInventory and InformationLayer WMS
        if (fl.service === "receive") {
          const keys = fl.batchKeys.length ? fl.batchKeys : [...this.pendingReceiptSkus];
          const skuPairs = [];
          const cellsAndAdds = [];
          for (const k of keys) {
            const g = this.trueInventory.sku.get(k);
            if (!g) continue;
            const targets = g.reserve.length ? g.reserve : g.face;
            let addSku = 0;
            for (const c of targets) {
              const add = c.max - c.qty;
              if (add > 0) {
                addSku += add;
                cellsAndAdds.push({ cell: c, add });
              }
            }
            if (addSku > 0) skuPairs.push({ skuKey: k, qty: addSku });
          }
          const varianceShort = this.config.enabled && this.rng() < (this.config.receivingVarianceProb || 0) ? 1 : 0;
          if (skuPairs.length) {
            this.wms.cmdReceivePo(this.receiver, { skuPairs, varianceShort, simTime: this.simTime });
          }
          batchReceive(this.trueInventory, keys);
          if (cellsAndAdds.length) {
            this.wms.cmdPutaway(fl, { cellsAndAdds, simTime: this.simTime });
          }
          this.pendingReceiptSkus.clear();
          this.pendingBetweenWaveReceipt = false;
        } else if (fl.service === "replenish") {
          let movedAny = false;
          for (const task of fl.tasks) {
            const targets = task.targets && task.targets.length ? task.targets : [task.target];
            const beforeQtys = targets.map((t) => t.qty);
            const moved = replenish(this.trueInventory, task);
            if (moved > 0) {
              movedAny = true;
              const targetDeltas = targets.map((t, idx) => ({ target: t, pairs: t.qty - beforeQtys[idx] }));
              this.wms.cmdReplenishTransfer(fl, { source: task.source, targetDeltas, simTime: this.simTime });
            }
            if (needsReceipt(this.trueInventory, task.key)) this.pendingReceiptSkus.add(task.key);
          }
          if (movedAny) this.trueInventory.kpi.forkliftTrips++;
        }

        this.traffic.releaseForkliftAisle(fl.id, fl.aisleId);
        fl.active = false;
        fl.service = null;
        fl.phase = "idle";
        fl.aisleId = null;
        fl.tasks = [];
        fl.batchKeys = [];
        fl.tripsDone++;
      }
    }

    // 2. Assign real demand-driven work to idle forklifts
    for (const fl of this.forklifts) {
      if (fl.active) continue;

      // Priority A: Between-waves inbound receiving truck (never mid-pick)
      if (!pickingNow && (this.pendingBetweenWaveReceipt || (!this.replenishQueue.length && this.pendingReceiptSkus.size >= RECEIPT_BATCH_SIZE))) {
        const anotherReceiving = this.forklifts.some((x) => x.service === "receive");
        if (!anotherReceiving && this.pendingReceiptSkus.size > 0) {
          const keys = [...this.pendingReceiptSkus];
          const primaryKey = keys.find((k) => {
            const g = this.trueInventory.sku.get(k);
            return g && (g.reserve.length || g.face.length);
          });
          if (primaryKey) {
            const g = this.trueInventory.sku.get(primaryKey);
            const dest = g.reserve.length ? g.reserve[0] : g.face[0];
            const cl = this.traffic.classify(dest.loc.sx, this.T.z(dest.loc.aisleY));
            const late = this.config.enabled && this.rng() < (this.config.lateTruckProb || 0);
            if (late) this.wms.metrics.lateTrucks++;
            fl.active = true;
            fl.service = "receive";
            fl.phase = "wait_aisle";
            fl.aisleId = cl.aisleId;
            fl.x = this.io.x;
            fl.z = this.T.z(dest.loc.aisleY);
            fl.batchKeys = keys;
            fl.tasks = [];
            fl.elapsed = 0;
            fl.duration = late ? 33.0 : 8.0;
            continue;
          } else {
            this.pendingReceiptSkus.clear();
            this.pendingBetweenWaveReceipt = false;
          }
        }
      }

      // Priority B: Real demand-driven aisle-batched replenishment trips from inventory.js
      if (!this.replenishQueue.length) continue;
      const batches = batchReplenishTasks(this.replenishQueue);
      let chosen = pickingNow ? batches.find((b) => b.every((t) => t.source.qty > 0)) : batches[0];
      if (!chosen) continue;

      const chosenSet = new Set(chosen);
      this.replenishQueue = this.replenishQueue.filter((t) => !chosenSet.has(t));
      const urgentEmpty = chosen.filter((t) => t.source.qty === 0).map((t) => t.key);
      if (urgentEmpty.length && !pickingNow) {
        // Urgent empty reserve: receive between waves first, re-queue replenish tasks right behind it
        urgentEmpty.forEach((k) => this.pendingReceiptSkus.add(k));
        this.replenishQueue.unshift(...chosen);
        this.pendingBetweenWaveReceipt = true;
        continue;
      }

      const primary = chosen[0];
      const cl = this.traffic.classify(primary.target.loc.sx, this.T.z(primary.target.loc.aisleY));
      fl.active = true;
      fl.service = "replenish";
      fl.phase = "wait_aisle";
      fl.aisleId = cl.aisleId;
      fl.x = this.io.x;
      fl.z = this.T.z(primary.target.loc.aisleY);
      fl.tasks = chosen;
      fl.batchKeys = [];
      fl.elapsed = 0;
      fl.duration = 8.0 + (chosen.length - 1) * 2.5;
    }
  }

  stepPickers(dt) {
    const activePickers = this.pickers.slice(0, this.pickerCount);
    const peers = this.traffic.motion.snapshot(activePickers.filter(p => p.active)
      .concat(this.forklifts.filter(fl => fl.active)).map(({ id, x, z }) => ({ id, x, z })));

    for (const p of activePickers) {
      // Shift rest breaks (Korean Labour Standards Act: 15 min mid-block + 30 min per 4 h -> ~80-85% utilization)
      if (p.phase === "break") {
        p.breakRemaining -= dt;
        this.timeSplit.breakTime += dt;
        if (p.breakRemaining <= 0) {
          p.phase = "idle";
          p.breakCount++;
          p.nextBreakAt = this.simTime + 3600 + p.index * 180;
        }
        continue;
      }
      if (!p.active) continue;

      p.actualDuration += dt;

      // 0. Wave setup phase at I/O (pick list, trolley grab, PDA login)
      if (p.phase === "setup") {
        p.elapsed += dt;
        this.timeSplit.setup += dt;
        this.traffic.ensureStats(p.id).pickTime += dt;
        if (p.elapsed >= p.setupDuration) {
          p.phase = "travel";
          p.elapsed = 0;
        }
        continue;
      }

      // 1. Shelf pick transfer (decomposed into Search + Touch/Reach + Scan/Confirm)
      if (p.phase === "transfer") {
        this.traffic.holdForPick(p.id, p.x, p.z, dt);
        p.stalledSeconds = 0;
        p.elapsed += dt;
        if (p.elapsed <= p.pickComponents.search) this.timeSplit.search += dt;
        else if (p.elapsed <= p.pickComponents.search + p.pickComponents.touch + p.pickComponents.scan) this.timeSplit.pick += dt;
        else this.timeSplit.other += dt;
        if (p.elapsed < p.pickDuration) continue;

        const stop = p.orderedStops[p.stopCursor];
        const taskId = p.stopTaskMap ? p.stopTaskMap.get(p.stopCursor) : null;

        // Seeded wrong-item scan retry delay (400 error on handheld, no state change)
        if (!p.retryPending && this.config.enabled && p.activeChannel !== DEVICE_TYPES.PAPER_LIST && this.rng() < (this.config.wrongScanProb || 0)) {
          const scanRes = this.wms.cmdScan(p, { expectedSku: stop.cell.key, forceWrong: true, simTime: this.simTime });
          p.retryPending = true;
          p.pickDuration += scanRes.retryDelay;
          continue;
        }
        p.retryPending = false;

        this.releaseReservation(stop.cell);
        const remDemand = skuDemandAhead(this.waves, this.skus, this.waveCursor, 1).get(stop.cell.key) || 0;
        const job = pick(this.trueInventory, stop.cell, {
          key: stop.cell.key,
          knownDemand: remDemand,
          pendingReplenishKeys: this.pendingReplenishKeys(),
        });

        if (job) this.enqueueReplenishment(job);
        if (isFaceOnly(this.trueInventory, stop.cell.key) && needsReceipt(this.trueInventory, stop.cell.key, remDemand)) {
          this.pendingReceiptSkus.add(stop.cell.key);
        }

        // Physical vs Information layer realistic exceptions
        const unrecorded = this.config.enabled && this.rng() < (this.config.unrecordedMoveProb || 0);
        if (unrecorded) {
          // Physical box moved without scanning -> creates system vs true stock drift until cycle count!
          this.wms.noteUnrecordedPhysicalMove(p, stop.cell, -1, this.simTime, `Picked ${stop.cell.key} without RF scan`);
        } else {
          this.wms.cmdScan(p, { expectedSku: stop.cell.key, forceWrong: false, simTime: this.simTime });
          const delayed = this.config.enabled && (p.activeChannel === DEVICE_TYPES.PAPER_LIST || this.rng() < (this.config.batchConfirmProb || 0));
          this.wms.cmdConfirmPick(p, { taskId, qty: 1, cell: stop.cell, simTime: this.simTime, delayed });
        }

        if (this.config.enabled && this.rng() < (this.config.damageProb || 0)) {
          this.wms.cmdDamageAdjustment(p, this.supervisor, stop.cell, this.simTime);
        }
        if (this.config.enabled && this.rng() < (this.config.misPickProb || 0)) {
          const so = this.wms.salesOrders.get(String(stop.orderId));
          if (so) so.misPicked = true;
        }

        // Strict pick-to-cart order tote placement
        const peek = p.allocator.peekSlotFor(stop.orderId);
        p.allocator.placeBox(stop.orderId, "#b5875a", peek.compartmentIndex);
        p.pickedCells.push(stop.cell);
        p.stopCursor++;
        p.step++;

        // Rare mid-wave batch cancel/revert: physically return picked units to shelves
        if (this.config.enabled && p.stopCursor === 2 && p.orderedStops.length > 4 && this.rng() < (this.config.batchCancelProb || 0)) {
          for (const rc of p.pickedCells) {
            if (rc.qty < rc.max) {
              rc.qty++;
              this.trueInventory.levels[rc.loc.level - 1].qty++;
              this.trueInventory.kpi.picked--;
              this.trueInventory.kpi.filled--;
            }
          }
          this.wms.cmdCancelBatch(p, this.supervisor, p.batchId, p.pickedCells, this.simTime);
          for (let r = p.stopCursor; r < p.orderedStops.length; r++) {
            this.releaseReservation(p.orderedStops[r].cell);
          }
          this.traffic.releaseAgent(p.id);
          p.active = false;
          p.phase = "idle";
          continue;
        }

        p.phase = "travel";
        continue;
      }

      // 2. Waiting in packing unload queue
      if (p.phase === "queue_unload") {
        const qIdx = this.traffic.queueIndex("packing", p.id);
        const drop = this.traffic.packingQueueSpot(Math.max(0, qIdx));
        if (Math.hypot(drop.x-p.x, drop.z-p.z) > .08) {
          const m = this.traffic.walk(p.id, p.x, p.z, drop, peers, dt, WALK_SPEED, true);
          p.x = m.nx;
          p.z = m.nz;
          this.timeSplit.travel += dt;
          continue;
        }
        if (drop.isActiveSlot) {
          this.traffic.clearWait(p.id);
          p.phase = "unload";
          p.elapsed = 0;
          p.stalledSeconds = 0;
        } else {
          const blocker = this.traffic.queues.get("packing")?.[0] || "packing";
          this.traffic.recordWait(p.id, p.x, p.z, dt, blocker, "packing queue");
          p.stalledSeconds += dt;
        }
        continue;
      }

      // 3. Unload tote-by-tote into PackingStation + complete batch in WMS
      if (p.phase === "unload") {
        p.stalledSeconds = 0;
        p.elapsed += dt;
        this.timeSplit.other += dt;
        this.traffic.ensureStats(p.id).pickTime += dt;
        const distinctTotes = Math.max(1, p.allocator.orderOrder.length);
        const dur = Math.max(6.0, distinctTotes * (this.config.unloadPerTote || 6.5));
        if (p.elapsed < dur) continue;

        let box;
        while ((box = p.allocator.popNextBoxByOrder())) {
          this.enqueuePackingBox(box.orderId);
          this.totalUnloadedBoxes++;
        }
        this.wms.cmdCompleteBatch(p, p.batchId, this.simTime);
        this.traffic.releaseAgent(p.id);
        this.completedTrips++;
        this.lastProgressTime = this.simTime;
        this.totalIdealTime += p.idealDuration;
        this.totalActualTime += p.actualDuration;
        p.active = false;
        if (this.config.humanVariance && this.simTime >= p.nextBreakAt) {
          p.phase = "break";
          // Korean Labour Standards Act: 15 min break every ~2 h = 30 min / 4 h (~82-85% utilization)
          p.breakRemaining = 900;
        } else {
          p.phase = "idle";
        }
        continue;
      }

      // 4. Walking along support graph with TrafficGrid reservations & avoidance
      if (p.step >= p.waypoints.length) {
        this.traffic.releaseAisleCells(p.id);
        this.traffic.enqueueShared("packing", p.id);
        p.phase = "queue_unload";
        p.elapsed = 0;
        continue;
      }

      const wp = p.waypoints[p.step];
      const dx = wp.x - p.x;
      const dz = wp.z - p.z;
      const dist = Math.hypot(dx, dz);
      const curCell = this.traffic.classify(p.x, p.z);
      const baseSpeed = (this.config.walkSpeedTrolley || WALK_SPEED) * p.walkFactor;
      const { nx, nz, travel, yielding } = this.traffic.walk(p.id, p.x, p.z, wp, peers, dt, baseSpeed, false, p.waypoints, p.step);

      if (yielding) {
        p.x = nx;
        p.z = nz;
        this.timeSplit.wait += dt;
        continue;
      }
      const stepRes = this.traffic.tryStepPicker(p.id, p.x, p.z, nx, nz, p.waypoints, p.step, dt);
      if (!stepRes.allowed) {
        this.traffic.motion.stop(p.id);
        p.stalledSeconds += dt;
        this.timeSplit.wait += dt;
        if (p.stalledSeconds > this.maxStall) this.maxStall = p.stalledSeconds;
        continue;
      }

      p.stalledSeconds = 0;
      this.timeSplit.travel += dt;
      const prevKind = curCell.kind;
      p.x = nx;
      p.z = nz;
      // Exiting an aisle flushes any delayed aisle-end RF confirmations!
      if (prevKind === "aisle" && stepRes.cell && stepRes.cell.kind !== "aisle" && p.activeChannel !== DEVICE_TYPES.PAPER_LIST) {
        this.wms.flushDelayedConfirmations(p, this.simTime);
      }

      const nextWp = p.waypoints[p.step + 1];
      const nextIsAisle = Boolean(nextWp && this.traffic.classify(nextWp.x, nextWp.z).kind === "aisle");
      const isCorner = wp.stopIndex < 0 && p.step < p.waypoints.length - 1 && curCell.kind !== "aisle" && !nextIsAisle;
      const arriveTol = isCorner ? 0.85 : 0.14;
      if (Math.hypot(wp.x - p.x, wp.z - p.z) <= arriveTol || travel >= dist - 1e-5) {
        if (wp.stopIndex >= 0) {
          const stop = p.orderedStops[wp.stopIndex];
          const comp = samplePickComponents(this.rng, stop.slot.y, this.config, p.pickFactor);
          p.pickComponents = comp;
          p.pickDuration = comp.total;
          p.phase = "transfer";
          p.elapsed = 0;
          p.retryPending = false;
        } else {
          p.step++;
        }
      }
    }
  }

  enqueuePackingBox(orderId) {
    const id = String(orderId || "ORD");
    let rec = this.packing.orderQueues.get(id);
    if (!rec) {
      rec = { orderId: id, count: 0 };
      this.packing.orderQueues.set(id, rec);
      this.packing.orderOrder.push(id);
    }
    rec.count++;
    this.packing.waitingBoxes++;
  }

  stepPacking(dt) {
    const pk = this.packing;
    if (pk.dispatchTimer > 0) {
      pk.dispatchTimer -= dt;
      if (pk.dispatchTimer <= 0) {
        pk.palletsShipped++;
        this.wms.cmdShipFulfill(this.shipper, { orderIds: [...pk.palletOrders], simTime: this.simTime });
        pk.palletOrders.clear();
        pk.cartonsOnPallet = 0;
      }
    }

    if (!pk.activeJob && pk.orderOrder.length && pk.dispatchTimer <= 0) {
      const id = pk.orderOrder[0];
      const rec = pk.orderQueues.get(id);
      if (rec && rec.count > 0) {
        const take = Math.min(SMALL_PER_LARGE, rec.count);
        pk.activeJob = { orderId: id, count: take, elapsed: 0, duration: 1.8 + take * 1.1 };
      } else {
        pk.orderQueues.delete(id);
        pk.orderOrder.shift();
      }
    }

    if (pk.activeJob) {
      pk.activeJob.elapsed += dt;
      if (pk.activeJob.elapsed >= pk.activeJob.duration) {
        const job = pk.activeJob;
        pk.activeJob = null;
        const rec = pk.orderQueues.get(job.orderId);
        if (rec) {
          rec.count = Math.max(0, rec.count - job.count);
          if (rec.count === 0) {
            pk.orderQueues.delete(job.orderId);
            const idx = pk.orderOrder.indexOf(job.orderId);
            if (idx >= 0) pk.orderOrder.splice(idx, 1);
          }
        }
        pk.waitingBoxes = Math.max(0, pk.waitingBoxes - job.count);
        pk.cartonsPacked++;
        pk.cartonsOnPallet++;
        pk.palletOrders.add(job.orderId);

        const so = this.wms.salesOrders.get(job.orderId);
        const misPicked = Boolean(so && so.misPicked);
        if (so) so.misPicked = false;
        this.wms.cmdPackVerify(this.packer, this.supervisor, {
          soId: job.orderId,
          count: job.count,
          misPicked,
          simTime: this.simTime,
        });

        if (pk.cartonsOnPallet >= CARTONS_PER_PALLET) {
          pk.dispatchTimer = 8.5; // wrap + shuttle move to Bay B + load
        }
      }
    }
  }

  getKpis() {
    const fleet = this.traffic.getFleetSummary();
    const acc = this.wms.computeInventoryAccuracy();
    const m = this.wms.metrics;
    const flTrips = this.forklifts.reduce((s, f) => s + f.tripsDone, 0);
    const ts = this.timeSplit;
    const activeWorkSec = ts.travel + ts.search + ts.pick + ts.setup + ts.other + ts.wait;
    const totalShiftSec = Math.max(1, this.simTime * this.pickerCount);
    const utilizationPct = +((100 * activeWorkSec) / totalShiftSec).toFixed(1);
    const activePickerHours = Math.max(1e-6, activeWorkSec / 3600);
    const linesPerHourPerPicker = +(this.trueInventory.kpi.picked / activePickerHours).toFixed(1);
    const errorCount = m.wrongScans + m.misPicksCaught + m.damageEvents + m.unrecordedMoves;
    const errorRatePct = this.trueInventory.kpi.picked > 0 ? +((100 * errorCount) / this.trueInventory.kpi.picked).toFixed(2) : 0;
    const splitPct = (v) => (activeWorkSec > 0 ? +((100 * v) / activeWorkSec).toFixed(1) : 0);

    return {
      simTime: +this.simTime.toFixed(1),
      orderProfile: this.config.orderProfile || "b2b_store",
      pickerCount: this.pickerCount,
      forkliftCount: this.forkliftCount,
      wavesReleased: this.releasedWaves,
      completedTrips: this.completedTrips,
      totalUnloadedBoxes: this.totalUnloadedBoxes,
      productivity: {
        linesPerHourPerPicker,
        utilizationPct,
        errorRatePct,
        routeDeviations: this.routeDeviations,
        timeSplitPct: {
          travel: splitPct(ts.travel),
          search: splitPct(ts.search),
          pick: splitPct(ts.pick),
          setup: splitPct(ts.setup),
          other: splitPct(ts.other),
          wait: splitPct(ts.wait),
        },
      },
      inventory: { ...this.trueInventory.kpi },
      forkliftTrips: this.trueInventory.kpi.forkliftTrips,
      forkliftExecutions: flTrips,
      traffic: {
        walkPct: +fleet.walkPct.toFixed(1),
        pickPct: +fleet.pickPct.toFixed(1),
        waitPct: +fleet.waitPct.toFixed(1),
        waitTime: +fleet.waitTime.toFixed(1),
        blockedEvents: fleet.blockedEvents,
        deadlocksResolved: fleet.deadlocksResolved,
        avgIdeal: this.completedTrips ? +(this.totalIdealTime / this.completedTrips).toFixed(1) : 0,
        avgActual: this.completedTrips ? +(this.totalActualTime / this.completedTrips).toFixed(1) : 0,
        maxStall: +this.maxStall.toFixed(1),
        hotCells: this.traffic.heatmap.size,
      },
      packing: {
        waitingBoxes: this.packing.waitingBoxes,
        cartonsPacked: this.packing.cartonsPacked,
        palletsShipped: this.packing.palletsShipped,
      },
      wms: {
        ordersReleased: m.ordersReleased,
        ordersPicked: m.ordersPicked,
        ordersPacked: m.ordersPacked,
        ordersShipped: m.ordersShipped,
        orderCycleTimeAvg: m.cycleTimeCount ? +(m.cycleTimeSum / m.cycleTimeCount).toFixed(1) : 0,
        onTimeShipPct: m.ordersShipped ? +((100 * m.ordersOnTime) / m.ordersShipped).toFixed(1) : 100,
        channels: this.wms.computeChannelKpis(this.simTime),
        backordersOpen: this.wms.openBackordersCount(),
        backordersCreated: m.backordersCreated,
        backordersReleased: m.backordersReleased,
        inventoryAccuracy: acc,
        supervisorInterventions: this.bus.counters.supervisorInterventions,
        exceptions: {
          wrongScans: m.wrongScans,
          unrecordedMoves: m.unrecordedMoves,
          delayedConfirmations: m.delayedConfirmations,
          paperFallbacks: m.paperFallbacks,
          misPicksCaught: m.misPicksCaught,
          damageEvents: m.damageEvents,
          batchCancels: m.batchCancels,
          receivingVariances: m.receivingVariances,
          lateTrucks: m.lateTrucks,
          cycleCountsCompleted: m.cycleCountsCompleted,
          adjustmentsApproved: m.adjustmentsApproved,
        },
        audit: { ...this.bus.counters },
      },
    };
  }
}

module.exports = { WarehouseSim, WALK_SPEED };
