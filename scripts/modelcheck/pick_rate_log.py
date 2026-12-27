- A line here is a row of the log, so a whole-case pick and a loose piece count alike. Pickers: every one with a picker-day that
  passes the filter on any day (109); unit-time.md's 80 is the count it gives for the log's pickers, not recomputed here.
"""Order lines per picker-hour on the real log (docs/data/pick-rates.md): one number per picker and day.

Data: picks.csv.zip of https://www.warehouse-science.com/book/supplement/projects/dataset3/index.html in a folder of its
own (This data courtesy of warehouse-science.com). Read in place, never extracted; no number of the log is copied anywhere,
only what this script computes from it.
Usage: python -I scripts/modelcheck/pick_rate_log.py <folder> [--json out.json]   (~45 s the first time, then cached)

Fixed before the first run (2026-12-27):
- A line is one row of the log (one pick of a SKU at a place, for one order); units are its ACT_QTY. DT_START marks the
  start of a pick, so a picker-day runs from its first pick to its last; the last pick's own handling is not in it.
- A picker-day counts when the picker made at least 20 picks over at least 2 hours. Per picker-day:
    span rate   = (picks - 1) / hours from first to last pick: breaks, waiting, other work and walking in it;
    active rate = (picks - 1) / hours of the gaps of at most 10 minutes: what is left when every gap over 10 minutes (a
                  break, a wait for work, another task) is taken out; a gap over 10 minutes is far above the median gap.
- Reported over picker-days: 10th, 25th, 50th, 75th and 90th percentile, and the number of picker-days and pickers.
- This is a description of the log, not a model fit. It reads every day (part 'all', which wslog.py documents as structure only);
  the held-out days of docs/data/model-check.md were opened once, before, and no model setting is fitted to these numbers:
  docs/data/pick-rates.md only sets them beside other people's.
- A line here is a row of the log, so a whole-case pick and a loose piece count alike; the log has more pickers (109) than the
  80 of the explore days that unit-time.md reads.
"""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wslog

MIN_PICKS, MIN_HOURS, LONG_GAP = 20, 2.0, 600


def main(folder, out=None):
    d = wslog.load(folder, part='all')
    p, t, day, q = d['picker'], d['t'], d['day'], d['qty']
    key = p.astype(np.int64) * 100000 + day
    order = np.lexsort((t, key))
    p, t, day, q, key = p[order], t[order], day[order], q[order], key[order]
    cuts = np.flatnonzero(np.diff(key)) + 1
    starts = np.r_[0, cuts]
    ends = np.r_[cuts, len(key)]
    rows = []
    for a, b in zip(starts, ends):
        n = b - a
        if n < MIN_PICKS:
            continue
        tt = t[a:b]
        span = (tt[-1] - tt[0]) / 3600
        if span < MIN_HOURS:
            continue
        gaps = np.diff(tt)
        active = gaps[gaps <= LONG_GAP].sum() / 3600
        units = q[a:b][q[a:b] >= 0].sum()
        rows.append((p[a], day[a], n, span, active, (n - 1) / span, (n - 1) / active if active > 0 else np.nan, units / span))
    r = np.array(rows, dtype=float)
    pct = [10, 25, 50, 75, 90]
    res = {
        'pickerDays': len(r), 'pickers': int(len(np.unique(r[:, 0]))), 'days': int(len(np.unique(r[:, 1]))),
        'spanHours': {str(k): round(float(np.percentile(r[:, 3], k)), 2) for k in pct},
        'activeShareOfSpan': round(float(np.median(r[:, 4] / r[:, 3])), 3),
        'spanLinesPerHour': {str(k): round(float(np.percentile(r[:, 5], k)), 1) for k in pct},
        'activeLinesPerHour': {str(k): round(float(np.nanpercentile(r[:, 6], k)), 1) for k in pct},
        'spanUnitsPerHour': {str(k): round(float(np.percentile(r[:, 7], k)), 1) for k in pct},
        'medianGapSec': round(float(np.median(np.concatenate([np.diff(t[a:b]) for a, b in zip(starts, ends) if b - a > 1]))), 1),
    }
    print(json.dumps(res, indent=1))
    if out:
        with open(out, 'w') as h:
            json.dump(res, h, indent=1)


if __name__ == '__main__':
    argv = sys.argv[1:]
    out = argv[argv.index('--json') + 1] if '--json' in argv else None
    main(argv[0], out)
