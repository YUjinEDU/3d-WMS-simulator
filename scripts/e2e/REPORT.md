# Footwear warehouse verification

All paths are relative to the repository root. Changes remain uncommitted. The source dataset was read only.

## How to run

Use the existing data/footwear.json, or run `python scripts/convert_footwear.py "<dataset>"` first. Run `python scripts/convert_waves.py "<dataset>"` to regenerate data/waves.json. In PowerShell set `$env:NODE_OPTIONS="--openssl-legacy-provider"`, run `npm run build`, then `node mock-server.js`. The default is http://localhost:3001. PORT overrides the mock port.

Select a footwear depot. Search H-10-13, enable **Pick box** and click a small carton for a single-box inspection trip, or click **Play** / **Step wave** to run realistic wave-batch picking (up to 27 items per trolley trip along the LC/CC/RC support-point graph, visibly stacking picked cartons on the trolley shelves and unloading at the I/O packing station). Speeds 5x and 10x–100x deterministically dispatch 2 and 3 concurrent pickers. Reset restores seeded quantities. A short line means no matching pick-face stock was available. Use **Display**, **Floor map**, the menu icon and H to toggle the panels. Double-click to inspect with picking disabled.

Run `node scripts/e2e/fw2.js`, `node scripts/e2e/flow.js` and `node scripts/e2e/flow.js scripts/e2e/out/depo2 DEPO-2`. Set CHROME_PATH, BASE_URL and CDP_PORT to override the Windows Chrome path, local URL and DevTools port. The first argument sets the screenshot directory, the second selects a depot. The reference picking scenario uses CLASS-BASED. Chrome uses SwiftShader on default local DevTools ports 9336 and 9334. The footwear script enables ?debug during verification and checks a clean URL separately.

## Provenance and assumptions

| Topic | Basis and decision |
|---|---|
| Locations | Storage_Location.csv and the four level SVGs supply the rack centers. Aisle letters and columns identify locations. Physical aisles use the 17 LC support lines. The scale of 3.66 m per 48 coordinate units is derived. |
| Source inventory | The 18 cells per record are reference and size. All four strategies matched their 41,256 cells each, including 10,800 upper-level cells per strategy. No observed on-hand balances are available. |
| Physical model | Dimensions in metres follow the paper. The 3 × 3 × 6 arrangement yields 54 small cartons per pick compartment. Reserve levels use 4 × 3 × 4, or 48 cases. The earlier three-case display has been superseded. |
| Synthetic inventory | Seed 9173 weights initial fill by log historical demand plus variation. One pair per shoe box is assumed. A reserve case holds up to six of a single SKU. Each face cell can hold three pairs. The first 12 reserve cells have three case positions each and six have two. Partly used cases remain until empty. |
| Demand | All 215,192 Picking_Wave lines request one unit each. Waves are ordered by earliest linked Customer_Order creation time, then number. Exact execution timestamps are unavailable. Each strategy rematches reference and size across its own pick faces. 23,609 historical lines lack mapped coordinates and remain in the demand stream. They do not contribute to the spatial history heat map. Missing strategy IDs are 0, 49, 48 and 48 for Random, Class-Based, Dedicated and Hybrid respectively. |
| Operations | Wave-batch picking dispatches up to 27 items per trolley trip (paper sec. 3.2) along the LC/CC/RC support-point graph via deterministic per-side 2-state DP (S-shape traverse vs. aisle U-turn), visiting all stops in one tour, stacking picked cartons visibly on the 3-shelf trolley, and unloading at the I/O packing station. Higher replay speeds (5x / 10x+) deterministically run 2–3 concurrent pickers with stock reservation to prevent double-booking; forklift replenishment runs concurrently on a FIFO queue. Manual **Pick box** still executes a 1-box inspection trip. Each cell at one or zero pairs triggers a refill from a matching reserve cell when present. Empty reserves receive before transfer; low reserves at six pairs or fewer receive after transfer. Missing SKUs are never substituted. |
| Interpretation | Refill travel, truck receipts through shipping A, expanded packing/consolidation benches, gravity roller conveyor, turntable stretch-wrapper, overflow outbound staging, northeast receiving/QC inspection & quarantine bay, empty-pallet and flat-carton material storage, forklift battery charging bay, carrier consolidation, returns/re-boxing, tote stacks, pedestrian walkway network, guard rails, parked equipment, colors and lighting are all **illustrative** (grounded schematically in Fig. 3 and layout SVGs, positioned relative to computed bounds). The human picker (~1.75 m articulated `SkinnedMesh` in hi-vis vest) is built procedurally in code (`human.js`) with no third-party assets. The replay is a visual scenario, not measured warehouse productivity. |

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
| scripts/convert_waves.py, data/waves.json | Chronological demand and coverage conversion. |
| scripts/audit_footwear.py | Read-only coordinate and stock-cell checks. |
| scripts/test_inventory.js | Determinism, capacity, conservation and line accounting tests. |
| src/core/Manager.js | Staged loading, coverage, collapsible legend, stock mode and inference notes. |
| src/core/FootwearSimulator.js | Lighting, presets, fly-to, raycasting, hover, debug gating and idle redraw suppression. |
| src/core/footwear/layout.js | True three-dimensional carton and case slots. |
| src/core/footwear/StockRacks.js | Compacted row instances, stack settling, fill bars, frustum tests and distant textured location proxies. |
| src/core/footwear/inventory.js | Seeded quantities, CAD-ready capacity parameterization (`pickCapacity`/`caseCapacity`), and pure model transitions independent of the scene. |
| src/core/footwear/routing.js | Pure deterministic LC/CC/RC support-point graph wave router (2-state DP per side, <=27 items per trolley batch). |
| src/core/footwear/human.js | Procedural ~1.75 m articulated `SkinnedMesh` human picker (hi-vis vest, reflective stripes, walk cycle, crouch/mid/high reach-and-pick, unloading) in 1 draw call per picker. |
| src/core/footwear/Picking.js | Multi-picker pool (up to 3 concurrent), dynamic 36-box instanced picking trolley, 3D floor route ribbon & stop markers, shelf-to-trolley and packing-unload animations. |
| src/core/footwear/Replay.js | Wave-batch dispatch, stock reservation, concurrent FIFO forklift replenishment, mini-map route overlay, wave progress & travel distance KPIs, reset. |
| src/core/footwear/Workspace.js | Selection, search, map, dimensions and simulation controls. |
| src/core/footwear/NavigationControls.js | Bounded orbit pivot and walk, acceleration and collision substeps. |
| src/core/footwear/building.js | Static prop batching, dock placement, parking, protected crossing, hanging signs, baked floor shading, and hook to `zones.js`. |
| src/core/footwear/zones.js | Illustrative east and south floor zones (expanded packing/consolidation, receiving/QC, overflow staging, pallet & carton storage, battery charging, carrier consolidation, returns/totes, walkways & guard rails) positioned relative to computed bounds with instanced wraps/pads. |
| src/core/footwear/props.js | Dynamic instanced picking trolley (`makePickingTrolley`), packing equipment, roller conveyor, stretch wrapper, battery chargers, pallet jacks, empty pallet/carton stacks, tote stacks, supervisor podiums and movable forklift carriage. |
| src/core/footwear/util3d.js | Instance cleanup on reload. |
| src/static/styles.css | Scoped responsive controls, panels, progress and tooltip styling. |
| scripts/e2e/fw2.js, flow.js, perf.js, .gitignore | Configurable Chrome checks, controlled render timing and ignored local evidence directory. |

## Inventory and routing results

On 5 January 2023, the earliest linked day, 94 waves covered 2,205 unit lines. Run `node scripts/test_inventory.js` for this sample and append `--all` for all 9,707 waves (215,192 lines). Each line was checked for conservation including receipts, deterministic seeding, min/max limits (both legacy 54/48 and CAD 36/28 capacities), and line totals across all four strategies. On the first 20 CLASS-BASED waves, optimal LC/CC/RC support-graph wave batching reduced average travel distance from **1,631.8 m** (1-pair-per-trip) to **211.4 m** (87% reduction) with zero non-orthogonal legs.

| Strategy | Pairs picked / filled | Short | Refills | Receipts | End fill L1 / L2 / L3 / L4 (%) |
|---|---:|---:|---:|---:|---|
| Random | 2,101 | 104 | 754 | 138 | 70.0 / 70.6 / 54.9 / 55.5 |
| Class-Based | 1,946 | 259 | 660 | 123 | 52.4 / 52.7 / 54.9 / 55.6 |
| Dedicated | 2,137 | 68 | 713 | 114 | 71.3 / 71.7 / 54.7 / 55.5 |
| Hybrid | 2,201 | 4 | 752 | 136 | 69.8 / 70.0 / 54.9 / 55.5 |


## Browser and build evidence

Webpack 5.11.0 completed with three warnings (identical to baseline). The remaining asset size, entrypoint size and performance recommendation warnings concern app.js (782 KiB), waves.json (1.19 MiB fetched only by footwear) and collector_guy.obj (3.09 MiB legacy model). No warning thresholds were changed. The large footwear layout JSON remains on the API server.

The supplied original overview was 803 calls and about 496k triangles for an earlier simplified 30,456/1,800-carton display. CLASS-BASED now holds 48,556 small cartons and 15,924 cases in 2,292 locations, plus the new illustrative east/south operational zones and rigged human picker. Near rows draw exact carton dimensions; rows beyond 23 m substitute one fill-height textured block per location. Static zone props share cached materials so `batchProps` collapses them, and all new wrapped-pallet stretch wraps and floor pads are instanced. No idle redraws are needed in stationary orbit.

| Measured overview | Draw calls | Triangles | Approx. FPS |
|---|---:|---:|---:|
| Baseline optimized (prior to realism upgrade) | 228 | 167,810 | 7.13 |
| Current scene with prop batching and distance detail disabled (control) | 3,765 | 959,030 | 1.31–1.51 |
| Current optimized (new zones + rigged human + wave trolley) | 232 | 212,774 | 4.72–6.55 |

Timing uses Chrome SwiftShader at 700 × 450, one warmup and five synchronous renders with pixel readback (software rasterizer variance depends on host load; draw calls increased by only +4 from 228 to 232, well below the 300-call ceiling). Screenshots were recorded separately at 1400 × 900.

The synthetic H-10-13 manual trip took a cell from 2 to 1 to 3 pairs (location 28 → 27 → 29 pairs), removing one reserve case in transit and adding 14 pairs on receipt; Reset restored initial instance counts. The first stepped wave (#33168) picked 22 pairs in a single 260.3 m wave-batch tour with 2 short lines, 8 refills and 1 receipt; mid-wave capture verified 11 stacked cartons on the trolley after 158.1 m walked. Multi-picker concurrency at 10x deterministically dispatched waves #33168 (260 m), #33169 (276 m) and #33170 (160 m) across 3 pickers simultaneously. The deterministic walking test moved 1.650001 m from rest in one second at both 5 and 60 updates per second.

### Local screenshots

| View | Path |
|---|---|
| Overview (filled east & south zones) | scripts/e2e/out/v-overview.png |
| Active wave route (floor ribbon + mini-map + KPIs) | scripts/e2e/out/v-wave-route.png |
| Loaded wave trolley (11 boxes stacked on 3 shelves) | scripts/e2e/out/v-wave-trolley.png |
| Realistic human picker close-up (crouch/reach) | scripts/e2e/out/v-picker-closeup.png |
| East floor zones eye-level (battery charging, pallet/carton storage) | scripts/e2e/out/v-zones-east.png |
| South floor zones eye-level (packing, conveyor, stretch-wrapper) | scripts/e2e/out/v-zones-south.png |
| I/O and packing | scripts/e2e/out/v-preset2.png |
| Shipping | scripts/e2e/out/v-preset3.png |
| Walk | scripts/e2e/out/v-walk.png |
| Hover | scripts/e2e/out/v-aisle-hover.png |
| Upper levels | scripts/e2e/out/v-upper.png |
| Transfer | scripts/e2e/out/v-picking.png |
| Depleted and refilled | scripts/e2e/out/v-depleted.png and scripts/e2e/out/v-refilled.png |
| Inbound truck | scripts/e2e/out/v-receiving.png |
| Stock colors | scripts/e2e/out/v-stock.png |
| Pick heat and blocks | scripts/e2e/out/v-picks-overview.png and scripts/e2e/out/v-blocks-picks.png |
| Legacy filter and routing | scripts/e2e/out/filter.png and scripts/e2e/out/routing-draw.png |

### Regression runs

DEPO-1 and DEPO-2 each displayed five weight options, five product options and three routing orders. The weight filter and route drawing completed without console messages (`ORDER-1000`: 296.6 m → 286.0 m for DEPO-1; 309.5 m → 215.7 m for DEPO-2). Mock routes depend on server request order.

The H-10-40 close-up used 226 calls and 374,136 triangles. Blocks plus pick history used 231 calls. Reload kept the color and view settings with 21 scene children before and after toggling. The walk test used drag fallback without pointer lock and finished outside colliders. All four footwear depots loaded 2,292 locations and 15,924 reserve cases each (small cartons: 48,556 Class-Based, 64,761 Random, 65,989 Dedicated, 64,492 Hybrid). All automated checks exited 0 with zero browser console errors or exceptions, and the production URL showed the simulation HUD with `window.__wms` undefined.
