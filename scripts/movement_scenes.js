const { Movement, queueSpot } = require("../src/core/sim/movement");
const { TrafficGrid } = require("../src/core/footwear/TrafficGrid");
const dt = .05;
const person = (id,x,z,gx,gz,opts) => ({ id,x,z,goal:{x:gx,z:gz},...opts });
const scenes = {
  aisle: () => [person("A",-5,0,8,0,{cart:true,narrow:true}),
    person("B",6,1.35,-6,0,{cart:true,narrow:true})],
  squeeze: () => [person("P",-5,0,5,0,{narrow:true}),{id:"T",x:0,z:-.37,parked:true}],
  lift: () => [person("FL",-7,0,5,0,{vehicle:true,junction:true}),
    person("P",0,0,0,5)],
  crossing: () => [person("A",-5,0,5,0),person("B",0,-5,0,5),
    person("C",5,0,-5,0),person("D",0,5,0,-5)],
  lanes: () => Array.from({length:10},(_,i)=>{
    const sign = i%2 ? -1 : 1, r = Math.floor(i/2);
    return person("P"+i,-sign*(5+1.55*r),0,sign*(13-1.5*r),0);
  }),
  packing: () => Array.from({length:6},(_,i)=>{
    const {x,z} = queueSpot(i);
    return person("P"+i,x-2.6,4+.45*i,x,z,{queue:true});
  }),
};
function simulate(name,seed=9173) {
  const agents = scenes[name](), motion = new Movement(seed);
  const grid = new TrafficGrid({supportPoints:["LC","CC","RC"].map((label,i)=>({
    label:label+"-01", x:-5+i*10,y:0})),T:{x:x=>x,z:z=>z}});
  grid.motion = motion;
  const frames = [];
  for(let tick=0;tick<650;tick++) {
    const peers = motion.snapshot(agents);
    for(const a of agents) {
      if(a.parked) continue;
      let goal=a.goal;
      if(name==="aisle" && a.id==="B" && (grid.getAisle("L:0").pickers.has("A") || Math.abs(peers[0].x-4)<3 || peers[0].x < -3.85)) {
        goal={x:4,z:1.35};
        a.yielding=true;
      } else a.yielding=false;
      if(name==="lift") a.wait = !a.vehicle && peers[0].x < -3.4;
      const m=motion.step(a,peers,goal,dt,a.vehicle?1.6:1.15);
      if(name==="aisle") {
        const r=grid.tryStepPicker(a.id,a.x,a.z,m.nx,m.nz,[goal],0,dt);
        if(!r.allowed) throw Error("unexpected lock refusal "+r.reason);
        grid.verifyInvariants();
      }
      Object.assign(a,{x:m.nx,z:m.nz,heading:m.heading,ttc:m.ttc,v:m.travel/dt});
    }
    frames.push(agents.map(a=>({...a})));
  }
  return {frames,horns:motion.horns,alerts:motion.alerts};
}
module.exports={scenes,simulate,dt};
