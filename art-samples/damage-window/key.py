# Green-screen key (Pillow only): python3 key.py <in.png> <out.webp> <boxW> <boxH>
import sys
from PIL import Image
src, out, bw, bh = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
im = Image.open(src).convert("RGB")
px = []
for r, g, b in im.getdata():
    m = max(r, b)
    spill = g - m
    if spill < 40:
        a = 255
    else:
        a = max(0, min(255, round(255 * (1.0 - (spill - 40) / 120.0))))
    if spill > 0:
        g = m
    px.append((r, g, b, a))
img = Image.new("RGBA", im.size)
img.putdata(px)
alpha = img.getchannel("A").point(lambda v: 255 if v > 16 else 0)
img = img.crop(alpha.getbbox())
scale = min(bw / img.width, bh / img.height)
size = (max(2, round(img.width * scale / 2) * 2), max(2, round(img.height * scale / 2) * 2))
img = img.resize(size, Image.LANCZOS)
img.save(out, "WEBP", quality=90, method=6)
print(out, img.size)
