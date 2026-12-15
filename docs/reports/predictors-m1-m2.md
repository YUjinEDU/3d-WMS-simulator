# Step 7c: non-learned waiting-time predictors M1 and M2

Module `src/core/sim/planning/predictors.js`, test `scripts/test_predictors.js` (in `scripts/verify.sh`),
two mutants in `scripts/mutation/run_mutations.js` (suite `test_predictors`). No simulator file was changed.

Commits on branch `YUjinEDU/predictors`:
- `3f75fa4` Add the M1 rule and M2 projection waiting-time predictors
- `236ebbb` Test the predictors, wire them into verify.sh, add two mutants
- `4185215` Report for the M1 and M2 waiting-time predictors
- the follow-up commit: single-peak sweep, closed-form check, `floorAtNow` switch, report additions

## Interface

`makeRulePredictor(params, tuning)` and `makeProjectionPredictor(params, tuning)` each return
`forObservation(observation) -> waitAt(visit) -> seconds >= 0`. `forObservation` indexes the peers' plans by
aisle once per dispatch; `waitAt` is what the shared engine (`scoreCandidates`) calls at each aisle entry.
`params` is the parameter map (`buildDefaultParams()` or the sim config). Tuning parameters are named and
overridable; defaults are sensible and untuned:

| Predictor | Tuning | Default |
|---|---|---|
| M1 | `kernelSec` (time kernel width) | 60 s |
| M1 | `sameDirWeight` (weight of a same-direction traverse peer) | 0.25 |
| M1 | `secPerUnit` (score to seconds slope) | 40 s |
| M1 | `capSec` (cap) | 240 s |
| M2 | `setupSd` (spread of the peer's real setup around `plannedSetupSec`) | 18 s (sd of triangular(60, 110, 150)) |
| M2 | `speedSd` (per-picker speed factor sd) | `params.pickerSpeedSd` (0.10) |
| M2 | `gridN` (trapezoid intervals) | 64 |
| M2 | `floorAtNow` (L2 floor, a heuristic, see below) | true |

### Observation fields read (also in the file header)

- **M1**: `level`; `walkSpeed` (L2 only); `peers[].visits[].{aisleId, mode, entryDir, arrivalTime,
  plannedExitTime}`; at L2 only `peers[].scans[].{t, stopIndex}` and, for the visit holding the scanned stop,
  `{entryX, exitX, insideSec, stops[].stopIndex, stops[].stop.slot.{x,y}}`.
- **M2**: `now` (L2 only), `level`, `walkSpeed`; `peers[].{dispatchTime, plannedSetupSec}`;
  `peers[].visits[].{aisleId, mode, entryDir, arrivalTime, plannedExitTime, entryX, exitX, insideSec,
  stops[].stopIndex, stops[].stop.slot.{x,y}}`; at L2 only `peers[].scans[].{t, stopIndex}`.
- Neither reads `pickerId`, `tripId`, `stopCount`, `stop.cell`, or any other field. At L1 `scans` is
  ignored even if present (gated on `level`, tested).
- From the focal visit: `aisleId, mode, entryDir, arrivalTime, plannedExitTime`.

## Aisle entry rule used (TrafficGrid, by behaviour)

A trolley picker may enter an occupied aisle only if the occupants are traversing, it also traverses, and
it moves in the same x direction (it follows in single file). A return (U-turn) visit, or an opposing
traverse, waits until the aisle is empty. Stopless crossings and the drop-off leg (`onUnloadLeg`) are
treated as ordinary traverse visits whose inside time is pure walking.

## Formulas and approximations

### `expectedHandlingSec(stop, params, speedFactor = 1) -> { mean, variance }`

`total = (search + touch + scan + I) / f`, independent parts, exactly as `samplePickComponents`:
- triangular(a, c, b): mean `(a+b+c)/3`, variance `(a²+b²+c²-ab-ac-bc)/18`; search (3, searchTime, 15),
  touch by shelf level from `stop.slot.y` (< 0.85 low, > 1.55 high, else mid; (0.82, 1, 1.22) x base),
  scan (2, scanConfirmTime, 4).
- interruption `I = B * clip(L, 15, interruptionMax)`, `B ~ Bernoulli(interruptionProb)` (0 when
  `enabled === false`), `L` lognormal with median `m` and log-sd `s`. Clipped moments are exact:
  `E[clip^k] = lo^k Φ(zl) + hi^k (1-Φ(zh)) + m^k e^{k²s²/2} [Φ(zh-ks) - Φ(zl-ks)]`, `zl = ln(lo/m)/s`,
  `zh = ln(hi/m)/s`; `E[I] = p E[clip]`, `Var[I] = p E[clip²] - (p E[clip])²`.
- Same fallbacks as the sampler (`|| 44`, `|| 0.76`, `|| 260`). Φ by Abramowitz-Stegun 7.1.26 (|err| < 1.5e-7).
- The speed factor is an argument; the predictors use f = 1 for the mean (a peer's factor is hidden) and
  carry its spread separately (below). The trainee factor 0.68 is not modelled.

Analytic vs Monte Carlo of `samplePickComponents` (400k draws per row, seeded LCG):

| params | slot y | f | mean analytic | mean MC | diff | var analytic | var MC | diff |
|---|---|---|---|---|---|---|---|---|
| default | 0.65 | 1 | 21.459 | 21.470 | -0.05% | 502.35 | 505.21 | -0.57% |
| default | 0.65 | 0.8 | 26.824 | 26.875 | -0.19% | 784.93 | 786.97 | -0.26% |
| default | 1.2 | 1 | 20.649 | 20.665 | -0.08% | 502.31 | 508.18 | -1.16% |
| default | 1.2 | 0.8 | 25.811 | 25.841 | -0.12% | 784.86 | 791.02 | -0.78% |
| default | 1.75 | 1 | 21.865 | 21.896 | -0.14% | 502.38 | 501.25 | 0.23% |
| default | 1.75 | 0.8 | 27.331 | 27.344 | -0.05% | 784.97 | 785.52 | -0.07% |
| interruptions off | 0.65 | 1 | 15.931 | 15.933 | -0.01% | 6.76 | 6.77 | -0.19% |
| interruptions off | 1.2 | 1 | 15.120 | 15.121 | -0.00% | 6.71 | 6.72 | -0.23% |
| interruptions off | 1.75 | 1 | 16.336 | 16.339 | -0.02% | 6.78 | 6.80 | -0.24% |

Test thresholds: mean within 2%, variance within 5%. The interruption tail is 5.5 s of the 20.6 s mean and
about 98% of the variance (sd about 22 s per stop): the mode-based sum (13.2 s at mid level) understates the
mean by about 35%.

### Shared geometry: planned time of a stop inside a visit

Visits carry no per-stop times, so they are reconstructed: walk legs `entryX -> stop.slot.x -> ... -> exitX`
at `walkSpeed`; the plan's handling budget `insideSec - walk` is spread over the visit's stops in
proportion to each stop's expected handling. This agrees with the plan whatever nominal handling the hook
used, provided the plan was walked at `walkSpeed`.

The L2 scan used is the one with the highest `stopIndex` (ties: latest `t`); its `t` is taken at face value
(a delayed or paper confirmation makes it later than the pick).

### M1 (rule)

For a focal visit `v` (planned presence `[arrivalTime, plannedExitTime]`) and every peer visit `u` in the
same aisle, with planned presence `[u.arrivalTime + lag, u.plannedExitTime + lag]`:

- `gap = max(0, u.start - v.plannedExitTime, v.arrivalTime - u.end)` (0 if they overlap)
- `K = exp(-gap² / (2 kernelSec²))`
- `D = 1` if `u` conflicts with `v` under the entry rule, else `sameDirWeight`
- `lag = 0` at L1; at L2 `lag = t(last scan) - plannedStopTime(that stop)`
- `score = Σ K·D`, `wait = min(capSec, secPerUnit · score)`

Approximations: symmetric in time (a peer planned to arrive just after the focal picker counts like one
just ahead); occupancy duration and the number of stops are not weighted; one lag per peer, applied to its
whole plan.

### M2 (projection)

**Roll-forward** of each peer, from its last known state:
- L1, or L2 without a usable scan: clock = `dispatchTime + plannedSetupSec`, variance `setupSd²`.
- L2 with a scan: clock = scan `t` at the completion of the scanned stop, variance 0. The visit holding
  that stop has a certain past entry (placed by the planned walk and expected handling up to the stop).
- Inside a visit: deterministic walk legs at `walkSpeed` plus each remaining stop's `expectedHandlingSec`
  mean and variance (normal approximation of the sum).
- Between visits: the plan's own corridor time `next.arrivalTime - prev.plannedExitTime` (deterministic).
- Floor at `now` (L2 only, `tuning.floorAtNow`, default on): the first unconfirmed stop is taken as not done
  by `now`, so if its projected completion is earlier, the rest of the plan is shifted to make it `now`
  (inside the aisle if the peer is in its anchor visit, else the next entry moves). This is a heuristic:
  delayed and paper confirmations reach the WMS only when the picker leaves the aisle, and an unrecorded
  move never does, so "no scan" can mean "picked, not yet confirmed". A delayed-confirm peer is then pinned
  at its first unconfirmed stop and looks late by up to its in-aisle time, which biases M2 at L2 against
  M2 at L1; since the study compares levels, run the L2 arm with the floor both on and off or state it.
- Speed factor: a persistent multiplier, so its spread grows linearly with handling since the anchor:
  `(speedSd · cumulative mean handling)²` is added to the entry variance and `(speedSd · visit handling)²` to
  the in-aisle variance; the correlation between those two is dropped.
- Result per remaining visit: entry `E ~ N(eMean, eVar)` and inside duration `D ~ N(dMean, dVar)`,
  independent. At L1, with plans built from the same expected handling, the means reproduce the plan's
  times exactly (tested).

**Wait at a focal arrival `a`.** A conflicting peer visit `j` blocks for `W_j = (E_j + D_j - a)⁺ · 1{E_j < a}`;
a peer entering after `a` is behind the focal picker. Same-direction traverse peers never block. With several
blockers the aisle opens when all have left, `W = max_j W_j`, the `W_j` independent:

`P(W_j > w) = E_D [ Φ((a - eMean)/eSd) - Φ((a + w - D - eMean)/eSd) ]⁺` (only `D > w` contributes),
the expectation over `D` by 5-point Gauss-Hermite with `D` clipped at 0 (an indicator when `eSd = 0`), and

`E[W] = ∫₀^U (1 - Π_j (1 - P(W_j > w))) dw`, trapezoid on 64 intervals, `U` = the largest `D` node.

No random draws. Peer visits that cannot be inside at `a` (`P(E < a) < 1e-12`, or exit 8 sd before `a`) are
skipped.

Approximations, all stated: normal sums for a right-skewed handling time; 5-node quadrature on `D` (so the
tail of a single long interruption is coarse); independence of blockers and of `E` and `D`; `max` of
blockers instead of a busy period (see below); peers' own waits are zero in the projection (no peer-peer
interaction); walking at nominal speed with no crowd slowdown; absence of a scan used only through the
floor at `now`, and not at all at L1; **the focal arrival time is treated as exact**, although it carries
the same handling spread as a peer's (the engine passes a single planned arrival); the drop-off leg
(`onUnloadLeg`, classified inside R:9 for every candidate) counts as an occupancy of that aisle in both
predictors, although whether movement really occupies R:9 there is still unverified (design doc sec. 3):
the hook owner should confirm it or drop those visits from the peers' plans.

**Behaviour that looks odd but is intended.** While a peer's planned presence overlaps the focal arrival,
moving it earlier can raise M2's wait, because it becomes more likely to be in the aisle first. So the
monotonicity requirement is tested twice: non-increasing in the gap between planned presences (both
sides), and over the full sweep from 500 s before to 500 s after, overlap included, each predictor's wait
is single-peaked (rises to one peak, then only falls), at L1 and L2, for a return and a traverse focal visit.

**Check of M2 with spread.** One blocker, interruptions off and no speed spread (so `D` is nearly fixed),
entry sd 25 s: M2 is compared with the closed form
`E[W] = (μ'+D)[Φ(-μ'/s) - Φ((-D-μ')/s)] + s[φ((-D-μ')/s) - φ(-μ'/s)]`, `μ' = E[entry] - a`, at six focal
offsets; the largest error is 0.10 s on a 51.8 s occupancy (threshold 3%).

## Timing

`scoreCandidates` on 8 candidates x 10 aisle visits against 7 peers x 10 visits (scans at L2), building the
predictor included, 60 repetitions, one core (this machine):

| | median | p95 | visits with a wait |
|---|---|---|---|
| M1 L1 | 0.35 ms | 2.6 ms | 54/80 |
| M1 L2 | 0.23 ms | 0.7 ms | 48/80 |
| M2 L1 | 1.5 ms | 3.5 ms | 50/80 |
| M2 L2 | 1.6 ms | 3.4 ms | 38/80 |

Well under the 50 ms budget (asserted on the median).

## Test output

```
no peers / peers in other aisles: 0 from both  ok
certain conflicting occupant, remaining 58.9 s: M1 40.0 s, M2 59.1 s
same-direction traverse occupant: M1 10.0 s (conflicting 40.0 s), M2 0 s
monotone in the gap between planned presences (both sides, L1 and L2, return and opposing traverse)  ok
single peak over the full sweep, overlap included (M1 and M2, L1 and L2)  ok
M2 vs closed form, one blocker with entry sd 25 s, inside 51.8 s: max abs error 0.10 s  ok
L2 scan 120 s behind plan: M1 lag 120.000 s, M2 entry shift of the next visit 120.000 s
  focal arriving 60 s after the planned exit: L1 M1 24.3 M2 2.5 | L2 M1 40.0 M2 25.1
  L1 unchanged by any scans field  ok
purity: observation unchanged, identical input -> identical output  ok
convoy vs crossing: both predictors pick the following direction  ok
test_predictors: all checks passed
```

Tolerances: the certain occupant (L2 scan at `now`, two stops and the exit walk left) must give M2 within 5%
of the remaining occupancy (59.1 vs 58.9 s; the excess is E[(D)⁺] over E[D]). Arriving 30 s later must lower
it by 20 to 30 s (Jensen: `E[(D-30)⁺] >= E[D] - 30`). The test also asserts `waitAt` is finite and >= 0 on
every call (the engine turns NaN into 0 silently), checks determinism through `scoreCandidates`, and
includes the convoy-vs-crossing constructed case from the design (equal-length east and west walks of an
aisle a peer is traversing east; both predictors must pick east at L1 and L2).

Mutants (`node scripts/mutation/run_mutations.js --suite=test_predictors`):

```
test_predictors 0 CONTROL PASS
test_predictors 1 KILLED AssertionError [ERR_ASSERTION]: M2: a same-direction traverse occupant never blocks entry
test_predictors 2 KILLED AssertionError [ERR_ASSERTION]: the lag must move the conflict onto the focal arrival
test_predictors 2/2
```

1: M2 ignores the entry rule (every occupant blocks). 2: M1 ignores the L2 lag.

`bash scripts/verify.sh` (no `--e2e`), with the new step "waiting-time predictors M1 and M2":
`== RESULT: ALL PASS` (every step, including the webpack build and the collision gate).

## What the predictors cannot represent

- **Forklifts**: aisle locks, forklift waiters (which block picker entry even in an empty aisle), and
  forklift plans are not in the observation at all.
- **The FIFO queue at the mouth**: a picker already waiting at the same entrance ahead of the focal picker,
  and the order among several waiting entrants.
- **Busy periods**: an occupant's followers (same-direction traversers that arrive while the focal picker
  waits) can still enter and extend the occupation; M2 counts only conflicting peers inside at arrival, so
  it under-predicts long convoys and the starvation they can cause.
- **The give-way pocket**, the ease-down slowdown near a locked mouth, deadlock back-off, and the
  identity biases in arbitration (lower id first).
- **Convoy delay inside the aisle**: a follower cannot pass a picking leader (one trolley per aisle cell);
  M2 gives 0 entry wait for a same-direction traverse, and the in-aisle delay is not predicted by either
  (M1 only weights such peers by `sameDirWeight`).
- **Peers' own waits and interactions**, crowd slowdown on walking, per-picker walk factor, the trainee
  picker, park-and-walk spurs, the unload queue, the route-deviation stop swap, batch cancels, pick
  exceptions (wrong scan retry, damage, short re-search) beyond the interruption tail.
- **Peers not yet dispatched** and pickers between trips (only open trips are in the observation).
- **Scan semantics**: delayed or paper confirmations and unrecorded moves distort the L2 anchor; `t` is taken
  at face value.

## Gaps in `propagate.js` visits (not changed, reported)

- No per-stop planned time and no inside walking time on a visit. Both predictors reconstruct them from
  `entryX`, `exitX`, `stops[].stop.slot.x`, `walkSpeed` and `insideSec`. The task's observation lists the
  visits as `propagateCandidate` visits, so `entryX` and `exitX` must stay on them; the hook must build the
  peers' plans walking at `observation.walkSpeed`. A `stopTimes` array (planned completion per stop) and an
  `insideWalkSec` on each visit would remove the reconstruction.
- The hook should build the peers' plans with `expectedHandlingSec(stop, params).mean` as the nominal
  handling time; then M2 at L1 reproduces the plan's own times exactly. Any other nominal still works for
  M1 and for the per-stop reconstruction, but M2 at L1 then differs from the plan by the difference in
  handling means.
- `stop.slot.y` is the only input for the shelf-level effect; the observation builder must keep `slot`
  on stops (and may drop `cell`, which neither predictor reads).
