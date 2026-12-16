"""Owner sheets from shoot-final.mjs's pictures: python3 -I sheets.py
  hud-<desktop|ipad|phone>-<look>.png   the new HUD's top at each screen size (no guides)
  centring-<look>.png                   the top bar at 2x (desktop 1280) and 3x (phone 390) with a thin line at
                                        each icon's middle (cyan) and its numbers' middle (magenta), and the gap
  before-after-<look>.png               round 1's shots of today's piles against the new icons, same spots
  panels-<look>.png                     a Build menu cost panel and an upgrade window at 2x
"""
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

D = Path(__file__).resolve().parent
G = D / "game"
TODAY = D.parent / "shots/game"
F = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
font = ImageFont.truetype(F, 30)
small = ImageFont.truetype(F, 22)
BG = (40, 40, 46)


def titled(title, im, width=None):
    if width and im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    out = Image.new("RGB", (im.width, im.height + 50), BG)
    ImageDraw.Draw(out).text((10, 10), title, fill=(255, 220, 120), font=font)
    out.paste(im.convert("RGB"), (0, 50))
    return out


def stack(parts, gap=24):
    w = max(p.width for p in parts)
    out = Image.new("RGB", (w, sum(p.height for p in parts) + gap * (len(parts) - 1)), BG)
    y = 0
    for p in parts:
        out.paste(p, (0, y))
        y += p.height + gap
    return out


def side(parts, gap=24):
    h = max(p.height for p in parts)
    out = Image.new("RGB", (sum(p.width for p in parts) + gap * (len(parts) - 1), h), BG)
    x = 0
    for p in parts:
        out.paste(p, (x, 0))
        x += p.width + gap
    return out


def opened(path):
    return Image.open(path).convert("RGB")


GROUPS = {
    "desktop": [("desk-1280", "Desktop 1280 x 720 (2x)"), ("desk-1920", "Desktop 1920 x 1080 (2x)")],
    "ipad": [("ipad-1024x768", "iPad 1024 x 768 (2x)"), ("ipad-768x1024", "iPad 768 x 1024 (2x)")],
    "phone": [("phone-390x844", "Phone 390 x 844 (3x)"), ("phone-844x390", "Phone 844 x 390 (3x)")],
}
CROP = {"desk-1280": 2, "phone-390x844": 3}

for look in ("modern", "classic"):
    LOOK = look.capitalize()
    for group, profiles in GROUPS.items():
        parts = [titled(f"{label}, {LOOK}, yardtester, new HUD", opened(G / f"{p}-{look}-top.png")) for p, label in profiles]
        stack(parts).save(D / f"hud-{group}-{look}.png")

    # Centring proof: the top bar enlarged, a thin line at each icon's middle and each text block's middle.
    parts = []
    for profile, scale in CROP.items():
        top = opened(G / f"{profile}-{look}-top.png")
        rows = json.loads((G / f"centre-{profile}-{look}.json").read_text())
        y0 = max(0, int(min(r["icon"] for r in rows) * scale) - 40 * scale)
        y1 = min(top.height, int(max(r["icon"] for r in rows) * scale) + 40 * scale)
        x0 = max(0, int(min(r["x0"] for r in rows) * scale) - 12 * scale)
        x1 = min(top.width, int(max(r["x1"] for r in rows) * scale) + 12 * scale)
        crop = top.crop((x0, y0, x1, y1))
        zoom = 2 if profile == "desk-1280" else 1
        crop = crop.resize((crop.width * zoom, crop.height * zoom), Image.LANCZOS)
        k = scale * zoom
        d = ImageDraw.Draw(crop)
        notes = []
        for r in rows:
            yi = (r["icon"] * scale - y0) * zoom
            yt = (r["text"] * scale - y0) * zoom
            ox = x0 * zoom
            d.line(((r["iconX0"] * k - ox - 6, yi), (r["iconX1"] * k - ox + 6, yi)), fill=(0, 255, 255), width=2)
            d.line(((r["textX0"] * k - ox - 6, yt), (r["x1"] * k - ox - 8, yt)), fill=(255, 0, 255), width=2)
            notes.append(f"{r['key']}: {r['icon'] - r['text']:+.1f} px")
        label = f"{'Desktop 1280 at 4x' if zoom == 2 else 'Phone 390 at 3x'}, {LOOK}: cyan = icon middle, magenta = middle of the numbers (amount to income); icon minus numbers: " + ", ".join(notes)
        out = Image.new("RGB", (max(crop.width, 1900), crop.height + 76), BG)
        ImageDraw.Draw(out).text((10, 8), label.split("; icon minus")[0], fill="white", font=small)
        ImageDraw.Draw(out).text((10, 40), "icon minus numbers: " + ", ".join(notes), fill="white", font=small)
        out.paste(crop, (0, 76))
        parts.append(out)
    stack(parts).save(D / f"centring-{look}.png")

    # Before / after in the same spots (round 1 shot today's piles with look B).
    pairs = [
        (TODAY / f"today-{look}-desk-bar@2x.png", G / f"desk-1920-{look}-bar@2x.png", "Top bar, desktop 1920 (2x)"),
        (TODAY / f"today-{look}-phone-bar@3x.png", G / f"phone-390x844-{look}-bar@3x.png", "Top rows, phone 390 (3x)"),
    ]
    parts = []
    for before, after, label in pairs:
        parts.append(titled(f"BEFORE (today's piles): {label}, {LOOK}", opened(before)))
        parts.append(titled(f"AFTER (new icons): {label}, {LOOK}", opened(after)))
    panel = side([
        titled("BEFORE: Build menu, Booby Trap (2x)", opened(TODAY / f"today-{look}-desk-panel@2x.png")),
        titled("AFTER", opened(G / f"desk-1920-{look}-build@2x.png")),
    ])
    parts.append(panel)
    stack(parts, gap=40).save(D / f"before-after-{look}.png")

    # A cost panel and an upgrade window, both at 2x.
    up = G / f"desk-1280-{look}-upgrade@2x.png"
    items = [titled(f"Build menu cost, desktop 1280 (2x), {LOOK}", opened(G / f"desk-1280-{look}-build@2x.png"))]
    if up.exists():
        items.append(titled(f"Upgrade window, desktop 1280 (2x), {LOOK}", opened(up)))
    side(items).save(D / f"panels-{look}.png")
    print("sheets", look)
