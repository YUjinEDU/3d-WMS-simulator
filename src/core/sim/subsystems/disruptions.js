// Scheduled disturbances and their recovery (docs/disruptions-ko.md). Methods of WarehouseSim (attachMethods).
// this.disruptions stays undefined until a command schedules one, so a default run executes none of this and its
// state digest is unchanged. An event is in force for the steps after tick `start` up to and including tick `end`.
const { planWaveRoute } = require("../../footwear/routing");
const { CYCLE_COUNT_STATUS } = require("../constants");

const MAX_TICKS = 4 * 3600 * 4; // longest single event: 4 h of 0.25 s ticks
const KINDS = Object.freeze({
  aisle: { target: "aisle" },
  picker: { target: "picker" },
  forklift: { target: "forklift" },
  station: { target: "station" },
  stock: { target: "sku", amount: [1, 36] }, // pairs moved away without a record
  burst: { amount: [1, 5], instant: true }, // waves released at once
  wms: {}, // no answer at all
  lag: { amount: [5, 900] }, // the WMS answers, but each pick confirmation takes effect this many seconds after it was sent
});

const whole = (name, x, min, max) => {
  if (!Number.isInteger(x) || x < min || x > max) throw Error(`${name} 허용 범위 ${min} ~ ${max} (정수)`);
  return x;
};
// The serialisable command value. Unknown fields are refused, so a run file cannot carry one that is ignored.
function normalizeDisruption(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("장애 형식 오류");
  const spec = Object.hasOwn(KINDS, value.kind) ? KINDS[value.kind] : null;
  if (!spec) throw Error("지원하지 않는 장애 종류 " + value.kind);
  const out = { kind: value.kind, start: whole("시작 tick", value.start, 0, 7 * 86400 * 4) };
  if (!spec.instant) out.end = whole("해제 tick", value.end, out.start + 1, out.start + MAX_TICKS);
  if (spec.target) {
    if (typeof value.target !== "string" || !value.target || value.target.length > 60) throw Error("장애 대상을 선택하세요.");
    out.target = value.target;
  }
  if (spec.amount) out.amount = whole("수량", value.amount, ...spec.amount);
  for (const k of Object.keys(value)) if (!Object.hasOwn(out, k)) throw Error("알 수 없는 장애 항목 " + k);
  return out;
}

class DisruptionMethods {
  scheduleDisruption(value) {
    const v = normalizeDisruption(value);
    if (v.start < this.tickCount) throw Error("이미 지난 시점에는 장애를 넣을 수 없습니다.");
    const known = {
      // The row at I/O is the way to packing for every trip and the outer corridors: closing it is another study.
      aisle: () => this.locs.some((l) => this.traffic.aisleIdAt(l.sx, this.T.z(l.aisleY)) === v.target &&
        Math.abs(this.T.z(l.aisleY) - this.io.z) > 1),
      picker: () => this.pickers.slice(0, this.pickerCount).some((p) => p.id === v.target),
      forklift: () => this.forklifts.some((f) => f.id === v.target),
      station: () => this.packStations.slice(0, this.packStationCount).some((s) => s.id === v.target),
      stock: () => this.trueInventory.sku.has(v.target),
    }[v.kind];
    if (known && !known()) throw Error("현재 운영 중인 대상이 아닙니다 · " + v.target);
    const list = this.disruptions ? this.disruptions.list : [];
    if (list.some((e) => e.kind === v.kind && e.target === v.target && e.kind !== "burst" &&
        (e.state === "scheduled" || e.state === "active") && v.start < e.end && e.start < v.end))
      throw Error("같은 대상에 겹치는 장애가 있습니다.");
    if (!this.disruptions) this.disruptions = { list: [], out: new Set(), changed: false };
    const ev = {
      id: "X" + (this.disruptions.list.length + 1), kind: v.kind, target: v.target, amount: v.amount,
      start: v.start, end: v.end, state: "scheduled", // scheduled | active | recovering | recovered | cancelled
      startedAt: null, endedAt: null, recoveredAt: null, // ticks
      affected: 0, // lines handed over, pairs moved, waves released, confirmations delayed: see docs/disruptions-ko.md
      trips: [], // trip keys split off by this event
      held: [], // batches waiting for a closed aisle
      moved: [], // stock: { cell, qty } still away from its cell
      hold: null, // stock: the exceptionHold entry those pairs are in
      cells: [], // stock: every cell touched, counted again on recovery
      waves: [], // burst: wave ids released
      resume: null, // forklift: its trip count when it stopped mid-job
    };
    this.disruptions.list.push(ev);
    return ev;
  }

  // Before the start: withdraw it. In force: end it now, with the same recovery as at the planned end.
  endDisruption(id) {
    const ev = this.disruptions && this.disruptions.list.find((e) => e.id === id);
    if (!ev || (ev.state !== "scheduled" && ev.state !== "active")) throw Error("해제할 수 있는 장애가 아닙니다 · " + id);
    if (ev.state === "scheduled") ev.state = "cancelled";
    else ev.end = this.tickCount;
  }

  isOut(id) {
    return this.disruptions !== undefined && this.disruptions.out.has(id);
  }

  stepDisruptions() {
    const D = this.disruptions, done = this.tickCount - 1; // ticks completed before this one
    // Before the loops: what an ending outage sends in this tick is late if a lag is in force, in whatever order they are listed.
    this.wms.confirmLag = D.list.find((ev) => ev.kind === "lag" && (ev.state === "scheduled" || ev.state === "active") &&
      ev.start <= done && done < ev.end);
    for (const ev of D.list) if (ev.state === "active" && done >= ev.end) this.stopDisruption(ev);
    for (const ev of D.list) if (ev.state === "scheduled" && done >= ev.start) this.startDisruption(ev);
    // An outage also holds what is under way. It lands when the WMS answers again, or later if not yet due.
    if (!this.isOut("WMS")) for (const p of this.pickers) this.wms.landConfirmations(p, this.simTime);
    for (const ev of D.list) {
      if (ev.state !== "recovering") continue;
      if (ev.kind === "stock") this.returnMovedStock(ev);
      if (this.disruptionBacklog(ev) > 0) continue;
      ev.state = "recovered";
      ev.recoveredAt = done;
      this.noteDisruption(ev, "recovered", `${ev.affected}`);
    }
    if (D.out.size) for (const p of this.pickers) this.revisePlan(p);
  }

  noteDisruption(ev, what, detail) {
    this.bus.logEvent({
      simTime: this.simTime, type: "disruption." + what, layer: "physical", entityType: "disruption",
      entityId: ev.id, actorId: this.supervisor.id, detail: `${ev.kind} ${ev.target || ""} ${detail}`.trim(),
    });
  }

  startDisruption(ev) {
    const D = this.disruptions;
    ev.state = "active";
    ev.startedAt = this.tickCount - 1;
    if (ev.kind === "burst") {
      while (ev.waves.length < ev.amount && this.waveCursor < this.waves.length) {
        ev.waves.push(this.waves[this.waveCursor][0]);
        this.releaseNextWave(this.supervisor);
      }
      ev.affected = ev.waves.length;
      ev.state = "recovering";
      ev.endedAt = ev.startedAt;
    } else if (ev.kind === "stock") this.moveStockAway(ev);
    else if (ev.kind !== "lag") {
      D.out.add(ev.kind === "wms" ? "WMS" : ev.target);
      if (ev.kind === "aisle") this.traffic.closed = new Set([...(this.traffic.closed || []), ev.target]);
      if (ev.kind === "station") {
        const job = this.packStations.find((s) => s.id === ev.target).activeJob;
        ev.affected = job ? job.count : 0;
        this.refreshPackStationTypes();
      }
      if (ev.kind === "forklift") {
        const fl = this.forklifts.find((f) => f.id === ev.target);
        if (fl.active && fl.service !== "charge") { ev.resume = fl.tripsDone; ev.affected = 1; }
      }
    }
    this.noteDisruption(ev, "started", ev.kind === "lag" ? `${ev.amount} s` : ev.amount ? `${ev.affected}/${ev.amount}` : "");
  }

  stopDisruption(ev) {
    const D = this.disruptions;
    ev.state = "recovering";
    ev.endedAt = this.tickCount - 1;
    if (ev.kind !== "stock") D.out.delete(ev.kind === "wms" ? "WMS" : ev.target);
    if (ev.kind === "aisle") {
      this.traffic.closed.delete(ev.target);
      if (!this.traffic.closed.size) this.traffic.closed = undefined;
      this.pendingBatches.unshift(...ev.held.splice(0));
    } else if (ev.kind === "station") this.refreshPackStationTypes();
    // The terminals send what they queued. A paper list is still typed in at the end of the trip.
    else if (ev.kind === "wms") for (const p of this.pickers) {
      if (p.activeChannel === p.deviceType) ev.affected += this.wms.flushDelayedConfirmations(p, this.simTime);
    }
    this.noteDisruption(ev, "ended", "");
  }

  // Work this event interrupted that is still open. Recovery is the first tick after the end with none left.
  disruptionBacklog(ev) {
    if (ev.kind === "burst") return ev.waves.filter((id) => this.activeWaves.has(id)).length;
    if (ev.kind === "lag") return this.wms.confirmationsUnderWay((c) => c.lagId === ev.id);
    if (ev.kind === "stock") return ev.moved.reduce((n, m) => n + m.qty, 0) +
      ev.cells.filter((c) => c.count && c.count.status === CYCLE_COUNT_STATUS.PENDING).length;
    if (ev.kind === "forklift") return ev.resume !== null && this.forklifts.find((f) => f.id === ev.target).tripsDone === ev.resume ? 1 : 0;
    const ours = (key) => ev.trips.some((t) => key === t || key.startsWith(t + "/"));
    return ev.held.length + this.pendingBatches.filter((b) => ours(b.tripKey)).length +
      this.pickers.filter((p) => p.active && p.phase !== "to_staging" && p.pendingItem && ours(p.pendingItem.tripKey)).length;
  }

  // Take `stops` out of an issued batch as a batch of its own for the same wave. Cells stay reserved.
  splitBatch(ev, item, stops, held) {
    const part = { ...item, stops, tripKey: `${item.tripKey}/${ev.id}` };
    ev.trips.push(part.tripKey);
    ev.affected += stops.length;
    if (held) ev.held.push(part);
    else this.pendingBatches.unshift(part);
  }

  closureOf(stop) {
    if (!this.traffic.closed) return null;
    const id = this.traffic.aisleIdAt(stop.loc.sx, stop.aisleZ);
    return this.traffic.closed.has(id) ? this.disruptions.list.find((e) => e.state === "active" && e.target === id) : null;
  }

  // At dispatch: the lines in closed aisles wait for the aisle, the rest goes out. Returns null if nothing is left.
  withoutClosedAisles(item) {
    if (!this.traffic.closed) return item;
    const open = item.stops.filter((s) => !this.closureOf(s));
    if (open.length === item.stops.length) return item;
    let trips = open.length ? 1 : 0;
    for (const ev of this.disruptions.list) {
      const stops = item.stops.filter((s) => this.closureOf(s) === ev);
      if (stops.length) { this.splitBatch(ev, item, stops, true); trips++; }
    }
    item.tracker.pendingTrips += trips - 1;
    return open.length ? { ...item, stops: open } : null;
  }

  // A picker already on the way changes plan only in a corridor, where it can turn without backing out of an aisle.
  // Lines in a closed aisle wait for it. A picker called away hands over all its remaining lines, takes what it has
  // picked to packing, and then leaves; that one waits for the central corridor, where the way out starts.
  revisePlan(p) {
    if (!p.active) return;
    const leaving = this.isOut(p.id) ? this.disruptions.list.find((e) => e.state === "active" && e.target === p.id) : null;
    if (leaving && p.phase === "setup") { // still at the start, nothing picked
      this.recallTrip(p, leaving);
      return;
    }
    if (p.phase !== "travel" || p.stopCursor >= p.orderedStops.length) return;
    if (this.traffic.classify(p.x, p.z).kind !== "corridor") return;
    // On foot from a trolley left at an aisle mouth: finish that walk first, unless the closure stops it there.
    const motion = this.traffic.motion.state(p.id);
    if (motion.park && p.blockedReason !== "aisle closed") return;
    const corridorX = this.nearestCorridorX(p.x), central = corridorX === this.traffic.ccX;
    const rest = p.orderedStops.slice(p.stopCursor);
    const go = leaving && central ? leaving : null;
    const why = rest.map((s) => go || this.closureOf(s));
    if (!why.some(Boolean)) return;
    const kept = rest.filter((_, i) => !why[i]);
    const via = central ? [] : this.crossToCentral(p, corridorX);
    if (!via) return; // every way across is closed: wait at the aisle mouth
    const taskOf = new Map(rest.map((s, i) => [s, p.stopTaskMap.get(p.stopCursor + i)]));
    this.wms.cmdDeferTasks(this.supervisor, p.batchId, rest.filter((_, i) => why[i]).map((s) => taskOf.get(s)), this.simTime);
    for (const ev of new Set(why.filter(Boolean))) {
      this.splitBatch(ev, p.pendingItem, rest.filter((_, i) => why[i] === ev), ev.kind === "aisle");
      p.tracker.pendingTrips++;
    }
    if (motion.park) motion.park = null; // the short walk it was about to make is off: it takes its trolley along
    const drop = p.waypoints[p.waypoints.length - 1], io = { x: this.io.x, z: this.io.z, stopIndex: -1 };
    const plan = kept.length ? planWaveRoute(kept, this.supportPoints, this.T, this.io, drop) :
      { orderedStops: [], waypoints: [io, { x: drop.x, z: this.io.z, stopIndex: -1 }, { x: drop.x, z: drop.z, stopIndex: -1 }] };
    const done = p.orderedStops.slice(0, p.stopCursor);
    p.orderedStops = done.concat(plan.orderedStops);
    p.stopTaskMap = new Map([...p.stopTaskMap].filter(([i]) => i < done.length)
      .concat(plan.orderedStops.map((s, i) => [done.length + i, taskOf.get(s)])));
    // The plan starts at I/O on the central corridor. With stops left its first leg runs along that corridor.
    p.waypoints = [{ x: p.x, z: p.z, stopIndex: -1 }, ...via, ...plan.waypoints.slice(kept.length ? 1 : 0)
      .map((w) => ({ x: w.x, z: w.z, stopIndex: w.stopIndex < 0 ? -1 : w.stopIndex + done.length }))];
    p.step = 1;
    p.routeVersion++;
  }

  // The whole batch goes back unpicked: no pair moves and its cells stay reserved.
  recallTrip(p, ev) {
    this.wms.cmdCancelBatch(p, this.supervisor, p.batchId, [], this.simTime);
    this.splitBatch(ev, p.pendingItem, p.orderedStops, false);
    p.allocator.reset();
    this.traffic.releaseAgent(p.id);
    this.trolleysInUse = Math.max(0, this.trolleysInUse - 1);
    p.active = false;
    p.phase = "idle";
    if (this.callbacks.onPickerWaveComplete) this.callbacks.onPickerWaveComplete(p, { ideal: p.idealDuration, actual: p.actualDuration, cancelled: true });
  }

  shiftStock(cell, d) {
    cell.qty += d;
    this.trueInventory.levels[cell.loc.level - 1].qty += d;
    if (this.callbacks.onStockSync) this.callbacks.onStockSync(cell.loc);
  }

  // Pairs that no pick has reserved leave the SKU's faces without a WMS record: the record now overstates them.
  // They are held as exceptionHold, so the unit ledger still counts every pair.
  moveStockAway(ev) {
    for (const cell of this.trueInventory.sku.get(ev.target).face) {
      const qty = Math.min(ev.amount - ev.affected, cell.qty - (this.reserved.get(cell) || 0));
      if (qty <= 0) continue;
      this.shiftStock(cell, -qty);
      ev.affected += qty;
      ev.moved.push({ cell, qty });
      ev.cells.push({ cell, count: null });
    }
    if (!ev.affected) return;
    this.hold("exceptionHold", { units: ev.affected, skuKey: ev.target, reason: `${ev.id} moved without a record` });
    ev.hold = this.holds.exceptionHold[this.holds.exceptionHold.length - 1];
  }

  // On recovery the pairs go back to their cells as room allows, and each touched cell is counted.
  returnMovedStock(ev) {
    for (const m of ev.moved) {
      const inbound = this.incomingReserved.get(m.cell) || 0;
      const qty = Math.min(m.qty, m.cell.max - m.cell.qty - inbound);
      if (qty <= 0) continue;
      this.shiftStock(m.cell, qty);
      m.qty -= qty;
      ev.hold.units -= qty;
    }
    if (ev.hold && !ev.hold.units) {
      this.holds.exceptionHold.splice(this.holds.exceptionHold.indexOf(ev.hold), 1);
      ev.hold = null;
      for (const c of ev.cells) c.count = this.wms.createCycleCount(c.cell, this.simTime);
    }
  }

  // From an outer corridor to the central one through the open aisle row with the shortest way round.
  crossToCentral(p, corridorX) {
    const T = this.traffic, mid = (corridorX + T.ccX) / 2;
    let best = null, cost = Infinity;
    for (const z of T.aisleZs) {
      const id = T.aisleIdAt(mid, z);
      if (!id || (T.closed && T.closed.has(id))) continue;
      const c = Math.abs(z - p.z) + Math.abs(z - this.io.z);
      if (c < cost) { best = z; cost = c; }
    }
    // The motion model walks between two corridor points inside the corridor: a point in the aisle makes it enter.
    return best === null ? null : [corridorX, mid, T.ccX].map((x) => ({ x, z: best, stopIndex: -1 }));
  }
}

module.exports = { DisruptionMethods, normalizeDisruption, KINDS };
