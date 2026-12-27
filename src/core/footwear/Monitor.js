import { bindPickerBoard } from "./PickerBoard";
import { views, detailRows, currentRepeat } from "./Operations";
import { bindFloor } from "./FloorView";
import { bindRoles } from "./RolePanel";
import { bindTerminal } from "./TerminalWindow";
import { exportRows } from "./csv";
import { bundle } from "../session/findings";
import { t, getLang, has } from "../words";
import { switchButton } from "../words/dom";
import { peopleAddress } from "../people";

function element(tag,label) {
  const el=document.createElement(tag);
  el.textContent=label ?? "—";
  return el;
}
function button(label,action) {
  const b=element("button",label);
  b.type="button";
  b.onclick=action;
  return b;
}
const compare = new Intl.Collator(getLang(),{numeric:true});
// Header groups. The screens of a group are picked in the title row of the screen itself.
const groups = {work:[t("mon.group.work"),"workers","tasks","refill"], goods:[t("mon.group.goods"),"orders","stock"], study:[t("mon.group.study"),"waits","findings","log"]};
const groupOf = key=>Object.keys(groups).find(g=>groups[g].includes(key,1));
const group = (title,items)=>'<h3>'+title+'</h3>'+items.map(k=>'<button data-module="'+k+'">'+views[k].name+'</button>').join("");

export function bindMonitor(w,panel) {
  const root=w.container.parentElement;
  const el = document.createElement("div");
  el.className="wm_monitor";
  el.innerHTML=`
    <header class="wm_header">
      <button data-tree title="${t("mon.menu.tip")}" aria-expanded="true">☰</button>
      <b><i class="full">${t("brand.full")}</i><i class="short">${t("brand.short")}</i></b>
      <div class="wm_tabs" role="navigation" aria-label="${t("mon.shortcuts")}">
        <button data-tab="scene">${t("mon.scene")}</button><button data-tab="floor">${t("mon.floor")}</button>
        ${Object.entries(groups).map(([k,[name]])=>'<button data-group="'+k+'">'+name+'</button>').join("")}
      </div>
      <span data-depot></span>
      <button data-mobile>${t("mon.mobile")}</button>
      <button data-home>${t("mon.home")}</button>
      <a data-orders href="${peopleAddress()}">${t("nav.orders")}</a>
      <button data-terminal title="${t("mon.pda.tip")}">PDA</button>
      <button data-sessions>${t("ws.session")}</button>
      <button data-view-all>${t("mon.enlarge")}</button>
    </header>
    <nav aria-label="${t("mon.nav")}">
      <h3>${t("mon.nav.status")}</h3><button data-scene>${t("mon.scene")}</button><button data-floor>${t("mon.floor")}</button><button data-office>${t("mon.office")}</button>
      ${group(t("mon.nav.floor"),["workers","waits","orders","tasks"])}
      ${group(t("mon.nav.stock"),["stock","refill"])}
      ${group(t("mon.nav.history"),["log","findings"])}
      <h3>${t("mon.nav.tools")}</h3>
      <button data-disruptions>${t("mon.disruptions")}</button><button data-note>${t("mon.note")}</button><button data-options>${t("ws.sec.settings")}</button>
      <details class="wm_legend"><summary>${t("mon.legend")}</summary></details>
    </nav>
    <div class="wm_sheet">
      <div class="wm_head"><strong data-name></strong>
        <div class="wm_sub" role="navigation" aria-label="${t("mon.subnav")}">${Object.values(groups).flatMap(g=>g.slice(1)).map(k=>'<button data-tab="'+k+'">'+views[k].name+'</button>').join("")}</div><span data-count></span><span role="status" data-watch-alert></span>
        <button data-toggle-run></button><button data-enlarge>${t("mon.enlarge.list")}</button><button data-download>${t("mon.csv")}</button>
      </div>
      <div class="wm_plan"></div>
      <form class="wm_query">
        <label>${t("mon.search")} <input type="search" placeholder="${t("mon.search.placeholder")}" maxlength="80"></label>
        <label data-filter-label>${t("mon.state")} <select aria-label="${t("mon.state.label")}"></select></label>
        <button class="primary">${t("mon.go")}</button><button type="button" data-clear>${t("ws.reset")}</button>
        <label><input type="checkbox" data-live checked> ${t("mon.live")}</label>
      </form>
      <div class="wm_rows" tabindex="0" aria-label="${t("mon.results")}"><table><thead></thead><tbody></tbody></table></div>
      <div class="wm_pages"><span data-stamp></span><button data-prev>${t("mon.prev")}</button><span data-page></span><button data-next>${t("mon.next")}</button></div>
      <section class="wm_detail"><div class="wm_links"></div><div class="wm_lines"></div></section>
    </div>
    <footer><span>${t("mon.footer")}</span><span data-tip></span></footer>`;
  root.appendChild(el);
  const q = s=>el.querySelector(s);
  const legend=document.getElementById("DepotInfo");
  q(".wm_legend").append(legend);
  q(".wm_legend").append(button(t("mon.reload"),()=>{
    if (!w.sim.tickCount || confirm(t("mon.reload.confirm"))) {
      w.reloadLayout();
    }
  }));
  q("[data-depot]").textContent=t("mon.depot", { strategy: has("page.storage." + w.meta.strategy) ? t("page.storage." + w.meta.strategy) : w.meta.strategy });
  q(".wm_header").append(switchButton({ confirmText: t("lang.switch.confirm") }));
  q("[data-home]").onclick=()=>legend.querySelector("button").click();
  q("[data-sessions]").onclick=()=>panel.querySelector("[data-session]").click();
  const input=q("input[type=search]"), filter=q("select"), live=q("[data-live]");
  const nav=q("nav");
  root.classList.add("wm_closed");
  q("[data-tree]").setAttribute("aria-expanded","false");
  q("[data-mobile]").onclick=()=>{scene();root.classList.toggle("wm_mobile_panel");};
  const states = Object.fromEntries(Object.keys(views).map(key=>[key,{term:"",state:"",sort:-1,dir:1,page:0,key:null}]));
  let moreOpen=false, lastDraw=0, planning=false, history=false, drawn, view="workers", grid=states[view], rows=[], lastSim, lastTick=-1, selected=null;
  const pageSize=25;
  function closeMobileMenu() {
    if (!root.classList.contains("wm_closed")) {
      root.classList.add("wm_closed");
      q("[data-tree]").setAttribute("aria-expanded","false");
    }
  }
  function layout() {
    w.hoverDirty=true;
    if (w.onResize && (w.renderer.domElement.clientWidth!==w.container.clientWidth ||
        w.renderer.domElement.clientHeight!==w.container.clientHeight)) w.onResize();
    const expanded=root.classList.contains("wm_full"), shown=!expanded ? "scene" : planning ? "floor" : view;
    q("[data-enlarge]").textContent=expanded?t("mon.with3d"):t("mon.enlarge.list");
    const group=groupOf(view);
    for (const b of el.querySelectorAll(".wm_tabs [data-tab]")) b.setAttribute("aria-current",String(b.dataset.tab===shown));
    for (const b of el.querySelectorAll("[data-group]")) b.setAttribute("aria-current",String(b.dataset.group===groupOf(shown)));
    for (const b of el.querySelectorAll(".wm_sub [data-tab]")) {
      b.hidden=planning || !groups[group].includes(b.dataset.tab);
      b.setAttribute("aria-current",String(b.dataset.tab===view));
    }
    q("[data-name]").hidden=!planning;
    q("[data-scene]").setAttribute("aria-current", String(!expanded));
    q("[data-floor]").setAttribute("aria-current", String(shown==="floor"));
    for (const b of nav.querySelectorAll("[data-module]")) b.setAttribute("aria-current",String(b.dataset.module===shown));
  }
  function plan(on) {
    planning=on;
    root.classList.toggle("wm_planning",on);
  }
  function floor(id) {
    closeMobileMenu();
    root.classList.remove("wm_mobile_panel","wm_wide","crew_active");
    root.classList.add("wm_full");
    plan(true);
    q("[data-name]").textContent=t("mon.floor");
    q("[data-tip]").textContent=t("mon.floor.hint");
    layout();
    if(id) w.followAgent(id);
    floorView.update(true,id);
  }
  function scene() {
    closeMobileMenu();
    if(planning) { plan(false); open("workers",null,false); }
    root.classList.remove("wm_full","wm_wide");
    root.classList.add("crew_active");
    q("[data-view-all]").textContent=t("mon.enlarge");
    layout();
  }
  function openPanel(selector) {
    scene();
    if (innerWidth<=720) root.classList.add("wm_mobile_panel");
    panel.classList.remove("compact");
    panel.querySelector("[data-collapse]").setAttribute("aria-expanded","true");
    const section=panel.querySelector(selector);
    section.open=true;
    panel.scrollTop=section.offsetTop-10;
  }
  q("[data-disruptions]").onclick=()=>{closeMobileMenu();w.timeline.openDisruptions();};
  q("[data-note]").onclick=()=>openPanel(".fw_observe");
  q("[data-options]").onclick=()=>openPanel(".fw_supervisor");
  q("[data-tree]").onclick=()=>{
    if(root.classList.contains("wm_wide"))scene();
    root.classList.remove("wm_mobile_panel");
    const hidden=root.classList.toggle("wm_closed");
    q("[data-tree]").setAttribute("aria-expanded",String(!hidden));
    layout();
  };
  el.addEventListener("keydown",e=>{if(e.key==="Escape") closeMobileMenu();});
  root.addEventListener("pointerdown",e=>{
    if(!nav.contains(e.target) && !e.target.closest("[data-tree]")) closeMobileMenu();
  });
  q("[data-view-all]").onclick=()=>{
    if(planning) scene();
    root.classList.remove("wm_full");
    root.classList.add("crew_active");
    const wide=root.classList.toggle("wm_wide");
    q("[data-view-all]").textContent=wide?t("mon.normal"):t("mon.enlarge");
    layout();
  };
  q("[data-scene]").onclick=scene;
  q("[data-office]").onclick=()=>{scene();w.goPreset(5);};
  q("[data-floor]").onclick=()=>floor();
  for(const b of el.querySelectorAll("[data-tab]")) b.onclick=()=>({scene,floor:()=>floor()}[b.dataset.tab] || (()=>open(b.dataset.tab)))();
  const lastOf=Object.fromEntries(Object.entries(groups).map(([k,g])=>[k,g[1]]));
  for(const b of el.querySelectorAll("[data-group]")) b.onclick=()=>open(lastOf[b.dataset.group]);
  q("[data-toggle-run]").onclick=()=>panel.querySelector("[data-play]").click();
  const syncPlay=()=>{
    const btn=q("[data-toggle-run]"), text=panel.querySelector("[data-play]").textContent;
    if(btn.textContent!==text) btn.textContent=text;
  };
  new MutationObserver(syncPlay).observe(panel.querySelector("[data-play]"),{childList:true,subtree:true,characterData:true});
  syncPlay();
  function location(id) {
    scene();
    if (innerWidth<=720) root.classList.add("wm_mobile_panel");
    panel.querySelector("form input").value=id;
    panel.querySelector("form").requestSubmit();
    panel.scrollTop=panel.querySelector("form").offsetTop-10;
  }
  function track(id) {
    if (!w.timeline.getAgents().some(a=>a.id===id && a.visible!==false)) {
      q("[data-tip]").textContent=t("mon.gone", { id });
      return;
    }
    scene();
    w.followAgent(id);
  }
  function showOrder(id) {
    history=true;
    open("orders",String(id));
  }
  function showWait(id) {
    // Select the row without a search term: the key means nothing to a user and is gone after a reset.
    Object.assign(states.waits,{key:w.timeline.log.current.get(id)?.key,term:"",state:"",page:0});
    open("waits");
  }
  function detail() {
    const links=q(".wm_links"), lines=q(".wm_lines"), d=selected?.detail;
    const info=d && detailRows(view,selected,w,history);
    // Live refresh keeps an unchanged detail in place, with its focus and without laying out a long history again.
    const next=d ? JSON.stringify([view,selected.key,history,d.actor,d.blocker,d.order,d.loc,d.from,d.wait?.open,w.timeline.findings.minutes,info]) : "";
    if(next===drawn) return;
    drawn=next;
    links.replaceChildren();
    lines.replaceChildren();
    if (!selected) { links.textContent=t("mon.nodetail"); return; }
    if(view==="orders") for(const [on,label] of [[false,t("mon.lines")],[true,t("mon.steps")]]) {
      const b=button(label,()=>{history=on;detail();q('.wm_links [aria-pressed="true"]').focus();});
      b.setAttribute("aria-pressed",String(history===on));
      links.append(b);
    }
    if(d.loc) links.append(button(t("mon.loc3d", { loc: d.loc }),()=>location(d.loc)));
    if(d.from) links.append(button(t("mon.from"),()=>location(d.from)));
    if(d.actor) links.append(button(t("mon.follow", { actor: d.actor }),()=>track(d.actor)));
    if(d.blocker) links.append(button(t("mon.follow.blocker", { blocker: d.blocker }),()=>track(d.blocker)));
    if(d.order!=null) links.append(button(t("mon.order", { order: d.order }),()=>showOrder(d.order)));
    if(d.wait) {
      if(d.wait.open) links.append(button(t("mon.show.floor"),()=>floor(d.wait.id)));
      links.append(button(t("mon.show.waitstart"),()=>w.timeline.openSessionAt(d.wait.start+.25,{actor:d.wait.id})),
        button(t("mon.compare"),()=>w.timeline.openComparison(selected.values.slice(0,6).join(" · "))));
    }
    if(view==="tasks") for(const [key,label] of [["picker",t("mon.role.picker")],["operator",t("mon.role.wms")],["supervisor",t("mon.role.supervisor")]])
      if(key!=="picker" || d.actor) links.append(button(t("mon.role.sees", { label }),()=>role.open(key,selected.key,d.actor)));
    if(view==="findings") {
      const f=w.timeline.findings;
      for(const [minutes,label] of [[0,t("mon.all")],[60,t("mon.last60")],[30,t("mon.last30")]]) {
        const b=button(label,()=>{f.minutes=minutes;refresh();q('.wm_links [aria-pressed="true"]').focus();});
        b.setAttribute("aria-pressed",String(f.minutes===minutes));
        links.append(b);
      }
      links.append(button(t("mon.repeat"),()=>w.timeline.openRepeat()),button(t("mon.evidence.save"),()=>w.timeline.saveEvidence(
        (run)=>bundle(run,w.sim,w.timeline.log,f.minutes,currentRepeat(w)))));
    }
    if(d.event) links.append(button(t("mon.goto"),()=>w.timeline.openSessionAt(d.event.simTime)));
    links.append(element("span",info.heading));
    if(info.note) lines.append(element("p",info.note));
    if(info.more) {
      const more=document.createElement("details");
      more.open=moreOpen;
      more.ontoggle=()=>{moreOpen=more.open;};
      more.append(element("summary",t("mon.evidence")),element("p",info.more));
      lines.append(more);
    }
    if (!info.columns) return;
    const table=document.createElement("table");
    const header=table.createTHead().insertRow();
    for(const label of info.columns) header.append(element("th",label));
    const body=table.createTBody();
    for(const item of info.rows) {
      const tr=body.insertRow();
      if(item.drift) tr.className="wm_drift";
      if(item.state) tr.dataset.state=item.state;
      item.values.forEach((value,i)=>{
        const td=tr.insertCell();
        if(item.loc && i===4) td.append(button(value,()=>location(item.loc)));
        else if(item.actor && i===3) td.append(button(value,()=>track(item.actor)));
        else if(item.time!=null && i===0) {
          const b=button(value,()=>w.timeline.openSessionAt(item.time,item.target===undefined ? {order:selected.key} : item.target));
          b.title=t("mon.goto.record");
          td.append(b);
        } else td.textContent=value??"—";
        if(history && view==="orders") td.title=td.textContent;
      });
    }
    lines.append(table);
  }
  function render() {
    const pages=Math.max(1,Math.ceil(rows.length/pageSize));
    grid.page=Math.min(pages-1,Math.max(0,grid.page));
    const slice=rows.slice(grid.page*pageSize,(grid.page+1)*pageSize);
    selected=slice.find(r=>r.key===grid.key) || slice[0];
    q("[data-count]").textContent=t("mon.items", { count: rows.length });
    const table=q(".wm_rows table");
    table.deleteTFoot();
    const totals=views[view].totals;
    if(totals && rows.length) {
      const tr=table.createTFoot().insertRow();
      views[view].columns.forEach((_,i)=>{
        const td=tr.insertCell();
        if(!i) td.textContent=t("mon.total");
        if(totals.includes(i)){
          td.className="numeric";
          td.textContent=rows.reduce((sum,r)=>sum+(Number(r.values[i])||0),0).toLocaleString();
        }
      });
    }
    q("[data-page]").textContent=(grid.page+1)+" / "+pages;
    q("[data-prev]").disabled=grid.page===0;
    q("[data-next]").disabled=grid.page===pages-1;
    const body=q("tbody");
    const focused=body.contains(document.activeElement);
    const frag=document.createDocumentFragment();
    for (const r of slice) {
      const tr=document.createElement("tr");
      tr.dataset.id=r.key;
      tr.tabIndex=selected===r ? 0 : -1;
      tr.setAttribute("aria-selected",String(selected===r));
      r.values.forEach((v,i)=>{
        const td=tr.insertCell();
        td.textContent=v??"—";
        td.title=td.textContent;
        if(views[view].totals?.includes(i) || (view==="refill" && i>=5)) td.className="numeric";
        if(i===2 && [t("state.task.short"),t("state.worker.traffic"),t("state.stock.mismatch"),t("state.wait.cycle")].includes(v)) td.className="alert";
      });
      tr.onclick=()=>{
        grid.key=r.key;
        if (!root.classList.contains("wm_full")) { open(view); return; }
        selected=r;
        for (const other of body.rows) {
          other.setAttribute("aria-selected",String(tr===other));
          other.tabIndex=tr===other?0:-1;
        }
        tr.focus({preventScroll:true});
        detail();
      };
      tr.onkeydown=e=>{
        if(e.key==="Enter") tr.click();
        if(["ArrowUp","ArrowDown"].includes(e.key)) {
          e.preventDefault();e.stopPropagation();
          const next=e.key==="ArrowUp"?tr.previousElementSibling:tr.nextElementSibling;
          if(next){next.click();next.scrollIntoView({block:"nearest"});}
        }
      };
      frag.append(tr);
    }
    if (!slice.length) {
      const tr=document.createElement("tr"), td=tr.insertCell();
      td.colSpan=views[view].columns.length;
      td.textContent=grid.term || grid.state ? t("mon.empty.filtered") : t("mon.empty");
      frag.append(tr);
    }
    body.replaceChildren(frag);
    if(focused) body.querySelector('[aria-selected=true]')?.focus({preventScroll:true});
    const scroll=q(".wm_lines").scrollTop;
    detail();
    q(".wm_lines").scrollTop=scroll;
  }
  function refresh() {
    lastSim=w.sim;
    lastTick=w.sim.tickCount;
    const term=grid.term.toLowerCase();
    rows=views[view].rows(w).filter(r=>(!grid.state || grid.state===r.values[2]) &&
      (!term || (r.values.join(" ")+" "+r.search).toLowerCase().includes(term)));
    if(grid.sort>=0) rows.sort((a,b)=>grid.dir*compare.compare(String(a.values[grid.sort]??""),String(b.values[grid.sort]??"")));
    if(grid.key!=null) {
      const i=rows.findIndex(r=>r.key===grid.key);
      if(i>=0) grid.page=Math.floor(i/pageSize);
      else grid.key=null;
    }
    q("[data-stamp]").textContent=t("mon.asof", { simTime: w.sim.simTime });
    render();
  }
  function headings() {
    const tr=document.createElement("tr");
    views[view].columns.forEach((label,i)=>{
      const th=element("th","");
      if(views[view].totals?.includes(i) || (view==="refill" && i>=5)) th.className="numeric";
      th.setAttribute("aria-sort",grid.sort!==i?"none":grid.dir>0?"ascending":"descending");
      th.append(button(label+(grid.sort!==i?"":grid.dir>0?" ↑":" ↓"),()=>{
        grid.dir=grid.sort===i?-grid.dir:1;
        grid.sort=i;
        grid.key=null;
        grid.page=0;
        headings();refresh();
      }));
      tr.append(th);
    });
    q("thead").replaceChildren(tr);
  }
  function open(key, id, expanded=true) {
    plan(false);
    root.classList.remove("wm_mobile_panel");
    closeMobileMenu();
    view=key;
    lastOf[groupOf(key)]=key;
    grid=states[key];
    if(id!=null) Object.assign(grid,{key:id,term:id,state:"",page:0});
    input.value=grid.term;
    const choices={
      workers:[t("state.worker.traffic"),t("state.worker.walking"),t("state.worker.idle"),t("state.worker.picking"),t("state.worker.working"),t("state.worker.preparing"),t("state.worker.returning"),t("state.worker.unloading"),t("state.worker.break"),t("state.worker.unloadwait")],
      waits:[t("state.wait.open"),t("state.wait.cycle"),t("state.wait.unproven"),t("state.wait.ended")], orders:[t("state.order.open"),t("state.picked"),t("state.order.packed"),t("state.order.shipped")], tasks:[t("state.picked"),t("state.task.open"),t("state.task.short"),t("state.task.skipped"),t("state.task.cancelled")],
      stock:[t("state.stock.mismatch"),t("state.stock.match")],refill:[t("state.refill.queued"),t("state.refill.active")],log:["info","physical","comm"],findings:[t("state.finding.candidate"),t("state.finding.below"),t("state.finding.nodata")]
    };
    filter.replaceChildren(new Option(t("mon.all"),""),...choices[key].map(s=>new Option(({info:t("mon.log.info"),physical:t("mon.log.physical"),comm:t("mon.log.comm")})[s] || s,s)));
    filter.value=grid.state;
    q("[data-filter-label]").firstChild.nodeValue=key==="log"?t("mon.layer"):t("mon.statelabel");
    q("[data-name]").textContent=views[key].name;
    q("[data-tip]").textContent=key==="log"?t("mon.tip.log"):t("mon.tip.row");
    root.classList.toggle("crew_active",!expanded && key==="workers");
    root.classList.toggle("wm_full",expanded);
    root.classList.remove("wm_wide");
    q("[data-view-all]").textContent=t("mon.enlarge");
    q(".wm_rows").scrollTop=0;
    headings(); refresh(); layout();
    q('[aria-selected="true"]')?.scrollIntoView({block:"nearest"});
  }
  for(const b of nav.querySelectorAll("[data-module]")) b.onclick=()=>open(b.dataset.module);
  q("[data-enlarge]").onclick=()=>open(view,null,!root.classList.contains("wm_full"));
  q(".wm_query").onsubmit=e=>{
    e.preventDefault();
    Object.assign(grid,{term:input.value.trim(),state:filter.value,key:null,page:0});
    q(".wm_rows").scrollTop=0;
    refresh();
  };
  q("[data-clear]").onclick=()=>{
    Object.assign(grid,{term:"",state:"",key:null,sort:-1,page:0});
    open(view,null,root.classList.contains("wm_full"));
  };
  for(const [selector,dir] of [["[data-prev]",-1],["[data-next]",1]]) {
    q(selector).onclick=()=>{grid.page+=dir; grid.key=null; q(".wm_rows").scrollTop=0;render();};
  }
  q("[data-download]").onclick=()=>exportRows(view+"-"+lastTick,[views[view].columns,...rows.map(r=>r.values)]);
  live.onchange=()=>{if(live.checked)refresh();};
  panel.querySelector("[data-next-order]").onclick=()=>{
    const p=w.picking.pickers.find(p=>p.agentId===w.nav.followAgent?.id);
    const id=p?.orderedStops[p.stopCursor]?.orderId;
    if (id!=null) showOrder(id);
  };
  panel.querySelector("[data-events]").onclick=()=>open("log");
  panel.addEventListener("submit",scene);
  for(const [tile,key,state] of [["short","tasks",t("state.task.short")],["ira","stock",t("state.stock.mismatch")]]) {
    const node=panel.querySelector('[data-tile="'+tile+'"]');
    node.dataset.jumpView=key;
    node.tabIndex=0;
    node.setAttribute("role","button");
    node.title=t("mon.tile.go", { state });
    node.onclick=()=>{
      Object.assign(states[key],{term:"",state,key:null,page:0});
      open(key);
    };
    node.onkeydown=e=>{
      if(e.key==="Enter" || e.key===" ") { e.preventDefault(); node.click(); }
    };
  }
  const alert=q("[data-watch-alert]");
  const crew=bindPickerBoard(w,el,panel,()=>open("workers"));
  const floorView=bindFloor(w,q(".wm_plan"),{count:q("[data-count]"),track,location,order:showOrder,wait:showWait,terminal:id=>terminal.show(true,id)});
  // After a jump in the run dialog, return to whatever the jump was made from.
  w.timeline.showTarget=({actor,order})=>{
    if(order!=null) showOrder(order);
    else { scene(); w.followAgent(actor,"top"); }
  };
  open("workers",null,false);
  const role=bindRoles(w,root,el,()=>{ w.hoverDirty=true; layout(); if(planning) floorView.update(true); else refresh(); },syncAccess);
  const terminal=bindTerminal(w,el,role.current);
  function syncAccess() {
    w.officeAccess=["researcher","supervisor"].includes(role.current().role);
    terminal.update(true);
  }
  syncAccess();
  return ()=>{
    terminal.update();
    if(role.update()) return;
    crew();
    if(alert.textContent!==w.timeline.watchNote.textContent) alert.textContent=w.timeline.watchNote.textContent;
    if(planning) { floorView.update(); return; }
    if(root.classList.contains("crew_active")) return;
    if(lastSim!==w.sim || lastTick>w.sim.tickCount) refresh();
    else if(live.checked && !root.classList.contains("wm_wide") && lastTick!==w.sim.tickCount &&
      (w.timeline.paused || performance.now()-lastDraw>=750)) {refresh();lastDraw=performance.now();}
  };
}
