// @ts-check
"use strict";
const {t} = require("../words");
const {Recording, playTo, validate} = require("./recording");
const {FIXED_DT} = require("../sim/WarehouseSim");
const {range} = require("./scenario");
const {RULES} = require("../sim/planning/workRules");
const {RunLog} = require("./runLog");
const {unitLedger} = require("../sim/unitLedger");

const OUTCOME = ["status","pickedQty","shortQty"];
// Same start and same end tick: list the orders whose recorded result differs. Says nothing about the cause.
function orderDifferences(a, b, limit = 50) {
  const rows = [];
  const brief = so => so ? Object.fromEntries(OUTCOME.map(k=>[k,so[k]])) : null;
  for (const id of new Set([...a.keys(),...b.keys()])) {
    const x = brief(a.get(id)), y = brief(b.get(id));
    if (!x || !y || OUTCOME.some(k=>x[k] !== y[k])) rows.push({id,a:x,b:y});
  }
  return {total:rows.length, compared:new Set([...a.keys(),...b.keys()]).size, rows:rows.slice(0,limit)};
}

// Reconstruct both arms independently. No scene references or renderer callbacks.
function compareFrom(input, version, change, minutes, create, progress=(/** @type {number} */ _p)=>{}) {
  const source=validate(input,version);
  if (![5,15,30,60].includes(minutes)) throw Error(t("cmp.err.minutes"));
  const rule=change?.key==="facePolicy" || Object.hasOwn(RULES,change?.key);
  if (!rule && !["pickers","packers","disrupt"].includes(change?.key)) throw Error(t("cmp.err.nochange"));
  const duration=minutes*60/FIXED_DT;
  range(t("cmp.range.end"),source.endTick+duration,0,7*86400/FIXED_DT);
  function arm(alternative) {
    const sim=create(source.initial);
    const replay=playTo(sim,source);
    if (!replay.matched) throw Error(t("cmp.err.mismatch"));
    const recording=new Recording(sim,source.initial.strategy);
    recording.initial=source.initial;
    recording.commands=replay.commands;
    recording.background=replay.background;
    if (sim.stepping) recording.issue(sim,"continuous");
    if (recording.background) recording.issue(sim,"foreground");
    const before=change.key==="pickers" ? sim.pickerCount : change.key==="packers" ?
      sim.packStationCount : change.key==="disrupt" ? null : sim.config[change.key] ?? "original";
    if (before===change.value) throw Error(t("cmp.err.same"));
    if (alternative) {
      if (rule) recording.issue(sim,"settings",{[change.key]:change.value});
      else recording.issue(sim,change.key,change.value);
    }
    const k=sim.trueInventory.kpi, m=sim.wms.metrics;
    const start={picked:k.picked,short:k.short,packed:m.ordersPacked,shipped:m.ordersShipped,wait:sim.timeSplit.wait};
    const diff=()=>({picked:k.picked-start.picked,short:k.short-start.short,packed:m.ordersPacked-start.packed,
      shipped:m.ordersShipped-start.shipped,wait:+(sim.timeSplit.wait-start.wait).toFixed(2)});
    const series=[], log=new RunLog(sim);
    for(let i=1;i<=duration;i++) {
      sim.step(FIXED_DT);
      log.observe(sim);
      if (i%(60/FIXED_DT)===0) {
        series.push(diff());
        progress((Number(alternative)+i/duration)/2);
      }
    }
    const file=validate(recording.file(sim,version),version);
    const waits=[...log.ended,...log.current.values()].filter(w=>w.id[0]==="P")
      .sort((x,y)=>y.seconds-x.seconds || x.start-y.start).slice(0,3);
    return {arm:{value:alternative ? change.value : before,summary:diff(),series,waits,file,ruleUse:sim.ruleUse?.[change.key],closure:unitLedger(sim,{ages:false}).closure,
      disruptions:(sim.disruptions?.list || []).map(e=>({id:e.id,kind:e.kind,target:e.target,state:e.state,affected:e.affected,
        start:e.startedAt,end:e.endedAt,recovered:e.recoveredAt,backlog:e.state==="recovering" ? sim.disruptionBacklog(e) : 0}))},orders:sim.wms.salesOrders};
  }
  const a=arm(false), b=arm(true);
  return {a:a.arm,b:b.arm,orders:orderDifferences(a.orders,b.orders),minutes,key:change.key,start:source.endTick,end:a.arm.file.endTick};
}
module.exports={compareFrom,orderDifferences};
