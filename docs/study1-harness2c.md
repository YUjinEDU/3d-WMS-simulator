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
