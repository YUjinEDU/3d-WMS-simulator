import { FIXED_DT } from "../sim";
import { stateOf } from "./Operations";
import { rules, isRule, useText } from "../session/ruleText";
import { kinds, states, minutes, describe } from "../session/disruptionText";
import { t, num, getLang, shown } from "../words";

const fields={pickers:t("ws.pickers"),packers:t("ws.benches"),...Object.fromEntries(Object.entries(rules).map(([k,r])=>[k,r.name]))};
const measures=[["picked",t("cmp.m.picked"),t("unit.pairs")],["short",t("cmp.m.short"),t("unit.lines")],["packed",t("state.order.packed"),t("unit.cases")],
  ["shipped",t("state.order.shipped"),t("unit.cases")],["wait",t("cmp.m.wait"),t("unit.s")]];
const fmt=n=>num(n,{maximumFractionDigits:2});
const at=tick=>t("cmp.at", { seconds: fmt(tick*FIXED_DT) });
const label=(key,v)=>key==="disrupt" ? (v ? kinds[v.kind].name : t("cmp.nodisrupt")) : isRule(key) ? rules[key].options[v] : v+(key==="pickers"?t("cmp.unit.pickers"):t("cmp.unit.benches"));
const delta=n=>(n>0?"+":"")+fmt(n);

export function bindComparison(dialog,tl,now,current,download,loadPreview) {
  const pane=document.createElement("section");
  pane.className="wm_compare";
  pane.hidden=true;
  pane.innerHTML=`
    <h3>${t("cmp.title")}</h3>
    <p data-focus hidden></p>
    <p data-start></p>
    <form>
      <label>${t("cmp.field")}<select data-field></select></label>
      <label>${t("cmp.a")}<strong data-base></strong></label>
      <label>${t("cmp.b")}<select data-value></select></label>
      <label>${t("cmp.after")}<select data-duration>
        <option value="5">${t("cmp.m5")}</option><option value="15" selected>${t("cmp.m15")}</option>
        <option value="30">${t("cmp.m30")}</option><option value="60">${t("cmp.h1")}</option>
      </select></label>
      <button class="accent" data-calc>${t("cmp.run")}</button>
      <button type="button" data-cancel hidden>${t("rep.stop")}</button>
    </form>
    <p>${t("cmp.note")}</p>
    <div data-output hidden>
      <dl data-check></dl>
      <table><thead><tr><th>${t("cmp.result")}</th><th>${t("cmp.a")}</th><th>${t("cmp.b")}</th><th>B − A</th></tr></thead><tbody></tbody></table>
      <details open><summary>${t("cmp.chart")}</summary><div data-series></div></details>
      <h3>${t("cmp.waits")}</h3>
      <p>${t("cmp.waits.note")}</p>
      <div data-arms></div>
      <h3>${t("cmp.diff")} <span data-diff-count></span></h3>
      <p>${t("cmp.diff.note")}</p>
      <div data-orders><table><thead><tr><th>${t("ops.col.order")}</th><th>${t("cmp.a")}</th><th>${t("cmp.b")}</th><th>${t("cmp.process")}</th></tr></thead><tbody></tbody></table></div>
      <div class="wh_actions"><button data-export>${t("cmp.csv")}</button><button data-copy-result>${t("cmp.copy")}</button></div>
      <textarea data-summary hidden readonly rows="7" aria-label="${t("cmp.summary")}"></textarea>
    </div>
    <button data-return>${t("dp.back")}</button>`;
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
    note(t("cmp.kept"));
  }
  q("[data-return]").onclick=back;
  q("[data-cancel]").onclick=()=>{stop();note(t("rep.stopped"));};
  dialog.addEventListener("close",()=>{ if(!dialog.open) back(); });
  function reset() {
    result=null;
    q("[data-output]").hidden=q("[data-summary]").hidden=true;
    note(t("cmp.unapplied"));
  }
  function choices() {
    const key=field.value;
    if(key==="disrupt") {
      q("[data-base]").textContent=t("cmp.nodisrupt");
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
    q("[data-focus]").textContent=focus ? t("cmp.focus", { focus }) : "";
    q("[data-start]").textContent=baseline();
    field.querySelector("[value=disrupt]")?.remove();
    if(disturbance) { field.add(new Option(t("cmp.disrupt"),"disrupt")); field.value="disrupt"; }
    else if(!field.value) field.value="pickers";
    choices();
  }
  const rulesInUse=()=>Object.keys(rules).filter(k=>scenario.settings[k]!=="original").map(k=>fields[k]+" "+label(k,scenario.settings[k])).join(" · ") || t("cmp.rules.default");
  const baseline=()=>t("cmp.baseline", { strategy: scenario.strategy, time: at(source.endTick), endTick: source.endTick, pickers: scenario.pickers, packers: scenario.packers, rules: rulesInUse(), seed: scenario.seed, stockSeed: scenario.stockSeed, count: source.commands.length });
  function begin(focus,added=null) {
    let next, settings;
    try { next=current(); settings=now(); } catch(err) { note(shown(err.message));return; }
    source=next; scenario=settings; disturbance=added;
    show(focus);
    field.focus();
  }
  dialog.querySelector("[data-compare]").onclick=()=>begin();
  tl.openComparison=(focus,added)=>{
    tl.panel.querySelector("[data-session]").click();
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
    const events=arm=>arm.disruptions.map(e=>describe(e,tl.w.zoneName)+" "+states[e.state]+
      (e.start==null ? "" : ", "+kinds[e.kind].affected+" "+e.affected)+(e.recovered!=null ? t("cmp.recover", { time: e.recovered-e.end<240 ? t("cmp.recover.fast") : t("cmp.recover.after", { minutes: minutes(e.recovered-e.end) }) }) : e.backlog ? t("cmp.backlog", { backlog: e.backlog }) : "")).join(" / ") || t("mv.none");
    const extra=a.disruptions.length || b.disruptions.length ? [[t("cmp.disrupt"),"A "+events(a)+". B "+events(b)],
      [t("cmp.closure"),a.closure===0 && b.closure===0 ? t("cmp.closure.ok") : t("cmp.closure.bad", { closureA: a.closure, closureB: b.closure })]] : [];
    if(isRule(key)) extra.push([t("cmp.ruleuse"),t("cmp.ruleuse.b", { what: key==="facePolicy" ? t("cmp.ruleuse.none") : useText(b.ruleUse) })]);
    return [[t("cmp.basis"),baseline()],
      [t("cmp.change"),t("cmp.change.text", { field: fields[key] ? fields[key]+" " : "", from: label(key,a.value), to: label(key,b.value) })],
      [t("cmp.period"),t("cmp.period.text", { from: at(start), to: at(end), minutes: length, end })],...extra];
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
      row.firstChild.textContent=t("common.minutes",{minutes:i+1});
      row.children[1].firstChild.style.width=x/max*100+"%";
      row.children[1].lastChild.style.width=y/max*100+"%";
      row.lastChild.textContent="A "+x+"  /  B "+y;
      chart.append(row);
    }
    const arms=q("[data-arms]");
    arms.replaceChildren();
    for(const [name,arm] of [["A",a],["B",b]]) {
      const row=document.createElement("div"), info=document.createElement("strong");
      info.textContent=name+" · "+label(key,arm.value)+(arm.waits.length ? "" : t("cmp.nowait"));
      row.append(info);
      for(const hit of arm.waits) {
        const main=Object.entries(hit.blockers).sort((x,y)=>y[1]-x[1])[0][0];
        const text=t("cmp.hit", { id: hit.id, seconds: fmt(hit.seconds), zone: tl.w.zoneName(hit.zone), blocker: main || t("ops.none"), open: hit.open ? t("cmp.hit.open") : "" });
        row.append(action(text,()=>preview(arm,name,hit.tick,text,{actor:hit.id})));
      }
      row.append(action(t("cmp.save", { name }),()=>download("warehouse-"+arm.file.endTick+"-"+name+".json",
        JSON.stringify(arm.file,null,2),"application/json")));
      arms.append(row);
    }
    q("[data-diff-count]").textContent=t("cmp.count", { total: orders.total, compared: orders.compared, more: orders.total>orders.rows.length ? t("cmp.more", { count: orders.rows.length }) : "" });
    const outcome=o=>o ? t("cmp.outcome", { state: stateOf(o.status), pickedQty: o.pickedQty, shortQty: o.shortQty }) : t("cmp.unreleased");
    q("[data-orders] tbody").replaceChildren(...orders.rows.map(o=>{
      const tr=document.createElement("tr");
      for(const text of [o.id,outcome(o.a),outcome(o.b)]) tr.insertCell().textContent=text;
      const links=tr.insertCell();
      for(const [name,arm,has] of [["A",a,o.a],["B",b,o.b]]) if(has)
        links.append(action(t("cmp.view", { name }),()=>preview(arm,name,arm.file.endTick,t("ops.order", { id: o.id }),{order:o.id})));
      return tr;
    }));
    q("[data-orders]").hidden=!orders.total;
    q("[data-output]").hidden=false;
    pane.scrollTop=q("form").offsetTop-pane.offsetTop-10;
    note(t("cmp.pair"));
  }
  q("form").onsubmit=e=>{
    e.preventDefault();
    if(worker) return;
    reset();
    const key=field.value;
    const change={key,value:key==="disrupt" ? disturbance.value : isRule(key) ? value.value : Number(value.value)};
    try {
      const active=new Worker("comparison.js?lang="+getLang());
      worker=active;
      q("[data-cancel]").hidden=false;
      for(const el of [field,value,duration,q("[data-calc]")]) el.disabled=true;
      note(t("cmp.checking"));
      active.onmessage=({data})=>{
        if(active!==worker) return;
        if(data.progress!=null) { note(t("cmp.progress", { percent: Math.round(data.progress*100) }));return; }
        stop();
        if(data.error) { note(shown(data.error));return; }
        result=data.result;
        last={result,source,scenario,disturbance};
        dialog.querySelector("[data-last]").hidden=false;
        render(result);
      };
      active.onerror=()=>{ if(active===worker){stop();note(t("cmp.err.worker"));} };
      active.postMessage({source,change,minutes:Number(duration.value)});
    } catch(err) {stop();note(shown(err.message));}
  };
  q("[data-copy-result]").onclick=async()=>{
    const area=q("[data-summary]"), {a,b}=result;
    area.value=[t("cmp.summary.head"),...check(result).map(r=>r.join(" · ")),
      ...measures.map(([id,title,unit])=>t("cmp.summary.line", { title, a: fmt(a.summary[id]), b: fmt(b.summary[id]), diff: delta(b.summary[id]-a.summary[id]), unit })),
      t("cmp.summary.diff", { total: result.orders.total, compared: result.orders.compared }),t("cmp.summary.model", { model: source.model.slice(0,12), data: source.data.slice(0,12) })].join("\n");
    try { await navigator.clipboard.writeText(area.value); note(t("cmp.copied")); }
    catch { area.hidden=false; area.focus(); area.select(); note(t("cmp.select")); }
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
