"use strict";
// Disturbances and work rules on screen, against the run without them. Then the findings view, repeated seeds and the evidence file.
const assert = require("node:assert/strict");
const {launch} = require("./cdp");
const {reproduce} = require("../session");
const {recompute} = require("../findings");
(async()=>{
  const url = new URL("3d/", process.env.BASE_URL || "http://localhost:3001/");
  url.searchParams.set("debug","1"); url.searchParams.set("lang","ko"); // these checks read Korean text
  const errors = [], b = await launch({bundleOrigin:url.origin, dir:process.env.SHOT_DIR, windowSize:"1366,900",
    onEvent:m=>{ if(m.method==="Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description); }});
  const {send,ev,waitFor} = b, size=(width,height)=>send("Emulation.setDeviceMetricsOverride",{width,height,mobile:false,deviceScaleFactor:1});
  const shot = name=>process.env.SHOT_DIR && b.shot("disrupt-"+name);
  try {
    await size(1280,800);
    await send("Page.navigate",{url:url.href});
    await waitFor("!!document.querySelector('#Depots li')");
    await ev("[...document.querySelectorAll('#Depots li')].find(l=>l.textContent==='FOOTWEAR-RANDOM').click()");
    await waitFor("!!window.__wms?.timeline");
    await ev(`window.q=s=>document.querySelector(s);window.w=__wms;window.t=w.timeline;t.setPickerCount(6);q('[data-play]').click();t.update(900);t.paused=true;t.display();
      window.set=(s,v)=>{const e=q('.wm_disrupt '+s);e.value=v;e.onchange?.();};
      window.row=()=>[...q('.wm_disrupt tbody tr').cells].map(c=>c.textContent);
      q('[data-disruptions]').click()`);
    // Each kind offers only targets that exist, and a refused one changes nothing.
    assert.deepEqual(await ev("[...q('.wm_disrupt [data-kind]').options].map(o=>{set('[data-kind]',o.value);return q('.wm_disrupt [data-target]').options.length})"),[25,6,2,4,0,0,0,0]);
    await ev("set('[data-kind]','stock');set('[data-sku]','없는 SKU');q('[data-apply]').click()");
    assert.match(await ev("q('.wh_session footer').textContent"),/대상이 아닙니다/);
    assert.equal(await ev("t.recording.commands.some(c=>c.type==='disrupt')"),false);
    // A closed aisle that pickers still have lines in.
    const aisle = await ev(`(()=>{const n={};for(const p of w.sim.pickers)if(p.active&&p.phase!=='to_staging')for(const s of p.orderedStops.slice(p.stopCursor))
      if(Math.abs(s.aisleZ-w.sim.io.z)>1){const a=w.sim.traffic.aisleIdAt(s.loc.sx,s.aisleZ);n[a]=(n[a]||0)+1}return Object.entries(n).sort((a,b)=>b[1]-a[1])[0][0]})()`);
    await ev(`set('[data-kind]','aisle');set('[data-target]','${aisle}');set('[data-after]',1);set('[data-length]',5);q('[data-apply]').click()`);
    assert.equal((await ev("row()"))[4],"예약");
    assert(await ev("q('.wm_disrupt').scrollWidth<=q('.wm_disrupt').clientWidth+1"));
    await shot("form");
    await ev("q('.wh_session [data-close]').click();t.paused=false;t.update(200);t.paused=true;q('[data-tab=floor]').click()");
    assert.equal(await ev("document.querySelectorAll('.plan_closed line').length"),1);
    await shot("plan");
    await ev("t.paused=false;t.update(300);t.paused=true;q('[data-disruptions]').click()");
    const done = await ev("row()");
    assert.match(done[4],/회복/);
    const file = await ev("t.recording.file(w.sim,window.__BUILD__)");
    assert.equal(reproduce(file).matched,true);
    // Compare from here: a second disturbance in B only.
    await ev("set('[data-kind]','wms');set('[data-after]',1);set('[data-length]',3);q('.wm_disrupt form .accent').click()");
    assert.equal(await ev("q('.wm_compare:not(.wm_disrupt) [data-field]').value"),"disrupt");
    await ev("window.c=s=>q('.wm_compare:not(.wm_disrupt) '+s);c('[data-calc]').click()");
    await waitFor("!c('[data-output]').hidden");
    const check = await ev("c('[data-check]').textContent");
    assert.match(check,/장애 없음 → WMS 응답 중단/);
    assert.match(check,/A, B 모두 입고/);
    await shot("compare");
    assert.equal(await ev("t.recording.commands.filter(c=>c.type==='disrupt').length"),1);
    // An ordinary comparison afterwards does not carry the disturbance.
    await ev("q('.wh_session [data-close]').click();q('[data-sessions]').click();q('.wh_session [data-compare]').click()");
    assert.deepEqual(await ev("[c('[data-field]').value,c('[value=disrupt]')]"),["pickers",null]);
    // One work rule changed from here: the result says how often the rule had a choice.
    await ev("c('[data-field]').value='packRule';c('[data-field]').onchange();c('[data-calc]').click()");
    await waitFor("!c('[data-output]').hidden");
    assert.match(await ev("c('[data-check]').textContent"),/포장 순서 도착 순서 → 납기 빠른 순.*규칙 사용.*(후보가 둘 이상|순서를 바꿈)/s);
    await shot("rule");
    // A new run keeps the chosen rules in its record.
    await ev("c('[data-return]').click();q('[data-rules]').open=true;q('[data-rule=countRule]').value='busy-first'");
    await shot("rules");
    await ev("q('.wh_session [data-new]').click()");
    assert.equal(await ev("t.recording.file(w.sim,window.__BUILD__).initial.settings.countRule"),"busy-first");
    assert.equal(await ev("t.sim.disruptions === undefined && t.sim.config.countRule"),"busy-first");
    // Findings: too little data at first, then candidates with evidence that opens its moment.
    await ev(`q('.wh_session [data-close]').click();window.state=()=>[...document.querySelectorAll('.wm_rows tbody tr')].map(r=>r.cells[2].textContent);
      window.link=s=>[...document.querySelectorAll('.wm_links button')].find(b=>b.textContent===s);q('[data-tab=findings]').click()`);
    assert.deepEqual(await ev("state()"),Array(5).fill("자료 부족"));
    await ev("t.setPickerCount(8);q('[data-play]').click();t.update(5400);t.paused=true;q('.wm_query .primary').click()");
    assert((await ev("state()")).includes("후보"));
    assert.equal(await ev("document.documentElement.scrollWidth<=innerWidth && q('.wm_header').scrollWidth<=q('.wm_header').clientWidth+1"),true);
    await ev("[...document.querySelectorAll('.wm_rows tbody tr')].find(r=>r.cells[2].textContent==='후보').click()");
    assert.match(await ev("q('.wm_lines').textContent"),/원인이라는 뜻은 아닙니다.*계산 · .*관측 · .*반례와 한계 · /s);
    await shot("findings");
    await ev("link('최근 30분').click()");
    assert.equal(await ev("link('최근 30분').getAttribute('aria-pressed')+document.activeElement.textContent"),"true최근 30분");
    // Repeat with other seeds; the view then says how often each candidate came back and answers the staffing question.
    await ev("link('여러 시드로 확인').click();window.r=s=>q('.wm_repeat '+s);r('[data-minutes]').value='30';r('[data-factor]').value='packers';r('[data-factor]').onchange();r('[data-run]').click()");
    assert.equal(await ev("r('[data-run]').disabled && !r('[data-stop]').hidden"),true);
    await waitFor("!r('[data-result]').hidden",120000);
    // pickers 6 and 8 by 3 and 4 stations by three seeds; the current setting is the base row.
    assert.deepEqual(await ev("[r('[data-table] tbody').rows.length,r('[data-runs] tbody').rows.length,r('tr.base').cells[0].textContent,r('tr.base').cells[1].textContent]"),[4,12,"8명 · 기준","4개"]);
    assert.match(await ev("r('[data-table] tbody').rows[0].textContent"),/모두|좋아짐|차이 없음/);
    await shot("repeat");
    await ev("r('[data-open]').click()");
    assert(await ev("[...document.querySelectorAll('.wm_rows tbody tr')].every(r=>/회 중 |개 시드로 계산/.test(r.cells[5].textContent))"));
    await ev(`(()=>{const make=URL.createObjectURL;URL.createObjectURL=b=>{window.saved=b;return make(b)};HTMLAnchorElement.prototype.click=()=>{};link('근거 저장').click()})()`);
    const evidence = recompute(JSON.parse(await ev("saved.text()")),{again:true});
    assert.deepEqual([evidence.matched,evidence.same],[true,true]);
    await ev("[...document.querySelectorAll('.wm_rows tbody tr')].find(r=>r.cells[0].textContent==='작업량 편차').click();q('.wm_lines tbody tr button').click()");
    assert.equal(await ev("q('.wh_session').open && !q('.wh_session_body').hidden"),true);
    // Another setting is another question: the repeats no longer count for it.
    await ev("q('.wh_session [data-close]').click();t.setPackStationCount(3);q('[data-tab=findings]').click()");
    assert(await ev("[...document.querySelectorAll('.wm_rows tbody tr')].every(r=>/확인 전|반복 필요/.test(r.cells[5].textContent))"));
    await size(390,844);
    await ev("t.openDisruptions()");
    assert(await ev("q('.wm_disrupt').scrollWidth<=q('.wm_disrupt').clientWidth+1"));
    await shot("narrow");
    await ev("r('[data-return]').click();q('.wm_disrupt [data-return]').click();q('[data-repeat]').click()");
    assert(await ev("q('.wm_repeat').scrollWidth<=q('.wm_repeat').clientWidth+1"));
    assert.deepEqual(errors,[]);
    console.log("Disturbance scheduling, plan, comparison and replay checks passed · "+done.join(" | "));
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
