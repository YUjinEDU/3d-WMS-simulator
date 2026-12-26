"use strict";
// Every sentence of the people answer, in one place. English first; a Korean table can sit beside EN with the same keys.
// decide() (crew.js) gives codes and minutes; this file only turns them into words.
const EN = {
  // times
  clock: (min) => { const m = Math.round(min) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; },
  duration: (min) => { const m = Math.round(min); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`; },
  minutes: (min) => (min === Infinity ? "more than the whole run" : `${Math.round(min)} min`),
  pickers: (n) => `${n} picker${n === 1 ? "" : "s"}`,
  packers: (n) => `${n} packer${n === 1 ? "" : "s"}`,
  ordinal: (n) => ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth"][n] ?? `${n}th`,

  // the answer
  enough: (w, n, packed, range) => `${w.pickers(n)} is enough: the last order is packed at ${packed}${range}.`,
  meets: (w, n, packed, range, deadline) => `Plan ${w.pickers(n)}: the last order is packed at ${packed}${range}, before your deadline of ${deadline} on every try.`,
  fewerMiss: (w, n, packed) => `With ${w.pickers(n)} it is packed at ${packed}, too late.`,
  fewerMissSome: (w, n, missed, of) => `With ${w.pickers(n)} it is too late on ${missed} of ${of} tries.`,
  oneMoreLittle: (w, n, saved, little) => `A ${w.ordinal(n)} picker would save ${saved}, which is little (under ${little}).`,
  impossible: (w, deadline, last) => `No crew can have every order packed by ${deadline}: the last orders only arrive at ${last}.`,
  noneMeets: (w, hi, deadline) => `No crew of up to ${w.pickers(hi)} has the last order packed by ${deadline}.`,
  earliest: (w, n, packed, range) => `The earliest sensible finish is ${packed}${range}, with ${w.pickers(n)}; more people save little after that.`,
  unfinished: (w, hi, hours) => `Even ${w.pickers(hi)} do not finish these orders within ${hours} h of simulated time.`,
  nothing: () => "No crew size gave a usable result; see the runs that failed below.",

  // what limits the finish
  arrivals: (w, last, after) => `What limits the finish is the orders themselves: the last ones arrive at ${last}, when every earlier order is already being picked, and are packed about ${after} later. More pickers cannot start them sooner.`,
  packing: (w, picked, packed, k, more, n) => `Packing is the bottleneck, so more pickers are the wrong answer: picking ends at ${picked}, but with ${w.packers(k)} the last order is only packed at ${packed}. With one more packer it would be packed at ${more}${n}.`,
  packingTail: (w, picked, packed, k) => `Packing runs on after picking (picking ends at ${picked}, packing at ${packed} with ${w.packers(k)}), but one more packer did not help more than one more picker.`,
  packingUntested: (w, picked, packed, k) => `Packing runs on after picking (picking ends at ${picked}, packing at ${packed} with ${w.packers(k)}); 8 packers is the most this model has.`,
  mostPickers: (w, hi) => `More pickers would still help: ${w.pickers(hi)} is the most this model can simulate${hi < 8 ? " in the range you gave" : ""}.`,
  aisles: (w, from, to) => `Beyond that, pickers spend more time waiting for each other in the aisles (${from} % of their time, ${to} % with one more), which eats most of the gain.`,
  pickersLimit: () => "Up to that crew, each picker added brings the finish clearly earlier.",

  // table
  head: ["Pickers", "Last pick", "Last order packed", "Range over tries (packed)", "Saved by the last picker", "Waiting in aisles", "Tries"],
  savedNone: "–", rangeNone: "–",
  tries: (row) => `${row.tried - row.stuck - row.failed - row.unfinished} ok` + (row.stuck ? `, ${row.stuck} stuck` : "") + (row.failed ? `, ${row.failed} failed` : "") + (row.unfinished ? `, ${row.unfinished} not finished` : ""),
  finishedMeans: "A crew with 1 try was only used to find the way. Finished means the last order is packed, ready to ship: an order picked but still waiting at packing is not done for your customer.",

  // runs that went wrong
  problem: (w, p) => `${w.pickers(p.pickers)}, ${w.packers(p.packers)}, try ${p.seed}: ` + (p.status === "error" ? `the simulation failed (${p.error})` : p.status === "stuck" ? "pickers got stuck in the aisles; this try counts as a failure, not as a time" : "not finished when the run ended"),

  // assumptions
  layout: "The warehouse is not yours: it is the footwear warehouse of a public dataset (three corridors, 1.47 m aisles, packing in the middle). Your own layout cannot be entered yet. Read the differences between crew sizes, not the exact times.",
  units: "Every unit counts as one pick: a row with quantity 3 is three picks.",
  timesFrom: (col, first) => `Orders count from their time in the column "${col}"; the first arrives at ${first}. An order can be picked once it has arrived and a picker is free.`,
  startClamp: (start, n) => `Pickers start at ${start}; ${n} orders placed earlier are waiting for them then.`,
  noTimes: (start) => `The file has no order times: all orders are there at the start${start ? ` (${start})` : ""} and go to pickers as they become free. ${start ? "" : "Times are counted from the start of picking."}`.trim(),
  waves: (lines, min) => `Orders are grouped into pick trips of up to ${lines} lines (or ${min} min of arrivals); an order is never split.`,
  mapping: "Your SKUs are not in this warehouse, so each stands where a warehouse SKU of the same popularity stands (by-demand). The answer is about the size and shape of your orders, not about where your products are.",
  staff: (k) => `${k} packers, 2 reach trucks, everyone there from the first order to the end; no breaks.`,
  stock: (pct) => `Starting stock is made up, not yours.${pct >= 1 ? ` ${pct} % of picks found an empty shelf; they count as done, so the finish is that much early.` : ""}`,
  tries_: (n) => `Each crew size is tried ${n} times with different luck (walking pace, empty shelves); a crew meets a deadline only if it does on every try.`,
  day: (used, by, list) => `The file has orders on ${list.length} days (${list.map((d) => `${d.day}: ${d.lines} lines`).join(", ")}); this answer is for ${used}, ${by === "busiest" ? "the busiest" : "the day you chose"}.`,
  ruleLittle: (little) => `"Saves little" means: one more picker brings the finish less than ${little} earlier (5 min, or 5 % of the time to the finish if that is more).`,
  stoppedEarly: "Crew sizes that clearly cannot be the answer were not simulated.",
};
const LANGS = { en: EN };
const words = (lang = "en") => ({ ...EN, ...(LANGS[lang] || {}) });

/** decision from crew.decide; ctx: what the tool knows about the file and the question. Returns { answer, table, limit, assumptions, problems }. */
function render(decision, ctx, lang = "en") {
  const w = words(lang), at = (min) => (ctx.origin === null ? `${w.duration(min)} after the start` : w.clock(ctx.origin + min));
  const range = (s) => (s && s.max - s.min >= 1 ? ` (${at(s.min)} to ${at(s.max)} over ${ctx.seeds} tries)` : "");
  const row = (n) => decision.rows.find((r) => r.pickers === n), deadline = ctx.deadline === null ? null : at(ctx.deadline);
  const answer = [], limit = [], n = decision.shown, c = n === null ? null : row(n);
  if (decision.mode === "unfinished") answer.push(w.unfinished(w, ctx.hi, ctx.hours));
  else if (!c || !c.ok) answer.push(w.nothing());
  else {
    if (decision.mode === "none") answer.push(ctx.deadlineImpossible ? w.impossible(w, deadline, at(ctx.lastArrival)) : w.noneMeets(w, ctx.hi, deadline), w.earliest(w, n, at(c.packed.mean), range(c.packed)));
    else if (decision.mode === "deadline") {
      answer.push(w.meets(w, n, at(c.packed.max), range(c.packed), deadline));
      const fewer = row(n - 1);
      if (fewer && fewer.tried) answer.push(fewer.late === fewer.tried && fewer.packed ? w.fewerMiss(w, n - 1, at(fewer.packed.mean)) : w.fewerMissSome(w, n - 1, fewer.late, fewer.tried));
    } else answer.push(w.enough(w, n, at(c.packed.mean), range(c.packed)));
    const more = row(n + 1);
    if (decision.mode !== "none" && more?.savedByLast && more.savedByLast.mean < decision.rule.little) answer.push(w.oneMoreLittle(w, n + 1, w.minutes(Math.max(0, more.savedByLast.mean)), w.minutes(decision.rule.little)));
    const L = decision.limit;
    if (L?.kind === "packing") limit.push(w.packing(w, at(L.pickedAt.mean), at(L.packedAt.mean), L.morePackers.packers - 1, at(L.morePackers.packed.mean), ""));
    else if (L?.kind === "arrivals") limit.push(w.arrivals(w, at(L.lastArrival), w.minutes(L.afterLast.mean)));
    else if (L?.kind === "most-pickers") limit.push(w.mostPickers(w, L.hi));
    else if (L?.kind === "pickers") {
      limit.push(w.pickersLimit());
      if (L.nextWaitPct && L.waitPct && L.nextWaitPct.mean - L.waitPct.mean >= 3) limit.push(w.aisles(w, Math.round(L.waitPct.mean), Math.round(L.nextWaitPct.mean)));
    }
    if (L?.packingTail) limit.push(L.packingTail.morePackers ? w.packingTail(w, at(L.packingTail.pickedAt.mean), at(L.packingTail.packedAt.mean), ctx.packers) : w.packingUntested(w, at(L.packingTail.pickedAt.mean), at(L.packingTail.packedAt.mean), ctx.packers));
  }
  const table = { columns: w.head, rows: decision.rows.map((r) => [String(r.pickers), r.picked ? at(r.picked.mean) : "–", r.packed ? at(r.packed.mean) : "–",
    r.packed && r.tried > 1 ? `${at(r.packed.min)} to ${at(r.packed.max)}` : w.rangeNone, r.savedByLast ? w.minutes(Math.max(0, r.savedByLast.mean)) : w.savedNone,
    r.waitPct ? `${Math.round(r.waitPct.mean)} %` : "–", w.tries(r)]), note: w.finishedMeans };
  const assumptions = [w.layout,
    ...(ctx.day ? [w.day(ctx.day.used, ctx.day.by, ctx.day.all)] : []),
    ctx.timeColumn ? w.timesFrom(ctx.timeColumn, at(0)) : w.noTimes(ctx.start),
    ...(ctx.clamped ? [w.startClamp(ctx.start, ctx.clamped)] : []),
    ...(ctx.mapping ? [w.mapping] : []), w.units, w.waves(ctx.linesPerWave, ctx.waveWindowMin), w.staff(ctx.packers),
    w.stock(Math.round(Math.max(0, ...decision.rows.map((r) => r.shortPct?.mean ?? 0)))), w.tries_(ctx.seeds), w.ruleLittle(w.minutes(decision.rule.little)), w.stoppedEarly];
  return { answer: answer.join(" "), limit: limit.join(" "), table, assumptions, problems: decision.problems.map((p) => w.problem(w, p)) };
}

/** The whole answer as plain text for a terminal. */
function text(r) {
  const widths = r.table.columns.map((h, i) => Math.max(h.length, ...r.table.rows.map((x) => x[i].length)));
  const line = (cells) => cells.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd();
  return [r.answer, ...(r.limit ? ["", r.limit] : []), "", line(r.table.columns), ...r.table.rows.map(line), r.table.note,
    ...(r.problems.length ? ["", "Runs that went wrong (kept, not averaged away):", ...r.problems.map((p) => "- " + p)] : []),
    "", "Assumed:", ...r.assumptions.map((a) => "- " + a), ""].join("\n");
}
module.exports = { render, text, words, LANGS };
