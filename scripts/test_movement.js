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
assert.equal(grid.motion.state("P").park.exit,2);
assert(grid.tryStepPicker("P",-3.9,0,-3.8,0,route,1,dt).allowed);
assert(!grid.requestForkliftAisle("FL","L:0",5,0,dt).allowed);
assert(!grid.tryStepPicker("Q",4,0,3.8,0,route,1,dt).allowed);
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
assert.equal(cruisePast(1,2.15),clear,"fork length must not inflate vehicle width near front");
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
for(let i=1;i<spots.length;i++) {
  const d=dist(spots[i],spots[i-1]);
  assert(d>=.8 && d<=1.2);
}
assert.notDeepEqual(simulate("lanes",42).frames[30],simulate("lanes",43).frames[30]);
console.log("table promotion and seed variation passed");
