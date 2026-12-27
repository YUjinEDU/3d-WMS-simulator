"""The README's first film: clean cuts between frames that film_3d.js wrote (its src-<shot>/ folders, kept in the CI
artifact film-3d-<shot>), as one looping lossy WebP.

    python -I scripts/readme/opening_film.py <out.webp> <width> <quality> <ms per frame> <key frame every n> <segment>...

A segment is <frames folder>:<first>:<last>:<every>, frame numbers as in the file names (00001.jpg), every n-th frame.
Needs Pillow. Prints the size and the number of frames.
"""
import sys
from pathlib import Path

from PIL import Image


def main(out, width, quality, ms, kmax, segments):
    frames, size = [], None
    for seg in segments:
        folder, first, last, every = seg.rsplit(":", 3)
        for k in range(int(first), int(last) + 1, int(every)):
            im = Image.open(Path(folder) / ("%05d.jpg" % k)).convert("RGB")
            if size is None:
                size = (width, round(im.height * width / im.width / 2) * 2)
            frames.append(im if im.size == size else im.resize(size, Image.LANCZOS))
    frames[0].save(out, format="WEBP", save_all=True, append_images=frames[1:], duration=ms, loop=0, quality=quality,
                   method=6, kmin=max(1, kmax - 1), kmax=kmax, allow_mixed=False, minimize_size=False)
    print(Path(out).stat().st_size, len(frames))


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) < 6:
        raise SystemExit(__doc__)
    main(a[0], int(a[1]), int(a[2]), int(a[3]), int(a[4]), a[5:])
