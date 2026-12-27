"use strict";
// A whole file in, one day out: the days in an order file, the day to simulate, and that day's rows ready for the engine.
// Pure: text in, data out; no files, no processes, no clock (the browser uses this file as it is).
//
//   const { splitDays } = require("./orderDay");
//   const r = splitDays(text, { day, start, which, columns, dateOrder, sourceNote });
//
// Options (all optional)
//   day         "YYYY-MM-DD": use this day (an error if the file has no orders on it)
//   which       the day to use when none is given and the file has several: "busiest" (default; refused when it is more than the engine
//               takes), "normal" (the median day) or "largest" (the busiest day the engine takes: the busiest one when that fits, else the
//               next, and the notes say so)
//   start       minutes after midnight when pickers start: orders that arrived earlier are moved to the start
//   cutoff      minutes after midnight (1 to 1440; 0 counts as 1440, midnight): orders placed until then go out that day, later ones the next
//               (a file of one day: they stand for last evening's and wait at the start). Without start and cutoff, a file whose times are
//               round the clock (more than NIGHT_MAX of its orders placed 22:00 to 06:00, of NIGHT_MIN_ORDERS or more) gets start 08:00 and cutoff 08:00: see `workday`
//   columns     { order, sku, qty, time }: the user's own header names, as for readOrders
//   dateOrder   "dmy" or "mdy" for dates like 03/04/2026 that nothing in the file decides
//   countBy     "visits" (default: the engine takes 50,000 rows a day, a row being one visit) or "units" (50,000 units, a unit being a pick)
//   sourceNote  a sentence about where the text came from (readTextInfo's note for a workbook), put first in notes
//
// Result
//   stage            when not ok: "table" (rows the reader refuses: readOrders on the file reports them with the SKU checks too) or "day" (the choice of day)
//   ok, errors[]     errors are what readOrders would refuse (same sentences); when not ok, nothing else is set but warnings
//   readNotes[]      what the reader read on a doubt (also in warnings): dates without separators, plain numbers as minutes, one line per order, ...
//   warnings[]       the reader's own: left-out rows, date order, repeated header, inherited order numbers ("No time column" too)
//   notes[]          sentences for the answer about the choice of day and the file (sourceNote first); print them as they are
//   columns          { order, sku, qty, time } header names that were read (a field the file lacks is absent)
//   hasTime          the file has a time column
//   days[]           every day with orders, oldest first: { day, orders, lines, units, oversize, fits, first, last } (oversize: rows above 1000 units; fits: the engine
//                    takes the day; "HH:MM" of the first and last order); an order belongs to the day of its last row; lines are rows, units are quantities (the engine's picks)
//   undated          { orders, units } of orders with a time but no date (clock times only), else null
//   busiest, normal  the days "YYYY-MM-DD" with most units and with the median units (the lower middle; the first and last day are left out
//                    of the median, since a file often starts or ends mid-day); normal is null with fewer than MIN_DAYS_NORMAL (5) days, and
//                    which "normal" is then an error; null without dates
//   shares           { normalOfBusiest } units of the normal day as a fraction of the busiest, or null
//   chosen           { day, by: "given" | "busiest" | "normal" | "largest", orders, lines, units } or null when the file has one day or no dates
//   text, changed    the CSV the engine reads: the file's own text when changed is false (one day, or none, nothing moved), else the
//                    header and the rows of the chosen day, whole orders, order numbers filled in, dates as YYYY-MM-DD HH:MM:SS
//   origin           minutes after midnight of the first order's clock time (the start, if rows were moved to it), or null
//   clamped          how many rows were moved to the start (placed on the day, before it)
//   workday          { start, cutoff, assumed: { start, cutoff }, roundTheClock, nightPct, carried }: the day of work as used. carried: orders of
//                    the day read placed after a cutoff (the day before, or late on a file's one day), waiting at the start. docs/design/workday.md
//   dateOnly         every time is a date without a clock time
//   leftOut, dateOrder, total   as readOrders: returns left out, the date order used, units in the whole file
//
// Size: MAX_ROWS (2,000,000) rows of the file, about 0.9 MB of memory per 1,000 rows and 4 s per million rows; the engine's limits (50,000
// units a day, 1,000 in a row) hold for the chosen day, not the file, so a month of 400,000 units is fine when its busiest day is 40,000.
// A day above them is an error that lists the days that fit; which: "largest" takes the busiest one that fits and the notes say so.
//
// For people.js (when its branch is merged): replace oneDay and readTimes by
//   const d = splitDays(textIn, { day: input.day, start, which: input.which ?? "largest", columns, dateOrder: input.dateOrder, sourceNote: info.note });
//   if (!d.ok) throw Error(d.errors[0]);   // then readOrders(d.text, warehouse, options) as before, with by-demand when its first try fails
//   answer notes: d.notes (print them), d.warnings; the run starts at d.origin (plus its own w0); "day" in the answer: d.chosen
// and add dateOrder next to skuMapping/columns in its input schema: TRIAL_SCHEMA.properties.orders.properties.dateOrder (spec.js).
// Proposed default which: "largest" (the busiest day the engine takes, with the normal day's share in the notes): pickers are hired
// for the peak, and the engine cannot take a wholesale peak of 94,000 units; "normal" is for a question about an ordinary week.
const { readTable, MAX_LINES, MAX_VISITS, MAX_QTY } = require("./orders");
const { format } = require("./csv");

const MAX_ROWS = 2000000, MIN_DAYS_NORMAL = 5;
// More than this share of orders placed 22:00 to 06:00: the times are when customers ordered, not when the shop works (docs/design/workday.md).
// NIGHT_MIN_ORDERS: fewer orders with a clock time say nothing by their share (one order over midnight in three is a late shift, not a web shop).
const NIGHT_MAX = 0.05, NIGHT_MIN_ORDERS = 20, NIGHT_FROM = 22 * 60, NIGHT_TO = 6 * 60, ROUND_START = 8 * 60;
const nextDay = (iso) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + 1)).toISOString().slice(0, 10);
const hhmm = (min) => `${String(Math.floor((min % 1440) / 60)).padStart(2, "0")}:${String(Math.floor(min % 60)).padStart(2, "0")}`;
const hms = (min) => { const s = Math.round(min * 60); return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
const clockOf = (t) => ((t % 1440) + 1440) % 1440;
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const pct = (x) => `${Math.round(x * 100)} %`;

/**
 * The day of work of every order: the one definition (splitDays and the room count, lab/lib/roomCount.js, both use it).
 * items: readTable's items. options: start, cutoff as for splitDays (minutes; cutoff 0 or 1440 is midnight).
 * -> { orders: Map order -> { time, day, clock, late }, start, cutoff, assumed: { start, cutoff }, roundTheClock, night }
 * An order belongs to the day of its last row; after the cutoff (late) to the next calendar day of a file of several days,
 * or it stays on a file's one day and waits at the start. Times round the clock: start and cutoff 08:00 when not given.
 */
function workdays(items, options = {}) {
  let start = options.start ?? null, cutoff = options.cutoff === undefined || options.cutoff === null ? null : options.cutoff % 1440 || 1440;
  // An order belongs to the day of its last row (the latest time; the first of equal ones), as readOrders counts its arrival.
  const last = new Map();
  for (const it of items) { const o = last.get(it.order); if (!o || it.time > o.time) last.set(it.order, { time: it.time, day: it.day, clock: it.w?.kind === "clock" ? it.time : it.w?.kind === "date" ? it.w.clock : null, late: false }); }
  // The day of work: the night share decides, once for the whole file, whether the times are a working day or customers' (docs/design/workday.md).
  // Orders placed before a given start are left out of the share: they wait for it whatever their time.
  const clocks = [...last.values()].map((o) => o.clock).filter((c) => c !== null && Number.isFinite(c)).map(clockOf).filter((c) => start === null || c >= start);
  const night = clocks.length ? clocks.filter((c) => c >= NIGHT_FROM || c < NIGHT_TO).length / clocks.length : 0, round = clocks.length >= NIGHT_MIN_ORDERS && night > NIGHT_MAX;
  const assumed = { start: false, cutoff: false };
  if (round) { if (start === null) { start = ROUND_START; assumed.start = true; } if (cutoff === null) { cutoff = start; assumed.cutoff = true; } }
  if (cutoff !== null && cutoff < 1440) {
    // After the cutoff: the next calendar day of a file of several days, or the start of a file's one day (last evening's orders).
    const dates = new Set([...last.values()].map((o) => o.day).filter((d) => d !== null));
    for (const o of last.values()) if (o.clock !== null && clockOf(o.clock) > cutoff) { o.late = true; if (o.day !== null && dates.size > 1) o.day = nextDay(o.day); }
  }
  return { orders: last, start, cutoff, assumed, roundTheClock: round, night };
}

function splitDays(text, options = {}) {
  const { day: given, which = "busiest", sourceNote } = options;
  let start = options.start ?? null, cutoff = options.cutoff === undefined || options.cutoff === null ? null : options.cutoff % 1440 || 1440;
  // What the engine takes in a day: 50,000 rows when a row is one visit (the default; what people and why run), else 50,000 units.
  const byVisit = options.countBy !== "units", cap = byVisit ? MAX_VISITS : MAX_LINES, capWords = byVisit ? `${MAX_VISITS} rows` : `${MAX_LINES} units`;
  if (!["busiest", "normal", "largest"].includes(which)) throw Error(`which must be "busiest", "normal" or "largest"`);
  const table = readTable(text, { columns: options.columns, dateOrder: options.dateOrder, keepBig: true });
  const { header, at, rows, items, warnings } = table;
  const columns = Object.fromEntries(Object.entries(at).map(([k, i]) => [k, header[i]]));
  const out = { ok: false, errors: table.errors, warnings, notes: [], columns, hasTime: at.time !== undefined, days: [], undated: null, busiest: null, normal: null,
    shares: null, chosen: null, stage: "day", text, changed: false, origin: start, clamped: 0, workday: null, dateOnly: false, leftOut: table.leftOut, dateOrder: table.dateOrder, total: table.total, readNotes: table.notes };
  if (rows.length > MAX_ROWS) table.errors.push(`${rows.length} rows; this tool reads up to ${MAX_ROWS} rows of a file. Cut the file into months and give one`);
  if (table.errors.length) { out.stage = "table"; return out; }
  out.ok = true;
  if (sourceNote) out.notes.push(sourceNote);
  if (!out.hasTime) {
    if (given) { out.ok = false; out.errors.push("day needs a time column with dates; this file has no time column"); }
    return out;
  }

  const wd = workdays(items, { start, cutoff }), last = wd.orders, assumed = wd.assumed, round = wd.roundTheClock, night = wd.night;
  start = wd.start; cutoff = wd.cutoff;
  const byDay = new Map(), undated = { orders: new Set(), units: 0 };
  for (const it of items) {
    const d = last.get(it.order).day;
    if (d === null) { undated.orders.add(it.order); undated.units += it.qty; continue; }
    let e = byDay.get(d);
    if (!e) byDay.set(d, e = { day: d, orders: new Set(), lines: 0, units: 0, oversize: 0, first: Infinity, last: -Infinity });
    e.orders.add(it.order); e.lines++; e.units += it.qty; if (it.qty > MAX_QTY) e.oversize++;
  }
  for (const [order, o] of last) if (o.day !== null) { const e = byDay.get(o.day), c = o.late ? (start ?? clockOf(o.time)) : clockOf(o.time); if (c < e.first) e.first = c; if (c > e.last) e.last = c; void order; }
  out.days = [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1)).map((e) => ({ day: e.day, orders: e.orders.size, lines: e.lines, units: e.units, oversize: e.oversize, fits: (byVisit ? e.lines : e.units) <= cap && e.oversize === 0, first: hhmm(e.first), last: hhmm(e.last) }));
  if (undated.orders.size) out.undated = { orders: undated.orders.size, units: undated.units };
  const days = out.days, byUnits = [...days].sort((a, b) => b.units - a.units || (a.day < b.day ? -1 : 1));
  if (days.length) {
    out.busiest = byUnits[0].day;
    // A normal day needs a middle: a file often starts or ends mid-day, so its first and last day are left out of the median, and what
    // remains must be three days at least. With 2 to 4 days there is no normal day to speak of, only the busiest.
    if (days.length >= MIN_DAYS_NORMAL) {
      const sorted = days.slice(1, -1).sort((a, b) => a.units - b.units || (a.day < b.day ? -1 : 1)), mid = sorted[Math.floor((sorted.length - 1) / 2)];
      out.normal = mid.day;
      out.shares = { normalOfBusiest: mid.units / byUnits[0].units };
    }
  }

  // Which day.
  let used = null, by = null;
  if (given && !days.some((d) => d.day === given)) {
    out.ok = false;
    out.errors.push(days.length ? `the file has no orders on ${given}; its days are ${days.map((d) => d.day).join(", ")}` : "day needs dates in the time column; this file has none");
    return out;
  }
  if (which === "normal" && !given && days.length > 1 && !out.normal) {
    out.ok = false;
    out.errors.push(`the file has orders on ${days.length} days, too few to say what a normal day is (it takes at least ${MIN_DAYS_NORMAL}); give a day, or ask for the busiest`);
    return out;
  }
  if (days.length > 1 || (given && days.length)) {
    used = given ?? (which === "normal" ? out.normal : which === "largest" ? (byUnits.find((d) => d.fits) ?? byUnits[0]).day : out.busiest);
    by = given ? "given" : which;
  }
  const rowsOf = used === null ? items : items.filter((it) => last.get(it.order).day === used);
  if (used !== null) {
    const d = days.find((x) => x.day === used);
    out.chosen = { day: used, by, orders: d.orders, lines: d.lines, units: d.units };
  }

  // The engine takes up to a number of rows (visits) or units a day, and MAX_QTY units in a row: that holds for the day chosen, not for the file.
  const units = rowsOf.reduce((n, it) => n + it.qty, 0), big = rowsOf.filter((it) => it.qty > MAX_QTY);
  const what = used === null ? "This day" : used;
  if ((byVisit ? rowsOf.length : units) > cap) {
    const fits = byUnits.filter((d) => d.fits).slice(0, 3), n = days.find((d) => d.day === out.normal);
    out.ok = false;
    out.errors.push(`${what} has ${byVisit ? `${plural(rowsOf.length, "row")} (each row is one visit; ${plural(units, "unit")})` : `${units} units (every unit counts as one pick)`}; this tool takes up to ${capWords} in a day. ` + (used === null ?
      "Give part of the day (the orders of the morning, say)." : fits.length ? `Days that fit: ${fits.map((d) => `${d.day} (${byVisit ? plural(d.lines, "row") : plural(d.units, "unit")})`).join(", ")}; ask for one of them with day${n && n.fits ? `, or for the normal day, ${out.normal}` : ""}.` :
      "No day of the file fits: give part of one day (the orders of the morning, say)."));
    return out;
  }
  if (big.length) {
    out.ok = false;
    out.errors.push(`${what} has ${plural(big.length, "row")} with more than ${MAX_QTY} units in one line (line ${big.slice(0, 3).map((it) => it.line).join(", ")}${big.length > 3 ? ", ..." : ""}); this tool takes up to ${MAX_QTY} units in a row. Cut those rows out of the file, or give another day.`);
    return out;
  }

  // The clock of what is kept, and what happens before the pickers start.
  const dated = rowsOf.some((it) => it.w.kind === "date"), plainClock = rowsOf.every((it) => it.w.kind === "clock");
  out.dateOnly = rowsOf.every((it) => it.w.kind === "date" && it.w.clock === null);
  const hasClock = (dated || plainClock) && !out.dateOnly;
  const moved = new Set(), carried = new Set(), lateOf = (it) => last.get(it.order).late;
  if (start !== null && hasClock) rowsOf.forEach((it, i) => { if (!lateOf(it) && rows[it.row].cells[at.time] !== "" && clockOf(it.time) < start) moved.add(i); });
  out.clamped = moved.size;
  const orderTimes = [...new Set(rowsOf.filter((it) => !lateOf(it)).map((it) => it.order))].map((o) => last.get(o).time).filter(Number.isFinite);
  const t0 = orderTimes.length ? Math.min(...orderTimes) : null;
  // Orders placed after a cutoff wait at the start; without a start, with the day's first own order (08:00 when the day has none).
  const waitAt = start ?? (t0 !== null ? clockOf(t0) : ROUND_START);
  if (hasClock) rowsOf.forEach((it, i) => { if (lateOf(it) && rows[it.row].cells[at.time] !== "") { moved.add(i); carried.add(it.order); } });
  out.origin = hasClock && carried.size ? waitAt : hasClock && t0 !== null ? (start !== null && moved.size ? start : clockOf(t0)) : start;
  out.workday = { start, cutoff, assumed, roundTheClock: round, nightPct: Math.round(night * 1000) / 10, carried: carried.size };

  out.changed = used !== null || moved.size > 0;
  if (out.changed) {
    const body = rowsOf.map((it, i) => {
      const cells = rows[it.row].cells.slice();
      cells[at.order] = it.order;
      if (at.qty !== undefined) cells[at.qty] = String(it.qty);
      if (cells[at.time] !== "") {
        if (moved.has(i)) cells[at.time] = lateOf(it) ? (it.w.kind === "date" ? `${last.get(it.order).day ?? it.w.day} ${hms(waitAt)}` : hhmm(waitAt)) : (it.w.day ? it.w.day + " " : "") + hhmm(start);
        else if (it.w.kind === "date") cells[at.time] = it.w.clock === null ? it.w.day : `${it.w.day} ${hms(it.w.clock)}`;
      }
      return cells;
    });
    out.text = format([header, ...body]);
  }

  // What the answer should say about the choice.
  const U = (n) => plural(n, "unit"), O = (n) => plural(n, "order");
  if (days.length > 1) {
    const b = byUnits[0], n = days.find((d) => d.day === out.normal), second = byUnits[1], span = `The file has orders on ${days.length} days (${days[0].day} to ${days.at(-1).day}). `;
    const c = out.chosen, skipped = by === "largest" && used !== b.day;
    const normalSentence = n ? `a normal day (${n.day}, the middle one) has ${pct(n.units / b.units)} of its units` : "";
    const few = n ? "" : ` ${days.length} days are too few to say what a normal day is (it takes at least ${MIN_DAYS_NORMAL}), so only the busiest day is answered.`;
    let said;
    if (used === null) said = "";
    else if (skipped) said = `Your busiest day, ${b.day}, has ${U(b.units)} in ${plural(b.lines, "row")}, more than the ${capWords} this tool takes in a day; this is the busiest day that fits, ${used}: ${U(c.units)} in ${O(c.orders)}.` + (n ? ` A normal day (${n.day}, the middle one) has ${pct(n.units / b.units)} of the busiest day's units.` : "");
    else if (by === "busiest" || by === "largest") said = `This is your busiest day, ${used}: ${U(c.units)} in ${O(c.orders)}` + (n ? `; ${normalSentence}.` : ".");
    else if (by === "normal") said = `This is a normal day (the middle one), ${used}: ${U(c.units)} in ${O(c.orders)}, ${pct(c.units / b.units)} of your busiest day, ${b.day}, with ${U(b.units)}.`;
    else said = `This is ${by === "given" ? "the day you gave" : "a normal day"}, ${used}: ${U(c.units)} in ${O(c.orders)}; your busiest day is ${b.day} with ${U(b.units)}` + (n ? `, and ${normalSentence}.` : ".");
    out.notes.push(span + said + (used === null || n ? "" : few));
    if (n && second.units > 0 && b.units >= 2 * second.units) out.notes.push(`${b.day} stands out: it has ${(b.units / second.units).toFixed(1)} times the units of the next busiest day, so a normal day is the better guide to an ordinary week.`);
  }
  // Orders with a clock time and no date: with one day they are that day's; with several they belong to none of them, so the day cut leaves them out.
  if (out.undated && days.length) {
    const u = out.undated, one = u.orders === 1;
    out.notes.push(days.length === 1 ? `${O(u.orders)} (${U(u.units)}) ${one ? "has" : "have"} a clock time but no date; ${one ? "it is" : "they are"} counted with the file's one day.` :
      `${O(u.orders)} (${U(u.units)}) ${one ? "has" : "have"} a clock time but no date, so ${one ? "it belongs" : "they belong"} to no day; ${one ? "it is" : "they are"} left out of ${used === null ? "the day cut" : used}.`);
  }
  return out;
}

/**
 * split: splitDays' result for the whole file (days, normal, busiest). input: { day, which } as the user gave them.
 * Returns { asks, reason, error }: asks is [{ role: "normal" | "busiest" | "given" | "both", day, units, orders }], normal first.
 *   reason: "given" (day asked for), "which" (which asked for), "single" (one day or none: nothing to choose), "few" (2 to 4 days: no normal day,
 *   the busiest only), "same" (the normal day is the busiest the engine takes: one answer for both), "normal-too-big" (the normal day does
 *   not fit the engine: the busiest only), or null (two days answered).
 */
function plan(split, { day, which } = {}) {
  const days = split.days, info = (d, role) => ({ role, day: d.day, units: d.units, orders: d.orders });
  if (day) {
    const d = days.find((x) => x.day === day);
    return d ? { asks: [info(d, "given")], reason: "given", error: null } : { asks: [], reason: "given", error: `the file has no orders on ${day}; its days are ${days.map((x) => x.day).join(", ")}` };
  }
  if (days.length < 2) return { asks: [], reason: "single", error: null };
  const byUnits = [...days].sort((a, b) => b.units - a.units || (a.day < b.day ? -1 : 1)), largest = byUnits.find((d) => d.fits);
  if (!largest) return { asks: [], reason: null, error: "no day of the file fits the engine: give part of one day (the orders of the morning, say)" };
  const normal = split.normal ? days.find((d) => d.day === split.normal) : null;
  if (which) {
    const d = which === "normal" ? normal : which === "busiest" ? byUnits[0] : largest;
    if (!d) return { asks: [], reason: "which", error: `the file has ${days.length} days, too few to say what a normal day is (it takes at least ${MIN_DAYS_NORMAL}); give a day, or ask for the busiest` };
    return { asks: [info(d, which === "normal" ? "normal" : "busiest")], reason: "which", error: null };
  }
  if (!normal) return { asks: [info(largest, "busiest")], reason: "few", error: null };
  if (!normal.fits) return { asks: [info(largest, "busiest")], reason: "normal-too-big", error: null };
  if (normal.day === largest.day) return { asks: [info(largest, "both")], reason: "same", error: null };
  return { asks: [info(normal, "normal"), info(largest, "busiest")], reason: null, error: null };
}

module.exports = { splitDays, workdays, plan, MAX_ROWS, MIN_DAYS_NORMAL, NIGHT_MAX };
