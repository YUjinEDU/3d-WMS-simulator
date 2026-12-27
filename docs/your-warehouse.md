# Put in your own warehouse

[한국어](your-warehouse.ko.md)

<!-- Film: npm run film:page (scripts/e2e/film_page.js, CI job film-page, [film:page]); its room and answer are in img/film/page.json. -->
<img src="img/film/page-room-light-en.webp" alt="The people page with a made-up candle shop: its order file dropped on the page, the room drawn with its people, one aisle more, longer aisles and a cart, then the crews counted, the answer, and the button that plays the day in 3D" width="100%">

You run a small shop or warehouse and have never heard of this tool. You want to know how many people you need, or whether moving
a shelf would help, and you want the answer to be about **your** room, not about the shoe warehouse of the example.
This page says what to measure, where to click, what you will see, and what does not fit. The commands are folded away under each
example, for those who prefer them.

You need your order file ([what it looks like](../lab/README.md#your-orders)), a tape measure or your own feet, and ten minutes.

## 1. Measure the room

Stand where finished orders are packed, with your back to the front wall, and walk into the room. Seven things, in this order:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="img/your-warehouse/room-dark.svg">
  <img src="img/your-warehouse/room-light.svg" alt="Plan of the room the tool counts, seen from above: five aisles between shelf racks (the racks between two aisles have shelves on both sides), a cross aisle at the back and one at the front, a packing table at the front wall. Numbered: 1 an aisle, 2 its length, 3 its width, 4 shelves one above another and 5 products side by side on a shelf (a bay seen from the front, 1.2 m wide), 6 a person with a tote, 7 the shade of the shelves, darker where the best sellers stand." width="560">
</picture>

*Not to scale. The dashed line is one round of one person. The shelves are shaded darker the nearer they are to packing, where the best
sellers stand if you say so (7).*

1. **Aisles.** Count the walkways people pick from. Two shelf rows facing one walkway are one aisle; two racks back to back serve two aisles. Cross walkways along the ends do not count: the tool always puts one at the back (1.5 m) and one at the front (2.5 m). *Command line:* `aisles=6`
2. **Length of an aisle.** Metres of shelf along one aisle, one side only. A pace is about 0.75 m; a tape is better. It is counted in shelf bays of 1.2 m, so 7 m is read as 7.2 m. Feet are fine (the form has a switch *m / ft*). Aisles of different lengths: use the typical one. *Command line:* `length=7.2` or `length=24ft`
3. **Width of an aisle.** The clear floor between two facing shelves, not counting the shelves. The tool takes 1.2 m to 2.4 m; the form starts at 1.5 m. *Command line:* `width=1.5`
4. **Shelves one above the other.** Shelves one above another that a person reaches without a ladder. *Command line:* `shelves=3`
5. **Products on one shelf.** How many different products stand side by side on one 1.2 m of one shelf (the same product in three boxes is one). The form starts at 6. *Command line:* `per-shelf=6`
6. **What does one person carry.** What one person takes on one round, counted in shoe boxes (33 × 20 × 12 cm, or the same volume of your goods): a basket about 4, a big tote or crate 8, a cart about 24. *Command line:* `carry=4`
7. **Do your best sellers stand next to packing.** In the aisles next to packing, at the front of every aisle, or in no order. If you do not know, say so: the form then counts both. *Command line:* `products=scattered`

**Packing not in the middle.** The table can stand at the left or the right end of the front wall: the form asks it under *2. People and packing*, the command line takes `packing=left` or `packing=right`
in `--room` or `--now` (`middle` is the default). Left and right are as the plan shows them: the front wall at the bottom, aisle 1 on the left. A table on a side wall: take the nearer end of the front wall.
In the shop below the table at the left end gives the same slowest try (4 h 13 min, so the deadline of 8 h 00 min holds; the best try 3 h 06 min instead of 3 h 05 min), and `rooms --then packing=left` counts 6 % more walking, about 4 minutes a day.

Three more things the room does not tell the tool, and they move the answer more than most of the room does:

- **A deadline.** The page asks "Every order packed by (optional)"; the command line takes `--deadline 12:00`, or minutes after the start.
  Give the one you really have. Without one the answer names the crew after which another person saves little (under 15 minutes) or, when every further person still saves time, lists up to three crews
  and when each would be done, and asks you to say when it has to be out (the first two examples show it).
- **How many different products you keep in all.** The file shows only what was ordered; products nobody ordered also take up shelves.
  The form counts with the products of your file, so with a file of one day the walking comes out too short. The command line takes
  `--products 600`.
- **How many order lines one person picks in an hour of picking** (breaks and other jobs not counted). Take yesterday's pick lists and
  the clock: a stretch in which one person only picked, the lines on the lists they finished, divided by the hours. A line is one product on one
  order, whatever the quantity. Between 50 and 100 is ordinary for shelves ([why those numbers, and what real people do](data/pick-rates.md)).
  The form asks it under *2. People and packing*; the command line takes `pace=50` in `--room`. Left empty, the simulation's own pace (15 s at a shelf) is used, and the answer
  says what that makes in your room: "One person picks about 83 order lines an hour here, a guess" (the garage below; the shop 72, the company 106).
  The examples show how much it moves. At 50 lines an hour the garage's plan finishes by 11:44 instead of 10:20 (the deadline of 12:00 still holds), the shop's within 5 h 51 min instead of 4 h 13 min,
  and the small company, which meets 11:30 at its own 106, cannot with any crew of up to 8 pickers (it finishes at 11:24 at best). Your hour of picking holds waiting that the simulation adds again,
  so the answer says that the crew errs on the side of one too many. A pace higher than the room can give (a pick would take under 3 s) is refused in words, with the most it gives.

<!-- limits: the numbers of this table are the code's LIMITS (lab/lib/roomCount.js), 2026-12-27 -->
**What the tool takes** (a number outside it is refused, in words):

| | Smallest | Largest |
|---|---|---|
| aisles | 1 | 20 |
| length of an aisle | 2.4 m (2 bays) | 30 m (25 bays) |
| width of an aisle | 1.2 m | 2.4 m |
| shelves one above another | 1 | 6 |
| products on a shelf of 1.2 m | 1 | 40 |
| carry | 1 | 24 (a cart; more is refused, since a trip is closed after 24 units of orders) |
| pickers, packers | 1 | 8 each |

Always added by the tool, wherever your packing really is: the cross aisles of 1.5 m and 2.5 m, and a packing strip of 4 m across the front.
So even the smallest room is 10.4 m deep (2.4 m of shelf and 8 m of ends); a building shallower than that cannot be entered (see the garage).

## 2. In the page

Open the [simulator](https://yujinedu.github.io/3d-WMS-simulator/) (or `npm start` and http://localhost:3001) and press **My orders** at the top.
The page opens on a finished example; what you fill in stands beside it, on a phone above it:

1. **Your orders.** Drop your order file on the dashed box (CSV or Excel; it stays on your computer), and, if you have one, type the deadline.
   Without a file you can still describe a room: the page then plays the example's orders in it.
2. **Your warehouse.** Press *Describe your warehouse*. The form opens with a first guess; the drawing follows every number you change.
   Fill in 1 to 5 of the table with the **+** and **−** buttons or by typing (metres or feet), then step 2 *People and packing* (6; the lines an hour may stay empty, the packing table is in the middle until you say otherwise) and the
   question about the best sellers (7).

   <img src="img/your-warehouse/form-en.png" alt="The room form of My orders with its first guess: on the left five numbers (aisles, length, width, shelves, products on a shelf), what one person carries, the lines an hour, the place of the packing table, the number of places and the button How many people does this room need?; on the right the plan of the room, 49 ft across and 58 ft deep." width="640">

   Check three lines before you go on: **"The floor with packing: X across, Y deep"** is the size of the room the tool built: compare it with your building;
   **"N places. Your file has M products: …"** says whether your products fit; if they do not, it says which one number would make them fit.
3. **How many people does this room need?** Press the button. The answer is the same sentence as on the command line, with the chart of the crews (the deadline is asked once more just above the button):

   <img src="img/your-warehouse/answer-en.png" alt="The answer for a room, with a small sample file: 2 pickers and 1 packer are enough, the last order is packed at 08:10, the button Watch this day in 3D, the line This is your room on a few guesses, and the chart of the crews." width="640">

4. Open **What it assumes, and its limits** (below the answer) before you trust a number: its first lines, "The room: …" and "People carry …", repeat your room in words. Compare them with your plan.
5. **What if I change it?** (under the form) fills a second room with one change (one aisle more and each shorter, wider aisles, best sellers next to packing) and counts how far people walk in each.
   Then **How many people would the changed room need?** asks the question of step 3 for the changed room, with your file and your deadline, and puts both crews on one line: "Your room as it is: …. As you would change it: …."
   The button stays dim until the changed room holds your products. On the command line it is the same command with the other room (the shop below: 7 aisles of 6 m instead of 6 of 7.2 m: 2 pickers and 2 packers in both, within 4 h 04 min on the slowest try instead of 4 h 13 min).
   The address of the page holds your room: copy it to send it, or to come back.
6. **Watch this day in 3D** (under the answer) opens your room as the form drew it, with your crew and your orders coming in at their times. It has no door, windows or columns, the shelves are the
   engine's (a shoe box of one size to a product) and are empty at the end, because nobody refills. [What is weak](design/room-in-3d.md#what-is-weak)

*The pictures are the page as the check in Chrome takes it: the form with its first guess, and the answer for a sample file in a small room. They are not your room, and not one of the three below.*

## 3. Three rooms, three runs

The three use the sample files of this repository (synthetic, made for the tool by `lab/samples/make_people.js`; not a real shop's orders) and were run on 2026-12-27
with three tries per crew. The numbers are the tool's output, not forecasts. In the form you type the numbers of the table; the commands under each example give the same.

### A garage of 60 m²

**The room.** 10 m × 6 m, shelves on both long walls and one double-sided row in the middle, 4 shelves high, two walkways of 8 m and 1.2 m wide, a table at the door end;
about 27 bays of shelf face, 8 different tins side by side on a bay. In the form: **2 aisles, 8.4 m, 1.2 m, 4 shelves, 8 on a shelf**, a basket.
**The file:** [`lab/samples/people/webshop.csv`](../lab/samples/people/webshop.csv) (226 rows, 78 orders on the busiest day, 58 products).

**It does not fit the building, and the tool says so.** The form's line "The floor with packing" says 16.4 m deep for these numbers; the smallest room the tool can build is 10.4 m deep,
the garage is 6 m. Asked with `building=10x6` even for that smallest room (2 aisles of 2.4 m) the tool refuses:

> Error: The shelves as you gave them do not fit your building: they need 4.4 m across and 10.4 m in depth with packing, the building is 10 m x 6 m. No single change of aisles, length or width makes them fit and still hold your products: change two at once, or measure the building again. The nearest room this tool builds has a walkway behind the shelves and is 10.4 m deep for aisles of 2.4 m. In a room closed at the back people walk 10 to 60 % more in the aisles than it counts.

So the answer is for the nearest room, which is bigger than the garage. It errs both ways: **high** for the longer aisles, the cross aisle and the packing strip the garage has no room for, **low** for a back wall with no walkway behind the shelves (the refusal says 10 to 60 % more walking in the aisles).
It does not matter much here: with your best sellers next to packing (what the answer assumes when the file has several days) a hall of 20 aisles of 30 m (68 m × 38 m, the largest the tool takes) gives the same finish, 09:56; with products in no order it moves it by an hour (11:04 for 1 picker and 1 packer, against 10:06 for the garage's room).

**Without a deadline** the answer lists crews and when each is done:

> 1 picker and 1 packer get this day out by 09:56, 2 and 1 by 09:14, 2 and 2 by 08:49, if work starts at 08:00 and orders after 08:00 go out the next day. Say when it has to be out and the answer names the crew.

**Would I believe it? As far as it goes.** One person to pick and one to pack, done before ten on the busiest day (133 units), is plausible; the second picker brings it 42 minutes earlier, the second packer 25 more.
The clock is not yours: the answer says the orders come in round the clock (46 % between 22:00 and 06:00) and asks when you start. With the deadline you really have, 12:00:

> Plan 1 picker and 1 packer: on every try the last order is packed by 10:20 (09:40 on the best try), so your deadline of 12:00 holds, if work starts at 08:00 and orders after 08:00 go out the next day. In a shop this small one person often picks and packs. The model keeps the two jobs apart, so 1 picker and 1 packer means 2 people here, not 2 jobs one person shares. … A second picker would still bring it 41 min earlier, if you want room to spare.

**What you would do with it.** One person picks and packs and is done in the morning; a second brings the finish 41 minutes earlier. What moves it more than the room is what the person
carries: with a basket of 8 instead of 4 the same plan finishes by 09:58 instead of 10:20 on the slowest try, and 18 minutes earlier on average. Walking is small:
the rooms tool counts 7 minutes of walking for the whole day (17 if products stand in no order; it says that the answer depends on where they stand) against about two hours of picking. Moving shelves in a garage is not worth it.

<details><summary>The commands for this example</summary>

```
node lab/cli.js rooms lab/samples/people/webshop.csv --now "aisles=2 length=2.4 width=1.2 shelves=4 building=10x6"
node lab/cli.js people lab/samples/people/webshop.csv --room "aisles=2 length=8.4 width=1.2 shelves=4 per-shelf=8 carry=4" --seeds 1,2,3 --jobs 2
node lab/cli.js people lab/samples/people/webshop.csv --room "aisles=2 length=8.4 width=1.2 shelves=4 per-shelf=8 carry=4" --deadline 12:00 --seeds 1,2,3 --jobs 2
node lab/cli.js people lab/samples/people/webshop.csv --room "aisles=2 length=8.4 width=1.2 shelves=4 per-shelf=8 carry=8" --deadline 12:00 --seeds 1,2,3 --jobs 2
node lab/cli.js rooms lab/samples/people/webshop.csv --now "aisles=2 length=8.4 width=1.2 shelves=4 per-shelf=8 carry=4" --then products=fronts
node lab/cli.js people lab/samples/people/webshop.csv --room "aisles=2 length=8.4 width=1.2 shelves=4 per-shelf=8 carry=4 products=scattered" --deadline 12:00 --seeds 1,2,3 --jobs 2
node lab/cli.js people lab/samples/people/webshop.csv --room "aisles=20 length=30 width=1.2 shelves=4 per-shelf=8 carry=4" --deadline 12:00 --seeds 1,2,3 --jobs 2
node lab/cli.js people lab/samples/people/webshop.csv --room "aisles=20 length=30 width=1.2 shelves=4 per-shelf=8 carry=4 products=scattered" --deadline 12:00 --seeds 1,2,3 --jobs 2
```
</details>

### A shop with 6 aisles

**The room.** 6 aisles of 7.2 m, 1.5 m wide, 3 shelves, 6 products to a bay, a basket. In the form: **6, 7.2 m, 1.5 m, 3, 6**.
**The file:** [`lab/samples/people/single_lines.csv`](../lab/samples/people/single_lines.csv) (400 orders of one line each, no times).

> 2 pickers and 1 packer get this day out in 5 h 41 min (fewer do not get it done in a working day), 3 and 2 in 2 h 54 min, 4 and 3 in 2 h 00 min. Say when it has to be out and the answer names the crew.

**Would I believe it? Yes, as three choices, not as one answer.** 400 lines of one product each: 5 h 41 min with 3 people, 2 h 54 min with 5, 2 h 00 min with 7. The file has no times and there is no deadline,
so the tool cannot say which of the three you need. With the deadline of a working day (8 hours = 480 minutes):

> Plan 2 pickers and 2 packers: on every try the last order is packed within 4 h 13 min (3 h 05 min on the best try), so your deadline of 8 h 00 min holds. With 1 picker it is too late on 1 of 3 tries. A third picker would save 1 min, which is little (under 15 min).

**What you would do with it.** Two pickers and two packers; one picker is a gamble. The packers are the limit (the answer says "Packing sets the finish"):
one packer would also meet 8 hours, at 5 h 41 min; the answer adds the second because it brings the finish more than 2 hours earlier.
Whether to move shelves: in the form, press *What if I change it?* and then *One aisle more, each shorter*; the rooms tool says

> One aisle more, each 1.2 m shorter: people walk about the same. Not worth moving shelves for.

The same answer has a line about closing the products up towards packing. It counts the products you say you keep (`--products`): with 600 it says "would walk 21 % less",
with 216 (the file's own) 47 %, with 1,250 products in the room of 1,296 places 1 %. Without `--products` it counts the file's products only and says so. Give it, or the line promises too much.

<details><summary>The commands for this example</summary>

```
node lab/cli.js people lab/samples/people/single_lines.csv --room "aisles=6 length=7.2 width=1.5 shelves=3 carry=4" --seeds 1,2,3 --jobs 2
node lab/cli.js people lab/samples/people/single_lines.csv --room "aisles=6 length=7.2 width=1.5 shelves=3 carry=4" --deadline 480 --seeds 1,2,3 --jobs 2
node lab/cli.js rooms lab/samples/people/single_lines.csv --now "aisles=6 length=7.2 width=1.5 shelves=3" --then "aisles=7 length=6" --products 600
node lab/cli.js people lab/samples/people/single_lines.csv --room "aisles=7 length=6 width=1.5 shelves=3 carry=4" --deadline 480 --seeds 1,2,3 --jobs 2
node lab/cli.js people lab/samples/people/single_lines.csv --room "aisles=6 length=7.2 width=1.5 shelves=3 carry=4 packing=left" --deadline 480 --seeds 1,2,3 --jobs 2
node lab/cli.js rooms lab/samples/people/single_lines.csv --now "aisles=6 length=7.2 width=1.5 shelves=3" --then packing=left --products 600
node lab/cli.js rooms lab/samples/people/single_lines.csv --now "aisles=6 length=7.2 width=1.5 shelves=3" --then "aisles=7 length=6" --products 216
node lab/cli.js rooms lab/samples/people/single_lines.csv --now "aisles=6 length=7.2 width=1.5 shelves=3" --then "aisles=7 length=6" --products 1250
```
</details>

### A small company with 12 aisles

**The room.** 12 aisles of 9.6 m, 1.5 m wide, 4 shelves, carts that hold 24 boxes. In the form: **12, 9.6 m, 1.5 m, 4, 6**, a cart, deadline 11:30.
**The file:** [`lab/samples/people/morning_peak.csv`](../lab/samples/people/morning_peak.csv) (1,030 rows, orders from 07:29 to 10:58, 344 products); work starts at 07:30 (`--start 07:30`).

> Plan 4 pickers and 2 packers: on every try the last order is packed by 11:14 (11:09 on the best try), so your deadline of 11:30 holds. With 3 pickers it is too late on 1 of 3 tries. A fifth picker would save 2 min, which is little (under 15 min).

**What you would do with it.** Four pickers and two packers for the morning; three would be a risk on a bad day. The room is not the cause: the same count in 10 aisles of 11.4 m (two aisles fewer)
walks 1 % less, 4 minutes ("Not worth moving shelves for"). With `--pass no` (command line; the form does not ask) the rooms answer adds that the busiest aisle alone is in use 46 minutes a day,
far below the morning, so a cart that blocks an aisle is not what limits this shop. A cart of more than 24 boxes is refused (`carry=48`: "a trip here takes at most 24 shoe boxes … Give carry=24 for a cart that large or larger"): a trip is closed after 24 units of orders, so it would change nothing.

<details><summary>The commands for this example</summary>

```
node lab/cli.js people lab/samples/people/morning_peak.csv --room "aisles=12 length=9.6 width=1.5 shelves=4 carry=24" --deadline 11:30 --start 07:30 --seeds 1,2,3 --jobs 2
node lab/cli.js rooms lab/samples/people/morning_peak.csv --now "aisles=12 length=9.6 width=1.5 shelves=4" --then "aisles=10 length=11.4" --pass no
node lab/cli.js people lab/samples/people/morning_peak.csv --room "aisles=12 length=9.6 width=1.5 shelves=4 carry=48" --deadline 11:30 --start 07:30 --seeds 1,2,3 --jobs 2
```
</details>

### If you know where your products stand

Without a list the tool puts your best sellers next to packing (ranked by the sales of the file's other days) or, if you say so, in no order. If you keep a list of where each product stands today
(a stock list: the product as in your orders, and its place code), give it: in the form, once your order file is dropped, under *Or give your list of where each product stands*; on the command line with `--where` (`people`, `why` and `rooms` take it).
[`lab/samples/people/webshop_places.csv`](../lab/samples/people/webshop_places.csv) is an invented one for `webshop.csv` (58 products in the order of their names, 2 aisles of 7 bays of 4 shelves, codes like `A-01-1`).
With a list the room needs only the length of an aisle and its width: the aisles and shelves are the list's.

The tool must know which part of a code is the aisle. It cuts the first code and asks: *Your list's places look like "A-01-1". … It is cut into 1 "A", 2 "01", 3 "1". My guess: aisle 1, bay 2, shelf 3.*
The first command below asks; the second says it once with `--parts "aisle=1 bay=2 shelf=3"` and plays the day:

```
node lab/cli.js rooms lab/samples/people/webshop.csv --where lab/samples/people/webshop_places.csv --now "bay=1.2 width=1.2"
node lab/cli.js people lab/samples/people/webshop.csv --room "length=8.4 width=1.2 carry=4" --where lab/samples/people/webshop_places.csv --parts "aisle=1 bay=2 shelf=3" --deadline 12:00 --seeds 1,2,3 --jobs 2
```

The answer then says, near the top, how it read one code of your list, and under *Assumed* what it could not know:

> "B-02-3" was read as aisle B, bay 2, shelf 3: in the room the 2nd of 2 aisles from the left, the 1st bay from packing, the 3rd of 4 shelves. If your codes do not run so, this answer is for another room: say how they run with --parts and --numbering.
>
> Your list gives a place to 58 of the 58 products ordered. Your list does not say which end of an aisle is bay 1, nor whether odd and even bays face each other across it; taken: bay 1 at packing, odd and even bays facing each other. Read the other ways, the walking of this day is 0.0 % more to 11 % more: say how your bays run.

On this list (products by name, not by sales) the same plan finishes by 10:31 on the slowest try instead of 10:20. If the answer says "say how your bays run", it is telling you the walking changes by more than 2 % with the reading it could not know:
add `--numbering bay1=back` (bay 1 is at the back wall) and the answer is counted that way. [How the list is read](design/two-rooms.md#the-visitors-own-list-in-people-people---room----where-stockcsv-2026-12-27)

## 4. My room is not like that

The tool counts **one rectangular block**: parallel aisles with shelves on both sides, a cross aisle at the back and at the front, packing on the front wall (in the middle, or at the end of the first or the last aisle).
The form says it too: "The form draws one block of shelves with packing in front of it." For each shape that is not that, what comes nearest, and which way the answer is wrong.

- **Two blocks (two halls, a wall with a door between).** Nearest today: one block with all the aisles; each aisle as long as the typical one. The answer errs: **Low:** the walk between the blocks, and through the door, is not in it. If the blocks are in different buildings it cannot be done: run each on its own orders.
- **An L.** Nearest today: a rectangle with the same number of aisles, each as long as the average aisle (weigh by where the best sellers stand). The answer errs: **Slightly low:** the walk round the corner is not in it. How much depends on the arm; not measured.
- **Packing in a corner of the front wall.** Choose it in step 2: the end of aisle 1, the middle or the end of the last aisle; the drawing, the walk and the people follow. With 8 aisles (about 20 m across), a table in the corner adds about 20 m, 17 s, to every round against the middle. In *What if I change it?* a moved table is a change of its own: the products stay on their shelves.
- **Packing on a side wall.** Nearest today: the end of the front wall nearer it. The answer errs: **Low:** the walk along the side wall to your table is not in it.
- **Shelves along the walls only.** Nearest today: count every walkway as an aisle (even with one shelf side) and halve *products on one shelf*, so that the places are as many as yours. Do **not** pair two walls into one aisle. The answer errs: About right. Paired, the count walks 28 % less on `single_lines` (8 one-sided walkways of 7.2 m against 4 two-sided aisles) than counting each walkway.
- **Pallets on the floor.** Nearest today: 1 shelf, 1 product on a shelf (one pallet to a 1.2 m bay), width 2.4 m, and `--unitSec 4.3` for whole cases (command line). The answer errs: **Low:** no forklift or pallet jack, no waiting for a pallet to be brought down; aisles wider than 2.4 m cannot be given.
- **Two storeys.** Nearest today: cannot be done. *Shelves one above the other* are shelves, not a second floor with stairs. The answer errs: If you count only the floor where most picks happen, **low** by the trips to the other floor.

## 5. What the answer does not know about your room

- **People pass each other everywhere, at no cost.** Two people with carts in a 1.2 m aisle do not wait for each other. `rooms --pass no` shows what it would mean (the busiest aisle's time) in the walking count; the crew count does not use it.
- **A cart in a narrow aisle** is as easy to steer as a tote: for carts the answer is the best case.
- **Sorting.** Several orders on one cart need a place for each; the time to choose it is not in it.
- **Stock.** Every product is on its shelf in the quantity ordered from the start; nobody refills, receives or counts.
- **Walls, doors, steps, your building's shape**, except that the shelves must fit it if you give the building (command line `building=`).
- **Your own people**, unless you say how fast they pick (`pace=`): then it is a pace of 15 s at a shelf from a real shoe warehouse, with some people slower and some faster, and the answer says how many lines an hour that is in your room. Read the differences between crews as firmer than the clock times.

The sentences of this list are in every answer's *Assumed* list, in the same words.

## More

- [How fast do people pick](data/pick-rates.md): what real shops and studies report, and the usual 50 to 100 lines an hour; [how the answer takes your pace](design/pace.md).
- [What the form must ask](design/what-to-ask.md): why people carry and pace, not the room, move the answer.
- [The commands](../lab/README.md) · [rooms and their limits](design/two-rooms.md)
