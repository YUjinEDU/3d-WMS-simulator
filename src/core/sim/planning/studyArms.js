"use strict";
// Study 1 arms (docs/experiment-design.md sec. 5, docs/study1-pilot.md). Every arm is a dispatch policy that
// chooses among the identical candidate list through the shared engine (scoreCandidates); arms differ only
// in the waiting-time predictor, except random-tie, which draws among the shortest candidates.
//
//   makeArm(id, opts) -> policy { name, level, fifoBatch: true, freezePlan: true, choose(input) }
//
// Arm ids: F0 | random-tie | M1-L1 | M1-L2 | M2-L1 | M2-L2 | static | shuffled.
// opts:
//   params        parameter map (sim config or buildDefaultParams()), for expectedHandlingSec
//   tuning        { M1: {...}, M2: {...} } predictor tuning (predictors.js defaults otherwise)
//   staticTable   for `static`: { binSec, aisles: { aisleId: [mean wait per bin] }, fallback: [per bin] }
//   donorBank     for `shuffled`: { entries: [{ runId, pickerCount, open, now, walkSpeed, peers }] }
//   runId         for `shuffled`: this run's id; donor entries from the same run are refused
//   onDecision    optional callback(record) for the per-dispatch log (research logging only)
//
// What each arm reads (and nothing else): the candidate views, batch, now, planning (nominal speed, static
// geometry, mean pick and setup time), the observation of its level, and for:
//   random-tie  draw("randomTie"): the policy stream policy.randomTie keyed by picker and trip
//   static      its fitted table (aisle and time-of-shift bin); it ignores the peers entirely
//   shuffled    the observation's context only (number of peers, number of open trips) to select a donor
//               dispatch from OTHER runs, draw("shuffled") to pick among the matches, then M2 at L2 on the
//               donor's peers re-based to now. The true peer plans never reach the score.
// No arm keeps state between calls.

const { scoreCandidates, TIE_EPS } = require("./propagate");
const { makeRulePredictor, makeProjectionPredictor } = require("./predictors");

const ARM_IDS = ["F0", "random-tie", "M1-L1", "M1-L2", "M2-L1", "M2-L2", "static", "shuffled"];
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
  const params = opts.params;
  const tuning = opts.tuning || {};
  let level = "L1", forObs = zeroWait;
  if (id === "M1-L1" || id === "M1-L2") { level = id.slice(3); forObs = makeRulePredictor(params, tuning.M1 || {}); }
  if (id === "M2-L1" || id === "M2-L2") { level = id.slice(3); forObs = makeProjectionPredictor(params, tuning.M2 || {}); }
  if (id === "static") forObs = staticPredictor(opts.staticTable);
  let m2 = null;
  if (id === "shuffled") {
    level = "L2";
    if (!opts.donorBank || !opts.donorBank.entries || !opts.donorBank.entries.length) throw new Error("shuffled arm needs a donor bank");
    m2 = makeProjectionPredictor(params, tuning.M2 || {});
  }
  const onDecision = typeof opts.onDecision === "function" ? opts.onDecision : null;

  function choose({ candidates, observation, batch, now, planning, draw }) {
    const t0 = performance.now();
    let waitObs = observation, donor = null, predictor = forObs;
    if (id === "shuffled") {
      const s = shuffledObservation(observation, opts.donorBank, opts.runId, draw);
      waitObs = s.swapped; donor = s.donor; predictor = m2;
    }
    const r = scoreCandidates(candidates, {
      startTime: now, setupSec: planning.setupSecFor(batch.stops.length), speed: planning.speed,
      classify: planning.classify, handlingTime: planning.handlingTime, waitAt: predictor(waitObs),
    });
    let choice = r.bestIndex;
    let minDist = Infinity;
    for (const c of candidates) minDist = Math.min(minDist, c.totalDistance);
    const shortest = [];
    candidates.forEach((c, i) => { if (c.totalDistance <= minDist + DIST_TIE_M) shortest.push(i); });
    if (id === "random-tie" && shortest.length > 1) choice = shortest[Math.min(shortest.length - 1, Math.floor(draw("randomTie") * shortest.length))];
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
  return Object.freeze({ name: "study:" + id, arm: id, level, fifoBatch: true, freezePlan: true, choose });
}

module.exports = { ARM_IDS, DIST_TIE_M, makeArm, staticPredictor, contextOf, rebasePeers, matchDonors, shuffledObservation };
