// "Your warehouse": the form where a visitor says what the room looks like, the drawing that follows every number, the room
// changed beside it, and the first line of the rooms tool between them (docs/design/two-rooms.md, "What the visitor sees").
// Self-contained: AskRoom.mount(element, orders, options) shows it in the element and calls back with the room.
//   orders: null (no file yet), { text } (the order file as text, with the page's columns and dateOrder if chosen) or { items }
//   options: { lang, words (the page's words of that language, or their .room), onRoom(room), onPeople(room) (the button is
//              shown only when it is given), address (true: the room is kept in ?room= and ?then=), lab (see below) }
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
  const formOf = (rc, s) => ({ aisles: s.aisles, aisleLengthM: +(s.bays * rc.PILOT.bayLen).toFixed(1), aisleWidthM: s.widthM, levels: s.levels, productsPerShelf: s.perShelf });
  /** The room as the callback and the address give it: roomCount's form with what people carry (pieces on one round; null: not said). */
  const roomOf = (rc, s) => ({ ...formOf(rc, s), carry: s.carry ?? null });
  const carryOf = (rc, s) => s.carry || rc.TOTE_UNITS;
  const placesIn = (s) => s.aisles * 2 * s.bays * s.levels * s.perShelf;
  /** The room after the change: the room now with what changes (change holds only the keys that differ). */
  const thenOf = (st) => { const t = { ...st.now }; for (const k of ["aisles", "bays", "widthM", "levels", "perShelf"]) if (st.change[k] !== undefined) t[k] = st.change[k]; return t; };
  const changed = (st) => Object.keys(st.change).length > 0;

  /** One room in the address: aisles-length-width-shelves-perShelf in metres, then the unit and a letter for the products. */
  function encode(rc, s, tail) { return [s.aisles, +(s.bays * rc.PILOT.bayLen).toFixed(1), s.widthM, s.levels, s.perShelf, ...tail, ...(s.carry ? [`c${s.carry}`] : [])].join("-"); }
  /** The address back to a room, or null when it is not one the form can hold (whatever it says, nothing of it is shown). */
  function decode(rc, text) {
    const L = limitsOf(rc), x = /^(\d{1,3})-(\d{1,3}(?:\.\d)?)-(\d(?:\.\d{1,2})?)-(\d{1,2})-(\d{1,3})(?:-(m|ft))?(?:-([bfsuc]))?(?:-c(\d{1,3}))?$/.exec(String(text || ""));
    if (!x) return null;
    const room = { aisles: +x[1], bays: Math.round(+x[2] / L.bay), widthM: +x[3], levels: +x[4], perShelf: +x[5], carry: x[8] ? +x[8] : null };
    if (room.carry !== null && !(room.carry >= 1 && room.carry <= CARRY_MAX)) return null;
    const inside = (v, [lo, hi]) => Number.isInteger(v) && v >= lo && v <= hi;
    if (Math.abs(room.bays * L.bay - +x[2]) > 1e-6 || !inside(room.aisles, L.aisles) || !inside(room.bays, L.bays) || !inside(room.levels, L.levels) || !inside(room.perShelf, L.perShelf)) return null;
    if (!(room.widthM >= L.widthM[0] - 1e-9 && room.widthM <= L.widthM[1] + 1e-9)) return null;
    return { room, unit: x[6] || null, products: x[7] ? UNCODE[x[7]] : null };
  }

  /** The state from the address (?room=, ?then=), or a guess. note: the address had a room the form cannot read. */
  function startState(rc, search, products) {
    const p = parseSearch(search), now = p.room ? decode(rc, p.room) : null, then = now && p.then ? decode(rc, p.then) : null;
    const st = { unit: (now && now.unit) || "m", now: now ? now.room : { ...guess(rc, products), carry: null }, where: now && WHERE.includes(now.products) ? now.products : "unknown", change: {}, guessed: !now, note: "room" in p && !now };
    if (then) st.change = diffOf(st.now, then.room, then.products && then.products !== "unknown" && then.products !== "scattered" ? then.products : null);
    return st;
  }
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
    for (const k of ["aisles", "bays", "widthM", "levels", "perShelf"]) if (then[k] !== now[k]) c[k] = then[k];
    if (products) c.products = products;
    return c;
  }
  /** The address with this room in it; every other parameter is kept as it was. */
  function searchWith(rc, search, st) {
    const keep = String(search || "").replace(/^\?/, "").split("&").filter((p) => p && !/^(room|then)(=|$)/.test(p));
    keep.push(`room=${encode(rc, st.now, [st.unit, CODE[st.where]])}`);
    if (changed(st)) keep.push(`then=${encode(rc, { ...thenOf(st), carry: null }, [st.change.products ? CODE[st.change.products] : "u"])}`);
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
    const inputs = lab.rc.dayInputs(items), { chosen } = lab.rc.chooseDays(inputs, lab.rooms.DAYS), day = lab.rc.prepareDay(inputs, chosen[0].day);
    const lines = new Map();
    for (const [p, t] of day.all) lines.set(p, t.lines);
    let units = 0, count = 0;
    for (const os of inputs.ordersByDay.values()) for (const o of os) { count++; for (const l of o.lines) units += l.qty; }
    return { inputs, day, products: inputs.products.length, oneDay: !day.otherDays, days: inputs.days.length, lines, unitsPerOrder: count ? units / count : null };
  }
  /** Where products stand in the count and the drawing: best sellers need other days; otherwise in no order. */
  function placesFor(where, file) {
    if (file && !file.oneDay && where === "beside-packing") return { rule: "sellers" };
    if (file && !file.oneDay && where === "fronts") return { rule: "fronts" };
    return { rule: "scattered", seed: 1 };
  }
  const whereCounted = (st, file) => (file && file.oneDay ? "scattered" : st.where);

  /** Both rooms counted for the drawing and the fit lines (countRoom only: fast enough for every key press). */
  function countBoth(lab, st, file) {
    const rc = lab.rc, now = formOf(rc, st.now), then = formOf(rc, thenOf(st));
    if (!file) return { now: { places: placesIn(st.now), room: now }, then: { places: placesIn(thenOf(st)), room: then } };
    const pl = placesFor(st.where, file), day = file.day, a = rc.countRoom(now, day, pl), to = st.change.products;
    let b;
    if (to === "closed-up") b = pl.rule === "scattered" && a.ok ? rc.countRoom(then, day, pl, { slotOf: a.slotOf, limit: a.slotOf.size }) : rc.countRoom(then, day, pl);
    else if (to) b = rc.countRoom(then, day, placesFor(to, file));
    else b = pl.rule === "scattered" && a.ok ? rc.countRoom(then, day, pl, { slotOf: a.slotOf }) : rc.countRoom(then, day, pl);
    return { now: { places: a.fit.places, room: now, count: a }, then: { places: b.fit.places, room: then, count: b } };
  }

  /** The first line of the rooms tool for the two rooms (rooms.js compare, roomWords.js render): slower, so asked after a pause. */
  function lineOf(lab, lang, st, file) {
    const w = lab.roomWords.words(lang), unit = st.unit;
    const spec = (s) => ({ aisles: s.aisles, length: `${+(s.bays * lab.rc.PILOT.bayLen).toFixed(1)}m`, width: `${s.widthM}m`, shelves: s.levels, perShelf: s.perShelf });
    try {
      const now = lab.rooms.readRoom({ ...spec(st.now), products: whereCounted(st, file), unit });
      const t = thenOf(st), all = spec(t), then = {};
      if (st.change.aisles !== undefined) then.aisles = all.aisles;
      if (st.change.bays !== undefined) then.length = all.length;
      if (st.change.widthM !== undefined) then.width = all.width;
      if (st.change.levels !== undefined) then.shelves = all.shelves;
      if (st.change.perShelf !== undefined) then.perShelf = all.perShelf;
      if (st.change.products) then.products = st.change.products;
      // What people carry goes to the count as toteUnits; until rooms.js counts with it (and says so in d.toteUnits) the line says it does not.
      const carry = carryOf(lab.rc, st.now), d = lab.rooms.compare(file.inputs, now, lab.rooms.readRoom({ ...then, unit }, now), { toteUnits: carry });
      const notCarried = carry !== lab.rc.TOTE_UNITS && d.toteUnits !== carry;
      if (d.refused) { const f = d.refused.fit; return { kind: "refused", text: f.holds ? w.refusedBuilding(w, d.refused.which, f, f.change, d.unit) : w.refusedHolds(w, d.refused.which, f, f.change, d.unit) }; }
      return { kind: d.verdict, text: lab.roomWords.render(d, {}, lang).answer, notCarried };
    } catch (e) {
      if (e instanceof lab.rooms.RoomError) return { kind: "refused", text: lab.roomWords.errorWords(e, lang) };
      throw e;
    }
  }

  // ---------- the ready changes ----------

  /** The three ready changes of the design, each as the change it fills in, or null where the room cannot take it. */
  function readyOf(rc, st, file) {
    const L = limitsOf(rc), n = st.now;
    const aisle = n.aisles < L.aisles[1] && n.bays > L.bays[0] ? { aisles: n.aisles + 1, bays: n.bays - 1 } : null;
    const wider = n.widthM < L.widthM[1] - 1e-9 ? { widthM: r1(Math.min(L.widthM[1], n.widthM + 0.5)) } : null;
    // Best sellers need other days of the file; with one day (or best sellers there already) the products closed up instead.
    const sellers = file && !file.oneDay && st.where !== "beside-packing";
    return [{ id: "aisle", change: aisle }, { id: "wider", change: wider }, { id: sellers ? "sellers" : "closedUp", change: file ? { products: sellers ? "beside-packing" : "closed-up" } : null }];
  }
  const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

  // ---------- the drawing ----------

  /**
   * The plan from above, to scale, in metres: the walls, the shelf faces bay by bay (shaded by how often their products are
   * ordered), packing in front with its table, a person and a 1 m bar. view: the width and depth both drawings share. All
   * geometry is the count's own (roomCount geometryOf, placesOf): the picture is the room that is counted.
   */
  function drawingOf(rc, form, count, file, view) {
    const { room } = rc.normalizeRoom(form), g = rc.geometryOf(room), B = rc.PILOT, d = B.faceDepth, w = room.aisleWidthM;
    const ox = (view.W - g.widthM) / 2, oy = view.D - g.depthM - view.m; // packing to the front (the bottom), centred across
    const value = new Map(); // "aisle side bay" -> how often its products are ordered
    if (count && count.ok && count.slotOf && file) {
      const pl = rc.placesOf(room, g), per = room.productsPerShelf;
      for (const [p, s] of count.slotOf) {
        const id = pl.locs[Math.floor(s / per)].id.split("-"), k = `${+id[0] - 1} ${id[1]} ${+id[2] - 1}`;
        value.set(k, (value.get(k) || 0) + (file.lines.get(p) || 0));
      }
    }
    const faces = [];
    for (let i = 0; i < room.aisles; i++) for (const side of ["N", "S"]) for (let b = 0; b < room.bays; b++) {
      const z = side === "N" ? g.rows[i] - w / 2 - d : g.rows[i] + w / 2, k = `${i} ${side} ${b}`;
      faces.push({ x: ox + z, y: oy + g.rackX0 + b * B.bayLen, w: d, h: B.bayLen, v: value.has(k) ? value.get(k) : null });
    }
    const front = oy + g.rackX1 + B.frontCross, io = ox + g.ioZ, tableW = Math.min(3, g.widthM - 1);
    return {
      W: view.W, D: view.D, walls: { x: ox, y: oy, w: g.widthM, h: g.depthM }, faces, shaded: value.size > 0,
      strip: { x: ox, y: front, w: g.widthM, h: B.packDepth },
      table: { x: io - tableW / 2, y: front + 0.7, w: tableW, h: 0.8 },
      person: { x: Math.min(ox + g.widthM - 0.5, io + tableW / 2 + 0.9), y: oy + g.frontX, carry: view.carry || rc.TOTE_UNITS },
      bar: { x: ox + 0.5, y: oy + g.depthM - 0.6, len: 1 },
      label: { x: io, y: front + 2.5 }, font: Math.max(0.4, view.W / 24),
    };
  }
  /** The shared view of both drawings: one scale, the larger of the two rooms with a margin. */
  function viewOf(rc, forms) {
    const m = 0.5, gs = forms.map((f) => rc.geometryOf(rc.normalizeRoom(f).room));
    return { W: Math.max(...gs.map((g) => g.widthM)) + 2 * m, D: Math.max(...gs.map((g) => g.depthM)) + 2 * m, m };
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
  function shadesLine(W, st, file, then) {
    if (!file || file.error) return W.shades.none;
    if (then && st.change.products === "closed-up") return W.shades.closedUp;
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
   * Everything the part shows, from the state: pure, so the test can ask every state in both languages.
   * -> { now: { fit, floor, shades, drawing, places }, then: {...}, ready, cannot, oneDay, intro }
   */
  function modelOf(lab, W, lang, st, file) {
    const rc = lab.rc, w = lab.roomWords.words(lang), unit = st.unit, both = countBoth(lab, st, file && !file.error ? file : null), ok = file && !file.error ? file : null;
    const view = { ...viewOf(rc, [both.now.room, both.then.room]), carry: st.now.carry }, L = limitsOf(rc);
    const side = (x, then) => ({ fit: fitLine(W, w, unit, x, ok), floor: floorLine(W, w, unit, rc, x.room), shades: shadesLine(W, st, ok, then), drawing: drawingOf(rc, x.room, x.count, ok, view),
      holds: !ok || x.count.fit.holds, places: x.places, picture: W.picture(w.num(x.places), x.room.aisles, w.len(x.room.aisleLengthM, unit), w.len(x.room.aisleWidthM, unit), x.room.levels) });
    const R = (k) => W.range(...rangeText(rc, k, unit, w)), lim = W.limits(R("aisles"), R("length"), R("width"), R("levels"), R("perShelf"));
    return {
      intro: file && file.error ? W.unread(file.error) : ok ? (st.guessed ? W.guessed(w.num(ok.products)) : W.yours(w.num(ok.products))) : W.noFile,
      note: st.note ? W.addressNote : null, cannot: W.cannot(lim), oneDay: ok && ok.oneDay ? W.whereOneDay : null, askWhere: !!ok && !ok.oneDay,
      now: side(both.now, false), then: side(both.then, true), ready: readyOf(rc, st, ok).map((r) => ({ ...r, text: W.ready[r.id], pressed: !!r.change && changed(st) && same(r.change, st.change) })),
      productsThen: st.change.products ? W.productsThen[st.change.products] : null, changed: changed(st),
      range: Object.fromEntries(KEYS.map((k) => [k, rangeText(rc, k, unit, w)])),
      values: { now: Object.fromEntries(KEYS.map((k) => [k, valueText(k, st.now, unit)])), then: Object.fromEntries(KEYS.map((k) => [k, valueText(k, thenOf(st), unit)])) },
      counted: w.counted, carry: carryModel(W, w, rc, st, ok),
    };
  }

  /** The question what people carry: each choice with its shoe boxes and, with a file, about how many of its orders that is. */
  function carryModel(W, w, rc, st, file) {
    const C = W.carry, per = file && file.unitsPerOrder, chosen = st.now.carry;
    const orders = (n) => (!per ? null : n / per < 0.75 ? C.lessThanOrder : n / per < 1.5 ? C.oneOrder : C.orders(w.num(Math.round(n / per))));
    const choices = CARRY.map((c) => ({ id: c.id, units: c.units, text: C[c.id], holds: c.units ? C.holds(c.units) : C.otherHint, orders: c.units ? orders(c.units) : null,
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
    const peak = Math.max(1, ...dr.faces.map((f) => f.v || 0));
    // Five shades: how often a bay's products are ordered, against the busiest bay (square root, so the few top sellers do not wash out the rest).
    const shade = (f) => (f.v === null ? (dr.shaded ? "rm-face rm-empty" : "rm-face") : `rm-face rm-s${Math.min(4, Math.floor(4.999 * Math.sqrt(f.v / peak)))}`);
    const p = dr.person, b = dr.bar, fs = dr.font;
    return s("svg", { viewBox: `0 0 ${fix(dr.W)} ${fix(dr.D)}`, role: "img", "aria-label": label, class: "rm-plan", preserveAspectRatio: "xMidYMax meet" },
      s("rect", { class: "rm-floor", x: dr.walls.x, y: dr.walls.y, width: dr.walls.w, height: dr.walls.h }),
      s("rect", { class: "rm-strip", x: dr.strip.x, y: dr.strip.y, width: dr.strip.w, height: dr.strip.h }),
      s("g", {}, ...dr.faces.map((f) => s("rect", { class: shade(f), x: f.x, y: f.y, width: f.w, height: f.h }))),
      s("rect", { class: "rm-table", x: dr.table.x, y: dr.table.y, width: dr.table.w, height: dr.table.h, rx: 0.1 }),
      s("text", { class: "rm-label", x: dr.label.x, y: dr.label.y, "font-size": fs, "text-anchor": "middle" }, W.key.packing),
      // The person to scale (shoulders 0.48 m) with what they carry, in front of them: a basket, a crate or a cart (0.5 x 0.9 m).
      s("g", { class: "rm-person" }, ...carrierOf(s, p), s("ellipse", { cx: p.x, cy: p.y, rx: 0.24, ry: 0.14 }), s("circle", { cx: p.x, cy: p.y, r: 0.1, class: "rm-head" })),
      s("g", { class: "rm-bar" }, s("rect", { x: b.x, y: b.y - 0.06, width: b.len, height: 0.12 }), s("text", { class: "rm-label", x: b.x + b.len + 0.25, y: b.y + fs * 0.35, "font-size": fs }, W.key.metre)),
      s("rect", { class: "rm-wall", x: dr.walls.x, y: dr.walls.y, width: dr.walls.w, height: dr.walls.h, "stroke-width": Math.max(0.06, dr.W / 300) }));
  }

  function carrierOf(s, p) {
    const n = p.carry, [w, h] = n <= 6 ? [0.42, 0.3] : n <= 12 ? [0.6, 0.4] : [0.55, 0.95];
    return [s("rect", { class: "rm-carrier", x: p.x - w / 2, y: p.y - 0.18 - h, width: w, height: h, rx: 0.05 })];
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
    const st = startState(rc, o.address && loc ? loc.search : "", ok ? ok.products : 0);
    let token = 0, cancel = null, settled = Promise.resolve(), drawn = null;

    // The fields of one room: label, - button, the number, its unit, + button, and a hint below.
    const inputs = { now: {}, then: {} }, hints = { now: {}, then: {} }, steps = { now: {}, then: {} };
    function field(which, key) {
      const id = `rm-${which}-${key}`, F = W.fields[key];
      const input = el("input", { id, type: "text", inputmode: key === "length" || key === "width" ? "decimal" : "numeric", autocomplete: "off", "aria-describedby": `${id}-hint`, size: "4" });
      const minus = el("button", { type: "button", class: "rm-minus", "aria-label": F.fewer }, "\u2212"), plus = el("button", { type: "button", class: "rm-plus", "aria-label": F.more }, "+");
      const unit = key === "length" || key === "width" ? el("span", { class: "rm-unit", "aria-hidden": "true" }) : null;
      const hint = el("span", { id: `${id}-hint`, class: "rm-hint" });
      inputs[which][key] = input; hints[which][key] = hint; steps[which][key] = { minus, plus, unit };
      input.addEventListener("input", () => typed(which, key, input.value, false));
      input.addEventListener("change", () => typed(which, key, input.value, true));
      minus.addEventListener("click", () => step(which, key, -1));
      plus.addEventListener("click", () => step(which, key, 1));
      return el("div", { class: "rm-field" }, el("label", { for: id }, F.label), el("div", { class: "rm-step" }, minus, input, unit, plus), hint);
    }
    // The key of the shades: five swatches from seldom to often ordered, and the empty places (shown only when shelves are shaded).
    const swatch = (c) => { const g = doc.createElementNS(SVG, "svg"); g.setAttribute("viewBox", "0 0 10 10"); g.setAttribute("class", "rm-swatch"); g.setAttribute("aria-hidden", "true"); const r = doc.createElementNS(SVG, "rect"); r.setAttribute("class", c); r.setAttribute("width", "10"); r.setAttribute("height", "10"); g.appendChild(r); return g; };
    const figure = () => {
      const f = { svg: el("div", { class: "rm-drawing" }), fit: el("p", { class: "rm-fit" }), floor: el("p", { class: "rm-floor-line" }), shades: el("p", { class: "rm-shades" }),
        key: el("p", { class: "rm-key" }, el("span", null, W.key.seldom), [0, 1, 2, 3, 4].map((k) => swatch(`rm-s${k}`)), el("span", null, W.key.often), swatch("rm-empty"), el("span", null, W.key.empty)) };
      f.node = el("figure", { class: "rm-figure" }, f.svg, el("figcaption", null, f.key, f.fit, f.floor, f.shades));
      return f;
    };
    const fig = { now: figure(), then: figure() };
    const unitButtons = ["m", "ft"].map((u) => { const b = el("button", { type: "button", class: "rm-unit-choice", "data-unit": u }, u === "m" ? W.metres : W.feet); b.addEventListener("click", () => { st.unit = u; update(); }); return b; });
    // What people carry: four choices, each with a small picture, and a number for "another".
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
    const carry = CARRY.map((c) => {
      const r = el("input", { type: "radio", name: "rm-carry", id: `rm-carry-${c.id}`, value: c.id }), more = el("span", { class: "rm-choice-more" });
      r.addEventListener("change", () => {
        if (!r.checked) return;
        if (c.units) { st.now.carry = c.units; update(); } else { const v = readCarry(otherInput.value); if (v) { st.now.carry = v; update(); } else if (otherInput.focus) otherInput.focus(); }
      });
      return { c, r, more, node: el("label", { for: `rm-carry-${c.id}`, class: "rm-choice rm-carry-choice" }, r, icon(c.id), el("span", { class: "rm-choice-text" }, el("span", { class: "rm-choice-name" }, W.carry[c.id]), more)) };
    });
    const readCarry = (raw) => { const t = String(raw).trim(); return /^\d{1,3}$/.test(t) && +t >= 1 && +t <= CARRY_MAX ? +t : null; };
    const otherHint = el("span", { id: "rm-carry-n-hint", class: "rm-hint" }), carryNote = el("p", { class: "rm-note" });
    otherInput.addEventListener("input", () => {
      const v = readCarry(otherInput.value);
      otherInput.setAttribute("aria-invalid", v || otherInput.value.trim() === "" ? "false" : "true");
      if (v) { st.now.carry = v; update(otherInput); }
    });
    const carrySet = el("fieldset", { class: "rm-carry" }, el("legend", null, W.carry.legend), carry.map((x) => x.node),
      el("div", { class: "rm-carry-other" }, el("label", { for: "rm-carry-n" }, W.carry.otherLabel), otherInput, otherHint), carryNote);
    const where = WHERE.map((v) => { const r = el("input", { type: "radio", name: "rm-where", id: `rm-where-${v}`, value: v }); r.addEventListener("change", () => { if (r.checked) { st.where = v; if (st.change.products === v) delete st.change.products; update(); } }); return { v, r }; });
    const whereSet = el("fieldset", { class: "rm-where" }, el("legend", null, W.where.legend), where.map(({ v, r }) => el("label", { for: `rm-where-${v}`, class: "rm-choice" }, r, el("span", null, W.where[v]))));
    const oneDay = el("p", { class: "rm-note" });
    const ready = readyOf(rc, st, ok).map(() => { const b = el("button", { type: "button", class: "rm-ready" }); return b; });
    ready.forEach((b, i) => b.addEventListener("click", () => { const r = readyOf(rc, st, ok)[i]; if (r.change) { st.change = { ...r.change }; update(); } }));
    const back = el("button", { type: "button", class: "rm-back" }, W.asNow);
    back.addEventListener("click", () => { st.change = {}; update(); });
    const productsThen = el("p", { class: "rm-products-then" }), line = el("p", { class: "rm-line", "aria-live": "polite" }), intro = el("p", { class: "rm-intro" }), note = el("p", { class: "rm-note" });
    const cannotP = el("p", { class: "rm-cannot" }), countedP = el("p", { class: "rm-counted" }), lineNote = el("p", { class: "rm-note" });
    const people = o.onPeople ? el("button", { type: "button", class: "rm-people primary" }, W.people) : null;
    if (people) people.addEventListener("click", () => o.onPeople(payload()));

    // In the order a phone shows them. What both rooms share (what people carry, the unit) comes first; where the part is 760 px
    // wide or more (a container query in room.css) the two rooms stand side by side, their drawings level with each other.
    element.replaceChildren(el("section", { class: "rm", "aria-labelledby": "rm-head" },
      el("h2", { id: "rm-head" }, W.head), intro, note, cannotP,
      el("div", { class: "rm-shared" }, carrySet, el("div", { class: "rm-units", role: "group", "aria-label": W.unit }, el("span", { class: "rm-units-label" }, W.unit), unitButtons)),
      el("div", { class: "rm-pair" },
        el("h3", { id: "rm-now-head", class: "rm-t1" }, W.nowHead),
        el("div", { class: "rm-n1" }, whereSet, oneDay),
        el("div", { class: "rm-f1" }, fig.now.node),
        el("form", { class: "rm-form rm-x1", "aria-labelledby": "rm-now-head" }, KEYS.map((k) => field("now", k))),
        el("h3", { id: "rm-then-head", class: "rm-t2" }, W.thenHead),
        el("div", { class: "rm-r2" }, line, lineNote, el("div", { class: "rm-readies", role: "group", "aria-labelledby": "rm-then-head" }, ready, back), productsThen),
        el("div", { class: "rm-f2" }, fig.then.node),
        el("form", { class: "rm-form rm-x2", "aria-labelledby": "rm-then-head" }, KEYS.map((k) => field("then", k)))),
      countedP, people));

    function typed(which, key, raw, final) {
      const v = readValue(rc, key, raw, st.unit);
      const input = inputs[which][key];
      input.setAttribute("aria-invalid", v ? "false" : "true");
      if (!v) { const [lo, hi] = rangeText(rc, key, st.unit, lab.roomWords.words(lang)); hints[which][key].textContent = W.bad(lo, hi); return; }
      apply(which, v);
      if (final) input.value = valueText(key, which === "now" ? st.now : thenOf(st), st.unit);
      update(final ? null : input);
    }
    function step(which, key, dir) { apply(which, stepped(rc, key, which === "now" ? st.now : thenOf(st), dir)); update(null); }
    function apply(which, v) {
      if (which === "now") { Object.assign(st.now, v); for (const k of Object.keys(v)) if (st.change[k] === st.now[k]) delete st.change[k]; st.guessed = false; }
      else for (const [k, x] of Object.entries(v)) { if (x === st.now[k]) delete st.change[k]; else st.change[k] = x; }
    }
    function payload() {
      const t = changed(st) ? formOf(rc, thenOf(st)) : null;
      return { room: roomOf(rc, st.now), places: placesFor(st.where, ok), then: t && { ...t, carry: st.now.carry ?? null }, thenPlaces: st.change.products ? placesFor(st.change.products, ok) : null, unit: st.unit };
    }

    function update(typing) {
      const m = modelOf(lab, W, lang, st, file), w = lab.roomWords.words(lang);
      intro.textContent = m.intro; note.textContent = m.note || ""; cannotP.textContent = m.cannot; countedP.textContent = ok ? m.counted : "";
      for (const b of unitButtons) b.setAttribute("aria-pressed", String(b.getAttribute("data-unit") === st.unit));
      for (const which of ["now", "then"]) for (const k of KEYS) {
        const input = inputs[which][k], [lo, hi] = m.range[k], s = which === "now" ? st.now : thenOf(st), L = limitsOf(rc);
        if (input !== typing) { input.value = m.values[which][k]; input.setAttribute("aria-invalid", "false"); }
        if (input !== typing || input.getAttribute("aria-invalid") !== "true") hints[which][k].textContent = k === "length" ? W.lengthHint(lo, hi, w.len(L.bay, st.unit)) : W.fields[k].hint(lo, hi);
        const at = k === "length" ? [s.bays, L.bays] : k === "width" ? [s.widthM, L.widthM] : [s[k], k === "aisles" ? L.aisles : k === "levels" ? L.levels : L.perShelf];
        flag(steps[which][k].minus, "disabled", at[0] <= at[1][0] + 1e-9); flag(steps[which][k].plus, "disabled", at[0] >= at[1][1] - 1e-9);
        if (steps[which][k].unit) steps[which][k].unit.textContent = st.unit === "ft" ? "ft" : "m";
      }
      for (const { v, r } of where) r.checked = st.where === v;
      m.carry.choices.forEach((c, i) => { carry[i].r.checked = c.checked; carry[i].more.textContent = [c.holds, c.orders].filter(Boolean).join(", "); });
      if (otherInput !== typing) otherInput.value = m.carry.other ? String(m.carry.other) : "";
      otherHint.textContent = m.carry.other && m.carry.otherOrders ? `${W.carry.otherHint} ${m.carry.otherOrders}.` : m.carry.perOrder ? `${W.carry.otherHint} ${m.carry.perOrder}` : W.carry.otherHint;
      carryNote.textContent = m.carry.note || "";
      flag(whereSet, "hidden", !m.askWhere);
      oneDay.textContent = m.oneDay || "";
      m.ready.forEach((r, i) => {
        ready[i].textContent = r.text; ready[i].setAttribute("aria-pressed", String(r.pressed)); flag(ready[i], "disabled", !r.change);
      });
      flag(back, "disabled", !m.changed);
      productsThen.textContent = m.productsThen || "";
      for (const which of ["now", "then"]) {
        const f = fig[which], x = m[which];
        f.svg.replaceChildren(svgOf(doc, x.drawing, x.picture, W));
        f.fit.textContent = x.fit; f.floor.textContent = x.floor; f.shades.textContent = x.shades; flag(f.key, "hidden", !x.drawing.shaded);
        f.node.setAttribute("class", `rm-figure${x.holds ? "" : " rm-short"}`);
      }
      drawn = m;
      if (o.address && loc && hist && hist.replaceState) try { hist.replaceState(hist.state, "", searchWith(rc, loc.search, st) + (loc.hash || "")); } catch (_) { /* a page opened from a file may refuse */ }
      if (o.onRoom) try { o.onRoom(payload()); } catch (_) { /* the page's own fault */ }
      askLine();
    }
    // The rooms tool's line: after a short pause, the last one asked wins (an older count that ends later is dropped).
    function askLine() {
      const mine = ++token;
      if (cancel) cancel();
      lineNote.textContent = "";
      if (!ok) { line.textContent = file && file.error ? W.unread(file.error) : W.noFileLine; line.setAttribute("class", "rm-line rm-quiet"); settled = Promise.resolve(); return; }
      if (!changed(st)) { line.textContent = W.changeSomething; line.setAttribute("class", "rm-line rm-quiet"); settled = Promise.resolve(); return; }
      line.setAttribute("class", "rm-line rm-busy");
      line.textContent = W.counting;
      settled = new Promise((done) => {
        cancel = schedule(() => {
          cancel = null;
          if (mine !== token) return done();
          let r;
          try { r = lineOf(lab, lang, st, ok); } catch (e) { r = { kind: "error", text: W.countFailed(String(e && e.message || e)) }; }
          if (mine === token) { line.textContent = r.text; line.setAttribute("class", `rm-line rm-${r.kind}`); lineNote.textContent = r.notCarried ? W.carry.notCounted(String(carryOf(rc, st.now))) : ""; }
          done();
        }, 150);
      });
    }
    update(null);
    api = { ready: true, state: () => JSON.parse(JSON.stringify(st)), payload, model: () => drawn, settle: () => settled, element };
    return api;
  }

  return { mount, formOfRoom: formOf, guess, encode, decode, startState, searchWith, readOrders, countBoth, lineOf, readyOf, drawingOf, viewOf, modelOf, readValue, stepped, limitsOf, fitLine, maker };
});
