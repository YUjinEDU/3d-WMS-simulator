// @ts-check
"use strict";
const {t} = require("../words");
// Where every pair of an order is, from the tote to the truck, and whether the counts agree. Read from the physical
// lists (tote boxes, shelf, pack job, cartons, holds) joined to the WMS record by task number, never by SKU or time.
const {carrierAt} = require("../sim/subsystems/outbound");
const channels = {ecom:t("ship.ecom"), b2b:t("ship.b2b")};

/** Every container and the cartons in it, each exactly once: {container, stage, place, truck}. truck: departed only. */
function* containerPlaces(sim) {
  const {bayA, bayB, bayC, manifests} = sim.outbound;
  for (const s of sim.packStations) if (s.packer) {
    yield {container:{id:t("ship.shelf", { id: s.id }), cartons:s.outgoing}, stage:"packed", place:sim.line ? t("ship.beforeBelt") : t("ship.carryWait")};
    yield {container:{id:t("ship.cart", { id: s.id }), cartons:s.packer.load}, stage:"packed", place:t("ship.carrying")};
  }
  if (sim.line) yield* linePlaces(sim.line);
  yield {container:bayA.openCage, stage:"bay", place:t("ship.a.fill")};
  for (const c of bayA.readyCages) yield {container:c, stage:"bay", place:t("ship.a.wait")};
  yield {container:bayB.openPallet, stage:"bay", place:t("ship.b.fill")};
  if (bayB.wrapPallet) yield {container:bayB.wrapPallet, stage:"bay", place:t("ship.b.wrap")};
  for (const c of bayB.readyPallets) yield {container:c, stage:"bay", place:t("ship.b.wait")};
  if (bayB.shuttle.load) yield {container:bayB.shuttle.load, stage:"bay", place:t("ship.b.move")};
  yield {container:bayC.lot, stage:"bay", place:t("ship.c.wait")};
  for (const [bay,b] of [["A",bayA],["B",bayB],["C",bayC]]) for (const c of b.truck.load?.containers || []) yield {container:c, stage:"truck", place:t("ship.loaded", { bay })};
  for (const m of manifests) for (const c of m.containers) yield {container:c, stage:"shipped", place:t("ship.left", { bay: m.bay }), truck:m};
}

// Flow "line" (docs/sim/packing-line.md): on the take-away line, in the build area, on the move, in the lane of its door.
// `place` starts with the letter of the door from the build area on, as in the bays of the other flows.
const placeText = {open:t("ship.place.open"), full:t("ship.place.full"), closing:t("ship.place.closing"), film:t("ship.place.film"), ready:t("ship.place.ready")};
function* linePlaces({belt, places, lanes, jack, workers}) {
  yield {container:{id:t("ship.belt"), cartons:belt.items.map(o=>o.carton)}, stage:"packed", place:t("ship.belt.moving")};
  for (const w of workers) {
    if (w.carton) yield {container:{id:w.id, cartons:[w.carton]}, stage:"packed", place:t("ship.stacking")};
    if (w.rig && w.rig !== jack && w.rig.load) yield {container:w.rig.load, stage:"bay", place:t("ship.c.move")};
  }
  if (jack.load) yield {container:jack.load, stage:"bay", place:t("ship.b.move")};
  for (const p of places) if (p.container) yield {container:p.container, stage:"bay", place:(p.kind === "PALLET" ? "B " : "C ")+placeText[p.phase]};
  for (const bay of ["B","C"]) for (const s of lanes[bay]) if (s.container) yield {container:s.container, stage:"bay", place:t("ship.lane.wait", { bay })};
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
    for (const tt of p.allocator.totes) for (const b of tt.boxes) if (String(b.orderId) === id)
      add({id:b.unit || "BOX-"+b.taskId, sku:b.cell.key, loc:b.cell.loc.id, orderId:id, taskId:b.taskId, batchId:p.batchId, picker:p.id,
        tote:tt.baseLabel, pickedAt:b.pickedAt, phantom:Boolean(b.phantom)},"trolley",t("ship.trolley", { id: p.id }));
  }
  for (const q of (pk.ecomQueues.get(id) || pk.b2bQueues.get(id))?.pairs || []) add(q,"shelf",t("ship.pkshelf", { n: q.table+1 }));
  for (const s of sim.packStations) if (String(s.activeJob?.orderId) === id) for (const q of s.activeJob.pairs || [])
    add(q,"packing",q.table !== null ? t("ship.pk.assigned", { n: q.table+1, id: s.id }) : s.packer.phase !== "pack" ? t("ship.pk.walking", { id: s.id }) :
      q.verifiedAt === undefined ? t("ship.pk.unchecked", { id: s.id }) : t("ship.pk.boxed", { id: s.id }));
  for (const c of cartons) for (const q of c.pairs || []) add(q,c.stage,c.place,c);
  for (const h of sim.holds.exceptionHold) if (String(h.orderId) === id) for (const q of h.pairs || []) add(q,"hold",t("ship.hold"));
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

const stages = [["trolley",t("ship.stage.trolley")],["shelf",t("ship.stage.shelf")],["packing",t("ship.stage.packing")],["packed",t("ship.stage.packed")],["bay",t("ship.stage.bay")],["truck",t("ship.stage.truck")],["shipped",t("ship.stage.shipped")],["hold",t("ship.stage.hold")]];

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
    {id:"pick", ok:n(p=>p.record.state === "picked")+phantomPicked === so.pickedQty, text:t("ship.check.pick")},
    {id:"unique", ok:new Set(pairs.map(p=>p.id)).size === pairs.length, text:t("ship.check.unique")},
    {id:"pack", ok:units === so.packedQty && cartons.every(c=>c.units === c.pairs.length), text:t("ship.check.pack")},
    {id:"ship", ok:so.status !== "SHIPPED" ? null : at.shipped === units && pairs.length === units, text:t("ship.check.ship")}
  ];
  return {counts, checks, refused, detailed};
}

function orderTrace(sim, soId) {
  const so = sim.wms.salesOrders.get(String(soId));
  if (!so) return null;
  const cartons = cartonsOf(sim,so.id), pairs = pairsOf(sim,so.id,cartons);
  return {id:so.id, status:so.status, cartons, pairs, destination:destinationOf(sim,so,cartons), ...reconcile(sim,so,cartons,pairs)};
}

const recordText = {picked:t("rv.col.confirmed"), pending:t("ship.rec.pending"), short:t("ship.rec.short"), phantom:t("ship.rec.phantom"), none:t("ship.rec.none")};

function destinationText(d) {
  const one = a => t("ship.dest.one", { bay: a.bay, carrier: a.carrier, trip: a.trip ? t("ship.dest.trip", { truckId: a.truckId, trip: a.trip }) : "", count: a.cartons });
  return d.channel+" · "+(d.actual.length ? d.actual.map(one).join(", ") : t("ship.dest.planned", { planned: d.planned, carrier: d.carrier }));
}
function countText({counts:c, detailed}) {
  const recorded = t("ship.count.head", { ordered: c.ordered, recorded: c.recorded, short: c.short, packed: c.packed });
  if (!detailed) return t("ship.count.direct", { recorded });
  return t("ship.count.real", { recorded, physical: c.physical, stages: c.physical ? ": "+stages.filter(([k])=>c.at[k]).map(([k,name])=>name+" "+c.at[k]).join(", ") : "" });
}
/** One line per thing a person should know: differences with their cause first, then whether the checks hold. */
function noteText({counts:c, checks, refused}) {
  const out = [];
  if (c.unrecorded) out.push(t("ship.note.unrecorded", { count: c.unrecorded }));
  if (c.phantom) out.push(t("ship.note.phantom", { count: c.phantom }));
  if (c.wrongSku) out.push(t("ship.note.wrongSku", { count: c.wrongSku }));
  if (c.pending) out.push(t("ship.note.pending", { count: c.pending }));
  if (refused) out.push(t("ship.note.refused", { count: refused }));
  const bad = checks.filter(k=>k.ok === false);
  if (checks.length) out.push(bad.length ? t("ship.note.mismatch", { list: bad.map(k=>k.text).join(", ") }) : t("ship.note.match"));
  return out.join(" · ");
}
module.exports = {containerPlaces, cartonsOf, orderTrace, destinationText, countText, noteText, recordText};
