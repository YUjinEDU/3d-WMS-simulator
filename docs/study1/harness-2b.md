# Study 1 harness, part 2B: demand panel, provenance, frozen analysis

Branch `YUjinEDU/harness-h2b`, from `main` at `2b633aa`. Answers findings 3, 7 and 9 of
the independent pilot review of 2026-12-15 (kept outside the repository). Design changes are in `docs/study1/experiment-design.md`,
sections 9a and 10a (v2.2). Scope follows the owner's cut of 2026-12-15: the arms are F0, M1, M2 and later M3,
all at L1. The primary contrasts are M2 − F0, M3 − F0 and M3 − M2. Item 4 is reduced to one balanced
cross-check.

> All runs use development, validation or diagnostic seeds. **No test seed or test tape was run or read for
> results.** The test partition was cut into blocks from day lists and wave counts only. The simulator is the
> pre-movement-update one, and every number below will move after the movement rewrite.

## 1. Commits and files

| Commit | What |
|---|---|
| `1bb132d` | Tape blocks (`wave_tapes.js`), block registry (`study1_registry.js`), `provenance.js`, manifest check in `run_arm.runMatrix`, `analysis.js` |
| `58f5dd6` | `tune.js` (role, manifests, deadline rule, every configuration logged, `--diagnose`), `pilot.js` (block analysis, verified summary), tests |
| `0d1f18b` | L1 primary family, warm-up 40 min sensitivity, diagnose reduced to the balanced default cross-check, p95 deadline rule |
| `0b8a2d3` | Panel estimand (stratified bootstrap) as primary, block bootstrap secondary; design 9a |

In `run_arm.js` only `runMatrix` changed: the skip filter and the child-exit handler, which seals the manifest.
`WarehouseSim.js`, `movement/*`, `TrafficGrid.js`, arm definitions and tuning grids were not edited.
`node scripts/test_dispatch_policy.js` still passes, so the default output is unchanged.

## 2. Panel (item 1)

**What a 4 h run uses.** I ran probes with the 12-day tapes of the first harness: 40 F0 runs (dev, tune and fit
seeds), plus M2-L2, random-tie and no-conflict F0 on 10 seeds each.

| | waves released | dataset days touched |
|---|---|---|
| F0, normal | 64–136 (median 74) | 1–3 |
| M2-L2, normal | 72–140 | |
| random-tie, normal | 11–138 | |
| F0, no-conflict | 83–164 | |

A 12-day tape holds about 600 waves, so 75–90% of every tape was never released. Replenishment looks 2 waves
ahead (`skuDemandAhead(…, 2)`). Overlap of released demand under the old panel:

- The 20 legacy dev runs released 1,662 waves, of which 669 were distinct.
- The 8 tuning runs released 547 waves, of which 142 were distinct.
- 308 of the 386 distinct waves released by fit seeds 3001–3012 were also released in dev runs.

The review's counts reproduce with the code: fit and dev each have 8 starts among 20 seeds, 10 dev seeds share a
start with fit, tune has 3 starts covering 14 of 26 validation days, and test has 35 starts among 200 seeds.

**New panel.** Each partition is cut, in day order, into non-overlapping blocks of whole days holding at least
200 waves. That is 164 + 2 lookahead waves with about 20% margin. Every unit gets its own seed, and the seed
drives only the random streams. `WarehouseSim` creates its streams in `isolated` mode unless `rngMode` says
otherwise (`src/core/sim/WarehouseSim.js:348`; the harness never sets it), and each (seed, name, entity) stream
is seeded from a hash of that key (`src/core/sim/rngStreams.js:127-141`), so consecutive seeds in a block are
not neighbouring states of one LCG. Every block of a role is used equally often, and no block is shared between
fit, dev, tune and test; all of this is asserted when the registry loads. `diag` reuses dev and tune blocks
with fresh seeds, by design.

| Role | Blocks | Seeds/block | Units | Seeds |
|---|---|---|---|---|
| fit | train, odd (12) | 2 | 24 | 13001–13024 |
| dev | train, even (13) | 3 | 39 | 11001–11039 |
| tune | validation, all (5) | 2 | 10 | 14001–14010 |
| diag | 5 dev + 5 validation | 4 | 40 | 16001–16040 |
| test (reserved) | test, all (10) | 20 | 200 | 15001–15200 |

Block table with demand summaries: `node scripts/research/wave_tapes.js --blocks --summary`. The summary covers
train and validation blocks only and is not computed for test. Blocks span 1–11 days and 201–354 waves, at
18.1–23.8 lines per wave. Two blocks are unusual:

- val-b01: 30% of lines unslotted, aisle HHI 0.355, top aisle 58% of slotted lines.
- train-b23: 36% unslotted, HHI 0.298.

The registered seeds are not hashed into tape days any more: `wave_tapes.pick` returns the registered block.
Seeds the registry does not list keep their old 12-day window, so the first pilot stays reproducible. Legacy
test seeds 5001–5200 stay refused.

**Estimand and what the days support** (design 9a). The primary estimand is the mean paired difference over
the fixed test panel, over stochastic runs. I chose it after seeing both procedures on development data: M2-L1
− F0 has Holm p 0.047 under the panel bootstrap and 0.097 under the two-stage one. The task's item 2 names the
two-stage procedure, which is implemented and reported as the secondary, population reading. This choice is
for the owner to confirm. A demand-population reading is secondary and rests on 10 clusters.
106/26/46 days give 25/5/10 blocks. Five validation blocks are thin for selection.

## 3. Provenance (item 3)

`scripts/research/provenance.js` handles the manifest:

- **What it binds.** (Since 2026-12-27 also `scripts/lib/movementWatch.js` and `research/m3/train_m3.py`.) A sha256 over every file under `src/core` and `scripts/research` (71 files, CRLF read as
  LF; an LF `git archive` export and this CRLF worktree give the same hash), the node
  version, the hashes of the data files, the arm and mode, and the coefficients exactly as `run_arm` resolves
  them (inline tuning, or the selected entry of the tuning file). It also binds the static table and donor bank
  hashes, the seed, the role, the tape partition, block id and content hash, and the run shape (hours, warm-up,
  pickers, strategy, forklifts, packers, bin, entries, dispatch log).
- **Where it lives.** The sidecar is `<record>.json.manifest`. It stores the manifest, its hash and the hash of
  the record's bytes.
- **Sealing.** After each child run, `runMatrix` checks the record against the manifest (seed, arm, mode, hours,
  tape days, resolved coefficients) and writes the sidecar.
- **Reuse.** A cached record is reused only if every check passes. Otherwise `runMatrix` throws and names each
  file and the fields that differ; it does not silently rerun (`force` overrides).
- **Roles.** Every matrix has one role, and every job's seed and partition must belong to it.
- **Readers.** `tune.js` and `pilot.js` read records only through `loadVerified`. `pilot --analyse-only` writes
  nothing unless every record it needs is present and verified. The summary lists every manifest hash and a
  combined hash.

`scripts/test_study_provenance.js` passes. It makes real 0.4 h runs into a temp directory, and each of these is
rejected:

- A changed coefficient, both inline and in the tuning file (field `coefficients`).
- A changed source file: one appended line in a copy of the tree moves the tree hash, and the record is then
  refused on `source`.
- A wrong role: a dev job or a role-less dev seed in a tune matrix, a tune seed in a dev matrix, a tune seed on
  the train partition, a test unit seed, legacy test seed 5001, a dev seed asking for a validation tape, mixed
  roles in one matrix, and a sealed record checked under another role.
- A missing manifest.
- An edited record (`output bytes changed`), both in `runMatrix` and in `loadVerified`.
- `pilot --analyse-only` without its raw records: exit 1, nothing written.

The tracked `research/study1/pilot_summary.json` from the first pilot was not touched. Its raw records do not
exist, so `--analyse-only` refuses to rebuild it.

The binding is strict, and that showed in practice. Fixing a bug in `pilot.js` invalidated all 624 pilot
records of the first rerun. They were refused, not reused, and the final pilot was run again under the final
source.

## 4. Analysis and power (item 2)

`scripts/research/analysis.js`:

- **Estimate.** Paired differences per unit; the estimate is the mean over blocks of block means.
- **Primary (panel) bootstrap.** Stratified: every block kept, seeds resampled within each block.
- **Secondary (population) bootstrap.** Two-stage: blocks with replacement, then seeds within each block.
- **Shared draws.** One index draw is shared by every contrast.
- **Simultaneous intervals.** Bootstrap max-|t| intervals with a small-sample factor on the standard error.
  Marginal percentile intervals are reported as diagnostics only.
- **Tests.** Matching bootstrap p values with Holm step-down; equal p values are ordered by |t|.
- **Power.** Variance components come from a one-way random-effects ANOVA. Power is computed for the panel test,
  the two-stage procedure and an ideal t test on G − 1 df.

`scripts/test_study_analysis.js` passes. It uses synthetic data with a planted tape-by-arm effect on the
difference, at the study's block counts. "Joint" means all three contrasts are covered at once.

| Check | Result |
|---|---|
| Two-stage, joint coverage, 10 × 20 | 95.7% (seed-only bootstrap 45.3%) |
| Two-stage, joint coverage, 13 × 3 | 96.7% (seed-only 84.7%) |
| Two-stage, no tape effect | 99.5% (conservative) |
| Stratified, panel estimand, 10 × 20 | 95.7% |
| Stratified, same intervals against the population delta | 39.0% (as intended) |
| Cluster-only bootstrap (rejected) | 88% at 10 × 20, 78–79% at 5 × 2 |
| Holm, hand-computed cases | adjusted p values and order correct |
| Procedure power vs simulation (10 blocks × 6 seeds) | 0.754 vs 0.757 |

**Development pilot on the new panel** (dev role, 13 blocks × 3 seeds, F0/M1-L1/M2-L1, normal and no-conflict,
234 runs, all verified; `research/study1/pilot2b_summary.json`, source hash `a43109d6573f81a21d0e`, combined manifest `b867fc222bc7f9f386d6`). Two earlier runs of the same 234 units under previous sources gave identical numbers. F0 mean 54.84 lines per picker shift-hour (SD
3.01; the first pilot had 51.46 and 7.59).

| Contrast | estimate | primary: panel simult. 95% | Holm p | secondary: block-bootstrap simult. 95% | Holm p | SD within block | SD between blocks (upper 80%) |
|---|---|---|---|---|---|---|---|
| M2-L1 − F0 | +0.73 | [0.02, 1.44] | 0.047 | [−0.08, 1.54] | 0.097 | 1.92 | 0.00 (0.00) |
| M1-L1 − F0 (stand-in for M3 − F0) | +0.42 | [−0.29, 1.12] | 0.335 | [−0.53, 1.37] | 0.604 | 1.89 | 0.23 (0.85) |
| M2-L1 − M1-L1 (stand-in for M3 − M2) | +0.31 | [−0.36, 0.99] | 0.335 | [−0.55, 1.18] | 0.604 | 1.79 | 0.00 (0.66) |

Warm-up 40 min: +0.88, +0.47, +0.41.

**Power for 2% (1.10) and 5% (2.74), α = 0.05/3, 80%.**

- *Panel (primary).* 3–4 seeds per block at 10 blocks; power at 10 × 20 above 0.99.
- *Population (secondary), dev variance components.* 5–6 seeds per block at 10 blocks, 4 blocks at 20 seeds.
- *Population, balanced cross-check of section 5.* That check measures larger between-block SDs: 0.52 (M1) and
  1.06 (M2) on train blocks, 1.89 and 2.08 on validation blocks. With those, power at 10 × 20 for 2% is 1.00 and
  0.65 on train-like blocks and 0.21 and 0.16 on validation-like blocks. More seeds per block cannot close that
  gap; only more blocks can. For 5% the power is 0.92–1.00.

The plan therefore freezes the panel estimand as primary and states that the population reading is powered for
5% only (design 10a, item 7).

Diagnostics from the same pilot, for the record:

- No-conflict check PASS (M1-L1 −0.27, M2-L1 −0.19, both intervals contain 0).
- Liveness findings: 36–38 per 39 runs in every arm.
- Guardrail flags: M2-L1 shorts +7.4%, replenishments +4.0%; M1-L1 shorts +2.5%.
- Inference maxima 1.2–7.4 ms in the final rerun; 9–87 ms in identical earlier runs on a more loaded machine.

## 5. Tuning optimism (item 4, reduced)

**Free check first.** I grouped the tracked `tuning_log.json` by legacy validation start. Over all 24
configurations, start 2023-07-06 (seeds 4001, 4002) gives +2.8 to +4.0 for every method and level, 07-07 (3
seeds) gives about 0 (−0.00 to +0.47), and 07-10 gives +1.3 to +1.7. Seeds 4002 and 4007 carry most of it.
Seed 4002 also has the lowest F0 (45.0).

**Balanced cross-check** (`node scripts/research/tune.js --diagnose`, 120 verified runs, run at commit
`0d1f18b`, so their manifests carry that source hash and are refused by the current tree;
`research/study1/tuning_diag.json` lists them). Fresh seeds, 4 per block, on 5 dev train blocks and the 5 validation
blocks. F0 against M1-L1 and M2-L1 at their *default* configuration: no selection, so no winner's curse.

| | F0 mean | M1-L1 default − F0 | M2-L1 default − F0 | positive units |
|---|---|---|---|---|
| train blocks | 55.67 | +0.17 [−0.99, 1.33] | +1.36 [−0.22, 2.93] | 10/20, 14/20 |
| validation blocks | 50.33 | +1.91 [−0.34, 4.16] | +2.15 [−0.36, 4.66] | 14/20, 14/20 |

The intervals are simultaneous over the two settings, from the two-stage block bootstrap. Per validation block,
M1 / M2:

| Block | M1 | M2 | F0 |
|---|---|---|---|
| val-b00 | +0.80 | +0.61 | 56.8 |
| val-b01 | +0.23 | −0.44 | 45.9 |
| val-b02 | +2.69 | +3.02 | 53.9 |
| val-b03 | +5.40 | +5.82 | 48.2 |
| val-b04 | +0.43 | +1.75 | 46.9 |

val-b02 (2023-07-06..07-11) is the block the legacy tuning seeds sat in. F0 per train block is 53.6–57.3.

Per unit, the val-b03 gain is spread over all four seeds: M1 +3.4 to +7.0 and M2 +4.5 to +8.2. F0's
longest stall on those seeds is 386–800 s, comparable to the arms' 417–633 s. So the gain is not carried by one
or two F0 stalls. In val-b02 it is uneven: two seeds at +3.4 to +6.4, two near 0.

**What it shows.** With fresh seeds, default settings and no selection, both predictors gain more on validation
blocks than on train blocks: M1 +1.91 against +0.17. The validation gain is concentrated in two blocks, b02 and
b03, the first of which held all of the old tuning seeds. The positive shift on validation therefore does not
need selection to appear: unselected defaults show it too, on fresh seeds. It is a property of particular
validation demand blocks interacting with the arm. This is consistent with an inflated tuning score coming from
3 starts concentrated near 07-06..07-10, plus selection on top.

The tape summaries do not single out b02 or b03: lines per wave 21.8 and 21.0, unslotted share 0.096 and 0.082,
aisle HHI 0.122 and 0.116, all typical. F0 is lower on validation (50.3 against 55.7), but F0 and the common
shift are not correlated there (r = −0.03; −0.66 on train).

The cause was not chased further, as instructed. With 5 blocks per side the train-validation difference is
suggestive, not established: the intervals overlap.

**Deadline.** Tuning now logs every dispatch time and fails an evaluation whose 95th-percentile dispatch time
exceeds 50 ms; F0's share over 50 ms is logged as the noise floor. Under this machine's full load,
single dispatches of every arm took 50–113 ms in 0.4 h trial runs. In one trial even M2-L2 at defaults failed
(p95 53.6 ms, 5 of 63 dispatches over). Wall-clock timing on a shared machine is therefore not a reliable
deadline; the deadline must be measured on a quiet machine (or by CPU time). The full re-tune was not run
(see section 7). `tuned.json` and the tracked `tuning_log.json` are unchanged.

## 6. Freeze (item 5)

See `docs/study1/experiment-design.md` section 10a:

- **Arms.** L1 arms only.
- **Panel.** 10 test blocks × 20 seeds.
- **Endpoint.** Lines per picker shift-hour over (20 min, 4 h], with a 40 min sensitivity.
- **Estimand.** Panel primary; the two-stage (population) bootstrap is a sensitivity analysis, never primary
  (section 8).
- **Test.** Stratified bootstrap, max-|t| simultaneous intervals, Holm at 0.05.
- **Practical effect.** 2%.
- **Power rules.** Stated above.
- **Equivalence.** No equivalence claims.
- **Run-failure rule.** Stated in 10a.
- **Provenance.** Every record verified.

Guardrail and liveness failure rules were placeholders at the freeze; they are filled from part 2A's frozen
rule after the merge (section 8).

## 7. Not done, open

- **Fit outputs.** `fit_controls.js` was not rerun on the new fit role. `static_table.json` and the donor bank
  are still fitted on legacy fit seeds whose tapes overlap the new dev blocks. Static and shuffled are postponed
  by the scope cut. Since the merge, `run_arm` refuses them for any registered study unit until they are
  refitted (section 8).
- **Tuning.** There is no full re-tune on the new tune role (24 × 2 × 2 × 10 runs) and no locked-vs-default
  comparison; both are out of the reduced scope. Before M3 they are needed on the final simulator, with the
  deadline measured on a quiet machine.
- **Fork oracle.** `fork_oracle.js` is not mine and does not go through `runMatrix`, so it writes no manifests.
- **Tape sufficiency.** It is checked by the probes above, not per run: the run record has no released-wave
  count, and `run_arm`'s record is outside my edit scope.
- **Merge with 2A.** Done (section 8): `coefficientsOf` now calls 2A's `tuningFor` instead of mirroring it.
- **Unchecked entry points.** `fit_controls.js` and `log_entries.js` still bypass role checks and manifests.
  `run_arm` single-run and `--child` are now checked (section 8).
- **Deadline rule.** It has only run in a 0.4 h, budget-2 dry run, not in a full tuning.
- **Data files.** `data/*.json` is not tracked by git. Its hashes are in every manifest, but a fresh checkout
  must supply identical files.
- **Review.** No Codex review of this part has been done.
- **Development scale.** All development numbers precede the movement rewrite. Design 10a requires the dev
  pilot to be rerun on the final simulator before the test is opened.

## 8. Merge with main (harness 2A, two-body movement), task 2

Commit `111f0f1` merges main (at or after `021562e`). Later commits on this branch do the following.

- **Conflicts.** I resolved `tune.js` (2A's matched-set derivation plus 2B's role, budget and diagnose paths)
  and `docs/study1/experiment-design.md`. `run_arm.js` merged without conflicts. **Divergence from main:** main's
  design lists the primary contrasts as M3 - M2 and M3 - M1. I kept the coordinator's scope-cut family
  (M2 - F0, M3 - F0, M3 - M2), with M3 - M1 secondary. The owner should confirm this.
- **Provenance.** `provenance.coefficientsOf` calls 2A's `run_arm.tuningFor` and binds three things:
  - the resolved coefficients and their source;
  - the hash of `tuned_matched.json` for matched arms (or `tuned.json` otherwise);
  - the static table or donor bank.

  Both stale fit outputs (static table and donor bank) are refused for study units, and both refusals are
  tested.

  The manifest adds `clockOffsetSec`, `probes` and `watch`, which 2A's cache key left out.

  Covered by `test_study_provenance`:
  - a changed clock offset is refused;
  - a changed matched set in `tuned_matched.json` is refused.
- **Entry points.** Single-run `run_arm` (`--out`) verifies an existing record, reuses it only if its manifest
  matches, refuses a mismatch unless `--force` is given, and seals new records. `--child` checks the role and
  seals. The parent `runMatrix` re-checks every child record. Tested:
  - single-run seal, reuse, and refusal with another picker count or another role;
  - `--child` with a wrong role writes nothing.
- **Fit role.** `fit_controls.js` records `fittedOn` as the current fit role (seeds and blocks). `run_arm`
  refuses a static table or donor bank fitted on anything else for any registered study unit. Legacy seeds
  still run, flagged `inputs.staticStale` / `donorBankStale`. The tracked `static_table.json` (legacy seeds
  3001-3020) is therefore refused until it is refitted.
- **Liveness and guardrails (design 10a items 9 and 10).**
  - Failed-run rule: filled from section 10 and 2A. A failed run is an unrecovered G1 or a picker stall open
    at the run end. It is kept, never dropped or imputed, and reported per arm with a paired comparison against
    F0 (`pilot.js` `failurePaired`, panel bootstrap; `--report`, seed bootstrap).
  - **Open for the coordinator:** the frozen text does not name the detector for the open picker stall.
    `runFailure` gives both readings: movementWatch only (`failed`, 2A's unfrozen proposal) and either
    detector (`failedEither`). Both are reported and neither is chosen.
  - Guardrails: section 10's two-sided 2% flag, with shorts judged on common waves (2A) and a
    `commonShortsFlag` in `--report`. My proposal for the owner, labelled as such in the design: a flag
    qualifies a confirmed throughput difference but does not change the Holm decision.
  - Not done: `pilot.js` still flags window shorts, and the `--report` guardrail intervals are seed
    bootstraps.
  - Smoke-tested: `--report` on F0 and M1-L1, legacy seeds 1003-1004, 0.6 h, in the scratchpad (not a pilot
    rerun). The pilot failure comparison and table are covered by unit cases in `test_study_analysis`.
- **Forced back-offs.** `secondary.forcedBackoffs` gives `{ total, inWindow }`. It is read from
  `kpis.forcedBackoffs`, `kpis.traffic.forcedBackoffs` or `kpis.movement.forcedBackoffs`. The merged simulator
  has none of these, so every record has null today (checked on F0/1003, 0.6 h). If the movement task names
  the counter differently, `forcedBackoffsOf` needs that path added.
- **Estimand (design 9a and 10a item 4).** Panel primary; the two-stage bootstrap is a sensitivity analysis,
  never primary. This is a provisional coordinator decision for the owner to confirm. The design records that
  it was made after seeing both development p values (M2 - F0: 0.047 panel, 0.097 two-stage) and before any
  test data was opened.
- **Mutants.** `run_mutations.js` copies `research/` (without `out/`) into each job directory, because the
  study tests read its tracked inputs. Both mutants are KILLED with `--suite=<name> --jobs=5` (5 s and 9 s
  wall, far below the 300 s per-run timeout):
  - `test_study_provenance`: the manifest stops binding coefficients;
  - `test_study_analysis`: the panel bootstrap resamples blocks.
- **Not done, by instruction.** No retune and no pilot rerun (one more simulator change is coming). The merged
  source changes the source hash, so every record under `research/study1/out` and the inputs of
  `pilot2b_summary.json` now fail verification; this is by design. They are regenerated after the
  picker-forklift stand-off fix.
- **Tests run.** All pass:
  - `test_study_provenance`, `test_study_analysis`, `test_study_cases`;
  - `test_dispatch_policy` (default output unchanged), `test_observation_leak`, `test_predictors`,
    `test_route_candidates`;
  - `run_arm --selftest`.
