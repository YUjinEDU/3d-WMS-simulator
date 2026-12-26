# Decision points at trip dispatch, and a proposed policy interface

> Status (2026-12-15): the dispatch seam (D1 to D10 route choice at dispatch) is built and merged (`docs/reports/dispatch-hook-report.md`, `docs/reports/predictors-m1-m2.md`); inbound no longer pauses dispatch (D3). The other decision points are still open (roadmap step 7). "No code was changed" refers to this study only.

> Changed since (2026-12-26, `docs/sim/movement-behaviour.md`, first section): P1 takes any of the next aisles first when
> the tour grows by at most 25 m, up to three times a trip, and has its own switch (`freezePlan`); P5 waits beside the
> mouth, there is no refuge pocket; P6 is gone, no trolley is parked while its picker works.

Groundwork for roadmap step 7 and the working research topic (congestion-aware trip planning at dispatch,
`docs/roadmap.md`, "Research directions"). Read-only study: no code was changed.

- **Base**: `main` at `ff8054d`. Every `file:line` below refers to that commit. Other branches are changing
  `src/core/sim/WarehouseSim.js` (dispatch and vehicle code), `src/core/sim/movement/` and
  `src/core/footwear/TrafficGrid.js`, so line numbers will move. Cite by function name when you act on this.
- **Marking**: statements without a tag were read in the cited lines. `(inferred)` marks a conclusion I drew
  from reading but did not run. `(judgement)` marks a statement about what a real WMS provides, which is not
  a property of this code.
- `WarehouseSim.js` is written `WS` below; `routing.js` is `src/core/footwear/routing.js`; `TG` is
  `src/core/footwear/TrafficGrid.js`; `IL` is `src/core/sim/InformationLayer.js`.
- The only run was `node scripts/sim_headless.js --minutes 5` (completes; `pick.confirmed` events and the
  `scan` / `confirm` commands appear in the bus). Two figures below come from a read-only count over
  `data/waves.json` with the repo's own `batchStops` and `expandWaveOrders`.

## 0. Summary

- **Before dispatch: 19 decision points (D1 to D19).** Four draw from the shared random stream (D4 short
  lines, D13 route deviation, D14 paper fallback, D17 setup time; D3 can start a truck whose lateness is
  drawn inside `startInboundTruck`). The other fifteen are deterministic gates and rules.
- **After dispatch: 14 points (P1 to P14).** Two are planner decisions that must be frozen or switched off in
  the experiment (P1 `resequenceNextAisle`, P3 batch cancel and re-queue; P2 is the stochastic stop swap, kept
  as a disturbance). The other eleven are physical or arbitration rules that stay.
- **The choice set for "which batch goes to which picker" is almost empty today.** 8,086 of 9,707 waves
  (83%) produce one batch, 1,544 two, 77 three; a wave is released only when the pending pool is empty
  (`WS:1268`). So the batch-to-picker decision has more than one candidate only for about 17% of waves, and
  the candidates are then the leftover batches of the same wave. See risk R1.
- **The existing batch choice already reads true state** (`aisleContentionScore`, `WS:1234`): true aisle
  occupancy and forklift locks, which is more than L3. "Default policy with identical results" is therefore a
  privileged legacy policy, not an L0 to L3 baseline (section 4.3).
- **A congestion term inside the dynamic programme alone would be ignored.** `solveSide` returns `dist`
  (`routing.js:163`) but no caller reads it; the winner among the eight side configurations is chosen by
  `polylineLength` (`routing.js:241-242`). Section 4.4 lists the cost expressions and what must change.

## 1. Decisions made at or before dispatch

Dispatch is `stepDispatch()` (`WS:1252-1436`), called once per tick from `step()` (`WS:948`). Wave release,
batching and face choice happen earlier, inside `releaseNextWave()` (`WS:838-926`), which `stepDispatch` calls
only when the pool of pending batches is empty and a picker slot is free (`WS:1267-1279`).

"Draws rng" means a call on the single shared stream `this.rng` (`WS:292`). Because the stream is shared, every
draw also shifts every later draw of every other subsystem; the order of draws is therefore part of the
behaviour (risk R5).

| # | Decision | Where | What is chosen | Inputs read today | Rule | Draws rng? | Writes |
|---|---|---|---|---|---|---|---|
| D1 | **Wave release timing and order** | `WS:1267-1285` (call), `WS:838-845` | When the next wave is released, and which one | `pendingBatches.length`, `activePickerCount() < limit`, `config.autoRelease`, `stepping`, `waveCursor` | Release only when the pool is empty and a picker slot is free; waves strictly in dataset order (`waves[waveCursor]`). `supervisorReleaseLimit` (`constants.js:109`, `parameters.js:600`) is defined but never read in `src` (grep: only the two definitions) | no | `waveCursor++`, `releasedWaves++` (`WS:844-845`) |
| D2 | **Dispatch gate: urgent inbound** | `WS:1255`, `WS:807-810` | Whether any dispatch may happen this tick | `inboundTruck.state`, `inboundTruck.urgentFace`, `stagingPallets[].isFaceOnly/status` | While an urgent face-only receipt is unloading or awaiting put-away, stop all dispatch. Roadmap: to be removed in step 3 | no | none |
| D3 | **Inbound trigger** (no drain since 2026-12-15: picking continues during inbound) | `stepDispatch`, `checkBetweenWaveReceipt`, `stepForklifts` Priority A and D | When to bring an inbound truck | `pendingReceiptSkus`, `RECEIPT_BATCH_SIZE`, next wave demand (`skuDemandAhead`), `replenishQueue`, `inboundTruck.state` | If the next wave needs a face-only receipt, or the batch size is reached with no replenishment queued, or a replenish batch has an empty source, call `startInboundTruck` at once while the truck is away; dispatch is never paused | no (the truck's own `late` draw is inside `startInboundTruck`) | `inboundTruck.*` |
| D4 | **Pick-face choice and short decision per line** | `WS:870-899`, `reserveFace` `WS:770-781` | Which rack cell serves each wave line (this fixes the aisle and side of every stop), or that the line is short | `trueInventory.sku.get(key).face[]` (qty), `reserved` map | First face cell in group order with `qty - reserved > 0`; if none, a wave-level short with a replenishment retry. Done at release, before any batching or picker choice | **yes**: `this.rng() < verbalReportOnlyProb` once per short line when `config.enabled && faceCell` (`WS:883`) | `reserved`, `replenishQueue`, `pendingReceiptSkus`, WMS short record (`WS:884-895`) |
| D5 | **Replenishment lookahead at release** | `WS:843`, `WS:847-853` | Which replenishment tasks to queue for the next 2 waves | `skuDemandAhead(waves, skus, cursor, 2)`, stock | `planReplenishment` per SKU of demand | no | `replenishQueue`, `pendingReceiptSkus` |
| D6 | **Order registration** | `WS:859-868` | When an order is registered and which channel it gets | `orderLines`, `orderTotalLines` | First appearance in a released wave; channel pinned | no | `registeredOrders`, `orderChannel`, WMS expected lines |
| D7 | **Batching** | `WS:909`, `batchStops` `routing.js:268-330` | Which stops form a trolley trip | wave stops in line order, `TROLLEY_CAPACITY=27`, `TROLLEY_TOTES=8`, `TOTE_CAPACITY=4`, `TOTAL_COMPARTMENTS=9` | Group stops by order in first-seen order; split an order above 27; fill greedily until 27 items, 8 orders or 9 compartments. Purely order-based, no location input | no | `pendingBatches` items `{waveId,date,totalLines,shortCount,tracker,stops}` (`WS:923`); wave tracker `{waveId,date,totalLines,pickedLines,shortLines,plannedDistance,idealTime,actualTime,pendingTrips}` (`WS:910-921`) |
| D8 | **Dispatch gate: capacity and trolley pool** | `WS:1264-1265`, `WS:1291-1294` | Whether a trip can start now | `pickerCount`, `stepping` (limit 1), `config.trolleyPoolSize \|\| 8`, `trolleysInUse` | Stop when `trolleysInUse >= poolMax` and count `trolleyWaits` | no | `trolleyWaits++` |
| D9 | **Picker selection** | `WS:1287-1288` | Which picker gets the next batch | `pickers[0..limit)`, `active`, `phase` | Lowest-index picker that is inactive and in phase `idle` or `off_shift` | no | none |
| D10 | **Batch selection among the pool** | `WS:1296-1311`, `aisleContentionScore` `WS:1234-1250`, `firstAisleOfStops` `WS:1213-1222` | Which pending batch this picker takes | `traffic.aisles.get(id)`: `.forklift`, `.forkliftWaiters.size`, `.pickers.size`; other pickers' `firstAisleId`, `phase`, `stopCursor` | Only if `pendingBatches.length > 1`. Score of a batch = contention of its **first aisle in wave-line order (before routing)**: forklift present +3, aisle occupants x2, other pickers heading first to that aisle +1. Take the lowest score; strict `<` keeps the earlier batch on ties; stop scanning at score 0 (`WS:1307`) | no | `pendingBatches.splice(batchIdx,1)` |
| D11 | **Drop-off point (nominal)** | `WS:1313` | The unload waypoint appended to the route | `p.index`, `packStationCount`, `traffic.packTables` | `packingQueueSpot(p.index % packStationCount)`; the table of that index, ignoring station type, load or channel | no | last two waypoints of the route (`routing.js:249-254`). `unloadWaypointIndex` is computed (`routing.js:253`) but never read anywhere in `src` or `scripts` |
| D12 | **Route planning** | `WS:1314`, `planWaveRoute` `routing.js:181-262`, `solveSide` `routing.js:51-169` | Order of sides, order of aisles, S-shape traverse or U-turn per aisle, entry and exit corridor, stop order inside an aisle | batch stops (`loc.sx`, `loc.aisleY`, `slot.x`), `supportPoints` (LC/CC/RC x), `io` | Group by side and aisle z; stops in an aisle sorted by `slot.x`, then `loc.id` (`routing.js:198`); candidate sweeps are only `{L,R} x {asc,desc}` orders of whole sides (at most 8 configurations, `routing.js:207-221`); inside a side a 2-state DP over corridor entry/exit minimises metres (`routing.js:79-125`); the best configuration is chosen by polyline length (`routing.js:241-245`). No time, no other picker | no | returns `{orderedStops, waypoints, unloadWaypointIndex, totalDistance}`; every trip starts and ends at `io` (CC-08) |
| D13 | **Route deviation swap** | `WS:1316-1329` | Whether the plan is perturbed | `config.enabled`, `routeDeviationProb`, stop count >= 3 | With probability `routeDeviationProb`, swap the first adjacent pair of stops with equal `aisleZ` in `route.orderedStops` only. `route.waypoints` is **not** touched, so `waypoints[].stopIndex` now points at the other stop (inferred: at the waypoint `wp` the picker stands at the old stop's x, but `stop = p.orderedStops[wp.stopIndex]` at `WS:2278` is the swapped one, and its cell is the one picked at `WS:1985-1988`). The walk is unchanged; which cell is picked changes. A pair with equal `aisleZ` may straddle the L and R side groups (inferred) | **yes**, conditional: `config.enabled && length>=3 && rng()` (`WS:1317`); no draw when the batch has fewer than 3 stops or realism is off | `route.orderedStops` order; `routeDeviations++` |
| D14 | **Paper-list fallback** | `WS:1338-1351` | Whether this trip runs on a paper list instead of the handheld | `config.enabled`, `paperFallbackProb` | Bernoulli draw; paper channel confirms in batches (`IL:331`, flushed at aisle exit `WS:2263-2265`). This changes what a scan-event observer sees (section 3) | **yes**, conditional on `config.enabled` (`WS:1338`) | `p.activeChannel`, `wms.metrics.paperFallbacks`, one bus message |
| D15 | **Staging approach path** | `WS:1330-1335`, `TG:589-601`, `TG:568-582` | The walk from the picker's staging bay to `io` | `p.index` | Fixed per picker index; `fullWaypoints = approach.concat(route.waypoints.slice(1))` | no | `p.waypoints` |
| D16 | **WMS task sequence and tote assignment** | `WS:1353-1361`, `IL:222-296`, `WS:1429`, `routing.js:349-387` | Task order the picker is told, and tote per order | `route.orderedStops` (after D13) | Task `sequence = i+1` in routed order; `OrderToteAllocator.assignBatch` gives totes A..H in order of first appearance in the stops; throws if more than 8 orders or 9 compartments | no | `p.batchId`, `p.stopTaskMap`, `p.allocator` |
| D17 | **Setup duration (the only delay the sim has)** | `WS:1363-1364` | How long the picker waits at staging before walking | `scaleFrac = clamp(stops/18, 0.4, 1)`, `config.waveSetupTime`, `p.pickFactor` | `sampleTriangular(rng, 60, waveSetupTime, 150) * scaleFrac / pickFactor`. Drawn **after** routing and after D13/D14 | **yes**, exactly one draw (`sampleTriangular`, `parameters.js:621`) | `p.setupDuration` |
| D18 | **Departure stagger** | `WS:1366-1385` | Extra delay so two pickers in setup do not leave staging together | `pickers[j].active/phase/setupDuration/elapsed/firstAisleId`, the new route's first aisle (`WS:1365`) | Up to 4 passes: if another picker in `setup` departs within 14 s (same first aisle) or 9 s (different), push this departure to `otherDepart + minGap`; then `setupSec = min(165, max(setupSec, departAt - now))`. Because of the `min(165)` the minimum gap is not guaranteed (inferred) | no | `p.setupDuration` |
| D19 | **Picker availability after a trip (breaks, off-shift)** | `WS:2140-2149`, `WS:1868-1878`, `WS:367` | Whether the picker returns to `idle`, goes on break or goes `off_shift`, which decides who D9 can pick | `config.humanVariance`, `simTime >= nextBreakAt`, `pendingBatches`, `autoRelease`, `waveCursor` | Break when `nextBreakAt` passed (initial `breakInterval/2 + i*260 s`); `hasMoreWork` decides idle versus off-shift | no | `p.postReturnPhase`, `p.nextBreakAt` |

Bookkeeping that runs at dispatch but chooses nothing: the ideal-duration estimate `p.idealDuration`
(`WS:1430`, this is the system's own estimate of the trip, usable as issued information), `trolleysInUse++`
(`WS:1392`), field resets (`WS:1393-1426`), `onPickerWaveStart` callback (`WS:1434`). The per-picker speed
factors `walkFactor` and `pickFactor` are fixed at `reset()` with two rng draws each (`WS:320-324`); they are
hidden state, not decisions.

## 2. Decisions made after dispatch that change or could change the trip

The research design fixes the plan at dispatch. For each item: is it a planner decision that must be frozen
or switched off in an experiment, or physical behaviour that stays?

| # | Decision | Where | What it does | Draws rng? | Class | In the experiment |
|---|---|---|---|---|---|---|
| P1 | **`resequenceNextAisle`** | function `WS:1744-1825`; trigger `WS:2167-2191` | When a picker in a corridor sees the next aisle locked (forklift, opposed walker, or a picker who still has more than 15 s of picking to do, `WS:2178-2188`), it swaps the next two same-corridor U-turn blocks, rewriting `p.orderedStops`, `p.stopTaskMap`, `p.waypoints`, `routeVersion`; at most once per trip (`resequencedCount`) | no | **Planner decision**, and it reads true state of others (aisle locks and `other.pickDuration - other.elapsed`, `WS:2181`) | **Switch off.** There is no switch of its own: the call is gated only by `config.enabled && !p.resequencedCount` (`WS:2191`), and `config.enabled` also gates most realism features, so a dedicated flag is needed (R2) |
| P2 | **Route deviation swap** (listed in the brief as after dispatch; it is actually at dispatch, D13) | `WS:1316-1329` | See D13 | yes (D13) | Stochastic execution deviation, not a planner decision | **Keep as an exogenous disturbance on the issued plan** (the literature figure is about 1 tour in 20) but apply it to the waypoints as well, or document that it only relabels stops; the planner must not see it |
| P3 | **Batch cancel and re-queue** | trigger `WS:2051-2067`; `cancelPickTrip` `WS:654-716` | After the second pick of a trip with more than 4 stops, with probability `batchCancelProb` (default 0.003, `parameters.js:602`) the trip is abandoned: totes cleared back to racks, lines re-reserved on **possibly different face cells** (`WS:689-692`), re-queued at the **front** of the pool (`pendingBatches.unshift`, `WS:714`), picker walks back | yes, conditional on `config.enabled && stopCursor===2 && stops>4` (`WS:2051`) | Exogenous disturbance that destroys the plan | **Set `batchCancelProb` to 0** for the main comparison, or treat the re-queued batch as a new dispatch that runs the policy again (it re-enters D10 to D18) |
| P4 | **Ease-down at a locked aisle mouth** | `WS:2193-2197` | Scales walking speed down to 0.70 within 2.5 m of a locked aisle | no | Physical | Stays |
| P5 | **Give way at aisle end / clear vehicle approach** | `routeStep` `movement/routeStep.js:48-88` | A picker in a corridor whose destination aisle is held by a forklift or an opposed walker goes to a refuge pocket and waits; rank among waiting pickers uses `p.id < id` (string compare, `routeStep.js:50`) | no | Physical arbitration, with an identity bias (lower id first) | Stays |
| P6 | **Park-and-walk** | `parkingPlan` `movement/parking.js:3-15`; use `routeStep.js:98-102` | For a short out-and-back spur (at most 3 stops, same z, within 4 m, route returns to the same point) the trolley is parked at the aisle mouth and the picker walks. The decision depends on the **shape of the planned route** | no | Physical, but derived from the plan | Stays; note that any policy-supplied route changes which spurs qualify |
| P7 | **Aisle entry lock, FIFO entry queue, one-way direction** | `TG:307-348` (`tryStepPicker`) | Opposite-direction or U-turn entrants wait at the aisle entrance until the aisle clears; same-direction traversers may follow; FIFO queue per aisle | no | Physical/traffic-control rule; the main source of waiting | Stays |
| P8 | **Forklift aisle exclusion** | `TG:317-321`, `requestForkliftAisle` `TG:472-489`; forklift side `WS:1523-1539` | No picker enters an aisle with a forklift or a waiting forklift; no forklift enters while a picker is inside | no | Physical safety | Stays |
| P9 | **Deadlock back-off** | `TG:713-766`, called at `WS:963` | A wait-for cycle makes its lowest-id agent yield for 1.4 s (`TG:762`) | no | Physical; identity bias (P1 yields first) | Stays |
| P10 | **Following and overtaking** | `movement/following.js:32-125`, `shouldYield` `movement/index.js:36-55` | Convoy following in 1.47 m aisles; overtake in wide corridors; right-of-way by arrival order, load, turning, then id | no | Physical | Stays |
| P11 | **Pick execution outcomes** | `WS:1975-2047` | Wrong-scan retry, unrecorded move (the pick resolves as a short in the WMS), damage, mis-pick, phantom pick on an empty cell. None changes the route | yes (`wrongScanProb`, `unrecordedMoveProb`, `damageProb`, `misPickProb`, `batchConfirmProb`) | Physical and WMS exceptions | Stay. They change timing and what scan events a policy sees, never the plan |
| P12 | **Unload queue and table assignment** | `WS:2154-2159`, `WS:2074-2106`, `TG:519-528`, `TG:629-640` | After the last waypoint the picker joins the shared `"packing"` queue; table = first free table index; beyond the number of tables a waiting spot. The nominal drop point of D11 is **not** what is used (`queueIndex` and `packingQueueSpot(qIdx)` decide at queue time) | no | Shared-resource arbitration | Stays. The plan's drop-off waypoint is nominal only (R7) |
| P13 | **Post-trip return and availability** | `WS:2140-2150` | Return to staging, then D19 | no | Physical plus availability rule | Stays; it feeds D9 |
| P14 | **World-side work that changes aisle locks** | forklift task assignment `WS:1627-1700`; `batchReplenishTasks`; inbound start `WS:1651-1657`, `WS:1684-1689`; packer rebalancing `WS:1002-1029` | Forklift priorities (charge, urgent put-away, put-away, replenishment batches), which aisles are locked when. `chosen = pickingNow ? batches.find(all source.qty>0) : batches[0]` (`WS:1678`) | no | Other agents' plans: fixed WMS rules, candidates for step 7 policies (replenishment, dock assignment) | Fixed at their defaults in this experiment; they are the "forklift plans" a planner may see |

Dead code noted: `ws.negotiate` is read in `TG:289-293` and never assigned anywhere in `src` (grep), so that
branch cannot run.

## 3. What the system could know at dispatch time

"Real WMS" column is a judgement about a typical WMS with RF handhelds and a vehicle terminal; it is not
read from this code. **Free** = the system issued or owns it. **Scan** = known only when a device event
happens. **Hardware** = needs real-time location (indoor positioning) or vehicle telemetry beyond a task
confirmation.

### 3.1 Other pickers

| Item | Field path in sim state | Real WMS | Notes |
|---|---|---|---|
| Assigned stops (batch) | `pickers[i].orderedStops`, `.stopTaskMap`, `.batchId`; WMS `pickBatches`, `pickTasks` | Free | Issued by the system. Stop identity is subject to D13 (the picker may pick a different cell than the planned one at a waypoint) |
| Planned waypoints | `pickers[i].waypoints` (includes the approach and the nominal drop-off) | Free if the planner stores its own route; **a real WMS pick-sequence list gives stops, not a walked geometry** | After P1 the live `waypoints` differ from the issued plan, so a policy must read a frozen copy of the plan taken at dispatch (new field) |
| Issued departure time and trip estimate | `pickers[i].setupDuration`, `.idealDuration` (`WS:1395`, `WS:1430`), `batch.createdAt` (`IL:269`) | Free | `setupDuration` is a sim-sampled quantity (D17); a real system would know only the release time (judgement) |
| Phase | `pickers[i].phase`, `.active`, `.isBlocked`, `.blockedReason` | Partly: batch start and batch complete (`cmdCompleteBatch`, `WS:2126`) are scan events; travel versus waiting is not | |
| Confirmed picks so far | WMS `pickTasks[taskId].status` (`IL:344`), `pickers[i].stopCursor`, `.pickedCells` | Scan | Delayed confirmations (`batchConfirmProb`, paper, `IL:331-336`) reach the WMS only when the picker leaves an aisle (`WS:2263-2265`); an unrecorded move never produces a confirm (`WS:2001-2008`) |
| **Last confirmed pick and its time** | **No field holds it.** `pickTasks` has no timestamp (`IL:243-255`, `IL:340-351`). The time exists only in the bus rings: command `scan` (`IL:315-324`) and event `pick.confirmed` (`IL:363-372`) with `simTime`, in `bus.commands` / `bus.events`, **capped at `maxHistory = 350`** (`WS:115`, `MessageBus.js:42`, `63`) | Scan | `cmdScan` logs at the scan even when the confirm is delayed, so "last scan" and "last confirm" differ; decide which one L2 means. A per-picker `lastScan {taskId, locId, aisleId, simTime}` field written at `WS:2016` is the robust option; reading a 350-entry ring is not (it also scrolls past quickly with 8 pickers) |
| True position and heading | `pickers[i].x`, `.z`, `.heading`; `traffic.motion.states.get(id)` velocity | Hardware | The sim has it exactly |
| Current waypoint index and aisle | `pickers[i].step`, `.stopCursor`; `traffic.agentAisle.get(id)`, `traffic.aisles.get(aid).pickers` | Hardware (position) | |
| Remaining pick time | `pickers[i].pickDuration - .elapsed` (used by P1 at `WS:2181`) | Not available in any real system (judgement) | Read by the current resequencing rule, which is therefore above L3 |
| Per-picker speed factor | `pickers[i].walkFactor`, `.pickFactor`, `.isNewPicker` | Not available, only learnable | Hidden state; bounds how well an L1 plan can predict timing |
| Device channel | `pickers[i].activeChannel` | Free | RF, ring scanner, paper |

### 3.2 Forklifts

| Item | Field path | Real WMS | Notes |
|---|---|---|---|
| Task queue | `replenishQueue[]` (`WS:458`), `putawayQueue[]` (`WS:433`) | Free | The WMS creates these tasks |
| Current task | `forklifts[i].service`, `.tasks`, `.pallet`, `.phase`, `.destX/.destZ` (`WS:1715-1721`) | Scan (task start and confirm on the vehicle terminal) | |
| Aisle the task works in | `forklifts[i].aisleId` (`WS:1715`) | Free once the task is assigned | |
| Locked aisles | `forklifts[i].lockedAisles`, `traffic.aisles.get(aid).forklift`, `.forkliftWaiters` | Hardware or a vehicle-terminal event (judgement) | Queried by the current batch rule (`WS:1239`) |
| Planned path | `forklifts[i].path`, `.pathIdx` (`WS:1536`, `buildForkliftPath` `WS:1447-1458`) | Not issued by a typical WMS | A simple 3-point path (judgement: a planner could reconstruct it) |
| True position, battery | `forklifts[i].x/.z`, `.batteryPct` | Hardware (position); battery via telemetry | |

### 3.3 Other WMS state

| Item | Field path | Real WMS | Notes |
|---|---|---|---|
| Replenishment queue | `replenishQueue[]` `{key, source, target, targets?}`; `pendingReplenishKeys()` (`WS:789-796`) | Free | |
| Inbound truck state | `inboundTruck.state/.palletsTotal/.palletsUnloaded/.urgentFace/.late` (`WS:437-450`) | Free (appointment) and scan (arrival, unload) | `late` is drawn at `WS:1093`; the system sees lateness only on arrival |
| Staging and put-away | `stagingPallets[]`, `putawayQueue[]`, `stagingUnits`, `incomingReserved`, `pendingReceiptSkus` | Scan | |
| Stock per pick face, believed | WMS `systemQty` (`IL:32`, `getSystemQty`) | Free | May differ from truth by phantom drift (`IL:77`) |
| Stock per pick face, true | `trueInventory.sku.get(key).face[].qty`, `reserved` | Not available | A planner that reads it exceeds what a WMS knows (judgement) |
| Pack queue | `packing.ecomOrder`, `.b2bOrder` and the per-order maps (`WS:496-500`); `traffic.queues.get("packing")`; `packStations[].activeJob/.enabled/.stationType` | Free (consolidation queue) and scan | `queueIndex("packing")` assigns tables as a side effect of reading (`TG:519-528`) |
| Trolley pool | `trolleysInUse` (`WS:314`), `config.trolleyPoolSize` | Free | |
| Aisle occupancy and queues | `traffic.aisles` (pickers, dir, mode, `pickerQueue`), `traffic.waitState`, `traffic.heatmap` | Hardware | Used by D10 and P1 today |

Observation builders must read these without side effects. Reads that **mutate** state: `traffic.getAisle()`
creates aisle entries (`TG:103-115`; use `traffic.aisles.get` instead, as `aisleContentionScore` does);
`traffic.motion.state(id)` creates a state record (`movement/index.js:68-75`); `traffic.queueIndex("packing", id)`
assigns a table (`TG:519-528`); `traffic.ensureStats()` creates a record (`TG:117-129`). A builder that calls them
could change later behaviour (inferred).

## 4. Proposed interface

Pseudo-signatures in TypeScript-like notation. Nothing here exists in the code.

### 4.1 Observation and information levels

The information level concerns **other pickers**. Everything a WMS owns for free (replenishment queue,
inbound, believed stock, pack queue) is a second axis (`wms: "none" | "free"`), so the experiment can vary
one without the other. Forklift positions and aisle occupancy are position hardware, so they appear at L3 only.

```ts
type InfoLevel = 0 | 1 | 2 | 3;   // L0 none, L1 issued plans, L2 + last scan events, L3 + true positions

interface StopView   { index: number; locId: string; aisleId: string; side: "L"|"R"; x: number; z: number;
                       orderId: string; skuKey: string; levelY: number }
interface BatchView  { key: string; waveId: string; stops: StopView[]; nOrders: number }   // a pool entry
interface Waypoint   { x: number; z: number; stopIndex: number }                            // as routing.js

// L1: what the system itself issued (frozen copy taken at dispatch, so P1 cannot change it)
interface IssuedPlan { pickerId: string; issuedAt: number; plannedStops: StopView[]; plannedWaypoints: Waypoint[];
                       departAt: number;            // issuedAt + setupDuration, or issuedAt + nominal setup if hidden
                       expectedEndAt: number;       // from p.idealDuration (WS:1430)
                       channel: "rf"|"ring"|"paper" }
// L2: + events a device produced
interface ScanState  { lastScan: { stopIndex: number; locId: string; aisleId: string; at: number } | null;
                       scansDone: number; state: "setup"|"on_trip"|"complete"|"idle" }
// L3: + exact state
interface Position   { x: number; z: number; heading: number; step: number; stopCursor: number; blocked: string }

interface WmsView    { replenishQueue: ReplenTask[]; inbound: InboundView; staging: StagingView;
                       believedStock: (skuKey) => number; packQueue: PackQueueView; trolleysFree: number }

interface Observation {
  level: InfoLevel; wms: "none"|"free"; now: number;
  layout: LayoutView;                       // static: aisle ids, z, x extent, corridor x, io, drop-off tables
  self: { id: string; index: number };      // never speed factors
  pool: BatchView[];                        // pending batches, always visible (the policy's own input)
  others?: Array<IssuedPlan & Partial<ScanState> & Partial<Position>>;  // L0: absent; L1: plan; L2: +scan; L3: +position
  forklifts?: ForkliftView[];               // L1: queue and current task only; L3: + locks, position
  wmsState?: WmsView;
}
```

### 4.2 Observation models and the dispatch policy

```ts
interface ObservationModel {
  level: InfoLevel | "legacy";
  // Pure: reads a read-only view of the sim, never calls getAisle / motion.state / queueIndex.
  build(view: SimReadView, ctx: { pickerId: string; pool: BatchView[]; now: number }): Observation;
}
// L0..L3 are strict supersets implemented as filters over one SimReadView. Optional degradation for step 7:
//   Degraded(model, { lagSec, posSigmaM, dropProb })     // delay and noise, applied to L2 and L3 fields only

interface DispatchDecision {
  batchKey: string;          // one of obs.pool
  route: Route;              // { orderedStops, waypoints, unloadWaypointIndex, totalDistance } as planWaveRoute
  holdSec: number;           // extra release delay, added AFTER the legacy setup and stagger (default 0)
  note?: object;             // logged with the decision (policy name, predicted occupancy, cost terms)
}
interface PlannerTools {
  planRoute(stops, opts?: { aisleCost?: AisleCostFn; departAt?: number }): Route;   // = planWaveRoute (4.4)
  rng: () => number;         // a policy-private named stream, never the sim's shared stream
}
interface DispatchPolicy {
  id: string;
  needs: InfoLevel | "legacy";
  decide(obs: Observation, tools: PlannerTools): DispatchDecision;   // never returns "defer"
}
```

Why no "defer": returning "try again next tick" would let the policy decide later with more information,
which breaks the one-shot design. A delay is expressed only as `holdSec`, decided with the information at
hand-over time. (A hold keeps the picker `active` and the trolley counted in `trolleysInUse` and in
`activePickerCount()`, so it blocks D8; document that when `holdSec` is used.)

Two upstream hooks complete step 7 for this topic, with defaults equal to today's behaviour:

```ts
interface ReleasePolicy  { nextWaves(obs: Observation): number }                       // default: 1 when the pool is empty (D1)
interface BatchingPolicy { batch(stops: StopView[], obs: Observation): StopView[][] }  // default: batchStops (D7)
```

### 4.3 How today's behaviour becomes the default, with identical results

Replace `WS:1296-1385` by the sequence below. The sim keeps ownership of everything stochastic, in today's
order, so the shared stream is consumed exactly as before.

```
obs      = model.build(view, { pickerId, pool, now })
dec      = policy.decide(obs, tools)                       // LegacyDispatchPolicy: no rng draw
item     = pool.take(dec.batchKey)                         // WS:1311
route    = dec.route                                       // WS:1314 result
applyRouteDeviation(route)                                 // D13: draw #1, only if enabled && >=3 stops
paper    = drawPaperFallback()                             // D14: draw #2, only if enabled
{batchId, stopTaskMap} = wms.releaseWaveBatch(route.orderedStops)   // WS:1353, no draw
setupSec = sampleSetup(route.orderedStops.length, p)       // D17: draw #3 (one draw)
setupSec = legacyStagger(setupSec, firstAisleId, others)   // D18: unchanged formula, min(165, ...)
setupSec += dec.holdSec                                    // new; 0 for the legacy policy
... state writes as WS:1392-1434
```

`LegacyDispatchPolicy.decide` reproduces D10 to D12:

1. `batchKey`: `pool[0]` if `pool.length === 1`, else the lowest `aisleContentionScore` of the batch's first aisle
   in wave-line order, ties to the earlier, stop at score 0 (`WS:1296-1310`).
2. `route`: `tools.planRoute(batch.stops)` with `drop = packingQueueSpot(p.index % packStationCount)`
   (`WS:1313-1314`); no cost model.
3. `holdSec`: 0.

It needs `needs: "legacy"`: a `LegacyObservation` that exposes `aisleContentionScore` and the stagger inputs
(other pickers' `setupDuration`, `elapsed`, `firstAisleId`). That is true state; it is **not** one of L0 to L3.
Consequences:

- The byte-identical claim holds only for `LegacyDispatchPolicy`. Research baselines must be separate policies
  that use only their level's information: for L0 a FIFO or a static rule, for L1 a rule on issued first
  aisles and expected end times, and so on. The privileged legacy rule is a useful reference line (how much
  would perfect local state give) but not a fair baseline at L0 to L2.
- The stagger (D18) reads other pickers' remaining setup time. In the new design it stays a sim-side rule
  executed after the policy and keeps the legacy behaviour; if it should become information-dependent, it
  moves into the policy as an explicit `holdSec` rule.

Exit test for the default: KPI JSON byte-identical to main for a seed set, plus equality of per-stream draw
counts via `rngStreams.counts()` in legacy mode (the audit that branch `YUjinEDU/rng-streams` adds), plus a
`routeVersion` / `waypoints` equality check on every dispatched trip.

### 4.4 Where route cost can take a predicted aisle-occupancy term

`planWaveRoute` (`routing.js:181-262`) calls `solveSide` once per side and per configuration. Cost today is
metres only. The exact expressions:

| Expression | Line | Meaning |
|---|---|---|
| `dist: spanX` | `routing.js:67` | S-shape traverse of one aisle, entry corridor differs from exit |
| `dist: 2 * Math.abs(farX - cx[entry])` | `routing.js:74` | U-turn in and out of one aisle |
| `transitCost = Math.abs(aisle.z - startZ)` | `routing.js:90` | first aisle, entering from CC |
| `transitCost = Math.abs(ioZ - startZ) + spanX + Math.abs(aisle.z - ioZ)` | `routing.js:94` | first aisle, entering from the outer corridor |
| `transitCost = Math.abs(aisle.z - aisles[k - 1].z)` | `routing.js:98` | corridor leg between consecutive aisles |
| `total = prevCost + transitCost + mv.dist` | `routing.js:101` | DP transition; comparison at `routing.js:102-104` |
| `closeCost`, `endCorr` choice | `routing.js:113-125` | closing leg to `ioZ` |
| `dist: dp[...].cost + (endCorr===1 ? ... : 0)` | `routing.js:163` | side total returned; **no caller reads it** (grep: no `res.dist` or `.dist` use besides `best.dist`) |
| `dist = polylineLength(waypoints)`; `dist < best.dist - 1e-6` | `routing.js:241-242` | **final choice among the (at most 8) side configurations** |

Proposed change, guarded so that the default path executes the same floating-point operations:

```ts
type AisleCostFn = (aisleId: string, tEnter: number, tExit: number) => number;  // extra "metre-equivalents"
planWaveRoute(stops, supportPoints, T, io, unloadPoint, opts?: { aisleCost?: AisleCostFn; departAt?: number; walkSpeed?: number; dwellPerStop?: number })

// routing.js:101, only when opts.aisleCost is set
total = prevCost + transitCost + mv.dist + (aisleCost ? aisleCost(aisle.id, tEnter, tEnter + mv.dist / v) : 0)
// where tEnter = departAt + (prevCost + transitCost) / v + dwellPerStop * stopsBeforeAisle[k]
```

`stopsBeforeAisle[k]` is the number of stops in aisles `0..k-1` of the fixed order; it does not depend on the
entry or exit choice, so it is available inside the DP without extra state (inferred). Three things must change
together or the term has no effect:

1. Line 101 (and optionally 94 and 98 for corridor crossings) adds the term.
2. `solveSide` must return the penalised cost, and `planWaveRoute` must compare configurations by
   `distance + penalties` at `routing.js:241-242`. Otherwise the geometry-only `polylineLength` overrides the
   penalised DP result.
3. Aisle objects need an id: `groups` currently holds `{ z, stops }` (`routing.js:193-195`); `aisleCost` needs the
   `TrafficGrid` aisle id (via `classify`, as `firstAisleOfStops` does), or can key on `z`.

Limits to state in the research design:

- The penalty depends on arrival time, which depends on the prefix of the path, so a 2-state DP that keeps the
  lowest-cost label per (aisle, exit corridor) is exact only for a time-independent penalty. With a
  time-dependent one it is a heuristic (inferred). An exact version keeps a small Pareto set of (cost, time)
  labels; with 2 states per aisle and at most about 25 aisles this is cheap.
- The candidate set is only the monotone sweeps, at most 8 configurations (`routing.js:207-221`). Visiting
  aisles in a non-monotone order, which a congestion-aware planner may want, is not generated. A candidate
  generator hook (`opts.candidates`) is the extension; it widens the search without touching the DP.
- The departure time is not known when the route is planned: the setup time is drawn afterwards (D17, D18).
  Either pass an expected `departAt` (now plus mean setup plus the legacy stagger estimate) or restructure the
  order of draws; the first keeps byte-identity (R5).
- Stops inside an aisle are always sorted by `slot.x` (`routing.js:198`); there is no freedom to reorder them.

## 5. Risks and open questions

**R1. The batch choice has no candidates.** Waves are released when the pool is empty (`WS:1268`), 83% of
waves make one batch, and a wave has a median of 24 lines (p90 25, max 30) against a trolley capacity of 27
(count over `data/waves.json`). A "which batch to which picker" policy has nothing to choose from unless the
pool is deepened (release k waves ahead, or release by time). That changes the baseline dynamics, so it must be
a stated experimental factor, and `supervisorReleaseLimit` (defined, unused) is the natural parameter.
Open: what pool depth defines the baseline?

**R2. A fixed-at-dispatch plan can be changed in four places.** P1 (resequencing; no dedicated switch, gated by
the same `config.enabled` as other realism, `WS:2191`), P3 (batch cancel and re-queue with possibly new face
cells, `WS:689-714`), D13/P2 (stop swap that decouples pick cell from walk position), and the live
`p.waypoints` array that a policy might read. Freeze points: a dedicated `config.freezePlan` that disables P1,
`batchCancelProb: 0`, and a frozen `IssuedPlan` copy at dispatch.

**R3. The plan is geometry, not time.** The one-shot plan fixes the order of aisles and stops, not when the
picker is in each aisle. Waiting arises from the lock rules (P7, P8) and from other pickers' pick times, which
the planner cannot control. The only temporal lever is `holdSec`. Setup time is random (D17: triangular 60 to
150 s scaled by stop count and picker speed, capped at 165 s after the stagger) and per-picker speeds are
hidden (`walkFactor`, `pickFactor`), which bounds how well any prediction of others' timing can work. This is
the limit the roadmap asks to state.

**R4. The default is not an information level.** `aisleContentionScore` reads true occupancy and forklift
locks, and P1 reads other pickers' remaining pick time. See 4.3.

**R5. Byte-identity of the default policy is fragile in six places.**
(a) Draw order and short-circuits: D13 (`enabled && n>=3 && rng()`), D14 (`enabled && rng()`), then D17 (one
draw), all after planning and before the stagger; a policy that plans differently must not change the count or
order of draws, so the sim must own all three draws.
(b) The `rng-streams` branch moves draws to named streams; in isolated mode every draw changes, so identity
holds only within one rng mode (legacy mode is built for this).
(c) Contention scan details: strict `<`, early exit at score 0, and the first aisle taken in wave-line order
before routing (`WS:1302`), whereas the stagger uses the routed `firstAisleId` (`WS:1365`); both must be
reproduced.
(d) Observation building must not mutate state (section 3), otherwise `traffic.aisles` insertion order and
later behaviour may change (inferred).
(e) Fields consumed elsewhere: `p.firstAisleId`, `p.routeVersion`, `p.pendingItem`, `p.stopTaskMap` and the
`onPickerWaveStart` callback (`WS:1424-1434`) must be written as before.
(f) `unshift` of cancelled batches (`WS:714`) puts them at the front of the pool; any new pool structure must
keep that order.

**R6. L2 has no data source.** No timestamp exists on a pick task; the bus rings hold 350 entries. A
`lastScan` field is needed, and the delayed-confirm and paper cases (D14, `IL:331-336`) mean "last scan"
and "last confirm" differ. Unrecorded moves (`WS:2001-2008`) produce no scan at all.

**R7. The drop-off is nominal.** D11 plans to table `p.index % packStationCount`, but the picker joins a FIFO
queue and takes the first free table (P12). A plan that tries to avoid the packing area cannot, and the choice
ignores station type and channel (`stationType` is not consulted).

**R8. Identity biases that confound a "who gets which batch" study.** Lowest-index idle picker first (D9),
lower id gives way (P5, `routeStep.js:50`), lowest id backs off in a deadlock (P9, `agentPriority` `TG:40-45`),
per-picker lane bias (`TG:28-38`), per-picker break offsets (`WS:367`), per-picker staging bay and approach
(D15). Results may depend on which picker is assigned the long batch. Randomising the assignment or averaging
over rotations is needed (inferred).

**R9. Inbound coupling.** D2/D3 stop dispatch while an urgent receipt is processed and drain all pickers
before a between-wave truck docks (about 20 minutes per truck, per the roadmap). The roadmap decision to keep
picking during inbound will rewrite exactly these lines (step 3). A release or dispatch policy should be hooked
by function (`stepDispatch` gates), not by copying them.

**R10. Realism flag.** `config.enabled` gates D4's draw, D13, D14, P1, P3 and P11. Turning it off changes the
draw count and removes P1, so "realism off" is not a safe way to freeze plans.

**R11. Other work in flight (state when I looked, not a forecast).** Local branches `YUjinEDU/liveness` (head
`20fbea6`) and `YUjinEDU/rng-streams` (head `6c787b5`) differ from `main` only in `scripts/` plus a new unwired
`src/core/sim/rngStreams.js`; their worktrees had no uncommitted source changes except an untracked
`docs/sim/rng-streams-plan.md` in `rng-streams`. The roadmap lists task 2.5a (forklift arbitration, pickup-aisle
lock, aisle-end stalls, off-shift pickers) as in progress; I saw no such source change in these branches
(inferred: it is elsewhere or not yet committed). Roadmap step 5.5 will move `WS` code by subsystem. The files
this design touches are therefore all in flux: `WS` (D1 to D19, P1, P3, P12, P14), `movement/` (P5, P6, P10),
`TG` (P7 to P9, P12, D15), while `routing.js`, `IL` and `rngStreams.js` are not named as under change. Hooks
should be added after 5.5 and 2.5a land, or by function name with a small, separately reviewed adapter.

**R12. `ws.negotiate` is dead** (`TG:289-293`; never assigned). Harmless, but it shows the yield rules were
partly written ahead of the code.

### Open questions for the researcher

1. Pool depth for the baseline (R1), and whether releasing a wave ahead counts as part of the "release" decision.
2. Which event is "the scan" at L2: the scan command or the confirm (R6)?
3. Is `holdSec` allowed to exceed the legacy 165 s cap, and does a held picker count towards `activePickerCount()`?
4. Should P2 (stop swap) be corrected so the walk follows the swap, or kept as is and documented?
5. Should the legacy policy remain as a labelled upper reference line outside L0 to L3?
