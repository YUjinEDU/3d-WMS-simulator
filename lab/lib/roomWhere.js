"use strict";
// The shop's own list of where each product stands (lab/lib/locations.js reads it) put onto the places of the count's block
// (lab/lib/roomCount.js): one rule, "given", instead of three. Pure: data in, data out; no sentences (roomWords.js), no files.
//
//   const w = whereOf(readLocations(text, { places }), table.items);   // table: readTable of the order file
//   w.refused / w.ask           the list cannot be put on a block (with numbers) / the parts of a code are not known yet
//   w.room                      what the list says about the room: { aisles, bays: { parity, along }, shelves }
//   w.read                      one code as read: { code, aisle, bay, shelf (its parts as written; null: none), at: { aisle, bay, level } }
//   const p = placeList(w, room, { bay1: "packing" | "back", sides: "odd-even" | "along", several: "nearest" | "farthest" });
//   p.list                      { product (as the order file names it): place id of the block }, for { rule: "given", list }
//   p.moved, p.scattered        products moved to the nearest free place (their shelf was full), ordered products with no place
//
// What a code says and the block does not know, each counted by the caller rather than asked (docs/data/locations.md
// section 2): which end of an aisle is bay 1, whether odd and even bays face each other across the aisle (then bays 1 and 2
// stand at the same place along it) or each side counts on its own, and which of a product's several places it is
// picked from. Aisles go in the order of their numbers; the shelf (level) and the side change no walking in the count,
// only which shelf fills up.
const rc = require("./roomCount");
const { normsOf } = require("./locations");

const natural = (a, b) => String(a).localeCompare(String(b), "en", { numeric: true, sensitivity: "base" });
/** A bay part as a number along the aisle: its digits ("07" -> 7), else the letters' place in the alphabet ("C" -> 3). */
function bayNumber(v) {
  const s = String(v ?? ""), d = /\d+/.exec(s);
  if (d) return Number(d[0]);
  const l = /[a-z]+/i.exec(s);
  return l ? [...l[0].toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) : null;
}

/**
 * The list against the orders. items: readTable(orderText).items. -> { ok, refused, ask, codes, room, places, unplaced, several,
 * notFollowing, listOnly, matchedBy } (places: Map order product -> [{ aisle, bay, level }], aisle the rank from 1). gapsEmpty: bay
 * numbers that no aisle uses are empty bays, not a cross aisle (the visitor said so; a stock list cannot tell them apart).
 */
function whereOf(locs, items, { gapsEmpty = false } = {}) {
  const out = { ok: false, refused: null, ask: null, question: null, codes: locs.codes ?? null, room: null, places: new Map(), unplaced: [], several: 0, notFollowing: [], listOnly: 0, matchedBy: null, gap: null, read: null };
  if (locs.errors?.length) { out.refused = { code: "listUnread", errors: locs.errors, ask: locs.ask }; return out; }
  if (locs.codes?.how === "unknown") { out.ask = locs.ask.find((a) => a.field === "places") ?? null; out.question = locs.question; return out; }
  const parts = locs.parts, notFollowing = new Set(locs.codes?.notFollowing ?? []);
  out.notFollowing = [...notFollowing];
  // The aisles in the order of their numbers; a code without an aisle part has none to put it in.
  const aisleVals = [...new Set(Object.values(parts).map((p) => p.aisle).filter((a) => a !== null))].sort(natural);
  const levelVals = [...new Set(Object.values(parts).map((p) => p.level).filter((l) => l !== null))].sort(natural);
  if (!aisleVals.length) { out.refused = { code: "noAisle" }; return out; }
  const [lo, hi] = rc.LIMITS.aisles;
  if (aisleVals.length > hi || aisleVals.length < lo) { out.refused = { code: "aisleCount", n: aisleVals.length, lo, hi }; return out; }
  const aisleOf = new Map(aisleVals.map((a, k) => [a, k + 1])), levelOf = new Map(levelVals.map((l, k) => [l, k + 1]));
  const placeOf = (code) => {
    const p = parts[code];
    if (!p || p.aisle === null || notFollowing.has(code)) return null;
    const bay = bayNumber(p.bay);
    return bay === null ? null : { aisle: aisleOf.get(p.aisle), bay, level: p.level === null ? 1 : levelOf.get(p.level), code };
  };
  // Products as the order file names them, matched as joinOrders matches them: the whole key ("base|size", a list by size),
  // else its base (a list by product, where every size shares the base's place).
  const norms = normsOf(), listed = new Map();
  for (const [name, f] of norms) {
    const m = new Map();
    for (const it of locs.items) { const k = f(it.product); if (!m.has(k)) m.set(k, []); m.get(k).push(it.place); }
    const hits = new Set(items.map((it) => String(it.sku)).filter((p) => m.has(f(p)) || m.has(f(p.split("|")[0])))).size;
    if (!out.matchedBy || hits > out.matchedBy.hits) { out.matchedBy = { name, hits }; listed.clear(); for (const [k, v] of m) listed.set(k, v); out.norm = f; }
  }
  const f = out.norm, ordered = [...new Set(items.map((it) => String(it.sku)))].sort(natural);
  const usedKeys = new Set();
  for (const p of ordered) {
    const k = listed.has(f(p)) ? f(p) : f(p.split("|")[0]), codes = listed.get(k) ?? [], at = [...new Set(codes)].map(placeOf).filter(Boolean);
    if (codes.length) usedKeys.add(k);
    if (!at.length) { out.unplaced.push(p); continue; }
    if (at.length > 1) out.several++;
    out.places.set(p, at);
  }
  out.listOnly = [...listed.keys()].filter((k) => !usedKeys.has(k)).length;
  // Under half the ordered products found in the list: the names are likely written another way, not the shop's places.
  if (out.places.size < ordered.length / 2) { out.refused = { code: "listFew", placed: out.places.size, ordered: ordered.length }; return out; }
  // The room as the list says it: aisles, bays along an aisle (numbered across both sides, or along each), shelves.
  const bays = [...out.places.values()].flat().map((x) => x.bay).concat(Object.keys(parts).map(placeOf).filter(Boolean).map((x) => x.bay));
  const maxBay = bays.length ? Math.max(...bays) : 0;
  out.room = { aisles: aisleVals.length, bays: { along: maxBay, parity: Math.ceil(maxBay / 2) }, shelves: Math.max(1, levelVals.length), aisleNames: aisleVals };
  // A cross aisle in the middle shows as bay numbers that no aisle uses, between ones that all use.
  const used = new Set(bays), missing = [];
  for (let b = 1; b <= maxBay; b++) if (!used.has(b)) missing.push(b);
  const runs = [];
  for (const b of missing) { const r = runs.at(-1); if (r && r[1] === b - 1) r[1] = b; else runs.push([b, b]); }
  const middle = runs.filter(([a, b]) => a > 1 && b < maxBay && b - a + 1 >= 2);
  if (middle.length && !gapsEmpty) { out.refused = { code: "crossAisle", from: middle[0][0], to: middle[0][1], max: maxBay }; return out; }
  // One code of the visitor's own, as it was read: its parts as written and where they put it, so a list read wrongly shows itself
  // (docs/design/two-rooms.md). The code where a wrong reading would show most (a bay and a shelf other than 1 and unlike each
  // other), the first such in the order of the products.
  const telling = (x) => (x.bay > 1) + (x.level > 1) + (x.bay !== x.level) + (aisleVals.length > 1 && x.aisle > 1);
  const at = [...out.places.values()].flat().reduce((best, x) => (!best || telling(x) > telling(best) ? x : best), null);
  out.read = at ? { code: at.code, aisle: parts[at.code].aisle, bay: parts[at.code].bay, shelf: parts[at.code].level, at } : null;
  out.ok = true;
  return out;
}

/** Deterministic shuffle (the count's own seeded order is not reached from here): a 32-bit LCG. */
function shuffled(a, seed) {
  let s = seed >>> 0;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32), out = a.slice();
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/**
 * The list on one block room (roomCount's form, normalized: aisles, bays, levels, productsPerShelf). hyp: how the codes run
 * (see the top). -> { list, moved, scattered, ok, problem }
 */
function placeList(w, roomIn, { bay1 = "back", sides = "odd-even", several = "nearest" } = {}) {
  const { room } = rc.normalizeRoom(roomIn);
  if (!room) return { ok: false, problem: "room" };
  if (room.aisles !== w.room.aisles) return { ok: false, problem: "aisles" };
  const per = room.productsPerShelf, P = sides === "odd-even" ? w.room.bays.parity : w.room.bays.along, two = (n) => String(n).padStart(2, "0");
  // Along the aisle in proportion: the list's position p of P stands in the block's bay of the same share of the length.
  const bayOf = (b) => {
    const pos = sides === "odd-even" ? Math.ceil(b / 2) : b, k = Math.min(room.bays, Math.floor(((pos - 0.5) / P) * room.bays) + 1); // 1 = the list's bay 1 end
    return bay1 === "back" ? k : room.bays + 1 - k; // the block counts bays from the back (bay 1 farthest from packing)
  };
  const sideOf = (b, n) => (sides === "odd-even" ? (b % 2 ? "N" : "S") : n % 2 ? "S" : "N");
  const shelfOf = (l) => Math.min(room.levels, l);
  const id = (a, s, b, l) => `${two(a)}-${s}-${two(b)}-${l}`, taken = new Map();
  const free = (k) => (taken.get(k) ?? 0) < per;
  // The nearest shelf with room: the same aisle, bays outwards, the other side, the other shelves; then the next aisles.
  const nearestFree = (a, s, b, l) => {
    for (let da = 0; da < room.aisles; da++) for (const aa of da ? [a - da, a + da] : [a]) {
      if (aa < 1 || aa > room.aisles) continue;
      for (let db = 0; db < room.bays; db++) for (const bb of db ? [b - db, b + db] : [b]) {
        if (bb < 1 || bb > room.bays) continue;
        for (const ss of s === "N" ? ["N", "S"] : ["S", "N"]) for (let dl = 0; dl < room.levels; dl++) for (const ll of dl ? [l - dl, l + dl] : [l]) {
          if (ll < 1 || ll > room.levels) continue;
          const k = id(aa, ss, bb, ll);
          if (free(k)) return k;
        }
      }
    }
    return null;
  };
  // A product with several places is picked from the one nearest packing (or, to see whether it matters, the farthest).
  const pl = rc.placesOf(room, rc.geometryOf(room)), costOf = new Map(pl.locs.map((l) => [l.id, l.cost])), cost = (x) => costOf.get(id(x.aisle, "N", bayOf(x.bay), 1));
  const list = {};
  let moved = 0, n = 0;
  const entries = [...w.places].sort((x, y) => natural(x[0], y[0]));
  for (const [p, at] of entries) {
    const pick = at.length === 1 ? at[0] : at.slice().sort((x, y) => (several === "nearest" ? cost(x) - cost(y) : cost(y) - cost(x)) || x.aisle - y.aisle || natural(x.code, y.code))[0];
    const a = pick.aisle, b = bayOf(pick.bay), s = sideOf(pick.bay, n++), l = shelfOf(pick.level), want = id(a, s, b, l);
    const k = free(want) ? want : nearestFree(a, s, b, l);
    if (k === null) return { ok: false, problem: "full" };
    if (k !== want) moved++;
    taken.set(k, (taken.get(k) ?? 0) + 1);
    list[p] = k;
  }
  // Ordered products without a place in the list: on the free shelves, in no order (seeded), so that they are not all near packing.
  const freeShelves = [];
  for (let a = 1; a <= room.aisles; a++) for (const s of ["N", "S"]) for (let b = 1; b <= room.bays; b++) for (let l = 1; l <= room.levels; l++) {
    const k = id(a, s, b, l);
    for (let c = taken.get(k) ?? 0; c < per; c++) freeShelves.push(k);
  }
  const deal = shuffled(freeShelves, 7001);
  if (deal.length < w.unplaced.length) return { ok: false, problem: "full" };
  w.unplaced.forEach((p, i) => { list[p] = deal[i]; });
  return { ok: true, list, moved, scattered: w.unplaced.length };
}

module.exports = { whereOf, placeList, bayNumber };
