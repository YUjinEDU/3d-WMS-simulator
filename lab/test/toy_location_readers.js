"use strict";
// Three toy readers for testing the exam runner (exam_locations.js), not the reader to come. Each is a readLocations(text) as the runner asks for it.
//   guess    finds the product, place and quantity columns by their names and reads every code as aisle, bay, level, position in the order of its pieces.
//            It never asks.
//   careful  finds the columns the same way, but does not guess the parts of a code: it asks the one question (which part is the aisle ...).
//   ask      reads nothing and always asks, with a general question that names no column.
// The runner must tell them apart: the guesser is wrong without a word where the codes cannot be known, the asker never is, and the careful one is right where
// the asker is refused. See `node lab/test/exam_locations.js --self-test`.

function splitLine(line, sep) {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}
function table(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l !== "");
  if (!lines.length) return null;
  const sep = [",", ";", "\t", "|"].map((s) => [s, lines[0].split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  return { header: splitLine(lines[0], sep), rows: lines.slice(1).map((l) => splitLine(l, sep)) };
}
const PRODUCT = /sku|artikel|article|artículo|articolo|codice prodotto|produ[ck]|item|part|jan|ean|barkod|商品|品番|상품|ürün|ürün|товар|артикул|код|tuote|varenr|productcode|idproducto|nummer|handle/i;
const NOT_PRODUCT = /name|nome|nom\b|desc|titel|title|nazwa|naam|名|이름|price|preis|cost|маpк/i;
const PLACE_STRONG = /\bbin\b|bin name|shelf|\braf\b|lager.?platz|sublocation|ubica|ubicazione|ячейка|로케이션|库位|vị trí|hylly|lokasjon|locatie|ロケーション|placement|kiste|rack|segment/i;
const PLACE_WEAK = /location|locati|position|plats|storage/i;
const QTY = /qty|qoh|quantity|menge|stock|anzahl|cantidad|quantità|antal|määrä|adet|miktar|количество|수량|库存数|現在庫|on hand|voorraad|ilosc|lagerzahl|stan/i;
const NOT_QTY = /min|max|reorder|status|bestell|value|wert|threshold|cost|price/i;

// The toys look at the names of the columns and, for the quantity, at which candidate has numbers in it.
function findColumns(t) {
  const h = t.header, filled = (i) => t.rows.filter((r) => String(r[i] ?? "").trim() !== "").length;
  const product = h.findIndex((c) => PRODUCT.test(c) && !NOT_PRODUCT.test(c));
  let place = h.findIndex((c, i) => i !== product && PLACE_STRONG.test(c));
  if (place < 0) place = h.findIndex((c, i) => i !== product && PLACE_WEAK.test(c));
  const cands = h.map((c, i) => i).filter((i) => i !== product && i !== place && QTY.test(h[i]) && !NOT_QTY.test(h[i])).sort((x, y) => filled(y) - filled(x));
  return { product, place, qty: cands.length && filled(cands[0]) ? cands[0] : undefined };
}
function items(t, at) {
  return t.rows.filter((r) => r.length >= t.header.length - 1).map((r) => ({ product: r[at.product], place: r[at.place], qty: at.qty === undefined ? undefined : Number(String(r[at.qty]).replace(",", ".")) }));
}
function guessParts(code) {
  const pieces = code.split(/[^0-9A-Za-z]+|(?<=[A-Za-z])(?=\d)|(?<=\d)(?=[A-Za-z])/).filter(Boolean);
  return { aisle: pieces[0] ?? null, bay: pieces[1] ?? null, level: pieces[2] ?? null, position: pieces[3] ?? null };
}
const QUESTION = "I cannot tell which part of the place code is the aisle, which part is the bay (the position along the aisle), which is the level, and on which side the odd numbers are. Please mark them on one example code.";

function base(text) {
  const t = table(text);
  if (!t) return { error: { errors: ["empty file"], warnings: [] } };
  const at = findColumns(t);
  if (at.product < 0 || at.place < 0) return { error: { errors: ["no column looks like a product and a place"], warnings: [] } };
  return { t, at, its: items(t, at) };
}

const guess = { readLocations(text) {
  const b = base(text); if (b.error) return b.error;
  const parts = {}; for (const it of b.its) parts[it.place] = guessParts(it.place);
  return { errors: [], warnings: [], header: b.t.header, at: b.at, items: b.its, parts };
} };

const careful = { readLocations(text) {
  const b = base(text); if (b.error) return b.error;
  return { errors: [], warnings: [], header: b.t.header, at: b.at, items: b.its, parts: {}, question: QUESTION };
} };

const ask = { readLocations(text) {
  const t = table(text);
  return { errors: [`Which column is the product and which is the place? Which part of the code is the aisle, the bay, the level? The columns are: ${t ? t.header.join(", ") : ""}`], warnings: [] };
} };

module.exports = { guess, careful, ask };
