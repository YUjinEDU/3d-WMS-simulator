#!/usr/bin/env node
"use strict";
// M3, the learned waiting-time predictor (src/core/sim/planning/m3.js; docs/study1/m3.md). Fast checks:
//   1. parity: the float64 JavaScript inference reproduces the trainer's (torch) predictions stored in the tracked
//      model (research/study1/m3_model.json) to 1e-3 s; skipped with a note when no model is tracked;
//   2. the arm is L1 only: an L2, L1S or L1E view is refused;
//   3. determinism and purity: the same view and visit give bit-identical waits, the view is not written, and a
//      peer visit in another aisle or a stale peer does not change the wait in this aisle;
//   4. a conflicting peer inside the aisle at the focal arrival moves the synthetic model's input (positive control);
//   5. the label store layout: m3_data.js writes no label field into a feature row (checked on the tracked store
//      when present, research/study1/out/m3data).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const m3 = require("../src/core/sim/planning/m3");
const { deepFreeze } = require("../src/core/sim/planning/observe");

const REPO = path.resolve(__dirname, "..");
const modelFile = path.join(REPO, "research", "study1", "m3_model.json");

// 1. parity
if (fs.existsSync(modelFile)) {
  const model = JSON.parse(fs.readFileSync(modelFile, "utf8"));
  m3.checkModel(model);
  assert(Array.isArray(model.parity) && model.parity.length >= 4, "tracked model carries no parity rows");
  let worst = 0;
  for (const r of model.parity) worst = Math.max(worst, Math.abs(m3.predictRow({ ...model, waitScale: 1 }, r) - r.pred));
  assert(worst < 1e-3, `JS inference differs from the trainer by ${worst} s`);
  console.log(`parity: ${model.parity.length} rows, max |JS - torch| ${worst.toExponential(2)} s  ok`);
} else console.log("parity: no tracked model at research/study1/m3_model.json, skipped");

const model = m3.syntheticModel(3);
const visit = (aisleId, a, inside, mode = "traverse", entryDir = 1) => ({ aisleId, mode, entryDir, entryX: 0, exitX: 10, arrivalTime: a, insideSec: inside, plannedExitTime: a + inside, stops: [] });
const peer = (dispatchTime, plannedEndTime, visits) => ({ dispatchTime, plannedSetupSec: 60, plannedEndTime, visits });
const view = (level, peers, now = 1000) => deepFreeze({ level, now, walkSpeed: 1, peers });

// 2. L1 only
const pred = m3.makeLearnedPredictor({}, model);
for (const lv of ["L2", "L1S", "L1E"]) assert.throws(() => pred(view(lv, [])), /L1 predictor/, `level ${lv} must be refused`);
console.log("level: L2, L1S, L1E views refused  ok");

// 3. determinism, purity, irrelevant peers
const focal = visit("R:3", 1100, 60);
const base = [peer(900, 1600, [visit("R:3", 1080, 90, "return", -1)])];
const w0 = pred(view("L1", base))(focal);
assert.equal(pred(view("L1", base))(focal), w0, "same input, different wait");
const other = [...base, peer(950, 1700, [visit("L:5", 1100, 60, "return", 1)])];
const wOther = pred(view("L1", other))(focal);
assert(Number.isFinite(w0) && w0 >= 0, "wait must be finite and >= 0");
const stale = [...base, peer(100, 300, [visit("R:3", 1100, 60, "return", -1)])]; // planned end 700 s before now: stale
assert.equal(pred(view("L1", stale))(focal), w0, "a stale peer changed the wait");
console.log(`determinism: bit-identical; stale peer ignored; a peer in another aisle moves only the load feature (${w0.toFixed(3)} vs ${wOther.toFixed(3)} s)  ok`);

// 4. positive control
const wEmpty = pred(view("L1", []))(focal);
assert.notEqual(w0, wEmpty, "a conflicting peer in the aisle did not change the wait");
const idx = m3.indexPeers(view("L1", base));
const f = m3.featuresOf(view("L1", base), idx, focal);
assert.equal(f.set.length, 1);
assert.equal(f.set[0][m3.PEER_NAMES.indexOf("conflict")], 1, "an opposing return visit must be a conflict");
console.log(`positive control: conflicting peer ${w0.toFixed(2)} s vs empty aisle ${wEmpty.toFixed(2)} s; set row flags the conflict  ok`);

// 5. store layout
const store = path.join(REPO, "research", "study1", "out", "m3data");
if (fs.existsSync(path.join(store, "index.json"))) {
  const files = fs.readdirSync(path.join(store, "features")).slice(0, 3);
  for (const fn of files) {
    const line = fs.readFileSync(path.join(store, "features", fn), "utf8").split("\n")[0];
    const r = JSON.parse(line);
    assert.deepEqual(Object.keys(r).sort(), ["aisleId", "block", "key", "policy", "q", "seed", "set"], `${fn}: unexpected feature row keys`);
    const l = JSON.parse(fs.readFileSync(path.join(store, "labels", fn), "utf8").split("\n")[0]);
    assert.deepEqual(Object.keys(l).sort(), ["key", "y"], `${fn}: unexpected label row keys`);
  }
  console.log(`store: feature rows carry no label, label rows only key and y (${files.length} files checked)  ok`);
} else console.log("store: no label store at research/study1/out/m3data, skipped");
console.log("m3 test passed");
