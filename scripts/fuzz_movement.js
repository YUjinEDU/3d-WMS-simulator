"use strict";
// Jams by the hundred: a few pickers with trolleys and a truck put down at random round neighbouring aisle mouths, each with
// somewhere to go. Everybody has to get there. A whole run meets such a knot once in some hundred hours; here every scene is
// one. What lib/scene.js looks at in every tick (overlaps, jumps, racks) holds as well.
//   node scripts/fuzz_movement.js [--seed 1] [--n 200 | --seconds 50] [--rule original|autonomous] [--most 5] [--only 17,40] [--trace 3]
const {Scene, depth} = require("./lib/scene");
const {solidsForGrid, bodyRackOverlap, trolleyRackOverlap} = require("../src/core/sim/movement/rackClearance");
const {truckGap} = require("../src/core/sim/movement/aside");
const arg = (name, or)=>{ const i = process.argv.indexOf("--"+name); return i < 0 ? or : process.argv[i+1]; };
const LONGEST = 420, PICK = 20, MOST = +arg("most",5); // s, s, pickers

function build(rule, seed) {
  let r = (seed*7919+13)%2147483647;
  const rnd = (a=0,b=1)=>{ r = (r*48271)%2147483647; return a+(b-a)*r/2147483647; }, one = list=>list[Math.floor(rnd()*list.length)];
  for (let i = 0; i < 5; i++) rnd();
  const s = new Scene(rule,{pickers:8}), g = s.grid, solids = solidsForGrid(g), [f] = s.sim.forklifts;
  const side = one(["L","L","R"]), last = (side === "R" ? g.rightAisleZs : g.aisleZs).length-1, k = 1+Math.floor(rnd()*(last-2)), rows = [k,k+1,k+2], cor = side === "L" ? one(["CC","CC","LC"]) : one(["CC","RC"]);
  const cx = {LC:g.lcX,CC:g.ccX,RC:g.rcX}[cor], far = side === "L" ? (cor === "CC" ? "LC" : "CC") : (cor === "CC" ? "RC" : "CC"), into = cx < {LC:g.lcX,CC:g.ccX,RC:g.rcX}[far] ? 1 : -1;
  const aisle = i=>side+":"+i, truck = rnd() < .8;
  const clear = (p,T,others)=>bodyRackOverlap(p.x,p.z,solids,.33).pen <= 0 && trolleyRackOverlap(T.x,T.z,T.heading,solids,.65,.38).pen <= 0 && others.every(q=>depth(s.sim,p,q) < -.12) &&
    (!truck || truckGap(f.x,f.z,s.grid.motion.state(f.id).heading,p,T) > .35);
  if (truck) {
    const inside = rnd() < .5, z = g.aisleZs[one(rows)], h = inside ? (into > 0 ? 0 : Math.PI) : one([-1,1])*Math.PI/2;
    Object.assign(f,{active:true,phase:"to_drop",x:inside ? cx+into*rnd(2.6,7) : cx,z:inside ? z : z+rnd(-2,2),elapsed:0});
    f.heading = -h; g.motion.state(f.id).heading = h;
    let to = g.aisleZs[one(rows)];
    if (to === z && inside) to = g.aisleZs[rows[0]] === z ? g.aisleZs[rows[1]] : g.aisleZs[rows[0]];
    s.goal = {x:cx+into*rnd(4,14),z:to};
    s.sim.setForkliftRoute(f,s.goal.x,s.goal.z);
    if (inside) s.locked = g.aisleIdAt(f.x,z); // its own already: nobody else begins there
  }
  s.resting = [];
  const n = 3+Math.floor(rnd()*(MOST-2)), at = [];
  for (let i = 1; i <= n; i++) {
    const name = aisle(one(rows)), out = rnd() < .4, x = rnd() < .6 ? cx+into*rnd(2.5,12) : undefined;
    let p;
    try { p = s.send(i,name,{from:out ? far : cor,to:out ? cor : far,x:out ? undefined : x,rack:one([-1,1]),speed:rnd(.85,1.15)}); }
    catch (e) { p = s.send(i,name,{from:out ? far : cor,to:out ? cor : far,speed:rnd(.85,1.15)}); }
    if (rnd() < .5) for (const w of p.waypoints.slice(-3)) w.z = Math.min(g.aisleZs[last],s.z(name)+12); // and on south, not north
    let ok = false;
    for (let t = 0; t < 60 && !ok; t++) {
      const h = out ? (into > 0 ? Math.PI : 0) : one([-1,1])*Math.PI/2, X = out ? cx+into*rnd(1.2,6) : cx+rnd(-1.2,1.2), Z = out ? s.z(name) : s.z(name)+rnd(-6,6), T = {x:X,z:Z,heading:h}, pulls = rnd() < .4, th = pulls ? h+Math.PI : h;
      T.heading = Math.atan2(Math.sin(th),Math.cos(th));
      p.x = X-1.02*Math.cos(T.heading); p.z = Z-1.02*Math.sin(T.heading);
      const m = g.motion.state(p.id);
      m.trolley = T; m.tmode = pulls ? "pull" : "push"; m.heading = pulls ? h : T.heading;
      p.prevX = p.x; p.prevZ = p.z; p.heading = -m.heading;
      ok = clear(p,T,at) && !(s.locked && (g.aisleIdAt(p.x,p.z) === s.locked || g.aisleIdAt(T.x,T.z) === s.locked));
    }
    if (!ok) { s.out.splice(s.out.indexOf(p),1); p.active = false; p.phase = "idle"; p.x = 12+i; p.z = 20; g.motion.state(p.id).trolley = undefined; continue; }
    if (out) { p.step = 1; g.holdForPick(p.id,p.x,p.z,0); } // in its aisle already, for the truck as well
    at.push(p);
  }
  // South of the last row on the right there is open floor beside the corridor, where people rest with their trolleys.
  const rests = cor === "CC" && side === "L" && g.aisleZs[rows[0]] > g.io.z+3 ? Math.floor(rnd()*3) : 0;
  for (let i = 0; i < rests; i++) {
    const p = s.sim.pickers[7-i], T = {x:cx+rnd(2.6,3.4),z:g.aisleZs[one(rows)]+rnd(-1.5,1.5),heading:Math.PI}, m = g.motion.state(p.id);
    Object.assign(p,{active:false,phase:"idle",x:T.x+1.02,z:T.z,prevX:T.x+1.02,prevZ:T.z,heading:0});
    if (!clear(p,T,at)) { Object.assign(p,{x:14+i,z:20}); continue; }
    m.trolley = T; m.tmode = "pull"; m.heading = 0; m.walkedAt = -60;
    at.push(p); s.resting.push(p.id);
  }
  s.truck = truck ? f : null;
  return s;
}

const num = v=>v == null ? "-" : (+v).toFixed(2);
function tell(s) {
  const g = s.grid, line = s.out.filter(p=>p.active).map(p=>{ const m = g.motion.state(p.id), T = m.trolley, w = p.waypoints[p.step]; return `${p.id} ${p.phase} ${num(p.x)},${num(p.z)} T ${num(T.x)},${num(T.z)} h${num(T.heading)} ${m.tmode} > ${w ? num(w.x)+","+num(w.z) : ""} by ${m.heldBy || "-"} ${m.given ? "aside "+m.given.to+" "+num(m.given.x)+","+num(m.given.z) : ""} ${p.blockedReason || ""}`; });
  if (s.truck) { const f = s.truck, w = g.waitState.get(f.id); line.push(`${f.id} ${num(f.x)},${num(f.z)} h${num(g.motion.state(f.id).heading)} > ${(f.path || []).slice(f.pathIdx,f.pathIdx+3).map(q=>num(q.x)+","+num(q.z)).join(" ")} ${w && w.blockedBy || ""} ${f.blockedReason || ""}`); }
  return s.sim.simTime+"  "+line.join("\n      ");
}
// Out of the aisle and on its way, its trolley as well.
function past(s, p) { const T = s.grid.motion.state(p.id).trolley, w = p.waypoints[p.waypoints.length-4]; return Math.abs(T.z-w.z) > 3 || Math.hypot(p.x-w.x,p.z-p.waypoints[p.waypoints.length-1].z) < 1.5; }
function run(rule, seed, trace) {
  const s = build(rule,seed), since = new Map();
  let there = !s.truck;
  while (s.sim.simTime < LONGEST) {
    s.tick();
    for (const p of s.out) if (p.active && s.working(p)) { if (!since.has(p.id)) since.set(p.id,s.sim.simTime); else if (s.sim.simTime-since.get(p.id) > PICK) { since.delete(p.id); s.leave(p); } }
    if (!there && Math.hypot(s.truck.x-s.goal.x,s.truck.z-s.goal.z) < 1) there = true;
    if (trace && s.sim.simTime%trace === 0) console.log(tell(s));
    if (there && s.out.every(p=>!p.active || (s.through(p) && past(s,p)))) return null;
  }
  return "not there after "+LONGEST+" s\n      "+tell(s);
}

const rules = arg("rule") ? [arg("rule")] : ["original","autonomous"], only = arg("only") && arg("only").split(",").map(Number), from = +arg("seed",1), seconds = +arg("seconds",0), n = only ? only.length : +arg("n",seconds ? 1e9 : 200);
const t0 = Date.now();
let done = 0, failed = 0;
for (let i = 0; i < n && !(seconds && Date.now()-t0 > seconds*1000); i++) for (const rule of rules) {
  const seed = only ? only[i] : from+i;
  let why;
  try { why = run(rule,seed,+arg("trace",0)); } catch (e) { why = e.message; }
  done++;
  if (why) { failed++; console.error("FAIL",rule,seed,why); if (process.env.FAIL_FAST) process.exit(1); }
}
console.log(`${done} scenes, ${failed} failed, ${((Date.now()-t0)/1000).toFixed(0)} s`);
process.exitCode = failed ? 1 : 0;
