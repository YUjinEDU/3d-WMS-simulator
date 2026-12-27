"use strict";
// Floor plan, wait analysis, order history and the comparison path through them, driven the way a user would.
const assert = require("node:assert/strict");
const {reproduce} = require("../session");
const {launch} = require("./cdp");

async function run() {
  const url = new URL("3d/", process.env.BASE_URL || "http://localhost:3001/");
  url.searchParams.set("debug","1"); url.searchParams.set("lang","ko"); // these checks read Korean text
  const errors = [];
  const b = await launch({bundleOrigin:url.origin, dir:process.env.SHOT_DIR, windowSize:"1366,900",
    onEvent:m=>{ if(m.method==="Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description); }});
  const {send,ev,waitFor}=b;
  const size=async(width,height)=>{
    await send("Emulation.setDeviceMetricsOverride",{width,height,mobile:false,deviceScaleFactor:1});
    await waitFor("innerWidth==="+width+" && (!window.w || !q('.wm_planning') || q('.plan_map svg').getAttribute('viewBox')==='0 0 '+q('.plan_map').clientWidth+' '+q('.plan_map').clientHeight)");
  };
  const click=s=>ev("q("+JSON.stringify(s)+").click()");
  const press=(scope,text)=>ev("(()=>{const b=[...document.querySelectorAll("+JSON.stringify(scope+" button")+")].find(b=>b.textContent.includes("+
    JSON.stringify(text)+"));if(!b)throw Error('no button '+"+JSON.stringify(text)+");b.click();})()");
  const shot=name=>process.env.SHOT_DIR ? b.shot(name) : null;
  const tape=()=>ev("t.recording.file(w.sim,window.__BUILD__)");
  // The plan may show a wait only if the log has it at the same tick.
  // The clock rounds to seconds, so it can match before the paused frame has drawn.
  const planMatchesLog=()=>waitFor(`q('.plan_map svg').dataset.actorTick===String(w.sim.tickCount) &&
    JSON.stringify([...document.querySelectorAll('.plan_actor.waiting')].map(n=>n.dataset.actor).sort())===
    JSON.stringify([...t.log.current.keys()].sort()) && t.log.tick===w.sim.tickCount && q('.wm_head [data-count]').textContent.startsWith('+'+Math.floor(w.sim.simTime)+'초')`);
  try {
    await size(1280,800);
    await send("Page.navigate",{url:url.href});
    await waitFor("!!document.querySelector('#Depots li')");
    await ev("[...document.querySelectorAll('#Depots li')].find(l=>l.textContent==='FOOTWEAR-RANDOM').click()");
    await waitFor("!!window.__wms?.timeline");
    await ev(`window.q=s=>document.querySelector(s);window.w=__wms;window.t=w.timeline;window.rect=s=>q(s).getBoundingClientRect();
      // A truck and a picker K in each other's way (K stepping aside), a picker W with an order held up in an aisle by B,
      // who is not waiting, and a parked truck. Which second that is depends on the day, so it is looked for.
      window.toWait=()=>{for(let i=0;i<14400;i++){t.update(.25);const m=t.log.current, c=[...m.keys()].map(k=>t.log.trace(k).cycle).find(c=>c.length===2 && c.some(k=>k[0]==='F'));
        const F=c?.find(k=>k[0]==='F'), K=c?.find(k=>k[0]==='P'), idle=c && t.getAgents().find(a=>/^FL/.test(a.id) && !a.active)?.id;
        const W=c && [...m.values()].find(e=>e.id[0]==='P' && e.order && /^P/.test(e.blockedBy) && /^[LR]:/.test(e.zone) && t.log.trace(e.id).end==='free' && t.log.trace(e.id).path.length===2);
        if(W && K && idle && !m.get(K).stopped){t.paused=true;t.display();return {F,K,W:W.id,B:W.blockedBy,idle,zone:w.zoneName(W.zone),waits:m.size}}} throw Error('no such moment in an hour')};
      t.setPickerCount(8);q('[data-play]').click();`);
    const {F,K,W,B,idle,zone,waits} = await ev("toWait()");

    // 1. Floor plan: every worker, readable IDs, one selection shared with the 3D view.
    await click("[data-tab=floor]");
    await planMatchesLog();
    assert.equal(await ev("document.querySelectorAll('.plan_actor.picker').length"),8);
    for(const [width,height] of [[1366,768],[1280,800]]) {
      await size(width,height);
      assert(await ev("q('.wm_tabs').scrollWidth<=q('.wm_tabs').clientWidth+1 && rect('.wm_header [data-view-all]').right<=innerWidth && rect('.plan_side').bottom<=innerHeight"));
      assert(await ev(`(()=>{const c=[...document.querySelectorAll('.plan_actor.picker>g>circle')].map(n=>n.getBoundingClientRect()).map(r=>[r.x+r.width/2,r.y+r.height/2]);
        return c.every((a,i)=>c.every((b,j)=>i===j || Math.hypot(a[0]-b[0],a[1]-b[1])>=20));})()`),"picker badges overlap at "+width);
    }
    await click("[data-row="+F+"]");
    assert.equal(await ev("w.nav.followAgent.id"),F);
    assert.match(await ev("q('.plan_detail').textContent"),new RegExp(`(${F} → ${K} → ${F}|${K} → ${F} → ${K}) 순환. ${K} 양보 이동 중`));
    await shot("floor");
    await ev("q('[data-actor="+F+"]').focus();q('[data-actor="+F+"]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true}))");
    assert.equal(await ev("w.nav.followAgent.id+document.activeElement.dataset.actor"),"P8P8");
    await click("[data-row="+K+"]");
    await press(".plan_detail","3D로 추적");
    assert(await ev("!q('.wm_full') && w.nav.followAgent.id==='"+K+"' && q('[data-picker="+K+"]').getAttribute('aria-pressed')==='true' && rect('canvas').height>200"));
    await click("[data-picker="+W+"]");
    await click("[data-tab=floor]");
    assert.equal(await ev("q('.plan_actor[aria-pressed=true]').dataset.actor"),W);

    // A parked forklift stands where it was left: it can be followed like one at work.
    await click("[data-row="+idle+"]");
    await press(".plan_detail","3D로 추적");
    assert(await ev("!q('.wm_full') && w.nav.followAgent.id==='"+idle+"'"));
    await click("[data-picker="+W+"]");
    await click("[data-tab=floor]");
    await click("[data-row="+W+"]");
    // Every way out of the plan lands where it says.
    await press(".plan_detail","주문 처리 과정");
    assert(await ev("q('.wm_rows tr[aria-selected=true]').dataset.id===String(t.log.current.get('"+W+"').order) && q('.wm_links [aria-pressed=true]').textContent==='처리 과정'"));
    await click("[data-tab=floor]");
    const target=await ev("[...document.querySelectorAll('.plan_detail dt')].find(n=>n.textContent==='지시 위치').nextSibling.textContent");
    await press(".plan_detail","위치 재고");
    assert.equal(await ev("w.focus?.id"),target);
    await click("[data-tab=floor]");
    await click("[data-row="+W+"]");
    await press(".plan_detail","선택 해제");
    assert(await ev("!w.nav.followAgent && !q('.plan_actor[aria-pressed=true]') && q('.plan_detail h3').textContent==='작업자를 선택하세요'"));
    await click("[data-row="+W+"]");

    // 2. Wait analysis: states come from the record, and each breakdown adds up to the same total.
    await press(".plan_detail","대기 분석");
    assert.equal(await ev("q('.wm_rows tr[aria-selected=true]').dataset.id"),await ev("t.log.current.get('"+W+"').key"));
    assert.match(await ev("q('.wm_links').textContent"),new RegExp(`${W} → ${B} .*지연 확정 아님`));
    await click("[data-clear]");
    assert.deepEqual(await ev("[...document.querySelectorAll('.wm_rows tbody tr')].slice(0,"+waits+").map(r=>r.cells[0].textContent+r.cells[2].textContent).filter(s=>['"+F+"','"+K+"','"+W+"'].includes(s.match(/^[A-Z]+\\d+/)[0])).sort()"),[F+"순환 대기",K+"순환 대기",W+"대기 중"].sort());
    assert.equal(await ev("[...document.querySelectorAll('.wm_rows tbody tr')].map(r=>r.cells[8].textContent).find(s=>/[a-z]{3}/.test(s)) ?? null"),null);
    assert(await ev("Object.values(t.log.by).every(m=>Math.abs([...m.values()].reduce((n,r)=>n+r.seconds,0)-t.log.total)<1e-6)"));
    await shot("waits");
    await ev("q('[data-id=\"'+t.log.current.get('"+W+"').key+'\"]').click()"); // clearing selected the longest wait
    await press(".wm_links","평면도에서 보기");
    assert(await ev("!!q('.wm_planning') && w.nav.followAgent.id==='"+W+"'"));
    await press(".plan_detail","대기 분석");
    await press(".wm_links","차단 대상 "+B);
    assert(await ev("!q('.wm_full') && w.nav.followAgent.id==='"+B+"'"));
    await click("[data-tab=waits]");
    await press(".wm_links","조건 비교");
    assert.match(await ev("q('[data-focus]').textContent"),new RegExp(W+" .*"+B));
    await click(".wh_session [data-close]");
    const original=await tape();
    const wait=await ev("(()=>{const e=t.log.current.get('"+W+"');return {start:e.start,key:e.key,log:[...t.log.current.values()],total:t.log.total}})()");
    await ev("q('[data-id=\"'+t.log.current.get('"+W+"').key+'\"]').click()");
    await press(".wm_links","대기 시작 시점 보기");
    await click("[data-jump]");
    assert.equal(await ev("w.sim.simTime"),wait.start+.25);
    assert.equal(await ev("t.log.current.get('"+W+"').key"),wait.key);
    // A second jump from the preview must still lead back to the original run.
    await click("[data-back]");
    await click("[data-jump]");
    await click("[data-restore]");
    assert.deepEqual(await tape(),original);
    assert.deepEqual(await ev("({log:[...t.log.current.values()],total:t.log.total})"),{log:wait.log,total:wait.total});
    await click(".wh_session [data-close]");

    // 3. Order history: go to a recorded step of this order, then back.
    await click("[data-tab=orders]");
    const order=await ev("[...w.sim.wms.pickTasks.values()].find(x=>x.status==='SHORT').soId");
    await ev("q('.wm_query input').value="+JSON.stringify(String(order))+";q('.wm_query').requestSubmit()");
    await press(".wm_links","처리 과정");
    assert.match(await ev("q('.wm_links').textContent"),/방출 .*피킹 .*포장 .*출고/);
    assert(await ev("[...document.querySelectorAll('.wm_lines tbody tr')].some(r=>r.cells[1].textContent==='부족' && /T-\\d+ · 사건 \\d+/.test(r.cells[6].textContent))"));
    await shot("order");
    // Live refresh of an unchanged order leaves the control under the keyboard alone.
    await ev("window.kept=q('.wm_lines tbody button');kept.focus();q('.wm_query').requestSubmit()");
    assert(await ev("kept.isConnected && document.activeElement===kept"));
    const step=await ev("(()=>{const r=[...document.querySelectorAll('.wm_lines tbody tr')].find(r=>r.cells[1].textContent==='부족');r.cells[0].querySelector('button').click();return +q('[data-seek]').value})()");
    assert(step>0 && step<original.endTick);
    await click("[data-jump]");
    assert.equal(await ev("w.sim.tickCount"),step);
    assert(await ev("q('.wm_rows tr[aria-selected=true]').dataset.id==="+JSON.stringify(String(order))));
    await click("[data-restore]");
    await click(".wh_session [data-close]");
    assert.deepEqual(await tape(),original);

    // 4. Compare from a wait, follow an order in one arm, reopen the result, return to the untouched original.
    await click("[data-tab=floor]");
    await click("[data-row="+W+"]");
    await press(".plan_detail","조건 비교");
    assert.match(await ev("q('[data-focus]').textContent"),new RegExp(W+" .*"+zone));
    await ev("q('[data-duration]').value='5'");
    await click("[data-calc]");
    await waitFor("!q('[data-output]').hidden || !q('[data-calc]').disabled");
    assert.match(await ev("q('[data-check]').textContent"),new RegExp(`tick ${original.endTick}.*8명 → 7명.*종료 tick ${original.endTick+1200}`));
    assert.deepEqual(await tape(),original);
    await shot("compare");
    await ev("Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async s=>{window.copied=s}}})");
    await click("[data-copy-result]");
    await waitFor("window.copied?.includes('피커 수 8명 → 7명')");
    const changed=await ev("q('[data-orders] tbody tr')?.cells[0].textContent ?? null");
    assert(changed);
    await click("[data-orders] tbody button:last-child");
    await click("[data-jump]");
    assert.equal(await ev("w.sim.tickCount"),original.endTick+1200);
    assert.equal(await ev("q('.wm_rows tr[aria-selected=true]').dataset.id"),changed);
    await click("[data-last]");
    assert(await ev("!q('[data-output]').hidden && q('[data-check]').textContent.includes('종료 tick "+(original.endTick+1200)+"')"));
    await click("[data-return]");
    await click("[data-restore]");
    await click(".wh_session [data-close]");
    assert.deepEqual(await tape(),original);

    // 5. Playing, fewer workers, reset: nothing stale stays on the plan.
    await click("[data-tab=floor]");
    await ev("t.update(120)"); // paused: must not move
    assert.equal(await ev("w.sim.tickCount"),original.endTick);
    await ev("t.paused=false;t.update(120);t.paused=true;t.display()");
    assert(await ev("w.sim.tickCount>"+original.endTick));
    await planMatchesLog();
    // Real frames, with the 3D view hidden: the plan keeps up with the engine, and watching changed nothing.
    const from=await ev("t.speed=8;t.paused=false;w.sim.tickCount");
    await waitFor("w.sim.tickCount>"+(from+80));
    await ev("t.paused=true;t.display()");
    await planMatchesLog();
    assert.equal(await ev(`[...w.sim.pickers,...w.sim.forklifts].filter(p=>{const n=q('[data-actor='+p.id+'] .plan_lead'), s=q('.plan_map svg').viewBox.baseVal, b=w.building.bounds,
      k=Math.min((s.width-16)/(b.east-b.west),(s.height-16)/(b.south-b.north));
      return Math.hypot(+n.getAttribute('x1')-(s.width/2+(p.x-(b.east+b.west)/2)*k),+n.getAttribute('y1')-(s.height/2+(p.z-(b.north+b.south)/2)*k))>.01;}).length`),0);
    for(const tab of ["waits","orders","floor"]) { await click("[data-tab="+tab+"]"); await ev("t.paused=false;t.update(60);t.paused=true;t.display()"); }
    assert.equal(reproduce(await tape()).matched,true);
    await click("[data-row="+K+"]");
    await ev("t.setPickerCount(4);t.reset(true)");
    await planMatchesLog();
    assert.deepEqual(await ev("[t.log.total,t.log.current.size,t.log.ended.length,document.querySelectorAll('.plan_waits line').length]"),[0,0,0,0]);
    assert.equal(await ev("q('.plan_detail h3').textContent"),"작업자를 선택하세요");
    await ev("q('[data-play]').click();t.update(30);t.paused=true;t.display()");
    await planMatchesLog();
    assert.deepEqual(await ev("[...document.querySelectorAll('.plan_actor.picker')].map(n=>n.dataset.actor).sort()"),["P1","P2","P3","P4"]);

    // A long run: every wait reason that occurs is shown in Korean.
    await ev("t.setPickerCount(8);t.reset(true);q('[data-play]').click();t.update(7200);t.paused=true;t.display()");
    await click("[data-tab=waits]");
    const reasons=await ev(`(()=>{const out=[];for(;;){out.push(...[...document.querySelectorAll('.wm_rows tbody tr')].map(r=>r.cells[8].textContent));
      if(q('[data-next]').disabled)return out;q('[data-next]').click();}})()`);
    assert(reasons.length>100);
    assert.deepEqual(reasons.filter(s=>/[a-z]{3}/.test(s)),[]);

    // 5b. Congestion map: same totals as the wait record, one selection between map and list, a worker link returns.
    await size(1280,800);
    await ev("t.setPickerCount(8);t.reset(true);q('[data-play]').click();t.update(1800);t.paused=true;t.display()");
    await click("[data-tab=floor]");
    await click("[data-mode=heat]");
    assert(await ev(`[...document.querySelectorAll('.heat_list button')].length===t.log.by.zone.size && q('.wm_head [data-count]').textContent.includes('대기 합계 '+Math.floor(t.log.total).toLocaleString('ko-KR')+'초')`));
    assert(await ev("getComputedStyle(q('.plan_actors')).display==='none' && rect('.plan_side').bottom<=innerHeight && rect('.heat_list').height>100"));
    assert(await ev("document.querySelectorAll('.plan_heat g:not([data-level=\"0\"])').length>0"));
    await ev("window.z=[...document.querySelectorAll('.heat_list button')].map(b=>b.dataset.zoneRow).find(z=>z!=='OPEN');q('.plan_heat [data-zone=\"'+z+'\"]').dispatchEvent(new MouseEvent('click',{bubbles:true}))");
    assert(await ev("q('[data-zone-row=\"'+z+'\"]').getAttribute('aria-pressed')==='true' && q('.heat_side h3').textContent===w.zoneName(z)"));
    await shot("floor-heat");
    await ev("q('.plan_mode select').value='10';q('.plan_mode select').onchange()");
    assert(await ev("q('.wm_head [data-count]').textContent.startsWith('+'+(Math.floor(w.sim.simTime/60)-10)+':00')"));
    await click("[data-mode=workers]");
    assert(await ev("getComputedStyle(q('.plan_heat')).display==='none' && document.querySelectorAll('.plan_actor.picker').length===8"));
    // 6. Narrow window: reachable from the menu, stacked, no sideways scrolling.
    await ev("t.setPickerCount(8);t.reset(true);q('[data-play]').click();toWait()");
    await click("[data-tab=scene]");
    await size(390,844);
    await click("[data-tree]");
    await click("[data-floor]");
    await size(390,844);
    await click("[data-row=P2]");
    assert(await ev("rect('.plan_side').top>=rect('.plan_map').bottom && q('.wm_sheet').scrollWidth<=q('.wm_sheet').clientWidth+1 && rect('.plan_map').height>250"));
    assert.deepEqual(await ev("[...document.querySelectorAll('.plan_list button')].slice(0,9).map(b=>b.dataset.row)"),["P1","P2","P3","P4","P5","P6","P7","P8","FL1"]);
    assert(await ev("rect('.plan_detail [data-actions]').bottom<=rect('.plan_detail').bottom"));
    await shot("floor-narrow");
    assert.deepEqual(errors,[]);
    console.log("Floor plan, wait analysis, order history, comparison round trip, reset and narrow layout passed");
  } finally {await b.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
