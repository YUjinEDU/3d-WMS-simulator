"""Loader for warehouse-science.com Data set 3 (picks.csv.zip). This data courtesy of warehouse-science.com.

Get the data: download picks.csv.zip (and SKUs.csv.zip) from
https://www.warehouse-science.com/book/supplement/projects/dataset3/index.html into a folder of its own, and pass that
folder (or the zip) as the first argument of any script in scripts/modelcheck/. The zip is read in place, never extracted.
Run with python -I. The first run parses the CSV (~45 s) and caches arrays in the system temp folder.
"""
import csv, hashlib, io, os, tempfile, zipfile
from datetime import datetime
import numpy as np


def zip_path(arg):
    return arg if arg.endswith('.zip') else os.path.join(arg, 'picks.csv.zip')


def _qty(tokens):
    """ACT_QTY and REQ_QTY; a value over 999 was written with a thousands comma, which splits it into two fields."""
    if len(tokens) == 2:
        return tokens
    if len(tokens) == 4:
        return [tokens[0] + tokens[1], tokens[2] + tokens[3]]
    if len(tokens) == 3:  # one of the two has a comma; the part after a comma has exactly three digits
        if len(tokens[1]) == 3 and len(tokens[2]) != 3:
            return [tokens[0] + tokens[1], tokens[2]]
        if len(tokens[2]) == 3 and len(tokens[1]) != 3:
            return [tokens[0], tokens[1] + tokens[2]]
    return ['-1', '-1']


def _parse(path):
    z = zipfile.ZipFile(path)
    cols = {k: [] for k in ('picker', 't', 'loc', 'order', 'otype', 'qty', 'req', 'to_loc', 'sku')}
    ids = {k: {} for k in ('picker', 'otype', 'to_loc', 'sku')}
    epoch = datetime(2017, 1, 1)
    headers = badtime = 0
    with z.open('picks.csv') as h:
        for row in csv.reader(io.TextIOWrapper(h, 'utf-8', errors='replace')):
            if row[1] == 'DT_START':
                headers += 1
                continue
            try:
                dt = datetime.strptime(row[1], '%m/%d/%Y %I:%M:%S %p')
            except ValueError:
                badtime += 1
                continue
            q = _qty(row[7:])
            cols['picker'].append(ids['picker'].setdefault(row[0], len(ids['picker'])))
            cols['t'].append(int((dt - epoch).total_seconds()))
            cols['loc'].append(row[3])
            cols['to_loc'].append(ids['to_loc'].setdefault(row[4], len(ids['to_loc'])))
            cols['order'].append(int(row[5]) if row[5].isdigit() else -1)
            cols['otype'].append(ids['otype'].setdefault(row[6], len(ids['otype'])))
            cols['qty'].append(int(q[0]) if q[0].isdigit() else -1)
            cols['req'].append(int(q[1]) if q[1].isdigit() else -1)
            cols['sku'].append(ids['sku'].setdefault(row[2], len(ids['sku'])))
    out = {k: np.array(v) for k, v in cols.items()}
    out['loc'] = np.array(cols['loc'], dtype='U8')
    for k in ids:
        out['names_' + k] = np.array([n for n, _ in sorted(ids[k].items(), key=lambda kv: kv[1])], dtype=object)
    out['meta'] = np.array([headers, badtime])
    return out


def load(arg, part='explore'):
    """Dict of numpy arrays, one entry per pick row, sorted by picker then time. Adds day, sec and location parts.
    part: 'explore' (default), 'holdout' (only scripts/modelcheck/holdout.py may ask for it) or 'all' (structure only)."""
    path = zip_path(arg)
    st = os.stat(path)
    key = hashlib.sha1(f'{os.path.abspath(path)}|{st.st_size}|{st.st_mtime}|v2'.encode()).hexdigest()[:12]
    cache = os.path.join(tempfile.gettempdir(), f'wslog3_{key}.npz')
    if os.path.exists(cache):
        z = np.load(cache, allow_pickle=True)
        d = {k: z[k] for k in z.files}
    else:
        d = _parse(path)
        np.savez(cache, **d)
    idx = np.lexsort((d['t'], d['picker']))
    for k in ('picker', 't', 'loc', 'order', 'otype', 'qty', 'req', 'to_loc', 'sku'):
        d[k] = d[k][idx]
    d['day'] = (d['t'] // 86400).astype(np.int32)
    d['sec'] = (d['t'] % 86400).astype(np.int32)
    if part != 'all':
        explore, holdout = split_days(d['day'])
        keep = np.isin(d['day'], np.array(sorted(explore if part == 'explore' else holdout)))
        for k in ('picker', 't', 'loc', 'order', 'otype', 'qty', 'req', 'to_loc', 'sku', 'day', 'sec'):
            d[k] = d[k][keep]
    d['part'] = part
    loc = d['loc']
    # Location code (step 1 of docs/data/model-check.md): two digits aisle, two digits bay, level, place. In aisle and
    # bay a 0 as second digit means 10 (bays go ..38, 39, 30, 41..; aisles ..38, 39, 30, 41..). Codes that do not read
    # this way (the N area, letters, other lengths) get aisle -1 and are left out of distance and crowding measures.
    def ten(two):
        return int(two[0]) * 10 + (10 if two[1] == '0' else int(two[1]))
    ai, ba = [], []
    for s in loc.tolist():
        ok = len(s) == 6 and s[:4].isdigit()
        ai.append(ten(s[:2]) if ok else -1)
        ba.append(ten(s[2:4]) if ok else -1)
    d['aisle'] = np.array(ai)
    d['bay'] = np.array(ba)
    d['level'] = np.array([s[4:5] for s in loc.tolist()])
    d['place'] = np.array([s[5:6] for s in loc.tolist()])
    d['raw_aisle'] = np.array([int(s[:2]) if s[:2].isdigit() else -1 for s in loc.tolist()])
    d['raw_bay'] = np.array([int(s[2:4]) if s[2:4].isdigit() else -1 for s in loc.tolist()])
    return d


def split_days(days):
    """Fixed before any comparison: unique days sorted; index % 3 == 0 is EXPLORE, the rest HOLDOUT."""
    u = np.unique(days)
    return set(u[0::3].tolist()), set(np.setdiff1d(u, u[0::3]).tolist())
