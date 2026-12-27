"use strict";
// Watch this day in 3D (docs/design/see-your-day.md): the sim built from the payload of a try plays that try.
// For each day, one try of the people answer's job (lab/lib/question.js base, spec.js freeze, engine.js runJob) is run in the
// lab; its payload (src/core/session/yourDay.js makeDay) goes through JSON and readDay, and the sim built from it through the
// shared scenario (scripts/session.js create) is played to the end three ways:
//   1. recording.js playTo, tick by tick: the try's last tick, its checkpoint, its state digest, and the minute of its last
//      packed order: the lab's own rule (World.finished) says done on that tick and not 10 s before;
//   2. as Replay plays it: loadScenario's playTo to tick 0, then Recording.advance in frames of 1/60 s at the page's speeds;
//   3. the same with pauses (frames in which nothing advances), a speed that changes, and single ticks as runUntil steps.
// 2 and 3 stop at the try's end by Recording.stopAt; their digest is compared without the sim's leftover part of a tick
// (_accum, time a frame brought that no tick used yet), which depends on the frame sizes and is no part of the run.
// One simulator process; about 2 min CPU. Then the payload's refusals: damaged, cut, other format, other version, too large.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const { open } = require("../lab/lib/question");
const { freeze, readTextInfo } = require("../lab/lib/spec");
const { floor, runJob, World } = require("../lab/lib/engine");
const { ownOrders } = require("../lab/lib/orders");
const { create } = require("./session");
const { Recording, playTo, checkpoint } = require("../src/core/session/recording");
const { makeDay, readDay, endOf, nearest, pack, unpack, MAX_CHARS } = require("../src/core/session/yourDay");
const { stateDigest } = require("./research/sim_clone");
const { FIXED_DT } = require("../src/core/sim");
const versions = (({ model, data }) => ({ model, data }))(require("./model_version"));

const EXAMPLE = "src/ask/examples/footwear-2023-01-12.csv", WEBSHOP = "lab/samples/people/webshop.csv";
const DAYS = [
  { name: "example", file: EXAMPLE, input: {}, answer: require("../src/ask/answers/example.json") }, // its crew and tries as the answer page has them
  { name: "webshop.csv", file: WEBSHOP, input: {}, pickers: 1, packers: 1, seed: 1 }, // its busiest day, 2026-11-03; the answer is 1 picker
  { name: "cutoff 10:00", file: EXAMPLE, input: { cutoff: "10:00" }, pickers: 2, packers: 2, seed: 2 },
  { name: "6 items to a box", file: EXAMPLE, input: { perShoeBox: 6 }, pickers: 2, packers: 2, seed: 1 },
  { name: "no times (single_lines.csv)", file: "lab/samples/people/single_lines.csv", input: {}, pickers: 2, packers: 2, seed: 1 }, // every wave known at the start
];
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
const { warehouse } = floor({ strategy: "CLASS-BASED", layout: null }, {});
const cpu = () => process.cpuUsage().user / 1e6;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "your-day-"));
process.on("exit", () => fs.rmSync(TMP, { recursive: true, force: true }));
const digestBut = (sim, leave) => { const f = { ...stateDigest(sim).fields }; for (const k of leave) delete f[k]; return JSON.stringify(f); };
const remaining = (sim, seen) => ({ length: seen.day.arrive ? seen.day.waves.length - sim.waves.length : 0 });
const done = (sim, seen) => World.prototype.finished.call({ sim, toCome: remaining(sim, seen) }); // the lab's own rule

// As Replay: loadScenario plays the file to tick 0, then each frame advances dt * speed in pieces of at most one tick.
function asThePage(seen, frames) {
  const sim = create(seen.initial, seen.day), rec = new Recording(sim, seen.initial.strategy);
  const start = playTo(sim, seen.file, 0);
  rec.commands = start.commands;
  rec.stopAt = seen.file.endTick;
  for (let f = 0; sim.tickCount < seen.file.endTick; f++) {
    const seconds = frames(f);
    for (let elapsed = 0; elapsed < seconds;) { const step = Math.min(seconds - elapsed, FIXED_DT); elapsed += step; rec.advance(sim, step, false); }
    assert.ok(f < 1e7, "the page never reaches the end");
  }
  return { sim, rec };
}

for (const d of DAYS) {
  if (only && !d.name.includes(only)) continue;
  const q = open(readTextInfo(d.file, ROOT), { file: d.file, ...d.input }, warehouse), day = q.forDay(q.asks[0]);
  // As lab/tools/people.js: the day's own text is the job's file (a file of several days, or a day cut at its cutoff).
  const dayFile = path.join(TMP, `${DAYS.indexOf(d)}.csv`);
  fs.writeFileSync(dayFile, day.text);
  const a = d.answer, crew = a ? a.decision.crew : { pickers: d.pickers, packers: d.packers };
  const tryOf = (seed) => freeze({ ...q.base(dayFile, day, { packers: crew.packers }), pickers: crew.pickers, seed }, ROOT);
  // The answer's tries of its crew, run again; the one shown is the one nearest the answer's mean, as on the answer page.
  const seeds = a ? a.trials.filter((x) => x.pickers === crew.pickers && x.packers === crew.packers && x.status === "ok").map((x) => x.seed) : [d.seed];
  let t = cpu();
  const records = seeds.map((seed) => { const { job, inputs } = tryOf(seed); return runJob(job, inputs); }), labSec = (cpu() - t) / seeds.length;
  for (const r of records) assert.ok(r.status === "ok" && r.finished, d.name);
  const minutes = records.map((r) => r.metrics.finishedAtMin), i = a ? nearest(minutes, crew.packed.mean) : 0;
  const round1 = (x) => Math.round(x * 10) / 10, mean = round1(minutes.reduce((n, m) => n + m, 0) / minutes.length);
  if (a) {
    assert.equal(day.origin, a.ctx.origin, `${d.name}: the answer's clock`);
    assert.deepEqual([mean, round1(Math.min(...minutes)), round1(Math.max(...minutes))], [crew.packed.mean, crew.packed.min, crew.packed.max], `${d.name}: the answer's tries`);
  }
  const record = records[i], seed = seeds[i], { job, inputs } = tryOf(seed);
  const said = { mean, lo: Math.min(...minutes), hi: Math.max(...minutes), tries: seeds.length };
  const text = makeDay({ job, orders: ownOrders(job, inputs, warehouse), record, versions, origin: day.origin, said });
  const seen = readDay(JSON.parse(JSON.stringify(text)), versions);
  assert.equal(seen.ok, true, `${d.name}: ${seen.sentence}`);

  // 1. tick by tick
  t = cpu();
  const sim = create(seen.initial, seen.day);
  let early = null;
  const played = playTo(sim, seen.file, seen.file.endTick, (s) => { if (s.tickCount === seen.file.endTick - 40) early = done(s, seen); });
  const playSec = cpu() - t;
  assert.equal(played.matched, true, `${d.name}: checkpoint`);
  assert.equal(stateDigest(sim).all, record.state, `${d.name}: state digest`);
  assert.equal(done(sim, seen), true, `${d.name}: done at the end`);
  assert.equal(early, false, `${d.name}: done 10 s before the end`);
  assert.equal(Math.round(sim.simTime / 60 * 100) / 100, record.metrics.finishedAtMin, `${d.name}: minute`);
  const end = endOf(sim, seen);
  assert.equal(end.matched, true);
  assert.deepEqual([end.pickers, end.packers], [crew.pickers, crew.packers]);
  assert.ok(end.said.loMin <= end.minute && end.minute <= end.said.hiMin, `${d.name}: the try within the answer's range`);
  if (a) for (const lang of ["en", "ko"]) for (const c of [end.said.mean, end.said.lo, end.said.hi]) assert.ok(a.words[lang].answer.includes(c), `${d.name}: the answer says ${c}`);

  // 2. as the page plays it, at its speeds; 3. with pauses, a changing speed and single ticks
  const ref = digestBut(sim, ["_accum"]);
  const speeds = [1, 4, 16, 60];
  const runs = {
    "60 fps, speed 16": () => asThePage(seen, () => 16 / 60),
    "uneven frames, pauses, changing speed, single ticks": () => asThePage(seen, (f) => (f % 97 < 7 ? 0 : f % 89 === 0 ? FIXED_DT : (speeds[(f >> 8) % 4] * (1 + (f % 7) / 10)) / 60)),
  };
  const pageSec = {};
  for (const [how, run] of Object.entries(runs)) {
    t = cpu();
    const { sim: s, rec } = run();
    pageSec[how] = cpu() - t;
    assert.equal(s.tickCount, seen.file.endTick, `${d.name}, ${how}: stops at the end`);
    assert.equal(JSON.stringify(checkpoint(s)), JSON.stringify(seen.file.result), `${d.name}, ${how}: checkpoint`);
    assert.equal(digestBut(s, ["_accum"]), ref, `${d.name}, ${how}: state`);
    assert.equal(endOf(s, seen).matched, true);
    // The page's own recording of it opens again as a run file and plays to the same end.
    const again = JSON.parse(JSON.stringify(rec.file(s, versions)));
    const replayed = create(again.initial, again.day);
    assert.equal(playTo(replayed, require("../src/core/session/recording").validate(again, versions)).matched, true, `${d.name}, ${how}: its recording`);
  }
  if (d.name.startsWith("no times")) assert.equal(seen.day.arrive, null);
  const lines = seen.day.waves.reduce((n, w) => n + w[2].length, 0);
  console.log(`PASS ${d.name}: ${seen.day.waves.length} waves, ${lines} pairs, pickers ${seen.crew.pickers}, packers ${seen.crew.packers}, seed ${seed}${a ? ` (nearest the answer's mean of ${seeds.length} tries)` : ""}, ` +
    `last order packed at minute ${seen.minute} (tick ${seen.file.endTick}${end.clock ? ", " + end.clock : ""}); payload ${text.length} characters; ` +
    `CPU lab ${labSec.toFixed(1)} s a try, playTo ${playSec.toFixed(1)} s, ${Object.entries(pageSec).map(([k, v]) => `${k} ${v.toFixed(1)} s`).join(", ")}`);

  if (d.name === "example") {
    // What a page must not take for a day of its own, each said in a sentence (and never a throw).
    const p = JSON.parse(text), whys = (x) => readDay(typeof x === "string" ? x : JSON.stringify(x), versions).why;
    assert.equal(readDay(null, versions).why, "none");
    assert.equal(whys(text.slice(0, -10)), "damaged");
    assert.equal(whys("{]"), "damaged");
    assert.equal(whys({ ...p, format: "warehouse-day/2" }), "format");
    assert.equal(whys({ ...p, model: "0".repeat(64) }), "version");
    assert.equal(whys({ ...p, data: "0".repeat(64) }), "version");
    assert.equal(whys({ ...p, scenario: { ...p.scenario, pickers: 99 } }), "damaged");
    assert.equal(whys({ ...p, day: { ...p.day, waves: p.day.waves.map((w, i) => (i ? w : [w[0], [p.day.skus.length], w[2]])) } }), "damaged");
    assert.equal(whys({ ...p, day: { ...p.day, arrive: p.day.arrive.slice(1) } }), "damaged");
    assert.equal(whys({ ...p, trial: { ...p.trial, checkpoint: null } }), "damaged");
    assert.equal(whys(" ".repeat(MAX_CHARS + 1)), "size");
    for (const x of [null, "", 7, "{]", JSON.stringify({ ...p, said: { mean: "12:24" } })]) assert.equal(typeof readDay(x, versions).sentence, "string");
    // A file whose arrivals were changed is not the answer's try: playTo ends elsewhere and says so. (The last wave a minute later is not
    // enough: it waits for a free picker anyway, and the try ends the same.)
    const late = readDay(JSON.stringify({ ...p, day: { ...p.day, arrive: p.day.arrive.map((a) => a + 30 * 240) } }), versions);
    assert.equal(late.ok, true);
    assert.equal(playTo(create(late.initial, late.day), late.file).matched, false);
    // A held sim is not reset in place, and a day plays only on a sim built with it.
    assert.throws(() => new Recording(sim, "CLASS-BASED"), /loadScenario/);
    assert.throws(() => playTo(create(seen.initial), seen.file), /new sim built with that day/);
    // What it refuses to make: a try that changes the model, or a room of one's own.
    assert.throws(() => makeDay({ job: { ...job, parameters: { walkSpeed: 1 } }, orders: ownOrders(job, inputs, warehouse), record, versions }), /changes the model/);
    assert.throws(() => makeDay({ job: { ...job, layout: { aisles: 4 } }, orders: ownOrders(job, inputs, warehouse), record, versions }), /own room/);
    for (const a of [[], [1], [1, 1, 1, 2, 2, 0, 7, 7], [0, 0, 0, 0]]) assert.deepEqual(unpack(pack(a)), a);
    console.log("PASS refusals: none, damaged, cut, other format, other engine version, too large, a changed arrival plays to another end");
  }
}
console.log("your day: all passed");
