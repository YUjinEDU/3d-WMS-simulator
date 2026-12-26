"use strict";
// "How many pickers do I need, and when are we done?" The thin part: read the file, pick the day, run what crew.js asks
// for, word what it decides (crewWords.js).
const { freeze, readTextInfo, sha, TRIAL_SCHEMA } = require("../lib/spec");
const { readOrders, DEFAULTS } = require("../lib/orders");
const { parse, write, minutes } = require("../lib/csv");
const { floor } = require("../lib/engine");
const { runTrials } = require("../lib/trials");
const { finish, SEEDS } = require("../lib/experiment");
const { summarize, nextTrials, decide } = require("../lib/crew");
const { render, text } = require("../lib/crewWords");
const store = require("../lib/store");

const CLOCK = /^(\d{1,2}):(\d{2})$/, DATED = /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})/;
const clockMin = (s) => { const m = CLOCK.exec(s); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null; };
const hhmm = (min) => `${String(Math.floor((min % 1440) / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const pairs = (rows, at) => rows.reduce((n, r) => n + (at.qty === undefined ? 1 : Number(r.cells[at.qty]) || 0), 0);

// The rows of one day, and orders placed before the start moved to the start. Orders stay whole: an order belongs to
// the day of its last row, as readOrders counts it. Returns the text to simulate and what was done to it.
function oneDay(textIn, columns, { day, start }) {
  const { header, rows } = parse(textIn), at = Object.fromEntries(Object.entries(columns).map(([k, h]) => [k, header.indexOf(h)]));
  const first = new Map(), last = new Map(), dateOf = new Map(), times = rows.map((r) => {
    const order = r.cells[at.order] ?? "", cell = r.cells[at.time] ?? "", t = cell === "" && first.has(order) ? first.get(order) : minutes(cell);
    if (!first.has(order)) first.set(order, t);
    if (!(t <= last.get(order))) { last.set(order, t); dateOf.set(order, DATED.exec(cell)?.[1].replace(/[/.]/g, "-") ?? null); }
    return t;
  });
  const byDay = new Map();
  rows.forEach((r) => { const d = dateOf.get(r.cells[at.order] ?? ""); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(r); });
  const all = [...byDay].filter(([d]) => d !== null).map(([d, rs]) => ({ day: d, lines: pairs(rs, at) })).sort((a, b) => (a.day < b.day ? -1 : 1));
  let used = null, by = null, keep = rows;
  if (all.length > 1 || (day && all.length)) {
    const busiest = [...all].sort((a, b) => b.lines - a.lines || (a.day < b.day ? -1 : 1))[0].day;
    if (day && !byDay.has(day)) throw Error(`the file has no orders on ${day}; its days are ${all.map((d) => d.day).join(", ")}`);
    used = day ?? busiest; by = day ? "given" : "busiest"; keep = byDay.get(used);
  } else if (day) throw Error("day needs dates in the time column; this file has none");
  // Clock of minute 0, and orders before the start.
  const index = new Map(rows.map((r, i) => [r, i])), clockOf = (t) => (Number.isFinite(t) ? ((t % 1440) + 1440) % 1440 : null);
  const dated = keep.some((r) => DATED.test(r.cells[at.time] ?? "")), plainClock = keep.every((r) => (r.cells[at.time] ?? "") === "" || CLOCK.test(r.cells[at.time]) || /^\d{1,2}:\d{2}:\d{2}$/.test(r.cells[at.time]));
  const dateOnly = keep.every((r) => /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})?$/.test(r.cells[at.time] ?? "")), hasClock = (dated || plainClock) && !dateOnly;
  let clamped = 0;
  const out = keep.map((r) => {
    const t = times[index.get(r)], cells = r.cells.slice();
    if (start !== null && hasClock && cells[at.time] !== "" && clockOf(t) < start) {
      cells[at.time] = (dated ? DATED.exec(cells[at.time])[1] + " " : "") + hhmm(start);
      clamped++;
    }
    return cells;
  });
  const orderTimes = [...new Set(keep.map((r) => r.cells[at.order] ?? ""))].map((o) => last.get(o)).filter(Number.isFinite);
  const t0 = orderTimes.length ? Math.min(...orderTimes) : null, origin = hasClock && t0 !== null ? (start !== null && clamped ? start : clockOf(t0)) : start;
  const changed = keep !== rows || clamped > 0;
  return { text: changed ? write(header, out) : textIn, changed, origin, clamped, dateOnly, day: used && { used, by, all } };
}

function readTimes(textIn, warehouse, options) {
  let read = readOrders(textIn, warehouse, options), mapping = false;
  if (!read.ok && options.skuMapping === undefined) {
    const mapped = readOrders(textIn, warehouse, { ...options, skuMapping: "by-demand" });
    if (mapped.ok) [read, mapping] = [mapped, true];
    else if (read.errors.every((e) => /not in this warehouse/.test(e))) read = mapped;
  }
  if (!read.ok) throw Error(`this order file cannot be used yet:\n- ${read.errors.join("\n- ")}${read.errorCount > read.errors.length ? `\n- and ${read.errorCount - read.errors.length} more` : ""}\n`
    + "Fix these rows, or name your columns with columns, e.g. {\"order\": \"Order No\", \"sku\": \"Item\"}; check_orders shows how the file is read.");
  return { read, mapping };
}

// How big a typical item is, in the words a manager can answer, and the engine's unitsPerBox behind each word: how
// many pieces fit where one shoe box (33 x 20 x 12 cm, 7.9 L) fits on the trolley. Only "shoebox" is measured (the model
// was built for it); "hand" and "bigger" are guesses: a hand-sized piece is up to about 12 x 8 x 8 cm (0.8 L), loose
// pieces fill a place to about 55 %, so 7.9 x 0.55 / 0.8 is about 5 to 6 (4 to 10 is as likely); a bigger item takes
// two places. A wave closes at 24 shoe boxes' worth (the dataset's own trips), a trip at the trolley's 27.
const ITEM_SIZES = Object.freeze({ hand: 6, shoebox: 1, bigger: 0.5 });
function itemSpace(input) {
  const unitsPerBox = ITEM_SIZES[input.itemSize ?? "shoebox"];
  return { itemSize: input.itemSize ?? null, unitsPerBox, linesPerWave: input.linesPerWave ?? Math.min(500, Math.round(DEFAULTS.linesPerWave * unitsPerBox)) };
}

const PEOPLE = {
  name: "people", description: "How many pickers do I need, and when is every order packed? Give an order file; optional deadline, crew range and seeds. Answers in plain words with the assumptions.",
  fromFile: (file, fields) => ({ file, ...fields }),
  schema: { type: "object", additionalProperties: false, required: ["file"], properties: {
    file: { type: "string", description: "Order CSV: an order and a sku column; quantity, time and wave are optional" },
    deadline: { type: ["string", "number"], description: 'Every order packed by this clock time ("11:30"), or this many minutes after the start' },
    start: { type: "string", pattern: "^\\d{1,2}:\\d{2}$", description: "When pickers start (HH:MM); earlier orders wait for them. Without times in the file, it only labels the clock" },
    day: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Which day of a file with several (the busiest)" },
    minPickers: { type: "integer", minimum: 1, maximum: 8, description: "Fewest pickers to consider (1)" }, maxPickers: { type: "integer", minimum: 1, maximum: 8, description: "Most pickers to consider (8, the model's limit)" },
    packers: { type: "integer", minimum: 1, maximum: 8, description: "Packers on shift; without it the answer finds the fewest that keep up" }, seeds: { ...SEEDS, description: "Tries with different luck (1, 2, 3)" },
    skuMapping: TRIAL_SCHEMA.properties.orders.properties.skuMapping, columns: TRIAL_SCHEMA.properties.orders.properties.columns,
    linesPerWave: TRIAL_SCHEMA.properties.orders.properties.linesPerWave, waveWindowMin: TRIAL_SCHEMA.properties.orders.properties.waveWindowMin,
    itemSize: { enum: Object.keys(ITEM_SIZES), description: "How big is a typical item? hand: fits in a hand; shoebox: about a shoe box (the model's own, and what is assumed without it); bigger" },
    unitSec: { type: "number", minimum: 0, maximum: 5, description: "Seconds each further unit of a row adds to its visit (0.9, measured for loose pieces; about 4.3 for whole cases)" },
    little: { type: "number", minimum: 0, maximum: 120, description: "Minutes below which one more picker saves little (5, or 5 % of the time to the finish, at most 15)" },
    lang: { enum: ["en"], description: "Language of the answer" } } },
  async run(input, ctx) {
    const seeds = input.seeds ?? [1, 2, 3], lo = input.minPickers ?? 1, hi = input.maxPickers ?? 8, packers = input.packers ?? null; // null: crew.js finds them
    if (lo > hi) throw Error("minPickers must not be above maxPickers");
    if (new Set(seeds).size !== seeds.length) throw Error("seeds must differ");
    for (const s of seeds) freeze({ seed: s }); // refuses the study's reserved seeds
    const start = input.start === undefined ? null : clockMin(input.start);
    if (input.start !== undefined && start === null) throw Error(`start "${input.start}" is not a clock time like 08:00`);
    const size = itemSpace(input), options = { ...(input.columns && { columns: input.columns }), ...(input.skuMapping && { skuMapping: input.skuMapping }),
      linesPerWave: size.linesPerWave, waveWindowMin: input.waveWindowMin ?? DEFAULTS.waveWindowMin };
    const { text: original, encoding } = readTextInfo(input.file, ctx.baseDir), { warehouse } = floor({ strategy: "CLASS-BASED", layout: null }, {});
    const first = readTimes(original, warehouse, options), timeColumn = first.read.columns.time ?? null;
    const day = timeColumn ? oneDay(original, first.read.columns, { day: input.day, start }) : { text: original, changed: false, origin: start, clamped: 0, dateOnly: false, day: null };
    if (!timeColumn && input.day) throw Error("day needs a time column with dates; this file has no time column");
    const { read } = day.changed ? readTimes(day.text, warehouse, first.mapping ? { ...options, skuMapping: "by-demand" } : options) : first, mapping = first.mapping;
    let file = input.file, baseDir = ctx.baseDir;
    if (day.changed) { file = store.save(store.at("inputs", sha(day.text)), day.text); baseDir = process.cwd(); } // the day as it is simulated, kept by content like every input
    // The engine's minute 0 is the first wave going out (engine.js ordersFor), which can be later than the first order.
    const w0 = read.waves[0].atMin, arrivals = read.waves.map((w) => ({ atMin: w.atMin - w0, lines: w.orders.reduce((n, o) => n + o.lines.length, 0) }));
    const pairsOf = new Map();
    for (const wv of read.waves) for (const o of wv.orders) pairsOf.set(String(o.id), (pairsOf.get(String(o.id)) ?? 0) + o.lines.length);
    const lastArrival = timeColumn ? arrivals.at(-1).atMin : 0;
    if (day.origin !== null && timeColumn && !day.dateOnly) day.origin += w0;

    let deadline = null;
    if (input.deadline !== undefined) {
      if (typeof input.deadline === "number") deadline = input.deadline;
      else if (/^\d+(\.\d+)?$/.test(input.deadline)) deadline = Number(input.deadline);
      else {
        const c = clockMin(input.deadline);
        if (c === null) throw Error(`deadline "${input.deadline}" is not a clock time like 11:30 or a number of minutes`);
        if (day.origin === null) throw Error(`the file has no clock times, so "${input.deadline}" has no meaning yet: give start (e.g. 08:00), or the deadline in minutes after the start`);
        deadline = c - day.origin;
      }
      if (!(deadline > 0)) throw Error(`the deadline ${input.deadline} is not after the first order${day.origin === null ? "" : ` at ${hhmm(day.origin)}`}`);
    }
    const question = { lo, hi, seeds, packers, little: input.little ?? null, deadline, deadlineImpossible: deadline !== null && deadline <= lastArrival };
    // Long enough for a big file: 8 h after the last arrival, or about 150 pairs an hour, at most the engine's 24 h.
    const pairsIn = arrivals.reduce((n, w) => n + w.lines, 0), hours = Math.min(24, Math.ceil(lastArrival / 60 + Math.max(8, pairsIn / 150))), base = { orders: { file, ...options, ...(mapping && { skuMapping: "by-demand" }) },
      release: { mode: timeColumn ? "arrivals" : "asap" }, hours, forklifts: 0,
      // The user gives orders, not stock. A row is one visit: its further units cost unitSec each (docs/data/unit-time.md);
      // a carton holds pieces by space, as the trolley does (docs/data/pack-time.md).
      rules: { stockRule: "enough", lineRule: "visit", cartonRule: "space", ...(input.unitSec !== undefined && { unitSec: input.unitSec }), ...(size.unitsPerBox !== 1 && { unitsPerBox: size.unitsPerBox }) } };

    const seen = [], records = [];
    let version = null;
    for (let next = nextTrials(question, seen); next.length; next = nextTrials(question, seen)) {
      const frozen = next.map((t) => freeze({ ...base, pickers: t.pickers, packers: t.packers, seed: t.seed }, baseDir));
      const before = records.length, done = await runTrials(frozen, { ...ctx, onProgress: (n) => ctx.onProgress?.(before + n, before + frozen.length) });
      version = done.version;
      done.records.forEach((r, i) => { records.push(r); seen.push({ ...next[i], summary: summarize(r, arrivals, pairsOf) }); });
    }
    const decision = decide(question, seen);
    const words = render(decision, { origin: day.origin, deadline, deadlineImpossible: question.deadlineImpossible, lastArrival, seeds: seeds.length, hi, hours, packers: decision.packers ?? packers,
      timeColumn, encoding, dateOnly: day.dateOnly, start: input.start ?? null, clamped: day.clamped, mapping, day: day.day, hasQuantity: read.columns.qty !== undefined, unitSec: input.unitSec ?? null, itemSize: size.itemSize, unitsPerBox: size.unitsPerBox,
      warnings: read.warnings.filter((x) => !/^No time column|^Orders span/.test(x)), linesPerWave: options.linesPerWave, waveWindowMin: options.waveWindowMin }, input.lang);
    const output = { answer: words.answer, limit: words.limit, table: words.table, problems: words.problems, assumptions: words.assumptions,
      decision: { ...decision, deadlineMin: deadline, originClock: day.origin === null ? null : hhmm(day.origin) }, orders: { ...read.summary, wavesUsed: read.waves.length, columns: read.columns, day: day.day },
      trials: seen.map((t, i) => ({ pickers: t.pickers, packers: t.packers, seed: t.seed, id: records[i].key ?? null, status: t.summary.status })) };
    const answer = finish("people", input, output, records, version);
    return { ...answer, text: text(words, input.lang) };
  },
};
module.exports = [PEOPLE];
Object.assign(module.exports, { oneDay, readTimes, clockMin, hhmm, itemSpace, ITEM_SIZES }); // shared with the why tool until both move into one file
