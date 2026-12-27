// Support-point graph wave routing for the footwear warehouse.
// Pure coordinate math (no Three.js dependency) so both the browser and Node tests can run it.
// Uses the official LC / CC / RC navigation corridors (Support_Points_Navigation.csv).
// Optimal per-side 2-state DP (S-shape traverse vs. return U-turn per aisle), staying strictly
// on horizontal picking aisles and vertical LC/CC/RC cross-aisles.

const TROLLEY_CAPACITY = 27; // paper sec. 3.2: waves limited to 27 items by trolley capacity
const TROLLEY_TOTES = 8; // illustrative assumption: up to 8 distinct customer orders per trip (totes A-H)
const TOTE_CAPACITY = 4; // 1 col x 2 rows x 2 layers = 4 shoe boxes per physical compartment
const TOTAL_COMPARTMENTS = 9; // 3 shelves x 3 columns = 9 compartments (36 box slots >= 27)
const TOTE_LABELS = ["A", "B", "C", "D", "E", "F", "G", "H", "I"];
const TOTE_COLORS = [
  0x00a896, // A teal
  0xf29f05, // B amber
  0x3b82f6, // C blue
  0xec4899, // D rose
  0x10b981, // E emerald
  0x8b5cf6, // F violet
  0xef4444, // G red
  0x06b6d4, // H cyan
  0x84cc16, // I lime (spill compartment for large single-order waves)
];

// Realistic height-dependent pick duration (seconds):
// Waist/chest height is fastest; low crouch and overhead reach take longer.
function pickDurationForY(y) {
  if (y < 0.85) return 2.5;
  if (y > 1.55) return 2.8;
  return 1.6;
}

// `plan`: the floor model (sim/floorPlan.js), or the support points of the plan (older callers and tests).
function corridorCoords(plan, T) {
  if (plan && plan.corridors) return { lcX: plan.corridors[0].x, ccX: plan.corridors[1].x, rcX: plan.corridors[2] ? plan.corridors[2].x : Infinity };
  const supportPoints = plan;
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

// The way on when the next aisle is taken: that one later, after one to three of the others, and into every aisle and out
// of it on whichever side is shorter then. visits = [{ side: "L" | "R", z, stops: [waypoint] }] in the order they were
// planned, the taken one first; from: { x, z } in a corridor; free(visit): can be entered now. Returns
// { waypoints, stops, length } from there back to the picker's own corridor point at I/O, or null when none is free or
// the shortest is more than `extra` metres longer than going on as planned (`planned`).
function rerouteVisits(visits, from, { lcX, ccX, rcX }, ioZ, planned, extra, free) {
  const go = (a, b) => (Math.abs(a.x - b.x) < 0.01 ? Math.abs(a.z - b.z) : Math.abs(a.z - ioZ) + Math.abs(a.x - b.x) + Math.abs(b.z - ioZ));
  // In and out on one side: as far as its furthest stop. Asked for many times, so worked out once per visit.
  const depth = (v, i) => { let far = -Infinity; for (const s of v.stops) far = Math.max(far, Math.abs(s.x - i)); return 2 * far; };
  const deep = new Map(visits.map((v) => [v, { cc: depth(v, ccX), out: depth(v, v.side === "L" ? lcX : rcX) }]));
  const inside = (v, i, o) => (i === o ? (i === ccX ? deep.get(v).cc : deep.get(v).out) : Math.abs(i - o));
  let best = null;
  for (let k = 1; k <= Math.min(3, visits.length - 1); k++) {
    if (!free(visits[1])) break; // the order of the others stays: the first of them comes first
    const order = [...visits.slice(1, k + 1), visits[0], ...visits.slice(k + 1)];
    let row = [{ at: from, cost: 0, sides: [] }];
    for (const v of order) {
      const doors = [ccX, v.side === "L" ? lcX : rcX];
      row = doors.map((o) => {
        let least = null;
        for (const prev of row) for (const i of doors) {
          const cost = prev.cost + go(prev.at, { x: i, z: v.z }) + inside(v, i, o);
          if (!least || cost < least.cost - 1e-9) least = { at: { x: o, z: v.z }, cost, sides: [...prev.sides, [i, o]] };
        }
        return least;
      });
    }
    for (const end of row) {
      const cost = end.cost + go(end.at, { x: ccX, z: ioZ });
      if (cost <= planned + extra && (!best || cost < best.length - 1e-9)) best = { order, sides: end.sides, length: cost };
    }
  }
  if (!best) return null;
  const waypoints = [], stops = [];
  let at = from;
  const to = (x, z) => {
    if (Math.abs(at.x - x) > 0.01) { appendPt(waypoints, { x: at.x, z: ioZ, stopIndex: -1 }); appendPt(waypoints, { x, z: ioZ, stopIndex: -1 }); }
    appendPt(waypoints, { x, z, stopIndex: -1 });
    at = { x, z };
  };
  best.order.forEach((v, n) => {
    const [i, o] = best.sides[n], away = v.side === "L" ? (i === ccX ? -1 : 1) : (i === ccX ? 1 : -1);
    to(i, v.z);
    for (const s of [...v.stops].sort((a, b) => (a.x - b.x) * away)) { stops.push(s.stopIndex); waypoints.push({ ...s }); }
    waypoints.push({ x: o, z: v.z, stopIndex: -1 });
    at = { x: o, z: v.z };
  });
  to(ccX, ioZ);
  return { waypoints, stops, length: best.length };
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

// Explicit candidate list for the dispatch-planning study (docs/study1/experiment-design.md sec. 3).
// Same groups, same side and sweep configurations and same per-side DP as planWaveRoute, but every
// configuration is kept. planWaveRoute is deliberately left untouched so it stays an independent oracle:
// the test asserts candidate 0 deep-equals it.
// Candidate id: one segment per side in visiting order, joined by ">": side letter, then "+" (aisles in
// ascending z) or "-" (descending z); a side with a single aisle has no sign because both sweeps are the
// same list. Examples: "L+>R-", "R>L-", "L+".
// Order: candidate 0 is planWaveRoute's choice (first configuration within 1e-6 m of the best, in
// generation order); the rest by totalDistance in whole micrometres, then id. Configurations whose orderedStops (by object
// identity) and waypoints (exact x, z, stopIndex) coincide are one candidate, keeping the id of the
// first in generation order.
function enumerateRouteCandidates(stops, supportPoints, T, io, unloadPoint = null) {
  if (!stops.length) {
    return [{ orderedStops: [], waypoints: [], totalDistance: 0, id: "empty", rank: 0 }];
  }
  const { lcX, ccX, rcX } = corridorCoords(supportPoints, T);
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
  const rightAsc = [...groups.R.values()].sort((a, b) => a.z - b.z);
  const seg = (side, aisles, asc, outerX) => ({
    side, aisles: asc ? aisles : [...aisles].reverse(), outerX,
    label: side + (aisles.length < 2 ? "" : asc ? "+" : "-"),
  });
  // Generation order is planWaveRoute's sideConfigs order.
  const configs = [];
  if (leftAsc.length && rightAsc.length) {
    for (const la of [true, false]) {
      for (const ra of [true, false]) {
        const l = seg("L", leftAsc, la, lcX), r = seg("R", rightAsc, ra, rcX);
        configs.push([l, r], [r, l]);
      }
    }
  } else if (leftAsc.length) {
    configs.push([seg("L", leftAsc, true, lcX)], [seg("L", leftAsc, false, lcX)]);
  } else {
    configs.push([seg("R", rightAsc, true, rcX)], [seg("R", rightAsc, false, rcX)]);
  }

  const solved = configs.map((cfg) => {
    const waypoints = [{ x: io.x, z: io.z, stopIndex: -1 }];
    const orderedStops = [];
    let curZ = io.z;
    for (let i = 0; i < cfg.length; i++) {
      const res = solveSide(cfg[i].aisles, cfg[i].side, ccX, cfg[i].outerX, curZ, io.z, i === cfg.length - 1);
      const offset = orderedStops.length;
      for (const s of res.orderedStops) orderedStops.push(s);
      for (const wp of res.waypoints) {
        appendPt(waypoints, { x: wp.x, z: wp.z, stopIndex: wp.stopIndex >= 0 ? wp.stopIndex + offset : -1 });
      }
      curZ = res.endZ;
    }
    appendPt(waypoints, { x: io.x, z: io.z, stopIndex: -1 });
    return { id: cfg.map((s) => s.label).join(">"), dist: polylineLength(waypoints), waypoints, orderedStops };
  });

  // planWaveRoute's selection rule, verbatim.
  let best = null;
  for (const c of solved) if (!best || c.dist < best.dist - 1e-6) best = c;

  const stopIdx = new Map(stops.map((s, i) => [s, i]));
  const seen = new Map();
  const unique = [];
  for (const c of solved) {
    let unloadWaypointIndex = -1;
    if (unloadPoint) {
      appendPt(c.waypoints, { x: unloadPoint.x, z: io.z, stopIndex: -1 });
      appendPt(c.waypoints, { x: unloadPoint.x, z: unloadPoint.z, stopIndex: -1 });
      unloadWaypointIndex = c.waypoints.length - 1;
    }
    const key = c.orderedStops.map((s) => stopIdx.get(s)).join(",") + "|"
      + c.waypoints.map((w) => `${w.x},${w.z},${w.stopIndex}`).join(";");
    if (seen.has(key)) {
      if (c === best) seen.get(key).isBest = true;
      continue;
    }
    const cand = {
      orderedStops: c.orderedStops,
      waypoints: c.waypoints,
      unloadWaypointIndex,
      totalDistance: polylineLength(c.waypoints),
      id: c.id,
      rank: 0,
      isBest: c === best,
    };
    seen.set(key, cand);
    unique.push(cand);
  }
  const first = unique.find((c) => c.isBest);
  // Distances are compared in whole micrometres: mirror-image tours sum the same legs in another order and
  // differ by ~1e-13 m, which must not decide the order (ties then go by id).
  const um = (c) => Math.round(c.totalDistance * 1e6);
  const rest = unique.filter((c) => c !== first)
    .sort((a, b) => um(a) - um(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return [first, ...rest].map((c, rank) => ({
    orderedStops: c.orderedStops,
    waypoints: c.waypoints,
    unloadWaypointIndex: c.unloadWaypointIndex,
    totalDistance: c.totalDistance,
    id: c.id,
    rank,
  }));
}

// Structural checks on one candidate. Returns a list of error strings (empty when valid).
// opts.io: required start point; opts.reference: a candidate (normally candidate 0) whose first and last
// waypoint must match (same start and same drop-off).
function validateCandidate(candidate, stops, opts = {}) {
  const errors = [];
  const { orderedStops, waypoints } = candidate;
  if (!Array.isArray(orderedStops) || !Array.isArray(waypoints)) return ["orderedStops or waypoints missing"];
  if (orderedStops.length !== stops.length) errors.push(`visits ${orderedStops.length} stops, batch has ${stops.length}`);
  const remaining = new Set(stops);
  for (const s of orderedStops) if (!remaining.delete(s)) errors.push("stop visited twice or not in batch");
  if (remaining.size) errors.push(`${remaining.size} stops never visited`);
  let next = 0;
  for (const wp of waypoints) {
    if (wp.stopIndex < 0) continue;
    if (wp.stopIndex !== next) { errors.push(`waypoint stopIndex ${wp.stopIndex}, expected ${next}`); break; }
    const s = orderedStops[next++];
    if (!s || wp.x !== s.slot.x) errors.push(`waypoint ${wp.stopIndex} not at its stop's x`);
    if (s && s.aisleZ !== undefined && wp.z !== s.aisleZ) errors.push(`waypoint ${wp.stopIndex} not at its stop's aisle z`);
  }
  if (next !== orderedStops.length) errors.push(`waypoints reach ${next} of ${orderedStops.length} stops`);
  for (let k = 1; k < waypoints.length; k++) {
    const a = waypoints[k - 1], b = waypoints[k];
    if (a.stopIndex < 0 && b.stopIndex < 0 && Math.hypot(a.x - b.x, a.z - b.z) < 1e-4) errors.push(`zero-length leg at ${k}`);
    if (Math.abs(a.x - b.x) >= 1e-4 && Math.abs(a.z - b.z) >= 1e-4) errors.push(`diagonal leg at ${k}`);
  }
  if (waypoints.length && Math.abs(candidate.totalDistance - polylineLength(waypoints)) > 1e-9) errors.push("totalDistance is not the polyline length");
  const ui = candidate.unloadWaypointIndex;
  if (ui !== undefined && ui !== -1 && ui !== waypoints.length - 1) errors.push("unloadWaypointIndex is not the last waypoint");
  const io = opts.io;
  if (io && waypoints.length && (waypoints[0].x !== io.x || waypoints[0].z !== io.z)) errors.push("does not start at io");
  const ref = opts.reference;
  if (ref && ref.waypoints.length && waypoints.length) {
    const a = waypoints[waypoints.length - 1], b = ref.waypoints[ref.waypoints.length - 1];
    if (a.x !== b.x || a.z !== b.z) errors.push("ends at a different drop-off than the reference");
    if (waypoints[0].x !== ref.waypoints[0].x || waypoints[0].z !== ref.waypoints[0].z) errors.push("starts elsewhere than the reference");
    if ((ui ?? -1) !== -1 !== ((ref.unloadWaypointIndex ?? -1) !== -1)) errors.push("unload leg differs from the reference");
  }
  return errors;
}

// Split a wave's stop list into trolley trips respecting BOTH:
// - trolley item capacity (<= 27 items, paper sec. 3.2)
// - order segregation (<= TROLLEY_TOTES distinct orders per trip and <= TOTAL_COMPARTMENTS 4-box tote slots).
// Keeps stops of the same customer order together in the same trip whenever possible.
// toteCapacity: pieces one compartment holds (4 shoe boxes; more when pieces are small, setting unitsPerBox).
function batchStops(stops, capacity = TROLLEY_CAPACITY, maxOrders = TROLLEY_TOTES, toteCapacity = TOTE_CAPACITY) {
  if (!stops.length) return [];
  const hasOrders = stops.some((s) => s.orderId !== undefined && s.orderId !== null);
  if (!hasOrders) {
    const batches = [];
    for (let i = 0; i < stops.length; i += capacity) {
      batches.push(stops.slice(i, i + capacity));
    }
    return batches;
  }

  // Group stops by orderId preserving first-seen deterministic order
  const orderGroups = [];
  const byOrder = new Map();
  for (const s of stops) {
    const oid = String(s.orderId);
    if (!byOrder.has(oid)) {
      const g = { orderId: oid, stops: [] };
      byOrder.set(oid, g);
      orderGroups.push(g);
    }
    byOrder.get(oid).stops.push(s);
  }

  // Split any single order that exceeds trolley capacity into <= capacity chunks
  const chunks = [];
  for (const g of orderGroups) {
    for (let i = 0; i < g.stops.length; i += capacity) {
      chunks.push({ orderId: g.orderId, stops: g.stops.slice(i, i + capacity) });
    }
  }

  const batches = [];
  let curStops = [];
  let curOrders = new Map(); // orderId -> item count in current batch
  const usedSlots = (map) => {
    let sum = 0;
    for (const n of map.values()) sum += Math.ceil(n / toteCapacity);
    return sum;
  };

  for (const ch of chunks) {
    const addCount = ch.stops.length;
    const prevOrderCount = curOrders.get(ch.orderId) || 0;
    const nextDistinct = prevOrderCount > 0 ? curOrders.size : curOrders.size + 1;
    const nextSlots = usedSlots(curOrders)
      - (prevOrderCount > 0 ? Math.ceil(prevOrderCount / toteCapacity) : 0)
      + Math.ceil((prevOrderCount + addCount) / toteCapacity);

    if (
      curStops.length > 0 &&
      (curStops.length + addCount > capacity || nextDistinct > maxOrders || nextSlots > TOTAL_COMPARTMENTS)
    ) {
      batches.push(curStops);
      curStops = [];
      curOrders = new Map();
    }
    curStops.push(...ch.stops);
    curOrders.set(ch.orderId, (curOrders.get(ch.orderId) || 0) + addCount);
  }
  if (curStops.length) batches.push(curStops);
  return batches;
}

// Strict pick-to-cart order compartment allocator (pure logic, testable in Node & browser).
// Every compartment is exclusively owned by a single customer orderId; placing a box into
// a compartment owned by another order is impossible and throws an Error.
class OrderToteAllocator {
  constructor(compartments = TOTAL_COMPARTMENTS, toteCapacity = TOTE_CAPACITY) {
    this.maxCompartments = compartments;
    this.toteCapacity = toteCapacity;
    this.reset();
  }

  reset() {
    this.totes = []; // [{ index, label, colorHex, orderId, orderOrdinal, boxes: [{ color, orderId }] }]
    this.orderOrder = []; // distinct orderIds in batch order
    this.orderToTotes = new Map(); // orderId -> [tote, ...]
    this.totalBoxes = 0;
  }

  assignBatch(stops) {
    this.reset();
    const counts = new Map();
    for (const s of stops) {
      const oid = String(s.orderId || "ORD");
      counts.set(oid, (counts.get(oid) || 0) + 1);
    }
    const distinct = [...counts.keys()];
    if (distinct.length > TROLLEY_TOTES) {
      throw new Error(`Batch has ${distinct.length} orders, exceeding ${TROLLEY_TOTES} totes`);
    }
    this.orderOrder = distinct;
    let slotIdx = 0;
    distinct.forEach((oid, ordIdx) => {
      const needed = Math.max(1, Math.ceil(counts.get(oid) / this.toteCapacity));
      const colorHex = TOTE_COLORS[ordIdx % TOTE_COLORS.length];
      const list = [];
      for (let k = 0; k < needed; k++) {
        if (slotIdx >= this.maxCompartments) {
          throw new Error(`Order ${oid} needs more than ${this.maxCompartments} compartments`);
        }
        const tote = {
          index: slotIdx,
          label: TOTE_LABELS[ordIdx] + (needed > 1 ? String(k + 1) : ""),
          baseLabel: TOTE_LABELS[ordIdx],
          colorHex,
          orderId: oid,
          orderOrdinal: ordIdx + 1,
          orderTotal: distinct.length,
          boxes: [],
        };
        this.totes.push(tote);
        list.push(tote);
        slotIdx++;
      }
      this.orderToTotes.set(oid, list);
    });
    return this.totes;
  }

  getOrderMeta(orderId) {
    const oid = String(orderId || "ORD");
    const list = this.orderToTotes.get(oid);
    if (!list || !list.length) return null;
    const t = list.find((x) => x.boxes.length < this.toteCapacity) || list[0];
    return {
      orderId: oid,
      orderOrdinal: t.orderOrdinal,
      orderTotal: t.orderTotal,
      toteLabel: t.baseLabel,
      compartmentIndex: t.index,
      colorHex: t.colorHex,
    };
  }

  // Peek the next compartment + local box index for orderId (for parcel flight animation).
  peekSlotFor(orderId) {
    const oid = String(orderId || "ORD");
    const list = this.orderToTotes.get(oid);
    if (!list) throw new Error(`Order ${oid} is not assigned to any tote on this trolley`);
    const tote = list.find((t) => t.boxes.length < this.toteCapacity);
    if (!tote) throw new Error(`All totes for order ${oid} are full`);
    if (tote.orderId !== oid) {
      throw new Error(`Order mismatch: tote ${tote.label} belongs to ${tote.orderId}, not ${oid}`);
    }
    return { compartmentIndex: tote.index, slotInTote: tote.boxes.length, tote };
  }

  // Strictly place a box into its own order's tote; throws if orderId doesn't match target tote.
  placeBox(orderId, boxColor, targetCompartmentIndex = null) {
    const oid = String(orderId || "ORD");
    let tote;
    if (targetCompartmentIndex !== null) {
      tote = this.totes[targetCompartmentIndex];
      if (!tote) throw new Error(`Invalid compartment index ${targetCompartmentIndex}`);
      if (tote.orderId !== oid) {
        throw new Error(`Order mismatch: cannot place order ${oid} into tote ${tote.label} (order ${tote.orderId})`);
      }
      if (tote.boxes.length >= this.toteCapacity) {
        throw new Error(`Tote ${tote.label} for order ${oid} is already full`);
      }
    } else {
      tote = this.peekSlotFor(oid).tote;
    }
    const slotInTote = tote.boxes.length;
    tote.boxes.push({ color: boxColor, orderId: oid });
    this.totalBoxes++;
    return { compartmentIndex: tote.index, slotInTote, tote };
  }

  // Pop next box strictly tote-by-tote (order-by-order) for unloading at packing table.
  popNextBoxByOrder() {
    for (const tote of this.totes) {
      if (tote.boxes.length > 0) {
        const item = tote.boxes.pop();
        this.totalBoxes--;
        return { ...item, toteLabel: tote.baseLabel, compartmentIndex: tote.index };
      }
    }
    return null;
  }
}

module.exports = {
  rerouteVisits,
  corridorCoords,
  TROLLEY_CAPACITY,
  TROLLEY_TOTES,
  TOTE_CAPACITY,
  TOTAL_COMPARTMENTS,
  TOTE_LABELS,
  TOTE_COLORS,
  pickDurationForY,
  planWaveRoute,
  enumerateRouteCandidates,
  validateCandidate,
  batchStops,
  OrderToteAllocator,
  polylineLength,
};
