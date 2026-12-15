// Non-learned waiting-time predictors M1 (rule) and M2 (projection), src/core/sim/planning/predictors.js.
// Usage: node scripts/test_predictors.js
// Fixtures are built with the shared engine (propagateCandidate) on a toy layout, so the visits have
// exactly the shape the simulator hook will pass: 12 west-east aisles at z = 5, 10, ..., 60 spanning
// 1 < x < 21, corridors at x = 0 and x = 22, a cross row at z = -5.
const assert = require("node:assert/strict");
const { buildDefaultParams, samplePickComponents } = require("../src/core/sim/parameters");
const { propagateCandidate, scoreCandidates } = require("../src/core/sim/planning/propagate");
const {
  expectedHandlingSec, makeRulePredictor, makeProjectionPredictor, _internals,
} = require("../src/core/sim/planning/predictors");

const params = buildDefaultParams();
const V = params.walkSpeedTrolley;
const classify = (x, z) => {
  const k = Math.round(z / 5);
  return k >= 1 && k <= 12 && Math.abs(z - 5 * k) < 0.4 && x > 1 && x < 21 ? "A:" + 5 * k : null;
};
const nominal = (stop) => expectedHandlingSec(stop, params).mean;
const stop = (x, y = 1.2) => ({ slot: { x, y } });

// spec: [{ z, dir: +1 | -1, mode: "traverse" | "return", xs: [stop x ...] }]
function candidate(spec, id = "c") {
  const wps = [{ x: 0, z: -5, stopIndex: -1 }];
  const orderedStops = [];
  const goTo = (x, z) => {
    const c = wps[wps.length - 1];
    if (c.x !== x && c.z !== z) { wps.push({ x: c.x, z: -5, stopIndex: -1 }); wps.push({ x, z: -5, stopIndex: -1 }); }
    if (wps[wps.length - 1].x !== x || wps[wps.length - 1].z !== z) wps.push({ x, z, stopIndex: -1 });
  };
  for (const v of spec) {
    const entryX = v.dir > 0 ? 0 : 22;
    const exitX = v.mode === "traverse" ? 22 - entryX : entryX;
    goTo(entryX, v.z);
    const xs = [...v.xs].sort((a, b) => v.dir * (a - b));
    for (const x of xs) { wps.push({ x, z: v.z, stopIndex: orderedStops.length }); orderedStops.push(stop(x, v.y)); }
    wps.push({ x: exitX, z: v.z, stopIndex: -1 });
  }
  goTo(0, -5);
  return { id, rank: 0, waypoints: wps, orderedStops, unloadWaypointIndex: -1 };
}
function plan(spec, dispatchTime, setupSec = 0) {
  return propagateCandidate(candidate(spec), { startTime: dispatchTime, setupSec, speed: V, classify, handlingTime: nominal });
}
function peer(spec, dispatchTime, setupSec = 0, extra = {}) {
  const p = plan(spec, dispatchTime, setupSec);
  return { pickerId: "P" + Math.round(dispatchTime), tripId: "T", dispatchTime, plannedSetupSec: setupSec, visits: p.visits,
    stopCount: p.visits.reduce((n, v) => n + v.stops.length, 0), ...extra };
}
const obsOf = (peers, now = 0, level = "L1") => ({ now, level, walkSpeed: V, peers });
const focal = (z, mode, dir, arrivalTime, insideSec = 30) => ({ aisleId: "A:" + z, mode, entryDir: dir, entrySide: -dir,
  arrivalTime, insideSec, plannedExitTime: arrivalTime + insideSec, stops: [] });
const M1 = makeRulePredictor(params);
const M2 = makeProjectionPredictor(params);
const both = (obs, v) => [M1(obs)(v), M2(obs)(v)];
const checkWait = (w) => assert(Number.isFinite(w) && w >= 0, `waitAt returned ${w}`);

// ------------------------------------------------------------------- 1. handling time vs Monte Carlo
function lcg(seed) { let s = seed >>> 0 || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }
console.log("handling time: analytic vs Monte Carlo (400k draws each)");
for (const [label, prm] of [["default", params], ["interruptions off", { ...params, enabled: false }]]) {
  for (const y of [0.65, 1.2, 1.75]) {
    for (const f of [1, 0.8]) {
      const rng = lcg(1234 + Math.round(y * 100) + Math.round(f * 10));
      const N = 400000;
      let s1 = 0, s2 = 0;
      for (let i = 0; i < N; i++) { const t = samplePickComponents(rng, y, prm, f).total; s1 += t; s2 += t * t; }
      const mcMean = s1 / N, mcVar = s2 / N - mcMean * mcMean;
      const an = expectedHandlingSec(stop(5, y), prm, f);
      const dm = (an.mean - mcMean) / mcMean, dv = (an.variance - mcVar) / mcVar;
      console.log(`  ${label.padEnd(17)} y=${y} f=${f}: mean ${an.mean.toFixed(3)} vs ${mcMean.toFixed(3)} (${(100 * dm).toFixed(2)}%),` +
        ` var ${an.variance.toFixed(2)} vs ${mcVar.toFixed(2)} (${(100 * dv).toFixed(2)}%)`);
      assert(Math.abs(dm) < 0.02, "handling mean off by more than 2%");
      assert(Math.abs(dv) < 0.05, "handling variance off by more than 5%");
    }
  }
}

// ------------------------------------------------------------------- 2. no peers / peers elsewhere
{
  const v = focal(20, "traverse", 1, 100);
  assert.deepEqual(both(obsOf([]), v), [0, 0], "no peers must give 0");
  const elsewhere = [peer([{ z: 10, dir: 1, mode: "return", xs: [6, 9] }, { z: 30, dir: -1, mode: "traverse", xs: [12] }], 60)];
  assert.deepEqual(both(obsOf(elsewhere, 100), v), [0, 0], "peers in other aisles must give 0");
  assert.deepEqual(both(obsOf(elsewhere, 100, "L2"), v), [0, 0]);
  console.log("no peers / peers in other aisles: 0 from both  ok");
}

// ------------------------------------------------- 3. a peer certainly inside, conflicting, ~60 s left
// L2: the peer's scan of its first stop in aisle A:20 arrives at now, two stops and the walk to the exit
// remain. The focal picker arrives at now on a return visit (conflicts with any occupant).
let conflictM1;
{
  const now = 500;
  const pr = peer([{ z: 20, dir: 1, mode: "traverse", xs: [4, 9, 14] }], 300);
  pr.scans = [{ t: now, stopIndex: 0 }];
  const remaining = (14 - 4) / V + 2 * nominal(stop(9)) + (22 - 14) / V;
  const obs = obsOf([pr], now, "L2");
  const vRet = focal(20, "return", 1, now);
  const [m1, m2] = both(obs, vRet);
  checkWait(m1); checkWait(m2);
  console.log(`certain conflicting occupant, remaining ${remaining.toFixed(1)} s: M1 ${m1.toFixed(1)} s, M2 ${m2.toFixed(1)} s`);
  assert(m1 > 0 && m2 > 0, "both must predict a wait");
  assert(Math.abs(m2 - remaining) / remaining < 0.05, "M2 must be within 5% of the remaining occupancy");
  // Arriving 30 s later leaves E[(D - 30)^+] >= E[D] - 30 (Jensen; the gap is the chance the peer is
  // already gone), so between 20 and 30 s less.
  const m2later = M2(obs)(focal(20, "return", 1, now + 30));
  assert(m2later >= m2 - 30 - 0.5 && m2later <= m2 - 20, `M2 at +30 s: ${m2later}`);
  // Opposing traverse conflicts too.
  assert(Math.abs(M2(obs)(focal(20, "traverse", -1, now)) - m2) < 1e-9, "opposing traverse must wait the same");
  conflictM1 = M1(obs)(focal(20, "traverse", -1, now));

  // ---------------------------------------------------------- 4. same-direction traverse peer
  const vSame = focal(20, "traverse", 1, now);
  const [s1, s2] = both(obs, vSame);
  console.log(`same-direction traverse occupant: M1 ${s1.toFixed(1)} s (conflicting ${conflictM1.toFixed(1)} s), M2 ${s2} s`);
  assert.equal(s2, 0, "M2: a same-direction traverse occupant never blocks entry");
  assert(s1 < conflictM1, "M1: same direction must score less than the conflicting case");
}

// --------------------------------------------------------------------------- 5. monotonicity
// "Further away" = a larger gap between the peer's planned presence in the aisle and the focal planned
// presence (both sides). Inside an overlap, moving a peer earlier can legitimately raise M2's wait (it
// becomes more likely to be in the aisle first), so the sweep covers non-overlapping windows only.
{
  const a = 1000, inside = 30;
  for (const vf of [focal(25, "return", 1, a, inside), focal(25, "traverse", -1, a, inside)]) {
    const specP = [{ z: 25, dir: 1, mode: "traverse", xs: [6, 12] }];
    const base = plan(specP, 0).visits[0];
    const mk = (entry) => peer(specP, entry - (base.arrivalTime - 0));
    const occ = base.plannedExitTime - base.arrivalTime;
    for (const level of ["L1", "L2"]) {
      // past side: peer exit planned at a - g
      let prev = [Infinity, Infinity];
      for (let g = 1; g <= 400; g += 3) {
        const w = both(obsOf([mk(a - g - occ)], a - 200, level), vf);
        w.forEach(checkWait);
        assert(w[0] <= prev[0] + 1e-9 && w[1] <= prev[1] + 1e-9, `past side not monotone at gap ${g}: ${w} after ${prev}`);
        prev = w;
      }
      // future side: peer entry planned at focal planned exit + g
      prev = [Infinity, Infinity];
      for (let g = 1; g <= 400; g += 3) {
        const w = both(obsOf([mk(a + inside + g)], a - 200, level), vf);
        w.forEach(checkWait);
        assert(w[0] <= prev[0] + 1e-9 && w[1] <= prev[1] + 1e-9, `future side not monotone at gap ${g}: ${w} after ${prev}`);
        prev = w;
      }
    }
  }
  console.log("monotone in the gap between planned presences (both sides, L1 and L2, return and opposing traverse)  ok");
}

// Whole sweep, overlap included: as the peer's plan slides from far past to far future of the focal
// arrival, each predictor's wait rises to one peak and then only falls (single-peaked).
{
  const a = 1000;
  const specP = [{ z: 35, dir: -1, mode: "traverse", xs: [7, 13] }];
  const base = plan(specP, 0).visits[0];
  for (const vf of [focal(35, "return", 1, a, 30), focal(35, "traverse", 1, a, 30)]) {
    for (const level of ["L1", "L2"]) {
      const seq = [[], []];
      for (let e = a - 500; e <= a + 500; e += 2) {
        const w = both(obsOf([peer(specP, e - base.arrivalTime)], a - 600, level), vf);
        w.forEach(checkWait);
        seq[0].push(w[0]); seq[1].push(w[1]);
      }
      seq.forEach((ws, m) => {
        let fell = false;
        for (let i = 1; i < ws.length; i++) {
          if (ws[i] < ws[i - 1] - 1e-9) fell = true;
          else if (fell && ws[i] > ws[i - 1] + 1e-9) assert.fail(`M${m + 1} ${level} not single-peaked at step ${i}`);
        }
        assert(Math.max(...ws) > 1, `M${m + 1} sweep never conflicts`);
      });
    }
  }
  console.log("single peak over the full sweep, overlap included (M1 and M2, L1 and L2)  ok");
}

// M2 against the closed form for one blocker with entry spread and (almost) fixed inside duration:
// interruptions off and no speed spread, E ~ N(mu, s), D = dMean:
// E[W] = (mu' + D)[Phi(-mu'/s) - Phi((-D - mu')/s)] + s[phi((-D - mu')/s) - phi(-mu'/s)], mu' = mu - a.
{
  const prm = { ...params, enabled: false };
  const m2 = makeProjectionPredictor(prm, { speedSd: 0, setupSd: 25 });
  const nom = (st) => expectedHandlingSec(st, prm).mean;
  const specP = [{ z: 45, dir: 1, mode: "traverse", xs: [6, 12] }];
  const pl = propagateCandidate(candidate(specP), { startTime: 0, setupSec: 0, speed: V, classify, handlingTime: nom });
  const u = pl.visits[0], D = u.plannedExitTime - u.arrivalTime, s = 25;
  const pr = { pickerId: "Q", tripId: "T", dispatchTime: 0, plannedSetupSec: 0, visits: pl.visits, stopCount: 2 };
  const phi = (z) => Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);
  let worst = 0;
  for (const off of [-40, -20, 0, 10, 25, 40]) {
    const a = u.arrivalTime + off, mu = u.arrivalTime - a;
    const exact = (mu + D) * (_internals.Phi(-mu / s) - _internals.Phi((-D - mu) / s)) + s * (phi((-D - mu) / s) - phi(-mu / s));
    const got = m2(obsOf([pr], 0, "L1"))(focal(45, "return", 1, a));
    worst = Math.max(worst, Math.abs(got - exact));
    assert(Math.abs(got - exact) < 0.03 * D, `closed form at offset ${off}: ${got} vs ${exact}`);
  }
  console.log(`M2 vs closed form, one blocker with entry sd 25 s, inside ${D.toFixed(1)} s: max abs error ${worst.toFixed(2)} s  ok`);
}

// ----------------------------------------------------------------------- 6. L2 lag of 120 s
{
  const spec = [{ z: 15, dir: 1, mode: "traverse", xs: [5, 10] }, { z: 40, dir: -1, mode: "traverse", xs: [8, 16] }];
  const pr = peer(spec, 0, 100);
  const s0 = _internals.plannedStopTime(pr.visits[0], 0, V, params);
  const scanT = s0 + 120;
  const lagged = { ...pr, scans: [{ t: scanT, stopIndex: 0 }] };
  const now = scanT + 1;
  const obs1 = obsOf([pr], now, "L1"), obs2 = obsOf([lagged], now, "L2");

  const lag = _internals.peerLag(lagged, V, params);
  const tu = { setupSd: 18, speedSd: null, gridN: 64 };
  const p1 = _internals.projectPeer(pr, obs1, params, tu), p2 = _internals.projectPeer(lagged, obs2, params, tu);
  const shift = p2[1].eMean - p1[1].eMean;
  console.log(`L2 scan 120 s behind plan: M1 lag ${lag.toFixed(3)} s, M2 entry shift of the next visit ${shift.toFixed(3)} s`);
  assert(Math.abs(lag - 120) < 1e-6, "M1 lag must be the scan delay");
  assert(Math.abs(shift - 120) < 1, "M2 must shift the projected entry by about 120 s");
  // L1 projection reproduces the plan's own times (plans are built with the same nominal handling).
  assert(Math.abs(p1[1].eMean - pr.visits[1].arrivalTime) < 1e-9);

  // Behaviour: a focal return visit to A:40 arriving 60 s after the peer's planned exit there.
  const u = pr.visits[1];
  const vf = focal(40, "return", 1, u.plannedExitTime + 60);
  const [l1m1, l1m2] = both(obs1, vf), [l2m1, l2m2] = both(obs2, vf);
  console.log(`  focal arriving 60 s after the planned exit: L1 M1 ${l1m1.toFixed(1)} M2 ${l1m2.toFixed(1)} | L2 M1 ${l2m1.toFixed(1)} M2 ${l2m2.toFixed(1)}`);
  assert(l2m1 > l1m1 + 5 && l2m2 > l1m2 + 5, "the lag must move the conflict onto the focal arrival");
  // Same query shifted by +120 s at L2 against the unshifted query at L1: M1 identical.
  const vShift = focal(40, "return", 1, u.plannedExitTime - 20);
  const vShift2 = focal(40, "return", 1, u.plannedExitTime - 20 + 120);
  assert(Math.abs(M1(obs1)(vShift) - M1(obs2)(vShift2)) < 1e-6, "M1 window must move by exactly the lag");

  // L1 ignores scans entirely, whatever they contain.
  for (const scans of [[{ t: scanT, stopIndex: 0 }], [{ t: 1e6, stopIndex: 3 }], [], [{ t: -5, stopIndex: 1 }]]) {
    const o = obsOf([{ ...pr, scans }], now, "L1");
    for (const t of [u.arrivalTime - 50, u.arrivalTime, u.plannedExitTime + 60]) {
      const q = focal(40, "return", 1, t);
      assert.deepEqual(both(o, q), both(obs1, q), "L1 result changed by a scans field");
    }
  }
  console.log("  L1 unchanged by any scans field  ok");
}

// ------------------------------------------------------------- 6b. peer selection: ended (L2), stale (L1)
{
  const now = 500;
  const pr = peer([{ z: 20, dir: 1, mode: "traverse", xs: [4, 9, 14] }], 300);
  pr.scans = [{ t: now, stopIndex: 0 }];
  pr.plannedEndTime = now + 200;
  const v = focal(20, "return", 1, now);
  const open = both(obsOf([pr], now, "L2"), v);
  assert(open[0] > 0 && open[1] > 0, "open trip must block");
  for (const cancelled of [false, true]) {
    const ended = both(obsOf([{ ...pr, ended: { t: now - 1, cancelled } }], now, "L2"), v);
    assert.deepEqual(ended, [0, 0], `L2: a peer whose trip ${cancelled ? "was cancelled" : "completed"} must contribute nothing`);
  }
  // L1 ignores 'ended' (not an L1 field) and drops only stale plans: planned end more than staleSec ago.
  const l1 = (plannedEndTime, t) => both(obsOf([{ ...pr, ended: { t: 0, cancelled: false }, plannedEndTime }], t, "L1"), focal(20, "return", 1, 400));
  const fresh = l1(1000, 1000 + 599);
  assert(fresh[0] > 0 || fresh[1] > 0, "L1: a plan that ended 599 s ago is kept");
  assert.deepEqual(l1(1000, 1000 + 601), [0, 0], "L1: a plan whose planned end is more than staleSec in the past is dropped");
  assert.deepEqual(both(obsOf([{ ...pr, plannedEndTime: 1000 }], 1700, "L1"), focal(20, "return", 1, 400)), [0, 0]);
  const keepTuned = makeRulePredictor(params, { staleSec: 1e9 })(obsOf([{ ...pr, plannedEndTime: 1000 }], 1700, "L1"))(focal(20, "return", 1, 400));
  assert(keepTuned > 0, "staleSec is a tuning parameter");
  console.log("peer selection: an ended trip (completed or cancelled) contributes nothing at L2; L1 drops plans ended > 600 s ago  ok");
}

// ----------------------------------------------------------- 7. purity, determinism, convoy ranking, timing
function workload(seed) {
  const rng = lcg(seed);
  const ri = (n) => Math.floor(rng() * n);
  const visitSpec = () => {
    const xs = [];
    for (let i = 0, n = 1 + ri(2); i < n; i++) xs.push(3 + ri(17));
    return { z: 5 * (1 + ri(12)), dir: rng() < 0.5 ? 1 : -1, mode: rng() < 0.7 ? "traverse" : "return", xs };
  };
  const peers = [];
  for (let k = 0; k < 7; k++) {
    const spec = Array.from({ length: 10 }, visitSpec);
    const p = peer(spec, 600 * rng(), 110);
    p.scans = [{ t: 700, stopIndex: ri(4) }];
    peers.push(p);
  }
  const base = Array.from({ length: 10 }, visitSpec);
  const cands = [];
  for (let c = 0; c < 8; c++) {
    const spec = c % 2 ? [...base].reverse() : base.map((v) => ({ ...v, dir: c % 4 === 2 ? -v.dir : v.dir }));
    const cand = candidate(spec, "c" + c);
    cand.rank = c;
    cands.push(cand);
  }
  return { peers, cands };
}
{
  const { peers, cands } = workload(7);
  for (const level of ["L1", "L2"]) {
    const obs = obsOf(peers, 720, level);
    const snap = JSON.stringify(obs);
    for (const make of [M1, M2]) {
      const ctx = () => ({ startTime: 720, setupSec: 110, speed: V, classify, handlingTime: nominal });
      const r1 = scoreCandidates(cands, { ...ctx(), waitAt: (v) => { const w = make(obs)(v); checkWait(w); return w; } });
      const r2 = scoreCandidates(cands, { ...ctx(), waitAt: make(obs) });
      assert.deepEqual(r1.scores.map((s) => s.waitSec), r2.scores.map((s) => s.waitSec), "not deterministic");
      assert.equal(JSON.stringify(obs), snap, "observation mutated");
    }
  }
  console.log("purity: observation unchanged, identical input -> identical output  ok");

  // Convoy and crossing: a peer traverses A:30 eastward, planned inside when the focal picker arrives.
  // Two equal-length candidates walk the aisle east (follow) or west (blocked). Both predictors must
  // prefer east; with the peer on a return visit both directions conflict and the scores tie.
  const pe = peer([{ z: 30, dir: 1, mode: "traverse", xs: [8, 15] }], 0);
  const east = candidate([{ z: 30, dir: 1, mode: "traverse", xs: [11] }], "east");
  const west = candidate([{ z: 30, dir: -1, mode: "traverse", xs: [11] }], "west");
  west.rank = 1;
  const arr = plan([{ z: 30, dir: 1, mode: "traverse", xs: [11] }], 0).visits[0].arrivalTime;
  const start = pe.visits[0].arrivalTime + 10 - arr;
  for (const [name, make] of [["M1", M1], ["M2", M2]]) {
    for (const level of ["L1", "L2"]) {
      const ctx = { startTime: start, speed: V, classify, handlingTime: nominal, waitAt: make(obsOf([pe], start, level)) };
      // Rank west first so a tie would pick west: east must win on cost.
      const r = scoreCandidates([{ ...west, rank: 0 }, { ...east, rank: 1 }], ctx);
      assert.equal(r.best.id, "east", `${name} ${level}: the convoy direction must win`);
      assert(r.scores[0].waitSec > 0);
    }
  }
  console.log("convoy vs crossing: both predictors pick the following direction  ok");

  // Timing: 8 candidates x 10 visits against 7 peers x 10 visits, building the predictor included.
  for (const [name, make] of [["M1", M1], ["M2", M2]]) {
    for (const level of ["L1", "L2"]) {
      const obs = obsOf(peers, 720, level);
      const times = [];
      let r;
      for (let rep = 0; rep < 60; rep++) {
        const t0 = process.hrtime.bigint();
        r = scoreCandidates(cands, { startTime: 720, setupSec: 110, speed: V, classify, handlingTime: nominal, waitAt: make(obs) });
        times.push(Number(process.hrtime.bigint() - t0) / 1e6);
      }
      const waits = r.scores.flatMap((s) => s.visits.map((v) => v.waitSec));
      const busy = waits.filter((w) => w > 0.01).length;
      assert(busy >= 5, "timing workload has too few conflicts to be representative");
      times.sort((x, y) => x - y);
      const med = times[30], p95 = times[56];
      console.log(`timing ${name} ${level}: score 8 candidates x 10 visits vs 7 peers: median ${med.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms (${busy}/${waits.length} visits with a wait)`);
      assert(med < 50, "over the 50 ms decision budget");
    }
  }
}
console.log("test_predictors: all checks passed");
