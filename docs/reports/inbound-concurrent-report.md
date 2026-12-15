# Task 3a report: picking continues during inbound

> Status (2026-12-15): merged into main; "not pushed, not merged" below describes the branch when this report was written.

Branch `YUjinEDU/inbound-concurrent`, on top of `2297aab`. Not pushed, not merged.

| Commit | What |
|---|---|
| `7f061ae` | Remove the dispatch pause; call a needed truck at once; new test `test_inbound_concurrent.js`; drop the receiving-hold allowance in `test_congestion`; mutant |
| `abcc023` | docs: roadmap open decision, decision-points D3 |
| `7a1ec83` | Priority D: a failed truck call for an empty-source replenish batch falls back to a stocked batch |
| `cc6cf15` | Re-pin `test_dispatch_policy` hashes; wire the new test into `verify.sh` and `npm run test:all` |
| `629fe15` | `test_congestion` stop-and-go bound per 100 picks (the coordinator chose this) |

All "after" numbers below come from the final code (`629fe15`; `629fe15` changes only a test, so the sim
behaviour is that of `cc6cf15`). "Before" is `2297aab`. Both were run from exported copies of the tree.

## What was removed and what replaced it

`src/core/sim/WarehouseSim.js`:

- **`stepDispatch` (around line 1319).** Removed: the early return while `hasPendingUrgentFacePutaway()`,
  and the `pendingBetweenWaveReceipt` branch that released no wave and waited for `activePickerCount() === 0`
  before `startInboundTruck`. Replacement (around line 1328): when the next wave is about to be released,
  `checkBetweenWaveReceipt()` runs as before. If it says a receipt is needed and the truck is away, the truck
  is called at once, and the wave is released in the same pass. A line whose face is empty is short, exactly
  as before.
- **`stepForklifts` Priority A (around line 1910).** Removed the `!pickingNow` ("never mid-pick") guard and
  the `pendingBetweenWaveReceipt` clause. A truck triggered by batch size (`size >= RECEIPT_BATCH_SIZE`, empty
  replenish queue) is called whether or not pickers are out.
- **`stepForklifts` Priority D (around line 1945).** Removed the `pickingNow` switch. Batch choice now
  depends on whether the truck is free:
  - When the truck is free, an empty-source batch may be chosen. It calls the truck, goes back to the front
    of the queue and waits for the receipt. If the call fails (nothing left to receive), the forklift takes a
    stocked batch instead of picking the same empty batch again every tick (`7a1ec83`).
  - When the truck is busy, only stocked batches are chosen.
- **Removed state:** `pendingBetweenWaveReceipt` (also from the `busy` getter in
  `src/core/footwear/Replay.js`) and `hasPendingUrgentFacePutaway()`. `inboundTruck.urgentFace` is still
  written but nothing reads it now.
- **Unchanged:** the receipt trigger rules (`checkBetweenWaveReceipt`, `needsReceipt`,
  `needsUrgentFaceReceipt`, `RECEIPT_BATCH_SIZE`, which SKUs). Safety stays physical: pickers and forklifts
  are kept apart only by the existing aisle lock.
- No new random draws. Movement code and `TrafficGrid.js` were not touched.

## Congestion curve (4 h, seeds 9173, 1, 2, 3, 4, realism on, 4 pack stations, 2 forklifts)

`node scripts/measure_congestion_curve.js --strategies CLASS-BASED,RANDOM --pickers 1,4,8`

| Strategy | P | lines/picker-h | total/h | loss vs 1P % (sd) | wait % | idle % | worst no-pick gap s | runs gap>900 s |
|---|---|---|---|---|---|---|---|---|
| CLASS-BASED before | 1 | 70.0 | 70 | 0 | 0 | 0.7 | 1278 | 5/5 |
| CLASS-BASED after | 1 | 70.3 | 70 | 0 | 0 | 0.1 | 1278 | 5/5 |
| CLASS-BASED before | 4 | 46.8 | 187 | 32.9 (6.8) | 6.0 | 20.6 | 1349 | 4/5 |
| CLASS-BASED after | 4 | 60.4 | 242 | 14.0 (2.5) | 6.8 | 0.1 | 473 | 0/5 |
| CLASS-BASED before | 8 | 34.5 | 276 | 50.4 (7.9) | 13.3 | 29.3 | 1351 | 5/5 |
| CLASS-BASED after | 8 | 50.9 | 407 | 27.5 (3.1) | 18.6 | 0.1 | 105 | 0/5 |
| RANDOM before | 1 | 69.0 | 69 | 0 | 0 | 0.1 | 1203 | 5/5 |
| RANDOM after | 1 | 69.0 | 69 | 0 | 0 | 0.1 | 1203 | 5/5 |
| RANDOM before | 4 | 60.5 | 242 | 12.4 (2.9) | 5.2 | 0.1 | 527 | 0/5 |
| RANDOM after | 4 | 60.5 | 242 | 12.3 (3.1) | 5.2 | 0.1 | 527 | 0/5 |
| RANDOM before | 8 | 55.5 | 444 | 19.5 (4.6) | 12.1 | 0.1 | 221 | 0/5 |
| RANDOM after | 8 | 55.0 | 440 | 20.2 (4.5) | 12.0 | 0.1 | 221 | 0/5 |

- **CLASS-BASED idle** falls to the RANDOM level (0.1%) at 4 and 8 pickers, as expected.
- **CLASS-BASED 4P** now matches RANDOM 4P: 14.0% loss against 12.3%.
- **CLASS-BASED 8P** still loses 27.5%, against 20.2% under RANDOM. Its wait time rose from 13.3% to 18.6%
  of shift. Pickers that used to stand idle at staging are now in the aisles, often with forklifts working
  in parallel, so they wait on each other more. This is congestion the pause used to hide.
- **RANDOM** now receives the occasional truck (0 → 0.6 receipts per run). Before, a truck triggered by
  batch size needed no picker to be active, which under RANDOM practically never happened. Only the RANDOM 8P
  row moved, and only slightly.

## Inbound and shorts (mean of the same 5 seeds, 4 h)

| | picked | short | short % of lines | stockout | waiting replen. | no pick face | receipts | pairs received | put-aways | dock-to-stock s | waves released | forklift trips |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| CLASS-BASED 4P before | 749 | 159 | 17.5 | 2.0 | 2.2 | 101.6 | 2.6 | 23 | 8.2 | 140 | 40.6 | 14.2 |
| CLASS-BASED 4P after | 967 | 193 | 16.7 | 6.4 | 2.8 | 120.6 | 3.0 | 41 | 10.6 | 163 | 51.6 | 16.4 |
| CLASS-BASED 8P before | 1103 | 214 | 16.3 | 2.0 | 6.8 | 134.8 | 3.6 | 49 | 11.8 | 139 | 59.6 | 16.0 |
| CLASS-BASED 8P after | 1629 | 284 | 14.8 | 16.4 | 26.2 | 160.2 | 5.8 | 119 | 18.6 | 210 | 84.8 | 27.0 |
| RANDOM 8P before | 1775 | 109 | 5.8 | 0 | 9.0 | 10.0 | 0 | 0 | 0 | – | 83.8 | 17.0 |
| RANDOM 8P after | 1758 | 110 | 5.9 | 0 | 9.8 | 10.0 | 0.6 | 16 | 1 | 81 | 83.6 | 17.8 |

- **Shorts by count rise** (8P: 214 → 284) because about 40% more waves are released.
- **The short share of released lines falls** (8P: 16.3% → 14.8%).
- **The two kinds of short this change causes grow:**
  - stockout: 2 → 16 at 8P;
  - waiting for replenishment: 7 → 26 at 8P.

  These are lines released while their face is empty and the receipt or replenishment is still on its way.
  The task asked for exactly that: no rule holds a wave back for stock.
- **Dock-to-stock time rises** (8P: 139 → 210 s). Put-away forklifts now share the aisles with pickers and
  wait at aisle locks.

## Exit tests

- **`scripts/test_inbound_concurrent.js` (new).** CLASS-BASED, 4 h, seed 9173, 4 and 8 pickers.
  - It checks every tick that no picker is idle or off shift for more than one tick while work is pending
    (a released trip, or a wave left to release) and a truck is docked or pallets are in staging.
  - It checks that idle time is under 2% of shift time.
  - Results: 4P idle 0.08%, inbound active 16.8% of the run; 8P idle 0.06%, inbound active 30.2%.
  - It fails on the old code: picker P1 idle at t = 1351 s while the truck docks.
  - It is wired into `verify.sh` and `test:all`.
- **Mutant** in `scripts/mutation/run_mutations.js`, suite `test_inbound_concurrent`. It restores the old
  early return in `stepDispatch` (truck docked with `urgentFace`, or a face-only pallet not yet put away).
  Result: KILLED, 1/1 (only that suite was run).
- **`test_congestion.js`.** Passes.
  - The receiving-hold allowance is removed: `RECEIVING_HOLD_ALLOWANCE`, the per-hold bound, and the
    exemption that paused the liveness clock during a hold. Now only an all-break period pauses the clock,
    and the 1400 s bound holds without the exemption.
  - The stop-and-go bound at 6P and 8P is now blocked events per 100 picks ≤ 22, replacing the absolute caps
    222 (6P) and 340 (8P). The coordinator chose this.
  - The ordering assertions are unchanged.

  Seed 9173, 4 h, CLASS-BASED:

  | P | blocked before → after | picks before → after | blocked per 100 picks before → after |
  |---|---|---|---|
  | 3 | 48 → 54 | 767 → 912 | 6.3 → 5.9 |
  | 6 | 179 → 214 | 999 → 1356 | 17.9 → 15.8 |
  | 8 | 233 → 350 | 1286 → 1712 | 18.1 → 20.4 |
- **`test_unit_conservation.js --strict --strict-movement`.** 0 findings on the final code.
- **`test_liveness.js` (reduced sweep).** All 61 runs live. Long occupancy waits (not failures) at
  CLASS-BASED 8P:
  - pickers: 51 waits, max 1346 s before; 45 waits, max 956 s after;
  - forklifts: 0 before; 1 after (770 s).
- **Other tests.** `test_inventory.js`, `sim_headless.js`, `test_calibration.js` and `test_rng_streams.js`
  pass. `test_dispatch_policy.js` passes after re-pinning the default-policy hashes; the old pins are recorded
  in the comment.
- **Not touched:** `scripts/test_inventory.js` has its own wave-level model of receiving with a "never
  mid-pick" comment. It does not drive `stepDispatch`, so it is unchanged.

## What got worse

- **Congestion at 8P.** CLASS-BASED blocked events per 100 picks rose from 18.1 to 20.4, and wait rose from
  13.3% to 18.6% of shift. This is pickers and put-away forklifts now working at the same time.
- **Dock-to-stock time** rose by 23 to 70 s.
- **Stockout and waiting-for-replenishment shorts** rose at 8P, as described above.
- **No movement or liveness defect appeared.** No deadlock and no stall; the forklift long wait at 770 s is
  below the reporting threshold for failure.
