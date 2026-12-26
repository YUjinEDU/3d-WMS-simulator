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

### Changes made after step 2, before the held-out days were opened

Each was forced by a check on the model side or by a method check, not by the log's result (the log's crowding
effect moved from +3.23% to +3.28% through all of them). The version fixed beforehand is still computed and shown.

1. **The model's stamp.** The model's WMS confirmations hold delayed batch confirmations (`batchConfirmProb` 0.14,
   paper lists, WMS outages): 14% of confirmations come up to 882 s after the box went into the tote, several in the same
   instant. With them, more than 10% of the model's steps with company last 0 s, and the estimator gave the model a
   crowding effect of −28% to −36% while the engine's own record showed 5 to 7 s *more* waiting per step with company.
   The log's DT_START is a physical stamp with no such bursts (two picks in the same second: 0.004%). The model side now
   uses the physical moment the box goes into the tote (`phys_s`). The confirmation version: `--stamp confirm`.
2. **Crowding on steps within one aisle.** A step that leaves the aisle was compared without holding where it goes; in
   the model such steps with company were shorter (33 s against 47 s median) because they lead to nearer aisles. Q3 now
   uses steps that begin and end in the same aisle. All steps: shown as "fixed beforehand".
3. **The null crew.** The eight 1-picker runs all took the same orders from the same start and so walked in step; that
   is not a crew without interaction but eight copies. Each now takes its own stretch of the dataset (`--from` 0, 375,
   …, 2625; the lab allows waves 0 to 2999). The lockstep version is shown.

Also added, as a reading aid: company of other orders only (a colleague on the same order may be there by design).

### Second addendum, fixed before the held-out days were opened (after a review of the explore results)

The explore table below was seen first; these rules are written before any number they produce.

4. **Q3b, entering an occupied aisle.** In the model most waiting for other pickers falls on steps that *change* aisle
   (12–16 s per such step with company in the crew-6 runs), which Q3 no longer looks at. Q3b: steps whose two picks
   lie in different aisles; company = another picker in the **destination** aisle when the step begins; cells:
   log picker × destination aisle × hour × aisle distance {1, 2, 3+} × quantity class; model run × picker ×
   destination aisle × hour × {next aisle on the same side, further on the same side, other side}. Same estimator,
   bootstrap, placebo, null and verdict rule as Q3.
5. **How often people share an aisle, against chance (Q3c).** Share of within-aisle steps with company divided by the
   same share when nobody interacts: log: the next-day placebo; model: the null crew (eight pickers, as crew 8).
   Model / log in [0.67, 1.5] agreement, [0.5, 2] weak, else disagreement.
6. **Same-day placebo.** Company at t + 45 min and t − 45 min in the same aisle, same day (log and model). It holds "this
   aisle is busy and slow today", which the other placebo cannot. If its mean is at least half of E, the log's Q3 is
   called confounded and the verdict uses E minus that placebo.
7. **One verdict crew: 8**, for every quantity (closest to the log's share of company). Crews 2, 4 and 6 are shown, not
   judged. Crew 8 gets 12 more runs (seeds 107 to 118, 18 in all); a second null crew of eight (seeds 209 to 216, waves
   from 187 + 375k) joins the first, and the null is bootstrapped over its 16 pickers. These are run once.
8. **Q1 under both readings of a bay.** Odd and even bays may face each other: a step of +1 is the fastest (28 s, against
   31 s for the same bay and 31 s for +2) and from +3 on an even step is commoner than the odd one below it; 53% of bay
   changes keep parity, so it is not settled. Reading A: one bay number is one bay along (band 0.28–0.70 s/m). Reading B:
   two bay numbers are one bay along (band 0.56–1.40 s/m). **The weaker of the two verdicts counts.**
9. **Seconds as well as ratios.** E is on log time and reads lower than a mean; each effect also gets the within-cell
   difference of mean seconds per step, so time lost can be stated.

## 3. Explore days and the model

Log: 43 explore days, 508,622 steps. Model: 6 runs of 4 h per crew. Aggregates: `model-check-explore.json`.

| | Log (explore) | Model crew 2 | 4 | 6 | 8 |
|---|---:|---:|---:|---:|---:|
| **Q1** walking, s per metre | 0.28–0.70 (0.84 s per bay) | 1.10 | 1.14 | 1.14 | 1.28 |
| Q1b next aisle / near step | 1.20 | 1.99 | 2.04 | 2.11 | 2.33 |
| **Q2a** p10/p50 of a step (log: ≤ 12 units) | 0.42 | 0.63 | 0.58 | 0.59 | 0.55 |
| p90/p50 | 3.36 | 2.41 | 2.62 | 2.84 | 3.22 |
| **Q2b** between people, p75/p25 | 1.34 | – | – | – | 1.27 |
| **Q2c** between trips, p75/p25 | 1.54 | 1.32 | 1.29 | 1.40 | 1.37 |
| **Q3** steps with company in the aisle | 52% | 1.6% | 3.7% | 8.0% | 10.4% |
| extra time, same aisle | **+3.3%** (2.5 to 3.9) | −2% (−33 to +40) | +16% (0 to +29) | **+15%** (+10 to +20) | +6% (−1 to +14) |
| extra time, within 3 bays (model 2) | **+8.8%** (7.6 to 9.3) | +1% | +32% (+14 to +45) | +16% (+9 to +25) | +8% (0 to +18) |
| one other / two or more | +1.9% / +6.0% | – | +15% / – | +13% / +78% | +3% / +23% |
| other orders only | +3.3% (share 52%) | | +7% (0.8%) | +9% (3.4%) | +5% (4.7%) |
| engine: waiting for pickers per step, with company against alone | – | +5.9 s | +8.6 s | +5.9 s | +6.3 s |
| fixed beforehand: all steps, physical stamp | +3.2% | −26% | −52% | −38% | −48% |

Method checks: log placebo (company from the next explore day at the same clock time) same aisle +0.6% (−0.2 to +1.5),
within 3 bays +1.7% (+0.6 to +2.6); both below the limit (2% and 2.9%). Model null crew −1.1% (−4.8 to +2.4): passes.
Lockstep null crew (fixed beforehand) +3.4% (−2.6 to +10.8): fails the 2% limit, as explained above.

Q4, description only: in the log, lines per picker in a clock hour were 28 with fewer than 10 at work, 41 with 10–19,
27 with 20–29, 44 with 30–39, 40 with 40–49, 38 with 50–59: no pattern, as expected when the crew follows the work.
