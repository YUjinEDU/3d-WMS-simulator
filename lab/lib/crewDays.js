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

const ASK = { en: " Say when it has to be out and the answer names the crew.", ko: " 언제까지 내보내야 하는지 알려 주시면 그에 맞는 인원을 답합니다." };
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
  // A normal day that climbed (crew.js climbOf): a busiest day that climbs too starts from its first crew named.
  const from = first.mode === "climb" && first.climb ? { climbFrom: { pickers: first.climb.named[0].pickers, packers: first.climb.named[0].packers } } : {};
  return { skip: false, question: { ...question, lo: Math.max(question.lo, first.recommended), ...from } };
}

// What a decision says in three words: a crew, "most" (more would still help, at the end of the range), "climb" (the first crew
// named on a day with every order there at the start, with its finish: at, minutes from the start, and origin), or none.
const originOf = (d) => (/^(\d\d):(\d\d)$/.test(d.originClock || "") ? +d.originClock.slice(0, 2) * 60 + +d.originClock.slice(3) : null);
function verdict(decision, hi) {
  if (decision && decision.mode === "climb" && decision.climb) { const c = decision.climb.named[0]; return { kind: "climb", pickers: c.pickers, packers: decision.packersFound ? c.packers : null, at: c.packed.mean, origin: originOf(decision), fits: decision.climb.fits, mode: "climb" }; }
  if (!decision || decision.recommended === null || decision.recommended === undefined || decision.mode === "untrusted") return { kind: "none", mode: decision?.mode ?? "none" };
  const n = decision.recommended, most = decision.limit?.kind === "most-pickers" && n === hi;
  return { kind: most ? "most" : "crew", pickers: n, packers: decision.packersFound ? decision.packers : null, mode: decision.mode }; // packers: found by the tool (null: the user's)
}

/**
 * parts: [{ role, day, units, decision }] in the order of plan(); a part skipped by secondQuestion() has decision null and why.
 * ctx: { hi (most pickers tried), deadline (clock text or null), withYear, days (how many days the file has), room (the crew a
 * room has room for when it set hi: floorPlan.js roomHolds; people.js), packersMax (the most packers tried when a room set it; 8) }.
 * Returns the headline as text (the example of the brief: "On a normal day (12 March) 3 pickers are enough; on your busiest day (27 November) you need 6.").
 */
function headline(parts, ctx, lang = "en") {
  if (lang === "ko") return headlineKo(parts, ctx);
  const w = words(lang), hi = ctx.hi ?? 8, kMax = ctx.packersMax ?? 8, dl = ctx.deadline ?? null;
  const label = (p) => p.role === "normal" ? `a normal day (${dayName(p.day, ctx.withYear)}, ${plural(p.units, "unit")})` : p.role === "given" ? `${dayName(p.day, ctx.withYear)} (${plural(p.units, "unit")})`
    : p.role === "both" ? `your busiest day and a normal day (${dayName(p.day, ctx.withYear)}, ${plural(p.units, "unit")})` : `your busiest day (${dayName(p.day, ctx.withYear)}, ${plural(p.units, "unit")})`;
  const done = (v) => (v.origin !== null ? `by ${w.clock(v.origin + v.at)}` : `in ${w.duration(v.at)}`);
  const say = (p, v, first) => { // what happens on this day, as a clause after "on <label>"
    if (v.kind === "climb") return v.fits ? `${w.crew(w, v.pickers, v.packers)} ${one(v) ? "is" : "are"} done ${done(v)}` : `no crew of up to ${v.packers === null ? w.pickers(hi) : `${w.pickers(hi)} and ${w.packers(kMax)}`} gets it out in a working day of 8 hours (the largest that still helps, ${w.crew(w, v.pickers, v.packers)}, is done ${done(v)})`;
    if (v.kind === "none") return !p.decision ? "it has more work than the normal day, which no crew could do, so it was not simulated" : v.mode === "unfinished" ? `even ${w.pickers(hi)} do not pack every order within the time simulated`
      : dl ? `no crew of up to ${w.pickers(hi)} holds your deadline of ${dl}` : "no crew gave a usable answer";
    if (v.kind === "most") return `${w.pickers(v.pickers)} is the most ${ctx.room ? "this room has space for" : "this model can simulate"}, and more would still help`;
    return first ? `${w.crew(w, v.pickers, v.packers)} ${one(v) ? (dl ? "holds" : "is") : (dl ? "hold" : "are")} ${dl ? `your deadline of ${dl}` : "enough"}` : `you need ${v.packers === null ? v.pickers : w.crew(w, v.pickers, v.packers)}`;
  };
  const one = (v) => v.pickers === 1 && v.packers === null;
  const vs = parts.map((p) => verdict(p.decision, hi)), asks = vs.some((v) => v.kind === "climb" && v.fits) ? ASK.en : "";
  if (parts.length === 1) return `On ${label(parts[0])} ${say(parts[0], vs[0], true)}.${asks}`;
  const [a, b] = parts, [va, vb] = vs;
  if (va.kind === "climb" || vb.kind === "climb") { // the first crew named with its time, per day; the same crew is named once
    const same = va.kind === "climb" && vb.kind === "climb" && va.fits && vb.fits && va.pickers === vb.pickers && va.packers === vb.packers;
    return `On ${label(a)} ${say(a, va, true)}, on ${label(b)} ${same ? done(vb) : say(b, vb, vb.kind !== "crew")}.${asks}`;
  }
  // The same crew on both days: said once.
  if (va.kind === "crew" && vb.kind === "crew" && va.pickers === vb.pickers && va.packers === vb.packers)
    return `${w.crew(w, va.pickers, va.packers)} ${one(va) ? (dl ? "holds" : "is") : (dl ? "hold" : "are")} ${dl ? `your deadline of ${dl}` : "enough"} on a normal day (${dayName(a.day, ctx.withYear)}, ${plural(a.units, "unit")}) and on your busiest day (${dayName(b.day, ctx.withYear)}, ${plural(b.units, "unit")}) alike.`;
  return `On ${label(a)} ${say(a, va, true)}; on ${label(b)} ${say(b, vb, vb.kind !== "crew")}.`;
}

// The same headline in Korean: a sentence per day unless one crew does both.
const dayNameKo = (iso, withYear = false) => { const [y, m, d] = iso.split("-").map(Number); return `${withYear ? `${y}년 ` : ""}${m}월 ${d}일`; };
function headlineKo(parts, ctx) {
  const doneKo = (v) => (v.origin !== null ? `${w.clock(v.origin + v.at)}까지` : `${w.duration(v.at)} 안에`);
  const w = words("ko"), hi = ctx.hi ?? 8, kMax = ctx.packersMax ?? 8, dl = ctx.deadline ?? null, units = (n) => `${thousands(n)}개`;
  const label = (p) => { const at = `(${dayNameKo(p.day, ctx.withYear)}, ${units(p.units)})`; return p.role === "normal" ? `평소 하루${at}` : p.role === "given" ? `${dayNameKo(p.day, ctx.withYear)}(${units(p.units)})` : p.role === "both" ? `가장 바쁜 날이자 평소 하루${at}` : `가장 바쁜 날${at}`; };
  const enough = (n, k = null) => `${w.crew(w, n, k)}이면 ${dl ? `마감 ${dl}을 지킵니다` : "충분합니다"}`;
  const say = (p, v, first) => {
    if (v.kind === "climb") return v.fits ? `${w.crew(w, v.pickers, v.packers)}이면 ${doneKo(v)} 모두 포장됩니다` : `${v.packers === null ? w.pickers(hi) : `피커 ${hi}명과 포장 인원 ${kMax}명`}까지 어떤 인원도 하루 근무 8시간 안에 내보내지 못합니다(아직 도움이 되는 가장 큰 인원인 ${w.crew(w, v.pickers, v.packers)}이면 ${doneKo(v)} 끝납니다)`;
    if (v.kind === "none") return !p.decision ? "평소 하루보다 일이 많은데 평소 하루를 해낸 인원이 없어 시뮬레이션하지 않았습니다" : v.mode === "unfinished" ? `${w.pickers(hi)}으로도 시뮬레이션한 시간 안에 모든 주문을 포장하지 못합니다`
      : dl ? `${w.pickers(hi)}까지 어떤 인원도 마감 ${dl}을 지키지 못합니다` : "쓸 만한 답을 준 인원이 없습니다";
    if (v.kind === "most") return `${w.pickers(v.pickers)}이 ${ctx.room ? "이 방에 설 자리가 있는" : "이 모델이 시뮬레이션할 수 있는"} 최대이고, 더 늘려도 도움이 됩니다`;
    return first ? enough(v.pickers, v.packers) : `${w.crew(w, v.pickers, v.packers)}이 필요합니다`;
  };
  const vs = parts.map((p) => verdict(p.decision, hi)), asks = vs.some((v) => v.kind === "climb" && v.fits) ? ASK.ko : "";
  if (parts.length === 1) return `${label(parts[0])}에는 ${say(parts[0], vs[0], true)}.${asks}`;
  const [a, b] = parts, [va, vb] = vs;
  if (va.kind === "climb" || vb.kind === "climb") {
    const same = va.kind === "climb" && vb.kind === "climb" && va.fits && vb.fits && va.pickers === vb.pickers && va.packers === vb.packers;
    return `${label(a)}에는 ${say(a, va, true)}. ${label(b)}에는 ${same ? `${doneKo(vb)} 모두 포장됩니다` : say(b, vb, vb.kind !== "crew")}.${asks}`;
  }
  if (va.kind === "crew" && vb.kind === "crew" && va.pickers === vb.pickers && va.packers === vb.packers) return `${label(a)}와 ${label(b)} 모두 ${enough(va.pickers, va.packers)}.`;
  return `${label(a)}에는 ${say(a, va, true)}. ${label(b)}에는 ${say(b, vb, vb.kind !== "crew")}.`;
}

/** The title of one day's answer, a day not simulated, and the sentence before an answer for one day the tool chose (lead: { reason, days, day, units }). */
const DAY_WORDS = {
  en: { title: (role, day, withYear) => `${role === "normal" ? "A normal day" : "Your busiest day"}, ${dayName(day, withYear)}`,
    skipped: (why) => `The busiest day has more work than the normal day, which ${why === "untrusted" ? "gave no trusted time" : "no crew could do"}, so it was not simulated.`,
    lead: (l) => (l.reason === "few" ? `The file has orders on ${l.days} days, too few to say what a normal day is, so this answer is for the busiest day, ${dayName(l.day)} (${l.units} units).`
      : l.reason === "normal-too-big" ? `The normal day of this file has more than the engine takes in a day, so this answer is for the busiest day that fits, ${dayName(l.day)} (${l.units} units).` : "") },
  ko: { title: (role, day, withYear) => `${role === "normal" ? "평소 하루" : "가장 바쁜 날"}, ${dayNameKo(day, withYear)}`,
    skipped: (why) => `가장 바쁜 날은 평소 하루보다 일이 많은데, 평소 하루는 ${why === "untrusted" ? "믿을 만한 시각을 주지 못해" : "어떤 인원으로도 해내지 못해"} 시뮬레이션하지 않았습니다.`,
    lead: (l) => (l.reason === "few" ? `파일에 주문이 있는 날이 ${l.days}일뿐이라 평소 하루를 정할 수 없어, 가장 바쁜 날인 ${dayNameKo(l.day)}(${thousands(l.units)}개)의 답입니다.`
      : l.reason === "normal-too-big" ? `이 파일의 평소 하루는 엔진이 하루에 받는 양보다 많아, 들어가는 가장 바쁜 날인 ${dayNameKo(l.day)}(${thousands(l.units)}개)의 답입니다.` : "") },
};
const dayWords = (lang = "en") => DAY_WORDS[lang] || DAY_WORDS.en;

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

module.exports = { plan, secondQuestion, headline, joinText, dayName, dayWords };
