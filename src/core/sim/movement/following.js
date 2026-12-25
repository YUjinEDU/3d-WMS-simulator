"use strict";

// Convoy following (narrow picking aisles) and active lateral overtaking (wide corridors & open floor).
// Separated from movement/index.js so peer-following/overtaking evolves independently of kinematics.

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// Check whether an oncoming or parallel peer blocks the candidate passing side (`passDir`: -1 left, +1 right).
function isPassingSideClear(a, leaderId, peers, ux, uz, passDir, targetLane) {
  for (let i = 0; i < peers.length; i++) {
    const p = peers[i];
    if (p.id === a.id || p.id === leaderId || p.active === false) continue;
    if (p.offRoute && !a.inStaging) continue;
    const dx = p.x - a.x;
    const dz = p.z - a.z;
    const along = dx * ux + dz * uz;
    if (along < -0.4 || along > 5.5) continue;
    const side = dz * ux - dx * uz;
    const dot = p.ux !== undefined ? (ux * p.ux + uz * p.uz) : (p.vx * ux + p.vz * uz);
    const isOncoming = dot < -0.3;
    const corridorBand = isOncoming ? 1.05 : 0.78;
    // Peer occupies the candidate passing lane if it is on the passing side near targetLane
    if (passDir * side > 0.05 && Math.abs(side - passDir * targetLane) < corridorBand) {
      return false;
    }
  }
  return true;
}

// Evaluate same-direction following (narrow aisles) or lateral overtaking (corridors/open floor).
// Returns { handled, speed, lane, ttc, overtakeId }.
function evaluateFollowingAndOvertake(a, b, peers, ctx) {
  const { along, side, ux, uz, pace, relative, open, SEPARATION, RIGHT } = ctx;
  let { speed, lane, ttc } = ctx;

  const bAlong = b.vx * ux + b.vz * uz;
  const bSpeed = Math.hypot(b.vx, b.vz);
  const hasDir = b.ux !== undefined && b.uz !== undefined;
  const dot = hasDir ? (ux * b.ux + uz * b.uz) : (bSpeed > 0.05 ? bAlong / bSpeed : 0);

  // 1. Narrow picking aisle (1.47 m clear, trolleys cannot pass): smooth convoy car-following at a gap.
  // Only follow peers genuinely inside the same single-file lane (|side| < 0.50 m, excluding rack-end pocket waiters)
  // and moving in or aligned with the same direction (never deadlock against an opposing waiter at the mouth).
  if (a.narrow && !b.parked) {
    if (along <= 0 || along > 4.5 || Math.abs(side) > 0.35 || (along <= 0.25 && a.id < b.id)) {
      return { handled: true, speed, lane, ttc, overtakeId: null, blockedByStopped: null };
    }
    const sameDir = bAlong > 0.08 || (bSpeed <= 0.08 && (!hasDir || dot > 0.55));
    if (sameDir) {
      // A leader pulling its trolley (routeStep coupling mode) has it behind, towards this follower: the gap
      // grows by how much further back its trolley reaches than its body (1.02 + 0.60 - 0.28 = 1.34 m).
      const pullGap = b.pull ? 1.34 : 0;
      const baseGap = (a.cart ? 1.95 : 1.25) + pullGap;
      // The leader can stop at a pick face on the very next tick. Reserve room
      // for the follower to brake under the integrator's acceleration limit.
      if (ctx.nose && a.cart && ctx.dt > 0) {
        const room = Math.max(0, along - ctx.nose - pullGap);
        const halfStep = ctx.accel * ctx.dt / 2;
        speed = Math.min(speed, Math.sqrt(2 * ctx.accel * room + halfStep ** 2) - halfStep);
      }
      if (bAlong > 0.08) {
        // Match moving leader's speed with a smooth time-headway gap (~1.95-2.35 m, > 1.5 m cell size)
        // so the follower glides in convoy without ever hitting the leader's 1.5 m cell lock.
        const targetGap = baseGap + 0.35 * bAlong;
        const followSpeed = Math.max(0, bAlong + (along - targetGap) * 0.9);
        speed = Math.min(speed, followSpeed);
      } else {
        // Leader is stopped (e.g. picking): decelerate smoothly to a comfortable stop behind them.
        // nose (move rule "autonomous"): far enough that the trolley in front does not touch the leader's legs.
        const stopGap = (a.cart ? ctx.nose || 1.65 : 1.05) + pullGap;
        const followSpeed = Math.max(0, (along - stopGap) * 0.85);
        speed = Math.min(speed, followSpeed);
        if (followSpeed < 0.08 && along <= stopGap + 0.25) {
          return { handled: true, speed, lane, ttc, overtakeId: null, blockedByStopped: b.id };
        }
      }
    }
    return { handled: true, speed, lane, ttc, overtakeId: null, blockedByStopped: null };
  }

  // 2. Wide spaces (cross-aisle corridors >= 2.3 m & open floor): overtake slower or stopped same-direction peers.
  // Opposing peers (dot < -0.35) are left to the keep-right counterflow logic in movement/index.js.
  if (!a.narrow && !a.queue && !b.parked && along > 0.05 && along < 5.5 && Math.abs(side) < (a.cart ? 1.0 : 0.95)) {
    const crossing = hasDir ? Math.abs(b.uz * ux - b.ux * uz) : 0;
    const isOpposing = hasDir && dot < -0.35;
    const sameDirOrStopped = !isOpposing && (bSpeed < 0.15 || (dot > 0.55 && crossing <= 0.65));
    const slower = bSpeed < 0.15 || (a.cart
      ? (bAlong < pace * (ctx.keep ? 0.98 : 0.92) && relative > (ctx.keep ? 0 : 0.06))
      : (bAlong < pace * 0.65 && relative > 0.15));

    if (sameDirOrStopped && slower) {
      const maxLane = open ? 1.25 : 0.82;
      const passClearance = (open ? 1.15 : 1.08) * SEPARATION;
      // Under keep-right convention, prefer passing on the left (-RIGHT) unless leader is already far left.
      // keep (move rule "autonomous"): the side it is passing this peer on already. It is not changed beside the peer.
      const preferredDir = ctx.keep || ((side * RIGHT >= -0.15) ? -RIGHT : RIGHT);
      const altDir = -preferredDir;

      const prefNeeded = Math.min(maxLane, Math.max(0.38, passClearance + preferredDir * side));
      const altNeeded = Math.min(maxLane, Math.max(0.38, passClearance + altDir * side));

      let chosenDir = 0;
      let chosenMag = 0;
      if (isPassingSideClear(a, b.id, peers, ux, uz, preferredDir, prefNeeded)) {
        chosenDir = preferredDir;
        chosenMag = prefNeeded;
      } else if (!(ctx.keep && along < 1.6) && isPassingSideClear(a, b.id, peers, ux, uz, altDir, altNeeded)) {
        chosenDir = altDir;
        chosenMag = altNeeded;
      }

      if (chosenDir !== 0) {
        const passLane = chosenDir * chosenMag;
        lane = open ? clamp(lane + passLane, -1.35, 1.35) : passLane;
        // Keep moving smoothly around the peer (never stall to zero while overtaking).
        if (Math.abs(side) < 0.60 && along < 1.35) {
          speed = Math.min(speed, Math.max(0.35, bAlong + 0.25, (along - 0.65) * 1.15));
        }
        return {
          handled: true,
          speed,
          lane,
          ttc,
          overtakeId: along < 3.8 ? b.id : null,
          passDir: chosenDir,
        };
      }

      // Both passing sides blocked by oncoming traffic: smoothly follow at a gap until clear.
      const targetGap = a.cart ? 1.55 : 1.15;
      const followSpeed = Math.max(0, bAlong + (along - targetGap) * 0.9);
      speed = Math.min(speed, followSpeed);
      return { handled: true, speed, lane, ttc, overtakeId: null };
    }
  }

  return { handled: false, speed, lane, ttc, overtakeId: null };
}

module.exports = { evaluateFollowingAndOvertake };
