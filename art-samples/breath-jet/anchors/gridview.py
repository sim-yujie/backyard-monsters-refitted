"""Grid views for reading the mouth by eye: each heading's cell (one frame), cropped to the body, at Z x,
with tick lines every 10 world px labelled relative to the ground anchor (x right, y up = negative)."""
import sys
from sheets import *
from PIL import ImageDraw
level, look, frame, cols = int(sys.argv[1]), sys.argv[2], int(sys.argv[3]), [int(c) for c in sys.argv[4].split(',')]
Z = 3
s = SHEETS[level]
tiles = []
for c in cols:
    im, k = cell(level, look, c, s['atk'][0] + frame)
    im = im.resize((int(im.width * Z / k), int(im.height * Z / k)))
    # body box at world px, from alpha, ignoring the soft shadow (alpha < 200)
    a = im.getchannel('A').point(lambda v: 255 if v > 200 else 0)
    bx = a.getbbox()
    x0, y0, x1, y1 = bx[0] - 6, bx[1] - 6, bx[2] + 6, bx[1] + int((bx[3] - bx[1]) * 0.85)
    bg = Image.new('RGBA', im.size, (70, 80, 50, 255)); bg.alpha_composite(im)
    d = ImageDraw.Draw(bg)
    ax, ay = s['ax'] * Z, s['ay'] * Z
    for wx in range(-150, 151, 10):
        X = ax + wx * Z
        col = (0, 255, 255, 90) if wx % 50 else (255, 0, 255, 200)
        d.line((X, 0, X, bg.height), fill=col, width=1)
    for wy in range(-200, 51, 10):
        Y = ay + wy * Z
        col = (0, 255, 255, 90) if wy % 50 else (255, 0, 255, 200)
        d.line((0, Y, bg.width, Y), fill=col, width=1)
    t = bg.crop((x0, y0, x1, y1))
    d = ImageDraw.Draw(t)
    # labels along the top/left edges
    for wx in range(-150, 151, 10):
        X = ax + wx * Z - x0
        if 0 <= X < t.width and wx % 20 == 0: d.text((X + 1, 1), str(wx), fill=(255, 255, 0, 255))
    for wy in range(-200, 51, 10):
        Y = ay + wy * Z - y0
        if 0 <= Y < t.height and wy % 20 == 0: d.text((1, Y + 1), str(wy), fill=(255, 255, 0, 255))
    d.text((t.width - 40, t.height - 14), f'c{c}', fill=(255, 255, 255, 255))
    tiles.append(t)
W = sum(t.width for t in tiles) + 4 * len(tiles); H = max(t.height for t in tiles)
out = Image.new('RGBA', (W, H), (0, 0, 0, 255)); x = 0
for t in tiles: out.alpha_composite(t, (x, 0)); x += t.width + 4
out.save(sys.argv[5])
print(out.size)
