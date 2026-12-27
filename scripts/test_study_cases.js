#!/usr/bin/env node
// Constructed cases with a known correct ranking (docs/study1/experiment-design.md sec. 5, docs/study1/pilot.md):
// every predictor arm must rank them correctly before any run counts.
// Usage: node scripts/test_study_cases.js
//
// Real footwear layout, real stops, real candidates (enumerateRouteCandidates) and real issued plans
// (makeIssuedPlan); the arms are built by the same factory run_arm.js uses (studyArms.makeArm), with default
// tuning and, if research/study1/tuned.json exists, with the selected tuning too.
//
// 1. Crossing: the focal batch has 1 stop in aisle A and many in aisle B; its two equal-length candidates visit
//    A first (X) or last (Y). A peer's issued plan U-turns in A (a return visit, which blocks any entrant) over
//    a window that contains X's arrival at A and ends at least 60 s before Y's. Correct: Y.
// 2. Convoy: a peer's issued plan traverses aisle B eastwards over a window containing both focal arrivals at B.
//    The focal candidate that enters B eastwards (Y) follows it in single file; the other (X) enters westwards,
//    against it, and must wait. Correct: Y.
// Arms checked: M1-L1, M1-L2, M2-L1, M2-L2. Exempt: F0 (zero predictor, by definition) and random-tie (draws
// among ties), static (no peer information: it cannot see the peer by construction) and shuffled (it scores
// donor plans from other runs, never these peers; its blindness to the true plans is tested in
// test_observation_leak.js).
// 3. random-tie never issues a strictly longer candidate, whatever its draw (a batch with longer options).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { WarehouseSim, buildHeadlessLayout } = require("../src/core/sim");
const { enumerateRouteCandidates } = require("../src/core/footwear/routing");
const { candidateViews, makeIssuedPlan, peerObservation } = require("../src/core/sim/planning/observe");
const { propagateCandidate } = require("../src/core/sim/planning/propagate");
const { makeArm, parseArm, MATCHED_ARM_IDS } = require("../src/core/sim/planning/studyArms");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }

const sim = new WarehouseSim({ ...buildHeadlessLayout(data, "RANDOM", cad), refs: data.refs, demand, waves, skus,
  pickerCount: 6, packStationCount: 4, forkliftCount: 2, realism: { enabled: true, seed: 1 } });
const tg = sim.traffic, planning = sim.planning;
const locsByAisle = new Map();
for (const loc of sim.locs) {
  const id = tg.classify(loc.sx, sim.T.z(loc.aisleY)).aisleId;
  if (!id) continue;
  if (!locsByAisle.has(id)) locsByAisle.set(id, []);
  locsByAisle.get(id).push(loc);
}
for (const l of locsByAisle.values()) l.sort((a, b) => a.sx - b.sx || a.id.localeCompare(b.id));
let task = 0;
const stopAt = (loc) => ({ loc, slot: { x: loc.sx, y: loc.level === 1 ? 0.65 : 1.75 }, orderId: "O" + (task % 3), taskKey: "T" + task++, aisleZ: sim.T.z(loc.aisleY) });
// spec: [[aisleId, n stops spread over the aisle], ...]
function batch(spec) {
  const stops = [];
  for (const [id, n] of spec) { const L = locsByAisle.get(id); for (let k = 0; k < n; k++) stops.push(stopAt(L[Math.floor((k + 0.5) * L.length / n)])); }
  const drop = tg.packingQueueSpot(0);
  const cands = enumerateRouteCandidates(stops, sim.supportPoints, sim.T, sim.io, { x: drop.x, z: drop.z });
  const views = candidateViews(cands, stops);
  return { stops, cands, views };
}
const timetable = (view, start) => propagateCandidate(view, { startTime: start, setupSec: 0, speed: planning.speed, classify: planning.classify, handlingTime: planning.handlingTime }).visits;
function peerEntry(b, candIndex, dispatchTime) {
  const plan = makeIssuedPlan({ pickerId: "P2", pickerIndex: 1, tripSeq: 1, tripKey: "case", waveId: "case", dispatchTime,
    candidate: b.cands[candIndex], nCandidates: b.cands.length, policy: "case", planning, config: sim.config });
  return { plan, taskIds: [], batchId: null };
}
const NO_WMS = { confirmTimes: new Map(), batchEndTimes: new Map() };
const obsOf = (level, now, entries) => ({ level, now, walkSpeed: planning.speed, self: { id: "P1", index: 0 }, peers: entries.map((e) => peerObservation(e, level, NO_WMS)) });
const visitIn = (visits, aisleId) => visits.find((v) => v.aisleId === aisleId);

const tuningSets = [["defaults", {}]];
const tunedFile = path.join(__dirname, "..", "research", "study1", "tuned.json");
const matchedFile = path.join(__dirname, "..", "research", "study1", "tuned_matched.json");
{
  // The tuned packages (keys M1-L1 .. M2-L2) and the frozen matched sets (keys M1f, M2f), when present.
  const t = {};
  if (fs.existsSync(tunedFile)) Object.assign(t, JSON.parse(fs.readFileSync(tunedFile, "utf8")).selected || {});
  if (fs.existsSync(matchedFile)) Object.assign(t, JSON.parse(fs.readFileSync(matchedFile, "utf8")).selected || {});
  if (Object.keys(t).length) tuningSets.push(["tuned", t]);
}
// The tuned packages and the matched information arms (one frozen set per method at L1, L1E, L1S, L2).
// M3-L1 (the learned arm) joins when a trained model is tracked (research/study1/m3_model.json, scripts/research/
// tune_m3.js): design sec. 5, every predictor must rank both cases correctly before any run counts.
const m3File = path.join(__dirname, "..", "research", "study1", "m3_model.json");
const m3Model = fs.existsSync(m3File) ? JSON.parse(fs.readFileSync(m3File, "utf8")) : null;
const ARMS = ["M1-L1", "M1-L2", "M2-L1", "M2-L2", ...MATCHED_ARM_IDS, ...(m3Model ? ["M3-L1"] : [])];
if (!m3Model) console.log("M3-L1 not checked: no trained model at research/study1/m3_model.json");
function armFor(id, tset) {
  if (id === "M3-L1") {
    const decisions = [];
    return { arm: makeArm(id, { params: sim.config, m3Model, onDecision: (d) => decisions.push(d) }), decisions };
  }
  const pa = parseArm(id);
  const sel = tset[pa.matched ? pa.method + "f" : id];
  const decisions = [];
  const arm = makeArm(id, { params: sim.config, tuning: sel ? { [pa.method]: sel } : {}, onDecision: (d) => decisions.push(d) });
  return { arm, decisions };
}
const noDraw = () => { throw new Error("a predictor arm must not draw"); };

function checkCase(name, focal, peer, now, X, Y) {
  for (const [tname, tset] of tuningSets) {
    for (const id of ARMS) {
      if (id === "M3-L1" && tname !== "defaults") continue; // M3 has no tuning sets: one model
      const level = id === "M3-L1" ? "L1" : parseArm(id).level;
      const { arm, decisions } = armFor(id, tset);
      const choice = arm.choose({ candidates: focal.views.candidates, observation: obsOf(level, now, [peer]), batch: focal.views.batch, now, planning, draw: noDraw });
      const d = decisions[0];
      const cx = d.cands[X].totalSec, cy = d.cands[Y].totalSec;
      console.log(`  ${name} ${id} (${tname}): wait X ${d.cands[X].waitSec.toFixed(1)} s, Y ${d.cands[Y].waitSec.toFixed(1)} s -> chose ${focal.views.candidates[choice].id}`);
      assert(cx > cy + 0.5, `${name} ${id} (${tname}): X must cost more than Y (${cx.toFixed(2)} vs ${cy.toFixed(2)})`);
      assert.equal(choice, Y, `${name} ${id} (${tname}): must issue ${focal.views.candidates[Y].id}`);
    }
  }
}

const now = 1000;
// ------------------------------------------------------------------------------------------- 1. crossing
{
  const A = "R:2", B = "R:7";
  const focal = batch([[A, 1], [B, 10]]);
  const start = now + planning.setupSecFor(focal.stops.length);
  const vis = focal.views.candidates.map((c) => timetable(c, start));
  assert(focal.views.candidates.length >= 2, "crossing: need two candidates");
  const X = vis.findIndex((v) => v[0].aisleId === A), Y = vis.findIndex((v) => v[0].aisleId === B);
  assert(X >= 0 && Y >= 0 && Math.abs(focal.views.candidates[X].totalDistance - focal.views.candidates[Y].totalDistance) < 1e-6, "crossing: X and Y must be equal-length");
  const pb = batch([[A, 4]]);
  const pIdx = 0;
  const probe = peerEntry(pb, pIdx, 0).plan.visits.find((v) => v.aisleId === A);
  assert.equal(probe.mode, "return", "crossing: the peer must U-turn in A");
  const peer = peerEntry(pb, pIdx, visitIn(vis[X], A).arrivalTime - 60 - probe.arrivalTime);
  const pv = peer.plan.visits.find((v) => v.aisleId === A);
  const xa = visitIn(vis[X], A).arrivalTime, ya = visitIn(vis[Y], A).arrivalTime;
  assert(peer.plan.dispatchTime < now, "crossing: the peer must be dispatched before the focal picker");
  assert(pv.arrivalTime < xa && xa < pv.plannedExitTime, "crossing: X must arrive at A while the peer is inside");
  assert(ya > pv.plannedExitTime + 60, "crossing: Y must arrive at A at least 60 s after the peer's planned exit");
  console.log(`crossing: peer U-turns in ${A} over [${(pv.arrivalTime - now).toFixed(0)}, ${(pv.plannedExitTime - now).toFixed(0)}] s; X (${focal.views.candidates[X].id}) arrives at ${(xa - now).toFixed(0)} s, Y (${focal.views.candidates[Y].id}) at ${(ya - now).toFixed(0)} s`);
  checkCase("crossing", focal, peer, now, X, Y);
}

// --------------------------------------------------------------------------------------------- 2. convoy
{
  const A = "R:3", B = "R:6";
  const focal = batch([[A, 2], [B, 6]]);
  const start = now + planning.setupSecFor(focal.stops.length);
  const vis = focal.views.candidates.map((c) => timetable(c, start));
  const east = vis.findIndex((v) => visitIn(v, B).mode === "traverse" && visitIn(v, B).entryDir > 0);
  const west = vis.findIndex((v) => visitIn(v, B).mode === "traverse" && visitIn(v, B).entryDir < 0);
  assert(east >= 0 && west >= 0, "convoy: need an eastward and a westward traverse of B");
  const X = west, Y = east;
  // Peer: a long eastward traverse of B (its candidate that enters B first, eastwards).
  const pb = batch([[B, 9], ["R:1", 1]]);
  const pIdx = pb.views.candidates.findIndex((c) => { const v = visitIn(timetable(c, 0), B); return v && v.mode === "traverse" && v.entryDir > 0 && timetable(c, 0)[0].aisleId === B; });
  assert(pIdx >= 0, "convoy: no peer candidate traversing B eastwards first");
  const probe = peerEntry(pb, pIdx, 0).plan.visits.find((v) => v.aisleId === B);
  const ye = visitIn(vis[Y], B).arrivalTime, xw = visitIn(vis[X], B).arrivalTime;
  const peer = peerEntry(pb, pIdx, Math.min(ye, xw) - 15 - probe.arrivalTime);
  const pv = peer.plan.visits.find((v) => v.aisleId === B);
  assert(peer.plan.dispatchTime < now, "convoy: the peer must be dispatched before the focal picker");
  assert(pv.arrivalTime < Math.min(ye, xw) && Math.max(ye, xw) < pv.plannedExitTime, "convoy: both focal arrivals at B must fall inside the peer's traverse");
  for (const v of peer.plan.visits) if (v.aisleId !== B && !v.onUnloadLeg) {
    for (const c of [X, Y]) { const fv = visitIn(vis[c], v.aisleId); assert(!fv || fv.arrivalTime > v.plannedExitTime + 120 || fv.plannedExitTime < v.arrivalTime - 120, "convoy: no other overlap with the peer"); }
  }
  console.log(`convoy: peer traverses ${B} eastwards over [${(pv.arrivalTime - now).toFixed(0)}, ${(pv.plannedExitTime - now).toFixed(0)}] s; X (${focal.views.candidates[X].id}, west) arrives at ${(xw - now).toFixed(0)} s, Y (${focal.views.candidates[Y].id}, east) at ${(ye - now).toFixed(0)} s`);
  checkCase("convoy", focal, peer, now, X, Y);
}

// ------------------------------------------------------------------------- 3. random-tie never longer
{
  const b = batch([["L:3", 2], ["R:2", 2], ["L:12", 1], ["R:7", 3]]);
  const dists = b.views.candidates.map((c) => c.totalDistance);
  const min = Math.min(...dists);
  const longer = dists.filter((d) => d > min + 1e-6).length;
  const ties = dists.filter((d) => d <= min + 1e-6).length;
  assert(longer > 0 && ties > 1, `random-tie case needs ties and longer options (ties ${ties}, longer ${longer})`);
  const arm = makeArm("random-tie", { params: sim.config });
  const seen = new Set();
  for (let k = 0; k < 50; k++) {
    const u = k / 50;
    const choice = arm.choose({ candidates: b.views.candidates, observation: obsOf("L1", now, []), batch: b.views.batch, now, planning, draw: () => u });
    assert(dists[choice] <= min + 1e-6, `random-tie issued a candidate ${dists[choice] - min} m longer than the shortest`);
    seen.add(choice);
  }
  assert.equal(seen.size, ties, "random-tie must reach every tied candidate");
  console.log(`random-tie: ${b.views.candidates.length} candidates (${ties} tied shortest, ${longer} longer); 50 draws reach all ${ties} ties, never a longer one  ok`);
}
console.log("exempt by construction: F0, random-tie (no predictor), static (no peer information), shuffled (scores donor plans; see test_observation_leak.js)");
console.log("study cases: all checks passed");
