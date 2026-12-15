#!/usr/bin/env node
"use strict";
// Equal-budget tuning of M1 and M2 for study 1 (docs/experiment-design.md sec. 5, docs/study1-pilot.md).
//
// Budget (fixed in advance, identical for both predictors): BUDGET configurations each, counted including
// failures. Configuration 0 is the predictor's defaults; 1..BUDGET-1 come from a fixed seeded sampler over the
// space below. One evaluation of a configuration = the configuration run at L1 AND at L2 on every tuning seed
// (validation tapes, scripts/research/study1_registry.js), each paired with F0 on the same seed and tape.
// Score at a level = mean over seeds of (arm - F0) in lines per picker shift-hour over the post-warm-up window.
// Selection: per method and level, the configuration with the highest score (so M1-L1, M1-L2, M2-L1 and M2-L2
// each get their own selected configuration from the same evaluations). Never on test tapes or seeds.
//
// Output: research/study1/tuning_log.json (every configuration tried, its per-seed differences, its scores,
// failures) and research/study1/tuned.json ({ selected: { "M1-L1": {...}, ... } }, read by run_arm.js).
//
// Matched information arms (M1f-*, M2f-*; docs/study1-harness2a.md): ONE set per method, tuned once at L1 and
// frozen for L1, L1E, L1S and L2 -> research/study1/tuned_matched.json { selected: { M1f, M2f } }. At L1 a
// matched arm is the same predictor as the L1 package (its fixed peer filter is the stale rule when trip ends are
// not observed, and floorAtNow acts only with scans), so the L1 evaluations above ARE its tuning evaluations and
// no extra run is needed: M1f = the M1-L1 selection, M2f = the M2-L1 selection with floorAtNow pinned to its
// default (true), because L1 cannot select it. Why L1: tuning on the lowest level gives the extra information no
// coefficient advantage, so the information contrasts are conservative. After selection a replay on one tuning
// seed checks that M*f-L1 and M*-L1 with the selected set make identical decisions.
//
//   node scripts/research/tune.js [--budget 24] [--jobs 16]
//   node scripts/research/tune.js --derive-matched   (tuned_matched.json from the existing tuned.json, no tuning runs)
const fs = require("node:fs");
const path = require("node:path");
const { runMatrix, codeHash } = require("./run_arm");
const { ROLES, TAPE_DAYS, assertDevelopment } = require("./study1_registry");
const { defaultRuleTuning, defaultProjectionTuning } = require("../../src/core/sim/planning/predictors");

const REPO = path.resolve(__dirname, "..", "..");
const STUDY = path.join(REPO, "research", "study1");
const OUT = path.join(STUDY, "out", "tune");
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i >= 0 ? process.argv[i + 1] : d; };
const BUDGET = Number(arg("budget", 24));
const SAMPLER_SEED = 20261215;

// Search spaces. M1.sameDirWeight stays below 1 so a same-direction follower always scores below a conflict
// (the convoy case of test_study_cases.js). staleSec (600) and gridN (64) are fixed, not tuned.
const SPACE = {
  M1: { kernelSec: ["log", 20, 240], sameDirWeight: ["lin", 0, 0.6], secPerUnit: ["log", 5, 150], capSec: ["lin", 60, 480] },
  M2: { waitScale: ["log", 0.25, 3], setupSd: ["lin", 5, 60], speedSd: ["lin", 0, 0.25], floorAtNow: ["bool"] },
};
const DEFAULTS = {
  M1: (({ kernelSec, sameDirWeight, secPerUnit, capSec }) => ({ kernelSec, sameDirWeight, secPerUnit, capSec }))(defaultRuleTuning),
  M2: { waitScale: defaultProjectionTuning.waitScale, setupSd: defaultProjectionTuning.setupSd, speedSd: 0.10, floorAtNow: defaultProjectionTuning.floorAtNow },
};

function lcg(seed) { let s = seed >>> 0 || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }
function configs(method) {
  const r = lcg(SAMPLER_SEED + (method === "M1" ? 1 : 2));
  const out = [{ ...DEFAULTS[method] }];
  while (out.length < BUDGET) {
    const c = {};
    for (const [k, [kind, a, b]] of Object.entries(SPACE[method])) {
      const u = r();
      c[k] = kind === "bool" ? u < 0.5 : kind === "log" ? +(a * Math.pow(b / a, u)).toPrecision(4) : +(a + (b - a) * u).toPrecision(4);
    }
    out.push(c);
  }
  return out;
}

async function main() {
  const seeds = ROLES.tune.seeds, tape = ROLES.tune.tape;
  for (const s of seeds) assertDevelopment(s, tape);
  const base = { tape, tapeDays: TAPE_DAYS, hours: 4, warmupMin: 20, pickers: 6, strategy: "RANDOM", entries: false, dispatchLog: false, probes: false };
  const t0 = Date.now();
  const f0Dir = path.join(OUT, "F0");
  await runMatrix(seeds.map((seed) => ({ ...base, arm: "F0", seed })), f0Dir, { jobs: Number(arg("jobs", 16)), quiet: true });
  const f0 = new Map(seeds.map((s) => [s, readRun(f0Dir, "F0", s)]));
  const jobs = [];
  const plan = {};
  for (const method of ["M1", "M2"]) {
    plan[method] = configs(method);
    plan[method].forEach((cfg, i) => {
      for (const level of ["L1", "L2"]) for (const seed of seeds) {
        jobs.push({ dir: path.join(OUT, `${method}_c${String(i).padStart(2, "0")}`), job: { ...base, arm: `${method}-${level}`, seed, tuning: { [method]: cfg } } });
      }
    });
  }
  // One process pool; each configuration writes to its own directory.
  const r = await runMatrix(jobs.map((j) => ({ ...j.job, outDir: j.dir })), OUT, { jobs: Number(arg("jobs", 16)) });
  console.log(`tuning runs: ${JSON.stringify(r)}`);
  // Collect.
  const log = { kind: "study1.tuningLog", budgetPerMethod: BUDGET, samplerSeed: SAMPLER_SEED, space: SPACE, fixed: { staleSec: 600, gridN: 64 },
    selection: "per method and level: max mean paired difference (arm - F0) in lines per picker shift-hour over tuning seeds on validation tapes",
    seeds, tape, code: codeHash(), f0: Object.fromEntries([...f0].map(([s, r]) => [s, r ? r.primary.linesPerPickerShiftHour : null])), methods: {} };
  const selected = {};
  for (const method of ["M1", "M2"]) {
    const rows = [];
    plan[method].forEach((cfg, i) => {
      const dir = path.join(OUT, `${method}_c${String(i).padStart(2, "0")}`);
      const row = { index: i, config: cfg, failed: 0, score: {}, diffs: {} };
      for (const level of ["L1", "L2"]) {
        const diffs = [];
        for (const seed of seeds) {
          const r = readRun(dir, `${method}-${level}`, seed), b = f0.get(seed);
          if (!r || !b) { row.failed++; continue; }
          diffs.push(+(r.primary.linesPerPickerShiftHour - b.primary.linesPerPickerShiftHour).toFixed(4));
        }
        row.diffs[level] = diffs;
        row.score[level] = diffs.length === seeds.length ? diffs.reduce((a, x) => a + x, 0) / diffs.length : null;
      }
      rows.push(row);
    });
    log.methods[method] = { evaluations: rows.length, failedEvaluations: rows.filter((r) => r.failed).length, rows };
    for (const level of ["L1", "L2"]) {
      const ok = rows.filter((r) => r.score[level] !== null);
      const best = ok.reduce((a, r) => (!a || r.score[level] > a.score[level] ? r : a), null);
      selected[`${method}-${level}`] = best.config;
      log.methods[method][`selected${level}`] = { index: best.index, score: best.score[level], defaultsScore: rows[0].score[level],
        sdOfScoresAcrossConfigs: sd(ok.map((r) => r.score[level])) };
    }
  }
  log.wallSec = Math.round((Date.now() - t0) / 1000);
  fs.writeFileSync(path.join(STUDY, "tuning_log.json"), JSON.stringify(log, null, 1));
  fs.writeFileSync(path.join(STUDY, "tuned.json"), JSON.stringify({ kind: "study1.tuned", from: "research/study1/tuning_log.json", selected }, null, 1));
  const matched = matchedSelection(selected);
  verifyMatchedEquivalence(matched, seeds[0], tape);
  fs.writeFileSync(path.join(STUDY, "tuned_matched.json"), JSON.stringify({ kind: "study1.tunedMatched", from: "research/study1/tuning_log.json",
    tunedAt: "L1", rule: "M1f = selected M1-L1; M2f = selected M2-L1 with floorAtNow pinned to its default (true); frozen for L1, L1E, L1S, L2",
    code: log.code, selected: matched }, null, 1));
  console.log(`matched sets (tuned at L1, frozen for L1, L1E, L1S, L2): ${JSON.stringify(matched)}`);
  for (const method of ["M1", "M2"]) for (const level of ["L1", "L2"]) {
    const s = log.methods[method][`selected${level}`];
    console.log(`${method}-${level}: selected config ${s.index} (score ${s.score.toFixed(2)} lines/picker-h vs F0; defaults ${s.defaultsScore.toFixed(2)}; sd across configs ${s.sdOfScoresAcrossConfigs.toFixed(2)}) ${JSON.stringify(selected[`${method}-${level}`])}`);
  }
  console.log(`tuning: ${BUDGET} configurations per method, ${jobs.length + seeds.length} runs, ${log.wallSec} s; failures M1 ${log.methods.M1.failedEvaluations}, M2 ${log.methods.M2.failedEvaluations}`);
}
// The matched sets from the per-level selections (see the header).
function matchedSelection(selected) {
  return { M1f: { ...selected["M1-L1"] }, M2f: { ...selected["M2-L1"], floorAtNow: defaultProjectionTuning.floorAtNow } };
}
// M*f-L1 and M*-L1 with the same set must decide identically (1 h, one tuning seed, full dispatch log).
function verifyMatchedEquivalence(matched, seed, tape) {
  const assert = require("node:assert/strict");
  const { runArm } = require("./run_arm");
  for (const m of ["M1", "M2"]) {
    const run = (arm) => runArm({ arm, seed, tape, tapeDays: TAPE_DAYS, hours: 1, warmupMin: 20, entries: false, probes: false, tuning: { [m]: matched[m + "f"] } }).rec;
    const a = run(`${m}f-L1`), b = run(`${m}-L1`);
    const strip = (r) => JSON.stringify(r.dispatch.log.map(({ inferMs, arm, ...x }) => x));
    assert.equal(strip(a), strip(b), `${m}f-L1 and ${m}-L1 decide differently with the same set`);
    console.log(`equivalence: ${m}f-L1 and ${m}-L1 with the matched set make identical decisions on seed ${seed} (${a.dispatch.count} dispatches)  ok`);
  }
}
function sd(a) { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, a.length - 1)); }
function readRun(dir, arm, seed) {
  const f = path.join(dir, `${arm}__normal__${ROLES.tune.tape}__s${seed}.json`);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
}

// Matched sets from an existing tuned.json (no tuning runs): the same rule as after a full tuning.
function deriveMatched() {
  const t = JSON.parse(fs.readFileSync(path.join(STUDY, "tuned.json"), "utf8"));
  const log = JSON.parse(fs.readFileSync(path.join(STUDY, "tuning_log.json"), "utf8"));
  const matched = matchedSelection(t.selected);
  verifyMatchedEquivalence(matched, ROLES.tune.seeds[0], ROLES.tune.tape);
  fs.writeFileSync(path.join(STUDY, "tuned_matched.json"), JSON.stringify({ kind: "study1.tunedMatched", from: "research/study1/tuned.json (derived, no new runs)",
    tunedAt: "L1", rule: "M1f = selected M1-L1; M2f = selected M2-L1 with floorAtNow pinned to its default (true); frozen for L1, L1E, L1S, L2",
    tuningCode: log.code, selectedIndex: { M1f: log.methods.M1.selectedL1.index, M2f: log.methods.M2.selectedL1.index }, selected: matched }, null, 1));
  console.log(`matched sets (tuned at L1, frozen for L1, L1E, L1S, L2): ${JSON.stringify(matched)}`);
}

if (process.argv.includes("--derive-matched")) deriveMatched();
else main();
