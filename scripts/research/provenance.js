"use strict";
// Provenance of study-1 run records (docs/study1/harness-2b.md, review finding 3).
//
// A run record `<name>.json` is reusable only if its sidecar `<name>.json.manifest` exists and its manifest
// equals the manifest the caller expects now, and the record's bytes still hash to what the sidecar says.
// The manifest binds:
//   source       sha256 over every file under src/core and scripts/research, the movement watch that classifies
//                failed runs and the M3 trainer (path + bytes, CRLF as LF, sorted)
//   node         process.version
//   data         hashes of data/waves.json, data/footwear.json, data/cad_layout.json
//   arm, mode    and the arm's coefficients exactly as run_arm.tuningFor resolves them (inline tuning, the matched
//                set of tuned_matched.json, the selected entry of tuned.json, or defaults), the hash of the file
//                they came from, and the hash of the static table / donor bank the arm reads; clockOffsetSec
//   seed, role   the registered role the script was started with (scripts/research/study1_registry.js)
//   tape         partition, block id and content hash of the waves handed to the simulator
//   run shape    hours, warm-up, pickers, strategy, forklifts, packers, bin, entries, dispatch log, probes, watch
// `seal` writes the sidecar after a run, after checking that the record itself agrees with the manifest
// (seed, arm, mode, hours, tape days, resolved tuning). Nothing is ever reused on a filename match alone.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { isDeepStrictEqual } = require("node:util");

const REPO = path.resolve(__dirname, "..", "..");
const SOURCE_DIRS = ["src/core", "scripts/research"];
const SOURCE_FILES = ["scripts/lib/movementWatch.js", "research/m3/train_m3.py"];
const DATA_FILES = ["data/waves.json", "data/footwear.json", "data/cad_layout.json"];
const MANIFEST_VERSION = 1;

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(",")}]` : v && typeof v === "object"
  ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + canon(v[k])).join(",")}}` : JSON.stringify(v));
const fileSha = (f) => (fs.existsSync(f) ? sha(fs.readFileSync(f)).slice(0, 16) : null);
const lf = (buf) => Buffer.from(buf.toString("latin1").replace(/\r\n/g, "\n"), "latin1");

let _source = null;
function sourceHash({ fresh = false, root = REPO, dirs = SOURCE_DIRS } = {}) {
  if (_source && !fresh && root === REPO && dirs === SOURCE_DIRS) return _source;
  const h = crypto.createHash("sha256");
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const r = d + "/" + e.name; if (e.isDirectory()) walk(r); else if (e.isFile()) files.push(r); } };
  for (const d of dirs) walk(d);
  if (dirs === SOURCE_DIRS) files.push(...SOURCE_FILES);
  // Line endings are normalised (CRLF -> LF) so checkouts with other autocrlf settings hash the same.
  for (const f of files.sort()) { h.update(f + "\0"); h.update(lf(fs.readFileSync(path.join(root, f)))); h.update("\0"); }
  const out = { hash: h.digest("hex").slice(0, 20), files: files.length };
  if (root === REPO && dirs === SOURCE_DIRS) _source = out;
  return out;
}

let _data = null;
function dataHash() { return _data || (_data = Object.fromEntries(DATA_FILES.map((f) => [f, fileSha(path.join(REPO, f))]))); }

let _tapes = null;
function tapeOf(job) {
  if (!job.tape) return null;
  if (!_tapes) _tapes = require("./wave_tapes").buildTapes(require("../../data/waves.json"));
  const t = _tapes.pick(job.tape, Number(job.seed), Number(job.tapeDays ?? 12));
  return { part: t.part, id: t.blockId, hash: t.hash, days: t.days };
}

// The arm's coefficients exactly as run_arm resolves them (run_arm.tuningFor itself: inline tuning, the matched
// set of tuned_matched.json for M1f-*/M2f-*, or the selected entry of tuned.json), plus the hash of the file each
// came from and of the static table / donor bank the arm reads. `seal` compares the coefficients with the record.
function coefficientsOf(job) {
  const { DEFAULTS, REFERENCE, tuningFor } = require("./run_arm");
  if (REFERENCE.includes(job.arm)) return { tuning: null, inputs: {} };
  const cfg = { ...DEFAULTS, ...job };
  const t = tuningFor(job.arm, cfg);
  const inputs = {};
  if (t.source.endsWith("tuned_matched.json")) inputs.matchedTuningFile = fileSha(cfg.matchedTuningFile);
  else if (t.source !== "inline" && t.source !== "defaults") inputs.tuningFile = fileSha(cfg.tuningFile);
  if (job.arm === "static") inputs.staticTable = fileSha(cfg.staticFile);
  if (job.arm === "shuffled") inputs.donorBank = fileSha(cfg.bankFile);
  if (job.arm === "M3-L1") inputs.m3Model = fileSha(cfg.m3File);
  return { tuning: t.tuning, source: t.source, inputs };
}

function expected(job, { role } = {}) {
  const r = role || job.role;
  if (!r) throw new Error(`provenance: job ${job.arm}/${job.seed} has no role`);
  const { DEFAULTS } = require("./run_arm");
  const c = { ...DEFAULTS, ...job };
  const tape = tapeOf(c);
  const co = coefficientsOf(c);
  return {
    v: MANIFEST_VERSION, source: sourceHash().hash, node: process.version, data: dataHash(),
    arm: c.arm, mode: c.mode || "normal", coefficients: co.tuning, inputs: co.inputs,
    seed: Number(c.seed), role: r, tape: tape ? { part: tape.part, id: tape.id, hash: tape.hash } : null,
    hours: Number(c.hours), warmupMin: Number(c.warmupMin), pickers: Number(c.pickers), strategy: c.strategy,
    forklifts: Number(c.forklifts), packers: Number(c.packers), binMin: Number(c.binMin), entries: c.entries !== false,
    dispatchLog: c.dispatchLog !== false,
    // harness 2A: the executed-clock correction the arm scores with, and the observation-only probes.
    clockOffsetSec: c.clockOffsetSec == null ? null : Number(c.clockOffsetSec), probes: c.probes !== false, watch: c.watch !== false,
  };
}
const manifestHash = (m) => sha(canon(m)).slice(0, 20);
const sidecarOf = (file) => file + ".manifest"; // not *.json, so directory scans of records skip it

// Which manifest fields differ (top level, plus tape/coefficients detail) - for the refusal message.
function diffFields(a, b) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  return [...keys].filter((k) => canon(a && a[k]) !== canon(b && b[k]));
}

// { ok, reason, fields } for an existing cached record against the expected manifest.
function check(file, exp) {
  if (!fs.existsSync(file)) return { ok: false, reason: "missing output", fields: [] };
  const sc = sidecarOf(file);
  if (!fs.existsSync(sc)) return { ok: false, reason: "missing manifest", fields: [] };
  let side;
  try { side = JSON.parse(fs.readFileSync(sc, "utf8")); } catch (e) { return { ok: false, reason: "unreadable manifest", fields: [] }; }
  if (side.manifestHash !== manifestHash(side.manifest)) return { ok: false, reason: "manifest hash does not match its manifest", fields: [] };
  if (side.output !== fileSha(file)) return { ok: false, reason: "output bytes changed since sealing", fields: [] };
  if (side.manifestHash !== manifestHash(exp)) return { ok: false, reason: "manifest differs", fields: diffFields(side.manifest, exp) };
  return { ok: true, manifestHash: side.manifestHash };
}

// After a run: the record must agree with the manifest, then the sidecar is written.
function seal(file, exp) {
  const rec = JSON.parse(fs.readFileSync(file, "utf8"));
  const bad = [];
  if (rec.cfg.seed !== exp.seed) bad.push("seed");
  if (rec.cfg.arm !== exp.arm) bad.push("arm");
  if ((rec.cfg.mode || "normal") !== exp.mode) bad.push("mode");
  if (rec.cfg.hours !== exp.hours) bad.push("hours");
  if (exp.tape && (!rec.tape || rec.tape.part !== exp.tape.part)) bad.push("tape.part");
  if (exp.tape && rec.tape && !isDeepStrictEqual(rec.tape.days, tapeOf({ tape: exp.tape.part, seed: exp.seed }).days)) bad.push("tape.days");
  if (exp.coefficients !== null && !isDeepStrictEqual(rec.tuning && rec.tuning.tuning, exp.coefficients)) bad.push("coefficients");
  if (bad.length) throw new Error(`provenance: ${path.basename(file)} disagrees with its manifest on ${bad.join(", ")}`);
  const side = { manifest: exp, manifestHash: manifestHash(exp), output: fileSha(file), sealedAt: new Date().toISOString() };
  fs.writeFileSync(sidecarOf(file), JSON.stringify(side, null, 1));
  return side.manifestHash;
}

// A run that failed after writing its output leaves a record no manifest vouches for. It is kept as `<name>.json.failed`
// (with its sidecar), so that a second call of the matrix runs the job again instead of refusing the leftover.
function setAside(file) {
  for (const f of [file, sidecarOf(file)]) if (fs.existsSync(f)) { fs.rmSync(f + ".failed", { recursive: true, force: true }); fs.renameSync(f, f + ".failed"); }
}

// Load a record for analysis: throws unless present and verified. Returns { rec, manifestHash }.
function loadVerified(file, exp) {
  const c = check(file, exp);
  if (!c.ok) throw new Error(`provenance: refusing ${path.relative(REPO, file)}: ${c.reason}${c.fields.length ? " (" + c.fields.join(", ") + ")" : ""}`);
  return { rec: JSON.parse(fs.readFileSync(file, "utf8")), manifestHash: c.manifestHash };
}

// A script started with `role` refuses jobs outside it (seed and tape partition, scripts/research/study1_registry.js).
function assertJobRole(job, role) {
  const reg = require("./study1_registry");
  const r = role || job.role || reg.roleOf(job.seed);
  if (job.role && role && job.role !== role) throw new Error(`provenance: job role ${job.role} in a ${role} matrix`);
  reg.assertRole(r, Number(job.seed), job.tape);
  return r;
}

module.exports = { sourceHash, dataHash, tapeOf, coefficientsOf, expected, manifestHash, check, seal, setAside, loadVerified, assertJobRole, sidecarOf, canon, SOURCE_DIRS, SOURCE_FILES };
