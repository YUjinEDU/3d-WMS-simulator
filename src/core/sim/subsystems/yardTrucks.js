// Packing flow "line": trucks that drive in from the road, back up to their door, are loaded or unloaded there and drive
// out again (yard/site.js knows the ways). One at a time on the move. The state holds what a truck does and since when;
// where it is follows from that. Methods of WarehouseSim, attached to its prototype (subsystems/shared.js attachMethods).
// docs/sim/yard-and-dock.md.
const { buildSite, driveIn, driveOut } = require("../yard/site");
const { BAY_DOOR } = require("../lineLayout");

const PAPERS_SEC = 45, CLOSING_SEC = 45; // s: brakes, papers, leveller; doors, seal, signature (C)
const LATE_AFTER = 120; // s behind the timetable
const BED = { wing11: 9.45, box5: 6.2 }, ROW = 1.12; // m of cargo floor, and of two pallets side by side on it (footwear/assets/trucks.js)
const LEGACY = { called: "docking", in: "docking", docked: "docking", closing: "departing", leaving: "departing", out: "departing" };

// Place i of a truck: x from the wall into it, z from the middle of the door. The first stands at the nose.
function slotOf(kind, i) {
  return { x: 0.15 + BED[kind] - (Math.floor(i / 2) + 0.5) * ROW + 0.06, z: ((i % 2) - 0.5) * ROW, capacity: Math.floor(BED[kind] / ROW) * 2 };
}

// Seconds of each drive: a pure function of the site, worked out once.
const drives = new Map();
function driveSeconds(bounds, doorZs, kind, door, out) {
  const key = [bounds.east, bounds.south, ...doorZs, kind, door, out].join("|");
  let sec = drives.get(key);
  if (sec === undefined) drives.set(key, sec = (out ? driveOut : driveIn)(buildSite(bounds, doorZs), kind, door).seconds);
  return sec;
}

class YardTruckMethods {
  setupYardTrucks() {
    const ob = this.outbound;
    for (const [bay, kind] of [["B", "wing11"], ["C", "box5"]]) {
      const tr = ob["bay" + bay].truck;
      tr.kind = kind;
      tr.door = BAY_DOOR[bay];
      this.truckPhase(tr, "away");
      tr.onBoard = 0;
      tr.early = false;
    }
    ob.bayC.nextPickupAt = ob.bayA.nextPickupAt; // the parcel carrier's timetable, at door C
    ob.bayC.pickupInterval = ob.bayA.pickupInterval;
    for (const bay of ["B", "C"]) this.planPickup(bay);
    this.parkInbound();
  }

  parkInbound() {
    const tr = this.inboundTruck;
    tr.kind = "container";
    tr.door = 0;
    this.truckPhase(tr, "away");
  }

  truckPhase(tr, phase, sec = 0) {
    tr.phase = phase;
    tr.phaseAt = this.simTime;
    tr.phaseSec = sec;
    if (LEGACY[phase]) tr.state = LEGACY[phase];
  }

  phaseOver(tr) { return this.simTime - tr.phaseAt >= tr.phaseSec; }

  // When the next truck really comes: 80% within two minutes of the timetable, 10% earlier, 10% later (shares: Carlan 2022, A;
  // minutes: C). One draw per scheduled pickup, whatever else happens.
  planPickup(bay) {
    const b = this.outbound["bay" + bay], tr = b.truck, r = this.streams.get("yard.arrival", `${bay}@${b.nextPickupAt}`), u = r(), v = r();
    const off = !this.config.enabled ? 0 : u < 0.1 ? -120 - 180 * v : u < 0.9 ? -120 + 240 * v : 120 + 480 * v;
    tr.dueAt = Math.max(0, b.nextPickupAt + off);
    tr.late = off > LATE_AFTER;
  }

  nextPickup(bay) {
    const b = this.outbound["bay" + bay];
    b.nextPickupAt += b.pickupInterval * Math.max(1, Math.floor((this.simTime - b.nextPickupAt) / b.pickupInterval) + 1);
    this.planPickup(bay);
  }

  // Anything packed for a door that is not on a truck yet?
  waitingFor(bay) {
    const channel = bay === "B" ? "b2b" : "ecom", line = this.line;
    return this.closedFor(bay) > 0 || line.places.some((p) => p.channel === channel && p.container && p.container.cartons.length) ||
      line.belt.items.some((o) => o.carton.channel === channel);
  }

  // The yard belongs to one truck at a time, in the order of asking.
  stepYard() {
    const yard = this.line.yard;
    if (yard.busy && this.simTime < yard.until) return;
    yard.busy = null;
    if (!yard.queue.length) return;
    const id = yard.queue.shift(), tr = [this.inboundTruck, this.outbound.bayB.truck, this.outbound.bayC.truck].find((t) => t.id === id);
    const out = tr.phase === "leaving", sec = driveSeconds(this.bounds, this.doorZs, tr.kind, tr.door, out);
    this.truckPhase(tr, out ? "out" : "in", sec);
    yard.busy = id;
    yard.until = this.simTime + sec;
    this.line.stats.manoeuvres++;
    if (tr === this.inboundTruck) return;
    const bay = tr.door === BAY_DOOR.B ? "B" : "C";
    if (out) this.shipLoad(tr, bay);
    else {
      if (this.simTime >= tr.dueAt) tr.early = false; // it was called early, but the scheduled hour has come meanwhile
      if (!tr.early) this.closeParts(bay); // part loads go at the cut-off only
    }
  }

  stepYardTrucks() {
    this.stepYard();
    for (const bay of ["B", "C"]) {
      const b = this.outbound["bay" + bay], tr = b.truck;
      if (tr.phase === "away") {
        const full = this.line.lanes[bay].every((s) => s.container);
        if (this.simTime < tr.dueAt && !full) continue;
        if (!this.waitingFor(bay)) { this.nextPickup(bay); continue; } // nothing for it: it does not come
        tr.trip++;
        tr.elapsed = 0;
        tr.load = { truckId: tr.id, trip: tr.trip, containers: [], enteredAt: null };
        tr.onBoard = 0;
        if (bay === "B") tr.loadedThisTrip = 0;
        tr.early = this.simTime < tr.dueAt; // the lanes are full: an extra truck, the scheduled one still comes
        if (tr.early) tr.late = false;
        this.truckPhase(tr, "called");
        this.line.yard.queue.push(tr.id);
      } else if (tr.phase === "in" && this.phaseOver(tr)) {
        this.truckPhase(tr, "docked", PAPERS_SEC);
        tr.x = this.bounds.east + 3.2;
      } else if (tr.phase === "docked" && this.phaseOver(tr)) {
        this.truckPhase(tr, "work");
        tr.state = "loading";
      } else if (tr.phase === "work") {
        const busy = this.line.workers.some((w) => w.job === "load" && w.bay === bay);
        if (!busy && (tr.load.containers.length >= slotOf(tr.kind, 0).capacity || !this.closedFor(bay))) this.truckPhase(tr, "closing", CLOSING_SEC);
      } else if (tr.phase === "closing" && this.phaseOver(tr)) {
        this.truckPhase(tr, "leaving");
        this.line.yard.queue.push(tr.id);
      } else if (tr.phase === "out" && this.phaseOver(tr)) {
        this.truckPhase(tr, "away");
        tr.state = "away";
        tr.x = this.bounds.east + 16;
        tr.onBoard = 0;
        if (tr.early) tr.early = false;
        else this.nextPickup(bay);
      }
    }
  }

  // The container for door A. It is called when stock is ordered (startInboundTruck); unloading is that of inbound.js.
  stepInboundTruck() {
    const tr = this.inboundTruck;
    if (tr.phase === "away") {
      if (tr.state !== "docking") return;
      // Notice until it stands at the gate: up to 2 min, 5 min more when it is late (C).
      this.truckPhase(tr, "called", 120 * this.streams.get("yard.arrival", tr.poId)() + (tr.late ? 300 : 0));
    } else if (tr.phase === "called" && this.phaseOver(tr)) {
      if (!this.line.yard.queue.includes(tr.id)) this.line.yard.queue.push(tr.id);
    } else if (tr.phase === "in" && this.phaseOver(tr)) {
      this.truckPhase(tr, "docked", PAPERS_SEC);
      tr.x = this.bounds.east + 3.2;
    } else if (tr.phase === "docked" && this.phaseOver(tr)) {
      this.truckPhase(tr, "work");
      tr.state = "unloading";
      tr.unloadTimer = 0;
    } else if (tr.phase === "work" && !tr.pendingPallets.length) this.truckPhase(tr, "closing", CLOSING_SEC);
    else if (tr.phase === "closing" && this.phaseOver(tr)) {
      this.truckPhase(tr, "leaving");
      this.line.yard.queue.push(tr.id);
    } else if (tr.phase === "out" && this.phaseOver(tr)) {
      this.truckPhase(tr, "away");
      tr.state = "away";
      tr.urgentFace = false;
      tr.x = this.bounds.east + 16;
    }
  }
}

module.exports = { YardTruckMethods, slotOf, driveSeconds };
