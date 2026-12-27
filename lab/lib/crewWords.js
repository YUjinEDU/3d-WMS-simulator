"use strict";
// Every sentence of the people answer, in one place. English first; a Korean table can sit beside EN with the same keys.
// decide() (crew.js) gives codes and minutes; this file only turns them into words. A time arrives here already written
// ("10:05", or "2 h 04 min" when the file has no clock); `when` puts it in a sentence.
const { BREAK_MIN, EVERY_H } = require("./breaks");
const EN_ALSO = { start: "when work starts", cutoff: "when the day's orders close", perShoeBox: "how many items fit in a shoe box", day: "another day of the file", unitSec: "seconds each further unit of a row adds" };
const EN = {
  clock: (min) => { const m = ((Math.round(min) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; },
  duration: (min) => { const m = Math.round(min); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`; },
  when: (t, clock) => (clock ? `at ${t}` : `after ${t}`),
  by: (t, clock) => (clock ? `by ${t}` : `within ${t}`),
  hours: (h) => `${h.toFixed(1)} h`,
  minutes: (min) => (min === Infinity ? "more than the whole run" : `${Math.round(min)} min`),
  pickers: (n) => `${n} picker${n === 1 ? "" : "s"}`,
  packers: (n) => `${n} packer${n === 1 ? "" : "s"}`,
  // pk: the packers the answer found (null when the user gave them: then only pickers are named)
  crew: (w, n, pk) => (pk === null || pk === undefined ? w.pickers(n) : `${w.pickers(n)} and ${w.packers(pk)}`),
  many: (n, pk) => n + (pk ?? 0) > 1,
  ordinal: (n) => ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"][n] ?? `${n}th`,
  range: (a, b, n) => ` (${a} to ${b} over ${n} tries)`,

  // the answer
  atMost: (w, n, t, range, k, pk) => `${w.pickers(n)} is the most this model can simulate, and more people would still help: with ${pk === null || pk === undefined ? n : w.crew(w, n, pk)} the last order is packed ${w.when(t, k)}${range}.`,
  longDay: (t) => `That is ${t} of picking, more than a working day: plan two shifts, or split the orders over days.`,
  untrusted: (w, pct) => `This answer cannot be trusted, so it gives no time: on some tries ${pct} % of the picks found no stock, which makes every finish too early. Usually some SKUs in the file have no pick place in this warehouse; check_orders lists them.`,
  enough: (w, n, t, range, k, pk) => `${w.crew(w, n, pk)} ${w.many(n, pk) ? "are" : "is"} enough: the last order is packed ${w.when(t, k)}${range}.`,
  meets: (w, n, latest, earliest, deadline, k, pk) => `Plan ${w.crew(w, n, pk)}: on every try the last order is packed ${w.by(latest, k)}${earliest ? ` (${earliest} on the best try)` : ""}, so your deadline of ${deadline} holds.`,
  fewerMiss: (w, n, t, k) => `With ${w.pickers(n)} it would be ${w.when(t, k)}, too late.`,
  fewerMissSome: (w, n, late, of) => `With ${w.pickers(n)} it is too late on ${late} of ${of} tries.`,
  oneMoreLittle: (w, n, saved, little, bad) => `${/^[aeiou]/.test(w.ordinal(n)) ? "An" : "A"} ${w.ordinal(n)} picker would save ${saved}` +
    (bad ? ` on average, which is little (under ${little}), but on ${bad.count} of ${bad.of} tries it saves ${bad.most}: plan for that day if a late order costs you.` : `, which is little (under ${little}).`),
  impossible: (w, deadline, last, k) => `No crew can have every order packed ${w.by(deadline, k)}: the last orders only arrive ${w.when(last, k)}.`,
  noneMeets: (w, hi, deadline, top, k, pk) => `No crew of up to ${w.pickers(hi)} has every order packed ${w.by(deadline, k)}: even ${w.crew(w, hi, pk)} finish ${w.when(top, k)}.`,
  earliest: (w, n, t, range, k, pk) => `The best plan is ${w.crew(w, n, pk)}, who finish${w.many(n, pk) ? "" : "es"} ${w.when(t, k)}${range}; more people save little after that.`,
  // Small steps add up (crew.js addsUp): a larger crew of the table that finishes at least little earlier.
  addsUp: (w, n, pk, saved, t, one, k) => `But small steps add up: ${w.crew(w, n, pk)} would have it packed ${saved} earlier, ${w.when(t, k)}${one ? " (one try)" : ""}.`,
  // One picker fewer finishes inside the noise of the tries (crew.js nearBelow): a near tie, said beside the pick.
  nearBelow: (w, n, later, noise, one) => `With ${w.pickers(n)} the last order is packed ${later} later${one ? " (one try)" : ""}, within the ${noise} the tries differ by.`,
  // The earliest finish of the table (crew.js earliestOf), when it is not little: said with its crew.
  earliestTried: (w, n, pk, saved, t, one, k) => `The earliest finish tried is ${w.when(t, k)}, with ${w.crew(w, n, pk)}${one ? " (one try)" : ""}.`,
  // With packers found (crew.js fewerPackersSaid): one packer fewer at the same pickers.
  fewerPackers: (w, pk, later, t, one, k) => `With ${w.packers(pk)} it would be ${later} later, ${w.when(t, k)}${one ? " (one try)" : ""}.`,
  fewerPeople: (w, n, k, fewer, later, one) => `With ${w.crew(w, n, k)}, ${fewer} people fewer, the last order is packed ${later >= 1 ? `${w.minutes(later)} later` : "no later"}${one ? " (one try)" : ""}.`,
  bothJobs: (w, n, pk) => `In a shop this small one person often picks and packs. The model keeps the two jobs apart, so ${w.crew(w, n, pk)} means ${n + pk} people here, not ${n + pk} jobs one person shares.`,
  // The day of work when it is not the calendar day from the first order (question.js workdayOf; docs/design/workday.md).
  // After the answer: times round the clock are not working times (question.js workdayOf; docs/design/workday.md).
  workday: (d) => (d.roundTheClock ? `Your orders come in round the clock (${d.nightPct} % between 22:00 and 06:00), so their times are not your working times. Say when you start and until when orders go out the same day.` : ""),
  // Inside the answer's first sentence: the times assumed.
  ifDay: (s, d) => s.replace(/\.$/, `, ${[d.assumed.start && `if work starts at ${d.start}`, d.assumed.cutoff && `${d.assumed.start ? "and " : "if "}orders after ${d.cutoff} go out the next day`].filter(Boolean).join(" ")}.`),
  // Among the assumptions: the day of work in full.
  workdayDetail: (d) => {
    const as = (x) => (x ? " (assumed)" : ""), were = d.carried === 1 ? "was" : "were";
    return [d.start !== null && `Work starts at ${d.start}${as(d.assumed.start)}, with the orders placed before it waiting.`,
      d.cutoff !== null && (d.oneDay ? (d.carried ? `${d.carried} of the ${d.orders} orders ${were} placed after the cutoff at ${d.cutoff}${as(d.assumed.cutoff)}: they stand for last evening's and wait at the start too.` : "")
        : `Orders placed after the cutoff at ${d.cutoff}${as(d.assumed.cutoff)} go out the next day` + (d.carried ? `, so ${d.carried} of this day's ${d.orders} orders come from the day before and wait at the start.` : ".")),
      ].filter(Boolean).join(" ");
  },
  // No deadline and a short day: the smallest crew tried, so the owner can see what a later finish costs.
  shortDay: (w, n, k, by, one) => `${w.crew(w, n, k)} do it ${by}${one ? " (one try)" : ""}.`,
  // A day with every order there at the start and no deadline (crew.js climbOf): the crews named, fewest people first, and the
  // question. crews: [{ n, pk (null: the user's packers), t }]; fewerOut: the crews below the first take longer than a working
  // day; close: the one more person at the stop is a close call ({ role, n }).
  climbAt: (t, clock) => (clock ? `by ${t}` : `in ${t}`),
  climb: (w, crews, k, fewerOut, close) => `${crews.map((c, i) => (i === 0 ? `${w.crew(w, c.n, c.pk)} get${w.many(c.n, c.pk) ? "" : "s"} this day out ${w.climbAt(c.t, k)}${fewerOut ? " (fewer do not get it done in a working day)" : ""}`
    : `${c.pk === null || c.pk === undefined ? c.n : `${c.n} and ${c.pk}`} ${w.climbAt(c.t, k)}`)).join(", ")}${close ? ` (${w.closeWho(w, close)} is a close call)` : ""}. Say when it has to be out and the answer names the crew.`,
  // hi, kMax: the most pickers and packers tried (8, or what the room has space for: people.js); room: the search stopped at the room's limit
  climbNone: (w, n, pk, t, k, little, top, hi = 8, kMax = 8, room = false) => `No crew of up to ${pk === null || pk === undefined ? w.pickers(hi) : `${w.pickers(hi)} and ${w.packers(kMax)}`} gets this day out in a working day of 8 hours. The largest that ${top ? (room ? "this room has space for" : "this model has") : "still helps"}, ${w.crew(w, n, pk)}, is done ${w.when(t, k)}.`,
  // One more person whose saving on average is within a minute of little (crew.js closeCall), said inside the first sentence.
  closeWho: (w, c) => `${/^[aeiou]/.test(w.ordinal(c.n)) ? "an" : "a"} ${w.ordinal(c.n)} ${c.role}`,
  closeCall: (w, s, c) => s.replace(/\.$/, `; ${w.closeWho(w, c)} is a close call.`),
  unfinishedArrivals: (w, hi, hours, last, after, start) => `Even ${w.pickers(hi)} do not pack every order within ${hours} h of simulated time, because orders keep coming in until ${last}, ${after} after work starts at ${start}. If these are the times customers ordered, say when work starts and when the day's orders close (start and cutoff).`,
  unfinished: (w, hi, hours) => `Even ${w.pickers(hi)} do not pack every order within ${hours} h of simulated time. Split the file, or check it with check_orders.`,
  nothing: () => "No crew size gave a usable result; see the runs that went wrong below.",

  // what limits the finish
  arrivals: (w, last, after, top, k, saves, pk, one) => `The finish is set by the orders themselves: the last ones arrive ${w.when(last, k)} and are packed about ${after} later. ${w.evenTop(w, top, saves, pk, one)}`,
  // From the order clock: what the orders that come in last spent their time on (crew.js lastOrders).
  // From the order clock (crew.js lastOrders): one time only, the arrival; of the last order's time only its largest
  // part, and only when it is more than half (the whole breakdown is in the JSON and in the why answer).
  lastOrders: (w, g, at, k) => `${g.count === 1 ? "The last order comes in" : `${g.count} orders come in together`} ${w.when(at(g.atMin), k)}, and ` +
    (w.mostOf(g.lastOrder.stages) ? `${g.count === 1 ? "it" : "the last of them"} ${w.mostOf(g.lastOrder.stages)}.` : `working ${g.count === 1 ? "it" : "them"} off takes the crew until the end.`),
  mostOf: (s) => { const total = Object.values(s).reduce((n, x) => n + x, 0), [key, min] = Object.entries(s).reduce((a, e) => (e[1] > a[1] ? e : a), ["", 0]), m = Math.round(min);
    if (!(total > 0) || min * 2 <= total || m < 1) return null;
    return { picker: `waits ${m} min for a free picker`, walk: `spends ${m} min on its picker's walk`, handle: `spends ${m} min at the shelves`, others: `waits ${m} min while its picker takes other orders`,
      blocked: `is held up ${m} min in the aisles`, bench: `waits ${m} min at packing`, packing: `takes ${m} min to pack`, held: `is held ${m} min at packing`, records: `waits ${m} min for its records` }[key] ?? null; },
  lastOrdersMore: (w, g, top, at, k) => `With ${w.pickers(top.pickers)} half of these orders are packed ${k ? "by " + at(top.atMin + top.medianMin) : w.when(at(top.atMin + top.medianMin), k)} instead of ${at(g.atMin + g.medianMin)}, but the very last one is hardly earlier.`,
  lastOrdersSame: (w, top, saves, pk, one) => w.evenTop(w, top, saves, pk, one),
  // saves: minutes the largest crew finishes earlier (crew.js limit.topSaves, try by try); "no earlier" only when it rounds to 0.
  // one: the saving is of a single try (the largest crew is tried once), beside sentences that give means over every try.
  evenTop: (w, top, saves, pk, one) => (saves === null || saves === undefined || Math.round(saves) <= 0 ? `Even ${w.crew(w, top, pk)} finish no earlier.` : `Even ${w.crew(w, top, pk)} finish only ${w.minutes(saves)} earlier${one ? ", on the one try made with them" : ""}.`),
  packing: (w, picked, packed, n, more, k) => `Packing sets the finish, so the answer is one more packer: picking ends ${w.when(picked, k)}, but with ${w.packers(n)} the last order is packed only ${w.when(packed, k)}. With ${w.packers(n + 1)} it would be packed ${w.when(more, k)}.`,
  packingTaken: (w, picked, packed, n, more, k, answer) => `Packing sets the finish, so the answer has ${answer === n + 1 ? "one more packer" : w.packers(answer)}: picking ends ${w.when(picked, k)}; with ${w.packers(n)} the last order would be packed only ${w.when(packed, k)}, with ${w.packers(n + 1)} ${w.when(more, k)}.`,
  packingTail: (w, picked, packed, n, k) => `Packing runs on after picking (picking ends ${w.when(picked, k)}, packing ${w.when(packed, k)} with ${w.packers(n)}), but one more packer helps no more than one more picker.`,
  // tables: a room's packing tables (the most packers tried there); said: the room's line says them already.
  packingUntested: (w, picked, packed, n, k, tables, said) => `Packing runs on after picking (picking ends ${w.when(picked, k)}, packing ${w.when(packed, k)} with ${w.packers(n)})${said ? "" : tables ? `; this room has space for ${tables} packing table${tables === 1 ? "" : "s"}` : "; 8 packers is the most this model has"}.`,
  // The people search in a room stopped at the crew it has room for (floorPlan.js roomHolds; people.js roomCut).
  roomHolds: (w, k, n) => `This room has space for ${k} packing table${k === 1 ? "" : "s"} and ${w.pickers(n)}, so larger crews were not tried.`,
  roomTables: (w, k) => `This room has space for ${k} packing table${k === 1 ? "" : "s"}, so more packers were not tried.`,
  mostPickers: (w, hi) => `More pickers would still help: ${w.pickers(hi)} is the most ${hi < 8 ? "in the range you gave" : "this model can simulate"}.`,
  lastHelped: (w, n, saved) => `The ${w.ordinal(n)} picker still brings the finish ${saved} earlier.`,
  noRoom: (w, n, range) => `${w.pickers(n)} is the most ${range ? "in the range you gave" : "this model can simulate"}, so there is no larger crew to fall back on.`,
  nextHelps: (w, n, saved) => `${/^[aeiou]/.test(w.ordinal(n)) ? "An" : "A"} ${w.ordinal(n)} picker would still bring it ${saved} earlier, if you want room to spare.`,
  beyondPacking: (w, n, picked, packed, k) => `Beyond that, packing absorbs the gain: with ${w.pickers(n)} picking would end ${w.when(picked, k)}, but the last order would still be packed ${w.when(packed, k)}. More packers, not pickers, would move it.`,
  beyondAisles: (w, from, to) => `Beyond that, pickers wait for each other in the aisles: ${from} % of their time, ${to} % with one more.`,
  beyondWork: (w, n, pct) => `Beyond that, one more picker finds little work: with ${w.pickers(n)} the least busy one picks ${pct} % of the average, because the orders do not split into more trips at once.`,
  narrow: (pct) => `${pct === null ? "This is" : `Pickers wait ${pct} % of their time in the aisles here, which is`} the worst case for narrow aisles where nobody can pass: in aisles wide enough to pass they hold each other up less, so more pickers are worth more than shown.`,
  beyondUnclear: () => "Beyond that, one more picker saves little, and the simulation shows no single cause: packing, waiting in aisles and the share of work stay about the same.",
  noneMeetsAll: (w, hi, deadline, k) => `No crew of up to ${w.pickers(hi)} has every order packed ${w.by(deadline, k)} on every try.`,
  dateOnly: (col) => `The column "${col}" has dates without times: all orders of the day are there at the start and go to pickers as they become free.`,
  scout: "1 (finding the way)",

  // table
  head: ["Pickers", "Packers", "Last pick", "Last order packed", "Hours paid", "Range over tries", "Saved by the last picker", "Waiting in aisles", "Tries"],
  headClimb: ["Pickers", "Packers", "Last pick", "Last order packed", "Hours paid", "Range over tries", "Saved by the last person", "Waiting in aisles", "Tries"],
  none: "–",
  tries: (row) => row.tried === 1 && !row.complete && !row.stuck && !row.failed && !row.unfinished ? EN.scout : `${row.tried - row.stuck - row.failed - row.unfinished} ok` + (row.stuck ? `, ${row.stuck} stuck` : "") + (row.failed ? `, ${row.failed} failed` : "") + (row.unfinished ? `, ${row.unfinished} not finished` : ""),
  tableNote: (clock) => `Times are ${clock ? "clock times" : "counted from the start of picking"}, the mean over tries. A crew with 1 try was only used to find the way; time saved is shown between crews tried on every try. "Finished" means the last order is packed, ready to ship: an order picked but still waiting at packing is not done for your customer. Hours paid: pickers and packers together, times the time from the start to the last order packed.`,

  // runs that went wrong
  problem: (w, p) => `${w.pickers(p.pickers)}, ${w.packers(p.packers)}, try ${p.seed}: ` + (p.status === "error" ? `the simulation failed (${p.error})` : p.status === "stuck" ? "pickers got stuck in the aisles; this try counts as a failure, not as a time" : p.unpacked ? `${p.unpacked} order${p.unpacked === 1 ? "" : "s"} of the file never packed (${p.unpackedWhy.map((k) => EN.unpackedWhy[k] ?? k).join(", ")}); this try counts as not finished` : "not finished when the run ended"),
  unpackedWhy: { held: "held as an exception at packing", nothing: "every line short", packing: "not packed when the run ended", picking: "not picked when the run ended", "not-released": "never released", other: "in a state the count does not know" },
  allPacked: "Every order of the file is packed on every try; the finish is the last one.",
  someUnpacked: (u) => `${u.min === u.max ? u.min : `${u.min} to ${u.max}`} order${u.max === 1 ? "" : "s"} of the file ${u.max === 1 ? "is" : "are"} never packed on ${u.min === u.max ? "each try" : "a try"}: every line short. The finish leaves them out.`,
  problemsHead: "Runs that went wrong (kept, not averaged away):",

  // assumptions
  assumedHead: "Assumed:",
  layout: "The warehouse is not yours: it is the footwear warehouse of a public dataset (three corridors, 1.47 m aisles, packing in the middle). Read the differences between crew sizes, not the exact times. Give your own room with --room (aisles, length, shelves; docs/your-warehouse.md).",
  layoutPage: "The warehouse is not yours: it is the footwear warehouse of a public dataset (three corridors, 1.47 m aisles, packing in the middle). Read the differences between crew sizes, not the exact times. Draw your own under \"Your warehouse\".", // the page's form (answerWords.js page)
  encoding: (name) => name === "UTF-16" ? "The file is UTF-16 text, as its first bytes say; it was read as such." : `The file is not UTF-8; it was read as ${name}, the encoding that gives known column names.`,
  units: (sec, given) => `A row is one visit to its shelf: walking there, searching, scanning and confirming count once, and each further unit of the row adds ${sec} s (${given ? "your setting" : "measured on a real pick log for loose pieces; whole cases or bulky goods take longer, about 4.3 s"}).`,
  timesFrom: (col, first) => `Orders count from their time in the column "${col}"; an order can be picked once it has arrived and a picker is free. The first pick trip goes out at ${first}.`,
  startClamp: (start, n) => `Pickers start at ${start}; ${n} order rows placed earlier are waiting for them then.`,
  noStart: (first) => `Pickers start with the first pick trip, at ${first}, as no other start was said.`,
  noTimes: (start) => `The file has no order times: all orders are there at the start${start ? ` (${start})` : ""} and go to pickers as they become free.`,
  waves: (lines, min, perBox = 1) => `A pick trip ends when ${lines} units or ${min} min of orders have come in, or when the trolley is full (${Math.floor(27 * perBox)} pieces in 27 shoe-box places, 8 orders), whichever is first: a picker does not wait for a full trolley, and a larger order goes out over several trips.`,
  space: (given, perBox) => given === null ? "Each item takes the space of a shoe box on the trolley (33 x 20 x 12 cm), as nothing else was said. If yours are smaller and several fit in a shoe box, a trip takes more of them, and fewer people are needed."
    : given === 0.5 ? "Each item takes two shoe-box places on the trolley (33 x 20 x 12 cm each), as you said; a parcel or carton holds half as many."
    : given === 1 ? "Each item takes the space of a shoe box on the trolley (33 x 20 x 12 cm), as you said."
    : `${perBox} items fit where one shoe box (33 x 20 x 12 cm) goes on the trolley, as you said; a parcel or carton holds ${perBox} times as many too.`,
  mapping: "Your SKUs are not in this warehouse, so each stands where a warehouse SKU of the same popularity stands (by-demand). The answer is about the size and shape of your orders, not about where your products are.",
  stock: "Stock: every product you ordered is on its pick shelf in the ordered quantity from the start. Nothing runs out, nothing is refilled or received, and no reach truck drives.",
  staff: (n, minutes, hours) => `${n} packers, there from the start to the end. Pickers rest ${minutes} min about every ${hours} hours, in a quiet moment when there is one. Packers work without breaks.`,
  staffFound: (n, little, minutes, hours) => `Packers: the fewest found that keep up, ${n} here: with the most pickers, and again with the pickers of the answer, one packer fewer would finish ${little} or more later (or miss the deadline). Everyone is there from the start to the end. Pickers rest ${minutes} min about every ${hours} hours, in a quiet moment when there is one. Packers work without breaks.`,
  staffClimb: (from, little, minutes, hours) => `Packers are counted with the pickers: from ${from}, one person more at a time, a packer when packing ran on after the last pick and a picker otherwise (when one of either saves little, one more of both), until one more saves less than ${little}. Everyone is there from the start to the end. Pickers rest ${minutes} min about every ${hours} hours, in a quiet moment when there is one. Packers work without breaks.`,
  stations: "With 2 or more packers, half pack web orders (up to 3 lines, a parcel) and half store orders (a carton); one with nothing to do helps the other side when 4 orders wait there. One packer packs both.",
  shortSeen: (pct) => `${pct} % of picks still found no stock (SKUs without a pick place); they count as done, so the finish is that much early.`,
  triesNote: (n) => `Each crew size is tried ${n} times with different luck (walking pace, interruptions); a deadline holds only if it holds on every try.`,
  day: (used, by, list) => `The file has orders on ${list.length} days (${list.length > 8 ? `${list[0].day} to ${list.at(-1).day}` : list.map((d) => `${d.day}: ${d.lines} units`).join(", ")}); this answer is for ${used}, ` + ({
    busiest: "the busiest; any other day can be asked for", normal: "a normal day, the middle one by units; any other day can be asked for",
    largest: "the busiest day this tool can simulate (a busier one has more than it takes); any other day can be asked for" }[by] ?? "the day you chose") + ".",
  // The options a sentence of the answer is about, for the command line's last line (the page has its own fields): [{ option, example }].
  also: (list) => `You can also say: ${list.map((o) => `--${o.option} ${o.example} (${EN_ALSO[o.option]})`).join(", ")}.`,
  ruleLittle: (little, given) => given ? `"Saves little" means one more picker or packer brings the finish less than ${little} earlier (your setting).` : `"Saves little" means one more picker or packer brings the finish less than ${little} earlier.`,
  stoppedEarly: "Crew sizes that clearly could not be the answer were not simulated.",
};
const LANGS = { en: EN, ko: require("./crewWords.ko") };
const words = (lang = "en") => ({ ...EN, ...(LANGS[lang] || {}) });

/** decision from crew.decide; ctx: what the tool knows about the file and the question. Returns { answer, limit, table, assumptions, problems }. */
function render(decision, ctx, lang = "en") {
  const w = words(lang), k = ctx.origin !== null, at = (min) => (k ? w.clock(ctx.origin + min) : w.duration(min));
  const range = (s) => (s && s.max - s.min >= 1 ? w.range(at(s.min), at(s.max), ctx.seeds) : "");
  const row = (n) => decision.rows.find((r) => r.pickers === n), deadline = ctx.deadline === null ? null : at(ctx.deadline);
  // The answer's crew: in the picker rows, or (fewer packers found at its pickers) among the others.
  const chart = decision.chartPackers ?? ctx.packers, packers = decision.packers ?? chart, pk = decision.packersFound ? packers : null;
  const climb = decision.mode === "climb" ? decision.climb : null, all = [...decision.rows, ...(decision.others || [])];
  const crewRow = (p, k) => (decision.mode === "climb" ? all.find((r) => r.pickers === p && r.packers === k) : k === chart ? row(p) : (decision.others || []).find((r) => r.pickers === p && r.packers === k));
  const answer = [], limit = [], n = decision.shown, c = n === null ? null : crewRow(n, packers), L = decision.limit;
  if (decision.mode === "untrusted") answer.push(w.untrusted(w, decision.shortPct));
  // Orders that keep coming in to the end of the 24 h simulated (the hours are capped because of them): the arrivals are why, and start and cutoff are the cure.
  else if (decision.mode === "unfinished") answer.push(ctx.hours >= 24 && ctx.lastArrival / 60 > ctx.hours - 8 ? w.unfinishedArrivals(w, ctx.hi, ctx.hours, at(ctx.lastArrival), w.duration(ctx.lastArrival), at(0)) : w.unfinished(w, ctx.hi, ctx.hours));
  else if (!(climb && c) && (!c || !c.ok)) answer.push(w.nothing());
  else if (climb) { // a day that climbs: the crews named and the question (crew.js climbOf); nothing is "enough"
    const pkOf = (r) => (decision.packersFound ? r.packers : null), last = climb.named.at(-1);
    answer.push(climb.fits ? w.climb(w, climb.named.map((r) => ({ n: r.pickers, pk: pkOf(r), t: at(r.packed.mean) })), k, climb.fewerOut, decision.closeCall)
      : w.climbNone(w, last.pickers, pkOf(last), at(last.packed.mean), k, w.minutes(decision.rule.little), climb.stop?.kind === "top", ctx.hi ?? 8, ctx.packersMax ?? 8, !!ctx.roomCut));
    if (n + packers <= 2) answer.push(w.bothJobs(w, n, packers));
  }
  else {
    if (decision.mode === "none") answer.push(ctx.deadlineImpossible ? w.impossible(w, deadline, at(ctx.lastArrival), k) : decision.top ? w.noneMeets(w, ctx.hi, deadline, at(decision.top.packed.mean), k, decision.top.packers) : w.noneMeetsAll(w, ctx.hi, deadline, k),
      w.earliest(w, n, at(c.packed.mean), range(c.packed), k, pk));
    else if (decision.mode === "deadline") {
      answer.push(w.meets(w, n, at(c.packed.max), c.packed.max - c.packed.min >= 1 ? at(c.packed.min) : null, deadline, k, pk));
      const fewer = decision.fewerAtOwn ?? row(n - 1); // at the answer's own packers when the chart has others (crew.js)
      if (fewer && fewer.tried) answer.push(fewer.late === fewer.tried && fewer.packed ? w.fewerMiss(w, n - 1, at(fewer.packed.mean), k) : w.fewerMissSome(w, n - 1, fewer.late, fewer.tried));
    } else if (L?.kind === "most-pickers" && n === 8) answer.push(w.atMost(w, n, at(c.packed.mean), range(c.packed), k, pk));
    else answer.push(w.enough(w, n, at(c.packed.mean), range(c.packed), k, pk));
    const more = decision.nextAtOwn ?? row(n + 1)?.savedByLast; // second: what one more would save, at the answer's packers when it was tried there
    if (decision.mode !== "none" && more && more.mean < decision.rule.little) answer.push(w.oneMoreLittle(w, n + 1, w.minutes(Math.max(0, more.mean)), w.minutes(decision.rule.little),
      more.notLittle?.length ? { count: more.notLittle.length, of: more.seeds, most: w.minutes(more.max) } : null));
    if (c.packed.mean > 600) answer.push(w.longDay(w.duration(c.packed.mean)));
    const up = decision.addsUp;
    if (up) answer.push(w.addsUp(w, up.pickers, pk, w.minutes(up.saving.mean), at(up.packed.mean), up.tries < ctx.seeds, k));
    const e = decision.earliest;
    if (e && !(up && up.pickers === e.pickers && packers === e.packers)) answer.push(w.earliestTried(w, e.pickers, pk === null ? null : e.packers, w.minutes(e.saving.mean), at(e.packed.mean), e.tries < ctx.seeds, k));
    const nb = decision.nearBelow;
    if (nb && decision.mode !== "deadline") answer.push(w.nearBelow(w, nb.pickers, w.minutes(nb.later.mean), w.minutes(nb.noise), nb.tries < ctx.seeds));
    const fp = decision.fewerPackers;
    if (fp) answer.push(w.fewerPackers(w, fp.packers, w.minutes(fp.later.mean), at(fp.packed.mean), fp.tries < ctx.seeds, k));
    const fw = decision.fewerPeople;
    if (fw) answer.push(w.fewerPeople(w, fw.pickers, fw.packers, fw.fewer, fw.later, fw.tries < ctx.seeds));
    const sd = decision.shortDay;
    if (sd && sd.packed) answer.push(w.shortDay(w, sd.pickers, sd.packers, w.by(at(sd.packed.mean), k), sd.tries < ctx.seeds));
    if (n + packers <= 2) answer.push(w.bothJobs(w, n, packers));
    if (L?.kind === "packing-taken") limit.push(w.packingTaken(w, at(L.picked.mean), at(L.packed.mean), L.morePackers.packers - 1, at(L.morePackers.packed.mean), k, L.answerPackers));
    else if (L?.kind === "packing") limit.push(w.packing(w, at(L.picked.mean), at(L.packed.mean), L.morePackers.packers - 1, at(L.morePackers.packed.mean), k));
    else if (L?.kind === "arrivals" && L.lastGroup) limit.push(w.lastOrders(w, L.lastGroup, at, k), L.topGroup ? w.lastOrdersMore(w, L.lastGroup, L.topGroup, at, k) : w.lastOrdersSame(w, L.top.pickers, L.topSaves?.mean, pk === null ? null : chart, L.topSaves?.seeds === 1 && ctx.seeds > 1));
    else if (L?.kind === "arrivals") limit.push(w.arrivals(w, at(L.lastArrival), w.minutes(L.afterLast.mean), L.top.pickers, k, L.topSaves?.mean, pk === null ? null : chart, L.topSaves?.seeds === 1 && ctx.seeds > 1));
    else if (L?.kind === "most-pickers" && !(decision.mode === "knee" && n === 8)) { if (!ctx.roomCut) limit.push(w.mostPickers(w, L.hi)); } // in a room cut short the room's line says it
    else if (L?.kind === "pickers") {
      if (L.lastHelped) limit.push(w.lastHelped(w, n, w.minutes(L.lastHelped.mean)));
      if (L.beyond === null && L.nextSaves) limit.push(w.nextHelps(w, n + 1, w.minutes(L.nextSaves.mean)));
      if (L.beyond === "packing") limit.push(w.beyondPacking(w, L.up.pickers, at(L.up.picked.mean), at(L.up.packed.mean), k));
      if (L.beyond === "aisles") limit.push(w.beyondAisles(w, Math.round(L.here.waitPct.mean), Math.round(L.up.waitPct.mean)));
      if (L.beyond === "work") limit.push(w.beyondWork(w, L.up.pickers, Math.round(100 * L.up.leastWorkShare.mean)));
      if (L.beyond === "unclear") limit.push(w.beyondUnclear());
      if (n === ctx.hi && !L.up && !ctx.roomCut) limit.push(w.noRoom(w, n, ctx.hi < 8));
    }
    // The model check (docs/data/model-check.md) found meeting others costs 2 to 3 times what it does in a real warehouse.
    // Not when packing or the last arrivals set the finish: there more pickers change nothing, crowded or not.
    if (L?.beyond === "aisles" || ((c.waitPct?.mean ?? 0) >= 10 && !["packing", "arrivals"].includes(L?.kind) && L?.beyond !== "packing")) limit.push(w.narrow(L?.beyond === "aisles" ? null : Math.round(c.waitPct?.mean ?? 0))); // after the aisle sentence its share is said
    const tail = L?.packingTail;
    // Found packers: one fewer and one more were tried already, and the answer says what one fewer does.
    if (tail && L.beyond !== "packing" && !decision.packersFound) limit.push((tail.morePackers ? w.packingTail : w.packingUntested)(w, at(tail.picked.mean), at(tail.packed.mean), ctx.packers, k, ctx.roomTables, Boolean(ctx.roomCut)));
  }
  // The answer first: the crew with the times assumed inside it; then which day this is and why, then the day of work.
  if (c && c.ok && k && answer.length && ctx.workday && (ctx.workday.assumed.start || ctx.workday.assumed.cutoff) && !climb) answer[0] = w.ifDay(answer[0], ctx.workday);
  if (c && climb && k && ctx.workday && (ctx.workday.assumed.start || ctx.workday.assumed.cutoff)) answer[0] = answer[0].replace(/^([^.]*?)(\.)/, (m, a) => w.ifDay(a + ".", ctx.workday)); // inside the crews' sentence, before the question
  if (c && c.ok && !climb && decision.closeCall && answer.length) answer[0] = w.closeCall(w, answer[0], decision.closeCall);
  if (ctx.lead) { const lead = require("./crewDays").dayWords(lang).lead(ctx.lead); if (lead) answer.push(lead); }
  if (ctx.workday && w.workday(ctx.workday)) answer.push(w.workday(ctx.workday));
  const table = { columns: climb ? w.headClimb : w.head, note: w.tableNote(k), rows: [...decision.rows, ...(decision.others || [])].map((r) => [String(r.pickers), String(r.packers ?? chart), r.picked ? at(r.picked.mean) : w.none, r.packed ? at(r.packed.mean) : w.none, r.hoursPaid === null || r.hoursPaid === undefined ? w.none : w.hours(r.hoursPaid),
    r.packed && r.tried > 1 ? `${at(r.packed.min)} to ${at(r.packed.max)}` : w.none, r.savedOnAllTries ? w.minutes(Math.max(0, r.savedByLast.mean)) : w.none,
    r.waitPct ? `${Math.round(r.waitPct.mean)} %` : w.none, w.tries(r)]) };
  const short = Math.round(Math.max(0, ...decision.rows.map((r) => r.shortPct?.mean ?? 0)));
  // What the owner can change first (packers, then what question.js says about the file in the same order), then what the model fixes.
  const most = climb ? Math.max(...climb.named.map((r) => r.packers)) : packers;
  const assumptions = [climb && decision.packersFound ? w.staffClimb(w.crew(w, decision.rows[0].pickers, decision.rows[0].packers), w.minutes(decision.rule.little), BREAK_MIN, EVERY_H) : decision.packersFound ? w.staffFound(packers, w.minutes(decision.rule.little), BREAK_MIN, EVERY_H) : w.staff(ctx.packers, BREAK_MIN, EVERY_H), ...(typeof ctx.file === "function" ? ctx.file(w) : ctx.file ?? []), ...(most >= 2 ? [w.stations] : []), w.stock, w.layout, // ctx.file: what is said about the file, from question.js fileSentences() (a function of the language's words, or the sentences)
    ...(decision.unpacked ? [decision.unpacked.max ? w.someUnpacked(decision.unpacked) : w.allPacked] : []),
    ...(short >= 1 && decision.mode !== "untrusted" ? [w.shortSeen(short)] : []), w.triesNote(ctx.seeds), w.ruleLittle(w.minutes(decision.rule.little), decision.rule.given !== null), w.stoppedEarly];
  // The options the sentences are about (question.js also), and start and cutoff when the late arrivals are why nobody finishes.
  const also = [...(ctx.also ?? [])];
  if (decision.mode === "unfinished" && ctx.hours >= 24 && ctx.lastArrival / 60 > ctx.hours - 8) for (const [option, example] of [["start", "08:00"], ["cutoff", "15:00"]]) if (!also.some((o) => o.option === option)) also.push({ option, example });
  if (ctx.roomCut) limit.push(ctx.roomCut.pickersCut === false ? w.roomTables(w, ctx.roomCut.packers) : w.roomHolds(w, ctx.roomCut.packers, ctx.roomCut.pickers)); // once, whatever the answer was
  return { answer: answer.join(" "), limit: limit.join(" "), table, assumptions, problems: decision.problems.map((p) => w.problem(w, p)), also };
}

/** The whole answer as plain text for a terminal. */
function text(r, lang = "en") {
  const w = words(lang), widths = r.table.columns.map((h, i) => Math.max(h.length, ...r.table.rows.map((x) => x[i].length)));
  const line = (cells) => cells.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd();
  return [...(r.reading ? [r.reading, ""] : []), r.answer, ...(r.listRead ? ["", r.listRead] : []), ...(r.limit ? ["", r.limit] : []), "", line(r.table.columns), ...r.table.rows.map(line), r.table.note,
    ...(r.problems.length ? ["", w.problemsHead, ...r.problems.map((p) => "- " + p)] : []),
    "", w.assumedHead, ...r.assumptions.map((a) => "- " + a), ...(r.also?.length ? ["", w.also(r.also)] : []), ""].join("\n");
}
module.exports = { render, text, words, LANGS };
