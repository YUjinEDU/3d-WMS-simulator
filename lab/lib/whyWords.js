"use strict";
// Every sentence of the "why are we late" answer, in one place. English first; a Korean table can sit beside EN with the
// same keys. decide() (why.js) gives codes and seconds; this file only turns them into words. Clock, duration, stock and
// layout sentences are the people answer's own (crewWords.js), so the two answers say them the same way.
const { BREAK_MIN, EVERY_H } = require("./breaks");
const crew = require("./crewWords");

const EN = {
  orders: (n) => `${n} order${n === 1 ? "" : "s"}`,
  tries: (n) => `${n} tr${n === 1 ? "y" : "ies"}`,
  pct: (x) => `${Math.round(100 * x)} %`,
  cause: {
    pickers: "Waiting for a free picker",
    packing: "Waiting at packing",
    gather: "Waiting for the trip to be filled",
    trips: "Long trips",
    aisles: "Waiting in the aisles",
    work: "The order's own picking",
    records: "Waiting for pick confirmations",
    held: "Held as an exception",
    rest: "Time the engine does not record",
  },
  // How a stage group reads in the table.
  stage: {
    pickers: "waiting for a free picker", packing: "waiting at the packing bench and being packed", gather: "waiting for the trip to be filled (the rest of its orders)",
    trips: "walking, and other orders' stops on the same trip",
    aisles: "standing, waiting for others in the aisles", work: "picking its own lines, trip start and unloading", records: "waiting for the WMS to take the pick confirmations",
    held: "held as an exception (a line short with its pair at packing, or a carton refused)", rest: "not recorded by the engine",
  },
  change: {
    "pickers+1": (q) => `one more picker (${q.pickers + 1})`, "packers+1": (q) => `one more packer (${q.packers + 1})`,
    "smaller-trips": (q) => `trips half as large (up to ${Math.max(1, Math.floor(q.linesPerWave / 2))} pieces or ${Math.floor(q.waveWindowMin / 2)} min of orders)`,
    spread: () => "routes that keep out of aisles where others will be",
  },
  untestable: {
    "most-pickers": "8 pickers is the most this model has, so one more cannot be tried",
    "most-packers": "8 packers is the most this model has, so one more cannot be tried",
    "named-waves": "your file names its own waves, so smaller trips cannot be tried without changing the file",
    "smallest-trips": "the trips are already as small as they can be",
    nothing: "there is nothing to try for it here",
  },

  // headline
  perTry: (xs) => { const lo = Math.min(...xs), hi = Math.max(...xs); return lo === hi ? `${lo} on each try` : `${lo} to ${hi} per try`; },
  onTime: (w, last, room, deadline, n) => `No order is late: on all ${w.tries(n)} the last one is packed ${last}, ${room} before your deadline of ${deadline}.`,
  arriveLate: (w, per, deadline) => `Some orders arrive only after your deadline of ${deadline} (${w.perTry(per)}), so nothing can put them on time. Every other order is packed in time.`,
  found: (w, cause, change, rescued, late, n, newly) => `${cause}. With ${change}, ${rescued} of ${late} late orders are on time (on the same ${w.tries(n)})` +
    `${late > rescued ? `; ${late - rescued} still late` : ""}${newly ? `; ${w.orders(newly)} late instead` : ""}.`,
  notFound: (w, cause) => `The late orders spend most of their time on: ${cause.toLowerCase()}. No change that was tried puts enough of them on time.`,
  untested: (w, cause, why) => `The late orders spend most of their time on: ${cause.toLowerCase()}. It was not tried: ${why}.`,
  nothing: () => "No try gave a usable result; see the runs that went wrong below.",
  lateCount: (w, late, total, n, deadline) => `${late} of ${total} orders over ${w.tries(n)} are packed after ${deadline}.`,
  tenth: (w, leadMin) => `You gave no deadline, so "late" here means the slowest tenth of the orders: ${leadMin} or more from arrival to packed.`,
  lost: (w, per) => `Orders that arrive after the deadline (${w.perTry(per)}) cannot be on time and are left out below.`,
  allPacked: (w, n) => `Every order of the file is packed on ${n === 1 ? "the try" : `each of the ${n} tries`}.`,
  notAllPacked: (w, parts) => `Not every order of the file is packed: ${parts.join("; ")}.`,
  neverShort: (w, per) => `${w.perTry(per)} with every line short (nothing to pack)`,
  neverOpen: (w, per) => `${w.perTry(per)} still open when the run ended`,
  neverHeld: (w, per) => `${w.perTry(per)} held as an exception at packing`,
  held: (w, per, why) => `Some orders are never packed (${w.perTry(per)}): they are held back at packing${why.length ? ` (${why.map((x) => `"${x}"`).join(", ")})` : ""}. No change of crew or trips helps; they are left out below.`,

  // causes
  triedNot: (w, change, rescued, late, newly) => `With ${change} only ${rescued} of ${late} late orders are on time${newly ? ` and ${newly} others become late` : ""}, so that is not it.`,
  cannot: (w, cause, why) => `${cause}: ${why}.`,
  next: (w, cause) => `The next largest share, not tried: ${cause.toLowerCase()}.`,
  againstControl: "The routes are compared with the same fixed routes without that rule, since the rule also fixes each route at the start.",
  agree: (w, cause, k, n) => `${cause} is the largest share of the late orders' time on ${k} of ${w.tries(n)} with late orders.`,
  helpedOn: (w, k, n) => `The change helps on ${k} of ${w.tries(n)} with late orders.`,
  fewTries: (w, k, n) => `Orders are late on only ${k} of ${w.tries(n)}; on the others everything is in time.`,
  disagree: (w, list) => `No single cause: the tries disagree (${list}).`,
  disagreeHelps: (w, k, n) => `the change helps on ${k} of ${n}`,
  disagreeShares: (w, causes) => `largest share: ${causes.join("; ")}`,
  failedTries: (w, n) => `${w.tries(n)} of the change did not finish usefully and ${n === 1 ? "is" : "are"} left out.`,

  // the place and the moment
  place: (s, racks) => s.kind === "aisle" ? `the aisle at racks ${racks.join(", ")}` : s.kind === "corridor" ? `the ${({ LC: "west", CC: "centre", RC: "east" })[s.id]} corridor` : s.kind === "packing" ? "the packing bench" : s.kind === "start" ? "the start, with no picker free" : "open floor",
  stretch: (w, cause, place, from, to, covered, orders, seed, tick) => `Worst stretch: ${place}, ${from} to ${to} (${covered} of waiting), ${w.orders(orders)} late, on try ${seed}.`,
  pickerStretch: (w, from, to, orders, seed, tick) => `Longest stretch without a free picker for the late orders: ${from} to ${to}, ${w.orders(orders)} waiting, on try ${seed}.`,
  aislesWorst: "Aisle waiting is a worst case: aisles here are 1.47 m and nobody can pass. Against a real pick log, meeting others cost much less than in this model (docs/data/model-check.md).",

  // table
  head: ["Where the late orders' time went", "Per late order", "Share"],
  tryProblem: (w, p) => `try ${p.seed}: ${p.status === "stuck" ? "pickers got stuck in the aisles; this try is left out" : p.error ?? p.status}`,
  tableNote: (n, kind) => `Mean over the late orders of ${n === 1 ? "the try" : `all ${n} tries`}${kind === "tenth" ? " (the slowest tenth)" : ""}, from the order's own time in the file to packed. The stages add up to that time exactly.`,

  // assumptions
  assumedHead: "Assumed:",
  rule: (w, helps) => `A change "puts orders on time" when, over the same tries, at least ${w.pct(helps)} of the late orders are packed in time, after subtracting orders that become late instead.`,
  trials: (n) => `Each setting is tried ${n} times with different luck (walking pace, interruptions); a change is run on the same tries.`,
  // assumed: { pickers, packers } true for a number the user did not give (4 each): said as assumed, with what finds one.
  crewGiven: (w, p, k, assumed = {}) => `${assumed.pickers || assumed.packers ? "Crew" : "Crew as you gave it"}: ${crew.words().pickers(p)}${assumed.pickers ? " (assumed, as none was given)" : ""} and ${crew.words().packers(k)}${assumed.packers ? " (assumed, as none was given; the people tool finds the fewest packers that keep up)" : ""}, there from start to end. Pickers rest ${BREAK_MIN} min about every ${EVERY_H} hours, in a quiet moment when there is one; packers work without breaks.`,
};
// Whether every order of the file was packed (the engine's own count), and the held orders' sentence.
function packedLines(w, d) {
  const np = d.neverPacked, out = [];
  if (np) {
    const any = (xs) => xs.some((x) => x > 0);
    const parts = [any(np.held) && w.neverHeld(w, np.held), any(np.short) && w.neverShort(w, np.short), any(np.open) && w.neverOpen(w, np.open)].filter(Boolean);
    out.push(parts.length ? w.notAllPacked(w, parts) : w.allPacked(w, np.orders.length));
  }
  if (d.held) out.push(w.held(w, d.perTry.held, d.heldWhy));
  return out;
}

const LANGS = { en: EN, ko: require("./whyWords.ko") };
const words = (lang = "en") => ({ ...crew.words(lang), ...EN, ...(LANGS[lang] || {}) });

/** decision from why.decide; ctx: what the tool knows (origin, question, assumptions from the file). Returns { answer, causes, table, assumptions, problems, moment }. */
function render(decision, ctx, lang = "en") {
  const w = words(lang), q = ctx.question, k = ctx.origin !== null, at = (sec) => (k ? w.clock(ctx.origin + sec / 60) : w.duration(sec / 60));
  const dur = (sec) => w.duration(sec / 60), deadline = q.deadlineMin === null ? null : at(q.deadlineMin * 60);
  const answer = [], causes = [];
  let moment = null;
  const n = decision.tries.length;
  if (decision.mode === "nothing") answer.push(w.nothing());
  else if (decision.mode === "on-time") {
    const last = Math.max(...decision.tries.map((t) => t.lastPackedSec));
    answer.push(w.onTime(w, w.when(at(last), k), dur(decision.roomSec), deadline, n));
    answer.push(...packedLines(w, decision));
  } else if (decision.mode === "arrive-late") {
    answer.push(w.arriveLate(w, decision.perTry.lost, deadline));
    answer.push(...packedLines(w, decision));
  } else {
    const changeText = (c) => w.change[c.change](q);
    const tested = decision.causes.filter((c) => c.effect), found = tested.find((c) => c.effect.helps);
    if (found) answer.push(w.found(w, w.cause[found.cause], changeText(found), found.effect.rescued, found.effect.late, found.effect.seeds, found.effect.newly));
    else if (tested.length) answer.push(w.notFound(w, w.cause[decision.main]));
    else answer.push(w.untested(w, w.cause[decision.main], w.untestable[decision.causes.find((c) => c.cause === decision.main)?.untestable ?? "nothing"]));
    if (decision.kind === "deadline") answer.push(w.lateCount(w, decision.late, decision.tries.reduce((x, t) => x + t.orders, 0), n, deadline));
    else answer.push(w.tenth(w, dur(Math.min(...decision.tries.map((t) => t.rule.leadSec)))));
    if (decision.lost) answer.push(w.lost(w, decision.perTry.lost));
    answer.push(...packedLines(w, decision));
    if (decision.lateTries < n) causes.push(w.fewTries(w, decision.lateTries, n));
    if (found) causes.push(w.helpedOn(w, found.effect.helpedSeeds, found.effect.lateSeeds));
    else if (decision.single) causes.push(w.agree(w, w.cause[decision.suspects[0].cause], decision.agree, decision.of));
    if (!decision.single) causes.push(w.disagree(w, found ? w.disagreeHelps(w, found.effect.helpedSeeds, found.effect.lateSeeds) : w.disagreeShares(w, decision.tops.map((t) => w.cause[t].toLowerCase()))));
    if (found?.change === "spread") causes.push(w.againstControl);
    // The other causes, one sentence each; with the headline, two causes at most.
    const others = decision.causes.filter((c) => c !== found && (c.effect || c.untestable));
    for (const c of others) {
      if (c.effect) causes.push(w.triedNot(w, changeText(c), c.effect.rescued, c.effect.late, c.effect.newly) + (c.change === "spread" ? " " + w.againstControl : ""));
      else if (!(c.cause === decision.main && !tested.length)) causes.push(w.cannot(w, w.cause[c.cause], w.untestable[c.untestable]));
      if (c.effect?.failed) causes.push(w.failedTries(w, c.effect.failed));
    }
    if (found?.effect.failed) causes.push(w.failedTries(w, found.effect.failed));
    if (decision.next) causes.push(w.next(w, w.cause[decision.next]));
    const s = decision.stretch;
    if (s) {
      moment = { seed: s.seed, tick: s.tick, fromSec: s.fromSec, toSec: s.toSec, place: s.place.kind === "aisle" || s.place.kind === "corridor" ? s.place.id : s.place.kind, orders: s.orders, ...(s.peak && { peak: s.peak }) };
      causes.push(s.place.kind === "start" ? w.pickerStretch(w, at(s.fromSec), at(s.toSec), s.orders, s.seed, s.tick)
        : w.stretch(w, w.cause[s.cause], w.place(s.place, s.place.racks ?? []), at(s.fromSec), at(s.toSec), dur(s.coveredSec), s.orders, s.seed, s.tick));
    }
    if (decision.main === "aisles" || s?.cause === "aisles" || decision.causes.some((c) => c.cause === "aisles" && (c.effect || c.untestable))) causes.push(w.aislesWorst);
  }
  const rows = decision.table ? groupRows(decision.table) : [];
  const total = rows.reduce((x, r) => x + r[1], 0);
  const table = { columns: w.head, note: w.tableNote(n, decision.kind), rows: rows.filter((r) => r[1] >= 30 || r[1] / total >= 0.01).map(([g, sec]) => [w.stage[g], dur(sec), total ? w.pct(sec / total) : "-"]) };
  const aisles = table.rows.some((r) => r[0] === w.stage.aisles);
  // ctx.assumptions: the sentences about the file, or a function of the language's words (answerWords.js whyWordsOf)
  const assumptions = [w.crewGiven(w, q.pickers, q.packers, q.assumed), ...(typeof ctx.assumptions === "function" ? ctx.assumptions(w) : ctx.assumptions), w.trials(q.seeds.length), w.rule(w, decision.rule.helps),
    ...(aisles && !causes.includes(w.aislesWorst) ? [w.aislesWorst] : [])];
  return { answer: answer.join(" "), causes: causes.join(" "), table, assumptions, moment, problems: decision.problems.map((p) => w.tryProblem(w, p)) };
}
const why = require("./why");
function groupRows(table) {
  return why.CAUSES.map((c) => [c.key, c.stages.reduce((x, s) => x + (table[s] || 0), 0)]).filter((r) => r[1] > 0).sort((a, b) => b[1] - a[1]);
}

/** The whole answer as plain text for a terminal. */
function text(r, lang = "en") {
  const w = words(lang), widths = r.table.columns.map((h, i) => Math.max(h.length, ...r.table.rows.map((x) => x[i].length)));
  const line = (cells) => cells.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd();
  return [...(r.reading ? [r.reading, ""] : []), r.answer, ...(r.listRead ? ["", r.listRead] : []), ...(r.causes ? ["", r.causes] : []), ...(r.table.rows.length ? ["", line(r.table.columns), ...r.table.rows.map(line), r.table.note] : []),
    ...(r.problems.length ? ["", w.problemsHead, ...r.problems.map((p) => "- " + p)] : []),
    "", w.assumedHead, ...r.assumptions.map((a) => "- " + a), ...(r.also?.length ? ["", require("./crewWords").words(lang).also(r.also)] : []), ""].join("\n");
}
module.exports = { render, text, words, LANGS };
