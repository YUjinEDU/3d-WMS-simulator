import { stockSeedOf } from "../sim/parameters";
import { locationRows } from "./Inspector";

// Capture on demand. Never keep live engine references in a shared report.
export function captureObservation(timeline, depot, build, followId) {
  const { sim } = timeline;
  const { config } = sim;
  const agents = timeline.getAgents();
  const focus = agents.find(a => a.id === followId);
  const lines = [
    "WMS 현장 관찰 기록 v1 · 수동 조작 이력과 전체 상태는 포함되지 않습니다.",
    "창고 " + depot + " | 빌드 " + (build || "unknown"),
    "경과 " + sim.simTime + "초 | tick " + sim.tickCount + " | " + timeline.speed + "×",
    "피커 " + sim.pickerCount + "명 | 포장대 " + sim.packStationCount + "개 | 지게차 " + sim.forklifts.length + "대",
    "seed " + config.seed + " | stockSeed " + stockSeedOf(config) + " | RNG " + (config.rngMode || "isolated"),
    "현실성 설정 " + config.enabled + " | 자동 방출 " + config.autoRelease + " | 수동 피킹 " + !!timeline.manualActive,
    "추적 대상 " + (focus ? focus.label + " · " + focus.statusText : "없음"),
    "",
    "진행 중인 웨이브 (처리 라인 = 피킹 + 부족)"
  ];
  if (!sim.activeWaves.size) lines.push("없음");
  for (const [id, wave] of sim.activeWaves) {
    lines.push("#" + id + " · 피킹 " + wave.pickedLines + " / 부족 " + wave.shortLines + " / 전체 " + wave.totalLines);
  }
  const loc = timeline.w.focus;
  const picker = timeline.w.picking.pickers.find(p => p.agentId === followId);
  const stop = picker?.active && !picker.manual ? picker.orderedStops[picker.stopCursor] : null;
  if (stop) lines.push("추적 피커의 피킹 지시 · 위치 " + stop.loc.id + " · SKU " + stop.cell.key + " · 주문 " + stop.orderId);
  const kpi = sim.trueInventory.kpi;
  lines.push("누적 부족 · 보충 대기 분류 " + kpi.shortWaitingReplenish + " · 품절 " + kpi.shortStockout +
    " · 피킹 위치 없음 " + kpi.shortNoPickFace + " · 미배치 " + kpi.shortUnslotted);
  if (loc) {
    lines.push("", "위치 " + loc.id + " · SKU / 실제 / WMS / 피킹 예약 / SKU 보충");
    for (const r of locationRows(sim, loc.id)) {
      lines.push([r.key, r.physical, r.system, r.reserved, r.refill].join(" / "));
    }
  }
  lines.push("", "작업자와 장비");
  for (const a of agents) lines.push(a.label + " · " + a.statusText);
  lines.push("", "최근 사건 (최대 12건, 과거부터)");
  const events = sim.bus.recentEvents(12);
  if (!events.length) lines.push("없음");
  for (const e of events) lines.push("+" + e.simTime + "s " + e.type + " " + (e.actorId ?? "") + " " + (e.detail ?? ""));
  return lines.join("\n");
}

export function bindObservation(tools, timeline, nav) {
  const field = tools.querySelector("[data-observation]");
  const note = tools.querySelector("[data-copy-note]");
  const copy = tools.querySelector("[data-copy]");
  tools.querySelector("[data-capture]").onclick = () => {
    const depot = document.querySelector("#DepotInfo .depot_id").textContent;
    field.value = captureObservation(timeline, depot, document.getElementById("BuildInfo")?.textContent, nav.followAgent?.id);
    field.hidden = false;
    copy.disabled = false;
    note.textContent = "기록 시점이 고정됐습니다. 공유 전에 내용을 확인하세요.";
  };
  copy.onclick = async () => {
    const report = field.value;
    try {
      await navigator.clipboard.writeText(report);
      if (report === field.value) note.textContent = "복사했습니다. 관찰한 현상과 함께 붙여넣으세요.";
    } catch {
      if (report !== field.value) return;
      field.focus();
      field.select();
      note.textContent = "선택한 기록을 Ctrl+C 또는 ⌘C로 복사하세요.";
    }
  };
}
