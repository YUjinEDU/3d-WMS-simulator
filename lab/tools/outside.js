"use strict";
// P26 and P27: an outside WMS at the controls, and an outside record of real work held against the model.
const { WmsSession, describeProtocol, CONFIG } = require("../lib/wms");
const { runTrials } = require("../lib/trials");
const { versions, runJob, intervals, floor } = require("../lib/engine");
const { freeze, TRIAL_SCHEMA, PARAMETERS, readText, sha } = require("../lib/spec");
const { parse, pickColumns, write } = require("../lib/csv");
const { patch, runArms, finish, oneSeed, SEEDS } = require("../lib/experiment");
const { mean, quantile, round } = require("../lib/stats");
const store = require("../lib/store");
const { readTrial } = require("./run");
const { STAMPS, checkStamp } = require("../lib/observed");
const STAMP = { enum: Object.keys(STAMPS), description: "Which moment of a simulated pick to compare: confirm (the WMS confirmation, default; can be held back and sent in bursts) or tote (the box went into the tote). Use tote when your log stamps each pick as it happens (a scan or a start time), confirm when it holds WMS confirmations." };

// ---------------------------------------------------------------- P26
// A session is its messages. They are saved, and a later call plays them again when the live session is not in memory.
const live = new Map();
function openSession(name, config, baseDir) {
  const file = store.at("sessions", store.safe(name) + ".json"), saved = store.load(file), now = versions(), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (saved && !same(saved.versions, now)) throw Error(`session ${name} was made by another version of the engine or lab; start a new one`);
  if (saved && config && !same(saved.config, config)) throw Error(`session ${name} exists with other settings`);
  const held = live.get(name);
  if (held && saved && held.data.messages.length === saved.messages.length && sha(JSON.stringify(held.data)) === sha(JSON.stringify(saved))) return held;
  const data = saved ?? { name, versions: now, baseDir, config: config ?? {}, messages: [] }, session = new WmsSession(data.config, data.baseDir);
  for (const m of data.messages) session.handle(m);
  const entry = { file, data, session };
  live.set(name, entry);
  return entry;
}
function sendTo(name, config, messages, baseDir) {
  const entry = openSession(name, config, baseDir), before = entry.session.answers.size, answers = [];
  for (const m of messages) {
    const answer = entry.session.handle(m), kept = entry.session.answers.size > before + answers.filter((a) => a.fresh).length;
    if (kept) entry.data.messages.push(m); // refused messages changed nothing
    answers.push({ answer, fresh: kept });
  }
  store.save(entry.file, JSON.stringify(entry.data));
  return { entry, answers: answers.map((a) => a.answer) };
}
const wms = {
  name: "wms", description: "Let an outside WMS run the floor by messages (orders, waves, staffing, time) and read back only what a WMS would know. Without messages: the protocol.",
  schema: { type: "object", additionalProperties: false, properties: { session: { type: "string", pattern: "^[\\w-]{1,60}$", description: "Name of the session; continues it if it exists" }, config: CONFIG,
    messages: { type: "array", maxItems: 1000, items: { type: "object" } }, saveTrial: { type: "boolean", description: "Also save the session so far as a trial for explain, futures and replay" } } },
  async run({ session, config, messages, saveTrial }, ctx) {
    if (!session) { if (messages || config || saveTrial) throw Error("session is required"); return describeProtocol(); }
    const { entry, answers } = sendTo(session, config, messages ?? [], ctx.baseDir), out = { session, time: entry.session.time, answers };
    if (saveTrial) {
      if (!entry.session.time) throw Error("nothing to save yet: advance time first");
      const { records: [r] } = await runTrials([entry.session.trial()], ctx);
      if (r.status === "error") throw Error(r.error);
      out.trial = r.key;
    }
    return out;
  },
};

// ---------------------------------------------------------------- P27
const FIELDS = { shift: ["shift", "근무조", "일자"], time: ["time_s", "seconds", "confirmed_at", "time", "확정시각", "시각"], worker: ["worker", "picker", "operator", "작업자"], wave: ["wave", "wave_id", "웨이브"], order: ["order_id", "order", "주문번호"], sku: ["sku", "상품코드"], location: ["location", "loc", "위치"] };
/** Pick confirmations as a WMS exports them. Times: seconds (time_s, seconds) or a clock/date time in any other column. */
function readLog(text, columns, warehouse) {
  const { header, rows } = parse(text), at = pickColumns(header, FIELDS, columns), errors = [], warnings = [], shifts = new Map(), seen = new Set(), { minutes } = require("../lib/csv");
  for (const f of ["time", "worker", "order", "sku"]) if (at[f] === undefined) throw Error(`observed log: no ${f} column in: ${header.join(", ")}`);
  const inSeconds = rows.every((r) => /^\d+(\.\d+)?$/.test(r.cells[at.time] || ""));
  let unknown = 0, repeats = 0;
  for (const { line, cells } of rows) {
    const get = (f) => (at[f] === undefined ? "" : cells[at[f]] || ""), time = inSeconds ? Number(get("time")) : minutes(get("time")) * 60, row = { time, worker: get("worker"), wave: get("wave"), order: get("order"), sku: get("sku"), location: get("location") };
    if (!Number.isFinite(time)) errors.push(`line ${line}: time "${get("time")}" is not readable`);
    for (const f of ["worker", "order", "sku"]) if (!row[f]) errors.push(`line ${line}: ${f} is empty`);
    if (warehouse && row.sku && !warehouse.all.has(row.sku)) unknown++;
    const key = JSON.stringify([get("shift"), ...cells]);
    if (seen.has(key)) repeats++;
    seen.add(key);
    const shift = get("shift") || "1";
    if (!shifts.has(shift)) shifts.set(shift, []);
    shifts.get(shift).push(row);
  }
  if (errors.length) throw Error(`observed log: ${errors.length} errors; ${errors.slice(0, 5).join("; ")}`);
  if (unknown) warnings.push(`${unknown} picks name SKUs this warehouse does not hold; they stand in for its SKUs by demand rank, so locations are not compared`);
  if (repeats) warnings.push(`${repeats} lines repeat an earlier line; each counts as one more pair`);
  for (const list of shifts.values()) { list.sort((a, b) => a.time - b.time); const t0 = list[0].time; for (const r of list) r.time -= t0; }
  return { shifts, warnings, byDemand: unknown > 0 };
}
const QS = Array.from({ length: 49 }, (_, i) => (i + 1) / 50), curve = (values) => { const s = [...values].sort((a, b) => a - b); return QS.map((q) => quantile(s, q)); };
// Average gap in seconds between two distributions, quantile by quantile (1-Wasserstein distance).
const distance = (a, b) => mean(QS.map((_, i) => Math.abs(a[i] - b[i])));
const shape = (values) => ({ count: values.length, p10: round(quantile(values, 0.1), 1), p50: round(quantile(values, 0.5), 1), p90: round(quantile(values, 0.9), 1), mean: round(mean(values), 1) });
// Only these move the time between picks enough to be seen in it. Walking speed, touch and scan time were tried and are not.
const FIT = ["searchTime", "interruptionProb", "interruptionMedian"];

const observed = {
  name: "observed", description: "Check a log of real pick confirmations, compare its pace with the model, and optionally fit one model parameter on some shifts and test it on the others.",
  schema: { type: "object", additionalProperties: false, required: ["file"], properties: { name: { type: "string" }, file: { type: "string", description: "CSV with time_s (or a clock time), worker, order_id, sku; shift separates days; wave keeps your waves" }, columns: { type: "object" }, trial: TRIAL_SCHEMA, seeds: SEEDS,
    parameter: { enum: FIT, description: "The one parameter to fit; leave out to compare only" }, values: { type: "array", minItems: 3, maxItems: 15, items: { type: "number" }, description: "Values to try (6 over its range, then closer)" },
    holdout: { type: "array", minItems: 1, items: { type: "string" }, description: "Shifts kept for testing (the last third)" }, stamp: STAMP } },
  async run(input, ctx) {
    const { parameter, columns } = input, seeds = input.seeds ?? [1, 2, 3], trial = oneSeed(input.trial), stamp = checkStamp(input.stamp ?? "confirm"), gapsOf = (r) => (stamp === "tote" ? r.toteIntervals : r.intervals);
    if (trial.orders || trial.release || trial.pickers || trial.hours) throw Error("orders, release, pickers and hours come from the log; leave them out of the trial");
    if (parameter && trial.parameters?.[parameter] !== undefined) throw Error(`${parameter} is being fitted; leave it out of trial.parameters`);
    const start = freeze(trial, ctx.baseDir), log = readLog(readText(input.file, ctx.baseDir), columns, floor(start.job, start.inputs).warehouse), names = [...log.shifts.keys()];
    const shifts = names.map((name) => {
      const picks = log.shifts.get(name), gaps = intervals(picks), workers = new Set(picks.map((p) => p.worker)).size;
      if (gaps.length < 30) throw Error(`shift ${name} has only ${gaps.length} intervals between picks; at least 30 are needed`);
      if (workers > 8) throw Error(`shift ${name} has ${workers} workers; the engine models up to 8 pickers`);
      const csv = write(["order_id", "sku", "wave"], picks.map((p) => [p.order, p.sku, p.wave])), file = store.save(store.at("derived", sha(csv).slice(0, 16) + ".csv"), csv);
      return { name, picks, gaps, curve: curve(gaps), trial: patch(trial, { orders: { file, ...(log.byDemand && { skuMapping: "by-demand" }) }, pickers: workers, hours: Math.min(24, Math.max(1, (picks.at(-1).time / 3600) * 2)) }), workers };
    });
    const hold = input.holdout ?? (parameter ? names.slice(-Math.max(1, Math.floor(names.length / 3))) : []);
    for (const h of hold) if (!names.includes(h)) throw Error(`no shift ${h} in the log (${names.join(", ")})`);
    const train = shifts.filter((s) => !hold.includes(s.name)), test = shifts.filter((s) => hold.includes(s.name)), records = [];
    if (parameter && (!train.length || !test.length)) throw Error("fitting needs at least two shifts: some to fit on, at least one to test on");
    let version;
    // One loss per shift and seed, so settings are compared like with like.
    const losses = async (list, values) => {
      const done = await runArms(values.flatMap((v) => list.map((s) => ({ name: s.name, trial: v === null ? s.trial : patch(s.trial, { parameters: { [parameter]: v } }) }))), seeds, ctx);
      version ??= done.version;
      if (JSON.stringify(version) !== JSON.stringify(done.version)) throw Error("the engine changed during the fit; run it again");
      records.push(...done.records);
      const bad = done.records.find((r) => r.status === "error");
      if (bad) throw Error(bad.error);
      return values.map((v, i) => { const arms = done.arms.slice(i * list.length, (i + 1) * list.length); return { value: v, runs: arms.map((a) => a.records), each: arms.flatMap((a, k) => a.records.map((r) => distance(list[k].curve, curve(gapsOf(r))))) }; });
    };
    const report = (list, result) => list.map((s, i) => ({ shift: s.name, workers: s.workers, distanceSec: round(mean(result.each.slice(i * seeds.length, (i + 1) * seeds.length))), observed: shape(s.gaps), simulated: shape(result.runs[i].flatMap(gapsOf)) }));
    const base = { log: { shifts: names.length, picks: [...log.shifts.values()].reduce((n, l) => n + l.length, 0), warnings: log.warnings }, stamp, measured: `seconds between one worker's successive picks (gaps over 10 min left out); simulated picks stamped at ${STAMPS[stamp]}` };
    const LIMITS = [...(stamp === "confirm" ? ["Simulated picks are stamped at the WMS confirmation; about 14% are held back and come in bursts. If your log stamps each pick as it happens, use stamp tote."] : []), "Orders are rebuilt from confirmed picks, so lines that were short in reality are missing.", "Work is released as fast as pickers take it, whatever the real release times were.", "The simulated crew has its own random pace per person; it is not your people."];
    if (!parameter) { const [now] = await losses(shifts, [null]); return finish("observed", input, { ...base, comparison: report(shifts, now), limits: LIMITS }, records, version); }

    const { min, max, default: usual } = PARAMETERS[parameter], digits = max - min < 2 ? 4 : 2, grid = (a, b, n) => Array.from({ length: n }, (_, i) => round(a + ((b - a) * i) / (n - 1), digits));
    for (const v of input.values ?? []) if (v < min || v > max) throw Error(`${parameter} must be from ${min} to ${max}`);
    const first = [...new Set([...(input.values ?? grid(min, max, 6)), usual])].sort((a, b) => a - b), tried = await losses(train, first), loss = (t) => mean(t.each), lowest = () => tried.reduce((a, b) => (loss(b) < loss(a) ? b : a));
    if (!input.values) { const i = first.indexOf(lowest().value); tried.push(...await losses(train, grid(first[Math.max(0, i - 1)], first[Math.min(first.length - 1, i + 1)], 6).filter((v) => !first.includes(v)))); }
    const best = lowest(), close = tried.filter((t) => { const d = t.each.map((x, i) => x - best.each[i]), m = mean(d), se = Math.sqrt(d.reduce((n, x) => n + (x - m) ** 2, 0) / Math.max(1, d.length - 1) / d.length); return m <= 2 * se || t === best; }).map((t) => t.value);
    const range = [Math.min(...close), Math.max(...close)], [asUsual, fitted] = await losses(test, [usual, best.value]), wins = fitted.each.filter((x, i) => x < asUsual.each[i]).length;
    const unclear = (range[1] - range[0]) / (max - min) > 0.6, edge = best.value === min || best.value === max;
    return finish("observed", input, { ...base, parameter, fitted: best.value, default: usual, equallyGood: range, curve: tried.sort((a, b) => a.value - b.value).map((t) => ({ value: t.value, distanceSec: round(loss(t), 3) })),
      trainedOn: train.map((s) => s.name), testedOn: test.map((s) => s.name), holdout: { withDefault: report(test, asUsual), withFitted: report(test, fitted), distanceDefaultSec: round(mean(asUsual.each)), distanceFittedSec: round(mean(fitted.each)), closerRuns: wins, runs: fitted.each.length },
      reading: unclear ? "This log does not settle the parameter: most values fit equally well. Keep the default." : mean(fitted.each) >= mean(asUsual.each) ? "The fitted value is not better than the default on the held-out shifts. Keep the default." :
        `On held-out shifts the fitted value is closer to the log than the default (${round(mean(fitted.each))} s against ${round(mean(asUsual.each))} s).` + (edge ? " It lies at the edge of its allowed range, so something else in the model may be off." : ""),
      limits: [...LIMITS, "Only one parameter moves. If another assumption is wrong, the fitted value absorbs that error."] }, records, version);
  },
};

const exportLog = {
  name: "export_log", description: "Write the pick confirmations of saved trials as a CSV log, one shift per trial, in the form the observed tool reads.",
  schema: { type: "object", additionalProperties: false, required: ["trials"], properties: { trials: { type: "array", minItems: 1, maxItems: 50, items: { type: "string" } }, stamp: STAMP } },
  run({ trials, stamp: asked }) {
    const stamp = checkStamp(asked ?? "confirm");
    const rows = [], now = JSON.stringify(versions());
    trials.forEach((id, i) => {
      const r = readTrial(id);
      if (JSON.stringify(r.versions) !== now) throw Error(`trial ${id} was made by another version of the engine or lab`);
      runJob(r.job, store.readInputs(r.job), (world) => { for (const p of world.picks(stamp)) rows.push([`S${i + 1}`, round(p.time), p.worker, p.wave, p.order, p.sku, p.location]); });
    });
    return { file: store.save(store.at("logs", `log-${sha(trials.join()).slice(0, 10)}${stamp === "tote" ? "-tote" : ""}.csv`), write(["shift", "time_s", "worker", "wave", "order_id", "sku", "location"], rows)), picks: rows.length, stamp, stamped: STAMPS[stamp], note: "Simulated, not observed. Use it to practise or to test whether a known value can be found again." };
  },
};
module.exports = [wms, observed, exportLog];
module.exports.sendTo = sendTo;
module.exports.readLog = readLog;
