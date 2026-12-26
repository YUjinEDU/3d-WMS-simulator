import { locationRows } from "./Inspector";
import { representative } from "../session/runLog";
import { packerWork, tableNote } from "../session/packerText";
import { orderTimeline } from "../session/orderTimeline";
import { orderTrace, destinationText, countText, noteText, recordText } from "../session/shipment";
import { explore, staffing, agreement, sameSetting, definitions } from "../session/findings";
import { initialOf } from "../session/recording";
import { stateOf, time, secs, phase, waitLabel } from "../session/labels";
import { t, shown } from "../words";

// Render text nodes only, including order IDs, SKU and event descriptions.
const kinds = {picker:t("kind.picker"), forklift:t("kind.forklift"), packer:t("kind.packer"), shuttle:t("kind.shuttle")};
export { time, phase, stateOf, secs, waitLabel };
function row(key, values, detail, search="") {
  return {key:String(key), values, detail, search};
}
// Recorded as held up by someone, but moving out of the way rather than standing still.
export const waitReason = e => (e.stopped ? "" : t("ops.moving.aside"))+(waitLabel(e.reason) || t("ops.reason.none"));
// What the record supports, and where it stops. "Waits for" is on record; why the last one is there is not.
const traceState = {cycle:t("state.wait.cycle"), unrecorded:t("state.wait.unproven"), unresolved:t("state.wait.unproven"), free:t("state.wait.open")};
export function traceText(w, id) {
  const {log} = w.timeline, {path,end,cycle} = log.trace(id);
  if (end === "none") return "";
  const last = path[path.length-1], moving = cycle.filter(c=>!log.current.get(c).stopped);
  const tail = {cycle:t("ops.trace.cycle", { path: cycle.join(" → "), first: cycle[0], detail: moving.length ? t("ops.trace.moving", { who: moving.join(", ") }) : t("ops.trace.mutual") }),
    unrecorded:t("ops.trace.unrecorded", { last }), unresolved:t("ops.trace.unresolved", { last }),
    free:t("ops.trace.free", { last })}[end];
  return (end === "cycle" ? "" : path.join(" → ")+" · ")+tail+
    (representative(log.current.get(id).reason) ? t("ops.trace.rep") : "");
}
function waits(w) {
  const {log} = w.timeline;
  return [...[...log.current.values()].sort((a,b)=>b.seconds-a.seconds), ...log.ended.slice().reverse()].map(e=>{
    const main = Object.entries(e.blockers).sort((a,b)=>b[1]-a[1])[0][0];
    const blocker = (e.open ? e.blockedBy : main) || null;
    return row(e.key,[e.id,e.id[0]==="P" ? t("kind.picker") : t("kind.forklift"),e.open ? traceState[log.trace(e.id).end] : t("state.wait.ended"),blocker || t("ops.none"),
      secs(e.seconds),w.zoneName(e.zone),e.order,time(e.start),waitReason(e)],
      {wait:e,actor:e.id,blocker:/^(P|FL)\d+$/.test(blocker) ? blocker : null,order:e.order});
  });
}
function workers(w) {
  const sim = w.sim;
  return w.timeline.getAgents().filter(a=>a.visible !== false || a.active).map(a=>{
    const picker = w.picking.pickers.find(p=>p.agentId===a.id);
    const f = sim.forklifts.find(f=>f.id===a.id);
    const station = sim.packStations.find(s=>s.id===a.id);
    const stop = picker?.active ? picker.orderedStops[picker.stopCursor] : null;
    const work = station && packerWork(sim,station);
    const order = stop?.orderId ?? work?.order;
    const loc = stop?.loc?.id || f?.tasks?.[0]?.target?.loc?.id || f?.pallet?.targetLoc?.id;
    const blocked = a.isBlocked || f?.isBlocked;
    const reason = blocked ? a.blockedReason || f?.blockedReason || t("ops.cause.unknown") : "";
    const blocker = blocked ? w.timeline.log.current.get(a.id)?.blockedBy : null;
    const state = a.dock ? a.statusText.split(" · ")[0] : blocked ? t("state.worker.traffic") : work ? work.state : !a.active ? t("state.worker.idle") : phase[picker?.phase] || t("state.worker.working");
    return row(a.id,[a.id,a.dock ? t("kind.dock") : kinds[a.kind] || t("kind.shuttle"),state,picker?.active ? picker.waveId : null,order,loc,
      a.dock ? a.statusText.split(" · ").slice(1).join(" · ") : waitLabel(reason) || (work ? work.detail : picker?.active ? tableNote(sim,sim.pickers.find(p=>p.id===a.id)) || t("ops.stops", { stopCursor: picker.stopCursor, length: picker.orderedStops.length }) : f ? Math.round(f.batteryPct)+"%" : "")],
      {actor:a.id,order,loc,blocker,summary:a.statusText});
  });
}
function orders(w) {
  const list=[];
  for (const so of w.sim.wms.salesOrders.values()) {
    list.push(row(so.id,[so.id,so.waveId,stateOf(so.status),so.orderedQty,so.pickedQty,so.shortQty,
      so.packedQty,time(so.releasedAt),time(so.shippedAt)],{so},so.lines.map(l=>l.skuKey).join(" ")));
  }
  return list.reverse();
}
function inventory(w) {
  const sim=w.sim, list=[];
  for(const [id,cells] of sim.trueInventory.locations) {
    let physical=0, system=0, reserved=0, diff=0;
    for(const cell of cells) {
      const recorded=sim.wms.getSystemQty(cell);
      physical+=cell.qty;
      system+=recorded;
      reserved+=sim.reserved.get(cell)||0;
      if(recorded!==cell.qty) diff++;
    }
    list.push(row(id,[id,cells[0]?.loc.level,diff?t("state.stock.mismatch"):t("state.stock.match"),physical,system,reserved,diff],{loc:id},
      cells.map(c=>c.key).join(" ")));
  }
  return list;
}
function refills(w) {
  const list=[];
  const add = (task,actor) => list.push(row(task.key,[task.key,actor||"—",actor?t("state.refill.active"):t("state.refill.queued"),task.source.loc.id,
    task.target.loc.id,task.source.qty,task.target.qty],{actor,loc:task.target.loc.id,from:task.source.loc.id}));
  for(const f of w.sim.forklifts) if(f.service==="replenish") for(const task of f.tasks) add(task,f.id);
  for(const task of w.sim.replenishQueue) add(task,null);
  return list;
}
function events(w) {
  return w.sim.bus.recentEvents(350).reverse().map(e=>row(e.id,
    [time(e.simTime),e.actorId,e.layer,e.type,e.entityId,shown(e.detail)],{event:e,summary:shown(e.detail)}));
}
function jobs(w) {
  const list=[];
  for(const t of w.sim.wms.pickTasks.values()) {
    const actor = w.sim.wms.pickBatches.get(t.batchId)?.actorId;
    list.push(row(t.id,[t.id,t.soId,stateOf(t.status),actor,t.locId,t.skuKey,t.qtyRequired,t.qtyPicked],
      {actor,loc:t.locId,order:t.soId}));
  }
  return list.reverse();
}
const found = {found:t("state.finding.candidate"),clear:t("state.finding.below"),insufficient:t("state.finding.nodata")};
function findings(w) {
  const tl = w.timeline, {sim} = w, view = explore(sim,tl.log,tl.findings.minutes);
  const repeat = currentRepeat(w);
  return [...view.findings,...staffing(repeat)].map(f=>{
    const n = f.id !== "staffing" && agreement(repeat,f.id,f.subject,sim.pickerCount);
    return row(f.key,[definitions[f.id].name,f.subject,found[f.status],f.value,f.numerator+" / "+f.denominator,
      f.id === "staffing" ? (repeat ? t("ops.find.runs", { count: repeat.spec.seeds.length }) : t("ops.find.needrepeat")) :
        n ? t("ops.find.agree", { runs: n.runs, over: n.over, same: n.same }) : t("ops.find.unchecked")],{finding:f,view},definitions[f.id].threshold);
  });
}
// Repeated runs only speak for the settings they were run with.
export function currentRepeat(w) {
  const {repeat} = w.timeline.findings;
  return repeat && sameSetting(repeat.initial,initialOf(w.sim,w.meta.strategy)) ? repeat : null;
}
export const views = {
  workers:{name:t("ops.view.workers"),columns:[t("ops.col.workerId"),t("ops.col.kind"),t("mon.state"),t("ops.col.wave"),t("ops.col.orderNo"),t("ops.col.target"),t("ops.col.progress")],rows:workers},
  waits:{name:t("ops.view.waits"),columns:[t("ops.col.waiter"),t("ops.col.kind"),t("mon.state"),t("ops.col.blocker"),t("ops.col.waited"),t("ops.col.zone"),t("ops.col.nextOrder"),t("ops.col.start"),t("ops.col.reason")],rows:waits},
  orders:{totals:[3,4,5,6],name:t("ops.view.orders"),columns:[t("ops.col.orderNo"),t("ops.col.wave"),t("mon.state"),t("ops.col.received"),t("ops.col.picked"),t("ops.col.short"),t("ops.col.packed"),t("ops.col.released"),t("ops.col.shipped")],rows:orders},
  tasks:{totals:[6,7],name:t("ops.view.tasks"),columns:[t("ops.col.taskNo"),t("ops.col.orderNo"),t("mon.state"),t("ops.col.assigned"),t("ops.col.loc"),"SKU",t("ops.col.ordered"),t("ops.col.picked")],rows:jobs},
  stock:{totals:[3,4,5,6],name:t("ops.view.stock"),columns:[t("ops.col.loc"),t("ops.col.level"),t("mon.state"),t("ops.col.real"),t("ops.col.wms"),t("ws.cells.reserved"),t("ops.col.mismatches")],rows:inventory},
  refill:{name:t("ops.view.refill"),columns:["SKU",t("ops.col.assigned"),t("mon.state"),t("mon.from"),t("ops.col.mainTo"),t("ops.col.fromStock"),t("ops.col.toStock")],rows:refills},
  findings:{name:t("ops.view.findings"),columns:[t("ops.col.check"),t("ops.col.subject"),t("mon.state"),t("ops.col.value"),t("ops.col.ratio"),t("ops.col.otherRuns")],rows:findings},
  log:{name:t("ws.events"),columns:[t("ops.col.elapsed"),t("ops.col.assigned"),t("mon.layer.col"),t("ops.col.event"),t("ops.col.subjectId"),t("ops.col.what")],rows:events}
};

function waitTotals(w) {
  const {log} = w.timeline, rows=[];
  for(const [name,map,label] of [[t("ops.by.zone"),log.by.zone,w.zoneName],[t("ops.col.blocker"),log.by.blocker,k=>k || t("ops.none")],[t("ops.col.waiter"),log.by.actor,k=>k]])
    for(const [key,r] of [...map].sort((a,b)=>b[1].seconds-a[1].seconds).slice(0,5))
      rows.push({values:[name,label(key),secs(r.seconds),(r.seconds/log.total*100).toFixed(1)+"%",r.count]});
  return rows;
}
const mark = {done:t("ops.mark.done"),now:t("ops.mark.now"),wait:t("ops.mark.wait"),missing:t("ops.mark.missing"),none:t("ops.mark.none")};

export function detailRows(view,record,w,history) {
  const d=record.detail, {sim}=w;
  if(view==="waits") {
    const e=d.wait, {log}=w.timeline;
    const picker=e.open && sim.pickers.find(p=>p.id===e.id);
    const trip=picker ? new Set(picker.orderedStops.slice(picker.stopCursor).map(s=>s.orderId)).size : 0;
    return {heading:e.open ? traceText(w,e.id)+(trip ? t("ops.waits.left", { count: trip }) : "") :
      t("ops.waits.byBlocker", { list: Object.entries(e.blockers).map(([k,v])=>(k || t("ops.none"))+" "+secs(v)).join(", ") }),
      note:t("ops.waits.note", { total: secs(log.total) }),
      more:t("ops.waits.more", { from: time(log.startTick*.25), to: time(log.time), dropped: log.dropped ? t("ops.waits.dropped", { count: log.dropped }) : "", missed: log.missed ? t("ops.waits.missed") : "" }),
      columns:[t("ops.col.totalBy"),t("ops.col.top5"),t("ops.col.cumWait"),t("ops.col.share"),t("ops.col.count")],rows:waitTotals(w)};
  }
  if(view==="findings") {
    const {finding:f,view:{window,missing}}=d, def=definitions[f.id];
    return {heading:def.name+" · "+f.subject+" · "+found[f.status]+" · "+f.value,
      note:f.status==="insufficient" ? t("ops.find.nodata") : f.status==="found" ?
        t("ops.find.found", { threshold: def.threshold }) : t("ops.find.clear", { threshold: def.threshold }),
      more:[t("ops.find.calc", { numName: def.numerator, num: f.numerator, denName: def.denominator, den: f.denominator }),
        f.id==="staffing" ? t("ops.find.obs.repeat") :
          t("ops.find.obs", { from: time(window.from), to: time(window.to), minutes: Math.round(window.seconds/60), note: missing.length ? t("ops.find.obs.note", { missing: missing.join(", ") }) : "" }),
        ...(f.counter.length ? [t("ops.find.counter", { list: f.counter.join(" / ") })] : [])].join("\n"),
      columns:f.evidence.length ? [t("ops.col.time"),t("ops.col.evidence"),t("ops.col.order"),t("ops.col.assigned"),t("ops.col.loc")] : null,
      rows:f.evidence.map(e=>({values:[time(e.time),e.text,e.order,e.actor,e.loc],time:e.time,actor:e.actor,loc:e.loc,
        target:e.actor ? {actor:e.actor} : e.order ? {order:e.order} : null}))};
  }
  if(view==="orders" && history) {
    const view=orderTimeline(sim,d.so.id,w.timeline.log);
    return {heading:view.steps.map(s=>s.name+" "+(s.time==null ? mark[s.state] : time(s.time))).join("  →  "),
      note:t("ops.order.note", { unreleased: view.unreleased ? t("ops.order.unreleased", { count: view.unreleased }) : "", missed: w.timeline.log.missed ? t("ops.order.missed") : "" }),
      columns:[t("ops.col.time"),t("ops.col.stage"),t("mon.state"),t("ops.col.assigned"),t("ops.col.loc"),t("ops.col.details"),t("ops.col.ref")],
      rows:view.rows.map(r=>({state:r.state,time:r.time,loc:r.loc,actor:r.actor,
        values:[time(r.time),r.stage,mark[r.state],r.actor,r.loc,r.text+(r.arrived!=null && r.arrived!==r.time ? t("ops.arrived", { time: time(r.arrived) }) : ""),
          r.ref+(r.event ? t("ops.event", { event: r.event }) : "")]}))};
  }
  if(view==="orders") {
    const so=d.so, bo=sim.wms.backorders.get(so.id+"-BO");
    const trace = orderTrace(sim,so.id), pairOf = new Map(trace.pairs.map(p=>[p.taskId,p]));
    const rows = so.lines.map(line=>{
      const task = sim.wms.pickTasks.get(line.taskId);
      const actor = task && sim.wms.pickBatches.get(task.batchId)?.actorId;
      const p = pairOf.get(line.taskId);
      return {values:[line.skuKey,task?.id,task?stateOf(task.status):t("ops.short.before"),actor,task?.locId,line.qtyPicked,line.qtyShort,
        p && p.id+(p.record.wrongSku ? " ("+p.sku+")" : ""),p && p.picker+" · "+p.tote,p?.carton,p && [p.place,p.container].filter(Boolean).join(" · "),p && recordText[p.record.state]],
        loc:task?.locId,actor,drift:Boolean(p) && (p.record.wrongSku || p.record.state === "short" || p.record.state === "phantom")};
    });
    return {heading:t("ops.order.head", { id: so.id, released: time(so.releasedAt), picked: time(so.pickedAt), packed: time(so.packedAt), shipped: time(so.shippedAt), backorder: bo ? t("ops.order.backorder", { id: bo.id, state: stateOf(bo.status), qty: bo.qty }):"" }),
      note:t("ops.order.delivery", { destination: destinationText(trace.destination), counts: countText(trace), notes: trace.detailed ? "\n"+noteText(trace) : "" }),
      more:t("ops.order.more"),
      columns:["SKU",t("ops.col.taskNo"),t("ops.col.process"),t("ops.col.assigned"),t("ops.col.pickLoc"),t("ops.col.wmsPick"),t("ops.col.wmsShort"),t("ops.col.realCarton"),t("ops.col.pickerTote"),t("ops.col.packCarton"),t("ops.col.now"),t("ops.col.wmsRecord")],rows};
  }
  if(view==="stock") return {heading:t("ops.stock.head", { loc: d.loc }),
    columns:["SKU",t("ops.col.real"),t("ops.col.wms"),t("ws.cells.reserved"),t("ws.cells.replen")],rows:locationRows(sim,d.loc).map(r=>({
      values:[r.key,r.physical,r.system,r.reserved,r.refill],drift:r.physical!==r.system
    }))};
  return {heading:d.summary || record.values.map((v,i)=>views[view].columns[i]+" "+(v??"—")).join("  ·  ")};
}
