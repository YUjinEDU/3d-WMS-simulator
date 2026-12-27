"use strict";
// people --room --where: the shop's own list of where each product stands, in the people answer (question.js listOf, roomFill.js
// with the rule "given"). Three lists written here (no third-party rows): letters in the bays, odd and even bays facing each other
// across the aisle, products at several places. For each, place by place: the place the list gives (roomWhere.js placeList), the
// count's place (the job's placement) and the played room's place (layout.js compileBlock, as the engine builds it) are one.
// Then the same refusals and questions as rooms --where, the sentence about the list, and one engine run with a list.
// Usage: node lab/test/test_people_where.js (one simulator process, about 20 s)
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "people-where-"));
process.env.WAREHOUSE_LAB_OUT = path.join(home, "out");
const { open } = require("../lib/question");
const { placeList, whereOf } = require("../lib/roomWhere");
const { readLocations } = require("../lib/locations");
const { readTable } = require("../lib/orders");
const { compileBlock } = require("../lib/layout");
const { roomSentences, listRead } = require("../lib/peopleRoomWords");
const { call } = require("../lib/tools");
const rooms = require("../lib/rooms");

const samples = path.resolve(__dirname, "../samples/people");
const WEBSHOP = path.join(samples, "webshop.csv"), SINGLE = path.join(samples, "single_lines.csv");
const ctx = { baseDir: home, jobs: Number(process.env.LAB_TEST_JOBS) || 1 };
let checks = 0;
const reads = []; // [list, ctx.room.where.read, its sentence]: checked by hand below
const ok = (what) => { checks++; console.log("ok  " + what); };
const skusOf = (file) => [...new Set(readTable(fs.readFileSync(file, "utf8"), { keepBig: true }).items.map((it) => String(it.sku)))].sort();
const listText = (rows) => ["Product,Location", ...rows.map(([p, c]) => `${p},${c}`)].join("\n") + "\n";

// The three lists.
const LISTS = [
  { name: "letters in the bays", file: WEBSHOP, room: "length=6", parts: "aisle=1 bay=2 shelf=3", numbering: "bay1=back sides=along", drop: 6,
    rows: (skus) => skus.map((p, i) => [p, `${"PQR"[i % 3]}-${"ABCDE"[Math.floor(i / 3) % 5]}-${1 + (Math.floor(i / 15) % 4)}`]) },
  { name: "odd and even bays facing", file: SINGLE, room: "length=7.2 per-shelf=10", parts: "aisle=1 bay=2 shelf=3", numbering: null,
    rows: (skus) => skus.map((p, i) => [p, `${String(10 + 2 * (i % 4)).padStart(2, "0")}-${String(1 + (Math.floor(i / 4) % 12)).padStart(2, "0")}-${"ABC"[Math.floor(i / 48) % 3]}`]) },
  { name: "products at several places", file: WEBSHOP, room: "length=4.8 per-shelf=4", parts: "aisle=1 bay=2 shelf=3", numbering: "bay1=packing sides=odd-even",
    rows: (skus) => skus.flatMap((p, i) => { const one = [p, `${"AB"[i % 2]}-${String(1 + (i % 8)).padStart(2, "0")}-${1 + (i % 3)}`]; return i % 5 ? [one] : [one, [p, `${"AB"[(i + 1) % 2]}-${String(8 - (i % 8)).padStart(2, "0")}-1`]]; }) },
];

(async () => {
  try {
    for (const L of LISTS) {
      const all = skusOf(L.file), text = fs.readFileSync(L.file, "utf8"), list = listText(L.rows(all).filter(([p]) => !all.slice(-(L.drop ?? 0)).includes(p) || !L.drop));
      const input = { room: L.room, parts: L.parts, ...(L.numbering && { numbering: L.numbering }) };
      const q = open({ text, encoding: null, where: { text: list } }, input, null), day = q.forDay(q.asks.at(-1)), base = q.base("day.csv", day, { packers: 2 });
      // What the list says, independently: its reader and placeList on the same room and way.
      const numbering = rooms.numberingOf(L.numbering ?? undefined);
      const w = whereOf(readLocations(list, { places: rooms.partsOf(L.parts) }), readTable(text, { keepBig: true }).items, { gapsEmpty: numbering.gaps });
      const way = numbering.way ?? rooms.WAYS[0], p = placeList(w, q.room.room, way);
      assert.ok(p.ok, `${L.name}: ${p.problem}`);
      // The count's places (the placement it hands the engine) and the played room's (as the engine compiles the job's layout).
      const counted = new Map(base.layout.placement.map(([id, product]) => [product, id]));
      const { layout } = compileBlock([], {}, "BLOCK", base.layout, 2, base.layout.placement), played = new Map();
      const refs = base.layout.placement.map(([, product]) => product);
      for (const l of layout.locs) for (const [k] of l.cells) played.set(refs[k], l.id);
      let n = 0, free = 0;
      for (const product of refs) {
        assert.equal(played.get(product), counted.get(product), `${L.name}: ${product} in the played room against the count`);
        if (w.places.has(product) || w.places.has(product.split("|")[0])) { assert.equal(counted.get(product), p.list[product], `${L.name}: ${product} in the count against the list`); n++; }
        else { assert.ok(counted.get(product), `${L.name}: ${product}, not in the list, has a place`); free++; }
      }
      assert.equal(refs.length, all.length, `${L.name}: every ordered product placed`);
      const x = day.room.data.where;
      assert.deepEqual([x.placed, x.unplaced, x.moved, free], [w.places.size, w.unplaced.length, p.moved, w.unplaced.length]);
      if (L.drop) assert.equal(x.unplaced, L.drop);
      const said = roomSentences(day.room.data, "en").join(" ");
      assert.ok(said.includes(`Your list gives a place to ${x.placed} of the ${x.placed + x.unplaced} products ordered${x.unplaced ? `; the other ${x.unplaced} have none and stand on the free shelves in no order` : ""}.`), said);
      if (x.moved) assert.ok(said.includes(`${x.moved} ${x.moved === 1 ? "product does" : "products do"} not fit on`), said);
      if (x.several) assert.ok(said.includes(`${x.several} products stand in more than one place`), said);
      reads.push([L.name, x.read, listRead(day.room.data, "en")]);
      ok(`${L.name}: ${n} products at the list's place in the count and in the played room, ${free} not in the list on free shelves, count and room the same (${x.moved} moved to the nearest free shelf, ${x.several} at several places); said so`);
      if (L.name === "products at several places") {
        assert.ok(x.several > 0);
        // A product at two places is picked from the one nearest packing: its place in the room is the nearer code's.
        const rc = require("../lib/roomCount"), g = rc.geometryOf(q.room.room), cost = new Map(rc.placesOf(rc.normalizeRoom(q.room.room).room, g).locs.map((l) => [l.id, l.cost]));
        const [two] = [...w.places].filter(([, at]) => at.length > 1);
        const alone = (code) => placeList({ ...w, places: new Map([[two[0], [code]]]), unplaced: [] }, q.room.room, way).list[two[0]];
        const ids = two[1].map(alone), nearest = ids.slice().sort((a, b) => cost.get(a) - cost.get(b))[0];
        assert.equal(p.list[two[0]], nearest, `${two[0]} at ${ids.join(" or ")}`);
        ok(`a product at several places stands at the one nearest packing (${two[0]}: ${nearest} of ${ids.join(", ")})`);
      }
    }

    // How one code was read, under the answer (C): checked by hand against each list. Q-C-2: aisle Q the 2nd of P, Q, R; bay C
    // the 3rd of 5 from the back wall (bay 1 at the back), in 5 bays the 3rd from packing too. 16-03-B: aisle 16 the 4th of 10 to
    // 16; bay 3 with odd and even facing is the 2nd place of 6 from packing; shelf B the 2nd of A, B, C. B-06-3: bay 6 the 3rd
    // place of 4 from packing.
    const CHECK = "If your codes do not run so, this answer is for another room: say how they run with --parts and --numbering.";
    assert.deepEqual(reads.map((r) => r[2]), [
      `"Q-C-2" was read as aisle Q, bay C, shelf 2: in the room the 2nd of 3 aisles from the left, the 3rd bay from packing, the 2nd of 4 shelves. ${CHECK}`,
      `"16-03-B" was read as aisle 16, bay 3, shelf B: in the room the 4th of 4 aisles from the left, the 2nd bay from packing, the 2nd of 3 shelves. ${CHECK}`,
      `"B-06-3" was read as aisle B, bay 6, shelf 3: in the room the 2nd of 2 aisles from the left, the 3rd bay from packing, the 3rd of 3 shelves. ${CHECK}`]);
    ok("one code of each list said as read and where it stands in the room, checked by hand (letters in the bays, odd and even facing, several places)");

    // By hand: "Q-B-2" in the first list (letters in the bays, each side on its own) is aisle Q (the 2nd), bay B (the 2nd along
    // its side), shelf 2. The count's place ids number the bays from the back wall, 5 bays in 6 m: with bay 1 at the back it is
    // bay 02, with bay 1 at packing bay 04.
    {
      const L = LISTS[0], text = fs.readFileSync(L.file, "utf8"), rows = L.rows(skusOf(L.file)), [product] = rows.find(([, c]) => c === "Q-B-2");
      const idOf = (numbering) => { const q = open({ text, encoding: null, where: { text: listText(rows) } }, { room: L.room, parts: L.parts, numbering }, null);
        return new Map(q.forDay(q.asks.at(-1)).room.layout.placement.map(([i, p]) => [p, i])).get(product); };
      const back = idOf("bay1=back sides=along"), front = idOf("bay1=packing sides=along");
      assert.match(back, /^02-[NS]-02-2$/, `${product} with bay 1 at the back: ${back}`);
      assert.match(front, /^02-[NS]-04-2$/, `${product} with bay 1 at packing: ${front}`);
      ok(`by hand: ${product} at Q-B-2 stands in aisle 2, shelf 2, bay 2 from the back wall (${back}) or, bay 1 at packing, bay 4 (${front})`);
    }

    // By hand, odd and even facing (the second list, bay 1 at packing, the way taken when not said): in 7.2 m an aisle has 6 bays a
    // side; bays 05 and 06 face each other 3rd from packing, which the place ids (from the back wall) call bay 04, on the two sides.
    {
      const L = LISTS[1], text = fs.readFileSync(L.file, "utf8"), rows = L.rows(skusOf(L.file)), at = (c) => rows.find(([, x]) => x === c)[0];
      const q = open({ text, encoding: null, where: { text: listText(rows) } }, { room: L.room, parts: L.parts }, null), id = new Map(q.forDay(q.asks.at(-1)).room.layout.placement.map(([i, p]) => [p, i]));
      const odd = id.get(at("12-05-A")), even = id.get(at("12-06-A"));
      assert.match(odd, /^02-[NS]-04-1$/, odd); assert.match(even, /^02-[NS]-04-1$/, even); assert.notEqual(odd, even);
      ok(`by hand, odd and even facing: 12-05-A and 12-06-A stand across aisle 2 from each other, 3rd bay from packing (${odd}, ${even})`);
    }

    // The same refusals and questions as rooms --where, in its words.
    const say = async (input, pattern, what) => { await assert.rejects(call("people", { file: WEBSHOP, ...input }, ctx), pattern, what); };
    const listFile = path.join(home, "list.csv"), rows = LISTS[0].rows(skusOf(WEBSHOP));
    fs.writeFileSync(listFile, listText(rows));
    await say({ room: "length=6", where: listFile }, /Which part is the aisle, which the bay along it and which the shelf\? .*Say so with --parts "aisle=1 bay=2 shelf=3"/, "the parts asked as rooms asks");
    await say({ where: listFile }, /Your list of where products stand goes with a room/, "a list without a room");
    await say({ room: "length=6", parts: "aisle=1 bay=2 shelf=3" }, /--parts is about your list of where products stand: give --where stock\.csv as well/, "parts without a list");
    fs.writeFileSync(path.join(home, "few.csv"), listText(rows.slice(0, 10)));
    await say({ room: "length=6", where: path.join(home, "few.csv"), parts: "aisle=1 bay=2 shelf=3" }, /Your list has a place for 10 of the 58 products ordered \(fewer than half\)/, "a list of other names");
    await say({ room: "aisles=5 length=6", where: listFile, parts: "aisle=1 bay=2 shelf=3" }, /Your list has 3 aisles and --now says 5/, "the list's aisles against the room's");
    // A list's column it is not sure of: asked with the option that names the list's columns, which then reads it.
    const styled = path.join(home, "style.csv");
    fs.writeFileSync(styled, listText(rows).replace(/^Product,Location/, "Style,Location"));
    await say({ room: "length=6", where: styled, parts: "aisle=1 bay=2 shelf=3" }, /Is the product in "Style" .*Add --where-column "product=Style" to say so\./, "the list's column asked");
    const named = open({ text: fs.readFileSync(WEBSHOP, "utf8"), encoding: null, where: { text: fs.readFileSync(styled, "utf8") } }, { room: "length=6", parts: "aisle=1 bay=2 shelf=3", whereColumns: { product: "Style" } }, null);
    assert.equal(named.forDay(named.asks.at(-1)).room.data.where.placed, 58);
    // An order file its reader refuses is refused by it first, with a list as with a full room.
    const bad = path.resolve(__dirname, "../../src/ask/examples/refused.csv");
    await assert.rejects(call("people", { file: bad, room: "length=6", where: listFile, parts: "aisle=1 bay=2 shelf=3" }, ctx), /^Error: orders: line 3: quantity/, "the order file's own sentence");
    ok("refused and asked as rooms --where: the parts, a list without a room, parts without a list, a list of other names, other aisles, the list's column; a bad order file by its reader first");

    // The sentence, and one engine run with the list.
    const r = await call("people", { file: WEBSHOP, room: "length=6", where: listFile, parts: "aisle=1 bay=2 shelf=3", numbering: "bay1=back sides=along", maxPickers: 2, seeds: [1] }, ctx);
    assert.ok(r.assumptions.some((s) => /^Your list gives a place to 58 of the 58 products ordered\. .*Your bays as you said: bay 1 at the back, each side numbered on its own\.$/.test(s)), r.assumptions.join("\n"));
    assert.ok(r.trials.every((t) => t.status === "ok"), JSON.stringify(r.trials));
    const q = open({ text: fs.readFileSync(WEBSHOP, "utf8"), encoding: null, where: { text: listText(rows) } }, { room: "length=6", parts: "aisle=1 bay=2 shelf=3", numbering: "bay1=back sides=along" }, null);
    const ko = roomSentences(q.forDay(q.asks.at(-1)).room.data, "ko").join("\n");
    assert.ok(/목록에 자리가 있습니다/.test(ko), ko);
    ok("the list said in the answer (where, moved, no place, the bays as given), in both languages; the run in the list's room is ok");
    // The sentence nobody may miss: first under the answer, in the text, the terminal's page, JSON and the page's words, both languages.
    const read = r.listRead, lines = r.text.split("\n");
    assert.match(read, /^"Q-C-2" was read as aisle Q, bay C, shelf 2: in the room the 2nd of 3 aisles from the left, the 3rd bay from packing/, read);
    assert.equal(lines[lines.indexOf(r.answer) + 2], read, "the line after the answer");
    const { peoplePage } = require("../lib/terminalPage"), page = peoplePage(r, { words: require("../lib/crewWords").words("en"), title: () => "", screen: true });
    assert.ok(page.replace(/\s+/g, " ").includes(read), "the terminal's page shows it, not held back for --all");
    const { wordsOf } = require("../lib/answerWords");
    assert.equal(wordsOf(r, "en").listRead, read);
    const pageEn = wordsOf(r, "en", { page: true }).listRead, pageKo = wordsOf(r, "ko", { page: true }).listRead;
    assert.ok(/^"Q-C-2" was read as/.test(pageEn) && !/--/.test(pageEn) && /^목록에서 "Q-C-2" 자리는 통로 Q, 칸 C, 선반 2로 읽었습니다\. 방에서는 통로 3개 중 왼쪽에서 2번째/.test(pageKo) && !/--/.test(pageKo), `${pageEn}\n${pageKo}`);
    ok("how a code was read: the line under the answer in the text and the terminal's page, in JSON, on the page in English and Korean without a setting to type");
    // A file of several days: said once, under the headline, not again in each day.
    {
      const { daysRows } = require("../../scripts/test_ask_engine"), d = daysRows(), file = path.join(home, "days.csv");
      fs.writeFileSync(file, [d.head.join(","), ...d.rows.map((x) => x.join(","))].join("\n") + "\n");
      const styles = [...new Set(d.rows.map((x) => x[1]))], list = path.join(home, "days-list.csv");
      fs.writeFileSync(list, listText(styles.map((p, i) => [p, `${"AB"[i % 2]}-${String(2 + (Math.floor(i / 2) % 4)).padStart(2, "0")}-${1 + (i % 3)}`])));
      const several = await call("people", { file, room: "length=4.8", where: list, parts: "aisle=1 bay=2 shelf=3", maxPickers: 2, seeds: [1] }, ctx);
      assert.ok(several.parts && several.parts.length === 2, "two days answered");
      assert.match(several.listRead, /^"[AB]-0\d-\d" was read as aisle [AB], bay \d, shelf \d: in the room/);
      assert.ok(several.parts.every((p) => p.listRead === undefined));
      const t = several.text, at = t.indexOf(several.listRead);
      assert.ok(at > t.indexOf(several.answer) && at < t.indexOf("== ") && t.split(several.listRead).length === 2, t.slice(0, 600));
      const sw = wordsOf(several, "ko", { page: true });
      assert.ok(/^목록에서/.test(sw.listRead) && sw.parts.every((p) => p.listRead === undefined));
      ok("a file of several days: how the list was read said once, under the headline, in the text, JSON and the page's words");
    }

    const why = await call("why", { file: WEBSHOP, room: "length=6", where: listFile, parts: "aisle=1 bay=2 shelf=3", numbering: "bay1=back sides=along", pickers: 2, packers: 2 }, ctx);
    assert.ok(why.assumptions.some((s) => /^Your list gives a place to 58 of the 58 products ordered\./.test(s)), why.assumptions.join("\n"));
    await assert.rejects(call("why", { file: WEBSHOP, room: "length=6", where: listFile, pickers: 2, packers: 2 }, ctx), /Which part is the aisle/, "why asks as people asks");
    ok("why --where: the same list, the same sentence, the same question");

    // The page's form (B): the list made ready by listForm (src/ask/make/room_lab.js), the same reader as people.
    {
      const { listForm, partsSetting } = require("../lib/listForm");
      for (const L of LISTS) {
        const text = fs.readFileSync(L.file, "utf8"), items = readTable(text, { keepBig: true }).items, list = listText(L.rows(skusOf(L.file)));
        const asked = listForm(list, items);
        assert.ok(!asked.ok && asked.parts && asked.parts.questions.map((q) => q.role).join() === "aisle,bay,level", L.name);
        assert.ok(asked.parts.questions.every((q) => q.choices.map((c) => c.text).join() === asked.parts.cut.join()), "a choice per part of the code");
        assert.equal(asked.parts.guess, "aisle=1 bay=2 shelf=3");
        assert.equal(partsSetting({ aisle: 0, bay: 1, level: 2 }), L.parts);
        for (const l of ["en", "ko"]) assert.ok(asked.parts.words[l] && !/--/.test(asked.parts.words[l]), asked.parts.words[l]);
        const f = listForm(list, items, { parts: asked.parts.guess, ...(L.numbering && { numbering: L.numbering }) });
        const numbering = rooms.numberingOf(L.numbering ?? undefined), w = whereOf(readLocations(list, { places: rooms.partsOf(L.parts) }), items, { gapsEmpty: numbering.gaps });
        assert.ok(f.ok, JSON.stringify(f.refused));
        assert.deepEqual([f.room.aisles, f.room.bays.along, f.room.bays.facing, f.room.shelves], [w.room.aisles, w.room.bays.along, w.room.bays.parity, w.room.shelves]);
        assert.equal(f.room.bays.taken, (numbering.way?.sides ?? "odd-even") === "odd-even" ? w.room.bays.parity : w.room.bays.along);
        assert.deepEqual(f.measure, ["bayLength", "aisleWidth"]);
        assert.equal(f.read.code, w.read.code);
        assert.match(f.read.words.en, /^".+" was read as aisle .+, bay .+, shelf .+\.$/);
        assert.ok(f.room.words.en.includes("Measure two things") && !/--/.test(f.room.words.en + f.room.words.ko));
        // What the form gives ask() is the list people reads: the same places as the command line's input.
        const viaForm = open({ text, encoding: null, where: { text: f.where.text } }, { room: L.room, parts: f.where.parts, ...(f.where.numbering && { numbering: f.where.numbering }) }, null);
        const viaCli = open({ text, encoding: null, where: { text: list } }, { room: L.room, parts: L.parts, ...(L.numbering && { numbering: L.numbering }) }, null);
        assert.deepEqual(viaForm.forDay(viaForm.asks.at(-1)).room.layout.placement, viaCli.forDay(viaCli.asks.at(-1)).room.layout.placement);
      }
      // products on a shelf: the most the list puts on one shelf of a bay (list 3 has two products at some codes).
      const L3 = LISTS[2], f3 = listForm(listText(L3.rows(skusOf(L3.file))), readTable(fs.readFileSync(L3.file, "utf8"), { keepBig: true }).items, { parts: L3.parts });
      assert.ok(f3.room.perShelf >= 2, String(f3.room.perShelf));
      // A column the reader is not sure of: the question as data; its choice read again gives the list.
      const items = readTable(fs.readFileSync(WEBSHOP, "utf8"), { keepBig: true }).items, styled = listText(LISTS[0].rows(skusOf(WEBSHOP))).replace(/^Product,Location/, "Style,Location");
      const c = listForm(styled, items, { parts: "aisle=1 bay=2 shelf=3" });
      assert.ok(!c.ok && c.refused.code === "listUnread" && c.columns[0].field === "product" && c.columns[0].choices[0].column === "Style" && !/--/.test(c.refused.words.en), JSON.stringify(c));
      assert.ok(listForm(styled, items, { parts: "aisle=1 bay=2 shelf=3", columns: c.columns[0].choices[0].columns }).ok);
      // Refusals in the page's words: a list of other names, wrong parts.
      const few = listForm(listText(LISTS[0].rows(skusOf(WEBSHOP)).slice(0, 10)), items, { parts: "aisle=1 bay=2 shelf=3" });
      assert.ok(few.refused.code === "listFew" && /fewer than half/.test(few.refused.words.en) && few.refused.words.ko, JSON.stringify(few.refused));
      assert.ok(listForm(styled, items, { parts: "aisle=9" }).refused, "wrong parts refused");
      ok("listForm for the page: the parts question with a choice per part, the room (aisles, bays both ways, shelves, products on a shelf), what to measure, one code as read, a column question, refusals, both languages; its list gives people the same places");
    }
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
  console.log(`test_people_where: ${checks} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
