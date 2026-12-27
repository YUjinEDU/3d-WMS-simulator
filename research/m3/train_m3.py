"""Train M3, the learned waiting-time predictor of study 1 (docs/study1/m3.md).

Reads the feature and label stores written by scripts/research/m3_data.js (FIT role only), joins them on `key`
(the only place they are joined), trains a DeepSets network on the GPU and writes a JSON model that
src/core/sim/planning/m3.js evaluates in float64 JavaScript.

Split: the fit blocks are split by block, never by row. HOLDOUT_BLOCKS (fixed in advance) are used only for early
stopping and the reported prediction diagnostics; selection between configurations is by policy performance on the
tune role (scripts/research/tune_m3.js), never by prediction error.

    python research/m3/train_m3.py --data research/study1/out/m3data --out <model.json> --config '{"hidden":64,...}'
    python research/m3/train_m3.py --data research/study1/out/m3data --check    # verify the store only
"""
import argparse
import hashlib
import json
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("CUBLAS_WORKSPACE_CONFIG", ":4096:8")
import numpy as np  # noqa: E402
import torch  # noqa: E402
import torch.nn as nn  # noqa: E402

FEATURE_VERSION = 1
Y_SCALE = 60.0  # the network predicts minutes; the model file multiplies back
HOLDOUT_BLOCKS = ("train-b05", "train-b17")  # 2 of the 12 fit blocks, fixed before any training
# yClip: labels are capped at yClip seconds for training and early stopping (82% of entries wait 0 s, while the few
# entries over 10 min, mostly waits no plan explains, would dominate a squared loss). A tuned knob, like waitScale.
DEFAULTS = {"hidden": 64, "rhoDepth": 2, "lr": 1e-3, "weightDecay": 1e-4, "yClip": 600.0, "waitScale": 1.0, "seed": 0,
            "batch": 256, "maxEpochs": 300, "patience": 25}


def load(data_dir: Path):
    index = json.loads((data_dir / "index.json").read_text())
    if index.get("featureVersion") != FEATURE_VERSION:
        raise SystemExit(f"data feature version {index.get('featureVersion')} != {FEATURE_VERSION}")
    # The index names the runs of the store and carries the hash of their files (m3_data.js). Exactly those files are
    # read, in that order, and the hash is computed again: a stale, extra or edited file stops the training.
    fitted = index["fittedOn"]
    if fitted.get("role") != "fit":
        raise SystemExit(f"store was written for role {fitted.get('role')}, not fit")
    names = [f"{r['policy']}__s{r['seed']}.jsonl" for r in index["runs"]]
    foreign = [r for r in index["runs"] if r["seed"] not in fitted["seeds"] or r["block"] not in fitted["blocks"]]
    if foreign or len(set(names)) != len(names):
        raise SystemExit(f"index lists runs outside the fit role or twice: {foreign[:3]}")
    for d in ("features", "labels"):
        have = {f.name for f in (data_dir / d).glob("*.jsonl")}
        if have != set(names):
            raise SystemExit(f"{d}: files differ from the index (extra {sorted(have - set(names))[:3]}, missing {sorted(set(names) - have)[:3]})")
    feats, labels = [], {}
    h = hashlib.sha256()
    for name, run in zip(names, index["runs"]):
        fb, lb = (data_dir / "features" / name).read_bytes(), (data_dir / "labels" / name).read_bytes()
        h.update(fb)
        h.update(lb)
        rows = [json.loads(line) for line in fb.decode("utf-8").splitlines() if line.strip()]
        if any(r["seed"] != run["seed"] or r["block"] != run["block"] for r in rows):
            raise SystemExit(f"{name}: rows of another unit")
        feats += rows
        for line in lb.decode("utf-8").splitlines():
            if line.strip():
                r = json.loads(line)
                labels[r["key"]] = r["y"]
    if h.hexdigest()[:20] != index["storeHash"]:
        raise SystemExit(f"store hash {h.hexdigest()[:20]} != {index['storeHash']} in the index")
    rows = [(r, labels[r["key"]]) for r in feats if r["key"] in labels]
    if len(rows) != len(feats):
        raise SystemExit(f"{len(feats) - len(rows)} feature rows have no label")
    return index, rows


def tensors(rows, aisles, q_mu, q_sd, s_mu, s_sd, max_set, device, y_clip=float("inf")):
    a_ix = {a: i for i, a in enumerate(aisles)}
    n, Q, P = len(rows), len(q_mu), len(s_mu)
    q = np.zeros((n, Q + len(aisles)), dtype=np.float32)
    s = np.zeros((n, max_set, P), dtype=np.float32)
    m = np.zeros((n, max_set), dtype=np.float32)
    y = np.zeros((n,), dtype=np.float32)
    for i, (r, lab) in enumerate(rows):
        q[i, :Q] = (np.asarray(r["q"]) - q_mu) / q_sd
        j = a_ix.get(r["aisleId"])
        if j is not None:
            q[i, Q + j] = 1.0
        for k, e in enumerate(r["set"][:max_set]):
            s[i, k] = (np.asarray(e) - s_mu) / s_sd
            m[i, k] = 1.0
        y[i] = min(lab, y_clip) / Y_SCALE
    t = lambda a: torch.from_numpy(a).to(device)  # noqa: E731
    return t(q), t(s), t(m), t(y)


class DeepSets(nn.Module):
    def __init__(self, q_dim, p_dim, hidden, rho_depth):
        super().__init__()
        self.phi = nn.Sequential(nn.Linear(p_dim, hidden), nn.ReLU(), nn.Linear(hidden, hidden))
        layers, d = [], q_dim + hidden
        for _ in range(rho_depth):
            layers += [nn.Linear(d, hidden), nn.ReLU()]
            d = hidden
        layers.append(nn.Linear(d, 1))
        self.rho = nn.Sequential(*layers)

    def forward(self, q, s, m):
        e = self.phi(s) * m.unsqueeze(-1)
        return nn.functional.softplus(self.rho(torch.cat([q, e.sum(1)], dim=1)).squeeze(1))


def export_layers(seq):
    out = []
    for mod in seq:
        if isinstance(mod, nn.Linear):
            out.append({"W": mod.weight.detach().double().cpu().tolist(), "b": mod.bias.detach().double().cpu().tolist()})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--out")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--config", default="{}")
    args = ap.parse_args()
    if args.check:
        index, rows = load(Path(args.data))
        print(json.dumps({"rows": len(rows), "storeHash": index["storeHash"]}))
        return
    if not args.out:
        ap.error("--out is required")
    cfg = {**DEFAULTS, **json.loads(args.config)}
    t0 = time.time()
    torch.manual_seed(int(cfg["seed"]))
    np.random.seed(int(cfg["seed"]))
    torch.use_deterministic_algorithms(True)
    torch.backends.cudnn.benchmark = False
    device = "cuda" if torch.cuda.is_available() else "cpu"

    data_dir = Path(args.data)
    index, rows = load(data_dir)
    train = [x for x in rows if x[0]["block"] not in HOLDOUT_BLOCKS]
    hold = [x for x in rows if x[0]["block"] in HOLDOUT_BLOCKS]
    if not hold or not train:
        raise SystemExit("empty split")
    aisles = sorted({r["aisleId"] for r, _ in train})
    qa = np.asarray([r["q"] for r, _ in train], dtype=np.float64)
    sa = np.asarray([e for r, _ in train for e in r["set"]], dtype=np.float64)
    q_mu, q_sd = qa.mean(0), np.maximum(qa.std(0), 1e-6)
    s_mu, s_sd = sa.mean(0), np.maximum(sa.std(0), 1e-6)
    max_set = int(index["maxSet"])
    clip = float(cfg["yClip"])
    Tr = tensors(train, aisles, q_mu, q_sd, s_mu, s_sd, max_set, device, clip)
    Ho = tensors(hold, aisles, q_mu, q_sd, s_mu, s_sd, max_set, device, clip)
    TrRaw = tensors(train, aisles, q_mu, q_sd, s_mu, s_sd, max_set, device)
    HoRaw = tensors(hold, aisles, q_mu, q_sd, s_mu, s_sd, max_set, device)

    net = DeepSets(Tr[0].shape[1], Tr[1].shape[2], int(cfg["hidden"]), int(cfg["rhoDepth"])).to(device)
    opt = torch.optim.AdamW(net.parameters(), lr=float(cfg["lr"]), weight_decay=float(cfg["weightDecay"]))
    gen = torch.Generator(device="cpu").manual_seed(int(cfg["seed"]))
    n = Tr[0].shape[0]
    best, best_state, best_epoch, bad = float("inf"), None, -1, 0
    for epoch in range(int(cfg["maxEpochs"])):
        net.train()
        perm = torch.randperm(n, generator=gen).to(device)
        for i in range(0, n, int(cfg["batch"])):
            ix = perm[i:i + int(cfg["batch"])]
            loss = nn.functional.mse_loss(net(Tr[0][ix], Tr[1][ix], Tr[2][ix]), Tr[3][ix])
            opt.zero_grad()
            loss.backward()
            opt.step()
        net.eval()
        with torch.no_grad():
            h = nn.functional.mse_loss(net(*Ho[:3]), Ho[3]).item()
        if h < best - 1e-7:
            best, best_epoch, bad = h, epoch, 0
            best_state = {k: v.detach().clone() for k, v in net.state_dict().items()}
        else:
            bad += 1
            if bad >= int(cfg["patience"]):
                break
    net.load_state_dict(best_state)
    net.eval()

    def diag(T):
        with torch.no_grad():
            p = net(*T[:3]).double().cpu().numpy() * Y_SCALE
        y = T[3].double().cpu().numpy() * Y_SCALE
        base = np.mean((y - y.mean()) ** 2)
        mse = float(np.mean((p - y) ** 2))
        return {"rows": int(len(y)), "meanY": float(y.mean()), "meanPred": float(p.mean()), "mse": mse,
                "mae": float(np.mean(np.abs(p - y))), "r2": float(1 - mse / base) if base > 0 else None}

    # Parity rows: torch's prediction (float32, seconds, waitScale 1) for 8 holdout rows; scripts/test_m3.js checks that
    # the float64 JavaScript inference reproduces them.
    pick = [hold[i] for i in np.linspace(0, len(hold) - 1, 8).astype(int)]
    Pk = tensors(pick, aisles, q_mu, q_sd, s_mu, s_sd, max_set, device)
    with torch.no_grad():
        pk = (net(*Pk[:3]).double().cpu().numpy() * Y_SCALE).tolist()
    parity = [{"q": r["q"], "aisleId": r["aisleId"], "set": r["set"], "pred": p} for (r, _), p in zip(pick, pk)]
    trainer_sha = hashlib.sha256(Path(__file__).read_bytes().replace(b"\r\n", b"\n")).hexdigest()[:16]
    model = {
        "kind": "study1.m3", "featureVersion": FEATURE_VERSION, "config": cfg,
        "aisles": aisles, "qMean": q_mu.tolist(), "qSd": q_sd.tolist(), "sMean": s_mu.tolist(), "sSd": s_sd.tolist(),
        "yScale": Y_SCALE, "waitScale": float(cfg["waitScale"]),
        "phi": export_layers(net.phi), "rho": export_layers(net.rho),
        "fittedOn": index["fittedOn"], "dataStore": index["storeHash"], "dataSource": index["source"],
        "holdoutBlocks": list(HOLDOUT_BLOCKS), "bestEpoch": best_epoch,
        "parity": parity,
        "diagnostics": {"train": diag(Tr), "holdout": diag(Ho), "trainUnclipped": diag(TrRaw), "holdoutUnclipped": diag(HoRaw)},
        "trainer": {"sha": trainer_sha, "torch": torch.__version__, "device": device, "seconds": round(time.time() - t0, 1)},
    }
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(model))
    print(json.dumps({"out": args.out, "bestEpoch": best_epoch, "holdout": model["diagnostics"]["holdout"], "seconds": model["trainer"]["seconds"]}))


if __name__ == "__main__":
    sys.exit(main())
