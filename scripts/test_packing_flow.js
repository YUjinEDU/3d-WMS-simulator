"use strict";
// Handled packing flow (src/core/sim/subsystems/packers.js, docs/sim/packing-flow.md).
//   node scripts/test_packing_flow.js              one short day per case, about 25 s
//   node scripts/test_packing_flow.js --sweep=N    N random settings of 4 h each instead
const assert = require("node:assert/strict");
const {create, reproduce} = require("./session");
const {Recording} = require("../src/core/session/recording");
const {FIXED_DT, unitLedger} = require("../src/core/sim");
const {packStepOf} = require("../src/core/sim/subsystems/packers");
const {outboundView} = require("../src/core/session/packingView");
const {createMovementWatch} = require("./lib/movementWatch");
const {cloneSim, stateDigest} = require("./research/sim_clone");
const version = require("./model_version");
const HOUR = 3600/FIXED_DT;
const AWAY_MAX = 420, CARTON_MAX = 3300; // s: longest trip from the bench; a carton leaves at the latest for the next cut-off (up to 3000 s apart)

const start = (over,settings={}) => ({strategy:"RANDOM",pickers:6,packers:4,forklifts:2,seed:21,stockSeed:21,rngMode:"isolated",
  dispatchPolicy:"shipped",freezePlan:false,fifoBatch:false,...over,settings:{packFlow:"handled",...settings}});

// People of the packing flow move like people: nobody jumps or spins on the spot, two do not stand in one place, and
// nothing is put on a load that is being pushed away.
function peopleWatch(sim, name) {
  const last = new Map(); // packer -> where it was a tick ago; stations come and go
  let pushers = new Map(), moving = false;
  return () => {
    const at = " at "+sim.simTime+" "+name, packers = sim.packStations.map(s=>s.packer);
    packers.forEach((w,i)=>{
      const p = last.get(w);
      if (p) {
        const turn = w.heading-p.heading;
        assert.ok(Math.hypot(w.x-p.x,w.z-p.z) < .5,"packer "+i+" jumped"+at);
        assert.ok(Math.abs(Math.atan2(Math.sin(turn),Math.cos(turn))) < 1.01,"packer "+i+" spun"+at);
        assert.ok(!(moving && w.phase === "place" && w.bay === "C" && w.load.length < p.load),"packer "+i+" puts a carton on a lot on the move"+at);
      }
      last.set(w,{x:w.x,z:w.z,heading:w.heading,load:w.load.length});
      for (const o of packers.slice(0,i)) {
        const d = Math.hypot(w.x-o.x,w.z-o.z);
        assert.ok(!(w.phase === "place" && o.phase === "place" && w.bay === o.bay && d < 1),"two packers at one container of bay "+w.bay+at);
        assert.ok(!(w.phase === "grab" && o.phase === "grab" && d < .45),"two packers in one place at a shelf"+at);
      }
    });
    const now = new Map(outboundView(sim).people.map(u=>[u.bay,u]));
    for (const [bay,u] of now) if (pushers.has(bay)) assert.ok(Math.hypot(u.x-pushers.get(bay).x,u.z-pushers.get(bay).z) < .4,"who pushes at bay "+bay+" runs"+at);
    pushers = now;
    moving = sim.lotMoving();
  };
}

// Runs with every rule of the flow checked on every tick.
function run(initial, hours, act) {
  const sim = create(initial), tape = new Recording(sim,initial.strategy), name = JSON.stringify(initial);
  const watch = createMovementWatch({gridlockSec:600,silentSec:30,checkLocks:true,checkForkliftGap:true});
  const home = new Map(), asked = new Map(), seen = {reservedOnTheWay:0,waited:0,fetchedElsewhere:0,steps:new Set(),trips:0};
  const people = peopleWatch(sim,name);
  for (let i = 0; i < hours*HOUR; i++) {
    if (act) act(sim,tape,i);
    tape.advance(sim,FIXED_DT,false);
    watch.tick(sim,FIXED_DT);
    people();
    const T = sim.traffic, used = [...T.tables.values()];
    assert.equal(new Set(used).size,used.length,"two pickers have one table: "+name);
    for (const p of sim.pickers) {
      if (p.active && p.phase === "travel" && T.tables.has(p.id)) {
        assert.equal(p.stopCursor,p.orderedStops.length,"a table is asked for after the last pick");
        seen.reservedOnTheWay++;
        asked.set(p.id,T.tables.get(p.id));
      } else if (p.phase === "unload") {
        // Also when the operator has just closed that station: the person there finishes unloading.
        const table = sim.anchors.packTables[sim.unloadTable(p)];
        assert.ok(Math.abs(p.x-table.x) < .3 && table.z-p.z > 1 && table.z-p.z < 2.2,"unloads beside the table it was given");
      }
      if (T.packLine.includes(p.id)) seen.waited++;
    }
    for (const st of sim.packStations) {
      const w = st.packer, job = st.activeJob;
      if (w.phase === "idle" || w.phase === "pack") home.set(st.id,sim.simTime);
      assert.ok(sim.simTime-(home.get(st.id) ?? 0) < AWAY_MAX,st.id+" is stuck: "+[w.phase,w.x,w.z,w.blocker]+" "+name);
      if (w.phase === "pack" && job) seen.steps.add(packStepOf(job).key);
      if (job && job.elapsed > 0) assert.ok(job.from.every(f=>f.got),"packs only what it has fetched");
      if (job && job.from.some(f=>f.table !== st.index)) seen.fetchedElsewhere++;
      for (const c of [...st.outgoing,...w.load]) assert.ok(sim.simTime-c.packedAt < CARTON_MAX,c.id+" was never carried: "+name);
      if (w.phase !== "idle" && w.phase !== "pack") for (const f of sim.forklifts) {
        const c = Math.cos(-f.heading), s = Math.sin(-f.heading), dx = w.x-f.x, dz = w.z-f.z;
        assert.ok(Math.abs(dx*c+dz*s-.225) > 1.525 || Math.abs(dz*c-dx*s) > .5,st.id+" is inside "+f.id+" at "+sim.simTime+" "+name);
      }
    }
    if (i%400 === 0) assert.equal(unitLedger(sim,{ages:false}).closure,0,name);
  }
  assert.equal(unitLedger(sim,{scanCells:true}).closure,0);
  assert.deepEqual([...watch.episodes,...watch.forkliftEpisodes].filter(e=>e.end === null).map(e=>[e.agent,Math.round(e.at),e.reason]),[],"stuck: "+name);
  assert.ok(!watch.g1 || watch.g1.recoveredAt !== null,"gridlock: "+name);
  assert.deepEqual([watch.lockViolationTicks,watch.gapViolationTicks],[0,0],name);
  // Every pair unloaded is on a shelf, in a job or in a carton; shelf counts match the order's count.
  for (const map of [sim.packing.ecomQueues,sim.packing.b2bQueues]) for (const rec of map.values())
    assert.equal(Object.values(rec.at).reduce((n,x)=>n+x,0),rec.count);
  seen.trips = sim.packStations.reduce((n,s)=>n+s.packer.trips,0);
  return {sim,tape,seen};
}

const sweep = process.argv.find(a=>a.startsWith("--sweep="));
if (sweep) {
  const [from,to] = sweep.slice(8).split("-").map(Number);
  for (let n = to ? from : 1; n <= (to || from); n++) {
    const initial = start({strategy:n%2 ? "RANDOM" : "CLASS-BASED",pickers:[3,6,8][n%3],packers:2+n%7,seed:4000+n,stockSeed:4000+n});
    const {sim,seen} = run(initial,4);
    console.log(n,initial.strategy,initial.pickers+"P",initial.packers+" stations",sim.trueInventory.kpi.picked+" picked",
      sim.packing.cartonsPacked+" cartons",seen.trips+" trips");
  }
  process.exit(0);
}

// 1. An ordinary run: tables reserved on the way, people waiting for one, every packing step, carts on the way.
{
  const {sim,tape,seen} = run(start({pickers:8,packers:2}),1.5);
  assert.ok(seen.reservedOnTheWay > 0 && seen.waited > 0 && seen.fetchedElsewhere > 0,JSON.stringify(seen));
  assert.deepEqual([...seen.steps].sort(),["box","fill","label","seal"]);
  assert.ok(seen.trips > 5 && sim.wms.metrics.ordersShipped > 0);
  assert.equal(reproduce(JSON.parse(JSON.stringify(tape.file(sim,version)))).matched,true);
  assert.throws(()=>tape.issue(sim,"settings",{packFlow:"direct"}),/바꿀 수 없습니다/);
}
// 2. A carton is in a bay only once somebody has put it there, and its order cannot ship before.
{
  const sim = create(start());
  while (!sim.packStations.some(s=>s.packer.phase === "carry")) sim.step(FIXED_DT);
  const st = sim.packStations.find(s=>s.packer.phase === "carry"), carton = st.packer.load[0], ob = sim.outbound;
  const inBay = ()=>[ob.bayA.openCage,...ob.bayA.readyCages,ob.bayB.openPallet,...ob.bayB.readyPallets,ob.bayC.lot].some(c=>c.cartons.includes(carton));
  assert.ok(!inBay() && sim.orderCartonsOpen.get(carton.orderId) > 0);
  // A copy taken with the cart on the way goes on exactly like the original.
  const {copy} = cloneSim(sim);
  const began = sim.simTime;
  while (st.packer.load.includes(carton)) { sim.step(FIXED_DT); copy.step(FIXED_DT); }
  assert.ok(inBay() && sim.simTime-began > 15);
  assert.deepEqual(stateDigest(copy),stateDigest(sim));
}
// 3. A station closes while its packer is away, mid-job and with cartons on its shelf; later fewer stations, then more.
{
  const done = {};
  const {sim} = run(start({pickers:8,seed:22,stockSeed:22}),2,(s,tape,i)=>{
    const st = s.packStations[0], out = (kind)=>{
      if (done[kind]) return;
      done[kind] = s.tickCount;
      tape.issue(s,"disrupt",{kind:"station",target:"PK1",start:s.tickCount,end:s.tickCount+Math.floor(4*60/FIXED_DT)});
    };
    const free = !s.disruptions || s.disruptions.list.every(e=>e.state === "recovered" && s.tickCount > e.recoveredAt+400);
    if (i > .1*HOUR && free) {
      if (!done.carry && st.packer.phase === "carry") out("carry");
      else if (done.carry && !done.fetch && st.packer.phase === "return") out("fetch");
      else if (done.fetch && !done.shelf && st.outgoing.length > 1 && st.packer.phase === "pack") out("shelf");
    }
    if (i === 1.2*HOUR) tape.issue(s,"packers",1);
    if (i === 1.5*HOUR) tape.issue(s,"packers",6);
  });
  assert.deepEqual(Object.keys(done).sort(),["carry","fetch","shelf"]);
  assert.ok(sim.packing.cartonsPacked > 50);
}
// 4. A truck stands across the way: the packer walks round it, not through.
{
  const sim = create(start()), st = sim.packStations[0], w = st.packer, f = sim.forklifts[0], z = st.z+3;
  const goal = {x:st.x+8, z};
  Object.assign(f,{x:st.x+4, z, heading:Math.PI/2});
  Object.assign(w,{x:st.x, z, prevX:st.x, prevZ:z});
  sim.send(w,"fetch",[goal]);
  let there = false;
  for (let i = 0; i < 240 && !there; i++) {
    w.prevX = w.x; w.prevZ = w.z;
    there = sim.walkPacker(st,w,[],FIXED_DT);
    assert.ok(Math.abs(w.x-f.x) > .5 || Math.abs(w.z-f.z) > 1.3,"walks through a standing truck");
  }
  assert.ok(there,"gets round the truck");
}
// 5. Without the setting nothing of this exists.
{
  const sim = create(start({},{packFlow:"direct"}));
  for (let i = 0; i < 400; i++) sim.step(FIXED_DT);
  assert.equal(sim.traffic.packLine,undefined);
  assert.ok(sim.packStations.every(s=>s.packer === undefined) && !("packerCarts" in unitLedger(sim).stages));
}
// 6. Eight at work, days on which two meet at a container of a bay, one comes while the lot is pushed away, and more
// want to one shelf than there are places in front of it.
run(start({pickers:3,packers:8,seed:8017,stockSeed:8017}),1.42);
run(start({strategy:"CLASS-BASED",pickers:3,packers:7,seed:8002,stockSeed:8002}),.65);
run(start({strategy:"CLASS-BASED",pickers:6,packers:4,seed:8006,stockSeed:8006}),1.8);
console.log("Packing flow passed");
