# Public datasets for the product

Written 2026-12-27. Goal: [`product.md`](../product.md): drop in an order file and see what happens. The owner has no order file
from a real warehouse, so public data has to carry three jobs: an example that opens on the page, a check of the model
against reality, and stress cases. The table is also in [`public-datasets.csv`](public-datasets.csv) (our own table about the
datasets, not their content). No third-party data is committed; downloads live in the gitignored `external-data/`.

## Recommendation

1. **Page example: UCI Online Retail II** (archive.ics.uci.edu/dataset/502, CC BY 4.0 per its page, real UK online retailer,
   2009-12-01 to 2011-12-09, 1,067,371 lines with order number, product code, quantity and a clock time to the minute).
   Its licence allows a small extract with credit and a note that it was changed. Three honest limits: it is **XLSX only**,
   it contains returns (negative quantities) that the reader refuses, and one day of 5,300 lines is about 44,000 units
   because the engine counts one unit as one pick (a known gap in `product.md`). Choose a day with small quantities, and
   say that the products are mapped onto this warehouse's best sellers. The only genuine **Shopify** export found is Pet
   Company X (Zenodo 24670807, CC BY 4.0, 1,560 lines, Jan to Jun 2026): too small for a run (about 7 orders a day) but the
   right file to show that an unedited Shopify export is read.
2. **Model check: Georgia Tech / Bartholdi "dataset 3"** (a real wholesale distributor): the one public file found that is
   a real **pick log with worker, time to the second and location**: 2,079,012 picks, 130 pickers, 16,326 locations, 129 days
   (2017-01-03 to 05-31). It is **not** a check of congestion or routing: there are no layout coordinates in the files, 81 pickers
   work on a typical day (the model has at most 8), and the location codes are not decoded. It can check unit times: picks
   per hour and picker, the gap between picks, the daily curve. It has **no licence**; the site asks for the acknowledgement
   "This data courtesy of warehouse-science.com" outside its own course. We may publish error figures; we should not ship
   an extract without asking. Smaller checks: **DaRA** (a staged lab, 540 picks of 18 subjects, CC BY-NC) and **CorVS** (real
   warehouse, 463 worker tracks of one hour, CC BY-NC, walking only).
3. **Stress: Zenodo 14211836** (the largest real order stream found with a location for every line: 721,905 lines, 131,839
   orders, 1,426 SKUs and addresses, 91 days, plus a schematic map) **has no licence**, so it stays local. Shippable stress:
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
and **one number from the DaRA paper** (p90/p50 = 2.71). The DaRA files were not used, so they are only partly dependent.
Independent of all of these: Bartholdi, CorVS, Zenodo 14211836, the UCI sets, Pet Company X.

## The order reader on real files

`node lab/cli.js check_orders` was run on four real files, each cut to one day (the Shopify file also whole), in three stages:
as it comes, with `orders.columns`, then with `skuMapping: by-demand`. XLSX files were converted to CSV by a script kept
outside the repository (the reader does not read XLSX). Header rows and error lines are quoted; data rows are not.

| File (day) | As it comes | With column names | With by-demand | Misread or refused |
|---|---|---|---|---|
| Zenodo 14211836 (2023-11-29, 8,106 lines) | refused: `no order column in: Date, Order_Num, Product_ID, Address` and `no sku column` | refused: `1385 of 1385 SKUs are not in this warehouse` | read: 1,471 orders | Every order has the same time (a date, no clock time); the reader said nothing. **Fixed: it now warns.** |
| UCI Online Retail (2011-12-05, 5,331 lines) | refused: no order, no sku column in `InvoiceNo, StockCode, Description, Quantity, InvoiceDate, UnitPrice, CustomerID, Country` | refused: 29 errors like `quantity "-21" must be a whole number from 1 to 1000` (26 of the rows are in `C...` invoices) and `1769 of 1769 SKUs are not in this warehouse` | read after the returns were removed: 132 orders, 44,664 units from 5,302 lines, 1,769 SKUs | Returns refused (right). **The error now says a negative quantity is usually a return.** Codes like POST, DOT, M and AMAZONFEE are fees, not products; the reader cannot tell. |
| UCI Online Retail II (2010-12-06, 3,878 lines) | refused (`Invoice, StockCode, ..., Price, Customer ID`) | refused: returns | as above | Same as above. |
| Pet Company X Shopify (whole file, 1,560 lines; edited by its authors: `Name` renamed `Order ID`, `Email` removed) | read: order `Order ID`, sku `Lineitem sku`, qty `Lineitem quantity`, time `Created at`; 1,265 orders; warns the file spans 180 days | n/a | needed: its SKUs are four-digit numbers (7 of 7 unknown on the day checked) | Nothing misread. |
| Bartholdi dataset 3 (2017-01-10, 18,180 lines) | order and sku found; **quantity and time not found**: warnings `No quantity column: every row counts as 1` and `No time column`; header `PICKER,DT_START,SKU,FROM_LOC,TO_LOC,ORDER_ID,ORDER_TYPE,ACT_QTY,REQ_QTY` | refused: `time "01/10/2017 06:01:35 AM" is not YYYY-MM-DD HH:MM, HH:MM or minutes` (30 lines) | not reached | US date with AM/PM refused. Correct under "refuse rather than guess": 01/10 is 10 January or 1 October. A second line right under the header repeats header-like words and is read as data (`quantity "ACT_QTY"`). |

What this says for version 1, item 2 ("an unedited shop or WMS order export gives the answers in about a minute"): only a
Shopify CSV came through unedited. Everything else needs `columns`, and every file needs `by-demand` unless its SKUs are
this warehouse's. Two of the four formats are **XLSX only**, which the reader cannot open (decision below).

Changes made in `lab/lib/orders.js` (one alias list, no per-shop code paths):

- A header is looked for in the first five lines: Smart Store puts a notice above it (and eBay may put a summary), and the
  reader says which line it used. It must name both an order and a SKU column.
- An empty order number on a later line is read as the order above when the line carries no time of its own
  (Odoo leaves order reference and date blank on the second and later lines of an order); the reader counts these rows
  and says so. A row with its own time and no order is still an error.
- `[CODE] Name` (Odoo's product label) is read as `CODE`.
- New labels: `amazon-order-id`, `Sale Date`, `Order Lines/Product`, `Order Lines/Product Template`,
  `Order Lines/Quantity`, `Order Lines/Product/Internal Reference` (unconfirmed), `상품자체코드`, `자체상품코드`, `옵션 ID`.
- Two messages: a negative quantity is "usually a return", and "every order has the same time" for a file with a date only.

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
| 5 | DaRA paper ratio (p90/p50 = 2.71) (`doi:10.3390/s26020739`) | see DaRA row |  |  |  |  |  | real lab |  | paper | USED FOR CALIBRATION (the ratio only) |
| 6 | Georgia Tech / Bartholdi 'dataset 3' (wholesale distributor, piece picks) (`www2.isye.gatech.edu/~jjb/wh/book/supplement/projects/dataset3/index.html`) | none stated; asks to acknowledge 'This data courtesy of warehouse-science.com' outside ISyE 6335 | picks.csv.zip 29 MB (149 MB, 2,079,012 picks); SKUs.csv.zip 45 KB; 2017-01-03 to 2017-05-31, 129 days | yes (ORDER_ID, SKU, ACT_QTY, REQ_QTY) / clock time to the second, 'MM/DD/YYYY hh:mm:ss AM' | yes (FROM_LOC, 16,326 codes) | no coordinates in the files; the page may show a figure (unconfirmed) | YES: PICKER, DT_START, SKU, FROM_LOC, ORDER_ID | real ('adapted from a real warehouse ... as received from the client') | open, anonymous | OPENED | MODEL CHECK (unit times) / STRESS |
| 7 | DaRA (Fraunhofer IML / TU Dortmund lab) (`zenodo.org/records/10468175 (doi 10.5281/zenodo.10468175)`) | CC BY-NC 4.0 (Zenodo record) | 150.4 GB in 27 files; WMS__movement_data.csv 58.7 KB, BLE zip 160 MB, Documentation.pdf 51.9 MB; 2024-05-22 to 2024-05-24, 6 sessions | partial (3 orders in Documentation.pdf) / clock time, 'dd.mm.yy hh:mm:ss' | yes (R1.1.6.A style codes) | documented as 8 rack complexes, 5 aisles (Documentation.pdf, not read) | YES: 540 picks, 18 subjects, subject + time + location + item + quantity; BLE tracks of 3 carts | real, but a staged lab replica (18 subjects), not production | open | OPENED (csv, Overview, Scheme_Files); Documentation.pdf downloaded, not read | MODEL CHECK (small) / context |
| 8 | CorVS (Nagoya Univ., ceiling cameras + phones) (`zenodo.org/records/17745683`) | CC BY-NC 4.0 | 2.6 GB; trajectory.zip 3 MB; 2024-10-03, one hour | no | no | no (image pixels, 0.01 m/px, video shows the floor) | no pick log; WORKER TRACKS: 463 tracks at 2.5 Hz, 28 workers with phone sensors | real warehouse | open | OPENED (README, trajectory csv) | MODEL CHECK (walking only) |
| 9 | Warehouse Item Picking Optimization (Rybickova) (`zenodo.org/records/14211836 (doi 10.5281/zenodo.14211836)`) | NONE STATED (metadata: open access only) | 28.2 MB orders.csv, 721,905 lines; 3 smaller files; orders 2023-10-26 to 2024-01-24 (91 days); collected 2024-02 | yes (Order_Num, Product_ID); 131,839 orders; 1,426 SKUs / date only | yes (Address = aisle + position; 1,426 addresses) | schematic map (warehouse_map.ods) | no | unconfirmed: no statement of origin (daily volumes are flat, 7,900 to 8,100 lines) | open | OPENED | STRESS (largest real order stream with addresses); NOT shippable |
| 10 | UCI Online Retail II (`archive.ics.uci.edu/dataset/502/online+retail+ii (doi 10.24432/C5CG6D)`) | CC BY 4.0 (UCI page text; API field empty) | 45.6 MB zip with one xlsx; 1,067,371 lines; 2009-12-01 to 2011-12-09 | yes (Invoice, StockCode, Quantity) / clock time to the minute | no | no | no | real (UK online retailer, gift-ware, many wholesale buyers) | open, anonymous | OPENED (first sheet) | PAGE EXAMPLE (order file) / STRESS |
| 11 | UCI Online Retail (`archive.ics.uci.edu/dataset/352/online+retail (doi 10.24432/C5BW33)`) | CC BY 4.0 (UCI page text; API field empty) | 23.7 MB zip with one xlsx; 541,909 lines; 2010-12-01 to 2011-12-09 | yes (InvoiceNo, StockCode, Quantity) / clock time to the minute | no | no | no | real | open, anonymous | OPENED | STRESS |
| 12 | Pet Company X: Shopify order records (UP Los Banos practicum) (`zenodo.org/records/24670807`) | CC BY 4.0 | 327 KB xlsx, 1,560 lines; 2026-01-01 to 2026-06-30 | yes (order id, Lineitem sku, Lineitem quantity) / clock time ('Created at') | no | no | no | real Shopify export, edited by the authors (Name renamed 'Order ID', Email removed) | open | OPENED | PAGE EXAMPLE (a Shopify export, small) / header evidence |
| 13 | Pet Company X: warehouse invoice records (`zenodo.org/records/24670847`) | CC BY 4.0 | 947 KB xlsx; 2026-01 to 2026-06 | no (charges) | no | no | no | real | open | API | nothing for the simulator |
| 14 | E-Commerce Dataset (Roy and Bansal, South Asian retailer) (`doi:10.17632/ggbkd8ck3x.1`) | CC BY 4.0 (Mendeley API) | 5.15 MB xlsx; 100,000 records; 2020 (period not stated) | yes (order_id, prod_sku, prod_qty) / order_date and shipped_at 'time and date' (unconfirmed) | no | no | no | real per description (not verifiable) | file download is blocked for scripts (Cloudflare challenge); needs a browser | API (metadata only) | STRESS (single-line orders dominate) if a browser download is allowed |
| 15 | VillanovaAI Temporal Logistics Inventory Movements (Hugging Face) (`huggingface.co/datasets/VillanovaAI/Temporal_Logistics_Inventory_Movements`) | cc-by-4.0 (tag) | 358.5 MB csv; not shown | partial (document number and line) / clock time (card: date + HH:MM:SS) | yes (plant, area, aisle, position, cell) | no | UNCONFIRMED but shaped like one: operator + terminal + clock time + location per movement | unconfirmed (field names look like an Italian warehouse system) | GATED, manual approval, login needed | API (card seen by an agent; the file is gated) | MODEL CHECK, if approved |
| 16 | Committing to Customer Orders in Online Retail (DataverseNL replication data) (`doi:10.34894/QLMBMK`) | CC BY-NC 4.0 (API) | Orders.csv 15.5 MB, FCs.csv 1.3 MB; not stated | yes (masked orders) / unconfirmed | no | no | no | real, masked (description) | open | API (file list) | STRESS |
| 17 | KIT Benchmark Instances for Manual Warehouse Order Picking (`doi:10.35097/mwsv59v8sk9sqaan`) | CC BY 4.0 | 2.0 GB tar; published 2026-04-29 | yes (order stream per shift, JSON) / unconfirmed (due dates, arrivals) | yes | yes (graph with parallel aisles, cross aisles) | no | SYNTHETIC ('Die Parameter sind synthetisch') | open | PAGE | STRESS (layouts, many shifts) |
| 18 | Artificial generated order picking data (Univ. Hamburg) (`doi:10.25592/uhhfdm.1645`) | CC BY 4.0 | 1.7 MB, 8 files; 2020 | yes / a placement timestamp (granularity not shown) | no (aisle capacities only) | no | no | SYNTHETIC ('artificial') | open | PAGE | nothing |
| 19 | Valle / Arbex order picking instances (UFMG) (`homepages.dcc.ufmg.br/~arbex/orderpicking.html`) | none stated | orders.tar.gz, largeInstances.tar.gz, layouts; n/a | yes (no times) / no | yes (1,560 SKUs) | yes (8 or 16 aisles) | no | layouts SYNTHETIC (Perl generator); orders FoodMart-derived | open | PAGE | STRESS (layout) |
| 20 | Henn and Waescher batching instances (OVGU, OPTSICOM URJC) (`grafo.etsii.urjc.es/optsicom/obp.html`) | none stated | 144 and 400 instances; n/a | yes / no | yes | yes | no | SYNTHETIC (inferred) | open | PAGE | STRESS |
| 21 | SLAP + picker routing instances (Silva, Guo) (`zenodo.org/records/7866860; zenodo.org/records/23170442`) | CC BY 4.0 | 81 KB; 2023 | yes (instance form) / no | yes | yes | no | SYNTHETIC or unstated | open | PAGE | STRESS (small) |
| 22 | Zalando batching-benchmarks (`github.com/zalandoresearch/batching-benchmarks`) | MIT | instances.zip 87 MB; n/a | yes / unconfirmed | yes | yes | no | generator shipped; real or generated unconfirmed | open | PAGE | STRESS |
| 23 | OBP_instances (Oxenstierna) and InstancesOBP-Benchmark-Archive (Gil-Borras) (`github.com/johanoxenstierna/OBP_instances; github.com/SergioGilBorras/InstancesOBP-Benchmark-Archive`) | none stated | 257 instances; 8,085 instances; 2021-22 | yes / no | yes | yes | no | SYNTHETIC (author-generated) | open | PAGE | STRESS |
| 24 | SPRP-SS / JOBPRP-SS / SPRPSS Linear-Sized Networks (`github.com/katrinhessler/SPRP-SS; github.com/irnich/SPRPSS_Linear-Sized-Networks`) | MIT; MIT; CC0-1.0 | thousands of small files; n/a | yes / no | yes | yes | no | SYNTHETIC | open | PAGE | STRESS (scattered storage) |
| 25 | Warehouse layout, Cross Aisle Location Problem (Redmer) (`doi:10.17632/dkhhpp37nj.1`) | CC BY 4.0 | one xlsx, 50 KB; 2022 | no (retrieval probabilities) / no | yes (about 13,750 locations, 17 aisles, 2,100 SKUs) | yes (map) | no | real per description (a logistics company) | open | PAGE | STRESS (a real layout) |
| 26 | Soto-Pinedo DataSet (UPC Peru) (`doi:10.17632/z52n5dnbxk.1`) | CC BY 4.0 | 6 xlsx, 10.6 MB (DATA PICKING.xlsx 38 KB); 2025 | unconfirmed / unconfirmed | unconfirmed | unconfirmed | unconfirmed | 'historical operating data' of a distribution centre; simulated 300 days | open | PAGE (file names via API listing by an agent) | CHECK BY HAND |
| 27 | Zhang O2O grocery order sets (Mendeley jnw2mr2vyw, hvkcs9v8r3, kgpyz4cmjg, xvt2rctftm, dx7sds7ms8) (`data.mendeley.com`) | CC BY 4.0 | 2 to 140 MB; 28 to 60 simulated days | yes / arrival 0-750 (unit unstated) | storage assignment in .mat (some) | no | no | SYNTHETIC or assumed (stated for some) | open | PAGE | nothing |
| 28 | Robotic mobile fulfilment order sets (Mendeley 9gs7krk86r, d5pb6tnrg5, tfh8rcwk2w, tp6jnzwgzm, nk862bmjpx, dyjchjbrh7) (`data.mendeley.com`) | CC BY 4.0 | up to 33 MB; n/a | yes / no | yes (some) | yes (some) | no | SYNTHETIC (generated randomly) | open | PAGE | nothing (robots out of scope) |
| 29 | ScienceDB picker/cart decoupling data (Zhu Xi) and SPRP-SS (`doi:10.57760/sciencedb.09586 (also 14d60c9b610e455381207872566b54ed, sciencedb.01bx7)`) | ODC-BY; CC BY-NC-SA 4.0; CC BY 4.0 (from search summaries) | 15 to 77 MB; 2023-2025 | yes (pick lists) / no | no | yes (multi-block) | no | SYNTHETIC (built from Theys et al. instances) | login unconfirmed | PAGE (record page rendered blank) | nothing |
| 30 | Dos Pinos (warehouse-science.com) (`warehouse-science.com/wh/projects/DosPinos/main.html`) | 'copyrighted and proprietary ... for the purposes of this course only' | picks.xls; 29 Nov to 04 Dec (year not stated) | yes (ORDERKEY, SKU, QTY) / date only | yes (LOC) | yes (dwg, pdf) | no | real (a company) | open links, course use only | PAGE | NOT USABLE (licence) |
| 31 | S. P. Richards (warehouse-science.com) (`warehouse-science.com/wh/projects/spr/main.html`) | same course-only sentence | sales history 21.8 MB, item master, bin locations, 2 AutoCAD files; not stated | yes / unconfirmed | yes (bins) | yes (CAD) | no | real (pick tickets of a DC) | open links, course use only | PAGE | NOT USABLE (licence) |
| 32 | Bartholdi datasets 1 and 2 (`www2.isye.gatech.edu/~jjb/wh/book/supplement/projects/`) | same terms as dataset 3 | small; not stated | partial / unconfirmed | unconfirmed | no | no | real ('adapted from a real warehouse') | open | PAGE | context |
| 33 | Swiggy Warehouse Level Picklist Optimization (Kaggle, a third-party upload) (`doi:10.34740/kaggle/dsv/14267669`) | Apache 2.0 (from a search summary of the Kaggle page) | 275 MB; not shown | yes (orderid, sku, orderqty) / date (dt) at most | zone + binrank only | no | no (picklists) | anonymised hackathon data (real) | Kaggle login for download; page would not render | PAGE (agent) | STRESS, if a login is accepted |
| 34 | picking-route sample (Samir Saci) (`github.com/samirsaci/picking-route (static/in/df_lines.csv)`) | MIT (README badge; GitHub API field empty) | 5,000 lines; 2018 (dates seen) | yes (OrderNumber, SKU, PCS) / date only | yes (Location, Alley, Cell, Coord in metres) | implied by Coord | no | unconfirmed (tutorial sample, origin not stated) | open | header and 3 lines read here | PAGE EXAMPLE if real (a MIT file with locations) |
| 35 | Olist Brazilian E-Commerce (`kaggle.com/datasets/olistbr/brazilian-ecommerce`) | CC BY-NC-SA 4.0 (secondary page) | about 135 MB; 2016-2018 | yes (order items; product ids) / purchase timestamps (unconfirmed) | no | no | no | real, anonymised marketplace | Kaggle login | PAGE (agent) | STRESS, if a login is accepted |
| 36 | Instacart (Kaggle upload) (`kaggle.com/datasets/psparks/instacart-market-basket-analysis`) | CC0 (upload page) | 713 MB; n/a | yes (basket items) / hour of day only (unconfirmed) | no | no | no | real per common knowledge; the upload gives no provenance | Kaggle login | PAGE (agent) | nothing |
| 37 | Small Kaggle sets: colabsss Warehouse IoT, ziya07 Logistics Warehouse, timchant Grocery Warehouse Task Log (`kaggle.com`) | CC0; CC0; LGPL-3.0 | 8 KB to 275 KB; 2024 | partial / 10-minute grid (IoT set) | shelf / zone | no | no | synthetic-looking (10-minute timestamp grid; 'fictional') | Kaggle login | PAGE (agent) | nothing |
| 38 | Hugging Face synthetic sets: xpertsystems/mfg007-sample, AriaAICompany/aria-warehouse-scenarios, mindweave/sales-orders-*, certifieddata/synthetic-ecommerce-orders (`huggingface.co`) | CC-BY-NC-4.0; CC-BY-4.0; CC-BY-NC-4.0; other | KB to MB; n/a | yes / yes | yes (names only) | no | mfg007 has pick log columns (picker_id, pick_start_time) | SYNTHETIC (stated in each card) | open | PAGE (agent) | schema reference only |
| 39 | Hugging Face other: electricsheepafrica Nigerian warehouse inventory dispatch; Valtermeister/amazon-us-orders; alirezaaminzadeh/warehouse-process-mining-benchmark (`huggingface.co`) | gpl; cc-by-4.0; apache-2.0 | 242 KB to 9 MB; 2024-2025 | partial / date or timestamp | no | no | no | generated (first, unconfirmed); sample; results only | open | PAGE (agent) | nothing |
| 40 | JD.com MSOM 2020 Data Driven Research Challenge (`doi:10.1287/msom.2020.0900; huggingface.co/datasets/a6687543/MSOM_Data_Driven_Challenge_2020`) | mirror says odbl and 'All CopyRights are reserved by JD.com'; original members only | 1.03 GB; March 2018 | yes (31,868 SKUs) / unconfirmed | no | no | no (no picking or packing times) | real | mirror open; original MSOM members | PAGE (agent) | STRESS (orders only), licence conflict |
| 41 | MSOM 2018 Cainiao challenge data (`tianchi.aliyun.com (via INFORMS MSOM)`) | not stated | unknown; unknown | unconfirmed | unconfirmed |  | no | real | MSOM membership + invitation code + Tianchi account | PAGE (agent) | NOT REACHABLE |
| 42 | Forklift UWB datasets (TalTech) (`data.taltech.ee/records/zmv9c-p1e64 and /xwy13-efd98`) | none stated; CC BY 4.0 | 8 and 10 MB; not stated | no | no | no | forklift x/y at 5 Hz + pick-up/drop events (not pickers) | real | open | PAGE (agent) | context |
| 43 | MoRoOp (KTH, AMR job and dispatch log) (`huggingface.co/datasets/Self-Organizing-Production-Logistics/MoRoOp; arXiv 2610.02428`) | cc-by-4.0 | 9 shifts, 140,386 state rows; 2026-07-27 to 07-31 | no (kit jobs) | no | no | robot job/dispatch/state log (not workers) | real lab kit-supply | open | PAGE (agent) | context (robots are out of scope) |
| 44 | DEDICAT 6G robots (Zenodo 10793054) (`zenodo.org/records/10793054`) | CC BY 4.0 | 886 KB; 2024 | no | no | 3 x 2 m | robot position in a tiny test area | real test | open | PAGE (agent) | nothing |
| 45 | LARa / CAARL / OpenPack / MotionMiners (human activity recognition) (`zenodo.org (3862782, 5680951, 11059235, 8272091)`) | CC BY-NC 4.0; CC BY-NC 4.0; CC BY-NC-SA 4.0; CC BY 4.0 | 0.4 to 42 GB; 2019-2024 | no | no (CAARL has rack/cart positions) | lab | motion and activity labels, no picks | real people in labs | open | PAGE (agents) | nothing for orders |
| 46 | Safelog human localization (Zenodo 4456051, 4456723, 4456062) (`zenodo.org`) | CC BY 4.0 | 22 to 48 GB each; 2020-21 | no | no | marker coordinates (Swisslog: racks_coordinates.txt) | camera recordings of people | real (Zagreb site unclear) | open | PAGE (agent) | nothing for orders |
| 47 | Steel Logistics OCEL (Zenodo 24495159) (`zenodo.org/records/24495159`) | CC BY 4.0 | 76 MB sqlite; 2026 | no / event timestamps | storage areas | no | crane/vehicle/conveyor event log, not picking | real, reconstructed from a company database | open | PAGE (agent) | nothing |
| 48 | Dynamic storage assignment (Zenodo 18229759) (`zenodo.org/records/18229759`) | CC BY 4.0 | 1.1 MB accdb; 130 days | no | lanes | no | storage and retrieval transactions (AS/RS) | real industrial case (food and beverage) | open | PAGE (agent) | nothing |
| 49 | AIST PDR Challenge 2017 / xDR Challenge 2018 (Japan) (`unit.aist.go.jp/rihsa/pdr-warehouse2017/; unit.aist.go.jp/rihsa/xDR-Challenge-2018/`) | none stated | unknown; 2017: 8 workers, 3 h each; 2018: one week, 34 employees | no (shelf ids, not SKUs) / Unix time | shelf number + x,y,z | yes (map, shelf csv, BLE beacons) | YES: worker, time picked, shelf, picks | real working warehouse | email AIST for an access pass; a registration for test data | PAGE (agent) | MODEL CHECK, if access is granted |
| 50 | Frameworx / Daiwa logistics open-data contest 2016, 2017 (`daiwa-open-challenge.jp/2016/2016-j.html; contest.frameworxopendata.jp`) | contest agreement: no commercial use, no redistribution | unknown; 2016-02-17 (one afternoon); 2017 | 2016: no; 2017: unconfirmed / clock time | shelf number + xy | warehouse_map | 2016: worker position log and work log (HANDY_PICK ...), about 720 picks (blog) | real (TRUSCO warehouse, 2016) | registration with approval; data probably withdrawn | PAGE (agent) | NOT REACHABLE |
| 51 | ECGLS WMS extracts on the Industrial Data Portal (idx.or.kr): picking, shipping, location hit rate, stock (`idx.or.kr/portal/data/search/02540501-e9f1-5ffb-b52e-466072f9ac55 (and siblings)`) | KOGL type 1 on sibling pages; picking page blank | csv; no preview; 2021-22 | unconfirmed / date only on the sibling pages | unconfirmed | no | UNCONFIRMED (title 'picking BASEFACT') | real (3PL) probably | paid, purchase link did not resolve | PAGE (agent) | ASK THE PORTAL |
| 52 | DACON smart warehouse shipping delay (`dacon.io/competitions/official/236696/data`) | not stated; registration required | 250,000 x 94; 2026 | no (aggregates) / 15-minute slots | no | categorical metadata | no | SYNTHETIC (simulation snapshots) | login | PAGE (agent) | nothing |
| 53 | AI Hub warehouse sets (510 work safety, 71861 logistics space, 71713, 71924) (`aihub.or.kr`) | not seen | 142 to 705 GB; 2021- | no | no | no | no (images, detections) | real or staged | login + approval, Korean nationals | PAGE (agent) | nothing |
| 54 | data.go.kr: fish cooperative logistics-centre in/out; Korea Post shopping orders (`data.go.kr/data/15102797; data.go.kr/data/15142411`) | KOGL 'no restriction' | 6,390 rows; one year; 2024-03 to 2025-03 | aggregate / parcel level | no | no | no | real | file open; API needs key | PAGE (agent) | nothing for picking |
| 55 | CJ Logistics Future Tech Challenge 2025, task 2 (order picking) (`teschallenge.cjlogistics.com`) | no public data page | unknown; 2025-06-23 to 07-21 | probably | probably |  |  | real, not public | not public | PAGE (agent) | NOT REACHABLE |
| 56 | Teleoperated order-picking ROSBAG (Soongsil Univ.) (`zenodo.org/records/14625181`) | CC BY 4.0 | 857 MB; 2025-01 | no | no | no | robot arm logs | real lab | open | PAGE (agent) | nothing |
| 57 | Fraunhofer IIS Warehouse Dataset (`fraunhofer.de (camera positioning)`) | non-commercial research only | unknown; unknown | no | no | yes | no | real | open | PAGE (agent) | nothing |
| 58 | Virtual Reality in Manual Order Picking study (TU Darmstadt) (`doi:10.25534/tudatalib-309.4`) | CC BY 4.0 | 113 MB largest file; 2020 | no | no | no | per-participant rack-interaction timestamps (lab experiment) | real experiment, 112 participants | open | PAGE (agent via B2FIND) | context |
| 59 | Harvard Dataverse: data about products location and orders (ZKAGAK) (`doi:10.7910/DVN/ZKAGAK`) | rights empty | unknown; 2021 paper | unconfirmed | unconfirmed |  |  | unconfirmed | Harvard search was blocked; page not opened | PAGE (agent) | CHECK BY HAND |
| 60 | Case picking, anonymised (Zenodo 24936208) (`zenodo.org/records/24936208`) | unknown | 349 MB zip; unknown | unconfirmed |  |  |  | anonymised real? | open | PAGE (agent) | CHECK BY HAND |
| 61 | Chinese data-asset registry notices: order picking efficiency data set; storage picking route optimisation data set (`selectdataset.com listing`) | none | claims 32 million records; 2025 | claims yes / claims | claims shelf coordinates |  | claims picker start/end and path | unconfirmed | registry notice only; no download seen | PAGE (agent) | NOT REACHABLE |

## What was searched, and how far

Seven searchers worked in parallel, each with a log; counts are results looked at, rounded. English everywhere; Korean,
Chinese, Japanese, German, Spanish and Portuguese where the source has such content; French and Italian once each.
Nothing was downloaded by them and no one logged in; every download above was done and read here. "Stop" says whether two
further searches brought nothing new.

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

## Decisions needed from the owner

1. **Logins and approvals** (no account was created or terms accepted): Hugging Face `VillanovaAI/Temporal_Logistics_Inventory_Movements`
   (gated, manual approval); Kaggle (Swiggy picklist, Olist, Instacart); the Mendeley file server answers scripts with a browser
   challenge, so Roy and Bansal and the footwear mirror need a browser download; AI Hub and DACON (registration); AIST
   (e-mail for an access pass); the industrial data portal idx.or.kr (paid or by inquiry, `info-idx@koiia.or.kr` per the page).
2. **Terms to ask for:** warehouse-science.com (may an extract of dataset 3 be published, and may its pick statistics be
   compared with ours in public); Zenodo 14211836's author (a licence); Samir Saci (where the 5,000 lines come from).
3. **XLSX input.** UCI, Roy and Bansal, Naver and Pet Company X are XLSX. The reader reads CSV only. Reading XLSX in the
   browser needs a small unzip and XML reader (no new dependency is needed for the first sheet, as the converter used here shows).
4. **File encoding.** `lab/lib/spec.js` reads UTF-8 only. A CSV saved by Excel on Korean Windows is CP949. Either say "CSV UTF-8"
   in the instructions or detect it there.
5. **Dates written `MM/DD/YYYY hh:mm AM`** are refused because day-first and month-first cannot be told apart. An explicit
   `orders.dateFormat` would let the user say which.
6. **Test load.** `node lab/test/test_lab.js orders` ran four tests, one of them a `run` with `jobs: 4`
   (up to four simulator processes); it was run sequentially, never alongside another.
