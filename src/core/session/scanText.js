// @ts-check
"use strict";
// What the terminal of one picker shows at this tick, in words: for the PDA window, the picker's own screen and the
// experiment table. Reads the sim, never changes it. Only what the terminal, the paper list and the WMS's answers tell
// the worker: which box really is in the hand (p.held), that a read is about to fail (pda.fault), physical stock and what
// the others do are left out. With the original scan rule there is no read to show, only the line and its confirmation.
const {time, phase} = require("./labels");

const STEPS = [["approach","집기"],["held","꺼내기"],["scan","스캔"],["place","담기"]];
const HISTORY = 8; // lines
const refusal = {
  turned:"라벨을 읽지 못함", shelf:"선반 위치표를 읽음", sku:"지시와 다른 상품",
  task:"이미 끝났거나 취소된 작업", device:"다른 단말에 배정된 작업", quantity:"지시 수량을 이미 채움", reservation:"이 주문에 예약된 상자가 아님"
};
const verdict = r => r.result === "ok" ? "지시와 일치" : refusal[r.why];
const sent = {"pick.confirmed":"WMS 확정", "pick.short":"부족 보고", "task.completed":"배치 완료"};

// [what is being done, tone]. tone: "" | "now" | "good" | "bad"
function doing(p, d, noScan) {
  if (!d) return p.phase === "transfer" ? ["피킹 중","now"] : null;
  const again = d.attempt > 0;
  switch (d.stage) {
    case "approach": return [again ? "맞는 상자를 다시 찾는 중" : "상자를 찾아 집는 중","now"];
    case "held": return ["상자를 손에 들고 꺼내는 중","now"];
    case "scan": return [again ? "바코드를 다시 읽는 중" : "바코드를 읽는 중","now"];
    case "retry": return d.why === "sku" ? ["불일치 · 상자를 선반에 돌려놓는 중","bad"] : ["판독 실패 · 다시 겨누는 중","bad"];
    case "place": return [noScan ? "토트에 담는 중" : "일치 · 토트에 담는 중",noScan ? "now" : "good"];
    default: return d.result === "short" ? ["빈 선반 · 부족으로 보고함","bad"] : ["이 줄을 마침","good"];
  }
}
// The lines of the trip and how far the WMS has them.
function syncOf(sim, p, batch) {
  const {wms} = sim, late = wms.delayedConfirms.get(p.id) || [], held = late.filter(c=>c.due === undefined).length;
  let last, confirmed = 0;
  for (const id of batch ? batch.taskIds : []) {
    const at = wms.confirmTimes.get(id);
    if (at !== undefined) { confirmed++; if (!(last > at)) last = at; }
  }
  return {held, under:late.length-held, confirmed, last};
}
function history(sim, p) {
  const where = id => { const t = sim.wms.pickTasks.get(id); return t ? t.locId+" · " : ""; };
  const reads = !p.pda ? [] : p.pda.reads.map(r=>({at:r.t, order:0, text:where(r.taskId)+(r.code ? r.code+" · " : "")+verdict(r), tone:r.result === "ok" ? "good" : "bad"}));
  const events = sim.bus.events.filter(e=>e.actorId === p.id && Object.hasOwn(sent,e.type))
    .map(e=>({at:e.simTime, order:1, text:where(e.entityId)+sent[e.type], tone:e.type === "pick.short" ? "bad" : ""}));
  return [...reads,...events].sort((a,b)=>a.at-b.at || a.order-b.order).slice(-HISTORY).map(({at,text,tone})=>({time:time(at),text,tone}));
}

function terminalView(sim, id) {
  const p = sim.pickers.find(p=>p.id === id);
  if (!p) return null;
  const {wms} = sim, batch = p.active ? wms.pickBatches.get(p.batchId) : null, trip = Boolean(batch) && p.phase !== "to_staging";
  const task = trip ? wms.pickTasks.get(p.stopTaskMap.get(p.stopCursor)) : undefined, paper = trip && p.activeChannel === "paper_list";
  const d = task && p.pda && p.phase === "transfer" && p.pda.batchId === p.batchId && p.pda.stopCursor === p.stopCursor ? p.pda : null;
  const noScan = paper || Boolean(d && d.unscanned), sync = syncOf(sim,p,trip ? batch : null), sku = d && d.code && sim.pda.products.get(d.code);
  const [state,tone] = task && doing(p,d,noScan) || [task && p.phase === "travel" ? "다음 위치로 이동" : !p.active ? "배정된 작업 없음" : trip && p.phase === "travel" ? "포장장으로 이동" : phase[p.phase] || "대기",""];
  const at = d ? STEPS.findIndex(([key])=>key === (d.stage === "retry" ? "scan" : d.stage)) : -1, short = d && d.result === "short";
  const rows = !task ? [] : [
    ["주문",task.soId],["위치",task.locId],["상품",task.skuKey],
    ...(sim.pda && !paper ? [["확인할 코드",sim.pda.codes.get(task.skuKey)]] : []),
    ["읽은 코드",paper ? "종이 목록이라 스캔하지 않음" : !sim.pda ? "기존 방식은 판독을 기록하지 않음" : d && d.unscanned && d.stage === "place" ? "스캔하지 않고 담음" :
      !d || (!d.attempt && !short) ? "아직 읽지 않음" : short ? "선반이 비어 읽지 않음" : !d.code ? "읽지 못함" : d.code+(sku === task.skuKey ? "" : " · "+(sku || "선반 위치표"))],
    ...(d && d.attempt ? [["판정",verdict(d)+(d.attempt > 1 ? " · "+d.attempt+"번째" : "")]] : []),
    ["담을 칸","토트 "+p.allocator.peekSlotFor(task.soId).tote.label]
  ];
  return {
    id, device:p.deviceId, mode:paper ? "종이 목록" : sim.pda ? "상자 확인" : "기존 방식", state, tone, rows,
    steps:!d ? [] : STEPS.map(([key,name],i)=>({name, state:(short && key !== "approach") || (noScan && key === "scan") ? "skipped" : d.stage === "done" || i < at ? "past" : i === at ? "now" : ""})),
    done:trip ? p.stopCursor : 0, total:trip ? p.orderedStops.length : 0,
    sync:[trip && "확정 "+sync.confirmed, sync.held && (paper ? "배치 끝에 입력할 줄 " : "전송 대기 ")+sync.held, sync.under && "WMS 반영 대기 "+sync.under, sync.last !== undefined && "마지막 확정 "+time(sync.last)].filter(Boolean).join(" · "),
    late:sync.held+sync.under > 0, history:history(sim,p)
  };
}
// Changes whenever the picker comes to the next stage, for playing one stage at a time.
const scanStage = (sim, id) => {
  const d = sim.pickers.find(p=>p.id === id)?.pda;
  return d ? [d.batchId,d.stopCursor,d.stage,d.attempt].join() : "";
};
// One line for a whole run.
const scanLine = s => "판독 "+s.reads+" · 거절 "+s.refused+(s.refused ? " (라벨 "+s.turned+", 위치표 "+s.shelf+", 다른 상품 "+s.sku+")" : "")+
  " · 빈 선반 "+s.shorts+" · 스캔 없이 담음 "+(s.unscanned+s.paper);
module.exports = {terminalView, scanStage, scanLine, verdict};
