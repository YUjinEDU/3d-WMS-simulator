"""Q1 to Q4 of docs/data/model-check.md, computed the same way on the real log and on simulated pick confirmations.

Data: picks.csv.zip of https://www.warehouse-science.com/book/supplement/projects/dataset3/index.html in a folder of its
own (This data courtesy of warehouse-science.com). Model runs: written by sim_picks.js into one folder as p<crew>_s<seed>.csv.
Usage: python -I scripts/modelcheck/measure.py <log folder> <sim folder> [--lockstep <folder>] [--stamp confirm] [--json out.json]
Explore days only; the held-out days are read once, by holdout.py. About 3 minutes (longer than the minute asked for:
eleven presence counts over 500,000 steps, each with a 200-draw bootstrap).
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
                pick_level=np.isin(lv, ['2', '3']), hour=d['sec'][i] // 3600,
                dclass=np.minimum(np.abs(d['aisle'][i + 1] - d['aisle'][i]), 3) - 1)


def read_sim(path):
    rows = list(open(path).read().splitlines())
    head = rows[0].split(',')
    cols = list(zip(*[r.split(',') for r in rows[1:]]))
    return {h: np.array(c) for h, c in zip(head, cols)}


def sim_steps(files, null=False):
    """Steps of simulated runs. null=True overlays 1-picker runs as crews of eight (files in name order; group = crew,
    picker = run)."""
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
        out['group'].append(np.full(len(i), g // 8 if null else g))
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
    # aisle distance class of a step that changes aisle: next row on the same side, further on the same side, other side
    rank = {}
    for sd in np.unique(np.r_[st['side0'], st['side1']]):
        rows = np.unique(np.r_[st['row0'][st['side0'] == sd], st['row1'][st['side1'] == sd]])
        rank.update({(sd, v): r for r, v in enumerate(rows)})
    r0 = np.array([rank[(a, b)] for a, b in zip(st['side0'], st['row0'])])
    r1 = np.array([rank[(a, b)] for a, b in zip(st['side1'], st['row1'])])
    st['dclass'] = np.where(st['side0'] != st['side1'], 2, np.where(np.abs(r1 - r0) <= 1, 0, 1))
    st['qty'] = np.ones(len(st['gap']), int)
    st['pick_level'] = np.ones(len(st['gap']), bool)
    return st


# ------------------------------------------------------------------ company
def company(st, near_bays, other=None, other_orders=False, shift=0.0, dest=False, pres=None):
    """Number of other pickers in an aisle when each step begins, and how many of them within near_bays.
    A picker is in an aisle between two successive picks of theirs that are both in it.
    dest: the aisle the step goes to (Q3b) instead of the one it starts in. other: presence taken from these steps
    (another day, placebo), matched by clock time and aisle. shift: presence of the same day moved by shift seconds.
    pres: the steps that give presence on the same day (default: st itself)."""
    src = (st if pres is None else pres) if other is None else other
    inside = src['a0'] == src['a1']
    qa = st['a1'] if dest else st['a0']
    n_any = np.zeros(len(st['gap']), int)
    n_near = np.zeros(len(st['gap']), int)
    if other is None:
        q_key = st['group'].astype(np.int64) * 1000 + qa
        s_key = (src['group'].astype(np.int64) * 1000 + src['a0'])[inside]
    else:
        q_key, s_key = qa.astype(np.int64), src['a0'][inside].astype(np.int64)
    s_t0, s_t1 = src['t0'][inside] + shift, src['t1'][inside] + shift
    s_b, s_p, s_o = src['b0'][inside], src['picker'][inside], src['order'][inside]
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
        u, inv = np.unique(s_p[lo:hi], return_inverse=True)
        onehot = np.zeros((hi - lo, len(u)), np.int32)
        onehot[np.arange(hi - lo), inv] = 1
        n_any[qi] = ((M.astype(np.int32) @ onehot) > 0).sum(1)
        Mn = M & (np.abs(s_b[lo:hi][None, :] - st['b0'][qi][:, None]) <= near_bays)
        n_near[qi] = ((Mn.astype(np.int32) @ onehot) > 0).sum(1)
    return n_any, n_near


def other_day(st, near_bays, nxt, dest=False):
    """Placebo presence: for each day, the presence of the day nxt[day] at the same clock time."""
    n_any = np.zeros(len(st['gap']), int)
    n_near = np.zeros(len(st['gap']), int)
    for dd in np.unique(st['group']):
        qi = st['group'] == dd
        a, b = company(subset(st, qi), near_bays, subset(st, st['group'] == nxt[dd]), dest=dest)
        n_any[qi], n_near[qi] = a, b
    return n_any, n_near


def cells(st, real, dest=False):
    db = np.abs(st['b1'] - st['b0'])
    if dest:  # Q3b: destination aisle and aisle distance instead of start aisle and bay step
        aisle, dist = st['a1'], st['dclass']
    else:
        aisle, dist = st['a0'], (np.digitize(db, [0.5, 2.5, 5.5]) if real else np.digitize(db, [0.5, 1.5]))
    if real:
        parts = [st['picker'], aisle, st['hour'], dist, np.digitize(st['qty'], [5.5, 12.5, 24.5, 60.5])]
    else:
        parts = [st['group'], st['picker'], aisle, st['hour'], dist]
    key = np.zeros(len(db), np.int64)
    for x in parts:
        x = np.asarray(x, np.int64)
        key = key * (int(x.max()) + 1) + x
    return np.unique(key, return_inverse=True)[1]


def effect(y, z, cell, group, boot=BOOT):
    """Weighted mean within-cell difference of y between z and not z, with a bootstrap over groups."""
    g_ids, g = np.unique(group, return_inverse=True)
    nc = cell.max() + 1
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


def block(st, z, cell, bg, seconds=False):
    """E (log time, as a ratio - 1) with its interval; optionally the difference in mean seconds per step."""
    e, lo, hi = effect(np.log(st['gap'] + 1.0), z, cell, bg)
    r = dict(share=round(float(z.mean()), 4), E=round(np.expm1(e), 4), lo=round(np.expm1(lo), 4), hi=round(np.expm1(hi), 4))
    if seconds:
        es, slo, shi = effect(st['gap'], z, cell, bg)
        r.update(extraSec=round(es, 2), extraSecLo=round(slo, 2), extraSecHi=round(shi, 2), meanAloneSec=round(float(st['gap'][~z].mean()), 1))
    return r


def crowding(st, real, near_bays, boot_group=None, counts=None):
    """Q3 on steps that begin and end in the same aisle (amended; 'all steps' is the version fixed beforehand)."""
    n_any, n_near = counts if counts is not None else company(st, near_bays)
    bg = st['group'] if boot_group is None else boot_group
    out = {'all steps (fixed beforehand)': block(st, n_any > 0, cells(st, real), bg)}
    m = st['a0'] == st['a1']
    st, n_any, n_near, bg = subset(st, m), n_any[m], n_near[m], bg[m]
    cell = cells(st, real)
    out['same aisle'] = block(st, n_any > 0, cell, bg, seconds=True)
    out['near'] = block(st, n_near > 0, cell, bg, seconds=True)
    for k, lab in [(1, 'one other'), (2, 'two or more')]:
        z = (n_any >= 2) if k == 2 else (n_any == 1)
        keep = (n_any == 0) | z
        out['same aisle, ' + lab] = block(subset(st, keep), z[keep], cell[keep], bg[keep])
    if counts is None:
        oa, _ = company(st, near_bays, other_orders=True)
        out['same aisle, other orders only'] = block(st, oa > 0, cell, bg)
        if 'wait_p' in st:  # engine truth: waiting for other pickers per step, with company against alone
            e, lo, hi = effect(st['wait_p'], n_any > 0, cell, bg)
            out['engine wait for pickers'] = dict(extraSec=round(e, 2), lo=round(lo, 2), hi=round(hi, 2),
                                                  meanWaitShare=round(float(st['wait_p'].sum() / st['gap'].sum()), 4))
    return out


def same_day_placebo(st, real, near_bays):
    """Company 45 min later and 45 min earlier, same day and aisle; within-aisle steps."""
    m = st['a0'] == st['a1']
    sub = subset(st, m)
    cell = cells(sub, real)
    out = {}
    for sh in (2700.0, -2700.0):
        a, b = company(sub, near_bays, shift=sh)
        out[f'{int(sh / 60):+d} min'] = dict(sameAisle=block(sub, a > 0, cell, sub['group']), near=block(sub, b > 0, cell, sub['group']))
    return out


def entering(st, real, boot_group=None, counts=None):
    """Q3b: steps that change aisle; company in the destination aisle when the step begins."""
    m = (st['a0'] != st['a1']) & (st['dclass'] >= 0)
    sub = subset(st, m)
    bg = (st['group'] if boot_group is None else boot_group)[m]
    n = counts[m] if counts is not None else company(sub, 0, dest=True, pres=st)[0]
    cell = cells(sub, real, dest=True)
    out = dict(steps=int(m.sum()), destination=block(sub, n > 0, cell, bg, seconds=True))
    if 'wait_p' in sub and counts is None:
        e, lo, hi = effect(sub['wait_p'], n > 0, cell, bg)
        out['engine wait for pickers'] = dict(extraSec=round(e, 2), lo=round(lo, 2), hi=round(hi, 2))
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
                secPerMetreBandFacing=[round(2 * slope / 3.0, 3), round(2 * slope / 1.2, 3)],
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
    days = np.unique(st['group'])
    nxt = dict(zip(days, np.r_[days[1:], days[:1]]))
    res['Q3placebo'] = crowding(st, True, 3, counts=other_day(st, 3, nxt))
    res['Q3sameDayPlacebo'] = same_day_placebo(st, True, 3)
    res['Q3b'] = entering(st, True)
    res['Q3bPlacebo'] = entering(st, True, counts=other_day(st, 3, nxt, dest=True)[0])
    res['Q4'] = q4_log(d)
    return res


def sim_part(folder):
    res = {}
    files = sorted(glob.glob(os.path.join(folder, 'p*_s*.csv')))
    crews = sorted({int(re.search(r'p(\d+)_s', f).group(1)) for f in files} - {1})
    for c in crews:
        fs = [f for f in files if re.search(rf'p{c}_s\d+\.csv$', f)]
        st = sim_steps(fs)
        r = dict(runs=len(fs), steps=int(len(st['gap'])), Q1=q1_sim(st), Q2=q2(st, False), Q3=crowding(st, False, 2),
                 Q3sameDayPlacebo=same_day_placebo(st, False, 2), Q3b=entering(st, False))
        res[f'crew {c}'] = r
    nulls = [f for f in files if re.search(r'p1_s\d+\.csv$', f)]
    if nulls:
        st = sim_steps(nulls, null=True)
        res['null crew'] = dict(runs=len(nulls), Q3=crowding(st, False, 2, boot_group=st['picker']), Q2=q2(st, False),
                                Q3b=entering(st, False, boot_group=st['picker']))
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
