import { bindComparison } from "./ComparisonPanel";
import { bindDisruptions } from "./DisruptionPanel";
import { bindRepeat } from "./RepeatPanel";
import { FORMAT } from "../session/findings";
import { validate, initialOf } from "../session/recording";
import { normalize } from "../session/scenario";
import { rules } from "../session/ruleText";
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

const tabs = {record:"기록", lab:"실험", metric:"지표", fresh:"새 실행"};
const commandNames = {pickers:"피커 수", packers:"포장대 수", settings:"설정", release:"웨이브 방출", disrupt:"장애 추가"};
export function bindSession(panel,t) {
  const dialog = document.createElement("dialog");
  dialog.className = "wh_session";
  dialog.setAttribute("aria-label","실행 기록");
  dialog.innerHTML = `
    <header><div><h2>실행 기록과 실험</h2><p data-context></p></div>
      <button data-close aria-label="닫기">닫기 ×</button></header>
    <div class="wh_tabs" role="navigation" aria-label="기록 창 화면">${Object.entries(tabs).map(([k,name])=>'<button data-pane-tab="'+k+'">'+name+'</button>').join("")}</div>
    <div class="wh_session_body">
      <section data-pane="record">
        <div class="wh_actions">
          <button data-save-run class="accent">실행 저장</button>
          <button data-open-run>파일 열기</button>
          <input type="file" accept=".json" data-file hidden>
        </div>
        <h3>지난 시점 다시 보기 <span data-time></span></h3>
        <input data-seek type="range" min="0" step="1" aria-label="재현할 시점">
        <div class="wh_actions"><button data-back>−30초</button><button data-forward>+30초</button>
        <button data-jump>여기서 다시 보기</button><button data-restore hidden>원본 실행으로 복귀</button></div>
        <p data-source></p>
        <details><summary>조작 이력</summary><ol data-history></ol></details>
      </section>
      <section data-pane="lab" class="wh_cards">
        <button data-compare><b>두 조건 비교</b><span>지금 시점부터 한 가지만 바꾼 결과와 나란히 봅니다.</span></button>
        <button data-repeat><b>여러 조건 실험표</b><span>피커 수와 규칙을 바꿔 가며 여러 번 돌려 평균과 편차를 봅니다.</span></button>
        <button data-disrupt><b>장애 실험</b><span>통로 폐쇄, 고장, 재고 부족을 넣고 회복 과정을 봅니다.</span></button>
        <button data-last hidden><b>마지막 비교 결과</b><span>방금 계산한 두 조건 비교를 다시 엽니다.</span></button>
      </section>
      <section data-pane="metric">
        <div data-metrics></div>
        <p>항목을 누르면 계산 기준이 나옵니다.</p>
        <div class="wh_actions"><button data-pin>현재 값 비교 기준으로 고정</button><button data-csv>지표 CSV</button></div>
        <p data-pin-note></p>
      </section>
      <section data-pane="fresh">
        <p>지금 실행을 지우고 처음부터 시작합니다. 필요하면 먼저 저장하세요.</p>
        <h3>기본 설정</h3>
        <div class="wh_fields">
          <label>실행 시드<input data-seed type="number" min="0" max="4294967295" required></label>
          <label>재고 시드<input data-stock type="number" min="0" max="4294967295" required></label>
          <label>지게차 수<select data-lifts><option>1</option><option>2</option></select></label>
          <label>경로 선택<select data-policy><option value="shipped">기본 경로</option><option value="frozen-shortest">최단 후보 고정</option></select></label>
        </div>
        <h3>업무 규칙</h3>
        <button type="button" data-field-mode>현장 동작 선택 · 자율 이동 + PDA + 상단 인출 + 배출 컨베이어</button>
        <label>포장·출고 방식<select data-pack-flow><option value="line">배출 컨베이어·상하차</option><option value="handled">작업자가 출고장까지 운반</option><option value="direct">일괄 인계</option></select></label>
        <div data-rules>${Object.entries(rules).map(([k,r])=>'<label><b>'+r.name+'</b><select data-rule="'+k+'">'+
          Object.entries(r.options).map(([v,name])=>'<option value="'+v+'">'+name+'</option>').join("")+'</select><small>'+r.text+'</small></label>').join("")}</div>
        <button data-new class="accent">새 조건으로 초기화</button>
      </section>
    </div><footer role="status"></footer>`;
  t.w.container.appendChild(dialog);
  const q = sel => dialog.querySelector(sel);
  // An experiment covers the panes below it; its own return button stops a running calculation first.
  function pane(id) {
    dialog.querySelector(".wm_compare:not([hidden]) [data-return]")?.click();
    for (const el of dialog.querySelectorAll("[data-pane]")) el.hidden = el.dataset.pane !== id;
    for (const el of dialog.querySelectorAll("[data-pane-tab]")) el.setAttribute("aria-current",String(el.dataset.paneTab === id));
  }
  for (const el of dialog.querySelectorAll("[data-pane-tab]")) el.onclick = () => pane(el.dataset.paneTab);
  dialog.addEventListener("click",e=>{ if (e.target.closest(".wh_cards button")) pane("lab"); },true);
  const note = text => { q("footer").textContent = text; };
  const guard = fn => async () => {
    try { await fn(); } catch (err) { note(err.message); }
  };
  const current = () => validate(t.recording.file(t.sim,window.__BUILD__),window.__BUILD__);
  const now = () => initialOf(t.sim,t.w.meta.strategy);
  const time = tick => (tick*FIXED_DT).toLocaleString("ko-KR")+"초";
  let file, pinned, resume = false, target;
  // The run on screen before the first jump. Later jumps from that preview (explored) must not replace it.
  let original, explored;
  function keepOriginal() {
    if (t.recording === explored) return;
    try { original = current(); } catch { original = null; }
  }
  const slider = q("[data-seek]");
  const seek = tick => {
    slider.value = tick;
    q("[data-time]").textContent = time(+slider.value) + " / " + time(+slider.max);
  };
  function select(input, title) {
    file = input;
    target = null;
    slider.max = input?.endTick || 0;
    seek(slider.max);
    for (const el of dialog.querySelectorAll("[data-seek],[data-back],[data-forward],[data-jump]")) el.disabled = !input;
    q("[data-source]").textContent = title;
    const history = q("[data-history]");
    history.replaceChildren();
    for (const a of (input?.commands || []).slice(-100)) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.textContent = time(a.tick) + " · " + (commandNames[a.type] || a.type) + " " + (a.value === undefined ? "" : JSON.stringify(a.value));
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
    q("[data-context]").textContent = s.strategy + " · " + time(t.sim.tickCount) + " · 피커 " + s.pickers + "명 · 포장대 " + s.packers + "개 · 지게차 " + s.forklifts + "대 · " + Object.keys(rules).filter(k=>rules[k].fixed && s.settings[k] !== "original").map(k=>rules[k].options[s.settings[k]]+" · ").join("") + "조작 " + t.recording.commands.length + "회";
    q("[data-seed]").value = s.seed;
    q("[data-stock]").value = s.stockSeed;
    q("[data-lifts]").value = s.forklifts;
    q("[data-pack-flow]").value=s.settings.packFlow || "direct";
    for (const el of dialog.querySelectorAll("[data-rule]")) el.value = s.settings[el.dataset.rule];
    q("[data-policy]").value = s.dispatchPolicy;
    showMetrics();
  }
  panel.querySelector("[data-session]").onclick = () => {
    if (dialog.open) return;
    resume = !t.paused;
    t.paused = true;
    refresh();
    pane("record");
    try {
      select(current(),"처음부터 이 시점까지 다시 계산해 보여 줍니다.");
      note("화면을 닫으면 원래 재생 상태로 돌아갑니다.");
    } catch (err) { select(null,"재현 불가"); note(err.message); }
    dialog.showModal();
  };
  // The event arrives after close() returns; the dialog may be open again by then.
  dialog.onclose = () => { if (dialog.open) return; t.paused = !resume; t.display(); };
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
    const json = JSON.parse(await blob.text()), input = validate(json.format === FORMAT ? json.run : json,window.__BUILD__);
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
  function jump() {
    keepOriginal();
    q("[data-restore]").hidden = !original;
    load(file.initial,file,+slider.value);
    explored = t.recording;
  }
  function restore() {
    if (!original) return;
    select(original,"원본 실행");
    load(original.initial,original,original.endTick);
    original=null;
    q("[data-restore]").hidden=true;
    note("다른 시점을 보기 전의 원본 실행으로 복귀했습니다.");
  }
  q("[data-jump]").onclick = guard(() => { jump(); if (target) t.showTarget(target); });
  q("[data-restore]").onclick = guard(restore);
  t.session = {
    canRestore:()=>!!original, restore,
    back(seconds) {
      select(current(),"현재 실행");
      seek(Math.max(0,t.sim.tickCount-seconds/FIXED_DT));
      jump();
    }
  };
  t.openSessionAt = (seconds, from) => {
    panel.querySelector("[data-session]").click();
    if (!file) return;
    target = from || null;
    seek(Math.round(seconds/FIXED_DT));
    note("‘여기서 다시 보기’를 누르면 처음부터 계산해 이 시점으로 이동합니다. 원본 실행으로 복귀할 수 있습니다.");
  };
  bindRepeat(dialog,t,{note,now});
  t.openRepeat = () => {
    panel.querySelector("[data-session]").click();
    q("[data-repeat]").click();
  };
  t.saveEvidence = build => {
    try { download("findings-"+t.sim.tickCount+".json",JSON.stringify(build(current()),null,1),"application/json"); }
    catch (err) { alert(err.message); }
  };
  bindComparison(dialog,t,now,current,download,(input,tick,label,from)=>{
    pane("record");
    select(input,label);
    target = from;
    seek(tick);
    note("‘여기서 다시 보기’를 누르면 이 조건의 결과로 이동합니다. 원본 실행으로 복귀하면 이후 변경은 사라집니다.");
  });
  bindDisruptions(dialog,t,{note,changed:()=>{ select(current(),"현재 실행"); refresh(); },
    compare:(value,label)=>t.openComparison(null,{value,label})});
  t.openDisruptions = () => {
    panel.querySelector("[data-session]").click();
    q("[data-disrupt]").click();
  };
  dialog.addEventListener("keydown",event=>event.stopPropagation());
  q("[data-field-mode]").onclick=()=>{
    for(const [key,value] of Object.entries({moveRule:"autonomous",scanRule:"physical",liftRule:"two-stop"}))
      q('[data-rule="'+key+'"]').value=value;
    q("[data-pack-flow]").value="line";
    note("현장 동작을 선택했습니다. 아래 새 조건으로 초기화를 누르면 적용됩니다.");
  };
  q("[data-new]").onclick = guard(() => load(normalize({...now(),seed:q("[data-seed]").valueAsNumber,
    stockSeed:q("[data-stock]").valueAsNumber,forklifts:+q("[data-lifts]").value,
    settings:{...now().settings,packFlow:q("[data-pack-flow]").value,...Object.fromEntries([...dialog.querySelectorAll("[data-rule]")].map(el=>[el.dataset.rule,el.value]))},dispatchPolicy:q("[data-policy]").value})));
}
