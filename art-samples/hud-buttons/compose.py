# Owner sheets from the phone shots in <worktree>/.shots: python3 compose.py
# For each shot <name>.png (390x844 at 3x) writes <name>-dock2x.png (the dock at 2x), and
# compare.png: rows Modern / Classic, columns Today + each style, the dock at 2x, with a real-size strip under it.
import os
from PIL import Image, ImageDraw, ImageFont
WT = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/hud-buttons"
SH = f"{WT}/.shots"
COLS = [("today", "Today (label signs)"), ("a-banner", "A: banner"), ("b-rim", "B: stamped rim"), ("c-plaque", "C: nameplate"), ("d-oneplate", "D: one base plate")]
LOOKS = ["modern", "classic"]
BOX = (0, 1830, 1170, 2532)  # the dock, in 3x pixels
try:
    F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 34)
except OSError:
    F = ImageFont.load_default()
crops = {}
for c, _ in COLS:
    for look in LOOKS:
        p = f"{SH}/{c}-{look}.png"
        if not os.path.exists(p):
            continue
        im = Image.open(p).convert("RGB").crop(BOX)
        two = im.resize((780, 468), Image.LANCZOS)
        two.save(f"{SH}/{c}-{look}-dock2x.png")
        crops[(c, look)] = (two, im.resize((390, 234), Image.LANCZOS))
cols = [c for c in COLS if any((c[0], l) in crops for l in LOOKS)]
W, HD, GAP = 780, 60, 16
sheet = Image.new("RGB", (len(cols) * (W + GAP) + GAP, HD + len(LOOKS) * (468 + 234 + 3 * GAP + 40)), (34, 30, 26))
d = ImageDraw.Draw(sheet)
for i, (c, title) in enumerate(cols):
    x = GAP + i * (W + GAP)
    d.text((x, 12), title, font=F, fill=(255, 230, 170))
    for j, look in enumerate(LOOKS):
        y = HD + j * (468 + 234 + 3 * GAP + 40)
        if (c, look) not in crops:
            continue
        two, one = crops[(c, look)]
        d.text((x, y), f"{look.capitalize()} - 2x", font=ImageFont.truetype(F.path, 24) if hasattr(F, "path") else F, fill=(200, 200, 200))
        sheet.paste(two, (x, y + 30))
        sheet.paste(one, (x, y + 30 + 468 + GAP))
        d.text((x + 400, y + 30 + 468 + GAP + 8), "real size\n(1 CSS px)", font=ImageFont.truetype(F.path, 24) if hasattr(F, "path") else F, fill=(200, 200, 200))
sheet.save(f"{SH}/compare.png")
print("compare.png", sheet.size)

# Point 3 (lead, 15 Dec): per style, Map, Build and More cut from the real phone shot and set in ONE row
# (phone pixels, 3x), Modern row above Classic row: <name>-row.png
DISCS = {"map": (16, 738, 60, 60), "build": (294, 720, 80, 80), "more": (213, 628, 60, 60)}  # CSS px, measured
for c, title in COLS:
    rows = []
    for look in LOOKS:
        p = f"{SH}/{c}-{look}.png"
        if not os.path.exists(p):
            continue
        im = Image.open(p).convert("RGB")
        import json
        rj = p[:-4] + ".json"
        discs = json.load(open(rj)) if os.path.exists(rj) else DISCS
        parts = []
        for n in ["map", "build", "more"]:
            x, y, w, h = discs[n]
            cx = x + w / 2
            half = 44 if n != "build" else 54  # same box width per size, whatever the art's width
            low = 34 if c == "today" else 8   # today's sign hangs under the disc
            parts.append(im.crop((round((cx - half) * 3), (y - 12) * 3, round((cx + half) * 3), (y + h + low) * 3)))
        hh = max(q.height for q in parts)
        row = Image.new("RGB", (sum(q.width for q in parts) + 24 * (len(parts) + 1), hh + 24), (34, 30, 26))
        xx = 24
        for q in parts:
            row.paste(q, (xx, 12 + hh - q.height)); xx += q.width + 24
        rows.append(row)
    if rows:
        out = Image.new("RGB", (max(1500, *(r.width for r in rows)), sum(r.height for r in rows) + 50), (34, 30, 26))
        ImageDraw.Draw(out).text((24, 8), f"{title}: Modern (top), Classic (bottom), phone pixels", font=F, fill=(255, 230, 170))
        y = 50
        for r in rows:
            out.paste(r, (0, y)); y += r.height
        out.save(f"{SH}/{c}-row.png")
        print(f"{c}-row.png", out.size)
