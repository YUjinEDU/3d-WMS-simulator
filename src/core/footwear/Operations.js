import { locationRows } from "./Inspector";

// Render text nodes only, including order IDs, SKU and event descriptions.
const status = {OPEN:"처리 중", PICKED:"피킹 마감", PACKED:"포장 완료", SHIPPED:"출고 완료",
  PENDING:"대기", SHORT:"부족", SKIPPED:"건너뜀", CANCELLED:"취소", WAITING_STOCK:"재고 대기"};
const time = s => s == null ? "—" : Math.floor(s/60)+":"+String(Math.floor(s%60)).padStart(2,"0");
const kinds = {picker:"피커", forklift:"지게차", packer:"포장대", shuttle:"출고 장비"};
export const phase = {setup:"준비",travel:"이동",pick:"피킹",picking:"피킹",transfer:"이송",unload:"하역",
  queue_unload:"하역 대기",to_staging:"복귀",break:"휴식",off_shift:"근무 종료",idle:"대기"};
const stateOf = s => status[s] || s;
function row(key, values, detail, search="") {
  return {key:String(key), values, detail, search};
}
const waiting = {
  "give way at aisle end":"통로 끝에서 양보", "clear vehicle approach":"차량 진입 대기",
  "turning in aisle":"통로 내 방향 전환", "packing queue":"포장 대기", waiting:"대기",
  "backing off (wait cycle)":"교착 해소를 위한 후진"
};
export function waitLabel(reason) {
  return waiting[reason] || reason.replace(/^yield to (.+)$/, "$1에 양보")
    .replace(/^queued behind (.+)$/, "$1 뒤에서 대기")
    .replace(/^aisle queue /, "통로 진입 대기 ").replace(/^route reserved by (.+)$/, "$1 경로 예약");
}
function workers(w) {
  const sim = w.sim;
  return w.timeline.getAgents().filter(a=>a.visible !== false || a.active).map(a=>{
    const picker = w.picking.pickers.find(p=>p.agentId===a.id);
    const f = sim.forklifts.find(f=>f.id===a.id);
    const station = sim.packStations.find(s=>s.id===a.id);
    const stop = picker?.active ? picker.orderedStops[picker.stopCursor] : null;
    const order = stop?.orderId ?? station?.activeJob?.orderId;
    const loc = stop?.loc?.id || f?.tasks?.[0]?.target?.loc?.id || f?.pallet?.targetLoc?.id;
    const blocked = a.isBlocked || f?.isBlocked;
    const reason = blocked ? a.blockedReason || f?.blockedReason || "원인 미확인" : "";
    const ws = sim.traffic.waitState.get(a.id);
    const blocker = blocked && ws?.blockedFor>0 && ws.reason===reason ? ws.blockedBy : null;
    const state = blocked ? "교통 대기" : !a.active ? "대기" : phase[picker?.phase] || "작업 중";
    return row(a.id,[a.id,kinds[a.kind] || "출고 장비",state,picker?.active ? picker.waveId : null,order,loc,
      waitLabel(reason) || (picker?.active ? picker.stopCursor+" / "+picker.orderedStops.length+" 지점" : f ? Math.round(f.batteryPct)+"%" : "")],
      {actor:a.id,order,loc,blocker,summary:a.statusText});
  });
}
function orders(w) {
  const list=[];
  for (const so of w.sim.wms.salesOrders.values()) {
    list.push(row(so.id,[so.id,so.waveId,stateOf(so.status),so.orderedQty,so.pickedQty,so.shortQty,
      so.packedQty,time(so.releasedAt),time(so.shippedAt)],{so},so.lines.map(l=>l.skuKey).join(" ")));
  }
  return list.reverse();
}
function inventory(w) {
  const sim=w.sim, list=[];
  for(const [id,cells] of sim.trueInventory.locations) {
    let physical=0, system=0, reserved=0, diff=0;
    for(const cell of cells) {
      const recorded=sim.wms.getSystemQty(cell);
      physical+=cell.qty;
      system+=recorded;
      reserved+=sim.reserved.get(cell)||0;
      if(recorded!==cell.qty) diff++;
    }
    list.push(row(id,[id,cells[0]?.loc.level,diff?"불일치":"일치",physical,system,reserved,diff],{loc:id},
      cells.map(c=>c.key).join(" ")));
  }
  return list;
}
function refills(w) {
  const list=[];
  const add = (task,actor) => list.push(row(task.key,[task.key,actor||"—",actor?"진행":"대기",task.source.loc.id,
    task.target.loc.id,task.source.qty,task.target.qty],{actor,loc:task.target.loc.id,from:task.source.loc.id}));
  for(const f of w.sim.forklifts) if(f.service==="replenish") for(const task of f.tasks) add(task,f.id);
  for(const task of w.sim.replenishQueue) add(task,null);
  return list;
}
function events(w) {
  return w.sim.bus.recentEvents(350).reverse().map(e=>row(e.id,
    [time(e.simTime),e.actorId,e.layer,e.type,e.entityId,e.detail],{event:e,summary:e.detail}));
}
function jobs(w) {
  const list=[];
  for(const t of w.sim.wms.pickTasks.values()) {
    const actor = w.sim.wms.pickBatches.get(t.batchId)?.actorId;
    list.push(row(t.id,[t.id,t.soId,stateOf(t.status),actor,t.locId,t.skuKey,t.qtyRequired,t.qtyPicked],
      {actor,loc:t.locId,order:t.soId}));
  }
  return list.reverse();
}
export const views = {
  workers:{name:"작업자·장비",columns:["작업자 ID","구분","상태","웨이브","주문번호","지시 위치","진행 / 대기 사유"],rows:workers},
  orders:{totals:[3,4,5,6],name:"출고 주문",columns:["주문번호","웨이브","상태","접수","피킹","부족","포장","방출","출고"],rows:orders},
  tasks:{totals:[6,7],name:"피킹 작업",columns:["작업번호","주문번호","상태","담당","위치","SKU","지시","피킹"],rows:jobs},
  stock:{totals:[3,4,5,6],name:"위치별 재고",columns:["위치","단","상태","실제 수량","WMS 수량","예약","불일치 건수"],rows:inventory},
  refill:{name:"보충 지시",columns:["SKU","담당","상태","출발 위치","대표 도착 위치","출발 재고","도착 재고"],rows:refills},
  log:{name:"처리 이력",columns:["경과","담당","계층","이벤트","대상 ID","처리 내용"],rows:events}
};

export function detailRows(view,record,sim) {
  const d=record.detail;
  if(view==="orders") {
    const so=d.so, bo=sim.wms.backorders.get(so.id+"-BO");
    const rows = so.lines.map(line=>{
      const t = sim.wms.pickTasks.get(line.taskId);
      const actor = t && sim.wms.pickBatches.get(t.batchId)?.actorId;
      return {values:[line.skuKey,t?.id,t?stateOf(t.status):"배정 전 부족",actor,t?.locId,line.qtyPicked,line.qtyShort],loc:t?.locId,actor};
    });
    return {heading:"주문 "+so.id+"  /  방출 "+time(so.releasedAt)+"  →  피킹 "+time(so.pickedAt)+"  →  포장 "+time(so.packedAt)+"  →  출고 "+time(so.shippedAt)+
      (bo ? "  |  "+bo.id+" "+stateOf(bo.status)+" "+bo.qty+"켤레":""),
      columns:["SKU","작업번호","처리 상태","담당","피킹 위치","피킹","부족"],rows};
  }
  if(view==="stock") return {heading:"위치 "+d.loc+"  /  보충은 SKU 전체 기준 · 단위 켤레",
    columns:["SKU","실제 수량","WMS 수량","예약","보충"],rows:locationRows(sim,d.loc).map(r=>({
      values:[r.key,r.physical,r.system,r.reserved,r.refill],drift:r.physical!==r.system
    }))};
  return {heading:d.summary || record.values.map((v,i)=>views[view].columns[i]+" "+(v??"—")).join("  ·  ")};
}
