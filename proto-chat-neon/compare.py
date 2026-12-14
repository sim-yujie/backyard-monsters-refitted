"""One comparison sheet per neon direction. Run: python3 -I compare.py <dir> "<title>" "<one-line idea>"."""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
d, title, idea = sys.argv[1], sys.argv[2], sys.argv[3]
R2 = len(sys.argv) > 4 and sys.argv[4] == "r2"
SHOTS = HERE / ("shots-neon-r2" if R2 else "shots")
TODAY = HERE / "today"
FB = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FR = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
big, mid, small = ImageFont.truetype(FB, 64), ImageFont.truetype(FB, 40), ImageFont.truetype(FR, 30)
W, PAD, GAP = 2700, 40, 30

def shot(size, look, state):
    if state.startswith("TODAY"):
        return Image.open(TODAY / f"today--{size}--{look}--{state[6:]}.png").convert("RGB")
    return Image.open(SHOTS / f"{d}--{size}--{look}--{state}.png").convert("RGB")

rows = [
    ("PHONE upright 390x844", [("phone", "modern", "open"), ("phone", "modern", "collapsed"), ("phone", "modern", "full"),
                               ("phone", "classic", "open"), ("phone", "classic", "full")], 1.0),
    ("PHONE sideways 844x390", [("phone-side", "modern", "open"), ("phone-side", "classic", "open"), ("phone-side", "modern", "full")], 1.0),
    ("iPAD 1024x768", [("ipad", "modern", "open"), ("ipad", "classic", "open"), ("ipad", "modern", "collapsed")], None),
    ("PC 1366x768", [("pc", "modern", "open"), ("pc", "classic", "open"), ("pc", "modern", "collapsed")], None),
    ("PC 1920x1080", [("pc-big", "modern", "open"), ("pc-big", "classic", "open"), ("pc-big", "modern", "collapsed")], None),
]

if R2:
    rows = [
        ("PHONE upright 390x844", [("phone", "modern", "TODAY-open"), ("phone", "modern", "open"), ("phone", "modern", "collapsed"),
                                   ("phone", "modern", "full"), ("phone", "classic", "open"), ("phone", "classic", "full")], 1.0),
        ("PHONE sideways 844x390", [("phone-side", "modern", "TODAY-open"), ("phone-side", "modern", "open"), ("phone-side", "classic", "open"), ("phone-side", "modern", "full")], None),
    ] + [(lab, [(sz, "modern", "TODAY-open"), (sz, "modern", "open"), (sz, "classic", "open"), (sz, "modern", "collapsed")], None)
         for lab, sz in [("iPAD 1024x768", "ipad"), ("PC 1366x768", "pc"), ("PC 1920x1080", "pc-big")]]

blocks = []
for label, items, scale in rows:
    ims = [shot(*it) for it in items]
    if scale is None:
        scale = (W - 2 * PAD - GAP * (len(ims) - 1)) / len(ims) / ims[0].width
    ims = [im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS) for im in ims]
    caps = [("TODAY (before) - open" if state.startswith("TODAY") else f"NEW {look.capitalize()} - {state}") if R2 else f"{look.capitalize()} - {state}" for _, look, state in items]
    blocks.append((label, ims, caps))

height = PAD + 90 + 50 + sum(80 + 50 + max(i.height for i in ims) + 30 for _, ims, _ in blocks) + PAD
sheet = Image.new("RGB", (W, height), (245, 243, 238))
dr = ImageDraw.Draw(sheet)
y = PAD
dr.text((PAD, y), title, font=big, fill=(20, 20, 20)); y += 90
dr.text((PAD, y), idea, font=small, fill=(60, 60, 60)); y += 50
for label, ims, caps in blocks:
    y += 20
    dr.text((PAD, y), label, font=mid, fill=(20, 20, 20)); y += 60
    x = PAD
    for im, cap in zip(ims, caps):
        dr.text((x, y), cap, font=small, fill=(80, 80, 80))
        sheet.paste(im, (x, y + 42))
        dr.rectangle([x - 1, y + 41, x + im.width, y + 42 + im.height], outline=(150, 150, 150))
        x += im.width + GAP
    y += 50 + max(i.height for i in ims) + 10
out = HERE / (f"compare-r2-{d}.png" if R2 else f"compare-{d}.png")
sheet.save(out, optimize=True)
print(out, sheet.size)
