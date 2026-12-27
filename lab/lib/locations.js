"use strict";
// The reader of a location file: a list of "product, place" (what stands where today), as a stock list, a bin import or a place assignment.
// Nobody gives the simulator a map of the room; this is the second file a visitor brings so that the answer can say "your room".
//
//   const r = readLocations(text, { columns, places });
//   r.errors      sentences: the file was refused, or a field is not clear (then r.ask says what is asked; r.question is the same in one sentence)
//   r.warnings    sentences about what was read on a doubt or left out (rows with no place, codes that do not follow the pattern)
//   r.header, r.at { product, place, qty }  the columns (indexes into header; qty undefined when the file has none), r.reading, r.seen as columns.js gives them
//   r.items       [{ product, place, qty }]  one per row that has a product and a place, as written (qty a number or undefined)
//   r.parts       { "<place as written>": { aisle, bay, level, position } }  the parts of every code that follows the pattern (strings as written, null where
//                 the code has none); {} while it is not known which part is the aisle
//   r.codes       { how: "labels" | "answer" | "unknown", pattern, following, notFollowing: [codes], example }  what the codes look like
//   r.ask         what is not clear, as data (the page turns it into a form). Columns: the shape of columns.js (field "product"|"place"|"qty"). Parts:
//                 [{ field: "places", kind: "parts", code, parts: ["E","12","16","03"], questions: [{ role, label, text, choices: [{ part, text }], none }],
//                    candidates: [], best: { aisle, bay, level }, option: { places: { aisle: 1, bay: 2, level: 3 } } }] or, when the parts cannot be seen in the
//                 code (482915), kind "cut": { code, proposal: { cut: [2,2,2], aisle: 0, bay: 1, level: 2 }, option: { places: proposal } }
//   r.question    the question for the parts in one sentence (always with the word aisle); absent when the parts are known
//   r.room        what the file says about the room, as data (aisles, bays per aisle, shelves, places in use, products per place, products with several places,
//                 codes that do not follow) and r.room.said, the same in sentences
//
// The answer to the question goes back in as options.places: { cut?: [2,2,2], aisle: 0, bay: 1, level: 2, position?: 3 } where the numbers count the parts of
// the code from 0 (the parts the question showed), or the pieces of the cut; a part or an array of parts (joined); null says "it has none". aisle, bay and level
// must be answered (null is an answer); position may stay out.
//
//   joinOrders(locations, orderText) -> { ok, errors, said, ordered, withPlace, without, ... }  how much of what was ordered has a place
//
// What is not written again: the parts of a name (columns.js, profile "locations"), the header and separator (orders.js findTable, csv.js), the cell readers.

const { parse, number, when } = require("./csv");
const { readColumns, readingSentence, askSentence, columnsSetting, tagsOf, nameScores } = require("./columns");
const { findTable, readTable } = require("./orders");

const cellOf = (c) => { const a = when(c, "dmy"); return a.kind ? a : when(c, "mdy"); };
const ALIAS = { sku: ["handle"] }; // a name that is a product only in this kind of file (Shopify's inventory import calls the product its "Handle")
const plain = (s) => String(s).toLowerCase().replace(/[\s_-]/g, "");
function knownIn(hdr) {
  const out = {};
  for (const [field, aliases] of Object.entries(ALIAS)) out[field] = hdr.map((h, i) => (aliases.some((a) => plain(a) === plain(h)) ? i : -1)).filter((i) => i >= 0);
  return out;
}
const FIELD_OF = { product: "sku", sku: "sku", place: "place", qty: "qty" };
const OUT_FIELD = { sku: "product", place: "place", qty: "qty" };
const nice = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const pct = (x) => `${Math.round(x * 100)} %`;
const quote = (s) => `"${s}"`;
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// ---- columns
function chosenOf(columns) {
  const chosen = {};
  for (const [k, v] of Object.entries(columns ?? {})) {
    if (!(k in FIELD_OF)) throw Error(`columns: unknown field "${k}" for a location file (fields: product, place, qty)`);
    chosen[FIELD_OF[k]] = v;
  }
  return chosen;
}
const questionOfAsk = (x) => askSentence(x);
const asked = (a) => ({ ...a, field: OUT_FIELD[a.field] ?? a.field, option: a.option ? Object.fromEntries(Object.entries(a.option).map(([k, v]) => [OUT_FIELD[k] ?? k, v])) : a.option });

// ---- the parts of a code
// A code is cut into pieces: runs of letters and runs of digits; what lies between them (a hyphen, a slash, a dot, a space) is only where they part.
const PIECES = /(\p{L}+)|(\p{N}+)/gu;
function piecesOf(code) {
  const out = []; let m, last = 0, shape = "";
  PIECES.lastIndex = 0;
  while ((m = PIECES.exec(code))) { shape += code.slice(last, m.index) + (m[1] ? "A" : "9"); last = m.index + m[0].length; out.push({ type: m[1] ? "A" : "9", v: m[0] }); }
  shape += code.slice(last);
  return { pieces: out, shape };
}
const fold = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// A label inside a code says which part it is (the rule of the exam: aisle, alley, Gang = aisle; rack, bay, section = bay; shelf, level, tier = level;
// position, slot, bin = position); a room, a zone or a warehouse is none of the four. Words of the languages of the word lists; only words of two letters or more.
const ROLE_WORDS = {
  aisle: "aisle aisles alley alleys gang gange allee pasillo pasillos corsia corsie couloir passage gangnr",
  bay: "rack racks bay bays section sektion regal regale regalnr travee estante estantes scaffale scaffali rek reol",
  level: "shelf shelves level levels tier tiers ebene etage niveau nivel livello nivell stufe fachboden regalboden plank hylla hylly",
  position: "position pos slot slots bin bins fach platz stellplatz casier emplacement plaats",
};
const NONE_WORDS = new Set("room rm zone warehouse wh area hall halle site bereich stock lager depot building bldg".split(" "));
const ROLE_OF = new Map();
for (const [role, words] of Object.entries(ROLE_WORDS)) for (const w of words.split(" ")) ROLE_OF.set(w, role);
/** The roles a code names with labels: { aisle: "5", bay: "27" } (needs two different roles; one label alone, "Shelf 61", is a name and not a position). */
function labelsOf(code) { return labelsAt(code)?.got ?? null; }
/** The same with where the values are among the pieces of the code: { got: { aisle: "5" }, at: { aisle: 1 } }. */
function labelsAt(code) {
  const { pieces } = piecesOf(code), got = {}, at = {};
  pieces.forEach((p, i) => {
    if (p.type !== "A" || p.v.length < 2) return;
    const role = ROLE_OF.get(fold(p.v));
    if (!role || role in got) return;
    const next = pieces[i + 1];
    if (next && (next.type === "9" || (next.v.length <= 2 && !ROLE_OF.has(fold(next.v)) && !NONE_WORDS.has(fold(next.v))))) { got[role] = next.v; at[role] = i + 1; }
  });
  return Object.keys(got).length >= 2 ? { got, at } : null;
}
const ROLES = ["aisle", "bay", "level", "position"];
const blankParts = () => ({ aisle: null, bay: null, level: null, position: null });

/** What the codes of a file look like: the shape most of them have, the codes that have another, the pieces of the first code. */
function patternOf(codes) {
  const count = new Map(), first = new Map();
  for (const c of codes) { const sh = piecesOf(c).shape; count.set(sh, (count.get(sh) ?? 0) + 1); if (!first.has(sh)) first.set(sh, c); }
  const shapes = [...count].sort((a, b) => b[1] - a[1]);
  const [shape, n] = shapes[0] ?? ["", 0];
  const following = codes.filter((c) => piecesOf(c).shape === shape), notFollowing = codes.filter((c) => piecesOf(c).shape !== shape);
  return { shape, following, notFollowing, example: first.get(shape) ?? codes[0] ?? null, share: codes.length ? n / codes.length : 0 };
}
/** Digit runs that fill the code with no mark between (482915, 03012): where the parts begin cannot be seen. */
function fusedIn(following) {
  if (!following.length) return false;
  const lens = following.map((c) => piecesOf(c).pieces.filter((p) => p.type === "9").map((p) => p.v.length));
  const n = lens[0].length;
  if (!n || lens.some((l) => l.length !== n)) return false;
  // a digit run of 4 or more with nothing in it to part it (of two lengths too: 103204 and 94006); runs of 3 ("A103") are still shown as pieces
  for (let k = 0; k < n; k++) { const col = lens.map((l) => l[k]); if (Math.max(...col) >= 4 && Math.min(...col) >= 3) return true; }
  return false;
}
/** A first cut of a code whose parts cannot be seen: pairs of characters, a letter on its own (07A03012 -> 2, 1, 2, 2, 1). */
function proposeCut(code) {
  const cut = [];
  for (const p of piecesOf(code).pieces) {
    if (p.type === "A") { cut.push(p.v.length); continue; }
    let n = p.v.length;
    while (n > 0) { const w = n >= 2 ? 2 : 1; cut.push(w); n -= w; }
  }
  return cut;
}
const slices = (code, cut) => { const out = []; let at = 0; for (const w of cut) { out.push(code.slice(at, at + w)); at += w; } return out; };

/** The parts a visitor can choose from in the first code: pieces, or the pieces of a cut. */
function choicesOf(code, answer) {
  if (answer?.cut) return slices(code, answer.cut);
  return piecesOf(code).pieces.map((p) => p.v);
}
/** My guess for which part is which, offered as a proposal and never used unasked: the parts that change are aisle, bay, level in the order they come. */
function proposal(example, following) {
  const pieces = piecesOf(example).pieces.map((p) => p.v), vary = pieces.map((_, k) => new Set(following.map((c) => piecesOf(c).pieces[k]?.v)).size > 1);
  const v = pieces.map((_, k) => k).filter((k) => vary[k]);
  if (v.length >= 3) return { aisle: v[0], bay: v[1], level: v[2] };
  if (v.length === 2) return { aisle: v[0], bay: v[1], level: null };
  return { aisle: null, bay: null, level: null };
}

const ROLE_LABEL = { aisle: "aisle", bay: "bay (the place along the aisle)", level: "shelf (the level, one above the other)", position: "position on the shelf" };
function partsAsk(codes, pat) {
  const code = pat.example, parts = choicesOf(code), best = proposal(code, pat.following);
  const roles = parts.length >= 4 ? ROLES : ROLES.slice(0, 3);
  const questions = roles.map((role) => ({ role, label: ROLE_LABEL[role], text: `Which part of "${code}" is the ${ROLE_LABEL[role]}?`, choices: parts.map((text, part) => ({ part, text })), none: "it has none", best: best[role] ?? null }));
  const show = (k) => (k === null || k === undefined ? "none" : quote(parts[k]));
  const say = `${quote(code)}, the first place of your file, is cut into ${parts.map(quote).join(", ")}. Which part is the aisle, which the bay (the place along the aisle) and which the shelf (the level)? Any of them can be "it has none".`;
  const guess = best.aisle !== null || best.bay !== null ? ` My guess, to be confirmed: aisle ${show(best.aisle)}, bay ${show(best.bay)}, shelf ${show(best.level)}.` : "";
  const option = { places: { aisle: best.aisle, bay: best.bay, level: best.level } };
  return { ask: { field: "places", kind: "parts", label: "aisle, bay and shelf", code, parts, questions, candidates: [], best, option, samples: pat.following.slice(0, 3) },
    question: `${say}${guess} Say so with places ${JSON.stringify(option.places)} (the parts are numbered from 0; null: it has none).` };
}
function cutAsk(codes, pat) {
  const code = pat.example, cut = proposeCut(code), pieces = slices(code, cut), proposalOf = { cut, aisle: cut.length > 0 ? 0 : null, bay: cut.length > 1 ? 1 : null, level: cut.length > 2 ? 2 : null };
  const lens = [...new Set(pat.following.map((c) => c.length))];
  const what = /^\d+$/.test(code) ? `${code.length} digits with nothing between them` : "a code with no mark between its numbers";
  const sizes = proposalOf.level !== null ? `${cut[0]}, ${cut[1]} and ${cut[2]}` : cut.join(" and ");
  const question = `The parts of ${quote(code)}, the first place of your file, cannot be seen: it is ${what}${lens.length > 1 ? " (your places are not all as long)" : ""}. How many characters has the aisle, how many the bay and how many the shelf (the level)? My proposal, to be confirmed: ${sizes} ("${pieces.slice(0, 3).join('", "')}"). Say so with places ${JSON.stringify({ cut, aisle: proposalOf.aisle, bay: proposalOf.bay, level: proposalOf.level })} (the pieces of the cut are numbered from 0; null: it has none).`;
  return { ask: { field: "places", kind: "cut", label: "aisle, bay and shelf", code, parts: pieces, questions: [], candidates: [], best: proposalOf, option: { places: proposalOf }, samples: pat.following.slice(0, 3) }, question };
}

/** The parts of every code that follows the pattern, from the visitor's answer. Throws a sentence when the answer does not fit the codes. */
function partsFromAnswer(following, answer) {
  for (const r of ["aisle", "bay", "level"]) if (!Object.hasOwn(answer, r)) throw Error(`places: "${r}" is not answered (a part number, or null for "it has none")`);
  const out = {};
  for (const code of following) {
    const pc = answer.cut ? slices(code, answer.cut) : piecesOf(code).pieces.map((p) => p.v), p = blankParts();
    if (answer.cut && code.length !== answer.cut.reduce((a, b) => a + b, 0)) continue; // not as long as the cut: it does not follow, and the caller lists it
    for (const r of ROLES) {
      const at = answer[r];
      if (at === null || at === undefined) continue;
      const list = [].concat(at);
      if (list.some((k) => !Number.isInteger(k) || k < 0 || k >= pc.length)) throw Error(`places: ${r} = ${JSON.stringify(at)}, but "${code}" has the parts ${pc.map(quote).join(", ")} (counted from 0)`);
      p[r] = list.map((k) => pc[k]).join("");
    }
    out[code] = p;
  }
  return out;
}

// ---- the room, as the file says it
function roomOf(items, codes, parts, pat, how) {
  const placeOf = new Map(), productsOf = new Map();
  for (const it of items) {
    if (!placeOf.has(it.place)) placeOf.set(it.place, new Set());
    placeOf.get(it.place).add(it.product);
    if (!productsOf.has(it.product)) productsOf.set(it.product, new Set());
    productsOf.get(it.product).add(it.place);
  }
  const per = [...placeOf.values()].map((s) => s.size), several = [...productsOf.values()].filter((s) => s.size > 1).length;
  const room = { placesInUse: placeOf.size, products: productsOf.size, productsPerPlace: { max: per.length ? Math.max(...per) : 0, median: median(per) }, productsWithSeveralPlaces: several,
    notFollowing: pat.notFollowing, aisles: null, baysPerAisle: null, levels: null, shelvesAbove: null, known: how !== "unknown" };
  const said = [];
  const places = pat.following.filter((c) => parts[c]);
  if (places.length) {
    const asl = new Map(), lv = new Set(), above = new Map();
    for (const c of places) {
      const p = parts[c], a = p.aisle ?? "", b = p.bay ?? "", l = p.level ?? "";
      if (!asl.has(a)) asl.set(a, new Set());
      asl.get(a).add(b);
      if (p.level !== null) lv.add(l);
      const k = `${a}\u0001${b}`; if (!above.has(k)) above.set(k, new Set()); above.get(k).add(l);
    }
    const hasAisle = places.some((c) => parts[c].aisle !== null), hasBay = places.some((c) => parts[c].bay !== null), hasLevel = places.some((c) => parts[c].level !== null);
    room.aisles = hasAisle ? asl.size : null;
    if (hasBay) { const bays = [...asl.values()].map((s) => s.size); room.baysPerAisle = { min: Math.min(...bays), median: median(bays), max: Math.max(...bays) }; }
    if (hasLevel) { room.levels = lv.size; room.shelvesAbove = Math.max(...[...above.values()].map((s) => s.size)); }
  }
  said.push(`${nice(room.placesInUse)} ${room.placesInUse === 1 ? "place holds" : "places hold"} products${room.known && room.aisles !== null ? `, in ${nice(room.aisles)} ${room.aisles === 1 ? "aisle" : "aisles"}` : ""}${room.baysPerAisle ? `, ${room.baysPerAisle.min === room.baysPerAisle.max ? room.baysPerAisle.max : `${room.baysPerAisle.min} to ${room.baysPerAisle.max}`} bays along an aisle` : ""}${room.shelvesAbove ? `, up to ${room.shelvesAbove} ${room.shelvesAbove === 1 ? "shelf" : "shelves"} one above the other` : ""}.`);
  said.push(`${nice(room.products)} ${room.products === 1 ? "product" : "products"}: ${nice(several)} stand${several === 1 ? "s" : ""} in more than one place; the busiest place holds ${nice(room.productsPerPlace.max)}.`);
  if (how === "unknown") said.push("Aisles, bays and shelves can be counted when it is known which part of a code is which (the question above).");
  if (pat.notFollowing.length) said.push(`${nice(pat.notFollowing.length)} ${pat.notFollowing.length === 1 ? "code does" : "codes do"} not look like the others (${pat.notFollowing.slice(0, 5).map(quote).join(", ")}${pat.notFollowing.length > 5 ? ", ..." : ""}), so ${pat.notFollowing.length === 1 ? "it is" : "they are"} left out of the count of aisles, bays and shelves; ${pat.notFollowing.length === 1 ? "its rows stay" : "their rows stay"} in the list.`);
  room.said = said;
  return room;
}

/**
 * The file as a list of products and places. See the top of the file for what comes back. options: columns { product, place, qty } (the header cells that
 * are those), places (the answer to the question about the parts of a code).
 */
/** Other columns whose cells look like places on shelves (a letter or a mark with numbers in them, several different ones): offered when the one read is only a warehouse. */
function placeLike(header, rows, skip) {
  const out = [];
  header.forEach((h, j) => {
    if (skip.has(j)) return;
    const col = rows.map((r) => String(r.cells[j] ?? "").trim()).filter(Boolean);
    if (col.length < 0.5 * rows.length || new Set(col).size < 2) return;
    const codeLike = col.filter((c) => /\d/.test(c) && /[\p{L}\-./_:]/u.test(c) && !/^[+-]?\d+([.,]\d+)?$/.test(c) && !cellOf(c).kind).length / col.length; // not a plain number, not a date
    if (codeLike >= 0.7) out.push({ column: h, samples: [...new Set(col)].slice(0, 3) });
  });
  return out;
}
function readLocations(text, options = {}) {
  const chosen = chosenOf(options.columns), res = { errors: [], warnings: [], header: [], at: {}, items: [], parts: {}, ask: [] };
  let table;
  try {
    // A header further down is looked for only under a notice (a first line much narrower than the rows): a data row such as "SKU-1000, , Lagerplatz11" names a product and a place too.
    const filled = (cells) => cells.filter((c) => String(c).trim() !== "").length;
    const notice = (first, rest) => filled(first) < 0.6 * Math.max(0, ...rest.slice(0, 5).map((r) => filled(r.cells)));
    table = findTable(text, (hdr) => readColumns(hdr, [], { chosen, known: knownIn(hdr), when: cellOf, profile: "locations" }).at, ["sku", "place"], notice);
  } catch (e) { res.errors.push(String(e.message)); return res; }
  const { header, rows, sep, headerLine } = table;
  res.header = header;
  const detail = readColumns(header, rows, { chosen, known: knownIn(header), when: cellOf, profile: "locations" });
  // What only one column can be is taken, and said; a person would not be asked. The place: no name says it, a column of the file names a warehouse or a place, and one column holds codes
  // with numbers in them. The product: the place is certain, and one column holds codes that differ from row to row.
  const whWord = header.find((h) => { const t = tagsOf(h); return t.wh > 0 || t.locw > 0 || t.place > 0; });
  // a column is taken by its cells only when its name says nothing else (no order, name, address, serial, date ...)
  const plainName = (h) => Object.entries(tagsOf(h)).every(([k, v]) => typeof v !== "number" || v === 0 || ["id", "product", "strong", "realProduct", "itemOnly", "place", "locw"].includes(k));
  const takeOnly = (field) => {
    const a = detail.ask.find((x) => x.field === field);
    if (!a || a.candidates.length !== 1 || !plainName(a.candidates[0].column)) return null;
    const j = header.indexOf(a.candidates[0].column);
    if (j < 0 || j === detail.at.sku || j === detail.at.place) return null;
    detail.at[field] = j; detail.ask = detail.ask.filter((x) => x !== a); detail.reading.push({ field, label: a.label, column: header[j], how: "cells" });
    return { column: header[j], samples: (a.candidates[0].samples ?? []).slice(0, 3).map(quote).join(", ") };
  };
  const placeTaken = detail.at.place === undefined && whWord !== undefined && !chosen.place ? takeOnly("place") : null;
  if (placeTaken) detail.notes = [...(detail.notes ?? []), `No column is called a place, so "${placeTaken.column}" is read as the place: its cells are codes with numbers in them (${placeTaken.samples}) and "${whWord}" names the warehouse.`];
  const placeName = detail.at.place === undefined ? null : tagsOf(header[detail.at.place]);
  if (detail.at.sku === undefined && !chosen.sku && detail.at.place !== undefined && (placeTaken || placeName.place > 0 || placeName.locw > 0)) {
    // Only a column whose name says nothing else (no order, name, address, serial ...) and in a file that has a count of things (a place list with a postal code or a name is not a stock list).
    const a = detail.ask.find((x) => x.field === "sku"), name = a && a.candidates.length === 1 ? tagsOf(a.candidates[0].column) : null;
    const plain = name && Object.entries(name).every(([k, v]) => typeof v !== "number" || v === 0 || ["id", "product", "strong", "realProduct", "itemOnly"].includes(k));
    const counts = header.some((h, j) => j !== detail.at.place && header[j] !== a?.candidates[0]?.column && (detail.at.qty === j || tagsOf(h).qty > 0 || (() => { const c = rows.map((r) => String(r.cells[j] ?? "").trim()).filter(Boolean); return c.length >= 0.5 * rows.length && c.filter((x) => /^\d{1,6}$/.test(x)).length >= 0.9 * c.length; })()));
    const t = plain && counts ? takeOnly("sku") : null;
    if (t) detail.notes = [...(detail.notes ?? []), `"${t.column}" is read as the product: the place is certain ("${header[detail.at.place]}") and it is the one column whose cells are codes that differ from row to row (${t.samples}).`];
  }
  res.reading = detail.reading.map((r) => ({ ...r, field: OUT_FIELD[r.field] ?? r.field })); res.seen = detail.seen; res.notes = detail.notes ?? [];
  res.at = { product: detail.at.sku, place: detail.at.place, qty: detail.at.qty };
  res.warnings.push(...res.notes);
  if (detail.seen?.length) res.warnings.push(readingSentence({ reading: res.reading, seen: detail.seen }));
  if (headerLine > 1) res.warnings.push(`The header is on line ${headerLine}; the lines above it were ignored.`);
  // A file whose product or place is not clear is not read; what is asked is said with the names of the columns.
  for (const a of detail.ask) {
    const x = asked(a);
    res.ask.push(x);
    if (a.field === "qty") { res.warnings.push(`${questionOfAsk(x)} Without it every row counts as a product that stands there, with no quantity.`); continue; } // a quantity helps and is not needed
    res.errors.push(a.candidates.length ? askSentence(x) : `no ${a.label} column found: no column's name says it, and no column's cells look like one. Name it with ${columnsSetting({ [OUT_FIELD[a.field] ?? a.field]: "<header>" })}.`);
  }
  if (res.errors.length) return res;
  // A file with an order number is a file of orders, whatever a column called "Item Location" says: its places are where the goods ship from, not where they stand.
  const orderCol = header.findIndex((h, j) => j !== detail.at.sku && j !== detail.at.place && nameScores(tagsOf(h)).order >= 0.85);
  const withDigit = rows.filter((r) => /\d/.test(r.cells[detail.at.place] ?? "")).length / Math.max(1, rows.length); // a bin has a number in it; a city or a country does not
  if (orderCol >= 0 && !(tagsOf(header[detail.at.place]).place > 0) && withDigit < 0.5) { res.errors.push(`this looks like a file of orders (the column "${header[orderCol]}" holds order numbers), not a list of where products stand. Give the file that has a product and its place.`); return res; }
  // The rows.
  const at = detail.at, noPlace = [], noProduct = [], badQty = [];
  for (const { line, cells } of rows) {
    const product = (cells[at.sku] ?? "").trim(), place = (cells[at.place] ?? "").trim();
    if (!product && !place) continue;
    if (!place) { noPlace.push(line); continue; }
    if (!product) { noProduct.push(line); continue; }
    let qty;
    if (at.qty !== undefined) { const raw = (cells[at.qty] ?? "").trim(); if (raw !== "") { const n = number(raw, sep); if (Number.isFinite(n)) qty = n; else badQty.push(line); } }
    res.items.push({ product, place, qty });
  }
  const lines = (a) => `line${a.length === 1 ? "" : "s"} ${a.slice(0, 5).join(", ")}${a.length > 5 ? ` and ${a.length - 5} more` : ""}`;
  if (noPlace.length) res.warnings.push(`${noPlace.length} ${noPlace.length === 1 ? "row has" : "rows have"} a product and no place and ${noPlace.length === 1 ? "was" : "were"} left out (${lines(noPlace)}).`);
  if (noProduct.length) res.warnings.push(`${noProduct.length} ${noProduct.length === 1 ? "row has" : "rows have"} a place and no product and ${noProduct.length === 1 ? "was" : "were"} left out (${lines(noProduct)}).`);
  if (badQty.length) res.warnings.push(`The quantity of ${lines(badQty)} is not a number; those rows are read without a quantity.`);
  if (at.qty === undefined) res.warnings.push("No quantity column: the file says where a product stands and not how many.");
  if (!res.items.length) { res.errors.push("no rows with a product and a place"); return res; }
  const distinct = new Set(res.items.map((i) => i.place));
  const named = options.columns && options.columns.place !== undefined; // the visitor said it is the place: not second-guessed
  const noDigit = ![...distinct].some((p) => /\d/.test(p) || tagsOf(p).place > 0 || ROLE_OF.has(fold(p.split(/[^\p{L}]+/u)[0] ?? ""))); // a number in it, or a word of shelves ("Scaffale A"), and it is a place
  const rival = () => { const c = placeLike(header, rows, new Set([at.sku, at.place, at.qty])); if (!c.length) return ""; res.ask.push({ field: "place", kind: "column", label: "place", candidates: c, option: { place: c[0].column } }); return " " + askSentence({ field: "place", label: "place", candidates: c, option: { place: c[0].column } }); };
  const switchTo = (why) => { // one other column holds codes: the place is read from it, said, and the file is read again with that column named
    const c = named ? [] : placeLike(header, rows, new Set([at.sku, at.place, at.qty]));
    if (c.length !== 1) return null;
    const again = readLocations(text, { ...options, columns: { ...(options.columns ?? {}), place: c[0].column } });
    again.warnings.unshift(`"${header[at.place]}" ${why}, so the place is read from "${c[0].column}" (${c[0].samples.map(quote).join(", ")}).`);
    return again;
  };
  if (!named && res.items.length >= 6 && distinct.size >= 2 && distinct.size <= 3 && noDigit && !(tagsOf(header[at.place]).place > 0)) {
    const sw = switchTo(`has only ${distinct.size} names with no numbers (${[...distinct].map(quote).join(", ")}), the warehouses`); if (sw) return sw; res.errors.push(`the places in "${header[at.place]}" are only ${distinct.size} names with no numbers (${[...distinct].map(quote).join(", ")}): they look like warehouses, not places on a shelf, so the file does not say where "${header[at.product ?? at.sku]}" stands. If they are shelves, say so with ${columnsSetting({ place: header[at.place] })}.${rival()}`); return res; }
  if (distinct.size === 1 && res.items.length >= 3 && !named) {
    const sw = switchTo(`says ${quote([...distinct][0])} in every row`); if (sw) return sw; res.errors.push(`every row has the same place (${quote([...distinct][0])} in "${header[at.place]}"): that is a warehouse, not a bin, so the file does not say where each product stands. Name the column that does with ${columnsSetting({ place: "<header>" })}.${rival()}`); return res; }
  if (distinct.size === 2 && res.items.length >= 6) res.warnings.push(`Only two different places (${[...distinct].map(quote).join(" and ")}): they look like warehouses or zones more than shelves.`);
  // A list of shelves with the barcode of each shelf: its only "product" is a barcode, and it pairs one to one with the places, with no quantity.
  const BARCODE = new Set("barcode barcodes barkod barkodu ean gtin upc jan streepjescode codigo barras bar code codice barre".split(" "));
  const prodWords = tagsOf(header[at.product ?? at.sku]).words.map(fold), oneToOne = new Set(res.items.map((i) => i.product)).size === res.items.length && distinct.size === res.items.length;
  if (!(options.columns && (options.columns.product !== undefined || options.columns.sku !== undefined)) && at.qty === undefined && oneToOne && res.items.length >= 6 && prodWords.length && prodWords.every((w) => BARCODE.has(w) || /\d/.test(w))) {
    const q = `Is "${header[at.sku]}" the product, or the barcode of the shelf? Every row has its own barcode and its own place and there is no quantity, like a list of shelves with their barcodes. If it is the product, say so with ${columnsSetting({ product: header[at.sku] })}.`;
    res.ask.push({ field: "product", kind: "column", label: "product", candidates: [{ column: header[at.sku], samples: res.items.slice(0, 3).map((i) => i.product) }], option: { product: header[at.sku] } });
    res.errors.push(q); return res;
  }
  Object.defineProperty(res, "table", { value: { header, rows, sep }, enumerable: false });

  // The codes.
  const codes = [...new Set(res.items.map((i) => i.place))];
  const labelled = codes.map((c) => ({ c, l: labelsOf(c) })), lab = labelled.filter((x) => x.l);
  let how = "unknown", pat = patternOf(codes);
  if (options.places) {
    try { res.parts = partsFromAnswer(pat.following, options.places); how = "answer"; } catch (e) { res.errors.push(String(e.message)); return res; }
    const unread = pat.following.filter((c) => !res.parts[c]); // as long as the cut says they are not: listed, not guessed
    if (unread.length) pat = { ...pat, following: pat.following.filter((c) => res.parts[c]), notFollowing: [...pat.notFollowing, ...unread] };
  } else if (lab.length / codes.length >= 0.8) {
    how = "labels";
    for (const { c, l } of lab) res.parts[c] = { ...blankParts(), ...l };
    pat = { ...pat, following: lab.map((x) => x.c), notFollowing: labelled.filter((x) => !x.l).map((x) => x.c), shape: "labels" };
  }
  if (how === "unknown") {
    const q = fusedIn(pat.following) ? cutAsk(codes, pat) : partsAsk(codes, pat);
    res.ask.push(q.ask); res.question = q.question;
  }
  res.codes = { how, shape: pat.shape, following: pat.following.length, notFollowing: pat.notFollowing, example: pat.example };
  if (pat.notFollowing.length) res.warnings.push(`${pat.notFollowing.length} of ${codes.length} codes do not look like the others: ${pat.notFollowing.slice(0, 5).map(quote).join(", ")}${pat.notFollowing.length > 5 ? ", ..." : ""}. They are left out of the parts and of the count of aisles; their rows stay.`);
  res.room = roomOf(res.items, codes, res.parts, pat, how);
  if (how === "labels") {
    const roles = [...new Set(lab.flatMap((x) => Object.keys(x.l)))], ex = lab[0], exAt = labelsAt(ex.c).at, say = ROLES.filter((r) => ex.l[r] !== undefined).map((r) => `${r === "level" ? "shelf" : r} = ${quote(ex.l[r])}`).join(", ");
    res.question = `The codes carry their own labels, so I read "${ex.c}" as aisle/bay/shelf by them (${say}). Is that right? If a label means something else in your warehouse, say which part is the aisle, which the bay and which the shelf with places ${JSON.stringify({ aisle: exAt.aisle ?? null, bay: exAt.bay ?? null, level: exAt.level ?? null })} (the pieces of the code, ${piecesOf(ex.c).pieces.map((p) => quote(p.v)).join(", ")}, are counted from 0; null: it has none).`;
    res.ask.push({ field: "places", kind: "confirm", label: "aisle, bay and shelf", code: ex.c, parts: piecesOf(ex.c).pieces.map((p) => p.v), questions: [], candidates: [], read: ex.l, option: null, samples: lab.slice(0, 3).map((x) => x.c) });
    res.warnings.push(`The codes carry their own labels (like ${quote(ex.c)}), and are read by them: ${roles.join(", ")}. ${res.question}`);
  }
  return res;
}

// ---- joined with an order file
const key = (s) => String(s).trim().toLowerCase();
const noZeros = (s) => key(s).replace(/^0+(?=.)/, "");
// How a product of the order file is found in the list: as written (case aside), or without the zeros in front. joinOrders and roomWhere.js both use it.
const NORMS = Object.freeze([["as written", key], ["without the zeros in front", noZeros]]);
const normsOf = () => NORMS;
/**
 * How much of what was ordered has a place. `locations` is what readLocations returned; `orders` is the text of an order file (or what readTable returned).
 * { ok, errors, said, ordered: { products, rows }, withPlace: { products, rows, share }, without: { products, rows, first }, matchedBy, other }
 * Below 90 % of the order rows with a place it is said loudly; below half it is refused, with the likeliest reason (zeros lost, another product column).
 */
function joinOrders(locations, orders, options = {}) {
  const out = { ok: false, errors: [], said: [], warnings: [] };
  const table = typeof orders === "string" ? readTable(orders, { columns: options.columns, keepBig: true }) : orders;
  if (table.errors?.length) { out.errors.push(`the order file cannot be read yet: ${table.errors[0]}`); return out; }
  if (!locations?.items?.length) { out.errors.push("the location file has no rows with a product and a place"); return out; }
  const rowsOf = new Map(); // product as ordered -> its order rows (a row is a trip)
  for (const it of table.items) { const p = String(it.sku).split("|")[0]; rowsOf.set(p, (rowsOf.get(p) ?? 0) + 1); }
  const totalRows = [...rowsOf.values()].reduce((a, b) => a + b, 0);
  const share = (norm, products) => { const have = new Set(products.map(norm)); let rows = 0, n = 0; for (const [p, r] of rowsOf) if (have.has(norm(p))) { rows += r; n++; } return { rows, products: n, share: totalRows ? rows / totalRows : 0 }; };
  const norms = NORMS;
  const own = locations.items.map((i) => i.product);
  let best = null;
  for (const [name, f] of norms) { const s = share(f, own); if (!best || s.share > best.share + 1e-9) best = { ...s, name, norm: f }; }
  const g = (n) => nice(n);
  out.ordered = { products: rowsOf.size, rows: totalRows };
  const has = new Set(own.map(best.norm));
  const without = [...rowsOf].filter(([p]) => !has.has(best.norm(p)));
  out.withPlace = { products: best.products, rows: best.rows, share: best.share };
  out.without = { products: without.length, rows: totalRows - best.rows, first: without.sort((a, b) => b[1] - a[1]).slice(0, 5).map(([p]) => p) };
  out.matchedBy = best.name;
  if (best.name !== norms[0][0] && best.share > share(key, own).share) out.said.push(`The product numbers match only when the zeros in front are left out (a spreadsheet drops them): ${pct(best.share)} of your order rows against ${pct(share(key, own).share)} as written.`);
  out.said.push(`${g(best.products)} of the ${g(rowsOf.size)} products you ordered have a place (${pct(best.share)} of the ${g(totalRows)} order rows). ${without.length ? `${g(out.without.rows)} ${out.without.rows === 1 ? "trip falls" : "trips fall"} on ${g(without.length)} ${without.length === 1 ? "product" : "products"} without one, the first ${Math.min(5, without.length)}: ${out.without.first.map(quote).join(", ")}.` : "Every trip falls on a product with a place."}`);
  if (best.share < 0.9) {
    // The likeliest reason: another column of the location file holds what the order file calls the product.
    const tab = locations.table, other = [];
    if (tab) {
      const used = new Set([locations.at.product, locations.at.place, locations.at.qty]);
      tab.header.forEach((h, j) => {
        if (used.has(j)) return;
        const col = tab.rows.map((r) => (r.cells?.[j] ?? "").trim()).filter(Boolean);
        if (col.length < 0.5 * tab.rows.length) return;
        for (const [name, f] of norms) { const s = share(f, col); if (s.share >= Math.max(0.5, best.share + 0.1)) other.push({ column: h, how: name, share: s.share }); }
      });
    }
    other.sort((a, b) => b.share - a.share);
    out.other = other.filter((o, k) => other.findIndex((x) => x.column === o.column) === k).slice(0, 3);
    const hint = !tab ? ` I did not look at the other columns of your location file (they are not part of what was passed on); if the product is in another one, name it with ${columnsSetting({ product: "<header>" })} when reading it.` : other.length ? ` The column ${quote(other[0].column)} of your location file would match ${pct(other[0].share)}${other[0].how === "as written" ? "" : ` (${other[0].how})`}: is that the product? Say so with ${columnsSetting({ product: other[0].column })}.` : " No other column of your location file matches better.";
    if (best.share < 0.5) {
      out.errors.push(`Only ${pct(best.share)} of your order rows have a place in the location file, so the two files probably do not name products the same way (I tried the product numbers as written and without the zeros in front).${hint}`);
      out.said.push(`The two files do not fit: ${out.errors[0]}`);
      return out;
    }
    out.warnings.push(`Only ${pct(best.share)} of your order rows have a place: the other ${pct(1 - best.share)} cannot be put in "your room".${hint}`);
    out.said.push(out.warnings[0]);
  }
  out.ok = true;
  return out;
}

/** Do these cells, taken as a header, name a product and a place? (The workbook reader picks the first sheet that does.) */
function looksLikeLocations(cells) {
  try { const r = readColumns(cells, [], { chosen: {}, known: knownIn(cells), when: cellOf, profile: "locations" }).at; return r.sku !== undefined && r.place !== undefined; } catch { return false; }
}

module.exports = { readLocations, joinOrders, labelsOf, piecesOf, looksLikeLocations, normsOf };
