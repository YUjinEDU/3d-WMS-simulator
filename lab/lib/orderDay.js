"use strict";
// A whole file in, one day out: the days in an order file, the day to simulate, and that day's rows ready for the engine.
// Pure: text in, data out; no files, no processes, no clock (the browser uses this file as it is).
//
//   const { splitDays } = require("./orderDay");
//   const r = splitDays(text, { day, start, which, columns, dateOrder, sourceNote });
//
// Options (all optional)
//   day         "YYYY-MM-DD": use this day (an error if the file has no orders on it)
//   which       "busiest" (default) or "normal": the day to use when none is given and the file has several
//   start       minutes after midnight when pickers start: orders that arrived earlier are moved to the start
//   columns     { order, sku, qty, time }: the user's own header names, as for readOrders
//   dateOrder   "dmy" or "mdy" for dates like 03/04/2026 that nothing in the file decides
//   sourceNote  a sentence about where the text came from (readTextInfo's note for a workbook), put first in notes
//
// Result
//   ok, errors[]     errors are what readOrders would refuse (same sentences); when not ok, nothing else is set but warnings
//   warnings[]       the reader's own: left-out rows, date order, repeated header, inherited order numbers ("No time column" too)
//   notes[]          sentences for the answer about the choice of day and the file (sourceNote first); print them as they are
//   columns          { order, sku, qty, time } header names that were read (a field the file lacks is absent)
//   hasTime          the file has a time column
//   days[]           every day with orders, oldest first: { day, orders, lines, units, first, last } ("HH:MM" of the first and last
//                    order); an order belongs to the day of its last row; lines are rows, units are quantities (the engine's picks)
//   undated          { orders, units } of orders with a time but no date (clock times only), else null
//   busiest, normal  the days "YYYY-MM-DD" with most units and with the median units (the lower middle; first and last day left out
//                    of the median when there are four or more, since a file often starts or ends mid-day); null without dates
//   shares           { normalOfBusiest } units of the normal day as a fraction of the busiest, or null
//   chosen           { day, by: "given" | "busiest" | "normal", orders, lines, units } or null when the file has one day or no dates
//   text, changed    the CSV the engine reads: the file's own text when changed is false (one day, or none, nothing moved), else the
//                    header and the rows of the chosen day, whole orders, order numbers filled in, dates as YYYY-MM-DD HH:MM:SS
//   origin           minutes after midnight of the first order's clock time (the start, if rows were moved to it), or null
//   clamped          how many rows were moved to the start
//   dateOnly         every time is a date without a clock time
//   leftOut, dateOrder, total   as readOrders: returns left out, the date order used, units in the whole file
//
// Size: no limit of its own beyond memory (see MAX_ROWS); the engine's limit of 50,000 pairs is checked by readOrders on the chosen
// day's text, so a month of 400,000 units is fine when its busiest day is 40,000.
const { readTable } = require("./orders");
const { format } = require("./csv");

const MAX_ROWS = 2000000;
const hhmm = (min) => `${String(Math.floor((min % 1440) / 60)).padStart(2, "0")}:${String(Math.floor(min % 60)).padStart(2, "0")}`;
const hms = (min) => { const s = Math.round(min * 60); return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
const clockOf = (t) => ((t % 1440) + 1440) % 1440;
const pct = (x) => `${Math.round(x * 100)} %`;

function splitDays(text, options = {}) {
  const { day: given, which = "busiest", start = null, sourceNote } = options;
  if (which !== "busiest" && which !== "normal") throw Error(`which must be "busiest" or "normal"`);
  const table = readTable(text, { columns: options.columns, dateOrder: options.dateOrder });
  const { header, at, rows, items, warnings } = table;
  const columns = Object.fromEntries(Object.entries(at).map(([k, i]) => [k, header[i]]));
  const out = { ok: false, errors: table.errors, warnings, notes: [], columns, hasTime: at.time !== undefined, days: [], undated: null, busiest: null, normal: null,
    shares: null, chosen: null, text, changed: false, origin: start, clamped: 0, dateOnly: false, leftOut: table.leftOut, dateOrder: table.dateOrder, total: table.total };
  if (rows.length > MAX_ROWS) table.errors.push(`${rows.length} rows; this tool reads up to ${MAX_ROWS} rows of a file. Cut the file into months and give one`);
  if (table.errors.length) return out;
  out.ok = true;
  if (sourceNote) out.notes.push(sourceNote);
  if (!out.hasTime) {
    if (given) { out.ok = false; out.errors.push("day needs a time column with dates; this file has no time column"); }
    return out;
  }

  // An order belongs to the day of its last row (the latest time; the first of equal ones), as readOrders counts its arrival.
  const last = new Map();
  for (const it of items) { const o = last.get(it.order); if (!o || it.time > o.time) last.set(it.order, { time: it.time, day: it.day }); }
  const byDay = new Map(), undated = { orders: new Set(), units: 0 };
  for (const it of items) {
    const d = last.get(it.order).day;
    if (d === null) { undated.orders.add(it.order); undated.units += it.qty; continue; }
    let e = byDay.get(d);
    if (!e) byDay.set(d, e = { day: d, orders: new Set(), lines: 0, units: 0, first: Infinity, last: -Infinity });
    e.orders.add(it.order); e.lines++; e.units += it.qty;
  }
  for (const [order, o] of last) if (o.day !== null) { const e = byDay.get(o.day), c = clockOf(o.time); if (c < e.first) e.first = c; if (c > e.last) e.last = c; void order; }
  out.days = [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1)).map((e) => ({ day: e.day, orders: e.orders.size, lines: e.lines, units: e.units, first: hhmm(e.first), last: hhmm(e.last) }));
  if (undated.orders.size) out.undated = { orders: undated.orders.size, units: undated.units };
  const days = out.days, byUnits = [...days].sort((a, b) => b.units - a.units || (a.day < b.day ? -1 : 1));
  if (days.length) {
    out.busiest = byUnits[0].day;
    const inner = days.length >= 4 ? days.slice(1, -1) : days, sorted = [...inner].sort((a, b) => a.units - b.units || (a.day < b.day ? -1 : 1));
    const mid = sorted[Math.floor((sorted.length - 1) / 2)];
    out.normal = mid.day;
    out.shares = { normalOfBusiest: mid.units / byUnits[0].units };
  }

  // Which day.
  let used = null, by = null;
  if (given && !days.some((d) => d.day === given)) {
    out.ok = false;
    out.errors.push(days.length ? `the file has no orders on ${given}; its days are ${days.map((d) => d.day).join(", ")}` : "day needs dates in the time column; this file has none");
    return out;
  }
  if (days.length > 1 || (given && days.length)) { used = given ?? (which === "normal" ? out.normal : out.busiest); by = given ? "given" : which; }
  const rowsOf = used === null ? items : items.filter((it) => last.get(it.order).day === used);
  if (used !== null) {
    const d = days.find((x) => x.day === used);
    out.chosen = { day: used, by, orders: d.orders, lines: d.lines, units: d.units };
  }

  // The clock of what is kept, and what happens before the pickers start.
  const dated = rowsOf.some((it) => it.w.kind === "date"), plainClock = rowsOf.every((it) => it.w.kind === "clock");
  out.dateOnly = rowsOf.every((it) => it.w.kind === "date" && it.w.clock === null);
  const hasClock = (dated || plainClock) && !out.dateOnly;
  const moved = new Set();
  if (start !== null && hasClock) rowsOf.forEach((it, i) => { if (rows[it.row].cells[at.time] !== "" && clockOf(it.time) < start) moved.add(i); });
  out.clamped = moved.size;
  const orderTimes = [...new Set(rowsOf.map((it) => it.order))].map((o) => last.get(o).time).filter(Number.isFinite);
  const t0 = orderTimes.length ? Math.min(...orderTimes) : null;
  out.origin = hasClock && t0 !== null ? (start !== null && moved.size ? start : clockOf(t0)) : start;

  out.changed = used !== null || moved.size > 0;
  if (out.changed) {
    const body = rowsOf.map((it, i) => {
      const cells = rows[it.row].cells.slice();
      cells[at.order] = it.order;
      if (at.qty !== undefined) cells[at.qty] = String(it.qty);
      if (cells[at.time] !== "") {
        if (moved.has(i)) cells[at.time] = (it.w.day ? it.w.day + " " : "") + hhmm(start);
        else if (it.w.kind === "date") cells[at.time] = it.w.clock === null ? it.w.day : `${it.w.day} ${hms(it.w.clock)}`;
      }
      return cells;
    });
    out.text = format([header, ...body]);
  }

  // What the answer should say about the choice.
  if (days.length > 1) {
    const b = byUnits[0], n = days.find((d) => d.day === out.normal), second = byUnits[1];
    const normalSentence = `a normal day (${n.day}, the middle one) has ${pct(n.units / b.units)} of its units`;
    out.notes.push(`The file has orders on ${days.length} days (${days[0].day} to ${days.at(-1).day}). ` + (used === null ? "" : by === "busiest" ?
      `This is your busiest day, ${used}: ${out.chosen.units} units in ${out.chosen.orders} orders; ${normalSentence}.` :
      `This is ${by === "given" ? "the day you gave" : "a normal day"}, ${used}: ${out.chosen.units} units in ${out.chosen.orders} orders; your busiest day is ${b.day} with ${b.units} units, and ${normalSentence}.`));
    if (second.units > 0 && b.units >= 2 * second.units) out.notes.push(`${b.day} stands out: it has ${(b.units / second.units).toFixed(1)} times the units of the next busiest day, so a normal day is the better guide to an ordinary week.`);
  }
  if (out.undated) out.notes.push(`${out.undated.orders} orders have a clock time but no date; they were counted with the file's first and only day.`);
  return out;
}

module.exports = { splitDays, MAX_ROWS };
