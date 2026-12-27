"use strict";
// Which column of an order file is the order, the product, the quantity, the time: by the PARTS of its name and by what its cells look like,
// never by a list of whole names (a list grows by one per file and always loses to the next file). Pure: a header and some rows in, a decision out.
//
//   const r = readColumns(header, rows, { chosen, known });
//   r.at          { order, sku, qty, time, wave, size }: column index of each field that was found
//   r.joined      { date, clock } when the time is two columns (a date and a clock time), read together; at.time then points past the header
//   r.reading     [{ field, column, how }]: what was read as what; how is "asked" (the caller's columns), "name", or "name and cells"
//   r.seen        [{ column, why }]: columns that look as if they mattered and were not used (a second date, a second number that could be the quantity)
//   r.ask         what is not clear, as data for a question (the page shows one click per candidate; keep this shape):
//                 [{ field: "order"|"sku"|"qty"|"time", label: "order number"|"product"|"quantity"|"time",
//                    candidates: [{ column: <header cell>, why: <a sentence>, samples: [<one or two cells of it>] }]  (0 to 3, best first),
//                    best: <header cell>|null (the first candidate),
//                    option: { <field>: <best> [, clock: <header cell>] }|null  (the `columns` setting that answers it) }]
//                 Candidates come from the names, and, when no name is known, from the cells; the cells never read a column, they only add to a question.
//   r.errors      sentences for the answer when a field the engine needs (order, sku) is missing or unclear
//
// A name is split into words (camelCase, digits, punctuation, scripts that have no spaces are cut by the words they hold: 주문번호 is 주문 + 번호),
// and every word is a KIND (order, product, quantity, date) or a SIDE (number, code, name, price, category, ...). What kind of thing and which side
// of it: `product_category` is not a product, `order_date` is not an order, `unit_price` is not a quantity. English, Korean, German, French, Spanish,
// Portuguese, Italian, Japanese, Chinese, Turkish and Indonesian words are in the tables below.
// The cells have a say: an order number repeats in neighbouring rows, a quantity is a small whole number, a date parses. They break ties and catch
// a wrong name; they never choose a column nobody named.

// ---- the words
const W = (s) => s.split(/\s+/).filter(Boolean);
const LEX = {
  // kinds
  order: W(`so folio folios orden ordenes zamowienie zamowienia zamowien bestelling bestellingen bestallning faktura заказ заказа заказы order orders ordr auftrags bestellungs rechnungs invoice invoices inv receipt receipts transaction transactions txn trx ticket basket purchase po
    bestellung bestell auftrag rechnung beleg commande facture cmd pedido pedidos factura comprobante ordine fattura ordem fatura nota pesanan faktur transaksi bon siparis
    주문 주문서 전표 영수증 注文 受注 発注 伝票 订单 訂單 订购 单号 單號`),
  product: W(`sku skus product products produkt produkte produit produits producto productos produto produtos prodotto prodotti produk item items article articles artikel articulo articulos artigo art arts
    articolo articoli material materiale part parts partno barcode barcodes ean upc gtin isbn asin stockcode commodity commodities goods ware waren merchandise merch vare varer vara varor towar towary артикул товар товары barang urun 상품명 상품 제품 품목 품번 물품 商品 品番 品目 製品 产品 產品 货品 貨品 品名 物料`),
  ctxt: W(`created placed booked recorded opened issued`), // a name that is the date of the order on its own ("Created", "Opened")
  doc: W(`doc docs document documents documento documentos documenti dokument dokumente`), // a document number: an order, a delivery note, ...: asked, not read
  weakp: W(`reference referencia riferimento model modelo modele modell variant variante designation`), // product words that mean little on their own ("Order Reference Number" is an order)
  strong: W(`sku skus barcode barcodes ean upc gtin isbn asin partno stockcode`), // a name that means a product code on its own
  qty: W(`qty quantity quantities quantite qte quantidade qtd cantidad cant cantidades quantita menge anzahl anz antal antall aantal ilosc liczba pocet mnozstvi количество soluong luong stuck stuckzahl stueck pcs pc pieces piece units unidades unidad unites unite unita unidade count nb nbr kuantitas jumlah adet miktar qnt qnty
    수량 개수 구매수 数量 數量 数目 数 个数 個数 点数`),
  unit: W(`unit`),
  uom: W(`uom einheit einheiten satuan`), // the unit of measure, not a quantity // a quantity only when nothing says otherwise (unit price, unit of measure)
  when: W(`date dates datetime timestamp time times hour hora heure uhrzeit zeit datum fecha fechas data tanggal tgl tarih waktu jam saat zaman at dt ts stamp
    일자 일시 날짜 시각 시간 일 日付 日時 日期 时间 時間 時刻 日 дата ngay dato`),
  ctx: W(`created placed booked recorded opened issued order ordered purchase sale transaction invoice award awarded start started`), // the date of the order itself
  second: W(`liefer bezahl ship shipped shipping delivery delivered deliver dispatch dispatched due expiry expire expiration birth born update updated modified pago pagado pagamento paiement zahlung zahlungs bezahlt odeme bayar pembayaran 결제 입금 支付 支払 付款 入金 cancel cancelled canceled fulfilled fulfillment fulfilment return returned refund
    close closed arrival arrive receive received pickup paid pay payment versand lieferung livraison envio entrega consegna spedizione teslimat pengiriman 배송 출고 配送 発送 发货 交货 end ended finish finished build built load loaded etl extract extracted snapshot refresh refreshed import imported sync synced`),
  wave: W(`wave 웨이브`),
  size: W(`size taille talla tamanho taglia grosse beden ukuran 사이즈 サイズ 尺码 尺寸`),
  // sides
  id: W(`id ids no nr num number numero nummer code cod codigo codice kode kodu nomor numer номер kod key 번호 코드 コード 番号 编号 编码 代码 号码 号`),
  name: W(`ten naam namn navn nazwa название наименование name names title desc description descr label text nom nombre nome bezeichnung beschreibung benennung nama isim 이름 명 상품명 名 名称 名前`),
  moneyw: W(`total subtotal sum amount amt value sales revenue 売上`), // money unless a quantity word says "total quantity"
  money: W(`price prices cost costs tax vat discount fee fees fare rate charge currency cur balance profit margin betrag preis prix precio preco prezzo harga fiyat tutar
    가격 금액 단가 원 単価 金額 价格 价 金额`),
  attr: W(`category categories cat categorie categoria kategorie kategori type typ tipo tip group gruppe groupe grupo class family status state statut estado priority prio prioritat prioridad channel canal source country pays pais land city ville ciudad
    stadt region zip postal address adresse customer client cliente kunde kundin user buyer shopper member store shop warehouse location supplier vendor brand marke marca color colour farbe weight volume length width
    height comment note remark remarks method language lang phone email mail gender age stock 분류 카테고리 유형 상태 고객 国家 会员 客户 类别 分类 カテゴリ 種別 状態 顧客`),
  filler: W(`on de del of the la le du di da do des und and 의 の 的 y e dell dello della delle dei degli ve`),
};
// More words, for the languages of small web shops that the first lists lack: Czech, Slovak, Danish, Norwegian, Swedish, Finnish, Dutch, Croatian, Slovenian,
// Hungarian, Romanian, Greek, Bulgarian, Ukrainian, Vietnamese, Thai and more of Polish, Italian, Turkish and Indonesian. Source: the short terms of the Sales
// module of Odoo 17, which has the same column words translated by its community in all these languages ("Order Reference", "Order Date", "Product", "Quantity",
// "Unit Price", "Customer", "Description", "Date", "Number", "Total"; github.com/odoo/odoo, addons/sale/i18n/<language>.po), and the inflected forms of the same
// words. Written down after the eight files of the first exam half had been seen; the words themselves are the published ones.
const MORE = {
  line: W(`line lines row rows zeile zeilen ligne lignes linea lineas riga righe linha linhas radek radky rad sor position positions posizione posicao posicion pos index idx seq sequence 줄 행 行`), // the number of a line of an order: not a product, not an order
  soft: W(`invoice invoiced billing billed bill rechnung rechnungs factura fattura facture fatura 請求 请求 청구`), // a date that is the order's only in some files: read, but said
  notqty: W(`stock inventory available balance remaining returned return refund refunded cancelled canceled damaged backorder backordered reserved onhand pending shipped delivered dispatched min minimum max maximum package packages pack packs packing`), // a quantity of something else than the order line
  ctx: W(`注文 申込 受注 購入 下单 下單 订购 주문 구매`),
  second: W(`予定 届け お届け 納期 希望 納品 planned plan plans geplant expected estimated eta wished wish desired preferred wunsch wunschtermin voraussichtlich printed print gedruckt prevu prevista previsto`),
  order: W(`objednavka objednavky objednavku objednavek objednani objednavkou ordre ordrenummer tilaus tilauksen tilaukset narudzba narudzbe narudzbi rendeles rendelesek megrendeles rendelest
    comanda comenzii comenzi comenzilor zamowienie zamowienia narocilo naroci narocila замовлення замовленні поръчка поръчки παραγγελια παραγγελιες donhang dathang คำสั่งซื้อ คำสั่ง siparisi siparisler ordine ordini`),
  product: W(`offer offers offerte offre oferta oferty angebot angebote produs produse proizvod proizvodi artikl artikli izdelek izdelki termek termekek tuote tuotteet tovar tovary zbozi polozka polozky produkt продукт продукти товар προιον ειδος sanpham hanghoa sanphams สินค้า
    prodotto prodotti urunu urunler produk`),
  weakp: W(`referenca referenta referinta referentie referens referanse viite hivatkozas odkaz referans referensi referencja референс`),
  qty: W(`mnozstvi mnozstvo pocet kus kusu kusov kolicina maengde mængde antall maara kpl hoeveelheid mennyiseg db cantitate buc ilosc кількість кількості количество ποσοτητα soluong ปริมาณ จำนวน miktari kuantitas`),
  when: W(`datum dato data dátum tarih tanggal paivamaara pvm ημερομηνια ημερ idopont dată дата วันที่ ngay cas tid tijd aika czas ido uhr čas ora`),
  id: W(`cislo szam numero numar numara stevilka broj αριθμος номер หมายเลข ma`),
  name: W(`nazev nazov naziv popis opis nimi nimi nev leiras nume denumire descriere denumirea beskrivelse beskrivning omschrijving naam descrizione deskripsi dien giai ten опис описание назва име ονομα περιγραφη คำอธิบาย aciklama`),
  money: W(`cena cijena cenik pris prijs hinta egysegar pret цена ціна τιμη gia dongia harga celkem razem totalt summa yhteensa ukupno osszesen suma vmesni ราคา`),
  attr: W(`image images photo picture url link thumbnail serial serials lot batch zakaznik klient kund kunde asiakas kupac vevo pelanggan klant musteri khachhang клиент клієнт πελατης ลูกค้า stranka`),
};
// The words of a file of "product, place" (stock lists, bin imports, place assignments): where a thing stands, the warehouse it is in, the stock, and the
// quantities that are something else (a minimum, a count, a reorder point). Same sources as above: the help pages of the systems that publish such an import
// (OpenBoxes, NetSuite, Business Central, Odoo, JTL, Visma, Etibas, Shopify ...) and the translations of their words. A word of these groups changes nothing in a
// file of orders: the order reader never asks for the tags place, locw, wh, stockq, avail, lnot.
MORE.place = W(`platz plaetze placement placements bin bins shelf shelves rack racks slot slots cell cells kiste kisten raf raflar rak regal regale stellplatz stellplaetze fach lagerplatz lagerplatze lagerplats lagerplads lagerplass lagerort lagerorte
    scaffale scaffali estante estantes prateleira prateleiras etagere etageres casier bac hylly hylla uloziste police regalu 库位 庫位 货位 貨位 仓位 倉位 储位 儲位 保管場所 置場 棚番 棚 적재위치 보관위치 ячейка ячейки`);
MORE.locw = W(`place places storage localizacao localizacion localizzazione localisation local locais ตำแหน่ง location locations loc locn locatie locaties ubicacion ubicaciones ubicazione ubicazioni emplacement emplacements lokasyon lokasi lokalizacja lokacija lokacije lokasjon lokation lokalisation standort
    sijainti placering ubicacao polozenie polozenia position positionen plaats plek vitri miejsce umisteni pozice 位置 로케이션 ロケーション 위치`);
MORE.wh = W(`warehouse warehouses depot depots depo almacen almacenes magazzino magazyn magazijn entrepot lager lagret kho sklad site hub 仓库 倉庫 창고 склад armazem deposito magasin`);
MORE.stockq = W(`stock stocks stok stoc existencias existencia inventory inventario onhand qoh voorraad bestand lagerbestand saldo stan stav 在庫 現在庫 库存 庫存 재고 재고수량 estoque`);
MORE.avail = W(`available disponible disponibile verfugbar beschikbaar tillganglig tilgjengelig 可用 利用可能 disponivel`);
MORE.lnot = W(`min minimum mindest minimo max maximum reorder reorden counted contadas contada contado contados gezahlt scheduled programada difference diferencia diff variance delta returned reserved reservado pending cancelled canceled damaged backorder`);
MORE.product = [...MORE.product, ...W(`barkod barkodu artykul artykulu artykuly`)];
MORE.strong = W(`barkod barkodu`);
for (const tag of Object.keys(MORE)) LEX[tag] = [...(LEX[tag] ?? []), ...MORE[tag]];
const TAGS = Object.keys(LEX);
const ITEMISH = new Set(W(`item items reference referencia riferimento`));
const JOIN = [["stock", "code", "stockcode"], ["stok", "kodu", "stockcode"], ["stok", "kod", "stockcode"], ["stock", "kode", "stockcode"], ["part", "no", "partno"], ["part", "number", "partno"], ["part", "num", "partno"], ["don", "hang", "donhang"], ["dat", "hang", "dathang"], ["san", "pham", "sanpham"], ["hang", "hoa", "hanghoa"], ["so", "luong", "soluong"], ["khach", "hang", "khachhang"], ["don", "gia", "dongia"], ["on", "hand", "onhand"], ["uo", "m", "uom"], ["vi", "tri", "vitri"]]; // two words that mean one
// A word as it is: lower case, accents off, ß as ss (German), dotless i (Turkish), đ, æ, ø, ł.
const fold = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").replace(/ß/g, "ss").replace(/ı/g, "i").replace(/ø/g, "o").replace(/ł/g, "l").replace(/đ/g, "d").replace(/æ/g, "ae").toLowerCase();
const OF = new Map(); // word -> tags (the words as fold() writes them)
for (const tag of TAGS) for (const raw of LEX[tag]) { const w = fold(raw); if (!OF.has(w)) OF.set(w, new Set()); OF.get(w).add(tag); }
const ALL = [...OF.keys()].sort((a, b) => b.length - a.length);
const SCRIPTS = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0e00-\u0e7f]/; // kana, han, hangul: no spaces between words

/** Cover a run of letters with known words (longest first). Latin runs must be covered whole (null otherwise); a run in a script with no spaces may hold
 *  words that are not known (订单 / 下单时间): the known ones count. */
function cover(run, partial, memo = new Map()) {
  if (run === "") return [];
  const key = run + (partial ? "|p" : "");
  if (memo.has(key)) return memo.get(key);
  let best = null;
  for (const w of ALL) {
    if (run.length < w.length || !run.startsWith(w)) continue;
    if (w.length < 2 && !SCRIPTS.test(w)) continue;
    const rest = cover(run.slice(w.length), partial, memo);
    if (rest) { best = [w, ...rest]; break; }
  }
  if (!best && partial && run.length > 1) best = cover(run.slice(1), partial, memo); // skip one unknown character
  memo.set(key, best);
  return best;
}
/** A header as words: split at punctuation and camelCase, then each run covered by known words where it can be. */
function wordsOf(header) {
  const camel = String(header).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z]+)/g, (m, a, b) => (/^[A-Z]s$/.test(b) ? m : `${a} ${b}`)).replace(/([A-Za-z])(\d)/g, "$1 $2").replace(/(\d)([A-Za-z])/g, "$1 $2");
  const runs = fold(camel).split(/[^\p{L}\p{N}]+/u).filter(Boolean), out = [];
  for (const run of runs) {
    if (/^\d+$/.test(run)) continue;
    if (OF.has(run)) { out.push(run); continue; }
    const script = SCRIPTS.test(run);
    let c = run.length >= 4 || script ? cover(run, script) : null;
    if (!c && !script) { // a known word with a short ending (tarih + i): the stem counts
      const stem = ALL.find((w) => w.length >= 5 && run.startsWith(w) && run.length - w.length <= 3);
      if (stem) c = [stem];
    }
    out.push(...(c && c.length ? c : [run]));
  }
  for (const [a, b, joined] of JOIN) for (let k = 0; k + 1 < out.length; k++) if (out[k] === a && out[k + 1] === b) out.splice(k, 2, joined);
  return out;
}
/** What the words of a header say: a set of tags with a few flags. */
function tagsOf(header) {
  const t = Object.fromEntries(TAGS.map((k) => [k, 0]));
  const sentence = String(header).length > 60 || String(header).trim().split(/\s+/).length >= 7; // a sentence is text of a README or a data dictionary, not the name of a column
  const words = sentence ? [] : wordsOf(header);
  for (const w of words) for (const tag of OF.get(w) ?? []) t[tag]++;
  t.words = words;
  t.weakp = t.weakp ?? 0;
  if (t.order && !t.strong) { const ps = words.filter((w) => OF.get(w)?.has("product")); if (ps.length && ps.every((w) => ITEMISH.has(w))) t.itemOfOrder = true; } // "Order Item Id" is a line of an order, not a product
  { const ps = words.filter((w) => OF.get(w)?.has("product")); t.itemOnly = ps.length > 0 && ps.every((w) => ITEMISH.has(w)); } // "item" alone: the line of an order as much as the product
  t.realProduct = t.product; // product words that say a product on their own, before "reference" and "model" are added
  if (!t.order) t.product += t.weakp;
  if (t.order && t.product && !t.itemOfOrder) t.mixed = true; // "OrderRowBarcode": a word of the order and a word of the product in one name: which of the two it is is not clear
  return t;
}

/**
 * Dates written without separators ("20260907", "202609071530", "20260907153045") in a column whose name is a date: rewritten in the rows as
 * "2026-09-07 15:30:45" (the rows are changed). Only when nearly every cell of the column is one, and the name says date: a column of 8-digit
 * order numbers is not touched. Returns [{ column, form, sample, as }] for the sentence in the reading.
 */
function compactDates(header, rows) {
  const out = [], RE = /^((?:19|20)\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:([01]\d|2[0-3])([0-5]\d)([0-5]\d)?)?$/;
  header.forEach((h, i) => {
    const t = tagsOf(h);
    if (!(t.when || t.ctxt || t.second || t.soft) || t.money || t.qty) return;
    let n = 0, ok = 0, form = null;
    for (const r of rows) {
      const c = (r.cells[i] ?? "").trim();
      if (c === "") continue;
      n++;
      const m = RE.exec(c);
      if (m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDate() === +m[3]) { ok++; form = form ?? c.length; }
    }
    if (n < 2 || ok / n < 0.9) return;
    let sample = null, as = null;
    for (const r of rows) {
      const c = (r.cells[i] ?? "").trim(), m = RE.exec(c);
      if (!m) continue;
      const day = `${m[1]}-${m[2]}-${m[3]}`, iso = m[4] === undefined ? day : `${day} ${m[4]}:${m[5]}${m[6] === undefined ? "" : ":" + m[6]}`;
      if (sample === null) { sample = c; as = iso; }
      r.cells[i] = iso;
    }
    out.push({ column: h, form: form === 8 ? "YYYYMMDD" : form === 12 ? "YYYYMMDDhhmm" : form === 14 ? "YYYYMMDDhhmmss" : "dates without separators", sample, as });
  });
  return out;
}

const CODE_WORDS = new Set(W(`code cod codigo codice kode kodu 코드 コード 编码 代码 key`)), NUMBER_WORDS = new Set(W(`no nr num number numero nummer nomor 번호 番号 编号 号码 号`));
const ID_ONLY = new Set([...CODE_WORDS, ...NUMBER_WORDS, "id", "ids"]);
const DATE_WORDS = new Set(W(`date dates datum fecha data tanggal tgl tarih 일자 날짜 日付 日期`)), CLOCK_WORDS = new Set(W(`time times uhrzeit zeit waktu jam saat 시각 시간 時刻 時間 时间`));
// ---- what a name says about each field, 0 to 1 (0: the name rules it out)
function nameScores(t) {
  const none = t.money || (t.moneyw && !t.id) || t.attr; // "sales order id" is an id; "sales" alone is money
  const s = { order: 0, sku: 0, qty: 0, time: 0, wave: 0, size: 0 };
  const idish = t.id > 0 || (!t.name && t.words.length <= 2);
  if (t.when && !t.money && !(t.moneyw && !t.id)) s.time = 0.8 + (t.ctx ? 0.1 : 0) - (t.second ? 0.4 : 0) - (t.words.length === 1 && t.words[0] === "at" ? 0.3 : 0);
  else if (t.order && !none && !t.qty && !t.when && !t.product && !t.second) s.order = t.name && !t.id ? 0.55 : 0.85;
  if (t.qty && !t.money && !t.id) s.qty = t.notqty ? 0.35 : t.unit || t.uom ? 0.5 : 0.9; // "Quantity Available", "Returned Qty": a quantity of something else than what was ordered // "Quantity Unit" is the unit of measure
  else if (t.unit && !t.money && !t.attr && !t.product && !t.order && !t.id && t.words.length <= 2) s.qty = 0.55;
  // "Channel SKU", "Seller SKU": a word like that says whose, the SKU still says what
  if (t.product && !(t.money || (t.moneyw && !t.id) || (t.attr && !t.strong)) && !t.qty && !t.when && !t.size && !t.itemOfOrder) s.sku = t.strong ? 0.98 : t.id ? 0.88 : t.name ? 0.58 : 0.75;
  if (s.order && t.line) s.order = 0.35; // "OrderRowNumber": the number of a line of the order
  if (s.time && t.soft) s.time -= 0.25; // "Invoice Date": the order's date in some files and the invoice's in others: read when it is the best there is, and said
  if (s.sku && !t.realProduct) s.sku = Math.min(s.sku, 0.45); // only "reference" or "model" says product ("Expense Reference ID"): a candidate to ask about, never read over a column that names a product
  if (s.sku && t.mixed) s.sku *= 0.8;
  if (s.sku && t.line && !t.strong && t.itemOnly) s.sku = Math.min(s.sku, 0.35); // "LineItemId", "Position": the number of a line, not what is on it: a candidate to ask about
  if (s.sku && t.itemOnly) s.sku *= 0.9; // "lineItems.id" is the id of the line; "productId" is the product
  if (!s.sku && t.name && !t.id && !t.money && !t.moneyw && !t.attr && !t.order && !t.when && !t.qty && !t.size) s.sku = 0.4; // a name or a description: a candidate to ask about, never read on its own
  if (!s.time && t.ctxt && !t.when && !t.second && !none && !t.qty && !t.product && !t.order) s.time = 0.6;
  if (!s.order && t.doc && !none && !t.when && !t.qty && !t.product) s.order = 0.45; // a candidate to ask about
  if (t.id > 0 && !none && !t.product && !t.qty && !t.when && !t.size && !t.order && !t.name && !t.second && t.words.length <= 4) { // an id of something unnamed ("assignment_id"): a candidate to ask about
    if (t.words.some((w) => CODE_WORDS.has(w))) { if (!s.sku) s.sku = 0.35; } else if (!s.order) s.order = 0.35;
  }
  const idOnly = t.words.length > 0 && t.words.every((w) => ID_ONLY.has(w)); // "id", "Code", "No.": no kind named; a candidate to ask about, never read on its own
  if (idOnly && !none) {
    if (!s.sku && (t.words.some((w) => CODE_WORDS.has(w)) || t.words.includes("id") || t.words.includes("ids"))) s.sku = 0.4;
    if (!s.order && (t.words.some((w) => NUMBER_WORDS.has(w)) || t.words.includes("id") || t.words.includes("ids"))) s.order = 0.4;
  }
  if (t.size && !t.money && !t.qty && !t.when) s.size = 0.9;
  if (t.wave && !t.money && !t.when) s.wave = 0.9;
  if (t.order && t.id === 0 && t.name === 0 && s.order > 0 && !idish) s.order = 0.7;
  return s;
}

// ---- what a name says in a file of "product, place": the product, the place, the quantity in stock
const META = new Set(W(`type typ tipo class category categories status state group priority prio rank ranking rang blocked block movement capacity kapazitat zone`));
function locationScores(t) {
  const b = nameScores(t), s = { order: 0, sku: b.sku, size: 0, qty: 0, time: 0, wave: 0, place: 0 };
  const placeWord = t.place > 0 || t.locw > 0, wh = t.wh > 0;
  if (placeWord) s.sku = 0; // "Product Location"
  if ((t.qty > 0 || t.stockq > 0) && !t.money && !t.moneyw && !placeWord && !t.when) s.qty = t.lnot ? 0.35 : t.avail ? 0.75 : t.unit || t.uom ? 0.5 : t.qty ? 0.9 : 0.8; // "Quantity On Hand", "Available Quantity", "Min. Qty.", "Counted"
  else if (t.unit && !t.money && !t.product && !placeWord && t.words.length <= 2) s.qty = 0.5;
  if (t.place > 0) s.place = 0.95; else if (t.locw > 0) s.place = wh ? 0.55 : 0.7; // "Pozice ve skladu" (position in the warehouse) is a place, "Warehouse location" may be the warehouse: the cells say // "Bin", "Lagerplatz", "库位" say a place; "Location" may be the warehouse
  if (s.place) {
    if (t.words.some((w) => META.has(w))) s.place = Math.min(s.place, 0.3); // "Bin Type Code", "Zone Code", "Location Status"
    if (t.words.some((w) => !OF.has(w) && !/^\d+$/.test(w))) s.place -= 0.1; // a word nobody knows beside it ("Bin Rankin")
    if (t.id) s.place += 0.02;
    if (t.qty || t.when || t.money) s.place = Math.min(s.place, 0.3);
  }
  return s;
}
const PROFILES = {
  orders: { fields: ["order", "sku", "size", "qty", "time", "wave"], required: ["order", "sku"], scores: nameScores },
  locations: { fields: ["sku", "place", "qty"], required: ["sku", "place"], scores: locationScores },
};

// ---- what the cells say
function stats(rows, i, when) {
  let n = 0, whole = 0, small = 0, numeric = 0, date = 0, dateOnly = 0, clock = 0, adjacent = 0, prev = null, long = 0, revisit = 0, codeLike = 0, spaced = 0, digit = 0;
  const distinct = new Set(), samples = [];
  for (const r of rows) {
    const c = (r.cells[i] ?? "").trim();
    if (c === "") continue;
    n++;
    if (/^[+-]?\d+([.,]\d+)?$/.test(c)) { numeric++; const v = Number(c.replace(",", ".")); if (Number.isInteger(v)) { whole++; if (v >= 1 && v <= 1000) small++; } }
    const w = when(c);
    if (w.kind === "date") { date++; if (w.clock === null) dateOnly++; } else if (w.kind === "clock") clock++;
    if (c === prev) adjacent++; else if (distinct.has(c)) revisit++; // seen before, but not in the row above: an order number does not come back after others
    prev = c; distinct.add(c); if (c.length > 40) long++;
    if (samples.length < 2 && !samples.includes(c)) samples.push(c.length > 28 ? c.slice(0, 27) + "…" : c);
    if (/^(?=.*\d)[A-Za-z0-9][A-Za-z0-9._\/#-]*$/.test(c) && !w.kind) codeLike++; // one word with a digit in it: a code ("TB-792", "100034")
    if (/\s/.test(c)) spaced++;
    if (/\d/.test(c)) digit++;
  }
  const f = (x) => (n ? x / n : 0);
  return { n, fill: rows.length ? n / rows.length : 0, whole: f(whole), small: f(small), numeric: f(numeric), date: f(date), dateOnly: f(dateOnly), clock: f(clock), adjacent: f(adjacent), revisit: f(revisit), distinct: f(distinct.size), long: f(long), codeLike: f(codeLike), spaced: f(spaced), digit: f(digit), samples };
}
// Does the content fit the field? 1 fits, 0 does not.
function fit(field, st) {
  if (!st.n) return 0;
  switch (field) {
    case "qty": return st.numeric >= 0.95 ? (st.small >= 0.9 ? 1 : st.small >= 0.6 ? 0.8 : 0.35) : 0.1;
    case "time": return st.date + st.clock >= 0.9 ? 1 : st.date + st.clock >= 0.5 ? 0.6 : 0.1;
    case "order": return st.date + st.clock > 0.8 || (st.numeric > 0.9 && st.whole < 0.5) || (st.numeric >= 0.9 && st.small >= 0.9 && st.revisit > 0.1 && st.adjacent < 0.4) ? 0.2 : st.long > 0.5 ? 0.3 : 1;
    case "sku": return st.date + st.clock > 0.8 ? 0.15 : st.long > 0.5 ? 0.6 : 1;
    case "place": return st.date + st.clock > 0.8 || (st.numeric > 0.9 && st.small >= 0.9 && st.whole > 0.9 && st.distinct < 0.3) ? 0.2 : st.distinct * st.n <= 1 && st.n > 1 ? 0.6 : st.long > 0.5 ? 0.4 : 1; // dates and quantities are no places; one value in every row is the warehouse
    default: return 1;
  }
}

// One candidate of an ask: the column, why it is one, and one or two values from its cells (the question shows them next to the name).
const cand_ = (header, cells, i, why) => ({ column: header[i], why, samples: cells[i].samples });
const LABEL = { order: "order number", sku: "product", size: "size", qty: "quantity", time: "time", wave: "wave", place: "place" };

/**
 * header: the header cells; rows: [{ cells }] (a sample is enough: the first few thousand); options.chosen: the caller's own { field: header };
 * options.known: { field: [indexes] } the columns an exact alias list found, best first (names the file's own makers use).
 * options.when: a cell reader like csv.when (ours when absent).
 */
function readColumns(header, rows, { chosen = {}, known = {}, when, profile = "orders" } = {}) {
  const P = PROFILES[profile], FIELDS = P.fields, REQUIRED = P.required;
  const sample = rows.slice(0, 3000), read = when ?? (() => ({ kind: null })), at = {}, how = {}, ask = [], seen = [], errors = [];
  for (const k of Object.keys(chosen)) if (!(k in LABEL) && k !== "clock") throw Error(`columns: unknown field "${k}" (fields: ${Object.keys(LABEL).join(", ")})`);
  const tags = header.map(tagsOf), cells = header.map((_, i) => stats(sample, i, read)), cand = Object.fromEntries(Object.keys(LABEL).map((f) => [f, []]));
  header.forEach((h, i) => {
    const sc = P.scores(tags[i]);
    for (const f of FIELDS) {
      const kn = (known[f] ?? []).indexOf(i);
      let name = kn >= 0 ? 1 - kn * 0.001 : sc[f];
      if (f === "qty" && name <= 0 && sample.length && tags[i].words.length && tags[i].words.every((w) => NUMBER_WORDS.has(w)) && cells[i].numeric >= 0.95 && cells[i].small >= 0.9 && cells[i].distinct < 0.9) name = 0.4; // "num": small whole numbers that repeat
      if (name <= 0) continue;
      const m = kn >= 0 || !sample.length ? 1 : fit(f, cells[i]);
      cand[f].push({ i, column: h, name, fit: m, score: name * (kn >= 0 ? 1 : 0.35 + 0.65 * m), known: kn >= 0 });
    }
  });
  const taken = new Set(), notes = []; // notes: what was read on a doubt that is not worth a question; they go into the reading line and the warnings, so that nothing is silent
  const candOf = (i, why) => cand_(header, cells, i, why);
  // Two columns with the same cells in nearly every row (a name and its copy as a description) give one answer whichever is read: they are not rivals.
  const sameCells = (i, j) => { let n = 0, same = 0; for (const r of sample) { const a = (r.cells[i] ?? "").trim(), b = (r.cells[j] ?? "").trim(); if (a === "" && b === "") continue; n++; if (a === b) same++; } return n >= 5 && same / n >= 0.95; }; // a few rows prove nothing: two cells the same in two rows are not the same column
  // The caller's own choice wins; it is not second-guessed.
  for (const [f, h] of Object.entries(chosen)) {
    if (f === "clock") continue;
    const i = header.indexOf(h);
    if (i < 0) throw Error(`columns: "${h}" is not in the header (${header.join(", ")})`);
    at[f] = i; how[f] = "asked"; taken.add(i);
  }
  // Date and time in two columns belong together: a column of dates without a clock time and a column of clock times without a date.
  let joined = null;
  const timeField = FIELDS.includes("time");
  const noClock = chosen.clock === null, partner = chosen.clock !== undefined && chosen.clock !== null ? header.indexOf(chosen.clock) : -1;
  const dateOnlyAt = (j) => cells[j].dateOnly >= 0.9, clockAt = (j) => cells[j].clock >= 0.9 && cells[j].date < 0.1;
  if (at.time !== undefined) { // the caller named the time column: a clock column beside a column of dates is still its other half, and the other way round
    if (!noClock && dateOnlyAt(at.time)) {
      const c = partner >= 0 ? partner : header.findIndex((_, j) => j !== at.time && !taken.has(j) && clockAt(j) && !tags[j].second);
      if (c >= 0) joined = { date: at.time, clock: c };
    } else if (!noClock && clockAt(at.time)) { // a clock time named alone: the date beside it must not be dropped without a word
      const ds = header.map((_, j) => j).filter((j) => j !== at.time && !taken.has(j) && dateOnlyAt(j) && !tags[j].second && nameScores(tags[j]).time > 0).map((j) => ({ j, v: nameScores(tags[j]).time })).sort((x, y) => y.v - x.v || x.j - y.j);
      if (ds.length === 1 || (ds.length > 1 && ds[0].v - ds[1].v >= 0.12)) joined = { date: ds[0].j, clock: at.time };
      else if (ds.length > 1) ask.push({ field: "time", label: "date", candidates: ds.filter((x) => ds[0].v - x.v < 0.12).map((x) => candOf(x.j, "it holds dates")), best: header[ds[0].j], option: { time: header[ds[0].j], clock: header[at.time] } });
    }
  } else if (timeField && !sample.length && !noClock) { // no cells to look at: a column that is only a date and a column that is only a clock time, by their names
    const only = (j, set) => tags[j].words.length > 0 && tags[j].words.every((w) => set.has(w)) && !taken.has(j), ds = header.map((_, j) => j).filter((j) => only(j, DATE_WORDS)), cs = header.map((_, j) => j).filter((j) => only(j, CLOCK_WORDS));
    if (ds.length === 1 && cs.length === 1) joined = { date: ds[0], clock: cs[0] };
  } else if (timeField && !header.some((_, j) => cells[j].date - cells[j].dateOnly >= 0.5)) { // a column with date and clock together needs no partner
    const ds = header.map((_, j) => j).filter((j) => dateOnlyAt(j) && !taken.has(j)), cs = header.map((_, j) => j).filter((j) => clockAt(j) && !taken.has(j));
    if (ds.length && cs.length && !noClock) {
      const rank = (list, f) => list.map((j) => ({ j, v: (nameScores(tags[j])[f] || 0) - (tags[j].second ? 0.4 : 0) })).sort((x, y) => y.v - x.v || x.j - y.j);
      const D = rank(ds, "time"), C = partner >= 0 ? [{ j: partner, v: 1 }] : rank(cs, "time");
      if (D.length > 1 && D[0].v - D[1].v < 0.12) ask.push({ field: "time", label: "date", candidates: D.filter((x) => D[0].v - x.v < 0.12).map((x) => candOf(x.j, "it holds dates")), best: header[D[0].j], option: { time: header[D[0].j] } });
      else joined = { date: D[0].j, clock: C[0].j };
    }
  }
  if (joined) { at.time = joined.date; taken.add(joined.date); taken.add(joined.clock); how.time = chosen.time !== undefined ? "asked" : "name and cells"; }
  // The rest, best scores first, a column serving one field only. A field with two close candidates is not decided: it is asked.
  const order = FIELDS.filter((f) => at[f] === undefined && !(f === "time" && ask.some((a) => a.field === "time")));
  const best = (f) => cand[f].filter((c) => !taken.has(c.i)).sort((a, b) => b.score - a.score || a.i - b.i);
  const decided = [];
  for (let round = 0; round < order.length; round++) {
    // the field whose best candidate is strongest goes first, so that a column goes to the field it fits best
    const open = order.filter((f) => !decided.includes(f)).map((f) => ({ f, list: best(f) })).filter((x) => x.list.length).sort((a, b) => b.list[0].score - a.list[0].score);
    if (!open.length) break;
    const { f, list } = open[0], top = list[0], second = list[1];
    decided.push(f);
    if (top.name >= 0.5 && top.fit < 0.5 && !top.known) { // the name says it, the cells do not: say so instead of choosing
      ask.push({ field: f, label: LABEL[f], candidates: [candOf(top.i, `${why(top)}, but its cells do not look like ${LABEL[f]}s`)], best: top.column, option: { [f]: top.column } });
      continue;
    }
    if (top.score < 0.5) continue; // too weak to read; said under "seen" below
    const twin = (c) => sameCells(top.i, c.i); // a name and its copy: the same answer in this file, whichever is read
    const rival = !top.known && list.some((c) => c !== top && c.score >= 0.5 && top.score - c.score < 0.08 && !twin(c)); // names the reader knows go by their order in its list, and the other is named under "seen"
    if (rival && profile === "locations" && f === "sku") { // two columns that name a product (a barcode and an article number): the order file will say which one fits; the join with it tries both
      const others = list.filter((c) => c !== top && c.score >= 0.5 && top.score - c.score < 0.08 && !twin(c));
      notes.push(`Two columns hold a product: ${[top, ...others].map((c) => `"${c.column}"`).join(" and ")}. "${top.column}" is read; if your orders name products by ${others.map((c) => `"${c.column}"`).join(" or ")}, say so with ${columnsSetting({ sku: others[0].column })} (the join with your order file says which one fits).`);
      at[f] = top.i; taken.add(top.i); how[f] = "name";
      continue;
    }
    if (rival) {
      ask.push({ field: f, label: LABEL[f], candidates: list.filter((c) => c.score >= 0.5 && top.score - c.score < 0.08 && (c === top || !twin(c))).map((c) => candOf(c.i, why(c))), best: top.column, option: { [f]: top.column } });
      continue;
    }
    if (f === "time" || f === "qty") for (const c of list) if (c !== top && !top.known && c.score >= 0.5 && top.score - c.score < 0.08 && twin(c)) notes.push(`"${c.column}" holds the same values as "${top.column}" in this file, so it makes no difference here which of the two is the ${LABEL[f]}.`); // different things in other files: said
    at[f] = top.i; taken.add(top.i); how[f] = top.known ? "name" : top.fit >= 0.99 ? "name and cells" : "name";
  }
  if (at.time !== undefined && !joined && chosen.time === undefined && cells[at.time].dateOnly >= 0.9) { // a date column won, but another time column holds the date with the clock
    const sameDay = (j) => { let n = 0, same = 0; for (const r of sample) { const a = read((r.cells[at.time] ?? "").trim()).day, b = read((r.cells[j] ?? "").trim()).day; if (a && b) { n++; if (a === b) same++; } } return n > 0 && same / n >= 0.9; };
    const full = cand.time.filter((c) => c.i !== at.time && !taken.has(c.i) && !tags[c.i].second && c.name >= 0.5 && cells[c.i].date >= 0.9 && cells[c.i].dateOnly < 0.1 && cells[c.i].n >= 0.9 * cells[at.time].n && sameDay(c.i)).sort((a, b) => b.score - a.score)[0];
    if (full) { taken.delete(at.time); at.time = full.i; taken.add(full.i); how.time = "name and cells"; }
  }
  // A quantity column that is only weakly named and not read: asked, since without it every row counts as one unit.
  if (at.qty === undefined && !ask.some((a) => a.field === "qty")) {
    const weak = best("qty").filter((c) => c.score >= 0.35 && c.score < 0.5);
    if (weak.length) ask.push({ field: "qty", label: LABEL.qty, candidates: weak.slice(0, 3).map((c) => candOf(c.i, "its cells are small whole numbers")), best: weak[0].column, option: { qty: weak[0].column } });
  }
  const dateCols = (skip) => header.map((_, j) => j).filter((j) => !skip.has(j) && cells[j].date >= 0.9 && cells[j].n >= 0.5 * sample.length);
  if (timeField && at.time === undefined && !joined && !ask.some((a) => a.field === "time")) {
    // Only a planned, delivery, due or payment date is there: it is a candidate; one alone is used, with a sentence saying what it is.
    const only = best("time").filter((c) => c.name >= 0.3 && c.name < 0.5 && c.fit >= 0.9 && cells[c.i].date >= 0.9);
    if (only.length === 1) { at.time = only[0].i; taken.add(only[0].i); how.time = "name"; notes.push(`No column names the date of the order. "${only[0].column}" (a delivery, planned, due or payment date) is the only date in the file and is used as the time orders come in. If they came in on another date, name that column with ${columnsSetting({ time: "<header>" })}.`); }
    else if (only.length > 1) ask.push({ field: "time", label: LABEL.time, candidates: only.slice(0, 3).map((c) => candOf(c.i, "it holds dates, but its name says delivery, planned, due or payment")), best: only[0].column, option: { time: only[0].column } });
  }
  if (timeField && at.time !== undefined && !joined && how.time !== "asked") {
    const t = tags[at.time], others = dateCols(new Set([at.time, ...Object.values(at)]));
    if (t.soft) notes.push(`"${header[at.time]}" is read as the time orders come in, but it is the date of an invoice, which may differ from the date of the order.`);
    else if (!(known.time ?? []).includes(at.time) && !t.ctx && !t.ctxt && !notes.length && others.length) notes.push(`"${header[at.time]}" is read as the time orders come in; ${others.slice(0, 3).map((j) => `"${header[j]}"`).join(", ")} ${others.length === 1 ? "is" : "are"} also ${others.length === 1 ? "a date" : "dates"} in the file and not used. If orders came in on ${others.length === 1 ? "that date" : "one of them"}, say so with ${columnsSetting({ time: header[others[0]] })}.`);
  }
  // Columns that could be the order number or the product by their cells alone, best first (a question's candidates, never a reading):
  // an order number repeats in neighbouring rows, does not come back after other orders, and is not a name with spaces; a product is a code or a name that
  // changes inside an order (a customer or a date is the same on every row of an order), is not a small number, a price or a date.
  const usable = (j) => !taken.has(j) && !used0.has(j) && cells[j].n >= 2 && cells[j].fill >= 0.8 && cells[j].date + cells[j].clock < 0.5;
  const used0 = new Set(Object.values(at));
  const orderByCells = (j) => {
    const st = cells[j];
    if (!usable(j) || st.adjacent < 0.15 || st.distinct >= 0.95 || st.digit < 0.6) return 0; // an order number has digits in it: a status or a country does not
    let s = 0.5 * st.adjacent + 0.2 * (1 - st.revisit) + 0.3 * st.distinct;
    if (st.spaced >= 0.5) s *= 0.5; // a name with spaces (a customer), not a number
    if (st.numeric >= 0.9 && st.small >= 0.9 && st.revisit > 0.1) s *= 0.5; // small numbers coming back: a quantity
    return s;
  };
  const orderGuess = at.order ?? header.map((_, j) => ({ j, s: orderByCells(j) })).sort((x, y) => y.s - x.s || x.j - y.j).find((x) => x.s >= 0.3)?.j;
  const variesIn = (j) => { // share of the orders with several rows in which column j changes
    if (orderGuess === undefined || orderGuess === j) return null;
    const by = new Map();
    for (const r of sample) { const o = (r.cells[orderGuess] ?? "").trim(); if (o === "") continue; if (!by.has(o)) by.set(o, []); by.get(o).push((r.cells[j] ?? "").trim()); }
    const multi = [...by.values()].filter((v) => v.length >= 2);
    return multi.length ? multi.filter((v) => new Set(v).size > 1).length / multi.length : null;
  };
  const productByCells = (j) => {
    const st = cells[j];
    if (!usable(j) || j === orderGuess || (st.distinct * st.n <= 1 && st.n > 1)) return 0;
    if (st.numeric >= 0.9 && (st.small >= 0.9 || st.whole < 0.9)) return 0; // a quantity, a price
    let s = st.long > 0.5 ? 0.15 : st.codeLike >= 0.8 ? 0.7 : st.spaced >= 0.5 ? 0.4 : 0.3;
    const v = variesIn(j);
    if (v !== null) s *= 0.3 + 0.7 * v;
    return s;
  };
  // a place: codes with digits, not a date and not a quantity, several of them different; a warehouse is one or two values in every row
  const placeByCells = (j) => {
    const st = cells[j];
    if (!usable(j) || j === at.sku || st.digit < 0.8 || st.spaced >= 0.5 || st.long > 0.3 || st.distinct < 0.1 || (st.numeric >= 0.9 && st.small >= 0.9)) return 0;
    return st.codeLike >= 0.8 ? 0.6 : 0.4;
  };
  // a customer id, a country or a note repeats in neighbouring rows too and is no order number: left out of the question when another column could be (never when it is the only one)
  const cellCandidates = (f) => {
    if (f !== "order" && f !== "sku" && f !== "place") return [];
    const score = f === "order" ? orderByCells : f === "place" ? placeByCells : productByCells;
    return header.map((_, j) => ({ j, s: score(j) })).filter((x) => x.s >= 0.3).filter((x, _, all) => !(f === "order" && tags[x.j].attr && all.some((y) => !tags[y.j].attr))).sort((x, y) => y.s - x.s || x.j - y.j).slice(0, 3).map((x) => ({
      i: x.j, why: f === "order" ? "its cells repeat in neighbouring rows, as an order number does" : f === "place" ? "its cells are codes with numbers in them, as a place is written" : cells[x.j].codeLike >= 0.8 ? "its cells are codes that change from row to row of an order" : "its cells change from row to row of an order" }));
  };
  // What is not read: a field the engine needs, and the columns that looked as if they mattered.
  for (const f of REQUIRED) if (at[f] === undefined && !ask.some((a) => a.field === f)) {
    // The names that come closest, then the columns whose cells look like it. Cells only ever add to a question; they never choose.
    const near = best(f).filter((c) => c.score >= 0.3).slice(0, 3).map((c) => candOf(c.i, why(c)));
    const byCells = cellCandidates(f).filter((c) => !near.some((x) => x.column === header[c.i])).map((c) => candOf(c.i, c.why));
    const list = [...near, ...byCells].slice(0, 3);
    ask.push({ field: f, label: LABEL[f], candidates: list, best: list[0]?.column ?? null, option: list.length ? { [f]: list[0].column } : null });
  }
  const used = new Set([...Object.values(at), ...(joined ? [joined.date, joined.clock] : [])]);
  header.forEach((h, i) => {
    if (used.has(i) || !h) return;
    const t = tags[i], reasons = [];
    if (profile === "locations") { // what could be the product, the place or the quantity and was not used
      if ((t.qty || t.stockq) && !t.money) reasons.push("a quantity");
      if (t.product && !t.attr && !t.money && !t.qty && !t.when && !t.place && !t.locw) reasons.push("a product");
      if ((t.place || t.locw) && !t.wh) reasons.push("a place");
      if (reasons.length) seen.push({ column: h, why: `looks like ${reasons.join(" or ")}` });
      return;
    }
    if (t.when && !t.money) reasons.push("a date or time");
    if (t.qty && !t.money) reasons.push("a quantity");
    if (t.order && !t.when && !t.money && !t.moneyw && !t.attr) reasons.push("an order number");
    if (t.product && !t.attr && !t.money && !t.qty && !t.when) reasons.push("a product");
    if (!reasons.length && at.qty === undefined && cells[i].numeric >= 0.95 && cells[i].small >= 0.9 && cells[i].distinct < 0.9 && !t.money && !t.attr) reasons.push("a quantity (small whole numbers)");
    if (!reasons.length && cells[i].date + cells[i].clock >= 0.9) reasons.push("a date or time");
    if (reasons.length) seen.push({ column: h, why: `looks like ${reasons.join(" or ")}` });
  });
  const rank = (x) => (/quantity/.test(x.why) ? 0 : /date or time/.test(x.why) ? 1 : /order number/.test(x.why) ? 2 : 3);
  seen.sort((a, b) => rank(a) - rank(b)); // what would change the answer most comes first
  const sorted = {}; for (const f of FIELDS) if (at[f] !== undefined) sorted[f] = at[f]; // the fields in the one order, whatever order they were decided in
  const reading = FIELDS.filter((f) => at[f] !== undefined).map((f) => ({ field: f, label: LABEL[f], column: f === "time" && joined ? `${header[joined.date]} + ${header[joined.clock]}` : header[at[f]], how: how[f] ?? "name" }));
  return { at: sorted, joined, reading, seen, ask, errors, notes };
}
const why = (c) => (c.known ? "its name is one this reader knows" : c.fit >= 0.99 ? "its name and its cells fit" : "its name fits");

/** One line for the top of an answer: what was read as what, and what was left alone. */
function readingSentence(r) {
  if (!r?.reading?.length) return "";
  const read = r.reading.map((x) => `${x.label} = "${x.column}"`).join(", ");
  const seen = r.seen?.length ? `; also in the file, not used: ${r.seen.slice(0, 6).map((s) => `"${s.column}" (${s.why})`).join(", ")}${r.seen.length > 6 ? `, and ${r.seen.length - 6} more` : ""}` : "";
  return `Your file was read as: ${read}${seen}.${r.notes?.length ? " " + r.notes.join(" ") : ""}`;
}
/** The question for a field that is not clear, in words, with the exact setting that answers it. */
function askSentence(a, cli = true) {
  const list = a.candidates.map((c) => `"${c.column}"${c.samples?.length ? ` (${c.samples.join(", ")})` : ""}`);
  const q = a.candidates.length > 1 ? `Is the ${a.label} in ${list.slice(0, -1).join(", ")} or ${list.at(-1)}?` : a.candidates.length === 1 ? `Is the ${a.label} in ${list[0]}?` : `Which column holds the ${a.label}?`;
  const how = a.option ? `${cli ? "Add" : "Set"} ${columnsSetting(a.option, cli)} to say so` : `Name it with ${columnsSetting({ [a.field]: "<header>" }, cli)}`;
  return `${q} ${how}.`;
}
/** The setting that names columns, as it is typed: on the command line one `--column "field=header"` for each (PowerShell 5.1 drops the quotes inside a JSON object); the page and the tool calls set the `columns` object. */
function columnsSetting(option, cli = true) {
  return cli ? Object.entries(option).map(([k, v]) => `--column "${k}=${v}"`).join(" ") : `columns {${Object.entries(option).map(([k, v]) => `"${k}": "${v}"`).join(", ")}}`;
}
/** A sentence of askSentence() without its instruction ("Add --column ... to say so."): for a caller that prints its own instruction under it (check_orders). */
const questionOf = (sentence) => String(sentence).replace(/ (?:Add|Name it with) --column .*$/, "");

// ---- Orders the file itself says are cancelled (lab/README.md, "Your orders") ----
// Three things say it, and only these (the third, a column of yes and no, is read below): a cancellation date that is filled ("Cancelled at", "취소일시") and a status whose value plainly means
// cancelled ("cancelled", "voided", "storniert", "취소완료"). A refund, a return ("반품") and a request not granted ("취소요청", "취소철회") do not.
const CANCEL_WORD = /cancel|annul|storn|void|anulad|anulac|취소|キャンセル|取消|取り消し/;
const TIME_WORD = /(^|[^a-z])(at|on|date|time|datum|dt|day|timestamp|am|le|fecha|data|data)([^a-z]|$)|일시|일자|일$|시각|시간|日|時/;
const NOT_A_MARK = /reason|request|why|note|grund|motivo|raison|사유|요청|철회|신청|fee|amount|total|price|금액|수수료|비용|quantity|qty|수량|\bby\b/;
const STATUS_WORD = /status|state|statut|estado|stato|zustand|상태|ステータス|状態|状态/;
const LINE_WORD = /claim|\bitem|\bline|클레임|품목|상품/; // the column speaks of one line of an order, whatever else the file writes once
const flat = (s) => fold(String(s)).replace(/[\s_\-./:()]+/g, "");
const CANCELLED_VALUES = new Set(["cancelled", "canceled", "cancel", "ordercancelled", "ordercanceled", "voided", "void", "wccancelled", "storniert", "storno", "annule", "annulee", "commandeannulee",
  "cancelado", "cancelada", "anulado", "anulada", "annullato", "cancellato", "geannuleerd", "취소", "취소완료", "주문취소", "취소됨", "전체취소", "취소처리완료", "취소완", "キャンセル", "キャンセル済み", "取消", "取消済み", "已取消", "已取消订单"].map(flat));
const TRUE_VALUES = new Set(["y", "yes", "true", "1", "x", "ja", "oui", "si", "예", "네"]);
// A column whose name plainly says cancelled and that holds nothing but yes or no ("Cancelled" = Y/N, TRUE/FALSE, 1/0, "취소여부" = 예/아니오): a mark where it says yes. One value
// outside these (a 2, a date, "n/a") and it is not a flag: a count of cancelled units, say, stays a count and marks nothing.
const FLAG_YES = new Set(["y", "yes", "true", "1", "예", "네"].map(flat)), FLAG_NO = new Set(["n", "no", "false", "0", "아니오", "아니요"].map(flat));
// 1 and 0 are also how many units were cancelled: they are a yes and a no only under a name that asks a yes or no and says nothing else ("Cancelled", "is_cancelled", "Cancelled flag",
// "취소여부"). "Cancelled Units" of 1 and 0 is a count, as it is with a 2 in it: read as a flag it took a whole line of five for the one that was cancelled.
const digit = (c) => c === "0" || c === "1";
const asksYesNo = (w) => w.replace(/[a-z]*(cancel|annul|storn|void|anulad|anulac)[a-z]*|취소|キャンセル|取消|取り消し/g, " ").replace(/\b(is|was|has|been|the|order|item|line|product|flag|mark|yn|y|n)\b|여부|유무|주문|상품|품목|완료|[\s?#]/g, "") === "";
const CANCEL_START = /(^|[^a-z])(cancel|annul|storn|anulad|anulac)|취소|キャンセル|取消|取り消し/;
const headerWords = (h) => fold(String(h)).replace(/[_\-./:()]+/g, " ");
const dateMark = (cell) => { const c = String(cell ?? "").trim(); return c !== "" && /\d/.test(c) && /[1-9]/.test(c); }; // "0000-00-00 00:00:00" is how Cafe24 writes "never"
/**
 * Which columns of a file say that an order is cancelled, and which rows they mark. chosen: undefined (find them), "none" (the visitor says there is none) or a
 * header (the visitor names the one). Returns { off, columns: [{ index, name, kind }], marks: Map(row -> column indices) }; a row is marked when one of the columns says so.
 */
function cancelColumns(header, rows, chosen) {
  const none = { off: true, columns: [], marks: new Map() };
  if (typeof chosen === "string" && /^(none|off|no|false)$/i.test(chosen.trim())) return none;
  const found = [];
  header.forEach((h, i) => {
    if (!h) return;
    if (typeof chosen === "string") { if (h === chosen) found.push({ index: i, name: h, kind: TIME_WORD.test(headerWords(h)) && CANCEL_WORD.test(headerWords(h)) ? "date" : "any" }); return; }
    const w = headerWords(h);
    if (NOT_A_MARK.test(w)) return;
    if (CANCEL_WORD.test(w) && TIME_WORD.test(w)) found.push({ index: i, name: h, kind: "date" });
    else if (STATUS_WORD.test(w) && !TIME_WORD.test(w.replace(STATUS_WORD, ""))) found.push({ index: i, name: h, kind: "status" });
    else if (CANCEL_START.test(w) && rows.some((r) => String(r.cells[i] ?? "").trim() !== "") && rows.every((r) => { const c = flat(r.cells[i] ?? ""); return c === "" || ((FLAG_YES.has(c) || FLAG_NO.has(c)) && (!digit(c) || asksYesNo(w))); })) found.push({ index: i, name: h, kind: "flag" });
  });
  const says = (kind, cell) => (kind === "date" ? dateMark(cell) : kind === "status" ? CANCELLED_VALUES.has(flat(cell)) : kind === "flag" ? FLAG_YES.has(flat(cell)) : dateMark(cell) || CANCELLED_VALUES.has(flat(cell)) || TRUE_VALUES.has(flat(cell)));
  const marks = new Map(), used = new Set();
  rows.forEach((r, row) => { for (const c of found) if (says(c.kind, r.cells[c.index])) { if (!marks.has(row)) marks.set(row, []); marks.get(row).push(c.index); used.add(c.index); } });
  return { off: false, columns: found.filter((c) => used.has(c.index)).map((c) => ({ ...c, line: LINE_WORD.test(headerWords(c.name)) })), marks };
}

/**
 * Does the file write an order's own fields (payment status, total, address) on one of its rows only, the other rows holding a product and nothing else? Shopify
 * does. Said by its names ("Lineitem sku") or by a column that is filled on exactly one row of every order, orders of several rows among them. A cancellation column
 * is no such witness when all it holds is cancellations. orders: arrays of row numbers.
 */
function orderFieldsOnce(header, cellsOf, orders, cancel) {
  if (header.some((h) => /^lineitem\b/i.test(h || ""))) return true;
  const several = orders.filter((o) => o.length > 1);
  if (!several.length) return false;
  const filled = (row, i) => (cellsOf[row][i] ?? "").trim() !== "";
  return header.some((h, i) => h && orders.every((o) => o.filter((row) => filled(row, i)).length === 1)
    && (!cancel.columns.some((c) => c.index === i) || orders.some((o) => o.some((row) => filled(row, i) && !cancel.marks.has(row)))));
}

module.exports = { cancelColumns, orderFieldsOnce, compactDates, readColumns, readingSentence, askSentence, columnsSetting, questionOf, tagsOf, nameScores, wordsOf };
