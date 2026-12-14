// Support-point graph wave routing for the footwear warehouse.
// Pure coordinate math (no Three.js dependency) so both the browser and Node tests can run it.
// Uses the official LC / CC / RC navigation corridors (Support_Points_Navigation.csv).
// Optimal per-side 2-state DP (S-shape traverse vs. return U-turn per aisle), staying strictly
// on horizontal picking aisles and vertical LC/CC/RC cross-aisles.

const TROLLEY_CAPACITY = 27; // paper sec. 3.2: waves limited to 27 items by trolley capacity

function corridorCoords(supportPoints, T) {
  const lc = supportPoints.find((p) => p.label.startsWith("LC-"));
  const cc = supportPoints.find((p) => p.label.startsWith("CC-"));
  const rc = supportPoints.find((p) => p.label.startsWith("RC-"));
  return {
    lcX: T.x(lc.x),
    ccX: T.x(cc.x),
    rcX: T.x(rc.x),
  };
}

function appendPt(pts, pt) {
  const last = pts[pts.length - 1];
  if (pt.stopIndex < 0 && last && last.stopIndex < 0 && Math.hypot(pt.x - last.x, pt.z - last.z) < 1e-4) return;
  pts.push(pt);
}

// Route a single side (L or R) given aisles already ordered along Z.
// Starts at (ccX, startZ) on CC, returns either on CC at last aisle z or on outer corridor at last aisle z.
function solveSide(aisles, side, ccX, outerX, startZ, ioZ, mustEndOnCC) {
  if (!aisles.length) {
    return { dist: 0, endZ: startZ, endCorr: 0, waypoints: [], orderedStops: [] };
  }
  const spanX = Math.abs(outerX - ccX);
  const cx = [ccX, outerX];

  // For each aisle k, compute cost & stop ordering for (entry, exit) in {0,1}x{0,1}
  function aisleMove(aisle, entry, exit) {
    const stops = aisle.stops;
    const isLeft = side === "L";
    // stops are sorted by slot.x ascending (minX -> maxX)
    if (entry !== exit) {
      // S-shape full traverse from cx[entry] to cx[exit]
      const goAsc = cx[exit] > cx[entry];
      const ordered = goAsc ? [...stops] : [...stops].reverse();
      return { dist: spanX, ordered, farX: null };
    }
    // Return U-turn: enter from cx[entry], go to furthest stop, return to cx[entry]
    const fromCC = entry === 0;
    const goAsc = fromCC ? !isLeft : isLeft;
    const ordered = goAsc ? [...stops] : [...stops].reverse();
    const farX = ordered[ordered.length - 1].slot.x;
    return { dist: 2 * Math.abs(farX - cx[entry]), ordered, farX };
  }

  // DP state at step k: best cost & backpointer ending at corridor e in {0, 1} after aisle k
  const dp = [];
  for (let k = 0; k < aisles.length; k++) {
    const aisle = aisles[k];
    const row = [null, null];
    for (let exit = 0; exit < 2; exit++) {
      let best = null;
      for (let entry = 0; entry < 2; entry++) {
        let prevCost, transitCost;
        if (k === 0) {
          // From (ccX, startZ) to (cx[entry], aisle.z)
          if (entry === 0) {
            prevCost = 0;
            transitCost = Math.abs(aisle.z - startZ);
          } else {
            // Cross CC -> outer along ioZ (LC-08 or RC-08 always exists at ioZ)
            prevCost = 0;
            transitCost = Math.abs(ioZ - startZ) + spanX + Math.abs(aisle.z - ioZ);
          }
        } else {
          prevCost = dp[k - 1][entry].cost;
          transitCost = Math.abs(aisle.z - aisles[k - 1].z);
        }
        const mv = aisleMove(aisle, entry, exit);
        const total = prevCost + transitCost + mv.dist;
        if (!best || total < best.cost) {
          best = { cost: total, entry, exit, mv };
        }
      }
      row[exit] = best;
    }
    dp.push(row);
  }

  // Choose ending corridor (if returning to ioZ right after, account for closing cost to ioZ)
  const lastZ = aisles[aisles.length - 1].z;
  const closeCost = [
    Math.abs(ioZ - lastZ),
    Math.abs(ioZ - lastZ) + spanX,
  ];
  let endCorr;
  if (mustEndOnCC) {
    endCorr = dp[aisles.length - 1][0].cost + closeCost[0] <= dp[aisles.length - 1][1].cost + closeCost[1] ? 0 : 1;
  } else {
    // Going to the other side next: prefer ending on CC, or return from outer via ioZ
    const c0 = dp[aisles.length - 1][0].cost;
    const c1 = dp[aisles.length - 1][1].cost + Math.abs(ioZ - lastZ) + spanX;
    endCorr = c0 <= c1 ? 0 : 1;
  }

  // Backtrack
  const choices = new Array(aisles.length);
  let cur = endCorr;
  for (let k = aisles.length - 1; k >= 0; k--) {
    choices[k] = dp[k][cur];
    cur = choices[k].entry;
  }

  // Materialize waypoints strictly on support corridors and aisles
  const waypoints = [];
  const orderedStops = [];
  for (let k = 0; k < aisles.length; k++) {
    const aisle = aisles[k];
    const ch = choices[k];
    if (k === 0 && ch.entry === 1) {
      appendPt(waypoints, { x: ccX, z: ioZ, stopIndex: -1 });
      appendPt(waypoints, { x: outerX, z: ioZ, stopIndex: -1 });
    }
    appendPt(waypoints, { x: cx[ch.entry], z: aisle.z, stopIndex: -1 });
    for (const s of ch.mv.ordered) {
      const stopIndex = orderedStops.length;
      orderedStops.push(s);
      appendPt(waypoints, { x: s.slot.x, z: aisle.z, stopIndex });
    }
    appendPt(waypoints, { x: cx[ch.exit], z: aisle.z, stopIndex: -1 });
  }

  let endZ = lastZ;
  if (endCorr === 1) {
    // Return from outer corridor to CC along ioZ
    appendPt(waypoints, { x: outerX, z: ioZ, stopIndex: -1 });
    appendPt(waypoints, { x: ccX, z: ioZ, stopIndex: -1 });
    endZ = ioZ;
  }

  return {
    dist: dp[aisles.length - 1][endCorr].cost + (endCorr === 1 ? Math.abs(ioZ - lastZ) + spanX : 0),
    endZ,
    endCorr: 0,
    waypoints,
    orderedStops,
  };
}

function polylineLength(pts) {
  let d = 0;
  for (let i = 1; i < pts.length; i++) {
    d += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  }
  return d;
}

// Plan a deterministic, short, collision-free route along the LC/CC/RC support graph
// starting at I/O (CC-08), visiting all stops in the batch, returning to I/O (and optional unloadPoint).
function planWaveRoute(stops, supportPoints, T, io, unloadPoint = null) {
  if (!stops.length) {
    return { orderedStops: [], waypoints: [], totalDistance: 0 };
  }
  const { lcX, ccX, rcX } = corridorCoords(supportPoints, T);

  // Group stops by side and aisleZ
  const groups = { L: new Map(), R: new Map() };
  for (const s of stops) {
    const side = s.loc.sx < ccX ? "L" : "R";
    const z = T.z(s.loc.aisleY);
    const key = z.toFixed(3);
    if (!groups[side].has(key)) groups[side].set(key, { z, stops: [] });
    groups[side].get(key).stops.push(s);
  }
  for (const side of ["L", "R"]) {
    for (const aisle of groups[side].values()) {
      aisle.stops.sort((a, b) => a.slot.x - b.slot.x || a.loc.id.localeCompare(b.loc.id));
    }
  }

  const leftAsc = [...groups.L.values()].sort((a, b) => a.z - b.z);
  const leftDesc = [...leftAsc].reverse();
  const rightAsc = [...groups.R.values()].sort((a, b) => a.z - b.z);
  const rightDesc = [...rightAsc].reverse();

  // Evaluate candidate orders: (L then R) vs (R then L), each with asc/desc Z sweeps
  const sideConfigs = [];
  const hasL = leftAsc.length > 0, hasR = rightAsc.length > 0;
  if (hasL && hasR) {
    for (const l of [leftAsc, leftDesc]) {
      for (const r of [rightAsc, rightDesc]) {
        sideConfigs.push([["L", l, lcX], ["R", r, rcX]]);
        sideConfigs.push([["R", r, rcX], ["L", l, lcX]]);
      }
    }
  } else if (hasL) {
    sideConfigs.push([["L", leftAsc, lcX]], [["L", leftDesc, lcX]]);
  } else {
    sideConfigs.push([["R", rightAsc, rcX]], [["R", rightDesc, rcX]]);
  }

  let best = null;
  for (const cfg of sideConfigs) {
    const waypoints = [{ x: io.x, z: io.z, stopIndex: -1 }];
    const orderedStops = [];
    let curZ = io.z;
    for (let i = 0; i < cfg.length; i++) {
      const [side, aisles, outerX] = cfg[i];
      const isLast = i === cfg.length - 1;
      const res = solveSide(aisles, side, ccX, outerX, curZ, io.z, isLast);
      const offset = orderedStops.length;
      for (const s of res.orderedStops) orderedStops.push(s);
      for (const wp of res.waypoints) {
        appendPt(waypoints, { x: wp.x, z: wp.z, stopIndex: wp.stopIndex >= 0 ? wp.stopIndex + offset : -1 });
      }
      curZ = res.endZ;
    }
    // Return to I/O (CC-08)
    appendPt(waypoints, { x: io.x, z: io.z, stopIndex: -1 });
    const dist = polylineLength(waypoints);
    if (!best || dist < best.dist - 1e-6) {
      best = { dist, waypoints, orderedStops };
    }
  }

  const waypoints = best.waypoints;
  let unloadWaypointIndex = -1;
  if (unloadPoint) {
    // Short clean leg from CC-08 to the packing/consolidation drop-off point beside the tables
    appendPt(waypoints, { x: unloadPoint.x, z: io.z, stopIndex: -1 });
    appendPt(waypoints, { x: unloadPoint.x, z: unloadPoint.z, stopIndex: -1 });
    unloadWaypointIndex = waypoints.length - 1;
  }

  return {
    orderedStops: best.orderedStops,
    waypoints,
    unloadWaypointIndex,
    totalDistance: polylineLength(waypoints),
  };
}

// Split a wave's stop list into trolley-capacity batches (<= 27 items each).
function batchStops(stops, capacity = TROLLEY_CAPACITY) {
  const batches = [];
  for (let i = 0; i < stops.length; i += capacity) {
    batches.push(stops.slice(i, i + capacity));
  }
  return batches;
}

module.exports = { TROLLEY_CAPACITY, planWaveRoute, batchStops, polylineLength };
