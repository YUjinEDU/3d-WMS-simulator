#!/usr/bin/env node
"use strict";
// The exam for the order reader: files nobody showed it. Each case is the header of a real export (one system, a link that shows it)
// with 6 to 10 rows made up in that export's way of writing dates, numbers and order numbers, and the right answer.
//
//   node lab/test/exam_headers.js <exam.json> [--detail] [--numbers] [--json] [--check]
//
// --check tells the reader the right columns (its own `columns` option) and scores the order-lines cases again. It checks the exam itself (the
// made-up rows against the truth), not the reader's eye for columns. What is still not "right" there is either a value the reader cannot read even
// when told where it is (a date style it does not know, a date and a clock time in two columns: it takes one time column), or a fault of the case.
// Look at those with --detail: the first kind is the ceiling of the exam for this reader, the second is to be fixed in the case.
//
// It writes each case to text and calls the reader as it is: readTable (lab/lib/orders.js) and splitDays (lab/lib/orderDay.js), nothing
// else of the reader's insides, so that it keeps running when they change. A case is scored in one of four ways:
//   right            order lines: the reader took an accepted column for the order number, the product, the quantity and the date (and the clock
//                    time when the file has one), and its orders, units and days equal the made-up truth. Not order lines: the reader refused.
//   helped           the reader refused (or asked) and its words name the right column for every field it could not find (see "words" below)
//   refused          the reader refused without naming the right column, or crashed (counted again under "crashed")
//   wrong            the reader accepted the file and got something wrong with no word about it: a wrong column taken, a date or a quantity or
//                    a clock time dropped, orders or units that differ from the truth, or a list that holds no orders accepted as orders.
// Words. A refusal or question counts as help when its text (without any run of four (or all, when the file has fewer) of the file's own column names in a row, which names
// every column and so helps with none) contains, whole, a name that is right for the field. The text is every error of both functions, plus any
// extra property of the reader's result that is called suggestion(s), candidate(s), ask, question, hint or help. A warning counts as a word
// about a wrong or dropped column only when it names the right column of the case; a general warning ("No time column") does not.
// A case of the exam file ({meta, cases}): id, system, language, kind ("orders" | "not_orders"), sep, link, evidence, evidence_note, header (the header row as the
// source shows it), rows (made up), and truth: order, product, qty, date, time, variant (lists of header names; several where two columns would both do),
// date_optional (due, delivery or pickup dates: not required, not wrong to take), orders ({order number as written: units, day, clock minute or null}) and days.
// A not_orders case has not_orders_because instead. The sealed half of the exam is scored the same way and reported as numbers only (name it with "sealed" in the file name, or pass --numbers).
const fs = require("node:fs");
const path = require("node:path");
const { readTable } = require("../lib/orders");
const { splitDays } = require("../lib/orderDay");

const argv = process.argv.slice(2), file = argv.find((a) => !a.startsWith("--"));
if (!file || !fs.existsSync(file)) { console.error("usage: node lab/test/exam_headers.js <exam.json> [--detail] [--numbers] [--json]"); process.exit(2); }
const CHECK = argv.includes("--check");
const numbersOnly = argv.includes("--numbers") || (/sealed/i.test(path.basename(file)) && !argv.includes("--detail"));
const exam = JSON.parse(fs.readFileSync(file, "utf8"));

const norm = (s) => String(s).trim().toLowerCase();
const textOf = (c) => (c.bom ? "\uFEFF" : "") + [c.header, ...c.rows].join(c.eol === "crlf" ? "\r\n" : "\n") + (c.eol === "crlf" ? "\r\n" : "\n");
const names = (c, role) => (c.truth[role] || []).map(String);
const has = (list, name) => list.some((x) => norm(x) === norm(name ?? ""));

// The cells of a header line (quotes honoured), so that the reader's listing of all columns can be found in its words whatever the quoting.
function cellsOf(line, sep) {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}
// A run of four or more of the file's own column names in a row is a listing of the header, which names every column and so helps with none.
function withoutListings(text, cells) {
  const lower = text.toLowerCase(), c = cells.map((x) => x.toLowerCase()), cut = [], k = Math.min(4, c.length);
  for (let i = 0; i + k <= c.length && k >= 2; i++) {
    const four = c.slice(i, i + k).join(", ");
    let at = lower.indexOf(four);
    while (at >= 0) {
      let end = at + four.length, j = i + k;
      while (j < c.length && lower.startsWith(", " + c[j], end)) { end += 2 + c[j].length; j++; }
      cut.push([at, end]);
      at = lower.indexOf(four, end);
    }
  }
  cut.sort((a, b) => a[0] - b[0]);
  let out = "", pos = 0;
  for (const [a, b] of cut) { if (a < pos) { pos = Math.max(pos, b); continue; } out += lower.slice(pos, a) + " "; pos = b; }
  return out + lower.slice(pos);
}
// Words the reader said, as one lower-case string: errors of both calls, and the helpful extra properties of the result.
function wordsOf(results, cells) {
  const parts = [];
  const take = (v, depth) => {
    if (v == null || depth > 4) return;
    if (typeof v === "string") parts.push(v);
    else if (Array.isArray(v)) v.forEach((x) => take(x, depth + 1));
    else if (typeof v === "object") for (const [k, x] of Object.entries(v)) if (/suggest|candidate|^ask|question|hint|help|didyoumean|maybe/i.test(k)) take(x, depth + 1);
  };
  for (const r of results) {
    if (!r) continue;
    take(r.errors, 0);
    take(r, 0);
    if (r.message) parts.push(String(r.message));
  }
  return withoutListings(parts.join("\n"), cells);
}
// A name counts as named only when it is set apart: in quotes or backticks, in brackets, or as an item of a list (after a comma, a colon or a line break), and
// not as the key of a {"key": ...} pair. A column called "Name" or "order" is therefore not named by the prose "Name it with columns: {"order": ...}".
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const named = (text, list) => list.some((n) => {
  const t = norm(n);
  if (t.length < 2) return false;
  return new RegExp(`(?:^|[\\n"'\`«»“”‘’(\\[{,;:|])[ \\t]*${esc(t)}[ \\t]*(?=$|[\\n"'\`«»“”‘’)\\]},;|?.!])(?![\"'\`]?\\s*:)`, "u").test(text);
});

function run(c) {
  const text = textOf(c), headerLine = c.header;
  let table = null, days = null, crash = null;
  let opt;
  if (CHECK && c.kind === "orders") {
    const first = (role) => (c.truth[role] || [])[0];
    const columns = { order: first("order"), sku: first("product") };
    if (first("qty")) columns.qty = first("qty");
    if (first("time") || first("date")) columns.time = first("time") || first("date");
    if (first("variant")) columns.size = first("variant");
    opt = { columns };
  }
  try { table = readTable(text, opt); } catch (e) { crash = e; }
  try { days = splitDays(text, opt); } catch (e) { crash = crash || e; }
  const refusedBy = (crash ? 1 : 0) || (table && (table.errors.length || table.early)) || (days && !days.ok);
  const words = wordsOf([table, days, crash && { errors: [String(crash.message)] }], cellsOf(headerLine, c.sep || ","));
  const accepted = !crash && !refusedBy && table && table.items.length > 0;

  if (c.kind === "not_orders") {
    return accepted ? { cat: "wrong", why: `accepted as orders (order=${table.header[table.at.order]}, sku=${table.header[table.at.sku]}; ${table.items.length} rows)` } : { cat: "right", why: "refused" };
  }
  const T = c.truth;
  if (refusedBy || !table) {
    // What the reader could not find: say whether its words name a right column for each required field.
    // Order and product are always required; quantity and date count only when the file has them and the reader did not find them.
    const at = (table && table.at) || {};
    const need = [["order", names(c, "order"), at.order], ["product", names(c, "product"), at.sku], ["qty", names(c, "qty"), at.qty], ["date", [...names(c, "date"), ...names(c, "time")], at.time]]
      .filter(([f, list]) => f === "order" || f === "product" || list.length);
    const missing = need.filter(([, , i]) => i === undefined || i === null || i < 0);
    // Refused although every column was found (a date that cannot be read, say): the words must name the date or order column.
    const asked = (missing.length ? missing : need.filter(([f]) => f !== "qty")).every(([, list]) => named(words, list));
    return { cat: asked ? "helped" : "refused", crash: !!crash, why: crash ? `crash: ${crash.message}` : String((table && table.errors[0]) || (days && days.errors[0]) || "refused").slice(0, 120) };
  }

  // Accepted: hold what it read against the truth.
  const col = (i) => (i === undefined ? null : table.header[i]);
  const got = { order: col(table.at.order), product: col(table.at.sku), qty: col(table.at.qty), time: col(table.at.time), size: col(table.at.size) };
  const wrong = [], rightNames = []; // rightNames: the right columns of the fields that went wrong, for the warning test below
  const bad = (what, list) => { wrong.push(what); rightNames.push(...list); };
  if (!has(names(c, "order"), got.order)) bad(`order=${got.order}`, names(c, "order"));
  if (!has(names(c, "product"), got.product)) bad(`product=${got.product}`, names(c, "product"));
  if (names(c, "qty").length && !has(names(c, "qty"), got.qty)) bad(got.qty ? `qty=${got.qty}` : "qty dropped", names(c, "qty"));
  // date_optional: a due, delivery or pickup date is not required, and is not wrong to take when the file has no order date.
  const dateNames = [...names(c, "date"), ...names(c, "time")], optional = names(c, "date_optional");
  // A date and a clock time in two columns, read together, are named "<date column> + <clock column>": right only when both halves are.
  const halves = String(got.time ?? "").split(" + "), joined = halves.length === 2 && has(names(c, "date"), halves[0]) && has(names(c, "time"), halves[1]);
  if (dateNames.length && !joined && !has(dateNames, got.time)) bad(got.time ? `time=${got.time}` : "date dropped", dateNames);
  if (!dateNames.length && got.time && !has(optional, got.time)) bad(`time=${got.time} (the file has none)`, []);
  if (got.size && !has(names(c, "variant"), got.size)) bad(`size=${got.size}`, names(c, "variant"));

  // Orders, units, days and clock times.
  const byOrder = new Map();
  for (const it of table.items) {
    let o = byOrder.get(it.order);
    if (!o) byOrder.set(it.order, o = { units: 0, lines: 0, day: it.w && it.w.day, clock: it.w && it.w.clock });
    o.units += it.qty; o.lines++;
    if (it.w && it.w.day) o.day = it.w.day;
    if (it.w && it.w.clock !== null && it.w.clock !== undefined) o.clock = it.w.clock;
  }
  const ids = new Set(Object.keys(T.orders));
  if (byOrder.size !== ids.size || [...byOrder.keys()].some((k) => !ids.has(k))) wrong.push(`orders differ (${byOrder.size} read, ${ids.size} in the file)`);
  else {
    let units = 0, dayBad = 0, clockBad = 0, example = "";
    for (const [id, o] of byOrder) {
      const t = T.orders[id];
      if (o.units !== t.units) units++;
      if (t.day && o.day !== t.day) dayBad++;
      if (t.clock !== null && t.clock !== undefined && (o.clock === null || o.clock === undefined || Math.floor(o.clock + 1e-9) !== t.clock)) { clockBad++; example = example || ` (order ${id}: read ${o.clock}, expected ${t.clock} minutes)`; }
    }
    if (units) wrong.push(`${units} orders with other units`);
    if (dayBad) wrong.push(`${dayBad} orders on another day`);
    if (clockBad) wrong.push(`${clockBad} orders with another clock time${example}`);
  }
  if (days && days.ok && T.days) {
    const read = days.days.map((d) => `${d.day}:${d.orders}:${d.units}`).join(" "), want = T.days.map((d) => `${d.day}:${d.orders}:${d.units}`).join(" ");
    if (T.days.length && read !== want) wrong.push(`days differ (${read || "none"} against ${want})`);
  }
  if (!wrong.length) return { cat: "right", why: "" };
  // A warning that names the right column is a word; a general one is not.
  const warned = (table.warnings || []).concat(days ? days.warnings || [] : []).join("\n").toLowerCase();
  if (rightNames.length && named(warned, rightNames)) return { cat: "helped", why: wrong.join("; ") + " (the warnings name the right column)" };
  return { cat: "wrong", why: wrong.join("; ") };
}

const results = exam.cases.map((c) => ({ c, r: run(c) }));
const tally = (list) => {
  const t = { right: 0, helped: 0, refused: 0, wrong: 0, crashed: 0, n: list.length };
  for (const { r } of list) { t[r.cat]++; if (r.crash) t.crashed++; }
  return t;
};
const line = (label, t) => `${label.padEnd(26)} cases ${String(t.n).padStart(3)}   right ${String(t.right).padStart(3)}   helped ${String(t.helped).padStart(3)}   refused ${String(t.refused).padStart(3)}   wrong without a word ${String(t.wrong).padStart(3)}${t.crashed ? `   (crashed ${t.crashed})` : ""}`;
const all = tally(results), orders = tally(results.filter(({ c }) => c.kind === "orders")), refuse = tally(results.filter(({ c }) => c.kind === "not_orders"));
if (argv.includes("--json")) { console.log(JSON.stringify({ all, orders, notOrders: refuse })); process.exit(0); }
console.log(`${path.basename(file)}: ${exam.cases.length} cases`);
console.log(line("all", all));
console.log(line("order lines", orders));
console.log(line("not order lines (refuse)", refuse));
if (!numbersOnly) {
  for (const { c, r } of results) if (r.cat !== "right") console.log(`${r.cat.toUpperCase().padEnd(8)} ${String(c.id ?? "").padEnd(6)} ${String(c.system).padEnd(22)} ${c.kind === "orders" ? "orders" : "not-orders"}  ${r.why}`);
}
