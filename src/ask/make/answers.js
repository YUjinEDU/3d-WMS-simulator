"use strict";
// Writes src/ask/answers/*.json, the answers the page replays until the engine runs in the page (part 2).
//   real:      example, late, week   the command line's JSON (answers/cli/*.json), worded in English and Korean from its own data
//              (lab/lib/answerWords.js: each day's decision and ctx); week is a file of five days, answered for two
//              why             the why tool's JSON for the example with 2 pickers, worded in English and Korean from its decision and ctx
//              refused, columns the command line's refusal text (answers/cli/*.err) for two hostile files
//   synthetic: every other state, from lab/lib/crew.js nextTrials/decide and crewWords.js render, driven by a made-up
//              shift (`shift` below) instead of the simulator: the engine's own search and sentences, not a simulated day
// Each answer carries words: { en, ko } ({ answer, limit, table, assumptions, problems }), and synthetic answers say so.
//   node src/ask/make/answers.js            write;  --check  exit 1 if a file differs (scripts/test_ask_page.js)
const fs = require("node:fs");
const path = require("node:path");
const { VISIT_UNIT_SEC } = require("../../../src/core/sim/visitUnit");
const { parse } = require("../../../lab/lib/csv");
const { nextTrials, decide } = require("../../../lab/lib/crew");
const { wordsOf: answerWords, whyWordsOf } = require("../../../lab/lib/answerWords");
const { record } = require("../../../lab/lib/sayLater");
const { secondQuestion, headline, dayWords } = require("../../../lab/lib/crewDays");
const { readTimes } = require("../../../lab/lib/question");
const { pageRefusal } = require("../../../lab/lib/noteWords");
const refusalWords = (message) => ({ en: { refused: pageRefusal(message, "en") }, ko: { refused: pageRefusal(message, "ko") } });
const { readTable } = require("../../../lab/lib/orders");

const HERE = path.join(__dirname, ".."), ANSWERS = path.join(HERE, "answers");
const json = (x) => JSON.parse(JSON.stringify(x)); // as the command line writes it: Infinity becomes null, undefined goes
const clockMin = (s) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };

// A made-up shift for the synthetic states: what one trial of the simulator would summarise (crew.js summarize()).
const trial = (packedAt, more = {}) => ({ status: "ok", error: null, finished: true, packedAt, pickedAt: packedAt - 4, waitPct: 12, shortPct: 0,
  lastArrival: 100, waitingAtLastArrival: 40, leastWorkShare: 0.8, ...more });
const SYNTHETIC = {
  deadline: { why: "a deadline that 5 pickers meet on every try", deadline: 330, shift: (n, seed) => trial(120 + 900 / n + 3 * seed, { waitPct: 8 + 2 * n }) },
  impossible: { why: "a deadline before the last orders arrive", deadline: 90, shift: (n, seed) => trial(120 + 900 / n + 3 * seed) },
  atmost: { why: "a day so large that an eighth picker still saves much", shift: (n, seed) => trial(200 + 2400 / n + 4 * seed, { waitPct: 10 + n }) },
  unfinished: { why: "a day that even 8 pickers do not finish within the run", shift: () => trial(null, { finished: false, packedAt: null, pickedAt: null }) },
  untrusted: { why: "a file whose SKUs often find no stock", shift: (n, seed) => trial(150 + 600 / n + seed, { shortPct: 6.5 }) },
  deadline_free: { why: "a normal day that 3 pickers do", shift: (n, seed) => trial(110 + 520 / Math.min(n, 3) + 2 * seed - n, { waitPct: 6 + 2 * n }) }, // the orders run short beyond 3
  busy: { why: "a busiest day that needs 6 pickers", shift: (n, seed) => trial(160 + 1500 / Math.min(n, 6) + 3 * seed - n, { waitPct: 8 + 2 * n }) }, // and beyond 6
  // every order there at the start and no deadline (crew.js climbOf): picks end at 30 + 400 / n, packing at 20 + 240 / k
  climb: { why: "a day with every order there at the start and no deadline", climb: true, packers: null, shift: (n, seed, k) => { const pickedAt = 30 + 400 / n + seed; return trial(Math.max(pickedAt, 20 + 240 / k + seed) + 3, { pickedAt, lastArrival: 0, waitPct: 4 + n }); } },
  stuck: { why: "a try in which pickers got stuck in the aisles", shift: (n, seed) => (n === 6 && seed === 2 ? { ...trial(null), status: "stuck", finished: false, packedAt: null, pickedAt: null } : trial(140 + 700 / Math.min(n, 5) + 2 * seed, { waitPct: 9 + 3 * n })) },
};
const SYNTHETIC_CTX = { origin: 7 * 60 + 30, lastArrival: 100, seeds: 3, hi: 8, hours: 10, packers: 4,
  file: (w) => [w.timesFrom("order_time", w.clock(7 * 60 + 30)), w.noStart(w.clock(7 * 60 + 30)), w.units(VISIT_UNIT_SEC, false), w.space(null, 1), w.waves(24, 30, 1)] };

/** The search of lab/tools/people.js with `shift` in place of the simulator. Returns the answer and one partial answer per round. */
function play(spec) {
  const question = { lo: spec.lo ?? 1, hi: 8, seeds: [1, 2, 3], packers: spec.packers === undefined ? 4 : spec.packers, little: null, deadline: spec.deadline ?? null, deadlineImpossible: spec.deadline !== undefined && spec.deadline <= SYNTHETIC_CTX.lastArrival, climb: spec.climb === true };
  const ctx = { ...SYNTHETIC_CTX, deadline: question.deadline, deadlineImpossible: question.deadlineImpossible }, seen = [], rounds = [];
  for (let next = nextTrials(question, seen); next.length; next = nextTrials(question, seen)) {
    for (const t of next) seen.push({ ...t, summary: spec.shift(t.pickers, t.seed, t.packers) });
    rounds.push(seen.length);
  }
  const answerAt = (upTo) => {
    const decision = json({ ...decide(question, seen.slice(0, upTo)), deadlineMin: question.deadline, originClock: "07:30" }), a = { decision, ctx: { ...SYNTHETIC_DATA, deadline: ctx.deadline, deadlineImpossible: ctx.deadlineImpossible } };
    // the command line's sentences (with its settings to type), and the page's words in both languages
    const said = json(answerWords(a, "en")), cliSaid = Object.fromEntries(["answer", "limit", "table", "problems", "assumptions"].map((k) => [k, said[k]]));
    return { ...cliSaid, ...a, orders: null, trials: seen.slice(0, upTo).map(({ pickers, packers, seed, summary }) => ({ pickers, packers, seed, id: null, status: summary.status, packedAt: summary.packedAt ?? null })), words: bothWords(a) };
  };
  return { answer: answerAt(seen.length), partial: rounds.slice(0, -1).map((n) => ({ ...answerAt(n), done: n })) };
}

// The synthetic ctx as plain data (what people.js returns beside a decision): the file's sentences recorded, not a function.
const SYNTHETIC_DATA = { ...SYNTHETIC_CTX, file: undefined, deadline: null, deadlineImpossible: false, said: record(SYNTHETIC_CTX.file), lead: null };
delete SYNTHETIC_DATA.file;
const bothWords = (a) => ({ en: json(answerWords(a, "en", { page: true })), ko: json(answerWords(a, "ko", { page: true })) });
const FIVE_DAYS = [["2023-03-06", 1180], ["2023-03-07", 1240], ["2023-03-08", 1310], ["2023-03-09", 1295], ["2023-03-10", 2210]];
/** A file of several days, made up: the normal day and the busiest one played with their own shifts, the busiest from the normal day's crew (crewDays.js). */
function playDays(normal, busiest, why) {
  const first = play(normal).answer, next = secondQuestion({ lo: 1 }, first.decision), [nd, bd] = [FIVE_DAYS[2], FIVE_DAYS[4]];
  const part = (role, [day, units], a) => ({ role, day, units, answer: a.answer, limit: a.limit, table: a.table, problems: a.problems, assumptions: a.assumptions, decision: a.decision, ctx: a.ctx, orders: null, trials: a.trials });
  const parts = [part("normal", nd, first), next.skip ? { role: "busiest", day: bd[0], units: bd[1], skipped: next.why, answer: dayWords("en").skipped(next.why) } : part("busiest", bd, play({ ...busiest, lo: next.question.lo }).answer)];
  const ctx = { hi: 8, deadline: null, withYear: false }, a = { answer: headline(parts.map((p) => ({ role: p.role, day: p.day, units: p.units, decision: p.decision ?? null, why: p.skipped })), ctx, "en"), ctx, parts,
    orders: { columns: { order: "order_id", sku: "sku", qty: "qty", time: "order_time" }, day: { used: bd[0], by: "busiest", all: FIVE_DAYS.map(([day, lines]) => ({ day, lines })) } }, plan: { reason: null, days: 5 } };
  return { ...a, words: bothWords(a), synthetic: why };
}

function refusal(errFile, csvFile) {
  const message = fs.readFileSync(errFile, "utf8").replace(/\r\n/g, "\n").replace(/^Error: /, "").trimEnd();
  const text = fs.readFileSync(csvFile, "utf8");
  return { refused: message, header: parse(text).header, ask: readTable(text).ask, words: refusalWords(message) }; // ask: what the reader is not sure of, as the engine returns it
}

function build() {
  const out = {}, cli = (name) => JSON.parse(fs.readFileSync(path.join(ANSWERS, "cli", name + ".json"), "utf8"));
  const example = path.join(HERE, "examples/footwear-2023-01-12.csv");
  const header = parse(fs.readFileSync(example, "utf8")).header; // what the engine gives with an answer, for the column form
  for (const name of ["example", "late"]) {
    const a = cli(name);
    out[name] = { answer: a.answer, limit: a.limit, table: a.table, problems: a.problems, assumptions: a.assumptions, decision: a.decision, ctx: a.ctx, orders: a.orders,
      trials: a.trials, header, words: bothWords(a), source: `node lab/cli.js people src/ask/examples/footwear-2023-01-12.csv${name === "late" ? " --deadline 12:00" : ""} --jobs 1 --json` };
  }
  // Why late, for the example: the crew one below the answer, and the deadline the answer's crew meets.
  {
    const w = cli("why");
    out.why = { pickers: 2, deadline: "12:30", answer: w.answer, causes: w.causes, table: w.table, moment: w.moment, problems: w.problems, assumptions: w.assumptions,
      decision: { mode: w.decision.mode, deadlineMin: w.decision.deadlineMin, originClock: w.decision.originClock }, lang: "en",
      words: { en: json(whyWordsOf(w, "en", { page: true })), ko: json(whyWordsOf(w, "ko", { page: true })) },
      source: "node lab/cli.js why src/ask/examples/footwear-2023-01-12.csv --pickers 2 --deadline 12:30 --jobs 1 --json" };
  }
  out.refused = { ...refusal(path.join(ANSWERS, "cli/refused.err"), path.join(HERE, "examples/refused.csv")), source: "node lab/cli.js people src/ask/examples/refused.csv" };
  out.columns = { ...refusal(path.join(ANSWERS, "cli/columns.err"), path.join(HERE, "examples/columns.csv")), source: "node lab/cli.js people src/ask/examples/columns.csv" };
  // A day of several: the example's own answer, worded as if the file had held two more days (their sizes are the dataset's 11 and 13 January).
  {
    const a = cli("example"), day = { used: "2023-01-12", by: "busiest", all: [{ day: "2023-01-11", lines: 690 }, { day: "2023-01-12", lines: 1574 }, { day: "2023-01-13", lines: 545 }] };
    const b = { ...a, ctx: { ...a.ctx, said: [{ $w: "day", args: [day.used, day.by, day.all] }, ...a.ctx.said] }, orders: { ...a.orders, day } }, words = bothWords(b);
    out.days = { ...json(answerWords(b, "en")), open: undefined, decision: a.decision, ctx: b.ctx, orders: b.orders, trials: a.trials, header, words, synthetic: "the example's answer, worded as if its file had held three days" };
  }
  // A real file of several days: five days of the dataset (9 to 13 January 2023), answered for a normal day and for the busiest (12 January, the example's day).
  {
    const a = cli("week");
    out.week = { reading: a.reading, answer: a.answer, ctx: a.ctx, parts: a.parts, orders: a.orders, plan: a.plan, header, words: bothWords(a),
      source: "node src/ask/make/footwear_csv.js week.csv 2023-01-09 2023-01-10 2023-01-11 2023-01-12 2023-01-13 && node lab/cli.js people week.csv --jobs 1 --json" };
  }
  out.twodays = playDays(SYNTHETIC.deadline_free, SYNTHETIC.busy, "a normal day that 3 pickers do and a busiest day that needs 6");
  out.skipped = playDays(SYNTHETIC.unfinished, SYNTHETIC.busy, "a normal day that no crew finishes, so the busiest is not simulated");
  // What the reader is not sure of: two columns that could both be the order number (lab/lib/columns.js asks), as the engine returns it.
  {
    const baskets = new Set(); // a basket number per transaction: two numbers that both name an order
    const text = ["transaction,basket,sku,size,qty,time", ...fs.readFileSync(example, "utf8").replace(/\r\n/g, "\n").trim().split("\n").slice(1, 40).map((l) => { const c = l.split(","); return [c[0], `B-${7000 + baskets.add(c[0]).size}`, ...c.slice(1)].join(","); })].join("\n");
    const { warehouse } = require("../../../lab/lib/engine").floor({ strategy: "CLASS-BASED", layout: null }, {});
    let e = null;
    try { readTimes(text, warehouse, {}); } catch (x) { e = x; }
    if (!e || !e.ask || !e.ask.length) throw Error("the ask case no longer asks: choose another header");
    out.ask = { refused: e.message, header: parse(text).header, ask: e.ask, words: refusalWords(e.message), synthetic: "a file whose transaction and basket columns could both be the order number" };
  }
  for (const [name, spec] of Object.entries(SYNTHETIC)) {
    const { answer, partial } = play(spec);
    if (name === "deadline_free" || name === "busy") continue; // only parts of the two-day answers
    out[name] = { ...answer, synthetic: spec.why };
    // While the search runs, the page shows the crews so far and no sentence (the stand-in sends the same).
    if (name === "deadline") { const p = partial.at(-1); out.partial = { decision: { ...p.decision, shown: null }, orders: null, trials: p.trials, done: p.done, synthetic: spec.why + ", after its last round but one" }; }
  }
  return out;
}

// Which file and deadline replays which answer (src/ask/standin.js), by a key of the file's text.
function index() {
  const { textKey } = require("../content.js"), key = (f) => textKey(fs.readFileSync(path.join(HERE, "examples", f), "utf8"));
  return { files: [{ name: "footwear-2023-01-12.csv", key: key("footwear-2023-01-12.csv"), answer: "example" },
    { name: "footwear-2023-01-12.csv", key: key("footwear-2023-01-12.csv"), deadline: "12:00", answer: "late" },
    { name: "refused.csv", key: key("refused.csv"), answer: "refused" }, { name: "columns.csv", key: key("columns.csv"), answer: "columns" }] };
}
function files() {
  return Object.fromEntries(Object.entries({ ...build(), index: index() }).map(([name, a]) => [name + ".json", JSON.stringify(a, null, 1) + "\n"]));
}
if (require.main === module) {
  const check = process.argv.includes("--check"), wrong = [];
  for (const [name, text] of Object.entries(files())) {
    const at = path.join(ANSWERS, name);
    if (check) { if (!fs.existsSync(at) || fs.readFileSync(at, "utf8").replace(/\r\n/g, "\n") !== text) wrong.push(name); }
    else fs.writeFileSync(at, text);
  }
  if (wrong.length) { console.error("not as src/ask/make/answers.js writes them: " + wrong.join(", ")); process.exitCode = 1; }
  else console.log(check ? "answers up to date" : "answers written");
}
module.exports = { build, files, play, SYNTHETIC };
