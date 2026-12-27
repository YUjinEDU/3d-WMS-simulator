# Product goal

> **Drop in your order file and see what happens before you hire people or move shelves.**
>
> 내 주문 파일만 넣으면, 사람을 더 뽑거나 선반을 옮기기 전에 결과를 미리 보여준다.

Decided by the project's owner on 2026-12-27. This page is the reference for the project: work that does not serve it waits.
Research (study 1) is finished and is not a goal of the product.

## Who it is for

- **First:** the person who runs or analyses a small or medium warehouse where people pick by hand, can export orders
  from any WMS or shop, and today decides with a spreadsheet.
- **Also:** logistics consultants, students and teachers, developers who want the engine or the 3D view in their own tool.

A CSV export is the connector: it works with every WMS, so v1 needs no integration.

## The three answers

| Question | Answer looks like |
|---|---|
| How many people do I need? | "4 pickers finish at 11:25, 5 at 11:10. A sixth saves 1 minute." The smallest crew that meets the deadline, with the range over seeds |
| What if I move my shelves? | "With your orders the changed room finishes 14 minutes earlier with the same 3 people." The room as it is beside the room as it would be, the difference with its range, and what was not counted (the work of moving) |
| Why are we late? | "Aisle 7 was blocked for 14 minutes around 10:40." The 3D view opens at that moment |

Today (2026-12-27) People and Why answer on the page and in the terminal; Shelves is a count of how far people walk in the two rooms, not yet
the day played through; the 3D view cannot yet open at the moment a late order waits. The table "Work" at the end says where each stands.

What each answer needs from the user:

| Answer | Order file | Warehouse form | Where each SKU stands (location file) |
|---|---|---|---|
| People | required | asked for; a stated default otherwise | optional; without it a stated assumption (best sellers near packing, or random) |
| Shelves | required | required, twice: the room now and the changed room | optional; without it both rooms are compared under stated assumptions about where products stand |
| Why late | required | asked for | optional, as for People |

A spreadsheet can count walking distance. It cannot see people waiting for each other in an aisle; this engine can, and
that is the reason to use it. The 3D view is there to make an answer believable, not as a goal of its own.

## Rules for every answer

1. **The file stays on the user's computer.** The engine runs in the browser or in local Node; nothing is uploaded.
2. **Say what was assumed.** Every value the user did not give is listed beside the answer.
3. **Compare, do not promise.** Differences between settings, with their range; never a bare absolute number.
4. **Refuse rather than guess.** An input the model cannot represent is refused with the reason and the next step.
5. **An answer is something a person can do tomorrow.** One changed room with its drawing, not 1,700 slot changes.
6. **Same input, same answer.** Deterministic, on every machine.

## Version 1 is done when

1. A public page opens and shows a finished example without a click, on an ordinary laptop, with no server behind it.
2. An unedited shop or WMS order export gives the People and Why answers in the browser in about a minute; with the
   user's own room in the form it also gives the Shelves answer. (2026-12-27: the form and the People answer for the visitor's
   own room are in, see [`your-warehouse.md`](your-warehouse.md); Shelves is the count of walking, its simulated half is not built.)
3. The user describes their own rectangular warehouse in a short form (aisles, length, width, levels, cross aisles, where
   packing is), and every layout the form allows passes the movement gates. Plan and evidence:
   [`design/layout-study.md`](design/layout-study.md).
4. The model is checked against public pick confirmations (worker, time and place of each pick, not only orders) that were
   not used to build it, and the error is published, good or bad. If no such public data exists, this page says so.
5. The same answers come from one command in a terminal.
6. The page and the README are in English first and Korean second. The repository has a licence file, no inherited keys,
   no known high-severity dependency alerts, a changelog and a release.

## Known gaps in the model

- In the people answer a row is one visit to its shelf, and each further unit of the row adds 0.9 s (`lineRule: visit`,
  [measured](data/unit-time.md)). How much of the trolley a piece takes can halve the crew: 6 pickers and 5 packers when one piece fills a
  shoe box, 3 and 4 when four fit in it, on the same day ([measured](design/people-review.md)); on the example day it moves nothing. `perShoeBox` asks for it.
- Pickers and packers are found together, up to 8 of each. The time to pack a further piece (5 s) is a guess ([pack time](data/pack-time.md)).
- A file with orders round the clock (every web shop) is played as if work began with the first order of the night. Being built: when the shop
  starts, and until when an order goes out the same day.
- At most 8 pickers; three corridors, packing on the centre one, aisles of 1.47 m. Pickers once got stuck when the east
  block was made shorter, because a packing bench counted as part of the east corridor. A changed layout now reads each
  corridor as ending where its racks end (`src/core/sim/floorPlan.js`); the CAD plan keeps the old reading for the
  golden runs.
- Stock: the people answer assumes that every ordered product is on its shelf in the ordered quantity, and says so
  (`stockRule: enough`, no reach truck). Real stock figures cannot be given yet. More than 2 % empty shelves: no answer.
- Real files, no options given ([table](data/public-datasets.md)): five were run to the end on 2026-12-27 and all five answer, a whole file
  of 541,909 lines with a normal day and a busiest day in about 6.5 min; Zenodo, the whole Online Retail II and the Georgia Tech days were not
  re-run. The public days are 8 to 44 times a day of the original warehouse, so for the busiest day the answer is often "even 8 pickers do not
  pack every order": that is the model's answer, not a reading fault. The Georgia Tech one-day file is still refused when its dates cannot be told apart.
  A file of a whole month or year is cut to a day by `lab/lib/orderDay.js` (both whole UCI workbooks: 305 and 604 days): `people` answers
  for a normal day and for the busiest day the engine takes (a day is taken whole up to 50,000 rows), with fewer than five days for the busiest only.
- **The order reader reads names by their parts, and says what it read.** It finds the columns of files it has never seen by the words in the
  header (eleven languages and a few more), lets the cells break ties, joins a date and a clock column, refuses rounded order numbers, and
  begins every answer with `Your file was read as: order number = "...", ...`. When it is not clear it refuses with the candidates and the exact
  setting to type. What it still cannot read: date styles it does not know (two-digit years, `D.2026-11-06`), fractional quantities, headers of
  hundreds of columns with colons. On 51 files kept
  from its builder (the headers of real programs, rows made up) it reads 29 right at once (9 before), asks the right question for 12, refuses 8, and reads **2 wrong without a word** (4 before): that comes first
  ([exam](data/public-datasets.md)).
- Pickers rest 15 min about every 2 hours, in a lull when there is one (`breakRule: due`, [account](design/last-orders.md)); packers do not rest in the model, and the answer says so.
- Nothing shows yet that people want a list of moves: of 48 posts by small owners none asks for one, 17 ask where a product is ([locations](data/locations.md); search excerpts, so weak).
  The owner therefore chose to compare the room with a changed room ([design](design/two-rooms.md)); a list of products to move is not in version 1.
- **Meeting others costs too much** ([model check](data/model-check.md)). Against 2 million real picks of another
  warehouse, one person's pace agrees, but a colleague in the same aisle costs 7 s a pick here against 2 s there, and
  entering an aisle where somebody works costs about 50 s here and nothing there. The aisles here are 1.47 m and nobody can
  pass; how wide theirs were is unknown. So a crowding loss is a worst case for narrow aisles until the user can give the
  aisle width, and the people answer has to say so.
- No public file has worker, time, location and layout together for a crew of 4 to 8, so crowding in a *small* warehouse
  stays unchecked. 265 public datasets are listed ([table](data/public-datasets.md)), 23 of them real order, pick or layout
  data that open without a login; the search goes on where it is unfinished. A jewelry shop's three years of orders
  may be the best small example; it needs a Kaggle account and has not been opened.
- A day with 20 pickers costs about two minutes of processor time per run, so large crews need fewer or smarter runs.
- A trip takes at most 8 orders, each in its own box (`footwear/routing.js` `TROLLEY_TOTES`), in the simulation and in the room's count. A shop that picks many one-item orders in one go and sorts them at the table walks less; there is no setting for it yet ([two-rooms](design/two-rooms.md), what people carry).

## Decisions

2026-12-27. Those marked "owner" were made by the owner of the project; the others can be changed by them at any time.

- **Layout:** the floor becomes data and the present engine is generalised in steps (option b of the study), not replaced.
  Version 1 ships after step 4: one block of racks, packing at the front (middle or an end), narrow or wide aisles, up to
  20 pickers. Two or more blocks are refused with a reason until step 5.
- The take-away line, the packers with carts and the truck yard stay with the original layout; the user's own layout uses
  the simple packing flow.
- Reserve levels are refused in aisles a truck cannot enter.
- **Order of the layout steps, after an outside review** ([review](design/layout-study-review.md)): steps 0 and 1 stay
  small. Then one real pilot instead of the whole of step 2: one block, two cross aisles, packing in the middle, a small
  crew and no reach truck. Generated staging and crews above 8 come after the pilot.
- **A small shop picks into a tote, not onto a 1.2 m trolley.** The pilot gets a carrier: people with totes, who are not held at
  an aisle mouth. Sharing an aisle with trolleys comes later and only where everybody's way out stays free; the widths in
  [the aisle note](design/aisle-width.md) stay guesses until measured ([review](design/aisle-width-review.md)).
- **No reach truck is a normal warehouse.** Today the lab asks for at least one and the engine makes one silently. In the
  pilot there is none: no reserve storage, no invented receiving, and missing stock is shown as short.
- **What the user did not give is said, not invented.** Without stock figures the answer assumes enough stock and says so.
- A layout test checks numbers worked out by hand (rack extents, aisle lengths), not only what the generator made itself.
- The original layout keeps byte-identical golden runs through all steps.
- **The third answer compares two rooms** (decided by the owner, 2026-12-27): my warehouse as it is and with the shelves moved, on my own orders ([design](design/two-rooms.md)).
- **Release** (decided by the owner, 2026-12-27): the package is called `warehouse-whatif`. `main` is merged once the answer page, the people answer and the new README are in; the page is
  published on GitHub Pages right after that. Putting the package on npm is a separate step that the owner starts.
- **Licence:** MIT (decided by the owner). No upstream file, no run of three equal lines and no equal style rule is left (`node scripts/upstream_remains.js` checks all three and exits 0; its limits and what it cannot see are in the [inventory](design/upstream-inventory.md)). What remains are single lines of the platform's own idiom. Data stays CC BY 4.0.
- **With only an order file, the record is the shelf** (`stockRule: enough`): no pick goes unrecorded, and every order is packed or named with the reason
  ([unpacked orders](design/unpacked-orders.md)). The original rules keep the old behaviour for the golden runs.
- **The item size is asked before the answer**, because nothing else the user can say moves it as much.
- **Model check:** against a real pick log of 2 million picks (warehouse-science.com, data set 3), never used to fit the model.

## Not in version 1

Robots and conveyors, connectors to named WMS products, live data, obstacles and free-form floor plans, learned routing,
finer human animation.

## Work

| Stream | Result | State |
|---|---|---|
| Orders | Shop exports are read unedited; problems are explained | csv, tsv, xlsx, returns, date styles and eight shop formats read; headers read by their parts and said; `lab/lib/orderDay.js` takes a day out of a file of months or years, and `people` and `why` use it; a row is one visit |
| Data | Public order data for the example, for checking the model and for stress | 265 datasets in [one table](data/public-datasets.md); example that may be shipped: UCI Online Retail II (CC BY 4.0); the open sources go on |
| Layout | Any rectangular warehouse, more than 8 pickers | the single block with totes is built: `people --room`, `rooms` and the page's form take 1 to 20 aisles of 2.4 to 30 m ([how an owner measures](your-warehouse.md)); two blocks, an L and packing elsewhere are refused with a reason |
| Model check | Public comparison with a real pick log | done once, published with its disagreements |
| Answers | The three answers as functions, a command and a report | People (`node lab/cli.js people <file>`) and Why ([how](design/why-late.md), `node lab/cli.js why <file> --pickers 4 --deadline 16:00`) work on the original layout and, for People, on the visitor's own block (`--room`), with enough stock and no reach truck; Shelves is designed ([two rooms](design/two-rooms.md)): the count of walking is built (`rooms`), the simulated half is not |
| Site | Runs without a server, no inherited demo code or keys | done: `dist/` alone is the page; MIT licence and NOTICE added; published after the merge into `main` (owner, 2026-12-27) |
| Language | English first, Korean second | under way |
| Screen | Drop a file, fill the form, read three answers, watch why | at `/` (the old `/ask/` forwards; the 3D page is `/3d/`): a dropped file is computed in the browser, equal to the command line down to the trial's end state; an unseen day took 14 s in Chrome on 4 CI cores. Next: the drop zone on the first screen, Korean for a dropped file, Firefox and Safari |
| Package | One command, small package, release, licence, newer dependencies | built and proven, not published ([package](design/package.md)): `npx <name> people orders.csv` and `npx <name>`, 3.0 MB, webpack 5.114 and Node 20/22/24 in CI, project files; named `warehouse-whatif`; the first release on npm and three.js ([plan](design/three-upgrade-plan.md)) wait for the owner |
