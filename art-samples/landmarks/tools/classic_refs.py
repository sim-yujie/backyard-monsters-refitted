"""classic_refs.py OUT NAME NAME NAME NAME : the Modern renders of four landmarks in a numbered 2x2 grid, the
reference Codex paints the Classic look from (same layout as the sheet it is asked for)."""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
out, names = sys.argv[1], sys.argv[2:]
cw, ch = 640, 480
im = Image.new("RGBA", (cw * 2, ch * 2), (200, 200, 196, 255))
g = ImageDraw.Draw(im)
f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 34)
for i, n in enumerate(names):
    a = Image.open(ROOT / "render" / n / "alone.png").convert("RGBA")
    a = a.crop(a.getbbox())
    k = min((cw - 80) / a.width, (ch - 80) / a.height)
    a = a.resize((round(a.width * k), round(a.height * k)), Image.LANCZOS)
    x, y = (i % 2) * cw, (i // 2) * ch
    im.alpha_composite(a, (x + (cw - a.width) // 2, y + (ch - a.height) // 2 + 20))
    g.text((x + 16, y + 10), str(i + 1), font=f, fill=(30, 30, 30))
im.save(out)
print(out, im.size)
