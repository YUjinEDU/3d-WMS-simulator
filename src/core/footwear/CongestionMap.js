import { congestion, longest, LEVELS } from "../session/congestion";
import { secs, time, waitLabel } from "../session/labels";
import { t } from "../words";

const one = n => n < 10 ? String(Math.round(n*10)/10) : String(Math.round(n));
const periods = [[0,t("cg.from.start")],[60,t("mon.last60")],[30,t("mon.last30")],[10,t("cg.last10")]];

// The waiting record drawn on the floor plan. FloorView owns the plan and calls draw() with its transform.
export function bindCongestion(w, pane, layer, svg) {
  const period = document.createElement("select"), side = document.createElement("div");
  period.setAttribute("aria-label",t("cg.period"));
  for (const [v,name] of periods) period.add(new Option(name,v));
  side.className = "heat_side";
  side.innerHTML = `
    <section class="plan_detail" aria-label="${t("cg.selected")}"><h3></h3><p></p><dl></dl><div data-actions></div></section>
    <div class="plan_list heat_list" role="group" aria-label="${t("cg.list")}"></div>
    <div class="plan_key"><div class="heat_scale"><span>${t("cg.perHour")}</span>${["~"+LEVELS[0],...LEVELS.map((n,i)=>LEVELS[i+1] ? n+"~"+LEVELS[i+1] : t("cg.scale", { n }))]
      .map((t,i)=>'<span><i data-level="'+i+'"></i>'+t+"</span>").join("")}</div>
      ${t("cg.note")}</div>`;
  const q = s=>side.querySelector(s), list = q(".heat_list"), shapes = new Map(), rows = new Map();
  let zone = null, drawn, last = 0, labelled = true;

  // One shape per aisle and corridor, made again whenever the plan is.
  function base(view) {
    const {lcX,ccX,rcX,aisleZs} = w.sim.traffic, C = 1.15, A = .73, all = [];
    aisleZs.forEach((z,i)=>all.push(["L:"+i,lcX+C,ccX-C,z-A,z+A],["R:"+i,ccX+C,rcX-C,z-A,z+A]));
    for (const [id,x] of [["LC",lcX],["CC",ccX],["RC",rcX]]) all.push([id,x-C,x+C,Math.min(...aisleZs)-A,Math.max(...aisleZs)+A]);
    shapes.clear();
    labelled = 2*A*view.scale >= 10; // below that a number no longer fits in an aisle; the list has them all
    for (const [id,x0,x1,z0,z1] of all) {
      if (w.zoneName(id) === t("zone.aisle.plain", { id })) continue; // no locations: not an aisle of this building
      const g = svg("g",{"data-zone":id}), tip = svg("title");
      const box = svg("rect",{x:view.x(x0),y:view.z(z0),width:(x1-x0)*view.scale,height:(z1-z0)*view.scale});
      const text = svg("text",{x:view.x((x0+x1)/2),y:view.z((z0+z1)/2)+4,"text-anchor":"middle"});
      g.append(tip,box,text);
      g.onclick = ()=>select(id);
      shapes.set(id,{g,tip,text});
    }
    layer.replaceChildren(...[...shapes.values()].map(s=>s.g));
  }
  function select(id) { zone = id; draw(true); }
  function button(id) {
    if (rows.has(id)) return rows.get(id);
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.zoneRow = id;
    b.innerHTML = "<i></i><b></b><span></span><span></span>";
    b.onclick = ()=>select(id);
    rows.set(id,b);
    return b;
  }
  function detail(c, r) {
    const waits = r ? longest(w.timeline.log,r.zone,c.from) : [];
    const facts = !r ? [] : [[t("cg.perHour"),t("common.minutes", { minutes: one(r.perHour) })],[t("cg.total"),t("cg.total.value", { time: secs(r.seconds), share: Math.round(r.seconds/(c.total || 1)*100) })],
      [t("cg.who"),t("cg.who.value", { picker: secs(r.picker), forklift: r.forklift ? t("cg.who.fl", { forklift: secs(r.forklift) }) : "" })],
      [t("cg.visits"),r.visits ? t("cg.visits.value", { visits: r.visits, avg: secs(r.picker/r.visits) }) : null],
      [t("cg.causes"),r.causes.slice(0,3).map(([k,s])=>(waitLabel(k) || t("ops.none"))+" "+Math.round(s/r.seconds*100)+"%").join(", ")]].filter(f=>f[1]);
    const next = JSON.stringify([zone,facts,waits.map(e=>[e.key,Math.floor(e.seconds)]),c.seconds < 300]);
    if (next === drawn) return;
    drawn = next;
    q("h3").textContent = zone ? w.zoneName(zone) : t("cg.pick");
    q("p").textContent = c.seconds < 300 ? t("cg.short", { time: secs(c.seconds) }) :
      !zone ? t("cg.hint") : !r ? t("cg.empty") : "";
    q("dl").replaceChildren(...facts.flatMap(([k,v])=>[["dt",k],["dd",v]].map(([tag,t])=>{
      const el = document.createElement(tag); el.textContent = t; return el;
    })));
    const actions = waits.map(e=>[e.id+" "+secs(e.seconds)+" · +"+time(e.start),()=>w.timeline.openSessionAt(e.start+.25,{actor:e.id}),t("cg.reopen")]);
    if (r) actions.push([t("cg.compare"),()=>w.timeline.openComparison(t("cg.compare.text", { zone: w.zoneName(r.zone), minutes: one(r.perHour) })),t("cg.compare.tip")]);
    const at = [...q("[data-actions]").children].indexOf(document.activeElement);
    q("[data-actions]").replaceChildren(...actions.map(([label,fn,title])=>{
      const b = document.createElement("button");
      b.type = "button"; b.textContent = label; b.title = title; b.onclick = fn;
      return b;
    }));
    if (at >= 0) q("[data-actions]").children[at]?.focus();
  }
  // Returns the heading, or null when nothing was due.
  function draw(force) {
    if (!force && !w.timeline.paused && performance.now()-last < 1000) return null;
    last = performance.now();
    const c = congestion(w.sim,w.timeline.log,Number(period.value)), by = new Map(c.rows.map(r=>[r.zone,r]));
    for (const [id,s] of shapes) {
      const r = by.get(id), text = t("cg.compare.text", { zone: w.zoneName(id), minutes: one(r?.perHour || 0) });
      s.g.dataset.level = r?.level || 0;
      s.g.classList.toggle("on",id === zone);
      s.text.textContent = labelled && r?.level ? one(r.perHour) : "";
      if (s.tip.textContent !== text) s.tip.textContent = text;
    }
    const busy = c.rows.filter(r=>r.seconds);
    for (const [id,b] of rows) if (!busy.some(r=>r.zone === id)) { b.remove(); rows.delete(id); }
    busy.forEach((r,i)=>{
      const b = button(r.zone);
      if (list.children[i] !== b) list.insertBefore(b,list.children[i] || null);
      b.children[0].dataset.level = r.level;
      b.children[1].textContent = w.zoneName(r.zone);
      b.children[2].textContent = t("common.minutes", { minutes: one(r.perHour) });
      b.children[3].textContent = Math.round(r.seconds/c.total*100)+"%";
      b.setAttribute("aria-label",t("cg.aria", { zone: w.zoneName(r.zone), minutes: one(r.perHour), share: Math.round(r.seconds/c.total*100) }));
      b.setAttribute("aria-pressed",String(r.zone === zone));
    });
    detail(c,by.get(zone));
    return t("cg.range", { from: time(c.from), to: time(w.sim.simTime), total: secs(c.total), cut: c.cut ? t("cg.cut") : "" });
  }
  return {period, side, base, draw};
}
