"use strict";
// Published closed forms for the expected length of one picking tour in a single block with random places, against random
// places walked here, and against the count of lab/lib/roomCount.js. Used by test_room_count.js (check()); run alone it prints
// both tables: node lab/test/room_count_formulas.js
//
// Read first-hand (2026-12-27):
//   [RV06] K.J. Roodbergen and I.F.A. Vis (2006), A model for warehouse layout, IIE Transactions 38(10), 799-811
//          (publisher's PDF in the Erasmus repository, https://pure.eur.nl/ws/files/46679422/07408170500494566.pdf).
//          Eq. (1) expected aisles visited; S-shape eq. (2) with the turn correction C (p. 802, eq. 3); largest gap (p. 803,
//          eq. 5, its Table 1 for D_i and E_i); cross-aisle travel eqs. (6)-(7) and the term between the outer aisles (pp. 803-804);
//          Theorem 1 (p. 805): the middle of the front cross aisle is the best depot. Tables 2 and 3 (pp. 806-807): their
//          simulation and their formulas for wa = wc = 2.5 m. Their model: one block, a front and a back cross aisle of
//          width wc, aisles wa apart centre to centre, places continuous uniform along an aisle and uniform over aisles,
//          picked from the aisle's centre line, the walk on the cross aisles' centre lines (so a traversal is y + wc).
//   [BH]   J.J. Bartholdi III and S.T. Hackman, Warehouse & Distribution Science, version 0.98.1 (2019), chapter 10:
//          routing, the Ratliff-Rosenthal programme; it gives no closed form for the expected tour (searched in full).
// Not read: R.W. Hall (1993), Distance approximations for routing manual pickers in a warehouse, IIE Transactions 25(4),
//   76-87. RV06 Table 2 prints a "Hall" column (S-shape); we quote those numbers second-hand and code nothing of Hall.
//   No published closed form for the return policy or for midpoint was found in what was read; the return form below is
//   derived here from RV06's assumptions (it is exact under them) and is labelled so.
const assert = require("node:assert/strict");
const rc = require("../lib/roomCount");

const binom = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; };
const harmonic = (n) => { let h = 0; for (let i = 1; i <= n; i++) h += 1 / i; return h; };
// RV06 Table 1, simulated there; in closed form (our derivation, equal to their table to 3 decimals): D_i is 2 (1 - the
// expected largest of i + 1 uniform spacings), E_i the expected number of entries of an aisle with i places.
const D = (i) => 2 * (1 - harmonic(i + 1) / (i + 1)), E = (i) => 2 * i / (i + 1);

/** RV06 eq. (1): expected aisles with at least one of m places. */
const aislesVisited = (n, m) => n * (1 - Math.pow((n - 1) / n, m));
/** RV06 pp. 803-804: expected cross-aisle travel, depot at aisle position d (1 = the first aisle, (n + 1) / 2 = the middle). */
function crossTravel(n, m, wa, d) {
  let between = n - 1;
  for (let i = 1; i <= n - 1; i++) between -= 2 * Math.pow(i / n, m);
  let ends = 0;
  for (let i = 1; i <= n; i++) ends += (Math.abs(i - d) + Math.abs(i - n + d - 1)) * (Math.pow(i / n, m) - Math.pow((i - 1) / n, m));
  return wa * between + wa * ends;
}
/** RV06 eqs. (2)-(3): S-shape. y aisle length, wc cross-aisle width; the turn correction C uses y, as printed. */
function sShape(n, y, m, wa, wc, d) {
  let C = 0;
  for (let g = 1; g <= Math.min(n, m); g += 2) {
    let X = 1;
    for (let i = 1; i <= g - 1; i++) X -= Math.pow(-1, i + 1) * binom(g, g - i) * Math.pow((g - i) / g, m);
    const b = m / g;
    C += binom(n, g) * Math.pow(g / n, m) * X * (2 * y * (b / (b + 1)) - y);
  }
  return (y + wc) * aislesVisited(n, m) + C + crossTravel(n, m, wa, d);
}
/** RV06 p. 803: largest gap (their own formula; one aisle alone is in and out from the front). */
function largestGap(n, y, m, wa, wc, d) {
  const p1 = Math.pow(1 / n, m - 1), one = p1 * (2 * y * m / (m + 1) + wc);
  if (m === 1) return one + crossTravel(n, m, wa, d);
  const EA = aislesVisited(n, m), EA2 = (EA - p1) / (1 - p1);
  let mid = 0;
  for (let i = 1; i <= m; i++) mid += binom(m, i) * Math.pow(1 / n, i) * Math.pow((n - 1) / n, m - i) * (y * D(i) + wc * E(i));
  return one + (1 - p1) * 2 * (y + wc) + ((1 - p1) / (1 - Math.pow((n - 1) / n, m))) * (EA2 - 2) * mid + crossTravel(n, m, wa, d);
}
/** Return policy, derived here under RV06's assumptions: every visited aisle in and out from the front to its farthest place. */
function returnPolicy(n, y, m, wa, wf, d) {
  let inside = 0;
  for (let b = 1; b <= m; b++) inside += binom(m, b) * Math.pow(1 / n, b) * Math.pow(1 - 1 / n, m - b) * (wf + 2 * y * b / (b + 1));
  return n * inside + crossTravel(n, m, wa, d);
}

// ---------- random places, walked ----------
// A block: n aisles wa apart, racks y long, a front cross aisle wf wide and a back one wb wide, depot on the front line at
// aisle position d. A place is (aisle 1..n, u = metres from the front end of the rack). Lengths along the centre lines.
function walkers({ n, y, wa, wf, wb, d }) {
  const front = (u) => wf / 2 + u, back = (u) => wb / 2 + (y - u), through = y + (wf + wb) / 2;
  const lateral = (l, r) => wa * ((r - l) + Math.abs(d - l) + Math.abs(r - d));
  const byAisle = (places) => { const m = new Map(); for (const [a, u] of places) { if (!m.has(a)) m.set(a, []); m.get(a).push(u); } return [...m.entries()].sort((p, q) => p[0] - q[0]); };
  return {
    // RV06's S-shape: every visited aisle walked through; with an odd number the last one is in and out from the front.
    S(places) {
      const v = byAisle(places), k = v.length;
      let s = lateral(v[0][0], v[k - 1][0]) + (k - (k % 2)) * through;
      if (k % 2) s += 2 * front(Math.max(...v[k - 1][1]));
      return s;
    },
    // RV06's largest gap: one aisle alone in and out from the front; else the outer two walked through, the others in from
    // the front and from the back up to their largest gap.
    LG(places) {
      const v = byAisle(places), k = v.length;
      if (k === 1) return lateral(v[0][0], v[0][0]) + 2 * front(Math.max(...v[0][1]));
      let s = lateral(v[0][0], v[k - 1][0]) + 2 * through;
      for (const [, us] of v.slice(1, -1)) {
        const u = us.slice().sort((a, b) => a - b), gaps = [u[0], ...u.slice(1).map((x, i) => x - u[i]), y - u[u.length - 1]];
        const g = gaps.indexOf(Math.max(...gaps));
        if (g === 0) s += 2 * back(u[0]); else if (g === u.length) s += 2 * front(u[u.length - 1]); else s += 2 * front(u[g - 1]) + 2 * back(u[g]);
      }
      return s;
    },
    R(places) { const v = byAisle(places); let s = lateral(v[0][0], v[v.length - 1][0]); for (const [, us] of v) s += 2 * front(Math.max(...us)); return s; },
    // The count's own walk (roomCount.tripLength) on the same block: x from the back line, the depot's row as packing.
    count(places) {
      const rows = Array.from({ length: n }, (_, i) => i * wa), ioZ = (d - 1) * wa, ioRow = Number.isInteger(d) ? d - 1 : -1;
      const g = { rows, backX: 0, frontX: wb / 2 + y + wf / 2, span: through, ioZ, ioRow }, stops = new Map();
      for (const [a, u] of places) { const x = wb / 2 + y - u, s = stops.get(a - 1); if (!s) stops.set(a - 1, [x, x]); else { s[0] = Math.min(s[0], x); s[1] = Math.max(s[1], x); } }
      return rc.tripLength(stops, g);
    },
  };
}
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** Mean and standard error of each walker over `tours` random sets of m places; bays: places at bay centres (else continuous). */
function simulate(block, m, tours, seed, bays = 0) {
  const w = walkers(block), r = rng(seed), sums = {}, sq = {}, names = ["S", "LG", "R", "count"];
  for (const k of names) { sums[k] = 0; sq[k] = 0; }
  let countAbove = 0;
  for (let t = 0; t < tours; t++) {
    const places = Array.from({ length: m }, () => [1 + Math.floor(r() * block.n), bays ? (Math.floor(r() * bays) + 0.5) * (block.y / bays) : r() * block.y]);
    const v = {};
    for (const k of names) { v[k] = w[k](places); sums[k] += v[k]; sq[k] += v[k] * v[k]; }
    // The count chooses among walks that include S-shape and return: never longer than either on the same places.
    assert.ok(v.count <= v.S + 1e-9 && v.count <= v.R + 1e-9, `the count walks ${v.count} where S-shape walks ${v.S} and return ${v.R}`);
    if (v.count > v.LG + 1e-9) countAbove++;
  }
  const out = { countAboveLG: countAbove / tours };
  for (const k of names) { const mean = sums[k] / tours; out[k] = { mean, se: Math.sqrt(Math.max(0, sq[k] / tours - mean * mean) / tours) }; }
  return out;
}

// RV06 Table 2 (S-shape) and Table 3 (largest gap, simulation column), wa = wc = 2.5: [y, n, m, depot, S simulated, Hall
// (second-hand), S by their formulas, LG simulated]. Table 3's formula column came out of the PDF's text out of order; the
// eleven numbers found there for the depot at the left are RV06_LG_LEFT, matched to their rows by value.
const RV06 = [
  [10, 7, 1, "Left", 27.0, 18.8, 27.5, 27.0], [10, 7, 1, "Middle", 20.9, 18.8, 21.1, 20.9], [10, 7, 10, "Left", 98.5, 103.7, 99.0, 88.3], [10, 7, 10, "Middle", 97.4, 103.7, 97.7, 87.0],
  [10, 7, 30, "Left", 121.8, 125.6, 122.4, 125.8], [10, 7, 30, "Middle", 121.7, 125.6, 122.3, 125.8], [10, 15, 1, "Left", 46.3, 18.8, 47.5, 46.3], [10, 15, 1, "Middle", 30.9, 18.8, 31.2, 30.9],
  [10, 15, 10, "Left", 159.1, 161.1, 159.6, 137.1], [10, 15, 10, "Middle", 154.4, 161.1, 155.0, 132.5], [10, 15, 30, "Left", 235.2, 240.2, 235.1, 217.3], [10, 15, 30, "Middle", 234.4, 240.2, 234.4, 216.6],
  [30, 7, 10, "Left", 210.5, 223.7, 212.0, 176.7], [30, 7, 10, "Middle", 209.7, 223.7, 210.7, 175.4], [30, 7, 30, "Left", 270.8, 274.3, 272.6, 271.6], [30, 7, 30, "Middle", 270.6, 274.3, 272.6, 271.5],
  [30, 15, 1, "Left", 66.2, 48.8, 67.5, 66.2], [30, 15, 1, "Middle", 50.8, 48.8, 51.2, 50.8], [30, 15, 10, "Left", 309.2, 320.6, 310.6, 240.9], [30, 15, 10, "Middle", 304.4, 320.6, 306.0, 236.3],
  [30, 15, 30, "Left", 501.0, 512.4, 501.2, 432.9], [30, 15, 30, "Middle", 500.2, 512.4, 500.4, 432.2],
];

const RV06_LG_LEFT = [[10, 7, 1, 27.5], [10, 7, 10, 88.8], [10, 7, 30, 127.0], [10, 15, 1, 47.5], [10, 15, 10, 137.7], [10, 15, 30, 217.9],
  [30, 7, 10, 177.6], [30, 7, 30, 272.6], [30, 15, 1, 67.5], [30, 15, 10, 242.1], [30, 15, 30, 432.3]];

/** Table A: the formulas as coded here against RV06's printed numbers, and the walkers here against their simulation. */
function tableA(tours = 3000) {
  const lines = ["| y m | aisles | places | depot | S: RV06 sim / ours | S: RV06 formula / ours | Hall (RV06 Table 2) | LG: RV06 sim / ours | LG formula (ours) | count (ours) |", "|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|"];
  RV06.forEach(([y, n, m, dep, sSim, hall, sF, lgSim], k) => {
    const d = dep === "Left" ? 1 : (n + 1) / 2, block = { n, y, wa: 2.5, wf: 2.5, wb: 2.5, d };
    const sim = simulate(block, m, tours, 100 + k), f = sShape(n, y, m, 2.5, 2.5, d), lg = largestGap(n, y, m, 2.5, 2.5, d);
    assert.ok(Math.abs(f - sF) <= 0.15, `S formula as coded ${f.toFixed(2)} against RV06's ${sF} (${y}, ${n}, ${m}, ${dep})`);
    assert.ok(Math.abs(sim.S.mean - sSim) <= 0.03 * sSim + 3 * sim.S.se, `S simulated here ${sim.S.mean.toFixed(1)} against RV06's ${sSim}`);
    assert.ok(Math.abs(sim.LG.mean - lgSim) <= 0.03 * lgSim + 3 * sim.LG.se, `LG simulated here ${sim.LG.mean.toFixed(1)} against RV06's ${lgSim}`);
    lines.push(`| ${y} | ${n} | ${m} | ${dep} | ${sSim} / ${sim.S.mean.toFixed(1)} | ${sF} / ${f.toFixed(1)} | ${hall} | ${lgSim} / ${sim.LG.mean.toFixed(1)} | ${lg.toFixed(1)} | ${sim.count.mean.toFixed(1)} |`);
  });
  return lines;
}

/**
 * Table B: the count's own rooms (aisles 1.5 m clear, so wa = 2.5 m as in RV06; front cross aisle 2.5 m, back 1.5 m;
 * packing in the middle of the front, RV06's best depot) with the tote's 1 to 4 places and RV06's 10.
 */
function tableB(tours = 4000) {
  const lines = ["| aisles | length m | places | S formula / walked | LG formula / walked | return derived / walked | count, continuous | count, at bay centres | count above LG |", "|---:|---:|---:|---:|---:|---:|---:|---:|---:|"];
  let k = 0;
  for (const n of [5, 8, 12]) for (const bays of [3, 6, 10]) for (const m of [1, 2, 4, 10]) {
    const y = bays * rc.PILOT.bayLen, d = (n + 1) / 2, wc = (rc.PILOT.frontCross + rc.PILOT.backCross) / 2;
    const block = { n, y, wa: 1.5 + 2 * rc.PILOT.faceDepth, wf: rc.PILOT.frontCross, wb: rc.PILOT.backCross, d };
    const sim = simulate(block, m, tours, 500 + k), disc = simulate(block, m, tours, 500 + k, bays);
    const s = sShape(n, y, m, block.wa, wc, d), lg = largestGap(n, y, m, block.wa, wc, d), ret = returnPolicy(n, y, m, block.wa, block.wf, d);
    // The return form is exact under these assumptions: the walk here must agree within the sampling error.
    assert.ok(Math.abs(sim.R.mean - ret) <= 4 * sim.R.se + 1e-9, `return: walked ${sim.R.mean} against ${ret} (${n}, ${y}, ${m})`);
    // S-shape and largest gap: RV06 has one cross-aisle width, here the front is 1 m wider than the back. A lone or last
    // aisle walked in and out from the front costs 0.5 m more than RV06's formula (with wc the mean width) counts.
    assert.ok(Math.abs(sim.S.mean - s) <= 0.03 * s + 0.5 + 3 * sim.S.se, `S-shape: walked ${sim.S.mean} against ${s}`);
    assert.ok(Math.abs(sim.LG.mean - lg) <= 0.04 * lg + 0.5 + 3 * sim.LG.se, `largest gap: walked ${sim.LG.mean} against ${lg}`);
    lines.push(`| ${n} | ${y.toFixed(1)} | ${m} | ${s.toFixed(1)} / ${sim.S.mean.toFixed(1)} | ${lg.toFixed(1)} / ${sim.LG.mean.toFixed(1)} | ${ret.toFixed(1)} / ${sim.R.mean.toFixed(1)} | ${sim.count.mean.toFixed(1)} | ${disc.count.mean.toFixed(1)} | ${(100 * sim.countAboveLG).toFixed(0)} % |`);
    k++;
  }
  return lines;
}

function check() {
  for (const i of [1, 2, 3, 4, 10, 30]) assert.ok(Math.abs(D(i) - { 1: 0.5, 2: 0.778, 3: 0.958, 4: 1.087, 10: 1.451, 30: 1.740 }[i]) < 0.0015 && Math.abs(E(i) - { 1: 1, 2: 1.333, 3: 1.5, 4: 1.6, 10: 1.818, 30: 1.936 }[i]) < 0.0015, `D_${i}, E_${i} against RV06 Table 1`);
  for (const [y, n, m, v] of RV06_LG_LEFT) assert.ok(Math.abs(largestGap(n, y, m, 2.5, 2.5, 1) - v) <= 0.15, `largest gap as coded ${largestGap(n, y, m, 2.5, 2.5, 1).toFixed(2)} against RV06's ${v} (${y}, ${n}, ${m}, left)`);
  const a = tableA(1500), b = tableB(2000);
  console.log(`     RV06's ${RV06.length} rows of Tables 2 and 3 reproduced (S-shape formula to 0.15 m, largest gap formula in ${RV06_LG_LEFT.length} rows to 0.15 m, simulation to 3 %); ${b.length - 2} rooms of the count: return as derived, S-shape and largest gap within 3-4 % (+0.5 m), the count never above S-shape or return`);
}

if (require.main === module) {
  console.log("Table A. RV06's block (wa = wc = 2.5 m)\n" + tableA().join("\n"));
  console.log("\nTable B. The count's block (1.5 m aisles, front 2.5 m, back 1.5 m, packing in the middle of the front)\n" + tableB().join("\n"));
}
module.exports = { check, tableA, tableB, sShape, largestGap, returnPolicy, crossTravel, aislesVisited };
