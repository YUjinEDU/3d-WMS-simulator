"use strict";
// The rooms tool's data: the room as a person types it, read into roomCount's form, and the two rooms counted on the file's
// days under the rules for where products stand. No sentences here (roomWords.js words them) and no files (lab/tools/rooms.js
// reads the file). Pure, like roomCount.js.
//
//   const now = readRoom("aisles=8 length=12 shelves=5 per-shelf=6"), then = readRoom("aisles=9 length=10.8", now);
//   const data = compare(inputs, now, then, { productsKept, pass });   // inputs: roomCount.dayInputs(items)
//
// A room: { aisles, length, width, shelves, perShelf, buildingWidth, buildingDepth, products } as text ("key=value ...",
// lengths in m or ft) or as an object of the same keys (numbers in metres, or strings with a unit). `products` says where
// products stand: beside-packing (best sellers in the aisles beside packing, the pilot's rule), fronts (best sellers at the
// front of every aisle), scattered (in no order) or unknown; in the room after a change also closed-up (the products moved
// up towards packing in their order, the far places left empty).
const rc = require("./roomCount");
const pace = require("./pace");
const { buildDefaultParams } = require("../../src/core/sim/parameters");
const { placeList } = require("./roomWhere");
// The ways a shop's codes may run that its list does not say: the first is assumed (the guides' usual rule), the others counted.
const WAYS = Object.freeze([{ bay1: "packing", sides: "odd-even" }, { bay1: "back", sides: "odd-even" }, { bay1: "packing", sides: "along" }, { bay1: "back", sides: "along" }]);

// SIMULATED: the largest difference in walking of the 18 simulated pairs (docs/design/two-rooms.md "The first result", 1 to 8 %).
const CARRY = rc.LIMITS.carry; // shoe boxes on one trip: one in the hand to a cart of 24 (the reason is at roomCount.js LIMITS)
// Order lines one person picks in an hour of picking (pace=, docs/design/pace.md): what the room allows is said apart (lab/lib/pace.js).
const PACE = [1, 1000];
const FT = 0.3048, MARGIN = 0.02, SMALL = 0.05, SIMULATED = 0.08, DAYS = 20, SEEDS = [1, 2, 3], WIDTH = 1.5, PER_SHELF = rc.PILOT.productsPerShelf;
const RULES = ["beside-packing", "fronts", "scattered"];
const WHERE = new Set([...RULES, "unknown"]), WHERE_THEN = new Set([...RULES, "closed-up"]);
const KEYS = { aisles: "aisles", aisle: "aisles", length: "length", aislelength: "length", long: "length", width: "width", aislewidth: "width", wide: "width",
  shelves: "shelves", shelf: "shelves", levels: "shelves", high: "shelves", pershelf: "perShelf", productspershelf: "perShelf", onashelf: "perShelf",
  bay: "bayLength", baylength: "bayLength", carry: "carry", carries: "carry", tote: "carry", pace: "pace", linesanhour: "pace", building: "building", buildingwidth: "buildingWidth", buildingdepth: "buildingDepth", products: "products", stand: "products", unit: "unit", packing: "packing", table: "packing" };
// Where the packing table stands on the front wall (roomCount PACKING_SIDES), as the page draws the room: packing at the bottom, aisle 1 on the left.
const PACKING_NAMES = { middle: "middle", centre: "middle", center: "middle", mid: "middle", left: "left", right: "right", frontmiddle: "middle", frontleft: "left", frontright: "right" };
const RULE_NAMES = { "beside-packing": "beside-packing", besidepacking: "beside-packing", nearest: "beside-packing", sellers: "beside-packing", fronts: "fronts", front: "fronts",
  scattered: "scattered", random: "scattered", unknown: "unknown", "closed-up": "closed-up", closedup: "closed-up" };

/** A refusal in words: what was typed and what is wanted. code and values let roomWords.js say it in another language. */
// usage: the input does not fit the tool (exit 2); otherwise the file cannot answer it (exit 1).
class RoomError extends Error { constructor(code, values, usage = true) { super(code); Object.assign(this, { code, values, usage }); } }

/** "12", "12m", "40 ft", "40'", 12 -> { m, unit } (unit "ft" or "m" as given; a bare number is metres). */
function lengthOf(key, v) {
  if (typeof v === "number" && Number.isFinite(v) && v > 0) return { m: v, unit: null };
  const t = String(v).trim().toLowerCase().replace(",", ".");
  const x = /^(\d+(?:\.\d+)?)\s*(m|metres?|meters?|ft|feet|foot|')?$/.exec(t);
  if (!x || !(Number(x[1]) > 0)) throw new RoomError("notLength", { key, value: String(v) });
  const ft = x[2] && /^(ft|feet|foot|')$/.test(x[2]);
  return { m: ft ? Number(x[1]) * FT : Number(x[1]), unit: ft ? "ft" : x[2] ? "m" : null };
}
function wholeOf(key, v, lo, hi) {
  const n = typeof v === "number" ? v : /^\d+$/.test(String(v).trim()) ? Number(String(v).trim()) : NaN;
  if (!Number.isInteger(n)) throw new RoomError("notWhole", { key, value: String(v), lo, hi });
  if (n < lo || n > hi) throw new RoomError("outOfRange", { key, value: n, lo, hi });
  return n;
}

function numberOf(key, v, lo, hi) {
  const n = typeof v === "number" ? v : /^\d+(\.\d+)?$/.test(String(v).trim().replace(",", ".")) ? Number(String(v).trim().replace(",", ".")) : NaN;
  if (!Number.isFinite(n)) throw new RoomError("notNumber", { key, value: String(v), lo, hi });
  if (n < lo || n > hi) throw new RoomError("outOfRange", { key, value: n, lo, hi });
  return n;
}

/** Text or object -> { key: raw value }, keys as roomCount's form names them. */
function fieldsOf(spec) {
  if (spec === undefined || spec === null || spec === "") return {};
  const out = {};
  const put = (k, v) => {
    const key = KEYS[String(k).toLowerCase().replace(/[-_\s]/g, "")];
    if (!key) throw new RoomError("unknownKey", { key: String(k) });
    if (key === "building") {
      // "30x20", "30 x 20 m", "100ft x 65ft": a unit after the second number counts for the first too
      const x = /^\s*([\d.,]+)\s*(m|ft|')?\s*[x×*]\s*([\d.,]+)\s*(m|ft|')?\s*$/i.exec(String(v));
      if (!x) throw new RoomError("notBuilding", { value: String(v) });
      out.buildingWidth = x[1] + (x[2] ?? x[4] ?? ""); out.buildingDepth = x[3] + (x[4] ?? x[2] ?? "");
    } else out[key] = v;
  };
  if (typeof spec === "object") for (const [k, v] of Object.entries(spec)) put(k, v);
  else for (const tok of String(spec).trim().split(/[\s,;]+(?=[a-z_-]+\s*[=:])/i)) {
    const at = tok.search(/[=:]/);
    if (at < 1) throw new RoomError("notPair", { token: tok });
    put(tok.slice(0, at).trim(), tok.slice(at + 1).trim().replace(/[,;]+$/, ""));
  }
  return out;
}

/**
 * The room as typed -> { room (roomCount's form), products (where they stand), unit, given (the numbers as typed, for
 * saying back), notes (codes: a length counted as whole bays, a default used) }. base: the room now, for --then (only what
 * changes is typed).
 */
function readRoom(spec, base = null, { defaults = {}, bays: listBays = null } = {}) {
  const f = fieldsOf(spec), notes = [];
  if (base && !Object.keys(f).length) throw new RoomError("thenEmpty", {});
  const unitGiven = f.unit === undefined ? null : String(f.unit).toLowerCase() === "ft" || String(f.unit).toLowerCase() === "feet" ? "ft" : String(f.unit).toLowerCase() === "m" ? "m" : (() => { throw new RoomError("notUnit", { value: String(f.unit) }); })();
  const asLength = (k, v) => { const l = lengthOf(k, typeof v === "number" && unitGiven === "ft" ? `${v}ft` : v); return l; };
  let unit = base?.unit ?? unitGiven ?? null;
  const len = {};
  for (const k of ["length", "width", "buildingWidth", "buildingDepth", "bayLength"]) if (f[k] !== undefined) { len[k] = asLength(k, f[k]); if (len[k].unit === "ft" || unitGiven === "ft") unit = "ft"; else if (!unit && len[k].unit === "m") unit = "m"; }
  const was = base ? base.values : defaults; // with a shop's list: its aisles and shelves until typed
  const v = { ...was };
  if (f.aisles !== undefined) v.aisles = wholeOf("aisles", f.aisles, rc.LIMITS.aisles[0], rc.LIMITS.aisles[1]);
  if (f.shelves !== undefined) v.shelves = wholeOf("shelves", f.shelves, rc.LIMITS.levels[0], rc.LIMITS.levels[1]);
  if (f.carry !== undefined) { const n = wholeOf("carry", f.carry, CARRY[0], Infinity); if (n > CARRY[1]) throw new RoomError("carryRange", { value: n, hi: CARRY[1] }); v.carry = n; }
  // What people carry is the same before and after: the count compares rooms, not totes.
  if (base && f.carry !== undefined && v.carry !== (base.values.carry ?? rc.TOTE_UNITS)) throw new RoomError("carryThen", { from: base.values.carry ?? rc.TOTE_UNITS, to: v.carry });
  if (f.pace !== undefined) v.pace = numberOf("pace", f.pace, PACE[0], PACE[1]);
  // How fast people pick is the same before and after: it is the people's, not the room's.
  if (base && f.pace !== undefined && v.pace !== base.values.pace) throw new RoomError("paceThen", { from: base.values.pace ?? null, to: v.pace });
  if (f.packing !== undefined) {
    const p = PACKING_NAMES[String(f.packing).toLowerCase().replace(/[-_\s]/g, "")];
    if (!p) throw new RoomError("notPacking", { value: String(f.packing) });
    v.packing = p;
  }
  if (f.perShelf !== undefined) v.perShelf = wholeOf("perShelf", f.perShelf, rc.LIMITS.productsPerShelf[0], rc.LIMITS.productsPerShelf[1]);
  for (const k of Object.keys(len)) v[k] = len[k].m;
  // bay=: one bay's length, times the bays along an aisle in the shop's list.
  if (v.bayLength !== undefined) {
    if (!listBays) throw new RoomError("bayNeedsList", {});
    if (f.length !== undefined) throw new RoomError("lengthAndBay", {});
    notes.push({ code: "bayLength", bays: listBays, bay: v.bayLength, m: v.bayLength * listBays, unit: unit ?? "m" });
    v.length = v.bayLength * listBays;
    v.bayLength = undefined;
  }
  if (f.products !== undefined) {
    const r = RULE_NAMES[String(f.products).toLowerCase().replace(/[_\s]/g, "-")] ?? RULE_NAMES[String(f.products).toLowerCase().replace(/[-_\s]/g, "")];
    if (!r || !(base ? WHERE_THEN : WHERE).has(r)) throw new RoomError(base ? "notWhereThen" : "notWhere", { value: String(f.products) });
    v.products = r;
  }
  if (!base) {
    const missing = ["aisles", "length", "shelves"].filter((k) => v[k] === undefined);
    if (missing.length) throw new RoomError("missing", { missing });
    if (v.width === undefined) { v.width = WIDTH; notes.push({ code: "widthAssumed", m: WIDTH }); }
    if (v.perShelf === undefined) { v.perShelf = PER_SHELF; notes.push({ code: "perShelfAssumed", n: PER_SHELF }); }
    if (v.products === undefined) v.products = "unknown";
  } else if (f.products === undefined) v.products = null; // after the change products stand by the same rule as now
  if ((v.buildingWidth === undefined) !== (v.buildingDepth === undefined)) throw new RoomError("buildingHalf", {});
  // An aisle's length in whole bays of 1.2 m (the count's shelf bay); said when that moves it by more than 1 cm.
  const bays = Math.round(v.length / rc.PILOT.bayLen);
  if (bays < rc.LIMITS.bays[0] || bays > rc.LIMITS.bays[1]) throw new RoomError("lengthRange", { m: v.length, unit, lo: rc.LIMITS.bays[0] * rc.PILOT.bayLen, hi: rc.LIMITS.bays[1] * rc.PILOT.bayLen });
  if (Math.abs(bays * rc.PILOT.bayLen - v.length) > 0.01 && f.length !== undefined) notes.push({ code: "lengthBays", m: v.length, bays, as: bays * rc.PILOT.bayLen });
  if (v.width < rc.LIMITS.aisleWidthM[0] - 1e-9 || v.width > rc.LIMITS.aisleWidthM[1] + 1e-9) throw new RoomError("widthRange", { m: v.width, unit, lo: rc.LIMITS.aisleWidthM[0], hi: rc.LIMITS.aisleWidthM[1] });
  const room = { aisles: v.aisles, aisleLengthM: +(bays * rc.PILOT.bayLen).toFixed(1), aisleWidthM: +v.width.toFixed(3), levels: v.shelves, productsPerShelf: v.perShelf,
    ...(v.packing !== undefined && v.packing !== "middle" && { packing: v.packing }), ...(v.buildingWidth !== undefined && { buildingWidthM: v.buildingWidth, buildingDepthM: v.buildingDepth }) };
  return { room, products: v.products, unit: unit ?? "m", values: v, typed: Object.keys(f).filter((k) => k !== "unit"), notes };
}

const placesOf = (rule, seed) => (rule === "beside-packing" ? { rule: "sellers" } : rule === "fronts" ? { rule: "fronts" } : { rule: "scattered", seed });
const avg = (x) => x.reduce((a, b) => a + b, 0) / x.length;
const stat = (x) => ({ mean: avg(x), min: Math.min(...x), max: Math.max(...x) });
const minutes = (m) => m / rc.WALK_SPEED / 60;

/** What changes from now to then, as codes with numbers (roomWords.js words them). */
function changesOf(now, then) {
  const a = now.room, b = then.room, out = [];
  if (b.aisles !== a.aisles) out.push({ code: "aisles", from: a.aisles, to: b.aisles });
  if (b.aisleLengthM !== a.aisleLengthM) out.push({ code: "length", from: a.aisleLengthM, to: b.aisleLengthM, withAisles: b.aisles !== a.aisles });
  if (b.aisleWidthM !== a.aisleWidthM) out.push({ code: "width", from: a.aisleWidthM, to: b.aisleWidthM });
  if (b.levels !== a.levels) out.push({ code: "shelves", from: a.levels, to: b.levels });
  if (b.productsPerShelf !== a.productsPerShelf) out.push({ code: "perShelf", from: a.productsPerShelf, to: b.productsPerShelf });
  if (b.buildingWidthM !== a.buildingWidthM || b.buildingDepthM !== a.buildingDepthM) out.push({ code: "building", from: [a.buildingWidthM ?? null, a.buildingDepthM ?? null], to: [b.buildingWidthM ?? null, b.buildingDepthM ?? null] });
  if ((b.packing ?? "middle") !== (a.packing ?? "middle")) out.push({ code: "packing", from: a.packing ?? "middle", to: b.packing ?? "middle", kept: !then.products });
  if (then.products && then.products !== now.products) out.push({ code: "products", from: now.products, to: then.products });
  return out;
}

/** A room's fit for the file's products (from roomCount, without walking): what holds, what is missing, the smallest change. */
function fitOf(room, day, kept) {
  const r = rc.countRoom({ ...room, ...(kept && { productsKept: kept }) }, day, { rule: "scattered", seed: 1 });
  const g = r.geometry, f = r.fit;
  return { places: f.places, products: f.products, spare: f.spare, holds: f.holds, floor: f.floor, building: f.building, fitsBuilding: f.fitsBuilding, fitsTurned: f.fitsTurned,
    leftM: f.building ? { across: f.building.widthM - g.widthM, depth: f.building.depthM - g.depthM } : null, change: r.change?.best ?? null };
}

/**
 * The comparison: on the file's days (at most 20, as room_days.js chooses them), each rule for where products stand now
 * (all three when unknown; best sellers need other days), the room now and the room after the change. Returns plain data.
 */
function compare(inputs, now, then, { productsKept = null, pass = null, where = null, numbering = null, toteUnits = null, paceDay = null } = {}) {
  // What one person carries on a trip: the caller's (the page's form), else carry= in the room, else the count's tote of 4.
  const tote = toteUnits ?? now.values.carry ?? rc.TOTE_UNITS, toteGiven = toteUnits !== null || now.values.carry !== undefined;
  if (Number.isInteger(tote) && tote > CARRY[1]) throw new RoomError("carryRange", { value: tote, hi: CARRY[1] });
  if (!Number.isInteger(tote) || tote < CARRY[0]) throw new RoomError("outOfRange", { key: "carry", value: tote, lo: CARRY[0], hi: CARRY[1] });
  const { chosen } = rc.chooseDays(inputs, DAYS), first = rc.prepareDay(inputs, chosen[0].day, { toteUnits: tote });
  const kept = productsKept && productsKept > inputs.products.length ? productsKept : null;
  const nowRoom = { ...now.room, ...(kept && { productsKept: kept }) };
  const out = { products: inputs.products.length, productsKept, kept, oneDay: !first.otherDays, allDays: inputs.days.length, workday: inputs.workday ? { ...inputs.workday, firstDayOrders: first.orders.length } : null, days: [], rules: [], toteUnits: tote, toteGiven, orderCap: rc.ORDERS_A_TRIP, unit: then?.unit ?? now.unit,
    now: { form: now.values, fit: fitOf(now.room, first, kept), notes: now.notes }, then: null, changes: [], refused: null, pass };
  if (!out.now.fit.holds || out.now.fit.fitsBuilding === false) { out.refused = { which: "now", fit: out.now.fit }; return out; }
  if (!then) return out; // the room alone: what it holds; the change is asked for
  const thenRoom = { ...then.room, ...(kept && { productsKept: kept }) };
  out.then = { form: then.values, fit: fitOf(then.room, first, kept), notes: then.notes };
  out.changes = changesOf(now, then);
  if (!out.changes.length) throw new RoomError("sameRoom", {});
  // The table moved and the shelves changed too: the products' shelves are not the same shelves, so the two are asked one at a time.
  if (out.changes.some((c) => c.code === "packing") && out.changes.some((c) => c.code !== "packing" && c.code !== "products" && c.code !== "building")) throw new RoomError("packingAlone", {});
  if (!out.then.fit.holds || out.then.fit.fitsBuilding === false) { out.refused = { which: "then", fit: out.then.fit }; return out; }
  const target = then.products; // null: the same rule after the change
  const asked = where ? ["given"] : now.products === "unknown" ? RULES : [now.products];
  const rules = asked.filter((r) => r === "scattered" || r === "given" || !out.oneDay); // best sellers need other days; the list does not
  if (!rules.length || (out.oneDay && (target === "beside-packing" || target === "fronts"))) throw new RoomError("bestNeedsDays", { rule: rules.length ? target : now.products }, false);
  out.skipped = asked.filter((r) => !rules.includes(r));
  // pace=: the visitor's lines an hour as seconds a visit (lab/lib/pace.js in the room now), for the time an aisle is in use; the
  // same people after the change. Without it the engine's own 15.1 s. Counted as people count it, so that both take and refuse the
  // same paces: on paceDay (people's first day answered, orderDay plan; else the first day here), the products placed as people
  // place them (question.js placesFor: "unknown" best sellers beside packing where there are other days; the list).
  let visitSec = rc.VISIT_SEC;
  if (now.values.pace !== undefined) {
    const on = paceDay !== null && inputs.days.some((d) => d.day === paceDay) ? rc.prepareDay(inputs, paceDay, { toteUnits: tote }) : first;
    const listed = where && placeList(where, now.room, numbering ?? WAYS[0]), rule = now.products === "unknown" ? "beside-packing" : now.products;
    const c = rc.countRoom(nowRoom, on, listed && listed.ok ? { rule: "given", list: listed.list } : on.otherDays ? placesOf(rule, SEEDS[0]) : { rule: "scattered", seed: SEEDS[0] });
    const parts = pace.paceParts(on, c, { ...buildDefaultParams(), tripUnits: tote, lineRule: "visit" });
    const s = pace.pickSecFor(parts, now.values.pace), b = pace.paceBounds(parts);
    if (s === null) throw new RoomError(now.values.pace > b.hi ? "paceHigh" : "paceLow", { pace: now.values.pace, lo: Math.ceil(b.lo), hi: Math.floor(b.hi), carry: tote }, false);
    visitSec = Math.round(s * 10) / 10;
  }
  out.pace = now.values.pace ?? null; out.visitSec = visitSec;
  const days = chosen.map((d) => rc.prepareDay(inputs, d.day, { toteUnits: tote, visitSec }));
  out.days = days.map((d) => ({ day: d.day, orders: d.orders.length, units: d.units, trips: d.trips.length, byOrders: d.byOrders }));
  // One rule on the days: plOf(seed) -> the places of the room now (a rule, or the shop's own list as "given").
  const ruleOf = (r, plOf) => {
    const seeds = r === "scattered" ? SEEDS : [null], per = [];
    for (const day of days) {
      const runs = seeds.map((seed) => {
        const pl = plOf(seed);
        if (!target || target === r) {
          const c = rc.compareRooms(nowRoom, thenRoom, day, pl, { parts: "exact", closeUp: (r === "scattered" && seed === SEEDS[0]) || r === "given", moves: false, keep: !target });
          return { now: c.now, then: c.changed, parts: c.parts && c.parts.exact ? c.parts : null, closeUp: c.closeUp };
        }
        const { a, b } = rc.carryInto(nowRoom, thenRoom, day, pl, { target: target === "closed-up" ? target : placesOf(target, seed ?? 1) });
        return { now: a, then: b, parts: null, closeUp: null };
      });
      if (runs.some((x) => !x.now.ok || !x.then.ok)) throw Error((runs.find((x) => !x.now.ok) ?? runs.find((x) => !x.then.ok))[runs.some((x) => !x.now.ok) ? "now" : "then"].problems.join("; "));
      const nowM = avg(runs.map((x) => x.now.walking.metres)), thenM = avg(runs.map((x) => x.then.walking.metres));
      per.push({ day: day.day, nowM, thenM, pct: (thenM - nowM) / nowM, bySeed: runs.map((x) => (x.then.walking.metres - x.now.walking.metres) / x.now.walking.metres),
        min: minutes(thenM - nowM), nowMin: minutes(nowM),
        mostTrips: { now: avg(runs.map((x) => x.now.occupancy.mostTrips.share)), then: avg(runs.map((x) => x.then.occupancy.mostTrips.share)), nowAisle: runs[0].now.occupancy.mostTrips.aisle, thenAisle: runs[0].then.occupancy.mostTrips.aisle },
        busiest: { now: avg(runs.map((x) => x.now.occupancy.busiest.minutes)), then: avg(runs.map((x) => x.then.occupancy.busiest.minutes)), nowShare: avg(runs.map((x) => x.now.occupancy.busiest.share)), thenShare: avg(runs.map((x) => x.then.occupancy.busiest.share)) },
        parts: runs.every((x) => x.parts) ? { places: avg(runs.map((x) => x.parts.places.metres)) / nowM, shape: avg(runs.map((x) => x.parts.shape.metres)) / nowM } : null,
        // Closing up, the side note that costs no shelf: on the first scattered map only (one count a day instead of three).
        closeUp: runs[0].closeUp ? runs[0].closeUp.diff.metres / runs[0].now.walking.metres : null });
    }
    const pct = stat(per.map((x) => x.pct)), bySeed = seeds.map((_, k) => avg(per.map((x) => x.bySeed[k])));
    // The verdict: the mean over the days against the 2 % margin; scattered also needs every map on the same side.
    const verdict = pct.mean < -MARGIN ? "less" : pct.mean > MARGIN ? "more" : "same";
    const split = verdict !== "same" && bySeed.some((x) => Math.sign(x) !== Math.sign(pct.mean) || Math.abs(x) <= MARGIN);
    return { rule: r, verdict: split ? "unclear" : verdict, pct, minutes: stat(per.map((x) => x.min)), nowMinutes: stat(per.map((x) => x.nowMin)), bySeed: seeds[0] === null ? null : bySeed, seeds: seeds[0] === null ? null : seeds,
      daysOver: per.filter((x) => Math.abs(x.pct) > MARGIN).length,
      // The aisle the most trips go into, on the busiest day for it: more than half of the trips is said (people pass freely here).
      mostTrips: per.reduce((m, x) => (Math.max(x.mostTrips.now, x.mostTrips.then) > Math.max(m.now, m.then) ? x.mostTrips : m), per[0].mostTrips), busiest: { now: stat(per.map((x) => x.busiest.now)), then: stat(per.map((x) => x.busiest.then)), nowShare: avg(per.map((x) => x.busiest.nowShare)), thenShare: avg(per.map((x) => x.busiest.thenShare)) },
      parts: per.every((x) => x.parts) ? { places: avg(per.map((x) => x.parts.places)), shape: avg(per.map((x) => x.parts.shape)) } : null,
      closeUp: per.every((x) => x.closeUp !== null) ? stat(per.map((x) => x.closeUp)) : null, closeUpSeed: r === "scattered" ? SEEDS[0] : null, perDay: per };
  };
  if (!where) for (const r of rules) out.rules.push(ruleOf(r, (seed) => placesOf(r, seed)));
  else {
    // The shop's own list: one rule, counted under every way its codes may run that the list does not say (roomWhere.js), the
    // visitor's own numbering if given. Only a way that changes the verdict is asked.
    const ways = numbering ? [numbering] : WAYS.map((x) => ({ ...x })), lists = [];
    if (!numbering && where.several) ways.push({ ...WAYS[0], several: "farthest" });
    for (const way of ways) {
      const p = placeList(where, now.room, way);
      if (!p.ok) throw new RoomError(p.problem === "aisles" ? "listAisles" : "listFull", { list: where.room.aisles, room: now.room.aisles }, false);
      lists.push(p);
    }
    const counted = ways.map((way, k) => ({ way, record: ruleOf("given", () => ({ rule: "given", list: lists[k].list })) }));
    const main = counted[0].record, base = counted[0].way, matters = {};
    const find = (q) => counted.find((c) => c.way.bay1 === q.bay1 && c.way.sides === q.sides && (c.way.several ?? "nearest") === (q.several ?? "nearest"));
    const flips = { bay1: { ...base, bay1: base.bay1 === "packing" ? "back" : "packing" }, sides: { ...base, sides: base.sides === "odd-even" ? "along" : "odd-even" }, several: { ...base, several: "farthest" } };
    for (const [k, q] of Object.entries(flips)) { const c = find(q); if (c && c !== counted[0]) matters[k] = c.record.verdict !== main.verdict; }
    out.rules.push(main);
    out.where = { ...whereSummary(where), moved: lists[0].moved, scattered: lists[0].scattered, given: !!numbering, way: counted[0].way, matters,
      ways: counted.map((c) => ({ ...c.way, verdict: c.record.verdict, pct: c.record.pct.mean })) };
  }
  const kinds = new Set(out.rules.map((x) => x.verdict));
  // About the same where products stand by a rule, and cannot tell (by a few per cent) in no order: nothing worth moving shelves for that this
  // count can see, whatever the rule; said as such rather than as "it depends" (docs/design/two-rooms.md, the rooms tool).
  // Only while no map of any rule walks more than SMALL either way: a map at 20 % less is worth knowing about.
  const small = out.rules.every((r) => (r.bySeed ?? [r.pct.mean]).every((x) => Math.abs(x) <= SMALL));
  out.verdict = kinds.size === 1 ? [...kinds][0] : small && [...kinds].every((k) => k === "same" || k === "unclear") ? "notWorth" : "depends";
  // Within what the simulation measured, for a change of shelves: the finish and the crew did not move there.
  out.simulated = out.verdict !== "numbering" && out.changes.some((c) => c.code !== "products") && out.rules.every((r) => (r.bySeed ?? [r.pct.mean]).every((x) => Math.abs(x) <= SIMULATED));
  if (out.where && Object.values(out.where.matters).some(Boolean)) out.verdict = "numbering"; // the answer turns on how the codes run: asked
  return out;
}

function whereSummary(w) {
  return { aisles: w.room.aisles, bays: w.room.bays, shelves: w.room.shelves, example: w.codes?.example ?? null, placed: w.places.size, unplaced: w.unplaced.length, several: w.several, notFollowing: w.notFollowing.length,
    notFollowingFirst: w.notFollowing.slice(0, 3), listOnly: w.listOnly, matchedBy: w.matchedBy?.name ?? null, how: w.codes?.how ?? null };
}

/** What the file says before a room is given: the products, so the places needed. */
function need(inputs, productsKept = null) {
  const { chosen } = rc.chooseDays(inputs, DAYS);
  return { products: inputs.products.length, productsKept, places: Math.max(inputs.products.length, productsKept ?? 0), days: inputs.days.length, chosenDays: chosen.length };
}

/** --parts "aisle=1 bay=2 shelf=3" (or "cut=2,2,2 aisle=1 ...", "bay=2+3" for parts joined, "none"): the reader's places, counted from 0. */
function partsOf(v) {
  if (v === undefined) return undefined;
  const bad = () => new RoomError("notParts", { value: typeof v === "string" ? v : JSON.stringify(v) });
  const out = {}, key = { aisle: "aisle", bay: "bay", shelf: "level", level: "level", position: "position", cut: "cut" };
  const one = (x) => { if (/^none$/i.test(x)) return null; if (!/^\d+$/.test(x) || Number(x) < 1) throw bad(); return Number(x) - 1; };
  const pairs = typeof v === "object" && v ? Object.entries(v).map(([k, x]) => [k, Array.isArray(x) ? x.join(k === "cut" ? "," : "+") : String(x)]) : String(v).trim().split(/[\s;]+/).filter(Boolean).map((t) => t.split(/[=:]/));
  for (const [k0, x] of pairs) {
    const k = key[String(k0).toLowerCase()];
    if (!k || x === undefined || x === "") throw bad();
    if (k === "cut") { const c = x.split(",").map(Number); if (!c.every((n) => Number.isInteger(n) && n > 0)) throw bad(); out.cut = c; }
    else out[k] = x.includes("+") ? x.split("+").map(one) : one(x);
  }
  if (!("aisle" in out)) throw bad();
  return out;
}
/** --numbering "bay1=back sides=along" (several=farthest too; gaps=empty: bays no aisle uses stand empty): how the list's bays run. -> { way, gaps } */
function numberingOf(v) {
  if (v === undefined) return { way: null, gaps: false };
  const bad = () => new RoomError("notNumbering", { value: typeof v === "string" ? v : JSON.stringify(v) });
  const pairs = typeof v === "object" && v ? Object.entries(v) : String(v).trim().split(/[\s,;]+/).filter(Boolean).map((t) => t.split(/[=:]/));
  const out = { ...WAYS[0] }, ok = { bay1: ["packing", "back"], sides: ["odd-even", "along"], several: ["nearest", "farthest"], gaps: ["empty"] };
  let way = false, gaps = false;
  for (const [k, x] of pairs) { if (!ok[k]?.includes(String(x))) throw bad(); if (k === "gaps") gaps = true; else { out[k] = String(x); way = true; } }
  if (out.several === "nearest") delete out.several;
  return { way: way ? out : null, gaps };
}

module.exports = { partsOf, numberingOf, readRoom, compare, need, changesOf, RoomError, RULES, WAYS, MARGIN, SMALL, SIMULATED, CARRY, PACE, FT, DAYS, SEEDS };
