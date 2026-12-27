#!/usr/bin/env node
"use strict";
// Gates for aislePassing "free" (sim/movement/toteGrid.js; docs/design/layout-study.md section 9): nobody blocks anybody,
// a pick with company in its aisle costs companySec. Each check counts from the outside, with the floor's own geometry
// (floorPlan.js) and the pickers' positions, not with the grid's counters:
//   one picker finishes as in single file, to the tick;
//   pencil: every travel tick of every picker moves a full step (speed x factor x 0.25 s) except where it reaches a
//     waypoint, so walking time = distance / speed; and transfer time = the drawn pick times;
//   the charge: seconds added to picks (pickDuration - drawn total) = this test's own count of picks whose walk began
//     with somebody else in that aisle, x companySec;
//   the aisle record others read (pickers, queue) is empty on every tick and nobody is resequenced;
//   the strict watch with check C (people against people) off by name: nothing else found;
//   controls that must fail: single file misses the pencil (somebody waits), the watch with C on finds overlaps.
// About 8 s. Exit 1 on a failed check.
const { WarehouseSim, FIXED_DT } = require("../src/core/sim");
const { engineOptions } = require("../src/core/session/scenario");
const { buildBlockLayout } = require("../src/core/sim/blockLayout");
const { createMovementWatch } = require("./lib/movementWatch");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };

function make(pickers, passing, companySec = 0, seed = 11003) {
  const { layout } = buildBlockLayout({ aisles: 4, bays: 6, aisleWidth: 1.2, levels: 4, tables: pickers }, data.refs, demand);
  return new WarehouseSim({ ...layout, refs: data.refs, demand, waves, skus,
    ...engineOptions({ strategy: "RANDOM", pickers, packers: pickers, forklifts: 0, seed, stockSeed: seed, rngMode: "isolated", dispatchPolicy: "shipped", freezePlan: false, fifoBatch: false,
      settings: { stockRule: "enough", lineRule: "visit", carrier: "tote", tripUnits: 4, aislePassing: passing, ...(passing === "free" ? { companySec } : {}) } }) });
}

// One run, watched tick by tick from the outside.
function run(sim, hours, { watches = [] } = {}) {
  const f = sim.traffic.floor, rows = f.aisles.map((a) => a.z), half = f.aisleWidth / 2, x0 = f.racks[0].x0, x1 = f.racks[0].x1;
  const aisleOf = (x, z) => { if (x < x0 || x > x1) return -1; for (let k = 0; k < rows.length; k++) if (Math.abs(z - rows[k]) <= half) return k; return -1; };
  const n = sim.pickerCount, ps = sim.pickers.slice(0, n);
  const s = { travelTicks: 0, shortTicks: 0, arrivalTicks: 0, walked: 0, pencilSec: 0, transferTicks: 0, drawnSec: 0, picks: 0, added: 0, ownCount: 0, mismatch: 0, recordBusy: 0, resequenced: 0, endTick: -1, examples: [] };
  const company = new Map(); // picker -> its walk to the waypoint it walks to now began with somebody in that aisle
  const before = ps.map((p) => ({ phase: p.phase, step: p.step, walked: p.walkedDistance }));
  for (let t = 0; t < hours * 3600; t += FIXED_DT) {
    // Who is where as the tick starts: a walk that starts on it, to a pick place in aisle k, has company if another stands in k.
    ps.forEach((p, i) => {
      const b = before[i];
      if (p.phase === "travel" && (b.phase !== "travel" || b.step !== p.step || !company.has(p.id))) {
        const wp = p.waypoints && p.waypoints[p.step], k = wp && wp.stopIndex >= 0 ? aisleOf(wp.x, wp.z) : -1;
        const who = k >= 0 ? ps.filter((o) => o !== p && o.phase !== "off_shift" && aisleOf(o.x, o.z) === k).map((o) => `${o.id}@${o.x.toFixed(2)},${o.z.toFixed(2)},${o.phase}`) : [];
        company.set(p.id, who.length > 0);
        company.set(`${p.id}#who`, who.join(" ") + ` k${k} t${t}`);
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
        const arrived = p.phase !== "travel" || p.step !== b.step;
        if (arrived) s.arrivalTicks++;
        else if (d < reach - 1e-9) s.shortTicks++;
      }
      if (p.phase === "transfer" && b.phase !== "transfer") { // a pick starts
        const c = p.pickComponents, fresh = c.search > 0, extra = p.pickDuration - c.total;
        s.picks++; s.drawnSec += c.total; s.added += extra;
        const own = fresh && company.get(p.id) ? sim.traffic.companySec || 0 : 0;
        if (own) s.ownCount++;
        if (Math.abs(own - extra) > 1e-9) { s.mismatch++; if (s.examples.length < 3) s.examples.push({ t, id: p.id, own, extra, who: company.get(`${p.id}#who`) }); }
      }
      if (p.phase === "transfer") s.transferTicks++;
    });
    for (const a of sim.traffic.aisles.values()) if (a.pickers.size || a.pickerQueue.length) s.recordBusy++;
    if (s.endTick < 0 && sim.getKpis().completedTrips > 0 && ps.every((p) => p.phase === "off_shift" || p.phase === "idle") && !sim.pendingBatches.length && sim.waveCursor >= sim.waves.length) s.endTick = Math.round(t / FIXED_DT);
  }
  s.resequenced = ps.reduce((a, p) => a + (p.resequencedCount || 0), 0);
  return s;
}

const strict = (off) => createMovementWatch({ gridlockSec: 600, silentSec: 3, checkLocks: true, checkForkliftGap: true, checkPlaces: true, off });
const foundOf = (w) => Object.entries(w.found).filter(([, f]) => f.ticks).map(([c, f]) => `${c} ${f.ticks}`);

// 1. One picker: free and single file are the same run, to the tick.
{
  const a = make(1, "free"), b = make(1, "single-file");
  const ra = run(a, 1), rb = run(b, 1);
  const ka = JSON.stringify(a.getKpis()), kb = JSON.stringify(b.getKpis()), pa = a.pickers[0], pb = b.pickers[0];
  check(ka === kb && pa.x === pb.x && pa.z === pb.z && pa.phase === pb.phase && ra.travelTicks === rb.travelTicks,
    `one picker, one hour: free and single file give the same KPIs, ${ra.travelTicks} walking ticks each, same place at the end (${a.getKpis().completedTrips} trips)`);
}

// 2. Six pickers, 0 s, a table each: the pencil, the empty record, the watch with C off (and C on, which must find overlaps).
{
  const sim = make(6, "free", 0), offC = strict(["C"]), withC = strict([]);
  const r = run(sim, 1, { watches: [offC, withC] });
  check(r.shortTicks === 0 && r.travelTicks > 1000,
    `pencil, 6 pickers free 0 s: ${r.travelTicks} walking ticks, ${r.shortTicks} short except at a waypoint (${r.arrivalTicks} arrival ticks)`);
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
  check(withC.found.C.ticks > 0, `control: the same run with check C on finds people overlapping (${withC.found.C.ticks} ticks): free means bodies may overlap`);
}

// 3. The charge, counted from positions: 6 pickers, +2 s.
{
  const sim = make(6, "free", 2), r = run(sim, 1);
  if (r.mismatch) console.log(JSON.stringify(r.examples)); check(r.ownCount > 0 && r.mismatch === 0 && Math.abs(r.added - r.ownCount * 2) < 1e-6,
    `charge +2 s: ${r.added.toFixed(1)} s added = ${r.ownCount} picks with company counted here x 2 s (${r.picks} picks, ${(100 * r.ownCount / r.picks).toFixed(0)} % charged; ${r.mismatch} picks differ; grid: ${sim.traffic.charged} charged, ${sim.traffic.chargedSec} s)`);
}

// 4. Control: single file with the same six misses the pencil (somebody waits for somebody).
{
  const r = run(make(6, "single-file"), 1);
  check(r.shortTicks > 0, `control: single file, same 6 pickers: ${r.shortTicks} walking ticks short or standing (must be > 0)`);
}

console.log(failed ? `test_tote_free: ${failed} failed` : "test_tote_free: all checks passed");
process.exitCode = failed ? 1 : 0;
