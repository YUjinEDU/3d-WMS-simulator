"use strict";
// The move rule on screen: chosen for a new run, its decisions and counts on the floor plan, the experiment table, replay.
const assert = require("node:assert/strict");
const {launch} = require("./cdp");
const {reproduce} = require("../session");
(async()=>{
  const url = new URL("3d/", process.env.BASE_URL || "http://localhost:3001/");
  url.searchParams.set("debug","1"); url.searchParams.set("lang","ko"); // these checks read Korean text
  const errors = [], b = await launch({bundleOrigin:url.origin, dir:process.env.SHOT_DIR, windowSize:"1366,900",
    onEvent:m=>{ if(m.method==="Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description); }});
  const {send,ev,waitFor} = b, size=(width,height)=>send("Emulation.setDeviceMetricsOverride",{width,height,mobile:false,deviceScaleFactor:1});
  const shot = name=>process.env.SHOT_DIR && b.shot("autonomous-"+name);
  try {
    await size(1280,800);
    await send("Page.navigate",{url:url.href});
    await waitFor("!!document.querySelector('#Depots li')");
    await ev("[...document.querySelectorAll('#Depots li')].find(l=>l.textContent==='FOOTWEAR-DEDICATED').click()");
    await waitFor("!!window.__wms?.timeline");
    await ev("window.q=s=>document.querySelector(s);window.w=__wms;window.t=w.timeline;t.setPickerCount(8);q('[data-play]').click();t.update(300);t.paused=true;t.display();q('[data-tab=floor]').click();q('[data-row=P1]').click()");
    // The original rule: nothing about decisions.
    assert.equal(await ev("w.sim.traffic.nav===undefined && q('.plan_move').hidden && !q('.plan_way').getAttribute('d')"),true);
    await ev("q('[data-sessions]').click();q('[data-pane-tab=fresh]').click()");
    assert.deepEqual(await ev("[...q('[data-rule=moveRule]').options].map(o=>o.textContent)"),["기존 이동","자율 이동","자율 이동 + 개인차"]);
    await ev("q('[data-rule=moveRule]').value='autonomous-styles';q('[data-rule=moveRule]').scrollIntoView()");
    await shot("setting");
    await ev("q('.wh_session [data-new]').click()");
    assert.match(await ev("q('.wh_session [data-context]').textContent"),/자율 이동 \+ 개인차/);
    // Not a change from here on, so the comparison of two conditions does not offer it.
    await ev("q('.wh_session [data-compare]').click()");
    assert.equal(await ev("[...q('.wm_compare:not(.wm_disrupt):not(.wm_repeat) [data-field]').options].some(o=>o.value==='moveRule')"),false);
    await ev("q('.wh_session [data-close]').click();q('[data-play]').click()");
    // On to the first way round somebody, then look at who walks it.
    const id = await ev(`(()=>{t.paused=false;for(let i=0;i<14400;i++){t.update(1);for(const [id,v] of w.sim.traffic.nav.views)if(w.sim.simTime-v.at<1 && v.options.some(o=>o.key===v.chosen && o.why==='pass')){t.paused=true;t.display();return id}}return null})()`);
    assert(id,"nobody was passed in four hours");
    await ev("q('[data-tab=floor]').click();q('[data-row="+id+"]').click()");
    await waitFor("!q('.plan_move').hidden");
    // To the left out of the right lane, to the right for one who picked at the left rack: the side the engine chose.
    const side = await ev("w.sim.traffic.nav.views.get('"+id+"').chosen");
    assert(["left","right"].includes(side),side);
    assert.match(await ev("q('.plan_move li[aria-current]').textContent"),
      new RegExp("^"+(side==="left"?"왼쪽":"오른쪽")+" 줄로 옮기기선택 · 앞 피커를 지나감 \\(P\\d\\)"));
    assert.match(await ev("q('.plan_way').getAttribute('d')"),/^M[\d.]+ [\d.]+L/);
    await ev("q('.plan_move details').open=true");
    assert.deepEqual(await ev("[5,9,13].map(i=>+q('.plan_counts').children[i].textContent)"),
      await ev("(({passes:p,corridor:c})=>[p.standing.tried,p.walking.tried,c.tried])(w.sim.traffic.nav.tallies.get('"+id+"'))"));
    for (const [width,height] of [[1366,768],[1280,800]]) {
      await size(width,height);
      await ev("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
      if (process.env.SHOT_DIR) console.log(await ev("['.plan_side','.plan_detail','.plan_list','.plan_map'].map(s=>{const r=q(s).getBoundingClientRect();return [s,r.top,r.bottom,r.right,r.height].join(' ')})"));
      assert(await ev("q('.plan_side').getBoundingClientRect().bottom<=innerHeight && q('.plan_side').getBoundingClientRect().right<=innerWidth && q('.plan_detail').scrollWidth<=q('.plan_detail').clientWidth+1 && q('.plan_list').getBoundingClientRect().height>=60"),"side panel at "+width);
      await shot("floor-"+width);
    }
    // What a picker, the WMS desk or a manager sees does not include it.
    for (const role of ["picker","operator","supervisor"]) {
      await ev("q('[data-role]').value='"+role+"';q('[data-role]').onchange()");
      assert.equal(await ev("q('.plan_move').getClientRects().length+/최근 판단|지나감/.test(q('.wm_role').textContent)"),0);
    }
    await ev("q('[data-role]').value='researcher';q('[data-role]').onchange()");
    const file = await ev("t.recording.file(w.sim,window.__BUILD__)");
    assert.equal(file.initial.settings.moveRule,"autonomous-styles");
    assert.equal(reproduce(file).matched,true);
    await size(390,844);
    assert(await ev("document.documentElement.scrollWidth<=innerWidth && q('.plan_detail').getBoundingClientRect().right<=innerWidth && q('.plan_detail').scrollWidth<=q('.plan_detail').clientWidth+1"));
    await shot("narrow");
    await size(1280,800);
    // The same seeds under each move rule.
    await ev("t.openRepeat();window.r=s=>q('.wm_repeat '+s);for(const e of r('[data-pickers-set]').querySelectorAll('input'))e.checked=e.value==='8';r('[data-minutes]').value='30';r('[data-factor]').value='moveRule';r('[data-factor]').onchange();r('[data-run]').click()");
    await waitFor("!r('[data-result]').hidden",120000);
    assert.deepEqual(await ev("[r('[data-table] tbody').rows.length,r('[data-runs] tbody').rows.length,r('tr.base').cells[1].textContent,r('[data-moves]').hidden]"),[3,9,"자율 이동 + 개인차",false]);
    assert.deepEqual(await ev("[...r('[data-runs] tbody').rows].map(x=>/^지나감/.test(x.cells[8].textContent))"),[...Array(3).fill(false),...Array(6).fill(true)]);
    await ev("r('[data-runs]').open=true;r('[data-table]').scrollIntoView()");
    assert(await ev("q('.wm_repeat').scrollWidth<=q('.wm_repeat').clientWidth+1"));
    await shot("table");
    assert.deepEqual(errors,[]);
    console.log("Move rule setting, decisions, counts, roles, replay and matched table passed ·",id,"at",file.endTick/4,"s");
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
