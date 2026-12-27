// Picking: pick stops, trip cancel and finish, aisle re-sequencing, the picker step (walk, pick, unload, breaks).
// Methods of WarehouseSim, moved verbatim from WarehouseSim.js (roadmap step 5.5) and attached to its prototype there
// (subsystems/shared.js attachMethods). They run with `this` = the simulator; this class is never instantiated.
const { skuDemandAhead, planReplenishment, isFaceOnly, needsReceipt, pick } = require("../../footwear/inventory");
const { DEVICE_TYPES } = require("../constants");
const { samplePickComponents } = require("../parameters");
const { BREAK_SECONDS, WALK_SPEED } = require("./shared");
const { simPeer } = require("../movement");
const { rerouteVisits } = require("../../footwear/routing");

const DETOUR_M = 25; // the longest way round, over the way as planned, that beats waiting at a taken aisle
const REROUTES = 3; // times a trip

const { VISIT_UNIT_SEC } = require("../visitUnit"); // lineRule "visit": seconds for each further unit of one visit

class PickingMethods {
  // lineRule "visit": the stop at index i continues the visit of the stop before it (same order, same cell), so it
  // costs one further unit and no walk, search, scan or interruption of its own.
  furtherUnit(p, i) {
    if (this.config.lineRule !== "visit" || i <= 0) return false;
    const a = p.orderedStops[i - 1], b = p.orderedStops[i];
    return String(a.orderId) === String(b.orderId) && a.cell === b.cell;
  }

  // taskKey: intrinsic identity of the pick line (wave and line index, "/r" per re-issue after a batch
  // cancel), fixed before routing and dispatch. Pick-time and interruption draws are keyed by picker and
  // taskKey (rngStreams event draws), so a forked run that routes or dispatches differently gives the same
  // task the same pick time. Not the WMS task id: that is a counter assigned in dispatch order.
  makeStop(cell, orderId, taskKey) {
    return {
      loc: cell.loc,
      slot: { x: cell.loc.sx, y: cell.loc.level === 1 ? 0.65 : 1.75 },
      cell,
      orderId,
      taskKey,
      aisleZ: this.T.z(cell.loc.aisleY),
    };
  }

  // A put-back target for a cancelled pair: its own cell if it has room, else another cell of the same SKU.
  returnCellFor(cell) {
    const room = c => c.qty + (this.config.liftRule === "two-stop" ? this.incomingReserved.get(c) || 0 : 0) < c.max;
    if (room(cell)) return cell;
    const group = this.trueInventory.sku.get(cell.key);
    if (!group) return null;
    return group.face.find(room) || group.reserve.find(room) || null;
  }

  demandAhead(key) { return skuDemandAhead(this.waves, this.skus, this.waveCursor, 1).get(key) || 0; }

  // A pair has left the cell for good: show it, and refill or reorder. job: from planReplenishment.
  restockAfterPick(cell, job, demand) {
    if (this.callbacks.onStockSync) this.callbacks.onStockSync(cell.loc);
    if (job) this.enqueueReplenishment(job);
    if (isFaceOnly(this.trueInventory, cell.key) && needsReceipt(this.trueInventory, cell.key, demand)) this.pendingReceiptSkus.add(cell.key);
  }

  // Physical box moved without RF scan -> creates system vs true stock drift until cycle count;
  // resolve pick task as SHORT (0 found) so batch completion satisfies Sentry's no-PENDING rule.
  unrecordedPick(p, stop, taskId) {
    this.wms.noteUnrecordedPhysicalMove(p, stop.cell, -1, this.simTime, `Picked ${stop.cell.key} without RF scan`);
    if (taskId) this.wms.cmdReportShort(p, this.supervisor, { taskId, qtyFound: 0, cell: stop.cell, skuKey: stop.cell.key, simTime: this.simTime });
  }

  // box: number of the box, with which the WMS takes a repeated message only once (scanRule "physical").
  confirmPick(p, stop, taskId, box) {
    const delayed = this.config.enabled && (p.activeChannel === DEVICE_TYPES.PAPER_LIST || this.streams.get("pick.batchConfirm", p.id)() < (this.config.batchConfirmProb || 0));
    this.wms.cmdConfirmPick(p, { taskId, qty: 1, cell: stop.cell, simTime: this.simTime, delayed: delayed || this.isOut("WMS"), box });
  }

  // checked: the code of this very box was compared with the task, so it cannot be a wrong one.
  slipsAtPick(p, stop, checked) {
    if (this.config.enabled && this.streams.get("pick.damage", p.id)() < (this.config.damageProb || 0)) {
      this.wms.cmdDamageAdjustment(p, this.supervisor, stop.cell, this.simTime);
    }
    if (this.config.enabled && this.streams.get("pick.misPick", p.id)() < (this.config.misPickProb || 0)) {
      const so = this.wms.salesOrders.get(String(stop.orderId));
      if (so && !checked) so.misPicked = true;
    }
  }

  // One tote box = one pair. It carries its order, pick time, source cell and task so a batch cancel
  // can put it back and the ledger can age it.
  toteBox(p, stop, taskId) {
    const peek = p.allocator.peekSlotFor(stop.orderId);
    const placed = p.allocator.placeBox(stop.orderId, "#b5875a", peek.compartmentIndex);
    const box = placed.tote.boxes[placed.slotInTote];
    box.pickedAt = this.simTime;
    box.cell = stop.cell;
    box.taskId = taskId;
    box.unit = undefined; // number of the scanned box (scanRule "physical", placeHeld)
    this.aboardAdd(stop.orderId, 1);
    p.pickedCells.push(stop.cell);
    if (p.tracker) p.tracker.pickedLines++;
    if (this.callbacks.onPickerPickComplete) this.callbacks.onPickerPickComplete(p, stop, peek.compartmentIndex);
    return box;
  }

  // The line is done: on to the next one.
  nextStop(p) {
    p.stopCursor++;
    p.step++;
    p.phase = "travel";

    // Rare mid-wave batch cancel/revert: the totes are cleared now (pairs back to the racks) and the
    // batch's lines are re-queued for the same wave tracker (see cancelPickTrip).
    if (this.config.enabled && p.stopCursor === 2 && p.orderedStops.length > 4 && this.streams.get("pick.batchCancel", p.id)() < (this.config.batchCancelProb || 0)) {
      this.cancelPickTrip(p);
      if (!this.traffic.agentAisle.has(p.id)) this.traffic.releaseAgent(p.id); // it still has to walk out of its aisle
      this.trolleysInUse = Math.max(0, this.trolleysInUse - 1);
      const hasMore = this.pendingBatches.length > 0 ||
        (this.config.autoRelease && !this.stepping && this.waveCursor < this.waves.length);
      const curAisle = this.traffic.classify(p.x, p.z);
      // Somebody behind it in the aisle: out at the far end, the way everybody in there walks.
      const T = this.traffic, a = curAisle.aisleId && T.aisles.get(curAisle.aisleId), dir = a && a.mode === "traverse" && a.pickers.size > 1 ? a.dir : 0;
      const far = dir > 0 ? (p.x < T.ccX ? T.ccX : T.rcX) : dir < 0 && p.x < T.ccX ? T.lcX : T.ccX;
      // Alone in there it turns back: nobody comes in behind it any more.
      if (a && !dir && a.pickers.has(p.id)) a.mode = "uturn";
      const across = far === T.ccX ? null : this.crossToCentral(p, far, curAisle.aisleId);
      const ret = T.stagingReturnWaypoints(p.index, this.io.x, across ? across[2].z : curAisle.aisleId ? curAisle.cz : p.z);
      if (curAisle.aisleId) ret.unshift({ x: across ? far : this.io.x, z: curAisle.cz, stopIndex: -1 }, ...(across || []));
      p.postReturnPhase = hasMore ? "idle" : "off_shift";
      p.returnWaypoints = ret;
      p.returnStep = 0;
      p.phase = "to_staging";
      p.active = true;
      if (this.callbacks.onPickerWaveComplete) this.callbacks.onPickerWaveComplete(p, { ideal: p.idealDuration, actual: p.actualDuration, cancelled: true });
    }
  }

  // Batch cancel: clear the totes now (each pair back to a rack cell, or to cancelReturnHold if the SKU
  // has no room), reverse the batch in the WMS, then re-queue every line of the batch as a new pending
  // batch for the same wave tracker so the orders can still resolve and the wave can complete.
  cancelPickTrip(p) {
    if (p.held) this.putBack(p); // scanRule "physical": the box in the hand first
    const returns = [];
    const synced = new Set();
    let boxes = 0;
    for (const tote of p.allocator.totes) {
      for (const box of tote.boxes) {
        boxes++;
        this.aboardAdd(box.orderId, -1);
        const cell = this.returnCellFor(box.cell);
        if (!cell) {
          this.hold("cancelReturnHold", { units: 1, orderId: box.orderId, skuKey: box.cell.key, phantom: Boolean(box.phantom), reason: `no rack room for ${box.cell.key} after batch cancel` });
          continue;
        }
        cell.qty++;
        this.trueInventory.levels[cell.loc.level - 1].qty++;
        this.unitFlow.cancelReturnedToRack++;
        if (box.phantom) this.unitFlow.cancelReturnedPhantom++;
        else {
          this.trueInventory.kpi.picked--;
          this.trueInventory.kpi.filled--;
        }
        synced.add(cell.loc);
        returns.push({ cell, taskId: box.taskId });
      }
    }
    p.allocator.reset();
    for (const loc of synced) if (this.callbacks.onStockSync) this.callbacks.onStockSync(loc);
    this.wms.cmdCancelBatch(p, this.supervisor, p.batchId, returns, this.simTime);
    for (let r = p.stopCursor; r < p.orderedStops.length; r++) this.releaseReservation(p.orderedStops[r].cell);

    const item = p.pendingItem;
    const tr = item.tracker;
    if (tr) tr.pickedLines -= boxes;
    const stops = [];
    const pendingKeys = this.pendingReplenishKeys();
    for (const s of p.orderedStops) {
      const key = s.cell.key;
      const cell = this.reserveFace(key);
      if (cell) {
        stops.push(this.makeStop(cell, s.orderId, `${s.taskKey}/r`));
        continue;
      }
      // No face stock left for the re-pick: the line becomes a wave-level short (no rng draw here).
      pick(this.trueInventory, null, { key, pendingReplenishKeys: pendingKeys });
      const retry = planReplenishment(this.trueInventory, key, 1);
      if (retry) this.enqueueReplenishment(retry);
      const grp = this.trueInventory.sku.get(key);
      this.wms.recordWaveShortLine({
        waveId: item.waveId,
        soId: s.orderId,
        skuKey: key,
        cell: grp && grp.face.length ? grp.face[0] : null,
        actor: p,
        supervisor: this.supervisor,
        simTime: this.simTime,
        verbalOnly: false,
        channel: this.orderChannelOf(s.orderId),
      });
      if (tr) tr.shortLines++;
    }
    if (stops.length) this.pendingBatches.unshift({ ...item, stops, tripKey: `${item.tripKey}/r` });
    else if (tr) this.finishWaveTrip(tr);
  }

  // Close out a wave tracker once its last trip is done (unloaded or cancelled with nothing to re-pick).
  finishWaveTrip(tr) {
    tr.pendingTrips--;
    if (tr.pendingTrips > 0) return;
    this.activeWaves.delete(tr.waveId);
    this.completedWaves++;
    this.totalWaveDistance += tr.plannedDistance;
    this.lastWaveDistance = tr.plannedDistance;
    this.lastWaveIdeal = tr.idealTime;
    this.lastWaveActual = tr.actualTime;
    this.lastWaveInfo = {
      waveId: tr.waveId,
      date: tr.date,
      done: tr.pickedLines + tr.shortLines,
      total: tr.totalLines,
      short: tr.shortLines,
      dist: tr.plannedDistance,
      ideal: tr.idealTime,
      actual: tr.actualTime,
    };
  }

  // The next aisle is taken: other aisles of the trip first, and in and out of them on whichever side is shorter from here
  // (routing.js rerouteVisits). Only between aisles (the picker stands in a corridor), a few times a trip, and not for a
  // long way round. False when it keeps its route.
  resequenceNextAisle(p, lockedAisleId, curX) {
    const T = this.traffic, W = p.waypoints, visits = [];
    let last = -1;
    for (let i = p.step; i < W.length; i++) {
      if (W[i].stopIndex < 0) continue;
      const cell = T.classify(W[i].x, W[i].z), v = visits[visits.length - 1];
      if (cell.kind !== "aisle") return false;
      if (v && v.aisleId === cell.aisleId) v.stops.push(W[i]);
      else visits.push({ aisleId: cell.aisleId, side: cell.aisleId[0], z: W[i].z, stops: [W[i]] });
      last = i;
    }
    if (visits.length < 2 || visits[0].aisleId !== lockedAisleId || new Set(visits.map((v) => v.aisleId)).size < visits.length) return false;
    const free = (v) => {
      const a = T.aisles.get(v.aisleId);
      return !(T.closed && T.closed.has(v.aisleId)) && !(a && (a.forklift || a.forkliftWaiters.size || a.pickers.size || a.pickerQueue.length));
    };
    if (!free(visits[1])) return false; // rerouteVisits finds nothing then
    // The way back starts at I/O; what follows it (the way to the table) stays as it is.
    const io = W.findIndex((w, i) => i > last && Math.abs(w.x - this.io.x) < 0.01 && Math.abs(w.z - this.io.z) < 0.01);
    if (io < 0) return false;
    let planned = 0, at = { x: curX, z: p.z };
    for (const w of W.slice(p.step, io + 1)) { planned += Math.hypot(w.x - at.x, w.z - at.z); at = w; }
    const way = rerouteVisits(visits, { x: curX, z: p.z }, { lcX: T.lcX, ccX: T.ccX, rcX: T.rcX }, this.io.z, planned, DETOUR_M, free);
    if (!way) return false;
    const first = Math.min(...way.stops), stops = way.stops.map((k) => p.orderedStops[k]), tasks = p.stopTaskMap && way.stops.map((k) => p.stopTaskMap.get(k));
    stops.forEach((stop, k) => {
      p.orderedStops[first + k] = stop;
      if (tasks) p.stopTaskMap.set(first + k, tasks[k]);
    });
    let k = first;
    for (const w of way.waypoints) if (w.stopIndex >= 0) w.stopIndex = k++;
    p.waypoints = [...W.slice(0, p.step), ...way.waypoints, ...W.slice(io + 1)];
    T.leaveQueue(p.id);
    T.dropClaim(p.id);
    p.resequencedCount++;
    p.routeVersion = (p.routeVersion || 0) + 1;
    this.routeDeviations++;
    return true;
  }

  // After an allowed step: a picker the motion kernel left standing (no move, no turn) because a peer capped
  // its speed records a motion wait naming that peer (TrafficGrid.recordMotionWait); time stays booked as
  // travel, as before, so the wait % KPI keeps its meaning. Otherwise its wait is cleared.
  noteMotionStop(p, m, dt) {
    const stood = Math.hypot(m.nx - p.x, m.nz - p.z) < 1e-4 && -m.heading === p.heading;
    if (stood && m.limiter) {
      this.traffic.recordMotionWait(p.id, p.x, p.z, dt, m.limiter, `yield to ${m.limiter}`);
      p.isBlocked = true;
      p.blockedReason = `yield to ${m.limiter}`;
    } else {
      // An in-aisle reversal (routeStep, push/pull coupling) stands while the body turns and re-grips: named for
      // the wait decomposition; not blocked, so the renderer keeps interpolating the turn; booked as travel.
      p.isBlocked = false;
      p.blockedReason = m.reversing ? "turning in aisle" : "";
    }
  }

  stepPickers(dt) {
    if (this.traffic.packLine) this.stepReservations();
    const nPickers = this.pickerLoopEnd();
    const motionStates = this.traffic.motion.states;
    const peerList = [];
    for (let i = 0; i < nPickers; i++) {
      const a = this.pickers[i];
      if (a.active && a.phase !== "setup" && a.phase !== "break" && a.phase !== "idle" && a.phase !== "off_shift") {
        const st = motionStates.get(a.id);
        let turning = false;
        if (st && st.ux !== undefined) {
          const diff = Math.atan2(st.uz, st.ux) - (st.heading ?? 0);
          turning = Math.abs(Math.atan2(Math.sin(diff), Math.cos(diff))) > 0.25;
        }
        peerList.push(simPeer(a.id, a.x, a.z, a.path, undefined, a.phase === "to_staging" ? 0 : (a.stopCursor > 0 ? 2 : 1),
          turning, false, undefined, undefined));
      }
    }
    // Every forklift is a peer, parked ones included (a stopped vehicle is still in the way).
    for (let i = 0; i < this.forklifts.length; i++) {
      const a = this.forklifts[i];
      peerList.push(simPeer(a.id, a.x, a.z, a.path, a.pathIdx, 2, false, false, undefined, undefined));
    }
    for (let i = 0; i < nPickers; i++) {
      const a = this.pickers[i];
      if (a.phase === "setup" || a.phase === "break" || a.phase === "idle") {
        peerList.push(simPeer(a.id, a.x, a.z, undefined, undefined, undefined, undefined, true, 0, 0));
      }
    }
    for (const w of this.walkingPackers()) peerList.push(w);
    const peers = this.traffic.motion.snapshot(peerList, true);
    const nav = this.traffic.nav;
    if (nav) nav.begin(this.pickers, dt);

    for (let pi = 0; pi < nPickers; pi++) {
      const p = this.pickers[pi];
      p.prevX = p.x;
      p.prevZ = p.z;
      p.prevHeading = p.heading;
      p.prevStride = p.stride;
      this.traffic.motion.state(p.id).trolleyFresh = false; // not moved in this tick yet (renderPose.js)
      if (p.phase === "break") {
        p.breakRemaining -= dt;
        this.timeSplit.breakTime += dt;
        if (p.breakRemaining <= 0) {
          const hasMore = this.pendingBatches.length > 0 ||
            (this.config.autoRelease && !this.stepping && this.waveCursor < this.waves.length);
          p.phase = hasMore ? "idle" : "off_shift";
          p.breakCount++;
          // breakRule "roster": the rests are due on the working day's clock (the first at half an interval plus 260 s a
          // picker, then every interval); the next is the first due after this one began, so a late rest moves no later
          // one and a rest missed altogether is not made up. Otherwise the next is due an interval after this one began.
          if (this.config.breakRule === "roster") {
            const every = this.breakIntervalSec(), first = every / 2 + p.index * 260, began = this.simTime - BREAK_SECONDS;
            p.nextBreakAt = first + (Math.floor((began - first) / every) + 1) * every;
          } else p.nextBreakAt = this.simTime + this.breakIntervalSec() - BREAK_SECONDS;
        }
        continue;
      }
      // breakRule "due": a break that is due starts while there is no work, not with the trip after the lull. Same
      // length; the next one is due an interval after it (above), as for a break taken after a trip.
      if (!p.active && (this.config.breakRule === "due" || this.config.breakRule === "roster") && this.config.humanVariance && (p.phase === "idle" || p.phase === "off_shift") && this.simTime >= p.nextBreakAt && !this.isOut(p.id)) {
        p.phase = "break";
        p.breakRemaining = BREAK_SECONDS;
        continue;
      }
      if (!p.active) continue;

      // Return-to-staging walk (after unload/cancel -> off_shift, idle, or break)
      if (p.phase === "to_staging") {
        if (p.returnStep >= p.returnWaypoints.length) {
          this.traffic.motion.stop(p.id);
          this.traffic.releaseAgent(p.id);
          p.active = false;
          p.isBlocked = false;
          p.blockedReason = "";
          if (p.postReturnPhase === "break") {
            p.phase = "break";
            p.breakRemaining = BREAK_SECONDS;
          } else {
            const hasMore = this.pendingBatches.length > 0 ||
              (this.config.autoRelease && !this.stepping && this.waveCursor < this.waves.length);
            p.phase = hasMore ? "idle" : "off_shift";
          }
          continue;
        }
        // A way round somebody led out south of the tables, where the staging area is: straight there.
        if (this.traffic.southOfTables(p.id) && p.returnWaypoints[p.returnStep].z < this.traffic.stagingZone().laneZ - 1) {
          p.returnWaypoints = this.traffic.stagingReturnWaypoints(p.index, p.x, this.traffic.stagingZone().laneZ);
          p.returnStep = 0;
        }
        const rwp = p.returnWaypoints[p.returnStep];
        const returnSpeed = (this.config.walkSpeedTrolley || WALK_SPEED) * p.walkFactor;
        const m = this.traffic.walk(p.id, p.x, p.z, rwp, peers, dt, returnSpeed, false, p.returnWaypoints, p.returnStep, { load: 1 });
        if (m.yielding) {
          // Making room for somebody (routeStep makeRoom): a named wait, as on the way out.
          const moved = Math.hypot(m.nx - p.x, m.nz - p.z);
          p.x = m.nx; p.z = m.nz; p.heading = -m.heading;
          p.stride += moved; p.walkedDistance += moved;
          p.isBlocked = moved < 1e-5;
          p.blockedReason = this.traffic.waitState.get(p.id).reason;
          this.timeSplit.wait += dt;
          continue;
        }
        const stepRes = this.traffic.tryStepPicker(p.id, p.x, p.z, m.nx, m.nz, p.returnWaypoints, p.returnStep, dt);
        if (!stepRes.allowed) {
          p.heading = -this.traffic.motion.rejectStep(p.id, -p.heading);
          p.isBlocked = true;
          p.blockedReason = stepRes.reason || "waiting";
          this.timeSplit.wait += dt;
          continue;
        }
        this.noteMotionStop(p, m, dt);
        this.timeSplit.travel += dt;
        p.heading = -m.heading;
        const moved = Math.hypot(m.nx - p.x, m.nz - p.z);
        if (moved > 1e-5) {
          p.stride += moved;
          p.walkedDistance += moved;
        }
        p.x = m.nx;
        p.z = m.nz;
        if (m.arrived) {
          p.returnStep++;
        }
        continue;
      }

      p.actualDuration += dt;

      // 0. Wave setup phase at I/O
      if (p.phase === "setup") {
        p.elapsed += dt;
        this.timeSplit.setup += dt;
        this.traffic.ensureStats(p.id).pickTime += dt;
        if (p.elapsed >= p.setupDuration) {
          p.phase = "travel";
          p.elapsed = 0;
        }
        continue;
      }

      // 1. Shelf pick transfer (Search + Touch/Reach + Scan/Confirm)
      if (p.phase === "transfer") {
        this.traffic.holdForPick(p.id, p.x, p.z, dt);
        p.isBlocked = false;
        p.blockedReason = "";
        p.stalledSeconds = 0;
        // Order within one pick: search the bin, then any interruption (re-search, size check),
        // then reach + grab (touch), then scan/confirm; a wrong-scan retry extends the end.
        p.elapsed += dt;
        const c = p.pickComponents;
        const lookEnd = c.search + (c.interruption || 0);
        if (p.elapsed <= c.search) this.timeSplit.search += dt;
        else if (p.elapsed <= lookEnd) this.timeSplit.other += dt;
        else if (p.elapsed <= lookEnd + c.touch + c.scan) this.timeSplit.pick += dt;
        else this.timeSplit.other += dt;

        const stop = p.orderedStops[p.stopCursor];
        if (this.pda !== undefined) { // setting scanRule "physical": the scan decides (scanning.js)
          if (this.scanPick(p, stop)) {
            if (this.config.lineRule === "visit" && !this.furtherUnit(p, p.stopCursor)) p.visitDue = this.simTime - (p.elapsed - p.pickDuration);
            this.nextStop(p);
          }
          continue;
        }
        if (!p.pickedCurrent && p.elapsed >= lookEnd + 0.5 * c.touch) {
          p.pickedCurrent = true;
          if (this.callbacks.onPickerGrab) this.callbacks.onPickerGrab(p, stop);
        }
        if (p.elapsed < p.pickDuration) continue;

        const taskId = p.stopTaskMap ? p.stopTaskMap.get(p.stopCursor) : null;

        // Seeded wrong-item scan retry delay (400 error on handheld); a further unit of a visit has no scan of its own,
        // but still takes its draw, so the picker's stream stays where it is under either line rule.
        const further = this.furtherUnit(p, p.stopCursor);
        if (!p.retryPending && this.config.enabled && p.activeChannel !== DEVICE_TYPES.PAPER_LIST && this.streams.get("pick.wrongScan", p.id)() < (this.config.wrongScanProb || 0) && !further) {
          const scanRes = this.wms.cmdScan(p, { expectedSku: stop.cell.key, forceWrong: true, simTime: this.simTime });
          p.retryPending = true;
          p.pickDuration += scanRes.retryDelay;
          continue;
        }
        p.retryPending = false;
        p.pickedCurrent = false;
        // The visit's first unit ends now as planned (its overshoot of the tick is taken back by the further units).
        if (this.config.lineRule === "visit" && !further) p.visitDue = this.simTime - (p.elapsed - p.pickDuration);

        this.releaseReservation(stop.cell);
        const remDemand = this.demandAhead(stop.cell.key);
        const qtyBeforePick = stop.cell.qty;
        const job = pick(this.trueInventory, stop.cell, {
          key: stop.cell.key,
          knownDemand: remDemand,
          pendingReplenishKeys: this.pendingReplenishKeys(),
        });
        this.restockAfterPick(stop.cell, job, remDemand);

        // Physical vs Information layer realistic exceptions
        // stockRule "enough": the record is the shelf, so no pick goes unrecorded; the draw is still taken (same streams).
        const unrecorded = this.config.enabled && this.streams.get("pick.unrecordedMove", p.id)() < (this.config.stockRule === "enough" ? 0 : this.config.unrecordedMoveProb || 0);
        if (unrecorded) {
          this.unrecordedPick(p, stop, taskId);
        } else {
          this.wms.cmdScan(p, { expectedSku: stop.cell.key, forceWrong: false, simTime: this.simTime });
          this.confirmPick(p, stop, taskId);
        }
        this.slipsAtPick(p, stop, false);

        const box = this.toteBox(p, stop, taskId);
        // If pick() removed nothing (empty cell -> shortage), the box is still placed: that pair is created from
        // nothing (source phantomPickOnEmptyCell).
        if (stop.cell.qty === qtyBeforePick) {
          box.phantom = true;
          this.unitFlow.sources.phantomPickOnEmptyCell++;
        }
        this.nextStop(p);
        continue;
      }

      // 2. Waiting in packing unload queue
      if (p.phase === "queue_unload") {
        const T = this.traffic, qIdx = T.queueIndex("packing", p.id), called = qIdx >= 0 && qIdx < T.packTables.length;
        const drop = called ? T.packingQueueSpot(qIdx) : T.waitingSlot(p.id);
        if (called) T.waitSlots.delete(p.id);
        const end = p.waypoints[p.waypoints.length - 1];
        if (end.x !== drop.x || end.z !== drop.z || end.alongX !== 1) {
          // To the table along the lane in front of it, to a waiting place from the central corridor.
          const between = called && T.rowLane(qIdx) !== null, row = between ? drop.z : this.io.z; // a table of the second row
          const from = { x: p.x, z: p.z, stopIndex: -1 }, corner = { x: T.ccX, z: called ? row : drop.z, stopIndex: -1 };
          const out = p.x > T.ccX + 1 && p.z > this.io.z + 2 ? [{ x: T.ccX, z: p.z, stopIndex: -1 }] : [];
          p.waypoints = [from, ...out, ...(called && !between && p.x > T.ccX + 1.2 && p.z > this.io.z - 1.2 && !out.length ? [] : [corner]),
            ...(called ? [{ x: drop.x - 1.6, z: row, stopIndex: -1 }] : []), { x: drop.x, z: drop.z, stopIndex: -1, alongX: 1, wait: !called }];
          p.step = 1;
          p.routeVersion++;
        }
        if (p.step < p.waypoints.length) {
          const m = T.walk(p.id, p.x, p.z, p.waypoints[p.step], peers, dt, WALK_SPEED * p.walkFactor, false, p.waypoints, p.step, { load: 2 });
          const go = m.yielding ? null : T.tryStepPicker(p.id, p.x, p.z, m.nx, m.nz, p.waypoints, p.step, dt);
          if (go && !go.allowed) {
            p.heading = -T.motion.rejectStep(p.id, -p.heading);
            p.isBlocked = true;
            p.blockedReason = go.reason || "waiting";
            this.timeSplit.wait += dt;
            continue;
          }
          if (go) this.noteMotionStop(p, m, dt);
          else { p.isBlocked = m.travel < 1e-5; p.blockedReason = T.waitState.get(p.id).reason; }
          p.heading = -m.heading;
          p.x = m.nx;
          p.z = m.nz;
          p.stride += m.travel;
          p.walkedDistance += m.travel;
          if (go) this.timeSplit.travel += dt; else this.timeSplit.wait += dt;
          if (m.arrived) p.step++;
          continue;
        }
        this.traffic.motion.stop(p.id);
        if (drop.isActiveSlot) {
          this.traffic.clearWait(p.id);
          p.isBlocked = false;
          p.blockedReason = "";
          p.phase = "unload";
          p.elapsed = 0;
          p.unloadDuration = Math.max(6.0, Math.max(1, p.allocator.orderOrder.length) * (this.config.unloadPerTote || 6.5));
          p.stalledSeconds = 0;
        } else {
          const blocker = (this.traffic.packLine ? this.traffic.tables.keys().next().value : this.traffic.queues.get("packing")?.[0]) || "packing";
          this.traffic.recordWait(p.id, p.x, p.z, dt, blocker, "packing queue");
          p.isBlocked = true;
          p.blockedReason = "packing queue";
          p.stalledSeconds += dt;
        }
        continue;
      }

      // 3. Unload tote-by-tote into Multi-Packer queues + complete batch in WMS
      if (p.phase === "unload") {
        p.heading = -this.traffic.motion.face(p.id, Math.PI / 2, dt); // to the table
        p.isBlocked = false;
        p.blockedReason = "";
        p.stalledSeconds = 0;
        p.elapsed += dt;
        this.timeSplit.other += dt;
        this.traffic.ensureStats(p.id).pickTime += dt;
        const dur = p.unloadDuration || 8.0;
        if (this.traffic.packLine) this.unloadPairs(p); // one pair at a time (packers.js); the loop below then finds none
        if (p.elapsed < dur || this.isOut("WMS") || this.wms.awaitingConfirmations(p, this.simTime)) continue; // complete-batch needs an answer

        const table = this.traffic.packLine ? this.unloadTable(p) : undefined;
        let box;
        while ((box = p.allocator.popNextBoxByOrder())) {
          this.aboardAdd(box.orderId, -1);
          this.enqueuePackingBox(box.orderId, table);
          this.totalUnloadedBoxes++;
          if (this.callbacks.onPickerUnloadBox) this.callbacks.onPickerUnloadBox(p, box.orderId);
        }
        this.wms.cmdCompleteBatch(p, p.batchId, this.simTime);
        this.traffic.releaseAgent(p.id);
        this.trolleysInUse = Math.max(0, this.trolleysInUse - 1);
        this.completedTrips++;
        this.lastProgressTime = this.simTime;
        this.totalIdealTime += p.idealDuration;
        this.totalActualTime += p.actualDuration;

        if (p.tracker) {
          p.tracker.idealTime += p.idealDuration;
          p.tracker.actualTime += p.actualDuration;
          this.finishWaveTrip(p.tracker);
        }

        const needBreak = this.config.humanVariance && this.simTime >= p.nextBreakAt;
        const hasMoreWork = this.pendingBatches.length > 0 ||
          (this.config.autoRelease && !this.stepping && this.waveCursor < this.waves.length);
        p.postReturnPhase = needBreak ? "break" : (hasMoreWork ? "idle" : "off_shift");
        p.returnWaypoints = this.traffic.stagingReturnWaypoints(p.index, p.x, p.z);
        p.returnStep = 0;
        p.phase = "to_staging";
        p.elapsed = 0;
        p.active = true;
        if (this.callbacks.onPickerWaveComplete) this.callbacks.onPickerWaveComplete(p, { ideal: p.idealDuration, actual: p.actualDuration });
        continue;
      }

      // 4. Walking along support graph with TrafficGrid reservations & open-area free movement
      if (p.step >= p.waypoints.length - 2 && p.stopCursor >= p.orderedStops.length) { // back at the central corridor: which table?
        this.traffic.releaseAisleCells(p.id);
        this.traffic.enqueueShared("packing", p.id);
        p.phase = "queue_unload";
        p.elapsed = 0;
        continue;
      }

      let wp = p.waypoints[p.step];
      const curCell = this.traffic.classify(p.x, p.z);
      const baseSpeed = (this.config.walkSpeedTrolley || WALK_SPEED) * p.walkFactor;
      let effectiveSpeed = baseSpeed;

      // Look ahead for a locked or long-dwell aisle: other aisles first if one is free, or ease down early.
      if (curCell.kind === "corridor" && p.step < p.waypoints.length - 1) {
        const wpCell = this.traffic.classify(wp.x, wp.z);
        const nxt = p.waypoints[p.step + 1];
        const nxtCell = nxt ? this.traffic.classify(nxt.x, nxt.z) : null;
        const targetAisleId = wpCell.aisleId || (nxtCell && nxtCell.aisleId) || null;
        if (targetAisleId && !this.traffic.claimed(targetAisleId)) {
          const aisle = this.traffic.aisles.get(targetAisleId);
          const nextPt = wpCell.aisleId ? wp : nxt;
          const entryDir = Math.sign(nextPt.x - p.x);
          let longPickAhead = false;
          if (aisle && aisle.pickers.size > 0 && !aisle.pickers.has(p.id)) {
            for (let oi = 0; oi < nPickers; oi++) {
              const other = this.pickers[oi];
              if (aisle.pickers.has(other.id) && other.phase === "transfer" && (other.pickDuration - other.elapsed) > 15) {
                longPickAhead = true;
                break;
              }
            }
          }
          // A grid with an admission rule of its own (carrier "tote", movement/toteGrid.js) says whether it would wait.
          const locked = this.traffic.refuses ? this.traffic.refuses(p.id, targetAisleId, p.waypoints, p.step) : aisle && (aisle.forklift || aisle.forkliftWaiters.size > 0 ||
            (aisle.pickers.size > 0 && !aisle.pickers.has(p.id) && (aisle.mode === "uturn" || aisle.dir !== entryDir)));
          if (locked || longPickAhead) {
            const curCorrX = this.nearestCorridorX(p.x);
            if (this.config.enabled && !this.dispatchFlags().freezePlan && p.resequencedCount < REROUTES && this.resequenceNextAisle(p, targetAisleId, curCorrX)) {
              wp = p.waypoints[p.step];
            } else if (locked) {
              const mouthDist = Math.hypot(wp.x - p.x, wp.z - p.z);
              if (mouthDist < 2.5) {
                effectiveSpeed = baseSpeed * Math.max(0.70, Math.min(1, mouthDist / 2.5));
              }
            }
          }
        }
      }

      const dx = wp.x - p.x;
      const dz = wp.z - p.z;
      const stSelf = motionStates.get(p.id);
      let selfTurning = false;
      if (stSelf && stSelf.ux !== undefined) {
        const diff = Math.atan2(stSelf.uz, stSelf.ux) - (stSelf.heading ?? 0);
        selfTurning = Math.abs(Math.atan2(Math.sin(diff), Math.cos(diff))) > 0.25;
      }
      const walked = this.traffic.walk(
        p.id, p.x, p.z, wp, peers, dt, effectiveSpeed, false, p.waypoints, p.step,
        { load: p.stopCursor > 0 ? 2 : 1, turning: selfTurning,
          side: nav && wp.stopIndex >= 0 ? p.orderedStops[wp.stopIndex].loc.rackZ - wp.z : undefined }
      );
      const { nx, nz, travel, heading, yielding, stoppedBehind } = walked;
      p.heading = -heading;
      if (yielding) {
        p.x = nx;
        p.z = nz;
        p.stride += travel;
        p.walkedDistance += travel;
        p.isBlocked = travel < 1e-5;
        p.blockedReason = this.traffic.waitState.get(p.id).reason;
        this.timeSplit.wait += dt;
        continue;
      }

      if (stoppedBehind && travel < 0.02) {
        p.heading = -this.traffic.motion.rejectStep(p.id, -p.heading);
        this.traffic.recordWait(p.id, p.x, p.z, dt, stoppedBehind, `queued behind ${stoppedBehind}`);
        p.isBlocked = true;
        p.blockedReason = `queued behind ${stoppedBehind}`;
        p.stalledSeconds += dt;
        this.timeSplit.wait += dt;
        if (p.stalledSeconds > this.maxStall) this.maxStall = p.stalledSeconds;
        continue;
      }

      const stepRes = this.traffic.tryStepPicker(p.id, p.x, p.z, nx, nz, p.waypoints, p.step, dt);
      if (!stepRes.allowed) {
        p.heading = -this.traffic.motion.rejectStep(p.id, -p.heading);
        p.isBlocked = true;
        p.blockedReason = stepRes.reason || "waiting";
        p.stalledSeconds += dt;
        this.timeSplit.wait += dt;
        if (p.stalledSeconds > this.maxStall) this.maxStall = p.stalledSeconds;
        continue;
      }

      this.noteMotionStop(p, walked, dt);
      p.stalledSeconds = 0;
      this.timeSplit.travel += dt;
      const moved = Math.hypot(nx - p.x, nz - p.z);
      if (moved > 1e-5) {
        p.stride += moved;
        p.walkedDistance += moved;
      }
      const prevKind = curCell.kind;
      p.x = nx;
      p.z = nz;
      if (prevKind === "aisle" && stepRes.cell && stepRes.cell.kind !== "aisle" && p.activeChannel !== DEVICE_TYPES.PAPER_LIST && !this.isOut("WMS")) {
        this.wms.flushDelayedConfirmations(p, this.simTime);
      }

      if (walked.arrived) {
        if (wp.stopIndex >= 0) {
          const stop = p.orderedStops[wp.stopIndex];
          if (p.tripLog) p.tripLog.picks.push({ stopIndex: wp.stopIndex, taskKey: stop.taskKey, locId: stop.loc.id, standX: wp.x, standZ: wp.z, cellX: stop.slot.x, cellZ: stop.aisleZ, t: this.simTime });
          // Keyed by picker AND pick task (event draws). D1: interruptions get their own stream in isolated
          // mode; legacy keeps them on the pick stream.
          // A further unit of a visit draws nothing: event-keyed streams, so no other draw moves. It lasts until the
          // visit's planned end, so ticks and the step to the same place do not add up over the units of a row.
          let unit = null;
          if (this.furtherUnit(p, wp.stopIndex)) {
            p.visitDue = (p.visitDue ?? this.simTime) + (this.config.unitSec ?? VISIT_UNIT_SEC) / p.pickFactor;
            unit = Math.max(0, p.visitDue - this.simTime);
          }
          const interruptionRng = unit !== null || this.streams.mode === "legacy" ? null : this.streams.event("pick.interruption", p.id, stop.taskKey);
          const comp = unit !== null ? { search: 0, touch: unit, scan: 0, interruption: 0, total: unit }
            : samplePickComponents(this.streams.event("pick.time", p.id, stop.taskKey), stop.slot.y, this.config, p.pickFactor, interruptionRng);
          p.pickComponents = comp;
          // A grid that charges company in the aisle (toteGrid.js, setting companySec) adds it here.
          p.pickDuration = this.traffic.companyCharge ? comp.total + this.traffic.companyCharge(p.id, unit === null) : comp.total;
          p.phase = "transfer";
          p.elapsed = 0;
          p.pickedCurrent = false;
          p.retryPending = false;
        } else {
          p.step++;
        }
      }
    }
  }
}

module.exports = { PickingMethods, VISIT_UNIT_SEC };
