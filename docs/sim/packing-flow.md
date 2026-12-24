# Packing flow: direct and handled

`packFlow` is fixed at the start of a run (`WarehouseSim.reset`). An absent setting means `direct`.

| | `direct` (engine default, study, goldens) | `handled` (browser default) |
|---|---|---|
| Unload table | given on arrival | asked for after the last pick, given in the order of asking; without one the picker joins the waiting line |
| Unloaded pairs | shared by all stations | stay on the shelf of the table where they were unloaded |
| Packer | fixed at the bench, a timer | walks: fetches pairs, packs, carries cartons |
| Finished carton | in the bay at once | on the station's shelf, then on the packer's cart, then in the bay |

Code: `src/core/sim/subsystems/packers.js`. Test: `scripts/test_packing_flow.js` (`--sweep=N` for random settings).

## Handled flow

1. **Table.** The free table with most to do with the trip: its shelf already holds pairs of the same orders, then a
   staffed station of the same channel, then the emptiest shelf.
2. **Fetch.** A job starts when the order is complete, as before. The packer walks to each shelf that holds its pairs.
3. **Pack.** The drawn pack time is unchanged. It is shown as box 15%, fill and check 55%, seal 15%, label 15%.
4. **Carry.** The cart leaves when it is full (8 parcels or 4 store cartons), when there has been nothing to pack for
   15 s, or within 4 min of the carrier's cut-off. The station does not pack meanwhile. If the bay is full on arrival,
   the cartons go on to Bay C.
5. **Ship.** A carton counts for its bay on arrival. `orderCartonsOpen` rises at pack-verify, so an order cannot ship
   while one of its cartons is still on the way.
6. **Closed station.** The packer finishes a cart trip under way. Fetched pairs go back to the shelf; another packer
   takes the finished cartons along.

Packers walk south of the tables, so the pick aisle north of them stays free. They wait at the edge of the forklift
highway for a coming truck. Forklifts bound for the west aisles use the strip south of the tables instead of driving
through the benches.

## Assumptions (grade C, no measurement behind them)

2 s per pair fetched, 2 s per carton loaded, 3 s (parcel) or 5 s (store carton) per carton placed, the cart sizes and
the step shares above. The pack time may already include some fetching at the source, so the handled flow is the slower
end of the range.
