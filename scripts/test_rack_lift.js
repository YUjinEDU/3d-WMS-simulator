"use strict";
const assert = require("node:assert/strict");
const {create,reproduce} = require("./session");
const {FIXED_DT,unitLedger} = require("../src/core/sim");
const {Recording} = require("../src/core/session/recording");
const version = require("./model_version");

const sim=create({strategy:"RANDOM",pickers:6,packers:4,forklifts:2,seed:9173,stockSeed:9173,
  rngMode:"isolated",dispatchPolicy:"shipped",freezePlan:false,fifoBatch:false,settings:{liftRule:"two-stop"}});
const tape=new Recording(sim,"RANDOM");
assert.throws(()=>tape.issue(sim,"settings",{liftRule:"original"}),/지게차/);
const visits=new Set();
let loaded=0, delivered=0;
for (let tick=0;tick<7200;tick++) {
  const before=sim.forklifts.map(f=>{
    const task=f.tasks[0];
    return task && {task,cargo:f.rackCargo,source:task.source.qty,target:task.target.qty};
  });
  sim.step(FIXED_DT);
  sim.forklifts.forEach((fl,i)=>{
    const b=before[i], r=fl.rackVisit;
    if(fl.rackCargo && fl.phase==="to_drop") {
      assert.equal(fl.liftY,.25);
      visits.add("travel");
    }
    if(!r) return;
    assert.equal(fl.phase,"lift");
    if(r.pickup && !fl.rackCargo && fl.liftY>2) visits.add("empty ascent");
    if(r.pickup && fl.rackCargo && fl.liftY<r.height) visits.add("loaded descent");
    if(!b?.cargo && fl.rackCargo) {
      assert(r.pickup && r.level>=3);
      assert.equal(fl.liftY,r.height);
      assert.equal(b.source-b.task.source.qty,fl.rackCargo.pairs);
      assert.equal(fl.rackCargo.key,b.task.target.key);
      loaded+=fl.rackCargo.pairs;
    }
    if(b?.cargo && !fl.rackCargo) {
      assert(!r.pickup && r.level<=2);
      assert.equal(fl.liftY,r.height);
      assert.equal(b.task.target.qty-b.target,b.cargo.pairs);
      delivered+=b.cargo.pairs;
    }
  });
  if(loaded!==delivered || tick%100===0) {
    const ledger=unitLedger(sim);
    assert.equal(ledger.stages.forkliftCases,loaded-delivered);
    assert.equal(ledger.closure,0);
  }
}
assert.equal(visits.size,3);
assert(delivered>0);
assert.equal(sim.trueInventory.kpi.replenishedPairs,delivered);
assert(reproduce(tape.file(sim,version)).matched);

// The reserve bays that bridge the central corridor: a truck there stands along the aisle and reaches into the one beside
// it. Sent there while the other truck worked in that aisle, it stood on the only way out and both waited for ever.
{
  const {aislesAt} = require("../src/core/sim/movement/forkliftTraffic");
  const s=create({strategy:"RANDOM",pickers:8,packers:4,forklifts:2,seed:11,stockSeed:11,rngMode:"isolated",dispatchPolicy:"shipped",
    freezePlan:false,fifoBatch:false,settings:{liftRule:"two-stop",packFlow:"handled"}});
  const sent=new Map();
  let bridges=0;
  while(s.simTime<6600) {
    s.step(FIXED_DT);
    for(const fl of s.forklifts) {
      const task=fl.phase==="to_pickup" && fl.service==="replenish" ? fl.tasks[0] : null;
      if(sent.get(fl.id)===task) continue;
      sent.set(fl.id,task);
      if(!task) continue;
      const {sx,aisleY}=task.source.loc, z=s.T.z(aisleY);
      if(s.traffic.classify(sx,z).aisleId) continue;
      bridges++;
      const needs=[0,Math.PI].flatMap(h=>[...aislesAt(s.traffic,sx,z,h)]);
      assert(needs.length);
      for(const o of s.forklifts) if(o!==fl) assert(!needs.some(a=>o.lockedAisles.has(a) || (o.active && o.aisleId===a)),
        fl.id+" sent to "+task.source.loc.id+" at "+s.simTime+" while "+o.id+" works in "+needs);
    }
  }
  assert(bridges>0,"no truck went to a bridging bay: the check saw nothing");
  assert(s.traffic.maxBackoffStreak<=3,"trucks backed off "+s.traffic.maxBackoffStreak+" times in a row");
}
console.log("Two-stop replenishment passed: empty ascent, loaded descent, low transport, stock ledger and exact replay");
