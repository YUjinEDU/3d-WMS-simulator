# Experiment design: congestion-aware trip planning at dispatch

Status: draft for review, 2026-12-15. Nothing here has been run. Background:
`docs/literature-congestion-routing.md`, `docs/congestion-baseline.md`, `docs/roadmap.md`.

## 1. Question

A picker is handed a pick list and a route once, at dispatch. Nothing is changed mid-trip. If the planner
that issues the trip knows more about the other pickers and vehicles, how much of the productivity lost
to congestion does it recover, and does a learned predictor recover more than a hand-written rule given
the same information?

Two sub-questions, kept separate on purpose:

- Q1 (value of information). With the method held fixed, how does the result change with what the
  planner can see at dispatch time?
- Q2 (value of learning). With the information held fixed, does a learned occupancy predictor beat a
  rule or an analytic predictor?

A null answer to Q2 is an acceptable outcome and is reported as such. An earlier project by the same
author found that a rule given the same information matched the "AI"; this design exists to make that
comparison fair from the start.

## 2. What is decided, and when

Exactly one decision per trip, taken at the moment of dispatch, with three components:

1. Route: the order in which the trip's aisles and stops are visited. Chosen from the candidates the
   existing router already enumerates (`planWaveRoute`: side order, sweep direction, and per aisle
   traverse or return), so every method picks among the same feasible routes.
2. Release delay: hold the trip at the staging area for 0, 15, 30 or 60 s.
3. Batch choice (stage 2 of the study, only after 1 and 2 are settled): which of the pending batches of
   the released wave this picker takes.

Frozen for the experiment, in every arm including the baseline: mid-trip re-sequencing
(`resequenceNextAisle`), and the seeded route-deviation swap is kept as picker behaviour that the planner
cannot control (it is noise the plan must survive). Physical behaviour (give-way, following, parking)
stays as it is.

## 3. Information levels

What the planner may read at dispatch time. Each level includes the ones above it.

| Level | Content | Cost on a real site |
|---|---|---|
| L0 | Own trip only | none (today's system) |
| L1 | Other pickers' issued plans: stops, route, dispatch time | none, the system issued them |
| L2 | + scan events: each other picker's last confirmed pick and its time | none, the WMS records it |
| L3 | + true positions of pickers and forklifts now | real-time location hardware |
| L1v / L2v / L3v | the same plus vehicle and stock state: forklift task queue and current task, replenishment queue, staging pallets | none, WMS data |

The clairvoyant bound (section 5) is not an information level a site could have.

## 4. Methods

All methods output the same thing: a cost for each candidate (route, delay), from which the cheapest is
taken. Cost = planned travel and pick time + predicted waiting. They differ only in how predicted
waiting is computed.

| Id | Method | Predicted waiting comes from |
|---|---|---|
| M0 | Distance only (today) | nothing |
| M1 | Overlap rule | count of other pickers whose plan visits the same aisle, weighted by how soon; one hand-written formula, tuned on the training seeds |
| M2 | Analytic projection | roll every other picker's plan forward with mean walk and pick times from the parameter table, from its last known state; aisle occupancy by time bin; waiting from the aisle-entry rules |
| M3 | Learned predictor | a model trained on logged runs to predict, per aisle and time bin, the probability the aisle is blocked for this picker, from the same inputs M2 receives |
| UB | Clairvoyant | the realised future of the other agents under the baseline plan, replayed (section 5) |

M1 is the "strong rule with the same information" that a learned method has to beat. M2 separates "a
model of the process" from "a model fitted to data". M3 candidates, smallest first: gradient-boosted
trees on hand-built per-aisle features; a small MLP; a temporal model over the occupancy grid. The
smallest one that beats M2 on held-out prediction error is used; larger ones are tried only if it does
not.

Every (level, method) cell that is meaningful is run. M0 exists only at L0. M1, M2 and M3 are run at
L1, L2, L3 and the "v" variants.

Tuning budget is equal across M1, M2 and M3: the same training seeds, the same number of configurations
tried, the same selection metric. The budget and every configuration tried are logged.

## 5. Bounds

- Lower reference: M0 at the same picker count.
- No-congestion reference: one picker working the same trips alone (per-trip ideal time), which gives the
  total congestion loss available to recover.
- Clairvoyant upper bound UB: for each dispatch, evaluate each candidate by simulating it forward
  against the other agents' recorded trajectories from a baseline run. This is optimistic (the others do
  not react) and is labelled as a bound, not a method. A second, honest bound forks the simulator at the
  dispatch moment and runs each candidate for real (same random streams), picking the best: this is the
  best any dispatch-time planner could do for that single decision, greedy in time.

## 6. Environment

- Simulator: this repository, headless, after step 2.5 (movement defects fixed, liveness clean), the
  inbound pause removed, and step 5 (independent random streams). No experiment is run before those,
  because the congestion measured today contains known artefacts.
- Layout and demand: the dataset's CAD layout and real waves. Slotting: RANDOM and CLASS-BASED.
- Picker counts: 3, 4, 6, 8. Forklifts: 2. Pack stations: 4. Realism on.
- Run length: 4 h. Warm-up: the first 20 minutes are excluded from metrics.

## 7. Data and splits

- Training data for M3 and tuning data for M1 and M2 come from runs under the baseline planner M0 and
  under a randomised planner (random candidate and delay), so the predictor sees plans it would not
  itself choose. Logged with `scripts/research/log_occupancy.js`.
- Split by seed and by wave range, never by time within a run: training seeds 1 to 200 on waves 0 to
  5,999; validation seeds 201 to 250; test seeds 301 to 400 on waves 6,000 onward. Test picker count 5
  is held out entirely from training to check generalisation.
- Distribution shift is expected: when the planner changes routes, the other pickers' behaviour changes
  too. After the first round, M3 is retrained once on data generated under its own policy (one
  iteration, DAgger-style), and both versions are reported.

## 8. Metrics

Primary: lines per picker shift-hour, and the share of congestion loss recovered,
`(metric - M0) / (no-congestion reference - M0)`.

Secondary: waiting share of shift time; mean and 95th percentile trip duration; added walking distance;
time held at staging; orders shipped; prediction quality for M2 and M3 (Brier score and calibration of
aisle-blocked probability, by horizon).

Guardrails, reported for every arm: unit conservation closure 0; no liveness finding; shorts and
replenishment trips unchanged within noise (a planner must not win by starving another process).

## 9. Statistics

- Paired design: every arm runs the same seeds; with independent random streams the demand, pick times
  and exception draws are identical across arms, so differences come from the plan.
- 100 test seeds per cell. Report the mean paired difference against M0 and against M1 with a 95%
  bootstrap confidence interval over seeds. Cells are compared within one information level (Q2) or
  within one method (Q1), never diagonally.
- The primary comparisons are fixed in advance: Q1 is M2 at L1, L2, L3 against M0; Q2 is M3 against M1
  and M2 at L2. Everything else is exploratory and labelled so. Holm correction over the primary set.
- Effect sizes are reported with intervals; "no detectable difference" is stated with the smallest
  effect the design could detect.

## 10. Threats to validity, stated in advance

- The congestion model is not validated against a real warehouse. Claims are relative, between arms, in
  this simulator.
- Human compliance: pickers are assumed to follow the issued route except for the modelled deviation
  rate. A sensitivity run raises that rate.
- Predictability ceiling: a one-shot plan cannot react to pick-time variance. If UB is close to M0, the
  finding is that dispatch-time planning has little headroom here, whatever the method.
- Knowledge leak: the predictor must not read simulator state beyond its information level. Enforced by
  building observations through one function per level and testing that masking a field the level
  should not see leaves the decision unchanged.
- Baseline strength: M1 and M2 get the same tuning effort as M3, and the tuning log is published.
- Researcher degrees of freedom: the primary comparisons, metrics, splits and warm-up are fixed above
  before any result is seen. Changes after this point are listed in a changelog at the end of this file.

## 11. Compute

- Simulation rollouts on CPU, 16 parallel processes (20 threads available); a 4 h run takes a few
  seconds.
- Model training and batched inference on the GPU (RTX 3090, 24 GB).
- At decision time the planner must answer within 50 ms per dispatch on CPU, so that the result is
  usable on a site without a GPU; this is measured and reported.

## 12. Review

The design, the code and the results are reviewed by an independent reviewer from a different model
family (Codex) before any result is reported as a finding. The reviewer receives the code and data, not
the conclusions. Its objections and what was changed in response are appended below.

## Changelog

- 2026-12-15: first draft.
