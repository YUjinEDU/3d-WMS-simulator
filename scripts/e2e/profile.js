"use strict";
const {launch,sleep} = require("./cdp");
const fs = require("node:fs");
const duration = Number(process.env.PROFILE_SECONDS || 30);
const url = new URL("3d/", process.env.BASE_URL || "http://localhost:3001/");
url.searchParams.set("debug","1");
function emit(record) {
  console.log(JSON.stringify(record));
  if (process.env.PROFILE_LOG) fs.appendFileSync(process.env.PROFILE_LOG,JSON.stringify(record)+"\n");
}
async function run() {
  if (!Number.isFinite(duration) || duration<6) throw Error("PROFILE_SECONDS >= 6");
  const b = await launch({bundleOrigin:url.origin, hardware:true});
  const {send,ev,waitFor} = b;
  try {
    await send("Page.navigate",{url:url.href});
    await waitFor("!!document.querySelector('#Depots li')");
    await ev("[...document.querySelectorAll('#Depots li')].find(l=>l.textContent==='FOOTWEAR-RANDOM').click()");
    await waitFor("!!window.__wms?.timeline");
    const info = await ev(`(() => {
      const w=__wms, gl=w.renderer.getContext(), dbg=gl.getExtension('WEBGL_debug_renderer_info');
      return {model:__BUILD__.model,gpu:dbg?gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL):'unknown',
        width:innerWidth,height:innerHeight,pixelRatio:w.renderer.getPixelRatio()};
    })()`);
    emit(info);
    if (/swiftshader|software|llvmpipe|unknown/i.test(info.gpu)) throw Error("Hardware GPU unavailable");
    await ev(`(() => {
      const w=__wms;
      w.timeline.play.click();
      window.samples=[];
      let last=performance.now();
      requestAnimationFrame(function frame(){
        const now=performance.now();
        samples.push([now-last,w.renderer.info.render.calls]);
        last=now;
        requestAnimationFrame(frame);
      });
    })()`);
    await sleep(1500);
    const start=Date.now();
    const segment = Math.min(60000, duration*1000/3);
    for (let i=0; Date.now()-start < duration*1000; i++) {
      const mode = ["overview","shoulder","top"][i%3];
      await ev(mode === "overview" ? "__wms.goPreset(1)" : "__wms.followAgent('P1','"+mode+"')");
      await ev("samples=[]; true");
      const lag=[];
      const until = Math.min(start+duration*1000,Date.now()+segment);
      while (Date.now()<until) {
        await sleep(Math.min(1500,until-Date.now()));
        const t = performance.now();
        await send("Input.dispatchMouseEvent",{type:"mouseMoved",x:660+lag.length%30,y:340});
        await ev("new Promise(r=>requestAnimationFrame(()=>r(true)))");
        lag.push(performance.now()-t);
      }
      const data = await ev(`(() => {
        const w=__wms;
        const frame=samples.map(r=>r[0]).sort((a,b)=>a-b);
        const calls=samples.map(r=>r[1]).sort((a,b)=>a-b);
        return {frames:frame.length,p95_ms:frame[Math.floor(.95*frame.length)],calls:calls[Math.floor(.5*calls.length)],
          tick:w.sim.tickCount,heapObjects:w.renderer.info.memory,actual:w.nav.followAgent?w.nav.followStyle:w.nav.mode};
      })()`);
      const heap=await send("Runtime.getHeapUsage");
      emit({mode,elapsed_s:(Date.now()-start)/1000,...data,heap_MiB:+(heap.usedSize/1048576).toFixed(2),
        pointerToFrameP95_ms:+lag.sort((a,b)=>a-b)[Math.floor(lag.length*.95)]?.toFixed(2)});
    }
  } finally {await b.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1});
