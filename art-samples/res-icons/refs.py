"""Reference sheets for the res-icons job (real game art only)."""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

W = Path(__file__).resolve().parents[2]
A = W / "server/public/assets"
I = W / "web/public/ui/icons"
OUT = Path(__file__).resolve().parent / "refs"

def load(p):
    return Image.open(p).convert("RGBA")

def sheet(items, cell, cols, bg, out, label=True):
    rows = (len(items) + cols - 1) // cols
    lh = 22 if label else 0
    im = Image.new("RGBA", (cols * cell, rows * (cell + lh)), bg)
    d = ImageDraw.Draw(im)
    try:
        f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 15)
    except OSError:
        f = ImageFont.load_default()
    for i, (name, p) in enumerate(items):
        x, y = (i % cols) * cell, (i // cols) * (cell + lh)
        a = load(p)
        bb = a.getbbox()
        if bb:
            a = a.crop(bb)
        s = min((cell - 16) / a.width, (cell - 16) / a.height)
        a = a.resize((max(1, round(a.width * s)), max(1, round(a.height * s))), Image.LANCZOS)
        im.alpha_composite(a, (x + (cell - a.width) // 2, y + (cell - a.height) // 2))
        if label:
            d.text((x + 6, y + cell), name, fill=(240, 240, 240) if sum(bg[:3]) < 300 else (20, 20, 20), font=f)
    im.convert("RGB").save(out)
    print(out, im.size)

today = [(n.capitalize(), A / f"popups/resource{n}.png") for n in ("twigs", "pebbles", "putty", "goo")]
sheet(today, 256, 4, (60, 60, 66, 255), OUT / "ref-today-piles.png")

classic = [
    ("Flash loot", A / "popups/loot.png"),
    ("Flash gold coin", A / "popups/goldcoin.png"),
    ("Flash gatherer", A / "popups/gatherer.png"),
    ("Flash burger", A / "popups/burger.png"),
    ("Flash hourglass", A / "popups/hourglass.png"),
    ("Flash duct tape", A / "popups/duct-tape.png"),
    ("Flash mushroom", A / "popups/goldmushroom.png"),
    ("Flash shotgun", A / "popups/shotgun.png"),
    ("Flash bolt", A / "popups/lab_bolt.png"),
    ("Flash margarita", A / "popups/margarita.png"),
    ("Classic goals icon", I / "goalsclassic-64.webp"),
    ("Classic outpost icon", I / "outpostclassic-64.webp"),
]
sheet(classic, 256, 4, (60, 60, 66, 255), OUT / "ref-classic-ui.png")

modern = [
    ("Twig Snapper", A / "buildings/twigsnapper.v2/top.3d1@2x.webp"),
    ("Pebble Shiner", A / "buildings/pebbleshiner.v2/top.3d1@2x.webp"),
    ("Putty Squisher", A / "buildings/puttysquisher.v2/top.3d1@2x.webp"),
    ("Goo Factory", A / "buildings/goofactory.v2/top.3d1@2x.webp"),
    ("Modern goals icon", I / "goals-64.webp"),
    ("Modern outpost icon", I / "outpost-64.webp"),
    ("Modern health icon", I / "health-64.webp"),
    ("Modern income icon", I / "income-64.webp"),
]
sheet(modern, 256, 4, (60, 60, 66, 255), OUT / "ref-modern-ui.png")
