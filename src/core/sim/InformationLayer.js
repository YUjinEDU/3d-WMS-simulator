// Information Layer (WMS System Record): holds SYSTEM stock, Sentry-aligned entities/statuses,
// and device-channel commands (scan, confirm, short, requestHelp, ack, packVerify, shipFulfill, etc.).
// Strictly separated from the Physical Layer's TRUE stock so the gap between system and physical truth
// can be modelled, measured (inventory accuracy KPI), and reconciled via cycle counts.

const {
  PO_STATUS,
  SO_STATUS,
  BATCH_STATUS,
  TASK_STATUS,
  CYCLE_COUNT_STATUS,
  ADJUSTMENT_STATUS,
  ADJUSTMENT_REASON,
  DEVICE_TYPES,
} = require("./constants");
const {
  isActiveBatchStatus,
  isClosedBatchStatus,
  isPendingTask,
  hasRecordedPick,
  cancelledTaskStatus,
  canMarkOrderPicked,
  canPackOrderStatus,
  canShipOrderStatus,
} = require("./wms/rules");

// Memo cell -> id: getKpis (computeInventoryAccuracy) looks up every cell. A cell's loc and index are set when
// trueInventory is built (footwear/inventory.js) and never change. Module-level WeakMap, so nothing is stored
// on the sim (state digest, scripts/research/sim_clone.js); a cloned sim's cells are new keys and are filled anew.
const cellIds = new WeakMap();
function cellId(cell) {
  let id = cellIds.get(cell);
  if (id === undefined) {
    id = `${cell.loc.id}#${cell.index}`;
    cellIds.set(cell, id);
  }
  return id;
}

class InformationLayer {
  constructor(trueInventory, bus, streams, config) {
    this.trueInventory = trueInventory;
    this.bus = bus;
    this.streams = streams; // rngStreams instance of the sim (named random streams)
    this.config = config;
    this.reset(trueInventory);
  }

  reset(trueInventory) {
    this.trueInventory = trueInventory;
    this.systemQty = new Map();        // cellId -> system on-hand qty
    this.cellRef = new Map();          // cellId -> physical cell ref (for accuracy audit)
    this.stagingBin = new Map();       // skuKey -> qty currently in Staging awaiting putaway
    this.salesOrders = new Map();      // soId -> SO record
    this.purchaseOrders = new Map();   // poId -> PO record
    this.pickBatches = new Map();      // batchId -> PickBatch record
    this.pickTasks = new Map();        // taskId -> PickTask record
    this.cycleCounts = new Map();      // ccId -> CycleCount record
    this.adjustments = new Map();      // adjId -> Adjustment record
    this.backorders = new Map();       // boId -> Backorder (-BO) record
    this.delayedConfirms = new Map();  // actorId -> queued confirmations (batch/paper lag)
    this.confirmLag = undefined;       // the "lag" disturbance in force: confirmations arrive ev.amount s late
    this.confirmTimes = new Map();     // taskId -> sim time the WMS applied the pick confirmation (L2 scan records)
    this.batchEndTimes = new Map();    // batchId -> { t, cancelled }: the WMS completed or cancelled the batch (L2 trip end)
    this.repeatedConfirms = undefined; // confirmations ignored because their task was no longer open (scanRule "physical")
    this.verbalPending = [];           // radio/voice reports awaiting supervisor entry

    this.ids = { po: 0, batch: 0, task: 0, cc: 0, adj: 0, bo: 0 };
    this.metrics = {
      ordersReleased: 0,
      ordersPicked: 0,
      ordersPacked: 0,
      ordersShipped: 0,
      ordersOnTime: 0,
      cycleTimeSum: 0,
      cycleTimeCount: 0,
      backordersCreated: 0,
      backordersReleased: 0,
      cycleCountsCreated: 0,
      cycleCountsCompleted: 0,
      adjustmentsApproved: 0,
      wrongScans: 0,
      unrecordedMoves: 0,
      delayedConfirmations: 0,
      paperFallbacks: 0,
      misPicksCaught: 0,
      damageEvents: 0,
      batchCancels: 0,
      receivingVariances: 0,
      lateTrucks: 0,
    };

    // Initialize SYSTEM stock from physical trueInventory, seeding phantom stock on a tiny fraction of bins.
    // D3: phantom stock belongs to the initial stock: one draw per cell, keyed by the cell under the stock
    // seed (isolated mode), so it is part of "same initial conditions" and no cell's draw moves another's.
    // stockRule "enough": the record starts equal to the shelf (no phantom units). The draw is keyed by cell, so leaving it out moves no other draw.
    const phantomRate = this.config.enabled ? (this.config.stockRule === "enough" ? 0 : this.config.phantomInitialRate || 0) : 0;
    for (const cells of trueInventory.locations.values()) {
      for (const c of cells) {
        const cid = cellId(c);
        this.cellRef.set(cid, c);
        let sys = c.qty;
        if (phantomRate > 0 && c.loc.level <= 2 && c.qty < c.max && this.streams.stockEvent("wms.phantomInitial", null, cid)() < phantomRate) {
          sys = Math.min(c.max, c.qty + 1); // system thinks +1 phantom unit exists
        }
        this.systemQty.set(cid, sys);
      }
    }
  }

  getSystemQty(cell) {
    return this.systemQty.get(cellId(cell)) ?? 0;
  }

  setSystemQty(cell, qty) {
    this.systemQty.set(cellId(cell), Math.max(0, qty));
  }

  adjustSystemQty(cell, delta) {
    const cid = cellId(cell);
    const cur = this.systemQty.get(cid) ?? 0;
    this.systemQty.set(cid, Math.max(0, cur + delta));
  }

  // Record an unrecorded physical move (system stock NOT updated -> creates physical vs system drift).
  noteUnrecordedPhysicalMove(actor, cell, delta, simTime, note) {
    this.metrics.unrecordedMoves++;
    this.bus.logEvent({
      simTime,
      type: "physical.unrecorded_move",
      layer: "physical",
      entityType: "bin",
      entityId: cell.loc.id,
      actorId: actor.id,
      detail: `${note} (${delta >= 0 ? "+" : ""}${delta} physical, unrecorded in WMS)`,
    });
  }

  // Single factory for Sales Order records (every SO carries taskIds + expectedLines).
  _ensureSalesOrder(id, { waveId, channel = "b2b", simTime = 0 }) {
    let so = this.salesOrders.get(id);
    if (so) return so;
    so = {
      id,
      waveId: String(waveId ?? ""),
      channel,
      bay: channel === "ecom" ? "A" : "B",
      status: SO_STATUS.OPEN,
      lines: [],
      taskIds: [],
      expectedLines: 0,
      orderedQty: 0,
      pickedQty: 0,
      shortQty: 0,
      packedQty: 0,
      misPicked: false,
      createdAt: simTime,
      releasedAt: simTime,
      pickedAt: null,
      packedAt: null,
      shippedAt: null,
      dueAt: simTime + (this.config.orderSlaSeconds ?? 1800),
      isBackorder: false,
      parentSoId: null,
    };
    this.salesOrders.set(id, so);
    this.metrics.ordersReleased++;
    return so;
  }

  // True when no task of the SO is PENDING and picked + short covers every expected line.
  // Cheap quantity test first: the task scan is the hot path when idle pack stations poll the queue.
  isOrderResolved(so) {
    if (so.pickedQty + so.shortQty < Math.max(so.orderedQty, so.expectedLines)) return false;
    return !so.taskIds.some((tid) => this.pickTasks.get(tid)?.status === TASK_STATUS.PENDING);
  }

  // OPEN -> PICKED once every line of the whole order (all its waves) is picked or short and at least
  // one unit was picked. Called from every site that can resolve a line (complete-batch, short report,
  // wave-level short) so an order whose last line resolves outside a batch completion is not left OPEN.
  _maybePicked(so, simTime) {
    if (!canMarkOrderPicked(so, this.isOrderResolved(so))) return false;
    so.status = SO_STATUS.PICKED;
    so.pickedAt = simTime;
    this.metrics.ordersPicked++;
    return true;
  }

  // Register the order's expected line count. The simulator registers the WHOLE order once, when the
  // order first appears in a released wave (count = its lines across every wave), so an SO cannot be
  // PICKED on the lines of its first wave alone.
  registerOrderExpectedLines(soId, count, { waveId, channel = "b2b", simTime = 0 } = {}) {
    const id = String(soId);
    const so = this._ensureSalesOrder(id, { waveId, channel, simTime });
    so.expectedLines += count;
    return so;
  }

  // Register a wave-level short line directly on its Sales Order (ensures SO exists and spawns -BO backorder).
  recordWaveShortLine({ waveId, soId, skuKey, cell, actor, supervisor, simTime, verbalOnly = false, channel = "b2b" }) {
    const id = String(soId);
    const so = this._ensureSalesOrder(id, { waveId, channel, simTime });
    so.orderedQty++;
    so.shortQty++;
    so.lines.push({ skuKey, qtyOrdered: 1, qtyPicked: 0, qtyShort: 1 });
    this._maybePicked(so, simTime);

    // Create <soId>-BO backorder in WAITING_STOCK for stock/replenishment shortages (when bin exists)
    if (cell) {
      const boId = `${id}-BO`;
      if (!this.backorders.has(boId)) {
        const bo = {
          id: boId,
          parentSoId: id,
          skuKey,
          qty: 1,
          status: SO_STATUS.WAITING_STOCK,
          createdAt: simTime,
          releasedAt: null,
        };
        this.backorders.set(boId, bo);
        this.metrics.backordersCreated++;
        this.bus.logEvent({
          simTime,
          type: "backorder.created",
          layer: "info",
          entityType: "sales_order",
          entityId: boId,
          actorId: actor.id,
          detail: `${boId} WAITING_STOCK (short of ${skuKey} at ${cell.loc.id})`,
        });
      } else {
        this.backorders.get(boId).qty++;
      }
    }

    return this.cmdReportShort(actor, supervisor, {
      taskId: null,
      qtyFound: 0,
      cell,
      skuKey,
      simTime,
      verbalOnly,
    });
  }

  // Supervisor releases a wave's Sales Orders (SO -> OPEN) and creates a PickBatch + PickTasks.
  releaseWaveBatch({ waveId, orderIds, stops, actor, supervisor, simTime, channelForOrder = null }) {
    const batchId = "B-" + (++this.ids.batch);
    const distinctOrders = [...new Set(orderIds.map(String))];
    const soRecords = [];

    for (const soId of distinctOrders) {
      soRecords.push(this.salesOrders.get(soId) ||
        this._ensureSalesOrder(soId, { waveId, channel: channelForOrder ? channelForOrder(soId) : "b2b", simTime }));
    }

    const taskIds = [];
    const stopTaskMap = new Map();
    for (let i = 0; i < stops.length; i++) {
      const s = stops[i];
      const soId = String(s.orderId || ("W" + waveId));
      const so = this.salesOrders.get(soId);
      if (so) {
        so.orderedQty++;
        so.lines.push({ skuKey: s.cell.key, qtyOrdered: 1, qtyPicked: 0, qtyShort: 0, taskId: "T-" + (this.ids.task + 1) });
      }
      const taskId = "T-" + (++this.ids.task);
      const task = {
        id: taskId,
        batchId,
        soId,
        skuKey: s.cell.key,
        locId: s.loc.id,
        cellIndex: s.cell.index,
        qtyRequired: 1,
        qtyPicked: 0,
        status: TASK_STATUS.PENDING,
        sequence: i + 1,
        lineIndex: so ? so.lines.length - 1 : -1,
      };
      this.pickTasks.set(taskId, task);
      if (so) so.taskIds.push(taskId);
      taskIds.push(taskId);
      stopTaskMap.set(i, taskId);
    }

    const batch = {
      id: batchId,
      waveId: String(waveId),
      actorId: actor.id,
      status: BATCH_STATUS.IN_PROGRESS,
      taskIds,
      orderIds: distinctOrders,
      createdAt: simTime,
      completedAt: null,
    };
    this.pickBatches.set(batchId, batch);

    this.bus.logCommand({
      simTime,
      actorId: supervisor.id,
      role: supervisor.role,
      deviceId: supervisor.deviceId,
      channel: supervisor.deviceType,
      command: "release_wave",
      payload: { waveId, batchId, orders: distinctOrders.length, tasks: taskIds.length, assignedTo: actor.id },
      ok: true,
    });
    this.bus.logEvent({
      simTime,
      type: "task.created",
      layer: "info",
      entityType: "pick_batch",
      entityId: batchId,
      actorId: supervisor.id,
      deviceId: supervisor.deviceId,
      detail: `Wave #${waveId} (${distinctOrders.length} SOs, ${taskIds.length} tasks) assigned to ${actor.id}`,
    });

    return { batchId, stopTaskMap };
  }

  // Device command: scan(barcode). Sentry returns 400 on wrong-item scan with no state change.
  cmdScan(actor, { expectedSku, forceWrong = false, simTime }) {
    if (forceWrong) {
      this.metrics.wrongScans++;
      this.bus.logCommand({
        simTime,
        actorId: actor.id,
        role: actor.role,
        deviceId: actor.deviceId,
        channel: actor.activeChannel || actor.deviceType,
        command: "scan",
        payload: { expectedSku, scanned: "WRONG-BARCODE" },
        ok: false,
        error: "400 Wrong item scanned",
      });
      return { ok: false, retryDelay: 2.4, error: "Wrong item scanned" };
    }
    this.bus.logCommand({
      simTime,
      actorId: actor.id,
      role: actor.role,
      deviceId: actor.deviceId,
      channel: actor.activeChannel || actor.deviceType,
      command: "scan",
      payload: { sku: expectedSku },
      ok: true,
    });
    return { ok: true, retryDelay: 0 };
  }

  // Device command under scanRule "physical": is this the box the task asks for? Compares what the scanner read (code,
  // and the sku the code stands for, undefined for anything that is not a product) with the WMS's own task.
  // reserved: the box is one set aside for this line.
  cmdVerifyScan(actor, { taskId, deviceId, code, sku, reserved, simTime }) {
    const task = this.pickTasks.get(taskId), batch = task && this.pickBatches.get(task.batchId);
    const why = !task || task.status !== TASK_STATUS.PENDING ? "task" :
      batch.actorId !== actor.id || deviceId !== actor.deviceId ? "device" :
      sku === undefined ? "shelf" : sku !== task.skuKey ? "sku" :
      task.qtyRequired - task.qtyPicked < 1 ? "quantity" : !reserved ? "reservation" : "";
    if (why) this.metrics.wrongScans++;
    this.bus.logCommand({
      simTime,
      actorId: actor.id,
      role: actor.role,
      deviceId,
      channel: actor.activeChannel || actor.deviceType,
      command: "scan",
      payload: { taskId, code },
      ok: !why,
      error: why ? "400 " + why : "",
    });
    return { ok: !why, why };
  }

  // Device command: confirm(taskId, qty). Supports immediate RF confirmation OR delayed/paper batching.
  // box: the number of the box that was scanned (scanRule "physical"), undefined otherwise.
  cmdConfirmPick(actor, { taskId, qty = 1, cell, simTime, delayed = false, box }) {
    const channel = actor.activeChannel || actor.deviceType;
    const hold = delayed || channel === DEVICE_TYPES.PAPER_LIST;
    if (hold || this.confirmLag) {
      if (hold) this.metrics.delayedConfirmations++;
      if (!this.delayedConfirms.has(actor.id)) this.delayedConfirms.set(actor.id, []);
      const item = { taskId, qty, cell, channel, due: undefined, lagId: undefined, box }; // due: set once sent into a lag
      this.delayedConfirms.get(actor.id).push(hold ? item : this._sendLate(item, simTime));
      return { ok: true, queued: true };
    }
    return this._applyConfirmPick(actor, { taskId, qty, cell, simTime, channel, box });
  }

  _applyConfirmPick(actor, { taskId, qty, cell, simTime, channel, box }) {
    // The same message again, or one that comes after its task was cancelled: answered, and nothing is booked.
    if (box !== undefined && this.pickTasks.get(taskId)?.status !== TASK_STATUS.PENDING) {
      this.repeatedConfirms = (this.repeatedConfirms || 0) + 1;
      return { ok: true, repeated: true };
    }
    // Arrival time as the WMS sees it: immediate RF confirms now, delayed and paper confirms at their flush.
    if (taskId && !this.confirmTimes.has(taskId)) this.confirmTimes.set(taskId, simTime);
    const task = this.pickTasks.get(taskId);
    if (isPendingTask(task)) {
      task.qtyPicked = qty;
      task.status = TASK_STATUS.PICKED;
      const so = this.salesOrders.get(task.soId);
      if (so) {
        so.pickedQty += qty;
        const line = so.lines[task.lineIndex];
        if (line) line.qtyPicked = qty;
      }
    }
    if (cell) this.adjustSystemQty(cell, -qty);
    this.bus.logCommand({
      simTime,
      actorId: actor.id,
      role: actor.role,
      deviceId: actor.deviceId,
      channel,
      command: "confirm",
      payload: { taskId, qty, locId: cell?.loc?.id },
      ok: true,
    });
    this.bus.logEvent({
      simTime,
      type: "pick.confirmed",
      layer: "info",
      entityType: "pick_task",
      entityId: taskId || "",
      actorId: actor.id,
      deviceId: actor.deviceId,
      detail: `Confirmed ${qty}x ${cell?.key || ""} at ${cell?.loc?.id || ""} via ${channel}`,
    });
    return { ok: true };
  }

  // Send the delayed aisle-end RF confirmations or paper-fallback entries. During a lag they are only under way after
  // this; those already under way keep their arrival time. Returns the number sent.
  flushDelayedConfirmations(actor, simTime) {
    const list = this.delayedConfirms.get(actor.id);
    if (!list || !list.length) return 0;
    let sent = 0;
    for (const item of list.splice(0, list.length)) {
      if (item.due !== undefined) { list.push(item); continue; }
      sent++;
      if (this.confirmLag) list.push(this._sendLate(item, simTime));
      else this._applyConfirmPick(actor, { ...item, simTime });
    }
    return sent;
  }

  _sendLate(item, simTime) {
    item.due = simTime + this.confirmLag.amount;
    item.lagId = this.confirmLag.id;
    this.confirmLag.affected++;
    return item;
  }

  // Apply the confirmations of this actor whose arrival time has come.
  landConfirmations(actor, simTime) {
    const list = this.delayedConfirms.get(actor.id);
    if (!list || !list.some((c) => c.due <= simTime)) return;
    for (const item of list.splice(0, list.length)) {
      if (item.due <= simTime) this._applyConfirmPick(actor, { ...item, simTime });
      else list.push(item);
    }
  }

  // complete-batch is refused while a line is unconfirmed, so with confirmations under way the picker sends the rest
  // and waits for all of them. Always false without a lag.
  awaitingConfirmations(actor, simTime) {
    const list = this.delayedConfirms.get(actor.id);
    if (!list || !list.length || !(this.confirmLag || list.some((c) => c.due !== undefined))) return false;
    this.flushDelayedConfirmations(actor, simTime);
    return list.length > 0;
  }

  // Confirmations under way that pass the test. The WMS has them in its intake queue but has not processed them.
  confirmationsUnderWay(test) {
    let n = 0;
    for (const list of this.delayedConfirms.values()) for (const c of list) if (c.due !== undefined && test(c)) n++;
    return n;
  }

  // Device command: short(taskId, qtyFound).
  // Per Sentry: on-hand drops ONLY by qtyFound (missing units stay as phantom stock until cycle count!).
  // Sends a supervisor message and schedules a cycle count for the bin.
  cmdReportShort(actor, supervisor, { taskId, qtyFound = 0, cell, skuKey, simTime, verbalOnly = false }) {
    const task = this.pickTasks.get(taskId);
    if (task) {
      task.qtyPicked = qtyFound;
      task.status = TASK_STATUS.SHORT;
      const so = this.salesOrders.get(task.soId);
      if (so) {
        so.pickedQty += qtyFound;
        so.shortQty += Math.max(0, task.qtyRequired - qtyFound);
        const line = so.lines[task.lineIndex];
        if (line) { line.qtyPicked = qtyFound; line.qtyShort = Math.max(0, task.qtyRequired - qtyFound); }
        this._maybePicked(so, simTime);
      }
    }
    if (cell && qtyFound > 0) this.adjustSystemQty(cell, -qtyFound);

    const locId = cell ? cell.loc.id : (task ? task.locId : "UNSLOTTED");
    const key = skuKey || (cell ? cell.key : (task ? task.skuKey : ""));

    if (verbalOnly) {
      // Verbal/radio report: stays off-system until supervisor enters it
      const msg = this.bus.sendMessage({
        simTime,
        fromActor: actor.id,
        toActor: supervisor.id,
        deviceId: actor.deviceId,
        channel: DEVICE_TYPES.VOICE_RADIO,
        type: "short_at_bin",
        subject: `Short at ${locId} (${key}) — radio report`,
        payload: { taskId, locId, cell, skuKey: key },
      });
      this.verbalPending.push({ msgId: msg.id, taskId, cell, skuKey: key, createdAt: simTime });
      return { ok: true, verbalOnly: true };
    }

    this.bus.logCommand({
      simTime,
      actorId: actor.id,
      role: actor.role,
      deviceId: actor.deviceId,
      channel: actor.activeChannel || actor.deviceType,
      command: "short",
      payload: { taskId, qtyFound, locId },
      ok: true,
    });
    this.bus.logEvent({
      simTime,
      type: "pick.short",
      layer: "info",
      entityType: "pick_task",
      entityId: taskId || locId,
      actorId: actor.id,
      deviceId: actor.deviceId,
      detail: `Short at ${locId} (${key}), found ${qtyFound}`,
    });

    const msg = this.bus.sendMessage({
      simTime,
      fromActor: actor.id,
      toActor: supervisor.id,
      deviceId: actor.deviceId,
      channel: actor.activeChannel || actor.deviceType,
      type: "short_at_bin",
      subject: `Short at ${locId} (${key})`,
      payload: { taskId, locId, skuKey: key },
    });

    // Queue a cycle count if this bin exists
    if (cell) this.createCycleCount(cell, simTime, msg.id);
    return { ok: true };
  }

  createCycleCount(cell, simTime, triggerMsgId = null) {
    const cid = cellId(cell);
    for (const cc of this.cycleCounts.values()) {
      if (cc.cellId === cid && cc.status === CYCLE_COUNT_STATUS.PENDING) return cc;
    }
    const ccId = "CC-" + (++this.ids.cc);
    const cc = {
      id: ccId,
      cellId: cid,
      cell,
      locId: cell.loc.id,
      skuKey: cell.key,
      systemQty: this.getSystemQty(cell),
      countedQty: null,
      variance: 0,
      status: CYCLE_COUNT_STATUS.PENDING,
      triggerMsgId,
      createdAt: simTime,
      completedAt: null,
    };
    this.cycleCounts.set(ccId, cc);
    this.metrics.cycleCountsCreated++;
    return cc;
  }

  // Execute a cycle count comparing TRUE physical stock against SYSTEM stock; variance becomes PENDING adjustment.
  cmdCycleCount(actor, ccId, simTime) {
    const cc = this.cycleCounts.get(ccId);
    if (!cc || cc.status !== CYCLE_COUNT_STATUS.PENDING) return null;
    const trueQty = cc.cell.qty;
    const sysQty = this.getSystemQty(cc.cell);
    cc.systemQty = sysQty;
    cc.countedQty = trueQty;
    cc.variance = trueQty - sysQty;
    cc.completedAt = simTime;
    cc.status = cc.variance === 0 ? CYCLE_COUNT_STATUS.COMPLETED : CYCLE_COUNT_STATUS.VARIANCE;
    this.metrics.cycleCountsCompleted++;

    if (cc.variance !== 0) {
      const adjId = "ADJ-" + (++this.ids.adj);
      const adj = {
        id: adjId,
        ccId: cc.id,
        cell: cc.cell,
        locId: cc.locId,
        skuKey: cc.skuKey,
        delta: cc.variance,
        reason: ADJUSTMENT_REASON.CYCLE_COUNT,
        status: ADJUSTMENT_STATUS.PENDING,
        createdBy: actor.id,
        approvedBy: null,
        createdAt: simTime,
      };
      this.adjustments.set(adjId, adj);
      this.bus.logEvent({
        simTime,
        type: "cycle_count.variance",
        layer: "info",
        entityType: "cycle_count",
        entityId: cc.id,
        actorId: actor.id,
        detail: `${cc.locId} variance ${cc.variance >= 0 ? "+" : ""}${cc.variance} (sys ${sysQty} vs true ${trueQty}) -> ${adjId} PENDING`,
      });
      return adj;
    }
    return null;
  }

  // Supervisor approves a pending adjustment (reconciling SYSTEM stock to TRUE stock).
  cmdApproveAdjustment(supervisor, adjId, simTime) {
    const adj = this.adjustments.get(adjId);
    if (!adj || adj.status !== ADJUSTMENT_STATUS.PENDING) return false;
    adj.status = ADJUSTMENT_STATUS.APPROVED;
    adj.approvedBy = supervisor.id;
    this.adjustSystemQty(adj.cell, adj.delta);
    this.metrics.adjustmentsApproved++;
    this.bus.recordSupervisorIntervention(
      simTime,
      supervisor.id,
      "approve_adjustment",
      `Approved ${adjId} (${adj.reason}, ${adj.delta >= 0 ? "+" : ""}${adj.delta}) at ${adj.locId}`
    );
    return true;
  }

  // Record a damaged unit discovered during picking/packing -> DAMAGE adjustment.
  cmdDamageAdjustment(actor, supervisor, cell, simTime) {
    this.metrics.damageEvents++;
    const adjId = "ADJ-" + (++this.ids.adj);
    const adj = {
      id: adjId,
      cell,
      locId: cell.loc.id,
      skuKey: cell.key,
      delta: -1,
      reason: ADJUSTMENT_REASON.DAMAGE,
      status: ADJUSTMENT_STATUS.PENDING,
      createdBy: actor.id,
      approvedBy: null,
      createdAt: simTime,
    };
    this.adjustments.set(adjId, adj);
    this.bus.sendMessage({
      simTime,
      fromActor: actor.id,
      toActor: supervisor.id,
      deviceId: actor.deviceId,
      channel: actor.deviceType,
      type: "damage_reported",
      subject: `Damaged unit at ${cell.loc.id} (${cell.key})`,
      payload: { adjId, locId: cell.loc.id },
    });
    return adj;
  }

  // Complete a pick batch: flush delayed/paper confirms, enforce silent-shortfall guard,
  // transition SOs to PICKED, and spawn -BO backorders in WAITING_STOCK for any short lines.
  cmdCompleteBatch(actor, batchId, simTime) {
    this.flushDelayedConfirmations(actor, simTime);
    const batch = this.pickBatches.get(batchId);
    if (!batch || isClosedBatchStatus(batch.status)) return;
    // Sentry rule: complete-batch is refused while any task is still PENDING (each must be PICKED or SHORT).
    const pendingTasks = batch.taskIds.filter((id) => {
      const t = this.pickTasks.get(id);
      return t && t.status === TASK_STATUS.PENDING;
    });
    if (pendingTasks.length) {
      this.bus.counters.commandErrors++;
      this.bus.logEvent({
        simTime,
        type: "command.rejected",
        layer: "info",
        entityType: "pick_batch",
        entityId: batchId,
        actorId: actor.id,
        deviceId: actor.deviceId,
        detail: `complete-batch refused: ${pendingTasks.length} task(s) still PENDING`,
      });
      return { ok: false, code: "PENDING_TASKS", pending: pendingTasks.length };
    }
    batch.status = BATCH_STATUS.COMPLETED;
    batch.completedAt = simTime;
    this.batchEndTimes.set(batchId, { t: simTime, cancelled: false });

    for (const soId of batch.orderIds) {
      const so = this.salesOrders.get(soId);
      if (!so) continue;
      // Sentry rule: an SO transitions OPEN -> PICKED only when all of its lines are resolved
      // (no PENDING tasks and picked + short covers the whole order).
      this._maybePicked(so, simTime);
      if (so.shortQty > 0) {
        const boId = `${soId}-BO`;
        if (!this.backorders.has(boId)) {
          const shortTask = batch.taskIds
            .map((id) => this.pickTasks.get(id))
            .find((t) => t && t.soId === soId && t.status === TASK_STATUS.SHORT);
          const bo = {
            id: boId,
            parentSoId: soId,
            skuKey: shortTask ? shortTask.skuKey : (so.lines[0]?.skuKey || ""),
            qty: so.shortQty,
            status: SO_STATUS.WAITING_STOCK,
            createdAt: simTime,
            releasedAt: null,
          };
          this.backorders.set(boId, bo);
          this.metrics.backordersCreated++;
          this.bus.logEvent({
            simTime,
            type: "backorder.created",
            layer: "info",
            entityType: "sales_order",
            entityId: boId,
            actorId: actor.id,
            detail: `${boId} WAITING_STOCK (${bo.qty} short of ${bo.skuKey})`,
          });
        }
      }
    }

    this.bus.logEvent({
      simTime,
      type: "task.completed",
      layer: "info",
      entityType: "pick_batch",
      entityId: batchId,
      actorId: actor.id,
      deviceId: actor.deviceId,
      detail: `Batch ${batchId} completed (${batch.orderIds.length} SOs)`,
    });
  }

  // Take unpicked tasks out of a running batch so they can be issued again in another one. Same task and order
  // bookkeeping as a batch cancel, for lines whose stock was never touched.
  cmdDeferTasks(supervisor, batchId, taskIds, simTime) {
    for (const id of taskIds) {
      const t = this.pickTasks.get(id);
      if (!t || t.status !== TASK_STATUS.PENDING) throw Error(`task ${id} cannot be deferred`);
      const so = this.salesOrders.get(t.soId);
      so.orderedQty--;
      Object.assign(so.lines[t.lineIndex], { cancelled: true, qtyOrdered: 0 });
      t.status = TASK_STATUS.SKIPPED;
    }
    this.bus.recordSupervisorIntervention(simTime, supervisor.id, "defer_tasks", `${taskIds.length} task(s) of ${batchId} handed back`);
  }

  // Cancel / revert a pick batch: tasks -> SKIPPED / RELEASED and every SO contribution of the batch is
  // reversed (orderedQty, pickedQty, shortQty, line quantities), because the simulator re-queues the
  // cancelled lines as a new batch whose release adds them again. Queued delayed confirmations of the
  // batch are dropped (they would otherwise lower system stock for units that went back to the shelf).
  // returns: [{ cell, taskId }] for units physically put back; system stock is restored only for units
  // whose pick confirmation had been applied.
  cmdCancelBatch(actor, supervisor, batchId, returns, simTime) {
    const batch = this.pickBatches.get(batchId);
    if (!batch || !isActiveBatchStatus(batch.status)) return;
    batch.status = BATCH_STATUS.CANCELLED;
    this.batchEndTimes.set(batchId, { t: simTime, cancelled: true });
    this.metrics.batchCancels++;
    const taskSet = new Set(batch.taskIds);
    const queued = this.delayedConfirms.get(actor.id);
    if (queued) this.delayedConfirms.set(actor.id, queued.filter((q) => !taskSet.has(q.taskId)));
    const appliedPick = new Set();
    for (const tid of batch.taskIds) {
      const t = this.pickTasks.get(tid);
      if (!t) continue;
      const so = this.salesOrders.get(t.soId);
      if (so) {
        so.orderedQty--;
        if (hasRecordedPick(t.status)) so.pickedQty -= t.qtyPicked;
        if (t.status === TASK_STATUS.SHORT) so.shortQty -= Math.max(0, t.qtyRequired - t.qtyPicked);
        const line = so.lines[t.lineIndex];
        if (line) { line.cancelled = true; line.qtyOrdered = 0; line.qtyPicked = 0; line.qtyShort = 0; }
      }
      if (t.status === TASK_STATUS.PICKED && t.qtyPicked > 0) appliedPick.add(tid);
      t.status = cancelledTaskStatus(t.status);
    }
    for (const r of returns) {
      if (appliedPick.has(r.taskId)) this.adjustSystemQty(r.cell, 1);
    }
    const returnedCells = returns;
    this.bus.recordSupervisorIntervention(
      simTime,
      supervisor.id,
      "cancel_batch",
      `Cancelled batch ${batchId}; ${returnedCells.length} units put back to shelf`
    );
  }

  // Inbound PO receive -> Staging bin -> emit receipt.completed -> run backorder matcher.
  cmdReceivePo(receiver, { skuPairs, varianceShort = 0, simTime }) {
    const poId = "PO-" + (++this.ids.po);
    const totalExpected = skuPairs.reduce((s, x) => s + x.qty, 0);
    const actualTotal = Math.max(0, totalExpected - varianceShort);
    const status = varianceShort > 0 ? PO_STATUS.PARTIAL : PO_STATUS.RECEIVED;
    if (varianceShort > 0) this.metrics.receivingVariances++;

    const po = {
      id: poId,
      status,
      expectedQty: totalExpected,
      receivedQty: actualTotal,
      lines: skuPairs.map((x) => ({ skuKey: x.skuKey, qtyOrdered: x.qty, qtyReceived: x.qty })),
      createdAt: simTime,
      receivedAt: simTime,
    };
    this.purchaseOrders.set(poId, po);

    for (const { skuKey, qty } of skuPairs) {
      this.stagingBin.set(skuKey, (this.stagingBin.get(skuKey) || 0) + qty);
    }

    this.bus.logCommand({
      simTime,
      actorId: receiver.id,
      role: receiver.role,
      deviceId: receiver.deviceId,
      channel: receiver.deviceType,
      command: "receive_po",
      payload: { poId, status, expected: totalExpected, received: actualTotal },
      ok: true,
    });
    this.bus.logEvent({
      simTime,
      type: "receipt.completed",
      layer: "info",
      entityType: "purchase_order",
      entityId: poId,
      actorId: receiver.id,
      deviceId: receiver.deviceId,
      detail: `${poId} ${status} (${actualTotal} pairs into Staging)`,
    });
    return po;
  }

  // Put-away from Staging into target reserve or face cells, updating SYSTEM stock & releasing matching backorders.
  cmdPutaway(actor, { cellsAndAdds, simTime }) {
    const touchedSkus = new Set();
    let total = 0;
    for (const { cell, add } of cellsAndAdds) {
      if (add <= 0) continue;
      const curStg = this.stagingBin.get(cell.key) || 0;
      this.stagingBin.set(cell.key, Math.max(0, curStg - add));
      this.adjustSystemQty(cell, add);
      touchedSkus.add(cell.key);
      total += add;
    }
    this.bus.logEvent({
      simTime,
      type: "putaway.completed",
      layer: "info",
      entityType: "transfer",
      entityId: "PUTAWAY",
      actorId: actor.id,
      deviceId: actor.deviceId,
      detail: `Put-away ${total} pairs across ${cellsAndAdds.length} bins`,
    });

    // Backorder matcher: WAITING_STOCK -> OPEN when stock arrives for that SKU
    for (const bo of this.backorders.values()) {
      if (bo.status === SO_STATUS.WAITING_STOCK && touchedSkus.has(bo.skuKey)) {
        bo.status = SO_STATUS.OPEN;
        bo.releasedAt = simTime;
        this.metrics.backordersReleased++;
        this.bus.logEvent({
          simTime,
          type: "backorder.released",
          layer: "info",
          entityType: "sales_order",
          entityId: bo.id,
          actorId: "SYS",
          detail: `${bo.id} WAITING_STOCK -> OPEN after receipt of ${bo.skuKey}`,
        });
      }
    }
  }

  // Reserve -> Pick-face bin transfer (mapped to /api/transfers/move in Phase 6B).
  cmdReplenishTransfer(actor, { source, targetDeltas, simTime, sourceDebited = false }) {
    let total = 0;
    for (const { target, pairs } of targetDeltas) {
      if (pairs <= 0) continue;
      if (!sourceDebited) this.adjustSystemQty(source, -pairs);
      this.adjustSystemQty(target, pairs);
      total += pairs;
    }
    this.bus.logCommand({
      simTime,
      actorId: actor.id,
      role: actor.role,
      deviceId: actor.deviceId,
      channel: actor.deviceType,
      command: "transfer_move",
      payload: { from: source.loc.id, pairs: total },
      ok: true,
    });
    if (total > 0) {
      for (const bo of this.backorders.values()) {
        if (bo.status === SO_STATUS.WAITING_STOCK && bo.skuKey === source.key) {
          bo.status = SO_STATUS.OPEN;
          bo.releasedAt = simTime;
          this.metrics.backordersReleased++;
          this.bus.logEvent({
            simTime,
            type: "backorder.released",
            layer: "info",
            entityType: "sales_order",
            entityId: bo.id,
            actorId: "SYS",
            detail: `${bo.id} WAITING_STOCK -> OPEN after replenishment of ${source.key}`,
          });
        }
      }
    }
  }

  // Packing PC verify & complete: catches physical mis-picks, transitions SO -> PACKED.
  // One call per carton. Cartons are accepted while the SO is PICKED; final = this carton completes the
  // order's cartonisation (the simulator knows physically), which moves the SO to PACKED.
  cmdPackVerify(packer, supervisor, { soId, count, misPicked = false, simTime, final = true }) {
    const so = this.salesOrders.get(String(soId));
    if (misPicked) {
      this.metrics.misPicksCaught++;
      this.bus.logCommand({
        simTime,
        actorId: packer.id,
        role: packer.role,
        deviceId: packer.deviceId,
        channel: DEVICE_TYPES.PACK_PC,
        command: "pack_verify",
        payload: { soId, count },
        ok: false,
        error: "400 Mis-pick caught at packing verify",
      });
      this.bus.sendMessage({
        simTime,
        fromActor: packer.id,
        toActor: supervisor.id,
        deviceId: packer.deviceId,
        channel: DEVICE_TYPES.PACK_PC,
        type: "mispick_return",
        subject: `Mis-pick caught on SO #${soId}; returning item for re-pick`,
        payload: { soId },
      });
    }
    if (so) {
      // Sentry rule: pack-verify requires SO to be PICKED. Simulator addition: an order is cartonised in
      // several cartons while it stays PICKED; the final carton moves it to PACKED (docs/wms-process-reference.md).
      if (!canPackOrderStatus(so.status)) {
        this.bus.counters.commandErrors++;
        this.bus.logEvent({
          simTime,
          type: "command.rejected",
          layer: "info",
          entityType: "sales_order",
          entityId: soId,
          actorId: packer.id,
          deviceId: packer.deviceId,
          detail: `pack refused: SO #${soId} is ${so.status}, must be PICKED`,
        });
        return { ok: false, code: "NOT_PICKED", status: so.status };
      }
      so.packedQty += count;
      if (final) {
        so.status = SO_STATUS.PACKED;
        so.packedAt = simTime;
        this.metrics.ordersPacked++;
      }
    }
    this.bus.logEvent({
      simTime,
      type: "pack.confirmed",
      layer: "info",
      entityType: "sales_order",
      entityId: soId,
      actorId: packer.id,
      deviceId: packer.deviceId,
      detail: `SO #${soId} verified & packed (${count} boxes)`,
    });
    return { ok: true, status: so ? so.status : null };
  }

  // Ship fulfill: PACKED -> SHIPPED, records order cycle time & on-time SLA compliance.
  cmdShipFulfill(shipper, { orderIds, carrier = "CARRIER-B", simTime }) {
    for (const oid of orderIds) {
      const so = this.salesOrders.get(String(oid));
      if (!so || so.status === SO_STATUS.SHIPPED) continue;
      // Sentry rule: ship-fulfill requires PACKED (OPEN/PICKED orders cannot skip packing).
      if (!canShipOrderStatus(so.status, true)) {
        this.bus.counters.commandErrors++;
        this.bus.logEvent({
          simTime,
          type: "command.rejected",
          layer: "info",
          entityType: "sales_order",
          entityId: oid,
          actorId: shipper.id,
          deviceId: shipper.deviceId,
          detail: `ship refused: SO #${oid} is ${so.status}, must be PACKED`,
        });
        continue;
      }
      so.status = SO_STATUS.SHIPPED;
      so.shippedAt = simTime;
      this.metrics.ordersShipped++;
      const cycle = Math.max(0, simTime - so.releasedAt);
      this.metrics.cycleTimeSum += cycle;
      this.metrics.cycleTimeCount++;
      if (simTime <= so.dueAt) this.metrics.ordersOnTime++;
      this.bus.logEvent({
        simTime,
        type: "ship.confirmed",
        layer: "info",
        entityType: "sales_order",
        entityId: oid,
        actorId: shipper.id,
        deviceId: shipper.deviceId,
        detail: `SO #${oid} SHIPPED via ${carrier} (cycle ${cycle.toFixed(0)}s)`,
      });
    }
  }

  // Compare SYSTEM stock vs TRUE physical stock -> Inventory Record Accuracy (IRA) KPIs.
  // recordAccuracyPct is the industry-standard IRA: share of SKU-location records (one per cell)
  // whose system quantity equals the physical quantity (DeHoratius & Raman 2008 measure it per
  // SKU record). locationAccuracyPct is coarser: a location (rack bay, ~18 SKU cells) counts as
  // accurate only if its summed quantity matches, so ~1% per-record drift already gives ~90% here.
  // Compare literature figures with recordAccuracyPct, not locationAccuracyPct.
  computeInventoryAccuracy() {
    let totalLocs = 0;
    let exactLocs = 0;
    let totalRecords = 0;
    let exactRecords = 0;
    let totalTrueUnits = 0;
    let totalAbsDrift = 0;
    let driftBins = 0;

    for (const cells of this.trueInventory.locations.values()) {
      totalLocs++;
      let locTrue = 0;
      let locSys = 0;
      for (const c of cells) {
        const sys = this.getSystemQty(c);
        totalRecords++;
        if (sys === c.qty) exactRecords++;
        locTrue += c.qty;
        locSys += sys;
        totalTrueUnits += c.qty;
        totalAbsDrift += Math.abs(sys - c.qty);
      }
      if (locTrue === locSys) exactLocs++;
      else driftBins++;
    }

    return {
      recordAccuracyPct: totalRecords > 0 ? +((100 * exactRecords) / totalRecords).toFixed(2) : 100,
      locationAccuracyPct: totalLocs > 0 ? +((100 * exactLocs) / totalLocs).toFixed(2) : 100,
      unitAccuracyPct: totalTrueUnits > 0 ? +(Math.max(0, 100 * (1 - totalAbsDrift / totalTrueUnits))).toFixed(2) : 100,
      driftBins,
      driftRecords: totalRecords - exactRecords,
      driftUnits: totalAbsDrift,
      totalLocations: totalLocs,
      totalRecords,
    };
  }

  openBackordersCount() {
    let n = 0;
    for (const bo of this.backorders.values()) {
      if (bo.status === SO_STATUS.WAITING_STOCK) n++;
    }
    return n;
  }

  // Narrow seam methods aligned with Phase 6B WmsAdapter (src/core/sim/wms/LocalWms.js / SentryWms.js)
  createWave(args) { return this.releaseWaveBatch(args); }
  nextTask(batchId) {
    const b = this.pickBatches.get(batchId);
    if (!b) return null;
    return b.taskIds.map((id) => this.pickTasks.get(id)).find((t) => t && t.status === TASK_STATUS.PENDING) || null;
  }
  confirmPick(actor, args) { return this.cmdConfirmPick(actor, args); }
  reportShort(actor, supervisor, args) { return this.cmdReportShort(actor, supervisor, args); }
  transfer(actor, args) { return this.cmdReplenishTransfer(actor, args); }
  receive(receiver, args) { return this.cmdReceivePo(receiver, args); }
  packVerify(packer, supervisor, args) { return this.cmdPackVerify(packer, supervisor, args); }
  packComplete(packer, supervisor, args) { return this.cmdPackVerify(packer, supervisor, args); }
  ship(shipper, args) { return this.cmdShipFulfill(shipper, args); }

  // Per-channel KPIs (omnichannel: inferred e-com parcel vs B2B store replenishment).
  computeChannelKpis(simTime = 0) {
    const hours = Math.max(1e-6, simTime / 3600);
    const make = () => ({ orders: 0, lines: 0, packedUnits: 0, shipped: 0, onTime: 0, cycleSum: 0 });
    const acc = { ecom: make(), b2b: make() };
    for (const so of this.salesOrders.values()) {
      const ch = so.channel === "ecom" ? acc.ecom : acc.b2b;
      ch.orders++;
      ch.lines += so.orderedQty;
      ch.packedUnits += so.packedQty;
      if (so.status === SO_STATUS.SHIPPED) {
        ch.shipped++;
        if (so.shippedAt <= so.dueAt) ch.onTime++;
        ch.cycleSum += Math.max(0, so.shippedAt - so.releasedAt);
      }
    }
    const fmt = (c) => ({
      orders: c.orders,
      lines: c.lines,
      shipped: c.shipped,
      onTimePct: c.shipped ? +((100 * c.onTime) / c.shipped).toFixed(1) : 100,
      orderCycleTimeAvg: c.shipped ? +(c.cycleSum / c.shipped).toFixed(1) : 0,
      packUnitsPerHour: +(c.packedUnits / hours).toFixed(1),
    });
    return { ecom: fmt(acc.ecom), b2b: fmt(acc.b2b) };
  }
}

module.exports = { InformationLayer, cellId };
