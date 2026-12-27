# Why does the day end 55 minutes after the last order?

Status 2026-12-27. The example day (`src/ask/examples/footwear-2023-01-12.csv`), as the people answer runs it: stock
`enough`, a row is one visit, 4 packers. Engine minute 0 is 07:37. Rule: `breakRule` (`src/core/session/scenario.js`,
`subsystems/picking.js`); test: `scripts/test_break_rule.js`.

## The account, minute by minute

The file has no orders from minute 105 to 233. At minute 233 (11:30), 49 orders with 176 pairs arrive together, in 8
waves. One of them is order 91020: 62 rows of one pair, its own wave, three trips (27 + 27 + 8). With 8 pickers, seed 1:

| Minute | What happens |
|---|---|
| 105 to 233 | all 8 pickers without work (`off_shift`); their second break became due between 184 and 213, but a break starts only when a trip ends |
| 233 | waves 1 to 5 released, 8 trips out at once (8 pickers, 8 trolleys) |
| 238.8 | the first picker is back: the 62-pair wave released, three trips pending; that picker goes on its overdue break |
| 239 to 252 | each picker comes back from its trip and goes on break; from 252 all 8 rest while the three trips wait |
| 253.8 to 257.5 | the first back from break take the three trips; trip 1 is cancelled after its second stop (`batchCancelProb`) and redone from 260.6 |
| 275.4 | last pick; 284.2 last order packed (+51 min) |

With 3 or 4 pickers it is plainer: from minute 243 to 256 **every** picker is on break while a trip waits (11 minutes in
`test_break_rule.js`).

## The suspects, tested one at a time

Minutes from the last arrival to the last order packed, seeds 1 to 3:

| Change | 3 pickers | 4 pickers | 8 pickers | Verdict |
|---|---|---|---|---|
| none | 55.3 | 56.1 | 50.1 | |
| no breaks at all | 47.5 | 42.6 | 37.5 | breaks cost 8 to 14 min |
| **`breakRule: due`** (a due break starts in the lull) | 50.3 | 43.7 | 35.7 | most of it back, same number of breaks |
| trolley pool of 99 instead of 8 | 55.3 | 56.1 | 50.1 | not a cause: never more trips than trolleys |
| no batch cancels | 55.8 | 57.9 | 48.4 | noise; costs this one day's order on seed 1 |
| trips of at most 18 / 12 units | 76.4 / 101 | 46.4 / 57.4 | 38.6 / 38.1 | smaller trips are worse: more setups and walks |

Not causes on this day, read from the account: a wave is released only when no trip is pending, but no picker ever stood
idle with work waiting; every order of the last minute arrives at once, so "released once its last order arrived" changes
nothing; no earlier trip was still running at minute 233; setup at the I/O point is 1 to 2.5 min a trip.

What is left with the rule and 8 pickers (35 min; mean of the 49 orders and the last ones): **the orders themselves**.
49 orders make about 12 trips, so 8 pickers need two rounds: the second round's orders wait 12 to 15 min for a picker.
A trip of 27 places takes 15 to 18 min of walking and handling; others in the aisles hold it up 4 to 7 min. Order 91020's
last trip then goes to one bench: three cartons, about 8 min.

## Is it real?

- **Breaks: ours, a fault in the default.** The Korean Labour Standards Act (art. 54) wants 30 min of rest per 4 h, 1 h
  per 8 h, *during* working hours and free to use; standby under the employer's direction is working time (art. 50(3)),
  so the idle hours cannot simply count as the break. But nothing makes a picker wait for the rush to take it: a
  supervisor gives it in the lull. In the real pick log (`docs/data/model-check.md`) breaks are not at fixed times; gaps
  of 10 to 90 min fall all through the day. A whole crew resting while 49 orders wait is not what a small warehouse does.
  The default stays (goldens); `breakRule: "due"` is the opt-in.
- **Two rounds of trips for 49 orders at once: fair.** It is the capacity of 8 trolleys of 27 places and 8 orders.
- **62 pairs: about 15 min of walking and handling per 27-place trip, then 8 min at a bench: fair.** That is about 108
  visits an hour during the trip (the real log: 28 to 44 lines per picker-hour over whole hours, idle time included); the
  bench adds 4.5 s a pair to about a minute a carton (`subsystems/packing.js`).
- **Waiting in the aisles: ours, known.** The model check found meeting others costs 2 to 3 times what it does in the
  real warehouse; the answer already says so when it matters.

## What it does to the answer

People answer, before and with `breakRule: "due"` in the people tool's rules (a one-line patch to the people tool;
every run exit 0):

| File | Before | With the rule |
|---|---|---|
| example day | 3 pickers, 12:25, last orders packed ~55 min after they arrive | 3 pickers, 12:20, ~50 min; 4 pickers 12:14 (was 12:26), 8 pickers 12:06 (was 12:21) |
| single_lines, morning_peak, long_orders, webshop, wholesale | | the same, within 1 min |
| zipf_day | 7 pickers, 14:12 | 6 pickers, 14:27: the seventh saves 15 min, just "little" under the 15 min cap |

So with the rule the page may say: the last orders arrive together at 11:30, and with 3 pickers they are packed about
50 min later; 8 pickers bring that to about 35 min, the time two rounds of trips and the packing of the 62-pair order
take. Without the rule its sentence "even 8 pickers finish no earlier" is true only because the 8 rest at the same
moment. With the rule it is not true any more (12:06 against 12:20): that sentence is in `crewWords.js`, not changed here.

## A roster (`breakRule: "roster"`, measured, not adopted)

Decision asked 2026-12-27: a rest is due every 2 h of the working day counted from the start (the first at 60 min plus
260 s a picker), taken in the next quiet moment; a rest taken late moves no later one, and one missed altogether is not
made up. With `due` the next rest is due 2 h after the last one began, so a late one moves every later one. `roster` is
opt-in in `scenario.js` and `subsystems/picking.js` (the goldens and the people answer keep `due`); measured on selkie
d33c3f99 at each answer's recommended crew, seeds 1 to 3, the answer's own trials rerun in process (rests owed: roster
times before the finish, a rest in progress counted):

| File | Crew, due → roster | Finish, due | Finish, roster | Rests taken of owed, due | roster |
|---|---|---|---|---|---|
| the example (and the week's 12 January, the same day) | 3 pickers, 2 packers → same | 286.9 (280.2–295.3) | 288.8 (280.2–297.0) | 18 of 18 | 18 of 18 |
| `webshop` (a climb) | 1 and 1 → same | 125.9 (110.8–150.3) | 125.9 (110.8–150.3) | 3 of 3 | 3 of 3 |
| the week, 10 January | 2 and 2 → same | 389.8 (387.7–392.0) | 389.7 (387.7–391.8) | 18 of 18 | 18 of 18 |
| `uci2_2010-08-06` | 7 and 6 → same | 588.2 (577.0–599.3) | 591.2 (578.0–602.5) | 102 of 105 (3 pickers one short) | 105 of 105 |

The crew does not move on these files; the finish moves by up to 3 min on the mean, within the spread; only the long
UCI day had rests short under `due`, and none under `roster`.

## Weak points

- `zipf_day` changes its crew on the edge of the "saves little" rule: one more seed could flip it back.
- With 3 pickers the rule helps on two seeds of three: on seed 2 the break falls due in the rush itself, which is fair.
- The break length and interval (15 min every 2 h) are the existing defaults, not re-examined here.
