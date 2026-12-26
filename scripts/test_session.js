"use strict";
const assert = require("node:assert/strict");
const {create,reproduce} = require("./session");
const {initialOf, Recording, validate} = require("../src/core/session/recording");
const {metrics} = require("../src/core/session/metrics");
const {FIXED_DT,unitLedger} = require("../src/core/sim");
const {rankByAvailable} = require("../src/core/sim/planning/faceSelection");
const {normalize} = require("../src/core/session/scenario");
const version = require("./model_version");
const initial = {strategy:"RANDOM",pickers:3,packers:4,forklifts:2,seed:0,stockSeed:0,
  rngMode:"isolated",dispatchPolicy:"shipped",freezePlan:false,fifoBatch:false,settings:{}};
for (const bad of [{pickers:0},{packers:1.5},{forklifts:3},{seed:null},{settings:{enabled:"false"}},
  {settings:{foo:1}},{settings:{wrongScanProb:2}},{rngMode:"bad"},{strategy:"xxx"}])
  assert.throws(()=>normalize({...initial,...bad}));
const sim = create(initial);
assert.equal(initialOf(sim,"RANDOM").seed,0);
const tape = new Recording(sim,"RANDOM");
assert.equal(metrics(sim,tape).find(m=>m[0]==="staffed_rate_v1")[2],null);
tape.issue(sim,"settings",{autoRelease:false});
tape.issue(sim,"release");
tape.advance(sim,15,false);
tape.issue(sim,"pickers",5);
tape.issue(sim,"packers",2);
tape.issue(sim,"step");
tape.advance(sim,30,false);
tape.issue(sim,"continuous");
tape.issue(sim,"settings",{autoRelease:true});
tape.advance(sim,30,true);
tape.advance(sim,160,false);
const file = JSON.parse(JSON.stringify(tape.file(sim,version)));
assert.equal(reproduce(file).matched,true);
assert.equal(reproduce(file,0).matched,null);
assert.equal(metrics(sim,tape).find(m=>m[0]==="staffed_rate_v1")[2],+(sim.trueInventory.kpi.picked*3600/(3*15+5*220)).toFixed(2));
const {compareFrom}=require("../src/core/session/comparison");
const snapshot=JSON.stringify(file);
for(const [key,value] of [["pickers",6],["packers",7],["facePolicy","recorded-first"]]) {
  const pair=compareFrom(file,version,{key,value},5,create);
  for (const arm of [pair.a,pair.b]) {
    assert.equal(arm.series.length,5);
    assert.equal(arm.file.endTick,file.endTick+1200);
    assert.equal(arm.summary.picked,arm.file.result.picked-file.result.picked);
    assert.deepEqual(arm.series.at(-1),arm.summary);
    assert.equal(reproduce(arm.file).matched,true);
  }
  assert.equal(JSON.stringify(file),snapshot);
}
assert.throws(()=>compareFrom(file,version,{key:"pickers",value:5},5,create));
assert.throws(()=>compareFrom({...file,result:{...file.result,short:-1}},version,{key:"pickers",value:6},5,create));
assert.throws(()=>validate({...file,model:"other"},version));
// The model hash follows what the simulation loads: in a fresh process, every source file a run brings in is hashed,
// and no screen, text or analysis file is, so changing those keeps saved runs readable.
{
  const code = `const {create} = require("./scripts/session"), v = require("./scripts/model_version"), path = require("path");
    create(${JSON.stringify(initial)}).step(.25);
    const name = f=>path.relative(process.cwd(),f).replaceAll("\\\\","/");
    console.log(JSON.stringify([Object.keys(require.cache).map(name).filter(f=>f.startsWith("src/")).sort(),v.modelFiles().map(name).sort()]))`;
  const [loaded,hashed] = JSON.parse(require("node:child_process").execFileSync(process.execPath,["-e",code],{cwd:require("node:path").join(__dirname,".."),encoding:"utf8"}));
  assert.deepEqual(loaded,hashed);
  assert.deepEqual(hashed.filter(f=>!f.startsWith("src/core/sim/")),["src/core/footwear/TrafficGrid.js","src/core/footwear/inventory.js","src/core/footwear/layout.js",
    "src/core/footwear/routing.js","src/core/session/recording.js","src/core/session/scenario.js"]);
}
assert.throws(()=>validate({...file,data:"other"},version));
assert.throws(()=>validate({...file,commands:[...file.commands,{tick:1,type:"release"}]},version));
assert.throws(()=>validate({...file,commands:[{tick:0,type:"unknown"}]},version));
assert.equal(reproduce({...file,result:{...file.result,actual:-1}}).matched,false);
tape.unsupported = "manual";
assert.throws(()=>tape.file(sim,version));
assert.deepEqual(rankByAvailable([{recorded:3,assigned:2,index:0},{recorded:2,assigned:0,index:1},
  {recorded:3,assigned:1,index:2}]),[1,2,0]);

// Controlled two-location case: decisions see recorded values only. The engine validates physical availability.
const alt = create({...initial,settings:{facePolicy:"recorded-first"}});
const candidates = [...alt.trueInventory.sku.values()].find(g=>g.face.length>=2);
assert.ok(candidates);
const [a,b] = candidates.face;
for (const cell of candidates.face) {
  cell.qty = 0;
  alt.wms.setSystemQty(cell,0);
}
a.qty=1; b.qty=1;
alt.wms.setSystemQty(b,3);
assert.equal(alt.reserveFace(a.key),b);
assert.equal(alt.reserveFace(a.key),a);
assert.equal(alt.reserveFace(a.key),null);
alt.releaseReservation(a);
alt.releaseReservation(b);
b.qty=0;
assert.equal(alt.reserveFace(a.key),a);
assert.equal(alt.reserveFace("not-in-map"),null);
alt.releaseReservation(a);
alt.setRealismConfig({facePolicy:"original"});
b.qty=1;
assert.equal(alt.reserveFace(a.key),a);

const workload=create({...initial,seed:9173,stockSeed:9173,pickers:6,strategy:"CLASS-BASED",settings:{facePolicy:"recorded-first"}});
workload.setRealismConfig({batchCancelProb:.3});
for(let i=0;i<7200/FIXED_DT;i++){
  workload.step(FIXED_DT);
  if(i%40===0) {
    assert.equal(unitLedger(workload,{ages:false}).closure,0);
    for(const [cell,qty] of workload.reserved) assert.ok(qty>0 && qty<=cell.qty);
  }
}
assert.ok(workload.wms.metrics.batchCancels>0);
assert.ok(workload.completedTrips>0 && workload.wms.metrics.ordersShipped>0);
assert.equal(unitLedger(workload,{scanCells:true}).closure,0);
console.log("Session, metrics, WMS ranking, quantity and cancellation checks passed", workload.wms.metrics.batchCancels);
