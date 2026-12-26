"use strict";
// The way of every truck over the yard (src/core/sim/yard): it can be driven, it touches nothing, and it ends at the door.
//   node scripts/test_yard.js
const assert = require("node:assert/strict");
const {buildTurn, buildLeg, buildDrive} = require("../src/core/sim/yard/drive");
const {TRUCKS, buildSite, driveIn, driveOut, outline} = require("../src/core/sim/yard/site");
const cad = require("../data/cad_layout.json");

const bounds = {west:cad.hall.west,east:cad.hall.east,north:-cad.hall.north,south:-cad.hall.south};
const site = buildSite(bounds,cad.dockDoors.map(d=>-d.y)), AT = ["container","wing11","box5"]; // who stands at door A, B, C
const wrap = a=>Math.atan2(Math.sin(a),Math.cos(a));
const close = (a,b,tol,what)=>assert.ok(Math.abs(a-b) <= tol,`${what}: ${a} instead of ${b}`);
const DT = .1;

function toSide(p,a,b) {
  const t = Math.max(0,Math.min(1,((p.x-a.x)*(b.x-a.x)+(p.z-a.z)*(b.z-a.z))/((b.x-a.x)**2+(b.z-a.z)**2)));
  return Math.hypot(p.x-a.x-t*(b.x-a.x),p.z-a.z-t*(b.z-a.z));
}
const inside = (p,poly)=>poly.every((a,i)=>{ const b = poly[(i+1)%4]; return (b.x-a.x)*(p.z-a.z)-(b.z-a.z)*(p.x-a.x) >= 0; });
// m between two outlines (lists of boxes); 0: they touch.
function apart(A,B) {
  let least = Infinity;
  for (const a of A) for (const b of B) for (const [p,q] of [[a,b],[b,a]]) for (const c of p) {
    if (inside(c,q)) return 0;
    for (let i = 0; i < 4; i++) least = Math.min(least,toSide(c,q[i],q[(i+1)%4]));
  }
  return least;
}
const rect = (x0,x1,z0,z1)=>[{x:x0,z:z0},{x:x1,z:z0},{x:x1,z:z1},{x:x0,z:z1}];

const tests = {
  "a turn meets its two straight lines and never steers in a jump"() {
    for (const a of [-2,-Math.PI/2,-.3,.05,.7,Math.PI/2,2.4]) for (const [R,ramp] of [[7.5,3],[9,4],[10,5]]) {
      const t = buildTurn(a,R,ramp), e = t.pts[t.pts.length-1];
      close(e.h,a,1e-3,"heading"); close(e.k,0,1e-9,"steering at the end");
      close(e.x,t.tangent*(1+Math.cos(a)),2e-2,"end x"); close(e.z,t.tangent*Math.sin(a),2e-2,"end z");
      for (let i = 1; i < t.pts.length; i++) assert.ok(Math.abs(t.pts[i].k-t.pts[i-1].k) < .12/R/ramp*1.5+1e-9 && Math.abs(t.pts[i].k) <= 1/R+1e-9);
    }
    assert.throws(()=>buildTurn(3.1,9,4)); assert.throws(()=>buildLeg([{x:0,z:0}],{radius:9,ramp:4}));
    assert.throws(()=>buildLeg([{x:0,z:0},{x:5,z:0},{x:5,z:5}],{radius:9,ramp:4}),/no room/);
  },
  "every way is one movement: no jump in place, heading, speed or joint"() {
    for (const kind of Object.keys(TRUCKS)) for (const door of [0,1,2]) for (const f of [driveIn,driveOut]) {
      const way = f(site,kind,door); let was = way.pose(0), v = 0;
      for (let t = DT; t < way.seconds+DT; t += DT) {
        const p = way.pose(t), d = Math.hypot(p.x-was.x,p.z-was.z)/DT;
        assert.ok(Math.abs(d-v) < .2,`${kind} ${door} ${f.name}: from ${v} to ${d} m/s at ${t}`);
        assert.ok(Math.abs(wrap(p.heading-was.heading)) < .06 && Math.abs(p.hitch-was.hitch) < .06,`${kind} ${door} ${f.name}: swings at ${t}`);
        assert.ok(Math.abs(p.hitch) < 55*Math.PI/180 && Math.abs(p.steer) < 45*Math.PI/180,"steers further than it can");
        // It rolls the way it looks: nothing slides sideways.
        const along = Math.cos(p.heading)*(p.x-was.x)+Math.sin(p.heading)*(p.z-was.z), over = Math.abs(Math.cos(p.heading)*(p.z-was.z)-Math.sin(p.heading)*(p.x-was.x));
        assert.ok(over < .02+.05*Math.abs(along),`${kind} ${door} ${f.name}: slides ${over} m at ${t}`);
        close(p.travel-was.travel,along,.02+.03*Math.abs(along),"rolled");
        // The tractor goes where it looks as well.
        if (p.cab) {
          const dx = p.cab.x-was.cab.x, dz = p.cab.z-was.cab.z;
          assert.ok(Math.abs(Math.cos(p.cab.heading)*dz-Math.sin(p.cab.heading)*dx) < .02+.05*Math.hypot(dx,dz),`${kind}: the tractor slides at ${t}`);
        }
        was = p; v = d;
      }
      assert.ok(v < .2,"stands at the end or drives off");
    }
  },
  "it ends with the tail at the door, and the way out begins there"() {
    for (const kind of Object.keys(TRUCKS)) for (const door of [0,1,2]) {
      const way = driveIn(site,kind,door), a = way.pose(way.seconds), b = driveOut(site,kind,door).pose(0);
      for (const p of [a,b]) { close(p.x-TRUCKS[kind].rear,site.east+.15,.01,"tail"); close(p.z,site.doors[door],.01,"door"); close(wrap(p.heading),0,1e-3,"straight"); close(p.hitch,0,1e-3,"joint"); }
      assert.ok(way.seconds > 70 && way.seconds < 150,"seconds to the door: "+way.seconds);
    }
  },
  "nothing is touched on the way: hall, fence, booth, parked cars, trucks at the other doors and waiting ones"() {
    const {yard,fence,gates} = site, solid = [
      ["hall",rect(bounds.west,site.east,bounds.north,bounds.south),0],
      ["booth",rect(site.booth.x-1.5,site.booth.x+1.5,site.booth.z-1.5,site.booth.z+1.5),.5],
      ["parking",rect(site.parking.x0,site.parking.x1,site.parking.z0,site.parking.z1),1],
      ...site.waiting.map(w=>["waiting place",rect(w.x-w.width/2,w.x+w.width/2,w.z0,w.z1),.5]),
      ["fence south",rect(fence-.1,fence+.1,gates.entry.z1,yard.z1),.3],
      ["fence between",rect(fence-.1,fence+.1,gates.exit.z1,gates.entry.z0),.3],
      ["fence north",rect(fence-.1,fence+.1,yard.z0,gates.exit.z0),.3]];
    const docked = AT.map((k,i)=>outline(k,driveOut(site,k,i).pose(0)));
    AT.forEach((kind,door)=>{ for (const f of [driveIn,driveOut]) {
      const way = f(site,kind,door);
      for (let t = 0; t < way.seconds; t += .25) {
        const o = outline(kind,way.pose(t)), where = `${kind} ${f.name} at ${t} s`;
        for (const [name,box,least] of solid) {
          const d = apart(o,[box]);
          assert.ok(d > least || (name === "hall" && d > .1),`${where}: ${d.toFixed(2)} m from ${name}`);
        }
        docked.forEach((d,i)=>{ if (i !== door) assert.ok(apart(o,d) > .5,`${where}: ${apart(o,d).toFixed(2)} m from the truck at door ${i}`); });
        for (const b of o) for (const c of b) {
          assert.ok(c.x < site.road.centre,`${where}: over the middle of the road`);
          assert.ok(c.x > fence || (c.z > yard.z0 && c.z < yard.z1),`${where}: off the paved ground`);
        }
      }
    } });
  },
  "a second of driving costs next to nothing, and asking twice gives the same"() {
    const way = driveIn(site,"container",0);
    assert.deepEqual(way.pose(33.3),driveIn(site,"container",0).pose(33.3));
    const t0 = process.hrtime.bigint(); for (let i = 0; i < 1e4; i++) way.pose(i/100);
    assert.ok(Number(process.hrtime.bigint()-t0)/1e10 < .05,"ms per pose");
  }
};
let failed = 0;
for (const [name,test] of Object.entries(tests)) try { test(); console.log("ok",name); } catch (e) { failed++; console.log("FAIL",name,e.message.slice(0,400)); }
process.exitCode = failed ? 1 : 0;
