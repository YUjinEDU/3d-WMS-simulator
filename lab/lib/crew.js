"use strict";
// "How many pickers do I need?" as pure functions, for the people tool and later the browser: no files, no processes.
//   summarize(record, arrivals)  one simulated shift -> the few facts the answer needs
//   nextTrials(question, seen)   which shifts to simulate next; [] when the answer is known
//   decide(question, seen)       the shifts so far -> the answer, as codes and minutes (crewWords.js words it)
// Minutes count from minute 0 of the run: the first order's time, or the start when the file has no times.
const { mean, round } = require("./stats");

const RULE = Object.freeze({
  littleMin: 5, littleShare: 0.05, // one more picker "saves little": less than 5 min, or less than 5 % of the time to the finish if that is more
  packTailMin: 10,                 // packing goes on this long after the last pick: packing may be what limits
});

/** arrivals: [{ atMin, lines }] of the waves in the file, in time order. */
function summarize(record, arrivals) {
  if (!record || record.status === "error") return { status: "error", error: record?.error ?? "no record", finished: false };
  const m = record.metrics, last = arrivals.length ? arrivals.at(-1).atMin : 0, minute = Math.floor(last);
  // Lines that had arrived before the last order's minute but were not yet handed to a picker at that minute.
  const arrived = arrivals.filter((w) => Math.round(w.atMin * 240) < minute * 240).reduce((n, w) => n + w.lines, 0);
  const handedOut = minute >= 1 ? record.backlog[minute - 1]?.[0] ?? null : 0;
  return {
    status: record.status, error: null, finished: record.finished && m.finishedAtMin !== null,
    packedAt: m.finishedAtMin, pickedAt: m.lastPickAtMin, waitPct: m.waitPct ?? 0, shortPct: m.shortPct ?? 0,
    lastArrival: last, waitingAtLastArrival: handedOut === null ? null : Math.max(0, arrived - handedOut),
  };
}

const usable = (s) => s && s.status === "ok" && s.finished;
const spread = (xs) => (xs.length ? { mean: round(mean(xs), 1), min: round(Math.min(...xs), 1), max: round(Math.max(...xs), 1) } : null);

/** seen: [{ pickers, packers, seed, summary }]. One crew at the question's own packers, over the seeds tried. */
function crewOf(question, seen, pickers, packers = question.packers) {
  const own = seen.filter((r) => r.pickers === pickers && r.packers === packers), bySeed = new Map(own.map((r) => [r.seed, r.summary]));
  const good = own.map((r) => r.summary).filter(usable);
  return {
    pickers, packers, bySeed, tried: own.length, complete: question.seeds.every((s) => bySeed.has(s)),
    ok: own.length > 0 && good.length === own.length, stuck: own.filter((r) => r.summary.status === "stuck").length,
    failed: own.filter((r) => r.summary.status === "error").length, unfinished: own.filter((r) => r.summary.status === "ok" && !r.summary.finished).length,
    packed: spread(good.map((s) => s.packedAt)), picked: spread(good.map((s) => s.pickedAt)), waitPct: spread(good.map((s) => s.waitPct)),
    shortPct: spread(good.map((s) => s.shortPct)),
  };
}

// Minutes the larger crew finishes earlier, seed by seed; a crew that did not finish counts as never.
function saving(smaller, larger) {
  const d = [];
  for (const [seed, b] of larger.bySeed) {
    const a = smaller.bySeed.get(seed);
    if (!a || !usable(b) || a.status !== "ok") continue;
    d.push(a.finished ? a.packedAt - b.packedAt : Infinity);
  }
  if (!d.length) return null;
  return d.includes(Infinity) ? { mean: Infinity, min: Infinity, max: Infinity, seeds: d.length } : { ...spread(d), seeds: d.length };
}
const littleFor = (crew) => Math.max(RULE.littleMin, RULE.littleShare * (crew.packed?.mean ?? 0));
const isLittle = (s, larger) => s !== null && s.mean < littleFor(larger);
const meets = (crew, deadline) => crew.ok && crew.tried > 0 && [...crew.bySeed.values()].every((s) => s.packedAt <= deadline);

// The search on what is known: { need } names a crew not tried yet, { pick } the crew it points to (null: none).
function search(question, seen) {
  const { lo, hi, deadline } = question, crew = (n) => crewOf(question, seen, n), tried = (n) => crew(n).tried > 0;
  if (!tried(hi)) return { need: hi, also: deadline === null || question.deadlineImpossible ? hi - 1 : null };
  if (question.deadlineImpossible) return { ...knee(question, crew, tried), mode: "none" }; // the last orders arrive after it
  if (deadline !== null) {
    if (!meets(crew(hi), deadline)) return { ...knee(question, crew, tried), mode: "none" }; // then: the crew after which more saves little
    let good = hi, bad = lo - 1;
    for (let n = lo; n < hi; n++) if (tried(n)) { if (meets(crew(n), deadline)) { good = n; break; } bad = n; }
    if (good - bad <= 1) return { pick: good, mode: "deadline" };
    return { need: Math.floor((good + bad) / 2) };
  }
  return knee(question, crew, tried);
}
// Walk down from the largest crew while the last person added saves little; stop at a crew that did not finish.
function knee({ lo, hi }, crew, tried) {
  let k = hi;
  if (!crew(hi).ok && crew(hi).unfinished) return { pick: null, mode: "unfinished" };
  while (k > lo) {
    if (!tried(k - 1)) return { need: k - 1, also: tried(k - 2) ? null : k - 2 }; // two at a time: the walk usually goes on
    const below = crew(k - 1);
    if (below.unfinished) break;
    const s = saving(below, crew(k));
    if (s !== null && !isLittle(s, crew(k))) break;
    k--;
  }
  while (k < hi && !crew(k).ok) k++; // a crew with a stuck or failed shift is not recommended
  return { pick: crew(k).ok ? k : null, mode: "knee" };
}

const majority = (crew, test) => { const xs = [...crew.bySeed.values()].filter(usable); return xs.length > 0 && xs.filter(test).length * 2 > xs.length; };
const packingSuspected = (crew) => majority(crew, (s) => s.packedAt - s.pickedAt > RULE.packTailMin);

/** question: { lo, hi, seeds, packers, deadline (min or null), deadlineImpossible }. Returns [{ pickers, packers, seed }]. */
function nextTrials(question, seen) {
  const has = (p, k, seed) => seen.some((r) => r.pickers === p && r.packers === k && r.seed === seed);
  const missing = (p, k = question.packers) => question.seeds.filter((seed) => !has(p, k, seed)).map((seed) => ({ pickers: p, packers: k, seed }));
  const scout = question.seeds[0], step = search(question, seen.filter((r) => r.packers === question.packers));
  // One seed finds the way; all seeds then settle the crew it points to and its neighbours.
  if (step.need !== undefined) // a crew not tried at all, and the one the search will most likely want next
    return [step.need, step.also].filter((n) => n !== null && n !== undefined && n >= question.lo && n <= question.hi).map((pickers) => ({ pickers, packers: question.packers, seed: scout }));
  const at = step.pick ?? question.hi, around = [at - 1, at, at + 1].filter((n) => n >= question.lo && n <= question.hi);
  const unsettled = around.flatMap((n) => missing(n));
  if (unsettled.length) return unsettled;
  if (question.packers < 8 && packingSuspected(crewOf(question, seen, at))) return missing(at, question.packers + 1);
  return [];
}

/** The answer in codes and minutes. limit.kind: arrivals, packing, most-pickers, or pickers (more people still help, up to the pick). */
function decide(question, seen) {
  const own = seen.filter((r) => r.packers === question.packers), step = search(question, own), crew = (n) => crewOf(question, seen, n);
  const tried = [...new Set(own.map((r) => r.pickers))].sort((a, b) => a - b);
  const rows = tried.map((n) => {
    const c = crew(n), prev = tried.includes(n - 1) ? saving(crew(n - 1), c) : null;
    return { ...c, bySeed: undefined, savedByLast: prev, meets: question.deadline === null ? null : meets(c, question.deadline) && c.complete,
      late: question.deadline === null ? null : [...c.bySeed.values()].filter((s) => !usable(s) || s.packedAt > question.deadline).length };
  });
  const at = step.pick ?? null, c = at === null ? null : crew(at);
  let limit = null;
  if (c && c.ok) {
    const next = tried.includes(at + 1) ? saving(c, crew(at + 1)) : null, more = crewOf(question, seen, at, question.packers + 1);
    const packerSaving = more.tried ? saving(c, more) : null, xs = [...c.bySeed.values()].filter(usable);
    const lastArrival = xs[0]?.lastArrival ?? 0;
    if (packerSaving && packerSaving.mean > (next?.mean ?? 0) && !isLittle(packerSaving, more))
      limit = { kind: "packing", pickedAt: c.picked, packedAt: c.packed, morePackers: { packers: more.packers, packed: more.packed, saving: packerSaving } };
    else if (lastArrival > 0 && xs.every((s) => s.waitingAtLastArrival === 0))
      limit = { kind: "arrivals", lastArrival, afterLast: spread(xs.map((s) => s.packedAt - lastArrival)) };
    else if (at === question.hi && (step.mode === "none" || (rows.find((r) => r.pickers === at).savedByLast && !isLittle(rows.find((r) => r.pickers === at).savedByLast, c))))
      limit = { kind: "most-pickers", hi: question.hi };
    else limit = { kind: "pickers", next, waitPct: c.waitPct, nextWaitPct: tried.includes(at + 1) ? crew(at + 1).waitPct : null };
    if (limit.kind !== "packing" && packingSuspected(c)) limit.packingTail = { pickedAt: c.picked, packedAt: c.packed, morePackers: more.tried ? { packers: more.packers, packed: more.packed, saving: packerSaving } : null };
  }
  const problems = seen.filter((r) => r.summary.status !== "ok" || !r.summary.finished).map((r) => ({ pickers: r.pickers, packers: r.packers, seed: r.seed, status: r.summary.status, finished: r.summary.finished, error: r.summary.error }));
  return { mode: step.mode, recommended: step.mode === "none" ? null : at, shown: at, limit, rows, problems, rule: { ...RULE, little: c ? round(littleFor(c), 1) : RULE.littleMin } };
}
module.exports = { RULE, summarize, nextTrials, decide, crewOf, saving };
