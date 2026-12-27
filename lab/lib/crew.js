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
  const close = closeTo(question, ref);
  for (let k = fewestPossible(question, ref); k < PACKERS_MAX; k++) { const s = at(k); if (!s) return { need: [k] }; if (close(s)) return { packers: k }; }
  return { packers: PACKERS_MAX };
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
  const next = searchTrials(asked, seen);
  if (next.length) return next;
  const sd = decide(asked, seen).shortDay;
  return sd && sd.need ? [{ pickers: sd.need.pickers, packers: sd.need.packers, seed: asked.seeds[0] }] : [];
}
function searchTrials(asked, seen) {
  if (seen.some((r) => usable(r.summary) && r.summary.shortPct > RULE.shortMaxPct)) return []; // decide() refuses to give times
  const chart = chartPackers(asked, seen), scout = asked.seeds[0];
  if (chart.need) return chart.need.map((packers) => ({ pickers: asked.hi, packers, seed: scout }));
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
// that one try is a clear no (it saves less than half of little: one try of long_orders saves 10 to 22 min, 17 on average),
// taken when it saves at least little on average, so the answer does not hang on which seed went first; repeated from there.
// { pickers, packers, steps: [{ pickers, packers, packed, saving }] } or { scout } / { need } (a trial still needed).
function diagonalOf(question, seen, at, k) {
  const steps = [];
  let p = at;
  while (p < question.hi && k < PACKERS_MAX) {
    const here = scoutOf(question, seen, p, k), more = scoutOf(question, seen, p + 1, k + 1);
    if (!more) return { scout: { pickers: p + 1, packers: k + 1 } };
    if (!(usable(here) && usable(more) && here.packedAt - more.packedAt >= littleOf(question, [here]) / 2)) break;
    const from = crewOf(question, seen, p, k), up = crewOf(question, seen, p + 1, k + 1);
    if (!up.complete) return { need: { pickers: p + 1, packers: k + 1 } };
    const s = saving(from, up);
    if (!s || !(s.mean >= littleFor(up))) break;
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

/** The answer in codes and minutes. limit.kind: arrivals, packing, most-pickers, or pickers (more people still help, up to the pick).
 * rows: the crews of the picker search, all at chartPackers (one per picker count, as the chart draws them); others:
 * the other crews tried (fewer packers at the pick, one more packer, the packer search at the most pickers). */
function decide(asked, seen) {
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
  const problems = seen.filter((r) => r.summary.status !== "ok" || !r.summary.finished).map((r) => ({ pickers: r.pickers, packers: r.packers, seed: r.seed, status: r.summary.status, finished: r.summary.finished, error: r.summary.error, unpacked: r.summary.unpacked ?? null, unpackedWhy: r.summary.unpackedWhy ?? [] }));
  // Safety net: with many short picks the times are too early, so no time is given at all.
  const shortest = Math.max(0, ...seen.filter((r) => usable(r.summary)).map((r) => r.summary.shortPct ?? 0));
  if (shortest > RULE.shortMaxPct) return { mode: "untrusted", recommended: null, shown: null, limit: null, rows, problems, top: null, shortPct: round(shortest, 1), rule: { ...RULE, little: RULE.little, given: question.little ?? null } };
  // Orders never packed on the usable tries (null: a record without the count).
  const counts = seen.filter((r) => usable(r.summary)).map((r) => r.summary.unpacked);
  const unpacked = counts.length && counts.every((x) => typeof x === "number") ? { min: Math.min(...counts), max: Math.max(...counts) } : null;
  // Crews the answer already names beside it (one packer fewer, fewer people): the short day names another one.
  const fewerPeople = c && c.ok && step.mode !== "none" ? fewerPeopleOf(at, packers, c, [...rows, ...others]) : null;
  const fewerK = c && c.ok && found && packers === settled ? fewerPackersSaid(question, seen, c) : null;
  const named = [fewerPeople, fewerK && { pickers: at, packers: fewerK.packers }].filter(Boolean);
  return { unpacked, mode: step.mode, recommended: step.mode === "none" ? null : at, shown: at, packers, packersFound: found, chartPackers: question.packers, together,
    crew: c && c.ok ? { pickers: at, packers, picked: c.picked, packed: c.packed, complete: c.complete } : null, addsUp: c && c.ok && step.mode === "knee" ? addsUp(question, seen, c) : null,
    earliest: c && c.ok && step.mode === "knee" ? earliestOf(question, seen, c) : null,
    fewerPeople,
    shortDay: c && c.ok && step.mode === "knee" && asked.deadline === null ? shortDayOf(question, seen, at, packers, c, [...rows, ...others], found, named) : null,
    fewerPackers: fewerK, nearBelow: c && c.ok && step.mode !== "none" ? nearBelow(question, seen, c) : null,
    limit, rows, others, problems, top: bestOf(found, top, crewOf(question, seen, question.hi, PACKERS_MAX)), rule: { ...RULE, little: c ? round(littleFor(c), 1) : RULE.little, given: question.little ?? null } };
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
