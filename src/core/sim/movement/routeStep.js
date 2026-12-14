"use strict";

const { sharesFloor } = require("./vehicles");
const { parkingPlan } = require("./parking");
const {
  racksForGrid,
  aisleClearBand,
  corridorSafeXBounds,
  resolveBodyRackClearance,
  computeTrolleyPose,
} = require("./rackClearance");

function nearestCorridorX(grid, x) {
  return [grid.lcX, grid.ccX, grid.rcX].reduce((a, b) => (Math.abs(a - x) < Math.abs(b - x) ? a : b));
}

function finalizeStep(state, result, racks, opts) {
  const clearBody = resolveBodyRackClearance(result.nx, result.nz, racks);
  result.nx = clearBody.x;
  result.nz = clearBody.z;
  state.prevTrolley = state.trolley || null;
  state.trolley = computeTrolleyPose(
    result.nx,
    result.nz,
    result.heading,
    state.prevTrolley,
    state.park || null,
    racks,
    opts
  );
  result.trolley = state.trolley;
  return result;
}

function routeStep(grid, id, x, z, goal, peers, dt, speed, queue = false, route, step, meta = null) {
  const cur = grid.classify(x, z);
  const dest = grid.classify(goal.x, goal.z);
  const narrow = cur.kind === "aisle" || dest.kind === "aisle";
  const state = grid.motion.state(id);
  const racks = racksForGrid(grid);
  const aisle = grid.aisles.get(dest.aisleId);
  const vehicle = aisle && (aisle.forklift || aisle.forkliftWaiters.size);
  const opposed = aisle && aisle.pickers.size && !aisle.pickers.has(id) &&
    (aisle.mode === "uturn" || aisle.dir !== Math.sign(goal.x - x));

  // A turning picker may be just outside the corridor classifier when the
  // lock closes. Clear the approach there too or both parties wait forever.
  if (!queue && (cur.kind === "corridor" || (vehicle && cur.kind === "open")) && (vehicle || opposed)) {
    const side = z < dest.cz ? -1 : 1;
    const rank = peers.filter((p) => !p.vehicle && !p.offRoute && p.id < id && Math.abs(p.x - x) < 1.5 &&
      Math.abs(p.z - dest.cz) < 5 && (p.z < dest.cz ? -1 : 1) === side).length;
    const blocker = aisle.forklift || aisle.forkliftWaiters.values().next().value || aisle.pickers.values().next().value;
    // Keep the entire turn clear, including the truck's approach from a
    // neighbouring aisle. A refuge measured from the drop alone can block it.
    const truck = vehicle && peers.find((p) => p.id === blocker);
    let edge = dest.cz;
    if (truck && truck.path) {
      for (let i = 0; i < truck.path.length; i++) {
        const pt = truck.path[i];
        if (Math.abs(pt.x - x) < 2 && side * (pt.z - edge) > 0) edge = pt.z;
      }
    }
    const cx = nearestCorridorX(grid, x);
    const { minX, maxX } = corridorSafeXBounds(grid, cx, racks);
    const entryDir = Math.sign(goal.x - cx) || -1;
    // Step aside into the rack-end pocket on the aisle side of the corridor so through-traffic can pass,
    // staying strictly inside rack-safe corridor bounds.
    const rawPocketX = cur.kind === "corridor" ? cx + entryDir * 0.68 : x;
    const pocketX = cur.kind === "corridor" ? Math.max(minX, Math.min(maxX, rawPocketX)) : x;
    const band = aisleClearBand(goal.x, dest.cz, racks);
    state.entry = { x: Math.max(minX, Math.min(maxX, cx + entryDir * 0.35)), z: band.midZ };
    const refuge = { x: pocketX, z: edge + side * ((vehicle ? 3.55 : 1.35) + rank * 1.18) };

    // Once settled at the refuge pocket, hold cleanly instead of orbiting at 0.002 m/s.
    if (Math.hypot(refuge.x - x, refuge.z - z) <= 0.10) {
      grid.motion.stop(id);
      const heading = state.heading ?? (side < 0 ? Math.PI / 2 : -Math.PI / 2);
      grid.recordWait(id, x, z, dt, blocker, vehicle ? "clear vehicle approach" : "give way at aisle end");
      return finalizeStep(state, { nx: x, nz: z, travel: 0, heading, ttc: Infinity, yielding: true }, racks, { inAisle: false });
    }

    const m = grid.motion.step({ id, x, z, cart: true, narrow: true, narrowTurn: true }, [], refuge, dt, speed);
    if (cur.kind === "corridor") {
      m.nx = Math.max(minX, Math.min(maxX, m.nx));
    }
    grid.recordWait(id, m.nx, m.nz, dt, blocker, vehicle ? "clear vehicle approach" : "give way at aisle end");
    return finalizeStep(state, { ...m, yielding: true }, racks, { inAisle: false });
  }

  // Rejoin through the aisle mouth instead of cutting across the rack
  // between the waiting bay and the first pick.
  if (state.entry && !queue && Math.abs(z - state.entry.z) > 0.12) {
    const m = grid.motion.step({ id, x, z, cart: true, narrow: true, narrowTurn: true }, [], state.entry, dt, speed);
    return finalizeStep(state, m, racks, { inAisle: false });
  }
  state.entry = null;

  if (state.park && (!route || step > state.park.exit)) state.park = null;
  if (route && !state.park && dest.kind === "aisle" && cur.kind === "corridor") {
    state.park = parkingPlan(route, step);
  }
  const onFoot = Boolean(state.park);
  if (cur.aisleId) peers = peers.filter((p) => sharesFloor(grid, cur, p));

  const passThrough = Boolean(!queue && route && step < route.length - 1 && !(goal.stopIndex >= 0));
  const nextGoal = passThrough ? route[step + 1] : null;
  const nextIsAisle = Boolean(nextGoal && grid.classify(nextGoal.x, nextGoal.z).kind === "aisle");
  const inStaging = typeof grid.isInStaging === "function" ? grid.isInStaging(x, z) : false;

  let effectiveGoal = goal;
  let effectivePassThrough = passThrough;
  let narrowTurn = false;
  let aisleMidZ;

  if (!queue && cur.kind === "aisle") {
    const band = aisleClearBand(x, cur.cz, racks);
    aisleMidZ = band.midZ;
    const isNarrowAisle = band.width < 2.2;
    narrowTurn = isNarrowAisle;
    const distToGoal = Math.hypot(goal.x - x, goal.z - z);
    if (dest.kind === "corridor" && isNarrowAisle) {
      // Drive straight out of the narrow aisle along aisleMidZ before turning in the corridor.
      effectiveGoal = { ...goal, z: aisleMidZ };
    } else if (dest.kind === "aisle" && isNarrowAisle && distToGoal > 0.5) {
      effectiveGoal = { ...goal, z: aisleMidZ };
    }
  } else if (!queue && cur.kind !== "aisle" && dest.kind === "aisle") {
    // Entering a narrow aisle from a cross-aisle: align with aisleMidZ in the corridor first
    // so neither body nor pushed trolley clips the rack corner, then pivot straight into the aisle.
    const band = aisleClearBand(goal.x, dest.cz, racks);
    aisleMidZ = band.midZ;
    narrowTurn = true;
    const cx = nearestCorridorX(grid, x);
    const { minX, maxX } = corridorSafeXBounds(grid, cx, racks);
    if (!onFoot && Math.abs(z - aisleMidZ) > 0.14 && Math.abs(x - cx) < 0.9) {
      const alignX = Math.max(minX, Math.min(maxX, cx));
      effectiveGoal = { x: alignX, z: aisleMidZ, stopIndex: -1 };
      effectivePassThrough = false;
    } else {
      effectiveGoal = { ...goal, z: aisleMidZ };
    }
  } else if (!queue && cur.kind === "corridor" && dest.kind === "corridor") {
    const cx = nearestCorridorX(grid, goal.x);
    const { minX, maxX } = corridorSafeXBounds(grid, cx, racks);
    if (!nextIsAisle || Math.abs(goal.z - nextGoal.z) > 0.6) {
      const bias = typeof grid.laneBiasFor === "function" ? grid.laneBiasFor(id) : 0;
      const dz = goal.z - z;
      const keepRightX = Math.abs(dz) > 0.5 ? -Math.sign(dz) * 0.22 : 0;
      const rawX = cx + Math.max(-0.78, Math.min(0.78, bias * 0.65 + keepRightX));
      effectiveGoal = { ...goal, x: Math.max(minX, Math.min(maxX, rawX)) };
    } else {
      // Approaching an aisle-mouth turn waypoint: prepare on the rack-clear side within arriveTol (0.30 m).
      const entryDir = Math.sign(nextGoal.x - cx) || 1;
      const band = aisleClearBand(nextGoal.x, nextGoal.z, racks);
      const desiredX = cx === grid.ccX ? cx : cx - entryDir * 0.18;
      effectiveGoal = { ...goal, x: Math.max(minX, Math.min(maxX, desiredX)), z: band.midZ };
    }
  }

  const neighbours = onFoot ? peers.concat({ ...state.park, parked: true, vx: 0, vz: 0 }) : peers;
  const result = grid.motion.step({
    id, x, z, narrow, cart: !onFoot, queue,
    passThrough: effectivePassThrough, nextGoal, inStaging, narrowTurn,
    load: meta?.load || 0, turning: meta?.turning || false,
  }, neighbours, effectiveGoal, dt, speed);

  if (cur.kind === "corridor" && dest.kind === "corridor") {
    const cx = nearestCorridorX(grid, x);
    const { minX, maxX } = corridorSafeXBounds(grid, cx, racks);
    result.nx = Math.max(minX, Math.min(maxX, result.nx));
  }

  return finalizeStep(state, result, racks, {
    inAisle: cur.kind === "aisle" || dest.kind === "aisle",
    aisleMidZ,
  });
}

module.exports = { routeStep };
