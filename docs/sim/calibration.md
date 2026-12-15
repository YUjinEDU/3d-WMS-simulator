# Phase 7A Calibration Against Independent Measured Data

This document records the Phase 7A empirical calibration of `src/core/sim/parameters.js`, the quantile-based validation added to `scripts/sim_headless.js` and `scripts/test_congestion.js`, the Task Interleaving forklift element-time decomposition, and the THÖR pedestrian movement validator (`scripts/validate_movement.js`).

> **Data-honesty & licensing note:** External datasets were inspected read-only outside the repository and are **never committed** here. SmartWMS (`picking_items_data.csv`, no explicit licence) is used strictly as a **distribution-shape** reference (`p95/p50 ≈ 8.9`), never for absolute pick times. Every parameter below carries an explicit source grade (`A` peer-reviewed paper, `B` vendor/dataset empirical benchmark, `B-` small-sample empirical observation, `C` rule of thumb / derived assumption).

---

## 1. Pick-Time Right Tail Calibration (SmartWMS + DaRA + Leroy 2025)

### Why the baseline failed shape validation
Previously, `samplePickComponents()` summed three bounded triangular distributions (`search + touch + scan`) with no interruption process. Across 5,000 draws, its distribution was nearly symmetric (`p50 = 17.37 s`, `p95 = 21.35 s`, **`p95/p50 = 1.23`**), and even inside a full 4-hour `WarehouseSim` run with 1–8 pickers, single-picker inter-pick intervals had **`p90/p50 = 1.80`** and **`p95/p50 = 2.05`** — far flatter than empirical warehouse pick-time distributions:

- **DaRA (`WMS__movement_data.csv`, CC BY-NC 4.0, 270 picks, 18 pickers, 3 concurrent in lab):** inter-pick interval `p10 / p50 / p90 = 20 / 35 / 95 s` → **`p90/p50 = 2.71`** (clean lab lower bound).
- **SmartWMS (`picking_items_data.csv`, 68,187 rows, shape only):** task time `p5 / p50 / p95 = 11 / 29 / 258 s`, mean `71 s` → **`p95/p50 = 8.9`** (real operations upper bound; includes informal pauses/breaks).
- **Leroy et al. 2025 PhD (UHasselt, >500 pickers):** confirms pronounced right-skewed pick-time tails alongside ~5% tour route deviations.

### Parameter changes in `src/core/sim/parameters.js`

| Parameter | Old | New | Range | Unit | Grade | Source / Rationale |
|---|---:|---:|---|---|---|---|
| `searchTime` | `9.5` | `6.2` | `[3.0, 15.0]` | `s` | `A` | de Koster 2007 (~20% share); Batt & Gallino 2018. Re-centred within `[3, 15]` s so adding the explicit interruption tail keeps mean `lines/h` inside `60–120 lines/h`. |
| `interruptionProb` | *(none)* | `0.095` | `[0.05, 0.18]` | `prob` | `B` | Per-line probability of a right-tail interruption (bin re-search, size confusion, radio/coworker check). Shape calibrated between DaRA (`p90/p50 ≈ 2.71`) and SmartWMS (`p95/p50 ≈ 8.9`). |
| `interruptionMedian` | *(none)* | `44` | `[25, 90]` | `s` | `C` | Median duration of a clipped lognormal single-line interruption. |
| `interruptionSigma` | *(none)* | `0.76` | `[0.45, 0.95]` | `log-sd` | `C` | Lognormal dispersion shaping the heavy right tail without multi-hour shift-break artifacts. |
| `interruptionMax` | *(none)* | `260` | `[120, 360]` | `s` | `C` | Upper clip for a single-line operational interruption (scheduled shift breaks are modelled separately). |

`samplePickComponents(rng, slotY, params, speedFactor)` now returns `{ search, touch, scan, interruption, total }`. With `realism.enabled = false`, `interruption = 0`, preserving the ideal baseline.

### Component-level impact (`samplePickComponents`, `n = 5,000`)

| Metric | Before (Baseline) | After (Phase 7A) |
|---|---:|---:|
| `p5` (s) | 12.98 | 12.38 |
| `p50` (s) | 17.37 | 16.21 |
| `p90` (s) | 20.53 | 22.64 |
| `p95` (s) | 21.35 | 56.37 |
| `mean` (s) | 17.28 | 21.54 |
| `p90 / p50` | 1.18 | 1.40 |
| `p95 / p50` | **1.23** | **3.48** |

### Full 4-hour `WarehouseSim` Before vs After (`CLASS-BASED`, CAD layout, `seed = 9173`, `4 PK + 2 FL`)

Inter-pick time is measured passively via `attachPickTimeCollector(sim)` (elapsed time between consecutive completed lines by the same picker within a wave, matching DaRA's inter-pick definition). Bin-handle time is `p.pickDuration` at completion.

| Pickers | Phase | `lines/h` | `wait %` | `blk` | Inter-pick `p5 / p50 / p90 / p95` (s) | Inter-pick `p90/p50` | Inter-pick `p95/p50` | Handle `p95/p50` |
|---|---|---:|---:|---:|---|---:|---:|---:|
| **1P** | Before | 119.7 | 0.0% | 0 | `13.50 / 19.00 / 34.25 / 39.00` | 1.80 | 2.05 | 1.25 |
| **1P** | **After** | **104.7** | **0.0%** | **0** | **`12.25 / 19.38 / 45.90 / 63.46`** | **2.37** | **3.28** | **3.71** |
| **3P** | Before | 104.1 | 5.2% | 45 | `13.25 / 21.00 / 42.25 / 49.50` | 2.01 | 2.36 | 1.35 |
| **3P** | **After** | **95.0** | **6.0%** | **43** | **`12.50 / 21.00 / 51.20 / 73.71`** | **2.44** | **3.51** | **3.49** |
| **6P** | Before | 85.6 | 15.2% | 238 | `13.50 / 23.00 / 53.75 / 80.75` | 2.34 | 3.51 | 1.67 |
| **6P** | **After** | **76.1** | **17.5%** | **189** | **`13.00 / 23.50 / 73.20 / 111.95`** | **3.11** | **4.76** | **3.39** |
| **8P** | Before | 75.5 | 19.6% | 376 | `13.50 / 25.00 / 60.00 / 96.00` | 2.40 | 3.84 | 1.74 |
| **8P** | **After** | **64.8** | **24.2%** | **336** | **`12.75 / 24.75 / 83.10 / 148.83`** | **3.36** | **6.01** | **3.29** |
| *Ref: DaRA* | *Lab (3P)* | — | — | — | *`p10=20 / p50=35 / p90=95`* | *2.71* | — | — |
| *Ref: SmartWMS* | *Ops (shape)* | — | — | — | *`p5=11 / p50=29 / p95=258`* | — | *8.90* | — |

**Key outcomes:**
- Mean productivity stays inside the research range (`60–120 lines/h`) across every staffing level (`64.8–104.7 lines/h`), with 6P (`76.1 lines/h`) landing directly inside Batt & Gallino's `72–84 lines/h` benchmark.
- Inter-pick right-tail ratios scale monotonically with congestion from `p95/p50 = 3.28` (`1P`) to `6.01` (`8P`), bridging cleanly between DaRA's lab lower bound (`p90/p50 = 2.71`, exceeded at `6P/8P` with `3.11/3.36`) and SmartWMS's operational shape upper bound (`p95/p50 = 8.9`).
- `ordersPacked <= ordersPicked` and `ordersShipped <= ordersPacked` hold across all runs (e.g. 6P 4h: `picked=177`, `packed=172`, `shipped=160`).
- **Inventory Record Accuracy (IRA) vs literature:** on the 4-hour 6P run, record-level IRA is **`recordAccuracyPct = 99.45%`** (`227` drifted SKU-location records out of `41,256`, `unitAccuracyPct = 99.74%`), above the only verified public target we hold, a 98% cycle-count goal (TechTarget, grade B; see dc-process-research.md). Note: the WERC figures in dc-process-research.md are **per-order picking accuracy**, not record-level IRA, and DeHoratius & Raman (2008) report far lower retail record accuracy, so 99.45% is an optimistic C-grade setting, not a validated value. The bay roll-up `locationAccuracyPct = 90.75%` (`212` of `2,292` 18-cell bays) reflects rolling up 18 SKU-location records per bay (`0.9945^18 ≈ 90.5%`) and should not be compared directly to literature record-level IRA.
- `scripts/test_congestion.js` now enforces median (`14–32 s`), `p90/p50` (`[2.0, 6.5]`, `>= 2.7` for `>= 6P`), `p95/p50` (`[2.8, 10.0]`, `>= 4.0` for `>= 6P`), and bin-handle `p95/p50` (`[2.5, 8.0]`) assertions alongside mean `lines/h`. A new mutant in `scripts/mutation/run_mutations.js` strips `rng() < params.interruptionProb` → `false` and is killed immediately (`28/28` mutants killed).

---

## 2. Forklift Element Times (Task Interleaving, Zenodo 21469786, MIT)

### Element-level decomposition (`parameters.js`, grade `B-`)
Previously, `putawayCycleTime` was a single monolithic grade-C constant (`330 s/pallet`, range `[240, 480]`). We split it into empirical element parameters derived from `sim_interleaving.py` in the Task Interleaving dataset (Zenodo `21469786`, MIT licence — 10-cycle stopwatch study of reach-truck put-away, graded **`B-`** for small sample size):

| Parameter | Old | New | Range | Unit | Grade | Source (`sim_interleaving.py`) |
|---|---:|---:|---|---|---|---|
| `forkliftPickupPallet` | *(bundled)* | `9.6` | `[7.2, 12.0]` | `s` | `B-` | `Tri(0.12, 0.16, 0.20) min` |
| `forkliftRfScan` | *(bundled)* | `10.2` | `[8.4, 12.6]` | `s` | `B-` | `Tri(0.14, 0.17, 0.21) min` |
| `forkliftLiftTime` | *(bundled)* | `14.7` | `[8.4, 19.8]` | `s` | `B-` | Mean of pallet 1 (`12.0 s`) & pallet 2 (`17.4 s`) rack lifts |
| `forkliftStorePallet` | *(bundled)* | `11.7` | `[6.6, 16.2]` | `s` | `B-` | Mean of pallet 1 (`9.0 s`) & pallet 2 (`14.4 s`) rack placement |
| `forkliftLowerTime` | *(bundled)* | `11.4` | `[8.4, 18.0]` | `s` | `B-` | `Tri(0.14, 0.19, 0.30) min` fork lowering |
| `forkliftTravelSpeed` | *(bundled)* | `1.65` | `[1.30, 2.40]` | `m/s` | `B-` | `99.2 m/min = 1.65 m/s` (48.1 m in 0.48 min) |
| `narrowAisleAdjustFactor` | *(none)* | `1.50` | `[1.10, 2.20]` | `x` | `C` | Explicit penalty from 2-pallet wide-aisle RT to 1.47 m narrow-aisle 4-level (6.1 m) single-pallet order picker |
| `putawayCycleTime` | `330` `[240–480]` | **`195`** | **`[110, 360]`** | `s/pallet` | `C` | Derived via `computePutawayCycleRef()` (`130.3 s × 1.50 = 195.5 s`); widened sensitivity range reflects source disagreement |

### Reconciling `~110 s/pallet` vs `330 s/pallet`
In `sim_interleaving.py`, a reach truck moves **two pallets per cycle** in wider aisles: `94.8 s` total handling (`47.4 s/pallet`) + `127.2 s` round-trip travel over `~210 m` (`63.6 s/pallet`) = **`~111 s/pallet`**. Our footwear warehouse operates **single-pallet narrow-aisle order pickers** (`1.00 m` vehicle width inside `1.47 m` clear aisles) servicing 4-level (`6.1 m` top / `4.42 m` beam 4) reserve bays with strict aisle-lock clearance against pickers:

- Base single-pallet element sum (`computePutawayCycleRef`, `120 m` round-trip at `1.65 m/s`): `57.6 s` handling + `72.7 s` travel = **`130.3 s/pallet`**.
- Applying `narrowAisleAdjustFactor = 1.50` (slow narrow-aisle entry/exit, 4-level elevation alignment, and aisle-lock clearance): **`195.5 s/pallet`**.
- Because the two sources disagree materially (`110 s/pallet` empirical RT vs `240–480 s/pallet` DC-research rule of thumb), `putawayCycleTime` is flagged for **sensitivity analysis** across `[110, 360] s/pallet` rather than treated as a tight point estimate.

### Task-Hold Dispatch Rule Proposal (for future `WarehouseSim.stepForklifts` integration)
*(Not implemented in `WarehouseSim.stepForklifts` in Phase 7A to avoid colliding with the parallel movement branch.)*

In `sim_interleaving.py`, the case warehouse achieves an observed **61.2% task-interleaving ratio** by holding non-urgent pick/replenishment dispatches briefly so a reach truck finishing a put-away can pick up a nearby replenishment on its return leg:
1. Add `replenishHoldSec` (default `120 s`, sensitivity range `[0, 600] s`, grade `B-` from `pick_hold_min = 2.0 min`).
2. When a narrow-aisle vehicle is **idle at home/staging**, it only claims a planned replenishment task if `simTime - task.enqueuedAt >= replenishHoldSec` (or if `task.urgent === true` for an emergency stockout).
3. When a vehicle **just finished a put-away** in the rack zone, it immediately claims the nearest waiting replenishment task (regardless of age) before returning deadhead to staging.
4. Track KPI `interleaveRatioPct = interleavedTrips / totalForkliftTrips` and compare against the `~61%` reference.

---

## 3. Empirical Pedestrian Movement Validation (THÖR, Zenodo 3382145, CC BY 4.0)

`scripts/validate_movement.js` parses external THÖR optical motion-capture trajectories (`Exp_*_run_*.tsv`, 100 Hz Qualisys downsampled to 10 Hz, multi-marker helmet centroids in metres, occlusion jumps `> 3.0 m/s` filtered) and exits `0` with download instructions if no external THÖR files are present.

Because `src/core/sim/movement/` is not merged on `main` yet, `validate_movement.js` reports the current `TrafficGrid.computeOpenAvoidance` open-room baseline in the THÖR room footprint (`8.4 m × 18.8 m`, 9 agents, 300 s @ 10 Hz, `seed = 9173`) side by side with two independent THÖR recordings:

| Metric | THÖR `Exp_1_run_1.tsv` (9 helmets, 338.9 s) | THÖR `Exp_2_run_2.tsv` (9 helmets, 157.2 s) | Current `TrafficGrid.computeOpenAvoidance` (9 agents, 300 s) | Gap / Observation |
|---|---|---|---|---|
| **Walking speed** (`v > 0.3 m/s`) `p5 / p50 / p95` (mean) | `0.45 / 0.97 / 1.27` (`0.94 m/s`) | `0.47 / 1.03 / 1.32` (`0.99 m/s`) | `0.30 / 0.82 / 1.14` (`0.72 m/s`) | Current open-area slowdown drags `p5` to `0.30 m/s` and median `16–20%` below THÖR unloaded walkers. |
| **Passing min separation** (`d < 3 m`) `min / p5 / p50 / p95` | `0.36 / 0.54 / 1.28 / 2.87 m` (`n = 181`) | `0.43 / 0.52 / 1.53 / 2.76 m` (`n = 83`) | `0.47 / 0.71 / 1.61 / 2.82 m` (`n = 263`) | Current `p5 = 0.71 m` is `~0.18 m` wider than THÖR (`0.52–0.54 m`); conservative for trolley-pushing, slightly wide for unloaded walkers. |
| **Path efficiency** (`>= 2 m` bouts) `p5 / p50 / p95` (mean) | `0.83 / 0.97 / 0.99` (`0.95`, `n = 109`) | `0.85 / 0.97 / 0.99` (`0.95`, `n = 52`) | `0.96 / 0.99 / 1.00` (`0.99`, `n = 213`) | Current paths are **too straight** (`p5 = 0.96` vs `0.83–0.85`): agents brake late instead of curving proactively around oncoming pedestrians. |

### Suggested parameter ranges for `src/core/sim/movement/` *(report only — no movement code tuned in Phase 7A)*
1. **Unloaded vs trolley desired speed:** keep `walkSpeedTrolley = 1.02 m/s` (`[1.0, 1.4]`) when pushing a trolley, and allow unloaded walkers (e.g., walking without cart / returning to I/O) `1.05–1.30 m/s` (`p50 ~ 1.0 m/s`, `p95 ~ 1.3 m/s`) with gentler crowd damping so `p5` moving speed stays `>= 0.45 m/s` rather than collapsing to `0.30 m/s`.
2. **Personal clearance radius:** target `0.52–0.60 m` `p5` centre-to-centre passing separation for unloaded pedestrians (body radius `~0.26–0.30 m`) and `0.70–0.85 m` when pushing a `0.60 m` wide trolley, preserving a strict `>= 0.40 m` non-overlap floor.
3. **Proactive lateral steering look-ahead:** start tangential/ORCA sidestepping at `2.0–3.0 m` time-to-collision instead of braking at `< 1.0 m`, which should bring path efficiency `p5` from `0.96` into the empirical THÖR band **`0.82–0.88`** (`mean ~0.95`).

---

## 4. Still Grade C — Treat as Sensitivity Range

The following parameters in `src/core/sim/parameters.js` have **no public event-level warehouse telemetry** in the surveyed datasets (SmartWMS, DaRA, Task Interleaving, THÖR, or peer-reviewed PDFs in `docs/sim/dc-process-research.md`). They remain **grade `C`** and should be varied across their documented ranges in any sensitivity analysis:

| Parameter | Default | Sensitivity Range | Unit | Why Still Grade C |
|---|---:|---|---|---|
| `touchTimeLow` / `touchTimeHigh` | `4.8` / `5.2` | `[3.8, 6.0]` / `[4.0, 6.5]` | `s` | Ergonomic crouch/overhead multipliers over Cleverence mid-level baseline; no public footwear bin-height timing log. |
| `unloadPerTote` | `6.5` | `[4.0, 12.0]` | `s/tote` | Derived manual tote-transfer time at packing stations. |
| `interruptionMedian` / `Sigma` / `Max` | `44` / `0.76` / `260` | `[25, 90]` / `[0.45, 0.95]` / `[120, 360]` | `s` / `log-sd` / `s` | Tail shape matches SmartWMS/DaRA ratios, but decomposition of interruptions vs informal breaks is unobserved. |
| `unrecordedMoveProb` | `0.008` | `[0.0, 0.05]` | `prob` | Physical-vs-WMS drift mechanism; no verified public source gives per-move skip rates; the resulting record-level IRA (`recordAccuracyPct` = 99.45%) sits above the 98% cycle-count goal (TechTarget, B). Treat as a sensitivity range. |
| `wrongScanProb` | `0.025` | `[0.0, 0.10]` | `prob` | Handheld scan-retry rate (Sentry HTTP 400); varies widely by barcode print quality and scanner hardware. |
| `batchConfirmProb` | `0.14` | `[0.0, 0.40]` | `prob` | Aisle-end delayed batch confirmation behaviour; site-culture dependent. |
| `paperFallbackProb` | `0.035` | `[0.0, 0.15]` | `prob` | RF/battery outage rate; hardware/Wi-Fi dependent. |
| `damageProb` | `0.008` | `[0.005, 0.02]` | `prob` | Outer-carton damage estimate from DC research Sec. 1. |
| `shortHandlingDelay` | `210` | `[180, 600]` | `s` | Re-search + supervisor verification delay (3–10 min rule of thumb); no public short-resolution timestamps. |
| `radioResponseDelay` | `60` | `[30, 180]` | `s` | Radio/supervisor response latency (0.5–3 min rule of thumb). |
| `emergencyReplenishEta` | `480` | `[300, 900]` | `s` | Emergency reach-truck dispatch ETA (5–15 min rule of thumb). |
| `narrowAisleAdjustFactor` / `putawayCycleTime` | `1.50` / `195` | `[1.10, 2.20]` / `[110, 360]` | `x` / `s/plt` | Bridges 2-pallet wide-aisle RT (`~110 s`, grade `B-`) to 1.47 m 4-level narrow-aisle order picker (`330 s` DC estimate). |
| `asnMismatchProb` / `truckLateProb` | `0.035` / `0.30` | `[0.02, 0.05]` / `[0.20, 0.40]` | `prob` | Inbound exception rates from DC research Sec. 1; carrier/supplier dependent. |
| `ecomMaxLines` | `3` | `[1, 6]` | `lines` | Inferred omnichannel split on real `Customer_Order.csv` line counts (not an explicit dataset column). |
| `packTimeRework` | `150` | `[120, 180]` | `s/order` | Packing verify-error rework time (2–3 min rule of thumb). |
| `palletWrapTime` | `120` | `[60, 180]` | `s/pallet` | Manual/semi-auto pallet build & stretch-wrap estimate (1–3 min). |
| `trolleyPoolSize` / `packStationsCount` / `parcelCageCapacity` | `8` / `4` / `12` | `[4, 12]` / `[1, 8]` / `[8, 24]` | units | Site equipment & staffing assumptions (UI-configurable). |
| `vehicleBatteryLowPct` / `vehicleChargeRatePerMin` | `25` / `3.5` | `[15, 35]` / `[2.0, 5.0]` | `%` / `%/min` | Opportunity-charging threshold & charger rate assumptions. |
| `supplyCartonsInit` / `supplyPalletsInit` | `120` / `20` | `[40, 300]` / `[8, 50]` | units | Initial floor consumables buffer assumptions. |

## 5. Parameter Wiring Fixes (2026-12-14)

Several sourced parameters in `PARAMETER_SPECS` did not drive the process they describe: a hard-coded constant shadowed them, or nothing read them. `scripts/test_calibration.js` now observes each process in a 4 h, 3-picker run (seed 9173) and checks that its pace follows the parameter. `scripts/mutation/run_mutations.js` restores each old constant as a mutant; all 7 are killed.

| Parameter | Before (what the sim actually did) | Now |
|---|---|---|
| `forkliftTravelSpeed` 1.65 m/s (B-) | `FORKLIFT_SPEED = 2.4` m/s constant; dock-to-stock about 45% optimistic | Forklift travel uses the parameter (observed max 1.68 m/s per tick) |
| `inboundUnloadRate` 24 pallets/h (B) | `240 / rate` clamped to 4–18 s, i.e. 10 s per pallet | `3600 / rate` = 150 s per pallet |
| `palletWrapTime` 120 s (C) | Full pallet Tri(45, min(90, w), 120); partial pallet at cut-off fixed 30 s | Tri(0.5w, w, 1.5w) with w = `palletWrapTime` × max(0.5, fill). The partial-pallet scaling is inferred. |
| `trailerLoadTime` 2400 s/truck (B) | Unused; 2 s per pallet into the trailer | Per-pallet dwell `trailerLoadTime / 26`, where 26 = single-stacked 48×40 pallets in a 53 ft trailer. The jack's travel to the door is simulated on top, so the effective time is slightly longer than the source (inferred). |
| `legalBreakPer4h` 1800 s (C, Labour Standards Act) | Unused; a 900 s break about every hour, i.e. ~45 min per 4 h | 900 s breaks every `4 h × 900 / legalBreakPer4h` = 2 h (2 per 4 h) |
| `walkSpeedCrowded` 0.90 m/s (B) | Unused; crowd damping `v / (1 + 0.055 n)` | k = (`walkSpeedTrolley` / `walkSpeedCrowded` − 1) / 2, so n = 2 moving peers within 2.2 m gives `walkSpeedCrowded`. "n = 2 is crowded" is inferred. |
| `packStationsCount` 4 (C) | Unused; the constructor defaulted to 4 | The constructor default comes from the parameter |
| `utilizationTarget`, `emergencyReplenishEta` | Shown as if they were inputs | Marked `role: "benchmark"` and tagged "reference only" in the UI: nothing reads them, so compare the output with them by hand. They are relabelled, not wired. |

### Effect (4 h, seed 9173, 4 PK + 2 FL; `scripts/test_congestion.js`)

| Pickers | lines/h before → after | trips | dock-to-stock |
|---|---|---|---|
| 1P | 98.9 → 98.4 | 21 → 20 | 117 → 134 s |
| 3P | 83.8 → 85.0 | 44 → 43 | 148 → 135 s |
| 6P | 71.5 → 69.2 | 72 → 67 | 188 → 159 s |
| 8P | 66.1 → 64.1 | 79 → 77 | 178 → 160 s |

**Receiving now holds picking for a realistic time.** Dispatch still pauses while an urgent face-only receipt is unloading (unchanged policy: "never receive mid-pick"). With 150 s per pallet, a 3-pallet urgent truck now holds all pickers for about 10 min instead of about 1 min.

The 3P liveness check in `test_congestion.js` treats that hold like an all-break period: the clock pauses. Each hold must still end within `pallets × 3600 / inboundUnloadRate + 900 s` (docking and last put-away; the allowance is inferred, C), so a real inbound hang still fails.

Whether picking should continue during receiving is an open policy choice.

### Pick motion

A pick is search → interruption (if any) → reach/place (touch) → scan.
- The sim now counts time in that order.
- The grab callback fires halfway through the reach, not at 55% of the whole pick.
- The render plays each component at its own pace: label search with the head sweeping, a reach of about 4 s, then the scan pose. Previously one reach gesture was stretched over the whole pick (median 15 s, up to about 5 min with an interruption).
