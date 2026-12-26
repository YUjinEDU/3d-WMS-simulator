"""Q1 to Q4 of docs/data/model-check.md, computed the same way on the real log and on simulated pick confirmations.

Data: picks.csv.zip of https://www.warehouse-science.com/book/supplement/projects/dataset3/index.html in a folder of its
own (This data courtesy of warehouse-science.com). Model runs: written by sim_picks.js into one folder as p<crew>_s<seed>.csv.
Usage: python -I scripts/modelcheck/measure.py <log folder> <sim folder> [--lockstep <folder>] [--stamp confirm] [--json out.json]
Explore days only; the held-out days are read once, by holdout.py. About 30 s.
"""
import collections, glob, json, os, re, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wslog

GAP_MAX = 600
# Model stamp: 'physical' (the box goes into the tote; amended, see the page) or 'confirm' (the WMS record, fixed beforehand)
STAMP = 'physical'
BOOT = 200
RNG = np.random.default_rng(20261227)


# ------------------------------------------------------------------ steps
def log_steps(d):
    """Steps of the real log: successive picks of one picker, same day, same order, <= 600 s, both codes readable."""
    p, t, o, day = d['picker'], d['t'], d['order'], d['day']
    normal = np.array([n == 'normal' for n in d['names_otype']])[d['otype']]
    ok = (p[1:] == p[:-1]) & (day[1:] == day[:-1]) & (o[1:] == o[:-1]) & ((t[1:] - t[:-1]) <= GAP_MAX)
    ok &= (d['aisle'][1:] >= 0) & (d['aisle'][:-1] >= 0) & normal[1:] & normal[:-1]
    i = np.where(ok)[0]
    # trip = run of one order by one picker; a new trip starts where the order or picker or day changes
    trip = np.cumsum(np.r_[True, ~((p[1:] == p[:-1]) & (day[1:] == day[:-1]) & (o[1:] == o[:-1]))])
    lv = d['level'][i]
    return dict(group=day[i], picker=p[i], t0=d['sec'][i].astype(float), t1=d['sec'][i + 1].astype(float),
                gap=(t[i + 1] - t[i]).astype(float), a0=d['aisle'][i], a1=d['aisle'][i + 1],
                b0=d['bay'][i].astype(float), b1=d['bay'][i + 1].astype(float), qty=d['qty'][i], trip=trip[i], order=o[i],
                pick_level=np.isin(lv, ['2', '3']), hour=d['sec'][i] // 3600)


def read_sim(path):
    rows = list(open(path).read().splitlines())
    head = rows[0].split(',')
    cols = list(zip(*[r.split(',') for r in rows[1:]]))
    return {h: np.array(c) for h, c in zip(head, cols)}


def sim_steps(files, null=False):
    """Steps of simulated runs. null=True overlays the given 1-picker runs as one crew (group 0, picker = run)."""
    out = collections.defaultdict(list)
    aisle_ids, side_rank = {}, {}
    for g, f in enumerate(files):
        s = read_sim(f)
        w = s['worker'] if not null else np.array([f'N{g}'] * len(s['worker']))
        t = (s['phys_s'] if STAMP == 'physical' else s['time_s']).astype(float)
        order = np.lexsort((t, w))
        w, t = w[order], t[order]
        A = np.array([aisle_ids.setdefault(a, len(aisle_ids)) for a in s['aisle'][order]])
        x = s['x_m'][order].astype(float)
        bay = s['bay'][order].astype(int)
        trip = s['trip'][order]
        wp = s['phys_wait_picker_cum_s' if STAMP == 'physical' else 'wait_picker_cum_s'][order].astype(float)
        row = s['row'][order].astype(float)
        side = np.array([a.split(':')[0] for a in s['aisle'][order]])
        ok = (w[1:] == w[:-1]) & (trip[1:] == trip[:-1]) & ((t[1:] - t[:-1]) <= GAP_MAX)
        i = np.where(ok)[0]
        pk = {k: n for n, k in enumerate(sorted(set(w.tolist())))}
        tr = {k: n for n, k in enumerate(sorted(set(trip.tolist())))}
        out['group'].append(np.full(len(i), 0 if null else g))
        out['picker'].append(np.array([pk[v] + (1000 * g if null else 0) for v in w[i]]))
        out['t0'].append(t[i]); out['t1'].append(t[i + 1]); out['gap'].append(t[i + 1] - t[i])
        out['a0'].append(A[i]); out['a1'].append(A[i + 1]); out['b0'].append(bay[i].astype(float)); out['b1'].append(bay[i + 1].astype(float))
        out['x0'].append(x[i]); out['x1'].append(x[i + 1])
        out['trip'].append(np.array([tr[v] + 100000 * g for v in trip[i]]))
        out['order'].append(s['order_id'][order][i].astype(np.int64) + (10**7 * g if null else 0))
        out['hour'].append((t[i] // 3600).astype(int))
        out['wait_p'].append(wp[i + 1] - wp[i])
        out['row0'].append(row[i]); out['row1'].append(row[i + 1]); out['side0'].append(side[i]); out['side1'].append(side[i + 1])
    st = {k: np.concatenate(v) for k, v in out.items()}
    st['qty'] = np.ones(len(st['gap']), int)
    st['pick_level'] = np.ones(len(st['gap']), bool)
    return st


# ------------------------------------------------------------------ company
def company(st, near_bays, other=None, other_orders=False):
    """Number of other pickers in the same aisle when each step begins (and how many within near_bays of it).
    A picker is in an aisle between two successive picks of theirs that are both in it. other: steps of another day
    (placebo) whose presence is used instead, matched by clock time."""
    src = st if other is None else other
    inside = src['a0'] == src['a1']
    n_any = np.zeros(len(st['gap']), int)
    n_near = np.zeros(len(st['gap']), int)
    q_key = st['group'] * 1000 + st['a0'] if other is None else st['a0']
    s_key = (src['group'] * 1000 + src['a0'])[inside] if other is None else src['a0'][inside]
    s_t0, s_t1, s_b, s_p, s_o = src['t0'][inside], src['t1'][inside], src['b0'][inside], src['picker'][inside], src['order'][inside]
    order = np.argsort(s_key, kind='stable')
    s_key, s_t0, s_t1, s_b, s_p, s_o = s_key[order], s_t0[order], s_t1[order], s_b[order], s_p[order], s_o[order]
    for k in np.unique(q_key):
        qi = np.where(q_key == k)[0]
        lo, hi = np.searchsorted(s_key, k, 'left'), np.searchsorted(s_key, k, 'right')
        if hi == lo:
            continue
        t = st['t0'][qi][:, None]
        M = (s_t0[lo:hi][None, :] <= t) & (s_t1[lo:hi][None, :] > t) & (s_p[lo:hi][None, :] != st['picker'][qi][:, None])
        if other_orders:
            M &= s_o[lo:hi][None, :] != st['order'][qi][:, None]
        pk = s_p[lo:hi]
        u, inv = np.unique(pk, return_inverse=True)
        onehot = np.zeros((len(pk), len(u)), bool); onehot[np.arange(len(pk)), inv] = True
        n_any[qi] = ((M.astype(np.int32) @ onehot.astype(np.int32)) > 0).sum(1)
        Mn = M & (np.abs(s_b[lo:hi][None, :] - st['b0'][qi][:, None]) <= near_bays)
        n_near[qi] = ((Mn.astype(np.int32) @ onehot.astype(np.int32)) > 0).sum(1)
    return n_any, n_near


def cells(st, real):
    db = np.abs(st['b1'] - st['b0'])
    if real:
        bc = np.digitize(db, [0.5, 2.5, 5.5])
        q = st['qty']
        qc = np.digitize(q, [5.5, 12.5, 24.5, 60.5])
        parts = [st['picker'], st['a0'], st['hour'], bc, qc]
    else:
        bc = np.digitize(db, [0.5, 1.5])
        parts = [st['group'], st['picker'], st['a0'], st['hour'], bc]
    key = np.zeros(len(db), np.int64)
    for x in parts:
        x = np.asarray(x, np.int64)
        key = key * (int(x.max()) + 1) + x
    return np.unique(key, return_inverse=True)[1]


def effect(y, z, cell, group, boot=BOOT):
    """E = exp(weighted mean within-cell difference of y between z and not z) - 1, with a bootstrap over groups."""
    g_ids, g = np.unique(group, return_inverse=True)
    nc = cell.max() + 1
    # per (group, cell, z): count and sum
    idx = (g * nc + cell) * 2 + z.astype(int)
    size = len(g_ids) * nc * 2
    n = np.bincount(idx, minlength=size).reshape(len(g_ids), nc, 2).astype(float)
    s = np.bincount(idx, weights=y, minlength=size).reshape(len(g_ids), nc, 2)

    def est(wg):
        N = np.tensordot(wg, n, 1); S = np.tensordot(wg, s, 1)
        ok = (N[:, 0] > 0) & (N[:, 1] > 0)
        if not ok.any():
            return np.nan
        diff = S[ok, 1] / N[ok, 1] - S[ok, 0] / N[ok, 0]
        w = N[ok, 0] * N[ok, 1] / (N[ok, 0] + N[ok, 1])
        return float((w * diff).sum() / w.sum())
    point = est(np.ones(len(g_ids)))
    draws = []
    for _ in range(boot if len(g_ids) > 1 else 0):
        wg = np.bincount(RNG.integers(0, len(g_ids), len(g_ids)), minlength=len(g_ids)).astype(float)
        draws.append(est(wg))
    lo, hi = (np.nanpercentile(draws, [2.5, 97.5]) if draws else (np.nan, np.nan))
    return point, lo, hi


def subset(st, m):
    return {k: v[m] for k, v in st.items()}


def crowding(st, real, near_bays, other=None, boot_group=None, counts=None):
    """Q3. Primary (amended, see the page): steps that begin and end in the same aisle. 'all steps' is the version
    fixed beforehand; it lets a step that leaves the aisle be compared without holding where it goes."""
    n_any, n_near = counts if counts is not None else company(st, near_bays, other)
    bg = st['group'] if boot_group is None else boot_group
    out = {}
    z = n_any > 0
    e, lo, hi = effect(np.log(st['gap'] + 1.0), z, cells(st, real), bg)
    out['all steps (fixed beforehand)'] = dict(share=round(float(z.mean()), 4), E=round(np.expm1(e), 4), lo=round(np.expm1(lo), 4), hi=round(np.expm1(hi), 4), steps=int(len(z)))
    m = st['a0'] == st['a1']
    st, n_any, n_near, bg = subset(st, m), n_any[m], n_near[m], bg[m]
    cell = cells(st, real)
    y = np.log(st['gap'] + 1.0)
    for name, n in [('same aisle', n_any), ('near', n_near)]:
        z = n > 0
        e, lo, hi = effect(y, z, cell, bg)
        out[name] = dict(share=round(float(z.mean()), 4), E=round(np.expm1(e), 4), lo=round(np.expm1(lo), 4), hi=round(np.expm1(hi), 4), steps=int(len(z)))
    for k, lab in [(1, 'one other'), (2, 'two or more')]:
        z = (n_any >= k) if k == 2 else (n_any == 1)
        keep = (n_any == 0) | z
        e, lo, hi = effect(y[keep], z[keep], cell[keep], bg[keep])
        out['same aisle, ' + lab] = dict(share=round(float(z.mean()), 4), E=round(np.expm1(e), 4), lo=round(np.expm1(lo), 4), hi=round(np.expm1(hi), 4))
    if counts is None and other is None:
        # Sensitivity: company of other orders only (a colleague on the same order may be there by design)
        full = {k: v for k, v in st.items()}
        oa, _ = company(full, near_bays, other_orders=True)
        z = oa > 0
        e, lo, hi = effect(y, z, cell, bg)
        out['same aisle, other orders only'] = dict(share=round(float(z.mean()), 4), E=round(np.expm1(e), 4), lo=round(np.expm1(lo), 4), hi=round(np.expm1(hi), 4))
    if 'wait_p' in st and other is None:
        # Engine truth: picker-caused waiting per step, with company against alone, same cells, as share of a step alone
        z = n_any > 0
        e, lo, hi = effect(st['wait_p'], z, cell, bg)
        alone = st['gap'][~z].mean()
        out['engine wait for pickers'] = dict(extraSec=round(e, 2), lo=round(lo, 2), hi=round(hi, 2), asShareOfStep=round(e / alone, 4),
                                              meanWaitShare=round(float(st['wait_p'].sum() / st['gap'].sum()), 4))
    return out


# ------------------------------------------------------------------ Q1, Q2
def med(x):
    return float(np.median(x)) if len(x) else float('nan')


def q1_log(st):
    m = (st['a0'] == st['a1']) & (st['qty'] <= 24) & st['pick_level']
    db = np.abs(st['b1'] - st['b0'])
    near, far = m & (db >= 1) & (db <= 2), m & (db >= 6) & (db <= 10)
    slope = (med(st['gap'][far]) - med(st['gap'][near])) / (db[far].mean() - db[near].mean())
    nxt = (st['a1'] == st['a0'] + 1) & (st['qty'] <= 24) & st['pick_level']
    return dict(nearMedian=med(st['gap'][near]), farMedian=med(st['gap'][far]), nNear=int(near.sum()), nFar=int(far.sum()),
                secPerBay=round(slope, 3), secPerMetreBand=[round(slope / 3.0, 3), round(slope / 1.2, 3)],
                nextAisleMedian=med(st['gap'][nxt]), nNextAisle=int(nxt.sum()), nextAisleRatio=round(med(st['gap'][nxt]) / med(st['gap'][near]), 3))


def q1_sim(st):
    m = st['a0'] == st['a1']
    dx = np.abs(st['x1'] - st['x0'])
    near, far = m & (dx >= 0.5) & (dx <= 4), m & (dx >= 10) & (dx <= 20)
    slope = (med(st['gap'][far]) - med(st['gap'][near])) / (dx[far].mean() - dx[near].mean())
    # next aisle: same side, neighbouring row (rows sorted per side)
    rank = {}
    for sd in np.unique(st['side0']):
        rows = np.unique(np.r_[st['row0'][st['side0'] == sd], st['row1'][st['side1'] == sd]])
        for r, v in enumerate(rows):
            rank[(sd, v)] = r
    r0 = np.array([rank.get((a, b), -9) for a, b in zip(st['side0'], st['row0'])])
    r1 = np.array([rank.get((a, b), -9) for a, b in zip(st['side1'], st['row1'])])
    nxt = (st['side0'] == st['side1']) & (np.abs(r1 - r0) == 1)
    return dict(nearMedian=med(st['gap'][near]), farMedian=med(st['gap'][far]), nNear=int(near.sum()), nFar=int(far.sum()),
                secPerMetre=round(slope, 3), nextAisleMedian=med(st['gap'][nxt]), nNextAisle=int(nxt.sum()),
                nextAisleRatio=round(med(st['gap'][nxt]) / med(st['gap'][near]), 3))


def shape(g):
    p10, p50, p90 = np.percentile(g, [10, 50, 90])
    return dict(n=int(len(g)), p10=round(p10, 1), p50=round(p50, 1), p90=round(p90, 1), p10_p50=round(p10 / p50, 3), p90_p50=round(p90 / p50, 3))


def iqr_ratio(x):
    a, b = np.percentile(x, [25, 75])
    return b / a


def q2(st, real):
    out = {}
    if real:
        out['withinSmallQty'] = shape(st['gap'][st['qty'] <= 12])
        out['withinAllQty'] = shape(st['gap'])
    else:
        out['within'] = shape(st['gap'])
    # between people: median step per picker-group (>= 100 steps), p75/p25 across pickers of a group
    per = collections.defaultdict(list)
    keys = st['group'].astype(np.int64) * 100000 + st['picker']
    order = np.argsort(keys, kind='stable')
    ks, gs = keys[order], st['gap'][order]
    starts = np.r_[0, np.where(ks[1:] != ks[:-1])[0] + 1, len(ks)]
    for a, b in zip(starts[:-1], starts[1:]):
        if b - a >= 100:
            per[int(ks[a] // 100000)].append(np.median(gs[a:b]))
    ratios = [iqr_ratio(v) for v in per.values() if len(v) >= (8 if real else 8)]
    out['betweenPeople'] = dict(groups=len(ratios), p75_p25=round(med(ratios), 3))
    # between trips: median step per trip (>= 5 steps), p75/p25 across trips of one picker-group (>= 5 trips)
    tk = st['trip']
    order = np.lexsort((tk, keys))
    k2, t2, g2 = keys[order], tk[order], st['gap'][order]
    ts = np.r_[0, np.where((t2[1:] != t2[:-1]) | (k2[1:] != k2[:-1]))[0] + 1, len(t2)]
    trips = collections.defaultdict(list)
    for a, b in zip(ts[:-1], ts[1:]):
        if b - a >= 5:
            trips[int(k2[a])].append(np.median(g2[a:b]))
    tr = [iqr_ratio(v) for v in trips.values() if len(v) >= 5]
    out['betweenTrips'] = dict(pickerGroups=len(tr), p75_p25=round(med(tr), 3))
    return out


def q4_log(d):
    """Description only (not comparable): lines per picker in each clock hour against pickers at work in it."""
    key = d['day'].astype(np.int64) * 24 + d['sec'] // 3600
    rows = collections.defaultdict(lambda: collections.Counter())
    for k, p in zip(key.tolist(), d['picker'].tolist()):
        rows[k][p] += 1
    by = collections.defaultdict(list)
    for c in rows.values():
        at = [v for v in c.values() if v >= 10]
        if at:
            n = len(at)
            by[min(n // 10 * 10, 80)].append(np.mean(at))
    return {f'{k}-{k + 9} pickers': dict(hours=len(v), linesPerPickerHour=round(med(v), 1)) for k, v in sorted(by.items())}


def log_part(d):
    st = log_steps(d)
    res = dict(steps=int(len(st['gap'])), days=int(len(np.unique(st['group']))))
    res['Q1'] = q1_log(st)
    res['Q2'] = q2(st, True)
    res['Q3'] = crowding(st, True, 3)
    # placebo: company from the next day of the same part, same clock time and aisle
    days = np.unique(st['group'])
    nxt = {a: b for a, b in zip(days, np.r_[days[1:], days[:1]])}
    pl = dict(any=[], near=[])
    n_any = np.zeros(len(st['gap']), int); n_near = np.zeros(len(st['gap']), int)
    for dd in days:
        qi = st['group'] == dd
        sub = {k: v[qi] for k, v in st.items()}
        oi = st['group'] == nxt[dd]
        oth = {k: v[oi] for k, v in st.items()}
        a, b = company(sub, 3, oth)
        n_any[qi], n_near[qi] = a, b
    plac = crowding(st, True, 3, counts=(n_any, n_near))
    res['Q3placebo'] = plac
    res['Q4'] = q4_log(d)
    return res


def sim_part(folder):
    res = {}
    files = sorted(glob.glob(os.path.join(folder, 'p*_s*.csv')))
    crews = sorted({int(re.search(r'p(\d+)_s', f).group(1)) for f in files} - {1})
    for c in crews:
        fs = [f for f in files if re.search(rf'p{c}_s\d+\.csv$', f)]
        st = sim_steps(fs)
        r = dict(runs=len(fs), steps=int(len(st['gap'])), Q1=q1_sim(st), Q2=q2(st, False), Q3=crowding(st, False, 2))
        res[f'crew {c}'] = r
    nulls = [f for f in files if re.search(r'p1_s\d+\.csv$', f)]
    if nulls:
        st = sim_steps(nulls, null=True)
        res['null crew'] = dict(runs=len(nulls), Q3=crowding(st, False, 2, boot_group=st['picker']), Q2=q2(st, False))
    return res


def null_only(folder):
    st = sim_steps(sorted(glob.glob(os.path.join(folder, 'p1_s*.csv'))), null=True)
    return crowding(st, False, 2, boot_group=st['picker'])


def main(argv, part='explore'):
    global STAMP
    if '--stamp' in argv:
        STAMP = argv[argv.index('--stamp') + 1]
    if part == 'holdout' and os.environ.get('MODELCHECK_HOLDOUT') != 'once':
        sys.exit('held-out days are read only by holdout.py')
    d = wslog.load(argv[0], part)
    out = dict(part=part, stamp=STAMP, log=log_part(d))
    if len(argv) > 1 and os.path.isdir(argv[1]):
        out['model'] = sim_part(argv[1])
    if '--lockstep' in argv:
        out['null crew, same orders in lockstep (fixed beforehand)'] = null_only(argv[argv.index('--lockstep') + 1])
    text = json.dumps(out, indent=1, default=float)
    if '--json' in argv:
        open(argv[argv.index('--json') + 1], 'w').write(text)
    print(text)
    return out


if __name__ == '__main__':
    main([a for a in sys.argv[1:]])
