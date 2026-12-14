"""Build aisle-occupancy prediction samples from the logs written by scripts/research/log_occupancy.js.

One sample = (a dispatch moment t0, a target aisle a, a horizon bin k). Label: is at least one OTHER picker
inside aisle a during bin k after t0. Inputs are a set of feature vectors, one per other picker, built
at a stated information level:

  L1  issued plans only: what the system handed out and when
  L2  + scan events: the other picker's last confirmed pick and its time
  L3  + true state now: position, aisle, phase

The per-picker features are permutation-invariant inputs for a set model, and also what the analytic
projection baseline consumes. Nothing here reads the future of a trip except to build the label.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np

BIN_SEC = 30.0
N_BINS = 40  # 20 minutes ahead
LEVELS = ("L1", "L2", "L3")

# Per other-picker features. Columns beyond a level's reach are zeroed by mask_level().
FEATS = [
    "active",              # the picker has an open trip                                     L1
    "visits_target",       # target aisle is in its issued plan                              L1
    "stops_in_target",     # planned stops inside the target aisle                           L1
    "target_rank_frac",    # position of the target aisle in its issued aisle sequence, 0..1 L1
    "plan_stops",          # stops in the trip (scaled)                                      L1
    "since_dispatch",      # seconds since its dispatch (scaled)                             L1
    "stops_before_issued", # planned stops before the target aisle (scaled)                  L1
    "stops_done",          # confirmed picks so far (scaled)                                 L2
    "since_last_scan",     # seconds since its last confirmed pick (scaled)                  L2
    "stops_to_target",     # stops still to do before the target aisle, from scans (scaled)  L2
    "target_done",         # scans show it has already finished the target aisle             L2
    "last_scan_in_target", # its last scan was in the target aisle                           L2
    "in_target_now",       # truly inside the target aisle now                               L3
    "dist_to_target",      # straight-line distance from its position to the aisle (scaled)  L3
    "phase_travel",        # phase one-hot                                                   L3
    "phase_transfer",
    "phase_setup",
    "phase_other",
]
LEVEL_OF = [1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3]
N_FEAT = len(FEATS)
MAX_OTHERS = 7


def mask_level(x: np.ndarray, level: str) -> np.ndarray:
    """Zero every feature above the given information level (x: [..., N_FEAT])."""
    keep = np.array([lv <= int(level[1]) for lv in LEVEL_OF], dtype=x.dtype)
    return x * keep


@dataclass
class Run:
    meta: dict
    dispatch: list
    picks: list
    trip_end: list
    occ_t: np.ndarray           # [T]
    occ: np.ndarray             # [T, A, P] bool: picker p inside aisle a at sample
    fork: np.ndarray            # [T, A] bool: forklift lock
    pos: np.ndarray             # [T, P, 2]
    phase: np.ndarray           # [T, P] small int
    aisles: list


PHASES = {"travel": 0, "transfer": 1, "setup": 2}


def load_run(path: Path) -> Run:
    meta, dispatch, picks, trip_end, occ_rows = None, [], [], [], []
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            o = json.loads(line)
            t = o["type"]
            if t == "meta":
                meta = o
            elif t == "dispatch":
                dispatch.append(o)
            elif t == "pick":
                picks.append(o)
            elif t == "tripEnd":
                trip_end.append(o)
            elif t == "occ":
                occ_rows.append(o)
    aisles = [a["id"] for a in meta["aisles"]]
    a_idx = {a: i for i, a in enumerate(aisles)}
    P = meta["pickers"]
    T = len(occ_rows)
    occ = np.zeros((T, len(aisles), P), dtype=bool)
    fork = np.zeros((T, len(aisles)), dtype=bool)
    pos = np.zeros((T, P, 2), dtype=np.float32)
    phase = np.full((T, P), 3, dtype=np.int8)
    occ_t = np.zeros(T, dtype=np.float64)
    for i, o in enumerate(occ_rows):
        occ_t[i] = o["t"]
        for a, ids in o["a"].items():
            if a in a_idx:
                for pid in ids:
                    occ[i, a_idx[a], int(pid[1:]) - 1] = True
        for a in o["f"]:
            if a in a_idx:
                fork[i, a_idx[a]] = True
        for pid, (x, z, _aisle, ph) in o["pos"].items():
            p = int(pid[1:]) - 1
            pos[i, p] = (x, z)
            phase[i, p] = PHASES.get(ph, 3)
    return Run(meta, dispatch, picks, trip_end, occ_t, occ, fork, pos, phase, aisles)


def build_samples(run: Run, warmup: float = 1200.0):
    """Returns X [N, MAX_OTHERS, N_FEAT], q [N, 3] (aisle index, bin, picker count), y [N], yf [N] (forklift lock),
    g [N] (dispatch group id within the run)."""
    aisles = run.aisles
    a_idx = {a: i for i, a in enumerate(aisles)}
    a_z = np.array([a["z"] for a in run.meta["aisles"]], dtype=np.float32)
    a_xm = np.array([(a["x0"] + a["x1"]) / 2 for a in run.meta["aisles"]], dtype=np.float32)
    P = run.meta["pickers"]
    sample = run.meta["sample"]
    horizon = BIN_SEC * N_BINS
    t_end = run.occ_t[-1]
    bin_len = int(round(BIN_SEC / sample))

    # Per picker: trips in time order, and scan times per trip.
    trips = {p: [] for p in range(P)}
    for d in run.dispatch:
        trips[int(d["picker"][1:]) - 1].append({"t0": d["t"], "trip": d["trip"], "aisles": d["aisles"],
                                                "stops": [s["aisle"] for s in d["stops"]], "scans": [], "end": None})
    by = {(p, tr["trip"]): tr for p in trips for tr in trips[p]}
    for k in run.picks:
        tr = by.get((int(k["picker"][1:]) - 1, k["trip"]))
        if tr is not None:
            tr["scans"].append((k["t"], k["aisle"]))
    for e in run.trip_end:
        tr = by.get((int(e["picker"][1:]) - 1, e["trip"]))
        if tr is not None:
            tr["end"] = e["t"]

    def open_trip(p, t):
        best = None
        for tr in trips[p]:
            if tr["t0"] <= t and (tr["end"] is None or tr["end"] > t):
                best = tr
        return best

    X, Q, Y, YF, G = [], [], [], [], []
    for gi, d in enumerate(run.dispatch):
        t0 = d["t"]
        if t0 < warmup or t0 + horizon > t_end:
            continue
        me = int(d["picker"][1:]) - 1
        i0 = int(np.searchsorted(run.occ_t, t0))
        others = [p for p in range(P) if p != me]
        for a in d["aisles"]:
            if a not in a_idx:
                continue
            ai = a_idx[a]
            feats = np.zeros((MAX_OTHERS, N_FEAT), dtype=np.float32)
            for j, p in enumerate(others[:MAX_OTHERS]):
                tr = open_trip(p, t0)
                f = feats[j]
                ph = int(run.phase[min(i0, len(run.occ_t) - 1), p])
                f[14 + ph] = 1.0
                x, z = run.pos[min(i0, len(run.occ_t) - 1), p]
                f[12] = float(run.occ[min(i0, len(run.occ_t) - 1), ai, p])
                f[13] = float(np.hypot(x - a_xm[ai], z - a_z[ai])) / 30.0
                if tr is None:
                    continue
                stops = tr["stops"]
                f[0] = 1.0
                f[1] = float(a in tr["aisles"])
                f[2] = stops.count(a) / 5.0
                f[3] = (tr["aisles"].index(a) / max(1, len(tr["aisles"]) - 1)) if a in tr["aisles"] else 1.0
                f[4] = len(stops) / 27.0
                f[5] = (t0 - tr["t0"]) / 600.0
                first = stops.index(a) if a in stops else len(stops)
                f[6] = first / 27.0
                scans = [s for s in tr["scans"] if s[0] <= t0]
                done = len(scans)
                f[7] = done / 27.0
                f[8] = ((t0 - scans[-1][0]) if scans else (t0 - tr["t0"])) / 120.0
                f[9] = max(0, first - done) / 27.0
                last_in_a = max((i for i, s in enumerate(stops) if s == a), default=-1)
                f[10] = float(last_in_a >= 0 and done > last_in_a)
                f[11] = float(bool(scans) and scans[-1][1] == a)
            # Labels for every bin of this (dispatch, aisle).
            others_occ = run.occ[i0:i0 + bin_len * N_BINS, ai][:, others].any(axis=1)
            fk = run.fork[i0:i0 + bin_len * N_BINS, ai]
            if len(others_occ) < bin_len * N_BINS:
                continue
            yb = others_occ.reshape(N_BINS, bin_len).any(axis=1)
            yf = fk.reshape(N_BINS, bin_len).any(axis=1)
            for k in range(N_BINS):
                X.append(feats)
                Q.append((ai, k, P))
                Y.append(yb[k])
                YF.append(yf[k])
                G.append(gi)
    if not X:
        return None
    return (np.stack(X), np.array(Q, dtype=np.int16), np.array(Y, dtype=np.float32),
            np.array(YF, dtype=np.float32), np.array(G, dtype=np.int32))


def build(dir_path: str, seeds, pickers=None):
    """Concatenate samples over runs whose seed is in `seeds`. Returns dict of arrays plus a run id per sample."""
    out = {"X": [], "q": [], "y": [], "yf": [], "run": []}
    files = sorted(Path(dir_path).glob("occ_*.jsonl"))
    rid = 0
    for f in files:
        parts = f.stem.split("_")  # occ, STRATEGY, 6P, s9173, 4h
        seed = int(parts[3][1:])
        p = int(parts[2][:-1])
        if seed not in seeds or (pickers and p not in pickers):
            continue
        res = build_samples(load_run(f))
        if res is None:
            continue
        X, q, y, yf, _g = res
        out["X"].append(X); out["q"].append(q); out["y"].append(y); out["yf"].append(yf)
        out["run"].append(np.full(len(y), rid, dtype=np.int32))
        rid += 1
    return {k: np.concatenate(v) for k, v in out.items()} if out["X"] else None
