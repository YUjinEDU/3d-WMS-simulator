#!/usr/bin/env node
// RNG isolation test (step 5). In verify.sh since stage 2 turned isolated streams on.
//
// For a fixed seed, change one factor and check that every random consumer unrelated to it receives the
// same values as before. Draw COUNTS may legitimately differ (a different factor means different events
// in a fixed horizon), so each consumer's sequence is compared on the common prefix; the first diverging
// index is reported.
//
// Draws are attributed to the CONSUMER that received them (caller frame in WarehouseSim.js, src/core/sim/subsystems/ or
// InformationLayer.js, classified by function name and source text; see docs/sim/rng-streams-plan.md), not
// to the stream that produced them. Comparing per stream would pass by construction once streams are
// hash-seeded, even if a call site were wired to the wrong stream.
//
// Draw sources, whichever the sim uses:
//   - rngStreams draw tap (stage 2): every draw from createStreams, with the stream key's entity
//     ("pick.time#P3" -> entity P3) appended to the consumer name;
//   - legacy single stream: an accessor on sim.rng wraps whatever reset() assigns (no entity known).
// Plus consumer-side fingerprints that need no draw tap: each picker's speed factor, and per pick the
// slot-independent components search*pickFactor and scan*pickFactor (onPickerPickComplete), keyed by the
// stop's task key.
//
// Event-keyed draws (rngStreams event()/stockEvent(): pick time and interruptions per picker and task,
// dispatch draws per picker and trip, phantom stock per cell) are compared by matching event key, not by
// index: a factor may change WHICH tasks a picker gets, but a task both runs give to the same picker must
// get the same values. A keyed consumer drawn in both runs with no event in common fails, so a broken key
// cannot pass by never matching.
//
// Wiring check (draw tap only): every draw must come from the stream named after the consumer that
// received it, and a per-picker consumer must draw from a stream with a picker entity. Sequence comparison
// alone cannot see a site that draws from a shared or another consumer's stream when it is that stream's
// only user (the values are the same in every run, whoever draws them), so such draws fail here.
//
// Usage: node scripts/test_rng_isolation.js [--seed 9173] [--minutes 240] [--rng isolated|legacy] [--verbose]

const fs = require("node:fs");
const path = require("node:path");
const rngStreams = require("../src/core/sim/rngStreams");
const { WarehouseSim, buildHeadlessLayout } = require("../src/core/sim");
const { buildDefaultParams, pickScale } = require("../src/core/sim/parameters");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }

function arg(name, fallback) {
  const i = process.argv.indexOf("--" + name);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
}
const SEED = Number(arg("seed", 9173));
const MINUTES = Number(arg("minutes", 240));
const VERBOSE = process.argv.includes("--verbose");
const RNG_MODE = arg("rng", null); // omitted: the sim's default
const FLOW = arg("flow", null); // packing flow (packFlow); omitted: the sim's default
const STRATEGY = "CLASS-BASED";
const BASE = { pickerCount: 6, packStationCount: 4, forkliftCount: 2 };

// ---- consumer classification -------------------------------------------------------------------
// Order matters: first match wins. `perPicker` marks consumers that must be drawn per picker entity;
// without an entity on the draw (legacy) they can only be compared in aggregate.
const CONSUMERS = [
  { name: "wms.phantomInitial", text: /phantomRate/ },
  { name: "picker.speed", text: /pickerSpeedSd/, perPicker: true },
  { name: "wave.verbalShort", text: /verbalReportOnlyProb/ },
  { name: "inbound.truckLate", text: /truckLateProb/ },
  { name: "inbound.asnMismatch", text: /asnMismatchProb/ },
  { name: "inbound.qc", text: /qcRemaining/ },
  { name: "dispatch.routeDeviation", text: /routeDeviationProb/, perPicker: true },
  { name: "dispatch.paperFallback", text: /paperFallbackProb/, perPicker: true },
  { name: "dispatch.waveSetup", text: /waveSetupTime/, perPicker: true },
  { name: "pick.wrongScan", text: /wrongScanProb/, perPicker: true },
  { name: "pick.unrecordedMove", text: /unrecordedMoveProb/, perPicker: true },
  { name: "pick.batchConfirm", text: /batchConfirmProb/, perPicker: true },
  { name: "pick.damage", text: /damageProb/, perPicker: true },
  { name: "pick.misPick", text: /misPickProb/, perPicker: true },
  { name: "pick.batchCancel", text: /batchCancelProb/, perPicker: true },
  { name: "pick.time", text: /samplePickComponents/, perPicker: true },
  { name: "pack.time", text: /packTimeRework|packTimeSimple|\b40, 58, 82\b/ },
  { name: "outbound.wrap", fn: /sampleWrapTime/ },
  { name: "yard.arrival", text: /"yard\.arrival"/ }, // flow "line": one draw per scheduled pickup or order
  { name: "yard.arrival", fn: /planPickup/ },
  { name: "outbound.truckLate", text: /tr\.late\s*=/ },
];
const PER_PICKER = new Set(CONSUMERS.filter((c) => c.perPicker).map((c) => c.name));
PER_PICKER.add("pick.interruption");

const SIM_DIR = path.join(__dirname, "..", "src", "core", "sim");
const CONSUMER_FILES = new Set(["WarehouseSim.js", "InformationLayer.js"]);
// The simulator's methods by subsystem (roadmap step 5.5): every file there is a consumer file too.
const SUBSYSTEM_DIR = path.join(SIM_DIR, "subsystems");
const srcCache = new Map();
function sourceLine(file, line) {
  if (!srcCache.has(file)) {
    let lines = [];
    try { lines = fs.readFileSync(file, "utf8").split(/\r?\n/); } catch (e) { /* unreadable: no text */ }
    srcCache.set(file, lines);
  }
  return srcCache.get(file)[line - 1] || "";
}

const FRAME = /^\s*at (?:(.*?) \()?(.*?):(\d+):(\d+)\)?$/;
function parseStack(stack) {
  const out = [];
  for (const l of stack.split("\n").slice(1)) {
    const m = FRAME.exec(l);
    if (m) out.push({ fn: m[1] || "", file: m[2], line: Number(m[3]) });
  }
  return out;
}

const classifyCache = new Map();
function classify() {
  const frames = parseStack(new Error().stack);
  const ci = frames.findIndex((f) => (CONSUMER_FILES.has(path.basename(f.file)) && path.dirname(f.file) === SIM_DIR) || path.dirname(f.file) === SUBSYSTEM_DIR);
  if (ci < 0) return "?outside-sim";
  const c = frames[ci];
  // Interruption tail inside samplePickComponents (its own decision: whether and how long).
  const interruption = frames.slice(0, ci).some((f) => path.basename(f.file) === "parameters.js" &&
    /samplePickComponents/.test(f.fn) && /interrupt|Lognormal/.test(sourceLine(f.file, f.line)));
  const cacheKey = `${c.file}:${c.line}:${c.fn}:${interruption}`;
  if (classifyCache.has(cacheKey)) return classifyCache.get(cacheKey);
  const text = sourceLine(c.file, c.line);
  let name = null;
  for (const rule of CONSUMERS) {
    if ((rule.fn && rule.fn.test(c.fn)) || (rule.text && rule.text.test(text))) { name = rule.name; break; }
  }
  if (name === "pick.time" && interruption) name = "pick.interruption";
  if (!name) name = `?${path.basename(c.file)}:${c.fn.replace(/^.*\./, "")}:${text.trim().slice(0, 50)}`;
  classifyCache.set(cacheKey, name);
  return name;
}

// ---- one instrumented run ----------------------------------------------------------------------
function run(label, { pickerCount, packStationCount, forkliftCount, realism = {}, pickupIntervals = null }) {
  const tapLog = new Map();
  const legacyLog = new Map();
  const keyed = new Map(); // consumer#entity -> Map(eventKey -> values)
  const miswired = new Map(); // "consumer <- stream" -> draws
  const push = (log, key, v) => { if (!log.has(key)) log.set(key, []); log.get(key).push(v); };
  const pushKeyed = (key, ev, v) => {
    if (!keyed.has(key)) keyed.set(key, new Map());
    push(keyed.get(key), ev, v);
  };
  rngStreams.setTraceHook((streamKey, v, eventKey) => {
    const hash = streamKey.indexOf("#");
    const consumer = classify();
    const key = hash >= 0 ? `${consumer}#${streamKey.slice(hash + 1)}` : consumer;
    const streamName = hash >= 0 ? streamKey.slice(0, hash) : streamKey;
    if (!consumer.startsWith("?") && (streamName !== consumer || (PER_PICKER.has(consumer) && hash < 0))) {
      const w = `${consumer} <- ${streamName}${hash < 0 ? " (no entity)" : ""}`;
      miswired.set(w, (miswired.get(w) || 0) + 1);
    }
    if (eventKey !== undefined) pushKeyed(key, eventKey, v);
    else push(tapLog, key, v);
  });

  const layout = buildHeadlessLayout(data, STRATEGY, cad);
  const sim = new WarehouseSim({
    ...layout, refs: data.refs, demand, waves, skus,
    pickerCount, packStationCount, forkliftCount,
    realism: { enabled: true, seed: SEED, ...realism, ...(RNG_MODE ? { rngMode: RNG_MODE } : {}), ...(FLOW ? { packFlow: FLOW } : {}) },
  });
  // Pre-stage-2 sims assign a closure to sim.rng in reset(): wrap whatever is assigned. Since stage 2,
  // sim.rng is a prototype getter over the streams (its draws reach the tap), so it is left alone.
  // Then reset so construction-time draws are captured once.
  const protoRng = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(sim), "rng");
  if (!protoRng || !protoRng.get) {
    let wrapped = null;
    Object.defineProperty(sim, "rng", {
      configurable: true,
      enumerable: true,
      get() { return wrapped; },
      set(fn) {
        wrapped = typeof fn === "function"
          ? (...a) => { const v = fn(...a); push(legacyLog, classify(), v); return v; }
          : fn;
      },
    });
  }
  tapLog.clear();
  keyed.clear();
  sim.reset();
  if (pickupIntervals) {
    for (const [bay, s] of Object.entries(pickupIntervals)) sim.outbound[bay].pickupInterval = s;
  }

  const fingerprints = new Map();
  for (const p of sim.pickers) fingerprints.set(`fp:picker.speed#${p.id}`, [p.pickFactor]);
  const prev = sim.callbacks.onPickerPickComplete;
  sim.callbacks.onPickerPickComplete = (p, stop, ...rest) => {
    const c = p.pickComponents;
    // Divided by the pace rule's scale (pickSec; 1 without it): the draw itself, which the rule must leave alone.
    const k = pickScale(sim.config);
    pushKeyed(`fp:pick.searchScan#${p.id}`, stop.taskKey, c.search * p.pickFactor / k);
    pushKeyed(`fp:pick.searchScan#${p.id}`, stop.taskKey, c.scan * p.pickFactor / k);
    if (prev) prev(p, stop, ...rest);
  };

  const steps = Math.round((MINUTES * 60) / 0.25);
  for (let i = 0; i < steps; i++) sim.step(0.25);
  rngStreams.setTraceHook(null);

  const tapped = tapLog.size > 0 || [...keyed.keys()].some((k) => !k.startsWith("fp:"));
  const source = tapped ? "rngStreams draw tap" : "legacy single stream (sim.rng)";
  const draws = tapped ? tapLog : legacyLog;
  for (const [k, v] of fingerprints) draws.set(k, v);
  return { label, source, draws, keyed, miswired };
}

// ---- comparison ----------------------------------------------------------------------------------
const LEGACY_SOURCE = (r) => r.source.startsWith("legacy");
const THIN = 5; // fewer common draws than this: the comparison says little, so it is listed
const close = (a, b) => a === b || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

function compare(base, variant, factor) {
  const rows = [];
  const keys = [...new Set([...base.draws.keys(), ...variant.draws.keys()])].sort();
  for (const key of keys) {
    const a = base.draws.get(key) || [];
    const b = variant.draws.get(key) || [];
    const consumer = key.replace(/#.*$/, "");
    if (key.startsWith("?")) {
      rows.push({ key, status: "UNCLASSIFIED", note: `${a.length}/${b.length} draws; add a rule to CONSUMERS` });
      continue;
    }
    // Only the legacy source lacks entities. With the draw tap, a per-picker consumer on a pooled stream
    // has no "#entity" either, and must then be compared (and fail) like any other consumer.
    if (factor.aggregateExempt && LEGACY_SOURCE(base) && PER_PICKER.has(consumer) && !key.includes("#")) {
      rows.push({ key, status: "n/a", note: "aggregated over pickers (no entity on the draw); see fp:* rows" });
      continue;
    }
    const n = Math.min(a.length, b.length);
    if (n === 0) {
      rows.push({ key, status: "unexercised", note: `${a.length}/${b.length} draws` });
      continue;
    }
    let diff = -1;
    for (let i = 0; i < n; i++) if (!close(a[i], b[i])) { diff = i; break; }
    rows.push(diff < 0
      ? { key, status: "same", n, note: `${a.length}/${b.length} draws, common prefix ${n} identical` }
      : { key, status: "MOVED", n, note: `first difference at draw ${diff} of ${a.length}/${b.length}` });
  }
  // Event-keyed consumers: compare the events both runs drew, by key.
  const commonByConsumer = new Map(); // consumer -> [events in both runs, consumers drawn in both runs]
  const keyedKeys = [...new Set([...base.keyed.keys(), ...variant.keyed.keys()])].sort();
  for (const key of keyedKeys) {
    const a = base.keyed.get(key) || new Map();
    const b = variant.keyed.get(key) || new Map();
    const consumer = key.replace(/#.*$/, "");
    const label = `${key} [by event]`;
    if (key.startsWith("?")) {
      rows.push({ key: label, status: "UNCLASSIFIED", note: `${a.size}/${b.size} events; add a rule to CONSUMERS` });
      continue;
    }
    const common = [...a.keys()].filter((ev) => b.has(ev));
    const agg = commonByConsumer.get(consumer) || [0, 0];
    agg[0] += common.length;
    if (a.size && b.size) agg[1]++;
    commonByConsumer.set(consumer, agg);
    if (!common.length) {
      rows.push({ key: label, status: "unexercised", note: `${a.size}/${b.size} events, none in common` });
      continue;
    }
    let diff = null;
    for (const ev of common) {
      const x = a.get(ev), y = b.get(ev);
      const n = Math.min(x.length, y.length);
      for (let i = 0; i < n; i++) if (!close(x[i], y[i])) { diff = `${ev} draw ${i}`; break; }
      if (diff) break;
    }
    rows.push(diff === null
      ? { key: label, status: "same", n: common.length, note: `${a.size}/${b.size} events, ${common.length} in common, all identical` }
      : { key: label, status: "MOVED", n: common.length, note: `first difference at event ${diff} (${common.length} in common)` });
  }
  for (const [consumer, [common, both]] of commonByConsumer) {
    if (both && !common) {
      rows.push({ key: `${consumer} [by event]`, status: "NO-COMMON", note: "drawn in both runs but no event key matches" });
    }
  }
  return rows;
}

// ---- factors -------------------------------------------------------------------------------------
const d = buildDefaultParams();
const EXCEPTION_KEYS = [
  "routeDeviationProb", "unrecordedMoveProb", "wrongScanProb", "batchConfirmProb", "paperFallbackProb",
  "misPickProb", "damageProb", "batchCancelProb", "truckLateProb", "asnMismatchProb", "verbalReportOnlyProb",
  "phantomInitialRate", "interruptionProb",
]; // interruptionProb included since D1: in isolated mode its uniform is drawn on every stop
const doubled = Object.fromEntries(EXCEPTION_KEYS.map((k) => [k, Math.min(0.9, 2 * (d[k] || 0.01))]));

const FACTORS = [
  { name: "pack station count 4 -> 3", cfg: { ...BASE, packStationCount: 3 } },
  { name: "forklift count 2 -> 1", cfg: { ...BASE, forkliftCount: 1 } },
  { name: "carrier pickup intervals A 2400->1800, B 2700->2000, C 3000->2400 s",
    cfg: { ...BASE, pickupIntervals: { bayA: 1800, bayB: 2000, bayC: 2400 } } },
  { name: "realism exception probabilities x2 (" + EXCEPTION_KEYS.length + " keys)", cfg: { ...BASE, realism: doubled } },
  { name: "pace rule pickSec 7.5 s (half of the draws' mean)", cfg: { ...BASE, realism: { pickSec: 7.5 } } },
  { name: "picker count 6 -> 5 (pickers P1-P5 must keep their sequences)", cfg: { ...BASE, pickerCount: 5 }, aggregateExempt: true },
];

// ---- main ----------------------------------------------------------------------------------------
const t0 = Date.now();
const base = run("base", BASE);
console.log(`RNG isolation test: seed ${SEED}, ${MINUTES} min, ${STRATEGY}, ` +
  `${BASE.pickerCount}P/${BASE.packStationCount}PK/${BASE.forkliftCount}FL, realism on`);
console.log(`draw source: ${base.source}`);
const consumerTotals = {};
for (const [k, v] of base.draws) if (!k.startsWith("fp:")) consumerTotals[k] = v.length;
for (const [k, m] of base.keyed) {
  if (k.startsWith("fp:")) continue;
  const name = k.replace(/#.*$/, "") + " (events)";
  consumerTotals[name] = (consumerTotals[name] || 0) + m.size;
}
console.log("base run draws per consumer: " + Object.entries(consumerTotals).map(([k, n]) => `${k}=${n}`).join(", "));

let moved = 0;
const movedByFactor = [];
const wiring = (r) => {
  if (!r.miswired.size) return 0;
  console.log(`\nWIRING (${r.label}): draws taken from a stream not named after their consumer, or without a picker entity:`);
  for (const [w, n] of r.miswired) console.log(`  MISWIRED    ${w} (${n} draws)`);
  return r.miswired.size;
};
if (!LEGACY_SOURCE(base)) {
  const w = wiring(base);
  moved += w;
  if (w) movedByFactor.push(["wiring", w]);
}
for (const f of FACTORS) {
  const variant = run(f.name, f.cfg);
  const rows = compare(base, variant, f);
  const m = rows.filter((r) => r.status === "MOVED" || r.status === "UNCLASSIFIED" || r.status === "NO-COMMON");
  moved += m.length;
  movedByFactor.push([f.name, m.length]);
  const same = rows.filter((r) => r.status === "same").length;
  const unex = rows.filter((r) => r.status === "unexercised").length;
  const na = rows.filter((r) => r.status === "n/a").length;
  console.log(`\nfactor: ${f.name}`);
  console.log(`  ${m.length} moved, ${same} same, ${unex} unexercised${na ? `, ${na} n/a` : ""}`);
  const thin = rows.filter((r) => r.status === "same" && r.n < THIN && !r.key.startsWith("fp:picker.speed"));
  if (thin.length) console.log(`  thin (same, < ${THIN} common draws): ` + thin.map((r) => `${r.key}(${r.n})`).join(", "));
  for (const r of rows) {
    if (r.status === "MOVED" || r.status === "UNCLASSIFIED" || r.status === "NO-COMMON" || VERBOSE) {
      console.log(`  ${r.status.padEnd(11)} ${r.key.padEnd(34)} ${r.note}`);
    }
  }
}
console.log(`\n(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
if (moved) {
  console.log(`RESULT: FAIL, ${moved} consumer sequences moved (` +
    movedByFactor.map(([n, c]) => `${c} for ${n.split(" (")[0]}`).join("; ") + ")");
  process.exit(1);
}
console.log("RESULT: PASS, no unrelated consumer moved");
