import { bindComparison } from "./ComparisonPanel";
import { validate, initialOf } from "../session/recording";
import { normalize } from "../session/scenario";
import { metrics } from "../session/metrics";
import { FIXED_DT } from "../sim";

function download(name, text, type) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(new Blob([text], {type}));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

function syncControls(t) {
  const c = t.sim.config, panel = t.panel;
  panel.querySelector("[data-pickers]").value = t.pickerCount;
  panel.querySelector("[data-packers]").value = t.packStationCount;
  panel.querySelector("[data-realism]").checked = c.enabled;
  panel.querySelector("[data-autorelease]").checked = c.autoRelease;
  panel.querySelector("[data-profile]").value = c.orderProfile;
  for (const el of panel.querySelectorAll("[data-param],[data-param-int],[data-param-acc]")) {
    const key = el.dataset.param || el.dataset.paramInt || el.dataset.paramAcc;
    const pct = !el.dataset.paramInt;
    el.value = c[key] * (pct ? 100 : 1);
    panel.querySelector('[data-val="' + key + '"]').textContent = pct ? (c[key]*100).toFixed(1)+"%" : c[key]+"L";
  }
}

export function bindSession(panel,t) {
  const dialog = document.createElement("dialog");
  dialog.className = "wh_session";
  dialog.setAttribute("aria-label","실행 기록");
  dialog.innerHTML = `
    <header><div><h2>실행 기록</h2></div>
      <button data-close aria-label="닫기">닫기 ×</button></header>
    <div class="wh_session_body">
      <main>
        <h3 data-heading></h3>
        <p data-context></p>
        <div class="wh_actions">
          <button data-save-run class="accent">실행 저장</button>
          <button data-open-run>파일 열기</button>
          <input type="file" accept=".json" data-file hidden>
          <button data-csv>지표 CSV</button>
        </div>
        <h3>시간 탐색 <span data-time></span></h3>
        <input data-seek type="range" min="0" step="1" aria-label="재현할 시점">
        <div class="wh_actions"><button data-back>−30초</button><button data-forward>+30초</button>
        <button data-jump>여기서 다시 보기</button><button data-restore hidden>비교 전으로 복귀</button></div>
        <p data-source></p>
        <details><summary>조작 이력</summary><ol data-history></ol></details>
        <h3>새 실행 설정</h3>
        <div class="wh_fields">
          <label>실행 시드<input data-seed type="number" min="0" max="4294967295" required></label>
          <label>재고 시드<input data-stock type="number" min="0" max="4294967295" required></label>
          <label>지게차 수<select data-lifts><option>1</option><option>2</option></select></label>
          <label>피킹 위치 순서<select data-face><option value="original">기존 위치 순서</option><option value="recorded-first">전산 가용량 우선</option></select></label>
          <label>경로 선택<select data-policy><option value="shipped">기본 경로</option><option value="frozen-shortest">최단 후보 고정</option></select></label>
        </div>
        <p>전산 가용량은 WMS 수량에서 피킹 예약을 뺀 값입니다. 실제로 예약 가능한 첫 위치를 사용합니다. 초기화 전 필요한 기록을 저장하세요.</p>
        <button data-new>새 조건으로 초기화</button>
      </main>
      <aside><button data-compare class="accent">현재 시점에서 두 조건 비교</button><h3>현재 실행 지표</h3><div data-metrics></div>
        <p>지표를 눌러 계산 기준을 확인하세요. 분모가 0이면 —로 표시합니다.</p>
        <button data-pin>현재 값 비교 기준으로 고정</button>
        <p data-pin-note></p>
      </aside>
    </div><footer role="status"></footer>`;
  t.w.container.appendChild(dialog);
  const q = sel => dialog.querySelector(sel);
  const note = text => { q("footer").textContent = text; };
  const guard = fn => async () => {
    try { await fn(); } catch (err) { note(err.message); }
  };
  const current = () => validate(t.recording.file(t.sim,window.__BUILD__),window.__BUILD__);
  const now = () => initialOf(t.sim,t.w.meta.strategy);
  const time = tick => (tick*FIXED_DT).toLocaleString("ko-KR")+"초";
  let file, pinned, resume = false, original, targetPicker;
  const slider = q("[data-seek]");
  const seek = tick => {
    slider.value = tick;
    q("[data-time]").textContent = time(+slider.value) + " / " + time(+slider.max);
  };
  function select(input, title) {
    file = input;
    targetPicker = null;
    slider.max = input?.endTick || 0;
    seek(slider.max);
    for (const el of dialog.querySelectorAll("[data-seek],[data-back],[data-forward],[data-jump]")) el.disabled = !input;
    q("[data-source]").textContent = title;
    const history = q("[data-history]");
    history.replaceChildren();
    for (const a of (input?.commands || []).slice(-100)) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.textContent = time(a.tick) + " · " + a.type + " " + (a.value === undefined ? "" : JSON.stringify(a.value));
      btn.onclick = () => seek(a.tick);
      li.append(btn);
      history.append(li);
    }
    if (!history.childElementCount) history.textContent = "기록된 조작 없음";
  }
  function showMetrics() {
    const target = q("[data-metrics]");
    target.replaceChildren();
    for (const [id,label,value,unit,definition] of metrics(t.sim,t.recording)) {
      const row = document.createElement("details");
      const header = document.createElement("summary");
      const amount = document.createElement("b");
      amount.textContent = (value ?? "—") + " " + unit;
      const base = pinned?.values[id];
      if (base != null && value != null) {
        const change = +(value-base).toFixed(2);
        amount.textContent += " (" + (change > 0 ? "+" : "") + change + ")";
      }
      header.append(label,amount);
      row.append(header,definition);
      target.append(row);
    }
    q("[data-pin-note]").textContent = pinned ? "괄호는 " + pinned.name + " 대비 차이입니다. 단일 실행 관찰값입니다." : "";
    q("[data-pin]").textContent = pinned ? "비교 해제" : "현재 값 비교 기준으로 고정";
  }
  function refresh() {
    const s = now();
    q("[data-heading]").textContent = s.strategy + " · " + time(t.sim.tickCount);
    q("[data-context]").textContent = "피커 " + s.pickers + "명 · 포장대 " + s.packers + "개 · 지게차 " + s.forklifts + "대 · " + t.recording.commands.length + "회 조작";
    q("[data-seed]").value = s.seed;
    q("[data-stock]").value = s.stockSeed;
    q("[data-lifts]").value = s.forklifts;
    q("[data-face]").value = s.settings.facePolicy;
    q("[data-policy]").value = s.dispatchPolicy;
    showMetrics();
  }
  panel.querySelector("[data-session]").onclick = () => {
    resume = !t.paused;
    t.paused = true;
    refresh();
    try {
      select(current(),"현재 실행 · 시작부터 선택 시점까지 계산합니다. 이후 재생하면 새 경로로 진행됩니다.");
      note("화면을 닫으면 원래 재생 상태로 돌아갑니다.");
    } catch (err) { select(null,"재현 불가"); note(err.message); }
    dialog.showModal();
  };
  dialog.onclose = () => { t.paused = !resume; t.display(); };
  q("[data-close]").onclick = () => dialog.close();
  q("[data-pin]").onclick = () => {
    pinned = pinned ? null : {name:time(t.sim.tickCount)+" / seed "+t.sim.config.seed, values:Object.fromEntries(metrics(t.sim,t.recording).map(r=>[r[0],r[2]]))};
    showMetrics();
  };
  q("[data-save-run]").onclick = guard(() => {
    download("warehouse-"+t.sim.tickCount+".json",JSON.stringify(current(),null,2),"application/json");
    note("현재 실행의 초기 조건, 조작 이력, 종료 시점과 대조용 결과를 저장했습니다.");
  });
  q("[data-csv]").onclick = () => {
    const rows = [["tick","id","지표","값","단위","정의"], ...metrics(t.sim,t.recording).map(r=>[t.sim.tickCount,...r])];
    download("metrics-"+t.sim.tickCount+".csv","\uFEFF"+rows.map(r=>r.map(c=>'"'+String(c??"").replaceAll('"','""')+'"').join(",")).join("\r\n"),"text/csv;charset=utf-8");
  };
  q("[data-open-run]").onclick = () => q("[data-file]").click();
  q("[data-file]").onchange = guard(async () => {
    const el = q("[data-file]"), blob = el.files[0];
    if (!blob) return;
    el.value = "";
    if (blob.size > 8*1024*1024) throw Error("8MB 이하의 파일을 선택하세요.");
    const input = validate(JSON.parse(await blob.text()),window.__BUILD__);
    if (input.initial.strategy !== t.w.meta.strategy) throw Error("FOOTWEAR-"+input.initial.strategy+"에서 열어 주세요.");
    select(input,blob.name + " · 피커 " + input.initial.pickers + "명 · seed " + input.initial.seed);
    note("파일을 확인했습니다. 시점을 선택한 후 ‘여기서 다시 보기’를 누르세요.");
  });
  slider.oninput = () => seek(slider.value);
  q("[data-back]").onclick = () => seek(+slider.value-30/FIXED_DT);
  q("[data-forward]").onclick = () => seek(+slider.value+30/FIXED_DT);
  function load(s,source,tick) {
    resume = false;
    const result = t.loadScenario(s,source,tick);
    syncControls(t);
    refresh();
    if (source) {
      seek(tick);
      q("[data-source]").textContent = "이 창에서 원래 기록의 다른 시점도 볼 수 있습니다. 닫으면 선택 시점 이후의 조작은 제외됩니다.";
    } else select(current(),"새 실행 · 초기 상태");
    note(result?.matched === false ? "경고 · 저장한 결과와 다릅니다. 연구에 사용하지 마세요." :
      result?.matched ? "저장된 종료 지표와 일치합니다. 닫은 후 재생 버튼으로 이어 가세요." : "준비되었습니다. 닫은 후 재생 버튼으로 시작하세요.");
  }
  q("[data-jump]").onclick = guard(() => {
    load(file.initial,file,+slider.value);
    if (targetPicker) {
      t.w.container.parentElement.querySelector("[data-scene]").click();
      t.w.followAgent(targetPicker,"top");
    }
  });
  q("[data-restore]").onclick = guard(() => {
    if (!original) return;
    select(original,"비교 전 실행");
    load(original.initial,original,original.endTick);
    original=null;
    q("[data-restore]").hidden=true;
    note("비교를 시작한 시점으로 복귀했습니다.");
  });
  t.openSessionAt = seconds => {
    panel.querySelector("[data-session]").click();
    if (file) seek(Math.round(seconds/FIXED_DT));
  };
  bindComparison(dialog,now,current,download,(input,tick,label,actor)=>{
    original=current();
    q("[data-restore]").hidden=false;
    select(input,label);
    targetPicker=actor;
    seek(tick);
    note("‘여기서 다시 보기’를 누르면 해당 피커를 추적합니다. 비교 전으로 복귀하면 이후 변경은 사라집니다.");
  });
  dialog.addEventListener("keydown",event=>event.stopPropagation());
  q("[data-new]").onclick = guard(() => load(normalize({...now(),seed:q("[data-seed]").valueAsNumber,
    stockSeed:q("[data-stock]").valueAsNumber,forklifts:+q("[data-lifts]").value,
    settings:{...now().settings,facePolicy:q("[data-face]").value},dispatchPolicy:q("[data-policy]").value})));
}
