// Outbound: sortation to Shipping Bays A/B/C, cages and pallets, pallet wrap, carrier trucks (call, dock, load, depart).
// Methods of WarehouseSim, moved verbatim from WarehouseSim.js (roadmap step 5.5) and attached to its prototype there
// (subsystems/shared.js attachMethods). They run with `this` = the simulator; this class is never instantiated.
const { SO_STATUS } = require("../constants");
const { sampleTriangular } = require("../parameters");
const { drivePath, driveDock } = require("../movement/vehicles");

const TRAILER_PALLET_SLOTS = 26; // 53 ft dry van, single-stacked 48x40 pallets (standard floor count)
const CARTONS_PER_PALLET = 8; // 2 layers x 4 shipping cartons per B2B store pallet
const CAGE_LOAD_SEC = 12.0, LOT_LOAD_SEC = 10.0; // one cage onto truck A, the lot onto truck C
// Handled flow: somebody walks to it from beside the door, pushes it in and walks back, 28 m in all (packingView.js trip).
// The lot at Bay C is closed when that person takes hold of it, and its place is free a little later.
const PUSH_TRIP_SEC = 28, LOT_GRIP_SEC = 6, LOT_CLEAR_SEC = 9;
// Handled flow: floor spots of the pallets at Bay B, the lane the pallet jack uses north of them, and where it parks.
const PALLET_SPOTS = 3, PALLET_STEP = 1.7, JACK_LANE = -2.6, JACK_HOME_X = -1.6, JACK_TURN = 1.9;
const CAGE_ORDER = [1, 2, 3, 0]; // slot 0 is on the pedestrian lane: last
const JACK_SPEED = 1.3, JACK_LIFT_SEC = 3; // m/s; s to go under a pallet and raise it (C)
const CARRIER_BY_BAY = { A: "PARCEL-CARRIER-A", B: "STORE-CARRIER-B", C: "LTL-OVERFLOW-C" };

// The carrier at a door. In the flow "line" the parcel carrier stands at door C, and there is no overflow lot.
const carrierAt = (sim, bay) => CARRIER_BY_BAY[sim.line && bay === "C" ? "A" : bay];

// Which end of the pallet jack leads: +1 the body, -1 the forks. Forks first into a pallet and into the trailer, body
// first out again, so it reverses instead of turning round on the spot.
function jackLead(sh) {
  const leg = sh.path ? Math.min(sh.pathIdx, sh.path.length - 1) : 0;
  if (sh.phase === "fetch") return leg === 2 ? -1 : 1;
  if (sh.phase === "move") return leg === 0 ? 1 : -1;
  return sh.phase === "load" ? -1 : 1;
}

class OutboundMethods {
  // Build + stretch-wrap time for a pallet filled to `fill` (0-1). Full pallets centre on
  // palletWrapTime; a partial pallet at cut-off wraps a shorter stack, but turntable setup,
  // film tie-on and labelling stay, so it never drops below half (scaling inferred, C).
  sampleWrapTime(fill) {
    const w = this.config.palletWrapTime * Math.max(0.5, Math.min(1, fill));
    return sampleTriangular(this.streams.get("outbound.wrap", "B"), 0.5 * w, w, 1.5 * w); // D2: one stream, both callers
  }

  newContainer(kind) {
    return { id: `${kind}-${++this.handlingSeq}`, kind, cartons: [], enteredAt: null,
      slot: undefined, wrapSec: undefined }; // handled flow: its floor spot, and how long its film takes
  }

  // Handled flow: every cage and pallet keeps one floor spot from its first carton until it is moved to the truck.
  freeSlot(kind) {
    const { bayA, bayB } = this.outbound, cage = kind === "CAGE";
    const standing = cage ? [bayA.openCage, ...bayA.readyCages] : [bayB.openPallet, bayB.wrapPallet, ...bayB.readyPallets];
    const spots = cage ? CAGE_ORDER : Array.from({ length: PALLET_SPOTS }, (_, i) => i);
    const slot = spots.find((i) => !standing.some((c) => c && c.slot === i));
    if (slot === undefined) throw Error(`no floor spot left for a ${kind}`);
    return slot;
  }

  // Where a container stands in its bay ({x, z}); for one without a carton yet, the spot it will take.
  floorSpot(container) {
    const a = this.anchors;
    if (container.kind === "LOT") return { x: a.bayBPalletBuild.x, z: a.dockC.z - 0.8 };
    const slot = container.slot === undefined ? this.freeSlot(container.kind) : container.slot;
    if (container.kind === "CAGE") return a.bayACageSlots[slot];
    return { x: a.bayBPalletBuild.x - slot * PALLET_STEP, z: a.bayBPalletBuild.z };
  }

  // No floor for another closed pallet. Handled flow: a pallet in the film stands there like a wrapped one, and a full
  // one takes nothing more while it waits for its film.
  bayBFull() {
    const b = this.outbound.bayB;
    if (this.traffic.packLine && b.cartonsOnPallet >= CARTONS_PER_PALLET) return true;
    return b.wrappedPalletsReady + (b.wrapPallet ? 1 : 0) >= 2;
  }

  // Put a carton into an open container (the container's stage entry time is its first carton).
  addCarton(container, carton) {
    if (!container.cartons.length) {
      container.enteredAt = this.simTime;
      if (this.traffic.packLine && container.kind !== "LOT") container.slot = this.freeSlot(container.kind);
    }
    container.cartons.push(carton);
  }

  // Put a full container on the truck at the dock; the load is created when the truck is called.
  loadOnTruck(tr, container) {
    if (!tr.load) throw Error(`truck ${tr.id} loading without a load record`);
    if (!tr.load.containers.length) tr.load.enteredAt = this.simTime;
    tr.load.containers.push(container);
  }

  sortToOutbound(carton) {
    const ob = this.outbound;
    const cageCap = this.config.parcelCageCapacity;

    if (carton.channel === "ecom") {
      // Bay A: Parcel roll cages (overflow to Bay C when >=2 full cages already staged)
      if (ob.bayA.cagesReady >= 2) {
        this.overflowToBayC(carton);
        return;
      }
      if (ob.bayA.truck.state === "departing") ob.rolledOverCartons++;
      ob.bayA.cartonsTotal++;
      this.addCarton(ob.bayA.openCage, carton);
      if (ob.bayA.parcelsInCage >= cageCap) {
        ob.bayA.openCage.enteredAt = this.simTime; // stage entry time of the ready cage
        ob.bayA.readyCages.push(ob.bayA.openCage);
        ob.bayA.openCage = this.newContainer("CAGE");
      }
    } else {
      // Bay B: B2B store cartons -> pallet build (overflow to Bay C when >=2 wrapped pallets waiting)
      if (this.bayBFull()) {
        this.overflowToBayC(carton);
        return;
      }
      if (ob.bayB.truck.state === "departing") ob.rolledOverCartons++;
      ob.bayB.cartonsTotal++;
      this.addCarton(ob.bayB.openPallet, carton);
      if (ob.bayB.cartonsOnPallet >= CARTONS_PER_PALLET && !ob.bayB.wrapping && !this.traffic.packLine) {
        ob.bayB.wrapping = true;
        ob.bayB.wrapTimer = this.sampleWrapTime(1);
      }
    }
  }

  overflowToBayC(carton) {
    const c = this.outbound.bayC;
    c.cartonsTotal++;
    this.addCarton(c.lot, carton);
  }

  // Outbound carrier truck lifecycle shared by Bays A/B/C: away -> docking -> loading -> departing -> away.
  callTruck(tr) {
    tr.state = "docking";
    tr.elapsed = 0;
    tr.x = this.bounds.east + 15;
    tr.late = this.config.enabled && this.streams.get("outbound.truckLate", tr.id)() < 0.15;
    tr.trip = (tr.trip || 0) + 1;
    tr.load = { truckId: tr.id, trip: tr.trip, containers: [], enteredAt: null };
  }

  dockTruck(tr, dockX, dt) {
    tr.elapsed += dt;
    if (driveDock(this.traffic, tr, dockX, 2.4, dt)) { tr.state = "loading"; tr.elapsed = 0; }
  }

  releaseTruck(bay) {
    bay.truck.state = "departing";
    bay.truck.elapsed = 0;
    // Carrier cut-offs run on a fixed schedule. An early departure (full cage, wrapped pallet) keeps the
    // next cut-off; one at or after it moves to the next scheduled cut-off after now. (Pushing it one
    // interval per departure ran it hours ahead, so a partial cage/pallet waited until it filled.)
    if (this.simTime >= bay.nextPickupAt) {
      bay.nextPickupAt += bay.pickupInterval * (Math.floor((this.simTime - bay.nextPickupAt) / bay.pickupInterval) + 1);
    }
  }

  departTruck(tr, exitX, speed, dt) {
    tr.elapsed += dt;
    if (driveDock(this.traffic, tr, exitX, speed, dt)) {
      tr.state = "away";
      this.shipLoad(tr, tr === this.outbound.bayA.truck ? "A" : tr === this.outbound.bayB.truck ? "B" : "C");
    }
  }

  // Everything on the load has left the building: it becomes this trip's shipped manifest.
  shipLoad(tr, bay) {
    if (tr.load) {
      this.outbound.manifests.push({ truckId: tr.id, bay, trip: tr.load.trip, departedAt: this.simTime, containers: tr.load.containers });
      // An order ships when its last carton has left the building and it is PACKED (all cartonised).
      const leaving = new Set();
      for (const c of tr.load.containers) {
        for (const ctn of c.cartons) {
          const open = this.orderCartonsOpen.get(ctn.orderId) - 1;
          if (open > 0) this.orderCartonsOpen.set(ctn.orderId, open);
          else this.orderCartonsOpen.delete(ctn.orderId);
          leaving.add(ctn.orderId);
        }
      }
      const shipNow = [...leaving].filter((oid) => !this.orderCartonsOpen.has(oid) &&
        this.wms.salesOrders.get(oid)?.status === SO_STATUS.PACKED);
      if (shipNow.length) this.wms.cmdShipFulfill(this.shipper, { orderIds: shipNow, carrier: carrierAt(this, bay), simTime: this.simTime });
      tr.load = null;
    }
    this.outbound.trucksDeparted++;
    if (!tr.late) this.outbound.onTimeDepartures++;
  }

  // Handled flow, Bay B: a full pallet (or a part-full one at the cut-off) is closed and gets its film where it stands;
  // the next cartons go onto a new one beside it.
  // A truck takes one part-full pallet: what is packed after that waits for the next one, or the truck would never leave.
  closePallet(bay, due) {
    const taken = bay.truck.load ? [bay.shuttle.load, ...bay.truck.load.containers] : [];
    const cutOff = due && bay.cartonsOnPallet > 0 && !bay.readyPallets.length && !taken.some((c) => c && c.cartons.length < CARTONS_PER_PALLET);
    if (bay.wrapping || !(bay.cartonsOnPallet >= CARTONS_PER_PALLET || cutOff)) return;
    bay.wrapPallet = bay.openPallet;
    bay.openPallet = this.newContainer("PALLET");
    bay.wrapping = true;
    bay.wrapTimer = bay.wrapPallet.wrapSec = this.sampleWrapTime(bay.wrapPallet.cartons.length / CARTONS_PER_PALLET);
  }

  // Handled flow: the pallet jack drives to the pallet, takes it, drives round the others to the dock, sets it down in
  // the trailer and fetches the next one or parks. Returns false when there is nothing left to load.
  stepJack(bay, tr, dt) {
    const sh = bay.shuttle, dock = this.anchors.dockB, home = this.jackHome(), lane = home.z;
    const reverse = (lead) => { // the other end leads from here on
      if (jackLead(sh) === lead) return;
      const s = this.traffic.motion.state(sh.id);
      this.traffic.motion.stop(sh.id);
      if (s.heading != null) s.heading -= Math.PI * Math.sign(s.heading || 1);
      sh.heading += Math.PI;
    };
    const go = (phase, path) => {
      const lead = jackLead(sh);
      sh.active = true; sh.phase = phase; sh.path = path; sh.pathIdx = 0; sh.elapsed = 0;
      reverse(lead);
    };
    const more = () => bay.readyPallets.length > 0 && tr.load.containers.length < TRAILER_PALLET_SLOTS;
    const fetch = () => { const at = this.floorSpot(bay.readyPallets[0]); go("fetch", [{ x: sh.x, z: lane }, { x: at.x, z: lane }, { x: at.x, z: at.z }]); };
    if (!sh.active) {
      if (!more()) return false;
      if (sh.path === undefined) { // the first trip of the run starts where it parks
        Object.assign(sh, home);
        this.traffic.motion.state(sh.id).heading = Math.PI;
      }
      fetch();
      return true;
    }
    sh.elapsed += dt;
    if (sh.phase === "fetch" || sh.phase === "move" || sh.phase === "return") {
      if (sh.pathIdx < sh.path.length) {
        const lead = jackLead(sh);
        const arrived = drivePath(this.traffic, sh, JACK_SPEED, dt, this.traffic.motion.snapshot(this.walkingPackers(), true));
        reverse(lead);
        const { heading } = this.traffic.motion.state(sh.id);
        if (heading != null) sh.heading = -heading - Math.PI / 2; // jack mesh faces -Z
        if (!arrived) return true;
        sh.elapsed = 0;
      }
      if (sh.phase === "return") { sh.active = false; sh.phase = "idle"; }
      else if (sh.phase === "move") { sh.phase = "load"; }
      else if (sh.elapsed >= JACK_LIFT_SEC) {
        sh.load = bay.readyPallets.shift();
        sh.load.enteredAt = this.simTime;
        go("move", [{ x: sh.x, z: lane }, { x: dock.x - JACK_TURN, z: lane }, { x: dock.x - JACK_TURN, z: dock.z }, dock]); // straight into the door
      }
    } else if (sh.elapsed >= this.jackLoadSec()) {
      bay.palletsLoaded++;
      this.packing.palletsShipped++;
      tr.loadedThisTrip++;
      this.loadOnTruck(tr, sh.load);
      sh.load = null;
      if (more()) fetch();
      else go("return", [{ x: sh.x, z: lane }, home]);
    }
    return true;
  }

  // Where the pallet jack parks, as it comes to rest after a return: body to the west.
  jackHome() { return { x: this.bounds.east + JACK_HOME_X, z: this.anchors.dockB.z + JACK_LANE, heading: -1.5 * Math.PI }; }

  cageLoadSec() { return this.traffic.packLine ? PUSH_TRIP_SEC : CAGE_LOAD_SEC; }

  lotLoadSec() { return this.traffic.packLine ? PUSH_TRIP_SEC : LOT_LOAD_SEC; }

  lotMoving() {
    const tr = this.outbound.bayC.truck;
    return tr.state === "loading" && tr.elapsed >= LOT_GRIP_SEC && tr.elapsed < LOT_CLEAR_SEC;
  }

  jackLoadSec() { return this.config.trailerLoadTime / TRAILER_PALLET_SLOTS; }

  stepOutbound(dt) {
    if (this.line) { this.stepDock(dt); this.stepYardTrucks(); return; }
    const ob = this.outbound, handled = this.traffic.packLine !== undefined;
    const dockX = this.bounds.east + 3.2;

    // --- Bay A: Parcel Carrier Roll-Cage Truck ---
    {
      const bay = ob.bayA;
      const tr = bay.truck;
      const hasCargo = bay.cagesReady > 0 || bay.parcelsInCage > 0;
      const due = this.simTime >= bay.nextPickupAt;
      if (tr.state === "away" && (bay.cagesReady >= 1 || (due && hasCargo)) && this.inboundTruck.state === "away") {
        this.callTruck(tr);
        tr.loadingCount = 0;
      } else if (tr.state === "docking") {
        this.dockTruck(tr, dockX, dt);
      } else if (tr.state === "loading") {
        tr.x = dockX;
        // Handled flow: a part-full cage is closed before it is moved, so nothing is put into a cage on the way.
        if (handled && !bay.readyCages.length && due && bay.parcelsInCage > 0) {
          bay.readyCages.push(bay.openCage);
          bay.openCage = this.newContainer("CAGE");
          tr.elapsed = 0;
        }
        tr.elapsed += dt;
        if (tr.elapsed >= this.cageLoadSec()) {
          tr.elapsed = 0;
          let cage = null;
          if (bay.readyCages.length) {
            cage = bay.readyCages.shift();
          } else if (due && bay.parcelsInCage > 0) {
            // Partial cage departs at cut-off
            cage = bay.openCage;
            bay.openCage = this.newContainer("CAGE");
          }
          if (cage) {
            bay.cagesLoaded++;
            tr.loadingCount++;
            this.loadOnTruck(tr, cage);
          }
          if (!bay.readyCages.length && (!due || bay.parcelsInCage === 0)) {
            this.releaseTruck(bay);
          }
        }
      } else if (tr.state === "departing") {
        this.departTruck(tr, dockX + 16, 16/10, dt);
      }
    }

    // --- Bay B: B2B Store Delivery Pallet Wrap, Shuttle Load & Trailer Departure ---
    {
      const bay = ob.bayB;
      const tr = bay.truck;
      const sh = bay.shuttle;
      const due = this.simTime >= bay.nextPickupAt;

      // Wrap full pallet (or partial pallet at carrier cut-off)
      if (handled) this.closePallet(bay, due);
      else if (!bay.wrapping && due && bay.cartonsOnPallet > 0 && bay.wrappedPalletsReady === 0) {
        bay.wrapping = true;
        bay.wrapTimer = this.sampleWrapTime(bay.cartonsOnPallet / CARTONS_PER_PALLET);
      }
      if (bay.wrapping) {
        bay.wrapTimer -= dt;
        if (bay.wrapTimer <= 0) {
          bay.wrapping = false;
          const wrapped = bay.wrapPallet || bay.openPallet;
          wrapped.enteredAt = this.simTime; // stage entry time of the wrapped pallet
          bay.readyPallets.push(wrapped);
          if (bay.wrapPallet) bay.wrapPallet = undefined;
          else bay.openPallet = this.newContainer("PALLET");
          this.packing.supplies.pallets = Math.max(0, this.packing.supplies.pallets - 1);
          this.packing.supplies.filmRolls = Math.max(0, +(this.packing.supplies.filmRolls - 0.15).toFixed(2));
        }
      }

      if (tr.state === "away" && bay.wrappedPalletsReady > 0) {
        this.callTruck(tr);
        tr.loadedThisTrip = 0;
      } else if (tr.state === "docking") {
        this.dockTruck(tr, dockX, dt);
      } else if (tr.state === "loading") {
        tr.x = dockX;
        if (handled) {
          if (!this.stepJack(bay, tr, dt)) {
            tr.elapsed += dt;
            if (tr.elapsed >= 2.0) this.releaseTruck(bay);
          }
        } else if (!sh.active && bay.readyPallets.length) {
          sh.active = true;
          sh.phase = "move";
          sh.path = [{x:sh.x, z:this.anchors.dockB.z}, this.anchors.dockB];
          sh.pathIdx = 0;
          sh.elapsed = 0;
          sh.load = bay.readyPallets.shift();
          sh.load.enteredAt = this.simTime;
        } else if (sh.active) {
          sh.elapsed += dt;
          const build = this.anchors.bayBPalletBuild;
          if (sh.phase === "move" || sh.phase === "return") {
            const arrived = drivePath(this.traffic, sh, JACK_SPEED, dt, []);
            sh.heading -= Math.PI/2; // jack mesh faces -Z
            if (arrived) {
              sh.active = sh.phase === "move";
              sh.phase = sh.active ? "load" : "idle";
              sh.elapsed = 0;
            }
          } else if (sh.phase === "load") {
            if (sh.elapsed >= this.jackLoadSec()) {
              bay.palletsLoaded++;
              this.packing.palletsShipped++;
              tr.loadedThisTrip++;
              if (sh.load) this.loadOnTruck(tr, sh.load);
              sh.load = null;
              sh.phase = "return";
              sh.path = [{x:build.x, z:sh.z}, build];
              sh.pathIdx = 0;
            }
          }
        } else {
          // No more ready pallets -> trailer departs from Bay B!
          tr.elapsed += dt;
          if (tr.elapsed >= 2.0) {
            this.releaseTruck(bay);
          }
        }
      } else if (tr.state === "departing") {
        this.departTruck(tr, dockX + 18, 18/12, dt);
      }
    }

    // --- Bay C: Overflow / LTL Carrier ---
    {
      const bay = ob.bayC;
      const tr = bay.truck;
      if (tr.state === "away" && bay.itemsWaiting > 0 && (this.simTime >= bay.nextPickupAt || bay.itemsWaiting >= 8)) {
        this.callTruck(tr);
      } else if (tr.state === "docking") {
        this.dockTruck(tr, dockX, dt);
      } else if (tr.state === "loading") {
        tr.x = dockX;
        tr.elapsed += dt;
        // Handled flow: the lot is closed before it is moved; cartons that arrive after that wait for the next truck.
        if (handled ? !tr.load.containers.length && tr.elapsed >= LOT_GRIP_SEC : tr.elapsed >= this.lotLoadSec()) {
          const lot = bay.lot;
          bay.lot = this.newContainer("LOT");
          if (lot.cartons.length) this.loadOnTruck(tr, lot);
        }
        if (tr.elapsed >= this.lotLoadSec()) {
          bay.loadsShipped++;
          this.releaseTruck(bay);
        }
      } else if (tr.state === "departing") {
        this.departTruck(tr, dockX + 16, 16/10, dt);
      }
    }
  }
}

module.exports = { OutboundMethods, CARRIER_BY_BAY, carrierAt, jackLead, CARTONS_PER_PALLET };
