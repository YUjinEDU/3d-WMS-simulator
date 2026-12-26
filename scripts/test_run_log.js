"use strict";
// Wait tracing, wait totals and order timelines: read-only views that must never invent a link or change the run.
const assert = require("node:assert/strict");
const {create} = require("./session");
const {FIXED_DT} = require("../src/core/sim");
const {RunLog, representative} = require("../src/core/session/runLog");
const {orderTimeline} = require("../src/core/session/orderTimeline");
const {orderDifferences} = require("../src/core/session/comparison");
const {congestion, longest, cause, level} = require("../src/core/session/congestion");
const {planView, spread, zoneNames} = require("../src/core/session/floorPlan");
const {playTo, Recording} = require("../src/core/session/recording");
const {stateDigest} = require("./research/sim_clone");
const version = require("./model_version");

const initial = {strategy:"RANDOM",pickers:8,packers:4,forklifts:2,seed:9173,stockSeed:9173,
  rngMode:"isolated",dispatchPolicy:"shipped",freezePlan:false,fifoBatch:false,settings:{}};
const sum = map => [...map.values()].reduce((n,r)=>n+r.seconds,0);
const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-6, a+" != "+b);

// 1. Constructed waits: chain, cycle, no blocker on record, blocker that is not a working actor, leftovers, gaps.
{
  const wait = (blockedBy,blockedFor=.25,reason="queued behind "+blockedBy) => ({blockedBy,blockedFor,reason,kind:"grid"});
  const actor = (id,more={}) => ({id,active:true,isBlocked:false,blockedReason:"",x:0,z:0,...more});
  const fake = () => ({tickCount:0,simTime:0,pickers:["P1","P2","P3","P4","P5"].map(id=>actor(id)),forklifts:[actor("FL1")],
    packStations:[], bus:{seq:0,events:[],messages:[]},
    traffic:{waitState:new Map(),agentQueuedAisle:new Map(),aisleIdAt:()=>null,lcX:-9,ccX:0,rcX:9,corridorAt:x=>Math.abs(x+9)<=1.15?"LC":Math.abs(x)<=1.15?"CC":Math.abs(x-9)<=1.15?"RC":null}});
  const set = (sim,id,ws) => { const a=[...sim.pickers,...sim.forklifts].find(a=>a.id===id);
    a.isBlocked=!!ws; a.blockedReason=ws?.reason||""; if(ws) sim.traffic.waitState.set(id,ws); };
  const tick = (sim,log) => { sim.tickCount++; sim.simTime+=.25; log.observe(sim); };

  const sim=fake(), log=new RunLog(sim);
  set(sim,"P1",wait("P2")); set(sim,"P2",wait("FL1"));
  tick(sim,log);
  assert.deepEqual(log.trace("P1"),{path:["P1","P2","FL1"],end:"free",cycle:[]});
  assert.equal(log.trace("P3").end,"none");
  set(sim,"FL1",wait("P2",.25));
  tick(sim,log);
  assert.deepEqual(log.trace("P1"),{path:["P1","P2","FL1"],end:"cycle",cycle:["P2","FL1"]});
  set(sim,"P3",{blockedBy:null,blockedFor:0,reason:"",kind:"grid"});
  set(sim,"P4",wait("queue")); set(sim,"P5",wait("P9"));
  tick(sim,log);
  assert.equal(log.trace("P3").end,"unrecorded");
  assert.equal(log.trace("P4").end,"unresolved");
  assert.equal(log.trace("P5").end,"unresolved");
  sim.pickers[1].active=false;
  set(sim,"P1",wait("P2")); set(sim,"FL1",null);
  tick(sim,log);
  assert.equal(log.trace("P1").end,"unresolved","an inactive blocker is a dangling record");
  assert.ok(!log.current.has("P2") && log.ended.some(w=>w.id==="P2" && !w.open));

  // A leftover record (counter unchanged, not stopped) is not a wait; a counter that moves is (stepping aside).
  const left=fake(); left.traffic.waitState.set("P1",wait("P2",7));
  const l2=new RunLog(left);
  tick(left,l2); assert.equal(l2.current.size,0);
  left.traffic.waitState.get("P1").blockedFor=7.25;
  tick(left,l2); assert.equal(l2.current.get("P1").stopped,false);

  // The counter restarts at .25 every tick of a motion stop: the wait still runs on.
  const stop=fake(), l3=new RunLog(stop,{maxWaits:2}); set(stop,"P1",wait("P2",.25,"yield to P2"));
  for(let i=0;i<8;i++) tick(stop,l3);
  assert.equal(l3.current.get("P1").seconds,2);
  assert.equal(l3.current.get("P1").start,0);
  // Skipped ticks end the open waits instead of stretching them. History stays bounded, totals do not shrink.
  stop.tickCount+=5; stop.simTime+=1.25; tick(stop,l3);
  assert.equal(l3.current.size,0); assert.ok(l3.missed>0); assert.equal(l3.total,2);
  for(let i=0;i<4;i++){ set(stop,"P1",wait("P2")); tick(stop,l3); set(stop,"P1",null); tick(stop,l3); }
  assert.equal(l3.ended.length,2); assert.equal(l3.dropped,3); near(l3.total,3);
  assert.ok(representative("aisle busy (P1)") && representative("packing queue") && !representative("queued behind P1"));
}

// 2. A real run: the observer changes nothing, counts each worker once, and agrees with the engine's own total.
const watched=create(initial), plain=create(initial);
const tape=new Recording(watched,"RANDOM"), log=new RunLog(watched);
let independent=0;
for(let i=0;i<7200/FIXED_DT;i++) {
  watched.step(FIXED_DT); plain.step(FIXED_DT); log.observe(watched);
  for(const p of watched.pickers) {
    const ws=watched.traffic.waitState.get(p.id);
    if(log.current.has(p.id) && ws.kind!=="motion" && ws.reason!=="packing queue") independent+=FIXED_DT;
  }
  if(i%800===0) for(const id of watched.wms.salesOrders.keys()) orderTimeline(watched,id,log);
}
assert.equal(stateDigest(watched).all,stateDigest(plain).all);
near(sum(log.by.actor),log.total); near(sum(log.by.zone),log.total); near(sum(log.by.blocker),log.total);
near([...log.ended,...log.current.values()].reduce((n,w)=>n+w.seconds,0),log.total);
near(independent,watched.timeSplit.wait);
assert.ok(log.total>1000 && log.missed===0);
const names=zoneNames(watched);
for(const zone of log.by.zone.keys()) assert.doesNotMatch(names(zone),/undefined|^통로 /);

// 2b. The congestion map is the same record: every zone agrees over the whole run, and windows are parts of it.
{
  const all=congestion(watched,log), part=congestion(watched,log,30);
  near(all.total,log.total); assert.equal(all.seconds,watched.simTime);
  for(const r of all.rows) {
    near(r.seconds,log.by.zone.get(r.zone)?.seconds || 0); near(r.picker+r.forklift,r.seconds);
    near(r.causes.reduce((n,c)=>n+c[1],0),r.seconds); near(r.perHour,r.seconds/watched.simTime*60);
    for(const [k] of r.causes) assert.doesNotMatch(k,/\b(P|FL)\d/);
  }
  assert.ok(all.rows.some(r=>r.level) && part.total>0 && part.total<all.total && part.seconds>=1800 && part.seconds<1860);
  const long=longest(log,all.rows[0].zone,0);
  assert.ok(long.every(e=>e.id[0]==="P" && e.seconds>=30));
  assert.equal(cause("aisle queue (P6)"),"aisle queue (피커)");
  assert.deepEqual([0,.9,1,3,6,14.9,15].map(level),[0,0,1,2,3,3,4]);
  // Started in the middle of a run, only the watched time counts.
  const late=new RunLog(watched);
  assert.equal(congestion(watched,late).seconds,0); assert.equal(congestion(watched,late).total,0);
}

// 3. A seek rebuilds the same log.
{
  const again=create(initial), l=new RunLog(again);
  playTo(again,tape.file(watched,version),undefined,s=>l.observe(s));
  assert.deepEqual([...l.current.values()],[...log.current.values()]);
  assert.deepEqual(l.by,log.by);
  assert.deepEqual(congestion(again,l,30),congestion(watched,log,30));
  assert.deepEqual([...l.notes],[...log.notes]);
}

// 4. Timelines use only the order's own keys, and a lost record is not reported as unfinished work.
const orders=[...watched.wms.salesOrders.values()];
const shipped=orders.find(o=>o.status==="SHIPPED"), open=orders.find(o=>o.status==="OPEN" && o.taskIds.some(t=>watched.wms.pickTasks.get(t).status==="PENDING"));
assert.ok(shipped && open);
const cartonOrder=new Map();
for(const m of watched.outbound.manifests) for(const c of m.containers) for(const x of c.cartons) cartonOrder.set(x.id,String(x.orderId));
for(const so of orders) {
  const view=orderTimeline(watched,so.id,log), own=new Set(so.taskIds);
  let last=-1;
  for(const r of view.rows) {
    assert.doesNotMatch(r.text,/undefined|null|NaN/);
    if(/^T-/.test(r.ref)) assert.ok(own.has(r.ref));
    if(/^B-/.test(r.ref)) assert.ok(watched.wms.pickBatches.get(r.ref).orderIds.includes(so.id));
    if(cartonOrder.has(r.ref)) assert.equal(cartonOrder.get(r.ref),so.id);
    if(r.state==="missing" || r.state==="wait" || r.state==="none") assert.equal(r.time,null);
    if(r.time!=null) { assert.ok(r.time>=last && r.time<=watched.simTime); last=r.time; }
  }
  assert.equal(view.rows.filter(r=>/^T-/.test(r.ref)).length,so.taskIds.length);
}
const steps=o=>orderTimeline(watched,o.id,log).steps.map(s=>s.state);
assert.deepEqual(steps(shipped),["done","done","done","done"]);
assert.equal(steps(open).at(-1),"wait");
assert.equal(orderTimeline(watched,"no-such-order",log),null);
const short=[...watched.wms.pickTasks.values()].find(t=>t.status==="SHORT");
assert.ok(short,"the run has a short task");
const shortRow=l=>orderTimeline(watched,short.soId,l).rows.find(r=>r.ref===short.id);
assert.ok(shortRow(log).event && shortRow(log).time>=shortRow(log).arrived);
const events=watched.bus.events; watched.bus.events=[];
assert.equal(shortRow(null).event,null); assert.match(shortRow(null).text,/보관되지 않음/);
watched.bus.events=events;
const time=shipped.shippedAt, manifests=watched.outbound.manifests;
shipped.shippedAt=null; watched.outbound.manifests=[];
const lost=orderTimeline(watched,shipped.id,log);
assert.equal(lost.steps.at(-1).state,"missing");
assert.equal(lost.rows.find(r=>r.stage==="출고").state,"missing");
assert.equal(lost.rows.filter(r=>r.stage==="포장").some(r=>r.state==="wait"),false);
shipped.shippedAt=time; watched.outbound.manifests=manifests;
const bo=[...watched.wms.backorders.values()].find(b=>b.releasedAt!=null);
if(bo) assert.equal(orderTimeline(watched,bo.parentSoId,log).rows.find(r=>r.stage==="부족분 재처리").state,"none");

// 5. A/B order differences compare results, not times.
{
  const so=(status,pickedQty=1)=>({status,pickedQty,shortQty:0,shippedAt:Math.random()});
  const d=orderDifferences(new Map([["1",so("OPEN")],["2",so("PACKED")],["3",so("OPEN")]]),new Map([["1",so("OPEN")],["2",so("SHIPPED")],["4",so("OPEN")]]));
  assert.deepEqual(d.rows.map(r=>r.id),["2","3","4"]); assert.equal(d.compared,4); assert.equal(d.rows[2].a,null);
  const cut=orderDifferences(new Map([["1",so("OPEN")],["2",so("OPEN")]]),new Map(),1);
  assert.deepEqual([cut.total,cut.rows.length],[2,1]);
}

// 6. Floor transform and badge spacing.
const view=planView(watched.bounds,340,360);
near(view.x((watched.bounds.east+watched.bounds.west)/2),170); near(view.z((watched.bounds.north+watched.bounds.south)/2),180);
const badges=spread(Array.from({length:8},(_,i)=>({x:100+i%2*29,y:100+(i>>1)*14})),24,400,400);
for(let i=0;i<8;i++) for(let j=i+1;j<8;j++) assert.ok(Math.hypot(badges[i].x-badges[j].x,badges[i].y-badges[j].y)>=23);
console.log("Wait chains, totals, seek, order timelines, differences and floor transform passed",
  {waits:log.ended.length+log.current.size,seconds:log.total,notes:log.notes.size,orders:orders.length});
