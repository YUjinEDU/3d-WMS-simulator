"use strict";
// Every registered work rule: answers with an order from its rows alone, cannot break the run, changes the decision it names.
const assert = require("node:assert/strict");
const {create, reproduce} = require("./session");
const {Recording} = require("../src/core/session/recording");
const {RULES} = require("../src/core/sim/planning/workRules");
const {FIXED_DT, unitLedger} = require("../src/core/sim");
const version = require("./model_version");
const initial = {strategy:"RANDOM",pickers:6,packers:2,forklifts:2,seed:9173,stockSeed:9173,
  rngMode:"isolated",dispatchPolicy:"shipped",freezePlan:false,fifoBatch:false,settings:{}};

// What each rule promises, checked on every set of rows it is asked about in a real run.
const promise = {
  batchRule:rows=>rows.every((r,i)=>!i || rows[i-1].side < r.side || rows[i-1].side === r.side && rows[i-1].firstRow+rows[i-1].lastRow <= r.firstRow+r.lastRow),
  assignRule:rows=>rows.every((r,i)=>!i || rows[i-1].confirmedLines <= r.confirmedLines),
  refillRule:rows=>rows.every((r,i)=>!i || rows[i-1].shortPairs >= r.shortPairs),
  packRule:rows=>rows.every((r,i)=>!i || rows[i-1].dueAt <= r.dueAt),
  countRule:rows=>rows.every((r,i)=>!i || rows[i-1].openLines >= r.openLines)
};
// An ordinary run rarely leaves these decisions more than one candidate, so a disturbance builds up the queue first.
const out = (kind,target,end = 45) => ({kind,target,start:20*240,end:end*240});
const setup = {
  batchRule:{},
  assignRule:{byHand:true}, // with automatic release a free picker is sent out at once
  refillRule:{initial:{strategy:"CLASS-BASED",seed:11,stockSeed:11,pickers:8},events:[out("forklift","FL1",80),out("forklift","FL2",80)],minutes:110},
  packRule:{initial:{pickers:8},events:[out("station","PK1"),out("station","PK2")]},
  countRule:{initial:{pickers:8},events:[{kind:"wms",start:20*240,end:45*240}],patch:{unrecordedMoveProb:.1},minutes:90}
};
function run(key, settings) {
  const {byHand, patch, events = [], minutes = 60, initial:change} = setup[key];
  const start = {...initial,...change,settings}, sim = create(start), tape = new Recording(sim,start.strategy);
  if (patch) tape.issue(sim,"settings",patch);
  for (const e of events) tape.issue(sim,"disrupt",e);
  if (byHand) tape.issue(sim,"settings",{autoRelease:false});
  for (let i = 0; i < minutes*60/FIXED_DT; i++) {
    if (byHand && i%2400 === 0) tape.issue(sim,"release");
    tape.advance(sim,FIXED_DT,false);
    if (i%200 === 0) assert.equal(unitLedger(sim,{ages:false}).closure,0);
  }
  return {sim,file:JSON.parse(JSON.stringify(tape.file(sim,version)))};
}
assert.deepEqual(Object.keys(promise),Object.keys(RULES));
const only = process.argv[2];
for (const [key,options] of Object.entries(RULES)) if (!only || only === key) for (const [name,rule] of Object.entries(options)) {
  if (!rule) { assert.equal(name,"original"); continue; }
  let asked = 0, moved = 0;
  options[name] = rows=>{
    assert.ok(Object.isFrozen(rows) && rows.every(r=>Object.isFrozen(r) && Object.values(r).every(v=>typeof v !== "object" && v === v)));
    const copy = structuredClone(rows), order = rule(rows);
    assert.deepEqual(rule(copy),order,"depends on something other than its rows");
    if (promise[key]) assert.ok(promise[key](order.map(i=>rows[i])),key+" "+name+" broke its promise");
    asked++;
    if (order.some((x,i)=>x !== i)) moved++;
    return order;
  };
  const {sim,file} = run(key,{[key]:name}), base = run(key,{});
  assert.equal(base.sim.ruleUse,undefined);
  options[name] = rule;
  assert.ok(moved > 0,key+" never had a choice to make");
  assert.deepEqual(sim.ruleUse,{[key]:{asked,changed:moved,refused:0}});
  assert.notDeepEqual(file,base.file);
  assert.equal(reproduce(file).matched,true);
  // Wrong answers of every sort leave the built-in result, and are counted.
  let n = 0;
  const bad = [()=>null,()=>[0,0],rows=>rows.map((_,i)=>i+1),()=>{ throw Error("rule"); },rows=>{ rows[0].order = 1; return []; }];
  options[name] = rows=>bad[n++%bad.length](rows);
  const broken = run(key,{[key]:name});
  options[name] = rule;
  assert.deepEqual(broken.file.result,base.file.result);
  assert.equal(broken.sim.ruleUse?.[key].refused || 0,n);
  console.log(key,name,"asked",asked,"reordered",moved,"wrong answers refused",n);
}
assert.throws(()=>create({...initial,settings:{packRule:"nearest"}}));
console.log("Work rule contracts passed");
