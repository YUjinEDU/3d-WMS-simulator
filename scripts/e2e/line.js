"use strict";
// The line flow on screen, as the browser starts it: as many cages, pallets and trucks in the picture as the engine has,
// people, containers and trucks move on smoothly from frame to frame, and after a reset every trolley stands as the
// engine has it. SHOT_DIR keeps pictures.
const assert = require("node:assert/strict");
const {launch} = require("./cdp");
(async()=>{
  const url = new URL("3d/", process.env.BASE_URL || "http://localhost:3001/");
  url.searchParams.set("debug","1"); url.searchParams.set("lang","ko"); // these checks read Korean text
  const errors = [], b = await launch({bundleOrigin:url.origin, dir:process.env.SHOT_DIR, windowSize:"1366,900",
    onEvent:m=>{ if(m.method==="Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description); }});
  const {send,ev,waitFor} = b;
  const shot = async(name,from,to)=>{
    if (!process.env.SHOT_DIR) return;
    await ev(`(()=>{const V=w.camera.position.constructor;w.nav.clearFollow();w.nav.setMode("orbit");w.nav.goTo(new V(...${JSON.stringify(from)}),new V(...${JSON.stringify(to)}));w.camera=w.nav.activeCamera;w.hoverDirty=true})()`);
    await ev("new Promise(r=>setTimeout(r,400))");
    await b.shot("line-"+name);
  };
  try {
    await send("Emulation.setDeviceMetricsOverride",{width:1366,height:860,mobile:false,deviceScaleFactor:1});
    await send("Page.navigate",{url:url.href});
    await waitFor("!!document.querySelector('#Depots li')");
    await ev("[...document.querySelectorAll('#Depots li')].find(l=>l.textContent==='FOOTWEAR-RANDOM').click()");
    await waitFor("!!window.__wms?.timeline?.sim");
    await ev(`window.w=__wms;window.t=w.timeline;window.L=t.packing.line;
      window.until=(test,max=5400)=>{t.paused=false;for(let i=0;i<max*4;i++){t.update(.25);if(test(w.sim)){t.paused=true;t.display();return true}}t.paused=true;t.display();return false};
      window.trucks=s=>[s.inboundTruck,s.outbound.bayB.truck,s.outbound.bayC.truck];
      window.drawn=()=>{const s=w.sim,l=s.line,all=[...l.places,...l.lanes.B,...l.lanes.C].map(p=>p.container);
        for(const x of l.workers) if(x.rig&&x.rig!==l.jack) all.push(x.rig.load);
        all.push(l.jack.load,...trucks(s).slice(1).filter(k=>k.phase!=="away"&&k.phase!=="called"&&k.load).flatMap(k=>k.load.containers));
        const n=kind=>all.filter(c=>c&&c.kind===kind).length;
        return {cages:[L.pools.cages.mesh.count,n("CAGE")],pallets:[L.pools.pallets.mesh.count,n("PALLET")],
          trucks:[L.trucks.filter(d=>d.truck&&d.truck.group.visible).length,trucks(s).filter(k=>k.phase!=="away"&&k.phase!=="called").length]}};
      window.carts=()=>w.sim.pickers.map((p,i)=>{const T=w.sim.traffic.motion.state(p.id).trolley,u=w.picking.pickers[i];if(!T||!u||!u.rig.visible)return 0;
        u.rig.updateMatrixWorld(true);const V=w.camera.position.constructor,at=u.trolley.group.localToWorld(new V(0,0,0)),on=u.trolley.group.localToWorld(new V(1,0,0)).sub(at);
        return Math.max(Math.hypot(at.x-T.x,at.z-T.z),Math.abs(Math.sin(Math.atan2(on.z,on.x)-T.heading)))});
      1`);
    assert.equal(await ev("w.sim.config.packFlow"),"line");
    const same = async where=>{ for (const [k,[a,n]] of Object.entries(await ev("drawn()"))) assert.equal(a,n,where+": "+k); };
    await ev("t.setPickerCount(6);document.querySelector('[data-play]').click();t.paused=true");
    // The picture against the engine, at whatever is under way.
    const seen = {};
    for (const [name,test,...view] of [
      ["put","s.line.belt.items.length>2",[14,6,16],[16,1,7]],
      ["cage","s.line.workers.some(x=>x.rig&&x.rig!==s.line.jack&&x.rig.load)",[27,6,4],[36,0,-6]],
      ["backing in","trucks(s)[2].phase==='in'&&s.simTime-trucks(s)[2].phaseAt>trucks(s)[2].phaseSec*.75",[80,28,25],[55,0,-10]],
      ["load","trucks(s)[2].load&&trucks(s)[2].load.containers.length>0",[33,3.2,-2],[44,.8,-8]],
      ["film","s.line.places.some(p=>p.phase==='film')",[23,5,15],[28,.5,7]],
      ["jack","!!s.line.jack.load",[24,6,14],[33,.5,4]],
      ["store truck","trucks(s)[1].load&&trucks(s)[1].load.containers.length>0",[34,3.4,-9],[44,.8,-14]],
      ["out","trucks(s).some(k=>k.phase==='out'&&s.simTime-k.phaseAt>25)",[80,28,25],[55,0,-10]]]) {
      assert(await ev(`until(s=>${test})`),name+" did not come");
      await same(name);
      seen[name] = await ev("Math.round(w.sim.simTime)");
      await shot(name.replace(/ /g,"-"),...view);
    }
    // From frame to frame, 20 a second at 1x: nobody hops. A truck drives at most 8 m/s on the road, people and rigs 1.6.
    const most = await ev(`(()=>{const at=()=>{const m=new Map();for(const [id,v] of L.workers)m.set(id,[v.group.position.x+v.human.group.position.x,v.group.position.z+v.human.group.position.z]);
        L.trucks.forEach((d,i)=>{if(d.truck&&d.truck.group.visible){const e=d.truck.bed.matrixWorld.elements;m.set("T"+i,[e[12],e[14]])}});return m};
      const out={truck:0,person:0};until(s=>trucks(s).some(k=>k.phase==="in"));t.paused=false;let was=at();
      for(let i=0;i<4000;i++){t.update(.05);t.display();const now=at();for(const [k,p] of now){const q=was.get(k);if(q){const d=Math.hypot(p[0]-q[0],p[1]-q[1]),n=k[0]==="T"?"truck":"person";out[n]=Math.max(out[n],d)}}was=now}
      t.paused=true;return out})()`);
    assert(most.truck > .05 && most.truck < .45,"a truck moved "+most.truck+" m in 0.05 s");
    assert(most.person > .02 && most.person < .12,"a dock worker moved "+most.person+" m in 0.05 s");
    // A reset in the middle of it.
    await ev("t.reset(true);t.display();new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
    const off = await ev("Math.max(...carts())");
    assert(off < .02,"a trolley is drawn "+off+" from where it is after a reset");
    await same("after a reset");
    // No more than six stations stand in one row.
    await ev("t.setPackStationCount(8)");
    assert.equal(await ev("w.sim.packStationCount"),4);
    assert.match(await ev("t.watchNote.textContent"),/4대/);
    await ev("t.reset(true);t.display()");
    assert.deepEqual(await ev("[w.sim.packStationCount,t.packStationCount,document.querySelector('[data-packers]').value]"),[6,6,"6"]);
    assert.deepEqual(errors,[]);
    console.log("line: PASS",JSON.stringify(seen),"most in a frame",JSON.stringify(most));
  } finally { await b.close(); }
})().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
