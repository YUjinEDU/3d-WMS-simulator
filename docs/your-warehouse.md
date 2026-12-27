# Put in your own warehouse

[한국어](your-warehouse.ko.md)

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

Three more things the room does not tell the tool, and they move the answer more than most of the room does:

- **A deadline.** The page asks "Every order packed by (optional)"; the command line takes `--deadline 12:00`, or minutes after the start.
  Give the one you really have. Without one the answer names the crew that clears the whole day soonest, which is not the smallest crew
  that is enough (the first two examples show it).
- **How many different products you keep in all.** The file shows only what was ordered; products nobody ordered also take up shelves.
  The form counts with the products of your file, so with a file of one day the walking comes out too short. The command line takes
  `--products 600`.
- **How many order lines one person picks in an hour of picking** (breaks and other jobs not counted). Take yesterday's pick lists and
  the clock: a stretch in which one person only picked, the lines on the lists they finished, divided by the hours. A line is one product on one
  order, whatever the quantity. The tool does not take this number yet: it picks at the pace of a real shoe warehouse, **about 70 lines an hour
  with a tote of 4 and about 115 with a cart of 24** ([why those numbers, and what real people do](data/pick-rates.md)). Between 50 and 100 is ordinary for shelves.
  If yours is far lower you need more people: at 50 lines an hour the picking work is 28 to 44 % longer on the sample files, at 40 it is 54 to 76 % longer.

<!-- limits: the numbers of this table are the code's LIMITS (lab/lib/roomCount.js), 2026-12-27 -->
**What the tool takes** (a number outside it is refused, in words):

| | Smallest | Largest |
|---|---|---|
| aisles | 1 | 20 |
| length of an aisle | 2.4 m (2 bays) | 30 m (25 bays) |
| width of an aisle | 1.2 m | 2.4 m |
| shelves one above another | 1 | 6 |
| products on a shelf of 1.2 m | 1 | 40 |
| carry | 1 | 60 (above 24 changes nothing: a trip is closed after 24 units of orders) |
| pickers, packers | 1 | 8 each |

Always added by the tool, wherever your packing really is: the cross aisles of 1.5 m and 2.5 m, and a packing strip of 4 m across the front.
So even the smallest room is 10.4 m deep (2.4 m of shelf and 8 m of ends); a building shallower than that cannot be entered (see the garage).

## 2. In the page

Open the answer page of this project (the published page, or `npm start` and http://localhost:3001).
It opens on a finished example. Under **Try your own orders and warehouse**:

1. **Your orders.** Drop your order file on the dashed box (CSV or Excel; it stays on your computer), and, if you have one, type the deadline.
   Without a file you can still describe a room: the page then plays the example's orders in it.
2. **Your warehouse.** Press *Describe your warehouse*. The form opens with a first guess; the drawing follows every number you change.
   Fill in 1 to 5 of the table with the **+** and **−** buttons or by typing (metres or feet), then step 2 *People and packing* (6; the lines an hour may stay empty, the packing table is in the middle until you say otherwise) and the
   question about the best sellers (7).

   <img src="img/your-warehouse/form-en.png" alt="The room form of the answer page: the plan of the room at the top, five numbers (aisles, length, width, shelves, products on a shelf), the question about the best sellers, what people carry, and below them the line with the number of places and the button How many people does this room need?" width="480">

   Check three lines before you go on: **"The floor with packing: X across, Y deep"** is the size of the room the tool built: compare it with your building;
   **"N places. Your file has M products: …"** says whether your products fit; if they do not, it says which one number would make them fit.
3. **How many people does this room need?** Press the button. The answer is the same sentence as on the command line, with the chart of the crews:

   <img src="img/your-warehouse/answer-en.png" alt="The answer for a room: 3 pickers and 2 packers are enough, the last order is packed at 07:55, the line 'This is your room on a few guesses', and the chart of the crews." width="480">

4. Read **What was assumed** (below the answer) before you trust a number: its first lines, "The room: …" and "People carry …", repeat your room in words. Compare them with your plan.
5. **What if I change it?** (under the form) fills a second room with one change (one aisle more and each shorter, wider aisles, best sellers next to packing) and counts how far people walk in each.
   The address of the page holds your room: copy it to send it, or to come back.

*The pictures are of the page as of 2026-12-27 (a form with its first guess, not your room).*

## 3. Three rooms, three runs

The three use the sample files of this repository (synthetic, made for the tool by `lab/samples/make_people.js`; not a real shop's orders) and were run on 2026-12-27
with three tries per crew. The numbers are the tool's output, not forecasts. In the form you type the numbers of the table; the commands under each example give the same.

### A garage of 60 m²

**The room.** 10 m × 6 m, shelves on both long walls and one double-sided row in the middle, 4 shelves high, two walkways of 8 m and 1.2 m wide, a table at the door end;
about 27 bays of shelf face, 8 different tins side by side on a bay. In the form: **2 aisles, 8.4 m, 1.2 m, 4 shelves, 8 on a shelf**, a basket.
**The file:** [`lab/samples/people/webshop.csv`](../lab/samples/people/webshop.csv) (226 rows, 78 orders on the busiest day, 58 products).

**It does not fit the building, and the tool says so.** The form's line "The floor with packing" says 16.4 m deep for these numbers; the smallest room the tool can build is 10.4 m deep,
the garage is 6 m. Asked with `building=10x6` even for that smallest room (2 aisles of 2.4 m) the tool refuses:

> Error: The shelves as you gave them do not fit your building: they need 4.4 m across and 10.4 m in depth with packing, the building is 10 m x 6 m. No single change of aisles, length or width makes them fit and still hold your products: change two at once, or measure the building again.

So the answer is for the nearest room, which is bigger than the garage, and it errs **high** on walking (longer aisles, a cross aisle and a packing strip the garage has no room for).
It does not matter much here: a hall of 20 aisles of 30 m (68 m × 38 m, the largest the tool takes) moves the same answer by 19 minutes (the mean finish 10:15 instead of 09:56).

**Without a deadline:**

> … 5 pickers and 4 packers are enough: the last order is packed at 08:23 (08:21 to 08:26 over 3 tries). A sixth picker would save 3 min on average, which is little (under 5 min) …

**Would I believe it? No.** Nine people in 60 m² for 78 orders. Forty of the 78 orders wait at 08:00, and with no deadline the answer is the crew that clears them in minutes. With the deadline you really have, 12:00:

> … Plan 1 picker and 1 packer: on every try the last order is packed by 10:20 (09:41 on the best try), so your deadline of 12:00 holds. In a shop this small one person often picks and packs. The model keeps the two jobs apart, so 1 picker and 1 packer means 2 people here, not 2 jobs one person shares. A second picker would still bring it 42 min earlier, if you want room to spare.

**What you would do with it.** One person picks and packs and is done in the morning; a second brings the finish 42 minutes earlier. What moves it more than the room is what the person
carries: with a basket of 8 instead of 4 the same plan finishes by 09:58 instead of 10:20 on the slowest try, and 17 minutes earlier on average. Walking is small:
the rooms tool counts 8 minutes of walking for the whole day against about two hours of picking. Moving shelves in a garage is not worth it.

<details><summary>The commands for this example</summary>

```
node lab/cli.js rooms lab/samples/people/webshop.csv --now "aisles=2 length=2.4 width=1.2 shelves=4 building=10x6"
node lab/cli.js people lab/samples/people/webshop.csv --room "aisles=2 length=8.4 width=1.2 shelves=4 per-shelf=8 carry=4" --seeds 1,2,3 --jobs 2
node lab/cli.js people lab/samples/people/webshop.csv --room "aisles=2 length=8.4 width=1.2 shelves=4 per-shelf=8 carry=4" --deadline 12:00 --seeds 1,2,3 --jobs 2
node lab/cli.js people lab/samples/people/webshop.csv --room "aisles=2 length=8.4 width=1.2 shelves=4 per-shelf=8 carry=8" --deadline 12:00 --seeds 1,2,3 --jobs 2
node lab/cli.js rooms lab/samples/people/webshop.csv --now "aisles=2 length=8.4 width=1.2 shelves=4 per-shelf=8 carry=4" --then products=fronts
```
</details>

### A shop with 6 aisles

**The room.** 6 aisles of 7.2 m, 1.5 m wide, 3 shelves, 6 products to a bay, a basket. In the form: **6, 7.2 m, 1.5 m, 3, 6**.
**The file:** [`lab/samples/people/single_lines.csv`](../lab/samples/people/single_lines.csv) (400 orders of one line each, no times).

> 7 pickers and 7 packers are enough: the last order is packed after 55 min (52 min to 59 min over 3 tries) …

**Would I believe it? No.** Fourteen people to pick 400 lines that one person could do in a day. The same cause: the file has no times, there is no deadline,
and "enough" means "one more picker saves little". With the deadline of a working day (8 hours = 480 minutes):

> Plan 2 pickers and 2 packers: on every try the last order is packed within 4 h 13 min (3 h 05 min on the best try), so your deadline of 8 h 00 min holds. With 1 picker it is too late on 1 of 3 tries. A third picker would save 1 min, which is little (under 10 min).

**What you would do with it.** Two pickers and two packers; one picker is a gamble. The packers are the limit (the answer says "Packing sets the finish").
Whether to move shelves: in the form, press *What if I change it?* and then *One aisle more, each shorter*; the rooms tool says

> One aisle more, each 1.2 m shorter: people walk about the same. Not worth moving shelves for.

The same answer lists "closing them up towards packing … would walk 47 % less". Do not act on that line yet: it counts only the products in your file and gives the same 47 %
whether you keep 216 or 1,250 products in a room of 1,296 places.

<details><summary>The commands for this example</summary>

```
node lab/cli.js people lab/samples/people/single_lines.csv --room "aisles=6 length=7.2 width=1.5 shelves=3 carry=4" --seeds 1,2,3 --jobs 2
node lab/cli.js people lab/samples/people/single_lines.csv --room "aisles=6 length=7.2 width=1.5 shelves=3 carry=4" --deadline 480 --seeds 1,2,3 --jobs 2
node lab/cli.js rooms lab/samples/people/single_lines.csv --now "aisles=6 length=7.2 width=1.5 shelves=3" --then "aisles=7 length=6" --products 600
```
</details>

### A small company with 12 aisles

**The room.** 12 aisles of 9.6 m, 1.5 m wide, 4 shelves, carts that hold 24 boxes. In the form: **12, 9.6 m, 1.5 m, 4, 6**, a cart, deadline 11:30.
**The file:** [`lab/samples/people/morning_peak.csv`](../lab/samples/people/morning_peak.csv) (1,030 rows, orders from 07:29 to 10:58, 344 products); work starts at 07:30 (`--start 07:30`).

> Plan 4 pickers and 2 packers: on every try the last order is packed by 11:14 (11:09 on the best try), so your deadline of 11:30 holds. With 3 pickers it is too late on 1 of 3 tries. A fifth picker would save 2 min, which is little (under 11 min).

**What you would do with it.** Four pickers and two packers for the morning; three would be a risk on a bad day. The room is not the cause: the same count in 10 aisles of 11.4 m (two aisles fewer)
walks 1 % more ("Not worth moving shelves for"). With `--pass no` (command line; the form does not ask) the rooms answer adds that the busiest aisle alone is in use 46 minutes a day,
far below the morning, so a cart that blocks an aisle is not what limits this shop. A cart of more than 24 boxes would not change the answer (48 gave the same table): a trip is closed after 24 units of orders.

<details><summary>The commands for this example</summary>

```
node lab/cli.js people lab/samples/people/morning_peak.csv --room "aisles=12 length=9.6 width=1.5 shelves=4 carry=24" --deadline 11:30 --start 07:30 --seeds 1,2,3 --jobs 2
node lab/cli.js rooms lab/samples/people/morning_peak.csv --now "aisles=12 length=9.6 width=1.5 shelves=4" --then "aisles=10 length=11.4" --pass no
```
</details>

## 4. My room is not like that

The tool counts **one rectangular block**: parallel aisles with shelves on both sides, a cross aisle at the back and at the front, packing on the front wall (in the middle, or at the end of the first or the last aisle).
The form says it too: "Two blocks or an L-shape cannot be drawn here yet." For each shape that is not that, what comes nearest, and which way the answer is wrong.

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
- **Your own people.** A pace of 15 s at a shelf from a real shoe warehouse, with some people slower and some faster; not yours. Read the differences between crews as firmer than the clock times.

The sentences of this list are in every answer's *Assumed* list, in the same words.

## More

- [How fast do people pick](data/pick-rates.md): where "70 lines an hour" comes from, what real shops and studies report.
- [What the form must ask](design/what-to-ask.md): why people carry and pace, not the room, move the answer.
- [The commands](../lab/README.md) · [rooms and their limits](design/two-rooms.md)
