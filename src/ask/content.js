// The pure part of the page: a state (what is shown) and the page words -> the page's content as plain data.
// No DOM here; view.js builds elements from it, and only as text. Tested in Node by scripts/test_ask_page.js.
//   state.kind: example | final | partial | reading | running | refused | error | unavailable | cancelled
//   state.answer: a saved or returned answer (the JSON of `node lab/cli.js people <file> --json`, with words.{en,ko})
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make();
  else root.AskContent = make();
})(this, function () {
  "use strict";
  const clock = (min) => { const m = ((Math.round(min) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
  const minuteOf = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ""); return m ? +m[1] * 60 + +m[2] : null; };

  /** A key for a file's text, the same on every machine: line ends and a byte order mark aside (FNV-1a, 32 bits). */
  function textKey(text) {
    const t = String(text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
    let h = 0x811c9dc5;
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return `${t.length}-${h.toString(16)}`;
  }

  /** The first sentence and the rest: a full stop outside brackets, followed by a space. */
  function firstSentence(text) {
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === "(") depth++;
      else if (c === ")") depth = Math.max(0, depth - 1);
      else if (c === "." && depth === 0 && text[i + 1] === " ") return [text.slice(0, i + 1), text.slice(i + 2).trim()];
    }
    return [text.trim(), ""];
  }

  /** The sentences of an answer in the page's language, or English with a notice. */
  function wordsFor(answer, W) {
    const own = answer.words && answer.words[W.lang];
    if (own) return { words: own, notice: null };
    const en = (answer.words && answer.words.en) || answer;
    return { words: en, notice: W.lang === "en" ? null : W.englishOnly };
  }

  /** The chart: one row per crew size from 1 to the largest; minutes from the first pick trip, written as clock times. */
  function chartOf(answer, W) {
    const d = answer.decision, origin = minuteOf(d.originClock), at = (min) => (origin === null ? W.duration(min) : clock(origin + min));
    const byCrew = new Map((d.rows || []).map((r) => [r.pickers, r])), hi = Math.max(8, ...byCrew.keys()), rows = [], values = [];
    for (let n = 1; n <= hi; n++) {
      const r = byCrew.get(n), p = r && r.packed;
      if (!r || !p || d.mode === "untrusted") { rows.push({ pickers: n, label: W.pickers(n), kind: "not", note: r && !p ? W.failed : W.notSimulated, title: `${W.pickers(n)}: ${r && !p ? W.failed : W.notSimulated}` }); continue; }
      const kind = !r.ok ? "failed" : r.tried === 1 ? "scout" : "done";
      values.push(p.min, p.max);
      rows.push({ pickers: n, label: W.pickers(n), kind, mean: p.mean, min: p.min, max: p.max, meanText: at(p.mean), chosen: d.shown === n,
        note: kind === "scout" ? W.oneTry : kind === "failed" ? W.failed : d.shown === n ? W.chosen : "", title: W.rowTitle(n, at(p.mean), at(p.min), at(p.max)) });
    }
    if (!values.length) return null;
    // The scale is set by the answer's crew and the larger ones (and one smaller): a crew far slower is drawn at the edge,
    // with its time written, so the crews that matter are not squeezed into a few pixels.
    const drawn = rows.filter((r) => r.kind !== "not"), near = d.shown ? drawn.filter((r) => r.pickers >= d.shown - 1) : drawn;
    if (near.length >= 2 && near.length < drawn.length) { values.length = 0; for (const r of near) values.push(r.min, r.max); }
    const deadline = d.deadlineMin === null || d.deadlineMin === undefined ? null : { at: d.deadlineMin, text: W.deadline(at(d.deadlineMin)) };
    if (deadline) values.push(deadline.at);
    const lo = Math.min(...values), top = Math.max(...values), span = top - lo;
    let step = span > 360 ? 120 : span > 150 ? 60 : span > 50 ? 30 : 15;
    // Ticks on whole clock steps (07:30, 08:00 ...), not on whole minutes since the first trip.
    const shift = origin === null ? 0 : origin, edges = () => [Math.floor((lo + shift - step / 3) / step) * step - shift, Math.ceil((top + shift + step / 3) / step) * step - shift];
    let [from, to] = edges();
    while ((to - from) / step > 5) { step *= 2; [from, to] = edges(); } // at most six ticks: they must fit a phone
    const ticks = [];
    for (let t = from; t <= to + 1e-9; t += step) ticks.push({ at: t, text: at(t) });
    for (const r of drawn) r.beyond = r.max > to;
    return { title: W.chartTitle, key: W.chartKey, rows, deadline, axis: { from, to, ticks } };
  }

  /** A refusal of the command line: "this order file cannot be used yet:\n- reason\n- reason\nnext step". */
  function refusalOf(answer, W) {
    const lines = answer.refused.split("\n"), reasons = lines.filter((l) => l.startsWith("- ")).map((l) => l.slice(2));
    const more = reasons.length && /^and \d+ more$/.test(reasons.at(-1)) ? Number(/\d+/.exec(reasons.pop())[0]) : 0;
    const list = reasons.length ? reasons : [answer.refused];
    const columns = list.length > 0 && list.every((r) => /^(no (order|sku|order number|product) column (in: |found: )|Is the (order number|product) in )/.test(r));
    return {
      refusal: { head: columns ? W.columnsHead : W.refusedHead, reasons: list, more: more ? W.refusedMore(more) : null, next: columns ? null : W.refusedNext, said: W.readerSaid },
      columns: columns ? { intro: W.columnsIntro, header: (answer.header || []).map(String), order: W.orderColumn, sku: W.skuColumn, none: W.columnNone, run: W.columnsRun } : null,
    };
  }

  const TONE = { none: "warn", unfinished: "bad", untrusted: "bad" };
  function contentOf(state, W) {
    const base = { kind: state.kind, tone: "ok", label: null, headline: null, rest: null, limit: null, caution: null, notice: null, chart: null, table: null,
      assumed: null, notCovered: null, problems: null, days: null, refusal: null, columns: null, progress: null, error: null, actions: [], status: "" };
    const label = state.label === "example" ? W.exampleLabel : state.label === "late" ? W.lateLabel : W.yoursLabel(String(state.fileName || W.pastedName));
    if (state.kind === "reading") return { ...base, tone: "busy", label, progress: { text: W.reading(String(state.fileName || W.pastedName)), crews: null }, actions: ["cancel"], status: W.reading(String(state.fileName || W.pastedName)) };
    if (state.kind === "cancelled") return { ...base, tone: "warn", label, headline: W.cancelled, actions: ["back"], status: W.cancelled };
    if (state.kind === "error") return { ...base, tone: "bad", label, error: { head: W.errorHead, text: W.errorText, detail: String(state.error || "") }, actions: ["retry", "back"], status: W.errorHead };
    if (state.kind === "unavailable") return { ...base, tone: "warn", label, error: { head: W.unavailableHead, text: state.tooBig ? W.tooBig(state.tooBig) : state.missing ? W.unsupported(String(state.missing)) : W.unavailableText, detail: "" }, actions: ["back"], status: W.unavailableHead };
    const progressText = [W.running, state.done ? W.progress(state.done) : ""].filter(Boolean).join(" ");
    // The engine's partial is { estimate, rounds: [{ role, day, decision }] }; the stand-in's is one { decision }.
    const roundsOf = (p) => (!p ? [] : p.rounds ? p.rounds : p.decision ? [p] : []);
    const crewsDone = (answer) => { const last = roundsOf(answer).at(-1), c = ((last && last.decision.rows) || []).filter((r) => r.complete).map((r) => r.pickers); return c.length ? W.crewsDone(c.join(", ")) : W.noneDone; };
    if (state.kind === "running" && !(state.answer && (state.answer.words || state.answer.answer))) {
      // Rows so far, and no sentence yet: the answer is worded when the search ends. One chart per day (a second day starts a second).
      const rounds = roundsOf(state.answer), e = state.answer && state.answer.estimate;
      const charts = rounds.map((r) => { const c = chartOf(r, W); return r.day && rounds.length > 1 ? { ...c, title: W.dayChart(c.title, String(r.day)) } : c; });
      return { ...base, tone: "busy", label, chart: charts[0] || null, charts: charts.length > 1 ? charts : null, actions: ["cancel"], status: W.running,
        progress: { text: progressText, crews: crewsDone(state.answer), estimate: e ? W.estimate(W.seconds(e.lowSec), W.seconds(e.highSec), e.rows, e.jobs) : null, background: e ? W.background : null } };
    }
    const answer = state.answer;
    if (answer.refused !== undefined) {
      const r = refusalOf(answer, W);
      return { ...base, tone: "bad", label, ...r, actions: ["back"], status: r.refusal.head };
    }
    const { words, notice } = wordsFor(answer, W), d = answer.decision, [headline, rest] = firstSentence(words.answer);
    const partial = state.kind === "partial" || state.kind === "running";
    const out = { ...base, tone: TONE[d.mode] || (d.limit && d.limit.kind === "most-pickers" && d.shown === 8 ? "warn" : "ok"), label, headline, rest, limit: words.limit || null,
      notice: [partial ? W.soFar : null, notice].filter(Boolean).join(" ") || null, chart: chartOf(answer, W), caution: W.caution,
      // behind a closed <details>: its summary says what it is, so the caption is for screen readers only
      table: { caption: W.tableCaption, columns: words.table.columns, rows: words.table.rows, note: words.table.note, closed: true },
      assumed: words.assumptions, notCovered: W.notCovered, problems: words.problems.length ? words.problems : null,
      actions: partial ? ["cancel"] : state.label === "yours" ? ["back"] : [], status: partial ? W.status.partial : state.label === "yours" ? W.status.final : W.status.example };
    if (partial) out.progress = { text: progressText, crews: crewsDone(answer) };
    const day = answer.orders && answer.orders.day;
    if (day && day.all && day.all.length > 1) out.days = { head: W.daysHead, intro: W.daysIntro(day.used), run: W.daysRun, options: day.all.map((x) => ({ value: x.day, text: W.dayOption(x.day, x.lines), selected: x.day === day.used })) };
    return out;
  }
  /** The why answer below the example: the question, the cause in one sentence, the rest, the stages as a table. */
  function whyOf(why, W) {
    const [headline, rest] = firstSentence(why.answer);
    return { head: W.whyHead(why.pickers), intro: W.whyIntro(why.pickers, why.deadline), headline, rest, causes: why.causes || null, moment: why.moment ? W.whyMoment : null,
      notice: why.lang === W.lang ? null : W.englishOnly, table: { caption: why.table.columns[0], columns: why.table.columns, rows: why.table.rows, note: why.table.note, hideCaption: true }, // the first column says it already
      assumed: { head: W.whyAssumed, items: why.assumptions }, problems: why.problems && why.problems.length ? why.problems : null };
  }
  return { contentOf, whyOf, firstSentence, chartOf, refusalOf, clock, textKey };
});
