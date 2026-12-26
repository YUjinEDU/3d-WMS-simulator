"use strict";
// Scenes for the movement tests: pickers with hand-made trips on the floor of a real sim. sim.step() does the rest, so the
// walking, the queues and the locks are the engine's own. Looked at after every tick, from positions and not from what the
// rules think they hold: nobody overlaps, no trolley is in a rack, nobody jumps or spins, the picker is at the bar.
const assert = require("node:assert/strict");
const {create} = require("../session");
const {FIXED_DT} = require("../../src/core/sim");
const {trolleyRackOverlap, racksForGrid} = require("../../src/core/sim/movement/rackClearance");
const {overlapDepth} = require("./movementWatch");

const start = (moveRule, over = {}, settings = {}) => ({strategy:"DEDICATED",pickers:4,packers:4,forklifts:2,seed:21,stockSeed:21,rngMode:"isolated",
  dispatchPolicy:"shipped",freezePlan:false,fifoBatch:false,...over,settings:{moveRule,packFlow:"direct",...settings}});
const box = t=>({x:t.x,z:t.z,c:Math.cos(t.heading),s:Math.sin(t.heading),hl:.6,hw:.33});
const BODY = .28;

// How deep two pickers are in each other: trolley and trolley, body and body, body and trolley.
function depth(sim, p, q) {
  const [T,U] = [p,q].map(a=>sim.traffic.motion.state(a.id).trolley);
  const disc = (a,t)=>{
    const dx = a.x-t.x, dz = a.z-t.z, c = Math.cos(t.heading), s = Math.sin(t.heading);
    return BODY-Math.hypot(Math.max(0,Math.abs(dx*c+dz*s)-.6),Math.max(0,Math.abs(dz*c-dx*s)-.33));
  };
  return Math.max(2*BODY-Math.hypot(p.x-q.x,p.z-q.z), T && U ? overlapDepth(box(T),box(U)) : 0, U ? disc(p,U) : 0, T ? disc(q,T) : 0);
}

class Scene {
  constructor(moveRule, over = {}, settings = {}) {
    this.sim = create(start(moveRule,over,{autoRelease:false,...settings}));
    this.grid = this.sim.traffic;
    this.out = [];
    this.was = new Map();
    // Whoever is sent in takes the trolley there, and not the one of its bay.
    for (const p of this.sim.pickers) this.grid.motion.state(p.id).trolley = undefined;
  }
  z(aisle) { return this.grid.aisleZs[+aisle.slice(2)]; }
  // Picker n walks in at `from` ("LC", "CC" or "RC"), stands at x (when given) and leaves at `to`.
  send(n, aisle, {from, to, x, rack = 1, gap = 5, speed = 1}) {
    const {sim, grid} = this, z = this.z(aisle), at = {LC:grid.lcX,CC:grid.ccX,RC:grid.rcX}, right = aisle[0] === "R", p = sim.pickers[n-1];
    const cells = [...sim.trueInventory.locations.values()].flat().filter(c=>Math.abs(sim.T.z(c.loc.aisleY)-z) < .2 && c.loc.sx > grid.ccX === right && Math.sign(c.loc.rackZ-z) === rack);
    const cell = x === undefined ? null : cells.reduce((a,b)=>Math.abs(b.loc.sx-x) < Math.abs(a.loc.sx-x) ? b : a);
    const stop = cell && sim.makeStop(cell,"T"+n,"T"+n);
    Object.assign(p,{active:true,phase:"travel",x:at[from],z:z-gap,prevX:at[from],prevZ:z-gap,heading:-Math.PI/2,walkFactor:speed,elapsed:0,step:1,stopCursor:0,
      orderedStops:stop ? [stop] : [],pickedCurrent:false,stalledSeconds:0,returnWaypoints:[],
      waypoints:[{x:at[from],z:z-gap,stopIndex:-1},{x:at[from],z,stopIndex:-1},...(stop ? [{x:stop.slot.x,z,stopIndex:0}] : []),{x:at[to],z,stopIndex:-1},...[0,1,2].map(()=>({x:at[to],z:z-12,stopIndex:-1}))]}); // the last two: a trip that nears its end goes to the packing tables
    this.out.push(p);
    return p;
  }
  // The pick is over: on to the next route point, without the stock and the WMS of a real pick.
  leave(p) { p.phase = "travel"; p.stopCursor++; p.step++; }
  working(p) { return p.phase === "transfer"; }
  through(p) { return p.phase !== "to_staging" && p.step >= p.waypoints.length-3; }
  tick() {
    const {sim, grid} = this;
    sim.step(FIXED_DT);
    for (const p of this.out) {
      if (this.working(p) && p.elapsed <= FIXED_DT) p.pickDuration = 1e6;
      if (this.through(p) && Math.abs(p.z-this.grid.aisleZs[9]) > 9) { p.active = false; p.phase = "idle"; p.x = 12+p.index; p.z = 20; grid.releaseAgent(p.id); grid.motion.stop(p.id); }
      const T = grid.motion.state(p.id).trolley;
      this.moves(p, T);
      if (p.active && T) assert.ok(trolleyRackOverlap(T.x,T.z,T.heading,racksForGrid(grid)).pen <= 1e-6,p.id+" trolley in a rack at "+sim.simTime);
    }
    const here = this.out.filter(p=>p.active);
    for (const [i,p] of here.entries()) for (const q of here.slice(i+1)) {
      const d = depth(sim,p,q);
      // The original rule lets a trolley touch the heels of the picker in front.
      assert.ok(d <= (grid.nav ? 1e-3 : .02),p.id+" and "+q.id+" overlap by "+d.toFixed(3)+" m at "+sim.simTime);
    }
    if (grid.nav) assert.deepEqual(grid.nav.conflicts(),[]);
  }
  // From one tick to the next: no further than somebody walks with a trolley, no faster round than they turn, and the
  // picker always at the bar.
  moves(p, T) {
    const now = p.active && T ? {x:p.x,z:p.z,cx:T.x,cz:T.z,h:T.heading} : null, was = this.was.get(p.id);
    this.was.set(p.id,now);
    if (!now) return;
    const at = p.id+" at "+this.sim.simTime+": ", bar = Math.hypot(now.x-now.cx,now.z-now.cz);
    assert.ok(Math.abs(bar-1.02) < .03,at+"its trolley is "+bar.toFixed(2)+" m off");
    if (!was) return;
    const step = Math.hypot(now.x-was.x,now.z-was.z), roll = Math.hypot(now.cx-was.cx,now.cz-was.cz), turn = Math.abs(Math.atan2(Math.sin(now.h-was.h),Math.cos(now.h-was.h)));
    assert.ok(step < .55 && roll < .5,at+"moved "+step.toFixed(2)+" m, its trolley "+roll.toFixed(2)+" m in a tick");
    assert.ok(turn < 1.25*FIXED_DT+1e-6,at+"turned the trolley by "+turn.toFixed(2)+" rad in a tick");
  }
  until(test, seconds, what) {
    for (let i = 0; i < seconds/FIXED_DT; i++) { if (test()) return this.sim.simTime; this.tick(); }
    assert.fail(what+" did not happen in "+seconds+" s: "+this.out.map(p=>[p.id,p.phase,p.x.toFixed(1),p.z.toFixed(1),p.blockedReason]).join(" | "));
  }
  wait(seconds, each = ()=>{}) { for (let i = 0; i < seconds/FIXED_DT; i++) { this.tick(); each(); } }
  // A picker at work at x with its trolley, the usual beginning.
  worker(n, aisle, x, rack = 1, from = "CC") {
    const p = this.send(n,aisle,{from,to:from !== "CC" ? "CC" : aisle[0] === "R" ? "RC" : "LC",x,rack});
    this.until(()=>this.working(p),90,p.id+" at its pick");
    return p;
  }
  get passes() { return this.grid.nav.stats.passes; }
}

module.exports = {Scene, start, depth, box, BODY};
