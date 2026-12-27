"use strict";
// Orders the file itself says are cancelled (orders.js, columns.js cancelColumns; lab/README.md, "Your orders"): left out before anything is counted, said first, in both languages.
// Made-up files, no third-party rows. Usage: node lab/test/test_cancelled.js (no simulator, about 1 s)
const assert = require("node:assert/strict");
const { readTable } = require("../lib/orders");
const { pageNote, pageRefusal, NOTES } = require("../lib/noteWords");
const { readingSentence } = require("../lib/columns");

const read = (text, columns) => readTable(text, columns ? { columns } : {});
const orders = (t) => new Set(t.items.map((i) => i.order)).size, units = (t) => t.items.reduce((s, i) => s + i.qty, 0);
let n = 0; const ok = (name, f) => { f(); n++; console.log("ok   " + name); };

const SHOPIFY = `Name,Email,Financial Status,Created at,Lineitem quantity,Lineitem name,Lineitem sku,Shipping Name,Cancelled at
#1001,a@example.invalid,paid,2026-12-01 08:00:00 +0900,1,Small,A,Demo,
#1001,,,,2,Large,B,,
#1002,a@example.invalid,voided,2026-12-01 08:01:00 +0900,8,Cancelled,C,Demo,2026-12-01 08:03:00 +0900
#1003,a@example.invalid,paid,2026-12-01 08:02:00 +0900,1,Small,A,Demo,
`;
// Naver writes a status on every line: one line of an order of two is cancelled, a refunded order and the requests that are not cancellations stay
const NAVER = `주문번호,주문상태,상품코드,수량,주문일시
N1,배송완료,A,1,2026-12-01 08:00
N1,취소완료,B,3,2026-12-01 08:00
N2,반품,C,2,2026-12-01 08:05
N3,취소요청,D,1,2026-12-01 08:06
N4,취소철회,E,1,2026-12-01 08:07
N5,주문취소,F,4,2026-12-01 08:08
`;
const REFUNDED = `order,status,sku,qty,date
1,refunded,A,1,2026-12-01 08:00
2,Refunded,B,2,2026-12-01 08:01
3,shipped,C,1,2026-12-01 08:02
`;
const ALL = `Name,Created at,Lineitem quantity,Lineitem sku,Cancelled at
#1,2026-12-01 08:00,1,A,2026-12-01 09:00
#2,2026-12-01 08:01,2,B,2026-12-01 09:00
`;

ok("Shopify: the cancelled order is not counted, whole, said first with its numbers and its column", () => {
  const t = read(SHOPIFY);
  assert.equal(orders(t), 2); assert.equal(units(t), 4); assert.equal(new Set(t.items.map((i) => i.sku)).size, 2);
  assert.equal(t.notes[0], 'Left out: 1 cancelled order (1 row, 8 units), by "Financial Status" and "Cancelled at".');
  assert.deepEqual(t.cancelled, { orders: 1, partOrders: 0, rows: 1, units: 8, columns: ["Financial Status", "Cancelled at"] });
  assert.ok(!t.seen.some((s) => /Cancelled at|Financial/.test(s.column)), "the columns used are not listed as not used");
  assert.ok(t.warnings[0] === t.notes[0]);
});
ok("Shopify, only the date said: the order's other fields are on its first row, the mark is the whole order's", () => {
  const t = read(SHOPIFY.replace("voided", "paid").replace("#1001,,,,2", "#1001,,,,2"));
  assert.equal(t.notes[0], 'Left out: 1 cancelled order (1 row, 8 units), by "Cancelled at".');
  const two = read(SHOPIFY.replace("#1003,a@example.invalid,paid,2026-12-01 08:02:00 +0900,1,Small,A,Demo,", "#1002,,,,4,Big,D,,\n#1003,a@example.invalid,paid,2026-12-01 08:02:00 +0900,1,Small,A,Demo,").replace("voided", "paid"));
  assert.equal(orders(two), 2); assert.equal(units(two), 4, "the second row of #1002 goes with the first, which carries the date");
  assert.equal(two.notes[0], 'Left out: 1 cancelled order (2 rows, 12 units), by "Cancelled at".');
});
ok("Naver: a status on every line is the line's: one line of an order of two goes, the order stays", () => {
  const t = read(NAVER);
  assert.deepEqual([...new Set(t.items.map((i) => i.order))], ["N1", "N2", "N3", "N4"]);
  assert.equal(t.items.filter((i) => i.order === "N1").length, 1); assert.equal(units(t), 1 + 2 + 1 + 1);
  assert.equal(t.notes[0], 'Left out: 1 cancelled order, and cancelled rows in 1 other order (2 rows in all, 7 units), by "주문상태".');
});
ok("a date or a claim status on the cancelled line only: the order's other line stays, wherever the cancelled one stands", () => {
  const file = (col, first, second) => `주문번호,상품코드,수량,주문일시,${col}\nA1,P1,1,2026-12-01 08:00,${first}\nA1,P2,2,2026-12-01 08:00,${second}\nA2,P1,1,2026-12-01 08:05,\nA3,P3,4,2026-12-01 08:06,\nA3,P1,1,2026-12-01 08:06,\n`;
  for (const [col, mark] of [["취소일시", "2026-12-01 09:00"], ["클레임상태", "취소완료"]]) for (const [a, b, stays] of [["", mark, "P1"], [mark, "", "P2"]]) {
    const t = read(file(col, a, b));
    assert.deepEqual(t.items.filter((i) => i.order === "A1").map((i) => i.sku), [stays], `${col}: ${stays} is not cancelled`);
    assert.equal(orders(t), 3); assert.equal(t.cancelled.partOrders, 1);
  }
  // one order alone, its first line cancelled: the cancellation column is no witness of itself
  assert.deepEqual(read("주문번호,상품코드,수량,주문일시,클레임상태\nA1,P1,1,2026-12-01 08:00,취소완료\nA1,P2,2,2026-12-01 08:00,\n").items.map((i) => i.sku), ["P2"]);
});
ok("an order's fields on one row only, in a file that is not Shopify's: the whole order goes", () => {
  const t = read("order,total,date,sku,qty,cancelled at\n1,30,2026-12-01 08:00,A,1,2026-12-01 09:00\n1,,,B,2,\n2,10,2026-12-01 08:05,A,1,\n");
  assert.deepEqual(t.items.map((i) => i.order), ["2"]); assert.deepEqual([t.cancelled.orders, t.cancelled.units], [1, 3]);
  const cut = read("Name,Created at,Lineitem quantity,Lineitem sku,Cancelled at\n#1,2026-12-01 08:00,1,A,2026-12-01 09:00\n#1,2026-12-01 08:00,2,B,\n#2,2026-12-01 08:05,1,A,\n");
  assert.deepEqual(cut.items.map((i) => i.order), ["#2"], "Shopify's own names, the other fields cut away");
});
ok("an order's time on its first row only, that row cancelled: the claim is the line's, the other line stays and keeps the order's time", () => {
  for (const [col, other] of [["Item Claim Status", ""], ["Item Claim Status", "active"], ["클레임상태", ""], ["주문상태", "배송준비"]]) {
    const t = read(`order_id,sku,qty,order_time,${col}\nA,SKU1,2,2026-12-01 08:00,${/[가-힣]/.test(col) ? "취소완료" : "cancelled"}\nA,SKU2,3,,${other}\nB,SKU3,7,2026-12-01 08:10,${other}\n`);
    assert.deepEqual(t.errors, [], col); assert.equal(units(t), 10, col);
    const [a, b] = t.items; assert.equal(a.sku, "SKU2"); assert.ok(Number.isFinite(a.time) && b.time - a.time === 10, `${col}: ${a.time} and ${b.time}`);
  }
});
ok("a day cut from a file of several days keeps the time of a line whose order's first row went", () => {
  const { splitDays } = require("../lib/orderDay");
  for (const first of ["2,2026-12-01 08:00,cancelled", "0,2026-12-01 08:00,active", "-2,2026-12-01 08:00,active"]) {
    const text = `order_id,sku,qty,order_time,Item Claim Status\nA,SKU1,${first}\nA,SKU2,3,,active\nB,SKU3,7,2026-12-01 08:10,active\nC,SKU1,1,2026-12-02 09:00,active\n`;
    const cut = splitDays(text, { day: "2026-12-01" }); assert.deepEqual(cut.errors, [], first);
    const t = readTable(cut.text); assert.deepEqual(t.errors, [], first); assert.equal(units(t), 10, first);
    const [a, b] = t.items; assert.equal(a.sku, "SKU2"); assert.equal(b.time - a.time, 10, first);
  }
});
ok("a refund, a return, a request not granted and a withdrawn request stay", () => {
  const t = read(REFUNDED); assert.equal(orders(t), 3); assert.equal(t.cancelled, undefined); assert.ok(!t.notes.some((s) => /cancelled/.test(s)));
  const n = read(NAVER.replace(/\n(N1,취소완료.*)\n/, "\n").replace(/\nN5.*\n/, "\n")); assert.equal(orders(n), 4); assert.equal(n.cancelled, undefined);
});
ok("every order cancelled: refused in one sentence, in both languages", () => {
  const t = read(ALL);
  assert.equal(t.errors.length, 1);
  assert.match(t.errors[0], /^every order in this file is cancelled \(2 orders, by "Cancelled at"\), so there is nothing to count\. If they are not, say so with --column "cancelled=none"$/);
  assert.equal(pageNote(t.errors[0], "en"), 'Every order in this file is cancelled (2 orders, by "Cancelled at"), so there is nothing to count.');
  assert.equal(pageNote(t.errors[0], "ko"), '이 파일의 주문은 모두 취소되었습니다(주문 2건, "Cancelled at"). 셀 것이 없습니다.');
});
ok("the visitor can overrule it: cancelled=none keeps them, a header names the column", () => {
  assert.equal(orders(read(SHOPIFY, { cancelled: "none" })), 3);
  assert.equal(read(SHOPIFY, { cancelled: "none" }).cancelled, undefined);
  assert.equal(orders(read(ALL, { cancelled: "none" })), 2); assert.equal(read(ALL, { cancelled: "none" }).errors.length, 0);
  assert.equal(orders(read(SHOPIFY, { cancelled: "Email" })), 3, "a column that does not say it cancels nothing");
  const flag = SHOPIFY.replace("voided", "paid").replace("Cancelled at", "Void flag").replace("2026-12-01 08:03:00 +0900", "Y");
  assert.equal(orders(read(flag)), 3, "an unknown flag is not guessed"); assert.equal(orders(read(flag, { cancelled: "Void flag" })), 2);
});
ok("no such column, or an empty one: the reading is what it was", () => {
  const empty = SHOPIFY.replace(/,2026-12-01 08:03:00 \+0900$/m, ",").replace("voided", "paid");
  const a = read(empty), b = read(SHOPIFY.replace(/,Cancelled at$/m, ",Shipped at").replace("voided", "paid").replace(/,2026-12-01 08:03:00 \+0900$/m, ","));
  assert.equal(a.cancelled, undefined); assert.equal(orders(a), 3);
  assert.deepEqual(a.items.map((i) => [i.order, i.sku, i.qty]), b.items.map((i) => [i.order, i.sku, i.qty]));
  assert.ok(!a.notes.some((s) => /Left out/.test(s)));
  const zero = read(ALL.replace(/2026-12-01 09:00/g, "0000-00-00 00:00:00")); assert.equal(orders(zero), 2, "Cafe24 writes an empty date as zeros");
});
ok("Korean: every form of the note has its Korean, and its example is the note the reader writes", () => {
  for (const x of NOTES.filter((x) => /cancelled/.test(x.ex) && /^Left out: \d+ cancelled|^every order/.test(x.ex))) {
    assert.ok(x.re.test(x.ex)); assert.match(pageNote(x.ex, "ko"), /[가-힣]/); assert.equal(pageNote(x.ex, "ko").includes("Left out"), false);
  }
  assert.match(pageRefusal(read(ALL).errors.join("\n"), "ko"), /모두 취소/);
  const ko = pageNote(read(SHOPIFY).notes[0], "ko"); assert.match(ko, /^뺀 것: 취소된 주문 1건\(1행, 8개\)\./);
});
// A column whose name plainly says cancelled and that holds only yes or no is a mark; one value that is not yes or no and it is a count (or something else) and marks nothing
const FLAGS = (head, ...v) => `주문번호,${head},상품코드,수량,주문일시
N1,${v[0]},A,1,2026-12-01 08:00
N1,${v[1]},B,3,2026-12-01 08:00
N2,${v[2]},C,2,2026-12-01 08:05
N3,${v[3]},D,4,2026-12-01 08:06
`;
ok("a yes/no column named cancelled: Y/N, TRUE/FALSE, 1/0, 예/아니오 each cancel the line it says yes on", () => {
  for (const [head, yes, no] of [["Cancelled", "Y", "N"], ["is_cancelled", "TRUE", "FALSE"], ["취소여부", "예", "아니오"], ["취소", "1", "0"], ["Canceled?", "yes", "no"]]) {
    const t = read(FLAGS(head, no, yes, no, no));
    assert.equal(units(t), 7, head); assert.equal(orders(t), 3, head); // the cancelled line of N1 goes, its other line stays
    assert.equal(t.notes[0], `Left out: 1 cancelled row of 1 order (3 units), by "${head}".`, head);
  }
  const some = read(FLAGS("Cancelled", "Y", "", "", "")); // a yes on one line and nothing on the others: the file does not write order fields once, so it is that line only
  assert.equal(orders(some), 3); assert.equal(units(some), 9);
});
ok("1 and 0 under a name that speaks of units is a count, whatever its values: a line of five with one unit cancelled is not left out", () => {
  const PARTIAL = (head, one) => `Order No,SKU,Qty,Order Date,${head}\nA1,TEA-1,5,2026-12-28 08:15,${one}\nA1,TEA-2,2,2026-12-28 08:15,0\nA2,TEA-3,1,2026-12-28 08:16,0\n`;
  for (const head of ["Cancelled Units", "Cancelled pcs", "Cancelled count", "Units cancelled", "Cancelled items", "취소 개수", "취소건수", "취소수"]) for (const one of ["1", "2"]) {
    const t = read(PARTIAL(head, one)); assert.equal(t.cancelled, undefined, `${head} ${one}`); assert.equal(units(t), 8, `${head} ${one}`);
  }
  const said = read(PARTIAL("Cancelled Units", "1")); assert.match(readingSentence(said), /"Cancelled Units" \(looks like a quantity\)/, "the column is named as one that was not used");
  for (const head of ["Cancelled", "Cancelled?", "is_cancelled", "Order cancelled", "Cancelled flag", "Cancelled (Y/N)", "취소", "취소여부", "주문취소여부"]) assert.equal(units(read(PARTIAL(head, "1"))), 3, head);
  assert.equal(units(read(PARTIAL("Cancelled Units", "1"), { cancelled: "Cancelled Units" })), 3, "the visitor can still name it as the mark");
});
ok("a count named cancelled stays a count; one value that is no yes or no, and all-no, mark nothing", () => {
  for (const v of [["0", "1", "2", "0"], ["0", "3", "0", "0"], ["N", "n/a", "N", "N"], ["N", "2026-12-02", "N", "N"], ["N", "N", "N", "N"], ["", "", "", ""]]) {
    const t = read(FLAGS("Cancelled", ...v)); assert.equal(t.cancelled, undefined, v.join()); assert.equal(units(t), 10, v.join()); assert.ok(!t.notes.some((s) => /Left out/.test(s)), v.join());
  }
  for (const head of ["Cancelled quantity", "Cancel reason", "취소수량", "취소요청", "취소철회"]) assert.equal(read(FLAGS(head, "N", "Y", "N", "N")).cancelled, undefined, head);
  assert.equal(read(FLAGS("Cancelled", "N", "Y", "N", "N"), { cancelled: "none" }).cancelled, undefined, "and none overrules it");
  assert.equal(units(read(FLAGS("Cancelled", "N", "Y", "N", "N"), { cancelled: "none" })), 10);
});
console.log(`test_cancelled: ${n} passed`);
