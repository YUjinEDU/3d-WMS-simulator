"use strict";
// Run against npm start. Stub clipboard writes so the user's clipboard stays intact.
const assert = require("node:assert/strict");
const { launch } = require("./cdp");

async function run() {
  const url = new URL("3d/", process.env.BASE_URL || "http://localhost:3001/").href;
  const browser = await launch({ bundleOrigin: url });
  const { send, ev, waitFor } = browser;
  try {
    const debug = new URL(url);
    debug.searchParams.set("debug", "1"); debug.searchParams.set("lang", "ko"); // this check reads Korean text
    await send("Page.navigate", { url: debug.href });
    const depot = "[...document.querySelectorAll('#Depots li')].find(l=>l.textContent==='FOOTWEAR-RANDOM')";
    await waitFor("!!" + depot);
    await ev(depot + ".click()");
    await waitFor("!!document.querySelector('[data-capture]')");
    await ev(`window.el = s => document.querySelector(s);
      el('.fw_observe summary').click();
      el('[data-capture]').click();
      window.readReport = () => el('[data-observation]').value`);
    const initial = await ev("readReport()");
    assert.match(initial, /FOOTWEAR-RANDOM/);
    assert.match(initial, /tick 0 /);
    await ev("el('[data-play]').click(); el('[data-act=follow]').click()");
    await waitFor("el('.fw_clock').textContent.match(/\\+0:0[1-9]/) !== null || el('[data-k=waveSub]').textContent.includes('active')");
    await ev("el('[data-play]').click()");
    assert.equal(await ev("readReport()"), initial);
    await ev("el('[data-capture]').click()");
    const report = await ev("readReport()");
    assert.match(report, /tick [1-9]/);
    assert.match(report, /추적 대상 피커/);
    assert.match(report, /#\d+ · 피킹/);
    assert.doesNotMatch(report, /undefined|NaN/);
    await ev(`Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}});
      el('[data-copy]').click()`);
    assert.equal(await ev("window.copied"), report);
    await ev("navigator.clipboard.writeText=async()=>{throw Error('denied')}; el('[data-copy]').click()");
    assert.ok(await ev("el('[data-observation]').selectionEnd === readReport().length && el('[data-copy-note]').textContent.includes('Ctrl+C')"));
    await waitFor("el('[data-picker-progress]').textContent.includes('P1')");
    await ev("el('[data-act=follow]').click()");
    await waitFor("el('[data-picker-progress]').textContent.includes('P2')");
    await ev("el('[data-track-top]').click()");
    await waitFor("__wms.nav.mode === 'top' && __wms.nav.followAgent.id === 'P2'");
    await ev("el('[data-track-top]').click(); const list=el('[data-track-picker]'); list.value='P1'; list.dispatchEvent(new Event('change'))");
    await waitFor("__wms.nav.mode === 'orbit' && __wms.nav.followAgent.id === 'P1'");
    assert.ok(await ev(`(() => {
      const nav = __wms.nav, pos = nav.followAgent.pos, cam = nav.activeCamera.position;
      return nav.clearance(pos.x,pos.z,cam.x-pos.x,cam.z-pos.z) === 1;
    })()`));
    assert.ok(await ev("el('[data-k=waveSub]').textContent.includes('부족')"));
    const target = await ev("el('[data-next-bin]').dataset.nextBin");
    assert.ok(target);
    await ev("el('[data-next-bin]').click()");
    await waitFor("__wms.focus?.id === " + JSON.stringify(target) + " && !__wms.nav.followAgent");
    await ev("el('[data-find-drift]').click()");
    await waitFor("!!el('.fw_cells tr.drift')");
    assert.ok(await ev(`(() => {
      const w=__wms, cells=w.sim.trueInventory.locations.get(w.focus.id);
      const rows=Array.from(document.querySelectorAll('.fw_cells tbody tr'));
      return rows.length===cells.length && cells.every((c,i)=> {
        const row=rows[i].cells;
        return row[0].textContent===c.key && +row[1].textContent===c.qty &&
          +row[2].textContent===w.sim.wms.getSystemQty(c) && +row[3].textContent===(w.sim.reserved.get(c)||0);
      });
    })()`));
    const before = await ev("JSON.stringify([__wms.sim.tickCount,__wms.sim.reserved.size,__wms.sim.wms.computeInventoryAccuracy()])");
    await ev("el('[data-only-drift]').click(); el('[data-capture]').click()");
    assert.ok(await ev("readReport().includes('위치 ' + __wms.focus.id)"));
    assert.ok(await ev("Array.from(document.querySelectorAll('.fw_cells tbody tr')).every(r=>!r.offsetHeight || r.classList.contains('drift'))"));
    assert.equal(await ev("JSON.stringify([__wms.sim.tickCount,__wms.sim.reserved.size,__wms.sim.wms.computeInventoryAccuracy()])"), before);
    for (const [width,height] of [[1280,800],[1366,768]]) {
      await send("Emulation.setDeviceMetricsOverride", {width,height,deviceScaleFactor:1,mobile:false});
      await waitFor("el('.fw_tools').getBoundingClientRect().right <= innerWidth && el('.fw_tools').getBoundingClientRect().bottom <= innerHeight");
    }
    // Advance synchronously so requestAnimationFrame cannot introduce a timing difference.
    const comparison = await ev(`(() => {
      const w = __wms, t = w.timeline;
      function run(inspect) {
        w.nav.clearFollow();
        t.reset(true);
        t.running = true;
        for (let i = 0; i < 6; i++) {
          t.update(30);
          if (inspect) {
            w.followAgent('P1', 'shoulder');
            w.drawMap();
            el('[data-capture]').click();
          }
        }
        t.paused = true;
        return JSON.stringify([w.sim.tickCount, w.sim.getKpis(), w.sim.bus.recentEvents(12)]);
      }
      const control = run(false);
      const observed = run(true);
      return [w.sim.tickCount, control === observed];
    })()`);
    assert.deepEqual(comparison, [720, true]);
    console.log("Observation, two pickers, inventory mismatch, copy fallback, panel bounds and 720-tick comparison passed");
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
