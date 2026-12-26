"""Shape of an order or pick file, with fixed definitions, for docs/data/public-datasets.md.

Usage (untrusted file: run with -I, pass the path as an argument, keep this script outside the data folder):
  python -I scripts/data/order_file_stats.py FILE --order COL --sku COL [--qty COL] [--time COL --timefmt FMT]
         [--worker COL] [--loc COL] [--sheet N] [--negative-qty-only] [--drop-returns] [--drop-nonproduct] [--encoding E] [--delimiter D]

Definitions (the same for every file):
  line      one data row that survives the filters
  order     distinct value of --order
  day       calendar date of --time as written in the file (no time zone shift); without --time there is no day
  top10 / top1pct / top20pct   share of ALL lines (not units) held by the 10 busiest SKUs / the busiest 1 % / the busiest 20 % of SKUs
  gap       seconds between two consecutive picks of the same worker on the same day (needs --worker and a clock time)
Filters: --drop-returns drops rows whose order id starts with C or whose quantity is <= 0;
         --drop-nonproduct drops rows whose SKU does not start with 5 digits (UCI fee and postage codes: POST, DOT, M, ...).
Reads CSV or the first sheet of an XLSX (standard library only). Prints one JSON object.
"""
import argparse, csv, datetime, json, re, statistics, sys, zipfile
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def col_index(ref):
    n = 0
    for ch in re.match(r"[A-Z]+", ref).group(0):
        n = n * 26 + ord(ch) - 64
    return n - 1


def read_xlsx(path, sheet):
    z = zipfile.ZipFile(path)
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.parse(z.open("xl/sharedStrings.xml")).getroot().findall("m:si", NS):
            shared.append("".join(t.text or "" for t in si.iter("{%s}t" % NS["m"])))
    name = "xl/worksheets/sheet%d.xml" % sheet
    header = None
    for _, el in ET.iterparse(z.open(name), events=("end",)):
        if el.tag != "{%s}row" % NS["m"]:
            continue
        row = {}
        for c in el.findall("m:c", NS):
            v = c.find("m:v", NS)
            t = c.get("t")
            if t == "inlineStr":
                val = "".join(x.text or "" for x in c.iter("{%s}t" % NS["m"]))
            elif v is None:
                continue
            elif t == "s":
                val = shared[int(v.text)]
            else:
                val = v.text
            row[col_index(c.get("r"))] = val
        el.clear()
        if header is None:
            header = [row.get(i, "") for i in range(max(row) + 1)]
            continue
        yield {header[i]: row.get(i, "") for i in range(len(header))}


def read_csv(path, encoding, delimiter):
    with open(path, encoding=encoding, newline="") as f:
        yield from csv.DictReader(f, delimiter=delimiter)


def parse_time(s, fmt):
    s = (s or "").strip()
    if not s:
        return None
    if re.fullmatch(r"\d+(\.\d+)?", s) and float(s) > 20000:  # Excel serial day
        return datetime.datetime(1899, 12, 30) + datetime.timedelta(days=float(s))
    for f in ([fmt] if fmt else []) + ["%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"]:
        try:
            return datetime.datetime.strptime(s, f)
        except ValueError:
            continue
    raise ValueError("time not understood: %r" % s)


def pct(v, p):
    v = sorted(v)
    return v[min(len(v) - 1, int(p * len(v)))]


def summ(v):
    if not v:
        return None
    return {"min": min(v), "median": statistics.median(v), "mean": round(statistics.fmean(v), 2), "p90": pct(v, 0.9), "max": max(v)}


def main():
    a = argparse.ArgumentParser()
    a.add_argument("file")
    a.add_argument("--order", required=True)
    a.add_argument("--sku", required=True)
    a.add_argument("--qty")
    a.add_argument("--sku2", help="second column joined to --sku (footwear: Reference + Size)")
    a.add_argument("--time")
    a.add_argument("--timefmt")
    a.add_argument("--worker")
    a.add_argument("--loc")
    a.add_argument("--sheet", type=int, default=1)
    a.add_argument("--encoding", default="utf-8-sig")
    a.add_argument("--delimiter", default=",")
    a.add_argument("--drop-returns", action="store_true")
    a.add_argument("--drop-nonproduct", action="store_true")
    a.add_argument("--day", help="keep only this date (YYYY-MM-DD)")
    a.add_argument("--negative-qty-only", action="store_true", help="keep only rows with quantity < 0 (DaRA: the rack side of a pick)")
    o = a.parse_args()

    rows = read_xlsx(o.file, o.sheet) if o.file.lower().endswith(".xlsx") else read_csv(o.file, o.encoding, o.delimiter)
    n_in = dropped_ret = dropped_np = malformed = 0
    lines = []  # (order, sku, qty, datetime|None, worker, loc)
    for r in rows:
        n_in += 1
        order, sku = str(r[o.order]).strip(), str(r[o.sku]).strip() + ("|" + str(r[o.sku2]).strip() if o.sku2 else "")
        try:
            qty = float(r[o.qty]) if o.qty and str(r[o.qty]).strip() != "" else 1.0
        except ValueError:
            malformed += 1  # e.g. a repeated header row
            continue
        if o.negative_qty_only and qty >= 0:
            continue
        if o.drop_returns and (order.upper().startswith("C") or qty <= 0):
            dropped_ret += 1
            continue
        if o.drop_nonproduct and not re.match(r"\d{5}", sku):
            dropped_np += 1
            continue
        t = parse_time(r[o.time], o.timefmt) if o.time else None
        if o.day and (t is None or t.date().isoformat() != o.day):
            continue
        lines.append((order, sku, qty, t, r[o.worker].strip() if o.worker else None, r[o.loc].strip() if o.loc else None))

    out = {"file": o.file.replace("\\", "/").split("/")[-1], "rows_read": n_in, "dropped_returns": dropped_ret, "dropped_nonproduct": dropped_np, "malformed_rows": malformed, "lines": len(lines)}
    orders = defaultdict(list)
    skus = Counter()
    for l in lines:
        orders[l[0]].append(l)
        skus[l[1]] += 1
    out["orders"] = len(orders)
    out["skus"] = len(skus)
    out["lines_per_order"] = summ([len(v) for v in orders.values()])
    out["single_line_orders_pct"] = round(100 * sum(1 for v in orders.values() if len(v) == 1) / max(1, len(orders)), 1)
    out["units_per_line"] = summ([l[2] for l in lines])
    out["units_total"] = sum(l[2] for l in lines)
    tot = sum(skus.values())
    srt = sorted(skus.values(), reverse=True)
    out["top10_sku_share_of_lines_pct"] = round(100 * sum(srt[:10]) / max(1, tot), 1)
    k = max(1, len(srt) // 100)
    out["top1pct_sku_share_of_lines_pct"] = round(100 * sum(srt[:k]) / max(1, tot), 1)
    k20 = max(1, round(len(srt) * 0.2))
    out["top20pct_sku_share_of_lines_pct"] = round(100 * sum(srt[:k20]) / max(1, tot), 1)
    out["skus_for_80pct_of_lines"] = next((i + 1 for i in range(len(srt)) if sum(srt[:i + 1]) >= 0.8 * tot), None)
    if o.time:
        days = defaultdict(list)
        for l in lines:
            if l[3]:
                days[l[3].date()].append(l)
        d_lines = [len(v) for v in days.values()]
        d_orders = [len({x[0] for x in v}) for v in days.values()]
        d_units = [sum(x[2] for x in v) for v in days.values()]
        d_skus = [len({x[1] for x in v}) for v in days.values()]
        out["period"] = [min(days).isoformat(), max(days).isoformat()]
        out["days_with_lines"] = len(days)
        out["lines_per_day"] = summ(d_lines)
        out["orders_per_day"] = summ(d_orders)
        out["units_per_day"] = summ(d_units)
        out["skus_per_day"] = summ(d_skus)
        ts = [l[3] for l in lines if l[3]]
        out["has_clock_time"] = len({(t.hour, t.minute) for t in ts}) > 1
        out["clock_hours_seen"] = sorted({t.hour for t in ts})[:1] + sorted({t.hour for t in ts})[-1:] if ts else None
        wd = Counter(t.weekday() for t in ts)
        out["lines_by_weekday_mon0"] = [wd.get(i, 0) for i in range(7)]
    if o.worker:
        w = defaultdict(list)
        for l in lines:
            w[(l[3].date() if l[3] else None, l[4])].append(l)
        per_day = defaultdict(set)
        for (d, wk) in w:
            per_day[d].add(wk)
        out["workers_total"] = len({l[4] for l in lines})
        out["workers_per_day"] = summ([len(s) for s in per_day.values()])
        out["lines_per_worker_day"] = summ([len(v) for v in w.values()])
        gaps = []
        for v in w.values():
            tt = sorted(x[3] for x in v if x[3])
            gaps += [(b - a).total_seconds() for a, b in zip(tt, tt[1:])]
        out["gap_seconds"] = summ([g for g in gaps if g >= 0])
        out["days_with_at_most_8_workers"] = sum(1 for s in per_day.values() if len(s) <= 8)
        out["days_with_at_most_12_workers"] = sum(1 for s in per_day.values() if len(s) <= 12)
    if o.loc:
        locs = defaultdict(set)
        for l in lines:
            locs[l[1]].add(l[5])
        out["locations_distinct"] = len({l[5] for l in lines})
        out["skus_with_one_location_pct"] = round(100 * sum(1 for v in locs.values() if len(v) == 1) / max(1, len(locs)), 1)
    json.dump(out, sys.stdout, indent=1, default=str)
    print()


if __name__ == "__main__":
    main()
