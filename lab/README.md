# Warehouse lab

Ask "what if" about a picking warehouse, on your own computer: run your orders, compare settings, see why pickers
waited, and keep every result so it can be repeated. It drives the simulator in this repository; nothing is sent
anywhere.

Not a programmer? Give an AI agent a sentence from the recipes: [English](recipes/en.md) · [한국어](recipes/ko.md).

## How many pickers do I need?

```bash
node lab/cli.js people my_orders.csv                         # nothing else needed
node lab/cli.js people my_orders.csv --deadline 11:30        # the smallest crew that has every order packed by 11:30
node lab/cli.js people my_orders.csv --start 08:00 --packers 3 --maxPickers 6 --seeds 1,2,3,4,5
```

It answers in one or two sentences, then a table (pickers, last pick, last order packed, range over tries, time saved by
the last picker added, share of time waiting in aisles), what limits the finish, runs that went wrong, and what was assumed:

```
3 pickers are enough: the last order is packed at 09:56 (09:53 to 10:01 over 3 tries). A fourth picker would save 1 min, which is little (under 5 min).

The finish is set by the orders themselves: the last ones arrive at 09:40 and are packed about 16 min later. Even 8 pickers finish no earlier, because by then every earlier order is already being picked.
```

- **Finished** means the last order is packed: a picked order still waiting at packing is not done for the customer.
- **Stock is not your problem here**: every product ordered is on its pick shelf in the ordered quantity from the start,
  nothing is refilled or received, and no reach truck drives (the engine setting `rules.stockRule: "enough"` with
  `forklifts: 0`, which any trial can use). If more than 2 % of picks still find no stock on any try, the answer gives
  no time and says why.
- **With a deadline** it names the smallest crew that meets it on every try. **Without one**, the crew after which one
  more picker saves little: under 5 min, or under 5 % of the time from the pickers' start to the finish if that is more,
  but never more than 15 min; `--little 10` sets your own minutes.
- **What limits the finish**, each found from the simulation: the last orders' arrival (the largest crew had nothing
  else waiting when they came in, and finishes no earlier); packing (one more packer is tried, and saves more than one
  more picker); the aisles (waiting rises with one more picker); too little work to share; or the model's 8 pickers.
- Times in the file are used as clock times; an order can be picked from its time on. Without times, all orders are
  there at the start. Orders placed before `--start` wait for it. A file with several days: the busiest day, or `--day`.
- SKUs that are not in this warehouse stand in for its SKUs of the same popularity (`by-demand`), and the answer says so.
- Files are read as Excel saves them, for every tool: UTF-8 with or without BOM, UTF-16, and Korean (cp949), Western
  (cp1252) or Japanese (shift_jis) Windows code pages, chosen by which gives known column names; the answer names the
  encoding when it was not UTF-8. An `.xlsx` workbook is refused with how to save it as CSV.
- **The warehouse is not yours yet**: it is the footwear layout of the public dataset. Compare crew sizes; do not read
  the times as a promise. At most 8 pickers and 8 packers.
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

Tested with Node 26 and Python 3.14. No install step. Run from the repository folder.

```bash
node lab/cli.js                                 # list of tools
node lab/cli.js run lab/samples/study.json      # synthetic orders: 4 pickers, 5 pickers, another packing rule
node lab/cli.js run lab/samples/field_modes.json # compare autonomous movement, physical PDA and two-stop rack lift
node lab/cli.js training                        # list training scenarios (hidden disturbances sealed until evaluated)
node lab/cli.js report                          # a page listing all saved results
node lab/cli.js run --help                      # everything the run tool accepts
```

Input is a JSON file, `-` for standard input, or JSON text. Prefer a file: Windows PowerShell changes quotes in
JSON text. Files named inside a JSON file are looked up beside that file.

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

A CSV with an order number and a SKU; quantity, time, wave and size are optional. Common English and Korean headers are
recognised, among them the headers of Shopify, Amazon, eBay, Odoo, Cafe24, Coupang and Naver Smart Store exports as their
documentation or sample files give them (what was and was not seen in a real file: [`docs/data/public-datasets.md`](../docs/data/public-datasets.md));
name others through `orders.columns`. What to know about the shops: WooCommerce's own Analytics download has no SKU (use an
order-export plugin that does); Smart Store gives XLSX only, with a notice line above the header, so remove its password and
save as CSV UTF-8; XLSX is not read in general; Odoo leaves the order reference empty after the first line of an order (the
reader carries it down and says so); a negative quantity (a return) and a time written `MM/DD/YYYY hh:mm AM` are refused.
Times are `YYYY-MM-DD HH:MM[:SS]` (or `HH:MM`, or `2022.05.19 11:15`); a file with a date only gives every order the same time.
`check_orders` lists errors by line and every assumption. Times count as written: a time zone in the file is dropped.

SKUs must exist in this warehouse's racks. If yours do not, `"skuMapping": "by-demand"` lets your best seller stand
where this warehouse's best seller stands, and so on down the list; the answer then says something about your order
pattern, not about your slotting. `samples/orders.csv` is synthetic (made by `samples/make_orders.js`).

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
from warehouse_lab import Lab           # lab/python/warehouse_lab.py, standard library only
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

Everything is under `lab/out/` (or the folder in `WAREHOUSE_LAB_OUT`); delete it to start over.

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
- **Layout.** Can change: aisle rows (north 2 to 14, south 1 to 7), rack bays (west 2 to 10, east 5 to 10), reserve levels (1 or 2),
  and what stands where. Cannot change: aisle width, cross aisles, I/O, dock doors, obstacles; the engine assumes them, so
  the tool refuses. With 2 to 4 east bays pickers got stuck in both test shifts, so 5 is the lowest offered; the cause
  was not investigated. `layout` runs two test shifts with 6 pickers
  before it says "supported"; that is not proof for every load.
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
`lib/engine.js` the only file that runs the simulator · `lib/store.js` what is kept · `python/` · `samples/` ·
`benchmarks/` · `test/`

Tests, about three minutes: `node lab/test/test_lab.js`. A new tool is one object in `tools/`, listed in `lib/tools.js`; the command line, Python and MCP
pick it up from there. A tool with `fromFile` takes a plain file on the command line and prints its `text`.
