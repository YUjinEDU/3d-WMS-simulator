"""The animated WebP of film_3d.js: the PNG frames of one folder, in name order, as one looping lossy WebP.

    python -I scripts/e2e/film_webp.py <frames folder> <out.webp> <width> <quality> <ms per frame> <key frame every n>

Needs Pillow. A key frame at least every n frames. The first films, made by ffmpeg's libwebp_anim (which cannot set this),
showed blocks and smears that grew between its rare key frames; with Pillow the error of a frame against its source stays
the same from second to second even with a key frame every 2 s (measured on the frames of the wait). Prints the size.
"""
import sys
from pathlib import Path

from PIL import Image


def main(folder, out, width, quality, ms, kmax):
    files = sorted(Path(folder).glob("*.png"))
    if not files:
        raise SystemExit("no frames in " + folder)

    # Every frame at the size of the first at that width (a picture a pixel larger or smaller, as a scaled screenshot can
    # come out, would make the animation fail).
    first = Image.open(files[0])
    size = (width, round(first.height * width / first.width / 2) * 2)

    def load(f):
        im = Image.open(f).convert("RGB")
        return im if im.size == size else im.resize(size, Image.LANCZOS)

    frames = [load(f) for f in files]
    frames[0].save(out, format="WEBP", save_all=True, append_images=frames[1:], duration=ms, loop=0, quality=quality,
                   method=6, kmin=max(1, kmax - 1), kmax=kmax, allow_mixed=False, minimize_size=False)
    print(Path(out).stat().st_size)


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) != 6:
        raise SystemExit(__doc__)
    main(a[0], a[1], int(a[2]), int(a[3]), int(a[4]), int(a[5]))
