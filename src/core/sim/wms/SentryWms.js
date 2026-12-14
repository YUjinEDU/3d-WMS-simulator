// HTTP client for Sentry WMS (https://github.com/hightower-systems/sentry-wms, Apache-2.0). We only
// call its REST API; no Sentry code is used. Request/response shapes come from Sentry's
// docs/api-reference.md and api/routes/*.py (v1.37).
//
// - Auth: POST /api/auth/login -> JWT, sent as "Authorization: Bearer". One Sentry user per picker
//   (config.pickers) because wave-create cancels the caller's own OPEN batches ("no-resume"); with a
//   single account, a second picker's wave would revert the first picker's batch.
// - RequestQueue: limited concurrency plus a request-rate cap (Sentry's default limit is
//   300/min per IP), FIFO dispatch, identical concurrent GETs coalesced, SO imports batched.
//   Seam calls are also serialised per lane (see WmsAdapter), so a sim at 10-60x never blocks
//   and never reorders a batch's confirms.
// - Retries: 5xx, 429 and connection refusals, with backoff and Retry-After. Sentry retries a
//   deadlock once server-side and then returns 500, so 409 is never retried here: Sentry's 409s
//   are business results (insufficient_coverage, already_in_batch). A timeout on a write is not
//   retried; it returns UNKNOWN_OUTCOME so the caller can reconcile.
// - Sim time stays in the adapter: Sentry stamps its own wall clock; each request is logged with
//   the simTime that caused it (requestLog).

const { WmsAdapter, ERROR_CODES: E, ok, fail, SO_STATUS, BATCH_STATUS, TASK_STATUS } = require("./WmsAdapter");
const { toSentrySku, fromSentrySku, soNumber } = require("./mapping");

const env = (k) => (typeof process !== "undefined" && process.env ? process.env[k] : undefined);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const IMPORT_CHUNK = 5000;
const PAGE = 1000;

class RequestQueue {
  constructor({ concurrency = 4, ratePerSec = 4, now, sleep } = {}) {
    this.concurrency = concurrency;
    this.interval = ratePerSec > 0 ? 1000 / ratePerSec : 0;
    this.now = now || (() => Date.now());
    this.sleep = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.queue = [];
    this.active = 0;
    this.nextSlot = 0;
    this.inflightGets = new Map();
    this.stats = { sent: 0, retried: 0, coalesced: 0, maxBacklog: 0 };
  }
  get backlog() { return this.queue.length + this.active; }
  /** fn: () => Promise. key (optional) coalesces identical concurrent reads. */
  push(fn, key) {
    if (key && this.inflightGets.has(key)) { this.stats.coalesced++; return this.inflightGets.get(key); }
    const p = new Promise((resolve, reject) => {
      this.queue.push({ fn, resolve, reject });
      this.stats.maxBacklog = Math.max(this.stats.maxBacklog, this.backlog);
      this._pump();
    });
    if (key) {
      this.inflightGets.set(key, p);
      const clear = () => this.inflightGets.delete(key);
      p.then(clear, clear);
    }
    return p;
  }
  async _pump() {
    while (this.active < this.concurrency && this.queue.length) {
      const job = this.queue.shift();
      this.active++;
      (async () => {
        try {
          await this.rateGate();
          job.resolve(await job.fn());
        } catch (e) { job.reject(e); } finally { this.active--; this._pump(); }
      })();
    }
  }
  /** Wait for the next rate slot (also used by retries). */
  async rateGate() {
    if (!this.interval) return;
    const t = this.now();
    const slot = Math.max(t, this.nextSlot);
    this.nextSlot = slot + this.interval;
    if (slot > t) await this.sleep(slot - t);
    this.stats.sent++;
  }
}

// Sentry error body -> typed code. Bodies are {error: "..."} except wave-create 409s (error_type) and
// pydantic 400s ({error: "validation_error", details}). Codes come from status + message prefix.
function mapError(status, body) {
  const msg = (body && (typeof body.error === "string" ? body.error : JSON.stringify(body))) || `HTTP ${status}`;
  const details = body && body.details ? { details: body.details } : undefined;
  if (status === 401) return [E.UNAUTHORIZED, msg];
  if (status === 403) return [msg === "password_change_required" ? E.PASSWORD_CHANGE_REQUIRED : E.UNAUTHORIZED, msg];
  if (status === 429) return [E.RATE_LIMITED, msg];
  if (status >= 500) return [E.SERVER_ERROR, msg];
  if (status === 409) {
    if (body && body.error_type === "insufficient_coverage") return [E.INSUFFICIENT_COVERAGE, msg];
    if (body && body.error_type === "already_in_batch") return [E.ALREADY_IN_BATCH, msg];
    return [E.INVALID_STATE, msg];
  }
  const rules = [
    [/^Wrong item scanned/, E.WRONG_ITEM],
    [/^Cannot pick \d+ - task only requires/, E.OVER_PICK],
    [/tasks still pending/, E.TASKS_PENDING],
    [/no short-close marker/, E.SILENT_SHORTFALL],
    [/^Over-pack/, E.OVER_PACK],
    [/already fully verified/, E.ALREADY_VERIFIED],
    [/^Item not found on this order/, E.NOT_ON_ORDER],
    [/not yet verified/, E.UNVERIFIED_ITEMS],
    [/^Insufficient inventory/, E.INSUFFICIENT_STOCK],
    [/^Over-receipt/, E.OVER_RECEIPT],
    [/already in active pick batch/, E.ALREADY_IN_BATCH],
    [/is already (PICKED|SHORT|SKIPPED|RELEASED)|status is|must be packed|not ready for|cannot receive|is closed/, E.INVALID_STATE],
    [/not found/i, E.NOT_FOUND],
  ];
  if (status === 404) return [E.NOT_FOUND, msg];
  if (body && body.error === "validation_error") return [E.VALIDATION, msg, details];
  for (const [re, code] of rules) if (re.test(msg)) return [code, msg];
  return [E.VALIDATION, msg];
}

class SentryWms extends WmsAdapter {
  /**
   * @param {{baseUrl?: string, username?: string, password?: string, token?: string, warehouseId?: number,
   *   warehouseCode?: string, pickers?: Object<string,{username, password}>, concurrency?: number,
   *   ratePerSec?: number, maxRetries?: number, retryBaseMs?: number, timeoutMs?: number,
   *   batchWindowMs?: number, fetch?: Function, sleep?: Function}} config
   * Env fallbacks: SENTRY_URL, SENTRY_USERNAME, SENTRY_PASSWORD, SENTRY_TOKEN, SENTRY_WAREHOUSE_ID,
   * SENTRY_WAREHOUSE_CODE, SENTRY_PICKERS (JSON {pickerId: {username, password}}).
   */
  constructor(config = {}) {
    super();
    this.backend = "sentry";
    let pickers = config.pickers;
    if (!pickers && env("SENTRY_PICKERS")) { try { pickers = JSON.parse(env("SENTRY_PICKERS")); } catch (e) { pickers = null; } }
    this.cfg = {
      baseUrl: (config.baseUrl || env("SENTRY_URL") || "http://localhost:5000").replace(/\/$/, ""),
      username: config.username || env("SENTRY_USERNAME"),
      password: config.password || env("SENTRY_PASSWORD"),
      token: config.token || env("SENTRY_TOKEN"),
      warehouseId: Number(config.warehouseId || env("SENTRY_WAREHOUSE_ID") || 1),
      warehouseCode: config.warehouseCode || env("SENTRY_WAREHOUSE_CODE") || null,
      pickers: pickers || {},
      maxRetries: config.maxRetries !== undefined ? config.maxRetries : 3,
      retryBaseMs: config.retryBaseMs !== undefined ? config.retryBaseMs : 250,
      timeoutMs: config.timeoutMs || 15000,
      batchWindowMs: config.batchWindowMs || 0,
    };
    this.fetch = config.fetch || (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
    this.q = new RequestQueue({ concurrency: config.concurrency || 4, ratePerSec: config.ratePerSec !== undefined ? config.ratePerSec : 4, sleep: config.sleep });
    this.sessions = new Map(); // username -> token
    this.ix = { items: new Map(), skuBySentry: new Map(), bins: new Map(), binById: new Map(), sos: new Map(), soByNumber: new Map(), pos: new Map(), zones: new Map() };
    this.batchPicker = new Map(); // batchId -> pickerId
    this.openBatches = new Map(); // pickerId -> Set(batchId)
    this.taskCache = new Map(); // taskId -> {qtyPicked, status}
    this.registered = new Map();
    this.requestLog = [];
    this._releaseBuf = null;
  }

  // ------------------------------------------------------------------ transport
  _account(pickerId) {
    const p = pickerId !== undefined && this.cfg.pickers[pickerId];
    return p ? p : { username: this.cfg.username, password: this.cfg.password, token: this.cfg.token };
  }

  async _login(acct, ctx) {
    if (acct.token && !acct.username) return ok(ctx, { token: acct.token });
    if (!acct.username || !acct.password) return fail(ctx, E.UNAUTHORIZED, "No Sentry credentials: set SENTRY_USERNAME/SENTRY_PASSWORD or pass a token");
    const r = await this._send("POST", "/api/auth/login", { username: acct.username, password: acct.password }, null, ctx, true);
    if (!r.ok) return r;
    this.sessions.set(acct.username, r.body.token);
    return ok(ctx, { token: r.body.token, user: r.body.user });
  }

  async _token(pickerId, ctx) {
    const acct = this._account(pickerId);
    const key = acct.username || "token";
    if (this.sessions.has(key)) return ok(ctx, { token: this.sessions.get(key) });
    if (acct.token && !acct.username) { this.sessions.set(key, acct.token); return ok(ctx, { token: acct.token }); }
    return this._login(acct, ctx);
  }

  /** Authenticated request through the queue. Returns {ok, status, body} or a typed failure. */
  async _req(method, path, body, ctx = {}, opts = {}) {
    let auth = await this._token(opts.picker, ctx);
    if (!auth.ok) return auth;
    let r = await this._send(method, path, body, auth.token, ctx, false, opts);
    if (!r.ok && r.code === E.UNAUTHORIZED && r.status === 401) { // expired JWT: log in again once
      const acct = this._account(opts.picker);
      this.sessions.delete(acct.username || "token");
      auth = await this._token(opts.picker, ctx);
      if (!auth.ok) return auth;
      r = await this._send(method, path, body, auth.token, ctx, false, opts);
    }
    return r;
  }

  _send(method, path, body, token, ctx, noQueueKey, opts = {}) {
    const run = () => this._attempt(method, path, body, token, ctx, opts);
    const key = method === "GET" && !noQueueKey ? "GET " + path + " " + (token || "") : null;
    return this.q.push(run, key);
  }

  async _attempt(method, path, body, token, ctx, opts) {
    if (!this.fetch) return fail(ctx, E.NETWORK, "fetch is not available");
    const write = method !== "GET";
    for (let attempt = 0; ; attempt++) {
      if (attempt > 0) await this.q.rateGate();
      const entry = { simTime: ctx.simTime !== undefined ? ctx.simTime : null, method, path, attempt };
      this.requestLog.push(entry);
      let res, json;
      const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = ac ? setTimeout(() => ac.abort(), this.cfg.timeoutMs) : null;
      try {
        res = await this.fetch(this.cfg.baseUrl + path, {
          method,
          headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
          body: body !== undefined && body !== null ? JSON.stringify(body) : undefined,
          signal: ac ? ac.signal : undefined,
        });
        const text = await res.text();
        try { json = text ? JSON.parse(text) : {}; } catch (e) { json = { error: text }; }
      } catch (e) {
        if (timer) clearTimeout(timer);
        const refused = /ECONNREFUSED|ENOTFOUND|EAI_AGAIN/.test(String((e && e.cause && e.cause.code) || e));
        entry.error = String((e && e.cause && e.cause.code) || e.name || e);
        if ((refused || !write) && attempt < this.cfg.maxRetries) { this.q.stats.retried++; await this._backoff(attempt); continue; }
        if (write && !refused) return fail(ctx, E.UNKNOWN_OUTCOME, `${method} ${path}: ${entry.error}; outcome unknown, reconcile`);
        return fail(ctx, E.NETWORK, `${method} ${path}: ${entry.error}`);
      }
      if (timer) clearTimeout(timer);
      entry.status = res.status;
      if (res.status >= 200 && res.status < 300) return { ok: true, status: res.status, body: json, attempts: attempt + 1, simTime: entry.simTime };
      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt < this.cfg.maxRetries) {
        this.q.stats.retried++;
        const ra = Number(res.headers && res.headers.get && res.headers.get("Retry-After"));
        await this._backoff(attempt, Number.isFinite(ra) && ra > 0 ? ra * 1000 : 0);
        continue;
      }
      const [code, message, details] = mapError(res.status, json);
      const r = fail(ctx, code, message, details || (json && json.error_type ? json : undefined));
      r.status = res.status;
      r.attempts = attempt + 1;
      return r;
    }
  }

  _backoff(attempt, min = 0) { return this.q.sleep(Math.max(min, this.cfg.retryBaseMs * 2 ** attempt)); }

  async _pages(path, key, ctx) {
    const out = [];
    for (let page = 1; ; page++) {
      const sep = path.includes("?") ? "&" : "?";
      const r = await this._req("GET", `${path}${sep}per_page=${PAGE}&page=${page}`, null, ctx);
      if (!r.ok) return r;
      out.push(...(r.body[key] || []));
      if (page >= (r.body.pages || 1)) return ok(ctx, { rows: out });
    }
  }

  async _import(entity, records, ctx) {
    let imported = 0;
    const errors = [];
    for (let i = 0; i < records.length; i += IMPORT_CHUNK) {
      const chunk = records.slice(i, i + IMPORT_CHUNK);
      const r = await this._req("POST", `/api/admin/import/${entity}`, { records: chunk, warehouse_id: this.cfg.warehouseId }, ctx);
      if (!r.ok) return r;
      imported += r.body.imported || 0;
      for (const e of r.body.errors || []) errors.push({ row: e.row + i, error: e.error });
    }
    return ok(ctx, { imported, errors });
  }

  // ------------------------------------------------------------------ indexes
  _sku(sentrySku) { return this.ix.skuBySentry.get(sentrySku) || fromSentrySku(sentrySku); }
  _orderOf(soNum) { return this.ix.soByNumber.get(soNum) || soNum; }

  async _loadIndex(ctx, which = ["items", "bins", "sos"]) {
    const W = this.cfg.warehouseId;
    if (which.includes("items")) {
      const r = await this._pages("/api/admin/items", "items", ctx);
      if (!r.ok) return r;
      for (const it of r.rows) {
        const key = this._sku(it.sku);
        this.ix.items.set(key, { itemId: it.item_id, upc: it.upc, sentrySku: it.sku });
        this.ix.skuBySentry.set(it.sku, key);
        if (it.upc) this._upc.set(key, it.upc);
      }
    }
    if (which.includes("bins")) {
      const r = await this._pages(`/api/admin/bins?warehouse_id=${W}`, "bins", ctx);
      if (!r.ok) return r;
      for (const b of r.rows) { this.ix.bins.set(b.bin_code, b.bin_id); this.ix.binById.set(b.bin_id, b.bin_code); }
    }
    if (which.includes("sos")) {
      const r = await this._pages(`/api/admin/sales-orders?warehouse_id=${W}`, "sales_orders", ctx);
      if (!r.ok) return r;
      for (const s of r.rows) this._indexSo(s.so_number, s.so_id);
    }
    return ok(ctx);
  }

  _indexSo(num, id) {
    const orderId = this.ix.soByNumber.get(num) || (/^SO-\d+-/.test(num) ? num.slice(3).replace("-", "/") : num);
    this.ix.sos.set(orderId, id);
    this.ix.soByNumber.set(num, orderId);
  }

  // ------------------------------------------------------------------ core
  async connect(ctx = {}) {
    const a = await this._token(undefined, ctx);
    if (!a.ok) return a;
    const me = await this._req("GET", "/api/auth/me", null, ctx);
    if (!me.ok) return me;
    const idx = await this._loadIndex(ctx);
    if (!idx.ok) return idx;
    return ok(ctx, { backend: "sentry", user: me.body.username, warehouseId: this.cfg.warehouseId, items: this.ix.items.size, bins: this.ix.bins.size, orders: this.ix.sos.size });
  }

  async status(ctx = {}) {
    return ok(ctx, { backend: "sentry", baseUrl: this.cfg.baseUrl, connected: this.sessions.size > 0, backlog: this.q.backlog,
      requests: this.requestLog.length, queue: { ...this.q.stats }, items: this.ix.items.size, bins: this.ix.bins.size, orders: this.ix.sos.size });
  }

  /** Builds and posts the import payloads (zones, bins, items, opening stock marked synthetic). */
  async seed({ locations = [], skus = [], orders = [], initialStock = [] } = {}, ctx = {}) {
    for (const o of orders) this.registered.set(o.orderId, o);
    for (const s of skus) this._upc.set(s.sku, s.upc);
    const P = buildImportPayloads({ locations, skus, initialStock }, { warehouseId: this.cfg.warehouseId, warehouseCode: this.cfg.warehouseCode });
    const zr = await this._pages(`/api/admin/zones?warehouse_id=${this.cfg.warehouseId}`, "zones", ctx);
    if (!zr.ok) return zr;
    const have = new Set(zr.rows.map((z) => z.zone_code));
    for (const z of P.zones) {
      if (have.has(z.zone_code)) continue;
      const r = await this._req("POST", "/api/admin/zones", z, ctx);
      if (!r.ok) return r;
    }
    // Sentry's bin import resolves `zone` by code across ALL warehouses (LIMIT 1), so pass zone_id.
    const zr2 = await this._pages(`/api/admin/zones?warehouse_id=${this.cfg.warehouseId}`, "zones", ctx);
    if (!zr2.ok) return zr2;
    const zoneId = new Map(zr2.rows.filter((z) => z.warehouse_id === undefined || z.warehouse_id === this.cfg.warehouseId).map((z) => [z.zone_code, z.zone_id]));
    for (const b of P.bins) b.zone_id = zoneId.get(b.zone);
    const idx0 = await this._loadIndex(ctx, ["items", "bins"]);
    if (!idx0.ok) return idx0;
    const bins = await this._import("bins", P.bins.filter((b) => !this.ix.bins.has(b.bin_code)), ctx);
    if (!bins.ok) return bins;
    const items = await this._import("items", P.items.filter((i) => !this.ix.items.has(fromSentrySku(i.sku))), ctx);
    if (!items.ok) return items;
    let stock = ok(ctx, { imported: 0, errors: [] });
    if (P.adjustments.length) {
      if (!this.cfg.warehouseCode) return fail(ctx, E.VALIDATION, "warehouseCode (SENTRY_WAREHOUSE_CODE) is required to import stock");
      stock = await this._import("inventory-adjustments", P.adjustments, ctx);
      if (!stock.ok) return stock;
    }
    const idx = await this._loadIndex(ctx);
    if (!idx.ok) return idx;
    const errors = [...bins.errors, ...items.errors, ...stock.errors];
    // items: seeded SKUs present (Sentry's item catalogue is global and may hold other items, e.g. demo data)
    return ok(ctx, { bins: this.ix.bins.size, items: skus.filter((s) => this.ix.items.has(s.sku)).length, orders: this.registered.size, stockRows: stock.imported, importErrors: errors });
  }

  /** SO import. Concurrent calls inside batchWindowMs share one import request. */
  releaseOrders(list = [], ctx = {}) {
    if (!this._releaseBuf) {
      const buf = { entries: [], waiters: [] };
      this._releaseBuf = buf;
      buf.done = new Promise((resolve) => setTimeout(() => { this._releaseBuf = null; resolve(this._flushRelease(buf.entries, ctx)); }, this.cfg.batchWindowMs));
    }
    const buf = this._releaseBuf;
    buf.entries.push(...list);
    const mine = list.map((e) => (typeof e === "string" ? e : e.orderId));
    return buf.done.then((r) => (r.ok ? ok(ctx, {
      released: r.released.filter((id) => mine.includes(id)),
      already: r.already.filter((id) => mine.includes(id)),
      unknown: r.unknown.filter((id) => mine.includes(id)),
    }) : r));
  }

  async _flushRelease(entries, ctx) {
    const released = [], already = [], unknown = [];
    const rows = [];
    const want = new Map();
    for (const e of entries) {
      const def = typeof e === "string" ? this.registered.get(e) : e;
      const id = typeof e === "string" ? e : e.orderId;
      if (!def) { unknown.push(id); continue; }
      this.registered.set(id, def);
      if (this.ix.sos.has(id) || want.has(id)) { already.push(id); continue; }
      const num = def.soNumber || soNumber(id);
      want.set(id, num);
      this.ix.soByNumber.set(num, id);
      for (const l of def.lines) rows.push({ so_number: num, sku: toSentrySku(l.sku), quantity: l.qty, warehouse_id: this.cfg.warehouseId, customer: "synthetic (simulator)" });
    }
    if (!rows.length) return ok(ctx, { released, already, unknown });
    const imp = await this._import("sales-orders", rows, ctx);
    if (!imp.ok) return imp;
    if (imp.errors.length) return fail(ctx, E.VALIDATION, "SO import rejected rows", { errors: imp.errors });
    const missing = new Set(want.values());
    for (let page = 1; missing.size; page++) {
      const r = await this._req("GET", `/api/admin/sales-orders?warehouse_id=${this.cfg.warehouseId}&status=OPEN&per_page=${PAGE}&page=${page}`, null, ctx);
      if (!r.ok) return r;
      for (const s of r.body.sales_orders || []) if (missing.delete(s.so_number)) this._indexSo(s.so_number, s.so_id);
      if (page >= (r.body.pages || 1)) break;
    }
    if (missing.size) return fail(ctx, E.NOT_FOUND, "Imported SOs not found", { missing: [...missing] });
    released.push(...want.keys());
    return ok(ctx, { released, already, unknown });
  }

  _view(t, batchId) {
    const c = this.taskCache.get(String(t.pick_task_id));
    return { taskId: String(t.pick_task_id), batchId: String(batchId), sku: this._sku(t.sku), barcode: t.upc, bin: t.bin_code,
      qty: t.quantity_to_pick, qtyPicked: c ? c.qtyPicked : 0, pickSequence: t.pick_sequence, status: t.status };
  }

  async batchTasks(batchId, ctx = {}) {
    const r = await this._req("GET", `/api/picking/batch/${batchId}`, null, ctx, { picker: this.batchPicker.get(String(batchId)) });
    if (!r.ok) return r;
    const tasks = r.body.tasks.map((t) => this._view(t, batchId)).sort((a, b) => a.pickSequence - b.pickSequence || cmp(a.bin, b.bin) || cmp(a.sku, b.sku) || Number(a.taskId) - Number(b.taskId));
    return ok(ctx, { batchId: String(batchId), status: r.body.status, tasks });
  }

  async waveCreate(orderIds, pickerId, ctx = {}) {
    const ids = [];
    for (const o of orderIds) {
      const id = this.ix.sos.get(o);
      if (!id) return fail(ctx, E.NOT_FOUND, `SO not found: ${o} (release it first)`);
      ids.push(id);
    }
    const exclude = (ctx.excludeOrderIds || []).map((o) => this.ix.sos.get(o)).filter(Boolean);
    const body = { so_ids: ids, warehouse_id: this.cfg.warehouseId };
    if (exclude.length) body.exclude_so_ids = exclude;
    const r = await this._req("POST", "/api/picking/wave-create", body, ctx, { picker: pickerId });
    if (!r.ok) {
      if (r.code === E.INSUFFICIENT_COVERAGE && r.details && r.details.unpickable) {
        r.details = { unpickable: r.details.unpickable.map((u) => ({ orderId: this._orderOf(u.so_number),
          lines: u.lines.map((l) => ({ sku: this._sku(l.sku), ordered: l.ordered, available: l.available })) })) };
      } else if (r.code === E.ALREADY_IN_BATCH && r.details) {
        r.details = { orderId: this._orderOf(r.details.so_number), batchId: String(r.details.batch_id) };
      }
      return r;
    }
    const batchId = String(r.body.batch_id);
    const prior = [...(this.openBatches.get(pickerId) || [])];
    this.openBatches.set(pickerId, new Set([batchId]));
    this.batchPicker.set(batchId, pickerId);
    const t = await this.batchTasks(batchId, ctx);
    if (!t.ok) return t;
    return ok(ctx, { batchId, tasks: t.tasks, cancelledBatches: prior });
  }

  async taskNext(batchId, ctx = {}) {
    // Sentry's /next orders by pick_sequence only (ties undefined), so the order is decided here.
    const b = await this.batchTasks(batchId, ctx);
    if (!b.ok) return b;
    const task = b.tasks.find((t) => t.status === TASK_STATUS.PENDING) || null;
    return ok(ctx, { task, done: !task, pickNumber: b.tasks.filter((t) => t.status !== TASK_STATUS.PENDING).length + 1, totalPicks: b.tasks.length });
  }

  async pickConfirm(task, scannedBarcode, qty, ctx = {}) {
    if (qty < task.qty && qty > 0) return fail(ctx, E.PARTIAL_CONFIRM, `Confirm ${qty} of ${task.qty}: use pickShort (Sentry would credit the SO lines in full)`);
    const r = await this._req("POST", "/api/picking/confirm", { pick_task_id: Number(task.taskId), scanned_barcode: scannedBarcode, quantity_picked: qty }, ctx, { picker: this.batchPicker.get(String(task.batchId)) });
    if (!r.ok) {
      // a retried confirm whose first attempt committed comes back "already PICKED": that is success
      if (r.attempts > 1 && /already PICKED/.test(r.message)) return ok(ctx, { task: { ...task, status: TASK_STATUS.PICKED, qtyPicked: qty }, recovered: true });
      return r;
    }
    this.taskCache.set(String(task.taskId), { qtyPicked: qty, status: TASK_STATUS.PICKED });
    return ok(ctx, { task: { ...task, status: TASK_STATUS.PICKED, qtyPicked: qty }, remainingTasks: r.body.remaining_tasks });
  }

  async pickShort(task, qtyFound, ctx = {}) {
    const r = await this._req("POST", "/api/picking/short", { pick_task_id: Number(task.taskId), quantity_available: qtyFound }, ctx, { picker: this.batchPicker.get(String(task.batchId)) });
    if (!r.ok) {
      if (r.attempts > 1 && /already SHORT/.test(r.message)) return ok(ctx, { task: { ...task, status: TASK_STATUS.SHORT, qtyPicked: qtyFound }, shortage: task.qty - qtyFound, recovered: true });
      return r;
    }
    this.taskCache.set(String(task.taskId), { qtyPicked: qtyFound, status: TASK_STATUS.SHORT });
    return ok(ctx, { task: { ...task, status: TASK_STATUS.SHORT, qtyPicked: qtyFound }, shortage: r.body.task.shortage });
  }

  async batchComplete(batchId, ctx = {}) {
    // Guard: Sentry's complete-batch does not check the batch status and would flip already
    // PACKED/SHIPPED orders back to PICKED on a repeat; refuse a non-OPEN batch here.
    const b = await this.batchTasks(batchId, ctx);
    if (!b.ok) return b;
    if (b.status !== BATCH_STATUS.OPEN && b.status !== BATCH_STATUS.IN_PROGRESS) return fail(ctx, E.INVALID_STATE, `Batch is ${b.status}`);
    const picker = this.batchPicker.get(String(batchId));
    const r = await this._req("POST", "/api/picking/complete-batch", { batch_id: Number(batchId) }, ctx, { picker });
    if (!r.ok) return r;
    if (this.openBatches.has(picker)) this.openBatches.get(picker).delete(String(batchId));
    const s = r.body.summary;
    return ok(ctx, { batchId: String(batchId), summary: { totalOrders: s.total_orders, totalItemsPicked: s.total_items_picked, totalShorts: s.total_shorts,
      orders: s.orders.map((o) => ({ orderId: this._orderOf(o.so_number), status: o.status })) } });
  }

  async batchCancel(batchId, ctx = {}) {
    const picker = this.batchPicker.get(String(batchId));
    const r = await this._req("POST", "/api/picking/cancel-batch", { batch_id: Number(batchId) }, ctx, { picker });
    if (!r.ok) return r;
    if (this.openBatches.has(picker)) this.openBatches.get(picker).delete(String(batchId));
    return ok(ctx, { releasedTasks: r.body.released_tasks });
  }

  _ids(sku, bins, ctx) {
    const item = this.ix.items.get(sku);
    if (!item) return [null, fail(ctx, E.NOT_FOUND, "Item not found")];
    const out = [item.itemId];
    for (const [b, label] of bins) {
      const id = this.ix.bins.get(b);
      if (!id) return [null, fail(ctx, E.NOT_FOUND, `${label} bin not found`)];
      out.push(id);
    }
    return [out, null];
  }

  async transferMove(fromBin, toBin, sku, qty, kind = "move", ctx = {}) {
    if (!(qty > 0)) return fail(ctx, E.VALIDATION, "quantity must be > 0");
    if (fromBin === toBin) return fail(ctx, E.VALIDATION, "from_bin_id and to_bin_id must be different");
    const [ids, err] = this._ids(sku, [[fromBin, "Source"], [toBin, "Destination"]], ctx);
    if (err) return err;
    const [itemId, from, to] = ids;
    if (kind === "putaway") {
      const r = await this._req("POST", "/api/putaway/confirm", { item_id: itemId, from_bin_id: from, to_bin_id: to, quantity: qty }, ctx);
      return r.ok ? ok(ctx, { kind, sku, fromBin, toBin, quantity: r.body.quantity, transferId: r.body.transfer_id }) : r;
    }
    const reason = `${kind === "replenishment" ? "REPLENISH" : "MOVE"} (simulator, simTime ${ctx.simTime !== undefined ? ctx.simTime : "-"})`;
    const r = await this._req("POST", "/api/transfers/move", { item_id: itemId, from_bin_id: from, to_bin_id: to, quantity: qty, reason }, ctx);
    if (!r.ok) return r;
    return ok(ctx, { kind, sku, fromBin, toBin, quantity: r.body.quantity_moved, fromRemaining: r.body.from_bin.remaining_quantity, toQuantity: r.body.to_bin.new_quantity, transferId: r.body.transfer_id });
  }

  async poReceive(poId, lines = [], stagingBin, ctx = {}) {
    const bin = this.ix.bins.get(stagingBin);
    if (!bin) return fail(ctx, E.NOT_FOUND, `Bin ${stagingBin} not found`);
    if (!this.ix.pos.has(poId)) {
      const bad = lines.find((l) => !this.ix.items.has(l.sku));
      if (bad) return fail(ctx, E.NOT_FOUND, `Item not found: ${bad.sku}`);
      const rows = lines.map((l) => ({ po_number: poId, sku: toSentrySku(l.sku), quantity: l.ordered !== undefined ? l.ordered : l.qty, warehouse_id: this.cfg.warehouseId, vendor: "synthetic (simulator)" }));
      const imp = await this._import("purchase-orders", rows, ctx);
      if (!imp.ok) return imp;
      const po = await this._req("GET", `/api/receiving/po/${encodeURIComponent(poId)}`, null, ctx);
      if (!po.ok) return po;
      this.ix.pos.set(poId, { poId: po.body.purchase_order.po_id });
    }
    const items = [];
    for (const l of lines) {
      if (!(l.qty > 0)) return fail(ctx, E.VALIDATION, "quantity must be > 0");
      items.push({ item_id: this.ix.items.get(l.sku).itemId, quantity: l.qty, bin_id: bin });
    }
    const r = await this._req("POST", "/api/receiving/receive", { po_id: this.ix.pos.get(poId).poId, items }, ctx);
    return r.ok ? ok(ctx, { poId, poStatus: r.body.po_status, receiptIds: r.body.receipt_ids }) : r;
  }

  _so(orderId, ctx) {
    const id = this.ix.sos.get(orderId);
    return id ? [id, null] : [null, fail(ctx, E.NOT_FOUND, "Order not found")];
  }

  async packVerifyScan(orderId, barcode, qty = 1, ctx = {}) {
    const [so, err] = this._so(orderId, ctx);
    if (err) return err;
    const r = await this._req("POST", "/api/packing/verify", { so_id: so, scanned_barcode: barcode, quantity: qty }, ctx);
    if (!r.ok) return r;
    return ok(ctx, { sku: this._sku(r.body.item.sku), lineComplete: r.body.item.line_complete, allVerified: r.body.order_progress.all_verified });
  }

  async packCompleteOrder(orderId, ctx = {}) {
    const [so, err] = this._so(orderId, ctx);
    if (err) return err;
    const r = await this._req("POST", "/api/packing/complete", { so_id: so }, ctx);
    return r.ok ? ok(ctx, { orderId, status: r.body.status, totalItems: r.body.total_items }) : r;
  }

  async shipFulfill(orderId, carrier, tracking, ctx = {}) {
    const [so, err] = this._so(orderId, ctx);
    if (err) return err;
    if (!carrier || !tracking) return fail(ctx, E.VALIDATION, "carrier and tracking_number are required");
    const r = await this._req("POST", "/api/shipping/fulfill", { so_id: so, tracking_number: tracking, carrier }, ctx);
    return r.ok ? ok(ctx, { orderId, status: SO_STATUS.SHIPPED, linesShipped: r.body.lines_shipped, totalQuantity: r.body.total_quantity, fulfillmentId: r.body.fulfillment_id }) : r;
  }

  async inventory(binOrSku = null, ctx = {}) {
    let path = `/api/admin/inventory?warehouse_id=${this.cfg.warehouseId}`;
    if (binOrSku !== null) {
      if (this.ix.bins.has(binOrSku)) path += `&bin_id=${this.ix.bins.get(binOrSku)}`;
      else if (this.ix.items.has(binOrSku)) path += `&item_id=${this.ix.items.get(binOrSku).itemId}`;
      else return ok(ctx, { rows: [] });
    }
    const r = await this._pages(path, "inventory", ctx);
    if (!r.ok) return r;
    const rows = r.rows.filter((x) => x.quantity_on_hand > 0)
      .map((x) => ({ bin: x.bin_code, sku: this._sku(x.sku), onHand: x.quantity_on_hand, allocated: x.quantity_allocated, available: x.quantity_on_hand - x.quantity_allocated }))
      .sort((a, b) => cmp(a.bin, b.bin) || cmp(a.sku, b.sku));
    return ok(ctx, { rows });
  }

  async order(orderId, ctx = {}) {
    const [so, err] = this._so(orderId, ctx);
    if (err) return err;
    const r = await this._req("GET", `/api/admin/sales-orders/${so}`, null, ctx);
    if (!r.ok) return r;
    return ok(ctx, { orderId, status: r.body.sales_order.status, lines: r.body.lines.map((l) => ({ sku: this._sku(l.sku), ordered: l.quantity_ordered,
      allocated: l.quantity_allocated, picked: l.quantity_picked, packed: l.quantity_packed })) });
  }

  /** Reconciliation: our true stock vs Sentry on-hand per bin; mismatches typed phantom / missing. */
  async reconcile(trueStock, ctx = {}) { return super.reconcile(trueStock, ctx); }

  drain() { return super.drain(); }
}

/**
 * Sentry import payloads from adapter seed data. Pure; used by SentryWms.seed and scripts/sentry/seed_sentry.js.
 * Opening stock goes in as inventory-adjustments (APPROVED, reason CORRECTION in Sentry) with a memo
 * marking it synthetic.
 */
function buildImportPayloads({ locations = [], skus = [], initialStock = [] }, { warehouseId = 1, warehouseCode = null } = {}) {
  const zoneType = new Map();
  for (const l of locations) if (!zoneType.has(l.zone)) zoneType.set(l.zone, l.zoneType || (l.binType === "Staging" ? "STAGING" : "STORAGE"));
  const zones = [...zoneType].map(([code, type]) => ({ warehouse_id: warehouseId, zone_code: code,
    zone_name: code === "RSV" ? "Reserve (levels 3-4)" : code === "INB" ? "Inbound staging" : code === "PACK" ? "Pack staging" : `Aisle ${code} pick face (levels 1-2)`, zone_type: type }));
  const bins = locations.map((l) => ({ bin_code: l.id, bin_barcode: l.id, zone: l.zone, warehouse_id: warehouseId, bin_type: l.binType || "Pickable",
    aisle: l.aisle || null, row_num: l.row || null, level_num: l.level || null, pick_sequence: l.pickSequence || 0, putaway_sequence: l.pickSequence || 0,
    description: l.reserve ? "reserve location (Sentry has no reserve bin type)" : null }));
  const items = skus.map((s) => ({ sku: toSentrySku(s.sku), item_name: s.name || s.sku, upc: s.upc, category: "footwear" }));
  const adjustments = initialStock.filter((r) => r.qty > 0).map((r) => ({ sku: toSentrySku(r.sku), warehouse: warehouseCode, bin: r.bin, qty: r.qty,
    memo: "SYNTHETIC opening stock from the 3D warehouse simulator (inventory.js seed 9173); not real inventory" }));
  return { zones, bins, items, adjustments };
}

module.exports = { SentryWms, RequestQueue, mapError, buildImportPayloads };
