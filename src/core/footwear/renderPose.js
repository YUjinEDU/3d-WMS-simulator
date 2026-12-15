"use strict";

// Render-only pose for one picker between two fixed sim ticks (alpha in [0, 1]).
// Shared by Picking.syncFromSim (the browser) and scripts/audit_trolley_collisions.js (headless emulation),
// so the audit measures exactly the poses the renderer draws.
//
// The sim approves the trolley pose at tick T-1 (`prevTrolley`) and tick T (`trolley`); both are clear of
// the racks (trolley.js). Straight interpolation of position plus shortest-arc heading between two
// clear poses is NOT clear in general: at a rack end the box sweeps through the corner. So the in-between
// pose is only drawn if it is clear; otherwise it backs off along the same interpolation to the latest
// alpha whose pose is clear (alpha 0 = the previous approved pose always qualifies).
//
// Why back-off and not a different interpolation: it leaves every frame that was already clear exactly as
// it was (the common case, so nothing changes in straight aisles), it needs no knowledge of how the sim
// produced the pose (candidate slide, SAT push-out, park/unpark), and it can only ever stop the trolley
// for part of one tick, never push it somewhere the sim did not put it.

const RC = require("../sim/movement/rackClearance");
const TM = require("../sim/movement/trolley");

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const BACKOFF_STEPS = 16;
const EPS = 1e-9;

// True (margin-free) penetration of the 1.20 x 0.66 m trolley box into any rack footprint.
function trolleyPen(x, z, h, racks) {
  return racks && racks.length ? RC.trolleyRackOverlap(x, z, h, racks).pen : 0;
}

// Two-body model (trolley.js): a held trolley moves with the picker on a 1.02 m bar, so between two ticks it
// follows the coupled path (body lerp, bar bearing and trolley heading along the shortest arc), the same path
// the sim checks against the racks. A parked trolley, or a switch between parked and held, is a straight lerp.
function lerpTrolley(prev, cur, a, b0, b1) {
  if (b0 && b1 && !prev.parked && !cur.parked) {
    const c = TM.coupledAt(b0, prev, b1, cur, a);
    return { x: c.x, z: c.z, h: c.h };
  }
  return {
    x: prev.x + (cur.x - prev.x) * a,
    z: prev.z + (cur.z - prev.z) * a,
    h: prev.heading + wrap(cur.heading - prev.heading) * a,
  };
}

// Pose of the trolley to draw. `prev`/`cur` are traffic.motion.states[id].prevTrolley / .trolley.
// Returns { x, z, h, alphaUsed, backedOff }.
// `b0`/`b1` (optional): the body centre at the two ticks; with them a held trolley follows the coupled path.
function interpolateTrolley(prev, cur, alpha, racks, b0 = null, b1 = null) {
  if (!cur) return null;
  const canBlend = prev && prev.parked === cur.parked;
  if (!canBlend) return { x: cur.x, z: cur.z, h: cur.heading, alphaUsed: 1, backedOff: false };
  // Never allow more penetration than the approved end poses already have (0 in practice).
  const allowed = Math.max(EPS, trolleyPen(prev.x, prev.z, prev.heading, racks), trolleyPen(cur.x, cur.z, cur.heading, racks));
  const clear = (p) => trolleyPen(p.x, p.z, p.h, racks) <= allowed;
  let p = lerpTrolley(prev, cur, alpha, b0, b1);
  if (clear(p)) return { ...p, alphaUsed: alpha, backedOff: false };
  for (let k = 1; k <= BACKOFF_STEPS; k++) {
    const a = alpha * (1 - k / BACKOFF_STEPS);
    p = lerpTrolley(prev, cur, a, b0, b1);
    if (clear(p)) return { ...p, alphaUsed: a, backedOff: true };
  }
  return { x: prev.x, z: prev.z, h: prev.heading, alphaUsed: 0, backedOff: true };
}

// Same rule for the body disc: the chord between two clear body positions can clip a rack corner by a few mm.
// Position only; the heading keeps the plain alpha so turning stays smooth.
function interpolateBody(prevX, prevZ, x, z, alpha, racks) {
  const at = (a) => ({ x: prevX + (x - prevX) * a, z: prevZ + (z - prevZ) * a });
  const pen = (p) => (racks && racks.length ? RC.bodyRackOverlap(p.x, p.z, racks).pen : 0);
  const allowed = Math.max(EPS, pen({ x: prevX, z: prevZ }), pen({ x, z }));
  let p = at(alpha);
  if (pen(p) <= allowed) return { ...p, backedOff: false };
  for (let k = 1; k <= BACKOFF_STEPS; k++) {
    p = at(alpha * (1 - k / BACKOFF_STEPS));
    if (pen(p) <= allowed) return { ...p, backedOff: true };
  }
  return { x: prevX, z: prevZ, backedOff: true };
}

// World pose of the picker body and the sim-owned trolley for one frame.
// `sp` = WarehouseSim picker, `mState` = traffic.motion.states.get(sp.id) (may be undefined), `racks` =
// RC.racksForGrid(traffic). Heading follows the sim convention (atan2(z, x)); three.js rotation.y = -heading.
function renderedPose(sp, mState, alpha, racks) {
  const moving = !sp.isBlocked &&
    (sp.phase === "travel" || sp.phase === "queue_unload" || sp.phase === "to_staging") &&
    sp.prevX !== undefined;
  const body = moving ? interpolateBody(sp.prevX, sp.prevZ, sp.x, sp.z, alpha, racks) : { x: sp.x, z: sp.z };
  const x = body.x;
  const z = body.z;
  const heading = moving ? sp.prevHeading + wrap(sp.heading - sp.prevHeading) * alpha : sp.heading;
  const cur = mState && mState.trolley ? mState.trolley : null;
  const prev = mState && mState.prevTrolley ? mState.prevTrolley : null;
  let trolley = null;
  if (cur) {
    const t = moving && prev
      ? interpolateTrolley(prev, cur, alpha, racks, { x: sp.prevX, z: sp.prevZ }, { x: sp.x, z: sp.z })
      : { x: cur.x, z: cur.z, h: cur.heading, alphaUsed: 1, backedOff: false };
    // mode: "push" (trolley ahead), "pull" (behind: the picker faces away from it) or "parked".
    trolley = { x: t.x, z: t.z, h: t.h, parked: cur.parked, mode: cur.mode || (cur.parked ? "parked" : "push"), backedOff: t.backedOff, alphaUsed: t.alphaUsed };
  }
  return { moving, x, z, heading, trolley };
}

module.exports = { renderedPose, interpolateTrolley, interpolateBody };
