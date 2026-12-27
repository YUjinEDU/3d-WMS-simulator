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
