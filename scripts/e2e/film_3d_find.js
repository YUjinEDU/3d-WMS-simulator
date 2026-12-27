"use strict";
// Where the films of film_3d.js are taken: the run the page plays (the browser profile: line flow, seed 9173), built here
// without a browser, searched tick by tick for the moments the shots need. Prints candidates; the chosen tick of each shot
// is written into SHOTS of film_3d.js by hand, with the checkpoint printed here, which the page must then match.
//
//   node scripts/e2e/film_3d_find.js [pickers] [hours]          candidates of every shot (one process, about a minute)
//   node scripts/e2e/film_3d_find.js --at <pickers> <tick>      the checkpoint at that tick (what film_3d.js asserts)
//   node scripts/e2e/film_3d_find.js --frame <shot> [every]     a shot of film_3d.js without a browser: the run to its tick,
//                                                                its camera, where the people stand in the picture (px)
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
  const out = {wait:[], pick:[], line:[], routes:[], lift:[]};
  const lifting = new Set(); // forklifts in a lift at the rack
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
    // A reach truck refilling a shelf: the moment it starts to lift at the rack (service replenish).
    for (const fl of sim.forklifts) {
      const up = fl.phase === "lift" && fl.service === "replenish";
      if (up && !lifting.has(fl.id)) out.lift.push({forklift:fl.id, tick:k, x:+fl.x.toFixed(1), z:+fl.z.toFixed(1), aisle:T.aisleIdAt(fl.x, fl.z), sec:+(fl.duration || 0).toFixed(1), y:+(fl.targetLiftY || 0).toFixed(2)});
      if (up) lifting.add(fl.id); else lifting.delete(fl.id);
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

// The camera of a shot over the same run, in three.js without drawing: head and feet of every subject on the screen.
function frame(name, every) {
  const {SHOTS, RUN, FPS, filmLib} = require("./film_3d");
  const {PerspectiveCamera, Vector3} = require("three");
  const shot = SHOTS.find((s) => s.name === name);
  if (!shot) throw Error("no shot " + name);
  const {sim, tick} = runner(RUN.pickers);
  while (sim.tickCount < shot.tick) tick();
  const at = (id) => sim.pickers.find((p) => p.id === id) || (sim.line && sim.line.workers.find((d) => d.id === id)) || sim.forklifts.find((d) => d.id === id) || null;
  const w = {building:{bounds:sim.bounds}, sim}, S = {lib:filmLib(at), shot}, fps = shot.fps || FPS, n = Math.round(shot.sec * fps);
  const [W, H] = shot.size, cam = new PerspectiveCamera(50, W / H, 0.05, 900);
  // What switches on when the camera comes below the eaves (building.js): lamps at 8.2 m, sprinkler mains at 8.75 m.
  const B = sim.bounds, rx = sim.locs.reduce((m, l) => [Math.min(m[0], l.sx - l.sw / 2), Math.max(m[1], l.sx + l.sw / 2), Math.max(m[2], l.sz)], [Infinity, -Infinity, -Infinity]);
  const ceiling = [];
  for (const z of sim.traffic.aisleZs) for (let x = rx[0] + 2; x < rx[1]; x += 6) ceiling.push([x, 8.2, z]);
  for (let x = rx[1] + 4; x < B.east - 2; x += 6) for (let z = B.north + 4; z < B.south - 2; z += 7) ceiling.push([x, 8.2, z]);
  for (let z = B.north + 1.9; z < B.south; z += 7.6) for (let x = B.west; x < B.east; x += 1) ceiling.push([x, 8.75, z]);
  // The board over the build area and its two rods to the roof (line.js makeBuildArea, wall 10 m): thin, so the colliders
  // of the floor do not have them, and close to the camera they cross the picture as bars.
  const hang = [];
  if (sim.line) {
    const P = sim.line.places, colX = P[0].x, cz = P.filter((p) => p.kind === "CAGE")[0].z, pz = P.filter((p) => p.kind === "PALLET")[1].z;
    const boardZ = (cz + pz) / 2;
    for (const dz of [-0.8, 0.8]) hang.push({name: "rod", x: colX, z: boardZ + dz, y0: 3.86, y1: 9.4});
    for (let dz = -1; dz <= 1; dz += 0.25) hang.push({name: "board", x: colX, z: boardZ + dz, y0: 3.14, y1: 3.86});
  }
  let acc = 0, wasY = Infinity;
  for (let i = 0; i < n; i++) {
    S.lib.dt = 1 / fps;
    const c = shot.camera({i, n, u:n > 1 ? i / (n - 1) : 0, sec:i / fps}, w, S);
    if (i % every === 0 || i === n - 1 || (c.pos && wasY >= 9.8 && c.pos[1] < 9.8)) {
      const row = [`${i} t${sim.tickCount}`];
      if (c.pos) {
        cam.fov = c.fov || 50; cam.updateProjectionMatrix();
        cam.position.set(...c.pos); cam.lookAt(new Vector3(...c.target)); cam.updateMatrixWorld();
        row.push(`cam ${c.pos.map((v) => v.toFixed(1))}`);
        if (wasY >= 9.8 && c.pos[1] < 9.8) {
          const seen = ceiling.filter(([x, y, z]) => { const v = new Vector3(x, y, z).project(cam); return v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1; });
          row.push(`BELOW EAVES at frame ${i}: ${seen.length} lamp/pipe points in view`);
        }
        // The interior columns (building.js: x = racks' east end + 6, in line with the racks), when in the picture.
        // And those of the east wall (x 41.75; none at the doors), 10 m high.
        for (const [x, z] of [[29.4, -17.29], [29.4, -8.3], [29.4, 14.23], [29.4, 20.22], [41.75, -1.3], [41.75, 6.3], [41.75, 13.9], [41.75, 21.5]]) {
          const v = new Vector3(x, Math.min(9.5, c.pos[1]), z), d = Math.hypot(c.pos[0] - x, c.pos[1] - Math.min(10, c.pos[1]), c.pos[2] - z), q = v.clone().project(cam);
          if (d < 6 && q.z < 1 && Math.abs(q.x) < 1.2) row.push(`COLUMN ${x},${z} ${d.toFixed(1)} m at x${q.x.toFixed(2)}`);
        }
        let near = null; // the nearest point of the board or a rod that is in the picture
        for (const h of hang) for (let yy = h.y0; yy <= h.y1 + 1e-9; yy += 0.2) {
          const d = Math.hypot(c.pos[0] - h.x, c.pos[1] - yy, c.pos[2] - h.z), q = new Vector3(h.x, yy, h.z).project(cam);
          if (d < 5 && q.z < 1 && Math.abs(q.x) < 1 && Math.abs(q.y) < 1 && (!near || d < near.d)) near = {d, h};
        }
        if (near) row.push(`SIGN ${near.h.name} ${near.h.x.toFixed(1)},${near.h.z.toFixed(1)} ${near.d.toFixed(1)} m`);
        for (const id of shot.subjects(w, S)) {
          const a = at(id);
          if (!a) continue;
          const px = (y) => { const v = new Vector3(a.x, y, a.z).project(cam); return [Math.round((v.x + 1) * W / 2), Math.round((1 - v.y) * H / 2), v.z < 1]; };
          const [hx, hy] = px(1.8), [fx, fy] = px(0), cut = !(hx >= 0 && hx <= W && hy >= 0 && fy <= H && fx >= 0 && fx <= W);
          const ws = sim.traffic.waitState.get(id);
          row.push(`${id} ${a.phase || ""} head ${hx},${hy} feet ${fx},${fy} h${fy - hy}px${cut ? " CUT" : ""}${ws && ws.reason ? " (" + ws.reason + ")" : ""}`);
        }
      }
      console.log(row.join(" | "));
    }
    if (c.pos) wasY = c.pos[1];
    for (acc += shot.speed / fps; acc >= FIXED_DT - 1e-9; acc -= FIXED_DT) tick();
  }
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv[0] === "--frame") frame(argv[1], Number(argv[2] || 10));
  else if (argv[0] === "--at") {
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
module.exports = {pageSim, runner, STRATEGY, frame};
