"""Assemble labelled Review Desk sheets for Gobbard round N from neon's renders (no art changes).

Usage: python3 compose_desk.py <round-tag>   (run from art3d/gobbard/)
Reads review/modern-still@{1x,4x}.png, review/classic-still@{1x,4x}.png, review/turnaround-8.png,
refs/concept/gobbard-t3-full.png, refs/inferno-sprites/<name>-heading6@{1x,4x}.png.
Writes desk/<tag>-*.png.
"""
import os, sys
from PIL import Image, ImageDraw, ImageFont

TAG = sys.argv[1] if len(sys.argv) > 1 else 'r1'
os.makedirs('desk', exist_ok=True)
BG = (40, 34, 31, 255)
INK = (245, 240, 230)
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
LAVA = '../../server/public/assets/yardbg/lava/2169_inferno_lava1_inferno_lava1.png'


def font(sz=44):
    return ImageFont.truetype(FONT, sz)


def trim(im):
    bb = im.getchannel('A').getbbox()
    return im.crop(bb) if bb else im


def lava(w, h):
    t = Image.open(LAVA).convert('RGBA')
    g = Image.new('RGBA', (w, h))
    for y in range(0, h, t.height):
        for x in range(0, w, t.width):
            g.alpha_composite(t, (x, y))
    return g


def titled(img, text, sz=44):
    pad = 16
    t = Image.new('RGBA', (max(img.width, 10), sz + 2 * pad), BG)
    ImageDraw.Draw(t).text((pad, pad), text, font=font(sz), fill=INK)
    w = max(img.width, ImageDraw.Draw(t).textlength(text, font=font(sz)) + 2 * pad)
    out = Image.new('RGBA', (int(w), img.height + t.height), BG)
    out.alpha_composite(t)
    out.alpha_composite(img.convert('RGBA'), (0, t.height))
    return out


def row_on_lava(items, scale, gap, label=True, sz=44):
    """items: [(label, RGBA trimmed at 1x)], drawn at integer scale (nearest) on lava, bottoms aligned."""
    ims = [(l, i.resize((i.width * scale, i.height * scale), Image.NEAREST) if scale > 1 else i) for l, i in items]
    hmax = max(i.height for _, i in ims)
    lab_h = (sz + 24) if label else 0
    colw = [max(i.width, int(ImageDraw.Draw(Image.new('RGB', (1, 1))).textlength(l, font=font(sz))) if label else 0) for l, i in ims]
    W = sum(colw) + gap * (len(ims) + 1)
    H = hmax + 2 * gap + lab_h
    g = lava(W, H)
    d = ImageDraw.Draw(g)
    x = gap
    for (l, i), cw in zip(ims, colw):
        g.alpha_composite(i, (x + (cw - i.width) // 2, gap + hmax - i.height))
        if label:
            d.text((x + cw // 2, H - 10), l, font=font(sz), fill=INK, anchor='ms', stroke_width=3, stroke_fill=(0, 0, 0))
        x += cw + gap
    return g


def stack(blocks, gap=24):
    W = max(b.width for b in blocks)
    H = sum(b.height for b in blocks) + gap * (len(blocks) - 1)
    out = Image.new('RGBA', (W, H), BG)
    y = 0
    for b in blocks:
        out.alpha_composite(b, (0, y))
        y += b.height + gap
    return out


def side(blocks, gap=24):
    H = max(b.height for b in blocks)
    W = sum(b.width for b in blocks) + gap * (len(blocks) - 1)
    out = Image.new('RGBA', (W, H), BG)
    x = 0
    for b in blocks:
        out.alpha_composite(b, (x, 0))
        x += b.width + gap
    return out


R = 'refs/inferno-sprites/'
neigh = [('Grokus', 'grokus'), ('Sabnox', 'sabnox'), ('King Wormzer', 'kingwormzer')]
g1 = trim(Image.open('review/modern-still@1x.png').convert('RGBA'))
g4 = trim(Image.open('review/modern-still@4x.png').convert('RGBA'))

# 1) size beside real Inferno monsters: true size (shown 1:1) and 4x enlarged (nearest)
items = [(n, trim(Image.open(f'{R}{f}-heading6@1x.png').convert('RGBA'))) for n, f in neigh]
items.insert(1, ('GOBBARD', g1))
true = row_on_lava(items, 1, 20, label=False)
big = row_on_lava(items, 4, 40)
sheet = stack([titled(true, 'True game size (1x): Grokus, GOBBARD, Sabnox, King Wormzer'),
               titled(big, 'Same, enlarged 4x (hard pixels)')])
sheet.convert('RGB').save(f'desk/{TAG}-size-vs-inferno.png')

# 2) beside the concept (take 3)
con = Image.open('refs/concept/gobbard-t3-full.png').convert('RGBA')
h = 560
con = con.resize((round(con.width * h / con.height), h), Image.LANCZOS)
k = h / g4.height
g4b = g4.resize((round(g4.width * k), h), Image.LANCZOS)
pane = Image.new('RGBA', (g4b.width + 40, h + 40), (205, 205, 205, 255))
pane.alpha_composite(g4b, (20, 20))
sheet = side([titled(con, 'Concept (take 3)'), titled(pane, '3D Gobbard, game camera')])
sheet.convert('RGB').save(f'desk/{TAG}-vs-concept.png')

# 3) Modern vs Classic shading (same render)
c4 = trim(Image.open('review/classic-still@4x.png').convert('RGBA'))
c1 = trim(Image.open('review/classic-still@1x.png').convert('RGBA'))
big = row_on_lava([('Modern', g4), ('Classic', c4)], 1, 40)
small = row_on_lava([('Modern', g1), ('Classic', c1)], 2, 20, sz=28)
stack([titled(big, 'Modern vs Classic shading (4x)'), titled(small, 'At 2x game size')]).convert('RGB').save(f'desk/{TAG}-modern-vs-classic.png')

# 4) turnaround with a title
if os.path.exists('review/turnaround-8.png'):
    t = Image.open('review/turnaround-8.png').convert('RGBA')
    tw = lava(t.width, t.height)
    tw.alpha_composite(t)
    titled(tw, 'Gobbard level 1: 8 headings at the game camera (4x)').convert('RGB').save(f'desk/{TAG}-turnaround.png')
print('ok', os.listdir('desk'))
