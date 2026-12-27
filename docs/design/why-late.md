# Why are we late? How the answer is made, and what it says on the sample files

The "why are we late" answer of [`product.md`](../product.md): `node lab/cli.js why orders.csv --pickers 4 --deadline 16:00`.
Code: `lab/lib/orderClock.js` (each order's stages, an observer of the lab's run), `lab/lib/why.js` (late, causes,
decision; pure), `lab/lib/whyWords.js` (every sentence), `lab/tools/why.js` (the thin tool). Use: [`lab/README.md`](../../lab/README.md).

## How it decides

1. **Every second of every order has one stage.** After each tick the observer puts each open order in exactly one
   stage, from what the engine shows at that moment (rules in the head of `orderClock.js`). The file's own order time to
   its wave going out is "waiting for the trip to be filled"; from then on: waiting for a free picker, walking, its own
   picking (with trip start and unloading), other orders' stops on the same trip, standing while others are in the way
   (the run log's waits), waiting at the packing bench (a picker in the queue for a table, or pairs waiting for a
   packer), being packed, waiting for the WMS to take the confirmations, held as an exception, and a named rest. The
   stages add up to "packed minus the order's time" exactly, checked for every order of 15 runs in the lab tests.
2. **Late** is packed after the deadline. Without one, the slowest tenth of the base try, and that same threshold is used
   for the changed runs. Orders that arrive after the deadline, and orders the engine never packs (held as an
   exception), are counted apart.
3. **The largest stage is a suspect.** Its change runs on the same seeds: one more picker, one more packer, trips half
   as large, or for aisle waits the routes that keep out of aisles others will be in (`M2f-L1`, compared with
   `frozen-shortest`, because that rule also fixes each route at the start). Late orders are counted per seed and paired by
   order: put on time, and made late instead. It helps when the net gain is at least a quarter of the late orders. If it does
   not help, the next suspect is tried. Two causes at most, counting one that cannot be tried: at 8 pickers or packers,
   or for the order's own picking, the answer says why. After that, the next suspect is only named.
4. **A place and a moment.** The worst stretch of the cause at a place: an aisle that is in the record's list of this
   floor's aisles, a corridor, or the bench; any other place is "open floor", never a made-up aisle. It gives clock time,
   late orders touched, try and tick.
5. **At least three tries.** A try with nothing late has no say. The answer gives the number of tries the largest share
   agrees on, and says "no single cause" when fewer than half do.

6. **The moment to look at** (2026-12-27, `peakOf` in `why.js`, from the segments the order clock already traced: no new trial).
   The stretch of step 4 is long (the example's is 07:38 to 14:54, the whole day) and its beginning shows nothing: on the 3D view
   the first minute of "waiting for a free picker" is an empty hall. So the answer also names one minute inside the stretch: the
   middle of the first time the number of the stretch's late orders waiting at its place is largest (`decision.stretch.peak`:
   `{ sec, tick, count }`; the page's `moment.peak`). For a stretch at an aisle or the bench that is the minute at which most
   wait *there*; for "waiting for a free picker" it is the minute most late orders wait for one. The example: 11:50, tick
   60,783, when all 85 late orders are waiting (the simulation holds 89 orders waiting at that tick, the late ones among them).
   A stretch at a place the floor has no view for (a corridor, open floor) has a peak but no 3D view: the button is not
   offered. Mutating the clock (`mutate_why.js`) cannot move it unseen: `test_watch_day.js` plays the example's try to that tick
   and counts what waits in the simulation.

## The 3D view of the answer: "Show me in 3D"

"The 3D view opens at that moment" (`product.md`). The button is under the stretch of the answer to "And if you stay at 2 pickers?"
(`src/ask/view.js`, `why3d`), and for the example it leaves `src/ask/days/why.json` (`node src/ask/make/whyday.js`; `--check`) under
the key of the day hand-over (`docs/design/see-your-day.md`) and opens `3d/?lang=…`. The payload is the same day payload plus
`moment: { tick, kind: "start" | "packing" | "aisle", place, deadline }`; without a moment it opens as before.

- **Which try.** The answer's own: the seed of the stretch (`decision.stretch.seed`) with the crew of the question, the base try the
  answer counted its late orders on. `whyday.js` runs that try again and refuses when it has other late orders than the answer
  says (`decision.tries`), so a stale answer is found, not shown. The 3D page plays it to its last tick and says whether it ended where
  the answer's try ended (the same end check as the day).
- **What the page does.** It plays the day to the moment's tick with nothing drawn, in pieces of 25 ms between frames, and the card says how far it is
  ("Getting to 11:50: 43 %"); the camera is already where it happens: the whole floor for "waiting for a picker" (to see that all are out),
  the benches (the welcome's view) for the bench, the aisle's end looking along it for an aisle. Then it stands there and plays on at **5 times life**
  (the speed of a day from its first minute is 20). Reset and Replay come back to the moment. The card says, in one sentence, what one sees and when, with the numbers
  counted in the simulation at that tick (`OwnDay.momentNow`), not taken from the answer: "11:50: 89 orders wait for a free picker. All 2 pickers are out on trips."
  The stages are those of the order clock: orders in a wave not out yet or a batch not taken (start); picked orders not yet at a bench, and the benches that are packing
  (packing); pickers the run log has waiting in that aisle (aisle). "Back to the answer" stays on the card.
- **How long it takes to get there** (Node, `scripts/test_watch_day.js` prints it): the example's moment, tick 60,783 of 105,800, 0.9 s; the browser's time
  from the click to the card is printed by `yourday.js`. The largest day the page takes (2 million characters, a week of sim time at most) would take
  tens of seconds: so the progress is not optional.
- **One picture per cause**, from files the lab can make in seconds (`scripts/e2e/why_days.js`, from `lab/test/why_cases.js`): the example (pickers: start), one packer for
  eight pickers (the benches), every order needing four products of one shelf (an aisle). `yourday.js` makes them with the code it tests, opens each in both languages
  and checks the sentence, the count against the simulation, the speed, Reset, the end. The pictures are in the artifact `yourday` (`why-*-en-1440.png`).
- **Not offered.** A visitor's own file has no why answer on the page (the follow-up is the example's); when it has, `watchDay.js` `whyDayFrom` makes its payload the same
  way. A visitor's own room gets no button until the room page is merged (`floorOf`).

Hand-made cases with a known cause are lab tests (`lab/test/why_cases.js`):
- one packer for eight pickers gives packing;
- one picker for a morning gives pickers;
- a deadline before the last arrivals gives "nothing can put them on time";
- every order needing four products from one shelf gives that shelf's aisle as the worst stretch;
- a late deadline gives nothing late.

A clock with two stages swapped (picker and bench) fails them (`lab/test/mutate_why.js`). The tool test checks that
one more packer is run on the same seeds and puts the bench case's late orders on time.

## The sample files, as printed

Crew from the people tool's answer, 4 packers, seeds 1 to 3, a deadline a little before that crew's finish. Only the
answer and the causes are shown; each also prints the table of stages and the assumptions. Exit code 0 for each. The
last one is not a sample: it is the only run that reaches the aisle change on the engine. **Printed before 2026-12-27**:
a row was still one pair per unit, and stock "enough" still had record errors, so the "never packed" sentences below
are gone now; answers with both changes, before and after: `docs/design/unpacked-orders.md`.

**morning_peak.csv, 3 pickers, deadline 11:00**
> Waiting for a free picker. With one more picker (4), 95 of 141 late orders are on time (3 tries with the same luck); 46 still late. 141 of 780 orders over 3 tries are packed after 11:00.
>
> The change helps on 3 of 3 tries with late orders. Longest stretch without a free picker for the late orders: 08:21 to 12:03, 81 orders waiting, try 2, tick 18960.

**morning_peak.csv, 4 pickers, deadline 11:10**
> Waiting for a free picker. With one more picker (5), 34 of 34 late orders are on time (3 tries with the same luck). 34 of 780 orders over 3 tries are packed after 11:10.
>
> Orders are late on only 1 of 3 tries; on the others everything is in time. The change helps on 1 of 1 try with late orders. Longest stretch without a free picker for the late orders: 09:37 to 11:13, 34 orders waiting, try 2, tick 37200.

**long_orders.csv, 6 pickers, deadline 10:25**
> Waiting for a free picker. With one more picker (7), 2 of 5 late orders are on time (3 tries with the same luck); 3 still late. 5 of 48 orders over 3 tries are packed after 10:25.
>
> The change helps on 2 of 3 tries with late orders. Longest stretch without a free picker for the late orders: 08:51 to 10:10, 3 orders waiting, try 2, tick 11040.

**single_lines.csv (no times), 5 pickers, deadline 120 min**
> Waiting for a free picker. With one more picker (6), 25 of 45 late orders are on time (3 tries with the same luck); 20 still late; 10 others late instead. 45 of 1200 orders over 3 tries are packed after 2 h 00 min. Some orders are never packed (3 to 4 per try): the engine holds them as an exception ("pack queue: no recorded pick"). No change of crew or trips helps; they are left out below.
>
> Orders are late on only 1 of 3 tries; on the others everything is in time. The change helps on 1 of 1 try with late orders. Longest stretch without a free picker for the late orders: 0 min to 1 h 57 min, 45 orders waiting, try 2, tick 0.

**single_lines.csv, 6 pickers, deadline 120 min**
> Waiting at packing. With one more packer (5), 24 of 24 late orders are on time (3 tries with the same luck); 2 others late instead. 24 of 1200 orders over 3 tries are packed after 2 h 00 min. Some orders are never packed (2 to 4 per try): the engine holds them as an exception ("pack queue: no recorded pick"). No change of crew or trips helps; they are left out below.
>
> Orders are late on only 2 of 3 tries; on the others everything is in time. The change helps on 2 of 2 tries with late orders. With one more picker (7) only 2 of 24 late orders are on time and 15 others become late, so that is not it. Worst stretch: the packing bench, 1 h 51 min to 2 h 05 min (14 min of waiting), 19 orders late, try 2, tick 26704.

**webshop.csv (busiest day), 1 picker, deadline 12:50**
> The late orders spend most of their time on: waiting for the trip to be filled. No change that was tried puts enough of them on time. 18 of 270 orders over 3 tries are packed after 12:50. Some orders are never packed (0 to 1 per try): the engine holds them as an exception ("pack queue: no recorded pick"). No change of crew or trips helps; they are left out below.
>
> Waiting for the trip to be filled is the largest share of the late orders' time on 3 of 3 tries with late orders. With trips half as large (up to 12 pairs or 15 min of orders) only 6 of 18 late orders are on time and 3 others become late, so that is not it. The order's own picking: there is nothing to try for it here. The next largest share, not tried: waiting at packing.

**the one-shelf test case (lab/test/why_cases.js), 8 pickers, trips of one order, no deadline**
> The late orders spend most of their time on: waiting for a free picker. No change that was tried puts enough of them on time. You gave no deadline, so "late" here means the slowest tenth of the orders: 11 min or more from arrival to packed.
>
> Waiting for a free picker is the largest share of the late orders' time on 2 of 3 tries with late orders. Waiting for a free picker: 8 pickers is the most this model has, so one more cannot be tried. With routes that keep out of aisles where others will be only 0 of 15 late orders are on time, so that is not it. The routes are compared with the same fixed routes without that rule, since the rule also fixes each route at the start. The next largest share, not tried: the order's own picking. Worst stretch: the aisle at racks A (L:16), 09:05 to 09:19 (14 min of waiting), 5 orders late, try 1, tick 15629. Aisle waiting is a worst case: aisles here are 1.47 m and nobody can pass. Against a real pick log, meeting others cost much less than in this model (docs/data/model-check.md).

## Where it and the people tool disagree, and who is right

- **single_lines at 5 and 6 pickers: they agree.** People says that beyond 5 pickers packing absorbs the gain. Why, at 6
  pickers, finds one more picker useless (2 of 24, and 15 made late) and one more packer putting 24 of 24 on time.
- **long_orders at 6: they agree.** People says the seventh picker brings the finish 14 min earlier; why says one more
  picker puts 2 of 5 late orders on time.
- **webshop at 1: they agree in substance.** People says the orders' own arrival sets the finish. Why finds the late
  orders waiting for their trip to be filled (the 30-minute wave window), and trips half as large do not fix enough of them.
  That waiting is part of "the orders themselves" as the model groups them into trips.
- **morning_peak at 4 pickers: they disagree, and the why answer is right on try 2.**
  - People says: "The finish is set by the orders themselves … Even 8 pickers finish no earlier".
  - The saved trials say otherwise for try 2: 4 pickers finish at 11:39 (minute 277.5) and 5 pickers at 11:09 (247.3).
    On tries 1 and 3 a fifth picker saves under a minute (245.3 against 244.5, 245.8 against 245.7).
  - Cause, in `lab/lib/crew.js` `limitOf`: the "arrivals" test compares the 3-try mean of the chosen crew (11:18) with
    the 8-picker crew, which was only tried on seed 1 ("finding the way", 11:07). The 11 min difference is under the
    13 min "little", so the bad try vanishes in the mean.
  - Fix, in the people answer's files: test arrivals try by try against the same seeds, or say "on 2 of 3 tries".

## What the engine does not record (asked for, not changed: `src/core/sim` is untouched)

- **Who blocked whom for an order** is the run log's blocker at the moment. "Waiting in the aisles" is also counted
  when a picker makes room (yields) and when it waits at an aisle mouth for the one-way lock. They are named by reason
  in the run log, not split here.
- **Short reports with the pair picked.** Found and fixed for `stockRule enough`: an unrecorded pick reports the line
  short with the pair in the tote, and packing holds the order for ever. Not phantom stock. The original rules keep
  it; `docs/design/unpacked-orders.md`. The answer now says how many orders of the file were not packed.
- **A packing job's start per order** is read from the stations' `activeJob` each tick; the carton keeps only `packedAt`.
  Enough for the stages; a carton field `startedAt` would make it readable from a saved run alone.
- **The time an order arrives in the engine** is known to the lab (the command that pushes its wave), not to the engine.
  In a browser run without the lab, the order's own time would have to be kept by the page.

## Cost

The clock runs only for own orders released on arrival or at once. On morning_peak, 3 pickers, one 8-hour try: 4.15 s of
processor time without it and 4.3 to 4.6 s with it. The saved record grows from 22 KB to 172 KB (about 0.6 KB per order).

## Weak points

- One trip carries several orders; its walking and other orders' stops count for every order on it. That is right
  for each order's clock, but it is not the picker's time and must not be summed as labour.
- An order on two trips at once counts the trip of the first picker found; an order waits for a picker only when
  none of its lines is on a trip. Both are rare (orders over 27 lines).
- "Helps" is a fixed rule (a quarter of the late orders, net). The counts are always printed beside it.
- The known-cause cases check the suspect, and the bench case also its rescue through the tool. The picker case does not
  run one more picker in the tests (it does on the samples).
- The samples above were made when a row of 12 still counted as 12 picks. Since the merge of 2026-12-27 a row is one visit
  (`lineRule: visit`), as in the people answer; answers on files with quantities have changed.
- The model check applies: aisle waiting is a worst case for 1.47 m aisles where nobody can pass, and the answer says
  so whenever aisles are a cause or the worst stretch.
