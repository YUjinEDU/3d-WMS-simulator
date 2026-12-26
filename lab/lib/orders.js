"use strict";
// P17: a customer's own order file -> the engine's waves, with every assumption written down.
// Engine fact: one wave line is one pair, so a row of quantity 3 becomes three pick lines.
const { parse, pickColumns, minutes } = require("./csv");

// Best name first: a shop export has several dates and numbers. Labels are from the shops' own documentation or sample
// files (docs/data/public-datasets.md says which were seen in a real export): Shopify "Name" and "Lineitem ...", Amazon
// "amazon-order-id", "purchase-date", "quantity-purchased", eBay "Custom Label" and "Sale Date", Odoo "Order Lines/...",
// Cafe24 "상품자체코드", Naver Smart Store "판매자 상품코드", Coupang "옵션ID".
const FIELDS = {
  order: ["order_id", "amazon_order_id", "order", "order_no", "order_number", "order_reference", "주문번호", "주문"],
  sku: ["sku", "sku_code", "lineitem_sku", "item_sku", "product_sku", "order_lines/product/internal_reference", "custom_label",
    "item", "product", "order_lines/product", "order_lines/product_template", "판매자상품코드", "업체상품코드", "상품자체코드", "자체상품코드",
    "상품코드", "품목코드", "상품", "품번", "옵션id"],
  size: ["size", "사이즈"],
  qty: ["qty", "quantity", "lineitem_quantity", "quantity_purchased", "order_lines/quantity", "수량", "구매수(수량)", "주문수량"],
  time: ["released_at", "release_time", "created_at", "order_time", "order_date", "purchase_date", "sale_date", "time", "date", "출고지시시각", "주문시각", "주문일시", "주문일"],
  wave: ["wave", "wave_id", "웨이브"],
};
const MAX_LINES = 50000, MAX_ERRORS = 30;
const DEFAULTS = { skuMapping: "strict", linesPerWave: 24, waveWindowMin: 30 };

/** warehouse: { all: Set of SKU keys in the racks, face: Set with a pick location, demand: {sku: lines in the public dataset} } */
function readOrders(text, warehouse, options = {}) {
  const { columns, skuMapping, linesPerWave, waveWindowMin } = { ...DEFAULTS, ...options };
  const { header: first, rows: rest } = parse(text);
  // Shopify calls the order number "Name", a word that means a person or a product anywhere else.
  const columnsOf = (hdr) => {
    const found = pickColumns(hdr, FIELDS, columns);
    if (found.order === undefined && hdr.some((h) => /^lineitem /i.test(h)) && hdr.indexOf("Name") >= 0) found.order = hdr.indexOf("Name");
    return found;
  };
  let header = first, rows = rest, at = {}, headerLine = 1, firstError = null;
  try { at = columnsOf(first); } catch (e) { firstError = e; }
  if (at.order === undefined || at.sku === undefined) {
    // Smart Store puts a notice above the header, and eBay a summary: look a few lines further for a header that names both.
    for (let k = 0; k < Math.min(4, rest.length); k++) {
      let found; try { found = columnsOf(rest[k].cells); } catch { continue; }
      if (found.order !== undefined && found.sku !== undefined) { header = rest[k].cells; at = found; rows = rest.slice(k + 1); headerLine = rest[k].line; firstError = null; break; }
    }
  }
  if (firstError) throw firstError;
  const errors = [], warnings = [];
  if (headerLine > 1) warnings.push(`The header is on line ${headerLine}; the lines above it were ignored.`);
  const bad = (line, what) => { errors.push(`line ${line}: ${what}`); };
  const done = (extra = {}) => ({ ok: !errors.length, errors: errors.slice(0, MAX_ERRORS), errorCount: errors.length, warnings, columns:
    Object.fromEntries(Object.entries(at).map(([k, i]) => [k, header[i]])), waves: [], ...extra });
  for (const f of ["order", "sku"]) if (at[f] === undefined) errors.push(`no ${f} column in: ${header.join(", ")}. Name it with columns: {"${f}": "<header>"}`);
  if (errors.length) return done();
  if (at.qty === undefined) warnings.push("No quantity column: every row counts as 1 pair.");
  if (at.time === undefined) warnings.push("No time column: orders keep file order and have no arrival times.");

  const items = [], timeOf = new Map(); // exports may give an order's time on its first row only
  let total = 0, previous = "", inherited = 0;
  for (const { line, cells } of rows) {
    const get = (f) => (at[f] === undefined ? "" : cells[at[f]] ?? "");
    // Odoo leaves the order reference and date empty on the second and later lines of an order.
    let order = get("order");
    if (!order && previous && !(at.time !== undefined && get("time"))) { order = previous; inherited++; }
    previous = order || previous;
    // Odoo writes a product as "[CODE] Name".
    const base = get("sku").replace(/^\[([^\]]+)\].*$/, "$1"), size = get("size"), qty = at.qty === undefined ? 1 : Number(get("qty"));
    if (!order) bad(line, "order is empty");
    if (!base) bad(line, "sku is empty");
    if (get("qty").trim() === "" && at.qty !== undefined || !Number.isInteger(qty) || qty < 1 || qty > 1000) { bad(line, `quantity "${get("qty")}" must be a whole number from 1 to 1000${qty < 0 ? " (a negative quantity is usually a return: remove those rows)" : ""}`); continue; }
    const time = at.time === undefined ? null : get("time") === "" && timeOf.has(order) ? timeOf.get(order) : minutes(get("time"));
    timeOf.set(order, time);
    if (Number.isNaN(time)) bad(line, `time "${get("time")}" is not YYYY-MM-DD HH:MM, HH:MM or minutes`);
    total += qty;
    items.push({ line, order, sku: size ? `${base}|${size}` : base, qty, time, wave: get("wave") });
  }
  if (inherited) warnings.push(`${inherited} rows had no order number and were counted with the order above them (as Odoo exports write continuation lines).`);
  if (!items.length && !errors.length) errors.push("no order rows");
  if (total > MAX_LINES) errors.push(`${total} pairs; this tool accepts up to ${MAX_LINES} per file`);

  // SKUs: "REF|size", or "REF-size" as Sentry writes it.
  const wanted = new Map();
  for (const it of items) {
    if (!warehouse.all.has(it.sku)) {
      const i = it.sku.lastIndexOf("-"), alt = i > 0 ? it.sku.slice(0, i) + "|" + it.sku.slice(i + 1) : "";
      if (warehouse.all.has(alt)) it.sku = alt;
    }
    wanted.set(it.sku, (wanted.get(it.sku) || 0) + it.qty);
  }
  const unknown = [...wanted.keys()].filter((k) => !warehouse.all.has(k));
  let mapping = null;
  if (skuMapping === "by-demand") {
    const rank = (keys, n) => keys.sort((a, b) => n(b) - n(a) || (a < b ? -1 : 1));
    const mine = rank([...wanted.keys()], (k) => wanted.get(k)), theirs = rank([...warehouse.face], (k) => warehouse.demand[k] || 0);
    if (mine.length > theirs.length) errors.push(`${mine.length} different SKUs, but only ${theirs.length} have a pick location in this warehouse`);
    else {
      mapping = Object.fromEntries(mine.map((k, i) => [k, theirs[i]]));
      for (const it of items) it.sku = mapping[it.sku];
    }
  } else if (unknown.length) {
    errors.push(`${unknown.length} of ${wanted.size} SKUs are not in this warehouse, e.g. ${unknown.slice(0, 5).join(", ")}. ` +
      `Use SKUs from its racks, or skuMapping "by-demand" to let your best sellers stand in its best sellers' places`);
  } else {
    const noFace = [...wanted.keys()].filter((k) => !warehouse.face.has(k));
    if (noFace.length) warnings.push(`${noFace.length} SKUs have no pick location under this slotting; their lines will be short, e.g. ${noFace.slice(0, 3).join(", ")}`);
  }

  const orders = new Map();
  for (const it of items) {
    const key = it.wave ? it.wave + "\0" + it.order : it.order;
    let o = orders.get(key);
    if (!o) orders.set(key, o = { id: it.order, wave: it.wave, time: it.time, seq: orders.size, lines: [] });
    if (it.time > o.time) o.time = it.time; // complete when its last row has arrived
    for (let i = 0; i < it.qty; i++) o.lines.push(it.sku);
  }
  const list = [...orders.values()].sort((a, b) => (a.time ?? 0) - (b.time ?? 0) || a.seq - b.seq);
  const waves = [], named = new Map();
  let open = null;
  for (const o of list) {
    let w;
    if (o.wave) { w = named.get(o.wave); if (!w) { named.set(o.wave, w = { id: o.wave, orders: [], lines: 0, first: o.time, time: o.time }); waves.push(w); } }
    else {
      if (!open || open.lines + o.lines.length > linesPerWave || (o.time ?? 0) - (open.first ?? 0) > waveWindowMin)
        waves.push(open = { id: "", orders: [], lines: 0, first: o.time, time: o.time });
      w = open;
    }
    w.orders.push(o); w.lines += o.lines.length; w.time = o.time; // released once its last order has arrived
  }
  const used = new Set(waves.map((w) => w.id));
  let n = 0;
  for (const w of waves) if (!w.id) { do n++; while (used.has("L" + n)); w.id = "L" + n; }
  const t0 = list.length ? list[0].time ?? 0 : 0;
  waves.sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
  const spread = list.length && list[0].time !== null ? list.at(-1).time - t0 : 0;
  if (at.time !== undefined && list.length > 1 && spread === 0) warnings.push("Every order has the same time (a date without a clock time?): with release mode \"arrivals\" or \"recorded\" all waves would arrive at once. Give a time of day, or keep \"asap\".");
  if (spread > 24 * 60) warnings.push(`Orders span ${(spread / 1440).toFixed(1)} days. A run covers at most 24 h; split the file by day to use recorded times.`);
  return done({
    summary: { rows: rows.length, orders: new Set(items.map((i) => i.order)).size, pairs: total, skus: wanted.size, waves: waves.length, spanMin: +spread.toFixed(1) },
    mapping,
    assumptions: [
      "One unit of quantity is one pick line (the engine picks one pair per line).",
      "An order joins a wave once its last row has arrived; " + (named.size ? "waves follow your wave column." :
        `a wave closes at ${linesPerWave} lines or ${waveWindowMin} min, and an order is never split.`),
      "Starting stock is synthetic: filled from the public dataset's demand and the stock seed, not from your file.",
      ...(mapping ? ["Your SKUs stand in for warehouse SKUs of the same demand rank. Results speak about order shapes and volumes, not your real slotting."] : []),
    ],
    waves: errors.length ? [] : waves.map((w) => ({ id: w.id, atMin: (w.time ?? 0) - t0, orders: w.orders.map((o) => ({ id: o.id, lines: o.lines, atMin: (o.time ?? 0) - t0 })) })),
  });
}

// The engine's tuple: [waveId, date, skuIdx[], [[orderId, lines]...]].
function engineWaves(waves) {
  const index = new Map(), skus = [];
  const at = (sku) => { if (!index.has(sku)) { index.set(sku, skus.length); skus.push(sku); } return index.get(sku); };
  return { skus, waves: waves.map((w) => [w.id, "", w.orders.flatMap((o) => o.lines.map(at)), w.orders.map((o) => [o.id, o.lines.length])]) };
}
module.exports = { readOrders, engineWaves, DEFAULTS };
