// In-memory WMS that follows Sentry WMS v1.37 rules (docs/wms-process-reference.md). Pure and
// deterministic: no clock, no randomness. Synchronous, so the sim can call the seam from its tick.
// Rules modelled (Sentry source: api/services/picking_service.py, routes/packing.py, shipping.py,
// transfers.py, receiving.py), written from reading that code, not copied:
// - wave-create: cancels the picker's own OPEN batches first (no-resume), validates SOs, runs the
//   coverage pre-flight over Pickable/PickableStaging bins by pick_sequence and rolls everything back
//   with INSUFFICIENT_COVERAGE; one task per (item, bin) with a per-order breakdown.
// - confirm: over-pick and wrong barcode are refused with no state change; on-hand and allocated drop
//   at once. short: on-hand drops only by the units found (phantom stock), allocated by the full task.
// - complete/pack/ship: the silent-shortfall guard; ship needs PACKED (require_packing default on).
// - transfer checks on-hand only (allocated stock can be moved, as in Sentry).
// - cancel: full revert, including Sentry's quirk of unwinding only the task's first SO line.

const { WmsAdapter, ERROR_CODES: E, ok, fail, SO_STATUS, BATCH_STATUS, TASK_STATUS, PO_STATUS } = require("./WmsAdapter");

const PICKABLE = new Set(["Pickable", "PickableStaging"]);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const taskOrder = (a, b) => a.pickSequence - b.pickSequence || cmp(a.bin, b.bin) || cmp(a.sku, b.sku) || a.n - b.n;

class LocalWms extends WmsAdapter {
  constructor(options = {}) {
    super();
    this.synchronous = true;
    this.backend = "local";
    this.settings = { requirePacking: options.requirePacking !== false, allowOverReceipt: !!options.allowOverReceipt };
    this._reset();
  }

  _reset() {
    this.bins = new Map();
    this.items = new Map();
    this.byUpc = new Map();
    this.inv = new Map(); // "bin\0sku" -> {bin, sku, onHand, allocated, touch}
    this.registered = new Map();
    this.orders = new Map();
    this.batches = new Map();
    this.tasks = new Map();
    this.pos = new Map();
    this.log = [];
    this.seq = { so: 0, line: 0, batch: 0, task: 0, touch: 0 };
  }

  _log(ctx, op, data) { this.log.push({ simTime: ctx && ctx.simTime !== undefined ? ctx.simTime : null, op, ...data }); }
  _row(bin, sku, create = false) {
    const k = bin + "\u0000" + sku;
    let r = this.inv.get(k);
    if (!r && create) { r = { bin, sku, onHand: 0, allocated: 0, touch: 0 }; this.inv.set(k, r); }
    return r;
  }
  _touch(r) { r.touch = ++this.seq.touch; }
  _add(bin, sku, qty) { const r = this._row(bin, sku, true); r.onHand += qty; this._touch(r); return r.onHand; }

  connect(ctx = {}) { return ok(ctx, { backend: "local" }); }

  status(ctx = {}) {
    let units = 0;
    for (const r of this.inv.values()) units += r.onHand;
    return ok(ctx, { backend: "local", connected: true, bins: this.bins.size, items: this.items.size, orders: this.orders.size,
      batches: this.batches.size, onHandUnits: units, backlog: 0 });
  }

  seed({ locations = [], skus = [], orders = [], initialStock = [] } = {}, ctx = {}) {
    for (const l of locations) {
      if (!this.bins.has(l.id)) this.bins.set(l.id, { id: l.id, binType: l.binType || "Pickable", zone: l.zone, level: l.level, pickSequence: l.pickSequence || 0 });
    }
    for (const s of skus) {
      if (this.items.has(s.sku)) continue;
      if (s.upc && this.byUpc.has(s.upc)) return fail(ctx, E.VALIDATION, `Duplicate UPC: ${s.upc}`);
      this.items.set(s.sku, { sku: s.sku, upc: s.upc, name: s.name });
      this.byUpc.set(s.upc, s.sku);
      this._upc.set(s.sku, s.upc);
    }
    for (const o of orders) if (!this.registered.has(o.orderId)) this.registered.set(o.orderId, o);
    let stockRows = 0;
    for (const r of initialStock) {
      if (!r.qty) continue;
      if (!this.bins.has(r.bin) || !this.items.has(r.sku)) return fail(ctx, E.NOT_FOUND, `Unknown bin/sku ${r.bin} ${r.sku}`);
      this._add(r.bin, r.sku, r.qty);
      stockRows++;
    }
    this._log(ctx, "seed", { bins: this.bins.size, items: this.items.size, stockRows, synthetic: true });
    return ok(ctx, { bins: this.bins.size, items: this.items.size, orders: this.registered.size, stockRows });
  }

  releaseOrders(list = [], ctx = {}) {
    const released = [], already = [], unknown = [];
    for (const entry of list) {
      const def = typeof entry === "string" ? this.registered.get(entry) : entry;
      const id = typeof entry === "string" ? entry : entry.orderId;
      if (!def) { unknown.push(id); continue; }
      if (!this.registered.has(id)) this.registered.set(id, def);
      if (this.orders.has(id)) { already.push(id); continue; }
      const bad = def.lines.find((l) => !this.items.has(l.sku) || !(l.qty > 0));
      if (bad) return fail(ctx, E.VALIDATION, `Item not found or bad quantity: ${bad.sku}`, { orderId: id });
      this.orders.set(id, {
        orderId: id, soId: ++this.seq.so, status: SO_STATUS.OPEN,
        lines: def.lines.map((l) => ({ lineId: ++this.seq.line, sku: l.sku, ordered: l.qty, allocated: 0, picked: 0, packed: 0 })),
      });
      released.push(id);
    }
    this._log(ctx, "release", { released: released.length });
    return ok(ctx, { released, already, unknown });
  }

  _activeBatchOf(orderId) {
    for (const b of this.batches.values()) if (b.status === BATCH_STATUS.OPEN && b.orderIds.includes(orderId)) return b;
    return null;
  }

  _snapshot() {
    const clone = (m) => new Map([...m].map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]));
    return { inv: clone(this.inv), orders: clone(this.orders), batches: clone(this.batches), tasks: clone(this.tasks), seq: { ...this.seq } };
  }
  _restore(s) { Object.assign(this, { inv: s.inv, orders: s.orders, batches: s.batches, tasks: s.tasks, seq: s.seq }); }

  waveCreate(orderIds, pickerId, ctx = {}) {
    if (new Set(orderIds).size !== orderIds.length) return fail(ctx, E.VALIDATION, "Duplicate SO IDs in request");
    const exclude = new Set(ctx.excludeOrderIds || []);
    const ids = orderIds.filter((o) => !exclude.has(o));
    if (!ids.length) return fail(ctx, E.VALIDATION, "No sales orders to pick (all excluded or empty input)");
    const prior = [...this.batches.values()].filter((b) => b.picker === pickerId && b.status === BATCH_STATUS.OPEN);
    const snap = prior.length ? this._snapshot() : null;
    const rollback = (r) => { if (snap) this._restore(snap); return r; };
    for (const b of prior) this._revert(b, ctx);

    const sos = [];
    for (const id of ids) {
      const so = this.orders.get(id);
      if (!so) return rollback(fail(ctx, E.NOT_FOUND, `SO not found: ${id}`));
      if (so.status !== SO_STATUS.OPEN) return rollback(fail(ctx, E.INVALID_STATE, `SO ${id} status is ${so.status}, must be OPEN`));
      const active = this._activeBatchOf(id);
      if (active) return rollback(fail(ctx, E.ALREADY_IN_BATCH, `SO ${id} already in active pick batch ${active.batchId}`, { orderId: id, batchId: active.batchId }));
      if (!so.lines.length) return rollback(fail(ctx, E.VALIDATION, `SO ${id} has no items`));
      sos.push(so);
    }
    const lineMap = new Map();
    for (const so of sos) for (const l of so.lines) {
      const needed = l.ordered - l.allocated;
      if (needed <= 0) continue;
      if (!lineMap.has(l.sku)) lineMap.set(l.sku, []);
      lineMap.get(l.sku).push({ orderId: so.orderId, soId: so.soId, line: l, needed });
    }
    // coverage pre-flight
    const rowsBySku = new Map();
    const unpickable = new Map();
    for (const [sku, contribs] of lineMap) {
      const rows = [...this.inv.values()]
        .filter((r) => r.sku === sku && r.onHand - r.allocated > 0 && PICKABLE.has(this.bins.get(r.bin).binType))
        .sort((a, b) => this.bins.get(a.bin).pickSequence - this.bins.get(b.bin).pickSequence || a.touch - b.touch);
      rowsBySku.set(sku, rows);
      const total = rows.reduce((s, r) => s + r.onHand - r.allocated, 0);
      let cum = 0;
      for (const c of [...contribs].sort((a, b) => a.soId - b.soId || a.line.lineId - b.line.lineId)) {
        if (cum + c.needed <= total) { cum += c.needed; continue; }
        if (!unpickable.has(c.soId)) unpickable.set(c.soId, { orderId: c.orderId, lines: [] });
        unpickable.get(c.soId).lines.push({ sku, ordered: c.needed, available: Math.max(0, total - cum) });
      }
    }
    if (unpickable.size) {
      const list = [...unpickable.values()];
      return rollback(fail(ctx, E.INSUFFICIENT_COVERAGE, `${list.length} sales order(s) cannot be fully picked from current inventory`, { unpickable: list }));
    }
    const batchId = String(++this.seq.batch);
    const batch = { batchId, picker: pickerId, status: BATCH_STATUS.OPEN, orderIds: sos.map((s) => s.orderId), taskIds: [] };
    this.batches.set(batchId, batch);
    for (const [sku, contribs] of lineMap) {
      let remaining = contribs.reduce((s, c) => s + c.needed, 0);
      for (const r of rowsBySku.get(sku)) {
        if (remaining <= 0) break;
        const take = Math.min(remaining, r.onHand - r.allocated);
        r.allocated += take;
        const taskId = String(++this.seq.task);
        const task = { taskId, n: this.seq.task, batchId, sku, bin: r.bin, qty: take, qtyPicked: 0, status: TASK_STATUS.PENDING,
          pickSequence: this.bins.get(r.bin).pickSequence, firstLineId: contribs[0].line.lineId, firstOrderId: contribs[0].orderId, breakdown: [] };
        let left = take;
        for (const c of contribs) {
          if (left <= 0) break;
          const a = Math.min(left, c.needed);
          if (a <= 0) continue;
          task.breakdown.push({ orderId: c.orderId, lineId: c.line.lineId, qty: a, picked: 0, short: 0 });
          c.line.allocated += a;
          c.needed -= a;
          left -= a;
        }
        this.tasks.set(taskId, task);
        batch.taskIds.push(taskId);
        remaining -= take;
      }
    }
    this._log(ctx, "wave_create", { batchId, picker: pickerId, orders: sos.length, tasks: batch.taskIds.length, cancelled: prior.map((b) => b.batchId) });
    return ok(ctx, { batchId, tasks: this._tasks(batch), cancelledBatches: prior.map((b) => b.batchId) });
  }

  _view(t) {
    return { taskId: t.taskId, batchId: t.batchId, sku: t.sku, barcode: this.items.get(t.sku).upc, bin: t.bin, qty: t.qty,
      qtyPicked: t.qtyPicked, pickSequence: t.pickSequence, status: t.status, orders: t.breakdown.map((b) => ({ orderId: b.orderId, qty: b.qty })) };
  }
  _tasks(batch) { return batch.taskIds.map((id) => this.tasks.get(id)).sort(taskOrder).map((t) => this._view(t)); }

  batchTasks(batchId, ctx = {}) {
    const b = this.batches.get(String(batchId));
    if (!b) return fail(ctx, E.NOT_FOUND, "Batch not found");
    return ok(ctx, { batchId: b.batchId, status: b.status, tasks: this._tasks(b) });
  }

  taskNext(batchId, ctx = {}) {
    const b = this.batches.get(String(batchId));
    if (!b) return fail(ctx, E.NOT_FOUND, "Batch not found");
    const all = this._tasks(b);
    const task = all.find((t) => t.status === TASK_STATUS.PENDING) || null;
    return ok(ctx, { task, done: !task, pickNumber: all.filter((t) => t.status !== TASK_STATUS.PENDING).length + 1, totalPicks: all.length });
  }

  _pending(task, ctx) {
    const t = this.tasks.get(String(task && task.taskId !== undefined ? task.taskId : task));
    if (!t) return [null, fail(ctx, E.NOT_FOUND, "Pick task not found")];
    if (t.status !== TASK_STATUS.PENDING) return [null, fail(ctx, E.INVALID_STATE, `Pick task is already ${t.status}`)];
    return [t, null];
  }

  pickConfirm(task, scannedBarcode, qty, ctx = {}) {
    const [t, err] = this._pending(task, ctx);
    if (err) return err;
    if (!(qty > 0)) return fail(ctx, E.VALIDATION, "quantity_picked must be > 0");
    if (qty > t.qty) return fail(ctx, E.OVER_PICK, `Cannot pick ${qty} - task only requires ${t.qty}`);
    if (qty < t.qty) return fail(ctx, E.PARTIAL_CONFIRM, `Confirm ${qty} of ${t.qty}: use pickShort (Sentry would credit the SO lines in full)`);
    if (scannedBarcode !== this.items.get(t.sku).upc) return fail(ctx, E.WRONG_ITEM, `Wrong item scanned. Expected SKU: ${t.sku}`);
    t.status = TASK_STATUS.PICKED;
    t.qtyPicked = qty;
    for (const b of t.breakdown) { b.picked = b.qty; this._line(b.orderId, b.lineId).picked += b.qty; }
    const r = this._row(t.bin, t.sku, true);
    r.onHand = Math.max(0, r.onHand - qty);
    r.allocated = Math.max(0, r.allocated - t.qty);
    this._touch(r);
    const remaining = this.batches.get(t.batchId).taskIds.filter((id) => this.tasks.get(id).status === TASK_STATUS.PENDING).length;
    this._log(ctx, "pick_confirm", { taskId: t.taskId, sku: t.sku, bin: t.bin, qty });
    return ok(ctx, { task: this._view(t), remainingTasks: remaining });
  }

  pickShort(task, qtyFound, ctx = {}) {
    const [t, err] = this._pending(task, ctx);
    if (err) return err;
    if (!(qtyFound >= 0)) return fail(ctx, E.VALIDATION, "quantity_available must be >= 0");
    if (qtyFound > t.qty) return fail(ctx, E.VALIDATION, `Available quantity ${qtyFound} exceeds task requirement ${t.qty} - use confirm instead`);
    t.status = TASK_STATUS.SHORT;
    t.qtyPicked = qtyFound;
    const r = this._row(t.bin, t.sku, true);
    r.onHand = Math.max(0, r.onHand - qtyFound); // phantom: the missing units stay on-hand
    r.allocated = Math.max(0, r.allocated - t.qty);
    this._touch(r);
    let give = qtyFound;
    for (const b of t.breakdown) {
      const g = Math.min(give, b.qty);
      b.picked = g;
      b.short = b.qty - g;
      if (g > 0) this._line(b.orderId, b.lineId).picked += g;
      give -= g;
    }
    this._log(ctx, "pick_short", { taskId: t.taskId, sku: t.sku, bin: t.bin, found: qtyFound, shortage: t.qty - qtyFound });
    return ok(ctx, { task: this._view(t), shortage: t.qty - qtyFound });
  }

  _line(orderId, lineId) { return this.orders.get(orderId).lines.find((l) => l.lineId === lineId); }

  _silentShort(order) {
    return order.lines.filter((l) => l.picked < l.ordered && ![...this.tasks.values()].some((t) =>
      (t.status === TASK_STATUS.SHORT && t.firstLineId === l.lineId) || t.breakdown.some((b) => b.lineId === l.lineId && b.short > 0)));
  }

  batchComplete(batchId, ctx = {}) {
    const b = this.batches.get(String(batchId));
    if (!b) return fail(ctx, E.NOT_FOUND, "Batch not found");
    // Adapter guard: Sentry does not check batch status here and would flip PACKED/SHIPPED orders
    // back to PICKED on a repeated call.
    if (b.status !== BATCH_STATUS.OPEN) return fail(ctx, E.INVALID_STATE, `Batch is ${b.status}`);
    const pending = b.taskIds.filter((id) => this.tasks.get(id).status === TASK_STATUS.PENDING).length;
    if (pending) return fail(ctx, E.TASKS_PENDING, `Cannot complete batch - ${pending} tasks still pending`);
    const silent = b.orderIds.flatMap((id) => this._silentShort(this.orders.get(id)).map((l) => ({ orderId: id, sku: l.sku, ordered: l.ordered, picked: l.picked })));
    if (silent.length) return fail(ctx, E.SILENT_SHORTFALL, "Cannot complete batch - lines under-picked with no short-close marker", { lines: silent });
    b.status = BATCH_STATUS.COMPLETED;
    for (const id of b.orderIds) this.orders.get(id).status = SO_STATUS.PICKED;
    const ts = b.taskIds.map((id) => this.tasks.get(id));
    this._log(ctx, "batch_complete", { batchId: b.batchId });
    return ok(ctx, { batchId: b.batchId, summary: {
      totalOrders: b.orderIds.length,
      totalItemsPicked: ts.reduce((s, t) => s + t.qtyPicked, 0),
      totalShorts: ts.filter((t) => t.status === TASK_STATUS.SHORT).length,
      orders: b.orderIds.map((orderId) => ({ orderId, status: SO_STATUS.PICKED })),
    } });
  }

  _revert(b, ctx) {
    let released = 0;
    for (const id of b.taskIds) {
      const t = this.tasks.get(id);
      if (t.status === TASK_STATUS.PENDING) {
        const r = this._row(t.bin, t.sku);
        if (r) { r.allocated = Math.max(0, r.allocated - t.qty); this._touch(r); }
        t.status = TASK_STATUS.SKIPPED;
      } else if (t.status === TASK_STATUS.PICKED || t.status === TASK_STATUS.SHORT) {
        if (t.qtyPicked > 0) this._add(t.bin, t.sku, t.qtyPicked);
        t.status = t.status === TASK_STATUS.PICKED ? TASK_STATUS.RELEASED : TASK_STATUS.SKIPPED;
      } else continue;
      // Sentry unwinds only the task's first contributing SO line (pick_tasks.so_line_id).
      const line = this._line(t.firstOrderId, t.firstLineId);
      line.picked = Math.max(0, line.picked - t.qtyPicked);
      line.allocated = Math.max(0, line.allocated - t.qty);
      released++;
    }
    b.status = BATCH_STATUS.CANCELLED;
    this._log(ctx, "batch_cancel", { batchId: b.batchId, released });
    return released;
  }

  batchCancel(batchId, ctx = {}) {
    const b = this.batches.get(String(batchId));
    if (!b) return fail(ctx, E.NOT_FOUND, "Batch not found");
    if (b.status !== BATCH_STATUS.OPEN) return ok(ctx, { releasedTasks: 0, noop: true });
    return ok(ctx, { releasedTasks: this._revert(b, ctx) });
  }

  transferMove(fromBin, toBin, sku, qty, kind = "move", ctx = {}) {
    if (!(qty > 0)) return fail(ctx, E.VALIDATION, "quantity must be > 0");
    if (fromBin === toBin) return fail(ctx, E.VALIDATION, "from_bin_id and to_bin_id must be different");
    if (!this.items.has(sku)) return fail(ctx, E.NOT_FOUND, "Item not found");
    if (!this.bins.has(fromBin)) return fail(ctx, E.NOT_FOUND, "Source bin not found");
    if (!this.bins.has(toBin)) return fail(ctx, E.NOT_FOUND, "Destination bin not found");
    const src = this._row(fromBin, sku);
    const have = src ? src.onHand : 0;
    if (have < qty) return fail(ctx, E.INSUFFICIENT_STOCK, `Insufficient inventory in source bin. Available: ${have}`);
    src.onHand -= qty; // allocated is not checked or moved, as in Sentry
    this._touch(src);
    const dest = this._add(toBin, sku, qty);
    this._log(ctx, kind === "putaway" ? "putaway" : "transfer", { kind, sku, fromBin, toBin, qty });
    return ok(ctx, { kind, sku, fromBin, toBin, quantity: qty, fromRemaining: src.onHand, toQuantity: dest });
  }

  poReceive(poId, lines = [], stagingBin, ctx = {}) {
    if (!this.bins.has(stagingBin)) return fail(ctx, E.NOT_FOUND, `Bin ${stagingBin} not found`);
    let po = this.pos.get(poId);
    if (!po) {
      const bad = lines.find((l) => !this.items.has(l.sku));
      if (bad) return fail(ctx, E.NOT_FOUND, `Item not found: ${bad.sku}`);
      po = { poId, status: PO_STATUS.OPEN, lines: [] };
      for (const l of lines) {
        const ex = po.lines.find((x) => x.sku === l.sku);
        if (ex) ex.ordered += l.ordered !== undefined ? l.ordered : l.qty;
        else po.lines.push({ sku: l.sku, ordered: l.ordered !== undefined ? l.ordered : l.qty, received: 0 });
      }
      this.pos.set(poId, po);
    }
    if (po.status !== PO_STATUS.OPEN && po.status !== PO_STATUS.PARTIAL) return fail(ctx, E.INVALID_STATE, `Purchase order status is ${po.status}, cannot receive`);
    for (const l of lines) {
      const pl = po.lines.find((x) => x.sku === l.sku);
      if (!pl) return fail(ctx, E.VALIDATION, `Item ${l.sku} is not on PO ${poId}`);
      if (!(l.qty > 0)) return fail(ctx, E.VALIDATION, "quantity must be > 0");
      if (l.qty > pl.ordered - pl.received && !this.settings.allowOverReceipt) {
        return fail(ctx, E.OVER_RECEIPT, `Over-receipt not allowed: requested ${l.qty} but only ${pl.ordered - pl.received} remaining`);
      }
    }
    for (const l of lines) {
      po.lines.find((x) => x.sku === l.sku).received += l.qty;
      this._add(stagingBin, l.sku, l.qty);
    }
    po.status = po.lines.every((x) => x.received >= x.ordered) ? PO_STATUS.RECEIVED : PO_STATUS.PARTIAL;
    this._log(ctx, "receive", { poId, units: lines.reduce((s, l) => s + l.qty, 0), status: po.status });
    return ok(ctx, { poId, poStatus: po.status });
  }

  _packable(orderId, ctx) {
    const o = this.orders.get(orderId);
    if (!o) return [null, fail(ctx, E.NOT_FOUND, "Order not found")];
    if (o.status !== SO_STATUS.PICKED) return [null, fail(ctx, E.INVALID_STATE, `Order is not ready for packing. Current status: ${o.status}`)];
    return [o, null];
  }

  packVerifyScan(orderId, barcode, qty = 1, ctx = {}) {
    const [o, err] = this._packable(orderId, ctx);
    if (err) return err;
    const sku = this.byUpc.get(barcode);
    const line = o.lines.find((l) => l.sku === sku && l.picked > l.packed);
    if (!line) {
      return o.lines.some((l) => l.sku === sku)
        ? fail(ctx, E.ALREADY_VERIFIED, "Item already fully verified on this order")
        : fail(ctx, E.NOT_ON_ORDER, "Item not found on this order");
    }
    if (qty > line.picked - line.packed) return fail(ctx, E.OVER_PACK, `Over-pack: only ${line.picked - line.packed} items remaining to verify`);
    line.packed += qty;
    const verified = o.lines.filter((l) => l.packed >= l.picked).length;
    return ok(ctx, { sku, lineComplete: line.packed >= line.picked, allVerified: verified === o.lines.length });
  }

  packCompleteOrder(orderId, ctx = {}) {
    const [o, err] = this._packable(orderId, ctx);
    if (err) return err;
    const unverified = o.lines.filter((l) => l.packed < l.picked).length;
    if (unverified) return fail(ctx, E.UNVERIFIED_ITEMS, `Cannot complete packing - ${unverified} items not yet verified`);
    const silent = this._silentShort(o);
    if (silent.length) return fail(ctx, E.SILENT_SHORTFALL, "Cannot complete packing - line under-picked with no short-close marker", { lines: silent.map((l) => ({ sku: l.sku, ordered: l.ordered, picked: l.picked })) });
    o.status = SO_STATUS.PACKED;
    this._log(ctx, "pack_complete", { orderId });
    return ok(ctx, { orderId, status: SO_STATUS.PACKED, totalItems: o.lines.reduce((s, l) => s + l.picked, 0) });
  }

  shipFulfill(orderId, carrier, tracking, ctx = {}) {
    const o = this.orders.get(orderId);
    if (!o) return fail(ctx, E.NOT_FOUND, "Order not found");
    if (!carrier || !tracking) return fail(ctx, E.VALIDATION, "carrier and tracking_number are required");
    const allowed = this.settings.requirePacking ? [SO_STATUS.PACKED] : [SO_STATUS.PICKED, SO_STATUS.PACKED];
    if (!allowed.includes(o.status)) return fail(ctx, E.INVALID_STATE, `Order must be packed before shipping. Current status: ${o.status}`);
    if (this._silentShort(o).length) return fail(ctx, E.SILENT_SHORTFALL, "Cannot ship - line under-picked with no short-close marker");
    o.status = SO_STATUS.SHIPPED;
    const shipped = o.lines.filter((l) => l.picked > 0);
    this._log(ctx, "ship", { orderId, carrier, tracking });
    return ok(ctx, { orderId, status: SO_STATUS.SHIPPED, linesShipped: shipped.length, totalQuantity: shipped.reduce((s, l) => s + l.picked, 0) });
  }

  inventory(binOrSku = null, ctx = {}) {
    const rows = [...this.inv.values()]
      .filter((r) => r.onHand > 0 && (binOrSku === null || r.bin === binOrSku || r.sku === binOrSku))
      .map((r) => ({ bin: r.bin, sku: r.sku, onHand: r.onHand, allocated: r.allocated, available: r.onHand - r.allocated }))
      .sort((a, b) => cmp(a.bin, b.bin) || cmp(a.sku, b.sku));
    return ok(ctx, { rows });
  }

  order(orderId, ctx = {}) {
    const o = this.orders.get(orderId);
    if (!o) return fail(ctx, E.NOT_FOUND, "Order not found");
    return ok(ctx, { orderId, status: o.status, lines: o.lines.map((l) => ({ sku: l.sku, ordered: l.ordered, allocated: l.allocated, picked: l.picked, packed: l.packed })) });
  }
}

module.exports = { LocalWms };
