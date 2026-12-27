"use strict";
// Every sentence of the rooms answer, from the data of lab/lib/rooms.js. English here; the Korean table (roomWords.ko.js)
// has the same keys (lab/test/test_rooms.js checks). Lengths are said in the unit the room was given in (m or ft).
const FT = 0.3048;
const rc = require("./roomCount"); // LIMITS: the form's range, written once
const num = (n) => Math.round(n).toLocaleString("en-US");
const ord = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const paceOn = (v) => (v.day ? ` on ${v.day}, the day your pace is counted on` : ""); // a file of several days: the first day answered (question.js paceDay)
const part = (v) => (/^\d+$/.test(String(v)) ? String(Number(v)) : String(v)); // "03" is bay 3; letters as written
const EN = {
  len: (m, unit) => (unit === "ft" ? `${(m / FT).toFixed(m / FT >= 20 ? 0 : 1)} ft` : `${+m.toFixed(1)} m`),
  pct: (x) => { const a = Math.abs(100 * x); return `${a >= 1 ? a.toFixed(0) : a.toFixed(1)} %`; },
  minutes: (m) => { const a = Math.round(Math.abs(m)); return Math.abs(m) < 0.5 ? "under a minute" : a === 1 ? "1 minute" : `${a} minutes`; },
  num,
  count: (n, one, many) => `${n === 1 ? "one" : n} ${n === 1 ? one : many}`,
  nOf: (n, one, many) => `${num(n)} ${n === 1 ? one : many}`, // a number as figures, the noun by it
  cap: (s) => s.charAt(0).toUpperCase() + s.slice(1),

  // what changes
  change: {
    aisles: (w, c) => { const d = c.to - c.from; return d > 0 ? `${w.count(d, "aisle", "aisles")} more` : `${w.count(-d, "aisle", "aisles")} fewer`; },
    length: (w, c, unit) => `${c.withAisles ? "each" : "aisles"} ${w.len(Math.abs(c.to - c.from), unit)} ${c.to < c.from ? "shorter" : "longer"}`,
    width: (w, c, unit) => `aisles ${w.len(c.to, unit)} wide instead of ${w.len(c.from, unit)}`,
    shelves: (w, c) => { const d = c.to - c.from; return d < 0 ? `${w.count(-d, "shelf", "shelves")} less high` : `${w.count(d, "shelf", "shelves")} more`; },
    perShelf: (w, c) => `${w.nOf(c.to, "product", "products")} to a shelf instead of ${c.from}`,
    building: (w, c, unit) => (c.to[0] === null ? "no building given" : `a building of ${w.len(c.to[0], unit)} x ${w.len(c.to[1], unit)}`),
    packing: (w, c) => `the packing table ${w.at[c.to]} of the front wall instead of ${w.at[c.from]}${c.kept ? ", the products staying on their shelves" : ""}`,
    products: (w, c) => ({ fronts: "best sellers moved to the front of every aisle", "beside-packing": "best sellers moved into the aisles beside packing", scattered: "products put in no order", "closed-up": "products closed up towards packing" }[c.to]),
  },
  rule: { "beside-packing": "best sellers in the aisles beside packing", fronts: "best sellers at the front of every aisle", scattered: "products in no order", unknown: "not known", given: "your products where they stand today" },
  ruleShort: { "beside-packing": "beside packing", fronts: "at the aisle fronts", scattered: "scattered", given: "where they stand" },
  // The shop's own list (--where): one rule, said in the first line.
  withList: (w, C, onlyProducts) => (onlyProducts ? `${C}, from where your products stand today` : `${C}, with your products where they stand today`),
  numbering: (w, C, groups) => `${C}: it turns on how the bays of your list are numbered. ${w.cap(groups.join("; "))}. Say which to settle it.`,
  wayGroup: (w, way, v, pct) => `${w.wayName(w, way)}: ${v === "same" ? "about the same" : v === "unclear" ? "cannot tell" : `${pct} ${v}`}`,
  wayName: (w, way) => [way.bay1 === undefined ? "" : way.bay1 === "packing" ? "bay 1 at packing" : "bay 1 at the back", way.sides === undefined ? "" : way.sides === "odd-even" ? "odd and even bays facing each other" : "each side numbered on its own", way.several === "farthest" ? "each product picked from its farthest place" : ""].filter(Boolean).join(", "),
  listPlaced: (w, x) => `Your list gives a place to ${num(x.placed)} of the ${w.nOf(x.placed + x.unplaced, "product", "products")} ordered${x.unplaced ? `; the other ${num(x.unplaced)} have none and stand on the free shelves in no order` : ""}.`,
  listNotFollowing: (w, x) => `${num(x.notFollowing)} ${x.notFollowing === 1 ? "code does" : "codes do"} not look like the others (${x.notFollowingFirst.map((c) => `"${c}"`).join(", ")}${x.notFollowing > 3 ? ", ..." : ""}); ${x.notFollowing === 1 ? "its products count" : "their products count"} as without a place.`,
  listSeveral: (w, n) => `${num(n)} ${n === 1 ? "product stands" : "products stand"} in more than one place; each is taken as picked from the one nearest packing.`,
  listMoved: (w, n, per) => `${num(n)} ${n === 1 ? "product does" : "products do"} not fit on ${n === 1 ? "its" : "their"} shelf in the count's room (${per} different products to a shelf) and ${n === 1 ? "stands" : "stand"} on the nearest free one.`,
  listWays: (w, x, lo, hi) => `Your list does not say which end of an aisle is bay 1, nor whether odd and even bays face each other across it. Counted each way, the answer stays the same (${w.signed(w, lo) === w.signed(w, hi) ? w.signed(w, lo) : `${w.signed(w, lo)} to ${w.signed(w, hi)}`}); taken: bay 1 at packing, odd and even facing each other.`,
  listWay: (w, way) => `Your bays as you said: ${w.wayName(w, way)}.`,
  // people --room --where: the way taken when the list does not say it, and how far the other ways move this day's walking.
  listWaysWalk: (w, x) => `Your list does not say which end of an aisle is bay 1, nor whether odd and even bays face each other across it; taken: ${w.wayName(w, x.way)}. Read the other ways, the walking of this day is ${x.ways.matters ? `${w.signed(w, x.ways.lo)} to ${w.signed(w, x.ways.hi)}: say how your bays run` : "about the same"}.`,
  // One of the visitor's own codes as it was read (roomWhere.js w.read), and where that puts it in the room (in: question.js
  // whereData): the sentence under the answer, because a list read wrongly gives a confident wrong room.
  listRead: (w, r) => `"${r.code}" was read as aisle ${part(r.aisle)}, bay ${part(r.bay)}, ${r.shelf === null ? "no shelf" : `shelf ${part(r.shelf)}`}${r.in ? `: in the room ${[
    ...(r.in.aisles > 1 ? [`the ${ord(r.in.aisle)} of ${num(r.in.aisles)} aisles from the left`] : []), `the ${ord(r.in.fromPacking)} bay from packing`, ...(r.in.shelves > 1 ? [`the ${ord(r.in.shelf)} of ${num(r.in.shelves)} shelves`] : [])].join(", ")}` : ""}.${r.in ? ` ${w.listReadCheck}` : ""}`,
  listReadCheck: "If your codes do not run so, this answer is for another room: say how they run with --parts and --numbering.",
  listLabels: (w, ex) => `Your codes name their own parts (like "${ex}") and are read by those names.`,
  listRoom: (w, r) => `Your list has ${w.count(r.aisles, "aisle", "aisles")} with up to ${w.count(r.bays.along, "bay", "bays")} and ${r.shelves} ${r.shelves === 1 ? "shelf" : "shelves"}. Measure two things: how long a bay is and how wide an aisle, and give them as --now "bay=1.2 width=1.5" (or length= for a whole aisle).`,
  listRoomSides: (w, r) => `If odd and even bays face each other across the aisle, that is ${w.count(r.bays.parity, "bay", "bays")} along each aisle, and bay= counts so; length= says it if not.`,
  listAsk: (w, a) => a.kind === "cut" ? `The parts of "${a.code}", a place of your list, cannot be seen: how many characters are the aisle, the bay along it and the shelf? My guess: ${a.best.cut ? a.best.cut.join(", ") : "?"}.`
    : `Your list's places look like "${a.code}". Which part is the aisle, which the bay along it and which the shelf? It is cut into ${a.parts.map((p, k) => `${k + 1} "${p}"`).join(", ")}.${a.best && a.best.aisle !== null ? ` My guess: aisle ${a.best.aisle + 1}, bay ${a.best.bay === null ? "none" : a.best.bay + 1}, shelf ${a.best.level === null ? "none" : a.best.level + 1}.` : ""}`,
  listAskHow: (w, t) => `Say so with --parts "${t}" (the parts counted from 1; none where there is none).`,
  // The list reader's own sentence (locations.js) names --column, the order file's: the list's columns are --where-column.
  listSays: (s) => String(s).replace(/--column "/g, '--where-column "'),

  // the first line
  same: (w, C, onlyProducts) => `${C}: people walk about the same. Not worth moving ${onlyProducts ? "products" : "shelves"} for.`,
  notWorth: (w, C, groups, onlyProducts) => `${C}: not worth moving ${onlyProducts ? "products" : "shelves"} for on what this count can see. ${w.cap(groups.join("; "))}.`,
  less: (w, C, pct, min, noShelf) => `${C}: ${pct} less walking, ${w.about(min)} a day for everybody together${noShelf ? ", and no shelf moves" : ""}.`,
  more: (w, C, pct, min, why) => `${C}: ${pct} more walking, ${w.about(min)} a day more for everybody together.${why ? " " + why : ""}`,
  moreWidth: "Wider aisles are for passing each other, which this count does not see.",
  unclear: (w, C, lo, hi) => `${C}: cannot tell. With products in no order it turns on exactly where each one stands: over three maps of them, from ${w.signed(w, lo)} to ${w.signed(w, hi)}.`,
  signed: (w, x) => `${w.pct(x)} ${x < 0 ? "less" : "more"}`,
  depends: (w, C, groups) => `${C}: it depends on where your products stand. ${w.cap(groups.join("; "))}. Say where they stand to settle it.`,
  group: (w, rules, v, pct) => `${rules.map((r) => w.rule[r]).join(" or ")}: ${v === "same" ? "about the same" : v === "unclear" ? `${pct}, by where each one happens to stand` : `${pct} ${v}`}`,
  // Two numbers of the same sign as one size: "3 %", or "3 to 4 %" (the rules' means when they agree).
  pctRange: (w, a, b) => { const [x, y] = [Math.abs(a), Math.abs(b)].sort((p, q) => p - q); return w.pct(x) === w.pct(y) ? w.pct(y) : `${w.pct(x).replace(" %", "")} to ${w.pct(y)}`; },
  byWhere: "The range is over where your products may stand.",
  seedRange: (w, xs) => `from ${w.signed(w, Math.min(...xs))} to ${w.signed(w, Math.max(...xs))}`,
  about: (s) => (/^(under|up to)/.test(s) ? s : `about ${s}`), // "about 4 minutes", but "under a minute"
  minRange: (w, a, b) => { const [x, y] = [Math.round(Math.abs(a)), Math.round(Math.abs(b))].sort((p, q) => p - q); return x === y ? w.minutes(y) : x === 0 ? `up to ${w.minutes(y)}` : `${x} to ${w.minutes(y)}`; },

  // always near the answer
  counted: "This counts steps; it does not play the day. It was never checked against a real move.",
  // docs/design/two-rooms.md "The first result": 18 pairs of rooms, 1 to 8 % of walking, finish within 1.1 min at the same crew.
  simulated: "On the days we simulated, a difference of this size changed neither the finish nor the number of people.",
  oneDay: "Your file has one day, so the room is filled only with that day's products and walking comes out too short; give --products with how many different products you keep.",
  bestOneDay: "Best sellers cannot be told from one day without hindsight, so only products in no order are counted.",
  keptFewer: (w, kept, n) => `You keep ${w.nOf(kept, "product", "products")}, but the file already has ${num(n)}: the count uses ${num(n)}.`,
  fits: (w, which, f, unit) => `The shelves fit ${which === "now" ? "now" : "after the change"}: ${w.len(f.leftM.across, unit)} left across and ${w.len(f.leftM.depth, unit)} in depth.`,
  turned: (w, f, unit) => `The shelves fit only with the aisles turned the other way in the building (${w.len(f.floor.widthM, unit)} x ${w.len(f.floor.depthM, unit)}).`,
  spare: (w, f) => (f.spare > 0 ? `After the change the room has places for ${w.nOf(f.places, "product", "products")}, ${num(f.spare)} to spare.` : `After the change the room has exactly as many places as products (${num(f.places)}).`),
  parts: (w, p, r) => `${r ? `With ${w.rule[r]}, of` : "Of"} that, ${w.signed(w, p.places)} comes from the number of places in use and ${w.signed(w, p.shape)} from the shape.`,
  // n: the products closed up (all kept, when known; else the file's); known: whether the visitor said how many they keep.
  closeUp: (w, s, rule, n, known) => `Without moving a shelf: ${rule === "given" ? "with your products where they stand" : "with products in no order"}, closing up ${n === 1 ? "the one product on the place" : `all ${num(n)} products on the ${num(n)} places`} nearest packing (the far ones left empty) would walk ${w.pct(s.mean)} less${w.pct(s.max) === w.pct(s.min) ? "" : ` (${w.pct(s.max).replace(" %", "")} to ${w.pct(s.min)} over the days)`}${known ? "" : w.closeUpGuess}.`,
  closeUpGuess: "; that is your file's products only: products you keep that nobody ordered take places too and leave less to close up (--products says how many you keep)",
  passNo: (w, r, b, s = 15.1, pace = null) => `If only one person fits in an aisle (${w.rule[r]}): the busiest aisle alone is in use about ${Math.round(b.now.mean)} minutes a day now and ${Math.round(b.then.mean)} after the change, at ${s.toFixed(1)} s a visit${pace === null ? "" : ` (your ${num(pace)} lines an hour)`}. However many people you add, the last order cannot be packed sooner than that after the start.`,
  // The last line of the terminal: what the visitor can also say, as people's "You can also say".
  also: (w, list) => `You can also say: ${list.map((o) => `${o.example}${o.in ? ` in ${o.in}` : ""} (${w.alsoWhat[o.option]})`).join(", ")}.`,
  alsoWhat: { carry: "how many shoe boxes one person carries on a trip", numbering: "which end of an aisle is bay 1, and whether odd and even bays face each other", parts: "which part of a place is the aisle, the bay and the shelf", where: "where your products stand: beside-packing, fronts or scattered", list: "your own list of where each product stands", pass: "two people cannot pass each other in your aisles: the busiest aisle then sets a limit", start: "when work starts", cutoff: "when the day's orders close" },

  // the table
  head: ["Products stand", "Walking now, min a day", "After", "Difference", "Over the days", "Days over 2 %", "Busiest aisle's share now / after"],
  row: (w, r, n) => [w.cap(w.rule[r.rule]) + (r.seeds ? ` (${r.seeds.length} maps)` : ""), Math.round(r.nowMinutes.mean).toString(), Math.round(r.nowMinutes.mean + r.minutes.mean).toString(),
    `${w.signed(w, r.pct.mean)} (${w.minutes(r.minutes.mean)})`, (w.signed(w, r.pct.min) === w.signed(w, r.pct.max) ? w.signed(w, r.pct.min) : `${w.signed(w, r.pct.min)} to ${w.signed(w, r.pct.max)}`), `${r.daysOver} of ${n}`, `${(100 * r.busiest.nowShare).toFixed(0)} % / ${(100 * r.busiest.thenShare).toFixed(0)} %`],
  tableNote: (n) => `Walking is for all people together, at 1.2 m/s, ${n === 1 ? "on the file's one day" : `the mean over ${n} days`}; the difference is the room after the change against now.`,

  // assumptions
  assumedHead: "Assumed:",
  at: { middle: "in the middle", left: "at the left end", right: "at the right end" }, // where the packing table stands on the front wall, seen from above with packing at the bottom
  level: (w, f) => (f.packing === "left" ? "at the left end, level with aisle 1" : f.packing === "right" ? `at the right end, level with aisle ${f.aisles}` : "level with the middle aisle"),
  // More than half of the trips go into one aisle: here people pass each other freely, in a narrow aisle they would wait.
  mostTrips: (w, aisle, share) => `Aisle ${aisle} is entered on ${Math.round(100 * share)} % of the trips. People pass each other freely here; where two cannot pass in an aisle they would wait for each other there, and the count does not show it.`,
  room: (w, f, unit) => `The room: ${w.count(f.aisles, "aisle", "aisles")} of ${w.len(f.length, unit)}, ${w.len(f.width, unit)} clear between the shelves, ${f.shelves} ${f.shelves === 1 ? "shelf" : "shelves one above the other"} with ${w.count(f.perShelf, "product", "products")} on each shelf of ${w.len(1.2, unit)}; one cross aisle at the back (${w.len(1.5, unit)}) and one at the front (${w.len(2.5, unit)}), packing in front of it, ${w.level(w, f)}.`,
  note: {
    widthAssumed: (w, n, unit) => `The aisles are taken as ${w.len(n.m, unit)} clear (give width= to change it).`,
    perShelfAssumed: (w, n, unit) => `Each shelf of ${w.len(1.2, unit)} is taken to hold ${n.n} different products (give per-shelf= to change it).`,
    listShelves: (w, n) => `Your list has ${n.list} ${n.list === 1 ? "shelf" : "shelves one above the other"} and the room ${n.room}; the count uses ${n.room}.`,
    bayLength: (w, n, unit) => `The aisles are ${w.count(n.bays, "bay", "bays")} of ${w.len(n.bay, unit)}: ${w.len(n.m, unit)}.`,
    lengthBays: (w, n, unit) => `An aisle of ${w.len(n.m, unit)} is counted as ${n.bays} shelf bays of ${w.len(1.2, unit)}: ${w.len(n.as, unit)}.`,
  },
  products: (w, d) => `Every product of the file has a place: ${w.nOf(d.kept ?? d.products, "product", "products")}${d.kept ? ` (you keep ${num(d.kept)}; the file has ${num(d.products)})` : ""}.`,
  days: (w, n, all) => (all === 1 ? "Days: the file's one day." : `Days: ${n} of the file's ${all}${n < all ? " (every day but the first and the last, evenly spaced)" : ""}; the answer is over them.`),
  rules: (w, rules, tableOnly = false) => `Where products stand: ${rules.map((r) => w.rule[r]).join("; ")}${rules.includes("given") ? ", from your list" : ""}.${rules.some((r) => r !== "scattered" && r !== "given") ? " Best sellers by the sales of the file's other days." : ""}${rules.includes("scattered") ? ` Products in no order on three maps, each product keeping ${tableOnly ? "its shelf when the table moves" : "its place along the walk in the room after the change"}.` : ""}`,
  tote: (w, n, given) => `${given ? `People carry ${num(n)} shoe ${n === 1 ? "box" : "boxes"} on a trip, as you said,` : `People carry a tote of ${n} shoe boxes (assumed),`} and walk at 1.2 m/s; every trip starts and ends at packing; orders go into totes in time order.`,
  cartOrders: (w, cap) => `A cart takes at most ${cap} orders at a time, each in its own box; a shop that picks many one-item orders in one go and sorts them at the table walks less than this.`, // when the orders closed a trip before the boxes did (also people --room)
  notCounted: "Counted with every trip: the steps at packing, from the waiting place to the table and back, the same in every room. Not counted: picking time, waiting for each other.",

  // no room given
  measure: (w, d) => `Give your room first: five numbers, measured on the floor. Your file has ${w.nOf(d.products, "different product", "different products")}${d.productsKept ? ` (you keep ${num(d.places)})` : ""}, so the room needs at least ${num(d.places)} places.`,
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
    `  aisles     how many aisles (${rc.LIMITS.aisles[0]} to ${rc.LIMITS.aisles[1]})`,
    `  length     how long one aisle is, along the shelves (${(rc.LIMITS.bays[0] * 1.2).toFixed(1)} to ${rc.LIMITS.bays[1] * 1.2} m, ${Math.ceil(rc.LIMITS.bays[0] * 1.2 / FT)} to ${Math.floor(rc.LIMITS.bays[1] * 1.2 / FT)} ft)`,
    "  width      how wide an aisle is, clear between the shelves (1.5 m if not given)",
    "  shelves    how many shelves one above the other (1 to 6)",
    "  per-shelf  how many different products stand on one shelf 1.2 m (4 ft) wide (6 if not given)",
  ],
  places: "Places = aisles x 2 sides x (length / 1.2 m) x shelves x per-shelf.",
  tryIt: (w, cmd, file) => `For example: ${cmd} rooms ${file} --now "aisles=8 length=12 shelves=3" --then "aisles=9 length=10.8"`,
  alone: (w, f, ex) => `Your room has places for ${w.nOf(f.places, "product", "products")} and your file has ${num(f.products)}: ${num(f.spare)} to spare. Say what you would change with --then, for example --then "${ex}" or --then products=fronts.`,

  // refusals
  refusedHolds: (w, which, f, change, unit) => `The room ${which === "now" ? "as you gave it" : "after the change"} cannot hold your products: it has places for ${num(f.places)} and the file has ${num(f.products)}, ${num(-f.spare)} missing.${change ? ` The smallest change that holds them: ${w.fix(w, change, unit)}.` : " No single change of aisles, shelves or length holds them within what the count takes: change two at once."}`,
  refusedBuilding: (w, which, f, change, unit) => `The shelves ${which === "now" ? "as you gave them" : "after the change"} do not fit your building: they need ${w.len(f.floor.widthM, unit)} across and ${w.len(f.floor.depthM, unit)} in depth with packing, the building is ${w.len(f.building.widthM, unit)} x ${w.len(f.building.depthM, unit)}.${change ? ` The smallest change that fits: ${w.fix(w, change, unit)}.` : " No single change of aisles, length or width makes them fit and still hold your products: change two at once, or measure the building again."}${f.floor.depthM > f.building.depthM ? " " + w.closedBack(w, f, unit) : ""}`,
  // Too deep: what a room closed at the back (a garage) would get from the nearest room the tool builds (two-rooms.md, "a garage").
  closedBack: (w, f, unit) => `The nearest room this tool builds has a walkway behind the shelves and is ${w.len(f.floor.depthM, unit)} deep for aisles of ${w.len(f.floor.depthM - rc.PILOT.backCross - rc.PILOT.frontCross - rc.PILOT.packDepth, unit)}. In a room closed at the back people walk 10 to 60 % more in the aisles than it counts.`,
  fix: (w, c, unit) => ({ aisleLengthM: `aisles of ${w.len(c.to, unit)}`, aisleWidthM: `aisles ${w.len(c.to, unit)} wide`, levels: `${c.to} ${c.to === 1 ? "shelf" : "shelves one above the other"}`, aisles: w.count(c.to, "aisle", "aisles") }[c.key]) + ` (${num(c.places)} places)`,
  error: {
    noAisle: () => "No part of your list's codes is the aisle, so its places cannot be put in aisles: say which part is the aisle with --parts.",
    aisleCount: (w, v) => `Your list has ${v.n} ${v.n === 1 ? "aisle" : "aisles"}; the count takes one block of ${v.lo} to ${v.hi} aisles, so it cannot put your list in a room.${v.n < v.lo ? " If that part of the code is not the aisle, say which is with --parts." : ""}`,
    crossAisle: (w, v) => `Your list's bays skip ${v.from} to ${v.to} in every aisle, between bays that are used: that looks like a cross aisle in the middle, and the count has one block without one. A list of what stands where cannot tell empty bays from a cross aisle: if those bays only stand empty, say so with --numbering gaps=empty.`,
    listAisles: (w, v) => `Your list has ${w.count(v.list, "aisle", "aisles")} and --now says ${v.room}: give the same number, or leave aisles out of --now.`,
    listFull: () => "The room cannot hold your list's products on its shelves: give more shelves or products on a shelf (per-shelf=).",
    listAsk: (w, v) => (v.ask ? `${w.listAsk(w, v.ask)} ${w.listAskHow(w, partsText(v.ask))}` : w.listAskHow(w, "aisle=1 bay=2 shelf=3")), // people --where: the question rooms asks, as a refusal
    listUnread: (w, v) => `Your list cannot be read yet: ${w.listSays(v.errors[0])}`,
    notParts: (w, v) => `--parts ${v.value}: write which part is which, like "aisle=1 bay=2 shelf=3" (the parts counted from 1; none where there is none).`,
    notNumbering: (w, v) => `--numbering ${v.value}: write bay1=packing or bay1=back, sides=odd-even or sides=along, and gaps=empty when bays that no aisle uses only stand empty.`,
    bayNeedsList: () => "bay= is the length of one bay, counted with the bays of your list: give --where as well, or length= for a whole aisle.",
    needsWhere: (w, v) => `--${v.key} is about your list of where products stand: give --where stock.csv as well.`,
    carryThen: (w, v) => `What people carry is the same before and after (${v.from} shoe boxes now, ${v.to} after): the count compares rooms. Give carry= in --now only.`,
    paceThen: (w, v) => `How fast people pick is the same before and after (${v.from === null ? "not said" : `${v.from} lines an hour`} now, ${v.to} after): it is your people's, not the room's. Give pace= in --now only.`,
    notNumber: (w, v) => `${v.key}=${v.value} must be a number from ${v.lo} to ${v.hi}.`,
    paceHigh: (w, v) => `${v.pace} order lines an hour cannot be picked in this room with ${v.carry} shoe ${v.carry === 1 ? "box" : "boxes"} on a trip: even at 3 s a pick, the walk and the start and end of each trip leave ${v.hi} at most${paceOn(v)}. More on one trip (carry=), or a shorter walk, would allow more.`,
    paceLow: (w, v) => `${v.pace} order lines an hour would leave more than two minutes for each product taken from a shelf: at two minutes a pick this room still gives ${v.lo}${paceOn(v)}. Count the lines of the hours of picking only, not of breaks or other work.`,
    lengthAndBay: () => "Give either length= (an aisle) or bay= (one bay), not both.",
    listFew: (w, v) => `Your list has a place for ${v.placed} of the ${w.nOf(v.ordered, "product", "products")} ordered (fewer than half): the products' names may be written another way in the list. Check the product column of both files.`,
    whereNeedsRoom: () => "--then needs --now as well; with --where, --now needs only the length and width of an aisle.",
    notLength: (w, v) => `${v.key}=${v.value} is not a length: write metres (12 or 12m) or feet (40ft).`,
    notWhole: (w, v) => `${v.key}=${v.value} must be a whole number from ${v.lo} to ${v.hi}.`,
    outOfRange: (w, v) => `${v.key}=${v.value}: the count takes ${v.lo} to ${v.hi}.`,
    carryRange: (w, v) => `carry=${v.value}: a trip here takes at most ${v.hi} shoe boxes. The simulated trip holds at most 27 boxes and 8 orders, and it closes when 24 units of orders have come in, so the count is held to what the simulation can carry. Give carry=${v.hi} for a cart that large or larger.`,
    unknownKey: (w, v) => `"${v.key}" is not part of a room. A room is: aisles, length, width, shelves, per-shelf, building (width x depth), products; with --where also bay (one bay's length).`,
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
    notPacking: (w, v) => `packing=${v.value}: the packing table stands on the front wall at the left end, in the middle or at the right end (packing=left, middle or right), as seen from above with packing at the bottom and aisle 1 on the left. A table on a side wall: take the nearer end of the front wall.`,
    packingAlone: () => "Move the packing table in one --then and change the shelves in another: with both at once the products would not stand on the same shelves.",
    bestNeedsDays: () => "best sellers cannot be told from a file of one day without hindsight: give a file of several days, or products=scattered.",
    pass: (w, v) => `--pass ${v.value}: say yes (two people can pass in an aisle) or no.`,
    notClock: (w, v) => `--${v.key} ${v.value}: give a clock time like 15:00 (24:00 for a cutoff at midnight).`,
  },
};

// The page's form (src/ask/room.js): the same sentences where they name no option of the command line (--now, then=,
// products=, --where ...): the form has fields for those. Chosen by render(d, { page: true }) and errorWords(e, lang, { page: true }).
const FIELD = { aisles: "the number of aisles", length: "the aisle length", width: "the aisle width", shelves: "the shelves", perShelf: "products on a shelf", carry: "what people carry",
  pace: "the order lines an hour", buildingWidth: "the building", buildingDepth: "the building", bayLength: "the bay length", "--now": "the room as it is now" };
const field = (k) => FIELD[k] ?? k;
EN.page = {
  oneDay: "Your file has one day, so the room is filled only with that day's products and walking comes out too short; say how many different products you keep.",
  closeUpGuess: "; that is your file's products only: products you keep that nobody ordered take places too and leave less to close up (say how many you keep)",
  alone: (w, f) => `Your room has places for ${w.nOf(f.places, "product", "products")} and your file has ${num(f.products)}: ${num(f.spare)} to spare. Choose a change to compare it with.`,
  tryIt: () => null,
  listRoom: (w, r) => `Your list has ${w.count(r.aisles, "aisle", "aisles")} with up to ${w.count(r.bays.along, "bay", "bays")} and ${r.shelves} ${r.shelves === 1 ? "shelf" : "shelves"}. Measure two things: how long a bay is and how wide an aisle.`,
  listRoomSides: (w, r) => `If odd and even bays face each other across the aisle, that is ${w.count(r.bays.parity, "bay", "bays")} along each aisle.`,
  listAskHow: () => "Say which part is which.",
  listReadCheck: "If your codes do not run so, this answer is for another room: say how they run.",
  // On the page nothing is typed: the question without its setting (the form asks it).
  listSays: (s) => String(s).replace(/ (?:Add|Name it with|say so with) --column .*?(?: to say so)?\.(?= |$)/g, "").replace(/--column "(\w+)=([^"]*)"/g, '"$2" as the $1'),
  note: {
    widthAssumed: (w, n, unit) => `The aisles are taken as ${w.len(n.m, unit)} clear (say their width to change it).`,
    perShelfAssumed: (w, n, unit) => `Each shelf of ${w.len(1.2, unit)} is taken to hold ${n.n} different products (say how many to change it).`,
  },
  error: {
    noAisle: () => "No part of your list's codes is the aisle, so its places cannot be put in aisles: say which part is the aisle.",
    aisleCount: (w, v) => `Your list has ${v.n} ${v.n === 1 ? "aisle" : "aisles"}; the count takes one block of ${v.lo} to ${v.hi} aisles, so it cannot put your list in a room.${v.n < v.lo ? " If that part of the code is not the aisle, say which is." : ""}`,
    crossAisle: (w, v) => `Your list's bays skip ${v.from} to ${v.to} in every aisle, between bays that are used: that looks like a cross aisle in the middle, and the count has one block without one. A list of what stands where cannot tell empty bays from a cross aisle: if those bays only stand empty, say so.`,
    listAisles: (w, v) => `Your list has ${w.count(v.list, "aisle", "aisles")} and the room ${v.room}: give the same number.`,
    listFull: () => "The room cannot hold your list's products on its shelves: give more shelves or more products on a shelf.",
    notParts: (w, v) => `"${v.value}": say which part is the aisle, which the bay along it and which the shelf.`,
    notNumbering: (w, v) => `"${v.value}": say which end of an aisle is bay 1, and whether odd and even bays face each other across it.`,
    bayNeedsList: () => "The length of one bay is counted with the bays of your list: give the list as well, or the length of a whole aisle.",
    needsWhere: () => "This is about your list of where products stand: give the list as well.",
    carryThen: (w, v) => `What people carry is the same before and after (${v.from} shoe boxes now, ${v.to} after): the count compares rooms.`,
    paceThen: (w, v) => `How fast people pick is the same before and after (${v.from === null ? "not said" : `${v.from} lines an hour`} now, ${v.to} after): it is your people's, not the room's.`,
    notNumber: (w, v) => `${w.cap(field(v.key))}, ${v.value}, must be a number from ${v.lo} to ${v.hi}.`,
    paceHigh: (w, v) => `${v.pace} order lines an hour cannot be picked in this room with ${v.carry} shoe ${v.carry === 1 ? "box" : "boxes"} on a trip: even at 3 s a pick, the walk and the start and end of each trip leave ${v.hi} at most${paceOn(v)}. Choose more under what people carry, or make the aisles shorter, and more is possible.`,
    paceLow: (w, v) => `${v.pace} order lines an hour would leave more than two minutes for each product taken from a shelf: at two minutes a pick this room still gives ${v.lo}${paceOn(v)}. Count the lines of the hours of picking only, not of breaks or other work.`,
    lengthAndBay: () => "Give either the length of an aisle or of one bay, not both.",
    whereNeedsRoom: () => "A change needs the room as it is now as well.",
    notLength: (w, v) => `${w.cap(field(v.key))}, ${v.value}, is not a length: write metres (12 or 12m) or feet (40ft).`,
    notWhole: (w, v) => `${w.cap(field(v.key))}, ${v.value}, must be a whole number from ${v.lo} to ${v.hi}.`,
    outOfRange: (w, v) => `${w.cap(field(v.key))}, ${v.value}: the count takes ${v.lo} to ${v.hi}.`,
    carryRange: (w, v) => `${v.value} shoe boxes on a trip: a trip here takes at most ${v.hi}. The simulated trip holds at most 27 boxes and 8 orders, and it closes when 24 units of orders have come in, so the count is held to what the simulation can carry; ${v.hi} stands for any cart that large or larger.`,
    unknownKey: (w, v) => `"${v.key}" is not part of a room.`,
    notPair: (w, v) => `"${v.token}" is not part of a room.`,
    notBuilding: (w, v) => `The building, ${v.value}: give its width and depth, like 30 x 20.`,
    notUnit: (w, v) => `The unit, ${v.value}: the unit is m or ft.`,
    notWhere: (w, v) => `"${v.value}": products stand beside packing, at the aisle fronts, in no order, or it is not known.`,
    notWhereThen: (w, v) => `"${v.value}": after the change products can stand beside packing, at the aisle fronts, in no order, or closed up towards packing.`,
    missing: (w, v) => `The room needs ${v.missing.map(field).join(", ")} as well.`,
    buildingHalf: () => "Give the building's width and depth both, or neither.",
    thenEmpty: () => "Say what changes.",
    sameRoom: () => "The change changes nothing in the room: say what changes.",
    notPacking: (w, v) => `"${v.value}": the packing table stands on the front wall at the left end, in the middle or at the right end, as seen from above with packing at the bottom and aisle 1 on the left. A table on a side wall: take the nearer end of the front wall.`,
    packingAlone: () => "Move the packing table and change the shelves one at a time: with both at once the products would not stand on the same shelves.",
    bestNeedsDays: () => "Best sellers cannot be told from a file of one day without hindsight: give a file of several days, or say that products stand in no order.",
    pass: (w, v) => `"${v.value}": say yes (two people can pass in an aisle) or no.`,
    notClock: (w, v) => `${v.key === "start" ? "The start" : "The cutoff"}, ${v.value}: give a clock time like 15:00 (24:00 for a cutoff at midnight).`,
  },
};

const LANGS = { en: EN, ko: require("./roomWords.ko") };
const words = (lang = "en", { page = false } = {}) => { const ko = LANGS[lang] || {}; const w = { ...EN, ...ko, change: { ...EN.change, ...(ko.change || {}) }, rule: { ...EN.rule, ...(ko.rule || {}) }, ruleShort: { ...EN.ruleShort, ...(ko.ruleShort || {}) }, note: { ...EN.note, ...(ko.note || {}) }, error: { ...EN.error, ...(ko.error || {}) } };
  if (!page) return w;
  const { note = {}, error = {}, ...top } = { ...EN.page, ...(ko.page || {}), note: { ...EN.page.note, ...(ko.page?.note || {}) }, error: { ...EN.page.error, ...(ko.page?.error || {}) } };
  return { ...w, ...top, note: { ...w.note, ...note }, error: { ...w.error, ...error } };
};

/** A refusal (rooms.js RoomError) in words. opts.page: the page's form (no option of the command line). */
const errorWords = (e, lang = "en", opts = {}) => { const w = words(lang, opts), f = w.error[e.code]; return f ? f(w, e.values ?? {}) : e.message; };

/** The change as one phrase: "One aisle more, each 1.2 m shorter". */
function changeWords(w, changes, unit) {
  return w.cap(changes.map((c) => w.change[c.code](w, c, unit)).join(", "));
}

/** The first line from the rules' verdicts. */
function answerLine(w, d) {
  const onlyProducts = d.changes.every((c) => c.code === "products"), C = d.where ? w.withList(w, changeWords(w, d.changes, d.unit), onlyProducts) : changeWords(w, d.changes, d.unit), noShelf = onlyProducts;
  const rs = d.rules, means = rs.map((r) => r.pct.mean), mins = rs.map((r) => r.minutes.mean);
  const lo = (x) => x.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a)), hi = (x) => x.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a));
  if (d.verdict === "same") return w.same(w, C, onlyProducts); // the number is in the table
  if (d.verdict === "numbering") {
    // The ways that differ from the one taken only in a point that changes the verdict, and the one taken.
    const x = d.where, base = x.ways[0], keys = Object.keys(x.matters).filter((k) => x.matters[k]);
    const point = (v, q) => v[q] ?? (q === "several" ? "nearest" : undefined), POINTS = ["bay1", "sides", "several"];
    const ways = x.ways.filter((v, i) => i === 0 || keys.some((k) => point(v, k) !== point(base, k) && POINTS.every((q) => q === k || point(v, q) === point(base, q))));
    // Named by the points that change the answer only.
    const named = (v) => Object.fromEntries(keys.map((k) => [k, point(v, k)]).filter(([k, p]) => k !== "several" || p === "farthest"));
    return w.numbering(w, C, ways.map((v) => w.wayGroup(w, named(v), v.verdict, w.pct(Math.abs(v.pct)))));
  }
  // A range in the first line is over the rules (where products may stand), not over the days: said so.
  const over = rs.length > 1 && w.pct(lo(means)) !== w.pct(hi(means)) ? " " + w.byWhere : "";
  if (d.verdict === "less") return w.less(w, C, w.pctRange(w, lo(means), hi(means)), w.minRange(w, lo(mins), hi(mins)), noShelf) + over;
  if (d.verdict === "more") return w.more(w, C, w.pctRange(w, lo(means), hi(means)), w.minRange(w, lo(mins), hi(mins)), d.changes.some((c) => c.code === "width" && c.to > c.from) ? w.moreWidth : "") + over;
  if (d.verdict === "unclear") { const s = rs[0].bySeed; return w.unclear(w, C, Math.min(...s), Math.max(...s)); }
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
  const w = words(lang, { page: !!ctx.page }), unit = d.unit ?? "m";
  if (d.ask) return { answer: w.listAsk(w, d.ask), limit: [w.listAskHow(w, partsText(d.ask))], table: null, assumptions: [], also: [] };
  if (d.listRoom) return { answer: w.listRoom(w, d.listRoom), limit: [w.listRoomSides(w, d.listRoom)], table: null, assumptions: [], also: [] };
  if (d.need) return { answer: w.measure(w, d.need), limit: [...w.drawing, "", ...w.fiveNumbers, "", w.places, w.tryIt(w, ctx.cmd ?? "node lab/cli.js", ctx.file ?? "orders.csv")].filter((x) => x !== null), table: null, assumptions: [] };
  const limit = [w.counted], assumptions = [w.room(w, d.then?.form ?? d.now.form, unit)];
  // The day of work, in people's own sentence (crewWords.js), when it is not the calendar day (docs/design/workday.md).
  const wd = d.workday;
  if (wd && (wd.roundTheClock || wd.cutoff !== null)) {
    const cw = require("./crewWords").words(lang), day = { start: wd.start === null ? null : hhmm(wd.start), cutoff: wd.cutoff === null ? null : wd.cutoff === 1440 ? "24:00" : hhmm(wd.cutoff),
      assumed: wd.assumed, roundTheClock: wd.roundTheClock, nightPct: wd.nightPct, carried: d.oneDay ? wd.late : 0, orders: d.oneDay ? wd.firstDayOrders : 0, oneDay: d.oneDay };
    // Both of people's sentences: round the clock (people's last), and how the day was cut (an assumption there): no crew sentence here to hold the times.
    const said = [cw.workday(day), cw.workdayDetail(day)].filter(Boolean).join(" ");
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
  if (d.simulated && d.verdict !== "numbering") limit.unshift(w.simulated);
  const f = d.then.fit;
  if (f.leftM) limit.push(f.fitsBuilding ? w.fits(w, "then", f, unit) : w.turned(w, f, unit));
  limit.push(w.spare(w, f));
  if (d.where) {
    const x = d.where;
    limit.push(w.listPlaced(w, x));
    if (x.notFollowing) limit.push(w.listNotFollowing(w, x));
    if (x.several) limit.push(w.listSeveral(w, x.several));
    if (x.moved) limit.push(w.listMoved(w, x.moved, d.now.form.perShelf));
    if (x.given) limit.push(w.listWay(w, x.way));
    else if (d.verdict !== "numbering") { const p = x.ways.map((v) => v.pct); limit.push(w.listWays(w, x, Math.min(...p), Math.max(...p))); }
    if (x.how === "labels" && x.example) assumptions.push(w.listLabels(w, x.example));
  }
  const sc = d.rules.find((r) => r.rule === "scattered" || r.rule === "given");
  if (d.then.fit.places !== d.now.fit.places) for (const r of d.rules) if (r.parts && r.verdict !== "same" && d.changes.some((c) => c.code !== "products")) { limit.push(w.parts(w, r.parts, d.rules.length > 1 ? r.rule : null)); break; } // the split of a change that is about nothing is noise
  if (sc?.closeUp && !d.changes.some((c) => c.code === "products")) limit.push(w.closeUp(w, sc.closeUp, sc.rule, d.kept ?? d.products, d.productsKept !== null && d.productsKept !== undefined));
  if (d.pass === false) for (const r of d.rules) limit.push(w.passNo(w, r.rule, r.busiest, d.visitSec ?? 15.1, d.pace ?? null));
  { const m = d.rules.map((r) => r.mostTrips).filter(Boolean).reduce((a, b) => (a && Math.max(a.now, a.then) >= Math.max(b.now, b.then) ? a : b), null);
    if (m && Math.max(m.now, m.then) > 0.5) limit.push(m.then > m.now ? w.mostTrips(w, m.thenAisle, m.then) : w.mostTrips(w, m.nowAisle, m.now)); }
  assumptions.push(w.days(w, n, d.allDays ?? n), w.rules(w, d.rules.map((r) => r.rule), d.changes.some((c) => c.code === "packing" && c.kept)), w.tote(w, d.toteUnits ?? 4, !!d.toteGiven), ...(d.days.some((x) => x.byOrders > 0) ? [w.cartOrders(w, d.orderCap)] : []), w.notCounted);
  return { answer, limit, table: { head: w.head, rows: d.rules.map((r) => w.row(w, r, n)), note: w.tableNote(n) }, assumptions, also: alsoOf(d) };
}

/** What the visitor can also say, as data ({ option, example }); the terminal prints it last, the page has its own fields. */
function alsoOf(d) {
  const out = [];
  if (d.rules.length > 1) out.push({ option: "where", example: "products=fronts", in: "--now" }, { option: "list", example: "--where stock.csv" });
  if (d.verdict === "numbering") {
    // The example names the points that change the answer, set the other way than the one taken.
    const m = d.where.matters, other = { bay1: d.where.way.bay1 === "packing" ? "back" : "packing", sides: d.where.way.sides === "odd-even" ? "along" : "odd-even", several: "farthest" };
    const said = Object.keys(m).filter((k) => m[k]).map((k) => `${k}=${other[k]}`).join(" ");
    out.push({ option: "numbering", example: said.includes(" ") ? `--numbering "${said}"` : `--numbering ${said}` });
  }
  if (d.pass === null) out.push({ option: "pass", example: "--pass no" });
  if (d.toteGiven === false) out.push({ option: "carry", example: "carry=24", in: "--now" });
  if (d.workday?.assumed.start) out.push({ option: "start", example: "--start 08:00" });
  if (d.workday?.assumed.cutoff) out.push({ option: "cutoff", example: "--cutoff 15:00" });
  return out;
}
/** The --parts text that says the reader's guess back (parts counted from 1). */
function partsText(a) {
  const b = a.best ?? {}, n = (k) => (k === null || k === undefined ? "none" : k + 1);
  return `${b.cut ? `cut=${b.cut.join(",")} ` : ""}aisle=${n(b.aisle)} bay=${n(b.bay)} shelf=${n(b.level)}`;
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
module.exports = { render, text, words, errorWords, changeWords, partsText, EN };
