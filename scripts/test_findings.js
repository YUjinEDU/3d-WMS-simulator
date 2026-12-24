"use strict";
// Each detector on a hand-built log: over the threshold, just under it, too little data. Then a real run, saved and recomputed.
const assert = require("node:assert/strict");
const {create} = require("./session");
const {recompute} = require("./findings");
const {Recording} = require("../src/core/session/recording");
const {RunLog} = require("../src/core/session/runLog");
const {FIXED_DT} = require("../src/core/sim");
const {stateDigest} = require("./research/sim_clone");
const {explore, bundle, repeat, staffing, agreement, sameSetting} = require("../src/core/session/findings");
const {experiment, verdict, MEASURES} = require("../src/core/session/experiment");
const version = require("./model_version");
const initial = {strategy:"RANDOM",pickers:8,packers:4,forklifts:2,seed:21,stockSeed:21,
  rngMode:"isolated",dispatchPolicy:"shipped",freezePlan:false,fifoBatch:false,settings:{}};

const base = create(initial);
function scene({minutes = 60, visits = {}, waits = [], active = {}, lines = {}, idle = 0, wait = 0, both = 0, orders = [], dropped = 0} = {}) {
  const log = {startTick:0, missed:0, long:waits, longDropped:dropped, current:new Map(), exposure:{dropped:0, minutes:Array.from({length:minutes},(_,i)=>i ?
    {from:i*60, seconds:60, visits:{}, active:{}, idle:0, wait:0, both:0, queued:0} : {from:0, seconds:60, visits, active, idle, wait, both, queued:0})}};
  const wms = {salesOrders:new Map(orders.map((so,i)=>[i,{id:String(i),createdAt:10,...so}])), pickTasks:new Map(), pickBatches:new Map(), confirmTimes:new Map(), getSystemQty:()=>0};
  for (const [id,n] of Object.entries(lines)) {
    wms.pickBatches.set(id,{actorId:id});
    for (let i = 0; i < n; i++) { wms.pickTasks.set(id+i,{batchId:id}); wms.confirmTimes.set(id+i,100+i); }
  }
  // zoneNames needs the real layout; everything else is what the case says.
  return [Object.assign(Object.create(base),{simTime:minutes*60, wms, trueInventory:{sku:new Map()}}),log];
}
const [A,B] = new Set(base.locs.map(l=>base.traffic.aisleIdAt(l.sx,base.T.z(l.aisleY))).filter(Boolean));
const w = (id,start,seconds,at = A) => ({id,start,seconds,zones:{[at]:seconds},blockers:{P9:seconds},order:"1"});
const only = (id, spec) => explore(...scene(spec)).findings.filter(f=>f.id === id);
const status = (id, spec) => only(id,spec)[0].status;

const three = [w("P1",100,40),w("P2",200,50),w("P1",300,30)];
let [f] = only("aisle-wait",{visits:{[A]:10,[B]:12},waits:three});
assert.deepEqual([f.status,f.numerator,f.denominator,f.evidence.length],["found",3,10,3]);
assert.match(f.counter[1],/긴 대기가 없던 통로 1곳/);
assert.equal(status("aisle-wait",{visits:{[A]:16},waits:three}),"clear");                              // rare per visit
assert.equal(status("aisle-wait",{visits:{[A]:10},waits:three.map(x=>({...x,id:"P1"}))}),"clear");      // one picker
assert.equal(status("aisle-wait",{visits:{[A]:10},waits:[...three.slice(1),w("P1",100,40,"CC")]}),"clear"); // a corridor is not the aisle
assert.equal(status("aisle-wait",{visits:{[A]:10}}),"clear");

const so = (sku,short) => ({lines:[{skuKey:sku,qtyOrdered:1,qtyShort:short}]});
[f] = only("sku-short",{orders:[so("X",1),so("X",1),so("X",1),so("X",0),so("Y",0),so("Y",0),so("Y",0),so("Y",0)]});
assert.deepEqual([f.status,f.subject,f.numerator,f.denominator],["found","X",3,4]);
assert.match(f.counter[1],/부족이 없던 SKU 1개/);
assert.equal(status("sku-short",{orders:[so("X",1),so("X",1),so("Y",1)]}),"clear");
assert.equal(status("sku-short",{orders:[so("X",1),so("X",1),so("X",1),...Array(4).fill(so("X",0))]}),"clear");

const full = {P1:3600,P2:3600,P3:3600};
[f] = only("workload",{active:full,lines:{P1:30,P2:25,P3:20}});
assert.deepEqual([f.status,f.subject,f.numerator,f.denominator],["found","P1 / P3",30,20]);
assert.equal(status("workload",{active:full,lines:{P1:29,P2:25,P3:20}}),"clear");
assert.equal(status("workload",{active:{P1:3600,P2:3600,P3:1000},lines:{P1:30,P2:25,P3:2}}),"insufficient"); // joined late
assert.equal(status("workload",{active:full,lines:{P1:9,P2:5,P3:1}}),"insufficient");
[f] = only("workload",{active:{P1:3600,P2:3600,P3:2000},lines:{P1:36,P2:36,P3:20}});
assert.match(f.counter[0],/근무 시간 차이/);

[f] = only("idle-pack",{idle:1200,wait:600,both:600});                                                    // unrelated: 1200*600/3600 = 200
assert.deepEqual([f.status,f.numerator,f.denominator],["found",600,3600]);
assert.match(f.counter[1],/보다 김/);
[f] = only("idle-pack",{idle:1800,wait:720,both:400});                                                    // unrelated: 360
assert.equal(f.status,"clear");
assert.match(f.counter[1],/근거가 약함/);
assert.equal(status("idle-pack",{idle:600,wait:600,both:300}),"clear");

const early = explore(...scene({minutes:14,visits:{[A]:10},waits:three}));
assert.ok(early.findings.length === 4 && early.findings.every(x=>x.status === "insufficient"));
assert.match(explore(...scene({waits:three,dropped:7})).missing.join(),/7건은 제외/);

// With disturbances: handed-over lines keep their picker, a stopped station is not an idle one, and the window says so.
{
  const s = create(initial), t = new Recording(s,"RANDOM"), l = new RunLog(s), at = (kind,target)=>({kind,target,start:10*240,end:25*240});
  for (const e of [at("picker","P1"),at("picker","P2"),at("aisle",A),...s.packStations.slice(0,4).map(p=>at("station",p.id))]) t.issue(s,"disrupt",e);
  for (let i = 0; i < 45*60/FIXED_DT; i++) { t.advance(s,FIXED_DT,false); l.observe(s); }
  const {findings, missing} = explore(s,l);
  assert.match(missing.join(),/장애 X1, .*구분하지 않음/);
  assert.equal(l.exposure.minutes.filter(b=>b.from >= 11*60 && b.from < 24*60).reduce((n,b)=>n+b.idle,0),0);
  assert.equal(findings.find(x=>x.id === "workload").evidence.reduce((n,e)=>n+parseInt(e.text),0),[...s.wms.confirmTimes].length);
}

// The staffing question needs repeats, and every seed is judged on its own.
const pair = (gains)=>({spec:{pickers:[4,6],seeds:gains.map((_,i)=>i),minutes:60},runs:gains.flatMap((g,i)=>[4,6].map(n=>({pickers:n,seed:i,picked:n === 4 ? 400 : 400+g,wait:.1,findings:[]})))});
assert.equal(staffing(null)[0].status,"insufficient");
assert.equal(staffing(pair([50,60,40]))[0].status,"found");
assert.equal(staffing(pair([150,160,140]))[0].status,"clear");
assert.equal(staffing(pair([-300,150,150]))[0].status,"clear"); // the mean is low because of one seed

// A real run: exploring changes nothing, windows are bounded, the saved evidence is reproduced from the run alone.
const sim = create(initial), tape = new Recording(sim,"RANDOM"), log = new RunLog(sim);
for (let i = 0; i < 90*60/FIXED_DT; i++) { tape.advance(sim,FIXED_DT,false); log.observe(sim); }
const before = stateDigest(sim), again = repeat(initial,{pickers:[4,6],seeds:[101,102],minutes:30},create,RunLog);
assert.equal(again.runs.length,4);
assert.deepEqual(repeat(initial,{pickers:[6,4],seeds:[101,102],minutes:30},create,RunLog),again);
assert.equal(agreement(again,"workload","P1 / P2",8),null);
assert.equal(agreement(again,"workload","P1 / P2",6).runs,2);
assert.ok(sameSetting(initial,{...initial,pickers:3,seed:1,stockSeed:1}) && !sameSetting(initial,{...initial,packers:3}));
for (const spec of [{pickers:[9],seeds:[1,2],minutes:30},{pickers:[4],seeds:[1],minutes:30},{pickers:[4],seeds:[1,2],minutes:45}]) assert.throws(()=>repeat(initial,spec,create,RunLog));
// Conditions: one more setting varied. The findings speak only about the runs that kept the current setting, the
// table compares seed by seed with the current condition, and an evidence file holding it is recomputed whole.
{
  const spec = {pickers:[4,6],seeds:[101,102],minutes:30,factor:{key:"packers",values:[2,4]}}, own = {...initial,packers:4};
  const wide = repeat(own,spec,create,RunLog), plain = repeat(own,{pickers:[4,6],seeds:[101,102],minutes:30},create,RunLog);
  assert.equal(wide.runs.length,8);
  assert.deepEqual(wide.runs.filter(r=>r.level === 4).map(({level,...r})=>r),plain.runs);
  assert.deepEqual(staffing(wide),staffing(plain));
  assert.equal(agreement(wide,"workload","P1 / P2",6).runs,2);
  const table = experiment(wide);
  assert.deepEqual(table.rows.map(r=>[r.pickers,r.level,r.base]),[[4,2,false],[4,4,true],[6,2,false],[6,4,false]]);
  const other = repeat(own,{...spec,factor:{key:"packers",values:[2]}},create,RunLog);
  assert.equal(staffing(other)[0].status,"insufficient"); // the current number of stations was not tried
  assert.equal(repeat(own,{...spec,pickers:[4],factor:{key:"packRule",values:["original","due-first"]}},create,RunLog).runs.length,4);
  for (const factor of [{key:"seed",values:[1]},{key:"packers",values:[]},{key:"packers",values:[2,2]},{key:"packRule",values:["nearest"]}])
    assert.throws(()=>repeat(own,{...spec,factor},create,RunLog));
  const saved = JSON.parse(JSON.stringify(bundle(tape.file(sim,version),sim,log,0,wide)));
  assert.deepEqual([recompute(saved,{again:true})].map(r=>[r.matched,r.same]),[[true,true]]);
}
// Hand-made runs: a better mean with seeds that disagree stays open, and fewer short lines count as better.
{
  const rows = [[1,100,5],[2,100,5],[3,100,5]].flatMap(([seed,picked,short],i)=>[{pickers:4,seed,picked,short,shipped:1,wait:.1,findings:[]},
    {pickers:6,seed,picked:picked+[50,60,-10][i],short:short-1,shipped:1,wait:.2,findings:[]}]);
  const [base,more] = experiment({initial:{pickers:4,settings:{}},spec:{pickers:[4,6],seeds:[1,2,3]},runs:rows}).rows;
  assert.ok(base.base && base.cells.picked.diff === null);
  assert.deepEqual(MEASURES.map(([k])=>verdict(more.cells[k].diff,3)),["mixed","same","better","worse"]);
  assert.equal(Math.round(more.cells.picked.diff.mean),33);
}
for (const minutes of [0,30]) {
  const saved = JSON.parse(JSON.stringify(bundle(tape.file(sim,version),sim,log,minutes,again)));
  assert.equal(saved.result.window.from,minutes ? 3600 : 0);
  const r = recompute(saved,{again:!minutes});
  assert.deepEqual([r.matched,r.same],[true,true]);
  saved.result.findings[0].numerator++;
  assert.equal(recompute(saved).same,false);
}
assert.deepEqual(stateDigest(sim),before);
const seconds = log.exposure.minutes.reduce((n,b)=>n+b.seconds,0);
assert.equal(seconds,90*60);
assert.ok(log.exposure.minutes.every(b=>b.both <= Math.min(b.idle,b.wait) && Object.values(b.active).every(n=>n <= b.seconds)));
console.log("Findings passed · "+explore(sim,log).findings.map(x=>x.id+" "+x.status+" "+x.value).join(" | "));
