"use strict";
// "How many people do I need?" for a file of several days has two honest answers: for a normal day, and for the busiest day. Hiring for the
// peak alone is the expensive mistake, hiring for the normal day alone the late one. The pure part of that two-day answer, no files and no
// engine (like crew.js and crewWords.js), so the browser can use it and the tests need no simulation:
//
//   plan(split, { day, which })          which days to answer: [{ role, day, units, orders }] and why; split is orderDay.splitDays' result
//   secondQuestion(question, first)      the busiest day's question once the normal day is decided: starts from the normal day's crew
//   headline(parts, ctx)                 one sentence (or two) over both answers
//   joinText(headline, parts, lang)      the whole answer as terminal text: headline, then each day's answer, assumptions said once
//
// What the caller (people.js) does with it: splitDays(text, { which: "largest" }) -> plan -> for each ask, splitDays(text, { day }) gives
// that day's text; crew.js decides the first day (the normal one), secondQuestion() shapes the question of the second, crewWords.render()
// words each, headline() and joinText() put them together. Runs already done are kept by content (trials.js), so asking again repeats nothing.
const { MIN_DAYS_NORMAL } = require("./orderDay");
const { words, text: textOf } = require("./crewWords");

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2027-03-12" -> "12 March" (with the year when asked: a file over two calendar years has two 12 Marches). */
const dayName = (iso, withYear = false) => { const [y, m, d] = iso.split("-").map(Number); return `${d} ${MONTHS[m - 1]}${withYear ? " " + y : ""}`; };
const thousands = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const plural = (n, one) => `${thousands(n)} ${one}${n === 1 ? "" : "s"}`;

/**
 * split: splitDays' result for the whole file (days, normal, busiest). input: { day, which } as the user gave them.
 * Returns { asks, reason, error }: asks is [{ role: "normal" | "busiest" | "given" | "both", day, units, orders }], normal first.
 *   reason: "given" (day asked for), "which" (which asked for), "single" (one day or none: nothing to choose), "few" (2 to 4 days: no normal day,
 *   the busiest only), "same" (the normal day is the busiest the engine takes: one answer for both), "normal-too-big" (the normal day does
 *   not fit the engine: the busiest only), or null (two days answered).
 */
function plan(split, { day, which } = {}) {
  const days = split.days, info = (d, role) => ({ role, day: d.day, units: d.units, orders: d.orders });
  if (day) {
    const d = days.find((x) => x.day === day);
    return d ? { asks: [info(d, "given")], reason: "given", error: null } : { asks: [], reason: "given", error: `the file has no orders on ${day}; its days are ${days.map((x) => x.day).join(", ")}` };
  }
  if (days.length < 2) return { asks: [], reason: "single", error: null };
  const byUnits = [...days].sort((a, b) => b.units - a.units || (a.day < b.day ? -1 : 1)), largest = byUnits.find((d) => d.fits);
  if (!largest) return { asks: [], reason: null, error: "no day of the file fits the engine: give part of one day (the orders of the morning, say)" };
  const normal = split.normal ? days.find((d) => d.day === split.normal) : null;
  if (which) {
    const d = which === "normal" ? normal : which === "busiest" ? byUnits[0] : largest;
    if (!d) return { asks: [], reason: "which", error: `the file has ${days.length} days, too few to say what a normal day is (it takes at least ${MIN_DAYS_NORMAL}); give a day, or ask for the busiest` };
    return { asks: [info(d, which === "normal" ? "normal" : "busiest")], reason: "which", error: null };
  }
  if (!normal) return { asks: [info(largest, "busiest")], reason: "few", error: null };
  if (!normal.fits) return { asks: [info(largest, "busiest")], reason: "normal-too-big", error: null };
  if (normal.day === largest.day) return { asks: [info(largest, "both")], reason: "same", error: null };
  return { asks: [info(normal, "normal"), info(largest, "busiest")], reason: null, error: null };
}

/**
 * The busiest day has at least the work of a normal day, so it needs at least the normal day's crew: its question starts there instead of
 * at the whole range. question: crew.js' question; first: decide()'s answer for the normal day.
 * Returns { skip: false, question } or { skip: true, why }: when no crew did the normal day, the busiest cannot be done better, and is not simulated.
 */
function secondQuestion(question, first) {
  if (first.mode === "untrusted") return { skip: true, why: "untrusted" };
  if (first.recommended === null || first.recommended === undefined) return { skip: true, why: first.mode === "unfinished" ? "unfinished" : "none" };
  return { skip: false, question: { ...question, lo: Math.max(question.lo, first.recommended) } };
}

// What a decision says in three words: a crew, "most" (more would still help, at the end of the range), or none.
function verdict(decision, hi) {
  if (!decision || decision.recommended === null || decision.recommended === undefined || decision.mode === "untrusted") return { kind: "none", mode: decision?.mode ?? "none" };
  const n = decision.recommended, most = decision.limit?.kind === "most-pickers" && n === hi;
  return { kind: most ? "most" : "crew", pickers: n, mode: decision.mode };
}

/**
 * parts: [{ role, day, units, decision }] in the order of plan(); a part skipped by secondQuestion() has decision null and why.
 * ctx: { hi (most pickers tried), deadline (clock text or null), withYear, days (how many days the file has) }.
 * Returns the headline as text (the example of the brief: "On a normal day (12 March) 3 pickers are enough; on your busiest day (27 November) you need 6.").
 */
function headline(parts, ctx, lang = "en") {
  const w = words(lang), hi = ctx.hi ?? 8, dl = ctx.deadline ?? null;
  const label = (p) => p.role === "normal" ? `a normal day (${dayName(p.day, ctx.withYear)}, ${plural(p.units, "unit")})` : p.role === "given" ? `${dayName(p.day, ctx.withYear)} (${plural(p.units, "unit")})`
    : p.role === "both" ? `your busiest day and a normal day (${dayName(p.day, ctx.withYear)}, ${plural(p.units, "unit")})` : `your busiest day (${dayName(p.day, ctx.withYear)}, ${plural(p.units, "unit")})`;
  const say = (p, v, first) => { // what happens on this day, as a clause after "on <label>"
    if (v.kind === "none") return !p.decision ? "it has more work than the normal day, which no crew could do, so it was not simulated" : v.mode === "unfinished" ? `even ${w.pickers(hi)} do not pack every order within the time simulated`
      : dl ? `no crew of up to ${w.pickers(hi)} holds your deadline of ${dl}` : "no crew gave a usable answer";
    if (v.kind === "most") return `${w.pickers(v.pickers)} is the most this model can simulate, and more would still help`;
    return first ? `${w.pickers(v.pickers)} ${v.pickers === 1 ? (dl ? "holds" : "is") : (dl ? "hold" : "are")} ${dl ? `your deadline of ${dl}` : "enough"}` : `you need ${v.pickers}`;
  };
  const vs = parts.map((p) => verdict(p.decision, hi));
  if (parts.length === 1) return `On ${label(parts[0])} ${say(parts[0], vs[0], true)}.`;
  const [a, b] = parts, [va, vb] = vs;
  // The same crew on both days: said once.
  if (va.kind === "crew" && vb.kind === "crew" && va.pickers === vb.pickers)
    return `${w.pickers(va.pickers)} ${va.pickers === 1 ? (dl ? "holds" : "is") : (dl ? "hold" : "are")} ${dl ? `your deadline of ${dl}` : "enough"} on a normal day (${dayName(a.day, ctx.withYear)}, ${plural(a.units, "unit")}) and on your busiest day (${dayName(b.day, ctx.withYear)}, ${plural(b.units, "unit")}) alike.`;
  return `On ${label(a)} ${say(a, va, true)}; on ${label(b)} ${say(b, vb, vb.kind !== "crew")}.`;
}

/**
 * The whole answer as terminal text. sections: [{ title, words }] where words is crewWords.render()'s result for that day (or { title, said } for a day not simulated); an assumption that
 * an earlier day printed already is not printed again.
 */
function joinText(top, sections, lang = "en") {
  const seen = new Set(), out = [top, ""];
  sections.forEach((s) => {
    if (!s.words) { out.push(`== ${s.title} ==`, s.said, ""); return; } // a day not simulated: the sentence says why
    const mine = s.words.assumptions.filter((a) => !seen.has(a));
    s.words.assumptions.forEach((a) => seen.add(a));
    out.push(`== ${s.title} ==`, textOf({ ...s.words, assumptions: mine }, lang).replace(/^\n+/, "").trimEnd(), "");
  });
  return out.join("\n").trimEnd() + "\n";
}

module.exports = { plan, secondQuestion, headline, joinText, dayName };
