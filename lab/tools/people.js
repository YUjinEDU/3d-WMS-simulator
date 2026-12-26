"use strict";
// "How many pickers do I need, and when are we done?" The thin part: read the file (question.js), run what crew.js asks for on each day
// answered, word what it decides (crewWords.js). A file of several days is answered for a normal day and for the busiest day
// (crewDays.js): the normal day first, the busiest starting from the normal day's crew.
const { freeze, readTextInfo, sha, TRIAL_SCHEMA } = require("../lib/spec");
const { floor } = require("../lib/engine");
const { runTrials } = require("../lib/trials");
const { finish, SEEDS } = require("../lib/experiment");
const { summarize, nextTrials, decide } = require("../lib/crew");
const { render, text, words: wordsOf } = require("../lib/crewWords");
const { open, hhmm, PER_SHOE_BOX } = require("../lib/question");
const { secondQuestion, headline, joinText, dayName } = require("../lib/crewDays");
const store = require("../lib/store");

const PEOPLE = {
  name: "people", description: "How many pickers do I need, and when is every order packed? Give an order file; optional deadline, crew range and seeds. Answers in plain words with the assumptions.",
  fromFile: (file, fields) => ({ file, ...fields }),
  schema: { type: "object", additionalProperties: false, required: ["file"], properties: {
    file: { type: "string", description: "Order CSV: an order and a sku column; quantity, time and wave are optional" },
    deadline: { type: ["string", "number"], description: 'Every order packed by this clock time ("11:30"), or this many minutes after the start' },
    start: { type: "string", pattern: "^\\d{1,2}:\\d{2}$", description: "When pickers start (HH:MM); earlier orders wait for them. Without times in the file, it only labels the clock" },
    day: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Which day of a file with several (without day or which: a normal day and the busiest one the engine takes)" },
    which: { enum: ["normal", "busiest"], description: "Only the normal day, or only the busiest day, of a file with several" },
    minPickers: { type: "integer", minimum: 1, maximum: 8, description: "Fewest pickers to consider (1)" }, maxPickers: { type: "integer", minimum: 1, maximum: 8, description: "Most pickers to consider (8, the model's limit)" },
    packers: { type: "integer", minimum: 1, maximum: 8, description: "Packers on shift; without it the answer finds the fewest that keep up" }, seeds: { ...SEEDS, description: "Tries with different luck (1, 2, 3)" },
    skuMapping: TRIAL_SCHEMA.properties.orders.properties.skuMapping, columns: TRIAL_SCHEMA.properties.orders.properties.columns, dateOrder: TRIAL_SCHEMA.properties.orders.properties.dateOrder,
    linesPerWave: TRIAL_SCHEMA.properties.orders.properties.linesPerWave, waveWindowMin: TRIAL_SCHEMA.properties.orders.properties.waveWindowMin,
    perShoeBox: { enum: PER_SHOE_BOX, description: "How many of your typical item fit in a shoe box (33 x 20 x 12 cm)? 0.5 when it takes two, or 1 to 24 (1 when not given); parcels and cartons hold as many times more" },
    unitSec: { type: "number", minimum: 0, maximum: 5, description: "Seconds each further unit of a row adds to its visit (0.9, measured for loose pieces; about 4.3 for whole cases)" },
    little: { type: "number", minimum: 0, maximum: 120, description: "Minutes below which one more picker saves little (5, or 5 % of the time to the finish, at most 15)" },
    lang: { enum: ["en"], description: "Language of the answer" } } },
  async run(input, ctx) {
    const seeds = input.seeds ?? [1, 2, 3], lo = input.minPickers ?? 1, hi = input.maxPickers ?? 8, packers = input.packers ?? null; // null: crew.js finds them
    if (lo > hi) throw Error("minPickers must not be above maxPickers");
    if (new Set(seeds).size !== seeds.length) throw Error("seeds must differ");
    for (const s of seeds) freeze({ seed: s }); // refuses the study's reserved seeds
    const { warehouse } = floor({ strategy: "CLASS-BASED", layout: null }, {}), info = readTextInfo(input.file, ctx.baseDir);
    const q = open(info, input, warehouse), { options } = q;

    const parts = [], allRecords = [];
    let version = null;
    for (const ask of q.asks) {
      const day = q.forDay(ask), deadline = q.deadlineOf(day, "first order");
      let question = { lo, hi, seeds, packers, little: input.little ?? null, deadline, deadlineImpossible: deadline !== null && deadline <= day.lastArrival };
      if (ask?.role === "busiest" && parts.length) { // the busiest day needs at least the normal day's crew: it starts there
        const next = secondQuestion(question, parts[0].decision);
        if (next.skip) { parts.push({ ask, day, decision: null, why: next.why }); continue; }
        question = next.question;
      }
      let file = input.file, baseDir = ctx.baseDir;
      if (day.changed) { file = store.save(store.at("inputs", sha(day.text)), day.text); baseDir = process.cwd(); } // the day as it is simulated, kept by content like every input
      const base = q.base(file, day, { packers });
      const seen = [], records = [];
      for (let next = nextTrials(question, seen); next.length; next = nextTrials(question, seen)) {
        const frozen = next.map((t) => freeze({ ...base, pickers: t.pickers, packers: t.packers, seed: t.seed }, baseDir));
        const before = records.length, done = await runTrials(frozen, { ...ctx, onProgress: (n) => ctx.onProgress?.(before + n, before + frozen.length) });
        version = done.version;
        done.records.forEach((r, i) => { records.push(r); seen.push({ ...next[i], summary: summarize(r, day.arrivals, day.pairsOf) }); });
        ctx.onRound?.({ role: ask?.role ?? null, day: ask?.day ?? null, decision: { ...decide(question, seen), deadlineMin: deadline, originClock: day.origin === null ? null : hhmm(day.origin) } }); // the page shows the crews so far
      }
      allRecords.push(...records);
      const decision = decide(question, seen);
      const words = render(decision, { origin: day.origin, deadline, deadlineImpossible: question.deadlineImpossible, lastArrival: day.lastArrival, seeds: seeds.length, hi, hours: day.hours, packers: decision.packers ?? packers,
        file: (w) => q.fileSentences(w, day, { noStart: true }) }, input.lang);
      const output = { answer: words.answer, limit: words.limit, table: words.table, problems: words.problems, assumptions: words.assumptions,
        decision: { ...decision, deadlineMin: deadline, originClock: day.origin === null ? null : hhmm(day.origin) }, orders: { ...day.read.summary, wavesUsed: day.read.waves.length, columns: day.read.columns, day: day.day },
        trials: seen.map((t, i) => ({ pickers: t.pickers, packers: t.packers, seed: t.seed, id: records[i].key ?? null, status: t.summary.status })) };
      words.reading = output.reading = day.reading; // the first line of the answer: which column was read as what
      parts.push({ ask, day, decision, words, output });
    }

    if (parts.length === 1) {
      const { words, output, day } = parts[0], why = reasonSentence(q, parts[0]);
      if (why) { words.answer = `${why} ${words.answer}`; output.answer = words.answer; }
      const answer = finish("people", input, output, allRecords, version);
      return { ...answer, text: text(words, input.lang) };
    }
    // Several days answered: one headline over them, then each day's answer (what the file says is said once).
    const withYear = q.split.days.length > 0 && q.split.days[0].day.slice(0, 4) !== q.split.days.at(-1).day.slice(0, 4);
    const top = headline(parts.map((p) => ({ role: p.ask.role, day: p.ask.day, units: p.ask.units, decision: p.decision, why: p.why })),
      { hi, deadline: input.deadline === undefined ? null : typeof input.deadline === "number" ? `${input.deadline} min` : /^\d+(\.\d+)?$/.test(input.deadline) ? `${input.deadline} min` : input.deadline, withYear }, input.lang);
    const title = (p) => `${p.ask.role === "normal" ? "A normal day" : "Your busiest day"}, ${dayName(p.ask.day, withYear)}`;
    const sections = parts.map((p) => ({ title: title(p), ...(p.words ? { words: p.words } : { said: skippedSentence(p) }) }));
    const output = { reading: parts[0].day.reading, answer: top, parts: parts.map((p) => ({ role: p.ask.role, day: p.ask.day, units: p.ask.units, ...(p.output ?? { skipped: p.why, answer: skippedSentence(p) }) })),
      orders: parts.at(-1).output?.orders ?? parts[0].output.orders, plan: { reason: q.plan.reason, days: q.split.days.length } };
    const answer = finish("people", input, output, allRecords, version);
    return { ...answer, text: `${parts[0].day.reading}\n\n${joinText(top, sections, input.lang)}` };
  },
};
// One sentence for a file of several days answered on one day only, when the choice was the tool's (the user gave neither day nor which).
function reasonSentence(q, part) {
  const n = q.split.days.length;
  if (q.plan.reason === "few") return `The file has orders on ${n} days, too few to say what a normal day is, so this answer is for the busiest day, ${dayName(part.ask.day)} (${part.ask.units} units).`;
  if (q.plan.reason === "normal-too-big") return `The normal day of this file has more than the engine takes in a day, so this answer is for the busiest day that fits, ${dayName(part.ask.day)} (${part.ask.units} units).`;
  return "";
}
const skippedSentence = (p) => `The busiest day has more work than the normal day, which ${p.why === "untrusted" ? "gave no trusted time" : "no crew could do"}, so it was not simulated.`;
module.exports = [PEOPLE];
