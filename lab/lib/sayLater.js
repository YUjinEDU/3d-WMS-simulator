"use strict";
// Sentences kept as data, to be said later in any language. render()'s ctx.file is a function of the language's words table
// (question.js fileSentences); a page that words the answer again in another language needs the same sentences without the
// function, as plain JSON. record(fn) calls fn with a table that answers every word with a token ({ $w: "units", args: [0.9,
// false] }, or { $w: "mapping" } for a word that is a sentence already), so the result is data; say(said, w) gives the
// sentences in w's language. Text that did not come from the table (the reader's own notes) stays as it was.
//   const said = record((w) => q.fileSentences(w, day));   // JSON
//   render(decision, { ...ctx, file: (w) => say(said, w) }, "ko");
const WORD = "$w";

function record(fn) {
  const token = (k) => { const f = (...args) => ({ [WORD]: k, args }); f[WORD] = k; return f; };
  const table = new Proxy({}, { get: (_, k) => (typeof k === "string" ? token(k) : undefined) });
  const plain = (x) => (typeof x === "function" && x[WORD] !== undefined ? { [WORD]: x[WORD] } : Array.isArray(x) ? x.map(plain)
    : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, plain(v)])) : x);
  return plain(fn(table));
}

function say(said, w) {
  if (Array.isArray(said)) return said.map((x) => say(x, w));
  if (said && typeof said === "object" && said[WORD] !== undefined) {
    const v = w[said[WORD]];
    if (v === undefined) throw Error(`no word "${said[WORD]}" in this language's table`);
    return said.args ? v(...said.args.map((a) => say(a, w))) : v;
  }
  return said;
}

module.exports = { record, say };
