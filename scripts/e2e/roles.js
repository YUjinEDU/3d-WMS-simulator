"use strict";
// Role workspace: only the projection is on screen, focusable or downloadable, and the run survives the visit.
const assert = require("node:assert/strict");
const {launch} = require("./cdp");
const {roleView} = require("../../src/core/session/roleView");
const {create} = require("../session");
const {playTo} = require("../../src/core/session/recording");
(async()=>{
  const url = new URL("3d/", process.env.BASE_URL || "http://localhost:3001/");
  url.searchParams.set("debug","1"); url.searchParams.set("lang","ko"); // these checks read Korean text
  const errors = [], b = await launch({bundleOrigin:url.origin, dir:process.env.SHOT_DIR, windowSize:"1366,900",
    onEvent:m=>{ if(m.method==="Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description); }});
  const {send,ev,waitFor} = b, size=(width,height)=>send("Emulation.setDeviceMetricsOverride",{width,height,mobile:false,deviceScaleFactor:1});
  try {
    await size(1280,800);
    await send("Page.navigate",{url:url.href});
    await waitFor("!!document.querySelector('#Depots li')");
    await ev("[...document.querySelectorAll('#Depots li')].find(l=>l.textContent==='FOOTWEAR-RANDOM').click()");
    await waitFor("!!window.__wms?.timeline");
    const file = await ev(`window.q=s=>document.querySelector(s);window.w=__wms;window.t=w.timeline;t.setPickerCount(6);q('[data-play]').click();t.update(900);t.paused=true;t.display();
      URL.createObjectURL=b=>{window.saved=b;return 'blob:x'};HTMLAnchorElement.prototype.click=()=>{};
      window.role=(r)=>{q('[data-role]').value=r;q('[data-role]').onchange();};
      t.recording.file(w.sim,window.__BUILD__)`);
    const sim = create(file.initial); playTo(sim,file);
    for (const [role,tabs] of [["picker",3],["operator",6],["supervisor",4]]) {
      await ev("role('"+role+"')");
      const expected = roleView(sim,role,"P1");
      assert.equal(await ev("document.querySelectorAll('[data-role-tab]').length"),tabs);
      for (const t of expected.tables) {
        await ev("q('[data-role-tab="+t.id+"]').click()");
        const rows = await ev("[...document.querySelectorAll('.role_rows tbody tr')].map(r=>[...r.cells].map(c=>c.textContent))");
        if (t.rows.length) assert.deepEqual(rows,t.rows.slice(0,200).map(r=>r.values.map(String)));
        await ev("q('[data-role-csv]').click()");
        assert.equal(await ev("saved.text().then(s=>s.split('\\r\\n').length)"),t.rows.length+1);
      }
      // Nothing outside the role workspace is visible or reachable by keyboard. The picker may open its own PDA
      // (scripts/e2e/scanning.js), nobody else has even the button.
      assert.equal(await ev("q('[data-terminal]').checkVisibility()"),role === "picker");
      assert.deepEqual(await ev(`[...document.querySelectorAll('.footwear *')].filter(n=>!n.closest('.wm_role') && !n.closest('[data-role]') && !n.closest('.wm_header>b') && !(${role === "picker"} && n.matches('[data-terminal]')) &&
        !n.matches('.wm_monitor,.wm_header') && n.checkVisibility({visibilityProperty:true}) && n.getClientRects().length).map(n=>n.outerHTML.slice(0,80))`),[]);
      if (process.env.SHOT_DIR) await b.shot("role-"+role);
    }
    await ev("q('[data-role-back]').click()");
    assert.equal(await ev("w.sim.tickCount"),file.endTick-240);
    await ev("q('[data-role-back]').click()");
    await ev("q('[data-role-restore]').click()");
    assert.deepEqual(await ev("t.recording.file(w.sim,window.__BUILD__)"),file);
    await ev("role('researcher');q('[data-tab=tasks]').click();[...document.querySelectorAll('.wm_links button')].find(b=>b.textContent.startsWith('WMS 담당에게')).click()");
    assert.equal(await ev("q('.role_rows tr[aria-selected]').cells[0].textContent===q('.wm_rows tr[aria-selected=true]').dataset.id && q('[data-role]').value"),"operator");
    await size(390,844);
    assert(await ev("q('.wm_role').scrollWidth<=innerWidth && q('.role_rows').getBoundingClientRect().height>200"));
    if (process.env.SHOT_DIR) await b.shot("role-narrow");
    await size(1280,800);
    await ev("role('researcher')");
    assert(await ev("q('.wm_rows').getBoundingClientRect().height>100 && !q('canvas').closest('[inert]')"));
    if (process.env.SHOT_DIR) await b.shot("role-back");
    assert.deepEqual(errors,[]);
    console.log("Role workspace matches the Node projection, hides the rest, exports only its own rows and restores the run");
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
