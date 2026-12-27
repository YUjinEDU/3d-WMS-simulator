"use strict";
// P17: a customer's own order file -> the engine's waves, with every assumption written down.
// Engine fact: one wave line is one pair, so a row of quantity 3 becomes three pick lines.
const { parse, pickColumns, when, number, dateOrder } = require("./csv");
const { compactDates, readColumns, readingSentence, askSentence, columnsSetting, cancelColumns, orderFieldsOnce } = require("./columns");

// Best name first: a shop export has several dates and numbers. Labels are from the shops' own documentation or sample
// files (docs/data/public-datasets.md says which were seen in a real export): Shopify "Name" and "Lineitem ...", Amazon
// "amazon-order-id", "purchase-date", "quantity-purchased", eBay "Custom Label" and "Sale Date", Odoo "Order Lines/...",
// Cafe24 "상품자체코드", Naver Smart Store "판매자 상품코드", Coupang "옵션ID". The public files tried (docs/data/public-datasets.md):
// Online Retail "InvoiceNo", "StockCode", "InvoiceDate"; Online Retail II "Invoice"; "Order_Num", "Product_ID"; the Georgia Tech
// pick log "ORDER_ID", "SKU", "ACT_QTY" (the quantity picked, not REQ_QTY), "DT_START". One list for every file: no shop has code of its own.
const FIELDS = {
  order: ["order_id", "amazon_order_id", "order", "order_no", "order_number", "order_num", "order_reference", "invoice_no", "invoice_number", "invoice", "주문번호", "주문"],
  sku: ["sku", "sku_code", "lineitem_sku", "item_sku", "product_sku", "stock_code", "order_lines/product/internal_reference", "custom_label",
    "product_id", "item", "product", "order_lines/product", "order_lines/product_template", "판매자상품코드", "업체상품코드", "상품자체코드", "자체상품코드",
    "상품코드", "품목코드", "상품", "품번", "옵션id"],
  size: ["size", "사이즈"],
  qty: ["qty", "quantity", "lineitem_quantity", "quantity_purchased", "order_lines/quantity", "act_qty", "수량", "구매수(수량)", "주문수량"],
  time: ["released_at", "release_time", "created_at", "order_time", "order_date", "purchase_date", "sale_date", "invoice_date", "dt_start", "time", "date", "출고지시시각", "주문시각", "주문일시", "주문일"],
  wave: ["wave", "wave_id", "웨이브"],
};
// The label of a total or a subtotal row, in the languages of the word lists.
const plain = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const TOTAL_LABEL = /(^|[^a-z])(totals?|subtotals?|sub-totals?|grand|totale|totaal|totalt|summe|gesamt\w*|zwischensumme|somme|razem|celkem|toplam|jumlah|itogo|total\w*)([^a-z]|$)|合計|合计|總計|总计|小计|小計|합계|소계|총계|총합|итого|всего/;
const MAX_LINES = 50000, MAX_ERRORS = 30, MAX_QTY = 1000;
// What the engine takes in a file: 50,000 units when every unit is a pick of its own (lineRule "original"), and 50,000 rows when a row is
// one visit (lineRule "visit", what `people` and `why` use): measured, one day of 17,709 rows and 635,948 units runs a crew for 24 h of
// simulated time in about a minute, so the cost follows the rows. options.countBy: "visits" counts rows, else units.
const MAX_VISITS = 50000;
// skuMapping is left out on purpose: without it, SKUs are used as they are, or all of them by demand when none is the warehouse's.
const DEFAULTS = { linesPerWave: 24, waveWindowMin: 30 };

// The columns of a file: the names this reader knows (FIELDS, best first), then the parts of the names and the cells (columns.js). The caller's own
// choice (chosen) wins. rows is a sample of the file's rows, or [] when only the header is at hand.
const cellOf = (c) => { const a = when(c, "dmy"); return a.kind ? a : when(c, "mdy"); };
function knownIn(hdr) {
  const plain = (s) => s.toLowerCase().replace(/[\s_-]/g, ""), out = {};
  for (const [field, aliases] of Object.entries(FIELDS)) out[field] = [...new Set(aliases.map((a) => hdr.findIndex((h) => plain(a) === plain(h))).filter((i) => i >= 0))];
  // Shopify calls the order number "Name", a word that means a person or a product anywhere else.
  if (!out.order.length && hdr.some((h) => /^lineitem /i.test(h)) && hdr.indexOf("Name") >= 0) out.order = [hdr.indexOf("Name")];
  return out;
}
// "cancelled" in the caller's columns is not a field the engine reads but the column that says an order is cancelled (or "none"): the reader of cancellations takes it.
const withoutCancelled = (chosen) => { if (!chosen || !("cancelled" in chosen)) return chosen ?? {}; const { cancelled, ...rest } = chosen; return rest; };
function columnsIn(hdr, chosen, rows = []) {
  const r = readColumns(hdr, rows, { chosen: withoutCancelled(chosen), known: knownIn(hdr), when: cellOf });
  return Object.assign({ ...r.at }, { detail: r });
}
/** Do these cells, taken as a header, name an order and a SKU column? (The xlsx reader picks the first sheet that does.) */
function looksLikeOrders(cells) {
  try { const f = columnsIn(cells); return f.order !== undefined && f.sku !== undefined; } catch { return false; }
}

/**
 * The table of a text file: the header (the first line, or one a few lines below a notice, or one found by its shape under a title in words nobody knows),
 * the rows under it, the separator, and the columns `columnsOf(header)` finds in it. `need` names the fields the header must give for it to be the header.
 * Shared by the reader of orders and the reader of places. `deeper(first, rest)` says whether the lines below the first may be the header (default: yes).
 */
function findTable(text, columnsOf, need, deeper = () => true) {
  const isHeader = (a) => need.every((f) => a[f] !== undefined);
  const { header: first, rows: rest, sep } = parse(text);
  let header = first, rows = rest, at = {}, headerLine = 1, firstError = null;
  try { at = columnsOf(first); } catch (e) { firstError = e; }
  if (!isHeader(at) && deeper(first, rest)) {
    // Smart Store puts a notice above the header, and eBay a summary: look a few lines further for a header that names both.
    for (let k = 0; k < Math.min(4, rest.length); k++) {
      let found; try { found = columnsOf(rest[k].cells); } catch { continue; }
      if (isHeader(found)) { header = rest[k].cells; at = found; rows = rest.slice(k + 1); headerLine = rest[k].line; firstError = null; break; }
    }
  }
  if (!isHeader(at) && headerLine === 1) { // no header whose names say order and product: a title above a header in words nobody knows is found by its shape
    const all = [{ line: 1, cells: first }, ...rest].slice(0, 40), width = (r) => r.cells.filter((c) => c !== "").length, count = new Map();
    for (const r of all) count.set(width(r), (count.get(width(r)) ?? 0) + 1);
    const modal = [...count.entries()].filter(([w]) => w >= 3).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 0;
    const k = all.findIndex((r) => width(r) >= Math.max(3, 0.8 * modal) && !r.cells.some((c) => /^[+-]?\d+([.,]\d+)?$/.test(c)));
    if (modal && k > 0 && width(all[0]) < 0.6 * modal) { header = all[k].cells; rows = all.slice(k + 1).concat(rest.slice(all.length - 1)); headerLine = all[k].line; try { at = columnsOf(header); firstError = null; } catch (e) { firstError = e; } }
  }
  if (firstError) throw firstError;
  return { header, rows, sep, at, headerLine };
}

/**
 * The first half of reading: the file as typed rows, whatever the warehouse. Finds the header, skips a repeated one, decides the date
 * order of the whole time column, carries an empty order number down (Odoo), leaves returns and empty lines out (counted), and makes
 * each other row an item { line, row, w, order, sku, qty, time, day, wave } (w: the time cell as csv.when() read it). A quantity above
 * MAX_QTY is the row's error, unless options.keepBig asks to keep such rows (they stay items, for the caller to refuse where it matters). It has no size limit of its own and does not look at
 * SKUs. Returns { errors, warnings, header, at, sep, rows, items, leftOut, dateOrder, headerLine, total, early } where early is true
 * when nothing could be read (no columns, undecidable dates) and items is then empty.
 */
function readTable(text, options = {}) {
  const { columns, dateOrder: forcedOrder, keepBig } = options;
  const columnsOf = (hdr) => columnsIn(hdr, columns);
  const { header: header0, rows: rows0, sep, at: at0, headerLine } = findTable(text, columnsOf, ["order", "sku"]);
  let header = header0, rows = rows0, at = at0;
  const errors = [], warnings = [], items = [];
  // Now that the rows are known, the columns again: by the cells as well as the names, and date and time in two columns made one.
  const compact = compactDates(header, rows); // "20260907" in a column named as a date: rewritten as a date, and said
  const detail = readColumns(header, rows, { chosen: withoutCancelled(columns), known: knownIn(header), when: cellOf });
  detail.notes = [...compact.map((c) => `"${c.column}" holds dates written without separators (${c.form}, like "${c.sample}"); they are read as dates (${c.as}).`), ...detail.notes];
  at = { ...detail.at };
  const table = { errors, warnings, header, at, sep, rows, items, leftOut: { negativeRows: 0, negativeUnits: 0, zeroRows: 0 }, dateOrder: null, headerLine, total: 0, early: true, reading: detail.reading, seen: detail.seen, ask: detail.ask, notes: detail.notes };
  const note = (s) => { table.notes.push(s); warnings.push(s); };
  for (const s of table.notes.slice()) warnings.push(s);
  if (headerLine > 1) warnings.push(`The header is on line ${headerLine}; the lines above it were ignored.`);
  const bad = (line, what) => { errors.push(`line ${line}: ${what}`); };
  for (const a of detail.ask) errors.push(a.candidates.length || a.field === "time" ? askSentence(a) : `no ${a.label} column found: no column's name says it, and no column's cells look like one. Name it with ${columnsSetting({ [a.field]: "<header>" })}.`);
  if (errors.length) return table;
  if (detail.joined) { // the date and the clock time of one order in two columns: one time column of their own
    const { date, clock } = detail.joined, name = `${header[date]} + ${header[clock]}`;
    header = table.header = [...header, name];
    for (const r of rows) r.cells.push((r.cells[date] ?? "") && (r.cells[clock] ?? "") ? `${r.cells[date]} ${r.cells[clock]}` : r.cells[date] ?? "");
    at.time = header.length - 1;
  }
  // A header written again (some exports repeat it, the Georgia Tech pick log with other names, and every printed page): skipped, with its line.
  const isHeader = ({ cells }) => { const same = (c, i) => typeof c === "string" && c !== "" && c.toLowerCase() === (header[i] ?? "").toLowerCase(); return cells.filter(same).length >= 2 || (at.qty !== undefined && same(cells[at.qty], at.qty)) || (at.time !== undefined && same(cells[at.time], at.time)); };
  const repeated = rows.filter(isHeader);
  if (repeated.length) {
    warnings.push(`${repeated.length === 1 ? "Line" : "Lines"} ${repeated.slice(0, 6).map((r) => r.line).join(", ")}${repeated.length > 6 ? ` and ${repeated.length - 6} more` : ""} repeat${repeated.length === 1 ? "s" : ""} the header row and ${repeated.length === 1 ? "was" : "were"} skipped.`);
    rows = table.rows = rows.filter((r) => !isHeader(r));
  }
  const seenLike = (re) => detail.seen.filter((x) => re.test(x.why)).slice(0, 3).map((x) => `"${x.column}"`);
  const qtyLike = seenLike(/quantity/), timeLike = seenLike(/date or time/);
  if (at.qty === undefined) warnings.push(`No quantity column: every row counts as 1 pair.${qtyLike.length ? ` ${qtyLike.join(", ")} look${qtyLike.length === 1 ? "s" : ""} like a quantity: if it is, say so with ${columnsSetting({ qty: qtyLike[0].slice(1, -1) })}.` : ""}`);
  if (at.time === undefined) warnings.push(`No time column: orders keep file order and have no arrival times.${timeLike.length ? ` ${timeLike.join(", ")} look${timeLike.length === 1 ? "s" : ""} like a date or time: if it is, say so with ${columnsSetting({ time: timeLike[0].slice(1, -1) })}.` : ""}`);
  // Order numbers or SKUs a spreadsheet has rounded ("5.29102E+13") cannot be told apart: different orders would become one.
  for (const f of ["order", "sku"]) if (at[f] !== undefined) {
    const cellsOf_ = rows.slice(0, 3000).map((r) => r.cells[at[f]] ?? "").filter(Boolean), sci = cellsOf_.filter((c) => /^\d(\.\d+)?E[+-]?\d+$/i.test(c));
    if (cellsOf_.length && sci.length / cellsOf_.length >= 0.2) { errors.push(`the ${f === "order" ? "order numbers" : "product codes"} in "${header[at[f]]}" look rounded by a spreadsheet (like "${sci[0]}"), so different ones cannot be told apart. Export that column as text and try again.`); return table; }
  }

  // Dates that start with the day or the month: one reading for the whole column, said in the warnings.
  let order = null;
  if (at.time !== undefined) {
    const decided = dateOrder(rows.map((r) => r.cells[at.time] ?? "").filter(Boolean), forcedOrder);
    if (decided.error) { errors.push(decided.error); return table; }
    order = table.dateOrder = decided.order;
    if (order) warnings.push(`Dates like "${rows.find((r) => /^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/.test(r.cells[at.time]))?.cells[at.time]}" were read ${order === "dmy" ? "day" : "month"} first, because ${decided.why}.`);
  }
  const timeCache = new Map(), reading = (cell) => { let r = timeCache.get(cell); if (r === undefined) timeCache.set(cell, r = when(cell, order)); return r; };

  // Orders the file says are cancelled (a filled cancellation date, a status that plainly says cancelled): left out before anything is counted. Where the
  // file writes an order's fields on one of its rows only (Shopify; columns.js orderFieldsOnce), a mark with the order's other rows empty is the whole order's.
  // Everywhere else (Naver, Coupang, Cafe24) it is that row's only: there an empty cell beside it says that the other line was not cancelled. A visitor's own word is
  // columns.cancelled: a header, or "none".
  const cancel = cancelColumns(header, rows, columns?.cancelled), cancelIds = new Map(), cancelRows = new Set(), cancelOrders = new Set(), cancelTouched = new Set();
  let cancelUnits = 0;
  if (cancel.marks.size) {
    const ids = [], cellsOf = []; let prev = "";
    rows.forEach(({ cells }) => { const sku = at.sku === undefined ? "x" : cells[at.sku] ?? ""; let id = at.order === undefined ? "" : cells[at.order] ?? ""; if (!id && prev && !(at.time !== undefined && (cells[at.time] ?? ""))) id = prev; prev = id || prev; ids.push(sku || id ? id : ""); cellsOf.push(cells); });
    const byOrder = new Map(); ids.forEach((id, k) => { if (!id) return; if (!byOrder.has(id)) byOrder.set(id, []); byOrder.get(id).push(k); });
    const once = orderFieldsOnce(header, cellsOf, [...byOrder.values()], cancel);
    for (const [k, by] of cancel.marks) {
      const id = ids[k]; if (!id) continue;
      const mates = byOrder.get(id), own = by.filter((c) => !cancel.columns.find((x) => x.index === c).line), empty = (m) => own.every((c) => (cellsOf[m][c] ?? "").trim() === "");
      const whole = mates.every((m) => cancel.marks.has(m) || (once && own.length > 0 && empty(m)));
      for (const m of whole ? mates : [k]) cancelRows.add(m);
      cancelIds.set(k, id);
    }
  }
  const timeOf = new Map(); // exports may give an order's time on its first row only: order -> its last reading
  let total = 0, previous = "", inherited = 0, negative = 0, negativeUnits = 0, zero = 0, since = 0;
  // A row left out (cancelled, a return, a quantity of 0) may be the one that holds its order's time: the first row that stays gets it, in its cell too, so
  // that a day cut from the file (orderDay.js) has it.
  const leftTime = new Map(), keepTime = (id, cell) => { if (id && cell !== "" && !timeOf.has(id) && !leftTime.has(id) && !Number.isNaN(reading(cell).t)) leftTime.set(id, cell); };
  const notOrders = []; // lines that are a total, a subtotal or a note and not an order line: left out, said with their lines
  rows.forEach(({ line, cells }, row) => {
    const get = (f) => (at[f] === undefined ? "" : cells[at[f]] ?? "");
    if (!get("sku").replace(/^\[([^\]]+)\].*$/, "$1") && at.sku !== undefined) {
      const filled = cells.filter((c) => c !== ""), label = filled.slice(0, 3).find((c) => TOTAL_LABEL.test(plain(c))), q = at.qty === undefined ? NaN : number(get("qty"), sep);
      if (label) { notOrders.push({ line, what: `"${label}"`, kind: "a total" }); since = 0; return; }
      if (Number.isInteger(q) && q > 0 && q === since && items.length >= 2) { notOrders.push({ line, what: `the quantity ${q}, the sum of the rows above`, kind: "a total" }); since = 0; return; }
      if (filled.length === 1) { notOrders.push({ line, what: `"${filled[0]}"`, kind: "a note" }); return; }
    }
    // Odoo leaves the order reference and date empty on the second and later lines of an order.
    let orderId = get("order");
    if (!orderId && previous && !(at.time !== undefined && get("time"))) { orderId = previous; inherited++; }
    previous = orderId || previous;
    if (cancelRows.has(row) && orderId) { // said by the file: not counted, not an error
      const q = at.qty === undefined ? 1 : number(get("qty"), sep);
      cancelUnits += Number.isInteger(q) && q > 0 ? q : 0; cancelOrders.add(orderId); cancelTouched.add(row);
      keepTime(orderId, get("time")); return;
    }
    // A quantity that is not a number is the row's error. A return (negative) or an empty line (0) is left out and counted.
    const qty = at.qty === undefined ? 1 : number(get("qty"), sep);
    if (!Number.isInteger(qty)) { bad(line, `quantity "${get("qty")}" must be a whole number from 1 to ${MAX_QTY}${/^\d{1,3}([.,]\d{3})+$/.test(get("qty")) ? " (written like that it could be a thousands mark or a decimal one; write it without)" : /^[+-]?\d+[.,]\d+$/.test(get("qty")) ? " (a quantity with decimals is a weight, a length or a volume, not a number of pieces: the engine picks whole pieces, so give a column with the pieces, or round them yourself)" : ""}`); return; }
    if (qty < 0) { negative++; negativeUnits -= qty; keepTime(orderId, get("time")); return; }
    if (qty === 0) { zero++; keepTime(orderId, get("time")); return; }
    if (qty > MAX_QTY && !keepBig) { bad(line, `quantity "${get("qty")}" must be a whole number from 1 to ${MAX_QTY}`); return; } // keepBig: the caller decides, per day (orderDay.js)
    // Odoo writes a product as "[CODE] Name".
    const base = get("sku").replace(/^\[([^\]]+)\].*$/, "$1"), size = get("size");
    if (!orderId) bad(line, "order is empty");
    if (!base) bad(line, "sku is empty");
    if (!orderId || !base) return; // an empty order or SKU is that row's error, not a SKU the warehouse lacks
    let when_ = NO_TIME;
    if (at.time !== undefined) {
      if (get("time") === "" && !timeOf.has(orderId) && leftTime.has(orderId)) cells[at.time] = leftTime.get(orderId);
      const cell = get("time");
      when_ = cell === "" && timeOf.has(orderId) ? timeOf.get(orderId) : reading(cell);
      timeOf.set(orderId, when_);
      if (Number.isNaN(when_.t)) bad(line, `time "${cell}" is not a date and time I can read (2026-12-22 09:10, 22/12/2026 09:10, 12/22/2026 09:10 AM, 09:10, or minutes)`);
    }
    total += qty; since += qty;
    items.push({ line, row, w: when_, order: orderId, sku: size ? `${base}|${size}` : base, qty, time: at.time === undefined ? null : when_.t, day: when_.day, wave: get("wave") });
  });
  if (cancelTouched.size) { // first among the notes, so that nothing is counted silently
    const names = cancel.columns.map((c) => `"${c.name}"`), by = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
    const left = new Set(items.map((i) => i.order)), whole = [...cancelOrders].filter((o) => !left.has(o)).length, part = cancelOrders.size - whole, rowsN = cancelTouched.size;
    const s = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
    const said = `Left out: ${part === 0 ? `${s(whole, "cancelled order")} (${s(rowsN, "row")}, ${s(cancelUnits, "unit")})` : whole === 0 ? `${s(rowsN, "cancelled row")} of ${s(part, "order")} (${s(cancelUnits, "unit")})`
      : `${s(whole, "cancelled order")}, and cancelled rows in ${s(part, "other order")} (${s(rowsN, "row")} in all, ${s(cancelUnits, "unit")})`}, by ${by}.`;
    table.notes.unshift(said); warnings.unshift(said);
    for (let k = detail.seen.length - 1; k >= 0; k--) if (cancel.columns.some((c) => c.name === detail.seen[k].column)) detail.seen.splice(k, 1);
    table.cancelled = { orders: whole, partOrders: part, rows: rowsN, units: cancelUnits, columns: cancel.columns.map((c) => c.name) };
  }
  if (notOrders.length) warnings.push(`Left out as not order lines: ${notOrders.slice(0, 5).map((x) => `line ${x.line} (${x.kind}: ${x.what})`).join(", ")}${notOrders.length > 5 ? `, and ${notOrders.length - 5} more` : ""}.`);
  { // doubts that are not worth a question, said so that nothing is silent
    const minutes = items.filter((i) => i.w.kind === "minutes");
    if (at.time !== undefined && items.length && minutes.length / items.length >= 0.5) {
      const big = minutes.find((i) => i.w.t > 1440), cell = rows[big?.row ?? minutes[0].row].cells[at.time];
      note(`"${header[at.time]}" holds plain numbers (like "${cell}"), read as minutes after midnight${big ? ", which is more than a day for some of them" : ""}. If they are dates written some other way, give them as 2026-09-07 09:10 or name another column with ${columnsSetting({ time: "<header>" })}.`);
    }
    const perOrder = new Map(); for (const i of items) perOrder.set(i.order, (perOrder.get(i.order) ?? 0) + 1);
    if (at.qty !== undefined) { // the same number on every row of an order, and that number the rows the order has: the order's total repeated, not the pieces of each line
      const differs = new Set(); for (const i of items) if (i.qty !== perOrder.get(i.order)) differs.add(i.order);
      const several = [...perOrder].filter(([, n]) => n >= 2), same = several.filter(([id]) => !differs.has(id));
      if (several.length >= 3 && same.length / several.length >= 0.9) note(`"${header[at.qty]}" equals the number of rows of the order on every row, like the order's total repeated on each row, not the pieces of each line. If it is a total, name another quantity column with ${columnsSetting({ qty: "<header>" })}, or export the pieces of each line.`);
    }
    if (at.qty === undefined && items.length >= 5 && [...perOrder.values()].filter((n) => n === 1).length / perOrder.size >= 0.95) note("Every order has one line, and the file has no quantity column, so each order is one product and one pair. If your orders hold several products, export the list with one row per product.");
  }
  const shortYear = items.find((i) => i.w.short);
  if (shortYear) warnings.push(`Years written with two digits (like "${rows[shortYear.row].cells[at.time]}") were read as 20xx.`);
  if (inherited) warnings.push(`${inherited} rows had no order number and were counted with the order above them (as Odoo exports write continuation lines).`);
  if (negative || zero) warnings.push(`Left out: ${[negative && `${negative} rows with a negative quantity (returns or cancellations; ${negativeUnits} units)`, zero && `${zero} rows with quantity 0`].filter(Boolean).join(" and ")}.`);
  table.leftOut = { negativeRows: negative, negativeUnits, zeroRows: zero };
  table.total = total;
  table.early = false;
  if (!items.length && !errors.length) errors.push(cancelTouched.size ? `every order in this file is cancelled (${cancelOrders.size === 1 ? "1 order" : `${cancelOrders.size} orders`}, by ${cancel.columns.map((c) => `"${c.name}"`).join(" and ")}), so there is nothing to count. If they are not, say so with ${columnsSetting({ cancelled: "none" })}` : "no order rows");
  return table;
}
const NO_TIME = Object.freeze({ t: null, day: null, clock: null, kind: null });

/** warehouse: { all: Set of SKU keys in the racks, face: Set with a pick location, demand: {sku: lines in the public dataset} } */
function readOrders(text, warehouse, options = {}) {
  const { skuMapping, linesPerWave, waveWindowMin } = { ...DEFAULTS, ...options };
  const table = readTable(text, options), { errors, warnings, header, at, rows, items, leftOut, total } = table, order = table.dateOrder;
  const done = (extra = {}) => ({ ok: !errors.length, errors: errors.slice(0, MAX_ERRORS), errorCount: errors.length, warnings, columns:
    Object.fromEntries(Object.entries(at).map(([k, i]) => [k, header[i]])), reading: table.reading, seen: table.seen, ask: table.ask, notes: table.notes, waves: [], ...extra });
  if (table.early) return done();
  const orderCount = new Set(items.map((i) => i.order)).size;
  const byVisit = options.countBy === "visits", count = byVisit ? items.length : total, max = byVisit ? MAX_VISITS : MAX_LINES;
  if (count > max) {
    errors.push(byVisit ? `${items.length} rows (each row is one visit, ${total} units); this tool takes up to ${MAX_VISITS} rows per file, about a busy day. Keep the rows of one day (filter the date column in a spreadsheet, save, and give that file)`
      : `${total} units in ${items.length} rows (each unit of a quantity counts as one pick); this tool takes up to ${MAX_LINES} per file, about a busy day. Keep the rows of one day (filter the date column in a spreadsheet, save, and give that file)`);
    return done({ summary: { rows: rows.length, orders: orderCount, pairs: total, skus: new Set(items.map((i) => i.sku)).size, waves: 0, spanMin: 0 }, leftOut, dateOrder: order });
  }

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
  // Nobody has our SKUs: with no skuMapping given, all of them go by demand (one typo is still an error, one SKU out of many).
  const byDemand = skuMapping === "by-demand" || (skuMapping === undefined && wanted.size > 0 && unknown.length === wanted.size);
  let mapping = null;
  if (byDemand) {
    if (skuMapping === undefined) warnings.push(`None of your ${wanted.size} SKUs is in this warehouse, so your products take the places of this warehouse's products: your best sellers the places of its best sellers (skuMapping "by-demand", chosen for you).`);
    // Ties (many products sell the same number of units) are broken by when a product first appears in the file, then by its row, never by its spelling: renaming the codes of a file must not change the answer.
    const firstAt = new Map();
    items.forEach((it, row) => { const t = it.time ?? Number.MAX_SAFE_INTEGER, f = firstAt.get(it.sku); if (!f) firstAt.set(it.sku, { t, row }); else if (t < f.t) f.t = t; });
    const mine = [...wanted.keys()].sort((a, b) => wanted.get(b) - wanted.get(a) || firstAt.get(a).t - firstAt.get(b).t || firstAt.get(a).row - firstAt.get(b).row);
    const theirs = [...warehouse.face].sort((a, b) => (warehouse.demand[b] || 0) - (warehouse.demand[a] || 0) || (a < b ? -1 : 1)); // the warehouse's own names are fixed: they may break its ties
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
    summary: { rows: rows.length, orders: orderCount, pairs: total, skus: wanted.size, waves: waves.length, spanMin: +spread.toFixed(1) },
    mapping, leftOut, dateOrder: order,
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
// A block's own products are the engine's refs with no size: product p has the stock key "p|" (engine.js floor).
const ownKey = (p) => p + "|";
/**
 * The engine's day of a job with its own orders (engine.js ordersFor, and src/core/session/yourDay.js through the page): the
 * waves in the engine's form, each wave's minute from the first (times), each order's own minute, and what the reader said.
 * Pure: the job, the texts by hash (inputs) and the warehouse the orders are read against.
 */
function ownOrders(job, inputs, warehouse) {
  const { source, file, from = 0, count = Infinity, ...options } = job.orders;
  if (warehouse.own && options.skuMapping === "by-demand") throw Error('orders: skuMapping "by-demand" has nothing to map: the shelves hold the file\'s own products (layout.placement). Leave it out (question.js open() takes the room\'s warehouse, roomFill.js fill.warehouse)');
  const read = readOrders(inputs[file], warehouse, { ...options, countBy: job.rules?.lineRule === "visit" ? "visits" : "units" }); // the size limit counts what the engine expands
  if (!read.ok) throw Error("orders: " + read.errors.join("; "));
  const { waves: read0, ...report } = read, t0 = 0;
  // Own products: the engine's keys are "p|" (engine.js floor); the reader saw the products as the file writes them.
  const all = warehouse.own ? read0.map((w) => ({ ...w, orders: w.orders.map((o) => ({ ...o, lines: o.lines.map(ownKey) })) })) : read0;
  const used = all.slice(from, from + count), start = used[0]?.atMin ?? t0;
  if (!used.length) throw Error(`orders: no waves from ${from}; the file has ${all.length}`);
  const orderMin = new Map(used.flatMap((w) => w.orders.map((o) => [String(o.id), o.atMin - start]))); // an order's own time, from minute 0
  return { ...engineWaves(used), times: used.map((w) => w.atMin - start), orderMin, report: { ...report, summary: { ...report.summary, wavesUsed: used.length } } };
}
module.exports = { findTable, readOrders, readTable, engineWaves, ownOrders, ownKey, looksLikeOrders, columnsIn, knownIn, DEFAULTS, MAX_LINES, MAX_VISITS, MAX_QTY };
