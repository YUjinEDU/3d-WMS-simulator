"use strict";
// Scheduled disturbances: each case alone, checked for its effect, pair conservation, recovery and replay.
const assert = require("node:assert/strict");
const {create, reproduce} = require("./session");
const {Recording, validate} = require("../src/core/session/recording");
const {compareFrom} = require("../src/core/session/comparison");
const {FIXED_DT, unitLedger} = require("../src/core/sim");
const {createMovementWatch} = require("./lib/movementWatch");
const version = require("./model_version");
const initial = {strategy:"RANDOM",pickers:6,packers:4,forklifts:2,seed:9173,stockSeed:9173,
  rngMode:"isolated",dispatchPolicy:"shipped",freezePlan:false,fifoBatch:false,settings:{}};
const M = 60/FIXED_DT;
const START = 20*M, END = 35*M, LAST = 75*M;

function run(value, each = ()=>{}) {
  const sim = create(initial), tape = new Recording(sim,"RANDOM");
  for (const v of [value || []].flat()) tape.issue(sim,"disrupt",v);
  const watch = createMovementWatch({gridlockSec:300,silentSec:30,checkLocks:true,checkForkliftGap:true});
  let ev = sim.disruptions?.list[0];
  while (sim.tickCount < LAST) {
    tape.advance(sim,FIXED_DT,false);
    watch.tick(sim,FIXED_DT);
    each(sim,ev,tape);
    if (sim.tickCount % 40 === 0) {
      assert.equal(unitLedger(sim,{ages:false}).closure,0);
      for (const [cell,qty] of sim.reserved) assert.ok(qty <= cell.qty, "a reservation without stock at "+cell.loc.id);
    }
  }
  assert.equal(unitLedger(sim,{scanCells:true}).closure,0);
  // Two pickers may never overtake a queue, trucks never overlap or enter an unlocked aisle, whatever is out of service.
  assert.deepEqual([watch.overtakes,watch.gapViolationTicks,watch.lockViolationTicks],[0,0,0]);
  const stalls = [...watch.episodes,...watch.forkliftEpisodes].map(e=>e.agent+" "+(e.at/60).toFixed(1)+"~"+(e.end === null ? "" : (e.end/60).toFixed(1))+"분 "+e.reason);
  if (stalls.length) console.log("  long waits",stalls.join(" | "));
  assert.ok(![...watch.episodes,...watch.forkliftEpisodes].some(e=>e.end === null),"somebody is still stuck at the end");
  const file = JSON.parse(JSON.stringify(tape.file(sim,version)));
  assert.equal(reproduce(file).matched,true);
  return {sim,ev,file};
}
// Every line of every released wave is in exactly one place: done, short, on a trip or waiting for one.
function linesClose(sim) {
  for (const tr of sim.activeWaves.values()) {
    const batches = [...sim.pendingBatches,...sim.disruptions.list.flatMap(e=>e.held)].filter(b=>b.tracker === tr);
    const trips = sim.pickers.filter(p=>p.active && p.phase !== "to_staging" && p.tracker === tr);
    assert.equal(batches.length+trips.length,tr.pendingTrips);
    const left = batches.reduce((n,b)=>n+b.stops.length,0)+trips.reduce((n,p)=>n+p.orderedStops.length-p.stopCursor,0);
    assert.equal(tr.pickedLines+tr.shortLines+left,tr.totalLines);
  }
}
// Targets with work in hand at START, so the interruption is not empty.
const base = create(initial);
while (base.tickCount < START) base.step(FIXED_DT);
const left = p => p.active && p.phase !== "to_staging" ? p.orderedStops.slice(p.stopCursor) : [];
const aisles = base.pickers.flatMap(left).filter(s=>Math.abs(s.aisleZ-base.io.z) > 1).map(s=>base.traffic.aisleIdAt(s.loc.sx,s.aisleZ));
const count = id => aisles.filter(a=>a === id).length;
const busyAisle = [...new Set(aisles)].sort((a,b)=>count(b)-count(a))[0];
const busyPicker = base.pickers.slice().sort((a,b)=>left(b).length-left(a).length)[0].id;
let busyLift, liftAt, busyStation, packAt;
while (!busyLift || !busyStation) {
  base.step(FIXED_DT);
  const lift = base.forklifts.find(f=>f.phase === "to_drop"), pack = base.packStations.find(s=>s.activeJob?.elapsed > 20);
  if (lift && !busyLift) { busyLift = lift.id; liftAt = base.tickCount; }
  if (pack && !busyStation) { busyStation = pack.id; packAt = base.tickCount; }
}
const cases = {
  none() {
    const {sim,file} = run(null);
    assert.equal(sim.disruptions,undefined);
    assert.ok(!("disruptions" in file.result));
    return file.result.picked;
  },
  aisle() {
    let entered = 0, inside;
    const {sim,ev} = run({kind:"aisle",target:busyAisle,start:START,end:END},(sim,ev)=>{
      linesClose(sim);
      if (ev.state !== "active") { inside = null; return; }
      const now = new Set(sim.traffic.aisles.get(busyAisle)?.pickers);
      if (inside) for (const id of now) if (!inside.has(id)) entered++;
      inside = now;
    });
    assert.equal(entered,0);
    assert.ok(ev.affected > 0);
    assert.equal(ev.state,"recovered");
    assert.equal(sim.traffic.closed,undefined);
    return ev;
  },
  picker() {
    let late = 0, gone = false;
    const {ev} = run({kind:"picker",target:busyPicker,start:START,end:END},(sim,ev)=>{
      linesClose(sim);
      if (ev.state !== "active") return;
      const p = sim.pickers.find(p=>p.id === busyPicker);
      gone ||= !p.active;
      if (gone && p.active) late++;
    });
    assert.ok(gone && !late, "leaves once and takes nothing until it is back");
    assert.ok(ev.affected > 0);
    assert.equal(ev.state,"recovered");
    return ev;
  },
  forklift() {
    let at, trips;
    const {ev} = run({kind:"forklift",target:busyLift,start:liftAt,end:liftAt+15*M},(sim,ev)=>{
      const f = sim.forklifts.find(f=>f.id === busyLift);
      if (ev.state !== "active") return;
      at ??= [f.x,f.z]; trips ??= f.tripsDone;
      assert.deepEqual([f.x,f.z,f.tripsDone],[...at,trips]);
    });
    assert.equal(ev.affected,1);
    assert.ok(ev.recoveredAt > ev.endedAt, "the interrupted job is finished afterwards");
    assert.equal(ev.state,"recovered");
    return ev;
  },
  station() {
    let packed;
    const station = sim => sim.packStations.find(s=>s.id === busyStation);
    const {sim,ev} = run({kind:"station",target:busyStation,start:packAt,end:packAt+15*M},(sim,ev)=>{
      const st = station(sim);
      if (ev.state !== "active") return;
      packed ??= st.ordersPacked;
      assert.ok(!st.enabled && !st.activeJob && st.ordersPacked === packed);
    });
    assert.ok(station(sim).enabled && station(sim).ordersPacked > packed);
    assert.ok(ev.affected > 0, "the open carton went back to the queue");
    return ev;
  },
  stock() {
    const probe = create(initial);
    const [key] = [...probe.trueInventory.sku].find(([,g])=>g.face.length > 1 && g.face.reduce((n,c)=>n+c.qty,0) > 20);
    let gap = 0;
    const {sim,ev} = run({kind:"stock",target:key,amount:12,start:START,end:END},(sim,ev)=>{
      if (ev.state === "active") gap = Math.max(gap,sim.trueInventory.sku.get(key).face.reduce((n,c)=>n+sim.wms.getSystemQty(c)-c.qty,0));
    });
    assert.ok(gap >= ev.affected && ev.affected === 12);
    assert.equal(ev.state,"recovered");
    assert.ok(!sim.holds.exceptionHold.some(h=>h.skuKey === key));
    return ev;
  },
  burst() {
    let before;
    const {ev} = run({kind:"burst",amount:3,start:START},(sim,ev)=>{
      if (ev.state === "scheduled") before = sim.releasedWaves;
      else if (sim.tickCount === START+1) assert.ok(sim.releasedWaves >= before+3);
    });
    assert.equal(ev.state,"recovered");
    return ev;
  },
  wms() {
    let packed;
    const {ev} = run({kind:"wms",start:START,end:START+5*M},(sim,ev)=>{
      if (ev.state !== "active") return;
      const m = sim.wms.metrics, now = [m.ordersPacked,sim.completedTrips,sim.wms.confirmTimes.size,sim.wms.ids.batch];
      packed ??= now;
      assert.deepEqual(now,packed);
    });
    assert.ok(ev.affected > 0);
    assert.equal(ev.state,"recovered");
    return ev;
  },
  // Confirmations keep arriving, each exactly LATE after it was sent, through an outage inside the lag and an early end.
  lag() {
    const LATE = 120, OUT = START+5*M, BACK = OUT+3*M, EARLY = START+12*M;
    const sent = new Map(), landed = new Map();
    let watched, before, inLag, ended, held = 0, early = 0, counted = 0;
    const {sim,ev} = run([{kind:"lag",amount:LATE,start:START,end:END},{kind:"wms",start:OUT,end:BACK},
      {kind:"lag",amount:LATE,start:END+M,end:END+2*M}],(sim,ev,tape)=>{
      const {wms} = sim, tick = sim.tickCount;
      if (!watched) {
        watched = true;
        const apply = wms._applyConfirmPick, count = wms.cmdCycleCount;
        wms._applyConfirmPick = function(actor,a) { landed.set(a.taskId,(landed.get(a.taskId) || 0)+1); return apply.call(this,actor,a); };
        wms.cmdCycleCount = function(actor,id,at) {
          counted++;
          assert.equal(this.confirmationsUnderWay(c=>c.cell === this.cycleCounts.get(id).cell),0);
          return count.call(this,actor,id,at);
        };
      }
      for (const list of wms.delayedConfirms.values()) for (const c of list) if (c.due !== undefined && !sent.has(c.taskId)) {
        sent.set(c.taskId,c.due);
        assert.equal(c.due,sim.simTime+LATE);
        assert.equal(wms.pickTasks.get(c.taskId).status,"PENDING"); // the record does not know the pick yet
      }
      const now = [wms.confirmTimes.size,sim.completedTrips,wms.ids.batch,wms.metrics.ordersPacked];
      if (tick === START) before = now;
      if (tick === OUT) inLag = now;
      if (tick > OUT && tick <= BACK) assert.equal(now[0],inLag[0]); // the outage holds them all
      if (tick === EARLY) { tape.issue(sim,"restore","X1"); ended = sim.disruptionBacklog(ev); }
      if (tick === EARLY+1) assert.equal(sim.disruptionBacklog(ev),ended); // no burst at the end
    });
    inLag.forEach((n,i)=>assert.ok(n > before[i],"work stopped during the lag"));
    for (const [task,due] of sent) {
      const at = sim.wms.confirmTimes.get(task), status = sim.wms.pickTasks.get(task).status;
      if (at === undefined) { assert.ok(["SKIPPED","RELEASED"].includes(status),"lost "+task); continue; }
      if (due > OUT*FIXED_DT && due <= BACK*FIXED_DT) { held++; assert.equal(at,BACK*FIXED_DT+FIXED_DT); }
      else assert.equal(at,due);
      if (due > EARLY*FIXED_DT && due <= END*FIXED_DT) early++;
    }
    assert.ok([...landed.values()].every(n=>n === 1),"a confirmation applied twice");
    assert.equal(sim.wms.confirmationsUnderWay(()=>true),0);
    assert.ok(ended > 0 && held > 0 && early > 0 && counted > 0);
    assert.equal(ev.endedAt,EARLY);
    assert.ok(ev.recoveredAt > EARLY && ev.recoveredAt <= EARLY+LATE/FIXED_DT);
    assert.equal(sim.disruptions.list.reduce((n,e)=>n+(e.kind === "lag" ? e.affected : 0),0),sent.size);
    linesClose(sim);
    console.log("  late",sent.size,"· held by the outage",held,"· under way at the early end",ended,"· counts",counted);

    // Withdrawn before the start it leaves the run as it was; a second lag may not overlap; A has none, B recovers.
    const plain = create(initial), off = create(initial);
    const x = off.scheduleDisruption({kind:"lag",amount:LATE,start:START,end:END});
    assert.throws(()=>off.scheduleDisruption({kind:"lag",amount:5,start:END-1,end:END+M}));
    assert.throws(()=>off.scheduleDisruption({kind:"lag",amount:4,start:END,end:END+M}));
    off.endDisruption(x.id);
    while (plain.tickCount < END) { plain.step(FIXED_DT); off.step(FIXED_DT); }
    assert.equal(x.state,"cancelled");
    assert.deepEqual(off.getKpis(),plain.getKpis());
    assert.deepEqual([...off.wms.confirmTimes],[...plain.wms.confirmTimes]);
    const pair = compareFrom(clean(),version,{key:"disrupt",value:{kind:"lag",amount:LATE,start:START,end:START+5*M}},15,create);
    assert.deepEqual([pair.a.disruptions.length,pair.b.disruptions[0].state,pair.a.closure,pair.b.closure],[0,"recovered",0,0]);
    assert.equal(reproduce(pair.b.file).matched,true);
    return ev;
  }
};
// A run without commands up to START, as the source of a comparison.
function clean() {
  const sim = create(initial), tape = new Recording(sim,"RANDOM");
  tape.advance(sim,START*FIXED_DT,false);
  return JSON.parse(JSON.stringify(tape.file(sim,version)));
}
const only = process.argv.slice(2);
for (const [name,test] of Object.entries(cases)) if (!only.length || only.includes(name)) {
  const r = test();
  console.log(name, typeof r === "number" ? "picked "+r : r.state+" · affected "+r.affected+" · recovery "+(r.recoveredAt-r.endedAt)*FIXED_DT+" s");
}
if (!only.length) {
  // Refused before it reaches the run; withdrawn before the start and ended early, both replayed.
  const sim = create(initial), tape = new Recording(sim,"RANDOM");
  const aisle = {kind:"aisle",target:"L:10",start:400,end:800};
  for (const bad of [{...aisle,kind:"fire"},{...aisle,end:400},{...aisle,target:"L:99"},{...aisle,target:"R:9"},{...aisle,extra:1},{...aisle,start:.5},
    {kind:"picker",target:"P7",start:0,end:9},{kind:"burst",amount:6,start:0},{kind:"stock",target:"none",amount:1,start:0,end:9}])
    assert.throws(()=>tape.issue(sim,"disrupt",bad));
  assert.equal(tape.commands.length,0);
  assert.equal(sim.disruptions,undefined);
  tape.issue(sim,"disrupt",aisle);
  assert.throws(()=>tape.issue(sim,"disrupt",{...aisle,start:700,end:900}));
  tape.issue(sim,"disrupt",{kind:"wms",start:0,end:800});
  tape.advance(sim,50,false);
  tape.issue(sim,"restore","X1");
  tape.issue(sim,"restore","X2");
  assert.throws(()=>tape.issue(sim,"restore","X1"));
  tape.advance(sim,50,false);
  assert.deepEqual(sim.disruptions.list.map(e=>[e.state,e.endedAt]),[["cancelled",null],["recovered",200]]);
  const file = JSON.parse(JSON.stringify(tape.file(sim,version)));
  assert.equal(reproduce(file).matched,true);
  assert.throws(()=>validate({...file,commands:[{tick:500,type:"disrupt",value:aisle}]},version));
  const pair = compareFrom(file,version,{key:"disrupt",value:{kind:"picker",target:"P1",start:file.endTick+M,end:file.endTick+4*M}},15,create);
  assert.equal(pair.a.disruptions.length,2);
  assert.equal(pair.b.disruptions.length,3);
  assert.deepEqual([pair.a.closure,pair.b.closure],[0,0]);
  assert.equal(reproduce(pair.b.file).matched,true);
}
console.log("Disturbance checks passed");
