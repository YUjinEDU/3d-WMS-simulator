import { bindPickerBoard } from "./PickerBoard";
import { views, detailRows, currentRepeat } from "./Operations";
import { bindFloor } from "./FloorView";
import { bindRoles } from "./RolePanel";
import { bindTerminal } from "./TerminalWindow";
import { exportRows } from "./csv";
import { bundle } from "../session/findings";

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
const compare = new Intl.Collator("ko",{numeric:true});
// Header groups. The screens of a group are picked in the title row of the screen itself.
const groups = {work:["작업","workers","tasks","refill"], goods:["주문 · 재고","orders","stock"], study:["분석","waits","findings","log"]};
const groupOf = key=>Object.keys(groups).find(g=>groups[g].includes(key,1));
const group = (title,items)=>'<h3>'+title+'</h3>'+items.map(k=>'<button data-module="'+k+'">'+views[k].name+'</button>').join("");

export function bindMonitor(w,panel) {
  const root=w.container.parentElement;
  const el = document.createElement("div");
  el.className="wm_monitor";
  el.innerHTML=`
    <header class="wm_header">
      <button data-tree title="업무 메뉴 접기 / 펼치기" aria-expanded="true">☰</button>
      <b>WMS</b>
      <div class="wm_tabs" role="navigation" aria-label="바로가기">
        <button data-tab="scene">3D 현장</button><button data-tab="floor">평면도</button>
        ${Object.entries(groups).map(([k,[name]])=>'<button data-group="'+k+'">'+name+'</button>').join("")}
      </div>
      <span data-depot></span>
      <button data-mobile>조작</button>
      <button data-home>센터 변경</button>
      <button data-terminal title="피커 한 명의 PDA 화면을 띄워 둡니다">PDA</button>
      <button data-sessions>기록 · 실험</button>
      <button data-view-all>화면 확대</button>
    </header>
    <nav aria-label="업무 메뉴">
      <h3>창고 현황</h3><button data-scene>3D 현장</button><button data-floor>평면도</button><button data-office>관리자 사무실</button>
      ${group("현장 운영",["workers","waits","orders","tasks"])}
      ${group("재고 관리",["stock","refill"])}
      ${group("이력 조회",["log","findings"])}
      <h3>실행 도구</h3>
      <button data-disruptions>장애 실험</button><button data-note>관찰 기록</button><button data-options>운영 설정</button>
      <details class="wm_legend"><summary>표시 설정 · 데이터</summary></details>
    </nav>
    <div class="wm_sheet">
      <div class="wm_head"><strong data-name></strong>
        <div class="wm_sub" role="navigation" aria-label="세부 화면">${Object.values(groups).flatMap(g=>g.slice(1)).map(k=>'<button data-tab="'+k+'">'+views[k].name+'</button>').join("")}</div><span data-count></span><span role="status" data-watch-alert></span>
        <button data-toggle-run></button><button data-enlarge>목록 확대</button><button data-download>CSV 저장</button>
      </div>
      <div class="wm_plan"></div>
      <form class="wm_query">
        <label>검색어 <input type="search" placeholder="번호, 위치, SKU" maxlength="80"></label>
        <label data-filter-label>상태 <select aria-label="조회 상태"></select></label>
        <button class="primary">조회</button><button type="button" data-clear>초기화</button>
        <label><input type="checkbox" data-live checked> 자동 갱신</label>
      </form>
      <div class="wm_rows" tabindex="0" aria-label="조회 결과"><table><thead></thead><tbody></tbody></table></div>
      <div class="wm_pages"><span data-stamp></span><button data-prev>이전</button><span data-page></span><button data-next>다음</button></div>
      <section class="wm_detail"><div class="wm_links"></div><div class="wm_lines"></div></section>
    </div>
    <footer><span>연구용 시뮬레이션 · 재고는 합성값</span><span data-tip></span></footer>`;
  root.appendChild(el);
  const q = s=>el.querySelector(s);
  const legend=document.getElementById("DepotInfo");
  q(".wm_legend").append(legend);
  q(".wm_legend").append(button("배치 다시 불러오기",()=>{
    if (!w.sim.tickCount || confirm("현재 실행을 초기화하고 배치를 다시 불러올까요? 저장하지 않은 기록은 사라집니다.")) {
      document.getElementById("Reload").click();
    }
  }));
  q("[data-depot]").textContent=w.meta.strategy+" 배치";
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
    q("[data-enlarge]").textContent=expanded?"3D와 함께 보기":"목록 확대";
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
    q("[data-name]").textContent="평면도";
    q("[data-tip]").textContent="표식이나 구역을 선택하면 상세 정보가 표시됩니다.";
    layout();
    if(id) w.followAgent(id);
    floorView.update(true,id);
  }
  function scene() {
    closeMobileMenu();
    if(planning) { plan(false); open("workers",null,false); }
    root.classList.remove("wm_full","wm_wide");
    root.classList.add("crew_active");
    q("[data-view-all]").textContent="화면 확대";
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
    q("[data-view-all]").textContent=wide?"기본 화면":"화면 확대";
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
      q("[data-tip]").textContent=id+" · 지금 3D 화면에 없습니다. 근무를 마친 작업자는 3D에 표시되지 않습니다.";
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
    if (!selected) { links.textContent="상세 정보가 없습니다."; return; }
    if(view==="orders") for(const [on,label] of [[false,"작업 라인"],[true,"처리 과정"]]) {
      const b=button(label,()=>{history=on;detail();q('.wm_links [aria-pressed="true"]').focus();});
      b.setAttribute("aria-pressed",String(history===on));
      links.append(b);
    }
    if(d.loc) links.append(button(d.loc+" 3D 위치",()=>location(d.loc)));
    if(d.from) links.append(button("출발 위치",()=>location(d.from)));
    if(d.actor) links.append(button(d.actor+" 추적",()=>track(d.actor)));
    if(d.blocker) links.append(button("차단 대상 "+d.blocker+" 추적",()=>track(d.blocker)));
    if(d.order!=null) links.append(button("주문 "+d.order,()=>showOrder(d.order)));
    if(d.wait) {
      if(d.wait.open) links.append(button("평면도에서 보기",()=>floor(d.wait.id)));
      links.append(button("대기 시작 시점 보기",()=>w.timeline.openSessionAt(d.wait.start+.25,{actor:d.wait.id})),
        button("현재 시점에서 조건 비교",()=>w.timeline.openComparison(selected.values.slice(0,6).join(" · "))));
    }
    if(view==="tasks") for(const [key,label] of [["picker","담당 피커"],["operator","WMS 담당"],["supervisor","관리자"]])
      if(key!=="picker" || d.actor) links.append(button(label+"에게 보이는 기록",()=>role.open(key,selected.key,d.actor)));
    if(view==="findings") {
      const f=w.timeline.findings;
      for(const [minutes,label] of [[0,"전체"],[60,"최근 60분"],[30,"최근 30분"]]) {
        const b=button(label,()=>{f.minutes=minutes;refresh();q('.wm_links [aria-pressed="true"]').focus();});
        b.setAttribute("aria-pressed",String(f.minutes===minutes));
        links.append(b);
      }
      links.append(button("여러 시드로 확인",()=>w.timeline.openRepeat()),button("근거 저장",()=>w.timeline.saveEvidence(
        (run)=>bundle(run,w.sim,w.timeline.log,f.minutes,currentRepeat(w)))));
    }
    if(d.event) links.append(button("이 시점 보기",()=>w.timeline.openSessionAt(d.event.simTime)));
    links.append(element("span",info.heading));
    if(info.note) lines.append(element("p",info.note));
    if(info.more) {
      const more=document.createElement("details");
      more.open=moreOpen;
      more.ontoggle=()=>{moreOpen=more.open;};
      more.append(element("summary","근거와 한계"),element("p",info.more));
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
          b.title="실행 기록에서 이 시점 보기";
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
    q("[data-count]").textContent=rows.length.toLocaleString()+"건";
    const table=q(".wm_rows table");
    table.deleteTFoot();
    const totals=views[view].totals;
    if(totals && rows.length) {
      const tr=table.createTFoot().insertRow();
      views[view].columns.forEach((_,i)=>{
        const td=tr.insertCell();
        if(!i) td.textContent="조회 합계";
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
        if(i===2 && ["부족","교통 대기","불일치","순환 대기"].includes(v)) td.className="alert";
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
      td.textContent=grid.term || grid.state ? "조회 조건에 맞는 행이 없습니다." : "현재 내역이 없습니다. 재생 후 다시 조회하세요.";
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
    q("[data-stamp]").textContent="조회 시점  +"+w.sim.simTime+"초";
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
      workers:["교통 대기","이동","대기","피킹","작업 중","준비","복귀","하역","휴식","하역 대기"],
      waits:["대기 중","순환 대기","근거 부족","관측 종료"], orders:["처리 중","피킹 마감","포장 완료","출고 완료"], tasks:["피킹 마감","대기","부족","건너뜀","취소"],
      stock:["불일치","일치"],refill:["대기","진행"],log:["info","physical","comm"],findings:["후보","기준 미달","자료 부족"]
    };
    filter.replaceChildren(new Option("전체",""),...choices[key].map(s=>new Option(({info:"전산",physical:"현장",comm:"통신"})[s] || s,s)));
    filter.value=grid.state;
    q("[data-filter-label]").firstChild.nodeValue=key==="log"?"계층 ":"상태 ";
    q("[data-name]").textContent=views[key].name;
    q("[data-tip]").textContent=key==="log"?"최근 350건에서 조회합니다.":"행을 선택하면 아래에 상세 정보가 나옵니다.";
    root.classList.toggle("crew_active",!expanded && key==="workers");
    root.classList.toggle("wm_full",expanded);
    root.classList.remove("wm_wide");
    q("[data-view-all]").textContent="화면 확대";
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
  for(const [tile,key,state] of [["short","tasks","부족"],["ira","stock","불일치"]]) {
    const node=panel.querySelector('[data-tile="'+tile+'"]');
    node.dataset.jumpView=key;
    node.tabIndex=0;
    node.setAttribute("role","button");
    node.title=state+" 목록 조회";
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
