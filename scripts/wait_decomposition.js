// Where picker waiting comes from: every picker-second spent in a motion phase (travel, to_staging,
// queue_unload) without moving, split by the reason the picker reports (p.blockedReason, agent ids
// folded into P*/FL*) and by where the picker stands. Observation only: the sim is not changed.
//
// Location kinds (TrafficGrid.classify plus two refinements):
//   aisle        inside a picking aisle (1.47 m single file)
//   aisle mouth  in a cross-aisle corridor, within AISLE_Z_TOL (0.78 m) of an aisle centreline, i.e. in
//                front of the aisle opening rather than in front of a rack end
//   corridor     the rest of the LC / CC / RC cross-aisle corridors
//   packing      phase queue_unload, or inside the packing zone (TrafficGrid.zone, 3 m margin north)
//   open floor   everything else (I/O, staging approach, docks side)
//
// Two kinds of stationary seconds are reported separately:
//   wait      the picker reports a reason (this is what timeSplit.wait counts; the "wait %" KPI)
//   no reason the picker is in a motion phase, does not move and reports nothing (the motion kernel
//             braked to zero without a recorded wait). Before step 2.5a these were booked as travel.
// "moving" ticks spent walking to a give-way pocket count as wait in timeSplit; they are listed as
// "(moving) <reason>" so the stationary and the walking part can be told apart.
//
// Usage: node scripts/wait_decomposition.js [--strategies=CLASS-BASED,RANDOM] [--pickers=3,6,8]
//        [--seeds=9173,1] [--hours=4] [--realism=on|off] [--json=out.json] [--top=12]
const { WarehouseSim, FIXED_DT, buildHeadlessLayout } = require("../src/core/sim");
const data = require("../data/footwear.json");
const { demand, waves, skus } = require("../data/waves.json");
let cad = null;
try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }

const arg = (name, def) => {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : def;
};
const STRATEGIES = arg("strategies", "CLASS-BASED,RANDOM").split(",");
const PICKERS = arg("pickers", "3,6,8").split(",").map(Number);
const SEEDS = arg("seeds", "9173,1").split(",").map(Number);
const HOURS = Number(arg("hours", "4"));
const REALISM = arg("realism", "on") !== "off";
const JSON_OUT = arg("json", null);
const TOP = Number(arg("top", "12"));
const AISLE_Z_TOL = 0.78;
const MOTION = new Set(["travel", "to_staging", "queue_unload"]);
const KINDS = ["aisle", "aisle mouth", "corridor", "packing", "open floor"];

const layouts = {};
function createSim(strategy, pickerCount, seed) {
  layouts[strategy] = layouts[strategy] || buildHeadlessLayout(data, strategy, cad);
  return new WarehouseSim({
    ...layouts[strategy], refs: data.refs, demand, waves, skus,
    pickerCount, packStationCount: 4, forkliftCount: 2, realism: { enabled: REALISM, seed },
  });
}

function locationKind(sim, p) {
  if (p.phase === "queue_unload") return "packing";
  const t = sim.traffic;
  const z0 = t.zone;
  if (p.x >= z0.x0 && p.x <= z0.x1 && p.z >= z0.z0 - 3 && p.z <= z0.z1) return "packing";
  const c = t.classify(p.x, p.z);
  if (c.kind === "aisle") return "aisle";
  if (c.kind === "corridor") {
    const zs = Math.abs(p.x - t.rcX) <= 1.15 ? t.rightAisleZs : t.aisleZs;
    let best = Infinity;
    for (const az of zs) best = Math.min(best, Math.abs(p.z - az));
    return best <= AISLE_Z_TOL ? "aisle mouth" : "corridor";
  }
  return "open floor";
}

const fold = (r) => r.replace(/\bFL\d+\b/g, "FL*").replace(/\bP\d+\b/g, "P*");

function measure(strategy, pickerCount, seed) {
  const sim = createSim(strategy, pickerCount, seed);
  const steps = Math.round((HOURS * 3600) / FIXED_DT);
  const byReason = new Map(); // reason -> { total, [kind]: s }
  const add = (reason, kind) => {
    let r = byReason.get(reason);
    if (!r) { r = { total: 0 }; for (const k of KINDS) r[k] = 0; byReason.set(reason, r); }
    r.total += FIXED_DT;
    r[kind] += FIXED_DT;
  };
  let motionSec = 0, activeSec = 0;
  const t0 = Date.now();
  for (let i = 0; i < steps; i++) {
    const before = sim.pickers.map((p) => [p.x, p.z]);
    sim.step(FIXED_DT);
    for (let k = 0; k < sim.pickers.length; k++) {
      const p = sim.pickers[k];
      if (!p.active) continue;
      activeSec += FIXED_DT;
      if (!MOTION.has(p.phase)) continue;
      motionSec += FIXED_DT;
      const moved = Math.hypot(p.x - before[k][0], p.z - before[k][1]) > 0.0125; // < 0.05 m/s counts as standing
      const reason = p.blockedReason && !(moved && p.phase === "queue_unload") ? fold(p.blockedReason) : "";
      if (reason) add(moved ? `(moving) ${reason}` : reason, locationKind(sim, p));
      else if (!moved) add("no reason (stopped by motion kernel)", locationKind(sim, p));
    }
  }
  const k = sim.getKpis();
  return {
    strategy, pickerCount, seed, hours: HOURS, wallMs: Date.now() - t0,
    activeSec, motionSec,
    timeSplitWaitSec: sim.timeSplit.wait,
    waitPct: k.productivity.timeSplitPct.wait,
    linesPerHour: k.productivity.linesPerHourPerPicker,
    trips: k.completedTrips,
    reasons: [...byReason].map(([reason, r]) => ({ reason, ...r })).sort((a, b) => b.total - a.total),
  };
}

const pad = (s, n) => String(s).padStart(n);
const padE = (s, n) => String(s).padEnd(n);
function print(r) {
  const waitSec = r.reasons.filter((x) => !x.reason.startsWith("no reason")).reduce((n, x) => n + x.total, 0);
  const noReason = r.reasons.filter((x) => x.reason.startsWith("no reason")).reduce((n, x) => n + x.total, 0);
  console.log(`\n${r.strategy} / ${r.pickerCount}P / seed ${r.seed} / ${r.hours} h: wait ${r.waitPct}% of picker time ` +
    `(timeSplit.wait ${r.timeSplitWaitSec.toFixed(0)} s, reasons below ${waitSec.toFixed(0)} s), ` +
    `stopped with no reason ${noReason.toFixed(0)} s (${(100 * noReason / Math.max(1, r.activeSec)).toFixed(1)}% of active time), ` +
    `${r.linesPerHour} lines/h, ${r.trips} trips [${(r.wallMs / 1000).toFixed(1)} s wall]`);
  const cols = ["reason", "seconds", "% active", ...KINDS];
  const w = [44, 8, 8, 8, 11, 9, 8, 10];
  console.log("  " + cols.map((c, i) => (i === 0 ? padE(c, w[i]) : pad(c, w[i]))).join(" "));
  for (const x of r.reasons.slice(0, TOP)) {
    console.log("  " + [padE(x.reason.slice(0, 44), w[0]), pad(x.total.toFixed(0), w[1]),
      pad((100 * x.total / Math.max(1, r.activeSec)).toFixed(2), w[2]),
      ...KINDS.map((k, i) => pad(x[k].toFixed(0), w[i + 3]))].join(" "));
  }
  if (r.reasons.length > TOP) {
    const rest = r.reasons.slice(TOP).reduce((n, x) => n + x.total, 0);
    console.log(`  ${padE(`(${r.reasons.length - TOP} more reasons)`, w[0])} ${pad(rest.toFixed(0), w[1])}`);
  }
  const byKind = Object.fromEntries(KINDS.map((k) => [k, r.reasons.reduce((n, x) => n + x[k], 0)]));
  console.log("  " + padE("all stationary + give-way seconds by location", w[0]) + " " +
    pad(r.reasons.reduce((n, x) => n + x.total, 0).toFixed(0), w[1]) + " " + pad("", w[2]) + " " +
    KINDS.map((k, i) => pad(byKind[k].toFixed(0), w[i + 3])).join(" "));
}

const results = [];
for (const strategy of STRATEGIES) for (const n of PICKERS) for (const seed of SEEDS) {
  const r = measure(strategy, n, seed);
  results.push(r);
  print(r);
}
if (JSON_OUT) {
  require("node:fs").writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  console.log(`\nwrote ${JSON_OUT}`);
}
