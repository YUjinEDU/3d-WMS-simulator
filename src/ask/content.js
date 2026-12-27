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

  /**
   * Charts, one per decision, on one scale: rows per crew size from 1 to the largest, in clock minutes (minutes since the first
   * pick trip when the file has no clock), so two days of one file are read against the same ticks. list: [{ decision, title }].
   */
  function chartsOf(list, W, running) { // running: the search goes on, so a crew without a try has not had its turn yet
    const charts = [], values = [];
    let timed = false;
    for (const { decision: d, title } of list) {
      const origin = minuteOf(d.originClock), o = origin === null ? 0 : origin;
      timed = timed || origin !== null;
      if (d.mode === "climb") { // a row per crew, fewest people first; the crews named marked (lab/lib/crew.js climbOf)
        const key = (r) => r.pickers + "/" + r.packers, named = ((d.climb && d.climb.named) || []).map(key);
        const rows = [...d.rows, ...(d.others || [])].sort((a, b) => a.pickers + a.packers - b.pickers - b.packers || a.pickers - b.pickers).map((r) => {
          const label = W.crewLabel(r.pickers, r.packers), p = r.packed, c = { pickers: r.pickers, packers: r.packers, label, climb: true };
          return p ? { ...c, kind: !r.ok ? "failed" : r.tried === 1 ? "scout" : "done", mean: o + p.mean, min: o + p.min, max: o + p.max, chosen: named.includes(key(r)) } : { ...c, kind: "not", note: W.failed, title: label };
        }), drawn = rows.filter((r) => r.mean !== undefined);
        drawn.forEach((r) => values.push(r.min, r.max));
        charts.push(drawn.length ? { title: title === W.chartTitle ? W.chartTitleClimb : title, rows, drawn, deadline: null, packers: null, answer: null } : null);
        continue;
      }
      // "the answer" only beside its own time (not on a chart of other packers)
      const byCrew = new Map((d.rows || []).map((r) => [r.pickers, r])), hi = Math.max(8, ...byCrew.keys()), rows = [], same = (d.chartPackers ?? d.packers) === d.packers;
      for (let n = 1; n <= hi; n++) {
        const r = byCrew.get(n), p = r && r.packed;
        if (!r || !p || d.mode === "untrusted") { const note = r && !p ? W.failed : running ? W.notYet : W.notSimulated; rows.push({ pickers: n, label: W.pickers(n), kind: "not", note, title: `${W.pickers(n)}: ${note}` }); continue; }
        rows.push({ pickers: n, label: W.pickers(n), kind: !r.ok ? "failed" : r.tried === 1 ? "scout" : "done", mean: o + p.mean, min: o + p.min, max: o + p.max, chosen: d.shown === n && same });
      }
      const drawn = rows.filter((r) => r.kind !== "not");
      if (!drawn.length) { charts.push(null); continue; }
      // The scale is set by the answer's crew and the larger ones (and one smaller): a crew far slower is drawn at the edge,
      // with its time written, so the crews that matter are not squeezed into a few pixels.
      const near = d.shown ? drawn.filter((r) => r.pickers >= d.shown - 1) : drawn;
      for (const r of near.length >= 2 ? near : drawn) values.push(r.min, r.max);
      const deadline = d.deadlineMin === null || d.deadlineMin === undefined ? null : { at: o + d.deadlineMin };
      if (deadline) values.push(deadline.at);
      charts.push({ title, rows, drawn, deadline, packers: d.chartPackers ?? null, answer: same ? null : d.packers });
    }
    if (!values.length) return list.map(() => null);
    const at = (t) => (timed ? clock(t) : W.duration(t)), lo = Math.min(...values), top = Math.max(...values), span = top - lo;
    let step = span > 360 ? 120 : span > 150 ? 60 : span > 50 ? 30 : 15;
    // Ticks on whole clock steps (07:30, 08:00 ...), at most six: they must fit a phone.
    const edges = () => [Math.floor((lo - step / 3) / step) * step, Math.ceil((top + step / 3) / step) * step];
    let [from, to] = edges();
    while ((to - from) / step > 5) { step *= 2; [from, to] = edges(); }
    const ticks = [];
    for (let t = from; t <= to + 1e-9; t += step) ticks.push({ at: t, text: at(t) });
    return charts.map((c, i) => {
      if (!c) return null;
      for (const r of c.drawn) Object.assign(r, { meanText: at(r.mean), beyond: r.max > to, note: r.kind === "scout" ? W.oneTry : r.kind === "failed" ? W.failed : r.chosen ? (r.climb ? W.named : W.chosen) : "",
        title: r.climb ? W.rowTitleCrew(r.label, at(r.mean), at(r.min), at(r.max)) : W.rowTitle(r.pickers, at(r.mean), at(r.min), at(r.max)) });
      return { title: c.title, packers: c.packers === null ? null : W.chartPackers(c.packers, c.answer), key: i === list.length - 1 ? W.chartKey : null, rows: c.rows, deadline: c.deadline && { at: c.deadline.at, text: W.deadline(at(c.deadline.at)) }, axis: { from, to, ticks } };
    });
  }
  const chartOf = (answer, W, running) => chartsOf([{ decision: answer.decision, title: W.chartTitle }], W, running)[0];

  // The fields a visitor can name, in the reader's order (lab/lib/columns.js); order and product are needed, the rest help.
  const FIELDS = ["order", "sku", "size", "qty", "time"];
  /** The column form: the file's header, and per field the column chosen now (its index in the header, or -1). */
  const columnForm = (header, chosen, W, intro, fields) => ({ intro, header: header.map(String), none: W.columnNone, keep: W.columnKeep, run: W.columnsRun,
    fields: fields.map((f) => ({ field: f, label: W.fields[f], need: f === "order" || f === "sku", at: chosen[f] === undefined ? -1 : header.map(String).indexOf(String(chosen[f])) })) });

  /** "Your (the example's) file was read as: ...", and the form to correct it when the file's header came with the answer. */
  function readingOf(answer, W) {
    const cols = (answer.orders && answer.orders.columns) || {}, pairs = FIELDS.filter((f) => cols[f] !== undefined && cols[f] !== null).map((f) => [W.fields[f], String(cols[f])]);
    if (!pairs.length) return null;
    const header = Array.isArray(answer.header) && answer.header.length ? answer.header : null;
    return { text: W.readAs(pairs), fix: header ? { summary: W.readFix, ...columnForm(header, cols, W, null, FIELDS) } : null };
  }

  /**
   * A refusal: "this order file cannot be used yet:\n- reason\n- reason\nnext step", or one sentence about the day or the
   * deadline. With ask (what the reader is not sure of) it is a question with one button per column that could be meant.
   */
  function refusalOf(answer, W) {
    // The kind of refusal from the reader's sentences; what is shown, from the page's words of them if any.
    const own = answer.words && answer.words[W.lang] && answer.words[W.lang].refused, kind = answer.refused.split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2));
    const lines = (own || answer.refused).split("\n"), reasons = lines.filter((l) => l.startsWith("- ")).map((l) => l.slice(2));
    const more = reasons.length && /^and \d+ more$/.test(reasons.at(-1)) ? Number(/\d+/.exec(reasons.pop())[0]) : 0;
    const list = reasons.length ? reasons : [own || answer.refused]; // one sentence: the page's words of it too
    const roomShort = !!(answer.words && answer.words.en && answer.words.en.room);
    // A needed column nothing looks like cannot be asked with buttons: the form with the whole header asks.
    const open = answer.ask || [], blank = open.some((x) => (x.field === "order" || x.field === "sku") && !(x.candidates && x.candidates.length));
    const asks = blank ? [] : open.filter((x) => x.candidates && x.candidates.length);
    const columns = blank || (!asks.length && kind.length > 0 && kind.every((r) => /^no (order number|product) column found: /.test(r)));
    const ask = asks.length ? { intro: W.askIntro, questions: asks.map((x) => ({ text: W.askQuestion(W.fields[x.label === "date" ? "date" : x.field] || String(x.label)),
      choices: x.candidates.map((c) => ({ text: W.askUse(String(c.column)), why: W.askWhy(String(c.why || "")), samples: Array.isArray(c.samples) && c.samples.length ? W.samples(c.samples.slice(0, 4).map(String)) : null,
        option: { ...(x.option || {}), [x.field]: String(c.column) } })) })) } : null;
    return {
      // a room too small for the file: the room is short, not the file (the sentence names the form's button)
      refusal: { head: ask ? W.askHead : columns ? W.columnsHead : roomShort ? W.roomShortHead : W.refusedHead, reasons: list, more: more ? W.refusedMore(more) : null, next: columns || ask || roomShort ? null : W.refusedNext, said: W.readerSaid },
      columns: columns ? columnForm(answer.header || [], {}, W, W.columnsIntro, ["order", "sku"]) : null, ask,
    };
  }

  const TONE = { none: "warn", unfinished: "bad", untrusted: "bad" }, RANK = { ok: 0, warn: 1, bad: 2 };
  const toneOf = (d) => TONE[d.mode] || (d.limit && d.limit.kind === "most-pickers" && d.shown === 8 ? "warn" : "ok");
  const unique = (lists) => [...new Set(lists.flat())];
  // What was assumed: first the sentences that could change the decision (answerWords.js open), then the rest; all of it in
  // one fold of the page. An answer without open flags (saved before them) has every sentence first.
  const folded = (open, more) => ({ open, more });
  const foldOf = (w) => folded(w.assumptions.filter((_, i) => !w.open || w.open[i]), w.open ? w.assumptions.filter((_, i) => !w.open[i]) : []);
  /** The day select: the file's days; for an answer of two days, or a file with enough days for one, also "a normal day and the busiest day" (no day). */
  function daysOf(answer, W, both) {
    const day = answer.orders && answer.orders.day;
    if (!day || !day.all || day.all.length < 2) return null;
    const options = day.all.map((x) => ({ value: x.day, text: W.dayOption(x.day, x.lines), selected: !both && x.day === day.used }));
    if (both || day.all.length >= 5) options.unshift({ value: "", text: W.daysBoth, selected: both }); // 5 days: what a normal day takes (lab/lib/orderDay.js)
    return { head: W.daysHead, intro: both ? W.daysIntroBoth : W.daysIntro(day.used, day.by), run: W.daysRun, options };
  }

  function contentOf(state, W) {
    const base = { kind: state.kind, tone: "ok", label: null, reading: null, headline: null, rest: null, restMore: null, watch: false, limit: null, caution: null, notice: null, chart: null, charts: null, parts: null, table: null, tables: null,
      assumed: null, notCovered: null, problems: null, days: null, refusal: null, columns: null, ask: null, progress: null, error: null, actions: [], status: "" };
    // inRoom: asked in the visitor's room (page.js); exampleOrders: the example's orders in it
    const label = state.inRoom ? (state.exampleOrders ? W.exampleRoomLabel : W.roomLabel(String(state.fileName || W.pastedName))) + (state.changed ? W.changedRoom : "")
      : state.label === "example" ? W.exampleLabel : state.label === "late" ? W.lateLabel : W.yoursLabel(String(state.fileName || W.pastedName));
    if (state.kind === "reading") return { ...base, tone: "busy", label, progress: { text: W.reading(String(state.fileName || W.pastedName)), crews: null }, actions: ["cancel"], status: W.reading(String(state.fileName || W.pastedName)) };
    if (state.kind === "cancelled") return { ...base, tone: "warn", label, headline: W.cancelled, actions: ["back"], status: W.cancelled };
    if (state.kind === "error") return { ...base, tone: "bad", label, error: { head: W.errorHead, text: W.errorText, detail: String(state.error || "") }, actions: ["retry", "back"], status: W.errorHead };
    if (state.kind === "unavailable") return { ...base, tone: "warn", label, error: { head: W.unavailableHead, text: state.tooBig ? W.tooBig(state.tooBig) : state.missing ? W.unsupported(String(state.missing)) : W.unavailableText, detail: "" }, actions: ["back"], status: W.unavailableHead };
    const progressText = [W.running, state.done ? W.progress(state.done) : ""].filter(Boolean).join(" ");
    // The engine's partial is { estimate, rounds: [{ role, day, decision }] }; the stand-in's is one { decision }.
    const roundsOf = (p) => (!p ? [] : p.rounds ? p.rounds : p.decision ? [p] : []);
    // Crews with every try done; before any, tries already in are first results (one try each), not nothing.
    const trying = (a) => (a && a.trying ? W.trying(a.trying) : null); // engine partial.trying
    const crewsDone = (answer) => { const last = roundsOf(answer).at(-1), rows = (last && last.decision.rows) || [], c = rows.filter((r) => r.complete).map((r) => r.pickers); return c.length ? W.crewsDone(c.join(", ")) : rows.some((r) => r.packed) ? W.firstResults : W.noneDone; };
    if (state.kind === "running" && !(state.answer && (state.answer.words || state.answer.answer))) {
      // Rows so far, and no sentence yet: the answer is worded when the search ends. One chart per day, on one scale.
      const rounds = roundsOf(state.answer), e = state.answer && state.answer.estimate;
      const charts = chartsOf(rounds.map((r) => ({ decision: r.decision, title: r.role && rounds.length > 1 ? W.partTitle(r.role, String(r.day)) : W.chartTitle })), W, true).filter(Boolean);
      return { ...base, tone: "busy", label, chart: charts[0] || null, charts: charts.length > 1 ? charts : null, actions: ["cancel"], status: W.running,
        progress: { text: progressText, crews: crewsDone(state.answer), trying: trying(state.answer), estimate: e ? W.estimate(W.seconds(e.lowSec), W.seconds(e.highSec), e.rows, e.jobs) : null, background: e ? W.background : null } };
    }
    const answer = state.answer;
    if (answer.refused !== undefined) {
      const r = refusalOf(answer, W);
      return { ...base, tone: "bad", label, ...r, actions: ["back"], status: r.refusal.head };
    }
    const { words, notice } = wordsFor(answer, W), partial = state.kind === "partial" || state.kind === "running";
    const notCovered = state.inRoom ? W.notCoveredRoom : W.notCovered;
    // the example's own file: how it was read is not said (nothing to correct); a visitor's file: said, with the form
    const done = { label, listRead: words.listRead || null, reading: state.label === "yours" && !state.exampleOrders ? readingOf(answer, W) : null, caution: state.inRoom ? W.cautionRoom : W.caution, notCovered, watch: !partial, actions: partial ? ["cancel"] : state.label === "yours" ? ["back"] : [],
      times: !partial && !!answer.workday, // times.js
      status: partial ? W.status.partial : state.label === "yours" ? W.status.final : W.status.example };
    if (answer.parts) {
      // Several days: one headline, each day's answer and chart (one scale); what is assumed said once.
      const each = answer.parts.map((p, i) => ({ p, w: (words.parts && words.parts[i]) || { ...p, title: W.partTitle(p.role, p.day) } }));
      const charts = chartsOf(each.filter((x) => x.p.decision).map((x) => ({ decision: x.p.decision, title: null })), W);
      let k = 0;
      const parts = each.map(({ p, w }) => { const [h, after] = firstSentence(w.answer || ""), [rest, restMore] = firstSentence(after); return { title: w.title, headline: h, rest: rest || null, restMore: restMore || null, limit: (p.decision && w.limit) || null, chart: p.decision ? charts[k++] : null, tone: p.decision ? toneOf(p.decision) : "warn" }; });
      const simulated = each.filter((x) => x.p.decision);
      const problems = unique(simulated.map((x) => x.w.problems || []));
      return { ...base, ...done, tone: parts.reduce((t, p) => (RANK[p.tone] > RANK[t] ? p.tone : t), "ok"), headline: words.answer, notice, parts,
        tables: simulated.map(({ w }) => ({ caption: W.tableFor(w.title), columns: w.table.columns, rows: w.table.rows, note: w.table.note, closed: true })),
        // What both days assume is said once; what differs (the day, its clock) under the day's title.
        assumed: (() => {
          const all = simulated.map((x) => x.w.assumptions), common = all[0].filter((a) => all.every((l) => l.includes(a)));
          const isOpen = (x, a) => { const i = x.w.assumptions.indexOf(a); return !x.w.open || !!x.w.open[i]; };
          const pick = (open) => [...common.filter((a) => isOpen(simulated[0], a) === open),
            ...simulated.flatMap((x) => x.w.assumptions.filter((a) => !common.includes(a) && isOpen(x, a) === open).map((a) => W.forDay(x.w.title, a)))];
          return folded(pick(true), pick(false)); })(), problems: problems.length ? problems : null, days: daysOf(answer, W, true) };
    }
    // the headline, one sentence under it; the others in the fold with the limit
    const d = answer.decision, [headline, after] = firstSentence(words.answer), [rest, restMore] = firstSentence(after);
    const out = { ...base, ...done, tone: toneOf(d), headline, rest: rest || null, restMore: restMore || null, limit: words.limit || null,
      notice: [partial ? W.soFar : null, notice].filter(Boolean).join(" ") || null, chart: chartOf(answer, W, partial),
      // behind a closed <details>: its summary says what it is, so the caption is for screen readers only
      table: { caption: W.tableCaption, columns: words.table.columns, rows: words.table.rows, note: words.table.note, closed: true },
      assumed: foldOf(words), problems: words.problems.length ? words.problems : null, days: daysOf(answer, W, false) };
    if (partial) out.progress = { text: progressText, crews: crewsDone(answer), trying: trying(answer) };
    return out;
  }
  /** The why answer below the example: the question, the cause in one sentence, the rest, the stages as a table. */
  function whyOf(why, W) {
    const own = why.words && why.words[W.lang], s = own || why, [headline, rest] = firstSentence(s.answer);
    return { head: W.whyHead(why.pickers), intro: W.whyIntro(why.pickers, why.deadline), headline, rest, causes: s.causes || null, show: !!(why.moment && why.moment.peak), lang: own ? W.lang : why.lang || "en",
      notice: own || why.lang === W.lang ? null : W.englishOnly, table: { caption: s.table.columns[0], columns: s.table.columns, rows: s.table.rows, note: s.table.note, hideCaption: true }, // the first column says it already
      assumed: { head: W.whyAssumed, items: s.assumptions }, problems: s.problems && s.problems.length ? s.problems : null };
  }
  return { contentOf, whyOf, firstSentence, chartOf, chartsOf, refusalOf, clock, textKey };
});
