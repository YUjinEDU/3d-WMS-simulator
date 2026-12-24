// Outbound: sortation to Shipping Bays A/B/C, cages and pallets, pallet wrap, carrier trucks (call, dock, load, depart).
// Methods of WarehouseSim, moved verbatim from WarehouseSim.js (roadmap step 5.5) and attached to its prototype there
// (subsystems/shared.js attachMethods). They run with `this` = the simulator; this class is never instantiated.
const { SO_STATUS } = require("../constants");
const { sampleTriangular } = require("../parameters");
const { drivePath, driveDock } = require("../movement/vehicles");

const TRAILER_PALLET_SLOTS = 26; // 53 ft dry van, single-stacked 48x40 pallets (standard floor count)
const CARTONS_PER_PALLET = 8; // 2 layers x 4 shipping cartons per B2B store pallet
const CARRIER_BY_BAY = { A: "PARCEL-CARRIER-A", B: "STORE-CARRIER-B", C: "LTL-OVERFLOW-C" };

class OutboundMethods {
  // Build + stretch-wrap time for a pallet filled to `fill` (0-1). Full pallets centre on
  // palletWrapTime; a partial pallet at cut-off wraps a shorter stack, but turntable setup,
  // film tie-on and labelling stay, so it never drops below half (scaling inferred, C).
  sampleWrapTime(fill) {
    const w = this.config.palletWrapTime * Math.max(0.5, Math.min(1, fill));
    return sampleTriangular(this.streams.get("outbound.wrap", "B"), 0.5 * w, w, 1.5 * w); // D2: one stream, both callers
  }

  newContainer(kind) {
    return { id: `${kind}-${++this.handlingSeq}`, kind, cartons: [], enteredAt: null };
  }

  // Put a carton into an open container (the container's stage entry time is its first carton).
  addCarton(container, carton) {
    if (!container.cartons.length) container.enteredAt = this.simTime;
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
      if (ob.bayB.wrappedPalletsReady >= 2) {
        this.overflowToBayC(carton);
        return;
      }
      if (ob.bayB.truck.state === "departing") ob.rolledOverCartons++;
      ob.bayB.cartonsTotal++;
      this.addCarton(ob.bayB.openPallet, carton);
      if (ob.bayB.cartonsOnPallet >= CARTONS_PER_PALLET && !ob.bayB.wrapping) {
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
      // Everything on the load has left the building: it becomes this trip's shipped manifest.
      const bay = tr === this.outbound.bayA.truck ? "A" : tr === this.outbound.bayB.truck ? "B" : "C";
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
        if (shipNow.length) this.wms.cmdShipFulfill(this.shipper, { orderIds: shipNow, carrier: CARRIER_BY_BAY[bay], simTime: this.simTime });
        tr.load = null;
      }
      this.outbound.trucksDeparted++;
      if (!tr.late) this.outbound.onTimeDepartures++;
    }
  }

  stepOutbound(dt) {
    const ob = this.outbound;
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
        tr.elapsed += dt;
        if (tr.elapsed >= 12.0) {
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
      if (!bay.wrapping && due && bay.cartonsOnPallet > 0 && bay.wrappedPalletsReady === 0) {
        bay.wrapping = true;
        bay.wrapTimer = this.sampleWrapTime(bay.cartonsOnPallet / CARTONS_PER_PALLET);
      }
      if (bay.wrapping) {
        bay.wrapTimer -= dt;
        if (bay.wrapTimer <= 0) {
          bay.wrapping = false;
          bay.openPallet.enteredAt = this.simTime; // stage entry time of the wrapped pallet
          bay.readyPallets.push(bay.openPallet);
          bay.openPallet = this.newContainer("PALLET");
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
        if (!sh.active && bay.readyPallets.length) {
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
            const arrived = drivePath(this.traffic, sh, 1.3, dt, this.traffic.packLine ? this.traffic.motion.snapshot(this.walkingPackers(), true) : []);
            sh.heading -= Math.PI/2; // jack mesh faces -Z
            if (arrived) {
              sh.active = sh.phase === "move";
              sh.phase = sh.active ? "load" : "idle";
              sh.elapsed = 0;
            }
          } else if (sh.phase === "load") {
            if (sh.elapsed >= this.config.trailerLoadTime / TRAILER_PALLET_SLOTS) {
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
        if (tr.elapsed >= 10.0) {
          const lot = bay.lot;
          bay.lot = this.newContainer("LOT");
          if (lot.cartons.length) this.loadOnTruck(tr, lot);
          bay.loadsShipped++;
          this.releaseTruck(bay);
        }
      } else if (tr.state === "departing") {
        this.departTruck(tr, dockX + 16, 16/10, dt);
      }
    }
  }
}

module.exports = { OutboundMethods };
