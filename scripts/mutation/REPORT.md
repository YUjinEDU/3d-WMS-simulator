# Warehouse test audit

The original checks killed **11/27 (40.7%)** targeted faults. The strengthened checks killed **27/27**. This measures sensitivity to these faults on this revision. Browser coverage and invalid WMS commands remain separate risks.

## Reproduction

From repo root on Node 26 run `node scripts/mutation/run_mutations.js --before` and then `node scripts/mutation/run_mutations.js`. The first command reads the three original scripts from Git at 610cdb3. Both use the checked-out source, so compare at this branch revision. Each suite runs a clean control and then one fresh child process per substitution against a temporary copy. A zero exit on a changed copy means survival. A failed control, missing target, timeout, signal, syntax or import failure aborts the run. The runner restores the copy after each test and deletes its temporary directory. No browser build or yearly run is in the denominator.

| Target script | Before | After |
|---|---:|---:|
| test_inventory.js (day one) | 5/17 | 17/17 |
| test_congestion.js | 6/8 | 8/8 |
| sim_headless.js | 0/2 | 2/2 |

IDs follow the runner's per-file order. K means killed and S means survived.

| ID | Change | Before | After | Evidence or original blind spot |
|---|---|---|---|---|
| I1 | 29 reserve cases | K | K | Aggregate capacity changed |
| I2 | No source debit | K | K | Stock increased |
| I3 | Unslotted counted as stockout | S | K | Bucket sum unchanged |
| I4 | Reserve-only counted as unslotted | S | K | No per-key oracle |
| I5 | Waiting counted as stockout | S | K | One-way check never triggered |
| I6 | Always request below full | K | K | Covered-demand probe |
| I7 | Receive to face even with reserve | S | K | Only direct face receipt tested explicitly |
| I8 | Allow cross-SKU replenishment | S | K | Planner always supplied matching cells |
| I9 | Move seven pairs per case | S | K | Conservation allows oversized moves |
| I10 | Skip first stop | K | K | Length mismatch |
| I11 | Reverse stops only | S | K | Geometry and distance unchanged |
| I12 | Put every box in tote zero | K | K | Unexpected full tote during simulation |
| I13 | Debit missing unit on zero-found short | S | K | No system quantity check at short |
| I14 | Suppress reported-short backorder | S | K | No parent/quantity/status checks |
| I15 | Return success on wrong scan | S | K | Wrong scan never forced |
| I16 | Confirm task as SHORT | S | K | No task lifecycle assertion |
| I17 | Pack straight to SHIPPED | S | K | No intermediate SO assertion |
| C1 | Ignore occupied trolley cell | K | K | Collision detected |
| C2 | Grant forklift with pickers present | K | K | Aisle invariant |
| C3 | Disable deadlock resolver | K | K | Synthetic cycle |
| C4 | Remove simulator call to resolver | S | K | Unit test called resolver directly |
| C5 | Multiply touch time by five | K | K | Throughput dropped |
| C6 | Increase walking speed by 50% | K | K | Actual versus ideal bound |
| C7 | Use Math.random | K | K | Repeat diverged |
| C8 | Force RNG seed 9173 | S | K | All runs requested that seed |
| H1 | Report zero trips | S | K | Printed only |
| H2 | Report zero productivity | S | K | Printed only |

No survivors remain in this set. A preliminary C8 check using productivity alone still passed because the inventory seed independently changed initial stock. The final test samples the simulator stream directly with realism off.

## Static audit and scope

Line numbers refer to 610cdb3.

- scripts/test_inventory.js:104,146,191,217,222,229 trust level counters. A cell-only error could compensate before the final bounds check at 297–299. The verified policy now observes every quantity write and reconciles each transaction. Lines 272,280 depend on seeded fixtures and can skip. Lines 300–305 permit relabelling. The explicit fixture covers empty, pending, reserve-only, unknown, duplicate receipt and partial-case states.
- scripts/test_inventory.js:336 used a stale scale. Lines 363–371 compare the same implementation twice and check axis alignment, which cannot certify graph membership. Stops now match indexed waypoints by identity and coordinates. Line 418 counted unloaded boxes without checking their order. Line 449 allowed almost 20% location error without establishing a cause.
- scripts/test_congestion.js:58–65 depend on the production verifier and write the simulator progress clock during breaks. Lines 83–92 allow zero forklift trips and only print the split. Lines 110–111 really do create fresh instances but use one process, one seed and aggregate KPIs. Lines 116–118 trust rounded accuracy. Tests now track completed trips on an independent clock and check held aisle reservations, tick-level stock, guard invocation, time accounting and individual realism-off bins. Open spaces allow shared cells by design. No claim of continuous physical collision detection or complete reconstruction of stochastic drift is made.
- scripts/sim_headless.js:61–76 could print zero output after running the invariant checker. It now verifies elapsed time, work and trip reporting.
- scripts/e2e/fw2.js:23–33,45–46,464–465 and flow.js:22–36,67 attach Runtime before navigation. Both filtered even errors mentioning Model, omitted browser Log events and tolerated failed evaluations. Flow discarded errors at each flush and exited successfully. Screenshots alone could capture black frames. The new checks retain errors independently, reject protocol/evaluation failures and unexpected WebGL warnings, and sample central scene colors. A textured but incorrect scene or a late rejection after disconnect can still escape.
- scripts/verify.sh:9–13,26–38 ignored unknown flags, silently skipped missing core scripts, relied on a fixed startup delay and parsed human log output. The new checks require core scripts, check server survival and use browser exit status. The adapter and asset gallery were absent on this branch.

## Reference checks and source defects

- docs/sim/dc-process-research.md:88,104,196 gives a 60–120 lines/h calibration target and the Tompkins split cited by de Koster of 50/20/15/10/5 percent. WarehouseSim.js:1036 uses active picker hours. At 6P travel alone was 36.3%, wait 11.5%, search 19.4%, pick 18.6%, setup 10.9%, other 3.2%. The 47.8% comparison in scripts/e2e/REPORT.md folds waiting into travel. The test checks accounting and relative magnitudes without imposing that interpretation.
- src/core/footwear/layout.js:26–34 gives 3 × 6 × 2 = 36 pairs and 7 × 4 × 1 = 28 cases of six. The first ten reserve cells take two cases each. Route tests now use the CAD scale.
- docs/sim/wms-process-reference.md:36–40,49–51,58 requires resolved tasks, OPEN → PICKED → PACKED → SHIPPED, and debit only for units found. A controlled sequence now checks a recorded physical loss, one phantom unit through cycle count, approval exactly once and restored agreement.
- Run `node scripts/test_inventory.js --probe-wms`. It prints `Pending task / batch: PENDING COMPLETED` after releasing one task and immediately completing its batch (InformationLayer.js:560–564). There is no silent-shortfall guard to delete. I14 targets the existing backorder branch. The probe also prints `Direct OPEN ship: SHIPPED` after shipping a newly released order (lines 814–818). Both are command-level reproductions. The normal dispatcher may avoid those calls. These diagnostics are outside the passing gate pending source fixes.

## Verification

[Default verification output](verify.log) includes the build, day one, congestion and headless run. A timed default run took 17.35 seconds including webpack. The separate full-year inventory command covered 9,707 waves and 215,192 lines for each strategy.

[Before](before.log) and [after](after.log) list the child outcomes. Both Chrome scenarios passed on port 3041 with Git Bash and SwiftShader. The initial strict browser run exposed Chromium's default favicon request returning 404 and GL performance diagnostics for ReadPixels. Both are logged separately. Other resource errors, runtime exceptions, console errors and unexpected WebGL warnings fail the test.
