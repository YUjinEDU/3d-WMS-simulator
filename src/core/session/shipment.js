// @ts-check
"use strict";
// Where every pair of an order is, from the tote to the truck, and whether the counts agree. Read from the physical
// lists (tote boxes, shelf, pack job, cartons, holds) joined to the WMS record by task number, never by SKU or time.
const {carrierAt} = require("../sim/subsystems/outbound");
const channels = {ecom:"택배", b2b:"매장"};

/** Every container and the cartons in it, each exactly once: {container, stage, place, truck}. truck: departed only. */
function* containerPlaces(sim) {
  const {bayA, bayB, bayC, manifests} = sim.outbound;
  for (const s of sim.packStations) if (s.packer) {
    yield {container:{id:s.id+" 선반", cartons:s.outgoing}, stage:"packed", place:sim.line ? "컨베이어에 올리기 전" : "운반 대기"};
    yield {container:{id:s.id+" 카트", cartons:s.packer.load}, stage:"packed", place:"출고장으로 운반 중"};
  }
  if (sim.line) yield* linePlaces(sim.line);
  yield {container:bayA.openCage, stage:"bay", place:"A 적재 중"};
  for (const c of bayA.readyCages) yield {container:c, stage:"bay", place:"A 상차 대기"};
  yield {container:bayB.openPallet, stage:"bay", place:"B 적재 중"};
  if (bayB.wrapPallet) yield {container:bayB.wrapPallet, stage:"bay", place:"B 랩핑 중"};
  for (const c of bayB.readyPallets) yield {container:c, stage:"bay", place:"B 상차 대기"};
  if (bayB.shuttle.load) yield {container:bayB.shuttle.load, stage:"bay", place:"B 이송 중"};
  yield {container:bayC.lot, stage:"bay", place:"C 상차 대기"};
  for (const [bay,b] of [["A",bayA],["B",bayB],["C",bayC]]) for (const c of b.truck.load?.containers || []) yield {container:c, stage:"truck", place:bay+" 상차됨"};
  for (const m of manifests) for (const c of m.containers) yield {container:c, stage:"shipped", place:m.bay+" 출발", truck:m};
}

// Flow "line" (docs/sim/packing-line.md): on the take-away line, in the build area, on the move, in the lane of its door.
// `place` starts with the letter of the door from the build area on, as in the bays of the other flows.
const placeText = {open:"적재 중", full:"마감 대기", closing:"마감 중", film:"랩핑 중", ready:"이동 대기"};
function* linePlaces({belt, places, lanes, jack, workers}) {
  yield {container:{id:"배출 컨베이어", cartons:belt.items.map(o=>o.carton)}, stage:"packed", place:"컨베이어 이동 중"};
  for (const w of workers) {
    if (w.carton) yield {container:{id:w.id, cartons:[w.carton]}, stage:"packed", place:"적재 작업 중"};
    if (w.rig && w.rig !== jack && w.rig.load) yield {container:w.rig.load, stage:"bay", place:"C 이송 중"};
  }
  if (jack.load) yield {container:jack.load, stage:"bay", place:"B 이송 중"};
  for (const p of places) if (p.container) yield {container:p.container, stage:"bay", place:(p.kind === "PALLET" ? "B " : "C ")+placeText[p.phase]};
  for (const bay of ["B","C"]) for (const s of lanes[bay]) if (s.container) yield {container:s.container, stage:"bay", place:bay+" 상차 대기"};
}

/** The cartons of an order: {...carton, container, stage, place, truck}, oldest first. */
function cartonsOf(sim, id) {
  const list = [];
  for (const {container, stage, place, truck} of containerPlaces(sim)) for (const c of container.cartons)
    if (String(c.orderId) === id) list.push({...c, container:container.id, stage, place, truck});
  return list.sort((a,b)=>a.packedAt-b.packedAt);
}

// What the WMS says about the task a pair was picked for.
function recordOf(sim, pair) {
  const task = sim.wms.pickTasks.get(pair.taskId);
  const status = task?.status;
  return {
    line:task?.skuKey ?? null,
    state:pair.phantom ? "phantom" : status === "PICKED" ? "picked" : status === "PENDING" ? "pending" : status === "SHORT" ? "short" : "none",
    wrongSku:Boolean(task) && task.skuKey !== pair.sku
  };
}

/** Physical pairs of an order: {id, sku, taskId, picker, tote, batchId, stage, place, carton, container, record, ...}. */
function pairsOf(sim, id, cartons = cartonsOf(sim,id)) {
  const list = [], pk = sim.packing;
  const add = (pair, stage, place, carton = null) => list.push({...pair, stage, place, carton:carton?.id ?? null,
    container:carton?.container ?? null, record:recordOf(sim,pair)});
  for (const p of sim.pickers) {
    for (const t of p.allocator.totes) for (const b of t.boxes) if (String(b.orderId) === id)
      add({id:b.unit || "BOX-"+b.taskId, sku:b.cell.key, loc:b.cell.loc.id, orderId:id, taskId:b.taskId, batchId:p.batchId, picker:p.id,
        tote:t.baseLabel, pickedAt:b.pickedAt, phantom:Boolean(b.phantom)},"trolley",p.id+" 트롤리");
  }
  for (const q of (pk.ecomQueues.get(id) || pk.b2bQueues.get(id))?.pairs || []) add(q,"shelf","PK"+(q.table+1)+" 선반");
  for (const s of sim.packStations) if (String(s.activeJob?.orderId) === id) for (const q of s.activeJob.pairs || [])
    add(q,"packing",q.table !== null ? "PK"+(q.table+1)+" 선반, "+s.id+" 작업 배정" : s.packer.phase !== "pack" ? s.id+" 작업대로 이동 중" :
      q.verifiedAt === undefined ? s.id+" 검수 전" : s.id+" 상자에 담음");
  for (const c of cartons) for (const q of c.pairs || []) add(q,c.stage,c.place,c);
  for (const h of sim.holds.exceptionHold) if (String(h.orderId) === id) for (const q of h.pairs || []) add(q,"hold","예외 보류");
  return list;
}

/** Where the order goes. The dataset has no customer or address: a dock, a carrier and a truck trip is all there is. */
function destinationOf(sim, so, cartons = cartonsOf(sim,so.id)) {
  const bays = new Map(), planned = sim.line && so.bay === "A" ? "C" : so.bay;
  for (const c of cartons) if (c.stage !== "packed") {
    const bay = c.place[0], key = bay+(c.truck ? "#"+c.truck.trip : "");
    if (!bays.has(key)) bays.set(key,{bay, carrier:carrierAt(sim,bay), trip:c.truck?.trip ?? null, truckId:c.truck?.truckId ?? null, departedAt:c.truck?.departedAt ?? null, cartons:0});
    bays.get(key).cartons++;
  }
  return {channel:channels[so.channel], planned, carrier:carrierAt(sim,planned), actual:[...bays.values()]};
}

const stages = [["trolley","트롤리"],["shelf","포장장 선반"],["packing","포장 중"],["packed","포장됨"],["bay","출고장"],["truck","트럭"],["shipped","출발"],["hold","보류"]];

/** Counts of one order side by side, and the statements that must hold. ok: null = cannot be told yet or not recorded. */
function reconcile(sim, so, cartons, pairs) {
  const n = test => pairs.reduce((k,p)=>k+(test(p) ? 1 : 0),0);
  const detailed = sim.traffic.packLine !== undefined;
  const at = Object.fromEntries(stages.map(([key])=>[key,n(p=>p.stage === key)]));
  const units = cartons.reduce((k,c)=>k+c.units,0), refused = sim.holds.exceptionHold.reduce((k,h)=>k+(h.cartonId && String(h.orderId) === so.id ? h.units : 0),0);
  const counts = {ordered:Math.max(so.expectedLines,so.orderedQty), recorded:so.pickedQty, short:so.shortQty, physical:pairs.length, unrecorded:n(p=>p.record.state === "short"),
    pending:n(p=>p.record.state === "pending"), phantom:n(p=>p.record.state === "phantom"), wrongSku:n(p=>p.record.wrongSku),
    packed:so.packedQty, cartons:cartons.length, units, at};
  const phantomPicked = n(p=>p.record.state === "phantom" && sim.wms.pickTasks.get(p.taskId)?.status === "PICKED");
  const checks = !detailed ? [] : [
    {id:"pick", ok:n(p=>p.record.state === "picked")+phantomPicked === so.pickedQty, text:"전산 피킹 수량과 그 작업으로 집은 실물"},
    {id:"unique", ok:new Set(pairs.map(p=>p.id)).size === pairs.length, text:"같은 상자번호가 두 곳에 없음"},
    {id:"pack", ok:units === so.packedQty && cartons.every(c=>c.units === c.pairs.length), text:"전산 포장 수량과 포장 상자 안의 실물"},
    {id:"ship", ok:so.status !== "SHIPPED" ? null : at.shipped === units && pairs.length === units, text:"출고된 주문의 실물은 모두 출발"}
  ];
  return {counts, checks, refused, detailed};
}

function orderTrace(sim, soId) {
  const so = sim.wms.salesOrders.get(String(soId));
  if (!so) return null;
  const cartons = cartonsOf(sim,so.id), pairs = pairsOf(sim,so.id,cartons);
  return {id:so.id, status:so.status, cartons, pairs, destination:destinationOf(sim,so,cartons), ...reconcile(sim,so,cartons,pairs)};
}

const recordText = {picked:"확정", pending:"확정 전", short:"전산은 부족, 실물 있음", phantom:"빈 위치에서 생긴 모델 상자", none:"작업 기록 없음"};

function destinationText(d) {
  const one = a => "도크 "+a.bay+" · "+a.carrier+(a.trip ? " "+a.truckId+" "+a.trip+"회차" : "")+" "+a.cartons+"상자";
  return d.channel+" · "+(d.actual.length ? d.actual.map(one).join(", ") : "예정 도크 "+d.planned+" · "+d.carrier);
}
function countText({counts:c, detailed}) {
  const recorded = "전산: 주문 "+c.ordered+", 피킹 "+c.recorded+", 부족 "+c.short+", 포장 "+c.packed;
  if (!detailed) return recorded+" · 즉시 인계 방식이라 켤레별 실물 기록 없음";
  return recorded+" · 실물 "+c.physical+"켤레"+(c.physical ? ": "+stages.filter(([k])=>c.at[k]).map(([k,name])=>name+" "+c.at[k]).join(", ") : "");
}
/** One line per thing a person should know: differences with their cause first, then whether the checks hold. */
function noteText({counts:c, checks, refused}) {
  const out = [];
  if (c.unrecorded) out.push("전산에 부족으로 남은 "+c.unrecorded+"켤레가 실제로는 있음(확정 없이 집은 상자)");
  if (c.phantom) out.push("빈 위치에서 생긴 모델 상자 "+c.phantom+"켤레 포함");
  if (c.wrongSku) out.push("지시와 다른 SKU "+c.wrongSku+"켤레");
  if (c.pending) out.push("확정 전 "+c.pending+"켤레");
  if (refused) out.push("포장 확인이 거절된 "+refused+"켤레 보류");
  const bad = checks.filter(k=>k.ok === false);
  if (checks.length) out.push(bad.length ? "수량 불일치: "+bad.map(k=>k.text).join(", ") : "수량 대조 일치");
  return out.join(" · ");
}
module.exports = {containerPlaces, cartonsOf, orderTrace, destinationText, countText, noteText, recordText};
