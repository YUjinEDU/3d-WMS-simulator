"use strict";
// The question behind `people` and `why`, in one place: the order file, the day (or days) of it, the clock, the deadline, what is said about
// the file, and the base job. Pure like crew.js and orderDay.js: text and options in, data out; the warehouse is handed in (the tool builds it),
// nothing here reads a file or starts the engine, so the browser can use it as it is.
//
//   const q = open({ text, encoding, note }, input, warehouse);   // the file once: its days, which to answer, the options
//   for (const ask of q.asks) {                                   // the day(s) to answer, normal day first; [null] for a file of one day
//     const day = q.forDay(ask);                                  // that day's text, clock, arrivals; throws a sentence when the file is unusable
//     const deadline = q.deadlineOf(day, "first order");          // minutes after minute 0, or null
//     const job = q.base(file, day, { packers, pickers });        // the job for freeze(); `file` is where the tool saved day.text (or the file itself)
//     const said = q.fileSentences(words, day, { noStart: true }) // the sentences about the file for the "Assumed:" list
//   }
//
// input (what the user gave): start, cutoff, day, which ("normal" | "busiest"), deadline, columns, skuMapping, dateOrder, linesPerWave, waveWindowMin, unitSec.
// One file of one day gives one ask, null, and the same text, clock and sentences the tools had before; a file of several days is cut by
// orderDay.js, and crewDays.plan decides which days are answered.
const { readOrders, DEFAULTS } = require("./orders");
const { VISIT_UNIT_SEC } = require("../../src/core/sim/visitUnit"); // the measured default the engine uses
const { splitDays } = require("./orderDay");
const { plan } = require("./crewDays");
const { readingSentence, columnsSetting } = require("./columns");

const CLOCK = /^(\d{1,2}):(\d{2})$/;
const clockMin = (s) => { const m = CLOCK.exec(s); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null; };
const hhmm = (min) => `${String(Math.floor((min % 1440) / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** readOrders on a text, then by demand when the SKUs are none of the warehouse's; throws one sentence listing what is wrong. */
function readTimes(textIn, warehouse, options) {
  // A row is one visit (the base job's lineRule): the size limit counts rows, as splitDays does, not the units a row holds. (countBy is not an option of the trial, so it is added here.)
  let read = readOrders(textIn, warehouse, { ...options, countBy: "visits" }), mapping = false;
  if (!read.ok && options.skuMapping === undefined) {
    const mapped = readOrders(textIn, warehouse, { ...options, countBy: "visits", skuMapping: "by-demand" });
    if (mapped.ok) [read, mapping] = [mapped, true];
    else if (read.errors.every((e) => /not in this warehouse/.test(e))) read = mapped;
  }
  if (!read.ok) {
    const e = Error((`this order file cannot be used yet:\n- ${read.errors.join("\n- ")}${read.errorCount > read.errors.length ? `\n- and ${read.errorCount - read.errors.length} more` : ""}\n`
      + ((read.ask ?? []).some((a) => a?.option) ? "" : `Fix these rows, or name your columns with ${columnsSetting({ order: "Order No", sku: "Item" })}; check_orders shows how the file is read.`)).replace(/\n$/, "")); 
    e.ask = read.ask ?? []; // what is not clear, as data: the columns that could be it and the setting that settles it
    throw e;
  }
  return { read, mapping };
}

// How many of a typical item fit where one shoe box (33 x 20 x 12 cm) fits on the trolley: the engine's unitsPerBox,
// asked as such (a manager can answer it; docs/design/people-review.md). 0.5: an item takes two places; 1 when not
// given (the model's own shoe box). Parcels and cartons hold the same multiple (cartonRule "space"). A wave closes at
// 24 shoe boxes' worth (the dataset's own trips), a trip at the trolley's 27.
const PER_SHOE_BOX = Object.freeze([0.5, ...Array.from({ length: 24 }, (_, i) => i + 1)]);
function itemSpace(input) {
  const unitsPerBox = input.perShoeBox ?? 1;
  return { perShoeBox: input.perShoeBox ?? null, unitsPerBox, linesPerWave: input.linesPerWave ?? Math.min(500, Math.round(DEFAULTS.linesPerWave * unitsPerBox)) };
}

// The day of work as data for the answer and the page (null: the calendar day, from the first order, as before; nothing is said).
function workdayOf(wd, orders, oneDay) {
  if (!wd || (!wd.roundTheClock && wd.cutoff === null)) return null;
  return { start: wd.start === null ? null : hhmm(wd.start), cutoff: wd.cutoff === null ? null : wd.cutoff === 1440 ? "24:00" : hhmm(wd.cutoff), assumed: { ...wd.assumed },
    roundTheClock: wd.roundTheClock, nightPct: wd.nightPct, carried: wd.carried, orders, oneDay };
}

function open(source, input, warehouse) {
  const { text, encoding = null, note } = source;
  const start = input.start === undefined ? null : clockMin(input.start);
  if (input.start !== undefined && start === null) throw Error(`start "${input.start}" is not a clock time like 08:00`);
  // cutoff: orders placed until then go out that day (docs/design/workday.md); 24:00 and 00:00 are midnight, the calendar day.
  const cutoff = input.cutoff === undefined ? null : input.cutoff === "24:00" ? 1440 : clockMin(input.cutoff);
  if (input.cutoff !== undefined && cutoff === null) throw Error(`cutoff "${input.cutoff}" is not a clock time like 15:00`);
  const size = itemSpace(input), options = { ...(input.columns && { columns: input.columns }), ...(input.skuMapping && { skuMapping: input.skuMapping }), ...(input.dateOrder && { dateOrder: input.dateOrder }),
    linesPerWave: size.linesPerWave, waveWindowMin: input.waveWindowMin ?? DEFAULTS.waveWindowMin };
  const cut = (extra) => splitDays(text, { start, cutoff, columns: input.columns, dateOrder: input.dateOrder, sourceNote: note, ...extra });
  const refuse = (d) => { if (d.stage === "table") readTimes(text, warehouse, options); throw Error(d.errors[0]); }; // rows the reader refuses are worded by it
  // The whole file once, at its largest day that fits; that gives the days, and the answer for the file of one day or the one day asked for.
  const first = cut({ day: input.day, which: input.which === "normal" ? "normal" : "largest" });
  if (!first.ok) refuse(first);
  const chosen = plan(first, { day: input.day, which: input.which });
  if (chosen.error) throw Error(chosen.error);
  const asks = chosen.asks.length ? chosen.asks : [null];
  const days = first.days;

  return {
    options, start, cutoff, encoding, note, split: first, plan: chosen, asks,
    /** The text, clock and arrivals of one ask (null: the file's only day). */
    forDay(ask) {
      const d = ask === null || (first.chosen && ask.day === first.chosen.day) ? first : cut({ day: ask.day });
      if (!d.ok) refuse(d);
      const { read, mapping } = readTimes(d.text, warehouse, options), timeColumn = read.columns.time ?? null;
      // The reader's own warnings about the file as it came, then what it said about the day (the day's text no longer holds returns or repeated headers).
      const warnings = [...d.warnings, ...read.warnings.filter((x) => !d.warnings.includes(x))], notes = [...new Set([...(d.readNotes ?? []), ...(read.notes ?? [])])]; // notes: what was read on a doubt; in the reading line, not again among the warnings
      // The engine's minute 0 is the first wave going out (engine.js ordersFor), which can be later than the first order.
      const w0 = read.waves[0].atMin, arrivals = read.waves.map((w) => ({ atMin: w.atMin - w0, lines: w.orders.reduce((n, o) => n + o.lines.length, 0) }));
      const pairsOf = new Map(); // order id -> its pairs, from the day's waves (summarize needs it to tell which orders were packed)
      for (const wv of read.waves) for (const o of wv.orders) pairsOf.set(String(o.id), (pairsOf.get(String(o.id)) ?? 0) + o.lines.length);
      const lastArrival = timeColumn ? arrivals.at(-1).atMin : 0;
      const origin = d.origin !== null && timeColumn && !d.dateOnly ? d.origin + w0 : d.origin;
      const pairsIn = arrivals.reduce((n, w) => n + w.lines, 0), hours = Math.min(24, Math.ceil(lastArrival / 60 + Math.max(8, pairsIn / 150)));
      // A day of a two-day answer is named by its role (a normal day, the busiest), not as a day the user chose.
      const used = d.chosen, by = ask && (ask.role === "normal" || ask.role === "busiest") ? ask.role : used && used.by === "largest" && used.day === d.busiest ? "busiest" : used?.by;
      return {
        // The day of work as cut (orderDay.js): said in the answer's first lines when it is not the calendar day from the first order.
        workday: workdayOf(d.workday, d.chosen ? d.chosen.orders : read.summary.orders, days.length <= 1),
        role: ask?.role ?? null, reading: readingSentence({ reading: read.reading, seen: read.seen, notes }), text: d.text, changed: d.changed, read, mapping, timeColumn, origin, readNotes: notes, clamped: d.clamped, dateOnly: d.dateOnly, w0, arrivals, pairsOf, lastArrival, hours, warnings,
        day: used && { used: used.day, by, all: days.map((x) => ({ day: x.day, lines: x.units })), units: used.units, orders: used.orders },
        notes: d.notes.filter((n) => n !== note && !/^The file has orders on/.test(n)), // the sheet, the days and "stands out" are said elsewhere; what is left is about rows
      };
    },
    /** The deadline in minutes after minute 0 of the day; `what` names the first thing it must come after, in the sentence refusing it. */
    deadlineOf(day, what = "first order") {
      if (input.deadline === undefined) return null;
      let deadline;
      if (typeof input.deadline === "number" || /^\d+(\.\d+)?$/.test(input.deadline)) deadline = Number(input.deadline);
      else {
        const c = clockMin(input.deadline);
        if (c === null) throw Error(`deadline "${input.deadline}" is not a clock time like 11:30 or a number of minutes`);
        if (day.origin === null) throw Error(`the file has no clock times, so "${input.deadline}" has no meaning yet: give start (e.g. 08:00), or the deadline in minutes after the start`);
        deadline = c - day.origin;
      }
      if (!(deadline > 0)) throw Error(`the deadline ${input.deadline} is not after the ${what}${day.origin === null ? "" : ` at ${hhmm(day.origin)}`}`);
      return deadline;
    },
    /** The job for freeze(): the orders are the day's text (file: where it is kept), a row is one visit, nobody refills (the user gives orders, not stock). */
    base(file, day, { packers, pickers } = {}) {
      return { orders: { file, ...options, ...(day.mapping && { skuMapping: "by-demand" }) }, release: { mode: day.timeColumn ? "arrivals" : "asap" }, packers, hours: day.hours, forklifts: 0,
        ...(pickers !== undefined && { pickers }), rules: { stockRule: "enough", lineRule: "visit", breakRule: "due", cartonRule: "space", ...(input.unitSec !== undefined && { unitSec: input.unitSec }), ...(size.unitsPerBox !== 1 && { unitsPerBox: size.unitsPerBox }) } };
    },
    /** The options the answer's sentences are about and the user did not give, as data: [{ option, example }]. The command line prints them as
     *  its last line ("You can also say: --start 08:00 ..."); the page has its own fields. In the order the sentences come. */
    also(day) {
      const clock = day.timeColumn && day.origin !== null && !day.dateOnly, other = day.day && day.day.all.find((x) => x.day !== day.day.used);
      return [...(other && input.day === undefined ? [{ option: "day", example: other.day }] : []), ...(clock && input.start === undefined ? [{ option: "start", example: "08:00" }] : []),
        ...(clock && input.cutoff === undefined && day.workday ? [{ option: "cutoff", example: "15:00" }] : []),
        ...(day.read.columns.qty !== undefined && input.unitSec === undefined ? [{ option: "unitSec", example: "4.3" }] : []), ...(size.perShoeBox === null ? [{ option: "perShoeBox", example: "2" }] : [])];
    },
    /** What the answer says about the file (after the stock and layout sentences): the sheet, the day, the clock, the start, the SKUs, the encoding, the reader's warnings, units, waves. */
    fileSentences(w, day, { noStart = false, at } = {}) {
      const k = day.origin !== null, clock = at ?? ((min) => (k ? w.clock(day.origin + min) : w.duration(min)));
      // What the owner can change, by how much it can move the answer (item size, the day of work, a row's time, the day), then how the file was read.
      // "Every order has the same time" is the reader's sentence about release modes: untrue when the orders waited for the start of the day of work.
      const warned = day.warnings.filter((x) => !/^No time column|^Orders span/.test(x) && !(day.readNotes ?? []).includes(x) && !(day.workday && /^Every order has the same time/.test(x)));
      return [w.space(size.perShoeBox, size.unitsPerBox), ...(day.workday ? [w.workdayDetail(day.workday)] : []),
        ...(day.workday?.assumed.start ? [] : day.clamped ? [w.startClamp(input.start, day.clamped)] : noStart && day.timeColumn && k && !input.start ? [w.noStart(clock(0))] : []),
        ...(day.read.columns.qty !== undefined ? [w.units(input.unitSec ?? VISIT_UNIT_SEC, input.unitSec !== undefined)] : []), ...(day.day ? [w.day(day.day.used, day.day.by, day.day.all)] : []),
        w.waves(options.linesPerWave, options.waveWindowMin, size.unitsPerBox),
        ...(note ? [note] : []), ...day.notes, day.dateOnly ? w.dateOnly(day.timeColumn) : day.timeColumn ? w.timesFrom(day.timeColumn, clock(0)) : w.noTimes(input.start ?? null),
        ...(day.mapping ? [w.mapping] : []), ...(encoding ? [w.encoding(encoding)] : []), ...warned];
    },
  };
}

module.exports = { open, readTimes, clockMin, hhmm, itemSpace, workdayOf, PER_SHOE_BOX };
