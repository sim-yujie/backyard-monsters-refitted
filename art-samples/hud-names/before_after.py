"""Before/after sheets of the dock, one per look: python3 before_after.py <before dir> <after dir> <out dir>

Each row is one screen (shoot2.mjs names): before on the left, after on the right, at the same scale,
whole screens (CSS px scale, the big computer at 0.6)."""
import os
import sys
from PIL import Image, ImageDraw

sys.path.insert(0, "/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts")
import artlib  # noqa: E402

before, after, out = sys.argv[1:4]
LABELS = sys.argv[4:6] if len(sys.argv) > 5 else ("before", "after")
os.makedirs(out, exist_ok=True)
CASES = [("phone", 1 / 3, None), ("phone-fan", 1 / 3, None), ("phone-side", 1 / 3, None),
         ("phone-side-fan", 1 / 3, None), ("desktop", 0.75, None), ("desktop-hd", 0.5, None),
         ("ipad", 0.375, None), ("inferno-phone", 1 / 3, None), ("inferno-desktop", 0.75, None)]
for look in ("modern", "classic"):
    rows = []
    for case, k, band in CASES:
        name = f"{case.replace('-fan', '')}-{look}{'-fan' if case.endswith('-fan') else ''}.png"
        pair = []
        for d in (before, after):
            path = os.path.join(d, name)
            if not os.path.exists(path):
                break
            im = Image.open(path).convert("RGBA")
            if band:
                x0, y0, x1, y1 = band
                im = im.crop((round(x0 * im.width), round(y0 * im.height), round(x1 * im.width), round(y1 * im.height)))
            pair.append(im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS))
        if len(pair) != 2:
            continue
        w = pair[0].width + pair[1].width + 30
        row = Image.new("RGBA", (w, max(p.height for p in pair) + 26), (236, 232, 222, 255))
        d = ImageDraw.Draw(row)
        f = artlib.font(16)
        d.text((4, 2), f"{case}: {LABELS[0]}", fill=artlib.INK, font=f)
        d.text((pair[0].width + 34, 2), LABELS[1], fill=artlib.INK, font=f)
        row.alpha_composite(pair[0], (0, 24))
        row.alpha_composite(pair[1], (pair[0].width + 30, 24))
        rows.append(row)
    if rows:
        sheet = artlib.stack(rows, gap=16)
        sheet.save(os.path.join(out, f"before-after-{look}.png"))
        print(look, sheet.size)
