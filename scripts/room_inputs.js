"use strict";
// Which facts about a visitor's room move the answer? One thing changed at a time, the same seeds: the tables of
// docs/design/what-to-ask.md, made again. Exploratory, development seeds from 11001.
//
//   node scripts/room_inputs.js --out=<folder> [--part=work|crew|both] [--shard=i/n]   runs, one line of JSON a run
//   node scripts/room_inputs.js --table=<folder>                                         the two tables, in markdown
//
// Two parts:
//   work  Every order there from the first minute, 4 pickers and 4 packers, 3 seeds: the minute of the last pick. 4 files,
//         13 changes, 156 runs (about 3 min of CPU).
//   crew  The crew the search names (people's search, packers found too, 10 seeds, one picker more saves little below
//         15 min): 2 files, 5 changes (about 6 min of CPU).
// The room: 6 aisles of 7.2 m, 1.5 m clear, one shelf, products scattered (seed 1), as many a shelf as 72 places need for
// the file's products; a tote of 4 shoe boxes. The day: midnight to midnight (start 00:00, cutoff 24:00).
// The seconds a pick are the engine's rule (settings.pickSec, docs/design/pace.md): the mean of a pick at waist height,
// search, touch and scan scaled together; interruptions are not. Without it the engine's own draws (15.1 s at waist).
// --shard=i/n runs every n-th job from the i-th, so two processes split the work (the CPU is shared: two at most).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { open } = require("../lab/lib/question");
const { productsWarehouse, fillRoom } = require("../lab/lib/roomFill");
const { freeze } = require("../lab/lib/spec");
const E = require("../lab/lib/engine");
const crew = require("../lab/lib/crew");

const root = path.resolve(__dirname, "..");
const arg = (k) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : null; };

const DAYS = [
  { key: "webshop", file: "people/webshop.csv", day: "2026-11-03" }, { key: "morning_peak", file: "people/morning_peak.csv" },
  { key: "long_orders", file: "people/long_orders.csv" }, { key: "single_lines", file: "people/single_lines.csv" },
];
const WORK = [
  { key: "nothing" }, { key: "tote of 8 boxes", rules: { tripUnits: 8 } }, { key: "cart of 24 boxes", rules: { tripUnits: 24 } },
  { key: "7.5 s a pick", rules: { pickSec: 7.5 } }, { key: "10 s a pick", rules: { pickSec: 10 } }, { key: "22 s a pick", rules: { pickSec: 22 } },
  { key: "7.5 s a pick and the cart", rules: { pickSec: 7.5, tripUnits: 24 } }, { key: "walking 0.9 m/s instead of 1.2", rules: { walkSpeedTote: 0.9 } },
  { key: "12 aisles instead of 6", room: { aisles: 12 } }, { key: "aisles 12 m long instead of 7.2", room: { aisleLengthM: 12 } },
  { key: "aisles 2.4 m wide instead of 1.5", room: { aisleWidthM: 2.4 } }, { key: "five shelves, products spread over them", room: { levels: 5 } },
  { key: "6 s lost whenever somebody else is in the aisle", rules: { companySec: 6 } },
];
const CREW_DAYS = ["morning_peak", "long_orders"];
const CREW = [
  { key: "nothing" }, { key: "12 aisles instead of 6", room: { aisles: 12 } }, { key: "a pick takes half the time (7.5 s)", rules: { pickSec: 7.5 } },
  { key: "a cart of 24 boxes instead of a tote of 4", rules: { tripUnits: 24 } }, { key: "both", rules: { pickSec: 7.5, tripUnits: 24 } },
];
const WORK_SEEDS = [11001, 11002, 11003], CREW_SEEDS = Array.from({ length: 10 }, (_, i) => 11001 + i);
const places = { rule: "scattered", seed: 1 };

/** The file's day and the room for it: one shelf, as many products a shelf as 72 places need. */
function setting(d, change) {
  const text = fs.readFileSync(path.join(root, "lab/samples", d.file), "utf8");
  const q = open({ text, encoding: null }, { start: "00:00", cutoff: "24:00", ...(d.day && { day: d.day }) }, productsWarehouse(text));
  const ask = q.asks.find((a) => !d.day || a?.day === d.day) ?? q.asks[0], day = q.forDay(ask), used = day.day ? day.day.used : null;
  const products = fillRoom({ aisles: 12, aisleLengthM: 12, aisleWidthM: 1.5, levels: 6, productsPerShelf: 6 }, text, { day: used, places }).products.length;
  const per = Math.ceil(products / 72), room = { aisles: 6, aisleLengthM: 7.2, aisleWidthM: 1.5, levels: 1, productsPerShelf: per, ...change.room };
  const carry = change.rules?.tripUnits ?? 4, fill = fillRoom(room, text, { day: used, places, toteUnits: carry });
  return { q, day, fill, products, per };
}

function runner(s, change, asap) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "room-inputs-"));
  fs.writeFileSync(path.join(tmp, "day.csv"), s.day.text);
  const b = s.q.base("day.csv", s.day, { packers: null });
  return {
    run(t) {
      const { job, inputs } = freeze({ ...b, ...(asap && { release: { mode: "asap" } }), rules: { ...b.rules, ...change.rules }, pickers: t.pickers, packers: t.packers, seed: t.seed, layout: s.fill.layout }, tmp);
      let rec;
      try { rec = E.runJob(job, inputs); } catch (e) { rec = { status: "error", error: e.message.split("\n")[0] }; }
      return { s: crew.summarize(rec, s.day.arrivals, s.day.pairsOf), err: rec.error };
    },
    done: () => fs.rmSync(tmp, { recursive: true, force: true }),
  };
}

function work(d, change) {
  const s = setting(d, change), r = runner(s, change, true);
  const xs = WORK_SEEDS.map((seed) => r.run({ pickers: 4, packers: 4, seed }));
  r.done();
  const bad = xs.find((x) => x.err || !x.s.finished);
  return { products: s.products, per: s.per, orders: s.fill.day.orders.length, picked: bad ? null : xs.reduce((n, x) => n + x.s.pickedAt, 0) / xs.length, err: bad ? (bad.err ?? "unfinished") : null };
}

function crewOf(d, change) {
  const s = setting(d, change), r = runner(s, change, false), kept = new Map();
  const get = (t) => { const k = [t.pickers, t.packers, t.seed].join("/"); if (!kept.has(k)) kept.set(k, r.run(t)); return kept.get(k); };
  const question = { lo: 1, hi: 8, seeds: CREW_SEEDS, packers: null, little: 15, deadline: null, deadlineImpossible: false }, seen = [];
  for (let next = crew.nextTrials(question, seen); next.length; next = crew.nextTrials(question, seen)) for (const t of next) seen.push({ ...t, summary: get(t).s });
  r.done();
  const dec = crew.decide(question, seen);
  return { orders: s.fill.day.orders.length, crew: dec.crew ? [dec.crew.pickers, dec.crew.packers] : null, mode: dec.mode, limit: dec.limit?.kind ?? null, trials: kept.size };
}

function table(dir) {
  const rows = fs.readdirSync(dir).filter((f) => f.endsWith(".jsonl")).flatMap((f) => fs.readFileSync(path.join(dir, f), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)));
  const at = (part, day, change) => rows.find((x) => x.part === part && x.day === day && x.change === change);
  const out = [];
  if (rows.some((x) => x.part === "crew")) {
    out.push(`| One thing changed | ${CREW_DAYS.map((k) => `\`${k}\` (${at("crew", k, "nothing")?.orders ?? "?"} orders)`).join(" | ")} |`, `|---|${CREW_DAYS.map(() => "---").join("|")}|`);
    for (const c of CREW) out.push(`| ${c.key} | ${CREW_DAYS.map((k) => { const x = at("crew", k, c.key); return !x ? "–" : x.error ? "error" : x.crew ? `${x.crew[0]} + ${x.crew[1]}` : "none"; }).join(" | ")} |`);
    out.push("");
  }
  if (rows.some((x) => x.part === "work")) {
    out.push(`| One thing changed | ${DAYS.map((d) => `\`${d.key}\``).join(" | ")} |`, `|---|${DAYS.map(() => "---").join("|")}|`);
    for (const c of WORK) out.push(`| ${c.key} | ${DAYS.map((d) => {
      const x = at("work", d.key, c.key), b = at("work", d.key, "nothing");
      if (!x) return "–";
      if (x.error || x.picked === null) return x.error ?? "unfinished";
      if (c.key === "nothing") return `${x.picked.toFixed(1)} min`;
      const p = Math.round((x.picked / b.picked - 1) * 100);
      return `${p > 0 ? "+" : ""}${p} %`;
    }).join(" | ")} |`);
  }
  console.log(out.join("\n"));
}

const tableDir = arg("table");
if (tableDir) { table(tableDir); process.exit(0); }
const out = arg("out"), part = arg("part") ?? "both", [I, N] = (arg("shard") ?? "0/1").split("/").map(Number);
if (!out) { console.error("usage: node scripts/room_inputs.js --out=<folder> [--part=work|crew|both] [--shard=i/n] | --table=<folder>"); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const jobs = [
  ...(part !== "crew" ? DAYS.flatMap((d) => WORK.map((c) => ({ part: "work", d, c }))) : []),
  ...(part !== "work" ? CREW_DAYS.flatMap((k) => CREW.map((c) => ({ part: "crew", d: DAYS.find((d) => d.key === k), c }))) : []),
].filter((_, i) => i % N === I);
for (const { part: p, d, c } of jobs) {
  const c0 = process.cpuUsage();
  let row;
  try { row = p === "work" ? work(d, c) : crewOf(d, c); } catch (e) { row = { error: e.stack.split("\n").slice(0, 3).join(" ") }; }
  const u = process.cpuUsage(c0);
  fs.appendFileSync(path.join(out, `r-${I}.jsonl`), JSON.stringify({ part: p, day: d.key, change: c.key, ...row, cpu: +((u.user + u.system) / 1e6).toFixed(1) }) + "\n");
  console.log(`${p} ${d.key} / ${c.key}: done`);
}
