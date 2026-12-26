import { views, traceText, waitReason, secs } from "./Operations";
import { planView, spread } from "../session/floorPlan";
import { moveView, moveCounts } from "../session/moveText";
import { bindCongestion } from "./CongestionMap";
import { RACK_DEPTH } from "./layout";
import { t } from "../words";

const NS = "http://www.w3.org/2000/svg";
function svg(tag, attrs = {}, text) {
  const el = document.createElementNS(NS,tag);
  for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
  if (text != null) el.textContent = text;
  return el;
}
const badge = {
  picker:()=>svg("circle",{r:11}),
  forklift:()=>svg("rect",{x:-14,y:-10,width:28,height:20}),
  packer:()=>svg("rect",{x:-13,y:-9,width:26,height:18,rx:4})
};

// Selection is the followed worker: the picker board, this plan and the 3D camera always point at the same one.
export function bindFloor(w, pane, {count, track, location, order, wait, terminal}) {
  pane.innerHTML = `
    <div class="plan_map"><svg role="group" aria-label="${t("fv.aria")}">
      <defs><marker id="plan_arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 8 4 0 8z"/></marker></defs>
      <g class="plan_base"></g><g class="plan_heat"></g><g class="plan_closed"></g><path class="plan_route"/><path class="plan_way"/><g class="plan_waits"></g><g class="plan_actors"></g></svg></div>
    <div class="plan_side">
      <div class="plan_mode" role="group" aria-label="${t("fv.mode")}"><button type="button" data-mode="workers">${t("fv.mode.workers")}</button><button type="button" data-mode="heat">${t("fv.mode.heat")}</button></div>
      <section class="plan_detail" aria-label="${t("fv.selected")}"><h3></h3><p data-trace></p><dl></dl><div class="plan_move" hidden><h4></h4><ul></ul><details><summary>${t("fv.moves")}</summary><div class="plan_counts"></div><p></p></details></div><div data-actions></div></section>
      <div class="plan_list" role="group" aria-label="${t("fv.list")}"></div>
      <p class="plan_key">${t("fv.key")}</p>
    </div>`;
  const q = s=>pane.querySelector(s);
  const map = q("svg"), base = q(".plan_base"), links = q(".plan_waits"), layer = q(".plan_actors"), list = q(".plan_list");
  const nodes = new Map();
  const heat = bindCongestion(w,pane,q(".plan_heat"),svg);
  let heated = false;
  q(".plan_mode").append(heat.period);
  q(".plan_side").append(heat.side);
  function mode(on) {
    heated = on;
    pane.classList.toggle("heated",on);
    heat.period.hidden = !on;
    for (const b of pane.querySelectorAll("[data-mode]")) b.setAttribute("aria-pressed",String((b.dataset.mode === "heat") === on));
  }
  for (const b of pane.querySelectorAll("[data-mode]")) b.onclick = ()=>{ mode(b.dataset.mode === "heat"); update(true); };
  heat.period.onchange = ()=>update(true);
  mode(false);
  let view, width = 0, height = 0, shown = [], lastTick, lastSim, lastFollow, tables, lastDraw = 0;

  // What the 3D view draws of packFlow "line" (also the stand-in of ?debug&line).
  const lineOf = () => w.timeline.packing.lineState?.line;

  function drawBase() {
    view = planView(w.building.bounds, width, height, 8);
    const {x,z,scale} = view, {west,east,north,south} = w.building.bounds, {anchors,traffic} = w.sim;
    const box = (cls,x0,x1,z0,z1) => svg("rect",{class:cls,x:x(x0),y:z(z0),width:(x1-x0)*scale,height:(z1-z0)*scale});
    const text = (px,pz,label,anchor="middle") => svg("text",{x:x(px),y:z(pz)+4,"text-anchor":anchor},label);
    const items = [box("plan_floor",west,east,north,south)];
    for (const r of w.rows) items.push(box("plan_rack",r.x0,r.x1,r.z-RACK_DEPTH/2,r.z+RACK_DEPTH/2));
    const tables = anchors.packTables.slice(0,w.sim.packStationCount), s = anchors.stagingSlots, last = tables[tables.length-1];
    items.push(box("plan_area",tables[0].x-2,Math.max(...tables.map(p=>p.x))+2,tables[0].z-1.6,last.z+1.4),
      box("plan_area",Math.min(...s.map(p=>p.x))-1,Math.max(...s.map(p=>p.x))+1,Math.min(...s.map(p=>p.z))-1,Math.max(...s.map(p=>p.z))+1));
    // Labels need about 5 px per metre; below that the rack letters would run into each other.
    if (scale > 5) {
      items.push(text(tables[0].x-1.8,last.z+2.8,t("fv.benches"),"start"), text(s[1].x-.8,s[4].z-2.1,t("fv.staging")),
        text(anchors.chargerSlots[0].x,anchors.chargerSlots[0].z-2.4,t("fv.charging")));
      const role = lineOf() ? [t("fv.dock.in"),t("fv.dock.store"),t("fv.dock.parcel")] : ["","",""];
      [["A",anchors.dockA],["B",anchors.dockB],["C",anchors.dockC]].forEach(([name,d],i)=>items.push(text(east+.6,d.z,t("fv.dock", { name, role: role[i] }),"start")));
    }
    // packFlow "line": the take-away line, the places of the build area and the lanes at doors B and C.
    const line = lineOf();
    if (line) {
      const {belt, places, lanes} = line;
      items.push(box("plan_area",belt.x0,belt.x1,belt.z-belt.width/2,belt.z+belt.width/2));
      for (const p of places) items.push(box("plan_area",p.x-.45,p.x+.45,p.z-.45,p.z+.45));
      for (const [list,h] of [[lanes.B,.55],[lanes.C,.42]]) for (const s of list) items.push(box("plan_area",s.x-h,s.x+h,s.z-.55,s.z+.55));
      if (scale > 7) items.push(text(belt.x0+6,belt.z+1.1,t("fv.line")), text(places[0].x,places[0].z-1,t("fv.workstation")));
    }
    if (scale > 7) for (const [ids,at] of [["L",traffic.lcX-2],["R",traffic.rcX+2]]) traffic.aisleZs.forEach((az,i)=>{
      const letters = w.zoneName.letters(ids+":"+i);
      if (letters) items.push(text(at,az,letters));
    });
    base.replaceChildren(...items);
    heat.base(view);
  }

  function node(id, kind) {
    if (nodes.has(id)) return nodes.get(id);
    const g = svg("g",{"data-actor":id,role:"button",class:"plan_actor "+kind});
    const lead = svg("line",{class:"plan_lead"}), dot = svg("circle",{class:"plan_dot",r:2.5}), nose = svg("path",{class:"plan_nose",d:"M18 0 11-5 11 5z"});
    const mark = svg("g"), secs = svg("text",{class:"plan_secs",y:23,"text-anchor":"middle"});
    mark.append(nose,badge[kind](),svg("text",{y:4,"text-anchor":"middle"},id),secs);
    g.append(lead,dot,mark);
    const pick = ()=>{ w.followAgent(id); update(true); };
    g.onclick = pick;
    g.onkeydown = e=>{
      const step = {ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];
      if (!step && e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault(); e.stopPropagation();
      if (!step) { pick(); return; }
      const next = shown[(shown.findIndex(a=>a.id === id)+step+shown.length)%shown.length].id;
      w.followAgent(next); update(true); nodes.get(next).g.focus();
    };
    layer.append(g);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.row = id;
    btn.innerHTML = "<b></b><span></span><span></span>";
    btn.firstChild.textContent = id;
    btn.onclick = pick;
    list.append(btn);
    const n = {g,lead,dot,nose,mark,secs,btn};
    nodes.set(id,n);
    return n;
  }

  function actors() {
    const rows = new Map(views.workers.rows(w).map(r=>[r.key,r])), {log} = w.timeline;
    // Engine positions at this tick, of the trucks off duty as well.
    const bodies = new Map([...w.sim.pickers,...w.sim.forklifts,...w.sim.packStations.filter(s=>s.packer).map(s=>({id:s.id,...s.packer}))].map(b=>[b.id,b]));
    // The dock shuttle appears only while it is working; everyone else stays listed.
    for (const d of lineOf()?.workers || []) bodies.set(d.id,d);
    return w.timeline.getAgents().filter(a=>a.id === "DS" ? a.active : a.kind === "packer" || rows.has(a.id) || a.kind === "forklift")
      .map(a=>{
        const [,name,state,wave,so,loc,info] = rows.get(a.id)?.values || [a.id,a.kind === "forklift" ? t("kind.forklift") : "",t("state.worker.idle"),null,null,null,""];
        const wait = log.current.get(a.id), at = bodies.get(a.id) || a.pos;
        return {id:a.id, kind:a.kind in badge ? a.kind : "forklift", name, state:wait && !wait.stopped ? t("fv.aside") : state,
          walking:!!at.path && at.pathIdx < at.path.length, wave, so, loc, info:wait ? waitReason(wait) : info, wait, active:a.active,
          x:view.x(at.x), y:view.z(at.z), turn:-(at.heading ?? a.heading)*180/Math.PI};
      });
  }

  // Seconds go below the badge unless a neighbour stands there, then on the side with the most room.
  function freeSide(p, others) {
    const room = ([dx,dy]) => p.x+dx < 16 || p.x+dx > width-16 ? 0 :
      Math.min(99,...others.filter(o=>o !== p).map(o=>Math.hypot(p.x+dx-o.x,p.y+dy-o.y)));
    const sides = [[0,23],[0,-16],[30,4],[-30,4]];
    return sides.find(s=>room(s) >= 25) || sides.reduce((best,s)=>room(s) > room(best) ? s : best);
  }

  function drawDetail(a) {
    const [title,facts,actions] = [q("h3"),q("dl"),q("[data-actions]")];
    const focused = actions.contains(document.activeElement) ? document.activeElement.textContent : null;
    title.textContent = a ? a.id+" "+a.name+" · "+a.state+(a.wait ? " "+secs(a.wait.seconds) : "") : t("fv.pick");
    q("[data-trace]").textContent = !a ? t("fv.pick.hint") : a.wait ? traceText(w,a.id) : "";
    const picker = a && w.sim.pickers.find(p=>p.id === a.id);
    const rest = picker?.active ? new Set(picker.orderedStops.slice(picker.stopCursor).map(s=>s.orderId)).size : 0;
    const rows = !a ? [] : [[t("ops.col.wave"),a.wave],[t("ops.col.nextOrder"),a.so],[t("ops.col.target"),a.loc],[a.wait ? t("ops.col.reason") : t("fv.progress"),a.info],
      [t("ops.col.zone"),a.wait && w.zoneName(a.wait.zone)],[t("fv.left"),rest ? t("fv.left.text", { count: rest, note: a.wait ? t("fv.left.note") : "" }) : null]];
    facts.replaceChildren(...rows.filter(r=>r[1]).flatMap(([k,v])=>{
      const dt = document.createElement("dt"), dd = document.createElement("dd");
      dt.textContent = k; dd.textContent = v;
      return [dt,dd];
    }));
    const list = !a ? [] : [[t("fv.follow"),()=>track(a.id)], picker && [t("fv.pda"),()=>terminal(a.id)], a.wait && [t("ops.view.waits"),()=>wait(a.id)],
      a.wait && [t("cg.compare"),()=>w.timeline.openComparison(t("fv.cmp", { id: a.id, seconds: Math.floor(a.wait.seconds), zone: w.zoneName(a.wait.zone), reason: waitReason(a.wait) }))],
      a.so && [t("fv.order"),()=>order(a.so)], a.loc && [t("fv.stock"),()=>location(a.loc)],
      [t("fv.clear"),()=>{w.nav.clearFollow();update(true);}]].filter(Boolean);
    actions.replaceChildren(...list.map(([label,fn])=>{
      const b = document.createElement("button");
      b.type = "button"; b.textContent = label; b.onclick = fn;
      return b;
    }));
    if (focused) [...actions.children].find(b=>b.textContent === focused)?.focus();
  }

  // Only under the autonomous move rule: the ways the picker compared last, why the others were left, and how often
  // what it began worked out. The way it chose is drawn on the plan.
  function drawMove(id) {
    const {nav} = w.sim.traffic, tally = nav && id && nav.tallies.get(id), box = q(".plan_move"), decision = tally && moveView(w.sim,id), {x,z} = view;
    box.hidden = !tally;
    q(".plan_way").setAttribute("d",decision ? "M"+decision.path.map(p=>x(p.x).toFixed(1)+" "+z(p.z).toFixed(1)).join("L") : "");
    if (!tally) return;
    box.querySelector("h4").textContent = decision ? t("fv.decision", { where: decision.aisle ? w.zoneName(decision.aisle) : t("fv.corner"), when: decision.age < 1 ? t("fv.now") : t("fv.ago", { seconds: Math.floor(decision.age) }) }) : t("fv.nodecision");
    box.querySelector("ul").replaceChildren(...(decision ? decision.options : []).map(o=>{
      const li = document.createElement("li"), name = document.createElement("b");
      name.textContent = o.name;
      li.append(name,[o.chosen && t("fv.chosen"),o.why || (!o.chosen && t("fv.possible"))].filter(Boolean).join(" · "));
      if (o.chosen) li.setAttribute("aria-current","true");
      return li;
    }));
    const {rows,held,across} = moveCounts(tally);
    box.querySelector(".plan_counts").replaceChildren(...[["",t("ops.col.start"),t("rv.count.done"),t("fv.aborted")],...rows].flat().map(v=>{
      const cell = document.createElement("span");
      cell.textContent = v;
      return cell;
    }));
    box.querySelector("details p").textContent = t("fv.held", { held, more: across ? t("fv.across", { count: across }) : "" });
  }

  // Closed aisles come from the engine's own list, so the plan cannot show one that is open again.
  function drawClosed() {
    const shut = [...(w.sim.traffic.closed || [])], {lcX,ccX,rcX,aisleZs} = w.sim.traffic;
    q(".plan_closed").replaceChildren(...shut.flatMap(id=>{
      const z = view.z(aisleZs[+id.slice(2)]), [x0,x1] = (id[0] === "L" ? [lcX,ccX] : [ccX,rcX]).map(view.x);
      return [svg("line",{x1:x0+8,y1:z,x2:x1-8,y2:z}),svg("text",{x:(x0+x1)/2,y:z+4,"text-anchor":"middle"},t("fv.closed"))];
    }));
  }

  function update(force) {
    const follow = w.nav.followAgent?.id, {sim} = w, now = performance.now();
    const cw = q(".plan_map").clientWidth, ch = q(".plan_map").clientHeight;
    const resized = cw !== width || ch !== height;
    if (!cw || !ch) return;
    if (!force && !resized && lastSim === sim && lastFollow === follow &&
      (lastTick === sim.tickCount || (!w.timeline.paused && now-lastDraw < 250))) return;
    if (resized) { width = cw; height = ch; map.setAttribute("viewBox","0 0 "+cw+" "+ch); }
    const flow = sim.packStationCount+(lineOf() ? " line" : "");
    if (resized || lastSim !== sim || tables !== flow) { drawBase(); tables = flow; }
    const jumped = lastSim !== sim || sim.tickCount < lastTick;
    lastSim = sim; lastTick = sim.tickCount; lastFollow = follow; lastDraw = now;
    drawClosed();
    if (heated) {
      const heading = heat.draw(force || resized || jumped);
      if (heading) count.textContent = heading;
      return;
    }
    shown = actors();
    const places = spread(shown,25,width,height), at = new Map(shown.map((a,i)=>[a.id,places[i]]));
    const selected = shown.find(a=>a.id === follow), cycle = new Set(shown.flatMap(a=>a.wait ? w.timeline.log.trace(a.id).cycle : []));
    for (const [id,n] of nodes) if (!at.has(id)) { n.g.remove(); n.btn.remove(); nodes.delete(id); }
    shown.forEach((a,i)=>{
      const n = node(a.id,a.kind), p = places[i], on = a.id === follow, away = Math.hypot(p.x-a.x,p.y-a.y) > 3;
      if (list.children[i] !== n.btn) list.insertBefore(n.btn,list.children[i] || null);
      n.mark.setAttribute("transform","translate("+p.x+" "+p.y+")");
      n.nose.setAttribute("transform","rotate("+a.turn+")");
      n.nose.style.display = a.active && (a.kind !== "packer" || a.walking) ? "" : "none";
      for (const [k,v] of Object.entries({x1:a.x,y1:a.y,x2:p.x,y2:p.y})) n.lead.setAttribute(k,v);
      n.dot.setAttribute("cx",a.x); n.dot.setAttribute("cy",a.y);
      n.lead.style.display = n.dot.style.display = away ? "" : "none";
      n.secs.textContent = a.wait ? secs(a.wait.seconds) : "";
      const [sx,sy] = a.wait ? freeSide(p,places) : [0,23];
      n.secs.setAttribute("x",sx); n.secs.setAttribute("y",sy);
      n.g.classList.toggle("waiting",!!a.wait); n.g.classList.toggle("cycle",cycle.has(a.id)); n.g.classList.toggle("idle",!a.active);
      const label = [a.id,a.name,a.state,a.wait && secs(a.wait.seconds),a.info].filter(Boolean).join(" · ");
      n.g.setAttribute("aria-label",label);
      n.g.setAttribute("tabindex",on || (!selected && !i) ? 0 : -1);
      n.btn.classList.toggle("waiting",!!a.wait);
      n.btn.children[1].textContent = a.state;
      n.btn.children[2].textContent = (a.wait ? t("fv.seconds", { seconds: Math.floor(a.wait.seconds) }) : "")+(a.info || a.loc || "");
      n.btn.title = label;
      for (const e of [n.g,n.btn]) e.setAttribute("aria-pressed",String(on));
    });
    links.replaceChildren(...shown.filter(a=>a.wait && at.has(a.wait.blockedBy)).map(a=>{
      const p = at.get(a.id), t = at.get(a.wait.blockedBy), d = Math.hypot(t.x-p.x,t.y-p.y) || 1, ux = (t.x-p.x)/d, uy = (t.y-p.y)/d;
      return svg("line",{class:cycle.has(a.id) ? "cycle" : "",x1:p.x+ux*12,y1:p.y+uy*12,x2:t.x-ux*14,y2:t.y-uy*14,"marker-end":"url(#plan_arrow)"});
    }));
    const picker = selected && sim.pickers.find(p=>p.id === follow && p.active && p.phase !== "to_staging");
    q(".plan_route").setAttribute("d",picker ? "M"+[picker,...picker.waypoints.slice(picker.step)].map(p=>view.x(p.x).toFixed(1)+" "+view.z(p.z).toFixed(1)).join("L") : "");
    drawMove(selected?.kind === "picker" && follow);
    drawDetail(selected);
    map.dataset.actorTick = String(sim.tickCount);
    const held = shown.filter(a=>a.wait), waiting = held.filter(a=>a.wait.stopped).length;
    count.textContent = t("fv.count", { seconds: Math.floor(sim.simTime), working: shown.filter(a=>a.active).length, waiting, aside: held.length > waiting ? t("fv.count.aside", { count: held.length-waiting }) : "", cycle: cycle.size ? t("fv.count.cycle", { size: cycle.size }) : "", disruption: sim.disruptions?.list.some(e=>e.state === "active") ? t("fv.count.disruptions", { count: sim.disruptions.list.filter(e=>e.state === "active").length }) : "" });
  }
  // Asking for a worker means the worker view.
  return {update(force, id) { if (id && heated) mode(false); update(force); }};
}
