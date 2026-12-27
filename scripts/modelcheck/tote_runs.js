#!/usr/bin/env node
"use strict";
// Part B of the pilot (docs/design/layout-study.md section 8): the model's crowding on the block floor with tote pickers,
// by aisle width and crew, measured the way docs/data/model-check.md measures it. This writes the runs, one folder per
// width, in sim_picks.js's form (p<crew>_s<seed>.csv); tote_crowding.py reads them with measure.py's own model side.
// Usage: node scripts/modelcheck/tote_runs.js --out <folder> [--jobs 2] [--hours 4] [--seeds 101,102,103]
// Crews 2, 4, 6, 8 on seeds 101-103 (model-check's seeds), and a null crew of eight 1-picker runs (seeds 201-208) per
// width. The block: 6 aisles of 8 bays (9.6 m), 4 shelves, packing at the front; widths 1.2, 1.4, 1.6, 1.8, 2.4 m.
// From 1.4 m with aislePassing "lanes" (people pass there; opt-in, not free of deadlocks yet) in folders w<width>;
// 1.2 m and 1.8 m single file as well (folders w<width>-single), for the same floor without passing.
// --free: instead only 1.2 m and 1.8 m with aislePassing "free" (folders w<width>-free; section 9).
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const out = arg("out"), jobs = Math.min(Number(arg("jobs", 2)), 10), hours = Number(arg("hours", 4));
if (!out) { console.error("--out <folder> is required"); process.exit(2); }
const seeds = arg("seeds", "101,102,103").split(",").map(Number);
const CREWS = [2, 4, 6, 8], NULL = [201, 202, 203, 204, 205, 206, 207, 208];
const SETS = process.argv.includes("--free") ? [[1.2, "free"], [1.8, "free"]]
  : [[1.2, "single"], [1.8, "single"], [1.4, "lanes"], [1.6, "lanes"], [1.8, "lanes"], [2.4, "lanes"]];
const runs = [];
for (const [w, mode] of SETS) {
  const dir = path.join(out, "w" + w + (mode === "lanes" ? "" : "-" + mode));
  fs.mkdirSync(dir, { recursive: true });
  const layout = JSON.stringify({ aisles: 6, aisleLengthM: 9.6, aisleWidthM: w, levels: 4, packing: "front-middle" });
  const rules = mode === "single" ? [] : ["--rules", JSON.stringify({ aislePassing: mode })];
  for (const c of CREWS) for (const s of seeds) runs.push({ w, args: ["--pickers", c, "--seed", s, "--hours", hours, "--layout", layout, ...rules, "--out", path.join(dir, `p${c}_s${s}.csv`)] });
  for (const s of NULL) runs.push({ w, args: ["--pickers", 1, "--seed", s, "--hours", hours, "--layout", layout, ...rules, "--out", path.join(dir, `p1_s${s}.csv`)] });
}
let next = 0, failed = 0, cpu = 0;
const one = () => new Promise((resolve) => {
  const go = () => {
    if (next >= runs.length) return resolve();
    const r = runs[next++];
    const c = spawn(process.execPath, [path.join(__dirname, "sim_picks.js"), ...r.args.map(String)], { stdio: ["ignore", "pipe", "inherit"] });
    let text = "";
    c.stdout.on("data", (d) => { text += d; });
    c.on("close", (code) => {
      let res = null;
      try { res = JSON.parse(text.trim().split("\n").pop()); } catch { /* reported below */ }
      if (code || !res || res.status !== "ok") { failed++; console.log(`FAIL ${r.w} m ${r.args.slice(0, 6).join(" ")}: exit ${code} ${text.slice(-300)}`); }
      else { cpu += res.cpuSec; console.log(`${r.w} m p${res.pickers} s${res.seed}: ${res.picks} picks, ${res.linesPerPickerHour} lines/picker-h, wait ${res.waitPct} %`); }
      go();
    });
  };
  go();
});
Promise.all(Array.from({ length: jobs }, one)).then(() => {
  console.log(`tote_runs: ${runs.length} runs, ${failed} failed, ${cpu} s CPU`);
  process.exitCode = failed ? 1 : 0;
});
