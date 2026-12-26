// Movement liveness sweep (roadmap step 2.5). Every run is checked on every tick by scripts/lib/movementWatch.js:
//   G1   no picker or forklift made route progress for 600 s while one was in a motion phase
//   G1b  one picker in a motion phase without route progress for 600 s
//   G1f  one active forklift (any phase but idle / lift / charging) without route progress for 600 s
//   W    an agent in a motion or wait phase stood still (no move, no turn) with no blockedReason > SILENT_SEC
//   L    a forklift's body is inside an aisle whose lock it does not hold
//   P    a forklift and a picker or trolley overlap
//   V    the two forklift footprints overlap
//   C    two pickers, trolleys included, overlap;  K  one is in a rack
//   J    a jump from one tick to the next;  X  a picker outside the building;  D  a picker stepping to and fro;  S  work begun away from its place
//   O    a picker entered an aisle past a live waiter that queued for it earlier (fairness rule F)
//   B    the wait-cycle backstop backed off the same cycle more than MAX_BACKOFF_STREAK times in a row (each within
//        180 s of the last, TrafficGrid.maxBackoffStreak): a backstop that must fire again and again is not resolving it
// Any finding fails the run; the script exits 1 if any run fails, but for W, O and D: those end by themselves and leave
// nothing broken, and about one run in 500 has one. They are printed like the others and fail the sweep when more than 1% of
// its runs have them (so in fewer than 100 runs: any) or when somebody stands for more than a minute.
//   LO   long occupancy wait (movementWatch.js): a picker or forklift queued for an aisle in which a picker is
//        still working (picked within 120 s) for 600 s or more. Not a failure; listed with its duration and
//        summarised (count, median, p95, max) per strategy and picker count.
//
// Usage: node scripts/test_liveness.js [--full | --quick] [--jobs=N] [--seeds=a-b] [--hours=H] [--json=file] [--list-occupancy]
//   default: reduced sweep (verify.sh): RANDOM and CLASS-BASED x 6 and 8 pickers x seeds 1-15, 4 h,
//            plus the reference configuration (CLASS-BASED 6P seed 9173) for 8 h
//   --quick: seeds 1-4 of the four 4 h configurations and four runs of their own, no reference run (the mutation runner, 90 s budget)
//   --full:  seeds 1-100 for the same four configurations (4 h), the reference configuration for 8 h and
//            RANDOM 8P for 8 h over seeds 1-10, 2, 5, 6 and 8 packing stations (4 is usual) in both packing flows
//            over seeds 1-4, and the study block: the 39 development units of
//            scripts/research/study1_registry.js (13 train tape blocks x 3 seeds, 11001-11039) for the arms F0,
//            M1-L1, M2-L1 and M3-L1, built as scripts/research/pilot.js runs them (RANDOM 6P, 4 h, normal mode)
//   --rule moveRule=autonomous,packFlow=handled,...: the same runs under these settings (session/scenario.js names and
//            checks them); without it the engine's defaults, which are neither the browser's (packFlow line) nor any
//            opt-in setting. Not with --full, whose study block fixes its own settings.
//   --strategies=A,B: instead of RANDOM,CLASS-BASED
//   --arms=F0,M3-L1: only the study block, for these arms (with --seeds=a-b: only those development seeds)
// Realism on, 4 pack stations, 2 forklifts throughout.
const { fork } = require("node:child_process");
const os = require("node:os");
const fs = require("node:fs");
const { createMovementWatch } = require("./lib/movementWatch");
const { settings } = require("../src/core/session/scenario");

const GRIDLOCK_SEC = 600;
// Longest a stationary agent may report no reason. A picker's acknowledgement pause (movement/index.js,
// 0.55-0.75 s) and the tick a wait clears are the only legitimate silent stops; 3 s is four times the pause.
const SILENT_SEC = 3;
// Back-offs of one cycle in a row the backstop may need (B). A retreat frees the other truck at the first; a
// second can follow when the retreating truck meets the same truck again on its way back.
const MAX_BACKOFF_STREAK = 3;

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
  let sim;
  if (cfg.arm) {
    // Study block: the sim exactly as scripts/research/run_arm.js builds it for this arm (dispatch policy,
    // wave tape, realism), without its probes and loggers.
    const RA = require("./research/run_arm");
    const { buildSim } = require("./research/log_entries");
    const acfg = { ...RA.DEFAULTS, arm: cfg.arm, seed: cfg.seed, tape: cfg.tape, hours: cfg.hours };
    const built = RA.buildArmPolicy(acfg, {});
    sim = buildSim({ strategy: acfg.strategy, pickers: acfg.pickers, seed: acfg.seed, hours: acfg.hours, realism: true, forklifts: acfg.forklifts,
      packers: acfg.packers, tape: acfg.tape, tapeDays: acfg.tapeDays }, null, { realism: built.realism, dispatchPolicy: built.policy }).sim;
  } else {
    const layout = (runOne.layouts = runOne.layouts || {})[cfg.strategy] ||= buildHeadlessLayout(data, cfg.strategy, cad);
    sim = new WarehouseSim({
      ...layout, refs: data.refs, demand, waves, skus,
      pickerCount: cfg.pickers, packStationCount: cfg.packers || 4, forkliftCount: 2, realism: { enabled: true, seed: cfg.seed, ...cfg.rules },
    });
  }
  const watch = createMovementWatch({ gridlockSec: GRIDLOCK_SEC, silentSec: SILENT_SEC, checkLocks: true, checkForkliftGap: true, checkPlaces: true });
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
  if (sim.traffic.maxBackoffStreak > MAX_BACKOFF_STREAK) failures.push(`B ${sim.traffic.maxBackoffStreak} back-offs in a row for one wait cycle (${sim.traffic.vehicleCycleBackoffs} in the run)`);
  if (watch.personHitTicks) failures.push(`P ${watch.personHitTicks} ticks with a forklift in a picker or trolley, first: ${JSON.stringify(watch.personHits[0])}`);
  for (const [code, what] of [["C", "two pickers or trolleys in each other"], ["K", "a picker or trolley in a rack"], ["J", "a jump"], ["X", "a picker outside the building"], ["D", "a picker stepping to and fro"], ["S", "a picker starting work away from its place"]]) {
    if (watch.found[code].ticks) failures.push(`${code} ${watch.found[code].ticks} ticks with ${what}, first: ${JSON.stringify(watch.found[code].first)}`);
  }
  if (watch.gapViolationTicks) failures.push(`V ${watch.gapViolationTicks} ticks with overlapping forklifts, first: ${JSON.stringify(watch.gapViolations[0])}`);
  return {
    ...cfg, wallMs: Date.now() - t0, failures, occupancy,
    silentMax: +watch.silentMax.toFixed(2), silentHist: [...watch.silentHist],
    kpi: {
      linesPerHour: k.productivity.linesPerHourPerPicker, waitPct: k.productivity.timeSplitPct.wait,
      trips: k.completedTrips, picked: k.inventory.picked, shipped, forkliftTrips: k.forkliftTrips,
      deadlocksResolved: sim.traffic.deadlocksResolved,
      pickerVehicleYields: sim.traffic.pickerVehicleYields, vehicleCycleBackoffs: sim.traffic.vehicleCycleBackoffs,
      forkliftRetreats: sim.forkliftRetreats, maxBackoffStreak: sim.traffic.maxBackoffStreak,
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
  // Study block: the runs the study's development panel makes (scripts/research/pilot.js): the 39 registered dev units
  // (each seed carries its own train tape block), normal mode. Seed 11035 under F0 is the permanent forklift-forklift
  // gridlock found by the environment check.
  const study = (arms) => {
    const { ROLES } = require("./research/study1_registry");
    const only = arg("arms") && arg("seeds") ? new Set(seeds) : null;
    for (const arm of arms) for (const s of ROLES.dev.seeds) {
      if (!only || only.has(s)) cfgs.push({ strategy: `study:${arm}`, arm, tape: ROLES.dev.tape, pickers: 6, seed: s, hours: 4 });
    }
  };
  if (arg("arms")) {
    study(arg("arms").split(","));
    if (!cfgs.length) throw Error("--arms: no development seed in --seeds");
    return cfgs;
  }
  const rule = arg("rule", ""), rules = rule ? settings(Object.fromEntries(rule.split(",").map((r) => r.split("=")))) : undefined;
  if (rules && full) throw Error("--rule does not go with --full: the study block fixes its own settings");
  for (const strategy of arg("strategies", "RANDOM,CLASS-BASED").split(",")) for (const pickers of [6, 8]) for (const seed of seeds) {
    cfgs.push({ strategy, pickers, seed, hours, rules });
  }
  // Runs each of which needs a rule that the others do without: a line taken up is kept, a way round of its own does not
  // put off making room, and from in front of the last row a picker walks out before it waits. The last one has the
  // second row of packing tables.
  if (quick && !rules && !process.argv.some((a) => a.startsWith("--seeds="))) {
    const field = settings({ packFlow: "handled", moveRule: "autonomous-styles", scanRule: "physical", liftRule: "two-stop" });
    cfgs.push({ strategy: "RANDOM", pickers: 8, seed: 6755, hours, packers: 2, rules: field });
    cfgs.push({ strategy: "HYBRID", pickers: 8, seed: 4971, hours, rules: field });
    cfgs.push({ strategy: "HYBRID", pickers: 8, seed: 4962, hours });
    cfgs.push({ strategy: "DEDICATED", pickers: 8, seed: 4988, hours, rules: settings({ packFlow: "handled" }) });
    cfgs.push({ strategy: "RANDOM", pickers: 8, seed: 22, hours, packers: 8, rules: settings({ packFlow: "handled" }) });
  }
  if (!quick && !process.argv.some((a) => a.startsWith("--seeds="))) {
    cfgs.push({ strategy: "CLASS-BASED", pickers: 6, seed: 9173, hours: 8, label: "reference", rules });
    if (full) for (let s = 1; s <= 10; s++) cfgs.push({ strategy: "RANDOM", pickers: 8, seed: s, hours: 8 });
    // A second row of packing tables (more than four stations), and fewer tables than pickers.
    if (full) for (const packers of [2, 5, 6, 8]) for (const packFlow of ["direct", "handled"]) for (let s = 1; s <= 4; s++) {
      cfgs.push({ strategy: "RANDOM", pickers: 8, seed: s, hours, packers, rules: settings({ packFlow }) });
    }
    if (full) study(["F0", "M1-L1", "M2-L1", "M3-L1"]);
  }
  return cfgs;
}

if (process.argv[2] === "--worker") {
  // Each result carries the worker's CPU seconds for that run (workers are ended with kill, so no exit hook).
  process.on("message", (cfg) => { const c0 = process.cpuUsage(); const r = runOne(cfg); const c = process.cpuUsage(c0); r.cpuSec = (c.user + c.system) / 1e6; process.send(r); });
} else {
  const cfgs = plan();
  const jobs = Math.max(1, Math.min(cfgs.length, Number(arg("jobs", String(Math.max(1, os.cpus().length - 2))))));
  const results = [];
  const t0 = Date.now();
  let next = 0;
  // Long runs first, so that none is left alone at the end. FAIL_FAST (the mutation runner): the runs of the quick form
  // that need one rule each are the last of the plan and go first, and the first failure ends it.
  const FAIL_FAST = Boolean(process.env.FAIL_FAST);
  const queue = FAIL_FAST ? [...cfgs].reverse() : [...cfgs].sort((a, b) => b.hours - a.hours);
  const done = new Promise((resolve) => {
    let live = 0;
    for (let j = 0; j < jobs; j++) {
      const child = fork(__filename, ["--worker"]);
      live++;
      const feed = () => {
        if (next < queue.length) child.send(queue[next++]);
        else { child.kill(); if (--live === 0) resolve(); }
      };
      child.on("message", (r) => {
        results.push(r);
        if (FAIL_FAST && r.failures.length && cfgs.length < 100) { console.error("Error: " + r.failures[0]); process.exitCode = 1; next = queue.length; }
        feed();
      });
      child.on("exit", (code) => { if (code && code !== 0 && code !== null) { console.error(`worker exited ${code}`); process.exitCode = 1; } });
      feed();
    }
  });
  done.then(() => {
    results.sort((a, b) => cfgs.findIndex((c) => c.strategy === a.strategy && c.pickers === a.pickers && c.seed === a.seed && c.hours === a.hours) -
      cfgs.findIndex((c) => c.strategy === b.strategy && c.pickers === b.pickers && c.seed === b.seed && c.hours === b.hours));
    const label = (r) => `${r.strategy}/${r.pickers}P/seed=${r.seed}/${r.hours}h${r.packers ? `/${r.packers} stations` : ""}`;
    const failed = results.filter((r) => r.failures.length);
    const groups = new Map();
    for (const r of results) {
      const g = `${r.strategy}/${r.pickers}P/${r.hours}h`;
      const e = groups.get(g) || { runs: 0, failed: 0, g1: 0, g1b: 0, g1f: 0, w: 0, l: 0, v: 0, o: 0, b: 0, p: 0, c: 0, k: 0, j: 0, x: 0, d: 0, silentMax: 0, lines: 0, wait: 0, yields: 0, backstop: 0, retreats: 0, streak: 0 };
      e.yields += r.kpi.pickerVehicleYields || 0; e.backstop += r.kpi.vehicleCycleBackoffs || 0;
      e.retreats += r.kpi.forkliftRetreats || 0; e.streak = Math.max(e.streak, r.kpi.maxBackoffStreak || 0);
      e.runs++;
      if (r.failures.length) e.failed++;
      for (const f of r.failures) {
        const id = f.split(" ")[0];
        if (id === "G1") e.g1++; else if (id === "G1b") e.g1b++; else if (id === "G1f") e.g1f++;
        else if (id === "W") e.w++; else if (id === "L") e.l++; else if (id === "V") e.v++; else if (id === "O") e.o++; else if (id === "B") e.b++;
        else e[id.toLowerCase()]++;
      }
      e.silentMax = Math.max(e.silentMax, r.silentMax);
      e.lines += r.kpi.linesPerHour; e.wait += r.kpi.waitPct;
      groups.set(g, e);
    }
    console.log(`Liveness sweep${arg("rule", "") ? " (" + arg("rule", "") + ")" : ""}: ${results.length} runs, ${jobs} jobs, ${((Date.now() - t0) / 1000).toFixed(0)} s wall, ${results.reduce((n, r) => n + (r.cpuSec || 0), 0).toFixed(0)} s CPU in the runs`);
    console.log("  config                     runs  failed   G1  G1b  G1f    W    L    V    O    B    P    C    K    J    X    D  silent max s  mean lines/h  mean wait %  P-FL yields  cycle backoffs  retreats  max streak");
    for (const [g, e] of groups) {
      console.log(`  ${g.padEnd(25)} ${String(e.runs).padStart(5)} ${String(e.failed).padStart(7)} ${[e.g1, e.g1b, e.g1f, e.w, e.l, e.v, e.o, e.b, e.p, e.c, e.k, e.j, e.x, e.d].map((v) => String(v).padStart(4)).join(" ")} ` +
        `${e.silentMax.toFixed(2).padStart(13)} ${(e.lines / e.runs).toFixed(1).padStart(13)} ${(e.wait / e.runs).toFixed(1).padStart(12)} ${String(e.yields).padStart(12)} ${String(e.backstop).padStart(15)} ${String(e.retreats).padStart(9)} ${String(e.streak).padStart(11)}`);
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
    const jsonOut = arg("json", null);
    if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(results, null, 1));
    const minor = failed.filter((r) => r.silentMax <= 60 && r.failures.every((f) => /^[WOD] /.test(f)));
    const pass = minor.length === failed.length && minor.length <= results.length / 100;
    console.log(failed.length ? `\n${failed.length} of ${results.length} runs failed${minor.length ? `, ${minor.length} of them with W, O or D only` : ""}${pass ? ": within the 1% allowed for those" : ""}` : `\nALL ${results.length} runs live: no G1, G1b, G1f, silent stop, unlocked aisle, overlap, jump, overtake or repeated back-off`);
    process.exitCode = pass ? process.exitCode || 0 : 1;
  });
}
