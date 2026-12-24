import { staffing, definitions } from "../session/findings";

const SEEDS = [101,102,103,104,105];
// Run the current settings again with other seeds, off the screen's thread, and keep the last result for the findings view.
export function bindRepeat(dialog, t, {note, now}) {
  t.findings = {minutes:0, repeat:null};
  const pane = document.createElement("section");
  pane.className = "wm_compare wm_repeat";
  pane.hidden = true;
  pane.innerHTML = `
    <h3>여러 시드로 반복</h3>
    <p data-setting></p>
    <form>
      <label>피커 수<select data-levels><option value="0">현재 인원만</option><option value="2" selected>2명 적게 · 현재 · 2명 많게</option></select></label>
      <label>시드<select data-seeds><option value="3" selected>3개</option><option value="5">5개</option></select></label>
      <label>한 번의 길이<select data-minutes><option value="30">30분</option><option value="60" selected>1시간</option><option value="120">2시간</option></select></label>
      <button class="accent" data-run>반복 실행</button>
      <button type="button" data-stop hidden>계산 중지</button>
    </form>
    <p>현재 설정으로 처음부터 새로 실행합니다. 화면의 실행에서 넣은 장애와 도중 조작은 포함하지 않습니다. 실행 시드와 재고 시드를 함께 바꿉니다.</p>
    <div data-result hidden>
      <p data-staffing></p>
      <div data-runs><table><thead><tr><th>피커</th><th>시드</th><th>피킹(켤레)</th><th>부족(라인)</th><th>출고(건)</th><th>대기 비중</th><th>기준을 넘은 항목</th></tr></thead><tbody></tbody></table></div>
      <button data-open>이상 탐색에서 보기</button>
    </div>
    <button data-return>실행 기록으로 돌아가기</button>`;
  const body = dialog.querySelector(".wh_session_body");
  body.after(pane);
  const q = s=>pane.querySelector(s), inputs = [...pane.querySelectorAll("select"),q("[data-run]")];
  let worker;
  function stop() {
    worker?.terminate();
    worker = null;
    q("[data-stop]").hidden = true;
    for (const el of inputs) el.disabled = false;
  }
  function back() { stop(); pane.hidden = true; body.hidden = false; }
  q("[data-return]").onclick = back;
  q("[data-stop]").onclick = ()=>{ stop(); note("계산을 중지했습니다."); };
  q("[data-open]").onclick = ()=>{ dialog.close(); t.w.container.parentElement.querySelector('[data-module="findings"]').click(); };
  dialog.addEventListener("close",back);

  function render({runs}) {
    q("[data-staffing]").textContent = staffing(t.findings.repeat).map(f=>f.subject+" · "+f.value+(f.counter[0] ? " ("+f.counter[0]+")" : "")).join(" / ");
    q("tbody").replaceChildren(...runs.map(r=>{
      const tr = document.createElement("tr");
      const names = [...new Set(r.findings.filter(f=>f.status === "found").map(f=>definitions[f.id].name))].join(", ") || "없음";
      for (const v of [r.pickers+"명",r.seed,r.picked,r.short,r.shipped,Math.round(r.wait*100)+"%",names]) tr.insertCell().textContent = v;
      return tr;
    }));
    q("[data-result]").hidden = false;
  }
  q("form").onsubmit = e=>{
    e.preventDefault();
    if (worker) return;
    const initial = now(), n = initial.pickers, step = +q("[data-levels]").value;
    const spec = {pickers:[...new Set([n-step,n,n+step])].filter(x=>x >= 1 && x <= 8), seeds:SEEDS.slice(0,+q("[data-seeds]").value), minutes:+q("[data-minutes]").value};
    const active = worker = new Worker("comparison.js");
    for (const el of inputs) el.disabled = true;
    q("[data-stop]").hidden = false;
    q("[data-result]").hidden = true;
    note(spec.pickers.length*spec.seeds.length+"회 실행 준비 중…");
    active.onmessage = ({data})=>{
      if (active !== worker) return;
      if (data.progress != null) { note("반복 실행 중… "+Math.round(data.progress*100)+"%"); return; }
      stop();
      if (data.error) { note(data.error); return; }
      t.findings.repeat = data.result;
      render(data.result);
      note("시드 "+spec.seeds.length+"개의 결과입니다. 이 설정에서 반복되는지 볼 뿐 현장에서도 그렇다는 뜻은 아닙니다.");
    };
    active.onerror = ()=>{ if (active === worker) { stop(); note("반복 프로그램을 불러오지 못했습니다. 빌드 상태를 확인하세요."); } };
    active.postMessage({again:{initial,spec}});
  };
  dialog.querySelector("[data-repeat]").onclick = ()=>{
    const s = now();
    q("[data-setting]").textContent = s.strategy+" · 피커 "+s.pickers+"명 · 포장대 "+s.packers+"개 · 지게차 "+s.forklifts+"대";
    body.hidden = true;
    pane.hidden = false;
    q("[data-run]").focus();
  };
}
