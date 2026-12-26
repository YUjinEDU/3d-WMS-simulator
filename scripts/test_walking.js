"use strict";
// Walking with a trolley, under every move rule (docs/sim/movement-behaviour.md): the situations people sort out among
// themselves, one scene each. What lib/scene.js looks at in every tick holds in all of them: nobody overlaps, jumps or
// spins, no trolley is in a rack.
//   node scripts/test_walking.js [part of a name]
const assert = require("node:assert/strict");
const {Scene, depth} = require("./lib/scene");
const {solidsForGrid, tableBlocks, bodyRackOverlap, trolleyRackOverlap, racksForGrid} = require("../src/core/sim/movement/rackClearance");
const {rerouteVisits} = require("../src/core/footwear/routing");
const {clearOf, fromWay} = require("../src/core/sim/movement/aside");

const RULES = ["original","autonomous"];
const inAisle = (s,p,aisle)=>{ const b = s.grid.aisles.get(aisle); return s.grid.aisleIdAt(p.x,p.z) === b.id; };
// Where p stands with its trolley, heading towards h (the trolley's; it pulls it).
function put(s, p, x, z, h) {
  Object.assign(p,{x:x-1.02*Math.cos(h),z:z-1.02*Math.sin(h)});
  p.prevX = p.x; p.prevZ = p.z; p.heading = -h;
  const m = s.grid.motion.state(p.id);
  m.heading = h; m.trolley = {x,z,heading:h}; m.tmode = "push";
}
// It pulls that trolley: the picker stands at the same end of it and looks away from it.
function turnRound(s, p) {
  const m = s.grid.motion.state(p.id);
  m.tmode = "pull"; m.heading = Math.atan2(Math.sin(m.trolley.heading+Math.PI),Math.cos(m.trolley.heading+Math.PI)); p.heading = -m.heading;
}
// Until done(), and no more than a few steps back on the way.
function steady(s, p, done) {
  let back = 0, was = {x:p.x,z:p.z}, step = {x:0,z:0};
  return ()=>{
    const now = {x:p.x-was.x,z:p.z-was.z}, l = Math.hypot(now.x,now.z);
    if (l > .03) { if (now.x*step.x+now.z*step.z < -.5*l*Math.hypot(step.x,step.z)) back++; step = now; }
    was = {x:p.x,z:p.z};
    assert.ok(back < 6,p.id+" turned back "+back+" times by "+s.sim.simTime+" s");
    return done();
  };
}
// Metres walked from now on, and nothing solid touched on the way.
function follow(s, p) {
  // The tables by their own measures, whatever the engine takes for solid.
  const solids = [...solidsForGrid(s.grid),...s.grid.packTables.map(t=>({x0:t.x-1.78,x1:t.x+2.35,z0:t.z-.66,z1:t.z+.7}))], way = {m:0,x:p.x,z:p.z};
  way.look = ()=>{
    way.m += Math.hypot(p.x-way.x,p.z-way.z); way.x = p.x; way.z = p.z;
    const T = s.grid.motion.state(p.id).trolley;
    const [b,c] = [bodyRackOverlap(p.x,p.z,solids).pen,trolleyRackOverlap(T.x,T.z,T.heading,solids).pen];
    assert.ok(b < .02 && c < .02,p.id+" in a table or a wall at "+[s.sim.simTime,p.x,p.z,b,T.x,T.z,T.heading,c].map(v=>v.toFixed(2)));
    return false;
  };
  return way;
}

const scenes = {
  "a place in the last row that is taken: waits outside, then works there"(rule) {
    const s = new Scene(rule), w = s.worker(1,"R:9",6,-1), p = s.send(2,"R:9",{from:"CC",to:"RC",x:6,rack:-1,gap:9});
    s.wait(60,()=>assert.ok(!s.working(p) && p.x < s.grid.ccX+2.5,"does not wait outside"));
    s.leave(w);
    s.until(()=>s.working(p),120,"its turn");
  },
  "in front of the last row: past somebody at work"(rule) {
    // On to a place of its own behind them, and on through.
    for (const x of [18,undefined]) {
      const s = new Scene(rule), w = s.worker(1,"R:9",12,-1), p = s.send(2,"R:9",{from:"CC",to:"RC",x,rack:-1});
      s.until(()=>x ? s.working(p) : p.x > w.x+3,35,"getting past");
      assert.ok(s.working(w));
    }
  },
  "two leave a narrow aisle by the end a third one comes to"(rule) {
    const s = new Scene(rule), a = s.worker(1,"L:5",-12,-1,"LC"), b = s.worker(3,"L:5",-16,1,"LC"), p = s.send(2,"L:5",{from:"CC",to:"LC"});
    s.wait(25,()=>assert.ok(!inAisle(s,p,"L:5"),"went in against them"));
    s.leave(a); s.leave(b);
    s.until(()=>s.through(a) && s.through(b) && s.through(p),200,"all through");
  },
  "both at work leave at one time, to the same end"(rule) {
    const s = new Scene(rule), a = s.worker(1,"L:9",-15,-1), b = s.worker(3,"L:9",-12,-1);
    s.leave(a); s.leave(b);
    s.until(()=>s.through(a) && s.through(b),150,"both out");
  },
  "from behind the packing tables, where no trolley fits between two of them"(rule) {
    for (const [x,z,h=Math.PI] of [[8.7,7.6],[7,7.3],[11,7.4],[21,7.6],[3.94,7.19,-1.14]]) {
      const s = new Scene(rule), p = s.send(1,"L:5",{from:"CC",to:"LC"});
      put(s,p,x,z,h);
      const way = follow(s,p), {ccX} = s.grid;
      s.until(()=>{ way.look(); return p.x < ccX+1.5 && p.z < 4.5; },90,"back to the corridor");
      assert.ok(way.m < 40,"walked "+way.m.toFixed(0)+" m from "+x);
    }
  },
  "beside its place in the last row, however the trolley stands"(rule) {
    for (const h of [0,1,Math.PI/2,2.4,-Math.PI/2]) for (const far of [.8,1.4]) {
      const s = new Scene(rule), p = s.send(1,"R:9",{from:"CC",to:"RC",x:14,rack:-1}), at = p.orderedStops[0].slot.x;
      p.step = 2; // the point of its pick
      put(s,p,at,s.z("R:9")+far,h);
      const way = follow(s,p);
      s.until(()=>{ way.look(); return s.working(p); },60,"at its place, h "+h.toFixed(1)+" "+far+" m");
      assert.ok(way.m < 16,"walked "+way.m.toFixed(0)+" m to a place beside it, h "+h.toFixed(1));
    }
  },
  "out from between two packing tables, to a place in front of them"(rule) {
    for (const [z,h] of [[6.4,-Math.PI/2],[7.8,-Math.PI/2],[5.6,Math.PI/2]]) {
      const s = new Scene(rule), p = s.send(1,"R:9",{from:"CC",to:"RC",x:19.19,rack:-1});
      p.step = 2;
      put(s,p,19.15,z,h);
      const way = follow(s,p);
      s.until(()=>{ way.look(); return s.working(p); },60,"at its place from "+z);
      assert.ok(way.m < 16,"walked "+way.m.toFixed(0)+" m from "+z);
    }
  },
  "past the packing tables to a bay south of them"(rule) {
    const s = new Scene(rule), p = s.send(1,"L:5",{from:"CC",to:"LC"});
    p.waypoints = [[1.86,2.97],[8.61,11.47],[8.61,16.87],[8.61,16.87],[8.61,16.87],[8.61,16.87]].map(([x,z])=>({x,z,stopIndex:-1}));
    put(s,p,3.61,7,Math.PI);
    const way = follow(s,p);
    s.until(()=>{ way.look(); return p.z > 12; },15,"at the bays");
    assert.ok(way.m < 14,"walked "+way.m.toFixed(0)+" m");
  },
  "sent on past its row between the bays: back by the lane, not through who rests there"(rule) {
    const s = new Scene(rule), p = s.send(1,"L:5",{from:"CC",to:"LC"});
    for (const [n,x] of [[2,3.6],[3,6.4]]) {
      const q = s.send(n,"L:5",{from:"CC",to:"LC",x:-12});
      Object.assign(q,{phase:"transfer",pickDuration:1e6,elapsed:1});
      put(s,q,x,15.9,Math.PI);
    }
    Object.assign(p,{phase:"to_staging",returnWaypoints:[{x:1.86,z:13.87,stopIndex:-1},{x:5.66,z:13.87,stopIndex:-1,bay:true}],returnStep:1});
    put(s,p,5.2,18.2,0);
    const way = follow(s,p);
    s.until(()=>{ way.look(); return Math.hypot(p.x-5.66,p.z-13.87) < .3; },30,"at its place");
    assert.ok(way.m < 28,"walked "+way.m.toFixed(0)+" m");
  },
  "a truck in the aisle: nobody goes in, the next one does when it is gone"(rule) {
    const s = new Scene(rule), z = s.z("L:5"), ask = ()=>s.grid.requestForkliftAisle("FLX","L:5",s.grid.lcX,z-6,.25).allowed;
    assert.equal(ask(),true);
    const p = s.send(1,"L:5",{from:"CC",to:"LC"});
    s.wait(40,()=>assert.ok(!inAisle(s,p,"L:5"),"walked in to a truck"));
    s.grid.releaseForkliftAisle("FLX","L:5");
    s.until(()=>s.through(p),120,"its turn");
  },
  "at the corner of the last row, where somebody stands who waits for it to go in: no steps to and fro"(rule) {
    const s = new Scene(rule), p = s.send(1,"R:9",{from:"RC",to:"CC",x:20.39,rack:-1}), q = s.send(2,"R:9",{from:"RC",to:"CC",x:21.6,rack:-1});
    p.step = 2;
    put(s,p,22.76,2.31,Math.PI/2);
    put(s,q,23.64,.4,-Math.PI/2);
    Object.assign(s.grid.motion.state(q.id),{tmode:"pull",trolley:{x:23.64,z:.4,heading:-Math.PI/2}});
    let back = 0, was = {x:p.x,z:p.z}, step = {x:0,z:0};
    s.until(()=>{
      const now = {x:p.x-was.x,z:p.z-was.z}, l = Math.hypot(now.x,now.z);
      if (l > .03) { if (now.x*step.x+now.z*step.z < -.5*l*Math.hypot(step.x,step.z)) back++; step = now; }
      was = {x:p.x,z:p.z};
      return s.working(p);
    },60,"at its place");
    assert.ok(back < 4,"turned back "+back+" times");
  },
  // Three that stepped to and fro or stood for good in whole runs: how somebody stands decides which way it takes, and a
  // step changes how it stands.
  "round a rack end where somebody stands in the turn: makes room first, once"(rule) {
    const s = new Scene(rule), p = s.send(1,"R:9",{from:"RC",to:"CC",x:16.6,rack:-1}), q = s.send(2,"R:9",{from:"RC",to:"CC",x:10,rack:-1});
    put(s,p,23.09,-.56,0); put(s,q,22.65,.51,-Math.PI/2);
    for (const a of [p,q]) turnRound(s,a);
    s.until(steady(s,p,()=>s.working(p)),60,"at its place");
  },
  "out from in front of the last row, to an aisle that is taken: to the corridor, and waits there"(rule) {
    const s = new Scene(rule), w = s.worker(1,"R:8",12,1,"RC"), p = s.send(2,"R:8",{from:"CC",to:"RC",x:8});
    put(s,p,3.63,2.11,Math.PI);
    const still = steady(s,p,()=>false);
    s.wait(40,()=>{ still(); assert.ok(!s.working(p)); });
    s.leave(w);
    s.until(()=>s.working(p),120,"its turn");
  },
  "head to head in a corridor, each on the other's side: one makes room"(rule) {
    const s = new Scene(rule), p = s.send(1,"R:3",{from:"CC",to:"RC",x:12}), q = s.send(2,"R:9",{from:"CC",to:"RC",x:12,rack:-1});
    put(s,p,2.43,-5.67,Math.PI/2); turnRound(s,p);
    put(s,q,2.99,-7.53,-Math.PI/2); turnRound(s,q);
    const a = steady(s,p,()=>s.working(p)), b = steady(s,q,()=>s.working(q));
    s.until(()=>a() & b(),90,"past each other");
  },
  "in the way of a truck far off, waiting for another aisle: makes room for it"(rule) {
    const s = new Scene(rule), w = s.worker(1,"R:8",12), p = s.send(2,"R:8",{from:"CC",to:"RC",x:8,gap:-8}), [f] = s.sim.forklifts, z = s.z("R:9");
    s.wait(12);
    put(s,p,3.4,3.14,-Math.PI/2);
    s.until(()=>{
      Object.assign(f,{x:26.48,z:3,heading:Math.PI,active:true,phase:"to_pickup",path:[{x:-2,z:3}],pathIdx:0,elapsed:0});
      assert.ok(s.working(w));
      return s.grid.requestForkliftAisle(f.id,"R:9",f.x,f.z,.25).allowed;
    },40,"the way free for the truck");
  },
  "round the forks of a truck that stands at the corridor and waits for its aisle"(rule) {
    const s = new Scene(rule), w = s.worker(3,"L:13",-12), p = s.send(1,"L:5",{from:"CC",to:"LC"}), [f] = s.sim.forklifts, path = [[1.865,10.87],[1.865,s.z("L:13")],[-17,s.z("L:13")]].map(([x,z])=>({x,z}));
    put(s,p,3.88,13.3,Math.PI/2);
    const m = s.grid.motion.state(p.id), way = follow(s,p);
    m.tmode = "pull"; m.leg = {...p.waypoints[1],alongX:false};
    p.z = 12.28; p.prevZ = p.z; p.heading = Math.PI/2;
    s.until(()=>{
      Object.assign(f,{active:true,phase:"to_pickup",x:5.31,z:10.87,heading:Math.PI,path,pathIdx:0,elapsed:0});
      assert.ok(s.working(w));
      way.look();
      return p.z < 8;
    },60,"past the truck");
    assert.ok(way.m < 12,"walked "+way.m.toFixed(0)+" m");
  },
  "west in front of the last row, on the first leg of its way: past who works there"(rule) {
    const s = new Scene(rule), w = s.worker(1,"R:9",12,-1), p = s.send(2,"L:5",{from:"CC",to:"LC"});
    Object.assign(p,{phase:"to_staging",returnWaypoints:[{x:1.86,z:2.97,stopIndex:-1},{x:1.86,z:11.47,stopIndex:-1}],returnStep:0});
    put(s,p,18,2.97,0);
    turnRound(s,p);
    s.until(()=>{ assert.ok(s.working(w)); return p.x < w.x-3; },15,"past them");
  },
  "a truck that waits shuts an aisle once, and nobody at its mouth steps to and fro"(rule) {
    const s = new Scene(rule), w = s.worker(1,"R:9",12,-1), p = s.send(2,"L:9",{from:"CC",to:"LC",x:-12,gap:5}), [f] = s.sim.forklifts, L9 = s.grid.getAisle("L:9");
    Object.assign(f,{x:26.57,z:3.06,heading:Math.PI,active:true,phase:"to_pickup",elapsed:0});
    s.sim.setForkliftRoute(f,-12,s.z("L:9"));
    let shut = 0, was = false;
    s.wait(60,steady(s,p,()=>{ const is = L9.forkliftWaiters.has(f.id); if (is !== was) shut++; was = is; assert.ok(s.working(w)); assert.ok(shut < 2,"shut and opened "+shut+" times"); }));
  },
  "sent aside to the north of the packing tables, bound for the bays: round the end of the row"(rule) {
    const s = new Scene(rule), p = s.send(1,"L:5",{from:"CC",to:"LC"});
    Object.assign(p,{phase:"to_staging",returnWaypoints:[{x:1.86,z:2.97,stopIndex:-1},{x:1.86,z:11.47,stopIndex:-1},{x:8.61,z:11.47,stopIndex:-1},{x:8.61,z:13.87,stopIndex:-1},{x:10.86,z:13.87,stopIndex:-1}],returnStep:2});
    put(s,p,3.4,4.55,0);
    const way = follow(s,p);
    s.until(()=>{ way.look(); return p.z > 13; },60,"at the bays");
    assert.ok(way.m < 25,"walked "+way.m.toFixed(0)+" m");
  },
  "no room to turn on the spot beside somebody at rest: over sideways first"(rule) {
    const s = new Scene(rule), r = s.send(3,"L:5",{from:"CC",to:"LC"}), p = s.send(2,"L:12",{from:"CC",to:"LC",x:-8});
    Object.assign(r,{active:false,phase:"break",breakRemaining:1e6});
    put(s,r,4.57,15.37,Math.PI);
    p.step = 2;
    put(s,p,3.55,16.13,Math.PI/2);
    const still = steady(s,p,()=>s.working(p));
    s.until(()=>{ assert.ok(depth(s.sim,p,r) <= 1e-3,"into who rests there"); return still(); },60,"at its place");
  },
  "far enough from a truck to walk on is out of its way, where it turns as well"() {
    const way = {id:"FL1",legs:[{x:-6,z:0},{x:0,z:0},{x:0,z:1.1},{x:9,z:1.1}],turns:[{x:0,z:0},{x:0,z:1.1}]};
    let far = 0;
    for (let x = -7; x < 10; x += .25) for (let z = -5; z < 6; z += .25) for (let h = 0; h < 6.2; h += .4) {
      const body = {x:x-1.02*Math.cos(h),z:z-1.02*Math.sin(h)};
      if (Math.min(fromWay(way,body.x,body.z),fromWay(way,x,z)) <= 2.4) continue;
      far++;
      assert.ok(clearOf(way,body,{x,z,heading:h}),"sent aside again at "+[x,z,h]);
    }
    assert.ok(far > 1000);
  },
  "a truck out of an aisle while another one waits on the lane by the tables: round by the other lane"(rule) {
   // To the chargers, and to an aisle on the far side: that one has no way south of the tables but by the other lane.
   for (const far of [false,true]) {
    const s = new Scene(rule), w = s.worker(1,"L:13",-12), [f,g] = s.sim.forklifts, z = s.z("L:12"), home = far ? {x:27,z:s.z("L:13")} : s.sim.anchors.chargerSlots[0];
    Object.assign(g,{x:9,z:10.87,heading:Math.PI,active:true,phase:"to_pickup",elapsed:0});
    s.sim.setForkliftRoute(g,-9,s.z("L:13"));
    s.until(()=>g.holdWait,60,"the other truck waiting");
    Object.assign(f,{x:-3,z,heading:0,active:true,phase:"to_home",elapsed:0});
    s.sim.setForkliftRoute(f,home.x,home.z);
    s.until(()=>{ assert.ok(s.working(w)); return f.x > 25; },120,"out by the other lane");
   }
  },
  "past a truck that waits on the lane by the tables"(rule) {
    const s = new Scene(rule), w = s.worker(1,"L:13",-12), [f] = s.sim.forklifts;
    Object.assign(f,{x:9,z:10.87,heading:Math.PI,active:true,phase:"to_pickup",elapsed:0});
    s.sim.setForkliftRoute(f,-9,s.z("L:13"));
    s.until(()=>f.holdWait,60,"the truck waiting");
    const p = s.send(2,"L:5",{from:"CC",to:"LC"});
    p.waypoints = [[8.61,12.37],[8.61,11.47],[1.86,11.47],[1.86,2.97],[1.86,-9],[1.86,-9],[1.86,-9]].map(([x,z])=>({x,z,stopIndex:-1}));
    p.step = 2;
    put(s,p,8.8,11.9,-3.05);
    s.until(steady(s,p,()=>{ assert.ok(s.working(w)); return p.x < 2.8; }),40,"past the truck");
  },
  "from beside the bays to the lane north of them: by the corridor, not between two who rest"(rule) {
    const s = new Scene(rule), p = s.send(1,"L:5",{from:"CC",to:"LC"});
    for (const [n,z] of [[2,15.37],[3,16.87]]) { const r = s.send(n,"L:5",{from:"CC",to:"LC"}); Object.assign(r,{active:false,phase:"break",breakRemaining:1e6}); put(s,r,6.6,z,0); }
    Object.assign(p,{phase:"to_staging",returnWaypoints:[[1.86,11.47],[8.61,11.47],[8.61,13.87],[10.86,13.87]].map(([x,z])=>({x,z,stopIndex:-1})),returnStep:1});
    put(s,p,2.37,15.44,-1.88);
    turnRound(s,p);
    s.until(()=>p.x > 8 && p.z < 12.5,40,"on the lane");
  },
  "between two rows of packing tables: in by the corridor, also from beside them"(rule) {
    for (const [x,z,pulls,h] of [[4.4,4.3,false],[3.63,9.96,true],[9.12,10.04,true],[3.52,7.91,true,-2.05]]) {
      const s = new Scene(rule,{packers:8}), p = s.send(1,"L:5",{from:"CC",to:"LC"}), lane = s.grid.rowLane(6);
      p.waypoints = [[1.86,lane],[14.66,lane],[16.26,lane],[25.3,lane],[25.3,2.97]].map(([x,z])=>({x,z,stopIndex:-1}));
      p.step = 1;
      put(s,p,x,z,h ?? (pulls ? Math.PI : 0));
      if (pulls) turnRound(s,p);
      s.until(()=>p.x > 13 && Math.abs(p.z-lane) < .3,h ? 16 : 90,"between the rows");
      Object.assign(p,{phase:"to_staging",returnWaypoints:s.grid.stagingReturnWaypoints(0,p.x,p.z),returnStep:0});
      s.until(steady(s,p,()=>p.x > 24 && p.z < 5),60,"out at the east end");
    }
  },
  "the turn from the corridor into the lane between the rows is one turn, wherever in the corridor it begins"(rule) {
    for (const x of [1.9,2.3,2.52,2.7]) for (const pulls of [false,true]) {
      const s = new Scene(rule,{packers:8}), p = s.send(1,"L:5",{from:"CC",to:"LC"}), lane = s.grid.rowLane(6), m = s.grid.motion.state(p.id);
      p.waypoints = [[1.86,lane],[14.66,lane],[16.26,lane],[25.3,lane],[25.3,2.97]].map(([x,z])=>({x,z,stopIndex:-1}));
      put(s,p,x,12.5,pulls ? Math.PI/2 : -Math.PI/2);
      if (pulls) turnRound(s,p);
      let rounds = 0, was = m.tmode;
      s.until(()=>{ if (m.tmode !== was) rounds++; was = m.tmode; return p.x > 9; },30,"in the lane, from x "+x);
      assert.equal(rounds,0,`turned round ${rounds} times on the way in, from x ${x}`);
    }
  },
  "askew at the mouth of the lane between the rows: straight in one go, and in"(rule) {
    for (const [x,dz,h,pulls] of [[3.7,-.53,-1.17,false],[3.68,.66,-2.46,true],[3.03,-.63,-1.79,false]]) {
      const s = new Scene(rule,{packers:8}), p = s.send(1,"L:5",{from:"CC",to:"LC"}), lane = s.grid.rowLane(6), m = s.grid.motion.state(p.id);
      p.waypoints = [[1.86,lane],[14.66,lane],[16.26,lane],[25.3,lane],[25.3,2.97]].map(([x,z])=>({x,z,stopIndex:-1}));
      p.step = 1;
      put(s,p,x,lane+dz,h);
      if (pulls) turnRound(s,p);
      let rounds = 0, was = m.tmode;
      s.until(()=>{ if (m.tmode !== was) rounds++; was = m.tmode; return p.x > 9; },13,"in the lane, from "+[x,dz]);
      assert.ok(rounds < 3,`turned round ${rounds} times`);
    }
  },
  "out of the turn of a truck that waits for an aisle: once, and not back into it"(rule) {
    const s = new Scene(rule,{packers:8}), w = s.worker(3,"L:10",-12), p = s.send(1,"L:5",{from:"CC",to:"LC"}), [f] = s.sim.forklifts, z = s.z("L:10"), lane = s.grid.rowLane(6);
    p.waypoints = [[1.86,lane],[4.46,lane],[14.66,lane],[25.3,lane]].map(([x,z])=>({x,z,stopIndex:-1}));
    put(s,p,.98,7.4,.86);
    Object.assign(f,{active:true,phase:"to_drop",x:1.865,z:9.78,heading:-Math.PI/2,elapsed:0});
    s.grid.motion.state(f.id).heading = -Math.PI/2;
    s.sim.setForkliftRoute(f,-18.16,z);
    let times = 0, was = false;
    const m = s.grid.motion.state(p.id);
    s.wait(40,()=>{ const is = Boolean(m.given); if (is && !was) times++; was = is; assert.ok(s.working(w)); });
    assert.ok(Math.abs(f.z-9.78) < .1,"the truck did not wait");
    assert.equal(times,1,`stepped aside ${times} times`);
  },
  "stood aside in its row for a truck that then waits for it to come out: comes out"(rule) {
    const s = new Scene(rule), p = s.worker(1,"L:15",-3), [f] = s.sim.forklifts, z = s.z("L:15");
    Object.assign(f,{active:true,phase:"to_drop",x:-.71,z:s.z("L:16"),heading:Math.PI,elapsed:0});
    s.grid.motion.state(f.id).heading = Math.PI;
    s.sim.setForkliftRoute(f,-1.96,z);
    s.until(()=>f.x > -.4,10,"the truck on its way");
    s.leave(p);
    s.until(()=>f.x < -1.8 && Math.abs(f.z-z) < .1,90,"the truck in the aisle");
  },
  "out of an aisle past a truck that waits in front of its mouth for it: the truck backs up"(rule) {
    const s = new Scene(rule), z = s.z("L:14"), p = s.worker(1,"L:14",-8,1,"LC"), [f] = s.sim.forklifts;
    Object.assign(f,{active:true,phase:"to_drop",x:s.grid.ccX,z:z+.81,heading:Math.PI/2,elapsed:0});
    s.grid.motion.state(f.id).heading = -Math.PI/2;
    s.sim.setForkliftRoute(f,-1.96,z);
    s.wait(5,()=>assert.ok(Math.abs(f.z-z-.81) < .1,"the truck did not wait"));
    s.leave(p);
    s.until(()=>s.through(p) || !p.active,75,"out of the aisle");
    s.until(()=>f.x < -1.8,60,"the truck in it");
  },
  "past the end of a trolley that stands out of an aisle while somebody works there: a step over is enough"(rule) {
    const s = new Scene(rule), z = s.z("L:10"), w = s.worker(2,"L:10",-.7,1,"LC"), p = s.send(1,"L:5",{from:"CC",to:"LC"});
    Object.assign(p,{phase:"to_staging",returnWaypoints:[[1.86,11.47],[8.61,11.47],[8.61,12.37],[10.86,12.37]].map(([x,z])=>({x,z,stopIndex:-1})),returnStep:0});
    put(s,p,1.2,z-1.55,-Math.PI/2); turnRound(s,p);
    s.until(()=>p.z > z+2,40,"past it");
    assert.ok(s.working(w));
  },
  "going into an aisle, close behind who has to get out of a truck's turn: they do not wait for each other"(rule) {
    const s = new Scene(rule), p = s.send(1,"L:14",{from:"CC",to:"LC",x:-8}), q = s.send(4,"L:16",{from:"CC",to:"LC"}), [f] = s.sim.forklifts, z = s.z("L:14");
    p.step = q.step = 1;
    put(s,p,.75,z,Math.PI);
    put(s,q,1.31,z+2.34,Math.PI/2); turnRound(s,q);
    const r = s.send(3,"L:5",{from:"CC",to:"LC"}); // and a third one on the other side of the corridor, on its way north
    put(s,r,2.47,z+1.3,Math.PI/2); turnRound(s,r);
    Object.assign(f,{active:true,phase:"to_drop",x:-1.1,z:s.z("L:15"),heading:Math.PI,elapsed:0});
    s.grid.motion.state(f.id).heading = Math.PI;
    s.sim.setForkliftRoute(f,-10.7,s.z("L:16"));
    s.until(()=>f.x < -9,90,"the truck in its aisle");
    s.until(()=>s.working(p),60,"at its pick");
  },
  "a truck into the aisle somebody comes out of towards it: it backs up far enough"(rule) {
    for (const [x,dz] of [[-.11,.21],[.72,1.9],[.8,.87],[.53,2.92]]) { // from the last three it has to back up twice
      const s = new Scene(rule), z = s.z("L:12"), p = s.send(4,"L:12",{from:"LC",to:"CC"}), [f] = s.sim.forklifts, {ccX} = s.grid;
      for (const w of p.waypoints.slice(-3)) w.z = z+12;
      put(s,p,x,z,0); p.step = 2;
      Object.assign(f,{active:true,phase:"to_drop",x:ccX,z:z+dz,heading:Math.PI/2,elapsed:0});
      s.grid.motion.state(f.id).heading = -Math.PI/2;
      f.trail = [{x:ccX,z:z+9}];
      s.sim.syncForkliftLocks(f);
      s.sim.setForkliftRoute(f,-13.2,z);
      s.until(()=>p.z > z+4,90,"past the truck");
      s.until(()=>f.x < -8,90,"the truck in the aisle");
    }
  },
  "into an aisle, close beside who rests on the other side of the corridor: over first, then round"(rule) {
    const s = new Scene(rule), z = s.z("L:13"), p = s.send(7,"L:13",{from:"CC",to:"LC"});
    for (const [n,dz] of [[2,-2.19],[3,-.1]]) {
      const r = s.sim.pickers[n-1], m = s.grid.motion.state(r.id);
      Object.assign(r,{active:false,phase:"idle",x:5.23,z:z+dz,prevX:5.23,prevZ:z+dz,heading:0});
      m.trolley = {x:4.21,z:z+dz,heading:Math.PI}; m.tmode = "pull"; m.heading = 0; m.walkedAt = -60;
    }
    put(s,p,3.01,z-1.07,-Math.PI/2); p.step = 2;
    s.until(()=>p.x < -2,25,"in its aisle");
  },
  "at the mouth of the two-lane aisle, in the way of who has to get out of a truck's way: a step back for it"(rule) {
    const s = new Scene(rule), z = s.z("L:9"), p = s.send(3,"L:9",{from:"CC",to:"LC",x:-.76}), q = s.send(1,"L:5",{from:"CC",to:"LC"}), [f] = s.sim.forklifts;
    put(s,p,.26,z+.57,0); turnRound(s,p); p.step = 2;
    Object.assign(q,{phase:"to_staging",returnWaypoints:[[1.86,11.47],[8.61,11.47],[8.61,12.37],[10.86,12.37]].map(([x,z])=>({x,z,stopIndex:-1})),returnStep:0});
    put(s,q,1.07,5.22,Math.PI/2); turnRound(s,q);
    const w = s.send(4,"L:5",{from:"CC",to:"LC"}); // and somebody beside, so that there is only straight back
    Object.assign(w,{phase:"to_staging",returnWaypoints:q.returnWaypoints.map(o=>({...o})),returnStep:0});
    put(s,w,1.71,4.15,1.48); turnRound(s,w);
    Object.assign(f,{active:true,phase:"to_home",x:-3.7,z:s.z("L:10"),heading:Math.PI,elapsed:0});
    s.grid.motion.state(f.id).heading = Math.PI;
    s.sim.setForkliftRoute(f,20,10.87);
    s.until(()=>f.x > 6,60,"the truck past");
  },
  "behind who works in front of the last row: the same way round is not tried over and over"(rule) {
    const s = new Scene(rule), w = s.worker(3,"R:9",6.6,-1), p = s.send(1,"R:9",{from:"CC",to:"RC",x:19,rack:-1,speed:1.1});
    put(s,w,5.54,2.26,Math.PI); turnRound(s,w); s.was.delete(w.id); // it pulled it there
    put(s,p,2.51,4.35,Math.PI/2); turnRound(s,p); s.was.delete(p.id);
    let times = 0, was = false;
    const m = s.grid.motion.state(p.id);
    s.wait(40,()=>{ const is = Boolean(m.given && m.given.to === p.id); if (is && !was) times++; was = is; });
    assert.ok(times < 2,`tried ${times} times`);
  },
  "out of the bays past a truck at their mouth, somebody at rest beside: over to one side and not back at every step"(rule) {
    const s = new Scene(rule), rest = s.sim.pickers[2], p = s.send(1,"L:5",{from:"CC",to:"LC"}), [f] = s.sim.forklifts, m = s.grid.motion.state(p.id);
    p.waypoints = [[1.86,16.87],[1.86,2.97],[1.86,-10],[1.86,-10],[1.86,-10]].map(([x,z])=>({x,z,stopIndex:-1})); p.step = 0;
    put(s,rest,6.64,15.37,0);
    put(s,s.sim.pickers[3],14,24,0);
    put(s,p,6.62,16.87,0); turnRound(s,p);
    let back = 0, last = 0, z = m.trolley.z;
    for (let i = 0; i < 32; i++) {
      Object.assign(f,{active:true,phase:"to_drop",x:1.86,z:Math.max(15.8,17.7-.25*Math.min(i,3)-.075*Math.max(0,i-3)),heading:-Math.PI/2,path:[{x:1.86,z:15.8},{x:-12,z:15.8}],pathIdx:0,elapsed:0});
      s.tick();
      const d = m.trolley.z-z; z = m.trolley.z;
      if (Math.abs(d) > .03) { if (Math.sign(d) === -last) back++; last = Math.sign(d); }
    }
    assert.ok(back < 3,"stepped to the other side "+back+" times");
  },
  "past the corner of the packing tables into an aisle: a step on first when there is no room to turn"(rule) {
    for (const [x,z,h] of [[3.79,4.86,Math.PI/2],[3.57,5.71,2.38],[3.7,5.2,1.9]]) {
      const s = new Scene(rule), p = s.send(1,"L:10",{from:"CC",to:"LC"}), m = s.grid.motion.state(p.id);
      p.waypoints = [[1.86,s.z("L:10")],[-10.6,s.z("L:10")],[-23.4,s.z("L:10")],[-23.4,0],[-23.4,0]].map(([x,z])=>({x,z,stopIndex:-1})); p.step = 0;
      put(s,p,x,z,h);
      let still = 0, most = 0, was = [0,0,0];
      s.until(()=>{ const now = [p.x,p.z,m.trolley.heading]; still = now.some((v,i)=>Math.abs(v-was[i]) > 1e-3) ? 0 : still+.25; most = Math.max(most,still); was = now; return p.x < -1; },25,"in the aisle, from "+[x,z]);
      assert.ok(most < 1.5,`stood ${most} s, from ${[x,z]}`);
    }
  },
  "round somebody at work in front of the last row to its own next place: it is still at work in that row"(rule) {
    const s = new Scene(rule), w = s.worker(3,"R:9",12,-1), p = s.worker(1,"R:9",8,-1), q = s.send(2,"R:9",{from:"CC",to:"RC",x:21,rack:-1}), z = p.waypoints[2].z;
    const next = s.sim.pickers[3], far = s.send(4,"R:9",{from:"CC",to:"RC",x:17,rack:-1}); // for a stop at 17
    p.orderedStops.push(far.orderedStops[0]); p.waypoints.splice(3,0,{x:far.waypoints[2].x,z,stopIndex:1});
    s.out.splice(s.out.indexOf(next),1); s.grid.releaseAgent(next.id); Object.assign(next,{active:false,phase:"idle",x:12,z:24});
    s.wait(10);
    p.stopCursor = 1; p.step = 3; p.phase = "travel";
    put(s,p,9.9,4.6,0); s.was.delete(p.id); // it has gone well round
    s.until(()=>{ assert.ok(s.grid.getAisle("R:9").pickers.has(p.id),"lost its place in the row at "+[p.x,p.z]); return s.working(p) && p.x > 15; },60,"at its next place");
    assert.ok(s.working(w));
  },
  "out from between two rows of packing tables, to a place south of them"(rule) {
    for (const [x,h] of [[4.7,0],[12,0],[8,Math.PI]]) {
      const s = new Scene(rule,{packers:8}), p = s.send(1,"L:5",{from:"CC",to:"LC"});
      p.waypoints = [[1.86,11.47],[8.61,11.47],[8.61,13.87],[8.61,13.87]].map(([x,z])=>({x,z,stopIndex:-1}));
      p.step = 1;
      put(s,p,x,s.grid.rowLane(4),h);
      s.until(()=>p.z > 10.6 && p.x > 3,120,"south of them");
    }
  },
  "waits for a table with the trolley out of the corridor, pushed or pulled there"(rule) {
    for (const pulls of [false,true]) for (const z of [-3,10]) {
      const s = new Scene(rule,{packers:2}), p = s.send(1,"L:5",{from:"CC",to:"LC"});
      for (const id of ["X1","X2"]) s.grid.enqueueShared("packing",id);
      const h = z > 6 ? -Math.PI/2 : Math.PI/2;
      put(s,p,s.grid.ccX,z,pulls ? -h : h);
      if (pulls) turnRound(s,p);
      s.grid.enqueueShared("packing",p.id);
      p.phase = "queue_unload"; p.step = p.waypoints.length;
      s.until(()=>p.blockedReason === "packing queue",60,"waiting");
      const T = s.grid.motion.state(p.id).trolley;
      assert.ok(T.x-.6 > s.grid.ccX+1.3 && Math.min(p.x,T.x) > s.grid.ccX+1.3,"in the way: "+[p.x,T.x,pulls,z].join(" "));
      assert.equal(p.x > T.x,pulls);
      for (const id of ["X1","X2"]) s.grid.dequeueShared("packing",id);
      s.until(()=>p.phase === "unload",60,"at the table");
    }
  },
  "sent north past the packing tables on the way south of them: back down the corridor"(rule) {
    for (const [z,h] of [[.4,-Math.PI/2],[1.7,-Math.PI/2],[2.6,0]]) {
      const s = new Scene(rule,{packers:6}), p = s.send(1,"L:5",{from:"CC",to:"LC"});
      Object.assign(p,{phase:"to_staging",returnWaypoints:[[8.61,11.47],[8.61,12.37],[10.86,12.37]].map(([x,z])=>({x,z,stopIndex:-1})),returnStep:0});
      put(s,p,s.grid.ccX-.4,z,h);
      const way = follow(s,p);
      s.until(()=>{ way.look(); return p.z > 11 && p.x > 7; },40,"south of them");
      assert.ok(way.m < 24,"walks "+way.m.toFixed(1)+" m");
    }
  },
  // Between the benches and the take-away line is the way of the packers. The first two places to wait in end beside the line.
  "with a take-away line: home round benches and line, and into a place to wait in, pushing or pulling"(rule) {
    const line = {packFlow:"line"}, among = (s,p)=>{ const T = s.grid.motion.state(p.id).trolley, [at] = s.grid.fixtures; return [p,T].some(o=>o.x > at.x0 && o.x < at.x1 && o.z > 6.5 && o.z < at.z1); };
    for (const [x,z,h] of [[2,7.6,0],[1.7,8.3,-.1],[1.9,5,-Math.PI/2]]) {
      const s = new Scene(rule,{},line), p = s.send(1,"L:5",{from:"CC",to:"LC"});
      Object.assign(p,{phase:"to_staging",returnWaypoints:[[8.61,11.47],[8.61,12.37],[10.86,12.37]].map(([x,z])=>({x,z,stopIndex:-1})),returnStep:0});
      put(s,p,x,z,h);
      const way = follow(s,p);
      s.until(()=>{ way.look(); assert.ok(!among(s,p),"in the way of the packers"); return p.z > 11 && p.x > 7; },40,"south of them");
    }
    // That way is shut twice: ways round go round benches and line as one, and nobody steps in between them.
    const { grid } = new Scene(rule,{},line), [belt] = grid.fixtures, [bench] = grid.packTables;
    assert.equal(tableBlocks(grid).length,1);
    assert.ok(bodyRackOverlap(belt.x0+1,(bench.z+belt.z0)/2+.3,solidsForGrid(grid)).pen > 0,"the way of the packers is open");
    for (const place of [0,1]) for (const pulls of [false,true]) {
      const s = new Scene(rule,{packers:2},line), g = s.grid, p = s.send(1,"L:5",{from:"CC",to:"LC"});
      ["X1","X2"].forEach((id,i)=>{ g.enqueueShared("packing",id); g.tables.set(id,i); });
      if (place) g.waitingSlot("X3");
      put(s,p,g.ccX,-3,pulls ? -Math.PI/2 : Math.PI/2);
      if (pulls) turnRound(s,p);
      g.enqueueShared("packing",p.id);
      p.phase = "queue_unload"; p.step = p.waypoints.length;
      s.until(()=>p.blockedReason === "packing queue",40,"waiting at place "+place+(pulls ? ", pulls" : ""));
      // Who came in ahead of the trolley: 10 cm between them and the end of the line.
      assert.ok(g.packingQueueSpot(g.packTables.length+place).x+2*1.02+.28+.1 <= g.fixtures[0].x0,"no room beside the line at place "+place);
    }
  },
  "come out behind the packing tables: on along them, and home the short way"(rule) {
    for (const home of [false,true]) {
      const s = new Scene(rule,{packers:7}), p = s.send(1,"L:5",{from:"CC",to:"LC"}), lane = s.grid.rowLane(6);
      p.waypoints = [[25.3,lane],[25.3,2.97],[1.86,2.97]].map(([x,z])=>({x,z,stopIndex:-1}));
      p.step = 0;
      put(s,p,14.04,10.77,.63);
      const way = follow(s,p);
      if (home) Object.assign(p,{phase:"to_staging",returnWaypoints:s.grid.stagingReturnWaypoints(0,16,lane),returnStep:0});
      s.until(()=>{ way.look(); return home ? !p.active : p.x > 22; },home ? 40 : 15,home ? "in its bay" : "past them");
      if (home) assert.ok(way.m < 28,"walks "+way.m.toFixed(1)+" m to its bay");
    }
  },
  "a table of the second row is given when nobody is in the way there"() {
    const s = new Scene("original",{packers:8}), g = s.grid, p = s.send(1,"L:5",{from:"CC",to:"LC"}), lane = g.rowLane(5);
    assert.deepEqual([0,1,2,3].map(i=>g.rowLane(i)),[null,null,null,null]);
    put(s,p,g.packTables[5].x+1,lane,0);
    assert.deepEqual([3,4,5,6,7].map(i=>g.tableOpen(i)),[true,true,false,false,false]);
    put(s,p,0,-9,1.57);
    g.tables.set(p.id,6);
    assert.deepEqual([0,4,5,7].map(i=>g.tableOpen(i)),[true,false,false,false]);
    // Everybody who waits stands on free floor, trolley included, and not on that lane.
    for (const packers of [2,4,6]) {
      const q = new Scene("original",{packers}).grid, two = q.rowLane(q.packTables.length-1);
      for (let i = 0; i < 4; i++) {
        const at = q.packingQueueSpot(q.packTables.length+i);
        assert.ok(trolleyRackOverlap(at.x+1.02,at.z,0,solidsForGrid(q)).pen <= 0,`${packers} tables, waiting place ${i}`);
        assert.ok(two === null || Math.abs(at.z-two) > .9);
      }
    }
  },
  "another aisle first, when that costs little"() {
    const at = {lcX:-23.4,ccX:1.9,rcX:23.1}, visit = (side,z,x,stopIndex)=>({side,z,stops:[{x,z,stopIndex}]});
    const visits = [visit("L",-6,-10,0),visit("L",-9,-10,1),visit("L",-20,-10,2)], from = {x:1.9,z:-7};
    const r = rerouteVisits(visits,from,at,3,120,25,()=>true);
    assert.equal(r.stops[0],1);
    assert.deepEqual([...r.stops].sort(),[0,1,2]);
    for (const [i,p] of r.waypoints.entries()) if (i) assert.ok(p.x === r.waypoints[i-1].x || p.z === r.waypoints[i-1].z,"a slanting leg");
    assert.equal(rerouteVisits(visits,from,at,3,120,25,()=>false),null);
    assert.equal(rerouteVisits(visits,from,at,3,10,0,()=>true),null);
  }
};

const only = process.argv[2];
let failed = 0;
for (const [name,scene] of Object.entries(scenes)) {
  if (only && !name.includes(only)) continue;
  for (const rule of scene.length ? RULES : [""]) try { scene(rule); console.log("ok",name,rule && "("+rule+")"); }
  catch (e) { failed++; console.log("FAIL",name,rule,e.message.slice(0,500)); if (process.env.FAIL_FAST) process.exit(1); } // the mutation runner needs no more
}
process.exitCode = failed ? 1 : 0;
