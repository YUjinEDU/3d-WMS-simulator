"use strict";
// Same days, two packing flows: `handled` (packers carry their cartons to the bays) against `line` (take-away line and dock
// workers). An engineering comparison of the simulator on development seeds, not a study result. docs/sim/packing-line.md
//   node scripts/compare_packing_flows.js [--seeds=11001-11008] [--hours=4] [--strategy=RANDOM] [--jobs=3]     about 1 min
const {fork} = require("node:child_process");
const {create} = require("./session");
const {FIXED_DT} = require("../src/core/sim");
const {racksForGrid} = require("../src/core/sim/movement/rackClearance");
const {start, depth, box, person, truck} = require("./test_packing_line");
const ARMS = [["handled, 4 packers",{packFlow:"handled"},4],["handled, 5 packers",{packFlow:"handled"},5],["line, 4 packers + 1 dock worker",{packFlow:"line"},4]];
const arg = (k,other)=>process.argv.find(a=>a.startsWith("--"+k+"="))?.slice(k.length+3) ?? other;
const HOURS = Number(arg("hours",4)), STRATEGY = arg("strategy","RANDOM"), middle = (list,q = .5)=>{ const s = [...list].sort((a,b)=>a-b); return s.length ? s[Math.min(s.length-1,Math.floor(q*s.length))] : NaN; };

function measure(arm, seed) {
  const [,settings,packers] = ARMS[arm], sim = create(start({strategy:STRATEGY,pickers:6,packers,seed,stockSeed:seed},settings));
  const aboard = new Map(), people = sim.packStations.slice(0,packers).map(s=>s.packer), last = new Map();
  const racks = racksForGrid(sim.traffic).map(r=>box((r.x0+r.x1)/2,(r.z0+r.z1)/2,0,(r.x1-r.x0)/2,(r.z1-r.z0)/2)), touch = {packers:0,forklifts:0,trolleys:0,racks:0}, jack = [], toLane = [];
  let walked = 0, metres = 0, onJack = null, moving = null;
  for (let i = 0; i < HOURS*3600/FIXED_DT; i++) {
    sim.step(FIXED_DT);
    const all = [...people,...(sim.line ? sim.line.workers : [])];
    people.forEach((w,k)=>{
      const p = last.get(w), d = p ? Math.hypot(w.x-p.x,w.z-p.z) : 0;
      if (d > .01) { walked++; metres += d; }

      last.set(w,{x:w.x,z:w.z});
    });
    all.forEach((w,k)=>{
      const me = person(w), hit = b=>Math.abs(b.x-w.x) < 5 && Math.abs(b.z-w.z) < 5 && depth(me,b) > .05;
      if (all.slice(0,k).some(o=>hit(person(o)))) touch.packers++;
      if (sim.forklifts.some(f=>hit(truck(f)))) touch.forklifts++;
      if (sim.pickers.some(p=>{ const t = p.active && sim.traffic.motion.state(p.id).trolley; return t && hit(box(t.x,t.z,-t.heading,.6,.33)); })) touch.trolleys++;
      if (racks.some(hit)) touch.racks++;
    });
    for (const b of ["bayA","bayB","bayC"]) for (const c of sim.outbound[b].truck.load?.containers || []) if (!aboard.has(c)) aboard.set(c,sim.simTime);
    if (sim.line) for (const w of sim.line.workers) if (w.job === "move" && w.bay === "B" ? !moving : moving && moving.w === w) {
      if (moving) toLane.push(sim.simTime-moving.at);
      moving = moving ? null : {w,at:sim.simTime};
    }
    // One pallet from the lane into the truck, there and back again: from one pallet aboard to the next.
    if (sim.line) { const tr = sim.outbound.bayB.truck; if (tr.phase !== "work") onJack = null; else if (onJack === null || tr.onBoard > onJack.n) { if (onJack && onJack.n) jack.push(sim.simTime-onJack.at); onJack = {n:tr.onBoard,at:sim.simTime}; } }
  }
  const toTruck = {ecom:[],b2b:[]}, toRoad = {ecom:[],b2b:[]}, young = c=>c.packedAt > sim.simTime-3600;
  for (const [c,at] of aboard) for (const x of c.cartons) if (!young(x)) toTruck[x.channel].push(at-x.packedAt);
  for (const m of sim.outbound.manifests) for (const c of m.containers) for (const x of c.cartons) if (!young(x)) toRoad[x.channel].push(m.departedAt-x.packedAt);
  const k = sim.getKpis(), hours = n=>n*FIXED_DT/3600;
  return {arm,seed,picked:sim.trueInventory.kpi.picked,cartons:sim.packing.cartonsPacked,orders:k.wms.ordersShipped,trucks:sim.outbound.manifests.length,
    walkHours:hours(walked),allHours:hours(walked)+(sim.line ? sim.line.workers.reduce((n,w)=>n+w.walkSec,0)/3600 : 0),km:metres/1000,share:100*hours(walked)/packers/HOURS,wait:k.line ? k.line.lineWaitSec/60 : 0,dock:k.line ? k.line.dockBusyPct : NaN,
    parcel:middle(toTruck.ecom)/60,store:middle(toTruck.b2b)/60,parcelOut:middle(toRoad.ecom)/60,storeOut:middle(toRoad.b2b)/60,
    ...Object.fromEntries(Object.entries(touch).map(([n,v])=>["touch_"+n,v*FIXED_DT])),jack:middle(jack),toLane:middle(toLane),received:sim.unitFlow.received};
}

if (process.send) process.on("message",([arm,seed])=>process.send(measure(arm,seed)));
else {
  const [from,to] = arg("seeds","11001-11008").split("-").map(Number);
  if (!(from >= 11001 && (to || from) <= 11039)) throw Error("development seeds only: 11001-11039");
  const jobs = [], done = [];
  for (let seed = from; seed <= (to || from); seed++) ARMS.forEach((_,arm)=>jobs.push([arm,seed]));
  const rows = [["pairs picked","picked",0],["cartons packed","cartons",0],["orders shipped","orders",0],["trucks out","trucks",1],["pairs taken in at door A","received",0],
    ["packers walking, h","walkHours",2],["share of the packers' time, %","share",1],["packers and dock worker on foot or with a rig, h","allHours",2],["packers walked, km","km",2],
    ["waited for a gap on the line, min","wait",1],["dock worker busy, %","dock",0],
    ["parcel: packed to aboard, median min","parcel",1],["pallet: packed to aboard, median min","store",1],["parcel: packed to departure, median min","parcelOut",1],["pallet: packed to departure, median min","storeOut",1],
    ["one pallet from the build area to its lane, s","toLane",0],["one pallet from the lane into the truck, there and back, s","jack",0],
    ["people in each other > 5 cm, s","touch_packers",1],["in a forklift, s","touch_forklifts",1],["in a trolley, s","touch_trolleys",1],["in a rack, s","touch_racks",1]];
  const finish = ()=>{
    const mean = (arm,key)=>{ const v = done.filter(r=>r.arm === arm).map(r=>r[key]).filter(Number.isFinite); return v.length ? v.reduce((a,b)=>a+b,0)/v.length : NaN; };
    console.log("Seeds "+from+"-"+(to || from)+", "+HOURS+" h, 6 pickers, "+STRATEGY+", 2 forklifts; mean over the seeds\n");
    console.log("| | "+ARMS.map(a=>a[0]).join(" | ")+" |\n|---|"+ARMS.map(()=>"---:|").join(""));
    for (const [label,key,n] of rows) console.log("| "+label+" | "+ARMS.map((_,a)=>{ const v = mean(a,key); return Number.isFinite(v) ? v.toFixed(n) : "–"; }).join(" | ")+" |");
    console.log("\nper seed, orders shipped: "+ARMS.map((a,k)=>a[0]+" "+done.filter(r=>r.arm === k).sort((x,y)=>x.seed-y.seed).map(r=>r.orders).join(" ")).join("; "));
  };
  for (let n = 0; n < Math.min(Number(arg("jobs",3)),jobs.length); n++) {
    const child = fork(__filename,process.argv.slice(2)), next = ()=>jobs.length ? child.send(jobs.shift()) : child.disconnect();
    child.on("message",r=>{ done.push(r); next(); }).on("exit",code=>{ if (code) process.exit(1); if (!jobs.length && done.length === (to-from+1 || 1)*ARMS.length && !finish.said) { finish.said = true; finish(); } });
    next();
  }
}
