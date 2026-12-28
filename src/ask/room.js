// "Your warehouse": the form where a visitor says what the room looks like, the drawing that follows every number, the room
// changed beside it, and the first line of the rooms tool between them (docs/design/two-rooms.md, "What the visitor sees").
// Self-contained: AskRoom.mount(element, orders, options) shows it in the element and calls back with the room.
//   orders: null (no file yet), { text } (the order file as text, with the page's columns, dateOrder and day if chosen) or { items }
//   options: { lang, words (the page's words of that language, or their .room), onRoom(room), onPeople(room) (the button is
//              shown only when it is given; beforePeople: a node of the page's own shown just before it, the deadline),
//              shown only when it is given), address (true: the room is kept in ?room= and ?then=), lab (see below) }
//   api.setList(text, settings): the visitor's list of where products stand (docs/design/two-rooms.md, "The list in the form")
//   api.setDay(day): of a file of several days, the day chosen in the answer (also orders.day); none: the first day compared
// The counting is the lab's own (lab/lib/roomCount.js, rooms.js, roomWords.js, orders.js readTable), injected as `lab`; in
// the page it comes from roomlab.js beside this file (src/ask/make/room_lab.js, built by webpack), loaded here when missing,
// and so is room.css. Every string is set as text; attributes come from this file or from numbers it computed. Uses a small
// part of the DOM (createElement, createElementNS, setAttribute, appendChild, replaceChildren, addEventListener), so
// scripts/test_ask_room.js runs it on a fake document.
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make();
  else root.AskRoom = make();
})(this, function () {
  "use strict";
  const SVG = "http://www.w3.org/2000/svg", FT = 0.3048, KEYS = ["aisles", "length", "width", "levels", "perShelf"];
  const WHERE = ["beside-packing", "fronts", "scattered", "unknown"], CODE = { "beside-packing": "b", fronts: "f", scattered: "s", unknown: "u", "closed-up": "c" };
  const UNCODE = Object.fromEntries(Object.entries(CODE).map(([k, v]) => [v, k]));
  // What one person carries on one round (docs/design/what-to-ask.md): pieces of the file's quantity, shoe boxes in our own
  // words. "other" takes a number; the count's tote (roomCount TOTE_UNITS) is what is counted until one is chosen.
  const CARRY = [{ id: "basket", units: 4 }, { id: "big", units: 8 }, { id: "cart", units: 24 }, { id: "other", units: null }], CARRY_MAX = 999;
  // How many order lines one person picks in an hour (docs/design/pace.md, docs/data/pick-rates.md): the form takes 1 to
  // PACE_MAX (as the rooms tool), and asks back, without refusing, below `slow` or above what shelf pickers do with a basket
  // or a cart (a cart: more than 12 pieces a round, as the drawing tells them apart).
  const PACE_MAX = 1000, PACE_ASK = { slow: 15, basket: 150, cart: 300 };
  // Where the packing table stands on the front wall (roomCount packing): left is aisle 1's end, as the drawing has it.
  const SIDES = ["left", "middle", "right"], SHAPE = ["aisles", "bays", "widthM", "levels", "perShelf"];

  // ---------- the numbers ----------

  /** What the form takes, all from the count's LIMITS (nothing written here by hand). */
  function limitsOf(rc) {
    const L = rc.LIMITS, bay = rc.PILOT.bayLen;
    return { aisles: L.aisles, bays: L.bays, widthM: L.aisleWidthM, levels: L.levels, perShelf: L.productsPerShelf, bay, lengthM: [L.bays[0] * bay, L.bays[1] * bay] };
  }
  const clamp = (x, [lo, hi]) => Math.min(hi, Math.max(lo, x));
  const r1 = (x) => Math.round(x * 10) / 10;

  /**
   * A first room from the number of products: the smallest room of the form that holds them with a tenth to spare, aisle
   * width 1.5 m and 6 products to a shelf (the count's defaults), about 4 shelves high, aisles about as many as bays. With no
   * file, a middling room.
   */
  function guess(rc, products) {
    const L = limitsOf(rc), per0 = clamp(rc.PILOT.productsPerShelf, L.perShelf), width = clamp(1.5, L.widthM);
    if (!products) return { aisles: clamp(6, L.aisles), bays: clamp(8, L.bays), widthM: width, levels: clamp(4, L.levels), perShelf: per0 };
    const need = Math.ceil(products * 1.1);
    // Room for the ready changes where the limits allow it: an aisle more and a bay shorter.
    const lo = Math.min(L.bays[0] + 1, L.bays[1]), hi = Math.max(L.aisles[1] - 1, L.aisles[0]);
    const smallest = (levels, per) => {
      let best = null;
      for (let aisles = L.aisles[0]; aisles <= hi; aisles++) {
        const perBay = aisles * 2 * levels * per, bays = Math.max(lo, Math.ceil(need / perBay));
        if (bays > L.bays[1]) continue;
        const places = perBay * bays, score = places * (1 + 0.02 * Math.abs(aisles - bays));
        if (!best || score < best.score) best = { score, places, room: { aisles, bays, widthM: width, levels, perShelf: per } };
      }
      return best;
    };
    // Shop shelving is about 4 high: 4 shelves, fewer while the room would be more than twice what the products need, more when it is too small.
    const four = clamp(4, L.levels), down = [], up = [];
    for (let l = four; l >= L.levels[0]; l--) down.push(l);
    for (let l = four + 1; l <= L.levels[1]; l++) up.push(l);
    let pick = null;
    for (const l of down) { const b = smallest(l, per0); if (b) pick = b; if (b && b.places <= 2 * need) break; if (!b) break; }
    if (pick) return pick.room;
    for (let per = per0; per <= L.perShelf[1]; per++) for (const l of per === per0 ? up : [L.levels[1]]) { const b = smallest(l, per); if (b) return b.room; }
    return { aisles: L.aisles[1], bays: L.bays[1], widthM: width, levels: L.levels[1], perShelf: L.perShelf[1] };
  }

  /** The form's room -> roomCount's form. */
  const formOf = (rc, s) => ({ aisles: s.aisles, aisleLengthM: +(s.bays * rc.PILOT.bayLen).toFixed(1), aisleWidthM: s.widthM, levels: s.levels, productsPerShelf: s.perShelf, ...(s.packing && s.packing !== "middle" && { packing: s.packing }) });
  /** The room as the callback and the address give it: roomCount's form with what people carry (pieces on one round) and how
   * fast they pick (order lines one person picks in an hour); null: not said. */
  const roomOf = (rc, s) => ({ ...formOf(rc, s), carry: s.carry ?? null, pace: s.pace ?? null });
  const carryOf = (rc, s) => s.carry || rc.TOTE_UNITS;
  const placesIn = (s) => s.aisles * 2 * s.bays * s.levels * s.perShelf;
  /** The room after the change: the room now with what changes (change holds only the keys that differ). */
  const thenOf = (st) => { const t = { ...st.now }; for (const k of [...SHAPE, "packing"]) if (st.change[k] !== undefined) t[k] = st.change[k]; return t; };
  const changed = (st) => Object.keys(st.change).length > 0;

  /** One room in the address: aisles-length-width-shelves-perShelf in metres, then the unit and a letter for the products,
   * then what people carry (c24), their lines an hour (p72) and the packing table at an end (tl, tr) when said. */
  function encode(rc, s, tail) { return [s.aisles, +(s.bays * rc.PILOT.bayLen).toFixed(1), s.widthM, s.levels, s.perShelf, ...tail, ...(s.carry ? [`c${s.carry}`] : []), ...(s.pace ? [`p${s.pace}`] : []), ...(s.packing && s.packing !== "middle" ? [`t${s.packing[0]}`] : [])].join("-"); }
  /** The address back to a room, or null when it is not one the form can hold (whatever it says, nothing of it is shown). */
  function decode(rc, text) {
    const L = limitsOf(rc), x = /^(\d{1,3})-(\d{1,3}(?:\.\d)?)-(\d(?:\.\d{1,2})?)-(\d{1,2})-(\d{1,3})(?:-(m|ft))?(?:-([bfsuc]))?(?:-c(\d{1,3}))?(?:-p(\d{1,4}(?:\.\d)?))?(?:-t([lr]))?$/.exec(String(text || ""));
    if (!x) return null;
    const room = { aisles: +x[1], bays: Math.round(+x[2] / L.bay), widthM: +x[3], levels: +x[4], perShelf: +x[5], carry: x[8] ? +x[8] : null, pace: x[9] ? +x[9] : null, packing: x[10] === "l" ? "left" : x[10] === "r" ? "right" : "middle" };
    if (room.carry !== null && !(room.carry >= 1 && room.carry <= CARRY_MAX)) return null;
    if (room.pace !== null && !(room.pace >= 1 && room.pace <= PACE_MAX)) return null;
    const inside = (v, [lo, hi]) => Number.isInteger(v) && v >= lo && v <= hi;
    if (Math.abs(room.bays * L.bay - +x[2]) > 1e-6 || !inside(room.aisles, L.aisles) || !inside(room.bays, L.bays) || !inside(room.levels, L.levels) || !inside(room.perShelf, L.perShelf)) return null;
    if (!(room.widthM >= L.widthM[0] - 1e-9 && room.widthM <= L.widthM[1] + 1e-9)) return null;
    return { room, unit: x[6] || null, products: x[7] ? UNCODE[x[7]] : null };
  }

  /** The state from the address (?room=, ?then=), or a guess. note: the address had a room the form cannot read. unit: the guess from the browser. */
  function startState(rc, search, products, unit) {
    const p = parseSearch(search), now = p.room ? decode(rc, p.room) : null, then = now && p.then ? decode(rc, p.then) : null;
    const st = { unit: (now && now.unit) || unit || "m", now: now ? now.room : { ...guess(rc, products), carry: null, pace: null, packing: "middle" }, where: now && WHERE.includes(now.products) ? now.products : "unknown", change: {}, guessed: !now, note: "room" in p && !now };
    if (then) st.change = diffOf(st.now, then.room, then.products && then.products !== "unknown" && then.products !== "scattered" ? then.products : null);
    return st;
  }
  /** Feet where the browser says the United States, Liberia or Myanmar (and the page is not in Korean); metres everywhere else. */
  const unitOf = (locale, lang) => (lang !== "ko" && /^[a-z]{2,3}(-[a-z]{4})?-(us|lr|mm)(-|$)/i.test(String(locale || "")) ? "ft" : "m");
  function parseSearch(search) {
    const out = {};
    for (const part of String(search || "").replace(/^\?/, "").split("&")) {
      const at = part.indexOf("="), k = at < 0 ? part : part.slice(0, at);
      if (k === "room" || k === "then") try { out[k] = decodeURIComponent(part.slice(at + 1)); } catch (_) { out[k] = ""; }
    }
    return out;
  }
  function diffOf(now, then, products) {
    const c = {};
    for (const k of [...SHAPE, "packing"]) if ((then[k] ?? "middle") !== (now[k] ?? "middle")) c[k] = then[k];
    if (products) c.products = products;
    return c;
  }
  // the address with the room behind the # (never sent to the host); ?room= and ?then= of an older link go
  const addressWith = (rc, loc, st) => { const q = searchWith(rc, loc.search, st), at = q.search(/[?&]room=/); return `${loc.pathname || ""}${at > 0 ? q.slice(0, at) : ""}#${q.slice(at + 1)}`; };
  /** The query with this room in it; every other parameter is kept as it was. */
  function searchWith(rc, search, st) {
    const keep = String(search || "").replace(/^\?/, "").split("&").filter((p) => p && !/^(room|then)(=|$)/.test(p));
    keep.push(`room=${encode(rc, st.now, [st.unit, CODE[st.where]])}`);
    if (changed(st)) keep.push(`then=${encode(rc, { ...thenOf(st), carry: null, pace: null }, [st.change.products ? CODE[st.change.products] : "u"])}`);
    return "?" + keep.join("&");
  }

  // ---------- the file and the counts ----------

  /** The order file, read once: the days as the count wants them and the first day the comparison uses, for the drawing. */
  function readOrders(lab, orders) {
    if (!orders) return null;
    let items = orders.items;
    if (!items) {
      const t = lab.readTable(String(orders.text || ""), { columns: orders.columns, dateOrder: orders.dateOrder, keepBig: true });
      if (t.errors.length) return { error: t.errors[0] };
      items = t.items;
    }
    if (!items.length) return { error: "the file has no order rows" };
    const inputs = lab.rc.dayInputs(items);
    const split = orders.text && lab.splitDays ? lab.splitDays(String(orders.text), { which: "largest", columns: orders.columns, dateOrder: orders.dateOrder }) : null;
    let units = 0, count = 0, rows = 0;
    for (const os of inputs.ordersByDay.values()) for (const o of os) { count++; rows += o.lines.length; for (const l of o.lines) units += l.qty; }
    return onDay(lab, { items, inputs, split, products: inputs.products.length, days: inputs.days.length, rows, orders: count, unitsPerOrder: count ? units / count : null }, orders.day);
  }
  /** The file on the day of the drawing, the round and the pace: the one chosen in the answer, else (none, or not a day of
   * the file) the first day the comparison uses. paceDay: people's first day answered (orderDay plan), the day they count a pace on. */
  function onDay(lab, file, chosen) {
    const { inputs, split } = file, has = (d) => inputs.days.some((x) => x.day === d), given = chosen && has(chosen) ? chosen : null;
    const day = lab.rc.prepareDay(inputs, given || lab.rc.chooseDays(inputs, lab.rooms.DAYS).chosen[0].day);
    const ask = split && split.ok ? lab.dayPlan(split, {}).asks[0] : null, paceDay = given || (ask && has(ask.day) ? ask.day : inputs.days.length === 1 ? inputs.days[0].day : day.day);
    const lines = new Map();
    for (const [p, t] of day.all) lines.set(p, t.lines);
    return Object.assign(file, { day, paceDay, oneDay: !day.otherDays, lines, byCarry: null });
  }
  // The visitor's list (lw: listPlace.js listWhere) on room s: product -> place id; null: none, or it does not fit.
  const listOn = (lab, lw, s) => { const p = lw && lab.listOn(lw, formOf(lab.rc, s)); return p && p.ok ? p.list : null; };
  /** Where products stand in the count and the drawing: best sellers need other days; otherwise in no order. "I don't know" is
   * best sellers beside packing, as in people (question.js placesFor). */
  function placesFor(where, file) {
    if (file && !file.oneDay && (where === "beside-packing" || where === "unknown")) return { rule: "sellers" };
    if (file && !file.oneDay && where === "fronts") return { rule: "fronts" };
    return { rule: "scattered", seed: 1 };
  }
  const whereCounted = (st, file) => (file && file.oneDay ? "scattered" : st.where);

  /** Both rooms counted for the drawing and the fit lines (countRoom only: fast enough for every key press). */
  function countBoth(lab, st, file, lw = null) {
    const rc = lab.rc, now = formOf(rc, st.now), then = formOf(rc, thenOf(st));
    if (!file) return { now: { places: placesIn(st.now), room: now }, then: { places: placesIn(thenOf(st)), room: then } };
    const list = listOn(lab, lw, st.now), pl = list ? { rule: "given", list } : placesFor(st.where, file), day = file.day, a = rc.countRoom(now, day, pl), to = st.change.products;
    const carried = (pl.rule === "scattered" || list) && a.ok; // carried over in their order along the walk (compareRooms)
    let b;
    // The table moved: the products stay on their shelves (roomCount compareRooms, a list of the places of the room now).
    if (st.change.packing && a.ok) {
      const pl0 = rc.placesOf(a.room, a.geometry), list = {};
      for (const [p, s] of a.slotOf) list[p] = pl0.locs[Math.floor(s / a.room.productsPerShelf)].id;
      b = rc.countRoom(then, day, { rule: "given", list });
    } else
    // closed up as the rooms tool closes them up (roomCount closeUpOf: the products nobody ordered spread between the ordered ones)
    if (to === "closed-up") b = carried ? rc.countRoom(then, day, pl, rc.closeUpOf(a)) : rc.countRoom(then, day, pl);
    else if (to) b = rc.countRoom(then, day, placesFor(to, file));
    else b = carried ? rc.countRoom(then, day, pl, { slotOf: a.slotOf }) : rc.countRoom(then, day, pl);
    return { now: { places: a.fit.places, room: now, count: a, pl }, then: { places: b.fit.places, room: then, count: b }, list: !!list };
  }

  /** The first line of the rooms tool for the two rooms (rooms.js compare, roomWords.js render): slower, so asked after a pause. */
  function lineOf(lab, lang, st, file, lw = null) {
    const w = lab.roomWords.words(lang, { page: true }), unit = st.unit;
    const spec = (s) => ({ aisles: s.aisles, length: `${+(s.bays * lab.rc.PILOT.bayLen).toFixed(1)}m`, width: `${s.widthM}m`, shelves: s.levels, perShelf: s.perShelf, ...(s.packing && s.packing !== "middle" && { packing: s.packing }) });
    try {
      // How fast people pick goes with the room now (the same people after the change): seconds a pick from the first day there.
      // "I don't know" as drawn and played (best sellers beside packing); with those moved there, from products in no order (lineSaid).
      const listed = listOn(lab, lw, st.now) && { where: lw.where, numbering: lw.numbering }, sellers = !listed && !file.oneDay && st.where === "unknown", worth = sellers && st.change.products === "beside-packing" && Object.keys(st.change).length === 1;
      const now = lab.rooms.readRoom({ ...spec(st.now), products: worth ? "scattered" : sellers ? "beside-packing" : whereCounted(st, file), unit, ...(st.now.pace && !worth && { pace: st.now.pace }) }); // the walk does not move with a pace
      const t = thenOf(st), all = spec(t), then = {};
      if (st.change.aisles !== undefined) then.aisles = all.aisles;
      if (st.change.bays !== undefined) then.length = all.length;
      if (st.change.widthM !== undefined) then.width = all.width;
      if (st.change.levels !== undefined) then.shelves = all.shelves;
      if (st.change.perShelf !== undefined) then.perShelf = all.perShelf;
      if (st.change.products) then.products = st.change.products;
      if (st.change.packing) then.packing = st.change.packing;
      // What people carry goes to the count as toteUnits (not chosen: the count's own tote); d.toteUnits says what was counted.
      const carry = st.now.carry || null;
      const d = lab.rooms.compare(file.inputs, now, lab.rooms.readRoom({ ...then, unit }, now), { toteUnits: carry, paceDay: file.paceDay, ...listed });
      const notCarried = carry !== null && d.toteUnits !== carry;
      const assumed = worth && !d.refused && d.rules[0];
      if (assumed) return { kind: "assumed", text: null, assumed: { verdict: assumed.verdict, pct: w.pct(assumed.pct.mean), min: w.about(w.minutes(assumed.minutes.mean)),
        range: assumed.bySeed ? w.seedRange(w, assumed.bySeed) : w.pct(assumed.pct.mean) }, notCarried };
      if (d.refused) { const f = d.refused.fit; return { kind: "refused", text: f.holds ? w.refusedBuilding(w, d.refused.which, f, f.change, d.unit) : w.refusedHolds(w, d.refused.which, f, f.change, d.unit) }; }
      return { kind: d.verdict, text: lab.roomWords.render(d, { page: true }, lang).answer, notCarried };
    } catch (e) {
      if (e instanceof lab.rooms.RoomError) return { kind: "refused", text: lab.roomWords.errorWords(e, lang, { page: true }) };
      throw e;
    }
  }

  /** The line's words: the rooms tool's answer, or for an assumed room what was assumed and what the change is worth without it. */
  function lineSaid(W, r) {
    if (!r.assumed) return r.text;
    const a = r.assumed, worth = a.verdict === "less" || a.verdict === "more" ? W.assumed[a.verdict](a.pct, a.min) : a.verdict === "unclear" ? W.assumed.unclear(a.range) : W.assumed.same;
    return `${W.assumed.now} ${worth}`;
  }

  // ---------- the ready changes ----------

  /** The three ready changes of the design, each as the change it fills in, or null where the room cannot take it. */
  function readyOf(rc, st, file) {
    const L = limitsOf(rc), n = st.now;
    const aisle = n.aisles < L.aisles[1] && n.bays > L.bays[0] ? { aisles: n.aisles + 1, bays: n.bays - 1 } : null;
    const wider = n.widthM < L.widthM[1] - 1e-9 ? { widthM: r1(Math.min(L.widthM[1], n.widthM + 0.5)) } : null;
    // Best sellers need other days of the file; with one day (or best sellers there already) the products closed up instead.
    const sellers = file && !file.oneDay && st.where !== "beside-packing";
    // The table moved, alone (the count refuses it together with a change of the shelves): to aisle 1's end, or back to the middle.
    const end = (n.packing ?? "middle") === "middle";
    return [{ id: "aisle", change: aisle }, { id: "wider", change: wider }, { id: sellers ? "sellers" : "closedUp", change: file ? { products: sellers ? "beside-packing" : "closed-up" } : null },
      { id: end ? "tableEnd" : "tableMiddle", change: { packing: end ? "left" : "middle" } }];
  }
  const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

  // ---------- the drawing ----------

  /**
   * The plan from above, to scale, in metres: thick walls, the shelf runs with their bays (each face shaded by how often its
   * products are ordered) and a shadow for their height, the aisles numbered, the measures written as on a plan, packing in
   * front with somebody at the table, the picker in an aisle with what they carry, a bar of 1 m (5 or 3 ft in feet) in the
   * margin left of packing, and one round of the file as a line. view: the scale both drawings share (viewOf) with len(m) for
   * the measures, the unit, and the width of the word "Packing" in letters (em: it is written only where it fits the walls). All geometry is the count's own
   * (roomCount geometryOf, placesOf, tripPath): the picture is the room that is counted.
   */
  function drawingOf(rc, form, count, file, view, round) {
    const { room } = rc.normalizeRoom(form), g = rc.geometryOf(room), B = rc.PILOT, d = B.faceDepth, w = room.aisleWidthM, fs = view.font;
    const ox = (view.W - g.widthM) / 2, oy = view.D - g.depthM - 0.5; // packing to the front (the bottom), centred across
    const value = new Map(); // "aisle side bay" -> how often its products are ordered
    if (count && count.ok && count.slotOf && file) {
      const pl = rc.placesOf(room, g), per = room.productsPerShelf;
      for (const [p, s] of count.slotOf) {
        const id = pl.locs[Math.floor(s / per)].id.split("-"), k = `${+id[0] - 1} ${id[1]} ${+id[2] - 1}`;
        value.set(k, (value.get(k) || 0) + (file.lines.get(p) || 0));
      }
    }
    const faces = [], runs = [], y0 = oy + g.rackX0, len = room.bays * B.bayLen;
    for (let i = 0; i < room.aisles; i++) for (const side of ["N", "S"]) {
      const x = ox + (side === "N" ? g.rows[i] - w / 2 - d : g.rows[i] + w / 2);
      runs.push({ x, y: y0, w: d, h: len });
      for (let b = 0; b < room.bays; b++) { const k = `${i} ${side} ${b}`; faces.push({ x, y: y0 + b * B.bayLen, w: d, h: B.bayLen, v: value.has(k) ? value.get(k) : null }); }
    }
    const front = oy + g.rackX1 + B.frontCross, io = ox + g.ioZ, tableW = Math.min(2.4, g.widthM / 3), at = (p) => [ox + p[0], oy + p[1]];
    const table = { x: Math.min(Math.max(io - tableW / 2, ox + 0.2), ox + g.widthM - 0.2 - tableW), y: front + 2, w: tableW, h: 0.8 }; // at an end, inside the walls
    // The round: from the table to the front cross aisle, through the aisles, and back (its metres are the count's, legs at packing included).
    const route = round && round.points.length ? [[io, table.y], ...round.points.map(at), [io, table.y]] : null;
    const stand = route && round.at.length ? at(round.at[0]) : [ox + g.rows[Math.max(0, g.ioRow)], y0 + len * 0.45];
    const m = view.m, wall = Math.max(0.15, fs * 0.35), in0 = ox + wall / 2 + 0.1, in1 = ox + g.widthM - wall / 2 - 0.1, lw = fs * (view.em || 4);
    // "Packing" beside the table, else above it on either side of the way in, where it stays inside the walls; else left out.
    const label = [[table.x - 0.4, table.y + 0.4 + fs * 0.35, "end"], [table.x + table.w + 0.4, table.y + 0.4 + fs * 0.35, "start"], [io - 0.25, table.y - 0.35, "end"], [io + 0.25, table.y - 0.35, "start"]]
      .map(([x, y, anchor]) => ({ x, y, anchor })).find((l) => l.y - fs >= front && (l.anchor === "end" ? l.x - lw >= in0 : l.x + lw <= in1)) || null;
    // The bar in the margin left of packing (the measure of the aisles stands higher up), its end at the wall: 5 ft where it fits, else 3.
    const left = ox - wall / 2 - 0.25, ft = view.unit === "ft" ? (5 * FT <= left - 0.1 ? 5 : 3) : 0, bar = { x: left - (ft ? ft * FT : 1), y: oy + g.depthM - 0.35, len: ft ? ft * FT : 1, ft };
    const dims = [
      { x1: ox, y1: oy - 0.2 - 1.9 * fs, x2: ox + g.widthM, y2: oy - 0.2 - 1.9 * fs, text: view.len(g.widthM) },
      { x1: ox - m * 0.45, y1: y0, x2: ox - m * 0.45, y2: y0 + len, text: view.len(len) },
      { x1: ox + g.widthM + m * 0.45, y1: oy, x2: ox + g.widthM + m * 0.45, y2: oy + g.depthM, text: view.len(g.depthM) },
    ];
    return {
      W: view.W, D: view.D, walls: { x: ox, y: oy, w: g.widthM, h: g.depthM }, wall, faces, runs, shaded: value.size > 0,
      strip: { x: ox, y: front, w: g.widthM, h: B.packDepth }, table, packer: { x: io, y: table.y + table.h + 0.35, carry: 0 },
      person: { x: stand[0], y: stand[1], carry: view.carry || rc.TOTE_UNITS }, route, stops: route ? round.at.map(at) : [],
      // The aisle numbers outside the back wall, over each aisle: no round passes there.
      nums: g.rows.map((z, i) => ({ x: ox + z, y: oy - wall - 0.12, text: String(i + 1) })), dims,
      bar, label, font: fs,
    };
  }
  /** The shared view of both drawings: one scale, the larger of the two rooms, with room around it for the measures. */
  function viewOf(rc, forms) {
    const gs = forms.map((f) => rc.geometryOf(rc.normalizeRoom(f).room)), w = Math.max(...gs.map((g) => g.widthM)), d = Math.max(...gs.map((g) => g.depthM));
    const font = Math.max(w, d) / 26, m = 0.4 + 3.2 * font; // the measure lines and their numbers beside the walls, the aisle numbers above
    return { W: w + 2 * m, D: d + m + 0.5, m, font };
  }

  // ---------- one round ----------

  /**
   * The way one round goes: roomCount's tripLength (the least walk over the aisles with stops, both sweeps, each aisle
   * entered and left by the front or the back cross aisle) with the choices kept, so the way can be drawn. stops: Map
   * aisle -> [least x, most x]. -> { points: [[z, x], ...] from packing's row in the front cross aisle and back, length }.
   * test_ask_room.js holds its length to tripLength's on every trip of the example and of five days.
   */
  function tripPath(stops, g) {
    const aisles = [...stops.keys()].sort((a, b) => a - b), cross = g.ioRow >= 0, n = aisles.length, cx0 = g.frontX, cx1 = g.backX;
    let best = Infinity, way = null;
    for (let dir = 0; dir < 2; dir++) {
      let dp0 = Infinity, dp1 = Infinity, prev = -1;
      const order = [], from = []; // from[k][exit]: the entry that gave the least
      for (let k = 0; k < n; k++) {
        const a = aisles[dir === 0 ? k : n - 1 - k], z = g.rows[a], st = stops.get(a);
        let next0 = Infinity, next1 = Infinity;
        const pick = [0, 0];
        for (let exit = 0; exit < 2; exit++) for (let entry = 0; entry < 2; entry++) {
          let total;
          if (k === 0) total = entry === 0 ? Math.abs(z - g.ioZ) : cross ? g.span + Math.abs(z - g.ioZ) : Infinity;
          else total = (entry === 0 ? dp0 : dp1) + Math.abs(z - g.rows[prev]);
          total += entry !== exit ? g.span : entry === 0 ? 2 * Math.abs(st[0] - cx0) : 2 * Math.abs(st[1] - cx1);
          if (exit === 0) { if (total < next0) { next0 = total; pick[0] = entry; } } else if (total < next1) { next1 = total; pick[1] = entry; }
        }
        dp0 = next0; dp1 = next1; prev = a; order.push(a); from.push(pick);
      }
      const back = Math.abs(g.ioZ - g.rows[prev]), e0 = dp0 + back, e1 = cross ? dp1 + back + g.span : Infinity;
      const end = Math.min(e0, e1);
      if (end < best - 1e-6) { best = end; way = { order, from, last: e0 <= e1 ? 0 : 1 }; }
    }
    if (!way) return { points: [], length: best };
    const exits = new Array(n), entries = new Array(n);
    exits[n - 1] = way.last;
    for (let k = n - 1; k >= 0; k--) { entries[k] = way.from[k][exits[k]]; if (k) exits[k - 1] = entries[k]; }
    const X = (e) => (e === 0 ? cx0 : cx1), pts = [[g.ioZ, cx0]];
    if (entries[0] === 1) pts.push([g.ioZ, cx1]);
    way.order.forEach((a, k) => {
      const z = g.rows[a], st = stops.get(a);
      pts.push([z, X(entries[k])]);
      if (entries[k] === exits[k]) pts.push([z, entries[k] === 0 ? st[0] : st[1]], [z, X(exits[k])]);
      else pts.push([z, X(exits[k])]);
    });
    if (exits[n - 1] === 1) pts.push([g.ioZ, cx1]);
    pts.push([g.ioZ, cx0]);
    let length = 0;
    for (let i = 1; i < pts.length; i++) length += Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]);
    return { points: pts, length };
  }

  /** The trips of the day with what one person carries (prepared once for each number, as the count's trips depend on it). */
  function dayFor(lab, file, carry, on = file.day.day) {
    const n = carry || lab.rc.TOTE_UNITS, k = `${on} ${n}`;
    if (!file.byCarry) file.byCarry = new Map([[`${file.day.day} ${lab.rc.TOTE_UNITS}`, file.day]]);
    if (!file.byCarry.has(k)) file.byCarry.set(k, lab.rc.prepareDay(file.inputs, on, { toteUnits: n }));
    return file.byCarry.get(k);
  }
  /** The stops of one trip in a counted room: aisle -> [least x, most x] of its products' places. */
  function stopsOf(rc, count, day, trip) {
    const room = count.room, pl = rc.placesOf(room, count.geometry), per = room.productsPerShelf, stops = new Map(), at = [];
    for (const [k] of trip) for (const l of day.orders[k].lines) {
      const s = count.slotOf.get(l.sku), loc = s === undefined ? null : pl.locs[Math.floor(s / per)];
      if (!loc) return null;
      const x = stops.get(loc.aisle);
      if (!x) stops.set(loc.aisle, [loc.x, loc.x]); else { if (loc.x < x[0]) x[0] = loc.x; if (loc.x > x[1]) x[1] = loc.x; }
      at.push([count.geometry.rows[loc.aisle], loc.x]);
    }
    return { stops, at };
  }
  /**
   * One real round of the file to draw: among the trips made of whole orders (none cut into pieces), the one of middling
   * length in this room (lowest number on a tie), so the same room and file give the same round. trip: draw that trip
   * instead (the changed room shows the round of the room as it is). -> { trip, orders, metres (with the legs at packing, as
   * the count walks them), points, at } or null (the room does not hold the products, or every trip cuts an order).
   */
  function roundOf(lab, count, file, carry, trip) {
    const rc = lab.rc;
    if (!count || !count.ok || !count.slotOf || !file) return null;
    const day = dayFor(lab, file, carry), g = count.geometry, whole = (t) => t.every(([k, at, n]) => at === 0 && n === day.orders[k].units);
    const one = (i) => { const s = stopsOf(rc, count, day, day.trips[i]); if (!s) return null; const p = tripPath(s.stops, g); return { trip: i, orders: day.trips[i].length, metres: p.length + g.legsM, points: p.points, at: s.at }; };
    if (trip !== undefined && trip !== null) return trip < day.trips.length ? one(trip) : null;
    const ways = [];
    for (let i = 0; i < day.trips.length && ways.length < 4000; i++) if (whole(day.trips[i])) { const s = stopsOf(rc, count, day, day.trips[i]); if (s) ways.push([rc.tripLength(s.stops, g), i]); }
    if (!ways.length) return null;
    ways.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return one(ways[(ways.length - 1) >> 1][1]);
  }

  // ---------- the words ----------

  /** The fit line under a drawing: places, the file's products, and what would hold them. */
  function fitLine(W, w, unit, room, file) {
    const R = W, n = (x) => w.num(x);
    if (!file || file.error) return R.fit.noFile(n(room.places));
    const f = room.count.fit;
    if (f.spare > 0) return R.fit.spare(n(f.places), n(f.products), n(f.spare));
    if (f.spare === 0) return R.fit.exact(n(f.places));
    const best = room.count.change && room.count.change.best, fix = !best ? R.fix.none
      : best.key === "aisles" ? R.fix.aisles(best.to - best.from) : best.key === "levels" ? R.fix.levels(best.to - best.from) : R.fix.length(w.len(best.to - best.from, unit));
    return `${R.fit.short(n(f.places), n(f.products), n(-f.spare))} ${fix}`;
  }
  const floorLine = (W, w, unit, rc, form) => { const g = rc.geometryOf(rc.normalizeRoom(form).room); return W.floor(w.len(g.widthM, unit), w.len(g.depthM, unit)); };
  /** How the shades are to be read, by where products stand in the drawing. */
  function shadesLine(W, st, file, then, listed) {
    if (!file || file.error) return W.shades.none;
    if (then && st.change.products === "closed-up") return W.shades.closedUp;
    if (listed && !(then && st.change.products)) return W.shades.list;
    const where = then && st.change.products ? st.change.products : whereCounted(st, file);
    return where === "beside-packing" ? W.shades.sellers : where === "fronts" ? W.shades.fronts : where === "unknown" ? W.shades.unknown : W.shades.scattered;
  }
  const valueText = (key, s, unit, w) => (key === "length" ? lengthText(s.bays, unit) : key === "width" ? widthText(s.widthM, unit) : String(key === "levels" ? s.levels : key === "perShelf" ? s.perShelf : s.aisles));
  const lengthText = (bays, unit) => { const m = bays * 1.2; return unit === "ft" ? String(r1(m / FT)) : String(+m.toFixed(1)); };
  const widthText = (m, unit) => (unit === "ft" ? String(r1(m / FT)) : String(+m.toFixed(2)));

  /** A typed value -> the form's number, or null; length to whole bays (said back when that moves it). */
  function readValue(rc, key, raw, unit) {
    const L = limitsOf(rc), t = String(raw).trim().replace(",", "."), x = Number(t);
    if (!/^\d+(\.\d+)?$/.test(t) || !Number.isFinite(x)) return null;
    if (key === "length") { const bays = Math.round((unit === "ft" ? x * FT : x) / L.bay); return bays >= L.bays[0] && bays <= L.bays[1] ? { bays } : null; }
    if (key === "width") { const m = Math.round((unit === "ft" ? x * FT : x) * 100) / 100; return m >= L.widthM[0] - 1e-9 && m <= L.widthM[1] + 1e-9 ? { widthM: m } : null; }
    const lim = key === "aisles" ? L.aisles : key === "levels" ? L.levels : L.perShelf;
    return Number.isInteger(x) && x >= lim[0] && x <= lim[1] ? { [key === "aisles" ? "aisles" : key]: x } : null;
  }
  /** One step of the + and - buttons: an aisle, a shelf bay, 0.1 m of width, a shelf, a product. */
  function stepped(rc, key, s, dir) {
    const L = limitsOf(rc);
    if (key === "length") return { bays: clamp(s.bays + dir, L.bays) };
    if (key === "width") return { widthM: r1(clamp(s.widthM + dir * 0.1, L.widthM)) };
    if (key === "aisles") return { aisles: clamp(s.aisles + dir, L.aisles) };
    if (key === "levels") return { levels: clamp(s.levels + dir, L.levels) };
    return { perShelf: clamp(s.perShelf + dir, L.perShelf) };
  }
  function rangeText(rc, key, unit, w) {
    const L = limitsOf(rc);
    if (key === "length") return [w.len(L.lengthM[0], unit), w.len(L.lengthM[1], unit)];
    if (key === "width") return [w.len(L.widthM[0], unit), w.len(L.widthM[1], unit)];
    const lim = key === "aisles" ? L.aisles : key === "levels" ? L.levels : L.perShelf;
    return [String(lim[0]), String(lim[1])];
  }

  /**
   * Everything the part shows, from the state: pure, so the test can ask every state in both languages. st is the state as
   * shown: with "What if" closed its change is empty.
   * -> { now: { fit, floor, shades, round, drawing, places }, then: {...}, ready, cannot, oneDay, intro, carry }
   */
  function modelOf(lab, W, lang, st, file, lw = null) {
    const rc = lab.rc, w = lab.roomWords.words(lang), unit = st.unit, ok = file && !file.error ? file : null, both = countBoth(lab, st, ok, lw);
    // the width of "Packing" in em, roughly (a Hangul letter one em, a space 0.3, the rest 0.58: on the wide side)
    const em = [...W.key.packing].reduce((n, c) => n + (c.charCodeAt(0) > 0x2e80 ? 1 : c === " " ? 0.3 : 0.58), 0);
    const view = { ...viewOf(rc, [both.now.room, both.then.room]), carry: st.now.carry, len: (m) => w.len(m, unit), unit, em };
    // One real round of the file, the same trip in both rooms.
    const carry = carryOf(rc, st.now), rNow = ok ? roundOf(lab, both.now.count, ok, carry) : null;
    const rThen = !rNow ? null : changed(st) ? roundOf(lab, both.then.count, ok, carry, rNow.trip) : rNow;
    const roundText = (x, r, then) => (r ? (then ? W.roundThen(w.len(r.metres, unit)) : W.round(r.orders, w.num(r.orders), w.len(r.metres, unit))) : ok && x.count.ok && !then ? W.roundNone : "");
    const side = (x, then, r) => {
      const round = roundText(x, r, then), picture = W.picture(w.num(x.places), x.room.aisles, w.len(x.room.aisleLengthM, unit), w.len(x.room.aisleWidthM, unit), x.room.levels);
      // short of places: the count's smallest change, as the form's own numbers, and the words of its button
      const best = ok && !x.count.fit.holds && x.count.change && x.count.change.best, k = best && best.to - best.from;
      const fix = !best || !["aisles", "levels", "aisleLengthM"].includes(best.key) ? null : { set: best.key === "aisleLengthM" ? { bays: Math.round(best.to / rc.PILOT.bayLen) } : { [best.key]: best.to },
        text: best.key === "aisleLengthM" ? W.makeRoom.length(w.len(k, unit)) : W.makeRoom[best.key](k) };
      return { fit: fitLine(W, w, unit, x, ok), floor: floorLine(W, w, unit, rc, x.room), shades: shadesLine(W, st, ok, then, both.list), round, drawing: drawingOf(rc, x.room, x.count, ok, view, r),
        holds: !ok || x.count.fit.holds, fix, places: x.places, picture: round ? `${picture} ${round}` : picture };
    };
    return {
      intro: file && file.error ? W.unread(file.error) : ok ? (st.guessed ? W.guessed(w.num(ok.products)) : W.yours(w.num(ok.products))) : W.noFile,
      note: st.note ? W.addressNote : null, cannot: W.cannot, oneDay: ok && ok.oneDay ? W.whereOneDay : null, askWhere: !!ok && !ok.oneDay,
      now: side(both.now, false, rNow), then: side(both.then, true, rThen), ready: readyOf(rc, st, ok).map((r) => ({ ...r, text: W.ready[r.id], pressed: !!r.change && changed(st) && same(r.change, st.change) })),
      productsThen: st.change.products ? W.productsThen[st.change.products] : st.change.packing ? W.tableThen[st.change.packing] : null, changed: changed(st),
      range: Object.fromEntries(KEYS.map((k) => [k, rangeText(rc, k, unit, w)])),
      values: { now: Object.fromEntries(KEYS.map((k) => [k, valueText(k, st.now, unit)])), then: Object.fromEntries(KEYS.map((k) => [k, valueText(k, thenOf(st), unit)])) },
      counted: w.counted, carry: carryModel(W, w, rc, st, ok), packing: st.now.packing ?? "middle",
      pace: paceModel(W, w, lab, st, ok, both.now), // the room people play ("I don't know" included), on the day they count a pace
    };
  }

  /**
   * The question how fast people pick: the lines an hour said (or null), the room's own as the field's placeholder (the
   * simulation's pace in this room with this carrier, lab/lib/pace.js: what is counted when nothing is said), and a question
   * back when the number is far from what shelf pickers do or beyond what this room can give (said, never refused here; the
   * people count refuses the second in its own words).
   */
  function paceModel(W, w, lab, st, file, now) {
    const P = W.pace, asked = st.now.pace ?? null, carry = carryOf(lab.rc, st.now), day = file && now.count && now.count.ok && dayFor(lab, file, carry, file.paceDay);
    const count = day && lab.rc.countRoom(now.room, day, now.pl), here = count && count.ok && count.walking ? lab.pace.paceHere(day, count, carry) : null;
    const slowSec = here && asked !== null ? (3600 / asked - here.parts.perLine) / here.parts.shelf : 0; // seconds a pick it leaves
    const ask = asked === null ? null
      : here && asked > here.hi + 1e-9 ? P.roomHigh(w.num(asked), w.num(Math.floor(here.hi)))
      : here && asked < here.lo - 1e-9 ? P.roomLow(w.num(asked), w.num(Math.ceil(here.lo)))
      : here && slowSec > lab.pace.PICK_SEC.slow ? P.slowPick(w.num(asked), w.num(Math.round(slowSec)))
      : asked < PACE_ASK.slow ? P.slow(w.num(asked))
      : carry > 12 ? (asked > PACE_ASK.cart ? P.fastCart(w.num(asked)) : null) : asked > PACE_ASK.basket ? P.fastBasket(w.num(asked)) : null;
    // what one line is: a row of the file, whatever its quantity (a visitor counts picks, orders or pieces)
    return { value: asked, own: here ? Math.round(here.own) : null, placeholder: here ? P.about(w.num(Math.round(here.own))) : "", ask, lines: file ? P.lines(w.num(file.rows), w.num(file.orders)) : "",
      lo: here ? Math.ceil(here.lo) : null, hi: here ? Math.floor(here.hi) : null };
  }

  /** The question what people carry: each choice with its shoe boxes and, with a file, about how many of its orders that is. */
  function carryModel(W, w, rc, st, file) {
    const C = W.carry, per = file && file.unitsPerOrder, chosen = st.now.carry;
    const orders = (n) => (!per ? null : n / per < 0.75 ? C.lessThanOrder : n / per < 1.5 ? C.oneOrder : C.orders(w.num(Math.round(n / per))));
    const choices = CARRY.map((c) => ({ id: c.id, units: c.units, text: C[c.id], holds: c.units ? C.holds(c.units) : null, orders: c.units ? orders(c.units) : null,
      checked: c.units ? chosen === c.units : !!chosen && !CARRY.some((x) => x.units === chosen) }));
    return { choices, other: chosen && !CARRY.some((x) => x.units === chosen) ? chosen : null, otherOrders: chosen ? orders(chosen) : null,
      note: chosen ? null : C.unanswered(rc.TOTE_UNITS), perOrder: per ? C.perOrder(w.num(Math.round(per * 10) / 10)) : null };
  }

  // ---------- the elements ----------

  function maker(doc) {
    return function el(tag, attrs) {
      const node = doc.createElement(tag);
      for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined && v !== false) node.setAttribute(k, v === true ? "" : String(v));
      for (let i = 2; i < arguments.length; i++) {
        const c = arguments[i];
        for (const x of Array.isArray(c) ? c.flat(Infinity) : [c]) if (x !== null && x !== undefined && x !== false) node.appendChild(typeof x === "string" ? doc.createTextNode(x) : x);
      }
      return node;
    };
  }
  const fix = (x) => String(Math.round(x * 1000) / 1000);
  /** A boolean attribute on or off (disabled, hidden), as the property and as the attribute. */
  function flag(node, name, on) { node[name] = on; if (on) node.setAttribute(name, ""); else node.removeAttribute(name); }
  function svgOf(doc, dr, label, W) {
    const s = (tag, attrs, ...kids) => { const n = doc.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, typeof v === "number" ? fix(v) : v); for (const c of kids) n.appendChild(typeof c === "string" ? doc.createTextNode(c) : c); return n; };
    const peak = Math.max(1, ...dr.faces.map((f) => f.v || 0)), fs = dr.font, t = fs * 0.3;
    // Five shades: how often a bay's products are ordered, against the busiest bay (square root, so the few top sellers do not wash out the rest).
    const shade = (f) => (f.v === null ? (dr.shaded ? "rm-face rm-empty" : "rm-face") : `rm-face rm-s${Math.min(4, Math.floor(4.999 * Math.sqrt(f.v / peak)))}`);
    const rect = (cls, r, more) => s("rect", { class: cls, x: r.x, y: r.y, width: r.w, height: r.h, ...more });
    // The shelf uprights: a line across each run at every bay.
    const uprights = dr.runs.map((r) => { let p = ""; for (let y = r.y; y <= r.y + r.h + 1e-6; y += 1.2) p += `M${fix(r.x)} ${fix(y)}h${fix(r.w)}`; return p; }).join("");
    const dim = (m) => {
      const v = m.x1 === m.x2, tick = fs * 0.35, mx = (m.x1 + m.x2) / 2, my = (m.y1 + m.y2) / 2;
      const ticks = v ? `M${fix(m.x1 - tick)} ${fix(m.y1)}h${fix(2 * tick)}M${fix(m.x2 - tick)} ${fix(m.y2)}h${fix(2 * tick)}` : `M${fix(m.x1)} ${fix(m.y1 - tick)}v${fix(2 * tick)}M${fix(m.x2)} ${fix(m.y2 - tick)}v${fix(2 * tick)}`;
      const right = v && m.x1 > dr.walls.x + dr.walls.w, tx = v ? (right ? m.x1 + fs * 1.05 : m.x1 - fs * 0.3) : mx, ty = v ? my : m.y1 - fs * 0.3;
      return s("g", { class: "rm-dim" }, s("path", { d: `M${fix(m.x1)} ${fix(m.y1)}L${fix(m.x2)} ${fix(m.y2)}${ticks}`, "stroke-width": fs * 0.06 }),
        s("text", { x: tx, y: ty, "font-size": fs, "text-anchor": "middle", ...(v && { transform: `rotate(-90 ${fix(tx)} ${fix(ty)})` }) }, m.text));
    };
    const p = dr.person, b = dr.bar;
    return s("svg", { viewBox: `0 0 ${fix(dr.W)} ${fix(dr.D)}`, role: "img", "aria-label": label, class: "rm-plan", preserveAspectRatio: "xMidYMid meet" },
      rect("rm-floor", dr.walls), rect("rm-strip", dr.strip),
      s("g", { class: "rm-shadow" }, ...dr.runs.map((r) => rect("", { x: r.x + t, y: r.y + t, w: r.w, h: r.h }))),
      s("g", {}, ...dr.faces.map((f) => rect(shade(f), f))),
      s("path", { class: "rm-upright", d: uprights, "stroke-width": fs * 0.05 }),
      s("g", { class: "rm-rack" }, ...dr.runs.map((r) => rect("", r, { "stroke-width": fs * 0.06 }))),
      s("g", { class: "rm-num" }, ...dr.nums.map((n) => s("text", { x: n.x, y: n.y, "font-size": fs * 0.85, "text-anchor": "middle" }, n.text))),
      rect("rm-table", dr.table, { rx: 0.08 }),
      ...(dr.label ? [s("text", { class: "rm-label rm-pack", x: dr.label.x, y: dr.label.y, "font-size": fs, "text-anchor": dr.label.anchor }, W.key.packing)] : []),
      ...(dr.route ? [s("polyline", { class: "rm-route", points: dr.route.map(([x, y]) => `${fix(x)},${fix(y)}`).join(" "), "stroke-width": fs * 0.16 }),
        s("g", { class: "rm-stop" }, ...dr.stops.map(([x, y]) => s("circle", { cx: x, cy: y, r: fs * 0.2 })))] : []),
      personOf(s, dr.packer, "rm-person rm-packer"), personOf(s, p, "rm-person rm-picker"),
      s("g", { class: "rm-bar" }, s("rect", { x: b.x, y: b.y - 0.06, width: b.len, height: 0.12 }), s("text", { class: "rm-label", x: b.x + b.len, y: b.y - 0.25, "font-size": fs, "text-anchor": "end" }, b.ft ? W.key.feet(b.ft) : W.key.metre)),
      rect("rm-wall", { x: dr.walls.x - dr.wall / 2, y: dr.walls.y - dr.wall / 2, w: dr.walls.w + dr.wall, h: dr.walls.h + dr.wall }, { "stroke-width": dr.wall }),
      ...dr.dims.map(dim));
  }

  /** A person to scale (shoulders 0.48 m) from above, with what they carry before them: a basket, a crate or a cart (0.55 x 0.95 m). */
  function personOf(s, p, cls) {
    const n = p.carry, [w, h] = n <= 6 ? [0.42, 0.3] : n <= 12 ? [0.6, 0.4] : [0.55, 0.95];
    return s("g", { class: cls }, ...(n ? [s("rect", { class: "rm-carrier", x: p.x - w / 2, y: p.y - 0.18 - h, width: w, height: h, rx: 0.05 })] : []),
      s("ellipse", { cx: p.x, cy: p.y, rx: 0.24, ry: 0.14 }), s("circle", { cx: p.x, cy: p.y, r: 0.1, class: "rm-head" }));
  }

  /** Load a script or a stylesheet beside this file once (the page's CSP allows only its own files). */
  const HERE = typeof document !== "undefined" && document.currentScript && document.currentScript.src;
  function beside(doc, name, tag) {
    if (!HERE) return Promise.resolve();
    const href = new URL(name, HERE).href;
    return new Promise((done, fail) => {
      const n = doc.createElement(tag);
      if (tag === "link") { n.setAttribute("rel", "stylesheet"); n.setAttribute("href", href); } else n.setAttribute("src", href);
      n.addEventListener("load", () => done()); n.addEventListener("error", () => fail(Error(href)));
      doc.head.appendChild(n);
    });
  }

  /**
   * Shows the part in `element`. Returns { state(), payload(), settle() }: settle() resolves when the line of the rooms tool
   * for the present numbers is shown (for the checks).
   */
  function mount(element, orders, options) {
    const o = options || {}, doc = o.document || element.ownerDocument || (typeof document !== "undefined" ? document : null), el = maker(doc);
    const W = (o.words && o.words.room) || o.words, lang = o.lang || (W && W.lang) || "en";
    const loc = o.location || (typeof location !== "undefined" ? location : null), hist = o.history || (typeof history !== "undefined" ? history : null);
    const schedule = o.schedule || ((f, ms) => { const t = setTimeout(f, ms); return () => clearTimeout(t); });
    let api = { ready: false };
    const lab = o.lab || (typeof self !== "undefined" && self.AskRoomLab);
    if (!lab) {
      const css = doc.querySelector && doc.querySelector('link[href$="room.css"]') ? Promise.resolve() : beside(doc, "room.css", "link").catch(() => {});
      element.replaceChildren(el("p", { class: "rm-wait" }, W.loading));
      let inner = null;
      const done = Promise.all([beside(doc, "roomlab.js", "script"), css]).then(() => { inner = mount(element, orders, { ...o, lab: self.AskRoomLab }); },
        () => { element.replaceChildren(el("p", { class: "rm-wait" }, W.notLoaded)); element.setAttribute("data-room", "no-lab"); });
      api.settle = () => done.then(() => (inner ? inner.settle() : undefined));
      api.inner = () => inner;
      return api;
    }
    const rc = lab.rc, file = readOrders(lab, orders), ok = file && !file.error ? file : null;
    const nav = typeof navigator !== "undefined" ? navigator : null, locale = o.locale !== undefined ? o.locale : nav && ((nav.languages && nav.languages[0]) || nav.language);
    const st = startState(rc, o.address && loc ? `${loc.search || ""}&${(loc.hash || "").slice(1)}` : "", ok ? ok.products : 0, unitOf(locale, lang));
    let token = 0, cancel = null, settled = Promise.resolve(), drawn = null;
    // The visitor's list (setList): { form: listForm's answer, lw: listWhere's or null }; not in the address.
    let list = null, listView = null, listTurn = 0; // listView: roomlist.js's part, drawn again on every update; listTurn: the last file chosen
    const lwOf = () => (list && list.lw) || null;
    // "What if I change it?" is open when asked (or when the address holds a changed room); closed, the change is kept but not shown, counted or sent.
    let open = changed(st) || !!o.whatIf, otherOn = !!st.now.carry && !CARRY.some((c) => c.units === st.now.carry);
    const live = () => (open ? st : { ...st, change: {} });
    // What a field says under it: nothing, until somebody goes beyond its range ("beyond") or a length is counted in whole bays ("bays").
    const notes = { now: {}, then: {} };

    // A row of step 1: the label, the room's number with - and +, and (open) the changed room's beside it.
    const inputs = { now: {}, then: {} }, hints = { now: {}, then: {} }, units = [], thenCells = [];
    function stepper(which, key) {
      const id = `rm-${which}-${key}`, F = W.fields[key], then = which === "then", say = (t) => (then ? `${W.colThen}: ${t}` : t);
      const input = el("input", { id, type: "text", inputmode: key === "length" || key === "width" ? "decimal" : "numeric", autocomplete: "off", "aria-describedby": `${id}-hint`, size: "4" });
      const minus = el("button", { type: "button", class: "rm-minus", "aria-label": say(F.fewer) }, "\u2212"), plus = el("button", { type: "button", class: "rm-plus", "aria-label": say(F.more) }, "+");
      const hint = el("span", { id: `${id}-hint`, class: "rm-hint", "aria-live": "polite" });
      inputs[which][key] = input; hints[which][key] = hint;
      input.addEventListener("input", () => typed(which, key, input.value, false));
      input.addEventListener("change", () => typed(which, key, input.value, true));
      minus.addEventListener("click", () => step(which, key, -1));
      plus.addEventListener("click", () => step(which, key, 1));
      return el("div", { class: `rm-cell rm-cell-${which}` }, then ? el("label", { for: id, class: "rm-sr" }, say(F.label)) : null, el("div", { class: "rm-step" }, minus, input, plus), hint);
    }
    function row(key) {
      const unit = key === "length" || key === "width" ? el("span", { class: "rm-unit" }) : null, cell = stepper("then", key);
      if (unit) units.push(unit);
      thenCells.push(cell);
      return el("div", { class: "rm-field" }, el("label", { for: `rm-now-${key}`, class: "rm-field-label" }, W.fields[key].label, unit), stepper("now", key), cell);
    }
    const cols = el("div", { class: "rm-cols", "aria-hidden": "true" }, el("span", { class: "rm-cols-gap" }), el("span", null, W.colNow), el("span", null, W.colThen));
    // The key of the shades: five swatches from seldom to often ordered, and the empty places (shown only when shelves are shaded).
    const swatch = (c) => { const g = doc.createElementNS(SVG, "svg"); g.setAttribute("viewBox", "0 0 10 10"); g.setAttribute("class", "rm-swatch"); g.setAttribute("aria-hidden", "true"); const r = doc.createElementNS(SVG, "rect"); r.setAttribute("class", c); r.setAttribute("width", "10"); r.setAttribute("height", "10"); g.appendChild(r); return g; };
    const key = el("p", { class: "rm-key" }, el("span", null, W.key.seldom), [0, 1, 2, 3, 4].map((k) => swatch(`rm-s${k}`)), el("span", null, W.key.often), swatch("rm-empty"), el("span", null, W.key.empty));
    const figure = () => { const f = { svg: el("div", { class: "rm-drawing" }), cap: el("figcaption", { class: "rm-cap" }) }; f.node = el("figure", { class: "rm-figure" }, f.cap, f.svg); return f; };
    const fig = { now: figure(), then: figure() };
    const unitButtons = ["m", "ft"].map((u) => { const b = el("button", { type: "button", class: "rm-unit-choice", "data-unit": u, "aria-label": u === "m" ? W.metres : W.feet }, u); b.addEventListener("click", () => { st.unit = u; update(); }); return b; });
    // What people carry: four choices, each with a small picture; "another number" opens its field.
    const icon = (id) => {
      const s = (tag, attrs) => { const n = doc.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; }, g = s("svg", { viewBox: "0 0 40 28", class: "rm-icon", "aria-hidden": "true" });
      const parts = id === "basket" ? [["path", { d: "M5 11 H35 L31 25 H9 Z" }], ["path", { d: "M12 11 C12 2 28 2 28 11" }]]
        : id === "big" ? [["rect", { x: "3", y: "7", width: "34", height: "18", rx: "2" }], ["path", { d: "M3 13 H37 M3 19 H37" }]]
        : id === "cart" ? [["rect", { x: "9", y: "4", width: "27", height: "15", rx: "1.5" }], ["circle", { cx: "14", cy: "23.5", r: "3" }], ["circle", { cx: "31", cy: "23.5", r: "3" }], ["path", { d: "M9 4 L3 1" }]]
        : [["rect", { x: "5", y: "15", width: "13", height: "10" }], ["rect", { x: "21", y: "15", width: "13", height: "10" }], ["rect", { x: "13", y: "4", width: "13", height: "10" }]];
      for (const [t, a] of parts) g.appendChild(s(t, a));
      return g;
    };
    const otherInput = el("input", { type: "text", id: "rm-carry-n", inputmode: "numeric", autocomplete: "off", size: "4", "aria-describedby": "rm-carry-n-hint" });
    const readCarry = (raw) => { const t = String(raw).trim(); return /^\d{1,3}$/.test(t) && +t >= 1 && +t <= CARRY_MAX ? +t : null; };
    const carry = CARRY.map((c) => {
      const r = el("input", { type: "radio", name: "rm-carry", id: `rm-carry-${c.id}`, value: c.id }), more = el("span", { class: "rm-choice-more" });
      r.addEventListener("change", () => {
        if (!r.checked) return;
        otherOn = !c.units; st.guessed = false; // what people carry is the visitor's word on their room, as a number is
        if (c.units) st.now.carry = c.units; else { const v = readCarry(otherInput.value); if (v) st.now.carry = v; }
        update();
        if (!c.units && otherInput.focus) otherInput.focus();
      });
      return { c, r, more, node: el("label", { for: `rm-carry-${c.id}`, class: "rm-choice rm-carry-choice" }, r, icon(c.id), el("span", { class: "rm-choice-text" }, el("span", { class: "rm-choice-name" }, W.carry[c.id]), more)) };
    });
    const otherHint = el("span", { id: "rm-carry-n-hint", class: "rm-hint" }), carryNote = el("p", { class: "rm-note" });
    otherInput.addEventListener("input", () => {
      const v = readCarry(otherInput.value);
      otherInput.setAttribute("aria-invalid", v || otherInput.value.trim() === "" ? "false" : "true");
      if (v) { otherOn = true; st.now.carry = v; st.guessed = false; update(otherInput); }
    });
    const otherBox = el("div", { class: "rm-carry-other" }, el("label", { for: "rm-carry-n" }, W.carry.otherLabel), otherInput, otherHint);
    const carrySet = el("fieldset", { class: "rm-carry" }, el("legend", null, W.carry.legend), carry.map((x) => x.node), otherBox, carryNote);
    // How fast people pick: one number, empty = not said; the room's own as the placeholder, a question back under it.
    const paceInput = el("input", { type: "text", id: "rm-pace", inputmode: "decimal", autocomplete: "off", size: "5", "aria-describedby": "rm-pace-help rm-pace-lines rm-pace-ask" });
    const paceAsk = el("p", { id: "rm-pace-ask", class: "rm-note", "aria-live": "polite" }), paceHelp = el("span", { id: "rm-pace-help", class: "rm-hint" }, W.pace.help), paceLines = el("span", { id: "rm-pace-lines", class: "rm-hint" });
    const readPace = (raw) => { const t = String(raw).trim().replace(",", "."); return /^\d{1,4}(\.\d)?$/.test(t) && +t >= 1 && +t <= PACE_MAX ? +t : null; };
    let paceBad = false;
    paceInput.addEventListener("input", () => {
      const t = paceInput.value.trim(), v = readPace(t);
      paceBad = t !== "" && v === null;
      paceInput.setAttribute("aria-invalid", String(paceBad));
      st.now.pace = v; if (v !== null) st.guessed = false; // a number typed is the visitor's word on their room; a wrong one is not said
      update(paceInput);
    });
    const paceBox = el("div", { class: "rm-pace" }, el("label", { for: "rm-pace", class: "rm-field-label" }, W.pace.label), paceInput, paceHelp, paceLines, paceAsk);
    // Where the packing table stands: three choices; the drawing, the round and the address follow.
    const sides = SIDES.map((v) => { const r = el("input", { type: "radio", name: "rm-table", id: `rm-table-${v}`, value: v }); r.addEventListener("change", () => { if (r.checked) { apply("now", { packing: v }); update(); } }); return { v, r }; });
    const tableSet = el("fieldset", { class: "rm-where rm-table" }, el("legend", null, W.table.legend), sides.map(({ v, r }) => el("label", { for: `rm-table-${v}`, class: "rm-choice" }, r, el("span", null, W.table[v]))));
    const where = WHERE.map((v) => { const r = el("input", { type: "radio", name: "rm-where", id: `rm-where-${v}`, value: v }); r.addEventListener("change", () => { if (r.checked) { st.where = v; st.guessed = false; if (st.change.products === v) delete st.change.products; update(); } }); return { v, r }; });
    const whereSet = el("fieldset", { class: "rm-where" }, el("legend", null, W.where.legend), where.map(({ v, r }) => el("label", { for: `rm-where-${v}`, class: "rm-choice" }, r, el("span", null, W.where[v]))));
    // The visitor's list of where products stand: its field here, the rest in roomlist.js, loaded when a list is chosen.
    const listFile = el("input", { type: "file", id: "rm-list-file", accept: ".csv,.txt,.tsv,.xlsx", class: "visually-hidden", "aria-describedby": "rm-list-help" }), listBox = el("div", { class: "rm-list-box", "aria-live": "polite" });
    const listSet = ok && el("div", { class: "rm-list" }, el("label", { for: "rm-list-file", class: "rm-field-label" }, W.list.label), el("p", { class: "rm-hint", id: "rm-list-help" }, W.list.help), listFile,
      el("label", { for: "rm-list-file", class: "button" }, W.list.choose), listBox);
    listFile.addEventListener("change", () => {
      const fl = listFile.files && listFile.files[0], E = globalThis.AskEngine, turn = ++listTurn, live = () => turn === listTurn;
      listView = null; if (list) setList(null); // another file: the one before is no longer the room's
      if (fl) beside(doc, "roomlist.js", "script").then(() => globalThis.AskRoomList.show(listBox, fl, { api, W, lang, lab, el, live, current: () => list && list.form,
        read: o.readFile || (E && E.text) || ((x) => x.text()), onRemove: () => { listView = null; listFile.value = ""; } })).then((r) => { if (live()) listView = r; });
    });
    const oneDay = el("p", { class: "rm-note" });
    const ready = readyOf(rc, st, ok).map(() => el("button", { type: "button", class: "rm-ready" }));
    ready.forEach((b, i) => b.addEventListener("click", () => { const r = readyOf(rc, st, ok)[i]; if (r.change) { open = true; st.change = { ...r.change }; update(); } }));
    const back = el("button", { type: "button", class: "rm-back" }, W.asNow);
    back.addEventListener("click", () => { st.change = {}; update(); });
    const toggle = el("button", { type: "button", class: "rm-whatif", "aria-expanded": "false", "aria-controls": "rm-whatif" }, W.thenHead);
    toggle.addEventListener("click", () => { open = !open; update(); });
    const p = (cls) => el("p", { class: cls });
    const intro = p("rm-intro"), note = p("rm-note"), cannotP = p("rm-cannot"), countedP = p("rm-counted"), lineNote = p("rm-note"), productsThen = p("rm-products-then");
    const fitP = p("rm-fit"), floorP = p("rm-floor-line"), roundP = p("rm-round"), shadesP = p("rm-shades"), fitThen = p("rm-fit rm-fit-then"), roundThen = p("rm-round");
    const line = el("p", { class: "rm-line", "aria-live": "polite" });
    // the same question for the changed room, once it differs and holds the file's products; o.afterThen: the page's line for both
    const peopleThen = o.onPeople ? el("button", { type: "button", class: "rm-people-then secondary" }, W.peopleThen) : null;
    if (peopleThen) peopleThen.addEventListener("click", () => { if (drawn && drawn.changed && drawn.then.holds) o.onPeople(payload(), "then"); });
    const panel = el("div", { id: "rm-whatif", class: "rm-whatif-panel" }, el("div", { class: "rm-readies", role: "group", "aria-label": W.thenHead }, ready, back), productsThen, line, lineNote, fitThen, roundThen, peopleThen, peopleThen && o.afterThen);
    const people = o.onPeople ? el("button", { type: "button", class: "rm-people primary" }, W.people) : null;
    if (people) people.addEventListener("click", () => { if (drawn && drawn.now.holds) o.onPeople(payload()); });
    // Too few places for the file: the smallest change as a button, and the people button waits for it (said why).
    const makeRoom = el("button", { type: "button", class: "rm-makeroom secondary" }), peopleShort = p("rm-people-short");
    makeRoom.addEventListener("click", () => { const f = drawn && drawn.now.fix; if (f) { apply("now", f.set); update(null); } });
    const stage = el("div", { class: "rm-stage" }, el("div", { class: "rm-stage-bar" }, floorP, el("div", { class: "rm-units", role: "group", "aria-label": W.unit }, unitButtons)), el("div", { class: "rm-drawings" }, fig.now.node, fig.then.node));
    const stepOf = (n, head, ...kids) => el("section", { class: "rm-stepbox", "aria-labelledby": `rm-step${n}` }, el("h3", { id: `rm-step${n}` }, head), ...kids);

    // The drawing first: on a phone it stays at the top, its notes after the steps; where there is room (room.css) at the right.
    element.replaceChildren(el("section", { class: "rm", "aria-labelledby": "rm-head" },
      el("h2", { id: "rm-head" }, W.head), intro, note,
      el("div", { class: "rm-body" }, el("div", { class: "rm-side" }, stage, el("div", { class: "rm-small" }, shadesP, key, countedP, cannotP)),
        el("div", { class: "rm-steps" },
          stepOf(1, W.steps.room, el("form", { class: "rm-form" }, cols, KEYS.map(row)), whereSet, oneDay, listSet),
          stepOf(2, W.steps.carry, carrySet, paceBox, tableSet),
          // Step 3 is the answer: what the room holds and walks in two lines, then the question of the people it needs.
          stepOf(3, W.steps.answer, fitP, makeRoom, roundP, people && peopleShort, people && o.beforePeople, people),
          el("section", { class: "rm-stepbox rm-whatif-box" }, toggle, panel)))));

    function typed(which, k, raw, final) {
      const v = readValue(rc, k, raw, st.unit), input = inputs[which][k];
      input.setAttribute("aria-invalid", v ? "false" : "true");
      if (!v) { const [lo, hi] = rangeText(rc, k, st.unit, lab.roomWords.words(lang)); hints[which][k].textContent = W.bad(lo, hi); return; }
      apply(which, v);
      const shown = valueText(k, which === "now" ? st.now : thenOf(st), st.unit);
      notes[which][k] = k === "length" && final && Number(String(raw).trim().replace(",", ".")) !== Number(shown) ? "bays" : null;
      if (final) input.value = shown;
      update(final ? null : input);
    }
    // + and - at the end of a range stay where they are and say the range (it is not said before somebody gets there).
    function step(which, k, dir) {
      const cur = which === "now" ? st.now : thenOf(st), v = stepped(rc, k, cur, dir), stays = Object.entries(v).every(([x, n]) => cur[x] === n);
      notes[which][k] = stays ? "beyond" : null;
      if (!stays) apply(which, v);
      update(null);
    }
    function apply(which, v) {
      if (which === "now") { Object.assign(st.now, v); for (const k of Object.keys(v)) if (st.change[k] === st.now[k]) delete st.change[k]; st.guessed = false; }
      else { if (st.change.packing) delete st.change.packing; for (const [k, x] of Object.entries(v)) { if (x === st.now[k]) delete st.change[k]; else st.change[k] = x; } } // one at a time: a shelf changed drops a table moved
    }
    function payload() {
      const s = live(), t = changed(s) ? formOf(rc, thenOf(s)) : null;
      // guessed: the form's own first room for the file, until a number of it is changed (or the address had a room)
      const used = !!listOn(lab, lwOf(), s.now);
      // then.roomNow: people place the products in the room now (its rule, or the list) and carry them into the changed room as
      // the rooms tool does, with the room now's seconds a pick (question.js); the list goes with both rooms
      return { room: roomOf(rc, s.now), places: placesFor(s.where, ok), ...(used && { list: list.form.where }), then: t && { ...t, carry: s.now.carry ?? null, pace: s.now.pace ?? null,
        roomNow: { ...formOf(rc, s.now), ...(s.where && s.where !== "unknown" && { products: s.where }) } }, thenPlaces: s.change.products ? placesFor(s.change.products, ok) : null, unit: s.unit, guessed: !!s.guessed && !used, thenWhere: s.change.products || null };
    }

    function update(typing) {
      const s = live(), m = modelOf(lab, W, lang, s, file, lwOf()), w = lab.roomWords.words(lang), L = limitsOf(rc);
      intro.textContent = m.intro; note.textContent = m.note || ""; cannotP.textContent = m.cannot; countedP.textContent = ok ? m.counted : "";
      if (listView) listView();
      for (const b of unitButtons) b.setAttribute("aria-pressed", String(b.getAttribute("data-unit") === st.unit));
      for (const u of units) u.textContent = ` (${st.unit === "ft" ? "ft" : "m"})`;
      for (const which of ["now", "then"]) for (const k of KEYS) {
        const input = inputs[which][k], [lo, hi] = m.range[k], n = notes[which][k];
        if (input !== typing) { input.value = m.values[which][k]; input.setAttribute("aria-invalid", "false"); }
        if (input !== typing || input.getAttribute("aria-invalid") !== "true")
          hints[which][k].textContent = n === "bays" || (n === "beyond" && k === "length") ? W.lengthHint(lo, hi, w.len(L.bay, st.unit)) : n === "beyond" ? W.fields[k].hint(lo, hi) : "";
      }
      for (const c of [cols, ...thenCells, fig.then.node, panel]) flag(c, "hidden", !open);
      toggle.setAttribute("aria-expanded", String(open));
      stage.setAttribute("class", `rm-stage${open ? " rm-two" : ""}`);
      for (const { v, r } of where) r.checked = st.where === v;
      for (const { v, r } of sides) r.checked = m.packing === v;
      m.carry.choices.forEach((c, i) => {
        carry[i].r.checked = otherOn ? c.id === "other" : c.checked && c.id !== "other";
        carry[i].more.textContent = [c.holds, c.orders].filter(Boolean).join(", ");
      });
      flag(otherBox, "hidden", !otherOn);
      if (otherInput !== typing) otherInput.value = m.carry.other ? String(m.carry.other) : "";
      otherHint.textContent = [W.carry.otherHint, m.carry.other && m.carry.otherOrders ? `${m.carry.otherOrders}.` : m.carry.perOrder].filter(Boolean).join(" ");
      carryNote.textContent = m.carry.note || "";
      if (paceInput !== typing) { paceInput.value = m.pace.value === null ? "" : String(m.pace.value); paceBad = false; paceInput.setAttribute("aria-invalid", "false"); }
      if (m.pace.placeholder) paceInput.setAttribute("placeholder", m.pace.placeholder); else paceInput.removeAttribute("placeholder");
      paceAsk.textContent = paceBad ? W.pace.bad : m.pace.ask || ""; paceLines.textContent = m.pace.lines;
      flag(whereSet, "hidden", !m.askWhere);
      oneDay.textContent = m.oneDay || "";
      m.ready.forEach((r, i) => { ready[i].textContent = r.text; ready[i].setAttribute("aria-pressed", String(r.pressed)); flag(ready[i], "disabled", !r.change); });
      flag(back, "disabled", !m.changed);
      productsThen.textContent = m.productsThen || "";
      fitP.textContent = m.now.fit; floorP.textContent = m.now.floor; roundP.textContent = m.now.round; shadesP.textContent = m.now.shades; flag(key, "hidden", !m.now.drawing.shaded);
      fitThen.textContent = m.changed ? `${W.colThen}: ${m.then.fit}` : ""; roundThen.textContent = m.changed ? m.then.round : "";
      makeRoom.textContent = m.now.fix ? m.now.fix.text : ""; flag(makeRoom, "hidden", !m.now.fix);
      if (people) { flag(people, "disabled", !m.now.holds); peopleShort.textContent = m.now.holds ? "" : W.peopleShort; }
      if (peopleThen) flag(peopleThen, "disabled", !(m.changed && m.then.holds));
      fitP.setAttribute("class", `rm-fit${m.now.holds ? "" : " rm-bad"}`); fitThen.setAttribute("class", `rm-fit rm-fit-then${m.then.holds ? "" : " rm-bad"}`);
      for (const which of ["now", "then"]) {
        const f = fig[which], x = m[which];
        f.svg.replaceChildren(svgOf(doc, x.drawing, x.picture, W));
        f.cap.textContent = which === "now" ? W.colNow : W.colThen;
        f.node.setAttribute("class", `rm-figure${x.holds ? "" : " rm-short"}`);
      }
      drawn = m;
      if (o.address && loc && hist && hist.replaceState) try { hist.replaceState(hist.state, "", addressWith(rc, loc, s)); } catch (_) { /* a page opened from a file may refuse */ }
      if (o.onRoom) try { o.onRoom(payload()); } catch (_) { /* the page's own fault */ }
      askLine();
    }
    // The rooms tool's line, only while "What if" is open: after a short pause, the last one asked wins (an older count that ends later is dropped).
    function askLine() {
      const mine = ++token, s = live();
      if (cancel) { cancel(); cancel = null; }
      lineNote.textContent = "";
      const quiet = (t) => { line.textContent = t; line.setAttribute("class", "rm-line rm-quiet"); settled = Promise.resolve(); };
      if (!open) return quiet("");
      if (!ok) return quiet(file && file.error ? W.unread(file.error) : W.noFileLine);
      if (!changed(s)) return quiet(W.changeSomething);
      line.setAttribute("class", "rm-line rm-busy");
      line.textContent = W.counting;
      settled = new Promise((done) => {
        cancel = schedule(() => {
          cancel = null;
          if (mine !== token) return done();
          let r;
          try { r = lineOf(lab, lang, s, ok, lwOf()); } catch (e) { r = { kind: "error", text: W.countFailed(String(e && e.message || e)) }; }
          if (mine === token) { line.textContent = lineSaid(W, r); line.setAttribute("class", `rm-line rm-${r.kind}`); lineNote.textContent = r.notCarried ? W.carry.notCounted(String(carryOf(rc, s.now))) : ""; }
          done();
        }, 150);
      });
    }
    // The list's text (null: removed) and parts, numbering, columns as people take them -> listForm's answer; read, it fills the room.
    function setList(text, settings = {}) {
      list = null;
      if (text !== null && ok) {
        const f = lab.listForm(text, ok.items, settings), L = limitsOf(rc);
        list = { form: f, lw: f.ok ? lab.listWhere(text, ok.items, settings) : null };
        if (f.ok) { Object.assign(st.now, { aisles: clamp(f.room.aisles, L.aisles), bays: clamp(f.room.bays.taken, L.bays), levels: clamp(f.room.shelves, L.levels), perShelf: clamp(f.room.perShelf, L.perShelf) }); st.guessed = false; }
      }
      update(null);
      return list && list.form;
    }
    function setDay(day) { if (ok) { onDay(lab, ok, day); update(null); } }
    update(null);
    api = { ready: true, state: () => JSON.parse(JSON.stringify(st)), open: () => open, whatIf: () => { open = true; update(null); }, payload, setList, setDay, model: () => drawn, settle: () => settled, element };
    return api;
  }

  return { mount, unitOf, tripPath, roundOf, formOfRoom: formOf, guess, encode, decode, startState, searchWith, addressWith, readOrders, countBoth, lineOf, lineSaid, readyOf, drawingOf, viewOf, modelOf, readValue, stepped, limitsOf, fitLine, maker };
});
