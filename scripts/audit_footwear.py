"""Read-only CSV and Matplotlib SVG cross-check. Run from the repository root."""
import csv
import json
import re
import sys
from pathlib import Path

root = Path(sys.argv[1])
data = json.loads(Path("data/footwear.json").read_text(encoding="utf8"))
locations = {l["id"]: l for l in data["locations"]}
with (root / "Storage_Location.csv").open(encoding="utf-8-sig") as stream:
    rows = list(csv.DictReader(stream))
    assert len(rows) == len(locations)
    source = {}
    for row in rows:
        loc = locations[row["originalLocation"].strip()]
        assert [float(row[k]) for k in "xy"] == [loc["x"], loc["y"]]
        source[loc["id"]] = int(row["z"])
    conflicts = [key for key,z in source.items() if locations[key]["level"] != z]
    print("Z conflicts with ID suffix:", conflicts)
    assert conflicts == ["K-23-40"]
    assert source["K-23-40"] == source["K-23-30"] == 3

for level in range(1, 5):
    svg = (root / f"Layout_Z{level}.0.svg").read_text(encoding="utf8")
    rects = re.findall(r'<path\s+d="M ([\d.]+) ([\d.]+)\s+L ([\d.]+) [\d.]+\s+L [\d.]+ ([\d.]+)\s+L [\d.]+ [\d.]+\s+z\s+"\s+clip-path=', svg)
    centers = [(0.5*(float(x)+float(u)), 0.5*(float(y)+float(v))) for x,y,u,v in rects]
    coords = [(l["x"],l["y"]) for l in locations.values() if source[l["id"]] == level]
    assert len(centers) == len(coords)
    print(f"Z{level}: {len(coords)} SVG/CSV positions, {len(set(coords))} unique")
    for axis in [0,1]:
        a = [c[axis] for c in coords]
        b = [c[axis] for c in centers]
        scale = (max(b)-min(b))/(max(a)-min(a)) * (1 if not axis else -1)
        offset = min(b) - min(v*scale for v in a)
        residual = max(abs((x-offset)/scale-y) for x,y in zip(b,a))
        print("xy"[axis], "max residual in dataset units", residual)
        assert residual < 1e-5

for name, strategy in data["strategies"].items():
    path = root / (name.title().replace("-","_") + "_Storage.csv")
    with path.open(encoding="utf-8-sig") as stream:
        reader = csv.reader(stream, delimiter="," if name == "RANDOM" else ";")
        header = next(reader)
        columns = [i for i,k in enumerate(header) if k.startswith("col_") or k.isdigit()]
        verified = set()
        for row in reader:
            key = row[0].strip()
            if key not in locations:
                continue
            cells = strategy[key]["cells"]
            assert len(cells) == len(columns) == 18
            for i,(ref,size) in zip(columns,cells):
                source, value = row[i].split(";")
                assert data["refs"][ref] == source.strip() and float(value) == size, (key, row[i], size)
            verified.add(key)
        assert verified == locations.keys()
        print(name, len(verified)*18, "cells verified")
