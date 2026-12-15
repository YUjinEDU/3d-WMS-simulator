#!/usr/bin/env node
// Leak test for the dispatch observations (src/core/sim/planning/observe.js; docs/experiment-design.md sec. 4).
// Usage: node scripts/test_observation_leak.js
//
// A sim is run to mid-shift. For each level (L1, L2) and each focal picker, the observation is serialised;
// then, on clones, EVERY forbidden field is randomised jointly and the serialised observation must be
// byte-identical. Forbidden: live waypoints, step and stop cursor, phase and active flag, positions and
// heading, remaining setup, pick duration, pick components and retry state, walk and pick factors, live
// orderedStops and routeVersion, first aisle, blocked / stalled state, aisle locks (pickers, queue, mode,
// dir, forklift, forklift waiters), the traffic wait graph and cell owners, forklift phase, position,
// path and locks, true stock quantities, the wave cursor and the unreleased waves, and the random streams.
// The candidate list and every candidate score (scoreCandidates with an M2 predictor that reads only the
// observation) must be identical too. Positive controls: an allowed field (a peer's dispatch time) changes
// both levels; a new WMS confirmation, trip completion or trip cancellation changes L2 and must NOT change L1.
const assert = require("node:assert/strict");
const { WarehouseSim, FIXED_DT, buildHeadlessLayout, buildDefaultParams } = require("../src/core/sim");
const { observe, candidateViews, LEVELS } = require("../src/core/sim/planning/observe");
const { scoreCandidates } = require("../src/core/sim/planning/propagate");
const { makeProjectionPredictor } = require("../src/core/sim/planning/predictors");
const { enumerateRouteCandidates } = require("../src/core/footwear/routing");
const { cloneSim } = require("./research/sim_clone");
const { ARM_IDS, makeArm } = require("../src/core/sim/planning/studyArms");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }

const LEVELS_TESTED = ["L1", "L2"];
assert.deepEqual(LEVELS.filter((l) => l !== "privileged"), LEVELS_TESTED, "a level without a leak test");

// Paper fallback and delayed confirms raised so L2 sees late (flushed) confirmations at the snapshot.
const sim = new WarehouseSim({ ...buildHeadlessLayout(data, "RANDOM", cad), refs: data.refs, demand, waves, skus,
  pickerCount: 6, packStationCount: 4, forkliftCount: 2,
  realism: { enabled: true, seed: 9173, dispatchPolicy: "frozen-shortest", paperFallbackProb: 0.3, batchConfirmProb: 0.3 } });
const T_SNAP = 2400;
while (sim.simTime < T_SNAP - 1e-9) sim.step(FIXED_DT);
const ids = sim.pickers.slice(0, sim.pickerCount).map((p) => p.id);
assert(sim.issuedPlans.size >= 4, "too few pickers have an issued plan at the snapshot");
assert(sim.pickers.slice(0, sim.pickerCount).filter((p) => p.active && p.phase !== "setup").length >= 2, "too few pickers on a trip");

let lcgState = 12345;
const rnd = () => (lcgState = (Math.imul(lcgState, 1664525) + 1013904223) >>> 0) / 4294967296;
const ri = (n) => Math.floor(rnd() * n);
const pickOne = (a) => a[ri(a.length)];
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = ri(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// Every forbidden field, randomised jointly on a clone.
function randomiseForbidden(c) {
  const T = c.traffic;
  const aisleIds = [...T.aisles.keys()];
  const agents = [...c.pickers.map((p) => p.id), ...c.forklifts.map((f) => f.id)];
  for (const p of c.pickers) {
    p.waypoints = p.waypoints.map((w) => ({ x: w.x + rnd() * 5, z: w.z - rnd() * 5, stopIndex: w.stopIndex }));
    p.waypoints.push({ x: rnd() * 30, z: rnd() * 30, stopIndex: -1 });
    p.step = ri(20); p.stopCursor = ri(20);
    p.phase = pickOne(["idle", "setup", "travel", "transfer", "queue_unload", "unload", "to_staging", "break", "off_shift"]);
    p.active = rnd() < 0.5;
    p.x = rnd() * 40; p.z = rnd() * 40; p.heading = rnd() * 6;
    p.setupDuration = rnd() * 200; p.elapsed = rnd() * 100;
    p.pickDuration = rnd() * 60; p.retryPending = rnd() < 0.5; p.pickedCurrent = rnd() < 0.5;
    p.pickComponents = { search: rnd() * 9, touch: rnd() * 5, scan: rnd() * 4, interruption: rnd() * 30, total: rnd() * 60 };
    p.walkFactor = 0.5 + rnd(); p.pickFactor = 0.5 + rnd();
    p.orderedStops = shuffle(p.orderedStops.slice());
    p.routeVersion += 1 + ri(5); p.resequencedCount = ri(3);
    p.firstAisleId = pickOne(aisleIds);
    p.isBlocked = rnd() < 0.5; p.blockedReason = "random " + ri(9); p.stalledSeconds = rnd() * 50;
    p.returnWaypoints = [{ x: rnd(), z: rnd(), stopIndex: -1 }]; p.returnStep = ri(3);
  }
  for (const a of T.aisles.values()) {
    a.pickers = new Set(agents.filter(() => rnd() < 0.2));
    a.pickerQueue = shuffle(agents.slice()).slice(0, ri(3));
    a.mode = pickOne(["idle", "traverse", "uturn"]); a.dir = pickOne([-1, 0, 1]);
    a.forklift = rnd() < 0.3 ? pickOne(c.forklifts).id : null;
    a.forkliftWaiters = new Set(c.forklifts.map((f) => f.id).filter(() => rnd() < 0.3));
  }
  for (const id of agents) {
    T.waitState.set(id, { blockedBy: pickOne(agents), blockedFor: rnd() * 30, reason: "random", backoffTimer: rnd(), x: rnd(), z: rnd(), isPicking: rnd() < 0.5 });
    T.agentAisle.set(id, { aisleId: pickOne(aisleIds), cz: rnd() });
  }
  for (const k of [...T.cellOwners.keys()]) T.cellOwners.set(k, pickOne(agents));
  for (const f of c.forklifts) {
    f.phase = pickOne(["idle", "to_pickup", "to_drop", "to_charger", "to_home", "lifting"]);
    f.x = rnd() * 40; f.z = rnd() * 40; f.heading = rnd() * 6;
    f.path = [{ x: rnd(), z: rnd() }, { x: rnd(), z: rnd() }]; f.pathIdx = ri(2);
    f.lockedAisles = new Set(aisleIds.filter(() => rnd() < 0.1)); f.aisleId = pickOne(aisleIds);
    f.elapsed = rnd() * 10; f.duration = rnd() * 10; f.batteryPct = rnd() * 100;
  }
  for (const g of c.trueInventory.sku.values()) for (const cell of [...g.face, ...g.reserve]) cell.qty = ri(cell.max + 1);
  c.waveCursor = ri(c.waves.length);
  c.waves = shuffle(c.waves.slice());
  for (let k = 0; k < 7; k++) for (const id of agents) c.streams.get("pick.time", id)();
}

const ser = (o) => JSON.stringify(o);
function assertPlain(v, path = "obs") {
  if (v === null || typeof v !== "object") {
    assert(typeof v !== "function", `${path} is a function`);
    return;
  }
  const proto = Object.getPrototypeOf(v);
  assert(proto === Object.prototype || proto === Array.prototype, `${path} is not a plain object or array`);
  for (const k of Object.keys(v)) assertPlain(v[k], `${path}.${k}`);
}

// Candidates for a fixed batch: the stops of a pending batch if any, else of the first unreleased wave's
// first live trip; enumerated on the sim given (raw stops carry true stock; the views must not).
function batchOf(s) {
  if (s.pendingBatches.length) return s.pendingBatches[0].stops;
  const p = s.pickers.find((q) => q.active && q.orderedStops.length >= 3);
  return p.orderedStops;
}
const params = buildDefaultParams({ seed: 9173 });
const M2 = makeProjectionPredictor(params);
function candidatesAndScores(s, stops, obs) {
  const drop = s.traffic.packingQueueSpot(0);
  const cands = enumerateRouteCandidates(stops, s.supportPoints, s.T, s.io, { x: drop.x, z: drop.z });
  const views = candidateViews(cands, stops);
  const sc = scoreCandidates(views.candidates, { startTime: obs.now, setupSec: s.planning.setupSecFor(stops.length), speed: s.planning.speed, classify: s.planning.classify,
    handlingTime: s.planning.handlingTime, waitAt: M2(obs) });
  return ser({ candidates: views.candidates, batch: views.batch, scores: sc.scores, bestIndex: sc.bestIndex });
}

// Study-1 arms (studyArms.js): every arm's full decision record (candidate scores, cost components, choice)
// must be invariant to the forbidden fields too. static gets a small synthetic table; shuffled a donor bank of
// L2 observations taken from the untouched sim under another run id; random-tie and shuffled a fixed draw.
const staticTable = { binSec: 1800, fallback: [3, 9, 14, 11, 7, 5, 4, 2], aisles: { "R:3": [20, 30, 40, 25, 10, 5, 5, 5], "L:5": [1, 2, 3, 4, 5, 6, 7, 8] } };
const donorBank = { entries: sim.pickers.slice(0, sim.pickerCount).map((p) => {
  const o = observe(sim, "L2", p.id);
  return { runId: "donor", pickerCount: o.peers.length + 1, open: o.peers.filter((x) => !x.ended).length, now: o.now - 900, walkSpeed: o.walkSpeed, peers: o.peers };
}) };
function armScores(s, stops, focalId, armIds = ARM_IDS) {
  const drop = s.traffic.packingQueueSpot(0);
  const cands = enumerateRouteCandidates(stops, s.supportPoints, s.T, s.io, { x: drop.x, z: drop.z });
  const views = candidateViews(cands, stops);
  const out = {};
  for (const id of armIds) {
    let rec = null;
    const arm = makeArm(id, { params, staticTable, donorBank, runId: "test", onDecision: (d) => { rec = d; } });
    arm.choose({ candidates: views.candidates, observation: observe(s, arm.level, focalId), batch: views.batch, now: s.simTime, planning: s.planning, draw: () => 0.37 });
    const { inferMs, ...stable } = rec;
    out[id] = ser(stable);
  }
  return out;
}

// Batch stops captured from the untouched sim (live orderedStops are randomised on the clones, so the clone
// receives the clone's copies of the SAME stops by position before randomisation).
const baseStops = batchOf(sim);
const stopPath = sim.pendingBatches.length ? null : sim.pickers.findIndex((q) => q.active && q.orderedStops.length >= 3);

const base = {};
for (const level of LEVELS_TESTED) {
  base[level] = {};
  for (const id of ids) {
    const o = observe(sim, level, id);
    assertPlain(o);
    base[level][id] = ser(o);
  }
}
const nPeers = JSON.parse(base.L2[ids[0]]).peers.length;
const nScans = JSON.parse(base.L2[ids[0]]).peers.reduce((n, p) => n + p.scans.length, 0);
console.log(`snapshot at ${T_SNAP} s: ${sim.issuedPlans.size} pickers with plans; focal ${ids[0]} sees ${nPeers} peers, ${nScans} scan records at L2`);
assert(nScans > 0, "no scan records at the snapshot: L2 untested");
assert(!JSON.parse(base.L1[ids[0]]).peers.some((p) => "scans" in p), "L1 carries scans");

// 1. Forbidden fields randomised jointly: observations, candidates and scores unchanged.
const TRIALS = 6;
let compared = 0;
const armBase = armScores(sim, baseStops, ids[0]);
for (let t = 0; t < TRIALS; t++) {
  const { copy: c } = cloneSim(sim);
  const stops = stopPath === null ? c.pendingBatches[0].stops : c.pickers[stopPath].orderedStops.slice();
  randomiseForbidden(c);
  for (const level of LEVELS_TESTED) {
    for (const id of ids) {
      assert.equal(ser(observe(c, level, id)), base[level][id], `${level} observation for ${id} changed under forbidden-field randomisation (trial ${t})`);
      compared++;
    }
    const obsBase = JSON.parse(base[level][ids[0]]);
    assert.equal(candidatesAndScores(c, stops, observe(c, level, ids[0])), candidatesAndScores(sim, baseStops, obsBase),
      `${level}: candidate list or scores changed under forbidden-field randomisation (trial ${t})`);
  }
  const armNow = armScores(c, stops, ids[0]);
  for (const id of ARM_IDS) assert.equal(armNow[id], armBase[id], `arm ${id}: decision record changed under forbidden-field randomisation (trial ${t})`);
}
console.log(`study arms (${ARM_IDS.join(", ")}): decision records identical under the same randomisation  ok`);
console.log(`forbidden fields randomised jointly, ${TRIALS} trials: ${compared} observations identical; candidates and M2 scores identical at L1 and L2  ok`);

// 2. Positive control: an allowed field (a peer's issued dispatch time) changes both levels.
{
  const { copy: c } = cloneSim(sim);
  const focal = ids[0];
  const peerId = JSON.parse(base.L1[focal]).peers[0].pickerId;
  const list = c.issuedPlans.get(peerId);
  const last = list[list.length - 1];
  list[list.length - 1] = { ...last, plan: { ...last.plan, dispatchTime: last.plan.dispatchTime + 1 } };
  for (const level of LEVELS_TESTED) {
    assert.notEqual(ser(observe(c, level, focal)), base[level][focal], `${level}: changing a peer's dispatch time did not change the observation`);
  }
  console.log("positive control: a peer's issued dispatch time changes L1 and L2  ok");
}

// 2b. shuffled never reads the true peer plans: rewrite every peer's allowed plan fields (dispatch time and
// the whole timetable moved by +-200 s, the stops and visits of two peers swapped) with the context it
// matches on held fixed (peer count, open trips). shuffled's record must be identical; M2-L2's must change.
{
  const { copy: c } = cloneSim(sim);
  const focal = ids[0];
  const lasts = [];
  for (const [pid, list] of c.issuedPlans) if (pid !== focal) lasts.push({ list, e: list[list.length - 1] });
  lasts.forEach(({ list, e }, k) => {
    const dt = k % 2 ? 200 : -200;
    const other = lasts[(k + 1) % lasts.length].e.plan;
    const plan = JSON.parse(JSON.stringify(e.plan));
    const src = JSON.parse(JSON.stringify(other));
    plan.stops = src.stops; plan.waypoints = src.waypoints; plan.visits = src.visits.map((v) => ({ ...v, arrivalTime: v.arrivalTime + dt, plannedExitTime: v.plannedExitTime + dt }));
    plan.dispatchTime += dt; plan.plannedEndTime += dt;
    list[list.length - 1] = { ...e, plan };
  });
  const before = armScores(sim, baseStops, focal, ["shuffled", "M2-L2"]);
  const after = armScores(c, c.pendingBatches.length ? c.pendingBatches[0].stops : c.pickers[stopPath].orderedStops.slice(), focal, ["shuffled", "M2-L2"]);
  assert.notEqual(after["M2-L2"], before["M2-L2"], "positive control: rewriting the true peer plans did not change M2-L2");
  assert.equal(after.shuffled, before.shuffled, "shuffled read the true peer plans");
  console.log("shuffled: rewriting the true peer plans (context fixed) leaves its record identical; M2-L2's changes  ok");
}

// 3. A new WMS confirmation changes L2 and must not change L1.
{
  const { copy: c } = cloneSim(sim);
  const focal = ids[0];
  let added = null;
  for (const peer of JSON.parse(base.L1[focal]).peers) {
    const list = c.issuedPlans.get(peer.pickerId);
    const entry = list[list.length - 1];
    const tid = entry.taskIds.find((x) => x && !c.wms.confirmTimes.has(x));
    if (tid) { c.wms.confirmTimes.set(tid, c.simTime); added = tid; break; }
  }
  assert(added, "no unconfirmed task of a peer's latest trip at the snapshot");
  assert.notEqual(ser(observe(c, "L2", focal)), base.L2[focal], "a new WMS confirmation did not change L2");
  assert.equal(ser(observe(c, "L1", focal)), base.L1[focal], "a new WMS confirmation changed L1");
  console.log("WMS confirmation: changes L2, leaves L1 unchanged  ok");
}

// 3b. A WMS trip completion or cancellation changes L2 (peer.ended) and must not change L1.
{
  for (const cancelled of [false, true]) {
    const { copy: c } = cloneSim(sim);
    const focal = ids[0];
    let peerId = null;
    for (const peer of JSON.parse(base.L2[focal]).peers) {
      if (peer.ended) continue;
      const list = c.issuedPlans.get(peer.pickerId);
      c.wms.batchEndTimes.set(list[list.length - 1].batchId, { t: c.simTime, cancelled });
      peerId = peer.pickerId;
      break;
    }
    assert(peerId, "no peer with an open trip at the snapshot");
    const o2 = observe(c, "L2", focal);
    assert.notEqual(ser(o2), base.L2[focal], "a WMS trip end did not change L2");
    assert.deepEqual(o2.peers.find((p) => p.pickerId === peerId).ended, { t: c.simTime, cancelled });
    assert.equal(ser(observe(c, "L1", focal)), base.L1[focal], "a WMS trip end changed L1");
  }
  const endedAtSnap = JSON.parse(base.L2[ids[0]]).peers.filter((p) => p.ended).length;
  console.log(`WMS trip completion and cancellation: change L2 (peer.ended), leave L1 unchanged; ${endedAtSnap} peer(s) already ended at the snapshot  ok`);
}

// 4. Observing never writes to the sim: observe repeatedly on one clone, then advance it and an untouched
// clone 10 minutes; both must end identical.
{
  const { copy: a } = cloneSim(sim);
  const { copy: b } = cloneSim(sim);
  for (const level of [...LEVELS_TESTED, "privileged"]) for (const id of ids) for (let k = 0; k < 3; k++) observe(a, level, id);
  for (const s of [a, b]) while (s.simTime < T_SNAP + 600 - 1e-9) s.step(FIXED_DT);
  assert.equal(ser(a.getKpis()), ser(b.getKpis()), "observing changed the run");
  console.log("observe is read-only: a clone observed 54 times runs identically to an untouched clone for 10 min  ok");
}
console.log("observation leak test passed");
