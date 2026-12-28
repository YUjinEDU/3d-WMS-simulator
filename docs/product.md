# Product goal

> **Drop in your order file and see what happens before you hire people or move shelves.**
>
> 내 주문 파일만 넣으면, 사람을 더 뽑거나 선반을 옮기기 전에 결과를 미리 보여준다.

Decided by the project's owner on 2026-12-27. This page is the reference for the project: work that does not serve it waits.
**The order of the pieces (the owner, 2026-12-27, evening): a simulator, into which you can put your orders.** Opening the site shows the 3D simulator (*3D WMS Simulator* / *3D WMS 시뮬레이터*) at work; "how many people do my orders need" is one of its functions,
*My orders* (`ask/`), one entry in its header and the link on its card. There is no landing page and no headline in front of the simulator.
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

Today (2026-12-27, evening) **People** answers on the page and in the terminal for any order file, in the example warehouse or in the visitor's own block of aisles (`--room`, the form), at the visitor's own pace when given (lines an hour, `pace=`).
The crew is the first sentence of the answer; without a deadline it names up to three crews and when each is done. **Why** answers in the terminal for any file; on the page only the example
has it, and its *Show me in 3D* opens the simulator at the minute most late orders wait. **Shelves** is a count of how far people walk in the two rooms (the form's *What if I change it?*, `rooms`),
with the People answer asked of each room (*How many people would the changed room need?*) and the two crews on one line. Under an answer for the visitor's own room, *Watch this day in 3D* opens that room as the form drew it. The one sentence "the changed room finishes 14 minutes earlier with the same 3 people",
with its range over tries, is not built. The table "Work" at the end says where each stands.

What each answer needs from the user:

| Answer | Order file | Warehouse form | Where each SKU stands (location file) |
|---|---|---|---|
| People | required | asked for; a stated default otherwise | optional (`--where stock.csv` in the terminal; the form has no place for it yet); without it a stated assumption (best sellers by the sales of the file's other days next to packing, or no order for a file of one day) |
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

1. A public page opens and shows a finished example without a click, on an ordinary laptop, with no server behind it. (2026-12-27: built, `dist/` alone is the page; it is public
   when `main` is merged.)
2. An unedited shop or WMS order export gives the People and Why answers in the browser in about a minute; with the
   user's own room in the form it also gives the Shelves answer. (2026-12-27: People for the visitor's own file and room is in, on the page and in the terminal, see [`your-warehouse.md`](your-warehouse.md);
   Why on the page is the example's only (the terminal takes any file); Shelves is the count of walking and the People answer in each room, not yet one answer that compares the two days with a range.)
3. The user describes their own rectangular warehouse in a short form (aisles, length, width, levels, cross aisles, where
   packing is), and every layout the form allows passes the movement gates. Plan and evidence:
   [`design/layout-study.md`](design/layout-study.md). (2026-12-27: the form has aisles 1 to 20, length, width, shelves, products on a shelf, what people carry, how many lines an hour one person picks and where the best sellers stand;
   the cross aisles are fixed at 1.5 m and 2.5 m and packing stands in the middle of the front wall, which only the command line can move to either end. Passing the gates is sampled, not proved:
   0 of 200 rooms of the wide sample stuck, 0 of 76 with the table at an end, [two rooms](design/two-rooms.md).)
4. The model is checked against public pick confirmations (worker, time and place of each pick, not only orders) that were
   not used to build it, and the error is published, good or bad. If no such public data exists, this page says so. (2026-12-27: done once against a real pick log of 2 million picks
   of another warehouse, [published](data/model-check.md) with its disagreement, that meeting others costs too much here; no public file has worker, time, place and layout of a small warehouse.)
5. The same answers come from one command in a terminal. (2026-12-27: `node lab/cli.js people`, `why` and `rooms`; the same through `npx` once the package is on npm, which waits for the owner.)
6. The page and the README are in English first and Korean second. The repository has a licence file, no inherited keys,
   no known high-severity dependency alerts, a changelog and a release. (2026-12-27: English first and Korean second in the page, the README and the answers, with rough Korean in places (see "Language" below);
   licence MIT, no inherited keys, a changelog. Not yet: a release, and **one high-severity advisory** that `npm ci` prints, three.js 0.124, which the plan calls known and not reachable here, but not gone: [the plan to move it](design/three-upgrade-plan.md).)

## Known gaps in the model

- In the people answer a row is one visit to its shelf, and each further unit of the row adds 0.9 s (`lineRule: visit`,
  [measured](data/unit-time.md)). How much of the trolley a piece takes can halve the crew: 6 pickers and 5 packers when one piece fills a
  shoe box, 3 and 4 when four fit in it, on the same day ([measured](design/people-review.md)); on the example day it moves nothing. `perShoeBox` asks for it.
- Pickers and packers are found together, up to 8 of each. With a deadline: the smallest crew that meets it on every try, with the fewest packers that keep up (one fewer would finish 15 minutes or more later). Without one: from 1 and 1 one person more at a time, a packer when packing ran on after the last pick and a picker otherwise, while one more saves 15 minutes or more.
  The time to pack a further piece (5 s) is a guess ([pack time](data/pack-time.md)).
- A file with orders round the clock (every web shop) is played in a working day that the visitor gives (`--start`, `--cutoff`; the page asks for both under the answer) and, until they do, in one the answer assumes (work from 08:00)
  and says so. The hours paid per crew are counted from that start. The times in such a file are when customers ordered, not when people work; the answer says so.
- At most 8 pickers. The example warehouse has three corridors, packing on the centre one, aisles of 1.47 m; the visitor's own block has aisles of 1.2 to 2.4 m and people who pass each other in an aisle at no cost. Pickers once got stuck when the east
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
  header (eleven languages first, then sixteen more from the translations of one open-source shop program), lets the cells break ties, joins a date and a clock column, refuses rounded order numbers, and
  begins every answer with `Your file was read as: order number = "...", ...`. When it is not clear it refuses with the candidates and the exact
  setting to type. What it still cannot read: date styles it does not know, fractional quantities (refused with the reason), headers of
  hundreds of columns with colons. On 51 files kept
  from its builder (the headers of real programs, rows made up) it reads 29 right at once (9 before), asks the right question for 12, refuses 8, and reads **2 wrong without a word** (4 before): that comes first
  ([exam](data/public-datasets.md)).
- **The visitor's pace** is an input (the form, `pace=`; [pace](design/pace.md)): lines an hour become seconds a pick by arithmetic, checked within 3 % against the engine on 18 cases. A real hour of picking holds waiting that the engine adds again, so the crew errs on the side of one too many, and the answer says so. In a small room the usual 50 lines an hour can lie under what the room gives (the pace note gives one case), because each pick would take more than a minute. Not given, the answer says what the simulation's own pace makes in the room (83 lines an hour in the garage, 106 in the company's).
- Pickers rest 15 min about every 2 hours, in a lull when there is one (`breakRule: due`, [account](design/last-orders.md)); packers do not rest in the model, and the answer says so.
- Nothing shows yet that people want a list of moves: of 48 posts by small owners none asks for one, 17 ask where a product is ([locations](data/locations.md); search excerpts, so weak).
  The owner therefore chose to compare the room with a changed room ([design](design/two-rooms.md)); a list of products to move is not in version 1.
- **Meeting others costs too much** ([model check](data/model-check.md)). Against 2 million real picks of another
  warehouse, one person's pace agrees, but a colleague in the same aisle costs 7 s a pick here against 2 s there, and
  entering an aisle where somebody works costs about 50 s here and nothing there. The aisles here are 1.47 m and nobody can
  pass; how wide theirs were is unknown. So a crowding loss is a worst case for narrow aisles until the user can give the
  aisle width, and the people answer has to say so. In the visitor's own block nobody waits for another in an aisle at all (the answer says so, and `rooms --pass no` gives the busiest aisle's time instead).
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
- **Release** (decided by the owner, 2026-12-27): the package is called `warehouse-whatif`. `main` was merged once the answer page, the people answer and the new README were in (2026-12-27), and the page is
  at <https://yujinedu.github.io/3d-WMS-simulator/>; it is published again by hand (`pages.yml`). Putting the package on npm is a separate step that the owner starts.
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
| Layout | Any rectangular warehouse, more than 8 pickers | the single block with totes is built: `people --room`, `rooms` and the page's form take 1 to 20 aisles of 2.4 to 30 m ([how an owner measures](your-warehouse.md)); packing in the middle of the front wall or at either end of it (`packing=left|right`, command line only); the visitor's own list of where products stand (`--where`, command line only); two blocks, an L and packing on a side wall are refused with a reason |
| Model check | Public comparison with a real pick log | done once, published with its disagreements |
| Answers | The three answers as functions, a command and a report | People (`node lab/cli.js people <file>`) and Why ([how](design/why-late.md), `node lab/cli.js why <file> --pickers 4 --deadline 16:00`) work on the original layout and on the visitor's own block (`--room`) at the visitor's own pace (`pace=`, the form), with enough stock and no reach truck; on the page People takes any file and Why is the example's (with *Show me in 3D* at the late minute). Shelves ([two rooms](design/two-rooms.md)): the count of walking is built (`rooms`, the form's *What if I change it?*) and so is the People answer for each room; the single answer that sets the two days side by side with a range is not built |
| Site | Runs without a server, no inherited demo code or keys | done: `dist/` alone is the page; MIT licence and NOTICE added; published after the merge into `main` (owner, 2026-12-27) |
| Language | English first, Korean second | the page, the README and the answers of `people`, `why` and `rooms` are in both languages. Rough places: a range in a Korean table still says "to" ("6시간 14분 to 6시간 27분"), two sentences read clumsily (the list entry's "봄(으)로 보았습니다", "0.0% 더 걸음~10% 더 걸음"), and the reader's own notes about a file or a list stay English on the Korean page |
| Screen | Drop a file, fill the form, read three answers, watch why | at `ask/` (*My orders*, a function of the simulator, which is `/`; the old `/3d/` forwards to `/`): a dropped file is computed in the browser, equal to the command line down to the trial's end state; an unseen day took 14 s in Chrome on 4 CI cores. A dropped file is answered in Korean too, and the room form, the day in the visitor's own room in 3D (no door or columns; the shelves are the engine's, empty at the end; [note](design/room-in-3d.md)), the working day's fields and *Copy as text* / *Print* are in. Next: the drop zone on the first screen (it sits under the example), Firefox and Safari (only Chrome is checked) |
| Package | One command, small package, release, licence, newer dependencies | built and proven; released on GitHub as 0.1.0 (2026-12-28), not on npm ([package](design/package.md)): `npx <name> people orders.csv` and `npx <name>`, 3.0 MB, webpack 5.114 and Node 20/22/24 in CI, project files; named `warehouse-whatif`; npm and three.js ([plan](design/three-upgrade-plan.md)) wait for the owner |
