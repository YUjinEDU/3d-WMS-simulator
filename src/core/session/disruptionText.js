// @ts-check
"use strict";
// Wording for disturbances. What the engine does with each is in sim/subsystems/disruptions.js.
const kinds = {
  aisle:{name:"통로 폐쇄", affected:"넘긴 라인", rule:"안에 있던 피커는 그 통로의 작업을 마치고 나옵니다. 이동 중이던 피커는 다음 복도에서 남은 경로를 다시 받고, 닫힌 통로의 라인은 해제 후 새 배치로 나갑니다. 이미 지시받은 지게차 작업은 마칩니다."},
  picker:{name:"피커 이탈", affected:"넘긴 라인", rule:"통로 안이면 나온 뒤 중앙 복도에서 남은 라인을 넘깁니다. 이미 집은 물건은 직접 포장장에 내리고 빠집니다. 넘긴 라인은 다른 피커가 우선 받습니다."},
  forklift:{name:"지게차 고장", affected:"멈춘 작업", rule:"그 자리에 멈춥니다. 통로 안이면 통로도 막힙니다. 해제되면 하던 작업을 이어서 합니다. 견인이나 대체 투입은 없습니다."},
  station:{name:"포장대 중지", affected:"되돌린 켤레", rule:"포장 중이던 물건은 대기열로 돌아가 다른 포장대가 맡습니다. 피커는 그 자리에 계속 내려놓을 수 있습니다."},
  stock:{name:"SKU 재고 차이", affected:"사라진 켤레", unit:"켤레", rule:"예약되지 않은 실물을 기록 없이 피킹 위치에서 치웁니다. 전산 수량은 그대로입니다. 해제되면 제자리로 돌아오고 그 위치를 실사합니다."},
  burst:{name:"주문 급증", affected:"방출 웨이브", unit:"웨이브", rule:"다음 웨이브를 한꺼번에 앞당겨 방출합니다. 새 주문을 만들지는 않습니다. 앞당긴 웨이브의 피킹이 모두 끝나면 회복으로 봅니다."},
  wms:{name:"WMS 응답 중단", affected:"밀린 확정", rule:"피킹 확정은 단말에 쌓이고 배치 지시·완료, 포장 검수, 관리자 승인이 멈춥니다. 진행 중인 피킹과 지게차 작업은 계속합니다. 부족 보고는 멈추지 않습니다."},
  lag:{name:"WMS 확정 지연", affected:"늦은 확정", unit:"초", rule:"WMS는 응답하지만 피킹 확정이 보낸 뒤 정한 시간이 지나야 반영됩니다. 배치 지시, 포장 검수, 관리자 승인은 계속합니다. 피커는 하역을 마친 뒤 자기 확정이 모두 반영될 때까지 배치 완료를 기다립니다. 해제해도 이미 보낸 확정은 원래 시각에 반영됩니다."}
};
const states = {scheduled:"예약", active:"진행 중", recovering:"회복 중", recovered:"회복 완료", cancelled:"취소"};
const minutes = ticks => +(ticks/240).toFixed(1);
// v is a command value or an event from the engine.
function describe(v, zoneName = x=>x) {
  const k = kinds[v.kind], target = v.kind === "aisle" ? zoneName(v.target) : v.target;
  return k.name+(target ? " "+target : "")+(v.amount ? " "+v.amount+k.unit : "");
}
module.exports = {kinds, states, minutes, describe};
