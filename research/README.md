# research/

Code for the congestion-aware dispatch planning study. Design: `docs/study1/experiment-design.md`.

## Pipeline check, 2026-12-15 (not a result)

`occupancy_dataset.py` and `train_occupancy.py` were written before the design review and predict
**aisle occupancy**, a target the review rejected (an occupied aisle can admit a same-direction picker,
an empty one can be blocked by a waiting forklift). The design now targets waiting seconds at an aisle
entry. These files are kept as a working example of the data path: simulator logs, set-structured
features at three information levels, GPU training, held-out evaluation.

Run on main `39801a2` (before the movement fixes), RANDOM slotting, 4/6/8 pickers, 240 four-hour runs
logged in about 10 minutes on 12 processes; 3.0 M training samples built in 27 s; a set network trains
in about 15 s on the RTX 3090.

Brier score on held-out seeds 61-80 (lower is better; base rate 0.215):

| Level | rule | analytic | set network | set network, 0-2 min | set network, 10-20 min |
|---|---|---|---|---|---|
| none (base rate) | 0.167 | | | | |
| L1 issued plans | 0.156 | 0.158 | 0.138 | 0.114 | 0.146 |
| L2 + scan events | 0.156 | 0.150 | 0.128 | 0.059 | 0.146 |
| L3 + true positions | 0.156 | 0.150 | 0.126 | 0.051 | 0.145 |

What this does and does not show:

- The data path works end to end and is fast enough to iterate.
- The rule and the analytic projection here are quick sketches, far weaker than the design requires
  (the rule does not use scan events at all, so its three rows are identical). The gap to the network
  says nothing about learning versus rules.
- Two patterns worth testing properly on the right target: scan events help mainly within about
  5 minutes, true positions add little beyond scan events, and beyond 10 minutes every level is close
  to the base rate. If that holds for waiting time, a one-shot plan has little to gain from knowing
  more about the far end of a 15-minute trip.
