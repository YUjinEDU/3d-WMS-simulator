import { locationRows } from "./Inspector";
import { representative } from "../session/runLog";
import { packerWork, tableNote } from "../session/packerText";
import { orderTimeline } from "../session/orderTimeline";
import { orderTrace, destinationText, countText, noteText, recordText } from "../session/shipment";
import { explore, staffing, agreement, sameSetting, definitions } from "../session/findings";
import { initialOf } from "../session/recording";
import { stateOf, time, secs, phase, waitLabel } from "../session/labels";

// Render text nodes only, including order IDs, SKU and event descriptions.
const kinds = {picker:"피커", forklift:"지게차", packer:"포장 작업자", shuttle:"출고 장비"};
export { time, phase, stateOf, secs, waitLabel };
function row(key, values, detail, search="") {
  return {key:String(key), values, detail, search};
}
// Recorded as held up by someone, but moving out of the way rather than standing still.
export const waitReason = e => (e.stopped ? "" : "양보 이동 중 · ")+(waitLabel(e.reason) || "사유 기록 없음");
// What the record supports, and where it stops. "Waits for" is on record; why the last one is there is not.
const traceState = {cycle:"순환 대기", unrecorded:"근거 부족", unresolved:"근거 부족", free:"대기 중"};
export function traceText(w, id) {
  const {log} = w.timeline, {path,end,cycle} = log.trace(id);
  if (end === "none") return "";
  const last = path[path.length-1], moving = cycle.filter(c=>!log.current.get(c).stopped);
  const tail = {cycle:cycle.join(" → ")+" → "+cycle[0]+" 순환. "+(moving.length ? moving.join(", ")+" 양보 이동 중" : "서로를 기다리는 상태로 기록됨"),
    unrecorded:last+"의 차단 대상 기록 없음. 원인 미확인", unresolved:last+" 작업 중 아님. 더 추적할 수 없음",
    free:last+" 대기 기록 없음. 여기까지 확인"}[end];
  return (end === "cycle" ? "" : path.join(" → ")+" · ")+tail+
    (representative(log.current.get(id).reason) ? " · 통로나 대기열의 대표 한 명만 기록되는 규칙" : "");
}
function waits(w) {
  const {log} = w.timeline;
  return [...[...log.current.values()].sort((a,b)=>b.seconds-a.seconds), ...log.ended.slice().reverse()].map(e=>{
    const main = Object.entries(e.blockers).sort((a,b)=>b[1]-a[1])[0][0];
    const blocker = (e.open ? e.blockedBy : main) || null;
    return row(e.key,[e.id,e.id[0]==="P" ? "피커" : "지게차",e.open ? traceState[log.trace(e.id).end] : "관측 종료",blocker || "기록 없음",
      secs(e.seconds),w.zoneName(e.zone),e.order,time(e.start),waitReason(e)],
      {wait:e,actor:e.id,blocker:/^(P|FL)\d+$/.test(blocker) ? blocker : null,order:e.order});
  });
}
function workers(w) {
  const sim = w.sim;
  return w.timeline.getAgents().filter(a=>a.visible !== false || a.active).map(a=>{
    const picker = w.picking.pickers.find(p=>p.agentId===a.id);
    const f = sim.forklifts.find(f=>f.id===a.id);
    const station = sim.packStations.find(s=>s.id===a.id);
    const stop = picker?.active ? picker.orderedStops[picker.stopCursor] : null;
    const work = station && packerWork(sim,station);
    const order = stop?.orderId ?? work?.order;
    const loc = stop?.loc?.id || f?.tasks?.[0]?.target?.loc?.id || f?.pallet?.targetLoc?.id;
    const blocked = a.isBlocked || f?.isBlocked;
    const reason = blocked ? a.blockedReason || f?.blockedReason || "원인 미확인" : "";
    const blocker = blocked ? w.timeline.log.current.get(a.id)?.blockedBy : null;
    const state = a.dock ? a.statusText.split(" · ")[0] : blocked ? "교통 대기" : work ? work.state : !a.active ? "대기" : phase[picker?.phase] || "작업 중";
    return row(a.id,[a.id,a.dock ? "상하차 작업자" : kinds[a.kind] || "출고 장비",state,picker?.active ? picker.waveId : null,order,loc,
      a.dock ? a.statusText.split(" · ").slice(1).join(" · ") : waitLabel(reason) || (work ? work.detail : picker?.active ? tableNote(sim,sim.pickers.find(p=>p.id===a.id)) || picker.stopCursor+" / "+picker.orderedStops.length+" 지점" : f ? Math.round(f.batteryPct)+"%" : "")],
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
const found = {found:"후보",clear:"기준 미달",insufficient:"자료 부족"};
function findings(w) {
  const t = w.timeline, {sim} = w, view = explore(sim,t.log,t.findings.minutes);
  const repeat = currentRepeat(w);
  return [...view.findings,...staffing(repeat)].map(f=>{
    const n = f.id !== "staffing" && agreement(repeat,f.id,f.subject,sim.pickerCount);
    return row(f.key,[definitions[f.id].name,f.subject,found[f.status],f.value,f.numerator+" / "+f.denominator,
      f.id === "staffing" ? (repeat ? repeat.spec.seeds.length+"개 시드로 계산" : "반복 필요") :
        n ? n.runs+"회 중 "+n.over+"회 기준 이상, 같은 대상 "+n.same+"회" : "확인 전"],{finding:f,view},definitions[f.id].threshold);
  });
}
// Repeated runs only speak for the settings they were run with.
export function currentRepeat(w) {
  const {repeat} = w.timeline.findings;
  return repeat && sameSetting(repeat.initial,initialOf(w.sim,w.meta.strategy)) ? repeat : null;
}
export const views = {
  workers:{name:"작업자·장비",columns:["작업자 ID","구분","상태","웨이브","주문번호","지시 위치","진행 / 대기 사유"],rows:workers},
  waits:{name:"대기 분석",columns:["대기 주체","구분","상태","차단 대상","연속 대기","관련 구역","다음 주문","시작","사유"],rows:waits},
  orders:{totals:[3,4,5,6],name:"출고 주문",columns:["주문번호","웨이브","상태","접수","피킹","부족","포장","방출","출고"],rows:orders},
  tasks:{totals:[6,7],name:"피킹 작업",columns:["작업번호","주문번호","상태","담당","위치","SKU","지시","피킹"],rows:jobs},
  stock:{totals:[3,4,5,6],name:"위치별 재고",columns:["위치","단","상태","실제 수량","WMS 수량","예약","불일치 건수"],rows:inventory},
  refill:{name:"보충 지시",columns:["SKU","담당","상태","출발 위치","대표 도착 위치","출발 재고","도착 재고"],rows:refills},
  findings:{name:"이상 탐색",columns:["탐색 항목","대상","상태","측정값","분자 / 분모","다른 시드"],rows:findings},
  log:{name:"처리 이력",columns:["경과","담당","계층","이벤트","대상 ID","처리 내용"],rows:events}
};

function waitTotals(w) {
  const {log} = w.timeline, rows=[];
  for(const [name,map,label] of [["구역",log.by.zone,w.zoneName],["차단 대상",log.by.blocker,k=>k || "기록 없음"],["대기 주체",log.by.actor,k=>k]])
    for(const [key,r] of [...map].sort((a,b)=>b[1].seconds-a[1].seconds).slice(0,5))
      rows.push({values:[name,label(key),secs(r.seconds),(r.seconds/log.total*100).toFixed(1)+"%",r.count]});
  return rows;
}
const mark = {done:"완료",now:"진행 중",wait:"아직 아님",missing:"기록 누락",none:"해당 없음"};

export function detailRows(view,record,w,history) {
  const d=record.detail, {sim}=w;
  if(view==="waits") {
    const e=d.wait, {log}=w.timeline;
    const picker=e.open && sim.pickers.find(p=>p.id===e.id);
    const trip=picker ? new Set(picker.orderedStops.slice(picker.stopCursor).map(s=>s.orderId)).size : 0;
    return {heading:e.open ? traceText(w,e.id)+(trip ? " · 남은 배정 주문 "+trip+"건(지연 확정 아님)" : "") :
      "차단 대상별 "+Object.entries(e.blockers).map(([k,v])=>(k || "기록 없음")+" "+secs(v)).join(", "),
      note:"작업자별 대기 시간을 모두 더하면 "+secs(log.total)+"입니다. 아래는 같은 합을 구역, 차단 대상, 대기 주체로 나눠 본 것입니다.",
      more:"관측 "+time(log.startTick*.25)+"~"+time(log.time)+". 동시에 기다린 시간은 각각 더하며, 세 집계는 같은 합을 다르게 나눈 값이라 서로 더하지 않음"+
        (log.dropped ? " · 오래된 종료 이력 "+log.dropped+"건은 목록에서 제외, 합계에는 포함" : "")+(log.missed ? " · 관측하지 못한 구간 있음" : ""),
      columns:["집계","상위 5개","누적 대기","비중","건수"],rows:waitTotals(w)};
  }
  if(view==="findings") {
    const {finding:f,view:{window,missing}}=d, def=definitions[f.id];
    return {heading:def.name+" · "+f.subject+" · "+found[f.status]+" · "+f.value,
      note:f.status==="insufficient" ? "자료가 아직 부족해 판단하지 않았습니다." : f.status==="found" ?
        "기준("+def.threshold+")을 넘어 살펴볼 후보로 골랐습니다. 원인이라는 뜻은 아닙니다." : "기준("+def.threshold+")에 못 미칩니다.",
      more:["계산 · "+def.numerator+" "+f.numerator+" ÷ "+def.denominator+" "+f.denominator+"",
        f.id==="staffing" ? "관측 · 별도로 반복한 실행. 화면의 실행과 장애, 도중 조작은 포함하지 않음" :
          "관측 · "+time(window.from)+"~"+time(window.to)+", "+Math.round(window.seconds/60)+"분"+(missing.length ? ". 주의 "+missing.join(", ") : ""),
        ...(f.counter.length ? ["반례와 한계 · "+f.counter.join(" / ")] : [])].join("\n"),
      columns:f.evidence.length ? ["시각","근거","주문","담당","위치"] : null,
      rows:f.evidence.map(e=>({values:[time(e.time),e.text,e.order,e.actor,e.loc],time:e.time,actor:e.actor,loc:e.loc,
        target:e.actor ? {actor:e.actor} : e.order ? {order:e.order} : null}))};
  }
  if(view==="orders" && history) {
    const view=orderTimeline(sim,d.so.id,w.timeline.log);
    return {heading:view.steps.map(s=>s.name+" "+(s.time==null ? mark[s.state] : time(s.time))).join("  →  "),
      note:(view.unreleased ? "아직 방출되지 않은 라인 "+view.unreleased+"건 · " : "")+
        "주문·작업·배치·상자 번호로 연결된 기록만 표시. SKU나 시각이 같다는 이유로 연결하지 않음"+
        (w.timeline.log.missed ? " · 일부 사건은 보관되지 않음" : ""),
      columns:["시각","단계","상태","담당","위치","내용","기록 번호"],
      rows:view.rows.map(r=>({state:r.state,time:r.time,loc:r.loc,actor:r.actor,
        values:[time(r.time),r.stage,mark[r.state],r.actor,r.loc,r.text+(r.arrived!=null && r.arrived!==r.time ? " (도착 "+time(r.arrived)+")" : ""),
          r.ref+(r.event ? " · 사건 "+r.event : "")]}))};
  }
  if(view==="orders") {
    const so=d.so, bo=sim.wms.backorders.get(so.id+"-BO");
    const trace = orderTrace(sim,so.id), pairOf = new Map(trace.pairs.map(p=>[p.taskId,p]));
    const rows = so.lines.map(line=>{
      const t = sim.wms.pickTasks.get(line.taskId);
      const actor = t && sim.wms.pickBatches.get(t.batchId)?.actorId;
      const p = pairOf.get(line.taskId);
      return {values:[line.skuKey,t?.id,t?stateOf(t.status):"배정 전 부족",actor,t?.locId,line.qtyPicked,line.qtyShort,
        p && p.id+(p.record.wrongSku ? " ("+p.sku+")" : ""),p && p.picker+" · "+p.tote,p?.carton,p && [p.place,p.container].filter(Boolean).join(" · "),p && recordText[p.record.state]],
        loc:t?.locId,actor,drift:Boolean(p) && (p.record.wrongSku || p.record.state === "short" || p.record.state === "phantom")};
    });
    return {heading:"주문 "+so.id+"  /  방출 "+time(so.releasedAt)+"  →  피킹 "+time(so.pickedAt)+"  →  포장 "+time(so.packedAt)+"  →  출고 "+time(so.shippedAt)+
      (bo ? "  |  "+bo.id+" "+stateOf(bo.status)+" "+bo.qty+"켤레":""),
      note:"배송 "+destinationText(trace.destination)+"\n"+countText(trace)+(trace.detailed ? "\n"+noteText(trace) : ""),
      more:"실물 상자번호는 피킹 때 스캔한 번호이고, 스캔 방식이 아니면 피킹 작업번호로 만든 번호입니다. 작업번호로만 연결하며 SKU나 시각으로 짐작하지 않습니다. "+
        "데이터에 고객과 배송지가 없어 도크, 운송사, 트럭 회차까지만 표시합니다. 실물은 연구용 정보이고 역할별 화면에는 나오지 않습니다.",
      columns:["SKU","작업번호","처리 상태","담당","피킹 위치","전산 피킹","전산 부족","실물 상자","피커 · 토트","포장 상자","지금 위치","실물의 전산 기록"],rows};
  }
  if(view==="stock") return {heading:"위치 "+d.loc+"  /  보충은 SKU 전체 기준 · 단위 켤레",
    columns:["SKU","실제 수량","WMS 수량","예약","보충"],rows:locationRows(sim,d.loc).map(r=>({
      values:[r.key,r.physical,r.system,r.reserved,r.refill],drift:r.physical!==r.system
    }))};
  return {heading:d.summary || record.values.map((v,i)=>views[view].columns[i]+" "+(v??"—")).join("  ·  ")};
}
