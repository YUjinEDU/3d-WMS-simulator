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
const { roomHolds } = require("../../src/core/sim/floorPlan");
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
  await refuses({ room: ROOM + " pace=500" }, /500 order lines an hour cannot be picked in this room with 4 shoe boxes on a trip: even at 3 s a pick, the walk and the start and end of each trip leave \d+ at most on 2026-11-03, the day your pace is counted on\. More on one trip \(carry=\), or a shorter walk/, "a pace the room does not allow, with the most it allows");
  await refuses({ room: ROOM + " pace=5" }, /5 order lines an hour would leave more than two minutes for each product taken from a shelf: at two minutes a pick this room still gives \d+ on 2026-11-03, the day your pace is counted on\./, "a pace beyond two minutes a pick");
  await refuses({ room: ROOM + " pace=fast" }, /pace=fast must be a number from 1 to 1000/, "pace not a number");
  await refuses({ room: ROOM + " pace=500", lang: "ko" }, /주문 500줄은 피킹할 수 없습니다/, "the pace refused in Korean");
  await assert.rejects(call("why", { file: WEBSHOP, room: ROOM + " pace=500", pickers: 2, packers: 2 }, ctx), /cannot be picked in this room/, "why: the same");
  // A pace on a file of several days: people counts it on its first day (the normal one) and keeps the seconds a pick for the
  // busiest; why, which answers the busiest only, counts it on the same day, so both take a pace to the same seconds and refuse
  // the same paces, and the refusal says the day (first-day review 7). Six days of growing orders: the normal day allows more.
  {
    const lines = text(ONE_DAY).trim().split(/\r?\n/), rows = lines.slice(1).map((l) => l.split(",")), ids = [...new Set(rows.map((r) => r[0]))], out = [lines[0]];
    for (let d = 0; d < 6; d++) { const take = new Set(ids.slice(0, 10 + 6 * d)); for (const r of rows) if (take.has(r[0])) out.push([`${r[0]}-${d + 1}`, r[1], r[2], r[3].replace("2025-12-01", `2025-12-0${d + 1}`)].join(",")); }
    const days = out.join("\n") + "\n", opened = (pace) => open({ text: days, encoding: null }, { room: ROOM + ` pace=${pace}` }, null);
    const q0 = opened(100), [normal, busiest] = q0.asks;
    assert.deepEqual(q0.asks.map((x) => x.role), ["normal", "busiest"]);
    const hiOf = (ask) => { const q = open({ text: days, encoding: null }, { room: ROOM }, null); return Math.floor(q.forDay(ask).room.data.pace.hi); };
    const hiN = hiOf(normal), hiB = hiOf(busiest), between = hiB + 1;
    assert.ok(hiN > between, `the normal day allows more than the busiest (${hiN} against ${hiB})`);
    const asPeople = opened(between); asPeople.forDay(normal); const peopleSec = asPeople.forDay(busiest).room.data.pace.pickSec;
    const asWhy = opened(between); asWhy.paceDay(); const whySec = asWhy.forDay(busiest).room.data.pace.pickSec;
    assert.equal(whySec, peopleSec, "why takes the pace to people's seconds a pick on the busiest day");
    assert.throws(() => opened(between).forDay(busiest), /paceHigh|pace/, "counted on the busiest day alone it would be refused: the check means something");
    const file = path.join(os.tmpdir(), `people-room-days-${process.pid}.csv`);
    fs.writeFileSync(file, days);
    try {
      const said = (tool) => call(tool, { file, room: ROOM + ` pace=${hiN + 2}`, ...(tool === "why" && { pickers: 2, packers: 2 }) }, ctx).then(() => "answered", (e) => e.message);
      const p = await said("people"), w = await said("why");
      assert.ok(p === w && new RegExp(`${hiN + 2} order lines an hour cannot be picked.* on ${normal.day}, the day your pace is counted on\\.`).test(p), `people and why refuse pace=${hiN + 2} alike, with the day:\n  people ${p}\n  why    ${w}`);
    } finally { fs.rmSync(file, { force: true }); }
    ok(`a pace on several days: why takes pace=${between} to people's ${peopleSec} s a pick (the busiest day alone allows ${hiB}), and both refuse pace=${hiN + 2} saying ${normal.day}`);
  }
  ok("refused in words: too many aisles, too narrow as an object, perShoeBox with a room, products without one, no shelves, a cart above 24 (with why), a pace too fast or too slow for the room (in Korean too, and by why), a pace not a number");
  const GARAGE = "aisles=2 length=7.2 width=1.2 shelves=4 building=10x6", tooSmall = /do not fit your building: they need 4\.4 m across and 15\.2 m in depth with packing, the building is 10 m x 6 m/;
  await refuses({ room: GARAGE }, tooSmall, "people: shelves that do not fit the building");
  await refuses({ room: GARAGE }, /The nearest room this tool builds has a walkway behind the shelves and is 15\.2 m deep for aisles of 7\.2 m\. In a room closed at the back people walk 10 to 60 % more/, "too shallow: the nearest room and the walking it misses");
  await assert.rejects(call("why", { file: WEBSHOP, room: GARAGE, pickers: 2, packers: 2 }, ctx), tooSmall, "why: the same");
  ok("a room that does not fit its building is refused by people and why in the words of rooms (the garage: 10 m x 6 m)");

  // A changed room (roomNow, as the page's form sends it, or then=, as on the command line): the products placed in the room
  // now and carried into the changed one as the rooms tool carries them (roomCount carryInto), the seconds a pick the room now's.
  const EXAMPLE = path.join(root, "src/ask/examples/footwear-2023-01-12.csv");
  const answer = (file, room, then, extra = {}) => { const q = open({ text: text(file), encoding: null, ...extra.source }, { room, ...(then !== undefined && { then }), ...extra.input }, null), day = q.forDay(q.asks.at(-1));
    const layout = q.base("day.csv", day, { packers: 2 }).layout;
    return { data: day.room.data, map: new Map(layout.placement.map(([id, p]) => [p, id])), layout, holds: q.holds }; };
  const sorted = (m) => JSON.stringify([...m].sort());
  // A moved table: every product where it stood (the example of the page, and webshop.csv); alone, placed again around the new table.
  for (const [name, file, room] of [["the example", EXAMPLE, { aisles: 12, aisleLengthM: 14.4, aisleWidthM: 1.5, levels: 4, productsPerShelf: 2 }], ["webshop.csv", WEBSHOP, OBJECT]]) {
    const was = answer(file, room), kept = answer(file, { ...room, packing: "left", roomNow: room }), cli = answer(file, room, "packing=left"), again = answer(file, { ...room, packing: "left" });
    assert.ok(was.map.size > 0 && sorted(kept.map) === sorted(was.map) && sorted(cli.map) === sorted(was.map), `${name}: not the same places before and after the table moved`);
    assert.notEqual(sorted(again.map), sorted(was.map), `${name}: a room alone with the table moved is placed again around it`);
    assert.ok(kept.data.places.tableFrom === "middle" && cli.data.places.tableFrom === "middle" && again.data.places.tableFrom === undefined);
    assert.ok(roomSentences(kept.data, "en").some((x) => / They stand where they stood with the packing table in the middle of the front wall: only the table moved\./.test(x)));
    assert.ok(roomSentences(kept.data, "ko").some((x) => /포장대가 앞벽 가운데에 있을 때의 자리에 그대로 있고/.test(x)));
    assert.ok(!roomSentences(again.data, "en").some((x) => /only the table moved/.test(x)));
  }
  ok("a moved table (roomNow, then=): the example's and webshop.csv's products on the same places before and after, said in both languages; a room alone placed again");
  // By the shelf, with the shop's list (webshop_places.csv, a room of 2 aisles and 4 bays): 3 aisles, one bay more, the table
  // moved; every product where compareRooms (its moves) puts it, the seconds a pick the room now's, and the list said to be
  // another room only where it is.
  {
    const LIST = text(path.join(samples, "people/webshop_places.csv")), parts = "aisle=1 bay=2 shelf=3", listed = { source: { where: { text: LIST } }, input: { parts } };
    const R = { aisles: 2, aisleLengthM: 4.8, aisleWidthM: 1.5, levels: 4, productsPerShelf: 2, pace: 60 }, rc = require("../lib/roomCount"), { readTable } = require("../lib/orders");
    const { listWhere, listOn } = require("../lib/listPlace"), items = readTable(shop, { keepBig: true }).items, lw = listWhere(LIST, items, { parts });
    const { room: nowRoom } = rc.normalizeRoom(R), inputs = rc.dayInputs(items), day = rc.prepareDay(inputs, inputs.days[0].day), list = listOn(lw, nowRoom).list;
    const nowAnswer = answer(WEBSHOP, R, undefined, listed);
    for (const [name, change, gone] of [["3 aisles", { aisles: 3 }, true], ["one bay more", { aisleLengthM: 6 }, false], ["the table at the left", { packing: "left" }, false]]) {
      const then = { ...R, ...change }, c = rc.compareRooms(nowRoom, rc.normalizeRoom(then).room, day, { rule: "given", list }, { parts: false, closeUp: false });
      const want = new Map(c.moves.length ? c.moves.map((m) => [m.product, m.to]) : Object.entries(list));
      const page = answer(WEBSHOP, { ...then, roomNow: R }, undefined, listed), cli = answer(WEBSHOP, R, change, listed);
      const same = [...want].filter(([x, id]) => page.map.get(x) === id).length;
      assert.ok(want.size === 58 && same === 58 && sorted(cli.map) === sorted(page.map), `${name}: ${same} of ${want.size} products where compareRooms puts them`);
      // on the folded floor (floorPlan.js buildBlockFloor): the room played is the changed one, its crew limit and the legs at packing
      // the count walks are that floor's (2 aisles of 1.5 m fold: 10.30 m a trip, not the 10.84 m of a room where nothing folds)
      const played = page.layout, side = played.packing.replace(/^front-/, ""), legs = rc.packingLegsOf({ aisles: played.aisles, aisleWidthM: played.aisleWidthM, packing: side });
      assert.ok(played.aisles === then.aisles && played.aisleLengthM === then.aisleLengthM && side === (then.packing ?? "middle"), `${name}: the room played is not the changed room (${JSON.stringify(played).slice(0, 160)})`);
      assert.equal(c.changed.geometry.legsM, legs, `${name}: the count's legs at packing are not the played floor's`);
      if (name === "one bay more") assert.ok(Math.abs(legs - 10.3) < 1e-9 && legs < rc.PACKING_LEGS_M, `${name}: the floor did not fold (${legs} m)`);
      // each room counted on its own floor: the room now (2 aisles of 1.5 m) folds, 3 aisles do not
      if (name === "3 aisles") assert.ok(Math.abs(c.now.geometry.legsM - 10.3) < 1e-9 && Math.abs(c.changed.geometry.legsM - rc.PACKING_LEGS_M) < 1e-9, `${name}: legs now ${c.now.geometry.legsM}, changed ${c.changed.geometry.legsM}`);
      const holds = roomHolds({ aisles: played.aisles, aisleWidth: played.aisleWidthM, packing: played.packing });
      assert.deepEqual(page.holds, holds, `${name}: the crew limit is not the changed room's`); assert.deepEqual(cli.holds, holds);
      assert.ok(page.data.pace.pickSec === nowAnswer.data.pace.pickSec && page.data.pace.roomNow, `${name}: ${page.data.pace.pickSec} s a pick against ${nowAnswer.data.pace.pickSec} s in the room now`);
      assert.equal(!!page.data.places.listGone, gone, `${name}: the list said to be another room (${JSON.stringify(page.data.places.listGone)})`);
      const en = roomSentences(page.data, "en").some((x) => /Your list describes a room of 2 aisles, not this one of 3: its products go over into it in their order along the walk from packing/.test(x));
      const ko = roomSentences(page.data, "ko").some((x) => /목록은 통로 2개의 방을 적은 것이라 통로 3개인 이 방과 다릅니다/.test(x));
      assert.ok(en === gone && ko === gone, `${name}: the list's sentence ${gone ? "missing" : "said"}`);
    }
    // closed up towards packing, a change of the room now's products: as the rooms tool closes them up
    const closed = answer(WEBSHOP, { ...R, aisles: 3, products: "closed-up", roomNow: R }, undefined, listed), closedCli = answer(WEBSHOP, R, "aisles=3 products=closed-up", listed);
    assert.ok(closed.data.places.rule === "closed-up" && sorted(closed.map) === sorted(closedCli.map) && roomSentences(closed.data, "en").some((x) => /stand closed up towards packing/.test(x)), "closed up: not counted as the rooms tool closes them up");
  }
  ok("a changed room with the shop's list (3 aisles, one bay more, the table moved): 58 of 58 products where compareRooms puts them on the folded floor played (its legs at packing, its crew limit), the pick of the room now, the list said to be another room only with 3 aisles; closed up as rooms closes them");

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
  // The room holds its crew (floorPlan.js roomHolds): the garage of the browser check (2 aisles of 1.2 m) has space for 2 packing
  // tables and 3 pickers. With the example's orders more pickers would still help, so the search stops at the room's crew and one
  // line says why; a crew the visitor gives is still tried, without that line (two-rooms.md, "the room holds its crew").
  const BOX = "aisles=2 length=4.8 width=1.2 shelves=4 per-shelf=12";
  const cut = await call("people", { file: EXAMPLE, room: BOX, seeds: [1, 2] }, ctx), line = "This room has space for 2 packing tables and 3 pickers, so larger crews were not tried.";
  assert.ok(cut.trials.length && cut.trials.every((t) => t.pickers <= 3 && t.packers <= 2), JSON.stringify(cut.trials));
  assert.deepEqual(cut.ctx.roomCut, { packers: 2, pickers: 3, pickersCut: true });
  assert.ok(cut.limit.includes(line) && cut.text.includes("larger crews were not tried") && !/range you gave/.test(cut.text), cut.limit);
  const cutKo = await call("people", { file: EXAMPLE, room: BOX, seeds: [1, 2], lang: "ko" }, ctx);
  assert.ok(cutKo.limit.includes("이 방에는 포장대 2개와 피커 3명이 설 자리가 있어서, 더 큰 인원은 시도하지 않았습니다."), cutKo.limit);
  const wide = await call("people", { file: EXAMPLE, room: BOX, seeds: [1], maxPickers: 4 }, ctx);
  // 4 pickers given: tried; packing runs on after picking at the room's 2 tables, so only the packers were cut, and the line says that
  assert.ok(wide.trials.some((t) => t.pickers === 4) && !wide.text.includes("larger crews were not tried"), "a crew the visitor gives is tried, without the room's line about pickers");
  assert.ok(wide.trials.every((t) => t.packers <= 2) && (wide.ctx.roomCut === undefined || wide.limit.includes("This room has space for 2 packing tables, so more packers were not tried.")), wide.limit);
  // 2 packers given, the room's tables: no third packer is tried for a table the room lacks, and "8 packers is the most" is not said
  const two = await call("people", { file: EXAMPLE, room: BOX, seeds: [1], packers: 2 }, ctx);
  assert.ok(two.trials.every((t) => t.packers === 2 && t.pickers <= 3) && !/8 packers/.test(two.text) && two.text.split("This room has space for").length === 2, two.limit);
  ok("the garage holds 2 packers and 3 pickers: the search stops there and says so in one line (en, ko); --max-pickers 4 is still tried; --packers 2 tries no third");
  // "No crew of up to ..." names the limit that was tried: the room's (ctx.hi, ctx.packersMax), not the model's 8 (command line and page)
  assert.equal(cut.ctx.hi, 3); assert.equal(cut.ctx.packersMax, 2);
  const wEn = crewWords("en"), wKo = crewWords("ko");
  assert.equal(wEn.climbNone(wEn, 3, 2, "17:40", true, "15 min", true, 3, 2, true),
    "No crew of up to 3 pickers and 2 packers gets this day out in a working day of 8 hours. The largest that this room has space for, 3 pickers and 2 packers, is done at 17:40.");
  assert.match(wEn.climbNone(wEn, 8, null, "17:40", true, "15 min", true), /^No crew of up to 8 pickers gets .* this model has, 8 pickers,/);
  assert.match(wKo.climbNone(wKo, 3, 2, "17:40", true, "15분", true, 3, 2, true), /^피커 3명과 포장 인원 2명까지 .* 이 공간에 들어가는 가장 큰 인원인/);
  const page = { en: require("../../src/ask/room.words.en.js"), ko: require("../../src/ask/room.words.ko.js") };
  const crewNone = (m) => (m.crewNone || Object.values(m).find((v) => v && v.crewNone).crewNone);
  assert.equal(crewNone(page.en)(3), "no crew of up to 3 pickers finishes"); assert.equal(crewNone(page.ko)(3), "피커 3명까지 어느 인원도 끝내지 못함");
  ok("no crew of up to the room's 3 pickers and 2 packers: the sentence says the limit tried (en, ko, the page's room step)");
  // "How many people would the changed room need?": the limit is the changed room's (q.holds of the room played), both ways.
  // The garage (3 pickers, 2 tables) changed to 4 aisles (7 and 3): the 4th picker is tried and no line about the garage's limit;
  // 4 aisles changed to the garage: the search stops at 3 and 2 and says so, as for the garage asked alone.
  const BIG = "aisles=4 length=4.8 width=1.2 shelves=4 per-shelf=12";
  const more = await call("people", { file: EXAMPLE, room: BOX, then: "aisles=4", seeds: [1, 2] }, ctx);
  assert.equal(more.ctx.hi, 7); assert.equal(more.ctx.packersMax, 3);
  assert.ok(more.trials.some((t) => t.pickers > 3) && more.trials.every((t) => t.pickers <= 7 && t.packers <= 3), JSON.stringify(more.trials));
  assert.ok(!more.text.includes("2 packing tables and 3 pickers"), more.limit);
  const less = await call("people", { file: EXAMPLE, room: BIG, then: "aisles=2", seeds: [1, 2] }, ctx);
  assert.equal(less.ctx.hi, 3); assert.equal(less.ctx.packersMax, 2);
  assert.deepEqual(less.ctx.roomCut, { packers: 2, pickers: 3, pickersCut: true });
  assert.ok(less.trials.every((t) => t.pickers <= 3 && t.packers <= 2) && less.limit.includes(line), less.limit);
  const lessKo = await call("people", { file: EXAMPLE, room: BIG, then: "aisles=2", seeds: [1, 2], lang: "ko" }, ctx);
  assert.ok(lessKo.limit.includes("이 방에는 포장대 2개와 피커 3명이 설 자리가 있어서, 더 큰 인원은 시도하지 않았습니다."), lessKo.limit);
  ok("a changed room's limit is the changed room's: the garage made 4 aisles tries a 4th picker, 4 aisles made the garage stops at 3 and 2 and says so (en, ko)");
  console.log(`test_people_room: ${checks} checks passed`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
