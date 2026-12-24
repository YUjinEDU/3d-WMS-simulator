"use strict";
// Wording for the replaceable work rules: planning/workRules.js, and faceSelection.js for facePolicy.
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
    text:"실사 요청이 밀렸을 때 어느 위치부터 셀지. 12초마다 최대 두 곳을 셉니다."}
};
const isRule = key => Object.hasOwn(rules,key);
// How often the rule mattered in the measured arm. A rule that never had two candidates cannot make a difference.
function useText(use) {
  if (!use) return "후보가 둘 이상인 적이 없어 규칙이 쓰이지 않음";
  return "후보가 둘 이상이던 "+use.asked+"회 중 "+use.changed+"회 순서를 바꿈"+
    (use.refused ? ". 잘못된 답 "+use.refused+"회는 기본 순서로 처리" : "");
}
module.exports = {rules, isRule, useText, original};
