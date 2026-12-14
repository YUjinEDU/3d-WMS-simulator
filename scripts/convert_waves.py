"""Run from the repo root with the read-only dataset directory as argument.

data/waves.json layout (see also "waveFields" in the file itself):
  wave = [waveId, date, skuIdx[], orders[[orderNumber, qty]], locOrd[], operatorRuns[[opIdx, lines]]]
  * indices 0-3 are the original layout and must never move (Replay, WarehouseSim, wms/mapping index them);
  * wave[4] is parallel to wave[2]: the real Picking_Wave.csv `locations` of each line, in file row order,
    stored as an ordinal into that SKU's observed-location list: location = locs[skuLocs[sku][ordinal]].
    skuLocs[sku] lists every location the SKU was picked from, most-picked first, so most ordinals are 0-2
    (this cut the added size by ~28% raw / ~47% gzip versus a plain index into `locs`);
  * wave[5] run-length encodes the `operator` column in file row order; the run lengths sum to the
    line count. 99% of waves have one run. Indices point into the top-level `operators` table.
  Both tables are sorted by descending line count so the frequent entries get the shortest indices.
"""
from collections import Counter, defaultdict
import csv
from datetime import datetime
import json
from pathlib import Path
import sys

root = Path(sys.argv[1])
dates = {}
wave_orders = defaultdict(lambda: defaultdict(int))
with (root / 'Customer_Order.csv').open(encoding='utf-8-sig') as f:
    rows = csv.reader(f, delimiter=';')
    next(rows)
    for row in rows:
        date = datetime.strptime(row[6], '%d/%m/%Y %H:%M').isoformat(timespec='minutes')
        w = row[7]
        dates[w] = min(date, dates.get(w, date))
        wave_orders[w][row[1]] += int(row[5])

waves = defaultdict(list)
wave_locs = defaultdict(list)
wave_ops = defaultdict(list)
skus = {}
demand = Counter()
loc_count = Counter()
op_count = Counter()
with (root / 'Picking_Wave.csv').open(encoding='utf-8-sig') as f:
    rows = csv.reader(f, delimiter=';')
    next(rows)
    for wave, ref, size, qty, loc, operator in rows:
        key = f'{ref.strip()}|{float(size):g}'
        demand[key] += int(qty)
        # Each source line requests exactly one pair in this release.
        assert int(qty) == 1
        waves[wave].append(skus.setdefault(key, len(skus)))
        loc, operator = loc.strip(), operator.strip()
        assert loc and operator, (wave, ref, size)
        wave_locs[wave].append(loc)
        wave_ops[wave].append(operator)
        loc_count[loc] += 1
        op_count[operator] += 1

locs = sorted(loc_count, key=lambda k: (-loc_count[k], k))
operators = sorted(op_count, key=lambda k: (-op_count[k], k))
loc_idx = {k: i for i, k in enumerate(locs)}
sku_loc_count = Counter()
for w, lines in waves.items():
    for sku, loc in zip(lines, wave_locs[w]):
        sku_loc_count[sku, loc_idx[loc]] += 1
sku_locs = [[] for _ in skus]
for (sku, li), n in sorted(sku_loc_count.items(), key=lambda kv: (kv[0][0], -kv[1], kv[0][1])):
    sku_locs[sku].append(li)
sku_loc_ord = [{li: o for o, li in enumerate(lst)} for lst in sku_locs]
op_idx = {k: i for i, k in enumerate(operators)}


def runs(values):
    out = []
    for v in values:
        if out and out[-1][0] == op_idx[v]:
            out[-1][1] += 1
        else:
            out.append([op_idx[v], 1])
    return out


ordered = sorted(waves, key=lambda w: (dates.get(w, '9999'), int(w)))
footwear = json.loads(Path("data/footwear.json").read_text(encoding="utf8"))
result = dict(skus=list(skus), demand=demand,
              unmappedIds=footwear["report"]["strategyIdsWithoutCoordinates"],
              pickLines=sum(demand.values()),
              waves=[[w, dates.get(w), waves[w], [[o, q] for o, q in sorted(wave_orders[w].items())],
                      [sku_loc_ord[s][loc_idx[l]] for s, l in zip(waves[w], wave_locs[w])], runs(wave_ops[w])] for w in ordered],
              waveFields=["waveId", "date", "skuIdx[]", "orders[[orderNumber,qty]]",
                          "locOrd[] (parallel to skuIdx; location = locs[skuLocs[sku][locOrd]])", "operatorRuns[[opIdx,lines]] (into operators)"],
              locs=locs,
              skuLocs=sku_locs,
              operators=operators)
print(len(skus), len(waves), len(set(waves)-dates.keys()), result['waves'][0], max(map(len,waves.values())))
print(len(locs), 'locations,', len(operators), 'operators')
Path('data/waves.json').write_text(json.dumps(result, separators=(',', ':')), encoding='utf8')
