# Put in your own warehouse

[한국어](your-warehouse.ko.md)

You run a small shop or warehouse and have never heard of this tool. You want to know how many people you need, or whether moving
a shelf would help, and you want the answer to be about **your** room, not about the shoe warehouse of the example. This page says
what to measure, how, and what to type; then three runs, what does not fit, and what the answer does not know.

You need: your order file ([what it looks like](../lab/README.md)), a tape measure or your own feet, and ten minutes.
The commands run in a copy of this repository (Node 20 or newer). The answer page is getting a form for the same facts; until
then `node lab/cli.js people` and `node lab/cli.js rooms` take them as shown here.

## 1. What to measure

Stand where finished orders are packed, with your back to the front wall. Walk into the room and note, in this order:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="img/your-warehouse/room-en-dark.svg">
  <img src="img/your-warehouse/room-en-light.svg" alt="Plan of the room the tool counts: a back cross aisle, five aisles between shelf rows, a front cross aisle and a packing table at the front wall; seven numbered things to measure: aisles, length, width, shelves, products on a shelf, packing, what one person carries." width="820">
</picture>

| # | What | How | You type |
|---|---|---|---|
| 1 | **Aisles** | Count the walkways people pick from. Two shelf rows facing one walkway are one aisle; two rows back to back serve two aisles. Cross walkways along the ends do not count: the tool always puts one at the back (1.5 m) and one at the front (2.5 m). | `aisles=6` |
| 2 | **Length** | Metres of shelf along one aisle, one side only. A pace is about 0.75 m; a tape is better. Counted in bays of 1.2 m, so 7 m is read as 7.2 m. Feet are fine: `length=40ft`. Aisles of different lengths: use the typical one. | `length=7.2` |
| 3 | **Width** | The clear floor between two facing shelves, not counting the shelves. The tool takes 1.2 m to 2.4 m. Feet too: `width=5ft`. Default 1.5 m. | `width=1.5` |
| 4 | **Shelves** | Shelves one above another that a person reaches without a ladder. | `shelves=3` |
| 5 | **On a shelf** | How many different products stand side by side on one 1.2 m of one shelf (the same product in three boxes is one). Default 6. | `per-shelf=6` |
| 6 | **Where products stand** | Are your best sellers nearest the packing table (`beside-packing`, the default), at the front of every aisle (`fronts`), or in no order (`scattered`)? | `products=scattered` |
| 7 | **What people carry** | What one person takes on one round, counted in shoe boxes (33 × 20 × 12 cm, or the same volume of your goods). The default is a tote of 4. A cart: about 24. | `carry=4` |

Two more things the room does not tell the tool, and that move the answer more than most of the room:

- **How many different products you keep in all** (`--products 600`). The file shows only what was ordered; products that nobody ordered
  also take up shelves. Without it the room is filled with the file's products only and walking comes out too short.
- **How many order lines one person picks in an hour of picking** (not counting breaks or other jobs). Take yesterday's pick lists
  and the clock: pick a stretch in which one person only picked, count the lines on the lists they finished, divide by the hours of
  picking. A line is one product on one order, whatever the quantity. The tool does not take this number yet: it picks at the pace of a real
  shoe warehouse, **about 70 lines an hour with a tote of 4 and about 115 with a cart of 24** ([why those numbers, and what real people
  do](data/pick-rates.md)). Between 50 and 100 is ordinary for picking from shelves. If yours is far lower, the crew you need is larger: at 50 lines an hour
  (pace ×1.5) the picking work is 28 to 44 % longer on the sample files, at 40 (×2) 54 to 76 % longer.

And one thing about your day, not your room: **a deadline** (`--deadline 12:00`, or minutes after the start). Without one the answer names the crew
that clears the whole day soonest, which is not the smallest crew that is enough (see the first two examples).

**Check what it read.** Every answer ends with an *Assumed* list. Its lines "The room: …" and "People carry …" repeat your room in words:
compare them with your drawing before you read anything else.

<!-- limits: the numbers of this table are the code's LIMITS (lab/lib/roomCount.js), 2026-12-27 -->
**What the tool takes today** (a number outside this is refused, in words):

| | Smallest | Largest |
|---|---|---|
| aisles | 4 | 12 |
| length of an aisle | 3.6 m (3 bays) | 12 m (10 bays) |
| width of an aisle | 1.2 m | 2.4 m |
| shelves one above another | 1 | 6 |
| products on a shelf of 1.2 m | 1 | 40 |
| carry | 1 | 60 (above 24 changes nothing: a trip is closed after 24 units of orders) |

## 2. Three rooms, three runs

All three use the sample files of this repository and were run on 2026-12-27 with `--seeds 1,2,3 --jobs 2`. The numbers are the tool's
output, not forecasts for a real shop: the files are synthetic samples made for the tool (`lab/samples/make_people.js`), not a real shop's orders.

### A garage of 60 m²

**The room.** 10 m × 6 m, shelves on both long walls and one double-sided row in the middle, 4 shelves high, two walkways of 8 m and
1.2 m wide, a table at the door end. About 27 bays of shelf face; 8 different tins side by side on a bay.
**The file:** [`lab/samples/people/webshop.csv`](../lab/samples/people/webshop.csv) (226 rows, 78 orders on the busiest day, 58 products).

The tool cannot take two aisles (smallest: 4) and its smallest room is bigger than the garage. Asked for the garage's size it says so:

```
node lab/cli.js rooms lab/samples/people/webshop.csv --now "aisles=4 length=3.6 width=1.2 shelves=4 building=10x6"
Error: The shelves as you gave them do not fit your building: they need 8.8 m across and 11.6 m in depth
with packing, the building is 10 m x 6 m. No single change of aisles, length or width makes them fit …
```

So the nearest room is 4 aisles with about the same shelf space, and the building is left out:

```
node lab/cli.js people lab/samples/people/webshop.csv --room "aisles=4 length=4.8 width=1.2 shelves=4 per-shelf=8 carry=4" --seeds 1,2,3 --jobs 2
```
> … 5 pickers and 4 packers are enough: the last order is packed at 08:23 (08:21 to 08:26 over 3 tries). A sixth picker would save 3 min on average, which is little (under 5 min) …

**Would I believe it? No.** Nine people in 60 m² for 78 orders. The reason is in the answer: 40 of the 78 orders wait at 08:00 and, with no deadline,
the answer is the crew that clears them in minutes. Give the deadline you really have:

```
node lab/cli.js people lab/samples/people/webshop.csv --room "aisles=4 length=4.8 width=1.2 shelves=4 per-shelf=8 carry=4" --deadline 12:00 --seeds 1,2,3 --jobs 2
```
> … Plan 1 picker and 1 packer: on every try the last order is packed by 10:20 (09:41 on the best try), so your deadline of 12:00 holds. In a shop this small one person often picks and packs. The model keeps the two jobs apart, so 1 picker and 1 packer means 2 people here, not 2 jobs one person shares. A second picker would still bring it 42 min earlier, if you want room to spare.

**What the owner does with it.** One person picks and packs and is done in the morning; a second person brings the finish 42 minutes earlier.
What moves it more than the room is what the person carries: with `carry=8` (a basket of 8 instead of 4) the same plan finishes by 09:58 instead of 10:20 on the slowest try, and about 17 minutes earlier on average.
Walking is small here: `rooms … --then products=fronts` counts 8 minutes of walking for the whole day, against about two hours of picking. Moving shelves in a garage is not worth it.

### A shop with 6 aisles

**The room.** 6 aisles of 7.2 m, 1.5 m wide, 3 shelves, 6 products to a bay.
**The file:** [`lab/samples/people/single_lines.csv`](../lab/samples/people/single_lines.csv) (400 orders of one line each, no times).

```
node lab/cli.js people lab/samples/people/single_lines.csv --room "aisles=6 length=7.2 width=1.5 shelves=3 carry=4" --seeds 1,2,3 --jobs 2
```
> 7 pickers and 7 packers are enough: the last order is packed after 55 min (52 min to 59 min over 3 tries) …

**Would I believe it? No.** 14 people to pick 400 lines that one person could do in a day. Same cause: the file has no times, there is no deadline,
and "enough" means "one more picker saves less than 5 minutes". With the deadline of a working day:

```
node lab/cli.js people lab/samples/people/single_lines.csv --room "aisles=6 length=7.2 width=1.5 shelves=3 carry=4" --deadline 480 --seeds 1,2,3 --jobs 2
```
> Plan 2 pickers and 2 packers: on every try the last order is packed within 4 h 13 min (3 h 05 min on the best try), so your deadline of 8 h 00 min holds. With 1 picker it is too late on 1 of 3 tries. A third picker would save 1 min …

**What the owner does with it.** Two pickers and two packers; one picker is a gamble. The packers are the limit (the answer says "Packing sets the finish").
Whether to move shelves:

```
node lab/cli.js rooms lab/samples/people/single_lines.csv --now "aisles=6 length=7.2 width=1.5 shelves=3" --then "aisles=7 length=6" --products 600
```
> One aisle more, each 1.2 m shorter: people walk about the same. Not worth moving shelves for.

The same answer lists "closing them up towards packing … would walk 47 % less". **Do not act on that line yet:** it counts only the products in your file and gives the same
47 % whether you keep 216 or 1,250 products in a room of 1,296 places, where closing up can hardly help. It is reported to the people who maintain the tool.

### A small company with 12 aisles

**The room.** 12 aisles of 9.6 m, 1.5 m wide, 4 shelves, carts that hold 24 boxes.
**The file:** [`lab/samples/people/morning_peak.csv`](../lab/samples/people/morning_peak.csv) (1,030 rows, orders from 07:29 to 10:58, 344 products).

```
node lab/cli.js people lab/samples/people/morning_peak.csv --room "aisles=12 length=9.6 width=1.5 shelves=4 carry=24" --deadline 11:30 --start 07:30 --seeds 1,2,3 --jobs 2
```
> Plan 4 pickers and 2 packers: on every try the last order is packed by 11:14 (11:09 on the best try), so your deadline of 11:30 holds. With 3 pickers it is too late on 1 of 3 tries. A fifth picker would save 2 min, which is little (under 11 min).

**What the owner does with it.** Four pickers and two packers for the morning; three would be a risk on a bad day. The room is not the cause: the same count in 10 aisles of 11.4 m, which is two aisles fewer,
walks 1 % more (`rooms … --then "aisles=10 length=11.4" --pass no`: "Not worth moving shelves for"). With `--pass no` the answer adds that the busiest aisle alone is in use 43 minutes a day,
far below the morning, so a cart that blocks an aisle is not what limits this shop.
A cart of more than 24 boxes would not change the answer (`carry=48` gave the same table): a trip is closed after 24 units of orders.

## 3. My room is not like that

The tool counts **one rectangular block**: parallel aisles with shelves on both sides, a cross aisle at the back and at the front, packing in the middle of the front wall.
For each shape that is not that, what comes nearest today, and which way the answer is wrong.

| Your room | Nearest today | The answer errs |
|---|---|---|
| **Two blocks** (two halls, a wall with a door between) | One block with all the aisles; each aisle as long as the typical one. | **Low:** the walk between the blocks, and through the door, is not in it. If the blocks are in different buildings it cannot be done: run each on its own orders. |
| **An L** | A rectangle with the same number of aisles, each as long as the average aisle (weigh by where the best sellers stand). | **Slightly low:** the walk round the corner is not in it. How much depends on the arm; not measured. |
| **Packing at the side or in a corner** | The tool always puts packing in the middle of the front wall. | **Low:** each round gains the walk from the middle of the front to your table and back. Arithmetic: with 8 aisles (about 20 m across), a table in the corner adds about 20 m, 17 s, to every round. It cannot be set. |
| **Shelves along the walls only** | Count every walkway as an aisle (even with one shelf side) and halve `per-shelf`, so that the places are as many as yours. Do **not** pair two walls into one aisle. | About right. Paired, the count walks 28 % less on `single_lines` (8 one-sided walkways of 7.2 m against 4 two-sided aisles) than counting each walkway. |
| **Pallets on the floor** | `shelves=1 per-shelf=1` (one pallet to a 1.2 m bay), `width=2.4`, and `--unitSec 4.3` for whole cases. | **Low:** no forklift or pallet jack, no waiting for a pallet to be brought down; aisles wider than 2.4 m cannot be given. |
| **Two storeys** | Cannot be done. `shelves` are shelves above each other, not a second floor with stairs. | If you count only the floor where most picks happen, **low** by the trips to the other floor. |

<!-- limits: "wider than 2.4 m", "4 aisles", "12 m" in this section and section 2 depend on LIMITS -->

## 4. What the answer does not know about your room

- **People pass each other everywhere, at no cost.** Two people with carts in a 1.2 m aisle do not wait for each other. `rooms --pass no` shows what it would mean (the busiest aisle's time), `people` does not.
- **A cart in a narrow aisle** is as easy to steer as a tote: for carts the answer is the best case.
- **Sorting.** Several orders on one cart need a place for each; the time to choose it is not in it.
- **Stock.** Every product is on its shelf in the quantity ordered from the start; nobody refills, receives or counts.
- **Walls, doors, steps, your building's shape** (except that the shelves must fit it, if you give `building=`).
- **Your own people.** A pace of 15 s at a shelf from a real shoe warehouse, with some people slower and some faster; not yours. Read the differences between crews as firmer than the clock times.

The sentences above are in every answer's *Assumed* list, in the same words.

## More

- [How fast do people pick](data/pick-rates.md): where "70 lines an hour" comes from, what real shops and studies report.
- [What the form must ask](design/what-to-ask.md): why people carry and pace, not the room, move the answer.
- [The commands](../lab/README.md) · [rooms and their limits](design/two-rooms.md)
