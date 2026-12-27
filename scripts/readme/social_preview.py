"""The repository's link preview (GitHub's "social preview", 1280 x 640, uploaded by the owner in the settings):
the README's sentence beside the race film's last frame. Pretendard from node_modules (SIL OFL).
  python -I scripts/readme/social_preview.py docs/img/film/race-light-en.webp node_modules/pretendard/dist/public/static docs/img/readme/social-preview.png [small.png]
"""
import sys
from PIL import Image, ImageDraw, ImageFont

film, fonts, out = sys.argv[1:4]
W, H, PAD = 1280, 640, 56
img = Image.new("RGB", (W, H), "#ffffff")
d = ImageDraw.Draw(img)
race = Image.open(film)
race.seek(race.n_frames - 1)
frame = race.convert("RGB")
fw = 700
frame = frame.resize((fw, round(frame.height * fw / frame.width)), Image.LANCZOS)
img.paste(frame, (W - PAD // 2 - fw, (H - frame.height) // 2))

def wrap(text, font, width):
    lines, line = [], ""
    for word in text.split():
        trial = (line + " " + word).strip()
        if d.textlength(trial, font=font) <= width: line = trial
        else: lines.append(line); line = word
    return lines + [line]

col = W - PAD // 2 - fw - PAD - 24
title = ImageFont.truetype(f"{fonts}/Pretendard-SemiBold.otf", 38)
big = ImageFont.truetype(f"{fonts}/Pretendard-Bold.otf", 46)
lines = wrap("Drop in your order file, draw your warehouse, and see how the day goes before you hire people or move shelves.", big, col)
block = 38 + 28 + len(lines) * 60
y = (H - block) // 2
d.text((PAD, y), "warehouse-whatif", font=title, fill="#59636e")
y += 38 + 28
for line in lines:
    d.text((PAD, y), line, font=big, fill="#1f2328")
    y += 60
img.save(out, optimize=True)
if len(sys.argv) > 4:  # a copy at 400 px wide, to judge whether it reads
    img.resize((400, 200), Image.LANCZOS).save(sys.argv[4])
print(out, img.size, len(lines), "lines")
