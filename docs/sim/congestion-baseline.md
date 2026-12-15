# Congestion baseline: productivity versus picker count

> Status (2026-12-15): measured before the step 2.5 movement fixes and before picking was allowed to continue during inbound, so the dispatch pause described below no longer exists and the numbers are not current. The roadmap lists the re-measurement as owed.

Measured on main `39801a2` (before the step 2.5 movement fixes) with
`node scripts/measure_congestion_curve.js`: 4 h, seeds 9173, 1, 2, 3, 4, realism on, 4 pack stations,
2 forklifts. Loss is `1 - lines per picker shift-hour at P / the same at P = 1`, paired by seed. Shift
time is used, not active time, so waiting, stalls and idle time all count.

| Strategy | P | lines / picker-h | loss vs 1 picker % (sd) | wait % of shift | idle % of shift |
|---|---|---|---|---|---|
| CLASS-BASED | 1 | 76.7 | 0 | 0 | 1.1 |
| CLASS-BASED | 2 | 68.2 | 9.7 (11.1) | 2.4 | 7.5 |
| CLASS-BASED | 3 | 58.1 | 23.1 (12.8) | 4.4 | 16.4 |
| CLASS-BASED | 4 | 47.6 | 36.7 (11.5) | 6.3 | 20.5 |
| CLASS-BASED | 5 | 44.3 | 40.9 (13.2) | 7.3 | 24.0 |
| CLASS-BASED | 6 | 43.5 | 42.4 (7.7) | 9.3 | 25.0 |
| CLASS-BASED | 7 | 41.0 | 45.6 (9.3) | 10.8 | 27.2 |
| CLASS-BASED | 8 | 36.3 | 51.9 (8.4) | 11.4 | 31.4 |
| RANDOM | 1 | 69.2 | 0 | 0 | 0.1 |
| RANDOM | 2 | 67.8 | 1.6 (5.8) | 2.5 | 0.1 |
| RANDOM | 3 | 66.0 | 4.0 (5.8) | 3.8 | 0.1 |
| RANDOM | 4 | 59.7 | 13.4 (4.3) | 6.3 | 0.1 |
| RANDOM | 5 | 59.9 | 12.7 (7.7) | 7.5 | 0.1 |
| RANDOM | 6 | 60.1 | 12.5 (6.6) | 8.3 | 0.1 |
| RANDOM | 7 | 59.6 | 13.2 (7.2) | 9.5 | 0.1 |
| RANDOM | 8 | 56.0 | 18.4 (7.4) | 12.0 | 0.1 |

## What the table says

1. **Most of the CLASS-BASED loss is not congestion. It is pickers standing idle while dispatch is
   paused for inbound.** "Idle" is shift time in which a picker has no trip at all. It reaches 31% at
   8 pickers under CLASS-BASED and stays at 0.1% under RANDOM, while waiting (blocked by another agent)
   is the same in both, about 11 to 12% at 8 pickers.
   Checked directly (CLASS-BASED, 4 h): the dispatch pause (`hasPendingUrgentFacePutaway()` or
   `pendingBetweenWaveReceipt`) is active for 39.5% of the run at 8 pickers with seed 9173, 50.4% with
   seed 1, and 16.2% at 4 pickers; 100% of idle picker time falls inside it. The receipts behind those
   pauses are tiny: 28 to 103 pairs in 2 to 4 trucks. Most of the pause is `pendingBetweenWaveReceipt`,
   which holds wave release until every picker has finished so that the truck can start. RANDOM has no
   receipts in 4 h (no face-only SKUs run short), so it has no pause.
2. **The loss that is congestion is about 13 to 18% at 4 to 8 pickers** (RANDOM, where nothing else
   interferes), and 2 to 4% at 2 to 3 pickers. The literature review quotes about 4 to 10% for
   typical narrow-aisle systems at 2 to 5 pickers and an average of 31% over a wide parameter grid, so
   this range is not out of line. It still contains the movement defects that step 2.5 removes.
3. The earlier statement "about 35% lower productivity at 8 pickers" compared active-time rates under
   CLASS-BASED and so mixed the two effects. Use this table instead.
4. Every single-picker run shows a no-pick gap of about 1,200 s. That is the 15-minute rest break plus
   the walk back, not a stall.

## Consequences

- "Picking continues during inbound" (decided 2026-12-15) must be implemented before any congestion
  experiment on CLASS-BASED slotting; until then use RANDOM, or the result measures the inbound pause.
- Re-run this script after each step 2.5 task and after the inbound change. The before/after of the
  RANDOM rows is the measure of how much congestion was a movement artefact.
