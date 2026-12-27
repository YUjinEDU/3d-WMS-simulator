# Public datasets for the product

Written 2026-12-27, merged the same day from two independent searches (A: 219 rows; B: 82 names, 65 of them confirmed) and a
round 4 that went looking for what both missed. Goal: [`product.md`](../product.md): drop in an order file and see what
happens. The project has no order file from a real warehouse, so public data has to carry three jobs: an example that opens on
the page, a check of the model against reality, and stress cases. The table is also in [`public-datasets.csv`](public-datasets.csv)
(our own table about the datasets, not their content). No third-party data is committed; downloads live in the gitignored
`external-data/`. Numbers on this page come from the files themselves, counted with one script
([`scripts/data/order_file_stats.py`](../../scripts/data/order_file_stats.py), definitions in its header); the overlap numbers
come from [`scripts/data/catalogue_overlap.py`](../../scripts/data/catalogue_overlap.py) run on the CSV.

**In short.** (1) Page example: round 5 found a strong alternative to UCI Online Retail II, not a winner: a Turkish online fashion
retailer (Zenodo 24841535, CC BY 4.0, 360,032 orders, 13,202 products, median day 607 orders and 1,570 units, one unit per line
in the median line); it is real by the shape of its numbers, not confirmed, and it has **no clock time**, only the day, and no small shop. UCI (clock to the minute), Pet Company X and a real small tire shop
(figshare 35139775, CC BY 4.0, 14 invoices a day, 502 items, day only) also open. Nothing new beats the footwear data for locations, and no public small-crew pick log was found. The REES46 jewelry shop may still be better,
but it needs your Kaggle account and nobody has opened the file. (2) Orders with real SKU locations: the footwear dataset, then Samir Saci's sample
(origin unconfirmed); Zenodo 14211836 is generated. (3) A pick log of a small crew: none is public; Bartholdi (130 pickers) checks
unit times only. (4) Two things need you for a minute each: the Kaggle download and the Hugging Face access request
([list](#what-needs-your-account-or-your-browser)). (5) The catalogue has 265 datasets; the overlap numbers say about 119 open
on-topic ones exist, but that estimate is a floor, because the two searches share their blind spots.

## Recommendation

**The catalogue holds 265 distinct datasets in 277 rows (9 rows repeat another row, 3 rows only list names that were set aside). Only 23 of them are real order, pick or
layout data that open without a login, and none of those is a real pick log of a small crew.** What each job can use:

1. **Page example (order, SKU, quantity, clock time, a licence that allows shipping).** No public file has all of: a small shop,
   many SKUs, goods taken from shelves, a clock time and a clear licence. **New in round 5:** a real Turkish online fashion retailer
   (Zenodo 24841535, CC BY 4.0; 360,032 orders, 789,560 lines, 13,202 products, 577 days from 2025-01-01; opened and counted here):
   the median day has 607 orders, 1,312 lines and 1,570 units, 1.19 units per line, so it fits the engine's one-unit-one-pick count
   without scaling (UCI's median day is 16,372 units); it holds the day, **not a clock time**, it is no small shop, and the file has one row per unit
   (lines are rows with the same order and product joined here; the order reader refused the file on 2026-12-27, because it does not know the header `product_code`).
   Whether it is real is judged from the numbers (57% one-line orders, the top 20% of products hold 71% of lines, a day holds 484 to 3,636 lines); the README says the article is cited
   in the record, but the record names none. A real small shop is also open now: **Fortune Buana Ban**, a tire
   retailer and workshop in Indonesia (figshare 35139775, CC BY 4.0; 6,663 lines, 2,889 invoices, 502 items, 14 invoices a day;
   day only; part of the lines are workshop services; its README says 7,138 rows and 2,906 invoices, the file has 6,663 and 2,889, counted by a CSV reader and by newlines). The best
   two that open here and may be shipped with a clock time:
   **UCI Online Retail II** (CC BY 4.0, a real UK online wholesaler; 307 days; the quietest day has 293 lines; the reader
   opens the XLSX as it is and leaves out and counts the returns; fee codes such as POST and DOT it does not know) and **Pet Company X** (CC BY 4.0, a real Shopify shop: right file format,
   but 14 SKUs and 6 orders a day). Two more small shops open here but are weaker: a printing shop (Zenodo 20790646, CC BY 4.0,
   clock times, 273 items that are print jobs, not shelf goods) and a bakery set (Zenodo 24014716, CC BY 4.0, 35 products, but its
   columns look generated). **The best file may sit behind a login:** the REES46 jewelry store (a real online shop, three years,
   order times to the second, "free to use, mention the source") and a 273-order women's clothing shop on Kaggle; both need the
   the maintainer's Kaggle account ([list below](#what-needs-your-account-or-your-browser)).
2. **Orders with real SKU locations ("which products should move").** **The footwear dataset** (CC BY 4.0; 122,370 lines in 32,634
   orders; real pick locations and a CAD layout) is the only licensed, clearly real one, and it is what the model was built on.
   Second, **Samir Saci's `picking-route` sample** (MIT; 5,000 lines, 1,050 SKUs, each with one location and x,y coordinates; the
   origin is not stated). Local only: Bartholdi dataset 3 (locations, no coordinates, no licence) and Zenodo 14211836 (locations
   and a map, no licence, and it is generated, see below).
3. **Pick logs with worker, time and place from a small crew: none is public.** The two real ones are not small or not real
   work: Bartholdi dataset 3 (130 pickers, 81 on a typical day; no licence) and DaRA (a staged lab, 6 people a session, 270 picks;
   its inter-pick spread is already in the model). The footwear file has an operator column (7 on a typical day) but its time is
   the release time of the order, not the time of a pick, so it is not a pick log. Real pick logs exist in papers
   (40 pickers in a frozen-food warehouse; 156 pickers in an AGV pilot) and are not public as far as found (the first
   says its data are confidential). The one open lead is the gated Hugging Face movements set (operator, terminal, clock time,
   location), which needs your account and approval ([list](#what-needs-your-account-or-your-browser), row 4). That is a finding for
   `product.md` item 4 of "Version 1 is done when": the model can be checked against **unit times**, not against **congestion in a
   small warehouse**.
4. **The search is wide, not complete** ([what is unfinished](#what-was-searched-and-how-far)). The two searches
   found the same 49 of about 110 open on-topic datasets; a capture-recapture estimate says about 119 exist and 7 were missed by
   both, but rounds 4 and 5 alone found 20 more in that group, so the true number is larger ([section](#two-searches-one-list)).
   The real-data part is where it fails: the estimate says nothing is missing, and rounds 4 and 5 found 5 more open and 7 more
   behind logins or a browser challenge, because shop and point-of-sale data is not described with warehouse words.

**Model check: Georgia Tech / Bartholdi "dataset 3"** (a real wholesale distributor): the one public file with a real
**pick log**: 2,079,011 picks, 130 pickers, 16,326 locations, 129 days (2017-01-03 to 05-31), worker and time to the second. It is
**not** a check of congestion: there are no layout coordinates, 81 pickers work on a typical day (the model has at most 8),
and the location codes are not decoded. It checks unit times. It has **no licence**; the site asks for the acknowledgement "This
data courtesy of warehouse-science.com" outside its own course. We may publish error figures; we should not ship an extract
without asking. The one other independent check is **CorVS** (a real warehouse, 463 worker tracks of one hour, CC BY-NC, walking
only). **DaRA's pick log is not independent**: the calibration already took its inter-pick spread from it.

**Stress:** the **KIT benchmark** (CC BY 4.0, 2 GB, synthetic layouts and order streams) and **Online Retail** itself (returns,
non-product codes such as POST and DOT, wholesale quantities). **Zenodo 14211836** is the largest order stream with a location
for every line, but **it is generated** (below), has no licence, and stays local.

## Ranked for the product, with the file shapes

Every number is from the file, with one set of definitions: a *line* is a row; an *order* is a distinct order id; a *day* is the
calendar date as written; *top 10* is the share of **lines** held by the 10 busiest SKUs; *80%* is the number of SKUs that hold 80%
of the lines. "Median day" is over days that have at least one line.

| File (licence) | Lines, orders, SKUs | Period, days | Median day: lines / orders / SKUs | Lines per order: median (p90); single-line | Units per line: median (p90) | Top 10, 80% | Clock; where / who |
|---|---|---|---|---|---|---|---|
| **(a) UCI Online Retail II**, sheet 1 only, returns and fee codes removed (CC BY 4.0) | 510,681; 21,700; 4,275 | 2009-12-01 to 2010-12-09, 307 | 1,509 / 66 / 839 (smallest day 293 lines) | 14 (50); 13% | 3 (24); mean 11.8 | 3.6%, 1,269 SKUs | to the minute; no / customer only |
| **(a) Pet Company X, Shopify** (CC BY 4.0) | 1,560; 1,265; 14 | 2026-01-01 to 06-30, 181 | 8 / 6 / 5 | 1 (2); 82% | 1 (2) | 99.7%, 5 SKUs | to the minute; no |
| (a) printing shop, Zenodo 20790646 (CC BY 4.0) | 8,808; 5,547; 273 items | 2024-05-02 to 2025-10-31, 526 | 16 / 10 / 8 | 1 (3); 59% | 2 (9); mean 9.9 (print jobs, fractional) | 70%, 22 items | to the minute; no |
| (a) bakery, Zenodo 24014716 (CC BY 4.0) | 19,321; 6,576; 35 | 2023-01-01 to 2024-12-31, 731 | 25 / 9 / 17 | 3 (5); 17% | 2 (4) | 44%, 24 products | hour and minute; no |
| **(b) Footwear, `Customer_Order.csv`** (CC BY 4.0) | 122,370; 32,634; 2,517 (reference + size) | 2023-01-05 to 10-19, 178 | 590 / 164 / 294 (up to 3,028 lines) | 1 (8); 59% | 1 (3); mean 1.9 | 8.3%, 543 SKUs | release time; real pick locations in `Picking_Wave.csv`, 24 operators |
| **(b) Saci `picking-route` sample** (MIT) | 5,000; 3,584; 1,050 | 2018-12-01 to 12-16, 16 | 339 / 240 / 203 | 1 (2); 74% | 1 (1); mean 1.1 | 22.7%, 322 SKUs | date only; one location with x,y per SKU |
| (b, local only) Zenodo 14211836 (no licence) | 721,905; 131,766; 1,426 | 2023-10-26 to 2024-01-24, 91 | 7,937 / 1,453 / 1,387 | 5 (9); 10% | 1 (1) | 2.7%, 901 SKUs | date only; one address per SKU |
| (b, rack faces only) ezegrenat `shelf-selection-optimizer`, `backlog.json` + `stock.json` (no licence) | 390,855; 130,144; 59,589 | one day, 2025-10-09 | 390,855 / 130,144 / 59,589 | 3 (5); 20% | 1 (1) | 0.08%, 34,118 SKUs | to the microsecond (28,800 distinct stamps); rack, face, level, position per SKU, no coordinates |
| **(a) Turkish fashion retailer, Zenodo 24841535**, rows of one unit joined to lines (CC BY 4.0) | 789,560; 360,032; 13,202 | 2025-01-01 to 2026-07-31, 577 | 1,312 / 607 / 859 (smallest day 484 lines) | 1 (5); 57% | 1 (2); mean 1.19 | 4.5%, 3,773 SKUs | day only; no |
| **(a) Fortune Buana Ban tire shop, figshare 35139775** (CC BY 4.0) | 6,663; 2,889; 502 | 2026-04-01 to 10-31, 213 | 31 / 14 / 15 | 2 (4); 27% | 2 (4) | 72%, 38 items | day only; no |
| (a, purchasing not picking) City of Austin purchase order lines (portal terms) | 324,415; 169,591; 11,099 | 2009-10-01 to 2026-11-30, 4,474 | 66 / 34 / 36 | 1 (4); 72% | 2 (62); mean 348 | 16.9%, 1,276 codes | day only; no |
| (b, unconfirmed) PLOS ONE fabric warehouse set, figshare 35347872 (CC BY 4.0) | 42,343; 6,038; 4,000 | 2025-01-01 to 12-15, 48 (days 1, 5, 10, 15 of months) | 810 / 115 / 682 | 7 (9); 0% | 4 (12); mean 5.6 | 0.6%, 2,595 SKUs | to the minute; a location code and a Manhattan distance per SKU (all lines), no coordinates |
| (b, no locations) Saci gist `1-2017.csv` (no licence) | 144,339; 59,372; 4,864 | 2017-01-01 to 01-31, 31 | 4,891 / 1,979 / 1,252 | 1 (5); 51% | 1 (1) | 20.6%, 662 SKUs | date only; none |
| **(c) Bartholdi dataset 3** (no licence) | 2,079,011; 106,090; 3,294 | 2017-01-03 to 05-31, 129 | 16,822 / 863 / 1,899 | 10 (39); 9% | 12 (72); mean 34.5 | 4.1%, 890 SKUs | to the second; 130 pickers, median 81 a day; gap between a picker's picks: median 39 s, p90 176 s; 16,326 locations |
| **(c) DaRA `WMS__movement_data.csv`** (CC BY-NC 4.0) | 270 picks (540 rows); 15 SKUs | 2024-05-22 to 05-24, 3 sessions | 90 picks per day | one pick per movement | 1 (1) (quantities are negative on the rack side) | n/a | to the second; 18 subjects, 6 per session, 15 picks each; gap median 35 s |

Round 5 added four rows to this table. The fashion retailer has the day size and the unit-per-line shape of this simulator, but no clock time and no
locations. The tire shop is a real small shop, with services mixed in and the day only; Austin's lines are purchase orders of a
city, which is buying, not picking; they show what a real order file with a date, an id, a code and a quantity looks like. The fabric set (PLOS ONE paper 10.1371/journal.pone.0364405, which calls it historical orders of a fabric warehouse) has orders with a minute time, quantities in rolls and a
location code per SKU, CC BY 4.0; its shape is unusual (5 to 9 lines per order in equal shares, top 10 SKUs hold 0.6% of lines, flat hours with two spikes, only the 1st, 5th, 10th and 15th of each month), so it is a (b) candidate beside the Saci sample, not confirmed real, and it has no worker, so it is not job (c).
Seattle library checkouts (one month read: 291,434 checkouts, 9,757 a day, a time to the minute, a call number as shelf mark, public domain) have an item, a time and a shelf mark, but no order, one unit each and no worker: a demand curve over the day, not a pick log.

Two more open candidates for (b) were opened to make sure the ranking is not missing one: **ezegrenat** (above: one day, quantity
always 1, flat over the 24 hours, top 10 SKUs hold 0.08%, no licence; it looks generated or scaled, so it does not displace the
Saci sample) and **margaritavit** `min_order_picking_path` (MIT; 25,291 pick slips of aircraft parts; opened by a search agent:
no quantity, time or location). The second place of (b) is still the Saci sample, whose origin is unconfirmed; the
gated Hugging Face and Kaggle files in the list that needs an account were not opened and could displace it.

What each one is good for, in one sentence:

- **UCI Online Retail II:** a real day of a wholesaler in the page example, with the quantities scaled or the quietest days used (the
  engine counts one unit as one pick; the median day here is 16,372 units against 1,110 for the median footwear day), and a
  stress file with wholesale quantities and big orders. UCI figures cover sheet 1 only (the second sheet, 2010-12 to 2011-12, was
  not profiled); an earlier run of the simulator on the smallest day of the whole file (2010-02-10, 860 raw lines, 31 invoices; counted before the cleaning above, so not the 293 of the table), 8 pickers, one seed, one job, finished in 24 s with 3,088 lines picked, **695 short (18%)** because wholesale quantities of one product land on a footwear size with little stock, and 30 of 31 orders shipped. A normal day is untested.
- **Pet Company X:** proof that an unedited Shopify export is read; it is too small to show congestion.
- **Footwear:** the Moves answer ("move these 10 products") can be demonstrated and tested on real locations: compare the real
  slotting with the class-based and random ones in the same dataset; stock is synthetic and the dates are release dates.
- **Saci sample:** a second warehouse with real-looking coordinates to see whether a Moves answer holds outside the footwear
  warehouse (walking distance only; 74% single-line orders; no clock time). The origin is not stated: the author's article calls
  the layout "actual", a paper by other authors (Rymarczyk et al. 2024, doi 10.13166/jms/191201) uses 307,046 orders of the same
  columns with order numbers like `ZS-26770/16/ICK` and does not say where they come from. Likely real, not confirmed.
- **Bartholdi:** checks one person's pace, the gap between picks and the daily curve against 2 million real picks
  ([model check](model-check.md)); no congestion, no coordinates.
- **DaRA:** a small, real-time sequence per worker (location, item, time) to look at route order; staged, 15 picks per person.

Caveats on the numbers: the UCI figures are for the first sheet only; DaRA's quantities are negative because the script keeps
the rack side of each pick; "top 1 %" is not used because with fewer than 100 SKUs it would be one SKU; the printing shop's
quantities are fractional (meters, pieces) and its items are jobs, not stock keeping units; Saci's dates are month/day/year
(12/13/2018 is 13 December), which is why the period differs from the one in the second search.

## Two searches, one list

**Unit and matching.** One dataset is one row; the several versions of a Zenodo record are one dataset (matched on the concept
record, not only the record number), a dataset published twice counts once, and a set named inside one entry of search B
(for example "Bartholdi datasets 1 and 2", "SLAPStack WEPAStacks and CrossStacks", six sets in one Mendeley entry) counts as
separate datasets. Matching used DOI, URL, concept record and name. A has **219 rows** (the brief said 218) which are
**210 datasets**: rows 31/77, 32/78, 30/173, 39/183, 40/41 (one dataset, two versions), 45/46, 50/51, 73/182 and 216 (inside 177)
repeat each other. B has **82 names** (65 confirmed sets and 17 "not confirmed" leads): **67 are in A**, **15 are new**, of which
two (`felilama/...` and `prunett/SLAPRP1`) are dead links (HTTP 404, checked here), so 13 new rows. One of B's "new" sets was A's
row 56 under another record number (Zenodo 8273636 and 8273635 share a concept record). Round 4 added **28** datasets and round 5 **14**
that neither search had.

| Group of datasets (open, on topic: orders, SKU places, layouts or pick logs) | A found | B found | both | union | Estimate of how many exist | Missed by both (estimate) | Found only in rounds 4 and 5 |
|---|---|---|---|---|---|---|---|
| All kinds | 106 | 55 | 49 | 112 | 119 | 7 | **20** (12 + 8) |
| Synthetic and benchmark sets | 59 | 31 | 27 | 63 | 68 | 5 | 5 (5 + 0) |
| **Real orders, pick logs, layouts** | 17 | 14 | 13 | 18 | 18 | **0** | **5** open (3 + 2), and 7 more behind a login or a browser challenge (4 + 3) |

How the estimate is made, and why it is a floor: this is Chapman's form of the capture-recapture estimate,
(nA+1)(nB+1)/(m+1) − 1, where nA and nB are what each search found and m what both found. It assumes the two searches are
independent and that every dataset is equally easy to find. Neither is true: both searchers used the same indexes (Zenodo,
Mendeley, GitHub, DataCite) and warehouse words, famous sets are found by everyone, B kept only open sets so its list is
a sub-list of A in kind, B's "not confirmed" names count as found, and `kind` was assigned after both lists were known. The
round 4 used **shop, point-of-sale and ledger words that neither search used** and found 12 more in the all-kinds
group and 3 in the real group (round 5 added 8 and 2), while the real-group estimate says 0. So read the table as: **at least** the union plus round 4
(132 in all-kinds), the real part (23 open and 21 behind a login or another gate, counting rounds 4 and 5; these 21 are described as real by their pages and were not opened, so some may not be) is incomplete by an amount we
cannot measure from three searches that share their blind spots. The numbers are recomputed from the CSV by `scripts/data/catalogue_overlap.py`.

## Where search A and search B disagree, settled

| Item | A said | B said | What was found | Verdict |
|---|---|---|---|---|
| **Zenodo 14211836** (Rybickova): real? | looks generated (flat distributions) | real (3 months of anonymised warehouse orders) | The record names no origin, has no related paper and no licence. In the file: lines per order are uniform from 1 to 10 (13,000 orders each; χ² = 12 on 9 degrees of freedom); every weekday, Sunday too, has 103,000 lines; orders a day vary less than chance (variance 644 for a mean of 1,449; chance would give about 1,449); the number of orders with a repeated SKU is 2,041, against about 1,900 expected from independent draws at the observed SKU frequencies; the top 20% of SKUs hold 36% of the lines (footwear 78%, Saci 72%, Bartholdi 71%) and 901 of 1,426 SKUs are needed for 80% of them (footwear 543 of 2,517). A search for the author's work found nothing that names the warehouse (an unrelated Notino thesis came up first and was opened: it does not mention this set). | **Treat as generated** until the author says otherwise. Not evidence about real order shapes. |
| Zenodo 14211836: orders | 131,839 | 131,766 | A counted (date, order number) pairs; 73 orders cross midnight. | B (131,766). |
| Footwear: period | 2023-01-05 to 2023-03-28 | to 2023-10-19 | The file runs to 2023-10-19 (178 days). The earlier date is only the part the simulator uses. | B. |
| Redmer CALP: real? | real | synthetic or parametric | The record: "The data are a real life ones and were gathered in the logistics company ..." | A. |
| Mendeley gvbb396xvm: size | 79.5 MB | 508 KB | 146 files; 508 KB is the xlsx alone. | A. |
| UCI Online Retail II: header | `Invoice, Price, Customer ID` in an xlsx | the header of Online Retail I and a `data.csv` | A opened the file. B's confirmation is wrong for set II. | A. |
| Bartholdi dataset 3: rows | 2,079,012 | 2,079,011 | 2,079,011 lines plus one repeated header row. | Both. |
| Saci picking-route: dates, origin | unconfirmed tutorial sample | real, 2018-12-02 to 12-11 | The dates are month/day/year; the file runs 2018-12-01 to 12-16; the origin is not stated. | Neither: "unconfirmed". |
| L17_533 (Oxenstierna) | the only unread lead for a pick log | synthetic benchmark | Opened (3 files): generated (a random seed and a regular grid); its "picking log" is a list of orders used to score a slotting. | B. The lead is closed. |
| OTEB (Zenodo 23121289) | not listed | CC BY 4.0 | Derived from Olist, which A lists as CC BY-NC-SA 4.0; the two licences conflict. | Not shippable until settled. |
| DataCo (Mendeley 8gx2fvg2k6) | not listed | real, "claimed", with placeholder URLs | The file server answers with a Cloudflare challenge; B's reading could not be repeated. | "Unclear" (B's own evidence points to a teaching set). |
| Zenodo 8273636 (B) vs 8273635 (A) | row 56 | row 37 | The same concept record. | One dataset. |
| Swiggy picklist | DOI 14267669 | DOI 14268334 | Two versions of the same Kaggle dataset (DataCite). | One dataset. |
| LARa | record 3862782 | record 8189341 | Version 03 of the same dataset. | One dataset. |

## What needs your account or your browser

Nothing here was bypassed: no account was made, no terms were accepted, no challenge was passed. Each line says the exact
page, what the file would give, and whether it is worth the minute. Ordered by how much it would change the answer.

| # | Page | What it would give | Your action | Worth it? |
|---|---|---|---|---|
| 1 | `kaggle.com/datasets/mkechinov/ecommerce-purchase-history-from-jewelry-store` (REES46 / Open CDP; `rees46.com/en/datasets` links here) | A real small online shop: order, product, quantity, order time to the second, 13.6 MB; the page says "free to use, mention the source". The best page example found, if its columns are as described (read only through a page reader) | Kaggle login, download the one file into a new folder; tell me the folder | **Yes**: the only candidate for job 1 that is a real shop with clock times to the second and a free-use sentence (UCI and Pet Company X are CC BY too, but one is a wholesaler and the other tiny) |
| 2 | `kaggle.com/datasets/shilongzhuang/-women-clothing-ecommerce-sales-data` | 273 orders, 531 lines, Jun to Sep 2022, a clothing shop. Licence "Other (specified in description)" and the description gives no terms | Kaggle login; and a message to the author asking for terms | Only after the author answers |
| 3 | Mendeley Data (all CC BY 4.0, all answer scripts with the browser challenge): `doi:10.17632/w6zjtdjk9m` (**IRPD, a real pharmacy POS: 649,656 sales rows and 804,027 stock movements, 2023 to 2025, 85.6 MB**), `doi:10.17632/kcgf45y24m` (a real food and beverage business, 5.4 MB), `doi:10.17632/2ym7v78wtd` (a pharmacy, 8.6 MB), `doi:10.17632/ggbkd8ck3x` (Roy and Bansal) and `doi:10.17632/8gx2fvg2k6` (DataCo) | IRPD: the largest real small-business sales and stock-movement log found (a pharmacy, so many items per day; whether it has times of day is in its README, not read). Roy and Bansal: 100,000 real e-commerce records with `order_date`, `shipped_at`, `prod_sku`, `prod_qty`. DataCo: a supply-chain set that B's own evidence suggests is a teaching set | Open the page in a browser and press Download (the file server shows a Cloudflare check to scripts) | IRPD yes (one file, download it and read the README); Roy and Bansal yes; the pharmacy and F&B sets after IRPD; DataCo low |
| 4 | `huggingface.co/datasets/VillanovaAI/Temporal_Logistics_Inventory_Movements` | Warehouse movements with operator, terminal, clock time and location: the only public-looking pick log that might fit a small crew | Hugging Face login and a request for access (manual approval; terms not visible until you ask) | **Yes if you accept the terms**: it is the one lead for job 3 |
| 5 | Kaggle: Swiggy picklist (`doi:10.34740/kaggle/dsv/14267669`), Olist (`olistbr/brazilian-ecommerce`), Instacart (`psparks/instacart-market-basket-analysis`), Bread Basket (`mittalvasu95/the-bread-basket`, CC0, no quantity), Indonesia e-commerce (`bakitacos/indonesia-e-commerce-sales-and-shipping-20232025`, no SKU), factory storage (`aviranmarzouk/order-and-collect-factory-storage`; search B gave the slug `order-and-collect-products-factory-storage`, so one of them is wrong) | Swiggy: pick lists with locations (a third-party upload); Olist: real Brazilian orders (CC BY-NC-SA); Instacart: baskets with only the hour of day; the rest are weak | Kaggle login. An API token would also let me list datasets by name, which is the one Kaggle step this search could not do | Swiggy and the factory-storage one are worth a look; Olist and Instacart are known shapes |
| 6 | `pubsonline.informs.org/doi/suppl/10.1287/msom.2021.0994` (RiRiShun / Haier, MSOM 2021 challenge) | 14 million orders, 18,000 SKUs, 103 warehouses: the largest real order set found. Returned HTTP 403 to scripts; membership or a click-through may apply | Open in a browser; read the terms | Yes to look: it may be too large and too restricted to ship, but it is real |
| 7 | AIST: `unit.aist.go.jp/rihsa/pdr-warehouse2017/` and `.../xDR-Challenge-2018/` | A real picking-log challenge (PDR / xDR); its authors say the WMS data cannot be widely released | E-mail the contact on the page for an access pass | Low to medium |
| 8 | `scholar.sun.ac.za` handles `10019.1/86143` (Stellenbosch picking line set A, four scenario zips of 8 to 13 MB) and `10019.1/86153` (set B, `SLP_Data.zip`, 498 KB) | Real picking-line sets from a South African warehouse; known only from archive snapshots; no licence seen | Try the pages from your network (they timed out seven times here) | Medium |
| 9 | Korea: `data.go.kr/data/15147519` (Korea Post orders, a captcha before download; the same data as 15142411) and the ledgers 15168996, 15169410, 15169216, 15144772, 15171984, 15171990 and 15102800 (KOGL "no limit" use, not order lines); `idx.or.kr` ECGLS (picking, shipping, location extracts; paid or by inquiry, `info-idx@koiia.or.kr`) | Korea Post: real parcel orders. The ledgers are inbound and flow records. ECGLS: possibly the only Korean WMS extract, columns unknown | A captcha and a login in a browser; an e-mail for ECGLS | Low for the ledgers; ECGLS only if you want a Korean WMS file and will pay |
| 10 | Tianchi `tianchi.aliyun.com/dataset/138679` and `/207246` (JavaScript pages) | Chinese e-commerce and logistics sets; unseen | Open in a browser | Low |

**Questions to the authors** (one message each, no account needed):

- warehouse-science.com (Bartholdi dataset 3): may an extract be shipped, and may our error figures be published beside theirs?
- Author of Zenodo 14211836: where do the orders come from, and under which licence?
- Samir Saci (`picking-route` sample and the gist `1-2017.csv`): where do the 5,000 and 144,339 lines come from, and what licence has the gist?
- Author of the women's clothing set (item 2); the authors of Rymarczyk et al. 2024 (data statement); and for pick logs from a small crew,
  the authors of the frozen-food warehouse study (Ranasinghe, Loske, Grosse) and of the voice-picking study (Leroy et al., Hasselt).

**Cited-by, done 2026-12-27 (evening, OpenAlex, nothing new):** eight OpenAlex requests, one at a time, none answered 429. Citers of Henn and Waescher 2012
(OpenAlex W1988119270, 221 citers) and of Valle et al. 2017 (W2603290257, 177) were filtered to those whose title or abstract names a data set,
benchmark or real data (27 and 43 papers), and those of UCI Online Retail II (W6963889901, 68) to the 8 that mention a warehouse, picking or a new
data set. **No public order lines or storage locations that this file does not already name.** What came up: the B2B-Parts-Rec data paper (arXiv
2612.36801, KDD 2027) is row 205 already; the integrated returns-and-orders paper (arXiv 1909.01794) publishes 12 instances, but its own text says
they are generated (random locations and quantities); the nested-annealing papers and the Networks 2026, HAL 2026 and arXiv 2604.27622 papers
name new or randomly generated benchmarks (abstracts only, not opened); the papers with "real data" in the abstract (an e-commerce warehouse, a Riyadh grocery store, an auto-parts warehouse,
a Pakistani cement firm) do not name a public copy. Not done: SmartWMS (no paper in OpenAlex), Saci's picking-route (no paper) and Bartholdi (the book
is not indexed); the other citers of Henn and Waescher (about 190) and Valle (about 130) have no data word in the title or abstract and were not read.

**To retry later, no account needed:** Semantic Scholar "cited by" for SmartWMS, Saci's picking-route and Bartholdi; GitHub code search (needs a login);
Codeberg and Gitee (blocked to scripts); Harvard Dataverse (HTTP 403 to scripts); `datos.gob.es`, `data.gov.tw`, `data.gov.hk`,
`data.go.jp`, `dados.gov.br` and `dados.ufv.br` (not reachable by plain HTTP from here).

## What cannot count as an independent check

Used to build or calibrate the model ([`sim/calibration.md`](../sim/calibration.md)): the footwear dataset itself (orders, waves,
CAD layout), THOR (walking speed, passing), Task Interleaving (forklift element times), SmartWMS (shape of the pick-time tail),
and **DaRA**: `docs/sim/calibration.md` section 1 took the inter-pick p90/p50 = 2.71 from `WMS__movement_data.csv` (270 picks,
18 pickers) and `scripts/test_congestion.js` enforces it, so that file is not independent (the BLE, IMU and video files were
not used). Leroy et al. 2025 (voice picking, route deviations) is a paper, used for the size of route deviations only. Independent of
all of these: Bartholdi, CorVS, the UCI sets, Pet Company X. (Zenodo 14211836 is also outside them, but it is generated, so it is not a check of reality.)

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
WooCommerce headers are still rebuilt from documentation). Whole multi-month files and month-first dates are handled by
`lab/lib/orderDay.js` (next section), and `people` and `why` take their file through it (`lab/lib/question.js`). Headers the table above
had not seen are read by their parts (section "Headers it has not seen" below).

### `people <file>` with no option on whole files (2026-12-27, 2 simulator processes, the code before the last reader changes)

First run (the code before the second round of the reader); the rest of the table is below. `node lab/test/acceptance_orders.js external-data/acceptance --people`
runs `people` with only the file; the time is the wall time between two results.

| File | Answer | Time |
|---|---|---|
| Pet Company X, one day, 26 rows (xlsx) | "1 picker is enough: the last order is packed at 20:10", 13 h 56 min of picking, so plan two shifts | under 1 min |
| Pet Company X, whole, 1,560 rows (xlsx), 2 days to 5 | "1 picker is enough on a normal day (4 June, 10 units) and on your busiest day (17 June, 38 units) alike" | 19 s |
| UCI Online Retail, one day, 5,331 rows (xlsx) | "Even 8 pickers do not pack every order within 24 h of simulated time" | about 3 min |
| UCI Online Retail, **whole**, 541,909 lines (xlsx, 305 days) | "On a normal day (13 July 2011, 16,300 units) 8 pickers are enough; on your busiest day (5 October 2011, 46,338 units) even 8 pickers do not pack every order within the time simulated" | about 6.5 min |
| UCI Online Retail II, first sheet cut to one day, **second sheet whole** (xlsx, 19 MB: the cut kept the second sheet as it was, so this is a year of days) | "On a normal day (13 July 2011, 16,300 units) 7 pickers are enough; on your busiest day (5 October 2011, 46,338 units) no crew gave a usable answer" | about 5 min |

The rest, run the same way later the same day (one `people` process pair at a time, `--jobs 2`; `--seconds 2400`):

| File | Answer | Time |
|---|---|---|
| UCI Online Retail II, **whole**, 1,050,926 lines (xlsx, 45 MB) | "On a normal day (23 June 2010, 16,258 units) 6 pickers are enough; on your busiest day (1 December 2010, 54,014 units) even 8 pickers do not pack every order within the time simulated" | about 8 min |
| Zenodo 14211836 picking, one day (csv) | "8 pickers is the most this model can simulate, and more people would still help: with 8 the last order is packed after 19 h 20 min (18 h 22 min to 20 h 21 min over 3 tries)" | under 2 min |
| Georgia Tech pick log, Bartholdi data set 3, day 1 (csv, `01/10/2017 06:01:35 AM`) | "Even 8 pickers do not pack every order within 24 h of simulated time" | under 4 min |
| Georgia Tech pick log, day 2 (csv, 17,644 rows, 635,948 units) | the same sentence | under 4 min |

Two things were found by these runs and fixed (the first runs of the Georgia Tech days were refused in one second): (1) a file whose dates are all one day
written `01/10/2017` cannot be told day first from month first, but then the answer does not depend on it, so it is read (month first with an AM/PM clock, else day
first) and the warning says how the day is named and how to say otherwise (`dateOrder`); (2) the size limit of `people` counted units (50,000) and not rows (50,000)
at the stage where the day is read, so a day of 17,644 rows with 635,948 units was refused although the engine takes it. All 9 files of the acceptance set
(`external-data/acceptance`, each given to `people` with no option) now give an answer: 5 give a crew size for a normal day (Pet Company X day and whole, UCI Online Retail whole,
UCI Online Retail II first sheet cut and whole), and 4 say that even 8 pickers are not enough (UCI Online Retail one day, Zenodo 14211836, both Georgia Tech days): the answer there is
"plan more people or two shifts", not a crew size. Not re-run after these two fixes: the first four rows above (they ran with the code before the second round of the reader; the
reading of those files is the same, but the times are not re-measured).

### Headers it has not seen (`lab/lib/columns.js`)

The first reader found columns by an alias list, so a header outside the list was refused or, worse, read as something else. The reader now
splits a header into words (English, Korean, German, French, Spanish, Portuguese, Italian, Japanese, Chinese, Turkish, Indonesian), takes
a **kind** (order, invoice, receipt, transaction; sku, product, item, article, part, barcode; quantity, pieces, units) and a **side**
(number, code, id, name, date, price, category), and lets the cells break ties (an order number repeats in neighbouring rows, a product
repeats across orders, a quantity is a small whole number, a date parses). `product_category` is not a product, `order_date` not an order,
`unit_price` not a quantity. A date column and a clock column beside it are joined (`Date + Time`). A header line of sentences (a data
dictionary, a README) is text, not names. Every answer starts with `Your file was read as: order number = "...", product = "...", ...`, and
columns that looked as if they mattered but were not used are named after it. When a field is not clear the file is refused with the
candidates and the exact setting (`Is the quantity in "A" or "B"? Add columns {"qty": "A"} to say so.`); `check_orders` returns the same
as data (`ask: [{field, candidates, best, option}]`).

Eight real files from the catalogue that the first reader misread or refused, now read with no option. They are the failures that were reported, so
this table is **not an independent check** (the word lists were extended by language and by word, not by file name, but these files were in view;
`node lab/test/columns_exam.js` scores header cases the same way); the reading is checked by eye against what the file means:

| File (catalogue folder) | Now |
|---|---|
| fashion retail, `sales_lines.csv` | read: `order_id`, `product_code`, `order_date`; no quantity column (a row is one unit) |
| bakery, `b.csv` (date and time in two columns) | `Order_ID`, `Product`, `Quantity`, `Date + Time`; `Hour`, `Units_Produced`, `Units_Sold`, `Unsold_Units` named as not used |
| figshare lines, `lines.csv` (`date`, `time`) | `order`, `sku`, `qty`, `date + time` |
| Saci picking route, `df_lines.csv` | `OrderNumber`, `SKU`, `PCS`, `DATE`; `ReferenceID` named as not used |
| Saci gist, `1-2017.csv` | `ORDER_NUMBER`, `SKU`, `PCS`, `DATE FORMAT` |
| Indonesian tyre shop, `sales.csv` | `Nomor_Faktur`, `Nama_Barang`, `Kuantitas`, `Tanggal` |
| small business POS, `msme.csv` | columns right (`Invoice Code`, `Item Name`, `Item Quantity`, `Transaction At`); **refused on line 5: quantity "4.4"** (fractional quantities are not picks) |
| purchase orders, `po.csv` | columns right (`purchase_order`, `commodity`, `quantity`, `award_date`); **refused on line 27: quantity "12.62"** |

The README and the data-dictionary files of the same folders are refused (they are not order files), with the candidates asked about.

**The exam (`node lab/test/exam_headers.js lab/test/headers_open.json --detail`).** The open half has 66 cases: headers of real exports in 18
languages with invented rows, 51 with order lines and 15 that are not orders. The sealed half is run once by a maintainer, so what was
changed here was changed by *kind*, not by case. The reader before this work and after (51 files with order lines in each half; the sealed half
as numbers only, 2026-12-27):

| | Open, before | Open, after | Sealed, before | Sealed, after |
|---|---|---|---|---|
| right without any option | 9 | 35 | 9 | 29 |
| refused, but the right column is named in quotes (and as data: `ask`) | - | 15 | - | 12 |
| refused without the right column | 40 | 1 | 38 | 8 |
| **wrong without a word** | 2 | **0** | 4 | **2** |

The sealed half is spent with that score and open since (`lab/test/headers_opened_1.json`); a new sealed half from other systems replaces it.
So for a file nobody has shown it, expect the sealed column: a bit more than half are read at once, a quarter need one answer, and about one in 25 is read
wrong without a word. The reader fits the open half better than new files, and that is the part still to be worked on.

The 15 files that are not orders (customer list, stock list, one row per order without products) are all refused; before, 14.

What was changed, by kind: names read by their parts and more languages (a quantity named `Menge`, `antal`, `ilosc`, `Số lượng`); a unit of
measure is not a quantity (`Mengen-Einheit`); "order reference number" is an order, not a product, and `Channel SKU` is a SKU; `sales order id`
is an id, not money; a date column beside a column with the date and the clock: the second one is the time; a date column and a clock column are
joined; a column named only `num` that holds small repeating whole numbers is asked about, not silently dropped; order numbers a spreadsheet has
rounded (`5.29102E+13`) are refused; a header line of sentences is text; unused columns that look like a quantity or a date are named in the
warning with the exact setting to type. Every answer starts with the reading.

What was left out on purpose in the first round (the second round below reads two-digit years, month names and `D.2026-11-06`): fractional quantities (`4.4`, `12.62`: refused with the line); a word added only because one case has it (`下单日期`);
reading a bare name column (`bezeichnung`, `상품명`) as the product without asking; picking one of two equally strong columns (`sellerSku` or
`lazadaSku`): they are asked; headers of 500 columns with colons (Magento) are asked, not read.

A date and a clock time in two columns are read together as `<date column> + <clock column>`; the exam counts that as right only when both halves are the right
columns (case o066, bakery; the runner did not know such names at first). With the right columns given by hand (`--check`) the reader gets 47 of 51
right, 0 wrong, and the 4 it refuses are date styles it does not know. The Taobao refusal (`D.2026-11-06`) offers a `columns` setting that
will fail again: the date style, not the column, is the problem. My own 49 invented header cases (`lab/test/columns_cases.json`,
`node lab/test/columns_exam.js lab/test/columns_cases.json`) were written by the same hand as the word lists: a regression guard, not a score.

#### Second round: a reader that asks well when it does not know the words (2026-12-27)

The half of the exam that was sealed (headers of 8 other systems than the first) was scored once: **29 right, 12 helped, 8 refused, 2 wrong without a word** of 51
(the open half: 35, 15, 1, 0). The gap is what fits the files seen. The sealed half is open now (`lab/test/headers_opened_1.json`, 58 cases, 51 with order lines),
so both halves are scored below; a new sealed half from other systems replaces it, and **a score on a half that was in view is not a score on new files**.
Both halves were in view for everything below. Each row is one piece, in the order it was made (`git log`); order lines only:

| After this piece | Open half: right / helped / refused / wrong | Opened half: right / helped / refused / wrong | Kind of change |
|---|---|---|---|
| the merge (start of the round) | 35 / 15 / 1 / 0 | 29 / 12 / 8 / 2 | |
| a product must be able to be one; with no name known the cells give the candidates | 36 / 15 / 0 / 0 | 35 / 15 / 1 / 0 | **wrong without a word** (2 → 0), **refusals with no help** (8 → 1) |
| dates: month names, two-digit years, a letter before the date | 38 / 13 / 0 / 0 | 36 / 15 / 0 / 0 | **dates** (right 2 + 1, a refusal that named no column) |
| around the table: titles, totals, repeated headers | 38 / 13 / 0 / 0 | 36 / 15 / 0 / 0 | none of these cases has such lines; own cases in `test_lab.js` |
| published words of 16 more languages (Odoo 17 `sale` translations) | 38 / 13 / 0 / 0 | 40 / 11 / 0 / 0 | **words** (4 cases that were asked before: Vietnamese, Czech, Danish twice) |

The 15 and 7 files that are not orders are all refused in every row. No case is read wrong without a word in either half.

**Kind 1: a wrong product, found by what it is.** s044 took `Expense Reference ID` and s047 `OrderRowBarcode`; s003 (`lineItems.id`, the id of the line) was another of the
same kind. The mistakes had one cause: a name that says *half* a product was scored as a whole one. Now `reference`/`model` with no product word (`Expense Reference ID`)
is a candidate to ask about and is never read over a column that names a product; a name with a word of the order and a word of the product in it
(`OrderRowBarcode`) scores a fifth less; `item` alone is the line as much as the product (`lineItems.id` against `productId`) and scores a tenth less; and two columns that
hold the same cells in nearly every row (5 rows or more: `Item Name` and its copy `Item Desc`) give one answer whichever is read, so they are not rivals. What the cells cannot do
here, and I checked: in the made-up rows of s044 and s047 the wrong column holds the same codes as the right one, so no cell rule separates them; only the names do. In a real export
`Expense Reference ID` may be empty in most rows, and the reader has a rule for that (an empty or constant column is no product candidate), but no case of the exam tests it.

**Kind 2: no name is known, so the cells make the question** (never the reading; a test checks that nothing is read from cells alone). When no order or product column is read,
the question's candidates (at most 3, best first, each with one or two sample values) are the names that come closest, then the columns whose cells look like one:
an order number repeats in neighbouring rows, does not come back after other orders, has digits and no spaces; a product is a code or a name that changes inside an order
(a customer or a date is the same on every row of an order), is not a small number, a price or a date. Five of the eight refusals of the sealed half named no column
(`no order column in: <the whole header>`); now the sentence is `Is the order number in "Riferimento" (1014, 1019) or "Codice cliente" (Customer 1, Customer 2)? Add --column "order=Riferimento" ...`,
and when even the cells have no candidate, it says so without listing the header. Weak spot: with orders of one row each nothing repeats, so no order candidate comes from the cells;
a customer column that repeats like an order can rank second (s045, s019), and a status or a country can appear as a third candidate. Candidates are ranked, not proven.

**Kind 3: words**, from a published list and not from the exam: the short terms of Odoo 17's Sales module (`addons/sale/i18n/<language>.po`, "Order Reference", "Order Date", "Product", "Quantity",
"Unit Price", "Customer", "Description", "Date", "Number", "Total") in Czech, Slovak, Danish, Norwegian, Swedish, Finnish, Dutch, Croatian, Slovenian, Hungarian, Romanian, Greek,
Bulgarian, Ukrainian, Vietnamese and Thai, plus the inflected forms of the same words, folded the same way as the header. Downloaded into `external-data/odoo-i18n/` (not in the repository), read
with a script outside it. Both exam halves were in view when I chose the words, so the gain from this row is an upper bound; the words themselves do not come from them.

**Kind 4: dates.** `Sep-08-26`, `08-Sep-26 09:10`, `2026-Sep-08`, `8. září 2026`, `Sept 8, 2026`, `8 set 2026`, `3 ocak 2026` (month names of 14 languages; a prefix that two months share, such as `jui`, is no name),
`2026년 9월 8일`, `D.2026-11-06` (a letter before a year-first date), two-digit years with numbers only (`11/3/26`: day or month first is asked as for four digits). Years of two digits
are read as 20yy and a warning says so (`Years written with two digits (like "Sep-08-26") were read as 20xx`). Fractional quantities are still refused, now with what to do: a quantity with decimals
is a weight, a length or a volume, not a number of pieces; give a column with the pieces.

**Kind 5: what stands around the table.** Cases of my own (`orders: what stands around the table ...` in `lab/test/test_lab.js`); what happened before is the first line, now the second:

| Case | Before | Now |
|---|---|---|
| a title line, or three lines and a blank one, above a header whose names are known | read, "The header is on line N" | same |
| a header in words nobody knows under a title | the title line was taken as the header; the question named the title's cells | found by its shape (the first row about as wide as the rows below), then asked from the cells |
| a totals row (`Total`, `Grand total`, `Summe`, `合計`) | refused: `line 7: sku is empty` | left out: `Left out as not order lines: line 7 (a total: "Total")` |
| a totals row with no label | refused, or counted with the order above it | left out when its quantity is the sum of the rows above |
| subtotal rows, a note such as `Page 2 of 3` | refused with `sku is empty` and `quantity ""` | left out with the line numbers |
| the header again at the top of every page | only a repeat directly under the header was skipped; the others were errors per line | every repeat skipped, with its lines |
| blank lines inside the table | read (they are dropped without a word) | same |
| `1 000` or `1'000` as a quantity | refused | read as 1000 (a space or an apostrophe is only a thousands mark) |
| `1,000` in a comma file, `1.000` in a semicolon file | refused with the line | same: 1 or 1000 cannot be told, the sentence says so |

The question as data (`ask`, also in the refusal of the page): `[{ field: "order"|"sku"|"qty"|"time", label, candidates: [{ column, why, samples }], best, option }]`, 0 to 3 candidates, best first;
the shape is written once, in the header comment of `lab/lib/columns.js`. On the command line the sentence names columns with `--column "order=Nr"` (PowerShell 5.1 loses the quotes of a
JSON object) and nothing says `columns {...}` there; the page sets the `columns` object itself. `check_orders` prints only the question under its problems and its own `Next` line with the command to type, so the instruction stands once.

#### Third round: a file read wrong without a word (2026-12-27)

The second sealed exam (the code of `0104157`, 54 order files and 16 other files, by a second person) found **3 order files read wrong with nothing said** and 2 files that are not
orders accepted. Five cases were opened (Allegro, Easy Digital Downloads, Colorme Repeat, Handmerge, nmedia; the other 68 stay closed and I did not look for them). Four causes, each
fixed **by principle** and each with a test on headers of my own making (`columns: nothing is read wrong without a word ...` in `lab/test/test_lab.js`), not on the five headers:

| Cause (case) | The principle | What the reader does now |
|---|---|---|
| a planned date read as the order's (Colorme: `お届け予定日` beside `申込日時`) | a date of delivery, shipping, due, wish, plan, estimate, print, invoice or payment may be a *candidate*, never the reading while another column names the order or its date | the order's column wins in English, German, Spanish, Japanese words (tests); when **only** such a date is in the file it is read **with a sentence** (`No column names the date of the order. "Delivery Date" ... is the only date in the file and is used as the time orders come in ...`), and when two such dates are in it the time is **asked**; an invoice date is read when it is the best there is, with its own sentence |
| a date in the cells not understood, silently (nmedia: `20260907`) | read `YYYYMMDD`, `YYYYMMDDhhmm`, `YYYYMMDDhhmmss` when 90 % of the cells of a column **named as a date** are one (valid month and day, year 19xx or 20xx); a column of 8-digit *order numbers* is not touched | `"orderDate" holds dates written without separators (YYYYMMDD, like "20260907"); they are read as dates (2026-09-07).` A date column whose cells are plain numbers is read as minutes **and says so** (`holds plain numbers ... read as minutes after midnight, which is more than a day for some of them`) |
| the number of a line read as the product (Allegro: `LineItemId` beside `OfferId`) | a name that says line, row, position or an item-id of the line is no product by its name; a column that names an offer, a SKU or a product wins, else a question | `OfferId` is the product; with nothing else, `Is the product in "LineItemId" (L0, L1)?` |
| one row per order (EDD payment list, Handmerge one article per order row) | not refused: such a file is an order file for a shop of single-product orders | the reading says `Every order has one line, and the file has no quantity column, so each order is one product and one pair. If your orders hold several products, export the list with one row per product.` (5 rows or more, 95 % of the orders have one row, no quantity column). Also EDD: a column named `SKUs` (a plural acronym, which the camelCase split used to cut into `SK` and `Us`) wins over `Products (Verbose)` |

These sentences are **notes** (`notes` of `readColumns`, `readTable`, `readOrders`, the ask of the page's answer): they stand in the line "Your file was read as ..." which the visitor
checks, and in the warnings of the tools that print no reading line (not twice in one answer). Nothing that was a doubt and not worth a question is silent any more.

**Relatives, found by a script and not by the five cases.** For each field I wrote down headers that are *about* the field and are not it, put each beside a right column (it must not win)
and alone (it must not be read without a word). All of these were tried (`lab/test` has the tests; the list is in the order they were found):

| Field | Wrong column that could win | Result |
|---|---|---|
| order | `Order Row Number`, `Position No` (the number of a line) | candidate to ask about only (`line` words); beside `Order ID` it never wins |
| order | `Orders` or `Order Count` (small numbers that come back after others) | cells reject it as an order number (asked if it is the only one) |
| order | `Order Priority`, `Order Status`, `Order Type`, `Order Source` | attribute words (`priority` added); never read |
| product | `LineItemId`, `Position` | see cause 3 |
| product | `Serial Number`, `Batch`, `Lot`, `Image URL`, `Link` | attributes, never a product |
| product | `Products (Verbose)` / `Products (Raw)` beside `SKUs` | `SKUs` wins |
| product | `Product Name` **alone** | still read as the product (a name is a product to this engine); the reading line shows it. **Left** |
| quantity | `Quantity Available`, `Stock`, `Returned Qty`, `Cancelled`, `Damaged`, `Reserved`, `Pending` | a quantity of something else: scored below a quantity, asked when alone |
| quantity | `Quantity Shipped`, `Delivered`, `Min Qty`, `Max`, `Package Quantity`, `Qty per Pack` | added to those words; `Qty Ordered` beside `Qty Shipped` is read and the other is named as not used |
| quantity | `Total Quantity` (the order's total on every row) | said: when the quantity of each row equals the number of rows of its order in 90 % of at least 3 orders with several rows, the reading says it looks like the order's total repeated |
| quantity | two columns that hold the same values (`Qty Ordered`, `Pieces Ordered`) | one is read and the reading says the other holds the same values here |
| time | `Delivery`, `Ship`, `Payment`, `Due`, `Return`, `Expiry`, `Cancelled`, `Delivered` dates, `Updated At` | see cause 1 |
| time | a generic `Date` beside another date the reader does not know the meaning of (`Ship Date`) | the reading names the other dates and the `--column "time=..."` that would use one |
| time | `Pick Date` or another unknown *date* name alone | read, and the reading line shows it. **Left**: a name with the word date and no other date cannot be told from the order's date |

**Scores** (order lines; the files that are not orders were refused in every row of both halves):

| | Open half: right / helped / refused / wrong | Opened half: right / helped / refused / wrong | Other files refused |
|---|---|---|---|
| before this round (`6e0ed5c`) | 38 / 13 / 0 / 0 | 40 / 11 / 0 / 0 | 15 of 15, 7 of 7 |
| now | 38 / 13 / 0 / 0 | 41 / 10 / 0 / 0 | 15 of 15, 7 of 7 |

My own 49 header cases: right 48, asked well 1, refused badly 0, wrong 0 (one case changed on purpose: `Qty Ordered` beside `Qty Shipped` is now read, the other is named as not used).
`src/ask/examples` (three files) read as before. **Files of both halves whose reading changed** (19 of 109; the others read as before):
s014 and s015 (inFlow, the product is now `ProductName`, was `ProductSerials`); o023 (SAP `DELIVERYDATE`), o037 (`pickup_date`), s006 (`결제일시`, a payment date; it was helped and is now right), s020 (`DueDate`), s021 (`due_date`), s058 (Olist `shipping_limit_date`) now **read the only date as the time with a sentence**
(they had no time before); and 11 files read as before with one sentence more (o012, o021, o025, o031, s007, s017, s029, s032, s037, s039, s044: another date that is not used,
the date of an invoice, or the same values in two columns).

**Weak spots, said before they are found.** Both exam halves and the five opened cases were in view for all of this; the new words (`line`, `soft`, `second`, `notqty`) are
from my own reading of what such headers say and not from a published list, so the scores above are an upper bound for files from systems the exam has not shown.
Reading the only date of a delivery-type column **with a sentence** (six exam files now have a time that is not an order time) is a judgment: the sentence is in the reading line, but a
visitor who does not read it gets arrival times that are the delivery dates. `Total Quantity` is said, not fixed (it is read as the quantity when it is the only quantity
column). The audit list is mine (about 60 headers); it finds what I thought of.

### A whole month or year in, one day out (`lab/lib/orderDay.js`)

`splitDays(text, options)` reads the file once with the reader's own date test (`dateOrder`, `csv.when`), lists the days (orders, lines,
units each), picks one (`day` given, else `which`: `busiest`, `normal` = the median day by units, or `largest` = the busiest the
engine takes), and returns that day's whole orders as text for the engine, with the notes the answer should print. An order belongs
to the day of its last row. The size limits hold for the day chosen: **50,000 rows** (a row is one visit to a shelf; since the engine
counts a visit once and adds 0.9 s per further unit, the cost follows rows, not units: the Georgia Tech day of 17,709 rows and 635,948 units
ran one crew in 66 s) and at most 1,000 units in a row; a row above 1,000 does not stop the file, it only makes its day unusable.
Days are ranked (busiest, normal) by units but *fit* by rows, so "the busiest the engine takes" can be a day that is not the biggest in
units. A normal day is spoken of only from **five days**: with fewer, the middle one is not a normal day, so `people` answers the busiest
and says why; with five or more the first and the last day (often half days) are left out of the median.

Both whole UCI workbooks, no option (`node lab/test/acceptance_orders.js external-data/acceptance --days`, one process, Node 22 on
the 20-thread development PC):

| Whole file | Days | Units per day (min / median / max) | Days over 50,000 units | Day taken (`largest`) | Time |
|---|---|---|---|---|---|
| UCI Online Retail, 541,909 lines, 176 MB sheet | 305 | 2,048 / 16,349 / 93,979 | 2 | 2011-10-05, 46,338 units (the busiest, 2011-12-09, has 93,979); a normal day has 17 % of it | read 6.7 s, cut 2.7 s, peak 620 MB |
| UCI Online Retail II, 1,050,926 lines, two sheets of a year each (149 and 160 MB) | 604 | 2,048 / 16,261 / 126,182 | 14 | the same day; the busiest, 2010-09-27, has 126,182 units; a normal day has 13 % | read 15 s, cut 4.9 s, peak 960 MB |

Both sheets of Online Retail II are read one after the other, because the second has the same header; the note says which sheets
and asks to check they are not copies. The busiest day is often a wholesale day (2011-12-09: 44 orders of 1,625 lines carry 93,979
units, a few rows above 1,000 units each), so the units say how big a day is, and the rows say whether the engine takes it. Left out as returns: 10,624 rows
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
each would settle the open cells. The reader decodes UTF-8 and UTF-16, and otherwise tries CP949 (what Excel saves on a
Korean Windows computer), CP1252 and Shift JIS and keeps the one whose column names it knows (`lab/lib/spec.js`, `decode`).

## The table

Columns: whether the record holds order lines with SKU, where each SKU stands, a layout, and a pick log (worker, time, place
of each pick). "Found by": A, B or A+B (the two searches; for B the number in B's list), R3 (found in round 4), R4 (found in round 5).
"Kind": REAL-ORDERS, REAL-PICKLOG, REAL-LAYOUT, REAL-DERIVED, REAL-LAB, REAL-OTHER (real but not those), AGG (aggregates only),
NOT-PUBLIC (described in a paper, data not public), SYNTHETIC, UNCLEAR, and GROUP (one row that lists names looked at and set
aside, not a dataset). A row that repeats another says "DUPLICATE of" in "Use". "Checked": OPENED = files read here; API = record
metadata read here; PAGE = a search agent read the page and it was not re-checked. Licences are quoted as the record shows them.
"SYNTHETIC" or "real" is given with how it is known. The same table is `public-datasets.csv`, with one more column (`dup_of`).

| # | Dataset | Licence | Size, period | Orders / time | Locations | Layout | Pick log | Real or synthetic | Access | Found by | Kind | Checked | Use |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Footwear warehouse (the dataset behind this simulator) (`doi:10.17632/pf2w725pw3.1`) | CC BY 4.0 | Customer_Order.csv 122,370 lines in 32,634 orders, 2,517 SKUs (reference + size); 21 files, 34 MB; 2023-01-05 to 2023-10-19 (178 days); the simulator uses the first 54 working days, to 2023-03-28 | yes / waves at minute level | yes (rack layout from CAD) | yes | no | real; stock is synthetic | open | A+B B2 | REAL-ORDERS | OPENED (earlier; statistics re-run 2026-12-27) | USED TO BUILD THE MODEL |
| 2 | THOR people tracks (`zenodo.org/records/3382145`) | CC BY 4.0 | 2019 | no /  | no | no | no (tracks only) | real lab | open | A | REAL-LAB | OPENED (earlier) | USED FOR CALIBRATION |
| 3 | Task Interleaving (reach truck) (`zenodo.org/records/21469786`) | MIT | Jan, 30 daily rows | no /  | no | no | no | real | open | A | REAL-OTHER | OPENED (earlier) | USED FOR CALIBRATION |
| 4 | SmartWMS picking times (`github.com/samrabehic/wms-picking-time-prediction-dataset-results`) | none (read numbers only, never redistribute) | 15 MB, 68,187 picks; not stated | partial (hashed article, quantity) / no | hashed pick and previous location | no | partial (duration, walk and pick split, distance; no worker, no clock time) | real (operations) | open | A+B B3 | REAL-PICKLOG | OPENED (earlier) | USED FOR CALIBRATION |
| 5 | Georgia Tech / Bartholdi 'dataset 3' (wholesale distributor, piece picks) (`www2.isye.gatech.edu/~jjb/wh/book/supplement/projects/dataset3/index.html`) | none stated; asks to acknowledge 'This data courtesy of warehouse-science.com' outside ISyE 6335 | picks.csv.zip 29 MB (149 MB, 2,079,012 picks); SKUs.csv.zip 45 KB; 2017-01-03 to 2017-05-31, 129 days | yes (ORDER_ID, SKU, ACT_QTY, REQ_QTY) / clock time to the second, 'MM/DD/YYYY hh:mm:ss AM' | yes (FROM_LOC, 16,326 codes) | no coordinates in the files; the only figure on the page is a PROPOSED forward-pick layout (a mezzanine that does not exist yet), so locations cannot be decoded against it | YES: PICKER, DT_START, SKU, FROM_LOC, ORDER_ID | real ('adapted from a real warehouse ... as received from the client') | open, anonymous | A+B B1 | REAL-PICKLOG | OPENED | MODEL CHECK (unit times) / STRESS |
| 6 | DaRA (Fraunhofer IML / TU Dortmund lab) (`zenodo.org/records/10468175 (doi 10.5281/zenodo.10468175)`) | CC BY-NC 4.0 (Zenodo record) | 150.4 GB in 27 files; WMS__movement_data.csv 58.7 KB, BLE zip 160 MB, Documentation.pdf 51.9 MB; 2024-05-22 to 2024-05-24, 6 sessions | partial (3 orders in Documentation.pdf) / clock time, 'dd.mm.yy hh:mm:ss' | yes (R1.1.6.A style codes) | documented as 8 rack complexes, 5 aisles (Documentation.pdf, not read) | YES: 540 picks, 18 subjects, subject + time + location + item + quantity; BLE tracks of 3 carts | real, but a staged lab replica (18 subjects), not production | open | A+B B4 | REAL-PICKLOG | OPENED (csv, Overview, Scheme_Files); Documentation.pdf downloaded, not read | USED FOR CALIBRATION (the WMS csv: 270 picks, inter-pick p90/p50 = 2.71, docs/sim/calibration.md section 1) |
| 7 | CorVS (Nagoya Univ., ceiling cameras + phones) (`zenodo.org/records/17745683`) | CC BY-NC 4.0 | 2.6 GB; trajectory.zip 3 MB; 2024-10-03, one hour | no /  | no | no (image pixels, 0.01 m/px, video shows the floor) | no pick log; WORKER TRACKS: 463 tracks at 2.5 Hz, 28 workers with phone sensors | real warehouse | open | A | REAL-LAB | OPENED (README, trajectory csv) | MODEL CHECK (walking only) |
| 8 | Warehouse Item Picking Optimization (Rybickova) (`zenodo.org/records/14211836 (doi 10.5281/zenodo.14211836)`) | NONE STATED (metadata: open access only) | 28.2 MB orders.csv, 721,905 lines; 3 smaller files; orders 2023-10-26 to 2024-01-24 (91 days); orders 2023-10-26 to 2024-01-24 (91 days); collected 2024-02 | yes (Order_Num, Product_ID); 131,766 orders / date only / date only | yes (Address = aisle + position; 1,426 addresses) | schematic map (warehouse_map.ods) | no | NOT SHOWN TO BE REAL. The record names no origin. Search B called it real from the description alone. Flat in every way we measured: lines per order uniform 1 to 10; every weekday, Sunday too, has 103,000 lines; 1,386 to 1,500 orders a day; top 10 SKUs 2.7% of lines, top 20% of SKUs 36% (real files give 60 to 80%). Treat as generated until the author says otherwise. | open | A+B B5 | UNCLEAR | OPENED | STRESS (largest order stream with a location per line; probably generated); NOT shippable |
| 9 | UCI Online Retail II (`archive.ics.uci.edu/dataset/502/online+retail+ii (doi 10.24432/C5CG6D)`) | CC BY 4.0 (UCI page: 'licensed under a Creative Commons Attribution 4.0 International (CC BY 4.0) license') | 45.6 MB zip with one xlsx; 1,067,371 lines; 2009-12-01 to 2011-12-09 | yes (Invoice, StockCode, Quantity) / clock time to the minute | no | no | no | real (UK online retailer, gift-ware, many wholesale buyers) | open, anonymous | A+B B44 | REAL-ORDERS | OPENED (first sheet) | PAGE EXAMPLE candidate (see limits) / STRESS |
| 10 | UCI Online Retail (`archive.ics.uci.edu/dataset/352/online+retail (doi 10.24432/C5BW33)`) | CC BY 4.0 (same sentence on the UCI page) | 23.7 MB zip with one xlsx; 541,909 lines; 2010-12-01 to 2011-12-09 | yes (InvoiceNo, StockCode, Quantity) / clock time to the minute | no | no | no | real | open, anonymous | A+B B43 | REAL-ORDERS | OPENED | STRESS |
| 11 | Pet Company X: Shopify order records (UP Los Banos practicum) (`zenodo.org/records/24670807`) | CC BY 4.0 | 327 KB xlsx, 1,560 lines; 2026-01-01 to 2026-06-30 | yes (order id, Lineitem sku, Lineitem quantity) / clock time ('Created at') | no | no | no | real Shopify export, edited by the authors (Name renamed 'Order ID', Email removed) | open | A+B B46 | REAL-ORDERS | OPENED | PAGE EXAMPLE (a Shopify export, small) / header evidence |
| 12 | Pet Company X: warehouse invoice records (`zenodo.org/records/24670847`) | CC BY 4.0 | 947 KB xlsx; 2026-01 to 2026-06 | no (charges) /  | no | no | no | real | open | A | REAL-OTHER | API | nothing for the simulator |
| 13 | E-Commerce Dataset (Roy and Bansal, South Asian retailer) (`doi:10.17632/ggbkd8ck3x.1`) | CC BY 4.0 (Mendeley API) | 5.15 MB xlsx; 100,000 records; 2020 (period not stated) | yes (order_id, prod_sku, prod_qty) / order_date and shipped_at 'time and date' (unconfirmed) | no | no | no | real per description (not verifiable) | file download is blocked for scripts (Cloudflare challenge); needs a browser | A | REAL-ORDERS | API (metadata only) | STRESS (single-line orders dominate) if a browser download is allowed |
| 14 | VillanovaAI Temporal Logistics Inventory Movements (Hugging Face) (`huggingface.co/datasets/VillanovaAI/Temporal_Logistics_Inventory_Movements`) | cc-by-4.0 (tag) | 358.5 MB csv; not shown | partial (document number and line) / clock time (card: date + HH:MM:SS) | yes (plant, area, aisle, position, cell) | no | UNCONFIRMED but shaped like one: operator + terminal + clock time + location per movement | unconfirmed (field names look like an Italian warehouse system) | GATED, manual approval, login needed | A | REAL-PICKLOG | API (card seen by an agent; the file is gated) | MODEL CHECK, if approved |
| 15 | Committing to Customer Orders in Online Retail (DataverseNL replication data) (`doi:10.34894/QLMBMK`) | CC BY-NC 4.0 (API) | Orders.csv 15.5 MB, FCs.csv 1.3 MB; not stated | yes (masked orders) / unconfirmed | no | no | no | real, masked (description) | open | A | REAL-ORDERS | API (file list) | STRESS |
| 16 | KIT Benchmark Instances for Manual Warehouse Order Picking (`doi:10.35097/mwsv59v8sk9sqaan`) | CC BY 4.0 | 2.0 GB tar; published 2026-04-29 | yes (order stream per shift, JSON) / unconfirmed (due dates, arrivals) | yes | yes (graph with parallel aisles, cross aisles) | no | SYNTHETIC ('Die Parameter sind synthetisch') | open | A+B B14 | SYNTHETIC | PAGE | STRESS (layouts, many shifts) |
| 17 | Artificial generated order picking data (Univ. Hamburg) (`doi:10.25592/uhhfdm.1645`) | CC BY 4.0 | 1.7 MB, 8 files; 2020 | yes / a placement timestamp (granularity not shown) | no (aisle capacities only) | no | no | SYNTHETIC ('artificial') | open | A+B B23 | SYNTHETIC | PAGE | nothing |
| 18 | Valle / Arbex order picking instances (UFMG) (`homepages.dcc.ufmg.br/~arbex/orderpicking.html`) | none stated | orders.tar.gz, largeInstances.tar.gz, layouts; n/a | yes (no times) / no | yes (1,560 SKUs) | yes (8 or 16 aisles) | no | layouts SYNTHETIC (Perl generator); orders FoodMart-derived | open | A+B B15 | SYNTHETIC | PAGE | STRESS (layout) |
| 19 | Henn and Waescher batching instances (OVGU, OPTSICOM URJC) (`grafo.etsii.urjc.es/optsicom/obp.html`) | none stated | 144 and 400 instances; n/a | yes / no | yes | yes | no | SYNTHETIC (inferred) | open | A+B B18 | SYNTHETIC | PAGE | STRESS |
| 20 | Zalando batching-benchmarks (`github.com/zalandoresearch/batching-benchmarks`) | MIT | instances.zip 87 MB; n/a | yes / unconfirmed | yes | yes | no | generator shipped; real or generated unconfirmed | open | A+B B16 | SYNTHETIC | PAGE | STRESS |
| 21 | Warehouse layout, Cross Aisle Location Problem (Redmer) (`doi:10.17632/dkhhpp37nj.1`) | CC BY 4.0 | one xlsx, 50 KB; 2022 | no (retrieval probabilities) / no | yes (about 13,750 locations, 17 aisles, 2,100 SKUs) | yes (map) | no | real per description (a logistics company) | open | A+B B32 | REAL-LAYOUT | PAGE | STRESS (a real layout) |
| 22 | Soto-Pinedo DataSet (UPC Peru) (`doi:10.17632/z52n5dnbxk.1`) | CC BY 4.0 | 6 xlsx, 10.6 MB (DATA PICKING.xlsx 38 KB); 2025 | unconfirmed / unconfirmed | unconfirmed | unconfirmed | unconfirmed | 'historical operating data' of a distribution centre; simulated 300 days | open | A | SYNTHETIC | PAGE (file names via API listing by an agent) | CHECK BY HAND |
| 23 | Dos Pinos (warehouse-science.com) (`warehouse-science.com/wh/projects/DosPinos/main.html`) | 'copyrighted and proprietary ... for the purposes of this course only' | picks.xls; 29 Nov to 04 Dec (year not stated) | yes (ORDERKEY, SKU, QTY) / date only | yes (LOC) | yes (dwg, pdf) | no | real (a company) | open links, course use only | A | REAL-ORDERS | PAGE | NOT USABLE (licence) |
| 24 | S. P. Richards (warehouse-science.com) (`warehouse-science.com/wh/projects/spr/main.html`) | same course-only sentence | sales history 21.8 MB, item master, bin locations, 2 AutoCAD files; not stated | yes / unconfirmed | yes (bins) | yes (CAD) | no | real (pick tickets of a DC) | open links, course use only | A | REAL-ORDERS | PAGE | NOT USABLE (licence) |
| 25 | Swiggy Warehouse Level Picklist Optimization (Kaggle, a third-party upload) (`doi:10.34740/kaggle/dsv/14267669`) | Apache 2.0 (from a search summary of the Kaggle page) | 275 MB; not shown | yes (orderid, sku, orderqty) / date (dt) at most | zone + binrank only | no | no (picklists) | anonymised hackathon data (real) | Kaggle login for download; page would not render | A+B N4 | REAL-ORDERS | PAGE (agent) | STRESS, if a login is accepted |
| 26 | picking-route sample (Samir Saci) (`github.com/samirsaci/picking-route (static/in/df_lines.csv)`) | MIT (LICENSE file of the repo, Copyright 2021 Samir Saci; it does not say the sample is covered separately) | 378 KB; 5,000 lines, 3,584 orders, 1,050 SKUs; 2018-12-01 to 2018-12-16 (16 days; dates written mm/dd/yyyy) | yes (OrderNumber, SKU, PCS) / date only | yes (Location, Alley, Cell, Coord in metres) | implied by Coord | no | unconfirmed (tutorial sample, origin not stated) | open | A+B B10 | UNCLEAR | OPENED (read and profiled here, 2026-12-27) | PAGE EXAMPLE if real (a MIT file with locations) |
| 27 | Olist Brazilian E-Commerce (`kaggle.com/datasets/olistbr/brazilian-ecommerce`) | CC BY-NC-SA 4.0 (secondary page) | about 135 MB; 2016-2018 | yes (order items; product ids) / purchase timestamps (unconfirmed) | no | no | no | real, anonymised marketplace | Kaggle login | A+B N2 | REAL-ORDERS | PAGE (agent) | STRESS, if a login is accepted |
| 28 | Instacart Market Basket Analysis (Kaggle upload) (`kaggle.com/datasets/psparks/instacart-market-basket-analysis`) | CC0 (upload page) | 713 MB; n/a | yes (basket items) / hour of day only (unconfirmed) | no | no | no | real is unconfirmed; the upload page gives no provenance | Kaggle login | A+B N3 | REAL-ORDERS | PAGE (agent) | nothing |
| 29 | JD.com MSOM 2020 Data Driven Research Challenge (`doi:10.1287/msom.2020.0900; huggingface.co/datasets/a6687543/MSOM_Data_Driven_Challenge_2020`) | mirror says odbl and 'All CopyRights are reserved by JD.com'; original members only | 1.03 GB; March 2018 | yes (31,868 SKUs) / unconfirmed | no | no | no (no picking or packing times) | real | mirror open; original MSOM members | A+B N14 | REAL-ORDERS | PAGE (agent) | STRESS (orders only), licence conflict |
| 30 | MSOM 2018 Cainiao challenge data (`tianchi.aliyun.com (via INFORMS MSOM)`) | not stated | unknown; unknown | unconfirmed /  | unconfirmed |  | no | real | MSOM membership + invitation code + Tianchi account | A+B N13 | REAL-ORDERS | PAGE (agent) | NOT REACHABLE |
| 31 | Steel Logistics OCEL (Zenodo 24495159) (`zenodo.org/records/24495159`) | CC BY 4.0 | 76 MB sqlite; 2026 | no / event timestamps | storage areas | no | crane/vehicle/conveyor event log, not picking | real, reconstructed from a company database | open | A | REAL-OTHER | PAGE (agent) | nothing |
| 32 | Dynamic storage assignment (Zenodo 18229759) (`zenodo.org/records/18229759`) | CC BY 4.0 | 1.1 MB accdb; 130 days | no /  | lanes | no | storage and retrieval transactions (AS/RS) | real industrial case (food and beverage) | open | A | REAL-OTHER | PAGE (agent) | nothing |
| 33 | AIST PDR Challenge 2017 / xDR Challenge 2018 (Japan) (`unit.aist.go.jp/rihsa/pdr-warehouse2017/; unit.aist.go.jp/rihsa/xDR-Challenge-2018/`) | none stated | unknown; 2017: 8 workers, 3 h each; 2018: one week, 34 employees | no (shelf ids, not SKUs) / Unix time | shelf number + x,y,z | yes (map, shelf csv, BLE beacons) | YES: worker, time picked, shelf, picks | real working warehouse | email AIST for an access pass; a registration for test data | A | REAL-PICKLOG | PAGE (agent) | MODEL CHECK, if access is granted |
| 34 | Frameworx / Daiwa logistics open-data contest 2016, 2017 (`daiwa-open-challenge.jp/2016/2016-j.html; contest.frameworxopendata.jp`) | contest agreement: no commercial use, no redistribution | unknown; 2016-02-17 (one afternoon); 2017 | 2016: no; 2017: unconfirmed / clock time | shelf number + xy | warehouse_map | 2016: worker position log and work log (HANDY_PICK ...), about 720 picks (blog) | real (TRUSCO warehouse, 2016) | registration with approval; data probably withdrawn | A | REAL-PICKLOG | PAGE (agent) | NOT REACHABLE |
| 35 | ECGLS WMS extracts on the Industrial Data Portal (idx.or.kr): picking, shipping, location hit rate, stock (`idx.or.kr/portal/data/search/02540501-e9f1-5ffb-b52e-466072f9ac55 (and siblings)`) | KOGL type 1 on sibling pages; picking page blank | csv; no preview; 2021-22 | unconfirmed / date only on the sibling pages | unconfirmed | no | UNCONFIRMED (title 'picking BASEFACT') | real (3PL) probably | paid, purchase link did not resolve | A | REAL-PICKLOG | PAGE (agent) | ASK THE PORTAL |
| 36 | DACON smart warehouse shipping delay (`dacon.io/competitions/official/236696/data`) | not stated; registration required | 250,000 x 94; 2026 | no (aggregates) / 15-minute slots | no | categorical metadata | no | SYNTHETIC (simulation snapshots) | login | A+B N17 | SYNTHETIC | PAGE (agent) | nothing |
| 37 | CJ Logistics Future Tech Challenge 2025, task 2 (order picking) (`teschallenge.cjlogistics.com`) | no public data page | unknown; 2025-06-23 to 07-21 | probably /  | probably |  |  | real, not public | not public | A | NOT-PUBLIC | PAGE (agent) | NOT REACHABLE |
| 38 | Fraunhofer IIS Warehouse Dataset (`fraunhofer.de (camera positioning)`) | non-commercial research only | unknown; unknown | no /  | no | yes | no | real | open | A | UNCLEAR | PAGE (agent) | nothing |
| 39 | Chinese data-asset registry notices: order picking efficiency data set; storage picking route optimisation data set (`selectdataset.com listing`) | none | claims 32 million records; 2025 | claims yes / claims | claims shelf coordinates |  | claims picker start/end and path | unconfirmed | registry notice only; no download seen | A | UNCLEAR | PAGE (agent) | NOT REACHABLE |
| 40 | SLAPRP instances (Silva 2020, Guo 2021) (`zenodo.org/records/7866860`) | CC BY 4.0 | 81 KB zip + results xlsx; 2023 | yes (instance form) /  | yes | yes | no | SYNTHETIC or generated (origin not stated) | open | A | SYNTHETIC | PAGE | DUPLICATE of z-23170442; STRESS (small) |
| 41 | SLAPRP instances, newer record (`zenodo.org/records/23170442`) | CC BY 4.0 | 81 KB zip + 193 KB xlsx | yes (instance form) /  | yes | yes | no | SYNTHETIC or generated | open | A+B B20 | SYNTHETIC | PAGE | STRESS (small) |
| 42 | S_OPP_MP_OSG synthetic datasets (`zenodo.org/records/17989936`) | CC BY 4.0 | 96 KB | yes /  | yes | yes | no | SYNTHETIC (stated) | open | A+B B31 | SYNTHETIC | PAGE | nothing |
| 43 | Order picking solver results and code (Bock, Boysen et al.) (`zenodo.org/records/14186115`) | CC BY 4.0 | Results.csv 3.7 MB + code 0.5 MB | yes (Example.OPP layout file) /  | yes | yes | no | results of a solver, not logs | open | A+B B24 | UNCLEAR | PAGE | nothing |
| 44 | MAPD warehouse benchmark (layouts in LIF + order files) (`zenodo.org/records/20159708`) | CC BY 4.0 | 2.4 MB | yes /  | yes | yes | no | SYNTHETIC ('generated using the Lay2Graph-MAPD framework') | open | A | SYNTHETIC | PAGE | STRESS (small) |
| 45 | JOBASRPRDTW instances (`zenodo.org/records/21905886`) | CC BY 4.0 | 143 MB, 120 instance fixtures | yes /  | yes | yes | no | SYNTHETIC or generated | open | A+B B25 | SYNTHETIC | PAGE | nothing |
| 46 | JOBASRPRDTW (code MIT, data CC BY 4.0) (`zenodo.org/records/21878492`) | MIT (code); CC BY 4.0 (data) |  | yes /  | yes | yes | no | SYNTHETIC or generated | open | A | SYNTHETIC | PAGE | DUPLICATE of z-21905886; nothing |
| 47 | GNN picking data (`zenodo.org/records/24548377`) | CC BY 4.0 | 1.4 MB | yes /  | yes | yes | no | SYNTHETIC or generated (unconfirmed) | open | A+B Bx3 | SYNTHETIC | PAGE | nothing |
| 48 | Mobile-rack picker routing, 360 instances (`zenodo.org/records/2672882`) | CC BY 4.0 | 377 KB | yes /  | yes | yes | no | SYNTHETIC or generated (unconfirmed) | open | A+B B29 | SYNTHETIC | PAGE | STRESS (small) |
| 49 | U-shaped layout and item assignment instances (USLPP) (`zenodo.org/records/3364271`) | CC BY 4.0 | 5 MB | yes /  | yes | yes | no | SYNTHETIC or generated (unconfirmed) | open | A+B B30b | SYNTHETIC | PAGE | nothing |
| 50 | PRP-UW picker routing instances (`zenodo.org/records/4671869`) | CC BY 4.0 |  | yes /  | yes | yes | no | SYNTHETIC or generated (unconfirmed) | open | A | SYNTHETIC | PAGE | DUPLICATE of z-4671870; nothing |
| 51 | U-shaped warehouse picker routing instances (`zenodo.org/records/4671870`) | CC BY 4.0 | 59 KB | yes /  | yes | yes | no | SYNTHETIC or generated (unconfirmed) | open | A+B B30a | SYNTHETIC | PAGE | nothing |
| 52 | 760 randomly generated picking instances (`zenodo.org/records/4667674`) | CC BY 4.0 | 2.7 MB | yes /  | yes | yes | no | SYNTHETIC (randomly generated) | open | A+B B41 | SYNTHETIC | PAGE | nothing |
| 53 | Single Picker Routing instances (`zenodo.org/records/15168521`) | CC BY 4.0 (Zenodo API) | 3.26 GB and 6.08 GB (no description) | unconfirmed /  | unconfirmed | unconfirmed | no | SYNTHETIC or generated (inferred) | open | A+B B22 | SYNTHETIC | PAGE | nothing |
| 54 | RMFS order files and order_locations.xlsx (`zenodo.org/records/19145258`) | CC BY 4.0 (Zenodo API) |  | yes /  | yes | unconfirmed | no | SYNTHETIC or generated (unconfirmed) | open | A+B B42 | SYNTHETIC | PAGE | nothing |
| 55 | MAPF warehouse maps (`zenodo.org/records/24438183`) | unknown |  | no /  | no | yes (maps only) | no | unconfirmed | open | A | UNCLEAR | PAGE | nothing |
| 56 | Order picking code and instances (`zenodo.org/records/8273635`) | CC BY 4.0 (Zenodo API) | 473 MB (instances.zip 76.7 MB, results 277.7 + 51.2 + 90.0 MB) | unconfirmed /  | unconfirmed | unconfirmed | no | SYNTHETIC (the record ships the instance generator instance_gen.cc) | open | A+B B37 | SYNTHETIC | API (file list read here); search B listed it as 8273636, the same record family | nothing |
| 57 | E-grocery order parameters (Univ. of Vigo) (`zenodo.org/records/4677294`) | CC BY 4.0 | 4.7 KB | parameters only /  | no | no | no | real ('collected from the database of the company'), not orders | open | A+B B50 | REAL-OTHER | PAGE | nothing |
| 58 | Warehouse Daily Volume (`zenodo.org/records/7876512`) | CC BY 4.0 | 171 KB | unconfirmed /  | no | no | no | unconfirmed | open | A | UNCLEAR | PAGE | nothing |
| 59 | Case picking, anonymised (`zenodo.org/records/24936208`) | CC BY 4.0 (Zenodo API) | 349 MB zip (description empty) | unconfirmed /  | unconfirmed | unconfirmed | no | results and validation records of a pallet-construction paper on the 21 industrial orders of the Neroni et al. benchmark, not the orders | open | A+B Bx5 | UNCLEAR | PAGE | nothing |
| 60 | Dual-event picking dataset (`zenodo.org/records/17846172`) | unknown | 344 MB npz (no description) | unconfirmed /  | no | no | no | unconfirmed; probably not a warehouse | open | A | UNCLEAR | PAGE | nothing |
| 61 | Taobao data set (`zenodo.org/records/14198398`) | CC BY 4.0 | 8.7 GB (no description) | unconfirmed /  | no | no | no | unconfirmed | open | A | UNCLEAR | PAGE | nothing |
| 62 | ARHyMST anonymised retail transactions (`zenodo.org/records/20788609`) | CC BY 4.0 | 71 MB zip | product groups only (46 groups) /  | no | no | no | real? 14.9 M product records aggregated | open | A | UNCLEAR | PAGE | nothing |
| 63 | AR versus paper order fulfilment user study (`zenodo.org/records/18456075`) | CC BY-NC-ND 4.0 | 43 KB | no /  | no | no | no | real study: task completion times | open | A | REAL-LAB | PAGE | nothing |
| 64 | WarehouseGame telemetry (`zenodo.org/records/21341304`) | CC BY 4.0 | 17 to 41 KB | no /  | no | no | no | real: 67 players of a picking game | open | A+B B9 | REAL-LAB | PAGE | nothing |
| 65 | Picker-Assistant Robot dataset (`zenodo.org/records/24678452`) | CC BY 4.0 | about 3 GB | no /  | no | no | ground-truth tracks of order pickers in three SIMULATED warehouses (Gazebo) | SYNTHETIC (simulated) | open | A | SYNTHETIC | PAGE | nothing |
| 66 | Teleoperated order-picking ROSBAG (Soongsil Univ.) (`zenodo.org/records/14625181`) | CC BY 4.0 | 857 MB; 2025-01 | no /  | no | no | robot-arm logs | real lab | open | A | UNCLEAR | PAGE | nothing |
| 67 | DEDICAT 6G smart warehousing robots (`zenodo.org/records/10793054`) | CC BY 4.0 | 886 KB | no /  | no | 3 x 2 m test area | robot position and KPIs | real test | open | A | UNCLEAR | PAGE | nothing |
| 68 | LARa (human activity recognition, picking mock-up) (`zenodo.org/records/3862782`) | CC BY-NC 4.0 | 31 GB | no /  | no | no | motion capture, IMU, video; no picks | real people in a lab | open | A+B B6 | REAL-LAB | PAGE | nothing |
| 69 | CAARL (mocap with carts and racks) (`zenodo.org/records/5680951`) | CC BY-NC 4.0 | 11 GB | no /  | no | rack and cart positions | motion capture of 2 subjects, 140 min | real lab | open | A+B B7 | REAL-LAB | PAGE | nothing |
| 70 | OpenPack (packing, Osaka Univ.) (`zenodo.org/records/11059235`) | CC BY-NC-SA 4.0 | 8.7 GB | no /  | no | no | packing only (scan timestamps) | real people in a lab | open | A+B B8 | REAL-LAB | PAGE | nothing |
| 71 | MotionMiners missplacement (`zenodo.org/records/8272091`) | CC BY 4.0 | 431 MB | no /  | no | no | body-worn IMU, 7 subjects | real people in a lab | open | A | REAL-LAB | PAGE | nothing |
| 72 | Safelog human localization, Fraunhofer IML (`zenodo.org/records/4456051`) | CC BY 4.0 | 22 to 48 GB | no /  | no | marker coordinates | camera recordings of people | real | open | A | REAL-LAB | PAGE | nothing |
| 73 | Safelog human localization, Swisslog (`zenodo.org/records/4456723`) | CC BY 4.0 | 22 to 48 GB | no /  | no | racks_coordinates.txt | camera recordings of people | real | open | A | REAL-LAB | PAGE | nothing |
| 74 | Safelog human localization, Zagreb (`zenodo.org/records/4456062`) | CC BY 4.0 | 22 to 48 GB | no /  | no | no | camera recordings | real; the site may not be a warehouse (README images named 'library') | open | A | REAL-LAB | PAGE | nothing |
| 75 | Safelog UWB propagation simulation (`zenodo.org/records/4382347`) | unknown |  | no /  | no | no | no | SYNTHETIC or generated | open | A | SYNTHETIC | PAGE | nothing |
| 76 | Forklift indoor positioning (`zenodo.org/records/1331988`) | CC BY-NC-SA 4.0 | 6.2 GB | no /  | no | no | forklift positions | real | open | A | REAL-LAB | PAGE | nothing |
| 77 | Steel Logistics OCEL (crane, vehicle, conveyor events) (`zenodo.org/records/24495159`) | CC BY 4.0 | sqlite 76 MB, json 40 MB, xml 42 MB; 2026 | no /  | storage areas | no | 863,948 events in a steel plant, not picking | real, reconstructed from a company database | open | A | REAL-OTHER | PAGE | DUPLICATE of steel-ocel; nothing |
| 78 | Dynamic storage assignment, deep-lane shuttle AS/RS (`zenodo.org/records/18229759`) | CC BY 4.0 | 1.1 MB accdb; 130 days | no /  | lanes | no | storage and retrieval transactions (AS/RS) | real industrial case, food and beverage | open | A | REAL-OTHER | PAGE | DUPLICATE of dyn-storage; nothing |
| 79 | Joint order batching and picker routing instances (`doi:10.17632/gvbb396xvm`) | CC BY 4.0 | 79.5 MB in 146 files (search B's 508 KB is only the xlsx) | yes (baskets from two years of a supermarket chain's anonymised purchases, via Briant 2020 and Valle 2017) /  | yes | yes | no | REAL-DERIVED baskets; sturdiness added at random | open | A+B B33 | REAL-DERIVED | PAGE | STRESS (real baskets, a layout) |
| 80 | Simulation outputs, 621 M simulated orders (Ho and Tikno) (`doi:10.17632/49r2pmymrm`) | CC BY 4.0 | 291 MB | yes (simulated) /  | no | no | no | SYNTHETIC (simulation output) | open | A+B B34 | SYNTHETIC | PAGE | nothing |
| 81 | O2O grocery order set, 60 days x 4,000 orders, 1,200 items (Zhang) (`doi:10.17632/jnw2mr2vyw`) | CC BY 4.0 | 13.7 MB | yes / arrival 0 to 750 (unit unstated) | no | no | no | SYNTHETIC or assumed volumes (stated for kgpyz4cmjg and dx7sds7ms8) | open | A | SYNTHETIC | PAGE | nothing |
| 82 | O2O grocery order set (Zhang) (`doi:10.17632/hvkcs9v8r3`) | CC BY 4.0 | 140 MB | yes / arrival 0 to 750 (unit unstated) | no | no | no | SYNTHETIC or assumed volumes (stated for kgpyz4cmjg and dx7sds7ms8) | open | A | SYNTHETIC | PAGE | nothing |
| 83 | O2O grocery 30 days x 4,000 orders, 800 SKUs, storage-assignment .mat (Zhang) (`doi:10.17632/kgpyz4cmjg`) | CC BY 4.0 | 20 MB | yes / arrival 0 to 750 (unit unstated) | no | no | no | SYNTHETIC or assumed volumes (stated for kgpyz4cmjg and dx7sds7ms8) | open | A+B B49b | SYNTHETIC | PAGE | nothing |
| 84 | O2O grocery 28 days (Zhang) (`doi:10.17632/xvt2rctftm`) | CC BY 4.0 | 3.1 MB | yes / arrival 0 to 750 (unit unstated) | no | no | no | SYNTHETIC or assumed volumes (stated for kgpyz4cmjg and dx7sds7ms8) | open | A+B B49a | SYNTHETIC | PAGE | nothing |
| 85 | O2O grocery order set (Zhang) (`doi:10.17632/dx7sds7ms8`) | CC BY 4.0 | 1.9 MB | yes / arrival 0 to 750 (unit unstated) | no | no | no | SYNTHETIC or assumed volumes (stated for kgpyz4cmjg and dx7sds7ms8) | open | A | SYNTHETIC | PAGE | nothing |
| 86 | RMFS order sets, 1,000 to 1,000,000 orders, 500 SKUs (`doi:10.17632/9gs7krk86r`) | CC BY 4.0 | 33 MB | yes /  | yes (some) | yes (some) | no | SYNTHETIC (generated) | open | A+B B48a | SYNTHETIC | PAGE | nothing |
| 87 | RMFS order sets (`doi:10.17632/d5pb6tnrg5`) | CC BY 4.0 | 33 MB | yes /  | yes (some) | yes (some) | no | SYNTHETIC (generated) | open | A+B B48b | SYNTHETIC | PAGE | nothing |
| 88 | RMFS order sets ('generated randomly') (`doi:10.17632/tfh8rcwk2w`) | CC BY 4.0 |  | yes /  | yes (some) | yes (some) | no | SYNTHETIC (generated) | open | A | SYNTHETIC | PAGE | nothing |
| 89 | RMFS layouts, pod inventory, order sequences (Lu) (`doi:10.17632/tp6jnzwgzm`) | CC BY 4.0 |  | yes /  | yes (some) | yes (some) | no | SYNTHETIC (generated) | open | A+B B39 | SYNTHETIC | PAGE | nothing |
| 90 | Order picking and rack scheduling for RMFS (Zhang) (`doi:10.17632/nk862bmjpx`) | CC BY 4.0 |  | yes /  | yes (some) | yes (some) | no | SYNTHETIC (generated) | open | A | SYNTHETIC | PAGE | nothing |
| 91 | RMFS data set (`doi:10.17632/dyjchjbrh7`) | CC BY 4.0 |  | yes /  | yes (some) | yes (some) | no | SYNTHETIC (generated) | open | A | SYNTHETIC | PAGE | nothing |
| 92 | RMFS data set (embargoed) (`doi:10.17632/hh3gngd7d5`) | CC BY 4.0 |  | unconfirmed /  | no | no | no | unknown | embargoed to 2027-04-14 | A | UNCLEAR | PAGE | nothing |
| 93 | Simulation outputs (Vieira, UFSCar) (`doi:10.17632/pzjk3hz3yv.1`) | CC BY 4.0 |  | no /  | no | no | no | SYNTHETIC or generated | open | A | SYNTHETIC | PAGE | nothing |
| 94 | Store demand for a chilled cross-docking DC (`doi:10.17632/7c8s2vxtnj`) | CC BY 4.0 | 11 KB | per-SKU min, mode, max /  | no | no | no | real? | open | A | UNCLEAR | PAGE | nothing |
| 95 | Spanish metalworking warehouse database (`doi:10.17632/mk8nkgdttb`) | CC BY 4.0 | 565 KB | unconfirmed /  | no | no | no | unconfirmed | open | A | UNCLEAR | PAGE | nothing |
| 96 | Peru auto-parts importer inventory 2025 (`doi:10.17632/rjvxwkfydr`) | CC BY 4.0 |  | no /  | no | no | no | real? inventory only | open | A | UNCLEAR | PAGE | nothing |
| 97 | Indonesian grocery catalogue (`doi:10.17632/gn6bc65zxs`) | CC BY-NC 4.0 |  | no /  | no | no | no | catalogue | open | A | UNCLEAR | PAGE | nothing |
| 98 | Mendeley z3xfgnnfmk (file list empty on the page; API shows 3 files, an xlsx of 13 KB) (`doi:10.17632/z3xfgnnfmk`) | CC BY 4.0 (Mendeley API) | 13 KB xlsx | unconfirmed /  | no | no | no | unconfirmed | open | A+B B51 | UNCLEAR | PAGE | nothing |
| 99 | Harvard Dataverse 66KISW: RMFS/instance data (`doi:10.7910/DVN/66KISW`) | CC0 1.0 (DataCite rights) | small | unconfirmed /  | no | no | no | SYNTHETIC or generated (unconfirmed) | Harvard page blocked for scripts | A | SYNTHETIC | PAGE | nothing |
| 100 | Harvard Dataverse BWZNT4: instance data (`doi:10.7910/DVN/BWZNT4`) | CC0 1.0 (DataCite rights) | small | unconfirmed /  | no | no | no | SYNTHETIC or generated (unconfirmed) | Harvard page blocked for scripts | A+B N8 | SYNTHETIC | PAGE | nothing |
| 101 | Harvard Dataverse OLTE79: instance data (`doi:10.7910/DVN/OLTE79`) | CC0 1.0 (DataCite rights) | small | unconfirmed /  | no | no | no | SYNTHETIC or generated (unconfirmed) | Harvard page blocked for scripts | A | SYNTHETIC | PAGE | nothing |
| 102 | Harvard Dataverse UF9NG9: instance data (`doi:10.7910/DVN/UF9NG9`) | CC0 1.0 (DataCite rights) | small | unconfirmed /  | no | no | no | SYNTHETIC or generated (unconfirmed) | Harvard page blocked for scripts | A | SYNTHETIC | PAGE | nothing |
| 103 | Harvard Dataverse R0MO76: replication data, about 0.8 MB (`doi:10.7910/DVN/R0MO76`) | CC0 1.0 (DataCite rights) | small | unconfirmed /  | no | no | no | SYNTHETIC or generated (unconfirmed) | Harvard page blocked for scripts | A | SYNTHETIC | PAGE | nothing |
| 104 | Harvard Dataverse 4VDYFD (sibling of ZKAGAK) (`doi:10.7910/DVN/4VDYFD`) | CC0 1.0 | 11 KB, 23 MB, 215 KB, 4 KB files | unconfirmed /  | no | no | no | unconfirmed | Harvard page blocked for scripts | A+B N9 | UNCLEAR | PAGE | nothing |
| 105 | Harvard Dataverse: data about products location and orders (Flex. Serv. Manuf. J. 2021) (`doi:10.7910/DVN/ZKAGAK`) | rights empty | unknown | unconfirmed /  | unconfirmed | no | no | unconfirmed | Harvard page blocked for scripts | A+B N10 | UNCLEAR | PAGE | CHECK BY HAND |
| 106 | OSF sb964 thesis benchmark (`osf.io/sb964`) | MIT | small | unconfirmed /  | no | no | no | unconfirmed | open | A | UNCLEAR | PAGE | nothing |
| 107 | OSF dkgjq instance folder (`osf.io/dkgjq`) | CC-By 4.0 | small | unconfirmed /  | no | no | no | unconfirmed | open | A | UNCLEAR | PAGE | nothing |
| 108 | OSF 7r4gn instance folder (`osf.io/7r4gn`) | CC-By 4.0 | small | unconfirmed /  | no | no | no | unconfirmed | open | A | UNCLEAR | PAGE | nothing |
| 109 | OSF acwdf warehouse_data.csv (2.4 KB) (`osf.io/acwdf`) | none | small | unconfirmed /  | no | no | no | unconfirmed | open | A | UNCLEAR | PAGE | nothing |
| 110 | OSF jc7zs Human AGV Interaction (motion data around AGVs) (`osf.io/jc7zs`) | none | small | unconfirmed /  | no | no | no | unconfirmed | open | A | REAL-LAB | PAGE | nothing |
| 111 | Fatigue during a controlled order-picking experiment (`doi:10.6084/m9.figshare.32537058`) | no licence name returned | 3.85 GB pickle | no /  | no | no | wearable time series, lab experiment | real lab | open | A | REAL-LAB | PAGE | nothing |
| 112 | Warehouse trust experiment (`doi:10.6084/m9.figshare.32908883`) | no licence name returned | 190 KB xlsx | no /  | no | no | no | real lab experiment | open | A | REAL-LAB | PAGE | nothing |
| 113 | Warehouse Data NL and BE (131 warehouses, aggregate figures) (`doi:10.6084/m9.figshare.8279426 and doi:10.34894/H0KRN9`) | CC BY 4.0 |  | no (floor space, SKUs, order lines in total) /  | no | no | no | real, aggregated | open | A | REAL-OTHER | PAGE | context |
| 114 | RMFS data on figshare (`doi:10.6084/m9.figshare.31173704`) | CC BY 4.0 | 5.6 MB | unconfirmed /  | no | no | no | SYNTHETIC or generated (unconfirmed) | page blocked (403) | A | SYNTHETIC | PAGE | nothing |
| 115 | 6D-ViCuT manual packing of cargo in warehouses (`doi:10.5061/dryad.jq2bvq8dv`) | unknown |  | no /  | no | no | no | real lab? unconfirmed | open | A | UNCLEAR | PAGE | nothing |
| 116 | 4TU review appendix (`doi:10.4121/19666290`) | CC BY 4.0 | PDF 3.2 MB | no /  | no | no | no |  | open | A | UNCLEAR | PAGE | nothing |
| 117 | 4TU Dutch distribution-centre geodata (`doi:10.4121/19361018`) | CC BY 4.0 |  | no /  | no | geodata of buildings | no |  | open | A | UNCLEAR | PAGE | nothing |
| 118 | 4TU synthetic data set (`doi:10.4121/bc43e334`) | CC BY 4.0 |  | unconfirmed /  | no | no | no | SYNTHETIC | open | A | SYNTHETIC | PAGE | nothing |
| 119 | Bath: 620 SRRP instances (`doi:10.15125/bath-00976`) | CC BY 4.0 |  | yes /  | yes | yes | no | SYNTHETIC (random generator) | open | A | SYNTHETIC | PAGE | nothing |
| 120 | RepOD: simulation logs for AMR transport in a factory (`doi:10.18150/0osxeq`) | unknown |  | no /  | no | no | no | SYNTHETIC or generated | open | A | SYNTHETIC | PAGE | nothing |
| 121 | NRCT: Order Picking Efficiency, a case study of warehouse operations (`doi:10.14458/rsu.res.2026.77`) | metadata empty |  | unconfirmed /  | no | no | no | unconfirmed | open | A | UNCLEAR | PAGE | nothing |
| 122 | IEEE DataPort indoor localization (UWB + mocap, six people) (`doi:10.21227/wpxw-6v26`) | CC BY 4.0 | 81 MB | no /  | no | no | positions of six people on an industrial site | real, not a warehouse | IEEE login | A | UNCLEAR | PAGE | nothing |
| 123 | ScienceDB: data for order picking with picker and cart decoupling (`doi:10.57760/sciencedb.09586`) | ODC-BY (search summary) | 15.8 MB | yes (pick lists) /  | no | yes (multi-block) | no | SYNTHETIC (built on Theys et al. instances) | unconfirmed (page rendered blank) | A+B B36a | SYNTHETIC | PAGE | nothing |
| 124 | ScienceDB: Single-Picker-Cobot Routing (`scidb.cn dataset 14d60c9b610e455381207872566b54ed`) | CC BY-NC-SA 4.0 (DataCite) | 76.9 MB; 2025-02 | yes /  | no | yes | no | SYNTHETIC or generated | open | A+B B36c | SYNTHETIC | PAGE | nothing |
| 125 | ScienceDB: SPRP-SS benchmark (`doi:10.57760/sciencedb.01bx7`) | CC BY 4.0 (aggregator) | 122 KB | yes /  | no | yes | no | SYNTHETIC or generated | open | A+B B36b | SYNTHETIC | PAGE | nothing |
| 126 | Virtual Reality in Manual Order Picking, results of the experimental study (`doi:10.25534/tudatalib-309.4`) | CC BY 4.0 | 113 MB largest file; 2020 | no /  | no | no | per-participant rack-interaction timestamps | real experiment, 112 participants | open | A+B N11 | REAL-LAB | PAGE | context |
| 127 | OBP_instances (Oxenstierna) (`github.com/johanoxenstierna/OBP_instances`) | none shown | 257 instances, 2,552 files; 2021-22 | yes /  | yes | yes (obstacles) | no | SYNTHETIC (inferred) | open | A | SYNTHETIC | PAGE | STRESS |
| 128 | InstancesOBP-Benchmark-Archive (Gil-Borras) (`github.com/SergioGilBorras/InstancesOBP-Benchmark-Archive`) | none; 'reuse conditions are resource-specific' | 8,926 files, 8,085 instances | yes /  | yes | yes | no | author-generated; FoodMart-derived sales for one family | open | A | SYNTHETIC | PAGE | STRESS |
| 129 | SPRP-SS (Hessler) (`github.com/katrinhessler/SPRP-SS`) | MIT | 13,207 files | yes /  | yes | yes | no | SYNTHETIC or generated | open | A+B B26a | SYNTHETIC | PAGE | nothing |
| 130 | JOBPRP-SS (Hessler) (`github.com/katrinhessler/JOBPRP-SS`) | MIT | 604 files | yes /  | yes | yes | no | SYNTHETIC or generated | open | A+B B26b | SYNTHETIC | PAGE | nothing |
| 131 | SPRPSS Linear-Sized Networks (Irnich) (`github.com/irnich/SPRPSS_Linear-Sized-Networks`) | CC0 1.0 | 1,810 files | yes /  | yes | yes | no | SYNTHETIC or generated | open | A | SYNTHETIC | PAGE | nothing |
| 132 | Instances of scattered storage and picker routing (Ran919) (`github.com/Ran919/instances-of-scattered-storage-and-picker-routing-`) | none shown | 179 files | yes /  | yes | yes | no | SYNTHETIC or generated | open | A+B B28 | SYNTHETIC | PAGE | nothing |
| 133 | Instances of BASR (Julie-buct) (`github.com/Julie-buct/Instances-of-BASR`) | none shown | 3.5 MB zip | yes /  | yes | yes | no | SYNTHETIC or generated | open | A+B B27 | SYNTHETIC | PAGE | nothing |
| 134 | nocturne-orders sample-orders.csv (a demo that imports a Shopify CSV) (`github.com/PedroCobosLara/nocturne-orders`) | unknown | 1.2 KB | yes /  | no | no | no | probably invented (a demo) | open | A | SYNTHETIC | PAGE | nothing |
| 135 | order-instances (Xchunf) and OBSPPS (jixiangwu1993): upstream names in a provenance file (`github.com/Xchunf/order-instances; github.com/jixiangwu1993/OBSPPS`) | unknown |  | yes /  | yes | yes | no | SYNTHETIC or generated (unconfirmed) | open | A | SYNTHETIC | PAGE | nothing |
| 136 | Coelho slot-assignment-and-order-picking instances (origin of Zenodo 7866860) (`leandro-coelho.com/slot-assignment-and-order-picking/`) | none shown | Instances.zip, Tables.zip | unconfirmed /  | unconfirmed | unconfirmed | no | unconfirmed | open | A | UNCLEAR | PAGE | nothing |
| 137 | Oxenstierna SLAP benchmark in TSPLIB format (IN4PL 2022) (`lup.lub.lu.se/record/2f9ce756-dfec-4f57-a235-68aa17500aee`) | not stated |  | yes /  | yes | yes | no | unconfirmed | open | A | UNCLEAR | PAGE | nothing |
| 138 | Bartholdi dataset 1 (100 SKUs) (`www2.isye.gatech.edu/~jjb/wh/book/supplement/projects/dataset1/`) | same terms as dataset 3 | small | partial /  | no | no | no | real ('adapted from a real warehouse') | open | A+B B13a | REAL-ORDERS | PAGE | context |
| 139 | Bartholdi dataset 2 (case and pallet picks of 2,000 SKUs; tire distributor, SKU averages) (`www.warehouse-science.com/book/`) | same terms as dataset 3 |  | partial /  | no | no | no | real | open | A+B B13b | REAL-ORDERS | PAGE | context |
| 140 | Warehouse IoT Multi-Source Operations Data (colabsss) (`kaggle.com/datasets (colabsss, warehouse_iot_dataset.csv)`) | CC0 | 240 KB, 2,500 rows; 2024-01-01 to 01-18 | yes (Order_ID, quantity) /  | shelf | no | Agent_ID, Picking_Route_ID, timestamp | LIKELY SYNTHETIC: timestamps are an exact 10-minute grid | Kaggle page | A | SYNTHETIC | PAGE | nothing |
| 141 | Logistics Warehouse Dataset (ziya07) (`kaggle.com/datasets (ziya07, 3,204 records)`) | CC0 | 2024 | items, not order lines /  | yes (storage_location_id, zone) | no | picking_time_seconds per item | unconfirmed ('real-world conditions' claimed, no provenance) | open | A+B N5 | UNCLEAR | PAGE | nothing |
| 142 | Multi-Modal IoT Supply Chain (ziya07) (`kaggle.com/datasets (ziya07)`) | CC0 | 5,000 rows | daily sales per product /  | no | no | no | unconfirmed | open | A | UNCLEAR | PAGE | nothing |
| 143 | Grocery Warehouse Task Log (timchant) (`kaggle.com/datasets (timchant, gw_task_log.txt)`) | LGPL-3.0 | 8.8 KB; 2024-08 to 09 | no /  | no | no | task counts and clock times for one person | fictional (card) | open | A | SYNTHETIC | PAGE | nothing |
| 144 | Dynamic Stock Analysis Data (shubasarkar) (`kaggle.com/datasets/shubasarkar/dynamic-stock-analysis-data`) | unknown |  | yes (order id, date, SKU, warehouse, quantity: search summary only) /  | no | no | no | unconfirmed | Kaggle page returned 'too many requests' | A | UNCLEAR | PAGE | nothing |
| 145 | Order and collect factory storage (aviranmarzouk) (`kaggle.com/datasets/aviranmarzouk/order-and-collect-factory-storage`) | unknown |  | unconfirmed /  | no | no | no | unconfirmed | Kaggle page returned 'too many requests' | A+B N1 | REAL-PICKLOG | PAGE | nothing |
| 146 | E-Commerce Sales Dataset (thedevastator) (`kaggle.com/datasets (thedevastator)`) | unknown |  | yes (SKU, Qty, date of sale) /  | no | no | no | unconfirmed | open | A | UNCLEAR | PAGE | nothing |
| 147 | xpertsystems/mfg007-sample (`huggingface.co/datasets/xpertsystems/mfg007-sample`) | CC-BY-NC-4.0 | 2.4 MB, 3,000 rows x 116 | yes (sku_id, order_line_id) /  | yes (aisle_id, bay_id) | no | picker_id, pick_start_time | SYNTHETIC (stated) | open | A | SYNTHETIC | PAGE | schema reference only |
| 148 | AriaAICompany/aria-warehouse-scenarios (`huggingface.co/datasets/AriaAICompany/aria-warehouse-scenarios`) | CC-BY-4.0 | 80 SKUs, 48 locations | yes /  | yes | no | no | SYNTHETIC (stated) | open | A | SYNTHETIC | PAGE | nothing |
| 149 | mindweave/sales-orders-uk, -us, -au (`huggingface.co/datasets/mindweave/sales-orders-uk`) | CC-BY-NC-4.0 | 18 files (UK) | yes (sales_order_lines.csv) /  | no | no | no | SYNTHETIC (tag synthetic-data) | open | A | SYNTHETIC | PAGE | nothing |
| 150 | certifieddata/synthetic-ecommerce-orders (`huggingface.co/datasets/certifieddata/synthetic-ecommerce-orders`) | other | 1.47 MB | yes /  | no | no | no | SYNTHETIC (stated) | open | A | SYNTHETIC | PAGE | nothing |
| 151 | ziadatalabs/FreeEcommerceOrders50M (`huggingface.co/datasets/ziadatalabs/FreeEcommerceOrders50M`) | CC-BY-NC-4.0 | 1.43 GB parquet + 50-row sample | yes /  | no | no | no | unconfirmed | gated (auto); README returned 401 | A | UNCLEAR | PAGE | nothing |
| 152 | electricsheepafrica Nigerian transport and logistics warehouse inventory dispatch (`huggingface.co/datasets/electricsheepafrica/nigerian_transport_and_logistics_warehouse_inventory_dispatch`) | gpl (page) | 8.9 MB, about 160,000 rows; 2024-10 to 2025-10 | partial (sku, operation, quantity) /  | no | no | no | generated? (sibling set ships generate_dataset.py) | open | A | SYNTHETIC | PAGE | nothing |
| 153 | Valtermeister/amazon-us-orders (`huggingface.co/datasets/Valtermeister/amazon-us-orders`) | CC-BY-4.0 | 242 KB | yes (asin, order_date, quantity) /  | no | no | no | sample; real unconfirmed | open | A | UNCLEAR | PAGE | nothing |
| 154 | alirezaaminzadeh/warehouse-process-mining-benchmark (`huggingface.co/datasets/alirezaaminzadeh/warehouse-process-mining-benchmark`) | Apache-2.0 | 13 files, under 1K rows | no /  | no | no | no | results only | open | A | UNCLEAR | PAGE | nothing |
| 155 | SoniciumQuantumLab/warehouse-slotting (`huggingface.co/datasets/SoniciumQuantumLab/warehouse-slotting`) | unknown |  | yes /  | yes | no | no | SYNTHETIC (QUBO instances) | open | A | SYNTHETIC | PAGE | nothing |
| 156 | HF gated sets: FlyRank/internship-warehouse, SchlossKafka/warehouse, Temporal_Spatial_Tracking_Dataset (`huggingface.co/datasets/FlyRank/internship-warehouse`) | unknown |  | unconfirmed /  | no | no | no | unconfirmed | gated | A | UNCLEAR | PAGE | nothing |
| 157 | SourceX Manhattan WMS datasets: LPNs, waves and tasks (marketplace listing) (`sourcex.si/datasets/manhattan-active-warehouse-management`) | not seen |  | unconfirmed /  | yes (location master) | no | claims scan-level user transactions with start and end time and locations | unknown | commercial marketplace | A | NOT-PUBLIC | PAGE | nothing |
| 158 | Forklift UWB dataset (TalTech) (`doi:10.48726/zmv9c-p1e64`) | none stated | 8.4 MB | no /  | no | no | forklift x/y at 5 Hz, IMU, pick-up and drop events (not pickers) | real, 'industrial environment' | open | A | REAL-OTHER | PAGE | nothing |
| 159 | Forklift UWB dataset 2 (TalTech) (`doi:10.48726/xwy13-efd98`) | CC BY 4.0 | 10.1 MB | no /  | no | no | forklift x/y at 5 Hz, IMU | real | open | A | REAL-OTHER | PAGE | nothing |
| 160 | MoRoOp AMR job, dispatch and state log (KTH) (`huggingface.co/datasets/Self-Organizing-Production-Logistics/MoRoOp; arXiv 2610.02428`) | cc-by-4.0 | 9 shifts, 140,386 state rows; 2026-07-27 to 07-31 | no (kit jobs) /  | no | no | robot job and dispatch log, not workers | real lab kit-supply | open | A | UNCLEAR | PAGE | context (robots out of scope) |
| 161 | AI Hub warehouse work-safety images (`aihub.or.kr (dataSetSn=510)`) | not seen | 523 GB, 576,908 images | no /  | no | no | detections of workers, forklifts, racks | real, staged | login + approval, Korean nationals | A | UNCLEAR | PAGE | nothing |
| 162 | AI Hub logistics space prediction (`aihub.or.kr (71861)`) | not seen | 142 GB | no (product dimensions, weight) /  | no | no | no | real, measured | login + approval | A | UNCLEAR | PAGE | nothing |
| 163 | AI Hub robot grasp set (`aihub.or.kr (71713)`) | not seen | 243 GB | no /  | no | no | no | real and simulator | login + approval | A | SYNTHETIC | PAGE | nothing |
| 164 | AI Hub robot grasp set 2 (`aihub.or.kr (71924)`) | not seen | 705 GB | no /  | no | no | no | real and simulator | login + approval | A | SYNTHETIC | PAGE | nothing |
| 165 | data.go.kr: fish cooperative logistics centre in/out per item (`data.go.kr/data/15102797/fileData.do`) | KOGL no restriction | 6,390 rows | aggregate (daily kg per item) /  | no | no | no | real | file open; OpenAPI needs a key | A | UNCLEAR | PAGE | nothing |
| 166 | data.go.kr: Korea Post shopping orders (`data.go.kr/data/15142411/openapi.do`) | KOGL no restriction | one year; 2024-03-02 to 2025-03-01 | parcel level, not SKU lines /  | no | no | no | real | registration and API request | A | UNCLEAR | PAGE | nothing |
| 167 | DACON logistics volume prediction (Jeju parcels) (`dacon.io/competitions/official/235867/data`) | not stated |  | no (origin-destination counts) /  | no | no | no | real, not a warehouse | registration | A | UNCLEAR | PAGE | nothing |
| 168 | Tianchi Cainiao item and store daily demand (`tianchi.aliyun.com/dataset/167097`) | not stated | 16.8 MB | daily demand /  | no | no | no | real | login or student verification | A | UNCLEAR | PAGE | nothing |
| 169 | Tianchi supermarket orders (`tianchi.aliyun.com/dataset/159809`) | GPL-2.0 | 14.6 KB | retail orders /  | no | no | no | real? | login | A | UNCLEAR | PAGE | nothing |
| 170 | Tianchi Bluetooth courier arrival (`tianchi.aliyun.com/dataset/103969`) | CC-BY-SA-NC 4.0 |  | no /  | no | no | no | not a warehouse | open | A | UNCLEAR | PAGE | nothing |
| 171 | Heywhale JD order data (658ad1c9...) (`heywhale.com (658ad1c9)`) | not stated | 30 KB | sales file /  | no | no | no | from a forecasting repo | open | A | UNCLEAR | PAGE | nothing |
| 172 | data.gov.tw bonded logistics centres list (`data.gov.tw/dataset/8267`) | Open Government Data License 1.0 (second search) |  | no /  | no | no | no | registry | open | A | UNCLEAR | PAGE | nothing |
| 173 | MSOM 2018 Cainiao challenge data (`INFORMS MSOM 2018 (Tianchi)`) | not stated | unknown | unconfirmed /  | no | no | no | real | MSOM membership + invitation code + Tianchi account | A | REAL-ORDERS | PAGE | DUPLICATE of cainiao; NOT REACHABLE |
| 174 | JD GOC 2018 data (`jdata.jd.com`) | unknown |  | unconfirmed /  | no | no | no | unconfirmed | open | A | UNCLEAR | PAGE | nothing |
| 175 | Nagoya Institute of Technology and Yahata Neji real warehouse (`IPSJ MPS21135006`) | no data release seen |  | unconfirmed /  | no | no | no | real, not public | open | A | NOT-PUBLIC | PAGE | nothing |
| 176 | Chiang, Lin, Chen: Taiwan grocery distribution centre, 338,113 orders (`Enterprise Information Systems 2011 (no identifier recorded)`) | no data statement seen |  | yes in the paper /  | no | no | no | real, not public | open | A | NOT-PUBLIC | PAGE | nothing |
| 177 | Real data used in papers but not released: Ding et al. 2026 (Chinese RMFS), Coupang Incheon (IEEE Access 2023), Kim and Hong 2020, JLST 2024 fashion DC, Transport 2026 quick-commerce (`doi:10.3846/transport.2026.26098; doi:10.1109/access.2023.3341396`) | none |  | yes in the papers /  | no | no | no | real, not public | open | A | NOT-PUBLIC | PAGE | ASK THE AUTHORS |
| 178 | SLAPStack WEPAStacks (real block-stacking warehouse, WEPA Hygieneprodukte) (`github.com/malerinc/slapstack`) | MIT (repository licence; no separate data licence) | 89 days, about 400,000 orders | yes (type, SKU 1-136, arrival time, dock, batch) / arrival time | yes (grid) | yes (CSV grid, up to 19,512 locations) | no | REAL by the README: 'layout and 3 months of order information of a large-scale real-world' warehouse; pallet moves, not manual picking | open, anonymous | A+B B12a | REAL-ORDERS | README and repo licence read here; data files not opened | STRESS (a real layout and real arrivals; pallets) |
| 179 | SLAPStack CrossStacks (anonymised cross-docking terminal) (`github.com/malerinc/slapstack`) | MIT (repository licence) | 2 weeks | yes /  | yes | yes | no | real, anonymised (README) | open | A+B B12b | REAL-ORDERS | README read here | STRESS |
| 180 | Warehouse Order Picking Optimization Dataset (miguelkquioty) (`kaggle.com/datasets/miguelkquioty/warehouse-order-picking-optimization-dataset`) | MIT | 1.5 MB; 27 shifts, 604 routes | route dispatch records (columns not shown) /  | unconfirmed | unconfirmed | unconfirmed | claimed real ('real-world data from a warehouse order picking operation', a personal project) | Kaggle | A | UNCLEAR | PAGE | CHECK BY HAND |
| 181 | order-picking-dataset (orhannali) (`kaggle.com/datasets/orhannali/order-picking-dataset`) | MIT | 10 to 36 MB | unknown /  | unknown | unknown | unknown | probable mirror of the footwear dataset (size matches); unconfirmed | Kaggle | A | UNCLEAR | PAGE | nothing |
| 182 | Swisslog dataset (SafeLog H2020 688117) (`zenodo.org/records/4456059`) | CC BY 4.0 | about 49 GB (recordings 22.4 GB) | no /  | no | AprilTag maps | no | real recordings (human localisation in an arena) | open | A | REAL-LAB | PAGE | DUPLICATE of z-4456723; nothing |
| 183 | Chinese data registry: order picking efficiency data set (Lianyungang Quance Information) (`selectdataset.com listing (Jiangsu registry)`) | not shown |  | claims pick records /  | claims | claims path | claims picker, start and end times and path | unconfirmed (registrant statement) | registry notice; no download seen | A | UNCLEAR | PAGE | DUPLICATE of cn-registries; NOT REACHABLE |
| 184 | Chinese data registry: material warehouse management data set (Sany Komatsu Logistics) (`selectdataset.com listing (Hubei registry)`) | not shown | 12,421 records | material status /  | yes | no | operator and timestamp | unconfirmed (registrant statement) | registry notice; no download seen | A | UNCLEAR | PAGE | NOT REACHABLE |
| 185 | Leroy et al. 2025: 2,448,000 picks in 26 months, voice picking spare-parts warehouse (`doi:10.1016/j.ifacol.2025.09.006`) | n/a | 2.4 M picks | route id, date, time, picker, location (abstract) /  | yes | no | yes (in the paper's data) | real | Hasselt repository returned 503; no public data seen | A | NOT-PUBLIC | PAGE | ASK THE AUTHORS |
| 186 | Mega Star Distribution Centre (aikinomichi) (`kaggle.com/datasets/aikinomichi/mega-star-distribution-centre`) | Open Database, Contents: Database Contents | over 60k locations, 5 days of picks | yes /  | yes | no | picks with staff and source location | SYNTHETIC ('fictitious... simulation') | Kaggle | A | SYNTHETIC | PAGE | nothing |
| 187 | Warehouse bin locations and stock movements (databasesample.com) (`databasesample.com/datasets/warehouse-bin-locations-and-stock-movements`) | CC0 1.0 | 800 scans, 300 bins | item, bin, quantity /  | yes | no | operator_code, timestamp | SYNTHETIC ('every row is generated') | open | A | SYNTHETIC | PAGE | nothing |
| 188 | datanivra wms.stock_movements.csv (vendor test data) (`datanivra.com (wms.stock_movements.csv)`) | none shown |  | partial /  | bin_location | no | PICK/PACK/OUTBOUND moved_at | SYNTHETIC (a provenance column says so) | open | A | SYNTHETIC | PAGE | nothing |
| 189 | misatadata/pepperwind (Kaggle mirror rasinmuhammed/pepperwind) (`huggingface.co/datasets/misatadata/pepperwind`) | CC BY 4.0 | 223 tables, 1.8 M rows | partial /  | yes | no | warehouse and packing runs | SYNTHETIC ('every row is synthetic') | open | A | SYNTHETIC | PAGE | nothing |
| 190 | Warehouse-Control-Tower (generator) (`github.com/Milos191405/Warehouse-Control-Tower`) | none shown | 259k order lines, 261k picking tasks, 24,180 locations | yes /  | yes | no | tasks | SYNTHETIC (README) | open | A | SYNTHETIC | PAGE | nothing |
| 191 | crateosai/warehouse-twin (`github.com/crateosai/warehouse-twin`) | Apache-2.0 | tiny | yes /  | yes | no | pick.csv | SYNTHETIC (README) | open | A | SYNTHETIC | PAGE | nothing |
| 192 | Other generated warehouse repos: nqwrc/warehouse-kpi-dashboard, SepehrKalantariSol/warehouse-operations-analytics, MiltosTsir/lean-six-sigma-warehouse-dashboard, Runibex-Data-AI/commerce-simulator, MDABDURRAUF/supplylens-warehouse-slotting, JoaoPedroCS/Warehouse-Slotting, neboltai/industrial-flow-analyzer (`github.com/MiltosTsir/lean-six-sigma-warehouse-dashboard (and the others by name)`) | MIT; Apache-2.0; others none shown | small | yes /  | yes | no | no | SYNTHETIC or fictional (READMEs) | open | A | SYNTHETIC | PAGE | nothing |
| 193 | dg2n.com sample pick events (`dg2n.com/samples/pick-events.csv`) | none | 3 demo events | no /  | no | no | yes | demo ('DEMO-' prefix) | open | A | SYNTHETIC | PAGE | nothing |
| 194 | GoMask Warehouse Picking Efficiency Metrics (`gomask.ai (dataset page)`) | 'yours to use, including commercially'; paid, $1.99 | 200 pick events | yes /  | yes | no | picker, start and end times | SYNTHETIC (paid sample) | paid | A | SYNTHETIC | PAGE | nothing |
| 195 | igor-omelchuk-wms/warehouse-operation-times (`huggingface.co/datasets/igor-omelchuk-wms/warehouse-operation-times`) | none stated | 720 task rows | no /  | no | no | no | SYNTHETIC ('720 synthetic observations'); no SKU or location | open | A | SYNTHETIC | PAGE | nothing |
| 196 | millat/e-commerce-orders (`huggingface.co/datasets/millat/e-commerce-orders`) | MIT | 10,000 orders | yes (product_id, quantity, date) /  | no | no | no | SYNTHETIC (Faker) | open | A | SYNTHETIC | PAGE | nothing |
| 197 | IEEE DataPort warehouse capacity data (Gretel.ai) (`doi:10.21227/6rbm-rs12`) | CC BY | 4,132 records | no /  | no | no | no | SYNTHETIC | IEEE login and subscription | A | SYNTHETIC | PAGE | nothing |
| 198 | PharmaChain US pharma supply chain 2024-2025 (`kaggle.com/datasets/geethasagarbonthu/pharmachain-us-pharma-supply-chain-2024-2025`) | CC BY 4.0 | 386k order lines, 8 DCs | yes /  | no | no | no | SYNTHETIC ('fully synthetic') | Kaggle | A | SYNTHETIC | PAGE | nothing |
| 199 | Atacado Atlas synthetic wholesale distribution (`kaggle.com/datasets/vongrossi/atacado-atlas-synthetic-wholesale-distribution`) | GPL 2 | 2 years | yes /  | no | no | stock movements by lot | SYNTHETIC ('sintetico') | Kaggle | A | SYNTHETIC | PAGE | nothing |
| 200 | Intelligent Warehouse Operations and Inventory datasets (colabsss) (`kaggle.com/datasets/colabsss/intelligent-warehouse-operations-dataset`) | CC0 | 15,000 rows x 46 columns each | unconfirmed /  | unconfirmed | no | IoT-style fields incl. order picking time | unstated (card reads 'collected from' operations) | Kaggle | A | UNCLEAR | PAGE | nothing |
| 201 | Zenodo 15013371 pick_item.csv (packaging strategy simulation) (`zenodo.org/records/15013371`) | not read |  | partial /  | no | no | warehouser and timestamp | SIMULATION (Simio) | open | A | SYNTHETIC | PAGE | nothing |
| 202 | MixedPalletBoxes (MDPI Logistics 9(1):14) (`mdpi.com/2571-5577/9/1/14`) | none stated | 500 to 100,000 box records | box lists and a picking-list generator /  | no | no | no | SYNTHETIC | open | A | SYNTHETIC | PAGE | nothing |
| 203 | Picking line data set B (Stellenbosch) (`scholar.sun.ac.za`) | unknown | Set A: README + Scenario_1..4.zip (8 to 13 MB each); set B: SLP_Data.zip 498 KB + README; 2014-02-13 (A), 2014-02-27 (B) | unconfirmed /  | unconfirmed | unconfirmed | unconfirmed | The same authors' papers (ORiON 2015, 2019; dissertation 10019.1/109224) describe "real life data of 50 sample picking lines in a distribution centre of a prominent South African retailer". That sets A and B are those data is not confirmed. | open, no login, but scholar.sun.ac.za timed out on 5 tries (three by a search agent, two here) | A+B N12 | REAL-ORDERS | PAGE (item pages read from archive.org snapshots; files not available there) | OWNER: download from a network that reaches the site |
| 204 | pt-br desafio logistico otimizacao de armazem (jandersonteixeira) (`kaggle.com/datasets/jandersonteixeira/pt-br-desafio-logstico-otimizao-de-armazm`) | Apache 2.0 | 14 MB | unknown (empty description) /  | no | no | no | unknown | Kaggle | A | UNCLEAR | PAGE | CHECK BY HAND |
| 205 | B2B-Parts-Rec (B2B industrial parts procurement) (`zenodo.org/records/19492687`) | CC BY 4.0 | 189 MB, yearly CSVs; six years, published 2026-04-10 | yes (B2B procurement orders) /  | no | no | no | real ('fully anonymized', per the record) | open | A | REAL-ORDERS | API | nothing (procurement, not picking) |
| 206 | Benchmark for MAPD in RMFS (robotic mobile fulfilment) (`zenodo.org/records/8333940`) | CC BY 4.0 | 3 MB rar, 2,560 instances; 2023-09-11 | unconfirmed /  | no | yes | no | SYNTHETIC (design factors) | open | A | SYNTHETIC | API | nothing (robots out of scope) |
| 207 | Mendeley 2f2mh22xhr (Chinese-author warehouse set) (`doi:10.17632/2f2mh22xhr`) | unconfirmed |  | no /  | no | no | no | unconfirmed | open | A+B Bx2 | UNCLEAR | PAGE | nothing until opened |
| 208 | Amazon Bin Image Dataset (`registry.opendata.aws/amazon-bin-imagery`) | CC BY-NC-SA 3.0 US (a note says CC BY since 2023) | 500,000+ images and JSON | bin contents (ASIN, quantity) only /  | no | no | no | real (operating Amazon fulfilment centre) | open | A | REAL-OTHER | PAGE | nothing (bin contents, no orders) |
| 209 | xuhelene slotting sample (GitHub) (`github.com/xuhelene (data/slotting/orders.csv, existing_inventory.csv)`) | none seen |  | yes (columns unconfirmed) /  | partial | no | no | sample ('示例') | open | A | UNCLEAR | PAGE | nothing |
| 210 | yangming-zi sample orders (GitHub) (`github.com/yangming-zi (data/sample_orders.csv: tick,type,floor,sku,qty,dest_floor)`) | MIT (not read verbatim) |  | yes /  | no | no | no | README says 'real order sample'; an author label | open | A | UNCLEAR | PAGE | nothing (tiny, multi-floor) |
| 211 | IEEE DataPort e3b2-q809 (inbound SKU, timestamp, conveyor lane) (`ieee-dataport.org (e3b2-q809)`) | unconfirmed |  | inbound only /  | no | no | no | not stated | IEEE DataPort subscription | A | UNCLEAR | PAGE | nothing |
| 212 | 강원랜드 머신게임 부품 입고현황 (data.go.kr 15177788, sibling 15177794) (`data.go.kr/data/15177788`) | 이용허락범위 제한 없음 | not read | inbound only /  | yes (storage place, part location) | no | no | probably real (casino machine parts) | open | A | UNCLEAR | PAGE | nothing (inbound, tiny domain) |
| 213 | 수협 stock-and-flow sets 15102798, 15102799, 15059444 (`data.go.kr`) | not read |  | daily kg per item /  | no | no | no | real (public body) | open | A | UNCLEAR | PAGE | nothing (no locations) |
| 214 | 한국소방안전원 fire-simulation geometry of logistics warehouses (data.go.kr 88345, 89187, 85821, 85822, 93554, 93555) (`data.go.kr`) | not read |  | no /  | no | unconfirmed | no | model geometry | open | A | UNCLEAR | PAGE | nothing until opened |
| 215 | Oxenstierna L17_533 (GitHub; README mentions a picking log) (`github.com/johanoxenstierna`) | none shown |  | no /  | no | no | unconfirmed (README mentions one) | GENERATED: instance specs carry randomSeed and a generator name; the layout is a regular grid of 310 locations. The "picking log" is a list of orders (order to SKU ids) used to score a slotting; no times, no quantities. | open | A+B B21 | SYNTHETIC | OPENED (3 files read by a search agent, 2026-12-27) | nothing |
| 216 | Kim et al., Transport 2026 (Korean delivery company, 'actual order information') (`doi:10.3846/transport.2026.26098`) | n/a |  | not public /  | no | no | no | real, held back by the authors | ask the authors | A | NOT-PUBLIC | PAGE | DUPLICATE of other-papers; nothing |
| 217 | Riyadh hypermarket picking study (Sustainability 2024) (`doi:10.3390/su16104270`) | n/a |  | not public (NDA) /  | no | no | no | real, under NDA | closed | A | NOT-PUBLIC | PAGE | nothing |
| 218 | Korean e-commerce warehouse study (Logistics 2026) (`doi:10.3390/logistics10030068`) | n/a |  | 'manipulated data' on request /  | no | no | no | altered real | ask the authors | A | NOT-PUBLIC | PAGE | nothing |
| 219 | PLOS ONE 2025 NSGA-II order picking (S1 zip) (`doi:10.1371/journal.pone.0319182`) | CC BY 4.0 |  | yes (real company order reports mixed with uniformly generated lines) /  | no | no | no | mixed | open | A | UNCLEAR | PAGE (zip not opened) | nothing until opened |
| 220 | Order Management OCEL 2.0 event log (Knopp, van der Aalst) (`zenodo.org/records/8337464`) | CC BY 4.0 (Zenodo API) | 9.6 MB sqlite; simulated | no (artificial order events) / event timestamps | no | no | no | SYNTHETIC (record: "an artificial event log ... simulated using CPN-Tools") | open | B B11 | SYNTHETIC | API (record read here) | nothing |
| 221 | kit-dsm/ware_ops_pipes (benchmark loaders and reference results) (`github.com/kit-dsm/ware_ops_pipes`) | BSD-3-Clause (GitHub API) | 8.5 MB repo, 390 data files; 2025-2026 | yes (loaders for Henn-Waescher and Foodmart sets) / no | yes | yes | no | SYNTHETIC / benchmark (loads published instances) | open | B B17 | SYNTHETIC | API (repo metadata and file list read here) | nothing |
| 222 | Instances and results, fashion-industry warehouse picking (Gonzalez-Neira) (`doi:10.6084/m9.figshare.29577866`) | CC BY 4.0 (DataCite; the figshare API licence field is empty) | 2.0 MB zip (803 files); published 2025-07-15 | yes (instance orders) / no | yes (bin with stock) | yes (bin distances) | no | SYNTHETIC / case-derived instances (record names a manuscript; no statement of real origin) | open | B B19 | SYNTHETIC | API (record and file list read here) | STRESS (small) |
| 223 | Human-and-cost-centric storage assignment, online supplement (Diefenbach, Glock, Grosse) (`zenodo.org/records/10577520`) | CC BY 4.0 (Zenodo API) | Data.zip 4.6 MB holds EE-SA-LP-Data.accdb (29.8 MB) and a PDF of notes; published 2024-01-28 | unconfirmed (database not opened) / unconfirmed | unconfirmed | unconfirmed | no | unconfirmed (record description is empty) | open | B B35 | UNCLEAR | OPENED (zip listing only) | CHECK BY HAND (an Access database) |
| 224 | Multiple Level Warehouse Layout Problem (Texas Data Repository) (`doi:10.18738/T8/MGWNSN`) | CC0 1.0 (as B read it; not re-checked) | 26.5 GB, 146 text files; 2018 | no (flow and cost matrices) / no | no | parametric layouts | no | SYNTHETIC (parametric matrices) | open | B B38 | SYNTHETIC | PAGE (search B; not re-checked here) | nothing |
| 225 | PhilippXXY/on-line-order-batching (Henn 2012 unit-test data) (`github.com/PhilippXXY/on-line-order-batching`) | "Other" / NOASSERTION (GitHub API) | 597 KB repo; warehouse_positions.csv 10.5 KB, test_orders.json 7.2 KB; none | yes (test orders) / no | yes (x,y,z per item) | no | no | SYNTHETIC (unit-test data of a paper re-implementation) | open | B B40 | SYNTHETIC | API (repo metadata and file list read here) | nothing |
| 226 | DataCo Smart Supply Chain for Big Data Analysis (Mendeley) (`doi:10.17632/8gx2fvg2k6`) | CC BY 4.0 (Mendeley API) | 182.5 MB: DataCoSupplyChainDataset.csv 95.9 MB, clickstream 95.5 MB; 2015-2018; 2015-2018 | yes (order items) / order and shipping dates / date and time (per B) | no | no | no | UNCLEAR: B saw masked fields (XXXXXXXXX) and placeholder shop URLs in the rows; a supply-chain teaching set | the Mendeley file server answers scripts with a Cloudflare challenge (HTTP 403 here, 2026-12-27); not worked around | B B45 | UNCLEAR | API (metadata read here; the files could not be opened) | nothing (not a picking set) |
| 227 | Olist Transactional Evidence Benchmark (OTEB, Andriyadi) (`zenodo.org/records/23121289`) | Zenodo says CC BY 4.0, but the content is derived from Olist, which A lists as CC BY-NC-SA 4.0 (secondary page): the licence conflict is unsettled | 21.6 MB zip (22.7 MB); derived from 2016-2018 | yes (94,791 reconciled orders) / unconfirmed | no | no | no | real-derived (Olist), with injected conflicts | open | B B47 | REAL-DERIVED | API (record read here; zip not opened) | nothing; not shippable until the Olist licence is settled |
| 228 | Worker fatigue on put-wall order batching, instances (Mendeley) (`doi:10.17632/bsgfd7tvg9`) | CC BY 4.0 (B) | 109 KB 7z; unknown | yes (instances) / no | no | no | no | SYNTHETIC (instances) | open | B Bx1 | SYNTHETIC | API (Mendeley record read here: instances and pseudocode, as B said) | nothing |
| 229 | Joint batching and routing under uncertainty (Ge) (`zenodo.org/records/19440609`) | CC BY 4.0 (Zenodo API) | 3.8 MB zip; record description empty; published 2026-04-06 | unconfirmed / unconfirmed | unconfirmed | unconfirmed | no | unconfirmed | open | B Bx4 | UNCLEAR | API (record read here; zip not opened) | nothing |
| 230 | warehouse items assignment (p-dispersion assignment.xlsx, Rybickova) (`zenodo.org/records/10469084`) | CC BY 4.0 (Zenodo API) | 348 KB xlsx, 24 sheets; published 2024-01-08 | no / no | yes (address list, 20 aisles; same address style 01A01016 as Zenodo 14211836) | yes (sections, aisles) | no | unconfirmed; same author as Zenodo 14211836 and the same address scheme, no statement of origin | open | B Bx6 | UNCLEAR | OPENED (sheet names and strings read here) | context for row 8 |
| 231 | Ta Feng Grocery Dataset (Kaggle upload) (`kaggle.com/datasets/chiranjivdas09/ta-feng-grocery-dataset`) | unknown | unknown; 2000-11 to 2001-02 (as commonly described; not checked here) | yes (grocery baskets) / date | no | no | no | real (as commonly described) | Kaggle login/captcha; B could not open the page | B N6 | REAL-ORDERS | PAGE (B, blocked) | NOT REACHABLE |
| 232 | Dunnhumby, The Complete Journey (Kaggle upload) (`kaggle.com/datasets/frtgnn/dunnhumby-the-complete-journey`) | unknown (the original is for research use) | unknown; 2 years of 2,500 households | yes (retail baskets) / day and time of day | no | no | no | real (as commonly described) | Kaggle login/captcha; B could not open the page | B N7 | REAL-ORDERS | PAGE (B, blocked) | NOT REACHABLE |
| 233 | Samir Saci gist: picking_orders.csv, file 1-2017.csv (`gist.github.com/samirsaci/b5237504ac7129dad775ae8e5284570b`) | none stated on the gist (the repo picking-route is MIT; do not assume it carries over) | 4.2 MB tab-separated; 144,339 lines, 59,372 orders, 4,864 SKUs; 2017-01-01 to 2017-01-31 (31 days) | yes (ORDER_NUMBER, SKU, PCS) / date only | no | no | no | looks like real data (irregular daily volume, 51% single-line orders) but no statement of origin; Sunday is as busy as Monday | open, no login | R3 | UNCLEAR | OPENED (downloaded by a search agent, profiled here) | local only; STRESS |
| 234 | Transaction history of a digital-printing MSME, XYZ Print (Erviana) (`zenodo.org/records/20790646`) | CC BY 4.0 (Zenodo API) | 619 KB csv; 8,808 lines, 5,547 invoices, 273 items; 2024-05-02 to 2025-10-31 (526 days) | yes (Invoice Code, Item Name, Item Quantity) / clock time to the minute | no | no | no | real by the record ("pseudonymized" small business); the items are print jobs (banners, stamps), not goods on shelves | open | R3 | REAL-ORDERS | OPENED (downloaded and profiled here) | PAGE EXAMPLE shape only (a small shop with clock times); not a picking set |
| 235 | Bakery sales, 3 stores (Capacity Constrained Bakery Decision Intelligence) (`zenodo.org/records/24014716`) | CC BY 4.0 (Zenodo API) | 4.2 MB csv; 19,321 lines, 6,576 orders, 35 products; 2023-01-01 to 2024-12-31 (731 days) | yes (Order_ID, Product, Quantity) / yes: Hour and Time columns (8:47) | no | no | no | UNCLEAR: the record says transactions, but the file carries engineered columns (festival, weather, temperature, gender "Other" 7%) and at most 7 lines per order | open | R3 | UNCLEAR | OPENED (downloaded and profiled here) | CHECK BY HAND; a small-shop shape, 9 orders a day, 35 products |
| 236 | Women Clothing Ecommerce Sales Data (Shi Long Zhuang, Kaggle) (`kaggle.com/datasets/shilongzhuang/-women-clothing-ecommerce-sales-data`) | "Other (specified in description)"; the description names no terms: treat as no licence | 26 KB csv; about 531 lines in 273 orders; 2022-06-01 to 2022-09-30 | yes (order_id, sku, color, size, quantity) / "date and time of order" | no | no | no | real by the author: "sales data from my own e-commerce shop" | Kaggle login for the file; the page opens through a page reader | R3 | REAL-ORDERS | PAGE (read here; CSV unopened) | best small-shop file found, if the author allows it |
| 237 | eCommerce purchase history from a jewelry store (REES46 / Open CDP, Kechinov) (`kaggle.com/datasets/mkechinov/ecommerce-purchase-history-from-jewelry-store`) | "You can use this dataset for free. Just mention the source" (page text); Kaggle field: "Data files (c) Original Authors" | 13.6 MB csv; about 130,000 purchased products; 2018-12 to 2021-12 (Kaggle) / Nov 2018 to Nov 2020 (REES46 page) | yes (order id, product id, quantity) / to the second (UTC) | no | no | no | real: a medium online jewelry store | Kaggle login (rees46.com/en/datasets links to Kaggle) | R3 | REAL-ORDERS | PAGE (read here; CSV unopened) | page example if the terms are accepted: the best small-shop file with seconds-level times |
| 238 | The Bread Basket (Mittal, Kaggle) (`kaggle.com/datasets/mittalvasu95/the-bread-basket`) | CC0 (Kaggle field; the uploader may not own the data) | 976 KB csv; 20,507 rows, 9,684 transactions; from 2016-10-30 | yes (one row per item, no quantity) / minute (dd-mm-yyyy hh:mm) | no | no | no | claimed real, a bakery in Edinburgh; bread and coffee, not a picking domain | Kaggle login for the file | R3 | REAL-ORDERS | PAGE (read here; CSV unopened) | nothing for a warehouse |
| 239 | POS data from a supermarket: transactions and cashier operations (Antczak and Weron, Data 4(2) 67) (`mdpi.com/2306-5729/4/2/67 (supplement /s1)`) | CC BY-NC | 2.7 MB zip, 6 csv; 47,000 to 67,000 receipts per period; three periods of two weeks, 2017-2019 | receipts only (item count, no SKU) / to the second | no | no | cashier operator logs with times | real (a European grocery chain) | open, no login | R3 | REAL-OTHER | OPENED (a search agent downloaded the zip and read the headers) | nothing (no SKU) |
| 240 | Indonesia E-Commerce Sales and Shipping 2023-2025 (BakiTacos, Kaggle) (`kaggle.com/datasets/bakitacos/indonesia-e-commerce-sales-and-shipping-20232025`) | CC BY-SA 4.0 | 3.9 MB csv; over 20,000 rows; 2023-12 to 2025-11 | order level, no SKU / order time | no | no | no | claimed real, anonymised | Kaggle login | R3 | REAL-OTHER | PAGE (read here) | nothing (no SKU) |
| 241 | DataHive Amazon US orders sample (Hugging Face) (`huggingface.co/datasets/datahiveai/amazon-us-orders`) | cc-by-4.0 (card) | 242 KB csv sample; 2026-02 | yes (asin, quantity) from buyers / date only | no | no | no | real buyer-side purchase histories shared by users; not a shop | open | R3 | REAL-OTHER | OPENED (card and first row, by a search agent) | nothing |
| 242 | Rohlik orders forecasting (THULab copy) (`huggingface.co/datasets/THULab/rohlik_orders`) | "other" (follow the original source, a Kaggle competition) | 80 kB + 29 kB; 130,966 observations; not read | aggregate daily order counts per warehouse / day | no | no | no | real (a Czech online grocer), aggregate | open | R3 | AGG | OPENED (card only) | nothing |
| 243 | Aggregated daily sales of products, two supermarkets, western Parana (Perin et al.) (`doi:10.17632/48xv8626yv`) | Creative Commons terms (variant not read) | 14.4 MB zip; 2019-2024 | daily aggregate per product / day | no | no | no | real, aggregate | open | R3 | AGG | OPENED (page; files unopened) | nothing |
| 244 | Real scanner data on rice, sugar and milk (Bialek, Statistics Poland) (`zenodo.org/records/18342253`) | CC BY 4.0 | 913 KB csv, 8,090 rows; 2024-12 to 2026-01 | monthly aggregate by EAN / month | no | no | no | real, aggregate | open | R3 | AGG | OPENED (record, by a search agent) | nothing |
| 245 | Synthetic POS sales of 30 stores, Square export format (Mendeley) (`doi:10.17632/39xdjxgnmf`) | CC BY (presumed, not read) | 970,838 line items; 2024-2025 | yes (line items) / yes | no | no | no | SYNTHETIC ("fully synthetic") | open | R3 | SYNTHETIC | OPENED (page, by a search agent) | format reference only |
| 246 | weztcy/Warehouse-Product-Demand-and-Forecasting-Analysis (mirror of a Kaggle demand file) (`github.com/weztcy/Warehouse-Product-Demand-and-Forecasting-Analysis`) | repo MIT; the licence of the original data is unverified | raw csv 50.2 MB, 1,048,575 rows (not downloaded); derived SKU profile 181 KB; 2011-01-08 to 2017-01-09 | demand lines per SKU, warehouse and day (no order id) / day | no | no | no | looks real (anonymised ids, 2,160 SKUs, 4 warehouses); not verified against an original | open | R3 | REAL-ORDERS | OPENED (header range and the derived file, by a search agent) | SKU popularity / ABC only |
| 247 | margaritavit/min_order_picking_path (aircraft-maintenance pick slips) (`github.com/margaritavit/min_order_picking_path`) | MIT (LICENSE file read) | nodes.csv 576 KB, edges.csv 2.5 MB; 25,291 pick slips, 19,607 parts; 2023 (not stated) | pick-list contents only (no quantity) / no | no | no | no | probably real (skewed part frequencies, no generator); origin not stated | open | R3 | REAL-ORDERS | OPENED (downloaded by a search agent) | STRESS (pick-list shapes) |
| 248 | mercadolibre/challenge-sbpo-2025 (wave order picking challenge instances) (`github.com/mercadolibre/challenge-sbpo-2025`) | none | a: 2.1 MB, b: 10.3 MB, x: 16.2 MB; up to 68,000 orders; 2024-2025 | yes (order by item counts) / no | aisle membership only | no | no | unclear (may be derived from marketplace orders) | open | R3 | UNCLEAR | OPENED (one instance, by a search agent) | CHECK BY HAND |
| 249 | ezegrenat/shelf-selection-optimizer (backlog and rack-face stock) (`github.com/ezegrenat/shelf-selection-optimizer`) | none | data.zip 7.1 MB: backlog.json 390,855 order lines, 130,144 orders (3 lines median, 20% single), 59,589 SKUs, quantity always 1; stock.json 2,087 racks; one day, 2025-10-09 | yes (item, quantity, creation and due time to the microsecond) / yes (creation time, 28,800 distinct stamps) | yes (rack, face, level, position per SKU; no coordinates) | no | no | unclear: README says anonymised and realistic; lines are flat over the 24 hours (15,400 to 17,100 an hour), the top 10 SKUs hold 0.08% of the lines | open | R3 | UNCLEAR | OPENED here (2026-12-27) | NO (no licence; one day only; flat profile suggests it is generated or scaled) |
| 250 | TildaWi/fulfillment-layout-project (pick, receiving and location tables) (`github.com/TildaWi/fulfillment-layout-project`) | none | picking_1..5.csv 1 MB each; dc_locations 461 KB; no dates | yes / no | yes (65,856 location codes) | no | worker, product, quantity, location, task (no time) | SYNTHETIC-looking (invented products, 9,056 distinct locations in 9,056 rows, even staff shares) | open | R3 | SYNTHETIC | OPENED (three files, by a search agent) | schema example only |
| 251 | MYusril0354/storeman-performance-analysis (storemanpicking.sqlite) (`github.com/MYusril0354/storeman-performance-analysis`) | none | 274 KB sqlite; 2,000 rows; 2026-06-01 to 2026-06-18 | yes (one line per order) / assign, start and end time | rack location | no | yes (4 pickers, start and end) | SYNTHETIC (6 SKUs, even shares) | open | R3 | SYNTHETIC | OPENED (by a search agent) | schema example only |
| 252 | A.Iwaniuk/order-picking (a picker's own diary, GitLab) (`gitlab.com/A.Iwaniuk/order-picking`) | none | 721 B, 69 lines; 2021-12 to 2022-01 | no / day | no | no | daily speed, hall and hours of one person | real (one worker's notes) | open | R3 | REAL-OTHER | OPENED (by a search agent) | nothing |
| 253 | johanoxenstierna: L09_251, L40_266, 22_benchmarkingSLAP (instances and generator) (`github.com/johanoxenstierna/L09_251`) | none | L09_251 about 650 MB (269 instances); 2022 | yes (generated) / no | yes | yes | no | GENERATED (same generator as L17_533, which carries a randomSeed) | open | R3 | SYNTHETIC | PAGE (README; trees not opened) | nothing |
| 254 | Other benchmark repos: yue957/iop-vrp-benchmark-instances, Julie-buct/Instances-CASE, mzq11302/Multiobj_pick-to-parts_Optimiz_EJOR, smaghsoudi93/Joint-Picking-and-Replenishment-Considering-Split-Orders-in-RMFS, Sasanm88/DRL-Order-Picking, ahmetbengoz/chr-op-alns, hieunguyen-cyber/Order-Picking-up-route-in-Warehouse-Large-Size (`github.com (names in the title)`) | mixed: MIT, Apache-2.0, none | small; 2021-2025 | yes / no | yes | yes | no | SYNTHETIC or generated (READMEs) | open | R3 | SYNTHETIC | PAGE (READMEs by a search agent) | nothing |
| 255 | RiRiShun Logistics (Haier) data, MSOM 2021 Data-Driven Research Challenge (Guo, Yu, Allon, Wang, Zhang) (`doi:10.1287/msom.2021.0994`) | not found; INFORMS returned HTTP 403 for the supplement page | about 14 million orders, about 18,000 SKUs, 103 warehouses (abstract); not stated | yes (per the abstract) / unconfirmed | no | no | no | real (home-appliance logistics, China) | INFORMS supplement page; membership or terms click-through possible (unverified) | R3 | REAL-ORDERS | PAGE (abstract read; supplement not reachable) | OWNER: open it in a browser |
| 256 | Gwangju Metro stores in/out ledger (data.go.kr 15168996) (`data.go.kr/data/15168996/fileData.do`) | 이용허락범위 제한 없음 (page) | csv; registered 2026-10; one-off | stock movements (no customer orders) / day | location number column | no | no | real (a public body) | file download button (the portal shows a captcha for repeated downloads) | R3 | REAL-OTHER | OPENED (page and its column table; file not downloaded) | nothing for orders |
| 257 | Fast and Faultless? Quantity and quality feedback in order picking (de Vries, Zhang, de Koster, Liu) (`doi:10.17026/dans-zck-2ctz`) | CC BY 4.0 (B2FIND metadata) | 4 files, 18 to 111 KB; 2023 | no / no | no | no | per-worker pick performance in two lab experiments | real people in a lab, not a warehouse | open | R3 | REAL-LAB | PAGE (catalogue record only) | nothing |
| 258 | Cainiao LaDe last-mile delivery dataset (`huggingface.co/datasets/Cainiao-AI/LaDe`) | not read | 10.7 million packages; 6 months | package pick-up and delivery / times and GPS | no | no | no | real (last mile, not warehouse) | open | R3 | REAL-OTHER | PAGE (not opened) | nothing |
| 259 | Hubei registry: warehouse intelligent pick-path optimisation data set (Bestore / 良品铺子) (`selectdataset.com/dataset/fb29a270c662f7db5455db27ebfb00cf/`) | not stated | claims 32 million records; claims weekly updates | claims yes / claims yes | claims shelf coordinates | claims layout | claims picker efficiency | unconfirmed (registrant statement) | registry notice; no download seen | R3 | UNCLEAR | PAGE (listing read by a search agent) | NOT REACHABLE |
| 260 | Thammasat theses 10.14457/tu.the.2025.897 (barcode picking case study) and 2025.915 (distance-optimised storage) (`doi:10.14457/tu.the.2025.897`) | not checked | not checked; 2025 | unknown / unknown | unknown | unknown | unknown | case-study theses; probably small crews; no dataset known | unknown | R3 | UNCLEAR | PAGE (DataCite record only) | nothing until opened |
| 261 | Looked at and set aside (Zenodo, this round): 14826357 Cartonization Dataset for E-Commerce Warehousing (CC BY 4.0, 12.9 MB xlsx, compiled from Shopify, Amazon and papers; no order lines confirmed); 21817919 Fashion E-Commerce Customer Dataset (synthetic, restricted); 14513613 intralogistics requirements (documents); 24211591 and 24756466 (robot scheduling simulation data); 22799027 STRIPES (synthetic images); 18607431 (training-system study); 23616086, 21977764 (synthetic) (`zenodo.org/records/14826357 (and the others by number in the name)`) | mostly CC BY 4.0 | small to 13 MB; 2021-2026 | not confirmed for any / no | no | no | no | synthetic, documents or not warehouse data | open | R3 | GROUP | API (records read here) | nothing |
| 262 | Looked at and set aside (Hugging Face and Kaggle names, by a search agent): HF electricsheepafrica/warehouse-inventory-management, rishirajpathak/warehouse-inventory-management, EnRaoufi/warehouse-inventory-stratified-sample, igor-omelchuk-wms/sku-palletization-matrix, Closen/e-commerce_orders, sanadf234/SMEs-Orders, johnathansmith/warehousedataset, pytorch-lifestream/retailhero-uplift (X5 loyalty purchases, 609 MB, licence unknown), THULab/rohlik_orders, Yaopeng12138/inventory_control_benchmark_instances; Kaggle ruthbbuan/e-commerce-sales-and-operations, masaud1/store-sales-data-analysis, halaturkialotaibi/shoe-store-sales-performance-data, ashokt03/adidas-dataset, limjeongeun/synthetic-u-s-e-commerce-dataset-1m-orders, abhaygupta619/swiggy-warehouse-level-picklist-optimization (a copy of Swiggy), and about 15 more (`huggingface.co/datasets and kaggle.com/datasets (names in the title)`) | mixed | small to 600 MB; 2020-2026 | mostly yes (synthetic) / mostly no | no | no | no | synthetic, simulated, aggregate or robot data | open or login | R3 | GROUP | PAGE (cards and snippets read by a search agent) | nothing |
| 263 | Fashion E-Commerce Basket Dataset: 360,032 orders from an online retailer in Turkiye (Zenodo) (`doi:10.5281/zenodo.24841535 (record 24841536)`) | CC BY 4.0 (Zenodo API) | 937,782 sales rows (one row per unit), 789,560 order lines, 360,032 orders, 13,202 product codes; sales_lines.csv 60.8 MB; 2025-01-01 to 2026-07-31 (577 days) | yes (order id, product code, units, day) / day only, no clock time | no | no | no | presented as an online retailer by its README; real by the shape of its numbers (57% one-line orders, top 20% of products hold 71% of lines, day volume 484 to 3,636 lines), not confirmed: the README says the article is cited in the record, but the record names none | open | R4 | REAL-ORDERS | OPENED (files read here) | PAGE EXAMPLE alternative to UCI: engine-sized (median day 1,312 lines, 1,570 units, 1.19 units per line); no clock time; rows are single units, joined to lines here; not checked whether the reader takes day-only dates |
| 264 | Fortune Buana Ban: tire retailer and workshop POS line items (figshare) (`doi:10.6084/m9.figshare.35139775`) | CC BY 4.0 (README and DataCite; figshare API field empty) | 6,663 lines (data rows counted by a CSV reader and by newlines) in 2,889 invoices, 502 items; the README says 7,138 rows and 2,906 invoices; 695 KB; 2026-04-01 to 2026-10-31 (213 days) | yes (invoice, item name, quantity, day, revenue) / day only | no | no | no | real small shop (Accurate POS export, Indonesia; licence plates masked) | open | R4 | REAL-ORDERS | OPENED (files read here) | SMALL SHOP example: median day 31 lines, 14 invoices, 15 items; includes workshop services; day only, no clock time |
| 265 | Edja Corner neighbourhood store: product-level sales totals (figshare) (`doi:10.6084/m9.figshare.35356516`) | not read (figshare API field empty) | 5,870 product rows, 155,600 units; 458 KB; 2026-06-27 to 2026-11-27 | no (totals per product) / no | no | no | no | real small store (cashier report) | open | R4 | AGG | API (record and README text read here; file not downloaded) | nothing: no order lines |
| 266 | PLOS ONE storage location optimisation data (fabric warehouse; figshare 35347872, s001.zip) (`doi:10.6084/m9.figshare.35347872`) | CC BY 4.0 (figshare API); the paper says data and code are public on GitHub and in the supporting files | order data.xlsx 6,038 orders, 42,343 lines, 48 days; SKU location file 4,000 SKUs; 6.3 MB zip with code; 2025-01-01 to 2025-12-15 (days 1, 5, 10, 15 of months only) | yes (order number, date, time of day, SKU list, quantities) / yes (minute) | yes (location code and Manhattan distance per SKU; all 42,343 lines have one after the 4-digit SKU codes are padded with zeros; no coordinates) | no | no | the paper (PLOS ONE pone.0364405) calls it historical orders of a fabric warehouse (orders on the 1st, 5th, 10th and 15th of each month); the shape is unusual: 5 to 9 lines per order in equal shares, top 10 SKUs hold 0.6% of lines, flat hours with two spikes. Real not confirmed | open | R4 | UNCLEAR | OPENED (files read here) | a (b) candidate beside the Saci sample: orders with a minute time, quantity in rolls and a location per SKU, CC BY 4.0; origin of the numbers unconfirmed |
| 267 | City of Austin purchase order lines, commodity and goods (open data portal 3ebq-e9iz) (`datahub.austintexas.gov/resource/3ebq-e9iz`) | city open data (no licence field; terms of the portal) | 324,415 lines, 169,591 purchase orders, 11,099 commodity codes; 118 MB; 2009-10-01 to 2026-11-30 (4,474 days) | yes (PO number, commodity code, quantity, unit price, vendor) / day only | no | no | no | real city purchasing (buying, not picking) | open | R4 | REAL-OTHER | OPENED (file read here) | order-file shape from a real organisation: median day 66 lines, 34 POs; quantities vary from 1 to millions; not a pick file |
| 268 | City and School Department purchase orders, Providence RI (portal 425y-pm5m) (`data.providenceri.gov/resource/425y-pm5m`) | city open data (no licence field) | 49.8 MB; PO number, line number, free-text description, quantity, unit price; FY2020 onwards | partial (PO and line, free text instead of an item code, many services) / day only | no | no | no | real city purchasing | open | R4 | REAL-OTHER | OPENED (first rows only; not profiled) | nothing: free-text lines |
| 269 | Virginia eVA procurement data FY2016-FY2027 (Zenodo 24709911) (`doi:10.5281/zenodo.24709911 (record 24709912)`) | public domain per the record (government data) | about 20.1 million PO lines in 12 CSV files, about 1 GB each, 44 columns; 2016 to 2027 | partial (order number, item description, NIGP code, ordered date, line total; no quantity column listed) / day only | no | no | no | real state purchasing | open | R4 | REAL-OTHER | API (record read here; files not downloaded: 11 GB) | nothing: no quantity |
| 270 | Anonymous Transactional Dataset: F&B MSME, Indonesia (Mendeley kcgf45y24m) (`doi:10.17632/kcgf45y24m.2`) | CC BY 4.0 (Mendeley API) | Transactions.csv 5.4 MB, Products.csv 15 KB; 2025-01 to 2025-09 | yes per the page (sales transactions and product metadata) / unknown | no | no | no | real small food and beverage business (POS) | blocked for scripts (Cloudflare challenge on the file server, HTTP 403 here; the page opens), not downloaded | R4 | REAL-ORDERS | API (record read here; files not opened) | a small shop with a POS export: ask the owner to download in a browser |
| 271 | IRPD: Indonesian retail pharmacy sales and stock transaction dataset 2023-2025 (Mendeley w6zjtdjk9m) (`doi:10.17632/w6zjtdjk9m.3`) | CC BY 4.0 (Mendeley API) | sales 649,656 rows (35 columns), stock movements 804,027 rows (15 columns); 85.6 MB zip; 2023-01-02 to 2025-12-31 | yes per the page (sales lines and stock movements from the POS) / unknown (see README) | no | no | partial (stock movements: purchase, sale, transfer) | real pharmacy, Central Java (POS export) | blocked for scripts (Cloudflare challenge on the file server, HTTP 403 here; the page opens), not downloaded | R4 | REAL-ORDERS | API (record read here; files not opened) | a real small-business sales and stock-movement log: ask the owner to download in a browser |
| 272 | Retail sales dataset of a pharmacy in Indonesia (Mendeley 2ym7v78wtd) (`doi:10.17632/2ym7v78wtd.1`) | CC BY 4.0 (Mendeley API) | sales.zip 8.6 MB; tables ms_products, ms_sales, det_sales; 2022 (period not stated) | yes per the page (sales and sales details) / unknown | no | no | no | real pharmacy database extract | blocked for scripts (Cloudflare challenge on the file server, HTTP 403 here; the page opens), not downloaded | R4 | REAL-ORDERS | API (record read here; files not opened) | a second small-shop file for a browser download |
| 273 | Data and code for multi-robot order-picking scheduling via graph neural networks (Zenodo 24548376) (`doi:10.5281/zenodo.24548376 (record 24548377)`) | CC BY 4.0 (Zenodo API) | dataset.zip 1.4 MB; 2026 | instances for scheduling / no | instances | no | no | instances (simulated, not read) | open | R4 | SYNTHETIC | API (record read here; zip not opened) | nothing |
| 274 | Synthetic datasets for the source order picking problem (Ozden, Smith, Gue; Zenodo 17989935) (`doi:10.5281/zenodo.17989935`) | CC BY 4.0 (DataCite) | not read; 2025 | instances / no | no | no | no | synthetic by its title | open | R4 | SYNTHETIC | title and licence read through DataCite only | nothing |
| 275 | Looked at and set aside in round 5 (by name or after a first look) (`github.com, datahub portals, DataCite, figshare, Mendeley (names in the note)`) | mixed | small; 2020-2026 | no / no | no | no | no | mixed | open | R4 | GROUP | mixed: titles and first rows only | nothing. Set aside: GitHub repositories found by about 80 repository searches that only hold code, tutorials or copies of known sets (Olist, UCI Online Retail II, DataCo, Superstore, Kaggle sales sample, shopifypartners/product-csvs: product lists, not orders; weztcy mirror and margaritavit already listed); Austin-style purchase-order portals of Baton Rouge, Fulton County, Los Angeles and San Francisco (same shape as Austin, not opened); library loans (Seattle, Milan, Wyndham, Barnet: one item and a time, no shelf mark, quantity always 1); NHS Secondary Care Medicines Data (trust and month totals); household-appliance spare-parts demand (yearly); synthetic aviation spare-parts panels (Mendeley htn863826t, Zenodo 20551017 and 20405841); Mendeley 39xdjxgnmf (synthetic POS rows in Square format: useful for testing the reader, not data); figshare 35384791 and 35139976 (PT BTM: 77 B2B transactions); DataCite names of Kaggle sets (kaggle/dsv/16742155, 15999182, 19023935, 21303426): not opened, Kaggle was not used |
| 276 | Seattle Public Library checkouts, physical items (open data portal 5src-czff) (`data.seattle.gov/resource/5src-czff`) | public domain (portal field PUBLIC_DOMAIN) | one row per checkout: item barcode, item type, collection, call number, checkout time; one month (2026-07) read here: 291,434 rows, 252,922 items, 88,244 call numbers; the log runs from 2005; 2005-04 to 2026-09 (updated) | partial (an item and a time per row; no order id, quantity always 1) / yes (minute) | partial (the call number is a shelf mark, not a coordinate) | no | no | real library (renewals excluded) | open | R4 | REAL-OTHER | OPENED (one month read here) | a time-of-day demand curve and an item-to-shelf-mark list: 9,757 checkouts a day, clock to the minute; no worker, no order |
| 277 | Order-Fulfillment.xlsx (GitHub gul-e-hasnain/Order-Fulfillment-dataset) (`github.com/gul-e-hasnain/Order-Fulfillment-dataset`) | none | 2 MB xlsx, 18,820 rows (first sheet); columns include receiver name, phone number and address; not stated | partial (order number, item, quantity column empty in the first rows, price, status) / no | no | no | no | a Pakistani online shop by its look; real people named in it | open | R4 | UNCLEAR | OPENED (first rows only; not profiled on purpose) | DO NOT USE: it holds real customers names, phone numbers and addresses without any anonymisation or licence |

## What was searched, and how far

Search A was run in three rounds (six searchers in parallel, two more on the unfinished sources, one on Asian portals, Korean gaps and cited-by); each kept a log, and counts are results looked at, rounded. Search B was a separate run. The round after the merge is called **round 4** (`R3` in the CSV column `found_by` means found after both searches, in round 4; `R4`, in round 5). English everywhere; Korean,
Chinese, Japanese, German, Spanish and Portuguese where the source has such content; French and Italian once each.
In search A nothing was downloaded by the searchers and no one logged in; every download from it was done and read here. In round 4 my four agents downloaded small public files into their own folders (the Saci gist, a SQLite file, a POS set, GitHub CSVs); nobody logged in and nothing was bypassed. "Stop" says whether two
further searches brought nothing new.

**Stop rule not met** (it needs two further searches with nothing new), after round 5: Kaggle (its name list needs an account; pages were
read in round 4 through a third-party page reader, Exa; it was not used again in round 5 and is not extended without your
agreement), the JavaScript-only portals (the Asian ones in the round 5 lines below; also DataON, the Seoul and Gyeonggi result lists and the Shanghai, Zhejiang, Guizhou, Shenzhen and Beijing portals, not retried), Gitee and Codeberg (blocked), Harvard
Dataverse (blocked), GitHub code search (login only) and cited-by tracing (OpenAlex answered 429 after 26 queries and will
not answer before about 11:10 UTC on 2026-12-27; done for 5 of 11 anchors: footwear 16 citers, DaRA 2, Zenodo 14211836 0,
KIT 0, Pet Company X 0; of the two citing papers one is closed and the other, found through Semantic Scholar, is paywalled and uses four datasets of its own, see the round 5 table). Still
open from search A and not repeated: movingai map names, the Mendeley file lists (the file server blocks scripts), Heywhale,
AI Studio, DataFountain, Huawei Cloud, CNKI, SIGNATE, Nishika, AI Hub and Hong Kong (the old table below marks them no), and the cited-by tracing of Henn
and Waescher (100 of 210 citers read) and Valle (100 of 166). **Met in round 5:** GitHub in English (62 repository searches in four
rounds, the last two rounds with no new data set), DataCite beyond page 1, B2FIND, and one round on small and boring sources.
Chinese, Japanese and German coverage on GitHub is thin. Round 4 found **no paper that releases a real pick log**. A page read by an agent says PAGE in the table; one opened here says OPENED.

**Round 4 (2026-12-27): four search agents and my own queries.** Counts are queries run and results looked at; "new" is
datasets not already in the table.

| Source | Search words | Looked at | New | Stop met |
|---|---|---|---|---|
| Zenodo API (me) | 22 queries: "order picking", "order lines" warehouse, "pick list", "storage location assignment", "fulfillment center", "distribution center", "e-commerce" orders SKU, retail transactions basket, slotting, batching, WMS, Kommissionierung, preparación de pedidos, separação de pedidos | 6 quoted queries ended with 0 to 16 hits; loose ones return 14,000 to 400,000 hits, 25 per page, 50 looked at | printing shop, bakery, concept-record duplicates | yes for quoted; the loose search never ends |
| DataCite (me) | 4 queries (warehouse order picking, order picking SKU orders, e-commerce orders warehouse data, pick list warehouse) | 56 | none | yes |
| Hugging Face, OpenML, data.world, Papers with Code, AWS Open Data (agent) | 53 queries: warehouse, order picking, picklist, WMS, fulfillment, order lines, SKU, inventory movements, slotting, bin location, wholesale orders, shopify, and three language words | the last 14 gave nothing | 7 leads, mostly synthetic; names set aside are in row 262 | yes for Hugging Face; one search each for the others |
| Kaggle (agent, through a page reader) | targeted queries and pages in English | about 40 pages | women's clothing, REES46 jewelry, Bread Basket, Indonesia set | **no** |
| GitHub, GitLab, Gitee, Codeberg (agent) | 54 GitHub, 6 GitLab, 5 Gitee, 2 Codeberg queries (order picking, picklist, warehouse orders csv, slotting, WMS sample data, ...); Korean and Chinese terms | about 15 each | 7 leads (the demand mirror, pick slips, SBPO 2025, a shelf-selection repo, two small samples, a diary) | **no** for English; Gitee and Codeberg blocked |
| Papers (agent) | about 60 queries: Data in Brief, competition sources, Stellenbosch, Oxenstierna, data papers in zh, ko, pt, de | 10 each | the Stellenbosch pair (unopened), the bakery record | Data in Brief and competitions yes; **cited-by no** |
| National portals (agent) | about 50 web searches, 35 API calls and 30 fetches in Korean, Japanese, Chinese, German, Portuguese and Spanish | | RiRiShun / Haier, data.go.kr ledgers, DANS lab set, LaDe | Korea, Japan, China, DE, PT yes; **JavaScript-only portals no** |

**Round 5 (2026-12-27, evening): what was open without an account.** Not used: Kaggle, a page reader, any login, form or e-mail,
anything behind a browser challenge.

| Source | Search words | Looked at | New | Stop met |
|---|---|---|---|---|
| GitHub repository search (API, no login; about 62 queries in four rounds) | round 1: orders export csv sample, shopify orders export sample data, packing slip orders csv, pick ticket warehouse csv, shipstation export orders, order lines csv warehouse, WMS dump csv orders, warehouse orders dataset kaggle mirror, fulfillment orders csv dataset, 3PL order data sample (11); round 2: order picking dataset, picking list csv, orders.csv warehouse, order_lines.csv, packing slips, shipstation, woocommerce orders export, magento orders export csv, stock movements csv sample, warehouse transactions dataset, sku orders dataset (15); round 3: topic filters (order-picking, wms, 3pl, order-batching, ...) and "real warehouse data orders SKU quantity timestamp", "pick and pack data", "wave picking data", "goods issue SAP export dataset", "outbound orders dataset" (24); round 4: readme and file-name words (sku quantity order_id, pick_id, stock_movements, goods receipt goods issue, packing list, data folder orders.csv, ...) (12) | about 30 each; 110 passed a keyword filter and were read by title and description | no new data set. Opened: SmartWMS (already in the table), `kevinbao-dev/ecommerce-dbt-warehouse` (UCI Online Retail copy), `alishapathan09` SAP-DataSet.xlsx (30 invented master-data rows), `gul-e-hasnain/Order-Fulfillment-dataset` (real customers' names, phones and addresses, not used). Kaggle copies seen by name only, data licence unverified: Amazon India sales (129K orders), Vrinda clothing orders, Dekoruma, Superstore, Olist and DataCo analysis repositories | yes by the rule (rounds 3 and 4 gave nothing new). **Weak:** 7 of round 4's 12 queries returned zero hits, the others were cut at 30 of up to 390,000; one round-1 query was lost to a rate limit and not rerun; repository search matches descriptions and topics, not file names, and file-name search is code search, which needs a login |
| Stellenbosch sets A and B (`scholar.sun.ac.za`) | handles 10019.1/86143 and 86153, page and API | 3 URLs, 25 s each | nothing | **no**: timed out again (7 tries in all); blocker: the server does not answer from here |
| The two citing papers | Sustainability 18(13):6618 (opened) and the ETFA 2026 swarm paper | 1 page, 4 searches | none: the AGV paper builds its benchmark from the footwear set and shares its data on request; the ETFA paper ("Swarm Intelligence for Ergonomic Storage Location Assignment", 10.1109/ETFA68377.2026.11725164, found through Semantic Scholar's citation list of the footwear paper: 9 citers, all unopened except the two) is paywalled; its abstract names four high-density kitting datasets of 100 to 300 SKUs, two of which copy the footwear SKU count and ergonomic zones: not a public dataset | both closed; Semantic Scholar answered the footwear list once and then 429 for every other anchor; the other eight citers of the footwear paper (2026) were not opened |
| DataCite beyond page 1 | titles with warehouse, order picking, e-commerce orders, order lines, inventory transactions, basket, sales transactions; descriptions with "order lines", "pick list" (9 queries, up to 3 pages of 100) | about 200 | the Turkish fashion retailer, three figshare shops (tire shop, Edja Corner, PT BTM), the PLOS ONE fabric set, city purchasing sets, four Kaggle names (not opened) | yes (the last pages added only noise) |
| B2FIND (pages to the end) | order picking warehouse; warehouse orders sku; retail sales transactions; e-commerce orders; inventory stock movements; logistics orders shipments | 2, 0, 2, 80, and the others a few: survey archives (Eurobarometer, ifo) | none (KIT and Hamburg, already listed) | yes |
| J-STAGE (article search API, `api.jstage.jst.go.jp`) | ピッキング 倉庫, オーダーピッキング, 出荷実績 データ 公開, 倉庫 作業 実データ (2 pages each) | 111 titles | none releases a dataset by its title | yes (papers, not data) |
| figshare API | point of sale transactions; sales transactions invoice line items; store inventory stock issue records; order picking warehouse data; e-commerce orders dataset | about 40 | tire shop, Edja Corner, PLOS fabric set | yes |
| Mendeley Data (public API, and web search for names) | food and beverage MSME POS, pharmacy sales Indonesia | 6 records | F&B MSME (kcgf45y24m), pharmacy IRPD (w6zjtdjk9m), pharmacy (2ym7v78wtd): all three **blocked** by the Cloudflare challenge on the file server (HTTP 403), not downloaded | blocked; stopped |
| Small and boring sources, one round | hospital store-room issues; food bank distribution; city stores and purchase orders; spare-part depots and military surplus; library loans with shelf marks; school and central medical stores; small-business POS invoices | 7 web searches | city purchase-order lines (Austin opened, Providence first rows, Virginia eVA 20 million lines recorded); NHS medicines issues (trust and month totals only); Seattle library checkouts (opened, one month: item, call number, minute; no order, no worker; a row now), NLS library loans (the page answered 403 from CloudFront; not opened); nothing from hospitals, food banks, depots or military surplus with item, quantity and a time | yes, one round as asked |
| Asian portals that answer without a login | data.go.jp, data.gov.tw, data.gov.hk, data.gov.sg, dados.gov.br, datos.gob.es, SIGNATE, Tianchi, Heywhale, AI Studio, DataFountain, AI Hub, Nishika, CNKI | 15 requests | nothing | one line each below |

What each Asian portal did when asked (the addresses are the ones I tried; where they failed, the portal may still work in a browser):
**J-STAGE** (its article search API answered: 4 queries, 111 titles, none says it releases data; the earlier address `j-stage.jst.go.jp` did not resolve, `jstage.jst.go.jp` does);
**data.go.jp** (the search page runs in the browser's script and its API returns all 18,979 datasets for every query, so the word is ignored);
**data.gov.tw** (the search page loads and says "No data" without script; the API answered only POST and I did not find the fields, so not searched);
**data.gov.hk** (the home page loads; the search address I guessed answered 404; not searched); **data.gov.sg** (the home and collections API load; the search address I guessed answered 404; not searched);
**dados.gov.br** and **datos.gob.es** (the pages answer but hold no result list without script); **SIGNATE** (the competitions page loads with no logistics word in it; not searched further);
**DataFountain, Nishika** (the home pages load, the addresses I guessed for search answered 404 or did not resolve; not searched); **Tianchi, Heywhale, AI Studio** (script shells, no text);
**CNKI** (no answer); **AI Hub** (registration). None of these was blocked by a login that I tested: the ones I did not search are not searched, not proven empty.

The older tables follow unchanged.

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
| Cited-by (OpenAlex, Semantic Scholar, Crossref) | footwear paper (16 citers), LARa (15), KIT, SLAPRP, CorVS (0) | listed only | no new picking dataset | **partly**: two citing papers not opened; Henn-Waescher, Valle and UCI II done in the evening of 2026-12-27 with a data-word filter, nothing new (see the note after the first table) |
| Korean sources | data.go.kr, AI Hub, idx.or.kr, DACON, DataON, KOTI/KLNET/KTDB, Seoul/Gyeonggi, company programs, university repositories; Korean and English | about 220 | one lead: ECGLS extracts on idx.or.kr (paid, columns unknown); CJ challenge data not public | DataON, KOTI/KLNET, DACON, company programs, university repositories yes; **data.go.kr, AI Hub, idx.or.kr, Kaggle no** |
| Chinese and Japanese sources | Tianchi, Heywhale, AI Studio, DataFountain, Huawei Cloud, ScienceDB, CNKI, IDR/NII, SIGNATE, Nishika, AIST, Frameworx, Taiwan, Hong Kong | about 270 | AIST PDR/xDR (access pass), Frameworx (withdrawn), ScienceDB (synthetic) | AIST, Tianchi yes; **Heywhale, AI Studio, DataFountain, Huawei, CNKI, SIGNATE, Nishika, Hong Kong no** |
| German, Spanish, Portuguese, French, Italian | 34 searches (Kommissionierung, preparacion de pedidos, separacao de pedidos, ...) incl. DaRUS, RADAR4KIT, mediaTUM, TUdatalib, dados.gov.br, Brazilian and Portuguese university repositories | about 10 each | KIT, Hamburg, Soto-Pinedo, Olist | de, es, pt yes; fr and it one search each |

| A's third round: Tianchi, Heywhale, AI Studio, DataFountain, Huawei Cloud, CNKI, ScienceDB, PKU ORD, data.gov.hk, data.gov.tw, SIGNATE, Nishika, AIST, NII IDR, MLIT, METI, e-Stat, Japanese corporates, JD/Cainiao/SF/Meituan | 仓储 拣选 订单 货位 库存 SKU 出库; 物流 倉庫 ピッキング 在庫 受注 出荷; 5 to 6 queries each | about 120 | OpenPack (packing only), Cainiao MSOM (closed), two small Chinese GitHub samples, Chinese-author Mendeley sets | yes for the open-data hubs; **no** for the JavaScript-only portals listed above |
| A's third round: data.go.kr, idx.or.kr, AI Hub, KISTI, Korean contests | 피킹 물류센터 WMS 로케이션 풀필먼트 출고 입출고 | about 45 | inbound-only and flow sets (강원랜드, 수협, 소방안전원); ECGLS pages show metadata only, no columns, paid or by inquiry | yes (last 3 lists empty); bigdata-dx.kr did not resolve |
| A's third round: INFORMS RAS, Edelman, EURO, ROADEF, ICAPS and MAPF, Amazon, Flipkart, Ocado, Zindi, AIcrowd, DrivenData | each name | about 40 | MAPD benchmark sets (synthetic) | yes, except movingai |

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
- Records marked PAGE or API from search A's third round (B2B-Parts-Rec, MAPD sets, Amazon Bin Image, the two Chinese GitHub samples, Korean data.go.kr sets): metadata only. The agent's Zenodo numbers 20159707 and 4677293 did not resolve here (20159708 is the MAPD record already listed).
- **Stellenbosch picking line sets A and B**: not read; the pages timed out seven times here and are known only from archive snapshots.
- Round 5: the Turkish fashion retailer is a real retailer by its README and by the shape of its numbers (not by anything checked outside); no clock time. The tire shop file has fewer rows than its README says. The three Mendeley sets (IRPD, F&B MSME, pharmacy) were not opened. The ETFA 2026 swarm paper (second citing paper) was not identified. The fabric set's "generated" is a finding from the file's statistics, not from its authors.
- **Oxenstierna L17_533** was opened: generated, no licence; closed.
- Where Saci's `picking-route` sample and the gist come from (likely real, unconfirmed); the licence of the gist.
- DataCo (file server blocked); the licence of OTEB (derived from Olist, so CC BY-NC-SA applies if either claim is right).
- Round-4 leads not opened: the demand mirror (data licence unverified), SBPO 2025
  instances (no licence), the data.go.kr ledgers and the DANS lab set (CC BY 4.0).
- Everything read from Kaggle (REES46 jewelry, women's clothing, Bread Basket, Indonesia): through a third-party page reader, not
  from the files. UCI figures are for sheet 1 only. Zenodo 14211836 "generated" is a finding from the file's statistics, not
  something its author said.

## Decisions for the maintainer

1. **Logins and approvals:** the ten lines in [What needs your account or your browser](#what-needs-your-account-or-your-browser).
   Two are worth a minute each: the REES46 jewelry file on Kaggle (job 1) and access to the Hugging Face Villanova movements
   (job 3). Also say whether the Kaggle pages may keep being read through a page reader.
2. **Terms to ask for:** the questions to authors in the same section (warehouse-science.com, the author of Zenodo 14211836,
   Samir Saci, the women's clothing author, the pick-log authors).
3. **XLSX and the size limit: settled.** `people` cuts a whole file to days itself (`splitDays`) and answers a normal day and the busiest
   day the engine takes; the limit counts rows (visits), not units.
4. **Quantity as units: settled.** A row is one visit; further units cost 0.9 s each (`unitSec` changes it). The Georgia Tech log is
   no longer refused for its units; it is refused only when a day has more than 50,000 rows.
5. **A one-day file with dates up to 12** (`01/10/2017`) is refused: day first and month first cannot be told apart. `dateOrder`
   (`"dmy"` or `"mdy"`) is now in the schemas of `people`, `why` and `check_orders`. A 12-hour clock (AM/PM) is common in US files, but
   also in Australia and India; reading AM/PM with slashes as month first would be a guess and was not made.
6. **The test partition and simulators.** `node lab/test/test_lab.js orders` ran four tests, one of them a `run` with `jobs: 4`
   (up to four simulator processes); it was run sequentially, never alongside another.
