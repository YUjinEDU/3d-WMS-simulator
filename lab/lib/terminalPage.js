"use strict";
// The people answer as a page for a terminal. It does not word anything: the sentences are the answer's own (crewWords.js,
// crewDays.js) and the tool's text and --json stay as they are (the page and the Python client read those). This only lays
// them out:
// - the answer and the table come first, in at most 80 columns (the width of the window when it is narrower, wider
//   prose up to 100 when it is wider);
// - the table has headings of one word, a legend line under it, plain ASCII signs, and becomes one line per crew when
//   even that does not fit;
// - on a screen (a terminal, not --all) the assumptions are summed up in one paragraph at the end, because the end is what
//   stays on screen; sent into a file, or with --all, every assumption is printed.
const SHORT = { Pickers: "Pickers", Packers: "Packers", "Last pick": "Picked", "Last order packed": "Packed", "Range over tries": "Range",
  "Saved by the last picker": "Saved", "Waiting in aisles": "Aisles", Tries: "Tries" };
const LEGEND = { Picked: "last pick", Packed: "last order packed (mean over the tries)", Range: "earliest to latest finish over the tries",
  Saved: "what the last picker added saves", Aisles: "share of the pickers' time spent waiting in aisles" };
// Our own signs in plain ASCII, so that only the visitor's own letters can break where a shell re-encodes (Windows PowerShell's >).
const ascii = (s) => String(s).replace(/[\u2013\u2014\u2212]/g, "-").replace(/\u2026/g, "...").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\u00a0/g, " ");

function wrap(text, width, lead = "", rest = lead) {
  const out = [];
  ascii(text).split("\n").forEach((para, k) => {
    let pre = k ? rest : lead, line = pre;
    const words = para.split(" ").reduce((ws, x) => (/^%/.test(x) && ws.length ? (ws[ws.length - 1] += " " + x, ws) : (ws.push(x), ws)), []); // "5 %" stays on one line
    for (const word of words) {
      if (line.length > pre.length && line.length + 1 + word.length > width) { out.push(line); pre = rest; line = rest; }
      line += (line.length > pre.length ? " " : "") + word;
    }
    out.push(line.trimEnd());
  });
  return out.join("\n");
}
const list = (items, width) => items.map((a) => wrap(a, width, "- ", "  ")).join("\n");

/** The table at most `width` wide: short headings and a legend, or one line per row when that is still too wide. */
function table(t, width, note = true, legendToo = true) {
  const marks = new Map(); // a cell such as "1 (finding the way)" becomes "1*", its words go to the legend
  const rows = t.rows.map((r) => r.map((c) => {
    let cell = ascii(c);
    const m = /^(\d+) \((.+)\)$/.exec(cell);
    if (m) { if (!marks.has(m[2])) marks.set(m[2], "*".repeat(marks.size + 1)); cell = m[1] + marks.get(m[2]); }
    return cell.replace(/^(\d\d:\d\d) to (\d\d:\d\d)$/, "$1-$2");
  }));
  const head = t.columns.map((h) => SHORT[h] ?? h), widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells) => cells.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd();
  const legend = [...head.map((h) => LEGEND[h] && `${h}: ${LEGEND[h]}`).filter(Boolean), ...[...marks].map(([words, mark]) => `${marks.get(words)}: ${words}`)].join(". ") + ".";
  if (widths.reduce((n, w) => n + w + 2, -2) <= Math.min(width, 80)) return [line(head), ...rows.map(line), ...(legendToo ? [wrap(legend, width)] : []), ...(note ? [wrap(t.note, width)] : [])].join("\n");
  // One line per crew: every column named in full, as the answer's own headings.
  const marked = [...marks].map(([words, mark]) => `${mark}: ${words}`).join(". ");
  return [...rows.map((r) => wrap(r.map((c, i) => (c === "-" ? null : `${ascii(t.columns[i])} ${c}`)).filter(Boolean).join(", "), width, "- ", "  ")),
    ...(marked ? [wrap(marked + ".", width)] : []), ...(note ? [wrap(t.note, width)] : [])].join("\n");
}

function section(p, width, w, note, legendToo = true) {
  const out = [wrap(p.answer, width)];
  if (p.listRead) out.push(wrap(p.listRead, width)); // how the visitor's list was read: never held back for --all
  if (p.limit) out.push(wrap(p.limit, width));
  if (p.table) out.push(table(p.table, width, note, legendToo));
  if (p.problems?.length) out.push(`${w.problemsHead}\n${list(p.problems, width)}`);
  return out;
}

/**
 * answer: the people tool's answer (one day, or parts for several). words: crewWords.words(lang). title(part): a day's title.
 * Returns the page as text.
 */
function peoplePage(answer, { width = 80, screen = false, words: w, title, cmd = "", all = false }) {
  width = Math.max(50, Math.min(width, 100));
  const out = answer.reading ? [wrap(answer.reading, width)] : [], assumed = [], short = screen && !all; // short: the table's note and most assumptions wait for --all
  const add = (xs) => { for (const a of xs || []) if (!assumed.includes(a)) assumed.push(a); };
  if (answer.parts) {
    out.push(wrap(answer.answer, width));
    if (answer.listRead) out.push(wrap(answer.listRead, width));
    let tables = 0; // the legend under the first table only
    for (const p of answer.parts) {
      out.push(`== ${ascii(title(p))} ==`);
      if (p.skipped !== undefined || !p.table) { out.push(wrap(p.answer, width)); continue; }
      out.push(...section(p, width, w, !short, !tables++));
      add(p.assumptions);
    }
  } else { out.push(...section(answer, width, w, !short)); add(answer.assumptions); }
  if (short && assumed.length) {
    // The end of the output is what a terminal keeps in view: the answer's table, then one paragraph that says what the
    // numbers rest on and where every assumption is.
    out.push(wrap(`${w.assumedHead.replace(/:$/, "")}, ${assumed.length} points in all, the first two: ${assumed.slice(0, 2).map((a) => a.split(/(?<=\.) /)[0]).join(" ")} `
      + `To read them all, and the table's note: add --all, or --out answer.txt.`, width));
  } else if (assumed.length) out.push(`${w.assumedHead}\n${list(assumed, width)}`);
  const more = alsoOf([answer.ctx, ...(answer.parts ?? []).map((p) => p.ctx)]);
  if (more.length) out.push(wrap(w.also(more), width));
  return out.join("\n\n") + "\n";
}
// The options the answer's sentences are about (question.js also), once for all days: the last line, as in the tool's text.
function alsoOf(ctxs) {
  const out = [];
  for (const c of ctxs) for (const o of c?.also ?? []) if (!out.some((x) => x.option === o.option)) out.push(o);
  return out;
}

/** The why answer in at most 80 columns (as people): the answer, the causes, the table, the problems, the assumptions, what else can be said. */
function whyPage(answer, { width = 80, words: w, also }) {
  width = Math.max(50, Math.min(width, 100));
  const out = [...(answer.reading ? [wrap(answer.reading, width)] : []), wrap(answer.answer, width), ...(answer.causes ? [wrap(answer.causes, width)] : [])];
  if (answer.table?.rows.length) out.push(table(answer.table, width, true, false));
  if (answer.problems?.length) out.push(`${w.problemsHead}\n${list(answer.problems, width)}`);
  if (answer.assumptions?.length) out.push(`${w.assumedHead}\n${list(answer.assumptions, width)}`);
  if (answer.also?.length) out.push(wrap(also(answer.also), width));
  return out.join("\n\n") + "\n";
}
module.exports = { peoplePage, whyPage, table, ascii, wrap };
