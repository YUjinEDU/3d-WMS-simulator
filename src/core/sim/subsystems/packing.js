// Packing: consolidation queue per channel, pack stations (E-com and B2B), cartons to outbound.
// Methods of WarehouseSim, moved verbatim from WarehouseSim.js (roadmap step 5.5) and attached to its prototype there
// (subsystems/shared.js attachMethods). They run with `this` = the simulator; this class is never instantiated.
const { SO_STATUS } = require("../constants");
const { sampleTriangular } = require("../parameters");
const { ruled } = require("../planning/workRules");

const SMALL_PER_LARGE = 6; // 6 shoe boxes per B2B master carton
// cartonRule "space" (fixed at reset): a carton holds pieces by space, as the trolley does (unitsPerBox pieces where one
// shoe box goes): a web parcel 3 shoe boxes' worth, a store carton 6. Its time is a base per carton plus a time per
// further piece (docs/data/pack-time.md). PACK_PARCEL_SEC: one stopwatch study of an e-commerce pack station, 46.7 s
// a box; PACK_PIECE_SEC: a guess (2 to 16 s in the sources; the model's own store carton uses 4.5 s a pair).
const PACK_PARCEL_SEC = 45, PACK_PIECE_SEC = 5;

class PackingMethods {
  refreshPackStationTypes() {
    if (!this.packStations) return;
    const n = this.packStationCount;
    this.traffic.packTables = this.anchors.packTables.slice(0, n);
    const queue = this.traffic.queues.get("packing") || [];
    for (const [id, index] of this.traffic.tables) {
      if (index >= n || (!this.traffic.packLine && queue.indexOf(id) >= n)) this.traffic.tables.delete(id);
    }
    const mode = this.config.orderProfile;
    const ecomCount = mode === "ecom" ? n : mode === "b2b_store" ? 0 : (n === 1 ? 0 : Math.ceil(n / 2));
    for (let i = 0; i < this.packStations.length; i++) {
      const st = this.packStations[i];
      st.enabled = i < n && !this.isOut(st.id);
      if (mode === "ecom") st.stationType = "ecom";
      else if (mode === "b2b_store") st.stationType = "b2b";
      else if (n === 1) st.stationType = "mixed";
      else st.stationType = i < ecomCount ? "ecom" : "b2b";
      st.reassignedTo = null;
      // A station closed mid-job hands its unfinished carton back to consolidation (and the empty carton
      // to supplies) instead of freezing it: the order's final carton is decided by the stations that run.
      if (!st.enabled && st.activeJob) {
        this.returnJobToConsolidation(st.activeJob);
        st.activeJob = null;
        this.packing.supplies.cartons++;
      }
    }
  }

  returnJobToConsolidation(job) {
    const pk = this.packing;
    const map = job.channel === "ecom" ? pk.ecomQueues : pk.b2bQueues;
    const arr = job.channel === "ecom" ? pk.ecomOrder : pk.b2bOrder;
    let rec = map.get(job.orderId);
    if (!rec) {
      rec = { orderId: job.orderId, count: 0, channel: job.channel, since: job.since, at: job.from ? {} : undefined, pairs: job.from ? [] : undefined, readyAt: undefined };
      map.set(job.orderId, rec);
      arr.unshift(job.orderId);
    }
    rec.count += job.count;
    // Handled flow: what was fetched stays at this station's shelf, the rest never left its own.
    if (job.from) for (const f of job.from) {
      const i = f.got ? job.table : f.table;
      rec.at[i] = (rec.at[i] || 0) + f.count;
    }
    if (job.pairs) this.putPairsBack(rec, job);
  }

  // `table`: where it was unloaded, `pair`: which pair it is (handled flow only, see packers.js).
  enqueuePackingBox(orderId, table, pair) {
    const id = String(orderId || "ORD");
    const ch = this.orderChannelOf(id);
    const pk = this.packing;
    const map = ch === "ecom" ? pk.ecomQueues : pk.b2bQueues;
    const arr = ch === "ecom" ? pk.ecomOrder : pk.b2bOrder;
    let rec = map.get(id);
    if (!rec) {
      rec = { orderId: id, count: 0, channel: ch, since: this.simTime, at: table === undefined ? undefined : {}, pairs: table === undefined ? undefined : [], readyAt: undefined }; // since: ledger dwell only
      map.set(id, rec);
      arr.push(id);
    }
    rec.count++;
    if (!rec.at) return;
    if (!pair) throw Error(`order ${id}: a pair without an identity reached table ${table}`);
    rec.at[table] = (rec.at[table] || 0) + 1;
    rec.pairs.push(pair);
  }

  // `st` is the station that takes the job; its pack time draws from that station's stream (D7).
  pullNextPackingJob(channel, st) {
    const pk = this.packing;
    const map = channel === "ecom" ? pk.ecomQueues : pk.b2bQueues;
    const arr = channel === "ecom" ? pk.ecomOrder : pk.b2bOrder;
    const sorted = ruled(this, "packRule", arr, (id) => {
      const so = this.wms.salesOrders.get(id), rec = map.get(id);
      return { order: id, dueAt: so ? so.dueAt : Infinity, pairs: rec ? rec.count : 0, waitedSec: rec ? this.simTime - rec.since : 0 };
    });
    if (sorted !== arr) arr.splice(0, arr.length, ...sorted);
    for (let i = 0; i < arr.length; i++) {
      const id = arr[i];
      const rec = map.get(id);
      if (!rec || rec.count <= 0) {
        map.delete(id);
        arr.splice(i, 1);
        i--;
        continue;
      }
      // Consolidation: an order's pairs wait here until the order is resolved (SO PICKED: every line of
      // every wave picked or short) and none of its pairs is still aboard a trolley. Only then is it packed.
      const so = this.wms.salesOrders.get(id);
      const aboard = this.orderAboard.get(id) || 0;
      const ready = Boolean(so) && so.status === SO_STATUS.PICKED && aboard === 0;
      if (!ready) {
        let reason = null;
        if (!so) reason = "no sales order";
        else if (so.status === SO_STATUS.OPEN) {
          // Resolved with no recorded pick (every line unrecorded or short) but pairs physically here.
          if (aboard === 0 && so.pickedQty === 0 && this.wms.isOrderResolved(so)) reason = "no recorded pick";
        } else if (so.status !== SO_STATUS.PICKED) reason = `SO is ${so.status}`;
        if (reason) {
          this.hold("exceptionHold", { units: rec.count, orderId: id, reason: `pack queue: ${reason}`, pairs: rec.pairs });
          map.delete(id);
          arr.splice(i, 1);
          i--;
        }
        continue;
      }
      if (this.line && sorted === arr && !this.ownShelfFirst(rec, st)) continue;
      if (rec.at && this.shelfFull(rec)) continue;
      const space = this.config.cartonRule === "space", perBox = this.config.unitsPerBox ?? 1, piece = this.config.packPieceSec ?? PACK_PIECE_SEC;
      const take = Math.min(space ? Math.max(1, Math.floor((channel === "ecom" ? 3 : SMALL_PER_LARGE) * perBox)) : channel === "ecom" ? 3 : SMALL_PER_LARGE, rec.count);
      rec.count -= take;
      const from = rec.at ? this.takeFromShelves(rec, take, st) : undefined;
      const pairs = from ? this.pairsFor(rec, from) : undefined;
      if (rec.count <= 0) {
        map.delete(id);
        arr.splice(i, 1);
      }

      const rework = Boolean(so && so.misPicked);
      const packRng = this.streams.get("pack.time", st.id);
      // One draw a carton under either rule, so the station's stream keeps its place.
      const duration = rework
        ? sampleTriangular(packRng, 120, this.config.packTimeRework, 180)
        : space
          ? (channel === "ecom" ? sampleTriangular(packRng, 30, PACK_PARCEL_SEC, 75) : sampleTriangular(packRng, 40, 58, 82)) + (take - 1) * piece
          : (channel === "ecom"
            ? sampleTriangular(packRng, 45, this.config.packTimeSimple, 90)
            : sampleTriangular(packRng, 40, 58, 82) + take * 4.5);
      return { orderId: id, channel, count: take, elapsed: 0, duration, rework, since: this.simTime,
        from, table: from ? st.index : undefined, pairs };
    }
    return null;
  }

  stepPacking(dt) {
    const pk = this.packing;
    const sup = pk.supplies;

    // Consumable supply replenishment from Pallet & Carton Storage
    if (sup.refillTimer > 0) {
      sup.refillTimer -= dt;
      if (sup.refillTimer <= 0) {
        sup.cartons += 100;
        sup.pallets += 16;
        sup.filmRolls += 8;
        sup.refills++;
        this.bus.logEvent({
          simTime: this.simTime,
          type: "supplies.refilled",
          layer: "physical",
          entityType: "supplies",
          entityId: "PACK-MAT",
          actorId: "SUP1",
          detail: `Refilled packing consumables (+100 ctns, +16 pallets, +8 film rolls)`,
        });
      }
    } else if (sup.cartons <= 20 || sup.pallets <= 4 || sup.filmRolls <= 2) {
      sup.refillTimer = 24.0;
    }

    if (this.line) { this.stepLinePackers(dt, (st) => this.takePackingJob(st)); return; }
    if (this.traffic.packLine) { this.stepPackers(dt, (st) => this.takePackingJob(st)); return; }

    // Advance all active packing stations (2 types: E-com parcel vs B2B store carton)
    for (const st of this.packStations) {
      if (!st.enabled) continue;

      if (!st.activeJob) {
        const job = this.takePackingJob(st);
        if (job) st.activeJob = job;
        continue;
      }

      if (this.isOut("WMS") && st.activeJob.elapsed >= st.activeJob.duration) continue; // pack-verify needs an answer

      st.busyTime += dt;
      st.activeJob.elapsed += dt;
      if (st.activeJob.elapsed < st.activeJob.duration || this.isOut("WMS")) continue;
      this.finishPacking(st);
    }
  }

  // The next job this station would do, with the carton it needs, or null.
  takePackingJob(st) {
    const sup = this.packing.supplies;
    if (sup.cartons <= 0) return null; // wait for carton/mailer supply refill
    let job = null;
    if (st.stationType === "mixed") {
      job = this.pullNextPackingJob("ecom", st) || this.pullNextPackingJob("b2b", st);
    } else {
      const targetCh = st.reassignedTo || st.stationType;
      job = this.pullNextPackingJob(targetCh, st);
      // A channel with no station of its own (e.g. after a mid-run orderProfile switch) is drained by
      // any idle enabled station, so its queued pairs are not stranded.
      const otherCh = targetCh === "ecom" ? "b2b" : "ecom";
      if (!job && !this.channelHasStation(otherCh)) job = this.pullNextPackingJob(otherCh, st);
    }
    if (job) sup.cartons = Math.max(0, sup.cartons - 1);
    return job;
  }

  // The job is done: one carton, confirmed with the WMS, then on its way to a bay.
  finishPacking(st) {
    const pk = this.packing;
    const job = st.activeJob;
    st.activeJob = null;
    st.idleSince = this.simTime;
    st.ordersPacked++;
    st.unitsPacked += job.count;
    pk.cartonsPacked++;
    if (job.channel === "ecom") pk.ecomPacked++;
    else pk.b2bPacked++;

    const so = this.wms.salesOrders.get(job.orderId);
    const misPicked = Boolean(so && so.misPicked);
    if (so) so.misPicked = false;
    // The physical side decides the final carton: no pairs of the order left in consolidation and no
    // other station still cartonising it (stations of one order may work in parallel).
    const final = !pk.ecomQueues.has(job.orderId) && !pk.b2bQueues.has(job.orderId) &&
      !this.packStations.some((o) => o.activeJob && o.activeJob.orderId === job.orderId);
    const verify = this.wms.cmdPackVerify(st, this.supervisor, {
      soId: job.orderId,
      count: job.count,
      misPicked,
      simTime: this.simTime,
      final,
    });

    const carton = { id: `CTN-${++this.handlingSeq}`, orderId: job.orderId, channel: job.channel, units: job.count, packedAt: this.simTime, station: st.id,
      pairs: job.pairs, rework: job.pairs ? job.rework : undefined };
    if (!verify.ok) {
      // A carton the WMS refuses is stopped at the station: it is never loaded.
      this.hold("exceptionHold", { units: carton.units, orderId: carton.orderId, cartonId: carton.id, reason: `pack-verify refused (${verify.code})`, pairs: carton.pairs });
      return;
    }
    // Route the packed parcel/carton to its omnichannel outbound bay (A, B, or C overflow)
    this.orderCartonsOpen.set(carton.orderId, (this.orderCartonsOpen.get(carton.orderId) || 0) + 1);
    if (st.outgoing) st.outgoing.push(carton); // handled flow: the packer carries it (packers.js); flow "line": onto the line (line.js)
    else this.sortToOutbound(carton);
  }
}

module.exports = { PackingMethods, PACK_PARCEL_SEC, PACK_PIECE_SEC };
