"""Time per further unit in a second open log: SmartWMS picking times (Behic et al.), for docs/data/unit-time.md.

Data: download https://github.com/samrabehic/wms-picking-time-prediction-dataset-results (no licence stated: read the
numbers, never redistribute) as a zip into a folder of its own, e.g. external-data/smartwms/repo.zip. Read in place.
Usage: python -I scripts/modelcheck/smartwms_unit_time.py <repo.zip> [--json out.json]   (~10 s)

Rows are pick lines with quantity, distance from the previous location, total duration, and a split into walking and
picking. The walking part is distance / 1.36 m/s (computed, not measured), so picking_duration = total - that. No worker,
no clock time, no case size. Fitted on pick-face lines (pick = true) as in unit_time.py: time = fixed + per_unit *
(quantity - 1), on medians per quantity and on the mean, quantities 1 to 24; intervals from 200 bootstrap draws of whole
articles (there are no days).
"""
import csv, io, json, sys, zipfile
import numpy as np

BOOT, NMAX = 200, 24
RNG = np.random.default_rng(20261228)


def wmedian(x, w):
    o = np.argsort(x)
    c = np.cumsum(w[o])
    return x[o][np.searchsorted(c, c[-1] / 2)]


def fit(n, y, grp):
    g_ids, gi = np.unique(grp, return_inverse=True)
    ns = np.arange(1, NMAX + 1)

    def est(wg):
        w = wg[gi]
        rows = []
        for k in ns:
            s = (n == k) & (w > 0)
            if w[s].sum() >= 30:
                rows.append((k, wmedian(y[s], w[s]), w[s].sum()))
        a = np.array(rows)
        X = np.c_[np.ones(len(a)), a[:, 0] - 1]
        bm = np.linalg.solve(X.T @ (X * a[:, 2][:, None]), X.T @ (a[:, 2] * a[:, 1]))
        keep = w > 0
        Xm = np.c_[np.ones(keep.sum()), n[keep] - 1]
        bmean = np.linalg.solve(Xm.T @ (Xm * w[keep][:, None]), Xm.T @ (w[keep] * y[keep]))
        return np.r_[bm, bmean]
    point = est(np.ones(len(g_ids)))
    draws = np.array([est(np.bincount(RNG.integers(0, len(g_ids), len(g_ids)), minlength=len(g_ids)).astype(float)) for _ in range(BOOT)])
    lo, hi = np.percentile(draws, [2.5, 97.5], axis=0)
    names = ['medianFixed', 'medianPerUnit', 'meanFixed', 'meanPerUnit']
    table = [(int(k), int((n == k).sum()), float(np.median(y[n == k]))) for k in ns if (n == k).sum() >= 30]
    return dict(lines=int(len(n)), **{nm: [round(float(point[j]), 2), round(float(lo[j]), 2), round(float(hi[j]), 2)] for j, nm in enumerate(names)}, byCount=table)


def main(argv):
    z = zipfile.ZipFile(argv[0])
    name = [n for n in z.namelist() if n.endswith('picking_items_data.csv')][0]
    with z.open(name) as h:
        rows = list(csv.DictReader(io.TextIOWrapper(h, 'utf-8', errors='replace')))
    pick = np.array([r['pick'] == 'true' for r in rows])
    q = np.array([float(r['quantity']) for r in rows])
    dist = np.array([float(r['distance']) for r in rows])
    tot = np.array([float(r['total_duration']) for r in rows])
    pd_ = np.array([float(r['picking_duration']) for r in rows])
    art = np.array([r['article'] for r in rows])
    whole = (q == np.round(q)) & (q >= 1)
    m = pick & whole & (tot <= 600)
    out = dict(source='SmartWMS picking times, github.com/samrabehic/wms-picking-time-prediction-dataset-results (no licence stated; numbers only)',
               rows=len(rows), pickFaceLines=int((pick & whole).sum()), quantityShare1to24=round(float(((q >= 1) & (q <= NMAX))[pick].mean()), 3),
               quantityMedian=float(np.median(q[pick])), walkSpeedImplied=round(float(np.median((dist / np.maximum(tot - pd_, 1e-9))[(tot - pd_) > 0.5])), 3))
    out['pickingDuration'] = fit(q[m].astype(int), pd_[m], art[m])
    near = m & (dist <= 5)
    out['totalDurationWithin5m'] = fit(q[near].astype(int), tot[near], art[near])
    text = json.dumps(out, indent=1)
    if '--json' in argv:
        open(argv[argv.index('--json') + 1], 'w').write(text + '\n')
    print(text)


if __name__ == '__main__':
    main(sys.argv[1:])
