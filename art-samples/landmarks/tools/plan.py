"""plan.py : the plain OSM base shape of a landmark, seen from above: every part's outline from parts/<name>.json,
shaded by its height (light = tall), with a 10 m scale bar and the credit. Out: plans/<name>.png (600 x 600).

    python -I plan.py NAME [NAME ...] | all
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
PARTS = HERE.parent / "parts"
OUT = HERE.parent / "plans"
S = 600


def font(size):
    for f in ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"):
        if Path(f).exists():
            return ImageFont.truetype(f, size)
    return ImageFont.load_default()


def draw(name):
    d = json.loads((PARTS / f"{name}.json").read_text())
    pts = [q for p in d["parts"] for r in p["rings"] for q in r["pts"]]
    ext = max(max(abs(q[0]) for q in pts), max(abs(q[1]) for q in pts)) * 1.08
    k = (S / 2 - 20) / ext
    im = Image.new("RGB", (S, S), (246, 244, 238))
    g = ImageDraw.Draw(im)
    zs = [p["z1"] or 0 for p in d["parts"]]
    zmax = max(zs + [1])
    for p in sorted(d["parts"], key=lambda p: p["z1"] or 0):
        z = p["z1"] or 0
        shade = int(150 + 90 * z / zmax)
        for r in p["rings"]:
            xy = [(S / 2 + q[0] * k, S / 2 - q[1] * k) for q in r["pts"]]
            if len(xy) < 2:
                continue
            if r["role"] == "outer" and len(xy) > 2:
                g.polygon(xy, fill=(shade - 40, shade - 50, shade - 70), outline=(60, 52, 44))
            elif r["role"] == "inner" and len(xy) > 2:
                g.polygon(xy, fill=(246, 244, 238), outline=(60, 52, 44))
            else:
                g.line(xy, fill=(90, 60, 40), width=3)
    bar = 10 * k
    while bar < 40:
        bar *= 5
    m = round(bar / k)
    g.line([(20, S - 24), (20 + bar, S - 24)], fill=(0, 0, 0), width=3)
    g.text((24 + bar, S - 34), f"{m} m", fill=(0, 0, 0), font=font(16))
    g.text((20, 12), f"{d['title']}  ({len(d['parts'])} OSM parts, {d['osm']})", fill=(0, 0, 0), font=font(16))
    g.text((S - 238, S - 24), "© OpenStreetMap contributors", fill=(60, 60, 60), font=font(14))
    OUT.mkdir(exist_ok=True)
    im.save(OUT / f"{name}.png")


if __name__ == "__main__":
    for n in ([p.stem for p in sorted(PARTS.glob("*.json"))] if sys.argv[1:] == ["all"] else sys.argv[1:]):
        draw(n)
        print("plan", n)
