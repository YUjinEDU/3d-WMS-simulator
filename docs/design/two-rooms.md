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
   The difference in walking comes in two parts, from the number of places and from the shape, whenever they can be told
   apart ([below](#how-often-can-the-page-name-a-winner-counting-only-2026-12-27)). When the room has spare places, a third
   column beside *now* and *changed*: the room now with its products closed up towards packing, no shelf moved. The form
   asks "Can two people pass each other in your aisles?"; for *no* the page gives how long the busiest aisle is in use
   ([below](#when-only-one-person-fits-in-an-aisle-counting-only-2026-12-27)).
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
     hindsight), and scattered by the seed. **When the rules disagree about the winner, no winner is named**; the page says what would settle it. (So the rooms tool still does; the page's form, since 2026-12-27, counts the room people play, best sellers beside packing, and says it assumed so: "I don't know" in the form, below.)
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
1.2 m/s, every product on more than a tenth of the trips, and the minutes each aisle is in use (`occupancy`). `compareRooms`
does it for `now` and `changed` and gives the differences, the difference in walking in two parts through a room in between
(`parts`, with `exact` when that room is a real one), and the room now closed up (`closeUp`). It is pure and imports nothing: a key press with 2,000 order rows in a room of 8,640 places takes about 6 ms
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
rules: 120 runs, about 2.5 min in one process. The numbers below are from the run after the packing legs were fixed
(next section, 2026-12-27); the run before, at `69e8703`, is in brackets.
- **Best sellers:** webshop.csv 2026-11-03, ranked by its other day.
- **Scattered:** orders.csv, a seed per room.
- **A given list:** orders.csv, the places of another seed written out.

Each case runs twice:
- **One wave** of the whole day, released at once, so that the trips are equal by construction.
- **As `people` builds it:** waves of 24 lines or 30 min, released as the orders arrive.

Every term below holds in all 120 runs. The terms are named and counted from the floor's own numbers:

| Term | What | Size (all runs) |
|---|---|---|
| the count | the count's metres for the same trips, its packing legs included | 95.8 % of what is walked (72 %, without the packing legs) |
| U | every plan walks on from I/O to the unload place at the table: plan = the count's walk over the plan's own stops + U, to 1e-9 on every trip | in the packing legs |
| A, B | staging to I/O, and the unload place back to staging, once a trip | in the packing legs |
| D | `picking.js` leads the last leg to the table straight for its last 1.6 m, not on the plan's L: saved once a trip | in the packing legs |
| packing legs U + A + B − D | together; now counted by the count (the room's `geometryOf(room).legsM`), 10.8358 m a trip in every room whose first table and waiting place stand where they did before [the fold](#the-room-holds-its-crew-2026-12-27) (13.4358 m before the waiting places were fixed) | 21.6 % (25.0 %), inside the count |
| lanes | a leg along a cross aisle walks 0.5 m beside the line and steps on and off it: the leftover lies in [0, 0.6 m × lane legs] | 2.0 % |
| large orders | trips holding a piece of an order larger than the tote: the engine cuts such an order in file order, the count along the walk. Each such trip walks exactly what the count gives for the same pieces cut in file order (to 1e-6 m); every other trip walks exactly the count's metres for it | 2.2 % (on orders.csv −1.1 to +6.0 % of the count; −1.7 to +8.0 % of the count without its legs) |
| waves | `people`'s waves never share a tote: the count made again wave by wave equals the engine's trips one by one | +0.1 to +15.4 % more metres than one wave of the day (−0.3 to +15.4 %; a wave's extra trips now carry their legs too) |

So the two agree: the engine's trips are the count's trips (one by one, the same orders in the same order) and walk the
count's metres, apart from the large-order cut and the terms above.

With `people`'s waves: 95.7 % of what is walked, of it 21.6 % packing legs; lanes 2.1 %; large orders 2.2 % (one wave of
the day: 95.6 %). That is for one picker and one table staffed, as the check runs it. With more packers the engine staffs
more tables, but the waiting places no longer move with them ([the waiting places](#the-waiting-places-found-and-fixed-2026-12-27)),
and the pickers' walk a trip does not grow with the packers: `lab/test/room_packers.js` measures it with 6 pickers.

### The packing legs (found 2026-12-27, fixed the same day)

**What the check found wrong in the count.** It said that the steps from the cross aisle to the packing table and back
are "the same in every room of the same width". They are not. U + A + B − D, computed from the floor's own numbers for
every room of the form, is 13.44 m a trip with an odd number of aisles and 11.69 to 12.11 m with an even number (by
width):
- With an odd number, I/O stands on the middle aisle's line, 0.9 m north of the table.
- With an even number, I/O stands on the south one of the two middle aisles, nearer the table.

One aisle more or fewer, the form's own button, therefore moves every trip by 1.32 to 1.75 m. On the webshop day (26
trips) that is 34 to 46 m, against the count's 96 to 400 m in the drawn rooms: enough to cross the 2 % margin for
walking.

**Fixed at the source.** Nobody's building has its packing tables move with the number of aisles, so the floor no longer
does either: `floorPlan.js buildBlockFloor` stands the tables, the unload places, the waiting places and the doors centred
on I/O, not on the depth of the block. With an odd number of aisles nothing moves (I/O is the middle of the block); with an
even number everything at packing stands half an aisle pitch further south, and the hall's south wall follows (4 aisles
of 1.2 m: 10.9 m instead of 10.0). U + A + B − D is then 13.4358 m a trip in every room of the form (4 to 12 aisles, 1.2 to
2.4 m; `test_room_count.js` measures it on the pilot's floor in 45 rooms, `room_metres.js` in the engine in 20).
`roomCount.js` counts it once a trip (`packingLegsOf`, read off the floor's first table and waiting place; 10.8358 m since the waiting
places were fixed, except in narrow rooms that fold them in ([the room holds its crew](#the-room-holds-its-crew-2026-12-27)), [below](#the-waiting-places-found-and-fixed-2026-12-27)), so its metres and per cents are of nearly all the walking (the
lanes and the large-order cut are what is left). A difference between two rooms in metres is unchanged by it (the trips are
the same in both rooms); a difference in per cent is smaller, since it is now of more metres.

What moved with it:
- Pencils: `test_floor.js` section 6 (4 aisles of 1.5 m): tables at z 7.15 / 5.35 / 8.95 / 3.55 (were 5.9 / 4.1 / 7.7 /
  2.3), staging to I/O 5.85 m (4.6), packing to A, B or C and back 36.6 / 22.0 / 26.8 m (35.3 / 20.7 / 25.5).
  `test_tote.js` A (4 aisles of 1.2 m): the pencil 38.24 m (36.91), walked 39.93 m (38.60); the 1.69 m of lanes is
  unchanged. The count's own pencils (`room_count_cases.js`) now add 13.4358 m a trip.
- Results recorded before on block floors with an even number of aisles (layout-study.md sections 8 and 9: 4 and 8
  aisles) had the tables half a pitch further north; they are not run again.
- Liveness: the runs of the sample with an even number of aisles again ([below](#no-room-stalls-liveness-2026-12-27)).
- The winner table: counted again ([below](#how-often-can-the-page-name-a-winner-counting-only-2026-12-27)).

### The waiting places (found and fixed 2026-12-27)

**What was wrong.** The engine staffs one packing table for each packer, and the pickers' waiting places stood beyond
the staffed tables. Each pair of packers therefore moved every picker's waiting place 1.8 m further out, and every trip of
every picker walked 3.6 m more, at the first table too. Picker 0's legs were 13.44 m with 1 or 2 packers, 17.04 with 3 or 4,
20.64 with 5 or 6 and 24.24 with 7 or 8, in every room. So a packer more cost the pickers walking. Found in the decision-7
runs: on seed 11001, 8 pickers with 8 packers finished later than with 3 in all four rooms. The count kept 13.44 m, so it
counted less than the walk at any crew with more than 2 packers. Nobody's building moves its waiting place when one more
packer comes in, so this is the same kind of fault as the even aisles.

**Fixed at the source.** `floorPlan.js buildBlockFloor` stands the waiting places at fixed places that depend on neither
the staffing nor the room: a column 0.5 m into the packing strip, 1.2 m south of I/O's row, 1.2 m north, then 0.9 m further
each, by turns. The hall is drawn round the block, all eight tables and the waiting places, so it does not change with the
staffing either. What may still change with the crew is only the walk to a table further out (tables 3 to 8), because
that is real.

**The count.** The count's packing legs are now the leg from the first waiting place to the first table and back: 10.8358 m a trip
(0.8 m out of the strip, 1.2 m to I/O's row and 2.55 m to the walkway at the cross aisle; 2.15 m + hypot(1.6, 0.9) to the
unload place; 2.3 m back). `test_room_count.js` measures it in 45 rooms, `room_metres.js` in the engine in 20. Not counted:
the waiting places of the second and later pickers lie further out, and their legs are longer by 0, 1.8, 1.8, 3.6, 3.6, 5.4,
5.4 and 7.2 m a trip for pickers 1 to 8. For a crew of n pickers whose trips are spread evenly, the count therefore
leaves out 0.9 m a trip with 2 pickers, 1.8 with 4, 2.7 with 6 and 3.6 with 8, whatever the number of packers; the outer
tables add 0.07 m more (room_packers below). In a comparison of two rooms at the same crew this is the same in both, so the
metres between them do not move; for the metres of one room, or between crews, it is more than the 1 m a trip the
the project allowed. Whether the count should take the number of pickers is open (asked 2026-12-27).

**The check that would have caught it.** `lab/test/room_packers.js` runs long_orders.csv in one room (6 aisles of 7.2 m,
scattered places) with 6 pickers, 1 to 8 packers and seeds 11001 to 11003. Each time a picker stands at table k's unload place, its
trip may walk what table k costs more than the first table, from that picker's own waiting place on the floor with one
packer. The pickers' metres a trip may grow by that and 0.6 m of lanes, no more. The mean finish may be later than the best
with fewer packers by at most decision 4's margin (5 min or 2 %). On the floor before the fix it fails 7 times. Walking
fails at 3 to 8 packers (+1.52 to +10.51 m a trip, with at most 0.17 m allowed by the tables used), and the finish fails at
5 packers (122.3 min against 117.2 with 3). After the fix it passes (tables used allow +0.07 m):

| packers | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| last order packed (min, mean of 3 seeds) | 178.1 | 117.9 | 115.0 | 117.6 | 117.4 | 115.4 | 115.4 | 115.1 |
| metres a trip, all pickers | 57.20 | 56.04 | 56.03 | 56.00 | 56.00 | 56.00 | 56.00 | 56.00 |

From 2 to 8 packers the walk a trip moves by at most 0.04 m, and from 1 to 2 it falls by 1.2 m. So the count does not need
the number of packers: at 3 or more it is off from the walk by what it is off at 2, within 0.04 m a trip. The finish at 4
and 5 packers is 2.6 and 2.4 min later than at 3, with the walk flat; that is who packs what, inside the margin.

What moved with it:
- `test_floor.js` section 6: staging at (10.5, 7.45); staging to I/O 4.55 m; packing to A, B or C and back at least 34.0 /
  19.4 / 24.2 m. It also checks that the waiting places and the walls with 8 tables staffed equal those with 1, and that a body at any waiting place
  clears by a body's width (0.6 m) every way somebody else walks there with all eight tables staffed: the last legs to the
  unload places, the unload places, and the other pickers' walks to I/O and back (the nearest was 0.68 m; since the fold it is checked for the crew each room holds, with its tables staffed, and the nearest is 0.60 m). The liveness
  sweep's watch has check C, people against people, off by name, so it does not show this; this check does.
- `test_tote.js` A: the pencil 35.64 m, walked 37.33 m (the 1.69 m of lanes is unchanged).
- The count's own pencils add 10.8358 m a trip.
- Results recorded before with more than 2 packers walked the longer legs; they are not run again here. The decision-7 pairs
  run again once the crew search is fixed ([below](#does-the-simulation-earn-its-place-the-first-result-2026-12-27)).

### The room holds its crew (2026-12-27)

**What was wrong.** The tables and waiting places stood round I/O by turns, 1.8 m and 0.9 m apart, whatever the width of
the room. In a narrow room the outer ones stood beyond the side of the shelving: in the garage (2 aisles of 1.2 m, 4.4 m
wide) the fourth waiting place stood 1.2 m outside it, and 8 tables reached about 6 m past a block at an end of the front.
The 3D room drew its walls round them, so the visitor saw a room wider than the one they drew. A table outside the wall was
never right.

**The fold.** `floorPlan.js buildBlockFloor` folds the tables and waiting places into the width, in order, first the tables:
- A place is kept where it was when it fits: a table 0.3 m inside each side wall (`FOLD_TABLE_MARGIN`), a waiting place 0.4 m
  (`FOLD_WAIT_MARGIN`), a waiting place also 0.6 m clear of I/O's row and of the last leg to every table inside the width,
  and none nearer than a pitch to a place before it (1.8 m for tables, 0.9 m for waiting places).
- A place that does not fit goes to the free place that fits nearest to where packing stands (I/O's row for waiting places,
  the middle of the tables for tables), on a 0.05 m grid, the inner side first on a tie.
- A place with no room left steps outward a pitch at a time from where it was, as before. It lies outside the margins, and no
  crew the room holds uses it.

Every room the form takes, with any staffing, whose places all fitted is unchanged: all 1,536 room and staffing
combinations checked against the floor before the fold (1 to 20 aisles, 1.2 to 2.4 m, the three packing places, 1 to 8
tables). The hall (CAD) is untouched and the goldens are byte-identical. `test_floor.js` checks the floor by hand (4 aisles
of 1.5 m with packing in the middle: tables at z 7.15, 5.35, 3.55 and 1.75; 8.95 is within 0.3 m of the side wall) and that a
body at any of the eight waiting places (the crew's, and the far ones where the sim's pickers beyond the crew stand all day)
clears every way the crew the room holds walks there by 0.6 m (nearest 0.60).

**`roomHolds(room)`** (`floorPlan.js`, beside `buildBlockFloor`) gives the crew a room has room for: `{ packers, pickers }`,
the leading tables and waiting places inside the width. It depends on the aisles, their width and where packing stands, not
on their length. One aisle of 1.2 m holds 1 packer and 2 pickers, the garage 2 and 3 (1 and 3 with packing at an end), the
form's default (6 aisles of 1.5 m) 7 and 8, and from 7 aisles of 1.2 m up (8 with packing at an end) every room holds 8 and 8. A room never holds fewer
as its aisles get wider or it gets another aisle (`test_floor.js`, 1 to 20 aisles of 1.2 to 2.4 m at all three places).
The rule: a room holds the crew it has room for, and the answer does not name a crew that cannot stand in it. A crew the
visitor gives themselves (`--pickers`, `--packers`) is still played; its outer places stand outside the shelving's width and
the 3D room's walls take them in, with the card's sentence that the room is wider than the drawing (from 0.3 m).

**The people answer stops there** (`question.js` gives `q.holds`, `people.js` cuts the search, `crew.js` takes the room's
tables as the most packers, `question.packersMax`). In a room the pickers tried go up to the room's pickers and the packers up to
its tables. A crew the visitor gives (`--max-pickers`, a `--min-pickers` above the room's, `--packers`) is still tried as given.
When the answer reaches the room's limit (its pickers are all the room has, or its packers all the tables, or no crew tried
meets the question), one line says so in place of "the most in the range you gave": "This room has space for 2 packing
tables and 3 pickers, so larger crews were not tried." When only the packers were cut (the visitor gave the pickers, and
packing runs on at all the room's tables) it says "This room has space for 2 packing tables, so more packers were not
tried." The chart and the other sentences speak of the crews tried. In the
garage with the example's orders the answer was 4 pickers and 2 packers at 12:18 (12:13 to 12:27); it is now 3 and 2 at 13:02
(12:27 to 13:44), a finish 44 minutes later because the room holds 3 pickers, not because of the fold.

**The count's packing legs** are read off the folded floor (`packingLegsOf`, `geometryOf(room).legsM`): 10.8358 m where the
first table and waiting place did not move, 10.30 to 11.50 m in the narrow rooms that fold them (`test_room_count.js`, 150
rooms at all three places, measured on the engine's floor; `room_metres.js` in the engine).

**What it moves.** Only rooms whose places folded walk differently. The folded places stand further along the front than the
outward ones stood, so walks to the tables and queues at them change. Ten rooms, seed 1, minute of the last packed order:

| room | crew | before | after |
|---|---|---:|---:|
| 1 aisle of 1.2 m, middle (webshop) | 1+1 | 100.17 | 99.83 |
| 2 aisles of 1.2 m, middle (webshop) | 1+1 | 100.17 | 99.83 |
| 2 aisles of 1.2 m, middle | 4+2 | 275.83 | 277.17 |
| 3 aisles of 1.2 m, middle | 2+2 | 468.5 | 468.5 |
| 6 aisles of 1.5 m, middle (the form's default) | 3+2 | 320.83 | 320.83 |
| 6 aisles of 1.5 m, middle | 5+2 | 274.5 | 274.5 |
| 6 aisles of 1.5 m, left end | 3+2 | 333.83 | 343.67 |
| 6 aisles of 1.5 m, right end | 3+2 | 346.33 | 332.5 |
| 4 aisles of 2.4 m, right end | 3+3 | 313.33 | 311.5 |
| 12 aisles of 1.5 m, left end, carry 24 | 4+2 | 276.83 | 280.17 |

The four rooms with packing at an end moved by up to 4 % on seed 1, so they were run on seeds 1 to 5 (the example's orders,
2 processes). Mean and range of the minute:

| room | crew | before | after | mean |
|---|---|---|---|---:|
| 6 aisles of 1.5 m, left end | 3+2 | 380.4 (333.83 to 414.67) | 382.3 (343.67 to 410.5) | +0.5 % |
| 6 aisles of 1.5 m, right end | 3+2 | 384.7 (346.33 to 414.67) | 379.0 (332.5 to 407.17) | −1.5 % |
| 4 aisles of 2.4 m, right end | 3+3 | 368.1 (313.33 to 394.33) | 369.2 (311.5 to 396.83) | +0.3 % |
| 12 aisles of 1.5 m, left end, carry 24 | 4+2 | 278.3 (276.83 to 282.67) | 279.4 (277.33 to 282.83) | +0.4 % |

The means move by −1.5 to +0.5 %, inside the seed ranges and below 5 %. At an end the even-numbered places used to stand
beyond the side; folded in they stand further along the front on the inside, so the walks to them and the order in which
people reach the tables change; on one seed that is enough to move the finish by 4 %, and over five seeds it evens out. The fold is kept for the ends:
the room the visitor drew decides, and no published answer has packing at an end yet.

**Liveness again after the fold** (the committed samples, unchanged, 2 processes): the first sample (seed 20261228) 0 of 320
stuck, short or thrown, 6.9 min of CPU; the wide one (1 to 20 aisles, seed 20261229) 0 of 200, 5.3 min; the ends (seed
20261230) 0 of 76, 2.6 min. The runs that ran out of people's hours (13, 12 and 19, crews of 1 or 2) are not findings. The
samples' crews of 8 in narrow rooms are larger than those rooms hold; they ran too.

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

**Counted again with the packing legs (2026-12-27).** The count then added 13.44 m a trip at packing (10.84 m since the
waiting places were fixed; not counted again)
([above](#the-packing-legs-found-2026-12-27-fixed-the-same-day)). The room now has 8 aisles and the changed room 9, so
before the fix the changed room was also charged 1.32 to 1.75 m a trip less at packing (an odd number of aisles); that is
gone, and every per cent is now of more metres. Same method, days and seeds. The run before was made again from `HEAD`
before the change and reproduces the table above exactly. After (before):

| Orders | Days | Best sellers: changed / same / now | Scattered: changed / same / cannot tell | Both name the same winner | Only one names a winner | Neither | Opposite winners | Days with a carrier |
|---|---:|---|---|---:|---:|---:|---:|---:|
| UCI Online Retail II, quantities as given | 20 | 0 / 20 / 0 (0 / 20 / 0) | 11 / 1 / 8 (20 / 0 / 0) | 0 (0) | 11 (20) | 9 (0) | 0 (0) | 3 |
| the same without postage, fees and manual lines | 20 | 0 / 20 / 0 (0 / 20 / 0) | 6 / 2 / 12 (20 / 0 / 0) | 0 (0) | 6 (20) | 14 (0) | 0 (0) | 3 |
| the same, every row one box | 20 | 6 / 14 / 0 (19 / 1 / 0) | 11 / 0 / 9 (13 / 0 / 7) | 3 (13) | 11 (6) | 6 (1) | 0 (0) | 0 |
| the footwear warehouse (`data/waves.json`) | 20 | 1 / 19 / 0 (4 / 15 / 1) | 12 / 0 / 8 (15 / 0 / 5) | 1 (2) | 11 (14) | 8 (3) | 0 (1) | 4 |
| `footwear-2023-01-12.csv` alone | 1 | refused | 1 / 0 / 0 (1 / 0 / 0) | - | 1 (1) | - | - | 0 |

So the page names a winner less often. Over the 80 days of the four files, both rules agree on a winner on 4 days (15
before), one rule alone names one on 39 (60), neither on 37 (4), and opposite winners on none (1). The parts, as a share of
the room now's walking, mean over the days (range):

| Orders | Places | The whole difference | The same aisles one bay shorter | One aisle more, as many places | The room now closed up | The second part alone: changed / same / now / cannot tell |
|---|---|---:|---:|---:|---:|---|
| UCI, quantities as given | best sellers | −0.3 % (−0.8 to 0.0) | −0.2 % (−0.4 to 0.0) | −0.1 % (−0.4 to +0.1) | 0 | 0 / 20 / 0 / - |
| | scattered | −2.0 % (−2.3 to −1.5) | −2.3 % (−2.5 to −2.1) | +0.2 % (0.0 to +0.7) | −5.6 % (−5.8 to −5.2) | 0 / 20 / 0 / 0 |
| UCI without postage, fees and manual lines | best sellers | −0.3 % (−0.8 to +0.1) | −0.2 % (−0.6 to +0.1) | −0.1 % (−0.3 to 0.0) | 0 | 0 / 20 / 0 / - |
| | scattered | −1.9 % (−2.1 to −1.6) | −2.1 % (−2.8 to −1.8) | +0.2 % (−0.1 to +0.7) | −5.8 % (−5.9 to −5.4) | 0 / 20 / 0 / 0 |
| UCI, every row one box | best sellers | −1.9 % (−2.9 to −0.9) | −0.9 % (−1.6 to −0.5) | −1.0 % (−2.1 to +0.2) | 0 | 1 / 19 / 0 / - |
| | scattered | −2.1 % (−3.0 to −1.0) | −3.4 % (−3.8 to −3.0) | +1.4 % (+0.4 to +2.3) | −3.4 % (−3.9 to −3.1) | 0 / 2 / 3 / 15 |
| the footwear warehouse | best sellers | −0.6 % (−2.0 to +1.4) | −0.3 % (−0.9 to +1.3) | −0.3 % (−1.5 to +0.8) | 0 | 0 / 20 / 0 / - |
| | scattered | −2.3 % (−4.0 to −0.9) | −2.7 % (−3.5 to −1.7) | +0.4 % (−0.4 to +1.3) | −5.2 % (−6.5 to −4.4) | 0 / 11 / 0 / 9 |
| `footwear-2023-01-12.csv` alone | scattered | −16.8 % | −20.8 % | +4.0 % | −31.2 % | now |

Every difference in metres is as before (the trips are the same in both rooms); the per cents fall by about a third. So the
scattered rooms that were 2.2 to 3.4 % apart are now 1.5 to 2.3 % apart, around the 2 % margin. What the bullets below say
still holds with the new numbers; they quote the first ones.

What it says:

- **The changed room of this table has fewer places, and that, not its shape, is what scattered products gain from.** It
  has a tenth fewer (UCI 5,184 instead of 5,760; footwear 2,592 instead of 2,880; found at the merge, 2026-12-27).
  `compareRooms` now always splits a difference in two parts that add up to it, through a room in between: here the room now
  with its aisles one bay shorter (8 aisles of 9 bays, exactly the changed room's number of places). The first part is the
  room now to that room, the second that room to the changed one: one aisle more with as many places. The second run of
  the table (`scripts/room_days.js`, same days, scattered with seeds 1 to 10), mean over the days (range of the days), as a
  share of the room now's walking:

  | Orders | Places | The whole difference | The same aisles one bay shorter | One aisle more, as many places | The room now closed up, no shelf moved | The second part alone: changed / same / now / cannot tell |
  |---|---|---:|---:|---:|---:|---|
  | UCI, quantities as given | best sellers | −0.6 % (−1.6 to +0.1) | −0.4 % (−0.8 to −0.1) | −0.2 % (−0.8 to +0.2) | 0 | 0 / 20 / 0 / - |
  | | scattered | −3.0 % (−3.4 to −2.2) | −3.3 % (−3.6 to −3.2) | +0.3 % (−0.1 to +1.0) | −8.3 % (−8.8 to −7.5) | 0 / 20 / 0 / 0 |
  | UCI without postage, fees and manual lines | best sellers | −0.6 % (−1.5 to +0.2) | −0.3 % (−1.0 to +0.1) | −0.3 % (−0.7 to 0.0) | 0 | 0 / 20 / 0 / - |
  | | scattered | −2.8 % (−3.2 to −2.4) | −3.1 % (−4.1 to −2.7) | +0.3 % (−0.1 to +1.0) | −8.6 % (−9.0 to −8.0) | 0 / 20 / 0 / 0 |
  | UCI, every row one box | best sellers | −2.9 % (−4.3 to −1.3) | −1.4 % (−2.6 to −0.7) | −1.5 % (−3.0 to +0.2) | 0 | 3 / 17 / 0 / - |
  | | scattered | −2.6 % (−3.8 to −1.3) | −4.3 % (−4.7 to −3.8) | +1.7 % (+0.5 to +3.0) | −4.4 % (−5.0 to −3.9) | 0 / 1 / 6 / 13 |
  | the footwear warehouse | best sellers | −1.0 % (−3.8 to +3.3) | −0.4 % (−1.6 to +3.0) | −0.6 % (−2.8 to +1.3) | 0 | 2 / 18 / 0 / - |
  | | scattered | −3.1 % (−5.1 to −1.2) | −3.6 % (−4.5 to −2.6) | +0.5 % (−0.6 to +1.8) | −7.0 % (−9.9 to −5.6) | 0 / 7 / 0 / 13 |
  | `footwear-2023-01-12.csv` alone | scattered | −23.1 % | −28.6 % | +5.5 % | −42.7 % | now |

  So, as the merge found: with scattered products the whole gain comes with the first part and one aisle more does nothing
  for them, or costs a little (UCI counted one box a row: +1.7 %, and the room now is better on 6 days of 20). Under best
  sellers the first part is not empty places (there are none between best sellers; they stand closed up already) but aisles
  one bay shorter: a walk through an aisle or along it is shorter. The table above this one, "changed" by the whole
  difference, must not be read as "this shape is better".
- **How close the split is.** Where a real room in between exists, the room in between *is* it: the first part equals the
  merge's "room now to 8 aisles of 9 bays" exactly, by construction, on all 40 days; that is not evidence. The second part
  differs from the merge's (changed minus the room in between, with the map drawn again in that room) only by carrying
  the map over: mean gap 0.0 points on UCI and +0.1 on footwear, but up to ±1.8 points on a footwear day. So the counts of
  days over 2 % for the shape alone are within what a new map moves. `scripts/room_changes.js`, 5 seeds.
  Two splits that were **not** close: (1) the first one, the room now with only as many places in use as the changed room,
  the farthest along the walk left empty. On UCI it gave −4.7 % for the places against −3.3 % and +1.7 % for the shape
  against +0.3 % (the places in use then reach far down the aisles in front of packing and stop short in the outer ones, and
  the changed room's straight back edge was charged as shape). (2) A room in between that needs part of a bay row left empty,
  because no whole number of bays gives the places. From 8 aisles of 9.6 m to 6 of 12 m on UCI it gave the shape +2.6 %
  (+1.9 to +3.3, 19 days over 2 %), while the same change between rooms with exactly as many places (8 aisles of 7.2 m against
  6 of 9.6 m) walks 0.9 % less (−1.3 to −0.5). On footwear, half a back row empty gave −1.0 % for the places, a whole bay row
  shorter −4.1 %: walking is not proportional to empty places. So `compareRooms` says `parts.exact` only when the room in
  between is a real room of whole bays, and **the page shows the two parts only then**; otherwise it says that this
  difference cannot be split.
- **The third column: the room now, closed up.** Every product moved towards packing in its order along the walk, the
  spare places all at the far end. No shelf moves, and it gains more than the changed room with scattered products (−4.4 to
  −8.6 % against −2.6 to −3.1 %, by file). It is not free: nearly every product changes place, no spare place is left near packing
  for new products, and it uses fewer places than the changed room has (2,454 against 2,592 on footwear, 4,984 against 5,184
  on UCI). Under best sellers it gains nothing: they stand closed up already. The page shows it only when the room has spare
  places, beside *now* and *changed*: "Without moving a shelf: put your products together towards packing and leave the
  far places empty."
- **What decides is whether the visitor's best sellers stand next to packing**, which is the question the design already asks
  ("Do your best sellers stand next to packing?"): scattered products gain from a tighter room, products already sorted by
  sales hardly do. With a 2 % margin best sellers mostly says *no difference worth moving shelves for* and scattered says
  *the changed room*: they name the same winner on 0 to 13 days of 20, depending on the file, and opposite winners on one day
  of 80 (a footwear day of one order of 1,909 boxes, where best sellers walks 3.3 % more). With the packing legs counted:
  0 to 3 days of 20, and opposite winners on none.
- **One product carries more than a tenth of the trips** on 3 days of 20 in UCI (stock codes 84077, 62018 and 22197: shelf
  products, not postage) and on 4 of 20 footwear days (one style in several sizes, each size more than a tenth). With UCI's
  wholesale quantities a tote of 4 is filled by one row (a row of 24 is six trips), so a big row is a carrier; counted as one
  box a row, no day has one.
- **A file of one day builds the wrong room:** its 260 products need one shelf, the changed room is far smaller, and it walks
  23 % less (29 % in the first run), almost all of it from fewer places (−28.6 %). That is decision 1's "walking is then too
  short", measured: without the number of products kept, the page should not compare rooms.
- These are walking metres only. Whether 3 % less walking moves the finish time by more than the simulation's margin (decision 4)
  is step 5's question.

## Other changes a shop would think of (counting only, 2026-12-27)

The same 20 days of UCI and of the footwear warehouse, by the count alone, with the number of places held equal where
possible (`scripts/room_changes.js`, method fixed in its header before the run; scattered with seeds 1 to 5, the map drawn in
the room before the change and carried over). Share of the walking before the change, mean over the days (range of the
days) [days over 2 %]:

| Change | Rooms | Orders | Best sellers | Scattered |
|---|---|---|---:|---:|
| one aisle more, each shorter (a tenth fewer places) | 8 × 12 m to 9 × 9.6 m | footwear | −1.0 % (−3.8 to +3.3) [5] | −2.8 % (−5.9 to −1.0) [18] |
| | | UCI | −0.6 % (−1.6 to +0.1) [0] | −3.0 % (−3.4 to −2.2) [20] |
| aisles 2.0 m wide instead of 1.5 (as many places) | 8 × 12 m | footwear | +5.8 % (−0.1 to +9.5) [19] | +8.6 % (+6.6 to +11.7) [20] |
| | | UCI | +7.2 % (+5.6 to +9.7) [20] | +8.9 % (+8.3 to +10.5) [20] |
| one shelf less high, more aisles (as many places) | footwear 8 × 12 m, 3 shelves, to 12 × 12 m, 2 shelves; UCI 8 × 12 m, 6 shelves, to 12 × 9.6 m, 5 | footwear | +20.8 % (+11.3 to +26.8) [20] | +22.2 % (+20.3 to +24.4) [20] |
| | | UCI | +7.4 % (+5.7 to +8.8) [20] | +11.2 % (+10.7 to +11.8) [20] |
| two aisles fewer, each longer (as many places) | 8 × 7.2 m to 6 × 9.6 m (footwear 5 shelves of 6, UCI 6 shelves of 9) | footwear | +1.6 % (−1.1 to +5.1) [6] | −1.7 % (−2.8 to −0.4) [4] |
| | | UCI | +0.5 % (−0.2 to +1.8) [0] | −0.9 % (−1.3 to −0.5) [0] |
| two aisles fewer, 12 m long (fewer places; the parts not exact) | 8 × 9.6 m to 6 × 12 m | footwear | +1.2 % (−5.0 to +5.4) [6] | −0.6 % (−2.1 to +1.9) [1] |
| | | UCI | +0.8 % (+0.3 to +2.1) [1] | −0.3 % (−1.0 to +0.2) [0] |
| the room closed up, no shelf moved | 8 × 12 m | footwear | 0 | −6.9 % (−8.9 to −5.2) [20] |
| | | UCI | 0 | −8.2 % (−8.7 to −7.4) [20] |

**With the packing legs counted (2026-12-27)**, the same runs again (`room_changes.js`; the run before, made again from
`HEAD` before the change, reproduces the table above). The whole difference, after (before) [days over 2 %]:

| Change | Orders | Best sellers | Scattered |
|---|---|---:|---:|
| one aisle more, each shorter | footwear | −0.6 % [1] (−1.0 % [5]) | −2.1 % [10] (−2.8 % [18]) |
| | UCI | −0.3 % [0] (−0.6 % [0]) | −2.0 % [13] (−3.0 % [20]) |
| aisles 2.0 m wide | footwear | +3.4 % [18] (+5.8 % [19]) | +6.4 % [20] (+8.6 % [20]) |
| | UCI | +3.5 % [20] (+7.2 % [20]) | +6.0 % [20] (+8.9 % [20]) |
| one shelf less high, more aisles | footwear | +12.0 % [20] (+20.8 % [20]) | +16.3 % [20] (+22.2 % [20]) |
| | UCI | +3.6 % [20] (+7.4 % [20]) | +7.5 % [20] (+11.2 % [20]) |
| two aisles fewer, each longer (as many places) | footwear | +0.8 % [1] (+1.6 % [6]) | −1.2 % [1] (−1.7 % [4]) |
| | UCI | +0.2 % [0] (+0.5 % [0]) | −0.6 % [0] (−0.9 % [0]) |
| two aisles fewer, 12 m long | footwear | +0.6 % [2] (+1.2 % [6]) | −0.4 % [0] (−0.6 % [1]) |
| | UCI | +0.4 % [0] (+0.8 % [1]) | −0.2 % [0] (−0.3 % [0]) |
| the room closed up | footwear | 0 | −5.0 % [20] (−6.9 % [20]) |
| | UCI | 0 | −5.5 % [20] (−8.2 % [20]) |

The order of the changes is the same, and so is what the bullets below say. The sizes fall by a third to a half, and one
aisle more with scattered products is now over 2 % on about half the days instead of nearly all.

Which changes move walking by more than 2 %:

- **Wider aisles and one shelf less high, every day, and both for the worse** (+6 to +9 % and +7 to +22 %): the same places on
  a larger floor. The count sees only what wide aisles cost; what they give, people passing each other, is the simulation's
  (decision 6) and the form says so next to the width.
- **Closing up the room now, every day with scattered products** (−7 to −8 %), none with best sellers.
- **One aisle more, each shorter, only with scattered products, and only by its fewer places** (above).
- **Changing the shape with the places held equal does not**: two aisles fewer and longer walks 1.7 % less or 1.6 % more on
  footwear, under 1 % either way on UCI, and the days over 2 % (at most 6 of 20) are within what a new map of the same
  products moves (±1.8 points). For these shops, by walking alone, the shape of a one-block room within the form's limits
  is not worth moving shelves for.

## When only one person fits in an aisle (counting only, 2026-12-27)

In the small-shop room people pass each other freely. A shop whose aisles take one person at a time cannot be seen in the
order file, so the form asks "Can two people pass each other in your aisles?". For *no* there is no simulation, and the
page does not pretend one: it says what counting can say. `roomCount` gives, for each aisle, the minutes somebody is in it
over the day (`occupancy`): its visits (a row is a visit, as the engine makes one stop of each row) at 15.1 s each, each
further unit of a row 0.9 s, and the least walking inside it that each trip's places there need whichever way it goes
(walked through, or in and back out from the nearer end), at 1.2 m/s. 15.1 s is the mean of the engine's draws for a visit
(`parameters.js samplePickComponents`: search 8.07 s, touch at waist height 4.05 s, scan 3.00 s); left out so that it stays
a lower limit are the slower low and high shelves and the interruptions (9.5 % of visits, median 44 s). 0.9 s is
`visitUnit.js VISIT_UNIT_SEC`. Both are inputs of `prepareDay` (`visitSec`, `unitSec`), and the test compares the defaults
with the engine's.

When only one person fits, the busiest aisle alone needs that long, whatever the number of people and whichever way they
walk: the last order cannot be packed sooner. It is a lower limit by arithmetic, given the trips and the seconds a visit
(the engine's people are 0.80 to 1.20 times as fast; a fast one takes 12.6 s a visit). It is given with the people-minutes
the day needs (all walking and all time at places), so its share says from how many people on the aisle, not the crew, sets
the limit (1 / share). Tests: a pencil case worked by hand; it never falls when orders are added later in the day; an order
put in earlier can push two rows into one tote and lower an aisle's walking, never its time at places (a second pencil
case); it does not change when the trips are handed out in another order, and it takes no number of people at all.

The room now of the tables above (8 aisles of 12 m), the same 20 days (`scripts/room_aisles.js`, method fixed in its header
before the run), mean over the days (range):

| Orders | Places | Busiest aisle, minutes a day | People-minutes of the day | Its share | From this many people the aisle sets the limit | Its most visited product's share of its visits |
|---|---|---:|---:|---:|---:|---:|
| the footwear warehouse | best sellers | 137 (14 to 297) | 336 (30 to 575) | 41 % (16 to 65) | 2.6 (1.5 to 6.5) | 8 % (3 to 22) |
| | scattered, mean of 10 maps | 55 (5 to 113) | 443 (42 to 781) | 12 % (11 to 18) | 8.4 (6.2 to 9.4) | 18 % (9 to 41) |
| UCI, quantities as given | best sellers | 913 (135 to 1,950) | 2,312 (275 to 4,910) | 40 % (24 to 56) | 2.6 (1.8 to 4.1) | 8 % (3 to 33) |
| | scattered, mean of 10 maps | 351 (48 to 731) | 3,291 (397 to 7,112) | 11 % (9 to 19) | 9.3 (5.3 to 10.8) | 22 % (8 to 71) |

How much it depends on the map: **a factor of about 2.5 between the rules**, best sellers' busiest aisle over scattered's
2.5 on footwear (1.0 to 3.1) and 2.6 on UCI (1.9 to 3.3); between the 10 scattered maps of one day 1.5 (1.2 to 2.5) and
1.4 (1.2 to 1.6). Under best sellers the busiest aisle is aisle 5 on every day: the one level with packing, which the
pilot's ranking fills first (a place's distance runs along the front cross aisle and into the aisle). So "best sellers next
to packing" walks least and puts four tenths of the day's work into one aisle: with one person to an aisle, from about 3
people the crew waits for that aisle. UCI's minutes are long because its rows are wholesale quantities (0.9 s a unit).
This is the one place where the two rules for places give opposite advice, and the page says both.

**With the packing legs counted (2026-12-27).** The busiest aisle's minutes do not change (the legs are not in an aisle);
the people-minutes of the day grow by the legs, so the share falls and the crew from which the aisle limits grows. After
(before), mean over the days:

| Orders | Places | People-minutes | Its share | From this many people |
|---|---|---:|---:|---:|
| the footwear warehouse | best sellers | 411 (336) | 34 % (41) | 3.2 (2.6) |
| | scattered | 519 (443) | 11 % (12) | 9.7 (8.4) |
| UCI, quantities as given | best sellers | 3,139 (2,312) | 30 % (40) | 3.5 (2.6) |
| | scattered | 4,118 (3,291) | 9 % (11) | 11.6 (9.3) |

So "four tenths of the day's work in one aisle" is now three tenths, and the crew waits for that aisle from about 3 to 4
people instead of about 3.

Proposed sentences for the page (not yet in `src/core/words/`, there is no rooms page yet):

> If only one person fits in an aisle: on this day aisle {aisle} alone is in use for {minutes} minutes ({share} of all the
> work, at {sec} s a visit). However many people you add, the last order cannot be packed sooner; above {people} people
> that aisle, not the crew, sets the pace.

> 통로에 한 사람만 들어갈 수 있다면: 이 날은 {aisle}번 통로 하나만 해도 {minutes}분 동안 사람이 있어야 합니다(전체 작업의
> {share}, 한 번 들를 때 {sec}초로 셈). 사람을 몇 명 더 두어도 마지막 주문은 이보다 일찍 포장할 수 없습니다. {people}명을
> 넘으면 인원이 아니라 이 통로가 속도를 정합니다.

## Does the simulation earn its place? (decision 7; plan fixed 2026-12-27, before the first run)

Decision 7 says: "Counting leads, the simulation has to earn its place (R). When the simulation gives the same decision as
the distance count, the page says so in those words. How often it does is measured on the public order days and
published." Nobody has measured it. This is the plan, committed before the first simulated run; the results follow it in
the next section. Script: `scripts/room_decisions.js` (`--count`, `--run --jobs=2`, `--report`).

**Days.** The bundled order days of `lab/samples`, which are what the page offers a visitor, in this order (the order of the
budget, below):
1. `people/webshop.csv`, 2026-11-03, best sellers (ranked by its other day);
2. the same day, scattered (seed 1);
3. `people/morning_peak.csv`, scattered (seed 1);
4. `people/long_orders.csv`, scattered (seed 1);
5. `people/single_lines.csv`, scattered (seed 1);
6. `orders.csv`, scattered (seed 1).

Best sellers needs other days, so only the webshop has it. The footwear and UCI days are left out: their rooms hold 2,454
and 4,984 products and a crew search on them does not fit the budget.

**Rooms.** The room now: 6 aisles of 7.2 m (6 bays), 1.5 m clear, one shelf, and the fewest products a shelf that hold
every product of the file (1, 5, 5, 3, 2 for the files above). It is filled, so that a changed room has about as many
places and differs by its shape, not by its places (the winner table found that a tenth fewer places is what wins there).
Three changes, each a pair with the room now:
- *one aisle more*, each as short as still holds the products (whole bays);
- *wider*: aisles 2.0 m instead of 1.5;
- *two fewer*: 4 aisles, each as long as holds them.

Under scattered the map is drawn in the room now and carried over (`compareRooms` moves). So: 6 days × 3 pairs = 18 pairs.

**The count's verdict**, worked out before any run (`--count`; the count with its packing legs). The share is the changed
room's walking minus the room now's, over the room now's. Verdict: *changed* below −2 %, *now* above +2 %, *same* otherwise
(the margin for walking of "Decided at the merge"):

| Day | One aisle more | Wider | Two fewer |
|---|---|---|---|
| webshop, best sellers | +1.9 % same | +4.8 % now | +1.2 % same |
| webshop, scattered | +3.2 % now | +6.7 % now | −1.2 % same |
| morning_peak | +2.5 % now | +6.2 % now | +2.6 % now |
| long_orders | +2.2 % now | +6.9 % now | −1.1 % same |
| single_lines | −2.5 % changed | +7.2 % now | −0.9 % same |
| orders | +5.3 % now | +7.9 % now | −3.9 % changed |

**The simulation's verdict.** In each room, `people`'s own search finds the crew (`crew.js` `nextTrials` and `decide`):
- pickers 1 to 8, packers found too;
- seeds 11001 to 11010 (development seeds; 10 pairs, as decision 4 asks);
- `crew.js`'s rule for "saves little" (5 min, or 5 % of the time to the finish, at most 15 min);
- no deadline, which is the page's default.

Then both rooms run at the crew the room now needs, on the same 10 seeds, with the finish taken as the time the last order
is packed (decision 5: the comparison is made at the crew the present room needs). The simulation decides:
- **changed** if the changed room needs fewer people in all (pickers + packers), **now** if it needs more;
- with the same number of people, by the finish at the room now's crew. Decision 4 is applied to the 10 paired
  differences (changed minus now), with the margin 5 min or 2 % of the room now's mean finish, whichever is larger, and the
  95 % interval of the mean difference (Student's t, 9 degrees of freedom).
  - *Earlier* (so **changed**) or *later* (**now**): the interval lies outside zero and its middle outside the margin.
  - *No difference worth moving shelves for* (**same**): the whole interval lies inside the margin.
  - **Cannot tell**: anything else, or a run at that crew that stalls or does not finish.

The crew `crew.js` names is taken as the page would say it. It already rests on all 10 seeds around its pick.

"A deadline met" is not a run of its own. Two rooms whose finish differs at the same crew are exactly the case where a
deadline between the two finishes is met in one room and missed in the other, so *earlier* or *later* stands for it. Which
deadlines a shop has is not known here.

**What counts as a different decision.** Each pair falls in one of five classes, fixed now:
- **agrees**: the same verdict;
- **adds a decision**: the count says *same*, the simulation names a room (a person fewer, or earlier at the same crew);
- **the count names a winner, the simulation none**: the count says *changed* or *now*, the simulation *same*;
- **contradicts**: one says *changed*, the other *now*;
- **the simulation cannot tell**.

The answers that would be wrong if the page only counted are the ones that *contradict*, and the ones that *add a decision*
(the page would say "about the same" where the simulation finds a person fewer or a later finish). If there are none, that is
a result too: then the page counts and answers at once, and the simulation is offered as the second step.

**Budget and what is reported.** At most 2 simulator processes, about 2 hours of machine time. The days are run in the
order above, two at a time. No new day is started once the trials have used 110 CPU minutes. A day not reached is reported
as not run, and nothing that did not finish is left out of the table.

**Weak before it starts.**
- People pass each other freely and nothing is charged (`companySec` 0). So a room reaches the simulation through its
  walking, and through where people meet at packing. A *same* is therefore partly by construction.
- Six small days, and one map for each scattered day.
- `crew.js` moves in steps of one person and has its own "saves little" rule. A walking difference of 3 % can stay below
  both.

## Does the simulation earn its place? The first result (2026-12-27)

Run as planned (`scripts/room_decisions.js --run --jobs=2`, at `adc5c82`, before the merge of the shop's working day).
All 6 days and 18 pairs finished, with no run stuck or short. It took 709 trials and 10.3 CPU minutes, far below the
budget: the bundled days are small. The table (count: the changed room's walking against the room now's; crew: pickers +
packers that `crew.js` names; at the room now's crew: mean of the 10 paired differences in the finish, changed minus now,
with its 95 % interval):

| Day | Pair | Count | Crew now → changed | At the room now's crew | Simulation | Class |
|---|---|---|---|---|---|---|
| webshop, best sellers | one aisle more | +1.9 % same | 1+1 → 1+1 | +0.5 min [+0.4, +0.5], margin 14.6 | same | agrees |
| | wider | +4.8 % now | 1+1 → 1+1 | +0.1 min [0.0, +0.1] | same | count names, simulation none |
| | two fewer | +1.2 % same | 1+1 → 1+1 | +0.1 min [−0.4, +0.6] | same | agrees |
| webshop, scattered | one aisle more | +3.2 % now | 1+1 → 1+1 | +0.1 min [−0.4, +0.5] | same | count names, simulation none |
| | wider | +6.7 % now | 1+1 → 1+1 | +0.1 min [0.0, +0.1] | same | count names, simulation none |
| | two fewer | −1.2 % same | 1+1 → 1+1 | +0.2 min [+0.1, +0.3] | same | agrees |
| morning_peak | one aisle more | +2.5 % now | 5+2 → 5+2 | 0.0 min [−0.5, +0.4], margin 5 | same | count names, simulation none |
| | wider | +6.2 % now | 5+2 → 5+2 | −0.1 min [−0.5, +0.3] | same | count names, simulation none |
| | two fewer | +2.6 % now | 5+2 → 5+2 | −0.1 min [−0.3, +0.1] | same | count names, simulation none |
| long_orders | one aisle more | +2.2 % now | 7+2 → 7+2 | +0.7 min [−0.7, +2.0] | same | count names, simulation none |
| | wider | +6.9 % now | 7+2 → 7+2 | +0.6 min [−1.0, +2.2] | same | count names, simulation none |
| | two fewer | −1.1 % same | 7+2 → **8+3** | −0.1 min [−1.7, +1.5] | now | **adds a decision** |
| single_lines | one aisle more | −2.5 % changed | 7+7 → 7+7 | −0.3 min [−1.1, +0.5] | same | count names, simulation none |
| | wider | +7.2 % now | 7+7 → 7+7 | +0.4 min [−1.0, +1.9] | same | count names, simulation none |
| | two fewer | −0.9 % same | 7+7 → 7+7 | +0.5 min [−0.5, +1.5] | same | agrees |
| orders | one aisle more | +5.3 % now | 5+2 → 5+2 | +1.1 min [+0.1, +2.1] | same | count names, simulation none |
| | wider | +7.9 % now | 5+2 → 5+2 | +0.6 min [−0.1, +1.2] | same | count names, simulation none |
| | two fewer | −3.9 % changed | 5+2 → 5+2 | +0.2 min [−0.4, +0.8] | same | count names, simulation none |

**Classes:** agrees 4, the count names a winner and the simulation none 13, adds a decision 1, contradicts 0, cannot tell 0.

**The one added decision is not the room's.** On long_orders, two aisles fewer, `crew.js` names 8 pickers and 3 packers
for the changed room and 7 and 2 for the room now. At the same crew the two rooms finish within 0.1 min of each other. An
exploratory run after the fact, not part of the plan, put every room of that day at both crews on the same 10 seeds:

| Room | 7+2 | 8+3 |
|---|---:|---:|
| now (6 × 7.2 m) | 103.8 min | 86.9 min |
| one aisle more | 104.5 | 88.6 |
| wider | 104.4 | 89.1 |
| two fewer | 103.7 | 85.2 |

So 8+3 saves about 17 minutes in every room. The search found it in one room and not in the others, because its first try
of one seed at 8 pickers came out faster there. The difference lies in the path of the crew search, not in the room. The
page would have said "two people more" for a room that needs none more. It is a fault of `crew.js` (it tries one more
packer only at the crew it picked), and it is to be settled in the people answer.

The floor has a part in it too, found in review of these runs. On seed 11001, 8 pickers with 8 packers finish later than
with 3 in all four rooms (94.7 against 89.8, 93.3 against 86.3, 105.5 against 90.2, 92.0 against 83.2 min): the pickers'
waiting places stood beyond the staffed tables, so a packer more was walking for every picker. Fixed the same day
([the waiting places](#the-waiting-places-found-and-fixed-2026-12-27)). These 18 pairs run again once the crew search is
fixed, once for both faults.

**Settled (2026-12-27, exploratory).** When the search is done and the packers were found, `crew.js` (`diagonalOf`) tries one
more picker and one more packer together on the first seed, settles that crew on every seed unless the one try saves less
than half of "little", and takes it when it saves at least "little" (15 min) on average; then again from there. Measured with
`node scripts/room_decisions.js --search=3`: every room of long_orders searched once with each of the 10 seeds first. The
first four rows are on the floor before the waiting places were fixed, the last on the fixed floor (selkie f4eccb6).

| Search | Rooms × first seeds naming 8+3 | Tries per search |
|---|---:|---:|
| before (selkie 6095173, little 5 min or 5 %) | 31 of 40 (room now 9, one aisle more 7, wider 5, two fewer 10) | 17.7 |
| 15 min, no diagonal try (the answer the search had before it) | 1 of 40 | not measured |
| 15 min, diagonal settled when its try saves 15 min | 28 of 40 (7, 6, 5, 10) | 40.9 |
| 15 min, diagonal settled unless its try saves under 7.5 min (taken) | **40 of 40** | 43.6 |
| the same, on the fixed floor | **40 of 40** (without the diagonal: 6 of 40) | 40.9 |

One try of 7+2 against 8+3 saves 10 to 22 min in the room now (17 on average), so a gate of 15 min on that one try sent three
of ten first seeds the other way. The 15 min rule alone would have made this day worse, not better: 8 pickers and 2 packers
are within "little" of 8 and 8, so the chart is drawn at 2 packers and the knee is 7. Most of the extra tries come from that
too: the picker search runs at 2 packers and settles 6, 7 and 8 on all 10 seeds; the diagonal adds its first try, then 9 more
seeds when it is settled. The page asks 3 seeds, not 10.

**Then (2026-12-27, decided).** Two people are worth two littles: one more of both is taken only when it saves 30 min on the
mean, and one try of it under 15 min is a clear no. With that alone 34 of 40 searches name 7+2 and 6 name 8+3; the six are
the first seeds on which 8 pickers with 2 packers are 15 min or more behind 8 with 8 on that one try, so the chart's packers
were what hung on the first seed. The chart's packers are now found on the mean: one try of k packers less than half of
"little" (7.5 min) behind 8 packers is close, more than twice little is not, and between the two k and 8 packers run on every
seed and k is taken when it is less than little behind on average. On the fixed floor in the room now 8 with 2 are 14.95 min
behind 8 with 8 on average (7+2 finish at 103, 7+3 at 100, 8+2 at 99, 8+3 at 84 min).

| Search (fixed floor) | Rooms × first seeds naming 7+2 | Tries per search (10 seeds) |
|---|---:|---:|
| one more of both at 30 min | 34 of 40 (6 name 8+3) | not measured |
| and the chart's packers on the mean over every seed | **40 of 40** | 54.3 |
| and one try deciding the chart's packers when it is clear either way | **40 of 40** | 53.4 |

All ten first-try gaps of 8+2 to 8+8 on long_orders (9 to 19 min) lie between 7.5 and 30, so every search settles them.
One more of both at 30 min is not taken in any of the 40.

**What it says.**
- **No answer would be wrong if the page only counted.** The simulation never contradicted the count, and its one added
  decision is a fault of the crew search. In 13 of 18 pairs the count names a winner on walking (2 to 8 % more or less) and
  the simulation finds no difference worth moving shelves for: at the same crew the finish moves by at most 1.1 min. Walking
  of a few per cent does not reach the finish when people pass freely.
- That is the good result decision 7 allows: **the page counts, answers at once, and offers the simulation as the second
  step** ("how many people, and when is the last order packed"). The page's own rule already says that walking alone never
  names a winner ("Decided at the merge"). This is now measured: what walking says does not carry over to the crew or the
  finish on these days.
- **Three of the six day rows are bound by their arrivals** (`crew.js` limit "arrivals" in every room): both webshop
  rows, where the last order is packed about 5 minutes after it arrives, and morning_peak. orders is bound by them in its room
  now. On such a day no room can change the finish, so it says nothing about rooms; long_orders and single_lines are bound
  by the pickers and are the real test here.

**Weak.**
- Small days only: 55 to 400 orders, 94 to 1,030 units, one block of 4 to 7 aisles. The footwear and UCI days were left
  out on a cost estimate that proved twenty times too high. With 100 CPU minutes left, they are the next run.
- People pass freely (`companySec` 0). A room then reaches the finish only through walking, so *same* is partly by
  construction. The slow case (`companySec` 6) was not run.
- One map for each scattered day; the room now has one shelf; no deadline.
- The crew search is path-dependent, and a packer more makes the pickers walk further (above). Whether a room "needs one
  person fewer" cannot be trusted from `crew.js` until both are fixed, in either direction.

This measurement was moved behind `people` in the visitor's room (2026-12-27). It is to be run again with
`people --room` as its tool, on larger days.

### The 18 pairs again (plan fixed 2026-12-27, before the run)

The same 6 days, rooms, 18 pairs, seeds 11001 to 11010, verdicts, margins, classes and budget as the plan above, once for
both faults: the crew search as it is now (`crew.js` in selkie since 55edbfcf: "little" 15 min, one more of both taken at
30 min, the chart's packers found on the mean) on the floor with the waiting places fixed. Script:
`scripts/room_decisions.js --people-count`, `--people --jobs=2`, `--people-report`.

What changes is that each room is asked as a visitor asks `people --room`:
- **The day is people's.** The room is given as text (`aisles=6 length=7.2 width=1.5 shelves=1 per-shelf=5`, with
  `products=scattered` where the plan has scattered). So the shop's start and cutoff cut the day, a person carries a tote of
  4, the products are the file's own, and the question is people's: "little" its default, no deadline, and on a day whose
  orders are all there at the start people climbs (`crew.js` `climbOf`). That is webshop and single_lines: on people's day
  their last order arrives at minute 0, where the first run's calendar day had the webshop's orders arrive over the day.
- **The crew is the one the answer names first**: `decision.shown` pickers and `decision.packers` (on a day that climbs, the
  first crew named, done within the 480-min workday).
- **The search is people's loop, run in the script**, not the tool itself. The tool draws a new scattered map in every room
  it is given (the map is a seeded order of the room's own places), while the plan carries the room now's map over; a first
  try through the tool mixed the shape of the room with a new draw (on webshop, scattered, one aisle more came out −3.2 % in
  walking against +2.8 % carried, two fewer −9.4 % against −2.9 %). So the room now is filled as `people` fills it, and the
  script stops unless its layout is byte for byte the one `people` runs; a changed room is filled from the room now's map
  carried (`compareRooms` moves, a given list) on the same day, and under best sellers it is checked against `people`'s
  layout too.
- **The count's verdict** is `compareRooms` on people's day with a tote of 4. Measured before the run (`--people-count`): every
  share is the plan's to 0.1 %, so the count's table above stands. *Corrected after the run:* "the plan's" there was the
  script's own calendar day on today's code, not the table above. Against that table two verdicts differ (below).

Not in this run: the slow case (`companySec` 6), the larger days (footwear, UCI), and a deadline. A day that is not reached
within the budget is reported as not run.

### The 18 pairs again: the result (2026-12-27)

Run as planned (`scripts/room_decisions.js --people --jobs=2`, at `f6905707`). All 6 days and 18 pairs finished, with no
run stuck or short: 1,273 trials, 10.1 CPU minutes. Columns as in the first result; the room now's mean finish at its crew
is in the day's first row.

| Day | Pair | Count | Crew now → changed | At the room now's crew | Simulation | Class |
|---|---|---|---|---|---|---|
| webshop, best sellers (climbs; 123.7 min) | one aisle more | +2.0 % now | 1+1 → 1+1 | +1.9 min [+1.4, +2.3], margin 5 | same | count names, simulation none |
| | wider | +4.9 % now | 1+1 → 1+1 | +1.4 min [+1.2, +1.7] | same | count names, simulation none |
| | two fewer | −1.0 % same | 1+1 → 1+1 | +0.2 min [−0.3, +0.8] | same | agrees |
| webshop, scattered (climbs; 127.7 min) | one aisle more | +2.8 % now | 1+1 → 1+1 | −0.3 min [−1.4, +0.8] | same | count names, simulation none |
| | wider | +7.8 % now | 1+1 → 1+1 | +1.7 min [+1.1, +2.3] | same | count names, simulation none |
| | two fewer | −2.9 % changed | 1+1 → 1+1 | −0.8 min [−1.6, +0.1] | same | count names, simulation none |
| morning_peak (241.3 min) | one aisle more | +2.7 % now | 5+2 → 5+2 | +0.3 min [−0.2, +0.7] | same | count names, simulation none |
| | wider | +6.5 % now | 5+2 → 5+2 | 0.0 min [−0.2, +0.1] | same | count names, simulation none |
| | two fewer | +2.8 % now | 5+2 → 5+2 | −0.1 min [−0.5, +0.4] | same | count names, simulation none |
| long_orders (103.2 min) | one aisle more | +2.4 % now | 7+2 → 7+2 | +1.0 min [+0.1, +1.9] | same | count names, simulation none |
| | wider | +7.3 % now | 7+2 → 7+2 | +0.6 min [−0.3, +1.5] | same | count names, simulation none |
| | two fewer | −1.2 % same | 7+2 → 7+2 | −0.7 min [−1.9, +0.6] | same | agrees |
| single_lines (climbs; 399.9 min) | one aisle more | −2.6 % changed | 1+1 → 1+1 | −4.2 min [−7.7, −0.7], margin 8 | same | count names, simulation none |
| | wider | +7.6 % now | 1+1 → 1+1 | +6.0 min [+5.3, +6.8], margin 8 | same | count names, simulation none |
| | two fewer | −0.9 % same | 1+1 → 1+1 | −1.9 min [−5.4, +1.6], margin 8 | same | agrees |
| orders (89.1 min) | one aisle more | +5.6 % now | 3+1 → 3+1 | −0.3 min [−1.0, +0.3], margin 5 | same | count names, simulation none |
| | wider | +8.3 % now | 3+1 → 3+1 | −0.2 min [−0.7, +0.4] | same | count names, simulation none |
| | two fewer | −4.1 % changed | 3+1 → 3+1 | −0.4 min [−0.9, +0.1] | same | count names, simulation none |

**Classes:** agrees 3, the count names a winner and the simulation none 15, adds a decision 0, contradicts 0, cannot tell 0.

**The count moved too, not only the simulation** (found in review after the run). The count above is not the first plan's
table: `--count` at `adc5c82` gives that table exactly, today's code gives the shares of this one. The calendar day and
people's day agree today to 0.1 %, so the change is in the day itself: a bisection of the count between `adc5c82` and now
ends in the commits that made one definition of a working day (`27b3483d` "One day of work", `5255d7b2` fillRoom callers
pass people's start and cutoff; the commits between them do not run, so it cannot split them). webshop's room now walks
1,628 m where the first plan had 1,240. Two verdicts changed with it:

| Pair | First plan | Now |
|---|---|---|
| webshop, best sellers, one aisle more | +1.9 % same | +2.0 % now |
| webshop, scattered, two fewer | −1.2 % same | −2.9 % changed |

The other 16 move by 0.1 to 1.1 points and keep their verdict. So of the classes: "agrees" went from 4 to 3 because the
count moved on those two webshop pairs (both are now "count names, simulation none"), and the simulation's one change is
long_orders, two fewer, from "adds a decision" to "agrees".

**What it says.**
- **The one added decision of the first run is gone.** On long_orders, two fewer, both rooms now need 7+2, and every room of
  every day needs the same crew as its room now. With the crew search fixed, the simulation never names a different crew for
  a different shape of these rooms.
- **The finish follows the walking in its direction where the walking is long, but stays inside the margin.** The clearest
  are single_lines (one picker for the whole day): one aisle more, 2.6 % less walking, finishes 4.2 min earlier, and wider,
  7.6 % more walking, 6.0 min later, both with intervals clear of zero and inside the margin of 8 min (2 % of 400 min). On
  the days bound by their arrivals (morning_peak, orders) nothing moves more than 0.4 min.
- **So the first result stands, now on people's own day and search:** the page counts, answers at once, and offers the
  simulation as the second step. What walking says does not reach the crew on these days; it reaches the finish by a few
  minutes, and only for one person working the day alone.
- **People's day is not the calendar day.** On webshop and single_lines every order is there at the start, so people climbs
  and names the fewest crew that is done within 480 min (1+1), where the first run named the knee (single_lines 7+7). That
  is a different question with a different answer, not a change of the rooms. orders went from 5+2 to 3+1 without climbing
  (the knee, bound by its arrivals); whether people's day, the tote of 4 or the 15-min rule did that, this run does not
  separate.

**Weak.** As the first run: small days, people pass freely (`companySec` 0), one map a scattered day, no deadline; the slow
case and the larger days are still not run. single_lines' wider pair is 6.0 min against a margin of 8: on a longer day of one
person, walking of 8 % would cross it.

## Decided at the merge of the count (2026-12-27)

- **Packing point:** where the engine has it (`packingAt: "pilot"`), so that the count and the simulation of step 5 are about the same room. The price, 0.1 to 0.2 % between a room and its mirror image with an even number of aisles, is far below the margin.
- **"Fits your building"** is said only as far as it is known. The count knows the shelves, the aisles and the packing strip; the tables may need more width than a narrow block has. So when the block does not fit, the page says *does not fit*; when it does,
  it says *the shelves fit* and gives the metres left beside them, never *your warehouse fits*.
- **Margin for walking:** 2 %, the same as for finish times. Below it the page says *about the same*. Walking alone never names a winner; it says what changes and why.
- **The two parts of the difference** (places, shape) are shown only when the room in between is a real one (`parts.exact`). Otherwise the page gives the difference alone.
- **Best sellers next to packing** has two readings, and both are built: *the aisles next to packing are filled first* (the pilot's; it puts about 40 % of the day's work into one aisle) and *the fronts of all aisles are filled first* (`fronts`).
  A shop may do either, so the form offers both by a drawing, and the comparison of a room under the two rules is itself an answer: moving products costs less than moving shelves.

## The same room under the two readings (counting only, 2026-12-27)

`node scripts/room_rules.js`: the room as it is (`nowRoom` of `room_days.js`), its products scattered, beside packing first
(the pilot's) or at the fronts of all aisles; 20 days of each file, scattered the mean of three maps. Fixed before the run, in
the header of the script.

| File | Scattered to beside packing | Scattered to fronts | Beside packing to fronts | Busiest aisle's share: scattered / beside packing / fronts |
|---|---|---|---|---|
| footwear | −51.0 % (−64.9 to −8.0), −105 min a day | −42.5 %, −88 min | +18.0 % (4.1 to 31.4), +17 min | 13 / 41 / 19 % |
| UCI | −54.6 % (−67.8 to −37.2), −915 min | −47.2 %, −796 min | +16.5 %, +119 min | 11 / 40 / 20 % |

So the answer that costs no shelf is large on both files: best sellers by the other days walk about half of a scattered
room. Fronts walk about a sixth more than beside packing and halve the busiest aisle's share; which one is better turns on
whether one aisle is a queue, which only the simulation says (`pass`, [above](#when-only-one-person-fits-in-an-aisle-counting-only-2026-12-27)).

## The rooms tool (counting only, 2026-12-27)

`node lab/cli.js rooms orders.csv --now "aisles=8 length=12 shelves=5" --then "aisles=9 length=10.8"`, the same as an MCP
tool and from Python (`lab.rooms(file=..., now=..., then=...)`). What it does:

- **The room as typed.** `aisles`, `length` (along one aisle), `shelves` (one above the other) are needed; `per-shelf` (6),
  `width` (1.5 m) and `building=WxD` are optional; lengths in m or ft, said back in the unit given; a length is counted
  in whole shelf bays of 1.2 m and the answer says so. `--then` holds only what changes, or `products=fronts` /
  `products=closed-up`. `products=` in `--now` says where products stand (`beside-packing`, `fronts`, `scattered`); unknown
  runs all three.
- **No room:** it says what to measure (five numbers and a drawing) and the places the file's products need; nothing is guessed.
- **Days:** at most 20, chosen as `room_days.js` chooses them; the answer is the mean over them, with the range, in per cent
  and in walking minutes a day for all people together. Best sellers are ranked by the other days of the file, so a file of
  one day gets products in no order only, and says so. A day is the shop's day of work, cut at its cutoff as `people` cuts it
  (`docs/design/workday.md`, `orderDay.js` `workdays`; `--start`, `--cutoff`): the webshop's 3 November is 78 orders, not
  the 55 placed between midnight and midnight.
- **Verdicts:** less or more beyond 2 %, *about the same* below it; *cannot tell* when one scattered map falls on the other
  side or inside the margin; *it depends* when the rules disagree, and then the line says what would settle it (where the
  products stand). No better room is named then. When the rules give only *about the same* and *cannot tell*, and no map of
  any rule moves walking by more than 5 % either way, the line says *not worth moving shelves for on what this count can
  see*. The first line carries no parenthesis and no how-to; what else can be said comes last ("You can also say: ...").
- **Refusals:** a room that cannot hold the products, or shelves that do not fit the building, are refused with the number
  missing and the smallest single change (or that none exists); exit 1. Wrong input is exit 2.
- **Near the answer, always:** *This counts steps; it does not play the day. It was never checked against a real move.*
  Before it, for a change of shelves where every map of every rule is within 8 %: *On the days we simulated, a difference
  of this size changed neither the finish nor the number of people.* 8 % and not 10: the 18 simulated pairs of "The first
  result" ran from 1 to 8 % of walking, and the sentence says no more than they measured (`rooms.SIMULATED`).
- **Time:** the one-day example 0.3 s a call. On UCI (4,984 products, 88,645 trips over the 20 days) the count takes about
  3 s of CPU (7.7 s before the places were cached per room and the trips' maps reused; byte-identical counts), but
  reading the 45 MB workbook takes 26 s first. Closing up (the note that costs no shelf) is counted on the first
  scattered map only. Closing up holds every product kept, not only the file's (`roomCount.closeUpOf`, fixed 2026-12-27:
  before, `--products` did not move it, and 1,250 products in 1,296 places were "closed up" by 47 %). The products
  nobody ordered are taken as spread evenly between the ordered ones, and all of them go to the places nearest packing:
  as many kept as places saves nothing. Without `--products` the line says it counted the file's products only. Walking
  now does not change with `--products`, and that is right: products nobody ordered stand on the places the ordered
  ones leave free (in no order they are as scattered as the rest; by best sellers they rank behind).
- **Tests:** `lab/test/test_rooms.js` in `npm run test:lab`.

**What people carry** (`carry=24` in `--now`; the page's form passes `compare(..., { toteUnits })`): trips are cut with it
(`prepareDay`'s `toteUnits`), `data.toteUnits` gives it back and the assumptions say whether it was given. It is the same
before and after; `--then carry=` with another number is refused. **The page's form** speaks without the command line's
options: `render(d, { page: true })` and `errorWords(e, lang, { page: true })` take the `page` table of `roomWords.js` and
`.ko.js` (`test_rooms.js` checks every sentence and every refusal in both languages).

### The shop's own list (`--where stock.csv`, 2026-12-27)

`rooms orders.csv --where stock.csv --now "bay=1.2 width=1.5" --then "aisles=9 length=10.8"`, also as MCP arguments
(`where`, `whereColumns`, `parts`, `numbering`). The list is read by `lab/lib/locations.js` (`docs/data/locations.md`) and
put on the block's places by `lab/lib/roomWhere.js`. Then there is one rule instead of three, `given`, and the first line
says "with your products where they stand today"; in the changed room each product keeps its place as the scattered rule
keeps it.

- **The parts of a code** are asked in the reader's words, with the command line that answers: `--parts "aisle=2 bay=3
  shelf=4"` (counted from 1; `cut=2,2,2` first when nothing stands between the parts; `none`). Exit 0: a question is an answer.
- **The room from the list.** Without `--now`: "Your list has 4 aisles with up to 10 bays and 3 shelves. Measure two things:
  how long a bay is and how wide an aisle." With it, the list's aisles and shelves are the defaults; `bay=` is one bay's
  length times the list's bays. A different number of aisles is refused; a different number of shelves is said.
- **Real places on the block's.** Aisles in the order of their names. Bays in proportion along the aisle (a shop's bay is not
  the count's 1.2 m). Shelf and side change no walking, only which shelf fills up; a full shelf sends a product to the nearest
  free one, counted and said. What a code does not say is counted, not asked: which end is bay 1 (`bay1=packing` taken, as
  the guides number them, or `back`), whether odd and even bays face each other (`sides=odd-even` taken, or `along`), and
  for products with several places, the nearest (taken) or the farthest. Only when one of these turns the verdict is it
  asked (verdict `numbering`: "it turns on how the bays of your list are numbered. Bay 1 at packing: 2 % more; bay 1 at the
  back: 3 % less. Say which to settle it."), and `--numbering bay1=back` settles it to that way's own count.
- **Said with numbers:** ordered products without a place (on free shelves in no order, seed 7001), codes that do not follow
  the pattern, products in several places, products moved off a full shelf.
- **Refused in words:** no aisle part; fewer than 4 or more than 12 aisles (two blocks are only caught this way); bay numbers
  that no aisle uses between ones all aisles use, as a cross aisle in the middle. A stock list cannot tell empty bays from
  a cross aisle, so `--numbering gaps=empty` says they are empty. Fewer than half the ordered products found in the list:
  the names are written another way (as `joinOrders` refuses).
- **Test:** a list written from one of the block's own placements with invented codes (`G07-03-B`) puts every product on the
  shelf it came from and gives the count of that placement to 1e-9 m on every day (`test_rooms.js`).

## Where the packing table stands, and a garage (counting only, 2026-12-27)

Exploratory, by the count alone (no engine runs). The script is in the run's notes and is not part of the repository.

**Setup.** The rooms have 2, 4, 8, 12 and 20 aisles of 9.6 m, 1.5 m wide, 4 shelves, 6 products to a shelf. The days are:
- `webshop.csv`, its busiest day (78 orders, 58 products), under all four rules;
- `morning_peak.csv`, `single_lines.csv` and `long_orders.csv`, under scattered only (one day each, so best sellers cannot be told), seeds 1–3 averaged.

**Which walking is counted.** Only the walking in the aisles. The packing legs (10.8 m a trip) stay the same.

**The table at an end.** The table stands at the left or right end of the front wall, level with the outer aisle. The rules behave in three ways:
- *Best sellers beside packing* are placed again for the moved table.
- *Kept* means the middle's placement stays when the table moves.
- *Fronts* and *scattered* do not depend on the table.

**The table on a side wall.** This is approximated as the end position plus the walk along the side wall from the middle of the aisles' length to the front cross aisle and back, one aisle length a trip. That is an upper bound: a side walkway to the back is not counted.

The table shows the change against the middle: the worse of the two ends / the side wall.

| aisles | best sellers, placed again | kept (table moved, products not) | fronts | scattered, webshop | scattered, morning_peak | scattered, single_lines | scattered, long_orders |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 2 | 0 % / +196 % | +102 % / +298 % | +31 % / +150 % | 0 % / +37 % | +0.5 % / +37 % | 0 % / +36 % | 0 % / +34 % |
| 4 | 0 % / +196 % | +204 % / +400 % | +93 % / +212 % | +6.5 % / +34 % | +3.3 % / +26 % | +3.9 % / +28 % | 0 % / +16 % |
| 8 | 0 % / +196 % | +408 % / +604 % | +217 % / +337 % | +13.5 % / +34 % | +8.5 % / +24 % | +10.0 % / +27 % | 0 % / +7.6 % |
| 12 | 0 % / +196 % | +612 % / +808 % | +342 % / +461 % | +21.1 % / +37 % | +12.4 % / +25 % | +14.1 % / +28 % | +0.2 % / +5.4 % |
| 20 | 0 % / +196 % | +1020 % / +1216 % | +590 % / +709 % | +30.2 % / +42 % | +14.3 % / +23 % | +18.3 % / +28 % | +0.1 % / +3.7 % |

**What the table says.**
- **Best sellers placed for the table:** an end costs nothing in the count. The 58 products fill the first bays of the nearest aisle wherever that aisle is. That one aisle then carries every trip; the count does not see the crowding, the simulation would.
- **Small orders over many aisles:** the end costs 3–30 %, growing with the number of aisles.
- **Long orders** visit every aisle anyway: 0 %.
- **Kept and fronts:** when the table moves and the products do not, the walking doubles to twelvefold. That is the case a form question would catch.
- **The side wall** (upper bound) adds an aisle length to every trip: +4 % to +37 % for spread orders, about +200 % when every product is beside packing.

So "where is your packing table" changes the answer by more than the margin in most rooms of more than two aisles. It belongs in the form when the visitor's products are not placed for it.

**Built** (decided 2026-12-27): the table at either end of the front wall, the next section. A side wall is a different block and stays out.

**The garage** (10 m x 6 m, two aisles of 7.2 m, 1.2 m wide, 4 shelves). `rooms`, `people --room` and `why --room` refuse it in the same words. The block needs 4.4 m across and 15.2 m in depth: 1.5 m back walkway + 7.2 m + 2.5 m front walkway + 4 m packing strip.

**Which of the fixed parts the engine needs.**
- **The back walkway** is needed. The route can walk through an aisle (`tripLength`, `planWaveRoute`), and the traffic grid has two corridors (LC behind, CC in front). Removing it is a large change.
- **The 2.5 m front and the 4 m strip** are mostly habit. They hold the two keep-right lanes, the walkway along the tables, the unload place and the table's distance from the wall. Making them smaller per room is a moderate change: the BLOCK constants and `PACKING_LEGS_M` become per room, checked by the liveness sample.

**Walking with no back walkway.** Each aisle is entered and left from the front. Counted in the two aisles:

| file | 7.2 m aisles | 8.4 m aisles |
|---|---:|---:|
| `webshop.csv`, best sellers | +0 % | +0 % |
| `webshop.csv`, scattered | +12 to +19 % | +7 to +24 % |
| `long_orders.csv` | +56 to +57 % | +61 % |
| `single_lines.csv` | +20 to +23 % | +23 to +27 % |

The compact form is not built (decided 2026-12-27): the page's form never asks for the building, so a garage's owner is not refused there, and the 6 m too many at the front cost a few seconds a trip. When the building given is too shallow, the refusal of `rooms`, `people --room` and `why --room` ends: "The nearest room this tool builds has a walkway behind the shelves and is 15.2 m deep for aisles of 7.2 m. In a room closed at the back people walk 10 to 60 % more in the aisles than it counts."

## The packing table at an end of the front wall (built 2026-12-27)

Opt-in. When nothing is said the table stands in the middle as before: the block floor is identical in 540 sizes (1–20 aisles, 2/6/25 bays, three widths, 1/4/8 tables), and the goldens are byte-identical.

**Left and right, written once.** As the page draws the room, seen from above with packing at the bottom and aisle 1 on the left. That is also left and right standing at the table and looking at the shelves. Left is level with aisle 1 (the first row, z smallest); right is level with the last aisle.

**Names.**
| Where | Name |
|---|---|
| engine block layout (`layout.js`, `floorPlan.js` `PACKING`) | `packing: "front-middle" \| "front-left" \| "front-right"` |
| the count's room (`roomCount.js` `PACKING_SIDES`) | `packing: "middle" \| "left" \| "right"` (default `"middle"`) |
| room text (`rooms.js` `readRoom`) | `packing=left\|middle\|right` (also `table=`; centre, center, front-left, ...) |
| the object the page sends | `{ ..., packing: "left" }`: the same keys as the text |

**The floor.** I/O moves to the outer aisle's row. The tables and waiting places stand round it as they stand round I/O in the middle, mirrored at the right end, so the first table and the first waiting place are on the inside; those that would stand beyond the side of the shelves fold inwards ([the room holds its crew](#the-room-holds-its-crew-2026-12-27)).
- Every walk at packing is the middle's while the room is wide enough: the packing legs (10.8358 m a trip, measured on the engine's floor at both ends in 150 rooms; the rooms that fold walk their own, 10.30 to 11.50 m), the waiting-place clearances (`scripts/test_floor.js`: nearest 0.60 m for the crew each room holds, both ends in 1–6 aisles) and `room_packers.js`'s bounds.
- Before the fold the even-numbered tables and waiting places stood beyond the side of the shelves, about 6 m past it with 8 tables, and the hall held them. Now they fold in, and a room at an end holds fewer than one in the middle when it is narrow (the garage 1 packer and 3 pickers against 2 and 3).
- A row inwards from the end without the rule against the legs was tried first. It put the last leg to the far tables across the column of waiting places (0.54–0.59 m, below the 0.6 m of a body). The fold keeps the waiting places 0.6 m clear of the last leg to every table inside the width.
- The 3D room builds packing at either end (`yourDay.js` writes `floor.packing` for an end and leaves it out for the middle, as days were written before).

**The count** takes the table's row as I/O's (`geometryOf`). The engine's route equals the count's in 27,000 random trips over the 150 rooms of `test_room_count.js` with the table in the middle and at both ends. "Best sellers beside packing" means beside the table where it now stands: the walk order follows I/O.

**`--then packing=…`.** When only the table moves, the products stay on their shelves (carried by place id), as they would in a shop. With `products=` in the same `--then` they are placed again by that rule for the moved table. The table and the shelves together are refused (`packingAlone`): the products would not stand on the same shelves. On `webshop.csv` (6 aisles of 7.2 m, 4 shelves), moving the table to the left end:

| products | walking |
|---|---|
| left on their shelves | 11 % (scattered) to 95 % (best sellers) more |
| best sellers placed again beside the table | about the same |

**A changed room in people (2026-12-27).** The room the form counts is the room people play, with every product on the same shelf. People are given the room now with the change: `people --room … --then …` (only what changes, as `rooms --then`), or, from the page, the changed room with the room now in it as `roomNow` (an object). They place the products in the room now, by its rule or the shop's list, and carry them into the changed room with the rooms tool's own function (`roomCount.js carryInto`, which `compareRooms` and `rooms.js compare` use too): a moved table keeps them on their shelves ("They stand where they stood with the packing table in the middle of the front wall: only the table moved."), a list and a map in no order keep their order along the walk, best sellers are ranked the same, `products=` in the change places them by that rule, and `closed-up` closes the room now's products up. The seconds a pick are found in the room now (`docs/design/pace.md` section 3). When the shop's list describes another room than the changed one the answer says so in one sentence. `test_people_room.js` checks 58 of 58 products where `compareRooms` puts them with `webshop_places.csv` (3 aisles, one bay more, the table moved), and the example's and `webshop.csv`'s moved table; `test_ask_room.js` checks every ready change of the form on the example and on `webshop.csv` (in no order, best sellers, with its list), product by product. "I don't know" on a file of several days included. Without a changed room nothing changes (the engine cases, the saved answers, the goldens).

**"I don't know" in the form (2026-12-27).** On a file of several days the form draws and counts it as people play it, best sellers beside packing ranked by the other days (`placesFor` in `room.js`, `question.js placesFor`), and says so beside the drawing before anything is pressed, with the way to change it: "We assumed your best sellers stand next to packing, ranked by the other days of your file, and people are counted so too. If they stand elsewhere, answer where your best sellers stand, or give your list of places." The changes are counted from that room, the rooms line too. "Best sellers next to packing" then moves nothing; it is not a silent 0 %: the line says "We assumed your best sellers already stand next to packing, so moving them there changes nothing in this count." and what the change is worth from products in no order (the rooms tool's count of that rule): "If your products stand in no order now, it is 71 % less walking, about 20 minutes a day for everybody together." (`webshop.csv`). On a file of one day it stays in no order, as in people.

**One aisle that takes most trips.** When the aisle the most trips go into takes more than half of them, `rooms` and `people --room` say so: "Aisle 4 is entered on 100 % of the trips. People pass each other freely here; where two cannot pass in an aisle they would wait for each other there, and the count does not show it." This is true with the table in the middle too: `webshop.csv`'s 58 products fit in one aisle beside packing.

**A side wall** stays out. The refusal of any other `packing=` value says: "take the nearer end of the front wall".

**Liveness** (`scripts/sweep_rooms.js --ends`, sample `lab/test/room_liveness_ends_sample.json`, seed 20261230, committed before its run): every number of aisles 2 to 20 × both ends × crews 1 and 8, 76 runs, the rest of each room drawn over the wide ranges.
- 0 of 76 stuck, short or thrown.
- 19 at crew 1 ran out of people's hours, which is not a finding.
- 2.0 min CPU, 2 processes.

## Interfaces

- `people` takes `room` (`lab/lib/layout.js` block keys, plus products on a shelf and the rule for places) and hands it on through `question.js base()`.
- `lab/lib/roomCount.js`: fit, floor, spare places, walking distance; pure, fast enough to follow the form as it is typed.
- `lab/tools/rooms.js` (built, counting only; [below](#the-rooms-tool-counting-only-2026-12-27)): the order file, `now`, `then` (only what changes), `products`, `pass`; returns the answer, the limits, a table, the assumptions and `data`. `node lab/cli.js rooms orders.csv --now "aisles=8 length=12 shelves=5" --then "aisles=9 length=10.8"`. The finish time and the crew (step 5) are to come as further fields beside the walking (`data.rules[].finish`), without changing what is there.
- The page asks the same functions in the same workers; nothing leaves the computer.

### No room stalls (liveness, 2026-12-27)

`scripts/sweep_rooms.js` covers every room the form allowed until 2026-12-27 (the wide sample below covers the rest): 4 to 12 aisles, 3 to 10 bays, 1.2 to 2.4 m, 1 to 6 shelves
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

**Result: 0 of 320 runs stuck, short or thrown.** That is 9.8 min of CPU and 5.2 min of wall time with 2 processes.
It held three times: a second, identical run named the runs that ran out of hours, and a third ran at `69e8703`,
after the merge of `cb33d9f`.
- 13 runs did not finish within `people`'s hours. Every one was crew 1 on the long days: `long_orders` (7),
  `morning_peak` (5) and `single_lines` (1).
- They were watched for the whole run with no finding, so they count as live, not as finished.

**Again after the packing tables moved (2026-12-27).** The rooms with an even number of aisles have their tables, unload
and waiting places half an aisle pitch further south now ([the packing legs](#the-packing-legs-found-2026-12-27-fixed-the-same-day));
the odd rooms did not change. The 187 runs of the same sample with an even number of aisles ran again
(`sweep_rooms.js --run --aisles=even`, 1 process): **0 of 187 stuck, short or thrown**, 5.5 min of CPU. 12 ran out of
hours without a finding, all crew 1 on the long days as before (`long_orders` 6, `morning_peak` 5, `single_lines` 1).

**The wide sample (2026-12-27).** The form now takes 1 to 20 aisles of 2 to 25 bays ([the form's limits](#the-forms-limits-widened-2026-12-27)).
`sweep_rooms.js --wide` draws its own sample by its own rules and seed (20261229, 200 runs): the corners of the new range at
crews 8 and 1, then rooms with at least one side outside the old range (31 draws inside it were drawn again). It was committed
and pushed as `33e8003` before the run; the old sample is unchanged. **0 of 200 stuck, short or thrown**, 4.3 min of CPU with 2
processes. 12 ran out of hours without a finding: crews 1 and 2 on the long days (`long_orders` 5, `morning_peak` 6,
`single_lines` 1).

**Again after the waiting places were fixed (2026-12-27).** Every room's waiting places moved ([the waiting
places](#the-waiting-places-found-and-fixed-2026-12-27)), so the whole sample ran again (`sweep_rooms.js --run`, 1 process):
**0 of 320 stuck, short or thrown**, 5.3 min of CPU. (The watch has people against people off; that nobody at a waiting place stands in a way is
checked on the floor, test_floor.js section 6.) 13 ran out of hours without a finding, all crew 1 on the long days as before.

### What `people` has to pass to run in a room (hand-over, 2026-12-27)

Written before `people --room` was built (it is, [below](#people-in-the-visitors-own-room-people---room-why---room-2026-12-27): `question.js` does this now).
`lab/test/test_room_fill.js` part 4 makes this call and runs it.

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

### The form's limits (widened 2026-12-27)

The aim was real small shops: 1 to 20 aisles, 2.4 to 30 m, crews 1 to 8. The form took 4 to 12 aisles of 3.6 to 12 m. Those
limits were untested, not real. What was found at each:
- **Aisles 1 to 20, bays 2 to 25 (2.4 to 30 m): now taken.** `roomCount.js LIMITS` is the one place the range is written;
  `layout.js` and the rooms words read it, and `smallestChange` never suggests a room outside it.
  - The floor builds at every corner. With 1 to 3 aisles the hall reaches north of the block, round the tables and waiting places
    that do not fit; since the fold those are only places beyond the crew the room holds ([the room holds its crew](#the-room-holds-its-crew-2026-12-27)).
  - The packing legs were 10.8358 m a trip in all 150 rooms of `test_room_count.js` before the fold (now 10.30 to 11.50 m in the narrow rooms that fold) (1, 2, 3, 4, 5, 7, 8, 12, 13 and 20
    aisles of 2.4, 3.6, 7.2, 12 and 30 m, three widths), and the engine's route equals the count's there.
  - `room_metres.js --wide` (20 rooms by seed 20261229, each with a side outside the old range, 120 runs): every term holds;
    the count is 97.0 % of what is walked (95.7 % in the old range: longer aisles make the packing legs a smaller share).
  - Liveness: the wide sample below, 0 of 200 stuck.
  - Speed: `countRoom` takes 32 ms in the largest room (20 aisles of 30 m, 6 shelves, 40 a shelf; 6,000 places), `fillRoom` 60
    ms; the page counts per key press, so this is no limit.
  - An aisle of 2 bays (2.4 m) is shorter than the 3 m before its mouth from which a walker counts as going in (`toteGrid.js
    TOTE.ask`); with people passing freely this only decides who is "in the aisle" for the slow case.
- **Still refused, with the reason in the refusal:** aisles narrower than 1.2 m (a person with a tote cannot turn round)
  or wider than 2.4 m (not checked); more than 6 shelves (no reserve above, every one a pick shelf); more than 40 products
  on a shelf of 1.2 m; more than 20 aisles or 25 bays (not tested); packing anywhere but the front (the only place the
  floor builds). Crews 1 to 8 as before (the model's limit). A shop where only one person fits in an aisle gets no crew
  (above).

### People in the visitor's own room (`people --room`, `why --room`, 2026-12-27)

```bash
node lab/cli.js people orders.csv --room "aisles=8 length=12 shelves=5 carry=24"    # typed as the rooms tool's --now
node lab/cli.js people orders.csv --room "aisles=8 length=12 shelves=5" --products 800
```

MCP and Python take the same text, or an object `{ aisles, aisleLengthM, aisleWidthM, levels, productsPerShelf, products,
carry }`. The object is read by the same `readRoom` under the same limits, and refused in the same words; its `products`,
as in the text, says where the products stand, and how many are kept is the top-level `products` (`--products 800`). The path is
`lab/lib/question.js`:
- `open` reads the room (`roomOf`) and builds the warehouse of the file's own products.
- `forDay` fills the room for the day (`fillRoom` with the shop's start and cutoff, and `toteUnits` = carry).
- `base` adds the block layout and `rules.tripUnits` = carry.

That path reads no file and no process, so the page can run it in a Web Worker (`test_people_room.js` checks the
modules). The sentences are in `lab/lib/peopleRoomWords.js` (English and Korean). They replace crewWords' "the warehouse
is not yours" and its trolley sentences, and they come from `ctx.room`, which is data. `withRoom` puts them in their place,
for the tools and for the answer worded again (`answerWords.js`, the page's other language), so both say the same.

**What is said, given or assumed.**
- The room as typed, with readRoom's notes (a width or products per shelf assumed, a length counted as whole bays).
- What is assumed: shelf bays of 1.2 m, and people pass each other freely, with no cost for company.
- What is not in the room: stock and refilling, the building's walls and doors, sorting orders on a cart.
- What people carry (`carry=`, 1 to 24, default a tote of 4). Above 24 it is refused with the reason: a trip also closes
  when 24 units of orders have come in (the wave), and the simulated trolley holds 27 boxes and 8 orders, fixed in the
  engine. On morning_peak, 6 aisles, 4 pickers: 337 trips with 4, 181 with 8, 93 with 16, 47 with 24, 27 and 48 alike (45
  with waves of 200 lines), and the count's trips are 47 at 24 too.
  The count closes a trip at the engine's 8 orders too, and at its 9 compartments of 4 boxes (decided 2026-12-27; `prepareDay`
  reads `TROLLEY_TOTES`, `TOTAL_COMPARTMENTS` and `TOTE_CAPACITY` from `footwear/routing.js`). Before, on orders of one box,
  the engine walked a trip per 8 orders whatever the cart and the count did not: `single_lines` (400 one-line orders) 50 trips
  at carry 8, 16 and 24 against the count's 50, 25 and 17. Now (`lab/test/test_room_trips.js`, 4 pickers, seed 11001):
  - `single_lines` at carry 4, 8, 16 and 24: 100, 50, 50, 50 trips in both;
  - `webshop`'s busiest day: 38/40, 18/21, 10/11, 10/11 (count/engine). The engine never mixes two waves on a trip; the count's day is one wave.

  When the orders close a trip before the boxes do, `rooms` and `people --room` say so in the assumed list: "A cart takes at most 8 orders at a time, each in its own box; a shop that picks many one-item orders in one go and sorts them at the table walks less than this." A setting for it is a known gap (`docs/product.md`).
  - Given: said back.
  - Guessed: said as a guess, with how far it moves the crew (what-to-ask.md: 5 pickers with a tote of 4, 3 with a cart of 24).
  - Above 8: the sentence adds that somebody with a cart passes others here as freely as somebody with a tote, so this is
    the best case for a cart.
- How fast people pick (`pace=`, order lines one person picks in an hour; [pace.md](pace.md) section 3): given, said back
  with the seconds a pick it leaves at the shelf; not given, the engine's own lines an hour in the room, said as a guess with
  which way the crew moves. A pace the room cannot give is refused with the most (or least) it allows.
- The trip sentence: by the waves or the shoe boxes carried. The trolley of 27 is not mentioned.
- Where the products stand.
  - `products=beside-packing` (the default, assumed and said) or `fronts`: by the sales of the file's other days.
  - `products=scattered`: one map, seed 1.
  - A file of one day: in no order, one map, seed 1, and said so.
- The products kept (`--products`).

The three crowding sentences about 1.47 m aisles do not come: in a room nobody waits in an aisle (0 % in every run
below), so crewWords never says them. The visitor's own list (`rooms --where`) is not taken by `people` yet.

**The slow case.** The recommended crew and one picker more run once more with `companySec` 6 (6 s lost whenever
somebody else is in the aisle). One sentence is said only when that changes the crew. With 6 s lost, the crew misses
the deadline, or one more picker saves more than the answer's "little" (`question.js` `slowChanges`, pure, so the page
needs no copy). The sentence says what was measured. Below it changed the crew once: on `single_lines`, with 6 s lost, a
picker more than 7 saves 5.2 min, just over the 5 min of "little", so the answer says 8 pickers rather than 7, with those
numbers (on 3 tries, so it is near the edge). On `morning_peak` it did not. On `long_orders` the crew is
already 8, the model's most, so it is not run.

**The shoe warehouse and a room, side by side.** By hand, 2026-12-27, the default seeds 1 to 3. The room is 6 aisles of
7.2 m, 1.5 m clear, 1 shelf, 5 products a shelf, products beside packing, and a tote of 4 (all defaults). Exploratory.

| File | Shoe warehouse | Last order packed | Room | Last order packed |
|---|---|---|---|---|
| `morning_peak` | 4 + 2 | 11:19 (11:07–11:42) | 5 + 2 | 11:04 (11:03–11:06) |
| `long_orders` | 7 + 2 | 10:13 (09:57–10:23); pickers wait 28 % in aisles | 8 + 3, and more would still help | 09:30 (09:21–09:37) |
| `single_lines` | 7 + 4 | after 1 h 44 min | 7 + 7, packing bound | after 56 min |
| `webshop` (busiest day, its own day of work) | – | – | 4 + 3 | 08:30 (08:27–08:33) |

Which differences an owner would believe:
- **The finish comes earlier in the small room.** 15 min to 48 min earlier. That is the room's walk: 6 aisles of 7.2 m
  against three corridors of a large warehouse. An owner whose shop is that small would believe it.
- **More pickers with a tote than with the dataset's trolley.** In `morning_peak` and `long_orders` the room needs one
  picker more, although the walk is shorter. A tote of 4 makes several times the trips of a trolley of 27. This is the
  difference the carry sentence names, and an owner who uses a cart would say so (`carry=24`). Believable once said, and
  the reason the form asks it.
- **Packers become the limit.** In `single_lines` it takes 7 packers, not 4: when picking is fast, packing is what is left.
  Believable, and the answer names packing as the limit.
- **Nobody ever waits in an aisle.** That is the assumption (people pass freely), not a finding. It is the least
  believable part for a narrow shop, and so it is said under "Assumed". A shop where only one person fits in an aisle
  gets no crew from this engine (above).
- **The tries agree more closely in the room.** The range of `morning_peak` is 3 min, not 35. That follows from nobody
  waiting. An owner should read it as the model's calm, not as a promise.

The check is `lab/test/test_people_room.js`:
- Without the engine: the text and the object give the same job, and `carry=24` gives 38 → 6 trips in the count. In the
  engine, 40 → 11 trips: the waves of 24 lines or 30 min still cut them.
- The refusals are in words, and the path is pure.
- With the engine: `webshop.csv` without a midnight pin (the shop's day as `people` cuts it); a file of one day; Korean;
  and `why --room`.

### The visitor's own list in `people` (`people --room ... --where stock.csv`, 2026-12-27)

`people --room "length=6 width=1.5" --where stock.csv` (and `why`, and the page's engine as `ask(file, { room, where: { text, parts,
numbering } })`) puts the list's products where the list says, and the rest as `rooms` does today. It uses the same reader as
`rooms --where` (`lab/lib/locations.js`, `roomWhere.js` `whereOf`, `placeList`), the same questions back, the same refusals, and
the same words (`roomWords.js`). The list's aisles and shelves are the room's unless typed, so `--room` needs only the length
and width. The count gets the list as its rule `given`, and the engine's block layout gets the count's places, so the count and
the played room cannot disagree. `lab/test/test_people_where.js` checks every product anyway, on three lists written there:
letters in the bays, odd and even bays facing each other, and products at several places (taken from the place nearest
packing). It also reads one code by hand both ways (bay 1 at the back gives bay 02; bay 1 at packing gives bay 04).

The answer says it in one entry under "Assumed": how many of the ordered products the list places, how many were moved because
their shelf was full, how many have no place, how many stand at several places, and which codes do not follow the
others. Then it says how the bays were taken. When the visitor did not say, it also counts the other ways and says how far
they move the walking of this day; above `MARGIN` (2 %) it asks them to say how their bays run.

A list whose codes do not say which part is the aisle is refused with the rooms tool's question: on the command line
`--parts "aisle=1 bay=2 shelf=3"` (exit 2), on the page as data (`listAsk: { ask, question }`) in the page's words.
A list column the reader is not sure of is asked with `--where-column "product=Style"` (the list's columns; `--column` is the
order file's, which `rooms --where` named by mistake until now), on the page without a setting. An order file its reader
refuses is refused by it first, with a list as with a full room. `scripts/test_ask_engine.js` cases `room-where`,
`room-where-ask` and `where-no-room` hold the page and the command line to the same answer. The reader's own sentence about a
list stays English in the Korean answer, as in `rooms`.

**How one code was read, under the answer (2026-12-27).** A list whose codes are read wrongly gives a confident wrong
room, so the answer says how it read one of the visitor's own codes. The line comes straight under the answer: in the text,
in the terminal's page (never held back for `--all`), in JSON as `listRead`, and on the page as `words.en.listRead` and
`words.ko.listRead`, without a setting to type. A file of several days says it once, under the headline. Example:

> "Q-C-2" was read as aisle Q, bay C, shelf 2: in the room the 2nd of 3 aisles from the left, the 3rd bay from packing, the
> 2nd of 4 shelves. If your codes do not run so, this answer is for another room: say how they run with --parts and
> --numbering.

The code is the one where a wrong reading would show most: a bay and a shelf other than 1 and unlike each other, in an aisle
other than the first. Where it stands is found by placing that code alone in the room (`placeList`), so a full shelf cannot
move it. `test_people_where.js` checks one code of each of the three lists by hand.

**The list for the page's form (2026-12-27).** `AskRoomLab.listForm(listText, items, { parts, numbering, columns })`
(`lab/lib/listForm.js`; its shape is written at the top of `src/ask/make/room_lab.js`) gives the form what the list says:
- aisles; bays along an aisle, counted both ways (each side on its own, or odd and even facing), with the one people takes;
- shelves, and the most products the list puts on one shelf of a bay;
- what is still to be measured (bay length, aisle width);
- one code as read;
- the question about the parts of a code, with a choice per part, or about a column, with a choice per column;
- refusals in the page's words, in both languages;
- the list in the shape `ask()` takes (`where`).

The list it gives `ask()` places every product where the command line's input places it (checked on the three lists).
`src/ask/room.js` is not touched: the field is built there from this shape.

### Does the list move the crew? (measured 2026-12-27, before any promise on the page)

`node scripts/room_lists.js --week week.csv` (its header has the method, fixed before the first run). `people --room` runs
as it comes: crews 1 to 8, 3 tries, packers found, no deadline. The files are webshop's busiest day, single_lines' one day
and the page's example week (its normal and its busiest day). Each file has one room of about twice the places its
products need:
- webshop: 3 aisles of 6 m, 2 shelves, 2 products a shelf;
- single_lines: 4 aisles of 7.2 m, 3 shelves, 3 a shelf;
- week: 6 aisles of 12 m, 3 shelves, 3 a shelf.

Our rule (no list) is best sellers by the other days beside packing, or scattered for a file of one day. It is compared with
three lists written by the script, each filling the room in one order:
- **by sales**: the file's own units, most first, on the places nearest packing. It knows the day answered, so this is its
  best case.
- **scattered**: a seeded draw over the whole room.
- **grouped**: by family, as small shops shelve. Footwear keeps a style's sizes together; webshop goes by SKU number. The
  families run in the shop's order of places with the free places spread between them.

Each cell: the crew people names (pickers + packers), when the last order is packed at that crew (mean of its 3 tries), and
the count's walking that day. In brackets, where the crew differs from our rule's: the finish at our rule's pickers, at the
packers named (a row of the search, whose packers are its chart's).

| File, day | Our rule | By sales | Scattered | Grouped |
|---|---|---|---|---|
| webshop, busiest | 1+1, 10:03, 1.0 km | 1+1, 10:03, 1.0 km | 1+1, 10:08, 1.3 km | 1+1, 10:07, 1.3 km |
| single_lines | 2+1, 341 min, 4.4 km | **1+1**, 395 min (2+1: 341 min), 3.5 km | 2+1, 341 min, 4.6 km | 2+1, 341 min, 4.6 km |
| week, normal | 3+2, 13:54, 11.9 km | 3+2, 13:54, 7.3 km | 3+2, 13:55, 12.6 km | 3+2, 13:54, 10.2 km |
| week, busiest | 4+2, 12:26, 12.6 km | 4+2, 12:24, 10.4 km | **5+2**, 12:14 (4+3: 12:44), 18.1 km | **5+2**, 12:13 (4+3: 12:32), 17.3 km |

**What it says.**
- **Walking moves a lot.** Against our rule it runs from 38 % less to 44 % more.
- **The crew mostly does not move.** In 9 of the 12 lists the crew is our rule's, and the finish moves by at most 5 min. Nothing moves on webshop or the week's normal day.
- **On the week's busiest day it moves by one picker.** people searches the pickers at its chart's 3 packers. There a fifth
  picker saves 36 min with the products scattered and 22 min grouped, more than the 15 min below which one more saves little,
  so people names 5 (then 2 packers). Under our rule the fifth saves 9 min, and people names 4+2 (by sales too). With the person
  more, the two lists finish about 12 min before our rule's 4+2 (12:14 and 12:13 against 12:26).
- **On single_lines the list decides whether one picker manages the day, by a few minutes.** Under our rule, one of the three
  tries with a single picker does not finish within the 8-hour day. With the products by sales all three finish (348 to
  475 min), so people names 1 picker; its slowest try is 5 min inside the 480. The crew stays 2+1 for the other two lists.

**So this is mostly about trust and about walking, not about the crew.** The page should say it that way: where the products
stand changes the walking a lot, the crew only on a busy day and then by one picker. A visitor whose shelves are not as our
rule guesses should give the list before trusting a crew of a busy day.

**Weak.**
- One room per file and one draw for scattered.
- By sales knows the day answered.
- The crew moves at thresholds: the 15 min "little", and whether a try finishes in the run's hours. A walking difference
  that crosses one of them moves a whole person; one that does not moves nothing. single_lines' 1+1 by sales hangs on one try
  5 min inside the day; with other seeds it may not hold.
- 3 tries, as the page runs.

Found on the way: filled from aisle 1, the grouped list left webshop's third aisle empty. people refuses a list with fewer
aisles than the room (as `rooms --where` does), so a shop with an empty aisle has to leave it out of the room.
Without `--where` nothing changes: the goldens, the saved answers and test:lab are as they were.

**The day in the form (2026-12-28).** In a file of several days the form draws, walks its one round and says its own pace on
one day: the first the comparison uses, and for the pace the first day people answer. When the visitor chooses a day under the
answer, all three are of that day (`orders.day`, `api.setDay(day)`; roomstep.js hands it on without building the form again, so
the room, the open "What if" and the list stay). "What if I change it?" still compares the two rooms over the file's days.

**The list in the form (2026-12-27, the data; its questions follow).** `api.setList(text, { parts, numbering, columns })`
of `AskRoom.mount` reads the list against the file's products with `listForm`, and `lab/lib/listPlace.js` reads it once more
(`listWhere`, the steps people take, now shared with `question.js`) to place it on each room the form counts (`listOn`). Read,
it fills the room: the list's aisles and shelves, its bays along an aisle (the ones people take) at 1.2 m each, the most
products it puts on a shelf, each within the form's limits; the visitor corrects the length. No bay-length field: `placeList`
spreads the list's bays in proportion over the room's own 1.2 m bays, as people do.

- **Used** means the list places on the room now (its aisles, and enough shelves). Then the count, the drawing, the round
  and the pace place every product where people place it (`test_ask_room.js` checks it product by product on `webshop.csv`
  with `webshop_places.csv`), the rooms tool's line is counted with `where` and the list's numbering, and `payload()` gives
  `list` (listForm's `where`, as `ask()` takes it) and `guessed: false`. Not used, or removed (`setList(null)`), nothing of it
  is sent. The list is not in the address.
- **The changed room** is counted as the rooms tool counts it: the products go over in their order along the walk (a moved
  table keeps them on their shelves). The list goes with the changed room too, and people carry its products from the room
  now the same way (`then.roomNow`, "A changed room in people" above).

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
- The two parts of a difference rest on a room in between. Where none of whole bays exists the split was not close (two
  aisles fewer: +2.6 % against an exact −0.9 %), so the page leaves the parts out there. A better room in between for that
  case is not known.
- The busiest aisle's minutes rest on 15.1 s a visit, a mean; the order of trips within the day (who waits for whom in
  that aisle) is not counted, so the real finish with one person to an aisle is later, by how much only a simulation says.
- Best sellers are ranked by the pilot's distance, which fills the aisle level with packing first. A shop that spreads its
  best sellers along the front of every aisle crowds one aisle far less (`fronts`, built since: the busiest share falls from
  about 40 % to 20 %) at about a sixth more walking ([the two readings](#the-same-room-under-the-two-readings-counting-only-2026-12-27)).
- An owner with only an order file may know neither how many products they keep nor how many stand on a shelf, above all with mixed sizes.
