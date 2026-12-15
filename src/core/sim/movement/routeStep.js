"use strict";

const { sharesFloor } = require("./vehicles");
const { parkingPlan } = require("./parking");
const {
  racksForGrid,
  aisleClearBand,
  corridorSafeXBounds,
  resolveBodyRackClearance,
  TROLLEY_OFFSET,
  TROLLEY_HALF_L,
} = require("./rackClearance");
const TM = require("./trolley");

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function nearestCorridorX(grid, x) {
  return [grid.lcX, grid.ccX, grid.rcX].reduce((a, b) => (Math.abs(a - x) < Math.abs(b - x) ? a : b));
}

// The kernel proposed a body step: keep the body clear of the racks, then couple the trolley to it
// (trolley.js). The trolley may hold the body back (it cannot follow yet).
function finalizeStep(grid, state, x, z, result, racks, dt) {
  const clearBody = resolveBodyRackClearance(result.nx, result.nz, racks);
  result.nx = clearBody.x;
  result.nz = clearBody.z;
  return TM.afterStep(grid, state, x, z, result, dt, racks);
}

// One walking tick towards `goal`: a running manoeuvre (turn back, swing round, park) or the trolley's
// override goal comes first, then the movement kernel, then the coupling.
function drive(grid, state, a, peers, goal, dt, speed, racks, clampX = null) {
  const pre = TM.beforeStep(grid, state, a.x, a.z, goal, dt, speed, racks);
  if (pre && pre.result) return pre.result;
  const m = grid.motion.step(a, peers, pre && pre.goal ? pre.goal : goal, dt, speed);
  if (clampX) m.nx = Math.max(clampX.minX, Math.min(clampX.maxX, m.nx));
  return finalizeStep(grid, state, a.x, a.z, m, racks, dt);
}

// Standing still this tick (waiting): a running manoeuvre still finishes, the trolley keeps its pose.
function stand(grid, state, x, z, heading, dt, speed, racks) {
  const pre = TM.beforeStep(grid, state, x, z, { x, z }, dt, speed, racks);
  if (pre && pre.result) return pre.result;
  return finalizeStep(grid, state, x, z, { nx: x, nz: z, travel: 0, heading, ttc: Infinity }, racks, dt);
}

// Corridor x at which a picker turns its pushed trolley into an aisle: the trolley swings round the picker
// (bar 1.02 m, reach 1.62 m), so the picker stands far enough from the near rack end that the swing from
// either corridor direction into the aisle is clear. At LC/RC that is about 0.6 m to the open-floor side of
// the corridor centre; at CC the centre already clears. Cached per aisle mouth.
function pivotX(grid, cx, mid, dir, racks, minX, maxX) {
  const key = `${cx.toFixed(3)}|${mid.toFixed(3)}|${dir}`;
  const cache = grid._pivotX || (grid._pivotX = new Map());
  if (cache.has(key)) return cache.get(key);
  let best = Math.max(minX, Math.min(maxX, cx));
  for (let k = 0; k <= 30; k++) {
    const px = cx - dir * 0.05 * k;
    if (px < minX - 1e-9 || px > maxX + 1e-9) continue;
    if (TM.pivotClear(px, mid, dir, racks)) { best = px; break; }
  }
  cache.set(key, best);
  return best;
}

// Half-width of the band around a waiting picker in which a forklift's route counts as "in its corridor":
// fork tips 1.75 m ahead of the reference point plus the 2.03 m lateral strip in which a vehicle stops for a
// pedestrian (movement/index.js: 0.5 + 0.28 + CLEARANCE 1.25).
const TRUCK_BAND = 1.75 + 2.03;
// Seconds a peer may be held behind a pocket waiter before the waiter backs off one slot.
const CROWD_SECONDS = 1.0;

// Aisle-opening refuge (step 2.5a, rule D in docs/movement-behaviour.md). A picker standing in a forklift's
// corridor lane cannot step aside inside the corridor: a vehicle stops for a pedestrian whose centre is within
// VEHICLE_STRIP of its lane (movement/index.js: truck half-width 0.5 + body radius 0.28 + CLEARANCE 1.25 =
// 2.03 m), and the cross-corridor racks are only 1.7-2.0 m from the lane. So the picker steps into the nearest
// qualifying aisle opening until the truck has passed:
//   depth   the body centre VEHICLE_STRIP from the lane, on the aisle centreline. The trolley is pushed
//           TROLLEY_OFFSET ahead, i.e. deeper into the aisle, so it is further from the lane than the body;
//           on the centreline both clear the racks (0.66 m trolley in a 1.47 m aisle).
//   turn    the picker first walks along the corridor to REFUGE_PIVOT from the corridor centre, level with the
//           opening, then straight in: the pushed trolley (1.62 m reach) then stays inside the rack ends.
//   which   no forklift in, routed through or bound for the aisle; not where the truck turns; no picker inside
//           (one could be heading out through that mouth); not claimed by another refuge. Nearest first, up to
//           REFUGE_MAX_DIST along the corridor; with none, the picker clears the stretch along the corridor.
//   back    once the truck has passed, the picker steps out to the pivot point and walks back along the
//           corridor to where it left its route, then carries on.
const VEHICLE_STRIP = 0.5 + 0.28 + 1.25;
// Refuge depth from the lane: the strip, plus the 0.10 m arrival tolerance of a walk, plus the truck's lateral
// tracking error about its path (measured up to 0.09 m: forklift x 1.81-1.94 on a lane at 1.90).
const REFUGE_OFFSET = VEHICLE_STRIP + 0.10 + 0.10;
const REFUGE_PIVOT = 0.35;
const REFUGE_MAX_DIST = 6.0; // two aisle pitches (3.0-3.8 m)
const PIVOT_KEEP = 1.96 + 0.28 + 0.1; // forklift turn disc (forkliftTraffic PIVOT_R) + body + gap

function truckLane(t, x) {
  // x of the truck's next leg that runs along the corridor at x (null: it only crosses it).
  const pts = [{ x: t.x, z: t.z }, ...(t.path || []).slice(t.pathIdx || 0)];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (Math.abs(b.x - a.x) < 0.3 && Math.abs(b.z - a.z) > 0.3 && Math.abs(a.x - x) < TRUCK_BAND) return { x: (a.x + b.x) / 2, pts };
  }
  return null;
}

function truckStretch(t, x) {
  // z range of the truck's remaining route within the band around x (null when it no longer comes by).
  const pts = [{ x: t.x, z: t.z }, ...(t.path || []).slice(t.pathIdx || 0)];
  let lo = Infinity, hi = -Infinity;
  const note = (zz) => { lo = Math.min(lo, zz); hi = Math.max(hi, zz); };
  if (Math.abs(t.x - x) < TRUCK_BAND) note(t.z);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dx = b.x - a.x;
    let t0 = 0, t1 = 1;
    if (Math.abs(dx) < 1e-9) { if (Math.abs(a.x - x) >= TRUCK_BAND) continue; }
    else {
      const u = (x - TRUCK_BAND - a.x) / dx, v = (x + TRUCK_BAND - a.x) / dx;
      t0 = Math.max(0, Math.min(u, v)); t1 = Math.min(1, Math.max(u, v));
      if (t0 > t1) continue;
    }
    note(a.z + (b.z - a.z) * t0); note(a.z + (b.z - a.z) * t1);
  }
  return lo <= hi ? { lo, hi } : null;
}

function chooseRefuge(grid, id, x, z, truck, lane) {
  const cx = nearestCorridorX(grid, x);
  const corners = lane.pts.slice(1, -1).filter((p) => Math.abs(p.x - lane.x) < 0.3);
  const crossesRow = (az) => lane.pts.some((p, i) => i > 0 && Math.abs(p.z - az) < 0.78 && Math.abs(lane.pts[i - 1].z - az) < 0.78);
  const rows = [];
  for (const side of [-1, 1]) {
    const zs = side > 0 && Math.abs(cx - grid.ccX) < 0.5 ? grid.rightAisleZs : grid.aisleZs;
    for (const az of zs) rows.push({ side, az });
  }
  rows.sort((a, b) => Math.abs(a.az - z) - Math.abs(b.az - z) || a.side - b.side);
  for (const { side, az } of rows) {
    if (Math.abs(az - z) > REFUGE_MAX_DIST) break;
    const rx = lane.x + side * REFUGE_OFFSET;
    const here = grid.classify(rx, az);
    const deep = grid.classify(rx + side * (TROLLEY_OFFSET + TROLLEY_HALF_L), az);
    if (here.kind !== "aisle" || deep.aisleId !== here.aisleId) continue;
    const a = grid.getAisle(here.aisleId);
    if (a.forklift || a.forkliftWaiters.size || a.pickers.size || grid.forkliftBound.has(here.aisleId)) continue;
    const r = grid.activeRefuge(a);
    if (r && r.id !== id) continue;
    if (corners.some((p) => Math.abs(p.z - az) < PIVOT_KEEP) || crossesRow(az)) continue;
    // Pivot point: where the pushed trolley's swing into the opening clears the rack ends (pivotX, as for an
    // aisle entry); never closer to the lane than REFUGE_PIVOT.
    const racks = racksForGrid(grid);
    const { minX, maxX } = corridorSafeXBounds(grid, cx, racks);
    const px = pivotX(grid, cx, az, side, racks, minX, maxX);
    const pv = side * (px - cx) >= REFUGE_PIVOT ? px : cx + side * REFUGE_PIVOT;
    return { aisleId: here.aisleId, x: rx, z: az, pivotX: pv, truck: truck.id, back: { x, z }, out: false, atPivot: false };
  }
  return null;
}

// One tick of the refuge: walk in, stand, or step back out once the truck has passed. Returns null when the
// picker has no refuge (any more).
function refugeStep(grid, id, x, z, peers, dt, speed, state, racks) {
  const r = state.refuge;
  if (!r) return null;
  const truck = peers.find((p) => p.id === r.truck);
  const st = truck && truckStretch(truck, x);
  const stay = st && r.z >= st.lo - 2.5 && r.z <= st.hi + 2.5 && grid.now - r.since < 300;
  const reason = `refuge for forklift ${r.truck}`;
  let target;
  if (stay) {
    grid.claimRefuge(r.aisleId, id);
    // Turn in only from the pivot point, at rest (as for an aisle entry): the trolley swings round the picker.
    if (!r.atPivot && Math.hypot(x - r.pivotX, z - r.z) <= 0.10 && Math.hypot(state.vx || 0, state.vz || 0) < 0.15) r.atPivot = true;
    target = !r.atPivot && grid.classify(x, z).kind !== "aisle" ? { x: r.pivotX, z: r.z } : { x: r.x, z: r.z };
  } else {
    if (!r.out && (Math.hypot(x - r.pivotX, z - r.z) <= 0.10 || grid.classify(x, z).aisleId !== r.aisleId)) {
      r.out = true;
      grid.releaseRefuge(r.aisleId, id);
    }
    if (r.out && Math.hypot(x - r.back.x, z - r.back.z) <= 0.10) {
      state.refuge = null;
      return null;
    }
    if (!r.out) grid.claimRefuge(r.aisleId, id);
    target = r.out ? r.back : { x: r.pivotX, z: r.z };
  }
  if (Math.hypot(target.x - x, target.z - z) <= 0.10) {
    grid.motion.stop(id);
    grid.recordWait(id, x, z, dt, r.truck, reason);
    return { ...stand(grid, state, x, z, state.heading ?? 0, dt, speed, racks), yielding: true };
  }
  const m = drive(grid, state, { id, x, z, cart: true, narrow: true, narrowTurn: true }, [], target, dt, speed, racks);
  grid.recordWait(id, m.nx, m.nz, dt, r.truck, reason);
  return { ...m, yielding: true };
}

function routeStep(grid, id, x, z, goal, peers, dt, speed, queue = false, route, step, meta = null) {
  const cur = grid.classify(x, z);
  const dest = grid.classify(goal.x, goal.z);
  const narrow = cur.kind === "aisle" || dest.kind === "aisle";
  const state = grid.motion.state(id);
  const racks = racksForGrid(grid);
  // The trolley's own pose (trolley.js); rollback point if WarehouseSim refuses this step.
  TM.ensure(state, x, z, Math.atan2(goal.z - z, goal.x - x));
  TM.save(state);
  if (!queue) {
    // Standing aside for a truck (rule D) is not leaving the aisle queue: renew the place (rule F).
    if (state.refuge && dest.aisleId) grid.touchAisleWaiter(id, dest.aisleId);
    const refuge = refugeStep(grid, id, x, z, peers, dt, speed, state, racks);
    if (refuge) return refuge;
  }
  const aisle = grid.aisles.get(dest.aisleId);
  // A forklift stopped by this picker while it stands waiting asks it to clear the way (clearFor, set by
  // TrafficGrid.requestClear); the picker then treats that forklift like one working its own aisle.
  const clearFor = state.clearFor && grid.now < state.clearFor.until ? state.clearFor.id : null;
  const aisleVehicle = aisle && (aisle.forklift || aisle.forkliftWaiters.values().next().value);
  const vehicle = aisleVehicle || clearFor;
  const opposed = aisle && aisle.pickers.size && !aisle.pickers.has(id) &&
    (aisle.mode === "uturn" || aisle.dir !== Math.sign(goal.x - x));
  // Rule F (TrafficGrid.noteAisleWaiter): a queued picker renews its place while it walks to its aisle, and
  // a picker with someone queued ahead for that aisle waits in a rack-end pocket instead of at the mouth.
  const inDest = Boolean(aisle && aisle.pickers.has(id));
  if (dest.aisleId && !inDest && !queue) grid.touchAisleWaiter(id, dest.aisleId);
  const ahead = dest.aisleId && !inDest && !queue && cur.kind === "corridor" ? grid.queuedAhead(dest.aisleId, id) : null;

  // A turning picker may be just outside the corridor classifier when the
  // lock closes. Clear the approach there too or both parties wait forever.
  if (!queue && (cur.kind === "corridor" || (vehicle && cur.kind === "open")) && (vehicle || opposed || ahead)) {
    // The forklift this picker stands in the way of comes first; otherwise the one working its aisle.
    const blocker = clearFor || vehicle || (opposed ? aisle.pickers.values().next().value : ahead);
    // Waiting for its own aisle (not merely out of a passing truck's way): hold a place in its queue.
    if (dest.aisleId && (aisleVehicle || opposed || ahead)) grid.noteAisleWaiter(id, dest.aisleId);
    const waitReason = vehicle ? "clear vehicle approach" : opposed ? "give way at aisle end" : `aisle queue (${ahead})`;
    const truck = vehicle && peers.find((p) => p.id === blocker);
    // Keep the trucks' remaining corridor stretch clear: from where each is now to the end of its route (an
    // aisle turn included), plus the mouth of the aisle a forklift works. A picker inside the stretch walks
    // on to the end the stopped truck is driving towards, so it moves away from it instead of towards it;
    // one outside stays on its side.
    const anchorZ = dest.aisleId ? dest.cz : z;
    let lo = aisleVehicle ? anchorZ : Infinity, hi = aisleVehicle ? anchorZ : -Infinity;
    for (const tid of new Set([clearFor, aisleVehicle])) {
      const t = tid && peers.find((p) => p.id === tid);
      if (!t) continue;
      // Clip each leg of the remaining route to the band |x' - x| < TRUCK_BAND: a leg along the corridor adds
      // its stretch, a leg crossing it (an aisle row through the corridor) adds the crossing, and a stop near
      // an aisle end (fork tips out in the corridor) adds that row.
      const pts = [{ x: t.x, z: t.z }, ...(t.path || []).slice(t.pathIdx || 0)];
      const note = (zz) => { lo = Math.min(lo, zz); hi = Math.max(hi, zz); };
      if (Math.abs(t.x - x) < TRUCK_BAND) note(t.z);
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const dx = b.x - a.x;
        let t0 = 0, t1 = 1;
        if (Math.abs(dx) < 1e-9) { if (Math.abs(a.x - x) >= TRUCK_BAND) continue; }
        else {
          const u = (x - TRUCK_BAND - a.x) / dx, v = (x + TRUCK_BAND - a.x) / dx;
          t0 = Math.max(0, Math.min(u, v)); t1 = Math.min(1, Math.max(u, v));
          if (t0 > t1) continue;
        }
        note(a.z + (b.z - a.z) * t0); note(a.z + (b.z - a.z) * t1);
      }
    }
    if (lo > hi) { lo = hi = anchorZ; }
    let side, edge;
    if (z < lo - 0.5) { side = -1; edge = lo; }
    else if (z > hi + 0.5) { side = 1; edge = hi; }
    else if (truck && Math.abs(truck.x - x) < TRUCK_BAND) {
      side = truck.z <= (lo + hi) / 2 ? 1 : -1; // walk away from the truck
      edge = side > 0 ? hi : lo;
    } else { side = z < anchorZ ? -1 : 1; edge = side > 0 ? hi : lo; }
    const rank = peers.filter((p) => !p.vehicle && !p.offRoute && p.id < id && Math.abs(p.x - x) < 1.5 &&
      Math.abs(p.z - edge) < 5 && (p.z < edge ? -1 : 1) === side).length;
    const cx = nearestCorridorX(grid, x);
    const { minX, maxX } = corridorSafeXBounds(grid, cx, racks);
    const entryDir = Math.sign(goal.x - cx) || -1;
    // Step aside into the rack-end pocket on the aisle side of the corridor so through-traffic can pass,
    // staying strictly inside rack-safe corridor bounds.
    const rawPocketX = cur.kind === "corridor" ? cx + entryDir * 0.68 : x;
    const pocketX = cur.kind === "corridor" ? Math.max(minX, Math.min(maxX, rawPocketX)) : x;
    if (dest.aisleId) {
      const band = aisleClearBand(goal.x, dest.cz, racks);
      state.entry = { x: Math.max(minX, Math.min(maxX, cx + entryDir * 0.35)), z: band.midZ };
    }
    // (state.entry above still brings the picker back through its aisle mouth afterwards.)
    // Standing in the truck's corridor lane: step into an aisle opening (rule D) when one qualifies.
    const lane = truck && cur.kind === "corridor" && z >= lo - 0.5 && z <= hi + 0.5 ? truckLane(truck, x) : null;
    if (lane && Math.abs(x - lane.x) < VEHICLE_STRIP) {
      const ref = chooseRefuge(grid, id, x, z, truck, lane);
      if (ref) {
        state.refuge = { ...ref, since: grid.now };
        const step = refugeStep(grid, id, x, z, peers, dt, speed, state, racks);
        if (step) return step;
      }
    }
    // A picker the kernel has held behind this waiter for over CROWD_SECONDS (its turn into an aisle across
    // the corridor sweeps the pocket) gets one more pocket slot of room: this waiter backs off by 1.18 m.
    const crowded = [...grid.waitState].some(([pid, w]) => pid !== id && w.blockedBy === id && w.blockedFor > CROWD_SECONDS &&
      w.reason === `queued behind ${id}`);
    const refuge = { x: pocketX, z: edge + side * ((vehicle ? 3.55 : 1.35) + (rank + (crowded ? 1 : 0)) * 1.18) };

    // Once settled at the refuge pocket, hold cleanly instead of orbiting at 0.002 m/s.
    if (Math.hypot(refuge.x - x, refuge.z - z) <= 0.10) {
      grid.motion.stop(id);
      const heading = state.heading ?? (side < 0 ? Math.PI / 2 : -Math.PI / 2);
      grid.recordWait(id, x, z, dt, blocker, waitReason);
      return { ...stand(grid, state, x, z, heading, dt, speed, racks), yielding: true };
    }

    const m = drive(grid, state, { id, x, z, cart: true, narrow: true, narrowTurn: true }, [], refuge, dt, speed, racks,
      cur.kind === "corridor" ? { minX, maxX } : null);
    grid.recordWait(id, m.nx, m.nz, dt, blocker, waitReason);
    return { ...m, yielding: true };
  }

  // Rejoin through the aisle mouth instead of cutting across the rack
  // between the waiting bay and the first pick.
  if (state.entry && !queue && Math.abs(z - state.entry.z) > 0.12) {
    return drive(grid, state, { id, x, z, cart: true, narrow: true, narrowTurn: true }, [], state.entry, dt, speed, racks);
  }
  state.entry = null;

  // Parking for a short spur (parking.js): approach (pushing, to the pivot point) -> place (turn the trolley
  // into the mouth, slide it aside, let go) -> away (on foot, picking) -> regrip (back at the nearer end of
  // the trolley, take it, push or pull it out). The plan is dropped only if it was never placed.
  let park = state.park;
  if (park && park.phase === "approach" && (!route || step > park.exit)) park = state.park = null;
  if (route && !park && dest.kind === "aisle" && cur.kind === "corridor" && !state.tc.man && !state.trolley.parked) {
    const plan = parkingPlan(route, step);
    if (plan) park = state.park = { ...plan, phase: "approach", aisleId: dest.aisleId };
  }
  const onFoot = Boolean(park && park.phase === "away");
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
    // Entering a narrow aisle from a cross-aisle: walk to the pivot point on aisleMidZ in the corridor
    // first (pivotX: the trolley's swing round the picker into the aisle clears the rack ends from there),
    // then pivot straight into the aisle.
    const band = aisleClearBand(goal.x, dest.cz, racks);
    aisleMidZ = band.midZ;
    narrowTurn = true;
    const cx = nearestCorridorX(grid, x);
    const { minX, maxX } = corridorSafeXBounds(grid, cx, racks);
    const entryDir = Math.sign(goal.x - cx) || 1;
    const alignX = pivotX(grid, cx, aisleMidZ, entryDir, racks, minX, maxX);
    if (!state.align || state.align.key !== dest.aisleId) state.align = { key: dest.aisleId, done: false };
    state.align.x = alignX;
    state.align.z = aisleMidZ;
    if (state.align.done && Math.hypot(x - alignX, z - aisleMidZ) > 0.5) {
      // Walked off (a give-way pocket, a refuge) before the trolley was turned in: align again.
      const T0 = state.trolley;
      const bar = Math.atan2(T0.z - z, T0.x - x);
      if (Math.abs(wrap(bar - (entryDir > 0 ? 0 : Math.PI))) > 0.5) state.align.done = false;
    }
    // The last few decimetres to the pivot point: step sideways with the trolley on its castors (no turn), so
    // the picker does not orbit the point at walking speed swinging the trolley round with it.
    const toPivot = Math.hypot(x - alignX, z - aisleMidZ);
    if (!onFoot && !state.align.done && !state.tc.man && !state.trolley.parked && toPivot > 0.01 && toPivot <= TM.CRAB_REACH) {
      const c = TM.crabTo(grid, state, x, z, alignX, aisleMidZ, dt, racks);
      if (c) return c;
    }
    // Done once standing at the pivot point (the turn starts from rest: braking past it would put the swing
    // outside the clear corridor stretch).
    if (!state.align.done && toPivot <= 0.14 && Math.hypot(state.vx || 0, state.vz || 0) < 0.15) {
      state.align.done = true;
    }
    if (!onFoot && !state.align.done && Math.abs(x - cx) < 0.9) {
      effectiveGoal = { x: alignX, z: aisleMidZ, stopIndex: -1 };
      effectivePassThrough = false;
    } else {
      effectiveGoal = { ...goal, z: aisleMidZ };
    }
    if (park && park.phase === "approach" && state.align.done && !state.tc.man) {
      // Place the trolley: park pose centred 1.02 m into the mouth and 0.28 m aside; the picker ends at its
      // grip point behind the handle.
      const h = entryDir > 0 ? 0 : Math.PI;
      const gz = aisleMidZ - entryDir * 0.28;
      return TM.startPark(grid, state, x, z, { heading: h, gx: park.x - TROLLEY_OFFSET * entryDir, gz }, dt, speed, racks);
    }
    if (!onFoot && state.align.done && !state.align.turned && !state.tc.man && !state.trolley.parked && !(park && park.phase === "approach")) {
      // Turn the trolley in: the body turns in place at the pivot point, the bar with it (trolley.js turnIn).
      state.align.turned = true;
      const r = TM.startTurnIn(grid, state, x, z, entryDir > 0 ? 0 : Math.PI, dt, speed, racks);
      if (r) return r;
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

  if (cur.kind === "aisle") state.align = null;
  if (onFoot && !state.tc.man && !(goal.stopIndex >= 0 && dest.aisleId === park.aisleId)) {
    // Back for the parked trolley: walk to the grip point at its nearer end and take it there.
    const g = TM.gripPoint(state.trolley, x, z);
    if (Math.hypot(g.x - x, g.z - z) <= 0.06) return TM.startRegrip(grid, state, g.x, g.z, dt, speed, racks);
    effectiveGoal = { x: g.x, z: g.z, stopIndex: -1 };
    effectivePassThrough = false;
  }

  const T = state.trolley;
  const neighbours = onFoot ? peers.concat({ x: T.x, z: T.z, heading: T.heading, parked: true, vx: 0, vz: 0 }) : peers;
  let clampX = null;
  if (cur.kind === "corridor" && dest.kind === "corridor") {
    clampX = corridorSafeXBounds(grid, nearestCorridorX(grid, x), racks);
  }
  return drive(grid, state, {
    id, x, z, narrow, cart: !onFoot, queue,
    passThrough: effectivePassThrough, nextGoal, inStaging, narrowTurn,
    load: meta?.load || 0, turning: meta?.turning || false,
  }, neighbours, effectiveGoal, dt, speed, racks, clampX);
}

module.exports = { routeStep };
