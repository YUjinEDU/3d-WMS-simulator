# Where a product stands today: what a visitor can give us for "Which products should I move?"

2026-12-27. Research only, no code. The third answer of [../product.md](../product.md) ("Moves") needs to know where
each product stands now. This page asks: what files say that, how the place codes are written, which public data
has orders and places of the same products, how others answer the question, and what an owner would do with it.
The table beside the page is [locations.csv](locations.csv) (77 rows, one per file layout).

**In short**

- 77 file layouts from 56 systems in 20 languages (34 English headers, 43 in 19 other languages). In **none** of them
  is there an order or a pick. 60 carry a quantity; 17 are lists of places only. Orders and places always live in two files.
- Place codes are written in about ten ways. The commonest (35 of 78 printed examples) is two to four fields joined
  by hyphens (`A-01-01`, `01-02-1`, `A-5`). A program can see *how many fields* from a few codes. It cannot see
  *which field is the aisle*, and in 4 of 7 public code sets the digits are fused (like `482915` or `07A03012`) so even the
  field boundaries are invisible. One question settles it (section 2).
- Public data with real orders and places of the same products and a usable licence is almost absent (section 3).
  Nothing public has a before/after of a move. Every public result, ours included, would be a computed replay.
- No measured field study of the usual advice was found. Savings numbers are simulation, replay on real orders, or
  vendor claims (section 4). The best honest promise is "a computed estimate on your own orders", and it has to name the
  baseline (your current layout, not a random one).
- 48 posts of small owners: **0** ask for a short list of moves. 17 of 48 ask only "where is it?" or "put the shelf on the pick
  list", and 40 of 48 ask for neither moves, a plan nor a rule (section 5). This is the weakest point of the "ten moves" idea and it is stated in section 7.

## 1. What such files look like

**How the 77 were found.** Four search passes (English systems and shop software; German, French, Spanish, Portuguese,
Italian, Dutch, Polish, Czech, Nordic, Turkish, Russian, Korean, Japanese, Chinese, Vietnamese, Indonesian, Thai help
pages; GitHub sample files). For each I re-fetched the source page on 2026-12-27 and a script checked that every header
cell of the row appears in the page text.

| Evidence | Rows |
|---|---|
| every header cell found in the page text | 56 |
| most (at least 60 %) cells found | 8 |
| cells not found by the script (page built by script, or header typed from a table of the page) | 10 |
| page could not be re-read (403, 404 or timeout: Blue21, Bling, OTO) | 3 |

**Weak points of this table, said first.**

- **Not one real exported customer file was opened.** Of the 77 headers, 9 were copied by a script from a file (a CSV or
  XLSX template or sample on the vendor's site or in a public repository); the other 68 are headers printed on a help page,
  in a table, or in source code that writes them. The column `header_check` says which rows the script confirmed.
- 14 rows are marked "partial": the header was put together from page text and is not the literal header row.
- The table has no third-party data rows. Place codes in it are the examples printed on the vendor page or invented by
  the page's own sample; where the scout wrote one in the same pattern, the cell says so.
- One system has at most three rows. Language count is by header text: nine rows on non-English pages have English
  or technical column names (weclapp, Billbee import, SmartPack, Lagersystem.dk, Finago, Upgates, an Odoo guide in French,
  two course repos in Chinese) and are counted as English.
- The sample is of **systems that publish an import page**. Companies with a bespoke sheet are not in it.

**What the rows say.**

| Question | Result (of 77) |
|---|---|
| One row is a product in a bin (with or without a lot) | 46 |
| One row is a product with the position as a field or text (a "shelf" box, or one column per warehouse) | 13 |
| One row is a place only (a place master: code, zone, capacity, priority) | 12 |
| One row is a lot in a bin (put-away, stock by lot) | 5 |
| A bin with products but no quantity (assignment) | 1 |
| Ties a product to a place or a warehouse (the rest are place lists) | 65, of which some name only a warehouse or a stock place, not a bin (`Omie`, `WindDoc`, `Complaia`) |
| Has a quantity | 60 |
| Has an order number or a pick | **0** |
| Has a coordinate | 2 (shelf centre in a table of a course repository; shelf x and z in a small stock app); a grid row and column index in 1 (Pixa Software) |
| Has a pick-order rank (a sequence, not a position) | 5 or more (ShipHero priority, Extensiv wave pick order, Business Central bin ranking, Xentral "Reihenfolge", Comarch "Priorytet pobrania") |

Reading: the visitor's location file will almost always be a list "product, place, maybe quantity". It does **not**
tell where the place is. Orders must come from a second file (the order file we already read). Distance comes from the
warehouse form (aisle count, length, where the pick-up point is) plus a reading of the code. Where a coordinate
exists it is on a separate sheet of places, not in the stock list.

**A few rows, one per language group** (full set in [locations.csv](locations.csv)):

| System (language) | Header as printed | Place as printed | One row is |
|---|---|---|---|
| JTL-Ameise (de) | `Artikelnummer;Lagerplatz;Anzahl` | `01-02-1` | product x bin, quantity |
| Picqer (nl), product file | `Productcode, Naam, Voorraadlocatie Hoofdmagazijn` | n/a | product, one place per warehouse |
| Picqer (nl), place file | `Naam, Bovenliggende locatie, Tijdelijke locatie, Bulklocatie, Locatietype, Exclusieve locatie` | `A`, `A.1` (child of `A`) | place master with a parent place |
| Comarch WMS (pl) | `Kod położenia, Kod artykułu, Kod grupy artykułów` | n/a | place x product, no quantity |
| Studio WMS.net (pl) | `ADRES; RZAD; REGAL; POZIOM; TYP; NOSNOSC_KG; STREFA; STATUS` | `A-00-1` | place master, row/rack/level are separate columns |
| Shoptet (cs), abridged | `Stav skladu / ... / Reálný stav / Pozice ve skladu` | `R2/P10` | product, position as text |
| Etibas (tr) | `Ürün Id / Kod / Barkod, Ürün Adı, Depo, Raf, Adet, ...` | n/a | product x shelf, quantity |
| МойСклад (ru) | `Наименование, Код, Артикул, Срок годности, Склад, ..., Ячейка, Количество` | n/a | product x cell, quantity |
| 이지어드민 EZADMIN (ko) | `상품코드/바코드, 유통기한, 수량, 로트번호, 제조번호, 로케이션, 메모` | `A-01-01` | product x location x lot, quantity |
| AiR Logi (ja) | `ロケーション,品番,ロット,在庫区分,差分,...` | n/a | location x lot, count difference |
| 领星WMS (zh) | `客户代码, SKU, 库存属性, 库位编码, 库存数, ...` | n/a | owner x SKU x bin, quantity |
| Lumbo WMS (id) | `Kode Lokasi, Zona, Rak, Baris, Kapasitas, ...` | `A-01-A` | place master, zone-rack-row |
| Shopify (en), bin import | `Handle,Location,Bin name,On hand (current),On hand (new)` | `A-01`, `Aisle5-Rack3` | variant x location x bin |
| OpenBoxes (en), inventory template | `Product code,Product name,Lot number,Expiration date,Bin location,OB QOH,Physical QOH,Comment` (a template file of the project's repository) | `RM1-RACK1-SHELF1` | product x lot x bin, quantity |

(Headers are quoted as the source prints them; "..." marks a cut. No translation is given. The OpenBoxes header is
read from a template file of its repository; the rest are page text.)

## 2. How location codes are written

**What the printed examples look like** (78 distinct example codes from the 77 rows; shape = digit runs 9, capital runs A):

| Shape | Count | Example (as printed by the vendor) |
|---|---|---|
| Two to four fields, hyphen, letter + numbers (`A-9-9`, `A-9`, `A9-9`, `A9-9-9`) | 27 | `A-01-01`, `A-5`, `A1-06`, `A1-01-01` |
| Numbers only, hyphen (`9-9-9`, `9-9-9-9`, `9-9`) | 8 | `01-02-1`, `1-1-1-2` |
| Words with numbers (`Aisle5-Rack3`, `RM1-RACK1-SHELF1`, `Bin 1`, `Staging Bin 1`) | 17 | `Aisle5-Rack3`, `Rack-North-01` |
| Letter + number per field, five fields (`S1-Z1-G1-R12-E3`) | 3 | zone-aisle-bay-row-level, one letter names each field |
| Path with a slash (`WH/Stock/Fruits`, `R2/P10`) | 6 | tree of parent and child places |
| A name only (`PADRAO`, `Scaffale A`, `A`) | 5 | no structure at all |
| Dotted (`A.04.2`, `A.1`) | 2 | |
| Other (a single letter and number such as `A1`, `LT01`; `4-3`; `shelf-001`; two words in Korean or `def`) | 10 | |

The vendor guides agree on a few points, and they are advice, not measurement:

- Fields run **aisle - bay (position along the aisle) - level - position**, with a leading zone sometimes. Examples:
  `D-07-23-3-2` (Camcode), `02/01/3/C` (Supply Velocity), `A-03-12-2` (Docklify), `B.02.05.3.03` (Picqer), `1-A-03-01-04`
  (ShipOS). Dynamics 365 allows aisle/rack/shelf/bin up to 10 characters, Business Central up to 20.
- **Odd and even bays sit on opposite sides** of an aisle (ScanForce: odd left, even right; Picqer: odd right, even left;
  Docklify: odd left; Camcode: low numbers at the same end). So *which side is odd* is not fixed.
- **Level 1 is the floor** and counts up; 0 is avoided (Supply Velocity, ScanForce; Studio WMS.net lets 0 be the floor).
- **Serpentine** numbering (odds ascending along one side, evens descending along the other, Cleverence; or the numbers
  keep going in the picker's walking direction, TimeQeeper) is a variant. It breaks the odd/even-side rule.
- **Fixed width and leading zeros** (`01`, not `1`) so that the pick list sorts: Shopify, Veeqo, JTL ("comment
  fields must follow a traceable logical system"), Lumbo.

**A real worked example from our own data** ([data/footwear.json](../../data/footwear.json), 2,292 places, CC BY 4.0): ids are
`zone-bay-level+slot`, for instance `A-14-11`. A zone letter is one rack row, bays 13 to 26 and 1 to 10 (the gap is the
cross aisle). In all 15 zones that have both odd and even bays, **the odd bays lie on the lower-y face of the row and
the even ones on the higher-y face** (zone B: odd mean y = 32, even mean y = 90), and bay numbers rise as x falls. Three
zones have only one parity. So the odd/even rule of the guides is what a real plan looks like, and a program that knows
the rule can place a code on the floor. The Zenodo workbook 10469084 (catalogue row `rybickova` area) numbers its
positions 2, 4, 6 ... against 1, 3, 5 ... in the same way.

**How many codes does a program need to see the structure?** I took the place codes of seven public sets (five drawn from, two read by eye) and drew
2 to 300 distinct codes from the five at random (400 trials each, fixed seed). A sample "sees the scheme" if it contains every
field shape that at least 1 % of the codes have. Shapes only, not meaning.

| Set (shape shown with an invented look-alike; no real code is printed here) | Distinct codes | Sees the scheme with 2 / 10 / 30 / 100 codes | Field boundaries visible in the text? |
|---|---|---|---|
| Wholesale distributor (Georgia Tech dataset 3), 6 digits, like `482915` (invented) | 16,327 | 0 % / 2 % / 29 % / 89 % | **no**, fixed-width digits; 23 shapes |
| Picking-route sample (saci), like `B0203104` (invented) | 1,050 | 100 % / 100 % / 100 % / 100 % | no (letter plus fused digits); alley and cell are separate columns |
| Rybickova (Zenodo 14211836), like `07A03012` (invented) | 1,426 | 14 % / 52 % / 91 % / 100 % | no (aisle 01 to 20, letter, fused digits) |
| Fulfilment-layout project (tildawi), like `QX07C` (invented) | 65,856 | 100 % at every k | yes, letters and a 1 to 98 number |
| PLOS fabric warehouse, like `103204` and `94006` (invented) | 4,000 | 49 % / 99 % / 100 % / 100 % | no (fixed digits, two widths) |
| DaRA lab (Zenodo 10468175), like `R2.3.4.B` (invented) | 16 | not drawn | yes, dots |
| Our footwear plan, `A-14-11` | 2,292 | not drawn | yes, hyphens |

Reading: shape comes quickly when the code has delimiters or a clear letter/digit change (2 to 30 codes), and slowly
when it is a plain digit string (about 100 codes for the shape alone, and the gt3 codes then split differently
by position: 7, 10, 6, 10, 9, 6 distinct digits per position, with 54, 48 and 30 distinct two-digit values in the three
pairs, which looks like three fields of two digits, but nothing in the text says so). **Four of the seven sets
hide their field boundaries.** And even when the boundaries are visible, no sample says which field is the aisle:
that is not in the codes. A count of distinct values per field is a hint (a field with 20 values, in a room with
20 aisles, is the aisle; Rybickova has 20 aisles and a field 01 to 20), and I did not test the hint on more than these
sets.

**The one question.** Show the visitor the first code from their own file, written in boxes, and ask:

> "In `A-14-11`, which part is the **aisle**, which is the **position along the aisle**, which is the **level**, and are
> **odd numbers on the left or on the right** when you walk in from the door?"

That is three taps and a choice, and it comes after the warehouse form has already given the number of aisles. If the
field with that many values is the one tapped as the aisle, nothing else is needed. If they answer "I do not know", the
fallback is a place list with coordinates or a photo of the plan. I have not tried this question on a person.

## 3. Public data with both sides: orders and places of the same products

From [public-datasets.md](public-datasets.md) (277 rows; 56 begin with "yes" for both order lines and places, counting
only the non-duplicate rows). The catalogue labels 45 of the 56 as synthetic or generated: they come from the same kind
of model that would be tested and cannot say whether an answer is *right*. The rest are real, real-derived or
unconfirmed; those with a usable look are:

| Id in the catalogue | What it has | Licence | Real? | Use for a Moves test |
|---|---|---|---|---|
| `bartholdi3` | 2,079,011 picks in 106,090 orders, 16,326 place codes, one code per pick (`FROM_LOC`) | none stated; "acknowledge: courtesy of warehouse-science.com" outside the course | real, adapted by the authors | frequencies and pairs of a real wholesale mix: yes. Distance: **no** (no layout; the one figure is a proposed mezzanine). 45.6 % of SKUs sit in one place |
| `footwear` (ours) | 2,292 places from a CAD plan with x and y, real orders | CC BY 4.0 | orders real; **stock and assignment synthetic** | the only set where code and plan agree. Not independent of our model |
| `saci` | 5,000 lines, 1,050 SKUs, one place each with x and y in metres | MIT (repo file; the sample is not covered separately) | unconfirmed (tutorial) | a small replay with distance. 74 % of orders are one line |
| `r5-plos-fabric` | 42,343 lines, 6,038 orders, 4,000 SKUs, a place code and a Manhattan distance per SKU | CC BY 4.0 | the paper calls it historical; the profile is flat | a replay with a stated distance. Real not confirmed |
| `m-gvbb396xvm` | two years of a supermarket chain's baskets and a layout | CC BY 4.0 | real-derived baskets, sturdiness added at random | not opened; worth opening first |
| `slapstack-wepa` | about 400,000 orders over 89 days, a real layout of 19,512 grid places | MIT | real | pallets in block stacking, not manual picking |
| `dara` | 540 picks, 16 places, a lab | CC BY-NC 4.0 | real, staged | too small, and non-commercial |
| `dospinos`, `spr` | real orders, places and CAD plans | course use only | real | **not usable** |
| `swiggy` | order lines with zone and bin rank | Apache-2.0 per a search summary | real hackathon data | Kaggle login; place is a rank, not a place |
| `villanova` | movements with aisle, position, cell | CC BY 4.0 (tag) | unconfirmed | gated, needs the owner's login |

What this means for the question "could we test a Moves answer on public data?"

1. **A test of "this move shortens the walk" is only a replay.** No public set has a move and the walk before and after
   it. The literature has the same limit (section 4): every number is computed on a model of the floor.
2. **Real orders + real places + a layout that decodes the places + an open licence: nothing found.** `bartholdi3` has the
   first two and no layout. `saci` and `r5-plos-fabric` have a distance, but their origin is not confirmed.
   `footwear` has all four, with the stock assignment synthetic.
3. So a Moves test is possible in two forms: (a) on `footwear`, as a test of the program and of the question
   ("does the answer find the planted problem?"), and (b) on `bartholdi3` with places **decoded by a guess**, to see
   whether the answer is stable when the guess changes. Both are checks of the method, not a proof that owners save time.
4. `m-gvbb396xvm` is the one lead not opened. It could change point 2.

## 4. How others answer it

Twenty-four tools and guides were read (15 vendor and teaching pages, 3 academic documents that work like tools, 6
open-source repositories) and about 20 papers were checked. Every number below has its source in the last column; where it
has none, I had only an abstract or a second-hand quote, and say so.

**What they ask for.** Order lines with SKU and date, from 30 days to a full year (Shopify 30 to 90 days, Red Stag
and Highbay 3 to 6 months, Kardex "a full year"); size and weight; **where each SKU stands now**; **where the places
are** (aisle, bay, level, x and y, or the distance to the pick-up point). The vendor blogs skip the last two. Every
tool that prints a saving needs them (the MIT thesis uses x, y, z per place; one open repository requires aisle, bay,
level, x, y and capacity).

**What they promise, and what stands behind it.**

| Claim | Where it comes from | Backed by | Link |
|---|---|---|---|
| Order picking is 50 to 55 % of warehouse cost; travel is half of picker time | Frazelle 1996 and Tompkins; quoted by de Koster, Le-Duc and Roodbergen 2007 | **repeated only**. The 2024 review by Boysen and de Koster calls the empirical base "thin" | | de Koster et al. 2007, EJOR 182(2) 481-501 (full text read); [Bartholdi and Hackman, book](https://www.warehouse-science.com/book/editions/wh-sci-0.98.1.pdf); Boysen and de Koster 2024 EJOR (seen in search text only) |
| 20 % of the products make 80 % of the lines | Pareto's income figure | **a pattern, measured in real order files**: 25 % of products give about 80 % of lines in a book distribution centre; 26 % are A in a telecom parts store. The ratio varies | | [De Ruijter 2007](https://essay.utwente.nl/fileshare/file/58067/scriptie_H_de_Ruijter.pdf); the telecom case (no link kept) |
| Class-based (ABC) storage with 2 to 4 classes cuts travel | Petersen and Aase 2004; Petersen et al. 2004 | **simulation**, against a random baseline (17 to 22 % in one quoted sentence) | | Petersen and Aase 2004, IJPE 92(1) 11-19, abstract only; the sentence with 17 to 22 % seen second-hand in a thesis |
| Fast movers near the door | Bartholdi and Hackman: "unanimous agreement in industry", while "engineering literature and practice disagree on what these terms mean" | analytic argument, no field data | | [Bartholdi and Hackman](https://www.warehouse-science.com/book/editions/wh-sci-0.98.1.pdf), section 6.1.1 |
| Golden zone (waist to shoulder) saves time | Petersen, Siu and Heiser 2005 | simulation. **One field test in the opposite direction:** 1,570,049 picks by 156 pickers in one grocery centre, golden-zone picks 2.55 % *slower* than ground picks (Loske et al. 2022; I read the abstract only) | | [Loske et al. 2022](https://doi.org/10.1016/j.ifacol.2022.09.444); Petersen, Siu, Heiser 2005, IJOPM 25(10), abstract only |
| Items ordered together should be close | Frazelle and Sharp 1989 | on real orders the gain over a pick-frequency rule is small: +3 to 4 % (Kofler 2014, a steel and automotive store), about +2 points (a public replay on retail orders), +11 points (a book centre where most orders have one line). Bartholdi and Hackman: it may not matter if the picker walks most of the room anyway | | [Kofler 2014 thesis](https://epub.jku.at/download/pdf/483120.pdf); [De Ruijter 2007](https://essay.utwente.nl/fileshare/file/58067/scriptie_H_de_Ruijter.pdf); [public replay](https://github.com/PickettAnalytics/warehouse-slotting); [MIT thesis page](https://ctl.mit.edu/publications/minimizing-picker-travel-distance-through-inventory-slotting-optimization); Frazelle and Sharp 1989 not read |
| Re-slotting saves 10 to 50 % | FORTNA, EPC, Red Stag, Highbay, Shopify | **vendor figures with no method**; the 30 to 50 % and 57 % of one vendor have no source on its page | | [FORTNA slides](https://www.fortna.com/wp-content/uploads/2024/10/FORTNA-World-Slotting-Day-2024-Webinar-1.pdf); [EPC](https://epg.com/wp-content/uploads/epc_consulting-suite_whitepaper_slotting_us_2022.pdf); [Red Stag](https://redstagfulfillment.com/warehouse-slotting-strategies/); [Shopify](https://www.shopify.com/enterprise/blog/warehouse-slotting); [Highbay](https://www.highbay.io/knowledge/continuous-improvement/warehouse-slotting-ci) (snippet only) |
| A small number of moves gets most of the gain | Kofler 2014: 20 moves cut the four-month walk by 15 to 18 % (8.6 to 10.4 km of 56.8 km) from a random start; Pickett: a partial re-slot keeps 69 % of the gain with about 280 instead of 3,800 moves a month | **computed on real orders**, baseline random; no measured before/after of a real reslot found | | [Kofler 2014](https://epub.jku.at/download/pdf/483120.pdf); [Pickett](https://github.com/PickettAnalytics/warehouse-slotting) |

**The one number that matters for ten moves.** Kofler's 20 swaps (40 products) were counted from a random starting
layout. An owner's layout is not random, so the percentage cannot be carried over. A saving that starts from "your
current layout" has to be computed.

**Backed by measurement and not only repeated:** the concentration of lines on few products (several real files); the
result that the golden zone was not faster on 1.57 million picks; the small amount of gain left once a velocity
rule is in place and orders are small. **Only repeated:** the 55 % and 50 % shares, the 10 to 50 % reslot savings,
"travel 57 %". **Small field studies exist** ([a Thai furniture warehouse](https://digital.car.chula.ac.th/chulaetd/70570/), [a beverage warehouse](https://ir.buu.ac.th/dspace/handle/1513/1094) where picking time per
order went from 13 min 6 s to 7 min 14 s (abstract only), a Portuguese telecom SME), but each changed several things at once, and in the
best documented one the effect of the ABC step alone could not be separated.

**What they leave out that a small owner needs:** the cost of moving. Research (Kofler; Pickett) and FORTNA's partial
reslot count moves, and one open repository ([supplylens](https://github.com/MDABDURRAUF/supplylens-warehouse-slotting))
prints a ranked move list, but on simulated data. The blogs give a rule ("review quarterly"; Red Stag: after a shift of
more than 25 % in velocity) and one number for moves, from [ShipAid](https://www.shipaid.com/blogs/ecommerce-tips/re-slot-warehouse-pick-locations-january-after-peak):
"30 to 60 moves capture most of the benefit", with no source. I found no measured move list for a real small room.

## 5. What an owner of 500 products and one room would do with an answer

Forty-eight posts were read in search-result excerpts (not pages): 30 English, 9 German, 3 Korean, 3 Japanese, 2 French,
1 Russian. They come from eBay, Amazon seller forums, Shopify Community, WooCommerce and WordPress support, UK Business
Forums, the JTL and sellerforum.de forums, a French forum for mothers who run shops, Excel-Pratique, WebmasterWorld,
vc.ru, and Korean and Japanese seller communities. Reddit gave nothing: the search tool refuses the domain, and two
further queries with "reddit" in the words (small-business stock room and bin locations; which products to move
near the packing table) returned no Reddit thread, only vendor blogs. No user names are given here.

| What the post does | Voices |
|---|---|
| Asks for a **short list of moves** | **0** |
| Wants a plan or a numbering for the whole room (often at a move-in, or when temps arrive) | 7 |
| Asks for a rule of thumb | 2 |
| Asks only "where is it?" or "print the shelf on the pick list" | 17 |
| Has none of the three tags above (moves, plan, rule) | 40 of 48 |
| Has a location list of some kind (a sheet, a custom field, the SKU or listing text, a notebook) | 21 |
| Says there is none, or memory is the system | 10 |
| Reports having moved stock by their own decision, by hand, once | 4 |

Short quotes (each from a public post, seen as a search-result excerpt; the link is after the quote; the other voices were counted, not quoted):

- "Picking from memory is beginning to get tough" ([UK Business Forums](https://www.ukbusinessforums.co.uk/threads/woo-which-shelf-is-my-product-on.414954/), 300 to 400 SKUs, 2021).
- "I have spent weeks if not months trying to figure out how to allocate each product to a bin location." ([Shopify
  Community](https://community.shopify.com/t/inventory-location/412090), 2025; the owner has a list of 500 place codes and no product-to-place link.)
- "We have many products, and our pickers need to know what section of the store to look in" ([Shopify Community](https://community.shopify.com/t/using-locations-to-manage-backstock/159256), 2022).
- "wollen wir unsere Regale 'Nummerieren' und auf den Rechnungen den Lagerort ausgeben" ([JTL forum](https://forum.jtl-software.de/threads/lagerort-wie-organisieren.94713/), 2016: untrained
  temps are the reason to number the shelves).
- "Jeder Artikel muss einen festen Platz haben, sonst geht das sowieso nicht." (same JTL thread, a reply).
- "環境的には売れ筋を机の近くに持ってきてピッキングスピードを上げてみました" and later "棚番変更もしなきゃいけないので後回しにしてたけど、
  日々の取りに行く時間を思えば棚番変更する方が効率的" (a Rakuten seller's diary, [2022](https://whitesan.hatenadiary.com/entry/2022/11/21/172045) and [2023](https://whitesan.hatenadiary.com/entry/2023/04/17/210112): best sellers moved near the desk; the
  shelf-number update was the chore that made them wait).
- (translated from Russian) "We started not just laying out goods inside the racks in a certain way but placing the racks themselves by purchase
  frequency." ([vc.ru](https://vc.ru/life/124545-kak-my-povysili-effektivnost-sklada-v-dva-s-polovinoi-raza), an owner of an electrical shop, about 15,000 SKUs, a basement of 150 m²: a whole-room move that
  took a month of measuring.)

What the posts show, and what they do not:

- **"Ten moves for tomorrow" has no voice behind it.** The four who re-arranged did it alone in a session, tied to goods-in
  or a clean-up, and three of them moved *best sellers closer to the work table*, which is the rule, not an answer.
- **The people who write have a different problem:** they cannot find things, and they want the place on the pick
  list. They have either no location list or one that lives in the SKU text, which a Moves answer cannot read as a
  place unless the code is decoded.
- **Where a plan is wanted** it is a *numbering scheme*, not a re-slotting; staff changes (temps, one more packer) are the
  trigger named most often.
- The shelf-number update is a cost the owners name: one seller postponed moving best sellers because the shelf
  numbers had to be changed too. I have no measured time for it.
- Bias: people post when something is missing. Owners who have a system that works do not. One eBay thread supplies 7 of
  the 48 voices, and those are one-off items. Only the JTL, Shopify, WooCommerce, sellerforum.de, French, Russian and
  Korean voices describe repeat SKUs. The zero for "moves" may also come from my search words (they find vendor advice,
  not people asking). I did not find a post by a footwear shop with about 500 pairs and a file.

### The eleven who wanted a plan or moved things: what they had, what they decided, what a simulator would have had to show

Read again from the excerpts only (not the pages): the 7 who want a plan for the room (V2, V15, V18, V19, V38, V40, V43 in the working
notes) and the 4 who moved stock (V34, V42, V46, V47). Per voice:

| Voice | What they had | What they decided or proposed |
|---|---|---|
| V2, a French shop, 480 references, in a house | cartons marked with a keyword, no file | label every carton with the product reference and sort by reference ("I think I will have to ...") |
| V15, JTL forum 2016 | no storage place "for years", temps arriving | number the shelves (`G1R1F1`) and print the place on invoices |
| V18, JTL forum 2019 | a hall just moved into, "a bit chaotic" | a number for every place (`KL R1 - F5 - P3`), "we think we can" |
| V19, JTL forum 2020 | two halls; first year with temps, who had trouble with the item numbers | asks how others name; proposes `1-01-05-02-03`; short walks "in the long run" |
| V38, a reseller | boxes already numbered (C1, C2 ...), stacks of containers | wants shelving for the stack (no scheme) |
| V40, a seller leaving a garage, 50 orders a day | a garage | no decision shown |
| V43, a Korean owner expanding a logistics office | racks, product names | asks whether to group the racks and whether to put the place on the barcode (no decision; a peer answered `A-1-2` on the barcode) |
| V34, train models | stock of changing size and shape | shuffles things around from time to time, groups by gauge; no data |
| V42, an electrical shop, 15,000 SKUs, 150 m2 | no addressed storage ("did not work out"); my note on the page says a month of measuring | placed the racks themselves by purchase frequency, what is taken often near the entrance and the picking area |
| V46, a Rakuten seller | shelf numbers in the product master (partly) | best sellers to the work table, by hand during goods-in, in two posts (2022, 2023); had put off the move because the shelf numbers had to change too |
| V47, a one-person shop | no data | easy-to-take-out places for what sells, stock gathered compactly (about two thirds of the footprint, by the page) |

- **What they had before.** None of the 11 mentions an order file. The trigger is a new or crowded room or new people (temps in 2 of the 7: V15, V19; a new hall in V18; a garage move in V40; an expansion in V43), not a number. Only V42 reports measuring (a month, by my note), and the decision was by purchase frequency; V19 wants short walks "in the long run" but gives no figure.
- **What they decided.** A **numbering scheme** for 3 of the 7 (V15, V18, V19); sorting by reference for 1 (V2); shelving for 1 (V38); nothing shown
  for 2 (V40, V43). Of the 4 who moved things, 3 used one rule, **best sellers close to the table, entrance or packing area** (V42, V46, V47), by hand;
  V34 shuffled by gauge and category.
- **What a simulator would have had to show them.** (1) Their room as a plan with the zones drawn in (where the best sellers go, where the table is):
  3 of 4 movers decided about areas, not single products. (2) The numbering applied to that plan, in walking order, as a printable list: the
  result for 3 of the 7 planners, and for V46 the renumbering of shelves is the cost named. (3) The walk, in minutes a day, on their own orders: only V42 had anything
  like it, and that was done by measuring. (4) For V38 whether the stack fits and the bottom box can be reached: nothing a walk answers.
- **What this says about "ten moves".** The movers' own step was in effect a short list ("best sellers to the table"), but they took it from a rule, not from a tool,
  and 3 of the planners want a scheme, not a list. This is a reading of 11 excerpts; it does not show that anyone would use a tool for either.

## 6. What I would build first (ten lines)

1. **Do not start with the Moves answer.** Start with the **location file reader**, the sibling of the order reader:
   one column "product" and one "place", optional quantity, same ask-one-question style.
2. Accept the layouts of section 1 (a product column, a place column, maybe a quantity) by header names in the 20
   languages of the CSV; the product column is
   matched to the order file's product column, and a mismatch is shown, not hidden.
3. **Show the owner their room before any advice:** each product on a plan, as a dot at its decoded place. A visitor who
   sees their own shelves can say "that is wrong". That is what the 17 of 48 who ask "where is it?" want.
4. Ask the **one question** of section 2 (aisle / position / level / which side is odd) and keep the answer; fall back to
   "tell us where the door is" and "upload a place list with x and y".
5. Compute the **replay**: walk of the visitor's real orders on their current places, with the routing rule the
   program already has, in metres per order and per day. Label it "computed".
6. **Rank moves by metres saved per move**, a short list of ten, each with the product, from, to, the metres
   saved per day on the visitor's own orders and the swap partner. Say how much of the total ten moves give (the
   partial-reslot idea). The baseline is the visitor's current layout.
7. Offer the **numbering and the pick-list place column as a by-product** (a plan of the room printed with codes). It
   is what those 17 asked for, and it is also what the Moves answer needs next time.
8. Test the whole path first on `footwear` (plant a bad assignment, see whether the list finds it) and on
   `m-gvbb396xvm` or `bartholdi3` with decoded places, as checks of the method, not of owners' time saved.
9. Promise **no percentage** from the guides; show the owner's own number and the baseline it is measured against.
10. Put "your places are not in the file" into the page as an ordinary case, since 10 of 48 say they have none.

## 7. What I am unsure of

- **Is "ten moves" what anyone wants?** 0 of 48. The page of owners' posts is the only evidence, it is small, it is
  biased towards people with a tool problem, and my search words may have hidden the ones who would ask. An interview of
  five owners could settle it in a day and I think that is worth more than any more reading. I did not find a forum
  where an owner of a footwear shop writes about it.
- **The one question has never been tried on a person.** I know that field boundaries are hidden in 4 of 7 public
  code sets and that the guides agree on odd/even. I do not know how many owners can answer "which side is odd" or know
  that their numbering is serpentine.
- **Counting field values as a hint for the aisle** was seen in one set (Rybickova, 20 aisles, 01 to 20) and not
  tested beyond the seven sets of section 2.
- The location-file table is **mostly help pages**. A real exported file may have a different order, a title line,
  a footer or a decimal comma. 10 of 77 headers the script could not find on the re-read page; 3 pages could not be
  re-read. The scouts called 14 headers "partial".
- Public data: `m-gvbb396xvm`, `slapstack-wepa` data files and most of the 56 "both sides" rows were **not opened**;
  I used catalogue rows. `r5-plos-fabric` and `saci` have unconfirmed origins.
- Section 4 is based on the scout's reading. I re-checked the abstracts of Loske et al. 2022 and the text of Kofler
  2014 myself on 2026-12-27; the rest (De Ruijter 2007, the MIT thesis, the Petersen papers, the vendor pages) I did
  not check a second time. The books by Heskett, Tompkins and Frazelle were not opened; Frazelle and Sharp 1989 and
  the original Petersen and Aase sentence were seen second-hand. NetSuite, Highbay, Sterling and Modula were snippets.
  Kaggle pages were not read.
- A "computed estimate" of metres saved says nothing about **how long the update of the shelf numbers takes**, which
  is the cost the owners name.

## 8. An exam for the reader of such files (the reader does not exist yet)

Whoever writes the reader of "product, place" files can be tested before anything is built:
[lab/test/locations_open.json](../../lab/test/locations_open.json) (open half), the runner
[lab/test/exam_locations.js](../../lab/test/exam_locations.js) and three toy readers
[lab/test/toy_location_readers.js](../../lab/test/toy_location_readers.js). The sealed half is outside every repository.

- **Cases.** 70 in all (35 open, 35 sealed; 17 languages, 57 systems): 40 location files and 30 that are not (places without products,
  stock totals per product, price lists, order lines, lists of other things). A case is one header as its source shows it, 6 to 10 made-up rows in
  that system's way, and the truth: the product column(s), the place column, the quantity column if any, every row, and the structure of the codes. A product is in two places
  only where the system's layout allows it. 20 of the 70 headers are from real sample or template files, 3 from code or a README of a public repository, the rest from help pages;
  for 35 cases the delimiter and the order of rows are an assumption (the source shows the columns on a page) and the case says so. One of the price-list
  pages could not be read again (403): its header was seen in a search excerpt.
- **The sealed half is only partly unseen.** Of its 35 cases, **28 have a header that is already in the repository** (in the table of this page or in the open half of the exam
  for the order reader); 7 are new. What stays sealed is the made-up rows and the truth, not the headers. Systems are split as one
  (the name without brackets is hashed, so one system is in one half only). A sealed half of new systems needs another round of finding headers.
- **Truth about codes.** Per code either its parts (aisle, bay, level, position) or "cannot be known from the file: ask". Only 4 of the 40
  location cases are of the first kind (codes that carry their own labels: `Aisle5-Rack3`, `RM1-RACK1-SHELF1`, `Aisle 3 - Shelf 4`, with the rule
  rack = bay, shelf = level); in the other 36 the file does not say, and a reader that gives parts for them without asking is counted as guessing
  (strict on purpose: a reader may give parts and ask as well).
- **Scoring**, as in the exam for the order reader: *right*, *asked* (did not finish but named the right columns, or asked for the parts
  of labelled codes), *refused*, *wrong without a word*. A wrong column that the reader's words or warnings do name correctly counts as *asked*. A file that is not a location file is right when refused.
- **The runner against three toys** (`node lab/test/exam_locations.js --self-test`, exit 0, on the open half): a reader that guesses the parts is right on 8 of 35, wrong without a word on 25;
  one that finds the columns and asks the one question is right on 28, asked on 3, refused 2, wrong on 2 (two files that are not location files); one that always asks is right
  on the 10 non-location files, refuses the other 25, and is never wrong without a word. `--check` lets an oracle read the truth (35 of 35 on the open half, 35 of 35 on the sealed)
  and checks the exam without the oracle: every label and value is in its code, the codes are the places of the rows, the rows have the cells of the header. Two planted errors on two cases
  in a copy (a wrong quantity in the truth, a wrong level in the codes) were each caught, one by the oracle's scoring and one by the independent check; exit 1.
- **Weak points.** The reader's interface (what `readLocations` returns) is my invention and its author may need to change it. The exam is mostly
  of one kind (36 of 40 "ask"), so it rewards honesty about codes more than reading skill; the one hint the page found for the aisle (a field whose number of values equals the aisle
  count) is not accepted as knowledge by the exam. The place codes in the rows come from one to three printed examples per system: a template, not knowledge of real exports,
  which may have blank places, free text, several places in a cell or a decimal comma. Cases with a place spread over several columns, and files with
  two warehouses, are not in it. The toys only show that the runner can tell three behaviours apart; they say nothing about a real reader.

### The reader that now exists: `lab/lib/locations.js` (2026-12-27)

Used by `rooms --where` (`lab/lib/roomWhere.js` puts the places on the count's block; `docs/design/two-rooms.md`, "The shop's own list").

`readLocations(text, { columns, places })` and `joinOrders(locations, orderText)`, built on the parts the order reader has: the words and scores of `columns.js` (a profile
`locations`: product, place, quantity; its own words for places, warehouses, stock, and the quantities that are something else), `orders.js` `findTable` (the header under a title, the
separator), `csv.js` (cells, numbers). What it does, in the order of the exam's contract:

- **Columns by the parts of their names.** The place is a bin, shelf, rack, Lagerplatz, Ubicazione, 库位 ... (`bin` and friends say a place; a bare `Location` may be the warehouse and scores less;
  a warehouse word alone is no place; `Bin Type Code`, `Zone Code` are about places and are not one). Two columns that both name a product (`Barkod` and `SKU`): the first is read **and it is said**, and the
  join with the order file tries the other. A quantity is helpful and never needed: a quantity that is not clear is a warning, not a refusal. One place in every row, or two or three names with no
  numbers in them (`Main`, `Outlet`), is a warehouse list: refused with the setting that would say "they are shelves", and with the other column whose cells look like places (`Sublocation`) offered as the question. A list of shelves with their barcodes (a column called Barcode/Barkod/EAN, one to one with the places, no quantity) is asked: "is it the product, or the barcode of the shelf?". A header is looked for under the first line only when that line is a notice (much narrower than the rows): a data row such as `SKU-1000;;Lagerplatz11` names a product and a place too and is not a header. What is in the file and not used is named (`warnings`, the same "read as ...; also in the file, not used: ..." sentence as for orders). A workbook: `looksLikeLocations(cells)` picks its sheet like `looksLikeOrders` does for orders. `joinOrders` says so when it was not given the location table (after a JSON round trip) and does not claim to have looked at other columns. A file with an order number and cities for places is an order file.
- **The one question.** Codes that carry two different labels (`Aisle5-Rack3`, `RM1-RACK1-SHELF1`, `Gang 2 Regal 5 Ebene 3`) are read by their labels (rack, bay, section: bay; shelf, level, tier,
  Ebene: level; slot, bin, position: position; a room or zone is none of the four) **and still asked**: the parts are given, with a question that says "I read ... as aisle/bay/shelf by them (...). Is that right?" and the `places` answer that would change it (`ask`, `kind: "confirm"`). One label alone (`WH/Stock/Shelf 61`) is a name, not a part. Everything else is asked, never guessed: the first place of the
  file cut into its parts, "which part is the aisle, the bay, the shelf", each with "it has none", and my guess as a proposal only when two or more parts change. When the parts cannot be seen (`482915`,
  `07A03012`, `103204` next to `94006`: digit runs of four or more with nothing between them, of one length or two) the question is how many characters each part has, with a cut proposed (pairs; a letter on its own). The answer goes back in as
  `places: { cut: [2,2,2], aisle: 0, bay: 1, level: 2 }` (numbers count the parts or the pieces of the cut from 0; an array joins parts; `null` says "it has none"); a wrong answer is a sentence in `errors`. Codes not as long as the cut says are listed with the codes that do not follow the pattern, never cut short without a word.
  The question is data (`ask`, `kind: "parts" | "cut"`, with `questions`, `choices`, `none`, `best`, `option`) and one sentence (`question`), always with the word aisle.
- **The room, from the parts** (`room`, and `room.said` in sentences): aisles, bays per aisle (min, median, max), levels, shelves one above the other, places in use, products per place, products with
  several places, and the codes that do not follow the pattern (receiving, returns, `Bin 1`), listed, left out of the counts and said; their rows stay in `items`.
- **Joined with an order file** (`joinOrders`): products ordered that have a place, trips (order rows) on products without one, the first five without. Zeros lost by a spreadsheet are tried on both sides and said.
  Below 90 % of the order rows: said loudly. Below half: refused, with the reason that fits (another column of the location file would match N %, or none does).

**What the sealed half taught (2026-12-27).** Scored once: 35 cases, 0 wrong without a word, all 20 files that are no location lists refused, of 15 location files 10 right and 5 refused (67 %, under the 80 % set). The five were opened and are now tests (`lab/test/locations_opened_1.json`, rows invented, headers as given): in each the reader knew the answer and asked. Now: a column that says one thing in every row beside a column of codes (`Location` "Main warehouse", `Sublocation` "Aisle 3 - Shelf 4") reads the place from the codes and says so ("Location says ... in every row, so the place is read from Sublocation"); when no column is called a place, the file names a warehouse or a place word, and one column holds codes with numbers, that column is the place (`Segment` beside `Magazyn`); when the place is certain and one column holds codes that differ from row to row, it is the product (`nummer`), said in a sentence. A column that is called an order, a name, an address or a serial is never taken this way, a file with no count of things (a quantity, or a column of small whole numbers) never has its product taken (a place list with a postal code), and a quantity is no rival for a place. Two columns that could both be the place are still asked. Over the order reader's 124 exam files the reader accepts 0 as locations, over the catalogue's 77 headers 0 place lists, 0 read wrong.

**The catalogue as a check** (section 1's 77 headers, rows made from each header and its examples; **the headers were in view**, so this shows what breaks, not how often it will): 12 place masters (no product): all 12 refused. 65 layouts with products: 37 read with the right product and place, 24 asked (a named column, a product rival, a warehouse beside the bins with the bin column offered), 4 refused with a sentence (one place in every row: Odoo `WH/Stock`), **0 read wrong, 0 place masters accepted**. Four things this check found and that are fixed: a data row taken as the header when the first line named a place and not the product (Xentral), a shelf list with `Barkod` accepted as a product list (Pixa), a warehouse in `Location` read as the place with the bins in `Sublocation` (inFlow, ShipHero), and `Bestelpunt`/`Bestelhoeveelheid` changing what the order reader asked about a stock list of the order exam (taken out of the lists again; the word `jan` too, which read a column of months as a product).

**Score of the open half** (`node lab/test/exam_locations.js lab/test/locations_open.json --reader lab/lib/locations.js`): 35 cases, **35 right, 0 asked, 0 refused, 0 wrong without a word**
(25 location files: 22 where the codes cannot be known and are asked about, 3 with labels read; 10 files that are not location files, all refused). **This is not a score on files not seen:**
all 35 headers were in view when the words were chosen. Two checks on layouts that were not what the words were chosen on: 26 invented layouts of systems of the catalogue (words of 12 languages) read with the
right product, place and quantity in 23, asked (named columns) in 2, quantity missing in 1, none wrong without a word; and the order reader's two exam halves (124 files: order lines, and lists of other things)
give 1 file accepted as locations before a guard that looks at the cells, 0 after. The rule fixed for the sealed half: 0 wrong without a word, and right or asked in at least 80 %.

**What a wrong answer could still look like.** (1) A product column that is not the product and is the only one that fits (a customer code in a stock list called `Code`): read, and the join with the order file
is the only check, and says so below 90 %. (2) A place column that is a zone or a warehouse with numbers in it (`W1`, `W2`, `W3`: three or fewer names with digits are accepted as places).
(3) Labelled codes whose labels do not mean what the exam's rule says (`Rack` as the whole shelving unit, `Regal` as the level in a house that calls the shelf the rack). (4) Two columns that hold the place in parts
(zone in one, bin in another): the second is dropped from the codes, and the room counts look too small. (5) A quantity read from a column that is the stock of the whole warehouse, repeated in every row of the product.

## How this page was made

Four sub-agents searched (location files in English, location files in 19 other languages and on GitHub, slotting
guides and papers, owners' posts); their working notes are not in the repository; I read them, re-fetched all 77 source pages with a script (headers matched
against page text), re-checked two paper numbers, downloaded three datasets (Georgia Tech dataset 3, Zenodo
14211836 and 10468175) into `external-data/` and measured the place codes of seven sets (only counts and shapes are
kept, no rows). No data of third parties is in the repository. OpenAlex and Kaggle pages were not used. The place codes in section 2 are invented look-alikes of the real shapes; the real codes were counted and
discarded.
