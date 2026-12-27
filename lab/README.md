# Warehouse lab

Ask "what if" about a picking warehouse, on your own computer: run your orders, compare settings, see why pickers
waited, and keep every result so it can be repeated. It drives the simulator in this repository; nothing is sent
anywhere.

Not a programmer? Give an AI agent a sentence from the recipes: [English](recipes/en.md) · [한국어](recipes/ko.md).

## How many pickers do I need?

```bash
node lab/cli.js people lab/samples/people/webshop.csv              # a made-up web shop, to see an answer (about 30 s)
node lab/cli.js people my_orders.csv                         # your own file; nothing else needed, not even npm install
node lab/cli.js people my_orders.csv --deadline 11:30        # the smallest crew that has every order packed by 11:30
node lab/cli.js people my_orders.csv --start 08:00 --packers 3 --maxPickers 6 --seeds 1,2,3,4,5
```

It answers in one or two sentences, then a table (pickers, packers, last pick, last order packed, range over tries, time saved by
the last picker added, share of time waiting in aisles), what limits the finish, runs that went wrong, and what was assumed. For
`src/ask/examples/footwear-2023-01-12.csv`:

```
3 pickers and 2 packers are enough: the last order is packed at 12:24 (12:17 to 12:32 over 3 tries). A fourth picker would save 5 min, which is little (under 14 min). The earliest finish tried is at 12:02, with 8 pickers and 8 packers (one try).

49 orders come in together at 11:30, and the last of them waits 35 min for a free picker. Even 8 pickers and 2 packers finish only 3 min earlier.
```

- **Finished** means the last order is packed: a picked order still waiting at packing is not done for the customer.
- **Stock is not your problem here**: every product ordered is on its pick shelf in the ordered quantity from the start,
  nothing is refilled or received, and no reach truck drives (the engine setting `rules.stockRule: "enough"` with
  `forklifts: 0`, which any trial can use). The record is the shelf: no pick goes unrecorded and no phantom stock is
  counted, so no order is held at packing for a record error (`docs/design/unpacked-orders.md`); wrong scans and the
  like still cost their time. A record's `orderOutcome` names every order that was not packed, and why. If more than 2 % of picks still find no stock on any try, the answer gives
  no time and says why.
- **A row is one visit**: a row of quantity 12 is one walk, search, scan and confirmation, then 0.9 s for each further
  unit (measured on a real pick log for loose pieces, `docs/data/unit-time.md`; `--unitSec 4.3` for whole cases or
  bulky goods, 0 to 5 s). Every unit is still picked, put in the tote and packed. A trip takes at most 27 units and 8
  orders (the model's trolley). The engine setting is `rules.lineRule: "visit"` with `unitSec`; `tripUnits` and
  `tripVisits` cap a trip further.
- **How many of your typical item fit in a shoe box?** `--perShoeBox 4` (the why tool takes it too): 0.5 when an item
  takes two places, or a whole number 1 to 24; 1 when not given, and the answer says so. The trolley has 27 shoe-box
  places (33 x 20 x 12 cm) in 9 totes of 4, so a trip takes 27 x perShoeBox pieces; parcels and cartons hold the same
  multiple (engine settings `rules.unitsPerBox` and `rules.cartonRule: "space"`, fixed at reset). A trip ends at 24 shoe
  boxes' worth of orders, 30 min of them, or a full trolley (8 orders), whichever is first.
- **With a deadline** it names the smallest crew that meets it on every try. **Without one**, the crew after which one
  more picker saves little: under 5 min, or under 5 % of the time from the pickers' start to the finish if that is more,
  but never more than 15 min; `--little 10` sets your own minutes.
- **What limits the finish**, each found from the simulation: the last orders' arrival (the largest crew had nothing
  else waiting when they came in, and finishes no earlier); packing (one more packer is tried, and saves more than one
  more picker); the aisles (waiting rises with one more picker); too little work to share; or the model's 8 pickers.
  When aisles set the limit, or pickers wait in them 10 % of their time or more while pickers (not packing or the last
  arrivals) set the finish, the answer adds that this is the worst
  case for narrow aisles where nobody can pass: the model check (`docs/data/model-check.md`) found meeting others costs
  two to three times what it did in a real warehouse.
- Times in the file are used as clock times; an order can be picked from its time on. Without times, all orders are
  there at the start. Orders placed before `--start` wait for it. A file with several days (a month is fine): `people` answers for a normal day and for the
  busiest day the engine takes, normal day first, under one headline (equal crews are said once; the second question starts from the
  first crew; runs already done are not repeated). `--day 2026-03-05` or `--which normal|busiest` asks for one. With fewer than five days
  there is no normal day to speak of: it answers the busiest and says so. `why` answers one day (the busiest that fits unless told).
  Days are ranked by units, but the limit counts rows (visits), so the day taken is the busiest *that fits*.
- SKUs that are not in this warehouse stand in for its SKUs of the same popularity (`by-demand`), and the answer says so.
- Files are read as Excel saves them, for every tool: UTF-8 with or without BOM, UTF-16, and Korean (cp949), Western
  (cp1252) or Japanese (shift_jis) Windows code pages, chosen by which gives known column names; the answer names the
  encoding when it was not UTF-8. An `.xlsx` workbook is read too (the first sheet with an order and a SKU column, and every later sheet with the same header, a year each); the note says which sheets.
- **The warehouse is the footwear layout of the public dataset, unless you give your own room**: with `--room "aisles=8
  length=12 shelves=3 carry=24"` (and `--products`, how many products you keep) the answer is for a block of parallel
  aisles of your size, with people passing each other freely; what to measure and what does not fit:
  [your warehouse](../docs/your-warehouse.md). `rooms` asks the other question, whether changing the room makes people
  walk less. Either way compare crew sizes and do not read the times as a promise. At most 8 pickers and 8 packers.
- It does not simulate every crew: one try per crew finds the way, all tries settle the answer and its neighbours.
  `--json` (or JSON input) gives the whole answer, with `decision` and the trial ids; `history` and `explain` open them.

From Python: `Lab().people("my_orders.csv", deadline="11:30")["text"]`. From MCP: the tool `people` with `{"file": ...}`.
Try it on made-up files: `lab/samples/people/` (a web shop over two days, a large morning peak, single-line orders
without times, few long orders; made by `samples/make_people.js`).

## Why are we late?

```bash
node lab/cli.js why my_orders.csv --pickers 3 --deadline 11:00     # your crew; packers 4 unless --packers
node lab/cli.js why my_orders.csv --pickers 3                      # no deadline: "late" is the slowest tenth
```

```
Waiting for a free picker. With one more picker (4), 95 of 141 late orders are on time (3 tries with the same luck). 141 of 780 orders over 3 tries are packed after 11:00.
```

- **Every minute of every order is accounted for.** From the order's own time in the file to packed, each tick is in one
  stage (`lib/orderClock.js`): the trip being put together, waiting for a free picker, walking, its own picking (with trip
  start and unloading), other orders' stops on the same trip, standing while others are in the way, waiting at the
  packing bench, being packed, waiting for the WMS to take the confirmations, held as an exception, or a named rest the
  engine has no state for. The stages add up to the order's time exactly; a test checks it for every order.
- **Late** is packed after your deadline; without one, the slowest tenth, and the answer says so. Orders that arrive
  after the deadline, and orders held as exceptions (a line reported short though its pair was picked), are counted
  apart: no crew helps them. Nothing late: it says so first, with the room left.
- **A cause is tested, not guessed.** The largest stage of the late orders is a suspect. The change that would remove
  it runs on the same seeds: one more picker, one more packer, trips half as large, or, for waiting in aisles, routes
  that keep out of aisles where others will be (`M2f-L1`, compared with the same fixed routes without it,
  `frozen-shortest`). The answer says how many late orders it put on time, and how many became late instead. A change
  helps when that puts at least a quarter of the late orders on time; otherwise the next suspect is tried. Two causes
  at most, counting one that cannot be tried (8 pickers is the model's most); the next one is then named.
- **A place and a moment**: the worst stretch at an aisle that exists on this floor or at the bench, how many late orders
  it touched, the try and the tick (`moment` in `--json`). The browser cannot open runs of your own orders yet.
- At least three tries; it says on how many the largest share was the same, and "no single cause" when they disagree.
- Waiting in aisles is a worst case: 1.47 m aisles where nobody passes, and meeting others costs much more here than in
  a real pick log ([model check](../docs/data/model-check.md)).
- Same reading of the file, the day and the clock as `people`, same settings (enough stock, no reach truck), so the two
  answers run the same shifts and share saved trials.

## Start

Tested with Node 20, 22, 24 (CI) and 26, and Python 3.14. No install step. Run from the repository folder, or with `npx warehouse-whatif` from the npm package (not published yet).

```bash
node lab/cli.js                                 # list of tools
node lab/cli.js run lab/samples/study.json      # synthetic orders: 4 pickers, 5 pickers, another packing rule
node lab/cli.js run lab/samples/field_modes.json # compare autonomous movement, physical PDA and two-stop rack lift
node lab/cli.js training                        # list training scenarios (hidden disturbances sealed until evaluated)
node lab/cli.js report                          # a page listing all saved results
node lab/cli.js run --help                      # what the run tool accepts, in words; --schema as a JSON Schema
```

Input is a JSON file, `-` for standard input, or JSON text. Prefer a file: Windows PowerShell changes quotes in
JSON text. Files named inside a JSON file are looked up beside that file.

With an order file, `--column order=Nr` says which column is which without quotes inside (repeat it for each column;
`--column "order=Order No"` for a name with spaces); it works the same in Command Prompt, PowerShell and bash, where
`--columns '{"order": "Nr"}'` loses its quotes in Windows PowerShell 5.1. `--key=value` is `--key value`. In Windows
PowerShell send an answer into a file with `--out answer.txt` (`.json` for JSON), not `>`, which garbles letters
outside ASCII. Exit codes: 0 an answer (also `check_orders` on a file with problems: the problems are its answer), 1 the
file or question could not be answered (a refusal, with the reader's words), 2 wrong use (an unknown tool or option, a
file that is missing, a folder, empty or a picture, a value the tool does not take), each in one or two lines with what
to type. `--version` names the package, the engine and its data; `--json` output carries the same as `versions`.

| Question | Tool |
|---|---|
| How many pickers do I need, and when are we done? | `people` |
| Why are orders late, and what would help? | `why` |
| Is my order file readable, and how will it be understood? | `check_orders` |
| What happens with these settings, and compared with others? | `run`, `history`, `report`, `replay` |
| Why did pickers wait, who held up whom, was the work even? | `explain` |
| How many order lines per hour can this crew take? | `capacity` |
| It is 10:30. What if two more pickers start now? | `futures` |
| Which staffing and rules are the best trade-off within my limits? | `optimize` |
| Does my own route rule help? | `check_policy`, `benchmark` |
| What if there were fewer aisles, or these SKUs swapped places? | `layout` |
| Which SKUs are ordered together, and does moving them help? | `affinity` |
| Can my WMS drive the simulated floor? | `wms`, `wms-connect` |
| Does the model's pace match my pick log? | `observed`, `export_log` |
| How do I practice responding to disruptions under a staffing budget? | `training` |
| What can be changed at all? | `describe` |

## Your orders

A CSV or an Excel workbook (`.xlsx`) with an order number and a SKU; quantity, time, wave and size are optional. Headers are read by their parts (a kind: order, invoice,
receipt, sku, product, item, article, part, barcode, quantity, pieces ...; a side: number, code, id, name, date, price, category), in English, Korean,
German, French, Spanish, Portuguese, Italian, Japanese, Chinese, Turkish and Indonesian, so `Nomor_Faktur`, `Artikelnummer`, `Quantité`, `受注番号` and
`Kuantitas` are found, while `product_category` is not a product, `order_date` not an order and `unit_price` not a quantity. The cells have a say
when names tie or contradict each other (an order number repeats in neighbouring rows, a quantity is a small whole number, a date parses); a date
column and a clock column beside it are joined. **The first lines of every answer say which column was read as what**, and columns that look as if
they mattered (a second date, another number that could be the quantity) are named. When it is not clear, the file is refused with the best
candidates and the exact setting to type (`columns {"qty": "Menge"}`); `check_orders` returns the same as data in `ask`. Among the headers
recognised are the headers of Shopify, Amazon, eBay, Odoo, Cafe24, Coupang and Naver Smart Store
exports as their documentation or sample files give them, and of the public files tried (Online Retail `InvoiceNo`/`StockCode`/
`InvoiceDate`, Online Retail II `Invoice`, `Order_Num`/`Product_ID`, the Georgia Tech pick log `ORDER_ID`/`SKU`/`ACT_QTY`/`DT_START`;
what was and was not seen in a real file: [`docs/data/public-datasets.md`](../docs/data/public-datasets.md)); name others through
`orders.columns`. A header may sit on any of the first five lines (Smart Store's notice line); a header written again directly
below it is skipped. What the reader does for you, each said in the answer's warnings:

- **Excel workbooks** are read with no unzipping tool: the first sheet that has an order and a SKU column, with dates as
  `YYYY-MM-DD HH:MM:SS` (1900 and 1904 calendars) and numbers as the sheet shows them. A sheet that unpacks beyond 100 MB
  (about 300,000 rows) is refused, with what to do (keep one day); a workbook with a DTD, a password (Smart Store), or an old
  `.xls` gets one sentence. Excel CSV from Korean or Western Windows (CP949, CP1252) is read too.
- **Returns are left out, not refused:** a row with a negative quantity (also a cancellation invoice such as `C123456`) or a
  quantity of 0 is skipped, and the answer says how many rows and units. A quantity that is not a whole number stays an
  error with its line. `1,0` and `1.000,0` are whole numbers in a `;` or tab file, where the comma is the decimal mark;
  in a `,` file `1.0` is, and `1,000` is refused (thousands mark or decimal?). `1.000` in a `;` file is refused for the same reason.
- **Cancelled orders are left out, and said first.** An order the file itself says is cancelled is not counted: a filled cancellation date (`Cancelled at`, `Canceled at`, `Cancel date`, `취소일`, `취소일시`) or a status whose value plainly means cancelled (`cancelled`, `voided`, `storniert`, `취소완료`, `주문취소`), or a column whose name says cancelled (`Cancelled`, `is_cancelled`, `취소여부`) and that holds nothing but yes or no (`Y`/`N`, `TRUE`/`FALSE`, `1`/`0`, `예`/`아니오`), the rows that say yes. One other value in it (a `2`, a date, `n/a`) and it is a count or something else and marks nothing. `1`/`0` are a yes and a no only under a name that says nothing more (`Cancelled`, `Order cancelled`, `취소여부`): `Cancelled Units` of 1 and 0 is a count. A count of cancelled units is not taken off the quantity; the answer names it among the columns it did not use, so give the quantity that is really to be picked. A refund, a return (`반품`) and a request not yet granted (`취소요청`, `취소철회`) are not cancellations and stay. Where the file writes an order's fields on one of its rows only (Shopify), a mark there cancels the whole order; in every other file (Naver, Coupang, Cafe24) it cancels its own row only, and an empty cell beside it says that the other line was not cancelled. The answer begins its notes with the count and the column, `Left out: 1 cancelled order (1 row, 8 units), by "Cancelled at".`; a file in which every order is cancelled is refused in one sentence. To keep them, `--column "cancelled=none"` (`columns {"cancelled": "none"}` in Python and MCP), or `--column "cancelled=<header>"` to name the one column that says it. The page has no button for this yet.
- **Dates** may be year first (`2026-12-22 09:10`, `2022.05.19 11:15`), `22/12/2026 09:10`, `22.12.2026`, or `12/22/2026 09:10 AM`.
  Day or month first is decided from the whole column (a first or second number above 12; dots mean day first; else the reading
  that keeps the orders in fewer days) and the warning says which. When nothing decides it (one day, all numbers up to 12)
  the file is refused with one sentence; write the dates year first, or set `dateOrder` to `"dmy"` or `"mdy"` (`orders.dateOrder` in the trial; the answer says which was read).
  A file with a date only gives every order the same time. A time zone in the file is dropped: times count as written.
- **SKUs that are none of this warehouse's** are mapped by demand rank without being asked (`"skuMapping": "strict"` turns
  this off); one unknown SKU among known ones is still an error, since that is a typo.
- Odoo leaves the order reference empty after the first line of an order (the reader carries it down); an empty order or SKU is
  that row's error and is not counted again as an unknown SKU. The engine takes up to **50,000 rows** (each row is one visit to a shelf, the units of a row are extra seconds: a day of 17,709 rows and 635,948
  units ran in 66 s for one crew), about one busy day: a file with several days is cut to one day
  first (`lib/orderDay.js`; a normal day, the busiest, or a day given), and the limit holds for that day, not the file. A day above it is refused with the days that fit.
  A row above 1,000 units is an error with its line.
  A file is read up to 2,000,000 rows (about 0.9 MB of memory per 1,000 rows and 4 s per million rows) and a workbook up to 256 MB of unpacked XML per sheet. Reading 50,000 rows takes about 0.2 s, parsing alone 0.05 s (measured here; the test allows 5 s).
- WooCommerce's own Analytics download has no SKU (use an order-export plugin that does).

`check_orders` lists errors by line and every assumption; given a file on the command line it says, in words, which column was read as
what, the rows, orders, products, days and clock, what was left out, the warnings and the first problems by line, then the command
to type next (with `--column` for what it could not tell); `--json` gives the data. `node lab/test/acceptance_orders.js <folder>` runs every order file in a
folder through the reader (add `--people` for the real answers) and prints one table: how many are read as they come, with no option.

SKUs that exist in this warehouse's racks are used as they are. If none of yours do, they are mapped by demand (see above): your best
seller stands where this warehouse's best seller stands, and so on down the list; the answer then says something about your order
pattern, not about your slotting. `"skuMapping": "by-demand"` asks for this when only some of yours are known. `samples/orders.csv` is synthetic (made by `samples/make_orders.js`).

**When waves go out** (`release`):

| `mode` | A wave is known | It goes out |
|---|---|---|
| `asap` (default) | from the start | when a picker is free |
| `arrivals` (default with `orders.day`) | from its own time on | when a picker is free |
| `recorded` | when it goes out | at its own time, even if ten waves share it |
| `rate` | from the start | evenly, at `linesPerHour` |

`{"orders": {"day": "2023-01-18"}}` replays one working day of the public dataset (2023-01-05 to 2023-03-28) with its own
times. They are the minutes in which waves were **created**; the dataset does not say when they were picked, nor who was
on shift when. A day comes in a few bursts: half of all days have four different minutes or fewer.

Some days are mostly bulk: on 2023-01-10 one shoe size is ordered 330 times and the racks hold 30 of it, so over half of
the lines are short, with or without the times. Compare settings on such a day; do not read its short rate.

## From Python

```python
import sys; sys.path.insert(0, "lab/python")   # run from the repository folder; standard library only
from warehouse_lab import Lab
answer = Lab().run(trial={"pickers": 4}, variants=[{"name": "five", "pickers": 5}])
```

Complete example: `python lab/python/example.py`. Every tool is a method with the same input.

## From an AI agent (MCP)

`node lab/cli.js mcp` is a local MCP server with the same tools. For Claude Code, in the repository folder:

```bash
claude mcp add warehouse-lab -- node lab/cli.js mcp
```

Other clients: command `node`, arguments `["<repository>/lab/cli.js", "mcp"]`. File paths in requests are relative to
the folder the server starts in. MCP input files must stay inside that folder, including symlink targets.
Use a trusted working directory and review any JavaScript policy you allow the client to run.
The server implements the 2026-07-28 protocol path and the older `initialize` handshakes, tools only.

## Your own route rule

Copy `samples/avoid_busy_aisles.js` and change `choose()`. At dispatch it gets the possible routes and the plans already
issued to others, and returns the index of one route. It cannot see stock, true positions or who is in an aisle, and has
no clock or uncontrolled random numbers. That keeps a comparison fair; **it is not a security sandbox**, so run only
files you trust.

`benchmark` compares it with the shortest route on fixed cases and seeds (`benchmarks/v1.json`; 100 = reference). Changing
a case means a new version file. If a run gets stuck, that case has no score.

```json
{ "entry": { "name": "my rule", "policy": { "file": "my_rule.js" } } }
```

## An outside WMS

`node lab/cli.js wms` prints the protocol (`warehouse-lab-wms/1`). A message has an `id`, a `type` and `data`:

```bash
node lab/cli.js wms-connect demo < lab/samples/wms_messages.jsonl
```

One line in, one answer out, until the program closes the input. In PowerShell use
`Get-Content lab/samples/wms_messages.jsonl | node lab/cli.js wms-connect demo`. The session is saved under its name and
continues next time. Simulated time moves only with `time.advance`. Sending a message again with the same `id` returns
the first answer and changes nothing.

The WMS sees what a real one would: confirmations, order states, recorded stock. Recorded facts can disagree, as on a
real floor: a picker who takes a pair without scanning leaves a recorded short, and packing later counts one pair more.
True stock and positions are never sent.

## What is kept

Everything is under `lab/out/` of a checkout of the repository, or `lab-results/` in the folder you run the npm package in (never inside the package), or the folder in `WAREHOUSE_LAB_OUT`; delete it to start over. See [the package](../docs/design/package.md).

- `results/` one answer each: input, output, the trials used, hashes of the engine, data and lab.
- `trials/` one simulated shift each, named by the hash of its settings and code. The same question is not computed
  twice, and an interrupted study continues where it stopped.
- `inputs/` your order, slotting and policy files, by content. **They stay readable there**: mind what you share.

A trial made before an engine change stays readable, but `replay` and `futures` refuse it: it can no longer be rebuilt.

At most 5 simulator processes run at once (`--jobs`, normally 3). Do not run several lab commands side by side on a
shared computer.

## How far to trust it

- **Compare settings; do not read off absolute numbers.** Layout and order pattern come from one public footwear dataset.
  Stock, people's pace and handling times are model values, not measurements of your site.
- Three seeds show a direction. "Better on 2 of 3 seeds" is not a result. `optimize` judges its choices on seeds and
  disturbances the search did not see.
- **Receipts.** With `recorded` and `rate` a truck is called only once six items need stock; with `asap` and `arrivals` also
  for a single urgent one. In one 4 h run that made 1 receipt instead of 3, with the same short rate.
- One order line is one pair. There are at most 8 pickers, 8 packers and 2 reach trucks.
- **Layout.** Can change: aisle rows (north 2 to 14, south 1 to 7), rack bays (west 2 to 10, east 2 to 10; the east count includes the bay above the centre aisle, so east 2 is one bay on the floor), reserve levels (1 or 2),
  and what stands where. Cannot change: aisle width, cross aisles, I/O, dock doors, obstacles; the engine assumes them, so
  the tool refuses. A changed layout reads each cross aisle as ending where its racks end; the old stalls at 2 to 4 east
  bays (a packing bench read as part of the east cross aisle) are gone (`docs/design/layout-study.md`). `layout` runs two test shifts with 6 pickers
  before it says "supported"; that is not proof for every load.
- **A block of shop shelving** (the pilot, `docs/design/layout-study.md` section 8): `"layout": {"aisles": 6, "aisleLengthM": 9.6,
  "aisleWidthM": 1.5, "levels": 4, "packing": "front-middle"}` instead of the keys above. Aisles 1 to 20, 2.4 to 30 m long
  in 1.2 m bays, 1.2 to 2.4 m clear, 1 to 6 shelves, all of them pick shelves; a cross aisle at the back (1.5 m) and the
  front (2.5 m), packing against the front wall. It runs with no reach truck, `stockRule "enough"`, `lineRule "visit"`
  and pickers who walk with a tote of 4 shoe boxes at 1.2 m/s (`carrier "tote"`; capacity and speed are guesses, the
  rules `tripUnits` and `walkSpeedTote` change them). Checked for 1 to 8 pickers. Where products stand is generated
  (most demanded nearest the front), not the dataset's. `people --room` takes the block, not the layout of the dataset.
- **Slotting.** `affinity` does not count the work of moving stock.
- **Capacity** is the range between the last rate that keeps up and the first that does not, in this model.
- **Futures** replay the run from its start and check that every branch begins in the same state. They cannot start from
  the live state of a real warehouse.
- **Fitting.** `observed` compares the time between picks. Only search time and interruptions (how often, how long) can be
  fitted, since other times barely change that pace in this engine. It has been tested by finding known values again in
  *simulated* logs: interruptions were found; search time was not, and the tool said to keep the default.
  It took six 2-hour shifts of 4 pickers; four 1-hour shifts of 3 pickers were too few.
  `stamp` chooses which time a pick has, in `observed` and `export_log`: `confirm` (default, the WMS confirmation, which
  can be held back and sent in bursts) or `tote` (the box went into the tote). The output names the stamp it used.
  No real pick log has been used yet.
- `touchTimeMid` changes no picking time: every pick shelf is below or above waist height.
- **WMS.** Local lines of JSON, not a network service, and not a connector for a named WMS product.
- The browser can open a trial only if it uses no own orders, layout, parameters or policy; `replay` writes that file.
- Seeds 5001 to 5200 and above 15000 are refused: they belong to this repository's own study.

## Files

`cli.js` entry point · `mcp.js` MCP server · `tools/` the tools · `lib/crew.js` and `lib/crewWords.js` the people answer (pure; words in one place) · `lib/why.js` and `lib/whyWords.js` the why answer, `lib/orderClock.js` each order's stages · `lib/spec.js` turns a question into a frozen job ·
`lib/roomCount.js` what a room holds and how far people walk in it, counted without the simulator (pure; [two rooms](../docs/design/two-rooms.md#the-count-step-2-built-2026-12-27)) ·
`lib/engine.js` the only file that runs the simulator · `lib/store.js` what is kept · `python/` · `samples/` ·
`benchmarks/` · `test/`

Tests, about three minutes: `node lab/test/test_lab.js`; the room count alone, about five seconds: `node lab/test/test_room_count.js`. A new tool is one object in `tools/`, listed in `lib/tools.js`; the command line, Python and MCP
pick it up from there. A tool with `fromFile` takes a plain file on the command line and prints its `text`.
