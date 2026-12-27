"use strict";
const assert = require("node:assert/strict");
const { simulator } = require("./addresses");
const {reproduce} = require("../session");
const {launch} = require("./cdp");

async function run() {
  const url = simulator("http://localhost:3001/");
  url.searchParams.set("debug","1"); url.searchParams.set("list","1"); url.searchParams.set("lang","ko"); // this check searches the list; these checks read Korean text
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
      q('#DepotSearch').value='random';q('#DepotSearch').oninput()`);
    assert.equal(await ev("document.querySelectorAll('#Depots li:not([hidden])').length"),1);
    await click("#Depots li:not([hidden]) button");
    await waitFor("!!window.__wms?.timeline");
    await ev(`window.w=__wms;window.t=w.timeline;
      q('[data-play]').click();t.update(180);t.paused=true;t.display();w.hoverDirty=true;
      window.rect=s=>q(s).getBoundingClientRect();`);
    for(const [width,height] of [[1280,800],[1366,768]]) {
      await size(width,height);
      assert(await ev("rect('.wm_crew').height>0 && rect('.fw_tools').left>=rect('#SimulationContainer').right-1"));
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
    await size(1280,800);
    await click("[data-tab=scene]");
    await ev(`t.setPickerCount(8); t.reset(true); q('[data-play]').click();
      t.update(180); t.paused=true; t.display(); w.hoverDirty=true;`);
    await waitFor("document.querySelectorAll('.crew_list button:not([hidden])').length===8");
    for(const [width,height] of [[1280,800],[1366,768]]) {
      await size(width,height);
      for(const side of [true,false]) {
        assert.equal(await ev("!!q('.crew_right')"),side);
        assert(await ev("q('.crew_list').scrollHeight<=q('.crew_list').clientHeight+1 && rect('[data-picker=P8]').bottom<innerHeight"));
        await click("[data-dock]");
      }
    }
    await click("[data-picker=P8]");
    assert.equal(await ev("w.nav.followAgent.id"),"P8");
    await click("[data-waiting]");
    assert.match(await ev("w.nav.followAgent.id"),/^P\d$/);
    await ev("t.watch.value='10';t.paused=false;t.update(3600)");
    // Where it stops depends on the movement rules; that it stops at the first long wait does not.
    const waits=await ev("t.paused && [w.sim.tickCount,t.watchNote.textContent,w.sim.pickers.filter(p=>p.active&&p.blockedReason).map(p=>p.id)]");
    assert(waits && waits[0]>720 && waits[0]<720+3600*4);
    assert(waits[2].includes(waits[1].match(/P\d/)[0]));
    await ev("t.watch.value='short';t.paused=false;t.update(14400)");
    assert(await ev("t.paused && w.sim.tickCount<14400*4"));
    assert.match(await ev("t.watchNote.textContent"),/부족/);
    assert.equal(reproduce(await ev("t.recording.file(w.sim,window.__BUILD__)")).matched,true);
    const snapshot=await ev("t.recording.file(w.sim,window.__BUILD__)");
    await click("[data-sessions]");
    await click("[data-compare]");
    await click("[data-calc]");
    await click("[data-cancel]");
    await click("[data-calc]");
    await waitFor("!q('[data-output]').hidden || !q('[data-calc]').disabled");
    assert(await ev("!q('[data-output]').hidden"),await ev("q('.wh_session footer').textContent"));
    assert.deepEqual(await ev("t.recording.file(w.sim,window.__BUILD__)"),snapshot);
    assert.equal(await ev("document.querySelectorAll('[data-series]>div').length"),5);
    await ev("URL.createObjectURL=blob=>{window.exported=blob;return 'blob:test'};HTMLAnchorElement.prototype.click=()=>{}");
    await click("[data-export]");
    assert.equal(await ev("exported.text().then(s=>s.trim().split('\\n').length)"),31);
    await click("[data-arms]>div:last-child button:last-child");
    const branch=await ev("exported.text().then(JSON.parse)");
    assert.equal(branch.endTick,snapshot.endTick+3600);
    assert.equal(reproduce(branch).matched,true);
    await click("[data-arms]>div:first-child button:first-of-type");
    await click("[data-jump]");
    assert(await ev("w.sim.tickCount>3265 && !!w.nav.followAgent?.id"));
    await click("[data-restore]");
    assert.deepEqual(await ev("t.recording.file(w.sim,window.__BUILD__)"),snapshot);
    await click(".wh_session [data-close]");
    await click("[data-tile=short]");
    assert.equal(await ev("q('.wm_query select').value"),"부족");
    await click("[data-tab=scene]");
    await click("[data-tile=ira]");
    assert.equal(await ev("q('.wm_query select').value"),"불일치");
    assert.deepEqual(errors,[]);
    console.log("Monitor navigation, order detail, paging, search, 3D links, log and viewport checks passed");
  } finally {await b.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
