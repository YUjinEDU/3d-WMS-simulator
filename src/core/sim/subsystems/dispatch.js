// Wave release and picker dispatch: pending batches, route candidates, dispatch policy.
// Methods of WarehouseSim, moved verbatim from WarehouseSim.js (roadmap step 5.5) and attached to its prototype there
// (subsystems/shared.js attachMethods). They run with `this` = the simulator; this class is never instantiated.
const { skuDemandAhead, planReplenishment, isFaceOnly, needsReceipt, pick } = require("../../footwear/inventory");
const { TROLLEY_CAPACITY, TROLLEY_TOTES, TOTE_CAPACITY, enumerateRouteCandidates, batchStops } = require("../../footwear/routing");
const { candidateViews, makeIssuedPlan, observe } = require("../planning/observe");
const { DEVICE_TYPES } = require("../constants");
const { sampleTriangular, pickScale } = require("../parameters");
const { expandWaveOrders } = require("../wms/mapping");
const { ruled } = require("../planning/workRules");
const { WALK_SPEED } = require("./shared");

// Policy-owned draws (stepDispatch): an isolated, event-keyed stream under the "policy." namespace. The
// legacy stream mode has a single shared generator, so a policy draw there would move every other draw.
function policyDraw(streams, name, pickerId, tripKey) {
  if (typeof name !== "string" || !/^[a-z][\w.-]*$/i.test(name)) throw new Error(`policy draw needs a stream name, got ${name}`);
  if (streams.mode !== "isolated") throw new Error("a policy draw needs isolated random streams (rngMode isolated)");
  return streams.event("policy." + name, pickerId, tripKey)();
}

class DispatchMethods {
  // tripVisits: a trip ends before its visit (order, SKU, place) count would pass the limit; an order may then
  // continue on the next trip, as batchStops already splits an order larger than the trolley. Absent: unchanged.
  limitVisits(batches) {
    const most = this.config.tripVisits;
    if (most === undefined) return batches;
    const out = [];
    for (const batch of batches) {
      let cur = [], visits = 0, last = null;
      for (const s of batch) {
        const key = String(s.orderId) + "\0" + s.loc.id;
        if (key !== last && visits === most) { out.push(cur); cur = []; visits = 0; last = null; }
        if (key !== last) visits++;
        cur.push(s);
        last = key;
      }
      if (cur.length) out.push(cur);
    }
    return out;
  }

  // Explicit Supervisor Order Release hook (called automatically if config.autoRelease, or manually from UI).
  releaseNextWave(supervisorActor = this.supervisor) {
    if (this.waveCursor >= this.waves.length) return false;
    const wave = this.waves[this.waveCursor];
    const [waveId, date, lineSkuIds] = wave;
    const orderIds = expandWaveOrders(wave);
    const waveNeed = skuDemandAhead(this.waves, this.skus, this.waveCursor, 2);
    this.waveCursor++;
    this.releasedWaves++;

    for (const [key, need] of waveNeed) {
      const task = planReplenishment(this.trueInventory, key, need);
      if (task) this.enqueueReplenishment(task);
      if (isFaceOnly(this.trueInventory, key) && needsReceipt(this.trueInventory, key, need)) {
        this.pendingReceiptSkus.add(key);
      }
    }

    const pendingKeys = this.pendingReplenishKeys();
    const stops = [];
    let shortCount = 0;

    // Register each order ONCE, the first time it appears in a released wave, with its line count across
    // every wave, and pin its channel. An order that spans waves stays OPEN until all its lines resolve.
    for (let i = 0; i < lineSkuIds.length; i++) {
      const oid = String(orderIds[i]);
      if (this.registeredOrders.has(oid)) continue;
      this.registeredOrders.add(oid);
      const ch = this.channelForOrder(oid);
      this.orderChannel.set(oid, ch);
      this.wms.registerOrderExpectedLines(oid, this.orderLines.get(oid) || 0, { waveId, channel: ch, simTime: this.simTime });
    }

    for (let i = 0; i < lineSkuIds.length; i++) {
      const key = this.skus[lineSkuIds[i]];
      const orderId = orderIds[i];
      const cell = this.reserveFace(key);
      if (!cell) {
        pick(this.trueInventory, null, { key, pendingReplenishKeys: pendingKeys });
        const retry = planReplenishment(this.trueInventory, key, waveNeed.get(key) || 1);
        if (retry) this.enqueueReplenishment(retry);
        if (isFaceOnly(this.trueInventory, key) && needsReceipt(this.trueInventory, key, waveNeed.get(key) || 1)) {
          this.pendingReceiptSkus.add(key);
        }
        const grp = this.trueInventory.sku.get(key);
        const faceCell = grp && grp.face.length ? grp.face[0] : null;
        const verbalOnly = this.config.enabled && Boolean(faceCell) && this.streams.get("wave.verbalShort")() < this.config.verbalReportOnlyProb;
        this.wms.recordWaveShortLine({
          waveId,
          soId: orderId,
          skuKey: key,
          cell: faceCell,
          actor: supervisorActor,
          supervisor: this.supervisor,
          simTime: this.simTime,
          verbalOnly,
          channel: this.orderChannelOf(orderId),
        });
        shortCount++;
        continue;
      }
      stops.push(this.makeStop(cell, orderId, `W${waveId}.L${i}`));
    }

    const totalLines = lineSkuIds.length;
    if (!stops.length) {
      this.completedWaves++;
      this.lastWaveDistance = 0;
      this.lastWaveInfo = { waveId, date, done: totalLines, total: totalLines, short: shortCount, dist: 0, ideal: 0, actual: 0 };
      return true;
    }

    // unitsPerBox: a trip holds 27 shoe boxes' worth of pieces, a compartment 4 boxes' worth of one order.
    const perBox = this.config.unitsPerBox ?? 1, full = Math.floor(TROLLEY_CAPACITY * perBox);
    const batches = this.limitVisits(batchStops(this.stopsByRule(stops), Math.min(full, this.config.tripUnits ?? full), TROLLEY_TOTES, TOTE_CAPACITY * perBox));
    const tracker = {
      waveId,
      date,
      totalLines,
      pickedLines: 0,
      shortLines: shortCount,
      plannedDistance: 0,
      idealTime: 0,
      actualTime: 0,
      pendingTrips: batches.length,
    };
    this.activeWaves.set(waveId, tracker);
    // tripKey: intrinsic identity of the trip (wave and batch index), keyed with the picker for the setup,
    // route-deviation and paper-fallback draws.
    batches.forEach((batch, b) => {
      this.pendingBatches.push({ waveId, date, totalLines, shortCount, tracker, stops: batch, tripKey: `W${waveId}.B${b}` });
    });
    return true;
  }

  // batchRule orders the wave's orders; the lines of one order stay together and in their order.
  stopsByRule(stops) {
    const orders = new Map();
    for (const s of stops) {
      const id = String(s.orderId);
      if (!orders.has(id)) orders.set(id, []);
      orders.get(id).push(s);
    }
    const lists = [...orders.values()], sorted = ruled(this, "batchRule", lists, (list) => {
      const rows = list.map((s) => s.loc.aisleY);
      return { order: String(list[0].orderId), lines: list.length, side: list[0].loc.sx < this.traffic.ccX ? 0 : 1,
        firstRow: Math.min(...rows), lastRow: Math.max(...rows) };
    });
    return sorted === lists ? stops : sorted.flat();
  }

  // assignRule sees only what the WMS confirmed for each free picker.
  freePicker(limit) {
    const free = this.pickers.slice(0, limit).filter((x) => !x.active && (x.phase === "idle" || x.phase === "off_shift") && !this.isOut(x.id));
    return ruled(this, "assignRule", free, (p) => {
      let confirmedLines = 0;
      for (const b of this.wms.pickBatches.values()) {
        if (b.actorId === p.id) for (const id of b.taskIds) if (this.wms.pickTasks.get(id).qtyPicked > 0) confirmedLines++;
      }
      return { picker: p.id, confirmedLines };
    })[0];
  }

  nearestCorridorX(x) {
    const lc = this.traffic.lcX, cc = this.traffic.ccX, rc = this.traffic.rcX;
    const dl = Math.abs(x - lc), dc = Math.abs(x - cc), dr = Math.abs(x - rc);
    if (dl <= dc && dl <= dr) return lc;
    return dc <= dr ? cc : rc;
  }

  firstAisleOfStops(stops) {
    if (!stops || !stops.length) return null;
    for (let i = 0; i < stops.length; i++) {
      const s = stops[i];
      if (!s || !s.loc) continue;
      const cl = this.traffic.classify(s.loc.sx, s.aisleZ);
      if (cl.aisleId) return cl.aisleId;
    }
    return null;
  }

  firstAisleOfWaypoints(waypoints, fromStep = 0) {
    if (!waypoints) return null;
    for (let i = fromStep; i < waypoints.length; i++) {
      const cl = this.traffic.classify(waypoints[i].x, waypoints[i].z);
      if (cl.aisleId) return cl.aisleId;
    }
    return null;
  }

  // Count how many active pickers are currently in or heading first to `aisleId`.
  aisleContentionScore(aisleId, excludeId = null) {
    if (!aisleId) return 0;
    let score = 0;
    const aisle = this.traffic.aisles.get(aisleId);
    if (aisle) {
      if (aisle.forklift || aisle.forkliftWaiters.size > 0) score += 3;
      score += aisle.pickers.size * 2;
    }
    for (let i = 0, end = this.pickerLoopEnd(); i < end; i++) {
      const other = this.pickers[i];
      if (!other.active || other.id === excludeId) continue;
      if (other.firstAisleId === aisleId && (other.phase === "setup" || (other.phase === "travel" && other.stopCursor === 0))) {
        score += 1;
      }
    }
    return score;
  }

  stepDispatch() {
    // Picking continues during inbound (decided 2026-12-15): wave release and trip dispatch never wait for a
    // truck, Staging or put-away. Safety is physical: a forklift locks only the aisle it works in.
    const limit = this.stepping ? 1 : this.pickerCount;
    const poolMax = this.config.trolleyPoolSize || 8;

    while (this.activePickerCount() < limit) {
      // Everyone who could take a batch has been called away: release nothing for them.
      if (this.disruptions && !this.pickers.slice(0, limit).some((x) => !x.active && !this.isOut(x.id))) break;
      if (!this.pendingBatches.length) {
        if (this.stepping && this.stepDispatched) break;
        if (!this.stepping && !this.config.autoRelease) break;
        // A receipt the next wave needs calls the truck at once; the wave is released anyway, and a line whose
        // face is empty now is short (backorder) exactly as before.
        const chk = this.checkBetweenWaveReceipt();
        if (chk.needed && this.inboundTruck.state === "away" && this.pendingReceiptSkus.size > 0) {
          this.startInboundTruck([...this.pendingReceiptSkus], chk.urgentFace);
        }
        if (!this.releaseNextWave(this.supervisor)) break;
        if (this.stepping) this.stepDispatched = true;
        if (!this.pendingBatches.length) {
          if (this.stepping) break;
          continue;
        }
      }

      const p = this.freePicker(limit);
      if (!p) break;

      // Finite trolley pool check at staging/I/O
      if (this.trolleysInUse >= poolMax) {
        this.trolleyWaits++;
        break;
      }

      // Aisle-aware batch selection: when multiple batches are pending, prefer one whose first aisle
      // has the lowest current contention (deterministic FIFO tie-break) to prevent platoon formation.
      // fifoBatch bypasses it (the score reads true aisle occupancy, which no information level allows).
      const flags = this.dispatchFlags();
      let batchIdx = 0;
      if (this.pendingBatches.length > 1 && !flags.fifoBatch && !this.traffic.free) { // free (toteGrid.js): no busy aisles
        let bestScore = Infinity;
        for (let b = 0; b < this.pendingBatches.length; b++) {
          const aid = this.firstAisleOfStops(this.pendingBatches[b].stops);
          const sc = this.aisleContentionScore(aid, p.id);
          if (sc < bestScore) {
            bestScore = sc;
            batchIdx = b;
            if (sc === 0) break;
          }
        }
      }
      let pendingItem = this.pendingBatches.splice(batchIdx, 1)[0];
      if (this.disruptions) pendingItem = this.withoutClosedAisles(pendingItem);
      if (!pendingItem) continue;
      const { waveId, totalLines, shortCount, tracker, stops, tripKey } = pendingItem;
      const drop = this.traffic.packingQueueSpot(p.index % this.packStationCount);
      // Route decision (policy seam): candidate 0 is planWaveRoute's route. The policy sees allow-listed
      // copies only and returns an index; the sim keeps the real candidates (they hold live stop objects).
      const candidates = enumerateRouteCandidates(stops, this.floor, this.T, this.io, { x: drop.x, z: drop.z });
      const policy = this.dispatchPolicy;
      const views = candidateViews(candidates, stops);
      const choice = policy.choose({
        candidates: views.candidates,
        observation: observe(this, policy.level, p.id),
        picker: Object.freeze({ id: p.id, index: p.index }),
        batch: views.batch,
        now: this.simTime,
        planning: this.planning,
        // A policy's own random draw: draw(name) -> [0, 1) from the named stream "policy.<name>" keyed by
        // picker and trip. Created only when called, so a policy that never draws registers no stream and
        // the default run is unchanged; never one of the simulator's streams.
        draw: (name) => policyDraw(this.streams, name, p.id, tripKey),
      });
      if (!Number.isInteger(choice) || choice < 0 || choice >= candidates.length) {
        throw new Error(`dispatch policy ${policy.name} returned ${choice} for ${candidates.length} candidates`);
      }
      const chosen = candidates[choice];
      const tripSeq = (this.issuedPlans.get(p.id) || []).length + 1;
      // The issued plan is copied before the deviation swap below, so it is what the system issued.
      const issuedPlan = makeIssuedPlan({
        pickerId: p.id, pickerIndex: p.index, tripSeq, tripKey, waveId, dispatchTime: this.simTime,
        candidate: chosen, nCandidates: candidates.length, policy: policy.name, planning: this.planning, config: this.config,
      });
      const route = {
        orderedStops: chosen.orderedStops.slice(),
        waypoints: chosen.waypoints.map((w) => ({ x: w.x, z: w.z, stopIndex: w.stopIndex })),
        unloadWaypointIndex: chosen.unloadWaypointIndex,
        totalDistance: chosen.totalDistance,
      };

      // ~5% of tours deviate slightly from planned sequence (Leroy et al. 2025, grade B)
      let deviationPair = null;
      if (this.config.enabled && route.orderedStops.length >= 3 && this.streams.event("dispatch.routeDeviation", p.id, tripKey)() < (this.config.routeDeviationProb || 0)) {
        // The picker swaps the first two consecutive stops of one aisle (same z and same side of CC; a pair
        // straddling the left and right sides cannot be swapped by walking). The walk follows the swap: the
        // two stop waypoints exchange positions, so the picker stands at the cell it picks.
        const ccX = this.traffic.ccX;
        for (let k = 0; k < route.orderedStops.length - 1; k++) {
          const a = route.orderedStops[k], b = route.orderedStops[k + 1];
          if (a.aisleZ !== b.aisleZ || (a.loc.sx < ccX) !== (b.loc.sx < ccX)) continue;
          route.orderedStops[k] = b;
          route.orderedStops[k + 1] = a;
          const wa = route.waypoints.find((w) => w.stopIndex === k), wb = route.waypoints.find((w) => w.stopIndex === k + 1);
          const x = wa.x, z = wa.z;
          wa.x = wb.x; wa.z = wb.z;
          wb.x = x; wb.z = z;
          deviationPair = k;
          this.routeDeviations++;
          break;
        }
      }
      const approach = this.traffic.stagingApproachWaypoints(p.index);
      let approachDist = 0;
      for (let k = 1; k < approach.length; k++) {
        approachDist += Math.hypot(approach[k].x - approach[k - 1].x, approach[k].z - approach[k - 1].z);
      }
      const fullWaypoints = approach.concat(route.waypoints.slice(1));

      // Seeded paper-list fallback when handheld battery/signal drops
      const paperFallback = this.config.enabled && this.streams.event("dispatch.paperFallback", p.id, tripKey)() < (this.config.paperFallbackProb || 0);
      p.activeChannel = paperFallback ? DEVICE_TYPES.PAPER_LIST : p.deviceType;
      if (paperFallback) {
        this.wms.metrics.paperFallbacks++;
        this.bus.sendMessage({
          simTime: this.simTime,
          fromActor: p.id,
          toActor: this.supervisor.id,
          deviceId: p.deviceId,
          channel: DEVICE_TYPES.VOICE_RADIO,
          type: "battery_low_paper_fallback",
          subject: `${p.id} battery/RF drop on Wave #${waveId} — switching to paper pick list`,
        });
      }

      const { batchId, stopTaskMap } = this.wms.releaseWaveBatch({
        waveId,
        orderIds: route.orderedStops.map((s) => s.orderId),
        stops: route.orderedStops,
        actor: p,
        supervisor: this.supervisor,
        simTime: this.simTime,
        channelForOrder: (oid) => this.orderChannelOf(oid),
      });
      // Register the issued plan with the WMS task of each issued stop (by stop identity: the WMS tasks follow
      // the executed order), so L2 scan records are reported in issued-plan stop indices.
      const execIndex = new Map(route.orderedStops.map((st, j) => [st, j]));
      const taskIds = Object.freeze(chosen.orderedStops.map((st) => stopTaskMap.get(execIndex.get(st)) || null));
      if (!this.issuedPlans.has(p.id)) this.issuedPlans.set(p.id, []);
      this.issuedPlans.get(p.id).push({ plan: issuedPlan, taskIds, batchId });
      p.tripSeq = tripSeq;
      p.tripLog = {
        pickerId: p.id, tripSeq, tripKey, dispatchTime: this.simTime, policy: policy.name, choice,
        nCandidates: candidates.length, candidateId: chosen.id,
        issuedOrder: chosen.orderedStops.map((st) => st.taskKey),
        executedOrder: route.orderedStops.map((st) => st.taskKey),
        deviationPair,
        picks: [],
      };
      this.dispatchLog.push(p.tripLog);

      const scaleFrac = Math.min(1, Math.max(0.4, route.orderedStops.length / 18));
      let setupSec = sampleTriangular(this.streams.event("dispatch.waveSetup", p.id, tripKey), 60, this.config.waveSetupTime || 80, 150) * scaleFrac / p.pickFactor;
      const firstAisleId = this.firstAisleOfWaypoints(fullWaypoints, 1);
      // Stagger staging departures when another picker in setup is scheduled to leave within 10 s,
      // preventing 2-3 picker trains from leaving staging onto the corridor together.
      if (this.pickerCount > 1 && !this.traffic.free) { // free: nobody is in anybody's way
        let departAt = this.simTime + setupSec;
        for (let pass = 0; pass < 4; pass++) {
          let conflict = false;
          for (let j = 0, end = this.pickerLoopEnd(); j < end; j++) {
            const other = this.pickers[j];
            if (!other.active || other.id === p.id || other.phase !== "setup") continue;
            const otherDepart = this.simTime + Math.max(0, other.setupDuration - other.elapsed);
            const minGap = other.firstAisleId === firstAisleId ? 14 : 9;
            if (Math.abs(departAt - otherDepart) < minGap) {
              departAt = otherDepart + minGap;
              conflict = true;
            }
          }
          if (!conflict) break;
        }
        setupSec = Math.min(165, Math.max(setupSec, departAt - this.simTime));
      }
      const walkBase = (this.config.walkSpeedTrolley || WALK_SPEED) * p.walkFactor;
      const avgStopSec = ((this.config.searchTime || 7.5) + (this.config.touchTimeMid || 3.5) + (this.config.scanConfirmTime || 2.8)) * pickScale(this.config) / p.pickFactor;
      const distinctTotes = new Set(route.orderedStops.map((s) => s.orderId)).size;
      const unloadEst = Math.max(8, distinctTotes * (this.config.unloadPerTote || 6.5));

      const totalRouteDist = route.totalDistance + approachDist;
      this.trolleysInUse++;
      p.active = true;
      p.phase = "setup";
      this.traffic.motion.takeTrolley(p);
      p.setupDuration = setupSec;
      p.prevX = p.x;
      p.prevZ = p.z;
      p.prevHeading = p.heading;
      p.prevStride = 0;
      p.stride = 0;
      p.walkedDistance = 0;
      p.plannedDistance = totalRouteDist;
      p.waypoints = fullWaypoints;
      p.orderedStops = route.orderedStops;
      p.step = 1;
      p.stopCursor = 0;
      p.elapsed = 0;
      p.pickedCurrent = false;
      p.retryPending = false;
      p.isBlocked = false;
      p.blockedReason = "";
      p.stalledSeconds = 0;
      p.waveId = waveId;
      p.waveTotalLines = totalLines;
      p.waveShortCount = shortCount;
      p.tracker = tracker;
      p.batchId = batchId;
      p.stopTaskMap = stopTaskMap;
      p.pickedCells = [];
      p.returnWaypoints = [];
      p.returnStep = 0;
      p.postReturnPhase = null;
      p.resequencedCount = 0;
      p.firstAisleId = firstAisleId;
      p.routeVersion = (p.routeVersion || 0) + 1;
      p.pendingItem = pendingItem; // kept so a batch cancel can re-queue the same lines for this tracker
      // assignBatch resets the totes; they must be empty here (unload and batch cancel both clear them).
      if (p.allocator.totalBoxes) throw Error(`${p.id} starts a batch with ${p.allocator.totalBoxes} pairs aboard`);
      p.allocator.assignBatch(route.orderedStops);
      p.idealDuration = setupSec + totalRouteDist / walkBase + route.orderedStops.length * avgStopSec + unloadEst;
      p.actualDuration = 0;
      if (tracker) tracker.plannedDistance += totalRouteDist;

      if (this.callbacks.onPickerWaveStart) this.callbacks.onPickerWaveStart(p);
    }
  }
}

module.exports = { DispatchMethods };
