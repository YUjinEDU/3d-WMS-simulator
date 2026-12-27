"use strict";
// "How many pickers do I need?" as pure functions, for the people tool and later the browser: no files, no processes.
//   summarize(record, arrivals)  one simulated shift -> the few facts the answer needs
//   nextTrials(question, seen)   which shifts to simulate next; [] when the answer is known
//   decide(question, seen)       the shifts so far -> the answer, as codes and minutes (crewWords.js words it)
// question.packers: the packers the user gave, or null: then the planner finds them too (packersFor), see below.
// Minutes count from minute 0 of the run: the first order's time, or the start when the file has no times.
const { mean, round } = require("./stats");

const RULE = Object.freeze({
  // One more picker (or packer) "saves little": it brings the finish less than 15 min earlier. One number, whatever the
  // length of the day (a share of a short day made two people worth nine minutes); question.little (minutes) replaces it.
  little: 15,
  packTailMin: 10, // packing goes on this long after the last pick: packing may be what limits
  shortDayMin: 120, // no deadline and the answer done this soon after its start: the smallest crew tried is said beside it
  fewerPeople: 3, fewerWithinMin: 30, // a crew tried with this many people fewer that finishes within this long of the answer is named
  shortMaxPct: 2,  // more picks short than this on any try, and the times cannot be trusted
  workdayMin: 480, // a day with every order there at the start (climbOf): the first crew named is done within this long of the start
  closeMin: 1, // one more person whose saving on average is within this of little: "a close call"
});

// The orders that come in during the file's last minute, from the record's order clock (lab/lib/orderClock.js): how
// many, when they are packed after it (first, median, last, in minutes), and the one that ends the day, with where
// its time went. pairsOf: order id -> pairs, from the file. Null without an order clock.
const CLOCK_STAGES = ["picker", "walk", "handle", "others", "blocked", "bench", "packing", "held", "records"];
function lastGroupOf(clock, pairsOf) {
  if (!clock?.orders?.length) return null;
  const at = Math.max(...clock.orders.map((o) => o.atSec)), from = Math.floor(at / 60) * 60, group = clock.orders.filter((o) => o.atSec >= from);
  const after = group.map((o) => (o.packedSec === null ? Infinity : (o.packedSec - at) / 60)).sort((a, b) => a - b);
  const last = group.reduce((a, o) => (o.endSec > a.endSec ? o : a));
  return { count: group.length, atMin: round(at / 60, 2), firstMin: round(after[0], 1), medianMin: round(after[(after.length - 1) >> 1], 1), lastMin: round(after.at(-1), 1),
    lastOrder: { id: last.id, pairs: pairsOf?.get(String(last.id)) ?? null, stages: Object.fromEntries(CLOCK_STAGES.map((s) => [s, round((last.stages[s] ?? 0) / 60, 1)])) } };
}

/** arrivals: [{ atMin, lines }] of the waves in the file, in time order. pairsOf: order id -> pairs (optional). */
function summarize(record, arrivals, pairsOf = null) {
  if (!record || record.status === "error") return { status: "error", error: record?.error ?? "no record", finished: false };
  const m = record.metrics, last = arrivals.length ? arrivals.at(-1).atMin : 0, minute = Math.floor(last);
  // Lines that had arrived before the last order's minute but were not yet handed to a picker at that minute.
  const arrived = arrivals.filter((w) => Math.round(w.atMin * 240) < minute * 240).reduce((n, w) => n + w.lines, 0);
  const handedOut = minute >= 1 ? record.backlog[minute - 1]?.[0] ?? null : 0;
  // The day is done when every order of the file is packed (orderOutcome in the record). An order held at packing or
  // still open makes the try unfinished; one whose every line is short is counted and said, and counts as done, as
  // short picks do (shortSeen).
  const o = record.orderOutcome, r = o?.byReason, open = r ? r.held + r.packing + r.picking + r["not-released"] + r.other : 0;
  return {
    status: record.status, error: null, finished: record.finished && m.finishedAtMin !== null && !open,
    unpacked: o ? o.total - o.packed : null, unpackedWhy: r ? Object.keys(r).filter((k) => r[k] > 0) : [],
    packedAt: m.finishedAtMin, pickedAt: m.lastPickAtMin, waitPct: m.waitPct ?? 0, shortPct: m.shortPct ?? 0,
    lastArrival: last, waitingAtLastArrival: handedOut === null ? null : Math.max(0, arrived - handedOut), leastWorkShare: leastShare(record.evidence?.workload?.pickers, record.job?.pickers),
    lastGroup: lastGroupOf(record.orderClock, pairsOf), packBusyMin: packBusy(record.evidence?.workload?.packers),
  };
}

// Minutes the packers spent packing, all together; null when the record does not say.
const packBusy = (packers) => (Array.isArray(packers) && packers.length ? round(packers.reduce((n, p) => n + (p.busyMin ?? 0), 0), 1) : null);
// Lines of the picker with the least work, as a share of the mean: low when one more picker found little to do.
// A picker who never worked is missing from the workload list, so the crew size fills it with zeros.
function leastShare(pickers, size = pickers?.length ?? 0) {
  if (!pickers || size < 2) return null;
  const lines = [...pickers.map((p) => p.lines), ...Array(Math.max(0, size - pickers.length)).fill(0)], m = mean(lines);
  return m > 0 ? round(Math.min(...lines) / m, 2) : null;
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
    shortPct: spread(good.map((s) => s.shortPct)), little: littleOf(question, good), leastWorkShare: spread(good.map((s) => s.leastWorkShare).filter((x) => x !== null && x !== undefined)),
  };
}

// Minutes the larger crew finishes earlier, seed by seed; a crew that did not finish counts as never. notLittle: the
// tries on which the saving is not little although the mean may be (one bad day in three is what a manager plans for).
function saving(smaller, larger) {
  const d = [], at = [];
  for (const [seed, b] of larger.bySeed) {
    const a = smaller.bySeed.get(seed);
    if (!a || !usable(b) || a.status !== "ok") continue;
    d.push(a.finished ? a.packedAt - b.packedAt : Infinity);
    at.push(seed);
  }
  if (!d.length) return null;
  const notLittle = at.filter((seed, i) => d[i] >= littleFor(larger));
  return d.includes(Infinity) ? { mean: Infinity, min: Infinity, max: Infinity, seeds: d.length, notLittle } : { ...spread(d), seeds: d.length, notLittle };
}
function littleOf(question, good) {
  if (question.little !== undefined && question.little !== null) return question.little;
  return RULE.little;
}
const littleFor = (crew) => crew.little;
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
  if (crew(hi).unfinished === crew(hi).tried) return { pick: null, mode: "unfinished" }; // even the largest crew never finished
  while (k > lo) {
    if (!tried(k - 1)) return { need: k - 1, also: tried(k - 2) ? null : k - 2 }; // two at a time: the walk usually goes on
    const below = crew(k - 1);
    if (below.unfinished) break;
    const s = saving(below, crew(k));
    if (s !== null && !isLittle(s, crew(k))) break;
    k--;
  }
  // A crew with a stuck, failed or unfinished try is not recommended: the next larger sound crew, else the next smaller.
  for (let n = k; n <= hi; n++) if (crew(n).ok) return { pick: n, mode: "knee" };
  for (let n = k - 1; n >= lo; n--) { if (!tried(n)) return { need: n, also: null }; if (crew(n).ok) return { pick: n, mode: "knee" }; }
  return { pick: null, mode: "knee" };
}

// When the user gives no packers, the planner finds both numbers, packers first:
//  1. With the most pickers (hi), on the first seed: 8 packers, then up from the fewest that could do it to the first
//     count whose finish is within `little` of 8 packers' (or meets the deadline 8 packers meet). Picks reach packing
//     fastest with the most pickers, so this many keep up with a smaller crew too: the chart packers.
//  2. The picker search, at the chart packers.
//  3. At the chosen pickers, on the first seed: one packer fewer, while that stays within `little` of the chart
//     packers' finish (or meets the deadline); the fewest is the answer, settled on every seed.
// "The fewest that could do it": the packing work of a try does not depend on how many share it, so k packers cannot
// finish it before (busy minutes) / k; fewer than busy / (the finish they must reach) are not tried at all.
// Fewest people first: no crew with fewer packers or fewer pickers was close on the tries it had.
const PACKERS_MAX = 8;
const scoutOf = (question, seen, p, k) => seen.find((r) => r.pickers === p && r.packers === k && r.seed === question.seeds[0])?.summary;
/** The packers the picker search runs at: { packers } or { need: [packer counts to try at hi pickers] }. */
function chartPackers(question, seen) {
  if (question.packers !== null && question.packers !== undefined) return { packers: question.packers };
  const at = (k) => scoutOf(question, seen, question.hi, k), ref = at(PACKERS_MAX);
  if (!ref) return { need: [PACKERS_MAX] };
  if (!usable(ref)) return { packers: PACKERS_MAX }; // the largest crew failed: the picker search says so
  // By a deadline: the first count that meets what 8 packers meet, on the first seed. Without one, the first seed decides when
  // it is clear either way: less than half of little behind 8 packers is close, more than twice little is not; between the
  // two the count and 8 packers run on every seed, and the count is taken when it is less than little behind on average, so
  // the packers do not hang on which seed went first (docs/design/two-rooms.md). close: that mean within RULE.closeMin of
  // little, taken or not (the answer says it when its packers are these).
  const close = closeTo(question, ref), dl = question.deadline !== null && !question.deadlineImpossible && ref.packedAt <= question.deadline;
  const little = littleOf(question, [ref]), hi = question.hi, get = (k, seed) => seen.find((r) => r.pickers === hi && r.packers === k && r.seed === seed)?.summary;
  let near = null; // the count below, refused on a mean just over little
  for (let k = fewestPossible(question, ref); k < PACKERS_MAX; k++) {
    const s = at(k);
    if (!s) return { need: [k] };
    if (dl) { if (close(s)) return { packers: k }; continue; }
    if (!usable(s) || s.packedAt - ref.packedAt > 2 * little) { near = null; continue; }
    if (s.packedAt - ref.packedAt < little / 2) return { packers: k, close: near };
    const miss = question.seeds.flatMap((seed) => [k, PACKERS_MAX].filter((kk) => !get(kk, seed)).map((kk) => ({ packers: kk, seed })));
    if (miss.length) return { needSeeds: miss };
    const d = question.seeds.map((seed) => [get(k, seed), get(PACKERS_MAX, seed)]).filter(([a, b]) => usable(a) && usable(b)).map(([a, b]) => a.packedAt - b.packedAt);
    const m = d.length ? d.reduce((x, y) => x + y, 0) / d.length : Infinity, edge = Math.abs(m - little) < RULE.closeMin;
    if (m < little) return { packers: k, close: edge ? { role: "packer", n: k + 1, behind: round(m, 1) } : near };
    near = edge ? { role: "packer", n: k + 1, behind: round(m, 1) } : null;
  }
  return { packers: PACKERS_MAX, close: near };
}
// Fewer packers than this cannot finish ref's packing work by the time a close finish needs (closeTo).
function fewestPossible(question, ref) {
  if (!(ref.packBusyMin > 0)) return 1;
  const dl = question.deadline, by = dl !== null && !question.deadlineImpossible && ref.packedAt <= dl ? dl : ref.packedAt + littleOf(question, [ref]);
  return Math.min(PACKERS_MAX, Math.max(1, Math.ceil(ref.packBusyMin / by - 1e-9)));
}
// A finish "as good as" ref: within little of it, or by a deadline that ref meets.
function closeTo(question, ref) {
  const little = littleOf(question, [ref]), dl = question.deadline, byDeadline = dl !== null && !question.deadlineImpossible && ref.packedAt <= dl;
  return (s) => usable(s) && (byDeadline ? s.packedAt <= dl : s.packedAt - ref.packedAt < little);
}
/** Step 3: at pickers p, the fewest packers below the chart packers k0 that are as good on the first seed; { need } or { packers }. */
function fewerPackers(question, seen, p, k0) {
  const ref = scoutOf(question, seen, p, k0);
  if (!usable(ref)) return { packers: k0 };
  const close = closeTo(question, ref);
  let k = k0;
  const floor = fewestPossible(question, ref);
  while (k > floor) { const s = scoutOf(question, seen, p, k - 1); if (!s) return { need: k - 1 }; if (!close(s)) break; k--; }
  return { packers: k };
}
/** From the fewest packers that were close on the first seed up to k0: the first that is close on every seed too
 * (try by try against k0). { packers } or { need: packers to settle on every seed }. */
function settledPackers(question, seen, p, from, k0) {
  const bySeed = (k) => new Map(seen.filter((r) => r.pickers === p && r.packers === k).map((r) => [r.seed, r.summary]));
  const ref = bySeed(k0);
  for (let k = from; k < k0; k++) {
    const own = bySeed(k);
    if (!question.seeds.every((seed) => own.has(seed))) return { need: k };
    if (question.seeds.every((seed) => { const r = ref.get(seed); return !usable(r) || closeTo(question, r)(own.get(seed)); })) return { packers: k };
  }
  return { packers: k0 };
}
/** The packers of the answer at pickers p: the user's, or found (steps 3); { packers } or a trial still needed. */
function answerPackers(asked, question, seen, p) {
  if (asked.packers !== null && asked.packers !== undefined) return { packers: asked.packers };
  const fewer = fewerPackers(question, seen, p, question.packers);
  if (fewer.need !== undefined) return { scout: fewer.need };
  return settledPackers(question, seen, p, fewer.packers, question.packers);
}

const majority = (crew, test) => { const xs = [...crew.bySeed.values()].filter(usable); return xs.length > 0 && xs.filter(test).length * 2 > xs.length; };
const packingSuspected = (crew) => majority(crew, (s) => s.packedAt - s.pickedAt > RULE.packTailMin);

/** question: { lo, hi, seeds, packers (null: find them), deadline (min or null), deadlineImpossible }. Returns [{ pickers, packers, seed }]. */
/** The trials to run next; [] when the answer is known. The search, then one try of a small crew when the day is short (shortDayOf). */
function nextTrials(asked, seen) {
  if (isClimb(asked)) return seen.some((r) => usable(r.summary) && r.summary.shortPct > RULE.shortMaxPct) ? [] : climbOf(asked, seen).need ?? [];
  const next = searchTrials(asked, seen);
  if (next.length) return next;
  const sd = decide(asked, seen).shortDay;
  return sd && sd.need ? [{ pickers: sd.need.pickers, packers: sd.need.packers, seed: asked.seeds[0] }] : [];
}
function searchTrials(asked, seen) {
  if (seen.some((r) => usable(r.summary) && r.summary.shortPct > RULE.shortMaxPct)) return []; // decide() refuses to give times
  const chart = chartPackers(asked, seen), scout = asked.seeds[0];
  if (chart.need) return chart.need.map((packers) => ({ pickers: asked.hi, packers, seed: scout }));
  if (chart.needSeeds) return chart.needSeeds.map((x) => ({ pickers: asked.hi, packers: x.packers, seed: x.seed }));
  const question = { ...asked, packers: chart.packers };
  const has = (p, k, seed) => seen.some((r) => r.pickers === p && r.packers === k && r.seed === seed);
  const missing = (p, k = question.packers) => question.seeds.filter((seed) => !has(p, k, seed)).map((seed) => ({ pickers: p, packers: k, seed }));
  const step = search(question, seen.filter((r) => r.packers === question.packers));
  // One seed finds the way; all seeds then settle the crew it points to and its neighbours.
  if (step.need !== undefined) // a crew not tried at all, and the one the search will most likely want next
    return [step.need, step.also].filter((n) => n !== null && n !== undefined && n >= question.lo && n <= question.hi).map((pickers) => ({ pickers, packers: question.packers, seed: scout }));
  const at = step.pick ?? question.hi, around = [at - 1, at, at + 1].filter((n) => n >= question.lo && n <= question.hi && (n !== at - 1 || closeBelow(question, seen, at)));
  const unsettled = around.flatMap((n) => missing(n));
  if (unsettled.length) return unsettled;
  const own = answerPackers(asked, question, seen, at); // step 3: fewer packers at these pickers
  if (own.scout !== undefined) return [{ pickers: at, packers: own.scout, seed: scout }];
  if (own.need !== undefined) return missing(at, own.need);
  if (asked.packers !== null && asked.packers !== undefined) {
    if (question.packers < PACKERS_MAX && packingSuspected(crewOf(question, seen, at))) return missing(at, question.packers + 1);
    return [];
  }
  const raised = raisedPackers(question, seen, at, own.packers);
  if (raised.scout !== undefined) return [{ pickers: at, packers: raised.scout, seed: scout }];
  if (raised.need !== undefined) return missing(at, raised.need);
  if (asked.deadline !== null || step.mode !== "knee") return [];
  const both = diagonalOf(question, seen, at, raised.packers);
  if (both.scout) return [{ ...both.scout, seed: scout }];
  return both.need ? missing(both.need.pickers, both.need.packers) : [];
}
// Packers found, no deadline: one more picker and one more packer together, tried once on the first seed when the search
// is done. A picker who is worth nothing with k packers can be worth much with k + 1, and the search tries one more packer
// only at the pickers it picked (docs/design/two-rooms.md, long_orders: 7 and 2 against 8 and 3). Settled on every seed unless
// that one try is a clear no (it saves less than little), taken when it saves at least 2 x little on average (little for each
// of the two people), so the answer does not hang on which seed went first; repeated from there.
// { pickers, packers, steps: [{ pickers, packers, packed, saving }] } or { scout } / { need } (a trial still needed).
function diagonalOf(question, seen, at, k) {
  const steps = [];
  let p = at;
  while (p < question.hi && k < PACKERS_MAX) {
    const here = scoutOf(question, seen, p, k), more = scoutOf(question, seen, p + 1, k + 1);
    if (!more) return { scout: { pickers: p + 1, packers: k + 1 } };
    if (!(usable(here) && usable(more) && here.packedAt - more.packedAt >= littleOf(question, [here]))) break;
    const from = crewOf(question, seen, p, k), up = crewOf(question, seen, p + 1, k + 1);
    if (!up.complete) return { need: { pickers: p + 1, packers: k + 1 } };
    const s = saving(from, up);
    if (!s || !(s.mean >= 2 * littleFor(up))) break; // two people: little for each
    steps.push({ pickers: p, packers: k, packed: from.packed, saving: s, tries: s.seeds });
    p++; k++;
  }
  return { pickers: p, packers: k, steps };
}
// Packers found, and packing still runs on after picking at the pick: one more packer is tried once, settled when that
// try saves at least little, and then taken into the answer when it saves at least little on every try, the same
// test as the packers below it passed. Repeated from there. { packers } or { scout } / { need } (a trial still needed).
function raisedPackers(question, seen, at, from) {
  let k = from;
  while (k < PACKERS_MAX && packingSuspected(crewOf(question, seen, at, k))) {
    const here = scoutOf(question, seen, at, k), more = scoutOf(question, seen, at, k + 1);
    if (!more) return { scout: k + 1 };
    if (!(usable(here) && usable(more) && here.packedAt - more.packedAt >= littleOf(question, [here]))) break;
    const up = crewOf(question, seen, at, k + 1);
    if (!up.complete) return { need: k + 1 };
    const s = saving(crewOf(question, seen, at, k), up);
    if (!s || !(s.mean >= littleFor(up))) break;
    k++;
  }
  return { packers: k };
}
// The crew one below the pick is settled on every seed only when its first try came close: more than twice little
// later (or late for the deadline) is a clear no on one try.
function closeBelow(question, seen, at) {
  const below = scoutOf(question, seen, at - 1, question.packers), here = scoutOf(question, seen, at, question.packers);
  if (!usable(below) || !usable(here)) return true;
  if (question.deadline !== null && !question.deadlineImpossible) return below.packedAt <= question.deadline;
  return below.packedAt - here.packedAt < 2 * littleOf(question, [here]);
}

// A day without a deadline whose orders are all there at the start (question.climb, set by the people tool): when it is
// out is the owner's choice, so no crew is "enough"; the answer names up to three crews and what each takes, and asks.
// It climbs from the fewest (question.lo pickers, 1 packer or the user's packers; climbFrom on the busiest day), one person
// more at a time: a packer when packing ran on after the last pick (RULE.packTailMin), a picker otherwise, both when that is
// not clear (the tail within half of packTailMin of it, or a try that did not finish), and the other one too when the first
// saves little. A move is tried on the first seed; that one try decides when it is clear either way (2 x little or more, less
// than half of little), else the mean over every seed does. It stops when one more person saves little and one more of both
// saves less than 2 x little (the pair step below).
// Named: the first rung done within RULE.workdayMin of the start (on the mean over every seed), the last rung, and one in
// between when more than three rungs lie between them; every one named is tried on every seed, a rung passed through once.
// Returns { need } (trials still to run) beside what is known: { rungs, side, stop, named, fits, fewerOut }.
const isClimb = (q) => q.climb === true && q.deadline === null;
function climbOf(question, seen) {
  const scout = question.seeds[0], given = question.packers !== null && question.packers !== undefined, little = littleOf(question, []);
  const at = (p, k) => scoutOf(question, seen, p, k), has = (p, k, seed) => seen.some((r) => r.pickers === p && r.packers === k && r.seed === seed);
  const missing = (crews) => crews.flatMap(({ pickers, packers }) => question.seeds.filter((seed) => !has(pickers, packers, seed)).map((seed) => ({ pickers, packers, seed })));
  const first = (m) => ({ ...m, seed: scout });
  let p = question.climbFrom?.pickers ?? question.lo, k = given ? question.packers : question.climbFrom?.packers ?? 1;
  const rungs = [], side = [], out = (more) => ({ rungs, side, stop: null, named: null, fits: null, fewerOut: null, ...more });
  let stop = null;
  for (;;) {
    const here = at(p, k);
    if (!here) return out({ need: [first({ pickers: p, packers: k })] });
    rungs.push({ pickers: p, packers: k });
    const moves = [p < question.hi && { pickers: p + 1, packers: k }, !given && k < PACKERS_MAX && { pickers: p, packers: k + 1 }].filter(Boolean);
    if (!moves.length) { stop = { kind: "top" }; break; }
    const tail = usable(here) ? here.packedAt - here.pickedAt : null;
    const order = moves.length > 1 && tail !== null && tail > RULE.packTailMin ? [moves[1], moves[0]] : moves;
    const unclear = moves.length > 1 && (tail === null || Math.abs(tail - RULE.packTailMin) <= RULE.packTailMin / 2);
    // Minutes the move saves on the first seed; a crew that did not finish is never (a move from it always climbs on).
    const gain = (m) => { const s = at(m.pickers, m.packers); return !usable(here) ? (usable(s) ? Infinity : 1e9) : usable(s) ? here.packedAt - s.packedAt : -Infinity; };
    const want = (unclear ? order : [order[0]]).filter((m) => !at(m.pickers, m.packers));
    if (want.length) return out({ need: want.map(first) });
    const tried = order.filter((m) => at(m.pickers, m.packers));
    let best = tried.reduce((a, b) => (gain(b) > gain(a) ? b : a));
    if (gain(best) < little && tried.length < order.length) return out({ need: [first(order.find((m) => !at(m.pickers, m.packers)))] });
    // One try decides when it is clear either way: twice little or more is a step, less than half of little a no. Between the
    // two, this crew and the moves in between run on every seed, and the move that saves the most on the mean is taken when
    // that is at least little; so the crews named do not hang on which seed went first.
    const next = (m) => { side.push(...tried.filter((x) => x !== m)); p = m.pickers; k = m.packers; };
    if (gain(best) >= 2 * little) { next(best); continue; }
    let s = null;
    const band = tried.filter((m) => gain(m) >= little / 2);
    if (band.length) {
      const need = missing([{ pickers: p, packers: k }, ...band]);
      if (need.length) return out({ need });
      const from = crewOf(question, seen, p, k), sv = band.map((m) => ({ m, s: saving(from, crewOf(question, seen, m.pickers, m.packers)) })).filter((x) => x.s);
      const top = sv.length ? sv.reduce((a, b) => (b.s.mean > a.s.mean ? b : a)) : null;
      if (top && top.s.mean >= little) { next(top.m); continue; }
      if (top) { s = top.s; best = top.m; }
    }
    // Picking and packing both hold the finish: one more of either saves little, one more of both may not (single_lines in a
    // small room: 2 and 2 take 3 h 28 min, 6 and 5 one hour). Tried once, the same gate as diagonalOf: a clear no under
    // little on that try, else taken when it saves at least 2 x little on the mean over every seed.
    const pair = moves.length > 1 ? { pickers: p + 1, packers: k + 1 } : null;
    if (pair) {
      if (!at(pair.pickers, pair.packers)) return out({ need: [first(pair)] });
      if (gain(pair) >= little) {
        const need = missing([{ pickers: p, packers: k }, pair]);
        if (need.length) return out({ need });
        const both = saving(crewOf(question, seen, p, k), crewOf(question, seen, pair.pickers, pair.packers));
        if (both && both.mean >= 2 * little) { side.push(...tried); p = pair.pickers; k = pair.packers; continue; }
      }
    }
    side.push(...tried, ...(pair ? [pair] : []));
    stop = { kind: "little", next: { pickers: best.pickers, packers: best.packers }, scoutSaves: round(gain(best), 1), saving: s, pair: pair && at(pair.pickers, pair.packers) ? { ...pair, scoutSaves: round(gain(pair), 1) } : null };
    break;
  }
  // The first crew named: done within a working day on the mean over every seed (a rung whose one try is later is passed).
  let fi = -1;
  for (let i = 0; i < rungs.length && fi < 0; i++) {
    const s = at(rungs[i].pickers, rungs[i].packers);
    if (!usable(s) || s.packedAt > RULE.workdayMin) continue;
    const need = missing([rungs[i]]);
    if (need.length) return out({ stop, need });
    const c = crewOf(question, seen, rungs[i].pickers, rungs[i].packers);
    if (c.ok && c.packed.mean <= RULE.workdayMin) fi = i;
  }
  const path = fi < 0 ? [rungs.at(-1)] : rungs.slice(fi), named = path.length <= 3 ? path : [path[0], path[(path.length - 1) >> 1], path.at(-1)];
  const need = missing(named);
  return out({ stop, named, fits: fi >= 0, fewerOut: fi > 0, ...(need.length && { need }) });
}

/** The answer in codes and minutes. limit.kind: arrivals, packing, most-pickers, or pickers (more people still help, up to the pick).
 * rows: the crews of the picker search, all at chartPackers (one per picker count, as the chart draws them); others:
 * the other crews tried (fewer packers at the pick, one more packer, the packer search at the most pickers). */
function decide(asked, seen) {
  if (isClimb(asked)) return decideClimb(asked, seen);
  const chart = chartPackers(asked, seen), question = { ...asked, packers: chart.packers ?? PACKERS_MAX };
  const own = seen.filter((r) => r.packers === question.packers), step = search(question, own), crew = (n) => crewOf(question, seen, n);
  const tried = [...new Set(own.map((r) => r.pickers))].sort((a, b) => a - b);
  const rows = tried.map((n) => {
    const c = crew(n), below = tried.includes(n - 1) ? crew(n - 1) : null, prev = below ? saving(below, c) : null;
    return { ...c, bySeed: undefined, hoursPaid: hoursPaid(n, question.packers, c), savedByLast: prev, savedOnAllTries: Boolean(prev && below.complete && c.complete), meets: question.deadline === null ? null : meets(c, question.deadline) && c.complete,
      late: question.deadline === null ? null : [...c.bySeed.values()].filter((s) => !usable(s) || s.packedAt > question.deadline).length };
  });
  let at = step.pick ?? null;
  const top = crew(question.hi), found = asked.packers === null || asked.packers === undefined;
  const mine = at === null ? null : answerPackers(asked, question, seen, at), settled = mine?.packers ?? question.packers;
  let packers = at !== null && found && mine?.packers !== undefined ? raisedPackers(question, seen, at, settled).packers ?? settled : settled;
  // One more of both together (diagonalOf), when it was settled: the answer moves there, and says from where.
  let together = null;
  if (at !== null && found && mine?.packers !== undefined && asked.deadline === null && step.mode === "knee") {
    const both = diagonalOf(question, seen, at, packers);
    if (both.steps?.length) {
      // From the crew the search had to the one taken, over every step (a step's own saving is in steps).
      const from = both.steps[0], s = saving(crewOf(question, seen, from.pickers, from.packers), crewOf(question, seen, both.pickers, both.packers));
      together = { pickers: from.pickers, packers: from.packers, packed: from.packed, saving: s, tries: s.seeds, steps: both.steps };
      at = both.pickers; packers = both.packers;
    }
  }
  const c = at === null ? null : crewOf(question, seen, at, packers);
  const limit = c && c.ok ? taken(limitOf(question, seen, at, rows, step.mode), packers) : null;
  const others = [...new Set(seen.filter((r) => r.packers !== question.packers).map((r) => `${r.pickers}/${r.packers}`))]
    .map((key) => key.split("/").map(Number)).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(([p, k]) => { const o = crewOf(question, seen, p, k); return { ...o, bySeed: undefined, hoursPaid: hoursPaid(p, k, o) }; });
  const { problems, shortest, unpacked } = runsOf(seen);
  // Safety net: with many short picks the times are too early, so no time is given at all.
  if (shortest > RULE.shortMaxPct) return { mode: "untrusted", recommended: null, shown: null, limit: null, rows, problems, top: null, shortPct: round(shortest, 1), rule: { ...RULE, little: RULE.little, given: question.little ?? null } };
  // Orders never packed on the usable tries (null: a record without the count).
  // Crews the answer already names beside it (one packer fewer, fewer people): the short day names another one.
  const fewerPeople = c && c.ok && step.mode !== "none" ? fewerPeopleOf(at, packers, c, [...rows, ...others]) : null;
  const fewerK = c && c.ok && found && packers === settled ? fewerPackersSaid(question, seen, c) : null;
  const named = [fewerPeople, fewerK && { pickers: at, packers: fewerK.packers }].filter(Boolean);
  return { unpacked, mode: step.mode, recommended: step.mode === "none" ? null : at, shown: at, packers, packersFound: found, chartPackers: question.packers, together,
    crew: c && c.ok ? { pickers: at, packers, picked: c.picked, packed: c.packed, complete: c.complete } : null, addsUp: c && c.ok && step.mode === "knee" ? addsUp(question, seen, c) : null,
    earliest: c && c.ok && step.mode === "knee" ? earliestOf(question, seen, c) : null,
    fewerPeople,
    shortDay: c && c.ok && step.mode === "knee" && asked.deadline === null ? shortDayOf(question, seen, at, packers, c, [...rows, ...others], found, named) : null,
    closeCall: !(c && c.ok && step.mode === "knee" && asked.deadline === null) ? null : found && chart.close && packers === chart.packers ? chart.close : closeCallOf(question, seen, c, found),
    fewerPackers: fewerK, nearBelow: c && c.ok && step.mode !== "none" ? nearBelow(question, seen, c) : null,
    limit, rows, others, problems, top: bestOf(found, top, crewOf(question, seen, question.hi, PACKERS_MAX)), rule: { ...RULE, little: c ? round(littleFor(c), 1) : RULE.little, given: question.little ?? null } };
}

// What went wrong on the runs, the most picks short on a usable try, and the orders never packed (null: a record without the count).
function runsOf(seen) {
  const problems = seen.filter((r) => r.summary.status !== "ok" || !r.summary.finished).map((r) => ({ pickers: r.pickers, packers: r.packers, seed: r.seed, status: r.summary.status, finished: r.summary.finished, error: r.summary.error, unpacked: r.summary.unpacked ?? null, unpackedWhy: r.summary.unpackedWhy ?? [] }));
  const shortest = Math.max(0, ...seen.filter((r) => usable(r.summary)).map((r) => r.summary.shortPct ?? 0));
  const counts = seen.filter((r) => usable(r.summary)).map((r) => r.summary.unpacked);
  return { problems, shortest, unpacked: counts.length && counts.every((x) => typeof x === "number") ? { min: Math.min(...counts), max: Math.max(...counts) } : null };
}
// The answer of a day that climbs (climbOf): mode "climb", climb.named the crews in order (fewest people first); shown and
// packers are the first named (what the page plays in 3D). rows: the rungs in the order climbed, savedByLast against the rung
// before; others: the moves tried beside the climb. closeCall: the one more person at the stop, when its mean is within
// RULE.closeMin of little.
function decideClimb(asked, seen) {
  const cl = climbOf(asked, seen), given = asked.packers !== null && asked.packers !== undefined, little = littleOf(asked, []);
  const { problems, shortest, unpacked } = runsOf(seen), key = (r) => `${r.pickers}/${r.packers}`, of = (r) => crewOf(asked, seen, r.pickers, r.packers);
  const rows = cl.rungs.map((r, i) => {
    const c = of(r), prev = i ? of(cl.rungs[i - 1]) : null, s = prev ? saving(prev, c) : null;
    return { ...c, bySeed: undefined, hoursPaid: hoursPaid(r.pickers, r.packers, c), savedByLast: s, savedOnAllTries: Boolean(s && prev.complete && c.complete), meets: null, late: null };
  });
  const onPath = new Set(cl.rungs.map(key)), others = [...new Set(seen.map(key))].filter((x) => !onPath.has(x)).map((x) => x.split("/").map(Number))
    .sort((a, b) => a[0] + a[1] - b[0] - b[1] || a[0] - b[0]).map(([p, k]) => { const o = crewOf(asked, seen, p, k); return { ...o, bySeed: undefined, hoursPaid: hoursPaid(p, k, o) }; });
  const rule = { ...RULE, little, given: asked.little ?? null };
  if (shortest > RULE.shortMaxPct) return { mode: "untrusted", recommended: null, shown: null, limit: null, rows, problems, top: null, shortPct: round(shortest, 1), rule };
  const named = cl.need || !cl.named ? null : cl.named.map((r) => { const c = of(r); return { pickers: r.pickers, packers: r.packers, picked: c.picked, packed: c.packed, complete: c.complete, ok: c.ok, tries: c.tried, hoursPaid: hoursPaid(r.pickers, r.packers, c) }; }).filter((r) => r.packed); // a crew named with no good try is not said (its runs are in problems)
  const head = named && named.length ? named[0] : null, last = named?.at(-1), stop = cl.stop, nx = stop?.next;
  const closeCall = named && stop?.saving && Math.abs(stop.saving.mean - little) < RULE.closeMin && last
    ? { role: nx.pickers > last.pickers ? "picker" : "packer", n: nx.pickers > last.pickers ? nx.pickers : nx.packers, saving: stop.saving } : null;
  return { unpacked, mode: "climb", recommended: head ? head.pickers : null, shown: head ? head.pickers : null, packers: head ? head.packers : given ? asked.packers : null, packersFound: !given, chartPackers: null, together: null,
    climb: named && named.length ? { named, fits: cl.fits, fewerOut: cl.fewerOut, stop, workdayMin: RULE.workdayMin } : null,
    crew: head ? { pickers: head.pickers, packers: head.packers, picked: head.picked, packed: head.packed, complete: head.complete } : null,
    addsUp: null, earliest: null, fewerPeople: null, shortDay: null, fewerPackers: null, nearBelow: null, closeCall, limit: null, rows, others, problems, top: null, rule };
}

// No deadline, and the answer's crew is done within RULE.shortDayMin of its start: when it is out is the owner's question, so the
// smallest crew tried (fewest people, then the earliest finish) is said beside the answer. None smaller tried: one try of the
// fewest pickers with one packer (packers found) or the user's packers ({ need }); a crew tried that gave no time is not asked again.
function shortDayOf(question, seen, pickers, packers, c, crews, found, named) {
  if (c.packed.mean > RULE.shortDayMin) return null;
  const said = (r) => named.some((x) => x.pickers === r.pickers && x.packers === r.packers);
  const smaller = crews.filter((r) => r.ok && r.packed && r.pickers + r.packers < pickers + packers && !said(r)).sort((a, b) => a.pickers + a.packers - (b.pickers + b.packers) || a.packed.mean - b.packed.mean)[0];
  if (smaller) return { pickers: smaller.pickers, packers: smaller.packers, packed: smaller.packed, tries: smaller.tried };
  const need = { pickers: question.lo, packers: found ? 1 : question.packers };
  if (need.pickers + need.packers >= pickers + packers || seen.some((r) => r.pickers === need.pickers && r.packers === need.packers)) return null;
  return { need };
}
// One more packer (packers found), tried on every seed beside the answer, whose mean saving is within RULE.closeMin of little on
// either side: the answer says it is a close call, as the line can fall either way on other luck. One more picker has its own
// sentence with its minutes (oneMoreLittle), so it is not said twice.
function closeCallOf(question, seen, c, found) {
  if (!c.complete) return null;
  const moves = found ? [{ role: "packer", pickers: c.pickers, packers: c.packers + 1, n: c.packers + 1 }] : [];
  for (const m of moves) {
    const up = crewOf(question, seen, m.pickers, m.packers), s = up.complete && up.ok ? saving(c, up) : null;
    if (s && s.mean !== Infinity && Math.abs(s.mean - littleFor(c)) < RULE.closeMin) return { role: m.role, n: m.n, saving: s };
  }
  return null;
}
// What a crew costs: (pickers + packers) x the time from the start to the last order packed (the mean over its tries), in hours.
const hoursPaid = (pickers, packers, c) => (c.packed ? round((pickers + packers) * c.packed.mean / 60, 1) : null);
// A crew tried anyway with at least RULE.fewerPeople people fewer than the answer that finishes within RULE.fewerWithinMin of it:
// the fewest people, then the earliest finish. What the last people buy, for a manager who reads "7 pickers and 6 packers".
function fewerPeopleOf(pickers, packers, c, crews) {
  const ok = crews.filter((r) => r.ok && r.packed && r.pickers + r.packers <= pickers + packers - RULE.fewerPeople && r.packed.mean - c.packed.mean <= RULE.fewerWithinMin);
  const best = ok.sort((a, b) => a.pickers + a.packers - (b.pickers + b.packers) || a.packed.mean - b.packed.mean)[0];
  return best ? { pickers: best.pickers, packers: best.packers, fewer: pickers + packers - best.pickers - best.packers, later: round(best.packed.mean - c.packed.mean, 1), packed: best.packed, tries: best.tried } : null;
}

// Small steps add up: of the crews tried with two or more pickers more at the same packers (one more has its own
// sentence), the smallest that finishes at least little earlier, try by try where both ran.
function addsUp(question, seen, c) {
  const little = littleFor(c);
  const crews = [...new Set(seen.filter((r) => r.packers === c.packers && r.pickers >= c.pickers + 2).map((r) => r.pickers))].sort((a, b) => a - b).map((p) => [p, c.packers]);
  for (const [p, k] of crews) {
    const l = crewOf(question, seen, p, k), s = l.ok ? saving(c, l) : null;
    if (s && s.mean >= little && s.mean !== Infinity) return { pickers: p, packers: k, saving: s, packed: l.packed, tries: s.seeds };
  }
  return null;
}
// One picker fewer, when it finishes inside the noise of the tries: later by no more than the spread of the answer's
// own tries (or of its own, when it has more than one). Named beside the pick, so a near tie is not hidden.
function nearBelow(question, seen, c) {
  if (c.pickers <= question.lo) return null;
  const b = crewOf(question, seen, c.pickers - 1, c.packers), s = b.ok ? saving(b, c) : null;
  if (!s || s.mean === Infinity || !c.packed) return null;
  const noise = Math.max(c.packed.max - c.packed.min, b.packed ? b.packed.max - b.packed.min : 0);
  return s.mean <= noise && Math.round(s.mean) >= 1 ? { pickers: b.pickers, later: s, packed: b.packed, tries: s.seeds, noise: round(noise, 1) } : null;
}
// The most people the search tried: the most pickers at the chart packers, or with packers found the reference crew
// (the most pickers with 8 packers), which finishes earlier still. Null when it did not finish soundly.
function bestOf(found, top, reference) {
  const crew = found && reference.ok ? reference : top;
  return crew.ok ? { pickers: crew.pickers, packers: found ? crew.packers : null, packed: crew.packed } : null;
}
// "One more packer" that the answer has already taken (raisedPackers): said as such.
const taken = (limit, packers) => (limit && limit.kind === "packing" && limit.morePackers.packers <= packers ? { ...limit, kind: "packing-taken", answerPackers: packers } : limit);
// The earliest finish of any crew tried, when it is at least little earlier than the answer (try by try): the table
// shows it, so the answer says it (whatever its size; usually the most pickers with 8 packers, tried once).
function earliestOf(question, seen, c) {
  let best = null;
  for (const key of new Set(seen.map((r) => `${r.pickers}/${r.packers}`))) {
    const [p, k] = key.split("/").map(Number), l = crewOf(question, seen, p, k), s = l.ok && (p !== c.pickers || k !== c.packers) ? saving(c, l) : null;
    if (s && s.mean !== Infinity && (!best || s.mean > best.saving.mean)) best = { pickers: p, packers: k, saving: s, packed: l.packed, tries: s.seeds };
  }
  return best && best.saving.mean >= littleFor(c) ? best : null;
}
// With packers found: what one packer fewer than the answer does at its pickers, from what was tried (a scout).
function fewerPackersSaid(question, seen, c) {
  if (c.packers <= 1) return null;
  const l = crewOf(question, seen, c.pickers, c.packers - 1), s = l.tried ? saving(l, c) : null;
  return s ? { packers: c.packers - 1, packed: l.packed, later: s, tries: s.seeds } : null;
}

const good = (crew) => [...crew.bySeed.values()].filter(usable);
// What the orders that end the day spent their time on, from the order clock of this crew's middle try (by finish),
// and whether the largest crew tried on that same seed gets most of them out sooner while the last one hardly moves.
function lastOrders(c, top, little) {
  const tries = [...c.bySeed].filter(([, s]) => usable(s) && s.lastGroup).sort(([, a], [, b]) => a.packedAt - b.packedAt);
  if (!tries.length) return {};
  const [seed, s] = tries[(tries.length - 1) >> 1], t = top.bySeed.get(seed);
  const theirs = usable(t) && t.lastGroup ? t.lastGroup : null;
  return { lastGroup: { ...s.lastGroup, seed }, topGroup: theirs && s.lastGroup.medianMin - theirs.medianMin >= little ? { ...theirs, pickers: top.pickers } : null };
}
const facts = (crew) => ({ pickers: crew.pickers, picked: crew.picked, packed: crew.packed, waitPct: crew.waitPct });
// What sets the finish of the crew at: tested in this order, each from what the simulation did.
function limitOf(question, seen, at, rows, mode) {
  const crew = (n, k) => crewOf(question, seen, n, k), c = crew(at), tried = rows.map((r) => r.pickers), little = littleFor(c);
  const up = tried.includes(at + 1) ? crew(at + 1) : null, next = up ? saving(c, up) : null;
  const more = crew(at, question.packers + 1), packerSaving = more.tried ? saving(c, more) : null;
  const top = crew(Math.max(...tried)), lastArrival = good(c)[0]?.lastArrival ?? 0, extra = {};
  // Try by try: on every seed of this crew, the largest crew tried on that seed saves little, and at least one larger
  // crew was tried on it (a crew tried on one seed only says nothing about the others).
  const larger = tried.filter((n) => n > at).map((n) => crew(n));
  const sameSeeds = [...c.bySeed].every(([seed, s]) => {
    const on = larger.filter((l) => usable(l.bySeed.get(seed)));
    return on.length > 0 && on.every((l) => s.packedAt - l.bySeed.get(seed).packedAt < little) && on.at(-1).bySeed.get(seed).waitingAtLastArrival === 0;
  });
  if (packingSuspected(c)) extra.packingTail = { ...facts(c), morePackers: more.tried ? { packers: more.packers, packed: more.packed, saving: packerSaving } : null };
  // One more packer saves more than one more picker, and not little.
  if (packerSaving && packerSaving.mean > (next?.mean ?? 0) && !isLittle(packerSaving, more))
    return { kind: "packing", ...facts(c), morePackers: { packers: more.packers, packed: more.packed, saving: packerSaving } };
  // The largest crew had nothing else waiting when the last orders came in, and this crew finishes about as early.
  if (lastArrival > 0 && top.ok && good(top).every((s) => s.waitingAtLastArrival === 0) && sameSeeds)
    return { kind: "arrivals", lastArrival, afterLast: spread(good(c).map((s) => s.packedAt - lastArrival)), top: facts(top), topSaves: saving(c, top), ...lastOrders(c, top, little), ...extra };
  const own = rows.find((r) => r.pickers === at), lastHelped = own?.savedByLast && !isLittle(own.savedByLast, c) ? own.savedByLast : null;
  if (at === question.hi && (mode === "none" || lastHelped)) return { kind: "most-pickers", hi: question.hi, ...extra };
  if (next && !isLittle(next, up)) return { kind: "pickers", nextSaves: next, beyond: null, lastHelped, here: facts(c), up: facts(up), ...extra }; // a deadline met with room to spare
  // Past this crew one more picker saves little; what the simulation shows eats the gain: packing (picking ends earlier,
  // packing not), the aisles (more waiting), or work (the added picker gets little of it). Otherwise no single cause.
  let beyond = null;
  if (up?.ok) beyond = c.picked.mean - up.picked.mean >= little && c.packed.mean - up.packed.mean < little ? "packing"
    : up.waitPct.mean - c.waitPct.mean >= 3 ? "aisles" : up.leastWorkShare && up.leastWorkShare.mean < 0.5 ? "work" : "unclear";
  return { kind: "pickers", nextSaves: next, beyond, lastHelped, here: facts(c), up: up?.ok ? { ...facts(up), leastWorkShare: up.leastWorkShare } : null, ...extra };
}
module.exports = { RULE, summarize, nextTrials, decide, crewOf, saving, fewerPeopleOf };
