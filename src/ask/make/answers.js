"use strict";
// Writes src/ask/answers/*.json, the answers the page replays until the engine runs in the page (part 2).
//   real:      example, late   the command line's JSON (answers/cli/*.json), plus words.ko from the real render()
//              why             the why tool's JSON for the example with 2 pickers (English only: whyWords.js has no Korean table yet)
//              refused, columns the command line's refusal text (answers/cli/*.err) for two hostile files
//   synthetic: every other state, from lab/lib/crew.js nextTrials/decide and crewWords.js render, driven by a made-up
//              shift (`shift` below) instead of the simulator: the engine's own search and sentences, not a simulated day
// Each answer carries words: { en, ko } ({ answer, limit, table, assumptions, problems }), and synthetic answers say so.
//   node src/ask/make/answers.js            write;  --check  exit 1 if a file differs (scripts/test_ask_page.js)
const fs = require("node:fs");
const path = require("node:path");
const { readOrders } = require("../../../lab/lib/orders");
const { parse } = require("../../../lab/lib/csv");
const { nextTrials, decide } = require("../../../lab/lib/crew");
const crewWords = require("../../../lab/lib/crewWords");
const KO = require("../crew.ko.js");

const HERE = path.join(__dirname, ".."), ANSWERS = path.join(HERE, "answers");
crewWords.LANGS.ko = KO; // the Korean table, registered without editing lab/
const json = (x) => JSON.parse(JSON.stringify(x)); // as the command line writes it: Infinity becomes null, undefined goes
const clockMin = (s) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };
const wordsOf = (decision, ctx) => Object.fromEntries(["en", "ko"].map((lang) => [lang, json(crewWords.render(decision, ctx, lang))]));

/** render()'s ctx for an answer of the command line, rebuilt as lab/tools/people.js builds it (one day, no options but deadline). */
function ctxFor(cli, file) {
  const { warehouse } = require("../../../lab/lib/engine").floor({ strategy: "CLASS-BASED", layout: null }, {});
  const read = readOrders(fs.readFileSync(file, "utf8"), warehouse, { linesPerWave: 24, waveWindowMin: 30 });
  const w0 = read.waves[0].atMin, arrivals = read.waves.map((w) => ({ atMin: w.atMin - w0, lines: w.orders.reduce((n, o) => n + o.lines.length, 0) }));
  const lastArrival = arrivals.at(-1).atMin, pairs = arrivals.reduce((n, w) => n + w.lines, 0), d = cli.decision, deadline = d.deadlineMin ?? null;
  return { origin: clockMin(d.originClock), deadline, deadlineImpossible: deadline !== null && deadline <= lastArrival, lastArrival, seeds: 3, hi: 8,
    hours: Math.min(24, Math.ceil(lastArrival / 60 + Math.max(8, pairs / 150))), packers: 4, timeColumn: read.columns.time ?? null, encoding: undefined,
    dateOnly: false, start: null, clamped: 0, mapping: false, day: cli.orders.day, hasQuantity: read.columns.qty !== undefined, unitSec: null,
    warnings: read.warnings, linesPerWave: 24, waveWindowMin: 30 };
}

// A made-up shift for the synthetic states: what one trial of the simulator would summarise (crew.js summarize()).
const trial = (packedAt, more = {}) => ({ status: "ok", error: null, finished: true, packedAt, pickedAt: packedAt - 4, waitPct: 12, shortPct: 0,
  lastArrival: 100, waitingAtLastArrival: 40, leastWorkShare: 0.8, ...more });
const SYNTHETIC = {
  deadline: { why: "a deadline that 5 pickers meet on every try", deadline: 330, shift: (n, seed) => trial(120 + 900 / n + 3 * seed, { waitPct: 8 + 2 * n }) },
  impossible: { why: "a deadline before the last orders arrive", deadline: 90, shift: (n, seed) => trial(120 + 900 / n + 3 * seed) },
  atmost: { why: "a day so large that an eighth picker still saves much", shift: (n, seed) => trial(200 + 2400 / n + 4 * seed, { waitPct: 10 + n }) },
  unfinished: { why: "a day that even 8 pickers do not finish within the run", shift: () => trial(null, { finished: false, packedAt: null, pickedAt: null }) },
  untrusted: { why: "a file whose SKUs often find no stock", shift: (n, seed) => trial(150 + 600 / n + seed, { shortPct: 6.5 }) },
  stuck: { why: "a try in which pickers got stuck in the aisles", shift: (n, seed) => (n === 6 && seed === 2 ? { ...trial(null), status: "stuck", finished: false, packedAt: null, pickedAt: null } : trial(140 + 700 / Math.min(n, 5) + 2 * seed, { waitPct: 9 + 3 * n })) },
};
const SYNTHETIC_CTX = { origin: 7 * 60 + 30, lastArrival: 100, seeds: 3, hi: 8, hours: 10, packers: 4, timeColumn: "order_time", encoding: undefined, dateOnly: false,
  start: null, clamped: 0, mapping: false, day: null, hasQuantity: true, unitSec: null, warnings: [], linesPerWave: 24, waveWindowMin: 30 };

/** The search of lab/tools/people.js with `shift` in place of the simulator. Returns the answer and one partial answer per round. */
function play(spec) {
  const question = { lo: 1, hi: 8, seeds: [1, 2, 3], packers: 4, little: null, deadline: spec.deadline ?? null, deadlineImpossible: spec.deadline !== undefined && spec.deadline <= SYNTHETIC_CTX.lastArrival };
  const ctx = { ...SYNTHETIC_CTX, deadline: question.deadline, deadlineImpossible: question.deadlineImpossible }, seen = [], rounds = [];
  for (let next = nextTrials(question, seen); next.length; next = nextTrials(question, seen)) {
    for (const t of next) seen.push({ ...t, summary: spec.shift(t.pickers, t.seed) });
    rounds.push(seen.length);
  }
  const answerAt = (upTo) => {
    const decision = json({ ...decide(question, seen.slice(0, upTo)), deadlineMin: question.deadline, originClock: "07:30" }), words = wordsOf(decision, ctx);
    return { ...words.en, decision, orders: null, trials: seen.slice(0, upTo).map(({ pickers, packers, seed, summary }) => ({ pickers, packers, seed, id: null, status: summary.status })), words };
  };
  return { answer: answerAt(seen.length), partial: rounds.slice(0, -1).map((n) => ({ ...answerAt(n), done: n })) };
}

function refusal(errFile, csvFile) {
  const message = fs.readFileSync(errFile, "utf8").replace(/\r\n/g, "\n").replace(/^Error: /, "").trimEnd();
  return { refused: message, header: parse(fs.readFileSync(csvFile, "utf8")).header };
}

function build() {
  const out = {}, cli = (name) => JSON.parse(fs.readFileSync(path.join(ANSWERS, "cli", name + ".json"), "utf8"));
  const example = path.join(HERE, "examples/footwear-2023-01-12.csv");
  for (const name of ["example", "late"]) {
    const a = cli(name), ctx = ctxFor(a, example);
    out[name] = { answer: a.answer, limit: a.limit, table: a.table, problems: a.problems, assumptions: a.assumptions, decision: a.decision, orders: a.orders,
      trials: a.trials, words: wordsOf(a.decision, ctx), source: `node lab/cli.js people src/ask/examples/footwear-2023-01-12.csv${name === "late" ? " --deadline 12:00" : ""} --jobs 1 --json` };
  }
  // Why late, for the example: the crew one below the answer, and the deadline the answer's crew meets.
  {
    const w = cli("why");
    out.why = { pickers: 2, deadline: "12:30", answer: w.answer, causes: w.causes, table: w.table, moment: w.moment, problems: w.problems, assumptions: w.assumptions,
      decision: { mode: w.decision.mode, deadlineMin: w.decision.deadlineMin, originClock: w.decision.originClock }, lang: "en",
      source: "node lab/cli.js why src/ask/examples/footwear-2023-01-12.csv --pickers 2 --deadline 12:30 --jobs 1 --json" };
  }
  out.refused = { ...refusal(path.join(ANSWERS, "cli/refused.err"), path.join(HERE, "examples/refused.csv")), source: "node lab/cli.js people src/ask/examples/refused.csv" };
  out.columns = { ...refusal(path.join(ANSWERS, "cli/columns.err"), path.join(HERE, "examples/columns.csv")), source: "node lab/cli.js people src/ask/examples/columns.csv" };
  // Several days: the example's own answer, worded as if the file had held two more days (their sizes are the dataset's 11 and 13 January).
  {
    const a = cli("example"), day = { used: "2023-01-12", by: "busiest", all: [{ day: "2023-01-11", lines: 690 }, { day: "2023-01-12", lines: 1574 }, { day: "2023-01-13", lines: 545 }] };
    const ctx = { ...ctxFor(a, example), day }, words = wordsOf(a.decision, ctx);
    out.days = { ...words.en, decision: a.decision, orders: { ...a.orders, day }, trials: a.trials, words, synthetic: "the example's answer, worded as if its file had held three days" };
  }
  for (const [name, spec] of Object.entries(SYNTHETIC)) {
    const { answer, partial } = play(spec);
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
module.exports = { build, files, ctxFor, play, SYNTHETIC };
