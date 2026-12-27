"use strict";
// `people --room` and `why --room`: the crew in the visitor's own room (docs/design/two-rooms.md, "people in the visitor's
// own room"). Without the engine: the room as text and as a plain object build the same job (a block layout of the file's
// own products, tripUnits = carry), carry= reaches the count's trips, refusals are worded, and the room's path in
// question.js reads no file and no process (it runs in a Web Worker). With the engine: webshop.csv as it comes (no start,
// no cutoff: the shop's day as people cuts it), the room's sentences instead of "the warehouse is not yours", none about
// 1.47 m aisles, every try a block room; a file of one day says how products were placed; why takes the room too.
// Usage: node lab/test/test_people_room.js (about a minute; LAB_TEST_JOBS=1 for one simulator process)
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "people-room-"));
process.env.WAREHOUSE_LAB_OUT = path.join(home, "out");
const { call } = require("../lib/tools");
const { open } = require("../lib/question");
const { fillRoom, productsWarehouse } = require("../lib/roomFill");
const { words: crewWords } = require("../lib/crewWords");
const { wordsOf, whyWordsOf } = require("../lib/answerWords");
const pace = require("../lib/pace");
const { buildDefaultParams } = require("../../src/core/sim/parameters");
const { roomSentences, roomOpen } = require("../lib/peopleRoomWords");
const root = path.resolve(__dirname, "../.."), samples = path.join(root, "lab/samples");
const WEBSHOP = path.join(samples, "people/webshop.csv"), ONE_DAY = path.join(samples, "orders.csv");
const ctx = { baseDir: home, jobs: Number(process.env.LAB_TEST_JOBS) || 2 };
const ROOM = "aisles=6 length=7.2 shelves=1 per-shelf=5", OBJECT = { aisles: 6, aisleLengthM: 7.2, aisleWidthM: 1.5, levels: 1, productsPerShelf: 5 };
let checks = 0;
const ok = (what) => { checks++; console.log("ok  " + what); };
const text = (f) => fs.readFileSync(f, "utf8");
const notYours = /not yours|1\.47 m|three corridors|narrow aisles|trolley/;

(async () => {
  // ---- without the engine ----
  const shop = text(WEBSHOP);
  const jobOf = (room, extra = {}) => { const q = open({ text: shop, encoding: null }, { room, ...extra }, null), day = q.forDay(q.asks.at(-1)); return { q, day, base: q.base("day.csv", day, { packers: 2 }) }; };
  const a = jobOf(ROOM), b = jobOf({ ...OBJECT });
  assert.deepEqual(a.base, b.base, "the room as text and as an object build the same job");
  assert.equal(a.base.layout.packing, "front-middle");
  assert.equal(a.base.rules.tripUnits, 4);
  assert.equal(a.base.orders.skuMapping, undefined, "the file's own products: nothing mapped");
  assert.ok(Array.isArray(a.base.layout.placement) && a.base.layout.placement.length === a.day.room.data.products);
  ok(`the room as text and as an object: the same block job of the file's ${a.day.room.data.products} products, a tote of 4`);

  const left = jobOf(ROOM + " packing=left"), right = jobOf({ ...OBJECT, packing: "right" });
  assert.deepEqual([left.base.layout.packing, right.base.layout.packing], ["front-left", "front-right"], "the table's end in the engine's layout");
  assert.match(roomSentences(left.day.room.data, "en")[0], /packing in front of it, at the left end, level with aisle 1\./);
  assert.match(roomSentences(right.day.room.data, "ko")[0], /오른쪽 끝, 6번 통로와 나란히/);
  await assert.rejects(call("people", { file: WEBSHOP, room: ROOM + " packing=back" }, ctx), /packing=back: the packing table stands on the front wall/);
  const busy = { ...a.day.room.data, mostTrips: { aisle: 3, trips: 30, share: 0.75 } }, calm = { ...busy, mostTrips: { aisle: 3, trips: 10, share: 0.25 } };
  assert.ok(roomSentences(busy, "en").some((s) => /^Aisle 3 is entered on 75 % of the trips\./.test(s)) && !roomSentences(calm, "en").some((s) => /is entered on/.test(s)));
  assert.equal(roomOpen(busy).length, roomSentences(busy, "en").length, "an open flag for every sentence");
  const single = { ...a.day.room.data, form: { ...a.day.room.data.form, aisles: 1, shelves: 1, perShelf: 1 }, products: 1, slow: { late: true, was: 1, pickers: 2 } };
  for (const t of roomSentences(single, "en")) assert.ok(!/\b1 (aisles|shelves|products|pickers)\b|\bone (aisles|products)\b/.test(t), t);
  assert.match(roomSentences(single, "en")[0], /^The room: one aisle of .* 1 shelf with one product on each shelf/);
  ok("packing=left|right: the engine's front-left/front-right, the room said with its end, refused in words otherwise; more than half the trips into one aisle said");

  const cart = jobOf(ROOM + " carry=24");
  assert.equal(cart.base.rules.tripUnits, 24);
  assert.deepEqual([cart.day.room.data.carry, cart.day.room.data.carryGiven, a.day.room.data.carryGiven], [24, true, false]);
  const trips = (n) => fillRoom(OBJECT, shop, { day: a.day.day.used, places: { rule: "sellers" }, start: a.q.start, cutoff: a.q.cutoff, toteUnits: n }).day.trips.length;
  assert.ok(trips(24) < trips(4), `a cart of 24 makes fewer trips than a tote of 4 (${trips(24)} against ${trips(4)})`);
  ok(`carry=24: tripUnits 24 in the job, and the count's trips ${trips(4)} -> ${trips(24)}`);
  const filled = fillRoom(OBJECT, shop, { day: a.day.day.used, places: { rule: "sellers" }, start: a.q.start, cutoff: a.q.cutoff }).day.orders.length;
  assert.equal(filled, a.day.read.summary.orders, "the room is filled for people's own day of work, not the calendar day");
  ok(`the room's day is people's day of work: ${filled} orders (no start, no cutoff given)`);

  // pace=: the visitor's lines an hour become the engine's seconds a pick (lab/lib/pace.js on the day's count), kept for the
  // next day answered; without it the engine's own draws and the lines an hour they make here, said as a guess.
  const fast = jobOf(ROOM + " pace=60"), p = fast.day.room.data.pace;
  assert.equal(fast.base.rules.pickSec, p.pickSec);
  assert.deepEqual(jobOf({ ...OBJECT, pace: 60 }).base, fast.base, "pace in the object form: the same job");
  const counted = fillRoom(OBJECT, shop, { day: a.day.day.used, places: { rule: "sellers" }, start: a.q.start, cutoff: a.q.cutoff, toteUnits: 4 });
  const parts = pace.paceParts(counted.day, counted.count, { ...buildDefaultParams(), tripUnits: 4, lineRule: "visit" });
  assert.ok(Math.abs(pace.perHourFor(parts, p.pickSec) - 60) < 0.05, `${p.pickSec} s a pick makes ${pace.perHourFor(parts, p.pickSec)} lines an hour here`);
  assert.equal(a.base.rules.pickSec, undefined, "no pace: the engine's own draws");
  assert.ok(!a.day.room.data.pace.given && Math.abs(a.day.room.data.pace.own - pace.perHourFor(parts, 15.12)) < 0.1, "no pace: the lines an hour of the engine's own draws here");
  const other = fast.q.split.days.find((d) => d.day !== a.day.day.used);
  assert.equal(fast.q.forDay({ day: other.day }).room.data.pace.pickSec, p.pickSec, "the same people on the next day: the same seconds a pick");
  // Slow but possible (a small shop picking by hand): over 60 s a pick and up to the engine's 120 s, counted and said to be slow, never refused.
  const slowPace = Math.round((pace.perHourFor(parts, 70) + pace.perHourFor(parts, 110)) / 2), slow = jobOf(ROOM + ` pace=${slowPace}`), sp = slow.day.room.data.pace;
  assert.ok(sp.slow && sp.pickSec > 60 && sp.pickSec <= 120 && slow.base.rules.pickSec === sp.pickSec && !p.slow, `pace=${slowPace}: ${sp.pickSec} s a pick, slow ${sp.slow}`);
  assert.match(roomSentences(slow.day.room.data, "en").join(" "), new RegExp(`that is ${sp.pickSec.toFixed(1)} s a pick at the shelf; .* That is slow for each product taken from a shelf \\(in shelf picking it is under a minute\\): count the lines of the hours of picking only`));
  assert.match(roomSentences(slow.day.room.data, "ko").join(" "), /선반 피킹에서는 1분 안쪽입니다/);
  ok(`pace=${slowPace}: ${sp.pickSec} s a pick, counted and said to be slow in both languages`);
  ok(`pace=60: ${p.pickSec} s a pick in the job (60.0 lines an hour by the count), the object form the same, kept on ${other.day}; without it ${a.day.room.data.pace.own} an hour, a guess`);

  // The room's path is pure: the modules question.js loads for it neither read files nor touch the process.
  const mine = Object.keys(require.cache).filter((f) => /[\\/]lab[\\/]lib[\\/](question|roomFill|rooms|roomWhere|roomCount|peopleRoomWords|roomWords|pace)(\.ko)?\.js$/.test(f));
  for (const f of mine) assert.ok(!/require\(["'](node:)?(fs|child_process|worker_threads)["']\)|\bprocess\./.test(text(f)), `${path.basename(f)} reads files or the process`);
  ok(`the room's path is pure (${mine.map((f) => path.basename(f)).sort().join(", ")})`);

  const refuses = async (input, pattern, what) => { await assert.rejects(call("people", { file: WEBSHOP, ...input }, ctx), pattern, what); };
  await refuses({ room: "aisles=99 length=7.2 shelves=1" }, /aisles/, "too many aisles");
  await refuses({ room: { ...OBJECT, aisleWidthM: 0.5 } }, /0\.5 m wide: the count takes 1\.2 m to 2\.4 m/, "the object form by the same limits");
  await refuses({ room: ROOM, perShoeBox: 2 }, /carry=/, "perShoeBox with a room");
  await refuses({ products: 800 }, /room/, "products without a room");
  await refuses({ room: "aisles=6 length=7.2" }, /shelves/, "a room without shelves");
  await refuses({ room: ROOM + " carry=48" }, /carry=48: a trip here takes at most 24 shoe boxes\. The simulated trip holds at most 27 boxes and 8 orders/, "a cart above 24, with the reason");
  await refuses({ room: ROOM + " pace=500" }, /500 order lines an hour cannot be picked in this room with 4 shoe boxes on a trip: even at 3 s a pick, the walk and the start and end of each trip leave \d+ at most\. More on one trip \(carry=\), or a shorter walk/, "a pace the room does not allow, with the most it allows");
  await refuses({ room: ROOM + " pace=5" }, /5 order lines an hour would leave more than two minutes for each product taken from a shelf: at two minutes a pick this room still gives \d+/, "a pace beyond two minutes a pick");
  await refuses({ room: ROOM + " pace=fast" }, /pace=fast must be a number from 1 to 1000/, "pace not a number");
  await refuses({ room: ROOM + " pace=500", lang: "ko" }, /주문 500줄은 피킹할 수 없습니다/, "the pace refused in Korean");
  await assert.rejects(call("why", { file: WEBSHOP, room: ROOM + " pace=500", pickers: 2, packers: 2 }, ctx), /cannot be picked in this room/, "why: the same");
  ok("refused in words: too many aisles, too narrow as an object, perShoeBox with a room, products without one, no shelves, a cart above 24 (with why), a pace too fast or too slow for the room (in Korean too, and by why), a pace not a number");
  const GARAGE = "aisles=2 length=7.2 width=1.2 shelves=4 building=10x6", tooSmall = /do not fit your building: they need 4\.4 m across and 15\.2 m in depth with packing, the building is 10 m x 6 m/;
  await refuses({ room: GARAGE }, tooSmall, "people: shelves that do not fit the building");
  await refuses({ room: GARAGE }, /The nearest room this tool builds has a walkway behind the shelves and is 15\.2 m deep for aisles of 7\.2 m\. In a room closed at the back people walk 10 to 60 % more/, "too shallow: the nearest room and the walking it misses");
  await assert.rejects(call("why", { file: WEBSHOP, room: GARAGE, pickers: 2, packers: 2 }, ctx), tooSmall, "why: the same");
  ok("a room that does not fit its building is refused by people and why in the words of rooms (the garage: 10 m x 6 m)");

  // packingFrom: only the table moved, so every product stands where it stood (the example of the page, and webshop.csv);
  // without it the products are placed again around the new table, which is what the key is there to stop.
  const EXAMPLE = path.join(root, "src/ask/examples/footwear-2023-01-12.csv");
  for (const [name, file, room] of [["the example", EXAMPLE, { aisles: 12, aisleLengthM: 14.4, aisleWidthM: 1.5, levels: 4, productsPerShelf: 2 }], ["webshop.csv", WEBSHOP, OBJECT]]) {
    const at = (r) => { const q = open({ text: text(file), encoding: null }, { room: r }, null), day = q.forDay(q.asks.at(-1)); return { data: day.room.data, map: new Map(q.base("day.csv", day, { packers: 2 }).layout.placement.map(([id, p]) => [p, id])) }; };
    const was = at(room), kept = at({ ...room, packing: "left", packingFrom: "middle" }), again = at({ ...room, packing: "left" });
    assert.ok(was.map.size > 0);
    assert.deepEqual([...kept.map].sort(), [...was.map].sort(), `${name}: the same list of places before and after the table moved`);
    assert.notDeepEqual([...again.map].sort(), [...was.map].sort(), `${name}: placed again around the new table without packingFrom`);
    assert.equal(kept.data.places.tableFrom, "middle");
    assert.equal(at({ ...room, packingFrom: "middle" }).data.places.tableFrom, undefined, "a table where it stood moved nothing");
    assert.ok(roomSentences(kept.data, "en").some((x) => / They stand where they stood with the packing table in the middle of the front wall: only the table moved\./.test(x)));
    assert.ok(roomSentences(kept.data, "ko").some((x) => /포장대가 앞벽 가운데에 있을 때의 자리에 그대로 있고/.test(x)));
    assert.ok(!roomSentences(again.data, "en").some((x) => /only the table moved/.test(x)));
  }
  // A pace typed for the room now, the answer for a changed room (then=, or the page's paceIn): the same people, so the same
  // seconds a pick; the lines an hour that follow there are said. Without it a longer walk is taken back by a faster pick.
  {
    const R = { aisles: 6, aisleLengthM: 7.2, aisleWidthM: 1.5, levels: 4, productsPerShelf: 2, pace: 60 }, S = { ...R, products: "scattered" };
    const pick = (room, then) => { const q = open({ text: shop, encoding: null }, { room, ...(then !== undefined && { then }) }, null), day = q.forDay(q.asks.at(-1)); return day.room.data; };
    const now = pick(R).pace, moved = pick(R, "packing=left"), movedPage = pick({ ...R, packing: "left", packingFrom: "middle", paceIn: R }), alone = pick({ ...R, packing: "left" }).pace;
    assert.equal(now.pickSec, 28.9);
    assert.ok(moved.pace.pickSec === now.pickSec && movedPage.pace.pickSec === now.pickSec && moved.pace.roomNow && movedPage.pace.roomNow && alone.pickSec < now.pickSec, `the table moved: ${moved.pace.pickSec} and ${movedPage.pace.pickSec} s against ${now.pickSec} s now (${alone.pickSec} s fitted again)`);
    assert.equal(moved.places.tableFrom, "middle", "then= packing= alone keeps the products on their shelves");
    assert.ok(moved.pace.on < 60, `the longer walk gives fewer lines an hour (${moved.pace.on})`);
    const sNow = pick(S).pace, more = pick(S, { aisles: 7 }), morePage = pick({ ...S, aisles: 7, paceIn: S }), moreAlone = pick({ ...S, aisles: 7 }).pace;
    assert.ok(more.pace.pickSec === sNow.pickSec && morePage.pace.pickSec === sNow.pickSec && moreAlone.pickSec !== sNow.pickSec, `one more aisle, products in no order: ${more.pace.pickSec} and ${morePage.pace.pickSec} s against ${sNow.pickSec} s now (${moreAlone.pickSec} s fitted again)`);
    assert.equal(more.form.aisles, 7, "then= answers the changed room");
    assert.equal(more.places.rule, "scattered", "then= keeps the rule of the room now");
    assert.ok(roomSentences(more, "en").some((x) => /^One person picks 60 order lines in an hour of picking in the room now, as you said: that is [\d.]+ s a pick at the shelf\. The same people pick as fast in this room, where its walk makes that about (\d+) lines an hour\./.test(x) && x.includes(`about ${Math.round(more.pace.on)} lines`)));
    assert.ok(roomSentences(more, "ko").some((x) => x.startsWith("지금 방에서 한 사람이 피킹하는 한 시간에 주문 60줄을 집습니다") && x.includes(`약 ${Math.round(more.pace.on)}줄`)));
    assert.ok(!pick({ ...S, aisles: 7, paceIn: S, pace: undefined }).pace.roomNow, "no pace typed: nothing kept, the engine's own");
  }
  await refuses({ then: "aisles=7" }, /then \(only what changes in the room\) goes with a room/, "then= without a room");
  await refuses({ room: ROOM, then: "products=closed-up" }, /closed-up/, "then= closed-up: people do not close the products up");
  ok("a pace for the room now and the answer for a changed room (then=, the page's paceIn): webshop.csv's 28.9 s a pick kept with the table moved, and with one more aisle and products in no order; the lines an hour said there, in both languages");
  await refuses({ room: ROOM + " packing=left packing-from=nowhere" }, /packing=nowhere/, "packingFrom not a side");
  ok("a moved table (packingFrom): the example's and webshop.csv's products on the same places before and after, said in both languages; placed again without it");

  // ---- with the engine ----
  const quick = { maxPickers: 3, seeds: [1, 2] };
  const r = await call("people", { file: WEBSHOP, room: ROOM, ...quick }, ctx);
  const layout = crewWords("en").layout;
  assert.ok(!r.assumptions.includes(layout) && !r.assumptions.some((s) => notYours.test(s)), r.assumptions.join("\n"));
  assert.ok(r.assumptions.some((s) => /^The room: 6 aisles of 7\.2 m/.test(s)), "the room said back");
  assert.ok(r.assumptions.some((s) => /a tote of 4 shoe boxes on a trip, a guess/.test(s)), "the tote guessed, and how far it moves the crew");
  assert.ok(r.assumptions.some((s) => /best sellers in the aisles beside packing \(assumed/.test(s)), "where products stand, assumed");
  assert.ok(!notYours.test(r.limit ?? ""), "no sentence about narrow aisles");
  assert.equal(r.ctx.room.places.rule, "beside-packing");
  assert.ok(r.trials.length && r.trials.every((t) => t.status === "ok"), JSON.stringify(r.trials));
  assert.ok(r.workday, "the shop's day as people cuts it (no midnight pin)");
  for (const s of [r.answer, r.text, ...r.assumptions]) assert.ok(typeof s === "string" && !/=>|\$\{|undefined|\bNaN\b|\[object/.test(s), s);
  const again = await call("people", { file: WEBSHOP, room: { ...OBJECT }, ...quick }, ctx);
  assert.deepEqual(again.decision, r.decision, "the object form gives the same answer");
  ok(`webshop.csv in a room of 6 aisles, its own day of work: ${r.decision.shown} pickers, the room's sentences, none of the dataset's`);

  assert.ok(r.assumptions.some((s) => /order lines an hour here, a guess: the simulation's own pace .* If your people pick more lines an hour, the crew comes out smaller/.test(s)), "the pace guessed, and which way the crew moves");
  const given = await call("people", { file: WEBSHOP, room: ROOM + " pace=60", ...quick }, ctx);
  assert.ok(given.assumptions.some((s) => new RegExp(`One person picks 60 order lines in an hour of picking, as you said: here, with what people carry, that is ${given.ctx.room.pace.pickSec.toFixed(1)} s a pick`).test(s)), given.assumptions.join("\n"));
  assert.ok(given.trials.every((t) => t.status === "ok") && given.decision.shown >= r.decision.shown, `slower people (60 an hour, not ${r.ctx.room.pace.own}): not fewer pickers (${given.decision.shown} against ${r.decision.shown})`);
  assert.deepEqual(wordsOf(given, "en").assumptions, given.assumptions);
  assert.equal(wordsOf(given, "en").open.length, given.assumptions.length);
  ok(`pace=60 said back with its seconds a pick; ${given.decision.shown} pickers against ${r.decision.shown} at the engine's own ${r.ctx.room.pace.own} an hour; worded again the same`);

  const one = await call("people", { file: ONE_DAY, room: ROOM.replace("per-shelf=5", "per-shelf=10") + " carry=24", maxPickers: 2, seeds: [1] }, ctx);
  assert.ok(one.assumptions.some((s) => /The file has one day, so its best sellers cannot be told/.test(s)), one.assumptions.join("\n"));
  assert.ok(one.assumptions.some((s) => /People carry 24 shoe boxes on a trip, as you said\. Somebody with a cart passes/.test(s)));
  ok("a file of one day: products in no order, said; carry=24 as given, the best case for a cart");

  const ko = await call("people", { file: WEBSHOP, room: ROOM, ...quick, lang: "ko" }, ctx);
  assert.ok(ko.assumptions.some((s) => /신발 상자 4개짜리 토트/.test(s)) && !ko.assumptions.includes(crewWords("ko").layout));
  ok("in Korean: the room's sentences, not the dataset's");
  // The page words a saved answer again from its data (answerWords.js): the same room sentences, never the dataset's.
  assert.deepEqual(wordsOf(r, "en").assumptions, r.assumptions);
  assert.deepEqual(wordsOf(r, "ko").assumptions, ko.assumptions);
  assert.equal(wordsOf(r, "en").open.length, r.assumptions.length);
  ok("worded again from its data (answerWords.js), in English and Korean: the tool's own assumptions");

  const why = await call("why", { file: WEBSHOP, room: ROOM, pickers: 2, packers: 2 }, ctx);
  assert.ok(why.assumptions.some((s) => /^The room: 6 aisles/.test(s)) && !why.assumptions.some((s) => notYours.test(s)), why.assumptions.join("\n"));
  assert.deepEqual(whyWordsOf(why, "en").assumptions, why.assumptions, "why worded again from its data");
  ok("why --room: the same room, its sentences, and worded again the same");

  fs.rmSync(home, { recursive: true, force: true });
  console.log(`test_people_room: ${checks} checks passed`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
