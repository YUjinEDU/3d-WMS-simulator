"use strict";
// Packing flow "line" (docs/sim/packing-line.md): take-away line, build area, dock workers, lanes, trucks over the yard.
//   node scripts/test_packing_line.js              every rule below on every tick, 2 / 4 / 6 / 8 stations, about 60 s
//   node scripts/test_packing_line.js --only=4     the run with that many stations alone; --only=rest: the cases after them
//   node scripts/test_packing_line.js --sweep=1-4  random settings of 4 h each instead; --field: with the browser's rules
const assert = require("node:assert/strict");
const {create, reproduce} = require("./session");
const {Recording} = require("../src/core/session/recording");
const {FIXED_DT, unitLedger} = require("../src/core/sim");
const {solidsForGrid, racksForGrid} = require("../src/core/sim/movement/rackClearance");
const {outboundView} = require("../src/core/session/packingView");
const {orderTrace, containerPlaces} = require("../src/core/session/shipment");
const {packerWork, dockWork, truckPhase} = require("../src/core/session/packerText");
const {createMovementWatch} = require("./lib/movementWatch");
const {cloneSim, stateDigest} = require("./research/sim_clone");
const version = require("./model_version");
const FIELD = {moveRule:"autonomous",scanRule:"physical",liftRule:"two-stop"};
const HOUR = 3600/FIXED_DT, wrap = a=>Math.atan2(Math.sin(a),Math.cos(a));

const start = (over,settings={}) => ({strategy:"RANDOM",pickers:6,packers:4,forklifts:2,seed:11001,stockSeed:11001,rngMode:"isolated",
  dispatchPolicy:"shipped",freezePlan:false,fifoBatch:false,...over,settings:{packFlow:"line",enabled:true,...settings}});

// Boxes on the floor: {x, z, h (rotation.y), l, w} half sizes. m they are inside each other, 0: apart.
const box = (x,z,h,l,w)=>({x,z,h,l,w});
const ofRect = r=>box((r.x0+r.x1)/2,(r.z0+r.z1)/2,0,(r.x1-r.x0)/2,(r.z1-r.z0)/2);
function depth(a,b) {
  let least = Infinity;
  for (const h of [a.h,a.h+Math.PI/2,b.h,b.h+Math.PI/2]) {
    const ax = Math.cos(h), az = -Math.sin(h), reach = o=>o.l*Math.abs(Math.cos(o.h)*ax-Math.sin(o.h)*az)+o.w*Math.abs(Math.sin(o.h)*ax+Math.cos(o.h)*az);
    least = Math.min(least,reach(a)+reach(b)-Math.abs((a.x-b.x)*ax+(a.z-b.z)*az));
    if (least <= 0) return 0;
  }
  return least;
}
const person = p=>box(p.x,p.z,p.heading || 0,.13,.2); // chest and shoulders
const along = (o,d,l,w)=>box(o.x+d*Math.cos(o.heading),o.z-d*Math.sin(o.heading),o.heading,l,w);
const truck = f=>along(f,.225,1.5,.48);
const HALF = {CAGE:[.4,.35], PALLET:[.55,.55]};
const standing = (c,at)=>box(at.x,at.z,0,...HALF[c.kind]);
const rigBoxes = r=>r.kind === "JACK" ? [along(r,-.9,.35,.36),r.load ? along(r,0,.55,.55) : along(r,0,.57,.3)] : [along(r,0,.35,.4)];

// Everything that must hold in every tick.
function rules(sim, name) {
  const line = sim.line, last = new Map(), at = ()=>" at "+sim.simTime+" "+name, racks = racksForGrid(sim.traffic).map(ofRect);
  const benches = sim.traffic.packTables.map(t=>box(t.x-.29,t.z,0,1.49,.55)), belt = ofRect({x0:line.belt.x0,x1:line.belt.x1,z0:line.belt.z-.3,z1:line.belt.z+.3});
  const seen = {jobs:new Set(),phases:new Set(),places:new Set(),lanes:0,behind:0,most:0,far:0,touch:new Map()};
  const home = [...sim.traffic.packTables]; // all of them: fewer are in use when stations close
  const busy = new Map(); // since when a dock worker is at the same step
  let order = [], loads = new Map(), left = 0;
  const touch = (what,d)=>{ if (d > .03) { const t = seen.touch.get(what) || {sec:0,deep:0,at:sim.simTime}; t.sec += FIXED_DT; t.deep = Math.max(t.deep,d); seen.touch.set(what,t); } };
  return Object.assign(()=>{
    // People and vehicles move, they do not jump or spin.
    const packers = sim.packStations.map(s=>({id:s.id,...s.packer})), bodies = [...packers,...line.workers,line.jack,...line.workers.filter(w=>w.rig && w.rig !== line.jack).map(w=>w.rig)];
    for (const b of bodies) {
      const p = last.get(b.id);
      if (p) {
        assert.ok(Math.hypot(b.x-p.x,b.z-p.z) < .5,b.id+" jumped "+Math.hypot(b.x-p.x,b.z-p.z)+at());
        assert.ok(Math.abs(wrap(b.heading-p.heading)) < 1.01,b.id+" spun"+at());
        assert.deepEqual([b.prevX,b.prevZ,b.prevHeading],[p.x,p.z,p.heading],b.id+" forgot where it was"+at());
      }
      last.set(b.id,{x:b.x,z:b.z,heading:b.heading});
    }
    // Packers keep to the benches.
    const T = home;
    for (const w of packers.slice(0,T.length)) assert.ok(w.z > T[0].z+.6 && w.z < line.belt.z-.5 && w.x > T[0].x-2.6 && w.x < T[T.length-1].x+1.5,w.id+" left the bench area: "+[w.x,w.z,w.phase]+at());
    // The line: in order, one behind the other with a gap, never backwards, never faster than it runs.
    const items = line.belt.items, was = order;
    seen.most = Math.max(seen.most,items.length);
    items.forEach((o,i)=>{
      if (i) assert.ok(items[i-1].x-o.x >= (items[i-1].len+o.len)/2+line.belt.gap-1e-6,"cartons on each other on the line"+at());
      assert.ok(o.x-o.len/2 >= line.belt.x0 && o.x+o.len/2 <= line.belt.x1+1e-6,"off the line"+at());
      assert.ok(o.x >= o.prevX && o.x-o.prevX <= line.belt.speed*FIXED_DT+1e-9,"the line runs too fast or back"+at());
    });
    const still = was.filter(c=>items.some(o=>o.carton === c));
    assert.deepEqual(items.map(o=>o.carton).filter(c=>was.includes(c)).map(c=>c.id),still.map(c=>c.id),"overtaken on the line"+at());
    const gone = was.filter(c=>!still.includes(c));
    if (gone.length) assert.deepEqual(gone.map(c=>c.id),was.slice(0,gone.length).map(c=>c.id),"taken from the middle of the line"+at());
    order = items.map(o=>o.carton);
    // Trucks: one drives, and only one that stands at its door with the papers done is loaded or unloaded.
    const trucks = [sim.inboundTruck,sim.outbound.bayB.truck,sim.outbound.bayC.truck];
    assert.ok(trucks.filter(t=>t.phase === "in" || t.phase === "out").length <= 1,"two trucks drive"+at());
    for (const t of trucks) {
      seen.phases.add(t.id+" "+t.phase);
      const n = t === sim.inboundTruck ? t.poId+":"+t.palletsUnloaded : t.trip+":"+t.onBoard, b = loads.get(t.id);
      if (b && b.n !== n && b.n.split(":")[0] === n.split(":")[0]) assert.ok(b.phase === "work" || t.phase === "away","loaded in "+b.phase+at());
      loads.set(t.id,{n,phase:t.phase});
      if (t.phase === "work" && b && b.phase !== "work") assert.equal(b.phase,"docked");
      assert.ok(truckPhase[t.phase],t.phase);
    }
    for (const m of sim.outbound.manifests.slice(left)) assert.ok(["out"].includes(trucks.find(t=>t.id === m.truckId).phase),"shipped before it leaves"+at());
    left = sim.outbound.manifests.length;
    // Nobody and nothing goes through anything.
    const stock = [...line.places.filter(p=>p.container).map(p=>[p.container,p]),...[...line.lanes.B,...line.lanes.C].filter(s=>s.container).map(s=>[s.container,s])].map(([c,p])=>[c,standing(c,p)]);
    const pickers = sim.pickers.filter(p=>p.active), forklifts = sim.forklifts.map(f=>[f.id,truck(f)]);
    for (const w of line.workers) {
      seen.jobs.add(w.job);
      assert.ok(dockWork(sim,w).state);
      const step = w.steps[w.step], since = busy.get(w.id);
      if (!since || since.step !== step) busy.set(w.id,{step,at:sim.simTime});
      else if (step) assert.ok(sim.simTime-since.at < 180,w.id+" is stuck at "+JSON.stringify([w.job,step,w.blocker])+at());
      const rig = w.rig ? rigBoxes(w.rig) : [], me = person(w), all = [me,...rig], near = b=>Math.abs(b.x-w.x) < 6 && Math.abs(b.z-w.z) < 6;
      for (const [id,b] of forklifts) if (near(b)) for (const o of all) touch(w.id+" and "+id,depth(o,b));
      for (const p of pickers) if (near(p)) for (const o of all) { touch(w.id+" and a picker",depth(o,person(p))); const t = sim.traffic.motion.state(p.id).trolley; if (t) touch(w.id+" and a trolley",depth(o,box(t.x,t.z,-t.heading,.6,.33))); }
      for (const p of packers.slice(0,T.length)) for (const o of all) touch(w.id+" and "+p.id,depth(o,person(p)));
      for (const o of line.workers) if (o !== w) for (const b of all) touch(w.id+" and "+o.id,depth(b,person(o)));
      for (const b of [...racks,...benches,belt]) if (near(b) || b === belt) for (const o of all) touch(w.id+" and a rack, a bench or the line",depth(o,b));
      for (const [c,b] of stock) if (near(b)) { touch(w.id+" and "+c.kind+" standing",depth(me,b)); for (const o of rig) if (!(w.rig.kind === "JACK" && !w.rig.load && Math.hypot(b.x-w.rig.x,b.z-w.rig.z) < 1.2+.55)) touch(w.id+"'s rig and "+c.kind+" standing",depth(o,b)); }
      if (w.rig !== line.jack) { for (const b of rigBoxes(line.jack)) for (const o of all) touch(w.id+" and the parked jack",depth(o,b)); }
    }
    for (const [id,b] of forklifts) for (const [c,s] of stock) touch(id+" and "+c.kind+" standing",depth(b,s));
    for (const [id,b] of forklifts) for (const o of rigBoxes(line.jack)) touch(id+" and the jack",depth(b,o));
    packers.slice(0,T.length).forEach((w,i)=>{ for (const o of packers.slice(0,i)) { const d = depth(person(w),person(o)); if (d > .03) touch("two packers"+(process.env.WHO ? " "+[w.phase,w.path.length > w.pathIdx,o.phase,o.path.length > o.pathIdx] : ""),d); }; });
    for (const p of pickers) { const t = sim.traffic.motion.state(p.id).trolley; if (t) touch("a trolley and the line",depth(box(t.x,t.z,-t.heading,.6,.33),belt)); }
    for (const s of line.places) seen.places.add(s.kind+" "+s.phase);
    seen.lanes = Math.max(seen.lanes,line.lanes.B.filter(s=>s.container).length,line.lanes.C.filter(s=>s.container).length);
  },{seen});
}

function run(initial, hours, act) {
  const sim = create(initial), tape = new Recording(sim,initial.strategy), name = JSON.stringify([initial.pickers,initial.packers,initial.seed]);
  const watch = createMovementWatch({gridlockSec:600,silentSec:30,checkLocks:true,checkForkliftGap:true}), check = rules(sim,name);
  for (let i = 0; i < hours*HOUR; i++) {
    if (act) act(sim,tape,i);
    tape.advance(sim,FIXED_DT,false);
    watch.tick(sim,FIXED_DT);
    check();
    if (i%200 === 0) {
      assert.equal(unitLedger(sim,{ages:false}).closure,0,name+" at "+sim.simTime);
      const ids = [...containerPlaces(sim)].flatMap(({container})=>container.cartons.map(c=>c.id));
      assert.equal(new Set(ids).size,ids.length,"one carton in two places "+name);
      assert.equal(ids.length+sim.holds.exceptionHold.filter(h=>h.cartonId).length,sim.packing.cartonsPacked,"a carton is lost "+name);
      const drawn = outboundView(sim).containers;
      assert.equal(new Set(drawn.map(c=>c.id)).size,drawn.length);
      for (const s of sim.packStations) assert.ok(packerWork(sim,s).state);
    }
  }
  assert.deepEqual([...watch.episodes,...watch.forkliftEpisodes].filter(e=>e.end === null).map(e=>[e.agent,Math.round(e.at),e.reason]),[],"stuck: "+name);
  assert.ok(!watch.g1 || watch.g1.recoveredAt !== null,"gridlock: "+name);
  assert.deepEqual([watch.lockViolationTicks,watch.gapViolationTicks],[0,0],name);
  // Every carton has left on a truck, or is young enough to be waiting for the next one.
  const old = [...containerPlaces(sim)].filter(p=>p.stage !== "shipped").flatMap(p=>p.container.cartons.map(c=>[c.id,p.place,Math.round(sim.simTime-c.packedAt)])).filter(c=>c[2] > 4200);
  assert.deepEqual(old,[],"never shipped: "+name);
  return {sim,tape,seen:check.seen};
}
const report = (what,{sim,seen})=>{
  const k = sim.getKpis();
  console.log(what+": "+k.packing.cartonsPacked+" cartons, "+k.wms.ordersShipped+" orders shipped, "+sim.outbound.manifests.length+" trucks, "+JSON.stringify(k.line));
  for (const [t,o] of seen.touch) console.log("   "+t+": "+o.sec+" s, "+(o.deep*100).toFixed(0)+" cm, first at "+o.at);
};
// Nothing touches, but for packers who brush past each other behind the benches: at most 3 s an hour for each of them.
function clean({sim,seen}, what) {
  const list = [...seen.touch].map(([k,o])=>({k,...o})), between = list.find(o=>o.k.startsWith("two packers"));
  assert.deepEqual(list.filter(o=>o !== between && o.deep > .05),[],what);
  if (between) assert.ok(between.deep < .35 && between.sec <= 3*sim.packStationCount*sim.simTime/3600,what+" "+JSON.stringify(between));
}
module.exports = {start, run, report, depth, box, person, truck};

function rest() {
  // 2. A copy taken with a carton in the hands, with a cage and with a pallet on the forks goes on like the original.
  {
    const sim = create(start({packers:6,pickers:8,seed:11005,stockSeed:11005})), {workers,jack} = sim.line, now = {
      carton:()=>workers.some(w=>w.carton), cage:()=>workers.some(w=>w.rig && w.rig.kind === "CAGE" && w.rig.v > 0), pallet:()=>jack.load && jack.v > 0,
      drive:()=>sim.outbound.bayB.truck.phase === "in"};
    for (const [what,yes] of Object.entries(now)) {
      while (!yes()) { sim.step(FIXED_DT); assert.ok(sim.simTime < 9000,"never "+what); }
      const {copy} = cloneSim(sim);
      for (let i = 0; i < 480; i++) { sim.step(FIXED_DT); copy.step(FIXED_DT); }
      assert.deepEqual(stateDigest(copy),stateDigest(sim),what);
    }
  }
  // 3. Stations close with a job in work and with a carton ready for the line; later fewer stations, then more than there were.
  {
    const done = {};
    const r = run(start({pickers:8,seed:11006,stockSeed:11006}),2,(s,tape,i)=>{
      const st = s.packStations[1], out = kind=>{ done[kind] = s.tickCount; tape.issue(s,"disrupt",{kind:"station",target:"PK2",start:s.tickCount,end:s.tickCount+960}); };
      if (i > .15*HOUR && !done.job && st.activeJob && st.packer.phase === "return") out("job");
      else if (done.job && s.tickCount > done.job+2400 && !done.put && st.packer.phase === "put") out("put");
      if (i === 1.2*HOUR) tape.issue(s,"packers",1);
      if (i === 1.5*HOUR) tape.issue(s,"packers",6);
    });
    assert.deepEqual(Object.keys(done).sort(),["job","put"]);
    assert.equal(r.sim.packStationCount,4); // the benches of this run
    clean(r,"stations closed");
    assert.equal(reproduce(JSON.parse(JSON.stringify(r.tape.file(r.sim,version)))).matched,true);
    assert.throws(()=>r.tape.issue(r.sim,"settings",{packFlow:"handled"}),/바꿀 수 없습니다/);
  }
  // 4. With the browser's rules for movement, scanning and the lift.
  clean(run(start({seed:11007,stockSeed:11007},FIELD),1.5),"field rules");
  // 5. Full lanes call a truck before its time: it takes full pallets only, and the scheduled one still comes. Part loads go at the cut-off.
  {
    const sim = create(start({packers:6,pickers:8})), bay = sim.outbound.bayB, FAR = 20000;
    bay.nextPickupAt = bay.truck.dueAt = FAR;
    let begun = false;
    while (!sim.outbound.manifests.some(m=>m.bay === "B")) {
      sim.step(FIXED_DT);
      assert.ok(sim.simTime < 9000,"full lanes call no truck");
      if (bay.truck.phase === "called") assert.ok(bay.truck.early && sim.line.lanes.B.every(s=>s.container));
      if (bay.truck.phase === "in") begun = begun || sim.line.places.some(p=>p.kind === "PALLET" && p.phase === "open" && p.container.cartons.length);
    }
    const {containers} = sim.outbound.manifests.find(m=>m.bay === "B");
    assert.ok(begun && containers.length >= 8 && containers.every(c=>c.cartons.length === 8),containers.map(c=>c.cartons.length).join());
    while (bay.truck.phase !== "away") sim.step(FIXED_DT);
    assert.deepEqual([bay.nextPickupAt,bay.truck.dueAt,bay.truck.early],[FAR,FAR,false]);
  }
  // 6. reset() puts this flow back to its start, and in the other flows nothing of it exists.
  {
    const sim = create(start()), of = ()=>{ const {fields} = stateDigest(sim); return ["line","outbound","packStations","inboundTruck","packing","streams"].map(k=>[k,fields[k]]); }, first = of();
    sim.advance(1800);
    sim.reset();
    assert.deepEqual(of(),first);
    for (const packFlow of ["direct","handled"]) {
      const other = create(start({},{packFlow}));
      other.advance(600);
      assert.ok(other.line === undefined && !("line" in other.getKpis()) && !("takeAwayLine" in unitLedger(other).stages) && other.outbound.bayB.truck.phase === undefined);
    }
  }
}

if (require.main === module) {
  const arg = k=>process.argv.find(a=>a.startsWith("--"+k+"="))?.slice(k.length+3), sweep = arg("sweep"), only = arg("only");
  if (sweep) {
    const [from,to] = sweep.split("-").map(Number);
    for (let n = from; n <= (to || from); n++) {
      const initial = start({strategy:n%2 ? "RANDOM" : "CLASS-BASED",pickers:[3,6,8][n%3],packers:2+n%7,seed:11000+n,stockSeed:11000+n},process.argv.includes("--field") ? FIELD : {});
      const what = n+" "+initial.pickers+" pickers "+initial.packers+" stations";
      try { const r = run(initial,4); report(what,r); clean(r,what); }
      catch (e) { process.exitCode = 1; console.log(n+" FAILED "+e.message.split("\n").slice(0,12).join(" ")); }
    }
    process.exit();
  }
  for (const [stations,pickers,hours,seed,strategy = "RANDOM"] of [[4,6,2,11001],[2,4,1.5,11002],[6,8,1.5,11003,"CLASS-BASED"],[8,8,1,11004]]) {
    if (only && Number(only) !== stations) continue;
    // 1. A day with every rule checked on every tick; the recording of it plays back to the same end.
    const what = stations+" stations, "+pickers+" pickers, "+hours+" h", r = run(start({strategy,packers:stations,pickers,seed,stockSeed:seed}),hours), {sim,seen} = r;
    report(what,r);
    clean(r,what);
    assert.equal(sim.packStationCount,Math.min(stations,6));
    assert.equal(sim.line.workers.length,stations > 4 ? 2 : 1);
    for (const job of ["build","close","move","load"]) assert.ok(seen.jobs.has(job),what+": nobody did "+job);
    if (hours > 1) {
      const trucks = [sim.outbound.bayB.truck,sim.outbound.bayC.truck,...(strategy === "RANDOM" ? [] : [sim.inboundTruck])]; // little comes in with RANDOM
      for (const t of trucks) for (const phase of ["away","called","in","docked","work","closing","out"]) assert.ok(seen.phases.has(t.id+" "+phase),t.id+" was never "+phase);
      assert.ok(["CAGE open","CAGE ready","PALLET open","PALLET film","PALLET ready"].every(p=>seen.places.has(p)),[...seen.places].join());
    }
    for (const m of sim.outbound.manifests) assert.ok(m.bay === "B" ? m.containers.every(c=>c.kind === "PALLET") : m.bay === "C" && m.containers.every(c=>c.kind === "CAGE"),"door A is for goods in");
    let shipped = 0;
    for (const so of sim.wms.salesOrders.values()) {
      const t = orderTrace(sim,so.id);
      assert.ok(t.checks.length && t.checks.every(c=>c.ok !== false),so.id+JSON.stringify(t.checks));
      if (so.status !== "SHIPPED") continue;
      shipped++;
      assert.ok(t.destination.actual.length && t.destination.actual.every(a=>a.trip && a.carrier && a.bay === t.destination.planned),so.id);
    }
    assert.ok(shipped > 5);
    if (stations === 4) assert.equal(reproduce(JSON.parse(JSON.stringify(r.tape.file(sim,version)))).matched,true);
    if (stations === 8) assert.ok(JSON.stringify(create(start({packers:8})).bus.events).includes("line.stations_clamped"),"the clamp is said");
  }
  if (!only || only === "rest") rest();
  console.log("Packing line passed");
}
