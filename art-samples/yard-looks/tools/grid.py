"""2x2 grid of takes A-D for one state: python3 tools/grid.py <dir> <state> <out> [scale] [suffix]"""
import sys
from PIL import Image, ImageDraw, ImageFont
d, state, out = sys.argv[1:4]
sc = float(sys.argv[4]) if len(sys.argv) > 4 else 1.0
suf = sys.argv[5] if len(sys.argv) > 5 else ""
NAMES = {"a": "A  Honeyglass Hollow", "b": "B  Cobalt Watch", "c": "C  After the Squall", "d": "D  Copper Moon"}
ims = [Image.open(f"{d}/{t}-{state}{suf}.png").convert("RGB") for t in "abcd"]
w, h = round(ims[0].width * sc), round(ims[0].height * sc)
g = Image.new("RGB", (w * 2 + 8, h * 2 + 8), (10, 10, 14))
try:
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", max(16, round(28 * sc)))
except OSError:
    font = ImageFont.load_default()
for i, (t, im) in enumerate(zip("abcd", ims)):
    x, y = (i % 2) * (w + 8), (i // 2) * (h + 8)
    g.paste(im.resize((w, h), Image.LANCZOS), (x, y))
    dr = ImageDraw.Draw(g)
    tw = dr.textlength(NAMES[t], font=font)
    dr.rectangle((x + 10, y + h - 50 * sc - 10, x + 30 + tw, y + h - 10), fill=(0, 0, 0))
    dr.text((x + 20, y + h - 46 * sc - 10), NAMES[t], fill=(255, 255, 255), font=font)
g.save(out)
print(out, g.size)
