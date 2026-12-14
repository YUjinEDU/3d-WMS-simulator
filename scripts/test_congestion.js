// Multi-hour deterministic congestion, aisle-reservation, forklift-safety, and deadlock-guard test.
// Runs 4 hours (14,400 s) of simulated operation with 1, 3, 6, and 8 pickers + 2 forklifts
// on real CLASS-BASED waves using the exact same TrafficGrid, routing, and OrderToteAllocator code.
const assert = require("node:assert/strict");
const {
  TROLLEY_CAPACITY,
  TROLLEY_TOTES,
  OrderToteAllocator,
  pickDurationForY,
  planWaveRoute,
  batchStops,
} = require("../src/core/footwear/routing");
const { TrafficGrid } = require("../src/core/footwear/TrafficGrid");
const { createInventory, chooseFace } = require("../src/core/footwear/inventory");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");

const WALK_SPEED = 1.65;
const SIM_HOURS = 4;
const SIM_SECONDS = SIM_HOURS * 3600; // 14,400 simulated seconds
const DT = 0.25;

// Build CAD-compatible transform & enriched locations
const M = 3.75 / 50; // 0.075 m/unit
const xs = data.locations.map((l) => l.x).concat(data.supportPoints.map((p) => p.x));
const ys = data.locations.map((l) => l.y).concat(data.supportPoints.map((p) => p.y));
const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
const T = { x: (x) => (x - cx) * M, z: (y) => -(y - cy) * M, len: (u) => u * M };
const aisleYs = data.supportPoints.filter((p) => p.label.startsWith("LC")).map((p) => p.y);
const cc8 = data.supportPoints.find((p) => p.label === "CC-08");
const io = { x: T.x(cc8.x), z: T.z(cc8.y) };
const locs = data.locations.map((l) => ({
  ...l,
  cells: data.strategies["CLASS-BASED"][l.id].cells,
  sx: T.x(l.x),
  sz: T.z(l.y),
  aisleY: aisleYs.reduce((b, y) => (Math.abs(y - l.y) < Math.abs(b - l.y) ? y : b), aisleYs[0]),
  slotY: l.level === 1 ? 0.65 : 1.75,
}));
const rightSouthZ = Math.max(...locs.filter((l) => l.sx > io.x).map((l) => l.sz)) + 0.8;
const zone = { x0: io.x + 1.8, x1: io.x + 10.5, z0: Math.max(io.z, rightSouthZ) + 1.6, z1: Math.max(io.z, rightSouthZ) + 7.6 };
const bounds = { west: T.x(Math.min(...xs)) - 3, east: T.x(Math.max(...xs)) + 18, north: T.z(Math.max(...ys)) - 4, south: T.z(Math.min(...ys)) + 10 };

function expandOrderIds(waveId, lineCount, orderGroups) {
  const ids = [];
  if (Array.isArray(orderGroups)) {
    for (const [oid, qty] of orderGroups) {
      for (let i = 0; i < qty && ids.length < lineCount; i++) ids.push(String(oid));
    }
  }
  while (ids.length < lineCount) ids.push("W" + waveId);
  return ids;
}

function runCongestionSim({ pickerCount, forkliftCount = 2, duration = SIM_SECONDS }) {
  const inv = createInventory(locs, data.refs, demand);
  const traffic = new TrafficGrid({
    supportPoints: data.supportPoints,
    T,
    io,
    zone,
    bounds,
    doorZs: [io.z - 8, io.z, io.z + 8],
  });

  // Pre-build a deterministic stream of order-segregated trolley trips from real waves
  const pendingTrips = [];
  let waveCursor = 0;
  function refillTrips() {
    while (pendingTrips.length < pickerCount * 2 && waveCursor < waves.length) {
      const [waveId, , lineIds, orderGroups] = waves[waveCursor++];
      const orderIds = expandOrderIds(waveId, lineIds.length, orderGroups);
      const stops = [];
      for (let i = 0; i < lineIds.length; i++) {
        const key = skus[lineIds[i]];
        const cell = chooseFace(inv, key) || inv.sku.get(key)?.face[0];
        if (!cell) continue;
        stops.push({
          loc: cell.loc,
          slot: { x: cell.loc.sx, y: cell.loc.slotY },
          cell,
          orderId: orderIds[i],
          aisleZ: T.z(cell.loc.aisleY),
        });
      }
      if (!stops.length) continue;
      for (const batch of batchStops(stops, TROLLEY_CAPACITY, TROLLEY_TOTES)) {
        pendingTrips.push({ waveId, stops: batch });
      }
    }
  }

  const pickers = Array.from({ length: pickerCount }, (_, i) => ({
    id: "P" + (i + 1),
    index: i,
    active: false,
    phase: "idle",
    x: io.x,
    z: io.z,
    waypoints: [],
    orderedStops: [],
    step: 0,
    stopCursor: 0,
    elapsed: 0,
    pickDuration: 1.6,
    idealDuration: 0,
    actualDuration: 0,
    stalledSeconds: 0,
    allocator: new OrderToteAllocator(),
  }));

  // Forklift pool (2 forklifts cycling deterministic replenishment aisles)
  const reserveLocs = locs.filter((l) => l.level >= 3);
  let flTaskCursor = 0;
  const forklifts = Array.from({ length: forkliftCount }, (_, i) => ({
    id: "FL" + (i + 1),
    active: false,
    phase: "idle", // "idle" | "wait_aisle" | "work_aisle" | "cooldown"
    aisleId: null,
    x: bounds.east - 6,
    z: io.z,
    timer: (i + 1) * 18,
    tripsDone: 0,
  }));

  let completedTrips = 0;
  let lastProgressTick = 0;
  let totalIdeal = 0;
  let totalActual = 0;
  let totalUnloadedBoxes = 0;
  let maxStall = 0;

  const steps = Math.floor(duration / DT);
  for (let tick = 0; tick < steps; tick++) {
    refillTrips();

    // 1. Dispatch idle pickers
    for (const p of pickers) {
      if (p.active || !pendingTrips.length) continue;
      const trip = pendingTrips.shift();
      const drop = traffic.packingQueueSpot(p.index % 3);
      const route = planWaveRoute(trip.stops, data.supportPoints, T, io, { x: drop.x, z: drop.z });
      const start = traffic.ioQueueSpot(p.index);
      p.active = true;
      p.phase = "travel";
      p.x = start.x;
      p.z = start.z;
      p.waypoints = route.waypoints;
      p.orderedStops = route.orderedStops;
      p.step = 1;
      p.stopCursor = 0;
      p.elapsed = 0;
      p.stalledSeconds = 0;
      p.allocator.assignBatch(route.orderedStops);
      const pickSum = route.orderedStops.reduce((s, st) => s + pickDurationForY(st.slot.y), 0);
      p.idealDuration = route.totalDistance / WALK_SPEED + pickSum + Math.max(1.8, route.orderedStops.length * 0.24);
      p.actualDuration = 0;
    }

    // 2. Advance 2 forklifts with strict aisle mutual exclusion
    for (const fl of forklifts) {
      if (fl.phase === "idle") {
        fl.timer -= DT;
        if (fl.timer <= 0) {
          const targetLoc = reserveLocs[(flTaskCursor++ * 13) % reserveLocs.length];
          const cl = traffic.classify(targetLoc.sx, T.z(targetLoc.aisleY));
          fl.aisleId = cl.aisleId;
          fl.x = io.x;
          fl.z = T.z(targetLoc.aisleY);
          fl.phase = "wait_aisle";
          fl.timer = 9.0; // 9 s aisle work once granted
        }
      } else if (fl.phase === "wait_aisle") {
        const res = traffic.requestForkliftAisle(fl.id, fl.aisleId, fl.x, fl.z, DT);
        if (res.allowed) {
          fl.phase = "work_aisle";
        }
      } else if (fl.phase === "work_aisle") {
        fl.timer -= DT;
        if (fl.timer <= 0) {
          traffic.releaseForkliftAisle(fl.id, fl.aisleId);
          fl.aisleId = null;
          fl.tripsDone++;
          fl.phase = "idle";
          fl.timer = 22 + (fl.tripsDone % 5) * 4;
        }
      }
    }

    // 3. Advance all active pickers
    const peers = pickers.filter((p) => p.active).map((p) => ({ id: p.id, active: true, x: p.x, z: p.z }));
    for (const p of pickers) {
      if (!p.active) continue;
      p.actualDuration += DT;

      if (p.phase === "transfer") {
        traffic.holdForPick(p.id, p.x, p.z, DT);
        p.stalledSeconds = 0;
        p.elapsed += DT;
        if (p.elapsed >= p.pickDuration) {
          const stop = p.orderedStops[p.stopCursor];
          const peek = p.allocator.peekSlotFor(stop.orderId);
          p.allocator.placeBox(stop.orderId, "#b5875a", peek.compartmentIndex);
          p.stopCursor++;
          p.step++;
          p.phase = "travel";
        }
        continue;
      }

      if (p.phase === "queue_unload") {
        const qIdx = traffic.queueIndex("packing", p.id);
        const drop = traffic.packingQueueSpot(Math.max(0, qIdx));
        if (drop.isActiveSlot) {
          p.x = drop.x;
          p.z = drop.z;
          traffic.clearWait(p.id);
          p.phase = "unload";
          p.elapsed = 0;
          p.stalledSeconds = 0;
        } else {
          const blocker = traffic.queues.get("packing")?.[0] || "packing";
          traffic.recordWait(p.id, p.x, p.z, DT, blocker, "packing queue");
          p.stalledSeconds += DT;
        }
        continue;
      }

      if (p.phase === "unload") {
        p.stalledSeconds = 0;
        p.elapsed += DT;
        traffic.ensureStats(p.id).pickTime += DT;
        const dur = Math.max(1.8, p.orderedStops.length * 0.24);
        if (p.elapsed >= dur) {
          let box;
          while ((box = p.allocator.popNextBoxByOrder())) {
            assert(box.orderId, "Unloaded box must carry orderId");
            totalUnloadedBoxes++;
          }
          traffic.releaseAgent(p.id);
          completedTrips++;
          lastProgressTick = tick;
          totalIdeal += p.idealDuration;
          totalActual += p.actualDuration;
          p.active = false;
          p.phase = "idle";
        }
        continue;
      }

      if (p.step >= p.waypoints.length) {
        traffic.releaseAisleCells(p.id);
        const qIdx = traffic.enqueueShared("packing", p.id);
        const drop = traffic.packingQueueSpot(qIdx);
        p.phase = drop.isActiveSlot ? "unload" : "queue_unload";
        p.elapsed = 0;
        continue;
      }

      const wp = p.waypoints[p.step];
      const dx = wp.x - p.x;
      const dz = wp.z - p.z;
      const dist = Math.hypot(dx, dz);
      const curCell = traffic.classify(p.x, p.z);
      const wpCell = traffic.classify(wp.x, wp.z);

      let vx = dist > 1e-4 ? (dx / dist) * WALK_SPEED : 0;
      let vz = dist > 1e-4 ? (dz / dist) * WALK_SPEED : 0;
      if (curCell.kind !== "aisle" && wpCell.kind !== "aisle" && dist > 0.25) {
        const av = traffic.computeOpenAvoidance({ id: p.id, x: p.x, z: p.z }, dx, dz, WALK_SPEED, peers);
        vx = av.vx;
        vz = av.vz;
      }

      const vLen = Math.hypot(vx, vz);
      const travel = Math.min(dist, vLen * DT);
      let nx = p.x + (vLen > 1e-5 ? (vx / vLen) * travel : 0);
      let nz = p.z + (vLen > 1e-5 ? (vz / vLen) * travel : 0);
      if (curCell.kind === "corridor" && wpCell.kind === "corridor") {
        const corrX = [traffic.lcX, traffic.ccX, traffic.rcX].reduce(
          (best, cx) => (Math.abs(cx - p.x) < Math.abs(best - p.x) ? cx : best),
          traffic.ccX
        );
        nx = Math.max(corrX - 0.55, Math.min(corrX + 0.55, nx));
      }

      const stepRes = traffic.tryStepPicker(p.id, p.x, p.z, nx, nz, p.waypoints, p.step, DT);
      if (!stepRes.allowed) {
        p.stalledSeconds += DT;
        if (p.stalledSeconds > maxStall) maxStall = p.stalledSeconds;
        assert(p.stalledSeconds < 420, `Stall/starvation detected: ${p.id} stalled for ${p.stalledSeconds.toFixed(1)}s (${stepRes.reason})`);
        continue;
      }

      p.stalledSeconds = 0;
      p.x = nx;
      p.z = nz;
      const nextWp = p.waypoints[p.step + 1];
      const nextIsAisle = Boolean(nextWp && traffic.classify(nextWp.x, nextWp.z).kind === "aisle");
      const isCorner = wp.stopIndex < 0 && p.step < p.waypoints.length - 1 && curCell.kind !== "aisle" && !nextIsAisle;
      const arriveTol = isCorner ? 0.85 : 0.14;
      if (Math.hypot(wp.x - p.x, wp.z - p.z) <= arriveTol || travel >= dist - 1e-5) {
        if (!isCorner) {
          p.x = wp.x;
          p.z = wp.z;
        }
        if (wp.stopIndex >= 0) {
          const stop = p.orderedStops[wp.stopIndex];
          p.pickDuration = pickDurationForY(stop.slot.y);
          p.phase = "transfer";
          p.elapsed = 0;
        } else {
          p.step++;
        }
      }
    }

    // 4. Deadlock guard + strict safety/occupancy invariants + liveness every tick
    traffic.detectAndResolveDeadlocks();
    traffic.verifyInvariants();
    if (tick - lastProgressTick > 360 / DT) {
      assert.fail(`System-wide deadlock: no trip completed for >360s at tick ${tick}`);
    }
  }

  const fleet = traffic.getFleetSummary();
  const flTrips = forklifts.reduce((s, f) => s + f.tripsDone, 0);
  return {
    pickerCount,
    forkliftCount,
    completedTrips,
    totalUnloadedBoxes,
    flTrips,
    walkPct: +fleet.walkPct.toFixed(1),
    pickPct: +fleet.pickPct.toFixed(1),
    waitPct: +fleet.waitPct.toFixed(1),
    waitTime: +fleet.waitTime.toFixed(1),
    blockedEvents: fleet.blockedEvents,
    deadlocksResolved: fleet.deadlocksResolved,
    avgIdeal: completedTrips ? +(totalIdeal / completedTrips).toFixed(1) : 0,
    avgActual: completedTrips ? +(totalActual / completedTrips).toFixed(1) : 0,
    maxStall: +maxStall.toFixed(1),
    hotCells: traffic.heatmap.size,
  };
}

// Run 4-hour congestion scaling benchmark across 1, 3, 6, and 8 pickers with 2 forklifts
const results = [];
for (const n of [1, 3, 6, 8]) {
  const res = runCongestionSim({ pickerCount: n, forkliftCount: 2, duration: SIM_SECONDS });
  results.push(res);
  assert(res.completedTrips >= n * 40, `Expected strong throughput for ${n} pickers, got ${res.completedTrips} trips`);
  assert(res.flTrips >= 20, `Expected forklifts to complete replenishment trips, got ${res.flTrips}`);
  assert(res.avgActual >= res.avgIdeal - 0.5, "Actual wave time must be >= ideal time");
  console.log(
    `${n}P + 2FL (${SIM_HOURS}h): trips=${res.completedTrips} boxes=${res.totalUnloadedBoxes} flTrips=${res.flTrips} | ` +
    `walk=${res.walkPct}% pick=${res.pickPct}% wait=${res.waitPct}% (${res.waitTime}s, ${res.blockedEvents} blk) | ` +
    `ideal=${res.avgIdeal}s vs actual=${res.avgActual}s | maxStall=${res.maxStall}s dlResolved=${res.deadlocksResolved} hotCells=${res.hotCells}`
  );
}

// Congestion must grow meaningfully with picker count (6P and 8P wait more than 1P)
assert(results[2].waitPct > results[0].waitPct, "6 pickers must exhibit higher congestion wait % than 1 picker");
assert(results[3].blockedEvents > results[1].blockedEvents, "8 pickers must have more blocked events than 3 pickers");

// Determinism check: running 6P + 2FL twice must produce byte-identical metrics
const repeat6 = runCongestionSim({ pickerCount: 6, forkliftCount: 2, duration: SIM_SECONDS });
assert.deepEqual(repeat6, results[2], "Congestion simulation must be 100% deterministic");
console.log("Determinism check (6P + 2FL, 4h): EXACT MATCH");

// Unit check: synthetic circular wait (P2 -> P4 -> P1 -> P2) must be detected and resolved by backing off lowest ID (P1)
{
  const tg = new TrafficGrid({
    supportPoints: data.supportPoints,
    T,
    io,
    zone,
    bounds,
    doorZs: [io.z],
  });
  tg.recordWait("P2", io.x, io.z, 0.25, "P4", "synthetic");
  tg.recordWait("P4", io.x, io.z, 0.25, "P1", "synthetic");
  tg.recordWait("P1", io.x, io.z, 0.25, "P2", "synthetic");
  const victims = tg.detectAndResolveDeadlocks();
  assert.deepEqual(victims, ["P1"], "Deadlock guard must deterministically select lowest-ID agent P1 to back off");
  assert.equal(tg.deadlocksResolved, 1);
  assert(tg.waitState.get("P1").backoffTimer > 0);
  console.log("Deadlock guard unit check (P2 -> P4 -> P1 -> P2): resolved deterministically via P1 backoff");
}
