"use strict";
// "What if I change my room?" by counting, no simulation: the room as it is (--now) and one change (--then), on the file's
// own days. The thin part: read the file (spec.js, orders.js), read the rooms and count (rooms.js), word it (roomWords.js).
// The finish time and the crew are for later (the small-shop room of product-layout-study): they would come as further
// fields of this answer (data.rules[i].finish), beside the walking, without changing what is here.
const { readTextInfo, TRIAL_SCHEMA } = require("../lib/spec");
const { readTable } = require("../lib/orders");
const rc = require("../lib/roomCount");
const rooms = require("../lib/rooms");
const { clockMin } = require("../lib/question");
const PEOPLE = require("./people")[0].schema.properties; // the day of work is asked as people asks it
const { render, text, errorWords } = require("../lib/roomWords");
const { readLocations } = require("../lib/locations");
const { whereOf } = require("../lib/roomWhere");

/** --parts "aisle=1 bay=2 shelf=3" (or "cut=2,2,2 aisle=1 ...", "bay=2+3" for parts joined, "none"): the reader's places, counted from 0. */
function partsOf(v) {
  if (v === undefined) return undefined;
  const bad = () => new rooms.RoomError("notParts", { value: typeof v === "string" ? v : JSON.stringify(v) });
  const out = {}, key = { aisle: "aisle", bay: "bay", shelf: "level", level: "level", position: "position", cut: "cut" };
  const one = (x) => { if (/^none$/i.test(x)) return null; if (!/^\d+$/.test(x) || Number(x) < 1) throw bad(); return Number(x) - 1; };
  const pairs = typeof v === "object" && v ? Object.entries(v).map(([k, x]) => [k, Array.isArray(x) ? x.join(k === "cut" ? "," : "+") : String(x)]) : String(v).trim().split(/[\s;]+/).filter(Boolean).map((t) => t.split(/[=:]/));
  for (const [k0, x] of pairs) {
    const k = key[String(k0).toLowerCase()];
    if (!k || x === undefined || x === "") throw bad();
    if (k === "cut") { const c = x.split(",").map(Number); if (!c.every((n) => Number.isInteger(n) && n > 0)) throw bad(); out.cut = c; }
    else out[k] = x.includes("+") ? x.split("+").map(one) : one(x);
  }
  if (!("aisle" in out)) throw bad();
  return out;
}
/** --numbering "bay1=back sides=along" (several=farthest too; gaps=empty: bays no aisle uses stand empty): how the list's bays run. -> { way, gaps } */
function numberingOf(v) {
  if (v === undefined) return { way: null, gaps: false };
  const bad = () => new rooms.RoomError("notNumbering", { value: typeof v === "string" ? v : JSON.stringify(v) });
  const pairs = typeof v === "object" && v ? Object.entries(v) : String(v).trim().split(/[\s,;]+/).filter(Boolean).map((t) => t.split(/[=:]/));
  const out = { ...rooms.WAYS[0] }, ok = { bay1: ["packing", "back"], sides: ["odd-even", "along"], several: ["nearest", "farthest"], gaps: ["empty"] };
  let way = false, gaps = false;
  for (const [k, x] of pairs) { if (!ok[k]?.includes(String(x))) throw bad(); if (k === "gaps") gaps = true; else { out[k] = String(x); way = true; } }
  if (out.several === "nearest") delete out.several;
  return { way: way ? out : null, gaps };
}

const ROOM = (what) => ({ type: ["string", "object"], description: `${what}: "aisles=8 length=12 shelves=3 per-shelf=6" (lengths in m, or 40ft), or the same as an object; width= and building=WxD optional, carry= the shoe boxes one person carries on a trip (4), pace= the order lines one person picks in an hour, products= says where products stand` });
const ROOMS = {
  name: "rooms", readOnly: true,
  description: "Does changing my room make people walk less? Give an order file, the room as it is and one change (shelves moved, or products moved); counts walking on the file's own days, no simulation. Answers in plain words with the assumptions.",
  fromFile: (file, fields) => ({ file, ...fields }),
  schema: { type: "object", additionalProperties: false, required: ["file"], properties: {
    file: { type: "string", description: "Order CSV or Excel: an order and a product column; quantity and date make it better" },
    now: ROOM("The room as it is now"),
    then: { type: ["string", "object"], description: "Only what changes, as text or an object of the same keys: \"aisles=9 length=10.8\", \"width=6ft\", or products=fronts or products=closed-up (where products stand)" },
    start: PEOPLE.start, cutoff: PEOPLE.cutoff,
    products: { type: "integer", minimum: 1, maximum: 100000, description: "How many different products you keep, if more than the file shows (products never ordered stand in between too)" },
    where: { type: "string", description: "Your own list of where each product stands (CSV or Excel: a product and a place column, like stock.csv): the products are counted where they stand today, one rule instead of three" },
    whereColumns: { type: "object", additionalProperties: false, properties: { product: { type: "string" }, place: { type: "string" }, qty: { type: "string" } }, description: "The header cells of the list's product, place and quantity columns, when they are not found by themselves" },
    parts: { type: ["string", "object"], description: "Which part of a place code is the aisle, the bay along it and the shelf, counted from 1: \"aisle=1 bay=2 shelf=3\" (cut=2,2,2 first when the code has no marks between its parts; none where there is none)" },
    numbering: { type: ["string", "object"], description: "How the list's bays run, when the answer turns on it: \"bay1=packing sides=odd-even\" (bay1=packing or back; sides=odd-even when odd and even bays face each other across the aisle, along when each side counts on its own)" },
    pass: { type: ["string", "boolean"], description: "Can two people pass each other in your aisles? yes or no; for no, the busiest aisle's minutes are given" },
    columns: TRIAL_SCHEMA.properties.orders.properties.columns, dateOrder: TRIAL_SCHEMA.properties.orders.properties.dateOrder,
    lang: { enum: ["en", "ko"], description: "Language of the answer (en, or ko for Korean)" } } },
  async run(input, ctx) {
    const lang = input.lang ?? "en", say = (e) => { const out = Error(errorWords(e, lang)); out.usage = e.usage; return out; };
    const pass = input.pass === undefined ? null : input.pass === true || /^(yes|y|true|1)$/i.test(String(input.pass)) ? true : input.pass === false || /^(no|n|false|0)$/i.test(String(input.pass)) ? false : (() => { throw say(new rooms.RoomError("pass", { value: String(input.pass) })); })();
    let now = null, then = null, places, numbering;
    try {
      places = partsOf(input.parts); numbering = numberingOf(input.numbering);
      if (input.where === undefined && (places !== undefined || input.numbering !== undefined)) throw new rooms.RoomError("needsWhere", { key: places !== undefined ? "parts" : "numbering" });
      if (input.where === undefined) {
        if (input.now !== undefined) now = rooms.readRoom(input.now);
        if (input.then !== undefined) { if (!now) throw new rooms.RoomError("missing", { missing: ["--now"] }); then = rooms.readRoom(input.then, now); }
      } else if (input.then !== undefined && input.now === undefined) throw new rooms.RoomError("whereNeedsRoom", {});
    } catch (e) { throw e instanceof rooms.RoomError ? say(e) : e; }
    // The day of work (docs/design/workday.md, orderDay.js workdays): the same days as people, why and check_orders.
    const start = input.start === undefined ? null : clockMin(input.start), cutoff = input.cutoff === undefined ? null : input.cutoff === "24:00" ? 1440 : clockMin(input.cutoff);
    if (input.start !== undefined && start === null) throw say(new rooms.RoomError("notClock", { key: "start", value: input.start }));
    if (input.cutoff !== undefined && cutoff === null) throw say(new rooms.RoomError("notClock", { key: "cutoff", value: input.cutoff }));
    const info = readTextInfo(input.file, ctx.baseDir), table = readTable(info.text, { columns: input.columns, dateOrder: input.dateOrder, keepBig: true });
    if (table.errors.length) throw Error(`the file cannot be used yet:\n${table.errors.slice(0, 5).map((e) => `- ${e}`).join("\n")}`);
    const inputs = rc.dayInputs(table.items, { start, cutoff }), words = (d) => render(d, { cmd: ctx.cmd ?? "node lab/cli.js", file: ctx.fileShown ?? input.file }, lang);
    let data, where = null;
    // The shop's own list (docs/data/locations.md): read, put against the orders, and the room it shows as the room's defaults.
    if (input.where !== undefined) {
      const L = readLocations(readTextInfo(input.where, ctx.baseDir).text, { columns: input.whereColumns, ...(places !== undefined && { places }) });
      where = whereOf(L, table.items, { gapsEmpty: numbering.gaps });
      if (where.refused) throw say(new rooms.RoomError(where.refused.code, where.refused, false));
      if (where.ask) { const said = words({ ask: where.ask }); return { ...said, also: [], problems: [], warnings: table.warnings, data: { ask: where.ask, question: where.question }, text: text(said, lang) }; }
      if (input.now === undefined) { const said = words({ listRoom: where.room }); return { ...said, also: [], problems: [], warnings: table.warnings, data: { listRoom: where.room }, text: text(said, lang) }; }
      try {
        const bays = (numbering.way?.sides ?? rooms.WAYS[0].sides) === "odd-even" ? where.room.bays.parity : where.room.bays.along;
        now = rooms.readRoom(input.now, null, { defaults: { aisles: where.room.aisles, shelves: where.room.shelves }, bays });
        if (now.values.shelves !== where.room.shelves) now.notes.push({ code: "listShelves", list: where.room.shelves, room: now.values.shelves });
        if (input.then !== undefined) then = rooms.readRoom(input.then, now, { bays });
      } catch (e) { throw e instanceof rooms.RoomError ? say(e) : e; }
    }
    if (!now) data = { need: rooms.need(inputs, input.products ?? null), unit: "m" };
    else {
      try { data = rooms.compare(inputs, now, then, { productsKept: input.products ?? null, pass, where, numbering: numbering.way }); } catch (e) { throw e instanceof rooms.RoomError ? say(e) : e; }
      if (data.refused) {
        const { which, fit } = data.refused, w = require("../lib/roomWords").words(lang), unit = data.unit;
        throw Error(!fit.holds ? w.refusedHolds(w, which, fit, fit.change, unit) : w.refusedBuilding(w, which, fit, fit.change, unit));
      }
    }
    const said = words(data);
    // Data first: the rules' numbers without the per-day detail in the top level, which stays under data.rules[].perDay.
    const output = { answer: said.answer, limit: said.limit, table: said.table, assumptions: said.assumptions, also: said.also ?? [], problems: [], warnings: table.warnings, data };
    return { ...output, text: text(said, lang) };
  },
};
module.exports = [ROOMS];
