"use strict";
// End to end checks of the lab, about three minutes: node lab/test/test_lab.js [part of a test name | 1/4]
// 1/4 to 4/4 together are the whole suite, side by side (each has its own folder);
// LAB_TEST_JOBS=1 then keeps each part at one or two simulator processes (4 otherwise).
// They check properties (repeats exactly, starts from the same state, hides true stock), never KPI values, so an
// intended engine change does not break them.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "warehouse-lab-"));
process.env.WAREHOUSE_LAB_OUT = path.join(home, "out");
const { call } = require("../lib/tools");
const { WmsSession } = require("../lib/wms");
const { patch } = require("../lib/experiment");
const lab = path.join(__dirname, ".."), CLI = path.join(lab, "cli.js"), ORDERS = path.join(lab, "samples/orders.csv");
const ctx = { baseDir: home, jobs: Number(process.env.LAB_TEST_JOBS) || 4 }, use = (name, input) => call(name, input, ctx), file = (name, text) => { fs.writeFileSync(path.join(home, name), text); return name; };
const refuses = (promise, pattern) => assert.rejects(promise, pattern), trialOf = async (id) => use("history", { trial: id });
const SHORT = { hours: 0.5, pickers: 3, strategy: "RANDOM" };
const tests = [], test = (name, run) => tests.push([name, run]);

test("orders: a good file is read, a bad one is refused by line", async () => {
  const good = await use("check_orders", { orders: { file: ORDERS } });
  assert.equal(good.ok, true);
  assert.ok(good.assumptions.length);
  const bad = await use("check_orders", { orders: { file: file("bad.csv", "\uFEFF주문번호;상품코드;수량\nO1;8N10W9|9;2\nO2;8N10W9|9;x\nO3;NOPE;1\n") } });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => e.startsWith("line 3")) && bad.errors.some((e) => e.includes("NOPE")));
  await refuses(use("run", { trial: { orders: { file: "bad.csv" } }, seeds: [1] }), /line 3/);
  const mapped = await use("check_orders", { orders: { file: file("own.csv", "order,sku,qty\nO1,AAA,2\nO2,BBB,1\n"), skuMapping: "by-demand" } });
  assert.deepEqual([mapped.ok, Object.keys(mapped.mapping)], [true, ["AAA", "BBB"]]);
});

test("orders: shop exports are read as they come, and what is wrong is said instead of a crash", async () => {
  const check = (name, text, extra = { skuMapping: "by-demand" }) => use("check_orders", { orders: { file: file(name, text), ...extra } });
  const none = await check("no_order.csv", "customer,sku\nKim,AAA\n", {});
  assert.deepEqual([none.ok, none.waves, /no order column/.test(none.errors[0])], [false, [], true]);
  const foreign = await check("foreign.csv", "order,sku\nO1,TEA-1\n", {});
  assert.deepEqual([foreign.ok, /by-demand/.test(foreign.errors[0])], [false, true]);

  // Header rows follow the shops' documentation or sample files (docs/data/public-datasets.md says which were seen in a real export; the Coupang, Smart Store,
  // Cafe24 and WooCommerce-plugin ones are partial or rebuilt from guides); the data rows are invented.
  // Shopify: the order number is "Name", and times carry a zone. On the second row of an order a real sample (Zenodo 24670807) repeats
  // the order number and "Created at" and blanks the rest; Shopify's help page and one sample file leave "Created at" blank too.
  const SHOPIFY = "Name,Email,Financial Status,Paid at,Fulfillment Status,Fulfilled at,Accepts Marketing,Currency,Subtotal,Shipping,Taxes,Total,Discount Code," +
    "Discount Amount,Shipping Method,Created at,Lineitem quantity,Lineitem name,Lineitem price,Lineitem compare at price,Lineitem sku,Lineitem requires shipping,Lineitem taxable,Lineitem fulfillment status";
  const shopify = await check("shopify.csv", SHOPIFY + "\n" +
    "#1001,a@example.com,paid,2026-11-02 10:30:00 +0900,,,no,KRW,9,1,0,10,,0,,2026-11-02 09:00:00 +0900,2,Green tea,4,,TEA-1,true,true,pending\n" +
    "#1001,,,,,,,,,,,,,,,2026-11-02 09:00:00 +0900,1,Cup,1,,CUP-1,true,true,pending\n" +
    "#1002,b@example.com,paid,,,,no,KRW,1,0,0,1,,0,,2026-11-02 09:20:00 +0900,1,Cup,1,,CUP-1,true,true,pending\n");
  assert.deepEqual([shopify.errors, shopify.columns], [[], { order: "Name", sku: "Lineitem sku", qty: "Lineitem quantity", time: "Created at" }]);
  assert.deepEqual([shopify.summary.orders, shopify.summary.pairs, shopify.summary.spanMin], [2, 4, 20]);
  const blank = await check("shopify_blank.csv", "Name,Created at,Lineitem quantity,Lineitem sku\n#1,2026-11-02 09:00:00 +0900,1,A\n#1,,1,B\n#2,2026-11-02 09:10:00 +0900,1,A\n");
  assert.deepEqual([blank.errors, blank.summary.orders, blank.summary.spanMin], [[], 2, 10]);
  // Amazon: tab separated, order id on every row. "All Orders" and "Order Report" name the id and the quantity differently.
  const amazon = await check("amazon.txt", "amazon-order-id\tmerchant-order-id\tpurchase-date\tlast-updated-date\torder-status\tfulfillment-channel\tsales-channel\torder-channel\t" +
    "ship-service-level\tproduct-name\tsku\tasin\titem-status\tquantity\tcurrency\titem-price\n" +
    "111-1\t\t2026-11-02T09:00:00+00:00\t2026-11-02T09:10:00+00:00\tShipped\tMerchant\tAmazon.com\t\tStd\tTea\tA\tB0\tShipped\t1\tUSD\t4\n" +
    "111-2\t\t2026-11-02T09:05:00Z\t2026-11-02T09:10:00Z\tShipped\tMerchant\tAmazon.com\t\tStd\tCup\tB\tB1\tShipped\t3\tUSD\t1\n");
  assert.deepEqual([amazon.errors, amazon.columns.order, amazon.columns.qty, amazon.summary.pairs, amazon.summary.spanMin], [[], "amazon-order-id", "quantity", 4, 5]);
  const report = await check("amazon_report.txt", "order-id\torder-item-id\tpurchase-date\tpayments-date\tbuyer-email\tbuyer-name\tsku\tproduct-name\tquantity-purchased\n1-1\t9\t2026-11-02T09:00:00-08:00\t\tx\ty\tA\tTea\t2\n");
  assert.deepEqual([report.errors, report.columns.order, report.columns.qty], [[], "order-id", "quantity-purchased"]);
  // eBay: the seller's own SKU is "Custom Label"; only the columns up to Sold For and the Sale Date were taken from the help page (the date format was not seen).
  const ebay = await check("ebay.csv", "Sales Record Number,Order Number,Buyer Username,Item Number,Item Title,Custom Label,Quantity,Sold For,Sale Date\n1,27-001,bob,111,Tea,TEA-1,2,8,2026-11-02\n");
  assert.ok(ebay.warnings.length === 0 && (await check("one_day.csv", "order,sku,date\nO1,AAA,2026-11-02\nO2,BBB,2026-11-02\n")).warnings.some((w) => /same time/.test(w)));
  assert.deepEqual([ebay.errors, ebay.columns], [[], { order: "Order Number", sku: "Custom Label", qty: "Quantity", time: "Sale Date" }]);
  // Odoo: the order reference and date stay empty on the second and later lines, and a product reads "[code] name".
  const odoo = await check("odoo.csv", "Activities,Company,Customer,Order Date,Order Reference,Pricelist,Order Lines/Product Template,Order Lines/Quantity,Order Lines/Unit Price,Order Lines/Discount (%),Order Lines/Taxes\n" +
    ",My Company,Ready Mat,2026-11-02 10:30:00,S00003,Public Pricelist,[FURN_7777] Office Chair,10,30.75,0,Tax 10%\n,,,,,,[FURN_6666] Desk,1,70,0,Tax 10%\n,,,,,,Deposit,5,150,0,\n" +
    ",My Company,Ready Mat,2026-11-02 10:50:00,S00004,Public Pricelist,[FURN_7777] Office Chair,2,30.75,0,\n");
  assert.deepEqual([odoo.errors, odoo.summary.orders, odoo.summary.pairs, odoo.summary.spanMin, Object.keys(odoo.mapping).sort(), odoo.warnings.length],
    [[], 2, 18, 20, ["Deposit", "FURN_6666", "FURN_7777"], 1]);
  // Behaviour change: with no time column, an empty order number also joins the order above, and the reader says how many rows it did so for.
  const odooNoDate = await check("odoo_nodate.csv", "Order Reference,Order Lines/Product,Order Lines/Quantity\nS1,[A] Tea,1\n,[B] Cup,2\n");
  assert.deepEqual([odooNoDate.errors, odooNoDate.summary.orders, odooNoDate.summary.pairs, odooNoDate.warnings.filter((w) => /no order number/.test(w)).length], [[], 1, 3, 1]);
  // A row with its own time and no order is still an error.
  assert.match((await check("odoo_bad.csv", "Order Reference,Order Date,Order Lines/Product,Order Lines/Quantity\nS1,2026-11-02 10:30,A,1\n,2026-11-02 10:40,B,1\n")).errors[0], /^line 3: order is empty/);
  // WooCommerce: the Analytics download has no SKU (items are one text cell) and is refused; a plugin export with SKU and "first row only" order columns is read.
  const woo = await check("woo_core.csv", "Date,Order #,N. Revenue (formatted),Status,Customer,Customer type,Product(s),Items sold,Coupon(s),Net Sales,Attribution,Payment method\n2026-11-02,1,10,paid,Kim,new,2× Tea,2,,10,,card\n");
  assert.equal(woo.ok, false);
  const plugin = await check("woo_plugin.csv", "Order Number,Order Date,Item #,SKU,Item Name,Quantity\n55,2026-11-02 09:00,1,TEA-1,Tea,2\n,,2,CUP-1,Cup,1\n");
  assert.deepEqual([plugin.errors, plugin.summary.orders, plugin.summary.pairs], [[], 1, 3]);
  // Korean shops. Smart Store gives XLSX only, with a notice line above the header; once saved as CSV the header is on line 2. Times read "2022.05.19 11:15:21".
  const korean = await check("smartstore.csv", "발주(주문)확인/발송관리 안내문\n상품주문번호,주문번호,배송방법,주문일시,상품번호,판매자 상품코드,수량\n" +
    "11,1,택배,2026.11.02 09:00:00,777,T1,1\n12,1,택배,2026.11.02 09:00:00,778,T2,2\n");
  assert.deepEqual([korean.errors, korean.columns.order, korean.columns.sku, korean.columns.time, korean.summary.orders, /line 2/.test(korean.warnings[0])], [[], "주문번호", "판매자 상품코드", "주문일시", 1, true]);
  assert.match((await check("notice_only.csv", "안내문\n주문번호,수량\n1,1\n")).errors[0], /no order column in: 안내문/);
  // Cafe24 (CSV, UTF-8) repeats the order number on every item; these labels are from its import template, the export header itself was not seen. Coupang's "옵션 ID" stands in for a seller code.
  const cafe = await check("cafe24.csv", "주문번호,주문일시,주문자명,주문상품명,상품옵션,수량,상품고유번호,상품자체코드\nO1,2026-11-02 09:00:00,김,차,,1,P1,TEA\nO1,2026-11-02 09:00:00,김,컵,,2,P2,CUP\n");
  assert.deepEqual([cafe.errors, cafe.columns.sku, cafe.summary.orders, cafe.summary.pairs], [[], "상품자체코드", 1, 3]);
  const coupang = await check("coupang.csv", "번호,묶음배송번호,주문번호,택배사,옵션 ID,노출상품명(옵션명),구매수(수량)\n1,9,100,CJ,5001,차,2\n");
  assert.deepEqual([coupang.errors, coupang.columns.sku, coupang.columns.qty], [[], "옵션 ID", "구매수(수량)"]);

  // "Name" alone is not an order number, and the best date wins whatever the column order.
  assert.equal((await check("people.csv", "Name,sku\nKim,AAA\n")).ok, false);
  assert.equal((await check("dates.csv", "order,sku,date,released_at\nO1,AAA,2026-11-01,2026-11-02 08:00\n")).columns.time, "released_at");
  const late = await check("no_time.csv", "order,sku,time\nO1,AAA,\n");
  assert.ok(!late.ok && late.errors[0].startsWith("line 2: time"));
});

test("run: own orders all accounted for, resumed from disk, repeats exactly", async () => {
  const input = { trial: { orders: { file: ORDERS }, pickers: 4 }, seeds: [1, 2], variants: [{ name: "five", pickers: 5 }] };
  const first = await use("run", input), again = await use("run", input);
  assert.deepEqual([first.ran, again.ran, again.reused], [4, 0, 4]);
  const id = first.settings[0].trials[0].id, t = await trialOf(id);
  assert.equal(t.ledgerClosure, 0);
  assert.equal((await use("replay", { trial: id })).same, true);
  assert.equal((await use("history", { id: first.id })).sameEngineNow, true);
  const page = fs.readFileSync((await use("report", { id: first.id })).page, "utf8");
  assert.ok(page.includes(first.id) && !/<script/i.test(page));
});

test("movement and PDA: preserve both rules through replay and browser export", async () => {
  const rules = { moveRule: "autonomous-styles", scanRule: "physical" };
  const run = await use("run", { trial: { ...SHORT, rules }, seeds: [17] });
  const trial = run.settings[0].trials[0].id;
  assert.equal((await trialOf(trial)).ledgerClosure, 0);
  const replay = await use("replay", { trial });
  assert.equal(replay.same, true);
  const saved = JSON.parse(fs.readFileSync(replay.browserFile, "utf8"));
  for (const key of Object.keys(rules)) assert.equal(saved.initial.settings[key], rules[key]);
});

test("run: a saved run is tied to every lab file the engine loads", () => {
  const source = fs.readFileSync(path.join(lab, "lib/engine.js"), "utf8"), listed = /const SHAPING = \[([^\]]*)\]/.exec(source)[1];
  const loaded = [...source.matchAll(/require\("\.\/([a-z]+)"\)/g)].map((m) => `lab/lib/${m[1]}.js`);
  assert.ok(loaded.length >= 5, loaded.join()); // else the pattern above no longer finds them
  assert.deepEqual(loaded.filter((f) => !listed.includes(`"${f}"`)), []);
});

test("run: an interrupted study continues from what is saved", async () => {
  const stop = new AbortController(), input = { trial: SHORT, seeds: [1, 2, 3, 4] };
  await refuses(call("run", input, { ...ctx, jobs: 1, signal: stop.signal, onProgress: (done) => { if (done === 2) stop.abort(); } }), /cancelled/);
  const rest = await use("run", input);
  assert.deepEqual([rest.reused, rest.ran], [2, 2]);
});

test("inputs: study 1 test seeds, hidden effects and unknown fields are refused", async () => {
  await refuses(use("run", { seeds: [15001] }), /15000/);
  await refuses(use("run", { seeds: [5001] }), /reserved/);
  await refuses(use("run", { trial: { orders: { from: 3000 } }, seeds: [1] }), /waves 0 to 2999/); // later days belong to study 1
  assert.equal((await use("run", { trial: { ...SHORT, orders: { from: 2995, count: 20 } }, seeds: [1] })).orders.summary.waves, 5);
  await refuses(use("run", { trial: { pickerz: 3 } }), /unknown/);
  await refuses(use("run", { trial: { parameters: { searchTime: 99 } } }), /must be from/);
  await refuses(use("history", { trial: "../../package" }), /not a result id/);
});

test("policy: decides from restricted input; clocks, luck and bad answers are refused", async () => {
  const policy = (body) => file("p.js", `module.exports = { name: "p", observation: "L1", choose({ candidates, observation, now }) { ${body} } };`);
  assert.equal((await use("check_policy", { file: path.join(lab, "samples/avoid_busy_aisles.js") })).status, "ok");
  const seen = await use("check_policy", { file: policy('if (/qty|onhand|stock|blocked|phase|actual/i.test(JSON.stringify([candidates, observation])) || observation.peers.some((p) => "x" in p)) throw Error("LEAK"); return candidates.length - 1;') });
  assert.ok(seen.decisions > 0 && seen.notShortest > 0);
  for (const body of ["return Math.random() < 2 ? 0 : 0;", "return Date.now() ? 0 : 0;", "return require('fs') ? 0 : 0;", "return 99;", "for (;;);"]) await refuses(use("check_policy", { file: policy(body) }), /./, body);
});

test("benchmark: the reference scores itself 100", async () => {
  const r = await use("benchmark", { cases: ["timed-orders"], entry: { name: "same", policy: "frozen-shortest" } });
  assert.equal(r.score, 100);
});

test("futures: every branch starts from the recorded state and only then differs", async () => {
  const run = await use("run", { trial: SHORT, seeds: [1] }), trial = run.settings[0].trials[0].id;
  const r = await use("futures", { trial, atMin: 20, minutes: 20, futures: [{ name: "one more", commands: [{ type: "pickers", value: 4 }] }], luck: [7, 8] });
  assert.ok(r.sharedState);
  const ends = await Promise.all(r.settings.flatMap((s) => s.trials.map(async (t) => trialOf(t.id))));
  assert.equal(new Set(ends.map((t) => t.fork.state)).size, 1);
  assert.equal(new Set(ends.map((t) => t.state)).size, 4);
  await use("futures", { trial, minutes: 10, futures: [{ name: "two packers", commands: [{ type: "packers", value: 2 }] }] }); // from the end: held against the saved run
  const { browserFile } = await use("replay", { trial });
  for (const at of [{}, { atMin: 15 }]) assert.ok((await use("futures", { browserFile, ...at, minutes: 5, futures: [{ name: "same" }] })).sharedState);
  const plain = await use("run", { trial: { ...SHORT, hours: 40 / 60 }, seeds: [1] }), on = await use("futures", { trial, atMin: 20, minutes: 20, futures: [{ name: "same", commands: [] }] });
  assert.deepEqual((await trialOf(on.settings[0].trials[0].id)).checkpoint, (await trialOf(plain.settings[0].trials[0].id)).checkpoint, "an untouched future is the run itself");
});

test("explain and capacity: evidence comes from the trial", async () => {
  const run = await use("run", { trial: { ...SHORT, pickers: 6 }, seeds: [1] }), e = await use("explain", { trial: run.settings[0].trials[0].id });
  assert.ok(JSON.stringify(e).includes("P1"));
  const c = await use("capacity", { trial: { strategy: "RANDOM", pickers: 3, hours: 1.5 }, linesPerHour: [60, 900], seeds: [1] });
  assert.ok(/900/.test(JSON.stringify(c)));
});

test("optimize: search and judging use different seeds, assumptions are not decisions", async () => {
  const base = { trial: { strategy: "RANDOM", hours: 0.5 }, objectives: ["linesPerPickerHour", "waitPct"], space: { pickers: [2, 4] }, budget: 2, trainSeeds: [1], heldOutSeeds: [101], stress: [] };
  assert.ok(JSON.stringify(await use("optimize", base)).includes("101"));
  await refuses(use("optimize", { ...base, heldOutSeeds: [1] }), /training seed/);
  await refuses(use("optimize", { ...base, space: { "parameters.searchTime": [3, 5] } }), /assumption/);
});

test("layout: the CAD plan is unchanged, edits survive export, impossible plans are refused", async () => {
  const state = async (layout) => { const r = await use("run", { trial: { ...SHORT, ...(layout && { layout }) }, seeds: [1] }); return (await trialOf(r.settings[0].trials[0].id)).state; };
  assert.equal(await state({}), await state(null));
  const made = await use("layout", { layout: { northAisles: 7, swaps: [["H-10-22", "A-14-11"]] }, strategy: "RANDOM", seeds: [1] });
  assert.equal(made.supported, true, JSON.stringify(made.problems));
  assert.equal(await state({ northAisles: 7, slotting: made.files.slotting }), await state({ northAisles: 7, swaps: [["H-10-22", "A-14-11"]] }));
  for (const [layout, why] of [[{ aisleWidthM: 3 }, /not supported/], [{ eastBays: 2 }, /whole number/], [{ swaps: "all" }, /must be a list/]]) await refuses(use("layout", { layout }), why);
  const wrong = await use("layout", { layout: { swaps: [["H-10-22", "NOPE"]] } });
  assert.ok(!wrong.supported && /does not exist/.test(wrong.reason));
});

test("affinity: learns on earlier waves, tests on later ones", async () => {
  const r = await use("affinity", { trial: { pickers: 3 }, seeds: [1], top: 10 });
  assert.equal(r.settings.length, 3);
  assert.ok(r.files.every((f) => fs.existsSync(f)));
});

test("wms: orders in, only recorded facts out, safe to resend, continues after a restart", async () => {
  const say = (id, type, data) => ({ id, type, data }), orders = [say("1", "order.create", { orderId: "A1", lines: [{ sku: "8N10W9|9", qty: 2 }] }), say("2", "wave.release", { waveId: "W1", orderIds: ["A1"] }), say("3", "time.advance", { seconds: 900 })];
  const config = { pickers: 2, strategy: "RANDOM" }, first = await use("wms", { session: "s", config, messages: orders });
  assert.ok(first.answers.every((a) => a.ok), JSON.stringify(first));
  const more = await use("wms", { session: "s", messages: [orders[2], say("3", "time.advance", { seconds: 1 }), say("4", "nope", {}), say("5", "order.get", { orderId: "A1" }), say("6", "stock.get", { sku: "8N10W9|9" })], saveTrial: true });
  assert.deepEqual(more.answers.map((a) => a.ok), [true, false, false, true, true]);
  assert.deepEqual([more.answers[0], more.time], [first.answers[2], 900], "a repeated message has no second effect");
  // The same saved messages in a new process give the same answers.
  const input = file("wms.json", JSON.stringify({ session: "s", messages: [say("5", "order.get", { orderId: "A1" }), say("7", "time.advance", { seconds: 60 })] }));
  const later = JSON.parse(spawnSync(process.execPath, [CLI, "wms", path.join(home, input)], { encoding: "utf8" }).stdout);
  assert.deepEqual([later.answers[0], later.time], [more.answers[3], 960]);
  assert.equal((await use("replay", { trial: more.trial })).same, true);
  assert.ok(await use("explain", { trial: more.trial }));
  // Recorded stock stays recorded when the true stock is changed behind the WMS's back.
  const session = new WmsSession(config), ask = (id) => JSON.stringify(session.handle(say(id, "stock.get", { sku: "8N10W9|9" })).data), before = ask("a");
  for (const c of session.world.sim.trueInventory.sku.get("8N10W9|9").face) c.qty = 0;
  assert.equal(ask("b"), before);
});

test("observed: finds a known value again on shifts it was not fitted on", async () => {
  const trial = { hours: 2, pickers: 4, strategy: "RANDOM" }, run = await use("run", { trial: patch(trial, { parameters: { interruptionProb: 0.18 } }), seeds: [31, 32, 33, 34, 35, 36] });
  const log = await use("export_log", { trials: run.settings[0].trials.map((t) => t.id) });
  const r = await use("observed", { file: log.file, trial: { strategy: "RANDOM" }, parameter: "interruptionProb", values: [0.05, 0.095, 0.18], seeds: [1, 2] });
  assert.deepEqual(r.testedOn, ["S5", "S6"]);
  assert.ok(r.fitted === 0.18 && r.equallyGood[0] > 0.05, JSON.stringify([r.fitted, r.equallyGood, r.curve]));
  assert.ok(r.holdout.distanceFittedSec < r.holdout.distanceDefaultSec);
  await refuses(use("observed", { file: file("log.csv", "time_s,worker,order_id\n1,a,b\n") }), /no sku column/);
});

test("observed: the tote stamp has no held-back confirmations and is named in the output", async () => {
  const run = await use("run", { trial: { hours: 1, pickers: 3, strategy: "RANDOM" }, seeds: [41, 42] }), trials = run.settings[0].trials.map((t) => t.id);
  const confirm = await use("export_log", { trials }), tote = await use("export_log", { trials, stamp: "tote" });
  assert.equal(confirm.stamp, "confirm");
  assert.equal(tote.stamp, "tote");
  assert.notEqual(confirm.file, tote.file);
  assert.equal(confirm.picks, tote.picks);
  // Same worker, same second, twice in a row: a burst of held-back confirmations.
  const bursts = (f) => { const rows = fs.readFileSync(f, "utf8").trim().split(/\r?\n/).slice(1).map((l) => l.split(",")), last = new Map(); let n = 0;
    for (const [shift, t, w] of rows.sort((a, b) => a[0].localeCompare(b[0]) || a[2].localeCompare(b[2]) || a[1] - b[1])) { const k = shift + w; if (last.get(k) === t) n++; last.set(k, t); } return n; };
  assert.ok(bursts(confirm.file) > bursts(tote.file), JSON.stringify([bursts(confirm.file), bursts(tote.file)]));
  const r = await use("observed", { file: tote.file, trial: { strategy: "RANDOM" }, seeds: [1], stamp: "tote" });
  assert.equal(r.stamp, "tote");
  assert.match(r.measured, /tote/);
  await refuses(use("export_log", { trials, stamp: "scan" }), /stamp/);
});

// ---------------------------------------------------------------- why: late orders, their stages and a tested cause
const why = require("../lib/why"), whyWords = require("../lib/whyWords"), whyCases = require("./why_cases");
// A made-up order: stages in seconds; it ends when packed (or at endSec).
const whyOrder = (id, atSec, packedSec, stages, segments = [], endSec = packedSec) => ({ id, atSec, arriveSec: atSec, packedSec, endSec,
  stages: { gather: 0, picker: 0, walk: 0, handle: 0, others: 0, blocked: 0, bench: 0, packing: 0, records: 0, held: 0, rest: 0, ...stages }, segments });
const PLACES = { aisles: { "L:3": ["A", "B"] }, corridors: ["LC", "CC", "RC"], stations: ["PK1"] };
const whyShift = (orders) => ({ status: "ok", finished: true, error: null, orders, places: PLACES, dt: 0.25 });
const WQ = { seeds: [1, 2, 3], pickers: 4, packers: 4, deadlineMin: 60, linesPerWave: 24, waveWindowMin: 30, namedWaves: false };
const whyTries = (make, arm = "base") => WQ.seeds.map((seed) => ({ arm, seed, summary: whyShift(make(seed)) }));

test("why: late is what the user said, orders after the deadline and held orders are apart, nothing late says how much room", () => {
  const orders = () => [whyOrder("A", 0, 3000, { picker: 2000, walk: 1000 }), whyOrder("B", 0, 4000, { picker: 3000, walk: 1000 }),
    whyOrder("C", 3700, 4300, { walk: 600 }), whyOrder("H", 0, null, { held: 5000 }, [], 5000)];
  const l = why.lateOf(WQ, whyShift(orders()));
  assert.deepEqual([l.late, l.lost, l.fixable, l.held], [["B", "C"], ["C"], ["B"], ["H"]]);
  const d = why.decide(WQ, whyTries(orders));
  assert.deepEqual([d.late, d.lost, d.held, d.main], [6, 3, 3, "pickers"]);
  const said = whyWords.render(d, { origin: 480, question: WQ, assumptions: [] });
  assert.match(said.answer, /arrive after the deadline/);
  assert.match(said.answer, /never packed/);
  const early = why.decide(WQ, whyTries(() => [whyOrder("A", 0, 3000, { walk: 3000 })]));
  assert.deepEqual([early.mode, early.roomSec], ["on-time", 600]);
  assert.match(whyWords.render(early, { origin: 480, question: WQ, assumptions: [] }).answer, /^No order is late: .* 10 min before your deadline of 09:00/);
  const tenth = why.decide({ ...WQ, deadlineMin: null }, whyTries(() => Array.from({ length: 20 }, (_, i) => whyOrder(`T${i}`, 0, 100 * (i + 1), { walk: 100 * (i + 1) }))));
  assert.deepEqual([tenth.kind, tenth.late], ["tenth", 6]); // two of twenty on each try
  assert.match(whyWords.render(tenth, { origin: null, question: { ...WQ, deadlineMin: null }, assumptions: [] }).answer, /no deadline, so "late" here means the slowest tenth/);
});

test("why: a suspect is tested by its change on the same seeds, the next one when it does not help, and a place only if it exists", () => {
  const base = (seed) => [whyOrder("A", 0, 4000, { bench: 3000, walk: 1000 }, [{ stage: "bench", place: "packing", fromSec: 500, toSec: 3500 }]),
    whyOrder("B", 0, 3900, { bench: 2000, blocked: 1900 }, [{ stage: "blocked", place: seed === 1 ? "X:99" : "L:3", fromSec: 100, toSec: 2000 }]), whyOrder("C", 0, 1000, { walk: 1000 })];
  let seen = whyTries(base);
  assert.deepEqual(why.nextTrials(WQ, seen).map((t) => [t.arm, t.seed]), [["packers+1", 1], ["packers+1", 2], ["packers+1", 3]]);
  // One more packer: A on time, C late instead. Net nothing, so the next suspect is tried, against its control.
  seen = seen.concat(whyTries(() => [whyOrder("A", 0, 3000, {}), whyOrder("B", 0, 3900, {}), whyOrder("C", 0, 3800, {})], "packers+1"));
  const e = why.effect(WQ, seen, "packers+1");
  assert.deepEqual([e.late, e.rescued, e.newly, e.helps], [6, 3, 3, false]);
  assert.deepEqual(why.nextTrials(WQ, seen).map((t) => t.arm), ["spread-control", "spread-control", "spread-control", "spread", "spread", "spread"]);
  seen = seen.concat(whyTries(() => base(2), "spread-control"), whyTries(() => [whyOrder("A", 0, 4000, {}), whyOrder("B", 0, 3000, {}), whyOrder("C", 0, 1000, {})], "spread"));
  assert.deepEqual(why.nextTrials(WQ, seen), []);
  const d = why.decide(WQ, seen);
  assert.deepEqual([d.mode, d.causes.map((c) => [c.cause, c.change, c.effect.helps]), d.stretch.place.kind], ["found", [["packing", "packers+1", false], ["aisles", "spread", true]], "aisle"]);
  const blocked = why.stretchOf(whyShift(base(1)), why.lateRule(WQ, whyShift(base(1))), "aisles"), real = why.stretchOf(whyShift(base(2)), why.lateRule(WQ, whyShift(base(2))), "aisles");
  assert.deepEqual([blocked.place.kind, real.place.kind, real.place.id, real.tick, real.orders], ["elsewhere", "aisle", "L:3", 400, 1]);
  const said = whyWords.render(d, { origin: 480, question: WQ, assumptions: [] });
  assert.match(said.answer, /^Waiting in the aisles\. With routes that keep out of aisles where others will be, 3 of 6 late orders are on time/);
  assert.match(said.causes, /With one more packer \(5\) only 3 of 6 late orders are on time and 3 others become late, so that is not it/);
  assert.match(said.causes, /worst case/);
  // At the model's limit the change cannot run: the answer says so and goes to the next cause.
  const most = { ...WQ, packers: 8 };
  assert.deepEqual(why.nextTrials(most, whyTries(base)).map((t) => t.arm)[0], "spread-control");
  // Tries that disagree on the largest share: no single cause.
  const mixed = whyTries((seed) => [whyOrder("A", 0, 4000, seed === 1 ? { picker: 4000 } : seed === 2 ? { bench: 4000 } : { blocked: 4000 })]);
  const dm = why.decide(WQ, mixed);
  assert.equal(dm.single, false);
  assert.match(whyWords.render(dm, { origin: 480, question: WQ, assumptions: [] }).causes, /No single cause/);
  // A try with nothing late has no say in the agreement, and the answer says on how many tries orders are late.
  const partly = whyTries((seed) => [whyOrder("A", 0, seed === 3 ? 1000 : 4000, { picker: seed === 3 ? 1000 : 4000 })]), dp = why.decide(WQ, partly);
  assert.deepEqual([dp.single, dp.agree, dp.lateTries], [true, 2, 2]);
  assert.match(whyWords.render(dp, { origin: 480, question: WQ, assumptions: [] }).causes, /late on only 2 of 3 tries.*Waiting for a free picker is the largest share .* on 2 of 2 tries/);
  assert.throws(() => why.nextTrials({ ...WQ, seeds: [1] }, []), /at least 3 seeds/);
});

test("why: on the engine every second of every order is in one stage, and hand-made cases show their known cause", () => {
  for (const name of Object.keys(whyCases.CASES)) {
    let sim;
    const r = whyCases.run(name, whyCases.SEEDS, (w) => { sim = w.sim; });
    assert.deepEqual(whyCases.verify(name, r, sim), []);
  }
  // Two stages swapped in the clock: the cases must notice.
  const mutant = spawnSync(process.execPath, [path.join(__dirname, "mutate_why.js"), "bench"], { encoding: "utf8" });
  assert.equal(mutant.status, 0, mutant.stdout + mutant.stderr);
  assert.match(mutant.stdout, /^killed/);
});

test("why: the tool runs the crew, then the change, and says what it gave", async () => {
  const csvFile = file("why_bench.csv", whyCases.CASES.bench.text);
  const r = await use("why", { file: csvFile, pickers: 8, packers: 1 });
  assert.deepEqual([r.decision.mode, r.decision.causes[0].change, r.decision.causes[0].effect.helps], ["found", "packers+1", true]);
  assert.deepEqual(r.trials.map((t) => t.arm), ["base", "base", "base", "packers+1", "packers+1", "packers+1"]);
  assert.match(r.text, /^Waiting at packing\. With one more packer \(2\), \d+ of \d+ late orders are on time/);
  assert.equal(r.moment.place, "packing");
  const again = await use("why", { file: csvFile, pickers: 8, packers: 1 });
  assert.deepEqual([again.ran, again.answer], [0, r.answer]);
});

test("mcp: both protocol eras, errors, progress, cancelling", async () => {
  const child = spawn(process.execPath, [CLI, "mcp"], { cwd: home, stdio: ["pipe", "pipe", "ignore"] }), got = [], waiting = [];
  require("node:readline").createInterface({ input: child.stdout }).on("line", (l) => { got.push(JSON.parse(l)); waiting.splice(0).forEach((f) => f()); });
  const until = async (f) => { for (;;) { const m = got.find(f); if (m) return m; await new Promise((r) => waiting.push(r)); } };
  const K = "io.modelcontextprotocol/", _meta = { [K + "protocolVersion"]: "2026-07-28", [K + "clientCapabilities"]: {} };
  const send = (m) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n"), ask = (id, method, params) => { send({ id, method, params }); return until((m) => m.id === id); };
  assert.deepEqual((await ask("d", "server/discover", { _meta })).result.supportedVersions, ["2026-07-28"]);
  assert.equal((await ask("v", "tools/list", { _meta: { ..._meta, [K + "protocolVersion"]: "1900-01-01" } })).error.code, -32022);
  const list = (await ask("l", "tools/list", { _meta })).result;
  assert.ok(list.resultType === "complete" && list.tools.every((t) => t.inputSchema.type === "object"));
  const ran = (await ask("r", "tools/call", { name: "run", arguments: { trial: SHORT, seeds: [21] }, _meta: { ..._meta, progressToken: "p" } })).result;
  assert.equal(JSON.parse(ran.content[0].text).ran, 1);
  assert.ok(got.some((m) => m.method === "notifications/progress" && m.params.progressToken === "p"));
  send({ id: "c", method: "tools/call", params: { name: "run", arguments: { trial: { hours: 8 }, seeds: [22, 23] }, _meta } });
  send({ method: "notifications/cancelled", params: { requestId: "c" } });
  assert.equal((await ask(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } })).result.protocolVersion, "2025-06-18");
  send({ method: "notifications/initialized" });
  assert.deepEqual((await ask(2, "ping")).result, {});
  const outside = await ask("outside", "tools/call", {name: "check_orders", arguments: {orders: {file: "../outside.csv"}}});
  assert.equal(outside.result.isError, true);
  assert.match(outside.result.content[0].text, /inside the server working directory/);
  assert.equal((await ask(3, "tools/call", { name: "run", arguments: { nope: 1 } })).result.isError, true);
  assert.equal((await ask(4, "tools/call", { name: "nope" })).error.code, -32602);
  assert.equal((await ask(5, "resources/list")).error.code, -32601);
  child.stdin.write("{broken\n");
  assert.equal((await until((m) => m.id === null)).error.code, -32700);
  assert.ok(!got.some((m) => m.id === "c"), "a cancelled call is not answered");
  const gone = new Promise((r) => child.on("exit", r));
  child.stdin.end();
  assert.equal(await gone, 0);
});

test("training mode hides disturbances until evaluation and enforces budget", async () => {
  const list = await call("training", {});
  assert.equal(list.scenarios.length, 3);
  assert.ok(list.scenarios.every((s) => !("hidden" in s) && !("commands" in s) && !("seeds" in s)));
  await assert.rejects(() => call("training", { scenario: "aisle-block", decision: { pickers: 6, packers: 4 } }), /exceeds budget/);
  const evalRes = await call("training", { scenario: "aisle-block", decision: { pickers: 5, packers: 3, rules: { assignRule: "least-lines" } } }, { jobs: 2 });
  assert.equal(evalRes.comparison.length, 2);
  assert.ok(["pass", "partial", "fail"].includes(evalRes.evaluation.grade));
  assert.equal(evalRes.decision.cost, 740);
  assert.ok(evalRes.debrief.commands.length >= 1 && evalRes.debrief.seeds.length === 2);
});

test("python and the command line reach the same tools", async () => {
  const script = file("t.py", `import sys\nsys.path.insert(0, sys.argv[1])\nfrom warehouse_lab import Lab, LabError\nlab = Lab()\nassert lab.run(trial={"hours": 0.5, "pickers": 3, "strategy": "RANDOM"}, seeds=[1], name="한글")["settings"]\nassert lab.schema("run")["type"] == "object"\ntry:\n    lab.run(nope=1)\n    sys.exit("not refused")\nexcept LabError as e:\n    assert "nope" in str(e)\n`);
  const python = ["python", "python3"].find((p) => spawnSync(p, ["--version"]).status === 0);
  assert.ok(python, "Python is needed for this test");
  const done = spawnSync(python, [script, path.join(lab, "python")], { cwd: home, encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
  assert.equal(done.status, 0, done.stderr);
  const pipe = spawnSync(process.execPath, [CLI, "wms-connect", "line"], { cwd: home, encoding: "utf8", input: '{"id":"1","type":"time.advance","data":{"seconds":5}}\nbroken\n' });
  assert.deepEqual(pipe.stdout.trim().split("\n").map((l) => JSON.parse(l).ok), [true, false]);
});

test("dataset day: waves come at their own times, unknown before, and wait for a free picker", async () => {
  const { runJob, World, dataset } = require("../lib/engine"), { freeze } = require("../lib/spec"), DAY = "2023-02-01";
  const { job, inputs } = freeze({ orders: { day: DAY }, pickers: 2 }), minute = (w) => Number(w[1].slice(11, 13)) * 60 + Number(w[1].slice(14, 16));
  const waves = dataset().waves.waves.filter((w) => w[1].startsWith(DAY)), start = minute(waves[0]), at = new Map(waves.map((w) => [w[0], (minute(w) - start) * 60]));
  assert.ok(new Set(at.values()).size >= 3, "the day needs several times for this test");
  assert.equal(job.release.mode, "arrivals");
  const world = new World(job, inputs);
  assert.deepEqual([world.sim.waves.length, world.toCome.length, world.orders.waves.length], [0, waves.length, waves.length]);
  world.issue({ type: "arrive" });
  assert.deepEqual(world.sim.waves.map((w) => w[0]), [waves[0][0]]);
  let seen, early = 0;
  // The WMS learns of an order when its wave is released; never before the wave exists.
  const record = runJob(job, inputs, ({ sim }) => {
    seen = [...sim.wms.salesOrders.values()];
    for (const b of sim.wms.pickBatches.values()) if (b.createdAt < at.get(String(b.waveId))) early++;
    assert.deepEqual(sim.waves.map((w) => w[0]), waves.map((w) => w[0]));
  });
  assert.equal(early, 0);
  const late = seen.filter((o) => at.get(String(o.waveId)) > 0);
  assert.ok(late.length && late.every((o) => o.releasedAt >= at.get(String(o.waveId))), "orders of later waves released before their time");
  assert.ok(seen.some((o) => o.releasedAt > at.get(String(o.waveId)) + 60), "with two pickers some wave has to wait for one");
  assert.deepEqual([record.status, record.ledgerClosure, record.finished, record.orders.summary.lines], ["ok", 0, true, waves.reduce((n, w) => n + w[2].length, 0)]);
  // 2023-01-10 has nothing new from 07:32 to 11:04: a run that ends in between has caught up, but the day is not finished.
  const cut = freeze({ orders: { day: "2023-01-10" }, hours: 3 }), short = runJob(cut.job, cut.inputs);
  assert.equal(short.metrics.backlogLines, 0);
  assert.deepEqual([short.finished, short.metrics.finishedAtMin, short.endTick], [false, null, cut.job.endTick]);
  const again = runJob(job, inputs);
  assert.equal(again.state, record.state);
  assert.throws(() => freeze({ orders: { day: DAY }, release: { mode: "recorded" } }), /times waves were created/);
  assert.throws(() => freeze({ orders: { day: DAY, count: 3 } }), /whole day/);
  assert.throws(() => freeze({ release: { mode: "arrivals" } }), /needs orders.day/);
  await refuses(use("affinity", { trial: { orders: { day: DAY } }, seeds: [1] }), /a single day cannot be split/);
  for (const day of ["2023-01-01", "2023-03-29", "2023-10-19"]) assert.throws(() => runJob(...Object.values(freeze({ orders: { day } })).reverse()), /no waves on/); // no work, cut by the limit, study 1's part
});

// ---------------------------------------------------------------- people: the pure parts on made-up shifts
const crew = require("../lib/crew"), { render } = require("../lib/crewWords");
// model(pickers, packers, seed) -> { pickedAt, packedAt, waitingAtLastArrival, lastArrival }; the planner asks, the model answers.
function ask(question, model) {
  const seen = [];
  for (let next = crew.nextTrials(question, seen), n = 0; next.length; next = crew.nextTrials(question, seen), n++) {
    assert.ok(n < 40, "the planner does not stop");
    for (const t of next) {
      assert.ok(!seen.some((r) => r.pickers === t.pickers && r.packers === t.packers && r.seed === t.seed), "a trial asked for twice");
      const m = model(t.pickers, t.packers, t.seed);
      seen.push({ ...t, summary: { status: m.status ?? "ok", error: null, finished: true, waitPct: 5, shortPct: 0, lastArrival: 0, waitingAtLastArrival: 12, ...m } });
    }
  }
  const decision = crew.decide(question, seen);
  return { decision, seen, words: render(decision, { origin: 480, deadline: question.deadline, deadlineImpossible: question.deadlineImpossible, lastArrival: 0, seeds: question.seeds.length, hi: question.hi, hours: 8, packers: question.packers, timeColumn: "time", start: null, clamped: 0, mapping: false, day: null, linesPerWave: 24, waveWindowMin: 30 }) };
}
const Q = (extra = {}) => ({ lo: 1, hi: 8, seeds: [1, 2, 3], packers: 4, deadline: null, deadlineImpossible: false, ...extra });
const byPickers = (p, k, seed) => ({ pickedAt: 20 + 600 / p + seed, packedAt: 24 + 600 / p + seed }); // each picker helps less than the last

test("people: a deadline met names the smallest crew, and says the one below is late", () => {
  const { decision, seen, words } = ask(Q({ deadline: 160 }), byPickers);
  assert.deepEqual([decision.mode, decision.recommended], ["deadline", 5]); // 24 + 120 + 3 = 147 <= 160; with 4: 177
  assert.ok(seen.length < 8 * 3, "the search ran every crew on every seed");
  assert.match(words.answer, /^Plan 5 pickers.*deadline of 10:40 holds\. With 4 pickers it would be at \d\d:\d\d, too late\.$/);
  // A sixth would still save 20 min: that is said, and no cause of "saving little" is made up.
  assert.equal(decision.limit.kind, "pickers");
  assert.match(words.limit, /^The fifth picker still brings the finish 30 min earlier\. A sixth picker would still bring it 20 min earlier/);
  assert.ok(!/Beyond that/.test(words.limit));
});

test("people: a deadline no crew meets is said, with the best crew and what limits it", () => {
  const { decision, words } = ask(Q({ deadline: 60 }), byPickers);
  assert.deepEqual([decision.mode, decision.recommended], ["none", null]);
  assert.ok(decision.shown >= 4 && decision.shown <= 8);
  assert.match(words.answer, /^No crew of up to 8 pickers has every order packed by 09:00: even 8 pickers finish at /);
  const late = ask(Q({ deadline: 60, deadlineImpossible: true }), byPickers).words; // the last orders arrive after it
  assert.match(late.answer, /^No crew can have every order packed by 09:00: the last orders only arrive/);
});

test("people: without a deadline, the crew after which one more saves little, with the rule", () => {
  // A sixth picker saves 6.1 min, a seventh 3.7: 6 is the crew after which one more saves little (under 5 min).
  const { decision, words } = ask(Q(), (p, k, seed) => ({ pickedAt: 26 + 500 / p ** 2 + seed, packedAt: 30 + 500 / p ** 2 + seed }));
  assert.deepEqual([decision.mode, decision.recommended], ["knee", 6]);
  assert.match(words.answer, /^6 pickers are enough.*A seventh picker would save 4 min, which is little \(under 5 min\)\.$/);
  assert.ok(words.assumptions.some((a) => /"Saves little" means/.test(a)));
});

test("people: when the last orders set the finish, more pickers are not the advice", () => {
  // Last orders at minute 100; from 3 pickers on nothing else is waiting then, and the finish stays at 112.
  const model = (p, k, seed) => ({ lastArrival: 100, waitingAtLastArrival: p >= 3 ? 0 : 30, pickedAt: Math.max(108, 20 + 300 / p) + seed / 10, packedAt: Math.max(112, 24 + 300 / p) + seed / 10 });
  const { decision, words } = ask(Q(), model);
  assert.equal(decision.limit.kind, "arrivals");
  assert.equal(decision.recommended, 4); // the fourth still saves 12 min, the fifth nothing
  assert.match(words.limit, /set by the orders themselves: the last ones arrive at 09:40/);
});

test("people: when packing is the bottleneck, the answer says so and shows one more packer", () => {
  // Picking ends early with any crew of 3 or more; packing with 4 packers ends at 200, with 5 at 170.
  const model = (p, k, seed) => ({ pickedAt: 20 + 300 / p + seed, packedAt: Math.max(25 + 300 / p, 200 - 30 * (k - 4)) + seed });
  const { decision, seen, words } = ask(Q(), model);
  assert.equal(decision.limit.kind, "packing");
  assert.ok(seen.some((r) => r.packers === 5), "the tool did not test one more packer");
  assert.match(words.limit, /^Packing is the bottleneck, so more pickers are the wrong answer.*With one more packer it would be packed at /);
  assert.ok(!/more pickers would still help/i.test(words.limit));
});

test("people: one person is enough when nobody saves anything, and a stuck run is reported, not averaged", () => {
  const model = (p, k, seed) => ({ lastArrival: 40, waitingAtLastArrival: 0, pickedAt: 46 + seed, packedAt: 50 + seed, ...(p === 7 && seed === 1 && { status: "stuck" }) });
  const { decision, words } = ask(Q(), model);
  assert.deepEqual([decision.recommended, decision.limit.kind], [1, "arrivals"]);
  assert.match(words.answer, /^1 picker is enough/);
  assert.deepEqual(decision.problems.map((p) => [p.pickers, p.seed, p.status]), [[7, 1, "stuck"]]);
  assert.match(words.problems[0], /^7 pickers, 4 packers, try 1: pickers got stuck/);
  assert.equal(decision.rows.find((r) => r.pickers === 7).stuck, 1);
});

test("people: runs that went wrong at the largest crew, a single crew, still improving at 8, and why one more saves little", () => {
  const broken = (status) => (p, k, seed) => ({ ...byPickers(p, k, seed), ...(p === 8 && seed === 1 && { status, ...(status === "ok" && { finished: false, packedAt: null }) }) });
  for (const status of ["stuck", "error", "ok"]) for (const deadline of [null, 60]) {
    const { decision, words } = ask(Q({ deadline }), broken(status));
    assert.notEqual(decision.recommended, 8, `${status}: a crew with a broken try was recommended`);
    assert.ok(decision.problems.some((p) => p.pickers === 8 && p.seed === 1), `${status}: the broken try is not reported`);
    assert.ok(!/only arrive/.test(words.answer), `${status}: ${words.answer}`);
    if (deadline) assert.match(words.answer, /^No crew of up to 8 pickers has every order packed by 09:00/);
  }
  const never = ask(Q(), (p) => ({ finished: false, packedAt: null, pickedAt: null }));
  assert.deepEqual([never.decision.mode, never.seen.filter((r) => r.pickers === 8).length], ["unfinished", 3]); // settled on every try
  assert.match(never.words.answer, /^Even 8 pickers do not pack every order within 8 h/);
  const single = ask(Q({ lo: 3, hi: 3 }), byPickers);
  assert.deepEqual([single.decision.recommended, single.seen.length], [3, 3]);
  const steep = ask(Q(), (p, k, seed) => ({ pickedAt: 20 + 2000 / p + seed, packedAt: 24 + 2000 / p + seed }));
  assert.deepEqual([steep.decision.recommended, steep.decision.limit.kind], [8, "most-pickers"]);
  assert.match(steep.words.answer, /^8 pickers is the most this model can simulate, and more people would still help/);
  // Past the knee: picking still ends earlier but packing does not; or more waiting; or the added picker gets little work.
  const knee = (p) => 30 + 500 / p ** 2, cases = {
    packing: (p, k, seed) => ({ pickedAt: 26 + 900 / p ** 2 - (p > 6 ? 0 : 0) + seed - (p >= 7 ? 15 : 0), packedAt: knee(p) + seed }),
    aisles: (p, k, seed) => ({ pickedAt: knee(p) - 4 + seed, packedAt: knee(p) + seed, waitPct: 4 * p }),
    work: (p, k, seed) => ({ pickedAt: knee(p) - 4 + seed, packedAt: knee(p) + seed, leastWorkShare: p >= 7 ? 0.2 : 0.9 }),
    unclear: (p, k, seed) => ({ pickedAt: knee(p) - 4 + seed, packedAt: knee(p) + seed, leastWorkShare: 0.9 }),
  };
  for (const [beyond, model] of Object.entries(cases)) {
    const { decision, words } = ask(Q(), model);
    assert.deepEqual([decision.recommended, decision.limit.kind, decision.limit.beyond], [6, "pickers", beyond], words.limit);
  }
});

test("people: too many short picks give no time; 8 still helping is not 'enough'; the 'little' rule is capped or set", () => {
  const short = ask(Q(), (p, k, seed) => ({ ...byPickers(p, k, seed), shortPct: p === 8 ? 5 : 0 }));
  assert.deepEqual([short.decision.mode, short.decision.recommended, short.seen.length], ["untrusted", null, 2]); // stopped after the first batch
  assert.match(short.words.answer, /^This answer cannot be trusted, so it gives no time: on some tries 5 % of the picks found no stock/);
  assert.ok(!/\d\d:\d\d/.test(short.words.answer));
  const steep = ask(Q(), (p, k, seed) => ({ pickedAt: 20 + 2000 / p + seed, packedAt: 24 + 2000 / p + seed }));
  assert.match(steep.words.answer, /^8 pickers is the most this model can simulate, and more people would still help: with 8 the last order is packed at /);
  assert.ok(!/enough/.test(steep.words.answer));
  // A long run: 5 % would be 40 min, the cap keeps "little" at 15; a setting of the user replaces the rule.
  const long = ask(Q(), (p, k, seed) => ({ pickedAt: 700 + 300 / p + seed, packedAt: 800 + 300 / p + seed }));
  assert.equal(long.decision.rule.little, 15);
  assert.match(long.words.assumptions.join("\n"), /less than 15 min earlier: .* but never more than 15 min/);
  const own = ask(Q({ little: 1 }), (p, k, seed) => ({ pickedAt: 700 + 300 / p + seed, packedAt: 800 + 300 / p + seed }));
  assert.ok(own.decision.recommended > long.decision.recommended);
  assert.match(own.words.assumptions.join("\n"), /less than 1 min earlier \(your setting\)/);
  assert.match(long.words.assumptions[0], /^Stock: every product you ordered is on its pick shelf in the ordered quantity/);
});

test("stock enough: hand-made orders are picked and packed pair for pair, with no short, truck or put-away", () => {
  const { freeze } = require("../lib/spec"), { runJob } = require("../lib/engine");
  const [a, b, c] = fs.readFileSync(ORDERS, "utf8").trim().split("\n").slice(1).map((l) => l.split(",")[1]).filter((x, i, all) => all.indexOf(x) === i);
  // By hand: O1 3 of a; O2 2 of b and 1 of a; O3 5 of c. 11 pairs in 3 orders, 4 of them of a.
  const text = `order,sku,qty\nO1,${a},3\nO2,${b},2\nO2,${a},1\nO3,${c},5\n`, at = file("enough.csv", text);
  const job = freeze({ orders: { file: at }, pickers: 2, forklifts: 0, rules: { stockRule: "enough" }, hours: 2 }, home);
  let seen = null;
  const r = runJob(job.job, job.inputs, ({ sim }) => {
    const k = sim.trueInventory.kpi, faceOf = (key) => sim.trueInventory.sku.get(key).face[0];
    seen = { picked: k.picked, short: k.short, replenishments: k.replenishments, trips: k.forkliftTrips, receipts: k.receipts, received: k.received,
      packed: sim.packStations.reduce((n, p) => n + p.unitsPacked, 0), orders: sim.wms.metrics.ordersPacked, forklifts: sim.forklifts.length,
      staging: sim.stagingPallets.length, startA: faceOf(a).initial, startC: faceOf(c).initial, leftA: faceOf(a).qty };
  });
  assert.deepEqual(seen, { picked: 11, short: 0, replenishments: 0, trips: 0, receipts: 0, received: 0, packed: 11, orders: 3, forklifts: 0, staging: 0, startA: 4, startC: 5, leftA: 0 });
  assert.deepEqual([r.status, r.finished, r.ledgerClosure], ["ok", true, 0]);
  assert.throws(() => freeze({ forklifts: 0 }), /needs rules.stockRule "enough"/);
});

test("files as Excel writes them: cp949, cp1252, UTF-16 and UTF-8 with BOM are read; a workbook is explained", async () => {
  const { readTextInfo } = require("../lib/spec"), bytes = (name, buf) => { fs.writeFileSync(path.join(home, name), buf); return name; };
  const korean = Buffer.concat([Buffer.from("c1d6b9aeb9f8c8a32cbbf3c7b0c4dab5e52cbcf6b7ae0a", "hex"), Buffer.from("O1,X,1\n")]); // 주문번호,상품코드,수량 in cp949
  const cp = readTextInfo(bytes("cp949.csv", korean), home);
  assert.deepEqual([cp.encoding, cp.text.split("\n")[0]], ["cp949", "주문번호,상품코드,수량"]);
  const western = readTextInfo(bytes("cp1252.csv", Buffer.from("order,sku,qty,product\nO1,X,1,Caf\xe9 au lait\n", "latin1")), home);
  assert.deepEqual([western.encoding, western.text.split("\n")[1]], ["cp1252", "O1,X,1,Café au lait"]);
  const wide = readTextInfo(bytes("utf16.csv", Buffer.from("\uFEFForder\tsku\r\nO1\tX\r\n", "utf16le")), home);
  assert.deepEqual([wide.encoding, wide.text], ["UTF-16", "order\tsku\nO1\tX\n"]);
  assert.deepEqual(readTextInfo(bytes("bom.csv", Buffer.from("\uFEFForder,sku\n", "utf8")), home).encoding, null);
  assert.throws(() => readTextInfo(bytes("book.xlsx", Buffer.from("504b0304140000000800", "hex")), home), /Excel workbook \(\.xlsx\).*save it as CSV UTF-8/);
  const checked = await use("check_orders", { orders: { file: "cp949.csv", skuMapping: "by-demand", columns: { sku: "상품코드" } } });
  assert.deepEqual([checked.encoding, checked.columns.order], ["cp949", "주문번호"]);
});

// ---------------------------------------------------------------- people: the tool on small files
const two = { baseDir: home, jobs: 2 }, people = (input) => call("people", input, two);
const QUICK = { minPickers: 1, maxPickers: 3, seeds: [1, 2] };
test("people: a file without times, a file with several days, a bad file, and the same answer again", async () => {
  const rows = fs.readFileSync(ORDERS, "utf8").trim().split("\n").slice(1).map((l) => l.split(","));
  const untimed = file("untimed.csv", "order,sku\n" + rows.slice(0, 40).map((r) => `${r[0]},${r[1]}`).join("\n") + "\n");
  const a = await people({ file: untimed, ...QUICK });
  assert.ok(a.text.startsWith(a.answer) && a.table.rows.length >= 1);
  assert.match(a.assumptions.join("\n"), /no order times: all orders are there at the start/);
  assert.match(a.answer, /after \d/); // no clock to show
  await refuses(people({ file: untimed, ...QUICK, deadline: "11:00" }), /no clock times/);

  const days = file("days.csv", "order_id,sku,qty,released_at\n" + rows.slice(0, 60).map((r, i) => `${r[0]},${r[1]},1,${i < 20 ? "2025-12-01" : "2025-12-02"} ${r[3].slice(11)}`).join("\n") + "\n");
  const b = await people({ file: days, ...QUICK });
  assert.deepEqual([b.orders.day.used, b.orders.day.by, b.orders.day.all.length], ["2025-12-02", "busiest", 2]);
  assert.match(b.assumptions.join("\n"), /orders on 2 days .* this answer is for 2025-12-02, the busiest/);
  assert.equal((await people({ file: days, ...QUICK, day: "2025-12-01" })).orders.day.used, "2025-12-01");
  await refuses(people({ file: days, day: "2025-12-09" }), /no orders on 2025-12-09/);

  const dates = await people({ file: file("dates_only.csv", "order,sku,order_date\n" + rows.slice(0, 30).map((r, i) => `${r[0]},${r[1]},2025-12-0${1 + (i % 2)}`).join("\n") + "\n"), ...QUICK });
  assert.match(dates.assumptions.join("\n"), /dates without times: all orders of the day are there at the start/);
  assert.match(dates.answer, /after \d/); // no clock made up from midnight
  const foreign = await people({ file: file("foreign.csv", "order,sku\nA,TEA-1\nB,TEA-2\nB,TEA-1\n"), ...QUICK });
  assert.match(foreign.assumptions.join("\n"), /by-demand/);
  await refuses(people({ file: file("broken.csv", "order,sku,qty\nO1,AAA,2\nO2,BBB,x\n") }), /cannot be used yet:\n- line 3: quantity "x"/);
  await refuses(people({ file: file("nocol.csv", "customer,item_name\nKim,tea\n") }), /no order column/);

  // Same input, same answer: again from what is saved, and again from nothing in another folder.
  const again = await people({ file: days, ...QUICK }), keep = process.env.WAREHOUSE_LAB_OUT, same = (x) => JSON.stringify([x.answer, x.limit, x.table, x.assumptions, x.problems, x.decision]);
  process.env.WAREHOUSE_LAB_OUT = path.join(home, "fresh");
  try { const fresh = await people({ file: days, ...QUICK }); assert.ok(fresh.ran > 0); assert.equal(same(fresh), same(b)); } finally { process.env.WAREHOUSE_LAB_OUT = keep; }
  assert.deepEqual([again.ran, same(again)], [0, same(b)]);
});

test("people: on the engine, one packer for the sample shows as packing, four as the last orders' arrival", async () => {
  // The sample's last orders arrive 70 min after the first; one packer cannot keep up with three pickers.
  const one = await people({ file: ORDERS, packers: 1, maxPickers: 4, seeds: [1, 2] }), four = await people({ file: ORDERS, maxPickers: 4, seeds: [1, 2] });
  assert.equal(one.decision.limit.kind, "packing", one.text);
  assert.match(one.limit, /more pickers are the wrong answer/);
  assert.equal(four.decision.limit.kind, "arrivals", four.text);
});

test("people: the command line takes the file alone and prints the answer", () => {
  const out = spawnSync(process.execPath, [CLI, "people", ORDERS, "--jobs", "2", "--maxPickers", "2", "--seeds", "1,2"], { encoding: "utf8", env: process.env });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /^\d picker/);
  assert.match(out.stdout, /\nAssumed:\n- Stock: every product you ordered is on its pick shelf\n?.*\n- The warehouse is not yours/);
  const json = spawnSync(process.execPath, [CLI, "people", ORDERS, "--json", "--jobs", "2", "--maxPickers", "2", "--seeds", "[1,2]"], { encoding: "utf8", env: process.env });
  assert.equal(JSON.parse(json.stdout).decision.mode, "knee");
  const bad = spawnSync(process.execPath, [CLI, "people", ORDERS, "--nonsense", "1"], { encoding: "utf8" });
  assert.match(bad.stderr, /nonsense is unknown\. Known: file, deadline/);
  const check = spawnSync(process.execPath, [CLI, "check_orders", path.join(home, file("foreign_cli.csv", "order,sku\nO1,TEA-1\n")), "--skuMapping", "by-demand"], { encoding: "utf8", env: process.env });
  assert.equal(check.status, 0, check.stderr);
  assert.equal(JSON.parse(check.stdout).ok, true);
});

(async () => {
  let failed = 0;
  const which = process.argv[2] ?? "", part = /^(\d+)\/(\d+)$/.exec(which);
  if (part && !(+part[1] >= 1 && +part[1] <= +part[2])) throw Error(`no part ${which}`);
  const chosen = tests.filter(([n], i) => (part ? i % +part[2] === +part[1] - 1 : n.includes(which)));
  if (!chosen.length) throw Error(`no test matches "${which}"`);
  for (const [name, run] of chosen) {
    const t = Date.now();
    try { await run(); console.log(`ok    ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`); }
    catch (e) { failed++; console.log(`FAIL  ${name}\n${e.stack}`); }
  }
  fs.rmSync(home, { recursive: true, force: true });
  process.exitCode = failed ? 1 : 0;
})();
