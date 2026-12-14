"use strict";
// Pass a directory containing src/core from a git archive to trace a prior revision.
const path = require("node:path");
const assert = require("node:assert/strict");
const root = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const {WarehouseSim, FIXED_DT:dt, buildHeadlessLayout} = require(path.join(root,"src/core/sim"));
const data = require("../data/footwear.json");
const {demand,waves,skus} = require("../data/waves.json");
const layout = buildHeadlessLayout(data, "CLASS-BASED", require("../data/cad_layout.json"));
const sim = new WarehouseSim({...layout, refs:data.refs, demand,waves,skus,
  pickerCount:6, packStationCount:4, forkliftCount:2, realism:{enabled:true, seed:9173}});
const rows = [], ready = new Map(), active = new Map();
const motion = sim.traffic.motion;
const cruise = 2.4;
const dist = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const inbound = sim.stepInbound.bind(sim);
sim.stepInbound = t => {
  inbound(t);
  for (const p of sim.putawayQueue) if (!ready.has(p)) ready.set(p,sim.simTime);
};
const assign = sim.assignPutaway.bind(sim);
sim.assignPutaway = (f,p) => {
  assign(f,p);
  const row = {id:p.id, fl:f.id, qc:ready.get(p)-p.arrivedAt, queue:sim.simTime-ready.get(p),
    travel:0, turnBrake:0, accel:0, pedWait:0, stops:0, lock:0, lift:0, charge:0,
    metres:0, slowZone:0, near6:0, offPath:0, cruiseM:0, cruiseS:0, total:0};
  active.set(p,row);
};
let tick;
if (motion) {
  const step = motion.step.bind(motion);
  const free = new motion.constructor(9173);
  motion.step = (a,peers,goal,t,pace) => {
    if (!tick || tick.fl !== a.id) return step(a,peers,goal,t,pace);
    const s = motion.state(a.id);
    Object.assign(free.state(a.id),s);
    const clear = free.step(a,[],goal,t,pace);
    const result = step(a,peers,goal,t,pace);
    const len = dist(a,goal) || 1, ux = (goal.x-a.x)/len, uz = (goal.z-a.z)/len;
    const near = peers.filter(b => dist(a,b)<6);
    if (near.length) {
      tick.near6 += result.travel;
      if (!near.some(b => (b.x-a.x)*ux+(b.z-a.z)*uz>0 &&
        Math.abs((b.z-a.z)*ux-(b.x-a.x)*uz)<2.03)) tick.offPath += result.travel;
    }
    const slowed = result.travel < clear.travel - 1e-6;
    const blocked = slowed && result.travel < .01*t;
    if (slowed) {
      tick.pedWait += t;
      tick.slowZone += result.travel;
      if (blocked && !tick.wasStopped) {
        tick.stops++;
        if (process.env.TRACE) console.error(tick.id,sim.simTime,a,goal,peers.filter(p=>dist(a,p)<4));
      }
    }
    tick.wasStopped = blocked;
    const v = result.travel/t, max = pace*(1+.025*Math.sin(s.phase));
    if (!slowed && Math.abs(v-max)<1e-6) { tick.cruiseS+=t; tick.cruiseM+=result.travel; }
    else if (!slowed) {
      if (Math.abs(Math.atan2(Math.sin(s.heading-Math.atan2(uz,ux)),Math.cos(s.heading-Math.atan2(uz,ux))))>.001 ||
          v < tick.lastSpeed-1e-6 || v<.01) tick.turnBrake+=t;
      else tick.accel+=t;
    }
    tick.lastSpeed=v;
    return result;
  };
}
const forklifts = sim.stepForklifts.bind(sim);
sim.stepForklifts = t => {
  const before = sim.forklifts.filter(f=>f.pallet).map(f=>({...f,ref:f}));
  const step = motion && motion.step;
  if (motion) motion.step = (...args) => {
    const f = before.find(f=>f.id===args[0].id);
    tick = f && active.get(f.pallet);
    return step(...args);
  };
  if (process.env.DEBUG && sim.putawayQueue.length && sim.tickCount%120===0) console.log(sim.simTime,sim.putawayQueue.map(p=>p.id).join(),...sim.forklifts.map(f=>[f.service,f.phase,f.x.toFixed(1),f.z.toFixed(1),f.batteryPct.toFixed(0),f.aisleId].join("/")));
  forklifts(t);
  if (motion) motion.step=step;
  for (const f of before) {
    const r=active.get(f.pallet);
    if (f.phase==="wait_aisle") r.lock+=t;
    else if (f.phase==="lift") r.lift+=t;
    else if (f.phase==="charging") r.charge+=t;
    else {
      r.travel+=t;
      let metres=dist(f,f.ref);
      if (!motion) {
        // The older integrator spends leftover step distance around corners.
        metres=0;
        let start=f;
        for (let i=f.pathIdx;i<f.ref.pathIdx;i++) {
          metres+=dist(start,f.path[i]);
          start=f.path[i];
        }
        metres+=dist(start,f.ref);
        if (metres>=cruise*t-1e-5) {r.cruiseM+=metres;r.cruiseS+=t;}
      }
      r.metres+=metres;
    }
    if (f.ref.pallet!==f.pallet) {
      r.total=sim.simTime-f.pallet.arrivedAt;
      assert.equal(r.total,r.qc+r.queue+r.travel+r.lock+r.lift+r.charge);
      rows.push(r);
    }
  }
};
for(let i=0;i<14400/dt;i++) sim.step(dt);
const sum = key => rows.reduce((n,r)=>n+r[key],0);
assert.equal(sum("total"),sim.dockToStockSum);
const keys=Object.keys(rows[0]).filter(k=>!["cruiseM","cruiseS","wasStopped","lastSpeed"].includes(k));
console.log(keys.join(" "));
for(const r of rows) console.log(keys.map(k=>typeof r[k]==="number"?+r[k].toFixed(2):r[k]).join(" "));
console.log("mean -",keys.slice(2).map(k=>(sum(k)/rows.length).toFixed(2)).join(" "));
console.log("cruise",+(sum("cruiseM")/sum("cruiseS")).toFixed(3),
  "slowZone %",+(100*sum("slowZone")/sum("metres")).toFixed(2),
  "near6 %",+(100*sum("near6")/sum("metres")).toFixed(2),
  "effective speed",+(sum("metres")/sum("travel")).toFixed(3));

