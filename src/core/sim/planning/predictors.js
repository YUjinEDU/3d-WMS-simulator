"use strict";
// Two non-learned waiting-time predictors for the dispatch-planning study (docs/study1/experiment-design.md sec. 5):
// M1 (rule) and M2 (analytic projection). Each plugs a waitAt(visit) into the shared engine
// (scoreCandidates / propagateCandidate in ./propagate.js). Pure: no simulator import, no random draws,
// no clock, no state kept between observations.
//
// Interface: makeRulePredictor(params, tuning) and makeProjectionPredictor(params, tuning) each return
// forObservation(observation) -> waitAt(visit) -> seconds >= 0. forObservation indexes the peers' plans
// by aisle once; waitAt is then called per focal aisle visit. `params` is the parameter map: pass it through
// predictorParams(config) (an immutable copy of the PARAM_KEYS below, built once); `tuning` overrides the
// defaults below.
//
// Information levels (docs/study1/experiment-design.md sec. 4, docs/study1/harness-2a.md). LEVEL_INFO maps a level to
// what its observation carries on top of the issued plans: scans (WMS pick confirmations) and ends (WMS trip
// completion or cancellation). L1 has neither, L2 both; L1E and L1S each add one, so the information contrasts
// change one input at a time. Every scan-dependent step (M1's lag, M2's anchor on the last scan and its floor
// at now) is gated on info.scans, and the ended-peer filter on info.ends, never on the level string.
//
// Observation fields read (nothing else is touched; the object is never written):
//   M1: level; now (peer selection); walkSpeed (with scans only, to locate a scanned stop inside its plan);
//       peers[].visits[].{aisleId, mode, entryDir, arrivalTime, plannedExitTime}
//       and, with scans only (L1S, L2), peers[].scans[].{t, stopIndex} plus, for the visit holding the scanned stop,
//       visits[].{entryX, exitX, insideSec, stops[].stopIndex, stops[].stop.slot.{x,y}}.
//   M2: now, level, walkSpeed;
//       peers[].{dispatchTime, plannedSetupSec}  (anchor when no scan is used);
//       peers[].visits[].{aisleId, mode, entryDir, arrivalTime, plannedExitTime, entryX, exitX, insideSec,
//         stops[].stopIndex, stops[].stop.slot.{x,y}};  peers[].scans[].{t, stopIndex} with scans only.
//   Neither reads pickerId, tripId, stopCount, or any visit field not listed (index, z, exitSide, ...).
//   From a stop only slot.x and slot.y are read (stop.cell carries inventory state and is never read).
//   Without info.scans `scans` is ignored even if present; without info.ends `ended` is ignored: behaviour is
//   gated on LEVEL_INFO[observation.level], not on the field.
//   Peer selection (both predictors, applied before anything else; reads now, level, peers[].ended,
//   peers[].plannedEndTime). stale = plannedEndTime < now - tuning.staleSec (default 600 s, about twice the
//   mean lateness of a trip against its plan; a plan without plannedEndTime is never stale).
//     tuning.peerFilter "level" (default; the tuned packages M1-L1/L2, M2-L1/L2): with info.ends a peer whose
//         latest trip has ended (peers[].ended set) is dropped and nothing else; without it a stale peer is
//         dropped. So the observed end REPLACES the stale rule.
//     tuning.peerFilter "fixed" (the matched arms M1f-*, M2f-*): a stale peer is dropped at every level, and
//         with info.ends an ended peer is dropped as well. The rule is the same at all levels; only the
//         information differs.
//
// Focal visit fields read by waitAt: aisleId, mode, entryDir, arrivalTime, plannedExitTime.
//
// Aisle entry rule (TrafficGrid aisle entry, described by behaviour): a picker with a trolley may enter an
// occupied aisle only if the occupants entered in traverse mode, it also traverses, and it moves in the same
// x direction (it follows them in single file). Any return (U-turn, "uturn" in TrafficGrid, "return" in
// propagate) visit, or an opposing traverse, waits until the aisle is empty. Stopless crossings and the
// drop-off leg (onUnloadLeg) are treated as ordinary traverse visits whose inside time is pure walking.

// --------------------------------------------------------------------------------------- normal CDF
// Abramowitz & Stegun 7.1.26, |error| < 1.5e-7.
function erf(x) {
  const s = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return s * y;
}
const Phi = (z) => (z === Infinity ? 1 : z === -Infinity ? 0 : 0.5 * (1 + erf(z / Math.SQRT2)));

// ---------------------------------------------------------------------- handling time at one stop
function triMoments(a, c, b) {
  return { mean: (a + c + b) / 3, variance: (a * a + b * b + c * c - a * b - a * c - b * c) / 18 };
}

// Moments of clip(X, lo, hi) for X lognormal with median m and log-sd s: point masses at lo and hi plus
// the lognormal partial moments E[X^k; lo<X<hi] = m^k e^{k^2 s^2/2} [Phi(zh - k s) - Phi(zl - k s)].
function clippedLognormalMoments(m, s, lo, hi) {
  const zl = Math.log(lo / m) / s, zh = Math.log(hi / m) / s;
  const pLo = Phi(zl), pHi = 1 - Phi(zh);
  const m1 = lo * pLo + hi * pHi + m * Math.exp(s * s / 2) * (Phi(zh - s) - Phi(zl - s));
  const m2 = lo * lo * pLo + hi * hi * pHi + m * m * Math.exp(2 * s * s) * (Phi(zh - 2 * s) - Phi(zl - 2 * s));
  return { m1, m2 };
}

// Mean and variance of samplePickComponents(rng, stop.slot.y, params, speedFactor).total: three independent
// triangulars (search, touch by shelf level, scan) plus a Bernoulli(interruptionProb) times a clipped
// lognormal, all divided by the picker speed factor. Same fallbacks and level thresholds as the sampler.
function expectedHandlingSec(stop, params, speedFactor = 1) {
  const y = stop && stop.slot ? stop.slot.y : 1.2;
  const touchBase = y < 0.85 ? params.touchTimeLow : y > 1.55 ? params.touchTimeHigh : params.touchTimeMid;
  const search = triMoments(3.0, params.searchTime, 15.0);
  const touch = triMoments(touchBase * 0.82, touchBase, touchBase * 1.22);
  const scan = triMoments(2.0, params.scanConfirmTime, 4.0);
  const p = params.enabled !== false && (params.interruptionProb || 0) > 0 ? params.interruptionProb : 0;
  let iMean = 0, iVar = 0;
  if (p > 0) {
    const { m1, m2 } = clippedLognormalMoments(params.interruptionMedian || 44, params.interruptionSigma || 0.76,
      15.0, params.interruptionMax || 260);
    iMean = p * m1;
    iVar = p * m2 - iMean * iMean;
  }
  const f = speedFactor;
  return {
    mean: (search.mean + touch.mean + scan.mean + iMean) / f,
    variance: (search.variance + touch.variance + scan.variance + iVar) / (f * f),
  };
}

// ------------------------------------------------------------------------ geometry inside one visit
// Walk legs inside a visit: entryX -> stop x (slot.x, the stop waypoint's x) ... -> exitX, at walkSpeed.
// Returns walk seconds before each stop (cumulative) and the total inside walk.
function visitWalk(visit, walkSpeed) {
  const legs = [];
  let x = visit.entryX, acc = 0;
  for (const s of visit.stops) {
    const sx = s.stop && s.stop.slot && Number.isFinite(s.stop.slot.x) ? s.stop.slot.x : x;
    acc += Math.abs(sx - x) / walkSpeed;
    legs.push(acc);
    x = sx;
  }
  const total = acc + Math.abs(visit.exitX - x) / walkSpeed;
  return { toStop: legs, total };
}

// Planned completion time of stop `order` inside a visit of an issued plan. The plan's handling budget is
// insideSec minus the walk; it is spread over the stops in proportion to each stop's expected handling, so
// the reconstruction agrees with the plan whatever nominal handling time the plan was built with.
function plannedStopTime(visit, order, walkSpeed, params) {
  const w = visitWalk(visit, walkSpeed);
  const h = visit.stops.map((s) => expectedHandlingSec(s.stop, params).mean);
  const hSum = h.reduce((a, b) => a + b, 0);
  const budget = Math.max(0, visit.insideSec - w.total);
  let cum = 0;
  for (let i = 0; i <= order; i++) cum += h[i];
  return visit.arrivalTime + w.toStop[order] + (hSum > 0 ? budget * cum / hSum : 0);
}

// The scan used when scans are observed (L1S, L2): highest stopIndex (latest progress along the plan), ties by latest t. Delayed and
// paper confirmations make t later than the pick; the predictors take t at face value.
function lastScan(peer) {
  let best = null;
  for (const s of peer.scans || []) {
    if (!best || s.stopIndex > best.stopIndex || (s.stopIndex === best.stopIndex && s.t > best.t)) best = s;
  }
  if (!best) return null;
  for (let v = 0; v < peer.visits.length; v++) {
    const order = peer.visits[v].stops.findIndex((s) => s.stopIndex === best.stopIndex);
    if (order >= 0) return { t: best.t, visitIdx: v, order };
  }
  return null;
}

// Whether a peer occupying the aisle on visit u blocks a focal entrant on visit v (entry rule above).
function conflicts(v, u) {
  return !(v.mode === "traverse" && u.mode === "traverse" && v.entryDir === u.entryDir);
}

const DEFAULT_STALE_SEC = 600;

// What each observation level carries beyond the issued plans (see the header). privileged is the shipped
// policy's L2 superset and never reaches these predictors.
const LEVEL_INFO = Object.freeze({
  L1: Object.freeze({ scans: false, ends: false }),
  L1E: Object.freeze({ scans: false, ends: true }),
  L1S: Object.freeze({ scans: true, ends: false }),
  L2: Object.freeze({ scans: true, ends: true }),
  privileged: Object.freeze({ scans: true, ends: true }),
});
function levelInfo(level) {
  const i = LEVEL_INFO[level];
  if (!i) throw new Error(`unknown observation level ${level}`);
  return i;
}

// The only simulator parameters the predictors (expectedHandlingSec, projectPeer) and the nominal planning
// clock read. predictorParams(config) copies them once into a frozen plain object: no live config, no seed,
// no other field reaches predictor code.
const PARAM_KEYS = Object.freeze(["searchTime", "touchTimeLow", "touchTimeMid", "touchTimeHigh", "scanConfirmTime", "enabled",
  "interruptionProb", "interruptionMedian", "interruptionSigma", "interruptionMax", "pickerSpeedSd"]);
function predictorParams(config) {
  if (!config || typeof config !== "object") throw new Error("predictorParams needs a parameter map");
  const out = {};
  for (const k of PARAM_KEYS) {
    const v = config[k];
    if (v === undefined) continue;
    if (typeof v !== "number" && typeof v !== "boolean") throw new Error(`parameter ${k} is not a number or boolean`);
    out[k] = v;
  }
  return Object.freeze(out);
}

const isStale = (peer, obs, staleSec) => Number.isFinite(peer.plannedEndTime) && Number.isFinite(obs.now) && peer.plannedEndTime < obs.now - staleSec;

// Peers that can still be on the floor (see the header).
function livePeers(obs, staleSec = DEFAULT_STALE_SEC, peerFilter = "level") {
  const info = levelInfo(obs.level);
  const out = [];
  for (const peer of obs.peers || []) {
    if (peerFilter === "fixed") {
      if (info.ends && peer.ended) continue;
      if (isStale(peer, obs, staleSec)) continue;
    } else if (peerFilter === "level") {
      if (info.ends) { if (peer.ended) continue; }
      else if (isStale(peer, obs, staleSec)) continue;
    } else throw new Error(`unknown peerFilter ${peerFilter}`);
    out.push(peer);
  }
  return out;
}

function byAisle(peers, fn) {
  const m = new Map();
  for (const peer of peers || []) {
    for (const item of fn(peer)) {
      if (!m.has(item.aisleId)) m.set(item.aisleId, []);
      m.get(item.aisleId).push(item);
    }
  }
  return m;
}

// ================================================================================== M1: rule
// score = sum over peer visits u in the focal aisle of K(gap) * D(u), where gap is the time between the
// focal planned presence [arrivalTime, plannedExitTime] and the peer's planned presence (0 when they
// overlap), K(gap) = exp(-gap^2 / (2 kernelSec^2)), D = 1 for a conflicting visit and sameDirWeight for a
// same-direction traverse. At L2 the peer's planned times are shifted by its lag = last scan t minus the
// planned completion time of that stop. wait = min(capSec, secPerUnit * score).
const defaultRuleTuning = Object.freeze({ kernelSec: 60, sameDirWeight: 0.25, secPerUnit: 40, capSec: 240, staleSec: DEFAULT_STALE_SEC, peerFilter: "level" });

function peerLag(peer, walkSpeed, params) {
  const ls = lastScan(peer);
  if (!ls) return 0;
  return ls.t - plannedStopTime(peer.visits[ls.visitIdx], ls.order, walkSpeed, params);
}

function makeRulePredictor(params, tuning = {}) {
  const tu = { ...defaultRuleTuning, ...tuning };
  return function forObservation(obs) {
    const scans = levelInfo(obs.level).scans;
    const index = byAisle(livePeers(obs, tu.staleSec, tu.peerFilter), (peer) => {
      const lag = scans ? peerLag(peer, obs.walkSpeed, params) : 0;
      return peer.visits.map((u) => ({ aisleId: u.aisleId, mode: u.mode, entryDir: u.entryDir,
        start: u.arrivalTime + lag, end: u.plannedExitTime + lag }));
    });
    return function waitAt(v) {
      const list = index.get(v.aisleId);
      if (!list) return 0;
      let score = 0;
      for (const u of list) {
        const gap = Math.max(0, u.start - v.plannedExitTime, v.arrivalTime - u.end);
        const k = Math.exp(-0.5 * (gap / tu.kernelSec) ** 2);
        score += k * (conflicts(v, u) ? 1 : tu.sameDirWeight);
      }
      return Math.min(tu.capSec, tu.secPerUnit * score);
    };
  };
}

// ======================================================================== M2: analytic projection
// Roll each peer's plan forward from its last known state:
//   Without scans (L1, L1E), or with no usable scan: clock = dispatchTime + plannedSetupSec, variance setupSd^2.
//   With scans (L1S, L2) and a scan: clock = scan t at the completion of that stop, variance 0.
// Inside a visit: walk legs (deterministic, at walkSpeed) plus each stop's expectedHandlingSec mean and
// variance. Between visits: the plan's own corridor time, next.arrivalTime - prev.plannedExitTime
// (deterministic). With scans the first unconfirmed stop is not done by `now`, so if its projected completion is
// earlier than now the rest of the plan is shifted to make it now (floor at now).
// Per-picker speed factor: a persistent multiplier, so its contribution grows linearly with the handling
// done since the anchor; it is added as (speedSd * cumulative mean handling)^2 to the entry variance and
// (speedSd * visit mean handling)^2 to the in-aisle variance (the correlation between them is dropped).
// Each remaining visit becomes { entry E ~ N(eMean, eVar), inside duration D ~ N(dMean, dVar) }, E and D
// independent (the stops before and inside the aisle are different draws).
// waitScale: a multiplier on E[W] (default 1), the seconds-conversion knob tuned under the same budget as
// M1's secPerUnit.
// floorAtNow: the scan floor above (scans only). It is a heuristic: a delayed or paper confirmation arrives only at aisle
// exit and an unrecorded move never arrives, so "no scan" can also mean "picked, not yet confirmed".
const defaultProjectionTuning = Object.freeze({ setupSd: 18, speedSd: null, gridN: 64, floorAtNow: true, staleSec: DEFAULT_STALE_SEC, waitScale: 1, peerFilter: "level" });
// Gauss-Hermite nodes and weights for E[f(Z)], Z ~ N(0,1), 5 points.
const GH_X = [-2.8569700138728, -1.3556261799742, 0, 1.3556261799742, 2.8569700138728];
const GH_W = [0.0112574113277, 0.2220759220056, 0.5333333333333, 0.2220759220056, 0.0112574113277];

function projectPeer(peer, obs, params, tu) {
  const v0 = obs.walkSpeed;
  const scans = levelInfo(obs.level).scans;
  const speedSd = tu.speedSd == null ? (params.pickerSpeedSd || 0) : tu.speedSd;
  const ls = scans ? lastScan(peer) : null;
  const out = [];
  let clock, varAcc, cumH = 0, floored = !(scans && tu.floorAtNow), startVisit, startOrder;
  if (ls) {
    clock = ls.t; varAcc = 0; startVisit = ls.visitIdx; startOrder = ls.order + 1;
  } else {
    clock = peer.dispatchTime + peer.plannedSetupSec; varAcc = tu.setupSd * tu.setupSd;
    startVisit = 0; startOrder = 0;
  }
  const floorAt = (t) => {
    if (floored) return 0;
    floored = true;
    return t < obs.now ? obs.now - t : 0;
  };
  for (let vi = startVisit; vi < peer.visits.length; vi++) {
    const u = peer.visits[vi];
    const w = visitWalk(u, v0);
    let eMean, eVar, inside = 0, insideVar = 0, hVisit = 0;
    if (ls && vi === startVisit) {
      // Anchor visit: the peer is inside; entry is in the past and certain (placed by the planned walk
      // and expected handling up to the scanned stop).
      let before = w.toStop[ls.order];
      for (let i = 0; i <= ls.order; i++) before += expectedHandlingSec(u.stops[i].stop, params).mean;
      eMean = ls.t - before; eVar = 0;
      inside = before;
    } else {
      const prev = vi > 0 ? peer.visits[vi - 1] : null;
      clock += prev ? u.arrivalTime - prev.plannedExitTime : u.arrivalTime - (peer.dispatchTime + peer.plannedSetupSec);
      eMean = clock; eVar = varAcc + (speedSd * cumH) ** 2;
    }
    let lastX = vi === startVisit && ls ? w.toStop[ls.order] : 0;
    for (let i = startOrder; i < u.stops.length; i++) {
      const h = expectedHandlingSec(u.stops[i].stop, params);
      inside += w.toStop[i] - lastX + h.mean;
      lastX = w.toStop[i];
      insideVar += h.variance;
      hVisit += h.mean;
      // Floor: in the anchor visit the entry is known, so the delay lands inside the aisle; in a later
      // visit the whole remaining plan, its entry included, moves.
      const shift = floorAt(eMean + inside);
      if (shift) { if (vi === startVisit && ls) inside += shift; else eMean += shift; }
    }
    inside += w.total - lastX;
    out.push({ aisleId: u.aisleId, mode: u.mode, entryDir: u.entryDir, eMean, eVar,
      dMean: inside, dVar: insideVar + (speedSd * hVisit) ** 2 });
    clock = eMean + inside;
    varAcc += insideVar;
    cumH += hVisit;
    startOrder = 0;
  }
  return out;
}

// Expected wait at focal arrival a. A conflicting peer visit j blocks the focal picker for (exit_j - a)^+
// if it entered before a. With several conflicting visits the aisle opens when all of them have left:
// W = max_j W_j, W_j = (E_j + D_j - a) 1{E_j < a}, the W_j independent. Then
//   P(W_j > w) = E_D[ Phi((a - eMean)/eSd) - Phi((a + w - D - eMean)/eSd) ]^+   (D > w),
// the expectation over D by 5-point Gauss-Hermite (D clipped at 0), and
//   E[W] = integral_0^U (1 - prod_j (1 - P(W_j > w))) dw, trapezoid on gridN intervals, U = max node of D.
// A peer entering after a is behind the focal picker and never blocks it.
function makeProjectionPredictor(params, tuning = {}) {
  const tu = { ...defaultProjectionTuning, ...tuning };
  return function forObservation(obs) {
    const index = byAisle(livePeers(obs, tu.staleSec, tu.peerFilter), (peer) => projectPeer(peer, obs, params, tu));
    return function waitAt(v) {
      const list = index.get(v.aisleId);
      if (!list) return 0;
      const a = v.arrivalTime;
      const blockers = [];
      let U = 0;
      for (const u of list) {
        if (!conflicts(v, u)) continue;
        const eSd = Math.sqrt(u.eVar), dSd = Math.sqrt(u.dVar);
        const pIn = eSd > 0 ? Phi((a - u.eMean) / eSd) : (u.eMean < a ? 1 : 0);
        if (pIn < 1e-12) continue;
        const d = GH_X.map((x) => Math.max(0, u.dMean + dSd * x));
        const dMax = Math.max(...d);
        if (eSd > 0 ? u.eMean + dMax < a - 8 * eSd : u.eMean + dMax <= a) continue;
        blockers.push({ eMean: u.eMean, eSd, pIn, d });
        U = Math.max(U, dMax);
      }
      if (!blockers.length || U <= 0) return 0;
      const pOver = (b, w) => {
        let p = 0;
        for (let k = 0; k < 5; k++) {
          if (b.d[k] <= w) continue;
          const lo = a + w - b.d[k];
          const pl = b.eSd > 0 ? Phi((lo - b.eMean) / b.eSd) : (b.eMean <= lo ? 1 : 0);
          p += GH_W[k] * Math.max(0, b.pIn - pl);
        }
        return p;
      };
      const n = tu.gridN, h = U / n;
      let sum = 0;
      for (let i = 0; i <= n; i++) {
        const w = i * h;
        let prodFree = 1;
        for (const b of blockers) prodFree *= 1 - pOver(b, w);
        const f = 1 - prodFree;
        sum += i === 0 || i === n ? f / 2 : f;
      }
      return Math.max(0, sum * h) * tu.waitScale;
    };
  };
}

module.exports = {
  LEVEL_INFO,
  levelInfo,
  PARAM_KEYS,
  predictorParams,
  expectedHandlingSec,
  makeRulePredictor,
  makeProjectionPredictor,
  defaultRuleTuning,
  defaultProjectionTuning,
  _internals: { livePeers, Phi, clippedLognormalMoments, visitWalk, plannedStopTime, lastScan, peerLag, projectPeer, conflicts },
};
