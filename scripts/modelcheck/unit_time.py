"""How the time of one pick grows with its quantity, on the real log (docs/data/unit-time.md).

Data: picks.csv.zip and SKUs.csv.zip of https://www.warehouse-science.com/book/supplement/projects/dataset3/index.html
in a folder of their own (This data courtesy of warehouse-science.com). Read in place, never extracted.
Usage: python -I scripts/modelcheck/unit_time.py <folder> [--part explore|holdout] [--json out.json]   (~40 s)

A pick's time is the gap from its DT_START to the next pick of the same picker (DT_START marks the start of a pick, so
the gap holds this pick's handling and the walk to the next). The walk is held small and constant: next pick in the same
order, same aisle, at most 2 bay numbers on, same level, within 600 s. A pick of q units of a SKU with c units per case is
q // c whole cases and q % c loose pieces. Fitted on pure loose picks (no whole case) and on pure case picks (no loose
piece), each: time = fixed + per_unit * (units - 1), on the medians per unit count (weighted by count) and on the mean.
Intervals: 200 bootstrap draws of whole days.
"""
import csv, io, json, os, sys, zipfile
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wslog

BOOT = 200
RNG = np.random.default_rng(20261228)
MAX_LOOSE, MAX_CASES = 24, 20


def per_case(folder):
    z = zipfile.ZipFile(os.path.join(folder, 'SKUs.csv.zip'))
    with z.open(z.namelist()[0]) as h:
        rows = list(csv.reader(io.TextIOWrapper(h, 'utf-8', errors='replace')))
    out = {}
    for r in rows[2:]:
        if len(r) > 6 and r[2].strip() == 'CJ' and r[4].strip().isdigit():
            out[r[0]] = (int(r[4]), float(r[7]) if r[7].strip().replace('.', '', 1).isdigit() else np.nan)
    return out


def steps(d, cases):
    p, t, o, day = d['picker'], d['t'], d['order'], d['day']
    normal = np.array([n == 'normal' for n in d['names_otype']])[d['otype']]
    lv = d['level']
    ok = (p[1:] == p[:-1]) & (day[1:] == day[:-1]) & (o[1:] == o[:-1]) & ((t[1:] - t[:-1]) <= 600)
    ok &= (d['aisle'][:-1] >= 0) & (d['aisle'][1:] == d['aisle'][:-1]) & (np.abs(d['bay'][1:] - d['bay'][:-1]) <= 2)
    ok &= (lv[1:] == lv[:-1]) & normal[:-1] & normal[1:]
    i = np.where(ok)[0]
    names = d['names_sku']
    pc = np.array([cases.get(names[s], (0, np.nan))[0] for s in d['sku'][i]])
    q = d['qty'][i]
    known = pc > 1
    nc = np.where(known, q // np.maximum(pc, 1), 0)
    nl = np.where(known, q % np.maximum(pc, 1), 0)
    return dict(gap=(t[i + 1] - t[i]).astype(float), day=day[i], picker=p[i], skuid=d['sku'][i], q=q, pc=pc, known=known, nc=nc, nl=nl,
                share_known=float(known.mean()), steps=int(len(i)))


def wmedian(x, w):
    o = np.argsort(x)
    c = np.cumsum(w[o])
    return x[o][np.searchsorted(c, c[-1] / 2)]


def fit(n, gap, day, nmax):
    """time = fixed + per_unit * (n - 1): on medians per n (weighted by count) and on the mean (least squares)."""
    m = (n >= 1) & (n <= nmax)
    n, gap, day = n[m], gap[m], day[m]
    days, di = np.unique(day, return_inverse=True)
    ns = np.arange(1, nmax + 1)

    def est(wd):
        w = wd[di]
        keep = w > 0
        meds, cnt, means = [], [], []
        for k in ns:
            s = keep & (n == k)
            if w[s].sum() < 30:
                continue
            meds.append((k, wmedian(gap[s], w[s]), w[s].sum()))
        a = np.array(meds)
        X = np.c_[np.ones(len(a)), a[:, 0] - 1]
        W = a[:, 2]
        bm = np.linalg.solve(X.T @ (X * W[:, None]), X.T @ (W * a[:, 1]))
        Xm = np.c_[np.ones(keep.sum()), n[keep] - 1]
        wm = w[keep]
        bmean = np.linalg.solve(Xm.T @ (Xm * wm[:, None]), Xm.T @ (wm * gap[keep]))
        return np.r_[bm, bmean]
    point = est(np.ones(len(days)))
    draws = np.array([est(np.bincount(RNG.integers(0, len(days), len(days)), minlength=len(days)).astype(float)) for _ in range(BOOT)])
    lo, hi = np.percentile(draws, [2.5, 97.5], axis=0)
    names = ['medianFixed', 'medianPerUnit', 'meanFixed', 'meanPerUnit']
    table = [(int(k), int((n == k).sum()), float(np.median(gap[n == k])), round(float(gap[n == k].mean()), 1)) for k in ns if (n == k).sum() >= 30]
    return dict(picks=int(len(n)), **{nm: [round(float(point[j]), 2), round(float(lo[j]), 2), round(float(hi[j]), 2)] for j, nm in enumerate(names)}, byCount=table)


def main(argv):
    part = argv[argv.index('--part') + 1] if '--part' in argv else 'explore'
    if part == 'holdout':
        os.environ.setdefault('MODELCHECK_HOLDOUT', 'reopened')  # the held-out days were opened once before, for model-check.md
    d = wslog.load(argv[0], part)
    st = steps(d, per_case(argv[0]))
    loose = st['known'] & (st['nc'] == 0) & (st['nl'] >= 1)
    case = st['known'] & (st['nl'] == 0) & (st['nc'] >= 1)
    mixed = st['known'] & (st['nl'] >= 1) & (st['nc'] >= 1)
    out = dict(part=part, source='warehouse-science.com Data set 3. This data courtesy of warehouse-science.com.',
               steps=st['steps'], skuWithCaseSize=round(st['share_known'], 3),
               shares=dict(loose=round(float(loose.mean()), 3), wholeCases=round(float(case.mean()), 3), mixed=round(float(mixed.mean()), 3)),
               loosePieces=fit(st['nl'][loose], st['gap'][loose], st['day'][loose], MAX_LOOSE),
               wholeCases=fit(st['nc'][case], st['gap'][case], st['day'][case], MAX_CASES))
    # one grip of a case against one loose piece: is a single case a single grip?
    one_case = case & (st['nc'] == 1)
    one_piece = loose & (st['nl'] == 1)
    out['oneCaseVsOnePiece'] = dict(caseMedian=float(np.median(st['gap'][one_case])), pieceMedian=float(np.median(st['gap'][one_piece])),
                                    caseOf12Median=float(np.median(st['gap'][one_case & (st['pc'] == 12)])),
                                    twelveLooseMedian=float(np.median(st['gap'][loose & (st['nl'] == 12)])) if (loose & (st['nl'] == 12)).sum() else None)
    # Does the per-unit time hold when each picker, or each SKU, is compared only with itself? (mean, least squares)
    for label, mask, units, cap in [('loose', loose, st['nl'], MAX_LOOSE), ('case', case, st['nc'], MAX_CASES)]:
        m = mask & (units <= cap)
        for by, key in [('WithinPicker', st['picker']), ('WithinSku', st['skuid'])]:
            g, n = st['gap'][m], units[m].astype(float)
            u, inv = np.unique(key[m], return_inverse=True)
            gd = g - (np.bincount(inv, g) / np.bincount(inv))[inv]
            nd = n - (np.bincount(inv, n) / np.bincount(inv))[inv]
            out[f'{label}PerUnit{by}'] = round(float((gd * nd).sum() / (nd * nd).sum()), 2)
    text = json.dumps(out, indent=1)
    if '--json' in argv:
        open(argv[argv.index('--json') + 1], 'w').write(text + '\n')
    print(text)


if __name__ == '__main__':
    main(sys.argv[1:])
