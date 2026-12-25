// @ts-check
"use strict";
// Candidate patterns worth a look, computed from what the run log measured. Each one carries its window, numerator,
// denominator, threshold, evidence, and what speaks against it. None of them says why something happened.
const {zoneNames} = require("./floorPlan");
const {secs} = require("./labels");
const {cause} = require("./congestion");
const {RULES} = require("../sim/planning/workRules");

const LONG_WAIT = 30;      // s: a continuous picker wait worth listing
const FORMAT = "warehouse-findings/1";
const KEEP_MINUTES = 720;  // per-minute exposure kept: 12 h
const LIMITS = Object.freeze({
  observe:900,                                   // s: nothing is judged on less than this
  aisleWaits:3, aislePickers:2, aisleRate:.2,    // long waits, different pickers, long waits per visit
  skuShort:3, skuRate:.5,                        // short lines of one SKU, short lines per requested line
  lineRatio:1.5, linePickers:3, lineTotal:30, present:.5, // most / fewest lines among pickers present half the window
  overlap:.1, overlapSec:60, overlapChance:1.2,  // share of time with an idle station and two waiting pickers, against unrelated
  marginal:.5, seeds:.8                          // extra picker's yield against the average before; share of seeds agreeing
});

// What could have happened: one sample a second, summed per minute. Counts without this say nothing about frequency.
class Exposure {
  constructor() { this.minutes = []; this.aisle = new Map(); this.dropped = 0; }
  minute(simTime) {
    const from = Math.ceil(simTime/60)*60-60;
    let b = this.minutes[this.minutes.length-1];
    if (b?.from !== from) {
      this.minutes.push(b = {from, seconds:0, active:{}, visits:{}, waits:{}, idle:0, wait:0, both:0, queued:0});
      if (this.minutes.length > KEEP_MINUTES) { this.minutes.shift(); this.dropped++; }
    }
    return b;
  }
  // Every waited tick, not a sample: over the whole run this adds up to the totals of runLog.js.
  waited(simTime, zone, id, reason, dt) {
    const {waits} = this.minute(simTime), w = waits[zone] ||= {picker:0, forklift:0, causes:{}}, why = cause(reason);
    w[id[0] === "P" ? "picker" : "forklift"] += dt;
    w.causes[why] = (w.causes[why] || 0)+dt;
  }
  observe(sim, log) {
    if (sim.tickCount%4) return;
    const b = this.minute(sim.simTime);
    const add = (o,k) => { o[k] = (o[k] || 0)+1; };
    let waiting = 0;
    b.seconds++;
    for (const p of sim.pickers) {
      const at = p.active ? sim.traffic.aisleIdAt(p.x,p.z) : null;
      if (at && at !== this.aisle.get(p.id)) add(b.visits,at);
      this.aisle.set(p.id,at);
      if (!p.active) continue;
      add(b.active,p.id);
      if (log.current.get(p.id)?.stopped) waiting++;
    }
    const idle = sim.packStations.some(s=>s.enabled && !s.activeJob && (!s.packer || s.packer.phase === "idle"));
    if (idle) b.idle++;
    if (waiting >= 2) b.wait++;
    if (idle && waiting >= 2) { b.both++; if (sim.packing.waitingBoxes) b.queued++; }
  }
}

const pct = x => Math.round(x*100)+"%";
const one = x => (Math.round(x*10)/10).toLocaleString("ko-KR");
const top = (o, n) => Object.entries(o).sort((a,b)=>b[1]-a[1]).slice(0,n);
const definitions = {
  "aisle-wait":{name:"반복 통로 대기", numerator:secs(LONG_WAIT)+" 이상 이어진 피커 대기", denominator:"그 통로에 피커가 들어간 횟수",
    threshold:LIMITS.aisleWaits+"건 이상, 피커 "+LIMITS.aislePickers+"명 이상, 방문당 "+LIMITS.aisleRate+"건 이상"},
  "sku-short":{name:"SKU 부족 집중", numerator:"그 SKU의 부족 라인", denominator:"그 SKU를 요청한 라인",
    threshold:"부족 "+LIMITS.skuShort+"라인 이상, 요청의 "+pct(LIMITS.skuRate)+" 이상"},
  "workload":{name:"작업량 편차", numerator:"가장 많은 피커의 확정 라인", denominator:"가장 적은 피커의 확정 라인",
    threshold:LIMITS.lineRatio+"배 이상. 구간의 "+pct(LIMITS.present)+" 이상 작업한 피커 "+LIMITS.linePickers+"명 이상, 합계 "+LIMITS.lineTotal+"라인 이상"},
  "idle-pack":{name:"포장대 유휴와 피커 대기 동시", numerator:"빈 포장대가 있고 피커 2명 이상이 멈춘 시간", denominator:"관측 시간",
    threshold:pct(LIMITS.overlap)+" 이상, "+secs(LIMITS.overlapSec)+" 이상, 서로 무관할 때 예상되는 겹침의 "+LIMITS.overlapChance+"배 초과"},
  "staffing":{name:"증원 대비 처리량", numerator:"추가한 피커 1명당 늘어난 피킹", denominator:"증원 전 피커 1명당 평균 피킹",
    threshold:pct(LIMITS.marginal)+" 미만이고 시드의 "+pct(LIMITS.seeds)+" 이상에서 같음"}
};
const finding = (id, subject, status, value, numerator, denominator, more = {}) =>
  ({id, key:id+"|"+subject, subject, status, value, numerator, denominator, evidence:[], counter:[], ...more});

// Worst first; those over the threshold, at most three, or the closest one below it.
function choose(rows, id) {
  const found = rows.filter(r=>r.status === "found").slice(0,3);
  return found.length ? found : rows.length ? [rows[0]] : [finding(id,"—","clear","해당 기록 없음",0,0)];
}

function aisleWaits(sim, log, w, name) {
  const visits = {}, waits = new Map();
  for (const b of w.minutes) for (const [k,n] of Object.entries(b.visits)) visits[k] = (visits[k] || 0)+n;
  for (const e of [...log.long,...[...log.current.values()].filter(e=>e.id[0] === "P" && e.seconds >= LONG_WAIT)]) {
    const zone = top(e.zones,1)[0][0];
    if (e.start < w.from || !/^[LR]:/.test(zone)) continue;
    if (!waits.has(zone)) waits.set(zone,[]);
    waits.get(zone).push(e);
  }
  const quiet = Object.keys(visits).filter(k=>!waits.has(k));
  return choose([...waits].map(([zone,list])=>{
    const n = visits[zone] || 0, who = new Set(list.map(e=>e.id)).size, rate = list.length/Math.max(1,n);
    const found = list.length >= LIMITS.aisleWaits && who >= LIMITS.aislePickers && rate >= LIMITS.aisleRate;
    const same = quiet.filter(k=>visits[k] >= n);
    return finding("aisle-wait",name(zone),found ? "found" : "clear","방문당 "+one(rate)+"건",list.length,n,{zone, sum:list.reduce((s,e)=>s+e.seconds,0),
      evidence:list.sort((a,b)=>b.seconds-a.seconds).slice(0,10).map(e=>({time:e.start,actor:e.id,order:e.order,
        text:secs(e.seconds)+" 대기, 차단 "+(top(e.blockers,1)[0][0] || "기록 없음")})),
      counter:["피커 "+who+"명, 긴 대기 합계 "+secs(list.reduce((s,e)=>s+e.seconds,0)),
        same.length ? "방문이 같거나 더 많은데 긴 대기가 없던 통로 "+same.length+"곳 · "+same.slice(0,3).map(name).join(", ") : "방문이 이만큼 많으면서 긴 대기가 없던 통로는 없음",
        "대기를 끝낸 통로 기준입니다. 막은 사람이 왜 거기 있었는지는 알 수 없습니다."]});
  }).sort((a,b)=>Number(b.status === "found")-Number(a.status === "found") || (/** @type {any} */ (b).sum - /** @type {any} */ (a).sum)),"aisle-wait");
}

function skuShort(sim, log, w) {
  const skus = new Map();
  let total = 0;
  for (const so of sim.wms.salesOrders.values()) if (so.createdAt >= w.from) for (const l of so.lines) {
    if (!l.qtyOrdered) continue;
    let r = skus.get(l.skuKey);
    if (!r) skus.set(l.skuKey, r = {sku:l.skuKey, asked:0, short:0, lines:[]});
    r.asked++;
    if (l.qtyShort) { r.short++; total++; r.lines.push({time:so.createdAt,order:so.id,loc:sim.wms.pickTasks.get(l.taskId)?.locId,text:l.taskId ? "피킹 중 부족" : "배정 전 부족"}); }
  }
  const all = [...skus.values()];
  return choose(all.filter(r=>r.short).sort((a,b)=>b.short-a.short || a.asked-b.asked || (a.sku < b.sku ? -1 : 1)).map(r=>{
    const rate = r.short/r.asked, fine = all.filter(o=>!o.short && o.asked >= r.asked).length;
    const face = sim.trueInventory.sku.get(r.sku)?.face || [];
    return finding("sku-short",r.sku,r.short >= LIMITS.skuShort && rate >= LIMITS.skuRate ? "found" : "clear","요청의 "+pct(rate),r.short,r.asked,{
      evidence:r.lines.slice(-10).reverse(),
      counter:["전체 부족 "+total+"라인 중 "+pct(r.short/total),
        fine ? "요청이 같거나 더 많은데 부족이 없던 SKU "+fine+"개" : "요청이 이만큼 많으면서 부족이 없던 SKU는 없음",
        "지금 피킹 위치 수량은 전산 "+face.reduce((n,c)=>n+sim.wms.getSystemQty(c),0)+", 실물 "+face.reduce((n,c)=>n+c.qty,0)+"켤레. 부족 당시 수량은 그 시점을 열어 확인"]});
  }),"sku-short");
}

function workload(sim, log, w) {
  const active = {}, lines = {}, last = {};
  for (const b of w.minutes) for (const [k,n] of Object.entries(b.active)) active[k] = (active[k] || 0)+n;
  for (const [task,time] of sim.wms.confirmTimes) {
    if (time < w.from) continue;
    const id = sim.wms.pickBatches.get(sim.wms.pickTasks.get(task).batchId).actorId;
    lines[id] = (lines[id] || 0)+1;
    last[id] = time;
  }
  const rows = Object.keys(active).filter(id=>active[id] >= w.seconds*LIMITS.present)
    .map(id=>({id, n:lines[id] || 0, hours:active[id]/3600, rate:(lines[id] || 0)/(active[id]/3600)})).sort((a,b)=>b.n-a.n);
  const total = rows.reduce((n,r)=>n+r.n,0), hi = rows[0], lo = rows[rows.length-1];
  const evidence = rows.map(r=>({time:last[r.id],actor:r.id,text:r.n+"라인, 작업 "+one(r.hours*60)+"분, 시간당 "+one(r.rate)+"라인"}));
  if (rows.length < LIMITS.linePickers || total < LIMITS.lineTotal)
    return [finding("workload","—","insufficient","피커 "+rows.length+"명, "+total+"라인",total,rows.length,{evidence})];
  const rates = rows.map(r=>r.rate), spread = Math.max(...rates)/Math.max(.1,Math.min(...rates)), ratio = hi.n/Math.max(1,lo.n);
  return [finding("workload",hi.id+" / "+lo.id,ratio >= LIMITS.lineRatio ? "found" : "clear",one(ratio)+"배",hi.n,lo.n,{evidence,
    counter:[spread < 1.2 ? "작업 시간으로 나누면 차이가 "+one(spread)+"배로 줄어듦. 근무 시간 차이일 수 있음" : "작업 시간으로 나누어도 "+one(spread)+"배 차이",
      "라인 난이도, 이동 거리, 피커별로 다르게 준 속도(합성 가정)는 반영하지 않음"]})];
}

function idlePack(sim, log, w) {
  const sum = k => w.minutes.reduce((n,b)=>n+b[k],0), both = sum("both"), chance = sum("idle")*sum("wait")/Math.max(1,w.seconds);
  return [finding("idle-pack","포장장 전체",both >= LIMITS.overlapSec && both/w.seconds >= LIMITS.overlap && both > chance*LIMITS.overlapChance ? "found" : "clear","관측의 "+pct(both/w.seconds),both,w.seconds,{
    evidence:w.minutes.filter(b=>b.both).sort((a,b)=>b.both-a.both || a.from-b.from).slice(0,10).map(b=>({time:b.from,text:"1분 중 "+b.both+"초 겹침, 포장장에 물건이 있던 시간 "+b.queued+"초"})),
    counter:["빈 포장대 "+pct(sum("idle")/w.seconds)+", 피커 2명 이상 대기 "+pct(sum("wait")/w.seconds),
      both > chance*LIMITS.overlapChance ? "서로 무관할 때 예상되는 겹침 "+secs(chance)+"보다 김" : "서로 무관해도 "+secs(chance)+"는 겹침. 둘이 관련 있다고 볼 근거가 약함",
      "겹친 시간의 "+pct(sum("queued")/Math.max(1,both))+"는 포장장에 물건이 있었음. 주문이 덜 모였거나 다른 채널이라 못 했을 수 있음"]})];
}

const detectors = [aisleWaits, skuShort, workload, idlePack], ids = ["aisle-wait","sku-short","workload","idle-pack"];
// minutes: 0 looks at everything kept.
function explore(sim, log, minutes = 0) {
  const now = sim.simTime, {exposure} = log;
  const start = Math.max(exposure.minutes[0]?.from ?? now, minutes ? Math.floor(now/60)*60-minutes*60 : 0);
  const kept = exposure.minutes.filter(b=>b.from >= start), seconds = kept.reduce((n,b)=>n+b.seconds,0);
  const missing = [];
  if (log.startTick) missing.push("시작 "+secs(log.startTick/4)+"는 관측하지 않음");
  if (log.missed) missing.push("관측하지 못한 tick이나 사건 "+log.missed+"건");
  if (exposure.dropped && !minutes) missing.push("최근 "+KEEP_MINUTES/60+"시간만 보관");
  if (log.longDropped && log.long[0].start > start) missing.push("긴 대기 기록이 많아 오래된 "+log.longDropped+"건은 제외");
  const upset = (sim.disruptions?.list || []).filter(e=>e.startedAt != null && (e.recoveredAt ?? sim.tickCount)/4 > start);
  if (upset.length) missing.push("장애 "+upset.map(e=>e.id).join(", ")+"의 영향이 섞여 있음. 장애 때문에 생긴 대기와 편차를 구분하지 않음");
  const window = {from:start, to:now, seconds, minutes};
  if (seconds < LIMITS.observe) return {window, missing, findings:ids.map(id=>finding(id,"—","insufficient",
    "관측 "+Math.floor(seconds/60)+"분. "+LIMITS.observe/60+"분부터 판단",0,seconds))};
  const w = {from:start, seconds, minutes:kept}, name = zoneNames(sim);
  return {window, missing, findings:detectors.flatMap(d=>d(sim,log,w,name))};
}

// The evidence file: the run itself, what was looked for, what was found, and the raw rows it was computed from.
// scripts/findings.js replays the run, builds this again and compares.
function bundle(run, sim, log, minutes, repeat = null) {
  return {format:FORMAT, command:"npm run findings -- <이 파일> --repeat", definitions, limits:LIMITS, run,
    result:explore(sim,log,minutes), raw:{waits:[...log.long,...log.current.values()], exposure:log.exposure.minutes, notes:[...log.notes.values()]}, repeat};
}
// Other picker counts and seeds are what a repeat varies; anything else makes it a different setting.
const factorNames = ["packers","facePolicy","moveRule","scanRule","liftRule",...Object.keys(RULES)];
const setting = ({pickers, seed, stockSeed, settings, ...rest}) => JSON.stringify({...rest, settings:{...settings,autoRelease:true}});
const sameSetting = (a, b) => setting(a) === setting(b);

// Fresh runs with the same settings and other seeds, optionally at other picker counts and with one more setting
// varied (spec.factor = {key, values}, session/experiment.js reads the result). No commands of the open run.
function repeat(initial, spec, create, RunLog, progress = (/** @type {number} */ _p)=>{}) {
  const pickers = [...new Set(spec.pickers)].sort((a,b)=>a-b), {seeds, minutes, factor} = spec;
  const whole = (x,min,max) => Number.isInteger(x) && x >= min && x <= max;
  if (!pickers.length || pickers.length > 4 || !pickers.every(n=>whole(n,1,8))) throw Error("피커 수는 1~8명 중 네 가지까지 선택하세요.");
  if (factor && (!factorNames.includes(factor.key) || !Array.isArray(factor.values) || !factor.values.length || factor.values.length > 4 ||
    new Set(factor.values).size !== factor.values.length)) throw Error("바꿀 항목의 값을 네 가지까지 선택하세요.");
  if (!Array.isArray(seeds) || seeds.length < 2 || seeds.length > 5 || new Set(seeds).size !== seeds.length || !seeds.every(s=>whole(s,0,4294967295)))
    throw Error("서로 다른 시드 2~5개가 필요합니다.");
  if (![30,60,120].includes(minutes)) throw Error("반복 시간은 30, 60, 120분 중에서 선택하세요.");
  const runs = [], steps = minutes*240, levels = factor ? factor.values : [undefined], count = pickers.length*seeds.length*levels.length;
  for (const n of pickers) for (const level of levels) for (const seed of seeds) {
    const start = {...initial,pickers:n,seed,stockSeed:seed,settings:{...initial.settings,autoRelease:true}};
    if (factor) (factor.key === "packers" ? start : start.settings)[factor.key] = level;
    const sim = create(start), log = new RunLog(sim);
    for (let i = 1; i <= steps; i++) {
      sim.step(.25);
      log.observe(sim);
      if (i%2400 === 0) progress((runs.length+i/steps)/count);
    }
    const t = sim.timeSplit, busy = t.travel+t.search+t.pick+t.setup+t.other+t.wait;
    runs.push({pickers:n, ...(factor && {level}), seed, picked:sim.trueInventory.kpi.picked, short:sim.trueInventory.kpi.short, shipped:sim.wms.metrics.ordersShipped,
      wait:+(t.wait/busy).toFixed(3), ...(sim.traffic.nav && {moves:sim.traffic.nav.stats}), ...(sim.pda && {scans:{...sim.pda.stats}}), findings:explore(sim,log).findings.map(({id,subject,status,value})=>({id,subject,status,value}))});
  }
  return {initial, spec:{pickers,seeds,minutes,...(factor && {factor:{key:factor.key,values:factor.values.slice()}})}, runs};
}

// The runs that kept the setting of the open run; the findings screen speaks only about those.
const levelOf = (initial, key) => key === "packers" ? initial.packers : initial.settings[key] ?? "original";
const asSet = result => result.spec.factor ? result.runs.filter(r=>r.level === levelOf(result.initial,result.spec.factor.key)) : result.runs;
// Same seed on both sides, so each seed is its own comparison.
function staffing(result) {
  if (!result || result.spec.pickers.length < 2 || !asSet(result).length) return [finding("staffing","—","insufficient","시드 반복에서 피커 수를 두 가지 이상 선택",0,0)];
  const {pickers, seeds, minutes} = result.spec, own = asSet(result), get = (n,s)=>own.find(r=>r.pickers === n && r.seed === s);
  const mean = (n,k)=>seeds.reduce((x,s)=>x+get(n,s)[k],0)/seeds.length;
  return pickers.slice(1).map((n,i)=>{
    const m = pickers[i], rows = seeds.map(s=>{
      const a = get(m,s), b = get(n,s), before = a.picked/m, extra = (b.picked-a.picked)/(n-m);
      return {s,a,b,low:extra < before*LIMITS.marginal};
    });
    const before = mean(m,"picked")/m, extra = (mean(n,"picked")-mean(m,"picked"))/(n-m), low = rows.filter(r=>r.low).length;
    return finding("staffing",m+"명 → "+n+"명",extra < before*LIMITS.marginal && low/seeds.length >= LIMITS.seeds ? "found" : "clear",
      "증원 1명이 기존 평균의 "+pct(extra/Math.max(1,before)),+extra.toFixed(1),+before.toFixed(1),{
        evidence:rows.map(r=>({text:"시드 "+r.s+" · "+minutes+"분 피킹 "+r.a.picked+" → "+r.b.picked+"켤레, 대기 비중 "+pct(r.a.wait)+" → "+pct(r.b.wait)})),
        counter:["기준에 해당하는 시드 "+low+" / "+seeds.length,"대기 비중 평균 "+pct(mean(m,"wait"))+" → "+pct(mean(n,"wait")),
          "시작부터 "+minutes+"분 전체이며 첫 작업을 준비하는 시간도 포함. 더 긴 근무에서는 달라질 수 있음"]});
  });
}
// How many of the repeated runs, at this picker count, went over the threshold of a detector, and with which subject.
function agreement(result, id, subject, pickers) {
  const runs = result ? asSet(result).filter(r=>r.pickers === pickers) : [];
  if (!runs.length) return null;
  const over = runs.filter(r=>r.findings.some(f=>f.id === id && f.status === "found"));
  return {runs:runs.length, over:over.length, same:over.filter(r=>r.findings.some(f=>f.id === id && f.status === "found" && f.subject === subject)).length};
}
module.exports = {Exposure, explore, bundle, repeat, levelOf, sameSetting, staffing, agreement, definitions, LIMITS, LONG_WAIT, FORMAT};
