#!/usr/bin/env node
"use strict";
// Report of a study-1 confirmatory (or rehearsal) summary, in the order of the frozen plan (design 10a):
// primary family (panel estimand, Holm, simultaneous intervals), sensitivity analyses, per-arm results, guardrails,
// liveness failures, unit-ledger closure, decision time. Written before the test was opened; reads the summary only.
//   node scripts/study1_confirm_report.js [research/study1/confirm_summary.json] [--audit research/study1/out/audit_arms]
const fs = require("node:fs");
const path = require("node:path");
const argv = process.argv;
const file = path.resolve(argv[2] && !argv[2].startsWith("--") ? argv[2] : path.join(__dirname, "..", "research", "study1", "confirm_summary.json"));
const o = JSON.parse(fs.readFileSync(file, "utf8"));
const f = (x, d = 2) => (x == null || Number.isNaN(x) ? "n/a" : Number(x).toFixed(d));
const pct = (x) => (x == null ? "n/a" : (100 * x).toFixed(1) + "%");
const L = [];
L.push(`# ${o.kind} (${o.role}, ${o.units.length} units on ${new Set(o.units.map((u) => u.block)).size} blocks)${o.commit ? `, commit ${o.commit.slice(0, 7)}` : ""}`);
L.push(`source ${o.source}; ${o.manifests.count} verified records (combined manifest ${o.manifests.combined}); development ${o.development}`);
L.push(`F0 mean ${f(o.f0Mean)} lines per picker shift-hour (sd across units ${f(o.f0Sd)})`);
L.push("\n## Primary family (panel estimand, stratified bootstrap with blocks fixed, Holm at 0.05, simultaneous max-|t| 95%)");
L.push("| Contrast | estimate | rel. to F0 | simultaneous 95% | Holm p | confirmed |");
L.push("|---|---|---|---|---|---|");
for (const c of o.family.panel) L.push(`| ${c.name} | ${f(c.estimate)} | ${pct(c.estimate / o.f0Mean)} | [${f(c.simultaneous[0])}, ${f(c.simultaneous[1])}] | ${f(c.pHolm, 4)} | ${c.reject ? "yes" : "no"} |`);
L.push("\n## Sensitivity (never primary)");
L.push("| Contrast | two-stage: est. [sim. 95%] Holm p | warm-up 40, panel | warm-up 40, two-stage |");
L.push("|---|---|---|---|");
o.family.contrasts.forEach((c, i) => {
  const wp = o.family.warmup40Panel ? o.family.warmup40Panel[i] : null, w2 = o.family.warmup40[i];
  L.push(`| ${c.name} | ${f(c.estimate)} [${f(c.simultaneous[0])}, ${f(c.simultaneous[1])}] p ${f(c.pHolm, 4)} | ${wp ? `${f(wp.estimate)} [${f(wp.simultaneous[0])}, ${f(wp.simultaneous[1])}] p ${f(wp.pHolm, 4)}` : "-"} | ${f(w2.estimate)} [${f(w2.simultaneous[0])}, ${f(w2.simultaneous[1])}] |`);
});
L.push("\n## Arms (secondary: each against F0, marginal two-stage interval as in the pilot)");
L.push("| Arm | mean | vs F0 | 95% | rel. | not cand. 0 | infer p95 ms | wait s | picker-by-picker s | forklift s | trip mean s |");
L.push("|---|---|---|---|---|---|---|---|---|---|---|");
for (const [a, r] of Object.entries(o.arms)) {
  const c = r.vsF0, s = r.secondary;
  L.push(`| ${a} | ${f(r.mean)} | ${c ? f(c.mean) : "-"} | ${c ? `[${f(c.lo)}, ${f(c.hi)}]` : "-"} | ${c ? pct(c.rel) : "-"} | ${r.choice ? pct(r.choice.notCandidate0) : "-"} | ${r.inferMs ? f(r.inferMs.p95) : "-"} | ${f(s.waitTotalSec, 0)} | ${f(s.waitPickerByPickerSec, 0)} | ${f(s.waitForkliftSec, 0)} | ${f(s.tripMean, 0)} |`);
}
const sec = Object.keys(o.contrasts).filter((k) => !o.family.panel.some((c) => c.name === k));
if (sec.length) {
  L.push("\nOther contrasts (secondary, marginal two-stage): " + sec.map((k) => `${k} ${f(o.contrasts[k].mean)} [${f(o.contrasts[k].lo)}, ${f(o.contrasts[k].hi)}]`).join("; "));
}
L.push("\n## Guardrails (flag: |change| > 2% of F0 on the point estimate; a flag does not change the Holm decision)");
L.push("| Arm | shorts, common waves | shorts, extra waves (not flagged) | replenishment lead, KM median s | orders shipped |");
L.push("|---|---|---|---|---|");
const g = (v) => (!v || v.mean == null ? (v && v.note) || "-" : `${f(v.mean, 1)} [${v.ci ? `${f(v.ci[0], 1)}, ${f(v.ci[1], 1)}` : "-"}]${v.rel != null ? ` (${pct(v.rel)})` : ""}${v.flag ? " **FLAG**" : ""}`);
for (const [a, r] of Object.entries(o.arms)) if (a !== "F0") L.push(`| ${a} | ${g(r.guardrails.shortsCommonWaves)} | ${g(r.guardrails.shortsExtraWaves)} | ${g(r.guardrails.replenLeadMedian)} | ${g(r.guardrails.ordersShipped)} |`);
L.push("\n## Liveness failures (10a item 10, both readings) and unit-ledger closure (gate 5)");
L.push("| Arm | failed (movementWatch) | failed (either detector) | forklift stall open at end (not in the rule) | failed minus F0 (watch) | failed minus F0 (either) | runs with non-zero closure | liveness findings | max stuck s |");
L.push("|---|---|---|---|---|---|---|---|---|");
const fp = (x) => (x ? `${f(x.mean, 3)} [${f(x.lo, 3)}, ${f(x.hi, 3)}] (${x.armOnly}/${x.f0Only})` : "-");
for (const [a, r] of Object.entries(o.arms)) {
  const s = r.secondary;
  L.push(`| ${a} | ${s.failedRuns}${s.unclassifiedRuns ? ` (+${s.unclassifiedRuns} unclassified)` : ""} | ${s.failedEitherRuns} | ${s.forkliftStallRuns == null ? "not recorded" : s.forkliftStallRuns} | ${fp(s.failedVsF0)} | ${fp(s.failedEitherVsF0)} | ${s.closureNonZeroRuns} | ${s.livenessFindings} | ${f(s.maxStuckSec, 0)} |`);
}
const d = o.diversity;
L.push(`\nCandidate diversity (F0, ${d.dispatches} dispatches after warm-up): one candidate ${pct(d.oneCandidate)}, ties only ${pct(d.tiesOnly)}, strictly longer options ${pct(d.strictlyLongerOptions)}; mean ${f(d.meanCandidates)} candidates`);
// Gate 2 as amended (decisions item 1): overlap classes per arm from audit_trolley_collisions.js --arm.
const ai = argv.indexOf("--audit");
if (ai >= 0) {
  const dir = path.resolve(argv[ai + 1]);
  const CLASSES = ["trolley-rack:locs", "trolley-rack:grid", "body-rack:locs", "body-rack:grid", "trolley-trolley", "trolley-body:other", "trolley-body:self", "body-body", "forklift-trolley", "forklift-body"];
  const rows = {};
  for (const fn of fs.readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    const r = JSON.parse(fs.readFileSync(path.join(dir, fn), "utf8"));
    const arm = r.cfg.arm || "shipped";
    rows[arm] = rows[arm] || { runs: 0, pickerTicks: 0 };
    rows[arm].runs++; rows[arm].pickerTicks += r.time.pickerTicks;
    for (const k of CLASSES) { const e = r.A.sim[k]; rows[arm][k] = rows[arm][k] || { ticks: 0, worstCm: 0 }; if (e) { rows[arm][k].ticks += e.ticks; rows[arm][k].worstCm = Math.max(rows[arm][k].worstCm, e.worstCm); } }
  }
  L.push("\n## Gate 2 as amended: overlap classes per arm (audit seeds 9173 and 1, RANDOM, 6 pickers, 4 h; picker-ticks / worst cm, sim pose)");
  L.push(`| Arm | runs | ${CLASSES.join(" | ")} |`);
  L.push(`|---|---|${CLASSES.map(() => "---").join("|")}|`);
  for (const [a, r] of Object.entries(rows)) L.push(`| ${a} | ${r.runs} | ${CLASSES.map((k) => `${r[k].ticks} / ${f(r[k].worstCm, 1)}`).join(" | ")} |`);
}
console.log(L.join("\n"));
