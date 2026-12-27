"""Pictures of a film that do not belong between their neighbours: printed as JSON, a list of frame numbers.

    python -I scripts/e2e/film_check.py <frames folder>
    python -I scripts/e2e/film_check.py --answers <page.json>

With --answers: each film's lab command (page.json films.*.lab, written by film_page.js from the room the page's address
had) run again, one run for each different command, in the repository; the film's first sentence must be the first
sentence of the lab's answer (after its line about how the file was read). Exit 1 when one differs. Needs node.

A picture is odd when it differs from both neighbours while they are close to each other (a flash of a picture drawn at
another scroll), or when its top third is flat while its neighbours' are not (the drawing pushed down, white above it).
Each picture is compared small (64 x 36, grey), so a pointer or a press ring does not count. Needs Pillow.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image


def small(f):
    im = Image.open(f).convert("L").resize((64, 36))
    return list(im.tobytes())


def diff(a, b):
    return sum(abs(x - y) for x, y in zip(a, b)) / len(a)


def flat(a):
    top = a[: 64 * 12]
    m = sum(top) / len(top)
    return sum((x - m) ** 2 for x in top) / len(top)


def main(folder):
    pics = [small(f) for f in sorted(Path(folder).glob("*.png"))]
    odd = []
    for i in range(1, len(pics) - 1):
        a, b, c = pics[i - 1], pics[i], pics[i + 1]
        near = diff(a, c)
        if diff(a, b) > 3 * near + 6 and diff(b, c) > 3 * near + 6:
            odd.append(i)
        elif flat(b) < 0.2 * min(flat(a), flat(c)):
            odd.append(i)
    print(json.dumps(odd))


def first_sentence(text):
    m = re.match(r"^.*?[.\uB2E4](?=\s|$)", re.sub(r"\s+", " ", text).strip())
    return m.group(0) if m else ""


def answers(page):
    root = Path(__file__).resolve().parents[2]
    films = json.loads(Path(page).read_text(encoding="utf-8"))["films"]
    runs, bad = {}, []
    with tempfile.TemporaryDirectory() as tmp:
        for name, f in sorted(films.items()):
            lab = f.get("lab")
            if not lab:
                continue
            key = json.dumps([lab["args"], lab["env"]])
            if key not in runs:
                make = lab["make"]
                data = str(Path(tmp) / make[1])
                if not Path(data).exists():
                    subprocess.run(["node", make[0], data], cwd=root, check=True, stdout=subprocess.DEVNULL)
                args = [data if a == make[1] else a for a in lab["args"]]
                r = subprocess.run(["node", *args], cwd=root, env={**os.environ, **lab["env"]}, capture_output=True, encoding="utf-8")
                if r.returncode != 0:
                    raise SystemExit(f"{f['command']}: exit {r.returncode}: {r.stderr[-400:]}")
                paras = [p for p in re.split(r"\n\s*\n", r.stdout) if p.strip()]
                runs[key] = [first_sentence(p) for p in paras[:2]]
            said = runs[key]
            if f["sentence"] not in said:
                bad.append(f"{name}: the film says \"{f['sentence']}\"; {f['command']} says \"{said[-1]}\"")
            else:
                print(f"{name}: the same first sentence as {f['command']}")
    for b in bad:
        print(b)
    return 1 if bad else 0


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--answers":
        raise SystemExit(answers(sys.argv[2]))
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    main(sys.argv[1])
