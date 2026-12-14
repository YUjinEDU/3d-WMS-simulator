"""Extract the building plan from the dataset's CAD drawing into data/cad_layout.json.

The dataset ships `Full layout.dwg` (AutoCAD 2018, units = inches). Convert it to DXF first,
e.g. with LibreDWG 0.15:  dwg2dxf -y -o full.dxf "Full layout.dwg"
Then:  python -I scripts/extract_cad.py full.dxf data/cad_layout.json

The drawing holds four copies of the floor plan (one per storage level). The lower-left copy is
used. Output coordinates are metres in the plan frame (x east, y north) relative to the centre of
the rack block, so the scene can place racks (from the location data) and the shell together.
"""
import json
import sys

import ezdxf
from ezdxf import recover

IN = 0.0254
PANEL = (2700, 6000, -1700, 1700)  # lower-left plan, inches
RACK_X = (2976.0, 4748.0)          # outer uprights of the rack block (layer "32 Echelle")
LAYERS = {
    "A-N-MUR-EXT": "extWall", "A-E-MUR-EXT": "extWall", "A-N-MUR-INT": "intWall", "A-N-MUR-COMP": "intWall",
    "A-N-PORTE-EXT": "extDoor", "A-N-PORTE-INT": "intDoor", "A-N-FEN-EXT": "window", "A-N-FEN-INT": "window",
    "A-N-STRUCTURE": "structure", "37 Protection": "protection", "A-N-SYS-ESC": "stairs",
    "A-N-MOB": "furniture", "A-N-MOB-FIXE": "furniture", "A-N-APP-SAN": "sanitary",
    "A-N-POR-PLN": "dockDoor", "A-N-POR-PLF": "dockDoor",
}


def inside(x, y):
    return PANEL[0] <= x <= PANEL[1] and PANEL[2] <= y <= PANEL[3]


def main(src, dst):
    doc, _ = recover.readfile(src)
    msp = doc.modelspace()

    # rack rows: beam lines of layer "33 Poutre" come in groups of 3 per 60" double-faced rack
    beam_ys = sorted({round(e.dxf.start[1], 1) for e in msp.query('LINE[layer=="33 Poutre"]')
                      if inside(e.dxf.start[0], e.dxf.start[1]) and abs(e.dxf.start[1] - e.dxf.end[1]) < 0.5
                      and abs(e.dxf.end[0] - e.dxf.start[0]) > 10})
    racks = []
    for y in beam_ys:
        if racks and y - racks[-1][0] < 70:
            racks[-1].append(y)
        else:
            racks.append([y])
    rack_centres = [(min(g) + max(g)) / 2 for g in racks]
    ox = sum(RACK_X) / 2
    oy = (min(beam_ys) + max(beam_ys)) / 2

    def pt(x, y):
        return [round((x - ox) * IN, 3), round((y - oy) * IN, 3)]

    segs = {}
    for e in msp:
        kind = LAYERS.get(e.dxf.layer)
        if not kind:
            continue
        pts = []
        t = e.dxftype()
        if t == "LINE":
            pts = [(e.dxf.start[0], e.dxf.start[1]), (e.dxf.end[0], e.dxf.end[1])]
        elif t == "LWPOLYLINE":
            pts = [tuple(p) for p in e.get_points("xy")]
            if e.closed:
                pts.append(pts[0])
        elif t in ("ARC", "CIRCLE"):
            pts = [(p[0], p[1]) for p in e.flattening(3.0)]
        else:
            continue
        if not pts or not all(inside(x, y) for x, y in pts):
            continue
        for a, b in zip(pts, pts[1:]):
            if abs(a[0] - b[0]) + abs(a[1] - b[1]) > 0.5:
                segs.setdefault(kind, []).append(pt(*a) + pt(*b))

    out = {
        "source": "Full layout.dwg (dataset), lower-left plan copy, converted with LibreDWG dwg2dxf 0.15",
        "units": "metres; x east, y north; origin = centre of the rack block",
        "rackCentresY": [round((c - oy) * IN, 3) for c in rack_centres],
        "rackX": [round((x - ox) * IN, 3) for x in RACK_X],
        "rackDepth": 60 * IN, "faceDepth": 30 * IN, "bayPitch": 147.6 * IN,
        "beamHeights": [h * IN for h in (9, 54, 99, 174, 240)],
        "segments": segs,
    }
    # main hall rectangle from the long exterior wall runs (annexes are shorter and lie outside it)
    longw = [s for s in segs.get("extWall", []) if ((s[2] - s[0]) ** 2 + (s[3] - s[1]) ** 2) ** 0.5 > 8]
    vert = [s for s in longw if abs(s[0] - s[2]) < 0.05]
    horiz = [s for s in longw if abs(s[1] - s[3]) < 0.05]
    hall = {"west": min(s[0] for s in vert), "east": max(s[0] for s in vert),
            "south": min(s[1] for s in horiz), "north": max(s[1] for s in horiz if s[1] < 33)}
    out["hall"] = hall
    # dock doors: clusters of exterior-door geometry on the east wall
    ys = sorted(v for s in segs.get("extDoor", []) if s[0] > hall["east"] - 1.5 and s[2] > hall["east"] - 1.5
                for v in (s[1], s[3]) if hall["south"] + 1 < v < hall["north"] - 1)
    clusters = []
    for y in ys:
        if clusters and y - clusters[-1][-1] < 1.0:
            clusters[-1].append(y)
        else:
            clusters.append([y])
    out["dockDoors"] = [{"y": round((min(c) + max(c)) / 2, 2), "width": round(max(c) - min(c), 2)}
                        for c in clusters if max(c) - min(c) > 2]
    # office strip along the south wall: interior walls in the southern band
    south = [s for s in segs.get("intWall", []) if max(s[1], s[3]) < hall["south"] + 6.5]
    if south:
        out["offices"] = {"x0": min(min(s[0], s[2]) for s in south), "x1": max(max(s[0], s[2]) for s in south),
                          "y0": hall["south"], "y1": max(max(s[1], s[3]) for s in south)}
    xs = [v for s in segs.get("extWall", []) for v in (s[0], s[2])]
    ys = [v for s in segs.get("extWall", []) for v in (s[1], s[3])]
    out["extent"] = [min(xs), max(xs), min(ys), max(ys)]
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
    print(out["hall"], out["dockDoors"], out.get("offices"))
    print(len(rack_centres), "racks;", {k: len(v) for k, v in segs.items()}, "extent", out["extent"])


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
