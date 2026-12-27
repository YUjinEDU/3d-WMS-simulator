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
// An answer is sentences: no piece of code, no missing value, no list item that is not text.
const inWords = (r) => {
  for (const s of [r.answer, r.text, ...r.assumptions]) assert.ok(typeof s === "string" && s.trim() !== "" && !/=>|\$\{|undefined|\bNaN\b|\[object|Infinity/.test(s), `not a sentence: ${String(s).slice(0, 200)}`);
};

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
  assert.deepEqual([none.ok, none.waves, /no order number column found/.test(none.errors[0])], [false, [], true]);
  // Nobody's SKUs are ours: they stand in by demand rank without being asked, and the reader says so. One unknown SKU among known ones is still an error (bad.csv).
  const foreign = await check("foreign.csv", "order,sku\nO1,TEA-1\n", {});
  assert.deepEqual([foreign.ok, Object.keys(foreign.mapping), foreign.warnings.some((w) => /None of your 1 SKUs is in this warehouse, so your products take the places of this warehouse's products: your best sellers the places of its best sellers/.test(w))], [true, ["TEA-1"], true]);
  assert.equal((await check("foreign_strict.csv", "order,sku\nO1,TEA-1\n", { skuMapping: "strict" })).ok, false);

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
  assert.match((await check("notice_only.csv", "안내문\n주문번호,수량\n1,1\n")).errors[0], /no order number column found/);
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

// What the five real files taught (docs/data/public-datasets.md): the headers, the oddities and the dates, rebuilt by hand with invented rows.
test("orders: returns left out and counted, quantities in the file's own number style, empty rows not blamed on the SKU", async () => {
  const check = (name, text, extra = {}) => use("check_orders", { orders: { file: file(name, text), ...extra } });
  // Online Retail: InvoiceNo/StockCode/InvoiceDate; a cancellation is an invoice "C..." with a negative quantity; a fee code is a SKU like any other.
  const retail = await check("retail.csv", "InvoiceNo,StockCode,Description,Quantity,InvoiceDate,UnitPrice,CustomerID,Country\n" +
    "900101,30001A,TEST ITEM ONE,6,2026-01-04 08:26:00,1.5,40001,Testland\n900101,30002,TEST ITEM TWO,3,2026-01-04 08:26:00,2,40001,Testland\n" +
    "C900105,D,Discount,-1,2026-01-04 09:41:00,9,40002,Testland\n900106,POST,POSTAGE,0,2026-01-04 09:50:00,1,40003,Testland\n900107,30003,TEST ITEM THREE,4,2026-01-04 09:55:00,3,,Testland\n");
  assert.deepEqual([retail.ok, retail.columns, retail.leftOut, retail.summary.orders, retail.summary.pairs], [true, { order: "InvoiceNo", sku: "StockCode", qty: "Quantity", time: "InvoiceDate" }, { negativeRows: 1, negativeUnits: 1, zeroRows: 1 }, 2, 13]);
  assert.ok(retail.warnings.some((w) => /^Left out: 1 rows with a negative quantity \(returns or cancellations; 1 units\) and 1 rows with quantity 0\.$/.test(w)));
  // Online Retail II names them Invoice/Price/Customer ID; Zenodo 14211836 has a date and no quantity; the Georgia Tech log has ORDER_ID/SKU/ACT_QTY/DT_START.
  assert.deepEqual((await check("retail2.csv", "Invoice,StockCode,Description,Quantity,InvoiceDate,Price,Customer ID,Country\n900201,30004,TEST ITEM FOUR,12,2026-01-04 07:45:00,1.5,40004,Testland\n")).columns, { order: "Invoice", sku: "StockCode", qty: "Quantity", time: "InvoiceDate" });
  const dated = await check("dateonly.csv", "Date,Order_Num,Product_ID,Address\n2023-11-29,1,AAA,A-1\n2023-11-29,1,BBB,A-2\n2023-11-29,2,CCC,A-3\n");
  assert.deepEqual([dated.ok, dated.columns, dated.summary.orders, dated.summary.pairs, dated.warnings.some((w) => /same time/.test(w))], [true, { order: "Order_Num", sku: "Product_ID", time: "Date" }, 2, 3, true]);
  // The pick log: a second header-like row, 12-hour clock dates written month first (decided by the 17th), the quantity picked (not requested).
  const LOG = "PICKER,DT_START,SKU,FROM_LOC,TO_LOC,ORDER_ID,ORDER_TYPE,ACT_QTY,REQ_QTY\nNAME_A,DT_START,NAME_B,NAME_C,TO_LOC,NAME_D,,ACT_QTY,ORIG_QTY\n";
  const log = await check("picklog.csv", LOG + "501,01/17/2017 06:23:27 AM,DC-1,7001,TRUCK,60001,normal,4,4\n502,01/17/2017 06:25:29 PM,A39,7002,TRUCK,60002,normal,1,3\n");
  assert.deepEqual([log.ok, log.columns, log.summary.orders, log.summary.pairs, log.summary.spanMin], [true, { order: "ORDER_ID", sku: "SKU", qty: "ACT_QTY", time: "DT_START" }, 2, 5, 722]);
  assert.ok(log.warnings.some((w) => /^Line 2 repeats the header row and was skipped\.$/.test(w)));
  assert.ok(log.warnings.some((w) => /^Dates like "01\/17\/2017 06:23:27 AM" were read month first, because the second number goes above 12 \(01\/17\/2017/.test(w)));
  // Dates that could be either way are refused with one sentence that names the way out, when two ways give different days; the option settles it, and the warning says which way was used.
  const flat = LOG + "501,01/10/2017 06:23:27 AM,DC-1,7001,TRUCK,60001,normal,4,4\n502,01/10/2017 07:25:29 AM,A39,7002,TRUCK,60002,normal,1,3\n";
  const either = LOG + "501,01/10/2017 06:23:27 AM,DC-1,7001,TRUCK,60001,normal,4,4\n502,10/01/2017 07:25:29 AM,A39,7002,TRUCK,60002,normal,1,3\n";
  const refused = await check("picklog_either.csv", either);
  assert.deepEqual([refused.ok, refused.errors.length, /day first or month first.*dateOrder: "dmy" or "mdy"/.test(refused.errors[0])], [false, 1, true]);
  // One date in the whole file (one day of a pick log): either way gives the same crews, so it is read, and the warning says how the day is named.
  const oneDay = await check("picklog_flat.csv", flat);
  assert.deepEqual([oneDay.ok, oneDay.warnings.some((w) => /^Dates like "01\/10\/2017 06:23:27 AM" were read month first, because the file has one date \(01\/10\/2017\).*as 10 January 2017/.test(w))], [true, true]);
  const { readOrders } = require("../lib/orders"), stub = { all: new Set(), face: new Set(["F1", "F2", "F3", "F4"]), demand: {} };
  const asDay = readOrders(flat, stub, { dateOrder: "dmy" }), asMonth = readOrders(flat, stub, { dateOrder: "mdy" });
  assert.deepEqual([asDay.ok, asMonth.ok, asDay.summary.spanMin, asDay.warnings.some((w) => /read day first, because as you asked/.test(w)), asMonth.warnings.some((w) => /read month first/.test(w))], [true, true, 62, true, true]);
  // Fewest days decides when no number goes above 12 but the dates are several; dots are written day first; 22.12.2026 and 22/12/2026 are day first by the 22.
  const few = readOrders("order,sku,date\nA,X,01/02/2026\nB,X,02/02/2026\nC,X,03/02/2026\n", stub);
  assert.deepEqual([few.ok, few.dateOrder, few.summary.spanMin], [true, "dmy", 2 * 1440]);
  assert.equal(readOrders("order,sku,date\nA,X,04.05.2026 10:00\nB,X,05.05.2026 11:00\n", stub).dateOrder, "dmy");
  assert.deepEqual(readOrders("order,sku,date\nA,X,22/12/2026 09:10\nB,X,23/12/2026 09:10\n", stub).summary.spanMin, 1440);
  assert.match(readOrders("order,sku,date\nA,X,22/12/2026\nB,X,12/22/2026\n", stub).errors[0], /mixes day-first and month-first/);
  const { dayOf } = require("../lib/csv");
  assert.deepEqual([dayOf("12/22/2026 09:10 AM", "mdy"), dayOf("22/12/2026", "dmy"), dayOf("2026.5.3 10:00"), dayOf("22/12/2026"), dayOf("31/02/2026", "dmy"), dayOf("09:10")], ["2026-12-22", "2026-12-22", "2026-05-03", null, null, null]);

  // Quantities: the file's separator decides whether "1,0" is a decimal. A whole decimal is a whole number; anything else is the row's own error, with its line.
  const semi = await check("semi.csv", "order;sku;qty\nA;X;1,0\nA;Y;2.0\nB;X;1.000,0\nB;Y;3\n");
  assert.deepEqual([semi.ok, semi.summary.pairs], [true, 1 + 2 + 1000 + 3]);
  const unclear = await check("semi_bad.csv", "order;sku;qty\nA;X;1.000\nA;Y;1.000,5\nA;Z;x\nA;W;1,5\n");
  assert.deepEqual([unclear.ok, unclear.errors.map((e) => e.slice(0, 6))], [false, ["line 2", "line 3", "line 4", "line 5"]]);
  assert.match(unclear.errors[0], /thousands mark or a decimal one/);
  const commas = await check("comma_bad.csv", 'order,sku,qty\nA,X,"1,0"\nA,Y,2.0\n');
  assert.deepEqual([commas.ok, commas.errors.length, /^line 2: quantity "1,0"/.test(commas.errors[0])], [false, 1, true]);
  // Empty order or SKU is that row's error and the row does not go on to "is not in this warehouse".
  const holes = await check("holes.csv", "order,sku,qty\n,X,1\nA,,1\nB,Y,1\n", { skuMapping: "strict" });
  assert.deepEqual(holes.errors.filter((e) => /not in this warehouse/.test(e)).length, 1);
  assert.deepEqual(holes.errors.slice(0, 2), ["line 2: order is empty", "line 3: sku is empty"]);
  assert.ok(!holes.errors.some((e) => /""/.test(e)));
});

test("orders: 50,000 rows read in under a few seconds, and a bigger file is refused with what to do", async () => {
  const { parse } = require("../lib/csv"), { readOrders } = require("../lib/orders"), stub = { all: new Set(), face: new Set(Array.from({ length: 3000 }, (_, i) => "F" + i)), demand: {} };
  const line = (i) => `O${Math.floor(i / 3)},S${i % 2500},1,2026-11-02 ${String(8 + Math.floor(i / 20000)).padStart(2, "0")}:${String(Math.floor(i / 340) % 60).padStart(2, "0")}\n`;
  let text = "order,sku,qty,time\n";
  for (let i = 0; i < 50000; i++) text += line(i);
  const t0 = process.hrtime.bigint(), parsed = parse(text), t1 = process.hrtime.bigint(), read = readOrders(text, stub), t2 = process.hrtime.bigint();
  assert.deepEqual([parsed.rows.length, read.ok, read.summary.pairs], [50000, true, 50000]);
  const parseMs = Number(t1 - t0) / 1e6, readMs = Number(t2 - t1) / 1e6;
  assert.ok(parseMs < 3000 && readMs < 5000, `parse ${parseMs.toFixed(0)} ms, readOrders ${readMs.toFixed(0)} ms`);
  const big = readOrders(text + line(50000), stub);
  assert.deepEqual([big.ok, big.waves.length, /50001 units.*up to 50000 per file.*Keep the rows of one day/.test(big.errors[0])], [false, 0, true]);
});

// A workbook in a few lines: a zip with the parts the reader needs (the reader does not check CRCs, so they are left 0).
const zipOf = (parts) => {
  const zlib = require("node:zlib"), locals = [], central = [];
  let offset = 0;
  for (const { name, data, declared } of parts) {
    const raw = Buffer.from(data), packed = zlib.deflateRawSync(raw), nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30), cd = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(packed.length, 20); cd.writeUInt32LE(declared ?? raw.length, 24); cd.writeUInt16LE(nameBuf.length, 28); cd.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, packed); central.push(cd, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(parts.length, 8); end.writeUInt16LE(parts.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
};
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const workbook = (sheets, { date1904 = false, shared = [], sharedDeclared, extra = [] } = {}) => zipOf([
  { name: "xl/workbook.xml", data: `<?xml version="1.0"?><workbook ${NS}><workbookPr${date1904 ? ' date1904="1"' : ""}/><sheets>${sheets.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>` },
  { name: "xl/_rels/workbook.xml.rels", data: `<Relationships>${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="x" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>` },
  { name: "xl/sharedStrings.xml", data: `<sst ${NS}>${shared.map((t) => `<si>${t}</si>`).join("")}</sst>`, declared: sharedDeclared },
  { name: "xl/styles.xml", data: `<styleSheet ${NS}><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd\\ hh:mm"/><numFmt numFmtId="165" formatCode="0.00&quot;d&quot;"/></numFmts>` +
    `<cellXfs count="5"><xf numFmtId="0"/><xf numFmtId="22"/><xf numFmtId="164"/><xf numFmtId="14"/><xf numFmtId="165"/></cellXfs></styleSheet>` },
  ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: `<worksheet ${NS}><sheetData>${s.rows}</sheetData></worksheet>`, declared: s.declared })), ...extra]);
const cell = (ref, v, { t, s } = {}) => `<c r="${ref}"${t ? ` t="${t}"` : ""}${s !== undefined ? ` s="${s}"` : ""}><v>${v}</v></c>`;
const textCell = (ref, v) => `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;

test("xlsx: the first sheet with an order and a SKU column is read, with dates, strings, numbers and gaps as the sheet shows them", async () => {
  const { readTextInfo } = require("../lib/spec"), { serialText, toCsv } = require("../lib/xlsx");
  const shared = ["<t>Notes only</t>", "<t>InvoiceNo</t>", "<t>StockCode</t>", "<t>Quantity</t>", "<t>InvoiceDate</t>", '<t>A&amp;B &#233;</t><rPh sb="0" eb="1"><t>phonetic</t></rPh>', "<t>30001A</t>", '<r><t>CAN</t></r><r><t>DLE</t></r>'];
  const bytes = workbook([
    { name: "Notes", rows: `<row r="1">${cell("A1", 0, { t: "s" })}</row>` },
    { name: "Orders & more", rows: `<row r="1">${cell("A1", 1, { t: "s" })}${cell("B1", 2, { t: "s" })}${cell("C1", 3, { t: "s" })}${cell("D1", 4, { t: "s" })}</row>` +
      `<row r="2">${cell("A2", 900101)}${cell("B2", 6, { t: "s" })}${cell("C2", 6)}${cell("D2", 40882.5, { s: 1 })}</row>` +
      `<row r="3">${textCell("A3", "C900105")}${cell("B3", "POST", { t: "str" })}${cell("C3", "-1")}${cell("D3", 40882.75, { s: 2 })}</row>` +
      `<row r="4">${cell("A4", 900102)}${cell("B4", 5, { t: "s" })}${cell("C4", "2.0")}${cell("D4", 40882, { s: 3 })}</row>` +
      `<row r="5">${cell("A5", 900103)}${cell("B5", 7, { t: "s" })}${cell("C5", "2.5499999999999998", { s: 4 })}${cell("D5", 40882.5, { s: 1 })}${cell("E5", 1, { t: "b" })}</row>` +
      `<row r="7">${cell("D7", 40883.25, { s: 1 })}${cell("C7", 3)}${cell("A7", 900104)}${textCell("B7", "X")}</row><row r="9"/>` },
  ], { shared });
  const read = toCsv(bytes, (cells) => cells.includes("InvoiceNo"));
  assert.deepEqual([read.sheet, read.sheets], ["Orders & more", ["Notes", "Orders & more"]]);
  assert.equal(read.text, "InvoiceNo,StockCode,Quantity,InvoiceDate\n900101,30001A,6,2011-12-05 12:00:00\nC900105,POST,-1,2011-12-05 18:00:00\n900102,A&B é,2,2011-12-05\n" +
    "900103,CANDLE,2.55,2011-12-05 12:00:00,TRUE\n900104,X,3,2011-12-06 06:00:00\n");
  // Through the lab: the file is read like any CSV, and says which sheet it took.
  fs.writeFileSync(path.join(home, "orders.xlsx"), bytes);
  const info = readTextInfo("orders.xlsx", home);
  assert.deepEqual([info.encoding, /Read the sheet "Orders & more" of an Excel workbook \(not read: Notes\)/.test(info.note)], [null, true]);
  const checked = await use("check_orders", { orders: { file: "orders.xlsx" } });
  assert.deepEqual([checked.errors.map((x) => x.replace(/ \(a quantity with decimals.*$/, "")), checked.leftOut.negativeRows, checked.columns.sku], [['line 5: quantity "2.55" must be a whole number from 1 to 1000'], 1, "StockCode"]);
  assert.match(checked.errors[0], /a quantity with decimals is a weight, a length or a volume, not a number of pieces/); // the one row of the sheet that is wrong, with its line
  // Dates: the 1900 system (with its missing 29 February) and the 1904 system, rounded to the second, in UTC whatever the machine's zone.
  assert.deepEqual([serialText(45000.5, false), serialText(0.5, false), serialText(1, false), serialText(59, false), serialText(61, false), serialText(1.25, true), serialText(0, true), serialText(45000.000011574, false)],
    ["2023-03-15 12:00:00", "12:00:00", "1900-01-01", "1900-02-28", "1900-03-01", "1904-01-02 06:00:00", "1904-01-01", "2023-03-15 00:00:01"]);
  const one4 = toCsv(workbook([{ name: "S", rows: `<row r="1">${textCell("A1", "order")}${textCell("B1", "sku")}${textCell("C1", "when")}</row><row r="2">${textCell("A2", "1")}${textCell("B2", "X")}${cell("C2", 40000, { s: 3 })}</row>` }], { date1904: true }), () => true);
  assert.equal(one4.text.split("\n")[1], "1,X,2013-07-07"); // 40000 days after 1904-01-01 (the 1900 system would say 2009-07-06)
  // No sheet with the columns: the first sheet goes through so the order reader can say what its header lacks.
  assert.equal(toCsv(workbook([{ name: "Only", rows: `<row r="1">${textCell("A1", "name")}</row>` }]), () => false).sheet, "Only");
});

test("xlsx: bad workbooks are refused with one sentence each: too big, a lying size, entities, a password, an old file, not a workbook", async () => {
  const { toCsv, LIMITS } = require("../lib/xlsx"), orders = `<row r="1">${textCell("A1", "order")}${textCell("B1", "sku")}</row>`, ok = () => true;
  // A part whose directory entry claims more than the bound, and one whose entry claims little but unpacks to more (a zip bomb).
  assert.throws(() => toCsv(workbook([{ name: "S", rows: orders, declared: 300 * 2 ** 20 }]), ok), /the sheet "S" is 300 MB unpacked; this tool reads up to 256 MB .*Keep the rows of one period/);
  const bomb = workbook([{ name: "Bomb", rows: "<row r=\"1\"/>" + " ".repeat(LIMITS.part + 4096), declared: 1000 }]);
  assert.ok(bomb.length < 400000, "the test file stays small");
  assert.throws(() => toCsv(bomb, ok), /the sheet "Bomb" is more than 256 MB unpacked/);
  // The same bound holds for the other parts, and the sentence names the part instead of staying blank.
  assert.throws(() => toCsv(workbook([{ name: "S", rows: orders }], { shared: ["<t>x</t>"], sharedDeclared: 300 * 2 ** 20 }), ok), /the part "xl\/sharedStrings\.xml" of the workbook is 300 MB unpacked; this tool reads up to 256 MB of a part/);
  // A big first sheet does not stop a small second sheet that has the columns.
  assert.equal(toCsv(workbook([{ name: "Big", rows: orders, declared: 300 * 2 ** 20 }, { name: "Small", rows: orders }]), ok).sheet, "Small");
  // A part nobody reads is never opened, so a DOCTYPE in it does not matter; one in a part that is read is refused.
  assert.equal(toCsv(workbook([{ name: "S", rows: orders }], { extra: [{ name: "xl/theme.xml", data: "<!DOCTYPE x [<!ENTITY a SYSTEM \"file:///etc/passwd\">]><x>&a;</x>" }] }), ok).sheet, "S");
  assert.throws(() => toCsv(zipOf([{ name: "xl/workbook.xml", data: `<!DOCTYPE w [<!ENTITY a "b">]><workbook ${NS}><sheets/></workbook>` }]), ok), /document type or entity declaration/);
  const locked = Buffer.concat([Buffer.from("d0cf11e0a1b11ae1", "hex"), Buffer.alloc(64), Buffer.from("EncryptedPackage", "utf16le")]);
  assert.throws(() => toCsv(locked, ok), /password protected.*remove the password.*CSV UTF-8/);
  assert.throws(() => toCsv(Buffer.concat([Buffer.from("d0cf11e0a1b11ae1", "hex"), Buffer.alloc(64)]), ok), /old Excel file \(\.xls\)/);
  assert.throws(() => toCsv(zipOf([{ name: "word/document.xml", data: "<w/>" }]), ok), /not an Excel workbook/);
  assert.throws(() => toCsv(zipOf([{ name: "xl/workbook.bin", data: "x" }]), ok), /binary Excel workbook \(\.xlsb\)/);
  assert.throws(() => toCsv(Buffer.from("504b0304" + "00".repeat(40), "hex"), ok), /not a readable zip file/);
  // The same through the file path the tools use.
  fs.writeFileSync(path.join(home, "locked.xlsx"), locked);
  await refuses(use("check_orders", { orders: { file: "locked.xlsx" } }), /password protected/);
});

test("xlsx: sheets with the same header (a year each) are read one after the other, a sheet with another header is not", async () => {
  const { toCsv } = require("../lib/xlsx"), { readTextInfo } = require("../lib/spec");
  const head = `<row r="1">${textCell("A1", "order")}${textCell("B1", "sku")}${textCell("C1", "qty")}</row>`, one = (r, o, q) => `<row r="${r}">${textCell("A" + r, o)}${textCell("B" + r, "X")}${cell("C" + r, q)}</row>`;
  const bytes = workbook([{ name: "Year A", rows: head + one(2, "1", 2) }, { name: "Year B", rows: head + one(2, "2", 3) + one(3, "3", 1) },
    { name: "Other", rows: `<row r="1">${textCell("A1", "name")}${textCell("B1", "sku")}${textCell("C1", "qty")}</row>${one(2, "9", 9)}` }, { name: "Notes", rows: "<row r=\"1\"/>" }]);
  const read = toCsv(bytes, (cells) => cells.includes("order"));
  assert.deepEqual([read.text, read.read, read.sheets], ["order,sku,qty\n1,X,2\n2,X,3\n3,X,1\n", ["Year A", "Year B"], ["Year A", "Year B", "Other", "Notes"]]);
  fs.writeFileSync(path.join(home, "years.xlsx"), bytes);
  assert.match(readTextInfo("years.xlsx", home).note, /Read the sheets "Year A" and "Year B" of an Excel workbook one after the other \(same columns\); check that they are not copies of each other \(not read: Other, Notes\)/);
});

test("orderDay: a month with one busy day gives the day, the normal day and what to say about both", () => {
  const { splitDays } = require("../lib/orderDay"), { readOrders } = require("../lib/orders");
  const stub = { all: new Set(), face: new Set(["A", "B", "C"]), demand: {} };
  // Each order has its rows under one number.
  let text = "order,sku,qty,time\n", n = 0;
  for (let d = 1; d <= 30; d++) for (let o = 0; o < (d === 12 ? 12 : 2 + (d % 3)); o++) { n++; for (const sku of d === 12 ? ["A", "B", "C"] : ["A", "B"]) text += `N${n},${sku},1,2027-03-${String(d).padStart(2, "0")} ${String(8 + (o % 8)).padStart(2, "0")}:15\n`; }
  const r = splitDays(text);
  assert.deepEqual([r.ok, r.days.length, r.busiest, r.chosen.day, r.chosen.orders, r.chosen.lines, r.chosen.units], [true, 30, "2027-03-12", "2027-03-12", 12, 36, 36]);
  assert.equal(r.days[0].day, "2027-03-01"); assert.equal(r.days[0].units, 2 * 3); // 1 % 3 = 1 → 3 orders of 2 lines
  assert.ok(r.normal !== "2027-03-12" && r.shares.normalOfBusiest > 0.1 && r.shares.normalOfBusiest < 0.5, `normal ${r.normal} ${r.shares.normalOfBusiest}`);
  assert.match(r.notes[0], /The file has orders on 30 days \(2027-03-01 to 2027-03-30\)\. This is your busiest day, 2027-03-12: 36 units in 12 orders; a normal day \(2027-03-\d\d, the middle one\) has \d+ % of its units\./);
  assert.match(r.notes[1], /2027-03-12 stands out: it has \d\.\d times the units of the next busiest day/);
  // The rows go on as they are: only the orders of that day, whole, and the reader takes them.
  assert.equal(r.changed, true);
  const read = readOrders(r.text, stub);
  assert.deepEqual([read.ok, read.summary.pairs, read.summary.orders], [true, 36, 12]);
  // The normal day, and a day given.
  const normal = splitDays(text, { which: "normal" });
  assert.deepEqual([normal.chosen.day === r.normal, normal.chosen.by, /This is a normal day \(the middle one\), 2027-03-\d\d: \d+ units in \d+ orders, \d+ % of your busiest day, 2027-03-12, with 36 units\./.test(normal.notes[0])], [true, "normal", true]);
  const given = splitDays(text, { day: "2027-03-05" });
  assert.deepEqual([given.chosen.day, given.chosen.by, /the day you gave/.test(given.notes[0])], ["2027-03-05", "given", true]);
  const missing = splitDays(text, { day: "2027-04-01" });
  assert.deepEqual([missing.ok, /the file has no orders on 2027-04-01; its days are 2027-03-01, 2027-03-02/.test(missing.errors[0])], [false, true]);
  assert.throws(() => splitDays(text, { which: "tomorrow" }), /which must be/);
});

test("orderDay: the day of work: times round the clock wait at the start, a cutoff moves orders to the next day, none lost or doubled", () => {
  const { splitDays } = require("../lib/orderDay");
  const lines = (t) => t.replace(/\r/g, "").replace(/(\d\d:\d\d):00\b/g, "$1").trim().split("\n"); // 08:00 and 08:00:00 are read as the same minute
  const ex = fs.readFileSync(path.join(__dirname, "../../src/ask/examples/footwear-2023-01-12.csv"), "utf8");
  // The bundled example looks like a working day (07:36 to 11:30): nothing changes, not a byte.
  const plain = splitDays(ex);
  assert.deepEqual([plain.changed, plain.text === ex, plain.origin, plain.workday.roundTheClock, plain.workday.start, plain.workday.cutoff], [false, true, 456, false, null, null]);
  // The same orders placed round the clock (as webshop.csv: 07:36 -> 00:10, 11:30 -> 23:40) give the engine the rows it gets when all of them wait at 08:00.
  const round = splitDays(ex.replace(/ 07:3\d/g, " 00:10").replace(/ 11:(29|30)/g, " 23:40")), waiting = ex.replace(/ (07:3\d|11:29|11:30)/g, " 08:00");
  assert.deepEqual([round.workday.roundTheClock, round.workday.assumed, round.workday.start, round.workday.cutoff, round.workday.carried, round.origin], [true, { start: true, cutoff: true }, 480, 480, 59, 480]);
  assert.deepEqual(lines(round.text), lines(waiting));
  // Moving every order placed before the start to any earlier time changes nothing.
  for (const early of ["06:30", "03:00", "00:01"]) {
    const moved = splitDays(ex.replace(/ 07:3\d/g, ` ${early}`), { start: 480 });
    assert.deepEqual([lines(moved.text), moved.origin, moved.workday.roundTheClock], [lines(splitDays(ex, { start: 480 }).text), 480, false], early);
  }
  // A file cut by calendar day: five days, orders at 09:00, 14:00 and 16:30.
  let week = "order,sku,qty,time\n", n = 0;
  for (let d = 1; d <= 5; d++) for (const t of ["09:00", "14:00", "16:30"]) { n++; week += `N${n},A,1,2027-03-0${d} ${t}\nN${n},B,2,2027-03-0${d} ${t}\n`; }
  const days = (r) => r.days.map((d) => [d.day, d.orders, d.units]);
  // A cutoff at midnight changes nothing.
  const cal = splitDays(week), midnight = splitDays(week, { cutoff: 0 });
  assert.deepEqual(days(midnight), days(cal));
  for (const d of cal.days) assert.equal(splitDays(week, { day: d.day, cutoff: 1440 }).text, splitDays(week, { day: d.day }).text, d.day);
  // A cutoff at 15:00: the 16:30 orders go out the next day (the last one's makes a day of its own), every order once.
  const cut = splitDays(week, { cutoff: 900 });
  assert.deepEqual(days(cut), [["2027-03-01", 2, 6], ["2027-03-02", 3, 9], ["2027-03-03", 3, 9], ["2027-03-04", 3, 9], ["2027-03-05", 3, 9], ["2027-03-06", 1, 3]]);
  assert.equal(cut.days.reduce((s, d) => s + d.orders, 0), 15);
  const tue = splitDays(week, { cutoff: 900, day: "2027-03-02" });
  assert.deepEqual([tue.origin, tue.workday.carried, lines(tue.text).slice(1).map((l) => l.split(",")[3])], [540, 1, ["2027-03-02 09:00", "2027-03-02 09:00", "2027-03-02 09:00", "2027-03-02 09:00", "2027-03-02 14:00", "2027-03-02 14:00"]]);
  // One day with a cutoff: the late orders stand for last evening's and wait at the start; the day keeps every order.
  const one = splitDays("order,sku,qty,time\n1,A,1,2027-03-01 09:00\n2,A,1,2027-03-01 16:30\n", { cutoff: 900, start: 480 });
  assert.deepEqual([one.days.map((d) => d.orders), one.workday.carried, one.origin, lines(one.text).slice(1)], [[2], 1, 480, ["1,A,1,2027-03-01 09:00", "2,A,1,2027-03-01 08:00"]]);
  // The line: more than 5 % of the orders between 22:00 and 06:00. One of 20 at night is a working day; two of 20 are round the clock.
  const share = (k) => splitDays("order,sku,qty,time\n" + Array.from({ length: 20 }, (_, i) => `${i},A,1,2027-03-01 ${i < k ? "23:00" : "10:00"}`).join("\n") + "\n").workday;
  assert.deepEqual([share(1).roundTheClock, share(1).nightPct, share(2).roundTheClock, share(2).nightPct], [false, 5, true, 10]);
});

test("orderDay: month-first dates over two days, an order over midnight, a first day half there, times before the start", () => {
  const { splitDays } = require("../lib/orderDay");
  // Month first and nothing above 12: the reader takes the reading that gives the short span; the answer carries its warning, not a stretched 31-day run.
  const amb = splitDays("order,sku,qty,time\n1,A,1,03/04/2027 08:00\n2,A,1,03/05/2027 09:00\n3,A,2,03/05/2027 10:00\n");
  assert.deepEqual([amb.ok, amb.dateOrder, amb.days.map((d) => d.day), /read month first, because no number goes above 12/.test(amb.warnings[0])], [true, "mdy", ["2027-03-04", "2027-03-05"], true]);
  assert.deepEqual(splitDays("order,sku,qty,time\n1,A,1,03/04/2027 08:00\n2,A,1,03/05/2027 09:00\n", { dateOrder: "dmy" }).days.map((d) => d.day), ["2027-04-03", "2027-05-03"]);
  assert.deepEqual(splitDays("order,sku,qty,time\n1,A,1,13/03/2027 08:00\n2,A,1,14/03/2027 09:00\n").days.map((d) => d.day), ["2027-03-13", "2027-03-14"]);
  // An order that runs over midnight belongs to the day of its last row, whole; the clock goes on past 24:00 in its times.
  const over = splitDays("order,sku,qty,time\n1,A,1,2027-03-01 09:00\n2,A,1,2027-03-01 23:50\n2,B,1,2027-03-02 00:10\n3,A,1,2027-03-02 09:00\n3,B,1,2027-03-02 09:30\n3,C,1,2027-03-02 10:00\n", { day: "2027-03-02" });
  assert.deepEqual([over.days.map((d) => [d.day, d.orders, d.lines, d.units]), over.chosen.lines], [[["2027-03-01", 1, 1, 1], ["2027-03-02", 2, 5, 5]], 5]);
  assert.match(over.text, /^order,sku,qty,time\n2,A,1,2027-03-01 23:50:00\n2,B,1,2027-03-02 00:10:00\n3,A,1,2027-03-02 09:00:00\n/);
  assert.equal(over.origin, 10); // an order arrives with its last row (00:10), as the reader counts it, so the run starts at the earliest such arrival
  // A first day that is only half there (the file starts at noon): the normal day does not use it, nor the last day.
  let half = "order,sku,qty,time\n";
  const day = (d, orders, h) => { for (let o = 0; o < orders; o++) half += `${d}-${o},A,1,2027-03-${d} ${String(h + (o % 4)).padStart(2, "0")}:00\n`; };
  day("01", 1, 12); day("02", 10, 8); day("03", 12, 8); day("04", 8, 8); day("05", 30, 8); day("06", 9, 8);
  const h = splitDays(half);
  assert.deepEqual([h.busiest, h.normal, h.shares.normalOfBusiest], ["2027-03-05", "2027-03-02", 10 / 30]); // days 2 to 5 have 10, 12, 8 and 30 units: the lower middle of 8, 10, 12, 30 is 10
});

test("orderDay: before the start moved to the start, clock times only, no dates, dates only, and what the answer says when the day is too big", () => {
  const { splitDays } = require("../lib/orderDay"), { readOrders } = require("../lib/orders");
  const stub = { all: new Set(), face: new Set(["A", "B"]), demand: {} };
  // Orders before the start move to it (the clock of the first order stays the start), and the change is counted.
  const early = splitDays("order,sku,qty,time\n1,A,1,2027-03-01 06:30\n2,B,2,2027-03-01 09:00\n3,A,1,2027-03-02 07:00\n4,A,1,2027-03-02 10:00\n", { day: "2027-03-01", start: 8 * 60 });
  assert.deepEqual([early.ok, early.clamped, early.origin, early.changed], [true, 1, 480, true]);
  assert.match(early.text, /\n1,A,1,2027-03-01 08:00\n2,B,2,2027-03-01 09:00:00\n$/);
  assert.equal(readOrders(early.text, stub).waves.length > 0, true);
  // One day, no start: nothing changes, the text is the file's own and the origin is the clock of the first order.
  const same = splitDays("order,sku,qty,time\n1,A,1,2027-03-01 09:00\n2,B,2,2027-03-01 10:30\n");
  assert.deepEqual([same.changed, same.days.length, same.chosen, same.origin, same.notes], [false, 1, null, 9 * 60, []]);
  // Clock times only: no day to choose; before-start orders are moved as well.
  const clock = splitDays("order,sku,qty,time\n1,A,1,06:30\n2,B,2,09:00\n", { start: 7 * 60 });
  assert.deepEqual([clock.days.length, clock.clamped, clock.origin, clock.changed, clock.notes], [0, 1, 420, true, []]);
  // Dates only: no clock to move, the pickers' start stays what was asked.
  const dateOnly = splitDays("order,sku,qty,time\n1,A,1,2027-03-01\n2,B,2,2027-03-02\n3,A,1,2027-03-02\n", { start: 8 * 60 });
  assert.deepEqual([dateOnly.dateOnly, dateOnly.clamped, dateOnly.origin, dateOnly.chosen.day], [true, 0, 480, "2027-03-02"]);
  // No time column: nothing to cut; a day asked for is refused in a sentence.
  const none = splitDays("order,sku,qty\n1,A,1\n2,B,2\n");
  assert.deepEqual([none.ok, none.hasTime, none.changed, none.days.length], [true, false, false, 0]);
  const asked = splitDays("order,sku,qty\n1,A,1\n", { day: "2027-03-01" });
  assert.deepEqual([asked.ok, /day needs a time column with dates/.test(asked.errors[0])], [false, true]);
  // A day over what the engine takes: says so with the days that fit; "largest" takes the busiest that fits and says it skipped one.
  let huge = "order,sku,qty,time\n";
  for (let i = 0; i < 50001; i++) huge += `big${i},A,1,2027-03-02 ${String(8 + (i % 8)).padStart(2, "0")}:00\n`; // 50,001 rows: one more than a day the engine takes
  huge += "s1,A,5,2027-03-01 09:00\ns2,A,7,2027-03-03 09:00\ns3,A,3,2027-03-03 10:00\n";
  const tooBig = splitDays(huge);
  assert.match(tooBig.errors[0], /2027-03-02 has 50001 rows \(each row is one visit; 50001 units\); this tool takes up to 50000 rows in a day\. Days that fit: 2027-03-03 \(2 rows\), 2027-03-01 \(1 row\); ask for one of them with day\./);
  assert.equal(splitDays(huge, { countBy: "units" }).ok, false); // counted in units the day is over as well
  const largest = splitDays(huge, { which: "largest" });
  assert.deepEqual([largest.ok, largest.chosen.day, largest.chosen.by], [true, "2027-03-03", "largest"]);
  assert.match(largest.notes[0], /Your busiest day, 2027-03-02, has 50001 units in 50001 rows, more than the 50000 rows this tool takes in a day; this is the busiest day that fits, 2027-03-03: 10 units in 2 orders\./);
  // Few days: no normal day and no "stands out" (a file of 2 to 4 days has no middle); the notes say so, with singular words for 1.
  const two = splitDays("order,sku,qty,time\n1,A,1,2027-03-01 09:00\n2,A,1,2027-03-02 09:00\n3,A,1,2027-03-02 10:00\n");
  assert.deepEqual([two.normal, two.shares, two.notes.length, two.chosen.day], [null, null, 1, "2027-03-02"]);
  assert.equal(two.notes[0], "The file has orders on 2 days (2027-03-01 to 2027-03-02). This is your busiest day, 2027-03-02: 2 units in 2 orders. 2 days are too few to say what a normal day is (it takes at least 5), so only the busiest day is answered.");
  assert.equal(splitDays("order,sku,qty,time\n1,A,1,2027-03-01 09:00\n2,A,1,2027-03-02 09:00\n", { day: "2027-03-01" }).notes[0], "The file has orders on 2 days (2027-03-01 to 2027-03-02). This is the day you gave, 2027-03-01: 1 unit in 1 order; your busiest day is 2027-03-01 with 1 unit. 2 days are too few to say what a normal day is (it takes at least 5), so only the busiest day is answered.");
  const noNormal = splitDays("order,sku,qty,time\n1,A,1,2027-03-01 09:00\n2,A,1,2027-03-02 09:00\n", { which: "normal" });
  assert.deepEqual([noNormal.ok, /too few to say what a normal day is \(it takes at least 5\)/.test(noNormal.errors[0])], [false, true]);
  const four = splitDays(["order,sku,qty,time", ...[1, 2, 3, 4].flatMap((d) => Array.from({ length: d === 4 ? 9 : 1 }, (_, i) => `${d}-${i},A,1,2027-03-0${d} 09:00`))].join("\n") + "\n");
  assert.deepEqual([four.normal, four.notes.length], [null, 1]); // 9 against 1 is nine times, and still no "stands out" with 4 days
  const five = splitDays(["order,sku,qty,time", ...[1, 2, 3, 4, 5].flatMap((d) => Array.from({ length: d === 4 ? 9 : 2 }, (_, i) => `${d}-${i},A,1,2027-03-0${d} 09:00`))].join("\n") + "\n");
  assert.deepEqual([five.normal, five.notes.length, /stands out: it has 4\.5 times/.test(five.notes[1])], ["2027-03-03", 2, true]);
  // Orders with a clock time and no date: with one day they are that day's; with several they belong to none, and the note says they are left out, with their units.
  const mixed = "order,sku,qty,time\n1,A,2,2027-03-01 09:00\n2,A,1,2027-03-02 09:00\n3,A,3,2027-03-02 10:00\n4,A,4,11:30\n4,B,1,11:45\n5,B,6,09:15\n";
  const m = splitDays(mixed);
  assert.deepEqual([m.undated, m.chosen.day, m.chosen.units, /^order,sku,qty,time\n2,A,1,.*\n3,A,3,.*\n$/.test(m.text)], [{ orders: 2, units: 11 }, "2027-03-02", 4, true]);
  assert.equal(m.notes.at(-1), "2 orders (11 units) have a clock time but no date, so they belong to no day; they are left out of 2027-03-02.");
  const m1 = splitDays("order,sku,qty,time\n1,A,2,2027-03-01 09:00\n4,A,4,11:30\n");
  assert.equal(m1.notes.at(-1), "1 order (4 units) has a clock time but no date; it is counted with the file's one day.");
  assert.equal(m1.changed, false);
  // A row above 1000 units in the day chosen is named by its line; elsewhere in the file it does not stop the other days.
  const wholesale = splitDays("order,sku,qty,time\n1,A,5,2027-03-01 09:00\n2,A,2400,2027-03-02 09:00\n3,A,4,2027-03-03 09:00\n", { day: "2027-03-03" });
  assert.deepEqual([wholesale.ok, wholesale.days.map((d) => d.fits)], [true, [true, false, true]]);
  const wsDay = splitDays("order,sku,qty,time\n1,A,5,2027-03-01 09:00\n2,A,2400,2027-03-02 09:00\n", { day: "2027-03-02" });
  assert.match(wsDay.errors[0], /2027-03-02 has 1 row with more than 1000 units in one line \(line 3\)/);
});

test("check_orders: a file of several days is cut to a day, over 50,000 rows in the file do not refuse it, and the days are listed", async () => {
  let text = "order,sku,qty,time\n";
  for (let i = 0; i < 50001; i++) text += `W${i},AAA,1,2027-03-01 ${String(8 + (i % 8)).padStart(2, "0")}:00\n`;
  text += "S1,BBB,2,2027-03-02 09:00\nS2,AAA,1,2027-03-02 10:00\nS3,BBB,5,2027-03-03 09:00\n";
  const by = (extra) => use("check_orders", { orders: { file: file("several.csv", text), skuMapping: "by-demand" }, ...extra });
  const a = await by({});
  assert.deepEqual([a.ok, a.days.count, a.days.chosen.day, a.days.chosen.by, a.summary.pairs, a.days.list.map((d) => d.fits)], [true, 3, "2027-03-03", "largest", 5, [false, true, true]]);
  assert.match(a.days.notes[0], /Your busiest day, 2027-03-01, has 50001 units in 50001 rows, more than the 50000 rows this tool takes in a day; this is the busiest day that fits, 2027-03-03: 5 units in 1 order\./);
  const busiest = await by({ which: "busiest" });
  assert.deepEqual([busiest.ok, /2027-03-01 has 50001 rows.*Days that fit: 2027-03-03 \(1 row\), 2027-03-02 \(2 rows\)/.test(busiest.errors[0])], [false, true]);
  const asked = await by({ day: "2027-03-02" });
  assert.deepEqual([asked.ok, asked.summary.pairs, asked.days.chosen.by], [true, 3, "given"]);
  assert.equal((await by({ day: "2027-04-01" })).ok, false);
});

test("crewDays: a file of several days is answered for a normal day and for the busiest, in words, without an engine", () => {
  const { plan, secondQuestion, headline, joinText } = require("../lib/crewDays"), { splitDays } = require("../lib/orderDay"), { nextTrials } = require("../lib/crew");
  const month = (units, fits = units.map(() => true)) => ({ days: units.map((u, i) => ({ day: `2027-03-${String(i + 1).padStart(2, "0")}`, orders: 2, lines: 4, units: u, fits: fits[i] })) });
  const withNormal = (m) => { const r = splitDays("order,sku,qty,time\n" + m.days.map((d) => `o${d.day},A,${d.units},${d.day} 09:00`).join("\n") + "\n"); return { ...m, normal: r.normal, busiest: r.busiest }; };
  // Six days: the normal day is the middle of the four inside days, the busiest the biggest.
  const six = withNormal(month([500, 900, 1200, 3000, 1000, 700]));
  assert.deepEqual(plan(six).asks.map((a) => [a.role, a.day, a.units]), [["normal", "2027-03-05", 1000], ["busiest", "2027-03-04", 3000]]);
  // 2 to 4 days: the busiest only, and the reason. One day, none: nothing to choose.
  const four = withNormal(month([500, 900, 1200, 3000]));
  assert.deepEqual([plan(four).reason, plan(four).asks.map((a) => a.role), plan(withNormal(month([5]))).asks, plan(withNormal(month([5]))).reason], ["few", ["busiest"], [], "single"]);
  // day or which asks for one; a day not in the file, or a normal day of 3 days, is said.
  assert.deepEqual([plan(six, { day: "2027-03-02" }).asks.map((a) => a.role), plan(six, { which: "normal" }).asks.map((a) => a.day), plan(six, { which: "busiest" }).asks.map((a) => a.day)], [["given"], ["2027-03-05"], ["2027-03-04"]]);
  assert.match(plan(six, { day: "2027-04-01" }).error, /no orders on 2027-04-01/);
  assert.match(plan(four, { which: "normal" }).error, /too few to say what a normal day is \(it takes at least 5\)/);
  // The busiest day is above what the engine takes: the largest that fits is answered; none fits: an error; a normal day that does not fit: the busiest only.
  const big = withNormal(month([500, 900, 1200, 90000, 1000, 700], [true, true, true, false, true, true]));
  assert.deepEqual(plan(big).asks.map((a) => [a.role, a.day]), [["normal", "2027-03-05"], ["busiest", "2027-03-03"]]);
  assert.match(plan(withNormal(month([60000, 70000], [false, false]))).error, /no day of the file fits/);
  assert.deepEqual([plan({ ...six, normal: "2027-03-05", days: six.days.map((d) => ({ ...d, fits: d.day !== "2027-03-05" })) }).reason], ["normal-too-big"]);
  // The second question starts from the normal day's crew; nothing below it is tried. A normal day no crew did, an untrusted one: the busiest is not simulated.
  const q = { lo: 1, hi: 8, seeds: [1, 2], packers: 4, deadline: null, deadlineImpossible: false };
  const two = secondQuestion(q, { recommended: 3, mode: "knee" });
  assert.deepEqual([two.skip, two.question.lo, two.question.hi, q.lo], [false, 3, 8, 1]);
  assert.deepEqual([secondQuestion(q, { recommended: null, mode: "unfinished" }), secondQuestion(q, { recommended: null, mode: "none" }), secondQuestion(q, { recommended: 2, mode: "untrusted" })], [{ skip: true, why: "unfinished" }, { skip: true, why: "none" }, { skip: true, why: "untrusted" }]);
  assert.deepEqual([...new Set(nextTrials(two.question, []).map((t) => t.pickers))].every((n) => n >= 3), true);
  // The headline: the brief's own sentence, then the same crew once, then the cases that go wrong.
  const part = (role, day, units, decision, why) => ({ role, day, units, decision, why });
  const knee = (n, extra = {}) => ({ recommended: n, mode: "knee", limit: null, ...extra });
  const parts = (a, b) => [part("normal", "2027-03-12", 3412, a), part("busiest", "2027-11-27", 46338, b)];
  assert.equal(headline(parts(knee(3), knee(6)), { hi: 8 }), "On a normal day (12 March, 3,412 units) 3 pickers are enough; on your busiest day (27 November, 46,338 units) you need 6.");
  assert.equal(headline(parts(knee(3), knee(3)), { hi: 8 }), "3 pickers are enough on a normal day (12 March, 3,412 units) and on your busiest day (27 November, 46,338 units) alike.");
  assert.equal(headline(parts(knee(1), knee(1)), { hi: 8, deadline: "11:30" }), "1 picker holds your deadline of 11:30 on a normal day (12 March, 3,412 units) and on your busiest day (27 November, 46,338 units) alike.");
  assert.match(headline(parts(knee(3), knee(8, { limit: { kind: "most-pickers" } })), { hi: 8 }), /on your busiest day \(27 November, 46,338 units\) 8 pickers is the most this model can simulate, and more would still help\.$/);
  assert.match(headline(parts(knee(3), { recommended: null, mode: "unfinished" }), { hi: 8 }), /on your busiest day .* even 8 pickers do not pack every order within the time simulated\.$/);
  assert.match(headline([part("normal", "2027-03-12", 9, { recommended: null, mode: "unfinished" }), part("busiest", "2027-11-27", 99, null, "unfinished")], { hi: 8 }), /which no crew could do, so it was not simulated\.$/);
  assert.equal(headline([part("busiest", "2027-11-27", 46338, knee(6))], { hi: 8 }), "On your busiest day (27 November, 46,338 units) 6 pickers are enough.");
  assert.equal(headline([part("both", "2027-11-27", 1, knee(1))], { hi: 8 }), "On your busiest day and a normal day (27 November, 1 unit) 1 picker is enough.");
  assert.match(headline(parts(knee(3), knee(6)), { hi: 8, withYear: true }), /\(12 March 2027, 3,412 units\).*\(27 November 2027, /);
  // The text: the headline, each day's answer, and an assumption said once.
  const w = (answer, extra) => ({ answer, limit: "", table: { columns: ["Pickers"], note: "n", rows: [["3"]] }, problems: [], assumptions: ["Stock is enough.", ...extra] });
  const out = joinText("HEAD", [{ title: "A normal day, 12 March", words: w("Three.", ["Day one."]) }, { title: "Your busiest day, 27 November", words: w("Six.", ["Day two."]) }]);
  assert.equal(out.split("\n")[0], "HEAD");
  assert.deepEqual([out.includes("== A normal day, 12 March =="), out.includes("== Your busiest day, 27 November =="), out.split("Stock is enough.").length - 1, out.includes("Day two.")], [true, true, 1, true]);
});

test("columns: the exam of invented header cases has no column read as something it is not, and a sentence is not a column name", () => {
  const out = spawnSync(process.execPath, [path.join(__dirname, "columns_exam.js"), path.join(__dirname, "columns_cases.json")], { encoding: "utf8" });
  assert.equal(out.status, 0, out.stdout);
  assert.match(out.stdout, /wrong without a word 0\n?$/);
  assert.match(out.stdout, /refused badly 0,/);
  // A data dictionary (a header line of sentences) is not an order file: nothing is read from its sentences.
  const { readTable } = require("../lib/orders"), dd = readTable("Column_Name,Data_Type,Description,Example\nInvoiceNo,String,\"Unique invoice identifier from the POS system (e.g., SI.1). Many lines can share one invoice number.\",SI.1\n");
  assert.ok(dd.errors.length > 0 && !(dd.reading ?? []).some((x) => x.field === "sku" && /Unique invoice/.test(x.column)), JSON.stringify(dd.reading));
});

test("columns: nothing is dropped without a word: a weakly named quantity is asked, rounded numbers are refused, the date with a clock beats a date alone", () => {
  const { readTable } = require("../lib/orders"), csv = (h, rows) => [h, ...rows].join("\n") + "\n";
  // "num" holds small whole numbers that repeat: probably the quantity, but it is asked, not read, and the answer says what to type.
  const num = readTable(csv("pick_order_id,num,generate_time,sku_id", ["9001,6,2026-09-21 11:59:33,PT-1", "9001,3,2026-09-21 11:59:33,PT-2", "9002,6,2026-09-21 13:16:50,PT-1", "9003,1,2026-09-22 09:00:00,PT-3"]));
  assert.match(num.errors.join("\n"), /Is the quantity in "num" \(6, 3\)\? Add --column "qty=num" to say so/);
  // With the column named, the quantity is read and the file passes.
  const named = readTable(csv("pick_order_id,num,generate_time,sku_id", ["9001,6,2026-09-21 11:59:33,PT-1", "9002,3,2026-09-21 13:16:50,PT-2"]), { columns: { qty: "num" } });
  assert.deepEqual([named.errors.length, named.items.map((x) => x.qty)], [0, [6, 3]]);
  // Order numbers a spreadsheet rounded cannot be told apart: refused, with what to do.
  const sci = readTable(csv("OrderID,Product,Qty", ["5.29102E+13,A,1", "5.29102E+13,B,2", "5.29102E+13,A,1"]));
  assert.match(sci.errors.join("\n"), /order numbers in "OrderID" look rounded by a spreadsheet \(like "5\.29102E\+13"\).*Export that column as text/);
  // A date column and another column with the date and the clock: the second is the time, the first is named as not used.
  const two = readTable(csv("Order Number,Description,SKU ID,Qty,Sale Date,Sale Time (UTC)", ["A1,Mug,MG-1,1,2026-09-10,2026-09-10 14:12:08 +0000", "A1,Cup,CP-1,2,2026-09-10,2026-09-10 14:12:08 +0000", "A2,Mug,MG-1,1,2026-09-11,2026-09-11 08:30:00 +0000"]));
  assert.deepEqual(Object.fromEntries(two.reading.map((r) => [r.field, r.column])), { order: "Order Number", sku: "SKU ID", qty: "Qty", time: "Sale Time (UTC)" });
  // An "order reference number" is an order, not a product; the SKU beside an "item number" wins on its name.
  const ref = readTable(csv("Order Reference Number,Channel SKU,Line Reference,Item Quantity,Order Received Date", ["R1,CS-1,100,2,2026-03-01", "R1,CS-2,101,1,2026-03-01", "R2,CS-1,100,5,2026-03-02"]));
  assert.deepEqual(Object.fromEntries(ref.reading.map((r) => [r.field, r.column])), { order: "Order Reference Number", sku: "Channel SKU", qty: "Item Quantity", time: "Order Received Date" });
  // A clock named alone is joined with the date beside it, so that the date is not dropped; a shipped-at column with a clock never replaces the order date.
  const clock = readTable(csv("Order,SKU,Qty,Date,Time", ["1,A,1,2026-03-01,09:10", "1,B,2,2026-03-01,09:10", "2,A,1,2026-03-02,10:20"]), { columns: { time: "Time" } });
  assert.deepEqual([clock.errors.length, clock.reading.find((r) => r.field === "time").column, clock.items.map((x) => x.day)], [0, "Date + Time", ["2026-03-01", "2026-03-01", "2026-03-02"]]);
  const shipped = readTable(csv("Order,SKU,Qty,Order Date,Shipped At", ["1,A,1,2026-03-01,2026-03-03 09:10:00", "1,B,2,2026-03-01,2026-03-03 09:10:00", "2,A,1,2026-03-02,2026-03-04 10:20:00"]));
  assert.equal(shipped.reading.find((r) => r.field === "time").column, "Order Date");
  // A quantity that is only in a column the reader did not take is said in the warning, with the setting to type.
  const miss = readTable(csv("order,sku,zxq,when_", ["1,A,2,2026-03-01", "1,B,1,2026-03-01", "2,A,2,2026-03-02", "3,A,1,2026-03-02"]));
  assert.match(miss.warnings.join("\n"), /No quantity column: every row counts as 1 pair\. "zxq" looks like a quantity: if it is, say so with --column "qty=zxq"\./);
});

test("columns: with no name known the cells give the candidates and never the reading; a name that is only half a product is not read over a real one", () => {
  const { readColumns, askSentence } = require("../lib/columns"), { when } = require("../lib/csv");
  const cellOf = (c) => { const a = when(c, "dmy"); return a.kind ? a : when(c, "mdy"); };
  const read = (header, rows) => readColumns(header, rows.map((cells) => ({ cells })), { when: cellOf });
  // Header words nobody knows (invented). Orders of 1 to 3 rows, a customer who repeats and has a name with a space, products that change inside an order, a quantity, a price.
  const rows = [["K100", "Zed 1", "2026-03-02", "AB-1", "2", "4.50"], ["K100", "Zed 1", "2026-03-02", "CD-2", "1", "9.99"], ["K101", "Zed 2", "2026-03-02", "AB-1", "3", "4.50"],
    ["K102", "Zed 1", "2026-03-03", "EF-3", "1", "7.25"], ["K102", "Zed 1", "2026-03-03", "AB-1", "6", "4.50"], ["K102", "Zed 1", "2026-03-03", "CD-2", "2", "9.99"], ["K103", "Zed 3", "2026-03-03", "GH-4", "1", "1.10"]];
  const r = read(["qzx", "wvu", "ptl", "mnb", "hjk", "dfg"], rows);
  assert.deepEqual([r.reading, r.seen.map((x) => x.column)], [[], ["hjk", "ptl"]], "nothing is read from cells alone; the quantity-like column and the date are named as seen");
  const order = r.ask.find((a) => a.field === "order"), sku = r.ask.find((a) => a.field === "sku");
  assert.equal(order.best, "qzx", JSON.stringify(order));
  assert.deepEqual([sku.best, sku.candidates.length <= 3, sku.candidates.every((c) => c.samples.length > 0 && c.samples.length <= 2)], ["mnb", true, true]);
  assert.match(askSentence(order), /^Is the order number in "qzx" \(K100, K101\)/);
  assert.ok(!sku.candidates.some((c) => ["hjk", "dfg", "ptl"].includes(c.column)), "a quantity, a price and a date are not product candidates");
  // A column empty in most rows, a constant column and a name with spaces that never changes inside an order do not rank high.
  const shape = read(["aa", "bb", "cc", "dd"], [["10", "", "x1", "Customer 4"], ["10", "", "x2", "Customer 4"], ["11", "", "x1", "Customer 5"], ["11", "", "x3", "Customer 5"], ["12", "", "x4", "Customer 6"]]);
  assert.deepEqual([shape.ask.find((a) => a.field === "order").best, shape.ask.find((a) => a.field === "sku").best], ["aa", "cc"]);
  // Half a product: "reference" or "model" with an unknown word before it, a name that is also the order ("OrderRowBarcode"), "item" alone (the line, not the product).
  const codes = (n) => rows.map((x, i) => [x[0], x[3], `${n}${i}`]);
  const weak = read(["Order No", "Expense Reference ID", "Item Name"], rows.map((x) => [x[0], x[3], "Thing " + x[3]]));
  assert.deepEqual([weak.reading.find((x) => x.field === "sku")?.column, weak.ask.map((a) => a.field)], ["Item Name", []]);
  const mixed = read(["OrderNumber", "OrderRowBarcode", "ProductCode"], rows.map((x) => [x[0], x[3], x[3]]));
  assert.deepEqual([mixed.reading.find((x) => x.field === "sku")?.column], ["ProductCode"]);
  const line = read(["OrderNumber", "lineItems.id", "lineItems.productId"], rows.map((x) => [x[0], "L" + x[3], x[3]]));
  assert.deepEqual([line.reading.find((x) => x.field === "sku")?.column], ["lineItems.productId"]);
  void codes;
  // Two columns with the same cells give one answer whichever is read: not rivals (but two rows of sameness prove nothing).
  const twin = read(["Order No", "Item Name", "Item Desc"], rows.map((x) => [x[0], x[3], x[3]]));
  assert.deepEqual([twin.reading.find((x) => x.field === "sku")?.column, twin.ask.length], ["Item Name", 0]);
  const few = read(["Order No", "Item Name", "Item Desc"], rows.slice(0, 2).map((x) => [x[0], x[3], x[3]]));
  assert.deepEqual(few.ask.map((a) => a.field), ["sku"]);
});

test("dates: month names in the languages of the word lists, two-digit years (said in a warning), a letter before the date, East Asian dates", () => {
  const { when, dateOrder } = require("../lib/csv"), { readTable } = require("../lib/orders");
  const day = (c, o) => when(c, o).day;
  assert.deepEqual(["Sep-08-26", "8 Sep 2026", "08-Sep-26 09:10", "2026-Sep-08", "Sept 8, 2026", "8. září 2026", "8 set 2026", "3 ocak 2026", "12 Dez 2026", "20 Okt. 2026", "5 mai 2026", "D.2026-09-08", "2026년 9월 8일"].map((c) => day(c)),
    ["2026-09-08", "2026-09-08", "2026-09-08", "2026-09-08", "2026-09-08", "2026-09-08", "2026-09-08", "2026-01-03", "2026-12-12", "2026-10-20", "2026-05-05", "2026-09-08", "2026-09-08"]);
  assert.equal(when("08-Sep-26 09:10").clock, 550);
  // Not dates: a code with a month in it, a prefix two months share ("jui": juin, juillet), a name that is no month.
  assert.deepEqual(["SKU-12 Sep", "jui 3 2026", "8 Foo 2026", "Order 12 2026"].map((c) => when(c).kind), [null, null, null, null]);
  // Two-digit years with numbers only: day or month first is asked as for four digits.
  assert.equal(when("11/3/26", "mdy").day, "2026-11-03");
  assert.equal(when("11/3/26", "dmy").day, "2026-03-11");
  assert.match(dateOrder(["11/3/26", "3/11/26"]).error, /can be day first or month first/);
  // One date in the whole file (one day of a pick log): which way it is read changes no crew, so it is read, and the warning says how and what it would be the other way.
  const one = dateOrder(["01/10/2017 06:01:35 AM", "01/10/2017 07:00:00 AM"]);
  assert.deepEqual([one.order, /^the file has one date \(01\/10\/2017\).*as 10 January 2017: give dateOrder/.test(one.why)], ["mdy", true]);
  assert.equal(dateOrder(["01.10.2017"]).order, "dmy");
  assert.equal(dateOrder(["25/3/26", "9/4/26"]).order, "dmy");
  const csv = (rows) => ["order,sku,qty,date", ...rows].join("\n") + "\n";
  const t = readTable(csv(["1,A,1,Sep-08-26", "1,B,2,Sep-08-26", "2,A,1,Sep-09-26"]));
  assert.deepEqual([t.errors, t.items.map((i) => i.day)], [[], ["2026-09-08", "2026-09-08", "2026-09-09"]]);
  assert.match(t.warnings.join("\n"), /Years written with two digits \(like "Sep-08-26"\) were read as 20xx/);
  const d = readTable(csv(["1,A,1,25/3/26", "2,A,1,9/4/26"]));
  assert.match(d.warnings.join("\n"), /Dates like "25\/3\/26" were read day first/);
  assert.deepEqual(readTable(csv(["1,A,1,2026-09-08"])).warnings.filter((w) => /two digits/.test(w)), []);
});

test("orders: what stands around the table (titles, a header in unknown words under a title, totals, notes, a header on every page, thousands marks) is read or left out with its line", () => {
  const { readTable } = require("../lib/orders");
  const body = ["1001,A-1,2,2026-09-08", "1001,B-2,1,2026-09-08", "1002,A-1,3,2026-09-09", "1003,C-3,1,2026-09-09", "1003,B-2,2,2026-09-10"], H = "Order No,SKU,Qty,Date";
  const read = (lines) => readTable(lines.join("\n") + "\n");
  const sums = (t) => [t.errors.length, t.items.length, t.total];
  for (const lines of [["Sales report", H, ...body], ["Company", "Report: orders, by line", "Printed 2026-09-12", "", H, ...body]]) assert.deepEqual(sums(read(lines)), [0, 5, 9]);
  // totals: by the label ("Total", "Summe", "合計"), by the sum of the rows above, subtotals too; a page note
  for (const [label, row] of [["total", "Total,,9,"], ["grand", "Grand total,,9,"], ["no label", ",,9,"], ["cjk", "合計,,9,"]]) {
    const t = read([H, ...body, row]);
    assert.deepEqual([label, ...sums(t)], [label, 0, 5, 9]);
    assert.match(t.warnings.join("\n"), /Left out as not order lines: line 7 \(a total: /);
  }
  const sub = read([H, body[0], body[1], "Subtotal 1001,,3,", body[2], "Subtotal 1002,,3,"]);
  assert.deepEqual(sums(sub), [0, 3, 6]);
  assert.match(sub.warnings.join("\n"), /line 4 \(a total: "Subtotal 1001"\), line 6/);
  const page = read([H, body[0], body[1], "Page 2 of 3", H, body[2], body[3], body[4]]);
  assert.deepEqual(sums(page), [0, 5, 9]);
  assert.match(page.warnings.join("\n"), /Line 5 repeats the header row.*line 4 \(a note: "Page 2 of 3"\)/s);
  assert.match(read([H, body[0], H, body[1], H, body[2]]).warnings.join("\n"), /Lines 3, 5 repeat the header row and were skipped/);
  // a row with a product but a wrong quantity is not a total: it stays an error with its line
  assert.match(read([H, body[0], "1002,B-2,x,2026-09-09"]).errors[0], /^line 3: quantity "x"/);
  // a header in words nobody knows under a title: found by its shape, then asked from the cells
  const t = read(["Report 2026", "qzx,mnb,hjk,ptl", "K100,AB-1,2,2026-03-02", "K100,CD-2,1,2026-03-02", "K101,AB-1,3,2026-03-02"]);
  assert.deepEqual([t.items.length, t.ask.map((a) => [a.field, a.best])], [0, [["order", "qzx"], ["sku", "mnb"]]]);
  assert.match(t.warnings.join("\n"), /The header is on line 2/);
  // thousands marks: a space or an apostrophe is only a thousands mark; a comma or a dot alone is asked
  assert.equal(sums(read([H, "1,A,1 000,2026-09-08"]))[2], 1000);
  assert.match(read([H, "1,A,\"1,000\",2026-09-08"]).errors[0], /^line 2: quantity "1,000" must be a whole number.*thousands mark or a decimal one/);
});

test("columns: one unclear file says what to type once, at the command line, in both tools, and never as a columns object", async () => {
  const csv = "Codice cliente;Riferimento;Data;Codice articolo;Quantità\nCustomer 1;1014;06/11/2026;AB-1;2\nCustomer 1;1014;06/11/2026;CD-2;1\nCustomer 2;1019;06/11/2026;AB-1;3\nCustomer 2;1019;06/11/2026;EF-3;1\n";
  const f = path.join(home, file("unclear.csv", csv)), cli = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  const check = cli("check_orders", f), people = cli("people", f);
  for (const out of [check.stdout, people.stderr]) {
    assert.match(out, /Is the order number in "Riferimento" \(1014, 1019\)/);
    assert.ok(!/columns \{|tool call/.test(out), out);
  }
  const typed = (s) => [...s.matchAll(/--column "?order=Riferimento"?/g)].length;
  assert.equal(typed(check.stdout), 1, check.stdout); // the question, then one "Next" line: the instruction is not in the problem as well
  assert.equal(typed(people.stderr), 1, people.stderr);
  // and the command it prints works when typed
  const next = /Next, to say which column is which: node \S+ check_orders (.+?) --column order=Riferimento/.exec(check.stdout);
  assert.ok(next, check.stdout);
  const again = cli("check_orders", f, "--column", "order=Riferimento");
  assert.equal(again.status, 0);
  assert.match(again.stdout, /order number = "Riferimento"/);
});

test("columns: nothing is read wrong without a word: a planned date is not the order's, dates without separators, a line's number is no product, one row per order, a quantity of something else", () => {
  const { readTable, readOrders } = require("../lib/orders"), { readingSentence } = require("../lib/columns"), csv = (h, rows) => [h, ...rows].join("\n") + "\n", R = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const read = (h, rows, o) => { const t = readTable(csv(h, rows), o), by = Object.fromEntries(t.reading.map((r) => [r.field, r.column])); return { t, by, notes: t.notes.join(" ") }; };
  // 1. A date of delivery, wish, plan, due or invoice is not the date the order came in, whatever the language, while another column names the order's.
  const orderAndPlanned = [
    ["Order,SKU,Qty,Delivery Date,Order Date", (i) => `A${i},S${i % 3},1,2026-03-1${i},2026-03-0${i + 1}`, "Order Date"],
    ["Order,SKU,Qty,Order Date,Planned Delivery", (i) => `A${i},S${i % 3},1,2026-03-0${i + 1},2026-03-1${i}`, "Order Date"],
    ["Order,SKU,Qty,Expected Date,Created", (i) => `A${i},S${i % 3},1,2026-03-1${i},2026-03-0${i + 1}`, "Created"],
    ["Bestellnummer;Artikel;Menge;Wunschtermin;Bestelldatum", (i) => `A${i};S${i % 3};1;1${i}.03.2026;0${i + 1}.03.2026`, "Bestelldatum"],
    ["Pedido,Artículo,Cantidad,Fecha de entrega prevista,Fecha del pedido", (i) => `A${i},S${i % 3},1,1${i}/03/2026,0${i + 1}/03/2026`, "Fecha del pedido"],
    ["注文ID,商品コード,数量,お届け予定日,申込日時", (i) => `A${i},S${i % 3},1,2026/03/1${i},2026/03/0${i + 1} 09:1${i}`, "申込日時"],
    ["Order,SKU,Qty,Invoice Date,Order Date", (i) => `A${i},S${i % 3},1,2026-03-1${i},2026-03-0${i + 1}`, "Order Date"],
  ];
  for (const [h, f, want] of orderAndPlanned) { const x = read(h, R(6, f), { dateOrder: "dmy" }); assert.equal(x.by.time, want, h); }
  // Only such a date in the file: read, with a sentence that says what it is; two of them: asked. Nothing is silent.
  const only = read("Order,SKU,Qty,Delivery Date", R(6, (i) => `A${i},S${i % 3},1,2026-03-0${i + 1}`));
  assert.equal(only.by.time, "Delivery Date"); assert.match(only.notes, /No column names the date of the order\. "Delivery Date".*only date in the file/);
  assert.match(readingSentence({ reading: only.t.reading, seen: only.t.seen, notes: only.t.notes }), /only date in the file/, "the reading line carries the sentence");
  assert.ok(only.t.warnings.some((w) => /only date in the file/.test(w)), "and the warnings");
  const two = read("Order,SKU,Qty,Delivery Date,Due Date", R(6, (i) => `A${i},S${i % 3},1,2026-03-0${i + 1},2026-03-1${i}`));
  assert.equal(two.by.time, undefined); assert.deepEqual(two.t.ask.find((a) => a.field === "time").candidates.map((c) => c.column), ["Delivery Date", "Due Date"]);
  const inv = read("Order,SKU,Qty,Invoice Date", R(6, (i) => `A${i},S${i % 3},1,2026-03-0${i + 1}`));
  assert.equal(inv.by.time, "Invoice Date"); assert.match(inv.notes, /date of an invoice/);
  const other = read("Order,SKU,Qty,Date Stamp,Ship Date", R(6, (i) => `A${i},S${i % 3},1,2026-03-0${i + 1},2026-03-1${i}`));
  assert.equal(other.by.time, "Date Stamp"); assert.match(other.notes, /"Ship Date" is also a date in the file and not used.*--column "time=Ship Date"/, "a name that does not say order date says which other dates were left");

  // 2. Dates without separators, whole or with a clock time, in a column named as a date; a column of numbers that is no date is said; order numbers of eight digits are not touched.
  for (const [form, cell, as] of [["YYYYMMDD", (i) => `2026030${i + 1}`, "2026-03-01"], ["YYYYMMDDhhmm", (i) => `20260301091${i}`, "2026-03-01 09:10"], ["YYYYMMDDhhmmss", (i) => `2026030109101${i}`, "2026-03-01 09:10:10"]]) {
    const x = read("Order,SKU,Qty,Order Date", R(6, (i) => `A${i},S${i % 3},1,${cell(i)}`));
    assert.equal(x.by.time, "Order Date"); assert.deepEqual(x.t.errors, []); assert.match(x.notes, new RegExp(`holds dates written without separators \\(${form}, like "${cell(0)}"\\).*${as}`), form);
    const t = x.t.items; assert.equal(t.length, 6); assert.ok(t.every((i) => i.w.kind === "date" && i.day.startsWith("2026-03-0")), "read as dates: " + form);
  }
  const compactOther = read("Order,SKU,Qty,orderDate,availableDate", R(6, (i) => `A${i},S${i % 3},1,2026090${i + 1},20260907`));
  assert.equal(compactOther.by.time, "orderDate"); assert.equal(compactOther.t.items.find((i) => i.order === "A2").day, "2026-09-03");
  const numbers = read("OrderNo,SKU,Qty", R(6, (i) => `2026030${i + 1},S${i % 3},1`));
  assert.equal(numbers.by.order, "OrderNo"); assert.equal(numbers.notes, "", "8-digit order numbers are no dates");
  assert.equal(numbers.t.items[0].order, "20260301");
  const junk = read("Order,SKU,Qty,Order Date", R(6, (i) => `A${i},S${i % 3},1,${i * 7 + 99999}`));
  assert.match(junk.notes, /"Order Date" holds plain numbers \(like "99999"\), read as minutes after midnight/, "a date column whose cells are not dates is never silent");

  // 3. The number of a line is not a product: an offer, a SKU, a product wins over it; with nothing else it is asked, never read.
  assert.equal(read("OrderId,LineItemId,OfferId,Quantity", R(6, (i) => `A${i},L${i},O${i % 3},1`)).by.sku, "OfferId");
  assert.equal(read("Order,Zeile,Artikelnummer,Menge", R(6, (i) => `A${i},${i + 1},S${i % 3},1`)).by.sku, "Artikelnummer");
  assert.equal(read("Order,Position,Product Code,Qty", R(6, (i) => `A${i},${i + 1},S${i % 3},1`)).by.sku, "Product Code");
  assert.equal(read("lineItems.id,Order,lineItems.productId,Qty", R(6, (i) => `L${i},A${i},P${i % 3},1`)).by.sku, "lineItems.productId");
  assert.equal(read("Transaction ID,Products (Verbose),SKUs,Date", R(6, (i) => `T${i},Shoe ${i} (x1),SK-${i},2026-03-0${i + 1}`)).by.sku, "SKUs", "a column named SKUs is the product, not a verbose list beside it");
  for (const h of ["Order,LineItemId,Qty", "Order,Position,Description,Qty"]) {
    const x = read(h, R(6, (i) => `A${i},${h.includes("Position") ? i + 1 + ",Shoe " + (i % 3) : "L" + i},1`).map((l) => l));
    assert.equal(x.by.sku, undefined, h); assert.ok(x.t.ask.some((a) => a.field === "sku"), "asked: " + h);
  }

  // 4. One row per order: accepted, with one sentence; not with a quantity column, not when orders hold several rows.
  const SAYS = /Every order has one line, and the file has no quantity column.*one row per product/;
  assert.match(read("Bestellnummer,Artikel,Betrag", R(6, (i) => `B${i},S${i},9.9`)).notes, SAYS);
  assert.doesNotMatch(read("Bestellnummer,Artikel,Menge", R(6, (i) => `B${i},S${i},1`)).notes, SAYS);
  assert.doesNotMatch(read("Bestellnummer,Artikel,Betrag", R(6, (i) => `B${i >> 1},S${i},9.9`)).notes, SAYS);
  const via = readOrders(csv("Bestellnummer,Artikel,Betrag", R(6, (i) => `B${i},S${i},9.9`)), { all: new Set(), face: new Set(["S0", "S1", "S2", "S3", "S4", "S5"]), demand: {} });
  assert.ok(via.notes.some((n) => SAYS.test(n)), "readOrders returns the notes");

  // 5. Relatives: a quantity of something else, the number of a row as an order, a twin quantity.
  assert.equal(read("Order,SKU,Quantity Available", R(6, (i) => `A${i},S${i % 3},${i + 3}`)).by.qty, undefined, "stock on hand is no quantity ordered");
  assert.equal(read("Order,SKU,Quantity Available,Quantity", R(6, (i) => `A${i},S${i % 3},${i + 30},1`)).by.qty, "Quantity");
  assert.equal(read("Order,SKU,Returned Qty,Qty", R(6, (i) => `A${i},S${i % 3},0,${i + 1}`)).by.qty, "Qty");
  assert.equal(read("Order Row Number,SKU,Qty", R(6, (i) => `${i + 1},S${i % 3},1`)).by.order, undefined, "the number of a row is no order number");
  assert.equal(read("Order Row Number,Order ID,SKU,Qty", R(6, (i) => `${i + 1},B${i >> 1},S${i % 3},1`)).by.order, "Order ID");
  const twin = read("Order,SKU,Qty Ordered,Pieces Ordered", R(6, (i) => `A${i >> 1},S${i},${i + 1},${i + 1}`));
  assert.ok(twin.by.qty, "one of the two is read"); assert.match(twin.notes, /holds the same values as/);
  const ordered = read("Order,SKU,Qty Ordered,Qty Shipped", R(6, (i) => `A${i >> 1},S${i},${i + 2},${i + 1}`));
  assert.equal(ordered.by.qty, "Qty Ordered"); assert.ok(ordered.t.seen.some((x) => x.column === "Qty Shipped"), "the quantity shipped is named in the reading as not used");
  for (const h of ["Quantity Shipped", "Min Qty", "Package Quantity", "Qty per Pack"]) assert.equal(read(`Order,SKU,Qty,${h}`, R(6, (i) => `A${i},S${i},${1 + (i % 3)},${5 + i}`)).by.qty, "Qty", h);
  assert.equal(read("Order,SKU,Orders", R(6, (i) => `A${i},S${i},${1 + (i % 3)}`)).by.order, "Order", "a count of orders is no order number");
  assert.equal(read("Order,SKU,Qty,Order Priority", R(6, (i) => `A${i},S${i},1,${1 + (i % 3)}`)).by.order, "Order");
  const total = []; let k = 0; for (const n of [3, 2, 3, 2, 4, 3]) { for (let j = 0; j < n; j++) total.push(`O${k},S${j},${n}`); k++; }
  assert.match(read("Order,SKU,Total Quantity", total).notes, /"Total Quantity" equals the number of rows of the order on every row/, "an order's total repeated on each row is said");
  assert.equal(read("Order,SKU,Qty", total.map((r) => r.replace(/,\d+$/, ",1"))).notes, "", "ones on every row are quantities");
});

test("locations: the open half of the exam for the location reader, its score written down (35 right, 0 wrong without a word), and the exam's own self-test", () => {
  const run = (...a) => spawnSync(process.execPath, [path.join(__dirname, "exam_locations.js"), ...a], { encoding: "utf8" });
  const open = path.join(__dirname, "locations_open.json"), me = path.join(__dirname, "../lib/locations.js");
  const out = run(open, "--reader", me, "--json");
  assert.equal(out.status, 0, out.stderr);
  const s = JSON.parse(out.stdout);
  // The rule of the exam on a half the reader has not seen: 0 wrong without a word, and right or asked in at least 80 %. This half was in view while the reader was made, so only the rule is held to it.
  assert.equal(s.all.wrong, 0); assert.ok((s.all.right + s.all.asked) / s.all.n >= 0.8);
  assert.deepEqual([s.all.n, s.all.right, s.all.asked, s.all.refused, s.all.wrong, s.all.crashed], [35, 35, 0, 0, 0, 0], "the score of the open half, as written in docs/data/locations.md");
  assert.deepEqual([s.notLocations.n, s.notLocations.right], [10, 10], "every file that is not a location file is refused");
  assert.equal(run("--self-test").status, 0, "the runner tells its three toy readers apart");
});

test("locations: columns by the parts of their names (product, place, quantity), the warehouse is no place, and an order file is not a location file", () => {
  const { readLocations } = require("../lib/locations"), csv = (h, rows) => [h, ...rows].join("\n") + "\n", R = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const cols = (r) => ["product", "place", "qty"].map((k) => (r.at[k] === undefined ? null : r.header[r.at[k]]));
  // Layouts of systems that are not in the open half of the exam: the columns by their names, in the words of 12 languages.
  const layouts = [
    ["Fishbowl", "PartNumber,Location,Qty"], ["Extensiv", "PartName,Bin,QTY"], ["Linnworks", "SKU,Bin Rack,Stock Level"], ["Veeqo", "sku_code,location"],
    ["Rackbeat", "Produktnummer,Lokasjon,Antall"], ["NetBaron", "Tuotenumero,Hylly,Määrä"], ["Upgates", "[PRODUCT_CODE],[STOCK_POSITION],[STOCK_QUANTITY]"],
    ["OTO", "Ürün Kodu (SKU),Raf Adı (BinName),Miktar"], ["MoySklad", "Артикул,Склад,Ячейка,Количество"], ["iPOS", "Barcode,Rak,Stok awal"], ["yunc", "sku,shelf_code,quantity"],
    ["Finago", "ProductNo,ProductStockLocation,ProductStockQty"], ["Omie", "Código do Produto,Local de Estoque,Quantidade"],
    ["Contabilita", "codice del prodotto,codice dell'ubicazione di magazzino,quantità"], ["Shoptet", "Kód,Pozice ve skladu,Množství"], ["ShipHero", "Sku,Warehouse,Location,Quantity"],
    ["Brightpearl", "SKU,Warehouse,Bin Location,On Hand"], ["Zoho", "Item ID,Item Name,Bin ID,Warehouse Name,Stock On Hand"], ["Sage", "Artikelnr,Lagerort,Lagerplatz,Bestand"],
    ["Logiwa", "Item Code,Warehouse Code,Location Code,Available Qty"], ["Korean", "품번,로케이션,재고수량"], ["Japanese", "商品コード,棚番,在庫数"],
  ];
  const textOf = (header, p, l, q) => csv(header, R(8, (i) => header.split(",").map((h) => (h === p ? `SKU-${1000 + i * 7}` : h === l ? `${"ABC"[i % 3]}-0${1 + (i % 5)}-0${1 + (i % 3)}` : h === q ? String(5 + i) : /warehouse|склад/i.test(h) ? "Main" : "")).join(",")));
  const truth = { PartNumber: ["PartNumber", "Location", "Qty"], PartName: ["PartName", "Bin", "QTY"], Sku: ["Sku", "Location", "Quantity"] };
  const expect = {
    "PartNumber,Location,Qty": ["PartNumber", "Location", "Qty"], "PartName,Bin,QTY": ["PartName", "Bin", "QTY"], "SKU,Bin Rack,Stock Level": ["SKU", "Bin Rack", "Stock Level"], "sku_code,location": ["sku_code", "location", null],
    "Produktnummer,Lokasjon,Antall": ["Produktnummer", "Lokasjon", "Antall"], "Tuotenumero,Hylly,Määrä": ["Tuotenumero", "Hylly", "Määrä"], "[PRODUCT_CODE],[STOCK_POSITION],[STOCK_QUANTITY]": ["[PRODUCT_CODE]", "[STOCK_POSITION]", "[STOCK_QUANTITY]"],
    "Ürün Kodu (SKU),Raf Adı (BinName),Miktar": ["Ürün Kodu (SKU)", "Raf Adı (BinName)", "Miktar"], "Артикул,Склад,Ячейка,Количество": ["Артикул", "Ячейка", "Количество"], "Barcode,Rak,Stok awal": ["Barcode", "Rak", "Stok awal"],
    "sku,shelf_code,quantity": ["sku", "shelf_code", "quantity"], "ProductNo,ProductStockLocation,ProductStockQty": ["ProductNo", "ProductStockLocation", "ProductStockQty"],
    "Código do Produto,Local de Estoque,Quantidade": ["Código do Produto", "Local de Estoque", "Quantidade"], "codice del prodotto,codice dell'ubicazione di magazzino,quantità": ["codice del prodotto", "codice dell'ubicazione di magazzino", "quantità"],
    "Kód,Pozice ve skladu,Množství": ["Kód", "Pozice ve skladu", "Množství"], "Sku,Warehouse,Location,Quantity": ["Sku", "Location", "Quantity"], "SKU,Warehouse,Bin Location,On Hand": ["SKU", "Bin Location", "On Hand"],
    "Item ID,Item Name,Bin ID,Warehouse Name,Stock On Hand": ["Item ID", "Bin ID", "Stock On Hand"], "Artikelnr,Lagerort,Lagerplatz,Bestand": ["Artikelnr", "Lagerplatz", "Bestand"],
    "Item Code,Warehouse Code,Location Code,Available Qty": ["Item Code", "Location Code", "Available Qty"], "품번,로케이션,재고수량": ["품번", "로케이션", "재고수량"], "商品コード,棚番,在庫数": ["商品コード", "棚番", "在庫数"],
  };
  void truth;
  let right = 0;
  for (const [sys, header] of layouts) {
    const [p, l, q] = expect[header], r = readLocations(textOf(header, p, l, q));
    // Shoptet's "Kód" says only "code": the reader asks which column is the product, and does not guess.
    if (sys === "Shoptet") { assert.equal(cols(r)[0], "Kód"); assert.deepEqual(r.errors, []); assert.match(r.warnings[0], /^"Kód" is read as the product: the place is certain \("Pozice ve skladu"\)/, "Shoptet: the one column of codes, taken and said"); continue; }
    assert.deepEqual(cols(r), [p, l, q], sys); right++;
  }
  assert.equal(right, layouts.length - 1);
  // A column that is a warehouse is not the place; one place in every row is a warehouse; a product column that is a barcode and another that is an article number: one is read, and said.
  assert.match(readLocations(csv("Item,Location,Quantity", R(8, (i) => `S${i},Main,${i + 5}`))).errors[0], /every row has the same place \("Main" in "Location"\): that is a warehouse/);
  const two = readLocations(csv("Barkod,Name,Price,Stock,Location,SKU", R(8, (i) => `20834528${i},Shoe ${i},50,${i + 1},D-1${i}-33,S88${i}`)));
  assert.deepEqual(cols(two), ["Barkod", "Location", "Stock"]); assert.match(two.warnings.join(" "), /Two columns hold a product: "Barkod" and "SKU"\. "Barkod" is read; if your orders name products by "SKU", say so with --column "sku=SKU"/);
  assert.deepEqual(cols(readLocations(csv("Barkod,Name,Price,Stock,Location,SKU", R(8, (i) => `20834528${i},Shoe ${i},50,${i + 1},D-1${i}-33,S88${i}`)), { columns: { product: "SKU" } })), ["SKU", "Location", "Stock"], "the answer goes back in as columns");
  assert.equal(cols(readLocations(csv("Handle,Location,Bin name,On hand (new)", R(8, (i) => `S${i},Shop location,Aisle${1 + (i % 3)}-Rack${i + 1},${i}`))))[0], "Handle", "Shopify calls the product its handle");
  // A quantity is no condition; a title above the header is skipped; rows without a place are left out and counted.
  const noQty = readLocations(["Stock list of March", "", "SKU;Lagerplatz;Bemerkung", ...R(6, (i) => `S${i};${i === 5 ? "" : `A-0${i}-01`};x`)].join("\n"));
  assert.deepEqual(cols(noQty), ["SKU", "Lagerplatz", null]); assert.equal(noQty.items.length, 5);
  assert.match(noQty.warnings.join(" "), /The header is on line 3/); assert.match(noQty.warnings.join(" "), /1 row has a product and no place and was left out \(line 9\)/); assert.match(noQty.warnings.join(" "), /No quantity column/);
  // A file of orders is not a file of places, however its columns are called.
  const orders = readLocations(csv("Order Number,Item Number,Item Location,Quantity", R(8, (i) => `${1000 + (i >> 1)},S${i},Berlin,1`)));
  assert.match(orders.errors[0], /looks like a file of orders \(the column "Order Number" holds order numbers\)/);
  assert.ok(readLocations(csv("Name,Parent,Number", R(8, (i) => `RM1-RACK${i}-SHELF1,Main,${i}`))).errors.length, "a list of places with no product is refused");
  assert.ok(readLocations(csv("Artikelnummer;Grundpreis;Staffel 1", R(8, (i) => `S${i};5${i};4${i}`))).errors.length, "a price list is refused");
  assert.throws(() => readLocations("a,b\n1,2\n", { columns: { size: "a" } }), /unknown field "size" for a location file/);
});

test("locations: the one question about the parts of a code, its answer, and a file that cannot be asked (no Korean or guess: only what the codes say)", () => {
  const { readLocations } = require("../lib/locations"), csv = (h, rows) => [h, ...rows].join("\n") + "\n", R = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const pad = (n) => String(n).padStart(2, "0");
  const hy = R(24, (i) => `${"ABC"[i % 3]}-${pad(1 + (i % 8))}-${pad(1 + (i % 4))}`), text = csv("SKU,Bin,Qty", hy.map((c, i) => `S${i % 10},${c},${i + 1}`));
  // 1. Codes with no labels: no parts, no silent guess, one question with the word aisle, in a shape a form can be made from.
  const r = readLocations(text);
  assert.deepEqual(r.errors, []); assert.deepEqual(r.parts, {}); assert.equal(r.codes.how, "unknown"); assert.equal(r.items.length, 24);
  assert.match(r.question, /^"A-01-01", the first place of your file, is cut into "A", "01", "01"\. Which part is the aisle, which the bay \(the place along the aisle\) and which the shelf \(the level\)\? Any of them can be "it has none"\. My guess, to be confirmed: aisle "A", bay "01", shelf "01"\. Say so with places \{"aisle":0,"bay":1,"level":2\}/);
  const a = r.ask.find((x) => x.field === "places");
  assert.equal(a.kind, "parts"); assert.equal(a.code, "A-01-01"); assert.deepEqual(a.parts, ["A", "01", "01"]); assert.deepEqual(a.candidates, [], "the page's ask of columns ignores it");
  assert.deepEqual(a.questions.map((q) => q.role), ["aisle", "bay", "level"]); assert.equal(a.questions[0].none, "it has none"); assert.deepEqual(a.questions[0].choices, [{ part: 0, text: "A" }, { part: 1, text: "01" }, { part: 2, text: "01" }]);
  assert.deepEqual(a.option, { places: { aisle: 0, bay: 1, level: 2 } });
  assert.equal(r.room.aisles, null); assert.equal(r.room.placesInUse, 24); assert.match(r.room.said.join(" "), /Aisles, bays and shelves can be counted when it is known which part of a code is which/);
  // 2. The answer goes back in, and gives the parts of every code; "it has none" is an answer; an answer that does not fit is a sentence.
  const b = readLocations(text, a.option);
  assert.equal(b.question, undefined); assert.equal(b.ask.filter((x) => x.field === "places").length, 0); assert.equal(b.codes.how, "answer");
  assert.equal(Object.keys(b.parts).length, 24); assert.deepEqual(b.parts["B-02-02"], { aisle: "B", bay: "02", level: "02", position: null });
  assert.deepEqual([b.room.aisles, b.room.baysPerAisle, b.room.levels, b.room.shelvesAbove, b.room.placesInUse, b.room.products, b.room.productsPerPlace.max, b.room.productsWithSeveralPlaces], [3, { min: 8, median: 8, max: 8 }, 4, 1, 24, 10, 1, 10]);
  const none = readLocations(text, { places: { aisle: 0, bay: 1, level: null } });
  assert.equal(none.parts["A-01-01"].level, null); assert.equal(none.room.levels, null); assert.equal(none.room.aisles, 3);
  assert.match(readLocations(text, { places: { aisle: 0, bay: 1 } }).errors[0], /places: "level" is not answered/);
  assert.match(readLocations(text, { places: { aisle: 0, bay: 1, level: 7 } }).errors[0], /level = 7, but "A-01-01" has the parts "A", "01", "01" \(counted from 0\)/);
  const joinedParts = readLocations(csv("SKU,Bin", R(8, (i) => `S${i},A${pad(i + 1)}-${pad(i + 2)}`)), { places: { aisle: [0, 1], bay: 2, level: null } }); // two parts together make the aisle
  assert.deepEqual(joinedParts.parts["A01-02"], { aisle: "A01", bay: "02", level: null, position: null });
  // 3. A code whose parts cannot be seen (digits with nothing between them): the question asks how many characters each part has, and proposes a cut.
  const six = R(30, (i) => String(100000 + ((i * 37) % 90) * 1000 + (i % 7) * 10 + (i % 3))), sixText = csv("Artikelnummer;Lagerplatz;Anzahl", six.map((c, i) => `S${i % 9};${c};${i + 1}`));
  const c6 = readLocations(sixText), k = c6.ask.find((x) => x.field === "places");
  assert.equal(k.kind, "cut"); assert.deepEqual(k.best, { cut: [2, 2, 2], aisle: 0, bay: 1, level: 2 }); assert.deepEqual(k.parts, ["10", "00", "00"]);
  assert.match(c6.question, /^The parts of "100000", the first place of your file, cannot be seen: it is 6 digits with nothing between them\. How many characters has the aisle, how many the bay and how many the shelf \(the level\)\? My proposal, to be confirmed: 2, 2 and 2/);
  const c6b = readLocations(sixText, k.option);
  assert.deepEqual(c6b.parts["104011"], { aisle: "10", bay: "40", level: "11", position: null }); assert.equal(c6b.question, undefined);
  const mixed = readLocations(csv("SKU,Location", R(20, (i) => `S${i},0${1 + (i % 9)}A0${i % 9}01${i % 3}`))), kk = mixed.ask.find((x) => x.field === "places");
  assert.equal(kk.kind, "cut"); assert.deepEqual(kk.best.cut, [2, 1, 2, 2, 1], "a letter stands on its own, the numbers go in pairs");
  // 4. Codes that carry their labels are read, and confirmed with a question; one label alone is a name, not a part; a code that does not follow is listed and left out.
  const lab = R(12, (i) => `Aisle${1 + (i % 3)}-Rack${1 + i}`).concat(["Bin 1", "RECEIVING"]), l = readLocations(csv("Handle,Location,Bin name,On hand (new)", lab.map((c, i) => `S${i % 6},Main,${c},${i + 1}`)));
  assert.equal(l.codes.how, "labels"); assert.match(l.question, /^The codes carry their own labels, so I read "Aisle1-Rack1" as aisle\/bay\/shelf by them \(aisle = "1", bay = "1"\)\. Is that right\?/); assert.match(l.question, /aisle/); assert.deepEqual(l.parts["Aisle2-Rack2"], { aisle: "2", bay: "2", level: null, position: null });
  assert.deepEqual(l.codes.notFollowing, ["Bin 1", "RECEIVING"]); assert.match(l.warnings.join(" "), /2 of 14 codes do not look like the others: "Bin 1", "RECEIVING"\. They are left out of the parts/);
  assert.equal(l.room.aisles, 3); assert.match(l.room.said.join(" "), /2 codes do not look like the others \("Bin 1", "RECEIVING"\)/); assert.equal(l.items.length, 14, "their rows stay");
  const rm = readLocations(csv("Product code,Bin location,Physical QOH", R(6, (i) => `S${i},RM${1 + (i % 3)}-RACK${i + 2}-SHELF${1 + (i % 2)},${i + 1}`)));
  assert.deepEqual(rm.parts["RM2-RACK3-SHELF2"], { aisle: null, bay: "3", level: "2", position: null }, "a room is none of the four");
  const de = readLocations(csv("Artikelnummer;Lagerplatz", R(6, (i) => `S${i};Gang ${1 + (i % 2)} Regal ${i + 1} Ebene ${1 + (i % 3)}`)));
  assert.deepEqual(de.parts["Gang 2 Regal 2 Ebene 2"], { aisle: "2", bay: "2", level: "2", position: null }, "Gang, Regal, Ebene");
  const odoo = readLocations(csv("Location,Product/ID,Quantity", R(10, (i) => `WH/Stock/Shelf ${i + 1},S${i},3`)));
  assert.equal(odoo.codes.how, "unknown"); assert.deepEqual(odoo.parts, {}); assert.match(odoo.question, /aisle/); assert.doesNotMatch(odoo.question, /My guess/, "one part that changes is no ground for a guess");
  // 5. Places that are names (no structure at all) still ask, and can answer that there is none.
  const names = readLocations(csv("SKU,Ubicazione,Quantità", R(8, (i) => `S${i},Scaffale ${"ABC"[i % 3]},${i}`)));
  assert.match(names.question, /Which part is the aisle/);
  const noneAtAll = readLocations(csv("SKU,Ubicazione,Quantità", R(8, (i) => `S${i},Scaffale ${"ABC"[i % 3]},${i}`)), { places: { aisle: null, bay: null, level: null } });
  assert.equal(noneAtAll.room.aisles, null); assert.equal(noneAtAll.question, undefined);
});

test("locations: the room as the file says it, and the join with an order file (below 90 % said, below half refused with a likely reason)", () => {
  const { readLocations, joinOrders } = require("../lib/locations"), csv = (h, rows) => [h, ...rows].join("\n") + "\n", R = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const pad = (n, w = 2) => String(n).padStart(w, "0"), answer = { places: { aisle: 0, bay: 1, level: 2 } };
  // Aisles A to D, 10 bays each, 3 shelves; 120 places, 100 products, 20 of them in two places.
  const places = [];
  for (const a of "ABCD") for (let b = 1; b <= 10; b++) for (let s = 1; s <= 3; s++) places.push(`${a}-${pad(b)}-${pad(s)}`);
  const loc = readLocations(csv("SKU,EAN,Bin,Qty", [...R(100, (i) => `S${pad(i, 4)},40000${100 + i},${places[i]},${i + 1}`), ...R(20, (i) => `S${pad(i, 4)},40000${100 + i},${places[100 + i]},3`)]), answer);
  assert.deepEqual([loc.room.aisles, loc.room.baysPerAisle, loc.room.levels, loc.room.shelvesAbove, loc.room.placesInUse, loc.room.products, loc.room.productsWithSeveralPlaces, loc.room.productsPerPlace.max], [4, { min: 10, median: 10, max: 10 }, 3, 3, 120, 100, 20, 1]);
  assert.equal(loc.room.said[0], "120 places hold products, in 4 aisles, 10 bays along an aisle, up to 3 shelves one above the other.");
  assert.equal(loc.room.said[1], "100 products: 20 stand in more than one place; the busiest place holds 1.");
  const order = (f, n = 60) => csv("Order,SKU,Qty", R(n, (i) => `O${i >> 1},${f(i)},1`));
  // All ordered products have a place.
  const all = joinOrders(loc, order((i) => `S${pad(i % 40, 4)}`));
  assert.equal(all.ok, true); assert.deepEqual(all.errors, []); assert.deepEqual([all.ordered.products, all.ordered.rows, all.withPlace.products, all.withPlace.share, all.without.rows], [40, 60, 40, 1, 0]);
  assert.equal(all.said[0], "40 of the 40 products you ordered have a place (100 % of the 60 order rows). Every trip falls on a product with a place.");
  // 80 %: said loudly, the first five without a place named.
  const most = joinOrders(loc, order((i) => (i % 5 === 4 ? `X${i}` : `S${pad(i % 40, 4)}`)));
  assert.equal(most.ok, true); assert.equal(most.withPlace.share, 0.8); assert.deepEqual([most.without.products, most.without.rows], [12, 12]); assert.equal(most.without.first.length, 5);
  assert.match(most.said.join(" "), /12 trips fall on 12 products without one, the first 5: "X\d+"/); assert.match(most.warnings[0], /^Only 80 % of your order rows have a place: the other 20 % cannot be put in "your room"\./);
  // Below half: refused, with the likely reason. Another column of the location file would match.
  const ean = joinOrders(loc, order((i) => `40000${100 + (i % 40)}`));
  assert.equal(ean.ok, false); assert.match(ean.errors[0], /^Only 0 % of your order rows have a place in the location file, so the two files probably do not name products the same way/);
  assert.match(ean.errors[0], /The column "EAN" of your location file would match 100 %: is that the product\? Say so with --column "product=EAN"\./); assert.deepEqual(ean.other.map((o) => o.column), ["EAN"]);
  assert.match(joinOrders(loc, order((i) => `Z${i}`)).errors[0], /No other column of your location file matches better\./);
  // Leading zeros lost by a spreadsheet, on either side: the join says so, and which way matches.
  const z = readLocations(csv("SKU,Bin,Qty", R(30, (i) => `${pad(i + 1, 6)},${places[i]},${i + 1}`)), answer);
  const lost = joinOrders(z, order((i) => String(1 + (i % 30))));
  assert.equal(lost.ok, true); assert.equal(lost.matchedBy, "without the zeros in front"); assert.match(lost.said[0], /match only when the zeros in front are left out \(a spreadsheet drops them\): 100 % of your order rows against 0 % as written/);
  const lostOther = readLocations(csv("SKU,Bin,Qty", R(30, (i) => `${i + 1},${places[i]},${i + 1}`)), answer);
  assert.equal(joinOrders(lostOther, order((i) => pad(1 + (i % 30), 6))).matchedBy, "without the zeros in front");
  // Not readable orders, and a location file that was refused, are sentences.
  assert.match(joinOrders(loc, "Order,Qty\n1,2\n").errors[0], /the order file cannot be read yet/);
  assert.match(joinOrders({ items: [] }, order((i) => `S${i}`)).errors[0], /the location file has no rows/);
});

test("locations: never a guess without a word: labelled codes are confirmed, two widths and short codes are asked and listed, a data row is no header, a shelf list is no product list, a warehouse has a rival, a workbook gets its sheet", async () => {
  const { readLocations, joinOrders, looksLikeLocations } = require("../lib/locations"), { readTable } = require("../lib/orders"), { toCsv } = require("../lib/xlsx");
  const csv = (h, rows) => [h, ...rows].join("\n") + "\n", R = (n, f) => Array.from({ length: n }, (_, i) => f(i)), pad = (n, w = 2) => String(n).padStart(w, "0");
  // 1. Labels in the codes are read, and still asked: the question has the word aisle and the reading as it was made.
  const lab = readLocations(csv("SKU,Bin", R(20, (i) => `S${i},Aisle ${1 + (i % 4)} Rack ${pad(1 + (i % 5))} Shelf ${1 + (i % 3)}`)));
  assert.equal(lab.codes.how, "labels"); assert.equal(lab.parts["Aisle 1 Rack 01 Shelf 1"].bay, "01");
  assert.match(lab.question, /^The codes carry their own labels, so I read "Aisle 1 Rack 01 Shelf 1" as aisle\/bay\/shelf by them \(aisle = "1", bay = "01", shelf = "1"\)\. Is that right\?/);
  assert.equal(lab.ask.at(-1).kind, "confirm"); assert.match(lab.warnings.at(-1), /read by them: aisle, bay, level/);
  // 2. Digits of two widths, and runs of 4: the cut is asked, and a code as long as the cut says is read; the others are listed, not dropped.
  const wide = readLocations(csv("SKU,Bin,Qty", [...R(12, (i) => `S${i},${103000 + i * 7},1`), ...R(4, (i) => `T${i},${94000 + i},1`)]));
  assert.equal(wide.ask.at(-1).kind, "cut"); assert.match(wide.question, /aisle/);
  const cut = readLocations(csv("SKU,Bin,Qty", [...R(12, (i) => `S${i},${103000 + i * 7},1`), ...R(4, (i) => `T${i},${94000 + i},1`)]), { places: { cut: [2, 2, 2], aisle: 0, bay: 1, level: 2 } });
  assert.deepEqual([cut.errors, cut.codes.how, cut.codes.notFollowing.length, Object.keys(cut.parts).length], [[], "answer", 4, 12]);
  assert.match(cut.warnings.join(" "), /4 of 16 codes do not look like the others/);
  const longer = readLocations(csv("SKU,Bin", R(8, (i) => `S${i},${482900 + i}`)), { places: { cut: [2, 2], aisle: 0, bay: 1, level: null } });
  assert.deepEqual([longer.codes.how, Object.keys(longer.parts).length, longer.codes.notFollowing.length], ["answer", 0, 8], "a cut shorter than the codes leaves them out and says so");
  // 3. A data row is not a header: the first line names a place only, so the product is asked, not taken from the first row of data.
  const x = readLocations(csv("nummer;lagerzahl;lager_platz", R(12, (i) => `SKU-${1000 + i * 7};;Lagerplatz${11 + i * 3}`)));
  assert.deepEqual([x.header, x.items.length, /^Is the product in "nummer"/.test(x.errors[0])], [["nummer", "lagerzahl", "lager_platz"], 0, true]);
  // 4. A list of shelves with their barcodes has no product: asked, unless the visitor says it is one.
  const shelves = csv("Raf Adı,Satır Index,Barkod", R(12, (i) => `R${i + 1},${i % 4 + 1},${8690000000000 + i * 13}`));
  assert.match(readLocations(shelves).errors[0], /^Is "Barkod" the product, or the barcode of the shelf\?/);
  assert.equal(readLocations(shelves, { columns: { product: "Barkod" } }).errors.length, 0);
  assert.equal(readLocations(csv("Barkod,Raf Adı,Stok", R(12, (i) => `${8690000000000 + i * 13},R${i + 1},4`))).errors.length, 0, "with a quantity it is a list of products");
  // 5. A warehouse in the column read as the place, and the bins in another column: the other column is offered.
  const two = readLocations(csv("Item,Location,Sublocation", R(12, (i) => `S${i},Main Warehouse,A-${pad(1 + i % 4)}-${pad(1 + i % 3)}`)));
  assert.deepEqual([two.errors, two.header[two.at.place]], [[], "Sublocation"]); // one other column holds codes: taken, and said
  assert.match(two.warnings[0], /^"Location" says "Main Warehouse" in every row, so the place is read from "Sublocation" \("A-01-01", "A-02-02", "A-03-03"\)\.$/);
  // 6. The columns left out are named: two columns with a quantity, and a shelf barcode beside the SKU.
  const seen = readLocations(csv("SKU,Barcode,Bin,Qty on hand,Qty available", R(8, (i) => `S${i},400000${i},A-0${1 + i % 4}-01,${i + 5},${i + 3}`)));
  assert.match(seen.warnings.join(" "), /Your file was read as: .*also in the file, not used: /);
  // 7. Month names are no product, in either reader (the word JAN is not a product word of its own).
  const months = "Jan,Feb,Mar,Bin\n5,6,7,A-01-01\n3,4,2,A-01-02\n8,1,1,B-02-01\n4,4,4,B-02-02\n1,2,3,C-03-01\n9,8,7,C-03-02\n";
  assert.match(readLocations(months).errors[0], /no product column found/);
  assert.equal(readTable("Order,Jan,Feb,Mar,Date\n1,5,6,7,2026-01-01\n1,3,4,2,2026-01-01\n").at.sku, undefined);
  // 8. The join says what it did not do: with no table passed on (a JSON round trip) it does not claim to have looked at other columns.
  const loc = readLocations(csv("SKU,Bin,Qty", R(20, (i) => `S${pad(i, 3)},A-01-${pad(i + 1)},1`)));
  const back = JSON.parse(JSON.stringify(loc)), orders = csv("Order,SKU,Qty,Date", R(20, (i) => `${i},X${i},1,2026-01-01`));
  assert.match(joinOrders(back, orders).errors[0], /I did not look at the other columns of your location file/);
  // 9. A workbook with a sheet of notes and a sheet of stock: the sheet with a product and a place is read.
  const inline = (ref, v) => `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;
  const bytes = workbook([{ name: "Notes", rows: `<row r="1">${inline("A1", "Stock list, June")}</row>` },
    { name: "Stock", rows: `<row r="1">${inline("A1", "SKU")}${inline("B1", "Bin")}${inline("C1", "Qty")}</row><row r="2">${inline("A2", "S1")}${inline("B2", "A-01-01")}<c r="C2"><v>4</v></c></row>` }]);
  const sheet = toCsv(bytes, looksLikeLocations);
  assert.equal(sheet.sheet, "Stock"); assert.deepEqual(readLocations(sheet.text).items, [{ product: "S1", place: "A-01-01", qty: 4 }]);
});

test("locations: the five opened cases of the sealed half are read, not asked, and the reading is said", () => {
  const { readLocations } = require("../lib/locations"), cases = JSON.parse(fs.readFileSync(path.join(__dirname, "locations_opened_1.json"), "utf8")).cases;
  const said = { x001: /^"Location" says "Main warehouse" in every row, so the place is read from "Sublocation"/, x002: /^"Location" says "Main warehouse" in every row, so the place is read from "Sublocation"/,
    x003: /^"nummer" is read as the product: the place is certain \("lager_platz"\)/, x004: /^"nummer" is read as the product: the place is certain \("lager_platz"\)/, x005: /^No column is called a place, so "Segment" is read as the place: .*"Magazyn" names the warehouse/ };
  for (const c of cases) {
    const r = readLocations([c.header, ...c.rows].join("\n") + "\n");
    assert.deepEqual([r.errors, r.header[r.at.product], r.header[r.at.place], r.items.length], [[], c.truth.product, c.truth.place, c.rows.length], c.id);
    assert.match(r.warnings[0], said[c.id], c.id);
  }
  // Two columns that could be the place are still asked; a quantity is no rival; a list with a name or an order number in place of a product is not taken.
  const R = (n, f) => Array.from({ length: n }, (_, i) => f(i)), csv = (h, rows) => [h, ...rows].join("\n") + "\n";
  const two = readLocations(csv("Item,Location,Sublocation,Zone", R(12, (i) => `S${i},Main,A-0${1 + i % 4}-01,Z-${1 + i % 3}`)));
  assert.match(two.errors[0], /every row has the same place.*Is the place in "Sublocation" \(.*\) or "Zone"/);
  const qty = readLocations(csv("Item,Location,Sublocation,Quantity", R(12, (i) => `S${i},Main,A-0${1 + i % 4}-01,${i + 5}`)));
  assert.deepEqual([qty.errors, qty.header[qty.at.place]], [[], "Sublocation"]);
  assert.match(readLocations(csv("Naam,Bovenliggende locatie,Actief", R(12, (i) => `Rek ${i},A-0${1 + i % 4}-01,ja`))).errors[0] ?? "", /Is the product in/);
});

test("orders: the same file with other product codes gives the same mapping onto the warehouse (ties go by first appearance, not by spelling)", () => {
  const { readOrders } = require("../lib/orders");
  const wh = { all: new Set(["A", "B", "C", "D", "E", "F"]), face: new Set(["A", "B", "C", "D", "E", "F"]), demand: { A: 6, B: 5, C: 4, D: 3, E: 2, F: 1 } };
  // Four products sell one unit each or two (ties), one sells three; the codes are renamed in two ways that put the names in opposite orders.
  const rows = [["1", "p1", 1], ["1", "p2", 1], ["2", "p3", 1], ["2", "p4", 3], ["3", "p5", 1], ["3", "p1", 1]];
  const text = (name, clock) => (clock ? "order,sku,qty,time\n" : "order,sku,qty\n") + rows.map(([o, s, q], i) => `${o},${name[s]},${q}${clock ? `,2026-03-0${1 + (i % 2)} ${String(8 + i).padStart(2, "0")}:00` : ""}`).join("\n") + "\n";
  const up = { p1: "a", p2: "b", p3: "c", p4: "d", p5: "e" }, down = { p1: "z5", p2: "z4", p3: "z3", p4: "z2", p5: "z1" };
  const lines = (r) => JSON.stringify(r.waves.map((w) => w.orders.map((o) => o.lines)));
  for (const clock of [true, false]) {
    const x = readOrders(text(up, clock), wh), y = readOrders(text(down, clock), wh);
    assert.deepEqual([x.errors, y.errors], [[], []]);
    assert.equal(lines(x), lines(y), `clock ${clock}: other names, same places`);
  }
  // The product that sells most (p4, three units) stands in the warehouse's best place; p1 (two units) in the next; the tied ones in order of appearance.
  const r = readOrders(text(down, true), wh), all = r.waves.flatMap((w) => w.orders.flatMap((o) => o.lines));
  assert.deepEqual([all.filter((l) => l === "A").length, all.filter((l) => l === "B").length], [3, 2]);
});

test("columns: names are read by their parts in eleven languages, the cells break ties, and what is not clear is asked with the setting that settles it", () => {
  const { readColumns, readingSentence, askSentence } = require("../lib/columns"), { when } = require("../lib/csv");
  const cellOf = (c) => { const a = when(c, "dmy"); return a.kind ? a : when(c, "mdy"); };
  const read = (header, rows = [], extra = {}) => { const r = readColumns(header, rows.map((cells) => ({ cells })), { when: cellOf, ...extra }); return { ...r, got: Object.fromEntries(r.reading.map((x) => [x.field, x.column])) }; };
  // [header, what it must be read as]: by the parts of the names, header only
  const right = [
    [["Invoice Code", "Item Name", "Item Quantity", "Transaction At"], { order: "Invoice Code", sku: "Item Name", qty: "Item Quantity", time: "Transaction At" }],
    [["Nomor_Faktur", "Nama_Barang", "Kuantitas", "Tanggal"], { order: "Nomor_Faktur", sku: "Nama_Barang", qty: "Kuantitas", time: "Tanggal" }],
    [["purchase_order", "commodity", "award_date"], { order: "purchase_order", sku: "commodity", time: "award_date" }],
    [["product_code", "product_category", "unit_price", "order_date", "order_id", "quantity"], { order: "order_id", sku: "product_code", qty: "quantity", time: "order_date" }],
    [["Bestellnummer", "Artikelnummer", "Menge", "Bestelldatum", "Kundennummer"], { order: "Bestellnummer", sku: "Artikelnummer", qty: "Menge", time: "Bestelldatum" }],
    [["N° de commande", "Référence produit", "Quantité", "Date de commande"], { order: "N° de commande", sku: "Référence produit", qty: "Quantité", time: "Date de commande" }],
    [["Número de pedido", "Código de producto", "Cantidad", "Fecha del pedido", "Precio unitario"], { order: "Número de pedido", sku: "Código de producto", qty: "Cantidad", time: "Fecha del pedido" }],
    [["Número do pedido", "Código do produto", "Quantidade", "Data do pedido", "Preço"], { order: "Número do pedido", sku: "Código do produto", qty: "Quantidade", time: "Data do pedido" }],
    [["Numero ordine", "Codice articolo", "Quantità", "Data ordine"], { order: "Numero ordine", sku: "Codice articolo", qty: "Quantità", time: "Data ordine" }],
    [["注文番号", "商品コード", "数量", "注文日時", "単価"], { order: "注文番号", sku: "商品コード", qty: "数量", time: "注文日時" }],
    [["주문번호", "상품코드", "수량", "주문일시", "금액"], { order: "주문번호", sku: "상품코드", qty: "수량", time: "주문일시" }],
    [["订单号", "商品编号", "数量", "下单时间", "单价"], { order: "订单号", sku: "商品编号", qty: "数量", time: "下单时间" }],
    [["Sipariş No", "Ürün Kodu", "Adet", "Sipariş Tarihi", "Fiyat"], { order: "Sipariş No", sku: "Ürün Kodu", qty: "Adet", time: "Sipariş Tarihi" }],
    [["Receipt", "EAN", "Units", "Timestamp"], { order: "Receipt", sku: "EAN", qty: "Units", time: "Timestamp" }],
    [["ORDER_ID", "SKU", "PCS", "DATE"], { order: "ORDER_ID", sku: "SKU", qty: "PCS", time: "DATE" }],
    [["TicketNo", "MaterialNumber", "Qty", "CreatedAt"], { order: "TicketNo", sku: "MaterialNumber", qty: "Qty", time: "CreatedAt" }],
    [["Order ID", "Order Date", "Ship Date", "Customer ID", "Product ID", "Quantity", "Sales"], { order: "Order ID", sku: "Product ID", qty: "Quantity", time: "Order Date" }],
  ];
  for (const [header, want] of right) { const r = read(header); assert.deepEqual([r.got, r.ask.length], [want, 0], `${header.join(" | ")}: ${JSON.stringify(r.got)} ${r.ask.map((a) => askSentence(a))}`); }
  // "Never wrong without a word": a second date, a second number that could be the quantity, are named in the answer.
  const two = read(["Order ID", "Order Date", "Ship Date", "Product ID", "Quantity", "Unit Price"]);
  assert.deepEqual(two.seen.map((x) => x.column), ["Ship Date"]);
  assert.match(readingSentence(two), /^Your file was read as: order number = "Order ID", product = "Product ID", quantity = "Quantity", time = "Order Date"; also in the file, not used: "Ship Date" \(looks like a date or time\)\.$/);
  // Words are not names: a category is not a product, an order date is not an order, a unit price is not a quantity, a stock level is not a SKU.
  const trap = read(["order_date", "product_category", "unit_price", "customer_name", "in_stock"]);
  assert.deepEqual([trap.got, trap.ask.map((a) => a.field)], [{ time: "order_date" }, ["order", "sku"]]);
  // Two columns for date and time belong together (by their cells, not by what they are called).
  const rows = [["A1", "X", "2026-03-02", "09:15:00", "2"], ["A1", "Y", "2026-03-02", "09:15:00", "1"], ["A2", "X", "2026-03-02", "10:40:00", "1"]];
  const joined = read(["Transaction", "Item", "Date", "Time", "Quantity"], rows);
  assert.deepEqual([joined.got.time, joined.joined !== null, joined.ask.length], ["Date + Time", true, 0]);
  const dmy = read(["Transaction", "Item", "Datum", "Uhrzeit", "Menge"], rows);
  assert.deepEqual([dmy.got.time, dmy.joined !== null], ["Datum + Uhrzeit", true]);
  // The cells break a tie, never a name: two quantity-like names, one with decimals and prices in it, are asked.
  const tie = read(["order", "sku", "qty_ordered", "qty_confirmed"], [["1", "A", "2", "2"], ["2", "B", "1", "1"]]);
  assert.deepEqual([tie.ask.map((a) => a.field), tie.ask[0].candidates.map((c) => c.column)], [["qty"], ["qty_ordered", "qty_confirmed"]]);
  assert.equal(askSentence(tie.ask[0]), 'Is the quantity in "qty_ordered" (2, 1) or "qty_confirmed" (2, 1)? Add --column "qty=qty_ordered" to say so.');
  assert.equal(askSentence(tie.ask[0], false), 'Is the quantity in "qty_ordered" (2, 1) or "qty_confirmed" (2, 1)? Set columns {"qty": "qty_ordered"} to say so.'); // the page asks with the object, not the command line
  // A name the cells contradict is asked, not read: a "quantity" of dates.
  const odd = read(["order", "sku", "quantity"], [["1", "A", "2026-01-01"], ["2", "B", "2026-01-02"]]);
  assert.deepEqual([odd.got.qty, odd.ask.map((a) => a.field)], [undefined, ["qty"]]);
  // The caller's own columns win and are said to be asked for; a column that is not in the header is refused.
  const own = read(["id", "thing", "n"], [], { chosen: { order: "id", sku: "thing", qty: "n" } });
  assert.deepEqual([own.got, own.reading.map((x) => x.how)], [{ order: "id", sku: "thing", qty: "n" }, ["asked", "asked", "asked"]]);
  assert.throws(() => read(["a"], [], { chosen: { order: "zzz" } }), /columns: "zzz" is not in the header \(a\)/);
  assert.throws(() => read(["a"], [], { chosen: { colour: "a" } }), /unknown field "colour"/);
  // Nothing named at all: asked, with no candidate invented from the cells.
  const none = read(["x", "y", "z"], [["1", "2", "3"]]);
  assert.deepEqual([none.ask.map((a) => [a.field, a.candidates.length]), none.reading], [[["order", 0], ["sku", 0]], []]);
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

test("run: every order of each sample file is packed or named, and with stock enough packed", () => {
  // The rules of the people and why answers; every order released at once, so a file of two days is one run.
  const { freeze } = require("../lib/spec"), { runJob } = require("../lib/engine");
  for (const [name, pickers] of [["morning_peak", 4], ["long_orders", 7], ["single_lines", 5], ["webshop", 1]]) {
    const orders = { file: `samples/people/${name}.csv`, ...(name === "webshop" ? { skuMapping: "by-demand" } : {}) };
    const { job, inputs } = freeze({ orders, release: { mode: "asap" }, pickers, packers: 4, hours: 12, forklifts: 0, rules: { stockRule: "enough", lineRule: "visit" }, seed: 1 }, lab);
    const r = runJob(job, inputs), o = r.orderOutcome, named = Object.values(o.byReason).reduce((x, v) => x + v, 0);
    assert.equal(o.packed + named, o.total, `${name}: ${o.total} orders, ${o.packed} packed, ${named} named`);
    assert.deepEqual([name, r.status, r.finished, o.total - o.packed, o.unpacked.slice(0, 3)], [name, "ok", true, 0, []]);
  }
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
  for (const [layout, why] of [[{ aisleWidthM: 3 }, /1\.2 to 2\.4/], [{ eastBays: 1 }, /whole number/], [{ swaps: "all" }, /must be a list/]]) await refuses(use("layout", { layout }), why);
  const wrong = await use("layout", { layout: { swaps: [["H-10-22", "NOPE"]] } });
  assert.ok(!wrong.supported && /does not exist/.test(wrong.reason));
});

test("layout: a block of shop shelving as a shop owner writes it, built, run, and refused in words", async () => {
  const block = { aisles: 4, aisleLengthM: 6, aisleWidthM: 1.8, levels: 3 };
  const made = await use("layout", { layout: block, seeds: [1] });
  assert.equal(made.supported, true, JSON.stringify(made.problems));
  assert.equal(made.parameters.bays, 5);
  const r = await use("run", { trial: { hours: 0.5, pickers: 3, packers: 2, layout: block }, seeds: [1] });
  assert.equal(r.settings[0].trials[0].status, "ok");
  assert.ok(r.settings[0].metrics.pickedLines.mean > 0);
  for (const [layout, why] of [[{ aisles: 21 }, /aisles is 21; it must be how many picking aisles, whole number 1 to 20/], [{ aisles: 6, aisleLengthM: 7 }, /say 6\.0 or 7\.2 m/],
    [{ aisles: 6, packing: "back" }, /"front-middle"/], [{ aisles: 6, westBays: 3 }, /westBays is not a block layout key \(it belongs to the CAD warehouse/]]) await refuses(use("layout", { layout }), why);
  await refuses(use("run", { trial: { forklifts: 1, layout: block }, seeds: [1] }), /no reach truck/);
  await refuses(use("run", { trial: { layout: block, rules: { carrier: "trolley" } }, seeds: [1] }), /trolleys are not built for this floor/);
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
  assert.match(r.text.replace(/^Your file was read as:.*\n\n/, ""), /^Waiting at packing\. With one more packer \(2\), \d+ of \d+ late orders are on time/);
  assert.equal(r.moment.place, "packing");
  inWords(r);
  const again = await use("why", { file: csvFile, pickers: 8, packers: 1 });
  assert.deepEqual([again.ran, again.answer], [0, r.answer]);
  // A file with quantities: a row is one visit, as in the people answer, and the answer says so in words.
  const qty = file("why_qty.csv", "order,sku,qty\n" + whyCases.CASES.bench.text.trim().split("\n").slice(1, 9).map((l) => l.split(",").slice(0, 2).join(",") + ",12").join("\n") + "\n");
  const v = await use("why", { file: qty, pickers: 2, unitSec: 1.5 });
  inWords(v);
  assert.match(v.assumptions.join("\n"), /each further unit of the row adds 1\.5 s \(your setting\)/);
  // In the terminal: 80 columns as people, and the options the answer is about as its last line (also in the tool's text).
  const { whyPage } = require("../lib/terminalPage"), page = whyPage(v, { width: 80, words: require("../lib/whyWords").words("en"), also: crewWordsOf("en").also });
  assert.ok(page.split("\n").every((l) => l.length <= 80), page);
  assert.ok(v.also.length && !v.also.some((o) => o.option === "unitSec"), "unitSec was given: not offered again");
  assert.match(page, /\nYou can also say: --[^]*\.\n$/);
  assert.match(v.text, /\nYou can also say: --[^\n]*\.\n$/);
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
const crew = require("../lib/crew"), { render, words: crewWordsOf } = require("../lib/crewWords");
test("crewWords: the Korean table (crewWords.ko.js) has exactly the English keys, each of the same type and arguments", () => {
  const EN = require("../lib/crewWords").LANGS.en, KO = require("../lib/crewWords.ko");
  assert.deepEqual(Object.keys(KO).sort(), Object.keys(EN).sort(), "the Korean crew table must have exactly the keys of crewWords.js");
  for (const k of Object.keys(EN)) assert.ok(typeof KO[k] === typeof EN[k] && (typeof EN[k] !== "function" || KO[k].length === EN[k].length), `crew word ${k}: differs in type or arguments`);
  // the why answer's table (whyWords.ko.js) the same way, its groups of words included
  const WEN = require("../lib/whyWords").LANGS.en, WKO = require("../lib/whyWords.ko");
  assert.deepEqual(Object.keys(WKO).sort(), Object.keys(WEN).sort(), "the Korean why table must have exactly the keys of whyWords.js");
  for (const k of Object.keys(WEN)) {
    assert.ok(typeof WKO[k] === typeof WEN[k] && (typeof WEN[k] !== "function" || WKO[k].length === WEN[k].length), `why word ${k}: differs in type or arguments`);
    if (WEN[k] && typeof WEN[k] === "object" && !Array.isArray(WEN[k])) assert.deepEqual(Object.keys(WKO[k]).sort(), Object.keys(WEN[k]).sort(), `why words ${k}: other keys`);
  }
});
// model(pickers, packers, seed) -> { pickedAt, packedAt, waitingAtLastArrival, lastArrival }; the planner asks, the model answers.
function ask(question, model, ctx = {}, lang) {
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
  return { decision, seen, words: render(decision, { origin: 480, deadline: question.deadline, deadlineImpossible: question.deadlineImpossible, lastArrival: 0, seeds: question.seeds.length, hi: question.hi, hours: 8, packers: question.packers, timeColumn: "time", start: null, clamped: 0, mapping: false, day: null, linesPerWave: 24, waveWindowMin: 30, ...ctx }, lang) };
}
// little: 5 (the rule before 2026-12-27): the made-up shifts below were built around it; they test the planner, not where the line is (that test sets little: undefined).
const Q = (extra = {}) => ({ lo: 1, hi: 8, seeds: [1, 2, 3], packers: 4, deadline: null, deadlineImpossible: false, little: 5, ...extra });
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
  // Each step saves little, but two steps add up to more than little: said, with the larger crew (tried once).
  assert.match(words.answer, /^6 pickers are enough.*A seventh picker would save 4 min, which is little \(under 5 min\)\. But small steps add up: 8 pickers would have it packed 6 min earlier, at \d\d:\d\d \(one try\)\. 5 pickers and 4 packers do it by \d\d:\d\d\.$/);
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
  assert.match(words.limit, /^Packing sets the finish, so the answer is one more packer.*With 5 packers it would be packed at /);
  assert.ok(!/more pickers would still help/i.test(words.limit));
});

test("people: small steps add up (2023-01-16 in Chrome): the table's larger crews are said, not hidden", () => {
  // 3 pickers 13:02; a fourth saves 9 min (little: 15), but 5 finish at 12:39 and 7 at 12:29. 3 stays the answer.
  // The day's first trip was an hour before this test's 08:00, so every time here is an hour later.
  const at = { 1: 760, 2: 460, 3: 362, 4: 353, 5: 339, 6: 337, 7: 329, 8: 327 };
  const { decision, words } = ask(Q({ little: undefined }), (p, k, seed) => ({ pickedAt: at[p] - 4 + seed / 10, packedAt: at[p] + seed / 10 }));
  assert.deepEqual([decision.mode, decision.recommended, decision.addsUp.pickers], ["knee", 3, 5]);
  assert.match(words.answer, /^3 pickers are enough: the last order is packed at 14:02.* A fourth picker would save 9 min, which is little \(under 15 min\)\. But small steps add up: 5 pickers would have it packed 23 min earlier, at 13:39 \(one try\)\. The earliest finish tried is at 13:27, with 8 pickers \(one try\)\.$/);
});

test("people: a smaller crew inside the noise of the tries is named beside the pick", () => {
  // 3 pickers finish at minute 80, 2 at 87; the tries differ by 12 min: 2 is a near tie and is said.
  const at = { 1: 300, 2: 87, 3: 80, 4: 79, 5: 78, 6: 78, 7: 78, 8: 78 }, model = (p, k, seed) => ({ pickedAt: at[p] - 4 + (seed - 1) * 6, packedAt: at[p] + (seed - 1) * 6 });
  const { decision, words } = ask(Q(), model);
  assert.deepEqual([decision.recommended, decision.nearBelow.pickers, Math.round(decision.nearBelow.later.mean)], [3, 2, 7]);
  assert.match(words.answer, /With 2 pickers the last order is packed 7 min later, within the 12 min the tries differ by\./);
  // Tries that agree: 7 min is outside their noise, and nothing is said.
  const calm = ask(Q(), (p, k, seed) => ({ pickedAt: at[p] - 4 + seed / 10, packedAt: at[p] + seed / 10 }));
  assert.equal(calm.decision.nearBelow, null);
  assert.doesNotMatch(calm.words.answer, /within the/);
});

test("people: without packers the answer finds both numbers, fewest people first, and says when one person may do both", () => {
  const model = (pick, pack) => (p, k, seed) => ({ pickedAt: pick(p) + seed / 10, packedAt: Math.max(pick(p) + 4, pack(k)) + seed / 10, packBusyMin: 60 });
  // A small shop: orders until minute 100; one picker and one packer keep up.
  const small = ask(Q({ packers: null }), model((p) => Math.max(106, 20 + 80 / p), (k) => 20 + 60 / k));
  assert.deepEqual([small.decision.recommended, small.decision.packers, small.decision.packersFound], [1, 1, true]);
  assert.match(small.words.answer, /^1 picker and 1 packer are enough: the last order is packed at 09:50.*In a shop this small one person often picks and packs\. The model keeps the two jobs apart, so 1 picker and 1 packer means 2 people here/);
  assert.ok(small.seen.length <= 18, `${small.seen.length} trials`); // 14 before the chart's packers were taken on the mean over every seed (1 and 8 packers at 8 pickers, two seeds more each)
  // Packing-heavy: 300 min of packing work, picking done by 150 from 5 pickers on. The fewest packers that keep up with
  // 8 pickers are found first (3; none below 300 / (finish + little) is tried), then the pickers at 3, then one packer
  // fewer at the pick (2: 26 min later, said).
  const heavy = ask(Q({ packers: null }), (p, k, seed) => ({ pickedAt: Math.max(150, 24 + 600 / p) + seed / 10, packedAt: Math.max(Math.max(150, 24 + 600 / p) + 4, 300 / k + 30) + seed / 10, packBusyMin: 300 }));
  const d = heavy.decision, tried = new Set(heavy.seen.map((t) => `${t.pickers}/${t.packers}`));
  assert.deepEqual([d.recommended, d.packers, d.packersFound], [5, 3, true]);
  assert.match(heavy.words.answer, /With 2 packers it would be 26 min later, at 11:00 \(one try\)\./);
  assert.ok(!tried.has("8/1"), "a packer count that cannot do the work was tried");
  assert.ok(d.rows.every((r) => r.packers === d.chartPackers), "the picker rows are at one packer count, as the chart draws them");
  assert.match(heavy.words.answer, new RegExp(`^${d.recommended} pickers and ${d.packers} packers are enough: `));
  assert.ok(heavy.words.table.rows.every((r) => /^\d+$/.test(r[1])), "the table has the packers of every crew");
  assert.ok(heavy.seen.length <= 20, `${heavy.seen.length} trials`);
  assert.ok(!/wrong answer/.test(heavy.words.limit));
  assert.ok(!/8 packers is the most this model has/.test(heavy.words.limit), heavy.words.limit); // one more packer was tried: the packer search
  // A deadline: the fewest packers that still meet it, then the fewest pickers.
  const dl = ask(Q({ packers: null, deadline: 160 }), (p, k, seed) => ({ pickedAt: Math.max(150, 24 + 600 / p) + seed / 10, packedAt: Math.max(Math.max(150, 24 + 600 / p) + 4, 300 / k + 30) + seed / 10, packBusyMin: 300 }));
  assert.deepEqual([dl.decision.mode, dl.decision.recommended, dl.decision.packers], ["deadline", 5, 3]);
  // A deadline no crew meets: the best named is the most pickers with 8 packers, not with the chart packers.
  const none = ask(Q({ packers: null, deadline: 100 }), (p, k, seed) => ({ pickedAt: Math.max(150, 24 + 600 / p) + seed / 10, packedAt: Math.max(Math.max(150, 24 + 600 / p) + 4, 300 / k + 30) + seed / 10, packBusyMin: 300 }));
  assert.match(none.words.answer, /^No crew of up to 8 pickers has every order packed by 09:40: even 8 pickers and 8 packers finish at 10:34\./);
  assert.ok(dl.decision.crew.packed.max <= 160);
  assert.match(dl.words.answer, new RegExp(`^Plan ${dl.decision.recommended} pickers and ${dl.decision.packers} packers: on every try`));
  // Packing runs on after picking at the pick, though the packers kept up with 8 pickers (the packing tail grows as fewer
  // pickers deliver later): one more packer saves more than little on every try, so the answer takes it and says so.
  const tail = ask(Q({ packers: null, little: 11 }), (p, k, seed) => ({ pickedAt: 150 + seed / 10, packedAt: 154 + (64 + 32 * (8 - p)) / k + seed / 10, packBusyMin: 100 }));
  // Then one more of both (diagonalOf): 2 pickers and 6 packers save 15 min over 1 and 5, more than little (11): taken, and said.
  assert.deepEqual([tail.decision.recommended, tail.decision.chartPackers, tail.decision.packers, tail.decision.together.pickers, tail.decision.together.packers], [2, 4, 6, 1, 5]);
  assert.match(tail.words.answer, /^2 pickers and 6 packers are enough: the last order is packed at 11:17\..* With 1 picker and 5 packers the last order would be packed 15 min later, at 11:32: one more picker and one more packer together/);
  assert.ok(!/With 4 packers it would be|With 5 packers it would be/.test(tail.words.answer), "the packers below the answer are said twice");
  assert.ok(tail.seen.length <= 27, `${tail.seen.length} trials`); // 22 before the diagonal (its tries on every seed, twice: 1+5 to 2+6, then 3+7 settled and not taken)
});

test("people: hours paid in every row, a crew with 3 people fewer within 30 min named, the two-day headline with packers", () => {
  const { decision, words } = ask(Q(), byPickers);
  // Hours paid: (pickers + packers) x the time from the start to the last order packed, as data and as a column.
  for (const r of decision.rows) if (r.packed) assert.equal(r.hoursPaid, Math.round((r.pickers + 4) * r.packed.mean / 60 * 10) / 10);
  const col = words.table.columns.indexOf("Hours paid");
  assert.equal(col, 4);
  assert.ok(words.table.rows.every((r) => r[col] === "–" || /^\d+\.\d h$/.test(r[col])), words.table.rows.map((r) => r[col]).join(" "));
  assert.match(words.table.note, /Hours paid: pickers and packers together, times the time from the start to the last order packed\./);
  // The crew named: the fewest people of those tried with 3 or more fewer and within 30 min, then the earliest; none otherwise.
  const crewRow = (pickers, packers, mean, tried = 3) => ({ ok: true, pickers, packers, packed: { mean }, tried });
  const answer = { packed: { mean: 300 } };
  assert.deepEqual(crew.fewerPeopleOf(7, 6, answer, [crewRow(7, 6, 300), crewRow(6, 6, 305), crewRow(5, 4, 322, 1), crewRow(6, 4, 310), crewRow(4, 4, 340)]),
    { pickers: 5, packers: 4, fewer: 4, later: 22, packed: { mean: 322 }, tries: 1 });
  assert.equal(crew.fewerPeopleOf(7, 6, answer, [crewRow(6, 5, 301), crewRow(4, 4, 331)]), null); // 2 fewer is not enough; 31 min is not within 30
  const said = render({ ...decision, fewerPeople: { pickers: 5, packers: 4, fewer: 4, later: 22, packed: { mean: 322 }, tries: 1 } }, { origin: 480, deadline: null, lastArrival: 0, seeds: 3, hi: 8, hours: 8, packers: 4, file: [] });
  assert.match(said.answer, / With 5 pickers and 4 packers, 4 people fewer, the last order is packed 22 min later \(one try\)\./);
  assert.match(render({ ...decision, fewerPeople: { pickers: 5, packers: 4, fewer: 4, later: 22, tries: 3 } }, { origin: 480, deadline: null, lastArrival: 0, seeds: 3, hi: 8, hours: 8, packers: 4, file: [] }, "ko").answer, /피커 5명과 포장 인원 4명이면 4명 적고, 마지막 주문은 22분 늦게 포장됩니다\./);
  // The headline over two days names the packers the tool found, in both languages; the user's own packers are not repeated.
  const { headline } = require("../lib/crewDays"), part = (role, day, units, pickers, packers, found) => ({ role, day, units, decision: { recommended: pickers, packers, packersFound: found, mode: "knee", limit: { kind: "pickers" } } });
  assert.equal(headline([part("normal", "2027-03-12", 3412, 2, 1, true), part("busiest", "2027-11-27", 46338, 6, 3, true)], { hi: 8 }), "On a normal day (12 March, 3,412 units) 2 pickers and 1 packer are enough; on your busiest day (27 November, 46,338 units) you need 6 pickers and 3 packers.");
  assert.equal(headline([part("normal", "2027-03-12", 3412, 2, 1, true), part("busiest", "2027-11-27", 46338, 6, 3, true)], { hi: 8 }, "ko"), "평소 하루(3월 12일, 3,412개)에는 피커 2명과 포장 인원 1명이면 충분합니다. 가장 바쁜 날(11월 27일, 46,338개)에는 피커 6명과 포장 인원 3명이 필요합니다.");
  assert.equal(headline([part("normal", "2027-03-12", 3412, 3, 2, true), part("busiest", "2027-11-27", 9000, 3, 2, true)], { hi: 8 }), "3 pickers and 2 packers are enough on a normal day (12 March, 3,412 units) and on your busiest day (27 November, 9,000 units) alike.");
  assert.equal(headline([part("normal", "2027-03-12", 3412, 2, 4, false), part("busiest", "2027-11-27", 46338, 6, 4, false)], { hi: 8 }), "On a normal day (12 March, 3,412 units) 2 pickers are enough; on your busiest day (27 November, 46,338 units) you need 6.");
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

test("people: orders never packed are counted and said; held ones make the try unfinished, short ones do not", () => {
  const sentences = (r) => inWords({ ...r, text: [r.answer, r.limit, ...r.problems].join(" ") });
  const rec = (byReason, packed) => ({ status: "ok", finished: true, metrics: { finishedAtMin: 90, lastPickAtMin: 80 }, backlog: [], evidence: {},
    orderOutcome: { total: 10, packed, byReason: { held: 0, nothing: 0, packing: 0, picking: 0, "not-released": 0, other: 0, ...byReason } } });
  assert.deepEqual([crew.summarize(rec({}, 10), []).finished, crew.summarize(rec({}, 10), []).unpacked], [true, 0]);
  assert.deepEqual([crew.summarize(rec({ held: 2 }, 8), []).finished, crew.summarize(rec({ held: 2 }, 8), []).unpacked], [false, 2]);
  assert.equal(crew.summarize(rec({ nothing: 1 }, 9), []).finished, true);
  const all = ask(Q(), (p, k, seed) => ({ ...byPickers(p, k, seed), unpacked: 0 }));
  assert.ok(all.words.assumptions.includes("Every order of the file is packed on every try; the finish is the last one."));
  sentences(all.words);
  const held = ask(Q(), (p, k, seed) => ({ ...byPickers(p, k, seed), unpacked: 0, ...(p === 8 && seed === 1 && { finished: false, unpacked: 2, unpackedWhy: ["held"] }) }));
  assert.match(held.words.problems.join("\n"), /8 pickers, 4 packers, try 1: 2 orders of the file never packed \(held as an exception at packing\); this try counts as not finished/);
  sentences(held.words);
  const short = ask(Q(), (p, k, seed) => ({ ...byPickers(p, k, seed), unpacked: 1, unpackedWhy: ["nothing"] }));
  assert.ok(short.words.assumptions.some((a) => /^1 order of the file is never packed on each try: every line short/.test(a)));
  sentences(short.words);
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
    // Crowding in this model is a narrow-aisle worst case (docs/data/model-check.md): said once, only when aisles matter.
    assert.equal((words.limit.match(/worst case for narrow aisles/g) || []).length, beyond === "aisles" ? 1 : 0, words.limit);
  }
  const crowded = ask(Q(), (p, k, seed) => ({ ...byPickers(p, k, seed), waitPct: 12 }));
  assert.equal(crowded.decision.limit.beyond === "aisles", false);
  assert.match(crowded.words.limit, /Pickers wait 12 % of their time in the aisles here, which is the worst case for narrow aisles where nobody can pass/);
  assert.match(ask(Q(), cases.aisles).words.limit, /with one more\. This is the worst case for narrow aisles/);
  const packingBound = ask(Q(), (p, k, seed) => ({ pickedAt: 20 + 300 / p + seed, packedAt: Math.max(25 + 300 / p, 200 - 30 * (k - 4)) + seed, waitPct: 30 }));
  assert.equal(packingBound.decision.limit.kind, "packing");
  assert.doesNotMatch(packingBound.words.limit, /narrow aisles/);
  // A row with a quantity is one visit; the unit time is the measured default unless given.
  const units = (unitSec) => render(crowded.decision, { origin: null, deadline: null, lastArrival: 0, seeds: 3, hi: 8, hours: 8, packers: 4, start: null, clamped: 0, file: [crewWordsOf("en").units(unitSec ?? require("../../src/core/sim/visitUnit").VISIT_UNIT_SEC, unitSec != null)] }).assumptions.join("\n");
  assert.match(units(null), /A row is one visit to its shelf.*adds 0.9 s \(measured on a real pick log/);
  assert.match(units(4.3), /adds 4.3 s \(your setting\)/);
  assert.doesNotMatch(units(null), /Every unit counts as one pick/);
});

// A day with every order there at the start and no deadline climbs from 1 and 1 (crew.js climbOf): picks end at 30 + 300 / p,
// packing at 20 + 200 / k, the last order 3 min after the later of the two, and a minute later per seed.
const climbModel = (work) => (p, k, seed) => { const pickedAt = 30 + work / p; return { pickedAt, packedAt: Math.max(pickedAt, 20 + 200 / k) + 3 + seed }; };
test("people: a day that climbs names up to three crews, fewest people first, and asks when it has to be out", () => {
  const { decision, seen, words } = ask(Q({ packers: null, little: undefined, climb: true }), climbModel(300));
  assert.equal(decision.mode, "climb");
  // 1+1 (335) -> 2+1 (225: picking ended long before, so a packer next) -> 2+2 (185) -> 3+2 (135); a fourth picker saves 10 min
  // (one try: not a clear no, so the mean over every seed decides: 10, little) and a third packer nothing.
  assert.deepEqual(decision.rows.map((r) => `${r.pickers}+${r.packers}`), ["1+1", "2+1", "2+2", "3+2"]);
  assert.deepEqual(decision.climb.named.map((r) => [r.pickers, r.packers, r.complete]), [[1, 1, true], [2, 1, true], [3, 2, true]]);
  assert.deepEqual([decision.shown, decision.packers, decision.climb.stop.kind, decision.climb.stop.next], [1, 1, "little", { pickers: 4, packers: 2 }]);
  assert.ok(seen.length <= 17, `${seen.length} tries`); // with one try of 3 and 3 at the stop (the pair step: a clear no)
  assert.equal(words.answer.split(". ")[0], "1 picker and 1 packer get this day out by 13:35, 2 and 1 by 11:45, 3 and 2 by 10:15");
  assert.match(words.answer, /Say when it has to be out and the answer names the crew./);
  assert.ok(!/enough/.test(words.answer + words.limit), words.answer);
  assert.match(words.assumptions[0], /^Packers are counted with the pickers: from 1 picker and 1 packer, one person more at a time/);
  assert.equal(words.table.columns[6], "Saved by the last person");
  const ko = render(decision, { origin: 480, deadline: null, seeds: 3, hi: 8, hours: 8, packers: null, lastArrival: 0 }, "ko");
  assert.match(ko.answer, /^이날 주문은 피커 1명과 포장 인원 1명이면 13:35까지, 2명과 1명이면 11:45까지, 3명과 2명이면 10:15까지 모두 포장됩니다. 언제까지/);
  assert.ok(!/충분/.test(ko.answer));
  // The race runs the crews named, on one try every one of them had.
  const plan = require("../lib/race").raceOf({ decision: { ...decision, originClock: "08:00" }, trials: seen.map((t) => ({ pickers: t.pickers, packers: t.packers, seed: t.seed, status: "ok", packedAt: t.summary.packedAt })) });
  assert.deepEqual(plan.crews.map((c) => [c.pickers, c.packers]), [[1, 1], [2, 1], [3, 2]]);
  assert.equal(plan.answer, 1);
  // Several days: the first crew named per day with its time, and the question once.
  const { headline } = require("../lib/crewDays"), part = (role, day, units) => ({ role, day, units, decision: { ...decision, originClock: "08:00" } });
  assert.equal(headline([part("normal", "2027-03-12", 300), part("busiest", "2027-11-27", 900)], { hi: 8 }),
    "On a normal day (12 March, 300 units) 1 picker and 1 packer are done by 13:35, on your busiest day (27 November, 900 units) by 13:35. Say when it has to be out and the answer names the crew.");
});
test("people: a day that climbs starts the sentence with the first crew done within a working day, or says none is", () => {
  const long = ask(Q({ packers: null, little: undefined, climb: true }), climbModel(3000));
  assert.deepEqual(long.decision.climb.named.map((r) => [r.pickers, r.packers]), [[7, 1], [8, 1]]); // 7 and 1: 461 min, within 480
  assert.ok(long.decision.climb.fewerOut);
  assert.match(long.words.answer, /^7 pickers and 1 packer get this day out by \d\d:\d\d \(fewer do not get it done in a working day\), 8 and 1 by /);
  const none = ask(Q({ packers: null, little: undefined, climb: true }), climbModel(6000));
  assert.equal(none.decision.climb.fits, false);
  assert.match(none.words.answer, /^No crew of up to 8 and 8 gets this day out in a working day of 8 hours\. The largest that still helps, 8 pickers and 1 packer, is done at \d\d:\d\d\.$/);
  assert.ok(!/Say when/.test(none.words.answer));
  // The user's packers: only pickers climb.
  const given = ask(Q({ packers: 2, little: undefined, climb: true }), climbModel(300));
  assert.ok(given.decision.rows.every((r) => r.packers === 2));
  assert.match(given.words.answer, /^1 picker gets this day out by \d\d:\d\d, 2 by /);
  // Picking and packing both hold the finish: one more of either saves nothing, one more of both much (the single_lines room).
  const balanced = ask(Q({ packers: null, little: undefined, climb: true }), (p, k, seed) => { const pickedAt = 30 + 300 / p; return { pickedAt, packedAt: Math.max(pickedAt, 30 + 300 / k) + 3 + seed }; });
  assert.deepEqual(balanced.decision.rows.map((r) => `${r.pickers}+${r.packers}`), ["1+1", "2+2", "3+3"]); // 4 and 4 save 25 min: under 2 x 15
  assert.deepEqual(balanced.decision.climb.stop.pair, { pickers: 4, packers: 4, scoutSaves: 25 });
  // A stuck try of a crew named: the crew is said from its good tries, the stuck one is reported; the race leaves that seed out.
  const stuck = ask(Q({ packers: null, little: undefined, climb: true }), (p, k, seed) => (p === 2 && k === 1 && seed === 2 ? { status: "stuck", finished: false } : climbModel(300)(p, k, seed)));
  assert.deepEqual(stuck.decision.climb.named.map((r) => `${r.pickers}+${r.packers}`), ["1+1", "2+1", "3+2"]);
  assert.match(stuck.words.answer, /^1 picker and 1 packer get this day out by 13:35, 2 and 1 by 11:4\d, 3 and 2 by 10:15\./);
  assert.ok(stuck.words.problems.some((p) => /2 pickers, 1 packer, try 2: pickers got stuck/.test(p)), stuck.words.problems.join(" | "));
  const plan2 = require("../lib/race").raceOf({ decision: { ...stuck.decision, originClock: "08:00" }, trials: stuck.seen.map((t) => ({ pickers: t.pickers, packers: t.packers, seed: t.seed, status: t.summary.status, packedAt: t.summary.packedAt ?? null })) });
  assert.notEqual(plan2.seed, 2);
  // With a deadline the day is searched as before.
  assert.notEqual(ask(Q({ packers: null, little: undefined, climb: true, deadline: 200 }), climbModel(300)).decision.mode, "climb");
});
test("people: a third packer within a minute of little is a close call, said in the first sentence; a sixth picker has its own", () => {
  // 2 packers finish 14.5 min after 8, whatever the pickers (between half and twice little: settled on every seed, taken).
  const model = (p, k, seed) => { const pickedAt = 60 + 600 / p + seed; return { pickedAt, packedAt: pickedAt + 4 + (k === 1 ? 60 : k === 2 ? 14.5 : 0) }; };
  const { decision, words } = ask(Q({ little: undefined, packers: null }), model);
  assert.deepEqual([decision.chartPackers, decision.closeCall && decision.closeCall.role, decision.closeCall && decision.closeCall.n], [2, "packer", 3]);
  assert.match(words.answer.split(". ")[0], /; a third packer is a close call$/);
  assert.match(render(decision, { origin: 480, deadline: null, seeds: 3, hi: 8, hours: 8, packers: null, lastArrival: 0 }, "ko").answer.split(". ")[1], /^3번째 포장 인원을 더 둘지는 기준선에 걸쳐 있습니다$/);
  const picker = ask(Q({ little: undefined, packers: 2 }), (p, k, seed) => { const f = { 1: 460, 2: 420, 3: 380, 4: 340, 5: 300, 6: 285.5, 7: 283.5, 8: 282.5 }[p] + seed; return { pickedAt: f - 4, packedAt: f }; });
  assert.equal(picker.decision.closeCall, null);
  assert.match(picker.words.answer, /A sixth picker would save 15 min, which is little \(under 15 min\)\./);
});
test("people: a short day without a deadline names the smallest crew tried; the assumed day sits in the first sentence, the round-the-clock lead last", () => {
  // Two pickers are done 56 min after the start: when it is out is the owner's question, so the smallest crew tried is said too.
  const short = (p, k, seed) => ({ pickedAt: 20 + 60 / p + seed, packedAt: 24 + 60 / p + seed });
  const a = ask(Q({ little: undefined }), short);
  assert.deepEqual([a.decision.recommended, a.decision.shortDay.pickers, a.decision.shortDay.packers], [2, 1, 4]);
  assert.match(a.words.answer, / 1 picker and 4 packers do it by 09:25 \(one try\)\.$/);
  // A deadline, or a long day: no such sentence.
  assert.equal(ask(Q({ little: undefined, deadline: 120 }), short).decision.shortDay, null);
  assert.equal(ask(Q({ little: undefined }), (p, k, seed) => ({ pickedAt: 200 + 60 / p + seed, packedAt: 204 + 60 / p + seed })).decision.shortDay, null);
  // Packers found (one more of both is taken: 3 and 3): a crew the answer already names (3 people fewer) is not named twice; the next smallest is.
  const found = ask(Q({ little: undefined, packers: null }), (p, k, seed) => ({ pickedAt: 20 + 60 / p + seed, packedAt: 24 + 60 / p + 30 / k + seed }));
  assert.deepEqual([found.decision.recommended, found.decision.packers, found.decision.fewerPeople.pickers, found.decision.fewerPeople.packers, found.decision.shortDay.pickers, found.decision.shortDay.packers], [3, 3, 2, 1, 1, 2]);
  assert.match(found.words.answer, /With 2 pickers and 1 packer, 3 people fewer, the last order is packed 29 min later \(one try\)\. 1 picker and 2 packers do it by 09:40 \(one try\)\.$/);
  // The day assumed: both times inside the crew sentence, the round-the-clock lead at the end; one assumed, only that one.
  const day = { start: "08:00", cutoff: "08:00", assumed: { start: true, cutoff: true }, roundTheClock: true, nightPct: 46, carried: 10, orders: 200, oneDay: true };
  const en = ask(Q({ little: undefined }), short, { workday: day }).words.answer;
  assert.match(en, /^2 pickers are enough: the last order is packed at 08:56 \(08:55 to 08:57 over 3 tries\), if work starts at 08:00 and orders after 08:00 go out the next day\. A third picker would save 10 min/);
  assert.match(en, /\. Your orders come in round the clock \(46 % between 22:00 and 06:00\), so their times are not your working times\. Say when you start and until when orders go out the same day\.$/);
  assert.match(ask(Q({ little: undefined }), short, { workday: { ...day, assumed: { start: false, cutoff: true } } }).words.answer, /over 3 tries\), if orders after 08:00 go out the next day\. /);
  assert.doesNotMatch(ask(Q({ little: undefined }), short, { workday: { ...day, assumed: { start: false, cutoff: false }, roundTheClock: false } }).words.answer, /if work starts|round the clock/);
  const ko = ask(Q({ little: undefined }), short, { workday: day }, "ko").words.answer;
  assert.match(ko, /^작업이 08:00에 시작하고 08:00 이후 주문이 다음 날 나간다면, 피커 2명이면 충분합니다/);
  assert.match(ko, /피커 1명과 포장 인원 4명이면 09:25까지 끝납니다\(한 번의 시도\)\./);
  assert.match(ko, /주문이 하루 종일 들어옵니다\(22:00~06:00 사이가 46%\)\..*알려 주세요\.$/);
});

test("people: packers found, a picker worth nothing with 2 packers but much with 3: one more of both is tried, and taken", () => {
  // As long_orders in docs/design/two-rooms.md: picking takes 5 + 860/p min, packing 122 min with 2 packers, 60 with 3.
  // 8 pickers save little over 7 with 2 packers, one more packer saves little at 7; 8 and 3 together save 15 min.
  const both = (p, k, seed) => { const pick = 5 + 860 / p; return { pickedAt: pick + seed, packedAt: Math.max(pick, k === 1 ? 250 : k === 2 ? 122 : 60) + 4 + seed, packBusyMin: 0 }; };
  const a = ask(Q({ packers: null, little: undefined }), both);
  assert.deepEqual([a.decision.recommended, a.decision.packers, a.decision.together.pickers, a.decision.together.packers, Math.round(a.decision.together.saving.mean)], [8, 3, 7, 2, 15]);
  assert.match(a.words.answer, /^8 pickers and 3 packers are enough: .* With 7 pickers and 2 packers the last order would be packed 15 min later, at 10:14: one more picker and one more packer together bring it that much earlier\./);
  assert.match(render(a.decision, { origin: 480, deadline: null, lastArrival: 0, seeds: 3, hi: 8, hours: 8, packers: null, timeColumn: "time", start: null, clamped: 0, linesPerWave: 24, waveWindowMin: 30 }, "ko").answer,
    /피커 7명과 포장 인원 2명이면 마지막 주문이 15분 늦은 10:14에 포장됩니다: 피커와 포장 인원을 한 명씩 함께 늘리면 그만큼 앞당겨집니다\./);
  // Two steps (as uci 2011-02-06: 3+4, 4+5, 5+6): the time is from the first crew to the one taken, and the steps are said.
  const twice = render({ ...a.decision, together: { ...a.decision.together, steps: [{}, {}] } }, { origin: 480, deadline: null, lastArrival: 0, seeds: 3, hi: 8, hours: 8, packers: null, timeColumn: "time", start: null, clamped: 0, linesPerWave: 24, waveWindowMin: 30 }).answer;
  assert.match(twice, /one more picker and one more packer together, 2 times, bring it that much earlier, each time at least "little"\./);
  assert.equal(a.decision.together.steps.length, 1);
  // The packers' assumption says how they were found: with one more picker, not "one packer fewer would finish later".
  assert.match(a.words.assumptions[0], /^Packers: 3 here, taken together with one more picker from 7 pickers and 2 packers: the two together finish 15 min or more earlier\. Everyone is there/);
  assert.doesNotMatch(a.words.assumptions[0], /one packer fewer/);
  // Where it saves little (packers do not matter here; one more picker saves 14 min): settled on every seed, as its one try is
  // not a clear no (under half of little), and not taken. Given packers or a deadline: not tried.
  const plain = ask(Q({ packers: null, little: undefined }), (p, k, seed) => ({ pickedAt: 20 + 600 / p + seed, packedAt: 24 + 600 / p + seed }));
  const dia = (x) => x.seen.filter((r) => r.pickers === x.decision.recommended + 1 && r.packers === x.decision.packers + 1);
  assert.deepEqual([plain.decision.together, dia(plain).length], [null, 3]);
  const given = ask(Q({ little: undefined }), both), dl = ask(Q({ packers: null, little: undefined, deadline: 140 }), both);
  assert.equal(given.decision.together, null);
  assert.equal(dl.decision.together, null);
});

test("people: orders round the clock all wait for the start: the reader's 'same time' warning is not said, the day is", () => {
  const { open } = require("../lib/question"), { floor } = require("../lib/engine");
  const text = "order,sku,qty,time\n" + Array.from({ length: 30 }, (_, i) => `${i},S${i % 2},1,2027-03-01 ${i < 20 ? "23:" + String(i).padStart(2, "0") : "02:00"}`).join("\n") + "\n";
  const q = open({ text }, {}, floor({ strategy: "CLASS-BASED", layout: null }, {}).warehouse), day = q.forDay(q.asks.at(-1));
  assert.ok(day.workday.roundTheClock && day.warnings.some((x) => /^Every order has the same time/.test(x)), "the reader still notes it in the JSON");
  for (const lang of ["en", "ko"]) {
    const said = q.fileSentences(crewWordsOf(lang), day).join("\n");
    assert.doesNotMatch(said, /Every order has the same time|a date without a clock time/);
    assert.match(said, lang === "en" ? /Work starts at 08:00 \(assumed\)/ : /08:00/);
  }
});

test("people: morning_peak.csv at 4 pickers, try by try: the bad try is said, and not 'even 8 finish no earlier'", () => {
  // The summaries of lab/samples/people/morning_peak.csv as the people tool ran them (lineRule visit, seeds 1-3):
  // [pickers, seed, packedAt, pickedAt, waitPct, waitingAtLastArrival, leastWorkShare]. 8 pickers ran on seed 1 only;
  // on seed 2 a fifth picker saves 26.5 min while the mean saving is under the 15 min that is "little".
  const rows = [[8, 1, 244.17, 242.6, 25.32, 0, 0.69], [7, 1, 244, 241.55, 18.69, 0, 0.62], [6, 1, 244, 241.55, 14.65, 0, 0.67], [5, 1, 244.17, 241.81, 13.24, 0, 0.66], [4, 1, 244, 241.77, 10.37, 0, 0.7], [3, 1, 247.5, 244.1, 3.64, 0, 0.98], [2, 1, 363.33, 361.71, 1.23, 330, 0.97], [1, 1, null, 719.32, 0, 688, null], [2, 2, 481, 479.64, 1.85, 535, 0.99], [2, 3, 385.83, 381.16, 3.63, 352, 0.98], [3, 2, 308.33, 305.83, 5.23, 219, 0.91], [3, 3, 278.33, 276.25, 5.02, 85, 0.91], [4, 2, 277.5, 274.3, 11.3, 105, 0.9], [4, 3, 244.17, 242.75, 7.59, 0, 0.75], [5, 2, 251, 246.33, 16.89, 0, 0.87], [5, 3, 244.33, 241.83, 15.33, 0, 0.76]];
  const seen = rows.map(([pickers, seed, packedAt, pickedAt, waitPct, waitingAtLastArrival, leastWorkShare]) => ({ pickers, packers: 4, seed,
    summary: { status: "ok", error: null, finished: packedAt !== null, packedAt, pickedAt, waitPct, shortPct: 0, lastArrival: 236, waitingAtLastArrival, leastWorkShare } }));
  const ctx = { origin: 420, deadline: null, lastArrival: 236, seeds: 3, hi: 8, hours: 8, packers: 4, timeColumn: "time", start: null, clamped: 0, linesPerWave: 24, waveWindowMin: 30 };
  const decision = crew.decide(Q({ little: undefined }), seen);
  assert.deepEqual([decision.mode, decision.recommended], ["knee", 4]);
  assert.notEqual(decision.limit.kind, "arrivals", "8 pickers on one seed cannot speak for the other two");
  const five = decision.rows.find((r) => r.pickers === 5).savedByLast;
  assert.deepEqual([five.notLittle, Math.round(five.max * 10) / 10], [[2], 26.5]);
  const words = render(decision, ctx);
  assert.match(words.answer, /A fifth picker would save 9 min on average, which is little \(under 15 min\), but on 1 of 3 tries it saves 27 min: plan for that day/);
  assert.doesNotMatch(words.limit, /Even 8 pickers finish no earlier/);
  // With seed 2 like the others, the orders' own arrival is the limit again.
  const even = seen.map((t) => t.pickers === 4 && t.seed === 2 ? { ...t, summary: { ...t.summary, packedAt: 245, waitingAtLastArrival: 0 } } : t);
  const calm = crew.decide(Q(), even);
  assert.equal(calm.limit.kind, "arrivals");
  assert.match(render(calm, ctx).limit, /Even 8 pickers finish no earlier/);
  assert.doesNotMatch(render(calm, ctx).answer, /tries it saves/);
});

test("people: how many fit in a shoe box sets the trolley's space and the cartons', and without it the answer says so", () => {
  const { itemSpace, PER_SHOE_BOX } = require("../lib/question");
  assert.deepEqual([itemSpace({}), itemSpace({ perShoeBox: 4 }), itemSpace({ perShoeBox: 0.5 }), itemSpace({ perShoeBox: 6, linesPerWave: 50 })].map((x) => [x.perShoeBox, x.unitsPerBox, x.linesPerWave]),
    [[null, 1, 24], [4, 4, 96], [0.5, 0.5, 12], [6, 6, 50]]);
  assert.deepEqual([PER_SHOE_BOX[0], PER_SHOE_BOX.length, PER_SHOE_BOX.at(-1)], [0.5, 25, 24]);
  const { check } = require("../lib/schema"), schema = require("../tools/people")[0].schema, validate = (v, s) => check(s, v, "people");
  for (const bad of [3.5, 0, 25, "hand"]) assert.throws(() => validate({ file: "x.csv", perShoeBox: bad }, schema), /perShoeBox/);
  assert.throws(() => validate({ file: "x.csv", itemSize: "hand" }, schema), /itemSize/); // no alias: nobody used it
  const { decision } = ask(Q(), byPickers), ctx = { origin: null, deadline: null, lastArrival: 0, seeds: 3, hi: 8, hours: 8, packers: 4, start: null, clamped: 0, linesPerWave: 24, waveWindowMin: 30 };
  const said = (e) => render(decision, { ...ctx, file: (w) => [w.space(e.perShoeBox ?? null, e.unitsPerBox ?? 1), w.waves(e.linesPerWave ?? 24, 30, e.unitsPerBox ?? 1)] }).assumptions.join("\n"); // the file's sentences come from question.js
  assert.match(said({}), /Each item takes the space of a shoe box on the trolley \(33 x 20 x 12 cm\), as nothing else was said\. If yours are smaller and several fit in a shoe box, a trip takes more of them, and fewer people are needed\./);
  assert.match(said({}), /A pick trip ends when 24 units or 30 min of orders have come in, or when the trolley is full \(27 pieces in 27 shoe-box places, 8 orders\), whichever is first/);
  const four = said({ perShoeBox: 4, unitsPerBox: 4, linesPerWave: 96 });
  assert.match(four, /4 items fit where one shoe box \(33 x 20 x 12 cm\) goes on the trolley, as you said; a parcel or carton holds 4 times as many too\./);
  assert.match(four, /when 96 units or 30 min of orders have come in, or when the trolley is full \(108 pieces in 27 shoe-box places, 8 orders\)/);
  assert.doesNotMatch(four, /guess/);
  assert.match(said({ perShoeBox: 0.5, unitsPerBox: 0.5, linesPerWave: 12 }), /two shoe-box places.*trolley is full \(13 pieces/s);
  assert.match(said({ perShoeBox: 1, unitsPerBox: 1 }), /takes the space of a shoe box on the trolley \(33 x 20 x 12 cm\), as you said\./);
});

test("people: the orders that end the day, from the order clock: how many came in together, where the last one's time went", () => {
  // As on the page's example: 49 orders at minute 233 (11:30 from 07:37); with 3 pickers half are packed 39 min later, the
  // last after 58 (an order of 62 pairs that waited 45 min for a picker); with 8 half after 17, the last after 51.
  const clockOf = (median, last) => ({ orders: [{ id: "early", atSec: 600, packedSec: 900, endSec: 900, stages: {} },
    ...Array.from({ length: 49 }, (_, i) => { const after = i === 48 ? last : i < 25 ? median - 1 : median + 1; return { id: "o" + i, atSec: 233 * 60, packedSec: (233 + after) * 60, endSec: (233 + after) * 60,
      stages: { picker: (i === 48 ? 45 : 10) * 60, walk: 8 * 60, handle: 14 * 60, packing: 8 * 60 } }; })] });
  const pairsOf = new Map([["o48", 62]]);
  const rec = (packedAt, clock) => ({ status: "ok", finished: true, metrics: { finishedAtMin: packedAt, lastPickAtMin: packedAt - 5, waitPct: 5, shortPct: 0 }, backlog: [], orderClock: clock });
  const g = crew.summarize(rec(291, clockOf(39, 58)), [{ atMin: 233, lines: 400 }], pairsOf).lastGroup;
  assert.deepEqual([g.count, g.atMin, g.medianMin, g.lastMin, g.lastOrder.id, g.lastOrder.pairs, g.lastOrder.stages.picker], [49, 233, 38, 58, "o48", 62, 45]);
  assert.equal(crew.summarize(rec(291, null), [{ atMin: 233, lines: 400 }]).lastGroup, null);
  // The decision: 3 pickers settle at about 291; 8 pickers, tried once, finish at 284: within little, so the orders set it.
  const seen = [];
  for (const [p, packed, clock] of [[1, 600, null], [2, 330, clockOf(80, 97)], [3, 291, clockOf(39, 58)], [4, 290, clockOf(36, 57)], [5, 288, clockOf(30, 55)], [6, 287, clockOf(25, 54)], [7, 286, clockOf(20, 53)], [8, 284, clockOf(17, 51)]])
    for (const seed of [2, 3, 4].includes(p) ? [1, 2, 3] : [1]) seen.push({ pickers: p, packers: 4, seed, summary: { ...crew.summarize(rec(packed, clock), [{ atMin: 233, lines: 400 }], pairsOf), waitingAtLastArrival: 0 } });
  const decision = crew.decide(Q({ little: undefined }), seen);
  assert.deepEqual([decision.recommended, decision.limit.kind, decision.limit.lastGroup.seed, decision.limit.topGroup?.pickers], [3, "arrivals", 2, undefined]);
  const words = render(decision, { origin: 457, deadline: null, lastArrival: 233, seeds: 3, hi: 8, hours: 8, packers: 4, timeColumn: "time", start: null, clamped: 0, linesPerWave: 24, waveWindowMin: 30 });
  // One time (the arrival), and of the last order's time only the part that is more than half of it (45 of 75 min).
  // 8 pickers (one try) finish 7 min before 3 on the same try: said as a number, not as "no earlier".
  assert.match(words.limit, /^49 orders come in together at 11:30, and the last of them waits 45 min for a free picker\. Even 8 pickers finish only 7 min earlier, on the one try made with them\.$/);
  const ko = { ...require("../lib/crewWords").words("en"), ...require("../lib/crewWords.ko.js") };
  assert.deepEqual([ko.evenTop(ko, 8, 7.2), ko.evenTop(ko, 8, 0.4)], ["피커 8명도 7분 일찍 끝날 뿐입니다.", "피커 8명도 더 일찍 끝나지 않습니다."]);
  assert.doesNotMatch(words.limit, /already being picked|set by the orders themselves|12:2/);
  assert.equal(decision.limit.lastGroup.lastOrder.stages.walk, 8, "the whole breakdown stays in the JSON");
  // No part more than half: no reason given, and still no second time.
  const even = (stages) => render({ ...decision, limit: { ...decision.limit, lastGroup: { ...decision.limit.lastGroup, lastOrder: { ...decision.limit.lastGroup.lastOrder, stages } } } },
    { origin: 457, deadline: null, lastArrival: 233, seeds: 3, hi: 8, hours: 8, packers: 4, timeColumn: "time", start: null, clamped: 0, linesPerWave: 24, waveWindowMin: 30 }).limit;
  assert.match(even({ picker: 20, walk: 10, handle: 15, packing: 8 }), /^49 orders come in together at 11:30, and working them off takes the crew until the end\./);
  assert.match(even({ picker: 2, walk: 3, handle: 20, packing: 4 }), /the last of them spends 20 min at the shelves\./);
  // On the seed 8 pickers ran (1), half of the group is out 22 min sooner: that is said, and that the last one hardly moves.
  const one = crew.decide(Q({ seeds: [1], little: undefined }), seen.filter((t) => t.seed === 1));
  const said = render(one, { origin: 457, deadline: null, lastArrival: 233, seeds: 1, hi: 8, hours: 8, packers: 4, timeColumn: "time", start: null, clamped: 0, linesPerWave: 24, waveWindowMin: 30 }).limit;
  assert.match(said, /With 8 pickers half of these orders are packed by 11:46 instead of 12:08, but the very last one is hardly earlier\./);
});

test("people: too many short picks give no time; 8 still helping is not 'enough'; the 'little' rule is one number or set", () => {
  const short = ask(Q(), (p, k, seed) => ({ ...byPickers(p, k, seed), shortPct: p === 8 ? 5 : 0 }));
  assert.deepEqual([short.decision.mode, short.decision.recommended, short.seen.length], ["untrusted", null, 2]); // stopped after the first batch
  assert.match(short.words.answer, /^This answer cannot be trusted, so it gives no time: on some tries 5 % of the picks found no stock/);
  assert.ok(!/\d\d:\d\d/.test(short.words.answer));
  const steep = ask(Q(), (p, k, seed) => ({ pickedAt: 20 + 2000 / p + seed, packedAt: 24 + 2000 / p + seed }));
  assert.match(steep.words.answer, /^8 pickers is the most this model can simulate, and more people would still help: with 8 the last order is packed at /);
  assert.ok(!/enough/.test(steep.words.answer));
  // One number, 15 min, however long the day (no share of it, no floor, no cap); a setting of the user replaces it.
  const long = ask(Q({ little: undefined }), (p, k, seed) => ({ pickedAt: 700 + 300 / p + seed, packedAt: 800 + 300 / p + seed }));
  const brief = ask(Q({ little: undefined }), (p, k, seed) => ({ pickedAt: 20 + 300 / p + seed, packedAt: 24 + 300 / p + seed }));
  assert.deepEqual([long.decision.rule.little, brief.decision.rule.little], [15, 15]);
  assert.ok(long.words.assumptions.includes('"Saves little" means one more picker or packer brings the finish less than 15 min earlier.'), long.words.assumptions.join("\n"));
  assert.doesNotMatch(long.words.assumptions.join("\n"), /%|never more than/);
  const own = ask(Q({ little: 1 }), (p, k, seed) => ({ pickedAt: 700 + 300 / p + seed, packedAt: 800 + 300 / p + seed }));
  assert.ok(own.decision.recommended > long.decision.recommended);
  assert.match(own.words.assumptions.join("\n"), /less than 1 min earlier \(your setting\)/);
  // What the owner can change comes first (the crew he has), what the model fixes later (stock, the layout, the rule).
  assert.match(long.words.assumptions[0], /^4 packers, there from the start to the end\./);
  const at = (re) => long.words.assumptions.findIndex((a) => re.test(a));
  assert.ok(at(/^Stock: every product/) > 0 && at(/^Stock: every product/) < at(/^The warehouse is not yours/) && at(/^The warehouse is not yours/) < at(/^"Saves little"/), long.words.assumptions.join("\n"));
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

test("line rule visit: units of one order and SKU at one place are one visit, its further units cost unitSec each", () => {
  const { freeze } = require("../lib/spec"), { runJob } = require("../lib/engine");
  const [a, b, c] = fs.readFileSync(ORDERS, "utf8").trim().split("\n").slice(1).map((l) => l.split(",")[1]).filter((x, i, all) => all.indexOf(x) === i);
  // By hand: O1 3 of a; O2 2 of b and 1 of a; O3 5 of c. 11 units, 4 visits (O1 a, O2 b, O2 a, O3 c), so 7 further units.
  const at = file("visit.csv", `order,sku,qty\nO1,${a},3\nO2,${b},2\nO2,${a},1\nO3,${c},5\n`);
  const watch = (rules) => {
    const job = freeze({ orders: { file: at }, pickers: 1, forklifts: 0, rules: { stockRule: "enough", enabled: false, ...rules }, hours: 2 }, home);
    const picks = [], Sim = require("../../src/core/sim/WarehouseSim").WarehouseSim, step = Sim.prototype.step;
    let last = null, out = null, r;
    Sim.prototype.step = function (...a) { // every tick: a new pickComponents is a new pick
      const done = step.apply(this, a), p = this.pickers[0];
      if (p && p.phase === "transfer" && p.pickComponents !== last) {
        last = p.pickComponents;
        picks.push({ key: p.orderedStops[p.stopCursor].taskKey, total: last.total, further: this.furtherUnit(p, p.stopCursor), factor: p.pickFactor });
      }
      return done;
    };
    try {
      r = runJob(job.job, job.inputs, ({ sim }) => {
        out = { picked: sim.trueInventory.kpi.picked, packed: sim.packStations.reduce((n, s) => n + s.unitsPacked, 0), orders: sim.wms.metrics.ordersPacked };
      });
    } finally { Sim.prototype.step = step; }
    assert.deepEqual([r.status, r.finished, r.ledgerClosure], ["ok", true, 0]);
    return { picks, out };
  };
  const one = watch({}), visit = watch({ lineRule: "visit", unitSec: 2 });
  for (const run of [one, visit]) assert.deepEqual(run.out, { picked: 11, packed: 11, orders: 3 });
  assert.equal(one.picks.length, 11);
  assert.equal(visit.picks.length, 11);
  assert.equal(visit.picks.filter((x) => !x.further).length, 4);
  // The first unit of a visit draws the same pick time as in original (event-keyed streams); a further unit at most
  // 2 s / speed (less by what the ticks before it overshot; the clock is checked in scripts/test_line_visit.js).
  const first = new Map(one.picks.map((x) => [x.key, x.total])), f = visit.picks[0].factor;
  for (const x of visit.picks) assert.ok(x.further ? x.total <= 2 / f + 1e-9 && x.total > 2 / f - 0.5 : Math.abs(x.total - first.get(x.key)) < 1e-9, JSON.stringify(x));
  const sum = (xs) => xs.reduce((n, x) => n + x.total, 0);
  assert.ok(sum(one.picks) > sum(visit.picks) + 7 * 5, `original ${sum(one.picks)} s, visit ${sum(visit.picks)} s`);
  assert.throws(() => freeze({ rules: { unitSec: 6 } }), /unitSec/);
});

test("files as Excel writes them: cp949, cp1252, UTF-16 and UTF-8 with BOM are read; a cut-short workbook is explained", async () => {
  const { readTextInfo } = require("../lib/spec"), bytes = (name, buf) => { fs.writeFileSync(path.join(home, name), buf); return name; };
  const korean = Buffer.concat([Buffer.from("c1d6b9aeb9f8c8a32cbbf3c7b0c4dab5e52cbcf6b7ae0a", "hex"), Buffer.from("O1,X,1\n")]); // 주문번호,상품코드,수량 in cp949
  const cp = readTextInfo(bytes("cp949.csv", korean), home);
  assert.deepEqual([cp.encoding, cp.text.split("\n")[0]], ["cp949", "주문번호,상품코드,수량"]);
  const western = readTextInfo(bytes("cp1252.csv", Buffer.from("order,sku,qty,product\nO1,X,1,Caf\xe9 au lait\n", "latin1")), home);
  assert.deepEqual([western.encoding, western.text.split("\n")[1]], ["cp1252", "O1,X,1,Café au lait"]);
  const wide = readTextInfo(bytes("utf16.csv", Buffer.from("\uFEFForder\tsku\r\nO1\tX\r\n", "utf16le")), home);
  assert.deepEqual([wide.encoding, wide.text], ["UTF-16", "order\tsku\nO1\tX\n"]);
  assert.deepEqual(readTextInfo(bytes("bom.csv", Buffer.from("\uFEFForder,sku\n", "utf8")), home).encoding, null);
  assert.throws(() => readTextInfo(bytes("book.xlsx", Buffer.from("504b0304140000000800", "hex")), home), /not a readable zip file/); // a workbook is read since the xlsx tests below; this one is cut short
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
  assert.ok(a.text.includes("\n\n" + a.answer) && a.table.rows.length >= 1);
  inWords(a);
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
  await refuses(people({ file: file("nocol.csv", "customer,item_name\nKim,tea\n") }), /no order number column found/);

  // Same input, same answer: again from what is saved, and again from nothing in another folder.
  const again = await people({ file: days, ...QUICK }), keep = process.env.WAREHOUSE_LAB_OUT, same = (x) => JSON.stringify([x.answer, x.limit, x.table, x.assumptions, x.problems, x.decision]);
  process.env.WAREHOUSE_LAB_OUT = path.join(home, "fresh");
  try { const fresh = await people({ file: days, ...QUICK }); assert.ok(fresh.ran > 0); assert.equal(same(fresh), same(b)); } finally { process.env.WAREHOUSE_LAB_OUT = keep; }
  assert.deepEqual([again.ran, same(again)], [0, same(b)]);
});

test("people: on the engine, one packer for the sample shows as packing; packers found, the last orders' arrival", async () => {
  // The sample's last orders arrive 70 min after the first; one packer cannot keep up with three pickers.
  const one = await people({ file: ORDERS, packers: 1, maxPickers: 4, seeds: [1, 2] }), found = await people({ file: ORDERS, maxPickers: 4, seeds: [1, 2] });
  // Under the 15 min rule a third picker saves little; what stops the gain is packing, said either way.
  const packing = one.decision.limit.kind === "packing" || (one.decision.limit.kind === "pickers" && one.decision.limit.beyond === "packing");
  assert.ok(packing, one.text);
  assert.match(one.limit, /^Packing sets the finish, so the answer is one more packer: .* With 2 packers it would be packed at |Beyond that, packing absorbs the gain: .* More packers, not pickers, would move it\./);
  assert.ok(!/wrong answer|do not help/.test(one.text), one.text);
  // Without packers the answer names both numbers, and the fewest packers that keep up are found (2 here, not 1).
  // With breakRule "due" (the people tools' base job) the pickers rest in a lull, not together in the rush: the last orders still arrive late, but the finish no longer sits on them alone.
  assert.ok(["arrivals", "pickers"].includes(found.decision.limit.kind), found.text);
  assert.ok(found.decision.packersFound && found.decision.packers >= 2, found.text);
  assert.match(found.answer, new RegExp(`^${found.decision.shown} pickers? and ${found.decision.packers} packers are enough: `));
  assert.deepEqual(found.table.columns.slice(0, 2), ["Pickers", "Packers"]);
  assert.ok(found.assumptions.some((a) => /^Packers: the fewest found that keep up/.test(a)));
});

test("people: the command line takes the file alone and prints the answer", () => {
  const out = spawnSync(process.execPath, [CLI, "people", ORDERS, "--jobs", "2", "--maxPickers", "2", "--seeds", "1,2"], { encoding: "utf8", env: process.env });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /^Your file was read as: order number = "order_id", product = "sku", quantity =\s"qty", time = "released_at"\.\n\n\d picker/);
  assert.match(out.stdout, /\nAssumed:\n[^]*- Stock: every product you ordered[^]*\n- The warehouse is not yours/);
  assert.ok(out.stdout.split("\n").every((l) => l.length <= 80), out.stdout);
  const json = spawnSync(process.execPath, [CLI, "people", ORDERS, "--json", "--jobs", "2", "--maxPickers", "2", "--seeds", "[1,2]"], { encoding: "utf8", env: process.env });
  assert.equal(JSON.parse(json.stdout).decision.mode, "knee");
  const bad = spawnSync(process.execPath, [CLI, "people", ORDERS, "--nonsense", "1"], { encoding: "utf8" });
  assert.match(bad.stderr, /unknown option --nonsense\. .* people --help lists what people takes\./);
  const check = spawnSync(process.execPath, [CLI, "check_orders", path.join(home, file("foreign_cli.csv", "order,sku\nO1,TEA-1\n")), "--skuMapping", "by-demand"], { encoding: "utf8", env: process.env });
  assert.equal(check.status, 0, check.stderr);
  assert.match(check.stdout, /^Your file was read as: .*\n\n1 row, 1 order, 1 product, 1 unit; the file has no dates\.\n[^]*The file can be used\. Next: .* people /);
  const checkJson = spawnSync(process.execPath, [CLI, "check_orders", path.join(home, "foreign_cli.csv"), "--skuMapping", "by-demand", "--json"], { encoding: "utf8", env: process.env });
  assert.deepEqual([JSON.parse(checkJson.stdout).ok, typeof JSON.parse(checkJson.stdout).versions.data], [true, "string"]);
});

// The people answer in a terminal: the saved answers of the page (one day, two days) laid out at 80 and 60 columns.
test("people in a terminal: at most 80 columns, the range and the aisles kept, the assumptions at the end or summed up", () => {
  const { peoplePage } = require("../lib/terminalPage"), { words } = require("../lib/crewWords"), { dayWords } = require("../lib/crewDays");
  const saved = (n) => JSON.parse(fs.readFileSync(path.join(lab, "..", "src/ask/answers/cli", n + ".json"), "utf8"));
  const page = (a, opts) => peoplePage(a, { words: words("en"), title: (p) => dayWords("en").title(p.role, p.day, false), ...opts });
  for (const name of ["example", "week"]) {
    const a = saved(name), parts = a.parts ?? [a];
    for (const width of [80, 60]) for (const screen of [false, true]) {
      const t = page(a, { width, screen }), lines = t.split("\n"), own = t.replace(a.reading, "");
      assert.ok(lines.every((l) => l.length <= Math.max(width, 50)), `${name} ${width} ${screen}:\n${t}`);
      assert.ok(!/[^\x00-\x7f]/.test(own.replace(/"[^"]*"/g, "")), `${name}: a sign that is not ASCII:\n${t}`);
      for (const p of parts.filter((x) => x.table)) {
        assert.ok(t.includes(p.answer.split(" ").slice(0, 6).join(" ")), `${name}: the answer is missing`);
        const col = (re) => { const i = p.table.columns.findIndex((c) => re.test(c)); assert.ok(i >= 0, `no column ${re} in ${p.table.columns}`); return i; };
        const tried = col(/earliest|range/i), aisles = col(/aisle/i), range = p.table.rows.find((r) => / to /.test(r[tried]))[tried].replace(" to ", "-");
        assert.ok(t.includes(range) && t.includes(p.table.rows[0][aisles]), `${name} ${width}: range or aisles missing:\n${t}`);
      }
      const assumed = [...new Set(parts.flatMap((p) => p.assumptions ?? []))];
      // The options the answer is about: the last lines, once for all days (the tool's text says them per day).
      assert.ok((t.match(/You can also say: /g) ?? []).length === 1 && /\n\nYou can also say: --[^]*\.\n$/.test(t), `${name} ${width}: the options line:\n${t}`);
      if (screen) assert.match(t, new RegExp(`${assumed.length} points in all[^]*--all`)), assert.ok(!t.includes(assumed.at(-1)));
      else assert.ok(assumed.every((x) => t.replace(/\n\s*/g, " ").includes(x.replace(/\u2013/g, "-"))), `${name}: an assumption is missing`);
    }
    // At 80 columns the table is a table, its heading one line of short words.
    assert.match(page(a, { width: 80 }), /\nPickers  Packers  Picked  Packed  Hours paid  Range +Saved +Aisles +Tries\n/);
  }
  // The answer itself, the first thing on the page after how the file was read.
  const a = saved("example"), first = page(a, { width: 80, screen: true }).split("\n").slice(0, 10).join(" ");
  assert.ok(first.includes(a.answer.split(" ").slice(0, 8).join(" ")), first);
});

// The command line as a newcomer meets it: each mistake is exit 2 with one or two lines saying what to type, never a stack.
test("command line: --column, text from check_orders, exit codes and messages for wrong use", () => {
  const cli = (...args) => { const r = spawnSync(process.execPath, [CLI, ...args], { cwd: home, encoding: "utf8", env: process.env }); return { ...r, lines: r.stderr.trim().split("\n") }; };
  const odd = file("odd_cli.csv", "Nr,Teil,Anzahl,Wann\nA1,W25EZN|9.5,1,2025-12-01 08:31\nA2,XUZJ74|9,2,2025-12-01 09:10\n"), spaced = file("odd spaced.csv", "Order No,Item,Anzahl\nA1,W25EZN|9.5,1\n");
  // --column, repeatable, also as --column=..., beside --columns JSON (same key: --column wins); the header may hold spaces.
  const json = (...args) => { const r = cli("check_orders", ...args, "--json"); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
  assert.deepEqual(json(odd, "--column", "order=Nr", "--column=sku=Teil", "--column", "time=Wann").columns, { order: "Nr", sku: "Teil", qty: "Anzahl", time: "Wann" });
  assert.deepEqual(json(odd, "--columns", '{"order":"Teil","sku":"Teil"}', "--column", "order=Nr").columns.order, "Nr");
  assert.deepEqual(json(spaced, "--column", "order=Order No", "--column", "sku=Item").columns, { order: "Order No", sku: "Item", qty: "Anzahl" });
  const v = json(odd, "--column", "order=Nr", "--column", "sku=Teil", "--column", "time=Wann");
  assert.deepEqual([v.clock, Object.keys(v.versions)], [{ first: "08:31", last: "09:10" }, ["package", "model", "data", "lab"]]);
  // people and why answer with --column, as they do with columns in JSON (--seeds 1 is a list of one).
  const jobs = String(Math.min(2, ctx.jobs)), given = ["--column", "order=Nr", "--column", "sku=Teil", "--column", "time=Wann", "--jobs", jobs, "--json"];
  for (const [tool, more] of [["people", ["--maxPickers", "2", "--seeds", "1"]], ["why", ["--pickers", "2"]]]) {
    const r = cli(tool, odd, ...given, ...more);
    assert.equal(r.status, 0, `${tool}: ${r.stderr}`);
    assert.deepEqual(JSON.parse(r.stdout).orders.columns, { order: "Nr", sku: "Teil", qty: "Anzahl", time: "Wann" }, tool);
  }
  // A file that is not clear is an answer (exit 0, as the Python client expects): what is wrong, then the command to type next with what the reader proposes.
  const unclear = cli("check_orders", odd);
  assert.equal(unclear.status, 0, unclear.stderr);
  assert.match(unclear.stdout, /This file cannot be used yet \(\d problems?\):\n- /);
  assert.match(unclear.stdout, /\nNext, to say which column is which: .* check_orders odd_cli\.csv --column order=Nr/);
  // The command it proposes for a readable file works as printed: the columns given are in it (people would stop at the same question without them).
  for (const [name, flags] of [[odd, ["--column", "order=Nr", "--column", "sku=Teil", "--column", "time=Wann"]], [spaced, ["--column", "order=Order No", "--column", "sku=Item"]]]) {
    const said = cli("check_orders", name, ...flags).stdout.match(/The file can be used\. Next: .* people (.*)$/m);
    assert.ok(said, name);
    const typed = [...said[1].matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]), next = cli("people", ...typed, "--maxPickers", "2", "--seeds", "1", "--jobs", jobs);
    assert.deepEqual([typed[0], next.status], [name, 0], next.stderr);
  }
  assert.match(cli("check_orders", file("two_days_cli.csv", "order,sku,time\nA1,W25EZN|9.5,2025-12-01 08:31\nA2,XUZJ74|9,2025-12-02 09:10\n"), "--day", "2025-12-02").stdout, / people two_days_cli\.csv --day 2025-12-02\n/);
  // The text goes into a file with --out (as JSON if the name ends in .json).
  assert.equal(cli("check_orders", odd, "--column", "order=Nr", "--column", "sku=Teil", "--out", "check.txt").status, 0);
  assert.match(fs.readFileSync(path.join(home, "check.txt"), "utf8"), /^Your file was read as: order number = "Nr"/);
  assert.equal(cli("check_orders", odd, "--out", "check.json").status, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(home, "check.json"), "utf8")).ok, false);
  // Wrong use: exit 2, "Error: " and one or two lines, no stack trace.
  fs.mkdirSync(path.join(home, "a folder"), { recursive: true });
  file("empty.csv", ""); fs.writeFileSync(path.join(home, "picture.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]));
  for (const [args, said] of [[["peple", spaced], /Did you mean people\? .* people "odd spaced\.csv"$/m], [["check", odd], /Did you mean check_orders\?/], [["peple", odd, "--deadline", "11:30"], /Did you mean people\?/], [[odd], /people "odd_cli\.csv"/], [["nonsense"], /no tool "nonsense"/],
    [["people"], /people needs an order file/], [["people", "missing.csv"], /no file "missing\.csv"/], [["people", "a folder"], /is a folder/], [["people", "empty.csv"], /is empty/],
    [["people", "picture.png"], /PNG file, not a list of orders/], [["people", odd, "--nonsense", "1"], /unknown option --nonsense\./], [["people", odd, "--dedline", "11:30"], /Did you mean --deadline\?/], [["people", odd, "--colum", "order=Nr"], /Did you mean --column\?/], [["people", odd, "--deadline"], /--deadline needs a value, e.g\. --deadline 11:30/], [["check_orders", odd, "--skumapping", "by-demand"], /Did you mean --skuMapping\?/], [["people", odd, "-x"], /unknown option -x/],
    [["people", odd, "--maxPickers", "99"], /maxPickers/], [["people", odd, "--column", "order"], /--column takes what=header/], [["people", odd, "--column"], /--column needs a value/],
    [["people", odd, "x.csv"], /one input at most/], [["people", odd, "--jobs", "9"], /--jobs must be/], [["why", odd, "--seeds", "1"], /--seeds 1 is not what it takes: at least 3 numbers\. For example --seeds 1,2,3\./], [["people", odd, "--start", "8am"], /For example --start 08:00\./], [["run", "{bad json"], /not valid JSON/], [["run", "--column", "order=Nr"], /--column goes with an order file/]]) {
    const r = cli(...args);
    assert.equal(r.status, 2, `${args.join(" ")}: exit ${r.status}\n${r.stderr}`);
    assert.match(r.stderr, said, args.join(" "));
    assert.ok(r.lines.length <= 2 && r.lines[0].startsWith("Error: ") && !/\n\s+at /.test(r.stderr), `${args.join(" ")}:\n${r.stderr}`);
  }
  // A file the reader refuses is exit 1, with the reader's words as they are (the page compares them).
  const refused = cli("people", odd);
  assert.deepEqual([refused.status, refused.stderr.startsWith("Error: "), /\n\s+at /.test(refused.stderr)], [1, true, false]);
  // --version, and --help starts with what most people want.
  assert.match(cli("--version").stdout, /^warehouse-whatif \d+\.\d+\.\d+ \(engine [0-9a-f]{12}, data [0-9a-f]{12}, lab [0-9a-f]{12}\)\n$/);
  assert.match(cli("--help").stdout, /^Warehouse lab: .*\n\n {2}.* people orders\.csv\n/);
  assert.ok(cli().stdout === cli("--help").stdout && cli("--help").status === 0);
  // A tool's --help is words: every option it lists is one the tool takes, every field is listed or named, 80 columns;
  // --schema is the JSON Schema alone (the Python client's schema() reads it).
  const { TOOLS } = require("../lib/tools"), { fields, PAGES } = require("../lib/toolHelp");
  for (const t of TOOLS) {
    const h = cli(t.name, "--help").stdout, takes = new Set([...fields(t), "out", "json", "jobs", "column", ...(t.name === "people" ? ["all"] : [])]);
    // words wrap at 80; a command to copy stays on one line
    assert.ok(h.split("\n").every((l) => l.length <= 80 || l.startsWith(`  node lab/cli.js ${t.name} `)) && !/^\s*\{/m.test(h), `${t.name} --help:\n${h}`);
    for (const k of fields(t)) assert.ok(h.includes("--" + k + " ") || h.includes("--" + k + ",") || h.includes("--" + k + ".") || h.includes(`  ${k} `), `${t.name} --help does not name ${k}`);
    for (const [k] of PAGES[t.name]?.options ?? []) assert.ok(takes.has(k), `${t.name} --help lists --${k}, which it does not take`);
    assert.deepEqual(JSON.parse(cli(t.name, "--schema").stdout), t.schema);
  }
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
