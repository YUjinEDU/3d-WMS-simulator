# What the form must ask

Which facts about somebody's own warehouse change the answer "how many people"? A form field that does not move the
answer costs visitors and gives nothing back. Measured 2026-12-27, before the form was finished; exploratory, development
seeds from 11001.

**In short: what people carry, and how fast they pick, decide the crew. The shape of the room hardly does.** The form asks
those two beside the measurements of the room; the measurements stay because without them the walk is not the visitor's, and because he
wants to compare rooms.

## The number of people

The crew the search names (15 minutes rule, packers found too, 10 seeds). Room: 6 aisles of 7.2 m, 1.5 m clear, one
shelf, products scattered; a tote of 4 shoe boxes; 15 s a pick.

| One thing changed | `morning_peak` (260 orders) | `long_orders` (16 orders) |
|---|---|---|
| nothing | 5 pickers + 2 packers | 7 + 2 |
| 12 aisles instead of 6 | 5 + 2 | 7 + 2 |
| a pick takes half the time (7.5 s) | 4 + 2 | 7 + 3 |
| a cart of 24 boxes instead of a tote of 4 | **3 + 2** | 6 + 3 |
| both | **2 + 2** | 4 + 3 |

## The picking work

Every order there from the first minute, 4 pickers and 4 packers, 3 seeds: the minute of the last pick against the room above.

| One thing changed | `webshop` | `morning_peak` | `long_orders` | `single_lines` |
|---|---|---|---|---|
| nothing | 23.1 min | 270.3 min | 160.6 min | 106.6 min |
| tote of 8 boxes | -15 % | -19 % | -19 % | -14 % |
| cart of 24 boxes | -13 % | -38 % | -32 % | -14 % |
| 7.5 s a pick | -22 % | -19 % | -21 % | -18 % |
| 10 s a pick | -7 % | -12 % | -13 % | -11 % |
| 22 s a pick | +19 % | +21 % | +26 % | +19 % |
| 7.5 s a pick and the cart | -35 % | -58 % | -60 % | -46 % |
| walking 0.9 m/s instead of 1.2 | +15 % | +8 % | +9 % | +7 % |
| 12 aisles instead of 6 | +5 % | +8 % | +9 % | +10 % |
| aisles 12 m long instead of 7.2 | +3 % | +4 % | +5 % | +6 % |
| aisles 2.4 m wide instead of 1.5 | -1 % | +3 % | +4 % | +6 % |
| five shelves, products spread over them | -1 % | +1 % | +2 % | 0 % |
| 6 s lost whenever somebody else is in the aisle | +1 % | +2 % | +3 % | +4 % |

Differences of 2 or 3 % are within what 3 seeds can tell.

## What follows

1. **"What do people carry?"** is a question of the form (how many orders or pieces fit on one trip).
2. **"How many order lines does one person pick in an hour today?"** is one too. An owner knows it; nobody knows his seconds a
   pick. With the room, the orders and the carrier given, the seconds a pick follow by arithmetic from the count
   ([two-rooms.md](two-rooms.md)). When the number cannot come out (less than about 3 s left for a pick), the form says so:
   either more fits on one trip than he said, or the walk is shorter.
3. Not asked: walking speed, how long people wait for each other, the order of the shelves.
4. Without an answer to 1 and 2 the page still answers, and says that these two are guesses and how far the crew would move.

## What this did not measure

- A cart in a narrow aisle: here somebody with 24 boxes passes others as freely as somebody with a tote. Real carts block a
  1.5 m aisle, so the gain of a cart is an upper limit.
- Sorting: 24 boxes of several orders on one cart need a place for each order; the time to choose the right one is not in it.
- Larger days than these four files, and more than one block of shelves.
- The pickers' waiting places were held still for this (a packer more used to move them, a fault found the same day and being
  fixed). The seconds a pick were changed from outside, by dividing the engine's own draws. A rule for it, and a script that
  makes these tables again, come with the question about the pace.
