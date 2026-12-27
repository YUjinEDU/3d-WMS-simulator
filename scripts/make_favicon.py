"""Draws src/static/apple-touch-icon.png (180 x 180) from the same shapes as src/static/favicon.svg, without a browser.
Run: python -I scripts/make_favicon.py   (needs Pillow; the PNG is committed, nobody has to run this to build the site)."""
import os
from PIL import Image, ImageDraw

SIZE, SCALE = 180, 4  # drawn 4 times larger and scaled down, so the edges are smooth
ORANGE, WHITE, CARTON = (230, 83, 24, 255), (255, 255, 255, 255), (61, 26, 6, 255)
RECTS = [(7, 8, 8, 48, WHITE), (49, 8, 8, 48, WHITE), (15, 31, 34, 7, WHITE), (15, 50, 34, 6, WHITE), (20, 12, 24, 17, CARTON), (20, 40, 24, 8, CARTON)]  # x, y, w, h, colour on the 64 x 64 sign

k = SIZE * SCALE / 64
im = Image.new("RGBA", (SIZE * SCALE, SIZE * SCALE), (0, 0, 0, 0))
d = ImageDraw.Draw(im)
# a phone rounds the corners of its own home screen icon: the PNG is a full square, so it is not rounded twice
d.rectangle((0, 0, SIZE * SCALE, SIZE * SCALE), fill=ORANGE)
for x, y, w, h, color in RECTS:
    d.rectangle((x * k, y * k, (x + w) * k - 1, (y + h) * k - 1), fill=color)
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "static", "apple-touch-icon.png")
im.convert("RGB").resize((SIZE, SIZE), Image.LANCZOS).save(out, optimize=True)
print(out, os.path.getsize(out), "bytes")
