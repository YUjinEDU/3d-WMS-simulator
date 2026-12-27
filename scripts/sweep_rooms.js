#!/usr/bin/env node
"use strict";
// Liveness of people with totes in every room the form allows (docs/design/two-rooms.md; layout-study.md section 9: they
// pass each other freely): the first sample 4-12 aisles (--wide: 1-20, see drawWide), 3-10 bays of 1.2 m (--wide: 2-25), 1.2-2.4 m clear, 1-6 shelves, 1-40 products on a shelf,
// crews 1-8, each run built the way `people` builds its job (question.js open / forDay / base, the room filled with the
// file's own products by lab/lib/roomFill.js) and watched by the strict watch (scripts/lib/movementWatch.js: gridlock and
// stalls of 600 s, silent stops of 3 s, locks, places; check C, people against people, off by name, since bodies may
// overlap by design). A run fails when the watch finds anything, when a pick comes back short, or when it throws.
//
// The sample is drawn by a seed and written down before the run (--plan writes lab/test/room_liveness_sample.json; --run
// refuses a sample file that is not the one the seed draws). The rules of the draw, fixed with the seed:
//   - The corners come first, forced: the smallest and the largest room, 1 shelf and 6, 1.2 m and 2.4 m, with crew 8
//     (and crew 1 in the largest room).
//   - Then rooms drawn uniformly over the ranges; products on a shelf from 1, 2, 3, 4, 6, 8, 10, 20, 40; a crew 1-8; a
//     development seed 11001-11039 (CLAUDE.md); 4 packers (people's default).
//   - The order file is drawn among the bundled ones the room can hold (lab/samples: 58 to 344 products). A room too small
//     for any of them gets the smallest products-on-a-shelf that holds the smallest file (webshop, 58), and that is
//     counted; nothing is drawn again.
//   - Places: on webshop.csv (two days, its second day answered) best sellers or scattered, drawn; on the one-day files
//     scattered (best sellers needs other days); the scattered seed drawn.
// Usage: node scripts/sweep_rooms.js --plan [--seed=S] [--runs=N]   write the sample
//        --wide with any of them: the wide sample (drawWide: 1-20 aisles, 2-25 bays, a side outside the old range; seed
//        20261229, 200 runs, lab/test/room_liveness_wide_sample.json)
//        --ends with any of them: the packing table at an end of the front wall (drawEnds: 2-20 aisles x left, right x crews
//        1 and 8; seed 20261230, 76 runs, lab/test/room_liveness_ends_sample.json)
//        node scripts/sweep_rooms.js --run [--jobs=2]                run it (two processes at most on this PC)
//        node scripts/sweep_rooms.js --one=<index>                   one run of the sample, alone, verbose
//        --sample=<file> with any of them: another list than lab/test/room_liveness_sample.json (a smoke run of the harness)
//        --aisles=even|odd with --run: only the runs of the sample whose rooms have an even (odd) number of aisles (2026-12-27:
//        the packing tables of even rooms moved to stand centred on I/O, the odd rooms did not change)
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const AISLES = arg("aisles", "all"), keep = (s) => AISLES === "all" || (s.room.aisles % 2 === 0) === (AISLES === "even");
const SAMPLE = path.resolve(arg("sample", path.join(root, process.argv.includes("--wide") ? "lab/test/room_liveness_wide_sample.json" : process.argv.includes("--ends") ? "lab/test/room_liveness_ends_sample.json" : "lab/test/room_liveness_sample.json"))); // --sample=<file>: another list (a smoke run); --wide: the wide sample
const FILES = [
  { file: "people/webshop.csv", day: "2026-11-03", products: 58, days: 2 },
  { file: "orders.csv", day: null, products: 117, days: 1 },
  { file: "people/single_lines.csv", day: null, products: 216, days: 1 },
  { file: "people/long_orders.csv", day: null, products: 289, days: 1 },
  { file: "people/morning_peak.csv", day: null, products: 344, days: 1 },
];
const PER = [1, 2, 3, 4, 6, 8, 10, 20, 40];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** The sample: the same list for the same seed and size. */
function draw(seed, runs) {
  const r = mulberry32(seed), int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1)), one = (xs) => xs[int(0, xs.length - 1)];
  const out = [];
  let raised = 0;
  const add = (room, crew, forced) => {
    const shelves = room.aisles * 2 * room.bays * room.levels, fits = FILES.filter((f) => f.products <= shelves * room.per);
    let per = room.per, f;
    if (fits.length) f = one(fits);
    else { f = FILES[0]; per = Math.ceil(f.products / shelves); raised++; }
    const rule = f.days > 1 && int(0, 1) === 0 ? { rule: "sellers" } : { rule: "scattered", seed: int(1, 100000) };
    out.push({ index: out.length, forced, room: { aisles: room.aisles, aisleLengthM: +(room.bays * 1.2).toFixed(1), aisleWidthM: room.width, levels: room.levels, productsPerShelf: per },
      crew, packers: 4, seed: int(11001, 11039), file: f.file, day: f.day, places: rule, raisedPer: per !== room.per });
  };
  // The corners, forced.
  const corners = [
    [{ aisles: 4, bays: 3, width: 1.2, levels: 1, per: 6 }, 8], [{ aisles: 4, bays: 3, width: 2.4, levels: 6, per: 6 }, 8],
    [{ aisles: 4, bays: 3, width: 1.2, levels: 6, per: 40 }, 8], [{ aisles: 12, bays: 10, width: 1.2, levels: 1, per: 1 }, 8],
    [{ aisles: 12, bays: 10, width: 2.4, levels: 6, per: 40 }, 8], [{ aisles: 12, bays: 10, width: 2.4, levels: 6, per: 1 }, 1],
    [{ aisles: 4, bays: 10, width: 1.2, levels: 6, per: 6 }, 8], [{ aisles: 12, bays: 3, width: 1.2, levels: 1, per: 6 }, 8],
  ];
  for (const [room, crew] of corners) add(room, crew, true);
  while (out.length < runs) add({ aisles: int(4, 12), bays: int(3, 10), width: int(12, 24) / 10, levels: int(1, 6), per: one(PER) }, int(1, 8), false);
  return { seed, runs, raised, list: out };
}

/**
 * The wide sample (2026-12-27, the form widened to 1-20 aisles of 2 to 25 bays, two-rooms.md "the form's limits"): the same
 * rules as draw(), but the corners are those of the new range, at crews 8 and 1, and every drawn room has at least one side
 * outside the old range (fewer than 4 or more than 12 aisles, fewer than 3 or more than 10 bays); a draw inside it is drawn
 * again (the old sample covers it). Its own seed and file; kind "wide" tells --run which rules drew it.
 */
function drawWide(seed, runs) {
  const r = mulberry32(seed), int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1)), one = (xs) => xs[int(0, xs.length - 1)];
  const out = [];
  let raised = 0, inside = 0;
  const add = (room, crew, forced) => {
    const shelves = room.aisles * 2 * room.bays * room.levels, fits = FILES.filter((f) => f.products <= shelves * room.per);
    let per = room.per, f;
    if (fits.length) f = one(fits);
    else { f = FILES[0]; per = Math.ceil(f.products / shelves); raised++; }
    const rule = f.days > 1 && int(0, 1) === 0 ? { rule: "sellers" } : { rule: "scattered", seed: int(1, 100000) };
    out.push({ index: out.length, forced, room: { aisles: room.aisles, aisleLengthM: +(room.bays * 1.2).toFixed(1), aisleWidthM: room.width, levels: room.levels, productsPerShelf: per },
      crew, packers: 4, seed: int(11001, 11039), file: f.file, day: f.day, places: rule, raisedPer: per !== room.per });
  };
  const corners = [
    [{ aisles: 1, bays: 2, width: 1.2, levels: 1, per: 40 }, 8], [{ aisles: 1, bays: 2, width: 2.4, levels: 6, per: 6 }, 1],
    [{ aisles: 1, bays: 25, width: 1.2, levels: 1, per: 6 }, 8], [{ aisles: 1, bays: 25, width: 2.4, levels: 6, per: 40 }, 1],
    [{ aisles: 20, bays: 2, width: 1.2, levels: 1, per: 6 }, 8], [{ aisles: 20, bays: 2, width: 2.4, levels: 6, per: 40 }, 1],
    [{ aisles: 20, bays: 25, width: 1.2, levels: 6, per: 40 }, 8], [{ aisles: 20, bays: 25, width: 2.4, levels: 1, per: 1 }, 1],
  ];
  for (const [room, crew] of corners) add(room, crew, true);
  while (out.length < runs) {
    const room = { aisles: int(1, 20), bays: int(2, 25), width: int(12, 24) / 10, levels: int(1, 6), per: one(PER) }, crew = int(1, 8);
    if (room.aisles >= 4 && room.aisles <= 12 && room.bays >= 3 && room.bays <= 10) { inside++; continue; }
    add(room, crew, false);
  }
  return { kind: "wide", seed, runs, raised, inside, list: out };
}
/**
 * The ends sample (2026-12-27, fixed before its first run): the packing table at the left or the right end of the front
 * wall (roomCount packing "left" / "right", floorPlan.js front-left / front-right). Every number of aisles 2 to 20, both
 * ends, crews 1 and 8: 76 runs, nothing forced besides; the rest of each room drawn as draw() draws it over the wide
 * ranges (2-25 bays, 1.2-2.4 m, 1-6 shelves), places as draw() (best sellers beside the table where it now stands, or
 * scattered, on webshop.csv; scattered on the one-day files). Its own seed and file; kind "ends".
 */
function drawEnds(seed) {
  const r = mulberry32(seed), int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1)), one = (xs) => xs[int(0, xs.length - 1)];
  const out = [];
  let raised = 0;
  for (let aisles = 2; aisles <= 20; aisles++) for (const packing of ["left", "right"]) for (const crew of [1, 8]) {
    const room = { aisles, bays: int(2, 25), width: int(12, 24) / 10, levels: int(1, 6), per: one(PER) };
    const shelves = room.aisles * 2 * room.bays * room.levels, fits = FILES.filter((f) => f.products <= shelves * room.per);
    let per = room.per, f;
    if (fits.length) f = one(fits);
    else { f = FILES[0]; per = Math.ceil(f.products / shelves); raised++; }
    const rule = f.days > 1 && int(0, 1) === 0 ? { rule: "sellers" } : { rule: "scattered", seed: int(1, 100000) };
    out.push({ index: out.length, forced: false, room: { aisles, aisleLengthM: +(room.bays * 1.2).toFixed(1), aisleWidthM: room.width, levels: room.levels, productsPerShelf: per, packing },
      crew, packers: 4, seed: int(11001, 11039), file: f.file, day: f.day, places: rule, raisedPer: per !== room.per });
  }
  return { kind: "ends", seed, runs: out.length, raised, list: out };
}
const drawOf = (kind) => (kind === "wide" ? drawWide : kind === "ends" ? drawEnds : draw);

// ---------- one run ----------
function runOne(s, { verbose = false } = {}) {
  const { fillRoom, productsWarehouse } = require("../lab/lib/roomFill");
  const { open } = require("../lab/lib/question");
  const { freeze } = require("../lab/lib/spec");
  const E = require("../lab/lib/engine");
  const { createMovementWatch } = require("./lib/movementWatch");
  const text = fs.readFileSync(path.join(root, "lab/samples", s.file), "utf8");
  const q = open({ text, encoding: null }, s.day ? { day: s.day } : {}, productsWarehouse(text));
  const day = q.forDay(q.asks.find((a) => !s.day || a?.day === s.day) ?? q.asks[0]);
  const fill = fillRoom(s.room, text, { day: day.day ? day.day.used : null, places: s.places, start: q.start, cutoff: q.cutoff });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sweep-rooms-")), name = "day.csv";
  fs.writeFileSync(path.join(tmp, name), day.text);
  const base = q.base(name, day, { packers: s.packers });
  const { job, inputs } = freeze({ ...base, pickers: s.crew, packers: s.packers, seed: s.seed, layout: fill.layout }, tmp);
  fs.rmSync(tmp, { recursive: true, force: true });
  const watch = createMovementWatch({ gridlockSec: 600, silentSec: 3, checkLocks: true, checkForkliftGap: true, checkPlaces: true, off: ["C"] });
  const step0 = E.World.prototype.step;
  E.World.prototype.step = function () { step0.call(this); watch.tick(this.sim, E.DT); };
  const t0 = process.cpuUsage();
  let rec;
  try { rec = E.runJob(job, inputs); } finally { E.World.prototype.step = step0; }
  const cpu = process.cpuUsage(t0), found = Object.entries(watch.found).filter(([, f]) => f.ticks).map(([c, f]) => `${c} ${f.ticks} ticks${f.first ? ` first ${JSON.stringify(f.first).slice(0, 120)}` : ""}`);
  const problems = [];
  if (watch.g1) problems.push(`gridlock at ${watch.g1.at ?? "?"} s${watch.g1.recoveredAt === null ? ", not recovered" : ""}`);
  if (watch.episodes.length) problems.push(`${watch.episodes.length} picker stall(s), e.g. ${JSON.stringify(watch.episodes[0]).slice(0, 160)}`);
  if (watch.silentEpisodes.length) problems.push(`${watch.silentEpisodes.length} silent stop(s), e.g. ${JSON.stringify(watch.silentEpisodes[0]).slice(0, 160)}`);
  if (watch.overtakes) problems.push(`${watch.overtakes} overtakes`);
  if (watch.lockViolationTicks) problems.push(`${watch.lockViolationTicks} lock ticks`);
  if (found.length) problems.push(...found);
  if (rec.metrics.shortLines) problems.push(`${rec.metrics.shortLines} picks short`);
  if (rec.status !== "ok") problems.push(`the lab's own watch says ${rec.status}`);
  const out = { index: s.index, ok: problems.length === 0, problems, finished: rec.finished, finishMin: rec.metrics.finishedAtMin, packed: rec.metrics.ordersPacked, orders: fill.day.orders.length,
    units: fill.day.units, cpuSec: +((cpu.user + cpu.system) / 1e6).toFixed(1), off: watch.off };
  if (verbose) console.log(JSON.stringify({ sample: s, ...out }, null, 1));
  return out;
}

// ---------- main ----------
const WIDE = process.argv.includes("--wide"), ENDS = process.argv.includes("--ends"), seed = Number(arg("seed", WIDE ? 20261229 : ENDS ? 20261230 : 20261228)), runs = Number(arg("runs", WIDE ? 200 : 320));
if (process.argv.includes("--plan")) {
  const d = drawOf(WIDE ? "wide" : ENDS ? "ends" : null)(seed, runs);
  fs.writeFileSync(SAMPLE, JSON.stringify(d, null, 1) + "\n");
  console.log(`wrote ${path.relative(root, SAMPLE)}: ${d.list.length} runs (${d.list.filter((x) => x.forced).length} corners forced), seed ${seed}; ${d.raised} rooms too small for any file got more products on a shelf`);
} else if (arg("one") !== undefined) {
  const s = JSON.parse(fs.readFileSync(SAMPLE, "utf8")).list[Number(arg("one"))];
  runOne(s, { verbose: true });
} else if (arg("shard") !== undefined) {
  const [i, n] = arg("shard").split("/").map(Number), d = JSON.parse(fs.readFileSync(SAMPLE, "utf8"));
  for (const s of d.list.filter((x) => x.index % n === i && keep(x))) {
    let r;
    try { r = runOne(s); } catch (e) { r = { index: s.index, ok: false, problems: [`threw: ${e.message.split("\n")[0]}`] }; }
    process.stdout.write(JSON.stringify(r) + "\n");
  }
} else if (process.argv.includes("--run")) {
  const d = JSON.parse(fs.readFileSync(SAMPLE, "utf8")), again = drawOf(d.kind)(d.seed, d.runs);
  if (JSON.stringify(again) !== JSON.stringify(d)) { console.error(`${path.relative(root, SAMPLE)} is not the sample seed ${d.seed} draws: write it with --plan and commit it before the run`); process.exit(2); }
  if (!["all", "even", "odd"].includes(AISLES)) { console.error(`--aisles=${AISLES}: all, even or odd`); process.exit(2); }
  const jobs = Math.min(2, Number(arg("jobs", 2))), results = [], started = Date.now(), want = d.list.filter(keep).length;
  let open = jobs;
  for (let i = 0; i < jobs; i++) {
    const c = spawn(process.execPath, [__filename, `--shard=${i}/${jobs}`, `--sample=${SAMPLE}`, `--aisles=${AISLES}`], { stdio: ["ignore", "pipe", "inherit"] });
    let buf = "";
    c.stdout.on("data", (b) => {
      buf += b; let k;
      while ((k = buf.indexOf("\n")) >= 0) {
        const r = JSON.parse(buf.slice(0, k)); buf = buf.slice(k + 1); results.push(r);
        const s = d.list[r.index];
        if (!r.ok) console.log(`FAIL ${r.index} ${JSON.stringify(s.room)} crew ${s.crew} ${s.file} seed ${s.seed}: ${r.problems.join("; ")}`);
        if (results.length % 20 === 0) console.log(`${results.length} of ${want} done, ${results.filter((x) => !x.ok).length} failed (${((Date.now() - started) / 60000).toFixed(1)} min)`);
      }
    });
    c.on("close", () => {
      if (--open) return;
      results.sort((a, b) => a.index - b.index);
      const failed = results.filter((x) => !x.ok), unfinished = results.filter((x) => x.ok && !x.finished);
      const cpu = results.reduce((s, x) => s + (x.cpuSec || 0), 0);
      console.log(`\nsweep_rooms seed ${d.seed}: ${results.length} of ${want} runs${AISLES === "all" ? "" : ` (the ${AISLES} aisle counts of ${d.list.length})`}, ${failed.length} failed (stuck, short or thrown); ${unfinished.length} ran out of hours without a finding; ${(cpu / 60).toFixed(1)} min CPU in the runs, ${((Date.now() - started) / 60000).toFixed(1)} min wall, ${jobs} processes`);
      for (const f of failed) console.log(`  ${f.index}: ${f.problems.join("; ")}`);
      if (unfinished.length) console.log(`  out of hours (crew too small for the day in people's hours, not a finding): ${unfinished.map((x) => `${x.index} (crew ${d.list[x.index].crew}, ${d.list[x.index].file}, ${x.packed} of ${x.orders} orders packed)`).join("; ")}`);
      process.exitCode = failed.length || results.length !== want ? 1 : 0;
    });
  }
} else {
  console.error("usage: --plan | --run [--jobs=2] | --one=<index>");
  process.exit(2);
}
