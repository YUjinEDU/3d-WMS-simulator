// Inbound and replenishment: face reservations, replenishment queue, receipts, inbound truck, staging and QC.
// Methods of WarehouseSim, moved verbatim from WarehouseSim.js (roadmap step 5.5) and attached to its prototype there
// (subsystems/shared.js attachMethods). They run with `this` = the simulator; this class is never instantiated.
const { RECEIPT_BATCH_SIZE, skuDemandAhead, isFaceOnly, needsReceipt, needsUrgentFaceReceipt } = require("../../footwear/inventory");
const { sampleTriangular } = require("../parameters");
const { driveDock } = require("../movement/vehicles");
const { orderedFaces } = require("../planning/faceSelection");

class InboundMethods {
  reserveFace(key) {
    const group = this.trueInventory.sku.get(key);
    if (!group) return null;
    for (const cell of orderedFaces(this, group.face)) {
      const taken = this.reserved.get(cell) || 0;
      if (cell.qty - taken > 0) {
        this.reserved.set(cell, taken + 1);
        return cell;
      }
    }
    return null;
  }

  releaseReservation(cell) {
    const taken = this.reserved.get(cell) || 0;
    if (taken <= 1) this.reserved.delete(cell);
    else this.reserved.set(cell, taken - 1);
  }

  pendingReplenishKeys() {
    const keys = new Set();
    for (const t of this.replenishQueue) keys.add(t.key);
    for (const fl of this.forklifts) {
      if (fl.service === "replenish") for (const t of fl.tasks) keys.add(t.key);
    }
    return keys;
  }

  enqueueReplenishment(task) {
    if (!task) return;
    if (this.replenishQueue.some((t) => t.key === task.key)) return;
    for (const fl of this.forklifts) {
      if (fl.service === "replenish" && fl.tasks.some((t) => t.key === task.key)) return;
    }
    this.replenishQueue.push(task);
  }

  checkBetweenWaveReceipt() {
    const nextWave = this.waves[this.waveCursor];
    let urgentFace = false;
    if (nextWave) {
      const nextNeed = skuDemandAhead(this.waves, this.skus, this.waveCursor, 1);
      for (const [key, need] of nextNeed) {
        if (!isFaceOnly(this.trueInventory, key)) continue;
        // Skip if a pallet for this SKU is already on the truck or in staging
        const inPipe = this.stagingPallets.some((p) => p.skuKey === key && p.status !== "done") ||
          this.inboundTruck.pendingPallets.some((p) => p.skuKey === key);
        if (inPipe) {
          urgentFace = true;
          continue;
        }
        if (needsUrgentFaceReceipt(this.trueInventory, key, need)) {
          this.pendingReceiptSkus.add(key);
          urgentFace = true;
        } else if (needsReceipt(this.trueInventory, key, need)) {
          this.pendingReceiptSkus.add(key);
        }
      }
    }
    return { needed: urgentFace || this.pendingReceiptSkus.size >= RECEIPT_BATCH_SIZE, urgentFace };
  }

  // Build physical inbound pallets for a truck manifest and dock at Dock A.
  startInboundTruck(keys, urgentFace = false) {
    if (this.inboundTruck.state !== "away") return false;
    const pallets = [];
    const manifestSkuPairs = [];

    // Put face-only SKUs first so urgent pick faces get stocked before reserve put-aways
    const orderedKeys = [...keys].sort((a, b) => {
      const fa = isFaceOnly(this.trueInventory, a) ? 0 : 1;
      const fb = isFaceOnly(this.trueInventory, b) ? 0 : 1;
      return fa - fb;
    });

    for (const k of orderedKeys) {
      const g = this.trueInventory.sku.get(k);
      if (!g) continue;
      const faceOnly = isFaceOnly(this.trueInventory, k);
      const targets = faceOnly ? g.face : g.reserve;
      let cells = [];
      let sum = 0;
      const flushPallet = () => {
        pallets.push({
          id: "STG-" + (this.nextPalletId++),
          skuKey: k,
          cells,
          totalQty: sum,
          isFaceOnly: faceOnly,
          targetLoc: cells[0].cell.loc,
          targetLevel: cells[0].cell.loc.level,
          status: "on_truck",
          arrivedAt: 0,
          qcRemaining: 0,
          slotIdx: -1,
          x: this.anchors.dockA.x,
          z: this.anchors.dockA.z,
        });
        manifestSkuPairs.push({ skuKey: k, qty: sum });
        cells = [];
        sum = 0;
      };
      for (const c of targets) {
        const res = this.incomingReserved.get(c) || 0;
        const avail = c.max - c.qty - res;
        if (avail <= 0) continue;
        this.incomingReserved.set(c, res + avail);
        cells.push({ cell: c, qty: avail });
        sum += avail;
        // Split very large receipts into <= 36-pair physical pallets
        if (sum >= 36) {
          flushPallet();
        }
      }
      if (sum > 0) flushPallet();
    }

    this.pendingReceiptSkus.clear();
    if (!pallets.length) return false;

    const late = this.config.enabled && this.streams.get("inbound.truckLate")() < this.config.truckLateProb;
    if (late) this.wms.metrics.lateTrucks++;
    const varianceShort = this.config.enabled && this.streams.get("inbound.asnMismatch")() < this.config.asnMismatchProb ? 1 : 0;
    const po = this.wms.cmdReceivePo(this.receiver, { skuPairs: manifestSkuPairs, varianceShort, simTime: this.simTime });
    this.trueInventory.kpi.receipts++;

    this.inboundTruck = {
      id: "IN-A",
      state: "docking",
      x: this.bounds.east + 14,
      z: this.anchors.dockA.z,
      elapsed: 0,
      unloadTimer: 0,
      pendingPallets: pallets,
      palletsTotal: pallets.length,
      palletsUnloaded: 0,
      poId: po.id,
      late,
      urgentFace,
      kind: this.line ? "container" : undefined, door: this.line ? 0 : undefined, // flow "line" (yardTrucks.js)
      phase: this.line ? "away" : undefined, phaseAt: this.line ? this.simTime : undefined, phaseSec: this.line ? 0 : undefined,
      heading: undefined, // set by movement/vehicles.js advance, as lastLimiter
      lastLimiter: undefined,
    };
    return true;
  }

  allocateStagingSlot() {
    const used = new Set(this.stagingPallets.filter((p) => p.status !== "done").map((p) => p.slotIdx));
    for (let i = 0; i < this.anchors.stagingSlots.length; i++) {
      if (!used.has(i)) return i;
    }
    return this.stagingPallets.length % this.anchors.stagingSlots.length;
  }

  stepInbound(dt) {
    const tr = this.inboundTruck;
    const dockX = this.bounds.east + 3.2;

    if (this.line) this.stepInboundTruck(); // it drives over the yard (yardTrucks.js)
    if (tr.state === "docking" && !this.line) {
      tr.elapsed += dt;
      if ((!tr.late || tr.elapsed >= 10) && driveDock(this.traffic, tr, dockX, 2.4, dt)) {
        tr.state = "unloading";
        tr.elapsed = 0;
        tr.unloadTimer = 0;
      }
    } else if (tr.state === "unloading") {
      tr.x = dockX;
      tr.unloadTimer += dt;
      // Unload pallet by pallet into Receiving Staging at the calibrated crew rate (pallets/h).
      const secPerPallet = 3600 / Math.max(1, this.config.inboundUnloadRate);
      if (tr.unloadTimer >= secPerPallet && tr.pendingPallets.length) {
        tr.unloadTimer = 0;
        const pal = tr.pendingPallets.shift();
        const slotIdx = this.allocateStagingSlot();
        const slot = this.anchors.stagingSlots[slotIdx];
        pal.slotIdx = slotIdx;
        pal.x = slot.x;
        pal.z = slot.z;
        pal.arrivedAt = this.simTime;
        pal.status = "qc";
        pal.qcRemaining = pal.isFaceOnly ? 6.0 : sampleTriangular(this.streams.get("inbound.qc"), 10.0, 18.0, 32.0);

        // Exact conservation: stock physically enters Staging (shelf qty NOT yet modified!)
        this.trueInventory.kpi.received += pal.totalQty;
        this.stagingUnits += pal.totalQty;
        this.unitFlow.received += pal.totalQty; // ledger source: received
        this.stagingPallets.push(pal);
        tr.palletsUnloaded++;

        this.bus.logEvent({
          simTime: this.simTime,
          type: "staging.unloaded",
          layer: "physical",
          entityType: "pallet",
          entityId: pal.id,
          actorId: this.receiver.id,
          detail: `${pal.id} (${pal.totalQty} pairs of ${pal.skuKey}) unloaded to Staging for QC -> ${pal.targetLoc.id}`,
        });
      }
      if (!tr.pendingPallets.length) {
        tr.state = "departing";
        tr.elapsed = 0;
      }
    } else if (tr.state === "departing" && !this.line) {
      tr.elapsed += dt;
      if (driveDock(this.traffic, tr, dockX + 14, 14/6, dt)) {
        tr.state = "away";
        tr.urgentFace = false;
          }
    }

    // Advance QC/LPN inspection timer on pallets waiting in Receiving Staging
    for (const pal of this.stagingPallets) {
      if (pal.status !== "qc") continue;
      pal.qcRemaining -= dt;
      if (pal.qcRemaining <= 0) {
        pal.status = "ready";
        this.putawayQueue.push(pal);
        this.bus.logEvent({
          simTime: this.simTime,
          type: "staging.qc_passed",
          layer: "info",
          entityType: "pallet",
          entityId: pal.id,
          actorId: this.receiver.id,
          detail: `${pal.id} QC/LPN passed -> queued for put-away to ${pal.targetLoc.id} (L${pal.targetLevel})`,
        });
      }
    }
    // Prune completed pallets
    if (this.stagingPallets.length > 16) {
      this.stagingPallets = this.stagingPallets.filter((p) => p.status !== "done");
    }
  }
}

module.exports = { InboundMethods };
