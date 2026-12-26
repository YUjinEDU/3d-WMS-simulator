"""Recomputes the overlap of the two searches (and the capture-recapture estimate) from docs/data/public-datasets.csv.

  python scripts/data/catalogue_overlap.py [path-to-csv]

Columns used: found_by (A, B, A+B, R3 = found in round 4, R4 = found in round 5), kind, dup_of, access and the four content fields.
Rules (the same for every stratum):
  dataset  a row with an empty dup_of (a duplicate row points at the row it repeats) and kind other than GROUP (a row that
           lists names looked at and set aside)
  open     access starts with "open" and does not mention a login, payment, approval, e-mail, embargo, challenge or membership
  on topic one of orders_sku_lines, sku_locations, layout is yes/partial, or pick_log is not "no" and not a robot log
  A sample = found_by A or A+B; B sample = found_by B or A+B; R3 and R4 rows are not in either sample
Estimate: Chapman's form of Lincoln-Petersen, (nA+1)(nB+1)/(m+1) - 1. It assumes the two searches are independent and that
every dataset in the stratum is equally likely to be found; neither holds here (both used the same indexes and warehouse
words), so it is a floor, and the later-rounds count shows by how much.
"""
import csv
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "docs/data/public-datasets.csv"
rows = list(csv.DictReader(open(path, encoding="utf-8")))


def yes(s):
    s = (s or "").lower()
    return s.startswith(("yes", "partial", "claims", "parameters")) or "yes" in s[:12]


def is_open(s):
    s = (s or "").lower()
    bad = ("login", "paid", "gated", "approval", "email", "e-mail", "embargo", "blocked", "membership", "registration", "cloudflare", "captcha", "inform")
    return s.startswith("open") and not any(w in s for w in bad)


def on_topic(r):
    pl = (r["pick_log"] or "").lower()
    return yes(r["orders_sku_lines"]) or yes(r["sku_locations"]) or yes(r["layout"]) or (pl != "" and not pl.startswith("no") and "robot" not in pl)


def estimate(pop, label):
    a = [r for r in pop if r["found_by"] in ("A", "A+B")]
    b = [r for r in pop if r["found_by"] in ("B", "A+B")]
    m = [r for r in pop if r["found_by"] == "A+B"]
    union = len(a) + len(b) - len(m)
    n_hat = (len(a) + 1) * (len(b) + 1) / (len(m) + 1) - 1
    later = sum(1 for r in pop if r["found_by"] in ("R3", "R4"))
    print(f"{label:34s} A={len(a):3d} B={len(b):3d} both={len(m):3d} union={union:3d} estimate={n_hat:5.0f} "
          f"unseen-by-both={max(0, n_hat - union):3.0f} found-only-in-later-rounds={later}")


ds = [r for r in rows if not r["dup_of"] and r["kind"] != "GROUP"]
print(f"rows {len(rows)}, duplicate rows {sum(1 for r in rows if r['dup_of'])}, group rows (names set aside, not datasets) {sum(1 for r in rows if r['kind'] == 'GROUP')}, datasets {len(ds)}")
for fb in ("A", "B", "A+B", "R3", "R4"):
    print(f"  found_by {fb}: {sum(1 for r in ds if r['found_by'] == fb)} datasets")
base = [r for r in ds if is_open(r["access"])]
estimate([r for r in base if on_topic(r)], "open, on topic, all kinds")
estimate([r for r in base if r["kind"] in ("REAL-ORDERS", "REAL-PICKLOG", "REAL-LAYOUT", "REAL-DERIVED")], "open, real orders / pick log / layout")
estimate([r for r in base if r["kind"] == "SYNTHETIC" and on_topic(r)], "open, synthetic or benchmark")
real_gated = [r for r in ds if r["kind"] in ("REAL-ORDERS", "REAL-PICKLOG", "REAL-LAYOUT", "REAL-DERIVED") and not is_open(r["access"])]
print(f"real orders / pick log / layout behind a login, payment, approval or challenge: {len(real_gated)} "
      f"(found by A or B: {sum(1 for r in real_gated if r['found_by'] in ('A', 'B', 'A+B'))}, round 4: {sum(1 for r in real_gated if r['found_by'] == 'R3')}, round 5: {sum(1 for r in real_gated if r['found_by'] == 'R4')})")
