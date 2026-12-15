#!/usr/bin/env node
"use strict";
// Study-1 development pilot (docs/study1-pilot.md). DEVELOPMENT seeds on TRAINING tapes only
// (scripts/research/study1_registry.js); the test partition is refused.
//
// Runs (each paired by seed): every arm and both reference lines in normal mode; every arm in no-conflict mode;
// the fork oracle on DEV seeds (10 sampled dispatches each). Then the analysis:
//   - per arm: mean paired difference against F0 (lines per picker shift-hour), seed-level bootstrap 95% interval
//     (one resample of the seed vector shared by every arm and contrast), sd of the paired differences;
//   - paired-difference sd of the contrasts that stand in for the primary family, and the seed count for a 2% and
//     a 5% difference at 80% power, two-sided, at alpha/3 (Holm's first step over three primary contrasts);
//   - candidate diversity, per-arm choice statistics, decision-time inference cost;
//   - throughput and WIP by 10-minute bin (warm-up check); secondary endpoints and guardrails;
//   - the no-conflict check: in no-conflict mode every arm's interval against F0 must contain zero.
//
//   node scripts/research/pilot.js [--jobs 16] [--skip-runs] [--skip-fork]
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { runMatrix, codeHash } = require("./run_arm");
const { ROLES, TAPE_DAYS, assertDevelopment } = require("./study1_registry");

const REPO = path.resolve(__dirname, "..", "..");
const STUDY = path.join(REPO, "research", "study1");
const RUNS = path.join(STUDY, "out", "pilot");
const FORK = path.join(STUDY, "out", "fork");
const ARMS = ["F0", "random-tie", "M1-L1", "M1-L2", "M2-L1", "M2-L2", "static", "shuffled"];
const REF = ["shipped", "frozen-shipped"];
const argv = process.argv;
const arg = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const B = 10000;

function lcg(seed) { let s = seed >>> 0 || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };

// Normal quantile (Acklam's rational approximation; |rel err| < 1.2e-9).
function zq(p) {
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) { const qq = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * qq + c[1]) * qq + c[2]) * qq + c[3]) * qq + c[4]) * qq + c[5]) / ((((d[0] * qq + d[1]) * qq + d[2]) * qq + d[3]) * qq + 1); }
  if (p > 1 - pl) return -zq(1 - p);
  const qq = p - 0.5, r = qq * qq;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * qq / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
// Paired seed count for a two-sided test at alpha with power 1-beta: normal approximation, then one t step.
function seedsFor(sdDiff, delta, alpha = 0.05 / 3, power = 0.8) {
  const z = zq(1 - alpha / 2) + zq(power);
  const n0 = Math.ceil((z * sdDiff / delta) ** 2);
  return Math.max(2, Math.ceil(n0 + (zq(1 - alpha / 2) ** 2) / 2)); // Guenther's correction for the t distribution
}
// chi-square quantiles for 19 degrees of freedom (n = 20 seeds): 0.025 and 0.975.
const CHI2_19 = { lo: 8.9065, hi: 32.8523 };

function loadRun(dir, arm, mode, seed) {
  const f = path.join(dir, `${arm}__${mode}__${ROLES.dev.tape}__s${seed}.json`);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
}

async function main() {
  const seeds = ROLES.dev.seeds, tape = ROLES.dev.tape;
  for (const s of seeds) assertDevelopment(s, tape);
  const jobs = Number(arg("jobs", 16));
  const base = { tape, tapeDays: TAPE_DAYS, hours: 4, warmupMin: 20, pickers: 6, strategy: "RANDOM" };
  if (!argv.includes("--skip-runs")) {
    const list = [];
    for (const arm of [...ARMS, ...REF]) for (const seed of seeds) list.push({ ...base, arm, mode: "normal", seed, entries: true });
    for (const arm of ARMS) for (const seed of seeds) list.push({ ...base, arm, mode: "no-conflict", seed, entries: false });
    console.log(`pilot runs: ${JSON.stringify(await runMatrix(list, RUNS, { jobs }))}`);
  }
  if (!argv.includes("--skip-fork")) {
    const r = spawnSync(process.execPath, [path.join(__dirname, "fork_oracle.js"), "--seeds", `${seeds[0]}-${seeds[seeds.length - 1]}`, "--per-seed", "10", "--jobs", String(jobs), "--out", FORK], { stdio: "inherit" });
    if (r.status) console.error("fork oracle exited with", r.status);
  }
  analyse(seeds);
}

function analyse(seeds) {
  const runs = {};
  for (const mode of ["normal", "no-conflict"]) {
    runs[mode] = {};
    for (const arm of mode === "normal" ? [...ARMS, ...REF] : ARMS) runs[mode][arm] = seeds.map((s) => loadRun(RUNS, arm, mode, s));
  }
  const missing = [];
  for (const mode of Object.keys(runs)) for (const arm of Object.keys(runs[mode])) runs[mode][arm].forEach((r, i) => { if (!r) missing.push(`${arm}/${mode}/${seeds[i]}`); });
  if (missing.length) throw new Error(`missing runs: ${missing.join(", ")}`);
  const Y = (mode, arm) => runs[mode][arm].map((r) => r.primary.linesPerPickerShiftHour);
  const rnd = lcg(777);
  const idx = Array.from({ length: B }, () => seeds.map(() => Math.floor(rnd() * seeds.length))); // shared resamples
  const boot = (d) => { const ms = idx.map((ix) => mean(ix.map((i) => d[i]))); return [q(ms, 0.025), q(ms, 0.975)]; };
  const contrast = (mode, a, b) => {
    const ya = Y(mode, a), yb = Y(mode, b);
    const d = ya.map((x, i) => x - yb[i]);
    const [lo, hi] = boot(d);
    return { mean: mean(d), sd: sd(d), lo, hi, rel: mean(d) / mean(yb), containsZero: lo <= 0 && hi >= 0, diffs: d.map((x) => +x.toFixed(3)) };
  };
  const f0Mean = mean(Y("normal", "F0"));
  const out = { kind: "study1.pilot", development: true, seeds, tape: ROLES.dev.tape, code: codeHash(), f0Mean, f0Sd: sd(Y("normal", "F0")), arms: {}, references: {}, noConflict: {}, contrasts: {} };
  for (const arm of [...ARMS, ...REF]) {
    const rs = runs.normal[arm];
    const c = arm === "F0" ? null : contrast("normal", arm, "F0");
    const dec = rs.flatMap((r) => (r.dispatch.log || []).filter((x) => x.t >= 1200));
    const sec = (f) => mean(rs.map(f));
    const row = {
      mean: mean(Y("normal", arm)), vsF0: c,
      choice: dec.length ? { dispatches: dec.length, notCandidate0: dec.filter((x) => x.choice !== 0).length / dec.length,
        strictlyLonger: dec.filter((x) => x.addedM > 1e-6).length / dec.length, addedMPerDispatch: mean(dec.map((x) => x.addedM)) } : null,
      inferMs: dec.length ? { median: q(dec.map((x) => x.inferMs), 0.5), p95: q(dec.map((x) => x.inferMs), 0.95), max: Math.max(...dec.map((x) => x.inferMs)) } : null,
      secondary: {
        waitTotalSec: sec((r) => r.secondary.waitTimeTotalSec), waitPickerByPickerSec: sec((r) => r.secondary.waitSecByBlocker.pickerByPicker),
        waitForkliftSec: sec((r) => r.secondary.waitSecByBlocker.forklift),
        tripMean: sec((r) => r.secondary.trips.durationMean), tripP95: sec((r) => r.secondary.trips.durationP95),
        shorts: sec((r) => r.secondary.shorts), replenishments: sec((r) => r.secondary.replenishments), ordersShipped: sec((r) => r.secondary.ordersShipped),
        wipStart: sec((r) => r.secondary.wip.start.lines), wipEnd: sec((r) => r.secondary.wip.end.lines),
        livenessFindings: rs.reduce((n, r) => n + r.secondary.liveness.findings.length, 0), maxStuckSec: Math.max(...rs.map((r) => r.secondary.liveness.maxStuckSec)),
        closureNonZeroRuns: rs.filter((r) => r.secondary.unitLedger.closureEnd !== 0 || r.secondary.unitLedger.closureMaxAbsAtBins !== 0).length,
        waitSecByKind: (() => { const o = {}; for (const r of rs) for (const [k, v] of Object.entries(r.secondary.waitSecByKind || {})) o[k] = (o[k] || 0) + v / rs.length; return o; })(),
      },
    };
    (REF.includes(arm) ? out.references : out.arms)[arm] = row;
  }
  // Guardrails: > 2% change in shorts, replenishments or shipped orders against F0 (means over seeds).
  const g = out.arms.F0.secondary;
  for (const row of [...Object.values(out.arms), ...Object.values(out.references)]) {
    const s = row.secondary;
    row.guardrails = Object.fromEntries(["shorts", "replenishments", "ordersShipped"].map((k) => [k, { rel: (s[k] - g[k]) / g[k], flag: Math.abs((s[k] - g[k]) / g[k]) > 0.02 }]));
  }
  // Contrasts standing in for the primary family (M3 does not exist yet: M1-L2 and M2-L2 against each other and
  // against F0 give the spread of a predictor-vs-predictor and a predictor-vs-baseline difference).
  for (const [a, b] of [["M2-L2", "M2-L1"], ["M2-L2", "M1-L2"], ["M1-L2", "M1-L1"], ["M2-L2", "F0"], ["M1-L2", "F0"], ["random-tie", "F0"], ["M2-L2", "static"], ["M2-L2", "shuffled"]]) {
    out.contrasts[`${a} - ${b}`] = contrast("normal", a, b);
  }
  const sdPool = Object.values(out.contrasts).map((c) => c.sd);
  out.sampleSize = { alpha: 0.05 / 3, power: 0.8, note: "two-sided paired test at alpha/3 (Holm, first step, three primary contrasts), normal approximation plus Guenther's t correction",
    f0Mean, deltas: { "2%": 0.02 * f0Mean, "5%": 0.05 * f0Mean }, byContrast: {} };
  for (const [name, c] of Object.entries(out.contrasts)) {
    const sdLo = c.sd * Math.sqrt(19 / CHI2_19.hi), sdHi = c.sd * Math.sqrt(19 / CHI2_19.lo);
    out.sampleSize.byContrast[name] = { sd: c.sd, sd95: [sdLo, sdHi],
      n2pct: seedsFor(c.sd, 0.02 * f0Mean), n2pctRange: [seedsFor(sdLo, 0.02 * f0Mean), seedsFor(sdHi, 0.02 * f0Mean)],
      n5pct: seedsFor(c.sd, 0.05 * f0Mean), n5pctRange: [seedsFor(sdLo, 0.05 * f0Mean), seedsFor(sdHi, 0.05 * f0Mean)] };
  }
  out.sampleSize.maxSd = Math.max(...sdPool);
  // No-conflict control.
  const ncF0 = Y("no-conflict", "F0");
  out.noConflict.f0Mean = mean(ncF0);
  // A picker standing in an aisle mouth as a refuge from a forklift stays visible to everyone (scripts/research/
  // no_conflict.js keeps the refuge shared so forklifts see it); waits behind it are residual picker-on-picker
  // blocking through that shared refuge; they are excluded here and reported separately. Everything else booked with another picker as blocker must be zero.
  const REFUGE = "refuge of P# in aisle mouth";
  const ncW = ARMS.flatMap((a) => runs["no-conflict"][a].map((r) => r.secondary.waitSecByBlocker));
  out.noConflict.pickerByPickerWaitSecMax = Math.max(...ncW.map((w) => w.pickerByPicker - (w.pickerByPickerReasons[REFUGE] || 0)));
  out.noConflict.refugeWaitSec = { max: Math.max(...ncW.map((w) => w.pickerByPickerReasons[REFUGE] || 0)), meanPerRun: mean(ncW.map((w) => w.pickerByPickerReasons[REFUGE] || 0)) };
  out.noConflict.arms = {};
  for (const arm of ARMS.filter((a) => a !== "F0")) out.noConflict.arms[arm] = contrast("no-conflict", arm, "F0");
  out.noConflict.pass = out.noConflict.pickerByPickerWaitSecMax === 0 && Object.values(out.noConflict.arms).every((c) => c.containsZero);
  out.noConflict.failing = Object.entries(out.noConflict.arms).filter(([, c]) => !c.containsZero).map(([a]) => a);
  // Candidate diversity (F0 runs, dispatches after warm-up): what the arms choose among.
  const f0dec = runs.normal.F0.flatMap((r) => (r.dispatch.log || []).filter((x) => x.t >= 1200));
  out.diversity = { dispatches: f0dec.length, oneCandidate: f0dec.filter((x) => x.nCand === 1).length / f0dec.length,
    tiesOnly: f0dec.filter((x) => x.nCand > 1 && x.nShortest === x.nCand).length / f0dec.length,
    strictlyLongerOptions: f0dec.filter((x) => x.nShortest < x.nCand).length / f0dec.length,
    meanCandidates: mean(f0dec.map((x) => x.nCand)), meanShortest: mean(f0dec.map((x) => x.nShortest)) };
  // Bins: throughput (lines per picker-hour within the bin) and WIP at the bin end, mean over seeds; F0, M2-L2, no-conflict F0.
  const binsOf = (rs) => rs[0].bins.map((_, b) => {
    const lph = rs.map((r) => (r.bins[b].picked - (b ? r.bins[b - 1].picked : 0)) / (r.cfg.pickers * r.cfg.binMin / 60));
    return { tEnd: rs[0].bins[b].t, linesPerPickerHour: mean(lph), sd: sd(lph), wipLines: mean(rs.map((r) => r.bins[b].wip)) };
  });
  out.bins = { F0: binsOf(runs.normal.F0), "M2-L2": binsOf(runs.normal["M2-L2"]), "F0 no-conflict": binsOf(runs["no-conflict"].F0) };
  // Fork oracle.
  const fs_ = path.join(FORK, "summary.json");
  out.forkOracle = fs.existsSync(fs_) ? JSON.parse(fs.readFileSync(fs_, "utf8")) : null;
  if (out.forkOracle) {
    const S = seeds.flatMap((s) => { const f = path.join(FORK, `fork_s${s}.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")).samples : []; });
    // Split the spread by what a candidate is: J spread among the tied shortest candidates vs all.
    out.forkOracle.details = { compPartSpreadMedian: q(S.map((s) => Math.max(...s.completion) - Math.min(...s.completion)), 0.5),
      othersPartSpreadMedian: q(S.map((s) => Math.max(...s.othersWait) - Math.min(...s.othersWait)), 0.5) };
  }
  fs.writeFileSync(path.join(STUDY, "pilot_summary.json"), JSON.stringify(out, null, 1));
  console.log(report(out));
}

function report(o) {
  const f = (x, d = 2) => (x === null || x === undefined || Number.isNaN(x) ? "n/a" : x.toFixed(d));
  const pct = (x) => (x * 100).toFixed(1) + "%";
  const L = [];
  L.push(`F0 mean ${f(o.f0Mean)} lines per picker shift-hour (sd across seeds ${f(o.f0Sd)}), ${o.seeds.length} dev seeds on ${o.tape} tapes`);
  L.push("\n| Arm | Mean | vs F0 | 95% CI | sd of diff | rel. | not cand. 0 | strictly longer | added m/dispatch | infer median / p95 / max ms |");
  L.push("|---|---|---|---|---|---|---|---|---|---|");
  for (const [arm, r] of [...Object.entries(o.arms), ...Object.entries(o.references)]) {
    const c = r.vsF0;
    L.push(`| ${arm} | ${f(r.mean)} | ${c ? f(c.mean) : "-"} | ${c ? `[${f(c.lo)}, ${f(c.hi)}]` : "-"} | ${c ? f(c.sd) : "-"} | ${c ? pct(c.rel) : "-"} | ` +
      `${r.choice ? pct(r.choice.notCandidate0) : "-"} | ${r.choice ? pct(r.choice.strictlyLonger) : "-"} | ${r.choice ? f(r.choice.addedMPerDispatch) : "-"} | ` +
      `${r.inferMs ? `${f(r.inferMs.median)} / ${f(r.inferMs.p95)} / ${f(r.inferMs.max)}` : "-"} |`);
  }
  L.push("\n| Contrast | mean | 95% CI | sd | n (2%) [range] | n (5%) [range] |");
  L.push("|---|---|---|---|---|---|");
  for (const [k, c] of Object.entries(o.contrasts)) {
    const s = o.sampleSize.byContrast[k];
    L.push(`| ${k} | ${f(c.mean)} | [${f(c.lo)}, ${f(c.hi)}] | ${f(c.sd)} (${f(s.sd95[0])}-${f(s.sd95[1])}) | ${s.n2pct} [${s.n2pctRange.join("-")}] | ${s.n5pct} [${s.n5pctRange.join("-")}] |`);
  }
  L.push(`\nno-conflict: F0 mean ${f(o.noConflict.f0Mean)}; max picker-by-picker wait in any run ${f(o.noConflict.pickerByPickerWaitSecMax, 1)} s (shared aisle-mouth refuge waits excluded, residual picker-on-picker: max ${f(o.noConflict.refugeWaitSec.max, 1)} s, mean ${f(o.noConflict.refugeWaitSec.meanPerRun, 1)} s per run); check ${o.noConflict.pass ? "PASS" : "FAIL (" + o.noConflict.failing.join(", ") + ")"}`);
  L.push("| Arm (no-conflict) | vs F0 | 95% CI | sd |");
  L.push("|---|---|---|---|");
  for (const [arm, c] of Object.entries(o.noConflict.arms)) L.push(`| ${arm} | ${f(c.mean)} | [${f(c.lo)}, ${f(c.hi)}] | ${f(c.sd)} |`);
  const d = o.diversity;
  L.push(`\ncandidate diversity (F0, ${d.dispatches} dispatches after warm-up): one candidate ${pct(d.oneCandidate)}, ties only ${pct(d.tiesOnly)}, strictly longer options ${pct(d.strictlyLongerOptions)}; mean ${f(d.meanCandidates)} candidates, ${f(d.meanShortest)} tied shortest`);
  L.push("\n| Arm | wait s | picker-by-picker s | forklift s | trip mean s | trip p95 s | shorts | replen. | shipped | WIP start | WIP end | liveness | guardrail flags |");
  L.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const [arm, r] of [...Object.entries(o.arms), ...Object.entries(o.references)]) {
    const s = r.secondary;
    const flags = Object.entries(r.guardrails).filter(([, v]) => v.flag).map(([k, v]) => `${k} ${pct(v.rel)}`).join(", ") || "none";
    L.push(`| ${arm} | ${f(s.waitTotalSec, 0)} | ${f(s.waitPickerByPickerSec, 0)} | ${f(s.waitForkliftSec, 0)} | ${f(s.tripMean, 0)} | ${f(s.tripP95, 0)} | ${f(s.shorts, 1)} | ${f(s.replenishments, 1)} | ${f(s.ordersShipped, 1)} | ${f(s.wipStart, 1)} | ${f(s.wipEnd, 1)} | ${s.livenessFindings} | ${flags} |`);
  }
  L.push("\n| bin end (min) | F0 lines/picker-h | sd | F0 WIP | M2-L2 lines/picker-h | no-conflict F0 |");
  L.push("|---|---|---|---|---|---|");
  o.bins.F0.forEach((b, i) => L.push(`| ${f(b.tEnd / 60, 0)} | ${f(b.linesPerPickerHour, 1)} | ${f(b.sd, 1)} | ${f(b.wipLines, 1)} | ${f(o.bins["M2-L2"][i].linesPerPickerHour, 1)} | ${f(o.bins["F0 no-conflict"][i].linesPerPickerHour, 1)} |`));
  if (o.forkOracle) {
    const k = o.forkOracle;
    L.push(`\nfork oracle: ${k.samples} sampled dispatches (${k.seeds} seeds, horizon ${k.horizonSec} s); replay ok ${k.replayOk}/${k.samples}, order ok ${k.orderOk}/${k.samples}; censored candidates ${k.censoredCandidates}`);
    L.push(`  spread best-worst J: mean ${f(k.spreadSec.mean, 1)} s, median ${f(k.spreadSec.median, 1)}, p90 ${f(k.spreadSec.p90, 1)}, max ${f(k.spreadSec.max, 1)}; zero spread ${pct(k.spreadSec.zeroShare)}`);
    L.push(`  F0 regret: mean ${f(k.f0RegretSec.mean, 1)} s, median ${f(k.f0RegretSec.median, 1)}, p90 ${f(k.f0RegretSec.p90, 1)}; F0 best ${pct(k.f0BestShare)}; rank histogram ${JSON.stringify(k.f0RankHist)}`);
    if (k.details) L.push(`  median spread of the parts: focal completion ${f(k.details.compPartSpreadMedian, 1)} s, others' wait ${f(k.details.othersPartSpreadMedian, 1)} s`);
  }
  return L.join("\n");
}

if (require.main === module) {
  if (argv.includes("--analyse-only")) analyse(ROLES.dev.seeds);
  else main();
}
