// @ts-check
"use strict";
// Watch this day in 3D (docs/design/see-your-day.md): one try of an answer, the visitor's own orders, as one text the answer page
// stores and the 3D page reads. Pure: no DOM, no file, no engine run; the same in Node and in both pages.
//
//   answer page:  localStorage.setItem(KEY, makeDay({ job, orders: ownOrders(job, inputs, warehouse), record, versions, origin, said }))
//   3D page:      const seen = readDay(localStorage.getItem(KEY), __BUILD_INFO__)   // never throws: { ok: false, why, sentence }
//                 replay.data = { ...meta.replay, waves: seen.day.waves, skus: seen.day.skus }; replay.loadScenario(seen.initial, seen.file, 0)
//                 at seen.file.endTick: endOf(replay.sim, seen)                    // { matched, minute, clock, pickers, packers, said }
//
// The payload holds the scenario (the job's crew, seeds and rules as the lab ran them, autoRelease on: a wave goes out when a
// picker is free), the day (the engine's waves, their lines run-length coded, and the tick each comes in), and the try's end:
// its last tick, the minute its last order was packed, the checkpoint and the state digest. The sim built from it is the lab's
// sim of that try, so it ends on the same tick with the same checkpoint (scripts/test_your_day.js).
const { normalize } = require("./scenario");
const { validate, normalizeDay, checkpoint } = require("./recording");
const { buildBlockLayout } = require("../sim/blockLayout");
const { BLOCK, PACKING } = require("../sim/floorPlan");

const FORMAT = "warehouse-day/1", KEY = "warehouse-day", RUN = "warehouse-run/1";
// A moment the day is shown from (the third answer, "Why are we late?"): the tick, what is looked at there (the start, where pickers are waited for; the packing benches; an aisle) and
// the deadline the late orders missed (minutes after minute 0). A payload without one is played from its first tick.
const MOMENT_KINDS = ["start", "packing", "aisle"];
const TICKS_PER_MIN = 240;
// The largest payload: 2 million characters, well under what a browser keeps for a site in localStorage (5 MB or more; a
// browser may count two bytes a character). In words: a day of up to about 200,000 pairs, an estimate from the days below
// (8 to 25 characters a pair with the SKU list); the example (1,574 pairs) is 11 KB. The lab takes 50,000 rows, so a file of
// many large rows can be answered and still be too large to watch.
const MAX_CHARS = 2000000;
const LIMIT = "a day of up to about 200,000 pairs (2 million characters)";

/** Lines of a wave, run-length coded: a negative number -k repeats the index before it k more times. @param {number[]} a */
function pack(a) {
  const out = [];
  for (let i = 0; i < a.length;) {
    let j = i + 1;
    while (j < a.length && a[j] === a[i]) j++;
    out.push(a[i]);
    if (j - i > 1) out.push(-(j - i - 1));
    i = j;
  }
  return out;
}
/** @param {unknown} a */
function unpack(a) {
  if (!Array.isArray(a)) throw Error("lines");
  const out = [];
  for (const x of a) {
    if (!Number.isInteger(x)) throw Error("lines");
    if (x >= 0) { out.push(x); continue; }
    if (!out.length || x < -1e6) throw Error("lines");
    for (let k = 0; k < -x; k++) out.push(out[out.length - 1]);
  }
  return out;
}

/** A sentence for the visitor when a job cannot be watched; null when it can. @param {any} job @param {any} record */
function refusal(job, record) {
  if (job?.orders?.source !== "csv") return "Only a try with an order file of your own can be watched as your day in 3D.";
  if (job.layout && job.layout.placement === undefined) return "A changed hall, or a room without your own products in it, is not played in 3D; only the example hall and your own room.";
  if (job.policy !== "shipped" || Object.keys(job.parameters || {}).length || job.fork || (job.commands || []).length)
    return "This try changes the model (a policy, parameters or commands), which the 3D page does not play.";
  if (!["arrivals", "asap"].includes(job.release?.mode)) return `Waves released "${job.release?.mode}" are not played in 3D; only as they come in.`;
  if (!record || record.status !== "ok" || !record.finished) return "This try did not pack every order, so there is no end to show.";
  return null;
}

/**
 * The payload of one try, as text. Throws a sentence when the try cannot be watched or the day is larger than the limit.
 * @param {{ job: any, inputs?: Record<string, string>, orders: { skus: string[], waves: any[], times: number[] | null }, record: any, versions: { model: string, data: string },
 *   origin?: number | null, said?: { mean: number, lo: number, hi: number, tries: number } | null,
 *   moment?: { tick: number, kind: "start" | "packing" | "aisle", place: string | null, deadline: number | null } | null }} input
 *   inputs: the frozen job's inputs (a room's placement is one of them, by hash); orders: lab/lib/orders.js ownOrders(job, inputs, warehouse), the day as the lab hands it to the engine; record: the try's lab record
 *   (engine.js runJob); origin: minute 0 as minutes of the day (question.js forDay(...).origin, the answer's ctx.origin), null when the
 *   file has no clock; said: what the answer says of this crew, minutes after minute 0 (decision.crew.packed and its number of tries).
 */
function makeDay({ job, inputs = {}, orders, record, versions, origin = null, said = null, moment = null }) {
  const no = refusal(job, record);
  if (no) throw Error(no);
  if (moment && !(Number.isInteger(moment.tick) && moment.tick >= 0 && moment.tick < record.endTick && MOMENT_KINDS.includes(moment.kind))) throw Error("The moment to show is not inside the try.");
  const room = job.layout ? roomOf(job.layout, inputs) : null;
  const scenario = normalize({ strategy: job.strategy, pickers: job.pickers, packers: job.packers, forklifts: job.forklifts, seed: job.seed, stockSeed: job.stockSeed,
    rngMode: "isolated", dispatchPolicy: "shipped", freezePlan: false, fifoBatch: false, settings: { ...job.rules, autoRelease: true } }); // as engine.js World
  // engine.js releases: "arrivals" lets wave i in at its own minute (those after the run's end never come); "asap" knows them all at the start.
  const arrive = job.release.mode === "arrivals" ? (orders.times || []).map((min) => Math.round(min * TICKS_PER_MIN)) : null;
  if (arrive && arrive.some((t) => t >= job.endTick)) throw Error("Some orders of this day come in after the end of the try, which the 3D page does not play.");
  const payload = {
    format: FORMAT, model: versions.model, data: versions.data, scenario,
    day: { skus: orders.skus, waves: orders.waves.map((w) => [w[0], pack(w[2]), w[3]]), arrive },
    ...(room && { floor: room }),
    trial: { endTick: record.endTick, minute: record.metrics.finishedAtMin, origin, checkpoint: record.checkpoint, digest: record.state },
    said: said && { mean: said.mean, lo: said.lo, hi: said.hi, tries: said.tries },
    ...(moment && { moment: { tick: moment.tick, kind: moment.kind, place: moment.place ?? null, deadline: moment.deadline ?? null } }),
  };
  const text = JSON.stringify(payload);
  if (text.length > MAX_CHARS) throw Error(`This day is too large to watch in 3D: the page takes ${LIMIT}, and this one is ${Math.round(text.length / 1e6 * 10) / 10} million characters.`);
  const back = readDay(text, versions); // what the 3D page will take, or the sentence why not
  if (!back.ok) throw Error(back.sentence);
  return text;
}

// The visitor's own room (a block of shop shelving, sim/blockLayout.js) as the lab built it for the try: lab/lib/engine.js floor() with a placement,
// compileBlock(...) = buildBlockLayout({ aisles, bays, aisleWidth, levels, productsPerShelf, tables: the job's packers }, products in placement order).
// Held as the form's numbers, the products in the order of the placement and the shelf of each as its index among the block's shelves, run-length
// coded (pack): a shelf of 6 products is two numbers. The 3D page builds the same layout from it (roomLayout), and so the same sim.
const ROOM_KEYS = ["aisles", "aisleLengthM", "aisleWidthM", "levels", "productsPerShelf", "placement"];
/** @param {any} layout the job's block layout (lab/lib/roomFill.js) @param {Record<string, string>} inputs the frozen job's inputs (placement by hash) */
function roomOf(layout, inputs) {
  const missing = ROOM_KEYS.filter((k) => layout[k] === undefined);
  if (missing.length || !PACKING.includes(layout.packing ?? "front-middle")) throw Error("This room is not one the 3D page can build (" + (missing.join(", ") || "packing") + ").");
  const list = typeof layout.placement === "string" ? JSON.parse(inputs[layout.placement] ?? "null") : layout.placement;
  if (!Array.isArray(list)) throw Error("The products of this room are not with the try, so its shelves cannot be shown.");
  // Packing at an end of the front wall is written down (floor.packing); in the middle it is left out, as days were written before.
  const spec = { aisles: layout.aisles, bays: Math.round(layout.aisleLengthM / BLOCK.bayLen), aisleWidth: layout.aisleWidthM, levels: layout.levels, productsPerShelf: layout.productsPerShelf, ...(layout.packing && layout.packing !== "front-middle" ? { packing: layout.packing } : {}) };
  const { layout: built } = buildBlockLayout({ ...spec, tables: 1 }, [], {}, "ROOM", list), index = new Map(built.locs.map((l, i) => [l.id, i]));
  return { kind: "room", ...spec, products: list.map((x) => x[1]), at: pack(list.map((x) => /** @type {number} */ (index.get(x[0])))) };
}
/** The room of a payload as buildBlockLayout takes it, or throws. @param {any} f payload.floor @param {any} initial the scenario */
function roomFloor(f, initial) {
  const int = (/** @type {unknown} */ x, /** @type {number} */ lo, /** @type {number} */ hi) => Number.isInteger(x) && /** @type {number} */ (x) >= lo && /** @type {number} */ (x) <= hi;
  if (!f || f.kind !== "room" || !int(f.aisles, 1, 40) || !int(f.bays, 1, 50) || !(f.aisleWidth >= 0.5 && f.aisleWidth <= 5) || !int(f.levels, 1, 6) || !int(f.productsPerShelf, 1, 40)
    || (f.packing !== undefined && !PACKING.includes(f.packing)) || !Array.isArray(f.products) || !f.products.every((/** @type {unknown} */ p) => typeof p === "string" && p)) throw Error("floor");
  const at = unpack(f.at);
  if (at.length !== f.products.length) throw Error("floor");
  const spec = { aisles: f.aisles, bays: f.bays, aisleWidth: f.aisleWidth, levels: f.levels, productsPerShelf: f.productsPerShelf, tables: initial.packers, packing: f.packing ?? "front-middle" };
  const shelves = buildBlockLayout(spec, [], {}, "ROOM", []).layout.locs;
  const placement = at.map((i, k) => { if (!shelves[i]) throw Error("floor"); return [shelves[i].id, f.products[k]]; });
  roomLayout({ spec, placement }, initial.strategy); // throws on a placement the block does not take
  return { kind: "room", spec, placement, carry: initial.settings?.tripUnits ?? 4 };
}
/** The sim's layout of a room (readDay's floor): what lab/lib/engine.js floor() hands the engine. @param {{ spec: any, placement: any[] }} floor @param {string} strategy */
const roomLayout = (floor, strategy) => buildBlockLayout(floor.spec, [], {}, strategy, floor.placement);

const NOT = {
  none: "No day of your own was handed to this page; it shows the example warehouse.",
  damaged: "The day handed to this page is damaged; ask the question again and click once more.",
  size: `The day handed to this page is larger than it takes (${LIMIT}).`,
  format: "The day handed to this page was written by another version of the pages; ask the question again.",
  version: "The day handed to this page was answered by another version of the simulator, so its end could differ; ask the question again.",
};
/** @param {keyof typeof NOT} why */
const not = (why) => ({ ok: /** @type {false} */ (false), why, sentence: NOT[why] });

/**
 * The payload as the 3D page needs it. Never throws: { ok: false, why, sentence } for a key that is missing, damaged, too large,
 * of another format or from another engine version. ok: { initial, day, file, minute, said, crew }; file is a run file
 * (session/recording.js) of the day with the arrivals as commands, for Replay.loadScenario(initial, file, 0).
 * @param {unknown} text @param {{ model: string, data: string }} versions
 */
function readDay(text, versions) {
  if (text === null || text === undefined || text === "") return not("none");
  if (typeof text !== "string") return not("damaged");
  if (text.length > MAX_CHARS) return not("size");
  let p;
  try { p = JSON.parse(text); } catch { return not("damaged"); }
  if (!p || typeof p !== "object" || typeof p.format !== "string") return not("damaged");
  if (p.format !== FORMAT) return not(/^warehouse-day\//.test(p.format) ? "format" : "damaged");
  if (p.model !== versions.model || p.data !== versions.data) return not("version");
  try {
    const t = p.trial, d = p.day;
    if (!t || typeof t.minute !== "number" || !(t.origin === null || typeof t.origin === "number") || !t.checkpoint || typeof t.digest !== "string" || !d || !Array.isArray(d.waves)) throw Error("trial");
    const day = normalizeDay({ skus: d.skus, waves: d.waves.map((/** @type {any} */ w) => {
      if (!Array.isArray(w) || w.length !== 3) throw Error("wave");
      return [w[0], "", unpack(w[1]), w[2]];
    }), arrive: d.arrive });
    const commands = (day.arrive || []).map((tick, i) => ({ tick, type: "arrive", value: i })).filter((c) => c.tick <= t.endTick);
    const file = validate({ format: RUN, model: p.model, data: p.data, initial: p.scenario, day, commands, endTick: t.endTick, result: t.checkpoint }, versions);
    const s = p.said;
    if (s !== null && (!s || ![s.mean, s.lo, s.hi, s.tries].every((x) => typeof x === "number"))) throw Error("said");
    const m = p.moment ?? null;
    if (m !== null && (typeof m !== "object" || !Number.isInteger(m.tick) || m.tick < 0 || m.tick >= t.endTick || !MOMENT_KINDS.includes(m.kind) || !(m.place === null || typeof m.place === "string") ||
      !(m.deadline === null || typeof m.deadline === "number"))) throw Error("moment");
    const floor = p.floor === undefined ? null : roomFloor(p.floor, file.initial);
    return { ok: /** @type {true} */ (true), initial: file.initial, day, file, minute: t.minute, origin: t.origin, digest: t.digest, said: s, moment: m,
      crew: { pickers: file.initial.pickers, packers: file.initial.packers }, floor };
  } catch { return not("damaged"); }
}

/** "12:24" from minutes after minute 0 and minute 0 as minutes of the day; null without a clock. @param {number} min @param {number | null} origin */
function clockOf(min, origin) {
  if (origin === null || origin === undefined) return null;
  const m = Math.round(origin + min), day = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(day / 60)).padStart(2, "0")}:${String(day % 60).padStart(2, "0")}`;
}

/**
 * What the 3D page says at the end. matched: the sim is at the try's last tick with its checkpoint (it played the answer's try);
 * minute: when the try's last order was packed, minutes after minute 0; clock: the same as "12:22", null when the file has no clock
 * (the page then says the minutes); said: the answer's mean and range over its tries (clocks, or null without one; meanMin in minutes).
 * @param {any} sim @param {any} seen readDay's ok result
 */
function endOf(sim, seen) {
  const origin = seen.origin, s = seen.said;
  return {
    matched: sim.tickCount === seen.file.endTick && JSON.stringify(checkpoint(sim)) === JSON.stringify(seen.file.result),
    minute: seen.minute, clock: clockOf(seen.minute, origin), pickers: seen.crew.pickers, packers: seen.crew.packers,
    said: s && { mean: clockOf(s.mean, origin), lo: clockOf(s.lo, origin), hi: clockOf(s.hi, origin), meanMin: s.mean, loMin: s.lo, hiMin: s.hi, tries: s.tries },
  };
}

/** Which try to show: the one whose last order is packed nearest the answer's mean (the first of equals). @param {number[]} minutes @param {number} mean */
const nearest = (minutes, mean) => minutes.reduce((best, m, i) => (Math.abs(m - mean) < Math.abs(minutes[best] - mean) ? i : best), 0);

module.exports = { makeDay, readDay, endOf, refusal, nearest, clockOf, pack, unpack, roomLayout, FORMAT, KEY, MAX_CHARS, LIMIT, TICKS_PER_MIN, MOMENT_KINDS };
