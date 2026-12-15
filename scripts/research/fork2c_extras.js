#!/usr/bin/env node
"use strict";
// Secondary statistics of a fork-oracle run (docs/study1/harness-2c.md sections 1.2 and 2) that summarize() does not
// compute: signs of the regret split, regret relative to J_0, the effect of adding motion waits to J, and the label
// join counts. Reads the per-seed results and label files of a run and writes them into its summary.json under
// `extras`.
//
//   node scripts/research/fork2c_extras.js [--out research/study1/out/fork2c]
const fs = require("node:fs");
const path = require("node:path");

const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i >= 0 ? process.argv[i + 1] : d; };
const OUT = path.resolve(arg("out", path.join(__dirname, "..", "..", "research", "study1", "out", "fork2c")));
const median = (a) => { const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const argmin = (a) => { let b = 0; for (let i = 1; i < a.length; i++) if (a[i] < a[b] - 1e-9) b = i; return b; };
const readJsonl = (f) => fs.readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));

const files = fs.readdirSync(OUT).filter((f) => /^fork_s\d+\.json$/.test(f)).sort();
const samples = files.flatMap((f) => JSON.parse(fs.readFileSync(path.join(OUT, f), "utf8")).samples);

const pos = samples.filter((s) => s.f0Regret > 1e-9);
let argminSame = 0; const regretWithMotion = [];
for (const s of samples) {
  const Jm = s.J.map((j, k) => j + s.othersMotionWait[k]);
  if (argmin(Jm) === argmin(s.J)) argminSame++;
  regretWithMotion.push(Jm[0] - Math.min(...Jm));
}
const regret = {
  samples: samples.length,
  meanCandidates: mean(samples.map((s) => s.nCand)),
  p75Regret: (() => { const s = samples.map((x) => x.f0Regret).sort((a, b) => a - b); const i = 0.75 * (s.length - 1), lo = Math.floor(i); return s[lo] + (i - lo) * ((s[lo + 1] ?? s[lo]) - s[lo]); })(), // linear interpolation
  medianJ0: median(samples.map((s) => s.J[0])),
  medianRegretOverJ0: median(samples.map((s) => s.f0Regret / s.J[0])),
  positiveRegret: pos.length,
  positiveWithNegativeFocal: pos.filter((s) => s.f0RegretFocal < 0).length,
  positiveWithNegativeOthers: pos.filter((s) => s.f0RegretOthers < 0).length,
  meanOthersMotionWaitPerCandidate: mean(samples.flatMap((s) => s.othersMotionWait)),
  withMotionInJ: { meanRegret: mean(regretWithMotion), argminUnchanged: argminSame },
};

const lab = { dispatchRows: 0, candidateRows: 0, visitRows: 0, entryRows: 0, visitsMatched: 0, entriesUnmatched: 0,
  entriesUnmatchedGaveUp: 0, entriesGaveUp: 0, entriesCensored: 0, entriesPositiveWait: 0, meanWaitSec: 0,
  candidatesRealisedEqualsPlanned: 0, candidatesOffPlan: 0, unmatchedEntriesInOffPlanCandidates: 0 };
let waitSum = 0;
const seeds = files.map((f) => f.match(/\d+/)[0]);
for (const sd of seeds) {
  const feat = readJsonl(path.join(OUT, "features", `fork_features_s${sd}.jsonl`));
  const labs = readJsonl(path.join(OUT, "labels", `fork_labels_s${sd}.jsonl`));
  const planned = new Map(), realised = new Map();
  const visitKeys = new Set();
  for (const r of feat) {
    if (r.type === "dispatch") lab.dispatchRows++;
    else if (r.type === "candidate") lab.candidateRows++;
    else if (r.type === "visit") {
      lab.visitRows++; visitKeys.add(r.key);
      const c = `${r.sampleId}/${r.k}`; if (!planned.has(c)) planned.set(c, []); planned.get(c)[r.index] = r.aisleId;
    }
  }
  const entryKeys = new Set();
  const unmatchedByCand = new Map();
  for (const r of labs) {
    if (r.type !== "entry") continue;
    lab.entryRows++; entryKeys.add(r.key);
    const c = `${r.sampleId}/${r.k}`; if (!realised.has(c)) realised.set(c, []); realised.get(c).push(r.aisleId);
    if (r.gaveUp) lab.entriesGaveUp++;
    if (r.censored) lab.entriesCensored++;
    if (r.waitedSec > 0) lab.entriesPositiveWait++;
    waitSum += r.waitedSec;
    if (!visitKeys.has(r.key)) { lab.entriesUnmatched++; if (r.gaveUp) lab.entriesUnmatchedGaveUp++; unmatchedByCand.set(c, (unmatchedByCand.get(c) || 0) + 1); }
  }
  for (const k of visitKeys) if (entryKeys.has(k)) lab.visitsMatched++;
  for (const [c, p] of planned) {
    const same = JSON.stringify(p) === JSON.stringify(realised.get(c) || []);
    if (same) lab.candidatesRealisedEqualsPlanned++;
    else { lab.candidatesOffPlan++; lab.unmatchedEntriesInOffPlanCandidates += unmatchedByCand.get(c) || 0; }
  }
}
lab.meanWaitSec = waitSum / lab.entryRows;

const sumFile = path.join(OUT, "summary.json");
const summary = JSON.parse(fs.readFileSync(sumFile, "utf8"));
summary.extras = { regret, labels: lab };
fs.writeFileSync(sumFile, JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary.extras, null, 1));
