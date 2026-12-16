"""Owner sheets per poster. python3 sheets.py <poster> [look=modern]
 sheets/<poster>-concepts.png : today's stand-in (PC card + phone card) + the 4 concepts at full poster size.
 sheets/<poster>-ingame.png   : per concept (and today): PC card, PC big view, phone Events tab, phone card, phone big view.
Shots come from shots/<tag>/<tag>-<poster>-<look>-<device>-<card|big|tab>.png (shoot.mjs)."""
import os, sys
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
poster = sys.argv[1]; look = sys.argv[2] if len(sys.argv) > 2 else "modern"
F = lambda n: ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', n)
BG = (32, 30, 28); INK = (250, 226, 150); SUB = (220, 220, 220)
os.makedirs(os.path.join(HERE, "sheets"), exist_ok=True)

def fit(im, w=None, h=None):
    sc = min((w or 1e9) / im.width, (h or 1e9) / im.height)
    return im.resize((round(im.width * sc), round(im.height * sc)), Image.LANCZOS)

def shot(tag, device, part):
    p = os.path.join(HERE, "shots", tag, f"{tag}-{poster}-{look}-{device}-{part}.png")
    return Image.open(p).convert("RGB") if os.path.exists(p) else None

titles = [open(os.path.join(HERE, poster, f"m{k}", "title.txt")).read().strip() for k in range(1, 5)]
takes = []
for k in range(1, 5):
    f = os.path.join(HERE, poster, f"m{k}", "poster.png")  # the 3:4 crop; the raw take when it is 3:4 already
    if not os.path.exists(f): f = os.path.join(HERE, poster, f"m{k}", f"{poster}-m{k}.png")
    takes.append(Image.open(f).convert("RGB") if os.path.exists(f) else None)

# Sheet 1: concepts
TW, TH = 900, 1200  # each concept at 900x1200 (above the game's 720x960 file)
pad = 30
W = pad + 4 * (TW + pad)
today_pc = shot("today", "pc", "card"); today_ph = shot("today", "phone", "card")
row0h = 700
H = 80 + row0h + 90 + TH + 70
s = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(s)
d.text((pad, 20), f"{poster.upper()}: today's stand-in (Modern), then 4 new concepts (Codex sol)", fill=INK, font=F(40))
x = pad
for lab, im in (("Today, PC card (2x)", today_pc), ("Today, phone card (2x)", today_ph)):
    if im is None: continue
    im = fit(im, h=row0h - 50)
    d.text((x, 90), lab, fill=SUB, font=F(26)); s.paste(im, (x, 130)); x += im.width + pad * 2
y = 80 + row0h + 20
for k, (t, im) in enumerate(zip(titles, takes), 1):
    xx = pad + (k - 1) * (TW + pad)
    d.text((xx, y), f"{k}. {t}", fill=INK, font=F(38))
    if im is not None: s.paste(fit(im, TW, TH), (xx, y + 60))
s.save(os.path.join(HERE, "sheets", f"{poster}-concepts.png")); print("sheets", poster, "concepts", s.size)

# Sheet 2: in-game
tags = [("today", "Today (stand-in)")] + [(f"c{k}", f"{k}. {t}") for k, t in enumerate(titles, 1)]
cols = [("pc", "card", "PC 1280x720: Events tab poster"), ("pc", "big", "PC: big view"), ("phone", "tab", "Phone 390x844: Events tab"), ("phone", "card", "Phone: the card (2x)"), ("phone", "big", "Phone: big view")]
CH = 900
rows = []
for tag, lab in tags:
    ims = [shot(tag, dev, part) for dev, part, _ in cols]
    if all(i is None for i in ims): continue
    rows.append((lab, [fit(i, h=CH) if i is not None else None for i in ims]))
widths = [max((r[1][c].width if r[1][c] is not None else 0) for r in rows) for c in range(len(cols))]
W2 = pad + sum(w + pad for w in widths); H2 = 80 + len(rows) * (CH + 110)
s2 = Image.new("RGB", (W2, H2), BG); d2 = ImageDraw.Draw(s2)
d2.text((pad, 20), f"{poster.upper()}: in the game (Modern look), yardtester", fill=INK, font=F(40))
y = 80
for lab, ims in rows:
    d2.text((pad, y + 10), lab, fill=INK, font=F(36))
    x = pad
    for c, im in enumerate(ims):
        d2.text((x, y + 58), cols[c][2], fill=SUB, font=F(22))
        if im is not None: s2.paste(im, (x, y + 95))
        x += widths[c] + pad
    y += CH + 110
s2.save(os.path.join(HERE, "sheets", f"{poster}-ingame.png")); print("sheets", poster, "ingame", s2.size)
