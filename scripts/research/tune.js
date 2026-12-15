#!/usr/bin/env node
"use strict";
// Equal-budget tuning of M1 and M2 for study 1 (docs/study1/experiment-design.md sec. 5, docs/study1/pilot.md).
//
// Budget (fixed in advance, identical for both predictors): BUDGET configurations each, counted including
// failures. Configuration 0 is the predictor's defaults; 1..BUDGET-1 come from a fixed seeded sampler over the
// space below. One evaluation of a configuration = the configuration run at L1 AND at L2 on every tuning seed
// (validation tapes, scripts/research/study1_registry.js), each paired with F0 on the same seed and tape.
// Score at a level = mean over seeds of (arm - F0) in lines per picker shift-hour over the post-warm-up window.
// Selection: per method and level, the configuration with the highest score (so M1-L1, M1-L2, M2-L1 and M2-L2
// each get their own selected configuration from the same evaluations). Never on test tapes or seeds.
//
// Units: the registered `tune` role (scripts/research/study1_registry.js): every validation tape block, the same
// number of fresh seeds per block. Score = mean over blocks of the block-mean paired difference.
// Decision deadline (design sec. 5, 50 ms per dispatch): every run logs its dispatches; an evaluation (method,
// level, configuration) FAILS the deadline when the 95th percentile of its dispatch times exceeds DEADLINE_MS.
// Not the maximum: times are wall clock (performance.now) and single dispatches spike under load and garbage
// collection (F0, which does almost nothing, hit 88 ms in the first pilot; under a fully loaded machine single
// dispatches of every arm reach 50-113 ms). The count over DEADLINE_MS and F0's own count (the noise floor) are
// logged. A failed evaluation is counted and never selected. Every evaluated configuration is logged.
// Cached runs are reused only if their provenance manifest matches (scripts/research/provenance.js).
//
// Matched information arms (M1f-*, M2f-*; docs/study1/harness-2a.md): ONE set per method, tuned once at L1 and
// frozen for L1, L1E, L1S and L2 -> research/study1/tuned_matched.json { selected: { M1f, M2f } }. At L1 a
// matched arm is the same predictor as the L1 package (its fixed peer filter is the stale rule when trip ends are
// not observed, and floorAtNow acts only with scans), so the L1 evaluations above ARE its tuning evaluations and
// no extra run is needed: M1f = the M1-L1 selection, M2f = the M2-L1 selection with floorAtNow pinned to its
// default (true), because L1 cannot select it. Why L1: tuning on the lowest level gives the extra information no
// coefficient advantage, so the information contrasts are conservative. After selection a replay on one tuning
// seed checks that M*f-L1 and M*-L1 with the selected set make identical decisions.
//
// Output: <out>/tuning_log.json and <out>/tuned.json (default out: research/study1/out/tune). Only with
// --write-tracked are research/study1/tuning_log.json and tuned.json (read by run_arm.js) overwritten.
//
//   node scripts/research/tune.js [--budget 24] [--jobs 6] [--write-tracked]
//   node scripts/research/tune.js --diagnose [--jobs 6]     tuning-optimism diagnostic (docs/study1/harness-2b.md)
//   node scripts/research/tune.js --derive-matched   (tuned_matched.json from the existing tuned.json, no tuning runs)
const fs = require("node:fs");
const path = require("node:path");
const { runMatrix, codeHash, outName } = require("./run_arm");
const { ROLES, TAPE_DAYS, assertRole } = require("./study1_registry");
const prov = require("./provenance");
const A = require("./analysis");
const { defaultRuleTuning, defaultProjectionTuning } = require("../../src/core/sim/planning/predictors");

const REPO = path.resolve(__dirname, "..", "..");
const STUDY = path.join(REPO, "research", "study1");
const OUT = path.join(STUDY, "out", "tune");
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i >= 0 ? process.argv[i + 1] : d; };
const BUDGET = Number(arg("budget", 24));
const SAMPLER_SEED = 20261215;
const JOBS = Number(arg("jobs", 6));
const DEADLINE_MS = 50, DEADLINE_Q = 0.95;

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

// Deadline statistics of a set of runs (dispatch log on).
function deadline(recs) {
  const ms = recs.flatMap((r) => (r.dispatch.log || []).map((x) => x.inferMs));
  const over = ms.filter((x) => x > DEADLINE_MS).length;
  const p95 = ms.length ? A.quant(ms, DEADLINE_Q) : null;
  return { dispatches: ms.length, over, share: ms.length ? over / ms.length : 0, p95, max: ms.length ? Math.max(...ms) : null, fail: ms.length ? p95 > DEADLINE_MS : false };
}
// Verified record or null (missing); a present record that fails verification throws.
function readVerified(dir, job, role) {
  const f = path.join(dir, outName(job));
  if (!fs.existsSync(f)) return null;
  return prov.loadVerified(f, prov.expected(job, { role }));
}

async function main() {
  const role = "tune";
  const units = ROLES[role].units;
  const seeds = units.map((u) => u.seed), tape = ROLES[role].tape;
  for (const s of seeds) assertRole(role, s, tape);
  const OUTDIR = path.resolve(arg("out", OUT));
  const base = { tape, tapeDays: TAPE_DAYS, hours: 4, warmupMin: 20, pickers: 6, strategy: "RANDOM", entries: false, dispatchLog: true, probes: false, role };
  const t0 = Date.now();
  const f0Dir = path.join(OUTDIR, "F0");
  const f0Jobs = seeds.map((seed) => ({ ...base, arm: "F0", seed }));
  await runMatrix(f0Jobs, f0Dir, { jobs: JOBS, quiet: true, role });
  const manifests = {};
  const f0 = new Map(f0Jobs.map((j) => { const v = readVerified(f0Dir, j, role); if (v) manifests[path.relative(REPO, path.join(f0Dir, outName(j)))] = v.manifestHash; return [j.seed, v && v.rec]; }));
  const jobs = [];
  const plan = {};
  for (const method of ["M1", "M2"]) {
    plan[method] = configs(method);
    plan[method].forEach((cfg, i) => {
      for (const level of ["L1", "L2"]) for (const seed of seeds) {
        jobs.push({ dir: path.join(OUTDIR, `${method}_c${String(i).padStart(2, "0")}`), job: { ...base, arm: `${method}-${level}`, seed, tuning: { [method]: cfg } } });
      }
    });
  }
  // One process pool; each configuration writes to its own directory.
  const r = await runMatrix(jobs.map((j) => ({ ...j.job, outDir: j.dir })), OUTDIR, { jobs: JOBS, role });
  console.log(`tuning runs: ${JSON.stringify(r)}`);
  const groups = A.groupsOf(units);
  const log = { kind: "study1.tuningLog", version: 2, budgetPerMethod: BUDGET, samplerSeed: SAMPLER_SEED, space: SPACE, fixed: { staleSec: 600, gridN: 64 },
    selection: "per method and level: max over configurations passing the deadline rule of the block-mean paired difference (arm - F0) in lines per picker shift-hour, tune units on validation blocks",
    deadlineRule: { ms: DEADLINE_MS, quantile: DEADLINE_Q, clock: "wall (performance.now) per dispatch" },
    role, units: units.map((u) => ({ seed: u.seed, block: u.blockId, rep: u.rep })), tape, source: prov.sourceHash().hash, code: codeHash(),
    f0: Object.fromEntries([...f0].map(([s, x]) => [s, x ? x.primary.linesPerPickerShiftHour : null])),
    f0Deadline: deadline([...f0.values()].filter(Boolean)), methods: {} };
  const selected = {};
  for (const method of ["M1", "M2"]) {
    const rows = [];
    plan[method].forEach((cfg, i) => {
      const dir = path.join(OUTDIR, `${method}_c${String(i).padStart(2, "0")}`);
      const row = { index: i, config: cfg, failed: 0, deadlineFail: {}, deadline: {}, score: {}, byBlock: {}, diffs: {} };
      for (const level of ["L1", "L2"]) {
        const diffs = [], recs = [];
        for (const seed of seeds) {
          const job = { ...base, arm: `${method}-${level}`, seed, tuning: { [method]: cfg } };
          const v = readVerified(dir, job, role), b = f0.get(seed);
          if (!v || !b) { row.failed++; diffs.push(null); continue; }
          manifests[path.relative(REPO, path.join(dir, outName(job)))] = v.manifestHash;
          recs.push(v.rec);
          diffs.push(+(v.rec.primary.linesPerPickerShiftHour - b.primary.linesPerPickerShiftHour).toFixed(4));
        }
        row.diffs[level] = diffs;
        row.deadline[level] = deadline(recs);
        row.deadlineFail[level] = row.deadline[level].fail;
        const complete = diffs.every((d) => d !== null);
        row.score[level] = complete ? A.blockMeanEstimate(diffs, groups) : null;
        row.byBlock[level] = complete ? Object.fromEntries(groups.map((g) => [units[g[0]].blockId, +A.mean(g.map((i) => diffs[i])).toFixed(4)])) : null;
      }
      rows.push(row);
    });
    log.methods[method] = { evaluations: rows.length, failedEvaluations: rows.filter((x) => x.failed).length,
      deadlineFailures: { L1: rows.filter((x) => x.deadlineFail.L1).length, L2: rows.filter((x) => x.deadlineFail.L2).length }, rows };
    for (const level of ["L1", "L2"]) {
      const ok = rows.filter((x) => x.score[level] !== null && !x.deadlineFail[level]);
      const best = ok.reduce((a, x) => (!a || x.score[level] > a.score[level] ? x : a), null);
      if (!best) { log.methods[method][`selected${level}`] = null; console.log(`${method}-${level}: no configuration passed; none selected`); continue; }
      selected[`${method}-${level}`] = best.config;
      log.methods[method][`selected${level}`] = { index: best.index, score: best.score[level], defaultsScore: rows[0].score[level],
        sdOfScoresAcrossConfigs: sd(ok.map((x) => x.score[level])), positive: ok.filter((x) => x.score[level] > 0).length, of: ok.length };
    }
  }
  log.manifests = manifests;
  log.wallSec = Math.round((Date.now() - t0) / 1000);
  const tracked = process.argv.includes("--write-tracked");
  const dest = tracked ? STUDY : OUTDIR;
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, "tuning_log.json"), JSON.stringify(log, null, 1));
  fs.writeFileSync(path.join(dest, "tuned.json"), JSON.stringify({ kind: "study1.tuned", from: path.relative(REPO, path.join(dest, "tuning_log.json")), selected }, null, 1));
  const matched = matchedSelection(selected);
  if (matched) {
    verifyMatchedEquivalence(matched, seeds[0], tape);
    fs.writeFileSync(path.join(dest, "tuned_matched.json"), JSON.stringify({ kind: "study1.tunedMatched", from: path.relative(REPO, path.join(dest, "tuning_log.json")),
      tunedAt: "L1", rule: "M1f = selected M1-L1; M2f = selected M2-L1 with floorAtNow pinned to its default (true); frozen for L1, L1E, L1S, L2",
      code: log.code, selected: matched }, null, 1));
    console.log(`matched sets (tuned at L1, frozen for L1, L1E, L1S, L2): ${JSON.stringify(matched)}`);
  }
  for (const method of ["M1", "M2"]) for (const level of ["L1", "L2"]) {
    const s = log.methods[method][`selected${level}`];
    if (!s) continue;
    console.log(`${method}-${level}: selected config ${s.index} (score ${s.score.toFixed(2)} vs F0; defaults ${s.defaultsScore.toFixed(2)}; sd across configs ${s.sdOfScoresAcrossConfigs.toFixed(2)}; ${s.positive}/${s.of} configs > F0) ${JSON.stringify(selected[`${method}-${level}`])}`);
  }
  console.log(`tuning: ${BUDGET} configurations per method, ${jobs.length + seeds.length} runs, ${log.wallSec} s; failures M1 ${log.methods.M1.failedEvaluations}, M2 ${log.methods.M2.failedEvaluations}; deadline failures ${JSON.stringify({ M1: log.methods.M1.deadlineFailures, M2: log.methods.M2.deadlineFailures })}, F0 share over ${DEADLINE_MS} ms ${log.f0Deadline.share.toFixed(4)}; written to ${path.relative(REPO, dest)}`);
}
// The matched sets from the per-level selections (see the header).
function matchedSelection(selected) {
  if (!selected["M1-L1"] || !selected["M2-L1"]) return null; // an L1 selection failed the deadline rule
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

// ------------------------------------------------------------------------------------------------ diagnose
// Tuning-optimism cross-check (docs/study1/harness-2b.md; scope cut to L1 by the owner on 2026-12-15): all 96 tuning
// evaluations beat F0 on validation while M1 was about zero on development. Fresh seeds on balanced train and
// validation blocks (`diag` role: 5 dev train blocks and the 5 validation blocks, 4 seeds each), F0 against M1-L1 and
// M2-L1 at their DEFAULT configuration (c0: no selection, so no winner's curse), with F0 per block and the blocks'
// tape summaries. Writes research/study1/tuning_diag.json.
async function diagnose() {
  const settings = [
    { key: "M1-L1 default", arm: "M1-L1", tuning: { M1: DEFAULTS.M1 } },
    { key: "M2-L1 default", arm: "M2-L1", tuning: { M2: DEFAULTS.M2 } },
  ];
  const { buildTapes, blockSummary } = require("./wave_tapes");
  const tapes = buildTapes(require("../../data/waves.json"));
  const sets = {
    "diag-train": { role: "diag", units: ROLES.diag.units.filter((u) => u.part === "train") },
    "diag-val": { role: "diag", units: ROLES.diag.units.filter((u) => u.part === "val") },
  };
  const OUTD = path.join(STUDY, "out", "diag");
  const base = { tapeDays: TAPE_DAYS, hours: 4, warmupMin: 20, pickers: 6, strategy: "RANDOM", entries: false, dispatchLog: true };
  for (const role of ["diag"]) {
    const us = Object.values(sets).filter((x) => x.role === role).flatMap((x) => x.units);
    const jobs = [];
    for (const u of us) {
      jobs.push({ ...base, role, tape: u.part, seed: u.seed, arm: "F0", outDir: path.join(OUTD, "F0") });
      for (const st of settings) jobs.push({ ...base, role, tape: u.part, seed: u.seed, arm: st.arm, tuning: st.tuning, outDir: path.join(OUTD, st.key.replace(" ", "_")) });
    }
    console.log(`${role}: ${JSON.stringify(await runMatrix(jobs, OUTD, { jobs: JOBS, role, quiet: true }))}`);
  }
  const out = { kind: "study1.tuningDiag", source: prov.sourceHash().hash, defaults: DEFAULTS, sets: {}, manifests: {} };
  const read = (role, job, dir) => {
    const j = { ...base, role, ...job };
    const f = path.join(dir, outName(j));
    const v = prov.loadVerified(f, prov.expected(j, { role }));
    out.manifests[path.relative(REPO, f)] = v.manifestHash;
    return v.rec;
  };
  for (const [name, set] of Object.entries(sets)) {
    const units = set.units.map((u) => ({ ...u, block: u.blockId }));
    const groups = A.groupsOf(units);
    const f0 = units.map((u) => read(set.role, { tape: u.part, seed: u.seed, arm: "F0" }, path.join(OUTD, "F0")));
    const y0 = f0.map((r) => r.primary.linesPerPickerShiftHour);
    const rec = { units: units.length, blocks: groups.length, f0: { mean: A.mean(y0), byBlock: {}, perUnit: y0.map((x) => +x.toFixed(3)),
      maxStuckSec: f0.map((r) => r.secondary.liveness.maxStuckSec), livenessFindings: f0.map((r) => r.secondary.liveness.findings.length) }, settings: {} };
    for (const g of groups) rec.f0.byBlock[units[g[0]].blockId] = +A.mean(g.map((i) => y0[i])).toFixed(3);
    const diffsAll = [];
    for (const st of settings) {
      const rs = units.map((u) => read(set.role, { tape: u.part, seed: u.seed, arm: st.arm, tuning: st.tuning }, path.join(OUTD, st.key.replace(" ", "_"))));
      const d = rs.map((r, i) => r.primary.linesPerPickerShiftHour - y0[i]);
      diffsAll.push(d);
      rec.settings[st.key] = { diffs: d.map((x) => +x.toFixed(3)), byBlock: Object.fromEntries(groups.map((g) => [units[g[0]].blockId, +A.mean(g.map((i) => d[i])).toFixed(3)])),
        maxStuckSec: rs.map((r) => r.secondary.liveness.maxStuckSec), deadline: deadline(rs) };
    }
    const fam = A.family(A.bootstrap(diffsAll, groups, { B: 4000, seed: 31 }), { names: settings.map((s) => s.key) });
    for (const f of fam) Object.assign(rec.settings[f.name], { estimate: f.estimate, marginal95: f.marginal, simultaneous95: f.simultaneous, positiveUnits: rec.settings[f.name].diffs.filter((x) => x > 0).length });
    // Mean over the settings per unit: the common shift every configuration shares (the F0 side of the pair).
    rec.commonShiftPerUnit = units.map((_, i) => +A.mean(diffsAll.map((d) => d[i])).toFixed(3));
    rec.corrF0VsCommonShift = corr(y0, rec.commonShiftPerUnit);
    out.sets[name] = rec;
  }
  // Tape summaries of the blocks (train and validation only).
  const sim = require("./log_entries").buildSim({ strategy: "RANDOM", pickers: 6, seed: 1, hours: 4, realism: true, forklifts: 2, packers: 4 }, null).sim;
  out.tapeSummaries = {};
  for (const [name, set] of Object.entries(sets)) for (const u of set.units) {
    if (out.tapeSummaries[u.blockId]) continue;
    const b = tapes.blocks[u.part].find((x) => x.id === u.blockId);
    out.tapeSummaries[u.blockId] = blockSummary(tapes, b, sim);
  }
  fs.writeFileSync(path.join(STUDY, "tuning_diag.json"), JSON.stringify(out, null, 1));
  for (const [name, r] of Object.entries(out.sets)) {
    console.log(`\n${name}: ${r.units} units, ${r.blocks} blocks/starts, F0 mean ${r.f0.mean.toFixed(2)}; corr(F0, common shift) ${r.corrF0VsCommonShift.toFixed(2)}`);
    for (const [k, s] of Object.entries(r.settings)) console.log(`  ${k.padEnd(16)} ${s.estimate >= 0 ? "+" : ""}${s.estimate.toFixed(2)}  simult. [${s.simultaneous95.map((x) => x.toFixed(2)).join(", ")}]  positive units ${s.positiveUnits}/${r.units}  byBlock ${JSON.stringify(s.byBlock)}`);
  }
}
function corr(a, b) { const ma = A.mean(a), mb = A.mean(b); let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < a.length; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; } return sab / Math.sqrt(saa * sbb); }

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

if (process.argv.includes("--diagnose")) diagnose().catch((e) => { console.error(e); process.exit(1); });
else if (process.argv.includes("--derive-matched")) deriveMatched();
else main().catch((e) => { console.error(e); process.exit(1); });
