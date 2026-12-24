import { Vector3 } from "three";
import Replay from "./Replay";
import { CASE_CAPACITY, PICK_CAPACITY, SMALL_PER_LARGE } from "./layout";
import Picking from "./Picking";
import { bindObservation } from "./Observation";
import { bindInspector } from "./Inspector";
import { bindSession } from "./SessionPanel";
import { bindMonitor } from "./Monitor";

export function setupWorkspace(w) {
  const tools = document.createElement("div");
  tools.className = "fw_tools";
  // Display hooks: Replay.display() fills every [data-k] by key; the markup is built once so open
  // sections and hover tooltips survive each refresh.
  const row = (k, label, tip = "") => `<dt${tip ? ` title="${tip}"` : ""}>${label}</dt><dd data-k="${k}"></dd>`;
  const tile = (k, label, tip) => `<div class="fw_tile" data-tile="${k}" title="${tip}"><b data-k="${k}">–</b><span>${label}</span></div>`;
  const options = (values, selected, fmt) => values.map(v => `<option value="${v}"${v === selected ? " selected" : ""}>${fmt(v)}</option>`).join("");
  tools.innerHTML = `
    <header class="studio_strip"><b>현장 관찰</b><span data-run-state>준비</span></header>
    <form><button type="button" data-collapse aria-label="Toggle controls" aria-expanded="true">&#9776;</button><input aria-label="Location ID" placeholder="위치 코드 · A-14-11" maxlength="32"><button>조회</button></form>
    <output aria-live="polite"></output>
    <button type="button" data-find-drift title="실제 수량과 WMS 수량이 다른 다음 위치로 이동">재고 불일치 찾기 →</button>
    <button type="button" data-session>실행 기록 · 비교</button>
    <div class="fw_focus"></div>
    <details class="fw_sec fw_cells" hidden>
      <summary></summary>
      <small>단위는 켤레입니다. 예약은 피킹 할당량, 보충은 SKU 전체 기준입니다. 강조 행은 재고 불일치입니다.</small>
      <button type="button" data-only-drift aria-pressed="false">불일치만 보기</button>
      <div><table><thead><tr><th>SKU</th><th>실제</th><th>WMS</th><th>예약</th><th>보충</th></tr></thead><tbody></tbody></table></div>
    </details>
    <section class="fw_run">
      <header><span class="fw_clock"></span><span class="fw_chip" title="Layout and orders come from the dataset; stock quantities are synthetic (1 pair per box).">합성 재고</span></header>
      <section class="fw_control">
        <button data-play class="fw_primary">재생</button><button data-step title="웨이브 하나만 처리">단일 웨이브</button><button data-reset title="현재 설정으로 다시 시작">초기화</button>
        <label title="Simulation speed">배속<select data-speed aria-label="Simulation speed">${options([1, 5, 20, 60, 100], 1, s => s + "×")}</select></label>
        <label title="Concurrent pickers (1-8)">피커 수<select data-pickers aria-label="Picker count">${options([1, 2, 3, 4, 5, 6, 7, 8], 3, String)}</select></label>
        <label title="Active packing stations (1-8; E-com + B2B split)">포장대 수<select data-packers aria-label="Packing station count">${options([1, 2, 3, 4, 5, 6, 7, 8], 4, String)}</select></label>
      </section>
      <label class="wm_watch">자동 정지
        <select data-watch>
          <option value="">사용 안 함</option>
          <option value="short">다음 피킹 부족</option>
          <option value="10">피커 교통 대기 10초</option>
          <option value="30">피커 교통 대기 30초</option>
        </select>
      </label>
      <div role="status" data-watch-note></div>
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
        ${tile("picked", "피킹 (켤레)", "Pairs picked since the start of the run")}
        ${tile("wait", "대기율", "Share of picker time spent blocked by congestion (amber ≥15%, red ≥30%)")}
        ${tile("short", "부족 라인", "Order lines that could not be filled (breakdown under Stock)")}
        ${tile("shipped", "출고 주문", "Sales orders shipped; on-time share shown under Packing")}
        ${tile("ira", "재고 정확도", "Inventory record accuracy (IRA) per SKU-location record")}
        ${tile("packq", "포장 대기", "Boxes waiting at the packing stations")}
      </section>
    </section>
    <details class="fw_sec fw_observe"><summary>현장 관찰 기록 · Agent</summary>
      <button type="button" data-capture>현재 상황 기록</button>
      <button type="button" data-copy disabled>복사</button>
      <small role="status" data-copy-note>재생 중에도 기록할 수 있습니다. 자동 전송되지 않습니다.</small>
      <textarea data-observation hidden readonly rows="8" aria-label="현장 관찰 기록"></textarea>
    </details>
    <details class="fw_sec" data-sec="pick"><summary>피킹 · 이동</summary><dl>
      ${row("travel", "이동 거리", "Walked / planned distance for the current wave; average per completed wave")}
      ${row("waveTime", "소요 시간", "Actual vs ideal (no congestion, no blocking) duration")}
      ${row("split", "시간 구성", "Share of picker time walking / picking / waiting")}
      ${row("blocked", "교통 대기", "Blocking events and total blocked time")}
      ${row("carts", "카트", "Trolleys in use / pool")}
    </dl></details>
    <details class="fw_sec" data-sec="stock"><summary>재고 · 보충</summary><dl>
      ${row("shortWhy", "부족 사유", "No pick face / unslotted come from the dataset's slotting, not from stock")}
      ${row("refill", "보충", "Open replenishment tasks · forklift trips")}
      ${row("inbound", "입고", "Trucks received · staging pallets waiting · put-aways · average dock-to-stock")}
      ${row("mhe", "지게차", "Battery per forklift")}
      ${row("fill", "단별 적재율", "Fill share per rack level")}
      ${row("iraDetail", "일치율", "Record accuracy · bay accuracy (summed qty matches) · drifted records")}
    </dl></details>
    <details class="fw_sec" data-sec="ship"><summary>포장 · 출고</summary><dl>
      ${row("pack", "포장대", "Active packing stations and utilisation")}
      ${row("packed", "포장 완료", "E-com parcels · B2B cartons packed")}
      ${row("supplies", "자재", "Cartons / pallets left at the packing area")}
      ${row("orders", "주문", "Sales orders shipped / packed / picked · mean cycle time · on-time")}
      ${row("backorders", "미처리 주문", "Open backorders · supervisor interventions")}
      ${row("channels", "채널 (추정)", "Channel split is inferred from order size, not given by the dataset")}
      ${row("outbound", "도크 (가정)", "Bay A cages (parcels) · Bay B pallets (cartons/8) · trucks departed (rolled-over cartons)")}
    </dl></details>
    <details class="fw_sec" open><summary>창고 평면도</summary><canvas width="340" height="360"></canvas></details>
    <details class="fw_sec fw_supervisor"><summary>운영 설정</summary>
      <div class="fw_sup_row">
        <button type="button" data-release>웨이브 방출</button>
        <label><input type="checkbox" data-autorelease checked> 자동 방출</label>
        <label><input type="checkbox" data-realism checked> 예외 적용</label>
      </div>
      <div class="fw_sup_params">
        <label>주문 채널 <select data-profile aria-label="Order channel profile"><option value="omnichannel" selected>Omnichannel (inferred)</option><option value="b2b_store">B2B Store</option><option value="ecom">E-Com Parcel</option></select></label>
        <label>E-com &le; <input type="range" data-param-int="ecomMaxLines" min="1" max="6" step="1" value="3"><span data-val="ecomMaxLines">3L</span></label>
        <label>오스캔 <input type="range" data-param="wrongScanProb" min="0" max="15" step="0.5" value="2.5"><span data-val="wrongScanProb">2.5%</span></label>
        <label>미기록 이동 <input type="range" data-param="unrecordedMoveProb" min="0" max="10" step="0.4" value="0.8"><span data-val="unrecordedMoveProb">0.8%</span></label>
        <label>초기 정확도 <input type="range" data-param-acc="locationAccuracyTarget" min="98.0" max="99.5" step="0.1" value="99.0"><span data-val="locationAccuracyTarget">99.0%</span></label>
      </div>
    </details>
    <button data-events>처리 이력 <span data-log-count>(0)</span></button>
    <details class="fw_sec fw_more"><summary>수동 작업 · 모델 정보</summary>
      <p class="fw_row"><button data-pick aria-pressed="false" title="Click a level 1-2 box to run a single manual pick">상자 선택</button><button data-replay title="Replay the last manual pick">다시 보기</button></p>
      <details class="fw_params"><summary>Parameters (A/B/C)</summary><div class="fw_params_list"></div></details>
      <details><summary>Dimensions (m)</summary>Bay 3.66 &times; 1.52<br>Levels 1-2 / 3-4: 1.03 / 1.79<br>Box 0.381 &times; 0.381 &times; 0.152<br>Case 0.787 &times; 0.470 &times; 0.416</details>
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
    status.textContent = w.selecting ? "Simulation · click a level 1 or 2 box" : "Simulation | selection off";
    if (w.selecting && w.viewMode !== "boxes") document.querySelector(".footwear_legend [data-view=boxes]").click();
  };
  const timeline = w.timeline = new Replay(w, tools, status);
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
    status.textContent = loc.id + " · 단 " + loc.level + (loc.id === "K-23-40" ? " (inferred)" : "");
    w.inspectLocation(loc);
  };
  const map = tools.querySelector("canvas");
  const ctx = map.getContext("2d");
  const { west, east, north, south } = w.building.bounds;
  const scale = Math.min(310 / (east - west), 330 / (south - north));
  const x = v => 170 + (v - (east + west) / 2) * scale;
  const z = v => 180 + (v - (north + south) / 2) * scale;
  const direction = new Vector3();
  return () => {
    const f = w.focus;
    w.updateMonitor();
    tools.querySelector(".fw_focus").textContent = f ? f.id + " | " + f.pairs +
      (f.level < 3 ? ` / ${PICK_CAPACITY} pairs` : ` / ${CASE_CAPACITY * SMALL_PER_LARGE} pairs | ` + f.cartons.length + ` / ${CASE_CAPACITY} cases`) : "";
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
