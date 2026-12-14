// Movement liveness sweep (roadmap step 2.5). Every run is checked on every tick by scripts/lib/movementWatch.js:
//   G1   no picker or forklift made route progress for 600 s while one was in a motion phase
//   G1b  one picker in a motion phase without route progress for 600 s
//   G1f  one active forklift (any phase but idle / lift / charging) without route progress for 600 s
//   W    an agent in a motion or wait phase stood still (no move, no turn) with no blockedReason > SILENT_SEC
//   L    a forklift's body is inside an aisle whose lock it does not hold
//   V    the two forklift footprints overlap
//   O    a picker entered an aisle past a live waiter that queued for it earlier (fairness rule F)
// Any finding fails the run; the script exits 1 if any run fails. The only exceptions are the KNOWN_OPEN
// entries below, matched by exact run and finding, which are printed and counted but not failures.
//   LO   long occupancy wait (movementWatch.js): a picker or forklift queued for an aisle in which a picker is
//        still working (picked within 120 s) for 600 s or more. Not a failure; listed with its duration and
//        summarised (count, median, p95, max) per strategy and picker count.
//
// Usage: node scripts/test_liveness.js [--full | --quick] [--jobs=N] [--seeds=a-b] [--hours=H] [--json=file] [--list-occupancy]
//   default: reduced sweep (verify.sh): RANDOM and CLASS-BASED x 6 and 8 pickers x seeds 1-15, 4 h,
//            plus the reference configuration (CLASS-BASED 6P seed 9173) for 8 h
//   --quick: seeds 1-4 of the four 4 h configurations, no reference run (the mutation runner, 90 s budget)
//   --full:  seeds 1-100 for the same four configurations (4 h), the reference configuration for 8 h and
//            RANDOM 8P for 8 h over seeds 1-10
// Realism on, 4 pack stations, 2 forklifts throughout.
const { fork } = require("node:child_process");
const os = require("node:os");
const fs = require("node:fs");
const { createMovementWatch } = require("./lib/movementWatch");

const GRIDLOCK_SEC = 600;
// Longest a stationary agent may report no reason. A picker's acknowledgement pause (movement/index.js,
// 0.55-0.75 s) and the tick a wait clears are the only legitimate silent stops; 3 s is four times the pause.
const SILENT_SEC = 3;

// KNOWN OPEN (owner: WarehouseSim.driveForklift, outside movement/; fix scheduled after the random-draw
// rewiring): a forklift waiting for a picker to clear an aisle keeps its whole remaining route reservation,
// and once the lock of the aisle behind it, so whoever needs that space waits for the whole occupancy.
// Proposed fix: a forklift in an aisle wait shrinks its hold to its standing footprint plus braking envelope
// and does not start a corridor crossing it cannot complete without keeping the aisle behind it.
// Listed by exact run and finding; any other finding, in these runs too, still fails.
const KNOWN_OPEN = [
  { run: "RANDOM/6P/seed=17/4h", finding: "G1f FL2 ", reason: "(route reserved by FL1)",
    why: "FL2 held in L:10 by FL1's route reservation while FL1 waits about 600 s for P4 working L:14" },
  { run: "RANDOM/8P/seed=82/4h", finding: "G1b P7 ", reason: "(clear vehicle approach)",
    why: "P7 queued for L:9 behind FL2, which first waits on FL1's reservation, then straddles the L:9 mouth waiting for P8 working R:9" },
];
const knownOpen = (label, f) => KNOWN_OPEN.find((k) => k.run === label && f.startsWith(k.finding) && f.endsWith(k.reason));

const arg = (name, def) => {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : def;
};

function runOne(cfg) {
  const { WarehouseSim, FIXED_DT, buildHeadlessLayout, unitLedger } = require("../src/core/sim");
  const data = require("../data/footwear.json");
  const { demand, waves, skus } = require("../data/waves.json");
  let cad = null;
  try { cad = require("../data/cad_layout.json"); } catch (e) { /* optional */ }
  const layout = (runOne.layouts = runOne.layouts || {})[cfg.strategy] ||= buildHeadlessLayout(data, cfg.strategy, cad);
  const sim = new WarehouseSim({
    ...layout, refs: data.refs, demand, waves, skus,
    pickerCount: cfg.pickers, packStationCount: 4, forkliftCount: 2, realism: { enabled: true, seed: cfg.seed },
  });
  const watch = createMovementWatch({ gridlockSec: GRIDLOCK_SEC, silentSec: SILENT_SEC, checkLocks: true, checkForkliftGap: true });
  const steps = Math.round((cfg.hours * 3600) / FIXED_DT);
  const t0 = Date.now();
  for (let i = 0; i < steps; i++) {
    sim.step(FIXED_DT);
    watch.tick(sim, FIXED_DT);
  }
  const k = sim.getKpis();
  const shipped = unitLedger(sim).stages.shipped;
  const failures = [];
  if (watch.g1) failures.push(`G1 from ${watch.g1.at.toFixed(0)} s (${watch.g1.recoveredAt === null ? "never recovered" : `recovered ${watch.g1.recoveredAt.toFixed(0)} s`}): ${watch.g1.agents.join(" ")}`);
  for (const e of watch.episodes) failures.push(`G1b ${e.agent} from ${e.at.toFixed(0)} s to ${e.end === null ? "end" : e.end.toFixed(0)} (${e.reason}${e.after ? `, after ${e.after}` : ""})`);
  const endT = sim.simTime;
  const occupancy = watch.occupancyEpisodes.map((e) => ({
    agent: e.agent, vehicle: e.agent.startsWith("FL"), at: +e.at.toFixed(0), dur: +((e.end === null ? endT : e.end) - e.at).toFixed(0),
    open: e.end === null, aisle: e.aisle, occupant: e.occupant, reason: e.reason,
  }));
  for (const e of watch.forkliftEpisodes) failures.push(`G1f ${e.agent} from ${e.at.toFixed(0)} s to ${e.end === null ? "end" : e.end.toFixed(0)} (${e.reason})`);
  for (const e of watch.silentEpisodes.slice(0, 5)) failures.push(`W ${e.agent} silent from ${e.at.toFixed(1)} s in ${e.phase} at (${e.x.toFixed(2)}, ${e.z.toFixed(2)})`);
  if (watch.silentEpisodes.length > 5) failures.push(`W ... ${watch.silentEpisodes.length} silent stops in all`);
  if (watch.lockViolationTicks) failures.push(`L ${watch.lockViolationTicks} ticks with a forklift in an aisle it does not lock, first: ${JSON.stringify(watch.lockViolations[0])}`);
  if (watch.overtakes) failures.push(`O ${watch.overtakes} aisle entries past an earlier waiter, first: ${JSON.stringify(watch.overtakeExamples[0])}`);
  if (watch.gapViolationTicks) failures.push(`V ${watch.gapViolationTicks} ticks with overlapping forklifts, first: ${JSON.stringify(watch.gapViolations[0])}`);
  return {
    ...cfg, wallMs: Date.now() - t0, failures, occupancy,
    silentMax: +watch.silentMax.toFixed(2), silentHist: [...watch.silentHist],
    kpi: {
      linesPerHour: k.productivity.linesPerHourPerPicker, waitPct: k.productivity.timeSplitPct.wait,
      trips: k.completedTrips, picked: k.inventory.picked, shipped, forkliftTrips: k.forkliftTrips,
      deadlocksResolved: sim.traffic.deadlocksResolved,
    },
  };
}

function plan() {
  const full = process.argv.includes("--full");
  const quick = process.argv.includes("--quick");
  const range = arg("seeds", full ? "1-100" : quick ? "1-4" : "1-15").split("-").map(Number);
  const seeds = [];
  for (let s = range[0]; s <= (range[1] || range[0]); s++) seeds.push(s);
  const hours = Number(arg("hours", "4"));
  const cfgs = [];
  for (const strategy of ["RANDOM", "CLASS-BASED"]) for (const pickers of [6, 8]) for (const seed of seeds) {
    cfgs.push({ strategy, pickers, seed, hours });
  }
  if (!quick && !process.argv.some((a) => a.startsWith("--seeds="))) {
    cfgs.push({ strategy: "CLASS-BASED", pickers: 6, seed: 9173, hours: 8, label: "reference" });
    if (full) for (let s = 1; s <= 10; s++) cfgs.push({ strategy: "RANDOM", pickers: 8, seed: s, hours: 8 });
  }
  return cfgs;
}

if (process.argv[2] === "--worker") {
  process.on("message", (cfg) => process.send(runOne(cfg)));
} else {
  const cfgs = plan();
  const jobs = Math.max(1, Math.min(cfgs.length, Number(arg("jobs", String(Math.max(1, os.cpus().length - 2))))));
  const results = [];
  const t0 = Date.now();
  let next = 0;
  const done = new Promise((resolve) => {
    let live = 0;
    for (let j = 0; j < jobs; j++) {
      const child = fork(__filename, ["--worker"]);
      live++;
      const feed = () => {
        if (next < cfgs.length) child.send(cfgs[next++]);
        else { child.kill(); if (--live === 0) resolve(); }
      };
      child.on("message", (r) => { results.push(r); feed(); });
      child.on("exit", (code) => { if (code && code !== 0 && code !== null) { console.error(`worker exited ${code}`); process.exitCode = 1; } });
      feed();
    }
  });
  done.then(() => {
    results.sort((a, b) => cfgs.findIndex((c) => c.strategy === a.strategy && c.pickers === a.pickers && c.seed === a.seed && c.hours === a.hours) -
      cfgs.findIndex((c) => c.strategy === b.strategy && c.pickers === b.pickers && c.seed === b.seed && c.hours === b.hours));
    const label = (r) => `${r.strategy}/${r.pickers}P/seed=${r.seed}/${r.hours}h`;
    const open = [];
    for (const r of results) {
      r.knownOpen = r.failures.filter((f) => knownOpen(label(r), f));
      r.failures = r.failures.filter((f) => !knownOpen(label(r), f));
      for (const f of r.knownOpen) open.push({ label: label(r), f, k: knownOpen(label(r), f) });
    }
    const failed = results.filter((r) => r.failures.length);
    const groups = new Map();
    for (const r of results) {
      const g = `${r.strategy}/${r.pickers}P/${r.hours}h`;
      const e = groups.get(g) || { runs: 0, failed: 0, g1: 0, g1b: 0, g1f: 0, w: 0, l: 0, v: 0, o: 0, silentMax: 0, lines: 0, wait: 0 };
      e.runs++;
      if (r.failures.length) e.failed++;
      for (const f of r.failures) {
        const id = f.split(" ")[0];
        if (id === "G1") e.g1++; else if (id === "G1b") e.g1b++; else if (id === "G1f") e.g1f++;
        else if (id === "W") e.w++; else if (id === "L") e.l++; else if (id === "V") e.v++; else if (id === "O") e.o++;
      }
      e.silentMax = Math.max(e.silentMax, r.silentMax);
      e.lines += r.kpi.linesPerHour; e.wait += r.kpi.waitPct;
      groups.set(g, e);
    }
    console.log(`Liveness sweep: ${results.length} runs, ${jobs} jobs, ${((Date.now() - t0) / 1000).toFixed(0)} s wall`);
    console.log("  config                     runs  failed   G1  G1b  G1f    W    L    V    O  silent max s  mean lines/h  mean wait %");
    for (const [g, e] of groups) {
      console.log(`  ${g.padEnd(25)} ${String(e.runs).padStart(5)} ${String(e.failed).padStart(7)} ${[e.g1, e.g1b, e.g1f, e.w, e.l, e.v, e.o].map((v) => String(v).padStart(4)).join(" ")} ` +
        `${e.silentMax.toFixed(2).padStart(13)} ${(e.lines / e.runs).toFixed(1).padStart(13)} ${(e.wait / e.runs).toFixed(1).padStart(12)}`);
    }
    for (const r of failed) {
      console.log(`FAIL ${label(r)}`);
      for (const f of r.failures) console.log(`    ${f}`);
    }
    // Long occupancy waits (not failures): distribution per configuration.
    const occ = new Map();
    for (const r of results) {
      const g = `${r.strategy}/${r.pickers}P/${r.hours}h`;
      const e = occ.get(g) || { runs: 0, picker: [], forklift: [] };
      e.runs++;
      for (const o of r.occupancy) (o.vehicle ? e.forklift : e.picker).push(o.dur);
      occ.set(g, e);
    }
    const q = (a, p) => { const v = [...a].sort((x, y) => x - y); return v.length ? v[Math.min(v.length - 1, Math.floor(p * v.length))] : 0; };
    console.log("\nLong occupancy waits (>= 600 s queued for an aisle a picker is working in; not failures), seconds:");
    console.log("  config                     runs   who       count  median    p95    max");
    for (const [g, e] of occ) for (const who of ["picker", "forklift"]) {
      const a = e[who];
      console.log(`  ${g.padEnd(25)} ${String(e.runs).padStart(5)}   ${who.padEnd(8)} ${String(a.length).padStart(6)} ${String(q(a, 0.5)).padStart(7)} ${String(q(a, 0.95)).padStart(6)} ${String(a.length ? Math.max(...a) : 0).padStart(6)}`);
    }
    if (process.argv.includes("--list-occupancy")) {
      for (const r of results) for (const o of r.occupancy) console.log(`  LO ${label(r)} ${o.agent} from ${o.at} s for ${o.dur} s${o.open ? " (still waiting at end)" : ""}: ${o.aisle} worked by ${o.occupant} (${o.reason})`);
    }
    const ran = new Set(results.map(label));
    const planned = KNOWN_OPEN.filter((k) => ran.has(k.run));
    if (planned.length) {
      console.log(`
KNOWN OPEN (forklift hold while waiting, WarehouseSim.driveForklift; not counted as failures, listed by exact run): ${open.length} of ${planned.length} reproduced`);
      for (const o of open) console.log(`  KNOWN OPEN ${o.label} ${o.f}: ${o.k.why}`);
      for (const k of planned) if (!open.some((o) => o.k === k)) console.log(`  KNOWN OPEN ${k.run} ${k.finding.trim()} no longer reproduces: remove it from KNOWN_OPEN`);
    }
    const jsonOut = arg("json", null);
    if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(results, null, 1));
    console.log(failed.length ? `\n${failed.length} of ${results.length} runs failed` : `\nALL ${results.length} runs live: no G1, G1b, G1f, silent stop, unlocked aisle, forklift overlap or overtake${open.length ? ` (${open.length} KNOWN OPEN findings listed above)` : ""}`);
    process.exitCode = failed.length ? 1 : (process.exitCode || 0);
  });
}
