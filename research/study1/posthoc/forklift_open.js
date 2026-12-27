// Post hoc, exploratory: runs whose forklift stall is still open at the run end (the frozen failure rule counts
// picker stalls only), per arm, and the paired M3-L1 - F0 difference with item 10's procedure (pilot.failurePaired:
// panel bootstrap, blocks fixed, seed 777). Also forced back-offs in the window per M3-L1 run. Reads sealed records only.
//   node research/study1/posthoc/forklift_open.js <repo>
const fs = require("fs"), path = require("path");
const R = process.argv[2] || process.cwd();
const A = require(path.join(R, "scripts/research/analysis"));
const reg = require(path.join(R, "scripts/research/study1_registry"));
const dir = path.join(R, "research/study1/out/confirm");
const units = reg.ROLES.test.units, groups = A.groupsOf(units);
const load = (arm, s) => JSON.parse(fs.readFileSync(path.join(dir, `${arm}__normal__test__s${s}.json`), "utf8"));
const openFL = (r) => { const S = r.stalls || {}; const f = (eps) => (eps || []).filter((x) => /^FL/.test(x.agent) && x.end == null).length; return { watch: f(S.watch), xy: f(S.xy) }; };
const ind = {};
for (const arm of ["F0", "M1-L1", "M2-L1", "M3-L1"]) {
  ind[arm] = units.map((u) => { const o = openFL(load(arm, u.seed)); return o.watch > 0 || o.xy > 0 ? 1 : 0; });
  const det = units.map((u) => openFL(load(arm, u.seed)));
  console.log(arm, "runs with an open forklift stall:", ind[arm].reduce((a, b) => a + b, 0),
    "units", units.filter((_, i) => ind[arm][i]).map((u) => `${u.seed}(${u.blockId})`).join(" ") || "-",
    "| watch", det.filter((x) => x.watch).length, "xy", det.filter((x) => x.xy).length);
}
const d = ind["M3-L1"].map((x, i) => x - ind.F0[i]);
const f = A.family(A.bootstrap([d], groups, { B: 10000, seed: 777, fixedBlocks: true }))[0];
console.log(`M3-L1 - F0, open forklift stall: ${f.estimate.toFixed(3)} [${f.marginal[0].toFixed(3)}, ${f.marginal[1].toFixed(3)}]`);
const bo = units.map((u) => { const s = load("M3-L1", u.seed).secondary.forcedBackoffs; return [u.seed, s ? s.inWindow : null]; });
const top = bo.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 4);
const rest = bo.filter(([s]) => s !== 15126 && s !== 15130).map(([, v]) => v);
console.log("M3-L1 forced back-offs in window: mean", A.mean(bo.map(([, v]) => v)).toFixed(3), "top", JSON.stringify(top), "mean without 15126/15130", A.mean(rest).toFixed(3));
