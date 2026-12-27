#!/usr/bin/env node
"use strict";
// The pilot's tote pickers (src/core/sim/movement/toteGrid.js, setting carrier "tote") on the block floor, where nobody
// blocks anybody (docs/design/layout-study.md section 9) and a pick with company in its aisle costs companySec. Each check
// counts from the outside, with the floor's own geometry and the pickers' positions, not with the grid's counters:
//   A. One picker, two orders, the whole sim: the way it walks against a pencil sum (staging, I/O, the two places, the
//      table, back), and its walking time against distance over speed.
//   B. Six pickers, 0 s: every travel tick moves a full step (speed x factor x 0.25 s) except where it reaches a waypoint,
//      so walking time = distance / speed; picking time = the drawn pick times; nobody waits; the aisle record others
//      read (pickers, queue) is empty on every tick, nobody resequenced; the strict watch with check C (people against
//      people) off by name finds nothing, and with C on finds people overlapping (bodies may overlap by design).
//   C. Six pickers, +2 s: seconds added to picks = this test's own count of picks whose walk began with somebody else in
//      that aisle, x 2.
//   D. Planted errors, each loaded into toteGrid.js in a child process (the file on disk is not changed), each must fail
//      the section written to see it: a step 10 % short (A), other people blocking a step (B), a picker counting itself
//      as company (C).
// Usage: node scripts/test_tote.js (~6 s); --plant=<name> runs one planted error (exit 1 = caught). Exit 1 on a failed check.
const path = require("node:path");
const PLANTS = {
  slow: { sees: "A", from: "reach = this.walkSpeed * (p ? p.walkFactor : 1) * dt;", to: "reach = this.walkSpeed * (p ? p.walkFactor : 1) * dt * 0.9;" },
  "people-block": { sees: "B", from: "const nx = r.x, nz = r.z;",
    to: "if (peers.some((q) => q.id !== id && Math.hypot(q.x - r.x, q.z - r.z) < 0.6 && Math.hypot(q.x - x, q.z - z) >= 0.6)) { r.x = x; r.z = z; r.moved = 0; } const nx = r.x, nz = r.z;" },
  "company-self": { sees: "C", from: "if (o.id !== id && this.aisleCode(o.x, o.z) >= 0", to: "if (this.aisleCode(o.x, o.z) >= 0" },
};
const plantArg = (process.argv.find((a) => a.startsWith("--plant=")) || "").slice(8);
if (plantArg) {
  const plant = PLANTS[plantArg];
  if (!plant) { console.error(`plants: ${Object.keys(PLANTS).join(", ")}`); process.exit(2); }
  const Module = require("node:module"), target = path.join(__dirname, "../src/core/sim/movement/toteGrid.js"), compile = Module.prototype._compile;
  Module.prototype._compile = function (source, filename) {
    if (path.resolve(filename) === target) {
      if (source.split(plant.from).length !== 2) { console.error(`plant target not found exactly once: ${plant.from}`); process.exit(2); }
      source = source.replace(plant.from, plant.to);
    }
    return compile.call(this, source, filename);
  };
}
const { WarehouseSim, FIXED_DT } = require("../src/core/sim");
const { TOTE } = require("../src/core/sim/movement/toteGrid");
const { engineOptions } = require("../src/core/session/scenario");
const { buildBlockLayout } = require("../src/core/sim/blockLayout");
const { planWaveRoute } = require("../src/core/footwear/routing");
const { createMovementWatch } = require("./lib/movementWatch");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };
const only = plantArg ? PLANTS[plantArg].sees : null;
const section = (name, fn) => { if (!only || only === name) fn(); };

function make(pickers, companySec = 0, seed = 11003) {
  const { layout } = buildBlockLayout({ aisles: 4, bays: 6, aisleWidth: 1.2, levels: 4, tables: pickers }, data.refs, demand);
  return new WarehouseSim({ ...layout, refs: data.refs, demand, waves, skus,
    ...engineOptions({ strategy: "RANDOM", pickers, packers: pickers, forklifts: 0, seed, stockSeed: seed, rngMode: "isolated", dispatchPolicy: "shipped", freezePlan: false, fifoBatch: false,
      settings: { stockRule: "enough", lineRule: "visit", carrier: "tote", tripUnits: 4, companySec } }) });
}

// One run, watched tick by tick from the outside.
function run(sim, hours, { watches = [] } = {}) {
  const f = sim.traffic.floor, rows = f.aisles.map((a) => a.z), half = f.aisleWidth / 2, x0 = f.racks[0].x0, x1 = f.racks[0].x1;
  const aisleOf = (x, z) => { if (x < x0 || x > x1) return -1; for (let k = 0; k < rows.length; k++) if (Math.abs(z - rows[k]) <= half) return k; return -1; };
  const n = sim.pickerCount, ps = sim.pickers.slice(0, n);
  const s = { travelTicks: 0, shortTicks: 0, arrivalTicks: 0, walked: 0, pencilSec: 0, transferTicks: 0, drawnSec: 0, picks: 0, added: 0, ownCount: 0, mismatch: 0, recordBusy: 0, resequenced: 0 };
  const company = new Map(); // picker -> its walk to the waypoint it walks to now began with somebody in that aisle
  const before = ps.map((p) => ({ phase: p.phase, step: p.step, walked: p.walkedDistance }));
  for (let t = 0; t < hours * 3600; t += FIXED_DT) {
    // Who is where as the tick starts: a walk that starts on it, to a pick place in aisle k, has company if another stands in k.
    ps.forEach((p, i) => {
      const b = before[i];
      if (p.phase === "travel" && (b.phase !== "travel" || b.step !== p.step || !company.has(p.id))) {
        const wp = p.waypoints && p.waypoints[p.step], k = wp && wp.stopIndex >= 0 ? aisleOf(wp.x, wp.z) : -1;
        company.set(p.id, k >= 0 && ps.some((o) => o !== p && o.phase !== "off_shift" && aisleOf(o.x, o.z) === k));
      }
      b.phase = p.phase; b.step = p.step; b.walked = p.walkedDistance;
    });
    sim.step(FIXED_DT);
    for (const w of watches) w.tick(sim, FIXED_DT);
    ps.forEach((p, i) => {
      const b = before[i];
      if (b.phase === "travel") {
        const d = p.walkedDistance - b.walked, reach = sim.traffic.walkSpeed * p.walkFactor * FIXED_DT;
        s.travelTicks++; s.walked += d; s.pencilSec += d / (sim.traffic.walkSpeed * p.walkFactor);
        if (p.phase !== "travel" || p.step !== b.step) s.arrivalTicks++;
        else if (d < reach - 1e-9) s.shortTicks++;
      }
      if (p.phase === "transfer" && b.phase !== "transfer") { // a pick starts
        const c = p.pickComponents, fresh = c.search > 0, extra = p.pickDuration - c.total;
        s.picks++; s.drawnSec += c.total; s.added += extra;
        const own = fresh && company.get(p.id) ? sim.config.companySec || 0 : 0;
        if (own) s.ownCount++;
        if (Math.abs(own - extra) > 1e-9) s.mismatch++;
      }
      if (p.phase === "transfer") s.transferTicks++;
    });
    for (const a of sim.traffic.aisles.values()) if (a.pickers.size || a.pickerQueue.length) s.recordBusy++;
  }
  s.resequenced = ps.reduce((a, p) => a + (p.resequencedCount || 0), 0);
  return s;
}

const strict = (off) => createMovementWatch({ gridlockSec: 600, silentSec: 3, checkLocks: true, checkForkliftGap: true, checkPlaces: true, off });
const foundOf = (w) => Object.entries(w.found).filter(([, f]) => f.ticks).map(([c, f]) => `${c} ${f.ticks}`);

// ---------- A. one picker, two orders, by pencil ----------
section("A", () => {
  const spec = { aisles: 4, bays: 5, aisleWidth: 1.2, levels: 4, tables: 1 };
  const [ra, rb] = [data.refs[0], data.refs[1]], two = [ra + "|9", rb + "|9"];
  const { layout } = buildBlockLayout(spec, data.refs, {});
  // Product A only in 02-S-05-1 (aisle 2, front bay), B only in 01-N-01-2 (aisle 1, back bay).
  for (const l of layout.locs) l.cells = [];
  layout.locs.find((l) => l.id === "02-S-05-1").cells = [[0, 9]];
  layout.locs.find((l) => l.id === "01-N-01-2").cells = [[1, 9]];
  const w2 = [["1", "2023-01-05T08:00", [0, 1], [["A", 1], ["B", 1]]]];
  const opts = engineOptions({ strategy: "RANDOM", pickers: 1, packers: 1, forklifts: 0, seed: 11001, stockSeed: 11001, rngMode: "isolated", dispatchPolicy: "shipped", freezePlan: false, fifoBatch: false,
    settings: { stockRule: "enough", lineRule: "visit", carrier: "tote", tripUnits: 4, enabled: false } });
  opts.realism.humanVariance = false; // walking speed exactly TOTE.speed
  const sim = new WarehouseSim({ ...layout, refs: data.refs, demand: { [two[0]]: 1, [two[1]]: 1 }, waves: w2, skus: two, ...opts });
  const p = sim.pickers[0], v = TOTE.speed;
  let walked = 0, steps = 0, fast = 0, short = 0, px = p.x, pz = p.z, wps = null;
  for (let t = 0; t < 1800 && !(sim.completedTrips === 1 && p.phase !== "to_staging" && !p.active); t += FIXED_DT) {
    sim.step(FIXED_DT);
    if (!wps && p.waypoints && p.waypoints.length) wps = p.waypoints.map((q) => ({ ...q }));
    const d = Math.hypot(p.x - px, p.z - pz);
    walked += d;
    if (d > 1e-9) { steps++; if (d > v * FIXED_DT + 1e-9) fast++; else if (d < v * FIXED_DT - 1e-6) short++; }
    px = p.x; pz = p.z;
  }
  check(p.walkFactor === 1 && sim.completedTrips === 1 && sim.totalUnloadedBoxes === 2, `one picker: the trip is done, both pairs at the table (walking factor ${p.walkFactor})`);
  // By pencil, 1.2 m aisles. I/O (8.75, 5.5); table 1 centred on it at (13.4, 5.5 + 0.9 = 6.4), its unload place 0.9 m west
  // (12.5, 6.4); the first waiting place 0.5 m into the strip, 1.2 m south of I/O's row (10.5, 6.7); the walkway x 10 + 1.3 = 11.3.
  // Staging to I/O: 0.8 + 1.2 + 2.55 = 4.55.
  // I/O round the two places: along the front to aisle 2 (z 3.3, 2.2), through it to the back (8), along the back to
  // aisle 1 (2.2), through it to the front (8) and back to I/O (4.4) = 24.8.
  const route = planWaveRoute([{ loc: layout.locs.find((l) => l.id === "02-S-05-1"), slot: { x: 6.9 } }, { loc: layout.locs.find((l) => l.id === "01-N-01-2"), slot: { x: 2.1 } }], layout.floor, layout.T, layout.io);
  check(Math.abs(route.totalDistance - 24.8) < 1e-9, `pencil: I/O round the two places ${route.totalDistance.toFixed(2)} m = 24.80 m`);
  // To the table the way picking.js leads it: along I/O's row to 1.6 m short of the unload place, then to it:
  // 2.15 + hypot(1.6, 0.9). Back to staging: 1.2 + 0.3 + 0.8 = 2.3. Packing alone: 10.84 m, the same in every room and with
  // any number of packers (lab/lib/roomCount.js PACKING_LEGS_M).
  const pencil = 4.55 + 24.8 + 2.15 + Math.hypot(1.6, 0.9) + 2.3;
  // Each leg along a cross aisle walks on its lane, 0.5 m beside the line (0.38 m at the back), and steps onto it and off
  // it aiming 0.6 m ahead: hypot(0.5, 0.6) - 0.6 = 0.18 m each way, and the corner cut and overshoot at its ends; at most
  // 0.6 m a leg (four here: the three along the front cross aisle and the one along I/O's row starting on a lane).
  const laneLegs = 1 + wps.filter((q, i) => i && Math.abs(q.x - wps[i - 1].x) < 1e-9 && [0.75, 8.75].includes(q.x) && Math.abs(q.z - wps[i - 1].z) > 1e-9).length;
  check(walked >= pencil - 1e-6 && walked <= pencil + laneLegs * 0.6, `pencil: walked ${walked.toFixed(2)} m against ${pencil.toFixed(2)} m on the lines (+${(walked - pencil).toFixed(2)} m on ${laneLegs} lane legs, at most 0.6 m each)`);
  // Walking time against distance over speed: no tick moves more than v * dt, and every tick it moves is a whole v * dt
  // but at most one for each point it reaches (the last bit of a leg, then the rest of that tick is not walked on).
  const points = wps.length + 4 + 3; // the route, the way to the table (picking.js), the way back to staging
  check(fast === 0 && short <= points && Math.abs(steps * v * FIXED_DT - walked) <= short * v * FIXED_DT + 1e-6,
    `pencil: ${steps} walking ticks at ${v} m/s, ${fast} faster, ${short} short (at most one per point, ${points}); ${(walked / v).toFixed(2)} s = distance / speed, ${(steps * FIXED_DT).toFixed(2)} s of ticks`);
});

// ---------- B. six pickers, 0 s ----------
section("B", () => {
  const sim = make(6, 0), offC = strict(["C"]), withC = strict([]);
  const r = run(sim, 1, { watches: [offC, withC] });
  check(r.shortTicks === 0 && r.travelTicks > 1000,
    `pencil, 6 pickers 0 s: ${r.travelTicks} walking ticks, ${r.shortTicks} short except at a waypoint (${r.arrivalTicks} arrival ticks)`);
  const walkSec = r.travelTicks * FIXED_DT;
  check(walkSec - r.pencilSec >= -1e-6 && walkSec - r.pencilSec <= r.arrivalTicks * FIXED_DT + 1e-6,
    `pencil: walking ${walkSec.toFixed(2)} s = distance / speed ${r.pencilSec.toFixed(2)} s + at most one part tick per arrival (${(walkSec - r.pencilSec).toFixed(2)} s <= ${(r.arrivalTicks * FIXED_DT).toFixed(2)} s)`);
  check(Math.abs(r.transferTicks * FIXED_DT - r.drawnSec) <= r.picks * FIXED_DT + 1e-6 && r.added === 0,
    `pencil: picking ${(r.transferTicks * FIXED_DT).toFixed(1)} s against the drawn pick times ${r.drawnSec.toFixed(1)} s over ${r.picks} picks, nothing added at 0 s`);
  const ts = sim.timeSplit;
  check(ts.wait === 0 && ts.travel > 0, `nobody waits: the time split's wait is ${ts.wait} s against ${ts.travel.toFixed(0)} s walking (it counts waiting for an aisle, a person or a table)`);
  check(r.recordBusy === 0 && r.resequenced === 0, `the aisle record others read is empty on every tick (${r.recordBusy} busy aisle-ticks), nobody resequenced (${r.resequenced})`);
  check(offC.off.join() === "C" && !offC.g1 && !offC.episodes.length && !offC.silentEpisodes.length && !offC.overtakes && !offC.lockViolationTicks && !foundOf(offC).length,
    `strict watch, check C off by name (off: ${offC.off.join(",")}): no gridlock, stall, silent stop, overtake, lock or place finding (${foundOf(offC).join(", ") || "none"})`);
  check(withC.found.C.ticks > 0, `control: the same run with check C on finds people overlapping (${withC.found.C.ticks} ticks): bodies may overlap`);
});

// ---------- C. the charge, counted from positions: six pickers, +2 s ----------
section("C", () => {
  const sim = make(6, 2), r = run(sim, 1);
  check(r.ownCount > 0 && r.mismatch === 0 && Math.abs(r.added - r.ownCount * 2) < 1e-6,
    `charge +2 s: ${r.added.toFixed(1)} s added = ${r.ownCount} picks with company counted here x 2 s (${r.picks} picks, ${(100 * r.ownCount / r.picks).toFixed(0)} % charged; ${r.mismatch} picks differ; grid: ${sim.traffic.charged} charged, ${sim.traffic.chargedSec} s)`);
});

// ---------- D. planted errors ----------
if (!plantArg) {
  const { spawnSync } = require("node:child_process");
  for (const [name, plant] of Object.entries(PLANTS)) {
    const c = spawnSync(process.execPath, [__filename, `--plant=${name}`], { encoding: "utf8" });
    const first = (c.stdout.split("\n").find((l) => l.startsWith("FAIL")) || "").slice(5, 140);
    check(c.status === 1 && Boolean(first), `planted error "${name}" fails section ${plant.sees}: ${c.status === 2 ? "target not found" : first || "survived"}`);
  }
}

const tag = plantArg ? `test_tote --plant=${plantArg}` : "test_tote";
console.log(failed ? `${tag}: ${failed} failed` : `${tag}: all checks passed`);
process.exitCode = failed ? 1 : 0;
