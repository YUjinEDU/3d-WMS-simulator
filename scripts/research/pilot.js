#!/usr/bin/env node
"use strict";
// Study-1 development pilot (docs/study1/pilot.md). DEVELOPMENT seeds on TRAINING tapes only
// (scripts/research/study1_registry.js); the test partition is refused.
//
// Runs (each paired by seed): every arm and both reference lines in normal mode; every arm in no-conflict mode;
// the fork oracle on DEV seeds (10 sampled dispatches each). Then the analysis:
//   - units are the registered `dev` role: 13 train tape blocks x 3 fresh seeds (scripts/research/study1_registry.js);
//   - per arm: mean paired difference against F0 (lines per picker shift-hour) with the two-stage block bootstrap of
//     scripts/research/analysis.js (blocks, then seeds within block; one index draw shared by every contrast);
//   - the stand-in primary family (Holm, simultaneous max-|t| intervals), variance components of each paired
//     difference (between tape blocks, between seeds within a block) and the blocks x seeds needed for a 2% and a
//     5% effect at 80% power at alpha/3 (Holm's first step) under that block structure;
//   - candidate diversity, per-arm choice statistics, decision-time inference cost;
//   - throughput and WIP by 10-minute bin (warm-up check); secondary endpoints and guardrails;
//   - the no-conflict check: in no-conflict mode every arm's interval against F0 must contain zero.
//
// Every record is read through its provenance manifest (scripts/research/provenance.js). --analyse-only refuses to
// write a summary unless every record it needs is present and verified; the summary lists each record's
// manifest hash.
//
//   node scripts/research/pilot.js [--jobs 12] [--arms F0,M1-L1,...] [--skip-runs] [--skip-fork] [--summary <file>]
//   node scripts/research/pilot.js --analyse-only [--summary <file>]
//
// scripts/research/confirm.js runs the same analysis on the test role (configure() below: role, arms, modes, run
// directory, summary file); docs/study1/decisions-2026-12-19.md item 5.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { runMatrix, codeHash, runFailure, cohortDiff, runSummary } = require("./run_arm");
const { ROLES, TAPE_DAYS, assertRole } = require("./study1_registry");
const prov = require("./provenance");
const A = require("./analysis");
const { mean, sd, quant: q } = A;
let ROLE = "dev";

const REPO = path.resolve(__dirname, "..", "..");
const STUDY = path.join(REPO, "research", "study1");
let RUNS = path.join(STUDY, "out", "pilot");
const FORK = path.join(STUDY, "out", "fork");
const ALL_ARMS = ["F0", "random-tie", "M1-L1", "M1-L2", "M2-L1", "M2-L2", "static", "shuffled", "M3-L1"];
const argv = process.argv;
const arg = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
// --arms restricts the arm set (shuffled needs the donor bank of fit_controls.js, which may be absent).
let ARMS = arg("arms") ? arg("arms").split(",").filter((a) => ALL_ARMS.includes(a)) : ALL_ARMS;
let REF = arg("arms") ? arg("arms").split(",").filter((a) => ["shipped", "frozen-shipped"].includes(a)) : ["shipped", "frozen-shipped"];
let SUMMARY = path.resolve(arg("summary", path.join(STUDY, "pilot_summary.json")));
let MODES = ["normal", "no-conflict"];
let KIND = "study1.pilot", DEVELOPMENT = true;
const jobOf = (arm, mode, seed) => ({ tape: ROLES[ROLE].tape, tapeDays: TAPE_DAYS, hours: 4, warmupMin: 20, pickers: 6, strategy: "RANDOM", role: ROLE, arm, mode, seed, entries: mode === "normal" });
// For confirm.js: the same analysis on another role, arm set, mode set, run directory and summary file.
function configure(o) {
  if (o.role) ROLE = o.role;
  if (o.runs) RUNS = o.runs;
  if (o.arms) ARMS = o.arms;
  if (o.refs) REF = o.refs;
  if (o.modes) MODES = o.modes;
  if (o.summary) SUMMARY = o.summary;
  if (o.kind) KIND = o.kind;
  if (o.development !== undefined) DEVELOPMENT = o.development;
}
const B = 10000;


// Verified record (throws if present but unverified), or null when absent. Records the manifest hash used.
const MANIFESTS = {};
function loadRun(dir, arm, mode, seed) {
  const job = jobOf(arm, mode, seed);
  const f = path.join(dir, `${arm}__${mode}__${ROLES[ROLE].tape}__s${seed}.json`);
  if (!fs.existsSync(f)) return null;
  const v = prov.loadVerified(f, prov.expected(job, { role: ROLE }));
  MANIFESTS[path.relative(REPO, f)] = v.manifestHash;
  return v.rec;
}

async function main() {
  const seeds = ROLES[ROLE].seeds, tape = ROLES[ROLE].tape;
  for (const s of seeds) assertRole(ROLE, s, tape);
  const jobs = Number(arg("jobs", 12));
  if (!argv.includes("--skip-runs")) {
    const list = [];
    for (const arm of [...ARMS, ...REF]) for (const seed of seeds) list.push(jobOf(arm, "normal", seed));
    for (const arm of ARMS) for (const seed of seeds) list.push(jobOf(arm, "no-conflict", seed));
    console.log(`pilot runs: ${JSON.stringify(await runMatrix(list, RUNS, { jobs, role: ROLE }))}`);
  }
  if (!argv.includes("--skip-fork")) {
    const r = spawnSync(process.execPath, [path.join(__dirname, "fork_oracle.js"), "--seeds", `${seeds[0]}-${seeds[seeds.length - 1]}`, "--per-seed", "10", "--jobs", String(jobs), "--out", FORK], { stdio: "inherit" });
    if (r.status) console.error("fork oracle exited with", r.status);
  }
  analyse(seeds);
}

// Paired comparison against F0 of the failure indicator (design 10a item 10): the mean paired difference over
// units with the panel bootstrap (blocks fixed, as item 5), and the units where only the arm or only F0 failed.
// null when some record has no stall probes.
function failurePaired(ra, rb, key, groups, B = 10000) {
  const fa = ra.map(runFailure), fb = rb.map(runFailure);
  if (fa.some((x) => !x) || fb.some((x) => !x)) return null;
  const d = fa.map((x, i) => (x[key] ? 1 : 0) - (fb[i][key] ? 1 : 0));
  const armOnly = d.filter((x) => x === 1).length, f0Only = d.filter((x) => x === -1).length;
  if (d.every((x) => x === 0)) return { mean: 0, lo: 0, hi: 0, armOnly, f0Only };
  const f = A.family(A.bootstrap([d], groups, { B, seed: 777, fixedBlocks: true }))[0];
  return { mean: f.estimate, lo: f.marginal[0], hi: f.marginal[1], armOnly, f0Only };
}

function analyse(seeds) {
  const units = ROLES[ROLE].units;
  const groups = A.groupsOf(units);
  const runs = {};
  for (const mode of MODES) {
    runs[mode] = {};
    for (const arm of mode === "normal" ? [...ARMS, ...REF] : ARMS) runs[mode][arm] = seeds.map((s) => loadRun(RUNS, arm, mode, s));
  }
  const missing = [];
  for (const mode of Object.keys(runs)) for (const arm of Object.keys(runs[mode])) runs[mode][arm].forEach((r, i) => { if (!r) missing.push(`${arm}/${mode}/${seeds[i]}`); });
  if (missing.length) throw new Error(`missing runs: ${missing.join(", ")}`);
  const Y = (mode, arm) => runs[mode][arm].map((r) => r.primary.linesPerPickerShiftHour);
  // Marginal block-bootstrap interval of one contrast (same seed of the index draws for every contrast, so the
  // resampled blocks and seeds are the same draws across contrasts).
  const contrast = (mode, a, b) => {
    const ya = Y(mode, a), yb = Y(mode, b);
    const d = ya.map((x, i) => x - yb[i]);
    const f = A.family(A.bootstrap([d], groups, { B, seed: 777 }))[0];
    const vc = A.varianceComponents(d, groups);
    const [lo, hi] = f.marginal;
    return { mean: f.estimate, sd: sd(d), lo, hi, se: f.se, rel: f.estimate / mean(yb), containsZero: lo <= 0 && hi >= 0, sdBlock: Math.sqrt(vc.sb2), sdWithin: Math.sqrt(vc.sw2), vc, diffs: d.map((x) => +x.toFixed(3)) };
  };
  const f0Mean = mean(Y("normal", "F0"));
  const out = { kind: KIND, version: 2, development: DEVELOPMENT, role: ROLE, units: units.map((u) => ({ seed: u.seed, block: u.blockId, rep: u.rep })), seeds, tape: ROLES[ROLE].tape,
    code: codeHash(), source: prov.sourceHash().hash, f0Mean, f0Sd: sd(Y("normal", "F0")), arms: {}, references: {}, noConflict: {}, contrasts: {} };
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
        // design 10a item 10: failed runs under the frozen rule (kept in the analysis), null = record without probes
        failedRuns: rs.filter((r) => { const x = runFailure(r); return x && x.failed; }).length, unclassifiedRuns: rs.filter((r) => !runFailure(r)).length,
        failedUnits: rs.filter((r) => { const x = runFailure(r); return x && x.failed; }).map((r) => `${r.cfg.tape}/s${r.cfg.seed}`),
        // forced back-offs in the window per run; null while the simulator does not report the counter
        failedEitherRuns: rs.filter((r) => { const x = runFailure(r); return x && x.failedEither; }).length,
        // paired comparison against F0 of the failure indicator, panel bootstrap (blocks fixed, as 10a item 5)
        failedVsF0: arm === "F0" ? null : failurePaired(rs, runs.normal.F0, "failed", groups),
        failedEitherVsF0: arm === "F0" ? null : failurePaired(rs, runs.normal.F0, "failedEither", groups),
        forcedBackoffsPerRun: rs.some((r) => r.secondary.forcedBackoffs && r.secondary.forcedBackoffs.inWindow != null)
          ? mean(rs.map((r) => r.secondary.forcedBackoffs && r.secondary.forcedBackoffs.inWindow).filter((x) => x != null)) : null,
        closureNonZeroRuns: rs.filter((r) => r.secondary.unitLedger.closureEnd !== 0 || r.secondary.unitLedger.closureMaxAbsAtBins !== 0).length,
        waitSecByKind: (() => { const o = {}; for (const r of rs) for (const [k, v] of Object.entries(r.secondary.waitSecByKind || {})) o[k] = (o[k] || 0) + v / rs.length; return o; })(),
      },
    };
    (REF.includes(arm) ? out.references : out.arms)[arm] = row;
  }
  // Guardrails (design sec. 10 and 10a item 9): an arm that changes shorts, replenishment lead time or shipped orders
  // by more than 2% against F0 (either direction, on the point estimate) is flagged. Shorts are judged on the COMMON
  // waves (released by both runs of a unit, same tape index); shorts on the waves only one run released are reported
  // beside them. Replenishment lead time is the Kaplan-Meier median (requests open at the end censored). Each is a
  // paired difference per unit with its panel interval (stratified bootstrap, blocks fixed, as item 5). A flag does
  // not change the Holm decision (v2.3 (b)). The old window counts stay as guardrailsWindowCounts, flagging nothing.
  const g = out.arms.F0.secondary;
  const panelCi = (d) => { const f = A.family(A.bootstrap([d], groups, { B, seed: 781, fixedBlocks: true }))[0]; return [f.marginal[0], f.marginal[1]]; };
  const sumOf = (arm) => runs.normal[arm].map(runSummary);
  const f0Sum = sumOf("F0");
  for (const [arm, row] of [...Object.entries(out.arms), ...Object.entries(out.references)]) {
    const s = row.secondary;
    row.guardrailsWindowCounts = Object.fromEntries(["shorts", "replenishments", "ordersShipped"].map((k) => [k, { rel: (s[k] - g[k]) / g[k] }]));
    if (arm === "F0") { row.guardrails = {}; continue; }
    const coh = runs.normal[arm].map((r, i) => cohortDiff(r, runs.normal.F0[i]));
    const gr = {};
    if (coh.every(Boolean)) {
      const d = coh.map((x) => x.dCommon_short), base = mean(coh.map((x) => x.f0Common_short));
      gr.shortsCommonWaves = { mean: mean(d), ci: panelCi(d), f0: base, rel: base ? mean(d) / base : null };
      const de = coh.map((x) => x.dExtra_short);
      gr.shortsExtraWaves = { mean: mean(de), ci: panelCi(de), note: "reported, not flagged: follows from releasing more or less demand" };
    }
    const sa = sumOf(arm);
    const lead = sa.map((x, i) => (x.replenLeadMedian == null || f0Sum[i].replenLeadMedian == null ? null : x.replenLeadMedian - f0Sum[i].replenLeadMedian));
    if (lead.every((x) => x != null)) {
      const base = mean(f0Sum.map((x) => x.replenLeadMedian));
      gr.replenLeadMedian = { mean: mean(lead), ci: panelCi(lead), f0: base, rel: mean(lead) / base };
    } else gr.replenLeadMedian = { mean: null, note: `KM median undefined in ${lead.filter((x) => x == null).length} unit(s)` };
    const ds = runs.normal[arm].map((r, i) => r.secondary.ordersShipped - runs.normal.F0[i].secondary.ordersShipped);
    gr.ordersShipped = { mean: mean(ds), ci: panelCi(ds), f0: g.ordersShipped, rel: mean(ds) / g.ordersShipped };
    for (const k of ["shortsCommonWaves", "replenLeadMedian", "ordersShipped"]) if (gr[k] && gr[k].rel != null) gr[k].flag = Math.abs(gr[k].rel) > 0.02;
    row.guardrails = gr;
  }
  // Contrasts standing in for the primary family (M3 does not exist yet: M1-L2 and M2-L2 against each other and
  // against F0 give the spread of a predictor-vs-predictor and a predictor-vs-baseline difference).
  const has = (a) => [...ARMS, ...REF].includes(a);
  for (const [a, b] of [["M2-L1", "F0"], ["M1-L1", "F0"], ["M2-L1", "M1-L1"], ["M3-L1", "F0"], ["M3-L1", "M2-L1"], ["M3-L1", "M1-L1"], ["M2-L2", "M2-L1"], ["M2-L2", "M1-L2"], ["M1-L2", "M1-L1"], ["M2-L2", "F0"], ["M1-L2", "F0"], ["random-tie", "F0"], ["M2-L2", "static"], ["M2-L2", "shuffled"]]) {
    if (has(a) && has(b)) out.contrasts[`${a} - ${b}`] = contrast("normal", a, b);
  }
  // Primary family (design sec. 10a item 5, all at L1): M2 - F0, M3 - F0, M3 - M2. Without an M3-L1 run set the old
  // stand-ins (M1-L1 - F0, M2-L1 - M1-L1) are used. Simultaneous max-|t| intervals and Holm, one joint draw.
  const withM3 = has("M3-L1");
  const FAM = (withM3 ? [["M2-L1", "F0"], ["M3-L1", "F0"], ["M3-L1", "M2-L1"]] : [["M2-L1", "F0"], ["M1-L1", "F0"], ["M2-L1", "M1-L1"]]).filter(([a, b]) => has(a) && has(b));
  if (FAM.length) {
    const ds = FAM.map(([a, b]) => Y("normal", a).map((x, i) => x - Y("normal", b)[i]));
    out.family = { note: withM3 ? `the primary family of design 10a item 5 (M2-L1 - F0, M3-L1 - F0, M3-L1 - M2-L1), on ${ROLE} units`
      : "M2-L1 - F0 is primary contrast 1; M1-L1 - F0 and M2-L1 - M1-L1 stand in for M3 - F0 and M3 - M2", alpha: 0.05,
      contrasts: A.family(A.bootstrap(ds, groups, { B, seed: 778 }), { names: FAM.map(([a, b]) => `${a} - ${b}`) }) };
    // Primary analysis of the frozen plan (design sec. 10a): panel estimand, stratified bootstrap (blocks fixed).
    out.family.panel = A.family(A.bootstrap(ds, groups, { B, seed: 780, fixedBlocks: true }), { names: FAM.map(([a, b]) => `${a} - ${b}`) });
    // Warm-up sensitivity: the same family with a 40-minute warm-up, from the 10-minute bins (cumulative picks).
    const y40 = (arm) => runs.normal[arm].map((r) => { const b = r.bins.find((x) => Math.abs(x.t - 2400) < 1e-6), e = r.bins[r.bins.length - 1]; return (e.picked - b.picked) / (r.cfg.pickers * (e.t - b.t) / 3600); });
    const d40 = FAM.map(([a, b]) => y40(a).map((x, i) => x - y40(b)[i]));
    out.family.warmup40 = A.family(A.bootstrap(d40, groups, { B, seed: 779 }), { names: FAM.map(([a, b]) => `${a} - ${b}`) });
    // The same with the primary procedure (panel estimand, blocks fixed): 10a item 3 asks for "the same" analysis.
    out.family.warmup40Panel = A.family(A.bootstrap(d40, groups, { B, seed: 782, fixedBlocks: true }), { names: FAM.map(([a, b]) => `${a} - ${b}`) });
  }
  // Sample size under the block structure: blocks x seeds per block for 80% power at alpha/3 (Holm first step),
  // for the procedure actually used (two-stage bootstrap) and for an ideal t test, at the point estimates of the
  // block and seed variances and at the block variance's upper 80% bound.
  const alpha = 0.05 / 3;
  const chi2 = (p, k) => { const z = A.zq(p); return k * (1 - 2 / (9 * k) + z * Math.sqrt(2 / (9 * k))) ** 3; }; // Wilson-Hilferty
  out.sampleSize = { alpha, power: 0.8, f0Mean, deltas: { "2%": 0.02 * f0Mean, "5%": 0.05 * f0Mean }, testBlocks: ROLES.test.blocks.length, testReps: ROLES.test.reps,
    note: "power of the two-stage block bootstrap test (analysis.powerBootstrap) and of an ideal t test on G-1 df (analysis.power); variance components from the dev panel (13 blocks x 3 seeds)", byContrast: {} };
  for (const [name, c] of Object.entries(out.contrasts)) {
    const { sb2, sw2, msb, msw, dfb, n0 } = c.vc;
    const sb2Hi = Math.max(0, (msb * dfb / chi2(0.2, dfb) - msw) / n0); // upper 80% bound of the block variance
    const row = { sdBlock: Math.sqrt(sb2), sdWithin: Math.sqrt(sw2), sdBlockUpper80: Math.sqrt(sb2Hi) };
    for (const [lab, delta] of Object.entries(out.sampleSize.deltas)) {
      const G = ROLES.test.blocks.length;
      const per = (s2, fn) => A.seedsPerBlock({ sb2: s2, sw2, delta, G, alpha, fn });
      row[lab] = {
        seedsPerTestBlock: per(sb2, A.powerBootstrap), seedsPerTestBlockIdealT: per(sb2, A.power), seedsPerTestBlockAtSbUpper: per(sb2Hi, A.powerBootstrap),
        powerAtRegistered: A.powerBootstrap({ sb2, sw2, delta, G, n: ROLES.test.reps, alpha }),
        powerAtRegisteredSbUpper: A.powerBootstrap({ sb2: sb2Hi, sw2, delta, G, n: ROLES.test.reps, alpha }),
        seedsPerTestBlockPanel: (() => { for (let n = 1; n <= 400; n++) if (A.powerPanel({ sw2, delta, G, n, alpha }) >= 0.8) return n; return null; })(),
        powerPanelAtRegistered: A.powerPanel({ sw2, delta, G, n: ROLES.test.reps, alpha }),
        blocksNeededAt20Seeds: (() => { for (let g = 2; g <= 200; g++) if (A.powerBootstrap({ sb2, sw2, delta, G: g, n: 20, alpha }) >= 0.8) return g; return null; })(),
      };
    }
    out.sampleSize.byContrast[name] = row;
  }
  // No-conflict control (not run by confirm.js: decisions-2026-12-19.md item 4, reported from the dev pilot).
  if (!MODES.includes("no-conflict")) out.noConflict = null;
  else {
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
  for (const arm of ARMS.filter((a) => a !== "F0")) out.noConflict.arms[arm] = (({ diffs, vc, ...c }) => c)(contrast("no-conflict", arm, "F0"));
  out.noConflict.pass = out.noConflict.pickerByPickerWaitSecMax === 0 && Object.values(out.noConflict.arms).every((c) => c.containsZero);
  out.noConflict.failing = Object.entries(out.noConflict.arms).filter(([, c]) => !c.containsZero).map(([a]) => a);
  }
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
  const M2 = has("M2-L1") ? "M2-L1" : "M2-L2";
  out.bins = { F0: binsOf(runs.normal.F0), [M2]: binsOf(runs.normal[M2]), ...(runs["no-conflict"] ? { "F0 no-conflict": binsOf(runs["no-conflict"].F0) } : {}) };
  // Fork oracle: not part of this summary. fork_oracle.js does not go through runMatrix and writes no provenance
  // manifests, so its files cannot be verified, and every input of this summary must be.
  out.forkOracle = null;
  out.forkOracleNote = `omitted: fork oracle records (${path.relative(REPO, FORK)}) carry no provenance manifest`;
  // Every record used was verified when read (loadRun throws otherwise, and a missing one is refused above), so the
  // summary may be written; it lists the manifest hash of every record it was computed from.
  out.manifests = { count: Object.keys(MANIFESTS).length, combined: require("node:crypto").createHash("sha256").update(prov.canon(MANIFESTS)).digest("hex").slice(0, 20), files: MANIFESTS };
  fs.writeFileSync(SUMMARY, JSON.stringify(out, null, 1));
  console.log(report(out));
  console.log(`\nwrote ${path.relative(REPO, SUMMARY)} from ${out.manifests.count} verified records (combined manifest ${out.manifests.combined})`);
}

function report(o) {
  const f = (x, d = 2) => (x === null || x === undefined || Number.isNaN(x) ? "n/a" : x.toFixed(d));
  const pct = (x) => (x * 100).toFixed(1) + "%";
  const L = [];
  L.push(`F0 mean ${f(o.f0Mean)} lines per picker shift-hour (sd across seeds ${f(o.f0Sd)}), ${o.seeds.length} ${o.role} seeds on ${new Set(o.units.map((u) => u.block)).size} ${o.tape} blocks`);
  L.push("\n| Arm | Mean | vs F0 | 95% CI | sd of diff | rel. | not cand. 0 | strictly longer | added m/dispatch | infer median / p95 / max ms |");
  L.push("|---|---|---|---|---|---|---|---|---|---|");
  for (const [arm, r] of [...Object.entries(o.arms), ...Object.entries(o.references)]) {
    const c = r.vsF0;
    L.push(`| ${arm} | ${f(r.mean)} | ${c ? f(c.mean) : "-"} | ${c ? `[${f(c.lo)}, ${f(c.hi)}]` : "-"} | ${c ? f(c.sd) : "-"} | ${c ? pct(c.rel) : "-"} | ` +
      `${r.choice ? pct(r.choice.notCandidate0) : "-"} | ${r.choice ? pct(r.choice.strictlyLonger) : "-"} | ${r.choice ? f(r.choice.addedMPerDispatch) : "-"} | ` +
      `${r.inferMs ? `${f(r.inferMs.median)} / ${f(r.inferMs.p95)} / ${f(r.inferMs.max)}` : "-"} |`);
  }
  L.push(`\n| Contrast | mean | 95% block-bootstrap CI | sd of diff | sd between blocks (upper 80%) | sd within block | seeds per test block, 2% (ideal t; at sd upper) | power at ${o.sampleSize.testBlocks} x ${o.sampleSize.testReps}, 2% | seeds per test block, 5% (ideal t; at sd upper) | power, 5% | blocks needed at 20 seeds, 2% / 5% |`);
  L.push("|---|---|---|---|---|---|---|---|---|---|---|");
  for (const [k, c] of Object.entries(o.contrasts)) {
    const s = o.sampleSize.byContrast[k];
    const n = (x) => (x === null ? ">400" : String(x));
    L.push(`| ${k} | ${f(c.mean)} | [${f(c.lo)}, ${f(c.hi)}] | ${f(c.sd)} | ${f(s.sdBlock)} (${f(s.sdBlockUpper80)}) | ${f(s.sdWithin)} | ${n(s["2%"].seedsPerTestBlock)} (${n(s["2%"].seedsPerTestBlockIdealT)}; ${n(s["2%"].seedsPerTestBlockAtSbUpper)}) | ${f(s["2%"].powerAtRegistered)} | ${n(s["5%"].seedsPerTestBlock)} (${n(s["5%"].seedsPerTestBlockIdealT)}; ${n(s["5%"].seedsPerTestBlockAtSbUpper)}) | ${f(s["5%"].powerAtRegistered)} | ${n(s["2%"].blocksNeededAt20Seeds)} / ${n(s["5%"].blocksNeededAt20Seeds)} |`);
  }
  if (o.family) {
    L.push(`\nprimary family (${o.family.note}): simultaneous 95% intervals (max-|t|, two-stage block bootstrap) and Holm`);
    L.push("| Contrast | estimate | simultaneous 95% | marginal 95% | p | Holm p | reject |");
    L.push("|---|---|---|---|---|---|---|");
    for (const c of o.family.contrasts) L.push(`| ${c.name} | ${f(c.estimate)} | [${f(c.simultaneous[0])}, ${f(c.simultaneous[1])}] | [${f(c.marginal[0])}, ${f(c.marginal[1])}] | ${f(c.p, 4)} | ${f(c.pHolm, 4)} | ${c.reject} |`);
    L.push("primary (panel estimand, stratified bootstrap, blocks fixed): " + o.family.panel.map((c) => `${c.name} ${f(c.estimate)} [${f(c.simultaneous[0])}, ${f(c.simultaneous[1])}] Holm p ${f(c.pHolm, 4)}`).join("; "));
    L.push("panel power: " + Object.entries(o.sampleSize.byContrast).filter(([k]) => o.family.contrasts.some((c) => c.name === k)).map(([k, s]) => `${k}: seeds/block for 2% ${s["2%"].seedsPerTestBlockPanel}, power at ${o.sampleSize.testBlocks} x ${o.sampleSize.testReps} ${f(s["2%"].powerPanelAtRegistered, 3)}`).join("; "));
    if (o.family.warmup40Panel) L.push("warm-up 40 min (sensitivity, panel): " + o.family.warmup40Panel.map((c) => `${c.name} ${f(c.estimate)} [${f(c.simultaneous[0])}, ${f(c.simultaneous[1])}] Holm p ${f(c.pHolm, 4)}`).join("; "));
    L.push("warm-up 40 min (sensitivity, two-stage): " + o.family.warmup40.map((c) => `${c.name} ${f(c.estimate)} [${f(c.simultaneous[0])}, ${f(c.simultaneous[1])}]`).join("; "));
  }
  if (o.noConflict) {
  L.push(`\nno-conflict: F0 mean ${f(o.noConflict.f0Mean)}; max picker-by-picker wait in any run ${f(o.noConflict.pickerByPickerWaitSecMax, 1)} s (shared aisle-mouth refuge waits excluded, residual picker-on-picker: max ${f(o.noConflict.refugeWaitSec.max, 1)} s, mean ${f(o.noConflict.refugeWaitSec.meanPerRun, 1)} s per run); check ${o.noConflict.pass ? "PASS" : "FAIL (" + o.noConflict.failing.join(", ") + ")"}`);
  L.push("| Arm (no-conflict) | vs F0 | 95% CI | sd |");
  L.push("|---|---|---|---|");
  for (const [arm, c] of Object.entries(o.noConflict.arms)) L.push(`| ${arm} | ${f(c.mean)} | [${f(c.lo)}, ${f(c.hi)}] | ${f(c.sd)} |`);
  }
  const d = o.diversity;
  L.push(`\ncandidate diversity (F0, ${d.dispatches} dispatches after warm-up): one candidate ${pct(d.oneCandidate)}, ties only ${pct(d.tiesOnly)}, strictly longer options ${pct(d.strictlyLongerOptions)}; mean ${f(d.meanCandidates)} candidates, ${f(d.meanShortest)} tied shortest`);
  L.push("\n| Arm | wait s | picker-by-picker s | forklift s | trip mean s | trip p95 s | shorts | replen. | shipped | WIP start | WIP end | liveness | failed runs (watch / either) | failed minus F0 (arm only / F0 only) | forced back-offs / run | guardrail flags |");
  L.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const [arm, r] of [...Object.entries(o.arms), ...Object.entries(o.references)]) {
    const s = r.secondary;
    const flags = Object.entries(r.guardrails || {}).filter(([, v]) => v.flag).map(([k, v]) => `${k} ${pct(v.rel)}${v.ci ? ` [${f(v.ci[0], 1)}, ${f(v.ci[1], 1)}]` : ""}`).join(", ") || "none";
    L.push(`| ${arm} | ${f(s.waitTotalSec, 0)} | ${f(s.waitPickerByPickerSec, 0)} | ${f(s.waitForkliftSec, 0)} | ${f(s.tripMean, 0)} | ${f(s.tripP95, 0)} | ${f(s.shorts, 1)} | ${f(s.replenishments, 1)} | ${f(s.ordersShipped, 1)} | ${f(s.wipStart, 1)} | ${f(s.wipEnd, 1)} | ${s.livenessFindings} | ${s.failedRuns == null ? "-" : s.failedRuns} / ${s.failedEitherRuns == null ? "-" : s.failedEitherRuns}${s.unclassifiedRuns ? ` (+${s.unclassifiedRuns} without probes)` : ""} | ${s.failedVsF0 ? `${f(s.failedVsF0.mean, 3)} [${f(s.failedVsF0.lo, 3)}, ${f(s.failedVsF0.hi, 3)}] (${s.failedVsF0.armOnly} / ${s.failedVsF0.f0Only})` : "-"} | ${s.forcedBackoffsPerRun == null ? "null" : f(s.forcedBackoffsPerRun, 1)} | ${flags} |`);
  }
  const m2 = Object.keys(o.bins).find((k) => k.startsWith("M2"));
  const nc = o.bins["F0 no-conflict"];
  L.push(`\n| bin end (min) | F0 lines/picker-h | sd | F0 WIP | ${m2} lines/picker-h | no-conflict F0 |`);
  L.push("|---|---|---|---|---|---|");
  o.bins.F0.forEach((b, i) => L.push(`| ${f(b.tEnd / 60, 0)} | ${f(b.linesPerPickerHour, 1)} | ${f(b.sd, 1)} | ${f(b.wipLines, 1)} | ${f(o.bins[m2][i].linesPerPickerHour, 1)} | ${nc ? f(nc[i].linesPerPickerHour, 1) : "-"} |`));
  if (o.forkOracle) {
    const k = o.forkOracle;
    L.push(`\nfork oracle: ${k.samples} sampled dispatches (${k.seeds} seeds, horizon ${k.horizonSec} s); replay ok ${k.replayOk}/${k.samples}, order ok ${k.orderOk}/${k.samples}; censored candidates ${k.censoredCandidates}`);
    L.push(`  spread best-worst J: mean ${f(k.spreadSec.mean, 1)} s, median ${f(k.spreadSec.median, 1)}, p90 ${f(k.spreadSec.p90, 1)}, max ${f(k.spreadSec.max, 1)}; zero spread ${pct(k.spreadSec.zeroShare)}`);
    L.push(`  F0 regret: mean ${f(k.f0RegretSec.mean, 1)} s, median ${f(k.f0RegretSec.median, 1)}, p90 ${f(k.f0RegretSec.p90, 1)}; F0 best ${pct(k.f0BestShare)}; rank histogram ${JSON.stringify(k.f0RankHist)}`);
    if (k.details) L.push(`  median spread of the parts: focal completion ${f(k.details.compPartSpreadMedian, 1)} s, others' wait ${f(k.details.othersPartSpreadMedian, 1)} s`);
  }
  return L.join("\n");
}

module.exports = { failurePaired, report, configure, analyse, jobOf };

if (require.main === module) {
  if (argv.includes("--analyse-only")) analyse(ROLES[ROLE].seeds);
  else main();
}
