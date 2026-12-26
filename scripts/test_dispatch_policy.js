#!/usr/bin/env node
// Dispatch policy hook (src/core/sim/planning/dispatchPolicies.js, stepDispatch; docs/study1/experiment-design.md
// sec. 3 and gate 6 of sec. 8).
// Usage: node scripts/test_dispatch_policy.js [--jobs=N]   (N headless children at a time, default 4; the
//        mutation runner passes 1, since its own jobs are the parallelism)
//  1. shipped is today's behaviour: sim_headless --json (4 h, CLASS-BASED, 6 pickers) for seeds 9173 and 1,
//     with the policy omitted and with --policy shipped, hashes to the pinned values.
//  2. Frozen plans: under frozen-shortest and under shipped + freezePlan no picker's route version or
//     waypoints change after dispatch, while shipped itself does re-sequence (control). Every executed route
//     equals its issued plan except the logged deviation swap, and the picker stands at the cell it picks.
//  3. A scored policy with a constant-zero predictor equals frozen-shortest exactly (KPIs, issued plans,
//     every choice is candidate 0), and scores candidates on the issued plans' clock (nominal setup).
//  4. Candidates handed to a policy pass validateCandidate, and nothing a policy receives reaches a live
//     simulator object (picker, its waypoints or stops, a stock cell, the sim, traffic or WMS).
//  5. The issued plan does not depend on hidden picker factors (walk and pick speed).
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { execFile } = require("node:child_process");
const path = require("node:path");
const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../src/core/sim");
const { makeScoredPolicy } = require("../src/core/sim/planning/dispatchPolicies");
const { validateCandidate } = require("../src/core/footwear/routing");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }

// sha256 of the trimmed `sim_headless.js --json` output. Re-pin only for a deliberate behaviour change and
// say why in the commit. History: before the route deviation fix (commit 1aaab6b) seed 9173 hashed to
// b473925cfc3457e86dcbd92a92565cefcda5a5e9297b9358839b8b3d02ff5e7b, identical to main 54c90d4; seed 1 is
// unchanged by the fix.
// Re-pinned at the merge with the forklift hold fix and the off-shift picker fix (step 2.5a-3), which change
// trajectories for reasons unrelated to the hook. Checked at that merge: with routeDeviationProb = 0 the KPIs
// and pick-time distribution with and without the hook are byte-identical (CLASS-BASED 6P seeds 9173 and 1,
// RANDOM 8P seed 2), so the hook itself is neutral apart from the deviation fix.
// Re-pinned for task 3a (picking continues during inbound): removing the inbound dispatch pause changes every
// CLASS-BASED run that receives a truck. Previous pins: 9173 774975ec...b858e, 1 2c3bc244...d072d.
// Re-pinned for the forklift follow-up (via re-plan at rest, route claim shrinks, segDist point clamp,
// stop-exclusive pickups): forklift trajectories change, and through forkliftBound the pickers'. Policy omitted
// and shipped still hash identically. Previous pins: 9173 efecee9d...85283, 1 449893fb...85292.
// Re-pinned for the push/pull trolley coupling (step 2.5b-1): in-aisle reversals stop and turn the body instead
// of swinging the trolley, so every picker trajectory changes. Policy omitted and shipped still hash
// identically. Previous pins: 9173 5027bcc3...5b186, 1 0a94396a...9e4d2.
// Re-pinned for the picker-forklift yield rule and wait-cycle backstop: the JSON gains traffic.pickerVehicleYields
// and traffic.vehicleCycleBackoffs. Checked against main 021562e: for both seeds these two fields (0 and 0) are
// the only difference, so behaviour is unchanged. Previous pins: 9173 23c6dfc7...9eef47, 1 d267a362...5d489e.
// Re-pinned again for traffic.forcedBackoffs (the same count as vehicleCycleBackoffs, under the name the study
// harness reads, run_arm forcedBackoffsOf): one more JSON field, no behaviour change. Previous pins: 9173
// fb44677d...341d7d, 1 f5d4cf9a...1a1f30.
// Re-pinned for the refuge walk along the aisle axis (two-body invariant on the yield path, collision gate):
// refuge trajectories change, and through them the KPIs slightly (seed 9173: 1434 -> 1435 lines picked; seed 1:
// 1334 -> 1335). Previous pins: 9173 73b25b73...f72ee8, 1 83413b69...6fde78.
// Re-pinned for the forklift end-stand rule and the forklift-cycle retreat: the JSON gains traffic.forkliftRetreats
// and traffic.maxBackoffStreak (0 and 0 for both seeds). Seed 9173 is otherwise identical to 3bd287c; seed 1 changes
// because the end-stand rule refuses a forklift grant past a waiting truck (no back-off, no retreat in either run;
// seed 1: 1335 -> 1362 lines picked). Previous pins: 9173 1de4bb20...359158, 1 e211a938...f5ed5e8.
// Re-pinned for the trolley that turns about its own axle in corridors (commit bfb32d5, which re-recorded the goldens but
// not these pins): every corridor turn changes. Checked: bfb32d5 and the commit of this pin hash identically, policy omitted
// and shipped too (seed 9173: 1435 -> 1426 lines picked; seed 1: 1362 -> 1408). Previous pins: 9173 4a963796...32ca4d,
// 1 c1c4c2d2...9f52dd.
// Re-pinned for the rebuilt walking (docs/sim/movement-behaviour.md, first section: one rig, own ways round, a pick begins at
// its place): every trajectory changes. Policy omitted and shipped hash identically (seed 9173: 1426 -> 1483 lines picked;
// seed 1: 1408 -> 1404). Previous pins: 9173 f5016d51...aa70a8d3a, 1 f202bea9...6aa6a.
const PINNED = {
  9173: "0846e9967a82ffb93b496797729c9d293be4f1ee32f94628d1b7f4054efbb411",
  1: "a7482e1e521fa3b637455c8fd9bc9fa48ecc235d5790ea9ef573140598458e8c",
};

const layouts = {};
function makeSim({ strategy = "RANDOM", seed = 9173, pickerCount = 6, realism = {}, dispatchPolicy = null } = {}) {
  layouts[strategy] = layouts[strategy] || buildHeadlessLayout(data, strategy, cad);
  return new WarehouseSim({ ...layouts[strategy], refs: data.refs, demand, waves, skus, pickerCount, packStationCount: 4, forkliftCount: 2,
    realism: { enabled: true, seed, ...realism }, dispatchPolicy });
}
const runTo = (sim, t, each = null) => { while (sim.simTime < t - 1e-9) { sim.step(FIXED_DT); if (each) each(sim); } };

function headless(args) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [path.join(__dirname, "sim_headless.js"), "--json", ...args], { maxBuffer: 1 << 24 }, (err, out) => {
      if (err) reject(err); else resolve(crypto.createHash("sha256").update(out.trim()).digest("hex"));
    });
  });
}

// Watches every picker each tick: the route version and the waypoints must not change between dispatch and
// the next dispatch of the same picker. Returns the number of mid-trip changes seen.
function routeWatcher() {
  const seen = new Map();
  let changes = 0;
  const check = (sim) => {
    for (let i = 0; i < sim.pickerCount; i++) {
      const p = sim.pickers[i];
      if (!p.tripSeq) continue;
      const s = seen.get(p.id);
      if (!s || s.tripSeq !== p.tripSeq) {
        if (s && JSON.stringify(s.arr) !== s.wps) changes++;
        seen.set(p.id, { tripSeq: p.tripSeq, rv: p.routeVersion, wps: JSON.stringify(p.waypoints), arr: p.waypoints });
        continue;
      }
      // Which table it unloads at, or where it waits for one, is not known at dispatch: that last way, after the last pick, is no
      // part of the plan (picking.js, queue_unload).
      if (p.routeVersion !== s.rv) { if (p.phase !== "queue_unload") changes++; s.rv = p.routeVersion; }
    }
  };
  const finish = () => { for (const s of seen.values()) if (JSON.stringify(s.arr) !== s.wps) changes++; return changes; };
  return { check, finish };
}

// Every finished trip: picks as walked equal the issued order, with the logged pair swapped if the
// deviation fired; the picker stands at the cell it picks; the registry holds the same issued plan.
function checkExecuted(sim, label) {
  let trips = 0, deviated = 0;
  for (const log of sim.dispatchLog) {
    if (log.picks.length !== log.issuedOrder.length) continue; // trip still running at the end
    const expected = log.issuedOrder.slice();
    if (log.deviationPair !== null) {
      const k = log.deviationPair;
      [expected[k], expected[k + 1]] = [expected[k + 1], expected[k]];
      deviated++;
    }
    assert.deepEqual(log.picks.map((x) => x.taskKey), expected, `${label}: ${log.pickerId} trip ${log.tripSeq} executed route differs from its issued plan`);
    assert.deepEqual(log.executedOrder, expected, `${label}: ${log.pickerId} trip ${log.tripSeq} logged executed order differs`);
    for (const pk of log.picks) {
      assert(pk.standX === pk.cellX && pk.standZ === pk.cellZ, `${label}: ${log.pickerId} trip ${log.tripSeq} stood at (${pk.standX}, ${pk.standZ}) and picked the cell at (${pk.cellX}, ${pk.cellZ})`);
    }
    // The registry plan is the pre-swap issued order: with the logged pair swapped it must give the cells
    // picked, in order (a plan copied after the swap fails here).
    const plan = sim.issuedPlans.get(log.pickerId)[log.tripSeq - 1].plan;
    assert(Object.isFrozen(plan) && Object.isFrozen(plan.waypoints[0]) && Object.isFrozen(plan.stops[0].slot), `${label}: issued plan is not deep-frozen`);
    const planLocs = plan.stops.map((st) => st.locId);
    if (log.deviationPair !== null) {
      const k = log.deviationPair;
      [planLocs[k], planLocs[k + 1]] = [planLocs[k + 1], planLocs[k]];
    }
    assert.deepEqual(log.picks.map((x) => x.locId), planLocs, `${label}: ${log.pickerId} trip ${log.tripSeq} picks differ from the registry's issued plan`);
    assert.equal(plan.candidateId, log.candidateId);
    trips++;
  }
  return { trips, deviated };
}

(async () => {
  // ---------------------------------------------------------------- 1. shipped byte identity (gate 6)
  const tasks = [];
  for (const seed of Object.keys(PINNED)) {
    tasks.push(() => headless(["--seed", seed]).then((h) => [seed, "omitted", h]));
    tasks.push(() => headless(["--seed", seed, "--policy", "shipped"]).then((h) => [seed, "shipped", h]));
  }
  const jobsArg = process.argv.find((a) => a.startsWith("--jobs="));
  const width = Math.max(1, Math.min(4, jobsArg ? Number(jobsArg.slice(7)) : 4));
  const results = new Array(tasks.length);
  let next = 0;
  await Promise.all(Array.from({ length: width }, async () => { while (next < tasks.length) { const i = next++; results[i] = await tasks[i](); } }));
  for (const [seed, how, h] of results) {
    assert.equal(h, PINNED[seed], `shipped (policy ${how}) seed ${seed}: sim_headless --json changed`);
  }
  console.log("shipped: sim_headless --json for seeds 9173 and 1 matches the pinned hashes, policy omitted and explicit  ok");

  // ---------------------------------------------------------------- 2. frozen plans
  const H2 = 7200;
  const noCancel = { batchCancelProb: 0 };
  {
    const sim = makeSim({ realism: noCancel });
    const w = routeWatcher();
    runTo(sim, H2, w.check);
    const n = w.finish();
    assert(n > 0, "control: shipped never re-sequenced a route, so the freeze tests prove nothing");
    console.log(`control: shipped re-sequences (${n} mid-trip route changes in 2 h)`);
  }
  for (const [label, opts] of [
    ["shipped + freezePlan", { realism: { ...noCancel, freezePlan: true } }],
    ["frozen-shortest", { realism: { ...noCancel, dispatchPolicy: "frozen-shortest", routeDeviationProb: 0.3 } }],
  ]) {
    const sim = makeSim(opts);
    const w = routeWatcher();
    runTo(sim, H2, w.check);
    assert.equal(w.finish(), 0, `${label}: a route changed after dispatch`);
    const { trips, deviated } = checkExecuted(sim, label);
    assert(trips >= 20, `${label}: only ${trips} finished trips`);
    if (label === "frozen-shortest") {
      assert(deviated > 0, "frozen-shortest: no deviation swap fired, the swap path is untested");
      assert(sim.dispatchLog.every((l) => l.choice === 0), "frozen-shortest chose a candidate other than 0");
    }
    console.log(`${label}: no route change after dispatch; ${trips} trips executed as issued (${deviated} with the logged swap), picker at the picked cell  ok`);
  }

  // ---------------------------------------------------------------- 3. scored, zero predictor == F0
  {
    // Zero predictor that records the arrival times it is asked about: candidate 0 is scored first, so the
    // first visits of each dispatch must carry exactly the issued plan's timetable (one clock for the
    // focal candidates and the peers' plans).
    const asked = [];
    const zero = makeScoredPolicy({ name: "scored-zero", level: "L2", predictor: () => {
      const rec = [];
      asked.push(rec);
      return (v) => { rec.push(v.arrivalTime); return 0; };
    } });
    const a = makeSim({ seed: 1, realism: { dispatchPolicy: "frozen-shortest" } });
    const b = makeSim({ seed: 1, dispatchPolicy: zero });
    runTo(a, H2);
    runTo(b, H2);
    assert(b.dispatchLog.length > 20 && b.dispatchLog.every((l) => l.choice === 0), "scored-zero chose a candidate other than 0");
    assert(b.dispatchLog.some((l) => l.nCandidates > 1), "no dispatch had more than one candidate");
    assert.equal(JSON.stringify(b.getKpis()), JSON.stringify(a.getKpis()), "scored-zero KPIs differ from frozen-shortest");
    assert.equal(asked.length, b.dispatchLog.length);
    b.dispatchLog.forEach((log, d) => {
      const plan = b.issuedPlans.get(log.pickerId)[log.tripSeq - 1].plan;
      assert.deepEqual(asked[d].slice(0, plan.visits.length), plan.visits.map((v) => v.arrivalTime),
        `scored policy and issued plan run on different clocks (dispatch ${d})`);
    });
    const plans = (s) => JSON.stringify([...s.issuedPlans].map(([id, l]) => [id, l.map((e) => ({ ...e.plan, policy: null }))]));
    assert.equal(plans(b), plans(a), "scored-zero issued plans differ from frozen-shortest");
    console.log(`scored with a zero predictor equals frozen-shortest: ${b.dispatchLog.length} dispatches all candidate 0, KPIs and issued plans identical  ok`);
  }

  // ---------------------------------------------------------------- 4. what a policy receives
  {
    let sim = null, calls = 0, multi = 0;
    const spy = Object.freeze({
      name: "spy-last", level: "L2", fifoBatch: true, freezePlan: true,
      choose(args) {
        calls++;
        const { candidates, batch, planning } = args;
        assert.deepEqual(Object.keys(args).sort(), ["batch", "candidates", "draw", "now", "observation", "picker", "planning"]);
        assert.equal(typeof args.draw, "function");
        assert.deepEqual(Object.keys(planning).sort(), ["classify", "handlingTime", "setupSecFor", "speed"]);
        assert.deepEqual(Object.keys(args.picker).sort(), ["id", "index"]);
        assert.deepEqual(Object.keys(batch), ["stops"]);
        assert(candidates.length >= 1);
        // Exact allow-lists: a raw candidate (stop objects with loc and cell) must fail here even though the
        // batch being dispatched is no longer in pendingBatches.
        const stopKeys = (st) => assert.deepEqual(Object.keys(st).sort(), ["aisleZ", "locId", "orderId", "slot"], "stop view keys");
        for (const st of batch.stops) { stopKeys(st); assert.deepEqual(Object.keys(st.slot).sort(), ["x", "y"]); }
        for (const c of candidates) {
          assert.deepEqual(Object.keys(c).sort(), ["id", "orderedStops", "rank", "totalDistance", "unloadWaypointIndex", "waypoints"], "candidate keys");
          c.orderedStops.forEach(stopKeys);
          for (const w of c.waypoints) assert.deepEqual(Object.keys(w).sort(), ["stopIndex", "x", "z"], "waypoint keys");
        }
        if (candidates.length > 1) multi++;
        for (const c of candidates) {
          const errs = validateCandidate(c, batch.stops, { io: sim.io, reference: candidates[0] });
          assert.deepEqual(errs, [], `candidate ${c.id} invalid: ${errs.join("; ")}`);
        }
        // No live object reachable from anything but the static planning helpers.
        const live = new Set([sim, sim.traffic, sim.wms, sim.config, sim.trueInventory, sim.issuedPlans]);
        for (const p of sim.pickers) {
          live.add(p); live.add(p.waypoints); live.add(p.orderedStops);
          for (const x of p.waypoints) live.add(x);
          for (const s of p.orderedStops) { live.add(s); live.add(s.cell); live.add(s.slot); }
        }
        for (const list of sim.issuedPlans.values()) for (const e of list) { live.add(e.plan); live.add(e.plan.waypoints); live.add(e.plan.stops); }
        for (const b of sim.pendingBatches) for (const s of b.stops) { live.add(s); live.add(s.cell); live.add(s.slot); }
        const walk = (v, where) => {
          if (v === null || typeof v !== "object") { assert(typeof v !== "function", `function at ${where}`); return; }
          assert(!live.has(v), `a live simulator object is reachable at ${where}`);
          for (const k of Object.keys(v)) walk(v[k], `${where}.${k}`);
        };
        for (const k of ["candidates", "observation", "picker", "batch", "now"]) walk(args[k], k);
        return candidates.length - 1;
      },
    });
    sim = makeSim({ seed: 2, realism: { batchCancelProb: 0 }, dispatchPolicy: spy });
    const w = routeWatcher();
    runTo(sim, 3600, w.check);
    assert.equal(w.finish(), 0, "spy policy: a route changed after dispatch");
    assert(calls > 10 && multi > 5, `spy saw too few dispatches (${calls}, ${multi} with several candidates)`);
    const { trips } = checkExecuted(sim, "spy-last");
    assert(sim.dispatchLog.some((l) => l.choice > 0), "the last candidate was never issued");
    console.log(`policy input: ${calls} dispatches (${multi} with several candidates), every candidate valid, no live object reachable; last-candidate routes executed as issued on ${trips} trips  ok`);
  }

  // ---------------------------------------------------------------- 5. hidden factors stay hidden
  {
    const a = makeSim({ realism: { dispatchPolicy: "frozen-shortest" } });
    const b = makeSim({ realism: { dispatchPolicy: "frozen-shortest" } });
    b.pickers.forEach((p, i) => { p.walkFactor = 0.6 + 0.1 * i; p.pickFactor = 1.4 - 0.1 * i; });
    a.step(FIXED_DT);
    b.step(FIXED_DT);
    assert(a.issuedPlans.size > 0, "no dispatch on the first tick");
    assert.equal(JSON.stringify([...b.issuedPlans]), JSON.stringify([...a.issuedPlans]), "an issued plan depends on the picker's walk or pick factor");
    assert.notEqual(a.pickers[0].setupDuration, b.pickers[0].setupDuration, "control: the factors did not reach the sampled setup");
    console.log(`issued plans of the first ${a.issuedPlans.size} dispatches identical under different walk and pick factors  ok`);
  }
  console.log("dispatch policy tests passed");
})().catch((e) => { console.error(e); process.exit(1); });
