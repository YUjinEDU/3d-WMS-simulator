// Post hoc, exploratory: M3's replenishment-lead guardrail on the units where it is defined. Reads sealed records only.
const fs = require("fs"), path = require("path");
const R = process.argv[2];
const { runSummary } = require(path.join(R, "scripts/research/run_arm"));
const A = require(path.join(R, "scripts/research/analysis"));
const reg = require(path.join(R, "scripts/research/study1_registry"));
const dir = path.join(R, "research/study1/out/confirm");
const units = reg.ROLES.test.units;
const load = (arm, s) => JSON.parse(fs.readFileSync(path.join(dir, `${arm}__normal__test__s${s}.json`), "utf8"));
const rows = [];
for (const u of units) {
  const m = runSummary(load("M3-L1", u.seed)), f = runSummary(load("F0", u.seed));
  rows.push({ u, m: m.replenLeadMedian, f: f.replenLeadMedian, mRaw: m, fRaw: f });
}
const bad = rows.filter((r) => r.m == null || r.f == null);
for (const r of bad) {
  const keys = Object.keys(r.mRaw).filter((k) => /replen/i.test(k));
  console.log(`unit ${r.u.seed} ${r.u.blockId}: M3 median ${r.m}, F0 median ${r.f}`, JSON.stringify(Object.fromEntries(keys.map((k) => [k, r.mRaw[k]]))).slice(0, 300), "| F0", JSON.stringify(Object.fromEntries(keys.map((k) => [k, r.fRaw[k]]))).slice(0, 300));
}
const ok = rows.filter((r) => r.m != null && r.f != null);
const d = ok.map((r) => r.m - r.f), base = A.mean(ok.map((r) => r.f));
const keep = units.map((u) => ok.some((r) => r.u.seed === u.seed));
const groups = A.groupsOf(units.filter((_, i) => keep[i]));
const fam = A.family(A.bootstrap([d], groups, { B: 10000, seed: 781, fixedBlocks: true }))[0];
console.log(`M3-L1 replen lead (KM median) on ${ok.length} units: ${A.mean(d).toFixed(2)} s [${fam.marginal[0].toFixed(2)}, ${fam.marginal[1].toFixed(2)}], F0 ${base.toFixed(1)} s, rel ${(100 * A.mean(d) / base).toFixed(2)}%`);
