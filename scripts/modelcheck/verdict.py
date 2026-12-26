"""Verdicts of docs/data/model-check.md, by the rules written there before the held-out days were opened.
Reads the aggregates only (no pick data): the model and explore results of measure.py and the log results of holdout.py.
Usage: python -I scripts/modelcheck/verdict.py docs/data/model-check-explore.json docs/data/model-check-holdout.json
(Log: warehouse-science.com Data set 3. This data courtesy of warehouse-science.com.)
"""
import json, math, sys
sys.stdout.reconfigure(encoding="utf-8")

CREW = 'crew 8'


def ratio_rule(m, l, agree, weak):
    r = m / l
    return r, 'agreement' if agree[0] <= r <= agree[1] else 'weak agreement' if weak[0] <= r <= weak[1] else 'disagreement'


def spread_rule(m, l):
    return ratio_rule(m, l, (0.85, 1.15), (0.65, 1.35))


def band_rule(x, band):
    if band[0] <= x <= band[1]:
        return 'agreement'
    return 'weak agreement' if band[0] / 2 <= x <= band[1] * 2 else 'disagreement'


def effect_rule(model, log, placebo=None):
    """Q3 rule. placebo: mean of the same-day placebos; if at least half of E, compare E minus it."""
    e, lo, hi = log['E'], log['lo'], log['hi']
    note = ''
    if placebo is not None and e > 0 and placebo >= e / 2:
        e, lo, hi = e - placebo, lo - placebo, hi - placebo
        note = ' (log called confounded: E minus same-day placebo)'
    me, mhi = model['E'], model['hi']
    if lo <= 0 <= hi:
        return ('agreement' if mhi <= hi else 'disagreement') + note
    if lo <= me <= hi or abs(me - e) <= 0.3 * abs(e):
        return 'agreement' + note
    if me * e > 0 and 0.5 <= me / e <= 2:
        return 'weak agreement' + note
    return 'disagreement' + note


def pct(x):
    return f'{100 * x:+.1f}%'


def main(explore_path, holdout_path):
    ex, ho = json.load(open(explore_path)), json.load(open(holdout_path))
    L, M, N = ho['log'], ex['model'][CREW], ex['model']['null crew']
    rows = []
    # Q1, both readings of a bay; the weaker verdict counts
    order = ['disagreement', 'weak agreement', 'agreement']
    va, vb = band_rule(M['Q1']['secPerMetre'], L['Q1']['secPerMetreBand']), band_rule(M['Q1']['secPerMetre'], L['Q1']['secPerMetreBandFacing'])
    rows.append(('Q1 walking, s per metre', f"{L['Q1']['secPerMetreBand'][0]}–{L['Q1']['secPerMetreBand'][1]} (A) / {L['Q1']['secPerMetreBandFacing'][0]}–{L['Q1']['secPerMetreBandFacing'][1]} (B)",
                 f"{M['Q1']['secPerMetre']}", f'A: {va}; B: {vb}', min(va, vb, key=order.index)))
    r, v = ratio_rule(M['Q1']['nextAisleRatio'], L['Q1']['nextAisleRatio'], (0.67, 1.5), (0.5, 2))
    rows.append(('Q1b next aisle / near step', L['Q1']['nextAisleRatio'], M['Q1']['nextAisleRatio'], f'model/log {r:.2f}', v))
    for k, name in [('p10_p50', 'Q2a p10/p50'), ('p90_p50', 'Q2a p90/p50')]:
        r, v = spread_rule(M['Q2']['within'][k], L['Q2']['withinSmallQty'][k])
        rows.append((name, L['Q2']['withinSmallQty'][k], M['Q2']['within'][k], f'model/log {r:.2f}', v))
    for k, name in [('betweenPeople', 'Q2b between people'), ('betweenTrips', 'Q2c between trips')]:
        r, v = spread_rule(M['Q2'][k]['p75_p25'], L['Q2'][k]['p75_p25'])
        rows.append((name, L['Q2'][k]['p75_p25'], M['Q2'][k]['p75_p25'], f'model/log {r:.2f}', v))
    sd = L['Q3sameDayPlacebo']
    for k, name in [('same aisle', 'Q3 same aisle'), ('near', 'Q3 within a few bays')]:
        key = 'sameAisle' if k == 'same aisle' else 'near'
        plac = (sd['+45 min'][key]['E'] + sd['-45 min'][key]['E']) / 2
        lg, md = L['Q3'][k], M['Q3'][k]
        rows.append((name, f"{pct(lg['E'])} ({pct(lg['lo'])} to {pct(lg['hi'])}); {lg['extraSec']:+.1f} s",
                     f"{pct(md['E'])} ({pct(md['lo'])} to {pct(md['hi'])}); {md['extraSec']:+.1f} s", f'same-day placebo {pct(plac)}', effect_rule(md, lg, plac)))
    lg, md = L['Q3b']['destination'], M['Q3b']['destination']
    rows.append(('Q3b entering an occupied aisle', f"{pct(lg['E'])} ({pct(lg['lo'])} to {pct(lg['hi'])}); {lg['extraSec']:+.1f} s",
                 f"{pct(md['E'])} ({pct(md['lo'])} to {pct(md['hi'])}); {md['extraSec']:+.1f} s", '', effect_rule(md, lg)))
    lr = L['Q3']['same aisle']['share'] / L['Q3placebo']['same aisle']['share']
    mr = M['Q3']['same aisle']['share'] / N['Q3']['same aisle']['share']
    r, v = ratio_rule(mr, lr, (0.67, 1.5), (0.5, 2))
    rows.append(('Q3c sharing an aisle, against chance', f"{L['Q3']['same aisle']['share']:.1%} / {L['Q3placebo']['same aisle']['share']:.1%} = {lr:.2f}",
                 f"{M['Q3']['same aisle']['share']:.1%} / {N['Q3']['same aisle']['share']:.1%} = {mr:.2f}", f'model/log {r:.2f}', v))
    # method checks
    checks = []
    for k in ('same aisle', 'near'):
        lim = max(0.02, abs(L['Q3'][k]['E']) / 3)
        checks.append((f'log placebo, next day ({k})', L['Q3placebo'][k]['E'], lim))
        checks.append((f'model null crew ({k})', N['Q3'][k]['E'], lim))
    lim = max(0.02, abs(L['Q3b']['destination']['E']) / 3)
    checks.append(('log placebo, next day (entering)', L['Q3bPlacebo']['destination']['E'], lim))
    checks.append(('model null crew (entering)', N['Q3b']['destination']['E'], lim))
    print(f"| Quantity | Log ({ho['part']} days) | Model ({CREW}) | | Verdict |")
    print('|---|---|---|---|---|')
    for q in rows:
        print('| ' + ' | '.join(str(x) for x in q) + ' |')
    print()
    print('| Method check | E | limit | passes |')
    print('|---|---:|---:|---|')
    for name, e, lim in checks:
        print(f'| {name} | {pct(e)} | {pct(lim)} | {"yes" if abs(e) < lim else "no"} |')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
