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
  const xyOnly = runFailure(R([], [ep("P2", null)], null));
  assert(!xyOnly.failed && xyOnly.xyPickerCensored === 1, "open xy episode is counted as a long wait, not a failure");
  assert.equal(forcedBackoffsOf({}), null); assert.equal(forcedBackoffsOf({ traffic: { forcedBackoffs: 7 } }), 7);
  assert.equal(forcedBackoffsOf({ forcedBackoffs: 3 }), 3); assert.equal(forcedBackoffsOf({ movement: { forcedBackoffs: "x" } }), null);
  console.log("failure rule: unrecovered G1 / open picker watch stall fail; recovered, forklift and xy-only do not; back-off counter read or null  ok");
}
console.log("test_study_analysis: PASS");
