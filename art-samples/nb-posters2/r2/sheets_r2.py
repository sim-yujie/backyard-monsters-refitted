"""Round-2 owner sheets. python3 sheets_r2.py <poster>
 sheets/<poster>-r2-concepts.png: today's stand-in (PC + phone card), then the round-2 takes at full poster size.
 sheets/<poster>-r2-ingame.png: today and each take: PC card, PC big view, phone Events tab, phone card (2x), phone big view.
Shots: ../shots/today/ (round 1) and shots/<tag>/ (shoot.mjs, concept 5 = take a / the one Madness, 6 = take b)."""
import os, sys
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__)); R1 = os.path.dirname(HERE)
poster = sys.argv[1]
import json; FINAL = json.load(open(os.path.join(HERE, "final.json")))
F = lambda n: ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', n)
BG = (32, 30, 28); INK = (250, 226, 150); SUB = (220, 220, 220)
TAKES = {"krallen": [("r2a", "c5"), ("r2b", "c6")], "weekend": [("r2a", "c5"), ("r2b", "c6")], "madness": [("r2", "c5")]}[poster]
os.makedirs(os.path.join(HERE, "sheets"), exist_ok=True)
def fit(im, w=None, h=None):
    sc = min((w or 1e9) / im.width, (h or 1e9) / im.height); return im.resize((round(im.width * sc), round(im.height * sc)), Image.LANCZOS)
def shot(tag, device, part):
    base = os.path.join(R1, "shots", "today") if tag == "today" else os.path.join(HERE, "shots", tag)
    p = os.path.join(base, f"{tag}-{poster}-modern-{device}-{part}.png")
    return Image.open(p).convert("RGB") if os.path.exists(p) else None
takes = [(t, open(os.path.join(HERE, poster, t, "title.txt")).read().strip(), Image.open(os.path.join(HERE, poster, t, FINAL[f"{poster}/{t}"]["take"], "poster-game.png")).convert("RGB"), tag) for t, tag in TAKES]
TW, TH, pad, row0h = 900, 1200, 30, 700
W = max(pad + len(takes) * (TW + pad), 1400); H = 80 + row0h + 90 + TH + 70
s = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(s)
d.text((pad, 20), f"{poster.upper()} round 2: today's stand-in, then the new take{'s' if len(takes) > 1 else ''} (Modern, Codex sol)", fill=INK, font=F(36))
x = pad
for lab, im in (("Today, PC card (2x)", shot("today", "pc", "card")), ("Today, phone card (2x)", shot("today", "phone", "card"))):
    if im is None: continue
    im = fit(im, h=row0h - 50); d.text((x, 90), lab, fill=SUB, font=F(26)); s.paste(im, (x, 130)); x += im.width + pad * 2
y = 80 + row0h + 20
for i, (t, title, im, _) in enumerate(takes):
    xx = pad + i * (TW + pad); d.text((xx, y), f"{chr(65 + i) if len(takes) > 1 else ''}{'. ' if len(takes) > 1 else ''}{title}", fill=INK, font=F(38)); s.paste(fit(im, TW, TH), (xx, y + 60))
s.save(os.path.join(HERE, "sheets", f"{poster}-r2-concepts.png")); print("concepts", s.size)
tags = [("today", "Today (stand-in)")] + [(tag, f"{chr(65 + i) + '. ' if len(takes) > 1 else ''}{title}") for i, (_, title, _, tag) in enumerate(takes)]
cols = [("pc", "card", "PC 1280x720: Events tab poster"), ("pc", "big", "PC: big view"), ("phone", "tab", "Phone 390x844: Events tab"), ("phone", "card", "Phone: the card (2x)"), ("phone", "big", "Phone: big view")]
CH = 900; rows = []
for tag, lab in tags:
    ims = [shot(tag, dv, pt) for dv, pt, _ in cols]
    if any(i is not None for i in ims): rows.append((lab, [fit(i, h=CH) if i is not None else None for i in ims]))
widths = [max((r[1][c].width if r[1][c] is not None else 0) for r in rows) for c in range(len(cols))]
W2 = pad + sum(w + pad for w in widths); H2 = 80 + len(rows) * (CH + 110)
s2 = Image.new("RGB", (W2, H2), BG); d2 = ImageDraw.Draw(s2)
d2.text((pad, 20), f"{poster.upper()} round 2: in the game (Modern look), yardtester", fill=INK, font=F(40)); y = 80
for lab, ims in rows:
    d2.text((pad, y + 10), lab, fill=INK, font=F(36)); x = pad
    for c, im in enumerate(ims):
        d2.text((x, y + 58), cols[c][2], fill=SUB, font=F(22))
        if im is not None: s2.paste(im, (x, y + 95))
        x += widths[c] + pad
    y += CH + 110
s2.save(os.path.join(HERE, "sheets", f"{poster}-r2-ingame.png")); print("ingame", s2.size)
for n in ("concepts", "ingame"):
    im = Image.open(os.path.join(HERE, "sheets", f"{poster}-r2-{n}.png")); im.save(os.path.join(HERE, "sheets", f"{poster}-r2-{n}.jpg"), quality=88)
