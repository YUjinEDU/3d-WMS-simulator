"use strict";
// Which moment of a pick a log stamps. "confirm": the WMS confirmation, which the engine can hold back and send in a
// burst (batch confirmation at the aisle end, paper lists, WMS outages: about 14% of lines, up to 15 min late).
// "tote": the moment the box went into the tote, a physical event with no such bursts (docs/data/model-check.md).
const STAMPS = Object.freeze({
  confirm: "the WMS confirmation (can be held back and sent in bursts)",
  tote: "the moment the box went into the tote (physical; no held-back confirmations)",
});

/** Notes, per pick task, the sim time at which its box went into the tote. The hook is not enumerable, so the state
 * digest and checkpoints (Object.keys) do not see it, and nothing in src/core/sim changes. */
function recordPlacements(sim) {
  const placed = new Map(), toteBox = sim.toteBox;
  Object.defineProperty(sim, "toteBox", { configurable: true, enumerable: false, writable: true,
    value(p, stop, taskId) { if (taskId && !placed.has(taskId)) placed.set(taskId, sim.simTime); return toteBox.call(this, p, stop, taskId); } });
  return placed;
}

function checkStamp(stamp) {
  if (!Object.hasOwn(STAMPS, stamp)) throw Error(`stamp must be one of: ${Object.keys(STAMPS).join(", ")}`);
  return stamp;
}

module.exports = { STAMPS, recordPlacements, checkStamp };
