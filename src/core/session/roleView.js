// @ts-check
"use strict";
const {stateOf, time, phase, waitLabel} = require("./labels");
const {verdict} = require("./scanText");

// What each role can know at this tick, as plain copied text. Allow-listed: every value is named here, so a new
// engine field never appears by itself. Physical stock, unnoticed mis-picks, true positions of others and engine
// waits are left out. This is a research lens on the same tick, not user accounts or access control.
const roles = {
  researcher:"연구자", picker:"피커", operator:"WMS 담당", supervisor:"관리자"
};
const QUIET = 600; // seconds without a confirmed line before a working picker is listed as an exception

const table = (id, title, columns, rows, note = "") => ({id, title, note, columns, rows});
const row = (values, task = null) => ({values:values.map(v=>v ?? "—"), task});
const count = (list, test) => list.reduce((n,x)=>n+(test(x) ? 1 : 0),0);

function pickerTables(sim, id) {
  const {wms} = sim, p = sim.pickers.find(p=>p.id === id);
  const batch = p.active ? wms.pickBatches.get(p.batchId) : null;
  const onTrip = batch && p.phase !== "to_staging";
  const queued = new Map((wms.delayedConfirms.get(id) || []).map(d=>[d.taskId,d.due === undefined ? "집품, 전송 대기" : "집품, WMS 반영 대기"]));
  const list = !onTrip ? [] : p.orderedStops.map((s,i)=>{
    const t = wms.pickTasks.get(p.stopTaskMap.get(i));
    const state = i > p.stopCursor || (i === p.stopCursor && p.phase !== "transfer") ? (i === p.stopCursor ? "다음 위치" : "남음") :
      i === p.stopCursor ? "작업 중" : queued.has(t.id) ? queued.get(t.id) : t.status === "SHORT" ? "부족 보고" : "확정";
    return row([i+1,t.locId,t.skuKey,t.qtyRequired,t.soId,state],t.id);
  });
  const read = onTrip && p.pda && p.pda.reads[p.pda.reads.length-1]; // the terminal's own screen, with scanRule "physical"
  const sent = {"pick.confirmed":"피킹 확정", "pick.short":"부족 보고", "task.completed":"배치 완료"};
  return [
    table("me","내 상태",["항목","내용"],[
      row(["작업자",id]), row(["하는 일",p.active ? phase[p.phase] : phase[p.phase] || "대기"]),
      row(["배치",onTrip ? batch.id : null]), row(["웨이브",onTrip ? batch.waveId : null]),
      row(["처리한 위치",onTrip ? p.stopCursor+" / "+list.length : null]),
      row(["멈춘 이유",p.active && p.isBlocked ? waitLabel(p.blockedReason) : null]),
      ...(sim.pda ? [row(["마지막 스캔",read && time(read.t)+" · "+(read.code || "읽지 못함")+" · "+verdict(read)])] : [])
    ],"멈춘 이유는 바로 앞에서 보이는 상황만 표시합니다."),
    table("list","내 피킹 지시",["순서","위치","SKU","수량","주문","처리"],list,"다른 피커의 지시와 전산 재고는 단말에 나오지 않습니다."),
    table("sent","내가 보낸 기록",["시각","기록","대상"],sim.bus.events.filter(e=>e.actorId === id && Object.hasOwn(sent,e.type)).slice(-50).reverse()
      .map(e=>row([time(e.simTime),sent[e.type],e.entityId],e.entityId)),"최근 사건 350건 안에서 최대 50건입니다.")
  ];
}

function operatorTables(sim) {
  const {wms} = sim, stock = [], refill = [];
  for (const cells of sim.trueInventory.locations.values()) for (const c of cells) {
    const recorded = wms.getSystemQty(c), held = sim.reserved.get(c) || 0; // the cell object is only a key here
    stock.push(row([c.loc.id,c.key,recorded,held,recorded-held]));
  }
  for (const f of sim.forklifts) if (f.service === "replenish") for (const t of f.tasks) refill.push(row([t.key,t.source.loc.id,t.target.loc.id,"진행",f.id]));
  for (const t of sim.replenishQueue) refill.push(row([t.key,t.source.loc.id,t.target.loc.id,"대기",null]));
  const last = new Map();
  for (const [task,at] of wms.confirmTimes) {
    const t = wms.pickTasks.get(task), actor = t && wms.pickBatches.get(t.batchId)?.actorId;
    if (actor && !(last.get(actor)?.at > at)) last.set(actor,{at,loc:t.locId});
  }
  const open = [...wms.pickBatches.values()].filter(b=>b.status === "IN_PROGRESS");
  return [
    table("orders","출고 주문",["주문번호","웨이브","상태","접수","피킹","부족","포장","방출","출고"],[...wms.salesOrders.values()].reverse()
      .map(o=>row([o.id,o.waveId,stateOf(o.status),o.orderedQty,o.pickedQty,o.shortQty,o.packedQty,time(o.releasedAt),time(o.shippedAt)]))),
    table("tasks","피킹 작업",["작업번호","주문번호","상태","담당","위치","SKU","지시","피킹","확정"],[...wms.pickTasks.values()].reverse()
      .map(t=>row([t.id,t.soId,stateOf(t.status),wms.pickBatches.get(t.batchId)?.actorId,t.locId,t.skuKey,t.qtyRequired,t.qtyPicked,time(wms.confirmTimes.get(t.id))],t.id)),
      "대기는 아직 확정이 들어오지 않았다는 뜻입니다. 이미 집었는지는 알 수 없습니다."),
    table("stock","전산 재고",["위치","SKU","전산 수량","예약","가용"],stock,"실물 수량과 다를 수 있습니다. 실사 전에는 차이를 알 수 없습니다."),
    table("workers","작업자 마지막 기록",["담당","진행 배치","남은 작업","마지막 확정","마지막 확정 위치"],open.map(b=>row([b.actorId,b.id,
      count(b.taskIds,t=>wms.pickTasks.get(t)?.status === "PENDING"),time(last.get(b.actorId)?.at),last.get(b.actorId)?.loc])),"현재 위치가 아니라 마지막으로 확정한 위치입니다."),
    table("refill","보충 지시",["SKU","출발 위치","도착 위치","상태","담당"],refill),
    table("counts","재고 실사",["실사번호","위치","SKU","상태","전산","실사","차이","완료"],[...wms.cycleCounts.values()].reverse().map(c=>{
      const done = c.completedAt != null;
      return row([c.id,c.locId,c.skuKey,done ? "완료" : "대기",c.systemQty,done ? c.countedQty : null,done ? c.variance : null,time(c.completedAt)]);
    }),"실사를 마친 위치만 차이를 표시합니다.")
  ];
}

function supervisorTables(sim) {
  const {wms} = sim, now = sim.simTime, waves = new Map(), staff = new Map();
  const batches = [...wms.pickBatches.values()], tasks = [...wms.pickTasks.values()], orders = [...wms.salesOrders.values()];
  const open = new Map(batches.filter(b=>b.status === "IN_PROGRESS").map(b=>[b.actorId,b]));
  for (const t of tasks) {
    const b = wms.pickBatches.get(t.batchId);
    if (!waves.has(b.waveId)) waves.set(b.waveId,{total:0,done:0,short:0,wait:0});
    if (!staff.has(b.actorId)) staff.set(b.actorId,{done:0,short:0,last:null});
    const w = waves.get(b.waveId), s = staff.get(b.actorId), at = wms.confirmTimes.get(t.id);
    w.total++;
    if (t.status === "PICKED") { w.done++; s.done++; } else if (t.status === "SHORT") { w.short++; s.short++; } else if (t.status === "PENDING") w.wait++;
    if (at != null && !(s.last > at)) s.last = at;
  }
  const exceptions = [];
  for (const b of open.values()) {
    const since = Math.max(b.createdAt,staff.get(b.actorId)?.last ?? 0);
    if (now-since >= QUIET) exceptions.push(row(["확정 없음",b.actorId,Math.floor((now-since)/60)+"분째 확정 기록 없음",time(since)]));
  }
  for (const o of orders) if (o.status !== "SHIPPED" && o.status !== "CANCELLED" && now > o.dueAt)
    exceptions.push(row(["납기 경과",o.id,stateOf(o.status)+" · "+Math.floor((now-o.dueAt)/60)+"분 경과",time(o.dueAt)]));
  for (const b of wms.backorders.values()) if (b.releasedAt == null) exceptions.push(row(["재고 대기",b.id,b.skuKey+" "+b.qty+"켤레",time(b.createdAt)]));
  // Pairs that went missing without a record are not on anyone's list: only holds booked against an order are.
  for (const h of [...sim.holds.exceptionHold.filter(h=>h.orderId),...sim.holds.cancelReturnHold,...sim.holds.receivingHold])
    exceptions.push(row(["보류",h.orderId || h.skuKey,h.units+"켤레 확인 필요",time(h.since)]));
  for (const t of tasks) if (t.status === "SHORT") exceptions.push(row(["피킹 부족",t.soId,t.locId+" · "+t.skuKey,null],t.id));
  const state = s => count(orders,o=>o.status === s);
  return [
    table("summary","주문 집계",["항목","건수"],[row(["방출 주문",orders.length]),row(["처리 중",state("OPEN")]),row(["피킹 마감, 포장 전",state("PICKED")]),
      row(["포장 완료, 출고 전",state("PACKED")]),row(["출고 완료",state("SHIPPED")]),row(["부족이 있는 주문",count(orders,o=>o.shortQty > 0)]),
      row(["실사 대기",count([...wms.cycleCounts.values()],c=>c.status === "PENDING")])],"전산 기록만 집계합니다."),
    table("exceptions","예외",["구분","대상","내용","시각"],exceptions,"확정 없음은 진행 중인 배치에서 "+QUIET/60+"분 이상 확정이 없는 경우입니다. 이유는 기록만으로 알 수 없습니다."),
    table("waves","웨이브 진행",["웨이브","배정 라인","확정","부족","미확정"],[...waves].reverse().map(([id,w])=>row([id,w.total,w.done,w.short,w.wait]))),
    table("staff","작업자 실적",["담당","확정 라인","부족 보고","마지막 확정","진행 배치"],[...staff].sort().map(([id,s])=>row([id,s.done,s.short,time(s.last),open.get(id)?.id])),
      "작업 난이도와 이동 거리는 반영하지 않은 건수입니다.")
  ];
}

function roleView(sim, role, subject) {
  if (role === "researcher" || !Object.hasOwn(roles,role)) throw Error("역할 화면을 만들 수 없습니다.");
  if (role === "picker" && !sim.pickers.some(p=>p.id === subject)) throw Error("피커를 선택하세요.");
  const tables = role === "picker" ? pickerTables(sim,subject) : role === "operator" ? operatorTables(sim) : supervisorTables(sim);
  return {role, subject:role === "picker" ? subject : null, time:sim.simTime, tables};
}
module.exports = {roles, roleView};
