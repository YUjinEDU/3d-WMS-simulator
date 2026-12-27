"use strict";
// The race film, part 1: the built-in example day (the order file behind src/ask/answers/example.json) run for three crew
// sizes by the same engine with the same job as the `people` answer (lab/tools/people.js: question.js base(), spec.js freeze,
// engine.js runJob), and written down as it happens: where each picker is every second, what they are doing, how many orders
// have come in and how many are packed. race_draw.py turns one try of it into the film.
//
//   node scripts/film/race_trace.js [--out DIR] [--numbers FILE] [--crews 2,3,4] [--table 2,3,4,8] [--jobs 2]
//
// The crews: those of the answer page's race (lab/lib/race.js raceOf: one fewer than the answer recommends, the answer, one more,
// with the answer's packers, a neighbour the answer did not run at them included and marked not tried), or --crews; each on every
// seed the answer tried,
// one process per run, at most --jobs (never more than 2: CLAUDE.md) at a time. DIR (default scripts/film/out, ignored by
// git) gets race.json, the numbers the film shows, and trace-<crew>.json of the try it shows: the seed whose ends lie
// closest to the answer's means (the typical try, not the best one). --numbers FILE gets the small table the README quotes:
// for the shown seed and each --table crew its finish, the minutes the last picker saved (one smaller crew on the same seed is
// run for it) and the share of time waiting; for the film's crews also the earliest and latest finish over the seeds.
// Exit 1 when a run is stuck or unfinished, or when the runs do not give the answer's own numbers: a crew's mean, earliest
// and latest end over the seeds must equal its row of example.json to the tenth of a minute. The film would then show
// something the answer does not say: make the answer again first (src/ask/make/answers.js), then the film.
//
// What another drawing of the same picture (the answer page) needs to know, found out here:
// - When to read: after each World step (World.prototype.step: sim.step, then the run log), so log.current holds this
//   tick's waits. The floor does not move: racks (racksForGrid(sim.traffic)) and benches (sim.anchors.packTables, the first
//   sim.packStationCount; a bench is its middle plus rackClearance.js TABLE) are read once. All in metres, x and z.
// - Who: sim.pickers.slice(0, sim.pickerCount). The other slots of the 8 stand parked at fixed places for the whole run.
// - Doing what: phase "idle", "off_shift" (no more work now) and "break" mean not on a trip: they stand at the start.
//   Every other phase is a trip (setup, travel, transfer = at the shelf, queue_unload, unload, to_staging).
// - Waiting: world.log.current.has(id), the engine's own open wait (the answer's "waiting in aisles" share counts the same
//   records). Waiting in the queue at packing is one (phase queue_unload with a wait); standing at the start with nothing
//   to do is not (idle / off_shift, no wait). Most waits last seconds: a frame of the film spans about 50 s of the day in
//   the rush, so a picker is drawn waiting if any sample inside that frame's span waited.
// - Orders in: the waves still in world.toCome have not arrived (each wave's [3] lists its orders); packed:
//   sim.wms.metrics.ordersPacked. Benches busy: sim.packStations, enabled ones, activeJob set.
// - Size and cost: one sample a second, 3 pickers over the day: about 16,500 samples, 2.8 MB of JSON; a run is about
//   10 s of CPU. The done time is crew.js summarize(record).packedAt, minutes after minute 0 (the first pick trip); the
//   clock is that plus question.js forDay(...).origin.
const fs = require("node:fs");
const path = require("node:path");
const { fork } = require("node:child_process");

const ROOT = path.resolve(__dirname, "../..");
const FILE = "src/ask/examples/footwear-2023-01-12.csv";          // the example of the answer page, as example.json's "source" runs it
const ANSWER = path.join(ROOT, "src/ask/answers/example.json");
let PACKERS = 4; // the packers of every crew: those of the answer's recommended crew (main), people.js's default 4 until the answer names them
const EVERY = 4;                                                    // ticks between samples: 1 s of the day

const args = process.argv.slice(2), opt = (name, d) => { const i = args.indexOf(`--${name}`); return i < 0 ? d : args[i + 1]; };
const OUT = path.resolve(opt("out", path.join(__dirname, "out")));
const runFile = (crew, seed) => path.join(OUT, "runs", `trace-${crew}-s${seed}.json`);

// The job of one crew, built the way people.js builds it (input: just the file, as example.json's source).
function jobFor(pickers, seed) {
  const { freeze, readTextInfo } = require("../../lab/lib/spec");
  const { floor } = require("../../lab/lib/engine");
  const { open } = require("../../lab/lib/question");
  const { warehouse } = floor({ strategy: "CLASS-BASED", layout: null }, {});
  const q = open(readTextInfo(FILE, ROOT), { file: FILE }, warehouse);
  if (q.asks.length !== 1 || q.asks[0] !== null) throw Error("the example file is no longer one day; this film shows one day");
  const day = q.forDay(q.asks[0]);
  const base = q.base(FILE, day, { packers: PACKERS });
  return { frozen: freeze({ ...base, pickers, packers: PACKERS, seed }, ROOT), day };
}

// One run: the engine's own runJob, with its step watched every EVERY ticks; the record is read as people.js reads it.
function one(pickers, seed, bare) {
  const { World, runJob } = require("../../lab/lib/engine");
  const { racksForGrid } = require("../../src/core/sim/movement/rackClearance");
  const { summarize } = require("../../lab/lib/crew");
  const cpu = process.cpuUsage(), { frozen, day } = jobFor(pickers, seed);
  const phases = [], code = (p) => { let i = phases.indexOf(p); if (i < 0) i = phases.push(p) - 1; return i; };
  const orders = (waves) => waves.reduce((n, w) => n + w[3].length, 0);
  const samples = [];
  let world = null, totalOrders = 0;
  const step = World.prototype.step;
  World.prototype.step = function traced() { // reads the state after each step and changes nothing
    step.call(this);
    const s = this.sim;
    if (world !== this) { world = this; totalOrders = orders(this.toCome) + orders(s.waves); }
    if (bare || s.tickCount % EVERY) return;
    samples.push([
      Math.round(s.simTime), totalOrders - orders(this.toCome), s.wms.metrics.ordersPacked,
      s.pickers.slice(0, s.pickerCount).map((p) => [Math.round(p.x * 100) / 100, Math.round(p.z * 100) / 100, code(p.phase), this.log.current.has(p.id) ? 1 : 0]),
      s.packStations.filter((k) => k.enabled).map((k) => (k.activeJob ? 1 : 0)),
    ]);
  };
  let floorPlan = null;
  const record = runJob(frozen.job, frozen.inputs, (w) => {
    const s = w.sim, r2 = (v) => Math.round(v * 100) / 100;
    floorPlan = {
      racks: racksForGrid(s.traffic).map((r) => [r2(r.x0), r2(r.z0), r2(r.x1), r2(r.z1)]),
      tables: s.anchors.packTables.slice(0, s.packStationCount).map((t) => [r2(t.x), r2(t.z)]),
    };
  });
  World.prototype.step = step;
  const sum = summarize(record, day.arrivals, day.pairsOf), used = process.cpuUsage(cpu);
  const out = { pickers, seed, packers: PACKERS, origin: day.origin, totalOrders, phases, floor: floorPlan, everySec: EVERY / 4,
    status: record.status, finished: sum.finished, packedAt: sum.packedAt, pickedAt: sum.pickedAt, waitPct: sum.waitPct, unpacked: sum.unpacked,
    cpuSec: +((used.user + used.system) / 1e6).toFixed(1), samples };
  fs.mkdirSync(path.dirname(runFile(pickers, seed)), { recursive: true });
  fs.writeFileSync(runFile(pickers, seed), JSON.stringify(out));
}

const clock = (min) => { const m = Math.round(min); return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };

async function main() {
  const { round, mean } = require("../../lab/lib/stats"), { raceOf, rowsOf } = require("../../lab/lib/race");
  const answer = JSON.parse(fs.readFileSync(ANSWER, "utf8")), d = answer.decision;
  // The answer recommends pickers, and perhaps packers too ({ pickers, packers } or decision.packers); otherwise the crews
  // keep the packers the answer tried them with.
  const named = d.recommended && typeof d.recommended === "object" ? d.recommended : null, rec = named ? named.pickers : d.recommended;
  const recPackers = named?.packers ?? d.packers ?? null;
  const plan = raceOf(answer), rows = rowsOf(d); // the page's own race of this answer, and every row with the packers it ran with
  PACKERS = plan ? plan.packers : recPackers ?? (rows.filter((r) => r.pickers === rec).sort((a, b) => b.tried - a.tried)[0]?.packers ?? PACKERS);
  if (!Number.isInteger(rec)) throw Error("the example answer recommends no crew; there is nothing to race");
  const crews = opt("crews", null)?.split(",").map(Number) ?? (plan ? plan.crews.map((c) => c.pickers) : [rec - 1, rec, rec + 1]);
  const seedsOf = (c) => answer.trials.filter((t) => t.pickers === c && t.packers === PACKERS).map((t) => t.seed);
  // Every crew of the film runs on every seed the answer used for any of them; each is compared on the seeds the answer
  // tried it on (a crew it ran once, "to find the way", on that one).
  // A crew the answer did not try with these packers (fresh) runs on the same seeds and is not held to a row of the answer.
  const seeds = [...new Set(crews.flatMap(seedsOf))].sort((a, b) => a - b), fresh = crews.filter((c) => !seedsOf(c).length);
  const problems = [];
  if (!seeds.length) { console.error(`race_trace: the answer tried none of the crews ${crews.join(", ")} with ${PACKERS} packers`); process.exit(1); }
  if (fresh.length) console.log(`race_trace: ${fresh.join(", ")} pickers: not tried by the answer with ${PACKERS} packers; played on its seeds, not compared`);

  const jobs = Math.max(1, Math.min(2, Number(opt("jobs", 2)))), started = process.cpuUsage();
  const queue = crews.flatMap((c) => seeds.map((s) => [c, s]));
  const runOne = ([c, s, bare]) => new Promise((resolve, reject) => {
    const child = fork(__filename, ["--one", String(c), String(s), "--packers", String(PACKERS), "--out", OUT, ...(bare ? ["--bare"] : [])], { stdio: "inherit" });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(Error(`${c} pickers, seed ${s}: the run ended with code ${code}`))));
  });
  const runAll = () => Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => { for (let x; (x = queue.shift());) await runOne(x); }));
  await runAll();

  const read = (c, s) => JSON.parse(fs.readFileSync(runFile(c, s), "utf8"));
  const ends = {}, cpu = [];
  for (const c of crews) {
    ends[c] = {};
    for (const s of seeds) {
      const t = read(c, s);
      cpu.push(t.cpuSec);
      if (t.status !== "ok" || !t.finished) problems.push(`${c} pickers, seed ${s}: the run is ${t.status}${t.finished ? "" : ", not finished"}`);
      ends[c][s] = t.packedAt;
    }
    // The answer's own reading of the same tries: crew.js spread(), mean, earliest and latest to the tenth of a minute.
    if (fresh.includes(c)) continue;
    const xs = seedsOf(c).map((s) => ends[c][s]), got = { mean: round(mean(xs), 1), min: round(Math.min(...xs), 1), max: round(Math.max(...xs), 1) };
    const row = rows.find((r) => r.pickers === c && r.packers === PACKERS);
    if (!row) problems.push(`${c} pickers: no row in the answer`);
    else for (const k of ["mean", "min", "max"]) if (got[k] !== row.packed[k]) problems.push(`${c} pickers: the answer's ${k} is minute ${row.packed[k]}, these runs give ${got[k]}`);
  }
  // The try shown: the seed whose ends lie closest to the answer's means, over the crews it tried on every seed.
  const meanOf = (c) => mean((fresh.includes(c) ? seeds : seedsOf(c)).map((s) => ends[c][s]));
  const full = crews.filter((c) => seedsOf(c).length === seeds.length), judged = full.length ? full : crews;
  const off = (s) => judged.reduce((n, c) => n + Math.abs(ends[c][s] - meanOf(c)), 0);
  const shown = Number(opt("seed", seeds.reduce((a, b) => (off(b) < off(a) ? b : a))));
  // The README's table: more crews on the shown seed only, and the crew one smaller for each, for the minutes it saves.
  const table = opt("table", null)?.split(",").map(Number) ?? [...crews, 8];
  const need = [...new Set(table.flatMap((c) => [c - 1, c]))].filter((c) => c >= 1 && c <= 8 && !(crews.includes(c) && seeds.includes(shown)));
  queue.push(...need.map((c) => [c, shown, true]));
  const counted = new Set();
  await runAll();
  const endAt = (c) => { const t = read(c, shown); if (need.includes(c) && !counted.has(c)) { counted.add(c); cpu.push(t.cpuSec); } if (t.status !== "ok" || !t.finished) problems.push(`${c} pickers, seed ${shown}: the run is ${t.status}`); return t; };
  const first = read(crews[0], shown), origin = first.origin;
  for (const c of crews) fs.copyFileSync(runFile(c, shown), path.join(OUT, `trace-${c}.json`));
  const { user, system } = process.cpuUsage(started);
  const race = {
    file: FILE, packers: PACKERS, packersRecommended: recPackers !== null, seeds, seed: shown, origin, originClock: clock(origin), totalOrders: first.totalOrders, recommended: rec, answer: answer.answer,
    crews: crews.map((c) => ({ pickers: c, packedAt: ends[c][shown], packedClock: clock(origin + ends[c][shown]), waitPct: read(c, shown).waitPct,
      tried: !fresh.includes(c), answerMean: fresh.includes(c) ? null : clock(origin + round(meanOf(c), 1)), answerSeeds: seedsOf(c), tries: Object.fromEntries(seeds.map((s) => [s, clock(origin + ends[c][s])])) })),
    // The rush as the answer words it (limit.lastGroup: how many orders came in together, and when), for the film's event.
    burst: d.limit?.lastGroup ? { count: d.limit.lastGroup.count, atMin: d.limit.lastGroup.atMin, clock: clock(origin + d.limit.lastGroup.atMin) } : null,
    problems, cpuSec: { runs: +cpu.reduce((a, b) => a + b, 0).toFixed(1), parent: +((user + system) / 1e6).toFixed(1) },
  };
  fs.writeFileSync(path.join(OUT, "race.json"), JSON.stringify(race, null, 1));
  const shownMin = (x) => Math.round(origin + x); // the minute a clock shows
  const numbers = {
    _: "Written by scripts/film/race_trace.js (npm run film:race) beside the race film; never typed. Times are clock times of the try shown (seed). savedMin: minutes between the clocks shown for one picker fewer and this crew, on the same seed; savedByLastMin: the same before the clocks round it. waitPct: share of the pickers' time spent waiting (the answer's \"Waiting in aisles\"). earliest/latest: over the seeds run, for the crews in the film; answerSeeds: the seeds the answer itself tried that crew on (only those are checked against it).",
    file: FILE, seed: shown, seeds, start: clock(origin), recommended: rec, packers: PACKERS, packersRecommended: recPackers !== null, film: crews,
    crews: table.map((c) => {
      const t = endAt(c), prev = c > 1 ? endAt(c - 1) : null, row = rows.find((r) => r.pickers === c && r.packers === PACKERS);
      return { pickers: c, finish: clock(origin + t.packedAt), finishMin: round(t.packedAt, 1),
        savedMin: prev ? shownMin(prev.packedAt) - shownMin(t.packedAt) : null, savedByLastMin: prev ? round(prev.packedAt - t.packedAt, 1) : null, waitPct: round(t.waitPct, 1),
        ...(crews.includes(c) ? { earliest: clock(origin + Math.min(...seeds.map((s) => ends[c][s]))), latest: clock(origin + Math.max(...seeds.map((s) => ends[c][s]))) } : {}),
        answerTried: Boolean(row) && seedsOf(c).includes(shown), answerSeeds: seedsOf(c) };
    }),
  };
  // A table crew the answer tried once on this very seed must give its minute too.
  for (const n of numbers.crews) {
    const row = rows.find((r) => r.pickers === n.pickers && r.packers === PACKERS);
    if (n.answerTried && row.tried === 1 && n.finishMin !== row.packed.mean) problems.push(`${n.pickers} pickers: the answer's try ends at minute ${row.packed.mean}, this run at ${n.finishMin}`);
  }
  if (opt("numbers", null)) fs.writeFileSync(path.resolve(opt("numbers")), JSON.stringify(numbers, null, 1) + "\n");
  for (const n of numbers.crews) console.log(`table: ${n.pickers} pickers ${n.finish}, saved ${n.savedMin ?? "-"} min, waiting ${n.waitPct} %${n.earliest ? `, ${n.earliest} to ${n.latest}` : ""}`);
  for (const r of race.crews) console.log(`${r.pickers} pickers: ${Object.entries(r.tries).map(([s, t]) => `seed ${s} ${t}`).join(", ")}; mean ${r.answerMean}`);
  console.log(`shown: seed ${shown}; CPU ${cpu.reduce((a, b) => a + b, 0).toFixed(1)} s in ${cpu.length} runs`);
  if (problems.length) { console.error("race_trace: " + problems.join("; ")); process.exit(1); }
  console.log("same as the example answer: mean, earliest and latest end of every crew, on the seeds it tried");
}

if (args[0] === "--one") PACKERS = Number(opt("packers", PACKERS)), one(Number(args[1]), Number(args[2]), args.includes("--bare"));
else main().catch((e) => { console.error(e.message); process.exit(1); });
