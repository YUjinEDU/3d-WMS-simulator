// Minimal Express fake of the Sentry WMS v1.37 endpoints the simulator uses, for contract tests only.
// Written from Sentry's documented API and route behaviour (status codes, error strings, response keys);
// it does not share code with LocalWms, so parity between the two is a real cross-check. It is NOT
// Sentry: no Postgres locking, no events/outbox, no audit log, no rate limiter.
//
// Usage: node scripts/sentry/fake_sentry.js [port]   (users: admin / FAKE_SENTRY_PASSWORD or "fake-only")
// Test hook: POST /__fault {method, path, status, count, retryAfter} makes the next `count` matching
// requests fail with `status` (to exercise retries).

const express = require("express");

function createFakeSentry({ users = null, warehouse = { id: 1, code: "SIM", name: "Simulator DC" }, requirePacking = true } = {}) {
  const pw = (typeof process !== "undefined" && process.env.FAKE_SENTRY_PASSWORD) || "fake-only";
  const db = {
    users: users || [{ username: "admin", password: pw, role: "ADMIN" }],
    tokens: new Map(),
    zones: [], bins: [], items: [], inventory: [], sos: [], solines: [], batches: [], batchOrders: [], tasks: [], breakdown: [],
    pos: [], polines: [], seq: { zone: 0, bin: 0, item: 0, inv: 0, so: 0, sol: 0, batch: 0, task: 0, bd: 0, po: 0, pol: 0, tok: 0, touch: 0, xfer: 0, rcpt: 0, ful: 0 },
    faults: [], requests: [],
  };
  const app = express();
  app.use(express.json({ limit: "50mb" }));
  const err = (res, status, error, extra = {}) => res.status(status).json({ error, ...extra });
  const page = (req, rows, key) => {
    const per = Math.min(Number(req.query.per_page) || 50, 1000), p = Number(req.query.page) || 1;
    return { [key]: rows.slice((p - 1) * per, p * per), total: rows.length, page: p, per_page: per, pages: Math.max(1, Math.ceil(rows.length / per)) };
  };
  const touch = (inv) => { inv.updated_at = ++db.seq.touch; };
  const invRow = (item_id, bin_id) => db.inventory.find((r) => r.item_id === item_id && r.bin_id === bin_id);
  const addInv = (item_id, bin_id, qty) => {
    let r = invRow(item_id, bin_id);
    if (!r) { r = { inventory_id: ++db.seq.inv, item_id, bin_id, warehouse_id: warehouse.id, quantity_on_hand: 0, quantity_allocated: 0, updated_at: 0 }; db.inventory.push(r); }
    r.quantity_on_hand += qty;
    touch(r);
    return r.quantity_on_hand;
  };
  const item = (id) => db.items.find((i) => i.item_id === id);
  const bin = (id) => db.bins.find((b) => b.bin_id === id);
  const so = (id) => db.sos.find((s) => s.so_id === id);

  app.use((req, res, next) => {
    db.requests.push(`${req.method} ${req.path}`);
    const f = db.faults.find((x) => x.count > 0 && x.method === req.method && x.path === req.path);
    if (f) {
      f.count--;
      if (f.retryAfter) res.set("Retry-After", String(f.retryAfter));
      return err(res, f.status, f.status === 429 ? "rate limit exceeded" : "Internal Server Error");
    }
    next();
  });
  app.post("/__fault", (req, res) => { db.faults.push({ ...req.body }); res.json({ ok: true }); });
  app.get("/__requests", (req, res) => res.json({ requests: db.requests }));

  // ---- auth
  app.post("/api/auth/login", (req, res) => {
    const { username, password } = req.body || {};
    if (!username || !password) return err(res, 400, "validation_error", { details: [{ type: "missing", loc: ["username"], msg: "Field required" }] });
    const u = db.users.find((x) => x.username === username && x.password === password);
    if (!u) return err(res, 401, "Invalid username or password");
    const token = `fake.${++db.seq.tok}.${username}`;
    db.tokens.set(token, u);
    res.json({ token, user: { user_id: db.users.indexOf(u) + 1, username, role: u.role, warehouse_id: warehouse.id, warehouse_ids: [warehouse.id] } });
  });
  app.use("/api", (req, res, next) => {
    const h = req.get("Authorization") || "";
    const u = db.tokens.get(h.replace(/^Bearer /, ""));
    if (!u) return err(res, 401, "Authentication required");
    if (u.mustChange) return err(res, 403, "password_change_required");
    req.user = u;
    next();
  });
  app.get("/api/auth/me", (req, res) => res.json({ username: req.user.username, role: req.user.role, warehouse_id: warehouse.id, require_packing: requirePacking }));

  // ---- admin master data
  app.get("/api/admin/zones", (req, res) => res.json(page(req, db.zones.filter((z) => !req.query.warehouse_id || z.warehouse_id === Number(req.query.warehouse_id)), "zones")));
  app.post("/api/admin/zones", (req, res) => {
    const b = req.body || {};
    for (const f of ["warehouse_id", "zone_code", "zone_name", "zone_type"]) if (!b[f]) return err(res, 400, `Missing required field: ${f}`);
    if (db.zones.some((z) => z.warehouse_id === b.warehouse_id && z.zone_code === b.zone_code)) return err(res, 400, `Duplicate zone_code '${b.zone_code}' in warehouse ${b.warehouse_id}`);
    const z = { zone_id: ++db.seq.zone, warehouse_id: b.warehouse_id, zone_code: b.zone_code, zone_name: b.zone_name, zone_type: b.zone_type, is_active: true };
    db.zones.push(z);
    res.status(201).json(z);
  });
  app.get("/api/admin/items", (req, res) => res.json(page(req, db.items, "items")));
  app.get("/api/admin/bins", (req, res) => res.json(page(req, db.bins.filter((b) => !req.query.warehouse_id || b.warehouse_id === Number(req.query.warehouse_id))
    .map((b) => ({ ...b, zone_name: (db.zones.find((z) => z.zone_id === b.zone_id) || {}).zone_name })), "bins")));
  app.get("/api/admin/inventory", (req, res) => {
    const q = req.query;
    const rows = db.inventory.filter((r) => (!q.warehouse_id || r.warehouse_id === Number(q.warehouse_id)) && (!q.item_id || r.item_id === Number(q.item_id)) && (!q.bin_id || r.bin_id === Number(q.bin_id)))
      .map((r) => ({ inventory_id: r.inventory_id, item_id: r.item_id, sku: item(r.item_id).sku, bin_id: r.bin_id, bin_code: bin(r.bin_id).bin_code,
        quantity_on_hand: r.quantity_on_hand, quantity_allocated: r.quantity_allocated, quantity_available: r.quantity_on_hand - r.quantity_allocated, lot_number: null }));
    res.json(page(req, rows, "inventory"));
  });
  app.get("/api/admin/sales-orders", (req, res) => {
    const q = req.query;
    const rows = db.sos.filter((s) => (!q.warehouse_id || s.warehouse_id === Number(q.warehouse_id)) && (!q.status || s.status === q.status)
      && (!q.q || s.so_number.toLowerCase().includes(String(q.q).toLowerCase())));
    res.json(page(req, rows.map((s) => ({ so_id: s.so_id, so_number: s.so_number, status: s.status, warehouse_id: s.warehouse_id })), "sales_orders"));
  });
  app.get("/api/admin/sales-orders/:id", (req, res) => {
    const s = so(Number(req.params.id));
    if (!s) return err(res, 404, "Sales order not found");
    res.json({ sales_order: { so_id: s.so_id, so_number: s.so_number, status: s.status, warehouse_id: s.warehouse_id },
      lines: db.solines.filter((l) => l.so_id === s.so_id).map((l) => ({ so_line_id: l.so_line_id, sku: item(l.item_id).sku, upc: item(l.item_id).upc,
        quantity_ordered: l.quantity_ordered, quantity_allocated: l.quantity_allocated, quantity_picked: l.quantity_picked, quantity_packed: l.quantity_packed })) });
  });

  // ---- admin import (per-row skip errors, like Sentry)
  const importers = {
    items(r) {
      if (!r.sku) throw "sku: Field required";
      if (!(r.item_name || r.name)) throw "Missing required field: name";
      if (db.items.some((i) => i.sku === r.sku)) throw `Duplicate SKU: ${r.sku}`;
      if (r.upc && db.items.some((i) => i.upc === r.upc)) throw `Duplicate UPC: ${r.upc}`;
      db.items.push({ item_id: ++db.seq.item, sku: r.sku, item_name: r.item_name || r.name, upc: r.upc || null, category: r.category || null, barcode_aliases: [] });
    },
    bins(r) {
      // like Sentry: zone_id wins; a zone code is matched across all warehouses (first hit)
      const z = r.zone_id ? db.zones.find((x) => x.zone_id === r.zone_id) : db.zones.find((x) => x.zone_code.toLowerCase() === String(r.zone || "").toLowerCase());
      if (!z) throw r.zone ? `Zone '${r.zone}' not found. Create the zone first, then import bins.` : "Missing required field: zone (or zone_id)";
      const wid = r.warehouse_id || z.warehouse_id;
      if (db.bins.some((b) => b.warehouse_id === wid && b.bin_code === r.bin_code)) throw `Duplicate bin_code: ${r.bin_code}`;
      db.bins.push({ bin_id: ++db.seq.bin, zone_id: z.zone_id, warehouse_id: wid, bin_code: r.bin_code, bin_barcode: r.bin_barcode || r.bin_code, bin_type: r.bin_type || "Pickable",
        aisle: r.aisle || null, row_num: r.row_num || null, level_num: r.level_num || null, pick_sequence: r.pick_sequence || 0, putaway_sequence: r.putaway_sequence || 0, is_active: true });
    },
    "sales-orders"(r, wh) {
      const qty = r.quantity || r.quantity_ordered;
      if (!(qty > 0)) throw "quantity must be > 0";
      const wid = r.warehouse_id || wh;
      if (!wid) throw "Missing required field: warehouse_id";
      const it = db.items.find((i) => i.sku === r.sku);
      if (!it) throw `Item not found: ${r.sku}`;
      let s = db.sos.find((x) => x.so_number === r.so_number);
      if (!s) { s = { so_id: ++db.seq.so, so_number: r.so_number, warehouse_id: wid, status: "OPEN" }; db.sos.push(s); }
      const n = db.solines.filter((l) => l.so_id === s.so_id).length;
      db.solines.push({ so_line_id: ++db.seq.sol, so_id: s.so_id, item_id: it.item_id, line_number: n + 1, quantity_ordered: qty, quantity_allocated: 0, quantity_picked: 0, quantity_packed: 0 });
    },
    "purchase-orders"(r, wh) {
      const qty = r.quantity || r.quantity_expected;
      if (!(qty > 0)) throw "quantity must be > 0";
      const it = db.items.find((i) => i.sku === r.sku);
      if (!it) throw `Item not found: ${r.sku}`;
      let p = db.pos.find((x) => x.po_number === r.po_number);
      if (!p) { p = { po_id: ++db.seq.po, po_number: r.po_number, warehouse_id: r.warehouse_id || wh, status: "OPEN" }; db.pos.push(p); }
      db.polines.push({ po_line_id: ++db.seq.pol, po_id: p.po_id, item_id: it.item_id, quantity_ordered: qty, quantity_received: 0, line_number: db.polines.filter((l) => l.po_id === p.po_id).length + 1 });
    },
    "inventory-adjustments"(r) {
      const it = db.items.find((i) => i.sku === r.sku);
      if (!it) throw `Item not found for sku '${r.sku}'`;
      if (r.warehouse !== warehouse.code) throw `Warehouse not found for code '${r.warehouse}'`;
      const b = db.bins.find((x) => x.bin_code === r.bin && x.warehouse_id === warehouse.id);
      if (!b) throw `Bin '${r.bin}' not found in warehouse '${r.warehouse}'`;
      if (!r.qty) throw "qty must be non-zero";
      if (r.qty > 0) addInv(it.item_id, b.bin_id, r.qty);
      else {
        const inv = invRow(it.item_id, b.bin_id);
        const have = inv ? inv.quantity_on_hand : 0;
        if (have < -r.qty) throw `Insufficient inventory at bin '${r.bin}' for sku '${r.sku}': available ${have}, requested ${-r.qty}`;
        inv.quantity_on_hand += r.qty;
      }
    },
  };
  app.post("/api/admin/import/:entity", (req, res) => {
    const fn = importers[req.params.entity];
    if (!fn) return err(res, 400, `Unsupported entity type: ${req.params.entity}`);
    const recs = (req.body || {}).records;
    if (!recs || !recs.length) return err(res, 400, "records array is required");
    if (recs.length > 5000) return err(res, 400, "Import limited to 5000 records per file");
    const errors = [];
    let imported = 0;
    recs.forEach((r, i) => { try { fn(r, req.body.warehouse_id); imported++; } catch (e) { errors.push({ row: i + 1, error: String(e) }); } });
    res.json({ message: "Import complete", total: recs.length, imported, skipped: errors.length, errors });
  });

  // ---- picking
  const taskDict = (t) => {
    const b = bin(t.bin_id), it = item(t.item_id), s = so(t.so_id);
    return { pick_task_id: t.pick_task_id, pick_sequence: t.pick_sequence, bin_code: b.bin_code, bin_barcode: b.bin_barcode, aisle: b.aisle, row_num: b.row_num,
      level_num: b.level_num, sku: it.sku, item_name: it.item_name, upc: it.upc, quantity_to_pick: t.quantity_to_pick, tote_number: t.tote_number, so_number: s ? s.so_number : null, to_number: null, status: t.status };
  };
  const activeBatchOf = (soId) => {
    const bo = db.batchOrders.find((x) => x.so_id === soId && ["OPEN", "IN_PROGRESS"].includes(db.batches.find((b) => b.batch_id === x.batch_id).status));
    return bo ? bo.batch_id : null;
  };
  const fullRevert = (b) => {
    if (b.status === "COMPLETED" || b.status === "CANCELLED") return 0;
    let n = 0;
    for (const t of db.tasks.filter((x) => x.batch_id === b.batch_id)) {
      if (t.status === "PENDING") {
        const r = invRow(t.item_id, t.bin_id);
        if (r) { r.quantity_allocated = Math.max(0, r.quantity_allocated - t.quantity_to_pick); touch(r); }
        t.status = "SKIPPED";
      } else if (t.status === "PICKED" || t.status === "SHORT") {
        if (t.quantity_picked > 0) addInv(t.item_id, t.bin_id, t.quantity_picked);
        t.status = t.status === "PICKED" ? "RELEASED" : "SKIPPED";
      } else continue;
      const l = db.solines.find((x) => x.so_line_id === t.so_line_id); // Sentry: the task's first SO line only
      l.quantity_picked = Math.max(0, l.quantity_picked - (t.quantity_picked || 0));
      l.quantity_allocated = Math.max(0, l.quantity_allocated - t.quantity_to_pick);
      n++;
    }
    b.status = "CANCELLED";
    return n;
  };
  const snapshot = () => JSON.stringify({ inventory: db.inventory, solines: db.solines, batches: db.batches, tasks: db.tasks, breakdown: db.breakdown, batchOrders: db.batchOrders });
  const restore = (s) => Object.assign(db, JSON.parse(s));

  app.post("/api/picking/wave-create", (req, res) => {
    let { so_ids, warehouse_id, exclude_so_ids } = req.body || {};
    if (!Array.isArray(so_ids) || !so_ids.length || !(warehouse_id > 0)) return err(res, 400, "validation_error", { details: [{ type: "missing", loc: ["so_ids"], msg: "Field required" }] });
    if (new Set(so_ids).size !== so_ids.length) return err(res, 400, "Duplicate SO IDs in request");
    const ex = new Set(exclude_so_ids || []);
    so_ids = so_ids.filter((s) => !ex.has(s));
    if (!so_ids.length) return err(res, 400, "No sales orders to pick (all excluded or empty input)");
    const snap = snapshot();
    const rollback = (...a) => { restore(snap); return err(res, ...a); };
    for (const b of db.batches.filter((x) => x.assigned_to === req.user.username && x.warehouse_id === warehouse_id && ["OPEN", "IN_PROGRESS"].includes(x.status))) fullRevert(b);
    const sos = [];
    for (const id of so_ids) {
      const s = so(id);
      if (!s) return rollback(400, `SO not found: ${id}`);
      if (s.warehouse_id !== warehouse_id) return rollback(400, `SO ${s.so_number} is in a different warehouse`);
      if (s.status !== "OPEN") return rollback(400, `SO ${s.so_number} status is ${s.status}, must be OPEN`);
      const ab = activeBatchOf(id);
      if (ab) return rollback(409, `SO ${s.so_number} already in active pick batch ${ab}`, { error_type: "already_in_batch", so_number: s.so_number, batch_id: ab });
      if (!db.solines.some((l) => l.so_id === id)) return rollback(400, `SO ${s.so_number} has no items`);
      sos.push(s);
    }
    const lineMap = new Map();
    for (const s of sos) for (const l of db.solines.filter((x) => x.so_id === s.so_id && x.quantity_ordered > x.quantity_allocated)) {
      if (!lineMap.has(l.item_id)) lineMap.set(l.item_id, []);
      lineMap.get(l.item_id).push({ so_id: s.so_id, so_number: s.so_number, line: l, needed: l.quantity_ordered - l.quantity_allocated });
    }
    const invByItem = new Map();
    const unpickable = new Map();
    for (const [iid, contribs] of lineMap) {
      const rows = db.inventory.filter((r) => r.item_id === iid && r.warehouse_id === warehouse_id && r.quantity_on_hand - r.quantity_allocated > 0
        && ["Pickable", "PickableStaging"].includes(bin(r.bin_id).bin_type)).sort((a, b) => bin(a.bin_id).pick_sequence - bin(b.bin_id).pick_sequence || a.updated_at - b.updated_at);
      invByItem.set(iid, rows);
      const total = rows.reduce((s, r) => s + r.quantity_on_hand - r.quantity_allocated, 0);
      let cum = 0;
      for (const c of [...contribs].sort((a, b) => a.so_id - b.so_id || a.line.so_line_id - b.line.so_line_id)) {
        if (cum + c.needed <= total) { cum += c.needed; continue; }
        if (!unpickable.has(c.so_id)) unpickable.set(c.so_id, { so_id: c.so_id, so_number: c.so_number, lines: [] });
        unpickable.get(c.so_id).lines.push({ sku: item(iid).sku, item_name: item(iid).item_name, ordered: c.needed, available: Math.max(0, total - cum) });
      }
    }
    if (unpickable.size) return rollback(409, `${unpickable.size} sales order(s) cannot be fully picked from current inventory`, { error_type: "insufficient_coverage", unpickable: [...unpickable.values()] });
    const b = { batch_id: ++db.seq.batch, batch_number: `WAVE-FAKE-${db.seq.batch}`, warehouse_id, assigned_to: req.user.username, status: "OPEN", total_orders: sos.length, total_items: 0 };
    db.batches.push(b);
    sos.forEach((s, i) => db.batchOrders.push({ batch_id: b.batch_id, so_id: s.so_id, tote_number: `TOTE-${i + 1}` }));
    for (const [iid, contribs] of lineMap) {
      let remaining = contribs.reduce((s, c) => s + c.needed, 0);
      for (const r of invByItem.get(iid)) {
        if (remaining <= 0) break;
        const take = Math.min(remaining, r.quantity_on_hand - r.quantity_allocated);
        r.quantity_allocated += take;
        const t = { pick_task_id: ++db.seq.task, batch_id: b.batch_id, so_id: contribs[0].so_id, so_line_id: contribs[0].line.so_line_id, item_id: iid, bin_id: r.bin_id,
          quantity_to_pick: take, quantity_picked: 0, pick_sequence: bin(r.bin_id).pick_sequence, tote_number: "WAVE", status: "PENDING" };
        db.tasks.push(t);
        let left = take;
        for (const c of contribs) {
          if (left <= 0) break;
          const a = Math.min(left, c.needed);
          if (a <= 0) continue;
          db.breakdown.push({ id: ++db.seq.bd, pick_task_id: t.pick_task_id, so_id: c.so_id, so_line_id: c.line.so_line_id, quantity: a, quantity_picked: 0, short_quantity: 0 });
          c.line.quantity_allocated += a;
          c.needed -= a;
          left -= a;
        }
        b.total_items += take;
        remaining -= take;
      }
    }
    const tasks = db.tasks.filter((t) => t.batch_id === b.batch_id);
    res.json({ batch_id: b.batch_id, batch_number: b.batch_number, total_orders: sos.length, total_picks: tasks.length, total_units: b.total_items,
      orders: sos.map((s) => ({ so_id: s.so_id, so_number: s.so_number })) });
  });

  app.get("/api/picking/batch/:id", (req, res) => {
    const b = db.batches.find((x) => x.batch_id === Number(req.params.id));
    if (!b) return err(res, 404, "Batch not found");
    const tasks = db.tasks.filter((t) => t.batch_id === b.batch_id).sort((x, y) => x.pick_sequence - y.pick_sequence || (bin(x.bin_id).bin_code < bin(y.bin_id).bin_code ? -1 : 1));
    res.json({ batch_id: b.batch_id, batch_number: b.batch_number, status: b.status, total_orders: b.total_orders, total_items: b.total_items,
      orders: db.batchOrders.filter((o) => o.batch_id === b.batch_id).map((o) => ({ so_number: so(o.so_id).so_number, tote_number: o.tote_number })),
      tasks: tasks.map(taskDict), kind: "SO", to_id: null, to_number: null });
  });
  app.get("/api/picking/batch/:id/next", (req, res) => {
    const all = db.tasks.filter((t) => t.batch_id === Number(req.params.id));
    const t = all.filter((x) => x.status === "PENDING").sort((a, b) => a.pick_sequence - b.pick_sequence)[0];
    if (!t) return res.json({ message: "All tasks complete" });
    res.json({ ...taskDict(t), contributing_orders: db.breakdown.filter((d) => d.pick_task_id === t.pick_task_id).map((d) => ({ so_number: so(d.so_id).so_number, quantity: d.quantity })),
      pick_number: all.filter((x) => x.status !== "PENDING").length + 1, total_picks: all.length });
  });
  const pendingTask = (res, id) => {
    const t = db.tasks.find((x) => x.pick_task_id === id);
    if (!t) { err(res, 400, "Pick task not found"); return null; }
    if (t.status !== "PENDING") { err(res, 400, `Pick task is already ${t.status}`); return null; }
    return t;
  };
  app.post("/api/picking/confirm", (req, res) => {
    const { pick_task_id, scanned_barcode, quantity_picked } = req.body || {};
    if (!(pick_task_id > 0) || !scanned_barcode || !(quantity_picked > 0)) return err(res, 400, "validation_error", { details: [{ type: "greater_than", loc: ["quantity_picked"], msg: "Input should be greater than 0" }] });
    const t = pendingTask(res, pick_task_id);
    if (!t) return;
    if (quantity_picked > t.quantity_to_pick) return err(res, 400, `Cannot pick ${quantity_picked} - task only requires ${t.quantity_to_pick}`);
    const it = item(t.item_id);
    if (scanned_barcode !== it.upc && !(it.barcode_aliases || []).includes(scanned_barcode)) return err(res, 400, `Wrong item scanned. Expected SKU: ${it.sku}`);
    t.status = "PICKED";
    t.quantity_picked = quantity_picked;
    const bd = db.breakdown.filter((d) => d.pick_task_id === t.pick_task_id).sort((a, b) => a.so_id - b.so_id);
    if (bd.length) for (const d of bd) { d.quantity_picked = d.quantity; db.solines.find((l) => l.so_line_id === d.so_line_id).quantity_picked += d.quantity; }
    else db.solines.find((l) => l.so_line_id === t.so_line_id).quantity_picked += quantity_picked;
    const r = invRow(t.item_id, t.bin_id);
    r.quantity_on_hand = Math.max(0, r.quantity_on_hand - quantity_picked);
    r.quantity_allocated = Math.max(0, r.quantity_allocated - t.quantity_to_pick);
    touch(r);
    res.json({ message: "Pick confirmed", task: { pick_task_id: t.pick_task_id, status: "PICKED", sku: it.sku, quantity_picked, bin_code: bin(t.bin_id).bin_code, tote_number: t.tote_number },
      remaining_tasks: db.tasks.filter((x) => x.batch_id === t.batch_id && x.status === "PENDING").length });
  });
  app.post("/api/picking/short", (req, res) => {
    const { pick_task_id } = req.body || {};
    const qa = req.body.quantity_available === undefined ? 0 : req.body.quantity_available;
    const t = pendingTask(res, pick_task_id);
    if (!t) return;
    if (qa > t.quantity_to_pick) return err(res, 400, `Available quantity ${qa} exceeds task requirement ${t.quantity_to_pick} - use confirm instead`);
    t.status = "SHORT";
    t.quantity_picked = qa;
    const r = invRow(t.item_id, t.bin_id);
    r.quantity_on_hand = Math.max(0, r.quantity_on_hand - qa);
    r.quantity_allocated = Math.max(0, r.quantity_allocated - t.quantity_to_pick);
    touch(r);
    const bd = db.breakdown.filter((d) => d.pick_task_id === t.pick_task_id).sort((a, b) => a.so_id - b.so_id);
    let give = qa;
    if (bd.length) for (const d of bd) {
      const g = Math.min(give, d.quantity);
      d.quantity_picked = g;
      d.short_quantity = d.quantity - g;
      if (g > 0) db.solines.find((l) => l.so_line_id === d.so_line_id).quantity_picked += g;
      give -= g;
    } else db.solines.find((l) => l.so_line_id === t.so_line_id).quantity_picked += qa;
    res.json({ message: "Short pick recorded", task: { pick_task_id: t.pick_task_id, status: "SHORT", sku: item(t.item_id).sku, quantity_to_pick: t.quantity_to_pick,
      quantity_picked: qa, shortage: t.quantity_to_pick - qa, bin_code: bin(t.bin_id).bin_code } });
  });
  const silentShort = (lines) => lines.filter((l) => l.quantity_picked < l.quantity_ordered
    && !db.tasks.some((t) => t.so_line_id === l.so_line_id && t.status === "SHORT") && !db.breakdown.some((d) => d.so_line_id === l.so_line_id && d.short_quantity > 0));
  app.post("/api/picking/complete-batch", (req, res) => {
    const b = db.batches.find((x) => x.batch_id === (req.body || {}).batch_id);
    if (!b) return err(res, 400, "Batch not found");
    const pending = db.tasks.filter((t) => t.batch_id === b.batch_id && t.status === "PENDING").length;
    if (pending > 0) return err(res, 400, `Cannot complete batch - ${pending} tasks still pending`);
    const soIds = db.batchOrders.filter((o) => o.batch_id === b.batch_id).map((o) => o.so_id);
    const silent = silentShort(db.solines.filter((l) => soIds.includes(l.so_id)));
    if (silent.length) return err(res, 400, "Cannot complete batch - lines under-picked with no short-close marker: " + silent.slice(0, 5).map((l) => `so_id=${l.so_id} sku=${item(l.item_id).sku} ordered=${l.quantity_ordered} picked=${l.quantity_picked}`).join("; "));
    b.status = "COMPLETED"; // like Sentry, no status check: a repeat call re-flips the SOs to PICKED
    for (const id of soIds) so(id).status = "PICKED";
    const ts = db.tasks.filter((t) => t.batch_id === b.batch_id);
    res.json({ message: "Batch completed", batch_id: b.batch_id, batch_number: b.batch_number, summary: { total_orders: soIds.length,
      total_items_picked: ts.reduce((s, t) => s + (t.quantity_picked || 0), 0), total_shorts: ts.filter((t) => t.status === "SHORT").length,
      orders: soIds.map((id) => ({ so_number: so(id).so_number, status: "PICKED" })) } });
  });
  app.post("/api/picking/cancel-batch", (req, res) => {
    const b = db.batches.find((x) => x.batch_id === (req.body || {}).batch_id);
    if (!b) return err(res, 404, "Batch not found");
    res.json({ message: "Batch cancelled", released_tasks: fullRevert(b) });
  });

  // ---- transfers / put-away
  const move = (req, res, kind) => {
    const { item_id, from_bin_id, to_bin_id, quantity } = req.body || {};
    if (!(quantity > 0)) return err(res, 400, "validation_error", { details: [{ type: "greater_than", loc: ["quantity"], msg: "Input should be greater than 0" }] });
    if (kind === "MOVE" && from_bin_id === to_bin_id) return err(res, 400, "validation_error", { details: [{ type: "value_error", loc: [], msg: "from_bin_id and to_bin_id must be different" }] });
    const it = item(item_id);
    if (!it) return err(res, 404, "Item not found");
    const fb = bin(from_bin_id), tb = bin(to_bin_id);
    if (!fb) return err(res, 404, "Source bin not found");
    if (!tb) return err(res, 404, "Destination bin not found");
    const src = invRow(item_id, from_bin_id);
    if (!src || src.quantity_on_hand < quantity) return err(res, 400, `Insufficient inventory in source bin. Available: ${src ? src.quantity_on_hand : 0}`);
    src.quantity_on_hand -= quantity; // on-hand only; allocated is not checked
    touch(src);
    const dest = addInv(item_id, to_bin_id, quantity);
    const transfer_id = ++db.seq.xfer;
    if (kind === "PUTAWAY") return res.json({ message: "Put-away confirmed", transfer_id, item: it.sku, from_bin: fb.bin_code, to_bin: tb.bin_code, quantity });
    res.json({ message: "Transfer completed", transfer_id, item: { sku: it.sku, item_name: it.item_name }, from_bin: { bin_code: fb.bin_code, remaining_quantity: src.quantity_on_hand },
      to_bin: { bin_code: tb.bin_code, new_quantity: dest }, quantity_moved: quantity });
  };
  app.post("/api/transfers/move", (req, res) => move(req, res, "MOVE"));
  app.post("/api/putaway/confirm", (req, res) => move(req, res, "PUTAWAY"));

  // ---- receiving
  app.get("/api/receiving/po/:barcode", (req, res) => {
    const p = db.pos.find((x) => x.po_number === req.params.barcode);
    if (!p) return err(res, 404, "Purchase order not found");
    if (p.status === "CLOSED") return err(res, 400, "Purchase order is closed");
    res.json({ purchase_order: { po_id: p.po_id, po_number: p.po_number, status: p.status, warehouse_id: p.warehouse_id },
      lines: db.polines.filter((l) => l.po_id === p.po_id).map((l) => ({ po_line_id: l.po_line_id, item_id: l.item_id, sku: item(l.item_id).sku, upc: item(l.item_id).upc,
        quantity_ordered: l.quantity_ordered, quantity_received: l.quantity_received, quantity_remaining: l.quantity_ordered - l.quantity_received })) });
  });
  app.post("/api/receiving/receive", (req, res) => {
    const { po_id, items } = req.body || {};
    if (!(po_id > 0) || !Array.isArray(items) || !items.length) return err(res, 400, "validation_error", { details: [{ type: "missing", loc: ["items"], msg: "Field required" }] });
    const p = db.pos.find((x) => x.po_id === po_id);
    if (!p) return err(res, 404, "Purchase order not found");
    if (!["OPEN", "PARTIAL"].includes(p.status)) return err(res, 400, `Purchase order status is ${p.status}, cannot receive`);
    const ids = [];
    for (const e of items) {
      const b = bin(e.bin_id);
      if (!b) return err(res, 404, `Bin ${e.bin_id} not found`);
      const l = db.polines.find((x) => x.po_id === po_id && x.item_id === e.item_id && x.quantity_received < x.quantity_ordered) || db.polines.find((x) => x.po_id === po_id && x.item_id === e.item_id);
      if (!l) return err(res, 400, `Item ${e.item_id} is not on PO ${po_id}`);
      const remaining = l.quantity_ordered - l.quantity_received;
      if (e.quantity > remaining) return err(res, 400, `Over-receipt not allowed on line ${l.line_number}: requested ${e.quantity} but only ${remaining} remaining. Enable 'allow_over_receipt' in Settings to permit this.`);
      l.quantity_received += e.quantity;
      addInv(e.item_id, e.bin_id, e.quantity);
      ids.push(++db.seq.rcpt);
    }
    const lines = db.polines.filter((x) => x.po_id === po_id);
    p.status = lines.every((l) => l.quantity_received >= l.quantity_ordered) ? "RECEIVED" : "PARTIAL";
    res.json({ message: "Receipt submitted successfully", receipt_ids: ids, po_status: p.status, warnings: [] });
  });

  // ---- packing / shipping
  app.post("/api/packing/verify", (req, res) => {
    const { so_id, scanned_barcode } = req.body || {};
    const quantity = req.body.quantity === undefined ? 1 : req.body.quantity;
    const s = so(so_id);
    if (!s) return err(res, 404, "Order not found");
    if (s.status !== "PICKED") return err(res, 400, `Order is not ready for packing. Current status: ${s.status}`);
    const lines = db.solines.filter((l) => l.so_id === so_id);
    const match = (l) => item(l.item_id).upc === scanned_barcode;
    const line = lines.find((l) => match(l) && l.quantity_picked > l.quantity_packed);
    if (!line) return err(res, 400, lines.some(match) ? "Item already fully verified on this order" : "Item not found on this order");
    const remaining = line.quantity_picked - line.quantity_packed;
    if (quantity > remaining) return err(res, 400, `Over-pack: only ${remaining} items remaining to verify`);
    line.quantity_packed += quantity;
    const verified = lines.filter((l) => l.quantity_packed >= l.quantity_picked).length;
    res.json({ message: "Item verified", item: { sku: item(line.item_id).sku, quantity_verified: quantity, line_complete: line.quantity_packed >= line.quantity_picked },
      order_progress: { total_lines: lines.length, lines_verified: verified, all_verified: verified === lines.length } });
  });
  app.post("/api/packing/complete", (req, res) => {
    const s = so((req.body || {}).so_id);
    if (!s) return err(res, 404, "Order not found");
    if (s.status !== "PICKED") return err(res, 400, `Order is not ready for packing. Current status: ${s.status}`);
    const lines = db.solines.filter((l) => l.so_id === s.so_id);
    const unverified = lines.filter((l) => l.quantity_packed < l.quantity_picked).length;
    if (unverified) return err(res, 400, `Cannot complete packing - ${unverified} items not yet verified`);
    const silent = silentShort(lines);
    if (silent.length) return err(res, 400, `Cannot complete packing - line under-picked with no short-close marker: sku=${item(silent[0].item_id).sku}`);
    s.status = "PACKED";
    res.json({ message: "Order packed successfully", so_number: s.so_number, status: "PACKED", total_items: lines.reduce((t, l) => t + l.quantity_picked, 0), calculated_weight_lbs: 0 });
  });
  app.post("/api/shipping/fulfill", (req, res) => {
    const { so_id, tracking_number, carrier } = req.body || {};
    if (!tracking_number || !carrier) return err(res, 400, "validation_error", { details: [{ type: "missing", loc: ["tracking_number"], msg: "Field required" }] });
    const s = so(so_id);
    if (!s) return err(res, 404, "Order not found");
    const allowed = requirePacking ? ["PACKED"] : ["PICKED", "PACKED"];
    if (!allowed.includes(s.status)) return err(res, 400, requirePacking ? `Order must be packed before shipping. Current status: ${s.status}` : `Order is not ready for shipping. Current status: ${s.status}`);
    const lines = db.solines.filter((l) => l.so_id === s.so_id);
    if (silentShort(lines).length) return err(res, 400, "Cannot ship - line under-picked with no short-close marker");
    s.status = "SHIPPED";
    const shipped = lines.filter((l) => l.quantity_picked > 0);
    res.json({ message: "Shipment fulfilled", fulfillment_id: ++db.seq.ful, so_number: s.so_number, tracking_number, carrier, ship_method: null,
      lines_shipped: shipped.length, total_quantity: shipped.reduce((t, l) => t + l.quantity_picked, 0) });
  });

  app.locals.db = db;
  return app;
}

function startFakeSentry(port = 0, opts = {}) {
  const app = createFakeSentry(opts);
  return new Promise((resolve) => {
    const server = app.listen(port, "127.0.0.1", () => resolve({ app, server, url: `http://127.0.0.1:${server.address().port}`, db: app.locals.db }));
  });
}

module.exports = { createFakeSentry, startFakeSentry };

if (require.main === module) {
  startFakeSentry(Number(process.argv[2]) || 5055).then(({ url }) => console.log(`Fake Sentry (contract tests only) listening on ${url}`));
}
