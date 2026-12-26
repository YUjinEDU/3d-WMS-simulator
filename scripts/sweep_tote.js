#!/usr/bin/env node
"use strict";
// Liveness of the pilot's tote pickers (carrier "tote", sim/movement/toteGrid.js) over its range: crews 1 to 8, clear
// aisle widths 1.2, 1.4, 1.6, 1.8 and 2.4 m, 4 to 12 aisles, with the strict movement watch (scripts/lib/movementWatch.js:
// gridlock G1, stalls, silent stops, overtakes, locks, places) and the grid's own invariant every tick. A run that
// stops is a failed run. Each run: one hour of the dataset's first waves, stock "enough", rows as visits, a tote of 4.
// Usage: node scripts/sweep_tote.js [--quick] [--jobs=2] [--hours=1] [--shift=N] [--passing | --free]
//   --passing: with the setting aislePassing "lanes" (people pass where the aisle holds two); default single file.
//   --free: aislePassing "free" (nobody blocks anybody); the watch's check C (people against people) is off, by name.
//   One run alone: --one pickers aisles bays width seed hours mode (mode 0 single file, 1 lanes, 2 free).
//   --quick: crews 1, 4, 8 x the five widths x 4 and 12 aisles (30 runs, about a minute with 2 jobs); else every crew
//   1-8 x widths x aisles 4, 8, 12 (120 runs, about 4 minutes). Exit 1 if any run fails.
const { spawn } = require("node:child_process");
const os = require("node:os");

const arg = (k, d) => { const a = process.argv.find((s) => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };

if (process.argv[2] === "--one") { // a child: one run, its result as one JSON line
  const [pk, aisles, bays, width, seed, hours, passing] = process.argv.slice(3).map(Number);
  const { WarehouseSim, FIXED_DT } = require("../src/core/sim");
  const { engineOptions } = require("../src/core/session/scenario");
  const { buildBlockLayout } = require("../src/core/sim/blockLayout");
  const { createMovementWatch } = require("./lib/movementWatch");
  const data = require("../data/footwear.json");
  const { demand, waves, skus } = require("../data/waves.json");
  const packers = Math.min(pk, 4);
  const { layout } = buildBlockLayout({ aisles, bays, aisleWidth: width, levels: 4, tables: packers }, data.refs, demand);
  const sim = new WarehouseSim({ ...layout, refs: data.refs, demand, waves, skus,
    ...engineOptions({ strategy: "RANDOM", pickers: pk, packers, forklifts: 0, seed, stockSeed: seed, rngMode: "isolated", dispatchPolicy: "shipped", freezePlan: false, fifoBatch: false,
      settings: { stockRule: "enough", lineRule: "visit", carrier: "tote", tripUnits: 4, ...(passing ? { aislePassing: passing === 2 ? "free" : "lanes" } : {}) } }) });
  const w = createMovementWatch({ gridlockSec: 600, silentSec: 3, checkLocks: true, checkForkliftGap: true, checkPlaces: true, off: passing === 2 ? ["C"] : [] });
  const t0 = process.cpuUsage();
  let invariant = null;
  for (let t = 0; t < hours * 3600; t += FIXED_DT) {
    sim.step(FIXED_DT);
    try { sim.traffic.verifyInvariants(); } catch (e) { invariant = invariant || `${t.toFixed(1)} s: ${e.message}`; }
    w.tick(sim, FIXED_DT);
  }
  const cpu = process.cpuUsage(t0), k = sim.getKpis();
  const found = Object.fromEntries(Object.entries(w.found).filter(([, f]) => f.ticks).map(([c, f]) => [c, f.ticks]));
  const fail = [w.g1 && "gridlock", w.episodes.length && "stall", w.silentEpisodes.length && "silent stop", w.overtakes && "overtake", invariant && "invariant", Object.keys(found).length && "found " + Object.keys(found).join(","), !k.completedTrips && "no trip"].filter(Boolean);
  console.log(JSON.stringify({ pk, aisles, bays, width, seed, passing: sim.traffic.free ? "free" : sim.traffic.passing, off: w.off, trips: k.completedTrips, picked: k.totalUnloadedBoxes, waitPct: k.productivity.timeSplitPct.wait,
    rooms: sim.traffic.roomsMade, fail, detail: { stall: w.episodes[0], silent: w.silentEpisodes[0], invariant, found }, cpuSec: +((cpu.user + cpu.system) / 1e6).toFixed(2) }));
  process.exit(0);
}

const quick = process.argv.includes("--quick"), hours = Number(arg("hours", 1)), lanes = process.argv.includes("--free") ? 2 : process.argv.includes("--passing") ? 1 : 0;
const jobs = Math.max(1, Math.min(Number(arg("jobs", 2)), 10, os.availableParallelism ? os.availableParallelism() : 2));
const WIDTHS = [1.2, 1.4, 1.6, 1.8, 2.4], CREWS = quick ? [1, 4, 8] : [1, 2, 3, 4, 5, 6, 7, 8], AISLES = quick ? [4, 12] : [4, 8, 12], BAYS = [3, 6, 10];
const runs = [];
let i = 0;
const shift = Number(arg("shift", 0)); // other development seeds (11001-11039) for the same configurations
for (const pk of CREWS) for (const width of WIDTHS) for (const aisles of AISLES) runs.push([pk, aisles, BAYS[i++ % BAYS.length], width, 11001 + ((i + shift) % 39), hours, lanes]);
const out = [];
let next = 0, failed = 0;
const startOne = () => new Promise((resolve) => {
  const go = () => {
    if (next >= runs.length) return resolve();
    const r = runs[next++];
    const c = spawn(process.execPath, [__filename, "--one", ...r.map(String)], { stdio: ["ignore", "pipe", "inherit"] });
    let text = "";
    c.stdout.on("data", (d) => { text += d; });
    c.on("close", (code) => {
      let res;
      try { res = JSON.parse(text.trim().split("\n").pop()); } catch { res = { pk: r[0], aisles: r[1], bays: r[2], width: r[3], seed: r[4], fail: [`exit ${code}`], detail: text.slice(-400) }; }
      out.push(res);
      if (res.fail.length) { failed++; console.log(`FAIL ${JSON.stringify(res)}`); }
      go();
    });
  };
  go();
});
const wall = Date.now();
Promise.all(Array.from({ length: jobs }, startOne)).then(() => {
  out.sort((a, b) => a.width - b.width || a.pk - b.pk || a.aisles - b.aisles);
  for (const width of WIDTHS) {
    const rs = out.filter((r) => r.width === width);
    const line = rs.map((r) => `${r.pk}p/${r.aisles}x${r.bays}: ${r.trips ?? "-"}${r.fail.length ? "!" : ""}`).join("  ");
    console.log(`${width} m ${rs[0] && rs[0].passing === "free" ? "(free; watch check C off)" : rs[0] && rs[0].passing ? "(passing)" : "(single file)"}  trips  ${line}`);
  }
  const cpu = out.reduce((s, r) => s + (r.cpuSec || 0), 0);
  console.log(`sweep_tote: ${out.length} runs, ${failed} failed, ${cpu.toFixed(0)} s CPU in the runs, ${((Date.now() - wall) / 1000).toFixed(0)} s wall, ${jobs} jobs`);
  process.exitCode = failed ? 1 : 0;
});
