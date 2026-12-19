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

## Remaining environment gates (design section 8)

- **Gate 3.** The inbound dispatch pause has been removed from the code: inbound runs concurrently with picking
  (`docs/roadmap.md`). No code path can activate it, so its activation count is zero by construction. There is no
  counter to report.
- **Gate 5.** Unit-ledger closure is reported per arm: runs with a non-zero closure at the end or at any bin
  (`secondary.closureNonZeroRuns`).
- **Gates 1, 4 and 6.** Checked by `npm test`, `npm run test:liveness` and `npm run test:mutation` on the commit
  that runs the test.
