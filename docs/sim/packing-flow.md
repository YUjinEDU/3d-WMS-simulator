# Packing flow: direct and handled

`packFlow` is fixed at the start of a run (`WarehouseSim.reset`). An absent setting means `direct`.

| | `direct` (engine default, study, goldens) | `handled` (browser default) |
|---|---|---|
| Unload table | given on arrival | asked for after the last pick, given in the order of asking; without one the picker joins the waiting line |
| Unloading | all pairs at the end of the unload time | one by one, evenly over the same time |
| Unloaded pairs | a count per order, shared by all stations | one record per pair, on the shelf of the table where it was unloaded |
| Packer | fixed at the bench, a timer | walks: fetches pairs, packs, carries cartons |
| Finished carton | in the bay at once | on the station's shelf, then on the packer's cart, then in the bay |

Each pair keeps its number, SKU, order, picker and tote up to the departed truck; what the screen shows of it and the
count checks per order: `sim/shipment-trace-ko.md`.

Code: `src/core/sim/subsystems/packers.js`, `outbound.js`. Test: `scripts/test_packing_flow.js` (`--sweep=N` for
random settings).

## Handled flow

1. **Table.** The free table with most to do with the trip: its shelf already holds pairs of the same orders, then a
   staffed station of the same channel, then the emptiest shelf.
2. **Fetch.** A job starts when the order is complete, as before. The packer walks to each shelf that holds its pairs.
3. **Pack.** The drawn pack time is unchanged. It is shown as box 15%, fill and check 55%, seal 15%, label 15%.
4. **Carry.** The cart leaves when it is full (8 parcels or 4 store cartons), when there has been nothing to pack for
   15 s, or within 4 min of the carrier's cut-off. The station does not pack meanwhile. If the bay is full on arrival,
   the cartons go on to Bay C.
5. **Bays.** Every cage and pallet has its own floor spot from its first carton. A full pallet is wrapped where it
   stands and the next one starts beside it. The jack fetches, lifts (3 s), drives and sets down each pallet. At the
   cut-off a truck takes one part-full pallet; later cartons wait for the next truck. A pallet holds 8 cartons; when
   the next one is full too while the film is busy, cartons go to Bay C. A trailer holds 26 pallets.
6. **Ship.** A carton counts for its bay on arrival. `orderCartonsOpen` rises at pack-verify, so an order cannot ship
   while one of its cartons is still on the way.
7. **Closed station.** The packer finishes a cart trip under way. Fetched pairs go back to the shelf; another packer
   takes the finished cartons along.

Packers walk south of the tables (1.3 m behind the first row, 0.9 m behind the second, where the trucks drive), so the
pick aisle north of them stays free. They wait at the edge of the forklift highway for a coming truck. Forklifts bound
for the west aisles use the strip south of the tables instead of driving through the benches.

## Assumptions (grade C, no measurement behind them)

2 s per pair fetched, 2 s per carton loaded, 3 s to lift a pallet, 3 s (parcel) or 5 s (store carton) per carton
placed, the cart sizes and the step shares above. The pack time may already include some fetching at the source, so
the handled flow is the slower end of the range.
