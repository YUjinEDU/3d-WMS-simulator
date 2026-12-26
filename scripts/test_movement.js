const assert = require("node:assert/strict");
const {scenes,simulate,dt} = require("./movement_scenes");
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const wrap=t=>Math.atan2(Math.sin(t),Math.cos(t));

// Each part has its own oriented rectangle or body disc. Test the actual
// pushed offset, including the overhang of the forks, independently of steering.
function parts(a) {
  const h=a.heading||0;
  const box=(offset,l,w)=>({x:a.x+offset*Math.cos(h),z:a.z+offset*Math.sin(h),h,l,w});
  if(a.vehicle) return [box(.225,1.525,.5)];
  if(a.parked) return [box(0,.6,.33)];
  const body={x:a.x,z:a.z,r:.28};
  return a.cart?[body,box(1.02,.6,.33)]:[body];
}
function gap(a,b) {
  if(a.r && b.r) return dist(a,b)-a.r-b.r;
  if(a.r) return gap(b,a);
  const projection=h=>Math.abs((b.x-a.x)*Math.cos(h)+(b.z-a.z)*Math.sin(h));
  if(b.r) return Math.hypot(Math.max(0,projection(a.h)-a.l),
    Math.max(0,projection(a.h+Math.PI/2)-a.w))-b.r;
  const radius=(p,h)=>p.l*Math.abs(Math.cos(h-p.h))+p.w*Math.abs(Math.sin(h-p.h));
  return Math.max(...[a.h,b.h,a.h+Math.PI/2,b.h+Math.PI/2].map(h=>projection(h)-radius(a,h)-radius(b,h)));
}
for(const name of Object.keys(scenes)) {
  const {frames,horns,alerts}=simulate(name);
  assert.deepEqual(frames,simulate(name).frames);
  let prev=scenes[name](), min=Infinity, right=0, meetings=0;
  for(const [tick,row] of frames.entries()) {
    for(const [i,a] of row.entries()) {
      const b=prev[i];
      if(!a.parked) {
        const vx=a.v*Math.cos(a.heading), vz=a.v*Math.sin(a.heading);
        const dv=Math.hypot(vx-(b.v||0)*Math.cos(b.heading||0),vz-(b.v||0)*Math.sin(b.heading||0));
        assert(dv<=(a.vehicle ? .65 : a.cart ? 1.25 : 1.65)*dt+1e-7,name+" acceleration "+tick);
        assert(Math.hypot(a.x-b.x-vx*dt,a.z-b.z-vz*dt)<1e-8,"slide");
        if(tick) assert(Math.abs(wrap(a.heading-b.heading))<=(a.vehicle ? .72 : a.cart ? 1.45 : 2.4)*dt+1e-7,"yaw");
      }
      for(let j=i+1;j<row.length;j++) {
        const other=row[j];
        for(const p of parts(a)) for(const q of parts(other)) {
          const d=gap(p,q);
          min=Math.min(min,d);
          assert(d>=0,name+" overlap "+tick);
          if(a.vehicle && a.v>.01) assert(d>=1,name+" vehicle clearance "+tick);
        }
        if(name==="lanes" && i%2!==j%2 && (a.x-other.x)*(b.x-prev[j].x)<=0) {
          meetings++;
          if((i%2?-1:1)*(a.z-other.z)>0) right++;
        }
      }
    }
    prev=row;
  }
  // The only constrained pedestrian pass is beside a cart in the CAD aisle.
  const required = name === "squeeze" ? .05 : name === "lift" ? 1 : .45;
  assert(min >= required, name+" surface gap "+min+" below "+required);
  for(const a of prev) if(!a.parked) assert(dist(a,a.goal)<.02,name+" stalled "+a.id);
  if(name==="lanes") assert(meetings===25 && right/meetings>.9,"keep right");
  if(name==="packing") for(let i=1;i<prev.length;i++) {
    const d=dist(prev[i],prev[i-1]);
    assert(d>=.8 && d<=1.2,"queue spacing");
  }
  if(name==="lift") assert(horns===1 && alerts===0);
  if(name==="squeeze" || name==="lanes") {
    const a=frames.find(row=>Math.abs(row[0].heading)>.08)?.[0];
    assert(a && a.ttc>3.4 && a.ttc<=3.9,name+" late avoidance");
  }
  console.log(name,"min gap",min.toFixed(3),"m",meetings?right+"/"+meetings+" right":"");
}

// Exercise the production adapter, including real lock contention and recovery.
const {TrafficGrid} = require("../src/core/footwear/TrafficGrid");
const grid = new TrafficGrid({supportPoints:["LC","CC","RC"].map((label,i)=>({
  label:label+"-01", x:-5+i*10,y:0})),T:{x:x=>x,z:z=>z}});
const route=[{x:-5,z:0,stopIndex:-1},{x:-2,z:0,stopIndex:0},{x:-5,z:0,stopIndex:-1}];
grid.walk("P",-5,0,route[1],[],dt,1.15,false,route,1);
assert(grid.tryStepPicker("P",-3.9,0,-3.8,0,route,1,dt).allowed);
assert(!grid.requestForkliftAisle("FL","L:0",5,0,dt).allowed);
// A refused forklift stays registered as the aisle's waiter, which closes the aisle to new pickers.
assert(grid.getAisle("L:0").forkliftWaiters.has("FL"), "refused forklift registered as waiter");
assert.equal(grid.tryStepPicker("Q",4,0,3.8,0,route,1,dt).reason, "forklift FL in aisle");
assert(grid.walk("Q",5,0,route[1],[],dt,1.15).yielding);
// A turn can end a few centimetres beyond the corridor edge. A worker
// waiting there must still make space for the truck before it can enter.
assert.equal(grid.classify(3.82, 1.75).kind, "open");
assert(grid.walk("R",3.82,1.75,route[1],[],dt,1.15).yielding);
grid.releaseAgent("P");
assert(grid.requestForkliftAisle("FL","L:0",5,0,dt).allowed);
assert(!grid.tryStepPicker("Q",4,0,3.8,0,route,1,dt,{hasTrolley:false}).allowed);
grid.releaseForkliftAisle("FL","L:0");
assert(grid.tryStepPicker("Q",4,0,3.8,0,route,1,dt).allowed);
grid.verifyInvariants();
const motion=grid.motion;
motion.state("FL").vx=.5;
for(let i=0;i<3;i++) motion.step({id:"FL",vehicle:true,x:0,z:0},[{id:"Q",x:2.5,z:0,vx:0,vz:0}],{x:7,z:0},dt);
assert.equal(motion.alerts,1,"one beacon per incursion");
console.log("parking, mutual exclusion, re-entry and beacon debounce passed");

// Exclusive aisle cells: two trolleys never hold one 1.5 m aisle cell. P traverses L:0; Q follows it in
// (same direction) and is refused the cell P holds, whatever following and rule F would have done first.
{
  const g = new TrafficGrid({supportPoints:["LC","CC","RC"].map((label,i)=>({label:label+"-01",x:-5+i*10,y:0})),T:{x:x=>x,z:z=>z}});
  const through = [{x:-6,z:0,stopIndex:-1},{x:6,z:0,stopIndex:0},{x:-6,z:0,stopIndex:-1}];
  assert(g.tryStepPicker("P",-4.1,0,-3.8,0,through,1,dt).allowed);
  assert(g.tryStepPicker("P",-3.8,0,-2.0,0,through,1,dt).allowed);
  assert(g.tryStepPicker("P",-2.0,0,-0.5,0,through,1,dt).allowed);
  assert(g.tryStepPicker("Q",-4.1,0,-3.8,0,through,1,dt).allowed, "Q follows P into the aisle");
  assert(g.agentCells.get("P").has(g.classify(-0.6,0).cellKey), "P holds the cell Q steps into");
  const r = g.tryStepPicker("Q",-3.8,0,-0.6,0,through,1,dt);
  assert(!r.allowed && r.reason === "queued behind P", `Q must be refused the aisle cell P holds, got ${JSON.stringify(r)}`);
  g.verifyInvariants();
}
console.log("exclusive aisle cells passed");

// Compare one cruise tick with workers inside the six-metre sensor radius.
function cruisePast(x,z,vz=0) {
  const id="FL-test";
  motion.state(id).vx=2.4;
  motion.state(id).vz=0;
  motion.state(id).heading=0;
  return motion.step({id,x:0,z:0,vehicle:true},[{id:"P",x,z,vx:0,vz}],{x:12,z:0},.25,2.4).travel;
}
const clear=cruisePast(10,0);
assert.equal(cruisePast(-4,0),clear,"receding pedestrian behind the vehicle");
assert.equal(cruisePast(-2.5,0),clear,"pedestrian behind the rear overhang within safe radius");
assert.equal(cruisePast(3,5),clear,"stationary pedestrian clear of the path");
assert(cruisePast(1,2.15)<clear && cruisePast(1,2.15)>.3,"a worker standing close beside the way is passed at walking pace, without stopping");
assert.equal(cruisePast(4,2.15),clear,"fork length must not inflate vehicle width");
assert(cruisePast(3,4.5,-1.5)<clear,"pedestrian approaching the driving lane before rear clears");
assert(cruisePast(5,0)<clear,"worker ahead in the driving lane");
assert(cruisePast(-0.5,1.0)<clear,"worker alongside the truck inside clearance strip");

// Promotion must not steal an occupied table when service finishes out of order.
grid.reset();
for(const id of ["A","B","C","D","E"]) grid.enqueueShared("packing",id);
assert.equal(grid.queueIndex("packing","D"),3);
grid.releaseAgent("B");
assert.equal(grid.queueIndex("packing","C"),2);
assert.equal(grid.queueIndex("packing","D"),1);
assert.equal(grid.queueIndex("packing","E"),3);
const spots=Array.from({length:5},(_,i)=>grid.packingQueueSpot(i+3));
for(let i=1;i<spots.length;i++) for(let j=0;j<i;j++) assert(dist(spots[i],spots[j])>=.8);
assert.notDeepEqual(simulate("lanes",42).frames[30],simulate("lanes",43).frames[30]);
console.log("table promotion and seed variation passed");

// Waiting beside an aisle mouth, the queue for an aisle, corridor passing, staging
{
  const g2 = new TrafficGrid({
    supportPoints: ["LC", "CC", "RC"].flatMap((label, i) => [0, 1].map((r) => ({ label: `${label}-0${r + 1}`, x: [-5, 5, 23][i], y: r * 6 }))),
    T: { x: (x) => x, z: (z) => z },
    io: { x: 5, z: 6 },
    zone: { x0: 6.8, x1: 15.5, z0: 7.6, z1: 13.6 },
  });
  // A works L:0, so Q, at the CC corridor (x=5), waits beside the mouth: neither it nor its trolley in the aisle's way.
  assert(g2.tryStepPicker("A", -4.5, 0, -3.8, 0, [{ x: -5, z: 0, stopIndex: -1 }, { x: 0, z: 0, stopIndex: 0 }, { x: -5, z: 0, stopIndex: -1 }], 1, dt).allowed);
  const routeQ = [{ x: 5, z: 2, stopIndex: -1 }, { x: 2, z: 0, stopIndex: 0 }, { x: 5, z: 0, stopIndex: -1 }];
  let qx = 5, qz = 2;
  for (let i = 0; i < 40; i++) {
    const r = g2.walk("Q", qx, qz, routeQ[1], [], dt, 1.15, false, routeQ, 1);
    assert(r.yielding);
    qx = r.nx; qz = r.nz;
  }
  const qt = g2.motion.state("Q").trolley;
  assert(Math.abs(qz) > 0.735 + 0.28 && Math.abs(qt.z) > 0.735 + 0.33, `the waiter stands in the mouth of the aisle: body z ${qz.toFixed(2)}, trolley z ${qt.z.toFixed(2)}`);

  // Rule F: waiters for an aisle enter in arrival order, whichever end they wait at. Q comes to
  // the CC end first, R to the LC mouth later; when A leaves, R
  // (ticked first) is refused in Q's favour and Q enters. A member that stops renewing lapses after 2 s.
  g2.reset();
  let now = 0;
  const tickNow = () => { now += dt; g2.now = now; g2.detectAndResolveDeadlocks(); };
  const routeA = [{ x: -5, z: 0, stopIndex: -1 }, { x: 0, z: 0, stopIndex: 0 }, { x: -5, z: 0, stopIndex: -1 }];
  assert(g2.tryStepPicker("A", -4.5, 0, -3.8, 0, routeA, 1, dt).allowed);
  qx = 5; qz = 2;
  for (let i = 0; i < 40; i++) {
    tickNow();
    const r = g2.walk("Q", qx, qz, routeQ[1], [], dt, 1.15, false, routeQ, 1);
    assert(r.yielding, "Q waits while A works the aisle");
    qx = r.nx; qz = r.nz;
  }
  const routeR = [{ x: -5, z: 0, stopIndex: -1 }, { x: -2, z: 0, stopIndex: 0 }, { x: -5, z: 0, stopIndex: -1 }];
  for (let i = 0; i < 8; i++) {
    tickNow();
    assert(!g2.tryStepPicker("R", -4.0, 0, -3.8, 0, routeR, 1, dt).allowed, "R waits while A works the aisle");
    const r = g2.walk("Q", qx, qz, routeQ[1], [], dt, 1.15, false, routeQ, 1);
    qx = r.nx; qz = r.nz;
  }
  assert.deepEqual(g2.getAisle("L:0").pickerQueue, ["Q", "R"], "Q queued ahead of the later arrival R");
  g2.releaseAgent("A");
  tickNow();
  assert(!g2.tryStepPicker("R", -4.0, 0, -3.8, 0, routeR, 1, dt).allowed, "R must not overtake Q");
  assert.equal(g2.waitState.get("R").reason, "aisle queue (Q)");
  const rq = g2.walk("Q", qx, qz, routeQ[1], [], dt, 1.15, false, routeQ, 1);
  assert(!rq.yielding, "Q goes on once A is out");
  const entered = g2.tryStepPicker("Q", 4.0, 0, 3.8, 0, routeQ, 1, dt).allowed;
  assert(entered, "Q, first in arrival order, enters");
  // Lapse: a head that stops waiting for the aisle (gone elsewhere) does not hold the queue past 2 s.
  g2.reset(); now = 0; g2.now = 0;
  assert(g2.tryStepPicker("A", -4.5, 0, -3.8, 0, routeA, 1, dt).allowed);
  tickNow();
  assert(!g2.tryStepPicker("S", 4.0, 0, 3.8, 0, routeQ, 1, dt).allowed);
  assert(!g2.tryStepPicker("R", -4.0, 0, -3.8, 0, routeR, 1, dt).allowed);
  g2.releaseAgent("A");
  const sLast = now;
  while (now - sLast < 1.9) { tickNow(); assert(!g2.tryStepPicker("R", -4.0, 0, -3.8, 0, routeR, 1, dt).allowed, "S still holds its place within 2 s"); }
  let rIn = false;
  while (now - sLast < 2.5 && !rIn) { tickNow(); rIn = g2.tryStepPicker("R", -4.0, 0, -3.8, 0, routeR, 1, dt).allowed; }
  assert(rIn, "S lapsed after QUEUE_GRACE and R entered");
  console.log("aisle entry in arrival order and queue lapse passed");

  // A waiter beside a mouth that a peer has been held behind ("queued behind", recorded by the sim) for over
  // CROWD_SECONDS leaves 0.6 m more room, and then stays there: nobody walks to and fro while it waits.
  {
    g2.reset(); g2.now = 0;
    assert(g2.tryStepPicker("A", -4.5, 0, -3.8, 0, routeA, 1, dt).allowed);
    let px = 5, pz = -1.5;
    const routeP = [{ x: 5, z: -1.5, stopIndex: -1 }, { x: 2, z: 0, stopIndex: 0 }, { x: 5, z: 0, stopIndex: -1 }];
    const settle = () => { for (let i = 0; i < 400; i++) { g2.now += dt; const r = g2.walk("P", px, pz, routeP[1], [], dt, 1.15, false, routeP, 1); px = r.nx; pz = r.nz; } };
    settle();
    const home = pz;
    g2.recordWait("X", 5.2, 0.9, 1.5, "P", "queued behind P");
    settle();
    const moved = home - pz;
    assert(Math.abs(moved - 0.6) <= 0.12, `a waiter somebody is held behind leaves 0.6 m more room (moved ${moved.toFixed(3)} m)`);
    g2.clearWait("X");
    settle();
    assert(Math.abs(home - pz - moved) < 1e-9, "the waiter stays where it is once the held peer moves on");
  }
  console.log("waiter makes room for somebody held behind it passed");

  // Opposing carts along CC corridor use full usable width (>0.55 m from centreline) to pass cleanly.
  g2.reset();
  const rNorth = [{ x: 5, z: 0, stopIndex: -1 }, { x: 5, z: 6, stopIndex: -1 }];
  const rSouth = [{ x: 5, z: 6, stopIndex: -1 }, { x: 5, z: 0, stopIndex: -1 }];
  let nPos = { x: 5, z: 0 }, sPos = { x: 5, z: 6 }, maxSpread = 0;
  for (let i = 0; i < 120; i++) {
    const snap = g2.motion.snapshot([
      { id: "P1", x: nPos.x, z: nPos.z },
      { id: "P2", x: sPos.x, z: sPos.z },
    ]);
    const mn = g2.walk("P1", nPos.x, nPos.z, rNorth[1], snap, dt, 1.15, false, rNorth, 1);
    const ms = g2.walk("P2", sPos.x, sPos.z, rSouth[1], snap, dt, 1.15, false, rSouth, 1);
    nPos = { x: mn.nx, z: mn.nz };
    sPos = { x: ms.nx, z: ms.nz };
    maxSpread = Math.max(maxSpread, Math.abs(nPos.x - 5), Math.abs(sPos.x - 5));
  }
  assert(maxSpread > 0.56 && maxSpread <= 0.87 + 1e-6, `Expected corridor passing to use >0.55m within 0.87m, got ${maxSpread.toFixed(3)}`);

  // Staging zone geometry: open floor south of packing tables, east of green walkway, >= 1.5 m grid.
  const stg = g2.stagingZone();
  const slots = Array.from({ length: 8 }, (_, i) => g2.stagingSpot(i));
  for (let i = 0; i < slots.length; i++) {
    const sp = slots[i];
    assert.equal(g2.classify(sp.x, sp.z).kind, "open", `Staging slot ${i} must be open floor`);
    assert(sp.z > g2.zone.z1 + 0.5, "Staging slot must be south of packing zone");
    assert(sp.x > g2.zone.x0 + 0.5, "Staging slot must be east of pedestrian walkway");
    assert(g2.isInStaging(sp.x, sp.z));
    for (let j = i + 1; j < slots.length; j++) {
      assert(dist(sp, slots[j]) >= 1.5 - 1e-6, `Staging slots ${i},${j} must be >= 1.5m apart`);
    }
  }
  assert(stg.x0 > g2.zone.x0 + 0.3);

  // Off-route staging peers must not slow down or deflect main-route pickers.
  const { Movement } = require("../src/core/sim/movement");
  const mFree = new Movement(9173), mOff = new Movement(9173);
  mFree.state("M1").vx = 1.15; mFree.state("M1").heading = 0;
  mOff.state("M1").vx = 1.15; mOff.state("M1").heading = 0;
  const freeStep = mFree.step({ id: "M1", x: 0, z: 0, cart: true }, [], { x: 5, z: 0 }, 0.25, 1.15);
  const offRouteStep = mOff.step({ id: "M1", x: 0, z: 0, cart: true }, [{ id: "S1", x: 1.0, z: 0, vx: 0, vz: 0, offRoute: true }], { x: 5, z: 0 }, 0.25, 1.15);
  assert.equal(offRouteStep.travel, freeStep.travel, "Off-route staging peer must not slow main-route walker");
  assert.equal(offRouteStep.nz, freeStep.nz, "Off-route staging peer must not deflect main-route walker");

  // Mutual right-of-way: loaded cart takes precedence over empty cart on a corner crossing.
  let z1 = { id: "Z1", x: -2.5, z: 0, cart: true, load: 0 };
  let z2 = { id: "Z2", x: 0, z: -2.5, cart: true, load: 2 };
  g2.motion.state("Z1").ux = 1; g2.motion.state("Z1").uz = 0; g2.motion.state("Z1").vx = 1.15; g2.motion.state("Z1").heading = 0;
  g2.motion.state("Z2").ux = 0; g2.motion.state("Z2").uz = 1; g2.motion.state("Z2").vz = 1.15; g2.motion.state("Z2").heading = Math.PI / 2;
  let rEmpty, rLoaded;
  for (let i = 0; i < 4; i++) {
    const snap = g2.motion.snapshot([z1, z2]);
    rEmpty = g2.motion.step(z1, snap, { x: 4, z: 0 }, 0.25, 1.15);
    rLoaded = g2.motion.step(z2, snap, { x: 0, z: 4 }, 0.25, 1.15);
    z1.x = rEmpty.nx; z1.z = rEmpty.nz;
    z2.x = rLoaded.nx; z2.z = rLoaded.nz;
  }
  assert(rEmpty.travel < rLoaded.travel, `Empty cart must yield to loaded cart (${rEmpty.travel.toFixed(3)} vs ${rLoaded.travel.toFixed(3)})`);
  console.log("corridor width/pocket, staging geometry, off-route isolation, and corner right-of-way passed");
}

// Lowering the picker count mid-trip (defect 5): a picker beyond the new count that is out on a trip keeps
// moving until it is back at staging and idle, is counted by activePickerCount meanwhile, and gets no new trip.
{
  const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../src/core/sim");
  const data = require("../data/footwear.json");
  const { demand, waves, skus } = require("../data/waves.json");
  const cad = require("../data/cad_layout.json");
  const layout = buildHeadlessLayout(data, "CLASS-BASED", cad);
  const sim = new WarehouseSim({ locs: layout.locs, refs: data.refs, demand, waves, skus, supportPoints: layout.supportPoints,
    T: layout.T, io: layout.io, zone: layout.zone, bounds: layout.bounds, doorZs: layout.doorZs,
    pickerCount: 6, packStationCount: 4, forkliftCount: 2, realism: { enabled: true, seed: 9173 } });
  while (sim.simTime < 1800 || sim.pickers.slice(2, 6).filter((p) => p.active && p.phase === "travel").length < 2) sim.step(FIXED_DT);
  const cut = sim.pickers.slice(2, 6).filter((p) => p.active);
  const start = new Map(cut.map((p) => [p.id, { x: p.x, z: p.z }]));
  sim.setPickerCount(2);
  assert.equal(sim.activePickerCount(), sim.pickers.slice(0, 6).filter((p) => p.active).length, "activePickerCount must count pickers beyond the count still on a trip");
  const t0 = sim.simTime, done = new Map();
  while (sim.simTime < t0 + 3600 && done.size < cut.length) {
    sim.step(FIXED_DT);
    for (const p of cut) if (!done.has(p.id) && !p.active && (p.phase === "idle" || p.phase === "off_shift")) done.set(p.id, sim.simTime - t0);
    for (const p of sim.pickers.slice(2)) if (done.has(p.id)) assert(!p.active, `${p.id} beyond the picker count was dispatched again`);
  }
  for (const p of cut) {
    const a = start.get(p.id);
    assert(done.has(p.id), `${p.id}, on a trip when the count was lowered, did not finish within 1 h (frozen at ${p.phase}, moved ${Math.hypot(p.x - a.x, p.z - a.z).toFixed(1)} m)`);
  }
  // In setup (cut at the first tick, every picker sets up its first trip) and on break: still stepped.
  const mk = () => new WarehouseSim({ locs: layout.locs, refs: data.refs, demand, waves, skus, supportPoints: layout.supportPoints,
    T: layout.T, io: layout.io, zone: layout.zone, bounds: layout.bounds, doorZs: layout.doorZs,
    pickerCount: 6, packStationCount: 4, forkliftCount: 2, realism: { enabled: true, seed: 9173 } });
  const s1 = mk();
  s1.step(FIXED_DT);
  const inSetup = s1.pickers.slice(2, 6).filter((p) => p.phase === "setup");
  assert(inSetup.length > 0, "no picker beyond the count in setup at the first tick");
  s1.setPickerCount(2);
  while (s1.simTime < 3600 && inSetup.some((p) => p.active)) s1.step(FIXED_DT);
  for (const p of inSetup) assert(!p.active && p.phase !== "setup", `${p.id}, in setup when the count was lowered, did not finish its trip within 1 h (${p.phase})`);
  const s2 = mk();
  let onBreak = null;
  while (s2.simTime < 3 * 3600 && !onBreak) { s2.step(FIXED_DT); onBreak = s2.pickers.slice(2, 6).find((p) => p.phase === "break"); }
  assert(onBreak, "no picker beyond the count went on break within 3 h");
  s2.setPickerCount(2);
  const b0 = s2.simTime;
  while (s2.simTime < b0 + 1800 && onBreak.phase === "break") s2.step(FIXED_DT);
  assert(onBreak.phase !== "break", `${onBreak.id}, on break when the count was lowered, was still on break 30 min later`);
  console.log(`lowered picker count: ${cut.length} pickers beyond it finished their trips (${[...done.values()].map((t) => t.toFixed(0)).join(", ")} s), ${inSetup.length} in setup finished theirs, ${onBreak.id} came back from break after ${(s2.simTime - b0).toFixed(0)} s passed`);
}

// A forklift standing in an aisle wait gives up its route reservation (no route aisles, not granted) and holds
// only its footprint and the stretch into the mouth of the aisle it waits for (step 2.5a-3). Standing means no
// translation and no rotation: from its first still tick. A truck turning in place towards the aisle it waits
// for is still driving (it sweeps its pivot disc, not just its footprint) and keeps its granted route.
{
  const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../src/core/sim");
  const data = require("../data/footwear.json");
  const { demand, waves, skus } = require("../data/waves.json");
  const cad = require("../data/cad_layout.json");
  const layout = buildHeadlessLayout(data, "CLASS-BASED", cad);
  const sim = new WarehouseSim({ locs: layout.locs, refs: data.refs, demand, waves, skus, supportPoints: layout.supportPoints,
    T: layout.T, io: layout.io, zone: layout.zone, bounds: layout.bounds, doorZs: layout.doorZs,
    pickerCount: 8, packStationCount: 4, forkliftCount: 2, realism: { enabled: true, seed: 9173 } });
  const ft = require("../src/core/sim/movement/forkliftTraffic");
  const still = new Map();
  let waits = 0, pivots = 0, dropped = 0;
  const claimed = new Map();
  // 4 h: with the push/pull coupling (step 2.5b-1) the first in-wait pivot of this run comes at 3.1 h.
  while (sim.simTime < 4 * 3600) {
    sim.step(FIXED_DT);
    for (const fl of sim.forklifts) {
      // The route claim shrinks with the route: no aisle the body has left and the rest of the path skips.
      if (fl.routeGranted) {
        const h = ft.worldHeading(fl);
        const live = ft.aislesAhead(sim.traffic, fl.x, fl.z, h, fl.path, fl.pathIdx, Infinity);
        ft.aislesAt(sim.traffic, fl.x, fl.z, h).forEach((a) => live.set(a, 0));
        for (const a of fl.routeAisles) assert(live.has(a), `${fl.id} at t=${sim.simTime} still claims route aisle ${a} it has left`);
        if ((claimed.get(fl.id) || 0) > fl.routeAisles.size) dropped++;
      }
      claimed.set(fl.id, fl.routeGranted ? fl.routeAisles.size : 0);
      const prev = still.get(fl.id);
      const placed = Boolean(fl.waitingAisle && prev && prev.x === fl.x && prev.z === fl.z);
      const n = placed && prev.h === fl.heading ? prev.n + 1 : 0;
      still.set(fl.id, { x: fl.x, z: fl.z, h: fl.heading, n });
      if (placed && prev.h !== fl.heading) {
        pivots++;
        assert(fl.routeGranted, `${fl.id} turning in place towards ${fl.waitingAisle} at t=${sim.simTime} dropped its route reservation mid-pivot`);
        continue;
      }
      if (n < 1) continue;
      waits++;
      assert.equal(fl.routeAisles.size, 0, `${fl.id} waiting for ${fl.waitingAisle} at t=${sim.simTime} still claims route aisles ${[...fl.routeAisles]}`);
      assert(!fl.routeGranted, `${fl.id} waiting for ${fl.waitingAisle} at t=${sim.simTime} keeps its route reservation`);
    }
  }
  assert(waits > 20, `only ${waits} forklift aisle-wait ticks in 4 h: the check did not run`);
  assert(pivots > 0, "no forklift turned in place while waiting for an aisle in 4 h: the pivot check did not run");
  assert(dropped > 10, `only ${dropped} route aisles released while driving in 4 h: the route-claim check did not run`);
  console.log(`forklift aisle wait releases its route reservation (${waits} wait ticks, ${pivots} pivot ticks); route claim shrinks (${dropped} aisles left) passed`);
}

// A forklift redirected while driving keeps its current leg to the next corner (the via) so it does not turn at
// speed; once at rest without a granted route it plans both trunks again from where it stands. Geometry of the
// CLASS-BASED 8P seed 18 stand-off (G1f FL2 667 s): FL2 drives east along z 21.72 towards the east-highway
// corner (30.85, 21.72), gets a pickup at (38.05, -21.08); FL1 is parked at its home (33.56, 21.15, facing
// west), whose footprint lies in the pivot disc of that corner. Both options through the via are refused; from
// rest the central trunk (x 1.86) is granted. Also: segDist is symmetric for a point against a segment.
{
  const { WarehouseSim, buildHeadlessLayout } = require("../src/core/sim");
  const ft = require("../src/core/sim/movement/forkliftTraffic");
  const data = require("../data/footwear.json");
  const { demand, waves, skus } = require("../data/waves.json");
  const cad = require("../data/cad_layout.json");
  const layout = buildHeadlessLayout(data, "CLASS-BASED", cad);
  const sim = new WarehouseSim({ locs: layout.locs, refs: data.refs, demand, waves, skus, supportPoints: layout.supportPoints,
    T: layout.T, io: layout.io, zone: layout.zone, bounds: layout.bounds, doorZs: layout.doorZs,
    pickerCount: 8, packStationCount: 4, forkliftCount: 2, realism: { enabled: true, seed: 18 } });
  const T = sim.traffic, [fl1, fl2] = sim.forklifts;
  const seg = [34.36, 21.15, 32.31, 21.15], pt = [1.86, 21.72, 1.86, 21.72];
  assert(Math.abs(ft.segDist(...seg, ...pt) - ft.segDist(...pt, ...seg)) < 1e-9 && ft.segDist(...seg, ...pt) > 30,
    `segDist point/segment is not symmetric: ${ft.segDist(...seg, ...pt)} vs ${ft.segDist(...pt, ...seg)}`);
  const corner = { x: sim.anchors.eastHighwayX, z: 21.72 };
  Object.assign(fl1, { x: 33.56, z: 21.15, heading: -Math.PI, routeGranted: false, routeAisles: new Set(), path: [], pathIdx: 0 });
  T.setVehicleHold(fl1.id, ft.routeShape(fl1.x, fl1.z, ft.worldHeading(fl1), [], 0));
  Object.assign(fl2, { x: -9.89, z: 21.72, heading: 0, phase: "to_pickup", path: [corner], pathIdx: 0 });
  T.setVehicleHold(fl2.id, ft.routeShape(fl2.x, fl2.z, 0, [], 0));
  Object.assign(T.motion.state(fl2.id), { vx: 1.5, vz: 0 });
  sim.setForkliftRoute(fl2, 38.05, -21.08);
  assert(fl2.routeVia && fl2.pathOptions.every((o) => o[0] === fl2.routeVia), "a redirect while driving keeps the via in both options");
  const fl1Hold = ft.routeShape(fl1.x, fl1.z, ft.worldHeading(fl1), [], 0);
  for (const o of fl2.pathOptions) {
    assert(ft.shapesConflict(ft.routeShape(fl2.x, fl2.z, 0, o, 0), fl1Hold), "setup: every option through the via meets FL1's footprint");
  }
  T.motion.stop(fl2.id); // came to rest (a refused grant stops it)
  sim.driveForklift(fl2, sim.config.forkliftTravelSpeed, 0.25, []);
  assert(fl2.routeGranted, `FL2 at rest without a granted route did not re-plan from where it stands: ${fl2.blockedReason}`);
  assert(!fl2.routeVia && Math.abs(fl2.path[0].x - sim.io.x) < 0.5, `FL2 should take the central trunk, path ${JSON.stringify(fl2.path)}`);
  // Stop-exclusive dispatch: a staging pallet 1.6 m from FL2 standing at its own (seeds 56, 63, 96) is not a free
  // pickup for FL1; one 10 m along is.
  const st = { x: 37.97, z: -21.08 };
  Object.assign(fl2, { x: st.x, z: st.z, heading: 0 });
  T.setVehicleHold(fl2.id, ft.routeShape(st.x, st.z, 0, [], 0));
  assert(!sim.forkliftStopFree(fl1, 36.35, -21.08), "a pickup next to a standing forklift was offered to the other one");
  assert(sim.forkliftStopFree(fl1, 27.97, -21.08) && sim.forkliftStopFree(fl2, 36.35, -21.08), "stop-exclusive dispatch refuses a clear stop");
  console.log("redirected forklift at rest re-plans without the via corner (seed 18 stand-off), segDist symmetric, stop-exclusive dispatch passed");
}

// Forklift against forklift (step 2.5b-1). RANDOM 8P seed 77: FL1 stands in an aisle wait in R:9 with its
// destination at the L:9/R:9 junction; without its intent set FL2 is granted a route into L:9 and neither can
// leave (G1 from 7151 s). CLASS-BASED 8P seed 50: FL2 waits in L:9 for its route home, which the idle FL1
// blocks on one trunk; without the re-plan of both trunks it waits for ever. Neither truck may wait on the
// other for 900 s, and no route may be granted that ends in a later waiter's intent aisle or waited aisle.
{
  const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../src/core/sim");
  const ft = require("../src/core/sim/movement/forkliftTraffic");
  const data = require("../data/footwear.json");
  const { demand, waves, skus } = require("../data/waves.json");
  const cad = require("../data/cad_layout.json");
  for (const [strategy, seed, until] of [["RANDOM", 77, 6600], ["CLASS-BASED", 50, 6600]]) {
    const layout = buildHeadlessLayout(data, strategy, cad);
    const sim = new WarehouseSim({ ...layout, refs: data.refs, demand, waves, skus, pickerCount: 8, packStationCount: 4,
      forkliftCount: 2, realism: { enabled: true, seed } });
    const since = new Map();
    let intents = 0;
    while (sim.simTime < until) {
      const before = new Map(sim.forklifts.map((f) => [f.id, f.routeGranted]));
      const waiting = sim.forklifts.filter((f) => f.intentAisles.size).map((f) => ({ f, intent: new Set(f.intentAisles), wait: f.holdWait, t: f.waitSince }));
      intents += waiting.length;
      sim.step(FIXED_DT);
      for (const fl of sim.forklifts) {
        if (fl.routeGranted && !before.get(fl.id)) {
          const end = fl.path[fl.path.length - 1], prev = fl.path.length > 1 ? fl.path[fl.path.length - 2] : fl;
          const at = ft.aislesAt(sim.traffic, end.x, end.z, Math.atan2(end.z - prev.z, end.x - prev.x));
          for (const w of waiting) {
            if (w.f === fl || (fl.waitSince !== null && w.t !== null && fl.waitSince <= w.t)) continue;
            for (const a of at) assert(!w.intent.has(a) && w.wait !== a, `${strategy} seed ${seed}: ${fl.id} granted a route ending in ${a} at t=${sim.simTime}, in ${w.f.id}'s aisle-wait intent`);
          }
        }
        const r = /^route reserved by (FL\d+)/.exec(fl.blockedReason || "");
        if (!r) { since.delete(fl.id); continue; }
        if (!since.has(fl.id)) since.set(fl.id, sim.simTime);
        assert(sim.simTime - since.get(fl.id) < 900, `${strategy} seed ${seed}: ${fl.id} waits for ${r[1]}'s route reservation since t=${since.get(fl.id)} (forklift deadlock)`);
      }
    }
    assert(intents > 0, `${strategy} seed ${seed}: no forklift stood in an aisle wait: the intent check did not run`);
  }
  console.log("forklift intent set and trunk re-plan: RANDOM 8P seed 77 and CLASS-BASED 8P seed 50 run without a forklift deadlock passed");
}

// Trunk re-plan, constructed (the seed 50 stand-off no longer arises since the picker-forklift yield rule moved
// its trajectory). FL1 leaves L:5 eastwards for its home (33.6, 21.2) on the east trunk; a stand-in occupant of
// R:5 puts it in an aisle wait at the corridor with the rest of that path as its only option. FL2 then parks in
// R:5 (its home slot moved there, so it stays idle) and the occupant leaves. The parked truck is not waiting, so
// there is no wait cycle and the 60 s backstop cannot help: re-planning both trunks from where it stands is FL1's
// only way out (via the centre corridor). FL1 must be home within 300 s.
{
  const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../src/core/sim");
  const data = require("../data/footwear.json");
  const { demand, waves, skus } = require("../data/waves.json");
  const cad = require("../data/cad_layout.json");
  const sim = new WarehouseSim({ ...buildHeadlessLayout(data, "CLASS-BASED", cad), refs: data.refs, demand, waves, skus, pickerCount: 1,
    packStationCount: 4, forkliftCount: 2, realism: { enabled: true, seed: 1 } });
  const T = sim.traffic, [f1, f2] = sim.forklifts;
  const home = sim.anchors.chargerSlots[0];
  f1.x = -10; f1.z = -9.80; f1.heading = 0; f1.phase = "to_home";
  sim.setForkliftRoute(f1, home.x, home.z);
  assert.equal(f1.path[0].x, sim.anchors.eastHighwayX, "trunk fixture: FL1's first route must take the east trunk");
  T.getAisle("R:5").pickers.add("PSTAND");
  let parkedAt = null, replanned = false;
  while (sim.simTime < 300 && !(f1.phase === "idle" && Math.hypot(f1.x - home.x, f1.z - home.z) < 0.5)) {
    sim.step(FIXED_DT);
    if (parkedAt === null && f1.holdWait === "R:5") {
      parkedAt = sim.simTime;
      assert.equal(f1.pathOptions.length, 1, "trunk fixture: an aisle waiter keeps only the rest of its path");
      f2.x = 15; f2.z = -9.80;
      sim.anchors.chargerSlots[1] = { ...sim.anchors.chargerSlots[1], x: 15, z: -9.80 };
    }
    if (parkedAt !== null && sim.simTime >= parkedAt + 0.75 && T.getAisle("R:5").pickers.delete("PSTAND")) void 0;
    if (f1.pathOptions && f1.pathOptions.length > 1 && f1.holdWait) replanned = true;
    assert.equal(f2.phase, "idle", "trunk fixture: FL2 must stay parked");
  }
  assert(parkedAt !== null, "trunk fixture: FL1 never stood in the aisle wait for R:5");
  assert(f1.phase === "idle" && Math.hypot(f1.x - home.x, f1.z - home.z) < 0.5, `trunk fixture: FL1 not home by 300 s (at ${f1.x.toFixed(1)}, ${f1.z.toFixed(1)}: ${f1.blockedReason})`);
  assert(replanned, "trunk fixture: FL1 did not re-plan both trunks");
  console.log(`trunk re-plan: aisle waiter refused by a parked forklift re-plans both trunks and is home at t=${sim.simTime} s passed`);
}

// Intent set, constructed (the seed 77 stand-off no longer arises since the refuge walk keeps to the aisle axis).
// FL1 leaves L:5 for a spot in R:8 at (20, -0.80) on the east trunk; a stand-in occupant of R:5 puts it in an
// aisle wait at the corridor, so its intent set is {L:5, R:5, R:8}. FL2 is then sent to (12, -0.80), deeper in
// R:8, and parks there (its home slot moved there). Without the intent check FL2 is granted, parks in the aisle
// FL1 still has to enter and FL1 waits for ever (FL2 is not waiting: no cycle, no backstop). FL1 must reach its
// spot within 300 s, and no route may be granted that ends in a waiting forklift's intent set.
{
  const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../src/core/sim");
  const ft = require("../src/core/sim/movement/forkliftTraffic");
  const data = require("../data/footwear.json");
  const { demand, waves, skus } = require("../data/waves.json");
  const cad = require("../data/cad_layout.json");
  const sim = new WarehouseSim({ ...buildHeadlessLayout(data, "CLASS-BASED", cad), refs: data.refs, demand, waves, skus, pickerCount: 1,
    packStationCount: 4, forkliftCount: 2, realism: { enabled: true, seed: 1 } });
  const T = sim.traffic, [f1, f2] = sim.forklifts;
  const spot = { x: 20, z: -0.80 };
  f1.x = -10; f1.z = -9.80; f1.heading = 0; f1.phase = "to_home";
  sim.setForkliftRoute(f1, spot.x, spot.z);
  T.getAisle("R:5").pickers.add("PSTAND");
  let at = null, reached = false;
  while (sim.simTime < 300 && !reached) {
    const intent = f1.intentAisles.size ? new Set(f1.intentAisles) : null;
    const before = f2.routeGranted;
    sim.step(FIXED_DT);
    if (intent && f2.routeGranted && !before) {
      const end = f2.path[f2.path.length - 1], prev = f2.path.length > 1 ? f2.path[f2.path.length - 2] : f2;
      for (const a of ft.aislesAt(T, end.x, end.z, Math.atan2(end.z - prev.z, end.x - prev.x))) {
        assert(!intent.has(a), `intent fixture: FL2 granted a route ending in ${a} at t=${sim.simTime}, in FL1's aisle-wait intent`);
      }
    }
    if (at === null && f1.holdWait === "R:5") {
      at = sim.simTime;
      assert(f1.intentAisles.has("R:8"), "intent fixture: R:8 is not in FL1's intent set");
      sim.anchors.chargerSlots[1] = { ...sim.anchors.chargerSlots[1], x: 12, z: -0.80 };
      f2.phase = "to_home";
      sim.setForkliftRoute(f2, 12, -0.80);
    }
    if (at !== null && sim.simTime >= at + 15) T.getAisle("R:5").pickers.delete("PSTAND");
    if (Math.hypot(f1.x - spot.x, f1.z - spot.z) < 0.5) reached = true;
  }
  assert(at !== null, "intent fixture: FL1 never stood in the aisle wait for R:5");
  assert(reached, `intent fixture: FL1 did not reach (20, -0.80) by 300 s (at ${f1.x.toFixed(1)}, ${f1.z.toFixed(1)}: ${f1.blockedReason})`);
  console.log(`intent set: a route ending in an aisle the waiter still has to enter is refused; FL1 reached its spot at t=${sim.simTime} s passed`);
}

// Picker against forklift. Study arm random-tie, seed 1018, training tape (as scripts/research/run_arm.js
// builds it), before the yield rule: P2 stood aside for FL2 from t=805 on open floor north of L:16, but its
// yielding steps never left the aisle's picker set, so FL2 waited "for P2 to clear aisle" while P2 waited for
// FL2 as the aisle's waiting truck: a permanent stall from t=809 (57 lines in the window). The rule: in a
// picker-forklift wait cycle the picker yields; one whose body and trolley are out of the aisle gives the aisle
// up (TrafficGrid.leaveAisleIfOut), so the truck may enter. (1) That state, constructed from the stall record:
// the cycle is resolved in one detection pass and the truck is granted the aisle. (2) The seed 1018 run itself:
// no forklift stands 600 s in the first 1800 s and the 60 s backstop is not needed.
{
  const { FIXED_DT } = require("../src/core/sim");
  const RA = require("./research/run_arm");
  const { buildSim } = require("./research/log_entries");
  const acfg = { ...RA.DEFAULTS, arm: "random-tie", seed: 1018, tape: "train" };
  const build = () => {
    const built = RA.buildArmPolicy(acfg, {});
    return buildSim({ strategy: acfg.strategy, pickers: acfg.pickers, seed: acfg.seed, hours: acfg.hours, realism: true,
      forklifts: acfg.forklifts, packers: acfg.packers, tape: acfg.tape, tapeDays: acfg.tapeDays }, null,
    { realism: built.realism, dispatchPolicy: built.policy }).sim;
  };
  {
    const g = build().traffic;
    const aisle = g.getAisle("L:16");
    const at = { x: -22.03, z: 26.0 }, trolley = { x: -22.03, z: 27.0, heading: Math.PI / 2 };
    assert.notEqual(g.classify(at.x, at.z).aisleId, "L:16", "fixture: P2 must stand outside L:16");
    assert.notEqual(g.classify(trolley.x, trolley.z).aisleId, "L:16", "fixture: P2's trolley must stand outside L:16");
    aisle.pickers.add("P2"); aisle.dir = 1; aisle.mode = "transit";
    g.agentAisle.set("P2", { aisleId: "L:16", cz: g.classify(-22.03, 24.71).cz });
    g.motion.state("P2").trolley = trolley;
    aisle.forkliftWaiters.add("FL2");
    g.recordWait("FL2", -14.0, 22.5, FIXED_DT, "P2", "waiting for P2 to clear aisle");
    g.recordWait("P2", at.x, at.z, FIXED_DT, "FL2", "clear vehicle approach");
    g.detectAndResolveDeadlocks();
    assert(!aisle.pickers.has("P2") && !g.agentAisle.has("P2"), "seed 1018 state: P2 is out of L:16 but still holds it (yield rule)");
    assert.equal(g.pickerVehicleYields, 1, "seed 1018 state: the picker-forklift cycle was not resolved by the picker yielding");
    assert(g.requestForkliftAisle("FL2", "L:16", -14.0, 22.5, FIXED_DT).allowed, "seed 1018 state: FL2 still refused L:16");
  }
  const sim = build();
  const since = new Map();
  while (sim.simTime < 1800) {
    sim.step(FIXED_DT);
    for (const fl of sim.forklifts) {
      if (!fl.isBlocked) { since.delete(fl.id); continue; }
      if (!since.has(fl.id)) since.set(fl.id, sim.simTime);
      assert(sim.simTime - since.get(fl.id) < 600, `random-tie seed 1018: ${fl.id} stands since t=${since.get(fl.id)} (${fl.blockedReason})`);
    }
  }
  assert.equal(sim.traffic.vehicleCycleBackoffs, 0, "random-tie seed 1018: a picker-forklift cycle was left to the 60 s backstop");
  console.log("picker yields to forklift: seed 1018 stall state resolved by the picker giving L:16 up; random-tie seed 1018 runs 1800 s without a stall passed");
}

// The picker and its trolley as one rig (movement/cart.js), CLASS-BASED 8P seed 1: the trolley stays where it is
// while the picker walks round to the other end of it, the picker is always at the bar (1.02 m from the middle along
// the trolley, no further to the side than it can lean), and neither ever moves further in a tick than pushing does.
{
  const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../src/core/sim");
  const data = require("../data/footwear.json");
  const { demand, waves, skus } = require("../data/waves.json");
  const cad = require("../data/cad_layout.json");
  const sim = new WarehouseSim({ ...buildHeadlessLayout(data, "CLASS-BASED", cad), refs: data.refs, demand, waves, skus, pickerCount: 8,
    packStationCount: 4, forkliftCount: 2, realism: { enabled: true, seed: 1 } });
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const last = new Map();
  let reversals = 0, aside = 0, turned = 0, stepped = 0;
  while (sim.simTime < 4700) {
    sim.step(FIXED_DT);
    for (const p of sim.pickers) {
      const st = sim.traffic.motion.states.get(p.id), o = last.get(p.id), T = st && st.trolley;
      if (!T || p.phase !== "travel") { last.delete(p.id); continue; }
      const at = `${p.id} t=${sim.simTime}`, dx = T.x - p.x, dz = T.z - p.z;
      const along = Math.abs(dx * Math.cos(T.heading) + dz * Math.sin(T.heading)), side = Math.abs(-dx * Math.sin(T.heading) + dz * Math.cos(T.heading));
      assert(along > 1.02 - 0.36 && along < 1.02 + 0.01 && side < 0.72, `${at}: not at the bar (${along.toFixed(2)} m along, ${side.toFixed(2)} m to the side)`);
      if (o) {
        const step = Math.hypot(T.x - o.x, T.z - o.z), turn = Math.abs(wrap(T.heading - o.h));
        turned = Math.max(turned, turn); stepped = Math.max(stepped, step);
        if (st.rev && o.rev) assert(step < 1e-9 && turn < 1e-9, `${at}: the trolley moved while the picker turned round`);
        if (o.rev && !st.rev) reversals++;
      }
      if (/^(aside for|making room)/.test(p.blockedReason || "")) aside++;
      last.set(p.id, { x: T.x, z: T.z, h: T.heading, rev: Boolean(st.rev) });
    }
  }
  assert(turned < 0.65 && stepped < 1.1, `a trolley moved ${stepped.toFixed(2)} m or turned ${turned.toFixed(2)} rad in one tick`);
  assert(reversals > 50 && aside > 50, `only ${reversals} turns at the bar and ${aside} ticks of making room: the case did not arise`);
  console.log(`one rig: CLASS-BASED 8P seed 1 to t=4700 s, ${reversals} turns at the bar, most in a tick ${stepped.toFixed(2)} m and ${turned.toFixed(2)} rad passed`);
}

// Forklift against forklift. Study arm F0, development unit seed 11035 (train tape block, as scripts/research/pilot.js
// runs it), before the end-stand rule: FL2 stood in an aisle wait at (1.82, 17.34) to drop in L:15 (intent set
// {L:15}); at t=1375 FL1 was granted a drop in L:16 because L:16 is not in that set, and lifted at (-16.86, 24.71),
// where its body sits in FL2's drop turn disc. Then FL2's route was refused by FL1's stand and FL1's next route
// (to L:14) by FL2's hold: a permanent forklift cycle, G1 from 2350 s, 161 back-offs of the 60 s backstop.
// The rule (driveForklift, grant loop): a route granted past a waiting truck must end with its end stand
// (footprint and end turn) clear of the waiter's whole remaining route shape, end turn included. Checked here on
// every grant against a waiting truck the grant does not take priority over, and the run must need no back-off.
// Since the walking was rebuilt (2026-12-26) seed 11035 no longer comes to that spot (golden runs and the liveness sweep
// still have it); seed 11003 does: without the rule FL1 is granted a route into the way of FL2 at t=7050.
const END_STAND_SEED = 11003;
{
  const { FIXED_DT } = require("../src/core/sim");
  const { routeShape, shapesConflict, worldHeading } = require("../src/core/sim/movement/forkliftTraffic");
  const RA = require("./research/run_arm");
  const { buildSim } = require("./research/log_entries");
  const acfg = { ...RA.DEFAULTS, arm: "F0", seed: END_STAND_SEED, tape: "train" };
  const built = RA.buildArmPolicy(acfg, {});
  const sim = buildSim({ strategy: acfg.strategy, pickers: acfg.pickers, seed: acfg.seed, hours: acfg.hours, realism: true,
    forklifts: acfg.forklifts, packers: acfg.packers, tape: acfg.tape, tapeDays: acfg.tapeDays }, null,
  { realism: built.realism, dispatchPolicy: built.policy }).sim;
  const pivotOf = (f) => !f.retreat && (f.phase === "to_drop" || f.phase === "to_home" || f.phase === "to_charger");
  const granted = new Map(sim.forklifts.map((f) => [f.id, f.routeGranted]));
  let checked = 0, mutual = null;
  while (sim.simTime < 7200) {
    const before = new Map(sim.forklifts.map((f) => [f.id, { wait: f.intentAisles.size ? f.waitSince : null, x: f.x, z: f.z, h: worldHeading(f), path: f.path, idx: f.pathIdx, pivot: pivotOf(f) }]));
    sim.step(FIXED_DT);
    for (const fl of sim.forklifts) {
      const was = granted.get(fl.id);
      granted.set(fl.id, fl.routeGranted);
      if (was || !fl.routeGranted) continue;
      for (const o of sim.forklifts) {
        const ob = before.get(o.id);
        if (o === fl || ob.wait === null) continue;
        if (fl.waitSince !== null && fl.waitSince < ob.wait) continue; // the earlier waiter keeps its priority
        const end = fl.path[fl.path.length - 1], prev = fl.path.length > 1 ? fl.path[fl.path.length - 2] : fl;
        const stand = routeShape(end.x, end.z, Math.atan2(end.z - prev.z, end.x - prev.x), [], 0, pivotOf(fl));
        checked++;
        assert(!shapesConflict(stand, routeShape(ob.x, ob.z, ob.h, ob.path, ob.idx, ob.pivot)),
          `F0 seed ${END_STAND_SEED} t=${sim.simTime}: ${fl.id} granted a route ending at (${end.x.toFixed(2)}, ${end.z.toFixed(2)}) in the way of waiting ${o.id}'s route`);
      }
    }
    const [a, b] = sim.forklifts;
    const both = a.isBlocked && b.isBlocked && /route reserved by/.test(a.blockedReason || "") && /route reserved by/.test(b.blockedReason || "");
    mutual = both ? (mutual ?? sim.simTime) : null;
    assert(mutual === null || sim.simTime - mutual < 60, `F0 seed ${END_STAND_SEED}: FL1 and FL2 each refused by the other's route since t=${mutual}`);
  }
  assert.equal(sim.traffic.vehicleCycleBackoffs, 0, `F0 seed ${END_STAND_SEED}: a forklift cycle was left to the 60 s backstop`);
  console.log(`end stand clear of the waiter: F0 dev seed ${END_STAND_SEED}, ${checked} grants past a waiting forklift (all clear of its route), no back-off to t=7200 s passed`);
}

// Backstop against a forklift-forklift cycle: the backed-off truck retreats (it does not stand and ask for the same
// route from the same place). Pushed by hand on a truck driving to its stop with a trail: it drives back to a trail
// point at least 3 m away (or home) at once, then re-plans its job route and still arrives at its job stop. A second
// back-off during the retreat (with a partner forklift: a new retreat; without: the 20 s stand) must keep the job
// stop: the job's phase may change only at that stop, never at a retreat point.
{
  const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../src/core/sim");
  const data = require("../data/footwear.json");
  const { demand, waves, skus } = require("../data/waves.json");
  const cad = require("../data/cad_layout.json");
  const layout = buildHeadlessLayout(data, "RANDOM", cad);
  for (const second of [null, "partner", "alone"]) {
    const sim = new WarehouseSim({ ...layout, refs: data.refs, demand, waves, skus, pickerCount: 6,
      packStationCount: 4, forkliftCount: 2, realism: { enabled: true, seed: 1 } });
    const far = (f) => (f.trail || []).some((q) => Math.hypot(q.x - f.x, q.z - f.z) >= 3);
    const ready = (f) => f.routeTo && f.routeGranted && f.phase.startsWith("to_") && f.pathIdx >= 1 && f.path.length - f.pathIdx >= 1 && far(f);
    while (!sim.forklifts.some(ready)) { sim.step(FIXED_DT); assert(sim.simTime < 7200, "retreat fixture: no forklift with a trail on its way"); }
    const fl = sim.forklifts.find(ready), other = sim.forklifts.find((f) => f !== fl);
    const job = { ...fl.routeTo }, phase = fl.phase, tag = `retreat${second ? ` + second back-off (${second})` : ""}`;
    sim.traffic.vehicleBackoffRequests.push({ id: fl.id, others: [other.id] });
    sim.step(FIXED_DT);
    assert(fl.retreat && !fl.backoffUntil, `${tag}: ${fl.id} stood instead of retreating`);
    assert.deepEqual(fl.retreat.resume, job, `${tag}: the job stop to resume is not the one it was driving to`);
    const to = { ...fl.routeTo };
    assert(Math.hypot(to.x - job.x, to.z - job.z) > 1e-6, `${tag}: the retreat target is the job stop`);
    if (second) {
      for (let i = 0; i < 8; i++) sim.step(FIXED_DT);
      assert(fl.retreat, `${tag}: retreat over before the second back-off`);
      sim.traffic.vehicleBackoffRequests.push({ id: fl.id, others: second === "partner" ? [other.id] : [] });
      sim.step(FIXED_DT);
      if (second === "partner") assert(fl.retreat && fl.retreat.resume.x === job.x && fl.retreat.resume.z === job.z, `${tag}: the new retreat lost the job stop`);
      else assert(!fl.retreat && fl.backoffUntil && fl.routeTo.x === job.x && fl.routeTo.z === job.z, `${tag}: the stand does not re-plan to the job stop`);
    } else {
      const t0 = sim.simTime;
      while (fl.retreat) { sim.step(FIXED_DT); assert(sim.simTime - t0 < 300, `${tag}: ${fl.id} did not reach its retreat point (${fl.blockedReason})`); }
      assert(Math.hypot(fl.x - to.x, fl.z - to.z) < 1, `${tag}: ${fl.id} left the retreat at (${fl.x.toFixed(2)}, ${fl.z.toFixed(2)}), not at its point`);
      assert.equal(fl.phase, phase, `${tag}: reaching the retreat point counted as the job's arrival`);
      assert.deepEqual(fl.routeTo, job, `${tag}: the job route was not planned again from the retreat point`);
    }
    const t0 = sim.simTime;
    let at = null;
    while (fl.phase === phase) { at = { x: fl.x, z: fl.z }; sim.step(FIXED_DT); assert(sim.simTime - t0 < 900, `${tag}: ${fl.id} did not reach its job stop (${fl.blockedReason})`); }
    assert(Math.hypot(at.x - job.x, at.z - job.z) < 1, `${tag}: ${fl.id} ended its ${phase} at (${at.x.toFixed(2)}, ${at.z.toFixed(2)}), not at its job stop (${job.x.toFixed(2)}, ${job.z.toFixed(2)})`);
    console.log(`forklift-cycle backstop: ${tag}: ${fl.id} retreats from its ${phase} and ends it at its job stop passed`);
  }
}

// Two forklifts side by side in neighbouring aisle mouths, each inside the other's turn disc: no retreat can be
// reserved, because each starts with a turn. The third back-off in a row reverses one truck out and both go on.
// Found on CLASS-BASED 8P seed 3009 with batchRule near-aisles, stuck for good from t=4694 s. That run no longer comes
// to it, so the third back-off is asked for by hand on a truck with a straight leg behind it.
{
  const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../src/core/sim");
  const { worldHeading } = require("../src/core/sim/movement/forkliftTraffic");
  const data = require("../data/footwear.json");
  const { demand, waves, skus } = require("../data/waves.json");
  const cad = require("../data/cad_layout.json");
  const sim = new WarehouseSim({ ...buildHeadlessLayout(data, "CLASS-BASED", cad), refs: data.refs, demand, waves, skus, pickerCount: 8,
    packStationCount: 4, forkliftCount: 2, realism: { enabled: true, seed: 3009, batchRule: "near-aisles" } });
  const straight = (f) => { // m of its last leg straight behind it
    const from = f.trail && f.trail[f.trail.length - 1], h = worldHeading(f);
    if (!from || !f.routeTo || !f.routeGranted || !f.phase.startsWith("to_") || f.retreat) return 0;
    const dx = f.x - from.x, dz = f.z - from.z;
    return Math.abs(dz * Math.cos(h) - dx * Math.sin(h)) > 0.2 ? 0 : dx * Math.cos(h) + dz * Math.sin(h);
  };
  let fl = null;
  while (!fl) {
    sim.step(FIXED_DT);
    assert(sim.simTime < 5400, "reverse: no truck backed straight out on its third back-off in a row");
    const f = sim.forklifts.find((q) => straight(q) > 6);
    if (!f) continue;
    sim.traffic.vehicleBackoffRequests.push({ id: f.id, others: [sim.forklifts.find((q) => q !== f).id], streak: 3 });
    sim.step(FIXED_DT);
    if (f.reversing) fl = f;
  }
  const h = fl.heading, x = fl.x, z = fl.z, goal = { ...fl.reversing };
  const p = sim.pickers.find((q) => q.active), at = { x: p.x, z: p.z };
  // Someone behind it: it stands and says for whom.
  p.x = fl.x - 2 * Math.cos(-h); p.z = fl.z - 2 * Math.sin(-h);
  sim.reverseStep(fl, FIXED_DT);
  assert(fl.x === x && fl.z === z && fl.blockedReason === `yield to ${p.id}`, "reverse: drove towards a picker behind it");
  Object.assign(p, at);
  const t1 = sim.simTime;
  while (fl.reversing) { sim.step(FIXED_DT); assert.equal(fl.reversing ? fl.heading : h, h, "reverse: the truck turned"); assert(sim.simTime - t1 < 120, "reverse: never finished"); }
  assert(Math.hypot(fl.x - goal.x, fl.z - goal.z) < 0.5, "reverse: did not back out along its own line");
  const trips = fl.tripsDone, t0 = sim.simTime;
  while (fl.tripsDone === trips) { sim.step(FIXED_DT); assert(sim.simTime - t0 < 900, `reverse: ${fl.id} did not finish its job`); }
  assert(sim.traffic.maxBackoffStreak <= 3, "reverse: the cycle came back");
  console.log(`third back-off in a row: ${fl.id} reverses ${Math.hypot(goal.x - x, goal.z - z).toFixed(1)} m straight out and finishes its job passed`);
}

// Wait-cycle backstop on a forklift: a backoff the grid requests reaches the sim and the truck actually backs off
// (it once counted the event while reset() had nulled the sim's handler).
{
  const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../src/core/sim");
  const data = require("../data/footwear.json");
  const { demand, waves, skus } = require("../data/waves.json");
  const cad = require("../data/cad_layout.json");
  const sim = new WarehouseSim({ ...buildHeadlessLayout(data, "RANDOM", cad), refs: data.refs, demand, waves, skus, pickerCount: 6,
    packStationCount: 4, forkliftCount: 2, realism: { enabled: true, seed: 1 } });
  while (!sim.forklifts.some((f) => f.routeTo && f.phase.startsWith("to_"))) sim.step(FIXED_DT);
  const fl = sim.forklifts.find((f) => f.routeTo && f.phase.startsWith("to_"));
  sim.traffic.vehicleBackoffRequests.push({ id: fl.id, others: [] });
  sim.step(FIXED_DT);
  const x = fl.x, z = fl.z;
  sim.step(FIXED_DT);
  assert.equal(fl.blockedReason, "backing off (wait cycle)", `backstop: ${fl.id} did not back off`);
  while (fl.backoffUntil) { sim.step(FIXED_DT); assert(fl.backoffUntil === null || Math.hypot(fl.x - x, fl.z - z) < 1e-6, "backstop: the truck moved while backing off"); }
  console.log(`wait-cycle backstop: ${fl.id} backs off in place for 20 s, then re-plans passed`);
}

// 4-hour, 6-picker full-warehouse rack clearance & in-aisle speed check (seed 9173).
{
  const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../src/core/sim");
  const { buildRackFootprints, bodyRackOverlap, trolleyRackOverlap, TROLLEY_OFFSET } = require("../src/core/sim/movement/rackClearance");
  const data = require("../data/footwear.json");
  const { demand, waves, skus } = require("../data/waves.json");
  const cad = require("../data/cad_layout.json");

  const layout = buildHeadlessLayout(data, "CLASS-BASED", cad);
  const racks = buildRackFootprints(layout.locs);
  assert(racks.length >= 20, `Expected ground-level rack footprints, got ${racks.length}`);

  const sim = new WarehouseSim({
    locs: layout.locs,
    refs: data.refs,
    demand,
    waves,
    skus,
    supportPoints: layout.supportPoints,
    T: layout.T,
    io: layout.io,
    zone: layout.zone,
    bounds: layout.bounds,
    doorZs: layout.doorZs,
    pickerCount: 6,
    packStationCount: 4,
    forkliftCount: 2,
    realism: { enabled: true, seed: 9173 },
  });

  const steps = Math.round((4 * 3600) / FIXED_DT);
  let bodyOverlaps = 0;
  let trolleyOverlaps = 0;
  const inAisleSpeeds = [];
  const prevPhase = new Map();
  const prevPos = new Map();

  for (let t = 0; t < steps; t++) {
    for (let i = 0; i < 6; i++) {
      const p = sim.pickers[i];
      prevPhase.set(p.id, p.phase);
      prevPos.set(p.id, { x: p.x, z: p.z });
    }
    sim.step(FIXED_DT);
    for (let i = 0; i < 6; i++) {
      const p = sim.pickers[i];
      if (!p.active) continue;
      if (bodyRackOverlap(p.x, p.z, racks).pen > 1e-6) bodyOverlaps++;
      const st = sim.traffic.motion.states.get(p.id);
      const tr = st && st.trolley ? st.trolley : {
        x: p.x + TROLLEY_OFFSET * Math.cos(-p.heading),
        z: p.z + TROLLEY_OFFSET * Math.sin(-p.heading),
        heading: -p.heading,
      };
      if (trolleyRackOverlap(tr.x, tr.z, tr.heading, racks).pen > 1e-6) trolleyOverlaps++;

      if (p.phase === "travel" && prevPhase.get(p.id) === "travel" && !p.isBlocked) {
        const cur = sim.traffic.classify(p.x, p.z);
        if (cur.kind === "aisle") {
          const prev = prevPos.get(p.id);
          inAisleSpeeds.push(Math.hypot(p.x - prev.x, p.z - prev.z) / FIXED_DT);
        }
      }
    }
  }

  assert.equal(bodyOverlaps, 0, `Expected 0 body-rack overlaps over 4h 6P run, got ${bodyOverlaps}`);
  assert.equal(trolleyOverlaps, 0, `Expected 0 trolley-rack overlaps over 4h 6P run, got ${trolleyOverlaps}`);
  assert(inAisleSpeeds.length > 1000, "Expected in-aisle travel samples");
  inAisleSpeeds.sort((a, b) => a - b);
  const meanAisle = inAisleSpeeds.reduce((a, b) => a + b, 0) / inAisleSpeeds.length;
  const p50Aisle = inAisleSpeeds[Math.floor(inAisleSpeeds.length * 0.5)];
  assert(meanAisle >= 0.80 && meanAisle <= 1.15, `Expected in-aisle mean speed in [0.80, 1.15] m/s, got ${meanAisle.toFixed(3)}`);
  assert(p50Aisle >= 0.85 && p50Aisle <= 1.20, `Expected in-aisle p50 speed in [0.85, 1.20] m/s, got ${p50Aisle.toFixed(3)}`);
  console.log(`4h 6P rack clearance passed (body=0, trolley=0, in-aisle mean=${meanAisle.toFixed(3)} p50=${p50Aisle.toFixed(3)} m/s)`);
}
