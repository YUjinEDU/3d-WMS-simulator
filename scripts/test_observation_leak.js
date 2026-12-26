#!/usr/bin/env node
// Leak test for the dispatch observations (src/core/sim/planning/observe.js; docs/study1/experiment-design.md sec. 4).
// Usage: node scripts/test_observation_leak.js [--quick]
//   --quick (verify.sh, the default gate): 3 randomisation trials in section 1 and at most 3 sampled dispatches per arm in
//   section 5, instead of 6 and 6; every positive control and the injected leak must still fire (docs/testing.md).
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
// every level; a new WMS confirmation changes L1S and L2 and must NOT change L1 or L1E; a trip completion or
// cancellation changes L1E and L2 and must NOT change L1 or L1S.
// Section 5 runs the ACTUAL runner (scripts/research/run_arm.js runArm, policy built by buildArmPolicy) for
// every arm, and at sampled dispatches replays the decision on a clone whose forbidden state is randomised
// jointly (true positions, the other pickers' live route progress, future waves, random-stream state, ...):
// any arm whose decision record changes fails. Positive controls there: a scan changes a scan-reading arm and
// no other, a trip end changes an end-reading arm and no other; and an injected leak (true picker x folded
// into the peers' dispatch times before the arm sees them) is caught.
const assert = require("node:assert/strict");
const { WarehouseSim, FIXED_DT, buildHeadlessLayout, buildDefaultParams } = require("../src/core/sim");
const { observe, candidateViews, LEVELS } = require("../src/core/sim/planning/observe");
const { scoreCandidates } = require("../src/core/sim/planning/propagate");
const { makeProjectionPredictor } = require("../src/core/sim/planning/predictors");
const { enumerateRouteCandidates } = require("../src/core/footwear/routing");
const { cloneSim, immutableInputs } = require("./research/sim_clone");
const { ARM_IDS, makeArm } = require("../src/core/sim/planning/studyArms");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }

const LEVELS_TESTED = ["L1", "L1E", "L1S", "L2"];
const HAS_SCANS = new Set(["L1S", "L2"]), HAS_ENDS = new Set(["L1E", "L2"]);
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
// M3-L1: the tracked model when present, else a fixed synthetic one (the invariance must hold for any weights).
const m3Model = (() => {
  const f = require("node:path").join(__dirname, "..", "research", "study1", "m3_model.json");
  return require("node:fs").existsSync(f) ? JSON.parse(require("node:fs").readFileSync(f, "utf8")) : require("../src/core/sim/planning/m3").syntheticModel(7);
})();
function armScores(s, stops, focalId, armIds = ARM_IDS) {
  const drop = s.traffic.packingQueueSpot(0);
  const cands = enumerateRouteCandidates(stops, s.supportPoints, s.T, s.io, { x: drop.x, z: drop.z });
  const views = candidateViews(cands, stops);
  const out = {};
  for (const id of armIds) {
    let rec = null;
    const arm = makeArm(id, { params, staticTable, donorBank, m3Model, runId: "test", onDecision: (d) => { rec = d; } });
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
// 0. What predictor code receives (studyArms): predictorView is deep-frozen and carries no identity, and the
// parameter object carries only the whitelisted keys (no seed, no live config).
{
  const { predictorView } = require("../src/core/sim/planning/observe");
  const { predictorParams, PARAM_KEYS } = require("../src/core/sim/planning/predictors");
  const FORBIDDEN_KEYS = new Set(["self", "pickerId", "tripSeq", "candidateId", "locId", "orderId", "aisleZ", "totalDistance", "index", "z", "exitSide", "id"]);
  const walk = (v, p) => {
    if (v === null || typeof v !== "object") return;
    assert(Object.isFrozen(v), `${p} is not frozen`);
    for (const k of Object.keys(v)) { assert(!FORBIDDEN_KEYS.has(k), `predictorView carries ${p}.${k}`); walk(v[k], `${p}.${k}`); }
  };
  for (const level of LEVELS_TESTED) for (const id of ids) {
    const view = predictorView(observe(sim, level, id), { clockOffsetSec: 25.8 });
    walk(view, `view(${level})`);
    assert.equal(view.peers.length, JSON.parse(base[level][id]).peers.length, "predictorView dropped a peer");
  }
  const pp = predictorParams(sim.config);
  assert(Object.isFrozen(pp), "predictorParams is not frozen");
  assert(Object.keys(pp).every((k) => PARAM_KEYS.includes(k)) && !("seed" in pp), `predictorParams carries ${Object.keys(pp).filter((k) => !PARAM_KEYS.includes(k))}`);
  assert(Object.keys(sim.config).length > Object.keys(pp).length + 20, "the config is not much larger than the whitelist: test is vacuous");
  console.log(`predictor input: predictorView deep-frozen with no identity keys at ${LEVELS_TESTED.join(", ")}; predictorParams = ${Object.keys(pp).length} whitelisted keys of ${Object.keys(sim.config).length}  ok`);
}

const nPeers = JSON.parse(base.L2[ids[0]]).peers.length;
const nScans = JSON.parse(base.L2[ids[0]]).peers.reduce((n, p) => n + p.scans.length, 0);
console.log(`snapshot at ${T_SNAP} s: ${sim.issuedPlans.size} pickers with plans; focal ${ids[0]} sees ${nPeers} peers, ${nScans} scan records at L2`);
assert(nScans > 0, "no scan records at the snapshot: L2 untested");
for (const level of LEVELS_TESTED) {
  const peers = JSON.parse(base[level][ids[0]]).peers;
  assert.equal(peers.every((p) => "scans" in p), HAS_SCANS.has(level), `${level}: scans present iff the level carries scans`);
  assert.equal(peers.every((p) => "ended" in p), HAS_ENDS.has(level), `${level}: ended present iff the level carries trip ends`);
  assert(!peers.some((p) => ("scans" in p) !== HAS_SCANS.has(level) || ("ended" in p) !== HAS_ENDS.has(level)), `${level}: field set differs between peers`);
}

// 1. Forbidden fields randomised jointly: observations, candidates and scores unchanged.
const QUICK = process.argv.includes("--quick");
const TRIALS = QUICK ? 3 : 6;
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
console.log(`forbidden fields randomised jointly, ${TRIALS} trials: ${compared} observations identical; candidates and M2 scores identical at ${LEVELS_TESTED.join(", ")}  ok`);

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
  console.log("positive control: a peer's issued dispatch time changes every level  ok");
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

// 3. A new WMS confirmation changes L1S and L2 and must not change L1 or L1E.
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
  for (const level of LEVELS_TESTED) {
    if (HAS_SCANS.has(level)) assert.notEqual(ser(observe(c, level, focal)), base[level][focal], `a new WMS confirmation did not change ${level}`);
    else assert.equal(ser(observe(c, level, focal)), base[level][focal], `a new WMS confirmation changed ${level}`);
  }
  console.log("WMS confirmation: changes L1S and L2, leaves L1 and L1E unchanged  ok");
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
    for (const level of LEVELS_TESTED) {
      const o2 = observe(c, level, focal);
      if (HAS_ENDS.has(level)) {
        assert.notEqual(ser(o2), base[level][focal], `a WMS trip end did not change ${level}`);
        assert.deepEqual(o2.peers.find((p) => p.pickerId === peerId).ended, { t: c.simTime, cancelled });
      } else assert.equal(ser(o2), base[level][focal], `a WMS trip end changed ${level}`);
    }
  }
  const endedAtSnap = JSON.parse(base.L2[ids[0]]).peers.filter((p) => p.ended).length;
  console.log(`WMS trip completion and cancellation: change L1E and L2 (peer.ended), leave L1 and L1S unchanged; ${endedAtSnap} peer(s) already ended at the snapshot  ok`);
}

// 4. Observing never writes to the sim: observe repeatedly on one clone, then advance it and an untouched
// clone 10 minutes; both must end identical.
{
  const { copy: a } = cloneSim(sim);
  const { copy: b } = cloneSim(sim);
  for (const level of [...LEVELS_TESTED, "privileged"]) for (const id of ids) for (let k = 0; k < 3; k++) observe(a, level, id);
  for (const s of [a, b]) while (s.simTime < T_SNAP + 600 - 1e-9) s.step(FIXED_DT);
  assert.equal(ser(a.getKpis()), ser(b.getKpis()), "observing changed the run");
  console.log(`observe is read-only: a clone observed ${(LEVELS_TESTED.length + 1) * ids.length * 3} times runs identically to an untouched clone for 10 min  ok`);
}

// 5. The runner path. For every arm, runArm (the code that produces the study's records) runs a short shift;
// a wrapper around the runner's own policy samples dispatches. At each sampled dispatch a probe policy built by
// the same buildArmPolicy decides (a) on the runner's input, (b) on a clone of the sim at that instant with
// every forbidden field randomised jointly, the observation recomputed from the clone (and the clone's
// planning helpers). (a) must equal the runner's own choice, and (b) must equal (a), decision record and all.
// Positive controls on the same dispatches: (c) a peer's open trip gets a new WMS confirmation on a clone,
// (d) a peer's open trip is marked ended on a clone. A scan must change some decision record of every arm
// reading scans (M*-L1S, M*-L2) and none of any other arm; a trip end likewise for M*-L1E and M*-L2 (and
// shuffled, whose donor context counts open trips). (e) an injected leak, the true x of each peer folded into
// its dispatch time before the arm sees the observation, must change a record under randomisation.
{
  const { runArm, buildArmPolicy } = require("./research/run_arm");
  const { parseArm } = require("../src/core/sim/planning/studyArms");
  const HOURS = 1.25, EVERY = 3, MAX_SAMPLES = QUICK ? 3 : 6;
  const cfgBase = { seed: 1003, tape: "train", hours: HOURS, warmupMin: 20, entries: false };
  const stable = (rec) => { if (!rec) return null; const { inferMs, ...x } = rec; return ser(x); };
  const failures = [];
  const seen = { scan: {}, end: {} };
  let leakCaught = 0, samplesTotal = 0;
  const bankFile = require("./research/run_arm").DEFAULTS.bankFile;
  const fs = require("node:fs");
  const runnerArms = ARM_IDS.filter((a) => a !== "shuffled" || fs.existsSync(bankFile));
  if (runnerArms.length < ARM_IDS.length) console.log(`runner path: shuffled skipped (no donor bank at ${bankFile}; node scripts/research/fit_controls.js builds it)`);
  const sharedBank = runnerArms.includes("shuffled") ? JSON.parse(fs.readFileSync(bankFile, "utf8")) : null;
  // M3-L1 reads its model from a file: the tracked model when present, else the synthetic one written to a temp file.
  const m3File = (() => {
    const f = require("./research/run_arm").DEFAULTS.m3File;
    if (fs.existsSync(f)) return f;
    const t = require("node:path").join(require("node:os").tmpdir(), `m3_synthetic_${process.pid}.json`);
    fs.writeFileSync(t, JSON.stringify(m3Model));
    return t;
  })();
  for (const arm of runnerArms) {
    const cfg = { ...cfgBase, arm, ...(arm === "M3-L1" ? { m3File } : {}) };
    let k = 0, samples = 0;
    let probeRec = null;
    const probe = buildArmPolicy(cfg, { onDecision: (d) => { probeRec = d; }, donorBank: sharedBank }).policy;
    const decide = (input) => { probeRec = null; const c = probe.choose(input); return { c, rec: stable(probeRec) }; };
    const pa = parseArm(arm);
    const readsScans = Boolean(pa && HAS_SCANS.has(pa.level));
    const readsEnds = Boolean(pa && HAS_ENDS.has(pa.level)) || arm === "shuffled";
    seen.scan[arm] = 0; seen.end[arm] = 0;
    runArm(cfg, { donorBank: sharedBank, afterBuild: (sim) => {
      const pol = sim.dispatchPolicy;
      sim.dispatchPolicy = Object.freeze({ ...pol, choose: (input) => {
        const choice = pol.choose(input);
        if (k++ % EVERY !== 0 || samples >= MAX_SAMPLES || input.candidates.length < 2) return choice;
        samples++;
        const a = decide(input);
        if (a.c !== choice) failures.push(`${arm}: probe chose ${a.c}, runner ${choice} at t=${input.now}`);
        const inputs = immutableInputs(sim); // the same for every clone of this dispatch
        const withClone = (mutate, obsHook = null) => {
          const { copy: c } = cloneSim(sim, inputs);
          mutate(c);
          let obs = observe(c, probe.level, input.picker.id);
          if (obsHook) obs = obsHook(obs, c);
          return decide({ ...input, observation: obs, planning: c.planning });
        };
        // (b) forbidden state randomised jointly.
        const b = withClone(randomiseForbidden);
        if (b.rec !== a.rec) failures.push(`${arm}: decision record changed under forbidden-state randomisation at t=${input.now}`);
        // (c) a new WMS confirmation for every peer's open trip.
        const c = withClone((cl) => {
          for (const [pid, list] of cl.issuedPlans) {
            if (pid === input.picker.id) continue;
            const e = list[list.length - 1];
            const tid = e.taskIds.find((x) => x && !cl.wms.confirmTimes.has(x));
            if (tid) cl.wms.confirmTimes.set(tid, cl.simTime);
          }
        });
        if (c.rec !== a.rec) seen.scan[arm]++;
        // (d) every peer's open trip marked completed now.
        const d = withClone((cl) => {
          for (const [pid, list] of cl.issuedPlans) {
            if (pid === input.picker.id) continue;
            const e = list[list.length - 1];
            if (!cl.wms.batchEndTimes.has(e.batchId)) cl.wms.batchEndTimes.set(e.batchId, { t: cl.simTime, cancelled: false });
          }
        });
        if (d.rec !== a.rec) seen.end[arm]++;
        // (e) injected leak: the true x of each peer folded into its dispatch time (and timetable).
        if (pa || arm === "M3-L1") {
          const leak = (obs, s2) => {
            const o = JSON.parse(JSON.stringify(obs));
            for (const p of o.peers) {
              const dx = s2.pickers.find((q) => q.id === p.pickerId).x;
              p.dispatchTime += dx;
              for (const v of p.visits) { v.arrivalTime += dx; v.plannedExitTime += dx; }
            }
            return o;
          };
          const e0 = withClone(() => {}, leak), e1 = withClone(randomiseForbidden, leak);
          if (e0.rec !== e1.rec) leakCaught++;
        }
        return choice;
      } });
    } });
    samplesTotal += samples;
    assert(samples >= 3, `${arm}: only ${samples} sampled dispatches with several candidates`);
  }
  assert.deepEqual(failures, [], failures.join("; "));
  for (const arm of runnerArms) {
    const pa = parseArm(arm);
    const readsScans = Boolean(pa && HAS_SCANS.has(pa.level));
    const readsEnds = Boolean(pa && HAS_ENDS.has(pa.level)) || arm === "shuffled";
    if (readsScans) assert(seen.scan[arm] > 0, `${arm}: new WMS confirmations never changed its decision record (positive control)`);
    else assert.equal(seen.scan[arm], 0, `${arm}: a WMS confirmation changed its decision record, but its level carries no scans`);
    if (readsEnds) assert(seen.end[arm] > 0, `${arm}: trip ends never changed its decision record (positive control)`);
    else assert.equal(seen.end[arm], 0, `${arm}: a trip end changed its decision record, but its level carries no trip ends`);
  }
  assert(leakCaught > 0, "injected leak (true x in the peers' dispatch times) was never caught");
  console.log(`runner path (${runnerArms.length} arms, ${samplesTotal} sampled dispatches): decision records identical under joint randomisation of forbidden state; ` +
    `scans change exactly the scan-reading arms ${JSON.stringify(Object.fromEntries(Object.entries(seen.scan).filter(([, n]) => n)))}; ` +
    `trip ends exactly the end-reading arms ${JSON.stringify(Object.fromEntries(Object.entries(seen.end).filter(([, n]) => n)))}; injected leak caught at ${leakCaught} dispatches  ok`);
}
console.log("observation leak test passed");
