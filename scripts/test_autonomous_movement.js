"use strict";
// The autonomous move rule (src/core/sim/movement/autonomy.js, docs/sim/autonomous-movement-ko.md).
//   node scripts/test_autonomous_movement.js            constructed scenes, then short whole runs, about 40 s
//   node scripts/test_autonomous_movement.js --scenes   the scenes only
// Scenes: scripts/lib/scene.js.
const assert = require("node:assert/strict");
const {create, reproduce} = require("./session");
const {Recording} = require("../src/core/session/recording");
const {FIXED_DT, unitLedger} = require("../src/core/sim");
const {styleOf, PLAIN} = require("../src/core/sim/movement/styles");
const {createMovementWatch} = require("./lib/movementWatch");
const {Scene, start, depth} = require("./lib/scene");
const {cloneSim, stateDigest} = require("./research/sim_clone");
const {moveView, moveCounts, moveLine} = require("../src/core/session/moveText");
const {waitLabel} = require("../src/core/session/labels");
const version = require("./model_version");

// --- Constructed scenes ------------------------------------------------------------------------------------------------
const scenes = {
  "widths come from the racks, unknown is narrow"() {
    const {aisles} = new Scene("autonomous").grid.nav;
    assert.deepEqual([...aisles.values()].filter(a=>a.lanes).map(a=>a.id),["L:9"]);
    assert.deepEqual(["L:8","L:0","L:16"].map(id=>aisles.get(id).why),["narrow","unknown","unknown"]);
    assert.ok(aisles.get("L:9").width > 2.9 && aisles.get("L:8").width < 1.5);
  },
  "L:9: walks past a picker at work, on both racks"() {
    for (const rack of [1,-1]) {
      const s = new Scene("autonomous"), w = s.worker(1,"L:9",-12,rack), p = s.send(2,"L:9",{from:"CC",to:"LC"});
      s.until(()=>s.through(p),90,"passing");
      assert.ok(s.working(w));
      const {standing} = s.passes, {past} = s.grid.nav.stats;
      assert.equal(past,1);
      // Westbound keeps to the north lane. Only a worker standing in that lane has to be walked round.
      assert.deepEqual(standing,rack < 0 ? {tried:1,done:1,stopped:0} : {tried:0,done:0,stopped:0});
    }
  },
  "L:8 and the original rule: stays behind"() {
    for (const [rule,aisle] of [["autonomous","L:8"],["original","L:9"]]) {
      const s = new Scene(rule), w = s.worker(1,aisle,-12,-1), p = s.send(2,aisle,{from:"CC",to:"LC",x:-20});
      s.wait(90,()=>assert.ok(p.x > w.x,"passed in "+aisle));
      if (s.grid.nav) assert.equal(s.passes.standing.tried+s.grid.nav.stats.past,0);
      s.leave(w);
      s.until(()=>s.working(p),120,"its own pick once the way is free");
    }
  },
  "somebody comes the other way: waits, then passes"() {
    const s = new Scene("autonomous"), w = s.worker(1,"L:9",-12,-1);
    const p = s.send(2,"L:9",{from:"CC",to:"LC"}), q = s.send(3,"L:9",{from:"LC",to:"CC",gap:1.5});
    let early = false;
    s.until(()=>{ early ||= p.x < w.x && q.x < w.x; return s.through(p) && s.through(q); },150,"both through");
    assert.equal(early,false,"passed in front of the oncoming picker");
    assert.deepEqual(s.passes.standing,{tried:1,done:1,stopped:0});
  },
  "both lanes taken: does not start, passes once one is free"() {
    const s = new Scene("autonomous"), w = s.worker(1,"L:9",-14,-1), v = s.worker(3,"L:9",-13,1,"LC"), p = s.send(2,"L:9",{from:"CC",to:"LC"});
    s.wait(60,()=>assert.ok(p.x > -13,"squeezed through"));
    assert.equal(s.passes.standing.tried,0);
    assert.match(p.blockedReason,/^two-lane aisle: /);
    assert.match(waitLabel(p.blockedReason),/^[가-힣 ]+ \(P\d\)$/);
    assert.match(moveView(s.sim,p.id).options.find(o=>o.why)?.why,/^[가-힣 ]+ \(P\d\)$/);
    s.leave(v);
    s.until(()=>s.through(p),120,"passing");
    assert.ok(s.working(w));
  },
  "the picker being passed leaves in the middle of it"() {
    for (const at of [3,2,1,0,-1]) {
      const s = new Scene("autonomous"), w = s.worker(1,"L:9",-12,-1), p = s.send(2,"L:9",{from:"CC",to:"LC"});
      s.until(()=>s.passes.standing.tried && p.x < w.x+at,90,"half way");
      s.leave(w);
      s.until(()=>s.through(p) && s.through(w),120,"both through");
      const {tried,done,stopped} = s.passes.standing;
      assert.deepEqual([tried,done+stopped],[1,1]);
    }
  },
  "decides on what can be seen, not on when a pick ends"() {
    const seen = [40,1e6].map(left=>{
      const s = new Scene("autonomous"), w = s.worker(1,"L:9",-12,-1), p = s.send(2,"L:9",{from:"CC",to:"LC"}), way = [];
      w.pickDuration = w.elapsed+left;
      for (let i = 0; i < 39/FIXED_DT; i++) { s.tick(); way.push([p.x,p.z]); }
      return way;
    });
    assert.deepEqual(seen[0],seen[1]);
  },
  "overtakes a slower picker once, without swinging back and forth"() {
    const s = new Scene("autonomous"), q = s.send(1,"L:9",{from:"CC",to:"LC",speed:.45});
    s.until(()=>q.x < -3,60,"the slow one ahead");
    const p = s.send(2,"L:9",{from:"CC",to:"LC",speed:1.15}), {mid} = s.grid.nav.aisles.get("L:9");
    let side = 0, changes = 0;
    s.until(()=>{
      if (p.x < -1.5 && p.x > -20 && Math.abs(p.z-mid) > .4) { const now = Math.sign(p.z-mid); if (side && now !== side) changes++; side = now; }
      return s.through(p);
    },90,"overtaking");
    assert.ok(!s.through(q));
    assert.deepEqual(s.passes.walking,{tried:1,done:1,stopped:0});
    assert.ok(changes <= 2,"changed lanes "+changes+" times");
  },
  "two pickers meet and keep right"() {
    const s = new Scene("autonomous"), p = s.send(1,"L:9",{from:"CC",to:"LC"}), q = s.send(2,"L:9",{from:"LC",to:"CC"}), {mid} = s.grid.nav.aisles.get("L:9");
    s.until(()=>q.x >= p.x,60,"meeting");
    assert.ok(p.z < mid && q.z > mid);
    s.until(()=>s.through(p) && s.through(q),60,"both through");
    assert.equal(s.grid.nav.stats.met,1);
  },
  "a waiting forklift: nobody else goes in, it gets the aisle when the last one is out"() {
    const s = new Scene("autonomous"), w = s.worker(1,"L:9",-12,-1), ask = ()=>s.grid.requestForkliftAisle("FLX","L:9",s.grid.lcX,s.z("L:9")-6,FIXED_DT).allowed;
    assert.equal(ask(),false);
    const p = s.send(2,"L:9",{from:"CC",to:"LC"});
    s.wait(40,()=>{ assert.equal(ask(),false); assert.notEqual(s.grid.aisleIdAt(p.x,p.z),"L:9"); });
    s.leave(w);
    s.until(()=>ask(),90,"the forklift's turn");
    assert.ok(s.through(w));
    s.wait(20,()=>assert.notEqual(s.grid.aisleIdAt(p.x,p.z),"L:9"));
    s.grid.releaseForkliftAisle("FLX","L:9");
    s.until(()=>s.through(p),120,"the picker's turn");
  },
  "a closed aisle: who is in comes out, nobody goes in until it opens"() {
    const s = new Scene("autonomous"), w = s.worker(1,"L:9",-12,-1);
    // Asked for on the grid: the disruption form does not offer L:9, the way to packing.
    s.grid.closed = new Set(["L:9"]);
    const p = s.send(2,"L:9",{from:"CC",to:"LC"});
    s.wait(30,()=>assert.notEqual(s.grid.aisleIdAt(p.x,p.z),"L:9"));
    assert.equal(p.blockedReason,"aisle closed");
    s.leave(w);
    s.until(()=>s.through(w),60,"leaving a closed aisle");
    s.wait(20,()=>assert.notEqual(s.grid.aisleIdAt(p.x,p.z),"L:9"));
    s.grid.closed = undefined;
    s.until(()=>s.through(p),180,"the way after it opens");
  }
};

// --- Whole runs ----------------------------------------------------------------------------------------------------------
function run(initial, minutes) {
  const sim = create(initial), tape = new Recording(sim,initial.strategy), name = JSON.stringify(initial);
  const watch = createMovementWatch({gridlockSec:600,silentSec:30,checkLocks:true,checkForkliftGap:true}), {nav} = sim.traffic;
  for (const p of sim.pickers) p.tripLog = {picks:[]};
  let touching = 0; // ticks
  for (let i = 0; i < minutes*240; i++) {
    tape.advance(sim,FIXED_DT,false);
    watch.tick(sim,FIXED_DT);
    assert.deepEqual(nav.conflicts(),[],name);
    const inside = sim.pickers.filter(p=>p.active && ["travel","transfer"].includes(p.phase) && sim.traffic.aisleIdAt(p.x,p.z));
    for (const [k,p] of inside.entries()) for (const q of inside.slice(k+1)) {
      if (depth(sim,p,q) <= 1e-3) continue;
      // Two that came out of L:k and R:k nose to nose, once the other has stood for this one for 4 s (routeStep.js
      // MUTUAL_HOLD_S): touching, briefly.
      const stood = [[p,q],[q,p]].some(([a,b])=>{ const w = sim.traffic.waitState.get(a.id); return w && w.blockedBy === b.id && w.blockedFor > 4; });
      const mouths = [p,q].map(a=>sim.traffic.aisleIdAt(a.x,a.z)), across = mouths[0] !== mouths[1] && mouths[0].slice(2) === mouths[1].slice(2);
      assert.ok(across && stood && ++touching <= 1/FIXED_DT,p.id+" "+q.id+" overlap at "+sim.simTime+" "+name);
    }
    if (i%400 === 0) assert.equal(unitLedger(sim,{ages:false}).closure,0,name);
  }
  assert.ok(!watch.g1,"gridlock: "+name);
  assert.deepEqual([...watch.episodes,...watch.forkliftEpisodes].filter(e=>e.end === null).map(e=>[e.agent,Math.round(e.at),e.reason]),[],"stuck: "+name);
  assert.deepEqual([watch.lockViolationTicks,watch.gapViolationTicks,watch.overtakes,watch.silentEpisodes.length],[0,0,0,0],name);
  return {sim, file:JSON.parse(JSON.stringify(tape.file(sim,version))), nav, stats:nav.stats};
}

const only = process.argv.includes("--scenes");
for (const [name,scene] of Object.entries(scenes)) { try { scene(); } catch (e) { if (!process.env.ALL) throw e; console.log("FAIL",name,e.message.slice(0,700)); continue; } console.log("ok",name); }
if (!only) {
  const cases = [["DEDICATED",8,11018,"direct"],["RANDOM",8,9173,"handled"],["HYBRID",6,11007,"direct"],
    // Seed 5: one turning out of R:9 and one walking up behind it held for each other, and every picker queued behind them.
    ["RANDOM",8,5,"handled",{scanRule:"physical",liftRule:"two-stop"}],
    // Seed 29: two left L:3 and R:3 at the same moment and stood nose to nose in the corridor.
    ["DEDICATED",6,29,"handled",{scanRule:"physical",liftRule:"two-stop",moveRule:"autonomous"}]];
  const total = {standing:0,walking:0,past:0,met:0};
  for (const [strategy,pickers,seed,packFlow,more] of cases) {
    const {sim,file,stats,nav} = run(start(seed === 9173 || more ? "autonomous-styles" : "autonomous",{strategy,pickers,seed,stockSeed:seed},{packFlow,...more}),60);
    assert.ok(sim.trueInventory.kpi.picked > 100);
    for (const c of [stats.passes.standing,stats.passes.walking,stats.corridor]) assert.ok(c.tried-c.done-c.stopped >= 0 && c.tried-c.done-c.stopped <= pickers);
    for (const t of nav.tallies.values()) assert.ok(moveCounts(t).rows.length === 3 && !/undefined|NaN/.test(JSON.stringify(moveCounts(t))+moveLine(stats)));
    total.standing += stats.passes.standing.done; total.walking += stats.passes.walking.done; total.past += stats.past; total.met += stats.met;
    if (strategy === "DEDICATED" && !more) {
      assert.equal(reproduce(file).matched,true);
      const {copy} = cloneSim(sim);
      for (let i = 0; i < 400; i++) { sim.step(FIXED_DT); copy.step(FIXED_DT); }
      assert.equal(stateDigest(copy).all,stateDigest(sim).all);
    }
  }
  // Two who meet and pass are rarer (about every other hour one pair); the scene above has them.
  assert.ok(total.past > 0,"nothing happened: "+JSON.stringify(total));
  console.log("whole runs",JSON.stringify(total));
}

// Styles: same person, same style; no draw of the work moves.
assert.deepEqual(styleOf(5,"P1"),styleOf(5,"P1"));
assert.notDeepEqual(styleOf(5,"P1"),styleOf(5,"P2"));
{
  const plain = create(start("autonomous")), styled = create(start("autonomous-styles"));
  assert.deepEqual(plain.traffic.nav.style("P1"),PLAIN);
  assert.deepEqual(styled.traffic.nav.style("P1"),styleOf(21,"P1"));
  assert.deepEqual(plain.streams.counts(),styled.streams.counts());
  const draw = s=>s.streams.event("pick.time","P1","x")();
  assert.equal(draw(plain),draw(styled));
  assert.equal(create(start("original")).traffic.nav,undefined);
}
// Fixed for the run.
{
  const initial = start("autonomous"), sim = create(initial);
  assert.throws(()=>new Recording(sim,"DEDICATED").issue(sim,"settings",{moveRule:"original"}),/바꿀 수 없습니다/);
  assert.throws(()=>create(start("fast")));
}
console.log("Autonomous movement passed");
