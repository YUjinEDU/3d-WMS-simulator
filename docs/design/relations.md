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
A known break still shows in the table, marked `(known)`. In `--quick` only the exact relations, the lower bound and
why set the exit code.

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
  every such file (by under 2 min on small ones, up to 45 min on a UCI day before the merge).
- **Item size, finish half: not true.** Bigger items make more and smaller trips, and more trips spread over more
  pickers: 7 pickers on `single_lines` finished 2.6 min earlier with bigger items. Only the crew half is kept ("bigger
  items never need fewer people"), as `perShoeBox` 6 → 1 and 1 → 0.5 (the people answer's own question since the merge).
- **"Never earlier by more than the spread"** uses the larger of the two spreads (before and after), at least 1 min.
  Three tries give a small spread; a 0.1 min overshoot (quantities doubled, `orders_300_one_minute`, 8 pickers) is
  reported and left as noise.

**More work never needs fewer people**, and no crew finishes earlier by more than the spread: the busy half of the day
doubled, one more order (the last one twice), quantities doubled, item size 6 → 1 and 1 → 0.5 a shoe box (crew only, see
above).

**More pickers never finish much later**: over all crews tried, on the same seed, a larger crew may be at most 5 min or
5 % later than a smaller one.

**Bounds by pencil** (files of one day under 24 h; a file of several days is answered for one of them): *no answer beats the work itself*, a lower bound from arrivals, the fastest
visit (6.9 s, 0.9 s a further unit), packing at its fastest and the last order's own work; *not twice as slow as a plain
estimate*, mean visit times, the planned metres a line, setup per 24 units, breaks as 0.875 of capacity. A file is
listed only when the answer is over twice the estimate and more than 5 min above it (one order of 3.5 min that takes 7 is
not news).

**Two halves with a long gap**: the day, and then the same day again 4 h after its end (orders renamed), needs the same
crew. Applied to files of at most 10 h.

**The why answer agrees with people**: `why` at the recommended crew and its packers (the people answer finds the
fewest packers, `why` takes 4 unless told), with the deadline at people's own slowest finish, says "on-time".

**Smaller items** (coordinator), 1, 2, 3, 4, 6 and 10 pieces a shoe box, each asked of `people` (`perShoeBox`), two
relations reported apart: *never finish later*, at the crew recommended for 1 a box each step's mean may not be later
than the step before beyond the larger spread (at least 1 min); *never need more than one more picker*, the recommended
crew may not grow by more than one from one step to the next.

**Rest owed is taken** (coordinator, `breakRule: "due"`, engine in process, seeds 1 to 3, every crew of 1 to 8 on files of
up to 60 orders and the recommended crew on larger ones): every picker
has taken each 15 min rest that came due before the finish (first at 60 min plus 260 s a picker, then every 2 h; a rest
in progress counts), and with one more order 2 h after the last nobody takes fewer.

## Results on selkie d33c3f99 (merged as of 2026-12-27)

On this code "little" is 15 min whatever the length of the day, a crew can be a close call (the answer says so:
`decision.closeCall`), by-demand ties go by first appearance in the file, and a day whose orders are all there at the
start and that has no deadline is a climb (the answer names crews and asks; no crew is "enough"). A climb's crew and a
knee's are not comparable, so a pair of one of each is counted apart. The clock relation is not comparable where the
answer assumed the working day (a round-the-clock file, start and cutoff 08:00, `docs/design/workday.md`): an hour later
moves orders across the cutoff into another day. The 12 repository files, 2 processes; 256 checks.

| Relation | Files | Holds | Broken | Not comparable | Broken on |
|---|---|---|---|---|---|
| orders renamed | 12 | 12 | 0 | 0 |  |
| orders renamed, reverse sort | 12 | 12 | 0 | 0 |  |
| another date | 11 | 11 | 0 | 0 |  |
| columns in another place | 12 | 12 | 0 | 0 |  |
| rows of an order reversed (within the spread) | 12 | 11 | 1 | 0 | morning_peak |
| orders of one minute reversed (within the spread) | 11 | 9 | 2 | 0 | morning_peak, footwear-2023-01-12 |
| Korean header, UTF-8 and CP949 | 11 | 11 | 0 | 0 |  |
| the same file as xlsx | 12 | 12 | 0 | 0 |  |
| clock an hour later | 11 | 10 | 0 | 1 |  |
| busy half doubled | 12 | 12 | 0 | 0 |  |
| one more order | 12 | 12 | 0 | 0 |  |
| quantities doubled | 12 | 12 | 0 | 0 |  |
| item size 6 -> 1 a shoe box | 12 | 12 | 0 | 0 |  |
| item size 1 -> 0.5 a shoe box | 12 | 12 | 0 | 0 |  |
| more pickers never much later | 12 | 11 | 1 | 0 | long_orders |
| no answer beats the work itself | 11 | 11 | 0 | 0 |  |
| not twice as slow as a plain estimate | 11 | 11 | 0 | 0 |  |
| two halves with a long gap | 10 | 6 | 0 | 4 |  |
| why agrees with people | 12 | 12 | 0 | 0 |  |
| smaller items never finish later | 12 | 11 | 1 | 0 | long_orders |
| smaller items never need more than one more picker | 12 | 12 | 0 | 0 |  |
| rest owed is taken (breakRule due) | 11 | 11 | 0 | 0 |  |
| SKUs renamed (by demand) | 1 | 1 | 0 | 0 |  |

Five breaks, in `relations_known.json`; none changes a crew:

| Break | Owner | Smallest file | What it is |
|---|---|---|---|
| rows of an order reversed, orders of one minute reversed: `morning_peak` (4 pickers either way; 6 pickers 244.7 → 250.5 min with the orders of a minute reversed), the example (3 pickers either way; 6 pickers 273.7 → 266.5) | nobody: the noise of a day (decision 2026-12-27: the reader does not sort rows) | the example, 13 orders | a finish moves beyond the spread of three tries; the crew and the close call stay |
| more pickers never much later: `long_orders`, 8 pickers 118.8 min against 7 pickers 111.8 min (2 packers), try 1 | engine, to look at | (no smaller file keeps it) | |
| smaller items never finish later: `long_orders`, 5 pickers, 6 a box 124.8 min, 10 a box 145.5 min | people, suspected (the wave size follows `perShoeBox`) | `long_orders`, 4 orders | the crew half holds |

Gone since d93a913b: the SKU rename (ties by first appearance), two halves and one more order (15 min little; where the
day is a climb on one side the pair is not comparable), bigger items needing fewer pickers, the made-up files' noise.

## Older: results on d93a913b

The made-up files `one_order`, `one_row`, `order_500` (20 rows of 25), `orders_300_one_minute`, `one_shelf` (40 orders
at one shelf), `morning_and_evening` (08:00 and 20:00), `thirty_orders`; the samples `single_lines`, `morning_peak`,
`long_orders`, `webshop`; the example `footwear-2023-01-12`; and, for the coordinator's two relations, the bounds, the
busy half and why, `uci2_2010-08-06` (third-party, given as an argument). 2 processes, about 1 h 50 min of wall clock
with a cold cache for the 12 files and 1 h for the second pass.

| Relation | Files | Holds | Broken | Broken on |
|---|---|---|---|---|
| orders renamed | 12 | 12 | 0 |  |
| orders renamed, reverse sort | 12 | 12 | 0 |  |
| another date | 11 | 11 | 0 |  |
| columns in another place | 12 | 12 | 0 |  |
| rows of an order reversed (within the spread) | 12 | 9 | 3 | order_500, morning_peak, footwear-2023-01-12 |
| orders of one minute reversed (within the spread) | 11 | 8 | 3 | orders_300_one_minute, morning_peak, footwear-2023-01-12 |
| Korean header, UTF-8 and CP949 | 11 | 11 | 0 |  |
| the same file as xlsx | 12 | 12 | 0 |  |
| clock an hour later | 11 | 11 | 0 |  |
| one more order | 12 | 9 | 3 | thirty_orders, long_orders, footwear-2023-01-12 |
| quantities doubled | 12 | 11 | 1 | footwear-2023-01-12 |
| item size 6 -> 1 a shoe box | 12 | 9 | 3 | thirty_orders, single_lines, morning_peak |
| item size 1 -> 0.5 a shoe box | 12 | 12 | 0 |  |
| more pickers never much later | 12 | 10 | 2 | order_500, long_orders |
| two halves with a long gap | 9 | 5 | 4 | order_500, orders_300_one_minute, one_shelf, long_orders |
| busy half doubled | 13 | 12 | 1 | orders_300_one_minute |
| no answer beats the work itself | 12 | 12 | 0 |  |
| not twice as slow as a plain estimate | 12 | 12 | 0 |  |
| why agrees with people | 13 | 13 | 0 |  |
| smaller items never finish later | 13 | 12 | 1 | long_orders |
| smaller items never need more than one more picker | 13 | 13 | 0 |  |
| rest owed is taken (breakRule due) | 12 | 11 | 1 | uci2_2010-08-06 |
| SKUs renamed (by demand) | 1 | 0 | 1 | webshop |

What holds everywhere: names, dates, columns, encodings, xlsx, the clock, bigger items going to 0.5 a box, the two bounds,
why against people, and smaller items' crew (on `uci2_2010-08-06` too: the 2, 4, 3 for 4, 6, 10 a box that the
coordinator saw before is not there on this code). `relations_known.json` lists these 23 breaks, so a later run exits 1
only on a new one. The smallest files are in `lab/out/relations/`, named by file and relation; each was found by running
its own relation on it with the same seeds. Those of `uci2_2010-08-06` are cut from third-party data and stay there.

## Whose each break was (older, d93a913b)

| Break | Owner | Smallest file | What it is |
|---|---|---|---|
| rest owed (`breakRule: "due"`): `uci2_2010-08-06`, 2 pickers try 2, P1 owed 12 rests by minute 1414 and took 11; 4 pickers try 2, P1 7 rests on the day, 6 on the day with one more order | mine (the rule of last-orders), a decision | `uci2_2010-08-06`, 12 orders (third-party, in `lab/out`) | the next rest is due 2 h after the last one began, not on a roster, so a rest taken late at the end of a long trip moves every later one; on a long overloaded day a picker falls one short of the roster, and a longer day can end with fewer. Roster (60 min, then every 2 h) or interval? |
| SKUs renamed (by demand): `webshop` | reader (`orders.js`: ties of the same demand broken by name) | `webshop`, 4 orders | 1 picker 732.1 → 731.6 min; before the merge on `zipf_day` crew 7 → 6, on a UCI day 3 pickers 849.9 → 804.7 min. Ties broken by first appearance in the file would make it exact |
| rows of an order reversed: `order_500`, `morning_peak`, the example; orders of one minute reversed: `orders_300_one_minute`, `morning_peak`, the example | reader or engine, suspected (trips are filled in file order; nothing sorts the rows) | the example, 13 orders (orders of one minute) | the example: crew 3 → 4 with rows reversed; 6 pickers 279.2 → 266.5 min with the orders of a minute reversed. Decision: should the reader sort rows (time, order, SKU) so that row order cannot matter? |
| two halves with a long gap: `order_500`, `orders_300_one_minute`, `one_shelf`, `long_orders`; busy half doubled: `orders_300_one_minute` (7 → 6) | search, suspected (`crew.js`: "little" is 5 % of the time to the finish, at most 15 min, so a longer day accepts a smaller crew) | `long_orders`, 1 order (that order, then again 4 h later, needs fewer pickers than once; the whole file 7 → 5) | the doubled day always took fewer pickers, never more |
| one more order: `thirty_orders` (every crew 1.3 min earlier), `long_orders` (7 → 5), the example (2 pickers earlier) | search (`long_orders`: the knee moves) and engine, suspected (`thirty_orders`: the waves are the same by `check_orders`, released at 22, 46 and 58 min, the last one 12 lines, then 15; more lines make other trips) | `thirty_orders` (made up, 30 orders) | |
| item size 6 → 1 a shoe box (bigger items, fewer pickers): `thirty_orders` 2 → 1, `single_lines` 8 → 7, `morning_peak` 5 → 4 | people, suspected (`perShoeBox` also sets the wave size, 24 shoe boxes' worth: 144 lines a wave at 6) | `single_lines`, 100 orders | at 6 a box the waves are six times longer; the crew goes up with smaller items, the relation's direction |
| smaller items never finish later: `long_orders`, 7 pickers, 6 a box 119.5 min, 10 a box 145.5 min | people, suspected (wave size from `perShoeBox`) | `long_orders`, 4 orders | the finish half of the coordinator's (b); the crew half holds |
| more pickers never much later: `order_500` (8 pickers 65.8 against 7 pickers 53.8 min, try 1), `long_orders` (8 pickers 118.8 against 7 pickers 111.8 min, try 1) | engine, to look at | `long_orders`, 4 orders | the streams are keyed by picker and task, so a seed keeps each picker's and each task's draws; with one picker more the tasks go to other pickers and the trips change |
| quantities doubled: the example, crew 3 → 5 (more work, more people: the crew half holds) and 8 pickers finish earlier than the spread allows | nobody, likely noise of three tries | | |

Fixed here (mine, small): the plain estimate flagged a single order of 3.5 min that took 7 (now needs 5 min above twice
the estimate); reversing the rows of a Shopify export left an order's first row without a time (the reader rightly
refused it; the first row now stays first); the "earlier than the spread" tolerance takes the larger spread; on the
merged code, why was asked with 4 packers against people's own (`order_500` and `orders_300_one_minute` seemed to
disagree; they agree with the packers passed); rows without a time (Shopify) counted as minute 0 of 1970 in the bound
and the busy half; the bounds added up both days of a two-day file; item size now goes through `perShoeBox`.

## Before the merge: 17 files on 16eaa41

The same relations (item size as `itemSize` hand, shoebox, bigger; smaller items through `unitsPerBox` at a fixed crew;
rest owed on seed 1 at the recommended crew) on the code before the merge of selkie 82bfb3f, with `wholesale`,
`zipf_day` and three UCI days given as arguments; 351 checks. Kept for what the third-party files showed: the SKU tie
effect is large on `zipf_day` (crew 7 → 6, 5 pickers 374 → 417 min) and on the UCI days (3 pickers 849.9 → 804.7 min);
on `uci2_2010-08-06` one more order made 3 pickers 61 min earlier, and 6 pickers were 67 min later than 5 on try 3.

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

## Causes looked at (2026-12-27, selkie d33c3f99, no repair)

**8 pickers later than 7 on the same seed** (`order_500`, `long_orders`): the trips are cut the same way at 7 and 8
(the same trip keys and sizes; only their release times move), so the eighth picker does not change the wave cuts. It
changes the aisle waits: on `long_orders` the time spent giving way at an aisle end grows from 115-166 to 153-252 min
of picker time (all waits 165-241 to 245-353 min), on `order_500` (4 packers) from 25-38 to 34-49 min. Over seeds 1 to 6
the eighth is later on three and earlier on three; the means are equal (`long_orders` 132.6 and 133.4 min, `order_500`
87.0 and 87.0). So it is the luck of a try on a day where one more picker adds as much waiting as it adds hands; the
try that broke the relation was 7 pickers' luckiest (111.8 min against 130 to 145 on the other five).

**One more order and every crew of `thirty_orders` 1.3 min earlier** (d93a913b): not the engine. Like for like (the same
pickers, packers and seed) the extra order makes every crew 1 to 2 min later, on d93a913b and on d33c3f99 alike; only
the last trip differs (12 stops, then 15, released at the same time). The answer for the file with one more order drew
its table at 2 packers, the base file's at 1 (`chartPackers`; the crew is 1 and 1 in both), and the relation then
compared rows by pickers only: 2 packers against 1. Fixed in the relation (rows by pickers and packers).

## What this does not check

- Three seeds a try: a spread of three is a small sample, so "within the spread" is loose on noisy files and strict on
  quiet ones.
- On the code as pushed, `wholesale`, `zipf_day` and two UCI days were not run, and `uci2_2010-08-06` only with the
  seven relations named above.
- Three seeds: on a crew far below the need (3 pickers on a UCI day) the tries spread over an hour, so the
  "within the spread" relations hardly bite there.
- The quick form (in `test:lab`) uses crews up to 3 and two files; it guards the plumbing, not the search.
  Only the exact relations, the lower bound and why set its exit code; one more order and more pickers are printed
  and do not fail it. About 55 s with 2 processes and 85 s with 1, cold.
- Files over a day or of several days skip the bounds; files without a clock skip the clock relations.
