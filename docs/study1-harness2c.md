# Study 1 harness, part 2C: the fork oracle and its labels

Answers review finding 5, and records findings 4 and 6, of
`docs/reviews/study1-pilot-review-codex-2026-12-15.md`. Development seeds on training tapes only. The reserved
test partition was neither run nor read.

**Scope (owner decision, 2026-12-15).** This delivery covers only item 1 (validating the fork oracle, the
written definition of J, and the per-entry waiting labels, with features and labels in separate files) and item
2 (coverage of the headroom statement, and the regret split). For the controls (items 3 to 5), section 3 says
only what the current controls establish and what change each needs. The control work started before the cut is
on the separate branch `YUjinEDU/harness-h2c-controls` and is not part of this delivery.

Files: `scripts/research/fork_oracle.js`, `scripts/research/sim_clone.js`, `scripts/test_fork_oracle.js`.

## 1. Fork oracle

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

## 3. Controls (items 3 to 5): what the current ones establish, and what each needs

Nothing here was built for this delivery. "Current" means the controls on `main` (`no_conflict.js`,
`studyArms.js` static and shuffled, `fit_controls.js`) as the pilot ran them. Numbers marked *prototype* come
from the unreviewed work on `YUjinEDU/harness-h2c-controls` (dev seeds 1001–1020) and are given only to size the
problem.

**No-conflict (finding 4).**
- *Establishes:* with pickers' private aisle views, the predictors' pilot gains disappear within low-powered
  CIs.
- *Does not establish:* equivalence, because no margin was declared and a CI containing 0 is not equivalence. It
  does not remove picker-to-picker blocking through the shared aisle-mouth refuge (up to 207 s in one pilot
  run), excluded after the fact. It does not remove the shared packing queue or the picker → forklift → picker
  pathway.
- *Needs, research code only:* a private refuge view among pickers (forklifts keep the shared one); a private
  packing unload queue; an event-level count with no exclusions; a predeclared paired equivalence margin.
  *Prototype:* 0 s picker-by-picker wait in 180 runs. The forklift pathway stays large: pickers waited 959 to
  1,328 s per run for forklifts. All four predictor arms were inside ±2%.
- *Needs, simulator switch:* one switch to make pickers and forklifts transparent to each other, off by default
  and byte-identical when off. Its behaviour:
  1. `TrafficGrid.requestForkliftAisle` ignores `aisle.pickers` and the refuge.
  2. `TrafficGrid.tryStepPicker` skips the forklift and refuge checks.
  3. `WarehouseSim.stepForklifts` passes no `people` to `driveForklift`.
  4. Pickers' `walk` peers drop vehicles, and no refuge is ever started (`movement/routeStep.js`).

  `forkliftCount` is clamped to ≥ 1 at `WarehouseSim.js:125`. Holding manifests and stock identical across arms
  would further need a dispatch-assignment replay and a replenishment-schedule replay (`enqueueReplenishment`,
  `WarehouseSim.js:870`).

**Shuffled (finding 6).**
- *Establishes:* destroying peer identities and routes, given the context, removes M2-L2's gain (pilot: −0.32
  against +1.76).
- *Does not establish:* that the gain is the value of the plans rather than of the context. Donors match the
  number of pickers with issued plans (`peers.length + 1`), not the staffed roster, and come from tape starts that
  overlap the target's. Match and fallback rates are not logged.
- *Needs, in `studyArms.js` and the bank, no simulator switch:*
  - the staffed roster passed in by `run_arm.js` (`roster: cfg.pickers`);
  - the donor's tape start in the bank, and a filter that refuses the target's tape start;
  - the match level (exact, ±1, ±2, unrestricted) logged per decision;
  - a context-only arm, so the value of the plans separates from the value of the context;
  - renaming to "context-conditioned shuffle".
- *Prototype:* 100% of donors were exact open-count matches from other tape starts, with 0 shared waves; M2-L2 −
  shuffled = +2.27.

**Static (finding 6).**
- *Establishes:* a timing-only baseline, which was −0.98 against F0 in the pilot.
- *Does not establish:* an unbiased timing baseline. It averages only uncensored entries (long waits still open
  at the end of a run are dropped), and its dependence on F0 visitation is not reported.
- *Needs, in `fit_controls.js` and the static predictor:* a censoring-aware estimator (Kaplan–Meier restricted
  mean; giving up counts as censoring), and coverage and fallback logged by arrival bin.
- *Prototype:* 15 of 11,644 fit attempts were censored, all in the last bin, where the uncensored mean of 12.9 s
  became 18.6 s; 0.6% of lookups fell back to the bin value.
