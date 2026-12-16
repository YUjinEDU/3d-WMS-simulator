# Study 1 harness, part 2C: the fork oracle and its labels

Answers review finding 5, and records findings 4 and 6, of
the independent pilot review of 2026-12-15 (kept outside the repository). Development seeds on training tapes only. The reserved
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
  [batchId].t` (written at `InformationLayer.js:610`, cancellation at `:670`). `cmdCompleteBatch` writes it at the
  end of the unload at the pack station (`WarehouseSim.js:2492`). It therefore
  includes setup, walking, picking, all of *f*'s own waits (aisle, forklift, motion), the packing-queue wait and
  the unload. A trip that the WMS ends as cancelled is flagged (`endCancelled`); with `batchCancelProb 0` none
  occur.
- **Censoring.** If the trip has not ended by t0 + 2H, then T_end := t0 + 2H and the candidate is *censored*.
  Its completion and J, and any regret or rank computed from them, are then lower bounds (`boundOnly` on the
  sample).
- **othersWait_k** = Σ over the other five staffed pickers of the increase of `TrafficGrid.agentStats.waitTime`
  over [t0, t0 + H]. `waitTime` is the lock-and-queue wait. It counts every `recordWait` call (`TrafficGrid.js:749`,
  `waitTime +=` at `:771`) (aisle occupancy,
  aisle queue, a forklift in or waiting at the aisle, the refuge of a picker in an aisle mouth, the packing queue,
  acknowledging a yield) plus the deadlock back-off seconds that `tryStepPicker` books without a blocker (`TrafficGrid.js:366-372`). It
  **excludes motion waits**: when the movement kernel caps a picker's speed to zero behind a peer,
  `recordMotionWait` books it to `motionWaitTime` (`TrafficGrid.js:787`, `:801`). That sum is logged separately as `othersMotionWait` and is not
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

**The labels, as produced** (20 dev seeds × 10 sampled dispatches, `research/study1/out/fork2c/{features,labels}`,
gitignored; regenerate with the command in section 1.3):

- 200 dispatch rows, 1,066 candidates, 9,026 planned visit rows and 9,141 realised entry rows.
- All 9,026 visit keys find an entry label. 115 entry attempts (1.3%) have no planned visit: all 115 lie in the
  114 of 1,066 candidates whose realised aisle order differs from the planned one (computed, not assumed). One of
  them gave up.
- 0 entries are censored and 1 gave up; 1,622 entries waited > 0 s, and the mean wait is 18.8 s.
- **Join rule for training code.** Join `visit` to `entry` on `key`. An entry with no visit is not a per-visit
  label. The candidate's J terms are its labels.

**Provenance (read before training on these).** These are labels from dev seeds, from F0-generated states, at
sampled *eligible* dispatches only. A training set for M3 must be generated on the fit seeds (3001–3020) with the
same command and `--seeds 3001-3020`. Dev and fit tapes share starts (review finding 3; fit seeds: `study1_registry.js:13`), so dev-seed labels must
not be used to train a model evaluated on dev seeds. In feature rows, `sampleId`, `seed`, `t` and `picker` are
join keys, not model inputs.

### 1.3 Validation results

Run: `node scripts/research/fork_oracle.js --seeds 1001-1020 --per-seed 10 --jobs 4 --labels`. It ran at commit
`2dfd316` (oracle code hash `6590a2c50fa00554`, Node v26.8.1), on dev seeds 1001–1020, training tape, 4 h, F0. It
took 2,397 s, with 0 failed seeds. All 20 result files carry that hash and have both label files. Tracked copy of
the summary: `research/study1/fork2c_summary.json`.

| Check | Result |
|---|---|
| Replay: the clone forced to F0's choice reproduces the original's **whole-state digest** at t0 + 300, 600, …, 1800 s | 200/200 dispatches (6 checkpoints each) |
| Order: reverse-order evaluation gives identical J, both terms and the digest at t0 + H | 200/200 |
| Base clone unchanged by evaluating candidates from it | 200/200 |
| Shared inputs (deep digest of `locs, refs, demand, waves, skus, supportPoints, T, io, zone, bounds`) unchanged over the seed | 20/20 seeds |
| Functions shared between clones = the 5-entry whitelist (checked at the start of every seed; `test_fork_oracle` also checks fork bases at 600, 2400, 4800, 7200 s, and that `sim.config`'s digest is constant over the run) | 20/20 |
| Censored candidates (trip not ended by t0 + 2H); cancelled ends; samples whose candidates confirm different numbers of focal lines | 0; 0; 0 |

**What the digest adds** (`test_fork_oracle.js` check 1). Four tampers on a clone, each touching one thing:

- swapping the first two pending batches;
- locking a free aisle for FL1;
- dropping one WMS `confirmTimes` entry;
- flipping one random-stream state word without changing its draw count.

Each one changes the digest and names the field (`pendingBatches`, `traffic`, `wms`, `streams`). The first
fingerprint (KPIs, draw counts, positions) **missed all four**.

**Changes to the clone** (`sim_clone.js`):

- Every object reachable from the shared inputs is now shared, not only the roots. In the clone, a pending stop's
  `loc` is again the very object in `sim.locs` (all 24 checked). Before, it was a copy, which broke identity
  between the two paths to it.
- Shared-input immutability is checked by digest before and after, not assumed. A write through a clone is caught.
- *After the two-body merge.* `sim.planning.classify` closes over the original's grid
  (`WarehouseSim.makePlanning`, `src/core/sim/WarehouseSim.js:257-259`), and `TrafficGrid.aisleIdOf` memoises into
  `this._aisleIds` (`src/core/footwear/TrafficGrid.js:208-211`, commit `1d1a335`). A clone's planning calls
  therefore wrote the original's cache, and the replay check failed at seed 1001, 2135.25 s, field `traffic`.
  `cloneSim` now rebuilds `planning` on the copy. The digest skips memo caches (`DERIVED_KEYS`) except in its
  strict form, which `sim_clone.js`'s self-check uses to assert that advancing a clone leaves the original
  untouched. That check fails without the rebuild; the KPI and end-state comparisons alone did not.

**Fresh, warmed and tier-restricted processes** (`test_fork_oracle.js` checks 5 and 6;
`research/study1/fork_regression_1015.json`):

- *Seed 1003, one dispatch (9258.75 s, P1, 4 candidates).* The values are bit-identical in three settings: the
  warmed process (its third fork), a fresh process (which still runs pass one first, so the simulator code is
  warm and only the fork harness is cold) and a fresh process under `--no-maglev --no-turbofan`. Compared: J,
  completion, othersWait and othersMotionWait. J = 2497.50 / 2629.75 / 2755.00 / 2492.25.
- *Seed 1015, the regression, 10 dispatches, J vectors only.*
  - The first, single-loop evaluator (commit `3ceb65c`), run alone in a fresh process in production order on
    this simulator, **fails the order check at 2 of 10 dispatches**: 2669.5 s P6 and 3016.5 s P3.
  - At 2669.5 s P6 the *reverse* pass is wrong: forward J = 1045.25 / 1213 (correct), reverse 1045.25 / 1045.25
    (candidate 1 returned candidate 0's value).
  - At 3016.5 s P3 its *forward* values are also wrong: J = 1020 / 1020 / 1020 / … where the correct values are
    1063.5 / 1270.25 / 1020 / …. Candidates 0 and 1 returned candidate 2's value; the reverse pass was
    correct. In both cases the order check caught it, but it only says that one direction is wrong; the tier
    comparison says which.
  - The same legacy code under `--no-maglev --no-turbofan` passes 10/10, with the correct values.
  - The current evaluator, warmed in one process, passes 10/10, and its 10 J vectors equal the legacy evaluator's
    tiers-off vectors bit for bit.
  - The original case (1603.25 s P4) is no longer a sampled dispatch on today's simulator.
  - When the legacy evaluator runs interleaved with other code in the test process, its failure does not
    reproduce (0/10). It depends on the process's JIT history, so check 6 runs it in its own child process.
- **Diagnosis.** The same deterministic JavaScript gives different values depending only on V8's optimising
  tiers. That is an engine miscompilation, or an engine-dependent behaviour the code should not have. No minimal
  engine reproduction was isolated. The current evaluator reads every result from the clone's state after each
  stepping phase, and it agrees with tiers-off in every comparison made: 10 dispatches on seed 1015 and 1 on seed
  1003. Those comparisons cover J vectors (all four terms on 1003); the other 189 dispatches were not compared
  against tiers-off.

`test_fork_oracle.js` (checks 1–6) passes on this branch (full run 2026-12-15, exit 0; its check 6 compares the
current evaluator with tiers-off at the 2 dispatches where legacy fails; the 10/10 comparison is in the
regression JSON). `--quick` (checks 1–4) takes 43 s; `fork_oracle.js --selftest` passes. The default `--jobs`
was lowered from 12 to 5 after the run, which changes the code hash (cached results are not reused). The full test ran before that edit and was not timed; only `--quick`, the selftest and the
other allowed tests ran after it. *Not done:* checks 5 and 6 over all 200 dispatches; an engine-level reproduction.

The secondary numbers in sections 1.2 and 2 (signs of the split, regret/J_0, motion waits, p75, label counts) are
in the tracked summary under `extras`, written by `node scripts/research/fork2c_extras.js` from the run's files.

## 2. What the oracle licenses: headroom with coverage

**Coverage.** All 1,694 F0 dispatches of the 20 runs are classified (`fork_oracle.js` `classify`, summary
`accounting`):

| Class | Dispatches | Share of all | Share of post-warm-up (1,454) | Regret |
|---|---|---|---|---|
| before warm-up (t < 1200 s) | 240 | 14.2% | – | not evaluated |
| one candidate | 105 | 6.2% | 7.2% | 0 by definition |
| boundary (t > 4 h − 2H: the horizon does not fit) | 342 | 20.2% | 23.5% | **unknown**, not 0 |
| eligible (≥ 2 candidates, horizon fits) | 1,007 | 59.4% | 69.3% | estimated from 200 sampled (19.9% of eligible) |

The headroom statement below covers eligible and one-candidate dispatches: 1,112 of 1,694 (65.6%) of all
dispatches, or 76.5% of post-warm-up ones. It says nothing about the 342 boundary dispatches, the 240
pre-warm-up ones, or any later dispatch's reaction beyond H and 2H.

**Regret of F0** (J of candidate 0 − min J, 200 sampled eligible dispatches, 5.33 candidates on average):

| Quantity | Value |
|---|---|
| Mean, median, p75, p90 | 174.1 s, 73.5 s, 280.1 s (linear interpolation), 484.8 s (median 3.8% of J_0; median J_0 2,067 s) |
| F0 is (one of) the best | 55/200 (27.5%); rank histogram {1: 55, 2: 56, 3: 32, 4: 23, 5: 11, 6: 7, 7: 9, 8: 7} |
| Spread best to worst J | mean 398.5 s, median 336.3 s, p90 806.8 s, max 1,780 s; no sample with zero spread |
| **Regret split** at the J-argmin, means | **focal 39.8 s + others 134.3 s** = 174.1 s (77% in the other pickers' wait) |
| Among the 145 samples with regret > 0 | focal part < 0 in 53 (the best candidate makes the focal trip *longer* and saves the others more); others' part < 0 in 22 |
| Weighted to the eligible population (each sample stands for eligible/sampled of its seed) | 173.6 s (focal 39.9, others 133.6) |
| Over every post-warm-up dispatch with known regret (one-candidate = 0) | 157.2 s per dispatch |
| With motion waits added to J (`othersMotionWait`, mean 7.3 s per candidate) | mean regret 174.9 s; the argmin is unchanged in 196/200 |

**What this licenses.** At sampled F0 states, with candidate lists of these sizes, the objective J, H = 1800 s
and F0 as the continuation, the shortest route leaves a pointwise mean of about 174 s per eligible dispatch.
Most of it is in the other pickers' lock-and-queue wait. It does not license:

- a bound on shift throughput (later dispatches react);
- any statement on boundary or pre-warm-up dispatches;
- a statement under a different continuation policy;
- learnability;
- a split into picker versus forklift effects: J's others' term counts all lock-and-queue waits of the other
  pickers, forklift-caused ones included, and is not split by blocker.

Since the pilot the simulator has changed (`cebdba3`). The pilot's 33% F0-best and 64.3 s median regret (`docs/study1/pilot.md:232-233`) came from
another simulator state and evaluator; they are not a replication target.

**Left open in items 1 and 2.**

- Boundary dispatches (23.5% of post-warm-up): regret unknown. A longer run (shift + 2H) would cover them.
- Tier comparison on 11 of 200 dispatches only; no engine-level reproduction of the miscompile.
- `test_fork_oracle.js` is not wired into `verify.sh` or the mutation suite.
- Labels exist for dev seeds only; fit-seed labels for training were not generated.
- Sampling is 10 per seed (19.9% of eligible dispatches); no CI on the regret mean was computed.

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
