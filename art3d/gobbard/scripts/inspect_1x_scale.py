#!/usr/bin/env python3
"""Build a self-inspection sheet in work/ comparing Gobbard 1x & 4x beside real Inferno refs on lava ground."""
import os
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
REPO = os.path.abspath(os.path.join(BASE, "..", ".."))
LAVA = os.path.join(REPO, "server/public/assets/yardbg/lava/2169_inferno_lava1_inferno_lava1.png")
REFS = os.path.join(BASE, "refs", "inferno-sprites")
REV = os.path.join(BASE, "review")
WORK = os.path.join(BASE, "work")


def trim(im):
    bb = im.getchannel("A").getbbox()
    return im.crop(bb) if bb else im


def lava_bg(w, h):
    t = Image.open(LAVA).convert("RGBA")
    bg = Image.new("RGBA", (w, h))
    for y in range(0, h, t.height):
        for x in range(0, w, t.width):
            bg.alpha_composite(t, (x, y))
    return bg


def make_row(items, scale, gap):
    ims = [(n, i.resize((i.width * scale, i.height * scale), Image.NEAREST) if scale > 1 else i) for n, i in items]
    hmax = max(i.height for _, i in ims)
    W = sum(i.width for _, i in ims) + gap * (len(ims) + 1)
    H = hmax + 2 * gap + 22
    bg = lava_bg(W, H)
    d = ImageDraw.Draw(bg)
    x = gap
    for n, i in ims:
        bg.alpha_composite(i, (x, gap + hmax - i.height))
        d.text((x + 2, H - 18), n, fill=(245, 240, 230))
        x += i.width + gap
    return bg


items_1x = [
    ("Grokus", trim(Image.open(os.path.join(REFS, "grokus-heading6@1x.png")).convert("RGBA"))),
    ("GOBBARD-Mod", trim(Image.open(os.path.join(REV, "modern-still@1x.png")).convert("RGBA"))),
    ("GOBBARD-Cls", trim(Image.open(os.path.join(REV, "classic-still@1x.png")).convert("RGBA"))),
    ("Sabnox", trim(Image.open(os.path.join(REFS, "sabnox-heading6@1x.png")).convert("RGBA"))),
    ("KingWormzer", trim(Image.open(os.path.join(REFS, "kingwormzer-heading6@1x.png")).convert("RGBA"))),
]

r1 = make_row(items_1x, 1, 16)
r4 = make_row(items_1x, 4, 28)
W = max(r1.width, r4.width)
out = Image.new("RGB", (W, r1.height + r4.height + 16), (32, 28, 26))
out.paste(r1.convert("RGB"), (0, 0))
out.paste(r4.convert("RGB"), (0, r1.height + 16))
dst = os.path.join(WORK, "inspect_1x_vs_inferno.png")
out.save(dst)
print("WROTE", dst)
