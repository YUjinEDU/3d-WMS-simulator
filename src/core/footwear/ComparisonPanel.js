import { FIXED_DT } from "../sim";
import { stateOf } from "./Operations";
import { rules, isRule, useText } from "../session/ruleText";
import { kinds, states, minutes, describe } from "../session/disruptionText";

const fields={pickers:"피커 수",packers:"포장대 수",...Object.fromEntries(Object.entries(rules).map(([k,r])=>[k,r.name]))};
const measures=[["picked","실물 피킹","켤레"],["short","피킹 부족","라인"],["packed","포장 완료","건"],
  ["shipped","출고 완료","건"],["wait","피커 누적 대기","초"]];
const fmt=n=>n.toLocaleString("ko-KR",{maximumFractionDigits:2});
const at=tick=>"+"+fmt(tick*FIXED_DT)+"초";
const label=(key,v)=>key==="disrupt" ? (v ? kinds[v.kind].name : "장애 없음") : isRule(key) ? rules[key].options[v] : v+(key==="pickers"?"명":"개");
const delta=n=>(n>0?"+":"")+fmt(n);

export function bindComparison(dialog,t,now,current,download,loadPreview) {
  const pane=document.createElement("section");
  pane.className="wm_compare";
  pane.hidden=true;
  pane.innerHTML=`
    <h3>현재 시점부터 두 조건 비교</h3>
    <p data-focus hidden></p>
    <p data-start></p>
    <form>
      <label>변경 항목<select data-field></select></label>
      <label>현재 A<strong data-base></strong></label>
      <label>변경 B<select data-value></select></label>
      <label>이후 시간<select data-duration>
        <option value="5">5분</option><option value="15" selected>15분</option>
        <option value="30">30분</option><option value="60">1시간</option>
      </select></label>
      <button class="accent" data-calc>비교 실행</button>
      <button type="button" data-cancel hidden>계산 중지</button>
    </form>
    <p>두 조건 모두 연속 재생합니다. 인원을 줄여도 이미 시작한 작업은 마친 뒤 빠집니다. 기존 예약은 유지됩니다.</p>
    <div data-output hidden>
      <dl data-check></dl>
      <table><thead><tr><th>구간 실적</th><th>현재 A</th><th>변경 B</th><th>B − A</th></tr></thead><tbody></tbody></table>
      <details open><summary>시간별 누적 피킹 · 켤레</summary><div data-series></div></details>
      <h3>긴 교통 대기 · 조건별 상위 3건</h3>
      <p>비교 구간 안에서만 잰 피커의 연속 대기입니다. 선택하면 그 대기의 마지막 시점을 불러옵니다.</p>
      <div data-arms></div>
      <h3>종료 시점에 결과가 다른 주문 <span data-diff-count></span></h3>
      <p>상태, 피킹 수, 부족 수를 같은 시각에 대조했습니다. 변경 조건이 원인이라는 뜻은 아닙니다.</p>
      <div data-orders><table><thead><tr><th>주문</th><th>현재 A</th><th>변경 B</th><th>그 시점의 처리 과정</th></tr></thead><tbody></tbody></table></div>
      <div class="wh_actions"><button data-export>분 단위 결과 CSV</button><button data-copy-result>비교 요약 복사</button></div>
      <textarea data-summary hidden readonly rows="7" aria-label="비교 요약"></textarea>
    </div>
    <button data-return>실험 목록으로</button>`;
  const body=dialog.querySelector(".wh_session_body");
  body.after(pane);
  const q=s=>pane.querySelector(s);
  const note=text=>{dialog.querySelector("footer").textContent=text;};
  const field=q("[data-field]"), value=q("[data-value]"), duration=q("[data-duration]");
  // A rule fixed at the start cannot change from here on: the table of repeated runs compares it.
  for(const [key,title] of Object.entries(fields)) if(!rules[key]?.fixed) field.add(new Option(title,key));
  let worker,source,scenario,result,last,disturbance;
  function stop() {
    worker?.terminate();
    worker=null;
    q("[data-cancel]").hidden=true;
    for(const el of [field,value,duration,q("[data-calc]")]) el.disabled=false;
  }
  function back() {
    stop();
    pane.hidden=true;
    body.hidden=false;
    note("현재 실행은 그대로 유지됩니다.");
  }
  q("[data-return]").onclick=back;
  q("[data-cancel]").onclick=()=>{stop();note("계산을 중지했습니다.");};
  dialog.addEventListener("close",()=>{ if(!dialog.open) back(); });
  function reset() {
    result=null;
    q("[data-output]").hidden=q("[data-summary]").hidden=true;
    note("아직 적용하지 않은 시간 탐색이나 새 실행 설정은 반영되지 않습니다.");
  }
  function choices() {
    const key=field.value;
    if(key==="disrupt") {
      q("[data-base]").textContent="장애 없음";
      value.replaceChildren(new Option(disturbance.label,"disrupt"));
      reset();
      return;
    }
    const base=isRule(key) ? scenario.settings[key] : scenario[key];
    q("[data-base]").textContent=label(key,base);
    const values=isRule(key) ? Object.keys(rules[key].options) : [1,2,3,4,5,6,7,8];
    value.replaceChildren(...values.filter(v=>v!==base).map(v=>new Option(label(key,v),String(v))));
    if(!isRule(key)) value.value=String(base===8 ? 7 : base+1);
    reset();
  }
  field.onchange=choices;
  value.onchange=duration.onchange=reset;
  function show(focus) {
    body.hidden=true;
    pane.hidden=false;
    pane.scrollTop=0;
    q("[data-focus]").hidden=!focus;
    q("[data-focus]").textContent=focus ? "살펴보던 대기 · "+focus : "";
    q("[data-start]").textContent=baseline();
    field.querySelector("[value=disrupt]")?.remove();
    if(disturbance) { field.add(new Option("장애","disrupt")); field.value="disrupt"; }
    else if(!field.value) field.value="pickers";
    choices();
  }
  const rulesInUse=()=>Object.keys(rules).filter(k=>scenario.settings[k]!=="original").map(k=>fields[k]+" "+label(k,scenario.settings[k])).join(" · ") || "업무 규칙 기본";
  const baseline=()=>scenario.strategy+" · 시작 "+at(source.endTick)+" (tick "+source.endTick+") · 피커 "+scenario.pickers+
    "명 · 포장대 "+scenario.packers+"개 · "+rulesInUse()+" · 시드 "+scenario.seed+" / 재고 "+scenario.stockSeed+
    " · 조작 "+source.commands.length+"회";
  function begin(focus,added=null) {
    let next, settings;
    try { next=current(); settings=now(); } catch(err) { note(err.message);return; }
    source=next; scenario=settings; disturbance=added;
    show(focus);
    field.focus();
  }
  dialog.querySelector("[data-compare]").onclick=()=>begin();
  t.openComparison=(focus,added)=>{
    t.panel.querySelector("[data-session]").click();
    begin(focus,added);
  };
  // The finished pair keeps its own source, so it stays readable, and can be extended, after looking around in it.
  dialog.querySelector("[data-last]").onclick=()=>{
    ({source,scenario,disturbance}=last);
    show();
    field.value=last.result.key;
    choices();
    if(!disturbance) value.value=String(last.result.b.value);
    duration.value=String(last.result.minutes);
    result=last.result;
    render(result);
  };
  function action(title,fn) {
    const b=document.createElement("button");
    b.textContent=title;
    b.onclick=fn;
    return b;
  }
  // What was held equal, what changed, and which stretch was measured. compareFrom refuses to run if either arm
  // does not reproduce the source at the start tick.
  function check({a,b,key,minutes:length,start,end}) {
    const events=arm=>arm.disruptions.map(e=>describe(e,t.w.zoneName)+" "+states[e.state]+
      (e.start==null ? "" : ", "+kinds[e.kind].affected+" "+e.affected)+(e.recovered!=null ? ", 해제 후 "+(e.recovered-e.end<240 ? "1분 이내" : minutes(e.recovered-e.end)+"분에")+" 회복" : e.backlog ? ", 남은 작업 "+e.backlog : "")).join(" / ") || "없음";
    const extra=a.disruptions.length || b.disruptions.length ? [["장애","A "+events(a)+". B "+events(b)],
      ["수량 보존",a.closure===0 && b.closure===0 ? "A, B 모두 입고·재고·작업 중·출고 수량의 합이 맞음" : "합계 차이 A "+a.closure+", B "+b.closure+"켤레. 결과를 쓰지 마세요."]] : [];
    if(isRule(key)) extra.push(["규칙 사용","B에서 "+(key==="facePolicy" ? "횟수를 세지 않음" : useText(b.ruleUse))]);
    return [["기준",baseline()],
      ["변경",(fields[key] ? fields[key]+" " : "")+label(key,a.value)+" → "+label(key,b.value)+". 다른 설정과 시드, 시작 전 조작은 같음"],
      ["구간",at(start)+" → "+at(end)+" ("+length+"분). A와 B 모두 시작 시점에서 원본과 일치, 종료 tick "+end+" 동일"],...extra];
  }
  function preview(arm,name,tick,text,from) {
    back();
    loadPreview(arm.file,tick,name+" · "+label(result.key,arm.value)+" · "+text,from);
  }
  function render(data) {
    const {a,b,key,minutes,orders}=data;
    q("[data-check]").replaceChildren(...check(data).flatMap(([name,text])=>{
      const dt=document.createElement("dt"), dd=document.createElement("dd");
      dt.textContent=name;dd.textContent=text;
      return [dt,dd];
    }));
    const table=q("tbody");
    table.replaceChildren();
    for(const [id,title,unit] of measures) {
      const row=table.insertRow();
      for(const text of [title+" ("+unit+")",fmt(a.summary[id]),fmt(b.summary[id]),delta(b.summary[id]-a.summary[id])])
        row.insertCell().textContent=text;
    }
    const chart=q("[data-series]");
    chart.replaceChildren();
    const max=Math.max(1,a.summary.picked,b.summary.picked);
    for(let i=minutes/5-1;i<minutes;i+=minutes/5) {
      const x=a.series[i].picked,y=b.series[i].picked;
      const row=document.createElement("div");
      row.innerHTML='<span></span><div><i></i><i></i></div><span></span>';
      row.firstChild.textContent=(i+1)+"분";
      row.children[1].firstChild.style.width=x/max*100+"%";
      row.children[1].lastChild.style.width=y/max*100+"%";
      row.lastChild.textContent="A "+x+"  /  B "+y;
      chart.append(row);
    }
    const arms=q("[data-arms]");
    arms.replaceChildren();
    for(const [name,arm] of [["A",a],["B",b]]) {
      const row=document.createElement("div"), info=document.createElement("strong");
      info.textContent=name+" · "+label(key,arm.value)+(arm.waits.length ? "" : "　대기 없음");
      row.append(info);
      for(const hit of arm.waits) {
        const main=Object.entries(hit.blockers).sort((x,y)=>y[1]-x[1])[0][0];
        const text=hit.id+" "+fmt(hit.seconds)+"초 · "+t.w.zoneName(hit.zone)+" · 차단 "+(main || "기록 없음")+(hit.open ? " · 종료 시점에도 대기" : "");
        row.append(action(text,()=>preview(arm,name,hit.tick,text,{actor:hit.id})));
      }
      row.append(action(name+" 실행 저장",()=>download("warehouse-"+arm.file.endTick+"-"+name+".json",
        JSON.stringify(arm.file,null,2),"application/json")));
      arms.append(row);
    }
    q("[data-diff-count]").textContent=orders.total+"건 / "+orders.compared+"건"+(orders.total>orders.rows.length ? " · 앞의 "+orders.rows.length+"건 표시" : "");
    const outcome=o=>o ? stateOf(o.status)+" · 피킹 "+o.pickedQty+" · 부족 "+o.shortQty : "아직 방출되지 않음";
    q("[data-orders] tbody").replaceChildren(...orders.rows.map(o=>{
      const tr=document.createElement("tr");
      for(const text of [o.id,outcome(o.a),outcome(o.b)]) tr.insertCell().textContent=text;
      const links=tr.insertCell();
      for(const [name,arm,has] of [["A",a,o.a],["B",b,o.b]]) if(has)
        links.append(action(name+"에서 보기",()=>preview(arm,name,arm.file.endTick,"주문 "+o.id,{order:o.id})));
      return tr;
    }));
    q("[data-orders]").hidden=!orders.total;
    q("[data-output]").hidden=false;
    pane.scrollTop=q("form").offsetTop-pane.offsetTop-10;
    note("동일한 시작 기록에서 계산한 한 쌍의 결과입니다. 반복 실험의 평균이나 인과 효과로 해석하지 마세요.");
  }
  q("form").onsubmit=e=>{
    e.preventDefault();
    if(worker) return;
    reset();
    const key=field.value;
    const change={key,value:key==="disrupt" ? disturbance.value : isRule(key) ? value.value : Number(value.value)};
    try {
      const active=new Worker("comparison.js");
      worker=active;
      q("[data-cancel]").hidden=false;
      for(const el of [field,value,duration,q("[data-calc]")]) el.disabled=true;
      note("시작 기록 대조 중…");
      active.onmessage=({data})=>{
        if(active!==worker) return;
        if(data.progress!=null) { note("두 조건 계산 중… "+Math.round(data.progress*100)+"%");return; }
        stop();
        if(data.error) { note(data.error);return; }
        result=data.result;
        last={result,source,scenario,disturbance};
        dialog.querySelector("[data-last]").hidden=false;
        render(result);
      };
      active.onerror=()=>{ if(active===worker){stop();note("비교 프로그램을 불러오지 못했습니다. 빌드 상태를 확인하세요.");} };
      active.postMessage({source,change,minutes:Number(duration.value)});
    } catch(err) {stop();note(err.message);}
  };
  q("[data-copy-result]").onclick=async()=>{
    const area=q("[data-summary]"), {a,b}=result;
    area.value=["WMS 조건 비교 · 한 쌍의 실행 결과이며 인과나 평균이 아님",...check(result).map(r=>r.join(" · ")),
      ...measures.map(([id,title,unit])=>title+" · A "+fmt(a.summary[id])+" / B "+fmt(b.summary[id])+" / 차이 "+delta(b.summary[id]-a.summary[id])+unit),
      "결과가 다른 주문 · "+result.orders.total+"건 / "+result.orders.compared+"건","모델 "+source.model.slice(0,12)+" · 데이터 "+source.data.slice(0,12)].join("\n");
    try { await navigator.clipboard.writeText(area.value); note("비교 요약을 복사했습니다. 재현하려면 A·B 실행 파일도 함께 전달하세요."); }
    catch { area.hidden=false; area.focus(); area.select(); note("선택한 요약을 Ctrl+C 또는 ⌘C로 복사하세요."); }
  };
  q("[data-export]").onclick=()=>{
    const rows=[["model","strategy","seed","stockSeed","start_tick","arm","setting","value","minutes",...measures.map(m=>m[0])]];
    for(const [name,arm] of [["A",result.a],["B",result.b]]) {
      arm.series.forEach((r,i)=>rows.push([source.model,scenario.strategy,scenario.seed,scenario.stockSeed,result.start,
        name,result.key,arm.value?.kind || arm.value || "none",i+1,...measures.map(([id])=>r[id])]));
    }
    download("comparison-"+result.start+".csv","\uFEFF"+rows.map(r=>r.join(",")).join("\r\n"),"text/csv;charset=utf-8");
  };
}
