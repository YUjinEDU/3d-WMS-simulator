"use strict";

const RC = require("./rackClearance");

// A short out-and-back spur ends at the same support point. Keep the aisle
// reservation until the picker returns, including during the last hand carry.
function parkingPlan(route, step) {
  const entry = route[step-1];
  if (!entry || entry.stopIndex >= 0 || route[step]?.stopIndex < 0) return null;
  let exit = step;
  while (route[exit]?.stopIndex >= 0) {
    const stop = route[exit++];
    if (exit-step > 3 || stop.z !== entry.z || Math.abs(stop.x-entry.x) > 4) return null;
  }
  if (!route[exit] || route[exit].x !== entry.x || route[exit].z !== entry.z) return null;
  const dir = Math.sign(route[step].x-entry.x);
  if (!dir) return null;
  return {x:entry.x+dir*1.02, z:entry.z-dir*.28, heading:dir>0?0:Math.PI, exit};
}

// Two-body model (trolley.js): a picker who cannot park can push the trolley in and pull it back out, so a
// spur is parked for only when the parked trolley is out of the picker's way:
//   - no pick standing position of the spur (body disc on the stop) touches the parked trolley, and
//   - a passing lane beside it (body centre PASS_GAP clear of its free long side) is clear of the racks.
// The parked pose is the one routeStep places: centre at plan.x, PARK_ASIDE off the aisle centre line
// (midZ) to the entry side, long axis along the aisle.
const PARK_ASIDE = 0.28;
const PASS_GAP = 0.02; // m, C: body surface to trolley side while squeezing past (as the 0.097 m fixture)
const HL = RC.TROLLEY_HALF_L + RC.CLEARANCE_MARGIN;
const HW = RC.TROLLEY_HALF_W + RC.CLEARANCE_MARGIN;
const R = RC.BODY_RADIUS;

// Body disc (bx, bz) against the parked trolley box (axis-aligned: aisles run along x).
function touchesParked(bx, bz, tx, tz) {
  const dx = Math.max(0, Math.abs(bx - tx) - HL), dz = Math.max(0, Math.abs(bz - tz) - HW);
  return Math.hypot(dx, dz) < R;
}

// Returns the passing lane { laneZ, tz } or null when parking would put the trolley in the picker's way.
function parkFits(plan, route, step, midZ, racks) {
  const dir = plan.heading === 0 ? 1 : -1;
  const tz = midZ - dir * PARK_ASIDE;
  for (let i = step; route[i] && route[i].stopIndex >= 0; i++) {
    if (touchesParked(route[i].x, route[i].z, plan.x, tz)) return null;
  }
  const laneZ = tz + dir * (HW + R + PASS_GAP);
  for (let k = 0; k <= 10; k++) {
    const x = plan.x - HL - R + ((2 * (HL + R)) * k) / 10;
    if (racks.length && RC.bodyRackOverlap(x, laneZ, racks).pen > 0) return null;
  }
  return { laneZ, tz };
}

// On foot past the parked trolley T: the effective goal that keeps the body in the passing lane while it is
// level with the trolley (|x - T.x| < ZONE), stepping into the lane before it comes level. null = no change.
const ZONE = HL + R + PASS_GAP;
function passGoal(T, laneZ, x, z, goal) {
  const inZone = (v) => Math.abs(v - T.x) < ZONE;
  const crosses = (x - T.x) * (goal.x - T.x) < 0;
  if (!inZone(x) && !inZone(goal.x) && !crosses) return null;
  if (inZone(x)) return { x: goal.x, z: laneZ, stopIndex: -1 };
  if (Math.abs(z - laneZ) > 0.04) return { x, z: laneZ, stopIndex: -1 };
  return { x: goal.x, z: laneZ, stopIndex: -1 };
}

module.exports = { parkingPlan, parkFits, passGoal, touchesParked, PARK_ASIDE };
