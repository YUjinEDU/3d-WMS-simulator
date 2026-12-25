// @ts-check
"use strict";
// Korean labels for recorded values, shared by the browser views and the Node-tested projections.
const status = {OPEN:"처리 중", PICKED:"피킹 마감", PACKED:"포장 완료", SHIPPED:"출고 완료",
  PENDING:"대기", SHORT:"부족", SKIPPED:"건너뜀", CANCELLED:"취소", WAITING_STOCK:"재고 대기"};
const stateOf = s => status[s] || s;
const time = s => s == null ? "—" : Math.floor(s/60)+":"+String(Math.floor(s%60)).padStart(2,"0");
const secs = n => n < 1 ? "1초 미만" : Math.floor(n).toLocaleString("ko-KR")+"초";
const phase = {setup:"준비",travel:"이동",pick:"피킹",picking:"피킹",transfer:"피킹",unload:"하역",
  queue_unload:"하역 대기",to_staging:"복귀",break:"휴식",off_shift:"근무 종료",idle:"대기"};
// Why the autonomous move rule (sim/movement/autonomy.js) holds a picker or turns a way down.
const moveWhy = {
  spot:"작업 자리가 비기를 기다림", oncoming:"마주 오는 피커를 먼저 보냄", pace:"앞 피커와 속도를 맞춤", beside:"옆줄이 차 있음",
  rejoin:"지나간 뒤 돌아올 자리가 없음", mouth:"통로 입구를 비우기를 기다림", full:"통로 인원이 다 참",
  ahead:"앞 피커 뒤에서 기다림", slower:"앞 피커가 느리게 감", taken:"앞이 막힘", later:"조금 더 간 뒤 옮길 예정",
  pass:"앞 피커를 지나감", rackSide:"작업할 랙이 왼쪽", keepRight:"우측통행으로 돌아감",
  rack:"랙에 닿음", person:"사람이나 장비와 가까움"
};
const waiting = {
  "give way at aisle end":"통로 끝에서 양보", "clear vehicle approach":"차량 진입 대기",
  "turning in aisle":"통로 내 방향 전환", "aisle closed":"통로 폐쇄로 대기", "out of service":"고장으로 정지", "packing queue":"포장 대기", waiting:"대기",
  "backing off (wait cycle)":"교착 해소를 위한 후진", "yielding (backoff)":"후진하며 양보", "acknowledging yield":"양보 요청 확인"
};
function waitLabel(reason) {
  const lane = /^two-lane aisle: (\w+) \((.+)\)$/.exec(reason);
  if (lane) return moveWhy[lane[1]]+(/^[PF]/.test(lane[2]) ? " ("+lane[2]+")" : "");
  return waiting[reason] || reason.replace(/^corner: null$/, "모퉁이에서 자리 대기").replace(/^corner: (.+)$/, "모퉁이에서 $1 대기").replace(/^yield to (.+)$/, "$1에 양보")
    .replace(/^queued behind (.+)$/, "$1 뒤에서 대기")
    .replace(/^aisle queue /, "통로 진입 대기 ").replace(/^aisle busy \((.+)\)$/, "$1 통로 사용 중")
    .replace(/^waiting for (.+) to clear aisle$/, "$1 통로 이탈 대기").replace(/^forklift (.+) in aisle$/, "통로 안 $1 작업 중")
    .replace(/^refuge for forklift (.+)$/, "$1 통과할 때까지 대피").replace(/^refuge of (.+) in aisle mouth$/, "통로 입구에 $1 대피 중")
    .replace(/^route reserved by (.+)$/, "$1 경로 예약");
}
module.exports = {stateOf, time, secs, phase, waitLabel, moveWhy};
