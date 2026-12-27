#!/usr/bin/env node
"use strict";
// Equal-budget tuning of M3 (docs/study1/m3.md; design sec. 5: same partitions, same selection metric, same number
// of validation policy evaluations as M1 and M2 in scripts/research/tune.js, same decision-time deadline).
//
// Budget: BUDGET (24) configurations, counted including failures, fixed before any evaluation: configuration 0 is
// the defaults below, 1..23 come from a fixed seeded sampler over SPACE (sfc32, seed SAMPLER_SEED).
// Every configuration is trained on the FIT-role label store (research/m3/train_m3.py; early stopping on two fit
// blocks, never on tune data) and the trained model is evaluated as arm M3-L1 on every `tune` unit, paired with F0
// on the same unit. Score = mean over validation blocks of the block-mean paired difference in lines per picker
// shift-hour (tune.js). Deadline: an evaluation fails when the 95th percentile of its dispatch times exceeds 50 ms.
// Selection: the highest-scoring configuration that passes the deadline. Prediction error never selects.
// The search space includes waitScale, the same seconds-conversion knob M2 is tuned with, and yClip (a training
// label cap). The sampler draws every key in a fixed order, so the configurations do not depend on any result.
//
// Output: <out>/m3_tuning_log.json, every model under <out>/M3_cNN/m3_model.json; with --write-tracked the
// selected model is copied to research/study1/m3_model.json (read by run_arm.js) and the log to research/study1/.
//
//   node scripts/research/tune_m3.js [--data research/study1/out/m3data] [--jobs 5] [--write-tracked] [--plan]
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { runMatrix, codeHash, outName } = require("./run_arm");
const { ROLES, TAPE_DAYS, assertRole } = require("./study1_registry");
const prov = require("./provenance");
const A = require("./analysis");

const REPO = path.resolve(__dirname, "..", "..");
const STUDY = path.join(REPO, "research", "study1");
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i >= 0 ? process.argv[i + 1] : d; };
const BUDGET = 24;
const SAMPLER_SEED = 20261218;
const JOBS = Number(arg("jobs", 5));
const DEADLINE_MS = 50, DEADLINE_Q = 0.95;
const DATA = path.resolve(arg("data", path.join(STUDY, "out", "m3data")));
const OUT = path.resolve(arg("out", path.join(STUDY, "out", "m3tune")));
const TRAINER = path.join(REPO, "research", "m3", "train_m3.py");

const SPACE = {
  hidden: ["choice", [16, 32, 64, 128]],
  rhoDepth: ["choice", [1, 2, 3]],
  lr: ["log", 3e-4, 3e-3],
  weightDecay: ["log", 1e-6, 1e-2],
  yClip: ["log", 60, 3600],
  waitScale: ["log", 0.25, 3],
};
const DEFAULTS = { hidden: 64, rhoDepth: 2, lr: 1e-3, weightDecay: 1e-4, yClip: 600, waitScale: 1 };

// Sampler: sfc32 (analysis.js). tune.js's lcg was not reused: consecutive lcg draws are lattice-correlated, and with
// six keys per configuration it put 12 of 23 waitScale draws in the bottom quarter of the range (seen in --plan
// before any evaluation; the choice of sampler was made then and is not revisited).
function configs() {
  const r = A.sfc32(SAMPLER_SEED);
  const out = [{ ...DEFAULTS, seed: 0 }];
  while (out.length < BUDGET) {
    const c = {};
    for (const [k, spec] of Object.entries(SPACE)) {
      const u = r();
      if (spec[0] === "choice") c[k] = spec[1][Math.min(spec[1].length - 1, Math.floor(u * spec[1].length))];
      else if (spec[0] === "log") c[k] = +(spec[1] * Math.pow(spec[2] / spec[1], u)).toPrecision(4);
      else c[k] = +(spec[1] + (spec[2] - spec[1]) * u).toPrecision(4);
    }
    c.seed = out.length; // the training seed is the configuration index
    out.push(c);
  }
  return out;
}

function deadline(recs) {
  const ms = recs.flatMap((r) => (r.dispatch.log || []).map((x) => x.inferMs));
  const over = ms.filter((x) => x > DEADLINE_MS).length;
  const p95 = ms.length ? A.quant(ms, DEADLINE_Q) : null;
  return { dispatches: ms.length, over, share: ms.length ? over / ms.length : 0, p95, max: ms.length ? Math.max(...ms) : null, fail: ms.length ? p95 > DEADLINE_MS : false };
}
function readVerified(dir, job, role) {
  const f = path.join(dir, outName(job));
  if (!fs.existsSync(f)) return null;
  return prov.loadVerified(f, prov.expected(job, { role }));
}

function train(cfg, file) {
  if (fs.existsSync(file)) {
    const m = JSON.parse(fs.readFileSync(file, "utf8"));
    const idx = JSON.parse(fs.readFileSync(path.join(DATA, "index.json"), "utf8"));
    if (JSON.stringify(m.config && Object.fromEntries(Object.keys(cfg).map((k) => [k, m.config[k]]))) === JSON.stringify(cfg) && m.dataStore === idx.storeHash) return m;
  }
  const r = spawnSync("python", [TRAINER, "--data", DATA, "--out", file, "--config", JSON.stringify(cfg)], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  if (r.status !== 0) return null;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

async function main() {
  const plan = configs();
  if (process.argv.includes("--plan")) { console.log(JSON.stringify(plan, null, 1)); return; }
  const role = "tune";
  const units = ROLES[role].units;
  const seeds = units.map((u) => u.seed), tape = ROLES[role].tape;
  for (const s of seeds) assertRole(role, s, tape);
  const idx = JSON.parse(fs.readFileSync(path.join(DATA, "index.json"), "utf8"));
  const src = prov.sourceHash().hash;
  if (idx.source !== src) throw new Error(`tune_m3: the label store was written on source ${idx.source}, the tree is ${src}; rerun scripts/research/m3_data.js`);
  fs.mkdirSync(OUT, { recursive: true });
  const t0 = Date.now();
  // 1. Train every configuration (fit-role labels only).
  const models = plan.map((cfg, i) => {
    const file = path.join(OUT, `M3_c${String(i).padStart(2, "0")}`, "m3_model.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const m = train(cfg, file);
    console.log(`config ${i}: ${m ? `trained, best epoch ${m.bestEpoch}, holdout r2 ${m.diagnostics.holdout.r2.toFixed(3)}` : "TRAINING FAILED"} ${JSON.stringify(cfg)}`);
    return { file, model: m };
  });
  // 2. Evaluate on the tune units, paired with F0.
  const base = { tape, tapeDays: TAPE_DAYS, hours: 4, warmupMin: 20, pickers: 6, strategy: "RANDOM", entries: false, dispatchLog: true, probes: false, role };
  const f0Dir = path.join(OUT, "F0");
  const f0Jobs = seeds.map((seed) => ({ ...base, arm: "F0", seed }));
  await runMatrix(f0Jobs, f0Dir, { jobs: JOBS, quiet: true, role });
  const manifests = {};
  const f0 = new Map(f0Jobs.map((j) => { const v = readVerified(f0Dir, j, role); if (v) manifests[path.relative(REPO, path.join(f0Dir, outName(j)))] = v.manifestHash; return [j.seed, v && v.rec]; }));
  const jobs = [];
  models.forEach((m, i) => { if (m.model) for (const seed of seeds) jobs.push({ ...base, arm: "M3-L1", seed, m3File: m.file, outDir: path.dirname(m.file) }); });
  const r = await runMatrix(jobs, OUT, { jobs: JOBS, role });
  console.log(`tuning runs: ${JSON.stringify(r)}`);
  // 3. Score and select.
  const groups = A.groupsOf(units);
  const rows = models.map((m, i) => {
    const row = { index: i, config: plan[i], trained: Boolean(m.model), failed: 0, model: m.model ? { file: path.relative(REPO, m.file), hash: require("node:crypto").createHash("sha256").update(fs.readFileSync(m.file)).digest("hex").slice(0, 16),
      bestEpoch: m.model.bestEpoch, holdout: m.model.diagnostics.holdout, holdoutUnclipped: m.model.diagnostics.holdoutUnclipped } : null };
    const diffs = [], recs = [];
    for (const seed of seeds) {
      const job = { ...base, arm: "M3-L1", seed, m3File: m.file };
      const v = m.model ? readVerified(path.dirname(m.file), job, role) : null, b = f0.get(seed);
      if (!v || !b) { row.failed++; diffs.push(null); continue; }
      manifests[path.relative(REPO, path.join(path.dirname(m.file), outName(job)))] = v.manifestHash;
      recs.push(v.rec);
      diffs.push(+(v.rec.primary.linesPerPickerShiftHour - b.primary.linesPerPickerShiftHour).toFixed(4));
    }
    row.diffs = diffs;
    row.deadline = deadline(recs);
    const complete = diffs.every((d) => d !== null);
    row.score = complete ? A.blockMeanEstimate(diffs, groups) : null;
    row.byBlock = complete ? Object.fromEntries(groups.map((g) => [units[g[0]].blockId, +A.mean(g.map((k) => diffs[k])).toFixed(4)])) : null;
    return row;
  });
  const ok = rows.filter((x) => x.score !== null && !x.deadline.fail);
  const best = ok.reduce((a, x) => (!a || x.score > a.score ? x : a), null);
  const log = { kind: "study1.m3TuningLog", version: 1, budget: BUDGET, samplerSeed: SAMPLER_SEED, space: SPACE, defaults: DEFAULTS,
    selection: "max over configurations passing the deadline rule of the block-mean paired difference (M3-L1 - F0) in lines per picker shift-hour, tune units on validation blocks",
    deadlineRule: { ms: DEADLINE_MS, quantile: DEADLINE_Q, clock: "wall (performance.now) per dispatch" },
    role, units: units.map((u) => ({ seed: u.seed, block: u.blockId, rep: u.rep })), tape, source: src, code: codeHash(),
    data: { dir: path.relative(REPO, DATA), storeHash: idx.storeHash, rows: idx.rows, policies: idx.policies, fittedOn: idx.fittedOn },
    trainer: models.find((m) => m.model) ? models.find((m) => m.model).model.trainer : null,
    f0: Object.fromEntries([...f0].map(([s, x]) => [s, x ? x.primary.linesPerPickerShiftHour : null])),
    evaluations: rows.length, failedEvaluations: rows.filter((x) => x.failed || !x.trained).length, deadlineFailures: rows.filter((x) => x.deadline.fail).length,
    rows, selected: best ? { index: best.index, score: best.score, defaultsScore: rows[0].score, sdOfScoresAcrossConfigs: A.sd(ok.map((x) => x.score)),
      positive: ok.filter((x) => x.score > 0).length, of: ok.length, config: best.config, model: best.model } : null,
    manifests, wallSec: Math.round((Date.now() - t0) / 1000) };
  fs.writeFileSync(path.join(OUT, "m3_tuning_log.json"), JSON.stringify(log, null, 1));
  if (!best) { console.log("M3: no configuration passed; none selected"); process.exit(1); }
  if (process.argv.includes("--write-tracked")) {
    fs.copyFileSync(path.join(OUT, `M3_c${String(best.index).padStart(2, "0")}`, "m3_model.json"), path.join(STUDY, "m3_model.json"));
    fs.writeFileSync(path.join(STUDY, "m3_tuning_log.json"), JSON.stringify(log, null, 1));
  }
  for (const x of rows) console.log(`c${String(x.index).padStart(2, "0")} score ${x.score == null ? "n/a" : x.score.toFixed(3)} p95 ${x.deadline.p95 == null ? "n/a" : x.deadline.p95.toFixed(2)} ms ${JSON.stringify(x.config)}`);
  console.log(`M3-L1: selected config ${best.index} (score ${best.score.toFixed(2)} vs F0; defaults ${rows[0].score == null ? "n/a" : rows[0].score.toFixed(2)}; ${log.selected.positive}/${log.selected.of} configs > F0); ${log.wallSec} s${process.argv.includes("--write-tracked") ? "; written to research/study1/m3_model.json" : ""}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
