# Movement behaviour

## Walking with a trolley: the rules in force (2026-12-26)

This section describes the engine as it is. The sections after it are the record of earlier steps: their measurements
stand, but the refuge pocket, the parked trolley, the hinge and the squeeze they describe are gone.

**One rig.** The trolley (1.20 × 0.66 m) is what is steered (`movement/cart.js`): in a tick it rolls along its heading,
turns about its own centre (at most 1.25 rad/s) and is nudged sideways (at most 0.3 m/s). The picker is always at the
bar, 1.02 m from its centre, pushing or pulling. Nothing sets a position: a jump is not possible by construction, and
`lib/scene.js` and the watch check it from positions.

**What is solid.** Racks, the packing tables and the walls (`rackClearance.solidsForGrid`). A step into them is not
taken. Other people, their trolleys and trucks are kept clear of by the bodies themselves (`routeStep.keepOff`): a step
that would touch somebody is not taken either, whoever has the right of way.

**The way is not fixed.** What stays fixed is the pick list. On the way:

| Situation | What a picker does | Where |
|---|---|---|
| The next aisle is locked, or somebody in it still picks for more than 15 s | Takes one of the next aisles first when the whole tour grows by at most 25 m; at most 3 times a trip | `picking.resequenceNextAisle`, `routing.rerouteVisits` |
| Somebody is in the way and has the right of way | Makes room: on, back or to one side, to the nearest place that is clear of the other's next steps; whoever stands there makes room in turn | `makeRoom`, `aside.js` |
| Somebody rests or works in the way | Works out its own way round: a search over steps, turns and sidesteps of the rig | `wayOut` |
| A truck comes | Goes out of its lane and waits; walks on when the truck itself has stood for 45 s | `makeRoom`, `trucksNear` |
| In front of the last row (`R:9`, one rack side) | Works at the rack; passes others in the lane further out | `outerLane` |
| Its place near the end of the last row is taken | Waits outside, and lets who has a free place go first | `TrafficGrid.placeTaken` |
| Two aisle mouths at once | Who comes out goes first; who waits stands beside the mouth | `giveWay`, `mayNotEnter` |
| It was sent in among the packing tables, to the wrong side of them, or past the bays | Goes back by the way with room for a trolley: round the end of the row of tables, along behind them until it is past, by the lane between the bays | `fromTables`, `roundTables`, `southOfTables`, `stepOn` |
| A truck stands on the lane by the tables or in a corridor and waits for its aisle | Walks past it on the free side | `truckOnLane`, `truckInLane` |
| Somebody ahead in a narrow aisle walks on | Follows at their pace. The 1.5 m aisle cells hold it back only from somebody who stands | `following.js`, `tryStepPicker` |

**One decision, kept.** Nearly every movement nobody would make had one cause: a choice taken afresh in every tick, at a
threshold that the step itself crosses, so that a step on and a step back took turns. Each such choice is now kept until
it is carried out or has become pointless:

- the line it walks on (`onCourse`), which leg comes first (`legOf`), the side it waits on beside a mouth and the way it
  has begun to turn (`giveWay`), the side it passes on (`beside`);
- aside for a truck: until the truck is well away, by the same geometry that sent it aside (its turning circle included);
- making room to turn at a rack end: until there is room;
- a way round of its own that led back to the same place: not again at once, each time it stands longer (`inVain`), and
  the very same way round not at all for half a minute (`tried.to`);
- how far over it walks beside its line: where there is no room to go further over it stays as far over as it is;
- its place in a queue: kept while it is held up for up to 15 s, and in the last row while it walks round somebody there;
- a truck: it keeps the aisles it has asked for shut until it has them (`fl.asked`), and does not open and shut one.

**Nobody waits for who waits for them.** Each rule for making way is sensible alone; two of them can close a ring. Seven
rings that stopped whole runs, and what opens each of them now:

| Ring | What opens it |
|---|---|
| Somebody stands aside in an aisle for a truck; the truck waits for them to come out of it | After 8 s they go on out (`makeRoom`, `forMe`) |
| A truck waits right in front of the mouth of an aisle for somebody who cannot get out past it | The truck backs up 4 m, or drives off when there is no room behind it (`forklifts.js`, `SHUT_WAIT`) |
| Somebody has to get out of a truck's way, but behind them stands somebody in the two-lane aisle, where nobody else makes room | That one steps back for it (`askedForTruck`) |
| Two at an aisle mouth both have to get out of a truck's turn, and each looks for a place the other would have to leave first | Who asks for the room counts as standing still (`makeRoom`, `fixed`) |
| A truck backs up 2 m for somebody at an aisle mouth, who needs more room than that, and comes back | Each time again before the same people it backs up 2 m further, or drives off (`fl.gave`) |
| Somebody made room in the mouth of an aisle and wants across the corridor; the first in the queue for that aisle waits for the mouth to be free | Out of a mouth is always allowed, across the corridor as well (`TrafficGrid.tryStepPicker`, `leaves`) |
| Two hold each other up in front of the last row, or face to face out of two aisles | After 4 s and 15 s one of them goes back |

Where there is no room for a whole step it takes half or a quarter of one, and does not stop and start again. It arrives at
a pick only at the place itself (`walkTo`): a pick was started from up to 21 m away before.

**Jams by the hundred.** A whole run meets such a knot once in some hundred hours. `scripts/fuzz_movement.js` puts three to
seven pickers and a truck down at random round three neighbouring aisle mouths, each with somewhere to go, and everybody has
to get there within 420 s. It found a defect the whole runs had shown only as a stall now and then: who went through an
aisle from end to end walked 6.5 cm beside its middle, and coming back into the same aisle could not turn the trolley past
the rack end.

**Between two ticks.** The browser draws the way from one tick to the next. Body, turn and trolley are now blended in every
phase, and a trolley only in a tick in which it moved (`renderPose.js`, `trolleyFresh`): before, everybody hopped at the end
of each walk (640 times in 2 h) and a resting picker's trolley was drawn 2 m off. `test_drawn_frames.js` checks frames.

Trucks cross the south floor by one lane north of the parked trolleys (`layout.truckLanes`), or by the strip south of the
packing tables when another truck stands in it. The scene keeps those lanes clear, and shows no truck or loaded trolley
the simulation does not have.

**Checked in every run of the sweep** (`movementWatch.js`; each is a failure): C two pickers or trolleys overlap by more
than 2 cm; K a body or trolley is more than 2 cm into a rack, table or wall; J a picker or trolley moves more than
0.55 m, a truck more than 0.75 m, a trolley turns more than
0.34 rad or a truck more than 0.25 rad in a tick of 0.25 s; X a picker is outside the
building; D a trolley changes direction, rolling or turning, 12 times or more within 20 s; S somebody starts to pick or to
unload more than 1.2 m from the place for it. P, a truck touching a person or a trolley, is new as well. Before, trolleys
overlapping in the corridors were a known limit that no check counted. Scenes: `node scripts/test_walking.js`.

**How often something is still wrong** (2026-12-26, 2,092 runs, 8,500 h, both flows and all three move rules).
Nobody stood still for good, nobody and nothing overlapped, jumped or left the building in any of them. Four runs failed
on something smaller, each of which ended by itself:

- D, twice: with somebody at work on either side in front of the last row, a picker tries one way round and then the other,
  for 15 s at most;
- O, once: a picker who was let into the last row first makes room for somebody and is overtaken in the count of the queue;
- W, once: two who stand face to face at a rack end wait 35 s, and the watch finds no reason written down for one of them.

They are left as they are. Any change of a rule changes every trajectory after it, so a repair is only worth it for what
stops or breaks a run.

## Evidence and calibration

A means primary research, official guidance or a measured dimension. B means indirect evidence or a value transferred from another setting. C means a simulation choice awaiting site observation. The numerical rules below describe this model. They cannot establish a safe operating distance for a real truck.

| Decision | Evidence | Implementation and assumptions |
|---|---|---|
| Start avoiding before contact | A. [Karamouzas, Skinner & Guy](https://arxiv.org/abs/1412.1082) found that anticipated collision time explains pedestrian interactions. [Van den Berg et al.](https://gamma-web.iacs.umd.edu/ORCA/) share responsibility between agents. | C. Project relative velocity onto the route, predict lateral miss distance and steer over 3.9 s. Each walker bears part of the lateral change. This heuristic has no ORCA linear program or global collision guarantee. |
| Pass on the right | B. The [Korean walking convention](https://www.koreatimes.co.kr/southkorea/20090429/walking-directions-will-be-switched-to-right) motivates a default. | C. In floor coordinates right of +X is +Z. Oncoming traffic favours 1.39 m lateral separation in open areas and up to 0.82 m lateral offset inside the 0.87 m usable half-width of 2.30 m cross-aisle corridors (`1.15 m` half-width minus `0.28 m` body radius). Crossing traffic compares intended paths so slowing does not surrender priority. Priority resolves by arrival epoch, loaded cart (`load`), already turning, through-route (`X` axis default), approaching from the right, then stable ID. No global intersection queue. |
| Leave room and slow down | B. [Hall's distance bands in PAS 6463](https://www.bsigroup.com/siteassets/pdf/en/insights-and-media/insights/brochures/pas_6463_final.pdf#page=27) give context for personal distance, roughly 0.45–1.2 m. A. [Seyfried et al.](https://arxiv.org/abs/physics/0506170) measured decreasing speed with greater single-file density. | C. Two 0.28 m body radii plus a 0.55 m buffer give a 1.11 m centre target on foot. The cart following target is 2.05 m. Divide speed by 1 + 0.055 per neighbour inside 2.2 m, excluding parked carts and off-route staging workers for main-route walkers. |
| Vary pace, pass-through & turns | B. [DC process research §4](dc-process-research.md) motivates 1.0–1.15 m/s with a cart (`walkSpeedTrolley = 1.02`, `WALK_SPEED = 1.15` fallback) and individual pace variation. | C. Add up to 2.5% stable pace variation and 0.025 lateral steering oscillation. Limit vector acceleration to 1.65/1.25/0.65 m/s² and yaw to 2.4/1.45/0.72 rad/s for walker/cart/truck. Intermediate `passThrough` waypoints skip the full-stop braking curve; corners slow briefly (~0.55–0.85×) only on real turns instead of braking to zero at every support-graph bend. Per-picker `LANE_BIASES` (±0.14–0.44 m) and dynamic tolerances (0.91–1.05 m) vary corner arcs. |
| Yield at aisle ends & look ahead | A. CAD aisle clearance 1.47 m. B. [Leroy et al. 2025](dc-process-research.md) report ~5–15% tour route deviations. | C. When an aisle is locked by a forklift or opposing picker, waiting pickers step aside into the rack-end pocket (`cx ± 0.68 m`, `z = edge ± 1.35 m`) leaving the corridor through-lane open, instead of freezing in the travel lane. Look-ahead checks the next aisle before entry: if locked and the following same-corridor U-turn aisle is free, the route swaps the two blocks (logged in `routeDeviations`); otherwise the picker eases down within 2.5 m of the mouth. |
| Off-route staging & shift exit | C. Site-layout assumption derived from `zone` and `packTables` bounds (`TrafficGrid.stagingZone`). | C. Pickers spawn in a 2×4 grid (`1.5 m` Z pitch × `3.0 m` X pitch, south of packing tables and east of the green pedestrian walkway), perform wave setup (`60–150 s`) and scheduled breaks there, and walk to/from routes with zero teleporting. Pickers in staging (`setup`/`idle`/`break`) are `offRoute` to main-route traffic. After unload with no pending batches/waves (or `autoRelease` off), pickers walk back to staging and go `off_shift` (hidden in render). |
| Render interpolation | C. Fixed 0.25 s sim step rendered at frame rate. | `Picking.syncFromSim` interpolates walking poses (`travel`, `queue_unload`, `to_staging`) by `alpha = sim._accum / FIXED_DT` between `prevX/Z/Heading` and current tick pose without altering simulation state. |
| Park for nearby picks | A. CAD aisle clearance 1.47 m and [vehicle geometry](../../src/core/footwear/assets/vehicles.js) 1.00 × 3.05 m. C. [DC research §4.4](dc-process-research.md) discusses cart parking and blocking. | C. A 0.66 × 1.20 m cart offset 0.36 m leaves about 0.77 m free. Park on short same-end spurs of 1–3 picks within 4 m. Keep the reservation through the return. A later opposing trolley waits outside. A blocked entry can add a 0.6–1.1 s acknowledgement. |
| Separate pedestrians and vehicles | A. [OSHA 1910.178(n)(4)](https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.178) covers slowing and warning at restricted visibility. [HSE](https://www.hse.gov.uk/workplacetransport/separating.htm) recommends separating routes and designing crossing points. [KOSHA’s reversing truck case](https://oshri.kosha.or.kr/kosha/data/machine.do?articleNo=437789&attachNo=246025&mode=download) calls for segregated paths and controlled access. | C. Keep the exclusive working-aisle lock. At a junction count one horn on entry. Cap speed at 0.72 m/s near people, reserve 1.25 m beyond the fork tip and body radius, count moving incursions once per episode. A 0.55–0.75 s pause represents acknowledgement. No sensing of gaze. |
| Queue at shared tables | C. No site-specific spacing survey was available. | Each of the 1-8 staffed packing tables has one assigned drop point at its CAD anchor. Waiting places (`TrafficGrid.waitSpot`) are 0.8 m apart on free floor, trolley clear of the corridor. Workers steer tangentially around projected positions up to 2.2 s ahead, sharing the correction as adjacent approaches converge. Approach the new slot when promoted. I/O retains staggered staging and docks retain truck-length spacing. |

## Scope and reproduction

The pure JS movement kernel reads a frozen peer snapshot. Agent ID and seed determine gait phase without consuming the order or inventory random stream. Heading and velocity round to 10 decimal places to avoid cross-runtime math library differences. The route adapter applies corridor bounds and aisle policy. TrafficGrid remains the authority on entry and can veto a step immediately.

Run with Node 26. Use the legacy OpenSSL provider for webpack.

~~~sh
node scripts/test_movement.js
node scripts/test_inventory.js --all
node scripts/mutation/run_mutations.js
NODE_OPTIONS=--openssl-legacy-provider node scripts/e2e/movement.js
PORT=3041 bash scripts/verify.sh --e2e
~~~

See [test and mutation output](../img/movement/movement-results.txt). Fresh captures go to the ignored scripts/e2e/out directory. The reviewed images below are versioned under docs/img/movement.

The browser fixture uses the simulator's human, cart, order picker and pack station meshes on a small test floor. Open scripts/e2e/out/movement-preview/index.html after generation and press **T** to toggle trails. In the console, call show("squeeze",95,false) to select scene, tick and top-view flag. Each capture checks every x,z sample against Node for the same initial conditions and 0.05 s step.

| Encounter | Minimum surface gap | Views |
|---|---:|---|
| Opposing carts with a waiting bay | 0.690 m | [Top](../img/movement/movement-aisle-top.png) · [Eye](../img/movement/movement-aisle-eye.png) |
| Constrained exception, passing a parked cart | 0.097 m | [Top](../img/movement/movement-squeeze-top.png) · [Eye](../img/movement/movement-squeeze-eye.png) |
| Order picker and pedestrian | 1.294 m | [Top](../img/movement/movement-lift-top.png) · [Eye](../img/movement/movement-lift-eye.png) |
| Four-way crossing | 0.663 m | Headless |
| Ten walkers, 25/25 encounters on the right | 0.574 m | [Top](../img/movement/movement-lanes-top.png) · [Eye](../img/movement/movement-lanes-eye.png) |
| Six waiting workers | 0.524 m | [Top](../img/movement/movement-packing-top.png) · [Eye](../img/movement/movement-packing-eye.png) |
| Picker staging zone (6P in setup) | — | [Staging](../img/movement/picker-staging.png) |
| Corridor / corner encounter | — | [Corner](../img/movement/corner-encounter.png) |

The project applies 0.45 m as a minimum **surface** gap in open areas. This modelling choice has not been validated as an industrial threshold. The 1.47 m aisle with a parked trolley is the only constrained exception (0.05 m minimum). Moving vehicles require at least 1.0 m in the fixture. Counterflow and the constrained pass must begin steering more than 3.4 s before predicted contact.

Across seeds 1, 2, 3, 42, 43, 100, 111, 9173, 12345 and 55555, the smallest measured gaps were 0.663 m at the crossing, 0.553 m in counterflow and 0.522 m at packing.

The tests use body discs, oriented rectangles for carts and trucks, and a separating-axis lower bound for rectangle gaps. They check motion at every tick for 32.5 s. The aisle fixture specifies a waiting bay and the lift fixture specifies when the pedestrian starts to cross. Independent adapter checks exercise the actual aisle lock and parking decision. The packing fixture tests people on foot. Mutation runs killed 6/6 movement faults, including a reduced personal-space buffer, and all 27 existing faults.

## Phase 6C integration

WarehouseSim advances the simulation in 0.25 s ticks using the same CAD layout in Chrome and Node. Picking renders each wave worker and transforms the parked trolley pose into rig coordinates. The independent single-box inspection tool remains available. The trail toggle belongs to the debug viewer.

The vehicle adapter advances replenishment pickups, put-away, charger trips, inbound and outbound trucks, and the Bay B jack through the same acceleration and turning calculation. Trucks use segregated dock lanes. The jack returns empty after loading. The model treats rack rows as barriers between aisles. A waiting picker clears both legs of the truck turn, then returns to the aisle entrance before walking to the shelf.

The 30-minute browser and headless comparison matched all ten checked KPIs for three pickers and four packers, including 96 picked pairs, 12 shorts, 7 completed trips and 1 put-away.

The six controlled encounters test geometric separation. The full runs check cell reservations, liveness, order status, inventory and selected browser KPIs. They do not prove continuous geometric separation for all dispatches, rack approaches or unloading actions.

## Four simulated hours, four packers, two forklifts, seed 9173

The baseline is the [Phase 6C report](../../scripts/e2e/REPORT.md). Wait is the wait share of the productivity time split. Rates are lines per picker-hour.

| Pickers | 6C baseline | Integrated | Wait | Picked orders | Packed | Shipped |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 119.7 | 116.0 | 0.0% | 62 | 62 | 62 |
| 3 | 104.1 | 102.7 | 3.0% | 118 | 118 | 112 |
| 6 | 85.6 | 82.7 | 15.8% | 184 | 182 | 176 |
| 8 | 75.5 | 75.7 | 18.0% | 210 | 208 | 205 |

The six-picker run completed 12 put-aways, 2 charging events, 11 Bay A cage loads, 13 Bay B pallet loads and 24 truck departures. Mean dock-to-stock time rose from 85.9 s to 271.9 s. The integrated model includes turning, braking and waiting near pedestrians. A separate test drives a Bay C overflow departure and a low-battery charging trip.

The six-picker smoke took 1,472 ms (9,783× realtime) for 14,400 simulated seconds. Wall times vary with load. The warehouse overview used 249 draw calls. The ten fixture views used 26-120.

## Picker motion realism update (rebased on `8a907ed`, seed 9173, 4 h)

Eliminating full-stop braking on intermediate `passThrough` waypoints, softening turn speed scaling on long legs, excluding off-route staging pickers from main-route crowd counts, and adding staging-zone spawn/setup/exit/break walks restored unblocked travel speed and smooth 60 fps render interpolation:

| Pickers | `main f568ea0` travel speed (m/s) | Branch travel speed (m/s) | `main` lines/h | Branch lines/h | `main` wait % | Branch wait % | `main` blocks | Branch blocks |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 1.068 | 1.110 | 104.9 | 100.9 | 0.0% | 0.0% | 0 | 0 |
| 3 | 1.010 | 1.041 | 91.4 | 88.3 | 7.0% | 5.4% | 57 | 60 |
| 6 | 0.940 | 0.961 | 78.2 | 72.9 | 14.2% | 13.6% | 185 | 222 |
| 8 | 0.891 | 0.895 | 68.7 | 65.4 | 19.3% | 20.3% | 298 | 400 |

- Movement gaps (`scripts/test_movement.js`): crossing `0.693 m`, lanes `0.635 m` (`25/25 right`), packing queue `0.524 m`, squeeze `0.097 m`, lift `1.294 m`, aisle `0.690 m`.
- THÖR empirical open-room check (`node scripts/validate_movement.js`, `n = 9`, `300 s @ 10 Hz`): `p5` path efficiency `0.87` (`f568ea0`) → `0.86` (branch; THÖR `0.78–0.88`), mean speed `0.94` → `0.93 m/s` (`p50 = 0.96 m/s`), `p5` passing min separation `0.71` → `0.68 m`.

## Browser regression diagnosis

The failing movement and Phase 6C logs both recorded WebGL context 0x72240062e200 at localhost:3043. The original runner attached to the first tab on CDP port 9336. Another navigation could replace the debug page mid-test. The observed stack at fw2.js:385 reads the missing debug handle *before* calling setPickerCount. In the separate 3045 attempt, the server recorded EADDRINUSE and the already-running service returned another worktree’s bundle. The stack at fw2.js:474 was the depot selector after a navigation timeout. The null-cell failure had no independent stack available for attribution.

The runner now uses a fresh profile and Chrome-assigned debugging port, verifies its browser endpoint and checks the served app.js against the local build. It waits for the actual depot and rendered scene, logs top-level navigations and exception stacks, and reports page state on evaluation failures. Three sequential isolation runs passed on port 3046 using the original movement model. Full verification on port 3041 rebuilt the simulator with the larger personal-space buffer.

## In-aisle motion and rack clearance

### Root-cause diagnosis (baseline `d8cafdb`, seed 9173, 4 h)

Instrumenting per-tick body discs (`r = 0.28 m`) and trolley oriented bounding boxes (`1.20 × 0.66 m`, pushed `1.02 m` ahead of the picker along heading or parked at `p.park`) against the 25 ground-level rack runs (`level === 1`, `RACK_DEPTH = 1.524 m`) revealed four structural causes behind the user-reported slow in-aisle motion and rack penetration:

1. **Unconstrained 180° U-turns inside 1.47 m narrow aisles.** In `src/core/sim/movement/index.js`, `turnScale` stayed at `>= 0.55` whenever `cart && distance > 1.2`, even at `|delta| ≈ π`. After a pick stop, a reversing picker drove forward at `0.55–0.68 m/s` while yawing at `1.45 rad/s`, carving a `~1.0 m` radius semicircle straight through the adjacent rack face (body penetration up to `0.28 m`, trolley penetration up to `1.44 m`) while crawling for ~2 s.
2. **Aisle-mouth corner cutting and trolley swing.** At corridor-to-aisle transitions, the picker kept moving north/south while turning `90°`, overshooting `aisleZ` by up to `0.56 m` into the rack corner. Because the trolley was only a render-time `+1.02 m` offset on the rig (`Picking.js`) with no physical pose or rack check in the sim, turning swung the trolley nose across the rack ends (`3,204` trolley overlap ticks at aisle mouths in 6P).
3. **Symmetric corridor lane offsets on asymmetric outer corridors (`LC` / `RC`).** CAD measurements give `2.016 m` / `1.716 m` from `ccX` to the left/right racks, but only **`0.891 m`** from `lcX` (`-23.404`) and `rcX` (`23.084`) to the adjacent rack ends (`-22.512` and `22.193`). Clamping `routeStep.js` lane offsets to `±0.78 m` and rack-end pockets to `±0.68 m` symmetrically placed bodies (`+0.28 m` radius) and trolleys (`+0.33 m` half-width) directly inside the outer rack ends (`10,089` corridor body overlaps and `11,520` corridor trolley overlaps in 6P).
4. **Waiting-pocket spin & tight north-side parking.** Pickers waiting in a rack-end pocket (`give way at aisle end`) orbited the refuge point at `0.001–0.004 m/s`, dragging aisle-entry `p5` speed down to `0.005 m/s` (`6P`) / `0.014 m/s` (`3P`). Meanwhile, in north aisles (`Aisles 1–8`), the CAD centerline sits `0.670 m` from the north rack face (`0.804 m` from the south face), so `parking.js`'s `±0.36 m` lateral offset and `Picking.js`'s render-only `±0.36 m` transfer shift pushed a `0.33 m`-half-width trolley `2 cm` into the north rack (`5,776` transfer trolley overlaps in 6P).

Baseline counts (`d8cafdb`, 4 h, seed 9173):
- **3 pickers:** `4,758` body overlaps (`mouth: 313`, `aisle: 1,738`, `corridor: 1,878`, `other: 829`), `10,400` trolley overlaps (`travel: 6,536`, `transfer: 3,864`). In-aisle speed: `p5 = 0.539`, `p50 = 1.060`, `mean = 1.025 m/s` (entry `p5 = 0.014`, `mean = 0.872 m/s`; leave-stop `p5 = 0.312`, `mean = 0.753 m/s`).
- **6 pickers:** `15,203` body overlaps (`mouth: 438`, `aisle: 3,241`, `corridor: 10,089`, `other: 1,435`), `23,751` trolley overlaps (`travel: 17,966`, `transfer: 5,776`, `to_staging: 9`). In-aisle speed: `p5 = 0.313`, `p50 = 0.979`, `mean = 0.942 m/s` (entry `p5 = 0.005`, `mean = 0.748 m/s`; leave-stop `p5 = 0.312`, `mean = 0.723 m/s`).

### Fix implemented (`rackClearance.js`, `routeStep.js`, `movement/index.js`, `parking.js`, `Picking.js`)

- **Sim-owned physical trolley pose (`src/core/sim/movement/rackClearance.js`):** Each picker's trolley (`1.20 × 0.66 m`, pushed `1.02 m` ahead or parked) is computed every sim tick in `routeStep`, clearance-checked against all 25 ground-level rack runs (body disc `r = 0.28 m` + OBB-AABB SAT check with `1.5 cm` margin), and stored on `motion.state(id).trolley` / `prevTrolley`. `Picking.syncFromSim` renders the trolley strictly from the interpolated sim pose and removes the render-only `±0.36 m` transfer shift.
- **Rack-safe corridor bounds & aisle-mouth alignment (`routeStep.js`):** Outer corridors (`LC` / `RC`) clamp lane offsets and waiting pockets asymmetrically (`>= 0.38 m` clear of rack ends), settled waiting pickers hold cleanly instead of orbiting at `0.002 m/s`, and corridor-to-aisle entries align with the true aisle clear midpoint (`aisleClearBand`) before entering.
- **In-aisle pivoting & cruise (`movement/index.js`, `parking.js`):** Narrow-aisle turns (`narrowTurn`) pivot cleanly in place without driving sideways into racks (`turn = 2.4 rad/s` for stationary 4-caster swivel; `turnScale = 1` for `|delta| <= 0.42 rad`), and parked-trolley lateral offset in `parking.js` is tightened from `0.36 m` to `0.28 m` to clear the `0.670 m` north half-width in Aisles 1–8.
- **View:** [Aisle-mouth turn clearance](../img/movement/turn-clearance.png)

### Before vs after (4 h, seed 9173, `4 PK + 2 FL`)

| Metric | 3P Before (`d8cafdb`) | 3P After | 6P Before (`d8cafdb`) | 6P After |
|---|---:|---:|---:|---:|
| Body-rack overlaps (ticks) | `4,758` | **`0`** | `15,203` | **`0`** |
| Trolley-rack overlaps (ticks) | `10,400` | **`0`** | `23,751` | **`0`** |
| In-aisle speed `p5 / p50 / mean` (m/s) | `0.539 / 1.060 / 1.025` | `0.208 / 0.979 / 0.960` | `0.313 / 0.979 / 0.942` | `0.205 / 0.979 / 0.907` |
| In-aisle cruise `p5 / p50 / mean` (m/s) | `0.979 / 1.190 / 1.112` | `0.979 / 1.190 / 1.106` | `0.706 / 1.121 / 1.034` | `0.706 / 1.121 / 1.034` |

| Pickers | Before `lines/h` | After `lines/h` | Before `wait %` | After `wait %` | Before blocks | After blocks |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | `100.9` | `98.9` | `0.0%` | `0.0%` | `0` | `0` |
| 3 | `88.3` | `83.8` | `5.4%` | `7.3%` | `60` | `59` |
| 6 | `72.9` | `71.5` | `13.6%` | `14.5%` | `222` | `207` |
| 8 | `65.4` | `66.1` | `20.3%` | `18.6%` | `400` | `288` |

Note: Lower `p5` in-aisle speed (`~0.21 m/s`) reflects genuine stationary 180° cart-pivot ticks inside narrow aisles (previously pickers drove forward at `0.55–0.68 m/s` through steel racks while turning); mid-aisle cruise (`p50 = 1.12–1.19 m/s`, `mean = 1.03–1.11 m/s`) and strictly inside-aisle travel (`mean = 0.984 m/s`, `p50 = 1.121 m/s` in `test_movement.js`) stay inside the realistic `0.8–1.15 m/s` band. Mutation testing (`node scripts/mutation/run_mutations.js --movement`) kills `10/10` movement faults, including disabling `RACK_CLEARANCE_ENABLED` (`6,785` body overlaps detected).


## Platoons and stop-and-go

### Baseline diagnosis (`d8cafdb`, 4 h, seed 9173, 4 PK + 2 FL)

Instrumenting every blocked episode (`TrafficGrid.waitState`) and every unblocked slow-down tick (`phase === "travel"`, `v < 0.15 m/s`) across 3, 6 and 8 pickers shows why 3-picker platoons exhibit frequent stop-and-go despite wider corridors:

| Pickers | Total blocks | Short (`<= 2 s`) | Follower stopped behind moving same-dir leader | `queued behind X` (same-dir moving) | `aisle queue` (same-dir moving) | `aisle busy` (same-dir moving) | `give way at aisle end` (same-dir moving) | Unblocked soft-stop ticks (`v < 0.15 m/s`) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 3 | 60 | 6 (10.0%) | 7 (11.7%, 31.0 s) | 16 (0) | 2 (2) | 11 (4) | 31 (1) | 420 |
| 6 | 222 | 62 (27.9%) | 50 (22.5%, 157.3 s) | 82 (31) | 12 (6) | 31 (7) | 93 (6) | 1,711 |
| 8 | 400 | 106 (26.5%) | 84 (21.0%, 137.8 s) | 125 (52) | 40 (10) | 60 (11) | 169 (11) | 4,002 |

Location breakdown of baseline blocks (8P): `corridor` 264 (13,936.5 s), `aisle` 111 (1,534.0 s), `open` 25 (187.8 s).

Five root causes drive the stop-and-go behaviour:

1. **No lateral overtaking in wide corridors / open floor (`movement/index.js`).** When a faster picker catches a slower or stopped same-direction picker in a 2.30 m cross-aisle corridor or open floor, the follower brakes to match speed or stops (`v = 0`) instead of stepping laterally into the free half of the corridor to overtake. This causes 1,711 (6P) and 4,002 (8P) unblocked `v < 0.15 m/s` ticks.
2. **1-cell forward lookahead cell lock (`TrafficGrid.tryStepPicker`).** Every moving picker reserves both its current 1.5 m aisle cell and a 1.5 m forward `ahead` cell (3.0 m total), while `Movement.step` ignores non-parked peers inside narrow aisles (`if (a.narrow && !b.parked) continue`). A same-direction follower therefore runs at full speed into the leader's cell lock, triggers `queued behind X` + `motion.stop()` (`v = 0`), then accelerates again every 1.5 m. This produces 31/82 (6P) and 52/125 (8P) `queued behind X` stops behind a **moving** leader.
3. **Premature `aisle.pickerQueue` locking (`TrafficGrid.tryStepPicker`).** Checking `ahead.kind === "aisle"` while still in the corridor pushes passers-by and distant entrants into `aisle.pickerQueue`, blocking another picker from entering an empty aisle (`aisle queue`) even when the queued peer is >20 m away at the opposite corridor.
4. **Limited aisle re-sequencing (`WarehouseSim.resequenceNextAisle`).** Re-sequencing is capped at once per wave (`!p.resequencedCount`) and only checks the immediately following U-turn block, so followers wait behind long picks even when an adjacent same-corridor aisle is free.
5. **Platoon formation at dispatch (`WarehouseSim.stepDispatch`).** Idle pickers are dispatched in the same tick and pull batches strictly FIFO, so multiple pickers leave staging within seconds of each other targeting the same first Class-A aisle (8P: 14 departures within 10 s of the previous picker; 4 targeting the same first aisle within 30 s).

### Fixes implemented (all new spacing/stagger constants are Grade C / synthetic assumptions)

1. **Active lateral overtaking in wide spaces (`src/core/sim/movement/following.js`):** In cross-aisle corridors (`>= 2.30 m`) and open floor (`!a.narrow && !a.queue`), a picker behind a slower or stopped same-direction peer checks oncoming and passing-lane clearance, prefers passing on the left (`-RIGHT`, keep-right convention) or the open side up to `0.82 m` (cart) / `1.25 m` (unloaded), and merges back without stopping. Corridor and open-floor cells remain exempt from discrete 1.5 m cell locks.
2. **Smooth convoy following in 1.47 m narrow aisles (`following.js`, `TrafficGrid.js`):** Inside single-file picking aisles where trolleys cannot pass, a same-direction follower matches the leader's speed with a `1.95 m + 0.35 * v` centre-to-centre headway (Grade C; exceeds 1.5 m cell width) instead of colliding with a 1-cell forward `ahead` reservation. `TrafficGrid.tryStepPicker` reserves only `cur` + `next` narrow-aisle cells, removes premature `ahead` corridor queueing, and tracks `agentAisle` cleanly across minor lateral squeezes.
3. **Dispatch de-clustering & long-pick re-sequencing (`WarehouseSim.js`):** `stepDispatch` selects the pending batch with lowest first-aisle contention (deterministic FIFO tie-break) and staggers staging departures by `9 s` (`14 s` when targeting the same first aisle, Grade C). Look-ahead re-sequencing also triggers when a target aisle has a picker stopped with `> 15 s` remaining pick time (keeping total route deviations inside the ~5–15% empirical band).
4. **Hot-path optimization (`TrafficGrid.js`, `WarehouseSim.js`, `movement/index.js`):** Corridor-first binary-search `classify()`, cached `stagingZone()` and `laneBiasFor()`, zero-allocation `tryStepPicker`/`holdForPick` cell updates, O(1) `agentQueuedAisle` cleanup, fast-path `detectAndResolveDeadlocks()`, and single-loop peer snapshot construction.

### Before (`d8cafdb`) vs After (4 h, seed 9173, 4 PK + 2 FL)

#### Fleet KPIs & travel speed

| Pickers | `lines/h` (before → after) | `wait %` (before → after) | Blocked events (before → after) | Mean travel speed m/s (before → after) | Deadlocks |
|---:|---:|---:|---:|---:|---:|
| 1 | 100.9 → 100.9 | 0.0% → 0.0% | 0 → 0 | 1.110 → 1.110 | 0 |
| 3 | 88.3 → 87.8 | 5.4% → 4.5% | 60 → 60 | 1.041 → 1.042 | 0 |
| 6 | 72.9 → 72.5 | 13.6% → 15.3% | 222 → 206 (-7.2%) | 0.961 → 0.955 | 0 |
| 8 | 65.4 → 66.3 | 20.3% → 17.8% | 400 → 272 (-32.0%) | 0.895 → 0.897 | 0 |

#### Stop/block breakdown & stops converted to overtakes by location kind

| Pickers | `queued behind X` behind moving leader (before → after) | `aisle queue` (before → after) | Short `<= 2 s` stops (before → after) | All `sameDir_moving` blocks (before → after) | Corridor blocks (before → after) | Aisle blocks (before → after) | Open blocks (before → after) | Overtakes (`corridor / open / aisle`) |
|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 3 | 0 → 0 | 2 → 0 | 6 → 6 | 7 → 4 | 40 → 28 | 16 → 32 | 4 → 0 | **18** (`12 / 6 / 0`) |
| 6 | 31 → 4 (-87%) | 12 → 0 | 62 → 48 | 50 → 31 | 151 → 153 | 66 → 53 | 5 → 0 | **117** (`100 / 17 / 0`) |
| 8 | 52 → 9 (-83%) | 40 → 0 | 106 → 54 (-49%) | 84 → 33 (-61%) | 264 → 190 (-28%) | 111 → 72 (-35%) | 25 → 10 (-60%) | **189** (`172 / 17 / 0`) |

- Zero trolley overtaking occurs inside 1.47 m narrow aisles (`aisle = 0`), while `18 / 117 / 189` wide-space encounters (3P / 6P / 8P) are resolved by active lateral overtaking instead of stopping behind slower/stopped peers.
- Multi-seed stress check (6P & 8P × seeds `9173, 1, 2, 42, 100`, 4 h each): `0` deadlocks across all 10 runs.



## Aisle access, forklift traffic and liveness (step 2.5a)

The rules below are simulation rules (grade C unless stated), not a validated operating procedure. Grades follow the convention at the top of this file.

### Forklift traffic (`movement/forkliftTraffic.js`, `WarehouseSim.driveForklift`, `TrafficGrid`)

| Rule | Evidence | Implementation |
|---|---|---|
| A forklift drives only along a route it has reserved; two reservations never overlap | A. Body 1.00 × 3.05 m ([vehicles.js](../../src/core/footwear/assets/vehicles.js)). B. [HSE](https://www.hse.gov.uk/workplacetransport/separating.htm) separation of vehicle routes. | C. The route is a chain of capsules of radius `ROUTE_R` around the footprint axis, plus a disc of `PIVOT_R` at every pivot; a request is granted atomically when it overlaps no other forklift's hold, and the hold shrinks as the truck drives. A route into an aisle another forklift is in or routed through is refused (neither could leave past the other); the aisles a granted route claims (`routeAisles`, read by aisle-exclusive dispatch) drop out as the body leaves them and the rest of the path does not re-enter them. A truck redirected while driving keeps its current leg to the next corner (the via) so it does not turn at speed; once at rest without a granted route it plans both trunks again from where it stands (CLASS-BASED 8P seed 18: the via corner's pivot disc met the other truck parked at home, 667 s). Dispatch does not send a truck to a pickup whose stop (`PIVOT_R` disc) meets the other truck's current hold: the staging pallets are about 1.6 m apart, closer than two trucks (CLASS-BASED 6P seeds 56 and 63, 8P seed 96: each truck's next stop lay in the other's footprint or turn disc). Shape distance is segment to segment, also for a point (a pivot disc) against a leg. A forklift standing in an aisle wait holds only its footprint (at rest its braking envelope is empty) and the stretch of its path from there into the mouth of the aisle it waits for: it releases the rest of its reservation and its look-ahead locks, stays the waiter of that aisle, and re-reserves the rest of its path before moving on. Standing means neither translating nor turning: a truck still driving to its stop-short point, or turning in place at a corridor corner towards the aisle it waits for, keeps its granted route (a pivot sweeps the `PIVOT_R` disc, not only the footprint); it shrinks on its first still tick (CLASS-BASED 8P seed 9173: FL2 pivots at the corner x 1.86, z 24.71 for 8 ticks from 2114 s, then drives south to its stop at z 22.04 and shrinks there). No other forklift is granted a route through that hold, the aisle its body is in or the aisle it waits for. (Without the stretch to the mouth, a second forklift could be granted a stop between the waiting truck and its aisle and the two would hold each other: CLASS-BASED 6P seed 94.) It does not start a corridor crossing whose stopping point would leave its body in the aisle behind it. Forklifts do not brake for each other in the kernel: the reservation is the only forklift-forklift rule. |
| Exclusive aisle lock that follows the body | A. CAD aisle clearance 1.47 m. B. [OSHA 1910.178](https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.178), [KOSHA](https://oshri.kosha.or.kr/kosha/data/machine.do?articleNo=437789&attachNo=246025&mode=download) controlled access. | C. A forklift holds the lock of every aisle one of its `BODY_SAMPLES` is in, and of every aisle its path enters within `LOCK_LOOKAHEAD`; a refused lock stops it `STOP_SHORT` before the first pose that would enter and registers it as the aisle's waiter. A waiting forklift closes the aisle to new pickers and goes in before any queued picker. Checked every tick by the liveness watch (L). |
| A picker in a stopped forklift's way clears it | C. | A forklift stopped by a picker for over `FORKLIFT_CLEAR_AFTER` asks it to clear its route (`requestClear`); the picker treats the truck like one working its own aisle for `CLEAR_SECONDS` after the last request. A walker in a stop cycle with another walker gets right of way for `ROW_SECONDS`, during which that peer may not slow it below `ROW_CRAWL`. |
| Rule D: step into an aisle opening when the truck's lane leaves no room | A. Strip from vehicle geometry and `CLEARANCE` (0.5 + 0.28 + 1.25 = 2.03 m); trolley 1.20 × 0.66 m pushed 1.02 m ahead. | C. A picker standing in a forklift's corridor lane (within `TRUCK_BAND` of the truck's remaining corridor stretch) steps into the nearest qualifying aisle opening within `REFUGE_MAX_DIST`: no forklift in, routed through or bound for it, not where the truck turns, no picker inside, not claimed by another refuge (`REFUGE_CLAIM_SECONDS`). It walks along the corridor to `REFUGE_PIVOT` from the corridor centre, then straight in to `REFUGE_OFFSET` from the lane, waits with reason `refuge for forklift FLx`, and walks back to where it left its route once the truck has passed (at most 300 s). With no opening it clears the stretch along the corridor. A picker in refuge keeps its aisle queue place (rule F). |

### Rule F: aisle entry in arrival order (`TrafficGrid.noteAisleWaiter`, `queueHead`, `routeStep`)

Every picker waiting to enter an aisle, at either mouth or in a rack-end pocket, is a member of that aisle's `pickerQueue` in the order it first waited. Its place is renewed every tick it waits for or walks to the aisle (also while standing in a rule-D refuge) and lapses after `QUEUE_GRACE` unseen (it was re-sequenced, went on break or left). Only the queue head may enter, also when it could follow a traverse platoon; a later arrival waits in a pocket with reason `aisle queue (Px)`. A forklift registered as the aisle's waiter goes first. So no waiter is overtaken: each one waits at most for the occupants ahead of it and the pickers that queued before it. Known gap outside `movement/`: the foot-only return walk to staging (`WarehouseSim`, `tryStepPicker` with `hasTrolley: false`) crosses aisle cells without the rule F check. Closing it is not a few lines: counted by the watch, it passes an earlier waiter in 64 of 100 RANDOM 6P and 82 of 100 RANDOM 8P runs (the return walk cuts through aisles), and simply holding the walker back for an empty aisle's queue head deadlocks when that head is queued behind the walker (RANDOM 8P seed 21). It needs a rule for walkers without a queue place, e.g. a corridor detour.

A pocket waiter that a picker has been held behind (kernel stop `queued behind`) for over `CROWD_SECONDS` takes one more pocket slot (1.18 m) of room: a picker turning into the aisle across the corridor sweeps the first pocket with its trolley. It returns once that wait clears.

### Liveness watch (`scripts/lib/movementWatch.js`, `scripts/test_liveness.js`)

G1 gridlock, G1b picker stall, G1f forklift stall, W silent stop (`SILENT_SEC`), L unlocked aisle, V forklift overlap, O overtake. A wait of 600 s or more is a **long-occupancy wait (LO)**, not a stall, while the waiter's recorded blocker is a picker working in the aisle it is queued for, a queue member ahead of it, the aisle's waiting forklift, or (inside an aisle) a working occupant ahead of it, directly or behind others who wait for it there (since 2026-12-27; before, the third in such a line was reported as G1b). Working = new waypoint or stop within `OCCUPANCY_PICK_SEC`, or in a pick for at most its drawn duration + `TRANSFER_SLACK` (one realism pick can take over 120 s). G1b / G1f count only stall time (no route progress minus LO ticks); LO episodes are listed with their durations and excuse nothing in `test_unit_conservation.js`. `test_liveness.js` runs 61 runs by default (in `verify.sh`), 411 with `--full`, 16 with `--quick` (mutation runner).

### Constants (step 2.5a; checked against `0144afb`: all are new except the removed same-entrance exception, last row)

| Constant | Value | Grade | Basis |
|---|---:|---|---|
| `BODY_SAMPLES` | −1.0, 0.225, 1.45 m | A/C | Body axis points ~0.3 m inside each end of the 3.05 m body (A geometry, C sampling). |
| `ROUTE_R` | 0.71 m | A | √(0.5² + 0.5²): covers the 0.5 m half-width corners. |
| `PIVOT_R` | 1.96 m | A | `FOOT_FRONT` 1.25 + `ROUTE_R`: the disc swept by a pivot in place. |
| `RESERVE_GAP` | 0.10 m | C | Gap between two reservations. |
| `LOCK_LOOKAHEAD` | 6.0 m | B | > braking distance at 1.65 m/s and 0.65 m/s² (2.1 m) + fork overhang 1.75 m. |
| `STOP_SHORT` | 0.25 m | C | Stop before the first pose entering a refused aisle. |
| `FORKLIFT_CLEAR_AFTER` | 1.0 s | C | About one reaction time plus the acknowledgement pause. |
| `CLEAR_SECONDS` | 4.0 s | C | Renewed every tick the truck stays stopped. |
| `ROW_SECONDS`, `ROW_CRAWL` | 3.0 s, 0.35 m/s | C | Long enough to step clear at a creep. |
| `TRUCK_BAND` | 3.78 m | A | Fork tips 1.75 m + vehicle strip 2.03 m. |
| `VEHICLE_STRIP` | 2.03 m | A | Truck half-width 0.5 + body radius 0.28 + `CLEARANCE` 1.25: the strip in which a truck stops for a pedestrian. |
| `PIVOT_KEEP` | 2.34 m | A/C | `PIVOT_R` 1.96 + body 0.28 + 0.10 gap: a refuge is never inside a truck's turn disc. |
| `PIVOT_MIN` | 0.18 rad | A | Mirrors the kernel: vehicles pivot from rest above this heading error. |
| `REFUGE_OFFSET` | 2.23 m | A/B | Strip 2.03 m + walk arrival tolerance 0.10 m + measured truck tracking error ≤ 0.09 m (0.10). |
| `REFUGE_PIVOT` | 0.35 m | A/C | Pivot point from which the pushed trolley (1.62 m reach) stays inside the rack ends. |
| `REFUGE_MAX_DIST` | 6.0 m | C | Two aisle pitches (3.0–3.8 m). |
| `REFUGE_CLAIM_SECONDS` | 1.0 s | C | Claim renewed every tick. |
| refuge cap, stay band | 300 s, ±2.5 m | C | A refuge is left after 300 s, or once the truck's stretch is more than 2.5 m away along the corridor. |
| `QUEUE_GRACE` | 2.0 s | C | 8 ticks: longer than any one-tick gap between the give-way branch and the mouth check. |
| `CROWD_SECONDS` | 1.0 s | C | A crossing picker held this long behind a pocket waiter makes it back off one pocket slot (the existing 1.18 m pitch). |
| `SILENT_SEC` (watch) | 3 s | C | Four times the 0.55–0.75 s acknowledgement pause. |
| `OCCUPANCY_PICK_SEC` (watch) | 120 s | C | Set by the step 2.5a-2 brief. |
| `TRANSFER_SLACK` (watch) | 2 s | C | Ticks between the drawn pick end and the phase change. |
| same-entrance exception (removed) | was < 3.5 m, now none | C | Before rule F a queued picker deferred to an earlier one only when that one waited within 3.5 m at the same entrance; a waiter at the other mouth or in a pocket could be overtaken indefinitely. |

### Results (step 2.5a-2, against `main` 0213573)

- Full liveness sweep (411 runs). Under the pre-LO watch main had 456 G1b and 6 G1f episodes in 196 failed runs. Under the final watch (same classifier on both): main 398 G1b, 2 G1f, 80 overtakes, 60 LO waits, 208 failed runs; step 2.5a-2 0 G1, G1b, G1f, W, L, V, O and 349 LO waits, plus two findings of a forklift that kept its whole route reservation (and once the lock of the aisle behind it) while waiting for a picker to clear an aisle. Step 2.5a-3 makes a waiting forklift shrink its hold (above). After the isolated random streams, main fails 3 of 411 runs (RANDOM 6P seed 8: G1b P3 704 s and G1f FL1 604 s, the hold mechanism; CLASS-BASED 6P seed 29 and 8P seed 45, below); with the hold fix 2 of 411 fail, both on main too.
- Open (not pinned): a head-on stand-off between a forklift driving west along the front corridor towards L:9 (route granted, x about 1.6, z 3.05) and a picker in the open floor just west of it (x about -0.5, z 4.17). The truck stops for the picker in its envelope ("yield to Px") and asks it to clear (`requestClear`); the picker takes the clear-vehicle-approach branch of `routeStep` but is outside the stretch it would walk along, so it stays ("clear vehicle approach"). CLASS-BASED 6P seed 29 from 3185 s and CLASS-BASED 8P seed 45 from 2676 s (`node scripts/test_liveness.js --seeds=29-29` and `--seeds=45-45`). Owner: `movement/routeStep.js`.
- `test_unit_conservation.js --strict --strict-movement` exits 0 with no exceptions: S3 (lowering the picker count mid-trip) no longer freezes pickers, since pickers beyond the count are stepped until they are back at staging (`WarehouseSim.pickerLoopEnd`).
- Reference run (CLASS-BASED 6P seed 9173, 8 h) forklift overlaps: forklift-trolley 235 → 170 ticks, forklift-body 127 → 101 (corridor 123 and 91).
- Collision gate, four 8P runs summed, main → this branch: trolley-trolley 35252 → 26220 ticks, body-body 5412 → 2635, forklift-trolley 1379 → 1571, forklift-body 670 → 980 (rack overlaps 0 on both). The forklift overlaps rise at 8P while they fall on the 6P reference run: see the proposed rule E below.

### Proposed, not implemented: the remaining forklift overlaps

The remaining forklift-trolley and forklift-body overlap ticks on the reference run (170 and 101) are mostly in the corridor (123 and 91), during picker travel, inside the truck's braking envelope: a picker steps into or along the lane after the truck has committed, and the kernel's stop for a pedestrian (strip 2.03 m) comes too late to keep 1.25 m. Rule E (proposal): a picker may not enter a corridor stretch, or start crossing it, while a moving forklift's stopping envelope covers it: from the fork tips forward, braking distance v²/2a (2.1 m at 1.65 m/s and 0.65 m/s²) plus `CLEARANCE` 1.25 m plus one tick of travel, across the vehicle strip of 2.03 m. A picker already inside that envelope takes rule D at once (on the truck's approach, not once it has stopped). The truck keeps right of way; the picker waits at the corridor mouth or crossing with reason `truck approaching (FLx)`. Cost: extra picker waits at corridor mouths and crossings while a truck is moving (of the order of the 2-3 s a truck takes to pass a mouth, per encounter), a little more rule-D walking, and one more check per picker per tick in the corridor; it must be measured with `wait_decomposition.js` and `measure_congestion_curve.js` before adoption.

## Two-body coupling: push and pull (step 2.5b-1, option D)

The trolley pose stays stateless (recomputed from the picker's pose every tick in `routeStep.finalizeStep`, with the rack-clearance fallback of `rackClearance.computeTrolleyPose`). What is new is a **coupling mode** on the motion state, `state.tmode`:

- **push**: trolley centre `TROLLEY_OFFSET` (1.02 m) ahead of the body along its heading;
- **pull**: 1.02 m behind it. The trolley heading is the bearing from body to trolley (heading + π when pulling), so the bar is the same object in both modes.

**Outside picking aisles the bar is a hinge** (since `bfb32d5`, 2026-12-25; `rackClearance.js`). The bar stays 0.46 m from the body (`TROLLEY_ARM_REACH`) and the trolley centre 0.56 m from the bar. The trolley may turn at most 0.52 rad (about 30°) against the body (`TROLLEY_MAX_ARTIC`), so the distance from body to trolley centre is 1.02 m when straight and 0.986 m at full turn. Inside a picking aisle the two are in line and the distance is 1.02 m. The collision gate (`audit_trolley_collisions.js --gate`) checks the bar distance to 1 cm and the turn limit on every tick; its two numbers are written out in the script, so a changed constant in the engine fails it.

With the body in a picking aisle, the trolley lies on the aisle axis at the body's z, on one side of the body, with heading 0 or π in both modes. The side is the side the trolley is already on: a sideways step never flips it through the picker. Every new trip starts in push (the motion state is released after unloading).

**Rule: an in-aisle reversal is a mode toggle and nothing else.** A reversal starts when all of these hold:
- the body and the trolley are in the same aisle, and the bar is on the aisle axis;
- the trolley is not parked;
- the goal lies more than `REVERSE_MIN_DX` along the aisle on the side the current mode does not walk towards (push walks towards the trolley, pull walks away from it).

The picker then stops and turns its body in place through π at `BODY_TURN_RATE`. It re-grips for `REGRIP_S` and walks on in the other mode. The trolley pose is held during the turn and is identical afterwards. No mode change happens anywhere else: a picker that leaves an aisle pulling keeps pulling until the next in-aisle reversal or until it parks (parking sets push).

| Constant | Value | Grade | Basis |
|---|---:|---|---|
| `BODY_TURN_RATE` | 2.4 rad/s | C | The kernel's yaw limit for an unloaded / narrow turn from rest (`movement/index.js`). |
| `REGRIP_S` | 0.75 s | C | Let go of the handle at one end and take the other; no source. |
| `REVERSE_MIN_DX` | 0.35 m | C | A goal closer than this along the aisle is reached by a side step, not a reversal. |
| clearance fan | ±0.6 rad of the previous bar, 0.05 rad steps | C | One tick at the 2.4 rad/s yaw limit; candidates keep the bar 0.46 m from the body, so the trolley never passes through its own picker (main's sliding candidate is deleted). |

Places that read the mode:
- **Follower gap** (`following.js`): behind a pulling leader the same-direction gap grows by 1.34 m (1.02 + 0.60 − 0.28), how much further back the trailing trolley reaches than the body.
- **Refuge** (`routeStep.chooseRefuge`): a puller goes 1.34 m deeper into the opening, so its trailing trolley is inside the aisle. The deep check is at the body edge. A reversal standing in a refuge keeps the refuge wait (`yielding`, reason `refuge for forklift FLx`), so the picker keeps its rule F queue place.
- **Parking**: parking for nearby picks sets push. The parked pose is unchanged.
- **Pack station**: a puller unloads from the trailing trolley. The body faces the table (heading −π/2, as on main) and the trolley stays where it stopped behind the body; it does not swing round.
- **Staging**: the return walk to staging is on foot (no trolley), so the mode does not apply.
- **Renderer** (`renderPose.js`, `Picking.js`): the sim trolley pose carries `mode`; in pull the rig leans back with the arms behind (spine −0.12, shoulders −0.42, forearms 0.18 rad).
- **Refused step** (`movement.rejectStep`): when WarehouseSim refuses or does not apply a step, the trolley pose computed for it is restored, so body and trolley stay coupled. This changes 3 lines in `WarehouseSim.js` (`motion.stop` → `rejectStep`); `TrafficGrid.js` is unchanged.

### Forklift against forklift: intent set and trunk re-plan (step 2.5b-1)

The step 2.5a-3 rule stays: a forklift standing in an aisle wait releases its route reservation (`routeAisles` empty, `routeGranted` false). It holds only its footprint and the stretch into the mouth of the aisle it waits for, so pickers get the space it is not using.

Two cases deadlocked two trucks.

**Seed 77 case.** A waiter's destination lay beyond the aisle it waited for. The other truck was granted a route ending in an aisle the waiter still had to enter, and neither could leave past the other (RANDOM 8P seed 77, also seed 83). Rule implemented in `driveForklift`:

- **Intent set.** While forklift A stands in an aisle wait it keeps `intentAisles`: the aisles the rest of its path enters, computed when it shrinks its hold, cleared when it is granted a route again or given a new one.
- **Grant check.** Forklift B is not granted a route whose **end point** lies in an aisle of A's intent set or in the aisle A waits for. A route that only **passes through** such an aisle is allowed. It is reserved whole against A's hold (`reserveVehicleRoute`), and the existing rule already refuses entering the aisle A waits for, so B completes and leaves without stopping in A's way.
- **End stand.** Nor is B granted a route whose **end stand** conflicts with A's whole remaining route: B's end footprint, plus its turn in place for a lift or a park, against A's route shape from where it stands, A's own end turn included (`shapesConflict`). Aisle ids alone miss a stand in the next row whose turn disc reaches into A's aisle.
- **Tie-break.** When both trucks wait, the one that began its wait earlier (`waitSince`, then the lower index) ignores the later waiter's intent set. Two waiters therefore never refuse each other on intent.
- **Who reads it.** Only the forklift grant reads `intentAisles`. Pickers, `forkliftBound` and dispatch do not.

**Seed 50 case.** A waiter has a single route option, the rest of its old path. When it is refused by a forklift that is standing (parked at home, working or waiting), it now plans both trunks again from where it stands and tries both next tick. This mirrors the re-plan at rest for a via corner. Before this, a truck in L:9 waiting for its route home was blocked for ever by the idle truck parked at its home on that trunk (CLASS-BASED 8P seed 50).

**Tests.** The `test_movement` fixture runs both seeds:
- no forklift waits on the other's reservation for 900 s;
- no route is granted that ends in a later waiter's intent or waited aisle.

Later movement changes moved both seeds' trajectories: the picker-forklift yield rule for seed 50, the refuge axis walk for seed 77. Neither stand-off arises any more, and both mutants survived for a while. The seed runs stay as regressions, and two constructed states now carry the mutants (`test_movement`). In each, FL1 leaves L:5 eastwards and a stand-in occupant of R:5 holds it in an aisle wait at the corridor. Before FL2's parked hold is registered, FL1 has only the rest of its east-trunk path as an option.
- **Trunk re-plan.** FL2 parks in R:5 (its home slot moved there, so it stays idle) and the occupant leaves. A parked truck is not waiting, so there is no wait cycle and the 60 s backstop cannot act; re-planning both trunks is FL1's only way out. FL1 must be home within 300 s. Without the rule it stands "route reserved by FL2" for good.
- **Intent set.** FL1 is bound for a spot in R:8 beyond R:5, so its intent set is {L:5, R:5, R:8}. FL2 is sent deeper into R:8 while FL1 waits. FL2 must not be granted that route, and FL1 must reach its spot within 300 s. Without the rule FL2 is granted at once and parks in R:8, so FL1 waits for ever.

Both mutants are killed.

**Study F0 seed 11035 case (end stand).** This is a development unit of the study registry (train tape block, RANDOM 6P, 4 h). The run reached 3.0 lines per picker-hour, with G1 from 2350 s that never recovered and 161 backstop events.
- At t=1371 FL2 stood in an aisle wait at (1.82, 17.34) to drop in L:15; its intent set was {L:15}.
- At t=1375.25 FL1 was granted a drop in L:16, because L:16 is not in that set. It lifted at (-16.86, 24.71), where its body lies in FL2's drop turn disc.
- FL2's route was then refused by FL1's stand. FL1's next route, a pickup in L:14, was refused by FL2's hold on both trunks. Neither truck could move, and every picker waited on FL2.

The end-stand check above refuses FL1 at t=1375.25. The `test_movement` fixture runs this unit to t=2400 s and checks three things:
- every grant past a waiting truck that does not take priority over it has its end stand clear of the waiter's route;
- the two trucks never refuse each other's routes for 60 s;
- no back-off is needed.

The mutant that drops the check is killed. With the check, the run makes 1122 lines in the window and has no backstop event.

**Results** (end-stand rule and retreat; branch YUjinEDU/fl-fl-cycle against main 3bd287c):
- **Full liveness sweep:** 528 of 528 runs pass on that branch (newer figures: Full sweep 2026-12-25, below). This includes the new study block: 117 runs, the 39 dev units × F0, M1-L1 and M2-L1.
- **Seed 11035:** F0 goes from 3.0 to 51.0 lines per picker shift-hour on the study metric (`run_arm`, 1122 lines in the window), with no back-off.
- **Back-offs on the study dev units, main → branch:**
  - F0: 166 (161 of them in seed 11035) → 6;
  - M1-L1: 15 → 14;
  - M2-L1: 11 → 9.
- **Streaks:** the longest back-off streak anywhere is 2. One retreat fired in the whole sweep, at CLASS-BASED 8P seed 48.
- **Collision gate:** passed.
- **Mutants:** `test_movement` kills 28 of 28.
- **Tail seeds** (`test_congestion`, seeds 9173, 1, 42, 7 and 3), main → branch:
  - 6P: 65.5 → 65.7;
  - 8P: 57.2 → 57.3.

**Open:** the seed-11035 fixture checks 0 grants on the fixed code. It bites only while the seed still reaches the t=1375.25 state, and seed fixtures have drifted here before. A constructed state, like the intent fixture, would hold the rule independently of trajectories.

**Open:** `waitSince` is cleared each time a waiter re-reserves the rest of its path and set again at its next lock wait. A truck waiting across several ticks therefore carries a fresh stamp, and the earlier-waiter tie-break compares recent times. This was not changed here.

### Picker against forklift: the picker yields; wait-cycle backstop

**Case.** Study arm random-tie, seed 1018, training tape (`scripts/research/run_arm.js`), 57 lines in the window with a permanent stall:
- P2 stood aside for FL2 from t=805 ("clear vehicle approach"). It had turned out of L:16 onto open floor north of the aisle, inside the 1.2 m membership tolerance of `tryStepPicker`.
- A step that yields (`routeStep` returns `yielding`) skips `tryStepPicker`, so P2 stayed in `aisle.pickers` of L:16.
- FL2 waited "for P2 to clear aisle", and P2 waited for FL2 as the aisle's waiting truck.

The wait-for detector did see this cycle. It fell to the generic branch, `backoffAgent`, which nulls the picker's blocker for 1.4 s and moves nobody. The cycle was therefore hidden, not resolved. CLASS-BASED 6P seed 29 on old main was the same family.

**Rule** (`TrafficGrid.leaveAisleIfOut`, `detectAndResolveDeadlocks`, `routeStep`):
1. A picker standing aside for a truck whose body and trolley are both outside the aisle it is tracked in gives that aisle up: it leaves `aisle.pickers` and releases its cells. The truck may then enter, and the picker queues to come back in (rule F).
2. In a wait-for cycle of pickers and forklifts, the picker yields. One that has left the aisle releases it as in 1. Otherwise it is asked to clear the truck's way (`requestClear`: a refuge or the clear stretch, as for a truck working its aisle) and then resumes its route. It is never the generic backoff.
3. **Backstop.** A wait-for cycle that includes a forklift and has stood for `VEHICLE_CYCLE_SECONDS` = 60 s is broken by the member that joined it last: the one with the shortest current wait, ties to the higher ID.
   - A forklift drops its aisle wait, its route reservation and its intent set.
     - **In a cycle with another forklift it retreats** (`retreatForklift`). It does not ask for the same route again from the same place, which only meets the same refusal (161 times on study F0 seed 11035).
     - Each truck keeps a trail of the last `TRAIL_POINTS` = 6 path points it reached. It drives back along that trail to the nearest point at least `RETREAT_MIN_M` = 3 m away. If none is free it tries older points, then home by either trunk; the first option the route reservation grants is driven.
     - At the retreat point it plans its job route again from there (`fl.retreat.resume`). Reaching that point does not count as arriving at its stop.
     - A second back-off during a retreat keeps the job stop: a new retreat carries the same `resume`, and a stand re-plans to the job stop. Otherwise the job's arrival would fire at a retreat point.
     - The other truck, which has waited longer, keeps its place.
     - **The third back-off of one cycle in a row reverses the truck** (`reverseForklift`, `REVERSE_STREAK` = 3). Two trucks waiting in neighbouring aisle mouths can each stand inside the other's turn disc. Every retreat starts with a turn, so all of them are refused for ever (CLASS-BASED 8P seed 3009 with the work rule `batchRule: near-aisles`: 10 back-offs, both stuck for good). The truck backs 4 m straight out along the leg it last drove, at 0.5 m/s, without turning. That needs only its body width. It stops for any picker or trolley behind it. No run of the checked sweeps had more than two back-offs in a row, so their results do not change.
     - With no partner forklift, or no retreat option, the truck stands for `FORKLIFT_BACKOFF_SECONDS` = 20 s holding only its footprint, then plans its route again.
   - A picker releases an aisle it has left, is asked to clear and backs off.
4. **Counted per run** in the KPIs:
   - `traffic.pickerVehicleYields` for rule 2;
   - `traffic.vehicleCycleBackoffs` for rule 3, with `traffic.forkliftRetreats` for the retreats among them;
   - `traffic.maxBackoffStreak`: the longest run of back-offs of one cycle, each within 180 s of the previous one.

   `test_liveness` prints these per configuration. A run whose streak exceeds 3 fails, as class **B**: a backstop that must fire again and again is not resolving the cycle. With the end-stand check disabled, study F0 seed 11035 now ends its cycle with one retreat (1085 lines).

The clause "if the picker has no free way out, the forklift re-plans" is carried by the backstop alone. A primary rule was tried: the truck re-plans onto a trunk clear of a picker it has asked and that is still in its way after 10 s. It fired 33–147 times per 15-run configuration, lowered throughput and failed 4 of 61 default runs, so it was dropped.

**What the backstop still meets** (default sweep, 5 events in 61 runs). Every event is the same class. A truck is stopped by the motion kernel's strip around a picker that is already standing aside for it, in a refuge or on the clear stretch. The picker's clearance geometry and the truck's stop strip disagree by a few centimetres, for example a truck that has to pivot beside a refuge chosen for a straight pass. In each case one forklift backoff ended the cycle and the run went on.

**Two-body invariant on the refuge path.** The collision gate requires a reversal to leave the trolley in place, and the first tick after it to move the trolley rigidly with the body. It failed once after the yield rule (CLASS-BASED 8P seed 1, P8 at t=4663.5: 24.5 cm / 13.8 deg). P8 reversed to pull in R:7 while standing aside for FL2. Its first pulling step then went diagonally towards a refuge point off the lane the body walks (lane bias, about 7 cm), and the trailing trolley swung round the body. The route walk keeps its in-aisle goals on the axis; the refuge walk did not.

Rule (`refugeStep`): with body and trolley in one aisle and the bar on its axis, the refuge walk steers along the axis while more than `AXIS_FINISH` = 0.2 m of axis distance is left, then steps to the point itself. Arrival is judged on the point, not on the axis projection. Because a reversal needs `REVERSE_MIN_DX` = 0.35 m ahead, the first step after any reversal is on the axis. A first version clamped the target itself. That stranded P2 3 cm from a way-back point inside the mouth of L:12, short of the 0.10 m arrival distance, and stalled CLASS-BASED 8P seed 8.

`test_movement` checks every reversal on seed 1 up to 4700 s. The mutant "refuge walk off the axis" is killed.

Measured after this rule (from `main` e3a96a7, `test_liveness --full --jobs=8`):
- **Sweep.** 451 of 451 runs pass: default 411 with 35 backstop events, study block 40 with 3. Random-tie seed 1010's chain (open item below) no longer arises on the new trajectory. It is not fixed by a rule.
- **Collision gate.** 8 of 8 runs, every reversal 0 cm / 0 deg.
- **Throughput** in `test_congestion`, tail seeds:

  | | 6P mean | 8P mean |
  |---|---|---|
  | after this rule | 65.5 | 57.2 |
  | before | 66.1 | 58.0 |

**Bug found on the way.** `TrafficGrid.reset()` nulled the sim's backoff handler, so until it was fixed a forklift backstop event was counted but did not act. The grid now queues the request as plain data (`vehicleBackoffRequests`), and the sim drains it right after detection. A cloned sim therefore holds no closure over the original (the fork oracle's function whitelist is unchanged).

**Tests.**
- `test_movement` builds the seed 1018 stall state (P2 on open floor north of L:16, still a member; FL2 waiting for the aisle). One detection pass must release the aisle, count one yield and grant FL2 the aisle.
- It also runs random-tie seed 1018 for 1800 s: no forklift may stand for 600 s, with no backstop event.
- It checks that a forklift backstop backs the truck off in place for 20 s.
- The mutants "picker never gives the aisle up" and "reset() nulls the backoff handler" are both killed.
- `test_liveness --full` adds a study block: arms random-tie and F0, built as `run_arm.js` builds them, development seeds 1001–1020.

**Results** (merged with `main` 1cea0f4, `test_liveness --full --jobs=8`, 451 runs):

| config | runs | failed | P-FL yields | cycle backoffs | mean lines/h |
|---|---|---|---|---|---|
| RANDOM 6P 4 h | 100 | 0 | 109 | 4 | 67.0 |
| RANDOM 8P 4 h | 100 | 0 | 119 | 4 | 62.1 |
| CLASS-BASED 6P 4 h | 100 | 0 | 101 | 13 | 64.9 |
| CLASS-BASED 8P 4 h | 100 | 0 | 194 | 15 | 56.9 |
| CLASS-BASED 6P 8 h | 1 | 0 | 6 | 0 | 69.0 |
| RANDOM 8P 8 h | 10 | 0 | 25 | 1 | 61.1 |
| study random-tie 6P 4 h | 20 | 1 | 42 | 3 | 60.0 |
| study F0 6P 4 h | 20 | 0 | 37 | 2 | 59.6 |

- **Default sweep.** 411 of 411 runs pass, with 37 backstop events: 0.09 per run.
- **Study block.** 39 of 40 runs pass, with 5 backstop events.
- **Throughput** in `test_congestion`, tail seeds 9173, 1, 42, 7, 3, lines per active picker-hour:

  | | 6P mean | 8P mean |
  |---|---|---|
  | this branch | 66.1 | 58.0 |
  | `main` 1cea0f4 | 65.2 | 58.3 |

**Open item: random-tie seed 1010.** This is the one failure, G1b: P2 waits 775 s and P1 748 s from about 11458 s, reason "clear vehicle approach". It is a chain, not a cycle:
- FL1 stands in an aisle wait for L:1 (`to_drop`, its drop point at x=-15.8).
- P4 works at that spot in L:1 the whole time, in repeated transfers, one of them 411 s long.
- P1, P2, P5 and P6 keep FL1's remaining route clear at the corridor crossing.

The run resumes when P4 leaves at 12180 s. The watch books a picker waiting for an aisle a picker works in as occupancy, but not this transitive case (picker, then a truck waiting on the aisle, then the picker working it). Main diverges before this time, so it has no comparable chain on this seed.

Two ways forward, not done here:
- classify the chain transitively in `movementWatch`;
- let pickers cross behind a truck that stands in an aisle wait instead of holding its whole remaining route clear.


### Results (step 2.5b-1, measured at the merge with `main` cebdba3; before = `main` cebdba3. The later merge of `main` 5360804, the study harness, leaves the default run byte-identical: same reference audit output)

- **Liveness, full sweep (411 runs), with the forklift intent set and trunk re-plan:** 0 failures. `main` 5360804 has 1, CLASS-BASED 6P seed 29, a forklift G1 that recovers after 900 s.

  | Seed | This branch before the forklift rules | This branch after | `main` |
  |---|---|---|---|
  | RANDOM 8P seed 77 | fail | pass | pass |
  | CLASS-BASED 8P seed 50 | fail | pass | pass |
  | RANDOM 8P seed 83 | pass at the `main` cebdba3 merge (failed before it) | pass | pass |
  | CLASS-BASED 6P seed 29 | pass | pass | fail |

  Reduced sweep (61 runs): green.
- **Throughput, 4 h, 5 seeds** (`measure_congestion_curve.js`), lines per picker-hour, this branch / `main`:

  | Strategy | 3P | 6P | 8P |
  |---|---|---|---|
  | CLASS-BASED | 68.6 / 68.8 | 56.7 / 57.0 | 50.2 / 50.7 |
  | RANDOM | 67.0 / 67.5 | 56.8 / 57.1 | 54.1 / 54.9 |

  All differences are within one standard deviation (2.0–7.2).
- **Two different throughput metrics.**
  - `test_congestion` uses `linesPerHourPerPicker`: picks per *active* picker-hour.
  - The table above (`measure_congestion_curve.js`) uses picks per picker-*shift*-hour, which also counts breaks, setup and idle time. At 8P that is about 50 against about 59.
- **`test_congestion`, 6 and 8 pickers.** Both checks now use the mean over the fixed `TAIL_SEEDS` (9173, 1, 42, 7, 3), bounds unchanged (floor 60, 22 per 100 picks):

  | Pickers | Tree | Lines per active picker-hour, per seed | Mean | Blocked per 100 picks, mean |
  |---|---|---|---:|---:|
  | 8P | `main` | 60.7, 59.8, 56.2, 61.9, 56.0 | 58.9 | 19.0 |
  | 8P | this branch | 56.6, 62.4, 56.7, 60.8, 55.2 | 58.3 | 18.6 |
  | 6P | `main` | | 65.9 | 13.2 |
  | 6P | this branch | | 65.2 | 14.3 |

  The 8P floor fails on the mean for both trees: `main`'s single seed 9173 run (60.7) was above it by chance. The blocked bound passes on both.

  **Decision (2026-12-15).** The 6P mean keeps the literature floor of 60: 60–120 lines/h is a range for picking with little blocking. The 8P mean floor is 55, and the blocked bound stays at 22 per 100 picks. A relative check guards the congestion cost from 6 to 8 pickers: the 8P mean may be at most 3 lines/h below (6P mean − 7).
  - **Measured drops:** 7.0 on `main` (standard error 0.8) and 6.8 on this branch (standard error 1.9).
  - **Sensitivity:** the 3 lines/h margin is 1.6 standard errors on the noisier branch.
  - **Coverage:** a loss shared by 6P and 8P is caught by the 6P floor instead.
- **Reversal stops are named.** In-aisle reversal ticks now carry the reason `turning in aisle`.
  - They are not marked blocked, so the renderer keeps interpolating the turn, and they are booked as travel.
  - CLASS-BASED 8P seed 9173: unnamed stops in aisles fall from 1,050 s to 453 s, and `turning in aisle` takes 597 s. The rest are the kernel's own stops, as on `main`.
  - The pinned `sim_headless` hashes are unchanged.

- **Wait decomposition, CLASS-BASED 8P, mean over the same 5 seeds, seconds per run, this branch against `main`** (`wait_decomposition.js`). Wait is 21.1 % of active time against 20.7 %.
  - unnamed stops in aisles: +406 (1,072 against 666). This is the reversal itself, turning in place plus `REGRIP_S`: about 300 reversals of about 1.4 s. Reversal ticks carry no wait reason.
  - `aisle queue` in the corridor: +405 (2,103 against 1,698), because occupants spend longer in the aisle;
  - `queued behind` at aisle mouths: +232 (461 against 229), the 1.34 m longer gap behind a puller; inside aisles −104;
  - `clear vehicle approach`: +215;
  - `aisle busy`: −421;
  - refuge waits: unchanged (316 against 328 standing, 320 against 299 moving), so the deeper puller refuge costs nothing measurable.
- **Reversal and pull share** (reference run RANDOM 3P seed 9173, 4 h): 245 in-aisle reversals, mean 1.43 s from stop to walking on. Pull is the mode in 52 % of held-trolley ticks and 42 % of moving ticks.

### Pose jumps outside aisles: which transitions (for step 2.5b-5)

Trolley heading changes above the yaw limit (2.4 rad/s × 0.25 s) in one tick, reference run RANDOM 3P seed 9173, 4 h, classified per transition (scratch probe; the grid's cell kind; aisle cells here are the aisle entries). This branch / `main`:

| Transition | This branch | `main` |
|---|---:|---:|
| entering an aisle while pushing: the body steps into the aisle cell and the bar is put on the aisle axis in one tick (`computeTrolleyPose`, `bodyInAisle`) | 100 | 5 |
| pulling round a corner: the trailing bar swings faster than the yaw limit, corridor 61, open floor 35, pack queue 2 | 98 | 0 |
| park and unpark (same as `main`) | 59 + 59 | 58 + 58 |
| pushing in a corridor, body moving | 30 | 31 |
| pushing in a corridor, body standing | 1 | 19 |
| pushing on open floor | 0 | 1 |

### Open item: 8-picker calibration

At 8 pickers in this layout the mean throughput over the fixed seeds is below the 60 lines per active picker-hour that the literature range assumes: 58.9 on `main` and 58.3 with the coupling. Blocking is not small there: 18–19 blocked events per 100 picks and about 21 % wait. Until the 8P congestion level is calibrated against a source (or the layout's 8P capacity is shown to be a real limit), `test_congestion` uses the provisional 8P floor of 55 with the relative 6P-to-8P check.

### Full sweep 2026-12-25

`node scripts/test_liveness.js --full` (default rules, 528 runs), on the commit before the hinge and on the one that shipped it:

| Engine | Failed | Runs (class) |
|---|---:|---|
| `868efba`, before the hinge | 2 | study M2-L1 seed 11010 (B), 11016 (G1b) |
| `c9f346d`, with the hinge | 6 | CLASS-BASED 6P seed 38 (B), 8P seed 48 (B); RANDOM 8P seed 4, 8 h (G1b); study F0 seed 11029, M2-L1 seeds 11013 and 11018 |

Every one of these runs recovered; none ended in a permanent gridlock. The slow gate therefore fails on the current default engine, and it already failed before the hinge. Two against six out of 528 does not show that the hinge made it worse. **Open:** the cause is not fixed, because a fix changes the default movement and so the goldens and the study environment.
