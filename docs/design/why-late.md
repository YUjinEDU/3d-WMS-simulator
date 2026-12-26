# Why are we late? How the answer is made, and what it says on the sample files

The third answer of [`product.md`](../product.md): `node lab/cli.js why orders.csv --pickers 4 --deadline 16:00`.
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
   not help, the next suspect is tried; two changes at most. At 8 pickers or packers the change cannot run, and the
   answer says so.
4. **A place and a moment.** The worst stretch of the cause at a place: an aisle that is in the record's list of this
   floor's aisles, a corridor, or the bench; any other place is "open floor", never a made-up aisle. It gives clock time,
   late orders touched, try and tick.
5. **At least three tries.** A try with nothing late has no say. The answer gives the number of tries the largest share
   agrees on, and says "no single cause" when fewer than half do.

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
answer and the causes are shown; each also prints the table of stages and the assumptions. Exit code 0 for each.

**morning_peak.csv, 3 pickers, deadline 11:00**
> Waiting for a free picker. With one more picker (4), 95 of 141 late orders are on time (3 tries with the same luck); 46 still late. 141 of 780 orders over 3 tries are packed after 11:00.
>
> Waiting for a free picker is the largest share of the late orders' time on 3 of 3 tries with late orders. Longest stretch without a free picker for the late orders: 08:21 to 12:03, 81 orders waiting, try 2. The replay opens at tick 18960.

**morning_peak.csv, 4 pickers, deadline 11:10**
> Waiting for a free picker. With one more picker (5), 34 of 34 late orders are on time (3 tries with the same luck). 34 of 780 orders over 3 tries are packed after 11:10.
>
> Orders are late on only 1 of 3 tries; on the others everything is in time. Waiting for a free picker is the largest share of the late orders' time on 1 of 1 try with late orders. Longest stretch without a free picker for the late orders: 09:37 to 11:13, 34 orders waiting, try 2. The replay opens at tick 37200.

**long_orders.csv, 6 pickers, deadline 10:25**
> Waiting for a free picker. With one more picker (7), 2 of 5 late orders are on time (3 tries with the same luck); 3 still late. 5 of 48 orders over 3 tries are packed after 10:25.
>
> Waiting for a free picker is the largest share of the late orders' time on 3 of 3 tries with late orders. Longest stretch without a free picker for the late orders: 08:51 to 10:10, 3 orders waiting, try 2. The replay opens at tick 11040.

**single_lines.csv (no times), 5 pickers, deadline 120 min**
> Waiting for a free picker. With one more picker (6), 25 of 45 late orders are on time (3 tries with the same luck); 30 still late. 45 of 1200 orders over 3 tries are packed after 2 h 00 min. 10 orders are never packed: a line was reported short though its pair was picked, so the order is held as an exception. No change of crew or trips helps; they are left out below.
>
> Orders are late on only 1 of 3 tries; on the others everything is in time. […] Longest stretch without a free picker for the late orders: 0 min to 1 h 57 min, 45 orders waiting, try 2. The replay opens at tick 0.

**single_lines.csv, 6 pickers, deadline 120 min**
> Waiting at packing. With one more packer (5), 24 of 24 late orders are on time (3 tries with the same luck); 2 still late. 24 of 1200 orders over 3 tries are packed after 2 h 00 min. 10 orders are never packed: […]
>
> Orders are late on only 2 of 3 tries; on the others everything is in time. Waiting for a free picker is the largest share of the late orders' time on 2 of 2 tries with late orders. With one more picker (7) only 2 of 24 late orders are on time and 15 others become late, so that is not it. Worst stretch: the packing bench, 1 h 51 min to 2 h 05 min (14 min of waiting), 19 orders late, try 2. The replay opens at tick 26704.

**webshop.csv (busiest day), 1 picker, deadline 12:50**
> The late orders spend most of their time on: waiting for the trip to be filled. No change that was tried puts enough of them on time. 18 of 270 orders over 3 tries are packed after 12:50. 1 order is never packed: […]
>
> Waiting for the trip to be filled is the largest share of the late orders' time on 3 of 3 tries with late orders. With trips half as large (up to 12 pairs or 15 min of orders) only 6 of 18 late orders are on time and 3 others become late, so that is not it. The next largest share is the order's own picking; there is nothing to try for it here. With one more packer (5) only 0 of 18 late orders are on time, so that is not it.

## Where it and the people tool disagree, and who is right

- **single_lines at 5 and 6 pickers: they agree.** People says that beyond 5 pickers packing absorbs the gain. Why, at 6
  pickers, finds one more picker useless (2 of 24, and 15 made late) and one more packer putting 24 of 24 on time.
- **long_orders at 6: they agree.** People says the seventh picker brings the finish 14 min earlier; why says one more
  picker puts 2 of 5 late orders on time.
- **webshop at 1: they agree in substance.** People says the orders' own arrival sets the finish. Why finds the late
  orders waiting for their trip to be filled (the 30-minute wave window), and no change it tried fixes enough of them.
  That waiting is part of "the orders themselves" as the model groups them into trips.
- **morning_peak at 4 pickers: they disagree, and the why answer is right on try 2.**
  - People says: "The finish is set by the orders themselves … Even 8 pickers finish no earlier".
  - The saved trials say otherwise for try 2: 4 pickers finish at 11:39 (minute 277.5) and 5 pickers at 11:09 (247.3).
    On tries 1 and 3 a fifth picker saves under a minute (245.3 against 244.5, 245.8 against 245.7).
  - Cause, in `lab/lib/crew.js` `limitOf`: the "arrivals" test compares the 3-try mean of the chosen crew (11:18) with
    the 8-picker crew, which was only tried on seed 1 ("finding the way", 11:07). The 11 min difference is under the
    13 min "little", so the bad try vanishes in the mean.
  - Fix, for the people worker's files: test arrivals try by try against the same seeds, or say "on 2 of 3 tries".

## What the engine does not record (asked for, not changed: `src/core/sim` is untouched)

- **Who blocked whom for an order** is the run log's blocker at the moment. "Waiting in the aisles" is also counted
  when a picker makes room (yields) and when it waits at an aisle mouth for the one-way lock. They are named by reason
  in the run log, not split here.
- **Short reports with the pair picked.** With `stockRule enough`, about 1 % of orders in single_lines (10 of 1200 over three
  tries) are never packed. Seen in the one-shelf case: the physical count says every line was picked (`kpi.picked` 48 of 48,
  `kpi.short` 0), while the WMS has 2 of the 48 lines as SHORT ("Short at D-13-13 … found 0"). The pair then reaches
  packing with no recorded pick and goes to the exception hold. Where the false short comes from is not established;
  one candidate is the initial phantom stock (`phantomInitialRate` 0.01 is still in the config). The people tool's
  `finished()` counts such an order as resolved, so its "last order packed" leaves them out silently. The engine
  should record why a short was reported, and the people answer should count these orders.
- **A packing job's start per order** is read from the stations' `activeJob` each tick; the carton keeps only `packedAt`.
  Enough for the stages; a carton field `startedAt` would make it readable from a saved run alone.
- **The time an order arrives in the engine** is known to the lab (the command that pushes its wave), not to the engine.
  In a browser run without the lab, the order's own time would have to be kept by the page.

## Weak points

- One trip carries several orders; its walking and other orders' stops count for every order on it. That is right
  for each order's clock, but it is not the picker's time and must not be summed as labour.
- An order on two trips at once counts the trip of the first picker found; an order waits for a picker only when
  none of its lines is on a trip. Both are rare (orders over 27 lines).
- "Helps" is a fixed rule (a quarter of the late orders, net). The counts are always printed beside it.
- The model check applies: aisle waiting is a worst case for 1.47 m aisles where nobody can pass, and the answer says
  so whenever aisles are a cause or the worst stretch.
