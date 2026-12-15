# Independent review of the study harness and development pilot

Reviewer: Codex (GPT 6.2 Sol, medium effort), dispatched through Orca on 2026-12-15, read-only. Subject:
`docs/study1-pilot.md` and the harness at main `7faa444`. The text below is the reviewer's report as
received; only the heading and this note were added.

The reviewer verified the five requested focused tests, recomputed the pilot and tuning summaries from the
tracked JSON, enumerated the registered tape starts, and replayed random-tie seed 1018 with both liveness
detectors in the same process.

## 1. BLOCKING. Movement failures are treatment-sensitive and can dominate throughput

- Same-input replay: random-tie / train / 1018 returned 57 physical picks, 2.59091 lines per picker-hour, and
  a 13,547.25 s stationary episode; movementWatch independently found unrecovered global G1 starting at
  2336.75 s, six terminal picker stalls and FL2 waiting for P2.
- The pair is -52.27, and the random-tie mean moves from -2.94 to -0.35 if used as a leave-one-out diagnostic;
  retain the pair in the pilot.
- F0 had 32 raw episodes and M2-L2 24, with max 1337 and 1513 s respectively; counts are episodes, not
  distinct pickers or deadlocks, and run_arm:155-174 counts over the full shift using XY while
  movementWatch:131-156,224-271 uses route progress and exempts supported occupancy waits from individual
  stall time.
- The shipped sweep uses different seeds, waves and policy (test_liveness:40-52,84-95); neither detector
  adjudicates normal-arm pockets from aggregate counts. Rerun both detectors on identical paired inputs for
  all arms after movement fixes, record blocker graphs, progress of the blocker, time at risk, recovery and
  censoring by seed/arm, and freeze failure handling before test; never drop an arm-specific collapse post
  hoc.

## 2. BLOCKING. The advertised scan-value estimand changes more than scan access

- studyArms:92-100 uses independently selected level-specific M2 coefficients (L1 c20 vs L2 c0), and
  observe:146-180 / predictors:141-145 add WMS end/cancellation information and switch from stale filtering
  at L1 to end filtering at L2; therefore +0.18 [-0.40, 0.76] compares tuned information packages, not scans
  alone.
- For scan attribution fix coefficients and non-scan inputs/logic within a matched contrast, and test
  completion separately. For a best-tuned-package estimand, name it and report the fixed-config ablations.
- All eight pilot arms are FIFO/frozen and get the same enumerator for the same manifest/layout/drop, not
  literally the same realised lists after trajectories diverge (WarehouseSim:1361-1404); all score via
  propagate:140-150, with F0 zero wait, random-tie zero wait then uniform distance ties, M1-L1/L2 rule,
  M2-L1/L2 projection, static arrival-bin historical wait, shuffled M2-L2 with donor peers
  (studyArms:89-134). No path found that expands the list or exposes live motion to those shipped predictors;
  shipped references are intentionally different.
- Harden the seam before M3: remove the live-config Proxy (run_arm:104-109) in favour of immutable
  whitelisted parameters, strip raw identity/proxy features, and jointly mutate forbidden state in the actual
  runner; the scoped tests establish current behaviour, not the security of arbitrary learned feature code.
  Also audit nominal vs executed clock: the planner consumes nominal setup and route waypoints but
  WarehouseSim:1434-1439 prepends a staging approach; validate arrival/handling timing for all arms, with
  identical corrections.

## 3. BLOCKING. Seed numbers overstate independent demand coverage, and cached provenance is unsafe

- Executed tape enumeration: fit/dev each have 8 distinct starts among 20 seeds, 10 dev seeds have a start
  also used for fitting; tune has only 3 starts (3/3/2 repeats), covering 14 of 26 validation days; reserved
  test has 35 starts among 200 seeds, 5-7 uses per start and overlapping 12-day windows (wave_tapes:44-53,
  study1_registry:12-18).
- Seed bootstrap can target stochastic runs conditional on the fixed demand panel; a demand-day population
  claim needs balanced tape assignment and tape/day-aware uncertainty and power, especially if runs mainly
  consume a tape prefix. Report diversity of waves actually released, predefine estimand, allocate
  independent streams within tape blocks, and plan power after the movement update.
- run_arm:231-245 skips files on existence under filenames lacking tuning, hours, data and code;
  tune:89-120 and pilot:59-89 accept filename hits without validating manifests. Hash all
  source/runtime/inputs, enforce role manifests in worker entry points, and bind or reject cached outputs;
  test seeds and tapes are disjoint in the standard tune invocation, with no direct leak found, but the
  tracked summaries cannot establish which raw files ran. The ignored raw run, donor and fork stores are
  absent locally, and pilot --analyse-only writes the tracked JSON at pilot:182, so it was left untouched.

## 4. MAJOR. The amended negative control leaves treatment pathways intact

- no_conflict:36-124 preserves shared refuge/forklifts and downstream queues; pilot:148-159 subtracts
  207.25 s max (5.01 mean) of genuine peer blocking and treats CI inclusion of zero as a pass. Indirect
  picker to forklift to picker effects and shared packing remain, and a low-powered CI is no equivalence
  result.
- Call current result partial interference removal. For a clean diagnostic replay identical released
  manifests, inventory availability, setup/pick draws and exogenous forklift schedules, isolate all
  picker-to-picker geometry including refuge, isolate packing, hold forklift traces fixed or disable them,
  assert the actual event-level absence of causal peer waits, and predeclare a paired equivalence margin for
  throughput.

## 5. MAJOR. Oracle supports local headroom only and needs stronger validation before it supplies M3 labels

- fork_oracle:58-84 sums all other picker wait accrued by H, plus focal WMS completion elapsed, up to 2H;
  the baseline wait is differenced from its pre-dispatch counter, not subtracted against a no-focal world,
  but subtracting candidate-0 wait from every candidate leaves regret unchanged. Specify included wait and
  censor handling, verify WMS completion as trip endpoint, and log the per-entry waiting labels separately
  from J.
- The reported 200/200 replay and forward/reverse checks and zero censoring are useful, but the fingerprint
  at :45-48 omits queues, locks, WMS maps and RNG state beyond counts; cloneSim:54-59 assumes shared inputs
  immutable and cloning shares function closures. Check input immutability and base state, RNG event
  identities and fuller state trajectories, compare J and both terms in independent fresh versus warmed
  processes and optimising tiers, and preserve the original failure as a targeted regression. The rewrite
  appears to remove the observed failure on reported checks, while V8 miscompilation remains an unproven
  diagnosis.
- 66/200 rank-one (ties included), median regret 64.25 s, applies to sampled multi-candidate F0 dispatches
  and that continuation/horizon only; excludes single-candidate and boundary dispatches and does not bound
  all-shift gains, predict learnability, or identify picker versus forklift effects.

## 6. MAJOR. Shuffled destroys peer identities/routes conditional on context, but retains real completion context and matches the wrong count

- fit_controls:33-46 records F0 train seeds 3001-3020 under tape:seed run IDs; studyArms:48-84 excludes the
  target run ID, chooses exact open count then +-1 then +-2 then unrestricted, and rebases all relevant donor
  clocks. True peer fields do not reach the M2 consumer directly, but true ended signals select donor strata,
  and focal task/time plus overlapping tape starts can preserve demand correlations. peers.length+1 is
  pickers with issued plans plus self, not staffed pickers, especially at shift start.
- Rename as context-conditioned shuffle, match actual roster independently of plan count, log donor IDs/tape
  starts, match/fallback rates and time/load balance, predeclare whether true open count is allowed, and add
  a context-only comparison or tape-disjoint donors when testing plan value. The leak test only rewrites
  plans at fixed context. Static actually fits uncensored realised entries (11,405 in the table), which can
  omit long waits and depends on F0 visitation; report censor/fallback coverage and give the timing-only
  baseline a defensible estimator.

## 7. MAJOR. Equal nominal tuning trials, weak evidence for why validation was optimistic

- Recomputed 24/24 positive in all four cells, lowest means +0.568/+0.313/+0.636/+0.767 for M1-L1/L2 and
  M2-L1/L2; 24 proposals per method x two levels x eight paired seeds plus eight F0 = 776 jobs, with
  c14/c14/c20/c0 selected. M2-L2 taking c0 is compatible with equal trial counts; the M2 grid includes an
  L2-only knob, so effective search differs by level, and nominal trials do not count prior human changes or
  enforce the 50 ms deadline.
- Winner selection can inflate maxima but cannot explain positivity across the whole grid; shared F0,
  repeated demand starts, different seed cohorts and different tape distributions can induce a common shift,
  with no evidence that a specific one explains it. Cross fresh RNG seeds with balanced train/validation
  tapes, compare defaults and locked settings, check tape summaries and F0 per block, and log every
  search/feature change and CPU fallback under the same budget. Before M3, calibrate M2 and train M3 from the
  same partitioned entry labels, separate features and labels, use F0 plus randomised candidate coverage and
  validated forks, and predeclare common tuning and latency rules.

## 8. MAJOR. The endpoint counts real physical picks but the pilot cannot reconcile fulfilled demand

- run_arm:141-201 differences physical inventory picks over (1200,14400] seconds / 22 scheduled
  picker-hours, includes post-boundary picks from open trips, excludes earlier picks and uses fixed staffing
  including rest; this matches the stated pick-rate rule once frozen, with warm-up adequacy still unresolved.
- M2-L2 averages +38.65 physical picks per run and +6.8 orders shipped, alongside +35.65 shorts and a +7.0
  relative change in endpoint pending/on-trip WIP imbalance; these aggregates are different cohorts and
  cannot establish extra completed demand or excuse the short flag. run_arm:135-142,213 and pilot:126-130
  report replenishment counts where design section 10 requires lead time, and complete-only trip duration
  tails omit censoring.
- Record attempted demands by release cohort and reason (including unslotted, missing face, waiting
  replenish and stockout), physical picks vs confirmed/verified/shipped units, backorders/rework and all WIP
  stages at boundaries; measure lead time with censoring, report paired guardrail uncertainty and predeclare
  fixed-window and cohort outcomes.

## 9. MAJOR. Pilot arithmetic verifies, confirmatory analysis still needs to be specified and implemented

- Restored integer paired pick differences from rounded JSON x 22, then ran independent JS resampling,
  10,000 joint seed draws: M2-L2 +1.75682 [0.61131, 2.92051], M2-L1 +1.575 [0.59318, 2.64097], M1
  +0.03864/+0.56364, static -0.97727, shuffled -0.31818, L2-L1 +0.18182 [-0.40233, 0.76364].
  pilot:50-57,92-99,138-144 yields nominal 22 [14,42]/6 [5,10] for 2%/5% M2 level effects, 51 [31,104]/11
  [8,20] for the M2-M1 SD proxy; these are approximate marginal power calculations under iid seed
  differences, and M3 deltas have unknown SD.
- Freeze endpoint, warm-up and attribution, practical effect, paired seed/panel sizing, guardrail and
  liveness failure rules, and Holm tests plus actual simultaneous intervals before opening test results.
  Current shared draws produce marginal percentile intervals, not simultaneous intervals.

## Required and optional

- Required before M3: validated fork labels and on-policy factual labels, feature/label separation,
  predictor parity, fixed information contrasts, and frozen equal tuning/latency rules.
- Required before confirmation: fix/recheck movement, establish a valid negative control, revise panel and
  provenance handling, rerun development on the final simulator, and freeze the analysis and guardrails
  above.
- Nice to have: isolate the original V8 regression as an engine repro, report exploratory M2r and
  frozen-traffic diagnostics, and publish richer occupancy/wait plots; passing sensitivity remains required
  by the design.

## Conclusion

The main conclusions from code inspection and replay are that the shared dispatch seam works, while movement
and information-package differences block causal interpretation of the current pilot. Keep the bounded
deterministic candidate generator, common cost propagation, frozen issued-plan snapshots, seed pairing,
focused blindness/positive-control tests and forward/reverse fork checks as the harness is corrected.
