# The model against a real pick log

Version 1, point 4 of the [product goal](../product.md): the model checked against public pick confirmations that were
not used to build it, and the error published, good or bad.

> **This data courtesy of warehouse-science.com.** "Data set 3" of John J. Bartholdi III,
> <https://www.warehouse-science.com/book/supplement/projects/dataset3/index.html>. The log is not in this repository;
> only small aggregate tables made from it are. Scripts: `scripts/modelcheck/` (each one's header says how to get the data).

## The answer

*Pending: written after the held-out days are opened once (step 4). Until then this page holds steps 1 and 2.*

## 1. The log

`picks.csv` (2,079,011 data rows after two header rows; the second header repeats the column names in Spanish-like
abbreviations) and `SKUs.csv` (3,248 SKUs with units per case, weights and sizes). What the rows show, with the evidence
(`scripts/modelcheck/explore_codes.py` on the explore days unless said otherwise):

| Question | Finding | Evidence |
|---|---|---|
| What is a row | One pick line: a picker took ACT_QTY units of one SKU from FROM_LOC for one order. TO_LOC is `TRUCK` in 98.7% of rows | columns; ORDER_TYPE `normal` 99.5%, `internal move` 0.3% |
| Quantities | Median 12 units, p95 120. 57% of lines are whole cases (quantity a multiple of units per case), the rest pieces. Values over 999 were written with a thousands comma, which splits the row into 10 or 11 fields; the loader joins them | SKU master joined for 98.8% of picks |
| What DT_START marks | **The start of a pick**, to the second. The gap to the next pick follows the quantity of the *earlier* pick: a large pick (≥ 100 units) then a small one takes 65 s, a small then a large 34 s, small then small 29 s | crossed test, same order, same aisle, bay step ≤ 2 |
| So a gap is | handling at this place + walking to the next. In the model a gap is confirmation to confirmation: walking to the next + handling there. Both hold one walk over the same distance, so distance and "who was there when the step began" line up; quantity belongs to the earlier pick | |
| A trip | Picks of one order by one picker, next pick within 10 min. 90% of successive picks of a picker stay in the same order; the gap at a change of order has median 133 s (within an order 35 s) | all days |
| Orders | 106,091 orders, median 10 lines (p90 39). On 43% of order-days two or more pickers worked the same order: orders are split by zone | |
| Shifts and breaks | Morning shift starts 6–7 h and ends 14–15 h; a second group starts around 11 and 13 h and ends 18–20 h; span of a picker-day median 7.1 h. Gaps of 10–90 min occur all day, so breaks are not at fixed times | all days |
| Zones | Loose: a picker-day touches a median of 7 aisles (≥ 5 picks each); its busiest aisle has 32% of its picks. A median of 9 different pickers touch one aisle in a day | all days |
| People | 130 picker ids, about 83 at work on a middle day | |
| Location code | Six characters: **aisle (2 digits), bay (2 digits), level (1), place (1)**. In aisle and bay a 0 as second digit means 10: bays go …38, 39, **30**, 41… and aisles …39, **30**, 41…; codes 20, 40, 50 never occur. Read this way, steps to a lower bay in the same aisle fall from 7.5% to 1.5%, and the commonest change of aisle is to the next one (+1). Lists are sorted by location and walked one way | visit order, explore days |
| Levels | Level 2 holds 85% of picks; 3, A and C most of the rest; 4 and above are rare and slow (median 58–64 s) | |
| The N area | 17% of picks have codes like `N27522` whose reading the visit order does not settle. They and other non-numeric codes are **left out** of distance and crowding measures | |

**Unknown:** the plan, aisle widths and bay widths (so no distance in metres), which aisles are next to each other,
whether pickers walk or ride a pallet truck, whether two people can pass in an aisle, who works which zone by
assignment, when breaks were taken, what happens between DT_START and the end of a pick, and the time of the last pick of
a trip's handling (the drop at the truck is not logged).

## 2. The comparison, fixed before the model's numbers were seen

Written and committed before any model quantity below was computed, and before the held-out days were read.

**Days.** The 129 days sorted; days 1, 4, 7, … (index divisible by 3) are **explore** (43 days), the other 86 are
**held out**. `wslog.load()` returns explore days unless asked otherwise; only `scripts/modelcheck/holdout.py` asks for
the held-out ones, once.

**What was seen before this was fixed.** Structure only, some on all 129 days: the gap percentiles of successive picks,
median gap by bay step (about 31 s at one bay, 35 s at 5 to 20 bays, 43 s beyond, on the raw code reading), median gap by
quantity and by level, shift and break times. One 4-hour model run with 6 pickers printed its lines per picker-hour
(58.5) and wait share (14%) while the export script was tested. Nothing on crowding, spread or per-person output was
computed on either side.

**Steps.** A step is two successive picks of one picker on one day, of the same order, at most 600 s apart, both with a
readable code (model: every pick). Its time is the gap. Internal moves are left out.

**Model runs.** Lab engine as it is, the dataset's orders released as fast as pickers take them, 4 hours, crews of
2, 4, 6 and 8 pickers, seeds 101 to 106 (24 runs). A null crew: eight independent 1-picker runs (seeds 201 to 208)
overlaid as if they worked at the same time; nobody can hold anybody up there. `scripts/modelcheck/sim_picks.js`.

**Rules for a verdict.** Each quantity gets one of: *agreement*, *weak agreement*, *disagreement*, or *not
comparable* (said why, and left out of the answer). Ratios are compared as model / log.

### Q1. Walking: how much longer a step is when the next place is further

- **Log:** steps within one aisle, earlier pick ≤ 24 units, levels 2 and 3. Near: bay step 1–2; far: bay step 6–10.
  Slope = (median far − median near) / (mean bay step far − mean bay step near), in s per bay; in s per metre for a bay
  width from 1.2 to 3.0 m, which gives a band.
- **Model:** steps within one aisle segment. Near: x step 0.5–4 m; far: x step 10–20 m; slope in s per metre.
- **Verdict:** model slope inside the band: agreement; within a factor 2 of the band: weak; else disagreement.
- **Q1b, change of aisle:** (median of steps to the next aisle) / (median of near steps in one aisle), each side.
  Model / log in [0.67, 1.5] agreement, [0.5, 2] weak, else disagreement. Secondary: aisle spacing is unknown.

### Q2. Spread

- **Q2a, within a person:** p10/p50 and p90/p50 of step times. Log: earlier pick ≤ 12 units (closest to the model's one
  pair per line); also all quantities, reported. Model: all steps, per crew size.
- **Q2b, between people:** median step of each picker-day with ≥ 100 steps; p75/p25 across pickers of a day; median
  over days. Model: median step per picker per run, p75/p25 across the 8 pickers of a run, median over runs.
- **Q2c, between trips:** median step of each trip (log: one order run of one picker, ≥ 5 steps; model: one batch,
  ≥ 5 steps); p75/p25 across trips of one picker-day (≥ 5 trips); median over picker-days. Model: per picker-run.
- **Verdict** for each ratio: model / log within ±15% agreement, ±35% weak, else disagreement.

### Q3. Crowding: is a step longer when another picker is in the same aisle?

- **Company** is decided **when the step begins**, so a long step cannot collect company by lasting long: another picker
  is in the aisle at time t if t lies between two of their successive picks that are both in that aisle (their own
  step). *Near*: and their step's start is within 3 bays (log) or 2 bays (model, 7.5 m) of this step's start.
- **Effect** E = exp(mean over cells of (mean log step with company − mean log step alone)) − 1, cells weighted by
  n₁n₀/(n₁+n₀). Cells: log: picker × aisle × hour × bay step class {0, 1–2, 3–5, 6+} × quantity class of the earlier
  pick {≤ 5, 6–12, 13–24, 25–60, > 60}; model: run × picker × aisle × hour × bay step class {0, 1, 2+}. Busy aisles,
  busy hours and slow places are so compared only with themselves.
- **Uncertainty:** 95% interval from 200 bootstrap draws of whole days (log) or whole runs (model).
- **Method checks**, which must pass before E is read: (i) log placebo: company taken from the next explore day at the
  same clock time and aisle; (ii) model null crew. Each must give |E| < max(2%, ⅓ of the log's E). The model's own
  waiting for other pickers (`wait_picker_cum_s`) shows whether the estimator finds a cost that is known to be there.
- **Also reported:** share of steps with company, and E by number of others present (1, 2+).
- **Verdict:** log E with interval I. Agreement: model E inside I, or within ±30% of log E. Weak: same sign and
  model / log in [0.5, 2]. If I contains 0: agreement when the model's upper bound ≤ the upper bound of I, else
  disagreement. Otherwise disagreement. Compared at the model crew whose share of steps with company is closest to
  the log's; all crews reported.

### Q4. Output per person against the number at work

Lines per picker-hour against the number of pickers at work in that hour. **Not comparable, decided now:** in the log
the crew follows the work (more people come when there is more to pick), and no hour holds the same work with fewer
people; the model's crews take the same orders. Shown as a description only.

### Holdout

`scripts/modelcheck/holdout.py` computes Q1 to Q3 for the log on the held-out days with the same code, once, and writes
the table into this page by hand from its output. No setting changes after it is run.
