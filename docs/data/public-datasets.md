# Public datasets for the product

Written 2026-12-27. Goal: [`product.md`](../product.md): drop in an order file and see what happens. The owner has no order file
from a real warehouse, so public data has to carry three jobs: an example that opens on the page, a check of the model
against reality, and stress cases. The table is also in [`public-datasets.csv`](public-datasets.csv) (our own table about the
datasets, not their content). No third-party data is committed; downloads live in the gitignored `external-data/`.

## Recommendation

1. **Page example: UCI Online Retail II** (archive.ics.uci.edu/dataset/502, CC BY 4.0 per its page, real UK online retailer,
   2009-12-01 to 2011-12-09, 1,067,371 lines with order number, product code, quantity and a clock time to the minute).
   The UCI page says "licensed under a Creative Commons Attribution 4.0 International (CC BY 4.0) license", which allows a
   small extract with credit and a note that it was changed. Limits, all tested here: it is **XLSX only** (the reader opens it since 2026-12-27) and holds returns (negative quantities,
   left out and counted by the reader); and the engine counts one unit as one pick, so a typical day is far too
   big: the median day is 16,451 units (the smallest 3,783) against 1,005 pick lines for the median footwear day (the largest
   footwear day has 5,854). One run of the smallest day (2010-02-10, 860 lines, 31 invoices; 8 pickers, one seed, one job)
   finished in 24 s: 3,088 lines picked, **695 short (18%)** because wholesale quantities of one product land on a footwear
   size with little stock, and 30 of 31 orders shipped. So it runs, but only on a quiet day and with that caveat; a normal day
   is untested. The products are mapped onto this warehouse's best sellers. The only genuine **Shopify** export found is Pet
   Company X (Zenodo 24670807, CC BY 4.0, 1,560 lines, Jan to Jun 2026): too small for a run (about 7 orders a day) but the
   right file to show that an unedited Shopify export is read.
2. **Model check: Georgia Tech / Bartholdi "dataset 3"** (a real wholesale distributor): the one public file found that is
   a real **pick log with worker, time to the second and location**: 2,079,012 picks, 130 pickers, 16,326 locations, 129 days
   (2017-01-03 to 05-31). It is **not** a check of congestion or routing: there are no layout coordinates in the files, 81 pickers
   work on a typical day (the model has at most 8), and the location codes are not decoded. It can check unit times: picks
   per hour and picker, the gap between picks, the daily curve. It has **no licence**; the site asks for the acknowledgement
   "This data courtesy of warehouse-science.com" outside its own course. We may publish error figures; we should not ship
   an extract without asking. The one other independent check is **CorVS** (a real
   warehouse, 463 worker tracks of one hour, CC BY-NC, walking only). **DaRA's pick log is not independent**: the calibration
   already took its inter-pick spread from it.
3. **Stress: Zenodo 14211836** (721,905 lines, 131,839 orders, 1,426 SKUs each with one address, 91 days, plus a schematic map)
   is the largest order stream found with a location for every line, but it **has no licence** and **looks generated** (lines per
   order are uniform from 1 to 10, about 13,300 orders each; daily volume is flat, 7,691 to 8,106 lines, with no weekday
   pattern; the ten busiest SKUs hold 2.7% of lines), so it stays local and is not evidence about real order shapes. Shippable stress:
   the **KIT benchmark** (CC BY 4.0, 2 GB, synthetic layouts and order streams, 100 shifts per setting) and
   **Online Retail** itself (returns, non-product codes such as POST and DOT, wholesale quantities).

**A public pick log exists, but none that fits the model.** Nothing public gives worker, time, location **and** layout
coordinates at the scale of 4 to 8 pickers. The two leads that might are not open: a Hugging Face set of warehouse movements with
operator, terminal, clock time and aisle/bin (gated, needs the owner's account and approval), and the AIST warehouse
picking data (an e-mail for an access pass; its authors say the WMS data cannot be widely released). Every other pick log found
is a lab, a robot or a person-tracking set. That is a finding for `product.md` item 4 of "Version 1 is done when": the model can be
checked against **unit times**, not against **congestion**.

## What cannot count as an independent check

Used to build or calibrate the model ([`sim/calibration.md`](../sim/calibration.md)): the footwear dataset itself (orders, waves,
CAD layout), THOR (walking speed, passing), Task Interleaving (forklift element times), SmartWMS (shape of the pick-time tail),
and **DaRA**: `docs/sim/calibration.md` section 1 took the inter-pick p90/p50 = 2.71 from `WMS__movement_data.csv` (270 picks,
18 pickers) and `scripts/test_congestion.js` enforces it, so that file is not independent (the BLE, IMU and video files were
not used). Leroy et al. 2025 (voice picking, route deviations) is a paper, used for the size of route deviations only. Independent of
all of these: Bartholdi, CorVS, Zenodo 14211836, the UCI sets, Pet Company X.

## The order reader on real files

**The acceptance set** is six real files, kept outside the repository (`external-data/acceptance/`, gitignored): the five day-cuts
UCI Online Retail (2011-12-05), UCI Online Retail II (2010-12-06), Zenodo 14211836 (2023-11-29), Pet Company X Shopify (2026-02-21)
and Georgia Tech / Bartholdi dataset 3 (2017-01-10), and the Pet Company X file whole. A cut keeps the header and the rows of that day;
for the three XLSX files only rows of the sheet were dropped (the shared strings, styles and, for Online Retail II, the second
sheet stay as they were). `node lab/test/acceptance_orders.js <folder>` reads each file the way `people` does and prints the table;
with `--people` it runs `node lab/cli.js people <file> --jobs 2` itself and counts a real answer only.

| File | Before (first reader; `people <file>`, no option) | Now (same command) |
|---|---|---|
| UCI Online Retail, 5,331 rows (xlsx) | refused: "this is an Excel workbook (.xlsx) ... save it as CSV UTF-8" | read as `InvoiceNo`, `StockCode`, `Quantity`, `InvoiceDate`; 132 orders, 44,664 pairs; 29 return rows (545 units) left out and said; SKUs mapped by demand and said. Answer after 135 s: "Even 8 pickers do not pack every order within 24 h" (the day is about 44 times the median footwear day) |
| UCI Online Retail II, 3,878 rows (xlsx, two sheets) | same refusal | first sheet read, the second never unpacked; 108 orders, 21,951 pairs; 56 return rows (532 units) left out. Same kind of answer after 139 s |
| Zenodo 14211836, 8,106 rows (csv, no quantity, date only) | refused: `no order column in: Date, Order_Num, Product_ID, Address` | read as `Order_Num`, `Product_ID`, `Date`; 1,471 orders, 8,106 pairs; warns that every order has the same time. Answer after 98 s: "8 pickers is the most this model can simulate, and more people would still help: ... 18 h 51 min" |
| Pet Company X, day, 26 rows (xlsx) | refused (xlsx) | read as `Order ID`, `Lineitem sku`, `Lineitem quantity`, `Created at`; 20 orders, 30 pairs. "1 picker is enough: the last order is packed at 20:10" (14 s) |
| Pet Company X, whole, 1,560 rows (xlsx) | refused (xlsx) | 1,265 orders, 2,018 pairs; answer in 12 s |
| Bartholdi dataset 3, 18,180 rows (csv, 12-hour clock, month first, a second header-like row) | **misread without a word**: order and SKU found, quantity (`ACT_QTY`) and time (`DT_START`) not; the second header row counted as a pick; 18,181 pairs; `people` went on to simulate the wrong file | refused with one sentence: the dates (like `01/10/2017` with a 12-hour clock) "can be day first or month first, and nothing in the column decides it", with the two ways out (year first, or `dateOrder`) |
| (extra) Bartholdi, 2017-01-17, 17,709 rows | as above | refused: the date is settled (17 is a day, so month first), the second header row is skipped and said, but the quantities are units per pick: **635,948 pairs** against the limit of 50,000 |

**Count, no option:** before, **0 of 6** were read correctly (five refused, one run on a misreading). Now **5 of 6** are read correctly
and give an answer, but only **2 of 6 give a crew size**, and both are the Pet Company X files, one tiny data set (about 7 orders
a day). Both UCI days answer "not packed within 24 h even with 8 pickers", Zenodo answers "8 is the most the model can simulate
and more would still help"; these public order days are 8 to 44 times the median footwear day (1,005 lines), so that is the model's
answer, not a reading fault. The big ones took 98 to 139 s (first run, 2 simulator processes), not about a minute. The sixth file,
Bartholdi's one-day cut, is refused because its dates cannot be told apart; settled, it is still above the size limit (decision 4).

**Not covered by this set:** an unedited export of a shop never seen as a real file (the eBay, Coupang, Cafe24, Smart Store and
WooCommerce headers are still rebuilt from documentation). Whole multi-month files and month-first dates are now handled by
`lab/lib/orderDay.js` (next section); `people.js` still has its own `oneDay` until its branch is merged, so `people <whole file>` is
refused there until it takes `splitDays` instead.

### A whole month or year in, one day out (`lab/lib/orderDay.js`)

`splitDays(text, options)` reads the file once with the reader's own date test (`dateOrder`, `csv.when`), lists the days (orders, lines,
units each), picks one (`day` given, else `which`: `busiest`, `normal` = the median day by units, or `largest` = the busiest the
engine takes), and returns that day's whole orders as text for the engine, with the notes the answer should print. An order belongs
to the day of its last row. The size limits hold for the day chosen: **50,000 units** (one unit of quantity is one pick) and at most
1,000 units in a row; a row above 1,000 does not stop the file, it only makes its day unusable.

Both whole UCI workbooks, no option (`node lab/test/acceptance_orders.js external-data/acceptance --days`, one process, Node 22 on
the 20-thread development PC):

| Whole file | Days | Units per day (min / median / max) | Days over 50,000 units | Day taken (`largest`) | Time |
|---|---|---|---|---|---|
| UCI Online Retail, 541,909 lines, 176 MB sheet | 305 | 2,048 / 16,349 / 93,979 | 2 | 2011-10-05, 46,338 units (the busiest, 2011-12-09, has 93,979); a normal day has 17 % of it | read 6.7 s, cut 2.7 s, peak 620 MB |
| UCI Online Retail II, 1,050,926 lines, two sheets of a year each (149 and 160 MB) | 604 | 2,048 / 16,261 / 126,182 | 14 | the same day; the busiest, 2010-09-27, has 126,182 units; a normal day has 13 % | read 15 s, cut 4.9 s, peak 960 MB |

Both sheets of Online Retail II are read one after the other, because the second has the same header; the note says which sheets
and asks to check they are not copies. The busiest day is often a wholesale day (2011-12-09: 44 orders of 1,625 lines carry 93,979
units, a few rows above 1,000 units each), so the units, not the lines, say what the engine must pick. Left out as returns: 10,624 rows
(484,531 units) and 22,950 rows (1,064,078 units).

**Limits and what a laptop does:** the reader holds the file as text and as rows, about **0.9 MB of memory per 1,000 rows** and about
**4 s per million rows** for parsing and cutting (measured on a 960,000-row, 69 MB CSV with 31 days: 3.6 s, 880 MB peak). The tool
reads up to **2,000,000 rows** (about 1.8 GB; a browser tab may stop earlier) and, for an `.xlsx`, **256 MB of unpacked XML per sheet**
(the widest real sheet seen, 160 MB; a bound is kept so a zip bomb stops); a file as text cannot pass about 500 MB, the longest string
Node holds. A bigger file is refused in one sentence with what to do (one month at a time). Reading a workbook costs about 6 s per
100 MB of sheet XML: the larger part of the 15 s above.

What the reader does now (`lab/lib/orders.js`, `csv.js`, new `xlsx.js`; one alias list, no per-shop code paths):

- **Headers:** `InvoiceNo`, `Invoice`, `StockCode`, `Order_Num`, `Product_ID`, `ACT_QTY` (the quantity picked; `REQ_QTY` is not an alias),
  `InvoiceDate`, `DT_START` and the earlier shop labels are in the one alias list. A header is looked for in the first five lines
  (Smart Store's notice line); a header repeated directly below it is skipped and said (the Bartholdi file has a second row of header-like words under the real header).
- **Returns:** a negative or zero quantity is left out, not refused, and the answer says how many rows and units (a cancellation
  invoice `C...` always had negative quantities in both UCI cuts: 26 and 49 rows, none positive, so no prefix rule is needed). A quantity that is not a number
  stays an error with its line; `1,0` and `1.000,0` count as whole numbers only in a file whose separator is not the comma.
- **Dates:** `22/12/2026 09:10`, `22.12.2026`, `12/22/2026 09:10 AM`. The order of day and month is decided from the whole column (a first or
  second number above 12; dots mean day first; else the reading that keeps the file in fewer days), the warning says which reading
  was used, and a column that cannot be decided is refused with one sentence. A mixed column is refused.
- **Empty order or SKU:** that row's error only; it no longer also shows as `"" is not in this warehouse`.
- **SKUs:** when none of the file's SKUs is the warehouse's, all are mapped by demand rank and the answer says so (in `readOrders`, so
  `check_orders`, `run` and `people` agree). One unknown SKU among known ones is still an error: that is a typo.
- **XLSX:** the first sheet with an order and a SKU column, shared and inline strings, numbers, dates of the 1900 and the 1904 system
  to the second in UTC, only the parts needed are unpacked, a sheet over 100 MB (about 300,000 rows) is refused with what to do, a
  declared size is not believed (the inflate step stops at the bound), a DOCTYPE is refused, and a password-protected workbook (Smart Store)
  or an old `.xls` gets one sentence. A day of 5,300 rows takes 80 ms; the whole 176 MB Online Retail sheet is refused in under a second
  without unpacking it. Only `inflate()` uses `node:zlib`, for the browser later. A fuzz of 600 damaged copies gave only readable errors.
- **Size:** 50,000 rows parse in about 0.04 s and `readOrders` takes about 0.15 s (Node 26 on this PC); above 50,000 pairs the file is
  refused with the sentence "Keep the rows of one day".
- **Own additions to what was asked:** dots between the numbers (`22.12.2026`) are read day first without needing a number above 12 (a
  convention, not a proof); there is no `C...` prefix rule (a negative quantity covers every cancellation row in the two UCI cuts, 26 and 49
  rows, none positive); `readOrders` now maps an all-foreign SKU list by demand by itself, so `run` does too, not only `check_orders`.
- Earlier: Odoo's carried-down order number (counted and said), `[CODE] Name` read as `CODE`, and the labels of Shopify, Amazon, eBay, Odoo,
  Cafe24, Coupang and Smart Store.


## Shop export formats, checked against official documentation and sample files

"Seen" means a genuine or sample file was read; the official help page was read in every row.

| Shop | File | Header | Second row of an order | Notes |
|---|---|---|---|---|
| Shopify | CSV, UTF-8, comma only (help page) | line 1; 71 columns on the help page, 24 to 79 in real files | order id and `Created at` repeat, the rest is blank except the `Lineitem ...` columns (**seen**: 295 such rows in Zenodo 24670807, an edited export). Shopify's own help page says only "many of the fields are left blank"; a docs-built sample also blanks `Created at` | The reader needs only `Name`, `Created at`, `Lineitem sku`, `Lineitem quantity`. Time looks like `2025-07-01 06:18:00 -0700` in sample files. A BOM is not confirmed. |
| WooCommerce | core: Analytics > Orders CSV | `Date,Order #,N. Revenue (formatted),Status,Customer,Customer type,Product(s),Items sold,Coupon(s),Net Sales,Attribution,Payment method` (source code) | one row per order; items sit in one text cell (`2x Name, 1x Other`) | **No SKU in core**, so the reader refuses it. The common plugin (Advanced Order Export) lets the user choose fields; its default is one row per product with order columns repeated, and an option blanks them after the first row (the reader reads both). No real export seen. |
| Amazon | tab-separated flat files (XML also) | line 1. All Orders: `amazon-order-id, ... purchase-date, ... sku, ... quantity`. Order Report and Unshipped: `order-id, ... sku, ... quantity-purchased`. | one row per order item, order id repeated | A real All Orders header differs from the docs (no `order-item-id`; extra columns): match by name. Times are ISO, UTC. Encoding is mostly UTF-8, some Windows-1252, JP Shift-JIS. |
| eBay | CSV (Seller Hub > Orders > Download) | the help page lists 81 US columns: `Sales Record Number, Order Number, ... Item Number, Item Title, Custom Label, ... Quantity, Sold For, ... Sale Date` | **unconfirmed**; a third-party importer says a summary row is followed by one row per item | Third parties report notice lines above the header and a total row below (unconfirmed). The date format is unconfirmed and the CSV may carry a date only. Titles change with the marketplace. |
| Odoo | CSV or XLSX; the user chooses the fields | no fixed header; typical `Order Reference, Order Date, ... Order Lines/Product, Order Lines/Quantity` (official sample files) | **order reference, customer and date are blank** (official docs sample and forum) | Product reads `[FURN_7777] Office Chair`. A separate Internal Reference field is unconfirmed. |
| Naver Smart Store | **XLSX only**, protected by a password the seller sets | **line 2** (line 1 is a notice that must be deleted); 70+ columns, chosen by the seller | one row per `상품주문번호`; blank pattern not seen | Needs removing the password and saving as CSV; `주문일시` looks like `2022.05.19 11:15:21`. Headers get renamed over time (2024). |
| Coupang Wing | upload takes XLSX or CSV; the **download format is unconfirmed** | line 1 (one guide); about 39 columns; verbatim list not seen | one row per option (`옵션 ID`); repeat or blank unconfirmed | No seller SKU column confirmed; `옵션 ID` stands in. |
| Cafe24 | **CSV**, UTF-8 (help pages), comma | verbatim default header not seen | the order number **repeats** for each item (help page) | Labels in the tests come from Cafe24's import template, not from an export. |
| Godomall | unconfirmed | unconfirmed | unconfirmed | Forms are set by the admin. |

Not seen anywhere: a genuine, unedited export from eBay, Odoo, WooCommerce, Naver, Coupang or Cafe24. One real file from
each would settle the open cells. The reader decodes files as UTF-8 only (`lab/lib/spec.js`, outside the files I may edit):
a CSV that Excel saved on a Korean Windows computer is CP949 and arrives garbled.

## The table

Columns: whether the record holds order lines with SKU, where each SKU stands, a layout, and a pick log (worker, time, place
of each pick). "Checked": OPENED = files read here; API = record metadata read here; PAGE = a search agent read the page and
it was not re-checked. Licences are quoted as the record shows them. "SYNTHETIC" or "real" is given with how it is known.

| # | Dataset | Licence | Size, period | Orders / time | Locations | Layout | Pick log | Real or synthetic | Access | Checked | Use |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Footwear warehouse (the dataset behind this simulator) (`doi:10.17632/pf2w725pw3.1`) | CC BY 4.0 | 2023-01-05 to 2023-03-28 | yes / waves at minute level | yes (rack layout from CAD) | yes | no | real; stock is synthetic | open | OPENED (earlier) | USED TO BUILD THE MODEL |
| 2 | THOR people tracks (`zenodo.org/records/3382145`) | CC BY 4.0 | 2019 | no | no | no | no (tracks only) | real lab | open | OPENED (earlier) | USED FOR CALIBRATION |
| 3 | Task Interleaving (reach truck) (`zenodo.org/records/21469786`) | MIT | Jan, 30 daily rows | no | no | no | no | real | open | OPENED (earlier) | USED FOR CALIBRATION |
| 4 | SmartWMS picking times (`github.com/samrabehic/wms-picking-time-prediction-dataset-results`) | none (read numbers only, never redistribute) | 15 MB, 68,187 picks; not stated | partial (hashed article, quantity) / no | hashed pick and previous location | no | partial (duration, walk and pick split, distance; no worker, no clock time) | real (operations) | open | OPENED (earlier) | USED FOR CALIBRATION |
| 5 | Georgia Tech / Bartholdi 'dataset 3' (wholesale distributor, piece picks) (`www2.isye.gatech.edu/~jjb/wh/book/supplement/projects/dataset3/index.html`) | none stated; asks to acknowledge 'This data courtesy of warehouse-science.com' outside ISyE 6335 | picks.csv.zip 29 MB (149 MB, 2,079,012 picks); SKUs.csv.zip 45 KB; 2017-01-03 to 2017-05-31, 129 days | yes (ORDER_ID, SKU, ACT_QTY, REQ_QTY) / clock time to the second, 'MM/DD/YYYY hh:mm:ss AM' | yes (FROM_LOC, 16,326 codes) | no coordinates in the files; the only figure on the page is a PROPOSED forward-pick layout (a mezzanine that does not exist yet), so locations cannot be decoded against it | YES: PICKER, DT_START, SKU, FROM_LOC, ORDER_ID | real ('adapted from a real warehouse ... as received from the client') | open, anonymous | OPENED | MODEL CHECK (unit times) / STRESS |
| 6 | DaRA (Fraunhofer IML / TU Dortmund lab) (`zenodo.org/records/10468175 (doi 10.5281/zenodo.10468175)`) | CC BY-NC 4.0 (Zenodo record) | 150.4 GB in 27 files; WMS__movement_data.csv 58.7 KB, BLE zip 160 MB, Documentation.pdf 51.9 MB; 2024-05-22 to 2024-05-24, 6 sessions | partial (3 orders in Documentation.pdf) / clock time, 'dd.mm.yy hh:mm:ss' | yes (R1.1.6.A style codes) | documented as 8 rack complexes, 5 aisles (Documentation.pdf, not read) | YES: 540 picks, 18 subjects, subject + time + location + item + quantity; BLE tracks of 3 carts | real, but a staged lab replica (18 subjects), not production | open | OPENED (csv, Overview, Scheme_Files); Documentation.pdf downloaded, not read | USED FOR CALIBRATION (the WMS csv: 270 picks, inter-pick p90/p50 = 2.71, docs/sim/calibration.md section 1) |
| 7 | CorVS (Nagoya Univ., ceiling cameras + phones) (`zenodo.org/records/17745683`) | CC BY-NC 4.0 | 2.6 GB; trajectory.zip 3 MB; 2024-10-03, one hour | no | no | no (image pixels, 0.01 m/px, video shows the floor) | no pick log; WORKER TRACKS: 463 tracks at 2.5 Hz, 28 workers with phone sensors | real warehouse | open | OPENED (README, trajectory csv) | MODEL CHECK (walking only) |
| 8 | Warehouse Item Picking Optimization (Rybickova) (`zenodo.org/records/14211836 (doi 10.5281/zenodo.14211836)`) | NONE STATED (metadata: open access only) | 28.2 MB orders.csv, 721,905 lines; 3 smaller files; orders 2023-10-26 to 2024-01-24 (91 days); collected 2024-02 | yes (Order_Num, Product_ID); 131,839 orders; 1,426 SKUs / date only | yes (Address = aisle + position; 1,426 addresses) | schematic map (warehouse_map.ods) | no | LIKELY SYNTHETIC (no statement of origin): lines per order are uniform from 1 to 10 (about 13,300 orders each), daily volume is flat (7,691 to 8,106 lines, no weekday pattern), the 10 busiest SKUs hold 2.7% of lines, every SKU has exactly one address | open | OPENED | STRESS (largest order stream with a location per line; probably generated); NOT shippable |
| 9 | UCI Online Retail II (`archive.ics.uci.edu/dataset/502/online+retail+ii (doi 10.24432/C5CG6D)`) | CC BY 4.0 (UCI page: 'licensed under a Creative Commons Attribution 4.0 International (CC BY 4.0) license') | 45.6 MB zip with one xlsx; 1,067,371 lines; 2009-12-01 to 2011-12-09 | yes (Invoice, StockCode, Quantity) / clock time to the minute | no | no | no | real (UK online retailer, gift-ware, many wholesale buyers) | open, anonymous | OPENED (first sheet) | PAGE EXAMPLE candidate (see limits) / STRESS |
| 10 | UCI Online Retail (`archive.ics.uci.edu/dataset/352/online+retail (doi 10.24432/C5BW33)`) | CC BY 4.0 (same sentence on the UCI page) | 23.7 MB zip with one xlsx; 541,909 lines; 2010-12-01 to 2011-12-09 | yes (InvoiceNo, StockCode, Quantity) / clock time to the minute | no | no | no | real | open, anonymous | OPENED | STRESS |
| 11 | Pet Company X: Shopify order records (UP Los Banos practicum) (`zenodo.org/records/24670807`) | CC BY 4.0 | 327 KB xlsx, 1,560 lines; 2026-01-01 to 2026-06-30 | yes (order id, Lineitem sku, Lineitem quantity) / clock time ('Created at') | no | no | no | real Shopify export, edited by the authors (Name renamed 'Order ID', Email removed) | open | OPENED | PAGE EXAMPLE (a Shopify export, small) / header evidence |
| 12 | Pet Company X: warehouse invoice records (`zenodo.org/records/24670847`) | CC BY 4.0 | 947 KB xlsx; 2026-01 to 2026-06 | no (charges) | no | no | no | real | open | API | nothing for the simulator |
| 13 | E-Commerce Dataset (Roy and Bansal, South Asian retailer) (`doi:10.17632/ggbkd8ck3x.1`) | CC BY 4.0 (Mendeley API) | 5.15 MB xlsx; 100,000 records; 2020 (period not stated) | yes (order_id, prod_sku, prod_qty) / order_date and shipped_at 'time and date' (unconfirmed) | no | no | no | real per description (not verifiable) | file download is blocked for scripts (Cloudflare challenge); needs a browser | API (metadata only) | STRESS (single-line orders dominate) if a browser download is allowed |
| 14 | VillanovaAI Temporal Logistics Inventory Movements (Hugging Face) (`huggingface.co/datasets/VillanovaAI/Temporal_Logistics_Inventory_Movements`) | cc-by-4.0 (tag) | 358.5 MB csv; not shown | partial (document number and line) / clock time (card: date + HH:MM:SS) | yes (plant, area, aisle, position, cell) | no | UNCONFIRMED but shaped like one: operator + terminal + clock time + location per movement | unconfirmed (field names look like an Italian warehouse system) | GATED, manual approval, login needed | API (card seen by an agent; the file is gated) | MODEL CHECK, if approved |
| 15 | Committing to Customer Orders in Online Retail (DataverseNL replication data) (`doi:10.34894/QLMBMK`) | CC BY-NC 4.0 (API) | Orders.csv 15.5 MB, FCs.csv 1.3 MB; not stated | yes (masked orders) / unconfirmed | no | no | no | real, masked (description) | open | API (file list) | STRESS |
| 16 | KIT Benchmark Instances for Manual Warehouse Order Picking (`doi:10.35097/mwsv59v8sk9sqaan`) | CC BY 4.0 | 2.0 GB tar; published 2026-04-29 | yes (order stream per shift, JSON) / unconfirmed (due dates, arrivals) | yes | yes (graph with parallel aisles, cross aisles) | no | SYNTHETIC ('Die Parameter sind synthetisch') | open | PAGE | STRESS (layouts, many shifts) |
| 17 | Artificial generated order picking data (Univ. Hamburg) (`doi:10.25592/uhhfdm.1645`) | CC BY 4.0 | 1.7 MB, 8 files; 2020 | yes / a placement timestamp (granularity not shown) | no (aisle capacities only) | no | no | SYNTHETIC ('artificial') | open | PAGE | nothing |
| 18 | Valle / Arbex order picking instances (UFMG) (`homepages.dcc.ufmg.br/~arbex/orderpicking.html`) | none stated | orders.tar.gz, largeInstances.tar.gz, layouts; n/a | yes (no times) / no | yes (1,560 SKUs) | yes (8 or 16 aisles) | no | layouts SYNTHETIC (Perl generator); orders FoodMart-derived | open | PAGE | STRESS (layout) |
| 19 | Henn and Waescher batching instances (OVGU, OPTSICOM URJC) (`grafo.etsii.urjc.es/optsicom/obp.html`) | none stated | 144 and 400 instances; n/a | yes / no | yes | yes | no | SYNTHETIC (inferred) | open | PAGE | STRESS |
| 20 | Zalando batching-benchmarks (`github.com/zalandoresearch/batching-benchmarks`) | MIT | instances.zip 87 MB; n/a | yes / unconfirmed | yes | yes | no | generator shipped; real or generated unconfirmed | open | PAGE | STRESS |
| 21 | Warehouse layout, Cross Aisle Location Problem (Redmer) (`doi:10.17632/dkhhpp37nj.1`) | CC BY 4.0 | one xlsx, 50 KB; 2022 | no (retrieval probabilities) / no | yes (about 13,750 locations, 17 aisles, 2,100 SKUs) | yes (map) | no | real per description (a logistics company) | open | PAGE | STRESS (a real layout) |
| 22 | Soto-Pinedo DataSet (UPC Peru) (`doi:10.17632/z52n5dnbxk.1`) | CC BY 4.0 | 6 xlsx, 10.6 MB (DATA PICKING.xlsx 38 KB); 2025 | unconfirmed / unconfirmed | unconfirmed | unconfirmed | unconfirmed | 'historical operating data' of a distribution centre; simulated 300 days | open | PAGE (file names via API listing by an agent) | CHECK BY HAND |
| 23 | Dos Pinos (warehouse-science.com) (`warehouse-science.com/wh/projects/DosPinos/main.html`) | 'copyrighted and proprietary ... for the purposes of this course only' | picks.xls; 29 Nov to 04 Dec (year not stated) | yes (ORDERKEY, SKU, QTY) / date only | yes (LOC) | yes (dwg, pdf) | no | real (a company) | open links, course use only | PAGE | NOT USABLE (licence) |
| 24 | S. P. Richards (warehouse-science.com) (`warehouse-science.com/wh/projects/spr/main.html`) | same course-only sentence | sales history 21.8 MB, item master, bin locations, 2 AutoCAD files; not stated | yes / unconfirmed | yes (bins) | yes (CAD) | no | real (pick tickets of a DC) | open links, course use only | PAGE | NOT USABLE (licence) |
| 25 | Swiggy Warehouse Level Picklist Optimization (Kaggle, a third-party upload) (`doi:10.34740/kaggle/dsv/14267669`) | Apache 2.0 (from a search summary of the Kaggle page) | 275 MB; not shown | yes (orderid, sku, orderqty) / date (dt) at most | zone + binrank only | no | no (picklists) | anonymised hackathon data (real) | Kaggle login for download; page would not render | PAGE (agent) | STRESS, if a login is accepted |
| 26 | picking-route sample (Samir Saci) (`github.com/samirsaci/picking-route (static/in/df_lines.csv)`) | MIT (README badge; GitHub API field empty) | 5,000 lines; 2018 (dates seen) | yes (OrderNumber, SKU, PCS) / date only | yes (Location, Alley, Cell, Coord in metres) | implied by Coord | no | unconfirmed (tutorial sample, origin not stated) | open | header and 3 lines read here | PAGE EXAMPLE if real (a MIT file with locations) |
| 27 | Olist Brazilian E-Commerce (`kaggle.com/datasets/olistbr/brazilian-ecommerce`) | CC BY-NC-SA 4.0 (secondary page) | about 135 MB; 2016-2018 | yes (order items; product ids) / purchase timestamps (unconfirmed) | no | no | no | real, anonymised marketplace | Kaggle login | PAGE (agent) | STRESS, if a login is accepted |
| 28 | Instacart Market Basket Analysis (Kaggle upload) (`kaggle.com/datasets/psparks/instacart-market-basket-analysis`) | CC0 (upload page) | 713 MB; n/a | yes (basket items) / hour of day only (unconfirmed) | no | no | no | real is unconfirmed; the upload page gives no provenance | Kaggle login | PAGE (agent) | nothing |
| 29 | JD.com MSOM 2020 Data Driven Research Challenge (`doi:10.1287/msom.2020.0900; huggingface.co/datasets/a6687543/MSOM_Data_Driven_Challenge_2020`) | mirror says odbl and 'All CopyRights are reserved by JD.com'; original members only | 1.03 GB; March 2018 | yes (31,868 SKUs) / unconfirmed | no | no | no (no picking or packing times) | real | mirror open; original MSOM members | PAGE (agent) | STRESS (orders only), licence conflict |
| 30 | MSOM 2018 Cainiao challenge data (`tianchi.aliyun.com (via INFORMS MSOM)`) | not stated | unknown; unknown | unconfirmed | unconfirmed |  | no | real | MSOM membership + invitation code + Tianchi account | PAGE (agent) | NOT REACHABLE |
| 31 | Steel Logistics OCEL (Zenodo 24495159) (`zenodo.org/records/24495159`) | CC BY 4.0 | 76 MB sqlite; 2026 | no / event timestamps | storage areas | no | crane/vehicle/conveyor event log, not picking | real, reconstructed from a company database | open | PAGE (agent) | nothing |
| 32 | Dynamic storage assignment (Zenodo 18229759) (`zenodo.org/records/18229759`) | CC BY 4.0 | 1.1 MB accdb; 130 days | no | lanes | no | storage and retrieval transactions (AS/RS) | real industrial case (food and beverage) | open | PAGE (agent) | nothing |
| 33 | AIST PDR Challenge 2017 / xDR Challenge 2018 (Japan) (`unit.aist.go.jp/rihsa/pdr-warehouse2017/; unit.aist.go.jp/rihsa/xDR-Challenge-2018/`) | none stated | unknown; 2017: 8 workers, 3 h each; 2018: one week, 34 employees | no (shelf ids, not SKUs) / Unix time | shelf number + x,y,z | yes (map, shelf csv, BLE beacons) | YES: worker, time picked, shelf, picks | real working warehouse | email AIST for an access pass; a registration for test data | PAGE (agent) | MODEL CHECK, if access is granted |
| 34 | Frameworx / Daiwa logistics open-data contest 2016, 2017 (`daiwa-open-challenge.jp/2016/2016-j.html; contest.frameworxopendata.jp`) | contest agreement: no commercial use, no redistribution | unknown; 2016-02-17 (one afternoon); 2017 | 2016: no; 2017: unconfirmed / clock time | shelf number + xy | warehouse_map | 2016: worker position log and work log (HANDY_PICK ...), about 720 picks (blog) | real (TRUSCO warehouse, 2016) | registration with approval; data probably withdrawn | PAGE (agent) | NOT REACHABLE |
| 35 | ECGLS WMS extracts on the Industrial Data Portal (idx.or.kr): picking, shipping, location hit rate, stock (`idx.or.kr/portal/data/search/02540501-e9f1-5ffb-b52e-466072f9ac55 (and siblings)`) | KOGL type 1 on sibling pages; picking page blank | csv; no preview; 2021-22 | unconfirmed / date only on the sibling pages | unconfirmed | no | UNCONFIRMED (title 'picking BASEFACT') | real (3PL) probably | paid, purchase link did not resolve | PAGE (agent) | ASK THE PORTAL |
| 36 | DACON smart warehouse shipping delay (`dacon.io/competitions/official/236696/data`) | not stated; registration required | 250,000 x 94; 2026 | no (aggregates) / 15-minute slots | no | categorical metadata | no | SYNTHETIC (simulation snapshots) | login | PAGE (agent) | nothing |
| 37 | CJ Logistics Future Tech Challenge 2025, task 2 (order picking) (`teschallenge.cjlogistics.com`) | no public data page | unknown; 2025-06-23 to 07-21 | probably | probably |  |  | real, not public | not public | PAGE (agent) | NOT REACHABLE |
| 38 | Fraunhofer IIS Warehouse Dataset (`fraunhofer.de (camera positioning)`) | non-commercial research only | unknown; unknown | no | no | yes | no | real | open | PAGE (agent) | nothing |
| 39 | Chinese data-asset registry notices: order picking efficiency data set; storage picking route optimisation data set (`selectdataset.com listing`) | none | claims 32 million records; 2025 | claims yes / claims | claims shelf coordinates |  | claims picker start/end and path | unconfirmed | registry notice only; no download seen | PAGE (agent) | NOT REACHABLE |
| 40 | SLAPRP instances (Silva 2020, Guo 2021) (`zenodo.org/records/7866860`) | CC BY 4.0 | 81 KB zip + results xlsx; 2023 | yes (instance form) | yes | yes | no | SYNTHETIC or generated (origin not stated) | open | PAGE | STRESS (small) |
| 41 | SLAPRP instances, newer record (`zenodo.org/records/23170442`) | CC BY 4.0 | 81 KB zip + 193 KB xlsx | yes (instance form) | yes | yes | no | SYNTHETIC or generated | open | PAGE | STRESS (small) |
| 42 | S_OPP_MP_OSG synthetic datasets (`zenodo.org/records/17989936`) | CC BY 4.0 | 96 KB | yes | yes | yes | no | SYNTHETIC (stated) | open | PAGE | nothing |
| 43 | Order picking solver results and code (Bock, Boysen et al.) (`zenodo.org/records/14186115`) | CC BY 4.0 | Results.csv 3.7 MB + code 0.5 MB | yes (Example.OPP layout file) | yes | yes | no | results of a solver, not logs | open | PAGE | nothing |
| 44 | MAPD warehouse benchmark (layouts in LIF + order files) (`zenodo.org/records/20159708`) | CC BY 4.0 | 2.4 MB | yes | yes | yes | no | SYNTHETIC ('generated using the Lay2Graph-MAPD framework') | open | PAGE | STRESS (small) |
| 45 | JOBASRPRDTW instances (`zenodo.org/records/21905886`) | CC BY 4.0 | 143 MB, 120 instance fixtures | yes | yes | yes | no | SYNTHETIC or generated | open | PAGE | nothing |
| 46 | JOBASRPRDTW (code MIT, data CC BY 4.0) (`zenodo.org/records/21878492`) | MIT (code); CC BY 4.0 (data) |  | yes | yes | yes | no | SYNTHETIC or generated | open | PAGE | nothing |
| 47 | GNN picking data (`zenodo.org/records/24548377`) | CC BY 4.0 | 1.4 MB | yes | yes | yes | no | SYNTHETIC or generated (unconfirmed) | open | PAGE | nothing |
| 48 | Mobile-rack picker routing, 360 instances (`zenodo.org/records/2672882`) | CC BY 4.0 | 377 KB | yes | yes | yes | no | SYNTHETIC or generated (unconfirmed) | open | PAGE | STRESS (small) |
| 49 | U-shaped layout and item assignment instances (USLPP) (`zenodo.org/records/3364271`) | CC BY 4.0 | 5 MB | yes | yes | yes | no | SYNTHETIC or generated (unconfirmed) | open | PAGE | nothing |
| 50 | PRP-UW picker routing instances (`zenodo.org/records/4671869`) | CC BY 4.0 |  | yes | yes | yes | no | SYNTHETIC or generated (unconfirmed) | open | PAGE | nothing |
| 51 | U-shaped warehouse picker routing instances (`zenodo.org/records/4671870`) | CC BY 4.0 | 59 KB | yes | yes | yes | no | SYNTHETIC or generated (unconfirmed) | open | PAGE | nothing |
| 52 | 760 randomly generated picking instances (`zenodo.org/records/4667674`) | CC BY 4.0 | 2.7 MB | yes | yes | yes | no | SYNTHETIC (randomly generated) | open | PAGE | nothing |
| 53 | Single Picker Routing instances (`zenodo.org/records/15168521`) | CC BY 4.0 | 3.26 GB and 6.08 GB (no description) | unconfirmed | unconfirmed | unconfirmed | no | SYNTHETIC or generated (inferred) | open | PAGE | nothing |
| 54 | RMFS order files and order_locations.xlsx (`zenodo.org/records/19145258`) | unknown |  | yes | yes | unconfirmed | no | SYNTHETIC or generated (unconfirmed) | open | PAGE | nothing |
| 55 | MAPF warehouse maps (`zenodo.org/records/24438183`) | unknown |  | no | no | yes (maps only) | no | unconfirmed | open | PAGE | nothing |
| 56 | Order picking code and instances (`zenodo.org/records/8273635`) | unknown |  | unconfirmed | unconfirmed | unconfirmed | no | unconfirmed | open | PAGE | nothing |
| 57 | E-grocery order parameters (Univ. of Vigo) (`zenodo.org/records/4677294`) | CC BY 4.0 | 4.7 KB | parameters only | no | no | no | real ('collected from the database of the company'), not orders | open | PAGE | nothing |
| 58 | Warehouse Daily Volume (`zenodo.org/records/7876512`) | CC BY 4.0 | 171 KB | unconfirmed | no | no | no | unconfirmed | open | PAGE | nothing |
| 59 | Case picking, anonymised (`zenodo.org/records/24936208`) | unknown | 349 MB zip (description empty) | unconfirmed | unconfirmed | unconfirmed | no | anonymised real? unconfirmed | open | PAGE | CHECK BY HAND |
| 60 | Dual-event picking dataset (`zenodo.org/records/17846172`) | unknown | 344 MB npz (no description) | unconfirmed | no | no | no | unconfirmed; probably not a warehouse | open | PAGE | nothing |
| 61 | Taobao data set (`zenodo.org/records/14198398`) | CC BY 4.0 | 8.7 GB (no description) | unconfirmed | no | no | no | unconfirmed | open | PAGE | nothing |
| 62 | ARHyMST anonymised retail transactions (`zenodo.org/records/20788609`) | CC BY 4.0 | 71 MB zip | product groups only (46 groups) | no | no | no | real? 14.9 M product records aggregated | open | PAGE | nothing |
| 63 | AR versus paper order fulfilment user study (`zenodo.org/records/18456075`) | CC BY-NC-ND 4.0 | 43 KB | no | no | no | no | real study: task completion times | open | PAGE | nothing |
| 64 | WarehouseGame telemetry (`zenodo.org/records/21341304`) | CC BY 4.0 | 17 to 41 KB | no | no | no | no | real: 67 players of a picking game | open | PAGE | nothing |
| 65 | Picker-Assistant Robot dataset (`zenodo.org/records/24678452`) | CC BY 4.0 | about 3 GB | no | no | no | ground-truth tracks of order pickers in three SIMULATED warehouses (Gazebo) | SYNTHETIC (simulated) | open | PAGE | nothing |
| 66 | Teleoperated order-picking ROSBAG (Soongsil Univ.) (`zenodo.org/records/14625181`) | CC BY 4.0 | 857 MB; 2025-01 | no | no | no | robot-arm logs | real lab | open | PAGE | nothing |
| 67 | DEDICAT 6G smart warehousing robots (`zenodo.org/records/10793054`) | CC BY 4.0 | 886 KB | no | no | 3 x 2 m test area | robot position and KPIs | real test | open | PAGE | nothing |
| 68 | LARa (human activity recognition, picking mock-up) (`zenodo.org/records/3862782`) | CC BY-NC 4.0 | 31 GB | no | no | no | motion capture, IMU, video; no picks | real people in a lab | open | PAGE | nothing |
| 69 | CAARL (mocap with carts and racks) (`zenodo.org/records/5680951`) | CC BY-NC 4.0 | 11 GB | no | no | rack and cart positions | motion capture of 2 subjects, 140 min | real lab | open | PAGE | nothing |
| 70 | OpenPack (packing, Osaka Univ.) (`zenodo.org/records/11059235`) | CC BY-NC-SA 4.0 | 8.7 GB | no | no | no | packing only (scan timestamps) | real people in a lab | open | PAGE | nothing |
| 71 | MotionMiners missplacement (`zenodo.org/records/8272091`) | CC BY 4.0 | 431 MB | no | no | no | body-worn IMU, 7 subjects | real people in a lab | open | PAGE | nothing |
| 72 | Safelog human localization, Fraunhofer IML (`zenodo.org/records/4456051`) | CC BY 4.0 | 22 to 48 GB | no | no | marker coordinates | camera recordings of people | real | open | PAGE | nothing |
| 73 | Safelog human localization, Swisslog (`zenodo.org/records/4456723`) | CC BY 4.0 | 22 to 48 GB | no | no | racks_coordinates.txt | camera recordings of people | real | open | PAGE | nothing |
| 74 | Safelog human localization, Zagreb (`zenodo.org/records/4456062`) | CC BY 4.0 | 22 to 48 GB | no | no | no | camera recordings | real; the site may not be a warehouse (README images named 'library') | open | PAGE | nothing |
| 75 | Safelog UWB propagation simulation (`zenodo.org/records/4382347`) | unknown |  | no | no | no | no | SYNTHETIC or generated | open | PAGE | nothing |
| 76 | Forklift indoor positioning (`zenodo.org/records/1331988`) | CC BY-NC-SA 4.0 | 6.2 GB | no | no | no | forklift positions | real | open | PAGE | nothing |
| 77 | Steel Logistics OCEL (crane, vehicle, conveyor events) (`zenodo.org/records/24495159`) | CC BY 4.0 | sqlite 76 MB, json 40 MB, xml 42 MB; 2026 | no | storage areas | no | 863,948 events in a steel plant, not picking | real, reconstructed from a company database | open | PAGE | nothing |
| 78 | Dynamic storage assignment, deep-lane shuttle AS/RS (`zenodo.org/records/18229759`) | CC BY 4.0 | 1.1 MB accdb; 130 days | no | lanes | no | storage and retrieval transactions (AS/RS) | real industrial case, food and beverage | open | PAGE | nothing |
| 79 | Joint order batching and picker routing instances (`doi:10.17632/gvbb396xvm`) | CC BY 4.0 | 79.5 MB | yes (baskets from two years of a supermarket chain's anonymised purchases, via Briant 2020 and Valle 2017) | yes | yes | no | REAL-DERIVED baskets; sturdiness added at random | open | PAGE | STRESS (real baskets, a layout) |
| 80 | Simulation outputs, 621 M simulated orders (Ho and Tikno) (`doi:10.17632/49r2pmymrm`) | CC BY 4.0 | 291 MB | yes (simulated) | no | no | no | SYNTHETIC (simulation output) | open | PAGE | nothing |
| 81 | O2O grocery order set, 60 days x 4,000 orders, 1,200 items (Zhang) (`doi:10.17632/jnw2mr2vyw`) | CC BY 4.0 | 13.7 MB | yes / arrival 0 to 750 (unit unstated) | no | no | no | SYNTHETIC or assumed volumes (stated for kgpyz4cmjg and dx7sds7ms8) | open | PAGE | nothing |
| 82 | O2O grocery order set (Zhang) (`doi:10.17632/hvkcs9v8r3`) | CC BY 4.0 | 140 MB | yes / arrival 0 to 750 (unit unstated) | no | no | no | SYNTHETIC or assumed volumes (stated for kgpyz4cmjg and dx7sds7ms8) | open | PAGE | nothing |
| 83 | O2O grocery 30 days x 4,000 orders, 800 SKUs, storage-assignment .mat (Zhang) (`doi:10.17632/kgpyz4cmjg`) | CC BY 4.0 | 20 MB | yes / arrival 0 to 750 (unit unstated) | no | no | no | SYNTHETIC or assumed volumes (stated for kgpyz4cmjg and dx7sds7ms8) | open | PAGE | nothing |
| 84 | O2O grocery 28 days (Zhang) (`doi:10.17632/xvt2rctftm`) | CC BY 4.0 | 3.1 MB | yes / arrival 0 to 750 (unit unstated) | no | no | no | SYNTHETIC or assumed volumes (stated for kgpyz4cmjg and dx7sds7ms8) | open | PAGE | nothing |
| 85 | O2O grocery order set (Zhang) (`doi:10.17632/dx7sds7ms8`) | CC BY 4.0 | 1.9 MB | yes / arrival 0 to 750 (unit unstated) | no | no | no | SYNTHETIC or assumed volumes (stated for kgpyz4cmjg and dx7sds7ms8) | open | PAGE | nothing |
| 86 | RMFS order sets, 1,000 to 1,000,000 orders, 500 SKUs (`doi:10.17632/9gs7krk86r`) | CC BY 4.0 | 33 MB | yes | yes (some) | yes (some) | no | SYNTHETIC (generated) | open | PAGE | nothing |
| 87 | RMFS order sets (`doi:10.17632/d5pb6tnrg5`) | CC BY 4.0 | 33 MB | yes | yes (some) | yes (some) | no | SYNTHETIC (generated) | open | PAGE | nothing |
| 88 | RMFS order sets ('generated randomly') (`doi:10.17632/tfh8rcwk2w`) | CC BY 4.0 |  | yes | yes (some) | yes (some) | no | SYNTHETIC (generated) | open | PAGE | nothing |
| 89 | RMFS layouts, pod inventory, order sequences (Lu) (`doi:10.17632/tp6jnzwgzm`) | CC BY 4.0 |  | yes | yes (some) | yes (some) | no | SYNTHETIC (generated) | open | PAGE | nothing |
| 90 | Order picking and rack scheduling for RMFS (Zhang) (`doi:10.17632/nk862bmjpx`) | CC BY 4.0 |  | yes | yes (some) | yes (some) | no | SYNTHETIC (generated) | open | PAGE | nothing |
| 91 | RMFS data set (`doi:10.17632/dyjchjbrh7`) | CC BY 4.0 |  | yes | yes (some) | yes (some) | no | SYNTHETIC (generated) | open | PAGE | nothing |
| 92 | RMFS data set (embargoed) (`doi:10.17632/hh3gngd7d5`) | CC BY 4.0 |  | unconfirmed | no | no | no | unknown | embargoed to 2027-04-14 | PAGE | nothing |
| 93 | Simulation outputs (Vieira, UFSCar) (`doi:10.17632/pzjk3hz3yv.1`) | CC BY 4.0 |  | no | no | no | no | SYNTHETIC or generated | open | PAGE | nothing |
| 94 | Store demand for a chilled cross-docking DC (`doi:10.17632/7c8s2vxtnj`) | CC BY 4.0 | 11 KB | per-SKU min, mode, max | no | no | no | real? | open | PAGE | nothing |
| 95 | Spanish metalworking warehouse database (`doi:10.17632/mk8nkgdttb`) | CC BY 4.0 | 565 KB | unconfirmed | no | no | no | unconfirmed | open | PAGE | nothing |
| 96 | Peru auto-parts importer inventory 2025 (`doi:10.17632/rjvxwkfydr`) | CC BY 4.0 |  | no | no | no | no | real? inventory only | open | PAGE | nothing |
| 97 | Indonesian grocery catalogue (`doi:10.17632/gn6bc65zxs`) | CC BY-NC 4.0 |  | no | no | no | no | catalogue | open | PAGE | nothing |
| 98 | Mendeley z3xfgnnfmk (file list empty on the page; API shows 3 files, an xlsx of 13 KB) (`doi:10.17632/z3xfgnnfmk`) | unknown | 13 KB xlsx | unconfirmed | no | no | no | unconfirmed | open | PAGE | nothing |
| 99 | Harvard Dataverse 66KISW: RMFS/instance data (`doi:10.7910/DVN/66KISW`) | CC0 1.0 (DataCite rights) | small | unconfirmed | no | no | no | SYNTHETIC or generated (unconfirmed) | Harvard page blocked for scripts | PAGE | nothing |
| 100 | Harvard Dataverse BWZNT4: instance data (`doi:10.7910/DVN/BWZNT4`) | CC0 1.0 (DataCite rights) | small | unconfirmed | no | no | no | SYNTHETIC or generated (unconfirmed) | Harvard page blocked for scripts | PAGE | nothing |
| 101 | Harvard Dataverse OLTE79: instance data (`doi:10.7910/DVN/OLTE79`) | CC0 1.0 (DataCite rights) | small | unconfirmed | no | no | no | SYNTHETIC or generated (unconfirmed) | Harvard page blocked for scripts | PAGE | nothing |
| 102 | Harvard Dataverse UF9NG9: instance data (`doi:10.7910/DVN/UF9NG9`) | CC0 1.0 (DataCite rights) | small | unconfirmed | no | no | no | SYNTHETIC or generated (unconfirmed) | Harvard page blocked for scripts | PAGE | nothing |
| 103 | Harvard Dataverse R0MO76: replication data, about 0.8 MB (`doi:10.7910/DVN/R0MO76`) | CC0 1.0 (DataCite rights) | small | unconfirmed | no | no | no | SYNTHETIC or generated (unconfirmed) | Harvard page blocked for scripts | PAGE | nothing |
| 104 | Harvard Dataverse 4VDYFD (sibling of ZKAGAK) (`doi:10.7910/DVN/4VDYFD`) | CC0 1.0 | 11 KB, 23 MB, 215 KB, 4 KB files | unconfirmed | no | no | no | unconfirmed | Harvard page blocked for scripts | PAGE | nothing |
| 105 | Harvard Dataverse: data about products location and orders (Flex. Serv. Manuf. J. 2021) (`doi:10.7910/DVN/ZKAGAK`) | rights empty | unknown | unconfirmed | unconfirmed | no | no | unconfirmed | Harvard page blocked for scripts | PAGE | CHECK BY HAND |
| 106 | OSF sb964 thesis benchmark (`osf.io/sb964`) | MIT | small | unconfirmed | no | no | no | unconfirmed | open | PAGE | nothing |
| 107 | OSF dkgjq instance folder (`osf.io/dkgjq`) | CC-By 4.0 | small | unconfirmed | no | no | no | unconfirmed | open | PAGE | nothing |
| 108 | OSF 7r4gn instance folder (`osf.io/7r4gn`) | CC-By 4.0 | small | unconfirmed | no | no | no | unconfirmed | open | PAGE | nothing |
| 109 | OSF acwdf warehouse_data.csv (2.4 KB) (`osf.io/acwdf`) | none | small | unconfirmed | no | no | no | unconfirmed | open | PAGE | nothing |
| 110 | OSF jc7zs Human AGV Interaction (motion data around AGVs) (`osf.io/jc7zs`) | none | small | unconfirmed | no | no | no | unconfirmed | open | PAGE | nothing |
| 111 | Fatigue during a controlled order-picking experiment (`doi:10.6084/m9.figshare.32537058`) | no licence name returned | 3.85 GB pickle | no | no | no | wearable time series, lab experiment | real lab | open | PAGE | nothing |
| 112 | Warehouse trust experiment (`doi:10.6084/m9.figshare.32908883`) | no licence name returned | 190 KB xlsx | no | no | no | no | real lab experiment | open | PAGE | nothing |
| 113 | Warehouse Data NL and BE (131 warehouses, aggregate figures) (`doi:10.6084/m9.figshare.8279426 and doi:10.34894/H0KRN9`) | CC BY 4.0 |  | no (floor space, SKUs, order lines in total) | no | no | no | real, aggregated | open | PAGE | context |
| 114 | RMFS data on figshare (`doi:10.6084/m9.figshare.31173704`) | CC BY 4.0 | 5.6 MB | unconfirmed | no | no | no | SYNTHETIC or generated (unconfirmed) | page blocked (403) | PAGE | nothing |
| 115 | 6D-ViCuT manual packing of cargo in warehouses (`doi:10.5061/dryad.jq2bvq8dv`) | unknown |  | no | no | no | no | real lab? unconfirmed | open | PAGE | nothing |
| 116 | 4TU review appendix (`doi:10.4121/19666290`) | CC BY 4.0 | PDF 3.2 MB | no | no | no | no |  | open | PAGE | nothing |
| 117 | 4TU Dutch distribution-centre geodata (`doi:10.4121/19361018`) | CC BY 4.0 |  | no | no | geodata of buildings | no |  | open | PAGE | nothing |
| 118 | 4TU synthetic data set (`doi:10.4121/bc43e334`) | CC BY 4.0 |  | unconfirmed | no | no | no | SYNTHETIC | open | PAGE | nothing |
| 119 | Bath: 620 SRRP instances (`doi:10.15125/bath-00976`) | CC BY 4.0 |  | yes | yes | yes | no | SYNTHETIC (random generator) | open | PAGE | nothing |
| 120 | RepOD: simulation logs for AMR transport in a factory (`doi:10.18150/0osxeq`) | unknown |  | no | no | no | no | SYNTHETIC or generated | open | PAGE | nothing |
| 121 | NRCT: Order Picking Efficiency, a case study of warehouse operations (`doi:10.14458/rsu.res.2026.77`) | metadata empty |  | unconfirmed | no | no | no | unconfirmed | open | PAGE | nothing |
| 122 | IEEE DataPort indoor localization (UWB + mocap, six people) (`doi:10.21227/wpxw-6v26`) | CC BY 4.0 | 81 MB | no | no | no | positions of six people on an industrial site | real, not a warehouse | IEEE login | PAGE | nothing |
| 123 | ScienceDB: data for order picking with picker and cart decoupling (`doi:10.57760/sciencedb.09586`) | ODC-BY (search summary) | 15.8 MB | yes (pick lists) | no | yes (multi-block) | no | SYNTHETIC (built on Theys et al. instances) | unconfirmed (page rendered blank) | PAGE | nothing |
| 124 | ScienceDB: Single-Picker-Cobot Routing (`scidb.cn dataset 14d60c9b610e455381207872566b54ed`) | CC BY-NC-SA 4.0 | 76.9 MB; 2025-02 | yes | no | yes | no | SYNTHETIC or generated | open | PAGE | nothing |
| 125 | ScienceDB: SPRP-SS benchmark (`doi:10.57760/sciencedb.01bx7`) | CC BY 4.0 (aggregator) | 122 KB | yes | no | yes | no | SYNTHETIC or generated | open | PAGE | nothing |
| 126 | Virtual Reality in Manual Order Picking, results of the experimental study (`doi:10.25534/tudatalib-309.4`) | CC BY 4.0 | 113 MB largest file; 2020 | no | no | no | per-participant rack-interaction timestamps | real experiment, 112 participants | open | PAGE | context |
| 127 | OBP_instances (Oxenstierna) (`github.com/johanoxenstierna/OBP_instances`) | none shown | 257 instances, 2,552 files; 2021-22 | yes | yes | yes (obstacles) | no | SYNTHETIC (inferred) | open | PAGE | STRESS |
| 128 | InstancesOBP-Benchmark-Archive (Gil-Borras) (`github.com/SergioGilBorras/InstancesOBP-Benchmark-Archive`) | none; 'reuse conditions are resource-specific' | 8,926 files, 8,085 instances | yes | yes | yes | no | author-generated; FoodMart-derived sales for one family | open | PAGE | STRESS |
| 129 | SPRP-SS (Hessler) (`github.com/katrinhessler/SPRP-SS`) | MIT | 13,207 files | yes | yes | yes | no | SYNTHETIC or generated | open | PAGE | nothing |
| 130 | JOBPRP-SS (Hessler) (`github.com/katrinhessler/JOBPRP-SS`) | MIT | 604 files | yes | yes | yes | no | SYNTHETIC or generated | open | PAGE | nothing |
| 131 | SPRPSS Linear-Sized Networks (Irnich) (`github.com/irnich/SPRPSS_Linear-Sized-Networks`) | CC0 1.0 | 1,810 files | yes | yes | yes | no | SYNTHETIC or generated | open | PAGE | nothing |
| 132 | Instances of scattered storage and picker routing (Ran919) (`github.com/Ran919/instances-of-scattered-storage-and-picker-routing-`) | none shown | 179 files | yes | yes | yes | no | SYNTHETIC or generated | open | PAGE | nothing |
| 133 | Instances of BASR (Julie-buct) (`github.com/Julie-buct/Instances-of-BASR`) | none shown | 3.5 MB zip | yes | yes | yes | no | SYNTHETIC or generated | open | PAGE | nothing |
| 134 | nocturne-orders sample-orders.csv (a demo that imports a Shopify CSV) (`github.com/PedroCobosLara/nocturne-orders`) | unknown | 1.2 KB | yes | no | no | no | probably invented (a demo) | open | PAGE | nothing |
| 135 | order-instances (Xchunf) and OBSPPS (jixiangwu1993): upstream names in a provenance file (`github.com/Xchunf/order-instances; github.com/jixiangwu1993/OBSPPS`) | unknown |  | yes | yes | yes | no | SYNTHETIC or generated (unconfirmed) | open | PAGE | nothing |
| 136 | Coelho slot-assignment-and-order-picking instances (origin of Zenodo 7866860) (`leandro-coelho.com/slot-assignment-and-order-picking/`) | none shown | Instances.zip, Tables.zip | unconfirmed | unconfirmed | unconfirmed | no | unconfirmed | open | PAGE | nothing |
| 137 | Oxenstierna SLAP benchmark in TSPLIB format (IN4PL 2022) (`lup.lub.lu.se/record/2f9ce756-dfec-4f57-a235-68aa17500aee`) | not stated |  | yes | yes | yes | no | unconfirmed | open | PAGE | nothing |
| 138 | Bartholdi dataset 1 (100 SKUs) (`www2.isye.gatech.edu/~jjb/wh/book/supplement/projects/dataset1/`) | same terms as dataset 3 | small | partial | no | no | no | real ('adapted from a real warehouse') | open | PAGE | context |
| 139 | Bartholdi dataset 2 (case and pallet picks of 2,000 SKUs; tire distributor, SKU averages) (`www.warehouse-science.com/book/`) | same terms as dataset 3 |  | partial | no | no | no | real | open | PAGE | context |
| 140 | Warehouse IoT Multi-Source Operations Data (colabsss) (`kaggle.com/datasets (colabsss, warehouse_iot_dataset.csv)`) | CC0 | 240 KB, 2,500 rows; 2024-01-01 to 01-18 | yes (Order_ID, quantity) | shelf | no | Agent_ID, Picking_Route_ID, timestamp | LIKELY SYNTHETIC: timestamps are an exact 10-minute grid | Kaggle page | PAGE | nothing |
| 141 | Logistics Warehouse Dataset (ziya07) (`kaggle.com/datasets (ziya07, 3,204 records)`) | CC0 | 2024 | items, not order lines | yes (storage_location_id, zone) | no | picking_time_seconds per item | unconfirmed ('real-world conditions' claimed, no provenance) | open | PAGE | nothing |
| 142 | Multi-Modal IoT Supply Chain (ziya07) (`kaggle.com/datasets (ziya07)`) | CC0 | 5,000 rows | daily sales per product | no | no | no | unconfirmed | open | PAGE | nothing |
| 143 | Grocery Warehouse Task Log (timchant) (`kaggle.com/datasets (timchant, gw_task_log.txt)`) | LGPL-3.0 | 8.8 KB; 2024-08 to 09 | no | no | no | task counts and clock times for one person | fictional (card) | open | PAGE | nothing |
| 144 | Dynamic Stock Analysis Data (shubasarkar) (`kaggle.com/datasets/shubasarkar/dynamic-stock-analysis-data`) | unknown |  | yes (order id, date, SKU, warehouse, quantity: search summary only) | no | no | no | unconfirmed | Kaggle page returned 'too many requests' | PAGE | nothing |
| 145 | Order and collect factory storage (aviranmarzouk) (`kaggle.com/datasets/aviranmarzouk/order-and-collect-factory-storage`) | unknown |  | unconfirmed | no | no | no | unconfirmed | Kaggle page returned 'too many requests' | PAGE | nothing |
| 146 | E-Commerce Sales Dataset (thedevastator) (`kaggle.com/datasets (thedevastator)`) | unknown |  | yes (SKU, Qty, date of sale) | no | no | no | unconfirmed | open | PAGE | nothing |
| 147 | xpertsystems/mfg007-sample (`huggingface.co/datasets/xpertsystems/mfg007-sample`) | CC-BY-NC-4.0 | 2.4 MB, 3,000 rows x 116 | yes (sku_id, order_line_id) | yes (aisle_id, bay_id) | no | picker_id, pick_start_time | SYNTHETIC (stated) | open | PAGE | schema reference only |
| 148 | AriaAICompany/aria-warehouse-scenarios (`huggingface.co/datasets/AriaAICompany/aria-warehouse-scenarios`) | CC-BY-4.0 | 80 SKUs, 48 locations | yes | yes | no | no | SYNTHETIC (stated) | open | PAGE | nothing |
| 149 | mindweave/sales-orders-uk, -us, -au (`huggingface.co/datasets/mindweave/sales-orders-uk`) | CC-BY-NC-4.0 | 18 files (UK) | yes (sales_order_lines.csv) | no | no | no | SYNTHETIC (tag synthetic-data) | open | PAGE | nothing |
| 150 | certifieddata/synthetic-ecommerce-orders (`huggingface.co/datasets/certifieddata/synthetic-ecommerce-orders`) | other | 1.47 MB | yes | no | no | no | SYNTHETIC (stated) | open | PAGE | nothing |
| 151 | ziadatalabs/FreeEcommerceOrders50M (`huggingface.co/datasets/ziadatalabs/FreeEcommerceOrders50M`) | CC-BY-NC-4.0 | 1.43 GB parquet + 50-row sample | yes | no | no | no | unconfirmed | gated (auto); README returned 401 | PAGE | nothing |
| 152 | electricsheepafrica Nigerian transport and logistics warehouse inventory dispatch (`huggingface.co/datasets/electricsheepafrica/nigerian_transport_and_logistics_warehouse_inventory_dispatch`) | gpl (page) | 8.9 MB, about 160,000 rows; 2024-10 to 2025-10 | partial (sku, operation, quantity) | no | no | no | generated? (sibling set ships generate_dataset.py) | open | PAGE | nothing |
| 153 | Valtermeister/amazon-us-orders (`huggingface.co/datasets/Valtermeister/amazon-us-orders`) | CC-BY-4.0 | 242 KB | yes (asin, order_date, quantity) | no | no | no | sample; real unconfirmed | open | PAGE | nothing |
| 154 | alirezaaminzadeh/warehouse-process-mining-benchmark (`huggingface.co/datasets/alirezaaminzadeh/warehouse-process-mining-benchmark`) | Apache-2.0 | 13 files, under 1K rows | no | no | no | no | results only | open | PAGE | nothing |
| 155 | SoniciumQuantumLab/warehouse-slotting (`huggingface.co/datasets/SoniciumQuantumLab/warehouse-slotting`) | unknown |  | yes | yes | no | no | SYNTHETIC (QUBO instances) | open | PAGE | nothing |
| 156 | HF gated sets: FlyRank/internship-warehouse, SchlossKafka/warehouse, Temporal_Spatial_Tracking_Dataset (`huggingface.co/datasets/FlyRank/internship-warehouse`) | unknown |  | unconfirmed | no | no | no | unconfirmed | gated | PAGE | nothing |
| 157 | SourceX Manhattan WMS datasets: LPNs, waves and tasks (marketplace listing) (`sourcex.si/datasets/manhattan-active-warehouse-management`) | not seen |  | unconfirmed | yes (location master) | no | claims scan-level user transactions with start and end time and locations | unknown | commercial marketplace | PAGE | nothing |
| 158 | Forklift UWB dataset (TalTech) (`doi:10.48726/zmv9c-p1e64`) | none stated | 8.4 MB | no | no | no | forklift x/y at 5 Hz, IMU, pick-up and drop events (not pickers) | real, 'industrial environment' | open | PAGE | nothing |
| 159 | Forklift UWB dataset 2 (TalTech) (`doi:10.48726/xwy13-efd98`) | CC BY 4.0 | 10.1 MB | no | no | no | forklift x/y at 5 Hz, IMU | real | open | PAGE | nothing |
| 160 | MoRoOp AMR job, dispatch and state log (KTH) (`huggingface.co/datasets/Self-Organizing-Production-Logistics/MoRoOp; arXiv 2610.02428`) | cc-by-4.0 | 9 shifts, 140,386 state rows; 2026-07-27 to 07-31 | no (kit jobs) | no | no | robot job and dispatch log, not workers | real lab kit-supply | open | PAGE | context (robots out of scope) |
| 161 | AI Hub warehouse work-safety images (`aihub.or.kr (dataSetSn=510)`) | not seen | 523 GB, 576,908 images | no | no | no | detections of workers, forklifts, racks | real, staged | login + approval, Korean nationals | PAGE | nothing |
| 162 | AI Hub logistics space prediction (`aihub.or.kr (71861)`) | not seen | 142 GB | no (product dimensions, weight) | no | no | no | real, measured | login + approval | PAGE | nothing |
| 163 | AI Hub robot grasp set (`aihub.or.kr (71713)`) | not seen | 243 GB | no | no | no | no | real and simulator | login + approval | PAGE | nothing |
| 164 | AI Hub robot grasp set 2 (`aihub.or.kr (71924)`) | not seen | 705 GB | no | no | no | no | real and simulator | login + approval | PAGE | nothing |
| 165 | data.go.kr: fish cooperative logistics centre in/out per item (`data.go.kr/data/15102797/fileData.do`) | KOGL no restriction | 6,390 rows | aggregate (daily kg per item) | no | no | no | real | file open; OpenAPI needs a key | PAGE | nothing |
| 166 | data.go.kr: Korea Post shopping orders (`data.go.kr/data/15142411/openapi.do`) | KOGL no restriction | one year; 2024-03-02 to 2025-03-01 | parcel level, not SKU lines | no | no | no | real | registration and API request | PAGE | nothing |
| 167 | DACON logistics volume prediction (Jeju parcels) (`dacon.io/competitions/official/235867/data`) | not stated |  | no (origin-destination counts) | no | no | no | real, not a warehouse | registration | PAGE | nothing |
| 168 | Tianchi Cainiao item and store daily demand (`tianchi.aliyun.com/dataset/167097`) | not stated | 16.8 MB | daily demand | no | no | no | real | login or student verification | PAGE | nothing |
| 169 | Tianchi supermarket orders (`tianchi.aliyun.com/dataset/159809`) | GPL-2.0 | 14.6 KB | retail orders | no | no | no | real? | login | PAGE | nothing |
| 170 | Tianchi Bluetooth courier arrival (`tianchi.aliyun.com/dataset/103969`) | CC-BY-SA-NC 4.0 |  | no | no | no | no | not a warehouse | open | PAGE | nothing |
| 171 | Heywhale JD order data (658ad1c9...) (`heywhale.com (658ad1c9)`) | not stated | 30 KB | sales file | no | no | no | from a forecasting repo | open | PAGE | nothing |
| 172 | data.gov.tw bonded logistics centres list (`data.gov.tw/dataset/8267`) | Open Government Data License 1.0 (second search) |  | no | no | no | no | registry | open | PAGE | nothing |
| 173 | MSOM 2018 Cainiao challenge data (`INFORMS MSOM 2018 (Tianchi)`) | not stated | unknown | unconfirmed | no | no | no | real | MSOM membership + invitation code + Tianchi account | PAGE | NOT REACHABLE |
| 174 | JD GOC 2018 data (`jdata.jd.com`) | unknown |  | unconfirmed | no | no | no | unconfirmed | open | PAGE | nothing |
| 175 | Nagoya Institute of Technology and Yahata Neji real warehouse (`IPSJ MPS21135006`) | no data release seen |  | unconfirmed | no | no | no | real, not public | open | PAGE | nothing |
| 176 | Chiang, Lin, Chen: Taiwan grocery distribution centre, 338,113 orders (`Enterprise Information Systems 2011 (no identifier recorded)`) | no data statement seen |  | yes in the paper | no | no | no | real, not public | open | PAGE | nothing |
| 177 | Real data used in papers but not released: Ding et al. 2026 (Chinese RMFS), Coupang Incheon (IEEE Access 2023), Kim and Hong 2020, JLST 2024 fashion DC, Transport 2026 quick-commerce (`doi:10.3846/transport.2026.26098; doi:10.1109/access.2023.3341396`) | none |  | yes in the papers | no | no | no | real, not public | open | PAGE | ASK THE AUTHORS |
| 178 | SLAPStack WEPAStacks (real block-stacking warehouse, WEPA Hygieneprodukte) (`github.com/malerinc/slapstack`) | MIT (repository licence; no separate data licence) | 89 days, about 400,000 orders | yes (type, SKU 1-136, arrival time, dock, batch) / arrival time | yes (grid) | yes (CSV grid, up to 19,512 locations) | no | REAL by the README: 'layout and 3 months of order information of a large-scale real-world' warehouse; pallet moves, not manual picking | open, anonymous | README and repo licence read here; data files not opened | STRESS (a real layout and real arrivals; pallets) |
| 179 | SLAPStack CrossStacks (anonymised cross-docking terminal) (`github.com/malerinc/slapstack`) | MIT (repository licence) | 2 weeks | yes | yes | yes | no | real, anonymised (README) | open | README read here | STRESS |
| 180 | Warehouse Order Picking Optimization Dataset (miguelkquioty) (`kaggle.com/datasets/miguelkquioty/warehouse-order-picking-optimization-dataset`) | MIT | 1.5 MB; 27 shifts, 604 routes | route dispatch records (columns not shown) | unconfirmed | unconfirmed | unconfirmed | claimed real ('real-world data from a warehouse order picking operation', a personal project) | Kaggle | PAGE | CHECK BY HAND |
| 181 | order-picking-dataset (orhannali) (`kaggle.com/datasets/orhannali/order-picking-dataset`) | MIT | 10 to 36 MB | unknown | unknown | unknown | unknown | probable mirror of the footwear dataset (size matches); unconfirmed | Kaggle | PAGE | nothing |
| 182 | Swisslog dataset (SafeLog H2020 688117) (`zenodo.org/records/4456059`) | CC BY 4.0 | about 49 GB (recordings 22.4 GB) | no | no | AprilTag maps | no | real recordings (human localisation in an arena) | open | PAGE | nothing |
| 183 | Chinese data registry: order picking efficiency data set (Lianyungang Quance Information) (`selectdataset.com listing (Jiangsu registry)`) | not shown |  | claims pick records | claims | claims path | claims picker, start and end times and path | unconfirmed (registrant statement) | registry notice; no download seen | PAGE | NOT REACHABLE |
| 184 | Chinese data registry: material warehouse management data set (Sany Komatsu Logistics) (`selectdataset.com listing (Hubei registry)`) | not shown | 12,421 records | material status | yes | no | operator and timestamp | unconfirmed (registrant statement) | registry notice; no download seen | PAGE | NOT REACHABLE |
| 185 | Leroy et al. 2025: 2,448,000 picks in 26 months, voice picking spare-parts warehouse (`doi:10.1016/j.ifacol.2025.09.006`) | n/a | 2.4 M picks | route id, date, time, picker, location (abstract) | yes | no | yes (in the paper's data) | real | Hasselt repository returned 503; no public data seen | PAGE | ASK THE AUTHORS |
| 186 | Mega Star Distribution Centre (aikinomichi) (`kaggle.com/datasets/aikinomichi/mega-star-distribution-centre`) | Open Database, Contents: Database Contents | over 60k locations, 5 days of picks | yes | yes | no | picks with staff and source location | SYNTHETIC ('fictitious... simulation') | Kaggle | PAGE | nothing |
| 187 | Warehouse bin locations and stock movements (databasesample.com) (`databasesample.com/datasets/warehouse-bin-locations-and-stock-movements`) | CC0 1.0 | 800 scans, 300 bins | item, bin, quantity | yes | no | operator_code, timestamp | SYNTHETIC ('every row is generated') | open | PAGE | nothing |
| 188 | datanivra wms.stock_movements.csv (vendor test data) (`datanivra.com (wms.stock_movements.csv)`) | none shown |  | partial | bin_location | no | PICK/PACK/OUTBOUND moved_at | SYNTHETIC (a provenance column says so) | open | PAGE | nothing |
| 189 | misatadata/pepperwind (Kaggle mirror rasinmuhammed/pepperwind) (`huggingface.co/datasets/misatadata/pepperwind`) | CC BY 4.0 | 223 tables, 1.8 M rows | partial | yes | no | warehouse and packing runs | SYNTHETIC ('every row is synthetic') | open | PAGE | nothing |
| 190 | Warehouse-Control-Tower (generator) (`github.com/Milos191405/Warehouse-Control-Tower`) | none shown | 259k order lines, 261k picking tasks, 24,180 locations | yes | yes | no | tasks | SYNTHETIC (README) | open | PAGE | nothing |
| 191 | crateosai/warehouse-twin (`github.com/crateosai/warehouse-twin`) | Apache-2.0 | tiny | yes | yes | no | pick.csv | SYNTHETIC (README) | open | PAGE | nothing |
| 192 | Other generated warehouse repos: nqwrc/warehouse-kpi-dashboard, SepehrKalantariSol/warehouse-operations-analytics, MiltosTsir/lean-six-sigma-warehouse-dashboard, Runibex-Data-AI/commerce-simulator, MDABDURRAUF/supplylens-warehouse-slotting, JoaoPedroCS/Warehouse-Slotting, neboltai/industrial-flow-analyzer (`github.com/MiltosTsir/lean-six-sigma-warehouse-dashboard (and the others by name)`) | MIT; Apache-2.0; others none shown | small | yes | yes | no | no | SYNTHETIC or fictional (READMEs) | open | PAGE | nothing |
| 193 | dg2n.com sample pick events (`dg2n.com/samples/pick-events.csv`) | none | 3 demo events | no | no | no | yes | demo ('DEMO-' prefix) | open | PAGE | nothing |
| 194 | GoMask Warehouse Picking Efficiency Metrics (`gomask.ai (dataset page)`) | 'yours to use, including commercially'; paid, $1.99 | 200 pick events | yes | yes | no | picker, start and end times | SYNTHETIC (paid sample) | paid | PAGE | nothing |
| 195 | igor-omelchuk-wms/warehouse-operation-times (`huggingface.co/datasets/igor-omelchuk-wms/warehouse-operation-times`) | none stated | 720 task rows | no | no | no | no | SYNTHETIC ('720 synthetic observations'); no SKU or location | open | PAGE | nothing |
| 196 | millat/e-commerce-orders (`huggingface.co/datasets/millat/e-commerce-orders`) | MIT | 10,000 orders | yes (product_id, quantity, date) | no | no | no | SYNTHETIC (Faker) | open | PAGE | nothing |
| 197 | IEEE DataPort warehouse capacity data (Gretel.ai) (`doi:10.21227/6rbm-rs12`) | CC BY | 4,132 records | no | no | no | no | SYNTHETIC | IEEE login and subscription | PAGE | nothing |
| 198 | PharmaChain US pharma supply chain 2024-2025 (`kaggle.com/datasets/geethasagarbonthu/pharmachain-us-pharma-supply-chain-2024-2025`) | CC BY 4.0 | 386k order lines, 8 DCs | yes | no | no | no | SYNTHETIC ('fully synthetic') | Kaggle | PAGE | nothing |
| 199 | Atacado Atlas synthetic wholesale distribution (`kaggle.com/datasets/vongrossi/atacado-atlas-synthetic-wholesale-distribution`) | GPL 2 | 2 years | yes | no | no | stock movements by lot | SYNTHETIC ('sintetico') | Kaggle | PAGE | nothing |
| 200 | Intelligent Warehouse Operations and Inventory datasets (colabsss) (`kaggle.com/datasets/colabsss/intelligent-warehouse-operations-dataset`) | CC0 | 15,000 rows x 46 columns each | unconfirmed | unconfirmed | no | IoT-style fields incl. order picking time | unstated (card reads 'collected from' operations) | Kaggle | PAGE | nothing |
| 201 | Zenodo 15013371 pick_item.csv (packaging strategy simulation) (`zenodo.org/records/15013371`) | not read |  | partial | no | no | warehouser and timestamp | SIMULATION (Simio) | open | PAGE | nothing |
| 202 | MixedPalletBoxes (MDPI Logistics 9(1):14) (`mdpi.com/2571-5577/9/1/14`) | none stated | 500 to 100,000 box records | box lists and a picking-list generator | no | no | no | SYNTHETIC | open | PAGE | nothing |
| 203 | Picking line data set B (Stellenbosch) (`scholar.sun.ac.za`) | unknown |  | unconfirmed | unconfirmed | unconfirmed | unconfirmed | unconfirmed | the page timed out twice | PAGE | CHECK BY HAND |
| 204 | pt-br desafio logistico otimizacao de armazem (jandersonteixeira) (`kaggle.com/datasets/jandersonteixeira/pt-br-desafio-logstico-otimizao-de-armazm`) | Apache 2.0 | 14 MB | unknown (empty description) | no | no | no | unknown | Kaggle | PAGE | CHECK BY HAND |
| 205 | B2B-Parts-Rec (B2B industrial parts procurement) (`zenodo.org/records/19492687`) | CC BY 4.0 | 189 MB, yearly CSVs; six years, published 2026-04-10 | yes (B2B procurement orders) | no | no | no | real ('fully anonymized', per the record) | open | API | nothing (procurement, not picking) |
| 206 | Benchmark for MAPD in RMFS (robotic mobile fulfilment) (`zenodo.org/records/8333940`) | CC BY 4.0 | 3 MB rar, 2,560 instances; 2023-09-11 | unconfirmed | no | yes | no | SYNTHETIC (design factors) | open | API | nothing (robots out of scope) |
| 207 | Mendeley 2f2mh22xhr (Chinese-author warehouse set) (`doi:10.17632/2f2mh22xhr`) | unconfirmed |  | no | no | no | no | unconfirmed | open | PAGE | nothing until opened |
| 208 | Amazon Bin Image Dataset (`registry.opendata.aws/amazon-bin-imagery`) | CC BY-NC-SA 3.0 US (a note says CC BY since 2023) | 500,000+ images and JSON | bin contents (ASIN, quantity) only | no | no | no | real (operating Amazon fulfilment centre) | open | PAGE | nothing (bin contents, no orders) |
| 209 | xuhelene slotting sample (GitHub) (`github.com/xuhelene (data/slotting/orders.csv, existing_inventory.csv)`) | none seen |  | yes (columns unconfirmed) | partial | no | no | sample ('示例') | open | PAGE | nothing |
| 210 | yangming-zi sample orders (GitHub) (`github.com/yangming-zi (data/sample_orders.csv: tick,type,floor,sku,qty,dest_floor)`) | MIT (not read verbatim) |  | yes | no | no | no | README says 'real order sample'; an author label | open | PAGE | nothing (tiny, multi-floor) |
| 211 | IEEE DataPort e3b2-q809 (inbound SKU, timestamp, conveyor lane) (`ieee-dataport.org (e3b2-q809)`) | unconfirmed |  | inbound only | no | no | no | not stated | IEEE DataPort subscription | PAGE | nothing |
| 212 | 강원랜드 머신게임 부품 입고현황 (data.go.kr 15177788, sibling 15177794) (`data.go.kr/data/15177788`) | 이용허락범위 제한 없음 | not read | inbound only | yes (storage place, part location) | no | no | probably real (casino machine parts) | open | PAGE | nothing (inbound, tiny domain) |
| 213 | 수협 stock-and-flow sets 15102798, 15102799, 15059444 (`data.go.kr`) | not read |  | daily kg per item | no | no | no | real (public body) | open | PAGE | nothing (no locations) |
| 214 | 한국소방안전원 fire-simulation geometry of logistics warehouses (data.go.kr 88345, 89187, 85821, 85822, 93554, 93555) (`data.go.kr`) | not read |  | no | no | unconfirmed | no | model geometry | open | PAGE | nothing until opened |
| 215 | Oxenstierna L17_533 (GitHub; README mentions a picking log) (`github.com/johanoxenstierna`) | none shown |  | no | no | no | unconfirmed (README mentions one) | unconfirmed | open | PAGE | OPEN IT: the only unread lead for a real pick log |
| 216 | Kim et al., Transport 2026 (Korean delivery company, 'actual order information') (`doi:10.3846/transport.2026.26098`) | n/a |  | not public | no | no | no | real, held back by the authors | ask the authors | PAGE | nothing |
| 217 | Riyadh hypermarket picking study (Sustainability 2024) (`doi:10.3390/su16104270`) | n/a |  | not public (NDA) | no | no | no | real, under NDA | closed | PAGE | nothing |
| 218 | Korean e-commerce warehouse study (Logistics 2026) (`doi:10.3390/logistics10030068`) | n/a |  | 'manipulated data' on request | no | no | no | altered real | ask the authors | PAGE | nothing |
| 219 | PLOS ONE 2025 NSGA-II order picking (S1 zip) (`doi:10.1371/journal.pone.0319182`) | CC BY 4.0 |  | yes (real company order reports mixed with uniformly generated lines) | no | no | no | mixed | open | PAGE (zip not opened) | nothing until opened |

## What was searched, and how far

Six searchers worked in parallel in a first round, two more in a second round on the sources that were not finished, and one in a third round (Asian portals, Korean gaps, cited-by); each kept a log, and counts are results looked at, rounded. English everywhere; Korean,
Chinese, Japanese, German, Spanish and Portuguese where the source has such content; French and Italian once each.
Nothing was downloaded by them and no one logged in; every download above was done and read here. "Stop" says whether two
further searches brought nothing new.

**Not finished (the stop rule, two further empty searches, was not met):** GitHub (rate-limited; reached only through a
web search tool in the later rounds), Kaggle beyond the English queries, Hugging Face (name search only), Harvard Dataverse's
own search, the JavaScript-only portals (Tianchi, DataFountain, Mendeley file lists, SIGNATE, DataON, data.gg.go.kr and
data.seoul.go.kr result lists, the Shanghai, Zhejiang, Guizhou, Shenzhen and Beijing open-data portals), J-STAGE and the
Japanese logistics society (one search), movingai map names, and cited-by tracing (Henn 2012: 100 of 210 citers read, Valle
2017: 100 of 166; Bartholdi and Hackman not traceable, Semantic Scholar answered 429). The third round brought the finds
marked as such in the table and found **no paper that releases a real pick log**. Pages were summarised by a small model
in that round; rows say PAGE where nothing was opened here.

| Source | Search words | Looked at | Result | Stop met |
|---|---|---|---|---|
| Zenodo API | about 60 loose queries (order picking, warehouse, layout, batching, routing, slotting, pick list, SKU, RFID, UWB, AGV, WMS, event log, cross-dock, e-commerce, intralogistics; de, es, pt terms), 11 quoted queries paged to the end, 15 more by a second searcher | about 25 hits each; about 280 by the second | DaRA, CorVS, 14211836, 7866860, 23170442, 18229759, 24495159, Pet Company X, CAARL, LARa, OpenPack | yes for quoted queries; Zenodo's loose search is never exhausted |
| Mendeley Data | 40 queries incl. es, pt, de | 150 each | Roy and Bansal, Soto-Pinedo, Redmer, Zhang sets, RMFS sets, gvbb396xvm | yes (last 4 added nothing) |
| figshare | 20 queries, titles only | 100 each | 32537058, 32908883, 8279426 (lab studies and aggregates) | yes; English only |
| OSF, Dryad | 7 and 8 queries | up to 55 | five small thesis folders; one Dryad lab set | yes |
| Dataverse installations | 9 queries each on DataverseNL, DataverseNO, UVA, DaRUS, Borealis, Fiocruz | | DataverseNL QLMBMK only | yes. **Harvard's own search and 4TU's API were blocked**; DataCite and OpenAlex were used instead, so a Harvard record they do not index is missed. KU Leuven, CSUC, ULiege, UNC, Edmond, Recherche Data Gouv failed to answer. |
| DataCite, OpenAlex, B2FIND | about 40 queries | about 160 + 25 queries | KIT, Hamburg, Harvard DOIs, ScienceDB, NRCT | no (page 2 onward unread) |
| Hugging Face | 51 name searches, 12 tag filters | about 1,450 names + 350 | Villanova (gated), MoRoOp, mfg007, others synthetic | **no**: name search only; CJK and multi-word queries return nothing |
| GitHub | 26 repository searches, topic searches | 15 to 40 each | Zalando, OBP_instances, InstancesOBP archive, SPRP-SS, Saci | **no**: rate-limited after about 35 searches; 6 repositories unlisted |
| Kaggle | 4 warehouse and e-commerce queries, targeted pages | about 30 pages | Swiggy, small IoT sets, Olist, Instacart | **no**; no es, pt or zh queries; two pages returned "too many requests" |
| UCI, OpenML, data.world | 12 terms on UCI (all hits), 9 names and 9 tags on OpenML, 1 on data.world | all | UCI 352, 502 (and 409, 585, 396 as daily series); nothing else | UCI yes; OpenML weak (name match is exact); data.world no |
| Data papers and OR benchmarks | about 25 English queries x 10, 12 queries in zh, ja, de, es, pt, ko | 10 each | KIT, Hamburg, Arbex, Henn-Waescher, Zalando, Oxenstierna, SPRP-SS, Dos Pinos, SPR, Bartholdi 1 to 3 | English yes; **not** for competitions, Theys, Zulj, Cergibozan, Menendez, Briant's host, RAWSim-O |
| Cited-by (OpenAlex, Semantic Scholar, Crossref) | footwear paper (16 citers), LARa (15), KIT, SLAPRP, CorVS (0) | listed only | no new picking dataset | **no**: two citing papers not opened; Henn-Waescher and Valle cited-by not done |
| Korean sources | data.go.kr, AI Hub, idx.or.kr, DACON, DataON, KOTI/KLNET/KTDB, Seoul/Gyeonggi, company programs, university repositories; Korean and English | about 220 | one lead: ECGLS extracts on idx.or.kr (paid, columns unknown); CJ challenge data not public | DataON, KOTI/KLNET, DACON, company programs, university repositories yes; **data.go.kr, AI Hub, idx.or.kr, Kaggle no** |
| Chinese and Japanese sources | Tianchi, Heywhale, AI Studio, DataFountain, Huawei Cloud, ScienceDB, CNKI, IDR/NII, SIGNATE, Nishika, AIST, Frameworx, Taiwan, Hong Kong | about 270 | AIST PDR/xDR (access pass), Frameworx (withdrawn), ScienceDB (synthetic) | AIST, Tianchi yes; **Heywhale, AI Studio, DataFountain, Huawei, CNKI, SIGNATE, Nishika, Hong Kong no** |
| German, Spanish, Portuguese, French, Italian | 34 searches (Kommissionierung, preparacion de pedidos, separacao de pedidos, ...) incl. DaRUS, RADAR4KIT, mediaTUM, TUdatalib, dados.gov.br, Brazilian and Portuguese university repositories | about 10 each | KIT, Hamburg, Soto-Pinedo, Olist | de, es, pt yes; fr and it one search each |

| Third round: Tianchi, Heywhale, AI Studio, DataFountain, Huawei Cloud, CNKI, ScienceDB, PKU ORD, data.gov.hk, data.gov.tw, SIGNATE, Nishika, AIST, NII IDR, MLIT, METI, e-Stat, Japanese corporates, JD/Cainiao/SF/Meituan | 仓储 拣选 订单 货位 库存 SKU 出库; 物流 倉庫 ピッキング 在庫 受注 出荷; 5 to 6 queries each | about 120 | OpenPack (packing only), Cainiao MSOM (closed), two small Chinese GitHub samples, Chinese-author Mendeley sets | yes for the open-data hubs; **no** for the JavaScript-only portals listed above |
| Third round: data.go.kr, idx.or.kr, AI Hub, KISTI, Korean contests | 피킹 물류센터 WMS 로케이션 풀필먼트 출고 입출고 | about 45 | inbound-only and flow sets (강원랜드, 수협, 소방안전원); ECGLS pages show metadata only, no columns, paid or by inquiry | yes (last 3 lists empty); bigdata-dx.kr did not resolve |
| Third round: INFORMS RAS, Edelman, EURO, ROADEF, ICAPS and MAPF, Amazon, Flipkart, Ocado, Zindi, AIcrowd, DrivenData | each name | about 40 | MAPD benchmark sets (synthetic) | yes, except movingai |

**Searched without result**: DataON (47,199 datasets, none about warehouses), KOTI/KLNET/KTDB/NLIC (freight flows,
registries), 한국물류협회, Seoul and Gyeonggi open data, Naver/Coupang/Kurly/Lotte (blogs and papers only), JD/Cainiao/Tianchi (no
picking data open), NII IDR (no logistics set), UCI (nothing on picking), the Amazon Picking Challenge sets (object
vision), Amazon Last Mile and LaDe (delivery), ICAPS 2021 and ROADEF 2016 (routing), and every query for genuine
sample exports from eBay, Odoo, WooCommerce, Magento or BigCommerce on GitHub: documentation and export plugins only.
**Scholz et al. 2017 instances** are, per their authors, no longer available.

## Not confirmed

- Whether any file in the "PAGE" rows holds what the page says. Every one of them is a lead until opened.
- The licence of Bartholdi dataset 3 (no licence, an acknowledgement request only) and of Zenodo 14211836 (none stated).
- The layout of Bartholdi dataset 3 (a figure may exist; the page links only the two zips) and the meaning of its location codes.
- DaRA's two licence statements: Zenodo says CC BY-NC 4.0, the paper's page says CC BY 4.0. Treat as NC until the authors answer.
- Whether UCI's CC BY 4.0 applies to both sets as the page text says (its API field is empty).
- The columns and time format of the Mendeley, ECGLS, Villanova, Swiggy, Olist and Dos Pinos files: none opened.
- eBay, Coupang, Cafe24, Godomall and WooCommerce exports (see the shop table).
- Whether Pet Company X's file is unchanged beyond the two edits visible in the header.
- Third-round records marked PAGE or API (B2B-Parts-Rec, MAPD sets, Amazon Bin Image, the two Chinese GitHub samples, Korean data.go.kr sets): metadata only. The agent's Zenodo numbers 20159707 and 4677293 did not resolve here (20159708 is the MAPD record already listed).
- **Oxenstierna L17_533** (README mentions a picking log) and **Stellenbosch picking line sets A/B** were not opened; they are the only leads for a further real pick log.

## Decisions needed from the owner

1. **Logins and approvals** (no account was created or terms accepted): Hugging Face `VillanovaAI/Temporal_Logistics_Inventory_Movements`
   (gated, manual approval); Kaggle (Swiggy picklist, Olist, Instacart); the Mendeley file server answers scripts with a browser
   challenge, so Roy and Bansal and the footwear mirror need a browser download; AI Hub and DACON (registration); AIST
   (e-mail for an access pass); the industrial data portal idx.or.kr (paid or by inquiry, `info-idx@koiia.or.kr` per the page).
2. **Terms to ask for:** warehouse-science.com (may an extract of dataset 3 be published, and may its pick statistics be
   compared with ours in public); Zenodo 14211836's author (a licence); Samir Saci (where the 5,000 lines come from).
3. **XLSX and the size limit.** The reader opens XLSX now. `people` still reads the whole file before it picks a day, so a whole
   multi-month file (Online Retail is 541,909 rows, 5.2 million units) is refused with "keep the rows of one day" instead of being
   cut for the user. Cutting a day inside `people` before the size check needs a change in `lab/tools/people.js`.
4. **Quantity as units.** The engine counts one unit as one pick, so the Georgia Tech log (units per pick, 17,709 rows a day, 635,948
   units) cannot be read as picks. Options: refuse (now), count a row as one pick, or cap. Which one is a product decision.
5. **A one-day file with dates up to 12** (`01/10/2017`) is refused: day first and month first cannot be told apart. The option
   `dateOrder` (`"dmy"` or `"mdy"`) exists in the reader but not in the tools' input schemas (`lab/lib/spec.js`, `people.js`). A 12-hour
   clock (AM/PM) is common in US files, but also in Australia and India; reading AM/PM with slashes as month first would be a guess
   and was not made.
6. **The test partition and simulators.** `node lab/test/test_lab.js orders` ran four tests, one of them a `run` with `jobs: 4`
   (up to four simulator processes); it was run sequentially, never alongside another.
