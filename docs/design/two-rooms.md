# Two rooms: what if I move my shelves? (design, 2026-12-27, nothing built yet)

The third answer of [`product.md`](../product.md), chosen by the owner on 2026-12-27. A visitor drops the order file, describes the room as it is, changes
something, and sees both rooms side by side on their own orders. An outside review reads this page before anything is built.

## What the visitor sees

1. **The file**, as today.
2. **"Your room"**: how many aisles, how long, how wide, how many shelves one above the other, how many different products on one shelf of 1.2 m. The
   drawing follows every number. Beside it: "2,304 places. Your file has 2,654 products."
3. **"What would you change?"**: the same form again, filled with the same numbers. One change is enough. Three buttons fill it in: *one aisle more, each shorter*;
   *wider aisles*; *best sellers next to packing*. Both drawings have one scale, with width and depth in metres, so that the visitor sees whether the changed room fits the building.
4. **The answer**, for example:

   > With your orders of 6 August, 3 people finish at 12:20 in your room and at 12:06 in the changed room: 10 to 19 minutes earlier in all 5 runs.
   > To finish by 13:00 you need 3 people in both.
   > They walk 11.8 km instead of 14.2 km.
   > The changed room is 1.9 m deeper. Moving the shelves is not counted.

   When the runs disagree about the sign, the first line reads "The change makes no difference that these runs can show (3 minutes earlier to 4 later)".
   (The numbers above are made up to show the words.)

## Decisions

1. **One day's products do not fill a shop.** The answer needs every product the shop holds, because the ones not ordered today stand in between. In a public shop
   (UCI Online Retail II, 604 days) a day sells 855 different products (median, at most 1,769), 30 days 2,654, 90 days 3,205, the whole file 4,985. So a room is filled from the whole file.
   A file of one day cannot say it: the form then asks "How many different products do you keep?", and without an answer it uses the day's own number and says that walking is
   then too short.
2. **The same products stand in both rooms, by the same rule.** Which rule is the largest guess after the item size, so it is asked: "Do your best sellers stand next to packing?" *Yes*: by the
   sales of the other days of the file, never of the day answered (that would be hindsight). *No order*: scattered by the seed. *I don't know* (the default): both are run, and the
   answer gives both when they disagree. *Best sellers next to packing* as a change compares *no order* with *yes* in the same room.
3. **A room that cannot hold the products is refused** with the number that is missing and what would give it ("two shelves more in each bay, or one aisle more").
4. **Same orders, same seeds, the same people.** Each run of one room is paired with the run of the other room with the same seed; pick times are drawn by picker and task, so
   luck is shared where the plans agree. The difference is given as its smallest and largest value over the pairs, not as an average with decimals.
5. **Both crews are searched.** The comparison is made at the crew the present room needs; the crew each room needs for the deadline is said as well. That is the sentence worth money.
6. **How people pass each other** follows the comparison of four rules that is running now ([`layout-study.md`](layout-study.md) section 8, then 9). If people may pass freely, aisle width changes how far they
   walk and nothing else, and the form says so next to the width.
7. **People carry a tote** of about 4 shoe boxes in the visitor's room. The trolley of the footwear building holds 27, so a visitor's own room is not comparable with the answer for the built-in building, and
   the page never puts the two side by side. A shop that picks with a cart is told that this is not built.
8. **What cannot be said is refused in the form**, not approximated: a cross aisle in the middle, two blocks, L-shaped rooms, packing elsewhere than at the front in the middle, more than 12 aisles or
   8 people, pallets and trucks.

## How we would know that it is wrong

- Two equal rooms give a difference of exactly 0, for every seed.
- One person, one order: the distance equals a sum worked out by hand on the drawing, in both rooms.
- A second calculator of its own, written without the engine: walking distance only, the way a spreadsheet would do it. For one person the two must agree. For several people their gap is what the simulation adds. **If the gap never
  changes a sentence, the page has to say that a distance count would have told the same.**
- Relations that must hold, within the runs' own spread: the same room with longer aisles never means less walking; more room between racks never means less walking; best sellers next to packing never means
  more walking on days that sell like the days before; the order of rows in the file and the names of products change nothing.
- The room mirrored front to back in the plan gives the same answer. Today I/O stands on the south one of two middle rows when the number of aisles is even: this has to go or be shown not to matter.

## Interfaces

- `people` takes `room` (`lab/lib/layout.js` block keys, plus products on a shelf and the rule for places) and hands it on through `question.js base()`.
- `lab/tools/rooms.js`: the inputs of `people` plus `now` and `changed`; returns the two people answers, the paired difference, `assumed`, `notCounted`. `node lab/cli.js rooms orders.csv --now '{"aisles":6}' --changed '{"aisles":7}'`.
- The page asks the same function in the same workers; nothing leaves the computer.

## Order of work

| Step | What | Waits for |
|---|---|---|
| 1 | Which rule for passing; no run may stall | running |
| 2 | The room is filled with the file's own products; refused when they do not fit | 1 |
| 3 | `people` takes a room | 2, and the change to `people` that is under way |
| 4 | `rooms`, the distance calculator, the checks above | 3 |
| 5 | The form, the drawings and the answer on the page | 4, and the page's own work under way |
| 6 | A location file puts each product where it stands today | after version 1; its exam exists (branch `product-catalogue`) |

## What I am least sure of

- The tote of 4 shoe boxes decides how often people walk back to packing, and so how much a room can matter at all. It is a guess.
- Whether owners change shelves at all: 7 of 48 posts by small owners ask for a plan or a numbering of the room ([locations](../data/locations.md)); none asks for this comparison in these words.
- Products are one per place. A shop that keeps one product in several places, or several products in one box, walks differently.
