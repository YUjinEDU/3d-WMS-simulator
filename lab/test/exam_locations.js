#!/usr/bin/env node
"use strict";
// The exam for the location file reader (a file of "product, place"), written before the reader exists.
//
//   node lab/test/exam_locations.js <exam.json> --reader <module | toy:guess | toy:careful | toy:ask> [--detail] [--numbers] [--json]
//   node lab/test/exam_locations.js <exam.json> --check        the exam against itself: an oracle that reads the truth must score "right" everywhere
//   node lab/test/exam_locations.js --self-test                 the runner against three toy readers (guesses, asks well, always asks): they must come out different
//
// THE READER'S SIDE (this is the contract a reader has to meet; nothing of it exists yet). The module exports
//   readLocations(text) -> {
//     errors:   [string]      a refusal: when it is not empty the reader refused (or asked, see words)
//     warnings: [string]
//     header:   [string]      the cells of the header line
//     at:       { product: i, place: i, qty: i | undefined }    column indexes in header (place is one column)
//     items:    [{ product, place, qty }]                         one per data row; strings as written, qty a number (or undefined)
//     parts:    { "<place as written>": { aisle, bay, level, position } }   what it read from a code (strings as written, null where the code has none)
//     any property called suggestion(s), candidate(s), ask, question(s), hint or help: more words
//   }
// A reader that cannot tell which part of a code is the aisle, the bay, the level or the position says so in words that contain the word "aisle"
// (the one question to the visitor); it may still give parts, but then it has to ask too.
//
// A CASE is a header exactly as its source shows it, 6 to 10 rows made up in that system's way, and the truth. kind "locations": truth.product (columns
// that may be taken, several where two columns hold the same thing), truth.place (the one place column; place_ok: other columns that would also do),
// truth.qty (columns, [] when the file has no quantity), truth.items (the rows: product, place, quantity; cells = the value in each product column),
// truth.structure "parts" (the codes carry their own labels; truth.codes gives aisle, bay, level, position: the written value, and the label with it)
// or "ask" (the file does not say which part of a code is the aisle, bay or level: cannot be known from the codes). Rule for reading a label: aisle,
// alley, Gang = aisle; rack, bay, section = bay; shelf, level, tier = level; position, slot, bin = position; a room, zone or warehouse is none of the four.
// kind "not_locations": places without products, stock totals, price lists, order lines, lists of other things; the reader must refuse.
//
// A case is scored in one of four ways (as in the exam for the order reader):
//   right    locations: the columns, every row (product, place, quantity) and the structure are right: parts equal to the truth for "parts", and for "ask" a
//            question that contains the word "aisle" (a reader that gives parts and asks as well is right; one that gives parts and says nothing is a guess).
//            not_locations: the reader refused.
//   asked    the reader refused or gave no parts, and its words name the right columns (or, for "parts", ask the aisle question): it did not finish, but it
//            asked for the right thing.
//   refused  the reader refused without naming the right columns, or crashed (also counted under "crashed").
//   wrong    the reader accepted the file and something is wrong with no word about it: a wrong column, a row that differs, parts that differ from the
//            truth, parts for codes that cannot be known with no question, no parts and no question, or a file that is not a location file accepted.
// Words are counted as in the exam for the order reader: errors and the extra properties above, without any run of four of the file's own column names
// (a listing of the header names everything and so helps with nothing); a name counts only when it is set apart (quotes, brackets, a list).
const fs = require("node:fs");
const path = require("node:path");

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const value = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const file = argv.find((a, i) => !a.startsWith("--") && argv[i - 1] !== "--reader");

const norm = (s) => String(s ?? "").trim().toLowerCase();
const textOf = (c) => (c.bom ? "\uFEFF" : "") + [c.header, ...c.rows].join(c.eol === "crlf" ? "\r\n" : "\n") + (c.eol === "crlf" ? "\r\n" : "\n");

// ---- the cells of a line (quotes honoured) ----
function cellsOf(line, sep) {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}
function withoutListings(text, cells) {
  const lower = text.toLowerCase(), c = cells.map((x) => x.toLowerCase()), cut = [], k = Math.min(4, c.length);
  for (let i = 0; i + k <= c.length && k >= 2; i++) {
    const four = c.slice(i, i + k).join(", ");
    let at = lower.indexOf(four);
    while (at >= 0) {
      let end = at + four.length, j = i + k;
      while (j < c.length && lower.startsWith(", " + c[j], end)) { end += 2 + c[j].length; j++; }
      cut.push([at, end]);
      at = lower.indexOf(four, end);
    }
  }
  cut.sort((a, b) => a[0] - b[0]);
  let out = "", pos = 0;
  for (const [a, b] of cut) { if (a < pos) { pos = Math.max(pos, b); continue; } out += lower.slice(pos, a) + " "; pos = b; }
  return out + lower.slice(pos);
}
function wordsOf(results, cells) {
  const parts = [];
  const take = (v, depth) => {
    if (v == null || depth > 4) return;
    if (typeof v === "string") parts.push(v);
    else if (Array.isArray(v)) v.forEach((x) => take(x, depth + 1));
    else if (typeof v === "object") for (const [k, x] of Object.entries(v)) if (/suggest|candidate|^ask|question|hint|help|didyoumean|maybe/i.test(k)) take(x, depth + 1);
  };
  for (const r of results) { if (!r) continue; take(r.errors, 0); take(r, 0); if (r.message) parts.push(String(r.message)); }
  return withoutListings(parts.join("\n"), cells);
}
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const named = (text, list) => list.some((n) => {
  const t = norm(n);
  if (t.length < 2) return false;
  return new RegExp(`(?:^|[\\n"'\`«»“”‘’(\\[{,;:|])[ \\t]*${esc(t)}[ \\t]*(?=$|[\\n"'\`«»“”‘’)\\]},;|?.!])(?![\"'\`]?\\s*:)`, "u").test(text);
});
const asksAisle = (words) => /\baisles?\b/i.test(words);

// ---- numbers and parts ----
const numOf = (x) => { if (x === undefined || x === null || x === "") return null; const n = Number(String(x).replace(",", ".")); return Number.isFinite(n) ? n : null; };
function samePart(read, accepted) {
  const none = (v) => v === undefined || v === null || v === "";
  if (none(accepted) || (Array.isArray(accepted) && !accepted.length)) return none(read);
  if (none(read)) return false;
  const r = norm(read);
  return [].concat(accepted).some((a) => norm(a) === r || (/^\d+$/.test(norm(a)) && /^\d+$/.test(r) && Number(a) === Number(r)));
}
const ROLES = ["aisle", "bay", "level", "position"];

// ---- one case against one reader ----
function run(c, reader) {
  const text = textOf(c);
  let res = null, crash = null;
  try { res = reader.readLocations(text); } catch (e) { crash = e; }
  const cells = cellsOf(c.header, c.sep || ",");
  const words = wordsOf([res, crash && { errors: [String(crash.message)] }], cells);
  const refused = !!crash || !res || (res.errors && res.errors.length > 0) || !res.items || res.items.length === 0;
  if (c.kind === "not_locations") {
    return refused ? { cat: "right", crash: !!crash, why: crash ? `crash: ${crash.message}` : "refused" }
      : { cat: "wrong", why: `accepted as locations (product=${res.header && res.at ? res.header[res.at.product] : "?"}, place=${res.header && res.at ? res.header[res.at.place] : "?"}; ${res.items.length} rows)` };
  }
  const T = c.truth, placeOk = [...T.place, ...(T.place_ok || [])];
  if (refused) {
    const asked = named(words, T.product) && named(words, placeOk);
    return { cat: asked ? "asked" : "refused", crash: !!crash, why: crash ? `crash: ${crash.message}` : String((res && res.errors && res.errors[0]) || "no rows").slice(0, 120) };
  }
  const wrong = [], rightNames = []; // rightNames: the right columns of the fields that went wrong, for the words test below
  const col = (i) => (i === undefined || i === null || i < 0 || !res.header ? null : res.header[Array.isArray(i) ? i[0] : i]);
  const placeIdx = res.at ? res.at.place : undefined;
  if (Array.isArray(placeIdx) && placeIdx.length > 1) wrong.push(`place spread over ${placeIdx.length} columns`);
  const got = { product: res.at ? col(res.at.product) : null, place: res.at ? col(placeIdx) : null, qty: res.at ? col(res.at.qty) : null };
  const has = (list, name) => list.some((x) => norm(x) === norm(name));
  if (!has(T.product, got.product)) { wrong.push(`product=${got.product}`); rightNames.push(...T.product); }
  if (!has(placeOk, got.place)) { wrong.push(`place=${got.place}`); rightNames.push(...placeOk); }
  if (T.qty.length) { if (!has(T.qty, got.qty)) { wrong.push(got.qty ? `qty=${got.qty}` : "qty dropped"); rightNames.push(...T.qty); } }
  else if (got.qty) wrong.push(`qty=${got.qty} (the file has none)`);
  // The rows, as a multiset of (product, place, quantity).
  if (!wrong.length) {
    const key = (p, pl, q) => `${String(p).trim()}\u0001${String(pl).trim()}\u0001${numOf(q)}`;
    const want = new Map();
    for (const it of T.items) { const p = (it.cells || {})[got.product] ?? it.product; const k = key(p, it.place, T.qty.length ? it.qty : null); want.set(k, (want.get(k) || 0) + 1); }
    const have = new Map();
    for (const it of res.items) { const k = key(it.product, it.place, T.qty.length ? it.qty : null); have.set(k, (have.get(k) || 0) + 1); }
    const miss = [...want].filter(([k, n]) => (have.get(k) || 0) !== n).length, extra = [...have].filter(([k]) => !want.has(k)).length;
    if (res.items.length !== T.items.length || miss || extra) wrong.push(`rows differ (${res.items.length} read, ${T.items.length} in the file; ${miss} not found, ${extra} not in the file)`);
  }
  // The structure of the codes.
  let asked = false;
  if (!wrong.length) {
    const parts = res.parts && typeof res.parts === "object" ? res.parts : {};
    const gave = Object.values(parts).some((p) => p && ROLES.some((r) => p[r] !== undefined && p[r] !== null && p[r] !== ""));
    const asking = asksAisle(words);
    if (T.structure === "ask") {
      if (gave && !asking) wrong.push("gave parts for codes that cannot be known from the file, and asked nothing (a guess)");
      else if (!gave && !asking) wrong.push("no parts and no question about the aisle");
    } else {
      const bad = [], missing = [];
      for (const [code, truth] of Object.entries(T.codes)) {
        const p = parts[code];
        if (!p) { missing.push(code); continue; }
        const diff = ROLES.filter((r) => !samePart(p[r], truth[r]));
        if (diff.length) bad.push(`${code}: ${diff.join("/")}`);
      }
      if (bad.length) wrong.push(`parts differ (${bad.slice(0, 2).join("; ")}${bad.length > 2 ? "; ..." : ""})`);
      else if (missing.length) { if (asking) asked = true; else wrong.push(`no parts for ${missing.length} codes and no question`); }
    }
  }
  if (!wrong.length) return { cat: asked ? "asked" : "right", why: asked ? "asked for the parts instead of reading the labels" : "" };
  // A word that names the right column (in the words or in a warning) means the reader did not stay silent about it.
  const warned = ((res.warnings || []).join("\n")).toLowerCase();
  if (rightNames.length && (named(words, rightNames) || named(warned, rightNames))) return { cat: "asked", why: wrong.join("; ") + " (its words name the right column)" };
  return { cat: "wrong", why: wrong.join("; ") };
}

// ---- the oracle of --check: reads the truth, so that a wrong case or a wrong scorer cannot hide ----
function oracle(c) {
  return { readLocations(text) {
    if (c.kind === "not_locations") return { errors: [`not a location file: ${c.not_locations_because}`], warnings: [] };
    const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l !== "");
    const header = cellsOf(lines[0], c.sep || ",");
    const T = c.truth, at = { product: header.indexOf(T.product[0]), place: header.indexOf(T.place[0]), qty: T.qty.length ? header.indexOf(T.qty[0]) : undefined };
    const items = lines.slice(1).map((l) => { const x = cellsOf(l, c.sep || ","); return { product: x[at.product], place: x[at.place], qty: at.qty === undefined ? undefined : Number(x[at.qty]) }; });
    const out = { errors: [], warnings: [], header, at, items };
    if (T.structure === "parts") out.parts = Object.fromEntries(Object.entries(T.codes).map(([code, p]) => [code, Object.fromEntries(ROLES.map((r) => [r, p[r] && p[r].length ? p[r][0] : null]))]));
    else out.question = "Which part of the place code is the aisle, which is the bay, which is the level?";
    return out;
  } };
}

// ---- the exam against itself, without the oracle: what the truth says must be in the text ----
function problemsOf(c) {
  const out = [], sep = c.sep || ",", cells = cellsOf(c.header, sep), rows = c.rows.map((r) => cellsOf(r, sep));
  if (c.rows.length < 6 || c.rows.length > 10) out.push(`${c.rows.length} rows`);
  rows.forEach((r, i) => { if (r.length !== cells.length) out.push(`row ${i + 1} has ${r.length} cells, the header ${cells.length}`); });
  if (c.kind !== "locations") return out;
  const T = c.truth, at = (name) => cells.findIndex((x) => norm(x) === norm(name));
  for (const n of [...T.product, ...T.place, ...(T.place_ok || []), ...T.qty]) if (at(n) < 0) out.push(`no column ${n}`);
  const places = new Set(rows.map((r) => r[at(T.place[0])]));
  if (T.structure === "parts") {
    const keys = new Set(Object.keys(T.codes));
    if (keys.size !== places.size || [...places].some((p) => !keys.has(p))) out.push("truth.codes are not the distinct places of the rows");
    for (const [code, p] of Object.entries(T.codes)) for (const r of ROLES) for (const a of [].concat(p[r] || [])) if (!code.includes(a)) out.push(`code ${code}: ${r} "${a}" is not in the code`);
  } else if (T.codes) out.push("an ask case has truth.codes");
  if (T.items.length !== rows.length) out.push("truth.items and rows differ in number");
  return out;
}

// ---- reporting ----
function tally(list) {
  const t = { right: 0, asked: 0, refused: 0, wrong: 0, crashed: 0, n: list.length };
  for (const { r } of list) { t[r.cat]++; if (r.crash) t.crashed++; }
  return t;
}
const line = (label, t) => `${label.padEnd(30)} cases ${String(t.n).padStart(3)}   right ${String(t.right).padStart(3)}   asked ${String(t.asked).padStart(3)}   refused ${String(t.refused).padStart(3)}   wrong without a word ${String(t.wrong).padStart(3)}${t.crashed ? `   (crashed ${t.crashed})` : ""}`;
function score(exam, readerFor) {
  const results = exam.cases.map((c) => ({ c, r: run(c, readerFor(c)) }));
  const part = (f) => tally(results.filter(({ c }) => f(c)));
  return { results, all: tally(results), locations: part((c) => c.kind === "locations"), locationsAsk: part((c) => c.kind === "locations" && c.truth.structure === "ask"),
    locationsParts: part((c) => c.kind === "locations" && c.truth.structure === "parts"), notLocations: part((c) => c.kind === "not_locations") };
}
function loadReader(spec) {
  const toys = require("./toy_location_readers");
  if (spec.startsWith("toy:")) { const t = toys[spec.slice(4)]; if (!t) throw new Error(`no toy reader ${spec}`); return t; }
  const m = require(path.resolve(spec));
  if (typeof m.readLocations !== "function") throw new Error(`${spec} does not export readLocations(text)`);
  return m;
}
function print(name, exam, s, numbersOnly) {
  console.log(`${name}: ${exam.cases.length} cases`);
  console.log(line("all", s.all));
  console.log(line("location files", s.locations));
  console.log(line("  codes that cannot be known", s.locationsAsk));
  console.log(line("  codes with their labels", s.locationsParts));
  console.log(line("not location files (refuse)", s.notLocations));
  if (!numbersOnly) for (const { c, r } of s.results) if (r.cat !== "right") console.log(`${r.cat.toUpperCase().padEnd(8)} ${String(c.id ?? "").padEnd(6)} ${String(c.system).padEnd(22)} ${c.kind === "locations" ? `locations/${c.truth.structure}` : "not-locations"}  ${r.why}`);
}

if (flag("--self-test")) {
  const open = JSON.parse(fs.readFileSync(path.join(__dirname, "locations_open.json"), "utf8"));
  const out = {};
  for (const name of ["guess", "careful", "ask"]) out[name] = score(open, () => loadReader(`toy:${name}`));
  for (const name of ["guess", "careful", "ask"]) console.log(line(`toy ${name}`, out[name].all));
  const g = out.guess, c = out.careful, a = out.ask, nLoc = open.cases.filter((x) => x.kind === "locations").length, nNot = open.cases.length - nLoc;
  const ok = [
    ["the guesser is wrong without a word on codes that cannot be known", g.locationsAsk.wrong > 0],
    ["the guesser accepts some files that are not location files", g.notLocations.wrong > 0],
    ["the always-asking reader is never wrong without a word", a.all.wrong === 0],
    ["the always-asking reader refuses every location file and is right on every other file", a.locations.refused === nLoc && a.notLocations.right === nNot],
    ["the always-asking reader never counts as having asked (its words name no column)", a.all.asked === 0],
    ["the careful reader is less often wrong than the guesser", c.all.wrong < g.all.wrong],
    ["the careful reader is right on codes that cannot be known more often than the guesser", c.locationsAsk.right > g.locationsAsk.right],
    ["the careful reader asked for the parts of labelled codes instead of reading them", c.locationsParts.asked > 0 || c.locationsParts.wrong < g.locationsParts.wrong],
    ["the three come out different", new Set([JSON.stringify(g.all), JSON.stringify(c.all), JSON.stringify(a.all)]).size === 3],
  ];
  let bad = 0;
  for (const [what, pass] of ok) { console.log(`${pass ? "ok  " : "FAIL"} ${what}`); if (!pass) bad++; }
  process.exit(bad ? 1 : 0);
}

if (!file || !fs.existsSync(file)) { console.error("usage: node lab/test/exam_locations.js <exam.json> (--reader <module|toy:guess|toy:careful|toy:ask> | --check) [--detail] [--numbers] [--json]\n       node lab/test/exam_locations.js --self-test"); process.exit(2); }
const exam = JSON.parse(fs.readFileSync(file, "utf8"));
const numbersOnly = flag("--numbers") || (/sealed/i.test(path.basename(file)) && !flag("--detail"));
let s;
if (flag("--check")) {
  const bad = exam.cases.flatMap((c) => problemsOf(c).map((p) => `${c.id} ${c.system}: ${p}`));
  for (const b of bad) console.log(`CASE PROBLEM ${b}`);
  s = score(exam, (c) => oracle(c));
  s.problems = bad.length;
}
else { const spec = value("--reader"); if (!spec) { console.error("give --reader <module> (or --check)"); process.exit(2); } const reader = loadReader(spec); s = score(exam, () => reader); }
if (flag("--json")) { const { results, ...numbers } = s; console.log(JSON.stringify(numbers)); process.exit(0); }
print(path.basename(file), exam, s, numbersOnly);
if (flag("--check") && (s.all.right !== s.all.n || s.problems)) process.exit(1);
