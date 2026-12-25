// A dispatch policy: for each trip, choose among the possible routes. Copy this file and change choose().
//
// input.candidates   the routes, shortest first: { index, distanceM, nominalSec, visits, stops }
//   visits           aisles in walking order: { aisleId, arrivalTime, plannedExitTime, entryDir, mode }
// input.observation  what the WMS knows about the others: observation.peers[] with the plan issued to each and its visits
// input.now          simulation time in seconds
// Return the index of the chosen route. No stock, no true positions, no clock, no Math.random.
"use strict";
const SECONDS_PER_CLASH = 25; // assumed cost of meeting another picker's plan in an aisle; try other values

module.exports = {
  name: "avoid-busy-aisles",
  observation: "L1", // issued plans only. L1E adds trip ends, L1S pick scans, L2 both
  choose({ candidates, observation, now }) {
    const busy = observation.peers.flatMap((p) => p.visits).filter((v) => v.plannedExitTime > now);
    const cost = (route) => route.nominalSec + SECONDS_PER_CLASH * route.visits.reduce((n, v) =>
      n + busy.filter((b) => b.aisleId === v.aisleId && b.arrivalTime < v.plannedExitTime && v.arrivalTime < b.plannedExitTime).length, 0);
    return candidates.reduce((best, c) => (cost(c) < cost(best) ? c : best)).index;
  },
};
