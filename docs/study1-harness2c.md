# Study 1 harness, part 2C: controls and the fork oracle

Answers review findings 4, 5 and 6 of `docs/reviews/study1-pilot-review-codex-2026-12-15.md`. Development seeds
and training tapes only; the reserved test partition was neither run nor read.

## 3.0 Predeclaration for the no-conflict control (written and committed before any control run)

This section is committed before any strict no-conflict run of a study arm. The result is reported in section 3
against it, unchanged.

- **Runs.** Strict no-conflict mode (`scripts/research/no_conflict.js`, strict, the default), dev seeds 1001 to
  1020 on training tapes, 4 h, 20 min warm-up, 6 pickers, RANDOM slotting. Arms: F0, random-tie, M1-L1, M1-L2,
  M2-L1, M2-L2 (tuning from `research/study1/tuned.json`), static, shuffled (context-conditioned shuffle), and
  context-only. Each arm is paired with F0 by seed.
- **Endpoint.** Lines per picker shift-hour over the window, as in the pilot (`run_arm.js` primary).
- **Equivalence margin.** δ = 2% of the strict no-conflict F0 mean over the 20 seeds. 2% is the design's smaller
  practical effect (`docs/study1-pilot.md` sec. 4), and the margin was not chosen from any no-conflict SD.
- **Test.** Paired TOST at α = 0.05 per side. An arm is **equivalent** to F0 when the 90% interval of the mean
  paired difference (arm − F0) lies inside (−δ, +δ). The interval is a percentile bootstrap: 10,000 resamples of
  the seed vector, shared by every arm, LCG seed 777 as in `pilot.js`. The t-based 90% interval is reported as
  well, and both must lie inside the margin.
- **Family.** The claim "every predictor's benefit vanishes" covers M1-L1, M1-L2, M2-L1 and M2-L2. It holds only
  if all four are equivalent. The other arms are reported against the same margin, but they are not part of the
  claim.
- **Seeds are not dropped.** No seed or run is excluded after the fact, the seed-1018 random-tie liveness
  collapse included. A run that collapses stays in. Its leave-one-out effect may be shown as a diagnostic, but it
  does not change the verdict.
- **Acceptance of the mode itself, at event level, in every run.** Wait seconds booked by a picker with another
  picker as blocker, under any reason (refuge and packing queue included, nothing excluded), must be 0. Wait
  seconds whose reason string names another picker must be 0. `agentStats` wait must reconcile with the events
  the wrappers saw (unseen wait 0). A run that fails this check invalidates the control, not the arm.
- **Known residual pathway, declared in advance.** Picker ↔ forklift interaction remains: pickers wait for
  forklifts and forklifts for pickers, because `WarehouseSim` clamps `forkliftCount` to at least 1 and no switch
  makes forklifts transparent. It is measured per run (forklift seconds blocked by a picker; picker seconds
  blocked by a forklift) and reported. The control is therefore "direct picker-to-picker interaction removed",
  not "all interaction removed".

## 1. Fork oracle: definition of J and validation

### 1.1 Definition of J (`scripts/research/fork_oracle.js`, header and `evalCandidate`)

At a dispatch of focal picker *f* at time t0 (the end of the 0.25 s tick in which the policy was called), the
simulator is cloned just before that tick. Each candidate *k* is forced in its own fresh clone. Every later
dispatch in that clone takes candidate 0 (F0). H = 1800 s.

- **completion_k** = T_end − t0. T_end is the WMS completion of the focal trip, `InformationLayer.batchEndTimes
  [batchId].t`, which `cmdCompleteBatch` writes at the end of the unload at the pack station. It therefore
  includes setup, walking, picking, all of *f*'s own waits (aisle, forklift, motion), the packing-queue wait and
  the unload. A trip that the WMS ends as cancelled is flagged (`endCancelled`); with `batchCancelProb 0` none
  occur.
- **Censoring.** If the trip has not ended by t0 + 2H, then T_end := t0 + 2H and the candidate is *censored*.
  Its completion and J, and any regret or rank computed from them, are then lower bounds (`boundOnly` on the
  sample).
- **othersWait_k** = Σ over the other five staffed pickers of the increase of `TrafficGrid.agentStats.waitTime`
  over [t0, t0 + H]. `waitTime` is the lock-and-queue wait. It counts every `recordWait` call (aisle occupancy,
  aisle queue, a forklift in or waiting at the aisle, the refuge of a picker in an aisle mouth, the packing queue,
  acknowledging a yield) plus the deadlock back-off seconds that `tryStepPicker` books without a blocker. It
  **excludes motion waits**: when the movement kernel caps a picker's speed to zero behind a peer,
  `recordMotionWait` books it to `motionWaitTime`. That sum is logged separately as `othersMotionWait` and is not
  part of J. Forklift waits are not part of J either.
- **J_k = completion_k + othersWait_k.** The two terms use different horizons: the others' wait stops at t0 + H,
  the focal completion at t0 + 2H.
- **Baseline.** The others' wait is differenced from its value at the clone, not against a world without *f*.
  Regret J_0 − min J is unaffected, because the same pre-dispatch value is subtracted from every candidate.
- **Regret split.** At the J-minimising candidate *b* (the lowest *k* among ties within 1e-9 s), regret =
  (completion_0 − completion_b) + (othersWait_0 − othersWait_b): the focal part plus the others' part.
- **Lines.** For each candidate the harness records the focal lines the WMS has confirmed by T_end
  (`linesConfirmed`). A short or partial pick re-queues the remainder as a new trip (`WarehouseSim` pending
  batches, key `/r`), so completion times are comparable only when these counts agree. The summary counts the
  samples where they differ.

### 1.2 Per-entry waiting labels (separate from J)

`--labels` installs the `log_entries` entry logger on each candidate's clone, after cloning: its wrappers are
closures over that clone's grid. It writes two files per seed. Training code joins them on
`key = sampleId/k/aisleId#occurrence`; nothing else joins them.

- `features/fork_features_s<seed>.jsonl`, with row types:
  - `dispatch`: the focal L2 observation at the dispatch (`observe(clone, "L2", f)`) and the allow-listed batch.
  - `candidate`: the allow-listed candidate view and its nominal planned duration.
  - `visit`: one row per planned aisle visit, propagated with the nominal planning context. Fields: aisle, entry
    side and direction, mode, planned arrival offset, planned inside seconds, stops.
- `labels/fork_labels_s<seed>.jsonl`, with row types:
  - `candidate`: J, completion, othersWait, othersMotionWait, censored, linesConfirmed.
  - `entry`: one row per realised entry attempt of the focal trip. Fields: want and enter offsets, `waitedSec`,
    `gaveUp`, `censored` (still waiting at the end of the fork), wait by kind.

No label field is in a feature row, and no feature row is in the labels file (`test_fork_oracle.js` check 4).
The logger is passive on the clone: J, both terms and the state digest are identical with and without it.

## 3. No-conflict control

### 3.1 What the strict mode removes, and what it cannot

`scripts/research/no_conflict.js` with strict mode, the default, and still no simulator edit. Two changes over
the first version:

- **Private refuge view.** A picker sees an aisle-mouth refuge only if it is its own. Forklifts still see every
  refuge through the shared record.
- **Private packing unload queue.** Each picker queues alone (`enqueueShared` / `queueIndex` / `dequeueShared`
  run in its private view) at pack table `index mod 3`.

The tally (`installWaitTally`) now counts at event level, with no exclusions:

- every picker wait whose blocker is another picker, under any reason;
- every picker wait whose reason string names another picker;
- the back-off seconds;
- forklift waits whose blocker is a picker;
- per agent, seconds reconciled against `agentStats` (unseen wait).

**What stays the same across arms, and what does not.** Setup and pick draws are keyed by picker and task, and
by picker and trip (event identity). The manifests and stock are not held fixed. Dispatch is pull-based, so which
trip a picker gets depends on when it frees up, and stock depends on the order of picks. Across arms, only 36% to
55% of an arm's (picker, trip key) pairs also occur in F0's run on the same seed (`tripsSharedWithF0`). Shorts per
run differ from F0 by −2.1 to −4.3. A replay that held each picker's manifests and stock fixed would need
dispatch-assignment replay in the simulator. This control does not attempt it.

### 3.2 Result against the predeclared margin (section 3.0)

Strict no-conflict mode, 9 arms × 20 dev seeds = 180 runs (`research/study1/controls2c_noconflict_summary.json`).

**Acceptance of the mode, every run.** The maximum over 180 runs is 0 s of picker wait with another picker as
blocker, 0 s of wait whose reason names another picker, and 0 s of unseen wait (both `waitTime` and
`motionWaitTime`). The non-strict version, by contrast, books 3.0 s of refuge wait between pickers on seed 1003
(`test_study_controls.js` check 5).

F0 mean 65.29 lines per picker shift-hour, so δ = 2% = **1.306**.

| Arm | Mean | Arm − F0 | 90% bootstrap | 90% t | SD | Equivalent | Strictly longer | Forklift blocked by picker, s/run | Picker blocked by forklift, s/run |
|---|---|---|---|---|---|---|---|---|---|
| F0 | 65.29 | – | – | – | – | – | 0 | 1329 | 959 |
| random-tie | 64.89 | −0.40 | [−0.90, 0.09] | [−0.93, 0.13] | 1.37 | yes | 0.0% | 1543 | 1227 |
| **M1-L1** | 64.60 | −0.68 | [−1.17, −0.19] | [−1.22, −0.15] | 1.38 | **yes** | 8.3% | 1490 | 1027 |
| **M1-L2** | 64.61 | −0.68 | [−1.08, −0.30] | [−1.10, −0.25] | 1.11 | **yes** | 9.0% | 1417 | 1008 |
| **M2-L1** | 64.83 | −0.46 | [−1.02, 0.06] | [−1.04, 0.12] | 1.50 | **yes** | 9.1% | 1527 | 1155 |
| **M2-L2** | 65.06 | −0.23 | [−0.72, 0.23] | [−0.74, 0.28] | 1.32 | **yes** | 8.0% | 1537 | 1084 |
| static | 64.88 | −0.41 | [−0.81, −0.01] | [−0.84, 0.02] | 1.11 | yes | 4.0% | 1449 | 1142 |
| shuffled | 64.67 | −0.62 | [−1.20, −0.07] | [−1.23, −0.01] | 1.57 | yes | 5.0% | 1618 | 1328 |
| context-only | 64.75 | −0.53 | [−1.02, −0.14] | [−1.02, −0.05] | 1.25 | yes | 4.1% | 1525 | 1142 |

**The family claim holds.** All four predictor arms are equivalent to F0 within ±2% by the predeclared rule. No
run was dropped. Seed 1018 (random-tie) does not collapse in this mode. Over the 20 runs per arm, the 600 s stall
detector fires 0 (F0) to 7 (shuffled) times.

What this does and does not show:

- Every interval's upper end is below +0.3, and most point estimates are negative. Without direct picker
  interaction, the predictors' detours cost a little and gain nothing. That fits the predictors' benefit in
  normal mode (M2-L2 +2.52, section 4.2) coming through picker-to-picker interaction.
- Three lower ends come within 0.2 of −δ: M1-L1 at −1.22 (t) and −1.17 (bootstrap), and shuffled at −1.23 (t).
  With 20 seeds the test resolves ±2%. It does not resolve ±1%.
- **The forklift pathway is large and was not removed.** On average a forklift waits 1,329 to 1,618 s per run
  window for a picker, and pickers wait 959 to 1,328 s for a forklift. A picker's route can delay a forklift that
  then delays another picker. The equivalence above holds with that pathway open, so the pathway does not carry a
  detectable predictor benefit at this margin. It is still not a clean "no interaction" world.

### 3.3 The simulator switch a clean control needs (not added; for the coordinator)

No existing parameter disables picker ↔ forklift interaction: `WarehouseSim.js:125` clamps `forkliftCount` to
[1, 2]. A clean control needs one switch, off by default and byte-identical when off, for example
`realism.pickerForkliftTransparent`. Behaviour when on:

1. `TrafficGrid.requestForkliftAisle` (`TrafficGrid.js` ~548): ignore `aisle.pickers` and `activeRefuge(aisle)`;
   a forklift never waits for a picker to clear an aisle.
2. `TrafficGrid.tryStepPicker` (~389–400): skip the refuge check and the `aisle.forklift` / `forkliftWaiters`
   check; a picker never waits for a forklift at an aisle.
3. `WarehouseSim.stepForklifts` (1759): pass an empty `people` snapshot to `driveForklift` (1615), so forklift
   motion does not brake for pickers.
4. In the picker loop, drop vehicles from the `peers` passed to `traffic.walk`, do not apply `vehicleHolds` to
   pickers, and never start a refuge (`movement/routeStep.js` refuge search ~105–150 and `refugeStep`).
5. Check: `installWaitTally` then reports `forkliftBlockedByPicker = pickerBlockedByForklift = 0` in every run.
   Add that to section 3.0's acceptance.

Forklift trajectories would then still depend on pickers through replenishment demand, which follows pick
timing. To hold that fixed too, a second switch could replace demand-triggered replenishment with a replayed
schedule of replenishment tasks from a reference run, at `enqueueReplenishment` (`WarehouseSim.js:870`). Both
switches touch code that the movement rewrite is changing, so the line numbers above are from `2b633aa`.

## 4. Context-conditioned shuffle and context-only

### 4.1 Changes (`src/core/sim/planning/studyArms.js`, shuffled-donor code; `fit_controls.js`)

- **Renamed** in comments, docs and records to *context-conditioned shuffle*. The arm id stays `shuffled`, so
  tuning keys, mutation anchors and tests remain valid.
- **Roster.** Donors must match the staffed roster exactly, and this is never relaxed. The roster comes from
  `opts.roster` or `donorBank.target`. A version-2 bank refuses to run without it. Matching on the number of
  pickers with issued plans (`peers.length + 1`) is gone: that count is still recorded as `planned`, but nothing
  uses it. **The roster match is non-binding here**: every study-1 run staffs 6 pickers.
- **Open trips.** Donors are matched on the true open-trip count: exact, then ±1, then ±2, then unrestricted. That
  count is allowed by design, which is the "context-conditioned" part. Each decision record logs the level.
- **Tape-disjoint donors.** A donor from the target's tape start is refused. `tapeStartOf` in the bank covers
  every fit, dev and tune run id. The analysis also logs the overlap of released waves between donor and target.
- **Logged per decision:** donor run, donor tape start, donor time, donor and target open count, match level,
  number of matches, and whether the roster and tape disjointness were enforced.
- **Context-only arm** (`context-only`, new). The static table is stratified by the true open-trip count at
  dispatch, with the same estimator (section 5). It sees no plans. A missing open cell falls back to the static
  cell, and a thin static cell falls back to the bin value; both are logged per arrival bin. Information is added
  in the order static ⊂ context-only ⊂ shuffled ⊂ M2-L2, but the last two use M2's machinery and the first two
  use a table. M2-L2 − context-only is therefore the value of the plans *and* of M2's machinery given the context.
  M2-L2 − shuffled holds the machinery fixed.

**Needed in `run_arm.js` (not my file).** `makeArm` should receive `roster: cfg.pickers`, and for `static` and
`context-only` the table (`opts.staticTable`). `tuningFor` should map `shuffled` → M2-L2 (it already does).
`context-only` needs no tuning. Until then, `run_arm --arm shuffled` with the version-2 bank stops with "the
staffed roster of this run is unknown". It does not run silently without the roster. My runs go through
`fit_controls.armRunner`, which passes everything through run_arm's `afterBuild` hook.

### 4.2 Match and fallback rates, and the arms in normal mode

Bank (`fit_controls.js`, F0 on fit seeds 3001–3020): 1,649 dispatches from 20 runs on 8 tape starts. Open-count
histogram {0: 23, 1: 34, 2: 111, 3: 185, 4: 339, 5: 957}.

Shuffle on dev seeds 1001–1020, 1,470 post-warm-up decisions (`research/study1/controls2c_normal_summary.json`):

| Quantity | Value |
|---|---|
| Match level exact / ±1 / ±2 / unrestricted | 100% / 0 / 0 / 0 (fallback rate 0%) |
| Roster enforced / tape disjointness enforced | all decisions / all decisions |
| Donor with the target's tape start | 0 |
| Distinct donor runs / donor tape starts used | 20 / 8 |
| Released waves the donor run shares with the target run | 0% (mean), 0% of decisions with any |
| Time-of-shift gap \|donor time − now\| | mean 4,673 s, median 4,443 s |

The match is on open count only, not on time of shift. Donors come from anywhere in the shift, so time and load
balance is not matched beyond the open count. This could be added as a stratum if wanted.

Normal mode, 20 dev seeds, paired with F0 (F0 52.52; 95% seed bootstrap):

| Arm | Arm − F0 | 95% CI | SD | Not cand. 0 | Strictly longer |
|---|---|---|---|---|---|
| static | −0.42 | [−1.37, 0.56] | 2.26 | 15.4% | 4.8% |
| context-only | −0.24 | [−1.14, 0.73] | 2.20 | 14.6% | 4.1% |
| shuffled | +0.25 | [−0.82, 1.46] | 2.70 | 44.4% | 5.4% |
| M2-L2 | +2.52 | [1.38, 3.70] | 2.74 | 51.9% | 7.0% |

Paired contrasts (mean, SD of the difference, half-width of the t 95% interval):

| Contrast | Mean | SD | ± |
|---|---|---|---|
| M2-L2 − shuffled (value of the true plans, M2 machinery fixed) | 2.27 | 2.24 | 1.05 |
| M2-L2 − context-only | 2.76 | 1.87 | 0.88 |
| shuffled − context-only | 0.49 | 1.72 | 0.81 |
| context-only − static (value of the open count) | 0.18 | 1.91 | 0.89 |

The open count adds nothing detectable over the static table. The true plans add 2.27 over the same machinery
fed donor plans. Note: this F0 mean (52.52) differs from the pilot's (51.46) because the simulator changed since
the pilot (`cebdba3`).

## 5. Static arm refit

**Estimator.** Kaplan–Meier restricted mean wait up to τ = 1800 s per (aisle, 30-min bin of the attempt's want
time). It covers every entry attempt of the F0 fit runs. An attempt that entered is an event at its waited
seconds. One that gave up, or was still waiting at the end of the run, is right-censored at its waited seconds.
Giving up is informative censoring (a picker gives up because the wait is long), so such cells would be biased
low; in these runs no attempt gave up. A cell with fewer than 5 attempts uses the bin's all-aisle value. The first
version's uncensored-only mean is kept in the table (`uncensoredMean`) for comparison. The restriction caps a
single wait at 1800 s. That is why bin 30–60 reads 30.1 s against 32.2 s uncensored: one attempt waited longer
than 1800 s.

Fit: 11,644 attempts, 11,629 entered, 15 censored at run end (all in the last bin), 0 gave up. 10 of 216 cells use
the bin fallback. For the context-only layer, 454 of 1,296 (aisle, open, bin) cells have at least 5 attempts.

Coverage and fallback by arrival bin. Fit columns are by want time. Lookup columns count the arm's actual lookups
on dev seeds 1001–1020 in normal mode, over every candidate it scored, by planned arrival bin.

| Bin (min) | Fit attempts | Entered | Censored at end | Cells n ≥ 5 | KM s | Uncensored-only s | Static lookups | Static fallback | Context lookups | Open cell | Static cell | Bin fallback |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 0–30 | 1793 | 1793 | 0 | 26/27 | 19.8 | 19.9 | 922 | 0.0% | 912 | 96.1% | 3.9% | 0.0% |
| 30–60 | 1598 | 1598 | 0 | 25/27 | 30.1 | 32.2 | 8611 | 0.5% | 8645 | 96.6% | 2.9% | 0.5% |
| 60–90 | 1030 | 1030 | 0 | 22/27 | 30.9 | 31.4 | 6094 | 2.1% | 6182 | 83.9% | 14.2% | 1.8% |
| 90–120 | 1382 | 1382 | 0 | 27/27 | 18.9 | 19.1 | 8661 | 0.0% | 8444 | 88.5% | 11.5% | 0.0% |
| 120–150 | 1613 | 1613 | 0 | 27/27 | 31.1 | 31.4 | 7726 | 0.0% | 7655 | 95.7% | 4.3% | 0.0% |
| 150–180 | 1651 | 1651 | 0 | 26/27 | 20.8 | 20.9 | 9277 | 0.9% | 9326 | 93.0% | 6.2% | 0.8% |
| 180–210 | 1383 | 1383 | 0 | 27/27 | 21.1 | 21.1 | 8212 | 0.0% | 8740 | 90.1% | 9.9% | 0.0% |
| 210–240 | 1194 | 1179 | 15 | 26/27 | 18.6 | 12.9 | 10247 | 1.1% | 9920 | 81.2% | 17.9% | 0.9% |

Over all bins, static uses the fallback for 357 of 59,750 lookups (0.6%). Context-only resolves 90.0% of its
59,824 lookups at the open-count cell, 9.5% at the static cell and 0.5% at the bin value. Censoring matters only
in the last bin, where the uncensored-only mean was 12.9 s against 18.6 s. The fit still depends on F0's
visitation: an aisle F0 rarely enters in a bin has a thin cell. The lookup columns show how often an arm actually
lands on one.
