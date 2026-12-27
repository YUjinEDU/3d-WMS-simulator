"""Part B of the pilot: the extra seconds a pick takes when somebody else works in the aisle, on the block floor with tote
pickers, by aisle width and crew, computed by measure.py's own model side (sim_part: Q3 'same aisle', Q3b entering an
occupied aisle, the engine's own waiting for pickers, the null crew). The real warehouse's numbers beside them are
docs/data/model-check.md's (log, explore days): +1.7 s (same aisle) and -1.1 s (entering an occupied aisle).
Needs no outside data. Runs: node scripts/modelcheck/tote_runs.js --out <folder>.
Usage: python -I scripts/modelcheck/tote_crowding.py <folder> [--json out.json]
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import measure

LOG = {'same aisle, extra s': 1.7, 'entering occupied aisle, extra s': -1.1}


def main(argv):
    folder = argv[0]
    out = {'log (model-check.md, explore days)': LOG, 'widths': {}}
    for name in sorted(os.listdir(folder)):
        d = os.path.join(folder, name)
        if not (name.startswith('w') and os.path.isdir(d)):
            continue
        res = measure.sim_part(d)
        rows = {}
        for crew, r in res.items():
            q3, q3b = r['Q3'], r['Q3b']
            same = q3['same aisle']
            row = dict(runs=r.get('runs'), steps=r.get('steps'), shareWithCompany=same['share'],
                       sameAisleExtraSec=[same['extraSec'], same['extraSecLo'], same['extraSecHi']], sameAisleE=[same['E'], same['lo'], same['hi']],
                       meanAloneSec=same['meanAloneSec'],
                       enteringExtraSec=[q3b['destination']['extraSec'], q3b['destination']['extraSecLo'], q3b['destination']['extraSecHi']])
            if 'engine wait for pickers' in q3:
                w = q3['engine wait for pickers']
                row['engineWaitForPickersSec'] = [w['extraSec'], w['lo'], w['hi']]
            rows[crew] = row
        out['widths'][name[1:] + ' m'] = rows
    text = json.dumps(out, indent=1, default=float)
    if '--json' in argv:
        open(argv[argv.index('--json') + 1], 'w').write(text)
    for w, rows in out['widths'].items():
        null = rows.get('null crew')
        for crew, r in rows.items():
            # model-check.md Q3c: the null crew (eight 1-picker runs laid over each other) is chance for a crew of eight
            if null and crew == 'crew 8' and null['shareWithCompany']:
                r['againstChance'] = r['shareWithCompany'] / null['shareWithCompany']
            print(f"{w:>6} {crew:>9}: same aisle {r['sameAisleExtraSec'][0]:+6.2f} s ({r['sameAisleExtraSec'][1]:+.2f} to {r['sameAisleExtraSec'][2]:+.2f}), "
                  f"entering {r['enteringExtraSec'][0]:+6.2f} s ({r['enteringExtraSec'][1]:+.2f} to {r['enteringExtraSec'][2]:+.2f}), company {100 * r['shareWithCompany']:.1f} % of steps"
                  + (f" ({r['againstChance']:.2f} of chance)" if 'againstChance' in r else '') + f", alone {r['meanAloneSec']} s"
                  + (f", engine wait {r['engineWaitForPickersSec'][0]:+.2f} s" if 'engineWaitForPickersSec' in r else ''))
    print(f"log: same aisle {LOG['same aisle, extra s']:+.1f} s, entering {LOG['entering occupied aisle, extra s']:+.1f} s")


if __name__ == '__main__':
    main(sys.argv[1:])
