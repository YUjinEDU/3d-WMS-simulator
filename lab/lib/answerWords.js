"use strict";
// A people answer worded again in a language, from its own plain data: each day's decision and ctx (with the sentences
// about the file as data, sayLater.js), and for a file of several days the headline's ctx. No engine and no file: what the
// answer page uses to show an answer in Korean that was computed once, and what its saved answers are worded with.
//   wordsOf(answer, "ko")  one day:      { answer, limit, table, assumptions, open, problems }
//                          several days: { answer (the headline), parts: [{ title, answer, limit, table, assumptions, open, problems } | { title, answer }] }
// For English it gives the answer's own sentences (scripts/test_ask_engine.js checks that on every case). With
// { page: true } it words them for the answer page: no settings to type (how() says nothing, noteWords.js words the
// reader's notes), the table's ranges and shares in the language. open: per assumption, whether the page shows it
// without a click: those that could change the visitor's decision (not their warehouse, the packers, when work starts).
const { render, words } = require("./crewWords");
const { say } = require("./sayLater");
const { headline, dayWords } = require("./crewDays");
const { pageNote } = require("./noteWords");
const why = require("./whyWords");
const { words: crewWords } = require("./crewWords");
const { withRoom, listRead } = require("./peopleRoomWords");

const KEYS = ["answer", "limit", "table", "assumptions", "problems"];
const START = new Set(["timesFrom", "noTimes", "startClamp", "noStart", "dateOnly"]);
const CELL = { ko: (c) => c.replace(/^(.+) to (.+)$/, "$1~$2").replace(/^(\d+) %$/, "$1%") };

// The sentences about the file in w's language; on the page without settings to type, the reader's notes in its words.
const fileOf = (said, lang, page) => (w) => said.map((x) => (typeof x === "string" ? (page ? pageNote(x, lang) : x) : say(x, w)));
const cells = (table, lang) => (CELL[lang] ? { ...table, rows: table.rows.map((row) => row.map(CELL[lang])) } : table);

function dayOf(part, lang, page, unit = null) {
  const said = part.ctx.said || [], file = fileOf(said, lang, page);
  const r = render(part.decision, { ...part.ctx, file }, lang), out = Object.fromEntries(KEYS.map((k) => [k, r[k]]));
  // render's order: the packers, the file's sentences, then what the model fixes (stock, layout) and the rest (crewWords.js render).
  const f = said.length, layout = words(lang).layout;
  out.open = r.assumptions.map((a, i) => i === 0 || a === layout || (i >= 1 && i < 1 + f && !!said[i - 1] && START.has(said[i - 1].$w)));
  if (part.ctx.room) Object.assign(out, withRoom(out.assumptions, part.ctx.room, lang, { replace: layout, open: out.open, page, unit })); // the visitor's room instead of the dataset's (peopleRoomWords.js)
  if (part.ctx.room?.where) out.listRead = listRead(part.ctx.room, lang, { page }); // under the answer: how the list was read
  if (page) {
    out.assumptions = out.assumptions.map((a) => (a === layout ? words(lang).layoutPage : a.replace(/ ?\(by-demand\)/, ""))); // the page has the form, not --room
    out.table = cells(out.table, lang);
  }
  return out;
}

// unit: a room's lengths in that unit ("ft" where the visitor chose feet on the page); the answer's data stays in metres.
function wordsOf(answer, lang = "en", { page = false, unit = null } = {}) {
  const said = dayWords(lang);
  if (!answer.parts) {
    return dayOf(answer, lang, page, unit); // the day's lead (ctx.lead) is placed by render, after the answer
  }
  const top = headline(answer.parts.map((p) => ({ role: p.role, day: p.day, units: p.units, decision: p.decision ?? null, why: p.skipped })), answer.ctx, lang);
  const room = answer.parts.find((p) => p.ctx?.room?.where)?.ctx.room, unread = ({ listRead: _, ...rest }) => rest; // said once, under the headline (people.js)
  const days = answer.parts.map((p) => ({ title: said.title(p.role, p.day, answer.ctx.withYear), ...(p.decision ? unread(dayOf(p, lang, page, unit)) : { answer: said.skipped(p.skipped) }) }));
  return { answer: top, ...(room && { listRead: listRead(room, lang, { page }) }), parts: days };
}

/** The why answer (lab/tools/why.js) worded again: { answer, causes, table, assumptions, problems }. */
function whyWordsOf(answer, lang = "en", { page = false } = {}) {
  const c = answer.ctx, r = why.render(answer.decision, { origin: c.origin, question: c.question, assumptions: fileOf(c.said, lang, page) }, lang);
  const day = answer.workday && words(lang).workday(answer.workday); // after the cause, as lab/tools/why.js says it
  const out = { answer: day ? `${r.answer} ${day}` : r.answer, ...(c.room?.where && { listRead: listRead(c.room, lang, { page }) }), causes: r.causes, table: r.table, assumptions: c.room ? withRoom(r.assumptions, c.room, lang, { after: why.words(lang).stock, page }).assumptions : r.assumptions, problems: r.problems };
  if (page) { const w = words(lang); out.assumptions = out.assumptions.map((a) => (a === w.layout ? w.layoutPage : a.replace(/ ?\(by-demand\)/, ""))); out.table = cells(out.table, lang); }
  return out;
}

module.exports = { wordsOf, whyWordsOf };
