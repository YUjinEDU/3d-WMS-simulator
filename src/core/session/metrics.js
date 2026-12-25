// @ts-check
"use strict";

// Commands apply at a tick boundary. A count changed at tick n affects tick n+1.
function metrics(sim, recording) {
  const end = sim.tickCount;
  let pickerTicks = 0, count = recording.initial.pickers, last = 0;
  for (const a of recording.commands) {
    if (a.type !== "pickers") continue;
    pickerTicks += (a.tick-last)*count;
    last = a.tick;
    count = a.value;
  }
  pickerTicks += (end-last)*count;
  const staffed = end ? pickerTicks / end * sim.simTime : 0;
  const t = sim.timeSplit;
  const active = t.travel + t.search + t.pick + t.setup + t.other + t.wait;
  const k = sim.getKpis();
  const rate = sec => sec > 0 ? +(k.inventory.picked*3600/sec).toFixed(2) : null;
  return [
    ["elapsed_s", "경과 시간", sim.simTime, "초", "시뮬레이션 시작부터 현재까지"],
    ["picked", "실물 피킹", k.inventory.picked, "켤레", "실물 재고 모듈이 집계한 피킹 수량"],
    ["short", "부족", k.inventory.short, "라인", "피킹할 수 없었던 누적 라인"],
    ["active_rate_v1", "활동 인시당 피킹", rate(active), "켤레/인시", "피킹 수량 ÷ 이동·준비·작업·대기 등 누적 활동 인시"],
    ["staffed_rate_v1", "설정 인시당 피킹", rate(staffed), "켤레/인시", "피킹 수량 ÷ 구간별 설정 인원 × 시간의 합. 준비 구간 포함"],
    ["wait_s", "피커 대기", +t.wait.toFixed(2), "초", "피커별 대기 시간의 합"],
    ["packed", "포장 완료", sim.wms.metrics.ordersPacked, "주문", "WMS에서 포장 완료한 누적 주문"],
    ["shipped", "출고 완료", sim.wms.metrics.ordersShipped, "주문", "WMS에서 출고 처리한 누적 주문"],
    ["drift", "불일치", sim.wms.computeInventoryAccuracy().driftRecords, "건", "실제와 기록이 다른 위치별 SKU 레코드 수"]
  ];
}
module.exports = {metrics};
