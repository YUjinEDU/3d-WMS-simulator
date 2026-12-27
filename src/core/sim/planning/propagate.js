// Shared candidate-propagation engine for the dispatch-planning study (docs/study1/experiment-design.md sec. 5).
// Turns one route candidate (enumerateRouteCandidates in footwear/routing.js) into a timed plan of aisle
// visits; every arm uses this same engine and differs only in the waitAt predictor it passes.
// Pure: no simulator or TrafficGrid import, no random draws, no clock. The caller supplies classify.
//
// Segmentation: the router puts every non-stop waypoint on a corridor (or at io / the drop-off), so the
// walk between two consecutive non-stop waypoints is either one corridor leg, or one aisle visit
// (mouth -> stops -> mouth), or a horizontal crossing of an aisle with no stop (the CC <-> outer corridor
// crossing at io z), which counts as a visit with no stops. In the footwear layout io z is the z of the
// last right aisle, so the drop-off leg (io -> unloadPoint.x at io z) runs inside that aisle: every candidate
// with an unload point ends with such a visit, flagged onUnloadLeg.
//
// waitAt(visit) sees the planned occupancy before the wait: arrivalTime, insideSec (wait-free walk and
// handling inside the aisle) and plannedExitTime = arrivalTime + insideSec.
//
// Timing: the clock starts at startTime + setupSec. At each aisle mouth the visit's arrivalTime is the
// clock, waitAt(visit) seconds are added, then the walk and handling inside the aisle. Travel covers
// every leg including the unload leg. Planned duration = setup + travel + pick + wait.
//
// Side convention matches TrafficGrid.inferAisleEntryIntent: entryDir is +1 when the first leg into the
// aisle goes +x; entrySide is -1 (west end) when entryDir is +1, else +1 (east end); exitSide is the end
// the last leg leaves through. mode is "traverse" when entrySide !== exitSide, else "return".

// Ties: totals within TIE_EPS seconds of the minimum count as equal and the lowest rank wins. 1e-6 s is
// far above the float noise from summing the same pick times in a different order (about 1e-13 s) and far
// below any real difference between routes (the shortest distinct routes differ by centimetres).
const TIE_EPS = 1e-6;

function aisleVisitsOf(waypoints, classify) {
  const out = [];
  let a = 0;
  while (a < waypoints.length - 1) {
    let b = a + 1;
    while (b < waypoints.length - 1 && waypoints[b].stopIndex >= 0) b++;
    const stopIdx = [];
    for (let k = a + 1; k < b; k++) stopIdx.push(k);
    let aisleId = null;
    if (stopIdx.length) {
      for (const k of stopIdx) {
        const id = classify(waypoints[k].x, waypoints[k].z);
        if (!id) throw new Error(`stop waypoint ${k} is not inside an aisle`);
        if (aisleId && id !== aisleId) throw new Error(`stops of one aisle run classify to ${aisleId} and ${id}`);
        aisleId = id;
      }
    } else if (Math.abs(waypoints[a].z - waypoints[b].z) < 1e-9) {
      aisleId = classify((waypoints[a].x + waypoints[b].x) / 2, waypoints[a].z) || null;
    }
    if (aisleId) out.push({ aisleId, from: a, to: b, stopWaypoints: stopIdx });
    a = b;
  }
  return out;
}

function propagateCandidate(candidate, ctx) {
  const speed = ctx.speed;
  if (!(speed > 0)) throw new Error("ctx.speed must be positive");
  const handling = ctx.handlingTime || (() => 0);
  const waitAt = ctx.waitAt || null;
  const setupSec = ctx.setupSec || 0;
  const wps = candidate.waypoints;
  const segs = aisleVisitsOf(wps, ctx.classify);
  const segAt = new Map(segs.map((s) => [s.from, s]));

  let clock = (ctx.startTime || 0) + setupSec;
  let dist = 0, pickSec = 0, waitSec = 0;
  const visits = [];
  let open = null; // { visit, seg }
  for (let k = 0; k < wps.length; k++) {
    const wp = wps[k];
    if (k > 0) {
      const d = Math.hypot(wp.x - wps[k - 1].x, wp.z - wps[k - 1].z);
      dist += d;
      clock += d / speed;
    }
    if (wp.stopIndex >= 0) {
      const h = handling(candidate.orderedStops[wp.stopIndex], wp.stopIndex);
      pickSec += h;
      clock += h;
    }
    if (open && k === open.seg.to) {
      open.visit.exitTime = clock;
      open = null;
    }
    const seg = segAt.get(k);
    if (seg) {
      let insideSec = 0;
      for (let i = seg.from + 1; i <= seg.to; i++) {
        insideSec += Math.hypot(wps[i].x - wps[i - 1].x, wps[i].z - wps[i - 1].z) / speed;
        if (i < seg.to) insideSec += handling(candidate.orderedStops[wps[i].stopIndex], wps[i].stopIndex);
      }
      const ui = candidate.unloadWaypointIndex;
      const first = wps[seg.from + 1], last = wps[seg.to - 1];
      const entryDir = first.x >= wp.x ? 1 : -1;
      const exitDir = wps[seg.to].x >= last.x ? 1 : -1;
      const entrySide = entryDir > 0 ? -1 : 1;
      const exitSide = exitDir > 0 ? 1 : -1;
      const visit = {
        index: visits.length,
        aisleId: seg.aisleId,
        entryX: wp.x,
        z: wp.z,
        entryDir,
        entrySide,
        exitX: wps[seg.to].x,
        exitSide,
        mode: entrySide === exitSide ? "return" : "traverse",
        stops: seg.stopWaypoints.map((i, order) => ({ order, stopIndex: wps[i].stopIndex, stop: candidate.orderedStops[wps[i].stopIndex] })),
        onUnloadLeg: seg.stopWaypoints.length === 0 && ui >= 0 && seg.to >= ui - 1,
        arrivalTime: clock,
        insideSec,
        plannedExitTime: clock + insideSec,
        waitSec: 0,
      };
      const w = waitAt ? Number(waitAt(visit)) || 0 : 0;
      visit.waitSec = w;
      waitSec += w;
      clock += w;
      visit.entryTime = clock;
      visit.plannedExitTime = clock + insideSec;
      visits.push(visit);
      open = { visit, seg };
    }
  }
  const travelSec = dist / speed;
  return {
    id: candidate.id,
    rank: candidate.rank,
    visits,
    travelSec,
    pickSec,
    waitSec,
    setupSec,
    durationSec: setupSec + travelSec + pickSec + waitSec,
    endTime: clock,
  };
}

// Cost per experiment-design sec. 5: planned travel + planned pick + expected waiting (setup is common to
// every candidate and left out). Argmin with ties (within TIE_EPS) broken by lowest rank.
function scoreCandidates(candidates, ctx) {
  const scores = candidates.map((c) => {
    const p = propagateCandidate(c, ctx);
    return { id: c.id, rank: c.rank, travelSec: p.travelSec, pickSec: p.pickSec, waitSec: p.waitSec,
      totalSec: p.travelSec + p.pickSec + p.waitSec, visits: p.visits };
  });
  let min = Infinity;
  for (const s of scores) if (s.totalSec < min) min = s.totalSec;
  let best = null;
  for (const s of scores) if (s.totalSec <= min + TIE_EPS && (!best || s.rank < best.rank)) best = s;
  return { scores, best, bestIndex: scores.indexOf(best) };
}

module.exports = { TIE_EPS, aisleVisitsOf, propagateCandidate, scoreCandidates };
