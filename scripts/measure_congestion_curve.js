#!/usr/bin/env node
// Productivity versus picker count: how much per-picker throughput is lost to congestion.
// Loss(P) = 1 - linesPerPickerHour(P) / linesPerPickerHour(1), on shift time (not active time), so
// waiting, stalls and freezes all count. Reported per strategy as mean and spread over seeds.
// Usage: node scripts/measure_congestion_curve.js [--hours 4] [--seeds 9173,1,2,3,4] [--pickers 1,2,3,4,5,6,7,8]
//        [--strategies CLASS-BASED,RANDOM] [--realism on|off] [--rng isolated|legacy] [--json]
const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../src/core/sim");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }

const arg = (name, fallback) => {
  const i = process.argv.indexOf("--" + name);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
};
const list = (s) => String(s).split(",").map((x) => x.trim()).filter(Boolean);
const hours = Number(arg("hours", 4));
const seeds = list(arg("seeds", "9173,1,2,3,4")).map(Number);
const pickerCounts = list(arg("pickers", "1,2,3,4,5,6,7,8")).map(Number);
const strategies = list(arg("strategies", "CLASS-BASED,RANDOM"));
const realism = String(arg("realism", "on")) !== "off";
const json = process.argv.includes("--json");
const rngMode = arg("rng", null); // omitted: the sim's default random-stream mode

function run(strategy, pickerCount, seed) {
  const sim = new WarehouseSim({
    ...buildHeadlessLayout(data, strategy, cad),
    refs: data.refs, demand, waves, skus,
    pickerCount, packStationCount: 4, forkliftCount: 2,
    realism: { enabled: realism, seed, ...(rngMode ? { rngMode } : {}) },
  });
  const steps = Math.round((hours * 3600) / FIXED_DT);
  let picked = 0, lastPickAt = 0, longestGap = 0;
  for (let i = 0; i < steps; i++) {
    sim.step(FIXED_DT);
    const p = sim.trueInventory.kpi.picked;
    if (p !== picked) {
      longestGap = Math.max(longestGap, sim.simTime - lastPickAt);
      picked = p;
      lastPickAt = sim.simTime;
    }
  }
  longestGap = Math.max(longestGap, sim.simTime - lastPickAt);
  const k = sim.getKpis();
  const ts = sim.timeSplit;
  const shiftSec = sim.simTime * pickerCount;
  return {
    strategy, pickerCount, seed,
    picked,
    linesPerPickerShiftHour: picked / (shiftSec / 3600),
    linesPerPickerActiveHour: k.productivity.linesPerHourPerPicker,
    waitPctOfShift: (100 * ts.wait) / shiftSec,
    breakPctOfShift: (100 * ts.breakTime) / shiftSec,
    idlePctOfShift: 100 - (100 * (ts.travel + ts.search + ts.pick + ts.setup + ts.other + ts.wait + ts.breakTime)) / shiftSec,
    trips: k.completedTrips,
    longestNoPickGapSec: Math.round(longestGap),
    closure: k.unitLedger ? k.unitLedger.closure : null,
  };
}

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const sd = (a) => (a.length < 2 ? 0 : Math.sqrt(a.reduce((s, x) => s + (x - mean(a)) ** 2, 0) / (a.length - 1)));

const rows = [];
for (const strategy of strategies) {
  for (const P of pickerCounts) {
    for (const seed of seeds) rows.push(run(strategy, P, seed));
  }
}

const summary = [];
for (const strategy of strategies) {
  // Loss is paired by seed against the same seed's single-picker run when one exists.
  const base = new Map(rows.filter((r) => r.strategy === strategy && r.pickerCount === 1).map((r) => [r.seed, r.linesPerPickerShiftHour]));
  for (const P of pickerCounts) {
    const g = rows.filter((r) => r.strategy === strategy && r.pickerCount === P);
    const losses = g.filter((r) => base.has(r.seed)).map((r) => 100 * (1 - r.linesPerPickerShiftHour / base.get(r.seed)));
    summary.push({
      strategy, pickers: P, runs: g.length,
      linesPerPickerShiftHour: +mean(g.map((r) => r.linesPerPickerShiftHour)).toFixed(1),
      sd: +sd(g.map((r) => r.linesPerPickerShiftHour)).toFixed(1),
      totalLinesPerHour: +mean(g.map((r) => r.picked / hours)).toFixed(0),
      lossVs1PickerPct: losses.length ? +mean(losses).toFixed(1) : null,
      lossSd: losses.length ? +sd(losses).toFixed(1) : null,
      waitPctOfShift: +mean(g.map((r) => r.waitPctOfShift)).toFixed(1),
      idlePctOfShift: +mean(g.map((r) => r.idlePctOfShift)).toFixed(1),
      worstNoPickGapSec: Math.max(...g.map((r) => r.longestNoPickGapSec)),
      runsWithGapOver900s: g.filter((r) => r.longestNoPickGapSec > 900).length,
    });
  }
}

if (json) {
  console.log(JSON.stringify({ hours, seeds, realism, rows, summary }));
} else {
  console.log(`Congestion curve: ${hours} h, seeds ${seeds.join(",")}, realism ${realism ? "on" : "off"}, 4 pack stations, 2 forklifts`);
  console.log("strategy     P  lines/picker-h  sd    total/h  loss vs 1P %  sd    wait %  idle %  worst no-pick gap s  runs gap>900s");
  for (const s of summary) {
    console.log(
      `${s.strategy.padEnd(12)} ${String(s.pickers).padStart(1)}  ${String(s.linesPerPickerShiftHour).padStart(14)}  ${String(s.sd).padStart(4)}  ${String(s.totalLinesPerHour).padStart(7)}  ` +
      `${String(s.lossVs1PickerPct).padStart(12)}  ${String(s.lossSd).padStart(4)}  ${String(s.waitPctOfShift).padStart(6)}  ${String(s.idlePctOfShift).padStart(6)}  ` +
      `${String(s.worstNoPickGapSec).padStart(19)}  ${String(s.runsWithGapOver900s).padStart(6)}/${s.runs}`
    );
  }
}
