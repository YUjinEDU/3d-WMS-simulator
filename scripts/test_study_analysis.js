#!/usr/bin/env node
"use strict";
// Study-1 confirmatory analysis (scripts/research/analysis.js) on synthetic data with known truth:
//   - Holm: hand-computed adjusted p values and step-down order; order on data follows the standardised effect.
//   - Coverage of the simultaneous intervals under a planted tape-by-arm effect at the study's block counts
//     (test 10 x 20, dev 13 x 3): the two-stage block bootstrap covers, the seed-only bootstrap undercovers.
//   - Power: the closed form for the procedure agrees with a simulation of the procedure.
//   - Simultaneous intervals are wider than marginal ones and contain them.
//   node scripts/test_study_analysis.js
const assert = require("node:assert/strict");
const A = require("./research/analysis");

A.selftest();

// Simultaneous vs marginal on one synthetic family.
{
  const r = A.sfc32(3);
  const { units, diffs } = A.simulateFamily(r, { G: 10, n: 20, delta: [0.3, 0.1, -0.2], sb: 0.5, sw: 1.4 });
  const fam = A.family(A.bootstrap(diffs, A.groupsOf(units), { B: 4000, seed: 4 }));
  for (const f of fam) {
    assert(f.simultaneous[0] < f.marginal[0] && f.simultaneous[1] > f.marginal[1], `${f.name}: simultaneous interval not wider than marginal`);
  }
  assert(fam[0].critical > A.zq(0.975), "max-|t| critical value should exceed the marginal normal quantile");
  console.log(`simultaneous intervals contain the marginal ones; critical value ${fam[0].critical.toFixed(3)} > 1.960  ok`);
}
// Pairing: a tape main effect common to both arms cancels in the difference (estimate unchanged by adding it).
{
  const r = A.sfc32(8);
  const { units, diffs } = A.simulateFamily(r, { G: 10, n: 4, delta: [0.4], sb: 0, sw: 1 });
  const g = A.groupsOf(units);
  const e1 = A.blockMeanEstimate(diffs[0], g);
  const ya = diffs[0].map((d, i) => 50 + 5 * units[i].block + d), yb = diffs[0].map((_, i) => 50 + 5 * units[i].block);
  assert(Math.abs(A.blockMeanEstimate(ya.map((x, i) => x - yb[i]), g) - e1) < 1e-9);
  console.log("tape main effect cancels in the paired difference  ok");
}
// Frozen failure rule (design 10a item 10, run_arm.runFailure): unrecovered G1 or an open movementWatch picker
// stall fails a run; a recovered G1, an open forklift episode or an open xy episode alone does not.
{
  const { runFailure, forcedBackoffsOf } = require("./research/run_arm");
  const R = (watch, xy, g1) => ({ stalls: { watch, xy, g1 } });
  const ep = (agent, end) => ({ agent, start: 100, end });
  assert.equal(runFailure({}), null, "record without probes is unclassified");
  assert.equal(runFailure(R([], [], null)).failed, false);
  assert.equal(runFailure(R([], [], { at: 50, recoveredAt: 90 })).failed, false, "recovered G1 is not a failure");
  assert.equal(runFailure(R([], [], { at: 50, recoveredAt: null })).failed, true, "unrecovered G1 fails the run");
  assert.equal(runFailure(R([ep("P3", null)], [], null)).failed, true, "open watch picker stall fails the run");
  assert.equal(runFailure(R([ep("P3", 400)], [], null)).failed, false, "recovered picker stall does not");
  assert.equal(runFailure(R([ep("FL1", null)], [], null)).failed, false, "open forklift episode is not a picker stall");
  assert.deepEqual([[ep("FL1", null), ep("FL2", null)], [ep("FL1", 400)], [ep("P3", null)]].map((w) => runFailure(R(w, [], null)).watchForkliftCensored), [2, 0, 0], "open forklift stalls are counted beside the rule");
  const xyOnly = runFailure(R([], [ep("P2", null)], null));
  assert(!xyOnly.failed && xyOnly.failedEither && xyOnly.xyPickerCensored === 1, "open xy episode: not failed under the watch reading, failed under either-detector");
  assert.equal(forcedBackoffsOf({}), null); assert.equal(forcedBackoffsOf({ traffic: { forcedBackoffs: 7 } }), 7);
  assert.equal(forcedBackoffsOf({ forcedBackoffs: 3 }), 3); assert.equal(forcedBackoffsOf({ movement: { forcedBackoffs: "x" } }), null);
  console.log("failure rule: unrecovered G1 / open picker watch stall fail; recovered, forklift and xy-only do not; back-off counter read or null  ok");
}
// Pilot: paired failure comparison against F0 (panel bootstrap), and the summary table renders the new columns.
{
  const { failurePaired, report } = require("./research/pilot");
  const rec = (fail) => ({ stalls: { watch: fail ? [{ agent: "P1", start: 10, end: null }] : [], xy: [], g1: null } });
  const groups = [[0, 1], [2, 3]];
  const none = failurePaired([0, 0, 0, 0].map(() => rec(false)), [0, 0, 0, 0].map(() => rec(false)), "failed", groups);
  assert.deepEqual(none, { mean: 0, lo: 0, hi: 0, armOnly: 0, f0Only: 0 });
  const some = failurePaired([true, true, false, false].map(rec), [false, false, false, true].map(rec), "failed", groups, 2000);
  assert(some.armOnly === 2 && some.f0Only === 1 && Math.abs(some.mean - 0.25) < 1e-12 && some.lo <= some.mean && some.hi >= some.mean, JSON.stringify(some));
  assert.equal(failurePaired([{}], [rec(false)], "failed", [[0]]), null, "unclassified record gives null");
  const o = JSON.parse(require("node:fs").readFileSync(require("node:path").join(__dirname, "../research/study1/pilot2b_summary.json"), "utf8"));
  const arm = Object.keys(o.arms).find((a) => a !== "F0");
  Object.assign(o.arms[arm].secondary, { failedRuns: 2, failedEitherRuns: 3, unclassifiedRuns: 0, failedVsF0: some, forcedBackoffsPerRun: null });
  const md = report(o);
  assert(md.includes("| 2 / 3 |") && md.includes("(2 / 1)") && md.includes("failed runs (watch / either)"), "pilot table lacks the failure columns");
  console.log(`failure paired vs F0: none -> 0, 2 arm-only / 1 F0-only -> mean ${some.mean.toFixed(3)} [${some.lo.toFixed(3)}, ${some.hi.toFixed(3)}]; pilot table renders  ok`);
}
console.log("test_study_analysis: PASS");
