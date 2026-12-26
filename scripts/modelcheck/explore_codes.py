"""Step 1 of docs/data/model-check.md: how the location code reads, from the order in which one picker visits places.
Explore days only. Usage: python -I scripts/modelcheck/explore_codes.py <folder with picks.csv.zip>
Data: https://www.warehouse-science.com/book/supplement/projects/dataset3/index.html (This data courtesy of warehouse-science.com)."""
import collections, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wslog

d = wslog.load(sys.argv[1])
p, t, o, loc = d['picker'], d['t'], d['order'], d['loc']
same = (p[1:] == p[:-1]) & (d['day'][1:] == d['day'][:-1]) & (o[1:] == o[:-1]) & ((t[1:] - t[:-1]) < 600)
L = loc.tolist()
# 1. Raw sequences: a few orders with N codes, a few with aisle jumps
def show(pred, n=6, title=''):
    print('--', title)
    shown = 0
    i = 0
    starts = np.where(np.r_[True, ~same])[0]
    for s, e in zip(starts, np.r_[starts[1:], len(L)]):
        seq = L[s:e]
        if len(seq) >= 6 and pred(seq):
            print(' '.join(seq[:30]))
            shown += 1
            if shown >= n:
                break
show(lambda q: sum(x.startswith('N') for x in q) > 5, 6, 'orders with N codes')
show(lambda q: all(x[:2].isdigit() for x in q) and any(abs(int(a[:2]) - int(b[:2])) == 6 for a, b in zip(q, q[1:])), 6, 'numeric orders with an aisle jump of 6')
show(lambda q: all(x[2:4].isdigit() for x in q) and any(x[:2] == y[:2] and int(x[2:4]) - int(y[2:4]) in (8, 9) for x, y in zip(q, q[1:])), 6, 'numeric orders with a bay step of -8/-9')
# 2. Character classes per position
for k in range(6):
    c = collections.Counter(x[k] if len(x) > k else '' for x in L)
    print('pos', k, c.most_common(14))

# 3. Does "0 means 10" make visits monotone? Share of within-aisle steps that go to a lower bay, raw against read.
print('-- reading check (same order, same aisle, next pick within 10 min)')
for name, A, B in [('raw', d['raw_aisle'], d['raw_bay']), ('read', d['aisle'], d['bay'])]:
    ok = same & (A[1:] == A[:-1]) & (A[1:] >= 0)
    db = (B[1:] - B[:-1])[ok]
    print(name, 'steps', ok.sum(), 'down', round((db < 0).mean(), 3), 'same bay', round((db == 0).mean(), 3), 'up', round((db > 0).mean(), 3))
    oka = same & (A[1:] != A[:-1]) & (A[1:] >= 0) & (A[:-1] >= 0)
    da = (A[1:] - A[:-1])[oka]
    print(name, 'aisle changes', oka.sum(), sorted(collections.Counter(np.clip(da, -6, 6).tolist()).items()))
print('numeric-code share of picks', round((d['aisle'] >= 0).mean(), 3), 'aisles', sorted(set(d['aisle'][d['aisle'] >= 0].tolist())))

# 4. What DT_START marks: is the gap to the next pick driven by the quantity of this pick or of the next one?
print('-- DT_START: median gap by quantity of the earlier and the later pick (same order, same aisle, |bay step| <= 2)')
q = d['qty']; g = t[1:] - t[:-1]; A = d['aisle']; B = d['bay']
m = same & (A[1:] == A[:-1]) & (A[1:] >= 0) & (np.abs(B[1:] - B[:-1]) <= 2)
qa, qb, gg = q[:-1][m], q[1:][m], g[m]
for lo, hi in [(1, 5), (6, 12), (13, 24), (25, 60), (61, 200), (201, 10**9)]:
    sa = (qa >= lo) & (qa <= hi); sb = (qb >= lo) & (qb <= hi)
    print(f'qty {lo}-{hi}: by earlier pick {np.median(gg[sa]):.0f} s (n {sa.sum()}), by later pick {np.median(gg[sb]):.0f} s (n {sb.sum()})')
# first pick of an order: gap from the previous order's last pick vs quantity of that last pick
small, large = (qa <= 12) , (qa >= 100)
smallb, largeb = (qb <= 12), (qb >= 100)
print('crossed: large then small', np.median(gg[large & smallb]), (large & smallb).sum(), '| small then large', np.median(gg[small & largeb]), (small & largeb).sum(),
      '| small small', np.median(gg[small & smallb]), '| large large', np.median(gg[large & largeb]))

# 5. Pieces or cases? Join the SKU master (SKUs.csv.zip beside picks.csv.zip): units per case (QTY1IN2).
import csv, io, zipfile
folder = sys.argv[1] if not sys.argv[1].endswith('.zip') else os.path.dirname(sys.argv[1])
zs = zipfile.ZipFile(os.path.join(folder, 'SKUs.csv.zip'))
per_case = {}
with zs.open(zs.namelist()[0]) as h:
    rows = list(csv.reader(io.TextIOWrapper(h, 'utf-8', errors='replace')))
for r in rows[2:]:
    if len(r) > 4 and r[4].strip().isdigit():
        per_case[r[0]] = (int(r[4]), r[1], r[2])
names = d['names_sku']
hit = np.array([names[s] in per_case for s in d['sku']])
print('-- SKU master: rows', len(per_case), 'picks whose SKU is in it', round(hit.mean(), 3))
if hit.any():
    pc = np.array([per_case[names[s]][0] if names[s] in per_case else 0 for s in d['sku']])
    ok = hit & (pc > 1)
    print('picks that are whole cases (qty a multiple of units per case)', round(((q % np.maximum(pc, 1)) == 0)[ok].mean(), 3), 'n', ok.sum())
    print('units of measure UOM1', collections.Counter(per_case[names[s]][1] for s in d['sku'][hit][:200000]).most_common(6))

# 6. When another picker is in the same aisle, is it often the same order (split by design)?
print('-- same order shared by two pickers on one day:', end=' ')
key = d['day'].astype(np.int64) * 10**9 + o
pairs = collections.defaultdict(set)
for k, pp in zip(key.tolist(), p.tolist()):
    pairs[k].add(pp)
print(round(np.mean([len(v) > 1 for v in pairs.values()]), 3), 'of order-days')

# 7. Do odd and even bays face each other across the aisle? Steps by bay difference under the reading, and their time.
print('-- bay step (same order, same aisle, earlier pick <= 24 units, levels 2/3): count and median gap')
m = same & (A[1:] == A[:-1]) & (A[1:] >= 0) & (q[:-1] <= 24) & np.isin(d['level'][:-1], ['2', '3'])
dbv = (B[1:] - B[:-1])[m]; gv = g[m]
for k in range(0, 13):
    s = dbv == k
    print(f'  +{k}: n {s.sum():7d}  median {np.median(gv[s]) if s.any() else float("nan"):.0f} s')
odd_b = (B % 2 == 1)
print('  share of picks at odd bays', round(odd_b[A >= 0].mean(), 3))
# within one order and aisle: does a list keep one parity (one side) or mix both?
ok = same & (A[1:] == A[:-1]) & (A[1:] >= 0) & (B[1:] != B[:-1])
print('  successive picks at different bays with the same parity', round(((B[1:] % 2) == (B[:-1] % 2))[ok].mean(), 3))
