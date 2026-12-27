# Two rooms: what if I move my shelves? (design, 2026-12-27, nothing built yet)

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
6. **How people pass each other** follows the comparison of four rules that is running now ([`layout-study.md`](layout-study.md)). If people may pass freely, aisle width changes how far they
   walk and nothing else, and the form says so next to the width.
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

## Interfaces

- `people` takes `room` (`lab/lib/layout.js` block keys, plus products on a shelf and the rule for places) and hands it on through `question.js base()`.
- `lab/lib/roomCount.js`: fit, floor, spare places, walking distance; pure, fast enough to follow the form as it is typed.
- `lab/tools/rooms.js`: the inputs of `people` plus `now`, `changed` and optionally `locations`; returns the counts, the two people answers, the paired difference with its verdict, `assumed`, `notCounted`. `node lab/cli.js rooms orders.csv --now '{"aisles":6}' --changed '{"aisles":7}'`.
- The page asks the same functions in the same workers; nothing leaves the computer.

## Order of work

| Step | What | Waits for |
|---|---|---|
| 1 | Which rule for passing; no run may stall | running |
| 2 | The room is filled with the file's own products; `roomCount.js` with the formula check | 1 for the engine's side; the count can start now |
| 3 | `people` takes a room | 2, and the change to `people` that is under way |
| 4 | A location file puts each product where it stands today **(R: moved before the page)**; its exam exists (branch `product-catalogue`) | the order reader's work under way |
| 5 | `rooms`, the verdicts, the checks above | 3 |
| 6 | The form, the drawings and the answer on the page | 5, and the page's own work under way |

## What I am least sure of

- The tote of 4 shoe boxes decides how often people walk back to packing, and so how much a room can matter at all. It is a guess.
- Whether owners change shelves at all: 7 of 48 posts by small owners ask for a plan or a numbering of the room ([locations](../data/locations.md)); none asks for this comparison in these words.
- Products are one per place. A shop that keeps one product in several places, or several products in one box, walks differently.
- An owner with only an order file may know neither how many products they keep nor how many stand on a shelf, above all with mixed sizes.
