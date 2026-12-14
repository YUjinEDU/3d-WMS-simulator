# Dataset findings: real pick locations and operators

Until `feature/dataset-fields`, `scripts/convert_waves.py` dropped two `Picking_Wave.csv` columns:
`locations` (where each line was really picked) and `operator` (who picked the wave). This note
says what those columns show and what they mean for the simulator. Every number comes from
`node scripts/validate_dataset.js` (seeded, deterministic) unless it is marked *pandas one-off*.
`verify.sh` runs that script and writes the full output to `scripts/e2e/out/verify/dataset.log`.
**Inferred** marks an interpretation the data does not prove.

## 1. Data format change (`data/waves.json`)

Indices 0 to 3 of each wave entry are unchanged. `Replay.js`, `WarehouseSim.releaseNextWave` and
`wms/mapping.js` only read those. Two fields are appended, and a `waveFields` key documents the
layout:

| index | content | decode |
|---|---|---|
| 0-3 | `waveId, date, skuIdx[], orders[[orderNumber,qty]]` | unchanged |
| 4 | `locOrd[]`, parallel to `skuIdx[]`, in file row order | `locs[skuLocs[skuIdx[i]][locOrd[i]]]` |
| 5 | `operatorRuns[[opIdx, lines]]`, run-length encoded in row order | `operators[opIdx]`; the runs sum to the line count |

`skuLocs[sku]` lists every real location the SKU was picked from, most-picked first. This
"observed slotting" table is useful in its own right (see 5.1). `locs` (1,221 ids) and `operators`
(22 names) are sorted by line count.

Size (measured):

| file | before | after | change |
|---|---|---|---|
| `data/waves.json` = `dist/waves.json`, raw | 1,780,556 B | 2,412,767 B | +632,211 B (+35.5%) |
| same, gzip | 425,027 B | 563,842 B | +138,815 B (+32.7%) |
| `dist/app.js` (webpack bundle) | 982,030 B | 982,030 B | 0 (waves.json is fetched at runtime and copied by CopyPlugin, not bundled) |

A plain index into `locs` would have added +875,818 B raw (+254,771 B gzip, Node zlib). The per-SKU
ordinal cuts that by 28% raw and about 47% gzip (Node zlib: +135,735 B). Run-length encoding the plain index was larger than either.

Invariants asserted by `validate_dataset.js`:
- 215,192 lines, equal to `pickLines`, `footwear.report.pickLines` and Σ`demand`;
- every line has a location and an operator;
- per-location line counts equal `footwear.locations[].picks`;
- unmapped lines equal `pickLines − Σpicks`, the same formula `Manager.js` and `mock-server.js` use;
- the unmapped id set equals `footwear.report.pickLocationsWithoutCoordinates`.

## 2. (a) Do real locations match the storage-strategy files?

1,199 of the 1,221 real locations have CAD coordinates. The other 23,609 lines (11.0%) are
unmapped. 22,979 of them are at `RC-01`, which is also the label of a navigation support point.
It is deliberately **not** resolved to that point. Its lines sit mostly mid-wave (20,764 middle,
1,326 first, 885 last), so it is a real pick location (a floor or bulk position, **inferred**),
not a start or end staging marker.

The match below asks whether the strategy file stores this SKU (reference and size) at the line's
real location:

| strategy | exact SKU@loc, all lines | exact, mapped lines | same reference, any size | shuffled-location baseline |
|---|---|---|---|---|
| RANDOM | 16.1% | **18.1%** | 20.6% | 0.17% |
| CLASS-BASED | 0.6% | 0.6% | 9.3% | 0.45% |
| DEDICATED | 0.0% | 0.0% | 2.6% | 0.10% |
| HYBRID | 2.4% | 2.7% | 19.4% | 1.23% |

Only 19.8% of mapped lines match at least one strategy.

RANDOM exact match by month (mapped lines): Jan 67.9%, Feb 20.0%, then 11 to 14% through October.
A daily *pandas one-off* shows 54 to 80% every day until 2023-01-30, then a step down to 43% on
01-31 and about 25 to 33% in early February.

Implications:
- **None of the four strategies is the real slotting.** CLASS-BASED and DEDICATED are at chance
  level, and HYBRID is only about twice chance (2.7% against 1.23%). They are synthetic what-if slottings, as the data article describes, not
  recordings.
- RANDOM_Storage.csv is about **100 times chance**. It is most likely a snapshot of the real
  stock taken around January 2023, before a re-slot or stock turnover early in February
  (**inferred**: the step change, not a gradual decay, points to an event).
- Real slotting is dynamic:
  - a SKU is picked from a median of 5 distinct locations over the 10 months (mean 7.1, max 61);
  - a location serves a median of 5 distinct SKUs (p75 19, max 108);
  - 309 of 1,199 locations exceed the 18 cells the strategy files allow.

  No static 18-cell table can represent the whole period.
- Levels: L1 49.5%, L2 50.5%, L3 and L4 0.0%. This confirms the simulator's rule that only
  levels 1-2 are pick faces.

## 3. (b) Is the row order a real pick sequence?

Test. Take every wave with at least 4 distinct mapped stops: 7,719 of 9,707 waves. Unmapped stops
are dropped from every ordering, and repeated rows of a location collapse to its first visit
(only 2.3% of waves revisit a location after leaving it). Each ordering is scored as a closed
tour from I/O (CC-08) on the aisle graph: horizontal picking aisles joined by the LC, CC and RC
cross-aisles. The metric reproduces `planWaveRoute`'s own polyline to the metre (1,284.9 km), so
the comparison is like for like.

| ordering | total | × router |
|---|---|---|
| router (`routing.js planWaveRoute`) | 1,284.9 km | **1.000** |
| file row order | 1,476.1 km | **1.149** |
| sorted by location code | 1,520.7 km | 1.184 |
| random order (mean of 20 per wave) | about 2,582 km | 2.009 |

Further results:
- Normalised score (random − file) / (random − router) = **0.85**.
- Per wave, file/router has a median of 1.10 (p25 1.03, p75 1.21). The file order is shorter than
  the router in 17.7% of waves and shorter than the random mean in 98.4%. For the median wave,
  none of the 20 random orders beats the file.
- The file order is **not** a fixed location sort. The relative order of a location pair agrees
  with its majority direction in 71.3% of observations: random gives 67.4%, the router 91.7%. In
  65% of repeated pairs the order flips at least once. Only 170 + 663 of 8,221 waves are exactly
  sorted by location code (*pandas one-off*).
- The file order is not the router's sequence either. The mean |Kendall τ| against router order
  is 0.37, against 0.19 for random orders.
- The file order is not the Customer_Order line order (the file order of its rows, `orderToCollect`
  within an order). After normalising Customer_Order sizes written without the decimal point
  ("105" → 10.5), the SKU sequences agree in 1,424 of 9,707 waves (*pandas one-off*).

What this supports:
- The row order is a **travel-efficient sequence**, far from random and within about 15% of our
  router.
- Distance alone cannot separate a walked path from a location-grouped listing: a plain
  location-code sort scores 1.184, close to the file's 1.149. Only the precedence test and the
  exact-sort count show that the file is not such a sort.
- It was not destroyed by the dataset's anonymisation or randomisation.
- It is neither a static WMS sort key nor the same heuristic as our router.
- This is consistent with the article's statement (p. 11) that "the system logs the sequence in
  which each item is picked".

What cannot be concluded:
- Without per-line timestamps, a **planned** pick list cannot be told apart from the **executed**
  walk. The article's UML has a `waveTime` attribute, but no CSV ships it.
- Real walking distance, speed and deviations are unknown. The tour lengths assume shortest paths
  between consecutive stops.
- The generator is unknown: the WMS, a picker's own choice, or the related IEEE Access 2024
  optimisation study (**inferred** candidates only).
- 11% of lines (RC-01 and others) have no coordinates, so every tour above leaves them out.

## 4. (c) Operators

| statistic | value |
|---|---|
| distinct operators | 22 (13 active on ≥ 20 days) |
| operators per wave | 1 in 9,619 waves, 2 in 87, 3 in 1 |
| days (order `creationDate`, the release day) | 178 days, 2023-01-05 to 2023-10-19 |
| operators per day | median 7 (p25 5, p75 8, max 11, mean 6.6) |
| effective operators per day (1/HHI of line share) | median 4.8 (p25 3.8, p75 5.6, max 7.8) |
| lines per day | median 1,005 (p25 521, p75 1,652, max 5,854) |
| lines per operator-day | median 119 (p25 48, p75 261, max 2,151), CV 1.02 |
| waves per operator-day | median 6 (p25 2, p75 12, max 92) |
| operator-days above one shift (8 h × 85 lines/h = 680 lines) | 26 of 1,167, holding 10.6% of all lines |
| mean lines/day of the 13 regular operators | 103 to 251, median 199, CV 0.22 |

Waves have 1 to 30 lines (median 24). 74 waves exceed the 27-item trolley limit stated in the
article. `routing.batchStops` already splits these into several trips.

**Time fields.** The only one is `Customer_Order.creationDate`. It has minute resolution, one value
per wave, and only 755 distinct values for 9,707 waves (median 4 distinct minutes a day,
heavily clustered; the busiest minutes are 07:14 to 07:38). It is a wave or order creation time, not a pick time, so the
day is the only usable time key, and "day" above means the release day.

The release day is **not** always the pick day. 26 operator-days carry more lines than one person
can pick in a shift: up to 2,151 lines and 92 waves. So either some release days are picked over
several days, or `operator` is the assignee rather than the hands-on picker (**inferred**; the data
cannot separate the two). Per-day operator counts are therefore per release day, and are biased in
an unknown direction. Per-line, per-wave or per-shift durations cannot be derived. In a *pandas one-off*,
the Customer_Order operator agrees with the Picking_Wave operator for 99.87% of waves.

Implications:
- **pickerCount.**
  - A release day typically names 5 to 8 operators (max 11). Its lines are concentrated on about
    4 to 6 of them (1/HHI). That is a concentration measure, not hours worked or FTEs.
  - The simulator's 1 to 8 range covers the typical day but not the peak. Treat these numbers as
    an indication of the picker count, not a calibration: the day key is the release day, and
    operators may work different hours.
- **Speed variance is not measurable from this dataset.** Lines per operator-day mixes speed, hours
  worked, assignment policy and wave mix.
  - The 0.22 CV across regular operators is workload dispersion, not a speed spread. Do not use it
    to calibrate `pickerSpeedSd`, which stays on its literature source (Batt & Gallino 2018).
  - The data does support per-operator identity: who picks which wave, and the share of work.

## 5. Proposed simulator changes (not implemented)

Owners of `WarehouseSim.js`, `Picking.js`, `TrafficGrid.js` and `parameters.js` should review
these. Line numbers are as of `adbe66c`.

### 5.1 "Real locations" replay mode
- Add a pure decoder `src/core/footwear/realLines.js`:
  - `decodeWave(wavesData, wave)` returns `[{ sku, loc, operator }]` in row order, using
    `locs[skuLocs[sku][wave[4][i]]]` and the expanded `wave[5]` runs;
  - `validate_dataset.js` has the reference decode loop.
- `WarehouseSim.releaseNextWave` (`WarehouseSim.js:609`) builds stops from `reserveFace(key)` at
  lines 647 and 672. Under a `realLocations` option, build each stop from the line's real
  location instead.
  - Look up `layout.locs` by id: `{ loc, slot: { x: loc.sx, y }, aisleZ: T.z(loc.aisleY) }`.
  - Skip inventory reservation, because real stock is unknown. Later picker code reads
    `stop.cell` (for example the replenishment look-ahead at `WarehouseSim.js:1498`, and the pick
    confirmation in `stepPickers`). A stop without a reserved cell needs a synthetic cell or a
    guard at those sites.
  - Count unmapped lines (11%, mostly RC-01) as `unmappedLines`, not as shortages.
- Optionally keep the file row order, so stops are visited in the real sequence. To do that,
  bypass the reordering in `planWaveRoute` at `WarehouseSim.js:1049`: route each consecutive leg
  on the same aisle graph instead.
  - The KPI to compare is then planned distance, real against router. The expected ratio is about
    1.15.
- An inventory-backed variant needs an observed slotting rather than a strategy file. RANDOM
  matches at most 18%, and drops to about 12% after January.
  - Add `strategies.OBSERVED_<month>` in `scripts/convert_footwear.py` from
    `skuLocs`/per-month line locations, capped at 18 cells by frequency.
  - `buildHeadlessLayout(data, strategyName)` (`layoutData.js:14`) and `createInventory`
    (`inventory.js:8`) then work unchanged.
- Browser: `Replay.js:62` passes `waves` through already. Only a mode selector is needed.

### 5.2 Real picker count per day
- Add a `--date YYYY-MM-DD` / `--real-pickers` option to `scripts/sim_headless.js`. It filters
  `waves` to that date (as `wms/mapping.buildSeed` already does with `opts.date`) and sets
  `pickerCount` to that day's distinct operator count.
- The clamp to 8 appears in four places: `WarehouseSim.js:135` and `:231`, `Replay.js:245`, and
  `sim_headless.js:21`. The picker pool is fixed at 8 in `WarehouseSim.js:284`.
  Raise all of them to at least 11 to cover the observed maximum, or derive the pool from the
  day's roster.
- Report the per-day comparison: real lines per day (median 1,005) against simulated lines per
  hour × pickers × assumed shift.

### 5.3 Per-operator identity, not per-operator speed
- In `WarehouseSim.stepDispatch` (`WarehouseSim.js:1003`, the picker choice at line 1038),
  prefer the picker mapped to the wave's real operator (`wave[5]`), so workload shares follow the
  data.
- Keep `speedFactor` sampling (`WarehouseSim.js:284-289`, `pickerSpeedSd` in `parameters.js`)
  literature-based. The dataset cannot calibrate it. If a timestamped release appears (the
  article's `waveTime`), fit per-operator factors then.

### 5.4 Route realism calibration
- Real sequences are about 1.15× our router on the same graph (median per wave 1.10).
  `routeDeviationProb` (the swap at `WarehouseSim.js:1052`) currently makes only a single
  adjacent swap.
- A calibration target for the realism mode is planned-distance inflation of about 10 to 15%.
  Treat it as a lower bound from a planned or listed sequence, not a measured walk. Real walks add
  detours and revisits the data cannot show (see 3).

## 6. Reproduce

```
python scripts/convert_waves.py "<dataset folder>"   # regenerates data/waves.json (needs data/footwear.json)
node scripts/validate_dataset.js [--perms 20] [--seed 7]
bash scripts/verify.sh                                # includes the step above
```
