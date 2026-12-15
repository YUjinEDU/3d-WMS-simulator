"use strict";
// Confirmatory analysis for study 1 (docs/study1/experiment-design.md sec. 10a, docs/study1/harness-2b.md).
//
// Unit: a run (one seed on one tape block). Arms are paired within a unit (same seed, same block). For each
// contrast a - b the paired difference d[u] = Y_a[u] - Y_b[u] is formed per unit. The estimate is the mean over
// blocks of the block mean of d (equal reps per block make it the grand mean).
//
// Two estimands, two resampling schemes (docs/study1/experiment-design.md sec. 9a, 10a):
//   panel (primary)       the mean difference over the FIXED test panel of blocks, over stochastic runs. Stratified
//                         bootstrap: every block kept once, seeds resampled within each block (`fixedBlocks: true`).
//   population (sensitivity, never primary) blocks as a sample of demand blocks: the two-stage bootstrap below.
// Uncertainty: a two-stage (nested) bootstrap that resamples tape blocks with replacement, then seeds with
// replacement within each drawn block, with ONE index draw shared by every contrast (so their joint dependence is
// kept). Simultaneous intervals over the K primary contrasts use the bootstrap max-|t|: the 1 - alpha quantile c of
// max_k |theta*_k - theta_k| / se_k, interval theta_k +- c * se_k * sqrt(G / (G - 1)) (small-cluster correction:
// the bootstrap variance of a mean of G clusters is (G - 1) / G of the usual estimate). p values are the matching
// two-sided bootstrap p values, adjusted by Holm's step-down. Marginal percentile intervals are reported only as
// diagnostics.
//
// Power: the paired difference is d = delta + b_g + e_gr with block variance sb2 and within-block variance sw2
// (one-way random-effects ANOVA on the development panel). Var(estimate) = sb2 / G + sw2 / (G n). Power of a
// two-sided test at level alpha uses a t distribution with G - 1 degrees of freedom (blocks are the clusters).
//
//   node scripts/research/analysis.js --selftest
const assert = require("node:assert/strict");

// ---------------------------------------------------------------- random numbers (seeded, reproducible)
function sfc32(seed) {
  let a = 0x9e3779b9, b = 0x243f6a88, c = 0xb7e15162, d = (seed >>> 0) ^ 0xdeadbeef;
  const next = () => { a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0; let t = (a + b) | 0; a = b ^ (b >>> 9); b = (c + (c << 3)) | 0; c = (c << 21) | (c >>> 11); d = (d + 1) | 0; t = (t + d) | 0; c = (c + t) | 0; return (t >>> 0) / 4294967296; };
  for (let i = 0; i < 12; i++) next();
  return next;
}
function gauss(r) { let u = 0; while (u === 0) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }

// ---------------------------------------------------------------- small stats helpers
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, a.length - 1)); };
const quant = (a, p) => { const s = Float64Array.from(a).sort(); const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };

// Normal quantile (Acklam).
function zq(p) {
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  if (p < 0.02425) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - 0.02425) return -zq(1 - p);
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
const phi = (x) => 0.5 * (1 + erf(x / Math.SQRT2));
function erf(x) { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; }
// Regularized incomplete beta (Numerical Recipes continued fraction) -> Student t CDF and quantile.
function lgamma(x) { const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5]; let y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t); let s = 1.000000000190015; for (const k of c) s += k / ++y; return -t + Math.log(2.5066282746310005 * s / x); }
function betacf(a, b, x) { let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap; if (Math.abs(d) < 1e-30) d = 1e-30; d = 1 / d; let h = d; for (let m = 1; m <= 300; m++) { const m2 = 2 * m; let aa = m * (b - m) * x / ((qam + m2) * (a + m2)); d = 1 + aa * d; if (Math.abs(d) < 1e-30) d = 1e-30; c = 1 + aa / c; if (Math.abs(c) < 1e-30) c = 1e-30; d = 1 / d; h *= d * c; aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2)); d = 1 + aa * d; if (Math.abs(d) < 1e-30) d = 1e-30; c = 1 + aa / c; if (Math.abs(c) < 1e-30) c = 1e-30; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 3e-12) break; } return h; }
function ibeta(a, b, x) { if (x <= 0) return 0; if (x >= 1) return 1; const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x)); return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b; }
function tcdf(t, df) { const x = df / (df + t * t); const p = 0.5 * ibeta(df / 2, 0.5, x); return t >= 0 ? 1 - p : p; }
function tq(p, df) { if (!Number.isFinite(df) || df > 1e6) return zq(p); let lo = -1e3, hi = 1e3; for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (tcdf(m, df) < p) lo = m; else hi = m; } return (lo + hi) / 2; }

// ---------------------------------------------------------------- structure
// units: [{ block, ... }] in the same order as every value vector. Returns [[unit indices of block g], ...].
function groupsOf(units) {
  const m = new Map();
  units.forEach((u, i) => { const k = String(u.block); if (!m.has(k)) m.set(k, []); m.get(k).push(i); });
  return [...m.values()];
}
function blockMeanEstimate(d, groups) { return mean(groups.map((g) => mean(g.map((i) => d[i])))); }

// Two-stage bootstrap. diffs: K vectors over units. Returns { est: [K], draws: [B][K] } with shared indices.
// `nested: false` gives the seed-only bootstrap (units iid, blocks ignored) used as a negative control.
function bootstrap(diffs, groups, { B = 4000, seed = 1, nested = true, stage2 = true, fixedBlocks = false } = {}) {
  const r = sfc32(seed);
  const K = diffs.length, G = groups.length;
  const est = diffs.map((d) => blockMeanEstimate(d, groups));
  const draws = new Array(B);
  const flat = groups.flat();
  for (let b = 0; b < B; b++) {
    const acc = new Float64Array(K);
    if (nested) {
      for (let j = 0; j < G; j++) {
        const g = fixedBlocks ? groups[j] : groups[Math.floor(r() * G)];
        const n = g.length;
        const s = new Float64Array(K);
        for (let t = 0; t < n; t++) { const i = stage2 ? g[Math.floor(r() * n)] : g[t]; for (let k = 0; k < K; k++) s[k] += diffs[k][i]; }
        for (let k = 0; k < K; k++) acc[k] += s[k] / n;
      }
      for (let k = 0; k < K; k++) acc[k] /= G;
    } else {
      const N = flat.length;
      for (let t = 0; t < N; t++) { const i = flat[Math.floor(r() * N)]; for (let k = 0; k < K; k++) acc[k] += diffs[k][i]; }
      for (let k = 0; k < K; k++) acc[k] /= N;
    }
    draws[b] = acc;
  }
  // Small-sample factor on the bootstrap se: resampling m values with replacement has variance (m - 1) / m of the
  // usual estimate; m = blocks for the two-stage scheme, seeds per block for the stratified scheme.
  const nBar = flat.length / G;
  const corr = nested ? (fixedBlocks ? Math.sqrt(nBar / Math.max(1, nBar - 1)) : Math.sqrt(G / Math.max(1, G - 1))) : 1;
  return { est, draws, G, nested, stage2, fixedBlocks, corr };
}

// Holm step-down: adjusted p values (monotone) and rejections at alpha.
// `tie` (optional): a secondary key, larger first, for equal p values (the bootstrap p has a floor of 1 / (B + 1)).
function holm(ps, alpha = 0.05, tie = null) {
  const K = ps.length;
  const order = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0] || (tie ? tie[b[1]] - tie[a[1]] : 0) || a[1] - b[1]);
  const adj = new Array(K);
  let run = 0;
  order.forEach(([p, i], j) => { run = Math.max(run, Math.min(1, (K - j) * p)); adj[i] = run; });
  const reject = new Array(K).fill(false);
  for (let j = 0; j < K; j++) { const [p, i] = order[j]; if (p <= alpha / (K - j)) reject[i] = true; else break; }
  return { adjusted: adj, reject, order: order.map(([, i]) => i) };
}

// Simultaneous intervals (bootstrap max-|t|), matching two-sided p values, Holm over the family, and the marginal
// percentile intervals as a diagnostic.
function family(boot, { alpha = 0.05, names = null } = {}) {
  const { est, draws, G } = boot;
  const K = est.length, B = draws.length;
  const se = est.map((_, k) => sd(draws.map((d) => d[k])));
  const corr = boot.corr || 1;
  const maxT = draws.map((d) => Math.max(...est.map((e, k) => (se[k] > 0 ? Math.abs(d[k] - e) / se[k] : 0))));
  const c = quant(maxT, 1 - alpha);
  const p = est.map((e, k) => {
    if (!(se[k] > 0)) return e === 0 ? 1 : 0;
    const z = Math.abs(e) / (se[k] * corr);
    let n = 0; for (const d of draws) if (Math.abs(d[k] - e) / se[k] >= z) n++;
    return (n + 1) / (B + 1);
  });
  const h = holm(p, alpha, est.map((e, k) => (se[k] > 0 ? Math.abs(e) / se[k] : 0)));
  return est.map((e, k) => ({
    name: names ? names[k] : String(k), estimate: e, se: se[k] * corr,
    simultaneous: [e - c * se[k] * corr, e + c * se[k] * corr], critical: c,
    marginal: [quant(draws.map((d) => d[k]), alpha / 2), quant(draws.map((d) => d[k]), 1 - alpha / 2)],
    p: p[k], pHolm: h.adjusted[k], reject: h.reject[k], holmRank: h.order.indexOf(k) + 1,
  }));
}

// One-way random-effects variance components of a paired difference over blocks (method of moments, n0 for
// unbalanced data). Returns { G, nBar, mean, sb2, sw2, msb, msw, dfb, dfw }.
function varianceComponents(d, groups) {
  const G = groups.length, N = groups.reduce((s, g) => s + g.length, 0);
  const gm = groups.map((g) => mean(g.map((i) => d[i])));
  const grand = mean(groups.flat().map((i) => d[i]));
  let ssb = 0, ssw = 0;
  groups.forEach((g, j) => { ssb += g.length * (gm[j] - grand) ** 2; for (const i of g) ssw += (d[i] - gm[j]) ** 2; });
  const dfb = G - 1, dfw = N - G;
  const msb = ssb / dfb, msw = dfw > 0 ? ssw / dfw : NaN;
  const n0 = (N - groups.reduce((s, g) => s + g.length ** 2, 0) / N) / (G - 1);
  return { G, nBar: N / G, n0, mean: grand, sb2: Math.max(0, (msb - msw) / n0), sw2: msw, msb, msw, dfb, dfw };
}

// Power of the two-sided level-alpha test of a contrast with true effect delta, on G blocks x n seeds.
function power({ sb2, sw2, delta, G, n, alpha }) {
  const se = Math.sqrt(sb2 / G + sw2 / (G * n));
  const crit = tq(1 - alpha / 2, G - 1);
  const ncp = Math.abs(delta) / se;
  return 1 - tcdf(crit - ncp, G - 1) + tcdf(-crit - ncp, G - 1);
}
// Power of the procedure actually used (two-stage bootstrap, interval half-width c * se_boot): the bootstrap
// variance of the block-mean estimate is about sb2 / G + 2 sw2 / (G n) (the second stage resamples seeds again),
// times G / (G - 1), while the estimate itself varies with sb2 / G + sw2 / (G n). Rejection when |est| > c se_boot,
// with c the normal 1 - alpha/2 quantile (the max-|t| critical value of one contrast). Conservative relative to
// `power` (the ideal t test), by design of the interval.
function powerBootstrap({ sb2, sw2, delta, G, n, alpha }) {
  const vTrue = sb2 / G + sw2 / (G * n);
  const seBoot = Math.sqrt((sb2 / G + 2 * sw2 / (G * n) * (n > 1 ? (n - 1) / n : 0) + (n > 1 ? 0 : sw2 / G)) * G / Math.max(1, G - 1));
  const c = zq(1 - alpha / 2), s = Math.sqrt(vTrue);
  return 1 - phi((c * seBoot - Math.abs(delta)) / s) + phi((-c * seBoot - Math.abs(delta)) / s);
}
// Power of the panel test (stratified bootstrap, blocks fixed): only within-block variance enters.
function powerPanel({ sw2, delta, G, n, alpha }) {
  const v = sw2 / (G * n), c = zq(1 - alpha / 2);
  return 1 - phi(c - Math.abs(delta) / Math.sqrt(v)) + phi(-c - Math.abs(delta) / Math.sqrt(v));
}
// Smallest seeds per block reaching `target` power with G blocks, or null if even n = nMax does not.
function seedsPerBlock({ sb2, sw2, delta, G, alpha, target = 0.8, nMax = 400, fn = powerBootstrap }) {
  for (let n = 1; n <= nMax; n++) if (fn({ sb2, sw2, delta, G, n, alpha }) >= target) return n;
  return null;
}

// ---------------------------------------------------------------- self test (synthetic data, known truth)
// 1. Coverage: paired differences d = delta_k + b_gk + e_grk, with a planted tape-by-arm interaction b_gk (the
//    tape effect on the DIFFERENCE, the one pairing does not cancel), correlated across the three contrasts.
//    The nested bootstrap's simultaneous intervals must cover all three true effects at close to 95%; the
//    seed-only bootstrap must undercover. Run at the block counts the study has: test 10 x 20, dev 13 x 3.
// 2. Holm: hand-computed adjusted p values and rejection order; and on data with three different true
//    effects the largest standardised effect is rejected first.
// 3. Power: the closed form agrees with a simulation of the nested bootstrap test.
function simulateFamily(r, { G, n, delta, sb, sw, rho = 0.5 }) {
  const units = [];
  for (let g = 0; g < G; g++) for (let k = 0; k < n; k++) units.push({ block: g, rep: k });
  const K = delta.length;
  const diffs = delta.map(() => new Array(units.length));
  const shared = Array.from({ length: G }, () => gauss(r));
  const bk = delta.map(() => Array.from({ length: G }, (_, g) => sb * (Math.sqrt(rho) * shared[g] + Math.sqrt(1 - rho) * gauss(r))));
  units.forEach((u, i) => { const e0 = gauss(r); for (let k = 0; k < K; k++) diffs[k][i] = delta[k] + bk[k][u.block] + sw * (Math.sqrt(rho) * e0 + Math.sqrt(1 - rho) * gauss(r)); });
  return { units, diffs, blockEffects: bk };
}

// target "population": the true delta; "panel": delta plus the mean block effect of the blocks drawn (the panel
// estimand, what a fixed set of blocks can identify).
function coverage({ G, n, sb, sw, reps = 300, B = 800, seed = 11, nested = true, stage2 = true, fixedBlocks = false, target = "population" }) {
  const r = sfc32(seed);
  const delta = [0.5, 0, -0.3];
  let joint = 0;
  for (let s = 0; s < reps; s++) {
    const sim = simulateFamily(r, { G, n, delta, sb, sw });
    const { units, diffs } = sim;
    const truth = target === "panel" ? delta.map((d, k) => d + mean(sim.blockEffects[k])) : delta;
    const fam = family(bootstrap(diffs, groupsOf(units), { B, seed: 1000 + s, nested, stage2, fixedBlocks }));
    if (fam.every((f, k) => f.simultaneous[0] <= truth[k] && truth[k] <= f.simultaneous[1])) joint++;
  }
  return joint / reps;
}

function selftest() {
  const t0 = Date.now();
  // Holm by hand: p = [0.01, 0.04, 0.03], alpha 0.05 -> sorted 0.01 (x3 = 0.03), 0.03 (x2 = 0.06), 0.04 (x1 -> max 0.06).
  const h = holm([0.01, 0.04, 0.03], 0.05);
  assert.deepEqual(h.adjusted.map((x) => +x.toFixed(6)), [0.03, 0.06, 0.06]);
  assert.deepEqual(h.reject, [true, false, false]);
  assert.deepEqual(h.order, [0, 2, 1]);
  const h2 = holm([0.001, 0.02, 0.012], 0.05); // 0.003 / 0.024 / 0.02 -> all rejected, order 0, 2, 1
  assert.deepEqual(h2.reject, [true, true, true]);
  assert.deepEqual(h2.adjusted.map((x) => +x.toFixed(6)), [0.003, 0.024, 0.024]);
  console.log("holm: hand-computed adjusted p values and step-down order  ok");
  // Holm on data: three true effects of different size; rejection order follows the standardised effect.
  {
    const r = sfc32(5);
    const { units, diffs } = simulateFamily(r, { G: 10, n: 20, delta: [0.15, 1.2, 0.6], sb: 0.2, sw: 1.3 });
    const fam = family(bootstrap(diffs, groupsOf(units), { B: 4000, seed: 9 }));
    const ord = holm(fam.map((f) => f.p), 0.05, fam.map((f) => Math.abs(f.estimate) / f.se)).order;
    assert.equal(ord[0], 1, `largest effect not first in Holm order: ${ord}`);
    assert(fam[1].reject && fam[2].reject, "the two real effects should be rejected");
    console.log(`holm on data: order ${ord.join(" > ")}, p ${fam.map((f) => f.p.toFixed(4)).join(" / ")}, rejected ${fam.map((f) => f.reject).join(" / ")}  ok`);
  }
  // t distribution sanity.
  assert(Math.abs(tq(0.975, 9) - 2.262157) < 1e-4, `t quantile ${tq(0.975, 9)}`);
  assert(Math.abs(tq(0.975, 1e9) - 1.959964) < 1e-4);
  // Coverage with a planted tape effect on the difference (sb), at the study's block counts.
  const cases = [
    { label: "test 10 x 20", G: 10, n: 20, sb: 0.6, sw: 1.4 },
    { label: "dev 13 x 3", G: 13, n: 3, sb: 0.6, sw: 1.4 },
  ];
  for (const c of cases) {
    const nest = coverage({ ...c, nested: true });
    const naive = coverage({ ...c, nested: false });
    console.log(`coverage (${c.label}, block sd ${c.sb}, seed sd ${c.sw}): nested simultaneous ${(nest * 100).toFixed(1)}%, seed-only ${(naive * 100).toFixed(1)}%`);
    assert(nest >= 0.9, `nested bootstrap undercovers: ${nest}`);
    assert(naive < nest - 0.05, `seed-only bootstrap should undercover with a planted tape effect (${naive} vs ${nest})`);
  }
  // Panel estimand: the stratified bootstrap (blocks fixed) covers delta + mean block effect of the panel at the
  // test size, and does NOT cover the population delta when blocks differ (it is not meant to).
  {
    const c = { G: 10, n: 20, sb: 0.6, sw: 1.4 };
    const panel = coverage({ ...c, fixedBlocks: true, target: "panel" });
    const popu = coverage({ ...c, fixedBlocks: true, target: "population" });
    console.log(`coverage of the panel estimand (10 x 20, block sd 0.6): stratified ${(panel * 100).toFixed(1)}%; same intervals against the population delta ${(popu * 100).toFixed(1)}%`);
    assert(panel >= 0.92, `stratified bootstrap undercovers the panel estimand: ${panel}`);
    assert(popu < panel - 0.1, "stratified intervals should not cover the population delta under a tape effect");
  }
  // No tape effect: nested intervals should not be wildly conservative.
  {
    const cov = coverage({ G: 10, n: 20, sb: 0, sw: 1.4, reps: 200 });
    console.log(`coverage without tape effect (10 x 20): nested ${(cov * 100).toFixed(1)}%`);
    assert(cov >= 0.9);
  }
  // Power: closed form vs simulated rejection rate of the nested-bootstrap test (single contrast, alpha 0.05).
  {
    const G = 10, n = 6, sb = 0.4, sw = 1.4, delta = 0.7, alpha = 0.05;
    const pw = power({ sb2: sb * sb, sw2: sw * sw, delta, G, n, alpha });
    const pb = powerBootstrap({ sb2: sb * sb, sw2: sw * sw, delta, G, n, alpha });
    const r = sfc32(77);
    let rej = 0; const reps = 300;
    for (let s = 0; s < reps; s++) {
      const { units, diffs } = simulateFamily(r, { G, n, delta: [delta], sb, sw });
      const f = family(bootstrap(diffs, groupsOf(units), { B: 800, seed: s }), { alpha })[0];
      if (f.reject) rej++;
    }
    console.log(`power (10 blocks x 6 seeds, effect 0.7, block sd 0.4, seed sd 1.4): ideal t test ${pw.toFixed(3)}, bootstrap procedure ${pb.toFixed(3)}, simulated ${(rej / reps).toFixed(3)}`);
    assert(Math.abs(pb - rej / reps) < 0.08, "procedure power far from simulation");
  }
  console.log(`analysis selftest: PASS (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}

module.exports = { selftest, sfc32, gauss, mean, sd, quant, zq, tq, tcdf, phi, groupsOf, blockMeanEstimate, bootstrap, holm, family, varianceComponents, power, powerBootstrap, powerPanel, seedsPerBlock, simulateFamily, coverage };

if (require.main === module && process.argv.includes("--selftest")) selftest();
