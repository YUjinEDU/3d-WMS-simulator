"use strict";
// What the browser draws between two ticks (src/core/footwear/renderPose.js), frame by frame: nobody hops, no trolley
// is anywhere but at its picker's hands, nobody snaps round. The sim may move well and the picture still jump: a pose
// that is blended in some phases only, or a trolley at rest drawn where it is not.
//   node scripts/test_drawn_frames.js [hours]
const assert = require("node:assert/strict");
const {create} = require("./session");
const {FIXED_DT} = require("../src/core/sim");
const {renderedPose, interpolateTrolley} = require("../src/core/footwear/renderPose");
const {racksForGrid, trolleyRackOverlap} = require("../src/core/sim/movement/rackClearance");

const HOURS = Number(process.argv[2] || .5), FRAMES = 10; // of a tick
const FIELD = {packFlow:"handled",moveRule:"autonomous",scanRule:"physical",liftRule:"two-stop"};
const MOST = {body:.08,cart:.12,turn:.35,swing:.2}; // m, m, rad, rad in a frame of 25 ms
const angle = a=>Math.abs(Math.atan2(Math.sin(a),Math.cos(a)));
let failed = 0;

// Two clear poses with a rack corner between them: the blend stops short of it, and does not where there is none.
{
  const rack = [{x0:0,x1:4,z0:0,z1:1}], a = {x:-.9,z:-.05,heading:Math.PI/2}, b = {x:.05,z:-.62,heading:.02};
  const pen = (x,z,h)=>trolleyRackOverlap(x,z,h,rack).pen;
  assert.ok(pen(a.x,a.z,a.heading) <= 1e-9 && pen(b.x,b.z,b.heading) <= 1e-9,"both ends are clear");
  let cut = 0;
  for (let k = 1; k < 20; k++) {
    const f = k/20, p = interpolateTrolley(a,b,f,rack), straight = pen(a.x+(b.x-a.x)*f,a.z+(b.z-a.z)*f,a.heading+(b.heading-a.heading)*f);
    if (straight > 1e-9) cut++;
    assert.ok(pen(p.x,p.z,p.h) <= 1e-9,"drawn in the rack at "+f);
    assert.equal(p.backedOff,straight > 1e-9);
    assert.equal(interpolateTrolley(a,b,f,[]).backedOff,false);
  }
  assert.ok(cut > 3,"the straight blend cuts the corner");
}

for (const [name,settings] of Object.entries({default:{},browser:{packFlow:"handled"},field:FIELD})) {
  const sim = create({strategy:"HYBRID",pickers:8,packers:4,forklifts:2,seed:11003,stockSeed:11003,rngMode:"isolated",
    dispatchPolicy:"shipped",freezePlan:false,fifoBatch:false,settings});
  const racks = racksForGrid(sim.traffic), last = new Map(), bad = [];
  let frames = 0, rests = 0;
  for (let tick = 0; tick < HOURS*3600/FIXED_DT; tick++) {
    sim.step(FIXED_DT);
    for (const p of sim.pickers) {
      for (let k = 1; k <= FRAMES; k++) {
        const o = renderedPose(p,sim.traffic.motion.states.get(p.id),k/FRAMES,racks), t = o.trolley, q = last.get(p.id);
        frames++;
        if (!p.active && t) rests++;
        const far = t ? Math.abs(Math.hypot(o.x-t.x,o.z-t.z)-1.02) : 0;
        if (q) {
          const d = {body:Math.hypot(o.x-q.x,o.z-q.z),turn:angle(o.heading-q.heading),
            cart:t && q.trolley ? Math.hypot(t.x-q.trolley.x,t.z-q.trolley.z) : 0,swing:t && q.trolley ? angle(t.h-q.trolley.h) : 0};
          for (const key of Object.keys(MOST)) if (d[key] > MOST[key]) bad.push(`${sim.simTime} s ${p.id} ${p.phase}: ${key} ${d[key].toFixed(2)} in a frame`);
        }
        if (far > .3) bad.push(`${sim.simTime} s ${p.id} ${p.phase}: ${far.toFixed(2)} m from the bar`);
        last.set(p.id,o);
      }
    }
  }
  assert.ok(frames > 1e5*HOURS && rests > 0,"nothing looked at");
  console.log(`${bad.length ? "FAIL" : "ok"} ${name}: ${frames} frames, ${bad.length} hops`);
  for (const b of bad.slice(0,8)) console.log("  "+b);
  failed += bad.length;
}
if (failed) process.exitCode = 1;
