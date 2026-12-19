# Study 1: decisions before the test is opened, 2026-12-19

**Who decided.** On 2026-12-19 the owner told the coordinator (Claude) to take the default on every open item and to
run study 1 to the end without asking again. Every decision below is therefore a **coordinator default under owner
delegation**. Each was made **after the development data had been seen** (`review-2026-12-18.md` section 3) and
**before any test seed, test tape or test record was run or read**. This file was committed before the code that
opens the test partition.

**Independent review.** None. The standing rule is a Codex review before a result is reported as a finding. The
owner asked for no orchestration, so none was dispatched. The confirmatory result is reported as **unreviewed**.

## Open items of `review-2026-12-18.md` section 1

1. **Environment gate 2: option (a), the gate is amended.**
   - *Gated:* trolley-rack and body-rack overlaps are zero, in the sim pose and in the rendered frames.
     `audit_trolley_collisions.js --gate` checks this in `npm test`.
   - *Measured and reported per arm, not gated:* the classes of steps 2.5b-2 to 2.5b-5 (trolley-trolley,
     trolley-body, body-body, forklift-trolley, forklift-body).
     - Run by `audit_trolley_collisions.js --arm <id>` on the audit's own seeds (9173 and 1, RANDOM slotting,
       6 pickers, 4 h), never on study units.
     - Arms: F0, M1-L1, M2-L1, M3-L1.
     - The steps themselves stay deferred until after study 1 (owner decision of 2026-12-15).
2. **Passing sensitivity: dropped from study 1, with a stated limitation.** Aisles admit no passing (2.5c is
   deferred). Every effect is conditional on that rule, which shapes how much a route choice can matter (design
   section 8, "stated, not fixed").
3. **Estimand: confirmed as frozen in 10a item 4.**
   - *Primary:* the panel estimand, a stratified bootstrap with every test block kept.
   - *Sensitivity:* the two-stage bootstrap, never primary.
4. **Negative control: the partial `no-conflict` control is a reported secondary diagnostic, not a gate.**
   - *Where it is reported:* from the development pilot, where it passes. The maximum picker-by-picker wait is
     0 s, and every arm's interval against F0 contains zero.
   - *Not on the test:* it is not rerun on the test units.
   - *Stated limitation:* it keeps the shared aisle-mouth refuge, the packing queue and the
     picker → forklift → picker pathway.
4b. **M2 parity: accepted as built, with a stated limitation.**
   - *What each arm was selected from:* M3 was trained on 40,762 fit-role entry labels and selected by 24 policy
     evaluations. M2's coefficients were selected by the 24 policy evaluations only.
   - *Training data:* M3's counterfactual coverage comes from randomised behaviour policies, not from fork labels.
   - *How M3 − M2 is read:* with that asymmetry stated.
5. **Confirmatory runner: `scripts/research/confirm.js`.**
   - *What it runs:* the test role (10 blocks × 20 seeds, 15001–15200) and arms F0, M1-L1, M2-L1, M3-L1, in normal
     mode, 800 runs.
   - *Analysis:* the analysis of `pilot.js`, parameterised, not copied.
   - *Where records go:* runs to `research/study1/out/confirm/` and the summary to
     `research/study1/confirm_summary.json`. `pilot_summary.json` is never overwritten.
   - *The door to the test role:* explicit. The runner sets `STUDY1_CONFIRMATORY=open-test-partition` for itself
     and its run processes; every other script still refuses the test role.

## Open lines of the frozen plan (`experiment-design.md` 10a)

- **Item 3, warm-up sensitivity.** The 40-minute warm-up family is computed with the panel bootstrap, the primary
  procedure, beside the two-stage version. Until now `pilot.js` computed only the two-stage version; item 3 asks
  for "the same" analysis.
- **Item 9, guardrails.** The 2B proposal is confirmed: a guardrail flag does not change the Holm decision on
  throughput. A confirmed difference that carries a flag is reported as confirmed, together with the flag and its
  interval.
- **Item 10, liveness.** Both readings are reported as frozen, movementWatch only (`failed`) and either detector
  (`failedEither`). Neither is chosen.
- **Item 7, power.** The panel stays 10 × 20. The rerun on the final simulator gives panel power above 0.99 for
  2% on all three contrasts at 10 × 20.
- **Item 8, equivalence.** No margin is stated, so no claim that two arms are the same is made from a
  non-rejection.
- **Item 11, block exhaustion.** Checked on the final development pilot: at most 151 waves released (no-conflict
  F0), plus a 2-wave lookahead gives 153, below the smallest block (201). The blocks stay as cut.

## Addendum before the test: gate 2 is not met at 6 pickers (deviation, recorded before any test run)

The per-arm audit (item 1) found the gated rack class **not zero** in the study's configuration.
- *Where it appears:* `audit_trolley_collisions.js --arm <id> --pickers 6 --hours 4`, seed 1.
- *How much:* F0, M1-L1 and M3-L1 each show one picker-tick of trolley-rack overlap. The worst is 8.5–10.3 cm, in
  an aisle, phase `to_staging`, pose source `fallback-nominal`.
- *Where it does not appear:* seed 9173, and M2-L1 on both seeds. Body-rack overlap is zero everywhere.
- *Why the gate missed it:* the `npm test` gate differs in two ways.
  - It uses the shipped dispatch policy, not a study arm. With the shipped policy, 6 pickers and seed 1, the class
    is zero.
  - It runs 3 and 8 pickers only.

  So the overlap appears with the study dispatch (fifo batches, frozen plans) at 6 pickers.

Rate: 1 picker-tick in about 300,000 per run where it occurs. It is not specific to one arm: study F0 shows it too.
It is one tick of the trolley pose fallback, not a lasting overlap.

**Decision (coordinator default):** proceed with the test on the unchanged simulator, and report this as a deviation
from the amended gate 2. Fixing it changes behaviour, which re-records the goldens and reruns every record, and the
fix belongs with the deferred 2.5b work. The per-arm table of all overlap classes is reported with the result.

## Remaining environment gates (design section 8)

- **Gate 3.** The inbound dispatch pause has been removed from the code: inbound runs concurrently with picking
  (`docs/roadmap.md`). No code path can activate it, so its activation count is zero by construction. There is no
  counter to report.
- **Gate 5.** Unit-ledger closure is reported per arm: runs with a non-zero closure at the end or at any bin
  (`secondary.closureNonZeroRuns`).
- **Gates 4 and 6.** Checked on the commit that runs the test (`8f14a3c`): `npm test` all pass with the golden
  byte-identical, and `npm run test:mutation` has every mutant killed.
- **Gate 1: not met for the study arms (deviation, recorded before any test run).** See the addendum below.

## Addendum before the test: gate 1 (liveness) is not met for the study arms

`npm run test:liveness` on `8f14a3c` fails 4 of its 528 runs, all in its study rows. Those rows use dev seeds and the
tracked coefficients (`tuned.json`, read through `run_arm.buildArmPolicy`).
- **Simulator configurations:** 0 failures. These are RANDOM and CLASS-BASED at 6 and 8 pickers, 4 h and 8 h,
  421 runs.
- **Study rows (39 runs each):**
  - F0: none.
  - M1-L1: 2 runs. One picker yields to another at an aisle end for 829 s (s11017) and 653 s (s11026), then
    recovers.
  - M2-L1: 2 runs. One yields for 1147 s (s11016), then recovers. The other (s11024) has 5 consecutive back-offs
    for one wait cycle.
  - M3-L1 has no row in the sweep. Its 39 dev pilot records show recovered stalls over 600 s in 2 runs, the
    longest 865 s.
- **Under the study's failure rule** (10a item 10: an unrecovered G1 or a stall still open at the run end), none of
  these runs is a failed run: every episode recovered. The dev pilot counts 0 failed runs for F0, M1-L1, M2-L1 and
  M3-L1. It counts 1 run as "failed, either detector" for M1-L1 and for M2-L1.
- **Likely cause:** the retuned coefficients of 2026-12-18. The full sweep was not rerun after the retune, and no
  movement code has changed since. A plausible mechanism, not verified: the study arms send pickers down other
  routes than F0, and the yield protocol then occasionally holds a picker for more than 10 minutes before the
  standoff resolves.

**Decision (coordinator default):** proceed. Fixing it is a movement behaviour change, which re-records the goldens
and reruns every record. That is outside the defaults delegated here. The long episodes stay in the analysis: they
cost the arm that causes them throughput, and they are reported per arm under both failure readings (10a item 10).
The result is reported with gate 1 stated as not met for the study arms.

## Crash rule for the test (10a item 12, made concrete)

- **First crash:** a test run that crashes, or whose record fails its manifest, is rerun once from the identical
  manifest (`confirm.js` does this).
- **Second failure:** if the run fails again, the analysis refuses because a run is missing. The study then
  **stops**: no analysis is run, no code is patched (patching would void every record), and the failure is
  reported as the result.
