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
