"use strict";
// "Why are we late?" The thin part: read the file and the day as the people tool does, run the crew the user has on the
// same seeds, run what why.js asks for, word what it decides (whyWords.js).
const { freeze, readTextInfo, sha } = require("../lib/spec");
const { DEFAULTS } = require("../lib/orders");
const { floor } = require("../lib/engine");
const { runTrials } = require("../lib/trials");
const { finish, patch, SEEDS } = require("../lib/experiment");
const { summarize, nextTrials, decide, RULE } = require("../lib/why");
const { render, text, words } = require("../lib/whyWords");
const { oneDay, readTimes, clockMin, hhmm, itemSpace } = require("./people");
const store = require("../lib/store");
const { VISIT_UNIT_SEC } = require("../../src/core/sim/subsystems/picking");
const PEOPLE = require("./people")[0];

const WHY = {
  name: "why", description: "Why are orders late, and what would help? Give an order file and your crew; optional deadline. Tests each suspected cause by running the change on the same seeds.",
  fromFile: (file, fields) => ({ file, ...fields }),
  schema: { type: "object", additionalProperties: false, required: ["file"], properties: {
    file: PEOPLE.schema.properties.file, deadline: PEOPLE.schema.properties.deadline, start: PEOPLE.schema.properties.start, day: PEOPLE.schema.properties.day,
    pickers: { type: "integer", minimum: 1, maximum: 8, description: "Pickers on shift (4)" }, packers: { ...PEOPLE.schema.properties.packers, description: "Packers on shift (4)" },
    seeds: { ...SEEDS, minItems: RULE.minSeeds, description: "Tries with different luck, at least 3 (1, 2, 3)" },
    skuMapping: PEOPLE.schema.properties.skuMapping, columns: PEOPLE.schema.properties.columns,
    linesPerWave: PEOPLE.schema.properties.linesPerWave, waveWindowMin: PEOPLE.schema.properties.waveWindowMin, unitSec: PEOPLE.schema.properties.unitSec,
    itemSize: PEOPLE.schema.properties.itemSize,
    lang: { enum: ["en"], description: "Language of the answer" } } },
  async run(input, ctx) {
    const seeds = input.seeds ?? [1, 2, 3], pickers = input.pickers ?? 4, packers = input.packers ?? 4;
    if (new Set(seeds).size !== seeds.length) throw Error("seeds must differ");
    for (const s of seeds) freeze({ seed: s }); // refuses the study's reserved seeds
    // The file, the day and the clock exactly as the people tool reads them, so both answers run the same shifts.
    const start = input.start === undefined ? null : clockMin(input.start);
    if (input.start !== undefined && start === null) throw Error(`start "${input.start}" is not a clock time like 08:00`);
    const size = itemSpace(input), options = { ...(input.columns && { columns: input.columns }), ...(input.skuMapping && { skuMapping: input.skuMapping }),
      linesPerWave: size.linesPerWave, waveWindowMin: input.waveWindowMin ?? DEFAULTS.waveWindowMin };
    const { text: original, encoding } = readTextInfo(input.file, ctx.baseDir), { warehouse } = floor({ strategy: "CLASS-BASED", layout: null }, {});
    const first = readTimes(original, warehouse, options), timeColumn = first.read.columns.time ?? null;
    const day = timeColumn ? oneDay(original, first.read.columns, { day: input.day, start }) : { text: original, changed: false, origin: start, clamped: 0, dateOnly: false, day: null };
    if (!timeColumn && input.day) throw Error("day needs a time column with dates; this file has no time column");
    const { read } = day.changed ? readTimes(day.text, warehouse, first.mapping ? { ...options, skuMapping: "by-demand" } : options) : first, mapping = first.mapping;
    let file = input.file, baseDir = ctx.baseDir;
    if (day.changed) { file = store.save(store.at("inputs", sha(day.text)), day.text); baseDir = process.cwd(); }
    const w0 = read.waves[0].atMin, lastArrival = timeColumn ? read.waves.at(-1).atMin - w0 : 0;
    if (day.origin !== null && timeColumn && !day.dateOnly) day.origin += w0;
    let deadlineMin = null;
    if (input.deadline !== undefined) {
      if (typeof input.deadline === "number" || /^\d+(\.\d+)?$/.test(input.deadline)) deadlineMin = Number(input.deadline);
      else {
        const c = clockMin(input.deadline);
        if (c === null) throw Error(`deadline "${input.deadline}" is not a clock time like 11:30 or a number of minutes`);
        if (day.origin === null) throw Error(`the file has no clock times, so "${input.deadline}" has no meaning yet: give start (e.g. 08:00), or the deadline in minutes after the start`);
        deadlineMin = c - day.origin;
      }
      if (!(deadlineMin > 0)) throw Error(`the deadline ${input.deadline} is not after the first pick trip${day.origin === null ? "" : ` at ${hhmm(day.origin)}`}`);
    }
    const pairsIn = read.waves.reduce((n, w) => n + w.orders.reduce((x, o) => x + o.lines.length, 0), 0), hours = Math.min(24, Math.ceil(lastArrival / 60 + Math.max(8, pairsIn / 150)));
    const base = { orders: { file, ...options, ...(mapping && { skuMapping: "by-demand" }) }, release: { mode: timeColumn ? "arrivals" : "asap" }, packers, hours, forklifts: 0, pickers,
      rules: { stockRule: "enough", lineRule: "visit", ...(input.unitSec !== undefined && { unitSec: input.unitSec }), ...(size.unitsPerBox !== 1 && { unitsPerBox: size.unitsPerBox }) } }; // as the people tool: a row is one visit
    const question = { seeds, pickers, packers, deadlineMin, linesPerWave: options.linesPerWave, waveWindowMin: options.waveWindowMin, namedWaves: read.columns.wave !== undefined };

    const seen = [], records = [];
    let version = null;
    for (let next = nextTrials(question, seen); next.length; next = nextTrials(question, seen)) {
      const frozen = next.map((t) => freeze({ ...patch(base, t.patch), seed: t.seed }, baseDir));
      const before = records.length, done = await runTrials(frozen, { ...ctx, onProgress: (n) => ctx.onProgress?.(before + n, before + frozen.length) });
      version = done.version;
      done.records.forEach((r, i) => { records.push(r); seen.push({ arm: next[i].arm, seed: next[i].seed, summary: summarize(r) }); });
    }
    const decision = decide(question, seen), w = words(input.lang), k = day.origin !== null, at = (min) => (k ? w.clock(day.origin + min) : w.duration(min));
    const assumptions = [w.stock, w.layout, ...(day.day ? [w.day(day.day.used, day.day.by, day.day.all)] : []),
      day.dateOnly ? w.dateOnly(timeColumn) : timeColumn ? w.timesFrom(timeColumn, at(0)) : w.noTimes(input.start ?? null),
      ...(day.clamped ? [w.startClamp(input.start, day.clamped)] : []), ...(mapping ? [w.mapping] : []), ...(encoding ? [w.encoding(encoding)] : []),
      ...read.warnings.filter((x) => !/^No time column|^Orders span/.test(x)), ...(read.columns.qty !== undefined ? [w.units(input.unitSec ?? VISIT_UNIT_SEC, input.unitSec !== undefined)] : []), w.space(size.itemSize, size.unitsPerBox), w.waves(options.linesPerWave, options.waveWindowMin, size.unitsPerBox)];
    const said = render(decision, { origin: day.origin, question, assumptions }, input.lang);
    const output = { answer: said.answer, causes: said.causes, table: said.table, moment: said.moment, problems: said.problems, assumptions: said.assumptions,
      decision: { ...decision, deadlineMin, originClock: day.origin === null ? null : hhmm(day.origin) }, orders: { ...read.summary, wavesUsed: read.waves.length, columns: read.columns, day: day.day },
      trials: seen.map((t, i) => ({ arm: t.arm, seed: t.seed, id: records[i].key ?? null, status: t.summary.status })) };
    const answer = finish("why", input, output, records, version);
    return { ...answer, text: text(said, input.lang) };
  },
};
module.exports = [WHY];
