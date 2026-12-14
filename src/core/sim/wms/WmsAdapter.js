// WMS adapter contract. The simulator talks to a warehouse management system only through this
// interface, so the in-memory LocalWms and the HTTP SentryWms are interchangeable.
//
// Two layers:
// 1. CORE methods, named after the Sentry endpoints they model (waveCreate, pickConfirm, ...). They
//    take WMS-level arguments and return typed results. The parity test drives these.
// 2. SEAM methods with the exact names and argument shapes of the InformationLayer seam
//    (src/core/sim/InformationLayer.js: createWave, nextTask, confirmPick, reportShort, transfer,
//    receive, packVerify, packComplete, ship), plus completeBatch, cancelBatch, putaway and scan.
//    InformationLayer can delegate to `this.wms.<name>(...)` unchanged. The seam is implemented once,
//    here, on top of the core methods, so LocalWms and SentryWms behave the same.
//
// Contract for every method:
// - Never throws for a business outcome. Success: { ok: true, simTime, ...data }.
//   Failure: { ok: false, code, message, simTime, details? } with `code` from ERROR_CODES.
// - Every call carries simTime (core: trailing ctx = { simTime }; seam: args.simTime). The adapter
//   echoes and logs it; the backend's wall clock never reaches the sim.
// - LocalWms is synchronous (`synchronous === true`): results are plain objects, so the seam can be
//   called from the sim's synchronous tick. SentryWms returns Promises; its seam calls are queued per
//   lane (batch, bin, order) and return immediately with locally minted ids, so the sim never blocks.
//   `await adapter.drain()` waits for the backlog; seam results carry `done` (a Promise) when queued.
// - Identifiers at this boundary are the simulator's: bin = dataset location id or staging code,
//   sku = "REF|size", barcode = the item's UPC, orderId = mapping.orderKey(wave, order).
// - Statuses are the shared enums in src/core/sim/constants.js (Sentry WMS v1.37).

const { SO_STATUS, BATCH_STATUS, TASK_STATUS, PO_STATUS } = require("../constants");

/** @enum {string} */
const ERROR_CODES = Object.freeze({
  WRONG_ITEM: "WRONG_ITEM", // scanned barcode is not the task's item (Sentry 400, no state change)
  INSUFFICIENT_COVERAGE: "INSUFFICIENT_COVERAGE", // wave-create pre-flight (409); details.unpickable
  ALREADY_IN_BATCH: "ALREADY_IN_BATCH", // order sits in another picker's OPEN batch (409)
  PENDING_TASKS: "PENDING_TASKS", // complete-batch with PENDING tasks (400); same code as InformationLayer.completeBatch
  SILENT_SHORTFALL: "SILENT_SHORTFALL", // under-picked line without a SHORT marker (complete/pack/ship)
  OVER_PICK: "OVER_PICK",
  PARTIAL_CONFIRM: "PARTIAL_CONFIRM", // adapter guard: confirm below quantity_to_pick; use pickShort
  OVER_PACK: "OVER_PACK",
  ALREADY_VERIFIED: "ALREADY_VERIFIED",
  NOT_ON_ORDER: "NOT_ON_ORDER",
  UNVERIFIED_ITEMS: "UNVERIFIED_ITEMS",
  INSUFFICIENT_STOCK: "INSUFFICIENT_STOCK", // transfer / put-away source lacks on-hand
  OVER_RECEIPT: "OVER_RECEIPT",
  INVALID_STATE: "INVALID_STATE",
  NOT_FOUND: "NOT_FOUND",
  VALIDATION: "VALIDATION",
  UNAUTHORIZED: "UNAUTHORIZED",
  PASSWORD_CHANGE_REQUIRED: "PASSWORD_CHANGE_REQUIRED",
  RATE_LIMITED: "RATE_LIMITED",
  UNKNOWN_OUTCOME: "UNKNOWN_OUTCOME", // timeout/reset on a write: may have committed; reconcile
  NETWORK: "NETWORK",
  SERVER_ERROR: "SERVER_ERROR",
  NOT_IMPLEMENTED: "NOT_IMPLEMENTED",
});

const simTimeOf = (ctx) => (ctx && ctx.simTime !== undefined ? ctx.simTime : null);
function ok(ctx, data = {}) { return { ok: true, simTime: simTimeOf(ctx), ...data }; }
function fail(ctx, code, message, details) {
  const r = { ok: false, code, message, simTime: simTimeOf(ctx) };
  if (details !== undefined) r.details = details;
  return r;
}
const isThenable = (v) => v && typeof v.then === "function";
const then = (v, f) => (isThenable(v) ? v.then(f) : f(v));
// Run fns in order over values that may be Promises; stop at the first failed result.
function series(items, fn) {
  const out = [];
  const step = (i) => {
    if (i >= items.length) return out;
    return then(fn(items[i], i), (r) => {
      out.push(r);
      return r && r.ok === false ? out : step(i + 1);
    });
  };
  return step(0);
}

/**
 * @typedef {{simTime?: number}} Ctx
 * @typedef {{id: string, binType: "Pickable"|"PickableStaging"|"Staging", zone: string, zoneType?: string,
 *            level?: number, aisle?: string, row?: number, pickSequence: number}} WmsLocation
 * @typedef {{sku: string, upc: string, name?: string}} WmsSku
 * @typedef {{orderId: string, soNumber?: string, lines: {sku: string, qty: number}[]}} WmsOrder
 * @typedef {{bin: string, sku: string, qty: number}} StockRow
 * @typedef {{taskId: string, batchId: string, sku: string, barcode: string, bin: string, qty: number,
 *            qtyPicked: number, pickSequence: number, status: string, orders?: {orderId, qty}[]}} PickTask
 * @typedef {{bin: string, sku: string, onHand: number, allocated: number, available: number}} InventoryRow
 */
class WmsAdapter {
  constructor() {
    this.synchronous = false;
    this.backend = "abstract";
    this._seam = { batch: 0, unit: 0, po: 0, units: new Map(), batches: new Map(), soMap: new Map(), lanes: new Map(), divergences: [] };
    this._upc = new Map(); // sku -> upc (filled by seed)
  }

  // ---------------------------------------------------------------- core (implemented by backends)
  /** Login / open. */ connect(ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "connect"); }
  /** Health, counters, request backlog. */ status(ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "status"); }
  /** Master data + synthetic opening stock. Orders are registered, not created, until releaseOrders.
   *  @param {{locations: WmsLocation[], skus: WmsSku[], orders?: WmsOrder[], initialStock?: StockRow[]}} data */
  seed(data, ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "seed"); }
  /** Create registered orders (ids) or inline orders ({orderId, lines}) as OPEN SOs. Sentry has no
   *  release step: this is the ERP drop (SO import). @returns {{released, already, unknown}} */
  releaseOrders(orders, ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "releaseOrders"); }
  /** Sentry wave-create for one picker. Cancels the picker's own OPEN batches first (no-resume).
   *  ctx.excludeOrderIds = exclude_so_ids retry. @returns {{batchId, tasks: PickTask[], cancelledBatches}} */
  waveCreate(orderIds, pickerId, ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "waveCreate"); }
  /** All tasks, sorted by (pickSequence, bin, sku). @returns {{status, tasks}} */
  batchTasks(batchId, ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "batchTasks"); }
  /** Lowest (pickSequence, bin, sku) PENDING task, or {task: null, done: true}. */
  taskNext(batchId, ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "taskNext"); }
  /** Full confirm with a scan. Wrong barcode -> WRONG_ITEM, nothing changes. */
  pickConfirm(task, scannedBarcode, qty, ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "pickConfirm"); }
  /** Short: on-hand drops only by qtyFound; the rest stays as phantom stock. @returns {{shortage}} */
  pickShort(task, qtyFound, ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "pickShort"); }
  /** No PENDING task, no silent shortfall -> batch COMPLETED, orders PICKED. */
  batchComplete(batchId, ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "batchComplete"); }
  /** Full revert: picked units back to their bins, reservations released. */
  batchCancel(batchId, ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "batchCancel"); }
  /** Bin move. kind "replenishment" | "move" (Sentry /transfers/move) or "putaway" (/putaway/confirm). */
  transferMove(fromBin, toBin, sku, qty, kind, ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "transferMove"); }
  /** Staging -> storage. */
  putawayConfirm(sku, fromBin, toBin, qty, ctx = {}) { return this.transferMove(fromBin, toBin, sku, qty, "putaway", ctx); }
  /** Receive [{sku, qty, ordered?}] into a Staging bin; the PO is created on first use. @returns {{poStatus}} */
  poReceive(poId, lines, stagingBin, ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "poReceive"); }
  /** Pack scan. Needs PICKED. @returns {{lineComplete, allVerified}} */
  packVerifyScan(orderId, barcode, qty = 1, ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "packVerifyScan"); }
  /** All verified, no silent shortfall -> PACKED. */
  packCompleteOrder(orderId, ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "packCompleteOrder"); }
  /** Needs PACKED -> SHIPPED. Inventory does not change. @returns {{linesShipped, totalQuantity}} */
  shipFulfill(orderId, carrier, tracking, ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "shipFulfill"); }
  /** On-hand rows (on-hand > 0) filtered by bin or sku; null = all. @returns {{rows: InventoryRow[]}} */
  inventory(binOrSku = null, ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "inventory"); }
  /** Order status and lines. @returns {{status, lines: {sku, ordered, allocated, picked, packed}[]}} */
  order(orderId, ctx = {}) { return fail(ctx, ERROR_CODES.NOT_IMPLEMENTED, "order"); }
  /** Physical truth vs WMS on-hand per (bin, sku). */
  reconcile(trueStock, ctx = {}) { return then(this.inventory(null, ctx), (inv) => (inv.ok ? compareStock(inv.rows, trueStock, ctx) : inv)); }
  /** Wait for queued work (async backends). */
  drain() { const tails = [...this._seam.lanes.values()]; return this.synchronous ? undefined : Promise.all(tails).then(() => undefined); }

  // ---------------------------------------------------------------- seam (InformationLayer shapes)
  // All seam calls share ONE FIFO lane on async backends: the sim fires calls without awaiting, and
  // a pack must not overtake its batch's completion, nor a wave the replenishment it depends on.
  // (Sentry's ~5 req/s budget makes per-entity parallelism worth little.) `key` is kept for logs.
  _lane(key, fn) {
    if (this.synchronous) return fn();
    key = "seam";
    const lanes = this._seam.lanes;
    const p = (lanes.get(key) || Promise.resolve()).then(fn);
    const tail = p.catch(() => undefined);
    lanes.set(key, tail);
    tail.then(() => { if (lanes.get(key) === tail) lanes.delete(key); });
    return p;
  }
  _queued(syncPart, result) {
    if (this.synchronous) return result && result.ok === false ? { ...syncPart, ...result } : { ...syncPart, ...result, ok: true };
    return { ok: true, queued: true, ...syncPart, done: result };
  }
  _diverge(d) { this._seam.divergences.push(d); }
  /** Seam/WMS disagreements found so far (e.g. the sim picked from a bin the WMS did not assign). */
  divergences() { return this._seam.divergences.slice(); }
  /** WMS order id for an InformationLayer soId (latest wave it was released in). Customer orders
   *  recur across waves, so one soId can map to several WMS orders; see _resolveOrder. */
  wmsOrderId(soId) { const k = this._seam.soMap.get(String(soId)); return k ? k[k.length - 1] : String(soId); }

  // Oldest WMS order for this soId whose status is in `want` (falls back to the latest key).
  _resolveOrder(soId, want, ctx) {
    const keys = this._seam.soMap.get(String(soId)) || [String(soId)];
    if (keys.length === 1) return keys[0];
    const step = (i) => (i >= keys.length ? keys[keys.length - 1]
      : then(this.order(keys[i], ctx), (o) => (o.ok && want.includes(o.status) ? keys[i] : step(i + 1))));
    return step(0);
  }

  /** Supervisor releases a wave. Mints batch/task ids synchronously (one task per stop, qty 1, like
   *  InformationLayer), creates the SOs and a Sentry-style wave, then maps each stop onto the WMS task
   *  for the same (sku, bin); a different bin is recorded as a "bin_mismatch" divergence.
   *  @returns {{ok, batchId, stopTaskMap: Map<number,string>, wmsBatchId?, tasks?, done?}} */
  createWave({ waveId, orderIds = [], stops = [], actor = {}, simTime } = {}) {
    const S = this._seam;
    const ctx = { simTime };
    const batchId = "B-" + ++S.batch;
    const stopTaskMap = new Map();
    const unitIds = [];
    const linesByOrder = new Map();
    for (const o of orderIds) linesByOrder.set(this._orderKey(waveId, o), new Map());
    stops.forEach((s, i) => {
      const soId = String(s.orderId || "W" + waveId);
      const key = this._orderKey(waveId, soId);
      const ks = S.soMap.get(soId) || [];
      if (!ks.includes(key)) ks.push(key);
      S.soMap.set(soId, ks);
      const sku = s.cell ? s.cell.key : s.sku;
      const loc = s.loc ? s.loc.id : s.locId;
      if (!linesByOrder.has(key)) linesByOrder.set(key, new Map());
      const lines = linesByOrder.get(key);
      lines.set(sku, (lines.get(sku) || 0) + 1);
      const id = "T-" + ++S.unit;
      S.units.set(id, { id, batchId, soId, orderId: key, skuKey: sku, locId: loc, cellIndex: s.cell ? s.cell.index : null,
        qtyRequired: 1, qtyPicked: 0, status: TASK_STATUS.PENDING, sequence: i + 1, wmsTaskId: null });
      unitIds.push(id);
      stopTaskMap.set(i, id);
    });
    const orders = [...linesByOrder].filter(([, l]) => l.size).map(([orderId, l]) => ({ orderId, lines: [...l].map(([sku, qty]) => ({ sku, qty })) }));
    const batch = { id: batchId, waveId: String(waveId), actorId: actor.id, unitIds, wmsBatchId: null, wmsTasks: new Map(), status: BATCH_STATUS.OPEN };
    S.batches.set(batchId, batch);
    const result = this._lane(batchId, () => then(this.releaseOrders(orders, ctx), (rel) => {
      if (!rel.ok) return rel;
      return then(this.waveCreate(orders.map((o) => o.orderId), actor.id || "picker", ctx), (w) => {
        if (!w.ok) { batch.status = BATCH_STATUS.CANCELLED; return w; }
        batch.wmsBatchId = w.batchId;
        this._assignUnits(batch, w.tasks);
        return ok(ctx, { wmsBatchId: w.batchId, tasks: w.tasks });
      });
    }));
    return this._queued({ batchId, stopTaskMap }, result);
  }

  _orderKey(waveId, soId) { return `${waveId}/${soId}`; }

  _assignUnits(batch, tasks) {
    for (const t of tasks) batch.wmsTasks.set(t.taskId, { task: t, units: [], confirmed: 0, short: 0, flushed: false });
    for (const uid of batch.unitIds) {
      const u = this._seam.units.get(uid);
      const open = tasks.filter((t) => t.sku === u.skuKey && batch.wmsTasks.get(t.taskId).units.length < t.qty);
      const pick = open.find((t) => t.bin === u.locId) || open[0];
      if (!pick) { this._diverge({ type: "no_task", batchId: batch.id, unit: uid, sku: u.skuKey, bin: u.locId }); continue; }
      if (pick.bin !== u.locId) this._diverge({ type: "bin_mismatch", batchId: batch.id, unit: uid, sku: u.skuKey, simBin: u.locId, wmsBin: pick.bin });
      u.wmsTaskId = pick.taskId;
      u.wmsBin = pick.bin;
      batch.wmsTasks.get(pick.taskId).units.push(uid);
    }
  }

  /** First PENDING unit task of a batch in stop order (InformationLayer semantics), or null. */
  nextTask(batchId) {
    const b = this._seam.batches.get(batchId);
    if (!b) return null;
    return b.unitIds.map((id) => this._seam.units.get(id)).find((u) => u.status === TASK_STATUS.PENDING) || null;
  }

  /** Scan at the bin. A wrong barcode is sent to the WMS as a confirm and comes back WRONG_ITEM (400). */
  scan(actor, { taskId, barcode, simTime } = {}) {
    const ctx = { simTime };
    const u = this._seam.units.get(taskId);
    if (!u) return fail(ctx, ERROR_CODES.NOT_FOUND, "Unknown task " + taskId);
    const res = this._lane(u.batchId, () => {
      const slot = this._slot(u);
      if (!slot) return fail(ctx, ERROR_CODES.INVALID_STATE, "Task has no WMS pick task");
      if (barcode === slot.task.barcode) return ok(ctx, { scanned: barcode });
      return this.pickConfirm(slot.task, barcode, slot.task.qty, ctx);
    });
    return this._queued({ taskId }, res);
  }

  _slot(u) {
    const b = this._seam.batches.get(u.batchId);
    return b && u.wmsTaskId ? b.wmsTasks.get(u.wmsTaskId) : null;
  }

  // Send the WMS confirm/short once every unit mapped to that WMS task has been reported.
  _flush(slot, ctx, force = false) {
    if (slot.flushed) return ok(ctx, { flushed: false });
    const reported = slot.confirmed + slot.short;
    if (!force && reported < slot.task.qty) return ok(ctx, { flushed: false, waiting: slot.task.qty - reported });
    slot.flushed = true;
    if (slot.confirmed >= slot.task.qty) return this.pickConfirm(slot.task, slot.task.barcode, slot.task.qty, ctx);
    return this.pickShort(slot.task, slot.confirmed, ctx);
  }

  /** Confirm a unit task. args.barcode, when given, is checked by the WMS (wrong -> WRONG_ITEM). */
  confirmPick(actor, { taskId, qty = 1, simTime, barcode } = {}) {
    const ctx = { simTime };
    const u = this._seam.units.get(taskId);
    if (!u) return fail(ctx, ERROR_CODES.NOT_FOUND, "Unknown task " + taskId);
    const res = this._lane(u.batchId, () => {
      const slot = this._slot(u);
      if (!slot) return fail(ctx, ERROR_CODES.INVALID_STATE, "Task has no WMS pick task");
      if (u.status !== TASK_STATUS.PENDING) return fail(ctx, ERROR_CODES.INVALID_STATE, `Pick task is already ${u.status}`);
      if (barcode !== undefined && barcode !== slot.task.barcode) return this.pickConfirm(slot.task, barcode, slot.task.qty, ctx);
      u.status = TASK_STATUS.PICKED;
      u.qtyPicked = qty;
      slot.confirmed += qty;
      return this._flush(slot, ctx);
    });
    return this._queued({ taskId }, res);
  }

  /** Short a unit task with the units found (0 for a single-unit stop). */
  reportShort(actor, supervisor, { taskId, qtyFound = 0, simTime, skuKey, cell } = {}) {
    const ctx = { simTime };
    if (taskId === null || taskId === undefined) {
      // InformationLayer.recordWaveShortLine: a line with no pick task (unslotted / no face). Sentry's
      // wave pre-flight would refuse such an order; there is nothing to send, so record it.
      this._diverge({ type: "short_without_task", sku: skuKey || (cell && cell.key) || null, bin: cell && cell.loc ? cell.loc.id : null, simTime });
      return ok(ctx, { ignored: true, reason: "no WMS pick task" });
    }
    const u = this._seam.units.get(taskId);
    if (!u) return fail(ctx, ERROR_CODES.NOT_FOUND, "Unknown task " + taskId);
    const res = this._lane(u.batchId, () => {
      const slot = this._slot(u);
      if (!slot) return fail(ctx, ERROR_CODES.INVALID_STATE, "Task has no WMS pick task");
      if (u.status !== TASK_STATUS.PENDING) return fail(ctx, ERROR_CODES.INVALID_STATE, `Pick task is already ${u.status}`);
      u.status = TASK_STATUS.SHORT;
      u.qtyPicked = qtyFound;
      slot.confirmed += qtyFound;
      slot.short += u.qtyRequired - qtyFound;
      return this._flush(slot, ctx);
    });
    return this._queued({ taskId }, res);
  }

  /** Complete: unreported units count as not found (short), then Sentry complete-batch. */
  completeBatch(actor, batchId, simTime) {
    const ctx = { simTime };
    const b = this._seam.batches.get(batchId);
    if (!b) return fail(ctx, ERROR_CODES.NOT_FOUND, "Unknown batch " + batchId);
    const res = this._lane(batchId, () => {
      if (!b.wmsBatchId) return fail(ctx, ERROR_CODES.INVALID_STATE, "Wave was not created in the WMS");
      const slots = [...b.wmsTasks.values()].filter((s) => !s.flushed);
      return then(series(slots, (s) => this._flush(s, ctx, true)), (rs) => {
        const bad = rs.find((r) => r && r.ok === false);
        if (bad) return bad;
        return then(this.batchComplete(b.wmsBatchId, ctx), (r) => { if (r.ok) b.status = BATCH_STATUS.COMPLETED; return r; });
      });
    });
    return this._queued({ batchId }, res);
  }

  cancelBatch(actor, supervisor, batchId, returnedCells, simTime) {
    const ctx = { simTime };
    const b = this._seam.batches.get(batchId);
    if (!b) return fail(ctx, ERROR_CODES.NOT_FOUND, "Unknown batch " + batchId);
    const res = this._lane(batchId, () => {
      if (!b.wmsBatchId) return ok(ctx, { releasedTasks: 0 });
      return then(this.batchCancel(b.wmsBatchId, ctx), (r) => { if (r.ok) b.status = BATCH_STATUS.CANCELLED; return r; });
    });
    return this._queued({ batchId }, res);
  }

  /** Reserve -> face replenishment: one transfer per target cell (Sentry has no replenishment entity). */
  transfer(actor, { source, targetDeltas = [], simTime, kind = "replenishment" } = {}) {
    const ctx = { simTime };
    const moves = targetDeltas.filter((t) => t.pairs > 0);
    const res = this._lane("bin:" + source.loc.id, () => then(
      series(moves, (t) => this.transferMove(source.loc.id, t.target.loc.id, source.key, t.pairs, kind, ctx)),
      (rs) => rs.find((r) => r.ok === false) || ok(ctx, { moves: rs.length, pairs: moves.reduce((s, t) => s + t.pairs, 0) })));
    return this._queued({}, res);
  }

  /** Inbound truck. skuPairs [{skuKey, qty}] are the PO lines; varianceShort units are not delivered
   *  (taken from the last lines), giving a PARTIAL PO. */
  receive(receiver, { skuPairs = [], varianceShort = 0, simTime, poId, stagingBin = "STG-IN-01" } = {}) {
    const ctx = { simTime };
    const id = poId || "PO-SIM-" + ++this._seam.po;
    let missing = varianceShort;
    const lines = skuPairs.map((x) => ({ sku: x.skuKey || x.sku, ordered: x.qty, qty: x.qty })).reverse()
      .map((l) => { const cut = Math.min(missing, l.qty); missing -= cut; return { ...l, qty: l.qty - cut }; }).reverse()
      .filter((l) => l.qty > 0);
    // InformationLayer reads po.status; poStatus is the core name.
    const res = this._lane("po:" + id, () => then(this.poReceive(id, lines, stagingBin, ctx), (r) => (r.ok ? { ...r, status: r.poStatus } : r)));
    return this._queued({ id, poId: id }, res);
  }

  /** Staging -> storage cells. cellsAndAdds [{cell, add}]. */
  putaway(actor, { cellsAndAdds = [], simTime, stagingBin = "STG-IN-01" } = {}) {
    const ctx = { simTime };
    const moves = cellsAndAdds.filter((x) => x.add > 0);
    const res = this._lane("bin:" + stagingBin, () => then(
      series(moves, (x) => this.putawayConfirm(x.cell.key, stagingBin, x.cell.loc.id, x.add, ctx)),
      (rs) => rs.find((r) => r.ok === false) || ok(ctx, { moves: rs.length })));
    return this._queued({}, res);
  }

  /** Pack station: scan every picked-but-unverified unit, then pack complete (-> PACKED), which is what
   *  InformationLayer.packVerify means. args.complete === false only scans; args.barcodes overrides the
   *  scans so a packer mistake can be modelled. */
  packVerify(packer, supervisor, { soId, simTime, barcodes, complete = true } = {}) {
    if (complete && !barcodes) return this.packComplete(packer, supervisor, { soId, simTime });
    const ctx = { simTime };
    const res = this._lane("so:" + soId, () => then(this._resolveOrder(soId, [SO_STATUS.PICKED], ctx), (orderId) =>
      then(this._packScans(orderId, barcodes, ctx), (r) => (r.ok && complete ? this.packCompleteOrder(orderId, ctx) : { ...r, orderId }))));
    return this._queued({ soId }, res);
  }

  _packScans(orderId, barcodes, ctx) {
    if (barcodes) return then(series(barcodes, (bc) => this.packVerifyScan(orderId, bc, 1, ctx)), (rs) => rs.find((r) => r.ok === false) || ok(ctx, { scans: rs.length }));
    return then(this.order(orderId, ctx), (o) => {
      if (!o.ok) return o;
      if (o.status !== SO_STATUS.PICKED) return fail(ctx, ERROR_CODES.INVALID_STATE, `Order is not ready for packing. Current status: ${o.status}`);
      const todo = o.lines.filter((l) => l.picked > l.packed);
      return then(series(todo, (l) => this.packVerifyScan(orderId, this._upc.get(l.sku), l.picked - l.packed, ctx)),
        (rs) => rs.find((r) => r.ok === false) || ok(ctx, { scans: rs.length }));
    });
  }

  /** Verify what is left, then pack complete (-> PACKED). */
  packComplete(packer, supervisor, { soId, simTime } = {}) {
    const ctx = { simTime };
    const res = this._lane("so:" + soId, () => then(this._resolveOrder(soId, [SO_STATUS.PICKED], ctx), (orderId) => then(this.order(orderId, ctx), (o) => {
      if (!o.ok) return o;
      const pending = o.status === SO_STATUS.PICKED && o.lines.some((l) => l.picked > l.packed);
      return then(pending ? this._packScans(orderId, null, ctx) : ok(ctx), (v) => (v.ok ? then(this.packCompleteOrder(orderId, ctx), (r) => ({ ...r, orderId })) : v));
    })));
    return this._queued({ soId }, res);
  }

  /** Ship fulfil each order (PACKED -> SHIPPED). Tracking defaults to a deterministic sim number. */
  ship(shipper, { orderIds = [], carrier = "CARRIER-B", tracking, simTime } = {}) {
    const ctx = { simTime };
    const res = this._lane("ship", () => then(
      series(orderIds, (so) => then(this._resolveOrder(so, [SO_STATUS.PACKED], ctx),
        (id) => this.shipFulfill(id, carrier, tracking || "SIM-" + id.split("/").join("-"), ctx))),
      (rs) => ({ ...(rs.find((r) => r.ok === false) || ok(ctx)), results: rs })));
    return this._queued({ orderIds: orderIds.map(String) }, res);
  }
}

// Stock identity: one (bin, sku) pair as a Map key.
const stockKey = (bin, sku) => bin + "\u0000" + sku;
const splitStockKey = (k) => { const [bin, sku] = k.split("\u0000"); return { bin, sku }; };
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Stock rows -> Map stockKey -> qty (zero rows dropped).
function stockMap(rows) {
  const m = new Map();
  for (const r of rows || []) {
    const qty = r.qty !== undefined ? r.qty : r.onHand;
    if (!qty) continue;
    const k = stockKey(r.bin, r.sku);
    m.set(k, (m.get(k) || 0) + qty);
  }
  return m;
}

/** "phantom": WMS shows more than is physically there (e.g. after a short). "missing": the reverse. */
function compareStock(wmsRows, trueStock, ctx = {}) {
  const wms = stockMap(wmsRows);
  const actual = stockMap(trueStock);
  const keys = [...new Set([...wms.keys(), ...actual.keys()])].sort();
  const mismatches = [];
  let phantomUnits = 0, missingUnits = 0;
  for (const k of keys) {
    const w = wms.get(k) || 0, a = actual.get(k) || 0;
    if (w === a) continue;
    const { bin, sku } = splitStockKey(k);
    const delta = w - a;
    if (delta > 0) phantomUnits += delta; else missingUnits -= delta;
    mismatches.push({ bin, sku, wms: w, actual: a, delta, kind: delta > 0 ? "phantom" : "missing" });
  }
  return ok(ctx, { checked: keys.length, matched: keys.length - mismatches.length, mismatches, phantomUnits, missingUnits });
}

module.exports = { WmsAdapter, ERROR_CODES, ok, fail, then, series, isThenable, stockKey, splitStockKey, cmp, stockMap, compareStock, SO_STATUS, BATCH_STATUS, TASK_STATUS, PO_STATUS };
