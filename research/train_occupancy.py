"""Pilot: can aisle occupancy be predicted at dispatch time, and how much does each information level help?

Compares, on held-out seeds, for every information level L1 / L2 / L3:
  base      the base rate of the training set (no information)
  rule      M1-style overlap rule: logistic regression on two hand-made aggregates of the plans
  analytic  M2-style projection: roll each other picker's plan forward at mean rates fitted on training data
  set-mlp   M3 candidate: a small permutation-invariant network over the other pickers (GPU)

Prediction quality only (Brier score, log loss, AUC by horizon). It says nothing yet about whether a
planner using the prediction saves time; that needs the dispatch policy hook in the simulator.

Usage: python research/train_occupancy.py --data C:/Users/sdlab/wms-research/occupancy-pilot --train 1-50 --val 51-60 --test 61-80
"""
from __future__ import annotations

import argparse
import json
import time

import numpy as np
import torch
import torch.nn as nn

from occupancy_dataset import BIN_SEC, LEVELS, N_BINS, N_FEAT, build, mask_level


def seeds(s):
    out = set()
    for part in s.split(","):
        if "-" in part:
            a, b = part.split("-")
            out.update(range(int(a), int(b) + 1))
        else:
            out.add(int(part))
    return out


def brier(p, y):
    return float(np.mean((p - y) ** 2))


def logloss(p, y):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))


def auc(p, y):
    order = np.argsort(p, kind="mergesort")
    ranks = np.empty(len(p), dtype=np.float64)
    ranks[order] = np.arange(1, len(p) + 1)
    pos = y > 0.5
    n1, n0 = pos.sum(), (~pos).sum()
    if n1 == 0 or n0 == 0:
        return float("nan")
    return float((ranks[pos].sum() - n1 * (n1 + 1) / 2) / (n1 * n0))


def by_horizon(p, y, k):
    edges = [(0, 4), (4, 10), (10, 20), (20, 40)]  # 0-2, 2-5, 5-10, 10-20 minutes
    return {f"{int(a * BIN_SEC / 60)}-{int(b * BIN_SEC / 60)}min": round(brier(p[(k >= a) & (k < b)], y[(k >= a) & (k < b)]), 4)
            for a, b in edges}


# ---------------------------------------------------------------- M1: overlap rule
def rule_features(X, q):
    visits = X[..., 1] * X[..., 0]
    n_visit = visits.sum(1)
    # "how soon": planned stops before the target, compared with the horizon bin (issued-plan estimate only)
    soon = (visits * np.exp(-np.abs(X[..., 6] * 27.0 * 20.0 - (q[:, 1:2] + 0.5) * BIN_SEC + X[..., 5] * 600.0) / 240.0)).sum(1)
    return np.stack([n_visit, soon, np.ones_like(soon)], 1).astype(np.float32)


def fit_logistic(F, y, steps=400, lr=0.5, device="cpu"):
    Ft = torch.tensor(F, device=device); yt = torch.tensor(y, device=device)
    w = torch.zeros(F.shape[1], device=device, requires_grad=True)
    opt = torch.optim.Adam([w], lr=lr)
    for _ in range(steps):
        opt.zero_grad()
        loss = nn.functional.binary_cross_entropy_with_logits(Ft @ w, yt)
        loss.backward(); opt.step()
    return w.detach()


# ---------------------------------------------------------------- M2: analytic projection
def analytic(X, q, level, sec_per_stop, sec_setup):
    """Each other picker that will visit the target is in it from arrive to leave; P(occupied in bin) is the
    union over pickers of a soft overlap between [arrive, leave] and the bin, with a spread that grows with
    the number of stops still to do (pick times are noisy)."""
    t_mid = (q[:, 1:2] + 0.5) * BIN_SEC
    active = X[..., 0]
    visits = X[..., 1] * active
    stops_in = X[..., 2] * 5.0
    if level == "L1":
        elapsed = X[..., 5] * 600.0
        to_go = np.maximum(0.0, X[..., 6] * 27.0 * sec_per_stop + sec_setup - elapsed)
        n_left = X[..., 6] * 27.0
        done = np.zeros_like(visits)
    else:
        to_go = X[..., 9] * 27.0 * sec_per_stop
        n_left = X[..., 9] * 27.0
        done = X[..., 10]
        if level == "L3":
            to_go = np.where(X[..., 12] > 0.5, 0.0, to_go)
    arrive = to_go
    leave = to_go + np.maximum(1.0, stops_in) * sec_per_stop
    spread = 20.0 + 12.0 * np.sqrt(np.maximum(0.0, n_left))
    inside = 1.0 / (1.0 + np.exp(-(t_mid - arrive) / spread)) * 1.0 / (1.0 + np.exp((t_mid - leave) / spread))
    p_each = np.clip(visits * (1.0 - done) * inside, 0.0, 1.0)
    return 1.0 - np.prod(1.0 - p_each, axis=1)


# ---------------------------------------------------------------- M3: set model
class SetMLP(nn.Module):
    def __init__(self, n_aisles, hidden=128):
        super().__init__()
        self.aisle = nn.Embedding(n_aisles, 16)
        self.bin = nn.Embedding(N_BINS, 16)
        self.phi = nn.Sequential(nn.Linear(N_FEAT + 32, hidden), nn.ReLU(), nn.Linear(hidden, hidden), nn.ReLU())
        self.rho = nn.Sequential(nn.Linear(2 * hidden + 33, hidden), nn.ReLU(), nn.Linear(hidden, hidden), nn.ReLU(), nn.Linear(hidden, 1))

    def forward(self, x, q):
        ctx = torch.cat([self.aisle(q[:, 0]), self.bin(q[:, 1])], -1)
        h = self.phi(torch.cat([x, ctx[:, None, :].expand(-1, x.shape[1], -1)], -1))
        pooled = torch.cat([h.sum(1), h.max(1).values], -1)
        return self.rho(torch.cat([pooled, ctx, q[:, 2:3].float() / 8.0], -1)).squeeze(-1)


def train_set_mlp(tr, va, n_aisles, device, epochs=12, batch=8192, lr=2e-3, seed=0):
    torch.manual_seed(seed)
    model = SetMLP(n_aisles).to(device)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    Xt = torch.tensor(tr["X"], device=device); qt = torch.tensor(tr["q"].astype(np.int64), device=device); yt = torch.tensor(tr["y"], device=device)
    Xv = torch.tensor(va["X"], device=device); qv = torch.tensor(va["q"].astype(np.int64), device=device)
    best, best_state = 1e9, None
    n = len(yt)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=lr, total_steps=epochs * ((n + batch - 1) // batch))
    for ep in range(epochs):
        model.train()
        perm = torch.randperm(n, device=device)
        for i in range(0, n, batch):
            idx = perm[i:i + batch]
            opt.zero_grad(set_to_none=True)
            with torch.autocast(device_type=device, dtype=torch.bfloat16, enabled=device == "cuda"):
                loss = nn.functional.binary_cross_entropy_with_logits(model(Xt[idx], qt[idx]).float(), yt[idx])
            loss.backward(); opt.step(); sched.step()
        pv = predict(model, Xv, qv)
        b = brier(pv, va["y"])
        if b < best:
            best, best_state = b, {k: v.detach().clone() for k, v in model.state_dict().items()}
    model.load_state_dict(best_state)
    return model, best


@torch.no_grad()
def predict(model, X, q, batch=65536):
    model.eval()
    out = []
    for i in range(0, len(X), batch):
        out.append(torch.sigmoid(model(X[i:i + batch], q[i:i + batch]).float()).cpu().numpy())
    return np.concatenate(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--train", default="1-50"); ap.add_argument("--val", default="51-60"); ap.add_argument("--test", default="61-80")
    ap.add_argument("--epochs", type=int, default=12)
    ap.add_argument("--out", default=None)
    a = ap.parse_args()
    device = "cuda" if torch.cuda.is_available() else "cpu"
    t0 = time.time()
    tr = build(a.data, seeds(a.train)); va = build(a.data, seeds(a.val)); te = build(a.data, seeds(a.test))
    n_aisles = int(max(tr["q"][:, 0].max(), te["q"][:, 0].max())) + 1
    print(f"samples train {len(tr['y']):,} val {len(va['y']):,} test {len(te['y']):,}; base rate {tr['y'].mean():.4f}; "
          f"built in {time.time() - t0:.0f} s; device {device}", flush=True)
    k = te["q"][:, 1]
    results = {"n_test": int(len(te["y"])), "base_rate_train": float(tr["y"].mean()), "rows": []}

    def record(level, method, p, extra=None):
        row = {"level": level, "method": method, "brier": round(brier(p, te["y"]), 5), "logloss": round(logloss(p, te["y"]), 5),
               "auc": round(auc(p, te["y"]), 4), "brier_by_horizon": by_horizon(p, te["y"], k)}
        if extra:
            row.update(extra)
        results["rows"].append(row)
        print(json.dumps(row), flush=True)

    record("-", "base", np.full(len(te["y"]), tr["y"].mean(), dtype=np.float32))

    # Mean seconds per stop and setup, fitted on training data only (needed by the analytic projection).
    # Grid-search the two rates on the validation set for each level: the same tuning effort as the rule gets.
    for level in LEVELS:
        Xtr, Xva, Xte = (mask_level(d["X"], level) for d in (tr, va, te))

        w = fit_logistic(rule_features(Xtr, tr["q"]), tr["y"], device=device)
        p = torch.sigmoid(torch.tensor(rule_features(Xte, te["q"]), device=device) @ w).cpu().numpy()
        record(level, "rule", p)

        best = (1e9, None)
        for sps in (20, 25, 30, 35, 40, 50, 60):
            for setup in (0, 40, 80, 120):
                b = brier(analytic(Xva, va["q"], level, sps, setup), va["y"])
                if b < best[0]:
                    best = (b, (sps, setup))
        sps, setup = best[1]
        raw = analytic(Xte, te["q"], level, sps, setup)
        # Calibrate the projection with a 2-parameter logistic fitted on validation (so it is not penalised for scale).
        logit = lambda v: np.log(np.clip(v, 1e-4, 1 - 1e-4) / (1 - np.clip(v, 1e-4, 1 - 1e-4)))
        Fv = np.stack([logit(analytic(Xva, va["q"], level, sps, setup)), np.ones(len(va["y"]))], 1).astype(np.float32)
        wc = fit_logistic(Fv, va["y"], device=device)
        Ft = np.stack([logit(raw), np.ones(len(raw))], 1).astype(np.float32)
        p = torch.sigmoid(torch.tensor(Ft, device=device) @ wc).cpu().numpy()
        record(level, "analytic", p, {"sec_per_stop": sps, "sec_setup": setup})

        t1 = time.time()
        model, vb = train_set_mlp({**tr, "X": Xtr}, {**va, "X": Xva}, n_aisles, device, epochs=a.epochs)
        p = predict(model, torch.tensor(Xte, device=device), torch.tensor(te["q"].astype(np.int64), device=device))
        record(level, "set-mlp", p, {"val_brier": round(vb, 5), "train_sec": round(time.time() - t1, 1)})

    if a.out:
        with open(a.out, "w", encoding="utf-8") as fh:
            json.dump(results, fh, indent=1)


if __name__ == "__main__":
    main()
