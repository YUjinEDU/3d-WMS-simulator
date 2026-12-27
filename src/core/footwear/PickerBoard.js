import { phase, waitLabel } from "./Operations";
import { t } from "../words";

// Keep button identity, focus and picker order stable while the simulation runs.
export function bindPickerBoard(w, monitor, panel, expand) {
  const root = w.container.parentElement;
  const board = document.createElement("section");
  board.className = "wm_crew";
  board.setAttribute("aria-label",t("pb.title"));
  board.innerHTML = `
    <header><strong>${t("pb.title")}</strong><span data-size></span>
      <button data-waiting title="${t("pb.waiting.tip")}"></button>
      <button data-dock></button><button data-run></button><button data-list>${t("pb.list")}</button>
    </header>
    <div class="crew_list"></div>`;
  const q = s=>board.querySelector(s);
  const list = q(".crew_list");
  const waiting = q("[data-waiting]");
  const dock = q("[data-dock]");
  // On a phone the controls are behind "Tools" and the warehouse starts paused: the board says Play (or Pause) too, as the button of the panel does (shown at 720px and less, studio.css)
  const run = q("[data-run]"), playButton = panel.querySelector("[data-play]");
  run.onclick = () => playButton.click();
  const syncRun = () => { if (run.textContent !== playButton.textContent) run.textContent = playButton.textContent; };
  new MutationObserver(syncRun).observe(playButton, { childList: true, subtree: true, characterData: true });
  syncRun();
  let right = true;
  try { right = localStorage.getItem("wms.pickerDock")!=="bottom"; } catch {}
  const desktop = matchMedia("(min-width: 1001px)");
  const slots = new Map();
  let blocked = [], lastTick, lastSim, lastCount, lastFollow;
  function place() {
    const side = right && desktop.matches;
    root.classList.toggle("crew_right", side);
    dock.hidden = !desktop.matches;
    dock.textContent = side ? t("pb.dock.bottom") : t("pb.dock.right");
    if (side) panel.querySelector(".fw_wave").parentElement.before(board);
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
      const reason=wait ? waitLabel(p.blockedReason || t("ops.cause.unknown")) : "";
      if(wait) blocked.push(id);
      const seconds=wait ? Math.floor(w.timeline.log.current.get(id)?.seconds || 0) : 0;
      btn.classList.toggle("waiting",!!wait);
      status.textContent=wait ? t("state.worker.traffic") : p.manual ? t("state.worker.manual") : phase[p.phase] || (p.active ? t("state.worker.working") : t("state.worker.idle"));
      detail.textContent=reason ? reason+(seconds ? t("pb.seconds", { seconds }) : "") : target?.loc?.id || "—";
      done.textContent=stops.length ? p.stopCursor+"/"+stops.length : "—";
      bar.max=stops.length || 1;
      bar.value=stops.length ? p.stopCursor : 0;
      btn.title=[id,status.textContent,reason,target?.loc?.id,target?.orderId!=null ? t("pb.order", { orderId: target.orderId }) : "",
        t("pb.stops", { done: done.textContent }),t("pb.click")].filter(Boolean).join(" · ");
      btn.setAttribute("aria-label",btn.title);
    }
    q("[data-size]").textContent=t("pb.count", { count: pickers.length });
    waiting.textContent=t("pb.waiting", { count: blocked.length });
    waiting.disabled=!blocked.length;
    list.style.setProperty("--lanes", Math.max(1,Math.ceil(pickers.length/2)));
  };
}
