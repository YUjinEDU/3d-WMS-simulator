"use strict";
// How fast does our picker pick, in the unit people publish: order lines per person and hour? (docs/data/pick-rates.md)
//
//   node scripts/pick_pace.js [--hours 4] [--seeds 1,2,3,4,5] [--json] [--files a.csv,b.csv] [--slow 1] [--crew 4]
//
// The method, fixed before the first run (2026-12-27):
// - The room of docs/design/what-to-ask.md, filled as the page fills it (lab/lib/roomFill.js): 6 aisles of 7.2 m, 1.5 m
//   clear, one shelf, every product of the file placed by roomCount's "scattered" rule (map seed 1), as many products a shelf
//   as it takes (6 or more). The day is the one people.js answers first (question.js open: the file's largest day).
// - One picker, two packers (so packing never holds the picker back), every order there from the first minute (release
//   asap), nothing refilled (stockRule enough), a row of the file is one visit (lineRule visit). Nothing about the engine is
//   changed: 15 s a visit (the engine's draws, interruptions in them), 1.2 m/s, a setup at the start of every trip and an
//   unloading at its end (picking.js, dispatch.js: they are in the engine's seconds, not in the 15 s).
// - Two carriers: a tote of 4 shoe boxes (the page's room) and a cart of 24 (rules.tripUnits 24).
// - The run lasts `--hours` of work (4 by default, no warm-up). Lines per hour = rows picked / hours from the start to the
//   last pick. The engine counts pieces (a row of 3 is 3); a line is a row of the file, so lines = pieces x rows / pieces of
//   the day (exact when every row is picked). Breaks (breakRule "due", the engine's 30 minutes in every 4 hours) and
//   whatever the picker waits for are in `lines`; `no breaks` takes the break seconds out of the hours.
// - Each seed is another draw of the picker's pace, interruptions and shelves' stock: the range over seeds is mostly one slow
//   or fast person against another (the engine's pickerSpeedSd), not noise.
// - --slow k: every pick, setup and unloading takes k times as long (the pickers' pickFactor divided by k, as the tables of
//   docs/design/what-to-ask.md did from outside); walking is not touched. 1 is the engine as it is.
// - --crew n: instead of the rate, n pickers and 4 packers on the same days (tote of 4 and cart of 24), and the minute of
//   the last pick, mean over the seeds: how much a slower or faster pace moves the picking work.
// - One process; seeds run one after the other.
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { freeze, readTextInfo } = require("../lab/lib/spec");
const E = require("../lab/lib/engine");
const { open } = require("../lab/lib/question");
const { fillRoom, productsWarehouse } = require("../lab/lib/roomFill");

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; };
const HOURS = Number(opt("hours", 4)), SEEDS = opt("seeds", "1,2,3,4,5").split(",").map(Number), JSON_OUT = args.includes("--json");
const FILES = (opt("files", "") || "lab/samples/people/webshop.csv,lab/samples/people/single_lines.csv,lab/samples/people/long_orders.csv,lab/samples/people/morning_peak.csv,src/ask/examples/footwear-2023-01-12.csv")
  .split(",").filter(Boolean);
const SLOW = Number(opt("slow", 1)), CREW = opt("crew", null) === null ? null : Number(opt("crew", 4));
if (!(SLOW > 0)) throw Error("--slow is a number above 0");
const step0 = E.World.prototype.step; // the pace is set before the first step, where dispatch first reads it
E.World.prototype.step = function (...a) { if (SLOW !== 1 && !this.paced) { this.paced = true; for (const p of this.sim.pickers) p.pickFactor = p.walkFactor / SLOW; } return step0.apply(this, a); };
const CARRIERS = [["tote of 4", 4], ["cart of 24", 24]];
const round = (x, n = 1) => Math.round(x * 10 ** n) / 10 ** n, mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pick_pace-"));
const rows = [];
try {
  for (const file of FILES) {
    const info = readTextInfo(path.resolve(file), process.cwd()), { text } = info;
    const q = open(info, {}, productsWarehouse(text)), day = q.forDay(q.asks[0]);
    const products = productsWarehouse(text).all.size;
    const room = { aisles: 6, aisleLengthM: 7.2, aisleWidthM: 1.5, levels: 1, productsPerShelf: Math.max(6, Math.ceil(products / (6 * 2 * 6))) };
    const fill = fillRoom(room, text, { day: day.day ? day.day.used : null, places: { rule: "scattered", seed: 1 } });
    const name = path.basename(file);
    fs.writeFileSync(path.join(tmp, name), day.text);
    const per = [];
    for (const [carrier, tripUnits] of CARRIERS) {
      const runs = [];
      for (const seed of SEEDS) {
        const base = q.base(name, day, { packers: 2 });
        const { job, inputs } = freeze({ ...base, release: { mode: "asap" }, pickers: CREW ?? 1, packers: CREW ? 4 : 2, hours: CREW ? 24 : HOURS, seed, stopWhenDone: CREW !== null, layout: fill.layout,
          rules: { ...base.rules, tripUnits } }, tmp);
        let split = null;
        const rec = E.runJob(job, inputs, (world) => { split = { ...world.sim.timeSplit }; });
        if (CREW) { runs.push({ seed, lastPick: rec.metrics.lastPickAtMin }); continue; }
        const m = rec.metrics, s = rec.orders.summary, pieces = m.pickedLines, worked = Math.min(m.hours, m.lastPickAtMin / 60);
        const lines = pieces * (s.rows / s.pairs), brk = Math.min(split.breakTime / 3600, worked * 0.9);
        runs.push({ seed, lines, pieces, perHour: lines / worked, piecesPerHour: pieces / worked, noBreakPerHour: lines / (worked - brk), hours: round(worked, 2), done: pieces >= s.pairs, split,
          secPerLine: Object.fromEntries(Object.entries(split).map(([k, v]) => [k, v / lines])) });
      }
      if (CREW) { per.push({ carrier, tripUnits, lastPick: mean(runs.map((r) => r.lastPick)), runs }); continue; }
      const f = (k) => ({ mean: mean(runs.map((r) => r[k])), min: Math.min(...runs.map((r) => r[k])), max: Math.max(...runs.map((r) => r[k])) });
      per.push({ carrier, tripUnits, lines: f("perHour"), noBreak: f("noBreakPerHour"), pieces: f("piecesPerHour"), done: runs.filter((r) => r.done).length, hours: mean(runs.map((r) => r.hours)), runs });
    }
    rows.push({ file, products, rowsOfDay: day.read.summary.rows, per });
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

if (JSON_OUT) console.log(JSON.stringify(rows, null, 1));
else if (CREW) {
  console.log(`${CREW} pickers and 4 packers, every order there at the start, pace x${SLOW}: minute of the last pick, mean over seeds ${SEEDS.join(",")}`);
  for (const r of rows) console.log(path.basename(r.file).padEnd(30) + r.per.map((p) => `${p.carrier}: ${p.lastPick.toFixed(1)} min`).join("   "));
} else {
  const show = (x) => `${x.mean.toFixed(0)} (${x.min.toFixed(0)}-${x.max.toFixed(0)})`;
  console.log(`one picker, up to ${HOURS} h, every order there at the start; order lines (rows of the day) per hour worked to the last pick, mean (range) over seeds ${SEEDS.join(",")}`);
  console.log("file (rows of its day)".padEnd(36) + CARRIERS.map(([c]) => c.padEnd(54)).join(""));
  for (const r of rows) console.log(`${path.basename(r.file)} (${r.rowsOfDay})`.padEnd(36) + r.per.map((p) => `${show(p.lines)}, no breaks ${p.noBreak.mean.toFixed(0)}, pieces ${p.pieces.mean.toFixed(0)}${p.done ? ", all done in " + p.hours.toFixed(1) + " h" : ""}`.padEnd(54)).join(""));
  // A file picked in less than the window has not run a full shift (the break is due by clock, not by work): left out of the mean.
  const all = CARRIERS.map((_, i) => rows.map((r) => r.per[i]).filter((p) => !p.done));
  console.log("mean, files of a full window".padEnd(36) + all.map((ps) => `${mean(ps.map((p) => p.lines.mean)).toFixed(0)}, no breaks ${mean(ps.map((p) => p.noBreak.mean)).toFixed(0)}`.padEnd(54)).join(""));
  console.log("\nseconds a line goes to (mean over files and seeds; the engine's own time classes):");
  for (const [i, [carrier]] of CARRIERS.entries()) {
    const runs = rows.flatMap((r) => r.per[i].runs), keys = Object.keys(runs[0].secPerLine);
    console.log(`  ${carrier}: ${keys.map((k) => `${k} ${mean(runs.map((r) => r.secPerLine[k])).toFixed(1)}`).join(", ")}; together ${mean(runs.map((r) => Object.values(r.secPerLine).reduce((a, b) => a + b, 0))).toFixed(1)} s`);
  }
  console.log("  search + pick + other(during a visit) are the 15 s visit; setup, unloading and the rest of other are charged per trip.");
}
