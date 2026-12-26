# The model against a real pick log

Version 1, point 4 of the [product goal](../product.md): the model checked against public pick confirmations that were
not used to build it, and the error published, good or bad.

> **This data courtesy of warehouse-science.com.** "Data set 3" of John J. Bartholdi III,
> <https://www.warehouse-science.com/book/supplement/projects/dataset3/index.html>. The log is not in this repository;
> only small aggregate tables made from it are. Scripts: `scripts/modelcheck/` (each one's header says how to get the data).

## The answer

1. We held the simulator against 2 million real picks from a different warehouse (129 working days in 2017, about 80
   pickers a day), data it was never built from or tuned to.
2. There, a picker with a colleague in the same aisle was only about 4% slower (2 seconds a pick), 9% slower with a
   colleague within a few bays, and walking into an aisle where somebody was already working cost nothing at all.
3. The simulator makes meeting somebody more costly: two to three times the real cost inside an aisle (7 seconds a
   pick instead of 2), and about 50 seconds lost when a picker wants into an aisle where somebody works, which in the
   real warehouse cost nothing.
4. So the simulator keeps its pickers out of each other's aisles (they share one a third to a half as often as chance
   would), while the real pickers shared aisles slightly more often than chance; how one person's pick times spread
   matches the real log with 8 pickers, but with fewer the simulated pace is too even.
5. Until aisle width is something you can enter, read the simulator's crowding losses as a narrow-aisle worst case
   (two trolleys cannot pass), not as a forecast for a warehouse with room to pass; we cannot tell from this log how
   wide its aisles were.

**In numbers** (held-out days, model with 8 pickers): entering an occupied aisle −0.9% in the log against +58% in the
model (disagreement); sharing an aisle against chance 1.08 against 0.34, or 1.15 against 0.56 with a same-day baseline
(disagreement either way); extra time per step with company in the same aisle +3.8% against +10.8% on steps within one
aisle (disagreement), +3.6% against +6.7% on all steps as first fixed (weak agreement); within a few bays +9.2% against
+11.9% (weak agreement, just outside agreement). Walking per metre, changing aisle and the shortest picks: weak agreement. Spread of pick times
(long tail, between people, between trips): agreement. The claim that "people in the same aisle hold each other up"
holds in this real warehouse, but two to three times weaker than the model has it, and not at all at the aisle mouth.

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
| Orders | 106,090 orders, median 10 lines (p90 39). On 43% of order-days two or more pickers worked the same order: orders are split by zone | |
| Shifts and breaks | Morning shift starts 6–7 h and ends 14–15 h; a second group starts around 11 and 13 h and ends 18–20 h; span of a picker-day median 7.1 h. Gaps of 10–90 min occur all day, so breaks are not at fixed times | all days |
| Zones | Loose: a picker-day touches a median of 7 aisles (≥ 5 picks each); its busiest aisle has 32% of its picks. A median of 9 different pickers touch one aisle in a day | all days |
| People | 130 picker ids; a median of 81 at work a day (p10 73, p90 86); the middle day 80 pickers and 18,824 lines | `facts.py`, all days |
| Location code | Six characters: **aisle (2 digits), bay (2 digits), level (1), place (1)**. In aisle and bay a 0 as second digit means 10: bays go …38, 39, **30**, 41… and aisles …39, **30**, 41…; aisle codes 40 and 50 never occur and 20 only 17 times. Read this way, steps to a lower bay in the same aisle fall from 7.5% to 1.5%, and the commonest change of aisle is to the next one (+1). Lists are sorted by location and walked one way | visit order, explore days |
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

Log: 43 explore days, 508,622 steps. Model: 6 runs of 4 h per crew, 18 for crew 8. Aggregates: `model-check-explore.json`.

| | Log (explore) | Model crew 2 | 4 | 6 | 8 |
|---|---:|---:|---:|---:|---:|
| **Q1** walking, s per metre | 0.28–0.70 (0.84 s per bay) | 1.10 | 1.14 | 1.14 | 1.11 |
| Q1b next aisle / near step | 1.20 | 1.99 | 2.04 | 2.11 | 2.35 |
| **Q2a** p10/p50 of a step (log: ≤ 12 units) | 0.42 | 0.63 | 0.58 | 0.59 | 0.53 |
| p90/p50 | 3.36 | 2.41 | 2.62 | 2.84 | 3.21 |
| **Q2b** between people, p75/p25 | 1.34 | – | – | – | 1.31 |
| **Q2c** between trips, p75/p25 | 1.54 | 1.32 | 1.29 | 1.40 | 1.40 |
| **Q3** steps with company in the aisle | 52% | 1.6% | 3.7% | 8.0% | 10.2% |
| extra time, same aisle | **+3.3%** (2.5 to 3.9), +1.7 s | −2% (−33 to +37) | +16% (+1 to +28) | +15% (+11 to +20) | **+10.8%** (+6.8 to +14.6), +7.0 s |
| extra time, within 3 bays (model 2) | **+8.8%** (7.6 to 9.5), +5.6 s | +1% | +32% (+13 to +47) | +16% (+10 to +22) | **+11.9%** (+6.8 to +18.0), +7.9 s |
| one other / two or more | +1.9% / +6.0% | – | +15% / – | +13% / +78% | +10% / +15% |
| other orders only | +3.3% (share 52%) | | +7% (0.8%) | +9% (3.4%) | +10% (4.6%) |
| engine: waiting for pickers per step, with company against alone | – | +5.9 s | +8.6 s | +5.9 s | +6.9 s |
| **Q3b** aisle changes into an occupied aisle | 39% | 3.4% | 8.9% | 12.4% | 15.2% |
| extra time entering an occupied aisle | **−0.7%** (−2.5 to +1.7), −1.1 s | +88% | +63% | +58% | **+58%** (+42 to +70), +50 s |
| engine: waiting for pickers on such a step | – | +42 s | +34 s | +43 s | +43 s |
| **Q3c** share with company / share by chance | 52% / 47% = 1.11 | | | | 10.2% / 30.3% = 0.34 |
| fixed beforehand: all steps, physical stamp | +3.2% | +5% | +12% | +12% | +7% |
| fixed beforehand: all steps, confirmation stamp (6 runs each) | +3.2% | −26% | −52% | −38% | −48% |

Method checks: log placebo (company from the next explore day at the same clock time) same aisle +0.6% (−0.3 to +1.3),
within 3 bays +1.7% (+0.7 to +2.6), entering −1.4%; all below their limits. Same-day placebo (± 45 min): same aisle 0.0%,
within 3 bays +1.8%. Model null crew (16 pickers in two crews): same aisle −0.6% (−3.4 to +2.4), within 2 bays +0.3%;
entering +2.2% (−5.4 to +11.5), just above the 2% limit. Lockstep null crew (fixed beforehand) +3.4% (−2.0 to +11.3):
fails the 2% limit, as explained above.

Q4, description only: in the log, lines per picker in a clock hour were 28 with fewer than 10 at work, 41 with 10–19,
27 with 20–29, 44 with 30–39, 40 with 40–49, 38 with 50–59: no pattern, as expected when the crew follows the work.

## 4. The held-out days, opened once

`scripts/modelcheck/holdout.py` at commit `64c426b`; 85 of the 86 held-out days have steps (1,015,148). Output:
`model-check-holdout.json`; verdicts printed by `scripts/modelcheck/verdict.py` by the rules above, model crew 8:

| Quantity | Log (holdout days) | Model (crew 8) | | Verdict |
|---|---|---|---|---|
| Q1 walking, s per metre | 0.223–0.558 (A) / 0.446–1.115 (B) | 1.109 | A: weak agreement; B: agreement | weak agreement |
| Q1b next aisle / near step | 1.2 | 2.354 | model/log 1.96 | weak agreement |
| Q2a p10/p50 | 0.419 | 0.534 | model/log 1.27 | weak agreement |
| Q2a p90/p50 | 3.323 | 3.207 | model/log 0.97 | agreement |
| Q2b between people | 1.349 | 1.312 | model/log 0.97 | agreement |
| Q2c between trips | 1.531 | 1.403 | model/log 0.92 | agreement |
| Q3 same aisle | +3.8% (+3.1% to +4.2%); +2.1 s | +10.8% (+6.8% to +14.6%); +7.0 s | same-day placebo +0.5% | disagreement |
| Q3 within a few bays | +9.2% (+8.5% to +9.5%); +5.8 s | +11.9% (+6.8% to +18.0%); +7.9 s | same-day placebo +2.2% | weak agreement |
| Q3b entering an occupied aisle | -0.9% (-2.5% to +0.2%); -0.6 s | +57.6% (+41.7% to +69.9%); +50.5 s |  | disagreement |
| Q3c sharing an aisle, against chance | 51.8% / 48.1% = 1.08 | 10.2% / 30.3% = 0.34 | model/log 0.31 | disagreement |

| Method check | E | limit | passes |
|---|---:|---:|---|
| log placebo, next day (same aisle) | +0.2% | +2.0% | yes |
| model null crew (same aisle) | -0.6% | +2.0% | yes |
| log placebo, next day (near) | +1.1% | +3.1% | yes |
| model null crew (near) | +0.3% | +3.1% | yes |
| log placebo, next day (entering) | -0.2% | +2.0% | yes |
| model null crew (entering) | +2.2% | +2.0% | no |

Every crowding number of the log on the held-out days lies within half a percentage point of the explore days, and the
spreads within 0.03; only the walking slope moved (0.67 s per bay against 0.84), without changing its verdict. "Within a few bays" misses agreement by a hair (|11.9% − 9.2%| = 2.8 points against a limit
of 2.7). The one failed check, the null crew on entering an occupied aisle (+2.2% against a limit of 2%, interval −5%
to +11%), is a check on the model side; the model's effect there is +58%, so the verdict does not depend on it.

Also on the held-out days: one other picker in the aisle +2.4%, two or more +6.4%; other orders only +3.8% (same share,
so company is almost never a colleague on the same order); all steps (fixed beforehand) +3.6%. Lines per picker in a
clock hour (description only): 36 with fewer than 10 at work, 40 with 10–19, 30 with 20–29, 43 with 30–39, 41 with
40–49, 39 with 50–59.

## What the numbers say

- **One person's pace is right in shape.** The long tail of a step (p90/p50 3.2 against 3.3), the spread between people
  (1.31 against 1.35) and between trips (1.40 against 1.53) agree. This tail was fitted to other real logs
  (`docs/sim/calibration.md`), so this is a test of whether that fit carries to a third warehouse; it does. The model's
  shortest steps are a little long (p10/p50 0.53 against 0.42).
- **Walking** costs 1.1 s per metre in the model. In the log it is 0.22–0.56 s/m if one bay number is one bay along, and
  0.45–1.1 s/m if odd and even bays face each other; the log cannot say which, and bay widths are unknown. In both
  readings walking is a small part of a real pick: a step 6–10 bays long takes 34 s, a step of 1–2 bays 30 s.
- **Crowding is real but small in this warehouse, and the model makes it large.** Half of all real steps begin with
  somebody else in the aisle, at a cost of about 2 s (4%); within a few bays about 6 s (9%); two or more others 6%. In the
  model one picker in ten has company, and it costs 7 s (11%).
- **The aisle mouth is where they part.** In the model a picker who reaches an aisle with somebody working in it waits:
  +50 s on that step, of which the engine records 43 s as waiting for that picker. In the log nothing happens: −0.6 s.
  That rule also explains why the model's pickers share aisles a third as often as chance, against 1.08 in the log.

## Limits

- **Two different warehouses.** The log is case and piece picking to trucks (median 12 units a line, 57% whole cases),
  about 80 pickers over 54 readable aisle codes; the model is a footwear warehouse with 1.47 m aisles where two trolleys cannot
  pass, at most 8 pickers. The aisle width, the plan, and whether people walked or rode a pallet truck are not in the
  log. **The disagreement on crowding may be the warehouses differing, not the model being wrong for its own
  warehouse.** It is wrong for this one. The SKU master leans towards wide aisles (inference, not checked): a unit `PT`
  of 120 × 125 × 135 with cases per layer and layers per pallet, and lines of several hundred units, look like case
  picking from pallets, which needs aisles for pallet trucks.
- Company is seen only through picks: somebody walking through an aisle without picking, or standing at its mouth, is
  not seen. That hides some company on both sides alike; in the model the same proxy still finds the cost the engine
  records, so the method can see a cost when there is one.
- DT_START is read as the start of a pick from the quantity test; the log does not say so. The N area (17% of picks)
  is left out because its code does not read clearly.
- **Defined after model output was seen.** The within-aisle cut of Q3, Q3b (entering) and Q3c (against chance) were
  written after model numbers were seen, though before the held-out days. With Q3 as first fixed (all steps, only the
  stamp repaired) the same-aisle verdict is weak agreement (+3.6% against +6.7%), not disagreement. Q3b and Q3c were
  added because the model's waiting sits at the aisle mouth; their size (+58% against −1%) leaves little room for
  this to matter, but they were not fixed blind.
- **The pace agrees only with 8 pickers.** With 2 pickers, and in the null crew, p90/p50 is 2.3–2.4 (log 3.3) and
  p10/p50 0.61–0.63 (log 0.42): part of the model's long tail at 8 pickers is waiting for others. With crowding as
  small as in the log, the model's pace would be too even.
- Densities differ: the log's share of steps with company is 52%, the model's at most 10%. Effects are compared per
  step with company, which is fair only if the cost of one meeting does not depend on how often meetings happen.
- Model runs: 4 hours, the dataset's orders released as fast as pickers take them; 18 runs for crew 8, 6 for the others.
  The model's intervals are wide (for crew 8 same aisle +7% to +15%).
- **Changed after the comparison was fixed** (all before the held-out days, all written above with the original
  version still shown): the model's stamp, crowding on within-aisle steps, the null crew, then a second addendum
  (entering, against chance, same-day placebo, one verdict crew, two bay readings, seconds).

## Proposals

Not done here: `src/` and `lab/` are unchanged, and nothing was fitted to this log.

1. **Aisle width as an input, with passing when there is room.** Today the narrow-aisle rule (wait at the mouth while
   somebody works inside; no passing) is built in. Let the warehouse form take the aisle width, and above the width of
   two trolleys (about 2.4 m with the model's 1.20 × 0.66 m trolley and people) let pickers enter, work beside and pass
   each other, as the opt-in two-lane aisle (`moveRule`) already does for one aisle. Expected effect on a wide-aisle
   warehouse: the cost of entering an occupied aisle from about 50 s towards 0, sharing against chance from 0.34
   towards 1, and a smaller loss from one more picker. The narrow-aisle answers stay as they are. Side effect to
   expect: the spread of pick times would become too narrow (see Limits), which points at the interruption tail
   (`interruptionProb`, `interruptionMedian`) as the next thing to check against this log, with `observed`.
2. **Until then, say it beside every People and Why answer** (product rule 2): "aisles are 1.47 m and two trolleys
   cannot pass; in a warehouse with wider aisles crowding costs less (one public log: 4% per meeting, nothing at the
   aisle mouth)".
3. **`observed` and `export_log` should use the physical stamp.** `World.picks()` gives WMS confirmations, 14% of which
   are held back and sent in bursts (up to 15 min late, several in the same second). A real log of pick starts or
   scans has no such bursts, so the comparison is unfair; with it the model's crowding effect came out −36% instead of
   +11%. Give `picks()` the time the box went into the tote, or let the user say which stamp the log holds.
4. **Handling grows with quantity** (median step 29 s for up to 12 units, 48 s for 61–200, 76 s above 200): the known gap
   "one unit is one pick line" (product page). A line could cost a fixed time plus a time per case or unit; this log
   could give the per-unit slope, as a measured input rather than a fit to make the check agree.
5. **No change proposed** for walking speed or the time between picks: they agree in shape, and the log cannot fix
   distances in metres.

## Files

| File | What |
|---|---|
| `scripts/modelcheck/wslog.py` | reads `picks.csv.zip` in place, decodes the location code, splits the days |
| `scripts/modelcheck/explore_codes.py` | step 1: the code, DT_START, cases, shared orders, bay parity (explore days, ~20 s) |
| `scripts/modelcheck/sim_picks.js` | one model shift as pick records, with the engine's own waits (~5–20 s) |
| `scripts/modelcheck/facts.py` | plain facts quoted on this page (all days, structure only) |
| `scripts/modelcheck/measure.py` | Q1 to Q4 on explore days and model runs (~3 min) |
| `scripts/modelcheck/holdout.py` | the held-out days, once (~5 min) |
| `scripts/modelcheck/verdict.py` | verdicts from the two JSON files, no pick data |
| `docs/data/model-check-explore.json`, `model-check-holdout.json` | aggregates only |

To repeat: run `sim_picks.js` for crews 2, 4, 6 (seeds 101–106), 8 (101–118) and the null crews (crew 1, seeds 201–208
with `--from` 0, 375, …, 2625 and 209–216 with 187, 562, …, 2812) into one folder, then `measure.py <log folder>
<that folder> --json …`.
