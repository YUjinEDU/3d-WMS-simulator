import { Vector3 } from "three";
import Replay from "./Replay";
import { CASE_CAPACITY, PICK_CAPACITY, SMALL_PER_LARGE } from "./layout";
import Picking from "./Picking";
import { bindObservation } from "./Observation";
import { bindInspector } from "./Inspector";
import { bindSession } from "./SessionPanel";
import { bindMonitor } from "./Monitor";
import { planView, zoneNames } from "../session/floorPlan";

export function setupWorkspace(w) {
  const tools = document.createElement("div");
  tools.className = "fw_tools";
  // Display hooks: Replay.display() fills every [data-k] by key; the markup is built once so open
  // sections and hover tooltips survive each refresh.
  const row = (k, label, tip = "") => `<dt${tip ? ` title="${tip}"` : ""}>${label}</dt><dd data-k="${k}"></dd>`;
  const tile = (k, label, tip) => `<div class="fw_tile" data-tile="${k}" title="${tip}"><b data-k="${k}">–</b><span>${label}</span></div>`;
  const options = (values, selected, fmt) => values.map(v => `<option value="${v}"${v === selected ? " selected" : ""}>${fmt(v)}</option>`).join("");
  tools.innerHTML = `
    <header class="studio_strip"><span data-run-state>준비</span><span class="fw_clock"></span></header>
    <section class="fw_control">
      <button data-play class="fw_primary">재생</button><button data-reset title="현재 설정으로 다시 시작">초기화</button>
      <label>배속<select data-speed aria-label="배속">${options([0.25, 1, 5, 20, 60, 100], 1, s => s + "×")}</select></label>
      <label>피커 수<select data-pickers aria-label="피커 수">${options([1, 2, 3, 4, 5, 6, 7, 8], 3, String)}</select></label>
      <label>포장대 수<select data-packers aria-label="포장대 수">${options([1, 2, 3, 4, 5, 6, 7, 8], 4, String)}</select></label>
    </section>
    <div role="status" data-watch-note></div>
    <section class="fw_run">
      <section class="fw_wave">
        <p><span data-k="waveLabel"></span><b data-k="waveLines"></b></p>
        <span class="fw_bar"><i data-k="waveBar"></i></span>
        <small data-k="waveSub"></small>
        <section class="fw_follow_row">
          <label>피커 추적 <select data-track-picker aria-label="피커 추적"></select></label>
          <button type="button" data-track-top disabled>위에서 보기</button>
        </section>
        <small data-picker-progress></small>
        <button type="button" data-next-bin hidden title="추적을 끝내고 해당 피킹 위치의 재고를 확인합니다"></button>
        <button type="button" data-next-order hidden>주문 조회</button>
      </section>
      <section class="fw_stats">
        ${tile("picked", "피킹 (켤레)", "실행을 시작한 뒤 피킹한 켤레")}
        ${tile("wait", "대기율", "피커의 시간 중 길이 막혀 기다린 비율. 15% 이상 주의, 30% 이상 경고")}
        ${tile("short", "부족 라인", "채우지 못한 주문 라인. 사유는 재고 · 보충에 있음")}
        ${tile("shipped", "출고 주문", "트럭으로 출발한 주문")}
        ${tile("ira", "재고 정확도", "SKU와 위치별 전산 수량이 실물과 맞는 비율")}
        ${tile("packq", "포장 대기", "포장장에 내려놓고 아직 포장하지 않은 켤레")}
      </section>
    </section>
    <section class="fw_find">
      <form><button type="button" data-collapse aria-label="제어판 접기" aria-expanded="true">&#9776;</button><input aria-label="위치 코드" placeholder="위치 코드 · A-14-11" maxlength="32"><button>조회</button></form>
      <output aria-live="polite"></output>
      <button type="button" data-find-drift title="실제 수량과 WMS 수량이 다른 다음 위치로 이동">재고 불일치 찾기 →</button>
      <button type="button" data-session>기록 · 실험</button>
      <div class="fw_focus"></div>
      <details class="fw_sec fw_cells" hidden>
        <summary></summary>
        <small>단위 켤레. 색이 있는 행은 실제와 WMS가 다릅니다.</small>
        <button type="button" data-only-drift aria-pressed="false">불일치만 보기</button>
        <div><table><thead><tr><th>SKU</th><th>실제</th><th>WMS</th><th title="피킹에 할당된 수량">예약</th><th title="SKU 전체의 보충 중 수량">보충</th></tr></thead><tbody></tbody></table></div>
      </details>
    </section>
    <details class="fw_sec fw_observe"><summary>현장 관찰 기록</summary>
      <button type="button" data-capture>현재 상황 기록</button>
      <button type="button" data-copy disabled>복사</button>
      <small role="status" data-copy-note>지금 상황을 글로 정리합니다. 자동으로 전송되지 않습니다.</small>
      <textarea data-observation hidden readonly rows="8" aria-label="현장 관찰 기록"></textarea>
    </details>
    <details class="fw_sec" data-sec="pick"><summary>피킹 · 이동</summary><dl>
      ${row("travel", "이동 거리", "걸은 거리 / 계획 거리, 끝난 웨이브의 평균")}
      ${row("waveTime", "소요 시간", "실제 시간과 막힘이 전혀 없을 때의 시간")}
      ${row("split", "시간 구성", "피커 시간의 비율")}
      ${row("blocked", "교통 대기", "막힌 횟수와 기다린 시간의 합")}
      ${row("carts", "카트", "사용 중 / 전체")}
    </dl></details>
    <details class="fw_sec" data-sec="stock"><summary>재고 · 보충</summary><dl>
      ${row("shortWhy", "부족 사유", "피킹 위치 없음과 미배치는 재고가 아니라 원본 자료의 배치에서 생김")}
      ${row("refill", "보충", "남은 보충 작업 · 지게차 운행")}
      ${row("inbound", "입고", "입고 트럭 · 대기 팔레트 · 적치 완료 · 평균 소요")}
      ${row("mhe", "지게차", "지게차별 배터리")}
      ${row("fill", "단별 적재율", "랙의 단마다 찬 비율")}
      ${row("iraDetail", "일치율", "SKU별 일치율 · 위치 합계 일치율 · 불일치 건수")}
    </dl></details>
    <details class="fw_sec" data-sec="ship"><summary>포장 · 출고</summary><dl>
      ${row("pack", "포장대", "운영 중인 포장대와 가동률")}
      ${row("packed", "포장 완료", "택배 상자 · 매장 상자")}
      ${row("supplies", "자재", "포장장에 남은 상자와 팔레트")}
      ${row("orders", "주문", "출고 / 포장 / 피킹한 주문 · 평균 소요 · 납기 준수율")}
      ${row("backorders", "미처리 주문", "남은 미처리 주문 · 관리자 조치")}
      ${row("channels", "채널 (추정)", "주문 크기로 추정한 채널. 원본 자료에는 없음")}
      ${row("outbound", "도크 (가정)", "A 택배 롤케이지 · B 매장 팔레트 · 출발 트럭 · 다음 트럭으로 넘긴 상자")}
    </dl></details>
    <details class="fw_sec" open><summary>창고 평면도</summary><canvas width="340" height="360"></canvas></details>
    <details class="fw_sec fw_supervisor"><summary>운영 설정</summary>
      <label class="wm_watch">자동 정지
        <select data-watch>
          <option value="">사용 안 함</option>
          <option value="short">다음 피킹 부족</option>
          <option value="handoff">다음 포장대 인계 · 근접 보기</option>
          <option value="rack">다음 상단 인출 · 근접 보기</option>
          <option value="10">피커 교통 대기 10초</option>
          <option value="30">피커 교통 대기 30초</option>
        </select>
      </label>
      <div class="fw_sup_row">
        <button type="button" data-release>웨이브 방출</button><button data-step title="웨이브 하나만 처리하고 멈춤">단일 웨이브</button>
        <label><input type="checkbox" data-autorelease checked> 자동 방출</label>
        <label><input type="checkbox" data-realism checked> 예외 적용</label>
      </div>
      <div class="fw_sup_params">
        <label>주문 채널 <select data-profile aria-label="주문 채널"><option value="omnichannel" selected>택배와 매장 (추정)</option><option value="b2b_store">매장만</option><option value="ecom">택배만</option></select></label>
        <label>택배 최대 라인 <input type="range" data-param-int="ecomMaxLines" min="1" max="6" step="1" value="3"><span data-val="ecomMaxLines">3L</span></label>
        <label>오스캔 <input type="range" data-param="wrongScanProb" min="0" max="15" step="0.5" value="2.5"><span data-val="wrongScanProb">2.5%</span></label>
        <label>미기록 이동 <input type="range" data-param="unrecordedMoveProb" min="0" max="10" step="0.4" value="0.8"><span data-val="unrecordedMoveProb">0.8%</span></label>
        <label>초기 정확도 <input type="range" data-param-acc="locationAccuracyTarget" min="98.0" max="99.5" step="0.1" value="99.0"><span data-val="locationAccuracyTarget">99.0%</span></label>
      </div>
    </details>
    <button data-events>처리 이력 <span data-log-count>(0)</span></button>
    <details class="fw_sec fw_more"><summary>수동 작업 · 모델 정보</summary>
      <p class="fw_row"><button data-pick aria-pressed="false" title="1~2단의 상자를 눌러 한 번 피킹해 봅니다">상자 선택</button><button data-replay title="마지막 수동 피킹을 다시 봅니다">다시 보기</button></p>
      <details class="fw_params"><summary>모델 매개변수</summary><div class="fw_params_list"></div></details>
      <details><summary>치수 (m)</summary>랙 한 칸 3.66 &times; 1.52<br>1~2단 / 3~4단 높이 1.03 / 1.79<br>신발 상자 0.381 &times; 0.381 &times; 0.152<br>대형 상자 0.787 &times; 0.470 &times; 0.416</details>
    </details>`;
  w.container.appendChild(tools);
  const collapse = tools.querySelector("[data-collapse]");
  collapse.onclick = () => collapse.setAttribute("aria-expanded", String(!tools.classList.toggle("compact")));
  const status = tools.querySelector("output");
  const picking = w.picking = new Picking(w, status);
  const pick = tools.querySelector("[data-pick]");
  pick.onclick = () => {
    w.selecting = !w.selecting;
    pick.setAttribute("aria-pressed", String(w.selecting));
    status.textContent = w.selecting ? "1~2단의 상자를 누르세요." : "";
    if (w.selecting && w.viewMode !== "boxes") document.querySelector(".footwear_legend [data-view=boxes]").click();
  };
  const timeline = w.timeline = new Replay(w, tools, status);
  w.zoneName = zoneNames(w.sim);
  bindObservation(tools, timeline, w.nav);
  bindSession(tools, timeline);
  const inspect = bindInspector(tools, w);
  const monitor = bindMonitor(w,tools);
  w.updateMonitor = () => {inspect(w.focus);monitor();};
  const canvas = w.renderer.domElement;
  let down;
  canvas.addEventListener("pointerdown", e => { down = e; });
  canvas.addEventListener("click", e => {
    if (!w.selecting || w.nav.mode !== "orbit" || !down || Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 5) return;
    timeline.manual(w.hitAt(e));
  });
  tools.querySelector("form").onsubmit = event => {
    event.preventDefault();
    const input = tools.querySelector("form input");
    const id = input.value.trim().toUpperCase();
    const loc = w.locs.find(l => l.id === id);
    if (!loc) { status.textContent = "등록되지 않은 위치 " + id; return; }
    if (w.faded(loc)) document.querySelector(".footwear_legend [data-mode=real]").click();
    input.blur();
    status.textContent = loc.id + " · 단 " + loc.level + (loc.id === "K-23-40" ? " (추정 위치)" : "");
    w.inspectLocation(loc);
  };
  const map = tools.querySelector("canvas");
  const ctx = map.getContext("2d");
  const { west, east, north, south } = w.building.bounds;
  const { scale, x, z } = w.mapView = planView(w.building.bounds, 340, 360);
  const direction = new Vector3();
  return () => {
    const f = w.focus;
    w.updateMonitor();
    tools.querySelector(".fw_focus").textContent = f ? f.id + " | " + f.pairs +
      (f.level < 3 ? ` / ${PICK_CAPACITY}켤레` : ` / ${CASE_CAPACITY * SMALL_PER_LARGE}켤레 · 대형 상자 ` + f.cartons.length + ` / ${CASE_CAPACITY}`) : "";
    ctx.clearRect(0, 0, 340, 360);
    ctx.fillStyle = "#e1e9ec";
    ctx.fillRect(x(west), z(north), (east - west) * scale, (south - north) * scale);
    ctx.fillStyle = "#698294";
    w.bays.forEach(b => ctx.fillRect(x(b.x0), z(b.z) - 2, (b.x1 - b.x0) * scale, 4));
    ctx.fillStyle = "#00867d";
    ctx.fillRect(x(w.io.x) - 5, z(w.io.z) - 5, 10, 10);
    ctx.font = "bold 19px Arial";
    ctx.fillText("I/O", x(w.io.x) + 9, z(w.io.z) + 17);
    if (picking.active || timeline.service) {
      const p = timeline.service ? timeline.lift.position : picking.rig.position;
      ctx.fillStyle = "#ef7e18";
      ctx.beginPath(); ctx.arc(x(p.x), z(p.z), 8, 0, Math.PI * 2); ctx.fill();
    }
    const pos = w.camera.position;
    if (w.camera.isOrthographicCamera) {
      const cx = x(pos.x), cz = z(pos.z);
      const rw = (w.camera.right - w.camera.left) * scale;
      const rh = (w.camera.top - w.camera.bottom) * scale;
      ctx.save();
      ctx.strokeStyle = "#0069da";
      ctx.fillStyle = "rgba(0, 105, 218, 0.12)";
      ctx.lineWidth = 2.5;
      ctx.fillRect(cx - rw / 2, cz - rh / 2, rw, rh);
      ctx.strokeRect(cx - rw / 2, cz - rh / 2, rw, rh);
      ctx.restore();
    } else {
      w.camera.getWorldDirection(direction);
      ctx.save();
      ctx.translate(Math.max(10, Math.min(330, x(pos.x))), Math.max(12, Math.min(348, z(pos.z))));
      ctx.rotate(Math.atan2(direction.x, -direction.z));
      ctx.fillStyle = "#0069da";
      ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(10, 10); ctx.lineTo(0, 6); ctx.lineTo(-10, 10); ctx.fill();
      ctx.restore();
    }
  };
}
