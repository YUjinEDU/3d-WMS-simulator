"use strict";
// Every sentence of the rooms answer, from the data of lab/lib/rooms.js. English here; the Korean table (roomWords.ko.js)
// has the same keys (lab/test/test_rooms.js checks). Lengths are said in the unit the room was given in (m or ft).
const FT = 0.3048;
const num = (n) => Math.round(n).toLocaleString("en-US");
const EN = {
  len: (m, unit) => (unit === "ft" ? `${(m / FT).toFixed(m / FT >= 20 ? 0 : 1)} ft` : `${+m.toFixed(1)} m`),
  pct: (x) => { const a = Math.abs(100 * x); return `${a >= 1 ? a.toFixed(0) : a.toFixed(1)} %`; },
  minutes: (m) => { const a = Math.round(Math.abs(m)); return Math.abs(m) < 0.5 ? "under a minute" : a === 1 ? "1 minute" : `${a} minutes`; },
  num,
  count: (n, one, many) => `${n === 1 ? "one" : n} ${n === 1 ? one : many}`,
  cap: (s) => s.charAt(0).toUpperCase() + s.slice(1),

  // what changes
  change: {
    aisles: (w, c) => { const d = c.to - c.from; return d > 0 ? `${w.count(d, "aisle", "aisles")} more` : `${w.count(-d, "aisle", "aisles")} fewer`; },
    length: (w, c, unit) => `${c.withAisles ? "each" : "aisles"} ${w.len(Math.abs(c.to - c.from), unit)} ${c.to < c.from ? "shorter" : "longer"}`,
    width: (w, c, unit) => `aisles ${w.len(c.to, unit)} wide instead of ${w.len(c.from, unit)}`,
    shelves: (w, c) => { const d = c.to - c.from; return d < 0 ? `${w.count(-d, "shelf", "shelves")} less high` : `${w.count(d, "shelf", "shelves")} more`; },
    perShelf: (w, c) => `${c.to} products to a shelf instead of ${c.from}`,
    building: (w, c, unit) => (c.to[0] === null ? "no building given" : `a building of ${w.len(c.to[0], unit)} x ${w.len(c.to[1], unit)}`),
    products: (w, c) => ({ fronts: "best sellers moved to the front of every aisle", "beside-packing": "best sellers moved into the aisles beside packing", scattered: "products put in no order", "closed-up": "products closed up towards packing" }[c.to]),
  },
  rule: { "beside-packing": "best sellers in the aisles beside packing", fronts: "best sellers at the front of every aisle", scattered: "products in no order", unknown: "not known" },
  ruleShort: { "beside-packing": "beside packing", fronts: "at the aisle fronts", scattered: "scattered" },

  // the first line
  same: (w, C, onlyProducts) => `${C}: people walk about the same. Not worth moving ${onlyProducts ? "products" : "shelves"} for.`,
  notWorth: (w, C, groups, onlyProducts) => `${C}: not worth moving ${onlyProducts ? "products" : "shelves"} for on what this count can see. ${w.cap(groups.join("; "))}.`,
  less: (w, C, pct, min, noShelf) => `${C}: ${pct} less walking, ${w.about(min)} a day for everybody together${noShelf ? ", and no shelf moves" : ""}.`,
  more: (w, C, pct, min, why) => `${C}: ${pct} more walking, ${w.about(min)} a day more for everybody together.${why ? " " + why : ""}`,
  moreWidth: "Wider aisles are for passing each other, which this count does not see.",
  unclear: (w, C, lo, hi) => `${C}: cannot tell. With products in no order it turns on exactly where each one stands: over three maps of them, from ${lo} to ${hi}.`,
  signed: (w, x) => `${w.pct(x)} ${x < 0 ? "less" : "more"}`,
  depends: (w, C, groups) => `${C}: it depends on where your products stand. ${w.cap(groups.join("; "))}. Say where they stand to settle it.`,
  group: (w, rules, v, pct) => `${rules.map((r) => w.rule[r]).join(" or ")}: ${v === "same" ? "about the same" : v === "unclear" ? `${pct}, by where each one happens to stand` : `${pct} ${v}`}`,
  // Two numbers of the same sign as one size: "3 %", or "3 to 4 %" (the rules' means when they agree).
  pctRange: (w, a, b) => { const [x, y] = [Math.abs(a), Math.abs(b)].sort((p, q) => p - q); return w.pct(x) === w.pct(y) ? w.pct(y) : `${w.pct(x).replace(" %", "")} to ${w.pct(y)}`; },
  byWhere: "The range is over where your products may stand (products= in --now says it).",
  seedRange: (w, xs) => `from ${w.signed(w, Math.min(...xs))} to ${w.signed(w, Math.max(...xs))}`,
  about: (s) => (/^(under|up to)/.test(s) ? s : `about ${s}`), // "about 4 minutes", but "under a minute"
  minRange: (w, a, b) => { const [x, y] = [Math.round(Math.abs(a)), Math.round(Math.abs(b))].sort((p, q) => p - q); return x === y ? w.minutes(y) : x === 0 ? `up to ${w.minutes(y)}` : `${x} to ${w.minutes(y)}`; },

  // always near the answer
  counted: "This counts steps; it does not play the day. It was never checked against a real move.",
  oneDay: "Your file has one day, so the room is filled only with that day's products and walking comes out too short; give --products with how many different products you keep.",
  bestOneDay: "Best sellers cannot be told from one day without hindsight, so only products in no order are counted.",
  keptFewer: (w, kept, n) => `You keep ${num(kept)} products, but the file already has ${num(n)}: the count uses ${num(n)}.`,
  fits: (w, which, f, unit) => `The shelves fit ${which === "now" ? "now" : "after the change"}: ${w.len(f.leftM.across, unit)} left across and ${w.len(f.leftM.depth, unit)} in depth.`,
  turned: (w, f, unit) => `The shelves fit only with the aisles turned the other way in the building (${w.len(f.floor.widthM, unit)} x ${w.len(f.floor.depthM, unit)}).`,
  spare: (w, f) => (f.spare > 0 ? `After the change the room has places for ${num(f.places)} products, ${num(f.spare)} to spare.` : `After the change the room has exactly as many places as products (${num(f.places)}).`),
  parts: (w, p, r) => `${r ? `With ${w.rule[r]}, of` : "Of"} that, ${w.signed(w, p.places)} comes from the number of places in use and ${w.signed(w, p.shape)} from the shape.`,
  closeUp: (w, s) => `Without moving a shelf: with products in no order, closing them up towards packing (the far places left empty) would walk ${w.pct(s.mean)} less${w.pct(s.max) === w.pct(s.min) ? "" : ` (${w.pct(s.max).replace(" %", "")} to ${w.pct(s.min)} over the days)`}.`,
  passNo: (w, r, b) => `If only one person fits in an aisle (${w.rule[r]}): the busiest aisle alone is in use about ${Math.round(b.now.mean)} minutes a day now and ${Math.round(b.then.mean)} after the change, at 15.1 s a visit. However many people you add, the last order cannot be packed sooner than that after the start.`,
  // The last line of the terminal: what the visitor can also say, as people's "You can also say".
  also: (w, list) => `You can also say: ${list.map((o) => `${o.example} (${w.alsoWhat[o.option]})`).join(", ")}.`,
  alsoWhat: { where: "where your products stand: beside-packing, fronts or scattered", list: "your own list of where each product stands", pass: "two people cannot pass each other in your aisles: the busiest aisle then sets a limit", start: "when work starts", cutoff: "when the day's orders close" },

  // the table
  head: ["Products stand", "Walking now, min a day", "After", "Difference", "Over the days", "Days over 2 %", "Busiest aisle's share now / after"],
  row: (w, r, n) => [w.cap(w.rule[r.rule]) + (r.seeds ? ` (${r.seeds.length} maps)` : ""), Math.round(r.nowMinutes.mean).toString(), Math.round(r.nowMinutes.mean + r.minutes.mean).toString(),
    `${w.signed(w, r.pct.mean)} (${w.minutes(r.minutes.mean)})`, (w.signed(w, r.pct.min) === w.signed(w, r.pct.max) ? w.signed(w, r.pct.min) : `${w.signed(w, r.pct.min)} to ${w.signed(w, r.pct.max)}`), `${r.daysOver} of ${n}`, `${(100 * r.busiest.nowShare).toFixed(0)} % / ${(100 * r.busiest.thenShare).toFixed(0)} %`],
  tableNote: (n) => `Walking is for all people together, at 1.2 m/s, ${n === 1 ? "on the file's one day" : `the mean over ${n} days`}; the difference is the room after the change against now.`,

  // assumptions
  assumedHead: "Assumed:",
  room: (w, f, unit) => `The room: ${f.aisles} aisles of ${w.len(f.length, unit)}, ${w.len(f.width, unit)} clear between the shelves, ${f.shelves} shelves one above the other with ${f.perShelf} products on each shelf of ${w.len(1.2, unit)}; one cross aisle at the back (${w.len(1.5, unit)}) and one at the front (${w.len(2.5, unit)}), packing in front of it, level with the middle aisle.`,
  note: {
    widthAssumed: (w, n, unit) => `The aisles are taken as ${w.len(n.m, unit)} clear (give width= to change it).`,
    perShelfAssumed: (w, n, unit) => `Each shelf of ${w.len(1.2, unit)} is taken to hold ${n.n} different products (give per-shelf= to change it).`,
    lengthBays: (w, n, unit) => `An aisle of ${w.len(n.m, unit)} is counted as ${n.bays} shelf bays of ${w.len(1.2, unit)}: ${w.len(n.as, unit)}.`,
  },
  products: (w, d) => `Every product of the file has a place: ${num(d.kept ?? d.products)} products${d.kept ? ` (you keep ${num(d.kept)}; the file has ${num(d.products)})` : ""}.`,
  days: (w, n, all) => (all === 1 ? "Days: the file's one day." : `Days: ${n} of the file's ${all}${n < all ? " (every day but the first and the last, evenly spaced)" : ""}; the answer is over them.`),
  rules: (w, rules) => `Where products stand: ${rules.map((r) => w.rule[r]).join("; ")}.${rules.some((r) => r !== "scattered") ? " Best sellers by the sales of the file's other days." : ""}${rules.includes("scattered") ? " Products in no order on three maps, each product keeping its place along the walk in the room after the change." : ""}`,
  tote: "People carry a tote of 4 shoe boxes and walk at 1.2 m/s; every trip starts and ends at packing; orders go into totes in time order.",
  notCounted: "Not counted: picking time, waiting for each other, the steps from the cross aisle to the packing table.",

  // no room given
  measure: (w, d) => `Give your room first: five numbers, measured on the floor. Your file has ${num(d.products)} different products${d.productsKept ? ` (you keep ${num(d.places)})` : ""}, so the room needs at least ${num(d.places)} places.`,
  drawing: [
    "      back wall",
    "  +---------------------------------+",
    "  | ##  ##  ##  ##  ##  ##  ##  ##  |   ## = a row of shelves, both sides used",
    "  | ##  ##  ##  ##  ##  ##  ##  ##  |   the gaps between them are the aisles",
    "  | ##  ##  ##  ##  ##  ##  ##  ##  |",
    "  +---------------------------------+",
    "          packing at the front",
  ],
  fiveNumbers: [
    "  aisles     how many aisles (4 to 12)",
    "  length     how long one aisle is, along the shelves (3.6 to 12 m, 12 to 39 ft)",
    "  width      how wide an aisle is, clear between the shelves (1.5 m if not given)",
    "  shelves    how many shelves one above the other (1 to 6)",
    "  per-shelf  how many different products stand on one shelf 1.2 m (4 ft) wide (6 if not given)",
  ],
  places: "Places = aisles x 2 sides x (length / 1.2 m) x shelves x per-shelf.",
  tryIt: (w, cmd, file) => `For example: ${cmd} rooms ${file} --now "aisles=8 length=12 shelves=3" --then "aisles=9 length=10.8"`,
  alone: (w, f, ex) => `Your room has places for ${num(f.places)} products and your file has ${num(f.products)}: ${num(f.spare)} to spare. Say what you would change with --then, for example --then "${ex}" or --then products=fronts.`,

  // refusals
  refusedHolds: (w, which, f, change, unit) => `The room ${which === "now" ? "as you gave it" : "after the change"} cannot hold your products: it has places for ${num(f.places)} and the file has ${num(f.products)}, ${num(-f.spare)} missing.${change ? ` The smallest change that holds them: ${w.fix(w, change, unit)}.` : " No single change of aisles, shelves or length holds them within what the count takes: change two at once."}`,
  refusedBuilding: (w, which, f, change, unit) => `The shelves ${which === "now" ? "as you gave them" : "after the change"} do not fit your building: they need ${w.len(f.floor.widthM, unit)} across and ${w.len(f.floor.depthM, unit)} in depth with packing, the building is ${w.len(f.building.widthM, unit)} x ${w.len(f.building.depthM, unit)}.${change ? ` The smallest change that fits: ${w.fix(w, change, unit)}.` : " No single change of aisles, length or width makes them fit and still hold your products: change two at once, or measure the building again."}`,
  fix: (w, c, unit) => ({ aisleLengthM: `aisles of ${w.len(c.to, unit)}`, aisleWidthM: `aisles ${w.len(c.to, unit)} wide`, levels: `${c.to} shelves one above the other`, aisles: `${c.to} aisles` }[c.key]) + ` (${num(c.places)} places)`,
  error: {
    notLength: (w, v) => `${v.key}=${v.value} is not a length: write metres (12 or 12m) or feet (40ft).`,
    notWhole: (w, v) => `${v.key}=${v.value} must be a whole number from ${v.lo} to ${v.hi}.`,
    outOfRange: (w, v) => `${v.key}=${v.value}: the count takes ${v.lo} to ${v.hi}.`,
    unknownKey: (w, v) => `"${v.key}" is not part of a room. A room is: aisles, length, width, shelves, per-shelf, building (width x depth), products.`,
    notPair: (w, v) => `"${v.token}" is not a pair like aisles=8; write the room as --now "aisles=8 length=12 shelves=3".`,
    notBuilding: (w, v) => `building=${v.value}: write width x depth, like building=30x20 or building=100x65ft.`,
    notUnit: (w, v) => `unit=${v.value}: the unit is m or ft.`,
    notWhere: (w, v) => `products=${v.value}: where products stand now is beside-packing, fronts, scattered or unknown.`,
    notWhereThen: (w, v) => `products=${v.value}: after the change products can stand beside-packing, fronts, scattered or closed-up.`,
    missing: (w, v) => `the room needs ${v.missing.join(", ")} as well: for example --now "aisles=8 length=12 shelves=3".`,
    buildingHalf: () => "give the building's width and depth both (building=30x20), or neither.",
    lengthRange: (w, v) => `an aisle of ${w.len(v.m, v.unit)}: the count takes aisles of ${w.len(v.lo, v.unit)} to ${w.len(v.hi, v.unit)}.`,
    widthRange: (w, v) => `aisles ${w.len(v.m, v.unit)} wide: the count takes ${w.len(v.lo, v.unit)} to ${w.len(v.hi, v.unit)}.`,
    thenEmpty: () => "--then is empty: say what changes, like --then \"aisles=9 length=10.8\" or --then products=fronts.",
    sameRoom: () => "--then changes nothing in the room: say what changes, like --then \"aisles=9 length=10.8\".",
    bestNeedsDays: () => "best sellers cannot be told from a file of one day without hindsight: give a file of several days, or products=scattered.",
    pass: (w, v) => `--pass ${v.value}: say yes (two people can pass in an aisle) or no.`,
    notClock: (w, v) => `--${v.key} ${v.value}: give a clock time like 15:00 (24:00 for a cutoff at midnight).`,
  },
};

const LANGS = { en: EN, ko: require("./roomWords.ko") };
const words = (lang = "en") => { const ko = LANGS[lang] || {}; return { ...EN, ...ko, change: { ...EN.change, ...(ko.change || {}) }, rule: { ...EN.rule, ...(ko.rule || {}) }, ruleShort: { ...EN.ruleShort, ...(ko.ruleShort || {}) }, note: { ...EN.note, ...(ko.note || {}) }, error: { ...EN.error, ...(ko.error || {}) } }; };

/** A refusal (rooms.js RoomError) in words. */
const errorWords = (e, lang = "en") => { const w = words(lang), f = w.error[e.code]; return f ? f(w, e.values ?? {}) : e.message; };

/** The change as one phrase: "One aisle more, each 1.2 m shorter". */
function changeWords(w, changes, unit) {
  return w.cap(changes.map((c) => w.change[c.code](w, c, unit)).join(", "));
}

/** The first line from the rules' verdicts. */
function answerLine(w, d) {
  const C = changeWords(w, d.changes, d.unit), onlyProducts = d.changes.every((c) => c.code === "products"), noShelf = onlyProducts;
  const rs = d.rules, means = rs.map((r) => r.pct.mean), mins = rs.map((r) => r.minutes.mean);
  const lo = (x) => x.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a)), hi = (x) => x.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a));
  if (d.verdict === "same") return w.same(w, C, onlyProducts); // the number is in the table
  // A range in the first line is over the rules (where products may stand), not over the days: said so.
  const over = rs.length > 1 && w.pct(lo(means)) !== w.pct(hi(means)) ? " " + w.byWhere : "";
  if (d.verdict === "less") return w.less(w, C, w.pctRange(w, lo(means), hi(means)), w.minRange(w, lo(mins), hi(mins)), noShelf) + over;
  if (d.verdict === "more") return w.more(w, C, w.pctRange(w, lo(means), hi(means)), w.minRange(w, lo(mins), hi(mins)), d.changes.some((c) => c.code === "width" && c.to > c.from) ? w.moreWidth : "") + over;
  if (d.verdict === "unclear") { const s = rs[0].bySeed; return w.unclear(w, C, w.signed(w, Math.min(...s)), w.signed(w, Math.max(...s))); }
  const groups = new Map();
  for (const r of rs) { const k = r.verdict; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  // unclear: the range of the maps; otherwise of the means.
  const said = [...groups].map(([v, g]) => w.group(w, g.map((r) => r.rule), v, v === "unclear" ? w.seedRange(w, g.flatMap((r) => r.bySeed ?? [r.pct.mean])) : w.pctRange(w, lo(g.map((r) => r.pct.mean)), hi(g.map((r) => r.pct.mean)))));
  return d.verdict === "notWorth" ? w.notWorth(w, C, said, onlyProducts) : w.depends(w, C, said);
}

/**
 * The words of an answer: data from rooms.js compare() (or need() when no room was given). ctx: { cmd, file } for the
 * examples. -> { answer, limit, table: { head, rows, note }, assumptions }
 */
function render(d, ctx = {}, lang = "en") {
  const w = words(lang), unit = d.unit ?? "m";
  if (d.need) return { answer: w.measure(w, d.need), limit: [...w.drawing, "", ...w.fiveNumbers, "", w.places, w.tryIt(w, ctx.cmd ?? "node lab/cli.js", ctx.file ?? "orders.csv")], table: null, assumptions: [] };
  const limit = [w.counted], assumptions = [w.room(w, d.then?.form ?? d.now.form, unit)];
  // The day of work, in people's own sentence (crewWords.js), when it is not the calendar day (docs/design/workday.md).
  const wd = d.workday;
  if (wd && (wd.roundTheClock || wd.cutoff !== null)) {
    const said = require("./crewWords").words(lang).workday({ start: wd.start === null ? null : hhmm(wd.start), cutoff: wd.cutoff === null ? null : wd.cutoff === 1440 ? "24:00" : hhmm(wd.cutoff),
      assumed: wd.assumed, roundTheClock: wd.roundTheClock, nightPct: wd.nightPct, carried: d.oneDay ? wd.late : 0, orders: d.oneDay ? d.days[0]?.orders ?? 0 : 0, oneDay: d.oneDay });
    if (said) (wd.assumed.start || wd.assumed.cutoff ? limit : assumptions).push(said);
  }
  for (const n of [...d.now.notes, ...(d.then?.notes ?? [])]) if (w.note[n.code]) assumptions.push(w.note[n.code](w, n, unit));
  assumptions.push(w.products(w, d));
  if (d.oneDay) limit.push(d.kept ? w.bestOneDay : `${w.oneDay} ${w.bestOneDay}`);
  if (d.productsKept && !d.kept) limit.push(w.keptFewer(w, d.productsKept, d.products));
  if (!d.then) {
    const f = d.now.fit;
    if (f.leftM) limit.push(w.fits(w, "now", f, unit));
    // The example change is one of this room: an aisle more (fewer at 12), each a shelf bay shorter (longer at 3.6 m).
    const v = d.now.form, bays = Math.round(v.length / 1.2), m = (bays > 3 ? bays - 1 : bays + 1) * 1.2;
    const ex = `aisles=${v.aisles < 12 ? v.aisles + 1 : v.aisles - 1} length=${unit === "ft" ? Math.round(m / FT) + "ft" : +m.toFixed(1)}`;
    return { answer: w.alone(w, f, ex), limit, table: null, assumptions };
  }
  const answer = answerLine(w, d), n = d.days.length;
  const f = d.then.fit;
  if (f.leftM) limit.push(f.fitsBuilding ? w.fits(w, "then", f, unit) : w.turned(w, f, unit));
  limit.push(w.spare(w, f));
  const sc = d.rules.find((r) => r.rule === "scattered");
  if (d.then.fit.places !== d.now.fit.places) for (const r of d.rules) if (r.parts && r.verdict !== "same" && d.changes.some((c) => c.code !== "products")) { limit.push(w.parts(w, r.parts, d.rules.length > 1 ? r.rule : null)); break; } // the split of a change that is about nothing is noise
  if (sc?.closeUp && !d.changes.some((c) => c.code === "products")) limit.push(w.closeUp(w, sc.closeUp));
  if (d.pass === false) for (const r of d.rules) limit.push(w.passNo(w, r.rule, r.busiest));
  assumptions.push(w.days(w, n, d.allDays ?? n), w.rules(w, d.rules.map((r) => r.rule)), w.tote, w.notCounted);
  return { answer, limit, table: { head: w.head, rows: d.rules.map((r) => w.row(w, r, n)), note: w.tableNote(n) }, assumptions, also: alsoOf(d) };
}

/** What the visitor can also say, as data ({ option, example }); the terminal prints it last, the page has its own fields. */
function alsoOf(d) {
  const out = [];
  if (d.rules.length > 1) out.push({ option: "where", example: "products=fronts in --now" });
  if (d.pass === null) out.push({ option: "pass", example: "--pass no" });
  if (d.workday?.assumed.start) out.push({ option: "start", example: "--start 08:00" });
  if (d.workday?.assumed.cutoff) out.push({ option: "cutoff", example: "--cutoff 15:00" });
  return out;
}
const hhmm = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** The answer as text: the first line, the limits, the table, the assumptions. */
function text(r, lang = "en") {
  const w = words(lang), out = [r.answer, "", ...r.limit];
  if (r.table) {
    const cells = [r.table.head, ...r.table.rows], width = r.table.head.map((_, i) => Math.max(...cells.map((row) => String(row[i]).length)));
    out.push("", ...cells.map((row) => row.map((c, i) => String(c).padEnd(width[i])).join("  ").trimEnd()), r.table.note);
  }
  if (r.assumptions.length) out.push("", w.assumedHead, ...r.assumptions.map((a) => `- ${a}`));
  if (r.also?.length) out.push("", w.also(w, r.also));
  return out.join("\n") + "\n";
}

EN.lessWord = "less"; EN.moreWord = "more";
module.exports = { render, text, words, errorWords, changeWords, EN };
