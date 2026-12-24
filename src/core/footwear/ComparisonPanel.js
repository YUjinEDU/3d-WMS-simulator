import { FIXED_DT } from "../sim";

const fields={pickers:"피커 수",packers:"포장대 수",facePolicy:"피킹 위치 순서"};
const policies={original:"기존 위치 순서","recorded-first":"전산 가용량 우선"};
const measures=[["picked","실물 피킹","켤레"],["short","피킹 부족","라인"],["packed","포장 완료","건"],
  ["shipped","출고 완료","건"],["wait","피커 누적 대기","초"]];
const fmt=n=>n.toLocaleString("ko-KR",{maximumFractionDigits:2});
const label=(key,v)=>policies[v] || v+(key==="pickers"?"명":"개");
const delta=n=>(n>0?"+":"")+fmt(n);

export function bindComparison(dialog,now,current,download,loadPreview) {
  const pane=document.createElement("section");
  pane.className="wm_compare";
  pane.hidden=true;
  pane.innerHTML=`
    <h3>현재 시점부터 두 조건 비교</h3>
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
      <table><thead><tr><th>구간 실적</th><th>현재 A</th><th>변경 B</th><th>B − A</th></tr></thead><tbody></tbody></table>
      <details open><summary>시간별 누적 피킹 · 켤레</summary><div data-series></div></details>
      <h3>가장 긴 연속 교통 대기</h3>
      <p>비교 구간 안에서 피커가 연속으로 대기한 시간입니다. 시점 선택 후 실행 기록에서 다시 볼 수 있습니다.</p>
      <div data-arms></div>
      <button data-export>분 단위 결과 CSV</button>
    </div>
    <button data-return>실행 기록으로 돌아가기</button>`;
  const body=dialog.querySelector(".wh_session_body");
  body.after(pane);
  const q=s=>pane.querySelector(s);
  const note=text=>{dialog.querySelector("footer").textContent=text;};
  const field=q("[data-field]"), value=q("[data-value]"), duration=q("[data-duration]");
  for(const [key,title] of Object.entries(fields)) field.add(new Option(title,key));
  let worker,source,scenario,result;
  function stop() {
    worker?.terminate();
    worker=null;
    q("[data-cancel]").hidden=true;
    for(const el of [field,value,duration,q("[data-calc]")]) el.disabled=false;
  }
  function back() {
    stop();
    result=null;
    source=null;
    pane.hidden=true;
    body.hidden=false;
    note("현재 실행은 그대로 유지됩니다.");
  }
  q("[data-return]").onclick=back;
  q("[data-cancel]").onclick=()=>{stop();note("계산을 중지했습니다.");};
  dialog.addEventListener("close",back);
  function reset() {
    result=null;
    q("[data-output]").hidden=true;
    note("아직 적용하지 않은 시간 탐색이나 새 실행 설정은 반영되지 않습니다.");
  }
  function choices() {
    const key=field.value;
    const base=key==="facePolicy" ? scenario.settings.facePolicy : scenario[key];
    q("[data-base]").textContent=label(key,base);
    const values=key==="facePolicy" ? Object.keys(policies) : [1,2,3,4,5,6,7,8];
    value.replaceChildren(...values.filter(v=>v!==base).map(v=>new Option(label(key,v),String(v))));
    if(key!=="facePolicy") value.value=String(base===8 ? 7 : base+1);
    reset();
  }
  field.onchange=choices;
  value.onchange=duration.onchange=reset;
  dialog.querySelector("[data-compare]").onclick=()=>{
    try { source=current(); scenario=now(); } catch(err) { note(err.message);return; }
    body.hidden=true;
    pane.hidden=false;
    pane.scrollTop=0;
    q("[data-start]").textContent=scenario.strategy+" · 경과 "+fmt(source.endTick*FIXED_DT)+"초 · 피커 "+scenario.pickers+
      "명 · 포장대 "+scenario.packers+"개 · 실행 시드 "+scenario.seed;
    choices();
    field.focus();
  };
  function action(title,fn) {
    const b=document.createElement("button");
    b.textContent=title;
    b.onclick=fn;
    return b;
  }
  function render({a,b,key,minutes}) {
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
      const hit=arm.longest;
      info.textContent=name+" · "+label(key,arm.value)+"　"+(hit ? hit.id+" "+fmt(hit.seconds)+"초" : "대기 없음");
      row.append(info);
      if(hit) row.append(action("대기 시점 선택",()=>{
        back();
        loadPreview(arm.file,hit.tick,name+" · "+hit.id+" 대기 "+fmt(hit.seconds)+"초",hit.id);
      }));
      row.append(action(name+" 실행 저장",()=>download("warehouse-"+arm.file.endTick+"-"+name+".json",
        JSON.stringify(arm.file,null,2),"application/json")));
      arms.append(row);
    }
    q("[data-output]").hidden=false;
    pane.scrollTop=0;
    note("동일한 시작 기록에서 계산한 한 쌍의 결과입니다. 반복 실험의 평균이나 인과 효과로 해석하지 마세요.");
  }
  q("form").onsubmit=e=>{
    e.preventDefault();
    if(worker) return;
    reset();
    const key=field.value;
    const change={key,value:key==="facePolicy" ? value.value : Number(value.value)};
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
        render(result);
      };
      active.onerror=()=>{ if(active===worker){stop();note("비교 프로그램을 불러오지 못했습니다. 빌드 상태를 확인하세요.");} };
      active.postMessage({source,change,minutes:Number(duration.value)});
    } catch(err) {stop();note(err.message);}
  };
  q("[data-export]").onclick=()=>{
    const rows=[["model","strategy","seed","stockSeed","start_tick","arm","setting","value","minutes",...measures.map(m=>m[0])]];
    for(const [name,arm] of [["A",result.a],["B",result.b]]) {
      arm.series.forEach((r,i)=>rows.push([source.model,scenario.strategy,scenario.seed,scenario.stockSeed,result.start,
        name,result.key,arm.value,i+1,...measures.map(([id])=>r[id])]));
    }
    download("comparison-"+result.start+".csv","\uFEFF"+rows.map(r=>r.join(",")).join("\r\n"),"text/csv;charset=utf-8");
  };
}
