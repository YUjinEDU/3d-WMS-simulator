"""Run from the repo root with the read-only dataset directory as argument."""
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
skus = {}
demand = Counter()
with (root / 'Picking_Wave.csv').open(encoding='utf-8-sig') as f:
    rows = csv.reader(f, delimiter=';')
    next(rows)
    for wave, ref, size, qty, loc, operator in rows:
        key = f'{ref.strip()}|{float(size):g}'
        demand[key] += int(qty)
        # Each source line requests exactly one pair in this release.
        assert int(qty) == 1
        waves[wave].append(skus.setdefault(key, len(skus)))

ordered = sorted(waves, key=lambda w: (dates.get(w, '9999'), int(w)))
footwear = json.loads(Path("data/footwear.json").read_text(encoding="utf8"))
result = dict(skus=list(skus), demand=demand,
              unmappedIds=footwear["report"]["strategyIdsWithoutCoordinates"],
              pickLines=sum(demand.values()),
              waves=[[w, dates.get(w), waves[w], [[o, q] for o, q in sorted(wave_orders[w].items())]] for w in ordered])
print(len(skus), len(waves), len(set(waves)-dates.keys()), result['waves'][0], max(map(len,waves.values())))
Path('data/waves.json').write_text(json.dumps(result, separators=(',', ':')), encoding='utf8')
