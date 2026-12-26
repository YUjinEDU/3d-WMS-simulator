// @ts-check
"use strict";
const {t} = require("../words");

// One order's history, joined only by recorded keys: order -> task -> batch, order -> "-BO", order -> carton ->
// container -> truck. Never by SKU or by time alone. state: done | now | wait (not reached yet) |
// missing (it happened, but the record or its time is gone) | none (this model has no such step for the order).
const {packerWork} = require("./packerText");
const {cartonsOf} = require("./shipment");
const finite = v => typeof v === "number" && Number.isFinite(v);

function orderTimeline(sim, soId, log) {
  const id = String(soId), {wms} = sim;
  const so = wms.salesOrders.get(id);
  if (!so) return null;
  const rows = [], events = new Map(), notes = log?.sim === sim ? [...log.notes.values()] : [];
  for (const e of [...sim.bus.events, ...notes]) {
    const key = e.type+"|"+e.entityId;
    if (!events.has(key)) events.set(key, []);
    if (!events.get(key).some(x=>x.id === e.id)) events.get(key).push(e);
  }
  const event = (type, entity, pick = ()=>true) => events.get(type+"|"+entity)?.find(pick)?.id ?? null;
  // A step that has happened but carries no time is "missing", not "not yet".
  const add = (stage, state, time, text, more = {}) => rows.push({stage, text, actor:null, loc:null, ref:null, event:null, ...more,
    state:state === "done" && !finite(time) ? "missing" : state, time:finite(time) ? time : null});

  add(t("ops.col.released"), "done", so.releasedAt, t("tl.release", { waveId: so.waveId, count: Math.max(so.expectedLines || 0, so.orderedQty) }), {ref:id});

  // Arrival at the pick location is on the trip log, keyed by the issued plan's task list.
  const arrivals = new Map(), batches = new Map();
  for (const taskId of so.taskIds) {
    const task = wms.pickTasks.get(taskId);
    if (!task) { add(t("state.worker.picking"), "missing", null, t("ship.rec.none"), {ref:taskId}); continue; }
    if (!batches.has(task.batchId)) batches.set(task.batchId, []);
    batches.get(task.batchId).push(task);
  }
  for (const [batchId, tasks] of batches) {
    const batch = wms.pickBatches.get(batchId), actor = batch?.actorId ?? null;
    const issued = sim.issuedPlans.get(actor)?.find(p=>p.batchId === batchId);
    const trip = issued && sim.dispatchLog.find(t=>t.pickerId === actor && t.tripSeq === issued.plan.tripSeq);
    if (trip) for (const p of trip.picks) arrivals.set(issued.taskIds[trip.issuedOrder.indexOf(p.taskKey)], p.t);
    add(t("tl.stage.assign"), batch ? "done" : "missing", batch?.createdAt, t("tl.assign", { actor: actor || t("tl.assign.none"), count: tasks.length }),
      {actor, ref:batchId, event:event("task.created", batchId)});
    const end = wms.batchEndTimes.get(batchId);
    const queued = new Map((wms.delayedConfirms.get(actor) || []).map(d=>[d.taskId,d.due === undefined ? t("tl.queued.send") : t("tl.queued.wms")]));
    for (const task of tasks) {
      const at = arrivals.get(task.id), info = {actor, loc:task.locId, ref:task.id, arrived:at ?? null};
      if (task.status === "SHORT") {
        const e = events.get("pick.short|"+task.id)?.[0];
        add(t("ops.col.short"), "done", e?.simTime ?? at, task.skuKey+(e ? t("tl.short.reported") : t("tl.short.unkept")), {...info, event:e?.id ?? null});
      } else if (task.status === "PICKED") {
        add(t("state.worker.picking"), "done", wms.confirmTimes.get(task.id), t("tl.confirmed", { skuKey: task.skuKey }), {...info, event:event("pick.confirmed", task.id)});
      } else if (task.status === "PENDING") {
        add(t("state.worker.picking"), queued.has(task.id) || at != null ? "now" : "wait", null, task.skuKey+(queued.has(task.id) ? queued.get(task.id) :
          at != null ? t("tl.arrived") : t("tl.notyet")), info);
      } else {
        add(t("state.task.cancelled"), "done", end?.t, task.skuKey+(task.status === "RELEASED" ? t("tl.released") : t("tl.cancelledBefore")), info);
      }
    }
    if (end) add(end.cancelled ? t("tl.batch.cancelled") : t("tl.handover"), "done", end.t, end.cancelled ? t("tl.batch.again") : t("tl.unloaded"),
      {actor, ref:batchId, event:event("task.completed", batchId)});
  }

  const bo = wms.backorders.get(id+"-BO");
  const early = so.lines.filter(l=>!l.taskId && l.qtyShort > 0);
  if (early.length) add(t("ops.col.short"), "missing", null, t("tl.early", { count: early.length, skus: early.map(l=>l.skuKey).join(", ") }), {ref:id});
  if (bo) {
    add(t("ws.row.backorders"), "done", bo.createdAt, t("tl.bo", { qty: bo.qty, skuKey: bo.skuKey }), {ref:bo.id, event:event("backorder.created", bo.id)});
    const e = events.get("backorder.released|"+bo.id)?.[0];
    if (bo.releasedAt == null) add(t("ws.row.refill"), "wait", null, t("tl.bo.wait", { skuKey: bo.skuKey }), {ref:bo.id});
    else {
      add(t("ws.row.refill"), "done", bo.releasedAt, t("tl.bo.freed", { skuKey: bo.skuKey, source: /receipt/.test(e?.detail) ? t("tl.src.receipt") : /replenish/.test(e?.detail) ? t("tl.src.refill") : t("tl.src.stock") }), {ref:bo.id, event:e?.id ?? null});
      add(t("tl.reprocess"), "none", null, t("tl.reprocess.none"), {ref:bo.id});
    }
  }

  for (const e of notes) if (e.type === "message.mispick_return" && e.order === id)
    add(t("tl.rework"), "done", e.simTime, t("tl.rework.text"), {actor:e.actorId, ref:e.entityId, event:e.id});

  const pk = sim.packing, queue = pk.ecomQueues.get(id) || pk.b2bQueues.get(id);
  const jobs = sim.packStations.filter(s=>String(s.activeJob?.orderId) === id);
  const cartons = cartonsOf(sim, id), packed = so.status === "PACKED" || so.status === "SHIPPED";
  const resolved = wms.isOrderResolved(so), nothing = resolved && so.pickedQty <= 0;
  for (const c of cartons) add(t("tl.stage.pack"), "done", c.packedAt, t("tl.carton", { count: c.units, container: c.container, place: c.place }), {actor:c.station, ref:c.id,
    event:event("pack.confirmed", id, e=>e.actorId === c.station && Math.abs(e.simTime-c.packedAt) < .01)});
  if (packed && !cartons.length) add(t("tl.stage.pack"), "missing", so.packedAt, t("tl.packed.norec"), {ref:id});
  if (queue) add(t("tl.stage.pack"), "now", queue.since, t("tl.queue", { count: queue.count, state: resolved ? t("tl.queue.turn") : t("tl.queue.lines") }), {ref:id});
  for (const s of jobs) add(t("tl.stage.pack"), "now", s.activeJob.since, t("tl.job", { count: s.activeJob.count, state: packerWork(sim,s).state }), {actor:s.id, ref:id});
  for (const h of sim.holds.exceptionHold) if (String(h.orderId) === id) add(t("ship.hold"), "now", h.since, t("tl.holdline", { count: h.units, reason: h.reason }), {ref:h.cartonId || id});
  if (!packed && !queue && !jobs.length) add(t("tl.stage.pack"), nothing ? "none" : "wait", null, nothing ? t("tl.nothing.pack") : t("tl.after.handover"), {ref:id});

  if (so.status === "SHIPPED") {
    const trucks = [...new Set(cartons.filter(c=>c.truck).map(c=>t("tl.trip", { truckId: c.truck.truckId, trip: c.truck.trip })))];
    add(t("ops.col.shipped"), "done", so.shippedAt, trucks.length ? trucks.join(", ") : t("tl.notruck"), {ref:id, event:event("ship.confirmed", id)});
  } else add(t("ops.col.shipped"), nothing ? "none" : "wait", null, nothing ? t("tl.nothing.ship") : packed ? t("tl.truck.wait") : t("tl.after.pack"), {ref:id});

  // Timed rows in time order; the rest keep the business order at the end.
  rows.forEach((r,i)=>{r.index = i;});
  rows.sort((a,b)=>(a.time ?? Infinity)-(b.time ?? Infinity) || a.index-b.index);
  const lines = so.lines.filter(l=>!l.cancelled).length;
  const pickState = resolved ? "done" : so.pickedQty+so.shortQty > 0 ? "now" : "wait";
  return {id, rows, unreleased:Math.max(0,(so.expectedLines || 0)-lines), steps:[
    [t("ops.col.released"),"done",so.releasedAt],
    [t("tl.pick.step", { done: so.pickedQty+so.shortQty, total: Math.max(so.expectedLines || 0,so.orderedQty), short: so.shortQty ? t("tl.pick.short", { shortQty: so.shortQty }) : "" }),pickState,so.pickedAt],
    [t("tl.stage.pack"),packed ? "done" : nothing ? "none" : queue || jobs.length || cartons.length ? "now" : "wait",so.packedAt],
    [t("ops.col.shipped"),so.status === "SHIPPED" ? "done" : nothing ? "none" : "wait",so.shippedAt]
  ].map(([name,state,time])=>({name, time:time ?? null, state:state === "done" && !finite(time) && !nothing ? "missing" : state}))};
}

module.exports = {orderTimeline};
