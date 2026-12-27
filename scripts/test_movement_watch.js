"use strict";
// Does the watch of the liveness sweep (scripts/lib/movementWatch.js) report what it is there for? A run is put wrong by
// hand, one thing at a time; the code for it, and only that one, must come up. The same run left alone reports nothing.
//   node scripts/test_movement_watch.js
const assert = require("node:assert/strict");
const {create} = require("./session");
const {FIXED_DT} = require("../src/core/sim");
const {start} = require("./lib/scene");
const {createMovementWatch,occupancyWait} = require("./lib/movementWatch");
const {bodyOf} = require("../src/core/sim/movement/cart");

const sim = create(start("original"));
while (sim.simTime < 1200) sim.step(FIXED_DT);
const men = sim.pickers.filter(p=>p.active && sim.traffic.motion.states.get(p.id)?.trolley), [p,q] = men, [f,g] = sim.forklifts;
assert.ok(q && g,"two pickers and two trucks on the floor");
const trolley = m=>sim.traffic.motion.state(m.id).trolley;
// The rig of a picker, to another place in one go.
function put(m, x, z, h) { const T = trolley(m), b = bodyOf(x,z,h); T.x = x; T.z = z; T.heading = h; m.x = b.x; m.z = b.z; }
// Everybody far apart on the open floor south of the parked trolleys, where nothing stands.
const floor = [[-10,30],[-6,30],[-2,30],[2,30]], away = ()=>{
  men.forEach((m,i)=>put(m,...floor[i],0));
  p.phase = "travel";
  sim.forklifts.forEach((v,i)=>{ v.x = 33+4*i; v.z = 27; v.heading = 0; });
};
const {lcX, aisleZs, packTables:[table]} = sim.traffic;
const wrong = {
  nothing: ()=>{},
  C: ()=>put(q,-10,30.5,0),
  K: ()=>put(p,table.x,table.z,0),
  J: ()=>put(p,-10,31,0),
  X: ()=>put(p,-10,45,0),
  D: ()=>{},
  P: ()=>{ f.x = -10; f.z = 30; },
  V: ()=>{ g.x = f.x; g.z = f.z; },
  S: ()=>Object.assign(p,{phase:"transfer",waypoints:[{x:5,z:3}],step:0}),
  L: ()=>{ f.x = lcX+10; f.z = aisleZs[5]; },
  "J, no trolley": ()=>{ sim.traffic.motion.state(p.id).trolley = undefined; }
};
for (const [code,go] of Object.entries(wrong)) {
  const watch = createMovementWatch({checkLocks:true,checkForkliftGap:true,checkPlaces:true});
  away();
  watch.tick(sim,FIXED_DT);
  go();
  if (code[0] !== "J" && code !== "S") watch.places.clear(); // somebody put somewhere has jumped as well
  watch.tick(sim,FIXED_DT);
  if (code === "D") for (let i = 0; i < 14; i++) { put(p,-10+(i%2 ? .1 : 0),30,0); watch.tick(sim,FIXED_DT); }
  const seen = [...["C","K","J","X","D","S"].filter(c=>watch.found[c].ticks),...(watch.personHitTicks ? ["P"] : []),...(watch.gapViolationTicks ? ["V"] : []),...(watch.lockViolationTicks ? ["L"] : [])];
  assert.deepEqual(seen,code === "nothing" ? [] : [code[0]],code+" was put in, seen: "+seen.join());
  console.log("ok",code);
}

// Waiting in an aisle for somebody at work there is no stall, however many stand in between; waiting for one who does
// nothing, for one in another aisle or in a ring is. blocks: who waits for whom, inAisle: who is in it, at: last pick (now 1000).
for (const [name,blocks,inAisle,at,occupant] of [
  ["right behind",{A:"W"},"AW",{W:990},"W"],
  ["third in line",{A:"B",B:"W"},"ABW",{W:990},"W"],
  ["behind one who does nothing",{A:"B",B:"W"},"ABW",{W:800},null],
  ["held by one outside",{A:"B",B:"W"},"AB",{W:990},null],
  ["in a ring",{A:"B",B:"C",C:"B"},"ABC",{},null],
  ["in a ring with itself, while it picked just now",{A:"B",B:"A"},"AB",{A:990},null]
]) {
  const traffic = {waitState:new Map(Object.entries(blocks).map(([id,blockedBy])=>[id,{blockedBy}])),aisles:new Map([["X",{pickers:new Set(inAisle)}]]),agentQueuedAisle:new Map()};
  const wait = occupancyWait({traffic,forklifts:[]},{id:"A",stopCursor:0},1000,new Map(Object.entries(at)));
  assert.equal(wait && wait.occupant,occupant,name);
  console.log("ok waiting",name);
}
