"""The GIF of film_ask.js when ffmpeg is not there: the PNG frames of one folder, in name order, as one looping GIF.

    python -I scripts/e2e/film_gif.py <frames folder> <out.gif> <width> <colours> <ms per frame>

Needs Pillow. One palette for the whole film (taken from frames spread over it), so that the colours do not flicker; a frame
equal to the one before is merged into it (Pillow does that with optimize and the same duration).
"""
import sys
from pathlib import Path

from PIL import Image


def main(folder, out, width, colours, ms):
    files = sorted(Path(folder).glob("*.png"))
    if not files:
        raise SystemExit("no frames in " + folder)

    def load(f):
        im = Image.open(f).convert("RGB")
        if im.width != width:
            im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
        return im

    # The palette from up to 8 frames spread over the film, side by side.
    picks = [load(files[round(i * (len(files) - 1) / 7)]) for i in range(min(8, len(files)))]
    sheet = Image.new("RGB", (picks[0].width, picks[0].height * len(picks)))
    for i, im in enumerate(picks):
        sheet.paste(im, (0, i * im.height))
    palette = sheet.quantize(colors=colours, method=Image.MEDIANCUT)
    frames = [load(f).quantize(palette=palette, dither=Image.NONE) for f in files]
    frames[0].save(out, save_all=True, append_images=frames[1:], duration=ms, loop=0, optimize=True, disposal=1)


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) != 5:
        raise SystemExit(__doc__)
    main(a[0], a[1], int(a[2]), int(a[3]), int(a[4]))
