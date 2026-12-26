import { staffing, definitions, levelOf } from "../session/findings";
import { experiment, verdict, MEASURES } from "../session/experiment";
import { rules, isRule } from "../session/ruleText";
import { moveLine } from "../session/moveText";
import { scanLine } from "../session/scanText";
import { exportRows } from "./csv";
import { t, num, getLang, shown } from "../words";

const SEEDS = [101,102,103,104,105];
const one = n=>num(n,{maximumFractionDigits:1});
const signed = n=>(n > 0 ? "+" : "")+one(n);
const said = {better:t("rep.all.better"), worse:t("rep.all.worse"), same:t("rep.same")};
// Run the current settings again under several conditions and seeds, off the screen's thread. The result fills the
// table here and the findings view (which reads only the runs that kept the current settings).
export function bindRepeat(dialog, tl, {note, now}) {
  tl.findings = {minutes:0, repeat:null};
  const pane = document.createElement("section");
  pane.className = "wm_compare wm_repeat";
  pane.hidden = true;
  pane.innerHTML = `
    <h3>${t("ses.repeat")}</h3>
    <p>${t("rep.intro")}</p>
    <form>
      <fieldset><legend>${t("rep.pickers.label")}</legend><div data-pickers-set>${[1,2,3,4,5,6,7,8].map(n=>'<label><input type="checkbox" value="'+n+'">'+n+'</label>').join("")}</div></fieldset>
      <label>${t("rep.factor")}<select data-factor><option value="">${t("mv.none")}</option><option value="packers">${t("ws.benches")}</option>
        ${Object.entries(rules).map(([k,r])=>'<option value="'+k+'">'+r.name+'</option>').join("")}</select></label>
      <fieldset data-levels-box hidden><legend>${t("rep.levels")}</legend><div data-levels></div></fieldset>
      <label>${t("rep.seeds")}<select data-seeds><option value="3" selected>${t("rep.seeds3")}</option><option value="5">${t("rep.seeds5")}</option></select></label>
      <label>${t("rep.minutes")}<select data-minutes><option value="30">${t("rep.m30")}</option><option value="60" selected>${t("rep.h1")}</option><option value="120">${t("rep.h2")}</option></select></label>
      <button class="accent" data-run>${t("rep.run")}</button>
      <button type="button" data-stop hidden>${t("rep.stop")}</button>
      <span data-count></span>
    </form>
    <div data-result hidden>
      <div data-table><table><thead></thead><tbody></tbody></table></div>
      <p>${t("rep.note")}</p>
      <p data-staffing></p>
      <details data-runs><summary>${t("rep.runs")}</summary><div><table><thead><tr><th>${t("kind.picker")}</th><th data-level-name></th><th>${t("rep.col.seed")}</th><th>${t("rep.col.picked")}</th><th>${t("rep.col.short")}</th><th>${t("rep.col.shipped")}</th><th>${t("exp.wait")}</th><th>${t("rep.col.over")}</th><th data-moves>${t("rep.col.moves")}</th><th data-scans>${t("rep.col.scans")}</th></tr></thead><tbody></tbody></table></div></details>
      <div class="wh_actions"><button data-export>${t("rep.csv")}</button><button data-open>${t("rep.open")}</button></div>
    </div>
    <button data-return>${t("dp.back")}</button>`;
  const body = dialog.querySelector(".wh_session_body");
  body.after(pane);
  const q = s=>pane.querySelector(s), inputs = ()=>pane.querySelectorAll("form :is(select,input,[data-run])"), factor = q("[data-factor]");
  const picked = box=>[...q(box).querySelectorAll("input:checked")].map(x=>x.value);
  const levelText = (key,v)=>key === "packers" ? t("rep.benches", { count: v }) : rules[key].options[v];
  let worker, started;
  function spec() {
    const key = factor.value, values = picked("[data-levels]").map(v=>isRule(key) ? v : +v);
    return {pickers:picked("[data-pickers-set]").map(Number), seeds:SEEDS.slice(0,+q("[data-seeds]").value), minutes:+q("[data-minutes]").value, ...(key && {factor:{key,values}})};
  }
  function count() {
    const s = spec(), levels = s.factor ? s.factor.values.length : 1, n = s.pickers.length*levels;
    const wrong = !n || s.pickers.length > 4 || levels > 4;
    q("[data-count]").textContent = !n ? t("rep.err.none") : wrong ? t("rep.err.many") : t("rep.count", { n, seeds: s.seeds.length, runs: n*s.seeds.length });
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
      label.append(box,levelText(key,v)+(v === own ? t("rep.current") : ""));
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
  q("[data-stop]").onclick = ()=>{ stop(); note(t("rep.stopped")); };
  q("[data-open]").onclick = ()=>{ dialog.close(); tl.w.container.parentElement.querySelector('[data-module="findings"]').click(); };
  dialog.addEventListener("close",()=>{ if (!dialog.open) back(); });

  let table;
  const element = (tag,text,name)=>{ const el = document.createElement(tag); el.textContent = text; if (name) el.className = name; return el; };
  function render(result) {
    const {factor:f} = result.spec, ex = experiment(result);
    const head = [t("kind.picker"),...(f ? [f.key === "packers" ? t("rep.bench") : rules[f.key].name] : []),...MEASURES.map(([,name,unit])=>name+" ("+unit+")")];
    const names = r=>[t("rep.pickers", { count: r.pickers }),...(f ? [levelText(f.key,r.level)] : [])];
    q("[data-table] thead").replaceChildren(document.createElement("tr"));
    q("[data-table] thead tr").append(...head.map(h=>element("th",h)));
    q("[data-table] tbody").replaceChildren(...ex.rows.map(r=>{
      const tr = document.createElement("tr");
      if (r.base) tr.className = "base";
      names(r).forEach((n,i)=>tr.append(element("td",n+(r.base && !i ? t("rep.base") : ""))));
      for (const [key] of MEASURES) {
        const c = r.cells[key], td = tr.insertCell(), v = verdict(c.diff,ex.seeds);
        td.append(element("b",one(c.mean)),element("span"," ("+one(c.min)+"~"+one(c.max)+")"));
        if (c.diff) td.append(element("small",signed(c.diff.mean)+" · "+(said[v] || t("rep.diff", { better: c.diff.better, worse: c.diff.worse })),v));
      }
      return tr;
    }));
    table = [[t("kind.picker"),f ? f.key : t("rep.item"),t("rep.baseCond"),...MEASURES.flatMap(([,name])=>[t("rep.avg", { name }),t("rep.min", { name }),t("rep.max", { name }),t("rep.delta", { name }),t("rep.better", { name }),t("rep.worse", { name })])],
      ...ex.rows.map(r=>[r.pickers,f ? levelText(f.key,r.level) : "",r.base ? t("rep.yes") : "",...MEASURES.flatMap(([key])=>{
        const c = r.cells[key]; return [c.mean,c.min,c.max,c.diff?.mean ?? "",c.diff?.better ?? "",c.diff?.worse ?? ""].map(x=>typeof x === "number" ? +x.toFixed(2) : x); })])];
    const gain = staffing(result).filter(x=>x.status !== "insufficient");
    q("[data-staffing]").textContent = gain.length ? t("rep.staffing", { list: gain.map(x=>x.subject+" "+x.value).join(", ") }) : "";
    q("[data-level-name]").textContent = f ? head[1] : t("rep.item");
    const more = [["moves",moveLine],["scans",scanLine]].filter(([key])=>{
      const any = result.runs.some(r=>r[key]);
      q("[data-"+key+"]").hidden = !any;
      return any;
    });
    q("[data-runs] tbody").replaceChildren(...result.runs.map(r=>{
      const tr = document.createElement("tr");
      const over = [...new Set(r.findings.filter(x=>x.status === "found").map(x=>definitions[x.id].name))].join(", ") || t("mv.none");
      for (const v of [t("rep.pickers", { count: r.pickers }),f ? levelText(f.key,r.level) : "—",r.seed,r.picked,r.short,r.shipped,Math.round(r.wait*100)+"%",over,...more.map(([key,line])=>r[key] ? line(r[key]) : "—")]) tr.insertCell().textContent = v;
      return tr;
    }));
    q("[data-result]").hidden = false;
  }
  q("[data-export]").onclick = ()=>exportRows("experiment",table);
  q("form").onsubmit = e=>{
    e.preventDefault();
    if (worker) return;
    const initial = now(), request = spec();
    const active = worker = new Worker("comparison.js?lang="+getLang());
    for (const el of inputs()) el.disabled = true;
    q("[data-stop]").hidden = false;
    q("[data-result]").hidden = true;
    note(t("rep.preparing"));
    started = performance.now();
    active.onmessage = ({data})=>{
      if (active !== worker) return;
      if (data.progress != null) {
        const left = (performance.now()-started)/1000*(1/data.progress-1);
        note(t("rep.progress", { percent: Math.round(data.progress*100), left: left < 60 ? t("time.secs", { n: Math.ceil(left) }) : t("common.minutes", { minutes: Math.ceil(left/60) }) }));
        return;
      }
      stop();
      if (data.error) { note(shown(data.error)); return; }
      tl.findings.repeat = data.result;
      render(data.result);
      note(t("rep.caveat"));
    };
    active.onerror = ()=>{ if (active === worker) { stop(); note(t("rep.err.worker")); } };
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
