// @ts-check
"use strict";
// Wording for the replaceable work rules: planning/workRules.js, and faceSelection.js for facePolicy.
// fixed: chosen when a run starts and never changed in it.
const original = "original";
const rules = {
  facePolicy:{name:"피킹 위치", options:{[original]:"기존 위치 순서","recorded-first":"전산 가용량 우선"},
    text:"한 SKU가 여러 위치에 있을 때 어디서 집을지. 전산 가용량은 WMS 수량에서 피킹 예약을 뺀 값입니다."},
  batchRule:{name:"배치 묶기", options:{[original]:"주문 순서대로","near-aisles":"가까운 통로끼리"},
    text:"한 웨이브의 주문을 어떤 순서로 트롤리에 채울지. 트롤리 용량과 주문을 나누지 않는 규칙은 그대로입니다."},
  assignRule:{name:"피커 배정", options:{[original]:"번호순","least-lines":"확정 라인이 적은 순"},
    text:"빈 피커가 둘 이상일 때 누구에게 다음 배치를 줄지. 자동 방출 중에는 비는 즉시 배정되어 차이가 거의 없습니다."},
  refillRule:{name:"보충 순서", options:{[original]:"요청 순서","shortage-first":"부족 보고가 많은 SKU 먼저"},
    text:"지게차가 어느 통로의 보충부터 할지. 급한 입고 적치와 통로 충돌 판단은 엔진이 먼저 합니다."},
  packRule:{name:"포장 순서", options:{[original]:"도착 순서","due-first":"납기 빠른 순"},
    text:"포장장에 모인 주문 중 무엇부터 포장할지. 아직 다 모이지 않은 주문은 건너뜁니다."},
  countRule:{name:"재고 실사 순서", options:{[original]:"요청 순서","busy-first":"피킹 지시가 많은 위치 먼저"},
    text:"실사 요청이 밀렸을 때 어느 위치부터 셀지. 12초마다 최대 두 곳을 셉니다."},
  moveRule:{name:"피커 이동 방식", fixed:true, options:{[original]:"기존 이동",autonomous:"자율 이동","autonomous-styles":"자율 이동 + 개인차"},
    text:"자율 이동은 폭이 충분한 통로(I 통로 서편)에서 멈춘 피커를 지나가고, 마주 보고 비켜 가고, 모퉁이를 곡선으로 돕니다. 개인차는 기다리는 시간, 간격, 회전 반경만 피커마다 다르게 합니다. 실행 도중에는 바꿀 수 없습니다."},
  liftRule:{name:"지게차 보충", fixed:true, options:{[original]:"기존 일괄 보충","two-stop":"상단 인출 후 하단 적재"},
    text:"출발 랙에서 한 번에 한 케이스(최대 6켤레)를 인출하고, 하강 후 운반해 목적지에 내려놓습니다. 운반 중인 수량과 승강 시간이 반영됩니다."},
  scanRule:{name:"피킹 스캔", fixed:true, options:{[original]:"기존 방식",physical:"PDA로 상자 확인"},
    text:"PDA로 상자 확인은 손에 든 상자의 바코드를 읽어 작업 지시와 맞을 때만 카트에 담습니다. 다른 상품이면 선반에 돌려놓고, 선반이 비었으면 부족으로 보고합니다. 실행 도중에는 바꿀 수 없습니다."}
};
const isRule = key => Object.hasOwn(rules,key);
// How often the rule mattered in the measured arm. A rule that never had two candidates cannot make a difference.
function useText(use) {
  if (!use) return "후보가 둘 이상인 적이 없어 규칙이 쓰이지 않음";
  return "후보가 둘 이상이던 "+use.asked+"회 중 "+use.changed+"회 순서를 바꿈"+
    (use.refused ? ". 잘못된 답 "+use.refused+"회는 기본 순서로 처리" : "");
}
module.exports = {rules, isRule, useText, original};
