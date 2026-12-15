# Footwear warehouse verification

All paths are relative to the repository root. Changes remain uncommitted. The source dataset was read only.

## How to run

Use the existing data/footwear.json, or run `python scripts/convert_footwear.py "<dataset>"` first. Run `python scripts/convert_waves.py "<dataset>"` to regenerate data/waves.json. In PowerShell set `$env:NODE_OPTIONS="--openssl-legacy-provider"`, run `npm run build`, then `node mock-server.js`. The default is http://localhost:3001. PORT overrides the mock port.

Select a footwear depot. Search H-10-13, enable **Pick box** and click a small carton for a single-box inspection trip, or click **Play** / **Step wave** to run realistic wave-batch picking (up to 27 items and 8 order-segregated totes `A–H` per trolley trip along the LC/CC/RC support-point graph, visibly stacking picked cartons into each customer order's colored tote and unloading tote-by-tote at the packing station). Use the **1P–8P** dropdown to adjust concurrent pickers (1–8) and observe real aisle queuing, local avoidance, and congestion growth. Press **T** (or **Top View**) for orthographic plan view with faded upper racks, zoom-scaled numbered floor pick stops (`1..N`, combined `"3,4"` for shared locations, dimmed+ticked when picked), overhead agent badges (`P1–P8`, `FL`, `PK`, `DS`) and mini-map viewport frame with stop numbers when zoomed in. Press **M** (or **Heatmap**) to toggle the floor congestion wait heatmap. Click any picker/forklift/packer (or press **V**) to enter **Follow** mode (`C` cycles Shoulder / Behind / Top-Follow; banner shows active `Order X/Y · tote C` and any congestion wait; `Esc` or WASD exits). Reset restores seeded quantities. Use **Display**, **Floor map**, the menu icon and H to toggle panels. Double-click to inspect with picking disabled.

Run `node scripts/e2e/fw2.js`, `node scripts/e2e/flow.js` and `node scripts/e2e/flow.js scripts/e2e/out/depo2 DEPO-2`. Set CHROME_PATH, BASE_URL and CDP_PORT to override the Windows Chrome path, local URL and DevTools port. The first argument sets the screenshot directory, the second selects a depot. The reference picking scenario uses CLASS-BASED. Chrome uses SwiftShader on default local DevTools ports 9336 and 9334. The footwear script enables ?debug during verification and checks a clean URL separately.

## Provenance and assumptions

| Topic | Basis and decision |
|---|---|
| Locations | Storage_Location.csv and the four level SVGs supply the rack centers. Aisle letters and columns identify locations. Physical aisles use the 17 LC support lines. The scale of 3.66 m per 48 coordinate units is derived. |
| Source inventory | The 18 cells per record are reference and size. All four strategies matched their 41,256 cells each, including 10,800 upper-level cells per strategy. No observed on-hand balances are available. |
| Physical model | Dimensions in metres follow the paper. The 3 × 3 × 6 arrangement yields 54 small cartons per pick compartment. Reserve levels use 4 × 3 × 4, or 48 cases. The earlier three-case display has been superseded. |
| Synthetic inventory | Seed 9173 weights initial fill by log historical demand plus variation. One pair per shoe box is assumed. A reserve case holds up to six of a single SKU. Each face cell can hold three pairs. The first 12 reserve cells have three case positions each and six have two. Partly used cases remain until empty. |
| Demand | All 215,192 Picking_Wave lines request one unit each. Waves are ordered by earliest linked Customer_Order creation time, then number. Exact execution timestamps are unavailable. Each strategy rematches reference and size across its own pick faces. 23,609 historical lines lack mapped coordinates and remain in the demand stream. They do not contribute to the spatial history heat map. Missing strategy IDs are 0, 49, 48 and 48 for Random, Class-Based, Dedicated and Hybrid respectively. |
| Operations (synthetic/model) | **Wave picking & order totes**: up to 27 items per trolley trip (paper sec. 3.2) and up to **8 distinct customer orders (`TROLLEY_TOTES = 8`, totes `A–H`, 9 four-box compartments across 3 shelves = 36 box slots; illustrative assumption covering 87% of dataset waves in 1 trip and splitting >8-order waves across multiple trips)** along the LC/CC/RC support-point graph via deterministic per-side 2-state DP. `OrderToteAllocator` enforces strict pick-to-cart order segregation (placing a box into another order's tote throws an error) and unloads tote-by-tote into `PackingStation`. **Congestion, blocking & avoidance (`TrafficGrid.js`)**: deterministic 1.5 m cell reservation model across the 1.47 m CAD aisles and wider `LC`/`CC`/`RC` corridors. Pick duration depends on shelf height (**1.6 s** waist/chest `0.85–1.55 m`, **2.5 s** low crouch `< 0.85 m`, **2.8 s** high reach `> 1.55 m`; illustrative assumption). Inside narrow picking aisles there is no passing: same-direction traversing pickers follow single-file cell-by-cell behind stopped pickers, while opposite-direction or U-turn entrants queue FIFO at the aisle entrance (**dynamic one-way aisle lock**, provably deadlock-free inside aisles). **Forklift safety rule**: no picker enters an aisle while a forklift is working in or waiting for it, and forklifts wait at the aisle end until pickers clear. **Open areas & corridors**: deterministic right-hand local avoidance (personal radius `0.55 m`, min separation `1.18 m`, crowd slowdown) plus explicit ordered queues at I/O pickup, packing table unload slots (3 active + waiting line behind), and Dock A. **Deadlock guard**: wait-for cycle detection resolves any circular wait deterministically by backing off the lowest-ID agent. **Replenishment & receiving**: SKU-level demand-driven replenishment (never sending a forklift while face covers known demand; opened-case remainder conservation; up to 4 same-aisle tasks/trip), plus batched receiving (`RECEIPT_BATCH_SIZE = 6`) for both reserve-backed SKUs and **face-only SKUs** directly to pick face strictly **between waves**, never mid-pick. **Shortages**: four mutually exclusive causes adding to `short` — `wait`, `out`, `no pick face`, and `unslotted`. |
| Data vs Synthetic vs Illustrative | **Real dataset data**: storage locations, 4 strategy SKU assignments (`Reference;Size` cells), CAD rack/aisle/hall/dock-door geometry (`Full layout.dwg`), navigation support points (`LC/CC/RC`), chronological picking waves (`Picking_Wave.csv`) and per-wave customer order groupings (`Customer_Order.csv`). **Inferred labels (NOT dataset data)**: omnichannel order classification (`ecomMaxLines = 3`, grade C: orders with `<= 3` total lines inferred as e-commerce parcel ~63% -> Bay A; `> 3` lines inferred as B2B store replenishment ~37% -> Bay B). **Synthetic simulation model (`src/core/sim/`)**: two-layer discrete-event core separating the **Physical Layer** (seeded TRUE stock, CAD 36/28 capacities, 1.5 m cell traffic & free movement, aisle trolley parking + step-to-shelf, real demand-driven replenishment) from the **Information Layer** (WMS SYSTEM stock, Sentry v1.37 entities/statuses `PO`/`SO`/`PickBatch`/`PickTask`/`CycleCount`/`Adjustment`/`-BO Backorder`, device channels `rf_handheld`/`ring_scanner`/`vehicle_terminal`/`pack_pc`/`supervisor_desktop`/`paper_list`/`voice_radio`, seeded realism friction & `MessageBus` audit log). **DC research parameters (`src/core/sim/parameters.js`)**: grade A (de Koster 2007, Batt & Gallino 2018), grade B (vendor/industry guides), grade C (rules of thumb / Korean Labour Standards Act shift breaks), displayed in the collapsible **Parameters (A/B/C)** UI panel. **Illustrative visual elements**: east/south floor zones, packing benches & animated packer, 4-walled colored labeled order totes (`A–H`), floor pick-number atlas, congestion heatmap & `"WAIT"` badges, procedural ~1.75 m human rig (`human.js`, also replacing the removed unlicensed `collector_guy.obj` on legacy DEPO-1/2), colors and lighting. |

## Layout audit

`python scripts/audit_footwear.py "<dataset>"` checks 2,292 records, compares all four CSV strategies and extracts rectangle centers from each SVG. It fits each plotting axis independently because the exports stretch X and Y differently. Maximum center residual is below 0.000001 source units. CSV/SVG counts are 846, 846, 301 and 299. K-23-40 and K-23-30 both occupy (102, 810, 3) in the source. The scene keeps both records and uses the suffix to put K-23-40 on inferred level 4, yielding 846, 846, 300 and 300. The tooltip and assumptions disclose this exception. The CSV and SVG agree on the overlap.

No DWG converter was available. The SVG plots verify rack centers, not architectural detail. The shell follows the paper's Figure 3 schematically with offices south, docks east at approximate wall fractions 0.165, 0.255 and 0.346, and I/O at CC-08. Exact wall, annex, room, door, column and equipment geometry remains unverified. No unsupported conveyor or exact reconstruction of unlabeled rooms was added.

## CAD calibration (chore/bundle-and-cad)

`Full layout.dwg` (AutoCAD 2018, inches) was converted with LibreDWG 0.15 `dwg2dxf` (official GNU release, checksum verified) and read with ezdxf: `python -I scripts/extract_cad.py full.dxf data/cad_layout.json`. The drawing holds four copies of the floor plan; the lower-left copy is used. The extract keeps wall, door, window, structure, stair and furniture segments, the 16 rack centre lines, the main hall rectangle (68.8 m x 68.8 m), the three east dock doors (3.2 m wide) and the depth of the south room strip.

Findings that changed the scene:

| Topic | Before | CAD |
|---|---|---|
| Rack form | every data row its own 1.52 m rack | 16 double-faced racks, 60" (1.524 m) deep with a centre storage divider; data rows y and y+32 are the two faces |
| Rack pitch / aisle | 2.44 m and 4.4 m alternating, 110 m north-south | 118" (3.0 m) pitch, 58" (1.47 m) clear aisle, 48 m north-south |
| x scale | 3.66 m / 48 units | bay pitch 147.6" (3.75 m) = 50 units, 0.0750 m/unit |
| Beam heights | 0.12 / 1.15 / 2.18 / 3.97 m | 9" / 54" / 99" / 174", upright top 240" (0.23 / 1.37 / 2.51 / 4.42 / 6.10 m) |
| Pick location | 3 x 6 x 3 = 54 small boxes | 15"x15"x6" boxes, 3 across x 6 high x 2 deep = 36 (the 18 CSV cells are the 3 x 6 facings, each lane 2 deep) |
| Reserve location | 4 x 4 x 3 = 48 cases | cases stand 18.5" wide x 31" deep, 7 across x 4 high x 1 deep per face = 28 |
| Shell | schematic after Fig. 3 | hall walls, dock doors at plan y 7.7 / 14.0 / 20.3 m on the east wall, south room strip depth from the drawing |

Data y maps through the CAD rack centre lines (piecewise linear, so support points between racks land in the aisles). Inventory maxima follow: 2 pairs per pick-face cell, 12 or 6 pairs per reserve cell (two case positions for cells 0-9, one for 10-17). Remaining schematic parts: columns, lights, props, office interiors, the north annex and the west-side openings are not rebuilt from the drawing.

## File map

| File | Change |
|---|---|
| mock-server.js | Optional port and per-strategy mapping metadata. |
| webpack.config.js | Explicit production mode and separate static wave data, requested only for footwear. |
| scripts/convert_waves.py, data/waves.json | Chronological demand, coverage, and per-wave `Customer_Order.csv` order grouping conversion. |
| scripts/audit_footwear.py | Read-only coordinate and stock-cell checks. |
| scripts/test_inventory.js | Determinism, capacity, conservation, demand-driven replenishment policy, face-only direct receiving, order-tote segregation, and wave-routing tests. |
| scripts/sim_headless.js | High-speed headless Node CLI runner for `WarehouseSim` (~28,000× realtime) printing full KPIs, de Koster time split, omnichannel breakdown, inventory accuracy, exceptions, and recent audit events. |
| scripts/test_congestion.js | 4-hour (14,400 s) unified `WarehouseSim` benchmark across 1, 3, 6, and 8 pickers + 2 REAL demand-driven replenishment forklifts: verifies 60–120 lines/h calibration, exact conservation, cell/safety invariants, determinism, realism-off 100% accuracy, and circular-wait deadlock guard. |
| src/core/sim/parameters.js | Single canonical DC process parameter module (grades A / B / C with ranges & sources from `docs/sim/dc-process-research.md`), seeded distribution samplers, and inferred omnichannel classifier (`ecomMaxLines = 3`). |
| src/core/sim/constants.js, MessageBus.js, InformationLayer.js, WarehouseSim.js | Two-layer deterministic simulation core separating Physical TRUE stock/movement from Information-layer WMS SYSTEM stock, Sentry v1.37 entities/statuses, device channels, narrow Phase-6B `WmsAdapter` seam, typed actor/supervisor messaging, and append-only audit log. |
| src/core/Simulator.js, webpack.config.js | Replaced unlicensed `src/static/collector_guy.obj` (3.09 MiB) and `src/lib/OBJLoader.js` with procedural human figures (`human.js`) for legacy depots DEPO-1/2. |
| src/core/Manager.js | Staged loading with safe error recovery, coverage, collapsible legend, stock mode and honest data/illustrative notes. |
| src/core/FootwearSimulator.js | Lighting, presets, orthographic Top-View, Follow mode (click-to-follow + HUD banner), context-loss cleanup, safe storage handling, raycasting, hover and idle redraw suppression. |
| src/core/footwear/layout.js | CAD-calibrated double-faced rack geometry (36 pick / 28 reserve case slots). |
| src/core/footwear/StockRacks.js | Compacted row instances, stack settling, fill bars, orthographic/perspective LOD culling, and Top-View upper-level transparency. |
| src/core/footwear/inventory.js | Seeded quantities, SKU-level demand-driven replenishment, opened-case remainder conservation, aisle-batched forklift trips, reorder-point batched receiving, and shortage classification. |
| src/core/footwear/routing.js | Pure deterministic LC/CC/RC support-point graph wave router (2-state DP per side, <=27 items & <=8 order totes per trip), `OrderToteAllocator`, and height-dependent `pickDurationForY`. |
| src/core/footwear/TrafficGrid.js | Pure deterministic 1.5 m cell reservation, dynamic one-way aisle lock, FIFO aisle queue, forklift safety mutual exclusion, open-area local avoidance, shared-point queues, congestion heatmap accounting, and circular-wait deadlock guard. |
| src/core/footwear/PickNumbers.js | Single-draw-call instanced floor pick-number quad batch with 16×8 canvas texture atlas (`1..32`, checked/dimmed variants, dynamic `"3,4"` shared-location labels, ortho-zoom scaling). |
| src/core/footwear/CongestionOverlay.js | Single-draw-call toggleable floor congestion heatmap (`M`) + single-draw-call floating `"WAIT"` indicators above blocked agents. |
| src/core/footwear/human.js | Procedural ~1.75 m articulated `SkinnedMesh` human figure (hi-vis vest, reflective stripes, walk cycle, crouch/mid/high reach-and-pick, packing/unloading) in 1 draw call per figure. |
| src/core/footwear/AgentMarkers.js | Upright readable overhead Top-View agent badges (`P1–P3`, `FL`, `PK`, `DS`) with rotating heading pointers. |
| src/core/footwear/PackingStation.js | Illustrative order consolidation on packing tables (instanced box accumulation), animated packer (`human.js`), 6-box cartonization, outbound Bay B palletization, stretch-wrap, and dock dispatch shuttle. |
| src/core/footwear/Picking.js | Multi-picker pool (up to 3 concurrent), dynamic 36-box instanced picking trolley, 3D floor route ribbon & stop markers, shelf-to-trolley and packing-unload animations. |
| src/core/footwear/Replay.js | Wave-batch dispatch, stock reservation, demand-driven aisle-batched forklift replenishment, batched receiving, PackingStation integration, mini-map route overlay, and expanded KPIs. |
| src/core/footwear/Workspace.js | Selection, search, mini-map (including orthographic Top-View viewport rectangle), dimensions and simulation controls. |
| src/core/footwear/NavigationControls.js | Orbit, Walk, Orthographic Top-View (`T`), and Follow mode (Shoulder / Behind / Top-Follow with mouse orbit and `Esc`/WASD exit). |
| src/core/footwear/building.js | Static prop batching, dock placement, parking, protected crossing, hanging signs, baked floor shading, and hook to `zones.js`. |
| src/core/footwear/zones.js | Illustrative east and south floor zones (expanded packing/consolidation, receiving/QC, overflow staging, pallet & carton storage, battery charging, carrier consolidation, returns/totes, walkways & guard rails) positioned relative to computed bounds with instanced wraps/pads. |
| src/core/footwear/props.js | Dynamic instanced picking trolley (`makePickingTrolley`), packing equipment, roller conveyor, stretch wrapper, battery chargers, pallet jacks, empty pallet/carton stacks, tote stacks, supervisor podiums and movable forklift carriage. |
| src/core/footwear/util3d.js | Instance cleanup on reload. |
| src/static/styles.css | Scoped responsive controls, panels, progress and tooltip styling. |
| scripts/e2e/fw2.js, flow.js, perf.js, .gitignore | Configurable Chrome checks, controlled render timing and ignored local evidence directory. |

## Inventory, replenishment, and routing results

Run `npm test` (`node scripts/test_inventory.js`) for Day 1 (5 January 2023, 94 waves, 2,205 lines) and `node scripts/test_inventory.js --all` for all 9,707 waves (215,192 lines). Every line passed exact pair conservation (`stock + picked === initial + received`), CAD capacity bounds (36 face / 28 reserve cases), deterministic seeding, four-way shortage accounting (`shortWaitingReplenish + shortStockout + shortNoPickFace + shortUnslotted === short`, with every `shortWaitingReplenish` line asserted to have a pick-face cell), face-only direct receiving (`maxZeroAfterDue = 0 <= 1` wave after any receipt batch is due, trucks arriving strictly between waves), and the strict policy invariant (never sending a forklift when pick-face stock > 0 covers known demand). Enabling direct-to-face receiving for face-only SKUs cut full-year `shortStockout` by 95–100% across all four strategies (e.g. Class-Based `56,674 → 2,709`, Dedicated `51,985 → 0`, Random `45,404 → 37`, Hybrid `53,376 → 553`); every remaining stock-out is a single-wave demand spike exceeding a face-only SKU's physical pick-face capacity (`face.max`), because receiving trucks never arrive mid-pick.

### Day 1 sample (94 waves, 2,205 lines — CAD 36/28 capacities)

| Strategy | Filled | Short (wait / out / no face / unslotted) | Stock-out (before -> after) | Direct to face | Forklift trips (legacy -> new) | Trucks (legacy -> new) | End fill L1 / L2 / L3 / L4 (%) |
|---|---:|---|---:|---:|---:|---:|---|
| Random | 2,097 | 108 (4 / 0 / 10 / 94) | 0 -> **0** | 0 | 1,439 -> **19** (-98.7%) | 704 -> **0** | 68.5 / 69.5 / 56.0 / 56.3 |
| Class-Based | 1,940 | 265 (12 / 2 / 167 / 84) | 36 -> **2** | 87 | 1,283 -> **38** (-97.0%) | 633 -> **5** | 49.3 / 49.9 / 55.9 / 56.3 |
| Dedicated | 2,137 | 68 (0 / 0 / 40 / 28) | 0 -> **0** | 0 | 1,410 -> **1** (-99.9%) | 680 -> **0** | 71.1 / 71.4 / 56.0 / 56.4 |
| Hybrid | 2,205 | 0 (0 / 0 / 0 / 0) | 8 -> **0** | 18 | 1,449 -> **7** (-99.5%) | 709 -> **1** | 68.9 / 69.0 / 56.0 / 56.3 |

### Full dataset (`--all`: 9,707 waves, 215,192 lines)

| Strategy | Filled | Short (wait / out / no face / unslotted) | Stock-out (before -> after) | Direct to face | Forklift trips (legacy -> new) | Trucks (legacy -> new) | End fill L1 / L2 / L3 / L4 (%) |
|---|---:|---|---:|---:|---:|---:|---|
| Random | 180,127 | 35,065 (9,708 / 37 / 965 / 24,355) | 45,404 -> **37** (-99.9%) | 51,105 | 133,712 -> **19,381** (-85.5%) | 67,140 -> **1,591** | 27.5 / 30.2 / 49.2 / 49.6 |
| Class-Based | 175,729 | 39,463 (10,361 / 2,709 / 8,868 / 17,525) | 56,674 -> **2,709** (-95.2%) | 58,162 | 125,781 -> **19,754** (-84.3%) | 63,515 -> **2,726** | 35.9 / 36.1 / 49.0 / 50.8 |
| Dedicated | 191,883 | 23,309 (7,009 / 0 / 1,888 / 14,412) | 51,985 -> **0** (-100.0%) | 59,933 | 132,806 -> **16,825** (-87.3%) | 66,765 -> **1,732** | 26.3 / 27.8 / 50.2 / 51.5 |
| Hybrid | 194,056 | 21,136 (7,203 / 553 / 0 / 13,380) | 53,376 -> **553** (-99.0%) | 61,513 | 134,693 -> **17,416** (-87.1%) | 67,748 -> **2,063** | 27.7 / 28.1 / 49.4 / 50.3 |

On the first 20 CLASS-BASED waves, optimal LC/CC/RC support-graph wave batching reduced average travel distance from **1,631.8 m** (1-pair-per-trip) to **211.4 m** (87% reduction) with zero non-orthogonal legs. Order-tote verification confirmed Wave `#33168` (24 distinct orders) splits into 3 trips of <= 8 totes/trip and `OrderToteAllocator` rejects any attempt to place a box into another order's tote (`Order mismatch`).

### Multi-hour calibrated simulation & congestion benchmark (`node scripts/test_congestion.js` — 4 h / 14,400 s on unified `WarehouseSim`, CLASS-BASED + 2 REAL demand-driven forklifts)

All runs execute on the unified `WarehouseSim` core (`src/core/sim/WarehouseSim.js`, ~28,500× realtime in `scripts/sim_headless.js`). Forklift traffic comes strictly from **real demand-driven replenishment & receiving tasks** (5–31 trips/4 h vs. the old artificial 727-trip synthetic loop). Pick times are drawn from seeded DC research distributions (`walkSpeedTrolley = 1.15 m/s` grade B; `search 3–15 s` grade A; `touch 3–5.2 s` + `scan 2–4 s` grade B/C; `wave setup 60–150 s` grade A; picker speed `N(1, 0.1)` clipped `±20%` grade A + new trainee picker `0.68×` grade B; Korean Labour Standards Act shift breaks).

Every tick asserted zero double-occupancy of trolleys in narrow 1.47 m aisle cells, zero forklift/picker simultaneous aisle entry, physical stock conservation, system liveness, 60–120 lines/h calibration, exact determinism (`6P + 2FL` repeated byte-identically), and 100% inventory accuracy with realism OFF.

| Fleet (4 h, calibrated) | Trips / Picked | Rate (lines/h/P) | Util (%) | Real FL trips / Trucks | de Koster split: Travel / Search / Pick / Setup / Other / Wait (%) | Blocked events (avg s/blk) | Avg trip (ideal -> actual) | Inv. Acc (%) / Open BO / Sup |
|---|---:|---:|---:|---:|---|---:|---|---|
| 1P + 2FL | 23 / 387 | **115.9** | 83.5 | 5 / 1 | 35.3 / 23.7 / 22.6 / 13.3 / 5.0 / **0.0** | 0 (0.0 s) | 479.5 s -> **522.8 s** | 90.75% / 7 / 1 |
| 3P + 2FL | 58 / 998 | **102.2** | 81.4 | 17 / 3 | 37.4 / 21.6 / 20.8 / 12.8 / 4.0 / **3.4** | 37 (32.3 s) | 537.9 s -> **606.1 s** | 90.53% / 20 / 9 |
| 6P + 2FL | 85 / 1,528 | **85.2** | 74.7 | 19 / 4 | 36.3 / 19.4 / 18.6 / 10.9 / 3.2 / **11.5** | 191 (38.9 s) | 598.9 s -> **758.1 s** | 90.45% / 30 / 16 |
| 8P + 2FL | 100 / 1,873 | **79.0** | 74.1 | 31 / 5 | 36.0 / 18.6 / 17.8 / 10.8 / 2.8 / **14.0** | 357 (33.6 s) | 624.3 s -> **821.8 s** | 90.10% / 37 / 28 |

Calibration notes:
- **Throughput & time split**: lands squarely in the `60–120 lines/h` benchmark (`79–116 lines/h`; `85.2 lines/h` at 6P vs. Batt & Gallino 2018 `72–84 lines/h`), and the 6P time breakdown (`travel+wait 47.8%`, `search 19.4%`, `pick 18.6%`, `setup 10.9%`, `other 3.2%`) closely tracks de Koster 2007 (`50 / 20 / 15 / 10 / 5%`).
- **Congestion shift after pick-time calibration**: moving from idealized 1.6–2.8 s picks to realistic 10–24 s search+touch+scan picks reduced total blocked events (`6P`: `480 → 191`; `8P`: `779 → 357`), while **average blocking duration per aisle event rose from ~9.8 s/block to 32–39 s/block** as followers wait behind pickers actively searching/picking at narrow 1.47 m faces.
- **Omnichannel breakdown (4 h, 6P, inferred `<= 3L` e-com vs `> 3L` B2B)**: E-com `157 SOs` (`195 lines`, `137 shipped`, `100%` on-time, `817 s` avg cycle, `41.8 u/h` pack); B2B Store `57 SOs` (`1,596 lines`, `55 shipped`, `100%` on-time, `879 s` avg cycle, `335 u/h` pack).


## Browser and build evidence

Webpack 5.11.0 completed with three baseline asset-size warnings (`app.js` 903 KiB and `waves.json` 1.7 MiB; unlicensed `collector_guy.obj` 3.09 MiB removed).

On the CAD-calibrated hall (68.8 × 68.8 m, 1.47 m aisles), CLASS-BASED holds 31,916 small cartons and 9,443 reserve cases across 2,292 locations (max 60,912 / 16,800), plus the illustrative east/south operational zones, rigged human pickers, animated packer, instanced packing accumulation, Bay B dispatch shuttle, single-batch numbered floor stops, 4-walled colored labeled order totes, actual walked-path trails, toggleable congestion heatmap, collapsible Event Log, Supervisor & Realism controls, and Parameters (A/B/C) reference panel.

| Measured overview (SwiftShader 700 × 450) | Draw calls | Triangles | Approx. FPS |
|---|---:|---:|---:|
| `main` baseline (CAD calibrated, prior to Round 2) | 231 | ~163,000 | ~6.5–7.1 |
| Current scene with prop batching and distance detail disabled (control) | 2,279 | 634,318 | 2.22–2.25 |
| Current optimized (Phase 6A: Dual-layer core + Colored totes + Free movement + UI) | **233** | **165,514** | **8.18–8.26** |

Timing uses Chrome SwiftShader at 700 × 450, one warmup and five synchronous renders with pixel readback (+2 draw calls over `main`, well under the ~260-call target). Orthographic Top-View with active pickers, 1-draw-call numbered stop atlas, congestion heatmap, and overhead badges rendered in 252–287 calls. Screenshots were recorded separately at 1400 × 900.

Verification highlights:
- **Floor pick numbers & Top-View**: single `InstancedBufferGeometry` quad batch (`PickNumbers.js`) rendered 58 numbered floor stop markers across 6 active pickers in 1 draw call (combining shared locations such as `"5,6"` and `"10,11"`, dimming+ticking completed stops, scaling with ortho zoom, and showing matching numbers on the zoomed mini-map).
- **Order-segregated totes**: 24-order Wave `#33168` split cleanly into 3 trips (`8, 8, 6` totes); Follow HUD displayed `Picker P1 · Wave #33168 · Stop 1/8 · Order 1/8 · tote A · Carrying 1 boxes`; trolley close-up showed color-coded tote compartments (`A–H`) with vertical dividers and order-segregated unloading into `PackingStation`.
- **Congestion, queuing & heatmap**: adjustable `1P–8P` selector ran 6 concurrent pickers (`6P`), visibly queuing `P4` behind `P3` at a busy aisle entrance with floating `"WAIT"` badge, sidestepping around the I/O plaza, reporting live ideal-vs-actual wave times (`190s / 157s ideal`) and `61% walk · 20% pick · 19% wait`, and highlighting hot wait cells via `Heatmap (M)`.
- **Demand-driven replenishment & direct-to-face receiving**: manual pick of a covered SKU (`faceQty >= 2`) triggered **0** forklift trips; depleting a 1-pair pick face (`A-14-12`) triggered 1 forklift trip refilling `0 → 2` pairs; face-only SKUs received directly to pick face between waves with zero mid-pick trucks.
- **Packing & Dock Dispatch (illustrative)**: accumulated shoe boxes on packing tables per customer order, packed shipping cartons onto the Bay B staging pallet, stretch-wrapped it, and dispatched via electric pallet shuttle into open Shipping Bay B.

### Local screenshots

| View | Path |
|---|---|
| Floor pick numbers in Top-View (zoomed, `"5,6"` shared stops, mini-map numbers) | scripts/e2e/out/v-r5-numbers-top.png |
| Order-segregated trolley totes close-up (colored trays, dividers, picker reaching) | scripts/e2e/out/v-r5-trolley-totes.png |
| Aisle queue & blocking (`P4` waiting at busy aisle entrance with `"WAIT"` badge) | scripts/e2e/out/v-r5-aisle-queue.png |
| I/O & packing plaza avoidance (6P active around CC-08 and packing benches) | scripts/e2e/out/v-r5-io-avoidance.png |
| Congestion heatmap in Top-View (`Heatmap (M)` active, hot Class-A aisle entrances) | scripts/e2e/out/v-r5-heatmap.png |
| Overview (CAD hall + filled east & south zones) | scripts/e2e/out/v-overview.png |
| Orthographic Top-View (faded upper racks, upright agent badges, mini-map rect) | scripts/e2e/out/v-topview.png |
| Follow mode (Picker P1 over-the-shoulder + live `Order X/Y · tote` HUD banner) | scripts/e2e/out/v-follow.png |
| Replenishment trip (Follow camera on Forklift FL mid-aisle) | scripts/e2e/out/v-replenishment.png |
| Packing station (accumulated boxes on tables + animated packer) | scripts/e2e/out/v-packing-tables.png |
| Outbound dock dispatch (wrapped 8-carton pallet + shuttle at Shipping Bay B) | scripts/e2e/out/v-packing-dock.png |
| Active wave route (floor ribbon + mini-map + KPIs) | scripts/e2e/out/v-wave-route.png |
| Loaded wave trolley (11 boxes stacked on 3 shelves) | scripts/e2e/out/v-wave-trolley.png |
| Realistic human picker close-up (crouch/reach) | scripts/e2e/out/v-picker-closeup.png |
| East floor zones eye-level (battery charging, pallet/carton storage) | scripts/e2e/out/v-zones-east.png |
| South floor zones eye-level (packing, conveyor, stretch-wrapper) | scripts/e2e/out/v-zones-south.png |
| I/O and packing / Shipping / Walk / Hover / Upper | scripts/e2e/out/v-preset2.png, v-preset3.png, v-walk.png, v-aisle-hover.png, v-upper.png |
| Transfer / Depleted / Refilled | scripts/e2e/out/v-picking.png, v-depleted.png, v-refilled.png |
| Stock colors / Pick heat / Blocks | scripts/e2e/out/v-stock.png, v-picks-overview.png, v-blocks-picks.png |
| Legacy filter and routing | scripts/e2e/out/filter.png, scripts/e2e/out/routing-draw.png |

### Regression runs

DEPO-1 and DEPO-2 each displayed five weight options, five product options and three routing orders, completing with zero console messages (`ORDER-1000`: 390.0 m → 219.4 m for DEPO-1; 391.1 m → 278.0 m for DEPO-2).

The H-10-40 close-up used 197 calls and 323,676 triangles. Blocks plus pick history used 232 calls. Reload kept color and view settings with 23 scene children before and after toggling. The deterministic walk test moved 1.650001 m in 1 s at both 5 and 60 Hz and finished outside colliders. All four footwear depots loaded 2,292 locations and 9,443 reserve cases each (small cartons: 31,916 Class-Based, 44,084 Random, 45,523 Dedicated, 44,133 Hybrid). All automated checks exited 0 with **zero browser console errors or exceptions**, and the production URL showed the simulation HUD with `window.__wms` undefined.

## Assets (Phase 6C/6D, illustrative)

`src/core/footwear/assets/` contains procedural equipment built from primitives, with no third-party models or images. It is not wired into the simulation. Every asset is illustrative except the dock door positions, which `dockPositions(cad)` takes from `data/cad_layout.json` with the same mapping as building.js. Each rigid part is merged into one vertex-coloured mesh (`kit.js`), and cartons, parcels, pallets, totes and LPN tags are instanced or atlased. Factories return `{ group, ...setters, update(dt) }`, with durations in simulated seconds.

| File | Assets |
|---|---|
| vehicles.js | Narrow-aisle man-up order picker (`ORDER_PICKER`), counterbalance forklift (`FORKLIFT`), electric pallet jack (`PALLET_JACK`), 13.6 m semi-trailer / 7.2 m box truck (`TRAILER_TYPES`, 26 / 14 pallet slots) |
| outbound.js | Roll cage, staging lanes (Bay A parcel / B store / C LTL), pallet build, stretch wrap, dock leveller, `dockPositions`, `alignTrailerToDock` |
| receiving.js | Inbound staging lanes with LPN tag atlas, `makeLpnTag` sprite, QC table, receiving desk |
| packing.js | E-commerce pack station and B2B 6-shoe-box carton station, each with a packer anchor and a gravity tote queue rack |
| gallery.js | `?debug&assets` gallery (own renderer, simulator lighting), handle `window.__assets` |

The order picker has a 1.00 m chassis, base legs and gates in the 1.473 m CAD aisle, which leaves 0.237 m per side. Loads must be at most 1.0 m wide; the demo load is a 0.8 m EUR pallet with LARGE_BOX cases. The lift travel of 4.25 m puts the fork top at 4.50 m, above the level-4 beam (4.42 m). `orderPickerLiftForLevel(n)` returns the lift needed for each level. The trailer bed sits flush with the hall floor (y = 0), so its wheels hang below the hall floor plane.

The existing-file change is one guarded line in FootwearSimulator.js, a dynamic import when the URL has both `debug` and `assets`. Webpack emits it as a separate chunk, so the normal app bundle is unchanged.

Run `node scripts/e2e/assets.js` (BASE_URL defaults to http://localhost:3031/, CDP_PORT to 9341). It clicks a depot, waits for `window.__assets`, sets gallery time to 7.5 s, saves `scripts/e2e/out/assets-<name>.png` for 12 exhibits plus `assets-overview.png`, and asserts zero console errors. Result: zero errors, and 94 draw calls for the whole gallery (SwiftShader, 1400 × 900, floor included). Per asset, counted with only that asset visible and no floor: order picker 9 (with mock aisle and operator), forklift 10 (with operator and pallet), pallet jack 6, trailer at dock 10 (with wall and leveller), box truck 7, roll cage ×3 6, staging lanes 17 (with 7 pallet builds), pallet build 2, stretch wrap 5, receiving 9, e-com station 5, B2B station 7 (packer figures add 1 each).

Asset follow-up checks. The e2e measures the bare order picker with Box3: 1.000 m wide. The forks reach 4.50 m at full lift, and the mast tops out at 6.91 m. The three `dockPositions(cad)` entries match the scene's `dock-A/B/C` door meshes in z exactly, and in x within 0.08 m (the door plane is inset 0.08 m). Bare draw calls, with no operator, load, mock aisle or wall: order picker 5, forklift 7, pallet jack 4, semi-trailer 7, box truck 7, roll cage 2, staging lanes 3, pallet build 2, stretch wrap 2 while idle (3 while wrapping), dock leveller 3, inbound staging 5, QC table 1, receiving desk 1, e-com station 4, B2B station 6. `VEHICLE_SPEEDS` and `approach()` hold illustrative travel and lift rates, because the setters are instantaneous. `update(dt, realDt)` drives beacons, wheel spin and turntable spin from wall-clock `realDt`, so they do not alias at 20x or 60x. The simulator renders only when dirty and has `shadowMap.autoUpdate = false`, so wiring code must set `hoverDirty` and `shadowMap.needsUpdate` while assets animate.

## Phase 6C — Unified Engine, Physical Put-Away, Multi-Packer & Outbound Chain

### Unified Browser + Headless Engine (`WarehouseSim`)
- Eliminated the duplicate browser simulation path: `Replay.js`, `Picking.js`, and `PackingStation.js` now act strictly as 3D view/controllers over a single `WarehouseSim` instance (`src/core/sim/WarehouseSim.js`) advanced via canonical `FIXED_DT = 0.25 s` ticks (`sim.advance(dt * speed)`).
- Added pure CommonJS `src/core/sim/layoutData.js` mirroring `layout.js` + `building.js` with `data/cad_layout.json` so Node runners (`sim_headless.js`, `test_congestion.js`) and the browser construct bit-identical CAD coordinates, aisles, I/O, packing stations, and dock `doorZs`.
- **Browser-vs-Headless KPI parity check** (in `scripts/e2e/fw2.js`, 30 simulated minutes = `1800 s`, 3 pickers, 4 pack stations, `CLASS-BASED`, seed `9173`):
  - Browser & Headless **exact match**: `simTime=1800`, `picked=106`, `short=12`, `forkliftTrips=0`, `linesPerHourPerPicker=90.4`, `completedTrips=7`, `putawaysCompleted=1`, `ecomPacked=30`, `b2bPacked=11`, `invAcc=90.84%`.
- **Sentry lifecycle enforcement (`InformationLayer.js` + `WarehouseSim.js`)**:
  - `registerOrderExpectedLines()` tracks total released lines per SO across split batches; `cmdCompleteBatch` transitions an SO `OPEN -> PICKED` only when all lines across all batches are resolved (no `PENDING` tasks).
  - `cmdPackVerify` rejects `OPEN` orders (`code: "NOT_PICKED"`); partial orders wait in packing consolidation until `PICKED`. Asserted `ordersShipped <= ordersPacked <= ordersPicked` in `test_inventory.js` and `test_congestion.js`.

### Phase 6C Warehouse Mechanics (built once in `WarehouseSim`, wired with `src/core/footwear/assets/`)
- **Physical Inbound -> Staging -> QC -> Pallet-by-Pallet Put-away**: Inbound box truck docks at Dock A and unloads pallet by pallet into physical Receiving Staging (`stagingUnits`, Sentry `Staging` bin), followed by a seeded QC/LPN timer (`asnMismatchProb`, `damageProb`). Narrow-aisle man-up order pickers (`FL1`, `FL2`, `makeOrderPicker`, 1.00 m wide in 1.47 m aisles) interleave Staging put-away to L3–4 reserve (or L1–2 pick face for face-only SKUs) with demand-driven replenishment. Rack stock changes ONLY on physical placement; exact conservation `rackStock + stagingUnits + picked === initialStock + received` holds on every tick.
- **MHE Battery Drain/Charging & Finite Trolley Pool**: `FL1`/`FL2` drain battery during travel/lift and return to east charging bays on supervisor `go_to_charger` below `vehicleBatteryLowPct` (25% -> 95%); finite `trolleyPoolSize` (default 8) tracks I/O trolley contention (`trolleyWaits`).
- **Multi-Packer Staffed Area (2 types, UI-adjustable 1–8, default 4)** + **Consumables**: Default 2 E-com parcel stations (`makeEcomPackStation`, inferred `<= 3` lines) + 2 B2B 6-box carton stations (`makeB2BCartonStation`, `> 3` lines), each staffed with a human packer; supervisor dynamically rebalances idle stations across channels when queues build; consumable cartons/pallets/film rolls deplete and trigger refills from storage.
- **Omnichannel Outbound Chain (Bays A/B/C, illustrative)**:
  - Bay A (`ecom`): parcels fill galvanised roll cages (`makeRollCage`, 12 parcels/cage), loaded into scheduled Bay A parcel trucks (`makeTrailer("box")`).
  - Bay B (`b2b`): 6-box cartons build 8-carton store pallets (`makePalletBuild` + `makeStretchWrap`), moved by an electric pallet jack (`makeElectricPalletJack`) through the open Bay B doorway into a docked cutaway 13.6 m semi-trailer (`makeTrailer("semi")`) that departs east across the exterior concrete loading apron (`trucksDeparted`, `onTimeDeparturesPct`, `rolledOverCartons`).
  - Bay C: overflow LTL/parcel lane and truck.

### Calibration, Verification & Performance (4 h `test_congestion.js` on CAD layout + `verify.sh --e2e`)
- `1P + 4PK + 2FL`: `119.7 lines/h`, `83.8%` util, `5` flTrips, `1` putaway (`d2s 62.5s`), `SO 62/62/62`, `9` departures.
- `3P + 4PK + 2FL`: `104.1 lines/h`, `79.0%` util, `17` flTrips, `10` putaways (`d2s 89.2s`), `SO 115/118/126`, `16` departures.
- `6P + 4PK + 2FL`: `85.6 lines/h`, `74.4%` util, `18` flTrips, `14` putaways (`d2s 85.9s`), `1` battery charge event, `2` supply refills, `SO 183/189/189`, `26` departures; de Koster split `30.1%` travel + `15.2%` wait / `21.1%` search / `18.6%` pick / `11.8%` setup / `3.2%` other; `4h` headless runs in `~1.3 s` (`>10,000x` realtime).
- `8P + 4PK + 2FL`: `75.5 lines/h`, `71.3%` util, `27` flTrips, `18` putaways (`d2s 85.5s`), `SO 208/214/215`, `28` departures.
- **Overview performance**: **249 draw calls / 179,916 triangles / 7.58 FPS** SwiftShader (within `<= 260` call budget, vs `233` baseline prior to asset wiring).
- **Verification**: `scripts/verify.sh --e2e` -> **ALL PASS** (webpack build, `test_inventory`, `test_congestion`, `test_wms_adapter` 115 checks, `sim_headless`, `fw2` zero console errors, `flow` DEPO-1, `assets` gallery); `scripts/mutation/run_mutations.js` -> **27/27 killed**.

### Phase 6C Screenshots
| View | Path |
|---|---|
| Staging pallet put-away to L3–4 by elevated narrow-aisle order picker (`FL1` in 1.47 m aisle) | scripts/e2e/out/v-6c-staging-putaway.png |
| 4 staffed packing stations of two types (2 E-com parcel + 2 B2B 6-box carton) | scripts/e2e/out/v-6c-packers-4.png |
| Bay A parcel roll cages filling in front of Shipping Bay A | scripts/e2e/out/v-6c-bayA-cage.png |
| Store pallet loading via electric pallet jack into docked semi-trailer through open Bay B doorway | scripts/e2e/out/v-6c-bayB-loading.png |
| Outbound semi-trailer + tractor departing east from Bay B across the loading yard apron | scripts/e2e/out/v-6c-truck-departing.png |

### Prop Behaviour Audit (remaining static/illustrative props)
- **Architectural shell & safety furniture** (walls, columns, high-bay lamps, sprinkler mains, south office partition/desks, fire stations, bollards, guard rails, overhead signs, dock bumpers/levellers): static by nature.
- **Secondary zone dressing** (`zones.js`, labelled illustrative): background pallet/carton storage stacks, static parked spare forklifts in charging slots, roller conveyor/turntable, returns/re-boxing tables, and overflow lane pallet stacks remain batched static background props to preserve the `<= 260` overview draw-call budget while live operations use the dynamic `assets/` packing stations, staging pallets, roll cages, Bay B pallet build/wrap, pallet jack, order pickers, and dock trailers.
- **Movement seam note**: Pedestrian/vehicle motion inside `WarehouseSim.js` (`stepPickers`/`stepForklifts` + `TrafficGrid.js`) was intentionally left unmodified for the parallel movement branch (`src/core/sim/movement/`) to plug in cleanly.
