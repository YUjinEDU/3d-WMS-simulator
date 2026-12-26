# Packing flow: direct and handled

`packFlow` is fixed at the start of a run (`WarehouseSim.reset`). An absent setting means `direct`.
The browser runs a third one, `line` ([packing-line.md](packing-line.md)); it was `handled` until 2026-12-26.

| | `direct` (engine default, study, goldens) | `handled` |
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

Packers walk south of the tables (1.3 m behind the first row, 1.1 m behind the second, where the trucks drive), so the
pick aisle north of them stays free. They wait at the edge of the forklift highway for a coming truck. Forklifts bound
for the west aisles use the lane between the tables and the bays (z 10.87) instead of driving through the benches, or the
strip next to the tables when another truck stands there. Pickers walk past a truck that waits there.

**People, not points** (2026-12-26). Packers turn at 4 rad/s; up to four at one shelf stand side by side, and a job that needs a
fifth waits; a truck that swings round makes them step aside quickly (1.4 times their pace), never further; one at a time stands at
the container of a bay, the next waits 2.6 m off (the nearer first, then the lower station). The way to the bays and the
way back are two lanes 0.9 m apart, between the containers and the parked jack, and nobody comes nearer than 0.2 m off their
line to the containers beside it. Who loads a cage or the overflow lot on the truck walks: 28 s there and back (before:
12 s and 10 s, a push at 4.4 m/s). A lot takes no more cartons from the moment somebody grips it (6 s into the trip) until
it has left its place (9 s). The WMS out of order: a job that ends during the outage waits for its confirmation; before,
the one that ended in that very moment passed. `test_packing_flow.js` checks all of this in every tick.

**A second row of tables** (stations 5-8). Pickers unload from the lane between the two rows. It takes one trolley and
nobody can pass, so it is one-way: in from the central corridor, out at the east end, and a table there is given only when
nobody stands before it. Who is led out south of the tables goes on behind them, and home by the short way.

**Waiting for a table.** Places beside the central corridor, south of the first row (north of it with two rows), one
trolley each. Who comes pulling goes in ahead of the trolley, so it never stands across the corridor.

Open: the packers' carts are drawn and kept clear of containers, but are not bodies in the collision model. In 32
packer-hours with 4 stations two packers overlap by more than 3 cm for 129 s in all (607 s before), a cart and a person for
225 s, two carts for 75 s, a cart and a pallet or cage while turning for about 240 s; with 7 stations it is more.

## Assumptions (grade C, no measurement behind them)

2 s per pair fetched, 2 s per carton loaded, 3 s to lift a pallet, 3 s (parcel) or 5 s (store carton) per carton
placed, the cart sizes and the step shares above. The pack time may already include some fetching at the source, so
the handled flow is the slower end of the range.
