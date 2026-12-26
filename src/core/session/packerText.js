// @ts-check
"use strict";
const {t} = require("../words");
// What the person at a pack station is doing, in Korean. Works for all packing flows (docs/sim/packing-flow.md, packing-line.md).
const {packStepOf} = require("../sim/subsystems/packers");
const step = {box:t("pk.step.box"), fill:t("pk.step.fill"), seal:t("pk.step.seal"), label:t("pk.step.label")};
const doing = {fetch:t("pk.do.fetch"), grab:t("pk.do.grab"), return:t("pk.do.return"), collect:t("pk.do.collect"), load:t("pk.do.load"),
  carry:t("pk.do.carry"), place:t("pk.do.place"), back:t("pk.do.back"), put:t("pk.do.put")};

function packerWork(sim, st) {
  const w = st.packer, job = st.activeJob, cartons = w ? w.load.length : 0;
  const packing = job && (!w || w.phase === "pack");
  const waiting = st.outgoing?.length ? t("pk.cartons.waiting", { prefix: sim.line ? t("pk.wait.line") : t("pk.wait.carry"), count: st.outgoing.length }) : "";
  if (!st.enabled && (!w || w.phase === "idle")) return {state:t("state.worker.idle"), active:false, detail:sim.isOut(st.id) ? t("pk.stopped") : t("pk.off"), order:null};
  if (packing) return {state:w ? step[packStepOf(job).key] : t("pk.packing"), active:true, order:job.orderId,
    detail:t("pk.job", { count: job.count, percent: Math.min(100,Math.round(100*job.elapsed/Math.max(1,job.duration))) })};
  if (!w || w.phase === "idle") return {state:t("state.worker.idle"), active:false, detail:waiting || t("pk.noorder"), order:null};
  if (w.phase === "put" && w.waiting === "line") return {state:t("pk.linewait"), active:true, order:st.outgoing[0]?.orderId ?? null, detail:t("pk.linefull")};
  const to = w.bay ? t("pk.dock", { bay: w.bay }) : w.source >= 0 && w.source !== st.index ? t("pk.shelf", { n: w.source+1 }) : "";
  return {state:doing[w.phase], active:true, order:job?.orderId ?? null,
    detail:[cartons ? t("pk.cartons", { count: cartons }) : job ? t("pk.pairs", { count: job.count }) : "",to].filter(Boolean).join(" · ")};
}

// A picker past its last pick: the table it has reserved, or its place in the line for one.
function tableNote(sim, p) {
  const T = sim.traffic;
  if (!T.packLine || !p.active || p.phase === "to_staging") return "";
  const table = T.tables.get(p.id), place = T.packLine.indexOf(p.id);
  return table !== undefined ? t("pk.reserved", { n: table+1 }) : place >= 0 ? t("pk.queue", { place: place+1 }) : "";
}
// What a dock worker of the flow "line" is doing (docs/sim/packing-line.md).
const dockJob = {build:t("pk.dj.build"), close:t("pk.dj.close"), move:t("pk.dj.move"), load:t("pk.dj.load"), home:t("pk.dj.home"), rest:t("pk.dj.rest")};
function dockWork(sim, w) {
  if (!w.job || w.phase === "idle") return {state:t("state.worker.idle"), active:false, detail:t("pk.nothing")};
  const load = w.rig && w.rig.load, waits = w.stood > 1 && w.blocker ? t("pk.waitpass", { blocker: w.blocker }) : "";
  return {state:dockJob[w.job], active:true, detail:[w.bay ? t("pk.dock", { bay: w.bay }) : w.place >= 0 ? sim.line.places[w.place].id : "",
    load ? t("pk.load", { id: load.id, count: load.cartons.length }) : w.carton ? w.carton.id : "",waits].filter(Boolean).join(" · ")};
}
const truckPhase = {away:t("mv.none"), called:t("pk.truck.called"), in:t("pk.truck.in"), docked:t("pk.truck.docked"), work:t("pk.truck.work"), closing:t("pk.truck.closing"), leaving:t("pk.truck.leaving"), out:t("pk.truck.out")};
module.exports = {packerWork, tableNote, step, dockWork, truckPhase};
