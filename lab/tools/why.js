"use strict";
// "Why are we late?" The thin part: read the file and the day as the people tool does, run the crew the user has on the
// same seeds, run what why.js asks for, word what it decides (whyWords.js).
const { freeze, readTextInfo, sha } = require("../lib/spec");
const { floor } = require("../lib/engine");
const { runTrials } = require("../lib/trials");
const { finish, patch, SEEDS } = require("../lib/experiment");
const { summarize, nextTrials, decide, RULE } = require("../lib/why");
const { render, text, words } = require("../lib/whyWords");
const { open, hhmm } = require("../lib/question");
const { record } = require("../lib/sayLater");
const { words: crewWords } = require("../lib/crewWords");
const store = require("../lib/store");
const PEOPLE = require("./people")[0], { withList } = require("./people");
const { withRoom, errorWords: roomPeopleErrors, listRead } = require("../lib/peopleRoomWords");
const { errorWords: roomErrors } = require("../lib/roomWords");
const { RoomError } = require("../lib/rooms");

const WHY = {
  name: "why", description: "Why are orders late, and what would help? Give an order file and your crew; optional deadline. Tests each suspected cause by running the change on the same seeds.",
  fromFile: (file, fields) => ({ file, ...fields }),
  schema: { type: "object", additionalProperties: false, required: ["file"], properties: {
    file: PEOPLE.schema.properties.file, deadline: PEOPLE.schema.properties.deadline, start: PEOPLE.schema.properties.start, cutoff: PEOPLE.schema.properties.cutoff, day: PEOPLE.schema.properties.day, which: PEOPLE.schema.properties.which,
    pickers: { type: "integer", minimum: 1, maximum: 8, description: "Pickers on shift (4)" }, packers: { ...PEOPLE.schema.properties.packers, description: "Packers on shift (4)" },
    seeds: { ...SEEDS, minItems: RULE.minSeeds, description: "Tries with different luck, at least 3 (1, 2, 3)" },
    skuMapping: PEOPLE.schema.properties.skuMapping, columns: PEOPLE.schema.properties.columns, dateOrder: PEOPLE.schema.properties.dateOrder,
    linesPerWave: PEOPLE.schema.properties.linesPerWave, waveWindowMin: PEOPLE.schema.properties.waveWindowMin, unitSec: PEOPLE.schema.properties.unitSec,
    perShoeBox: PEOPLE.schema.properties.perShoeBox, room: PEOPLE.schema.properties.room, products: PEOPLE.schema.properties.products,
    where: PEOPLE.schema.properties.where, whereColumns: PEOPLE.schema.properties.whereColumns, parts: PEOPLE.schema.properties.parts, numbering: PEOPLE.schema.properties.numbering,
    lang: { enum: ["en"], description: "Language of the answer" } } },
  async run(input, ctx) {
    const seeds = input.seeds ?? [1, 2, 3], pickers = input.pickers ?? 4, packers = input.packers ?? 4;
    if (new Set(seeds).size !== seeds.length) throw Error("seeds must differ");
    for (const s of seeds) freeze({ seed: s }); // refuses the study's reserved seeds
    // The file, the day and the clock exactly as the people tool reads them (question.js), so both answers run the same shifts.
    // One day: the one asked for, else the busiest the engine takes (people answers a normal day as well).
    const warehouse = input.room === undefined ? floor({ strategy: "CLASS-BASED", layout: null }, {}).warehouse : null, info = readTextInfo(input.file, ctx.baseDir); // a room: the file's own products (question.js)
    let q;
    try { q = open(withList(info, input, ctx), input, warehouse); } catch (e) { if (!(e instanceof RoomError)) throw e; const out = Error(roomPeopleErrors(e, input.lang) ?? roomErrors(e, input.lang)); out.usage = e.usage; throw out; }
    const roomRefused = (e) => { if (!(e instanceof RoomError)) return e; const out = Error(roomPeopleErrors(e, input.lang) ?? roomErrors(e, input.lang)); out.usage = e.usage; return out; };
    let day;
    try { q.paceDay(); day = q.forDay(q.asks.at(-1)); } catch (e) { throw roomRefused(e); } // a pace counted on people's first day, as people counts it
    const { options } = q, deadlineMin = q.deadlineOf(day, "first pick trip");
    let file = input.file, baseDir = ctx.baseDir;
    if (day.changed) { file = store.save(store.at("inputs", sha(day.text)), day.text); baseDir = process.cwd(); }
    const { read } = day, base = q.base(file, day, { packers, pickers }); // as the people tool: a row is one visit
    const question = { seeds, pickers, packers, assumed: { pickers: input.pickers === undefined, packers: input.packers === undefined }, deadlineMin, linesPerWave: options.linesPerWave, waveWindowMin: options.waveWindowMin, namedWaves: read.columns.wave !== undefined };

    const seen = [], records = [];
    let version = null;
    for (let next = nextTrials(question, seen); next.length; next = nextTrials(question, seen)) {
      const frozen = next.map((t) => freeze({ ...patch(base, t.patch), seed: t.seed }, baseDir));
      const before = records.length, done = await runTrials(frozen, { ...ctx, onProgress: (n) => ctx.onProgress?.(before + n, before + frozen.length) });
      version = done.version;
      done.records.forEach((r, i) => { records.push(r); seen.push({ arm: next[i].arm, seed: next[i].seed, summary: summarize(r) }); });
    }
    const decision = decide(question, seen), w = words(input.lang);
    const said0 = [...q.fileSentences(w, day), w.stock, ...(day.room ? [] : [w.layout])], assumptions = day.room ? withRoom(said0, day.room.data, input.lang, { after: w.stock }).assumptions : said0; // as people: the file first, then the model's; a room: its own sentences after stock (peopleRoomWords.js)
    const said = render(decision, { origin: day.origin, question, assumptions }, input.lang);
    said.reading = day.reading;
    if (day.room?.data.where) said.listRead = listRead(day.room.data, input.lang); // under the answer: how the list was read
    if (day.workday && crewWords(input.lang).workday(day.workday)) said.answer = `${said.answer} ${crewWords(input.lang).workday(day.workday)}`; // after the cause: the cause first
    said.also = q.also(day); // the options the answer is about and the user did not give: the last line ("You can also say: ...")
    const output = { reading: day.reading, answer: said.answer, ...(said.listRead && { listRead: said.listRead }), causes: said.causes, table: said.table, moment: said.moment, problems: said.problems, assumptions: said.assumptions, also: said.also,
      decision: { ...decision, deadlineMin, originClock: day.origin === null ? null : hhmm(day.origin) }, ...(day.workday && { workday: day.workday }), orders: { ...read.summary, wavesUsed: read.waves.length, columns: read.columns, day: day.day },
      trials: seen.map((t, i) => ({ arm: t.arm, seed: t.seed, id: records[i].key ?? null, status: t.summary.status })),
      // what the answer is worded from, as plain data: another language says it again (lab/lib/answerWords.js whyWordsOf)
      ctx: { ...(day.room && { room: day.room.data }), origin: day.origin, question, said: record((v) => [...q.fileSentences(v, day), v.stock, ...(day.room ? [] : [v.layout])]) } }; // in the order of assumptions above
    const answer = finish("why", input, output, records, version);
    return { ...answer, text: text(said, input.lang) };
  },
};
module.exports = [WHY];
