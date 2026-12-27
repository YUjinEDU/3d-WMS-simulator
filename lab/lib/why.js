"use strict";
// "Why are we late?" as pure functions, for the why tool and later the browser: no files, no processes.
//   summarize(record)            one simulated shift -> its orders with their stages (orderClock.js) and its status
//   nextTrials(question, seen)   which shifts to simulate next; [] when the answer is known
//   decide(question, seen)       the shifts so far -> the answer, as codes and seconds (whyWords.js words it)
// Seconds count from minute 0 of the run, as in the record. A stage is only a suspect; a cause is a change that was run
// on the same seeds and put late orders back on time.

// Stages grouped by what could remove them. test: the change that is tried; null: nothing to try.
const CAUSES = Object.freeze([
  { key: "pickers", stages: ["picker"], test: "pickers" },
  { key: "packing", stages: ["bench", "packing"], test: "packers" },
  { key: "gather", stages: ["gather"], test: "trips" },
  { key: "trips", stages: ["walk", "others"], test: "trips" },
  { key: "aisles", stages: ["blocked"], test: "spread" },
  { key: "work", stages: ["handle"], test: null },
  { key: "records", stages: ["records"], test: null },
  { key: "held", stages: ["held"], test: null },
  { key: "rest", stages: ["rest"], test: null },
]);
const RULE = Object.freeze({
  tenth: 0.1,      // without a deadline, the slowest tenth of the orders is "late"
  helps: 0.25,     // a change helps when it puts at least this share of the late orders on time, net of new late ones
  gapSec: 60,      // two waits at one place less than this apart are one stretch
  placeShare: 0.1, // a cause at a place is shown when it holds this share of the late orders' time
  minSeeds: 3,     // one seed is an anecdote
  maxPickers: 8, maxPackers: 8,
});
const groupOf = Object.fromEntries(CAUSES.flatMap((c) => c.stages.map((s) => [s, c.key])));

/** The orders of one finished trial, with the trial's status. */
function summarize(record) {
  if (!record || record.status === "error" || !record.orderClock) return { status: "error", error: record?.error ?? "no order clock in the record", orders: [], places: null };
  const c = record.orderClock;
  return { status: record.status, finished: record.finished, error: null, orders: c.orders, places: c.places, dt: c.dt, outcome: unpackedOf(record.orderOutcome) };
}

// The orders the engine names as never packed (src/core/session/orderOutcome.js), in three groups: held at packing,
// every line short, and still open when the run ended (picking, packing, not released).
function unpackedOf(o) {
  if (!o) return null;
  const r = o.byReason;
  return { total: o.total, packed: o.packed, held: r.held, short: r.nothing, open: r.picking + r.packing + r["not-released"] + r.other };
}

const usable = (s) => s && s.status === "ok";
const lead = (o) => (o.packedSec ?? Infinity) - o.atSec;

// Never packed because the engine holds it as an exception (a line reported short though its pair was picked, a
// carton refused): no crew or trip size changes that, so it is reported apart and left out of the causes.
const isHeld = (o) => o.packedSec === null && o.stages.held > 0;
/** What "late" means on this question. With a deadline: packed after it. Without: as slow as the slowest tenth of the base try. */
function lateRule(question, base) {
  if (question.deadlineMin !== null) return { kind: "deadline", atSec: question.deadlineMin * 60 };
  const leads = base.orders.filter((o) => !isHeld(o)).map(lead).sort((a, b) => b - a), k = Math.max(1, Math.ceil(leads.length * RULE.tenth));
  return { kind: "tenth", leadSec: leads[k - 1] ?? Infinity };
}
const isLate = (rule, o) => (rule.kind === "deadline" ? (o.packedSec ?? Infinity) > rule.atSec : lead(o) >= rule.leadSec);
// An order that arrives after the deadline cannot be on time, whatever the crew.
const hopeless = (rule, o) => rule.kind === "deadline" && o.atSec >= rule.atSec;

/** One try: late orders, those that could not be on time, the time of the late ones by stage and by cause. */
function lateOf(question, base, rule = lateRule(question, base)) {
  const pool = base.orders.filter((o) => !isHeld(o)), late = pool.filter((o) => isLate(rule, o)), lost = late.filter((o) => hopeless(rule, o)), fixable = late.filter((o) => !hopeless(rule, o));
  const stages = {}, causes = Object.fromEntries(CAUSES.map((c) => [c.key, 0]));
  for (const o of fixable) for (const [s, sec] of Object.entries(o.stages)) { stages[s] = (stages[s] || 0) + sec; causes[groupOf[s]] += sec; }
  const lastPacked = Math.max(0, ...pool.map((o) => o.packedSec ?? Infinity));
  return { rule, orders: base.orders.length, held: base.orders.filter(isHeld).map((o) => o.id), late: late.map((o) => o.id), lost: lost.map((o) => o.id), fixable: fixable.map((o) => o.id), stages, causes, lastPacked,
    unpacked: base.orders.filter((o) => o.packedSec === null).length };
}

/** The changes that could remove a cause on this question, or why it cannot be tried. */
function changeFor(question, test) {
  if (test === "pickers") return question.pickers >= RULE.maxPickers ? { untestable: "most-pickers" } : { arm: `pickers+1`, patch: { pickers: question.pickers + 1 } };
  if (test === "packers") return question.packers >= RULE.maxPackers ? { untestable: "most-packers" } : { arm: `packers+1`, patch: { packers: question.packers + 1 } };
  if (test === "trips") {
    if (question.namedWaves) return { untestable: "named-waves" };
    const lines = Math.max(1, Math.floor(question.linesPerWave / 2)), win = Math.floor(question.waveWindowMin / 2);
    if (lines === question.linesPerWave && win === question.waveWindowMin) return { untestable: "smallest-trips" };
    return { arm: "smaller-trips", patch: { orders: { linesPerWave: lines, waveWindowMin: win } } };
  }
  // Routes that avoid aisles others will be in also fix the plan and take batches in turn; the fair comparison is the
  // same frozen routes without that (study arm F0), run as the control.
  if (test === "spread") return { arm: "spread", patch: { policy: "M2f-L1" }, control: { arm: "spread-control", patch: { policy: "frozen-shortest" } } };
  return { untestable: "nothing" };
}

const bySeed = (seen, arm) => new Map(seen.filter((t) => t.arm === arm).map((t) => [t.seed, t.summary]));

// The causes in the order the late orders' time says, over every usable base try.
function suspects(question, seen) {
  const base = bySeed(seen, "base"), total = Object.fromEntries(CAUSES.map((c) => [c.key, 0])), tops = [];
  let tries = 0;
  for (const seed of question.seeds) {
    const s = base.get(seed);
    if (!usable(s)) continue;
    const l = lateOf(question, s);
    tries++;
    for (const [k, v] of Object.entries(l.causes)) total[k] += v;
    const top = Object.entries(l.causes).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])[0];
    if (top) tops.push(top[0]); // a try with nothing late to fix has no say
  }
  const order = CAUSES.map((c) => c.key).filter((k) => total[k] > 0).sort((a, b) => total[b] - total[a]);
  const agree = order.length ? tops.filter((t) => t === order[0]).length : 0;
  return { order, total, tries, agree, tops, lateTries: tops.length };
}

/** Paired over seeds: late orders of the reference that are on time with the change, and orders that became late. */
function effect(question, seen, arm, refArm = "base") {
  const ref = bySeed(seen, refArm), alt = bySeed(seen, arm), base = bySeed(seen, "base");
  let late = 0, rescued = 0, newly = 0, seeds = 0, lateSeeds = 0, helpedSeeds = 0, failed = 0;
  for (const seed of question.seeds) {
    const r = ref.get(seed), a = alt.get(seed), b = base.get(seed);
    if (!usable(r) || !usable(b)) continue;
    if (!usable(a)) { failed++; continue; }
    const rule = lateRule(question, b), byId = new Map(a.orders.map((o) => [o.id, o]));
    const refLate = r.orders.filter((o) => !isHeld(o) && isLate(rule, o) && !hopeless(rule, o));
    const fixed = refLate.filter((o) => { const x = byId.get(o.id); return x && !isLate(rule, x); }).length;
    const made = r.orders.filter((o) => !isHeld(o) && !isLate(rule, o) && !hopeless(rule, o)).filter((o) => { const x = byId.get(o.id); return !x || isLate(rule, x); }).length;
    seeds++; late += refLate.length; rescued += fixed; newly += made;
    if (refLate.length) lateSeeds++;
    if (refLate.length && fixed > made) helpedSeeds++;
  }
  const helps = seeds > 0 && late > 0 && rescued - newly >= Math.max(1, RULE.helps * late);
  return { arm, ref: refArm, seeds, late, rescued, newly, helps, lateSeeds, helpedSeeds, failed };
}

const has = (seen, arm, seed) => seen.some((t) => t.arm === arm && t.seed === seed);
const missing = (question, seen, arm, patch) => question.seeds.filter((s) => !has(seen, arm, s)).map((seed) => ({ arm, patch, seed }));

// The plan: the base on every seed, then the largest suspect's change; the next suspect only if that did not help.
// Two causes at most, counting one that cannot be tried (it is named with the reason).
function plan(question, seen) {
  const need = missing(question, seen, "base", {});
  if (need.length) return { need, steps: [] };
  const sus = suspects(question, seen), steps = [];
  if (!sus.tries) return { need: [], steps, sus };
  for (const key of sus.order) {
    if (steps.length >= 2) break;
    const c = CAUSES.find((x) => x.key === key), change = changeFor(question, c.test);
    if (change.arm && steps.some((s) => s.change.arm === change.arm)) continue; // the same change, already tried for a larger share
    steps.push({ cause: key, change });
    if (!change.arm) continue;
    const todo = [...(change.control ? missing(question, seen, change.control.arm, change.control.patch) : []), ...missing(question, seen, change.arm, change.patch)];
    if (todo.length) return { need: todo, steps, sus };
    const e = effect(question, seen, change.arm, change.control ? change.control.arm : "base");
    steps.at(-1).effect = e;
    if (e.helps) break;
  }
  return { need: [], steps, sus };
}

/** question: { seeds, pickers, packers, deadlineMin (or null), linesPerWave, waveWindowMin, namedWaves }. Returns [{ arm, patch, seed }]. */
function nextTrials(question, seen) {
  if (question.seeds.length < RULE.minSeeds) throw Error(`give at least ${RULE.minSeeds} seeds: one try is an anecdote`);
  const base = bySeed(seen, "base");
  // Nothing late on any try: nothing to test.
  if (question.seeds.every((s) => base.has(s)) && question.deadlineMin !== null && [...base.values()].filter(usable).every((s) => !lateOf(question, s).late.length)) return [];
  return plan(question, seen).need;
}

// The worst stretch of one cause on one try: the late orders' waits of that cause, by place, joined where they touch.
function stretchOf(summary, rule, cause) {
  const stages = new Set(CAUSES.find((c) => c.key === cause).stages), byPlace = new Map();
  for (const o of summary.orders) {
    if (isHeld(o) || !isLate(rule, o) || hopeless(rule, o)) continue;
    for (const g of o.segments) {
      if (!stages.has(g.stage)) continue;
      const place = placeOf(summary.places, g.place, g.stage);
      if (!byPlace.has(place.key)) byPlace.set(place.key, { place, segs: [] });
      byPlace.get(place.key).segs.push({ ...g, order: o.id });
    }
  }
  let best = null;
  for (const { place, segs } of byPlace.values()) {
    segs.sort((a, b) => a.fromSec - b.fromSec);
    let run = null;
    const end = () => { if (run && (!best || run.orderSec > best.orderSec)) best = { fromSec: run.fromSec, toSec: run.toSec, coveredSec: run.coveredSec, orderSec: run.orderSec, orders: run.orders.size, place, segs: run.segs }; };
    for (const g of segs) {
      if (!run || g.fromSec > run.toSec + RULE.gapSec) { end(); run = { fromSec: g.fromSec, toSec: g.toSec, coveredSec: 0, orderSec: 0, orders: new Set(), lastSec: g.fromSec, segs: [] }; }
      run.segs.push(g);
      run.coveredSec += Math.max(0, g.toSec - Math.max(g.fromSec, run.lastSec));
      run.lastSec = Math.max(run.lastSec, g.toSec);
      run.toSec = Math.max(run.toSec, g.toSec);
      run.orderSec += g.toSec - g.fromSec;
      run.orders.add(g.order);
    }
    end();
  }
  if (!best) return null;
  const { segs: waits, ...stretch } = best;
  return { ...stretch, tick: Math.round(best.fromSec / summary.dt), peak: peakOf(waits, summary.dt) };
}

/**
 * The moment inside a stretch worth looking at: when most of its late orders wait at once (at the place of the stretch: for a place that is an aisle or the bench,
 * the minute at which most wait there). waits: the stretch's segments { fromSec, toSec }. { sec, tick, count }: the middle of the first time the count is largest.
 * Nothing is run for it: the segments are what the order clock already traced.
 */
function peakOf(waits, dt) {
  const edges = waits.flatMap((g) => [[g.fromSec, 1], [g.toSec, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]); // an end before a start at the same second
  let now = 0, best = { count: 0, from: 0, to: 0 };
  for (let i = 0; i < edges.length; i++) {
    now += edges[i][1];
    const next = edges[i + 1] ? edges[i + 1][0] : edges[i][0];
    if (now > best.count && next > edges[i][0]) best = { count: now, from: edges[i][0], to: next };
  }
  const sec = (best.from + best.to) / 2;
  return { sec: Math.round(sec * 100) / 100, tick: Math.round(sec / dt), count: best.count };
}
// Only places the floor has: an aisle of the record's list, the packing bench, a corridor; anything else is "elsewhere".
function placeOf(places, id, stage) {
  if (stage === "picker") return { key: "start", kind: "start", id: null };
  if (stage === "bench" || stage === "packing") return { key: "packing", kind: "packing", id: null };
  if (id && places?.aisles && Object.hasOwn(places.aisles, id)) return { key: id, kind: "aisle", id, racks: places.aisles[id] };
  if (id && places?.corridors?.includes(id)) return { key: id, kind: "corridor", id };
  return { key: "elsewhere", kind: "elsewhere", id: null };
}

/** The answer in codes and seconds. */
function decide(question, seen) {
  const base = bySeed(seen, "base"), tries = question.seeds.map((seed) => ({ seed, summary: base.get(seed) }));
  const good = tries.filter((t) => usable(t.summary)), problems = tries.filter((t) => !usable(t.summary)).map((t) => ({ seed: t.seed, status: t.summary?.status ?? "missing", error: t.summary?.error ?? null }));
  if (!good.length) return { mode: "nothing", problems, tries: [], causes: [], stretch: null, rule: RULE };
  const per = good.map((t) => ({ seed: t.seed, ...lateOf(question, t.summary) }));
  const lateN = per.reduce((n, p) => n + p.late.length, 0), lost = per.reduce((n, p) => n + p.lost.length, 0), fixable = per.reduce((n, p) => n + p.fixable.length, 0);
  const held = per.reduce((n, p) => n + p.held.length, 0), heldWhy = [...new Set(good.flatMap((t) => t.summary.orders.filter(isHeld).flatMap((o) => o.segments.filter((g) => g.stage === "held").map((g) => g.place))))].filter(Boolean);
  const tryRows = per.map((p) => ({ seed: p.seed, orders: p.orders, held: p.held.length, late: p.late.length, lost: p.lost.length, lastPackedSec: p.lastPacked, unpacked: p.unpacked, rule: p.rule }));
  // Every order of the file packed, or how many were not: the day is done only when every order is packed.
  const outs = good.map((t) => t.summary.outcome).filter(Boolean);
  const neverPacked = outs.length < good.length ? null : ["held", "short", "open"].reduce((m, k) => ({ ...m, [k]: outs.map((o) => o[k]) }), { orders: outs.map((o) => o.total) });
  const common = { problems, tries: tryRows, rule: RULE, late: lateN, lost, fixable, held, heldWhy, neverPacked, perTry: { late: per.map((p) => p.late.length), lost: per.map((p) => p.lost.length), held: per.map((p) => p.held.length) }, kind: per[0].rule.kind };
  if (!lateN) return { ...common, mode: "on-time", roomSec: Math.min(...per.map((p) => question.deadlineMin * 60 - p.lastPacked)), causes: [], stretch: null };
  // Where the late orders' time went, summed over the tries, per late order.
  const stages = {};
  for (const p of per) for (const [s, v] of Object.entries(p.stages)) stages[s] = (stages[s] || 0) + v;
  const table = Object.fromEntries(Object.entries(stages).map(([s, v]) => [s, fixable ? v / fixable : 0]));
  if (!fixable) return { ...common, mode: "arrive-late", causes: [], stretch: null, table };
  const { steps, sus } = plan(question, seen);
  const helped = steps.find((s) => s.effect?.helps) ?? null;
  const main = helped ? helped.cause : sus.order[0];
  // The worst stretch, on the try where it is longest: of the main cause if it happens at a place (an aisle, the bench),
  // else of the largest cause that does and has a fair share of the late orders' time, else of the main cause itself.
  const placed = (k) => k === "aisles" || k === "packing";
  const all = Object.values(sus.total).reduce((x, v) => x + v, 0);
  const where = placed(main) ? main : sus.order.find((k) => placed(k) && sus.total[k] >= RULE.placeShare * all) ?? main;
  let stretch = null;
  for (const p of per) {
    const s = stretchOf(base.get(p.seed), p.rule, where);
    if (!s) continue;
    const better = !stretch || s.orderSec > stretch.orderSec || (s.orderSec === stretch.orderSec && stretch.place.kind === "elsewhere" && s.place.kind !== "elsewhere");
    if (better) stretch = { ...s, seed: p.seed, cause: where };
  }
  // Agreement: on how many tries with late orders the change that helped helped; else, the largest share.
  const single = helped ? helped.effect.helpedSeeds * 2 > helped.effect.lateSeeds : sus.agree * 2 > sus.lateTries;
  // The next suspect, named but not tried; one whose change has just been tried is not next.
  const tried = new Set(steps.map((s) => s.change.arm).filter(Boolean));
  const next = helped ? null : sus.order.find((k) => !steps.some((s) => s.cause === k) && !tried.has(changeFor(question, CAUSES.find((c) => c.key === k).test).arm)) ?? null;
  return { ...common, next, mode: helped ? "found" : steps.some((s) => s.effect) ? "not-found" : "untested", single, agree: sus.agree, of: sus.lateTries, tops: sus.tops, lateTries: sus.lateTries,
    suspects: sus.order.map((k) => ({ cause: k, secPerLate: sus.total[k] / fixable })), causes: steps.map((s) => ({ cause: s.cause, change: s.change.arm ?? null, untestable: s.change.untestable ?? null, effect: s.effect ?? null })),
    main, stretch, table };
}

module.exports = { CAUSES, RULE, summarize, nextTrials, decide, lateOf, lateRule, effect, stretchOf, peakOf, changeFor, isHeld };
