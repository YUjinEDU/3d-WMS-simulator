"use strict";
// Random overlapping disturbances under random work rules, each run beside the same run without the disturbances.
//   node scripts/test_disruption_mix.js [from] [to]     150 simulated minutes per run, about 5 s per number
// Nothing may be stuck at the end, every pair is accounted for, every event has recovered, and the run replays.
// A failure of the undisturbed control is an engine fault that the disturbances did not cause.
const assert = require("node:assert/strict");
const {create, reproduce} = require("./session");
const {Recording} = require("../src/core/session/recording");
const {FIXED_DT, unitLedger} = require("../src/core/sim");
const {RULES} = require("../src/core/sim/planning/workRules");
const {createMovementWatch} = require("./lib/movementWatch");
const version = require("./model_version");
const MIN = 60/FIXED_DT;

function random(a) { // mulberry32
  return () => {
    a = a+0x6D2B79F5 | 0;
    let t = Math.imul(a^a>>>15,1|a);
    t = t+Math.imul(t^t>>>7,61|t)^t;
    return ((t^t>>>14)>>>0)/4294967296;
  };
}
function events(sim, r, pick) {
  const aisles = [...new Set(sim.locs.filter(l=>Math.abs(sim.T.z(l.aisleY)-sim.io.z) > 1).map(l=>sim.traffic.aisleIdAt(l.sx,sim.T.z(l.aisleY))).filter(Boolean))];
  const targets = {aisle:aisles, picker:sim.pickers.slice(0,sim.pickerCount).map(p=>p.id), forklift:sim.forklifts.map(f=>f.id),
    station:sim.packStations.slice(0,sim.packStationCount).map(s=>s.id), stock:[...sim.trueInventory.sku.keys()]};
  return Array.from({length:7},()=>{
    const kind = pick(["aisle","aisle","picker","picker","forklift","station","stock","burst","wms","lag"]), start = Math.floor((8+r()*37)*MIN);
    return {kind, start, ...(kind !== "burst" && {end:start+Math.floor((2+r()*18)*MIN)}), ...(targets[kind] && {target:pick(targets[kind])}),
      ...(kind === "stock" && {amount:1+Math.floor(r()*30)}), ...(kind === "burst" && {amount:1+Math.floor(r()*3)}),
      ...(kind === "lag" && {amount:30+Math.floor(r()*150)})};
  });
}
function run(n, disturbed) {
  const r = random(n*7919), pick = a=>a[Math.floor(r()*a.length)], settings = {
    packFlow:n%3 ? "handled" : "direct",
    ...(n%3 === 1 && {scanRule:"physical"}),
    ...(n%4 === 2 && {liftRule:"two-stop"}),
  };
  const initial = {strategy:pick(["RANDOM","CLASS-BASED"]),pickers:pick([4,6,8]),packers:pick([2,4]),forklifts:2,seed:3000+n,stockSeed:3000+n,
    rngMode:"isolated",dispatchPolicy:"shipped",freezePlan:false,fifoBatch:false,settings};
  for (const [key,options] of Object.entries(RULES)) if (r() < .5) settings[key] = Object.keys(options)[1];
  const sim = create(initial), tape = new Recording(sim,initial.strategy), taken = [];
  const watch = createMovementWatch({gridlockSec:600,silentSec:30,checkLocks:true,checkForkliftGap:true});
  if (disturbed) for (const e of events(sim,r,pick)) {
    try { tape.issue(sim,"disrupt",e); taken.push(e); } catch (err) { assert.match(err.message,/겹치는/); }
  }
  for (let i = 0; i < 150*MIN; i++) {
    tape.advance(sim,FIXED_DT,false);
    watch.tick(sim,FIXED_DT);
    if (i%1200 === 0) assert.equal(unitLedger(sim,{ages:false}).closure,0);
  }
  const name = n+(disturbed ? " " : " control ")+JSON.stringify([initial.strategy,initial.pickers,settings,taken]);
  assert.deepEqual([...watch.episodes,...watch.forkliftEpisodes].filter(e=>e.end === null).map(e=>[e.agent,Math.round(e.at),e.reason]),[],"stuck: "+name);
  assert.ok(!watch.g1 || watch.g1.recoveredAt !== null,"gridlock: "+name);
  assert.deepEqual([watch.lockViolationTicks,watch.gapViolationTicks],[0,0],name);
  assert.deepEqual((sim.disruptions?.list || []).filter(e=>e.state !== "recovered").map(e=>e.id+" "+e.kind+" "+e.state),[],"not recovered: "+name);
  if (disturbed && n%4 === 0) assert.equal(reproduce(JSON.parse(JSON.stringify(tape.file(sim,version)))).matched,true,"replay: "+name);
  return [sim.trueInventory.kpi.picked,taken.length];
}
const from = Number(process.argv[2] || 1), to = Number(process.argv[3] || Math.max(from,9));
for (let n = from; n <= to; n++) {
  const [picked,count] = run(n,true), [control] = run(n,false);
  console.log(n,count+" disturbances, picked "+picked+", without them "+control);
}
console.log("Disturbance mix passed");
