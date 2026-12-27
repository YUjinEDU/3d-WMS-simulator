"use strict";
// Study 1 arms (docs/study1/experiment-design.md sec. 5, docs/study1/pilot.md). Every arm is a dispatch policy that
// chooses among the identical candidate list through the shared engine (scoreCandidates); arms differ only
// in the waiting-time predictor, except random-tie, which draws among the shortest candidates.
//
//   makeArm(id, opts) -> policy { name, level, fifoBatch: true, freezePlan: true, choose(input) }
//
// Arm ids: F0 | random-tie | M1-L1 | M1-L2 | M2-L1 | M2-L2 | static | shuffled          (the pilot's arms)
//          M1f-L1 | M1f-L1E | M1f-L1S | M1f-L2 | M2f-L1 | M2f-L1E | M2f-L1S | M2f-L2    (matched information arms)
//          M3-L1        the learned predictor (planning/m3.js), L1 only; needs opts.m3Model
//          random-cand  research behaviour policy, NOT an arm of any contrast: a uniform draw among ALL candidates
//                       (draw("randomCand")), so the M3 training data contains routes no predictor would choose
//                       (design sec. 9: training data from F0 and from a randomised choice among the candidates)
// M1-L1 .. M2-L2 are the "best tuned package per level" (secondary estimand): each level has its own tuned
// coefficients and the level-dependent peer filter (an observed trip end replaces the stale-plan rule).
// Confirmatory (study 1 runs at L1 only, design v2.2): F0, M1f-L1 (= M1-L1), M2f-L1 (= M2-L1). The other levels
// are postponed and kept for later. M1f-* and M2f-* use ONE coefficient set per method, tuned once
// at L1 and frozen (research/study1/tuned_matched.json), and one peer filter at every level (peerFilter
// "fixed": stale plans dropped everywhere, ended trips dropped where ends are observed). They differ only in
// the observation level: L1 (plans), L1E (+ trip completion / cancellation), L1S (+ scan confirmations),
// L2 (both). See docs/study1/harness-2a.md.
// opts:
//   params        parameter map (sim config or buildDefaultParams()); only predictorParams(params), a frozen
//                 copy of the keys the predictors read, is kept
//   tuning        { M1: {...}, M2: {...} } predictor tuning (predictors.js defaults otherwise)
//   staticTable   for `static`: { binSec, aisles: { aisleId: [mean wait per bin] }, fallback: [per bin] }
//   donorBank     for `shuffled`: { entries: [{ runId, pickerCount, open, now, walkSpeed, peers }] }
//   m3Model       for `M3-L1`: the model object of research/m3/train_m3.py (kind study1.m3)
//   runId         for `shuffled`: this run's id; donor entries from the same run are refused
//   onDecision    optional callback(record) for the per-dispatch log (research logging only)
//
// What each arm reads (and nothing else): the candidate views, batch, now, planning (nominal speed, static
// geometry, mean pick and setup time), and the observation of its level through predictorView (observe.js):
// a frozen copy without self, picker ids, trip numbers or candidate ids. The `picker` input is never read. For:
//   random-tie  draw("randomTie"): the policy stream policy.randomTie keyed by picker and trip
//   static      its fitted table (aisle and time-of-shift bin); it ignores the peers entirely
//   shuffled    the observation's context only (number of peers, number of open trips) to select a donor
//               dispatch from OTHER runs, draw("shuffled") to pick among the matches, then M2 at L2 on the
//               donor's peers re-based to now. The true peer plans never reach the score.
// No arm keeps state between calls.
//
// Executed-clock correction (docs/study1/harness-2a.md, "clock audit"). The issued plans and the shared engine run
// on a nominal clock: dispatch, nominal setup, then the walk from the I/O point. The simulator draws the setup
// (with a departure stagger) and walks the trolley from its staging slot to the I/O point first
// (WarehouseSim, stagingApproachWaypoints), which no plan contains. On the FIT seeds under F0 a picker reaches
// its first aisle mouth CLOCK_OFFSET_SEC later than its issued plan says, net of its own waits. Every arm
// therefore scores with that offset: the focal candidate starts at now + nominal setup + offset, and every
// peer's nominal timetable moves by the same offset (predictorView). One constant, identical for all arms; no
// picker identity (the per-slot approach differs by about 4.5 m, a residual SD of 7.6 s). opts.clockOffsetSec
// overrides it (0 = the uncorrected pilot clock).
const CLOCK_OFFSET_SEC = 25.8;

const { scoreCandidates, TIE_EPS } = require("./propagate");
const { makeRulePredictor, makeProjectionPredictor, predictorParams } = require("./predictors");
const { predictorView } = require("./observe");
const { makeLearnedPredictor } = require("./m3");

const PILOT_ARM_IDS = Object.freeze(["F0", "random-tie", "M1-L1", "M1-L2", "M2-L1", "M2-L2", "static", "shuffled"]);
const MATCHED_LEVELS = Object.freeze(["L1", "L1E", "L1S", "L2"]);
const MATCHED_ARM_IDS = Object.freeze(["M1f", "M2f"].flatMap((m) => MATCHED_LEVELS.map((l) => `${m}-${l}`)));
const LEARNED_ARM_IDS = Object.freeze(["M3-L1"]);
const RESEARCH_POLICY_IDS = Object.freeze(["random-cand"]);
const ARM_IDS = Object.freeze([...PILOT_ARM_IDS, ...MATCHED_ARM_IDS, ...LEARNED_ARM_IDS, ...RESEARCH_POLICY_IDS]);
// Parsed arm id: method (M1 | M2), level, matched (true for M1f / M2f).
function parseArm(id) {
  const m = /^(M1|M2)(f?)-(L1|L1E|L1S|L2)$/.exec(id);
  if (!m || !ARM_IDS.includes(id)) return null;
  return { method: m[1], matched: m[2] === "f", level: m[3] };
}
const DIST_TIE_M = 1e-6; // candidates within 1e-6 m of the shortest distance are ties for random-tie

const zeroWait = () => () => 0;

// ------------------------------------------------------------------------------------------- static
// Expected wait = historical mean entry wait for (aisle, time-of-shift bin), fitted under F0 on training
// tapes (scripts/research/fit_controls.js). Unknown aisle: the bin's all-aisle mean. Past the last bin: last bin.
function staticPredictor(table) {
  if (!table || !(table.binSec > 0) || !table.aisles) throw new Error("static arm needs a fitted table");
  return () => (visit) => {
    const bins = table.aisles[visit.aisleId] || table.fallback;
    const b = Math.max(0, Math.min(bins.length - 1, Math.floor(visit.arrivalTime / table.binSec)));
    const w = bins[b];
    return Number.isFinite(w) && w > 0 ? w : 0;
  };
}

// ----------------------------------------------------------------------------------------- shuffled
// Context of a dispatch: picker count (peers + self) and open trips (L2 peers without `ended`).
function contextOf(obs) {
  return { pickerCount: obs.peers.length + 1, open: obs.peers.filter((p) => !p.ended).length };
}

// Donor peers re-based to `now`: every absolute time moves by (now - donor.now), so each donor plan keeps its
// age (time since dispatch, since scans, since its end) relative to the dispatch it is used at.
function rebasePeers(peers, shift) {
  const t = (x) => (Number.isFinite(x) ? x + shift : x);
  return peers.map((p) => ({
    ...p,
    dispatchTime: t(p.dispatchTime),
    plannedEndTime: t(p.plannedEndTime),
    visits: p.visits.map((v) => ({ ...v, arrivalTime: t(v.arrivalTime), plannedExitTime: t(v.plannedExitTime) })),
    scans: (p.scans || []).map((s) => ({ t: t(s.t), stopIndex: s.stopIndex })),
    ended: p.ended ? { t: t(p.ended.t), cancelled: p.ended.cancelled } : null,
  }));
}

// Matched donors: same picker count, open trips within +-1 (exact first; widened to +-2 if none), other runs.
function matchDonors(bank, ctx, runId) {
  const pool = bank.entries.filter((e) => e.pickerCount === ctx.pickerCount && e.runId !== runId);
  for (const tol of [0, 1, 2]) {
    const m = pool.filter((e) => Math.abs(e.open - ctx.open) <= tol);
    if (m.length) return { matches: m, tol };
  }
  return { matches: pool, tol: Infinity };
}

function shuffledObservation(obs, bank, runId, draw) {
  const ctx = contextOf(obs);
  const { matches, tol } = matchDonors(bank, ctx, runId);
  if (!matches.length) throw new Error(`shuffled: no donor dispatch for ${JSON.stringify(ctx)}`);
  const donor = matches[Math.min(matches.length - 1, Math.floor(draw("shuffled") * matches.length))];
  const swapped = { level: "L2", now: obs.now, walkSpeed: obs.walkSpeed, self: obs.self,
    peers: rebasePeers(donor.peers, obs.now - donor.now) };
  return { swapped, donor: { runId: donor.runId, now: donor.now, open: donor.open, matches: matches.length, tol } };
}

// ------------------------------------------------------------------------------------------- factory
function makeArm(id, opts = {}) {
  if (!ARM_IDS.includes(id)) throw new Error(`unknown arm ${id} (${ARM_IDS.join(", ")})`);
  const usesParams = parseArm(id) || id === "shuffled" || LEARNED_ARM_IDS.includes(id);
  const params = usesParams ? predictorParams(opts.params) : null;
  const tuning = opts.tuning || {};
  let level = "L1", forObs = zeroWait;
  const pa = parseArm(id);
  if (pa) {
    level = pa.level;
    // Matched arms: the peer filter is logic, not a coefficient, and is the same at every level.
    const tu = { ...(tuning[pa.method] || {}), ...(pa.matched ? { peerFilter: "fixed" } : {}) };
    forObs = (pa.method === "M1" ? makeRulePredictor : makeProjectionPredictor)(params, tu);
  }
  if (id === "static") forObs = staticPredictor(opts.staticTable);
  if (id === "M3-L1") {
    if (!opts.m3Model) throw new Error("M3-L1 needs opts.m3Model");
    forObs = makeLearnedPredictor(params, opts.m3Model);
  }
  let m2 = null;
  if (id === "shuffled") {
    level = "L2";
    if (!opts.donorBank || !opts.donorBank.entries || !opts.donorBank.entries.length) throw new Error("shuffled arm needs a donor bank");
    m2 = makeProjectionPredictor(params, tuning.M2 || {});
  }
  const onDecision = typeof opts.onDecision === "function" ? opts.onDecision : null;
  const clockOffsetSec = opts.clockOffsetSec == null ? CLOCK_OFFSET_SEC : Number(opts.clockOffsetSec);
  if (!Number.isFinite(clockOffsetSec)) throw new Error("clockOffsetSec must be a number");

  function choose({ candidates, observation, batch, now, planning, draw }) {
    const t0 = performance.now();
    let waitObs = observation, donor = null, predictor = forObs;
    if (id === "shuffled") {
      const s = shuffledObservation(observation, opts.donorBank, opts.runId, draw);
      waitObs = s.swapped; donor = s.donor; predictor = m2;
    }
    const r = scoreCandidates(candidates, {
      startTime: now, setupSec: planning.setupSecFor(batch.stops.length) + clockOffsetSec, speed: planning.speed,
      classify: planning.classify, handlingTime: planning.handlingTime,
      waitAt: predictor === zeroWait ? predictor(null) : predictor(predictorView(waitObs, { clockOffsetSec })),
    });
    let choice = r.bestIndex;
    let minDist = Infinity;
    for (const c of candidates) minDist = Math.min(minDist, c.totalDistance);
    const shortest = [];
    candidates.forEach((c, i) => { if (c.totalDistance <= minDist + DIST_TIE_M) shortest.push(i); });
    if (id === "random-tie" && shortest.length > 1) choice = shortest[Math.min(shortest.length - 1, Math.floor(draw("randomTie") * shortest.length))];
    if (id === "random-cand" && candidates.length > 1) choice = Math.min(candidates.length - 1, Math.floor(draw("randomCand") * candidates.length));
    const inferMs = performance.now() - t0;
    if (onDecision) {
      const best = r.scores[r.bestIndex].totalSec;
      onDecision({
        t: now, arm: id, nCand: candidates.length, choice, chosenId: candidates[choice].id,
        nShortest: shortest.length, nTiedCost: r.scores.filter((s) => s.totalSec <= best + TIE_EPS).length,
        addedM: candidates[choice].totalDistance - minDist, inferMs,
        cands: r.scores.map((s, i) => ({ id: s.id, dist: candidates[i].totalDistance, travelSec: s.travelSec, pickSec: s.pickSec, waitSec: s.waitSec, totalSec: s.totalSec })),
        ...(donor ? { donor } : {}),
      });
    }
    return choice;
  }
  return Object.freeze({ name: "study:" + id, arm: id, level, clockOffsetSec, fifoBatch: true, freezePlan: true, choose });
}

module.exports = { ARM_IDS, PILOT_ARM_IDS, MATCHED_ARM_IDS, LEARNED_ARM_IDS, RESEARCH_POLICY_IDS, MATCHED_LEVELS, parseArm, DIST_TIE_M, CLOCK_OFFSET_SEC, makeArm, staticPredictor,
  contextOf, rebasePeers, matchDonors, shuffledObservation };
