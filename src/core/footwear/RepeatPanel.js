import { staffing, definitions, levelOf } from "../session/findings";
import { experiment, verdict, MEASURES } from "../session/experiment";
import { rules, isRule } from "../session/ruleText";
import { moveLine } from "../session/moveText";
import { scanLine } from "../session/scanText";
import { exportRows } from "./csv";

const SEEDS = [101,102,103,104,105];
const one = n=>n.toLocaleString("ko-KR",{maximumFractionDigits:1});
const signed = n=>(n > 0 ? "+" : "")+one(n);
const said = {better:"모두 좋아짐", worse:"모두 나빠짐", same:"차이 없음"};
// Run the current settings again under several conditions and seeds, off the screen's thread. The result fills the
// table here and the findings view (which reads only the runs that kept the current settings).
export function bindRepeat(dialog, t, {note, now}) {
  t.findings = {minutes:0, repeat:null};
  const pane = document.createElement("section");
  pane.className = "wm_compare wm_repeat";
  pane.hidden = true;
  pane.innerHTML = `
    <h3>여러 조건 실험표</h3>
    <p>조건마다 같은 시드들로 처음부터 돌려 평균을 냅니다. 화면의 실행은 그대로 있고, 그 안의 장애와 도중 조작은 넣지 않습니다.</p>
    <form>
      <fieldset><legend>피커 수 (네 가지까지)</legend><div data-pickers-set>${[1,2,3,4,5,6,7,8].map(n=>'<label><input type="checkbox" value="'+n+'">'+n+'</label>').join("")}</div></fieldset>
      <label>함께 바꿀 항목<select data-factor><option value="">없음</option><option value="packers">포장대 수</option>
        ${Object.entries(rules).map(([k,r])=>'<option value="'+k+'">'+r.name+'</option>').join("")}</select></label>
      <fieldset data-levels-box hidden><legend>비교할 값 (네 가지까지)</legend><div data-levels></div></fieldset>
      <label>시드<select data-seeds><option value="3" selected>3개</option><option value="5">5개</option></select></label>
      <label>한 번의 길이<select data-minutes><option value="30">30분</option><option value="60" selected>1시간</option><option value="120">2시간</option></select></label>
      <button class="accent" data-run>실험 실행</button>
      <button type="button" data-stop hidden>계산 중지</button>
      <span data-count></span>
    </form>
    <div data-result hidden>
      <div data-table><table><thead></thead><tbody></tbody></table></div>
      <p>큰 숫자는 평균, 괄호는 가장 작은 값과 큰 값입니다. 아래 줄은 기준과의 차이를 같은 시드끼리 비교한 것입니다. 시드마다 방향이 다르면 이 실험만으로는 판단하지 마세요. 부족과 대기는 처리량이 줄어도 함께 줄 수 있으니 피킹, 출고와 같이 보세요.</p>
      <p data-staffing></p>
      <details data-runs><summary>시드별 결과</summary><div><table><thead><tr><th>피커</th><th data-level-name></th><th>시드</th><th>피킹(켤레)</th><th>부족(라인)</th><th>출고(건)</th><th>대기 비중</th><th>기준을 넘은 항목</th><th data-moves>자율 이동 (완료/시작)</th><th data-scans>PDA 스캔</th></tr></thead><tbody></tbody></table></div></details>
      <div class="wh_actions"><button data-export>표 CSV</button><button data-open>이상 탐색에서 보기</button></div>
    </div>
    <button data-return>실험 목록으로</button>`;
  const body = dialog.querySelector(".wh_session_body");
  body.after(pane);
  const q = s=>pane.querySelector(s), inputs = ()=>pane.querySelectorAll("form :is(select,input,[data-run])"), factor = q("[data-factor]");
  const picked = box=>[...q(box).querySelectorAll("input:checked")].map(x=>x.value);
  const levelText = (key,v)=>key === "packers" ? v+"개" : rules[key].options[v];
  let worker, started;
  function spec() {
    const key = factor.value, values = picked("[data-levels]").map(v=>isRule(key) ? v : +v);
    return {pickers:picked("[data-pickers-set]").map(Number), seeds:SEEDS.slice(0,+q("[data-seeds]").value), minutes:+q("[data-minutes]").value, ...(key && {factor:{key,values}})};
  }
  function count() {
    const s = spec(), levels = s.factor ? s.factor.values.length : 1, n = s.pickers.length*levels;
    const wrong = !n || s.pickers.length > 4 || levels > 4;
    q("[data-count]").textContent = !n ? "조건을 하나 이상 고르세요." : wrong ? "한 항목에 네 가지까지 고를 수 있습니다." : "조건 "+n+"개 × 시드 "+s.seeds.length+"개 = "+n*s.seeds.length+"회";
    q("[data-run]").disabled = wrong || Boolean(worker);
  }
  function choose() {
    const key = factor.value, s = now(), own = key && levelOf(s,key);
    const values = !key ? [] : key === "packers" ? [1,2,3,4,5,6,7,8] : Object.keys(rules[key].options);
    q("[data-levels-box]").hidden = !key;
    q("[data-levels]").replaceChildren(...values.map(v=>{
      const label = document.createElement("label"), box = document.createElement("input");
      box.type = "checkbox"; box.value = v;
      box.checked = isRule(key) || v === own || v === own-1;
      label.append(box,levelText(key,v)+(v === own ? " (현재)" : ""));
      return label;
    }));
    count();
  }
  factor.onchange = choose;
  q("form").addEventListener("change",count);
  function stop() {
    worker?.terminate();
    worker = null;
    q("[data-stop]").hidden = true;
    for (const el of inputs()) el.disabled = false;
    count();
  }
  function back() { stop(); pane.hidden = true; body.hidden = false; }
  q("[data-return]").onclick = back;
  q("[data-stop]").onclick = ()=>{ stop(); note("계산을 중지했습니다."); };
  q("[data-open]").onclick = ()=>{ dialog.close(); t.w.container.parentElement.querySelector('[data-module="findings"]').click(); };
  dialog.addEventListener("close",()=>{ if (!dialog.open) back(); });

  let table;
  const element = (tag,text,name)=>{ const el = document.createElement(tag); el.textContent = text; if (name) el.className = name; return el; };
  function render(result) {
    const {factor:f} = result.spec, ex = experiment(result);
    const head = ["피커",...(f ? [f.key === "packers" ? "포장대" : rules[f.key].name] : []),...MEASURES.map(([,name,unit])=>name+" ("+unit+")")];
    const names = r=>[r.pickers+"명",...(f ? [levelText(f.key,r.level)] : [])];
    q("[data-table] thead").replaceChildren(document.createElement("tr"));
    q("[data-table] thead tr").append(...head.map(h=>element("th",h)));
    q("[data-table] tbody").replaceChildren(...ex.rows.map(r=>{
      const tr = document.createElement("tr");
      if (r.base) tr.className = "base";
      names(r).forEach((n,i)=>tr.append(element("td",n+(r.base && !i ? " · 기준" : ""))));
      for (const [key] of MEASURES) {
        const c = r.cells[key], td = tr.insertCell(), v = verdict(c.diff,ex.seeds);
        td.append(element("b",one(c.mean)),element("span"," ("+one(c.min)+"~"+one(c.max)+")"));
        if (c.diff) td.append(element("small",signed(c.diff.mean)+" · "+(said[v] || c.diff.better+"개 좋아짐, "+c.diff.worse+"개 나빠짐"),v));
      }
      return tr;
    }));
    table = [["피커",f ? f.key : "항목","기준 조건",...MEASURES.flatMap(([,name])=>[name+" 평균",name+" 최소",name+" 최대",name+" 기준과의 차이",name+" 좋아진 시드",name+" 나빠진 시드"])],
      ...ex.rows.map(r=>[r.pickers,f ? levelText(f.key,r.level) : "",r.base ? "예" : "",...MEASURES.flatMap(([key])=>{
        const c = r.cells[key]; return [c.mean,c.min,c.max,c.diff?.mean ?? "",c.diff?.better ?? "",c.diff?.worse ?? ""].map(x=>typeof x === "number" ? +x.toFixed(2) : x); })])];
    const gain = staffing(result).filter(x=>x.status !== "insufficient");
    q("[data-staffing]").textContent = gain.length ? "증원 효과 · "+gain.map(x=>x.subject+" "+x.value).join(", ") : "";
    q("[data-level-name]").textContent = f ? head[1] : "항목";
    const more = [["moves",moveLine],["scans",scanLine]].filter(([key])=>{
      const any = result.runs.some(r=>r[key]);
      q("[data-"+key+"]").hidden = !any;
      return any;
    });
    q("[data-runs] tbody").replaceChildren(...result.runs.map(r=>{
      const tr = document.createElement("tr");
      const over = [...new Set(r.findings.filter(x=>x.status === "found").map(x=>definitions[x.id].name))].join(", ") || "없음";
      for (const v of [r.pickers+"명",f ? levelText(f.key,r.level) : "—",r.seed,r.picked,r.short,r.shipped,Math.round(r.wait*100)+"%",over,...more.map(([key,line])=>r[key] ? line(r[key]) : "—")]) tr.insertCell().textContent = v;
      return tr;
    }));
    q("[data-result]").hidden = false;
  }
  q("[data-export]").onclick = ()=>exportRows("experiment",table);
  q("form").onsubmit = e=>{
    e.preventDefault();
    if (worker) return;
    const initial = now(), request = spec();
    const active = worker = new Worker("comparison.js");
    for (const el of inputs()) el.disabled = true;
    q("[data-stop]").hidden = false;
    q("[data-result]").hidden = true;
    note("준비 중…");
    started = performance.now();
    active.onmessage = ({data})=>{
      if (active !== worker) return;
      if (data.progress != null) {
        const left = (performance.now()-started)/1000*(1/data.progress-1);
        note("실험 중… "+Math.round(data.progress*100)+"% · 약 "+(left < 60 ? Math.ceil(left)+"초" : Math.ceil(left/60)+"분")+" 남음");
        return;
      }
      stop();
      if (data.error) { note(data.error); return; }
      t.findings.repeat = data.result;
      render(data.result);
      note("이 모델 안에서의 결과입니다. 현장에서도 같다는 뜻은 아닙니다.");
    };
    active.onerror = ()=>{ if (active === worker) { stop(); note("실험 프로그램을 불러오지 못했습니다. 빌드 상태를 확인하세요."); } };
    active.postMessage({again:{initial,spec:request}});
  };
  dialog.querySelector("[data-repeat]").onclick = ()=>{
    const n = now().pickers;
    if (!picked("[data-pickers-set]").length) for (const el of q("[data-pickers-set]").querySelectorAll("input")) el.checked = [n-2,n,n+2].includes(+el.value);
    choose();
    body.hidden = true;
    pane.hidden = false;
    q("[data-pickers-set] input").focus();
  };
}
