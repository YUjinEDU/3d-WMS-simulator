"""Plain facts about the log quoted in docs/data/model-check.md (all days; structure only, no comparison quantity).
Usage: python -I scripts/modelcheck/facts.py <folder with picks.csv.zip>   (~10 s once cached)
Data: https://www.warehouse-science.com/book/supplement/projects/dataset3/index.html (This data courtesy of warehouse-science.com)."""
import collections, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wslog

d = wslog.load(sys.argv[1], 'all')
days = np.unique(d['day'])
print('rows', len(d['t']), 'days', len(days), 'first', days.min(), 'last', days.max(), '(days since 2017-01-01)')
print('picker ids', len(np.unique(d['picker'])), 'orders', len(np.unique(d['order'])), 'locations', len(np.unique(d['loc'])))
per_day = np.array([len(np.unique(d['picker'][d['day'] == x])) for x in days])
print('pickers per day: median', np.median(per_day), 'p10', np.percentile(per_day, 10), 'p90', np.percentile(per_day, 90),
      'middle day', per_day[len(days) // 2], 'lines that day', int((d['day'] == days[len(days) // 2]).sum()))
A = d['aisle']
print('readable aisles', len(np.unique(A[A >= 0])), 'readable share', round((A >= 0).mean(), 3))
raw = collections.Counter(s[:2] for s in d['loc'].tolist())
print('aisle codes 10 20 30 40 50:', {k: raw.get(k, 0) for k in ['10', '20', '30', '40', '50']})
