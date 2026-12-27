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
// input (what the user gave): start, cutoff, day, which ("normal" | "busiest"), deadline, columns, skuMapping, dateOrder, linesPerWave, waveWindowMin, unitSec;
// room (the visitor's own room, docs/design/two-rooms.md "people in the visitor's own room"): text as the rooms tool's --now
// ("aisles=8 length=12 shelves=5 carry=24", read by rooms.js readRoom) or a plain object { aisles, aisleLengthM, aisleWidthM,
// levels, productsPerShelf, products, carry, pace } checked by the same limits; products (a number): how many products are kept.
// With a room the warehouse is the file's own products (roomFill.js; the one handed in is not used), each day gets day.room
// (the placement and what is said about it) and base() builds the block layout with tripUnits = carry. pace (order lines one
// person picks in an hour) becomes the engine's seconds a pick (settings.pickSec) by the arithmetic of lab/lib/pace.js on the
// day's count; without it the engine's own draws, and day.room.data.pace says what that is in lines an hour here.
// One file of one day gives one ask, null, and the same text, clock and sentences the tools had before; a file of several days is cut by
// orderDay.js, and crewDays.plan decides which days are answered.
const { readOrders, readTable, DEFAULTS } = require("./orders");
const { VISIT_UNIT_SEC } = require("../../src/core/sim/visitUnit"); // the measured default the engine uses
const { splitDays } = require("./orderDay");
const { plan } = require("./crewDays");
const { readingSentence, columnsSetting } = require("./columns");
const { fillRoom, productsWarehouse } = require("./roomFill");
const { readRoom, RoomError, partsOf, numberingOf, WAYS, MARGIN } = require("./rooms");
const rc = require("./roomCount");
const { TOTE_UNITS, ORDERS_A_TRIP } = rc;
const { placeList } = require("./roomWhere");
const { listWhere, listOn } = require("./listPlace");
const pace = require("./pace");
const { roomHolds } = require("../../src/core/sim/floorPlan");

// The object form's keys, as readRoom names them: the same limits and the same refusals as the text.
const OBJECT_KEYS = { aisleLengthM: "length", aisleWidthM: "width", levels: "shelves", productsPerShelf: "perShelf" };
/** The room as given (text or object) -> readRoom's answer; throws a RoomError (roomWords.js errorWords words it). */
// base: the room now, when spec is only what changes (then=, as rooms --then).
function roomOf(spec, opts = {}, base = null) {
  if (spec && typeof spec === "object" && !Array.isArray(spec)) return readRoom(Object.fromEntries(Object.entries(spec).map(([k, v]) => [OBJECT_KEYS[k] ?? k, v])), base, opts);
  if (typeof spec !== "string") throw new RoomError("notPair", { token: String(spec) });
  return readRoom(spec, base, opts);
}

/**
 * The shop's own list of where each product stands (source.where: { text }, the list's text; input.whereColumns, parts,
 * numbering as the rooms tool takes them), read and put against the whole order file as `rooms --where` does (locations.js,
 * roomWhere.js): the same reader, the same questions back and the same refusals (RoomError codes of roomWords.js). -> null
 * without a list, else { where (whereOf), way (how the bays run: given, or the first of rooms.js WAYS), wayGiven }.
 */
function listOf(source, input, text, read) {
  if (!source.where) {
    if (input.parts !== undefined || input.numbering !== undefined) throw new RoomError("needsWhere", { key: input.parts !== undefined ? "parts" : "numbering" });
    return null;
  }
  if (input.room === undefined) throw new RoomError("whereNeedsRoom", {});
  partsOf(input.parts); numberingOf(input.numbering); // a wrong --parts or --numbering is refused before the order file is read
  const table = readTable(text, { ...read, keepBig: true });
  if (table.errors.length) return { unread: table.errors }; // the order file's own refusal comes first, from its reader (open)
  return listWhere(source.where.text, table.items, { parts: input.parts, numbering: input.numbering, columns: input.whereColumns });
}
/**
 * The pace in a filled room (roomFill.js): the lines an hour asked (or null) and the seconds a pick they give, the engine's own
 * lines an hour here, and the most and least the room allows with this carrier. A pace outside them is refused in words; on: the day
 * it is counted on, said in the refusal when the file has several (people and why count it on the same day: q.paceDay).
 */
const round = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
function paceIn(fill, asked, carry, unitSec, fixed = null, on = null) {
  const { parts, own: mean, ...b } = pace.paceHere(fill.day, fill.count, carry, unitSec), own = round(mean);
  if (asked === undefined) return { given: false, perHour: own, pickSec: null, own, lo: round(b.lo), hi: round(b.hi) };
  // The same people on every day answered: the seconds a pick found on the first day (the normal one) are kept for the next.
  if (fixed !== null) return { given: true, perHour: asked, pickSec: fixed, own, lo: round(b.lo), hi: round(b.hi), on: round(pace.perHourFor(parts, fixed)), slow: fixed > pace.PICK_SEC.slow };
  const s = pace.pickSecFor(parts, asked);
  if (s === null) throw new RoomError(asked > b.hi ? "paceHigh" : "paceLow", { pace: asked, lo: Math.ceil(b.lo), hi: Math.floor(b.hi), carry, day: on }, false);
  return { given: true, perHour: asked, pickSec: round(s, 2), own, lo: round(b.lo), hi: round(b.hi), slow: s > pace.PICK_SEC.slow };
}

// Where the products stand, as roomCount's rules: by the file's other days, or in no order on one map (a file of one day has no other days).
const SCATTER_SEED = 1;
function placesFor(products, oneDay) {
  const rule = products === "unknown" ? "beside-packing" : products, given = products !== "unknown";
  if (rule === "scattered" || oneDay) return { rule: "scattered", given, oneDay: oneDay && rule !== "scattered", seed: SCATTER_SEED, count: { rule: "scattered", seed: SCATTER_SEED } };
  return { rule, given, oneDay: false, seed: null, count: rule === "fronts" ? { rule: "fronts" } : { rule: "sellers" } };
}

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

function open(source, input, warehouseIn) {
  const { text, encoding = null, note } = source;
  const read = { columns: input.columns, dateOrder: input.dateOrder };
  const list = listOf(source, input, text, read), unread = list?.unread ?? null, listed = unread ? null : list;
  // With a list, its aisles and shelves are the room's until typed, and bay= counts its bays (as rooms --where).
  const listBays = listed ? ((listed.way.sides === "odd-even") ? listed.where.room.bays.parity : listed.where.room.bays.along) : null;
  // An order file its reader refuses is refused first: without it the list gives no aisles, and the room's own refusal would hide the file's.
  const listOpts = listed ? { defaults: { aisles: listed.where.room.aisles, shelves: listed.where.room.shelves }, bays: listBays } : {};
  if (input.then !== undefined && input.room === undefined) throw new RoomError("thenNeedsRoom", {});
  // The answer for a changed room: the room now with then= (as rooms --then, only what changes), or the changed room with the
  // room now in it as roomNow (an object, as the page's form sends it). The products are placed in the room now, by its rule or
  // the list, and carried into the changed room as the rooms tool carries them (roomCount carryInto, in roomFill); the seconds
  // a pick are found in the room now (the same people and goods). target: the rule the change places the products by, if any.
  const asked = input.room === undefined || unread ? null : input.room, withNow = asked && typeof asked === "object" && !Array.isArray(asked) && asked.roomNow !== undefined;
  let room = null, before = null, target = null;
  if (withNow) {
    const { roomNow, ...changedSpec } = asked, closed = changedSpec.products === "closed-up";
    if (closed) delete changedSpec.products; // closed up is a change of the room now's products, not a rule of a room alone
    before = roomOf(roomNow, listOpts); room = roomOf(changedSpec, listOpts);
    // the page gives the changed room the room now's rule when the change is not one of where products stand
    target = closed ? "closed-up" : changedSpec.products !== undefined && room.products !== before.products ? room.products : null;
  } else if (asked !== null) {
    room = roomOf(asked, listOpts);
    if (input.then !== undefined) { const t = roomOf(input.then, listOpts, room); before = room; room = { ...t, notes: [...before.notes, ...t.notes] }; target = t.values.products; }
  }
  const products = before ? before.products : room?.products;
  if (listed && room.values.shelves !== listed.where.room.shelves) room.notes.push({ code: "listShelves", list: listed.where.room.shelves, room: room.values.shelves });
  if (room && input.perShoeBox !== undefined) throw new RoomError("perShoeBoxRoom", {});
  if (input.products !== undefined && !room) throw new RoomError("productsNeedRoom", {});
  const warehouse = room || unread ? productsWarehouse(text, read) : warehouseIn, carry = room ? room.values.carry ?? TOTE_UNITS : null;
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
  if (unread) throw Error(`orders: ${unread.join("; ")}`); // the day's reader took what the table's did not: still the table's sentence
  const chosen = plan(first, { day: input.day, which: input.which });
  if (chosen.error) throw Error(chosen.error);
  const asks = chosen.asks.length ? chosen.asks : [null];
  const days = first.days;
  // The room filled with the whole file's products for one day (roomFill.js): its day of work as people's (start, cutoff), its trips by what people carry.
  // fitIn: the fill of the room the seconds a pick are found in, when not the room answered (its lines an hour are then said for this room).
  // on: the day it is counted on, said in a refusal when the file has several (q.paceDay).
  const paceOnce = (fill, fitIn, on) => {
    const at = days.length > 1 ? on : null;
    if (fitIn && pickSec === null && room.values.pace !== undefined) pickSec = paceIn(fitIn(), room.values.pace, carry, input.unitSec, null, at).pickSec;
    const p = paceIn(fill, room.values.pace, carry, input.unitSec, pickSec, at);
    if (p.pickSec !== null) pickSec = p.pickSec;
    return fitIn && p.given ? { ...p, roomNow: true } : p;
  };
  let pickSec = null; // the visitor's pace as seconds a pick, found on the first day answered and kept (paceIn)
  const roomFor = (d) => {
    if (!room) return null;
    const kept = input.products ?? null, withKept = (r) => ({ ...r, ...(kept && { productsKept: kept }) }), form = withKept(room.room);
    // The list on the room it describes: the room now when the answer is for a changed one.
    const listRoom = before ? before.room : room.room, placed = listed ? listOn(listed, listRoom) : null;
    if (placed && !placed.ok) throw new RoomError(placed.problem === "aisles" ? "listAisles" : "listFull", { list: listed.where.room.aisles, room: listRoom.aisles });
    const pl = placed ? { rule: "given", given: true, oneDay: false, seed: null, count: { rule: "given", list: placed.list } } : placesFor(products, days.length <= 1);
    // A change that places the products by a rule of its own (rooms: a rule typed again for the same products moves them as anew).
    const same = target !== null && target !== "closed-up" && !placed && (target === "unknown" ? "beside-packing" : target) === (products === "unknown" ? "beside-packing" : products);
    const own = target === null || same ? null : target === "closed-up" ? { rule: "closed-up", given: true, oneDay: false, seed: null } : placesFor(target, days.length <= 1);
    const from = before && { room: withKept(before.room), keep: target === null, target: own ? (own.rule === "closed-up" ? "closed-up" : own.count) : null };
    const fill = fillRoom(form, text, { day: d.chosen?.day ?? null, places: pl.count, read, start, cutoff, toteUnits: carry, from });
    if (fill.before && !fill.before.count.ok) throw Error("room now: " + (fill.before.count.problems.join("; ") || "the count could not place the products"));
    // With a list, when the changed room no longer has the list's room: said (the products went over in their order along the walk).
    const listGone = before && placed && !own && !fill.kept && !listOn(listed, room.room).ok ? { list: listed.where.room.aisles, room: room.room.aisles } : null;
    const shown = own ?? pl;
    // A building given that the room does not fit is refused as the rooms tool refuses it (not run in a room that is not there).
    const f = fill.count.fit, g = fill.count.geometry;
    if (f.fitsBuilding === false) throw new RoomError("buildingFit", { unit: room.unit, fit: { ...f, leftM: f.building ? { across: f.building.widthM - g.widthM, depth: f.building.depthM - g.depthM } : null, change: fill.count.change?.best ?? null } });
    return { layout: fill.layout, data: { form: room.values, unit: room.unit, notes: room.notes, carry, carryGiven: room.values.carry !== undefined, pace: paceOnce(fill, fill.before && (() => fill.before), d.chosen?.day ?? null), linesPerWave: options.linesPerWave, waveWindowMin: options.waveWindowMin,
      orderCap: ORDERS_A_TRIP, byOrders: fill.day.byOrders, trips: fill.day.trips.length, mostTrips: fill.count.occupancy.mostTrips,
      places: { rule: shown.rule, given: shown.given, oneDay: shown.oneDay, seed: shown.seed, ...(fill.kept && { tableFrom: before.values.packing ?? "middle" }), ...(listGone && { listGone }) },
      ...(placed && { where: whereData(listed, placed, before ? withKept(before.room) : form, fill.before ?? fill) }), products: fill.count.fit.products, kept: kept && kept > fill.count.fit.products ? kept : null, slow: null } };
  };

  // The crew the room has room for (floorPlan.js roomHolds: the packing tables and waiting places inside its width), or null in the
  // dataset's warehouse: the people answer searches no larger crew (two-rooms.md, "the room holds its crew").
  const holds = room ? roomHolds({ aisles: room.room.aisles, aisleWidth: room.room.aisleWidthM, packing: "front-" + (room.room.packing ?? "middle") }) : null;
  return {
    options, start, cutoff, encoding, note, split: first, plan: chosen, asks, room, holds,
    /** The day a pace given in the room is counted on: the first one answered (people's normal day), whichever day a tool then
     * answers, so that people and why take the same pace to the same seconds a pick and refuse the same paces. */
    paceDay() { return room && room.values.pace !== undefined && pickSec === null && asks.length > 1 ? this.forDay(asks[0]) : null; },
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
        room: roomFor(d), role: ask?.role ?? null, reading: readingSentence({ reading: read.reading, seen: read.seen, notes }), text: d.text, changed: d.changed, read, mapping, timeColumn, origin, readNotes: notes, clamped: d.clamped, dateOnly: d.dateOnly, w0, arrivals, pairsOf, lastArrival, hours, warnings,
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
        ...(pickers !== undefined && { pickers }), ...(day.room && { layout: day.room.layout }),
        rules: { stockRule: "enough", lineRule: "visit", breakRule: "due", cartonRule: "space", ...(input.unitSec !== undefined && { unitSec: input.unitSec }), ...(size.unitsPerBox !== 1 && { unitsPerBox: size.unitsPerBox }), ...(day.room && { tripUnits: carry }), ...(day.room?.data.pace.pickSec != null && { pickSec: day.room.data.pace.pickSec }) } };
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
      return [...(day.room ? [] : [w.space(size.perShoeBox, size.unitsPerBox)]), ...(day.workday ? [w.workdayDetail(day.workday)] : []),
        ...(day.workday?.assumed.start ? [] : day.clamped ? [w.startClamp(input.start, day.clamped)] : noStart && day.timeColumn && k && !input.start ? [w.noStart(clock(0))] : []),
        ...(day.read.columns.qty !== undefined ? [w.units(input.unitSec ?? VISIT_UNIT_SEC, input.unitSec !== undefined)] : []), ...(day.day ? [w.day(day.day.used, day.day.by, day.day.all)] : []),
        ...(day.room ? [] : [w.waves(options.linesPerWave, options.waveWindowMin, size.unitsPerBox)]), // a room: the tote's sentences are the room's (peopleRoomWords.js)
        ...(note ? [note] : []), ...day.notes, day.dateOnly ? w.dateOnly(day.timeColumn) : day.timeColumn ? w.timesFrom(day.timeColumn, clock(0)) : w.noTimes(input.start ?? null),
        ...(day.mapping ? [w.mapping] : []), ...(encoding ? [w.encoding(encoding)] : []), ...warned];
    },
  };
}

// The slow case of a room (layout-study.md section 9): people lose COMPANY_SEC whenever somebody else is in their aisle. It
// changes the crew when the crew then misses the deadline, or one more picker then saves more than the answer's "little".
// slow: [{ pickers, summary (crew.js summarize) }] of the crew and one picker more, every seed; null when it changes nothing.
const COMPANY_SEC = 6;
function slowChanges(question, decision, slow) {
  const n = decision.shown, here = slow.filter((t) => t.pickers === n), up = slow.filter((t) => t.pickers === n + 1);
  if (!here.length || !up.length || here.concat(up).some((t) => !t.summary.finished)) return null;
  const mean = (xs) => xs.reduce((a, t) => a + t.summary.packedAt, 0) / xs.length, a = mean(here), b = mean(up);
  const late = question.deadline !== null && a > question.deadline, saves = a - b, worth = saves > (decision.rule?.little ?? Infinity);
  return late || worth ? { was: n, pickers: n + 1, saves: Math.round(saves * 10) / 10, little: decision.rule?.little ?? null, late } : null;
}

// What is said about the list: how many products stand where it has them, were moved (their shelf full), have no place; how
// the bays were taken, and, when not given, how far the other ways move the walking of this day (the count, place by place).
function whereData(listed, placed, form, fill) {
  const w = listed.where, base = fill.count.walking.metres;
  let lo = 0, hi = 0;
  if (!listed.wayGiven) for (const way of [...WAYS, ...(w.several ? [{ ...WAYS[0], several: "farthest" }] : [])]) {
    const p = placeList(w, form, way);
    if (!p.ok) continue;
    const c = rc.countRoom(form, fill.day, { rule: "given", list: p.list });
    if (c.ok) { const pct = (c.walking.metres - base) / base; lo = Math.min(lo, pct); hi = Math.max(hi, pct); }
  }
  return { placed: w.places.size, unplaced: w.unplaced.length, moved: placed.moved, several: w.several, notFollowing: w.notFollowing.length, notFollowingFirst: w.notFollowing.slice(0, 3),
    how: w.codes?.how ?? null, example: w.codes?.example ?? null, way: listed.way, wayGiven: listed.wayGiven, ways: listed.wayGiven ? null : { lo, hi, matters: hi - lo > MARGIN }, read: readIn(w, form, listed.way) };
}
// The code of w.read in this room: placed alone (no shelf full, so nothing moved), its place id read back. Ids count bays from
// the back wall (roomCount placesOf), aisles from the left; the sentence counts bays from packing.
function readIn(w, form, way) {
  if (!w.read) return null;
  const { room } = rc.normalizeRoom(form), id = placeList({ ...w, places: new Map([["", [w.read.at]]]) }, form, way).list[""];
  const [aisle, , bay, shelf] = id.split("-").map((x) => (/^\d+$/.test(x) ? Number(x) : x));
  return { code: w.read.code, aisle: w.read.aisle, bay: w.read.bay, shelf: w.read.shelf, in: { aisle, aisles: room.aisles, fromPacking: room.bays + 1 - bay, bays: room.bays, shelf, shelves: room.levels, id } };
}

module.exports = { open, readTimes, clockMin, hhmm, itemSpace, workdayOf, roomOf, slowChanges, COMPANY_SEC, PER_SHOE_BOX };
