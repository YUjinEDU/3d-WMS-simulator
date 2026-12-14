# Movement behaviour

## Evidence and calibration

A means primary research, official guidance or a measured dimension. B means indirect evidence or a value transferred from another setting. C means a simulation choice awaiting site observation. The numerical rules below describe this model. They cannot establish a safe operating distance for a real truck.

| Decision | Evidence | Implementation and assumptions |
|---|---|---|
| Start avoiding before contact | A. [Karamouzas, Skinner & Guy](https://arxiv.org/abs/1412.1082) found that anticipated collision time explains pedestrian interactions. [Van den Berg et al.](https://gamma-web.iacs.umd.edu/ORCA/) share responsibility between agents. | C. Project relative velocity onto the route, predict lateral miss distance and steer over 3.4 s. Each walker bears part of the lateral change. This heuristic has no ORCA linear program or global collision guarantee. |
| Pass on the right | B. The [Korean walking convention](https://www.koreatimes.co.kr/southkorea/20090429/walking-directions-will-be-switched-to-right) motivates a default. | C. In floor coordinates right of +X is +Z. Oncoming traffic favours 1.06 m lateral separation. Crossing traffic yields to earlier arrivals, then priority and stable ID. No global intersection queue. |
| Leave room and slow down | B. [Hall's distance bands in PAS 6463](https://www.bsigroup.com/siteassets/pdf/en/insights-and-media/insights/brochures/pas_6463_final.pdf#page=27) give context for personal distance, roughly 0.45–1.2 m. A. [Seyfried et al.](https://arxiv.org/abs/physics/0506170) measured decreasing speed with greater single-file density. | C. Body radius 0.28 m, following target 0.94 m on foot or 2.05 m with a cart. Divide speed by 1 + 0.055 per neighbour inside 2.2 m. This is a local approximation to the speed–density relationship. |
| Vary pace and turn gradually | B. [DC process research §4](dc-process-research.md) motivates 1.15 m/s with a cart and individual pace variation. | C. Add up to 2.5% stable pace variation and 0.025 lateral steering oscillation. Limit vector acceleration to 1.65/1.25/0.65 m/s² and yaw to 2.4/1.45/0.72 rad/s for walker/cart/truck. Turning spends part of the acceleration budget. A cart pivots 1.02 m ahead of the worker. |
| Park for nearby picks | A. CAD aisle clearance 1.47 m and [vehicle geometry](../src/core/footwear/assets/vehicles.js) 1.00 × 3.05 m. C. [DC research §4.4](dc-process-research.md) discusses cart parking and blocking. | C. A 0.66 × 1.20 m cart offset 0.36 m leaves about 0.77 m free. Park on short same-end spurs of 1–3 picks within 4 m. Keep the reservation through the return. A later opposing trolley waits outside. A blocked entry can add a 0.6–1.1 s acknowledgement. |
| Separate pedestrians and vehicles | A. [OSHA 1910.178(n)(4)](https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.178) covers slowing and warning at restricted visibility. [HSE](https://www.hse.gov.uk/workplacetransport/separating.htm) recommends separating routes and designing crossing points. [KOSHA?s reversing truck case](https://oshri.kosha.or.kr/kosha/data/machine.do?articleNo=437789&attachNo=246025&mode=download) calls for segregated paths and controlled access. | C. Keep the exclusive working-aisle lock. At a junction count one horn on entry. Cap speed at 0.72 m/s near people, reserve 1.25 m beyond the fork tip and body radius, count moving incursions once per episode. A 0.55–0.75 s pause represents acknowledgement. No sensing of gaze. |
| Queue at shared tables | C. No site-specific spacing survey was available. | Three stable table assignments. Waiting positions use 1.04 m pitch with lateral variation up to 0.14 m. Approach the new slot when promoted. I/O retains staggered staging and docks retain truck-length spacing. |

## Scope and reproduction

The pure JS movement kernel reads a frozen peer snapshot. Agent ID and seed determine gait phase without consuming the order or inventory random stream. Heading and velocity round to 10 decimal places to avoid cross-runtime math library differences. The route adapter applies corridor bounds and aisle policy. TrafficGrid remains the authority on entry and can veto a step immediately.

Run with Node 26. Use the legacy OpenSSL provider for webpack.

~~~sh
node scripts/test_movement.js
node scripts/mutation/run_mutations.js --movement
NODE_OPTIONS=--openssl-legacy-provider node scripts/e2e/movement.js
PORT=3041 bash scripts/verify.sh --e2e
~~~

The browser fixture uses the simulator's human, cart, order picker and pack station meshes on a small test floor. Open scripts/e2e/out/movement-preview/index.html after generation and press **T** to toggle trails. In the console, call show("squeeze",95,false) to select scene, tick and top-view flag. Each capture checks every x,z sample against Node for the same initial conditions and 0.05 s step.

| Encounter | Minimum surface gap | Views |
|---|---:|---|
| Opposing carts with a waiting bay | 0.690 m | [Top](../scripts/e2e/out/movement-aisle-top.png) · [Eye](../scripts/e2e/out/movement-aisle-eye.png) |
| Passing a parked cart | 0.093 m | [Top](../scripts/e2e/out/movement-squeeze-top.png) · [Eye](../scripts/e2e/out/movement-squeeze-eye.png) |
| Order picker and pedestrian | 1.294 m | [Top](../scripts/e2e/out/movement-lift-top.png) · [Eye](../scripts/e2e/out/movement-lift-eye.png) |
| Four-way crossing | 0.041 m | Headless |
| Ten walkers, 25/25 encounters on the right | 0.176 m | [Top](../scripts/e2e/out/movement-lanes-top.png) · [Eye](../scripts/e2e/out/movement-lanes-eye.png) |
| Six waiting workers | 0.293 m | [Top](../scripts/e2e/out/movement-packing-top.png) · [Eye](../scripts/e2e/out/movement-packing-eye.png) |

The tests use body discs, oriented rectangles for carts and trucks, and a separating-axis lower bound for rectangle gaps. They check motion at every tick for 32.5 s. The aisle fixture specifies a waiting bay and the lift fixture specifies when the pedestrian starts to cross. Independent adapter checks exercise the actual aisle lock and parking decision. The packing fixture tests people on foot. Mutation runs killed 5/5 movement faults and all 27 existing faults.

These scenarios bound the evidence. Whole-wave tests check reservations, throughput and liveness. They do not certify geometric separation during arbitrary route changes, dispatch, forced stops or unloading. Browser Picking and headless WarehouseSim share steering. Legacy Replay.js still interpolates vehicle animation on a service timer, and the two full applications use different schedules and pick durations. Trajectory equality here applies to identical movement inputs in the fixtures. Production receiving still has no independent drive route. The trail toggle is in the debug viewer.

## Four simulated hours, two forklifts, seed 9173

Baseline from [architecture](architecture.md), confirmed locally before editing. Wait is the wait share of the productivity time split. Rates are lines per picker-hour.

| Pickers | Before | After | Change | Wait before | Wait after |
|---:|---:|---:|---:|---:|---:|
| 1 | 115.9 | 111.9 | −4.0 | 0.0% | 0.0% |
| 3 | 102.2 | 99.4 | −2.8 | 3.4% | 2.9% |
| 6 | 85.2 | 84.1 | −1.1 | 11.5% | 11.6% |
| 8 | 79.0 | 79.2 | +0.2 | 14.0% | 16.0% |

The repository baseline reports roughly 7,000× realtime. On this machine the six-picker smoke went from 548 ms (26,277×) to 808 ms (17,822×) for 14,400 simulated seconds. Wall times vary with load. The warehouse overview used 233 draw calls. The ten fixture views used 26–120.
