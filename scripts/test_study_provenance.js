#!/usr/bin/env node
"use strict";
// Provenance of study-1 run records (scripts/research/provenance.js, the skip block of run_arm.runMatrix, the
// registry roles). Short runs (0.4 h) into a temporary directory; nothing under research/ is touched.
// Rejected, each checked: a changed coefficient, a changed source file, a wrong role (dev seed in a tune matrix,
// tune seed in a dev matrix, test seeds unit and legacy, a seed on the wrong partition), a missing manifest, an
// edited record, and pilot --analyse-only without its raw records (refuses and writes nothing).
//   node scripts/test_study_provenance.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { runMatrix, outName } = require("./research/run_arm");
const prov = require("./research/provenance");
const reg = require("./research/study1_registry");

const REPO = path.resolve(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "study-prov-"));
const devSeed = reg.ROLES.dev.seeds[0], tuneSeed = reg.ROLES.tune.seeds[0];
const base = { tape: "train", tapeDays: 12, hours: 0.4, warmupMin: 2, pickers: 6, strategy: "RANDOM", entries: false, dispatchLog: false, role: "dev" };
const m1 = { M1: { kernelSec: 30.91, sameDirWeight: 0.1223, secPerUnit: 21.45, capSec: 236.1 } };
const rejects = async (fn, re, label) => {
  let err = null;
  try { await fn(); } catch (e) { err = e; }
  assert(err, `${label}: not rejected`);
  assert(re.test(String(err.message)), `${label}: rejected for the wrong reason: ${err.message}`);
  console.log(`${label}: rejected (${String(err.message).split("\n")[0].slice(0, 120)})  ok`);
};

(async () => {
  // Registry: blocks disjoint and balanced (asserted on load), the cut matches the frozen counts.
  const tapes = require("./research/wave_tapes").buildTapes(require("../data/waves.json"));
  reg.checkAgainstTapes(tapes);
  const tA = tapes.pick("train", devSeed, 12), tB = tapes.pick("train", reg.ROLES.dev.seeds[3], 12);
  assert.equal(tA.blockId, "train-b00"); assert.equal(tB.blockId, "train-b02");
  assert.equal(tapes.pick("train", reg.ROLES.dev.seeds[1], 12).hash, tA.hash, "two seeds of one block must get the same tape");
  console.log(`registry: ${reg.UNITS.length} units, dev seed ${devSeed} -> ${tA.blockId} (${tA.days[0]}..${tA.days[tA.days.length - 1]}, ${tA.waves.length} waves)  ok`);

  const job = { ...base, arm: "M1-L2", seed: devSeed, tuning: m1 };
  const f0 = { ...base, arm: "F0", seed: devSeed };
  const r = await runMatrix([job, f0], tmp, { jobs: 2, quiet: true, role: "dev" });
  assert.equal(r.done, 2, `runs: ${JSON.stringify(r)}`);
  const file = path.join(tmp, outName(job));
  assert(fs.existsSync(prov.sidecarOf(file)), "no manifest sealed");
  assert(prov.check(file, prov.expected(job)).ok, "fresh record does not verify");
  const again = await runMatrix([job, f0], tmp, { jobs: 2, quiet: true, role: "dev" });
  assert.equal(again.skipped, 2, "a verified record should be reused");
  console.log("seal and reuse: both records sealed, verified and reused on the second call  ok");

  // 1. Changed coefficient: same file name, different tuning.
  const job2 = { ...job, tuning: { M1: { ...m1.M1, secPerUnit: 22 } } };
  const c1 = prov.check(file, prov.expected(job2));
  assert(!c1.ok && c1.fields.includes("coefficients"), JSON.stringify(c1));
  await rejects(() => runMatrix([job2], tmp, { jobs: 1, quiet: true, role: "dev" }), /refused.*manifest differs \(coefficients\)/s, "changed coefficient");
  // ...and a changed tuning FILE (no inline tuning) is a coefficient change too.
  const tf = path.join(tmp, "tuned.json");
  fs.writeFileSync(tf, JSON.stringify({ selected: { "M1-L2": m1.M1 } }));
  const jf = { ...base, arm: "M1-L2", seed: devSeed, tuningFile: tf, outDir: path.join(tmp, "tf") };
  await runMatrix([jf], tmp, { jobs: 1, quiet: true, role: "dev" });
  fs.writeFileSync(tf, JSON.stringify({ selected: { "M1-L2": { ...m1.M1, capSec: 100 } } }));
  await rejects(() => runMatrix([jf], tmp, { jobs: 1, quiet: true, role: "dev" }), /coefficients/, "changed coefficient in the tuning file");

  // ...and so is a changed matched set (tuned_matched.json, read by M1f-*/M2f-*), and a changed clock offset.
  const mf = path.join(tmp, "tuned_matched.json");
  fs.writeFileSync(mf, JSON.stringify({ selected: { M2f: { waitScale: 1.5, setupSd: 57, speedSd: 0.15, floorAtNow: true } } }));
  const jm = { ...base, arm: "M2f-L1", seed: devSeed, matchedTuningFile: mf, outDir: path.join(tmp, "mf") };
  await runMatrix([jm], tmp, { jobs: 1, quiet: true, role: "dev" });
  const cm = prov.check(path.join(tmp, "mf", outName(jm)), prov.expected({ ...jm, clockOffsetSec: 30 }));
  assert(!cm.ok && cm.fields.includes("clockOffsetSec"), JSON.stringify(cm));
  console.log("changed clock offset: refused (clockOffsetSec)  ok");
  fs.writeFileSync(mf, JSON.stringify({ selected: { M2f: { waitScale: 0.9, setupSd: 57, speedSd: 0.15, floorAtNow: true } } }));
  await rejects(() => runMatrix([jm], tmp, { jobs: 1, quiet: true, role: "dev" }), /coefficients/, "changed matched set in tuned_matched.json");

  // Single-run CLI and --child: role checked, record sealed, an existing record with another manifest refused.
  const RA = path.join(__dirname, "research", "run_arm.js");
  const single = path.join(tmp, "single.json");
  const cli = (...a) => spawnSync(process.execPath, [RA, "--arm", "F0", "--seed", String(devSeed), "--tape", "train", "--hours", "0.4", "--warmup-min", "2", "--no-entries", "--out", single, ...a], { encoding: "utf8" });
  let q = cli();
  assert.equal(q.status, 0, q.stderr);
  assert(prov.check(single, prov.expected({ arm: "F0", seed: devSeed, tape: "train", tapeDays: 12, hours: 0.4, warmupMin: 2, pickers: 6, strategy: "RANDOM", mode: "normal", entries: false, role: "dev" })).ok, "single run not sealed");
  q = cli();
  assert(q.status === 0 && /reusing verified/.test(q.stderr), "single run did not reuse its verified record");
  q = cli("--pickers", "5");
  assert(q.status !== 0 && /refusing existing/.test(q.stderr), "single run overwrote a record with another manifest");
  q = cli("--role", "tune");
  assert(q.status !== 0 && /belongs to role dev/.test(q.stderr), "single run accepted a wrong role");
  q = spawnSync(process.execPath, [RA, "--child", JSON.stringify({ ...f0, role: "tune" }), "--out", path.join(tmp, "child.json")], { encoding: "utf8" });
  assert(q.status !== 0 && !fs.existsSync(path.join(tmp, "child.json")), "--child ran a job outside its role");
  console.log("single run and --child: sealed, reused when verified, refused with another manifest or a wrong role  ok");

  // Stale fit outputs: a static table fitted on other seeds is refused for a study unit, recorded as stale otherwise.
  const st = path.join(tmp, "static.json");
  fs.writeFileSync(st, JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(REPO, "research/study1/static_table.json"), "utf8")), fittedOn: { arm: "F0", tape: "train", seeds: reg.LEGACY.fit.seeds, hours: 4 } }));
  const { buildArmPolicy } = require("./research/run_arm");
  await rejects(async () => buildArmPolicy({ arm: "static", seed: devSeed, tape: "train", staticFile: st }), /not the current fit role/, "stale static table on a study unit");
  assert.equal(buildArmPolicy({ arm: "static", seed: 1003, tape: "train", staticFile: st }).inputs.staticStale, true);
  fs.writeFileSync(st, JSON.stringify({ ...JSON.parse(fs.readFileSync(st, "utf8")), fittedOn: { arm: "F0", role: "fit", tape: "train", seeds: reg.ROLES.fit.seeds, blocks: reg.ROLES.fit.blocks, hours: 4 } }));
  assert.equal(buildArmPolicy({ arm: "static", seed: devSeed, tape: "train", staticFile: st }).inputs.staticStale, false);
  // The donor bank goes through the same check (refusal only; a bank that passes needs a real fit to build a policy).
  const bank = path.join(tmp, "bank.json");
  fs.writeFileSync(bank, JSON.stringify({ fittedOn: { arm: "F0", tape: "train", seeds: reg.LEGACY.fit.seeds, hours: 4 }, donors: [] }));
  await rejects(async () => buildArmPolicy({ arm: "shuffled", seed: devSeed, tape: "train", bankFile: bank }), /bank\.json was fitted on .*not the current fit role/, "stale donor bank on a study unit");
  console.log("stale fit: legacy-fit static table and donor bank refused for a study unit, static flagged stale for a legacy seed, accepted when fitted on the current fit role  ok");

  // 2. Changed source file: the tree hash moves with one byte of one file, and a manifest with another source hash
  //    is refused.
  const copy = path.join(tmp, "tree");
  for (const d of prov.SOURCE_DIRS) fs.cpSync(path.join(REPO, d), path.join(copy, d), { recursive: true });
  for (const f of prov.SOURCE_FILES) { fs.mkdirSync(path.dirname(path.join(copy, f)), { recursive: true }); fs.cpSync(path.join(REPO, f), path.join(copy, f)); }
  const h0 = prov.sourceHash({ root: copy }).hash;
  assert.equal(h0, prov.sourceHash({ fresh: true }).hash, "copied tree should hash like the repository");
  const victim = path.join(copy, "src/core/sim/planning/predictors.js");
  fs.appendFileSync(victim, "\n// changed\n");
  const h1 = prov.sourceHash({ root: copy }).hash;
  assert.notEqual(h1, h0, "source hash did not change with a source file");
  // The detector that classifies failed runs and the trainer are part of the tree too.
  for (const f of prov.SOURCE_FILES) {
    const before = prov.sourceHash({ root: copy }).hash;
    fs.appendFileSync(path.join(copy, f), "\n");
    assert.notEqual(prov.sourceHash({ root: copy }).hash, before, `source hash did not change with ${f}`);
  }
  const c2 = prov.check(file, { ...prov.expected(job), source: h1 });
  assert(!c2.ok && c2.fields.includes("source"), JSON.stringify(c2));
  console.log(`changed source file: tree hash ${h0} -> ${h1}; cached record refused (fields: ${c2.fields.join(", ")})  ok`);

  // 3. Wrong role.
  await rejects(() => runMatrix([{ ...f0 }], tmp, { jobs: 1, quiet: true, role: "tune" }), /role/, "dev job in a tune matrix");
  await rejects(() => runMatrix([{ ...f0, role: undefined }], tmp, { jobs: 1, quiet: true, role: "tune" }), /belongs to role dev, not tune/, "dev seed (no job role) in a tune matrix");
  await rejects(() => runMatrix([{ ...base, role: "tune", tape: "val", arm: "F0", seed: tuneSeed }], tmp, { jobs: 1, quiet: true, role: "dev" }), /role/, "tune seed in a dev matrix");
  await rejects(() => runMatrix([{ ...base, role: undefined, arm: "F0", seed: tuneSeed, tape: "train" }], tmp, { jobs: 1, quiet: true }), /val unit|not train/, "tune seed on the train partition");
  await rejects(() => runMatrix([{ ...base, role: undefined, tape: "test", arm: "F0", seed: reg.ROLES.test.seeds[0] }], tmp, { jobs: 1, quiet: true }), /test/, "test unit seed");
  await rejects(() => runMatrix([{ ...base, role: undefined, tape: "train", arm: "F0", seed: 5001 }], tmp, { jobs: 1, quiet: true }), /reserved/, "legacy test seed");
  // The test role opens only through confirm.js's token (study1_registry.assertConfirmatory), and then only for
  // registered test units on the test partition; development roles still refuse the test partition.
  assert.throws(() => reg.assertRole("test", reg.ROLES.test.seeds[0], "test"), /not runnable from development scripts/, "test role without the token");
  process.env.STUDY1_CONFIRMATORY = reg.CONFIRM_TOKEN;
  try {
    assert.equal(reg.assertRole("test", reg.ROLES.test.seeds[0], "test").role, "test");
    assert.throws(() => reg.assertRole("test", reg.ROLES.dev.seeds[0], "test"), /not a registered test unit/, "dev seed as a test unit");
    assert.throws(() => reg.assertRole("test", reg.ROLES.test.seeds[0], "train"), /test partition/, "test unit on the train partition");
    assert.throws(() => reg.assertRole("dev", reg.ROLES.test.seeds[0], "test"), /never use the test partition/, "dev role on the test partition");
    assert.throws(() => reg.assertRole("legacy-test", 5001, "test"), /never use the test partition|reserved/, "legacy test seed with the token");
  } finally { delete process.env.STUDY1_CONFIRMATORY; }
  assert.throws(() => reg.assertRole("test", reg.ROLES.test.seeds[0], "test"), /not runnable/, "token removed");
  console.log("test role: refused without the confirm.js token; with it only registered test units on the test partition  ok");
  await rejects(async () => tapes.pick("val", devSeed, 12), /registered to a train block/, "dev seed asked for a validation tape");
  await rejects(() => runMatrix([f0, { ...base, role: undefined, tape: "val", arm: "F0", seed: tuneSeed }], tmp, { jobs: 1, quiet: true }), /one role per matrix/, "mixed roles in one matrix");
  // A sealed record checked under another role is refused (the role is in the manifest).
  const c3 = prov.check(path.join(tmp, outName(f0)), prov.expected({ ...f0, role: "fit" }));
  assert(!c3.ok && c3.fields.includes("role"), JSON.stringify(c3));
  console.log("record checked under another role: refused (role)  ok");

  // 4. Missing manifest and an edited record.
  const f0file = path.join(tmp, outName(f0));
  const side = fs.readFileSync(prov.sidecarOf(f0file));
  fs.unlinkSync(prov.sidecarOf(f0file));
  await rejects(() => runMatrix([f0], tmp, { jobs: 1, quiet: true, role: "dev" }), /missing manifest/, "missing manifest");
  fs.writeFileSync(prov.sidecarOf(f0file), side);
  const rec = JSON.parse(fs.readFileSync(f0file, "utf8")); rec.primary.linesPerPickerShiftHour += 1; fs.writeFileSync(f0file, JSON.stringify(rec));
  await rejects(() => runMatrix([f0], tmp, { jobs: 1, quiet: true, role: "dev" }), /output bytes changed/, "edited record");
  await rejects(async () => prov.loadVerified(f0file, prov.expected(f0)), /refusing/, "loadVerified on an edited record");

  // 4b. A run whose seal fails (the sidecar path is a directory here) is set aside and runs on the second call, which is
  //     what confirm.js relies on for its one rerun.
  const again2 = path.join(tmp, "rerun"), rf = path.join(again2, outName(f0));
  fs.mkdirSync(prov.sidecarOf(rf), { recursive: true });
  const r1 = await runMatrix([f0], again2, { jobs: 1, quiet: true, role: "dev" });
  assert.deepEqual([r1.done, r1.failed], [0, 1], "a run that cannot be sealed must fail");
  assert(fs.existsSync(rf + ".failed") && !fs.existsSync(rf), "the unsealed record was not set aside");
  const r2 = await runMatrix([f0], again2, { jobs: 1, quiet: true, role: "dev" });
  assert.deepEqual([r2.done, r2.failed], [1, 0], "the second call must run the failed job again");
  assert(prov.check(rf, prov.expected(f0)).ok);
  console.log("failed seal: record set aside, the second call runs the job again and seals it  ok");

  // 5. pilot --analyse-only without its raw records refuses and writes nothing.
  const sum = path.join(tmp, "pilot_summary.json");
  const p = spawnSync(process.execPath, [path.join(__dirname, "research", "pilot.js"), "--analyse-only", "--summary", sum], { encoding: "utf8" });
  assert.notEqual(p.status, 0, "pilot --analyse-only succeeded without raw records");
  assert(!fs.existsSync(sum), "pilot --analyse-only wrote a summary without raw records");
  console.log(`pilot --analyse-only without raw records: exit ${p.status}, nothing written (${(p.stderr.match(/Error: [^\n]*/) || [""])[0].slice(0, 90)})  ok`);

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log("test_study_provenance: PASS");
})().catch((e) => { console.error(e); process.exit(1); });
