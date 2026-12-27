"use strict";
// A people answer worded again in a language, from its own plain data: each day's decision and ctx (with the sentences
// about the file as data, sayLater.js), and for a file of several days the headline's ctx. No engine and no file: what the
// answer page uses to show an answer in Korean that was computed once, and what its saved answers are worded with.
//   wordsOf(answer, "ko")  one day:      { answer, limit, table, assumptions, problems }
//                          several days: { answer (the headline), parts: [{ title, answer, limit, table, assumptions, problems } | { title, answer }] }
// For English it gives the answer's own sentences (scripts/test_ask_engine.js checks that on every case).
const { render } = require("./crewWords");
const { say } = require("./sayLater");
const { headline, dayWords } = require("./crewDays");

const KEYS = ["answer", "limit", "table", "assumptions", "problems"];
function dayOf(part, lang) {
  const r = render(part.decision, { ...part.ctx, file: (w) => say(part.ctx.said, w) }, lang);
  return Object.fromEntries(KEYS.map((k) => [k, r[k]]));
}

function wordsOf(answer, lang = "en") {
  const said = dayWords(lang);
  if (!answer.parts) {
    const r = dayOf(answer, lang), lead = answer.ctx.lead ? said.lead(answer.ctx.lead) : "";
    if (lead) r.answer = `${lead} ${r.answer}`;
    return r;
  }
  const top = headline(answer.parts.map((p) => ({ role: p.role, day: p.day, units: p.units, decision: p.decision ?? null, why: p.skipped })), answer.ctx, lang);
  return { answer: top, parts: answer.parts.map((p) => ({ title: said.title(p.role, p.day, answer.ctx.withYear), ...(p.decision ? dayOf(p, lang) : { answer: said.skipped(p.skipped) }) })) };
}

module.exports = { wordsOf };
