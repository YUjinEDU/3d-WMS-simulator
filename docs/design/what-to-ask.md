# What the form must ask

Which facts about somebody's own warehouse change the answer "how many people"? A form field that does not move the
answer costs visitors and gives nothing back. Measured 2026-12-27, before the form was finished; exploratory, development
seeds from 11001. Made again the same day by `scripts/room_inputs.js` with the engine's rule for the seconds a pick
([pace.md](pace.md)); the crews came out the same, the picking work moved (below).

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
| nothing | 22.4 min | 268.4 min | 159.8 min | 107.6 min |
| tote of 8 boxes | -11 % | -19 % | -20 % | -15 % |
| cart of 24 boxes | -12 % | -38 % | -31 % | -15 % |
| 7.5 s a pick | -3 % | -13 % | -14 % | -15 % |
| 10 s a pick | -5 % | -9 % | -10 % | -10 % |
| 22 s a pick | +26 % | +12 % | +17 % | +12 % |
| 7.5 s a pick and the cart | -25 % | -51 % | -53 % | -44 % |
| walking 0.9 m/s instead of 1.2 | +11 % | +9 % | +8 % | +6 % |
| 12 aisles instead of 6 | +8 % | +8 % | +10 % | +5 % |
| aisles 12 m long instead of 7.2 | +5 % | +4 % | +5 % | +2 % |
| aisles 2.4 m wide instead of 1.5 | 0 % | +2 % | +3 % | +4 % |
| five shelves, products spread over them | +1 % | 0 % | 0 % | 0 % |
| 6 s lost whenever somebody else is in the aisle | +1 % | +2 % | +3 % | -1 % |

Differences of 2 or 3 % are within what 3 seeds can tell. webshop is a short day (55 orders, 22 min of picking): its rows for
the pick do not follow the other days (7.5 s a pick saving less than 10 s), and are not read here.

**Corrected 2026-12-27.** The first measurement changed the seconds a pick from outside, by dividing every draw of the pick,
interruptions too, and held the pickers' waiting places still (a fault since fixed). With the engine's rule the
interruptions (9.5 % of picks, median 44 s) stay what they are, as a faster hand is not asked fewer questions, so the pick
moves the work less: 7.5 s a pick saves 13 to 15 % on the three larger days, not 18 to 21 %; 22 s costs 12 to 17 % there, not 19 to
26 % (webshop +26 %, from +19 %). The other rows moved by 0 to 5 points. The crews are the same, and so is what follows: what people
carry moves the work most, the pick next, the shape of the room little.

## What follows

1. **"What do people carry?"** is a question of the form (how many orders or pieces fit on one trip).
2. **"How many order lines does one person pick in an hour today?"** is one too. An owner knows it; nobody knows his seconds a
   pick. With the room, the orders and the carrier given, the seconds a pick follow by arithmetic from the count
   ([pace.md](pace.md) section 2, checked against the engine within 3 %). When the number cannot come out (less than 3 s
   left for a pick), the answer says so: either more fits on one trip than he said, or the walk is shorter.
3. Not asked: walking speed, how long people wait for each other, the order of the shelves.
4. Without an answer to 1 and 2 the page still answers, and says that these two are guesses and how far the crew would move.

## What this did not measure

- A cart in a narrow aisle: here somebody with 24 boxes passes others as freely as somebody with a tote. Real carts block a
  1.5 m aisle, so the gain of a cart is an upper limit.
- Sorting: 24 boxes of several orders on one cart need a place for each order; the time to choose the right one is not in it.
- Larger days than these four files, and more than one block of shelves.
- `scripts/room_inputs.js` makes both tables again (`--out=` a folder, `--shard=0/2` and `1/2` for two processes, `--table=`
  the folder prints them): the work about 2 min of CPU, the crews about 4 min.
