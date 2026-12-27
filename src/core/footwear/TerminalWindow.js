import { terminalView, scanStage } from "../session/scanText";
import { t } from "../words";

const KEY = "wms.terminal", GAP = 8;
// The PDA of one picker, kept open over the 3D scene, the floor plan and the lists. It follows the selected worker or
// stays with one picker while others are selected. In the picker's own workspace it shows that picker only, and the
// other roles have no such window: terminalView holds nothing the worker does not know, but it is another person's screen.
export function bindTerminal(w, el, role) {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
  let {open = false, folded = false, follow = true, id = "P1", x = 16, y = 116} = saved;
  // What another version or a hand edit left there must not break every frame.
  if (!w.sim.pickers.some(p=>p.id === id)) id = "P1";
  if (!Number.isFinite(x) || !Number.isFinite(y)) [x,y] = [16,116];
  const box = document.createElement("section");
  box.className = "wm_terminal";
  box.setAttribute("aria-label",t("pda.title"));
  box.innerHTML = `
    <header tabindex="0" title="${t("pda.drag")}"><b></b><span></span>
      <button type="button" data-fold></button><button type="button" data-shut aria-label="${t("pda.close")}">×</button></header>
    <div class="pda_who"><div role="group" aria-label="${t("pda.who")}"></div><label title="${t("pda.follow.tip")}"><input type="checkbox"> ${t("pda.follow")}</label></div>
    <div class="pda_screen"><p class="pda_state" aria-live="off"></p><ol></ol><dl></dl><div class="pda_done"><progress></progress><span></span></div><p class="pda_sync"></p></div>
    <details open><summary>${t("pda.history")}</summary><ul></ul></details>
    <div class="pda_step"><button type="button" title="${t("pda.step.tip")}">${t("pda.step")}</button><span role="status"></span></div>`;
  el.append(box);
  const q = s=>box.querySelector(s), head = q("header"), chips = q("[role=group]"), auto = q("input"), launch = el.querySelector("[data-terminal]");
  let drawn, lastSim, lastTick, lastDraw = 0, shownId;
  const narrow = ()=>innerWidth <= 720;
  function save() { try { localStorage.setItem(KEY,JSON.stringify({open,folded,follow,id,x,y})); } catch {} }

  // Inside the window whatever its size; the title always stays reachable.
  function place() {
    const top = el.querySelector(".wm_header").getBoundingClientRect().bottom+GAP;
    const at = [Math.max(GAP,Math.min(x,innerWidth-box.offsetWidth-GAP)),Math.max(top,Math.min(y,innerHeight-box.offsetHeight-GAP))];
    box.style.left = narrow() ? "" : at[0]+"px";
    box.style.top = narrow() ? "" : at[1]+"px";
    return at;
  }
  head.onpointerdown = e=>{
    if (e.target.closest("button") || narrow()) return;
    const [left,top] = place(), dx = e.clientX-left, dy = e.clientY-top;
    head.setPointerCapture(e.pointerId);
    head.onpointermove = m=>{ x = m.clientX-dx; y = m.clientY-dy; [x,y] = place(); };
    head.onpointerup = head.onpointercancel = ()=>{ head.onpointermove = head.onpointerup = head.onpointercancel = null; save(); };
  };
  head.onkeydown = e=>{
    const by = {ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]}[e.key];
    if (!by || e.target !== head || narrow()) return;
    e.preventDefault(); e.stopPropagation();
    [x,y] = place();
    x += by[0]; y += by[1];
    [x,y] = place();
    save();
  };

  function list(node, tag, items, fill) {
    node.replaceChildren(...items.map(item=>{ const e = document.createElement(tag); fill(e,item); return e; }));
  }
  function draw() {
    const view = terminalView(w.sim,shownId), own = role().role === "picker";
    lastSim = w.sim; lastTick = w.sim.tickCount; lastDraw = performance.now();
    const crew = w.sim.pickers.filter((p,i)=>i < w.sim.pickerCount || p.active || p.id === shownId).map(p=>p.id);
    const next = JSON.stringify([view,crew,own,follow,folded]);
    if (next === drawn) return;
    drawn = next;
    box.classList.toggle("folded",folded);
    q("header b").textContent = view.id+" PDA";
    q("header span").textContent = folded ? view.state : view.device+" · "+view.mode;
    q("[data-fold]").textContent = folded ? t("pda.unfold") : t("pda.fold");
    q("[data-fold]").setAttribute("aria-expanded",String(!folded));
    q(".pda_who").hidden = own;
    if ([...chips.children].map(b=>b.textContent).join() !== crew.join()) list(chips,"button",crew,(b,name)=>{
      b.type = "button"; b.textContent = name;
      // Choosing one here keeps it: the selection in the plan and the camera may go elsewhere.
      b.onclick = ()=>{ follow = false; id = name; save(); update(true); };
    });
    for (const b of chips.children) b.setAttribute("aria-pressed",String(b.textContent === shownId));
    auto.checked = follow;
    box.dataset.tone = view.tone;
    q(".pda_state").textContent = view.state;
    list(q("ol"),"li",view.steps,(li,s)=>{ li.textContent = s.name; li.dataset.state = s.state; if (s.state === "now") li.setAttribute("aria-current","step"); });
    q("dl").replaceChildren(...view.rows.flatMap(([k,v])=>["dt","dd"].map((tag,i)=>{ const e = document.createElement(tag); e.textContent = i ? v : k; return e; })));
    q(".pda_done").hidden = !view.total;
    q("progress").max = view.total || 1;
    q("progress").value = view.done;
    q(".pda_done span").textContent = t("pda.lines", { done: view.done, total: view.total });
    q(".pda_sync").textContent = view.sync;
    q(".pda_sync").classList.toggle("late",view.late);
    list(q("ul"),"li",view.history.length ? view.history : [{time:"",text:t("pda.nohistory"),tone:""}],(li,h)=>{
      const at = document.createElement("time"), what = document.createElement("span");
      at.textContent = h.time; what.textContent = h.text;
      li.dataset.tone = h.tone;
      li.append(at,what);
    });
    q("ul").scrollTop = q("ul").scrollHeight;
    q(".pda_step").hidden = own || !w.sim.pda;
    place();
  }

  function update(force) {
    const now = role(), can = now.role === "researcher" || now.role === "picker", on = open && can;
    launch.hidden = !can;
    if (box.hidden === on) { box.hidden = !on; launch.setAttribute("aria-pressed",String(on)); force = true; }
    if (!on) return;
    const chosen = w.nav.followAgent?.id;
    if (follow && now.role === "researcher" && w.sim.pickers.some(p=>p.id === chosen)) id = chosen;
    const next = now.role === "picker" ? now.subject : id;
    if (next !== shownId) { shownId = next; q(".pda_step [role=status]").textContent = ""; force = true; }
    if (force || lastSim !== w.sim || (lastTick !== w.sim.tickCount && (w.timeline.paused || performance.now()-lastDraw >= 200))) draw();
    place();
  }
  // From a button: with a picker it shows that one, and follows the selection from then on.
  function show(on, who) {
    open = on;
    if (who) { id = who; follow = true; folded = false; }
    save();
    update(true);
    if (on) head.focus({preventScroll:true}); else launch.focus({preventScroll:true});
  }
  launch.onclick = ()=>show(!open);
  q("[data-shut]").onclick = ()=>show(false);
  q("[data-fold]").onclick = ()=>{ folded = !folded; save(); update(true); };
  auto.onchange = ()=>{ follow = auto.checked; save(); update(true); };
  q(".pda_step button").onclick = ()=>{
    const before = scanStage(w.sim,shownId), met = w.timeline.runUntil(sim=>scanStage(sim,shownId) !== before,900);
    q(".pda_step [role=status]").textContent = met ? "" : t("pda.nostep");
    update(true);
  };
  box.hidden = true;
  launch.setAttribute("aria-pressed","false");
  return {update, show};
}
