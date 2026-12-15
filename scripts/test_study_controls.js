#!/usr/bin/env node
"use strict";
// Study-1 controls (docs/study1-harness2c.md sec. 3 to 5; review findings 4 and 6). Development seed 1001, training tape.
//
//   1. Kaplan-Meier restricted mean (static and context-only fit): known values with and without censoring.
//   2. Context-conditioned shuffle: donors from other runs, the same staffed roster and another tape start only;
//      match levels exact / pm1 / pm2 / unrestricted; a version-2 bank refuses to run without the roster; a legacy
//      bank runs and says the roster was not enforced; the decision record logs donor run, tape start and level.
//   3. Context-only: reads the open-trip count and nothing of the plans (rewriting the plans at a fixed open count
//      leaves the record identical; changing the open count changes it); a missing open cell falls back to the
//      static cell, logged per arrival bin.
//   4. Static: a thin cell (cellN < minN) uses the bin value and is counted as a fallback.
//   5. Strict no-conflict (seed 1003): over 4 h no wait names another picker as blocker or in its reason (refuge and packing
//      queue included) and agentStats reconciles with the events seen; the same run in the first, non-strict mode
//      does book picker-by-picker waits (the check can fail), and so does normal mode.
//
//   node scripts/test_study_controls.js
const assert = require("node:assert/strict");
const { kmRestrictedMean } = require("./research/fit_controls");
const SA = require("../src/core/sim/planning/studyArms");
const { observe, candidateViews } = require("../src/core/sim/planning/observe");
const { enumerateRouteCandidates } = require("../src/core/footwear/routing");
const { FIXED_DT } = require("../src/core/sim");

// ------------------------------------------------------------------------------------------------ 1
{
  const k = (o) => kmRestrictedMean(o, 1800).rmst;
  assert.equal(k([[10, true], [20, true]]), 15);
  assert.equal(k([[10, true], [20, false]]), 10 + 0.5 * 1790);
  assert(Math.abs(k([[0, true], [0, true], [3000, true]]) - 600) < 1e-9);
  assert.equal(k([[100, false]]), 1800);
  console.log("Kaplan-Meier restricted mean: 15 / 905 / 600 / 1800 on the reference cases  ok");
}

// ------------------------------------------------------------------------------------------------ fixtures
const { buildSim } = require("./research/log_entries");
const sim = buildSim({ strategy: "RANDOM", pickers: 6, seed: 1001, hours: 2, realism: true, forklifts: 2, packers: 4, tape: "train", tapeDays: 12 }, null, { realism: { batchCancelProb: 0 } }).sim;
while (sim.simTime < 2400 - 1e-9) sim.step(FIXED_DT);
const focal = sim.pickers[0].id;
const obs = observe(sim, "L2", focal);
assert(obs.peers.length >= 3, "fixture needs peers with plans");
const stops = sim.pendingBatches.length ? sim.pendingBatches[0].stops : sim.pickers[1].orderedStops.slice();
const drop = sim.traffic.packingQueueSpot(0);
const views = candidateViews(enumerateRouteCandidates(stops, sim.supportPoints, sim.T, sim.io, { x: drop.x, z: drop.z }), stops);
function decide(arm, o = obs, draw = () => 0.37) {
  let rec = null;
  const a = typeof arm === "string" ? SA.makeArm(arm, { params: sim.config, onDecision: (d) => { rec = d; } }) : arm(() => (d) => { rec = d; });
  a.choose({ candidates: views.candidates, observation: o, batch: views.batch, now: sim.simTime, planning: sim.planning, draw });
  const { inferMs, ...stable } = rec;
  return stable;
}
const open = obs.peers.filter((p) => !p.ended).length;
const entry = (runId, roster, tapeStart, o) => ({ runId, roster, tapeStart, open: o, planned: 6, now: obs.now - 600, walkSpeed: obs.walkSpeed, peers: obs.peers });

// ------------------------------------------------------------------------------------------------ 2
{
  const bank = { version: 2, tapeStartOf: { "train:1001": "D0" }, entries: [
    entry("train:1001", 6, "D0", open), // same run: never
    entry("train:3001", 6, "D0", open), // same tape start: never
    entry("train:3002", 8, "D1", open), // other roster: never
    entry("train:3003", 6, "D2", Math.max(0, open - 1)), // pm1
    entry("train:3004", 6, "D3", open + 2), // pm2
  ] };
  const pool = SA.donorPool(bank, { runId: "train:1001", roster: 6, tapeStart: "D0" });
  assert.deepEqual(pool.map((e) => e.runId).sort(), ["train:3003", "train:3004"]);
  assert.equal(SA.matchDonors(pool, { open }).level, open > 0 ? "pm1" : "exact");
  assert.equal(SA.matchDonors(SA.donorPool({ entries: [entry("r", 6, "X", open + 9)] }, { runId: "t", roster: 6, tapeStart: null }), { open }).level, "unrestricted");
  assert.equal(SA.matchDonors(SA.donorPool({ entries: [entry("r", 6, "X", open + 2)] }, { runId: "t", roster: 6, tapeStart: null }), { open }).level, "pm2");
  let rec = null;
  const arm = SA.makeArm("shuffled", { params: sim.config, donorBank: bank, runId: "train:1001", roster: 6, onDecision: (d) => { rec = d; } });
  arm.choose({ candidates: views.candidates, observation: obs, batch: views.batch, now: sim.simTime, planning: sim.planning, draw: () => 0.37 });
  assert(["train:3003", "train:3004"].includes(rec.donor.runId));
  assert.equal(rec.donor.rosterEnforced, true); assert.equal(rec.donor.tapeDisjointEnforced, true);
  assert(SA.MATCH_LEVELS.includes(rec.donor.level) && rec.donor.tapeStart !== "D0");
  assert.throws(() => SA.makeArm("shuffled", { params: sim.config, donorBank: bank, runId: "train:1001" }), /roster/);
  const viaTarget = SA.makeArm("shuffled", { params: sim.config, donorBank: { ...bank, target: { runId: "train:1001", roster: 6 } }, runId: "train:1001" });
  assert(viaTarget);
  const legacy = { entries: [{ runId: "donor", pickerCount: 6, open, now: obs.now - 900, walkSpeed: obs.walkSpeed, peers: obs.peers }] };
  let lrec = null;
  SA.makeArm("shuffled", { params: sim.config, donorBank: legacy, runId: "test", onDecision: (d) => { lrec = d; } })
    .choose({ candidates: views.candidates, observation: obs, batch: views.batch, now: sim.simTime, planning: sim.planning, draw: () => 0.5 });
  assert.equal(lrec.donor.rosterEnforced, false);
  console.log(`context-conditioned shuffle: pool excludes same run, same tape start and other roster; levels exact/pm1/pm2/unrestricted; ` +
    `v2 bank without roster refused; legacy bank logs rosterEnforced false; record: donor ${rec.donor.runId} tape ${rec.donor.tapeStart} level ${rec.donor.level}  ok`);
}

// ------------------------------------------------------------------------------------------------ 3, 4
{
  const aisles = [...new Set(views.candidates.flatMap((c) => c.waypoints.map((w) => sim.planning.classify(w.x, w.z)).filter(Boolean)))];
  assert(aisles.length >= 2, "fixture needs candidates through two aisles");
  const nb = 8;
  const table = { binSec: 1800, minN: 5, fallback: Array(nb).fill(7), aisles: {}, cellN: {}, byOpen: { roster: 6, maxOpen: 5, aisles: {} } };
  aisles.forEach((a, i) => {
    table.aisles[a] = Array(nb).fill(20 + 30 * i);
    table.cellN[a] = Array(nb).fill(i === 0 ? 2 : 50); // the first aisle is thin: bin fallback
    table.byOpen.aisles[a] = Array.from({ length: 6 }, (_, k) => Array(nb).fill(k === open ? 200 + 50 * i : null));
  });
  const mk = (id) => (sink) => SA.makeArm(id, { params: sim.config, staticTable: table, onDecision: sink() });
  const st = decide(mk("static"));
  const lk = Object.values(st.lookups).reduce((s, v) => [s[0] + v[0], s[1] + v[1]], [0, 0]);
  assert(lk[0] > 0 && lk[1] > 0 && lk[1] < lk[0], `static lookups/fallbacks ${lk}`);
  const c1 = decide(mk("context-only"));
  // plans rewritten (dispatch shifted, visits moved), open count unchanged: identical record
  const shifted = { ...obs, peers: obs.peers.map((p) => ({ ...p, dispatchTime: p.dispatchTime - 777, visits: p.visits.slice().reverse() })) };
  assert.deepEqual(decide(mk("context-only"), shifted), c1, "context-only read the plans");
  // open count changed (one open peer marked ended): different record, open cell missing -> static fallback
  const closed = { ...obs, peers: obs.peers.map((p, i) => (i === obs.peers.findIndex((q) => !q.ended) ? { ...p, ended: { t: obs.now - 1, cancelled: false } } : p)) };
  const c2 = decide(mk("context-only"), closed);
  assert.notDeepEqual(c2.cands, c1.cands, "context-only ignores the open count");
  const l1 = Object.values(c1.lookups).reduce((s, v) => s.map((x, j) => x + v[j]), [0, 0, 0, 0]);
  const l2 = Object.values(c2.lookups).reduce((s, v) => s.map((x, j) => x + v[j]), [0, 0, 0, 0]);
  assert(l1[1] > 0 && l2[1] === 0 && l2[2] + l2[3] === l2[0], `context lookups ${l1} / ${l2}`);
  console.log(`static: ${lk[1]}/${lk[0]} lookups on the bin fallback for the thin cell; context-only: plans rewritten at a fixed open count -> identical, ` +
    `open count ${open} -> ${open - 1} -> different and all ${l2[0]} lookups on the static fallback  ok`);
}

// ------------------------------------------------------------------------------------------------ 5
{
  const { runArm } = require("./research/run_arm");
  const NC = require("./research/no_conflict");
  // Seed 1003: the first dev seed on which the non-strict mode books a refuge wait (1001, 1002, 1004, 1005 book none).
  const base = { arm: "F0", seed: 1003, tape: "train", hours: 4, entries: false };
  const strict = runArm({ ...base, mode: "no-conflict" });
  const t = NC.tallyOf(strict.sim);
  const rc = NC.reconcile(strict.sim, t);
  assert.equal(t.pickerBlockedByPickerAll, 0, `strict: ${t.pickerBlockedByPickerAll} s with another picker as blocker: ${JSON.stringify(t.firstPickerByPicker)}`);
  assert.equal(t.pickerByPickerEvents, 0);
  assert.equal(t.reasonNamesOtherPicker, 0);
  assert(Math.abs(rc.waitUnseen) < 1e-6 && Math.abs(rc.motionUnseen) < 1e-6, `unseen wait ${JSON.stringify(rc)}`);
  // the first, non-strict mode: same run, the wrapper without the private refuge and packing queue
  let loose = null;
  runArm({ ...base, mode: "normal" }, { afterBuild: (s) => { NC.installNoConflict(s, { strict: false }); loose = NC.installWaitTally(s); } });
  const normal = NC.tallyOf(runArm({ ...base, hours: 1, mode: "normal" }).sim);
  assert(loose.pickerBlockedByPickerAll > 0, "the non-strict mode booked no picker-by-picker wait: the check cannot fail here");
  assert(normal.pickerBlockedByPickerAll > 0);
  console.log(`strict no-conflict 4 h: 0 s / 0 events with another picker as blocker, 0 s naming another picker, unseen wait ${rc.waitUnseen} s; ` +
    `forklift pathway: forklifts blocked by pickers ${t.forkliftBlockedByPicker.toFixed(0)} s, pickers by forklifts ${t.pickerBlockedByForklift.toFixed(0)} s. ` +
    `Non-strict: ${loose.pickerBlockedByPickerAll.toFixed(1)} s (packing ${loose.pickerBlockedByPickerPackingQueue.toFixed(1)}); normal mode, first hour: ${normal.pickerBlockedByPickerAll.toFixed(0)} s  ok`);
}
console.log("study controls tests: PASS");
