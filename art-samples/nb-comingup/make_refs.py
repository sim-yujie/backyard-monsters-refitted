"""Reference sheets for the Christmas poster concepts. Run from the worktree root: python3 art-samples/nb-comingup/make_refs.py"""
from PIL import Image, ImageDraw, ImageFont
import os
OUT = "art-samples/nb-comingup/refs"
FONT = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 26)

def sheet(items, cell_h, title, out, bg=(226, 224, 220)):
    ims = []
    for path, label in items:
        im = Image.open(path).convert("RGBA")
        scale = cell_h / im.height
        ims.append((im.resize((max(1, round(im.width * scale)), cell_h), Image.LANCZOS), label))
    pad = 30
    widths = [max(i.width, round(FONT.getlength(l))) for i, l in ims]
    W = max(sum(widths) + pad * (len(ims) + 1), round(FONT.getlength(title)) + 2 * pad)
    H = cell_h + 120
    s = Image.new("RGBA", (W, H), bg + (255,))
    d = ImageDraw.Draw(s)
    d.text((pad, 12), title, fill=(30, 30, 30), font=FONT)
    x = pad
    for (im, label), w in zip(ims, widths):
        s.alpha_composite(im, (x + (w - im.width) // 2, 54))
        d.text((x, 54 + cell_h + 10), label, fill=(30, 30, 30), font=FONT)
        x += w + pad
    s.convert("RGB").save(out)
    print(out, s.size)

A = "server/public/assets"
sheet([
    (f"{A}/specialevent/christmas/present.modern@2x.webp", "Present"),
    (f"{A}/specialevent/christmas/golden-present.png", "Golden present"),
    (f"{A}/buildings/decorations/winter/christmas-tree.modern@2x.webp", "Christmas Tree"),
    (f"{A}/buildings/decorations/winter/snowman.modern@2x.webp", "Snowman"),
    (f"{A}/buildings/decorations/winter/lamp-post.modern@2x.webp", "Lamp Post with Lights"),
    (f"{A}/buildings/decorations/winter/present-pile.modern@2x.webp", "Present Pile"),
], 300, "CHRISTMAS IN THE GAME: the yard's presents (tap one, a worker picks it) and the winter decorations", f"{OUT}/christmas-ref.png")

sheet([
    ("web/public/noticeboard/poster-weekend-modern.webp", "Weekend (approved)"),
    ("web/public/noticeboard/poster-rookie-modern.webp", "Rookie Pass (approved)"),
    ("web/public/noticeboard/poster-krallen-modern.webp", "Krallen (approved)"),
], 640, "OUR APPROVED POSTERS: match this finish, quality, format and framing", f"{OUT}/finish-posters.png")
