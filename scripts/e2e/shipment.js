"use strict";
// From the unload shelf to the truck on screen: as many boxes, cartons, cages and pallets in the picture as the engine
// has, and the order details that say where each pair of an order is. SHOT_DIR keeps close-ups.
const assert = require("node:assert/strict");
const {launch} = require("./cdp");
(async()=>{
  const url = new URL("3d/", process.env.BASE_URL || "http://localhost:3001/");
  url.searchParams.set("debug","1"); url.searchParams.set("lang","ko"); // these checks read Korean text
  const errors = [], b = await launch({bundleOrigin:url.origin, dir:process.env.SHOT_DIR, windowSize:"1366,900",
    onEvent:m=>{ if(m.method==="Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description); }});
  const {send,ev,waitFor} = b;
  const frame = ()=>ev("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
  // Look from `from` at `to`, both [x,y,z] in world metres.
  const shot = async(name,from,to)=>{
    if (!process.env.SHOT_DIR) return;
    if (from) await ev(`(()=>{const V=w.camera.position.constructor;w.nav.clearFollow();w.nav.setMode("orbit");w.nav.goTo(new V(...${JSON.stringify(from)}),new V(...${JSON.stringify(to)}));w.camera=w.nav.activeCamera})()`);
    await frame();
    await b.shot("shipment-"+name);
  };
  try {
    await send("Emulation.setDeviceMetricsOverride",{width:1366,height:860,mobile:false,deviceScaleFactor:1});
    await send("Page.navigate",{url:url.href});
    await waitFor("!!document.querySelector('#Depots li')");
    await ev("[...document.querySelectorAll('#Depots li')].find(l=>l.textContent==='FOOTWEAR-RANDOM').click()");
    await waitFor("!!window.__wms?.timeline");
    await ev(`window.q=s=>document.querySelector(s);window.w=__wms;window.t=w.timeline;window.k=t.packing.goods.pools;
      window.until=(test,max=7200)=>{t.paused=false;for(let i=0;i<max*4;i++){t.update(.25);if(test(w.sim)){t.paused=true;t.display();return true}}t.paused=true;t.display();return false};
      window.drawn=()=>{const s=w.sim,v=t.packing.view,shoes=v.stations.reduce((n,x)=>n+x.shelf.items.length+(x.bench?x.bench.count:0),0)+s.packStations.reduce((n,x,i)=>n+(t.packing.stationViews[i]&&!t.packing.stationViews[i].cart.visible?v.stations[i].arms.length:0),0);
        const boxes=s.packStations.reduce((n,x)=>n+(x.outgoing?.length||0)+(x.packer?.load.length||0),0)+v.containers.reduce((n,c)=>n+c.cartons.length,0);
        return {shoes:[k.pairs.mesh.count,shoes],boxes:[k.cartons.mesh.count,boxes],cages:[k.cages.mesh.count,v.containers.filter(c=>c.kind==='CAGE').length],pallets:[k.pallets.mesh.count,v.containers.filter(c=>c.kind!=='CAGE').length]}};
      t.realismConfig={...t.realismConfig,packFlow:'handled'};t.sim=null;t.reset(true);t.setPickerCount(8);q('[data-play]').click();`); // the flow whose people, cages and jack are counted here; the line flow: e2e/line.js
    assert.equal(await ev("w.sim.traffic.packLine!==undefined"),true);
    const same = async where=>{ const d = await ev("drawn()"); for (const [k,[a,n]] of Object.entries(d)) assert.equal(a,n,where+": "+k); return d; };
    const st = await ev("w.sim.packStations.slice(0,4).map(s=>({x:s.x,z:s.z,type:s.stationType}))"), east = await ev("w.sim.bounds.east"), dock = await ev("w.sim.doorZs");

    // 1. Unloading: the shelf grows by one while somebody stands there.
    assert(await ev("until(s=>s.pickers.some(p=>{const u=s.unloadState(p);return u&&u.index===4&&u.total>8}))"));
    const p = await ev("(()=>{const p=w.sim.pickers.find(p=>w.sim.unloadState(p)?.index===4);const s=w.sim.packStations[w.sim.unloadTable(p)];return {i:p.index,x:s.x,z:s.z,n:w.sim.pairsOnShelf(s.index).length}})()");
    await same("unloading");
    await shot("unload",[p.x-3.6,2.6,p.z-2.6],[p.x-1,.9,p.z-.4]);
    await ev(`until(s=>s.unloadState(s.pickers[${p.i}])?.index===5)`);
    await same("one more");
    // A world/local mix-up can send the rendered carton metres away while all counts still agree.
    assert(await ev("until(s=>s.pickers.some(p=>{const u=s.unloadState(p);return u&&u.t>.52&&u.t<.68}))"));
    const distances = await ev(`(()=>{
      const p=w.sim.pickers.find(p=>{const u=w.sim.unloadState(p);return u&&u.t>.52&&u.t<.68});
      const view=w.picking.pickers.find(v=>v.agentId===p.id), cart=view.trolley;
      const n=cart.allocator.totes[w.sim.unloadState(p).compartmentIndex].boxes.length-1;
      const m=view.rig.matrix.clone(), V=w.camera.position.constructor;
      cart.loaded.getMatrixAt(n,m);
      const box=cart.group.localToWorld(new V().setFromMatrixPosition(m));
      return ["handL","handR"].map(k=>view.human.map[k].localToWorld(new V(0,-.055,0)).distanceTo(box));
    })()`);
    assert(distances.every(d=>d<.23), "both palms around the same carton: "+distances);

    // 2. Packing a store carton and a parcel, step by step.
    for (const type of ["b2b","ecom"]) for (const step of ["fill","seal","label"]) {
      const at = await ev(`until(s=>t.packing.view&&t.packing.view.stations.some((v,i)=>s.packStations[i].stationType==='${type}'&&v.bench&&v.bench.step==='${step}'&&v.bench.share>.55&&v.bench.count>1))&&
        t.packing.view.stations.findIndex((v,i)=>w.sim.packStations[i].stationType==='${type}'&&v.bench?.step==='${step}'&&v.bench.share>.55)`);
      assert(at !== false && at >= 0,type+" "+step);
      await same(type+" "+step);
      await shot(type+"-"+step,[st[at].x+1.7,2.3,st[at].z+2.1],[st[at].x-.2,.95,st[at].z]);
    }
    // 3. Bays: film on a pallet, the jack with a pallet, a cage on its way, trucks.
    assert(await ev("until(s=>s.outbound.bayB.shuttle.load&&s.outbound.bayB.shuttle.phase==='move'&&s.outbound.bayB.shuttle.pathIdx>0)"));
    await same("jack");
    await shot("jack",[east-11,4.2,dock[1]+4.5],[east-3,.5,dock[1]-1.2]);
    assert(await ev("until(s=>s.outbound.bayA.truck.state==='loading'&&s.outbound.bayA.truck.elapsed>4&&s.outbound.bayA.truck.elapsed<6&&s.outbound.bayA.readyCages.length>0)"));
    await same("cage");
    await shot("cage",[east-10,3.6,dock[0]+4],[east-2,.6,dock[0]]);
    await shot("area",[st[1].x-1,7,st[1].z+9],[st[1].x+4,.4,st[1].z]);
    await shot("bays",[east-17,9,dock[1]+6],[east-4,.2,dock[1]-2]);

    // 4. Order details: destination, counts, one row per pair, and where it is.
    const order = await ev("(()=>{const o=[...w.sim.wms.salesOrders.values()].filter(o=>o.status==='SHIPPED'&&o.pickedQty>2);return o[o.length-1].id})()");
    await ev(`q('[data-orders-tab]')?.click();q('[data-tab=orders]').click()`);
    await ev(`q('.wm_query input').value='${order}';q('.wm_query').requestSubmit()`);
    await ev("q('.wm_rows tr[data-id]').click()");
    await ev("[...document.querySelectorAll('.wm_links button')].find(b=>b.textContent==='작업 라인').click()");
    const text = await ev("q('.wm_lines').textContent");
    assert.match(text,/배송 (택배|매장) · (예정 )?도크 [ABC] · \S+ OUT-[ABC] \d+회차/);
    assert.match(text,/전산: 주문 \d+.*실물 \d+켤레: 출발 \d+/s);
    assert.match(text,/수량 대조 일치/);
    assert.match(text,/BOX-.*P\d · [A-Z].*CTN-\d+.*출발 · (CAGE|PALLET|LOT)-\d+/s);
    await shot("order");
    // The physical side is for research: with the same order open, no role sees it.
    for (const role of ["picker","operator","supervisor"]) {
      await ev(`q('[data-role]').value='${role}';q('[data-role]').onchange()`);
      const seen = await ev("[...document.querySelectorAll('[data-role-tab]')].map(n=>{n.click();return q('.footwear').innerText}).join()");
      assert.ok(seen.length > 100 && !/실물 상자|실물의 전산 기록|지금 위치|수량 대조|BOX-|CTN-/.test(seen) && !(await ev("q('.wm_lines').checkVisibility()")),role+" sees the physical record");
    }
    await ev("q('[data-role]').value='researcher';q('[data-role]').onchange()");
    if (process.env.SHOT_DIR && await ev("until(s=>s.outbound.bayB.truck.load?.containers.length>1)")) {
      await ev("q('[data-tab=scene]').click()");
      await shot("trailer",[east-2.5,2.3,dock[1]],[east+8,.6,dock[1]]);
    }
    // 5. A reset leaves nothing behind.
    await ev("t.reset&&t.reset()");
    await frame();
    assert.deepEqual((await ev("drawn()")).boxes,[0,0]);
    assert.deepEqual(errors,[]);
    console.log("shipment: PASS");
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exit(1);});
