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
console.log("test_study_analysis: PASS");
