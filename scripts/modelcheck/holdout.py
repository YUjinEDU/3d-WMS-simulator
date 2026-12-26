"""Step 4 of docs/data/model-check.md: Q1 to Q4 of the real log on the 86 held-out days, with the code of measure.py
as it stood when the page's explore results were committed. Run once; it refuses to run if its result file exists.
Data: picks.csv.zip of https://www.warehouse-science.com/book/supplement/projects/dataset3/index.html
(This data courtesy of warehouse-science.com). About 2 minutes.
Usage: python -I scripts/modelcheck/holdout.py <log folder>
"""
import json, os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'docs', 'data', 'model-check-holdout.json')
if os.path.exists(OUT):
    sys.exit(f'the held-out days were opened already: {os.path.normpath(OUT)}')
commit = subprocess.run(['git', 'rev-parse', 'HEAD'], capture_output=True, text=True, cwd=HERE).stdout.strip()
dirty = subprocess.run(['git', 'status', '--porcelain', '--', HERE], capture_output=True, text=True, cwd=HERE).stdout.strip()
if dirty:
    sys.exit('scripts/modelcheck has uncommitted changes; commit them first so the result names the code that made it')
os.environ['MODELCHECK_HOLDOUT'] = 'once'
import measure
res = measure.main([sys.argv[1]], part='holdout')
res = dict(source='warehouse-science.com Data set 3. This data courtesy of warehouse-science.com.', code=commit, **res)
open(OUT, 'w').write(json.dumps(res, indent=1, default=float) + '\n')
print('written', os.path.normpath(OUT))
