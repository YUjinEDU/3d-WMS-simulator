#!/usr/bin/env node
"use strict";
// The pilot's tote pickers (src/core/sim/movement/toteGrid.js, setting carrier "tote") on the block floor.
//   1. Scripted people on the grid alone, each situation run until everybody is done: every pick made and everybody out
//      of the aisle within a bound worked out from distance over speed and pick times (as if they went one after the
//      other), never two bodies closer than the watch allows, never two standing face to face in an aisle. Situations:
//      a third arrival at a busy aisle, two meeting head on (one from each end), two who follow one way through, a
//      picker rerouted while it waits (its place in the queue goes to the next) and one rerouted with leave not used, two
//      who meet in the 1.5 m back cross aisle.
//   2. The negative control: the head-on meeting with the exit rule switched off (admission "mouth") must end face to
//      face and not complete; the checks of 1 must see it.
//   3. One picker, two orders, the whole sim: the way it walks against a pencil sum (staging, I/O, the two places, the
//      table, back), and its walking time against distance over speed.
// The checks read positions only: the detectors here do not use the grid's state. Usage: node scripts/test_tote.js (~20 s)
const assert = require("node:assert/strict");
const { buildBlockLayout } = require("../src/core/sim/blockLayout");
const { ToteGrid, TOTE } = require("../src/core/sim/movement/toteGrid");
const { WarehouseSim, FIXED_DT } = require("../src/core/sim");
const { engineOptions } = require("../src/core/session/scenario");
const { planWaveRoute } = require("../src/core/footwear/routing");
const data = require("../data/footwear.json");

let checks = 0;
const ok = (name) => { checks++; console.log("ok  " + name); };
const DT = 0.25, BODY = 0.28; // the watch's body radius (scripts/lib/movementWatch.js), not the grid's
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(3)}, expected ${b.toFixed(3)} (±${tol})`);

// ---------- 1. scripted people ----------
// 4 aisles of 5 bays, 1.5 m: racks x 1.5-7.5, aisle lines z 1.25, 3.75, 6.25, 8.75; back cross aisle line x 0.75, front 8.75.
const P = (x, z, stop) => ({ x, z, stopIndex: stop === undefined ? -1 : stop });
const RACK_X0 = 1.5, RACK_X1 = 7.5, ROWS = [1.25, 3.75, 6.25, 8.75];
function scene(people, { admission = "exit-safe", aisles = 4, bays = 5, width = 1.5, reroute } = {}) {
  const { layout } = buildBlockLayout({ aisles, bays, aisleWidth: width, levels: 4, tables: 2 }, [], {});
  const g = new ToteGrid(layout);
  g.packTables = layout.floor.tables.slice(0, 2);
  g.admission = admission;
  g.people = new Map(people.map((a, i) => [a.id, { id: a.id, index: i, walkFactor: 1 }]));
  const st = people.map((a) => ({ ...a, x: a.wps[0].x, z: a.wps[0].z, step: 1, pickLeft: 0, done: false, entered: undefined, wasX: a.wps[0].x, wasZ: a.wps[0].z, stand: 0 }));
  // The bound: everybody one after the other, each its way at walking speed and its picks, after the last one starts.
  const len = (w) => w.reduce((s, q, i) => s + (i ? Math.hypot(q.x - w[i - 1].x, q.z - w[i - 1].z) : 0), 0);
  const bound = Math.max(...people.map((a) => a.at || 0)) + people.reduce((s, a) => s + len(a.wps) / TOTE.speed + a.wps.filter((q) => q.stopIndex >= 0).length * a.pick, 0) + 10;
  let t = 0, minGap = Infinity, faceToFace = 0, worstFace = 0;
  for (; t <= bound && !st.every((a) => a.done); t += DT) {
    g.now = t;
    g.motion.epoch++;
    if (reroute && Math.abs(t - reroute.at) < 1e-9) reroute.apply(st, g);
    const peers = st.filter((a) => !a.done && t >= (a.at || 0)).map((a) => ({ id: a.id, x: a.x, z: a.z }));
    for (const a of st) {
      if (a.done || t < (a.at || 0)) continue;
      if (a.pickLeft > 0) { g.holdForPick(a.id, a.x, a.z, DT); a.pickLeft -= DT; if (a.pickLeft <= 1e-9) a.step++; }
      else {
        const wp = a.wps[a.step], m = g.walk(a.id, a.x, a.z, wp, peers, DT, 0, false, a.wps, a.step);
        a.x = m.nx; a.z = m.nz;
        if (m.arrived) { if (wp.stopIndex >= 0) a.pickLeft = a.pick; else a.step++; }
      }
      if (a.entered === undefined && a.x > RACK_X0 && a.x < RACK_X1) a.entered = t;
      if (a.step >= a.wps.length) { a.done = true; g.releaseAgent(a.id); }
    }
    // Detectors on positions alone: the closest two bodies; two in one aisle line facing each other, neither moving.
    const live = st.filter((a) => !a.done && t >= (a.at || 0));
    let facing = false;
    for (let i = 0; i < live.length; i++) for (let j = 0; j < i; j++) {
      const a = live[i], b = live[j];
      minGap = Math.min(minGap, Math.hypot(a.x - b.x, a.z - b.z));
      const inAisle = (q) => q.x > RACK_X0 && q.x < RACK_X1 && ROWS.some((r) => Math.abs(q.z - r) < 0.01);
      const goes = (q, o) => { const w = q.wps[Math.min(q.step, q.wps.length - 1)]; return Math.sign(w.x - q.x) === Math.sign(o.x - q.x); };
      if (inAisle(a) && inAisle(b) && Math.abs(a.z - b.z) < 0.01 && Math.abs(a.x - b.x) < 1.5 && goes(a, b) && goes(b, a) && a.stand > 0 && b.stand > 0) facing = true;
    }
    faceToFace = facing ? faceToFace + 1 : 0;
    worstFace = Math.max(worstFace, faceToFace);
    for (const a of live) { a.stand = Math.hypot(a.x - a.wasX, a.z - a.wasZ) < 1e-6 && a.pickLeft <= 0 ? a.stand + 1 : 0; a.wasX = a.x; a.wasZ = a.z; }
  }
  return { done: st.every((a) => a.done), t, bound, minGap, faceSec: worstFace * DT, st, g };
}
const completes = (r, what) => {
  assert.ok(r.done, `${what}: not done after ${r.t.toFixed(1)} s (bound ${r.bound.toFixed(1)} s): ${r.st.filter((a) => !a.done).map((a) => `${a.id} at (${a.x.toFixed(2)}, ${a.z.toFixed(2)}) step ${a.step}`).join("; ")}`);
  assert.ok(r.minGap >= 2 * BODY - 0.02, `${what}: two bodies ${r.minGap.toFixed(3)} m apart`);
  assert.ok(r.faceSec < 10, `${what}: two stood face to face ${r.faceSec} s`);
  for (const [, inside] of r.g.members) assert.equal(inside.size, 0, `${what}: nobody is left in an aisle`);
};
// From the front: down the front cross aisle to aisle k, in to the places, out, away along the front cross aisle.
const front = (startZ, k, xs, endZ) => [P(8.75, startZ), P(8.75, ROWS[k]), ...xs.map((x, i) => P(x, ROWS[k], i)), P(8.75, ROWS[k]), P(8.75, endZ)];
const back = (startZ, k, xs, endZ) => [P(0.75, startZ), P(0.75, ROWS[k]), ...xs.map((x, i) => P(x, ROWS[k], i)), P(8.75, ROWS[k]), P(8.75, endZ)];

{ // a third arrival: A works deep in aisle 2, B wants a place near its front, C comes third
  const r = scene([
    { id: "P1", at: 0, pick: 20, wps: front(6.25, 1, [2.1], 9.4) },
    { id: "P2", at: 2, pick: 5, wps: front(9.4, 1, [6.9], 0.6) },
    { id: "P3", at: 6, pick: 5, wps: front(9.4, 1, [4.5], 0.6) },
  ]);
  completes(r, "third arrival");
  const [a, b, c] = r.st;
  assert.ok(a.entered < b.entered && b.entered < c.entered, `in the order they asked: ${a.entered}, ${b.entered}, ${c.entered}`);
  ok(`third arrival: in one by one in the order asked, all out after ${r.t.toFixed(1)} s (bound ${r.bound.toFixed(0)} s)`);
}
{ // head on: one from the back walks through to the front, one from the front turns back
  const r = scene([
    { id: "P1", at: 0, pick: 5, wps: back(6.25, 1, [3.3], 0.6) },
    { id: "P2", at: 0, pick: 5, wps: front(6.25, 1, [2.1], 9.4) },
  ]);
  completes(r, "head on");
  const [a, b] = r.st, firstOut = Math.min(a.entered, b.entered) === a.entered ? a : b, second = firstOut === a ? b : a;
  assert.ok(second.entered > firstOut.entered + 1, "the second waits outside till the first is out");
  ok(`head on: one waits outside, both done after ${r.t.toFixed(1)} s, never face to face`);
}
{ // two who follow one way through, from the back to the front: both in, the second never passes the first
  const r = scene([
    { id: "P1", at: 0, pick: 8, wps: back(6.25, 1, [3.3, 5.7], 0.6) },
    { id: "P2", at: 1, pick: 3, wps: back(8.6, 1, [2.1, 4.5], 0.6) },
  ]);
  completes(r, "followers");
  const [a, b] = r.st;
  assert.ok(b.entered - a.entered < 15, `the second goes in behind the first, not after it is out (${a.entered}, ${b.entered})`);
  ok(`followers: both in one behind the other, done after ${r.t.toFixed(1)} s`);
}
{ // rerouted while waiting: P2 waits first in the queue, P3 behind it; P2 is sent to aisle 1 instead
  const r = scene([
    { id: "P1", at: 0, pick: 30, wps: front(6.25, 1, [2.1], 9.4) },
    { id: "P2", at: 1, pick: 5, wps: front(9.4, 1, [5.7], 0.6) },
    { id: "P3", at: 3, pick: 5, wps: front(9.4, 1, [6.9], 0.6) },
  ], { reroute: { at: 15, apply(st) { const p = st[1]; p.wps = [P(p.x, p.z), P(8.75, ROWS[0]), P(3.3, ROWS[0], 0), P(8.75, ROWS[0]), P(8.75, 9.4)]; p.step = 1; } } });
  completes(r, "rerouted waiting");
  const [, b, c] = r.st;
  assert.ok(b.entered < c.entered, "the rerouted one goes into its new aisle at once");
  ok(`rerouted while waiting: its place goes to the next, all done after ${r.t.toFixed(1)} s`);
}
{ // rerouted with leave not used: P1 gets leave for aisle 2 and is sent to aisle 3 before it is in; P2 then gets in
  const r = scene([
    { id: "P1", at: 0, pick: 5, wps: front(9.4, 1, [4.5], 0.6) },
    { id: "P2", at: 2.75, pick: 5, wps: back(6.25, 1, [5.7], 9.4) },
  ], { reroute: { at: 3.75, apply(st, g) { assert.equal(g.memberOf.get("P1"), 1, "P1 has leave before it is rerouted"); const p = st[0]; p.wps = [P(p.x, p.z), P(8.75, ROWS[2]), P(4.5, ROWS[2], 0), P(8.75, ROWS[2]), P(8.75, 0.6)]; p.step = 1; } } });
  completes(r, "rerouted with leave");
  assert.ok(r.st[1].entered < 3.75 + 3, `the other gets in once the leave is dropped (${r.st[1].entered} s)`);
  ok(`rerouted with leave not used: the leave is dropped, the other gets in, done after ${r.t.toFixed(1)} s`);
}
{ // two meet head on in the back cross aisle (1.5 m): they pass, each on its right
  const r = scene([
    { id: "P1", at: 0, pick: 1, wps: [P(0.75, 0.6), P(0.75, 9.4)] },
    { id: "P2", at: 0, pick: 1, wps: [P(0.75, 9.4), P(0.75, 0.6)] },
  ]);
  completes(r, "back cross aisle");
  assert.ok(r.t < 9.0 / TOTE.speed + 3, `they pass without waiting: ${r.t} s`);
  ok(`back cross aisle: two pass head on in ${r.t.toFixed(1)} s, ${r.minGap.toFixed(2)} m between their centres at the closest`);
}

// ---------- 2. negative control ----------
{
  const r = scene([
    { id: "P1", at: 0, pick: 5, wps: back(6.25, 1, [3.3], 0.6) },
    { id: "P2", at: 0, pick: 5, wps: front(6.25, 1, [2.1], 9.4) },
  ], { admission: "mouth" });
  assert.ok(!r.done, "with the exit rule off they do not get done");
  assert.ok(r.faceSec >= 10, `and the detector sees them face to face (${r.faceSec} s)`);
  assert.throws(() => completes(r, "negative control"));
  ok(`negative control: exit rule off, face to face ${r.faceSec.toFixed(0)} s, not done within the bound; the checks fail it`);
}

// ---------- 3. one picker, two orders, by pencil ----------
{
  const spec = { aisles: 4, bays: 5, aisleWidth: 1.5, levels: 4, tables: 1 };
  const [ra, rb] = [data.refs[0], data.refs[1]], skus = [ra + "|9", rb + "|9"];
  const { layout } = buildBlockLayout(spec, data.refs, {});
  // Product A only in 02-S-05-1 (aisle 2, front bay), B only in 01-N-01-2 (aisle 1, back bay).
  for (const l of layout.locs) l.cells = [];
  layout.locs.find((l) => l.id === "02-S-05-1").cells = [[0, 9]];
  layout.locs.find((l) => l.id === "01-N-01-2").cells = [[1, 9]];
  const waves = [["1", "2023-01-05T08:00", [0, 1], [["A", 1], ["B", 1]]]];
  const opts = engineOptions({ strategy: "RANDOM", pickers: 1, packers: 1, forklifts: 0, seed: 11001, stockSeed: 11001, rngMode: "isolated", dispatchPolicy: "shipped", freezePlan: false, fifoBatch: false,
    settings: { stockRule: "enough", lineRule: "visit", carrier: "tote", tripUnits: 4, enabled: false } });
  opts.realism.humanVariance = false; // walking speed exactly TOTE.speed
  const sim = new WarehouseSim({ ...layout, refs: data.refs, demand: { [skus[0]]: 1, [skus[1]]: 1 }, waves, skus, ...opts });
  const p = sim.pickers[0], v = TOTE.speed;
  assert.equal(p.walkFactor, 1);
  let walked = 0, moving = 0, steps = 0, fast = 0, short = 0, px = p.x, pz = p.z, t = 0, wps = null;
  for (; t < 1800 && !(sim.completedTrips === 1 && p.phase !== "to_staging" && !p.active); t += FIXED_DT) {
    const travel0 = sim.timeSplit.travel;
    sim.step(FIXED_DT);
    if (!wps && p.waypoints && p.waypoints.length) wps = p.waypoints.map((q) => ({ ...q }));
    const d = Math.hypot(p.x - px, p.z - pz);
    walked += d; if (sim.timeSplit.travel > travel0) moving += FIXED_DT;
    if (d > 1e-9) { steps++; if (d > v * FIXED_DT + 1e-9) fast++; else if (d < v * FIXED_DT - 1e-6) short++; }
    px = p.x; pz = p.z;
  }
  assert.equal(sim.completedTrips, 1, "the trip is done");
  assert.equal(sim.totalUnloadedBoxes, 2, "both pairs reached the table");
  // By pencil. Staging place 1: x 14 - 0.6 - 0.9 = 12.5, z (table 1 at 5 + 0.9) + 1.2 = 7.1; walkway x 10 + 1.3 = 11.3;
  // I/O (8.75, 6.25). Staging to I/O: 1.2 + 0.85 + 2.55 = 4.6.
  // I/O round the two places: through aisle 2 (z 3.75) to the back (2.5 + 8), along the back to aisle 1 (2.5), through it
  // to the front (8) and back to I/O (5) = 26.0; in and out of each from the front would be 27.0.
  const route = planWaveRoute([{ loc: layout.locs.find((l) => l.id === "02-S-05-1"), slot: { x: 6.9 } }, { loc: layout.locs.find((l) => l.id === "01-N-01-2"), slot: { x: 2.1 } }], layout.floor, layout.T, layout.io);
  near(route.totalDistance, 26.0, 1e-9, "I/O round the two places");
  // To the table (unload place 0.9 m west of it at (12.5, 5.9)) the way picking.js leads it: along I/O's row to 1.6 m
  // short of the place, then to it: 2.15 + hypot(1.6, 0.35) = 3.788. Back to staging: 1.2 + 1.2 + 1.2 = 3.6.
  const pencil = 4.6 + 26.0 + 2.15 + Math.hypot(1.6, 0.35) + 3.6;
  // Each leg along a cross aisle walks on its lane, 0.5 m beside the line (0.38 m at the back), and steps onto it and off
  // it aiming 0.6 m ahead: hypot(0.5, 0.6) - 0.6 = 0.18 m each way, and the corner cut and overshoot at its ends; at most
  // 0.6 m a leg (four here: the three along the front cross aisle and the one along I/O's row starting on a lane).
  const laneLegs = 1 + wps.filter((q, i) => i && Math.abs(q.x - wps[i - 1].x) < 1e-9 && [0.75, 8.75].includes(q.x) && Math.abs(q.z - wps[i - 1].z) > 1e-9).length;
  assert.ok(walked >= pencil - 1e-6 && walked <= pencil + laneLegs * 0.6, `walked ${walked.toFixed(2)} m, pencil ${pencil.toFixed(2)} m, ${laneLegs} legs on a lane`);
  // Walking time against distance over speed: no tick moves more than v * dt, and every tick it moves is a whole v * dt
  // but at most one for each point it reaches (the last bit of a leg, then the rest of that tick is not walked on).
  const points = wps.length + 4 + 3; // the route, the way to the table (picking.js), the way back to staging
  assert.equal(fast, 0, "never faster than the walking speed");
  assert.ok(short <= points, `${short} short ticks for ${points} points`);
  near(steps * v * FIXED_DT - walked, 0, short * v * FIXED_DT, "walked against ticks x speed");
  ok(`pencil: walked ${walked.toFixed(2)} m against ${pencil.toFixed(2)} m on the lines (+${(walked - pencil).toFixed(2)} m on ${laneLegs} lane legs); ${steps} walking ticks at ${v} m/s, ${short} of them short at a point, none faster; ${(walked / v).toFixed(2)} s = distance / speed, ${(steps * FIXED_DT).toFixed(2)} s of ticks`);
}
console.log(`test_tote: ${checks} checks passed`);
