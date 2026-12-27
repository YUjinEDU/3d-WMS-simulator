// Post hoc, exploratory: the primary family without the units where M3-L1's forklifts deadlocked (15126, 15130).
const fs = require("fs"), path = require("path");
const R = process.argv[2];
const A = require(path.join(R, "scripts/research/analysis"));
const reg = require(path.join(R, "scripts/research/study1_registry"));
const dir = path.join(R, "research/study1/out/confirm");
const DROP = new Set([15126, 15130]);
const units = reg.ROLES.test.units.filter((u) => !DROP.has(u.seed));
const y = (arm) => units.map((u) => JSON.parse(fs.readFileSync(path.join(dir, `${arm}__normal__test__s${u.seed}.json`), "utf8")).primary.linesPerPickerShiftHour);
const FAM = [["M2-L1", "F0"], ["M3-L1", "F0"], ["M3-L1", "M2-L1"]];
const ds = FAM.map(([a, b]) => { const ya = y(a), yb = y(b); return ya.map((x, i) => x - yb[i]); });
const groups = A.groupsOf(units);
const fam = A.family(A.bootstrap(ds, groups, { B: 10000, seed: 780, fixedBlocks: true }), { names: FAM.map(([a, b]) => `${a} - ${b}`) });
for (const c of fam) console.log(`${c.name}: ${c.estimate.toFixed(2)} [${c.simultaneous[0].toFixed(2)}, ${c.simultaneous[1].toFixed(2)}] Holm p ${c.pHolm.toFixed(4)} reject ${c.reject}`);
// and the two units' own differences
for (const s of DROP) { const r = (a) => JSON.parse(fs.readFileSync(path.join(dir, `${a}__normal__test__s${s}.json`), "utf8")).primary.linesPerPickerShiftHour; console.log(`unit ${s}: M3-F0 ${(r("M3-L1") - r("F0")).toFixed(2)}, M3-M2 ${(r("M3-L1") - r("M2-L1")).toFixed(2)}`); }
