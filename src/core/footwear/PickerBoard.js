import { phase, waitLabel } from "./Operations";

// Keep button identity, focus and picker order stable while the simulation runs.
export function bindPickerBoard(w, monitor, panel, expand) {
  const root = w.container.parentElement;
  const board = document.createElement("section");
  board.className = "wm_crew";
  board.setAttribute("aria-label","피커 현황");
  board.innerHTML = `
    <header><strong>피커 현황</strong><span data-size></span>
      <button data-waiting title="교통 대기 중인 피커를 차례로 추적"></button>
      <button data-dock></button><button data-list>전체 목록</button>
    </header>
    <div class="crew_list"></div>`;
  const q = s=>board.querySelector(s);
  const list = q(".crew_list");
  const waiting = q("[data-waiting]");
  const dock = q("[data-dock]");
  let right = true;
  try { right = localStorage.getItem("wms.pickerDock")!=="bottom"; } catch {}
  const desktop = matchMedia("(min-width: 1001px)");
  const slots = new Map();
  let blocked = [], lastTick, lastSim, lastCount, lastFollow;
  function place() {
    const side = right && desktop.matches;
    root.classList.toggle("crew_right", side);
    dock.hidden = !desktop.matches;
    dock.textContent = side ? "하단" : "오른쪽";
    if (side) panel.insertBefore(board,panel.querySelector(".studio_strip"));
    else monitor.append(board);
    if(w.onResize) w.onResize();
  }
  desktop.addEventListener("change", place);
  dock.onclick=()=>{
    right=!right;
    try { localStorage.setItem("wms.pickerDock",right?"right":"bottom"); } catch {}
    place();
    panel.scrollTop=0;
    dock.focus({preventScroll:true});
  };
  q("[data-list]").onclick=expand;
  waiting.onclick=()=>{
    if (!blocked.length) return;
    const index=blocked.indexOf(w.nav.followAgent?.id);
    w.followAgent(blocked[(index+1)%blocked.length]);
  };
  function slot(id) {
    if(slots.has(id)) return slots.get(id);
    const btn=document.createElement("button");
    btn.dataset.picker=id;
    btn.innerHTML="<b></b><span></span><span></span><span></span><progress></progress>";
    btn.firstChild.textContent=id;
    btn.onclick=()=>w.followAgent(id);
    list.append(btn);
    slots.set(id,btn);
    return btn;
  }
  place();
  return () => {
    if (!root.classList.contains("crew_active") || root.classList.contains("wm_wide")) return;
    const sim=w.sim, follow=w.nav.followAgent?.id;
    if (lastSim===sim && lastTick===sim.tickCount && lastCount===sim.pickerCount &&
        lastFollow===follow && !w.timeline.manualActive) return;
    lastTick=sim.tickCount;
    lastSim=sim;
    lastCount=sim.pickerCount;
    lastFollow=follow;
    blocked=[];
    const pickers=w.picking.pickers.filter((p,i)=>i<sim.pickerCount || p.active);
    for(const [id,btn] of slots) if(!pickers.some(p=>p.agentId===id)) btn.hidden=true;
    for(const p of pickers) {
      const id=p.agentId, btn=slot(id);
      const [,status,detail,done,bar]=btn.children;
      btn.hidden=false;
      btn.setAttribute("aria-pressed",String(id===follow));
      const stops=p.active && !p.manual ? p.orderedStops : [];
      const target=stops[p.stopCursor];
      const wait=p.active && p.isBlocked;
      const reason=wait ? waitLabel(p.blockedReason || "원인 미확인") : "";
      if(wait) blocked.push(id);
      const ws=sim.traffic.waitState.get(id);
      const seconds=wait && ws?.reason===p.blockedReason && ws.blockedFor>0 ? Math.floor(ws.blockedFor) : 0;
      btn.classList.toggle("waiting",!!wait);
      status.textContent=wait ? "교통 대기" : p.manual ? "수동" : phase[p.phase] || (p.active ? "작업 중" : "대기");
      detail.textContent=reason ? reason+(seconds ? " "+seconds+"초" : "") : target?.loc?.id || "—";
      done.textContent=stops.length ? p.stopCursor+"/"+stops.length : "—";
      bar.max=stops.length || 1;
      bar.value=stops.length ? p.stopCursor : 0;
      btn.title=[id,status.textContent,reason,target?.loc?.id,target?.orderId!=null ? "주문 "+target.orderId : "",
        "방문 처리 "+done.textContent,"클릭하여 추적"].filter(Boolean).join(" · ");
      btn.setAttribute("aria-label",btn.title);
    }
    q("[data-size]").textContent=pickers.length+"명";
    waiting.textContent="교통 대기 "+blocked.length+"명";
    waiting.disabled=!blocked.length;
    list.style.setProperty("--lanes", Math.max(1,Math.ceil(pickers.length/2)));
  };
}
