"use strict";
const assert = require("node:assert/strict");
const {launch} = require("./cdp");
const {reproduce} = require("../session");

async function run() {
  const url = new URL("3d/", process.env.BASE_URL || "http://localhost:3001/");
  url.searchParams.set("debug","1"); url.searchParams.set("lang","ko"); // these checks read Korean text
  const b = await launch({bundleOrigin:url.origin, dir:process.env.SHOT_DIR,windowSize:"1280,800"});
  const {ev,send,waitFor} = b;
  try {
    await send("Page.navigate",{url:url.href});
    await waitFor("!!document.querySelector('#Depots li')");
    await ev("[...document.querySelectorAll('#Depots li')].find(l=>l.textContent==='FOOTWEAR-RANDOM').click()");
    await waitFor("!!window.__wms?.timeline");
    const file = await ev(`(() => {
      const t = __wms.timeline;
      window.q = s=>document.querySelector(s);
      window.change = (s,v) => { q(s).value=v; q(s).dispatchEvent(new Event('change')); };
      URL.createObjectURL = b=>{window.savedBlob=b; return 'blob:dummy'};
      HTMLAnchorElement.prototype.click = ()=>{};
      q('[data-play]').click();
      t.update(25);
      change('[data-pickers]',4);
      change('[data-packers]',3);
      q('[data-realism]').click();
      t.update(155);
      q('[data-session]').click();
      q('[data-pin]').click();
      q('[data-save-run]').click();
      return t.recording.file(t.sim,window.__BUILD__);
    })()`);
    assert.equal(file.endTick,720);
    assert.equal(file.commands.length,3);
    assert.deepEqual(await ev("savedBlob.text().then(JSON.parse)"),file);
    if(process.env.SHOT_DIR) await b.shot("session");
    const report = reproduce(file);
    assert.deepEqual(report.result,file.result);
    assert.equal(report.matched,true);
    await ev("q('[data-back]').click();q('[data-jump]').click()");
    assert.equal(await ev("__wms.sim.tickCount"),600);
    await ev("q('[data-forward]').click();q('[data-jump]').click()");
    assert.equal(await ev("__wms.sim.tickCount"),720);
    await ev(`(async () => {
      const dt=new DataTransfer();
      dt.items.add(new File([savedBlob],"warehouse.json",{type:"application/json"}));
      q('[data-file]').files=dt.files;
      await q('[data-file]').onchange();
      await q('[data-jump]').onclick();
    })()`);
    assert.match(await ev("q('.wh_session footer').textContent"),/일치합니다/);
    assert.equal(await ev("__wms.sim.tickCount"),720);
    await ev("q('[data-csv]').click()");
    assert.match(await ev("savedBlob.text()"),/staffed_rate_v1/);
    await ev("q('[data-seed]').value=0; q('[data-stock]').value=41; q('[data-lifts]').value=1;q('[data-new]').click()");
    assert.deepEqual(await ev("[__wms.sim.tickCount,__wms.sim.config.seed,__wms.sim.config.stockSeed,__wms.sim.forklifts.length]"),[0,0,41,1]);
    console.log("Browser/Node, same-tick commands, file, seek, comparison and zero seed passed");
  } finally {await b.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1});
