"use strict";
const assert = require("node:assert/strict");
const {launch} = require("./cdp");

async function run() {
  const url = new URL(process.env.BASE_URL || "http://localhost:3001/");
  url.searchParams.set("debug","1");
  const errors = [];
  const b = await launch({bundleOrigin:url.origin, windowSize:"1366,900",
    hardware:process.env.HARDWARE==="1",
    onEvent:m=>{ if(m.method==="Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description); }});
  const {send,ev,waitFor}=b;
  const size=(width,height)=>send("Emulation.setDeviceMetricsOverride",{width,height,mobile:false,deviceScaleFactor:1});
  const click=s=>ev("q("+JSON.stringify(s)+").click()");
  try {
    await size(1280,800);
    await send("Page.navigate",{url:url.href});
    await waitFor("!!document.querySelector('#Depots li')");
    await ev(`window.q=s=>document.querySelector(s);
      q('#DepotGroup').value='research';q('#DepotGroup').onchange();
      q('#DepotSearch').value='random';q('#DepotSearch').oninput()`);
    assert.equal(await ev("document.querySelectorAll('#Depots li:not([hidden])').length"),1);
    await click("#Depots li:not([hidden]) button");
    await waitFor("!!window.__wms?.timeline");
    await ev(`window.w=__wms;window.t=w.timeline;
      q('[data-play]').click();t.update(180);t.paused=true;t.display();w.hoverDirty=true;
      window.rect=s=>q(s).getBoundingClientRect();`);
    for(const [width,height] of [[1280,800],[1366,768]]) {
      await size(width,height);
      assert(await ev("rect('.wm_sheet').top>=rect('#SimulationContainer').bottom-1 && rect('.fw_tools').left>=rect('.wm_sheet').right-1"));
    }
    await click("[data-tab=orders]");
    await waitFor("w.mapTick===720");
    assert(await ev("!!q('.wm_lines tbody tr') && rect('.wm_detail').bottom<=innerHeight"));
    assert.equal(await ev("q('.wm_rows tfoot td.numeric').textContent"),"24");
    await ev("q('.wm_query input').value=q('.wm_rows tr[data-id]').dataset.id;q('.wm_query').requestSubmit()");
    assert.equal(await ev("q('.wm_rows tfoot td.numeric').textContent"),"1");
    await click("[data-clear]");
    await click("[data-tab=tasks]");
    assert(await ev("!!q('.wm_rows tr[data-id]')"));
    await click("[data-tab=refill]");
    await click("[data-tab=stock]");
    await click(".wm_rows th button");
    await click(".wm_pages [data-next]");
    assert.match(await ev("q('[data-page]').textContent"),/^2 /);
    const loc=await ev("q('.wm_rows tr[data-id]').dataset.id");
    await ev("q('.wm_query input').value="+JSON.stringify(loc)+";q('.wm_query').requestSubmit()");
    await click(".wm_rows tr[data-id]");
    await click(".wm_links button");
    assert.equal(await ev("w.focus?.id"),loc);
    await click("[data-tab=stock]");
    assert.equal(await ev("q('.wm_query input').value"),loc);
    await click("[data-clear]");
    await click("[data-tab=workers]");
    await click(".wm_links button:nth-of-type(2)");
    assert.equal(await ev("w.nav.followAgent?.id"),"P1");
    await click("[data-tab=log]");
    await click(".wm_links button");
    assert(await ev("q('.wh_session').open"));
    await click(".wh_session [data-close]");
    await click("[data-view-all]");
    assert.equal(await ev("rect('.wm_sheet').width"),0);
    await click("[data-view-all]");
    await size(390,844);
    await click("[data-tree]");
    await click("[data-module=orders]");
    assert(await ev("rect('.wm_sheet').width>=350 && rect('.wm_header [data-sessions]').right<=innerWidth"));
    assert.equal(await ev("w.sim.tickCount"),720);
    assert.deepEqual(errors,[]);
    console.log("Monitor navigation, order detail, paging, search, 3D links, log and viewport checks passed");
  } finally {await b.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
