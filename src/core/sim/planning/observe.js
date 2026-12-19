"use strict";
// Issued plans and observations for the dispatch policy hook (docs/study1/experiment-design.md sec. 3 and 4,
// docs/decision-points.md sec. 4). Pure: no simulator import, no random draws, never writes to the sim.
//
// IssuedPlan: an immutable (deep-frozen) deep copy of the candidate a policy chose, taken at dispatch and
// before the route deviation swap, plus the dispatch time and the system's planned duration. The planned
// duration and the visit timetable use NOMINAL values only (config walk speed, mean pick time at speed
// factor 1, mean setup at speed factor 1): the picker's sampled walk and pick factors and the random setup
// draw are hidden state and must not reach any observation through the plan.
//
// Observation levels (allow-lists; anything not listed is never copied):
//   L1  { level, now, walkSpeed, self: { id, index }, peers: [PeerPlan] }
//       PeerPlan = { pickerId, tripSeq, dispatchTime, plannedSetupSec, plannedDurationSec, plannedEndTime,
//                    candidateId, totalDistance, unloadWaypointIndex, stops: [StopView], waypoints, visits }
//       one per other picker: the latest plan the system issued to it (so the system's own record).
//   L2  L1, and each PeerPlan gains scans: [{ t, stopIndex }], the WMS pick confirmations of that trip
//       recorded by now, in issued-plan stop indices (delayed and paper confirmations carry the flush time,
//       unrecorded moves never appear), and ended: null | { t, cancelled }, the WMS completion
//       (cmdCompleteBatch) or cancellation (cmdCancelBatch) of that trip if it has happened by now. Both are
//       WMS events. A peer whose latest trip has ended contributes nothing to the predictors at L2.
//   L1E L1 plus `ended` only (no scans).   L1S  L1 plus `scans` only (no ended).   The two intermediate levels
//       exist so each information contrast changes one input (docs/study1/harness-2a.md); which fields a level
//       carries is LEVEL_INFO in predictors.js, and a field a level does not carry is never copied.
//   privileged  for the `shipped` policy only: L2 plus true aisle occupancy and forklift locks and the
//       other pickers' phase and first aisle (what aisleContentionScore and the departure stagger read).
//       It is NOT an information level of the study.
// StopView = { locId, orderId, aisleZ, slot: { x, y } }: never the cell (it holds true stock).

const { propagateCandidate } = require("./propagate");
const { expectedHandlingSec, LEVEL_INFO, levelInfo, predictorParams } = require("./predictors");

const LEVELS = Object.freeze(Object.keys(LEVEL_INFO)); // L1, L1E, L1S, L2, privileged

function deepFreeze(o) {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

const stopView = (s) => ({ locId: s.loc.id, orderId: String(s.orderId), aisleZ: s.aisleZ, slot: { x: s.slot.x, y: s.slot.y } });
const wpView = (w) => ({ x: w.x, z: w.z, stopIndex: w.stopIndex });

// Allow-listed copies of a batch and its candidates for a policy. One StopView per batch stop is shared by
// the batch and every candidate, so validateCandidate(view, batch.stops) works on the copies by identity.
function candidateViews(candidates, stops) {
  const views = new Map(stops.map((s) => [s, stopView(s)]));
  const batch = { stops: stops.map((s) => views.get(s)) };
  const cands = candidates.map((c) => ({
    id: c.id,
    rank: c.rank,
    totalDistance: c.totalDistance,
    unloadWaypointIndex: c.unloadWaypointIndex,
    orderedStops: c.orderedStops.map((s) => views.get(s)),
    waypoints: c.waypoints.map(wpView),
  }));
  return { batch, candidates: cands };
}

// Mean setup at speed factor 1: triangular(60, waveSetupTime, 150) mean times the stop-count scale,
// exactly the sampled formula without the draw and without the picker's pick factor.
function nominalSetupSec(config, stopCount) {
  const scaleFrac = Math.min(1, Math.max(0.4, stopCount / 18));
  return ((60 + (config.waveSetupTime || 80) + 150) / 3) * scaleFrac;
}

// Nominal planning context shared by the issued plan and the scored policy, so a focal candidate and the
// peers' plans run on one clock: config walk speed, mean pick time at factor 1, mean setup at factor 1.
// classify is static geometry (aisle id at a point). The handling-time parameters are copied once
// (predictorParams), so the closure holds no live config.
function nominalPlanning(config, classify, walkSpeedDefault) {
  const speed = config.walkSpeedTrolley || walkSpeedDefault;
  const hp = predictorParams(config);
  return Object.freeze({
    speed,
    classify,
    handlingTime: (stop) => expectedHandlingSec(stop, hp).mean,
    setupSecFor: (stopCount) => nominalSetupSec(config, stopCount),
  });
}

function makeIssuedPlan({ pickerId, pickerIndex, tripSeq, tripKey, waveId, dispatchTime, candidate, nCandidates, policy, planning, config }) {
  const stops = candidate.orderedStops.map(stopView);
  const waypoints = candidate.waypoints.map(wpView);
  const plannedSetupSec = planning.setupSecFor(stops.length);
  const prop = propagateCandidate({ id: candidate.id, rank: candidate.rank, orderedStops: stops, waypoints, unloadWaypointIndex: candidate.unloadWaypointIndex },
    { startTime: dispatchTime, setupSec: plannedSetupSec, speed: planning.speed, classify: planning.classify, handlingTime: planning.handlingTime });
  const orders = new Set(stops.map((s) => s.orderId)).size;
  const unloadEst = Math.max(8, orders * (config.unloadPerTote || 6.5));
  const visits = prop.visits.map((v) => ({
    index: v.index, aisleId: v.aisleId, entryX: v.entryX, z: v.z, entryDir: v.entryDir, entrySide: v.entrySide,
    exitX: v.exitX, exitSide: v.exitSide, mode: v.mode, onUnloadLeg: v.onUnloadLeg,
    arrivalTime: v.arrivalTime, insideSec: v.insideSec, plannedExitTime: v.plannedExitTime,
    stops: v.stops.map((s) => ({ order: s.order, stopIndex: s.stopIndex, stop: stops[s.stopIndex] })),
  }));
  return deepFreeze({
    pickerId, pickerIndex, tripSeq, tripKey, waveId: String(waveId), dispatchTime, policy,
    candidateId: candidate.id, candidateRank: candidate.rank, nCandidates,
    totalDistance: candidate.totalDistance, unloadWaypointIndex: candidate.unloadWaypointIndex,
    stops, waypoints, visits,
    plannedSetupSec,
    plannedDurationSec: prop.durationSec + unloadEst,
    plannedEndTime: dispatchTime + prop.durationSec + unloadEst,
  });
}

// ------------------------------------------------------------------------------------- observations
// Reads only: sim.simTime, sim.config.walkSpeedTrolley, sim.pickerCount, sim.pickers[i].{id, index},
// sim.issuedPlans (registry), sim.wms.confirmTimes (L2), and for `privileged` sim.traffic.aisles and the
// other pickers' phase / firstAisleId / stopCursor / active.

function peerPlanView(plan) {
  return {
    pickerId: plan.pickerId,
    tripSeq: plan.tripSeq,
    dispatchTime: plan.dispatchTime,
    plannedSetupSec: plan.plannedSetupSec,
    plannedDurationSec: plan.plannedDurationSec,
    plannedEndTime: plan.plannedEndTime,
    candidateId: plan.candidateId,
    totalDistance: plan.totalDistance,
    unloadWaypointIndex: plan.unloadWaypointIndex,
    stops: plan.stops.map((s) => ({ locId: s.locId, orderId: s.orderId, aisleZ: s.aisleZ, slot: { x: s.slot.x, y: s.slot.y } })),
    waypoints: plan.waypoints.map(wpView),
    visits: null, // filled below so visit stops point at this copy's stops
  };
}

function copyVisits(plan, stops) {
  return plan.visits.map((v) => ({
    index: v.index, aisleId: v.aisleId, entryX: v.entryX, z: v.z, entryDir: v.entryDir, entrySide: v.entrySide,
    exitX: v.exitX, exitSide: v.exitSide, mode: v.mode, onUnloadLeg: v.onUnloadLeg,
    arrivalTime: v.arrivalTime, insideSec: v.insideSec, plannedExitTime: v.plannedExitTime,
    stops: v.stops.map((s) => ({ order: s.order, stopIndex: s.stopIndex, stop: stops[s.stopIndex] })),
  }));
}

// WMS confirmations of one issued trip: [{ t, stopIndex }] sorted by time then stop.
function scanRecordsOf(entry, confirmTimes) {
  const out = [];
  for (let i = 0; i < entry.taskIds.length; i++) {
    const t = confirmTimes.get(entry.taskIds[i]);
    if (t !== undefined) out.push({ t, stopIndex: i });
  }
  out.sort((a, b) => a.t - b.t || a.stopIndex - b.stopIndex);
  return out;
}

// WMS end of one issued trip (completion or cancellation), or null while it is open.
function tripEndOf(entry, batchEndTimes) {
  const e = entry.batchId != null && batchEndTimes ? batchEndTimes.get(entry.batchId) : undefined;
  return e ? { t: e.t, cancelled: Boolean(e.cancelled) } : null;
}

// One peer as a level observes it: the allow-listed copy of a registry entry ({ plan, taskIds, batchId }),
// plus at L2 its scan records and trip end from the WMS records ({ confirmTimes, batchEndTimes }).
function peerObservation(entry, level, wms) {
  const info = levelInfo(level);
  const peer = peerPlanView(entry.plan);
  peer.visits = copyVisits(entry.plan, peer.stops);
  if (info.scans) peer.scans = scanRecordsOf(entry, wms.confirmTimes);
  if (info.ends) peer.ended = tripEndOf(entry, wms.batchEndTimes);
  return peer;
}

// What predictor code receives (studyArms): a deep-frozen copy of an observation with every identity field
// removed (self, pickerId, tripSeq, candidateId, totalDistance, stops' locId / orderId / aisleZ, visit index /
// z / exitSide) and only the fields the predictors read (predictors.js header) kept. Peers keep the
// observation's order. `scans` / `ended` are copied only when present, so the level still decides them.
// clockOffsetSec moves each peer's NOMINAL timetable (planned setup, visit times, planned end) later by that
// many seconds: the executed-clock correction of studyArms.js, applied to the plans exactly as to the focal
// candidate. Dispatch time, scans and trip ends are WMS times and never move.
function predictorView(obs, { clockOffsetSec = 0 } = {}) {
  const o = clockOffsetSec;
  const stopV = (s) => ({ stopIndex: s.stopIndex, stop: { slot: { x: s.stop.slot.x, y: s.stop.slot.y } } });
  const visitV = (v) => ({ aisleId: v.aisleId, mode: v.mode, entryDir: v.entryDir, entryX: v.entryX, exitX: v.exitX,
    arrivalTime: v.arrivalTime + o, insideSec: v.insideSec, plannedExitTime: v.plannedExitTime + o, stops: v.stops.map(stopV) });
  return deepFreeze({
    level: obs.level,
    now: obs.now,
    walkSpeed: obs.walkSpeed,
    peers: obs.peers.map((p) => {
      const out = { dispatchTime: p.dispatchTime, plannedSetupSec: p.plannedSetupSec + o, plannedEndTime: p.plannedEndTime + o, visits: p.visits.map(visitV) };
      if ("scans" in p) out.scans = p.scans.map((x) => ({ t: x.t, stopIndex: x.stopIndex }));
      if ("ended" in p) out.ended = p.ended ? { t: p.ended.t, cancelled: Boolean(p.ended.cancelled) } : null;
      return out;
    }),
  });
}

function observe(sim, level, focalPickerId) {
  if (!LEVELS.includes(level)) throw new Error(`unknown observation level ${level}`);
  const now = sim.simTime;
  const self = sim.pickers.find((p) => p.id === focalPickerId);
  const obs = {
    level,
    now,
    walkSpeed: sim.planning.speed,
    self: { id: self.id, index: self.index },
    peers: [],
  };
  for (let i = 0; i < sim.pickerCount; i++) {
    const id = sim.pickers[i].id;
    if (id === focalPickerId) continue;
    const list = sim.issuedPlans.get(id);
    if (!list || !list.length) continue;
    obs.peers.push(peerObservation(list[list.length - 1], level, sim.wms));
  }
  if (level === "privileged") obs.privileged = privilegedState(sim, focalPickerId);
  return obs;
}

function privilegedState(sim, focalPickerId) {
  const aisles = [];
  for (const [id, a] of sim.traffic.aisles) {
    aisles.push({ id, forklift: Boolean(a.forklift), forkliftWaiters: a.forkliftWaiters.size, pickers: a.pickers.size, mode: a.mode || null, dir: a.dir || 0 });
  }
  const pickers = [];
  for (let i = 0; i < sim.pickerCount; i++) {
    const o = sim.pickers[i];
    if (o.id === focalPickerId) continue;
    pickers.push({ id: o.id, active: o.active, phase: o.phase, firstAisleId: o.firstAisleId || null, stopCursor: o.stopCursor });
  }
  return { aisles, pickers };
}

module.exports = {
  LEVELS, deepFreeze, stopView, candidateViews, nominalPlanning, nominalSetupSec, makeIssuedPlan,
  scanRecordsOf, tripEndOf, peerObservation, observe, predictorView,
};
