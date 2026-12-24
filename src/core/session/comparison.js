"use strict";
const {Recording, playTo, validate} = require("./recording");
const {FIXED_DT} = require("../sim/WarehouseSim");
const {range} = require("./scenario");

// Reconstruct both arms independently. No scene references or renderer callbacks.
function compareFrom(input, version, change, minutes, create, progress=()=>{}) {
  const source=validate(input,version);
  if (![5,15,30,60].includes(minutes)) throw Error("지원하지 않는 비교 시간");
  if (!["pickers","packers","facePolicy"].includes(change?.key)) throw Error("변경할 조건을 선택하세요.");
  const duration=minutes*60/FIXED_DT;
  range("종료 tick",source.endTick+duration,0,7*86400/FIXED_DT);
  function arm(alternative) {
    const sim=create(source.initial);
    const replay=playTo(sim,source);
    if (!replay.matched) throw Error("현재 시점의 재현 결과가 달라 비교를 중단했습니다.");
    const recording=new Recording(sim,source.initial.strategy);
    recording.initial=source.initial;
    recording.commands=replay.commands;
    recording.background=replay.background;
    if (sim.stepping) recording.issue(sim,"continuous");
    if (recording.background) recording.issue(sim,"foreground");
    const before=change.key==="pickers" ? sim.pickerCount : change.key==="packers" ?
      sim.packStationCount : sim.config.facePolicy ?? "original";
    if (before===change.value) throw Error("현재와 다른 조건을 선택하세요.");
    if (alternative) {
      if (change.key==="facePolicy") recording.issue(sim,"settings",{facePolicy:change.value});
      else recording.issue(sim,change.key,change.value);
    }
    const k=sim.trueInventory.kpi, m=sim.wms.metrics;
    const start={picked:k.picked,short:k.short,packed:m.ordersPacked,shipped:m.ordersShipped,wait:sim.timeSplit.wait};
    const diff=()=>({picked:k.picked-start.picked,short:k.short-start.short,packed:m.ordersPacked-start.packed,
      shipped:m.ordersShipped-start.shipped,wait:+(sim.timeSplit.wait-start.wait).toFixed(2)});
    const series=[], streaks=new Map();
    let longest=null;
    for(let i=1;i<=duration;i++) {
      sim.step(FIXED_DT);
      for (const p of sim.pickers) {
        if(!p.active || !p.isBlocked) {streaks.delete(p.id);continue;}
        const seconds=(streaks.get(p.id)||0)+FIXED_DT;
        streaks.set(p.id,seconds);
        if (!longest || seconds>longest.seconds) longest={seconds,id:p.id,tick:sim.tickCount};
      }
      if (i%(60/FIXED_DT)===0) {
        series.push(diff());
        progress((Number(alternative)+i/duration)/2);
      }
    }
    const file=validate(recording.file(sim,version),version);
    return {value:alternative ? change.value : before,summary:diff(),series,longest,file};
  }
  const a=arm(false), b=arm(true);
  return {a,b,minutes,key:change.key,start:source.endTick};
}
module.exports={compareFrom};
