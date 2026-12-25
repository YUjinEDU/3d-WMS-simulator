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
console.log("Two-stop replenishment passed: empty ascent, loaded descent, low transport, stock ledger and exact replay");
