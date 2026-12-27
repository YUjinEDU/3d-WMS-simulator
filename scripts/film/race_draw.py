"""The race film, part 2: draws the traces of race_trace.js (one day, three crews, the same engine as the people answer).

  python -I scripts/film/race_draw.py TRACES OUT FONTS WORDS --films [--fps 20]
  python -I scripts/film/race_draw.py TRACES OUT FONTS WORDS --frame SECONDS [--theme dark|light] [--lang en|ko] [--width 300]

TRACES: the folder race_trace.js wrote (race.json, trace-<crew>.json). FONTS: the folder with Pretendard-*.otf. WORDS:
race_words.json, every word of the film. --films draws the four films (dark and light, English and Korean) as animated
WebP and GIF, and a PNG of the last frame of each, into OUT. --frame draws one picture at that second of the film, at
--width px if given (to look at it as a phone shows it). Every number drawn is read from the traces.

The look: three copies of the same warehouse seen from above, one per crew, under one clock. Pickers are dots with a trail of
where they walked in the last minutes; a picker waiting (for a colleague, a free bench) turns into an amber ring and leaves
an amber mark where it waited; one with nothing to do is a small grey dot. Under each map the crew, the orders packed and a
bar: blue packed, grey ordered but not packed yet. A crew that has packed every order settles behind a check with its time.
The quiet morning runs fast and the rush after the 11:30 orders slower; the clock always shows the true time.

Pillow and numpy only, run with -I. Each frame is drawn at twice its size and scaled down.
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

SS = 2            # supersampling
W = 1200          # film width in px
FPS = 20          # the WebP; the GIF shows every second frame of it or so (GIF_FPS)
GIF_FPS = 12
M, GAP = 30, 18   # margin, gap between maps
# Two shapes of the same film. wide: the README's, three crews at 1200 px. phone: the answer's crew and one picker fewer,
# drawn on a canvas of 1000 px with the same parts and type and scaled to 600 px, the question's second line under the
# clock and the legend larger and wrapped, so that it reads on a phone 340 px wide.
LAYOUTS = {
    # stack: the question and its second line each a row of their own, then the clock (and the rush beside it) under them.
    "wide": dict(prefix="race", canvas=1200, out=1200, pair=False, stack=False, top=164, subY=92, clockY=118, burstY=150, legend=(30, 24, 20), maxBytes=2 * 1024 * 1024),
    "phone": dict(prefix="race-phone", canvas=1000, out=600, pair=True, stack=True, top=262, subY=86, clockY=238, burstY=198, legend=(44, 38, 32), maxBytes=int(1.2 * 1024 * 1024)),
}

THEMES = {
    "dark": dict(bg=(16, 19, 24), panel=(23, 27, 33), rack=(62, 71, 86), table=(52, 60, 71), tableBusy=(96, 108, 122),
                 text=(238, 241, 244), sub=(150, 158, 169), faint=(100, 108, 120), people=(74, 168, 255), wait=(251, 179, 21),
                 idle=(118, 126, 138), good=(10, 172, 35), rail=(40, 46, 55), came=(84, 94, 108)),
    "light": dict(bg=(246, 247, 249), panel=(255, 255, 255), rack=(208, 214, 223), table=(206, 212, 220), tableBusy=(150, 160, 172),
                  text=(25, 25, 25), sub=(96, 100, 106), faint=(140, 146, 154), people=(37, 125, 224), wait=(214, 128, 0),
                  idle=(160, 168, 178), good=(0, 138, 23), rail=(230, 233, 237), came=(188, 195, 204)),
}
NOT_ON_TRIP = {"idle", "off_shift", "break"}   # standing at the start: nothing to do, or a break
TABLE = (-1.78, -0.66, 2.35, 0.7)              # a packing bench from its middle, m (rackClearance.js TABLE)
mix = lambda a, b, t: tuple(int(a[i] * (1 - t) + b[i] * t) for i in range(3))


def palette(c):
    """The colours of the films, made from the theme: each colour, and its blends with the ground and the panels at the
    shades drawn (smoothed edges, the fade of a trail, halos, the veil of a finished map). Frames are mapped to the nearest
    of these, without dithering: the few colours that carry meaning (blue, amber, green, white) stay what they are."""
    out = [c["bg"], c["panel"]]
    main, quiet = ("text", "sub", "people", "wait", "good", "faint"), ("rack", "table", "tableBusy", "idle", "came", "rail")
    for k in main + quiet:
        out.append(c[k])
        for base in ("bg", "panel"):
            for t in ((0.15, 0.35, 0.6, 0.85) if k in main else (0.69, 0.86)):
                out.append(mix(c[base], c[k], 1 - t if k in quiet else t))
    out += [mix(c["good"], c["faint"], 0.5), (255, 255, 255)]
    seen, flat = set(), []
    for col in out:
        if col not in seen:
            seen.add(col)
            flat += list(col)
    pal = Image.new("P", (1, 1))
    pal.putpalette(flat + [0, 0, 0] * (256 - len(flat) // 3))
    return pal, len(flat) // 3


def clock(minute):
    m = int(round(minute))
    return f"{(m // 60) % 24:02d}:{m % 60:02d}"


def load(traces):
    race = json.load(open(os.path.join(traces, "race.json"), encoding="utf8"))
    crews = []
    for c in race["crews"]:
        t = json.load(open(os.path.join(traces, f"trace-{c['pickers']}.json"), encoding="utf8"))
        if t["seed"] != race["seed"]:
            raise SystemExit(f"trace-{c['pickers']}.json is seed {t['seed']}, race.json shows seed {race['seed']}: run race_trace.js again")
        s = t["samples"]
        crews.append(dict(
            n=t["pickers"], packedAt=t["packedAt"], origin=t["origin"], total=t["totalOrders"], phases=t["phases"], floor=t["floor"],
            T=np.array([x[0] for x in s], float), came=np.array([x[1] for x in s]), packed=np.array([x[2] for x in s]),
            pos=np.array([[p[:2] for p in x[3]] for x in s], float), ph=np.array([[p[2] for p in x[3]] for x in s]),
            wait=np.array([[p[3] for p in x[3]] for x in s]), busy=np.array([x[4] for x in s])))
    return race, crews


class Timeline:
    """Film seconds to minutes of the day after the first pick trip. A still start, the morning, the quiet hours fast, the
    rush slower (until the recommended crew is done), the rest, and the end held. Knots come from the runs."""

    def __init__(self, crews, race):
        total = race["totalOrders"]
        burst = min(float(c["T"][np.argmax(c["came"] >= total)]) / 60 for c in crews)   # the last orders come in
        rec = next(c for c in crews if c["n"] == race["recommended"])["packedAt"]
        last = max(c["packedAt"] for c in crews)
        self.burst = burst
        self.knots = [(0.0, 0.0), (0.7, 0.0), (3.1, 0.3 * burst), (4.7, burst - 4), (8.3, min(last, max(rec, burst) + 6)), (9.9, last)]
        self.run = self.knots[-1][0]
        self.hold = 4.0

    def minute(self, f):
        k = self.knots
        if f >= self.run:
            return k[-1][1]
        for (f0, m0), (f1, m1) in zip(k, k[1:]):
            if f0 <= f <= f1:
                return m0 + (m1 - m0) * (f - f0) / (f1 - f0) if f1 > f0 else m0
        return 0.0

    def pace(self, f):
        """Minutes of the day per second of film at f."""
        return (self.minute(f + 0.05) - self.minute(max(0.0, f - 0.05))) / 0.1 if f < self.run else 0.0


class Painter:
    def __init__(self, race, crews, words, fonts, theme, lang, fps=FPS, layout="wide"):
        self.race, self.crews, self.w, self.fonts, self.c, self.fps = race, crews, words[lang], fonts, THEMES[theme], fps
        self.L = LAYOUTS[layout]
        self.VW, TOP = self.L["canvas"], self.L["top"]
        self.tl, self.cache = Timeline(crews, race), {}
        self.levels = 4   # trail shades: few, so that a piece of trail keeps its shade over frames (small films)
        self.rec = next(c for c in crews if c["n"] == race["recommended"])
        fl = crews[0]["floor"]
        xs = [v for r in fl["racks"] for v in (r[0], r[2])] + [t[0] + dx for t in fl["tables"] for dx in (TABLE[0], TABLE[2])]
        zs = [v for r in fl["racks"] for v in (r[1], r[3])]
        for c in crews:
            xs += [float(c["pos"][:, :, 0].min()), float(c["pos"][:, :, 0].max())]
            zs += [float(c["pos"][:, :, 1].min()), float(c["pos"][:, :, 1].max())]
        self.room = (min(xs) - 2, min(zs) - 2, max(xs) + 2, max(zs) + 2)
        # The crews drawn: all, or the answer's and one picker fewer. The words of the verdict use all of them.
        self.drawn = [c for c in crews if not self.L["pair"] or c["n"] in (self.rec["n"] - 1, self.rec["n"])]
        n = len(self.drawn)
        self.pw = (self.VW - 2 * M - (n - 1) * GAP) / n
        self.mh = self.pw * (self.room[3] - self.room[1]) / (self.room[2] - self.room[0])
        self.legendH = self.legend(None, 0)
        self.H = int(TOP + self.mh + 104 + self.legendH)

    # ---- drawing helpers in film px ----
    def font(self, weight, size):
        key = (weight, size)
        if key not in self.cache:
            self.cache[key] = ImageFont.truetype(os.path.join(self.fonts, f"Pretendard-{weight}.otf"), int(round(size * SS)))
        return self.cache[key]

    def text(self, d, xy, s, weight, size, fill, anchor="la"):
        d.text((xy[0] * SS, xy[1] * SS), s, font=self.font(weight, size), fill=fill, anchor=anchor)

    def fit(self, s, weight, size, room):
        """The largest size up to `size` at which s fits in `room` px."""
        while size > 12 and self.font(weight, size).getlength(s) / SS > room:
            size -= 1
        return size

    def digits(self, d, xy, s, weight, size, fill, anchor="r"):
        """Clock digits in fixed cells, so that a time does not shake as it runs (Pillow here has no tabular figures)."""
        font = self.font(weight, size)
        cell = max(font.getlength(str(i)) for i in range(10)) / SS
        widths = [font.getlength(":") / SS if ch == ":" else cell for ch in s]
        x = xy[0] - sum(widths) if anchor == "r" else xy[0] - sum(widths) / 2 if anchor == "m" else xy[0]
        for ch, wd in zip(s, widths):
            d.text(((x + wd / 2) * SS, xy[1] * SS), ch, font=font, fill=fill, anchor="ms")
            x += wd
        return sum(widths)

    def rrect(self, d, box, r, fill=None, outline=None, width=0):
        d.rounded_rectangle([box[0] * SS, box[1] * SS, box[2] * SS, box[3] * SS], radius=r * SS, fill=fill, outline=outline, width=int(width * SS))

    def circle(self, d, x, y, r, **kw):
        d.ellipse([(x - r) * SS, (y - r) * SS, (x + r) * SS, (y + r) * SS], **kw)

    def at(self, crew, minute):
        """The sample at this minute of the day; after the run, its last one."""
        i = int(np.searchsorted(crew["T"], minute * 60, side="right")) - 1
        return max(0, min(i, len(crew["T"]) - 1))

    def endk(self, f):
        """0 during the race, rising to 1 in the half second after it: the answer comes in."""
        return min(1.0, max(0.0, (f - self.tl.run) / 0.45))

    def shown(self, crew):
        return int(round(crew["origin"] + crew["packedAt"]))     # the minute its clock shows when done

    # ---- one crew's warehouse ----
    def map(self, img, box, crew, f):
        c, tl = self.c, self.tl
        x0, y0, x1, y1 = box
        X0, Z0, X1, Z1 = self.room
        sc = (x1 - x0) / (X1 - X0)
        P = lambda x, z: (x0 + (x - X0) * sc, y0 + (z - Z0) * sc)
        minute = tl.minute(f)
        i, done = self.at(crew, minute), minute >= crew["packedAt"]
        d = ImageDraw.Draw(img)
        self.rrect(d, box, 12, fill=c["panel"])
        for r in crew["floor"]["racks"]:
            a, b = P(r[0], r[1]), P(r[2], r[3])
            self.rrect(d, (a[0], a[1], b[0], b[1]), 1.5, fill=c["rack"])
        busy = crew["busy"][i]
        for k, (tx, tz) in enumerate(crew["floor"]["tables"]):
            a, b = P(tx + TABLE[0], tz + TABLE[1]), P(tx + TABLE[2], tz + TABLE[3])
            self.rrect(d, (a[0], a[1], b[0], b[1]), 2, fill=c["tableBusy"] if k < len(busy) and busy[k] else c["table"])
        if not done:
            t0, t1 = crew["floor"]["tables"][0], crew["floor"]["tables"][-1]
            a, b = P(t0[0] + TABLE[0], t0[1] + TABLE[3]), P(t1[0] + TABLE[2], t0[1] + TABLE[3])
            self.text(d, ((a[0] + b[0]) / 2, a[1] + 7), self.w["packing"], "Medium", 20, c["faint"], "ma")

        # Trails: the path of the last minutes, longer when the day runs fast: a long exposure instead of a jump.
        span = min(900.0, max(150.0, tl.pace(f) * 60 * 0.32))
        j0 = int(np.searchsorted(crew["T"], minute * 60 - span))
        seg, ph, wt, names = crew["pos"][j0:i + 1], crew["ph"][j0:i + 1], crew["wait"][j0:i + 1], crew["phases"]
        # Layers the size of the map, put at its place (the maps stand on whole pixels): drawn with coordinates less (x0, y0).
        size, dest = (int((x1 - x0) * SS) + 1, int((y1 - y0) * SS) + 1), (int(x0 * SS), int(y0 * SS))
        L = lambda x, z: (x0 + (x - X0) * sc - x0, y0 + (z - Z0) * sc - y0)
        layer = Image.new("RGBA", size, (0, 0, 0, 0))
        ld = ImageDraw.Draw(layer)
        if len(seg) > 1 and not done:
            step = max(1, len(seg) // 400)
            idx = list(range(0, len(seg), step))
            if idx[-1] != len(seg) - 1:
                idx.append(len(seg) - 1)
            last = max(1, len(seg) - 1)
            for p in range(seg.shape[1]):
                for a, b in zip(idx, idx[1:]):
                    if names[ph[b][p]] in NOT_ON_TRIP or abs(seg[a][p][0] - seg[b][p][0]) + abs(seg[a][p][1] - seg[b][p][1]) > 3.0 * step:
                        continue
                    u = b / last
                    if self.levels:  # fade in steps of the trail's age, so a piece keeps its shade over several frames
                        u = np.ceil(u * self.levels) / self.levels
                    alpha = int(205 * u ** 1.5)
                    if alpha >= 6:
                        pa, pb = L(*seg[a][p]), L(*seg[b][p])
                        ld.line([pa[0] * SS, pa[1] * SS, pb[0] * SS, pb[1] * SS], fill=c["people"] + (alpha,), width=int((1.4 + 2.2 * u) * SS))
                for b in np.nonzero(wt[:, p])[0][::3]:   # where it waited
                    u = b / last
                    x, y = L(*seg[b][p])
                    self.circle(ld, x, y, 2.8 + 1.4 * u, fill=c["wait"] + (int(50 + 150 * u),))
        img.alpha_composite(layer, dest)

        # People.
        r = 7.0
        frame = max(1, int(tl.pace(f) * 60 / self.fps))   # samples (1 s each) in one frame: a wait inside it shows
        dots = []
        for p in range(crew["pos"].shape[1]):
            x, y = P(*crew["pos"][i][p])
            name = names[crew["ph"][i][p]]
            waiting = not done and bool(crew["wait"][max(0, i - frame):i + 1, p].any())
            dots.append((x, y, name, waiting))
        d = ImageDraw.Draw(img)
        for x, y, name, waiting in dots:   # a halo of one flat shade: bright dots, few colours
            if name not in NOT_ON_TRIP or waiting:
                self.circle(d, x, y, 1.9 * r, fill=mix(c["panel"], c["wait"] if waiting else c["people"], 0.15))
        for x, y, name, waiting in dots:
            if waiting:
                self.circle(d, x, y, r * 1.5, outline=c["wait"], width=int(2.6 * SS))
                self.circle(d, x, y, r * 0.55, fill=c["wait"])
            elif name in NOT_ON_TRIP:
                self.circle(d, x, y, r * 0.72, fill=c["idle"])
            else:
                self.circle(d, x, y, r, fill=c["people"], outline=c["panel"], width=int(1.6 * SS))

        # Done: the map settles behind a check and the time; at the end the answer's crew keeps its colour.
        if done:
            e, chosen = self.endk(f), crew is self.rec
            pace = tl.pace(f)
            k = 1.0 if pace <= 0 else min(1.0, (minute - crew["packedAt"]) / max(0.5, pace * 0.3))
            veil = Image.new("RGBA", size, (0, 0, 0, 0))
            self.rrect(ImageDraw.Draw(veil), (0, 0, x1 - x0, y1 - y0), 12, fill=c["panel"] + (int(175 * k + (0 if chosen else 45 * e)),))
            img.alpha_composite(veil, dest)
            d = ImageDraw.Draw(img)
            cx, cy, R = (x0 + x1) / 2, y0 + (y1 - y0) * 0.36, 46
            q = R * (0.6 + 0.4 * k)
            self.circle(d, cx, cy, q, fill=c["good"] if chosen else mix(c["good"], c["faint"], e))
            d.line([((cx - q * .42) * SS, (cy + q * .02) * SS), ((cx - q * .1) * SS, (cy + q * .34) * SS), ((cx + q * .45) * SS, (cy - q * .32) * SS)],
                   fill=(255, 255, 255), width=int(q * .17 * SS), joint="curve")
            self.digits(d, (cx, cy + R + 70), clock(crew["origin"] + crew["packedAt"]), "Bold", 64, c["text"] if chosen else mix(c["text"], c["sub"], e), anchor="m")
            if not chosen and e > 0:
                dm = self.shown(crew) - self.shown(self.rec)
                s = self.w["later" if dm > 0 else "earlier" if dm < 0 else "sameMinute"].format(d=abs(dm), n=self.rec["n"])
                self.text(d, (cx, cy + R + 112), s, "Bold", self.fit(s, "Bold", 34, x1 - x0 - 20), mix(c["panel"], c["wait"] if dm > 0 else c["sub"], e), "mm")
            if chosen and e > 0:
                self.rrect(d, box, 12, outline=mix(c["panel"], c["good"], e), width=4)

    # ---- under each map ----
    def under(self, d, x0, x1, y, crew, f):
        c = self.c
        minute = self.tl.minute(f)
        i, done = self.at(crew, minute), minute >= crew["packedAt"]
        total, came, packed = crew["total"], int(crew["came"][i]), int(crew["packed"][i])
        label = self.w["crew"].format(n=crew["n"])
        self.text(d, (x0, y), label, "Bold", 50, c["text"], "lt")
        room = x1 - x0 - self.font("Bold", 50).getlength(label) / SS - 14
        if done:
            e = 0 if crew is self.rec else self.endk(f)
            self.digits(d, (x1, y + 42), clock(crew["origin"] + crew["packedAt"]), "Bold", 44, mix(c["good"], c["sub"], e), anchor="r")
        else:
            s = self.w["packed"].format(packed=packed, total=total)
            self.text(d, (x1, y + 42), s, "SemiBold", self.fit(s, "SemiBold", 36, room), c["sub"], "rs")
        y += 66
        h = 14
        self.rrect(d, (x0, y, x1, y + h), h / 2, fill=c["rail"])
        if came:
            self.rrect(d, (x0, y, x0 + max(h, (x1 - x0) * came / total), y + h), h / 2, fill=c["came"])
        if packed:
            self.rrect(d, (x0, y, x0 + max(h, (x1 - x0) * packed / total), y + h), h / 2, fill=c["good"] if done else c["people"])

    def header(self, d, f):
        c, tl = self.c, self.tl
        k = self.endk(f)
        W = self.VW
        cw = self.digits(d, (W - M, self.L["clockY"]), clock(self.crews[0]["origin"] + tl.minute(f)), "Bold", 124, mix(c["text"], c["bg"], k), anchor="r")
        room = W - 2 * M if self.L["stack"] else W - 2 * M - cw - 36
        wide = W - 2 * M                    # at the end the clock has given way: the verdict takes the whole width
        # The rush, as one event under the clock (the same orders reach every crew): how many came in at that moment.
        m = tl.minute(f)
        if tl.burst <= m <= tl.burst + 16:
            b = self.race.get("burst")   # the answer's own words for the rush: how many came in together, and when
            if b:
                s = self.w["burst"].format(n=b["count"], time=b["clock"])
            else:
                crew = self.crews[0]
                s = self.w["burst"].format(n=crew["total"] - int(crew["came"][self.at(crew, tl.burst - 0.5)]), time=clock(crew["origin"] + tl.burst))
            col = mix(c["bg"], c["wait"], min(1.0, 2 - (m - tl.burst) / 8))
            if self.L["stack"]:   # beside the clock, on its left
                self.text(d, (M, self.L["burstY"]), s, "Bold", self.fit(s, "Bold", 40, W - 2 * M - cw - 30), col, "lm")
            else:
                self.text(d, (W - M, self.L["burstY"]), s, "Bold", 32, col, "rm")
        if k < 1:
            q = self.w["question"].format(orders=self.race["totalOrders"])
            self.text(d, (M, 28), q, "Bold", self.fit(q, "Bold", 50, room), mix(c["text"], c["bg"], k), "lt")
            sub = self.w["questionSub"].format(packers=self.race["packers"])
            self.text(d, (M, self.L["subY"]), sub, "Medium", self.fit(sub, "Medium", 38, room), mix(c["sub"], c["bg"], k), "lt")
        if k > 0:
            more = max(self.crews, key=lambda x: x["n"])
            fewer = min(self.crews, key=lambda x: x["n"])
            saves, later = self.shown(self.rec) - self.shown(more), self.shown(fewer) - self.shown(self.rec)
            ordinal = lambda n: self.w["ordinal"][str(n)]
            one = self.w["saves" if saves > 0 else "savesNothing"].format(more=ordinal(more["n"]), d=saves)
            two = self.w["without"].format(rec=ordinal(self.rec["n"]), late=later)
            a = self.w["answerPackers" if self.race.get("packersRecommended") else "answer"].format(n=self.rec["n"], k=self.race["packers"])
            self.text(d, (M, 12), a, "Bold", self.fit(a, "Bold", 72, wide), mix(c["bg"], c["good"], k), "lt")
            if self.L["pair"]:   # one sentence a line
                size = min(self.fit(one, "SemiBold", 40, wide), self.fit(two, "SemiBold", 40, wide))
                self.text(d, (M, 104), one, "SemiBold", size, mix(c["bg"], c["text"], k), "lt")
                self.text(d, (M, 158), two, "SemiBold", size, mix(c["bg"], c["text"], k), "lt")
            else:
                size = min(self.fit(one, "SemiBold", 40, wide / 2 - 16), self.fit(two, "SemiBold", 40, wide / 2 - 16))
                self.text(d, (M, 104), one, "SemiBold", size, mix(c["bg"], c["text"], k), "lt")
                self.text(d, (M + wide / 2 + 16, 104), two, "SemiBold", size, mix(c["bg"], c["text"], k), "lt")

    def legend(self, d, y):
        """The key under the maps: people, then the bar, then where the day comes from, each group on its own row and
        wrapped when the canvas is narrow. With d None it only measures, and returns its height."""
        c, W = self.c, self.VW
        a, b, small = self.L["legend"]
        r = a * 0.27
        top, x = y, M
        def item(width, draw):
            nonlocal x, y
            if x > M and x + width > W - M:
                x, y = M, y + rowh
            if d is not None:
                draw(x, y)
            x += width
        rowh = a * 1.53
        for key, kind in (("working", "dot"), ("waiting", "ring"), ("idle", "small")):
            def draw(x, y, key=key, kind=kind):
                cy = y + a * 0.55
                if kind == "dot":
                    self.circle(d, x + r, cy, r, fill=c["people"])
                elif kind == "ring":
                    self.circle(d, x + r, cy, r * 1.25, outline=c["wait"], width=int(2.6 * SS))
                    self.circle(d, x + r, cy, r * 0.5, fill=c["wait"])
                else:
                    self.circle(d, x + r, cy, r * 0.72, fill=c["idle"])
                self.text(d, (x + 2 * r + 12, cy), self.w[key], "Medium", a, c["sub"], "lm")
            item(2 * r + 12 + self.font("Medium", a).getlength(self.w[key]) / SS + 34, draw)
        x, y, rowh = M, y + rowh, b * 1.6
        bw = b * 1.42
        for key, col in (("packedKey", c["people"]), ("notPacked", c["came"])):
            def draw(x, y, key=key, col=col):
                cy = y + b * 0.55
                self.rrect(d, (x, cy - b * 0.29, x + bw, cy + b * 0.29), b * 0.29, fill=col)
                self.text(d, (x + bw + 12, cy), self.w[key], "Medium", b, c["sub"], "lm")
            item(bw + 12 + self.font("Medium", b).getlength(self.w[key]) / SS + 30, draw)
        src = self.w["source"].format(tries=len(self.race["seeds"]))
        sw = self.font("Regular", small).getlength(src) / SS
        if x + sw > W - M:   # no room at the end of the bar's row: a row of its own
            x, y = M, y + rowh
            if d is not None:
                self.text(d, (M, y + b * 0.55), src, "Regular", small, c["faint"], "lm")
        elif d is not None:
            self.text(d, (W - M, y + b * 0.55), src, "Regular", small, c["faint"], "rm")
        return y + rowh + 8 - top

    def frame(self, f):
        TOP, W = self.L["top"], self.VW
        img = Image.new("RGBA", (W * SS, self.H * SS), self.c["bg"] + (255,))
        d = ImageDraw.Draw(img)
        self.header(d, f)
        for k, crew in enumerate(self.drawn):
            x = M + k * (self.pw + GAP)
            self.map(img, (x, TOP, x + self.pw, TOP + self.mh), crew, f)
            self.under(ImageDraw.Draw(img), x + 2, x + self.pw - 2, TOP + self.mh + 16, crew, f)
        self.legend(ImageDraw.Draw(img), self.H - self.legendH)
        out = self.L["out"]
        return img.resize((out, round(self.H * out / W)), Image.LANCZOS).convert("RGB")


def webp_durations(path):
    """Frame times of an animated WebP, read from its ANMF chunks (Pillow does not report them)."""
    data, out, i = open(path, "rb").read(), [], 12
    while i + 8 <= len(data):
        tag, size = data[i:i + 4], int.from_bytes(data[i + 4:i + 8], "little")
        if tag == b"ANMF":
            out.append(int.from_bytes(data[i + 20:i + 23], "little"))
        i += 8 + size + (size & 1)
    return out


def gif_durations(path):
    im, out = Image.open(path), []
    for k in range(im.n_frames):
        im.seek(k)
        out.append(im.info.get("duration", 0))
    return out


def check(made, hold):
    """What the README needs of each film: both files under its layout's maxBytes, 12 to 16 s, the end held."""
    problems = []
    for name, m in made.items():
        for kind in ("webp", "gif"):
            if m[kind] > m["maxBytes"]:
                problems.append(f"{name}.{kind} is {m[kind]} bytes, over {m['maxBytes']}")
            sec = sum(m[kind + "Ms"]) / 1000
            if not 12 <= sec <= 16:
                problems.append(f"{name}.{kind} lasts {sec} s")
            if m[kind + "Ms"][-1] != int(hold * 1000):
                problems.append(f"{name}.{kind} holds its end {m[kind + 'Ms'][-1]} ms")
    return problems


def film(p, out, name):
    """One film: animated WebP and GIF; the still start and the held end are one long frame each. And the last frame as PNG."""
    tl, step = p.tl, 1 / p.fps
    times, durations = [0.0], [int(tl.knots[1][0] * 1000)]
    t = tl.knots[1][0]
    while t < tl.run + 0.45:          # the race, and the answer coming in
        times.append(t)
        durations.append(int(round(step * 1000)))
        t += step
    times.append(tl.run + 0.5)
    durations.append(int(tl.hold * 1000))
    frames = [p.frame(x) for x in times]
    webp, gif, png = (os.path.join(out, name + ext) for ext in (".webp", ".gif", ".png"))
    # One palette of the theme's colours for the whole film (palette()), no dithering: flat areas stay flat, and only what
    # moved changes from one frame to the next. Both films use it; the still keeps every colour.
    pal, _ = palette(p.c)
    q = [fr.quantize(palette=pal, dither=Image.Dither.NONE) for fr in frames]
    rgb = [x.convert("RGB") for x in q]
    rgb[0].save(webp, save_all=True, append_images=rgb[1:], duration=durations, loop=0, lossless=True, quality=50, method=4, minimize_size=True)
    # The GIF at GIF_FPS: every k-th frame of the race, each shown k times as long (a GIF frame costs a whole box of pixels).
    k = max(1, round(p.fps / GIF_FPS))
    keep = [0] + list(range(1, len(q) - 1, k)) + [len(q) - 1]
    gd = [durations[0]] + [sum(durations[i:min(i + k, len(q) - 1)]) for i in keep[1:-1]] + [durations[-1]]
    gq = [q[i] for i in keep]
    gq[0].save(gif, save_all=True, append_images=gq[1:], duration=gd, loop=0, disposal=1)
    frames[-1].save(png, optimize=True)
    wd, gdur = webp_durations(webp), gif_durations(gif)
    return dict(webp=os.path.getsize(webp), gif=os.path.getsize(gif), png=os.path.getsize(png), webpFrames=len(wd), gifFrames=len(gdur),
                seconds=round(sum(durations) / 1000, 2), width=frames[0].width, height=frames[0].height, maxBytes=p.L["maxBytes"], webpMs=wd, gifMs=gdur)


def main(argv):
    pos = [a for a in argv if not a.startswith("--")]
    opt = lambda k, d: argv[argv.index("--" + k) + 1] if "--" + k in argv else d
    traces, out, fonts, words = pos[:4]
    race, crews = load(traces)
    words = json.load(open(words, encoding="utf8"))
    for lang in ("en", "ko"):
        missing = set(words["en"]) ^ set(words[lang])
        if missing:
            raise SystemExit(f"race_words.json: {lang} and en differ in {sorted(missing)}")
    os.makedirs(out, exist_ok=True)
    if "--films" in argv:
        fps, made = int(opt("fps", FPS)), {}
        for layout in LAYOUTS:
          for theme in ("dark", "light"):
            for lang in ("en", "ko"):
                name = f"{LAYOUTS[layout]['prefix']}-{theme}-{lang}"
                if opt("only", name) != name:
                    continue
                p = Painter(race, crews, words, fonts, theme, lang, fps, layout)
                made[name] = film(p, out, name)
                print(name, {k: v for k, v in made[name].items() if not k.endswith("Ms")}, flush=True)
        problems = check(made, p.tl.hold)
        if problems:
            raise SystemExit("race_draw: " + "; ".join(problems))
        return made
    theme, lang, layout = opt("theme", "dark"), opt("lang", "en"), opt("layout", "wide")
    p = Painter(race, crews, words, fonts, theme, lang, layout=layout)
    f = float(opt("frame", "6.0"))
    img = p.frame(f)
    if "--width" in argv:
        wd = int(opt("width", W))
        img = img.resize((wd, round(img.height * wd / img.width)), Image.LANCZOS)
    name = os.path.join(out, f"frame-{layout}-{theme}-{lang}-{f:.2f}{'-w' + opt('width', '') if '--width' in argv else ''}.png")
    img.save(name)
    print(name, clock(race["origin"] + p.tl.minute(f)))


if __name__ == "__main__":
    main(sys.argv[1:])
