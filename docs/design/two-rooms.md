# Two rooms: what if I move my shelves? (design, 2026-12-27; the count of step 2 is built)

The third answer of [`product.md`](../product.md), chosen by the owner on 2026-12-27. A visitor drops the order file, describes the room as it is, changes
something, and sees both rooms side by side on their own orders. Second version, after an outside [review](two-rooms-review.md); what it changed is marked **(R)**.

## What the visitor sees

1. **The file**, as today.
2. **"Your room"**: how many aisles, how long, how wide, how many shelves one above the other, how many different products on one shelf of 1.2 m, and the inside width and depth of the building **(R)**. The
   drawing follows every number. Beside it: "2,304 places. Your file has 2,654 products."
3. **"What would you change?"**: the same form again, filled with the same numbers. One change is enough. Three buttons fill it in: *one aisle more, each shorter*;
   *wider aisles*; *best sellers next to packing*. Both drawings have one scale; a room that does not fit the building is drawn over its edge and said.
4. **At once, while the numbers change (R):** whether everything fits, the floor used, the spare places, and how far people walk for a day of these orders. All of this is counting, no simulation.
5. **Then the simulation**, which adds what counting cannot see: when the last order is packed, and with how many people. For example (numbers made up to show the words):

   > The changed room holds all your products, with 210 places to spare instead of 340. It is 1.9 m deeper.
   > People walk 11.8 km instead of 14.2 km on 6 August.
   > 3 people finish at 12:06 instead of 12:20, 10 to 19 minutes earlier in all 10 runs. To finish by 13:00 you need 3 people in both.
   > Not counted: moving the shelves, the days of disturbed work, and where you put things meanwhile.

## Decisions

1. **One day's products do not fill a shop.** The answer needs every product the shop holds, because the ones not ordered today stand in between. In a public shop
   (UCI Online Retail II, 604 days) a day sells 855 different products (median, at most 1,769), 30 days 2,654, 90 days 3,205, the whole file 4,985. So a room is filled from the whole file.
   A file of one day cannot say it: the form then asks "How many different products do you keep?", and without an answer it uses the day's own number and says that walking is
   then too short. Products that never sold are in no order file; the same question covers them.
2. **Where products stand decides who wins (R).** The review's pencil case: 24 trips for one product, and the narrow room wins at 10:42 against 11:30 when the product stands where past sales put it, but loses at 13:14 against 9:14 when
   the owner has moved it to the back. So:
   - *With a location file*, products stand where they stand today, and in the changed room they keep their order along the walk. Only then does the page say **"your room"**.
   - *Without one* the page says "a room of this shape", asks "Do your best sellers stand next to packing?", and with *I don't know* (the default) runs both rules: by the sales of the other days of the file (never of the day answered, that would be
     hindsight), and scattered by the seed. **When the rules disagree about the winner, no winner is named**; the page says what would settle it.
   - When one product carries more than a tenth of the day's trips, the page names it and says that its place alone can turn the answer.
3. **A room that cannot hold the products is refused** with the number that is missing and what would give it ("two shelves more in each bay, or one aisle more").
4. **Three verdicts, not two (R).** Runs are paired by seed. Equal signs in 5 of 5 pairs happen by luck in one case of 16, so there are at least 10 pairs, and fixed before the first run: a margin of 5 minutes or 2 % of the working day, whichever is larger.
   *Earlier* or *later*: the interval of the difference lies outside zero and its middle outside the margin. *No difference worth moving shelves for*: the whole interval lies inside the margin. Everything else: *These runs cannot tell*. A pair with a stalled run is kept and counted as "cannot tell".
   Pick times are drawn by picker and task: a changed route hands tasks to other people, so pairs share only part of their luck. How large that part is gets measured before the number of pairs is fixed.
5. **Both crews are searched.** The comparison is made at the crew the present room needs; the crew each room needs for the deadline is said as well. That is the sentence worth money.
6. **How people pass each other** was decided by the comparison of four rules ([`layout-study.md`](layout-study.md) section 9): they pass freely, nothing is charged, and aisle width changes how far they
   walk and nothing else; the form says so next to the width. A shop where only one person fits in an aisle gets no crew from the engine: the form asks, and the count gives the busiest aisle's minutes as a lower limit.
7. **Counting leads, the simulation has to earn its place (R).** When the simulation gives the same decision as the distance count, the page says so in those words. How often it does is measured on the public order days and published.
8. **People carry a tote** of about 4 shoe boxes in the visitor's room. The trolley of the footwear building holds 27, so a visitor's own room is not comparable with the answer for the built-in building, and
   the page never puts the two side by side. A shop that picks with a cart is told that this is not built.
9. **What cannot be said is refused in the form**, not approximated: a cross aisle in the middle, two blocks, L-shaped rooms, posts and doors in the way, packing elsewhere than at the front in the middle, more than 12 aisles or
   8 people, pallets and trucks.

## How we would know that it is wrong

- Two equal rooms give a difference of exactly 0, for every seed.
- One person, one order: the distance equals a sum worked out by hand on the drawing, in both rooms. The review's pencil case is one of the tests, both maps.
- The distance count is its own small program that does not use the engine. For one person the two agree. For several people their gap is what the simulation adds.
- **Published formulas** for the average walking distance in a one-block room, by number and length of aisles and picks per trip, say which shape is better and how much. The distance count has to agree with them on random places; this is evidence that was not made here.
- Relations that must hold, within the runs' own spread: the same room with longer aisles never means less walking; more room between racks never means less walking; best sellers next to packing never means
  more walking on days that sell like the days before; the order of rows in the file and the names of products change nothing.
- The room mirrored front to back in the plan gives the same answer. Today I/O stands on the south one of two middle rows when the number of aisles is even: this has to go or be shown not to matter.
- **All of these can pass on a wrong map of the shelves (R).** The check that would settle it is a real move: the same crew and orders before and after, with places and times measured. No public data of that kind is known to us. Until somebody gives it, the page says
  "This comparison was never checked against a real move", and the first shop that moves its shelves and shares its times is worth more than any test here.

## The count (step 2, built 2026-12-27)

`lab/lib/roomCount.js` answers, for one room and one day, without the engine: places, products, spare or missing, the floor
(width across the aisles, depth from the back wall to the front wall with the 4 m packing strip), whether it fits the
building and, when it does not, the smallest single change that would (a shelf more, an aisle more, longer aisles; or
fewer, shorter or narrower aisles when the building is too small); then trips, metres in total, per order and per trip, the time at
1.2 m/s, and every product on more than a tenth of the trips. `compareRooms` does it for `now` and `changed` and gives the
differences. It is pure and imports nothing: a key press with 2,000 order rows in a room of 8,640 places takes about 6 ms
(`prepareDay`, once per file and day, 11 ms). Tests: `lab/test/test_room_count.js`, the first part of `npm run test:lab`.

- **Geometry:** the pilot's block (branch `YUjinEDU/product-layout-study`, `floorPlan.js` `BLOCK` and `buildBlockFloor`), its few
  numbers written down once in `PILOT`. A test compares them with the pilot's own as soon as both are in one tree; until then it prints that it skipped.
  It was run once against that branch's files (`ROOM_COUNT_PILOT=<a copy of its src/core>`): `BLOCK`, the aisle lines, I/O, rack
  ends, the depth and the order in which products take places agree in all 45 rooms of the test.
- **Trips** as the engine makes them (`routing.js` `batchStops`, the pilot's tote of 4 units): orders in time order, an order
  larger than a tote cut into totes, next fit. Two differences, both said in the file: a large order is cut along the walk
  (nearest packing first), not in file order; and the day is one wave.
- **The way through the aisles** is the engine's (`planWaveRoute`, which the study's `shipped` policy takes): on 2,700 random
  trips in 45 rooms the count equals it to 1e-6 m. It is not always the shortest walk: against a brute-force shortest tour on
  3,600 random trips of 1 to 4 places it is the shortest in 85 %, and 2.2 % longer over all walking (40 % at most on one trip),
  because it visits the aisles in order across the block and never enters one aisle from both ends.
- **Where products stand:** best sellers by the sales of the file's *other* days, ranked as the pilot ranks places
  (`blockLayout.js`: distance from I/O, waist-high shelves first; ties by units, rows and first sale, the name last); scattered
  over the whole room by a seed; or a list. In the changed room a listed or scattered product keeps its number along the walk
  (the 40th place from packing stays the 40th); in a smaller room the last ones close up at its end in the same order. A file
  of one day cannot say who sells best without hindsight, so best sellers is refused there.

### How the count was checked

- **Pencil cases** worked out in the test's comments: the pilot's own hand numbers (one place 23.3, 8.7 and 13.5 m, three
  places 39.5 m), five places in the review's narrow room by the dynamic programme by hand (64.5 m), and the review's case:
  24 trips of 8.1 m (narrow) and 10.5 m (wide) by past sales, 15.7 and 3.7 m on the actual map.
- **Published formulas.** Read first-hand: Roodbergen and Vis (2006), *A model for warehouse layout*, IIE Transactions 38,
  799-811: expected aisles visited (eq. 1), S-shape with its turn correction (eqs. 2-3), largest gap (p. 803 and Table 1),
  cross-aisle travel (eqs. 6-7), the middle of the front as the best depot (Theorem 1). Coded in
  `lab/test/room_count_formulas.js`, they give RV06's printed S-shape formula column (Table 2) to 0.1 m in all 22 rows and
  the 11 largest-gap values with the depot at the left that could be read from Table 3 (its formula column came out of the
  PDF's text out of order), and the walks coded here give their simulated columns (Tables 2 and 3) to 3 %. The papers were
  found and read by a helper agent; its transcription was checked against the PDF's text (the table rows) and by these numbers. Hall (1993) was **not** read: only the "Hall" column
  RV06 prints is quoted (for 10 m, 7 aisles, 10 places: Hall 103.7 m, their formula 97.7, their simulation 97.4).
  Bartholdi and Hackman, *Warehouse & Distribution Science* (version 0.98.1, chapter 10), was searched in full: it routes by
  the Ratliff-Rosenthal programme and gives no closed form. No published form for the return policy or for midpoint was
  found in what was read; the return form in the test is derived here under RV06's assumptions, and the walks agree with it within sampling error.

  In the count's own rooms (1.5 m aisles, so aisles 2.5 m apart as in RV06; packing in the middle of the front), a few of
  the 36 rows the test prints (metres a trip, random places; `node lab/test/room_count_formulas.js` prints all):

  | aisles | length | places | S-shape (RV06) | largest gap (RV06) | return (derived) | the count |
  |---:|---:|---:|---:|---:|---:|---:|
  | 5 | 7.2 m | 1 | 15.2 | 15.2 | 15.7 | 15.5 |
  | 5 | 7.2 m | 4 | 42.4 | 39.2 | 45.6 | 38.5 |
  | 8 | 12 m | 4 | 71.3 | 63.7 | 74.8 | 62.9 |
  | 12 | 3.6 m | 4 | 56.5 | 53.8 | 58.6 | 54.0 |
  | 12 | 12 m | 10 | 147.1 | 124.1 | 160.3 | 128.5 |

  On every random trip the count walks no more than S-shape or return (the test asserts it trip by trip); with a tote's 4
  places it is within 1 % of largest gap on average, with 10 places up to 3.5 % above it. Where the assumptions differ:
  RV06 has one cross-aisle width, here the front one is 2.5 m and the back one 1.5 m, so a lone or last aisle walked in and
  out from the front costs 0.5 m more than their formula says (the 1-place rows); RV06's places are continuous, the count's
  stand at bay centres (no difference above 0.1 m in the table); both walk the aisle's centre line and the cross aisles'
  centre lines; RV06's S-shape turns right after the last place of an odd last aisle, while Hall and Kunder-Gudehus count a
  full in-and-out there (RV06 p. 802, so second-hand for Hall). The pilot puts I/O on the south one of the two middle aisles
  when there is an even number of aisles; RV06's best depot, and `packingAt: "middle"`, is the middle of the front.
- **Relations:** equal rooms give exactly 0 under every rule; with the same places, longer aisles and wider aisles never walk
  less; shuffled rows and renamed products whose names keep their order change nothing. The relation fails in two places,
  printed by the test: names in another order move products that sold exactly alike (on a made-up file 32 of 238 products on
  the other days: best sellers walks 0.9 % less, scattered 0.2 % more); and with the pilot's I/O a room and its mirror image
  walk 0.24 % and 0.13 % apart for 6 and 8 aisles (equal for odd numbers and for packing in the middle).
- **A test that can fail:** three planted errors, each a string in `roomCount.js` changed as it loads
  (`lab/test/mutate_room_count.js`): the front cross aisle left out, one way into an aisle instead of there and back, and
  products placed by the day answered. The cases catch each one.

### The engine's room (step 2, built 2026-12-27)

The simulation's room holds the visitor's products, placed by the count. `lab/lib/roomFill.js` `fillRoom(room, text, { day,
places, read })` reads the whole file (`readTable`, the same column options), prepares the day answered (`dayInputs`,
`prepareDay`) and calls `countRoom`. It then writes the count's `slotOf` out as `placement`, a list of
`[place id, product]` in walk order, using the count's own `placesOf`. There is one placing, roomCount's; the engine gets
its result as data and `roomCount.js` is unchanged.
- **The job** takes `fill.layout`: the block keys plus `productsPerShelf` and `placement` (`lab/lib/layout.js`).
  `freeze` keeps the list by hash, as it keeps a slotting file, and `buildBlockLayout` (`src/core/sim/blockLayout.js`)
  stands each product where the list says. Without a placement, a block holds the dataset's footwear by demand, as before.
- **Keys.** Product `p` is the engine's ref `p` with no size, so its stock key is `p|`. The orders are read against
  the file's own products, `fill.warehouse` or `productsWarehouse(text)` before the day is known, so nothing is mapped;
  the keys get their `|` after reading. The pick records name products as the file writes them.
- **Refused in words:**
  - `skuMapping: "by-demand"` with such a room;
  - `packingAt: "middle"` (the engine builds packing where the pilot has it, so the count must use the same);
  - a file of several days without the day answered;
  - more products on a shelf than `productsPerShelf`;
  - `productsPerShelf` without a placement.
- **Per shelf:** any number from 1 to 40, as in the count. A pick stands at the bay's middle whatever the cell
  (`picking.js`: `slot.x` is the shelf's `sx`), and the count walks to the same point.
- **Checked** by `lab/test/test_room_fill.js`. The jobs are built through `question.js` `open`/`forDay`/`base`
  unchanged. Every pick of the run is at the count's place for its product under best sellers (webshop, its second day),
  scattered (seed 7) and a given list, and in a changed room the list carried over by `compareRooms` (203 of 216
  products move). Every order of the day is packed, and there is one pick confirmation per unit.

### The engine's metres against the count's (2026-12-27)

This is the strongest check we have, because the two sides were written by different people. One picker walks one day in
the engine, and its metres, summed tick by tick from its positions, are compared with the metres the count gives for the
same room and places. `lab/test/room_metres.js` covers 20 rooms drawn by seed 20261227 over the form's range and the three
rules: 120 runs, about 2.5 min in one process.
- **Best sellers:** webshop.csv 2026-11-03, ranked by its other day.
- **Scattered:** orders.csv, a seed per room.
- **A given list:** orders.csv, the places of another seed written out.

Each case runs twice:
- **One wave** of the whole day, released at once, so that the trips are equal by construction.
- **As `people` builds it:** waves of 24 lines or 30 min, released as the orders arrive.

Every term below holds in all 120 runs. The terms are named and counted from the floor's own numbers:

| Term | What | Size (all runs) |
|---|---|---|
| the count | the count's metres for the same trips | 72 % of what is walked |
| U | every plan walks on from I/O to the unload place at the table: plan = the count's walk over the plan's own stops + U, to 1e-9 on every trip | in the packing legs |
| A, B | staging to I/O, and the unload place back to staging, once a trip | in the packing legs |
| D | `picking.js` leads the last leg to the table straight for its last 1.6 m, not on the plan's L: saved once a trip | in the packing legs |
| packing legs U + A + B − D | together | 24 % |
| lanes | a leg along a cross aisle walks 0.5 m beside the line and steps on and off it: the leftover lies in [0, 0.6 m × lane legs] | 2.0 % |
| large orders | trips holding a piece of an order larger than the tote: the engine cuts such an order in file order, the count along the walk; every other trip walks exactly the count's metres for it | 2.2 % (on orders.csv −1.7 to +8.0 % of the count) |
| waves | `people`'s waves never share a tote: the count made again wave by wave equals the engine's trips one by one | −0.3 to +15.4 % more metres than one wave of the day |

So the two agree: the engine's trips are the count's trips (one by one, the same orders in the same order) and walk the
count's metres, apart from the large-order cut and the terms above.

**What the check found wrong in the count.** It says that the steps from the cross aisle to the packing table and back
are "the same in every room of the same width". They are not. U + A + B − D is 11.7 to 13.4 m a trip over the 20
rooms, and it turns on the number of aisles:
- With an odd number, I/O stands on the middle aisle's line, 0.9 m north of the table, and staging to I/O is 5.85 m.
- With an even number, I/O stands on the south one of the two middle aisles, and staging to I/O is 4.15 to 4.30 m,
  depending on the width.

One aisle more or fewer, the form's own button, therefore moves every trip by about 1.6 m. On the webshop day (26 trips)
that is about 42 m against the count's 96 to 400 m, enough to cross the 2 % margin for walking. `roomCount.js` should add
U + A + B − D per trip from the pilot's numbers, or the page should not compare rooms of odd and even aisle counts on
walking alone. This is not changed here: `roomCount.js` is the count's own file, and the choice belongs with it.

## How often can the page name a winner? (counting only, 2026-12-27)

The button *one aisle more, each shorter* on 20 days of real order files, by the count alone, under both rules for places.
The method was fixed before the first run (header of `scripts/room_days.js`): every day but the first and the last, 20 of
them evenly spaced; the room now has 8 aisles of 12 m, 1.5 m clear, 6 products a shelf and the fewest shelves that hold every
product of the file; the changed room has 9 aisles, each as short as still holds them. Best sellers by the file's other days;
scattered with seeds 1 to 10. A rule names a winner when walking differs by more than 2 %; scattered only when the mean over
the seeds does and every seed has the same sign, otherwise *cannot tell*.

**Correction to the method after its first run** (found in review, before anything was published): the first run drew a
new scattered map in the changed room, so one seed compared two unrelated maps. The map is now drawn once in the room as it is
and carried over (each product keeps its order along the walk, as with a location list), and the order it is drawn from no
longer depends on product names (ties of best sellers likewise: units, then rows, then the first sale, the name last). The
first run's numbers stand in brackets.

| Orders | Days | Best sellers: changed / same / now | Scattered: changed / cannot tell | Both name the same winner | Only one names a winner | Neither | Opposite winners | Days with a carrier |
|---|---:|---|---|---:|---:|---:|---:|---:|
| UCI Online Retail II, quantities as given | 20 | 0 / 20 / 0 | 20 / 0 (1 / 19) | 0 (0) | 20 | 0 | 0 (0) | 3 |
| the same without postage, fees and manual lines | 20 | 0 / 20 / 0 | 20 / 0 (4 / 16) | 0 (0) | 20 | 0 | 0 (0) | 3 |
| the same, every row one box | 20 | 19 / 1 / 0 (15 / 5 / 0) | 13 / 7 (14 / 6) | 13 (10) | 6 | 1 | 0 (0) | 0 |
| the footwear warehouse (`data/waves.json`) | 20 | 4 / 15 / 1 (1 / 17 / 2) | 15 / 5 (6 / 14) | 2 (1) | 14 | 3 | 1 (0) | 4 |
| `src/ask/examples/footwear-2023-01-12.csv` alone | 1 | refused (one day) | 1 / 0 (1 / 0) | - | 1 | - | - | 0 |

What it says:

- **The two rules see different sizes of the same effect.** Scattered: the changed room walks 2.2 to 3.4 % less on every UCI
  day (each of the ten maps 1.7 to 4.6 % less), 1.2 to 5.1 % less on the footwear days. Best sellers next to packing: +0.1 to
  −1.6 % on UCI, +3.3 to −3.8 % on the footwear days, because the products that walk most stand near packing in both rooms
  and shorter aisles help only the ones further in. So with a 2 % margin best sellers mostly says *no difference worth moving
  shelves for* and scattered says *the changed room*: they name the same winner on 0 to 13 days of 20, depending on the
  file, and opposite winners on one day of 80 (a footwear day of one order of 1,909 boxes, where best sellers walks 3.3 % more).
- **Correction at the merge (2026-12-27): the 3 % is not the shape of the aisles.** The changed room of the table also has a tenth fewer places (UCI 5,184 instead of 5,760; footwear 2,592 instead of 2,880), so scattered products
  have fewer empty places between them. Put between the two a room with the aisles as they are, each one bay shorter (8 aisles of 9 bays: exactly as many places as 9 aisles of 8 bays), and the difference falls into two parts. Same 20 days, scattered
  with seeds 1 to 5, mean over the days (range of the days):

  | Places | File | The whole difference | Only fewer empty places | Only the shape |
  |---|---|---:|---:|---:|
  | Scattered | UCI Online Retail II | −3.0 % (−3.4 to −2.2) | −3.3 % (−3.5 to −3.0) | +0.3 % (0.0 to +1.0) |
  | Scattered | the footwear warehouse | −2.8 % (−5.9 to −1.0) | −3.4 % (−5.7 to −1.9) | +0.5 % (−0.6 to +2.0) |
  | Best sellers | UCI Online Retail II | −0.6 % (−1.6 to +0.1) | −0.4 % (−0.8 to −0.1) | −0.2 % (−0.8 to +0.2) |
  | Best sellers | the footwear warehouse | −1.0 % (−3.8 to +3.3) | −0.4 % (−1.6 to +3.0) | −0.6 % (−2.9 to +1.3) |

  With the number of places held equal, one aisle more and each shorter makes no difference worth moving shelves for, under either rule. The whole gain is had by leaving the farthest places empty, without moving a shelf. So **the page always shows
  the two parts apart**, and "changed" in the table above must not be read as "this shape is better".
- **What decides is whether the visitor's best sellers stand next to packing**, which is the question the design already asks
  ("Do your best sellers stand next to packing?"): scattered products gain from a tighter room, products already sorted by sales hardly do.
- **One product carries more than a tenth of the trips** on 3 days of 20 in UCI (stock codes 84077, 62018 and 22197: shelf
  products, not postage) and on 4 of 20 footwear days (one style in several sizes, each size more than a tenth). With UCI's
  wholesale quantities a tote of 4 is filled by one row (a row of 24 is six trips), so a big row is a carrier; counted as one
  box a row, no day has one.
- **A file of one day builds the wrong room:** its 260 products need one shelf, the changed room is far smaller, and it walks
  23 % less (29 % in the first run). That is decision 1's "walking is then too short", measured: without the number of
  products kept, the page should not compare rooms.
- These are walking metres only. Whether 3 % less walking moves the finish time by more than the simulation's margin (decision 4)
  is step 5's question.

## Decided at the merge of the count (2026-12-27)

- **Packing point:** where the engine has it (`packingAt: "pilot"`), so that the count and the simulation of step 5 are about the same room. The price, 0.1 to 0.2 % between a room and its mirror image with an even number of aisles, is far below the margin.
- **"Fits your building"** is said only as far as it is known. The count knows the shelves, the aisles and the packing strip; the tables may need more width than a narrow block has. So when the block does not fit, the page says *does not fit*; when it does,
  it says *the shelves fit* and gives the metres left beside them, never *your warehouse fits*.
- **Margin for walking:** 2 %, the same as for finish times. Below it the page says *about the same*. Walking alone never names a winner; it says what changes and why.

## Interfaces

- `people` takes `room` (`lab/lib/layout.js` block keys, plus products on a shelf and the rule for places) and hands it on through `question.js base()`.
- `lab/lib/roomCount.js`: fit, floor, spare places, walking distance; pure, fast enough to follow the form as it is typed.
- `lab/tools/rooms.js`: the inputs of `people` plus `now`, `changed` and optionally `locations`; returns the counts, the two people answers, the paired difference with its verdict, `assumed`, `notCounted`. `node lab/cli.js rooms orders.csv --now '{"aisles":6}' --changed '{"aisles":7}'`.
- The page asks the same functions in the same workers; nothing leaves the computer.

### No room stalls (liveness, 2026-12-27)

`scripts/sweep_rooms.js` covers every room the form allows: 4 to 12 aisles, 3 to 10 bays, 1.2 to 2.4 m, 1 to 6 shelves
and 1 to 40 products a shelf, with crews of 1 to 8. Each job is built as `people` builds it in a room of the file's own
products and is watched by the strict watch:
- gridlock and stalls of 600 s, silent stops of 3 s, locks and places;
- check C, people against people, is off by name, since bodies may overlap;
- a short pick is a failure too.

**The sample was fixed before the run.** Seed 20261228 draws 320 runs. The 8 corners are forced in first: the smallest
and the largest room, 1 shelf and 6, 1.2 m and 2.4 m, crew 8, and crew 1 in the largest room. Each room gets a bundled
order file it can hold. One room too small for any of them got more products on a shelf, and that is counted. The list
(`lab/test/room_liveness_sample.json`) was committed and pushed as `dfba3c2` before the first run, and `--run` refuses a
list the seed does not draw.

**The harness was checked first.** It was smoked on another seed (7, 12 runs, 0 failed), and it fails as it should when a
planted error makes people block each other: gridlock, 8 stalls and 8 silent stops on one run.

**Result: 0 of 320 runs stuck, short or thrown.** That is 9.8 min of CPU and 5.2 min of wall time with 2 processes,
twice: a second, identical run named the runs that ran out of hours.
- 13 runs did not finish within `people`'s hours. Every one was crew 1 on the long days: `long_orders` (7),
  `morning_peak` (5) and `single_lines` (1).
- They were watched for the whole run with no finding, so they count as live, not as finished.

### What `people` has to pass to run in a room (hand-over, 2026-12-27)

`lab/tools/people.js`, `question.js` and `crew.js` are not changed here. `lab/test/test_room_fill.js` part 4 makes this
call and runs it.

```js
const { fillRoom, productsWarehouse } = require("../lib/roomFill");
// input.room: roomCount's form { aisles, aisleLengthM, aisleWidthM, levels, productsPerShelf }, optionally productsKept,
// buildingWidthM and buildingDepthM; input.places: { rule: "sellers" | "scattered" | "given", seed, list }.
const read = { columns: input.columns, dateOrder: input.dateOrder };
const warehouse = productsWarehouse(info.text, read);   // instead of floor({ strategy, layout: null }, {}).warehouse
const q = open(info, input, warehouse);                  // so day.mapping is null and base() adds no skuMapping
for (const ask of q.asks) {
  const day = q.forDay(ask);
  const fill = fillRoom(input.room, info.text, { day: day.day ? day.day.used : null, places: input.places, read });
  const base = { ...q.base(file, day, { packers }), layout: fill.layout };
  // ... the trials as today: freeze({ ...base, pickers, packers, seed }, baseDir)
  // the slow case (layout-study.md section 9): the recommended crew once more with
  //   freeze({ ...base, pickers: crew, packers, seed, rules: { ...base.rules, companySec: 6 } }, baseDir)
}
```

- `fillRoom` takes the whole file (`info.text`), not the day's text. The products not ordered on the day stand in
  between (decision 1), and best sellers are ranked by the other days.
- `fill.count` is the count for the same room and day: fit, walking, and the products that carry the day. The packing
  legs it leaves out differ between odd and even aisle counts (above).
- Every refusal is a thrown sentence:
  - a room too small (with the count's numbers);
  - `packingAt: "middle"`;
  - several days and no day;
  - best sellers on a file of one day;
  - `skuMapping: "by-demand"` with such a room.
- A shop where only one person fits in an aisle gets no crew from this engine (layout-study.md section 9, "Decided"):
  the form asks, and the count's busiest aisle gives the lower limit.

## Order of work

| Step | What | Waits for |
|---|---|---|
| 1 | Which rule for passing; no run may stall | done: free, 0 s ([layout-study.md](layout-study.md) section 9) |
| 2 | The room is filled with the file's own products; `roomCount.js` with the formula check | done: the count ([below](#the-count-step-2-built-2026-12-27)) and the engine's side ([its room](#the-engines-room-step-2-built-2026-12-27)) |
| 3 | `people` takes a room | 2, and the change to `people` that is under way |
| 4 | A location file puts each product where it stands today **(R: moved before the page)**; its exam exists (branch `product-catalogue`) | the order reader's work under way |
| 5 | `rooms`, the verdicts, the checks above | 3 |
| 6 | The form, the drawings and the answer on the page | 5, and the page's own work under way |

## What I am least sure of

- The tote of 4 shoe boxes decides how often people walk back to packing, and so how much a room can matter at all. It is a guess.
- Whether owners change shelves at all: 7 of 48 posts by small owners ask for a plan or a numbering of the room ([locations](../data/locations.md)); none asks for this comparison in these words.
- Products are one per place. A shop that keeps one product in several places, or several products in one box, walks differently.
- An owner with only an order file may know neither how many products they keep nor how many stand on a shelf, above all with mixed sizes.
