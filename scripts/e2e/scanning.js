"use strict";
// Picking confirmed by the PDA, on screen: chosen for a new run, the PDA window (pinned, following, moved, folded, in the
// roles, after a reset, on a narrow screen), one stage at a time, slow playback, replay and the experiment table.
const assert = require("node:assert/strict");
const {launch} = require("./cdp");
const {reproduce} = require("../session");
(async()=>{
  const url = new URL("3d/", process.env.BASE_URL || "http://localhost:3001/");
  url.searchParams.set("debug","1"); url.searchParams.set("lang","ko"); // these checks read Korean text
  const errors = [], b = await launch({bundleOrigin:url.origin, dir:process.env.SHOT_DIR, windowSize:"1366,900",
    onEvent:m=>{ if(m.method==="Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description); }});
  const {send,ev,waitFor} = b, size=(width,height)=>send("Emulation.setDeviceMetricsOverride",{width,height,mobile:false,deviceScaleFactor:1});
  const shot = name=>process.env.SHOT_DIR && b.shot("scanning-"+name);
  try {
    await size(1280,800);
    await send("Page.navigate",{url:url.href});
    await waitFor("!!document.querySelector('#Depots li')");
    await ev("[...document.querySelectorAll('#Depots li')].find(l=>l.textContent==='FOOTWEAR-DEDICATED').click()");
    await waitFor("!!window.__wms?.timeline");
    await ev("window.q=s=>document.querySelector(s);window.w=__wms;window.t=w.timeline;t.setPickerCount(6);q('[data-play]').click();t.update(200);t.paused=true;t.display();q('[data-tab=floor]').click();q('[data-row=P1]').click()");
    // The original rule: the window opens from the header and from the plan, and says what it cannot show.
    assert.equal(await ev("w.sim.pda===undefined && q('.wm_terminal').hidden"),true);
    await ev("q('[data-terminal]').click();w.updateMonitor()");
    assert.match(await ev("q('.wm_terminal').textContent"),/P1 PDA.*기존 방식/s);
    assert.equal(await ev("q('.pda_step').hidden"),true);
    await ev("q('[data-shut]').click()");
    assert.equal(await ev("q('.wm_terminal').hidden && q('[data-terminal]').getAttribute('aria-pressed')"),"false");
    await ev("q('[data-sessions]').click();q('[data-pane-tab=fresh]').click()");
    assert.deepEqual(await ev("[...q('[data-rule=scanRule]').options].map(o=>o.textContent)"),["기존 방식","PDA로 상자 확인"]);
    await ev("q('[data-rule=scanRule]').value='physical';q('.wh_session [data-new]').click()");
    assert.match(await ev("q('.wh_session [data-context]').textContent"),/PDA로 상자 확인/);
    await ev("q('.wh_session [data-close]').click();t.recording.issue(w.sim,'settings',{wrongScanProb:.15});q('[data-play]').click()");
    // On to a picker whose terminal has just refused a box.
    const id = await ev(`(()=>{t.paused=false;for(let i=0;i<28800;i++){t.update(.25);const p=w.sim.pickers.find(p=>p.pda&&p.pda.stage==='retry'&&p.pda.why==='sku');if(p){t.paused=true;t.display();return p.id}}return null})()`);
    assert(id,"no wrong box in two hours");
    await ev("q('[data-tab=floor]').click();q('[data-row="+id+"]').click()");
    await ev("[...document.querySelectorAll('.plan_detail button')].find(b=>b.textContent==='PDA 화면').click()");
    await waitFor("!q('.wm_terminal').hidden");
    assert.equal(await ev("q('.wm_terminal header b').textContent"),id+" PDA");
    assert.equal(await ev("q('.pda_state').textContent"),"불일치 · 상자를 선반에 돌려놓는 중");
    assert.match(await ev("q('.pda_screen dl').textContent"),/판정지시와 다른 상품/);
    const inside = "(()=>{const r=q('.wm_terminal').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=q('.wm_header').getBoundingClientRect().bottom&&r.bottom<=innerHeight&&q('.wm_terminal').scrollWidth<=q('.wm_terminal').clientWidth+1})()";
    const frame = ()=>ev("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
    for (const [width,height] of [[1366,768],[1280,800]]) {
      await size(width,height); await frame();
      assert(await ev(inside),"window at "+width);
      await shot("floor-"+width);
    }
    // One stage at a time to the end of the line: paused in between, and in the engine's own order.
    const stages = await ev(`(()=>{const out=[],p=w.sim.pickers.find(p=>p.id==='${id}');
      for(let i=0;i<7&&out[out.length-1]!=='done';i++){q('.pda_step button').click();out.push(t.paused?p.pda.stage+':'+q('.pda_state').textContent:'running');if(p.pda.stage==='done')break}return out})()`);
    assert.deepEqual(stages.slice(0,4),["approach:맞는 상자를 다시 찾는 중","held:상자를 손에 들고 꺼내는 중","scan:바코드를 다시 읽는 중","place:일치 · 토트에 담는 중"]);
    assert.match(stages[4],/^done:/);
    assert(await ev("[...document.querySelectorAll('.wm_terminal li[data-tone=bad]')].length>=1 && /지시와 일치/.test(q('.wm_terminal ul').textContent)"));
    // The 3D figure stands where the engine has it after a step.
    assert(await ev(`(()=>{const p=w.sim.pickers.find(p=>p.id==='${id}'),a=t.getAgents().find(a=>a.id==='${id}');return Math.hypot(a.pos.x-p.x,a.pos.z-p.z)<1})()`));
    // Follows the selection; one chosen in the window stays while others are selected, in 3D as well.
    const title = ()=>ev("w.updateMonitor(),q('.wm_terminal header b').textContent");
    await ev("q('[data-row=P2]').click()");
    assert.equal(await title(),"P2 PDA");
    await ev("[...document.querySelectorAll('.pda_who button')].find(b=>b.textContent==='P5').click();q('[data-row=P4]').click();q('[data-tab=scene]').click()");
    assert.equal(await title(),"P5 PDA");
    assert.equal(await ev("q('.pda_who input').checked"),false);
    await frame(); await shot("scene");
    await ev("q('.pda_who input').click()");
    assert.equal(await title(),"P4 PDA");
    // Moved by hand and by keys, never off the screen.
    const at = ()=>ev("(()=>{const r=q('.wm_terminal').getBoundingClientRect();return [r.left,r.top]})()"), [x0,y0] = await at();
    const mouse = (type,x,y)=>send("Input.dispatchMouseEvent",{type,x,y,button:"left",buttons:type === "mouseReleased" ? 0 : 1,clickCount:1});
    await mouse("mousePressed",x0+40,y0+12); await mouse("mouseMoved",x0+300,y0+60); await mouse("mouseReleased",x0+300,y0+60);
    assert.deepEqual((await at()).map(Math.round),[x0+260,y0+48].map(Math.round));
    await ev("q('.wm_terminal header').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))");
    assert.equal(Math.round((await at())[0]),Math.round(x0+244));
    await mouse("mousePressed",x0+284,y0+60); await mouse("mouseMoved",1279,799); await mouse("mouseReleased",1279,799);
    assert(await ev(inside));
    assert.equal(await ev("JSON.parse(localStorage.getItem('wms.terminal')).open"),true);
    await ev("q('[data-fold]').click()");
    assert(await ev("q('.wm_terminal').offsetHeight<50 && q('[data-fold]').getAttribute('aria-expanded')==='false'"));
    await ev("q('[data-fold]').click()");
    // A quarter of real time.
    assert.equal(await ev("(()=>{const s=q('[data-speed]');s.value='0.25';s.onchange({target:s});t.paused=false;const a=w.sim.tickCount;for(let i=0;i<40;i++)t.update(.1);t.paused=true;s.value='1';s.onchange({target:s});return w.sim.tickCount-a})()"),4);
    // The picker's workspace: that picker only. The others do not get somebody's terminal.
    for (const role of ["picker","operator","supervisor"]) {
      await ev("q('[data-role]').value='"+role+"';q('[data-role]').onchange();w.updateMonitor()");
      assert.equal(await ev("q('.wm_terminal').getClientRects().length>0"),role === "picker",role);
      assert.equal(await ev("q('[data-terminal]').getClientRects().length>0"),role === "picker",role);
      if (role === "picker") {
        await ev("q('.role_bar select').value='P2';q('.role_bar select').onchange()");
        assert.equal(await title(),"P2 PDA");
        assert(await ev("q('.pda_who').hidden && q('.pda_step').hidden"));
        await shot("role");
      }
    }
    await ev("q('[data-role]').value='researcher';q('[data-role]').onchange()");
    const file = await ev("t.recording.file(w.sim,window.__BUILD__)");
    assert.equal(file.initial.settings.scanRule,"physical");
    assert.equal(reproduce(file).matched,true);
    await size(390,844);
    await frame();
    assert(await ev("document.documentElement.scrollWidth<=innerWidth && (r=>r.left>=0&&r.right<=innerWidth&&r.height<=innerHeight*.53&&r.bottom<=innerHeight)(q('.wm_terminal').getBoundingClientRect()) && q('.wm_terminal').scrollWidth<=q('.wm_terminal').clientWidth+1"));
    assert(await ev("[...document.querySelectorAll('.wm_header>button')].filter(b=>b.getClientRects().length).every(b=>b.getBoundingClientRect().right<=innerWidth)"),"header at 390");
    await shot("narrow");
    await size(1280,800);
    await ev("t.openRepeat();window.r=s=>q('.wm_repeat '+s);for(const e of r('[data-pickers-set]').querySelectorAll('input'))e.checked=e.value==='6';r('[data-minutes]').value='30';r('[data-factor]').value='scanRule';r('[data-factor]').onchange();r('[data-run]').click()");
    await waitFor("!r('[data-result]').hidden",120000);
    assert.deepEqual(await ev("[r('[data-table] tbody').rows.length,r('[data-scans]').hidden,r('[data-moves]').hidden]"),[2,false,true]);
    assert.deepEqual(await ev("[...r('[data-runs] tbody').rows].map(x=>/^판독/.test(x.cells[8].textContent)).sort()"),[false,false,false,true,true,true]);
    await ev("r('[data-runs]').open=true;r('[data-table]').scrollIntoView()");
    assert(await ev("q('.wm_repeat').scrollWidth<=q('.wm_repeat').clientWidth+1"));
    await shot("table");
    // A reset empties the terminal and keeps the window.
    await ev("q('.wm_repeat').close?.();q('.wh_session').close?.();t.reset(true);w.updateMonitor()");
    assert.match(await ev("q('.wm_terminal').textContent"),/배정된 작업 없음.*아직 기록이 없습니다/s);
    // Open again after the page is loaded anew, where it was; saved nonsense falls back to the start values.
    for (const [saved,left,name] of [['{"open":true,"follow":false,"id":"P3","x":200,"y":150}',200,"P3 PDA"],['{"open":true,"id":"P99","x":null,"y":"a"}',16,"P1 PDA"]]) {
      await ev("localStorage.setItem('wms.terminal','"+saved+"');window.__old=true;location.reload()");
      await waitFor("!window.__old && !!document.querySelector('#Depots li')");
      await ev("[...document.querySelectorAll('#Depots li')].find(l=>l.textContent==='FOOTWEAR-DEDICATED').click()");
      await waitFor("!!document.querySelector('.wm_terminal:not([hidden]) header b')?.textContent");
      assert.deepEqual(await ev("(b=>[b.getBoundingClientRect().left,b.querySelector('header b').textContent])(document.querySelector('.wm_terminal'))"),[left,name]);
    }
    assert.deepEqual(errors,[]);
    console.log("Scan setting, terminal, stage by stage, slow playback, roles, replay and matched table passed ·",id,"at",file.endTick/4,"s");
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
