# Experiment design: congestion-aware trip planning at dispatch

Status: **version 2.2, 2026-12-15, revised after an independent review and the pilot review.**
Review: `docs/reviews/experiment-design-review-codex-2026-12-15.md` (Codex, GPT 6.2 Sol). Code facts:
`docs/decision-points.md`. Background: `docs/literature-congestion-routing.md`,
`docs/congestion-baseline.md`, `docs/roadmap.md`. What changed from version 1 is listed at the end.

## 1. Question

A picker is handed a pick list and a route once, at dispatch. Nothing is changed mid-trip. If the planner
that issues the trip knows more about the other pickers, does it issue better trips, and does a learned
predictor do better than a hand-written rule or an analytic projection given the same information?

- Q1, value of information: the method is held fixed and the information level changes.
- Q2, value of learning: the information is held fixed and the method changes.

A null answer to either is a reportable outcome. Claims are about this simulator, relative between arms.

## 2. Study 1 (confirmatory) and what is deferred

Study 1 is deliberately small. It is the only confirmatory study; everything else is exploratory until
study 1 has been run and reviewed.

| | Study 1 | Deferred |
|---|---|---|
| Decision | Route only (which candidate route is issued) | Release delay (study 2), batch choice (study 3) |
| Slotting | RANDOM | CLASS-BASED, after the inbound pause is removed and verified inactive |
| Pickers | 6 | 3, 4, 8, and 5 as a held-out count |
| Information | L1, L2 | L3, vehicle and stock variants |
| Methods | F0, M1, M2, M3 (section 5) | closed-loop retraining of M3 |

Batch choice is deferred because it has almost no candidates today: 83% of waves form a single batch and
a wave is released only when the pool is empty (`docs/decision-points.md`, R1). Studying it needs a
deeper release pool, which is itself a change of the baseline.

## 3. The decision, exactly

- **Batch**: fixed FIFO for every arm. The shipped batch choice (`aisleContentionScore`) reads true aisle
  occupancy and forklift locks, which no information level allows, so it is not used by any arm.
- **Candidates**: one pure, versioned generator produces an ordered list of candidate routes for a batch:
  the deduplicated winners of the eight side and sweep configurations of `planWaveRoute`, each with its
  full waypoint list, always including the shortest (today's choice) first. Every arm receives the
  identical list, byte for byte, with deterministic tie-breaking. A candidate is valid only if it visits
  every stop once, ends at the same drop-off, and passes the tote and task-map checks. The number of
  distinct candidates per dispatch is logged; dispatches with one candidate are counted and reported.
- **Issued plan**: the chosen candidate is frozen as an immutable `IssuedPlan` at dispatch. Mid-trip
  re-sequencing (`resequenceNextAisle`) is switched off by a dedicated flag in every arm. Batch cancel
  probability is set to 0. The locked-mouth slowdown and all physical behaviour stay.
- **Route deviation**: the seeded stop swap stays as picker behaviour the planner cannot control. Today
  the swap relabels stops without moving the walk (the picker stands at one stop and picks the other
  cell); that is corrected first so that the walk follows the swapped order. Issued and executed routes
  are logged separately.
- **Departure**: no added delay in study 1. Setup time and the existing departure stagger are owned by the
  simulator and identical across arms; the planner does not see their random remainder.
- **Draw order**: the deviation, paper-list and setup draws are made by the simulator in the same order
  whatever the planner chooses.

Reference lines outside the comparison, reported but never used as a baseline for a claim:
`shipped` (today's policy including its privileged batch choice and re-sequencing) and `frozen-shipped`
(the same without re-sequencing), to show what removing live re-routing costs.

**Measured candidate set (step 7a, all 9,707 waves).** 91% (RANDOM) to 96% (CLASS-BASED) of batches have
at least two distinct candidates, 4.4 to 4.7 on average. In every such batch the runner-up is exactly as
long as candidate 0, and 55 to 60% of batches have a single distinct distance: many candidates are the
same tour walked in the other direction, which changes when and from which side each aisle is entered
but not the metres. Strictly longer candidates cost a median of 20 to 25 m (8 to 9%). Consequences:
the main lever of study 1 is choosing among equal-length tours, which costs nothing in distance; F0's
direction on ties is the generator's fixed order, a convention and not a choice, so a `random-tie`
control (pick uniformly among the shortest candidates) is added to show how much of any gain is just
de-synchronising pickers. The drop-off leg is classified as inside aisle R:9 for every candidate; whether
movement really occupies that aisle there is checked before the hook is wired.

## 4. Information levels

**Scope (2026-12-15, owner decision): study 1 runs at L1 only.** The confirmatory set is F0, M1, M2 and M3, all
at L1 (issued plans; no scans, no completion signal). The comparison of information levels (Q1) is postponed.
L2 and the matched levels below stay in the code, tested, and out of the confirmatory arm list.

Observations are deep-copied, allow-listed snapshots built by one function per level. They contain no
simulator handles.

| Level | Allowed | Explicitly forbidden |
|---|---|---|
| L1 | Every other picker's issued plan (immutable route, stops, dispatch time) and the system's own planned-duration estimate | everything below |
| L2 | L1 plus the timestamped WMS confirmations available by dispatch time ("scans"), and the WMS completion or cancellation of each peer's trip ("ends"). "Scan" means the WMS confirm, so delayed and paper-list confirmations arrive late and unrecorded moves never arrive, as on a real site | live waypoints, stop cursor, phase, position, remaining setup, pick duration or retry state, sampled walking or picking speed, aisle locks, the wait graph, forklift phase or path, true stock, future waves, random state, scenario or seed ids |
| L1E | L1 plus ends only | as L2, and scans |
| L1S | L1 plus scans only | as L2, and ends |

A timestamp of the last confirmation per pick task is added to the simulator for L2 (none exists today).

**Matched information contrasts (v2.2; postponed with Q1).** L2 adds two inputs to L1, scans and ends, so `M2-L2 − M2-L1` alone
cannot say which one carries value, and in the pilot it also compared separately tuned coefficients and two
peer filters. The primary information contrasts therefore use the matched arms `M1f-*` and `M2f-*`
(`docs/study1-harness2a.md`): per method one coefficient set, tuned once at L1 and frozen for all four levels
(tuning on the lowest level gives the added information no coefficient advantage), and one peer filter at every
level (a plan more than 600 s past its planned end is dropped; a peer whose trip has ended is dropped where ends
are observed). Every scan-dependent step (M1's lag, M2's anchor on the last scan and its floor at now) runs only
at levels with scans. Contrasts: completion `L1E − L1`, scans `L1S − L1`, scans given completion `L2 − L1E`,
both `L2 − L1`, and the interaction `L2 − L1E − L1S + L1`. The separately tuned packages `M1-L1`, `M1-L2`,
`M2-L1`, `M2-L2` stay as a named secondary estimand, "best tuned package per level", reported with the matched
ablations next to it.

**Predictor input.** Predictor code receives an identity-free view of the observation (no focal or peer picker
id, trip number or candidate id; peers in the observation's order) and an immutable parameter object built once
per run from the configuration the simulator builds (only the handling-time and speed-spread parameters), never
the live configuration.

**Leak test.** For each level: randomise every forbidden field jointly and require the serialised
observation, the candidate list and every candidate score to be identical; as a positive control,
changing an allowed field must change the observation. Passing a single-field mask test is not accepted
as evidence. The test also runs through the actual runner: at sampled dispatches of every arm the decision is
replayed on a clone whose forbidden state (true positions, other pickers' live route progress, future waves,
random-stream state, aisle locks, stock) is randomised jointly, and the decision record must not change; a scan
must change exactly the arms whose level carries scans, a trip end exactly those carrying ends, and an injected
leak must be caught.

## 5. Methods

All arms choose `argmin` over the same candidate list of one cost:

`cost(candidate) = planned travel time + planned pick time + expected waiting seconds`

One shared engine propagates a candidate forward in time (arrival time at each aisle entry, entry side,
traverse or return) and asks the arm's predictor for **expected waiting seconds at that aisle entry**.
The arms differ only in that predictor. No arm may search beyond the candidate list or use a different
propagation.

| Id | Predictor of waiting seconds at an aisle entry |
|---|---|
| F0 | zero (frozen shortest route): the baseline for every claim |
| M1 | Rule: other pickers whose issued plan uses that aisle, weighted by direction and by how close in time their planned presence is; a tuned conversion from that score to seconds |
| M2 | Analytic projection: every other picker's plan rolled forward from its last known state using the conditional mean pick time from the parameter model (modes, interruption tail, level effect) and walking time, with residual spread; waiting from the aisle entry rules. Calibrated on the same data as M3 |
| M2r | M2 plus a learned residual on the same inputs (exploratory: separates misspecification from learning) |
| M3 | Learned: a model that maps the same observation and the same aisle-entry query to expected waiting seconds |

Controls, run with the same candidates:

- `static`: predictor is the historical mean wait for that aisle and time of shift, no peer plans.
- `shuffled`: peer plans are swapped with plans from matched dispatch contexts of other runs. M1 to M3
  should fall to the `static` level; the reported quantity is the value of the true plans over `static`.
- `no-conflict`: a run with pickers that cannot block each other, where every predictor's benefit must
  vanish.
- Two constructed cases with a known correct ranking (a two-picker crossing, a same-direction convoy)
  that every predictor must rank correctly before any run counts.

**Equal budget, enforced.** M1, M2 and M3 share: the same training and validation partitions and label
store; one selection metric (validation policy performance: paired shift throughput against F0 on
validation seeds, not prediction error); the same number of validation policy evaluations (fixed in
advance, counting failed trials and feature or architecture changes); and the same decision-time CPU
budget (50 ms per dispatch). Logged for every dispatch: code and data hashes, the observation, the
candidate list with every cost component, the choice and ties, inference time, and fallbacks.
Prediction scores (calibration of waiting seconds by horizon) are diagnostics only.

## 6. Labels

The target is waiting, not occupancy: an occupied aisle can admit a same-direction picker and an empty
aisle can be blocked by a waiting forklift.

- The logger records every aisle entry attempt of every picker: time, entry side and direction, traverse
  or return, seconds waited before entry and the blocker type, with censoring at the end of the run; and
  the pristine issued plan with full waypoints.
- Factual waits are labels only for the route that was taken. For routes that were not taken, labels come
  from forked runs: at a sampled dispatch the simulator state is cloned and each candidate is run to the
  end of the trip (section 7). Factual occupancy is never used as the wait of an unchosen route.
- Feature store and label store are separate files; labels are joined only inside the training code.

## 7. Bounds and diagnostics

- `frozen-traffic replay`: a candidate evaluated against the other agents' recorded trajectories. Its
  error can have either sign, because the others react. It is a diagnostic, not a bound, and no headroom
  claim rests on it.
- `fork oracle`: at a dispatch, clone the full simulator state, run each candidate with side effects
  confined to its clone, the same continuation policy (F0 for later dispatches) and a fixed objective
  (completion time of this trip plus the waiting it causes others within a fixed horizon), and take the
  best. This is the pointwise optimum for that state, candidate list, objective and continuation policy,
  and nothing more. A method that beats it on the identical objective indicates an implementation
  error. A policy may exceed its shift throughput through effects on later dispatches; that is expected
  and not a contradiction.
- Random draws in a fork are coupled by event identity (picker and task for pick times, picker and trip
  for setup), which requires the per-entity random streams of roadmap step 5. Checks: replaying the
  chosen action reproduces the original run exactly, and the fork result does not depend on the order
  in which candidates are tried.
- No global upper bound is claimed.

## 8. Environment gates (all must pass before any confirmatory run)

1. Movement liveness: no agent without route progress for 10 minutes with work pending, over the seed
   sweep; no unclassified stall (roadmap 2.5a).
2. Physical integrity: the overlap classes in `scripts/audit_trolley_collisions.js` that step 2.5b
   addresses are zero.
3. The inbound dispatch pause is removed, and its activation count is reported as zero for every arm and
   seed of the study.
4. Independent random streams with per-entity sub-streams (roadmap step 5).
5. Unit conservation closes on every tick in every arm.
6. The decision hook reproduces today's behaviour exactly when configured as `shipped`.

Stated, not fixed: exclusive aisle cells, forklift priority and the absence of passing in narrow aisles
shape how much a route choice can matter. A sensitivity run with passing allowed where the audit
verified room is reported next to the main result.

## 9. Data and splits

- The harness takes an explicit wave tape per run (a contiguous range of dataset days), instead of always
  starting at the first wave. Splits are by day groups: training, validation and test use disjoint days
  and disjoint seeds, with the stock and lookahead of a run never reaching past its own tape.
- The estimand is interpolation on a fixed layout and slotting. No transfer claim is made. SKU and wave
  identifiers are not model inputs.
- Training data comes from runs under F0 and under a randomised choice among the candidates, so
  predictors see routes they would not choose.

## 10. Outcomes and statistics

- The experimental unit is the run (one seed and tape). Arms are paired by seed; pairing does not make
  trips, realised demand or exception draws identical across arms, and no analysis assumes it does.
- Primary endpoint: lines per picker shift-hour over the measured window.
- Primary contrasts (Holm-corrected, simultaneous intervals from a seed-level bootstrap that keeps the
  joint seed vector), at L1 since the 2026-12-15 scope decision (section 4):
  1. M3 at L1 minus M2 at L1,
  2. M3 at L1 minus M1 at L1.
  Postponed with Q1: the information contrasts, of which the scan contrast would be M2f at L1S minus M2f at
  L1 (matched arms, section 4), with L1E − L1, L2 − L1 and the separately tuned package contrast
  M2-L2 − M2-L1 as secondary.
- Secondary: each arm against F0; M1 to M3 against `static`; waiting seconds by blocker type; trip
  duration tails including censored trips; added walking; per-picker spread; work in progress at the
  start and end of the window; shorts, replenishment lead time, orders shipped.
- Guardrails carry stated margins: an arm that changes shorts, replenishment lead time or shipped orders
  by more than 2% against F0 is flagged, whatever its throughput.
- Guardrail endpoints are recorded per run by cohort, not only as window counts (`run_arm.js` probes,
  `--report`): demand attempted by wave release cohort (lines released in the window) with shorts at release
  by reason (unslotted, no pick face, waiting replenishment, stockout) and shorts outside release; physical
  picks against WMS-confirmed picks; packed and shipped units; work in progress by ledger stage and in lines at
  both window boundaries; trip lead time for trips dispatched in the window and replenishment lead time from
  request to put-away, both as Kaplan-Meier quantiles with trips or requests open at the window end censored.
  Each is reported as a paired difference against F0 with a seed-bootstrap interval. Shorts are compared on
  the waves both arms released (same tape index) and on the waves only one released, so a change in shorts
  from releasing more demand is told apart from a change in shorts on the same demand.
- Movement failure rule (frozen before test): both stall detectors are run on every run, the pilot's position
  detector (an active picker in a motion phase that does not move for 600 s) and `scripts/lib/movementWatch.js`
  (no route progress for 600 s, supported long-occupancy waits exempt, global gridlock G1). Every episode is
  recorded with its blocker, whether the blocker progressed, recovery and censoring at the run end. A run with
  an unrecovered G1 or an unrecovered picker stall at the run end is a failed run; it is kept in the analysis
  with its measured throughput (never dropped, never imputed), and the failure counts per arm are reported
  next to the primary result with a paired comparison against F0. An arm-specific collapse is a result.
- "Share of congestion loss recovered" is reported only as a secondary ratio of aggregate contrasts with
  joint uncertainty, and suppressed when its denominator is not distinguishable from zero. Its
  denominator is a replay of the same trip manifests and service draws without peer interference, not a
  free-running single-picker run.
- Sample size is set from a development pilot on disjoint seeds: the paired-difference standard
  deviation is measured there, and the confirmatory seed count is fixed so that a stated practical
  effect (to be fixed from the pilot, before the test seeds are touched) has 80% power after correction.
  Equivalence margins are stated in advance for any claim that two arms are the same.
- Warm-up and window length are justified from throughput and work-in-progress by time bin in the pilot;
  trips straddling a boundary are attributed by a rule fixed before the test runs.
- Rest breaks are excluded from liveness and idle diagnostics (a single picker shows a 15-minute gap by
  design).

## 11. Compute

Rollouts on CPU across 16 processes; fork labels are the expensive part and are budgeted first. Model
training and batched inference on the GPU (RTX 3090). Decision-time inference is measured on CPU.

## 12. Order of work

1. Environment gates 1 to 5 (in progress on separate tasks).
2. Decision hook, candidate generator, issued-plan freeze, deviation fix, scan timestamps; gate 6.
3. Logger for entry attempts and issued plans; fork harness with its two checks.
4. Constructed cases and controls.
5. Development pilot: variance, warm-up, candidate diversity (if most dispatches have one candidate, or
   the fork oracle shows little spread between candidates, stop and report that route choice has no
   headroom here).
6. Confirmatory run on untouched seeds and days; independent review of code and results; report.

## Review record

**2026-12-15, Codex review of version 1: ten findings, five blocking.** All accepted. Responses:

| # | Finding | Response |
|---|---|---|
| 1 | Baseline mislabelled; candidate set not actually shared | Section 3: FIFO batch, frozen plans, one versioned generator, shipped policy kept only as a reference |
| 2 | Equal inputs are not an equal comparison | Section 5: one cost engine, one target (waiting seconds), M2 strengthened, budget defined and logged, selection by policy performance |
| 3 | Logger and leak test do not identify the target | Sections 4 and 6: entry-attempt labels, fork labels for unchosen routes, joint-intervention leak test, allow-listed observations |
| 4 | Assignment to departure undefined | Delay removed from study 1; departure owned by the simulator |
| 5 | Oracles overclaimed | Section 7: replay is a diagnostic, fork is pointwise only, no global bound |
| 6 | Unit of analysis and contrasts | Section 10: run as unit, information contrasts primary, pilot-based sample size |
| 7 | Split not reproducible | Section 9: explicit wave tapes by day group |
| 8 | Headroom partly from movement rules | Section 8 gates and the passing sensitivity run |
| 9 | Missing controls | Section 5 controls, section 10 guardrail margins |
| 10 | Minimal version | Section 2: study 1 is that version |

## Changelog

- 2026-12-15, v1: first draft.
- 2026-12-15, v2.2: scope cut to L1 (owner decision): confirmatory set F0, M1, M2, M3 at L1; Q1 and L2
  postponed, primary contrasts M3 − M2 and M3 − M1 at L1. Matched information levels L1E and L1S and matched
  arms defined for when Q1 returns (section 4; Codex pilot review finding 2); identity-free predictor input and
  runner-path leak test; executed-clock correction; cohort guardrail endpoints, lead times with censoring and
  the movement failure rule (section 10; findings 1 and 8).
- 2026-12-15, v2.1: measured candidate set added to section 3; `random-tie` control added.
- 2026-12-15, v2: rewritten after review. Study 1 narrowed to route-only, RANDOM, 6 pickers, L1 and L2.
  Target changed from aisle occupancy to waiting seconds at an aisle entry. Delay and batch choice
  deferred. Bounds restated. The occupancy pilot under `research/` predicts the superseded target and is
  kept only as a pipeline check.
