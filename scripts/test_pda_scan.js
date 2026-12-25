"use strict";
// Picking with a scanner that decides (scanRule "physical": src/core/sim/subsystems/scanning.js, docs/sim/pda-scan-ko.md).
//   node scripts/test_pda_scan.js      geometry and codes, then real runs watched every tick, about 20 s
// The watcher follows every box from the callbacks the 3D view gets and from the stock, not from the counters under test.
const assert = require("node:assert/strict");
const {create, reproduce} = require("./session");
const {Recording} = require("../src/core/session/recording");
const {FIXED_DT, unitLedger} = require("../src/core/sim");
const {readable, unreadable, scanPose, barcodeBook, checkDigit, locationCode} = require("../src/core/sim/pda");
const {change} = require("../src/core/footwear/inventory");
const {createMovementWatch} = require("./lib/movementWatch");
const {cloneSim, stateDigest} = require("./research/sim_clone");
const {terminalView, scanStage, scanLine} = require("../src/core/session/scanText");
const {roleView} = require("../src/core/session/roleView");
const version = require("./model_version");

const start = (scanRule, settings = {}, over = {}) => ({strategy:"DEDICATED",pickers:6,packers:4,forklifts:2,seed:21,stockSeed:21,rngMode:"isolated",
  dispatchPolicy:"shipped",freezePlan:false,fifoBatch:false,...over,settings:{scanRule,moveRule:"original",packFlow:"direct",...settings}});

function geometry() {
  const good = scanPose();
  assert(readable(good));
  assert.equal(unreadable(scanPose({turned:true})),"facing");
  assert.equal(unreadable(scanPose({pulled:0})),"hidden","the label of a box still on the shelf is behind the rack face");
  const lens = (x,y,z) => ({x:good.label.x+x,y:good.label.y+y,z:good.label.z+z});
  assert.equal(unreadable({...good,lens:lens(-.3,.6,.3)}),"range");
  assert.equal(unreadable({...good,lens:lens(0,.03,0)}),"range");
  assert.equal(unreadable({...good,aim:lens(.1,0,0)}),"aim");
  assert.equal(unreadable({...good,aim:lens(-.2,.36,.4)}),"aim","pointed the other way");
  const hand = {min:lens(-.07,.05,.08),max:lens(-.03,.12,.14)};
  assert.equal(unreadable({...good,solids:[hand]}),"hidden");
  assert.equal(checkDigit("400638133393"),1); // the usual worked example, 4006381333931
  const {codes,products} = barcodeBook(["B","A"]);
  assert.equal(codes.get("A"),"2000000000015");
  assert.equal(products.get(codes.get("B")),"B");
  assert.equal(products.get(locationCode("L1-01")),undefined);
}

// Steps a run and checks, at every tick, that a box is in one place and no line ends without its own accepted scan.
function watched(initial, seconds, {config = {}, each} = {}) {
  const sim = create(initial), hand = new Map(), seen = {ticks:0,held:0,kinds:new Set(),retried:0,same:0,units:new Set()}, last = new Map(), move = createMovementWatch({gridlockSec:600,silentSec:30,checkLocks:true,checkForkliftGap:true});
  Object.assign(sim.config,config);
  sim.callbacks.onPickerGrab = (p,stop)=>{
    assert(!hand.has(p.id),p.id+" takes a second box");
    assert(!seen.units.has(p.held.unit)); seen.units.add(p.held.unit);
    assert.equal(p.held.key,stop.cell.key);
    hand.set(p.id,{unit:p.held.unit,key:stop.cell.key,at:sim.simTime,cursor:p.stopCursor});
  };
  sim.callbacks.onPickerReturn = p=>{ assert(hand.delete(p.id)); seen.retried++; };
  sim.callbacks.onPickerPickComplete = (p,stop)=>{
    const box = hand.get(p.id), d = p.pda, read = d.reads[d.reads.length-1];
    assert(box && box.cursor === p.stopCursor,p.id+" puts down a box it did not take for this line");
    if (d.unscanned || d.paper) assert.notEqual(d.result,"ok");
    else {
      assert.equal(box.key,stop.cell.key);
      assert(read.result === "ok" && read.taskId === d.taskId && read.t > box.at,"the scan belongs to this line and this box");
      assert.equal(read.code,sim.pda.codes.get(sim.wms.pickTasks.get(d.taskId).skuKey));
    }
    if (last.get(p.id) === stop.cell.key) seen.same++;
    last.set(p.id,stop.cell.key);
    hand.delete(p.id);
  };
  const balance = unitLedger(sim,{ages:false}).closure;
  while (sim.simTime < seconds) {
    sim.step(FIXED_DT);
    if (each) each(sim,hand);
    move.tick(sim,FIXED_DT);
    seen.ticks++;
    const l = unitLedger(sim,{ages:false}), held = sim.pickers.filter(p=>p.held);
    assert.equal(l.closure,balance,"pairs do not add up at "+sim.simTime);
    assert.equal(l.stages.pickerHands,held.length);
    assert.deepEqual(held.map(p=>p.id).sort(),[...hand.keys()].sort());
    seen.held += held.length;
    for (const p of sim.pickers) {
      if (p.held) assert(p.active && p.phase === "transfer" && ["held","scan","retry","place"].includes(p.pda.stage),p.id+" holds a box while "+p.phase+"/"+p.pda.stage);
      if (p.pda) { assert(p.pda.progress >= 0 && p.pda.progress <= 1); if (p.pda.stage === "retry") seen.kinds.add(p.pda.why); }
    }
  }
  for (const t of sim.wms.pickTasks.values()) assert(t.qtyPicked <= t.qtyRequired);
  assert(!move.g1,"gridlock");
  assert.deepEqual([...move.episodes,...move.forkliftEpisodes].filter(e=>e.end === null),[],"stuck");
  assert.deepEqual([move.lockViolationTicks,move.gapViolationTicks,move.overtakes,move.silentEpisodes.length],[0,0,0,0]);
  return {sim,seen,stats:sim.pda.stats};
}

const clean = {wrongScanProb:0,unrecordedMoveProb:0,misPickProb:0,damageProb:0,batchCancelProb:0};
const results = [];
const note = (name,r) => results.push([name,"placed "+r.stats.placed+", refused "+r.stats.refused+", returned "+r.stats.returned+", shorts "+r.stats.shorts].join(": "));

// Without a failed read the new pick is the old one, seen in more detail: every picker stands where it stood.
function sameTime() {
  const [a,b] = ["original","physical"].map(rule=>{ const s = create(start(rule)); Object.assign(s.config,clean); return s; });
  for (let i=0;i<4800;i++) {
    a.step(FIXED_DT); b.step(FIXED_DT);
    a.pickers.forEach((p,n)=>assert(p.x === b.pickers[n].x && p.z === b.pickers[n].z,p.id+" apart at "+a.simTime));
  }
  assert(b.pda.stats.placed > 50);
  assert.equal(a.getKpis().inventory.picked,b.getKpis().inventory.picked);
  assert.equal(a.pda,undefined);
  assert(!("pickerHands" in unitLedger(a,{ages:false}).stages));
}

function ordinary() {
  const r = watched(start("physical"),3600);
  const {stats} = r;
  assert(stats.placed > 200);
  assert(stats.accepted+stats.paper+stats.unscanned >= stats.placed);
  assert(r.seen.same > 0,"two boxes of one SKU in a row, each with its own scan");
  note("ordinary hour",r);
}
// Every first try fails: all three kinds, each put right, nothing lost.
function faults() {
  for (const rngMode of ["isolated","legacy"]) {
    const r = watched(start("physical",{},{rngMode}),2400,{config:{...clean,wrongScanProb:1}});
    assert.deepEqual([...r.seen.kinds].sort(),["shelf","sku","turned"]);
    assert.equal(r.stats.refused,r.stats.turned+r.stats.shelf+r.stats.sku);
    assert(Math.abs(r.stats.refused-r.stats.accepted) <= 6,"one failure per line");
    assert(r.stats.sku > 5 && r.stats.returned === r.seen.retried && Math.abs(r.stats.returned-r.stats.sku) <= 6);
    note("every first read fails, "+rngMode,r);
  }
}
// Paper list and a box taken without telling the WMS: no scan, and counted as such.
function unscanned() {
  const r = watched(start("physical"),2400,{config:{...clean,unrecordedMoveProb:.5}});
  assert(r.stats.unscanned > 10 && r.stats.accepted > 10);
  assert(Math.abs(r.stats.unscanned+r.stats.accepted-r.stats.placed) <= 6);
  note("half taken without a scan",r);
}
// The WMS is away for ten minutes and then answers late: the work goes on, each line is booked once.
function lateWms() {
  const sim = create(start("physical")), sku = new Map();
  Object.assign(sim.config,clean);
  const at = s => Math.round(s/FIXED_DT);
  sim.scheduleDisruption({kind:"wms",start:at(600),end:at(1200)});
  sim.scheduleDisruption({kind:"lag",start:at(1300),end:at(1900),amount:120});
  let waiting = 0, repeated = 0;
  const confirm = sim.wms.cmdConfirmPick.bind(sim.wms);
  sim.wms.cmdConfirmPick = (actor,o)=>{
    const answer = confirm(actor,o);
    assert(o.box && !sku.has(o.box)); sku.set(o.box,o.taskId);
    // The terminal sends the same line again, as after a lost answer.
    if (sim.wms.pickTasks.get(o.taskId).status === "PICKED") {
      const before = sim.wms.getSystemQty(o.cell), done = sim.wms.pickTasks.get(o.taskId).qtyPicked;
      assert.equal(confirm(actor,{...o,delayed:false}).repeated,true);
      assert.equal(sim.wms.getSystemQty(o.cell),before);
      assert.equal(sim.wms.pickTasks.get(o.taskId).qtyPicked,done);
    } else confirm(actor,o); // both wait, and the second must find the line closed
    repeated++;
    return answer;
  };
  while (sim.simTime < 2400) {
    sim.step(FIXED_DT);
    if (sim.simTime > 700 && sim.simTime < 1190) waiting = Math.max(waiting,[...sim.wms.delayedConfirms.values()].flat().length);
    assert.equal(unitLedger(sim,{ages:false}).closure,0);
  }
  assert(waiting > 5 && repeated > 20,"waiting "+waiting+", repeated "+repeated);
  const queue = [...sim.wms.delayedConfirms.values()].flat().map(c=>c.taskId);
  assert.equal(sim.wms.repeatedConfirms,repeated-(queue.length-new Set(queue).size));
  assert.equal([...sim.wms.pickTasks.values()].filter(t=>t.status === "PICKED").length+new Set(queue).size,sku.size);
  results.push("WMS away: "+waiting+" confirmations waited, "+repeated+" repeated ones ignored");
}
// The trip is cancelled with a box in the hand. It goes back, and a confirmation that arrives later books nothing.
function cancelled() {
  let done = null;
  const r = watched(start("physical"),1500,{config:clean,each(sim,hand) {
    const p = !done && sim.simTime > 400 && sim.pickers.find(p=>p.held && p.pda.stage === "place" && p.stopCursor > 0);
    if (!p) return;
    const {cell,unit} = p.held, qty = cell.qty, {taskId} = p.pda;
    sim.config.batchCancelProb = 1;
    sim.cancelPickTrip(p);
    sim.config.batchCancelProb = 0;
    assert(!p.held && !hand.has(p.id));
    assert(cell.qty >= qty+1);
    assert.equal(sim.wms.pickTasks.get(taskId).status,"SKIPPED");
    const recorded = sim.wms.getSystemQty(cell);
    assert.equal(sim.wms.cmdConfirmPick(p,{taskId,qty:1,cell,simTime:sim.simTime,box:unit}).repeated,true);
    assert.equal(sim.wms.getSystemQty(cell),recorded);
    sim.traffic.releaseAgent(p.id);
    sim.trolleysInUse--;
    Object.assign(p,{phase:"to_staging",postReturnPhase:"idle",returnStep:0,returnWaypoints:sim.traffic.stagingReturnWaypoints(p.index,sim.io.x,p.z)});
    done = p.id;
  }});
  assert(done);
  note("cancelled with a box in the hand",r);
}
// The trip changes under a picker who has a box in the hand, or whose box is being put back: the picker drops out, the
// aisle closes, fewer pickers are wanted. The box stays accounted for and its line ends once.
function interrupted() {
  for (const stage of ["held","retry","place"]) for (const how of ["picker","aisle","crew"]) {
    let hit = null;
    const r = watched(start("physical"),2700,{config:{...clean,wrongScanProb:.5},each(sim) {
      const p = !hit && sim.simTime > 300 && sim.pickers.find(p=>p.held && p.pda.stage === stage && (how !== "crew" || p.index > 0) && (how !== "aisle" || Math.abs(p.z-sim.io.z) > 1));
      if (!p) return;
      hit = {id:p.id,taskId:p.pda.taskId,unit:p.held.unit};
      const at = sim.tickCount+1;
      if (how === "crew") sim.setPickerCount(p.index);
      else sim.scheduleDisruption({kind:how,target:how === "picker" ? p.id : sim.traffic.classify(p.x,p.z).aisleId,start:at,end:at+1200});
    }});
    const what = how+" at "+stage, {wms} = r.sim;
    assert(hit,what);
    if (how !== "crew") assert.notEqual(r.sim.disruptions.list[0].startedAt,null,what);
    assert.equal(wms.pickTasks.get(hit.taskId).status,"PICKED",what);
    for (const p of r.sim.pickers) assert(!p.pda || !["task","device","quantity","reservation"].includes(p.pda.why),what+": "+p.id+" "+p.pda?.why);
    assert.equal(r.seen.kinds.has("task") || r.seen.kinds.has("device"),false,what);
  }
}
// Somebody took the last box: no box appears, the line is a short, the picker goes on.
function emptyShelf() {
  let hit = null;
  const r = watched(start("physical"),900,{config:clean,each(sim) {
    const p = !hit && sim.simTime > 200 && sim.pickers.find(p=>p.phase === "transfer" && p.pda && p.pda.stage === "approach" && p.pda.stopCursor === p.stopCursor);
    if (!p) return;
    const {cell} = p.orderedStops[p.stopCursor], n = cell.qty, other = [...sim.trueInventory.locations.values()].flat().find(c=>c !== cell && c.max-c.qty >= n);
    change(sim.trueInventory,cell,-n); change(sim.trueInventory,other,n);
    hit = {p,cursor:p.stopCursor,batch:p.batchId,taskId:p.pda.taskId};
  }});
  assert(hit && r.stats.shorts >= 1);
  assert.equal(r.sim.wms.pickTasks.get(hit.taskId).status,"SHORT");
  assert(hit.p.stopCursor > hit.cursor || hit.p.batchId !== hit.batch);
  note("empty shelf",r);
}
// Together with the other settings, played back from its record, and copied in the middle of a scan.
function replayed() {
  const initial = start("physical",{moveRule:"autonomous-styles",packFlow:"handled"},{strategy:"RANDOM",seed:33,stockSeed:33});
  const r = watched(initial,2400);
  note("autonomous, own packing tables",r);
  const sim = create(initial), rec = new Recording(sim,"RANDOM");
  assert.throws(()=>rec.issue(sim,"settings",{scanRule:"original"}),/스캔 방식/);
  while (sim.simTime < 1200 || !sim.pickers.some(p=>p.held)) sim.step(FIXED_DT);
  const file = JSON.parse(JSON.stringify(rec.file(sim,version))), {matched} = reproduce(file);
  assert.equal(file.initial.settings.scanRule,"physical");
  assert.equal(matched,true);
  const {copy} = cloneSim(sim);
  assert.equal(stateDigest(copy).all,stateDigest(sim).all);
  for (let i=0;i<1200;i++) { sim.step(FIXED_DT); copy.step(FIXED_DT); }
  assert.equal(stateDigest(copy).all,stateDigest(sim).all);
}

// The words on the terminal follow the engine, and say nothing the worker cannot know.
function words() {
  const sim = create(start("physical",{},{pickers:8})), said = new Set(), modes = new Set();
  Object.assign(sim.config,{...clean,wrongScanProb:.4,unrecordedMoveProb:.05,paperFallbackProb:.3});
  sim.scheduleDisruption({kind:"wms",start:2400,end:3600});
  let stage = "", changes = 0, late = 0;
  while (sim.simTime < 2400) {
    sim.step(FIXED_DT);
    for (const p of sim.pickers) {
      const v = terminalView(sim,p.id), text = JSON.stringify(v), rows = Object.fromEntries(v.rows);
      said.add(v.state); modes.add(v.mode);
      if (p.held && !p.pda.attempt) assert(!JSON.stringify(v.rows).includes(p.held.code) || p.held.key === p.pda.skuKey,"the terminal cannot know which box was taken before it read it");
      if (p.pda && p.pda.fault && !p.pda.attempt && p.pda.stage !== "retry") assert.notEqual(v.tone,"bad","a failure is told after the read");
      assert(!/turned|neighbour|undefined|null|NaN/.test(text),text);
      if (v.mode === "종이 목록" && v.rows.length) assert(rows["읽은 코드"] === "종이 목록이라 스캔하지 않음" && !("확인할 코드" in rows));
      if (v.late) late++;
      // The line on the screen is the one the WMS gave out.
      if (v.rows.length) { const t = sim.wms.pickTasks.get(p.stopTaskMap.get(p.stopCursor)); assert.deepEqual([rows["주문"],rows["위치"],rows["상품"]],[t.soId,t.locId,t.skuKey]); }
      const at = v.history.map(h=>h.time.split(":")).map(([m,s])=>m*60+ +s);
      assert(at.every((t,i)=>!i || t >= at[i-1]),"oldest first");
    }
    if (scanStage(sim,"P1") !== stage) { stage = scanStage(sim,"P1"); changes++; }
  }
  for (const state of ["상자를 찾아 집는 중","상자를 손에 들고 꺼내는 중","바코드를 읽는 중","일치 · 토트에 담는 중","판독 실패 · 다시 겨누는 중","불일치 · 상자를 선반에 돌려놓는 중","맞는 상자를 다시 찾는 중","토트에 담는 중","다음 위치로 이동","포장장으로 이동"])
    assert(said.has(state),state+" never shown: "+[...said].join(" | "));
  assert.deepEqual([...modes].sort(),["상자 확인","종이 목록"]);
  assert(changes > 20 && late > 100);
  assert.match(scanLine(sim.pda.stats),/^판독 \d+ · 거절 \d+ \(/);
  for (const [role,id] of [["picker","P1"],["operator"],["supervisor"]])
    assert(!/fault|turned|neighbour|pickerHands/.test(JSON.stringify(roleView(sim,role,id))));
  assert(roleView(sim,"picker","P1").tables[0].rows.some(r=>r.values[0] === "마지막 스캔"));
  // The original rule has the line and the confirmations, and says that it has no reads.
  const old = create(start("original"));
  while (old.simTime < 600) old.step(FIXED_DT);
  const v = old.pickers.map(p=>terminalView(old,p.id)).find(v=>v.rows.length);
  assert(v.mode === "기존 방식" && !v.steps.length && v.history.some(h=>/WMS 확정/.test(h.text)));
  assert.equal(Object.fromEntries(v.rows)["읽은 코드"],"기존 방식은 판독을 기록하지 않음");
  assert.equal(terminalView(old,"P9"),null);
}

geometry();
for (const check of [sameTime,ordinary,faults,unscanned,lateWms,cancelled,interrupted,emptyShelf,replayed,words]) {
  const t = Date.now();
  check();
  console.log("ok  "+check.name+"  "+((Date.now()-t)/1000).toFixed(1)+" s");
}
for (const line of results) console.log("    "+line);
