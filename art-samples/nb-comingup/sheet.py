"""Concept sheet: python3 sheet.py <out.png> <job>... (job folder xmas/<job>, painting christmas-<job>.png).
Each column: the whole poster (3:4 crop) with a line at 40% height, then the Coming-up strip crop and the square row crop."""
import sys
from PIL import Image, ImageDraw, ImageFont
F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 30)
f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 20)
out, jobs = sys.argv[1], sys.argv[2:]
W, H = 600, 800
cols = []
for k, job in enumerate(jobs):
    im = Image.open(f"xmas/{job}/christmas-{job}.png").convert("RGB")
    # 3:4 centre crop
    w, h = im.size
    if w / h > 0.75: nw = round(h * 0.75); im = im.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
    else: nh = round(w / 0.75); im = im.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
    big = im.resize((W, H), Image.LANCZOS)
    d = ImageDraw.Draw(big)
    y = int(H * 0.4)
    for x in range(0, W, 24): d.line([(x, y), (x + 12, y)], fill=(255, 80, 80), width=3)
    # Coming up strip: 320 wide x 156 tall, object-position 50% 34%
    sw, sh = 320, 156
    sc = im.resize((sw, round(sw / 0.75)), Image.LANCZOS)
    top = round((sc.height - sh) * 0.34)
    strip = sc.crop((0, top, sw, top + sh)).resize((sw * 3 // 2, sh * 3 // 2))
    # square thumb: cover crop (object-position 50% 34%) zoomed 1.7x about 50% 30% of the box -> shown at 168 px
    W0, H0 = im.size
    box_top = (H0 - W0) * 0.34
    px, py = W0 * 0.5, box_top + 0.30 * W0
    side = W0 / 1.7
    thumb = im.crop((round(px - 0.5 * side), round(py - 0.30 * side), round(px + 0.5 * side), round(py + 0.70 * side))).resize((168, 168), Image.LANCZOS)
    col = Image.new("RGB", (W, 60 + H + 30 + strip.height + 30 + 168 + 20), (236, 232, 224))
    cd = ImageDraw.Draw(col)
    title = open(f"xmas/{job}/title.txt").read().strip()
    cd.text((0, 12), f"{chr(65 + k)}. {title}", fill=(30, 30, 30), font=F)
    col.paste(big, (0, 60))
    cd.text((0, 60 + H + 4), "Coming up strip (1.5x)", fill=(60, 60, 60), font=f)
    col.paste(strip, (0, 60 + H + 30))
    yy = 60 + H + 30 + strip.height + 4
    cd.text((0, yy), "Row square (3x)", fill=(60, 60, 60), font=f)
    col.paste(thumb, (0, yy + 26))
    cols.append(col)
gap = 40
S = Image.new("RGB", (sum(c.width for c in cols) + gap * (len(cols) + 1), max(c.height for c in cols) + 2 * gap + 40), (236, 232, 224))
d = ImageDraw.Draw(S)
d.text((gap, 16), "Christmas poster concepts (Codex sol, Modern; shown in both looks). Red dashes = 40% height (faces above it).", fill=(30, 30, 30), font=f)
x = gap
for c in cols: S.paste(c, (x, gap + 30)); x += c.width + gap
S.save(out); print(out, S.size)
