"use strict";
// How much it matters where the visitor's products stand: the crew `people --room` names, and its finish, with the products
// where a shop's own list puts them, against our rule (docs/design/two-rooms.md, "Does the list move the crew?").
//
//   node scripts/room_lists.js --week <week.csv> [--jobs 2] [--json]
//   (week.csv: node src/ask/make/footwear_csv.js week.csv 2023-01-09 2023-01-10 2023-01-11 2023-01-12 2023-01-13, the page's example week)
//
// The method, fixed before the first run (2026-12-27):
// - Files: webshop.csv and single_lines.csv (lab/samples/people) and the week, answered as people answers them (the busiest
//   day of webshop's three, single_lines' one day, the week's normal and busiest day). people as it comes: crews 1 to 8,
//   seeds 1 to 3, packers found, no deadline, a tote of 4.
// - The room, one per file, about twice the products it has to hold (aisles 1.5 m clear, bays of 1.2 m, both sides):
//   webshop (58 products) 3 aisles of 6 m, 2 shelves, 2 products a shelf (120 places); single_lines (216) 4 aisles of
//   7.2 m, 3 shelves, 3 a shelf (432); the week (667) 6 aisles of 12 m, 3 shelves, 3 a shelf (1,080).
// - Our rule: what people does without a list (best sellers by the file's other days beside packing; a file of one day
//   scattered, seed 1).
// - Three lists written here, each code a shelf of a bay (aisle letter, bay with odd and even facing each other, bay 1 at
//   packing, shelf), every place of the room filled in one order until the products are placed:
//     by sales      the whole file's units, most first, on the places nearest packing (the count's own distance); a shop that
//                   slots by its sales history (it knows the day answered too, so this is its best case)
//     scattered     the products in an order of their own (a seeded shuffle, seed 20261227) on places drawn over the whole room
//     grouped       by family, as small shops shelve: a style's sizes together (footwear), webshop by its SKU number (it has no
//                   family column; a shop that shelves by its own codes); in the shop's order of places (aisle 1 first, from
//                   packing outwards, odd side, even side, shelf by shelf), the free places spread evenly between them, so every
//                   aisle holds some (changed after the run that only checked the script: filled from aisle 1 the list left
//                   webshop's third aisle empty, and people refuses a list with fewer aisles than the room, as rooms does)
// - Reported per day: the crew named (pickers + packers) and its finish (the mean last order packed, over the 3 tries), and
//   the count's walking for that day in the room as played (km). The table says whether a list changes the crew.
//   Added after the first full run (it showed crews that move): for a list, the finish at the crew our rule names on that
//   day, when the search tried it, and on how many of the 3 tries it did not finish. Corrected after review of that run:
//   a finish is the mean of the answer's own tries at that crew when all 3 ran it; otherwise the search's row at that many
//   pickers, and the table names the packers it is at (the first table gave the week's busiest day at 3 packers under a
//   crew of 2, without saying so).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : d; };
const WEEK = opt("week", null), JOBS = Number(opt("jobs", 2)), JSON_OUT = args.includes("--json"), QUICK = args.includes("--quick"); // --quick: crews 1 to 2, one try (to see that it runs)
if (!WEEK && require.main === module) { console.error("usage: node scripts/room_lists.js --week <week.csv> [--jobs 2] [--json]"); process.exit(2); }
const out = fs.mkdtempSync(path.join(os.tmpdir(), "room-lists-"));
process.env.WAREHOUSE_LAB_OUT = process.env.WAREHOUSE_LAB_OUT || path.join(out, "store");

const rc = require("../lab/lib/roomCount");
const { readTable } = require("../lab/lib/orders");
const { open } = require("../lab/lib/question");
const { fillRoom } = require("../lab/lib/roomFill");
const { call } = require("../lab/lib/tools");

const ROOT = path.resolve(__dirname, "..");
const FILES = [
  { name: "webshop", file: path.join(ROOT, "lab/samples/people/webshop.csv"), room: { aisles: 3, aisleLengthM: 6, aisleWidthM: 1.5, levels: 2, productsPerShelf: 2 }, family: (p) => p },
  { name: "single_lines", file: path.join(ROOT, "lab/samples/people/single_lines.csv"), room: { aisles: 4, aisleLengthM: 7.2, aisleWidthM: 1.5, levels: 3, productsPerShelf: 3 }, family: (p) => p.split("|")[0] },
  { name: "week", file: WEEK && path.resolve(WEEK), room: { aisles: 6, aisleLengthM: 12, aisleWidthM: 1.5, levels: 3, productsPerShelf: 3 }, family: (p) => p.split("|")[0] },
];
const PARTS = "aisle=1 bay=2 shelf=3", NUMBERING = "bay1=packing sides=odd-even", SEED = 20261227;
const natural = (a, b) => String(a).localeCompare(String(b), "en", { numeric: true, sensitivity: "base" });
const two = (n) => String(n).padStart(2, "0");

function shuffled(a, seed) {
  let s = seed >>> 0;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32), x = a.slice();
  for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; }
  return x;
}

/** The room's places as a shop's codes: place id "AA-S-BB-L" (bays from the back) -> "A-07-2" (bay 1 at packing, odd on N). */
function placesOf(form) {
  const { room } = rc.normalizeRoom(form), locs = rc.placesOf(room, rc.geometryOf(room)).locs;
  return locs.map((l) => {
    const [a, side, b, shelf] = l.id.split("-"), pos = room.bays + 1 - Number(b), bay = side === "N" ? 2 * pos - 1 : 2 * pos;
    return { id: l.id, cost: l.cost, aisle: Number(a), pos, side, shelf: Number(shelf), code: `${"ABCDEFGHIJKLMNOPQRST"[Number(a) - 1]}-${two(bay)}-${shelf}` };
  });
}

/** The three lists: [product, code] rows. */
function listsOf(f, items) {
  const units = new Map();
  for (const it of items) units.set(String(it.sku), (units.get(String(it.sku)) ?? 0) + it.qty);
  const products = [...units.keys()].sort(natural), per = f.room.productsPerShelf, places = placesOf(f.room);
  const slots = (order) => order.flatMap((p) => Array.from({ length: per }, () => p.code));
  const fill = (ps, codes) => ps.map((p, i) => [p, codes[i]]);
  const near = places.slice().sort((a, b) => a.cost - b.cost || natural(a.id, b.id));
  const shop = places.slice().sort((a, b) => a.aisle - b.aisle || a.pos - b.pos || (a.side === b.side ? 0 : a.side === "N" ? -1 : 1) || a.shelf - b.shelf);
  return {
    sales: fill(products.slice().sort((a, b) => units.get(b) - units.get(a) || natural(a, b)), slots(near)),
    scattered: fill(shuffled(products, SEED), shuffled(slots(places), SEED + 1)),
    grouped: ((ps, all) => ps.map((p, i) => [p, all[Math.floor((i * all.length) / ps.length)]]))(products.slice().sort((a, b) => natural(f.family(a), f.family(b)) || natural(a, b)), slots(shop)),
  };
}

const clock = (origin, min) => { if (origin === null || origin === undefined) return `${Math.round(min)} min`; const [h, m] = origin.split(":").map(Number), t = Math.round(h * 60 + m + min); return `${two(Math.floor(t / 60) % 24)}:${two(t % 60)}`; };

async function main() {
  const rows = [];
  for (const f of FILES) {
    const text = fs.readFileSync(f.file, "utf8"), items = readTable(text, { keepBig: true }).items, lists = listsOf(f, items);
    for (const arm of ["rule", "sales", "scattered", "grouped"]) {
      const listFile = arm === "rule" ? null : path.join(out, `${f.name}-${arm}.csv`);
      if (listFile) fs.writeFileSync(listFile, ["Product,Location", ...lists[arm].map(([p, c]) => `${p},${c}`)].join("\n") + "\n");
      const input = { file: f.file, room: f.room, ...(listFile && { where: listFile, parts: PARTS, numbering: NUMBERING }), ...(QUICK && { maxPickers: 2, seeds: [1] }) };
      const r = await call("people", input, { baseDir: ROOT, jobs: JOBS });
      // The count's walking for each answered day, in the room as played (the placement the engine got).
      const q = open({ text, encoding: null, ...(listFile && { where: { text: fs.readFileSync(listFile, "utf8") } }) }, { room: f.room, ...(listFile && { parts: PARTS, numbering: NUMBERING }) }, null);
      const walkOf = (ask) => {
        const d = q.forDay(ask), list = Object.fromEntries(d.room.layout.placement.map(([id, p]) => [p, id]));
        const fill = fillRoom({ ...f.room, packing: "middle" }, text, { day: d.day?.used ?? null, places: { rule: "given", list }, read: {}, start: q.start, cutoff: q.cutoff, toteUnits: 4 });
        return { km: fill.count.walking.metres / 1000, where: d.room.data.where ?? null };
      };
      const days = r.parts ? r.parts.map((p, i) => ({ role: p.role, day: p.day, decision: p.decision, trials: p.trials, ask: q.asks[i] })) : [{ role: null, day: r.decision && r.orders?.day?.used, decision: r.decision, trials: r.trials, ask: q.asks.at(-1) }];
      // The finish at a crew: the mean over the tries that ran it (the answer's own trials), with how many did not finish;
      // only when every try ran it, else the search's row at that many pickers, at the packers the row has (said in the table).
      const at = (d, n, k) => {
        const t = d.trials.filter((x) => x.pickers === n && x.packers === k), done = t.filter((x) => x.status === "ok" && x.packedAt !== null);
        if (t.length >= 3) return { pickers: n, packers: k, packedMin: done.length ? done.reduce((a, x) => a + x.packedAt, 0) / done.length : null, unfinished: t.length - done.length, tries: t.length };
        const row = d.decision.rows.find((x) => x.pickers === n && x.packers === k) ?? d.decision.rows.find((x) => x.pickers === n);
        return row ? { pickers: n, packers: row.packers, packedMin: row.packed.mean, unfinished: row.unfinished, tries: row.tried } : null;
      };
      for (const d of days) {
        const dec = d.decision, row = at(d, dec.shown, dec.packers);
        const w = walkOf(d.ask);
        const ours = rows.find((x) => x.file === f.name && x.day === (d.role ?? "the day") && x.arm === "rule"), atOurs = ours && arm !== "rule" ? at(d, ours.pickers, ours.packers) : null;
        rows.push({ file: f.name, day: d.role ?? "the day", arm, pickers: dec.shown, packers: dec.packers, finishAt: row && `${row.pickers} + ${row.packers}`, packedMin: row?.packedMin ?? null, packedAt: row?.packedMin != null ? clock(dec.originClock, row.packedMin) : null, walkKm: +w.km.toFixed(2),
          unfinished: row?.unfinished ?? null, atRule: !atOurs ? null : { crew: `${atOurs.pickers} + ${atOurs.packers}`, packedAt: atOurs.packedMin != null ? clock(dec.originClock, atOurs.packedMin) : null, packedMin: atOurs.packedMin, unfinished: atOurs.unfinished, tries: atOurs.tries },
          placed: w.where?.placed ?? null, moved: w.where?.moved ?? null });
        console.error(`${f.name} ${d.role ?? ""} ${arm}: ${dec.shown} + ${dec.packers}, packed ${rows.at(-1).packedAt} (at ${rows.at(-1).finishAt}), ${rows.at(-1).walkKm} km`);
      }
    }
  }
  if (JSON_OUT) { process.stdout.write(JSON.stringify(rows, null, 2) + "\n"); return; }
  console.log("| file | day | products | crew | last order packed | walking (count) | at our rule's crew (its pickers; packers as tried) |");
  console.log("|---|---|---|---|---|---|---|");
  for (const r of rows) console.log(`| ${r.file} | ${r.day} | ${r.arm} | ${r.pickers} + ${r.packers} | ${r.packedAt}${r.finishAt !== `${r.pickers} + ${r.packers}` ? ` (at ${r.finishAt})` : ""} | ${r.walkKm} km | ${r.atRule ? `${r.atRule.crew}: ${r.atRule.packedAt}${r.atRule.unfinished ? `, ${r.atRule.unfinished} of 3 not done` : ""}` : ""} |`);
}
module.exports = { FILES, listsOf, PARTS, NUMBERING };
if (require.main === module) main().then(() => fs.rmSync(out, { recursive: true, force: true }), (e) => { console.error(e); process.exit(1); });
