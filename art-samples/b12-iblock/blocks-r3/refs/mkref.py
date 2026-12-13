"""mkref.py (round 3): overworld wall ladder (the yardstick) + today's Inferno Blocks 1-3 (run from this folder)."""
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
MAG = (255, 0, 255, 255); DARK = (40, 24, 20, 255)
OWM = [f"walls/top.3d{n}@2x.webp" for n in range(1, 6)]
OWF = ["walls/top.1.png", "walls/top.2.png", "walls/top.3.png", "walls/top.4.v2.png", "walls/top.5.png"]
INM = [f"iwalls/top.3d{n}@2x.webp" for n in range(1, 4)]
INF = [f"iwalls/top.{n}.v2.png" for n in range(1, 4)]
L5 = [f"Wall {n}" for n in range(1, 6)]
row(OWM, 3.0, "ref-overworld-modern.png", MAG, labels=L5)
row(OWF, 6.0, "ref-overworld-flash.png", MAG, labels=L5)
row(OWM, 0.5, "ref-overworld-modern-1x.png", DARK, gap=12)
row(INM, 3.0, "ref-inferno-blocks1-3.png", MAG, labels=["Block 1", "Block 2", "Block 3"])
row(INF, 6.0, "ref-inferno-flash1-3.png", MAG, labels=["Block 1", "Block 2", "Block 3"])
row(["itownhall/top.c7@2x.webp", "itownhall/top.c8@2x.webp", "itownhall/top.c9@2x.webp", "itownhall/top.c10@2x.webp"], 0.8, "ref-underhall7-10.png", DARK)
row(["iwalls/top.3d3@2x.webp"], 4.0, "base-l3.png", MAG)
