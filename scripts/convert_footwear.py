"""
Convert the "Order Picking Dataset from a Warehouse of a Footwear Manufacturing Company"
(Mendeley Data, DOI 10.17632/pf2w725pw3.1) into one compact JSON that webpack copies to dist/ (src/core/footwearLayout.js reads it).

Usage:
    python scripts/convert_footwear.py "<dataset folder>" [data/footwear.json]

Findings baked into this conversion (verified against the raw files, README is wrong in places):
  * Location id  <zone letter>-<bay>-<level><slot>, e.g. A-14-11 = zone A, bay 14, level 1, slot 1.
    The zone letter is a rack-row family, not an aisle: from zone H upward one letter faces two
    aisles, and the right block (bays 01-10) is offset by one letter. The physical aisles are the
    LC-01..LC-17 support-point lines.
    Suffix 11..13 / 21..23 -> three slots 15 wide; 30 / 40 -> one slot 45 wide (from the dataset notebook).
    Level is taken from the suffix, NOT the z column (K-23-40 is recorded with z=3).
  * In the *_Storage.csv files the value after ';' is the SHOE SIZE, not a quantity
    (values 4..16 in half steps and 235..280). Every location holds up to 18 SKU cells,
    so there is no meaningful fill rate / stock quantity in this dataset.
  * What does vary per location: the class code of the storage strategy (ABC / XYZ) and
    how often the location was picked (Picking_Wave.csv).
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path

import pandas as pd

SLOT_W, FULL_W, DEPTH = 15, 45, 30


def load_locations(root: Path) -> pd.DataFrame:
    loc = pd.read_csv(root / "Storage_Location.csv")
    loc["id"] = loc["originalLocation"].str.strip()
    parts = loc["id"].str.split("-", expand=True)
    loc["zone"], loc["bay"], suffix = parts[0], parts[1], parts[2]
    loc["level"] = suffix.str[0].astype(int)
    loc["slot"] = suffix.str[1].astype(int)  # 0 = whole level (45 wide)
    loc["w"] = loc["slot"].map(lambda s: FULL_W if s == 0 else SLOT_W)
    return loc


def parse_support_points(root: Path):
    raw = (root / "Support_Points_Navigation.csv").read_text(encoding="utf-8-sig")
    pts = re.findall(r"\(([-\d.]+),\s*([-\d.]+),\s*[-\d.]+\);([A-Z]{2}-\d+)", raw)
    return [{"label": l, "x": float(x), "y": float(y)} for x, y, l in pts]


def read_strategy(path: Path):
    """Return (key column, code column or None, sku columns, dataframe)."""
    head = path.read_text(encoding="utf-8-sig").split("\n", 1)[0]
    sep = ";" if head.count(";") > head.count(",") else ","
    df = pd.read_csv(path, sep=sep, dtype=str, encoding="utf-8-sig")
    key = df.columns[0]
    df[key] = df[key].str.strip()
    sku_cols = [c for c in df.columns if c.startswith("col_") or c.isdigit()]
    code_cols = [c for c in df.columns if c not in sku_cols and c != key]
    return key, (code_cols[0] if code_cols else None), sku_cols, df


def main():
    root = Path(sys.argv[1])
    out = Path(sys.argv[2] if len(sys.argv) > 2 else "data/footwear.json")

    loc = load_locations(root)
    ids = set(loc["id"])

    products = pd.read_csv(root / "Product.csv", sep=";", dtype=str)
    abc = dict(zip(products["Reference"].str.strip(), products["ABCCOD"].str.strip()))

    picks_df = pd.read_csv(root / "Picking_Wave.csv", sep=";", encoding="utf-8-sig", dtype=str)
    picks_df["locations"] = picks_df["locations"].str.strip()
    pick_counts = picks_df["locations"].value_counts()
    unknown_pick_locs = sorted(set(pick_counts.index) - ids)

    strategies = {}
    skipped = {}
    ref_index = {}  # shared reference dictionary keeps the per-cell data small

    def ref_id(ref):
        if ref not in ref_index:
            ref_index[ref] = len(ref_index)
        return ref_index[ref]

    def size_value(s):
        v = float(s)
        return int(v) if v.is_integer() else v

    for name, fname in [("RANDOM", "Random_Storage.csv"), ("CLASS-BASED", "Class_Based_Storage.csv"),
                        ("DEDICATED", "Dedicated_Storage.csv"), ("HYBRID", "Hybrid_Storage.csv")]:
        key, code_col, sku_cols, df = read_strategy(root / fname)
        df = df[df[key].isin(ids)]
        skipped[name] = int((~read_strategy(root / fname)[3].iloc[:, 0].str.strip().isin(ids)).sum())
        rows = {}
        for _, r in df.iterrows():
            cells = [c for c in r[sku_cols] if isinstance(c, str) and ";" in c]
            refs = [c.split(";")[0].strip() for c in cells]
            if code_col:
                code = str(r[code_col]).strip()
            else:  # Random has no location class: use the majority product ABC class of its SKUs
                classes = Counter(abc.get(ref, "?") for ref in refs)
                code = classes.most_common(1)[0][0] if classes else "?"
            # every "Reference;Size" cell in column order (col_1..18) -> [ref index, size]
            rows[r[key]] = {"code": code,
                            "cells": [[ref_id(c.split(";")[0].strip()), size_value(c.split(";")[1])] for c in cells]}
        strategies[name] = rows

    locations = [
        {"id": r.id, "zone": r.zone, "bay": r.bay, "level": int(r.level), "slot": int(r.slot),
         "x": int(r.x), "y": int(r.y), "w": int(r.w), "picks": int(pick_counts.get(r.id, 0))}
        for r in loc.itertuples()
    ]

    data = {
        "source": "Order Picking Dataset from a Warehouse of a Footwear Manufacturing Company, "
                  "Mendeley Data, DOI 10.17632/pf2w725pw3.1",
        "depth": DEPTH,
        "supportPoints": parse_support_points(root),
        "locations": locations,
        "strategies": strategies,
        "refs": [ref for ref, _ in sorted(ref_index.items(), key=lambda kv: kv[1])],
        "report": {
            "locations": len(locations),
            "pickLines": int(len(picks_df)),
            "pickLocationsWithoutCoordinates": unknown_pick_locs,
            "strategyIdsWithoutCoordinates": skipped,
        },
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {out} ({out.stat().st_size // 1024} KB)")
    print(json.dumps(data["report"], indent=1))
    print("support points:", len(data["supportPoints"]))
    for name, rows in strategies.items():
        print(name, Counter(v["code"] for v in rows.values()).most_common())


if __name__ == "__main__":
    main()
