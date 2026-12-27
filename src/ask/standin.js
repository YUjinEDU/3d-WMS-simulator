// A stand-in for the engine until part 2 puts it in Web Workers: ask(file, options, onProgress) replays a saved answer
// when the file is one of answers/index.json (same text, line ends aside, and same deadline). Any other file is
// answered with { kind: "unavailable" }: the page says plainly that it cannot simulate yet.
//   file: { name, text }   options: { deadline, day, columns, signal }   onProgress(done, partial)
// partial: the answer's decision with only the crew sizes whose tries are all replayed, and no sentences (the real
// engine would give decide() on the trials so far; see docs/design/screen.md).
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make;
  else { const here = (root.document && root.document.currentScript && root.document.currentScript.src) || root.location.href; root.AskStandIn = make((u) => root.fetch(new URL(u, here).href), root.AskContent.textKey); } // answers/ beside this script
})(this, function (load, textKey, wait) {
  "use strict";
  wait = wait || ((ms, signal) => new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    if (signal) signal.addEventListener("abort", () => { clearTimeout(t); reject(abort()); }, { once: true });
  }));
  const abort = () => Object.assign(new Error("stopped"), { name: "AbortError" });
  const unavailable = () => Object.assign(new Error("the page cannot simulate this file yet"), { kind: "unavailable" });
  const json = (url) => load(url).then((r) => { if (!r.ok) throw Error(`${url}: ${r.status}`); return r.json(); });
  let index = null;

  function partialOf(answer, done) {
    const counts = new Map();
    const chart = answer.decision.chartPackers === undefined ? 4 : answer.decision.chartPackers; // the packers of the picker rows
    for (const t of answer.trials.slice(0, done)) if (t.packers === chart) counts.set(t.pickers, (counts.get(t.pickers) || 0) + 1);
    const rows = answer.decision.rows.filter((r) => counts.get(r.pickers) === r.tried);
    return { decision: { ...answer.decision, rows, shown: null, deadlineMin: answer.decision.deadlineMin }, orders: answer.orders, trials: answer.trials.slice(0, done) };
  }

  async function ask(file, options, onProgress) {
    options = options || {};
    const signal = options.signal;
    if (signal && signal.aborted) throw abort();
    index = index || (await json("answers/index.json"));
    if (typeof file.text !== "string") throw unavailable();
    const key = textKey(file.text), deadline = options.deadline || null;
    const hit = index.files.find((f) => f.key === key && (f.deadline || null) === deadline && !options.day && !options.columns);
    if (!hit) throw unavailable();
    const answer = await json(`answers/${hit.answer}.json`);
    if (answer.refused === undefined) {
      for (let i = 1; i <= answer.trials.length; i++) {
        await wait(options.stepMs === undefined ? 350 : options.stepMs, signal);
        if (onProgress) onProgress(i, partialOf(answer, i));
      }
    }
    if (signal && signal.aborted) throw abort();
    return answer;
  }
  return { ask, partialOf };
});
