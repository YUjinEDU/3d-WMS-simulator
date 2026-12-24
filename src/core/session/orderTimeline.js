"use strict";

// One order's history, joined only by recorded keys: order -> task -> batch, order -> "-BO", order -> carton ->
// container -> truck. Never by SKU or by time alone. state: done | now | wait (not reached yet) |
// missing (it happened, but the record or its time is gone) | none (this model has no such step for the order).
const {packerWork} = require("./packerText");
const finite = v => typeof v === "number" && Number.isFinite(v);

function cartonsOf(sim, id) {
  const {bayA, bayB, bayC, manifests} = sim.outbound;
  const list = [];
  const add = (c, place, truck) => {
    for (const ctn of c?.cartons || []) if (String(ctn.orderId) === id) list.push({...ctn, container:c.id, place, truck});
  };
  for (const s of sim.packStations) if (s.packer) {
    add({id:s.id+" 선반", cartons:s.outgoing}, "운반 대기");
    add({id:s.id+" 카트", cartons:s.packer.load}, "출고장으로 운반 중");
  }
  add(bayA.openCage, "A 적재 중");
  for (const c of bayA.readyCages) add(c, "A 상차 대기");
  add(bayB.openPallet, "B 적재 중");
  for (const c of bayB.readyPallets) add(c, "B 상차 대기");
  add(bayB.shuttle.load, "B 이송 중");
  add(bayC.lot, "C 상차 대기");
  for (const [bay,b] of [["A",bayA],["B",bayB],["C",bayC]]) for (const c of b.truck.load?.containers || []) add(c, bay+" 상차됨");
  for (const m of manifests) for (const c of m.containers) add(c, m.bay+" 출발", m);
  return list.sort((a,b)=>a.packedAt-b.packedAt);
}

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

  add("방출", "done", so.releasedAt, "웨이브 "+so.waveId+" · 전체 "+Math.max(so.expectedLines || 0, so.orderedQty)+"라인", {ref:id});

  // Arrival at the pick location is on the trip log, keyed by the issued plan's task list.
  const arrivals = new Map(), batches = new Map();
  for (const t of so.taskIds) {
    const task = wms.pickTasks.get(t);
    if (!task) { add("피킹", "missing", null, "작업 기록 없음", {ref:t}); continue; }
    if (!batches.has(task.batchId)) batches.set(task.batchId, []);
    batches.get(task.batchId).push(task);
  }
  for (const [batchId, tasks] of batches) {
    const batch = wms.pickBatches.get(batchId), actor = batch?.actorId ?? null;
    const issued = sim.issuedPlans.get(actor)?.find(p=>p.batchId === batchId);
    const trip = issued && sim.dispatchLog.find(t=>t.pickerId === actor && t.tripSeq === issued.plan.tripSeq);
    if (trip) for (const p of trip.picks) arrivals.set(issued.taskIds[trip.issuedOrder.indexOf(p.taskKey)], p.t);
    add("배정", batch ? "done" : "missing", batch?.createdAt, (actor || "담당 기록 없음")+"에게 "+tasks.length+"라인",
      {actor, ref:batchId, event:event("task.created", batchId)});
    const end = wms.batchEndTimes.get(batchId);
    const queued = new Map((wms.delayedConfirms.get(actor) || []).map(d=>[d.taskId,d.due === undefined ? " · 집품 후 확정 전송 대기" : " · 집품 후 WMS 반영 대기"]));
    for (const task of tasks) {
      const at = arrivals.get(task.id), info = {actor, loc:task.locId, ref:task.id, arrived:at ?? null};
      if (task.status === "SHORT") {
        const e = events.get("pick.short|"+task.id)?.[0];
        add("부족", "done", e?.simTime ?? at, task.skuKey+(e ? " · WMS 부족 보고" : " · 위치 도착 시각, 보고 시각은 보관되지 않음"), {...info, event:e?.id ?? null});
      } else if (task.status === "PICKED") {
        add("피킹", "done", wms.confirmTimes.get(task.id), task.skuKey+" · WMS 확정", {...info, event:event("pick.confirmed", task.id)});
      } else if (task.status === "PENDING") {
        add("피킹", queued.has(task.id) || at != null ? "now" : "wait", null, task.skuKey+(queued.has(task.id) ? queued.get(task.id) :
          at != null ? " · 위치 도착, 확정 전" : " · 미처리"), info);
      } else {
        add("취소", "done", end?.t, task.skuKey+(task.status === "RELEASED" ? " · 집품 후 랙으로 반환" : " · 집품 전 취소"), info);
      }
    }
    if (end) add(end.cancelled ? "배치 취소" : "인계", "done", end.t, end.cancelled ? "남은 라인은 새 배치로 다시 배정" : "포장장에 하역 완료",
      {actor, ref:batchId, event:event("task.completed", batchId)});
  }

  const bo = wms.backorders.get(id+"-BO");
  const early = so.lines.filter(l=>!l.taskId && l.qtyShort > 0);
  if (early.length) add("부족", "missing", null, "배정 전 부족 "+early.length+"라인 · "+early.map(l=>l.skuKey).join(", ")+" · 라인별 시각은 기록되지 않음", {ref:id});
  if (bo) {
    add("미처리 주문", "done", bo.createdAt, bo.qty+"켤레 · 대표 SKU "+bo.skuKey, {ref:bo.id, event:event("backorder.created", bo.id)});
    const e = events.get("backorder.released|"+bo.id)?.[0];
    if (bo.releasedAt == null) add("보충", "wait", null, bo.skuKey+" 입고 또는 보충 대기", {ref:bo.id});
    else {
      add("보충", "done", bo.releasedAt, bo.skuKey+(/receipt/.test(e?.detail) ? " 입고 적치" : /replenish/.test(e?.detail) ? " 보충" : " 재고")+
        " 반영으로 대기 해제 · 지게차와 연결된 키는 없음", {ref:bo.id, event:e?.id ?? null});
      add("부족분 재처리", "none", null, "이 모델에는 해제 후 재피킹·재출고 단계가 없음", {ref:bo.id});
    }
  }

  for (const e of notes) if (e.type === "message.mispick_return" && e.order === id)
    add("재작업", "done", e.simTime, "포장 검수에서 오피킹 확인", {actor:e.actorId, ref:e.entityId, event:e.id});

  const pk = sim.packing, queue = pk.ecomQueues.get(id) || pk.b2bQueues.get(id);
  const jobs = sim.packStations.filter(s=>String(s.activeJob?.orderId) === id);
  const cartons = cartonsOf(sim, id), packed = so.status === "PACKED" || so.status === "SHIPPED";
  const resolved = wms.isOrderResolved(so), nothing = resolved && so.pickedQty <= 0;
  for (const c of cartons) add("포장", "done", c.packedAt, c.units+"켤레 · "+c.container+" · "+c.place, {actor:c.station, ref:c.id,
    event:event("pack.confirmed", id, e=>e.actorId === c.station && Math.abs(e.simTime-c.packedAt) < .01)});
  if (packed && !cartons.length) add("포장", "missing", so.packedAt, "포장 완료 · 상자 기록 없음", {ref:id});
  if (queue) add("포장", "now", queue.since, queue.count+"켤레 포장장 집결 · "+(resolved ? "포장 순서 대기" : "남은 라인 대기"), {ref:id});
  for (const s of jobs) add("포장", "now", s.activeJob.since, s.activeJob.count+"켤레 · "+packerWork(sim,s).state, {actor:s.id, ref:id});
  for (const h of sim.holds.exceptionHold) if (String(h.orderId) === id) add("예외 보류", "now", h.since, h.units+"켤레 · "+h.reason, {ref:h.cartonId || id});
  if (!packed && !queue && !jobs.length) add("포장", nothing ? "none" : "wait", null, nothing ? "피킹 기록이 0켤레라 포장 대상 없음" : "인계 후 진행", {ref:id});

  if (so.status === "SHIPPED") {
    const trucks = [...new Set(cartons.filter(c=>c.truck).map(c=>c.truck.truckId+" "+c.truck.trip+"회차"))];
    add("출고", "done", so.shippedAt, trucks.length ? trucks.join(", ") : "차량 기록 없음", {ref:id, event:event("ship.confirmed", id)});
  } else add("출고", nothing ? "none" : "wait", null, nothing ? "출고 대상 없음" : packed ? "차량 출발 대기" : "포장 완료 후 진행", {ref:id});

  // Timed rows in time order; the rest keep the business order at the end.
  rows.forEach((r,i)=>{r.index = i;});
  rows.sort((a,b)=>(a.time ?? Infinity)-(b.time ?? Infinity) || a.index-b.index);
  const lines = so.lines.filter(l=>!l.cancelled).length;
  const pickState = resolved ? "done" : so.pickedQty+so.shortQty > 0 ? "now" : "wait";
  return {id, rows, unreleased:Math.max(0,(so.expectedLines || 0)-lines), steps:[
    ["방출","done",so.releasedAt],
    ["피킹 "+(so.pickedQty+so.shortQty)+"/"+Math.max(so.expectedLines || 0,so.orderedQty)+(so.shortQty ? " (부족 "+so.shortQty+")" : ""),pickState,so.pickedAt],
    ["포장",packed ? "done" : nothing ? "none" : queue || jobs.length || cartons.length ? "now" : "wait",so.packedAt],
    ["출고",so.status === "SHIPPED" ? "done" : nothing ? "none" : "wait",so.shippedAt]
  ].map(([name,state,time])=>({name, time:time ?? null, state:state === "done" && !finite(time) && !nothing ? "missing" : state}))};
}

module.exports = {orderTimeline};
