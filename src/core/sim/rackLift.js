"use strict";
// Optional case-at-a-time model. Height is the fork top, in metres. Keep the
// traffic reservation during both shelf visits, including the empty descent.
const { change } = require("../footwear/inventory");
const { aislesAt } = require("./movement/forkliftTraffic");
const TRAVEL = .25;
const clamp = t => Math.min(1,Math.max(0,t));
const smooth = t => { const s=clamp(t); return s*s*(3-2*s); };

function startVisit(sim, fl, pickup, dt = 0.25) {
  // A 3.05 m truck cannot point across a 1.47 m aisle. Side transfer, aligned with the aisle in whichever direction it
  // approached. At a bay that bridges the corridor it stands in the corridor as it came, facing the bay.
  const heading = !sim.traffic.classify(fl.x,fl.z).aisleId ? fl.heading : Math.cos(fl.heading) < 0 ? Math.PI : 0;
  for (const aid of aislesAt(sim.traffic, fl.x, fl.z, -heading)) {
    if (fl.lockedAisles.has(aid)) continue;
    const res = sim.traffic.requestForkliftAisle(fl.id, aid, fl.x, fl.z, dt);
    if (res.allowed) { fl.lockedAisles.add(aid); continue; }
    fl.waitingAisle = aid;
    fl.isBlocked = true;
    fl.blockedReason = res.reason || `waiting for aisle ${aid}`;
    return false;
  }
  const {source,target} = fl.tasks[0];
  const loc = (pickup ? source : target).loc;
  const height = Math.max(TRAVEL,loc.base || TRAVEL);
  const fraction = (height-TRAVEL)/4.2;
  const up = Math.max(.5,sim.config.forkliftLiftTime*fraction);
  const down = Math.max(.5,sim.config.forkliftLowerTime*fraction);
  // Half of the original 5.5 s handling allowance at each face, plus actual lifting.
  fl.rackVisit = {pickup, height, up, down, transfer:2.75, locId:loc.id, level:loc.level, moved:false};
  fl.phase="lift";
  fl.elapsed=0;
  fl.liftY=TRAVEL;
  fl.duration=up+down+fl.rackVisit.transfer;
  fl.targetLiftY=height;
  sim.turnForklift(fl,heading);
  return true;
}

function handoff(sim,fl,pickup) {
  const {source,target,key} = fl.tasks[0];
  if (source.key!==key || target.key!==key) throw Error("Replenishment SKU mismatch");
  const occupied = sim.incomingReserved.get(target) || 0;
  if (pickup) {
    const pairs = Math.min(6,source.qty,target.max-target.qty-occupied);
    if (pairs<=0) return;
    change(sim.trueInventory,source,-pairs);
    sim.wms.adjustSystemQty(source,-pairs);
    sim.incomingReserved.set(target,occupied+pairs);
    fl.rackCargo = {pairs,key,since:sim.simTime};
    fl.rackVisit.pairs=pairs;
    fl.carrying="case";
    sim.callbacks.onStockSync?.(source.loc);
  } else {
    if (!fl.rackCargo) return;
    const {pairs} = fl.rackCargo;
    if (occupied<pairs || pairs+target.qty>target.max) throw Error("Reserved replenishment capacity lost");
    change(sim.trueInventory,target,pairs);
    sim.incomingReserved.set(target,occupied-pairs);
    sim.wms.cmdReplenishTransfer(fl,{source,targetDeltas:[{target,pairs}],simTime:sim.simTime,sourceDebited:true});
    const kpi=sim.trueInventory.kpi;
    kpi.replenishments++;
    kpi.replenishedPairs+=pairs;
    kpi.forkliftTrips++;
    fl.rackCargo=null;
    fl.carrying=null;
    sim.callbacks.onStockSync?.(target.loc);
  }
  const visit=fl.rackVisit;
  sim.bus.logEvent({simTime:sim.simTime,type:pickup?"replenishment.collected":"replenishment.delivered",
    layer:"physical",entityType:"vehicle",entityId:fl.id,actorId:fl.id,
    detail:fl.id+" · "+visit.locId+" · "+key+" · "+visit.pairs+"켤레"});
}

function visitPose(r,elapsed) {
  const t=(elapsed-r.up)/r.transfer;
  const height=TRAVEL+(r.height-TRAVEL)*(smooth(elapsed/r.up)-smooth((elapsed-r.up-r.transfer)/r.down));
  return {height,reach:r.moved && t<.5 ? 1 : smooth(t*2)-smooth(t*2-1),t};
}

function stepVisit(sim,fl) {
  const r=fl.rackVisit;
  const {height,t}=visitPose(r,fl.elapsed);
  fl.liftY=height;
  if (!r.moved && t>=.5) {
    r.moved=true;
    r.pairs=fl.rackCargo?.pairs;
    handoff(sim,fl,r.pickup);
  }
  return fl.elapsed>=fl.duration;
}
module.exports = {startVisit,stepVisit,visitPose};
