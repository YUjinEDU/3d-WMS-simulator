"use strict";
// The engine's room holds the visitor's own products, where the count puts them (docs/design/two-rooms.md step 2):
// lab/lib/roomFill.js places them with roomCount.js's countRoom and the engine builds the shelves from that list.
// Each case builds its job the way `people` does (question.js open / forDay / base, unchanged), with the file's products as
// the warehouse and fill.layout as the layout, freezes it and runs it. Then, from the run's own pick records:
//   - every pick's location is the count's place for its product, under all three rules (sellers, scattered, given);
//   - nothing was mapped (no skuMapping, no "stand in" sentence), and the products are named as the file writes them;
//   - the run's orders and units are the count's day: every order packed, one pick confirmation per unit;
//   - a given list carried into a changed room (compareRooms' moves) lands where the count says.
// Refusals in words: skuMapping "by-demand" with the file's products, packingAt "middle", a room too small, more products
// on a shelf than it holds. Usage: node lab/test/test_room_fill.js (~10 s)
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const { fillRoom, productsWarehouse } = require("../lib/roomFill");
const { compareRooms } = require("../lib/roomCount");
const { open } = require("../lib/question");
const { freeze } = require("../lib/spec");
const { runJob } = require("../lib/engine");

const root = path.resolve(__dirname, "../..");
const sample = (f) => fs.readFileSync(path.join(root, "lab/samples", f), "utf8");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "room-fill-"));
let checks = 0;
const ok = (what) => { checks++; console.log("ok  " + what); };

// The count still cuts a file into calendar days; people cuts it at the shop's cutoff (docs/design/workday.md) and would give webshop.csv, whose orders
// come in round the clock, another day of work. Until both take the day from orderDay.js, the day is named here: midnight to midnight.
const CALENDAR = { cutoff: "24:00" };

/** One case as `people` builds it, run once with `pickers`; returns the fill, the record and the world's picks. */
function runCase(file, room, places, { day: wanted, pickers = 2, seed = 11001 } = {}) {
  const text = sample(file), q = open({ text, encoding: null }, { ...CALENDAR, ...(wanted && { day: wanted }) }, productsWarehouse(text));
  const ask = q.asks.find((a) => !wanted || a?.day === wanted) ?? q.asks[0], day = q.forDay(ask);
  const fill = fillRoom(room, text, { day: day.day ? day.day.used : null, places });
  const name = path.join(tmp, `${path.basename(file, ".csv")}-${places.rule}.csv`);
  fs.writeFileSync(name, day.text);
  const base = q.base(path.basename(name), day, { packers: 2 });
  const { job, inputs } = freeze({ ...base, pickers, seed, layout: fill.layout }, tmp);
  let picks = null;
  const record = runJob(job, inputs, (w) => { picks = w.picks(); });
  return { fill, record, picks, base, day };
}

function checkPlaces(label, { fill, record, picks, base }) {
  const placeOf = new Map(fill.layout.placement.map(([id, p]) => [p, id]));
  assert.equal(base.orders.skuMapping, undefined, `${label}: people's job maps nothing`);
  assert.equal(record.orders.mapping, null, `${label}: the reader mapped nothing`);
  assert.equal(record.status, "ok", `${label}: the run is not stuck`);
  assert.ok(picks.length > 0, `${label}: picks were made`);
  const wrong = picks.filter((p) => placeOf.get(p.sku) !== p.location);
  assert.equal(wrong.length, 0, `${label}: ${wrong.length} picks away from the count's place, e.g. ${JSON.stringify(wrong[0])}`);
  const d = fill.day;
  assert.equal(record.metrics.ordersPacked, d.orders.length, `${label}: every order of the day packed (${record.metrics.ordersPacked} of ${d.orders.length})`);
  assert.equal(picks.length, d.units, `${label}: one pick confirmation per unit (${picks.length} picks, ${d.units} units in ${d.rows} rows)`);
  assert.equal(record.metrics.shortLines, 0, `${label}: nothing short`);
  ok(`${label}: ${picks.length} picks of ${new Set(picks.map((p) => p.sku)).size} products, every one at the count's place; ${d.orders.length} orders packed; ${fill.products.length} products on the shelves (${fill.products.length - new Set(d.orders.flatMap((o) => o.lines.map((l) => l.sku))).size} not ordered that day)`);
}

const shop = { aisles: 6, aisleLengthM: 7.2, aisleWidthM: 1.5, levels: 4, productsPerShelf: 6 };

// 1. Best sellers by the other day of a two-day file (webshop: 2026-11-02 and 2026-11-03), answered for the second day.
checkPlaces("sellers, webshop 2026-11-03", runCase("people/webshop.csv", shop, { rule: "sellers" }, { day: "2026-11-03" }));

// 2. Scattered by a seed, a one-day file, a room of other proportions and 3 products to a shelf.
checkPlaces("scattered seed 7, morning_peak", runCase("people/morning_peak.csv", { aisles: 4, aisleLengthM: 6, aisleWidthM: 1.2, levels: 6, productsPerShelf: 3 }, { rule: "scattered", seed: 7 }));

// 3. A given list: the scattered places of seed 2 written out as a list, so the list rule is checked against known places.
{
  const room = { aisles: 8, aisleLengthM: 4.8, aisleWidthM: 2.4, levels: 2, productsPerShelf: 10 };
  const text = sample("people/single_lines.csv"), from = fillRoom(room, text, { places: { rule: "scattered", seed: 2 } });
  const list = Object.fromEntries(from.layout.placement.map(([id, p]) => [p, id]));
  const c = runCase("people/single_lines.csv", room, { rule: "given", list });
  assert.deepEqual(c.fill.layout.placement.map(([id, p]) => list[p] === id), c.fill.layout.placement.map(() => true), "the list's places are kept");
  checkPlaces("given list, single_lines", c);
  // The same list carried into a changed room (one aisle fewer, longer aisles): the engine stands each product where the
  // count's carry-over (compareRooms moves) puts it.
  const changed = { ...room, aisles: 7, aisleLengthM: 6 };
  const cmp = compareRooms(room, changed, c.fill.day, { rule: "given", list });
  const moved = Object.fromEntries(cmp.moves.map((m) => [m.product, m.to]));
  const c2 = runCase("people/single_lines.csv", changed, { rule: "given", list: moved });
  checkPlaces("given list carried into the changed room", c2);
  assert.ok(cmp.moves.some((m) => m.from !== m.to), "the changed room moves some products");
  ok(`changed room: ${cmp.moves.filter((m) => m.from !== m.to).length} of ${cmp.moves.length} products move, and the engine has them where the count does`);
}

// 4. The hand-over to `people` (lab/tools/people.js, not changed here): what it has to pass to run in such a room. With
// input.room (roomCount's form) and input.places, written as people would write it, then the slow case of
// layout-study.md section 9: the recommended crew once more with rules.companySec 6.
{
  const input = { ...CALENDAR, file: "people/webshop.csv", day: "2026-11-03", room: shop, places: { rule: "sellers" } }, read = { columns: input.columns, dateOrder: input.dateOrder };
  const info = { text: sample(input.file), encoding: null };
  // people.js today: const { warehouse } = floor({ strategy: "CLASS-BASED", layout: null }, {}). In a room instead:
  const warehouse = productsWarehouse(info.text, read);
  const q = open(info, input, warehouse);
  const ask = q.asks[0], day = q.forDay(ask);
  const fill = fillRoom(input.room, info.text, { day: day.day ? day.day.used : null, places: input.places, read });
  const name = path.join(tmp, "people-day.csv");
  fs.writeFileSync(name, day.text);
  const base = { ...q.base(path.basename(name), day, { packers: 2 }), layout: fill.layout };
  const one = (extra) => { const { job, inputs } = freeze({ ...base, pickers: 3, seed: 11002, ...extra }, tmp); let charged = null; const rec = runJob(job, inputs, (w) => { charged = w.sim.traffic.chargedSec; }); return { ...rec, charged }; };
  const normal = one({}), slow = one({ rules: { ...base.rules, companySec: 6 } });
  assert.equal(normal.status, "ok"); assert.equal(slow.status, "ok");
  assert.ok(normal.metrics.ordersPacked === fill.day.orders.length && slow.metrics.ordersPacked === fill.day.orders.length, "both pack every order");
  assert.equal(normal.charged, 0, "nothing is charged without companySec");
  assert.ok(slow.charged > 0 && slow.charged % 6 === 0, `the slow case charges 6 s a pick with company (${slow.charged} s)`);
  assert.ok(slow.metrics.finishedAtMin >= normal.metrics.finishedAtMin, `the slow case finishes no earlier (${slow.metrics.finishedAtMin} against ${normal.metrics.finishedAtMin} min)`);
  ok(`people's call: open(info, input, productsWarehouse(text)), fillRoom(room, text, { day, places, read }), base.layout = fill.layout; 3 pickers finish at ${normal.metrics.finishedAtMin} min, the slow case (rules.companySec 6, ${slow.charged} s charged) at ${slow.metrics.finishedAtMin} min (this day is bound by its arrivals)`);
}

// 5. Refusals in words.
{
  const text = sample("people/webshop.csv");
  assert.throws(() => fillRoom({ ...shop, packingAt: "middle" }, text, { day: "2026-11-03" }), /packingAt "middle"/);
  assert.throws(() => fillRoom({ ...shop, aisles: 4, aisleLengthM: 3.6, levels: 1, productsPerShelf: 1 }, text, { day: "2026-11-03" }), /places are missing/);
  assert.throws(() => fillRoom(shop, text, {}), /say which day/);
  assert.throws(() => fillRoom(shop, sample("people/morning_peak.csv"), { places: { rule: "sellers" } }), /best sellers next to packing needs other days/);
  const fill = fillRoom(shop, text, { day: "2026-11-03" });
  const webshop = path.join(root, "lab/samples/people/webshop.csv"), run = (spec) => { const { job, inputs } = freeze({ pickers: 2, ...spec }, root); return runJob(job, inputs); };
  const full = fill.layout.placement.map(([, p]) => ["01-N-01-1", p]);
  assert.throws(() => run({ orders: { file: webshop }, layout: { ...fill.layout, placement: full } }), /more than 6 products on shelf 01-N-01-1/);
  assert.throws(() => run({ orders: { file: webshop, skuMapping: "by-demand" }, layout: fill.layout }), /skuMapping "by-demand" has nothing to map/);
  assert.throws(() => run({ orders: { file: webshop }, layout: { ...shop, productsPerShelf: 6 } }), /productsPerShelf needs a placement/);
  ok("refused in words: packing in the middle, a room too small, a file of two days without a day, best sellers from one day, 7 products on a shelf of 6, by-demand mapping of the file's own products, productsPerShelf without a placement");
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`test_room_fill: ${checks} checks passed`);
