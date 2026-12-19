"""Likeness check sheet: reference crops beside take crops, each row at one height; "|" starts a new row.
python3 likeness.py out.png "Title" H file[:x0,y0,x1,y1][=label] ... | file... (boxes as fractions 0-1 of the image)"""
import sys
from PIL import Image, ImageDraw, ImageFont
F = lambda n: ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', n)
out, title, H = sys.argv[1], sys.argv[2], int(sys.argv[3])
rows, cur = [], []
for spec in sys.argv[4:]:
    if spec == "|": rows.append(cur); cur = []; continue
    spec, _, label = spec.partition("=")
    f, _, box = spec.partition(":")
    im = Image.open(f).convert("RGB")
    if box:
        x0, y0, x1, y1 = map(float, box.split(","))
        im = im.crop((int(x0 * im.width), int(y0 * im.height), int(x1 * im.width), int(y1 * im.height)))
    cur.append((im.resize((round(im.width * H / im.height), H), Image.LANCZOS), label))
rows.append(cur)
pad = 24
W = max(pad + sum(t.width + pad for t, _ in r) for r in rows)
s = Image.new("RGB", (W, 80 + len(rows) * (H + 70)), (32, 30, 28)); d = ImageDraw.Draw(s)
d.text((pad, 20), title, fill=(250, 226, 150), font=F(38))
y = 80
for r in rows:
    x = pad
    for t, lab in r:
        d.text((x, y), lab, fill=(225, 225, 225), font=F(28)); s.paste(t, (x, y + 45)); x += t.width + pad
    y += H + 70
s.save(out); s.save(out[:-4] + ".jpg", quality=88); print(out, s.size)
