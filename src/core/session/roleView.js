// @ts-check
"use strict";
const {t} = require("../words");
const {stateOf, time, phase, waitLabel} = require("./labels");
const {verdict} = require("./scanText");

// What each role can know at this tick, as plain copied text. Allow-listed: every value is named here, so a new
// engine field never appears by itself. Physical stock, unnoticed mis-picks, true positions of others and engine
// waits are left out. This is a research lens on the same tick, not user accounts or access control.
const roles = {
  researcher:t("role.researcher"), picker:t("kind.picker"), operator:t("role.operator"), supervisor:t("role.supervisor")
};
const QUIET = 600; // seconds without a confirmed line before a working picker is listed as an exception

const table = (id, title, columns, rows, note = "") => ({id, title, note, columns, rows});
const row = (values, task = null) => ({values:values.map(v=>v ?? "—"), task});
const count = (list, test) => list.reduce((n,x)=>n+(test(x) ? 1 : 0),0);

function pickerTables(sim, id) {
  const {wms} = sim, p = sim.pickers.find(p=>p.id === id);
  const batch = p.active ? wms.pickBatches.get(p.batchId) : null;
  const onTrip = batch && p.phase !== "to_staging";
  const queued = new Map((wms.delayedConfirms.get(id) || []).map(d=>[d.taskId,d.due === undefined ? t("rv.pick.unsent") : t("rv.pick.unconfirmed")]));
  const list = !onTrip ? [] : p.orderedStops.map((s,i)=>{
    const task = wms.pickTasks.get(p.stopTaskMap.get(i));
    const state = i > p.stopCursor || (i === p.stopCursor && p.phase !== "transfer") ? (i === p.stopCursor ? t("rv.state.next") : t("rv.state.left")) :
      i === p.stopCursor ? t("state.worker.working") : queued.has(task.id) ? queued.get(task.id) : task.status === "SHORT" ? t("rv.state.short") : t("rv.state.confirmed");
    return row([i+1,task.locId,task.skuKey,task.qtyRequired,task.soId,state],task.id);
  });
  const read = onTrip && p.pda && p.pda.reads[p.pda.reads.length-1]; // the terminal's own screen, with scanRule "physical"
  const sent = {"pick.confirmed":t("rv.sent.confirmed"), "pick.short":t("rv.sent.short"), "task.completed":t("rv.sent.done")};
  return [
    table("me",t("rv.me"),[t("rv.col.item"),t("rv.col.content")],[
      row([t("rv.row.worker"),id]), row([t("rv.row.doing"),p.active ? phase[p.phase] : phase[p.phase] || t("state.worker.idle")]),
      row([t("rv.row.batch"),onTrip ? batch.id : null]), row([t("ops.col.wave"),onTrip ? batch.waveId : null]),
      row([t("rv.row.done"),onTrip ? p.stopCursor+" / "+list.length : null]),
      row([t("rv.row.why"),p.active && p.isBlocked ? waitLabel(p.blockedReason) : null]),
      ...(sim.pda ? [row([t("rv.row.scan"),read && time(read.t)+" · "+(read.code || t("scan.read.fail"))+" · "+verdict(read)])] : [])
    ],t("rv.me.note")),
    table("list",t("rv.list"),[t("rv.col.seq"),t("ops.col.loc"),"SKU",t("rv.col.qty"),t("ops.col.order"),t("rv.col.done")],list,t("rv.list.note")),
    table("sent",t("rv.sent"),[t("ops.col.time"),t("rv.col.record"),t("ops.col.subject")],sim.bus.events.filter(e=>e.actorId === id && Object.hasOwn(sent,e.type)).slice(-50).reverse()
      .map(e=>row([time(e.simTime),sent[e.type],e.entityId],e.entityId)),t("rv.sent.note"))
  ];
}

function operatorTables(sim) {
  const {wms} = sim, stock = [], refill = [];
  for (const cells of sim.trueInventory.locations.values()) for (const c of cells) {
    const recorded = wms.getSystemQty(c), held = sim.reserved.get(c) || 0; // the cell object is only a key here
    stock.push(row([c.loc.id,c.key,recorded,held,recorded-held]));
  }
  for (const f of sim.forklifts) if (f.service === "replenish") for (const task of f.tasks) refill.push(row([task.key,task.source.loc.id,task.target.loc.id,t("state.refill.active"),f.id]));
  for (const task of sim.replenishQueue) refill.push(row([task.key,task.source.loc.id,task.target.loc.id,t("state.refill.queued"),null]));
  const last = new Map();
  for (const [task,at] of wms.confirmTimes) {
    const job = wms.pickTasks.get(task), actor = job && wms.pickBatches.get(job.batchId)?.actorId;
    if (actor && !(last.get(actor)?.at > at)) last.set(actor,{at,loc:job.locId});
  }
  const open = [...wms.pickBatches.values()].filter(b=>b.status === "IN_PROGRESS");
  return [
    table("orders",t("ops.view.orders"),[t("ops.col.orderNo"),t("ops.col.wave"),t("mon.state"),t("ops.col.received"),t("ops.col.picked"),t("ops.col.short"),t("ops.col.packed"),t("ops.col.released"),t("ops.col.shipped")],[...wms.salesOrders.values()].reverse()
      .map(o=>row([o.id,o.waveId,stateOf(o.status),o.orderedQty,o.pickedQty,o.shortQty,o.packedQty,time(o.releasedAt),time(o.shippedAt)]))),
    table("tasks",t("ops.view.tasks"),[t("ops.col.taskNo"),t("ops.col.orderNo"),t("mon.state"),t("ops.col.assigned"),t("ops.col.loc"),"SKU",t("ops.col.ordered"),t("ops.col.picked"),t("rv.col.confirmed")],[...wms.pickTasks.values()].reverse()
      .map(t=>row([t.id,t.soId,stateOf(t.status),wms.pickBatches.get(t.batchId)?.actorId,t.locId,t.skuKey,t.qtyRequired,t.qtyPicked,time(wms.confirmTimes.get(t.id))],t.id)),
      t("rv.tasks.note")),
    table("stock",t("rv.stock"),[t("ops.col.loc"),"SKU",t("rv.col.wmsQty"),t("ws.cells.reserved"),t("rv.col.available")],stock,t("rv.stock.note")),
    table("workers",t("rv.workers"),[t("ops.col.assigned"),t("rv.col.batch"),t("rv.col.left"),t("rv.col.lastConfirm"),t("rv.col.lastLoc")],open.map(b=>row([b.actorId,b.id,
      count(b.taskIds,t=>wms.pickTasks.get(t)?.status === "PENDING"),time(last.get(b.actorId)?.at),last.get(b.actorId)?.loc])),t("rv.workers.note")),
    table("refill",t("ops.view.refill"),["SKU",t("mon.from"),t("rv.col.to"),t("mon.state"),t("ops.col.assigned")],refill),
    table("counts",t("rv.counts"),[t("rv.col.countNo"),t("ops.col.loc"),"SKU",t("mon.state"),t("rv.col.system"),t("rv.col.counted"),t("rv.col.diff"),t("rv.col.completed")],[...wms.cycleCounts.values()].reverse().map(c=>{
      const done = c.completedAt != null;
      return row([c.id,c.locId,c.skuKey,done ? t("rv.count.done") : t("state.refill.queued"),c.systemQty,done ? c.countedQty : null,done ? c.variance : null,time(c.completedAt)]);
    }),t("rv.counts.note"))
  ];
}

function supervisorTables(sim) {
  const {wms} = sim, now = sim.simTime, waves = new Map(), staff = new Map();
  const batches = [...wms.pickBatches.values()], tasks = [...wms.pickTasks.values()], orders = [...wms.salesOrders.values()];
  const open = new Map(batches.filter(b=>b.status === "IN_PROGRESS").map(b=>[b.actorId,b]));
  for (const t of tasks) {
    const b = wms.pickBatches.get(t.batchId);
    if (!waves.has(b.waveId)) waves.set(b.waveId,{total:0,done:0,short:0,wait:0});
    if (!staff.has(b.actorId)) staff.set(b.actorId,{done:0,short:0,last:null});
    const w = waves.get(b.waveId), s = staff.get(b.actorId), at = wms.confirmTimes.get(t.id);
    w.total++;
    if (t.status === "PICKED") { w.done++; s.done++; } else if (t.status === "SHORT") { w.short++; s.short++; } else if (t.status === "PENDING") w.wait++;
    if (at != null && !(s.last > at)) s.last = at;
  }
  const exceptions = [];
  for (const b of open.values()) {
    const since = Math.max(b.createdAt,staff.get(b.actorId)?.last ?? 0);
    if (now-since >= QUIET) exceptions.push(row([t("rv.ex.noconfirm"),b.actorId,t("rv.ex.noconfirm.text", { minutes: Math.floor((now-since)/60) }),time(since)]));
  }
  for (const o of orders) if (o.status !== "SHIPPED" && o.status !== "CANCELLED" && now > o.dueAt)
    exceptions.push(row([t("rv.ex.late"),o.id,t("rv.ex.late.text", { state: stateOf(o.status), minutes: Math.floor((now-o.dueAt)/60) }),time(o.dueAt)]));
  for (const b of wms.backorders.values()) if (b.releasedAt == null) exceptions.push(row([t("rv.ex.waitstock"),b.id,t("rv.ex.pairs", { skuKey: b.skuKey, qty: b.qty }),time(b.createdAt)]));
  // Pairs that went missing without a record are not on anyone's list: only holds booked against an order are.
  for (const h of [...sim.holds.exceptionHold.filter(h=>h.orderId),...sim.holds.cancelReturnHold,...sim.holds.receivingHold])
    exceptions.push(row([t("rv.ex.hold"),h.orderId || h.skuKey,t("rv.ex.hold.text", { units: h.units }),time(h.since)]));
  for (const task of tasks) if (task.status === "SHORT") exceptions.push(row([t("rv.ex.short"),task.soId,task.locId+" · "+task.skuKey,null],task.id));
  const state = s => count(orders,o=>o.status === s);
  return [
    table("summary",t("rv.summary"),[t("rv.col.item"),t("rv.col.count")],[row([t("rv.sum.released"),orders.length]),row([t("state.order.open"),state("OPEN")]),row([t("rv.sum.picked"),state("PICKED")]),
      row([t("rv.sum.packed"),state("PACKED")]),row([t("state.order.shipped"),state("SHIPPED")]),row([t("rv.sum.short"),count(orders,o=>o.shortQty > 0)]),
      row([t("rv.sum.count"),count([...wms.cycleCounts.values()],c=>c.status === "PENDING")])],t("rv.summary.note")),
    table("exceptions",t("rv.exceptions"),[t("ops.col.kind"),t("ops.col.subject"),t("ops.col.details"),t("ops.col.time")],exceptions,t("rv.exceptions.note", { minutes: QUIET/60 })),
    table("waves",t("rv.waves"),[t("ops.col.wave"),t("rv.col.lines"),t("rv.col.confirmed"),t("ops.col.short"),t("rv.col.unconfirmed")],[...waves].reverse().map(([id,w])=>row([id,w.total,w.done,w.short,w.wait]))),
    table("staff",t("rv.staff"),[t("ops.col.assigned"),t("rv.col.confirmedLines"),t("rv.col.shortReports"),t("rv.col.lastConfirm"),t("rv.col.batchOpen")],[...staff].sort().map(([id,s])=>row([id,s.done,s.short,time(s.last),open.get(id)?.id])),
      t("rv.staff.note"))
  ];
}

function roleView(sim, role, subject) {
  if (role === "researcher" || !Object.hasOwn(roles,role)) throw Error(t("rv.err.role"));
  if (role === "picker" && !sim.pickers.some(p=>p.id === subject)) throw Error(t("rv.err.picker"));
  const tables = role === "picker" ? pickerTables(sim,subject) : role === "operator" ? operatorTables(sim) : supervisorTables(sim);
  return {role, subject:role === "picker" ? subject : null, time:sim.simTime, tables};
}
module.exports = {roles, roleView};
