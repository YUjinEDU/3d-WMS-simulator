# Time per further unit

For the People answer (`docs/product.md`): a row of 12 units should cost one visit plus a small time per further unit,
not 12 picks. How large is that time, measured on real pick logs? Data only; no simulator run.

> Log 1: **This data courtesy of warehouse-science.com** ("Data set 3", J. J. Bartholdi III,
> <https://www.warehouse-science.com/book/supplement/projects/dataset3/index.html>). Log 2: SmartWMS picking times,
> <https://github.com/samrabehic/wms-picking-time-prediction-dataset-results>, no licence stated: numbers read, nothing
> redistributed. Neither file is in this repository. Scripts: `scripts/modelcheck/unit_time.py`, `smartwms_unit_time.py`.

## The answer

| | Fixed time per visit | Per further loose piece | Per further whole case |
|---|---:|---:|---:|
| Log 1, median, held-out days | 29.4 s (28.7–29.8) | **0.88 s** (0.84–0.95) | **4.3 s** (4.2–4.5) |
| Log 1, mean, held-out days | 43.9 s (43.2–44.6) | 1.03 s (0.95–1.10) | 6.1 s (5.9–6.3) |
| Log 1, median, explore days | 29.6 s (28.7–30.1) | 0.81 s (0.78–0.91) | 4.3 s (4.0–4.6) |
| Log 2, median | 23.1 s (21.3–25.6) | −0.07 s (−0.19 to +0.02), unit unknown | – |
| Log 2, mean | 39.0 s (35.8–41.6) | 0.14 s (0.10–0.22), unit unknown | – |

Intervals: 95%, 200 bootstrap draws of whole days (log 1) or whole articles (log 2, which has no days).

- **A visit costs 25 to 30 s at the median, whatever the quantity; each further unit adds little.** In log 1 a further
  loose piece adds under 1 s and a further whole case about 4 s. Twelve loose pieces take 40 s, not 12 visits of 29 s.
- **A whole case is one grip.** In log 1 one case of 12 units takes 25 s (median), twelve loose pieces 40 s.
- **The two logs agree on the visit, not on the unit.** Log 2 shows no time per further unit at all. Its quantities sit at
  6, 12, 18 and 24 for 53% of lines, so its "unit" is probably often a pack taken in one grip; it has no case size to
  tell. Read the per-piece time as "under 1 s, possibly near 0", not as a precise number.
- **Mean against median.** The mean visit is 15 s longer than the median in both logs: interruptions, searches and waits
  that a few picks collect. The model already draws those separately (`interruptionProb`), so a visit time for the
  model should come from the median, the per-unit time from either (they differ by 0.15 s a piece, 1.8 s a case).

## Method (log 1)

- A pick's time is the gap from its DT_START to the next pick of the same picker. DT_START marks the start of a pick
  (`model-check.md`, step 1), so the gap holds this pick's handling and the walk to the next one.
- **The walk is held small and constant:** next pick in the same order, same aisle, at most 2 bay numbers on, same level,
  within 600 s. It is still in the fixed time (a few seconds); it does not depend on quantity.
- **Cases and pieces from `SKUs.csv`:** a pick of q units of a SKU with c units per case (`QTY1IN2`, case unit `CJ`) is
  q // c whole cases and q % c loose pieces. 98.9% of picks have a case size. Pure loose picks (no whole case, 25% of
  picks) give the piece line, pure case picks (no loose piece, 62%) the case line; mixed picks (11%) are left out.
- Fit: time = fixed + per unit × (units − 1), for 1 to 24 pieces or 1 to 20 cases; on medians per unit count weighted
  by count, and by least squares on the mean.
- **Checks.** The slope holds when each picker is compared only with themself (mean, loose 1.01 s, cases 5.95 s on held-out
  days) and when each SKU is compared only with itself (0.84 s, 6.02 s), so it is not that people or products that come
  in large counts are quicker. Medians per count, held-out days:

| Loose pieces | 1 | 2 | 3 | 4 | 6 | 12 | 24 |
|---|---:|---:|---:|---:|---:|---:|---:|
| median s (picks) | 29 (17,906) | 28 (16,855) | 31 (15,733) | 31 (10,232) | 36 (24,836) | 40 (12,664) | 47 (2,005) |

| Whole cases | 1 | 2 | 3 | 4 | 5 | 10 | 12 | 20 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| median s (picks) | 26 (183,361) | 31 (78,882) | 37 (31,155) | 41 (12,287) | 48 (16,101) | 69 (4,944) | 80.5 (2,612) | 77 (953) |

- **Days.** Fitted on the 43 explore days, confirmed on the 85 held-out days. Those were opened once before, for
  `model-check.md`, for other quantities; **they are not fresh in the strict sense**: the quantity effect on the gap was
  seen on all days while the log was being read (step 1 there). No setting was changed after the held-out run.

## Method (log 2)

Pick-face lines (`pick = true`, 68,110 of 68,187), quantities 1 to 24 (71% of lines), duration ≤ 600 s. Its "picking
duration" is total duration minus distance / 1.36 m/s: the walking part is computed, not measured. Fitted on that, and
as a check on the total duration of lines walked over 5 m or less (−0.03 s per unit, fixed 21.9 s): same answer.
Log 2 was used before for the shape of the pick-time tail (`docs/sim/calibration.md`), not for quantity, so for this
question it is independent of the model.

## How far this carries to a small shop with totes

- **Log 1 is wholesale:** pallet racking, cases to trucks, median 12 units a line, items of 0 to a few kg each, 80 pickers.
  Log 2's warehouse is not described. A small shop picks pieces from shelves into a tote, often one or two units a line.
- What should carry: **the visit dominates, the unit is cheap.** Both logs, two warehouses, agree on 22 to 30 s a visit
  (including a short walk and the scan) and at most about 1 s per further loose piece.
- What may not carry: the size of the visit time (a shelf face in a small shop may be quicker to find and reach than a
  pallet position, or slower if goods are small and similar), counting small items (log 1's pieces are things sold by the
  piece in a wholesale range, not small parts), and anything about cases, which a tote picker rarely takes.
- Not measured here: lines of many tiny items (screws, cosmetics), picks from bins into a tote at waist height, and
  people new to the job.

## Proposal for the engine

Today one unit of quantity is one pick line (`docs/product.md`, known gaps): a row of 12 costs 12 visits. Proposed: one
visit per row, plus 0.9 s per further loose piece (range 0 to 1.1 s, both logs) and 4.3 s per further whole case when
the order file or the SKU list gives a case size; the user can change them. Expected effect on a 12-unit row: from
about 12 × 30 s to about 40 s. To check it, the same fit on the model's own picks should give back the numbers put in.
