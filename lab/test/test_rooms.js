"use strict";
// The rooms tool (lab/tools/rooms.js, lab/lib/rooms.js, roomWords.js and .ko.js), about twenty seconds:
// node lab/test/test_rooms.js
// Its numbers against roomCount itself, the first line for each verdict in English and Korean, the two languages' keys,
// refusals and their exit codes, feet said back in feet, the command line and the MCP server giving the same JSON, and the
// order of rows and the products' names changing nothing. Files are made here (a small shop of 26 days) or are the repo's
// own one-day example; nothing large is read.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const rc = require("../lib/roomCount");
const rooms = require("../lib/rooms");
const roomWords = require("../lib/roomWords");
const { call } = require("../lib/tools");
const { readTextInfo } = require("../lib/spec");
const { readTable } = require("../lib/orders");
const KO = require("./rooms_cases.ko");

const CLI = path.join(__dirname, "..", "cli.js"), ONE_DAY = path.join(__dirname, "..", "..", "src", "ask", "examples", "footwear-2023-01-12.csv");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "rooms-test-"));
const HANGUL = /[\uac00-\ud7a3]/;
const cpu0 = process.cpuUsage();

// A small shop: 26 days, about 160 products of which a few sell much more, some orders larger than a tote.
function shop({ days = 26, products = 160, seed = 7 } = {}) {
  let s = seed >>> 0;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32), rows = [];
  let n = 1000;
  for (let d = 0; d < days; d++) {
    const day = new Date(Date.UTC(2026, 0, 5 + d)).toISOString().slice(0, 10), orders = 18 + Math.floor(r() * 14);
    for (let o = 0; o < orders; o++, n++) {
      const lines = 1 + Math.floor(r() * (r() < 0.1 ? 6 : 3));
      for (let l = 0; l < lines; l++) rows.push([`O${n}`, `P${String(1 + Math.floor(products * r() ** 2.2)).padStart(3, "0")}`, 1 + Math.floor(r() * (r() < 0.15 ? 5 : 2)), day]);
    }
  }
  return rows;
}
const csv = (rows) => ["order,sku,qty,date", ...rows.map((x) => x.join(","))].join("\n") + "\n";
const put = (name, rows) => { const f = path.join(home, name); fs.writeFileSync(f, csv(rows)); return f; };
const ROWS = shop(), SHOP = put("shop.csv", ROWS);
const NOW = "aisles=4 length=6 shelves=3";

let failed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const ask = (input, lang = "en") => call("rooms", { file: SHOP, ...input, ...(lang !== "en" && { lang }) }, { baseDir: home });
const cli = (...args) => spawnSync(process.execPath, [CLI, "rooms", ...args], { encoding: "utf8", cwd: home });
assert.equal(rooms.MARGIN, 0.02, "the 2 % margin of the design");
const near = (a, b, eps = 1e-9, what = "") => assert.ok(Math.abs(a - b) <= eps, `${what}${a} is not ${b} (within ${eps})`);

test("the numbers are roomCount's: per day, per map, the verdict by the 2 % margin", async () => {
  const items = readTable(readTextInfo(SHOP, home).text, { keepBig: true }).items, inputs = rc.dayInputs(items);
  const { chosen } = rc.chooseDays(inputs, rooms.DAYS), days = chosen.map((c) => rc.prepareDay(inputs, c.day));
  const now = rooms.readRoom(NOW), avg = (x) => x.reduce((a, b) => a + b, 0) / x.length;
  // Each case: the change, where products stand now, and how one day's walking after the change is counted directly.
  const cases = [
    ["length=4.8", "scattered", (thenRoom, day, seed, a) => rc.countRoom(thenRoom, day, { rule: "scattered", seed }, { slotOf: a.slotOf })],
    ["aisles=5 length=4.8", "beside-packing", (thenRoom, day) => rc.countRoom(thenRoom, day, { rule: "sellers" })],
    ["width=2", "fronts", (thenRoom, day) => rc.countRoom(thenRoom, day, { rule: "fronts" })],
    ["products=closed-up", "scattered", (thenRoom, day, seed, a) => rc.countRoom(now.room, day, { rule: "scattered", seed }, { slotOf: a.slotOf, limit: a.slotOf.size })],
    ["products=fronts", "beside-packing", (thenRoom, day) => rc.countRoom(thenRoom, day, { rule: "fronts" })],
  ];
  for (const [change, rule, after] of cases) {
    const here = rooms.readRoom(`${NOW} products=${rule}`), then = rooms.readRoom(change, here);
    const d = (await ask({ now: `${NOW} products=${rule}`, then: change })).data, r = d.rules[0];
    assert.equal(d.rules.length, 1);
    assert.equal(d.days.length, 20, "20 of the 26 days");
    const seeds = rule === "scattered" ? rooms.SEEDS : [null], pl = (seed) => (rule === "scattered" ? { rule: "scattered", seed } : { rule: rule === "fronts" ? "fronts" : "sellers" });
    const pcts = [], mins = [];
    days.forEach((day, i) => {
      const runs = seeds.map((seed) => { const a = rc.countRoom(here.room, day, pl(seed)); return [a, after(then.room, day, seed, a)]; });
      const a = avg(runs.map(([x]) => x.walking.metres)), b = avg(runs.map(([, y]) => y.walking.metres));
      near(r.perDay[i].pct, (b - a) / a, 1e-12, `${change}, ${day.day}: `);
      assert.equal(r.perDay[i].day, day.day);
      pcts.push((b - a) / a); mins.push((b - a) / rc.WALK_SPEED / 60);
    });
    near(r.pct.mean, avg(pcts), 1e-12); near(r.minutes.mean, avg(mins), 1e-9);
    assert.deepEqual([r.pct.min, r.pct.max], [Math.min(...r.perDay.map((x) => x.pct)), Math.max(...r.perDay.map((x) => x.pct))]);
    const by = r.pct.mean < -rooms.MARGIN ? "less" : r.pct.mean > rooms.MARGIN ? "more" : "same";
    const split = by !== "same" && r.bySeed && r.bySeed.some((x) => Math.sign(x) !== Math.sign(r.pct.mean) || Math.abs(x) <= rooms.MARGIN);
    assert.equal(r.verdict, split ? "unclear" : by, change);
    assert.equal(d.verdict, r.verdict);
  }
});

// Each verdict's first line, by the verdict the data gives (not pinned to a case: when the count changes, a case may change
// its verdict, and another candidate must give it). Every kind must appear among the candidates.
const LINES = {
  same: /^[^:]+: people walk about the same\. Not worth moving (shelves|products) for\.$/,
  less: /^[^:]+: \d+(\.\d)?( to \d+(\.\d)?)? % less walking, (about \d+( to \d+)? minutes?|under a minute|up to \d+ minutes?) a day for everybody together(, and no shelf moves)?\.( The range is over where your products may stand\.)?$/,
  more: /^[^:]+: \d+(\.\d)?( to \d+(\.\d)?)? % more walking, (about \d+( to \d+)? minutes?|under a minute|up to \d+ minutes?) a day more for everybody together\.( Wider aisles are for passing each other, which this count does not see\.)?( The range is over where your products may stand\.)?$/,
  unclear: /^[^:]+: cannot tell\. With products in no order it turns on exactly where each one stands: over three maps of them, from \d+(\.\d)? % (less|more) to \d+(\.\d)? % (less|more)\.$/,
  depends: /^[^:]+: it depends on where your products stand\. [A-Z][^()]*\. Say where they stand to settle it\.$/,
  notWorth: /^[^:]+: not worth moving (shelves|products) for on what this count can see\. [A-Z][^()]*, by where each one happens to stand\.$/,
};
const CANDIDATES = [["scattered", "aisles=5 length=4.8"], ["scattered", "products=closed-up"], ["scattered", "aisles=6 length=3.6"], ["scattered", "length=4.8"], ["scattered", "width=2"],
  ["scattered", "aisles=5"], ["scattered", "shelves=4 length=4.8"], ["beside-packing", "aisles=5 length=4.8"], ["fronts", "length=4.8"], [null, "aisles=5 length=4.8"], [null, "length=4.8"],
  [null, "width=2"], [null, "products=closed-up"], [null, "aisles=6 length=3.6"], [null, "aisles=5"], [null, "width=1.2"]];
test("each verdict's first line, in English and in Korean, with the count's limit next to it", async () => {
  const en = roomWords.words("en"), ko = roomWords.words("ko"), seen = new Set();
  for (const [rule, then] of CANDIDATES) {
    const input = { now: rule ? `${NOW} products=${rule}` : NOW, then }, a = await ask(input), k = await ask(input, "ko"), verdict = a.data.verdict;
    seen.add(verdict);
    assert.match(a.answer, LINES[verdict], `${rule} ${then}: ${verdict}`);
    assert.match(k.answer, KO[verdict], `${rule} ${then}: ${verdict} (ko)`);
    assert.deepEqual(k.data, a.data, "the language changes the words only");
    for (const [r, lang] of [[a, "en"], [k, "ko"]]) {
      // Within what the simulation measured (a change of shelves, every map within 8 %), its result first; then the count's limit.
      const W = lang === "en" ? en : ko, within = a.data.changes.some((c) => c.code !== "products") && a.data.rules.every((x) => (x.bySeed ?? [x.pct.mean]).every((p) => Math.abs(p) <= rooms.SIMULATED));
      assert.equal(a.data.simulated, within);
      assert.deepEqual(r.limit.slice(0, within ? 2 : 1), within ? [W.simulated, W.counted] : [W.counted], "the limit right after the answer");
      assert.ok(!/undefined|NaN|null|\[object|Infinity/.test(r.text), `${verdict} ${lang}: ${r.text}`);
      assert.equal(r.text.split("\n")[0], r.answer);
    }
    assert.ok(!HANGUL.test(a.text), `English with Korean in it: ${a.text}`);
    assert.ok(HANGUL.test(k.answer) && HANGUL.test(k.assumptions.join(" ")));
    if (verdict === "notWorth") assert.ok(a.data.rules.every((r) => (r.bySeed ?? [r.pct.mean]).every((x) => Math.abs(x) <= rooms.SMALL)));
  }
  assert.deepEqual([...seen].sort(), Object.keys(LINES).sort(), "every verdict among the candidates");
});

test("both languages have the same words (nested too), and the rooms files have no Korean outside .ko.js", () => {
  const shape = (o) => Object.keys(o).sort().map((k) => (o[k] && typeof o[k] === "object" && !Array.isArray(o[k]) ? `${k}{${shape(o[k])}}` : Array.isArray(o[k]) ? `${k}[${o[k].length}]` : `${k}:${typeof o[k]}`)).join(",");
  assert.equal(shape(roomWords.words("ko")), shape(roomWords.words("en")));
  for (const f of ["lib/rooms.js", "lib/roomWords.js", "lib/roomCount.js", "tools/rooms.js", "test/test_rooms.js", "test/test_room_count.js", "test/room_count_cases.js"])
    assert.ok(!HANGUL.test(fs.readFileSync(path.join(__dirname, "..", f), "utf8")), `Korean in lab/${f}`);
  // "The shelves fit", never that the warehouse does.
  for (const lang of ["en", "ko"]) assert.ok(!/warehouse fits|your warehouse/i.test(fs.readFileSync(path.join(__dirname, "..", "lib", lang === "en" ? "roomWords.js" : "roomWords.ko.js"), "utf8")));
});

test("refusals: exit 1 when the file or the room cannot answer, 2 for wrong use, with the number missing and the change", () => {
  const holds = cli(SHOP, "--now", "aisles=4 length=3.6 shelves=1");
  assert.equal(holds.status, 1);
  assert.match(holds.stderr, /cannot hold your products: it has places for 144 and the file has 159, 15 missing\. The smallest change that holds them: 2 shelves one above the other \(288 places\)\./);
  const after = cli(SHOP, "--now", NOW, "--then", "shelves=1 length=3.6");
  assert.equal(after.status, 1);
  assert.match(after.stderr, /^Error: The room after the change cannot hold your products: .* (\d+) missing\./);
  const building = cli(SHOP, "--now", `${NOW} building=10x8`);
  assert.equal(building.status, 1);
  assert.match(building.stderr, /The shelves as you gave them do not fit your building: they need 10 m across and 14 m in depth with packing, the building is 10 m x 8 m\. No single change/);
  const shorter = cli(SHOP, "--now", "aisles=4 length=12 shelves=3 building=12x15");
  assert.equal(shorter.status, 1);
  assert.match(shorter.stderr, /The smallest change that fits: aisles of \d+(\.\d)? m \(\d+ places\)\./);
  assert.match(cli(SHOP, "--now", `${NOW} building=12x14`).stdout, /^Your room has places for 720 products and your file has 159: 561 to spare\. .*--then "aisles=5 length=4\.8"/);
  const ko = cli(SHOP, "--now", "aisles=4 length=3.6 shelves=1", "--lang", "ko");
  assert.ok(ko.status === 1 && HANGUL.test(ko.stderr) && /15/.test(ko.stderr));
  for (const [args, said] of [
    [["--now", "aisles=21 length=6 shelves=3"], /aisles=21: the count takes 1 to 20/],
    [["--now", `${NOW} colour=red`], /colour/],
    [["--now", "aisles=4 shelves=3"], /length/],
    [["--then", "aisles=5"], /needs --now as well/],
    [["--now", NOW, "--then", "aisles=4"], /changes nothing/],
    [["--now", NOW, "--then", "aisles=5", "--pass", "maybe"], /--pass maybe/],
    [["--now", "aisles=4 length=6 shelves=3 width=0.5"], /aisles 0\.5 m wide: the count takes 1\.2 m to 2\.4 m/],
  ]) {
    const out = cli(SHOP, ...args);
    assert.equal(out.status, 2, `${args.join(" ")}: ${out.stderr}`);
    assert.match(out.stderr, said);
  }
  // A file of one day: best sellers cannot be told without hindsight (exit 1), products in no order can.
  const one = cli(ONE_DAY, "--now", "aisles=4 length=6 shelves=2", "--then", "products=fronts");
  assert.equal(one.status, 1);
  assert.match(one.stderr, /one day/);
  const scattered = cli(ONE_DAY, "--now", "aisles=4 length=6 shelves=2", "--then", "aisles=5 length=4.8");
  assert.equal(scattered.status, 0, scattered.stderr);
  assert.match(scattered.stdout, /^One aisle more, each 1\.2 m shorter: /);
  assert.match(scattered.stdout, /one day/i);
});

test("the count's days are people's days (orderDay.js): every sample, with and without a cutoff; --start and --cutoff in the tool", async () => {
  const { splitDays } = require("../lib/orderDay");
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const files = walk(path.join(__dirname, "..", "samples")).filter((x) => x.endsWith(".csv"));
  let n = 0;
  for (const file of files) for (const o of [{}, { cutoff: 15 * 60 }, { start: 7 * 60, cutoff: 1440 }]) {
    const text = fs.readFileSync(file, "utf8"), d = splitDays(text, o);
    if (!d.ok || !d.hasTime) continue;
    const inputs = rc.dayInputs(readTable(text, { keepBig: true }).items, o);
    assert.deepEqual(inputs.days.filter((x) => x.day !== null).map((x) => [x.day, x.orders, x.units]), d.days.map((x) => [x.day, x.orders, x.units]), `${path.basename(file)} ${JSON.stringify(o)}`);
    n++;
  }
  assert.ok(n >= 6, `${n} cases`);
  // webshop.csv: round the clock, so cut at 08:00, as people answers it (78 orders on 3 November, not the 55 of midnight to midnight).
  const web = path.join(__dirname, "..", "samples", "people", "webshop.csv");
  const r = await call("rooms", { file: web, now: "aisles=4 length=6 shelves=2", then: "aisles=5 length=4.8" }, { baseDir: home });
  assert.equal(r.data.days.find((x) => x.day === "2026-11-03").orders, 78);
  assert.ok(r.data.workday.roundTheClock && r.data.workday.assumed.start && r.limit.some((l) => /round the clock/.test(l)));
  assert.deepEqual(r.also.map((x) => x.option), ["where", "list", "pass", "carry", "start", "cutoff"]);
  const midnight = await call("rooms", { file: web, now: "aisles=4 length=6 shelves=2", then: "aisles=5 length=4.8", start: "00:00", cutoff: "24:00" }, { baseDir: home });
  assert.equal(midnight.data.days.find((x) => x.day === "2026-11-03").orders, 55);
  // One calendar day of it, the room alone: the orders after the cutoff stand for last evening's, counted on that day.
  const lines = fs.readFileSync(web, "utf8").split(/\r?\n/), oneDay = path.join(home, "webshop-one-day.csv");
  fs.writeFileSync(oneDay, [lines[0], ...lines.slice(1).filter((l) => l.includes("2026-11-03"))].join("\n") + "\n");
  const alone = await call("rooms", { file: oneDay, now: "aisles=4 length=6 shelves=2" }, { baseDir: home });
  assert.match(alone.limit.join(" "), /(\d+) of the (\d+) orders were placed after the cutoff at 08:00 \(assumed\)/);
  const [, late, all] = /(\d+) of the (\d+) orders/.exec(alone.limit.join(" "));
  assert.ok(+late > 0 && +all > +late, `${late} of ${all}`);
  const bad = cli(web, "--now", NOW, "--then", "aisles=5", "--cutoff", "25:00");
  assert.equal(bad.status, 2, bad.stderr);
  assert.match(bad.stderr, /--cutoff 25:00: give a clock time/);
});

test("no room given: what to measure and what the file says, nothing guessed", async () => {
  for (const lang of ["en", "ko"]) {
    const r = await ask({}, lang);
    assert.equal(r.data.need.products, 159);
    assert.ok(r.text.includes("159"));
    assert.ok(r.data.need.places >= 159 && !r.data.rules);
    assert.ok(r.limit.some((l) => l.includes("+--")), "a drawing");
    for (const k of ["aisles", "length", "width", "shelves", "per-shelf"]) assert.ok(r.text.includes(k), `${lang}: ${k}`);
  }
});

test("feet: typed in feet, said back in feet, counted as the same room in metres", async () => {
  const ft = await ask({ now: "aisles=4 length=20ft shelves=3 products=beside-packing", then: "length=16ft" });
  const m = await ask({ now: "aisles=4 length=6 shelves=3 products=beside-packing", then: "length=4.8" });
  assert.equal(ft.data.unit, "ft");
  assert.deepEqual(ft.data.rules, m.data.rules, "20 ft and 16 ft are 5 and 4 bays of 1.2 m, as 6 m and 4.8 m");
  assert.match(ft.answer, /^Aisles 3\.9 ft shorter: /);
  assert.ok(ft.assumptions.some((a) => /An aisle of 20 ft is counted as 5 shelf bays/.test(a)));
  assert.ok(!/\d m\b/.test(ft.answer), ft.answer);
  const object = await call("rooms", { file: SHOP, now: { aisles: 4, length: "20 ft", shelves: 3, products: "beside-packing" }, then: { length: "16ft" } }, { baseDir: home });
  assert.deepEqual(object.data, ft.data, "the same room as an object");
  const pass = await ask({ now: `${NOW} products=scattered`, then: "aisles=5 length=4.8", pass: "no" });
  assert.ok(pass.limit.some((l) => /busiest aisle alone is in use about \d+ minutes a day now and \d+ after the change, at 15\.1 s a visit\./.test(l)));
  // pace=: the visitor's lines an hour as seconds a visit (lab/lib/pace.js), the same people after the change; the walking does not move.
  const slow = await ask({ now: `${NOW} products=scattered pace=40`, then: "aisles=5 length=4.8", pass: "no" });
  const at = (r) => Number(/at (\d+\.\d) s a visit/.exec(r.limit.find((l) => /busiest aisle/.test(l)))[1]);
  assert.ok(at(slow) > 15.1 && slow.limit.some((l) => /s a visit \(your 40 lines an hour\)/.test(l)), slow.limit.join("\n"));
  assert.deepEqual(slow.data.rules.map((r) => r.pct), pass.data.rules.map((r) => r.pct), "pace= moves no walking");
  assert.ok(slow.data.rules[0].busiest.now.mean > pass.data.rules[0].busiest.now.mean, "slower people: the busiest aisle in use longer");
  await assert.rejects(ask({ now: `${NOW} pace=900`, then: "aisles=5" }), /900 order lines an hour cannot be picked in this room/);
  await assert.rejects(ask({ now: NOW, then: "aisles=5 pace=60" }), /How fast people pick is the same before and after/);
});

test("the command line --json and the MCP server give the same JSON", async () => {
  const args = { file: SHOP, now: `${NOW} products=scattered`, then: "aisles=5 length=4.8", pass: "no" };
  const json = cli(SHOP, "--now", args.now, "--then", args.then, "--pass", "no", "--json");
  assert.equal(json.status, 0, json.stderr);
  const fromCli = JSON.parse(json.stdout);
  delete fromCli.versions;
  const child = spawn(process.execPath, [CLI, "mcp"], { cwd: home, stdio: ["pipe", "pipe", "ignore"] }), got = [], waiting = [];
  require("node:readline").createInterface({ input: child.stdout }).on("line", (l) => { got.push(JSON.parse(l)); waiting.splice(0).forEach((f) => f()); });
  const until = async (f) => { for (;;) { const m = got.find(f); if (m) return m; await new Promise((r) => waiting.push(r)); } };
  const K = "io.modelcontextprotocol/", _meta = { [K + "protocolVersion"]: "2026-07-28", [K + "clientCapabilities"]: {} };
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "rooms", arguments: args, _meta } }) + "\n");
  const res = (await until((m) => m.id === 1)).result;
  child.stdin.end(); child.kill();
  assert.equal(res.isError, false);
  assert.deepEqual(JSON.parse(res.content[0].text), fromCli);
  const list = cli(SHOP, "--now", args.now, "--then", args.then, "--pass", "no");
  assert.equal(list.stdout, fromCli.text, "the words are the JSON's text");
});

test("the order of rows and the products' names change nothing", async () => {
  const input = (file) => ({ file, now: NOW, then: "aisles=5 length=4.8" });
  const base = (await ask(input(SHOP))).data;
  // Rows shuffled (an order's rows stay one order wherever they are).
  let s = 99;
  const r = () => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32), shuffled = ROWS.slice();
  for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
  assert.deepEqual((await ask(input(put("shuffled.csv", shuffled)))).data, base);
  // Names changed in the same order of the alphabet: nothing moves at all.
  assert.deepEqual((await ask(input(put("renamed.csv", ROWS.map(([o, p, q, d]) => [o, "shoe-" + p.toLowerCase(), q, d]))))).data, base);
  // Names changed in another order: products that sold exactly alike are ranked by name, and scattered maps are dealt by
  // name, so the numbers may move a little; the verdict of each rule must not.
  const other = (await ask(input(put("other.csv", ROWS.map(([o, p, q, d]) => [o, "Z" + String(999 - Number(p.slice(1))), q, d]))))).data;
  assert.deepEqual(other.rules.map((x) => x.verdict), base.rules.map((x) => x.verdict));
  for (const [k, x] of other.rules.entries()) assert.ok(Math.abs(x.pct.mean - base.rules[k].pct.mean) < 0.01, `${x.rule}: ${x.pct.mean} against ${base.rules[k].pct.mean}`);
});

// The shop's own list (--where): written here from one of the block's own placements, with invented codes. Aisles "G07",
// "G09", ... (named, not 1 to n, and put in number order), bays numbered from packing with odd and even facing each other,
// shelves A, B, C from the floor up.
function listOf(room, seed, { drop = 0, aisleNames = null, bayOf = null, file = SHOP } = {}) {
  const items = readTable(readTextInfo(file, home).text, { keepBig: true }).items, inputs = rc.dayInputs(items);
  const day = rc.prepareDay(inputs, rc.chooseDays(inputs, rooms.DAYS).chosen[0].day), a = rc.countRoom(room, day, { rule: "scattered", seed });
  const locs = rc.placesOf(a.room, a.geometry).locs, own = {}, rows = [];
  for (const [p, k] of a.slotOf) own[p] = locs[Math.floor(k / a.room.productsPerShelf)].id;
  const names = aisleNames ?? Array.from({ length: a.room.aisles }, (_, i) => `G${String(7 + 2 * i).padStart(2, "0")}`);
  for (const [p, id] of Object.entries(own).slice(drop)) {
    const [ai, side, b, l] = id.split("-"), q = a.room.bays + 1 - Number(b), n = side === "N" ? 2 * q - 1 : 2 * q;
    rows.push(`${p},${names[Number(ai) - 1]}-${String(bayOf ? bayOf(n) : n).padStart(2, "0")}-${"ABCDEF"[Number(l) - 1]}`);
  }
  return { own, text: ["Artikel,Lagerplatz", ...rows].join("\n") + "\n", inputs };
}
const PARTS = "aisle=2 bay=3 shelf=4"; // "G07-03-B" is read in four parts: "G", "07", "03", "B"

test("--where: a list made from the block's own placement gives back exactly the count of that placement", async () => {
  const here = rooms.readRoom(NOW), { own, text: t, inputs } = listOf(here.room, 2);
  const { whereOf, placeList } = require("../lib/roomWhere"), { readLocations } = require("../lib/locations");
  const w = whereOf(readLocations(t, { places: { aisle: 1, bay: 2, level: 3 } }), readTable(readTextInfo(SHOP, home).text, { keepBig: true }).items);
  assert.ok(w.ok, JSON.stringify(w.refused));
  assert.deepEqual(w.room, { aisles: 4, bays: { along: 10, parity: 5 }, shelves: 3, aisleNames: ["07", "09", "11", "13"] });
  const p = placeList(w, here.room, rooms.WAYS[0]);
  assert.deepEqual(p.list, own, "every product on the shelf it was written from");
  fs.writeFileSync(path.join(home, "stock.csv"), t);
  const d = (await ask({ where: "stock.csv", parts: PARTS, now: "length=6", then: "aisles=5 length=4.8" })).data;
  assert.deepEqual(d.rules.map((r) => r.rule), ["given"], "one rule instead of three");
  assert.deepEqual([d.now.form.aisles, d.now.form.shelves], [4, 3], "aisles and shelves from the list");
  const { chosen } = rc.chooseDays(inputs, rooms.DAYS);
  chosen.forEach((c, i) => near(d.rules[0].perDay[i].nowM, rc.countRoom(here.room, rc.prepareDay(inputs, c.day), { rule: "given", list: own }).walking.metres, 1e-9, `${c.day}: `));
  chosen.forEach((c, i) => near(d.rules[0].perDay[i].nowM, rc.countRoom(here.room, rc.prepareDay(inputs, c.day), { rule: "scattered", seed: 2 }).walking.metres, 1e-9, `${c.day}, the placement itself: `));
  assert.deepEqual([d.where.placed, d.where.unplaced, d.where.moved, d.where.notFollowing], [159, 0, 0, 0]);
  const said = await ask({ where: "stock.csv", parts: PARTS, now: "bay=1.2", then: "aisles=5 length=4.8" });
  assert.match(said.answer, /^One aisle more, each 1\.2 m shorter, with your products where they stand today: /);
  near(said.data.rules[0].perDay[0].nowM, d.rules[0].perDay[0].nowM, 1e-9, "bay=1.2 is the same aisle of 5 bays: ");
  assert.ok(said.assumptions.some((x) => /5 bays of 1\.2 m: 6 m/.test(x)));
  // A file whose products are "base|size" (the bundled example): a list by size is matched on the whole key.
  const ex = listOf(rooms.readRoom("aisles=6 length=7.2 shelves=2").room, 2, { file: ONE_DAY });
  fs.writeFileSync(path.join(home, "sizes.csv"), ex.text);
  const bySize = (await call("rooms", { file: ONE_DAY, where: "sizes.csv", parts: PARTS, now: "length=7.2", then: "products=closed-up" }, { baseDir: home }));
  assert.equal(bySize.data.where.unplaced, 0, JSON.stringify(bySize.data.where));
  assert.match(bySize.answer, /^Products closed up towards packing, from where your products stand today: /);
  const ko = await ask({ where: "stock.csv", parts: PARTS, now: "length=6", then: "aisles=5 length=4.8" }, "ko");
  assert.ok(HANGUL.test(ko.answer) && KO.given.test(ko.answer), ko.answer);
});

test("--where: the parts of a code asked in words, the room from the list, products without a place said with numbers", async () => {
  const here = rooms.readRoom(NOW), { text: t } = listOf(here.room, 2, { drop: 10 });
  fs.writeFileSync(path.join(home, "stock10.csv"), t + "P001,DOCK\n");
  const q = await ask({ where: "stock10.csv" });
  assert.match(q.answer, /^Your list's places look like "G\d\d-\d\d-[A-C]"\. Which part is the aisle/);
  assert.match(q.limit[0], /--parts "aisle=2 bay=3 shelf=4"/, "the reader's own guess");
  const r = await ask({ where: "stock10.csv", parts: PARTS });
  assert.match(r.answer, /^Your list has 4 aisles with up to 10 bays and 3 shelves\. Measure two things: how long a bay is and how wide an aisle/);
  const d = await ask({ where: "stock10.csv", parts: PARTS, now: "length=6", then: "aisles=5 length=4.8" });
  assert.equal(d.data.where.unplaced, d.data.where.placed + d.data.where.unplaced - d.data.where.placed);
  assert.ok(d.data.where.unplaced >= 10 && d.data.where.notFollowing === 1, JSON.stringify(d.data.where));
  assert.ok(d.limit.some((x) => new RegExp(`gives a place to ${d.data.where.placed} of the 159 products ordered; the other ${d.data.where.unplaced} have none`).test(x)), d.limit.join("\n"));
  assert.ok(d.limit.some((x) => /1 code does not look like the others \("DOCK"\)/.test(x)));
  const told = await ask({ where: "stock10.csv", parts: PARTS, now: "length=6", then: "aisles=5 length=4.8", numbering: "bay1=back sides=along" });
  assert.equal(told.data.where.given, true);
  assert.ok(told.limit.some((x) => /^Your bays as you said: bay 1 at the back, each side numbered on its own\./.test(x)));
});

test("--where refusals in words: more than 20 aisles, a cross aisle, few products found, wrong --parts or --numbering", () => {
  const here = rooms.readRoom(NOW);
  const put2 = (name, t) => { fs.writeFileSync(path.join(home, name), t); return name; };
  const many = listOf(here.room, 2).text.split("\n").map((l, i) => (i > 0 && l ? l.replace(/,G\d\d-/, `,G${String(10 + (i % 21)).padStart(2, "0")}-`) : l)).join("\n");
  const a = cli(SHOP, "--where", put2("many.csv", many), "--parts", PARTS, "--now", "length=6");
  assert.equal(a.status, 1, a.stderr); assert.match(a.stderr, /Your list has 21 aisles; the count takes one block of 1 to 20 aisles/);
  const cross = listOf(rooms.readRoom("aisles=4 length=12 shelves=3").room, 2, { bayOf: (n) => (n > 8 ? n + 4 : n) }).text;
  const b = cli(SHOP, "--where", put2("cross.csv", cross), "--parts", PARTS, "--now", "length=12");
  assert.equal(b.status, 1, b.stderr); assert.match(b.stderr, /skip 9 to 12 in every aisle.*cross aisle in the middle/);
  const few = listOf(here.room, 2).text.replace(/^P/gm, "X");
  const c = cli(SHOP, "--where", put2("few.csv", few), "--parts", PARTS, "--now", "length=6");
  assert.equal(c.status, 1, c.stderr); assert.match(c.stderr, /a place for 0 of the 159 products ordered \(fewer than half\)/);
  for (const [args, said] of [[["--where", "stock.csv", "--parts", "aisle=0"], /--parts aisle=0/], [["--where", "stock.csv", "--parts", PARTS, "--now", "length=6", "--numbering", "bay1=front"], /--numbering bay1=front/],
    [["--parts", PARTS, "--now", NOW], /--parts is about your list/], [["--now", "aisles=4 bay=1.2 shelves=3"], /bay= is the length of one bay/]]) {
    const out = cli(SHOP, ...args);
    assert.equal(out.status, 2, `${args.join(" ")}: ${out.stderr}`); assert.match(out.stderr, said);
  }
});

test("--where: when the answer turns on how the bays are numbered it is asked, and --numbering settles it to that way's count", async () => {
  // All products in bays 1 to 4 of 10 (one far away marks the length): which end is bay 1 decides whether they are near packing.
  const rows = ["Artikel,Lagerplatz"];
  for (let i = 1; i <= 160; i++) rows.push(`P${String(i).padStart(3, "0")},G${["07", "09", "11", "13"][i % 4]}-${String(1 + (Math.floor(i / 4) % 4)).padStart(2, "0")}-${"ABC"[Math.floor(i / 16) % 3]}`);
  fs.writeFileSync(path.join(home, "near.csv"), [...rows, "P160,G13-10-A"].join("\n") + "\n");
  const cross = cli(SHOP, "--where", "near.csv", "--parts", PARTS, "--now", "length=6", "--then", "length=4.8");
  assert.equal(cross.status, 1, cross.stderr); assert.match(cross.stderr, /skip 5 to 9 in every aisle.*--numbering gaps=empty/);
  const base = { where: "near.csv", parts: PARTS, now: "length=6", then: "length=4.8" }, a = await ask({ ...base, numbering: "gaps=empty" });
  assert.equal(a.data.verdict, "numbering", JSON.stringify(a.data.where.ways));
  assert.match(a.answer, /^Aisles 1\.2 m shorter, with your products where they stand today: it turns on how the bays of your list are numbered\. Bay 1 at packing: [^;]+; bay 1 at the back: [^;]+\. Say which to settle it\.$/);
  assert.ok(a.also.some((x) => x.option === "numbering" && x.example === "--numbering bay1=back"), JSON.stringify(a.also));
  const back = a.data.where.ways.find((v) => v.bay1 === "back" && v.sides === "odd-even" && !v.several);
  const b = await ask({ ...base, numbering: "bay1=back gaps=empty" });
  assert.notEqual(b.data.verdict, "numbering");
  assert.equal(b.data.where.given, true);
  near(b.data.rules[0].pct.mean, back.pct, 1e-12, "settled: the way's own count ");
  assert.ok(HANGUL.test((await ask({ ...base, numbering: "gaps=empty" }, "ko")).answer));
});

test("what people carry: carry= in --now and the page's toteUnits count trips with it, give it back, and --then may not change it", async () => {
  const items = readTable(readTextInfo(SHOP, home).text, { keepBig: true }).items, inputs = rc.dayInputs(items), { chosen } = rc.chooseDays(inputs, rooms.DAYS);
  const here = rooms.readRoom(`${NOW} products=fronts`), then = rooms.readRoom("aisles=5 length=4.8", here);
  const plain = rooms.compare(inputs, here, then);
  assert.deepEqual([plain.toteUnits, plain.toteGiven], [rc.TOTE_UNITS, false]);
  const d = rooms.compare(inputs, here, then, { toteUnits: 24 });
  assert.deepEqual([d.toteUnits, d.toteGiven], [24, true]);
  chosen.forEach((c, i) => {
    const day = rc.prepareDay(inputs, c.day, { toteUnits: 24 });
    assert.equal(d.days[i].trips, day.trips.length);
    near(d.rules[0].perDay[i].nowM, rc.countRoom(here.room, day, { rule: "fronts" }).walking.metres, 1e-9, `${c.day}: `);
  });
  assert.ok(d.days.reduce((a, x) => a + x.trips, 0) < plain.days.reduce((a, x) => a + x.trips, 0), "fewer trips with more on each");
  const typed = (await ask({ now: `${NOW} products=fronts carry=24`, then: "aisles=5 length=4.8" })).data;
  assert.deepEqual(typed.rules, d.rules, "carry= in --now is the page's toteUnits");
  const said = await ask({ now: `${NOW} products=fronts carry=24`, then: "aisles=5 length=4.8" });
  assert.ok(said.assumptions.some((x) => /^People carry 24 shoe boxes on a trip, as you said,/.test(x)) && !said.also.some((x) => x.option === "carry"));
  const changed = cli(SHOP, "--now", `${NOW} carry=24`, "--then", "carry=8");
  assert.equal(changed.status, 2, changed.stderr); assert.match(changed.stderr, /What people carry is the same before and after \(24 shoe boxes now, 8 after\)/);
  assert.equal(cli(SHOP, "--now", `${NOW} carry=24`, "--then", "carry=24 aisles=5").status, 0, "the same carry said again is no change");
});

test("the page's form: no sentence names an option of the command line (--now, then=, products= ...), in both languages", async () => {
  const OPTION = /--[a-z]|\b[a-z][a-zA-Z-]*=|products=/;
  const look = (r, what) => { for (const x of [r.answer, ...r.limit, ...r.assumptions, ...(r.table ? [...r.table.rows.flat(), r.table.note] : [])]) assert.ok(!OPTION.test(String(x)), `${what}: ${x}`); };
  fs.writeFileSync(path.join(home, "stock.csv"), listOf(rooms.readRoom(NOW).room, 2).text);
  const cases = [...CANDIDATES.map(([rule, then]) => ({ now: rule ? `${NOW} products=${rule}` : NOW, then })), { now: NOW }, {},
    { where: "stock.csv" }, { where: "stock.csv", parts: PARTS }, { where: "stock.csv", parts: PARTS, now: "length=6", then: "aisles=5 length=4.8" },
    { where: "near.csv", parts: PARTS, now: "length=6", then: "length=4.8", numbering: "gaps=empty" }, { file: ONE_DAY, now: "aisles=4 length=6 shelves=2", then: "aisles=5 length=4.8" }];
  for (const input of cases) for (const lang of ["en", "ko"]) {
    const d = (await ask(input)).data;
    look(roomWords.render(d, { page: true }, lang), `${JSON.stringify(input)} ${lang}`);
  }
  // Every refusal, with values for every sentence.
  const v = { key: "aisles", value: "3", lo: 4, hi: 12, token: "colour", missing: ["length", "--now"], m: 3, unit: "m", n: 2, from: 5, to: 9, max: 10, list: 5, room: 4, errors: ["the list has no place column"], placed: 1, ordered: 5, rule: "fronts" };
  for (const lang of ["en", "ko"]) for (const code of Object.keys(roomWords.words(lang).error)) {
    const said = roomWords.errorWords({ code, values: v }, lang, { page: true });
    assert.ok(said && !OPTION.test(said), `${code} ${lang}: ${said}`);
  }
  // The command line keeps its own words.
  assert.match(roomWords.errorWords({ code: "bestNeedsDays", values: {} }, "en"), /products=scattered/);
});

test("closing up holds every product kept: as many as places saves nothing, the saving falls as --products rises, walking now stays", async () => {
  const items = readTable(readTextInfo(SHOP, home).text, { keepBig: true }).items, inputs = rc.dayInputs(items);
  const day = rc.prepareDay(inputs, rc.chooseDays(inputs, rooms.DAYS).chosen[0].day), room = rooms.readRoom(NOW).room;
  const S = 720, P = 159;
  for (const pl of [{ rule: "scattered", seed: 1 }, { rule: "scattered", seed: 3 }]) {
    const a = rc.countRoom(room, day, pl);
    assert.equal(a.fit.places, S);
    // The file's products only: the same places as before kept products were counted (the first P along the walk, in order).
    near(rc.countRoom(room, day, pl, rc.closeUpOf(a)).walking.metres, rc.countRoom(room, day, pl, { slotOf: a.slotOf, limit: P }).walking.metres, 1e-9, "no products kept beyond the file: ");
    // As many kept as places: every product stays where it stands.
    const full = rc.countRoom({ ...room, productsKept: S }, day, pl);
    near(full.walking.metres, a.walking.metres, 1e-9, "walking now with every place filled: ");
    near(rc.countRoom({ ...room, productsKept: S }, day, pl, rc.closeUpOf(full)).walking.metres, a.walking.metres, 1e-9, "closed up with every place kept: ");
  }
  // Through the tool: the line's saving falls as the number kept rises, and walking now does not move under any rule (products
  // nobody ordered stand on the places the ordered ones leave free: in no order they are as scattered, by best sellers behind them).
  const saving = [], nowMin = {};
  for (const n of [null, 300, 500, 700]) {
    const d = (await ask({ now: NOW, then: "aisles=5 length=4.8", ...(n && { products: n }) })).data;
    saving.push(-d.rules.find((r) => r.rule === "scattered").closeUp.mean);
    for (const r of d.rules) (nowMin[r.rule] ??= []).push(r.nowMinutes.mean);
  }
  for (let i = 1; i < saving.length; i++) assert.ok(saving[i] < saving[i - 1], `the saving falls: ${saving.map((x) => (100 * x).toFixed(1)).join(", ")}`);
  assert.ok(saving.at(-1) < 0.02, "20 places left of 720: almost nothing to close up");
  for (const [r, xs] of Object.entries(nowMin)) for (const x of xs) near(x, xs[0], 1e-9, `${r}, walking now: `);
  const full = await ask({ now: NOW, then: "aisles=5 length=4.8", products: S });
  assert.ok(!full.limit.some((x) => /^Without moving a shelf/.test(x)), "no place to spare: no line");
  // The line says how many were closed up, and when the number kept was not given, that it is the file's only.
  const guess = await ask({ now: NOW, then: "aisles=5 length=4.8" }), told = await ask({ now: NOW, then: "aisles=5 length=4.8", products: 500 });
  assert.ok(guess.limit.some((x) => /closing up all 159 products on the 159 places nearest packing .*; that is your file's products only: .*--products/.test(x)), guess.limit.join("\n"));
  assert.ok(told.limit.some((x) => /closing up all 500 products on the 500 places nearest packing .* less( \(.*\))?\.$/.test(x)), told.limit.join("\n"));
  // --then products=closed-up is the same closing up.
  const thenUp = (n) => ask({ now: `${NOW} products=scattered`, then: "products=closed-up", ...(n && { products: n }) }).then((r) => -r.data.rules[0].pct.mean);
  const [t0, t5] = [await thenUp(null), await thenUp(500)];
  assert.ok(t5 < t0, `products=closed-up with 500 kept saves less: ${t0} ${t5}`);
});

test("the packing table at an end: packing=left|right, the table moved alone keeps the products on their shelves, refusals", async () => {
  const web = path.join(__dirname, "..", "samples", "people", "webshop.csv"), now = "aisles=6 length=7.2 shelves=4";
  assert.equal(rooms.readRoom(now + " packing=left").room.packing, "left");
  assert.equal(rooms.readRoom(now + " table=Right").room.packing, "right");
  assert.equal(rooms.readRoom(now + " packing=middle").room.packing, undefined, "the middle is the room as before");
  assert.deepEqual(rooms.readRoom({ aisles: 6, length: 7.2, shelves: 4, packing: "left" }).room, rooms.readRoom(now + " packing=left").room, "the object form");
  const moved = await call("rooms", { file: web, now, then: "packing=left" }, { baseDir: home });
  assert.match(moved.answer, /^The packing table at the left end of the front wall instead of in the middle, the products staying on their shelves: /);
  assert.ok(moved.assumptions.some((s) => /packing in front of it, at the left end, level with aisle 1\./.test(s)), moved.assumptions.join("\n"));
  assert.ok(moved.assumptions.some((s) => /each product keeping its shelf when the table moves/.test(s)));
  // Kept by place id: the count of the moved room with the same shelves, by hand.
  const day = rc.prepareDay(rc.dayInputs(readTable(fs.readFileSync(web, "utf8"), { keepBig: true }).items, { start: 480, cutoff: 480 }), moved.data.days[0].day);
  const a = rc.countRoom(rooms.readRoom(now).room, day, { rule: "scattered", seed: 1 }), pl = rc.placesOf(a.room, a.geometry), list = {};
  for (const [p, s] of a.slotOf) list[p] = pl.locs[Math.floor(s / a.room.productsPerShelf)].id;
  const b = rc.countRoom(rooms.readRoom(now + " packing=left").room, day, { rule: "given", list }), c = rc.compareRooms(rooms.readRoom(now).room, rooms.readRoom(now + " packing=left").room, day, { rule: "scattered", seed: 1 });
  assert.equal(c.changed.walking.metres, b.walking.metres, "the table moved, the products on their shelves");
  assert.ok(b.walking.metres > a.walking.metres, "further from packing with the products where they were");
  const placed = await call("rooms", { file: web, now, then: "packing=left products=beside-packing" }, { baseDir: home });
  assert.match(placed.answer, /^The packing table at the left end of the front wall instead of in the middle, best sellers moved into the aisles beside packing: /);
  await assert.rejects(call("rooms", { file: web, now, then: "packing=left aisles=7" }, { baseDir: home }), /Move the packing table in one --then and change the shelves in another/);
  await assert.rejects(call("rooms", { file: web, now: now + " packing=side" }, { baseDir: home }), /packing=side: the packing table stands on the front wall at the left end, in the middle or at the right end.*take the nearer end of the front wall/);
  // More than half of the trips into one aisle: said.
  assert.ok(moved.limit.some((s) => /^Aisle \d+ is entered on \d+ % of the trips\. People pass each other freely here/.test(s)), moved.limit.join("\n"));
  const ko = await call("rooms", { file: web, now, then: "packing=right", lang: "ko" }, { baseDir: home });
  const kw = require("../lib/roomWords").words("ko");
  assert.ok(ko.answer.startsWith(kw.change.packing(kw, { from: "middle", to: "right", kept: true })), ko.answer);
});

test("a room of one aisle, one shelf and one product on it: every sentence in the singular", async () => {
  // A file of one product over three days (best sellers can be told), in a room of 1 aisle of 2 bays, 1 shelf, 1 product a shelf (4 places).
  const one = path.join(home, "one-product.csv"), rows = ["Name,Created at,Lineitem quantity,Lineitem sku"];
  for (let d = 2; d <= 4; d++) for (let k = 0; k < 3; k++) rows.push(`#${d}${k},2026-11-0${d} 1${k}:00:00,1,ONLY-1`);
  fs.writeFileSync(one, rows.join("\n") + "\n");
  const NOW1 = "aisles=1 length=2.4 shelves=1 per-shelf=1", wrong = /\b1 (aisles|shelves|bays|products|places|different products)\b|\bone (aisles|shelves|bays|products|places)\b/;
  const said = [];
  const read = (r) => said.push(r.answer, ...r.limit, ...r.assumptions, ...(r.table ? [r.table.note, ...r.table.rows.flat()] : []));
  read(await call("rooms", { file: one, now: NOW1 }, { baseDir: home }));
  for (const then of ["length=3.6", "per-shelf=2", "packing=left", "aisles=2", "products=scattered"]) read(await call("rooms", { file: one, now: NOW1, then }, { baseDir: home }));
  // The list's sentences and the changes, with ones.
  const w = require("../lib/roomWords").words("en");
  said.push(w.listRoom(w, { aisles: 1, bays: { along: 1, parity: 1 }, shelves: 1 }), w.listRoomSides(w, { bays: { parity: 1 } }), w.error.listAisles(w, { list: 1, room: 2 }),
    w.error.listFew(w, { placed: 0, ordered: 1 }), w.listPlaced(w, { placed: 1, unplaced: 0 }), w.keptFewer(w, 1, 1), w.change.perShelf(w, { to: 1, from: 2 }),
    w.fix(w, { key: "aisles", to: 1, places: 4 }, "m"), w.note.bayLength ? w.note.bayLength(w, { bays: 1, bay: 1.2, m: 1.2 }, "m") : "");
  for (const s of said) assert.ok(typeof s === "string" && !wrong.test(s), s);
  assert.ok(said.some((s) => /^The room: one aisle of 2\.4 m, 1\.5 m clear between the shelves, 1 shelf with one product on each shelf of 1\.2 m/.test(s)), said.join("\n"));
});

(async () => {
  for (const [name, fn] of tests) {
    const t = Date.now();
    try { await fn(); console.log(`ok   ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`); }
    catch (e) { failed++; console.log(`FAIL ${name}\n     ${String(e.stack).split("\n").slice(0, 6).join("\n     ")}`); }
  }
  const u = process.cpuUsage(cpu0), sec = (u.user + u.system) / 1e6;
  console.log(`     ${sec.toFixed(1)} s CPU in this process (the command lines it starts are a few seconds more)`);
  if (sec > 60) { failed++; console.log("FAIL the rooms tests took more than a minute of CPU"); }
  fs.rmSync(home, { recursive: true, force: true });
  console.log(failed ? `test_rooms: ${failed} failed` : "test_rooms: all passed");
  process.exit(failed ? 1 : 0);
})();
