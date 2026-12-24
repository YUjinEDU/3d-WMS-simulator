"use strict";
// A role view may depend only on what that role could know. Change everything it must not know: the text must not move.
const assert = require("node:assert/strict");
const {create} = require("./session");
const {FIXED_DT} = require("../src/core/sim");
const {roleView} = require("../src/core/session/roleView");
const {stateDigest} = require("./research/sim_clone");

const sim = create({strategy:"RANDOM",pickers:6,packers:4,forklifts:2,seed:9173,stockSeed:9173,rngMode:"isolated",
  dispatchPolicy:"shipped",freezePlan:false,fifoBatch:false,settings:{}});
for (let i = 0; i < 4500/FIXED_DT; i++) sim.step(FIXED_DT);
const digest = stateDigest(sim).all;
const views = () => JSON.stringify([roleView(sim,"operator"),roleView(sim,"supervisor"),...sim.pickers.slice(0,6).map(p=>roleView(sim,"picker",p.id))]);
const before = views();
assert.equal(stateDigest(sim).all,digest,"looking changes nothing");
assert.ok(before.length > 10000);
assert.doesNotMatch(before,/undefined|NaN|\[object/);
assert.throws(()=>roleView(sim,"researcher"));
assert.throws(()=>roleView(sim,"picker","P99"));

const mine = roleView(sim,"picker","P1").tables.find(t=>t.id === "list").rows.map(r=>r.task);
for (const id of mine) assert.equal(sim.wms.pickBatches.get(sim.wms.pickTasks.get(id).batchId).actorId,"P1");
const counted = [...sim.wms.cycleCounts.values()].find(c=>c.completedAt == null);

// Hidden state: physical stock, unnoticed mis-picks, unrecorded moves, positions, engine waits, engine KPI and physical events.
for (const cells of sim.trueInventory.locations.values()) for (const c of cells) c.qty += 7;
for (const o of sim.wms.salesOrders.values()) o.misPicked = !o.misPicked;
for (const k of Object.keys(sim.trueInventory.kpi)) sim.trueInventory.kpi[k] += 1000;
for (const a of [...sim.pickers,...sim.forklifts]) { a.x += 5; a.z -= 5; }
for (const w of sim.traffic.waitState.values()) { w.blockedBy = "HIDDEN"; w.reason = "HIDDEN"; }
for (const w of sim.activeWaves.values()) w.pickedLines += 50;
sim.wms.metrics.unrecordedMoves += 99;
sim.holds.exceptionHold.push({units:9,skuKey:"HIDDEN",reason:"moved without a record",since:1});
for (const e of sim.bus.events) { e.detail = "HIDDEN"; if (e.layer === "physical") e.actorId = "HIDDEN"; }
for (const l of sim.wms.verbalPending) l.skuKey = "HIDDEN";
if (counted) counted.countedQty = 99;
assert.equal(views(),before,"a role view changed with something the role cannot know");

// And it does follow what the role can know.
const cell = [...sim.trueInventory.locations.values()].find(c=>c.length)[0];
sim.wms.setSystemQty(cell,sim.wms.getSystemQty(cell)+1);
assert.notEqual(JSON.stringify(roleView(sim,"operator")),JSON.stringify(JSON.parse(before)[0]));
console.log("Role views: allow-listed, read-only and unmoved by hidden state",{bytes:before.length});
