"use strict";
// Where the films of film_3d.js are taken: the run the page plays (the browser profile: line flow, seed 9173), built here
// without a browser, searched tick by tick for the moments the shots need. Prints candidates; the chosen tick of each shot
// is written into SHOTS of film_3d.js by hand, with the checkpoint printed here, which the page must then match.
//
//   node scripts/e2e/film_3d_find.js [pickers] [hours]          candidates of every shot (one process, about a minute)
//   node scripts/e2e/film_3d_find.js --at <pickers> <tick>      the checkpoint at that tick (what film_3d.js asserts)
const {WarehouseSim, buildHeadlessLayout, buildDefaultParams, FIXED_DT} = require("../../src/core/sim");
const {Recording, initialOf, checkpoint} = require("../../src/core/session/recording");
const {profiles} = require("../../src/core/session/scenario");
const {create} = require("../session");
const data = require("../../data/footwear.json");
const {demand, waves, skus} = require("../../data/waves.json");
const cad = require("../../data/cad_layout.json");

const STRATEGY = "RANDOM";
// As Replay.createSim builds it: the browser profile, default parameters for the line flow.
function pageSim(pickers) {
  const b = profiles.browser;
  const sim = new WarehouseSim({...buildHeadlessLayout(data, STRATEGY, cad), refs:data.refs, demand, waves, skus,
    pickerCount:pickers, packStationCount:b.packers, forkliftCount:b.forklifts, realism:buildDefaultParams({packFlow:b.packFlow})});
  return {sim, initial:initialOf(sim, STRATEGY)};
}
// Play pressed at tick 0 (Replay: running, so the recording advances in the foreground), one tick per call.
function runner(pickers) {
  const {initial} = pageSim(pickers);
  const sim = create(initial), rec = new Recording(sim, STRATEGY);
  return {sim, initial, tick:() => rec.advance(sim, FIXED_DT, false)};
}

function candidates(pickers, hours) {
  const {sim, initial, tick} = runner(pickers), T = sim.traffic;
  const out = {wait:[], pick:[], line:[], routes:[]};
  const open = new Map(); // waiter -> episode
  const travel = new Map(); // picker -> ticks walking in the same aisle without stop
  for (let n = 1; n <= hours * 3600 / FIXED_DT; n++) {
    tick();
    const k = sim.tickCount;
    for (const p of sim.pickers) {
      if (!p.active) continue;
      // The wait: outside an aisle another picker holds, until it is in.
      const ws = T.waitState.get(p.id), other = ws && ws.blockedBy && sim.pickers.find((q) => q.id === ws.blockedBy);
      const busy = Boolean(other) && /^(aisle busy|aisle queue|give way at aisle end)/.test(ws.reason) && T.aisleIdAt(p.x, p.z) === null;
      const ep = open.get(p.id);
      if (busy && !ep) open.set(p.id, {waiter:p.id, blocker:ws.blockedBy, reason:ws.reason, from:k, x:p.x, z:p.z, blockerAisle:T.aisleIdAt(other.x, other.z)});
      if (!busy && ep) {
        open.delete(p.id);
        const sec = (k - ep.from) * FIXED_DT;
        const aisle = T.aisleIdAt(p.x, p.z);
        if (sec >= 4 && sec <= 40) out.wait.push({...ep, to:k, sec, enteredAisle:aisle, at:[+ep.x.toFixed(1), +ep.z.toFixed(1)]});
      }
      // One picker: walks along one aisle at least 3 s, then a pick of at most 18 s.
      const aisle = T.aisleIdAt(p.x, p.z);
      if (p.phase === "travel" && aisle !== null && !p.isBlocked) {
        const t0 = travel.get(p.id);
        travel.set(p.id, t0 && t0.aisle === aisle ? t0 : {aisle, from:k});
      } else if (p.phase === "transfer" && p.elapsed <= FIXED_DT) {
        const t0 = travel.get(p.id);
        if (t0 && t0.aisle === aisle && (k - t0.from) * FIXED_DT >= 3 && p.pickDuration <= 18)
          out.pick.push({picker:p.id, walkFrom:t0.from, pickAt:k, pickSec:+p.pickDuration.toFixed(1), aisle, x:+p.x.toFixed(1), z:+p.z.toFixed(1)});
        travel.delete(p.id);
      } else travel.delete(p.id);
    }
    // Several pickers on their routes at once.
    if (k % 40 === 0) {
      const going = sim.pickers.filter((p) => p.active && p.phase !== "to_staging" && p.orderedStops && p.orderedStops.length - p.stopCursor >= 4).length;
      if (going >= Math.min(5, pickers)) out.routes.push({tick:k, going});
      const L = sim.line;
      if (L) {
        const belt = L.belt.items.length, packing = sim.packStations.filter((s) => s.activeJob).length;
        const carrying = L.workers.filter((w) => w.rig && w.rig.load).length;
        const trucks = [sim.outbound.bayB.truck, sim.outbound.bayC.truck].filter((t) => t.load && t.load.containers.length > 0 && t.phase && t.phase !== "away").length;
        if (belt >= 3 && packing >= 3 && carrying >= 1 && trucks >= 1) out.line.push({tick:k, belt, packing, carrying, trucks});
      }
    }
  }
  return {initial, out};
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv[0] === "--at") {
    const pickers = Number(argv[1]), at = Number(argv[2]), {sim, initial, tick} = runner(pickers);
    while (sim.tickCount < at) tick();
    console.log(JSON.stringify({initial, tick:sim.tickCount, checkpoint:checkpoint(sim)}));
  } else {
    const pickers = Number(argv[0] || 6), hours = Number(argv[1] || 2), t0 = process.cpuUsage();
    const {initial, out} = candidates(pickers, hours);
    console.log(JSON.stringify({initial}));
    for (const [k, list] of Object.entries(out)) {
      console.log(`${k}: ${list.length}`);
      for (const c of list.slice(0, 40)) console.log("  " + JSON.stringify(c));
    }
    console.error(`cpu ${((process.cpuUsage(t0).user) / 1e6).toFixed(1)} s`);
  }
}
module.exports = {pageSim, runner, STRATEGY};
