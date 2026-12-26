"use strict";
// Picking with a scanner that decides (setting scanRule "physical", docs/sim/pda-scan-ko.md). Methods of WarehouseSim,
// attached to its prototype there; `this` is the sim. Without the setting this.pda is undefined and picking.js runs the
// original pick.
//
//   approach -> held -> scan -> place -> done        an empty shelf: approach -> done, reported short, no box made
//                         \-> retry -> scan          label turned away, or the shelf label read
//                         \-> retry -> approach      the box is another SKU: back to its shelf, take the right one
//
// A box is in one place at a time: in its cell, in the hand (p.held, ledger stage pickerHands) or in the tote. It enters
// the tote only after wms.cmdVerifyScan accepted what the scanner read. The times are the drawn search, touch and scan
// times of the original pick, divided over the stages; only a failed read adds time. Two ways lead to the tote without
// a scan and are counted apart: a trip on a paper list, and a box taken without telling the WMS (unrecordedMoveProb).
const { change, recordShortage, planReplenishment } = require("../../footwear/inventory");
const { barcodeBook, locationCode, scanPose, unreadable } = require("../pda");
const { DEVICE_TYPES } = require("../constants");

const AIM_AGAIN = 2.4; // s a failed read costs, as in the original pick (InformationLayer.cmdScan retryDelay)
const KEPT = 6; // reads kept per picker for the screen
const FAULTS = ["turned", "shelf", "neighbour"];

class ScanningMethods {
  startScanning() {
    return {
      ...barcodeBook(this.trueInventory.sku.keys()),
      units: 0, // boxes taken so far: the number of the last one
      stats: { reads: 0, accepted: 0, refused: 0, turned: 0, shelf: 0, sku: 0, returned: 0, placed: 0, shorts: 0, unscanned: 0, paper: 0 },
    };
  }

  // One tick of a pick. True when it is over and the picker may walk on.
  scanPick(p, stop) {
    const c = p.pickComponents, lookEnd = c.search + (c.interruption || 0);
    let d = p.pda;
    if (!d || d.stopCursor !== p.stopCursor || d.batchId !== p.batchId) d = this.readInstruction(p, stop, lookEnd, c.touch / 2);
    while (p.elapsed >= d.since + d.span - 1e-9) {
      d.progress = 1;
      const at = d.since + d.span;
      if (d.stage === "approach") this.grabBox(p, stop, d, at, c);
      else if (d.stage === "held") {
        if (d.unscanned || d.paper) this.stage(p, d, "place", at, c.scan);
        else this.stage(p, d, "scan", at, c.scan / 2);
      } else if (d.stage === "scan") this.readLabel(p, stop, d, at, c);
      else if (d.stage === "retry") {
        if (d.why === "sku") {
          this.putBack(p);
          this.stage(p, d, "approach", at, c.touch / 2);
        } else this.stage(p, d, "scan", at, c.scan / 2);
      } else if (d.stage === "place") {
        this.placeHeld(p, stop, d);
        this.stage(p, d, "done", at, 0);
        return true;
      } else return true; // done: a short has been keyed in
    }
    d.progress = Math.max(0, (p.elapsed - d.since) / d.span);
    return false;
  }

  // What the terminal shows for the next line. The code comes from the WMS task, never from the box or the stop.
  readInstruction(p, stop, since, span) {
    const taskId = p.stopTaskMap ? p.stopTaskMap.get(p.stopCursor) ?? null : null, task = this.wms.pickTasks.get(taskId);
    p.pda = {
      deviceId: p.deviceId, stage: "approach", progress: 0, since, span, code: "",
      stopCursor: p.stopCursor, batchId: p.batchId, taskId, skuKey: task ? task.skuKey : null, expected: task ? this.pda.codes.get(task.skuKey) : "",
      locId: task ? task.locId : "", orderId: stop.orderId, tote: p.allocator.peekSlotFor(stop.orderId).tote.label,
      attempt: 0, result: "", why: "", fault: null, unscanned: false, paper: p.activeChannel === DEVICE_TYPES.PAPER_LIST,
      reads: p.pda ? p.pda.reads : [], // the last reads of this terminal, newest last
    };
    p.held = undefined;
    return p.pda;
  }

  stage(p, d, stage, since, span) {
    Object.assign(d, { stage, since, span, progress: 0 });
    // The end of the pick as far as it can be told now, for whoever compares it with elapsed.
    const c = p.pickComponents, rest = { approach: c.touch / 2 + c.scan, held: c.scan, scan: c.scan / 2, retry: d.why === "sku" ? c.touch + c.scan : c.scan }[stage] || 0;
    p.pickDuration = since + span + rest;
  }

  grabBox(p, stop, d, at, c) {
    if (d.attempt === 0) d.unscanned = Boolean(this.config.enabled) && this.streams.get("pick.unrecordedMove", p.id)() < (this.config.stockRule === "enough" ? 0 : this.config.unrecordedMoveProb || 0); // "enough": none
    // The original pick draws one wrong scan per line from this stream; here it is the first try that goes wrong.
    d.fault = null;
    if (d.attempt === 0 && !d.unscanned && !d.paper && this.config.enabled && this.streams.get("pick.wrongScan", p.id)() < (this.config.wrongScanProb || 0))
      d.fault = FAULTS[Math.floor(this.streams.event("scan.fault", p.id, stop.taskKey)() * FAULTS.length)];
    let cell = stop.cell;
    if (d.fault === "neighbour") {
      cell = this.boxBeside(stop.cell);
      if (!cell) { d.fault = "turned"; cell = stop.cell; }
    }
    if (cell.qty <= 0) {
      this.reportEmpty(p, stop, d);
      this.stage(p, d, "done", at, c.scan);
      return;
    }
    change(this.trueInventory, cell, -1);
    if (cell === stop.cell) this.releaseReservation(cell);
    p.held = { unit: "U" + (++this.pda.units), cell, key: cell.key, code: this.pda.codes.get(cell.key), reserved: cell === stop.cell };
    p.pickedCurrent = true;
    if (this.callbacks.onPickerGrab) this.callbacks.onPickerGrab(p, cell === stop.cell ? stop : this.makeStop(cell, stop.orderId, stop.taskKey));
    this.stage(p, d, "held", at, c.touch / 2);
  }

  // Another SKU within reach with a box nobody has been promised: the same location first, then the next bays.
  boxBeside(cell) {
    const free = (c) => c.key !== cell.key && c.qty > (this.reserved.get(c) || 0);
    const near = this.trueInventory.locations.get(cell.loc.id).find(free);
    if (near) return near;
    let best = null, gap = 1.5; // m
    for (const [, cells] of this.trueInventory.locations) {
      const l = cells.length ? cells[0].loc : null;
      if (!l || l.level !== cell.loc.level || l.rackZ !== cell.loc.rackZ || Math.abs(l.sx - cell.loc.sx) >= gap) continue;
      const c = cells.find(free);
      if (c) { best = c; gap = Math.abs(l.sx - cell.loc.sx); }
    }
    return best;
  }

  readLabel(p, stop, d, at, c) {
    const { stats } = this.pda, fault = d.fault;
    d.attempt++;
    d.fault = null;
    d.code = "";
    // Pointed at the shelf edge the scanner reads that label; otherwise what it reads depends on the pose of the box.
    const why = unreadable(scanPose({ turned: fault === "turned" }));
    if (!why) d.code = fault === "shelf" ? locationCode(stop.loc.id) : p.held.code;
    const answer = why ? { ok: false, why: "turned" } : this.wms.cmdVerifyScan(p, {
      taskId: d.taskId, deviceId: d.deviceId, code: d.code, sku: this.pda.products.get(d.code), reserved: p.held.reserved, simTime: this.simTime });
    stats.reads++;
    d.result = answer.ok ? "ok" : "refused";
    d.why = answer.ok ? "" : answer.why;
    d.reads.push({ t: this.simTime, taskId: d.taskId, attempt: d.attempt, code: d.code, result: d.result, why: d.why });
    if (d.reads.length > KEPT) d.reads.shift();
    if (answer.ok) {
      stats.accepted++;
      this.stage(p, d, "place", at, c.scan / 2);
      return;
    }
    stats.refused++;
    if (stats[answer.why] !== undefined) stats[answer.why]++;
    p.retryPending = true;
    // Aim again: with the next read the same 2.4 s the original pick loses. Another SKU has to be carried back first.
    this.stage(p, d, "retry", at, answer.why === "sku" ? c.touch / 2 : Math.max(0.25, AIM_AGAIN - c.scan / 2));
  }

  // The box in the hand goes back to the shelf it came from, or beside it when that has been filled up meanwhile.
  putBack(p) {
    const { cell, reserved } = p.held;
    const to = this.returnCellFor(cell);
    if (to) change(this.trueInventory, to, 1);
    else this.hold("cancelReturnHold", { units: 1, orderId: p.pda.orderId, skuKey: cell.key, phantom: false, reason: `no rack room for ${cell.key} put back` });
    if (reserved) this.reserved.set(cell, (this.reserved.get(cell) || 0) + 1);
    p.held = undefined;
    p.pickedCurrent = false;
    p.retryPending = false;
    this.pda.stats.returned++;
    if (this.callbacks.onPickerReturn) this.callbacks.onPickerReturn(p, p.orderedStops[p.stopCursor]);
    if (to && this.callbacks.onStockSync) this.callbacks.onStockSync(to.loc);
  }

  // Nothing on the shelf although the WMS sent the picker here.
  reportEmpty(p, stop, d) {
    const { key } = stop.cell;
    this.releaseReservation(stop.cell);
    recordShortage(this.trueInventory, key, this.pendingReplenishKeys());
    const job = planReplenishment(this.trueInventory, key, 1);
    if (job) this.enqueueReplenishment(job);
    this.wms.cmdReportShort(p, this.supervisor, { taskId: d.taskId, qtyFound: 0, cell: stop.cell, skuKey: key, simTime: this.simTime });
    if (p.tracker) p.tracker.shortLines++;
    this.pda.stats.shorts++;
    d.result = "short";
    d.why = "empty";
  }

  // Out of the hand, into the tote of its order; the work is counted here and nowhere else.
  placeHeld(p, stop, d) {
    const { stats } = this.pda, { cell, unit } = p.held, { kpi } = this.trueInventory;
    if (!d.unscanned && !d.paper && d.result !== "ok") throw Error(`${p.id} places ${unit} without an accepted scan`);
    p.held = undefined;
    p.pickedCurrent = false;
    p.retryPending = false;
    kpi.filled++;
    kpi.picked++;
    this.toteBox(p, stop, d.taskId).unit = unit;
    stats.placed++;
    const ahead = this.demandAhead(cell.key);
    this.restockAfterPick(cell, planReplenishment(this.trueInventory, cell.key, ahead), ahead);
    if (d.unscanned) {
      stats.unscanned++;
      this.unrecordedPick(p, stop, d.taskId);
    } else {
      if (d.paper) stats.paper++;
      this.confirmPick(p, stop, d.taskId, unit);
    }
    this.slipsAtPick(p, stop, d.result === "ok");
  }
}

module.exports = { ScanningMethods };
