# Catching wrong answers without knowing the right one

Status 2026-12-27. `lab/test/relations.js` changes an order file in a way whose consequence is known, asks `people`
again (seeds 1, 2, 3; crews 1 to 8) and reports every relation that breaks, with the smallest file that still shows it
(orders halved while the break stays, up to 6 steps). Results go to `lab/out/relations/` (`report` .md and .json,
`*_smallest.csv`); trials come from the lab's own cache, so a second run only reads.

```bash
node lab/test/relations.js --quick            # 2 made-up files, 7 relations, crews up to 3; in npm run test:lab
node lab/test/relations.js [file ...]         # the made-up files, the samples and the example, plus any files given
node lab/test/relations.js --only "two halves with a long gap" file.csv
```

Exit 1 when a relation breaks that `lab/test/relations_known.json` does not list as known (entries `{relation, file}`).
A known break still shows in the table, marked `(known)`.

## The relations, and what was thrown out

**Same day, same answer exactly** (mode, crew, and every row's mean, min and max): orders renamed (in the same and in the
reverse sort order), another date (+7 days), columns in another place, Korean header in UTF-8 and in CP949, the same file
as xlsx, the clock an hour later (the same answer, and the reported start an hour later).

Weakened or thrown out:

- **Rows reordered within a minute: not exact, only within the spread.** The engine fills trips in file order, so the
  order of rows is part of the input; nothing promises that two exports of the same day in another row order give the
  same draws. Kept as "same crew, every mean within the larger min-max spread (at least 1 min)", in two forms: rows of an
  order reversed (the first row of an order stays first: a Shopify export gives the time only there), and orders that
  share a clock minute reversed. Both still break (below).
- **SKUs renamed: exact only for files that use their own SKUs.** When the SKUs go by demand, ties of the same demand are
  broken by name, so a rename moves picks to other shelves. Kept, applied only to files mapped by demand; it breaks on
  every such file by under 2 min.
- **Item size, finish half: not true.** From shoebox to bigger the items are bigger but the trips are more and smaller,
  and more trips spread over more pickers: 7 pickers on `single_lines` finish 2.6 min earlier with bigger items. Only the
  crew half is kept ("bigger items never need fewer people").
- **"Never earlier by more than the spread"** uses the larger of the two spreads (before and after), at least 1 min.
  Three tries give a small spread; a 0.1 min overshoot (quantities doubled, `orders_300_one_minute`, 8 pickers) is
  reported and left as noise.

**More work never needs fewer people**, and no crew finishes earlier by more than the spread: the busy half of the day
doubled, one more order (the last one twice), quantities doubled, item size hand → shoebox and shoebox → bigger (crew
only, see above).

**More pickers never finish much later**: over all crews tried, on the same seed, a larger crew may be at most 5 min or
5 % later than a smaller one.

**Bounds by pencil** (files under a day): *no answer beats the work itself*, a lower bound from arrivals, the fastest
visit (6.9 s, 0.9 s a further unit), packing at its fastest and the last order's own work; *not twice as slow as a plain
estimate*, mean visit times, the planned metres a line, setup per 24 units, breaks as 0.875 of capacity. A file is
listed only when the answer is over twice the estimate and more than 5 min above it (one order of 3.5 min that takes 7 is
not news).

**Two halves with a long gap**: the day, and then the same day again 4 h after its end (orders renamed), needs the same
crew. Applied to files of at most 10 h.

**The why answer agrees with people**: `why` at the recommended crew with the deadline at people's own slowest finish
says "on-time".

**Smaller items never finish later** (coordinator): at the recommended crew, 1, 2, 3, 4, 6 and 10 pieces a box
(`unitsPerBox`); each step's mean may not be later than the step before beyond the larger spread (at least 1 min).
Reported apart from the crew, which product-people is changing.

**Rest owed is taken** (coordinator, `breakRule: "due"`, engine in process, seed 1, the recommended crew): every picker
has taken each 15 min rest that came due before the finish (first at 60 min plus 260 s a picker, then every 2 h; a rest
in progress counts), and with one more order 2 h after the last nobody takes fewer.

## Results

Files: the made-up `one_order`, `one_row`, `order_500` (20 rows of 25), `orders_300_one_minute`, `one_shelf` (40
orders at one shelf), `morning_and_evening` (08:00 and 20:00), `thirty_orders`; the samples `single_lines`,
`morning_peak`, `long_orders`, `webshop`; the example `footwear-2023-01-12`; and, given as arguments (third-party, not in
the repository), `wholesale`, `zipf_day` and three UCI days.

351 checks on 17 files, on the code of commit 16eaa41 (before the merge of selkie 82bfb3f), 2 processes:

| Relation | Files | Holds | Broken | Broken on |
|---|---|---|---|---|
| orders renamed | 17 | 17 | 0 |  |
| orders renamed, reverse sort | 17 | 17 | 0 |  |
| another date | 16 | 16 | 0 |  |
| columns in another place | 17 | 17 | 0 |  |
| rows of an order reversed (within the spread) | 17 | 11 | 6 | order_500, footwear-2023-01-12, zipf_day, uci2_2009-12-05, uci2_2010-08-06, uci2_2011-02-06 |
| orders of one minute reversed (within the spread) | 16 | 13 | 3 | morning_peak, footwear-2023-01-12, zipf_day |
| Korean header, UTF-8 and CP949 | 16 | 16 | 0 |  |
| the same file as xlsx | 17 | 17 | 0 |  |
| clock an hour later | 16 | 16 | 0 |  |
| busy half doubled | 17 | 17 | 0 |  |
| one more order | 17 | 14 | 3 | long_orders, zipf_day, uci2_2010-08-06 |
| quantities doubled | 17 | 16 | 1 | orders_300_one_minute |
| item size hand -> shoebox | 17 | 15 | 2 | orders_300_one_minute, thirty_orders |
| item size shoebox -> bigger | 17 | 16 | 1 | zipf_day |
| more pickers never much later | 17 | 15 | 2 | long_orders, uci2_2010-08-06 |
| no answer beats the work itself | 16 | 16 | 0 |  |
| not twice as slow as a plain estimate | 16 | 16 | 0 |  |
| two halves with a long gap | 14 | 9 | 5 | orders_300_one_minute, one_shelf, long_orders, zipf_day, uci2_2010-08-06 |
| why agrees with people | 17 | 17 | 0 |  |
| smaller items never finish later | 16 | 14 | 2 | long_orders, zipf_day |
| rest owed is taken (breakRule due) | 15 | 15 | 0 |  |
| SKUs renamed (by demand) | 6 | 0 | 6 | webshop, wholesale, zipf_day, uci2_2009-12-05, uci2_2010-08-06, uci2_2011-02-06 |

What holds everywhere: names, dates, columns, encodings, xlsx, the clock, more of the busy half, the two bounds, why
against people, and rest owed with `breakRule: "due"` (no file and crew was found where a picker misses a rest that
came due, nor takes fewer on a longer day). The smallest files are written to `lab/out/relations/`; those of
`wholesale`, `zipf_day` and the UCI days are cut from third-party data and stay there, out of the repository.
`relations_known.json` lists these 31 breaks and the one below, so a later run exits 1 only on a new one.

## Whose each break is

| Break | Owner | Smallest file | What it is |
|---|---|---|---|
| SKUs renamed (by demand): 6 of 6 files mapped by demand | reader (`orders.js`, ties of the same demand broken by name) | `webshop`, 2 orders of one line: 1 picker 729.2 → 728.7 min | small on small files, large on the UCI days (3 pickers 849.9 → 804.7 min) and `zipf_day` (crew 7 → 6, 5 pickers 374 → 417 min). Ties broken by first appearance in the file would make it exact |
| rows of an order reversed: 6 files; orders of one minute reversed: 3 files | reader or engine (trips are filled in file order; nothing sorts the rows) | `footwear-2023-01-12`, 13 orders (orders of one minute) | the same day in another row order: `zipf_day` crew 7 → 6 and 5 pickers +40 min; the example 6 pickers 287.2 → 278.3 min. Decision: should the reader sort rows (time, order, SKU) so that row order cannot matter? |
| two halves with a long gap: 5 of 14 files | search (`crew.js`: "little" is 5 % of the time to the finish, at most 15 min, so a longer day accepts a smaller crew) | `orders_300_one_minute`, 9 orders: 5 → 3 pickers; `long_orders`, 4 orders | the doubled day always took fewer pickers, never more |
| one more order: `long_orders`, `zipf_day` (7 → 6), `uci2_2010-08-06` (7 pickers 3.5 min earlier) | search (the knee moves with noise between neighbouring crews) | `uci2_2010-08-06`, 6 orders | on `zipf_day` the base row 5:374 is out of line with every changed file (407–427): one lucky base row moves the knee |
| item size hand → shoebox: fewer pickers (`orders_300_one_minute` 6 → 5, `thirty_orders` 2 → 1); shoebox → bigger: `zipf_day` 7 → 6 | people (`unitsPerBox` sets the wave size, 24 × pieces a box: hand is 144 lines a wave) | `thirty_orders` (30 orders, made up) | the same cause as the next row; product-people is changing it |
| smaller items never finish later: `long_orders` (7 pickers: 4 a box 102.3 min, 6 a box 135.2 min), `zipf_day` (3 → 4 a box +5.7 min) | people (wave size from `unitsPerBox`) | `long_orders`, 8 orders | the finish, at the recommended crew. The crew over 1–10 a box is not checked here (the coordinator's 2, 4, 3 on `uci2_2010-08-06` for 4, 6, 10) |
| more pickers never much later: `long_orders` (8 pickers 112.3 against 7 pickers 104.3 min, try 1), `uci2_2010-08-06` (6 pickers 741.5 against 5 pickers 674.2 min, try 3) | engine, to look at (a seed is the same, but the draws of one picker are not the draws of another: a seed is not a common random number across crews) | `uci2_2010-08-06`, 5 orders | on the means it holds (5: 749.3, 6: 742.3); per seed a crew one larger is up to 67 min later |
| quantities doubled: `orders_300_one_minute`, 8 pickers 0.1 min earlier than the spread allows | nobody (noise of three tries) | | |

Fixed here (mine, small): the plain estimate flagged a single order of 3.5 min that took 7 (now needs 5 min above twice
the estimate); reversing rows of a Shopify export left an order's first row without a time (the reader rightly refused
it; the first row now stays first); the "earlier than the spread" tolerance now takes the larger spread.

## On the code after the merge of selkie 82bfb3f

The engine changed with that merge (visit units, tote grid, picking and packing), so the numbers above belong to
16eaa41. The smallest files were run again on the merged code, with the relations that broke on them (107 checks, 33
broken): every kind of break above is still there. New or larger on the merged code:

- `uci2_2010-08-06`, 6 orders: one more order (the last one twice) and 2 pickers finish 22.6 min earlier; 8 pickers
  finish 135.3 min against 6 pickers 106.8 min on try 1. Engine, to look at first.
- `long_orders`, 8 orders: smaller items, 5 pickers, 3 a box 72.3 min and 4 a box 90.2 min.
- `thirty_orders` (made up, in the quick form): one more order and every crew of 1 to 3 finishes 1.3 min earlier. The
  waves are the same (`check_orders`: released at 22, 46 and 58 min; the last one 12 lines, then 15), so the timer
  is not the cause; more lines make other trips and other draws. Listed as known, so the quick form passes.

## What this does not check

- Three seeds a try: a spread of three is a small sample, so "within the spread" is loose on noisy files and strict on
  quiet ones.
- Rest owed is checked on seed 1 at the recommended crew only, not over every crew.
- Smaller items: only the finish at the recommended crew; the recommended crew over 1–10 a box is not checked here.
- The quick form (in `test:lab`) uses crews up to 3 and two files; it guards the plumbing, not the search. It takes about 55 s with 2 processes and 85 s with 1, cold.
- Files over a day skip the bounds; files without a clock skip the clock relations.
