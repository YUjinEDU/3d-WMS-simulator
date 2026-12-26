# Time to pack a carton

For the People answer (`docs/product.md`): how many packers a shop needs depends on how long a carton takes and how
many pieces it holds. The model was built for shoes: a web parcel of up to 3 pairs in 45 to 90 s (`packTimeSimple`, mode
65 s), a store carton of up to 6 pairs in 58 s + 4.5 s a pair. With small items a parcel holds far more than 3 pieces.
What is known, and what the engine uses with `cartonRule: "space"` (`src/core/sim/subsystems/packing.js`).

No packing log was found: every number below is from a published study, a vendor or a model, not from data we measured.

## What the sources say

| Source | What | Number | Kind |
|---|---|---|---|
| [Time study of an e-commerce process (ResearchGate)](https://www.researchgate.net/publication/352840703_The_Measurement_of_Standard_Time_for_Analysis_of_Output_Standards_in_the_E-Commerce_Process) ([second copy](https://rsisinternational.org/journals/ijrias/DigitalLibrary/volume-6-issue-5/117-122.pdf)) | stopwatch standard time at the packing station, the bottleneck | 46.7 s a box | measured, one site |
| [ShipHero](https://www.shiphero.com/blog/setting-up-efficient-packing-table-workstations-in-ecommerce) (the model's `packTimeSimple` source) | packing rate | 47 orders/h, about 77 s an order | vendor |
| [iCarry](https://www.icarry.in/pages/blog/packing-station-setup-guide.html) | pack time | 60 to 90 s single item, 90 to 150 s several items | vendor rule of thumb |
| [Logiwa labour template](https://www.logiwa.com/blog/warehouse-labor-planning) | element times | 30 s setup an order + 30 s wrap, print, label | planning default |
| [ERIM report (2005)](https://repub.eur.nl/pub/6555/ERS%202005%20029%20LIS.pdf) | packing rate by order size | 8, 3, 1, 0.5 orders a min at 1.6, 5, 10, 20 items: about 6 s a further item | model assumption |
| [Integrated picking and packing (Bath)](https://purehost.bath.ac.uk/ws/files/226118675/Integrated_order_picking_packing_Accepted.pdf) | packing time | 15.9 s an item | model parameter |

Hand-sized against bulky: no source separates them. A bulky item takes more room, so fewer go in a carton; its time a
piece is not known to differ.

## What the engine uses (`cartonRule: "space"`, opt-in, fixed at reset)

| | Pieces a carton | Base a carton | A further piece |
|---|---|---|---|
| web parcel | 3 x `unitsPerBox` | triangular 30 / **45** / 75 s | `packPieceSec`, **5 s** |
| store carton | 6 x `unitsPerBox` | triangular 40 / 58 / 82 s (the model's own) | `packPieceSec`, **5 s** |

- **45 s a parcel** is the one measured number (46.7 s a box), rounded. The vendor figures (60 to 90 s, 77 s) include a
  first item and are the same size.
- **5 s a further piece is a guess**: the sources span 2 to 16 s (6 s implied by the ERIM rates, 15.9 s in the Bath
  model, the model's own 4.5 s a pair). `packPieceSec` (0 to 30) sets it.
- With shoe boxes (`unitsPerBox` 1) a parcel of 3 takes 45 + 10 = 55 s against 65 s today, a store carton of 6
  58 + 25 = 83 s against 85 s: close to the model as it was.
- One draw a carton under either rule, so a station's random stream keeps its place. Without `cartonRule` nothing changes
  (golden runs byte-identical).

## Not known

- A real packing log (pieces, cartons, seconds) would settle both numbers; none is public that we found.
- Whether a small-shop packer also picks: the model keeps the two jobs apart.
