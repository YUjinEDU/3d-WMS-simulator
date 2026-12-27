# The visitor's pace: lines an hour to seconds a pick

The form asks "How many order lines does one person pick in an hour?" ([what-to-ask.md](what-to-ask.md)); what real people do
is in [pick-rates.md](../data/pick-rates.md). This page says how the answer reaches the engine.

## 1. The rule `pickSec` (2026-12-27)

`settings.pickSec` (`src/core/session/scenario.js`, 1 to 120 s, fixed for the run): the mean seconds of one pick at waist
height, search + touch + scan. Absent, the engine draws as before (15.1 s with the defaults) and the 11 goldens are
byte-identical: the scale is 1, and `x * 1` is `x`.

- **What it scales: search, touch and scan.** Each is still drawn from its triangular, with the same uniforms from the
  same keyed stream (`pick.time` per picker and task), and multiplied by `pickSec` over the draws' own mean
  (`parameters.js` `pickMeanSec`, `pickScale`). The shape stays, and the low and high shelves stay slower in proportion.
  `test_rng_isolation.js` has the rule as a factor: no other draw moves, and the pick's own draw, divided back by the
  scale, is the same.
- **What it does not scale: interruptions** (9.5 % of visits, median 44 s). They are events (a question, a missing box),
  not the speed of the hands, and a faster picker is not asked fewer questions. **Nor the further units of a visit**
  (`unitSec`, 0.9 s a unit, measured on a real log). An owner's lines an hour holds both, and the arithmetic of section 2
  counts them as they are.
- The dispatch's estimate of a stop (`dispatch.js`, the trip's planned length) scales with it. The study's predictors
  (`planning/predictors.js`, M1 and M2) do not: they are pure and take a fixed list of parameters, and the study arms
  never set a pace.

## 2. Lines an hour to seconds a pick (`lab/lib/pace.js`, 2026-12-27)

The visitor knows his lines an hour (yesterday's lines over the hours of picking); nobody knows his seconds a pick. With
the room, the orders and the carrier given, one follows from the other by arithmetic from the count, with no engine run:

    seconds a line = perLine + pickSec x shelf          pickSec = (3600 / lines an hour - perLine) / shelf

`paceParts(day, counted, params)` gives the two numbers for one counted day; `pickSecFor`, `perHourFor` and `paceBounds`
turn them. Each term is the engine's own mean, where the engine spends it:

| Term | What the engine does | Where |
|---|---|---|
| walk | the trips of the count, walked at 1.2 m/s, the packing legs once a trip. An order larger than the carrier is cut in file order, as the engine cuts it, not along the walk as the count does: on long_orders with a tote that walks a fifth more | `routing.js` batchStops; `two-rooms.md`, "large orders" |
| setup | at the start of every trip, triangular(60, 110, 150) s scaled by the trip's units over 18 (0.4 to 1) | `dispatch.js` |
| unloading | at the end of every trip, 6.5 s an order on it, at least 6 s | `picking.js` |
| picks | one draw a visit (the first unit of a product for an order on the trip), the further units 0.9 s each; a line is a row of the file | `picking.js` furtherUnit, makeStop |
| shelf | the hand goes to 0.65 m on shelves 1 and 2 (the low touch) and 1.75 m above (the high touch); no pick in the block is at waist height, so `shelf` weighs each pick against the waist | `picking.js` makeStop, `blockLayout.js` level |
| interruptions, wrong scans | 9.5 % of picks, a clipped lognormal of median 44 s; 2.5 % of picks, 2.4 s | `parameters.js`, `InformationLayer.js` |

A line costs more than its pick: in a room of 6 aisles of 7.2 m with a tote of 4, on morning_peak, 34 s of a line's 50 s
are not at the shelf. That is why the asked pace has bounds.

**The bounds.** `pickSec` must lie between 3 s (nobody finds, takes and scans a box faster) and 120 s (the most the
engine's `pickSec` takes, `scenario.js`). `paceBounds` gives the lines an hour these allow in the visitor's room with his
carrier. Above the highest, the words say that so many lines cannot be picked here with this carrier: more must go on a
trip, or the walk must be shorter (on the page: what people carry, or shorter aisles, in the form), and they give the
highest the room allows. Below the lowest, they say it would leave more than two minutes a pick and give the lowest.
**Slow, not refused (2026-12-27).** Between 60 s (`PICK_SEC.slow`) and 120 s a pace is counted, and one sentence says the
seconds for each product taken from a shelf, that this is slow for shelf picking, and to count the hours of picking only:
60 lines an hour is an ordinary pace of a small shop picking by hand, and a visitor who gives a true number must not be
told it is impossible. (Until then 60 s was the bound: in a small room the usual 50 was refused.)
With a tote of 4 in 10 aisles of 12 m, 85 lines an hour is the most; the usual 50 to 100 do not all fit every room.

**Checked against the engine** (`lab/test/room_pace.js`, by hand, one process, about 40 s): 3 files (morning_peak,
long_orders, single_lines) x 3 rooms (6 aisles of 7.2 m with one shelf; 10 of 12 m with three; 4 of 4.8 m, 2.4 m wide,
with five) x a tote of 4 and a cart of 24, each asking 50, 75 or 100 lines an hour in turn; a pace the room does not
allow must be refused, and the nearest it allows is asked instead (3 runs). One picker, the job as `people` builds it with
every wave released at once, the picker's own speed set to 1. Measured 2026-12-27: all 18 come back within 3 % (−2.9 to
+1.8 %). Before the count closed a trip at 8 orders, the 3 single_lines runs on the cart did not: it closed at 24 units only
(17 trips against 50). With product-layout-study's count (8 orders a trip, merged from selkie the same day) the trips are
the engine's (50) and the 3 come back at −1.1 to −1.4 %: all 18 within 3 %.

**What the arithmetic leaves out, and which way it errs.**
- The keep-right lanes of the cross aisles and the turns: about 3 s a trip the count does not walk. The engine comes back
  0.5 to 3 % slower than asked, more with a tote (more trips) than with a cart.
- People's waves: the engine never puts two waves in one tote, so a day of small waves makes more trips than the count
  (`two-rooms.md`, "waves": +0.1 to +15 % of the metres). With a tote it is a few trips (337 against 332 on morning_peak);
  slower, again.
- A crew's speed: each picker draws a factor normal(1, 0.1), clipped to 0.8 to 1.2; the check pins it to 1. A crew is
  about 1 % slower than its mean picker, since the slow ones take longer than the fast ones save.

**What a real picker's hour holds that ours does not.** The visitor's hour of picking holds short breaks, waiting for work
(no orders yet, waiting for a wave), waiting for each other, a word with a colleague, a box put back. The engine's picker
has none of these in the pace: the arithmetic gives the seconds a pick at which a picker who never waits makes the
visitor's lines an hour. The engine then adds its own waiting (for orders, for an aisle, at the table) on top. So the
pick it is given is slower than his people's really is, by the share of his hour that was not picking, and the crew comes
out larger: the error is on the side of too many people, not too few. Breaks are left out on both sides: the form asks for
the hours of picking, and the engine's breaks (`breakRule`) are not in the hour it is checked on.

## 3. The option `pace=` (2026-12-27)

`pace=` in a room (`people --room`, `why --room`, `rooms --now`, the MCP tools; `pace` in the object form): the order lines
one person picks in an hour of picking, a number from 1 to 1000. `question.js` (`paceIn`) turns it into `settings.pickSec`
by section 2 on the day's count, in the room and with the carrier given, and the job carries it; without it the job has no
`pickSec` and the engine draws as before. Either way `ctx.room.pace` says what was used: the lines an hour given and the
seconds a pick they give, or the engine's own lines an hour in that room, and the most and least the room allows.

- **Said back.** Given: the lines an hour, the seconds a pick they leave at the shelf in this room with this carrier, and
  that waiting in the visitor's hour makes the crew err on the side of one too many. Not given: about how many lines an hour
  the engine's own pace makes here, that it is a guess, and which way the crew moves (more lines an hour, fewer people), with
  the usual 50 to 100 from shelves. English and Korean; the page's form without the option to type. On the page the
  sentence is open when it is a guess, as what people carry is.
- **Refused in words** when the room does not allow it (`paceHigh`, `paceLow`, section 2's bounds): by people, why and rooms,
  and on the page in both languages (`src/ask/engine` says a refusal found while the day is read in the form's words).
- **Two days.** A file answered for a normal and a busiest day is the same people: the seconds a pick found on the first day
  answered (the normal one) are kept for the second, and the sentence says how many lines an hour they make there when it
  differs by one or more. The bounds are checked on the first day only.
- **rooms.** The walk does not move with the pace. What does is the time an aisle is in use, in the sentence about one person
  in an aisle (`--pass no`): at the visitor's seconds a visit instead of the engine's 15.1 s, the same people after the change.
  The pace is counted as people count it (2026-12-27): on people's first day answered (the normal day of a file of five days
  or more, else the busiest that fits: `orderDay.js plan`, which people, why, rooms and the page's form share), in the room now
  with the products placed as people place them ("I don't know" best sellers beside packing where the file has other days,
  the shop's list). So rooms, people, why and the form take and refuse the same paces; before, rooms counted it on its own
  first day with products in no order. `pace=` in `--then` is refused: it is the people's,
  not the room's.
- **A changed room** (2026-12-27) is the same people and goods, so it keeps their seconds a pick. `people --room … --then …`
  (only what changes, as rooms `--then`) answers the changed room with the seconds a pick found in the room now on the same
  day, and says the lines an hour that follow there next to the number typed: "One person picks 60 order lines in an hour of
  picking in the room now, as you said: that is 28.9 s a pick at the shelf. The same people pick as fast in this room, where
  its walk makes that about 57 lines an hour." The page sends the room now as `roomNow` (an object) in its changed room,
  which does the same (`docs/design/two-rooms.md`, "A changed room in people"). Before this, people fitted the pick again in the changed room, so a longer walk was partly
  taken back by a faster pick: on `webshop.csv` (6 aisles of 7.2 m, pace 60) 25.55 s with the table at the left end against
  28.9 s now; with products in no order one more aisle gave 21.69 s against 23.33 s. `test_people_room.js` checks both.
- **The page's room object** gets `pace` from the form's question (section 4).

## 4. The question in the form (`src/ask/room.js`, 2026-12-27)

Step 2 of "Your warehouse" (now *People and packing*) asks after what people carry: "How many order lines does
one person pick in an hour?", one number field, and under it "Yesterday's lines divided by the picking hours. Usual: 50 to
100 from shelves." Empty is not said. The field takes 1 to 1000 with one decimal (a comma or a point); anything else is
said under it and counts as not said.

- **The placeholder** is what is counted when nothing is said: `paceHere` (section 2) on the room now, placed as people
  place it ("I don't know" is best sellers beside packing on a file of several days, in the drawing as in people), on the day
  people count a pace on (`orderDay.js plan`, read once with the file), with the trips of what people carry ("about 119 here" for the example room with a basket, about 223 with a cart).
  It follows the room and the carrier, and `test_ask_room.js` holds it and the bounds to people's own within one line an
  hour, and checks on the example, `webshop.csv` and the candle shop (five days, people's normal day is not the rooms tool's
  first) that the form, people and the rooms line take the most and the least and refuse one more and one less alike. Without a file there is no count and no placeholder.
- **Asked back, never refused.** Under 15 lines an hour; above 150 with a basket or a crate, above 300 with a cart (more
  than 12 pieces a round, as the drawing draws a cart); `docs/data/pick-rates.md`. Over 60 s a pick it says the seconds and
  that this is slow for shelf picking, and counts it. Beyond the room's own bounds (under 3 s or over 120 s left at the
  shelf) the line says the most or the least the room gives and that the people cannot be counted
  with it as it is; the people button stays and people refuse it in words. The number is kept either way.
- **Where it goes.** `pace` (lines an hour, or null) in the room of `onRoom` and `payload()`, the same in the changed room
  (the same people), which carries the room now as `roomNow` (section 3, a changed room); `-p72` at the end of `?room=` (not in `?then=`); the rooms tool's line counts it in the room now
  (section 3, rooms). `src/ask/roomstep.js` passes it to people only when said, and keeps it from the address.
- **The drawing does not change with it**, nor the fit or the round.

- **What a line is** is said beside the field with the file's own numbers ("Your file has 1574 lines in 208 orders: a line
  is one row of it, whatever its quantity"): a visitor counts picks, orders or pieces, and a product in several sizes is
  several rows.

Weak point: in a small room with short walks the usual 50 lines an hour leaves over 60 s a pick (the example room with a
basket gives 41 to 153, slow under about 66): counted and said to be slow. The time a real picker's hour holds that ours
does not (section 2) goes into the pick, so such a crew errs on the side of one too many.
