"""Before/after of the new HUD's top-left box (profile chip stretched to the row): python3 -I box_sheet.py
box-before/<profile>-<look>-top.png (before) and box-after/<profile>-<look>-box.png (after) -> box-<look>.png"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

D = Path(__file__).resolve().parent
font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 22)
BG = (40, 40, 46)
ROWS = [("desk-1280", "Desktop 1280 (2x)"), ("desk-1920", "Desktop 1920 (2x)"), ("ipad-1024x768", "iPad 1024x768 (2x)"),
        ("ipad-768x1024", "iPad 768x1024 (2x)"), ("phone-390x844", "Phone 390 (3x)"), ("phone-844x390", "Phone 844x390 (3x)")]


def cell(title, im):
    out = Image.new("RGB", (max(im.width, 420), im.height + 34), BG)
    ImageDraw.Draw(out).text((6, 6), title, fill=(255, 220, 120), font=font)
    out.paste(im.convert("RGB"), (0, 34))
    return out


for look in ("modern", "classic"):
    rows = []
    for profile, label in ROWS:
        after = Image.open(D / f"box-after/{profile}-{look}-box.png")
        before = Image.open(D / f"box-before/{profile}-{look}-top.png").crop((0, 0, after.width, min(after.height, 10_000)))
        if before.height < after.height:
            pad = Image.new("RGB", after.size, BG)
            pad.paste(before, (0, 0))
            before = pad
        parts = [cell(f"BEFORE {label}", before), cell(f"AFTER {label}", after)]
        if profile == "desk-1280":
            parts.append(cell("AFTER, a long name", Image.open(D / f"box-after/{profile}-{look}-box-longname.png")))
        w = sum(p.width for p in parts) + 20 * (len(parts) - 1)
        row = Image.new("RGB", (w, max(p.height for p in parts)), BG)
        x = 0
        for p in parts:
            row.paste(p, (x, 0))
            x += p.width + 20
        rows.append(row)
    sheet = Image.new("RGB", (max(r.width for r in rows), sum(r.height for r in rows) + 24 * len(rows)), BG)
    y = 0
    for r in rows:
        sheet.paste(r, (0, y))
        y += r.height + 24
    sheet.save(D / f"box-{look}.png")
    print("box", look, sheet.size)
