"use strict";
// P17 and P18: check your orders, run trials, look back at them, prove that a saved one still repeats.
const { freeze, readTextInfo, TRIAL_SCHEMA, PARAMETERS, NOT_USED, RULES } = require("../lib/spec");
const { readOrders } = require("../lib/orders");
const { splitDays } = require("../lib/orderDay");
const { readingSentence, askSentence } = require("../lib/columns");
const { hhmm, clockMin, workdayOf } = require("../lib/question");
const PEOPLE_DAY = require("./people")[0].schema.properties;
const { runJob, versions, floor } = require("../lib/engine");
const { compare, verdict, GOOD, MEANING } = require("../lib/compare");
const { patch, runArms, finish, oneSeed, SEEDS } = require("../lib/experiment");
const { BUILT_IN, STUDY_LEVELS } = require("../lib/policy");
const { RANGE, CAD, UNSUPPORTED, BLOCK_KEYS, BLOCK_RULES } = require("../lib/layout");
const { RULES: WORK_RULES } = require("../../src/core/sim/planning/workRules");
const { KINDS } = require("../../src/core/sim/subsystems/disruptions");
const store = require("../lib/store");
const { report } = require("../lib/report");

const LIMITS = ["Starting stock, worker speeds and handling times are model values, not measurements of your warehouse.",
  "Differences between settings mean more than absolute numbers. A few seeds show a direction, not a guarantee."];
const readTrial = (id) => { const r = store.load(store.trialFile(id)); if (!r) throw Error(`no saved trial ${id}; see the history tool`); return r; };

module.exports = [{
  name: "describe", description: "What the lab can vary: model parameters with ranges and evidence grade, work rules, policies, layout parameters, disturbances, metrics.",
  schema: { type: "object", additionalProperties: false, properties: {} }, readOnly: true,
  run: () => ({ parameters: PARAMETERS, parametersWithoutEffect: [...NOT_USED], rules: { ...Object.fromEntries(Object.entries(WORK_RULES).map(([k, v]) => [k, Object.keys(v)])),
    facePolicy: ["original", "recorded-first"], packFlow: ["direct", "handled", "line"], other: RULES.filter((k) => !(k in WORK_RULES) && k !== "facePolicy" && k !== "packFlow") },
    policies: BUILT_IN, policyObservationLevels: STUDY_LEVELS, layout: { range: RANGE, cad: CAD, unsupported: UNSUPPORTED, block: { keys: BLOCK_KEYS, rules: BLOCK_RULES, forklifts: 0 } },
    disturbances: Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, { target: v.target ?? null, amount: v.amount ?? null, needsMinutes: !v.instant }])),
    metrics: Object.fromEntries(Object.entries(GOOD).map(([k, v]) => [k, (v > 0 ? "more is better" : "less is better") + (MEANING[k] ? ": " + MEANING[k] : "")])), versions: versions(), limits: LIMITS }),
}, {
  name: "check_orders", description: "Read an order file (CSV or Excel) without simulating: errors by line, how it will be interpreted, which SKUs the racks do not hold. A file of several days is cut to one day, as people does: the days are listed, with the day read (day, or which: largest, busiest, normal).", readOnly: true,
  fromFile: (file, { strategy, layout, day, which, start, cutoff, ...orders }) => ({ orders: { file, ...orders }, ...(strategy && { strategy }), ...(layout && { layout }), ...(day && { day }), ...(which && { which }), ...(start && { start }), ...(cutoff && { cutoff }) }),
  schema: { type: "object", additionalProperties: false, required: ["orders"], properties: { orders: TRIAL_SCHEMA.properties.orders, strategy: TRIAL_SCHEMA.properties.strategy, layout: TRIAL_SCHEMA.properties.layout,
    day: { type: "string", description: "A file of several days: read this day (YYYY-MM-DD)" }, which: { enum: ["largest", "busiest", "normal"], description: "Without day: the busiest day the engine takes (largest, default), the busiest, or the normal day (the median; needs 5 days)" },
    start: PEOPLE_DAY.start, cutoff: PEOPLE_DAY.cutoff } },
  run({ orders, strategy, layout, day, which, start, cutoff }, ctx) {
    if (!orders.file) throw Error("orders.file is required");
    const { job, inputs } = freeze({ orders, ...(strategy && { strategy }), ...(layout && { layout }) }, ctx.baseDir), { source, file, from, count, ...options } = job.orders;
    const info = readTextInfo(orders.file, ctx.baseDir), { encoding } = info;
    // One reader for the days (orderDay.js): the limit (50,000 rows, a row being one visit, as people and why run) holds for the day read, not for the file.
    // The day of work as people and why cut it (question.js): start and cutoff, or what the file's own hours say (docs/design/workday.md).
    const at = (name, v) => { if (v === undefined) return null; const m = v === "24:00" ? 1440 : clockMin(v); if (m === null) throw Error(`${name} "${v}" is not a clock time like 15:00`); return m; };
    const d = splitDays(inputs[file], { day, which: which ?? "largest", start: at("start", start), cutoff: at("cutoff", cutoff), columns: options.columns, dateOrder: options.dateOrder, sourceNote: info.note });
    const workday = workdayOf(d.workday, d.chosen ? d.chosen.orders : null, d.days.length <= 1);
    const days = { count: d.days.length, list: d.days.map(({ day: x, orders: o, lines, units, fits }) => ({ day: x, orders: o, lines, units, fits })), busiest: d.busiest, normal: d.normal, chosen: d.chosen, notes: d.notes };
    if (!d.ok && d.stage === "table") { // rows the reader refuses: its own report (it also checks the SKUs)
      const { waves, ...result } = readOrders(inputs[file], floor(job, inputs).warehouse, { ...options, countBy: "visits" });
      return { ...result, days, encoding: encoding ?? "UTF-8", waves: waves.slice(0, 5) };
    }
    if (!d.ok) return { ok: false, errors: d.errors, warnings: d.warnings, days, ...(workday && { workday }), encoding: encoding ?? "UTF-8", waves: [] };
    const { waves, ...result } = readOrders(d.text, floor(job, inputs).warehouse, { ...options, countBy: "visits" });
    // The clock of the day read: its first and last order, when the file has clock times.
    const clock = d.origin !== null && result.columns.time && !d.dateOnly ? { first: hhmm(Math.round(d.origin)), last: hhmm(Math.round(d.origin + result.summary.spanMin)) } : null;
    if (workday && workday.orders === null) workday.orders = result.summary.orders;
    const notes = [...new Set([...(d.readNotes ?? []), ...(result.notes ?? [])])]; // said in the reading line, not again in the warnings
    // "Every order has the same time" is the reader's sentence for a date without a clock: untrue when the orders were moved to the
    // start of the day of work (as people says, question.js fileSentences).
    const said = (w) => !notes.includes(w) && !(workday && /^Every order has the same time/.test(w));
    return { ...result, notes, readingText: readingSentence({ ...result, notes }), clock, ...(workday && { workday }), warnings: [...d.warnings.filter((w) => !result.warnings.includes(w)), ...result.warnings].filter(said), days, encoding: encoding ?? "UTF-8", waves: waves.slice(0, 5).map((w) => ({ id: w.id, atMin: w.atMin, orders: w.orders.length, lines: w.orders.reduce((n, o) => n + o.lines.length, 0) })) };
  },
}, {
  name: "run", description: "Simulate a shift, on several seeds, optionally against variants. Results are saved; asking again reuses finished trials.",
  schema: { type: "object", additionalProperties: false, properties: { name: { type: "string", maxLength: 80 }, trial: TRIAL_SCHEMA, seeds: SEEDS,
    variants: { type: "array", maxItems: 20, description: "Settings to compare with the trial: each a name and the trial fields it changes", items: { ...TRIAL_SCHEMA, required: ["name"] } } } },
  async run(input, ctx) {
    const trial = oneSeed(input.trial), seeds = input.seeds ?? [1, 2, 3], arms = [{ name: trial.name ?? "base", trial }, ...(input.variants || []).map((v) => ({ name: v.name, trial: patch(trial, oneSeed(v)) }))];
    if (new Set(seeds).size !== seeds.length) throw Error("seeds must differ");
    const { version, records, arms: ran } = await runArms(arms, seeds, ctx), rows = compare(ran, seeds), first = records.find((r) => r.status !== "error");
    return finish("run", input, { settings: rows, reading: rows.slice(1).map((r) => `${r.name}: ` + ["linesPerPickerHour", "orderLeadP90Min", "waitPct"].map((m) => `${m} ${verdict(r.metrics[m]?.change ?? { better: 0, worse: 0 })}`).join(", ")),
      orders: first?.orders ?? null, layout: first?.layout ?? null, limits: LIMITS }, records, version);
  },
}, {
  name: "history", description: "Saved results, newest first, or one of them in full (id), or one trial with its evidence (trial).", readOnly: true,
  schema: { type: "object", additionalProperties: false, properties: { id: { type: "string" }, trial: { type: "string" }, tool: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 500 } } },
  run({ id, trial, tool, limit = 20 }) {
    if (trial) { const { intervals, toteIntervals, orderClock, backlog, ...r } = readTrial(trial); return r; }
    if (id) { const r = store.readResult(id); if (!r) throw Error(`no saved result ${id}`); return { ...r, sameEngineNow: JSON.stringify(r.versions) === JSON.stringify(versions()) }; }
    const all = store.listResults().filter((r) => !tool || r.tool === tool);
    return { total: all.length, results: all.slice(0, limit), folder: store.home() };
  },
}, {
  name: "replay", description: "Run a saved trial again and check that it ends in exactly the same state. Also writes the file the browser can open, when the trial has no lab-only settings.",
  schema: { type: "object", additionalProperties: false, required: ["trial"], properties: { trial: { type: "string" } } },
  run({ trial }) {
    const saved = readTrial(trial), now = versions();
    if (JSON.stringify(saved.versions) !== JSON.stringify(now)) throw Error("this trial was made by another version of the engine or lab, so it cannot be repeated here; its saved numbers stay readable");
    const again = runJob(saved.job, store.readInputs(saved.job)), same = again.state === saved.state && JSON.stringify(again.checkpoint) === JSON.stringify(saved.checkpoint);
    const file = again.browserFile && store.save(store.at("browser", trial + ".json"), JSON.stringify({ ...again.browserFile, model: now.model, data: now.data, commit: "" }));
    return { trial, same, state: again.state, browserFile: file || null, ...(file ? { openWith: "실행 기록 · 비교 in the browser, or npm run reproduce -- <file>" } : { note: "The browser cannot show this trial: it uses lab-only settings (own orders, layout, parameters, policy or a fork)." }) };
  },
}, {
  name: "report", description: "Write a saved result, or the list of all results, as a page to open in a browser.",
  schema: { type: "object", additionalProperties: false, properties: { id: { type: "string" } } },
  run: ({ id }) => ({ page: report(id) }),
}];
module.exports.readTrial = readTrial;
