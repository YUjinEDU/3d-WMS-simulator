// @ts-check
"use strict";
// What the person at a pack station is doing, in Korean. Works for all packing flows (docs/sim/packing-flow.md, packing-line.md).
const {packStepOf} = require("../sim/subsystems/packers");
const step = {box:"상자 준비", fill:"담기·검수", seal:"봉함", label:"송장 부착"};
const doing = {fetch:"상자 찾기", grab:"상자 꺼내기", return:"작업대로", collect:"상자 수거", load:"운반 준비",
  carry:"운반 중", place:"출고장 적재", back:"복귀", put:"컨베이어에 올리기"};

function packerWork(sim, st) {
  const w = st.packer, job = st.activeJob, cartons = w ? w.load.length : 0;
  const packing = job && (!w || w.phase === "pack");
  const waiting = st.outgoing?.length ? (sim.line ? "컨베이어 대기 " : "운반 대기 ")+st.outgoing.length+"상자" : "";
  if (!st.enabled && (!w || w.phase === "idle")) return {state:"대기", active:false, detail:sim.isOut(st.id) ? "작업 중단" : "미운영", order:null};
  if (packing) return {state:w ? step[packStepOf(job).key] : "포장", active:true, order:job.orderId,
    detail:job.count+"켤레 · "+Math.min(100,Math.round(100*job.elapsed/Math.max(1,job.duration)))+"%"};
  if (!w || w.phase === "idle") return {state:"대기", active:false, detail:waiting || "포장할 주문 없음", order:null};
  if (w.phase === "put" && w.waiting === "line") return {state:"컨베이어 대기", active:true, order:st.outgoing[0]?.orderId ?? null, detail:"컨베이어에 빈 자리 없음"};
  const to = w.bay ? "도크 "+w.bay : w.source >= 0 && w.source !== st.index ? "PK"+(w.source+1)+" 선반" : "";
  return {state:doing[w.phase], active:true, order:job?.orderId ?? null,
    detail:[cartons ? cartons+"상자" : job ? job.count+"켤레" : "",to].filter(Boolean).join(" · ")};
}

// A picker past its last pick: the table it has reserved, or its place in the line for one.
function tableNote(sim, p) {
  const T = sim.traffic;
  if (!T.packLine || !p.active || p.phase === "to_staging") return "";
  const table = T.tables.get(p.id), place = T.packLine.indexOf(p.id);
  return table !== undefined ? "PK"+(table+1)+" 예약" : place >= 0 ? "포장대 대기 "+(place+1)+"번째" : "";
}
// What a dock worker of the flow "line" is doing (docs/sim/packing-line.md).
const dockJob = {build:"상자 적재", close:"마감", move:"출고 레인으로 이송", load:"상차", home:"핸드 자키 제자리로", rest:"라인 끝으로"};
function dockWork(sim, w) {
  if (!w.job || w.phase === "idle") return {state:"대기", active:false, detail:"할 일 없음"};
  const load = w.rig && w.rig.load, waits = w.stood > 1 && w.blocker ? w.blocker+" 통과 대기" : "";
  return {state:dockJob[w.job], active:true, detail:[w.bay ? "도크 "+w.bay : w.place >= 0 ? sim.line.places[w.place].id : "",
    load ? load.id+" "+load.cartons.length+"상자" : w.carton ? w.carton.id : "",waits].filter(Boolean).join(" · ")};
}
const truckPhase = {away:"없음", called:"도착 예정", in:"진입 중", docked:"접안·서류 확인", work:"작업 중", closing:"문 닫는 중", leaving:"출발 대기", out:"나가는 중"};
module.exports = {packerWork, tableNote, step, dockWork, truckPhase};
