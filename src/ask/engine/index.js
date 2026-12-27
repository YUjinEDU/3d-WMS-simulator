"use strict";
// The engine behind the answer page (docs/design/screen.md, "The engine on the page"): window.AskEngine.ask(file, options,
// onProgress) gives what `node lab/cli.js people <file> --json` gives, computed in this browser. It is the lab's own code,
// bundled by webpack: the file's bytes go through spec.js decode(), the question through people.js run(); trials run in Web
// Workers (trials.js here, in place of lab/lib/trials.js). The Node parts it needs have a second form in ./node/.
const fs = require("node:fs");
const zlib = require("node:zlib");
const { createHash } = require("node:crypto");
const { readTextInfo } = require("../../../lab/lib/spec");
const { check } = require("../../../lab/lib/schema");
const { parse } = require("../../../lab/lib/csv");
const [PEOPLE] = require("../../../lab/tools/people");
const trials = require("./trials");
const { watchDay } = require("./watchDay");
const { summarize } = require("../../../lab/lib/crew");
const store = require("../../../lab/lib/store");
const { wordsOf } = require("../../../lab/lib/answerWords");
const { pageRefusal } = require("../../../lab/lib/noteWords");
const { roomOf } = require("../../../lab/lib/question");
const { RoomError } = require("../../../lab/lib/rooms");
const roomWords = require("../../../lab/lib/roomWords");
const peopleRoomWords = require("../../../lab/lib/peopleRoomWords");
// A room the count cannot take, in each language and in the page's form (the form has the fields; nothing to type).
// code: which of the room's entries was refused (RoomError code: paceHigh, paceLow, ...), for the form to say it at its field
const roomRefusal = (e) => { const say = (l) => peopleRoomWords.errorWords(e, l) ?? roomWords.errorWords(e, l, { page: true }); return { refused: say("en"), code: e.code, words: { en: { refused: say("en") }, ko: { refused: say("ko") } } }; };
// The reasons as the page says them, in each language (the page's own words give the head and the next step).
const refusalWords = (message) => ({ en: { refused: pageRefusal(message, "en") }, ko: { refused: pageRefusal(message, "ko") } });

/* global __DATA_SHA__ */
const DATA = __DATA_SHA__; // { "footwear.json": sha256 of the bytes this engine was built with, ... }
// Addresses are relative to this script: the data one folder up, the worker beside it.
const SCRIPT = (typeof document !== "undefined" && document.currentScript && document.currentScript.src) || self.location.href;
const DATA_BASE = new URL("../", SCRIPT), WORKER = new URL("trial.js", SCRIPT);
const plain = new TextDecoder("utf-8", { ignoreBOM: true }); // as Node's readFileSync(file, "utf8")
const stopped = () => Object.assign(new Error("stopped"), { name: "AbortError" });
/** The browser lacks something the engine needs: said by name, never a page that waits for ever. */
const unsupported = (missing) => Object.assign(new Error(`this browser has no ${missing}`), { kind: "unsupported", missing });

/**
 * How long before it starts, from the rows and the trials at once. A trial is about 0.8 s + 1.9 ms a row (the bundle in
 * Node, 2026-12-27: 0.9 s for 61 rows, 3.7 s for 1,574). Since the packers are found too, a search runs about 12 trials in
 * 7 rounds of one or two (test_ask_engine.js --timeline, the example: 8 pickers with 8 packers, then with 2, then pairs
 * around the answer), and the most pickers with few packers is a crowded day that takes about 4 trials' time (30 s of the
 * example's 73 s). A round waits for its longest trial (x 1.5). The range is half to twice that: another computer, another
 * day (the example took 73 s in Node and 105 s in a browser; this says 31 to 125 s). Not yet measured again since the chart's
 * packers are settled on every seed when the first try is close (crew.js chartPackers), and one more picker at the answer's own packers (ownPackersTrials): the example now runs 25 trials. In a room the slow case runs 6 more
 * (the crew and one picker more on each of the 3 tries, people.js), as many rounds as that takes at once.
 */
function estimate(rows, jobs, room) {
  const perTrial = 0.8 + 0.0019 * rows, rounds = (jobs >= 2 ? 7 : 12) + 4 + (room ? Math.ceil(6 / jobs) : 0), sec = rounds * perTrial * 1.5;
  return { rows, jobs, lowSec: Math.max(5, Math.round(sec / 2)), highSec: Math.max(10, Math.round(sec * 2)) };
}

let loading = null, asked = 0, races = [], last = null; // last: the output of the last answer, for watch()
// The visitor's files in memory: only the newest question's, and any an older run still reads (dropped when it ends).
const kept = new Set(), reading = new Set();
let newest = null;
function letGo() { for (const p of kept) if (p !== newest && !reading.has(p)) { fs.drop(p); fs.drop(`${p}.where.csv`); kept.delete(p); } }
/** What the lab's store keeps of the questions before: the days cut from a file (people.js) and the inputs of trials, each as long as the file. The
 * trials' records stay, and an answer on the page holds its own inputs (races). Only while no other question runs. */
const inputs = () => (fs.existsSync(store.at("inputs")) ? fs.readdirSync(store.at("inputs")) : []);
function letInputsGo() { if (reading.size <= 1) for (const name of inputs()) fs.drop(store.at("inputs", name)); }
const cores = () => (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 2;
/** What a round runs, per crew: [[pickers, packers, tries]] in the order first asked (the page says "3 pickers with 2 packers (3 tries)"). */
const crewsOf = (list) => { const by = new Map(); for (const c of list) { const k = `${c.pickers}/${c.packers}`; by.set(k, [c.pickers, c.packers, (by.get(k) || [0, 0, 0])[2] + 1]); } return by.size ? [...by.values()] : null; };
/** Trials at once: one core is left for the page, at most trials.MAX_JOBS. */
const jobsFor = (n) => Math.max(1, Math.min(trials.MAX_JOBS, n || cores() - 1));

function load() {
  return (loading = loading || (async () => {
    const files = await Promise.all(Object.keys(DATA).map(async (name) => {
      const r = await fetch(new URL(name, DATA_BASE));
      if (!r.ok) throw Error(`the warehouse data ${name} did not load (${r.status})`);
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (createHash("sha256").update(bytes).digest("hex") !== DATA[name]) throw Error(`the warehouse data ${name} is not the data this page was built with; reload the page`);
      return [name, plain.decode(bytes)];
    }));
    for (const [name, text] of files) fs.put(`/data/${name}`, text);
    trials.configure({ jobs: jobsFor(), makeWorker: () => { const w = new Worker(WORKER); w.postMessage({ data: files }); return w; } });
  })().catch((e) => { loading = null; throw e; }));
}

/** The file's own bytes: a File, an ArrayBuffer or typed array, or pasted text (as UTF-8, which decode() reads back unchanged). */
async function bytesOf(file) {
  if (file.file) return new Uint8Array(await file.file.arrayBuffer());
  if (file.bytes) return file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes);
  return new TextEncoder().encode(file.text);
}

/**
 * file: { name, file? (a File), bytes?, text? }   options: { deadline, day, columns, room, where, unit, signal, jobs }
 * room: the visitor's own room as people takes it (question.js open(): { aisles, aisleLengthM, aisleWidthM, levels,
 * productsPerShelf, products, carry }, lengths in metres); the answer is then for that room (ctx.room says it). unit: "ft" to
 * say its lengths in feet in the page's words.
 * where: the visitor's list of where products stand, with a room: { file?, bytes?, text? (as file), parts?, numbering?, columns? }
 * (people --where, --parts, --numbering, --whereColumns; lab/lib/locations.js reads it). A list the codes of which say no aisle
 * comes back refused with listAsk: { ask, question } (the rooms tool's question, roomWhere.js) for the form to ask.
 * onProgress(done, partial): trials finished so far; partial is { estimate: { rows, jobs, lowSec, highSec }, rounds: [{ role,
 * day, decision }] }, the decision so far of each day (people.js ctx.onRound).
 * Returns people's answer with words: { en, ko } (lab/lib/answerWords.js, from the answer's own data) and the file's header (for
 * the column form), or { refused, header, ask } when the file or the question cannot be used: the reader's or the question's
 * own sentence, thrown before any trial ran, and ask, what the reader is not sure of ([{ field, label, candidates, best, option }]).
 */
async function ask(file, options, onProgress) {
  options = options || {};
  if (options.signal && options.signal.aborted) throw stopped();
  if (typeof Worker === "undefined") throw unsupported("Web Workers");
  await load();
  const bytes = await bytesOf(file), where = `/visitor/${++asked}/${String(file.name || "orders.csv").replace(/[^\w.-]+/g, "_").slice(-80) || "orders.csv"}`;
  fs.put(where, bytes);
  kept.add(where); reading.add(where); newest = where; letGo(); letInputsGo();
  try { return await askOf(where, file, options, onProgress); } finally { reading.delete(where); letGo(); }
}
async function askOf(where, file, options, onProgress) {
  const signal = options.signal;
  const list = options.where ? `${where}.where.csv` : null; // without a room people refuses it (whereNeedsRoom), as the command line does
  if (list) fs.put(list, await bytesOf(options.where));
  let done = 0, rounds = 0;
  const headerOf = () => { try { return parse(readTextInfo(where, "/").text).header; } catch (_) { return []; } };
  // A sentence about the file or the question (the reader's, the day's, the deadline's) is a refusal: a plain Error before any trial.
  // Anything else, or anything once trials run, is a fault of the engine, shown as one.
  // A room or list people refuses (people.js roomSaid keeps the RoomError): in the page's words; the list's question as data.
  const refusal = (e) => (e && e.room instanceof RoomError && !done && !rounds ? { ...roomRefusal(e.room), header: headerOf(), ask: [], ...(e.room.code === "listAsk" && { listAsk: e.room.values }) }
    : e && e.constructor === Error && e.name === "Error" && !e.kind && !done && !rounds ? { refused: e.message, header: headerOf(), ask: e.ask || [], words: tooSmall(e) || refusalWords(e.message) } : null);
  // The count found the room short of places for the file (roomFill.js "room: ..."): said in both languages, with the way out.
  const tooSmall = (e) => {
    if (!options.room || !/^room: /.test(e.message)) return null;
    const n = /holds (\d+) products and the file has (\d+)/.exec(e.message);
    return Object.fromEntries(["en", "ko"].map((l) => [l, { refused: peopleRoomWords.words(l, { page: true }).tooSmall(n && +n[2], n && +n[1]), room: true }]));
  };
  let input, jobs, rows;
  try {
    await zlib.prepare(() => readTextInfo(where, "/")); // the lab's reader, which decode()s the bytes; a workbook's parts are unpacked here first
    if (signal && signal.aborted) throw stopped();
    // start, cutoff: the visitor's day of work (HH:MM), as people --start --cutoff take them (docs/design/workday.md)
    input = { file: where, ...(options.deadline && { deadline: options.deadline }), ...(options.start && { start: options.start }), ...(options.cutoff && { cutoff: options.cutoff }), ...(options.day && { day: options.day }), ...(options.columns && { columns: options.columns }), ...(options.room && { room: options.room }),
      ...(list && { where: list, ...Object.fromEntries(["parts", "numbering", "columns"].filter((k) => options.where[k] !== undefined).map((k) => [k === "columns" ? "whereColumns" : k, options.where[k]])) }) };
    check(PEOPLE.schema, input, "people"); // as lab/lib/tools.js call()
    // With a list its aisles and shelves come from it: people checks the room then.
    // A changed room carries the room now in it (roomNow, as the form sends it): each is checked as people (question.js open) reads them.
    const rm = input.room, rooms = rm && typeof rm === "object" && rm.roomNow !== undefined ? (({ roomNow, products, ...r }) => [roomNow, { ...r, ...(products !== undefined && products !== "closed-up" && { products }) }])(rm) : [rm];
    if (input.room && !input.where) try { for (const r of rooms) roomOf(r); } catch (e) { if (e instanceof RoomError) return { ...roomRefusal(e), header: headerOf(), ask: [] }; throw e; }
    jobs = jobsFor(options.jobs); rows = Math.max(0, readTextInfo(where, "/").text.split("\n").filter((l) => l.trim() !== "").length - 1);
  } catch (e) { const r = refusal(e); if (r) return r; throw e; }
  // What the page draws while it runs: the estimate before the first trial, then the decision after each round, kept per day
  // (a round of a new day starts a second chart), and the number of trials done.
  const partial = { estimate: estimate(rows, jobs, !!options.room), rounds: [], trying: null };
  const tell = () => { if (onProgress) try { onProgress(done, partial); } catch (_) { /* the page's own fault; the answer goes on */ } };
  tell();
  races = []; last = null; // what race() traces after this answer: per day answered, the plan, its jobs and the day (people.js ctx.onRace)
  const ctx = { baseDir: "/", jobs, signal, onProgress: (n) => { done = n; tell(); }, onTrying: (list) => { partial.trying = crewsOf(list); tell(); }, onRace: (i, r) => { races[i] = r; },
    onRound: (round) => {
      rounds++;
      const at = partial.rounds.findIndex((r) => r.day === round.day && r.role === round.role);
      if (at < 0) partial.rounds.push(round); else partial.rounds[at] = round;
      tell();
    } };
  let out;
  try { out = await PEOPLE.run(input, ctx); } catch (e) {
    if (signal && signal.aborted) throw stopped();
    const r = refusal(e);
    if (r) return r;
    throw e;
  }
  last = out;
  const unit = options.room && options.unit === "ft" ? "ft" : null; // the room's lengths as the visitor chose them in the form
  return { ...out, header: headerOf(), words: { en: wordsOf(out, "en", { page: true, unit }), ko: wordsOf(out, "ko", { page: true, unit }) } };
}

/** A file's text as the people tool reads it (spec.js decode: CP949, UTF-16, a workbook's first sheet), for the room form. */
async function text(file) {
  const where = `/visitor/read/${++asked}.${/\.xlsx$/i.test(file.name || "") ? "xlsx" : "csv"}`;
  fs.put(where, await bytesOf(file));
  try { await zlib.prepare(() => readTextInfo(where, "/")); return readTextInfo(where, "/").text; } finally { fs.drop(where); } // read once, not kept

}

/**
 * The three rooms of the last answer (lab/lib/race.js): its shown tries run again in the workers, read as they go. Resolves to
 * what answers/race.json holds for the example ({ origin, seed, seeds, answer, packers, crews: [{ ..., packedAt, trace }] }),
 * or null when the answer has no crew to show or is of several days. A crew the answer tried must end at the answer's minute.
 */
async function race(options) {
  const signal = options && options.signal, r = races.length === 1 ? races[0] : null;
  if (!r) return null;
  const runs = await trials.traceTrials(r.frozen, { jobs: jobsFor(options && options.jobs), signal });
  const crews = r.plan.crews.map((c, i) => {
    const run = runs[i], s = run.status === "ok" ? summarize(run, r.day.arrivals, r.day.pairsOf) : null;
    if (!s || !s.finished || typeof s.packedAt !== "number") throw Error(`${c.pickers} pickers: the try did not finish (${run.status})`);
    if (c.tried && Math.abs(s.packedAt - c.packedAt) > 0.01) throw Error(`${c.pickers} pickers: the answer's minute ${c.packedAt}, this run ${s.packedAt}`);
    return { ...c, packedAt: Math.round(s.packedAt * 100) / 100, trace: run.trace };
  });
  const p = r.plan;
  return { origin: p.origin, seed: p.seed, seeds: p.seeds, answer: p.answer, packers: p.packers, ...(p.climb && { climb: true }), crews };
}

/** "Watch this day in 3D" (docs/design/see-your-day.md): the day of the last answer to play, its one day or, of several, the busiest
 * ({ race, answer: that day's output }), or null. */
function watched() {
  if (!last) return null;
  const i = last.parts ? last.parts.findIndex((p) => p.role === "busiest") : races.length === 1 ? 0 : -1, r = i < 0 ? null : races[i];
  return r ? { race: r, answer: last.parts ? last.parts[i] : last } : null;
}
/** Why the last answer's day cannot be played in 3D, as a word the page says in its language (src/core/session/yourDay.js refuses
 * the same): "none" (no day with a crew), "room" (a room without its products placed), "packing" (a packing table the 3D page
 * does not build), or null when it can. */
function watchNot() {
  const w = watched(), job = w && w.race.frozen[0] && w.race.frozen[0].job;
  if (!job) return "none";
  return !job.layout ? null : job.layout.placement === undefined ? "room" : (job.layout.packing ?? "front-middle") !== "front-middle" ? "packing" : null;
}
const canWatch = () => !watchNot();
/** The text the 3D page reads for the crew the answer names (watchDay.js), or throws one sentence why not. The page keeps it (localStorage) and opens 3d/. */
const watch = (pickers) => { const w = watched(); return watchDay({ race: w && w.race, answer: w && w.answer, runTrials: trials.runTrials, versions: trials.versions(), pickers }); };

const about = () => ({ inputs: inputs().length, versions: trials.versions(), data: DATA, workers: trials.stats.workers(), jobs: jobsFor() });
/** A finished trial's whole record as JSON text (as lab/out/trials/<key>.json holds it), or null: for checks and for a closer look. */
const record = (key) => { const f = store.trialFile(key); return fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null; };
// prepare: fetch the warehouse data now (the page calls it when the visitor reaches for a file); ask() does it too.
self.AskEngine = { ask, race, canWatch, watchNot, watch, text, prepare: () => load(), about, record };
