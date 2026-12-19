"""mkref.py: reference sheets of the REAL Inferno block / hall art for sol (run from this folder)."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
B = Path(__file__).resolve().parents[4] / "server/public/assets/buildings"
F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 22)
def row(files, scale, out, bg, gap=40, labels=None):
    ims = [Image.open(B / f).convert("RGBA") for f in files]
    ims = [i.resize((round(i.width * scale), round(i.height * scale)), Image.LANCZOS) for i in ims]
    top = 40 if labels else 0
    H = max(i.height for i in ims) + 2 * gap + top; Wd = sum(i.width for i in ims) + gap * (len(ims) + 1)
    s = Image.new("RGBA", (Wd, H), bg); x = gap; d = ImageDraw.Draw(s)
    for n, i in enumerate(ims):
        s.alpha_composite(i, (x, H - gap - i.height))
        if labels: d.text((x, 10), labels[n], font=F, fill=(255, 255, 255))
        x += i.width + gap
    s.convert("RGB").save(out); print(out, s.size)
MAG = (255, 0, 255, 255)
row(["iwalls/top.3d1@2x.webp", "iwalls/top.3d2@2x.webp", "iwalls/top.3d3@2x.webp"], 3.0, "ref-modern-blocks1-3.png", MAG)
row(["iwalls/top.1.v2.png", "iwalls/top.2.v2.png", "iwalls/top.3.v2.png"], 6.0, "ref-flash-blocks1-3.png", MAG)
row(["itownhall/top.c7@2x.webp", "itownhall/top.c8@2x.webp", "itownhall/top.c9@2x.webp", "itownhall/top.c10@2x.webp"], 0.8, "ref-underhall7-10.png", (40, 24, 20, 255))
row(["iwalls/top.3d3@2x.webp"], 4.0, "base-l3.png", MAG)
