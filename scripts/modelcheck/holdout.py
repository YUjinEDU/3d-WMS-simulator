"""Step 4 of docs/data/model-check.md: Q1 to Q4 of the real log on the 86 held-out days, with the code of measure.py
as committed. Run once; it refuses to run if its result file exists, or with uncommitted changes in scripts/modelcheck.
Data: picks.csv.zip of https://www.warehouse-science.com/book/supplement/projects/dataset3/index.html
(This data courtesy of warehouse-science.com). About 5 minutes.
Usage: python -I scripts/modelcheck/holdout.py <log folder>
       python -I scripts/modelcheck/holdout.py <log folder> --rehearse <out.json>   (explore days, same path, no checks)
"""
import json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
rehearse = '--rehearse' in sys.argv
OUT = sys.argv[sys.argv.index('--rehearse') + 1] if rehearse else os.path.join(HERE, '..', '..', 'docs', 'data', 'model-check-holdout.json')
commit = subprocess.run(['git', 'rev-parse', 'HEAD'], capture_output=True, text=True, cwd=HERE).stdout.strip()
if not rehearse:
    if os.path.exists(OUT):
        sys.exit(f'the held-out days were opened already: {os.path.normpath(OUT)}')
    dirty = subprocess.run(['git', 'status', '--porcelain', '--', HERE], capture_output=True, text=True, cwd=HERE).stdout.strip()
    if dirty:
        sys.exit('scripts/modelcheck has uncommitted changes; commit them first so the result names the code that made it')
    os.environ['MODELCHECK_HOLDOUT'] = 'once'
import measure
res = measure.main([sys.argv[1]], part='explore' if rehearse else 'holdout')
res = dict(source='warehouse-science.com Data set 3. This data courtesy of warehouse-science.com.', code=commit, **res)
open(OUT, 'w').write(json.dumps(res, indent=1, default=float) + '\n')
print('written', os.path.normpath(OUT))
