"use strict";
// The only lab file that builds and steps the real simulator. A run is a job (spec.js) plus the text of its inputs.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const root = path.resolve(__dirname, "../..");
const { WarehouseSim, buildHeadlessLayout, unitLedger } = require("../../src/core/sim");
const { buildDefaultParams } = require("../../src/core/sim/parameters");
const { engineOptions } = require("../../src/core/session/scenario");
const { Recording, checkpoint } = require("../../src/core/session/recording");
const { RunLog } = require("../../src/core/session/runLog");
const { createMovementWatch } = require("../../scripts/lib/movementWatch");
const { stateDigest } = require("../../scripts/research/sim_clone");
const { recordPlacements } = require("./observed");
const { OrderClock } = require("./orderClock");
const { orderOutcomes } = require("../../src/core/session/orderOutcome");
const { readOrders, engineWaves } = require("./orders");
const { compileLayout, compileBlock, isBlock, geometryProblems } = require("./layout");
const { loadUserPolicy, builtIn } = require("./policy");
const { quantile, round } = require("./stats");

const KIND = { P: "a picker", FL: "a reach truck", DS: "the dock truck", PK: "a packer" };
const cause = (reason) => reason.replace(/\b(P|FL|DS|PK)\d*\b/g, (_, k) => KIND[k]); // the same cause with another worker in it is one cause
const DT = 0.25, PER_MIN = 240;
const DATASET_WAVES = 3000; // first weeks of the dataset only; its later part holds study 1's validation and test days
const raw = (name) => JSON.parse(fs.readFileSync(path.join(root, "data", name), "utf8"));
let files = null;
const dataset = () => (files ??= { footwear: raw("footwear.json"), cad: raw("cad_layout.json"), waves: raw("waves.json") });

// Which code made a run: the engine and its data as scripts/model_version.js sees them, plus the lab files and
// observers that shape a record.
const SHAPING = ["lab/lib/engine.js", "lab/lib/orders.js", "lab/lib/csv.js", "lab/lib/layout.js", "lab/lib/policy.js", "lab/lib/observed.js", "lab/lib/orderClock.js", "lab/lib/stats.js", "src/core/session/runLog.js",
  "src/core/session/findings.js", "src/core/session/orderOutcome.js", "scripts/lib/movementWatch.js", "scripts/research/sim_clone.js",
  "src/core/sim/planning/studyArms.js", "src/core/sim/planning/predictors.js", "research/study1/tuned_matched.json"];
function versions() {
  const key = require.resolve("../../scripts/model_version");
  delete require.cache[key]; // it hashes the files when loaded, and they may have changed since
  const { model, data } = require(key), h = createHash("sha256");
  for (const f of SHAPING) h.update(f).update("\0").update(fs.readFileSync(path.join(root, f), "utf8").replace(/\r\n/g, "\n")).update("\0");
  return { model, data, lab: h.digest("hex") };
}

// A block may hold the file's own products (layout.placement, lab/lib/roomFill.js): product p is the engine's ref p with no
// size, its stock key "p|". The orders are then read against those products and nothing is mapped (ordersFor).
const ownKey = (p) => p + "|";
function floor(job, inputs) {
  const d = dataset();
  let data = d.footwear, cad = d.cad, report = null, layout = null;
  const placement = isBlock(job.layout) && typeof job.layout.placement === "string" ? JSON.parse(inputs[job.layout.placement] ?? "null") : null;
  if (isBlock(job.layout) && job.layout.placement !== undefined && !placement) throw Error("layout: placement names an input that is not there");
  if (placement) {
    ({ data, layout, report } = compileBlock([], {}, job.strategy, job.layout, job.packers, placement));
    const all = new Set(data.refs);
    return { data, cad, report, layout, warehouse: { all, face: all, demand: {}, own: true } };
  }
  if (isBlock(job.layout)) ({ data, layout, report } = compileBlock(data.refs, d.waves.demand, job.strategy, job.layout, job.packers));
  else if (job.layout) ({ data, cad, report } = compileLayout(data, cad, job.strategy, d.waves.demand, { ...job.layout, ...(job.layout.slotting && { slotting: inputs[job.layout.slotting] }) }));
  const all = new Set(), face = new Set();
  for (const l of data.locations) for (const [r, size] of data.strategies[job.strategy][l.id].cells) {
    all.add(`${data.refs[r]}|${size}`);
    if (l.level <= 2) face.add(`${data.refs[r]}|${size}`);
  }
  return { data, cad, report, layout, warehouse: { all, face, demand: d.waves.demand } };
}

const minuteOf = (stamp) => Number(stamp.slice(11, 13)) * 60 + Number(stamp.slice(14, 16));
// One day of the dataset with its own times, counted from its first wave.
function datasetDay(day) {
  const { skus, waves: all } = dataset().waves, isDay = (w) => w[1].slice(0, 10) === day, waves = all.slice(0, DATASET_WAVES).filter(isDay);
  if (!waves.length || all.slice(DATASET_WAVES).some(isDay)) {
    const last = all[DATASET_WAVES][1].slice(0, 10);
    throw Error(`orders: no waves on ${day} that the lab may use; it has the working days from ${all[0][1].slice(0, 10)} up to, not including, ${last}`);
  }
  const start = minuteOf(waves[0][1]);
  return { skus, waves, times: waves.map((w) => minuteOf(w[1]) - start), report: { columns: { time: "wave timestamp" },
    summary: { source: "public dataset", day, waves: waves.length, lines: waves.reduce((n, w) => n + w[2].length, 0), firstWave: waves[0][1].slice(11), lastWave: waves.at(-1)[1].slice(11) },
    assumptions: ["Minute 0 is the first wave of the day. The timestamp is when a wave was created, in whole minutes; the dataset does not say when it was picked.",
      "The dataset has no shift hours: the same people are there from the first wave to the end of the run."] } };
}

function ordersFor(job, inputs, warehouse) {
  const d = dataset();
  if (job.orders.source === "external") return { skus: [], waves: [], times: [], report: null };
  if (job.orders.day !== undefined) return datasetDay(job.orders.day);
  if (job.orders.source === "dataset") {
    // Unlimited keeps the full list, as the browser does (an order's line count spans all waves); releases stop at DATASET_WAVES.
    const { from = 0, count } = job.orders, waves = from || count ? d.waves.waves.slice(Math.min(from, DATASET_WAVES), Math.min(from + (count ?? Infinity), DATASET_WAVES)) : d.waves.waves.slice();
    if (!waves.length) throw Error(`orders: the lab uses dataset waves 0 to ${DATASET_WAVES - 1}`);
    return { skus: d.waves.skus, waves, times: null, report: { summary: { source: "public dataset", waves: waves.length }, assumptions: ["Waves keep the dataset's order; its dates are not used."] } };
  }
  const { source, file, from = 0, count = Infinity, ...options } = job.orders;
  if (warehouse.own && options.skuMapping === "by-demand") throw Error('orders: skuMapping "by-demand" has nothing to map: the shelves hold the file\'s own products (layout.placement). Leave it out (question.js open() takes the room\'s warehouse, roomFill.js fill.warehouse)');
  const read = readOrders(inputs[file], warehouse, { ...options, countBy: job.rules?.lineRule === "visit" ? "visits" : "units" }); // the size limit counts what the engine expands
  if (!read.ok) throw Error("orders: " + read.errors.join("; "));
  const { waves: read0, ...report } = read, t0 = 0;
  // Own products: the engine's keys are "p|" (floor above); the reader saw the products as the file writes them.
  const all = warehouse.own ? read0.map((w) => ({ ...w, orders: w.orders.map((o) => ({ ...o, lines: o.lines.map(ownKey) })) })) : read0;
  const used = all.slice(from, from + count), start = used[0]?.atMin ?? t0;
  if (!used.length) throw Error(`orders: no waves from ${from}; the file has ${all.length}`);
  const orderMin = new Map(used.flatMap((w) => w.orders.map((o) => [String(o.id), o.atMin - start]))); // an order's own time, from minute 0
  return { ...engineWaves(used), times: used.map((w) => w.atMin - start), orderMin, report: { ...report, summary: { ...report.summary, wavesUsed: used.length } } };
}

// The clock's part in the release of waves: one command per wave, "release", or "arrive" when it then waits for a free picker.
const HOLDS = ["recorded", "arrivals"]; // the modes in which a wave is unknown to the engine before its time
function releases(job, orders) {
  if (job.release.mode === "asap" || job.release.mode === "manual") return [];
  if (HOLDS.includes(job.release.mode)) {
    if (!orders.report.columns.time) throw Error(`release "${job.release.mode}" needs a time column in the orders`);
    return orders.times.map((min) => ({ tick: Math.round(min * PER_MIN), type: job.release.mode === "recorded" ? "release" : "arrive" })).filter((c) => c.tick < job.endTick);
  }
  const out = [];
  let lines = 0;
  for (const w of orders.waves.slice(0, DATASET_WAVES)) {
    const tick = Math.round((lines / job.release.linesPerHour) * 60 * PER_MIN);
    if (tick >= job.endTick) break;
    out.push({ tick, type: "release" });
    lines += w[2].length;
  }
  if (out.length === DATASET_WAVES) throw Error("release rate needs more waves than the lab may use; shorten the run or lower linesPerHour");
  return out;
}

class World {
  constructor(job, inputs = {}) {
    this.job = job;
    const { data, cad, report, layout, warehouse } = floor(job, inputs);
    const orders = ordersFor(job, inputs, warehouse);
    Object.assign(this, { orders, warehouse, layoutReport: report, refs: data.refs });
    const options = engineOptions({ strategy: job.strategy, pickers: job.pickers, packers: job.packers, forklifts: job.forklifts, seed: job.seed, stockSeed: job.stockSeed,
      rngMode: "isolated", dispatchPolicy: "shipped", freezePlan: false, fifoBatch: false, settings: { ...job.rules, autoRelease: ["asap", "arrivals"].includes(job.release.mode) } });
    Object.assign(options.realism, job.parameters);
    const made = typeof job.policy === "string" ? builtIn(job.policy, buildDefaultParams(options.realism)) : loadUserPolicy(inputs[job.policy.source], job.policy.file);
    this.policyStats = made.stats || null;
    this.sim = new WarehouseSim({ ...(layout || buildHeadlessLayout(data, job.strategy, cad)), refs: data.refs, demand: warehouse.demand, waves: orders.waves, skus: orders.skus, ...options, dispatchPolicy: made.policy });
    if (job.layout) {
      const problems = geometryProblems(this.sim);
      if (problems.length) throw Error("layout not supported by the engine: " + problems.join("; "));
    }
    // Held back, or replenishment, which looks one or two waves ahead, would know orders nobody has placed yet.
    this.toCome = [];
    if (HOLDS.includes(job.release.mode)) [this.toCome, this.sim.waves] = [this.sim.waves.slice(), []];
    this.placed = recordPlacements(this.sim); // tote stamp of each pick, for observed and export_log
    this.recording = new Recording(this.sim, job.strategy);
    this.log = new RunLog(this.sim, { maxWaits: 1 });
    // Where each order's time went (orderClock.js). Only for own orders released as they arrive or at once: its rule
    // "not released yet = waiting for a free picker" does not hold when a clock or a person releases the waves.
    this.clock = job.orders.source === "csv" && ["arrivals", "asap"].includes(job.release.mode) ? new OrderClock(this.sim, orders.orderMin ?? null) : null;
    this.watch = createMovementWatch({ gridlockSec: 600 });
    this.background = false;
    this.edges = new Map(); // waiter, blocker, cause -> seconds
    this.chains = [];
    this.backlog = [];      // each minute: lines released, picked, short
    this.releasedLines = 0;
    this.countedWaves = 0;
    this.staff = { pickers: 0, packers: 0 }; // staffed seconds
  }

  issue({ type, value }) {
    if (type === "externalWave") return this.externalWave(value);
    if (type === "background" || type === "foreground") this.background = type === "background";
    const come = type === "release" || type === "arrive" ? this.toCome.splice(0, 1) : type === "disrupt" && value.kind === "burst" ? this.toCome.splice(0, value.amount) : []; // a burst: they come early
    this.sim.waves.push(...come);
    this.clock?.arrive(come, this.sim.tickCount);
    if (type === "arrive") return undefined;
    return this.recording.issue(this.sim, type, value);
  }

  // An outside WMS's wave: the engine reads waves only from its own list, so the wave joins the end of it.
  externalWave({ waveId, orders }) {
    const s = this.sim, idx = [];
    for (const o of orders) {
      for (const sku of o.lines) { let i = s.skus.indexOf(sku); if (i < 0) i = s.skus.push(sku) - 1; idx.push(i); }
      s.orderTotalLines.set(o.id, o.lines.length);
      s.orderLines.set(o.id, o.lines.length);
    }
    s.waves.push([waveId, "", idx, orders.map((o) => [o.id, o.lines.length])]);
    this.recording.issue(s, "release");
    this.recording.commands.pop();
    this.recording.commands.push({ tick: s.tickCount, type: "externalWave", value: { waveId, orders } });
  }

  // The future's own luck: every random stream restarts from another seed. Stock, people and floor stay as they are.
  reseed(seed) {
    this.sim.streams.seed = seed;
    this.sim.streams.records.clear();
  }

  step() {
    const s = this.sim, auto = s.config.autoRelease;
    if (this.background) s.config.autoRelease = false; // as session/recording.js plays a run made in a hidden browser tab
    s.step(DT);
    if (this.background) s.config.autoRelease = auto;
    this.log.observe(s);
    this.clock?.observe(s, this.log);
    this.watch.tick(s, DT);
    this.staff.pickers += s.pickerCount * DT;
    this.staff.packers += s.packStationCount * DT;
    for (const w of this.log.current.values()) {
      const key = `${w.id}\0${w.blockedBy ?? ""}\0${cause(w.reason) || "not recorded"}`;
      this.edges.set(key, (this.edges.get(key) || 0) + DT);
      if (w.seconds === 30) this.chains.push({ atMin: round(s.simTime / 60, 1), zone: w.zone, ...this.log.trace(w.id) });
    }
    for (; this.countedWaves < s.waveCursor; this.countedWaves++) this.releasedLines += s.waves[this.countedWaves][2].length;
    if (s.tickCount % PER_MIN === 0) {
      s.traffic.verifyInvariants();
      this.backlog.push([this.releasedLines, s.trueInventory.kpi.picked, s.trueInventory.kpi.short]);
    }
  }

  // Nothing more can happen: every released order packed, or found short in full, or held at packing (nothing
  // releases such a hold), and nothing left to release. Which orders were never packed: orderOutcome in the record.
  finished() {
    const s = this.sim;
    if (this.toCome.length || s.waveCursor < s.waves.length || s.pendingBatches.length || s.activeWaves.size) return false;
    for (const so of s.wms.salesOrders.values()) if (so.status === "OPEN" ? !s.wms.isOrderResolved(so) || so.pickedQty > 0 : so.status === "PICKED") return false;
    return true;
  }

  totals() {
    const k = this.sim.trueInventory.kpi, m = this.sim.wms.metrics, t = this.sim.timeSplit;
    return { sec: this.sim.simTime, picked: k.picked, short: k.short, packed: m.ordersPacked, shipped: m.ordersShipped, released: m.ordersReleased,
      wait: t.wait, active: t.travel + t.search + t.pick + t.setup + t.other + t.wait, pickerSec: this.staff.pickers, packerSec: this.staff.packers };
  }

  metrics(from) {
    const s = this.sim, now = this.totals(), d = Object.fromEntries(Object.keys(now).map((k) => [k, now[k] - from[k]]));
    const leads = [...s.wms.salesOrders.values()].filter((o) => o.packedAt !== null && o.packedAt > from.sec).map((o) => (o.packedAt - o.releasedAt) / 60);
    const hours = d.sec / 3600, labour = (d.pickerSec + d.packerSec + d.sec * s.forkliftCount) / 3600, plans = [...s.issuedPlans.values()].flat().map((p) => p.plan);
    const stops = plans.reduce((n, p) => n + p.stops.length, 0), per = (x, y, n = 2) => (y > 0 ? round(x / y, n) : null);
    return {
      hours: round(hours, 3), pickedLines: d.picked, shortLines: d.short, shortPct: per(100 * d.short, d.picked + d.short),
      linesPerHour: per(d.picked, hours), linesPerPickerHour: per(d.picked, d.pickerSec / 3600), labourHours: round(labour, 3), linesPerLabourHour: per(d.picked, labour),
      ordersReleased: d.released, ordersPacked: d.packed, ordersShipped: d.shipped, orderLeadP50Min: leads.length ? round(quantile(leads, 0.5)) : null,
      orderLeadP90Min: leads.length ? round(quantile(leads, 0.9)) : null, waitPct: per(100 * d.wait, d.active), waitHours: round(d.wait / 3600, 3),
      plannedMetresPerLine: per(plans.reduce((n, p) => n + p.totalDistance, 0), stops), backlogLines: Math.max(0, this.releasedLines - now.picked - now.short),
      finishedAtMin: this.doneAt ?? null, lastPickAtMin: lastPick(s),
    };
  }

  // Who waited for whom and why, from the engine's own wait records; and how evenly the work fell.
  evidence() {
    const { log, sim } = this, name = (m) => [...m].map(([id, r]) => ({ id: id || "not recorded", seconds: round(r.seconds), times: r.count })).sort((a, b) => b.seconds - a.seconds);
    const edges = [...this.edges].map(([k, seconds]) => { const [waiter, blocker, why] = k.split("\0"); return { waiter, blocker: blocker || null, cause: why, seconds: round(seconds) }; }).sort((a, b) => b.seconds - a.seconds);
    const causes = new Map();
    for (const e of edges) causes.set(e.cause, (causes.get(e.cause) || 0) + e.seconds);
    const lines = new Map(), active = new Map();
    for (const id of sim.wms.confirmTimes.keys()) { const who = sim.wms.pickBatches.get(sim.wms.pickTasks.get(id).batchId).actorId; lines.set(who, (lines.get(who) || 0) + 1); }
    for (const m of log.exposure.minutes) for (const [id, n] of Object.entries(m.active)) active.set(id, (active.get(id) || 0) + n);
    const pickers = [...active].sort().map(([id, sec]) => ({ id, lines: lines.get(id) || 0, activeMin: round(sec / 60, 1), waitMin: round((log.by.actor.get(id)?.seconds || 0) / 60, 1),
      linesPerActiveHour: round((lines.get(id) || 0) / (sec / 3600), 1), speedFactor: round(sim.pickers.find((p) => p.id === id).walkFactor, 2) }));
    return {
      waits: { totalSec: round(log.total), byCause: [...causes].map(([why, seconds]) => ({ cause: why, seconds: round(seconds) })).sort((a, b) => b.seconds - a.seconds),
        byZone: name(log.by.zone), byBlocker: name(log.by.blocker), byWaiter: name(log.by.actor), edges: edges.slice(0, 200),
        chains: this.chains.sort((a, b) => b.path.length - a.path.length).slice(0, 40), chainCount: this.chains.length, longest: log.long.slice().sort((a, b) => b.seconds - a.seconds).slice(0, 20)
          .map((w) => ({ worker: w.id, startMin: round(w.start / 60, 1), seconds: w.seconds, zones: w.zones, blockers: w.blockers, reason: w.reason })) },
      workload: { pickers, packers: sim.packStations.filter((p) => p.ordersPacked || p.enabled).map((p) => ({ id: p.id, orders: p.ordersPacked, pairs: p.unitsPacked, busyMin: round(p.busyTime / 60, 1) })) },
    };
  }

  // What a WMS would hold about finished picks: time, worker, order, SKU, location. stamp: "confirm" (the WMS
  // confirmation) or "tote" (the box went into the tote); lab/lib/observed.js.
  picks(stamp = "confirm") {
    const { confirmTimes, pickTasks, pickBatches } = this.sim.wms;
    const own = this.warehouse.own; // the file's own products: "p|" is shown as p
    return [...confirmTimes].map(([id, time]) => { const t = pickTasks.get(id), b = pickBatches.get(t.batchId); return { time: stamp === "tote" ? this.placed.get(id) ?? time : time, worker: b.actorId, wave: b.waveId, order: t.soId, sku: own ? t.skuKey.slice(0, -1) : t.skuKey, location: t.locId }; })
      .sort((a, b) => a.time - b.time || (a.worker < b.worker ? -1 : a.worker > b.worker ? 1 : 0));
  }

  outcome(from) {
    const { sim, watch } = this, closure = unitLedger(sim, { ages: false }).closure;
    const gridlock = Boolean(watch.g1 && watch.g1.recoveredAt === null), stalled = watch.episodes.filter((e) => e.end === null).map((e) => e.agent);
    const result = checkpoint(sim), state = stateDigest(sim).all;
    return {
      // Same reading as study 1: gridlock not recovered, or a picker still stuck at the end. Such a run stays in the results.
      status: gridlock || stalled.length ? "stuck" : "ok", stuck: { gridlock, pickers: stalled }, ledgerClosure: closure, finished: this.finished(),
      metrics: this.metrics(from), evidence: this.evidence(), backlog: this.backlog, intervals: intervals(this.picks()), toteIntervals: intervals(this.picks("tote")),
      orderClock: this.clock ? this.clock.result(sim.tickCount, DT) : null,
      // Every order the run was given: packed, or named with why not (src/core/session/orderOutcome.js); 50 listed.
      orderOutcome: orderOutcomes(sim, undefined, 50),
      policy: this.policyStats, endTick: sim.tickCount, checkpoint: result, state,
      disruptions: (sim.disruptions?.list || []).map((e) => ({ kind: e.kind, target: e.target ?? null, state: e.state, affected: e.affected })),
      commands: this.recording.commands.slice(),
    };
  }
}

// When the last pick confirmation of the run was applied, in minutes; null without one.
function lastPick(sim) {
  let last = -Infinity;
  for (const t of sim.wms.confirmTimes.values()) if (t > last) last = t;
  return Number.isFinite(last) ? round(last / 60) : null;
}

// Seconds between one worker's successive pick confirmations. Longer than gapSec is a break or a new trip.
function intervals(picks, gapSec = 600) {
  const last = new Map(), out = [];
  for (const p of picks) {
    const gap = p.time - (last.get(p.worker) ?? -Infinity);
    if (gap <= gapSec) out.push(round(gap));
    last.set(p.worker, p.time);
  }
  return out;
}

/** Runs one job. onEnd(world) sees the finished simulator, for callers that need more than the record. */
// onStep(world): called after every step, to read the run as it happens (trace.js); it must change nothing.
function runJob(job, inputs = {}, onEnd, onStep) {
  const world = new World(job, inputs), { sim } = world, fork = job.fork;
  const commands = [...job.commands, ...releases(job, world.orders)].sort((a, b) => a.tick - b.tick), later = fork ? fork.commands : [];
  let next = 0, nextLater = 0, from = world.totals(), forkState = null;
  for (;;) {
    while (commands[next]?.tick === sim.tickCount) world.issue(commands[next++]);
    if (fork && sim.tickCount === fork.tick) {
      forkState = { tick: fork.tick, state: stateDigest(sim).all, checkpoint: checkpoint(sim) };
      if (fork.reseed !== null) world.reseed(fork.reseed);
      if (sim.stepping) world.issue({ type: "continuous" });
      if (world.background) world.issue({ type: "foreground" });
    }
    while (fork && later[nextLater]?.tick === sim.tickCount) world.issue(later[nextLater++]);
    if (sim.tickCount === (fork ? fork.tick : job.warmupTick)) from = world.totals();
    if (sim.tickCount >= job.endTick) break;
    if (job.stopWhenDone && sim.tickCount % 40 === 0 && sim.tickCount && next === commands.length && nextLater === later.length && world.finished()) {
      world.doneAt = round(sim.simTime / 60);
      break;
    }
    world.step();
    if (onStep) onStep(world);
  }
  const record = { ...world.outcome(from), fork: forkState, orders: world.orders.report, layout: world.layoutReport };
  // A run the browser can open: same meaning as its own files only without the lab's extras.
  if (job.orders.source === "dataset" && Object.keys(job.orders).length === 1 && !job.layout && !fork && job.policy === "shipped" && !Object.keys(job.parameters).length)
    record.browserFile = { format: "warehouse-run/1", initial: world.recording.initial, commands: record.commands, endTick: record.endTick, result: record.checkpoint };
  if (onEnd) onEnd(world);
  return record;
}
module.exports = { World, runJob, versions, intervals, floor, dataset, DT, PER_MIN, DATASET_WAVES };
