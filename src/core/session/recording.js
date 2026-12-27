// @ts-check
"use strict";
const {normalize, live, settings, range} = require("./scenario");
const {FIXED_DT} = require("../sim/WarehouseSim");
const {normalizeDisruption} = require("../sim/subsystems/disruptions");
const FORMAT = "warehouse-run/1";
// A day of one's own (docs/design/see-your-day.md): the run file carries it as `day`, { skus, waves, arrive }, the waves in the
// engine's form ([id, stamp, sku indices, [[order, lines]]]) and arrive[i] the tick wave i comes in (null: all known at the start,
// a file without times). The sim is built with the whole day (its stock, stockRule "enough", is the day's pairs), then holds the
// waves back; "arrive" hands it wave i at its tick, as the lab's World does. What is held lives here, not on the sim, so the
// sim's state and its digest are those of the lab's run.
const held = new WeakMap();
const MAX_DAY_WAVES = 20000, MAX_DAY_LINES = 5000000; // far above what the lab takes (50,000 rows, yourDay.js limits the payload)
function normalizeDay(day) {
  if (!day || typeof day !== "object" || !Array.isArray(day.skus) || !Array.isArray(day.waves) || !(day.arrive === null || Array.isArray(day.arrive)))
    throw Error("day: not the form of a day (skus, waves, arrive)");
  if (!day.skus.every(s => typeof s === "string") || day.waves.length < 1 || day.waves.length > MAX_DAY_WAVES) throw Error("day: not the form of a day (skus, waves, arrive)");
  let lines = 0;
  for (const w of day.waves) {
    if (!Array.isArray(w) || w.length !== 4 || !["string","number"].includes(typeof w[0]) || typeof w[1] !== "string" || !Array.isArray(w[2]) || !Array.isArray(w[3]))
      throw Error("day: not the form of a day (skus, waves, arrive)");
    for (const i of w[2]) range("sku",i,0,day.skus.length - 1);
    for (const o of w[3]) if (!Array.isArray(o) || o.length !== 2 || !["string","number"].includes(typeof o[0])) throw Error("day: not the form of a day (skus, waves, arrive)"); else range("lines",o[1],1,MAX_DAY_LINES);
    if ((lines += w[2].length) > MAX_DAY_LINES) throw Error("day: more lines than a run takes");
  }
  if (day.arrive) {
    if (day.arrive.length !== day.waves.length) throw Error("day: not the form of a day (skus, waves, arrive)");
    let last = 0;
    for (const t of day.arrive) last = range("tick",t,last,7*86400/FIXED_DT);
  }
  return {skus:day.skus, waves:day.waves, arrive:day.arrive};
}
// Before the first step: the sim was built with all of the day's waves; from now on it knows only those that came in.
function hold(sim, day) {
  if (held.get(sim) === day) return;
  if (held.has(sim) || sim.tickCount !== 0 || sim.waves.length !== day.waves.length || sim.waves.some((w,i) => w[0] !== day.waves[i][0]))
    throw Error("day: it plays only on a new sim built with that day");
  held.set(sim,day);
  if (day.arrive) sim.waves = [];
}

function initialOf(sim, strategy) {
  const c = sim.config;
  return normalize({
    strategy, pickers:sim.pickerCount, packers:sim.packStationCount, forklifts:sim.forkliftCount,
    seed:c.seed, stockSeed:c.stockSeed ?? c.seed, rngMode:c.rngMode ?? "isolated",
    dispatchPolicy:c.dispatchPolicy ?? "shipped", freezePlan:!!c.freezePlan, fifoBatch:!!c.fifoBatch,
    settings:Object.fromEntries(Object.keys(live).map(k=>[k,c[k] ?? (k === "packFlow" ? "direct" : /^facePolicy$|Rule$/.test(k) ? "original" : undefined)]).filter(([,v]) => v !== undefined))
  });
}
function action(type, value, tick) {
  switch(type) {
    case "pickers": case "packers": return {type,value:range(type,value,1,8)};
    case "settings": return {type,value:normalizePatch(value)};
    case "step": case "continuous": case "release": case "background": case "foreground": return {type};
    case "disrupt": {
      const spec = normalizeDisruption(value);
      range("장애 시작 tick",spec.start,tick,7*86400/FIXED_DT);
      return {type,value:spec};
    }
    case "restore":
      if (!/^X[1-9]\d{0,4}$/.test(value)) throw Error("장애 번호 오류");
      return {type,value};
    case "arrive": return {type,value:range("wave",value,0,MAX_DAY_WAVES - 1)};
    default: throw Error("지원하지 않는 조작 " + type);
  }
}
function normalizePatch(patch) {
  const result = settings(patch);
  if (Object.hasOwn(result,"packFlow")) throw Error("포장 방식은 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"moveRule")) throw Error("이동 방식은 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"scanRule")) throw Error("스캔 방식은 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"cartonRule")) throw Error("포장 공간 방식은 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"unitsPerBox")) throw Error("트롤리 칸당 개수는 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"lineRule")) throw Error("피킹 단위 방식은 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"breakRule")) throw Error("휴식 방식은 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"stockRule")) throw Error("재고 방식은 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"liftRule")) throw Error("지게차 보충 방식은 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"carrier")) throw Error("운반 방식은 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"companySec")) throw Error("같은 통로 비용은 실행 중에 바꿀 수 없습니다.");
  delete result.phantomInitialRate;
  return result;
}
function apply(sim, a) {
  switch(a.type) {
    case "pickers": sim.setPickerCount(a.value); break;
    case "packers": sim.setPackStationCount(a.value); break;
    case "settings": sim.setRealismConfig(settings(a.value)); break;
    case "step": sim.stepping = true; sim.stepDispatched = false; break;
    case "continuous": sim.stepping = false; break;
    case "release": sim.releaseNextWave(sim.supervisor); break;
    case "disrupt": sim.scheduleDisruption(a.value); break;
    case "restore": sim.endDisruption(a.value); break;
    case "arrive": {
      const day = held.get(sim);
      if (!day?.arrive || a.value !== sim.waves.length || a.value >= day.waves.length) throw Error("arrive: not the next wave of the day");
      sim.waves.push(day.waves[a.value]);
      break;
    }
    case "background": case "foreground": break;
    default: throw Error("알 수 없는 작업");
  }
}
function checkpoint(sim) {
  let actual = 0, recorded = 0, reserved = 0, weight = 0, index = 0;
  for (const cells of sim.trueInventory.locations.values()) for (const cell of cells) {
    const sys = sim.wms.getSystemQty(cell), count = sim.reserved.get(cell) ?? 0;
    actual += cell.qty;
    recorded += sys;
    reserved += count;
    weight += (++index) * (cell.qty + sys * 97 + count * 8191);
  }
  const k = sim.getKpis();
  return {tick:sim.tickCount, actual, recorded, reserved, weight,
    picked:k.inventory.picked, short:k.inventory.short, waves:k.wavesReleased, trips:k.completedTrips,
    packed:sim.wms.metrics.ordersPacked, shipped:sim.wms.metrics.ordersShipped,
    orders:sim.wms.salesOrders.size, draws:sim.streams.counts?.() ?? null,
    // Absent without disturbances, so the record of an ordinary run keeps its form.
    ...(sim.disruptions && {disruptions:sim.disruptions.list.map(e=>[e.id,e.state,e.startedAt,e.endedAt,e.recoveredAt,e.affected])})};
}

class Recording {
  constructor(sim, strategy) {
    // Replay makes a new recording after every reset: a held sim that was reset has the stock of the waves that came in.
    if (held.has(sim)) throw Error("day: start it again on a new sim (loadScenario), not by reset");
    this.initial = initialOf(sim,strategy);
    this.commands = [];
    this.background = false;
    this.unsupported = "";
    this.stopAt = null; // a tick advance() never steps past (a day of one's own ends where its try ended)
  }
  issue(sim,type,value) {
    const a = action(type,value,sim.tickCount);
    apply(sim,a);
    this.commands.push({tick:sim.tickCount, ...a});
  }
  advance(sim, delta, background) {
    if (this.background !== background) {
      this.issue(sim, background ? "background" : "foreground");
      this.background = background;
    }
    const day = held.get(sim);
    if (!day?.arrive && this.stopAt === null) return withReleaseMode(sim,background,()=>sim.advance(delta));
    // A held day: the waves due at a tick come in before it, at any step size (one tick at most per piece).
    let ticks = 0;
    for (let left = delta; left > 0 && !(this.stopAt !== null && sim.tickCount >= this.stopAt); left -= FIXED_DT) {
      for (let i = sim.waves.length; day?.arrive && day.arrive[i] !== undefined && day.arrive[i] <= sim.tickCount; i = sim.waves.length) {
        if (day.arrive[i] < sim.tickCount) throw Error("arrive: a wave of the day was missed");
        this.issue(sim,"arrive",i);
      }
      ticks += withReleaseMode(sim,background,()=>sim.advance(Math.min(left,FIXED_DT)));
    }
    return ticks;
  }
  file(sim, build) {
    if (this.unsupported) throw Error(this.unsupported);
    const {model,data,commit} = build, day = held.get(sim);
    return {format:FORMAT, model,data,commit, initial:this.initial, ...(day && {day}), commands:this.commands.slice(),
      endTick:sim.tickCount, result:checkpoint(sim)};
  }
}
function validate(file, version) {
  if (file?.format !== FORMAT) throw Error("지원하지 않는 실행 파일 형식입니다.");
  if (!version.model || !version.data || file.model !== version.model || file.data !== version.data)
    throw Error("코드 또는 데이터 버전이 달라 재현할 수 없습니다.");
  const initial = normalize(file.initial);
  const endTick = range("endTick",file.endTick,0,7*86400/FIXED_DT);
  const day = file.day === undefined ? undefined : normalizeDay(file.day);
  if (!Array.isArray(file.commands) || file.commands.length > 50000) throw Error("조작 이력 오류");
  let last = 0;
  const commands = file.commands.map(a => {
    last = range("tick",a.tick,last,endTick);
    return {tick:last, ...action(a.type,a.value,last)};
  });
  if (file.result?.tick !== endTick) throw Error("결과 시점이 없습니다.");
  // Every wave due by the end came in at its tick, in order, and no other.
  const arrived = commands.filter(a => a.type === "arrive");
  if (arrived.length && !day?.arrive) throw Error("arrive: not the next wave of the day");
  if (day?.arrive) {
    // Those due at the end tick itself come in before the next step, so a file may end with or without them.
    const before = day.arrive.filter(t => t < endTick).length, by = day.arrive.filter(t => t <= endTick).length;
    if (arrived.length < before || arrived.length > by || arrived.some((a,i) => a.value !== i || a.tick !== day.arrive[i])) throw Error("arrive: not the next wave of the day");
  }
  return {...file, initial, endTick, commands, ...(day && {day})};
}
// Same-tick actions keep insertion order. The controller starts from a fresh engine.
function withReleaseMode(sim,background,fn) {
  if (!background) return fn();
  const prev = sim.config.autoRelease;
  sim.config.autoRelease = false;
  try { return fn(); } finally { sim.config.autoRelease = prev; }
}

function playTo(sim, file, tick = file.endTick, onTick) {
  range("tick",tick,0,file.endTick);
  if (sim.tickCount !== 0) throw Error("초기 상태에서만 재현할 수 있습니다.");
  if (file.day) hold(sim,file.day);
  let cursor = 0, background = false;
  for (;;) {
    while (file.commands[cursor]?.tick === sim.tickCount) {
      const a = file.commands[cursor++];
      if (a.type === "background" || a.type === "foreground") background = a.type === "background";
      apply(sim,a);
    }
    if (sim.tickCount === tick) break;
    withReleaseMode(sim,background,()=>sim.step(FIXED_DT));
    if (onTick) onTick(sim);
  }
  return {background, commands:file.commands.slice(0,cursor), matched:tick === file.endTick ?
    JSON.stringify(checkpoint(sim)) === JSON.stringify(file.result) : null};
}
module.exports = {Recording, checkpoint, validate, playTo, initialOf, normalizeDay};
