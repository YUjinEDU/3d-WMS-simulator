#!/usr/bin/env node
"use strict";
// Fits the inputs of the two study-1 controls from F0 runs on the FIT seeds and TRAINING tapes
// (scripts/research/study1_registry.js), never on tuning, development or test runs:
//   static     research/study1/static_table.json: mean entry wait (seconds the simulator counted as waiting,
//              log_entries `entry` records, every attempt that entered or gave up; censored ones dropped) by
//              aisle and time-of-shift bin (30 min). A cell with fewer than MIN_N entries uses the bin's
//              all-aisle mean.
//   shuffled   research/study1/out/donor_bank.json: the L2 observation's peers at every F0 dispatch, with its
//              context (picker count, open trips) and run id. Not committed (large, regenerable).
//
//   node scripts/research/fit_controls.js [--jobs 16]
const fs = require("node:fs");
const path = require("node:path");
const { fork } = require("node:child_process");
const crypto = require("node:crypto");

const REPO = path.resolve(__dirname, "..", "..");
const STUDY = path.join(REPO, "research", "study1");
const OUT = path.join(STUDY, "out", "fit");
const BIN_SEC = 1800;
const MIN_N = 5;
const HOURS = 4;

const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i >= 0 ? process.argv[i + 1] : d; };

function child(seed) {
  const { runArm } = require("./run_arm");
  const { observe } = require("../../src/core/sim/planning/observe");
  const { ROLES, TAPE_DAYS } = require("./study1_registry");
  const entries = [];
  const bank = [];
  const runId = `${ROLES.fit.tape}:${seed}`;
  const { rec } = runArm({ arm: "F0", seed, tape: ROLES.fit.tape, tapeDays: TAPE_DAYS, hours: HOURS, warmupMin: 20, dispatchLog: false }, {
    emit: (r) => { if (r.type === "entry" && !r.censored && r.aisle) entries.push([r.aisle, r.wantT, r.waited]); },
    afterBuild: (sim) => {
      const pol = sim.dispatchPolicy;
      // Same policy (F0 chooses 0), plus a research record of the L2 observation at each dispatch.
      sim.dispatchPolicy = Object.freeze({ ...pol, choose: (input) => {
        const o = observe(sim, "L2", input.picker.id);
        bank.push({ runId, pickerCount: o.peers.length + 1, open: o.peers.filter((p) => !p.ended).length, now: o.now, walkSpeed: o.walkSpeed, peers: o.peers });
        return pol.choose(input);
      } });
    },
  });
  fs.writeFileSync(path.join(OUT, `fit_s${seed}.json`), JSON.stringify({ seed, runId, primary: rec.primary, entries, bank }));
}

async function main() {
  const { ROLES } = require("./study1_registry");
  fs.mkdirSync(OUT, { recursive: true });
  const seeds = ROLES.fit.seeds.slice();
  const jobs = Number(arg("jobs", 16));
  let failed = 0;
  await new Promise((resolve) => {
    let running = 0;
    const next = () => {
      if (!seeds.length) { if (!running) resolve(); return; }
      const s = seeds.shift(); running++;
      const c = fork(__filename, ["--child", String(s)], { stdio: ["ignore", "ignore", "inherit", "ipc"] });
      c.on("exit", (code) => { running--; if (code) { failed++; console.error("FAILED seed", s); } next(); });
    };
    for (let i = 0; i < jobs; i++) next();
  });
  if (failed) process.exit(1);
  const files = ROLES.fit.seeds.map((s) => JSON.parse(fs.readFileSync(path.join(OUT, `fit_s${s}.json`), "utf8")));
  // static table
  const cell = new Map(); // aisle -> [{ n, sum }] per bin
  const binAll = [];
  let nBins = Math.ceil(HOURS * 3600 / BIN_SEC);
  for (const f of files) for (const [aisle, wantT, waited] of f.entries) {
    const b = Math.min(nBins - 1, Math.floor(wantT / BIN_SEC));
    if (!cell.has(aisle)) cell.set(aisle, Array.from({ length: nBins }, () => ({ n: 0, sum: 0 })));
    const c = cell.get(aisle)[b]; c.n++; c.sum += waited;
    binAll[b] = binAll[b] || { n: 0, sum: 0 }; binAll[b].n++; binAll[b].sum += waited;
  }
  const fallback = Array.from({ length: nBins }, (_, b) => (binAll[b] && binAll[b].n ? binAll[b].sum / binAll[b].n : 0));
  const aisles = {}, counts = {};
  let fallbackCells = 0;
  for (const [a, bins] of [...cell].sort()) {
    aisles[a] = bins.map((c, b) => (c.n >= MIN_N ? c.sum / c.n : (fallbackCells++, fallback[b])));
    counts[a] = bins.map((c) => c.n);
  }
  const table = { kind: "study1.static", binSec: BIN_SEC, minN: MIN_N, fittedOn: { arm: "F0", role: "fit", tape: ROLES.fit.tape, seeds: ROLES.fit.seeds, blocks: ROLES.fit.blocks, hours: HOURS },
    entries: files.reduce((n, f) => n + f.entries.length, 0), fallbackCells, fallback, aisles, counts };
  fs.writeFileSync(path.join(STUDY, "static_table.json"), JSON.stringify(table, null, 1));
  // donor bank
  const bank = { kind: "study1.donorBank", fittedOn: table.fittedOn, entries: files.flatMap((f) => f.bank) };
  const bankJson = JSON.stringify(bank);
  fs.writeFileSync(path.join(STUDY, "out", "donor_bank.json"), bankJson);
  const hist = {};
  for (const e of bank.entries) hist[e.open] = (hist[e.open] || 0) + 1;
  console.log(`static table: ${table.entries} entries, ${Object.keys(aisles).length} aisles x ${nBins} bins, ${fallbackCells} cells on the bin fallback; ` +
    `bin means ${fallback.map((x) => x.toFixed(1)).join(", ")} s`);
  console.log(`donor bank: ${bank.entries.length} dispatches from ${files.length} runs, open-trip histogram ${JSON.stringify(hist)}, ` +
    `${(bankJson.length / 1e6).toFixed(1)} MB, sha256 ${crypto.createHash("sha256").update(bankJson).digest("hex").slice(0, 16)}`);
  console.log(`F0 throughput on the fit runs: ${files.map((f) => f.primary.linesPerPickerShiftHour.toFixed(1)).join(" ")}`);
}

if (process.argv.includes("--child")) child(Number(arg("child")));
else main();
