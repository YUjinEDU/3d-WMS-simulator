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
const { open, hhmm, PER_SHOE_BOX, slowChanges, COMPANY_SEC } = require("../lib/question");
const { secondQuestion, headline, joinText, dayWords } = require("../lib/crewDays");
const store = require("../lib/store");
const { record } = require("../lib/sayLater");
const { raceOf } = require("../lib/race");
const { withRoom, errorWords: roomPeopleErrors, listRead } = require("../lib/peopleRoomWords");
const { errorWords: roomErrors } = require("../lib/roomWords");
const { RoomError } = require("../lib/rooms");

// The order file's source with the shop's list of places beside it (question.js open: source.where), when one is given.
const withList = (info, input, ctx) => (input.where === undefined ? info : { ...info, where: { text: readTextInfo(input.where, ctx.baseDir).text } });
// The rooms tool's descriptions of the list's settings (lab/tools/rooms.js), so both tools ask for them alike.
const ROOMS_SCHEMA = {
  whereColumns: { type: "object", additionalProperties: false, properties: { product: { type: "string" }, place: { type: "string" }, qty: { type: "string" } }, description: "The header cells of the list's product, place and quantity columns, when they are not found by themselves" },
  parts: { type: ["string", "object"], description: "Which part of a place code is the aisle, the bay along it and the shelf, counted from 1: \"aisle=1 bay=2 shelf=3\" (cut=2,2,2 first when the code has no marks between its parts; none where there is none)" },
  numbering: { type: ["string", "object"], description: "How the list's bays run: \"bay1=packing sides=odd-even\" (bay1=packing or back; sides=odd-even when odd and even bays face each other across the aisle, along when each side counts on its own)" },
};

// The visitor's room in words, or a refusal of it in words (the rooms tool's words for what readRoom refuses).
const roomSaid = (e, lang) => { const out = Error(roomPeopleErrors(e, lang) ?? roomErrors(e, lang)); out.usage = e.usage; out.room = e; return out; }; // out.room: the page words it again (src/ask/engine)

// The day of work assumed, as a question the page can ask (the reader's ask shape, docs/design/workday.md): one entry per option assumed.
const askOf = (wd) => [["start", "when work starts"], ["cutoff", "when the day's orders close"]].filter(([k]) => wd.assumed[k])
  .map(([field, label]) => ({ field, label, best: wd[field], assumed: true, option: { [field]: wd[field] } }));

const PEOPLE = {
  name: "people", description: "How many pickers do I need, and when is every order packed? Give an order file; optional deadline, crew range and seeds. Answers in plain words with the assumptions.",
  fromFile: (file, fields) => ({ file, ...fields }),
  schema: { type: "object", additionalProperties: false, required: ["file"], properties: {
    file: { type: "string", description: "Order CSV: an order and a sku column; quantity, time and wave are optional" },
    deadline: { type: ["string", "number"], description: 'Every order packed by this clock time ("11:30"), or this many minutes after the start' },
    start: { type: "string", pattern: "^\\d{1,2}:\\d{2}$", description: "When pickers start (HH:MM); earlier orders wait for them. Without times in the file, it only labels the clock. Times round the clock: 08:00 when not given" },
    cutoff: { type: "string", pattern: "^\\d{1,2}:\\d{2}$", description: "Orders placed until then (HH:MM) go out that day, later ones the next (a file of one day: they wait at the start). Times round the clock: the start when not given" },
    day: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Which day of a file with several (without day or which: a normal day and the busiest one the engine takes)" },
    which: { enum: ["normal", "busiest"], description: "Only the normal day, or only the busiest day, of a file with several" },
    minPickers: { type: "integer", minimum: 1, maximum: 8, description: "Fewest pickers to consider (1)" }, maxPickers: { type: "integer", minimum: 1, maximum: 8, description: "Most pickers to consider (8, the model's limit; in a room, the pickers it has room for)" },
    packers: { type: "integer", minimum: 1, maximum: 8, description: "Packers on shift; without it the answer finds the fewest that keep up (in a room, up to its packing tables)" }, seeds: { ...SEEDS, description: "Tries with different luck (1, 2, 3)" },
    skuMapping: TRIAL_SCHEMA.properties.orders.properties.skuMapping, columns: TRIAL_SCHEMA.properties.orders.properties.columns, dateOrder: TRIAL_SCHEMA.properties.orders.properties.dateOrder,
    linesPerWave: TRIAL_SCHEMA.properties.orders.properties.linesPerWave, waveWindowMin: TRIAL_SCHEMA.properties.orders.properties.waveWindowMin,
    perShoeBox: { enum: PER_SHOE_BOX, description: "How many of your typical item fit in a shoe box (33 x 20 x 12 cm)? 0.5 when it takes two, or 1 to 24 (1 when not given); parcels and cartons hold as many times more" },
    unitSec: { type: "number", minimum: 0, maximum: 5, description: "Seconds each further unit of a row adds to its visit (0.9, measured for loose pieces; about 4.3 for whole cases)" },
    little: { type: "number", minimum: 0, maximum: 120, description: "Minutes below which one more picker or packer saves little (15)" },
    room: { type: ["string", "object"], description: 'Your own room instead of the dataset\'s warehouse, typed as the rooms tool\'s --now: "aisles=8 length=12 shelves=5 carry=24" (lengths in m, or 40ft; width=, per-shelf=, products= where products stand, carry= the shoe boxes one person carries on a trip), or an object { aisles, aisleLengthM, aisleWidthM, levels, productsPerShelf, products, carry }' },
    then: { type: ["string", "object"], description: 'With room: only what changes, as the rooms tool\'s --then ("aisles=9", "packing=left", products= where products stand after it); the answer is for the changed room, with the seconds a pick of the room now (the same people) and, when only the table moves, the products on the shelves they had' },
    products: { type: "integer", minimum: 1, maximum: 100000, description: "With room: how many different products you keep, if more than the file shows (they stand in between)" },
    // The shop's own list of where each product stands, read as rooms --where reads it (the rooms tool's own descriptions).
    where: { type: "string", description: "With room: your own list of where each product stands (CSV or Excel: a product and a place column, like stock.csv); the products stand where it says, its aisles and shelves are the room's unless given" },
    whereColumns: ROOMS_SCHEMA.whereColumns, parts: ROOMS_SCHEMA.parts, numbering: ROOMS_SCHEMA.numbering,
    lang: { enum: ["en", "ko"], description: "Language of the answer (en, or ko for Korean)" } } },
  async run(input, ctx) {
    const seeds = input.seeds ?? [1, 2, 3], lo = input.minPickers ?? 1, packers = input.packers ?? null; // null: crew.js finds them
    if (input.maxPickers !== undefined && lo > input.maxPickers) throw Error("minPickers must not be above maxPickers");
    if (new Set(seeds).size !== seeds.length) throw Error("seeds must differ");
    for (const s of seeds) freeze({ seed: s }); // refuses the study's reserved seeds
    // In a room the warehouse is the file's own products (question.js builds it); otherwise the dataset's footwear warehouse.
    const warehouse = input.room === undefined ? floor({ strategy: "CLASS-BASED", layout: null }, {}).warehouse : null, info = readTextInfo(input.file, ctx.baseDir);
    let q;
    try { q = open(withList(info, input, ctx), input, warehouse); } catch (e) { throw e instanceof RoomError ? roomSaid(e, input.lang) : e; }
    const { options } = q;
    // In a room the search stops at the crew it has room for (q.holds, floorPlan.js roomHolds); a crew the visitor gives
    // (maxPickers; minPickers above the room's, then that crew alone; packers) is still tried. roomHi / roomK: the bound the
    // room set, or null. kRoom: the most packers tried in a room (its tables, or the visitor's packers when more).
    const roomHi = q.holds && input.maxPickers === undefined && q.holds.pickers < 8 && lo <= q.holds.pickers ? q.holds.pickers : null;
    const hi = roomHi ?? input.maxPickers ?? (q.holds && lo > q.holds.pickers ? lo : 8), roomK = q.holds && packers === null && q.holds.packers < 8 ? q.holds.packers : null;
    const kRoom = q.holds && q.holds.packers < 8 ? Math.max(q.holds.packers, packers ?? 0) : null;

    const parts = [], allRecords = [];
    let version = null;
    for (const ask of q.asks) {
      let day;
      try { day = q.forDay(ask); } catch (e) { throw e instanceof RoomError ? roomSaid(e, input.lang) : e; } // a room that does not fit the building
      const deadline = q.deadlineOf(day, "first order");
      let question = { lo, hi, seeds, packers, ...(kRoom !== null && { packersMax: kRoom }), little: input.little ?? null, deadline, deadlineImpossible: deadline !== null && deadline <= day.lastArrival,
        climb: deadline === null && day.lastArrival <= 0 }; // every order there at the start and no deadline: the answer names crews and asks (crew.js climbOf)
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
        ctx.onTrying?.(next.map((t) => ({ pickers: t.pickers, packers: t.packers }))); // the page says what runs now
        const before = records.length, done = await runTrials(frozen, { ...ctx, onProgress: (n) => ctx.onProgress?.(before + n, before + frozen.length) });
        version = done.version;
        done.records.forEach((r, i) => { records.push(r); seen.push({ ...next[i], summary: summarize(r, day.arrivals, day.pairsOf) }); });
        ctx.onRound?.({ role: ask?.role ?? null, day: ask?.day ?? null, decision: { ...decide(question, seen), deadlineMin: deadline, originClock: day.origin === null ? null : hhmm(day.origin) } }); // the page shows the crews so far
      }
      const decision = decide(question, seen);
      // The search was cut short by the room: the answer (or the last crew named, or no crew at all) is at the room's pickers, or
      // its packers are all the room's tables while packing sets the finish (where crew.js would try one more packer). Said in
      // one line (crewWords roomHolds); null otherwise.
      const reached = decision.shown ?? decision.climb?.named?.at(-1)?.pickers ?? null, theirK = decision.packers ?? decision.climb?.named?.at(-1)?.packers ?? null;
      const packing = ["packing", "packing-taken"].includes(decision.limit?.kind) || Boolean(decision.limit?.packingTail);
      const pickersCut = roomHi !== null && (reached === null || reached >= roomHi), packersCut = roomK !== null && theirK !== null && theirK >= roomK && packing;
      const roomCut = pickersCut || packersCut ? { ...q.holds, pickersCut } : null; // pickersCut false: only more packers were not tried
      // The slow case, at the crew and one picker more: the answer's crew, or on a day that climbs the last crew named.
      const slowAt = decision.mode === "climb" ? decision.climb?.named.at(-1) ?? null : decision.shown !== null ? { pickers: decision.shown, packers: decision.packers ?? packers } : null;
      if (day.room && slowAt && slowAt.pickers < hi) {
        const k = slowAt.packers ?? packers, crews = [slowAt.pickers, slowAt.pickers + 1], slow = [];
        const frozen = crews.flatMap((p) => seeds.map((seed) => freeze({ ...base, pickers: p, packers: k, seed, rules: { ...base.rules, companySec: COMPANY_SEC } }, baseDir)));
        ctx.onTrying?.(crews.flatMap((p) => seeds.map(() => ({ pickers: p, packers: k })))); // the page says what runs now, and counts on from the search
        const before = records.length, done = await runTrials(frozen, { ...ctx, onProgress: (n) => ctx.onProgress?.(before + n, before + frozen.length) });
        done.records.forEach((r, i) => { records.push(r); slow.push({ pickers: crews[Math.floor(i / seeds.length)], summary: summarize(r, day.arrivals, day.pairsOf) }); });
        day.room.data.slow = slowChanges(question, { ...decision, shown: slowAt.pickers }, slow);
      }
      allRecords.push(...records);
      // The words' ctx as plain data beside the decision (said: the sentences about the file, sayLater.js), so a page can word the answer in another language without computing again.
      const fileOf = (w) => q.fileSentences(w, day, { noStart: true });
      const wordsCtx = { ...(day.room && { room: day.room.data }), ...(roomCut && { roomCut }), ...(kRoom !== null && { roomTables: q.holds.packers, packersMax: kRoom }), origin: day.origin, deadline, deadlineImpossible: question.deadlineImpossible, lastArrival: day.lastArrival, seeds: seeds.length, hi, hours: day.hours, packers: decision.packers ?? packers, said: record(fileOf), lead: null, also: q.also(day), ...(day.workday && { workday: day.workday }) };
      const words = render(decision, { ...wordsCtx, file: fileOf }, input.lang);
      if (day.room) { // the room's sentences instead of "the warehouse is not yours" (peopleRoomWords.js); ctx.room keeps them as data
        words.assumptions = withRoom(words.assumptions, day.room.data, input.lang, { replace: wordsOf(input.lang).layout }).assumptions;
      }
      const output = { answer: words.answer, limit: words.limit, table: words.table, problems: words.problems, assumptions: words.assumptions,
        decision: { ...decision, deadlineMin: deadline, originClock: day.origin === null ? null : hhmm(day.origin) }, ctx: wordsCtx, ...(day.workday && { workday: day.workday, ask: askOf(day.workday) }), orders: { ...day.read.summary, wavesUsed: day.read.waves.length, columns: day.read.columns, day: day.day },
        trials: seen.map((t, i) => ({ pickers: t.pickers, packers: t.packers, seed: t.seed, id: records[i].key ?? null, status: t.summary.status, packedAt: t.summary.packedAt ?? null })) };
      words.reading = output.reading = day.reading; // the first line of the answer: which column was read as what
      if (day.room?.data.where) words.listRead = output.listRead = listRead(day.room.data, input.lang); // under the answer: how the list was read
      // The page's three rooms (lab/lib/race.js): which tries to trace again, as jobs, and the day to time them by. Only when asked:
      // the command line gives nothing more.
      if (ctx.onRace) {
        const plan = raceOf(output);
        if (plan) ctx.onRace(parts.length, { plan, day, frozen: plan.crews.map((c) => freeze({ ...base, pickers: c.pickers, packers: c.packers, seed: plan.seed }, baseDir)) });
      }
      parts.push({ ask, day, decision, words, output });
    }

    if (parts.length === 1) {
      // A file of several days answered on one day only, when the choice was the tool's (the user gave neither day nor which): one sentence says why.
      const { words, output } = parts[0], lead = { reason: q.plan.reason, days: q.split.days.length, day: parts[0].ask?.day ?? null, units: parts[0].ask?.units ?? null }, why = parts[0].ask ? dayWords(input.lang).lead(lead) : "";
      if (why) { // said after the answer's first sentences (crewWords render): the answer first
        output.ctx.lead = lead;
        const again = render(parts[0].decision, { ...output.ctx, file: (w) => q.fileSentences(w, parts[0].day, { noStart: true }) }, input.lang);
        words.answer = again.answer; output.answer = words.answer;
      }
      const answer = finish("people", input, output, allRecords, version);
      return { ...answer, text: text(words, input.lang) };
    }
    // Several days answered: one headline over them, then each day's answer (what the file says is said once).
    const withYear = q.split.days.length > 0 && q.split.days[0].day.slice(0, 4) !== q.split.days.at(-1).day.slice(0, 4);
    const topCtx = { hi, ...(roomHi !== null && { room: { ...q.holds } }), ...(roomK !== null && { packersMax: roomK }), deadline: input.deadline === undefined ? null : typeof input.deadline === "number" ? `${input.deadline} min` : /^\d+(\.\d+)?$/.test(input.deadline) ? `${input.deadline} min` : input.deadline, withYear };
    const top = headline(parts.map((p) => ({ role: p.ask.role, day: p.ask.day, units: p.ask.units, decision: p.output ? p.output.decision : p.decision, why: p.why })), topCtx, input.lang); // the decision as saved (with originClock), as the page words it again (answerWords.js)
    const said = dayWords(input.lang), title = (p) => said.title(p.ask.role, p.ask.day, withYear);
    // The list is the same on every day: how it was read is said once, under the headline, not again in each day.
    const read = parts.find((p) => p.output?.listRead)?.output.listRead ?? null, unread = ({ listRead: _, ...rest }) => rest;
    const sections = parts.map((p) => ({ title: title(p), ...(p.words ? { words: unread(p.words) } : { said: said.skipped(p.why) }) }));
    const output = { reading: parts[0].day.reading, answer: top, ...(read && { listRead: read }), ctx: topCtx, parts: parts.map((p) => ({ role: p.ask.role, day: p.ask.day, units: p.ask.units, ...(p.output ? unread(p.output) : { skipped: p.why, answer: said.skipped(p.why) }) })),
      orders: parts.at(-1).output?.orders ?? parts[0].output.orders, plan: { reason: q.plan.reason, days: q.split.days.length } };
    const answer = finish("people", input, output, allRecords, version);
    return { ...answer, text: `${parts[0].day.reading}\n\n${joinText(read ? `${top}\n\n${read}` : top, sections, input.lang)}` };
  },
};
module.exports = [PEOPLE];
module.exports.withList = withList;
