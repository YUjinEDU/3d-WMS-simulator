"use strict";
// The reader's notes and refusal reasons as the answer page says them. The reader (orders.js, orderDay.js, spec.js, csv.js)
// writes finished English sentences for the command line; the page cannot ask them again in another language, and some
// name settings a visitor of the page cannot type (columns {"qty": ...}, skuMapping). Each entry matches one sentence the
// reader writes and gives the page's English (null: as it is) and Korean. A sentence no entry knows stays as it is;
// lab/test/test_lab.js says each entry's example, so a reader sentence that changes shows up there.
//   pageNote("No quantity column: every row counts as 1 pair.", "ko")
const and = (list) => list.replace(/ and /g, ", ");
const by = (cols) => cols.replace(/" and "/g, '", "');
const NOTES = [
  { re: /^Read the sheet (".+?") of an Excel workbook(?: \(not read: (.+)\))?; dates and numbers are as the sheet shows them\.$/,
    ex: 'Read the sheet "Orders" of an Excel workbook (not read: Notes); dates and numbers are as the sheet shows them.',
    en: null, ko: (m) => `Excel 통합 문서의 ${m[1]} 시트를 읽었습니다${m[2] ? `(읽지 않은 시트: ${m[2]})` : ""}. 날짜와 숫자는 시트에 보이는 그대로입니다.` },
  { re: /^Read the sheets (.+) of an Excel workbook one after the other \(same columns\); check that they are not copies of each other(?: \(not read: (.+)\))?; dates and numbers are as the sheet shows them\.$/,
    ex: 'Read the sheets "2009", "2010" and "2011" of an Excel workbook one after the other (same columns); check that they are not copies of each other; dates and numbers are as the sheet shows them.',
    en: null, ko: (m) => `Excel 통합 문서의 시트 ${and(m[1])}을 차례로 읽었습니다(열이 같습니다). 서로 복사본이 아닌지 확인하세요${m[2] ? `(읽지 않은 시트: ${m[2]})` : ""}. 날짜와 숫자는 시트에 보이는 그대로입니다.` },
  { re: /^The header is on line (\d+); the lines above it were ignored\.$/, ex: "The header is on line 3; the lines above it were ignored.",
    en: null, ko: (m) => `머리글은 ${m[1]}번째 줄에 있습니다. 그 위의 줄은 읽지 않았습니다.` },
  { re: /^Lines? (.+?) repeats? the header row and (?:was|were) skipped\.$/, ex: "Lines 40, 81 and 2 more repeat the header row and were skipped.",
    en: null, ko: (m) => { const [, list, more] = /^(.*?)(?: and (\d+) more)?$/.exec(m[1]); return `${list.replace(/ and /g, ", ")}번째 줄${more ? `과 다른 ${more}개 줄` : ""}은 머리글을 되풀이해서 건너뛰었습니다.`; } },
  { re: /^Left out as not order lines: (.+)\.$/, ex: 'Left out as not order lines: line 41 (a total: "Total"), line 42 (a note: "thanks"), and 3 more.',
    en: null, ko: (m) => `주문 줄이 아니어서 뺐습니다: ${m[1].replace(/line (\d+) \(a (total|note): (.+?)\)(?=, |$)/g, (x, n, k, w) => `${n}번째 줄(${k === "total" ? "합계" : "메모"}: ${w.replace(/^the quantity (\d+), the sum of the rows above$/, "수량 $1, 위 행들의 합")})`).replace(/, and (\d+) more$/, " 외 $1개")}.` },
  { re: /^Years written with two digits \(like "(.+)"\) were read as 20xx\.$/, ex: 'Years written with two digits (like "12/01/23 09:10") were read as 20xx.',
    en: null, ko: (m) => `두 자리로 쓴 연도("${m[1]}")는 20xx년으로 읽었습니다.` },
  { re: /^No quantity column: every row counts as 1 pair\.(?: (.+) looks? like a quantity: if it is, say so with .+\.)?$/,
    ex: 'No quantity column: every row counts as 1 pair. "Menge" looks like a quantity: if it is, say so with --column "qty=Menge".',
    en: (m) => `No quantity column: every row counts as 1 piece.${m[1] ? ` ${m[1]} ${m[1].includes(", ") ? "look" : "looks"} like a quantity: if it is, choose it in the column form above.` : ""}`,
    ko: (m) => `수량 열이 없습니다: 행마다 1개로 셉니다.${m[1] ? ` ${m[1]} 열이 수량처럼 보입니다. 그렇다면 위의 열 고르기에서 고르세요.` : ""}` },
  { re: /^Dates like "(.+?)" were read (day|month) first, because (.+)\.$/, ex: 'Dates like "13/01/2023" were read day first, because the first number goes above 12 (13/01/2023).',
    en: null, ko: (m) => `"${m[1]}" 같은 날짜는 ${m[2] === "day" ? "일" : "월"}을 먼저 읽었습니다. ${dateWhy(m[3])}` },
  { re: /^(\d+) rows had no order number and were counted with the order above them \(as Odoo exports write continuation lines\)\.$/,
    ex: "12 rows had no order number and were counted with the order above them (as Odoo exports write continuation lines).",
    en: null, ko: (m) => `주문 번호가 없는 행 ${m[1]}개는 바로 위 주문에 넣어 셌습니다(Odoo 내보내기가 이어지는 줄을 그렇게 씁니다).` },
  { re: /^Left out: (?:(\d+) rows with a negative quantity \(returns or cancellations; (-?\d+) units\))?(?: and )?(?:(\d+) rows with quantity 0)?\.$/,
    ex: "Left out: 3 rows with a negative quantity (returns or cancellations; -5 units) and 2 rows with quantity 0.",
    en: null, ko: (m) => `뺀 행: ${[m[1] && `수량이 음수인 행 ${m[1]}개(반품이나 취소, ${m[2]}개)`, m[3] && `수량이 0인 행 ${m[3]}개`].filter(Boolean).join(", ")}.` },
  // orders the file says are cancelled (orders.js): left out before anything is counted, said first
  { re: /^Left out: (\d+) cancelled orders? \((\d+) rows?, (\d+) units?\), by (.+)\.$/, ex: 'Left out: 1 cancelled order (1 row, 8 units), by "Cancelled at".',
    en: null, ko: (m) => `뺀 것: 취소된 주문 ${m[1]}건(${m[2]}행, ${m[3]}개). ${by(m[4])} 열이 취소라고 말합니다.` },
  { re: /^Left out: (\d+) cancelled rows? of (\d+) orders? \((\d+) units?\), by (.+)\.$/, ex: 'Left out: 1 cancelled row of 1 order (2 units), by "주문상태".',
    en: null, ko: (m) => `뺀 것: 주문 ${m[2]}건 가운데 취소된 행 ${m[1]}개(${m[3]}개). ${by(m[4])} 열이 취소라고 말합니다.` },
  { re: /^Left out: (\d+) cancelled orders?, and cancelled rows in (\d+) other orders? \((\d+) rows? in all, (\d+) units?\), by (.+)\.$/, ex: 'Left out: 1 cancelled order, and cancelled rows in 1 other order (2 rows in all, 5 units), by "Order Status".',
    en: null, ko: (m) => `뺀 것: 취소된 주문 ${m[1]}건과, 다른 주문 ${m[2]}건 안의 취소된 행(모두 ${m[3]}행, ${m[4]}개). ${by(m[5])} 열이 취소라고 말합니다.` },
  { re: /^every order in this file is cancelled \((.+?), by (.+)\), so there is nothing to count\. If they are not, say so with .+$/,
    ex: 'every order in this file is cancelled (2 orders, by "Cancelled at"), so there is nothing to count. If they are not, say so with --column "cancelled=none"',
    en: (m) => `Every order in this file is cancelled (${m[1]}, by ${m[2]}), so there is nothing to count.`, ko: (m) => `이 파일의 주문은 모두 취소되었습니다(${m[1].replace(/^(\d+) orders?$/, "주문 $1건")}, ${by(m[2])}). 셀 것이 없습니다.` },
  { re: /^None of your (\d+) SKUs is in this warehouse, so .+\(skuMapping "by-demand", chosen for you\)\.$/,
    ex: 'None of your 48 SKUs is in this warehouse, so your products take the places of this warehouse\'s products: your best sellers the places of its best sellers (skuMapping "by-demand", chosen for you).',
    en: (m) => `None of your ${m[1]} product codes is in the model warehouse, so your best seller takes the place of its best seller, your second of its second, and so on.`,
    ko: (m) => `상품 코드 ${m[1]}개가 모두 모델 창고에 없어서, 가장 많이 팔린 상품이 창고의 가장 많이 팔린 상품 자리에, 두 번째가 두 번째 자리에 서는 식으로 놓았습니다.` },
  { re: /^(\d+) SKUs have no pick location under this slotting; their lines will be short, e.g. (.+)$/, ex: "3 SKUs have no pick location under this slotting; their lines will be short, e.g. A1, B2, C3",
    en: (m) => `${m[1]} product codes have no shelf place in the model warehouse; their lines count as short (for example ${m[2]}).`,
    ko: (m) => `상품 코드 ${m[1]}개는 모델 창고에 선반 자리가 없어서, 그 줄은 재고 부족으로 셉니다(예: ${m[2]}).` },
  { re: /^Every order has the same time \(a date without a clock time\?\): .+$/, ex: 'Every order has the same time (a date without a clock time?): with release mode "arrivals" or "recorded" all waves would arrive at once. Give a time of day, or keep "asap".',
    en: () => "Every order has the same time (a date without a clock time?), so all of them are there at the start.",
    ko: () => "모든 주문의 시각이 같습니다(시각 없이 날짜만 있나요?). 그래서 모든 주문이 처음부터 있습니다." },
  { re: /^(.+) stands out: it has ([\d.]+) times the units of the next busiest day, so a normal day is the better guide to an ordinary week\.$/,
    ex: "2023-01-12 stands out: it has 2.4 times the units of the next busiest day, so a normal day is the better guide to an ordinary week.",
    en: null, ko: (m) => `${m[1]}은 눈에 띄게 많습니다: 그다음으로 바쁜 날의 ${m[2]}배이므로, 보통 한 주를 보려면 평범한 날이 더 낫습니다.` },
  { re: /^(\d+) orders? \((\d+) units?\) (?:has|have) a clock time but no date; (?:it is|they are) counted with the file's one day\.$/,
    ex: "4 orders (9 units) have a clock time but no date; they are counted with the file's one day.",
    en: null, ko: (m) => `주문 ${m[1]}건(${m[2]}개)은 시각만 있고 날짜가 없어서, 파일의 하루에 넣어 셌습니다.` },
  { re: /^(\d+) orders? \((\d+) units?\) (?:has|have) a clock time but no date, so (?:it belongs|they belong) to no day; (?:it is|they are) left out of (.+)\.$/,
    ex: "4 orders (9 units) have a clock time but no date, so they belong to no day; they are left out of 2023-01-12.",
    en: null, ko: (m) => `주문 ${m[1]}건(${m[2]}개)은 시각만 있고 날짜가 없어 어느 날에도 속하지 않습니다. ${m[3] === "the day cut" ? "날을 나눌 때" : m[3]}에서 뺐습니다.` },
  // refusal reasons (question.js lists them under "What the reader said")
  { re: /^line (\d+): (.+)$/, ex: 'line 7: quantity "x" must be a whole number from 1 to 1000', en: null, ko: (m) => `${m[1]}번째 줄: ${lineWhy(m[2])}` },
  { re: /^deadline "(.*)" is not a clock time like 11:30 or a number of minutes$/, ex: 'deadline "soon" is not a clock time like 11:30 or a number of minutes',
    en: (m) => `"${m[1]}" is not a clock time like 11:30.`, ko: (m) => `"${m[1]}"은 11:30 같은 시각이 아닙니다.` },
  { re: /^the file has no clock times, so "(.*)" has no meaning yet: .+$/, ex: 'the file has no clock times, so "12:00" has no meaning yet: give start (e.g. 08:00), or the deadline in minutes after the start',
    en: (m) => `The file has no clock times, so a deadline of "${m[1]}" has no meaning yet.`, ko: (m) => `파일에 시각이 없어서, 마감 "${m[1]}"은 아직 뜻이 없습니다.` },
  { re: /^the deadline (.+) is not after the (first order|last order|first pick trip)(?: at (\d\d:\d\d))?$/, ex: "the deadline 06:00 is not after the first order at 07:31",
    en: null, ko: (m) => `마감 ${m[1]}은 ${({ "first order": "첫 주문", "last order": "마지막 주문", "first pick trip": "첫 피킹 이동" })[m[2]]}${m[3] ? `(${m[3]})` : ""}보다 늦지 않습니다.` },
  { re: /^the file has no orders on (.+); its days are (.+)$/, ex: "the file has no orders on 2023-02-01; its days are 2023-01-09, 2023-01-10",
    en: null, ko: (m) => `파일에 ${m[1]}의 주문이 없습니다. 파일의 날짜는 ${m[2]}입니다.` },
  { re: /^no (order number|product|size|quantity|time) column found: no column's name says it, and no column's cells look like one\. Name it with .+\.$/,
    ex: 'no order number column found: no column\'s name says it, and no column\'s cells look like one. Name it with --column "order=<header>".',
    en: (m) => `No column looks like the ${m[1] === "product" ? "product code" : m[1]}: no column's name says it, and no column's cells look like one.`,
    ko: (m) => `${LABEL_KO[m[1]]}처럼 보이는 열이 없습니다: 이름도, 칸의 값도 그렇게 보이는 열이 없습니다.` },
  { re: /^no order rows$/, ex: "no order rows", en: null, ko: () => "주문 행이 없습니다" },
  { re: /^CSV: the file is empty$/, ex: "CSV: the file is empty", en: null, ko: () => "파일이 비어 있습니다" },
  { re: /^CSV: the quote opened in the row at line (\d+) is never closed$/, ex: "CSV: the quote opened in the row at line 9 is never closed", en: null, ko: (m) => `${m[1]}번째 줄에서 연 따옴표가 닫히지 않습니다` },
  { re: /^Is the (order number|product|size|quantity|time|wave) in (.+)\? (?:Add|Set|Name it with) .+$/, ex: 'Is the order number in "transaction" (1, 2) or "basket" (1, 2)? Add --column "order=transaction" to say so.',
    en: (m) => `Is the ${m[1]} in ${m[2]}?`, ko: (m) => `${m[2].replace(/ or (?=")/g, ", ")} 중 어느 열이 ${LABEL_KO[m[1]]}인가요?` },
  { re: /^Which column holds the (order number|product|size|quantity|time|wave)\? (?:Add|Set|Name it with) .+$/, ex: 'Which column holds the time? Name it with --column "time=<header>".',
    en: (m) => `Which column holds the ${m[1]}?`, ko: (m) => `어느 열이 ${LABEL_KO[m[1]]}인가요?` },
];
const LABEL_KO = { "order number": "주문 번호", product: "상품 코드", size: "사이즈", quantity: "수량", time: "시각", wave: "피킹 묶음", date: "날짜" };
function dateWhy(why) {
  let m;
  if ((m = /^the first number goes above 12 \((.+)\)$/.exec(why))) return `첫 번째 숫자가 12를 넘기 때문입니다(${m[1]}).`;
  if ((m = /^the second number goes above 12 \((.+)\)$/.exec(why))) return `두 번째 숫자가 12를 넘기 때문입니다(${m[1]}).`;
  if ((m = /^the numbers are separated by dots, which are written day first \((.+)\)$/.exec(why))) return `숫자가 점으로 나뉘어 있고, 그렇게 쓰는 날짜는 일이 먼저이기 때문입니다(${m[1]}).`;
  if ((m = /^no number goes above 12, but read (day|month) first the dates cover (\d+) days, the other way (\d+)$/.exec(why))) return `12를 넘는 숫자는 없지만, ${m[1] === "day" ? "일" : "월"}을 먼저 읽으면 날짜가 ${m[2]}일에 걸치고 반대로 읽으면 ${m[3]}일에 걸치기 때문입니다.`;
  if ((m = /^as you asked \(dateOrder "(.+)"\)$/.exec(why))) return "그렇게 하라고 했기 때문입니다.";
  return `(${why})`;
}
function lineWhy(what) {
  let m;
  if ((m = /^quantity "(.*)" must be a whole number from 1 to (\d+)( \(written like that it could be a thousands mark or a decimal one; write it without\))?$/.exec(what))) return `수량 "${m[1]}"은 1부터 ${m[2]}까지의 정수여야 합니다${m[3] ? "(그렇게 쓰면 천 단위 구분 기호인지 소수점인지 알 수 없으니, 빼고 쓰세요)" : ""}`;
  if ((m = /^time "(.*)" is not a date and time I can read \((.+)\)$/.exec(what))) return `시각 "${m[1]}"은 읽을 수 있는 날짜와 시각이 아닙니다(${m[2].replace(/, or /, ", ").replace(/minutes$/, "분")})`;
  if ((m = /^(order|sku|size) is empty$/.exec(what))) return `${({ order: "주문 번호", sku: "상품 코드", size: "사이즈" })[m[1]]}가 비어 있습니다`;
  if ((m = /^no (order number|product code|sku)$/i.exec(what))) return m[1].startsWith("order") ? "주문 번호가 없습니다" : "상품 코드가 없습니다";
  return what;
}

/** The page's sentence for one of the reader's: in lang, without settings to type; as it is when no entry knows it. */
function pageNote(text, lang = "en") {
  const s = String(text);
  for (const n of NOTES) {
    const m = n.re.exec(s);
    if (!m) continue;
    const f = lang === "ko" ? n.ko : n.en;
    return f ? f(m) : s;
  }
  return s;
}
/** A refusal ("...:\n- reason\n- reason\nnext step"): its reasons as the page says them (the first and last lines the page says in its own words), or its one sentence. */
const pageRefusal = (text, lang = "en") => { const lines = String(text).split("\n"); return lines.some((l) => l.startsWith("- ")) ? lines.filter((l) => l.startsWith("- ")).map((l) => "- " + pageNote(l.slice(2), lang)).join("\n") : pageNote(text, lang); };
const known = (text) => NOTES.some((n) => n.re.test(String(text)));

module.exports = { pageNote, pageRefusal, known, NOTES };
