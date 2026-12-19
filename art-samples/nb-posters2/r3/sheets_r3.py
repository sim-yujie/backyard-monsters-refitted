"""Round-3 owner sheets. python3 sheets_r3.py <poster>   (krallen, madness, weekend, rookie)
 sheets/<poster>-r3-concepts.png: each final, Modern beside Classic, at full poster size.
 sheets/<poster>-r3-ingame.png: each final in each look: PC card, PC big view, phone Events tab, phone card (2x), phone big view.
Pictures: the 720x960 game files in web/public/noticeboard; shots from shoot.mjs in shots/<a|b>-<look>/."""
import os, sys
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__)); WT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
NB = os.path.join(WT, "web", "public", "noticeboard")
poster = sys.argv[1]
F = lambda n: ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', n)
BG = (32, 30, 28); INK = (250, 226, 150); SUB = (220, 220, 220)
FILE = {"krallen": "krallen", "madness": "monster-madness", "weekend": "weekend", "rookie": "rookie"}[poster]
TITLE = {"krallen": None, "madness": "Korath's fire", "weekend": "A. Worker rush", "rookie": "4. The road ahead"}[poster]
FINALS = ([("a", "A. The stalk", FILE), ("b", "B. The raid", "krallen-b")] if poster == "krallen" else [("a", TITLE, FILE)])
os.makedirs(os.path.join(HERE, "sheets"), exist_ok=True)
def fit(im, w=None, h=None):
    sc = min((w or 1e9) / im.width, (h or 1e9) / im.height); return im.resize((round(im.width * sc), round(im.height * sc)), Image.LANCZOS)
def art(file, look):
    p = os.path.join(NB, f"poster-{file}-{look}.webp"); return Image.open(p).convert("RGB") if os.path.exists(p) else None
def shot(take, look, device, part):
    p = os.path.join(HERE, "shots", f"{take}-{look}", f"{take}-{look}-{poster}-{look}-{device}-{part}.png")
    return Image.open(p).convert("RGB") if os.path.exists(p) else None
# concepts
TW, TH, pad = 720, 960, 30
cols = [(k, lab, f, look) for k, lab, f in FINALS for look in ("modern", "classic")]
W = pad + len(cols) * (TW + pad); H = 80 + 60 + TH + 40
s = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(s)
d.text((pad, 20), f"{poster.upper()} round 3: the final{'s' if len(FINALS) > 1 else ''}, Modern and Classic (Codex sol)", fill=INK, font=F(36))
for i, (k, lab, f, look) in enumerate(cols):
    x = pad + i * (TW + pad); d.text((x, 90), f"{lab}: {look.capitalize()}", fill=INK, font=F(30))
    im = art(f, look)
    if im is not None: s.paste(fit(im, TW, TH), (x, 140))
s.save(os.path.join(HERE, "sheets", f"{poster}-r3-concepts.png")); print("concepts", s.size)
# in-game
cols = [("pc", "card", "PC 1280x720: Events tab card"), ("pc", "big", "PC: big view"), ("phone", "tab", "Phone 390x844: Events tab"), ("phone", "card", "Phone: the card (2x)"), ("phone", "big", "Phone: big view")]
CH = 900; rows = []
for k, lab, _ in FINALS:
    for look in ("modern", "classic"):
        ims = [shot(k, look, dv, pt) for dv, pt, _ in cols]
        if any(i is not None for i in ims): rows.append((f"{lab}: {look.capitalize()}", [fit(i, h=CH) if i is not None else None for i in ims]))
if rows:
    widths = [max((r[1][c].width if r[1][c] is not None else 0) for r in rows) for c in range(len(cols))]
    W2 = pad + sum(w + pad for w in widths); H2 = 80 + len(rows) * (CH + 110)
    s2 = Image.new("RGB", (W2, H2), BG); d2 = ImageDraw.Draw(s2)
    d2.text((pad, 20), f"{poster.upper()} round 3: in the game, both looks (yardtester)", fill=INK, font=F(40)); y = 80
    for lab, ims in rows:
        d2.text((pad, y + 10), lab, fill=INK, font=F(36)); x = pad
        for c, im in enumerate(ims):
            d2.text((x, y + 58), cols[c][2], fill=SUB, font=F(22))
            if im is not None: s2.paste(im, (x, y + 95))
            x += widths[c] + pad
        y += CH + 110
    s2.save(os.path.join(HERE, "sheets", f"{poster}-r3-ingame.png")); print("ingame", s2.size)
for n in ("concepts", "ingame"):
    p = os.path.join(HERE, "sheets", f"{poster}-r3-{n}.png")
    if os.path.exists(p): Image.open(p).save(p[:-4] + ".jpg", quality=88)
