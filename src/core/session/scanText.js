// @ts-check
"use strict";
const {t} = require("../words");
// What the terminal of one picker shows at this tick, in words: for the PDA window, the picker's own screen and the
// experiment table. Reads the sim, never changes it. Only what the terminal, the paper list and the WMS's answers tell
// the worker: which box really is in the hand (p.held), that a read is about to fail (pda.fault), physical stock and what
// the others do are left out. With the original scan rule there is no read to show, only the line and its confirmation.
const {time, phase} = require("./labels");

const STEPS = [["approach",t("scan.step.approach")],["held",t("scan.step.held")],["scan",t("scan.step.scan")],["place",t("scan.step.place")]];
const HISTORY = 8; // lines
const refusal = {
  turned:t("scan.why.turned"), shelf:t("scan.why.shelf"), sku:t("scan.why.sku"),
  task:t("scan.why.task"), device:t("scan.why.device"), quantity:t("scan.why.quantity"), reservation:t("scan.why.reservation")
};
const verdict = r => r.result === "ok" ? t("scan.ok") : refusal[r.why];
const sent = {"pick.confirmed":t("scan.sent.confirmed"), "pick.short":t("scan.sent.short"), "task.completed":t("scan.sent.done")};

// [what is being done, tone]. tone: "" | "now" | "good" | "bad"
function doing(p, d, noScan) {
  if (!d) return p.phase === "transfer" ? [t("scan.picking"),"now"] : null;
  const again = d.attempt > 0;
  switch (d.stage) {
    case "approach": return [again ? t("scan.do.again") : t("scan.do.find"),"now"];
    case "held": return [t("scan.do.held"),"now"];
    case "scan": return [again ? t("scan.do.rescan") : t("scan.do.scan"),"now"];
    case "retry": return d.why === "sku" ? [t("scan.do.wrong"),"bad"] : [t("scan.do.fail"),"bad"];
    case "place": return [noScan ? t("scan.do.place") : t("scan.do.placeok"),noScan ? "now" : "good"];
    default: return d.result === "short" ? [t("scan.do.empty"),"bad"] : [t("scan.do.finish"),"good"];
  }
}
// The lines of the trip and how far the WMS has them.
function syncOf(sim, p, batch) {
  const {wms} = sim, late = wms.delayedConfirms.get(p.id) || [], held = late.filter(c=>c.due === undefined).length;
  let last, confirmed = 0;
  for (const id of batch ? batch.taskIds : []) {
    const at = wms.confirmTimes.get(id);
    if (at !== undefined) { confirmed++; if (!(last > at)) last = at; }
  }
  return {held, under:late.length-held, confirmed, last};
}
function history(sim, p) {
  const where = id => { const t = sim.wms.pickTasks.get(id); return t ? t.locId+" · " : ""; };
  const reads = !p.pda ? [] : p.pda.reads.map(r=>({at:r.t, order:0, text:where(r.taskId)+(r.code ? r.code+" · " : "")+verdict(r), tone:r.result === "ok" ? "good" : "bad"}));
  const events = sim.bus.events.filter(e=>e.actorId === p.id && Object.hasOwn(sent,e.type))
    .map(e=>({at:e.simTime, order:1, text:where(e.entityId)+sent[e.type], tone:e.type === "pick.short" ? "bad" : ""}));
  return [...reads,...events].sort((a,b)=>a.at-b.at || a.order-b.order).slice(-HISTORY).map(({at,text,tone})=>({time:time(at),text,tone}));
}

function terminalView(sim, id) {
  const p = sim.pickers.find(p=>p.id === id);
  if (!p) return null;
  const {wms} = sim, batch = p.active ? wms.pickBatches.get(p.batchId) : null, trip = Boolean(batch) && p.phase !== "to_staging";
  const task = trip ? wms.pickTasks.get(p.stopTaskMap.get(p.stopCursor)) : undefined, paper = trip && p.activeChannel === "paper_list";
  const d = task && p.pda && p.phase === "transfer" && p.pda.batchId === p.batchId && p.pda.stopCursor === p.stopCursor ? p.pda : null;
  const noScan = paper || Boolean(d && d.unscanned), sync = syncOf(sim,p,trip ? batch : null), sku = d && d.code && sim.pda.products.get(d.code);
  const [state,tone] = task && doing(p,d,noScan) || [task && p.phase === "travel" ? t("scan.go.next") : !p.active ? t("scan.go.none") : trip && p.phase === "travel" ? t("scan.go.pack") : phase[p.phase] || t("state.worker.idle"),""];
  const at = d ? STEPS.findIndex(([key])=>key === (d.stage === "retry" ? "scan" : d.stage)) : -1, short = d && d.result === "short";
  const rows = !task ? [] : [
    [t("ops.col.order"),task.soId],[t("ops.col.loc"),task.locId],[t("scan.row.product"),task.skuKey],
    ...(sim.pda && !paper ? [[t("scan.row.code"),sim.pda.codes.get(task.skuKey)]] : []),
    [t("scan.row.read"),paper ? t("scan.read.paper") : !sim.pda ? t("scan.read.orig") : d && d.unscanned && d.stage === "place" ? t("scan.read.unscanned") :
      !d || (!d.attempt && !short) ? t("scan.read.not") : short ? t("scan.read.empty") : !d.code ? t("scan.read.fail") : d.code+(sku === task.skuKey ? "" : " · "+(sku || t("scan.read.shelf")))],
    ...(d && d.attempt ? [[t("scan.row.verdict"),verdict(d)+(d.attempt > 1 ? t("scan.try", { attempt: d.attempt }) : "")]] : []),
    [t("scan.row.slot"),t("scan.tote", { label: p.allocator.peekSlotFor(task.soId).tote.label })]
  ];
  return {
    id, device:p.deviceId, mode:paper ? t("scan.mode.paper") : sim.pda ? t("scan.mode.pda") : t("scan.mode.orig"), state, tone, rows,
    steps:!d ? [] : STEPS.map(([key,name],i)=>({name, state:(short && key !== "approach") || (noScan && key === "scan") ? "skipped" : d.stage === "done" || i < at ? "past" : i === at ? "now" : ""})),
    done:trip ? p.stopCursor : 0, total:trip ? p.orderedStops.length : 0,
    sync:[trip && t("scan.sync.confirmed", { confirmed: sync.confirmed }), sync.held && (paper ? t("scan.sync.paper") : t("scan.sync.held"))+sync.held, sync.under && t("scan.sync.under", { under: sync.under }), sync.last !== undefined && t("scan.sync.last", { time: time(sync.last) })].filter(Boolean).join(" · "),
    late:sync.held+sync.under > 0, history:history(sim,p)
  };
}
// Changes whenever the picker comes to the next stage, for playing one stage at a time.
const scanStage = (sim, id) => {
  const d = sim.pickers.find(p=>p.id === id)?.pda;
  return d ? [d.batchId,d.stopCursor,d.stage,d.attempt].join() : "";
};
// One line for a whole run.
const scanLine = s => t("scan.line", { reads: s.reads, refused: s.refused, detail: s.refused ? t("scan.line.why", { turned: s.turned, shelf: s.shelf, sku: s.sku }) : "", shorts: s.shorts, unscanned: s.unscanned+s.paper });
module.exports = {terminalView, scanStage, scanLine, verdict};
