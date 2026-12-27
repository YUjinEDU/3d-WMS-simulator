"""The repository's link preview (GitHub's "social preview", 1280 x 640, uploaded by the owner in the settings):
one frame of the hall film (film_3d.js, shot hall) with the name on it. Pretendard from node_modules (SIL OFL).
  python -I scripts/readme/social_preview.py <frame.jpg of src-hall> node_modules/pretendard/dist/public/static docs/img/readme/social-preview.png [small.png]
"""
import sys
from PIL import Image, ImageDraw, ImageFont

frame, fonts, out = sys.argv[1:4]
W, H = 1280, 640
src = Image.open(frame).convert("RGB")
scale = max(W / src.width, H / src.height)
src = src.resize((round(src.width * scale), round(src.height * scale)), Image.LANCZOS)
x, y = (src.width - W) // 2, (src.height - H) // 2
img = src.crop((x, y, x + W, y + H))

# A white band at the foot with the name, so that it reads at the size of a link card.
band = 150
d = ImageDraw.Draw(img)
d.rectangle((0, H - band, W, H), fill="#ffffff")
title = ImageFont.truetype(f"{fonts}/Pretendard-Bold.otf", 64)
sub = ImageFont.truetype(f"{fonts}/Pretendard-Medium.otf", 30)
d.text((56, H - band + 22), "3D WMS Simulator", font=title, fill="#1f2328")
d.text((56, H - band + 90), "A warehouse at work in your browser", font=sub, fill="#59636e")
img.save(out, optimize=True)
if len(sys.argv) > 4:  # a copy at 400 px wide, to judge whether it reads
    img.resize((400, 200), Image.LANCZOS).save(sys.argv[4])
print(out, img.size)
