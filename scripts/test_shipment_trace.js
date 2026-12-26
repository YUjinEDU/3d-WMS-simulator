"use strict";
// Every pair keeps its identity from the tote to the departed truck (handled packing flow), and the screen draws
// exactly the pairs, cartons and containers the engine has. docs/sim/shipment-trace-ko.md
//   node scripts/test_shipment_trace.js [case ...]     all cases in parallel, about 5 s
//   node scripts/test_shipment_trace.js --sweep=40      40 other days and staffings
const assert = require("node:assert/strict");
const {fork} = require("node:child_process");
const {create} = require("./session");
const {FIXED_DT, unitLedger} = require("../src/core/sim");
const {cloneSim, stateDigest} = require("./research/sim_clone");
const {orderTrace, containerPlaces, noteText} = require("../src/core/session/shipment");
const {packingView, outboundView, stack, FLOOR} = require("../src/core/session/packingView");
const {CAPACITY, COLUMNS, columnFor, shelfPlace} = require("../src/core/sim/shelfLayout");
const HOUR = 3600/FIXED_DT;

const start = (over = {}, settings = {}) => create({strategy:"RANDOM",pickers:8,packers:4,forklifts:2,seed:31,stockSeed:31,rngMode:"isolated",
  dispatchPolicy:"shipped",freezePlan:false,fifoBatch:false,...over,settings:{packFlow:"handled",...settings}});
const boxesOf = p => p.allocator.totes.flatMap(t=>t.boxes);

// Every physical pair after the trolley, from the engine's own lists.
function pairsIn(sim) {
  const pk = sim.packing, list = [];
  for (const map of [pk.ecomQueues,pk.b2bQueues]) for (const rec of map.values()) {
    assert.equal(rec.pairs.length,rec.count);
    for (const [i,n] of Object.entries(rec.at)) assert.equal(rec.pairs.filter(q=>q.table === Number(i)).length,n,"shelf count");
    assert.ok(rec.pairs.every(q=>q.orderId === rec.orderId && q.table !== null));
    list.push(...rec.pairs);
  }
  for (const {activeJob:job} of sim.packStations) if (job) {
    assert.equal(job.pairs.length,job.count);
    assert.ok(job.pairs.every(q=>q.orderId === job.orderId));
    for (const f of job.from) if (!f.got) assert.ok(job.pairs.filter(q=>q.table === f.table).length >= f.count);
    if (job.from.every(f=>f.got)) assert.ok(job.pairs.every(q=>q.table === null));
    list.push(...job.pairs);
  }
  for (const {container} of containerPlaces(sim)) for (const c of container.cartons) {
    assert.equal(c.pairs.length,c.units,c.id);
    assert.ok(c.pairs.every(q=>q.orderId === c.orderId && q.verifiedAt <= c.packedAt),c.id+" holds only its order's checked pairs");
    list.push(...c.pairs);
  }
  for (const h of sim.holds.exceptionHold) if (h.pairs) { assert.equal(h.pairs.length,h.units); list.push(...h.pairs); }
  return list;
}

// The picture against the ledger: same pairs, same cartons, nothing twice, nothing on top of something else.
function checkView(sim) {
  const v = packingView(sim), L = unitLedger(sim,{ages:false}).stages, ids = [], spots = new Set();
  const units = list => list.reduce((n,c)=>n+c.units,0);
  let shelf = 0, bench = 0, arms = 0;
  for (const s of v.stations) {
    shelf += s.shelf.items.length+s.shelf.over;
    arms += s.arms.length;
    if (s.bench) { bench += s.bench.waiting.length+s.bench.inside.length; assert.equal(s.bench.waiting.length+s.bench.inside.length,s.bench.count); }
    for (const b of s.shelf.items) {
      const at = [b.x,b.y,b.z].map(n=>n.toFixed(3)).join();
      assert.ok(!spots.has(at),"two pairs in one place on a shelf");
      spots.add(at);
    }
    ids.push(...s.shelf.items.map(b=>b.id),...s.arms.map(q=>q.id),...(s.bench ? [...s.bench.waiting,...s.bench.inside].map(q=>q.id) : []));
  }
  assert.equal(shelf+bench+arms,L.packQueue+L.packStations,"pairs drawn at the stations");
  assert.equal(units(v.stations.flatMap(s=>s.outgoing)),L.packedAtStation);
  assert.equal(units(v.stations.flatMap(s=>s.cart)),L.packerCarts);
  assert.equal(units(v.containers.flatMap(c=>c.cartons)),["bayA_openCage","bayA_readyCages","bayB_openPallet","bayB_readyPallets","bayB_shuttle",
    "bayC_overflow","truckA_loaded","truckB_loaded","truckC_loaded",...(sim.line ? ["buildArea","dockLanes","dockMoving"] : [])].reduce((n,k)=>n+L[k],0)-
    (sim.line ? sim.line.workers.reduce((n,w)=>n+(w.carton ? w.carton.units : 0),0) : 0),"pairs drawn in the bays and trucks");
  assert.equal(new Set(ids).size,ids.length);
  assert.equal(new Set(v.containers.map(c=>c.id)).size,v.containers.length);
  // Real footprints. Pallets slide past each other in the trailer without a gap: 5 cm. In the flow "line" they are 1.1 m
  // square (T-11, 1.12 m from one to the next), and FLOOR has the 1.0 x 1.2 m of the other flows: 8 cm.
  const apart = (a,b)=>Math.max(Math.abs(a.x-b.x)-(FLOOR[a.kind][0]+FLOOR[b.kind][0])/2,Math.abs(a.z-b.z)-(FLOOR[a.kind][1]+FLOOR[b.kind][1])/2);
  for (const a of v.containers) for (const b of v.containers) if (a !== b) assert.ok(apart(a,b) > (sim.line ? -.1 : -.05),`${a.id} stands ${(-apart(a,b)).toFixed(2)} m in ${b.id} at ${sim.simTime}`);
  const {bayA, bayB, bayC} = sim.outbound;
  for (const [bay,places] of [[bayA,10],[bayB,26],[bayC,10]]) assert.ok((bay.truck.load?.containers.length || 0) <= places,bay.truck.id+" is overloaded");
  for (const c of [bayB.openPallet,bayB.wrapPallet,...bayB.readyPallets]) assert.ok(!c || c.cartons.length <= 8,c?.id+" holds "+c?.cartons.length+" cartons");
  return v;
}

// One run: what went into each tote is written down there and then, and must arrive unchanged.
function follow(sim, hours, act = ()=>{}) {
  const put = new Map(), seen = {tick:0, unloads:0, partial:0, moves:new Set(), last:new Map(), turn:0};
  const tote = sim.toteBox;
  sim.toteBox = function(p, stop, taskId) {
    const box = tote.call(this,p,stop,taskId);
    put.set(box,{sku:stop.cell.key,orderId:String(stop.orderId),taskId,picker:p.id,pickedAt:this.simTime,cell:stop.cell.loc.id});
    return box;
  };
  const landed = new Map();
  sim.callbacks.onPickerUnloadBox = (p, orderId, q) => {
    const from = [...put].find(([,b])=>b.taskId === q.taskId)?.[1];
    assert.deepEqual([q.sku,q.orderId,q.picker,q.pickedAt,q.loc,String(orderId)],[from.sku,from.orderId,from.picker,from.pickedAt,from.cell,from.orderId]);
    assert.ok(!landed.has(q.id),q.id+" is unloaded twice");
    landed.set(q.id,{...from,tote:q.tote,batchId:q.batchId});
    seen.tick++;
  };
  let most = 0;
  for (let i = 0; i < hours*HOUR; i++) {
    seen.tick = 0;
    const before = sim.pickers.map(p=>p.phase === "unload" ? sim.unloadState(p) : null);
    sim.step(FIXED_DT);
    most = Math.max(most,seen.tick);
    sim.pickers.forEach((p,k)=>{
      const s = sim.unloadState(p);
      if (s && s.index > 0) seen.partial++;
      if (s && before[k] && before[k].box !== s.box) assert.ok(landed.has(before[k].box.unit || "BOX-"+before[k].box.taskId),"the box shown in the hands is the one that lands");
    });
    act(sim,i,seen);
    if (i%40 === 0 || i%7 === 0 && sim.outbound.bayB.shuttle.active) {
      const list = pairsIn(sim);
      assert.equal(list.length,landed.size,"every pair unloaded is still somewhere, once");
      for (const q of list) { const was = landed.get(q.id); assert.deepEqual([q.sku,q.orderId,q.taskId,q.picker,q.tote,q.batchId],[was.sku,was.orderId,was.taskId,was.picker,was.tote,was.batchId]); }
      assert.equal(unitLedger(sim,{ages:false}).closure,0);
      const v = checkView(sim);
      for (const p of v.people) if (p.walking) seen.moves.add(p.bay);
      if (v.jack.loaded) seen.moves.add("B");
    }
    const load = sim.outbound.bayB.truck.load?.containers || [];
    assert.ok(load.length <= 26 && load.filter(c=>c.cartons.length < 8).length <= 1,"the Bay B truck leaves in time: "+load.length+" pallets");
    // Nothing jumps: containers, the people pushing them and the jack move at most a walking or driving step per tick.
    const out = outboundView(sim), now = new Map(out.containers.map(c=>[c.id,c]));
    now.set("jack",out.jack);
    for (const p of out.people) now.set("who pushes at "+p.bay,p);
    for (const [id,c] of now) {
      const was = seen.last.get(id);
      if (was) assert.ok(Math.hypot(c.x-was.x,c.z-was.z) < .8,`${id} jumps ${JSON.stringify([was.x,was.z,c.x,c.z])} at ${sim.simTime}`);
      if (was && c.walking !== undefined) {
        assert.ok(Math.hypot(c.x-was.x,c.z-was.z) < .4,`${id} runs at ${sim.simTime}`);
        assert.ok(Math.abs(Math.atan2(Math.sin(c.heading-was.heading),Math.cos(c.heading-was.heading))) < 1.2,`${id} snaps round at ${sim.simTime}`);
      }
      if (was && id === "jack") seen.turn = Math.max(seen.turn,Math.abs(Math.atan2(Math.sin(c.heading-was.heading),Math.cos(c.heading-was.heading))));
    }
    seen.last = now;
  }
  delete sim.toteBox;
  assert.ok(seen.turn < .6,"the pallet jack turns by driving, "+seen.turn);
  let mixed = 0, crews = 0, unrecorded = 0, short = 0, shipped = 0, split = 0;
  for (const so of sim.wms.salesOrders.values()) {
    const t = orderTrace(sim,so.id);
    assert.ok(t.checks.length && t.checks.every(c=>c.ok !== false),so.id+": "+noteText(t)+JSON.stringify(t.counts));
    if (new Set(t.pairs.map(p=>p.sku)).size > 1) mixed++;
    if (new Set(t.pairs.map(p=>p.picker)).size > 1) crews++;
    if (t.cartons.length > 1) split++;
    unrecorded += t.counts.unrecorded;
    if (so.shortQty) short++;
    if (so.status === "SHIPPED") { shipped++; assert.ok(t.destination.actual.every(a=>a.trip && a.carrier)); }
  }
  return {sim, seen, most, landed, mixed, crews, unrecorded, short, shipped, split};
}

const cases = {
  // Scanned box numbers, several SKUs and pickers per order, pairs taken without a record.
  scan() {
    const r = follow(start({},{scanRule:"physical"}),2.2);
    assert.ok(r.mixed > 10 && r.crews > 0 && r.unrecorded > 0 && r.shipped > 20 && r.split > 5,JSON.stringify([r.mixed,r.crews,r.unrecorded,r.shipped,r.split]));
    assert.ok([...r.landed.keys()].every(id=>/^U\d+$/.test(id)));
    assert.ok(r.most <= 3 && r.seen.partial > 100,"pairs leave the trolley one by one");
    assert.ok(r.seen.moves.has("A") && r.seen.moves.has("B"));
  },
  // The flow with the take-away line (its own rules: test_packing_line.js). Parcels leave through door C, pallets through B.
  line() {
    const r = follow(start({seed:36},{packFlow:"line",scanRule:"physical"}),2.2);
    assert.ok(r.mixed > 10 && r.shipped > 20 && r.split > 5 && r.unrecorded > 0,JSON.stringify([r.mixed,r.shipped,r.split,r.unrecorded]));
    const t = [...r.sim.wms.salesOrders.values()].map(so=>orderTrace(r.sim,so.id));
    assert.ok(t.every(o=>o.destination.actual.every(a=>a.bay === o.destination.planned)));
  },
  // Trucks A and B stay away for an hour: the bays fill up and cartons go to Bay C.
  overflow() {
    const sim = start({seed:33,packers:6}), call = sim.callTruck;
    sim.callTruck = function(tr) { if (tr.id === "OUT-C" || this.simTime > 4800) call.call(this,tr); };
    const r = follow(sim,2);
    assert.ok(r.sim.outbound.bayC.cartonsTotal > 0 && r.seen.moves.has("C"),"Bay C was used");
    const c = [...sim.wms.salesOrders.values()].map(so=>orderTrace(sim,so.id)).filter(t=>t.destination.actual.some(a=>a.bay === "C"));
    assert.ok(c.length && c.every(t=>t.destination.planned !== "C"));
  },
  // Unloading shorter than one tick, and batches cancelled on the way.
  short() {
    let cut = 0;
    const sim = start({seed:34});
    sim.config.batchCancelProb = .25;
    const r = follow(sim,1.2,()=>{
      for (const p of sim.pickers) if (p.phase === "unload" && p.elapsed === 0) { p.unloadDuration = [.1,.25,.6][cut++%3]; }
    });
    assert.ok(cut > 10 && r.sim.wms.metrics.batchCancels > 0 && r.landed.size > 100);
    assert.ok(r.sim.unitFlow.cancelReturnedToRack > 0);
  },
  // The WMS stops while a trolley is half empty; a station closes with a job; a copy goes on like the original.
  broken() {
    let copied = false, out = 0, closed = false;
    const sim = start({seed:35}), isOut = sim.isOut;
    const down = {};
    sim.isOut = function(id) { return down[id] > this.tickCount || isOut.call(this,id); };
    const r = follow(sim,1.5,(s,i)=>{
      const p = s.pickers.find(q=>q.phase === "unload" && q.allocator.totalBoxes > 0 && q.allocator.totalBoxes < q.pickedCells.length);
      if (p && !(down.WMS > i) && out < 4) { down.WMS = i+400; out++; }
      const st = s.packStations[0];
      if (!closed && i > HOUR*.5 && st.activeJob && st.activeJob.pairs.some(q=>q.verifiedAt !== undefined)) { closed = true; down.PK1 = i+900; s.refreshPackStationTypes(); }
      if (closed && down.PK1 === i) s.refreshPackStationTypes();
      if (!copied && p && i > HOUR*.4) {
        copied = true;
        const {copy} = cloneSim(s), other = cloneSim(s).copy;
        copy.callbacks = {}; other.callbacks = {};
        for (let n = 0; n < 400; n++) { copy.step(FIXED_DT); other.step(FIXED_DT); }
        assert.deepEqual(stateDigest(copy),stateDigest(other));
      }
    });
    assert.ok(copied && closed && out === 4 && r.shipped > 0);
  },
  // Shelf geometry, and the direct flow, which has none of this.
  plain() {
    const shelf = [], used = new Set();
    for (let i = 0; i < CAPACITY+10; i++) {
      const {column,rank} = columnFor(shelf,"o"+i%7);
      shelf.push({orderId:"o"+i%7,column});
      if (column >= 0) { assert.ok(column < COLUMNS); used.add(JSON.stringify(shelfPlace({x:0,z:0},column,rank))); }
    }
    assert.equal(used.size,CAPACITY);
    assert.equal(shelf.filter(q=>q.column < 0).length,10);
    // Drawn stacks: no two cartons in each other, none over the edge.
    const mix = Array.from({length:12},(_,i)=>({id:i, channel:i%3 ? "ecom" : "b2b", units:1+i%3}));
    for (const [w,d] of Object.values(FLOOR)) for (const list of [mix,mix.filter(c=>c.channel === "ecom"),mix.filter(c=>c.channel === "b2b")]) {
      const s = stack(list,w,d);
      assert.equal(s.length,list.length);
      for (const a of s) {
        assert.ok(Math.abs(a.x)+a.w/2 <= w/2+1e-6 && Math.abs(a.z)+a.d/2 <= d/2+1e-6,"over the edge");
        for (const b of s) if (a !== b) assert.ok(Math.abs(a.x-b.x) >= (a.w+b.w)/2-1e-6 || Math.abs(a.y-b.y) >= (a.h+b.h)/2-1e-6 || Math.abs(a.z-b.z) >= (a.d+b.d)/2-1e-6,"cartons overlap");
      }
    }
    // A cage on its way to truck A passes the one beside it, whichever spots the two have.
    const bay = start(), a = bay.outbound.bayA, box = {id:"CTN-0", orderId:"o", channel:"ecom", units:1, pairs:[]};
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (i !== j) {
      a.readyCages = [{...a.openCage, id:"moved", slot:i, cartons:[box]}];
      a.openCage = {...a.openCage, id:"standing", slot:j, cartons:[box]};
      a.truck.state = "loading"; a.truck.x = bay.bounds.east+3.2;
      for (let t = 0; t < bay.cageLoadSec(); t += FIXED_DT) {
        a.truck.elapsed = t;
        const [m,n] = outboundView(bay).containers;
        assert.ok(Math.abs(m.x-n.x) > .85 || Math.abs(m.z-n.z) > .75,`cage from spot ${i} goes through spot ${j}`);
      }
    }
    const sim = start({},{packFlow:"direct"});
    for (let i = 0; i < HOUR; i++) sim.step(FIXED_DT);
    assert.ok(sim.pickers.every(p=>sim.unloadState(p) === null) && sim.packing.cartonsPacked > 0);
    const so = [...sim.wms.salesOrders.values()].find(o=>o.packedQty), t = orderTrace(sim,so.id);
    assert.ok(!t.detailed && t.cartons.length && t.cartons.every(c=>c.pairs === undefined) && !t.checks.length);
    packingView(sim);
  }
};

// --sweep=N: N other days with other staffing, the same checks every tick. No fixed expectations on what happens.
function day(n) {
  const r = follow(start({seed:100+n, stockSeed:100+n, pickers:1+n*3%8, packers:2+n%7, forklifts:1+n%2, strategy:n%2 ? "CLASS-BASED" : "RANDOM"},
    {scanRule:n%4 < 2 ? "physical" : "original", moveRule:n%8 < 4 ? "autonomous" : "original"}),2);
  assert.ok(r.landed.size > 20,"day "+n);
}

const run = args => new Promise(done=>fork(__filename,args).on("exit",code=>done(code)));
const asked = process.argv.slice(2), sweep = Number((asked[0] || "").split("--sweep=")[1]);
if (process.send || (asked.length && !sweep)) for (const name of asked) { cases[name] ? cases[name]() : day(Number(name)); console.log("ok",name); }
else (async()=>{
  const jobs = sweep ? Array.from({length:sweep},(_,n)=>String(n)) : Object.keys(cases), codes = [];
  await Promise.all(Array.from({length:5},async()=>{ while (jobs.length) codes.push(await run([jobs.shift()])); }));
  if (codes.some(Boolean)) process.exit(1);
  console.log("Shipment trace passed");
})();
