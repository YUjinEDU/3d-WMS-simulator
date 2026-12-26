// @ts-check
"use strict";
const {normalize, live, settings, range} = require("./scenario");
const {FIXED_DT} = require("../sim/WarehouseSim");
const {normalizeDisruption} = require("../sim/subsystems/disruptions");
const FORMAT = "warehouse-run/1";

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
    default: throw Error("지원하지 않는 조작 " + type);
  }
}
function normalizePatch(patch) {
  const result = settings(patch);
  if (Object.hasOwn(result,"packFlow")) throw Error("포장 방식은 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"moveRule")) throw Error("이동 방식은 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"scanRule")) throw Error("스캔 방식은 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"unitsPerBox")) throw Error("트롤리 칸당 개수는 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"lineRule")) throw Error("피킹 단위 방식은 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"breakRule")) throw Error("휴식 방식은 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"stockRule")) throw Error("재고 방식은 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"liftRule")) throw Error("지게차 보충 방식은 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"carrier")) throw Error("운반 방식은 실행 중에 바꿀 수 없습니다.");
  if (Object.hasOwn(result,"aislePassing")) throw Error("통로에서 지나가기 규칙은 실행 중에 바꿀 수 없습니다.");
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
    this.initial = initialOf(sim,strategy);
    this.commands = [];
    this.background = false;
    this.unsupported = "";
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
    return withReleaseMode(sim,background,()=>sim.advance(delta));
  }
  file(sim, build) {
    if (this.unsupported) throw Error(this.unsupported);
    const {model,data,commit} = build;
    return {format:FORMAT, model,data,commit, initial:this.initial, commands:this.commands.slice(),
      endTick:sim.tickCount, result:checkpoint(sim)};
  }
}
function validate(file, version) {
  if (file?.format !== FORMAT) throw Error("지원하지 않는 실행 파일 형식입니다.");
  if (!version.model || !version.data || file.model !== version.model || file.data !== version.data)
    throw Error("코드 또는 데이터 버전이 달라 재현할 수 없습니다.");
  const initial = normalize(file.initial);
  const endTick = range("endTick",file.endTick,0,7*86400/FIXED_DT);
  if (!Array.isArray(file.commands) || file.commands.length > 50000) throw Error("조작 이력 오류");
  let last = 0;
  const commands = file.commands.map(a => {
    last = range("tick",a.tick,last,endTick);
    return {tick:last, ...action(a.type,a.value,last)};
  });
  if (file.result?.tick !== endTick) throw Error("결과 시점이 없습니다.");
  return {...file, initial, endTick, commands};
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
module.exports = {Recording, checkpoint, validate, playTo, initialOf};
