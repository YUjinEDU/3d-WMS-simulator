#!/usr/bin/env node
"use strict";
// Fits the inputs of the study-1 controls from F0 runs on the FIT seeds and TRAINING tapes
// (scripts/research/study1_registry.js), never on tuning, development or test runs (docs/study1-harness2c.md
// sec. 4 and 5):
//   static        research/study1/static_table.json: entry wait by aisle and time-of-shift bin (30 min, by the
//                 attempt's wantT). Estimator: Kaplan-Meier restricted mean wait up to TAU_SEC per cell, over every
//                 entry attempt of the log_entries `entry` records: an attempt that entered is an event at its
//                 `waited` seconds; one that gave up (resequenced, ...) or was still waiting at the end of the run is
//                 right-censored at its `waited` seconds. (Giving up is informative censoring: a picker gives up
//                 because the wait is long, so the estimate is biased low for those cells; it is no longer dropped,
//                 and the uncensored-only mean of the first version is kept in the table for comparison.) A cell with
//                 fewer than MIN_N attempts uses the bin's all-aisle value (cellN marks it).
//   context-only  byOpen layer of the same table: the same estimator by (aisle, open trips at the dispatch of the
//                 attempt's trip, bin); open = L2 peers without `ended` at that dispatch, capped at roster - 1. A cell
//                 with fewer than MIN_N attempts is null (the arm falls back to the static cell).
//   shuffled      research/study1/out/donor_bank.json (version 2): the L2 observation's peers at every F0 dispatch,
//                 with run id, staffed roster, tape start, open trips, issued-plan count; plus tapeStartOf for every
//                 registered development run id and the wave ids each fit run released (wavesOf).
//
//   node scripts/research/fit_controls.js [--jobs 12]                     fit (20 F0 runs)
//   node scripts/research/fit_controls.js --evaluate [--seeds 1001-1020] [--arms F0,M2-L2,static,shuffled,context-only]
//        [--mode normal|no-conflict] [--jobs 12] [--out research/study1/out/controls2c]
//        runs the arms on development seeds through armRunner (below) and writes control_summary.json
const fs = require("node:fs");
const path = require("node:path");
const { fork } = require("node:child_process");
const crypto = require("node:crypto");

const REPO = path.resolve(__dirname, "..", "..");
const STUDY = path.join(REPO, "research", "study1");
const OUT = path.join(STUDY, "out", "fit");
const BIN_SEC = 1800;
const MIN_N = 5;
const TAU_SEC = 1800;
const HOURS = 4;
const ROSTER = 6;

const argv = process.argv;
const arg = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const flag = (n) => argv.includes("--" + n);
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const fileHash = (f) => (fs.existsSync(f) ? crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex").slice(0, 16) : null);
function seedList(s) {
  const out = [];
  for (const part of String(s).split(",")) { const m = /^(\d+)-(\d+)$/.exec(part); if (m) for (let k = +m[1]; k <= +m[2]; k++) out.push(k); else out.push(+part); }
  return out;
}

// ------------------------------------------------------------------------------------------------ estimator
// Kaplan-Meier restricted mean up to tau. obs: [[time, isEvent]]. Events at a time are taken before censorings at
// the same time (the usual convention). Returns { rmst, n, events }.
function kmRestrictedMean(obs, tau = TAU_SEC) {
  const s = obs.slice().sort((a, b) => a[0] - b[0] || (b[1] ? 1 : 0) - (a[1] ? 1 : 0));
  let atRisk = s.length, S = 1, last = 0, area = 0, events = 0;
  for (let i = 0; i < s.length;) {
    const t = Math.min(s[i][0], tau);
    let d = 0, c = 0;
    const t0 = s[i][0];
    while (i < s.length && s[i][0] === t0) { if (s[i][1]) d++; else c++; i++; }
    if (t0 >= tau) break;
    area += S * (t - last); last = t;
    if (d) { S *= 1 - d / atRisk; events += d; }
    atRisk -= d + c;
  }
  area += S * (tau - last);
  return { rmst: area, n: obs.length, events };
}

// ------------------------------------------------------------------------------------------------ fit runs
function child(seed) {
  const { runArm } = require("./run_arm");
  const { observe } = require("../../src/core/sim/planning/observe");
  const { ROLES, TAPE_DAYS } = require("./study1_registry");
  const entries = [];
  const bank = [];
  const dispatchOpen = new Map(); // picker -> [[t, open]]
  const runId = `${ROLES.fit.tape}:${seed}`;
  let simRef = null;
  const { rec } = runArm({ arm: "F0", seed, tape: ROLES.fit.tape, tapeDays: TAPE_DAYS, hours: HOURS, warmupMin: 20, pickers: ROSTER, dispatchLog: false }, {
    // status: 0 entered (event), 1 gave up (censored), 2 still waiting at the end of the run (censored)
    emit: (r) => { if (r.type === "entry" && r.aisle) entries.push([r.aisle, r.wantT, r.waited, r.gaveUp ? 1 : r.censored ? 2 : 0, r.picker]); },
    afterBuild: (sim) => {
      simRef = sim;
      const pol = sim.dispatchPolicy;
      // Same policy (F0 chooses 0), plus a research record of the L2 observation at each dispatch.
      sim.dispatchPolicy = Object.freeze({ ...pol, choose: (input) => {
        const o = observe(sim, "L2", input.picker.id);
        const open = o.peers.filter((p) => !p.ended).length;
        bank.push({ runId, roster: ROSTER, open, planned: o.peers.length + 1, now: o.now, walkSpeed: o.walkSpeed, peers: o.peers });
        if (!dispatchOpen.has(input.picker.id)) dispatchOpen.set(input.picker.id, []);
        dispatchOpen.get(input.picker.id).push([o.now, open]);
        return pol.choose(input);
      } });
    },
  });
  // open trips at the dispatch of the trip an entry attempt belongs to: the picker's latest dispatch at or before wantT
  const openAt = (picker, t) => { let o = null; for (const [td, op] of dispatchOpen.get(picker) || []) { if (td <= t + 1e-9) o = op; else break; } return o; };
  const tapeStart = rec.tape.days[0];
  for (const b of bank) b.tapeStart = tapeStart;
  const waves = simRef.waves.slice(0, simRef.waveCursor).map((w) => String(w[0]));
  fs.writeFileSync(path.join(OUT, `fit_s${seed}.json`), JSON.stringify({ seed, runId, tapeStart, waves, primary: rec.primary,
    entries: entries.map((e) => [e[0], e[1], e[2], e[3], openAt(e[4], e[1])]), bank }));
}

function fit() {
  const { ROLES, TAPE_DAYS } = require("./study1_registry");
  const files = ROLES.fit.seeds.map((s) => readJson(path.join(OUT, `fit_s${s}.json`)));
  const nBins = Math.ceil(HOURS * 3600 / BIN_SEC);
  const maxOpen = ROSTER - 1;
  const cells = new Map(), binObs = Array.from({ length: nBins }, () => []), openCells = new Map();
  const binCounts = Array.from({ length: nBins }, () => ({ attempts: 0, entered: 0, gaveUp: 0, censoredEnd: 0 }));
  const oldSum = new Map(); // uncensored-only (entered or gave up), the first version's estimator, for comparison
  for (const f of files) for (const [aisle, wantT, waited, status, open] of f.entries) {
    const b = Math.min(nBins - 1, Math.floor(wantT / BIN_SEC));
    const o = [waited, status === 0];
    if (!cells.has(aisle)) cells.set(aisle, Array.from({ length: nBins }, () => []));
    cells.get(aisle)[b].push(o);
    binObs[b].push(o);
    const bc = binCounts[b]; bc.attempts++; bc[["entered", "gaveUp", "censoredEnd"][status]]++;
    if (status !== 2) { const k = aisle + "|" + b; const x = oldSum.get(k) || [0, 0]; x[0]++; x[1] += waited; oldSum.set(k, x); }
    if (open !== null) {
      const k = Math.min(open, maxOpen);
      if (!openCells.has(aisle)) openCells.set(aisle, Array.from({ length: maxOpen + 1 }, () => Array.from({ length: nBins }, () => [])));
      openCells.get(aisle)[k][b].push(o);
    }
  }
  const fallback = binObs.map((obs) => (obs.length ? kmRestrictedMean(obs).rmst : 0));
  const aisles = {}, cellN = {}, cellEvents = {}, uncensoredMean = {};
  let fallbackCells = 0, totalCells = 0;
  const coverage = Array.from({ length: nBins }, () => ({ cells: 0, cellsOk: 0 }));
  for (const [a, bins] of [...cells].sort()) {
    aisles[a] = bins.map((obs, b) => { totalCells++; coverage[b].cells++; if (obs.length >= MIN_N) { coverage[b].cellsOk++; return +kmRestrictedMean(obs).rmst.toFixed(3); } fallbackCells++; return fallback[b]; });
    cellN[a] = bins.map((obs) => obs.length);
    cellEvents[a] = bins.map((obs) => obs.filter((o) => o[1]).length);
    uncensoredMean[a] = bins.map((_, b) => { const x = oldSum.get(a + "|" + b); return x && x[0] >= MIN_N ? +(x[1] / x[0]).toFixed(3) : null; });
  }
  const byOpenAisles = {};
  let openOk = 0, openTotal = 0;
  for (const [a, ks] of [...openCells].sort()) byOpenAisles[a] = ks.map((bins) => bins.map((obs) => { openTotal++; if (obs.length >= MIN_N) { openOk++; return +kmRestrictedMean(obs).rmst.toFixed(3); } return null; }));
  const table = { kind: "study1.static", version: 2, estimator: `Kaplan-Meier restricted mean up to ${TAU_SEC} s; entered = event, gave up or still waiting at run end = censored`,
    binSec: BIN_SEC, minN: MIN_N, tauSec: TAU_SEC,
    fittedOn: { arm: "F0", tape: ROLES.fit.tape, seeds: ROLES.fit.seeds, hours: HOURS, roster: ROSTER },
    entries: files.reduce((n, f) => n + f.entries.length, 0), binCounts, fallbackCells, totalCells, coverageByBin: coverage, fallback, aisles, cellN, cellEvents, uncensoredMean,
    byOpen: { roster: ROSTER, maxOpen, cellsOk: openOk, cells: openTotal, aisles: byOpenAisles } };
  fs.writeFileSync(path.join(STUDY, "static_table.json"), JSON.stringify(table, null, 1));
  // donor bank
  const { buildTapes } = require("./wave_tapes");
  const tapes = buildTapes(require("../../data/waves.json"));
  const tapeStartOf = {};
  for (const role of ["fit", "dev", "tune"]) for (const s of ROLES[role].seeds) tapeStartOf[`${ROLES[role].tape}:${s}`] = tapes.pick(ROLES[role].tape, s, TAPE_DAYS).days[0];
  const bank = { kind: "study1.donorBank", version: 2, fittedOn: table.fittedOn, tapeStartOf, wavesOf: Object.fromEntries(files.map((f) => [f.runId, f.waves])), entries: files.flatMap((f) => f.bank) };
  const bankJson = JSON.stringify(bank);
  fs.writeFileSync(path.join(STUDY, "out", "donor_bank.json"), bankJson);
  const hist = {};
  for (const e of bank.entries) hist[e.open] = (hist[e.open] || 0) + 1;
  const summary = {
    kind: "study1.fitControls", version: 2, staticTableSha: fileHash(path.join(STUDY, "static_table.json")), bankSha: crypto.createHash("sha256").update(bankJson).digest("hex").slice(0, 16),
    entries: table.entries, binCounts, coverageByBin: coverage.map((c, b) => ({ bin: b, cells: c.cells, cellsOk: c.cellsOk, share: c.cells ? c.cellsOk / c.cells : null })),
    fallbackCells, totalCells, byOpenCellsOk: openOk, byOpenCells: openTotal, binValuesKM: fallback,
    binValuesUncensoredOnly: binObs.map((obs) => { const u = obs.filter((o) => o[1]); return u.length ? u.reduce((s, o) => s + o[0], 0) / u.length : null; }),
    bank: { entries: bank.entries.length, runs: files.length, openHist: hist, tapeStarts: [...new Set(files.map((f) => f.tapeStart))].length },
    f0FitThroughput: files.map((f) => +f.primary.linesPerPickerShiftHour.toFixed(2)),
  };
  fs.writeFileSync(path.join(STUDY, "fit_controls_summary.json"), JSON.stringify(summary, null, 1));
  console.log(JSON.stringify(summary, null, 1));
}

// ------------------------------------------------------------------------------------------------ arm runner
// One run of an arm on a development seed, with every control input the arm needs (roster, tape start, the fitted
// table and bank, the M2-L2 tuning for shuffled), installed through run_arm's afterBuild hook in place of F0. The
// run record is run_arm's; the arm's own decision records are returned with it.
function armRunner(job) {
  const { runArm } = require("./run_arm");
  const { makeArm } = require("../../src/core/sim/planning/studyArms");
  const { tallyOf, reconcile } = require("./no_conflict");
  const { TAPE_DAYS } = require("./study1_registry");
  const tuned = readJson(path.join(STUDY, "tuned.json"));
  const key = job.arm === "shuffled" ? "M2-L2" : job.arm;
  const tuning = tuned.selected && tuned.selected[key] ? { [key.slice(0, 2)]: tuned.selected[key] } : {};
  const runId = `${job.tape}:${job.seed}`;
  const decisions = [];
  let simRef = null, tallyWarm = null;
  const warmStep = Math.round(20 * 60 / 0.25);
  const { rec, sim } = runArm({ arm: "F0", seed: job.seed, tape: job.tape, tapeDays: TAPE_DAYS, hours: HOURS, warmupMin: 20, pickers: ROSTER, mode: job.mode, entries: false }, {
    afterBuild: (s) => {
      simRef = s;
      if (job.arm === "F0") return;
      const opts = { params: s.config, tuning, runId, roster: ROSTER, onDecision: (d) => decisions.push(d) };
      if (job.arm === "static" || job.arm === "context-only") opts.staticTable = readJson(path.join(STUDY, "static_table.json"));
      if (job.arm === "shuffled") opts.donorBank = job.bank;
      s.dispatchPolicy = makeArm(job.arm, opts);
    },
    afterTick: (s, i) => { if (i === warmStep && tallyOf(s)) tallyWarm = JSON.parse(JSON.stringify(tallyOf(s))); },
  });
  const t = tallyOf(sim);
  const win = (k) => t[k] - (tallyWarm ? tallyWarm[k] : 0);
  return {
    arm: job.arm, mode: job.mode, seed: job.seed, runId, policy: sim.dispatchPolicy.name, primary: rec.primary, secondary: { shorts: rec.secondary.shorts, replenishments: rec.secondary.replenishments, ordersShipped: rec.secondary.ordersShipped, liveness: rec.secondary.liveness.findings.length, maxStuckSec: rec.secondary.liveness.maxStuckSec },
    tapeStart: rec.tape.days[0], waves: simRef.waves.slice(0, simRef.waveCursor).map((w) => String(w[0])),
    trips: [...sim.issuedPlans.entries()].map(([pid, l]) => [pid, l.map((e) => e.plan.tripKey)]),
    tally: t ? { window: Object.fromEntries(["pickerBlockedByPickerAll", "pickerByPickerEvents", "reasonNamesOtherPicker", "pickerBackoff", "forkliftBlockedByPicker", "pickerBlockedByForklift", "pickerOther"].map((k) => [k, win(k)])),
      whole: { pickerBlockedByPickerAll: t.pickerBlockedByPickerAll, reasonNamesOtherPicker: t.reasonNamesOtherPicker, firstPickerByPicker: t.firstPickerByPicker },
      reconcile: reconcile(sim, t) } : null,
    decisions: decisions.map((d) => ({ t: d.t, nCand: d.nCand, choice: d.choice, addedM: d.addedM, inferMs: d.inferMs, donor: d.donor, lookups: d.lookups })),
    code: require("./run_arm").codeHash(),
  };
}

async function pool(jobs, nJobs, outDir, extra = {}) {
  fs.mkdirSync(outDir, { recursive: true });
  let failed = 0;
  const queue = jobs.slice();
  await new Promise((resolve) => {
    let running = 0;
    const next = () => {
      if (!queue.length) { if (!running) resolve(); return; }
      const j = queue.shift(); running++;
      const out = path.join(outDir, `${j.arm}__${j.mode}__s${j.seed}.json`);
      const c = fork(__filename, ["--child-eval", JSON.stringify({ ...extra, ...j, out })], { stdio: ["ignore", "ignore", "inherit", "ipc"] });
      c.on("exit", (code) => { running--; if (code) { failed++; console.error("FAILED", JSON.stringify(j)); } next(); });
    };
    for (let i = 0; i < Math.min(nJobs, queue.length); i++) next();
  });
  return failed;
}

// ------------------------------------------------------------------------------------------------ analysis
function lcg(seed) { let s = seed >>> 0 || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const sdv = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
const quant = (a, p) => { const s = a.slice().sort((x, y) => x - y); const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
// t quantile, two-sided 90% (0.95), for small df (table; df >= 30 uses 1.697 .. 1.645)
const T95 = { 1: 6.314, 2: 2.92, 3: 2.353, 4: 2.132, 5: 2.015, 6: 1.943, 7: 1.895, 8: 1.86, 9: 1.833, 10: 1.812, 11: 1.796, 12: 1.782, 13: 1.771, 14: 1.761, 15: 1.753, 16: 1.746, 17: 1.74, 18: 1.734, 19: 1.729, 20: 1.725 };
function pairedStats(diffs, idx) {
  const ms = idx.map((ix) => mean(ix.map((i) => diffs[i])));
  const m = mean(diffs), s = sdv(diffs), se = s / Math.sqrt(diffs.length), tq = T95[diffs.length - 1] || 1.697;
  return { mean: m, sd: s, boot90: [quant(ms, 0.05), quant(ms, 0.95)], boot95: [quant(ms, 0.025), quant(ms, 0.975)], t90: [m - tq * se, m + tq * se], diffs: diffs.map((x) => +x.toFixed(3)) };
}

function analyse(outDir, arms, seeds, mode, bank) {
  const load = (arm, s) => readJson(path.join(outDir, `${arm}__${mode}__s${s}.json`));
  const runs = Object.fromEntries(arms.map((a) => [a, seeds.map((s) => load(a, s))]));
  const rnd = lcg(777);
  const idx = Array.from({ length: 10000 }, () => seeds.map(() => Math.floor(rnd() * seeds.length)));
  const Y = (a) => runs[a].map((r) => r.primary.linesPerPickerShiftHour);
  const f0 = Y("F0");
  const out = { kind: "study1.controls2c", mode, seeds, f0Mean: mean(f0), arms: {} };
  for (const a of arms) {
    const row = { mean: mean(Y(a)), policy: [...new Set(runs[a].map((r) => r.policy))], liveness: runs[a].reduce((n, r) => n + r.secondary.liveness, 0) };
    if (a !== "F0") row.vsF0 = pairedStats(Y(a).map((y, i) => y - f0[i]), idx);
    const dec = runs[a].flatMap((r) => r.decisions.filter((d) => d.t >= 1200).map((d) => ({ ...d, run: r })));
    if (dec.length) row.choice = { dispatches: dec.length, notCandidate0: dec.filter((d) => d.choice !== 0).length / dec.length, strictlyLonger: dec.filter((d) => d.addedM > 1e-6).length / dec.length, addedMPerDispatch: mean(dec.map((d) => d.addedM)) };
    if (a === "shuffled") {
      const lv = {}; for (const d of dec) lv[d.donor.level] = (lv[d.donor.level] || 0) + 1;
      const wavesOf = bank.wavesOf || {};
      const overlap = dec.map((d) => { const dw = new Set(wavesOf[d.donor.runId] || []); const tw = d.run.waves; return tw.filter((w) => dw.has(w)).length / tw.length; });
      row.donors = {
        decisions: dec.length, matchLevelShare: Object.fromEntries(Object.entries(lv).map(([k, v]) => [k, v / dec.length])),
        fallbackShare: 1 - (lv.exact || 0) / dec.length, rosterEnforced: dec.every((d) => d.donor.rosterEnforced), tapeDisjointEnforced: dec.every((d) => d.donor.tapeDisjointEnforced),
        sameTapeStart: dec.filter((d) => d.donor.tapeStart === d.run.tapeStart).length, distinctDonorRuns: new Set(dec.map((d) => d.donor.runId)).size,
        distinctDonorTapeStarts: new Set(dec.map((d) => d.donor.tapeStart)).size,
        releasedWaveOverlap: { mean: mean(overlap), anyShare: overlap.filter((x) => x > 0).length / overlap.length },
        timeOfShiftGapSec: { mean: mean(dec.map((d) => Math.abs(d.donor.now - d.t))), median: quant(dec.map((d) => Math.abs(d.donor.now - d.t)), 0.5) },
        openGap: { mean: mean(dec.map((d) => Math.abs(d.donor.open - d.donor.targetOpen))) },
        targetOpenHist: dec.reduce((h, d) => { h[d.donor.targetOpen] = (h[d.donor.targetOpen] || 0) + 1; return h; }, {}),
        log: dec.slice(0, 0),
      };
    }
    if (a === "static" || a === "context-only") {
      const byBin = {};
      for (const d of dec) for (const [b, v] of Object.entries(d.lookups || {})) { const r = byBin[b] || (byBin[b] = v.map(() => 0)); v.forEach((x, i) => { r[i] += x; }); }
      row.lookupsByArrivalBin = Object.fromEntries(Object.entries(byBin).map(([b, v]) => [b, a === "static"
        ? { lookups: v[0], fallback: v[1], fallbackShare: v[1] / v[0] }
        : { lookups: v[0], openCell: v[1], staticCell: v[2], binFallback: v[3], openCellShare: v[1] / v[0], binFallbackShare: v[3] / v[0] }]));
    }
    if (mode === "no-conflict") {
      const T = runs[a].map((r) => r.tally);
      row.tally = { maxPickerByPickerAll: Math.max(...T.map((x) => x.whole.pickerBlockedByPickerAll)), maxReasonNamesOtherPicker: Math.max(...T.map((x) => x.whole.reasonNamesOtherPicker)),
        maxWaitUnseen: Math.max(...T.map((x) => Math.abs(x.reconcile.waitUnseen))), maxMotionUnseen: Math.max(...T.map((x) => Math.abs(x.reconcile.motionUnseen))),
        meanForkliftBlockedByPicker: mean(T.map((x) => x.window.forkliftBlockedByPicker)), meanPickerBlockedByForklift: mean(T.map((x) => x.window.pickerBlockedByForklift)),
        meanPickerBackoff: mean(T.map((x) => x.window.pickerBackoff)) };
    }
    if (a !== "F0") {
      // Identity of the released work: share of (picker, trip key) pairs this arm shares with F0 on the same seed.
      row.tripsSharedWithF0 = mean(runs[a].map((r, i) => {
        const f = new Set(runs.F0[i].trips.flatMap(([p, l]) => l.map((k) => p + "|" + k)));
        const mine = r.trips.flatMap(([p, l]) => l.map((k) => p + "|" + k));
        return mine.filter((x) => f.has(x)).length / Math.max(1, mine.length);
      }));
      row.shortsVsF0 = mean(runs[a].map((r, i) => r.secondary.shorts - runs.F0[i].secondary.shorts));
    }
    out.arms[a] = row;
  }
  if (mode === "no-conflict") {
    // Predeclared (docs/study1-harness2c.md sec. 3.0): delta = 2% of the F0 mean; equivalent when the 90% bootstrap
    // AND the 90% t interval of (arm - F0) lie inside (-delta, +delta). Family: the four predictor arms.
    const delta = 0.02 * out.f0Mean;
    const inside = (iv) => iv[0] > -delta && iv[1] < delta;
    const eq = {};
    for (const [a, row] of Object.entries(out.arms)) if (row.vsF0) eq[a] = { mean: row.vsF0.mean, boot90: row.vsF0.boot90, t90: row.vsF0.t90, equivalent: inside(row.vsF0.boot90) && inside(row.vsF0.t90) };
    const family = ["M1-L1", "M1-L2", "M2-L1", "M2-L2"].filter((a) => eq[a]);
    out.equivalence = { delta, rule: "90% bootstrap and 90% t interval inside (-delta, +delta)", arms: eq, family, familyClaimHolds: family.length === 4 && family.every((a) => eq[a].equivalent) };
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ main
async function main() {
  const { ROLES, assertDevelopment } = require("./study1_registry");
  const jobs = Number(arg("jobs", 12));
  if (flag("evaluate")) {
    const seeds = seedList(arg("seeds", "1001-1020"));
    const tape = ROLES.dev.tape;
    for (const s of seeds) assertDevelopment(s, tape);
    const arms = String(arg("arms", "F0,M2-L2,static,shuffled,context-only")).split(",");
    const mode = arg("mode", "normal");
    const outDir = path.resolve(arg("out", path.join(STUDY, "out", mode === "normal" ? "controls2c" : "noconflict2c")));
    const bankFile = path.join(STUDY, "out", "donor_bank.json");
    if (!flag("analyse-only")) {
      const list = [];
      for (const arm of arms) for (const seed of seeds) list.push({ arm, seed, tape, mode, bankFile });
      const failed = await pool(list, jobs, outDir);
      if (failed) process.exit(1);
    }
    const bank = arms.includes("shuffled") ? readJson(bankFile) : {};
    const res = analyse(outDir, arms, seeds, mode, bank);
    res.inputs = { staticTable: fileHash(path.join(STUDY, "static_table.json")), donorBank: fileHash(bankFile), tuned: fileHash(path.join(STUDY, "tuned.json")) };
    fs.writeFileSync(path.join(outDir, "control_summary.json"), JSON.stringify(res, null, 1));
    const brief = JSON.parse(JSON.stringify(res));
    for (const a of Object.values(brief.arms)) if (a.vsF0) delete a.vsF0.diffs;
    console.log(JSON.stringify(brief, null, 1));
    return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  if (!flag("fit-only")) {
    const failed = await pool(ROLES.fit.seeds.map((seed) => ({ arm: "fit", mode: "F0", seed })), jobs, OUT);
    if (failed) process.exit(1);
  }
  fit();
}

if (require.main === module) {
  if (flag("child-eval")) {
    const job = JSON.parse(arg("child-eval"));
    if (job.arm === "fit") child(job.seed);
    else {
      if (job.arm === "shuffled") job.bank = { ...readJson(job.bankFile), target: { runId: `${job.tape}:${job.seed}`, roster: ROSTER } };
      const r = armRunner(job);
      fs.writeFileSync(job.out, JSON.stringify(r));
    }
  } else main();
}

module.exports = { kmRestrictedMean, armRunner, analyse, pairedStats, TAU_SEC, MIN_N, BIN_SEC };
