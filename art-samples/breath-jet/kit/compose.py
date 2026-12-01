"""Composites of the breath-jet takes, laid as the game would lay them (take B: ink copy under a pale stroke,
both normal blend; Modern adds a soft additive glow copy; Classic adds no light at all, dusty palette at full
strength). Phase-1 review pictures only: the game code comes in phase 2.

  uv run --no-project --with numpy --with pillow --with scipy python -I kit/compose.py

Writes composites/<take>/stills-<look>.png (over real in-game stills, Korath L6 vs Fomor, 208% zoom) and
composites/<take>/levels-<look>.png (L4/L5/L6 Korath sprites from the game's own sheets, Fomor L6, four aims:
short, medium, long, steep-up behind his back), plus 2x crops. Every picture is a COMPOSITE: the jet is
painted on, not filmed in game.
"""
import sys, os, json, math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

BJ = '/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/'
sys.path.insert(0, BJ + 'anchors')
from sheets import SHEETS, cell  # noqa: E402

STILLS = '/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/flyer-shots/.shots/before/'
ASSETS = '/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/server/public/assets/monsters/'
ANCHORS = json.load(open(BJ + 'anchors/anchors.json'))


def hexc(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32)


# neon round 1 (neon/r1/neon-out-r1.md): sizes are world px at level 4; palettes are birth -> hold -> death.
DIRS = {
    't1-lance': dict(
        name='A  Furnace Lance', body=18, mouth=(36, 28), tip=(48, 24), impact=32, lance=False, slag=None,
        modern=dict(ink=['#4A0D05', '#380803', '#240502'], core=['#FFFBE0', '#FFE270', '#FF9B1A'],
                    main=['#FFC130', '#FF730A', '#C72A06']),
        classic=dict(classic=True, ink=['#2A0904', '#230703', '#170502'], core=['#F3D68C', '#E29A3C', '#A65214'],
                     main=['#DA7A2C', '#B2451A', '#6B1D08'])),
    't2-whip': dict(
        name='B  Blister Whip', body=22, mouth=(40, 34), tip=(54, 30), impact=36, lance=False, slag='glob',
        modern=dict(ink=['#540C08', '#3D0705', '#260403'], core=['#FFF3B8', '#FFCC33', '#F0640A'],
                    main=['#FFA21A', '#E84B0C', '#A81B08']),
        classic=dict(classic=True, ink=['#300906', '#260705', '#1A0403'], core=['#F0D284', '#DE9038', '#944012'],
                     main=['#D46E26', '#AE3E16', '#5E1708'])),
    't3-torch': dict(
        name='C  Slag Torch', body=24, mouth=(34, 36), tip=(0, 14), impact=34, lance=True, slag='shard',
        modern=dict(ink=['#330B06', '#240704', '#170402'], core=['#FFFFE8', '#FFE985', '#FFB024'],
                    main=['#FFD040', '#F27911', '#B52B08']),
        classic=dict(classic=True, ink=['#240804', '#1C0603', '#120402'], core=['#F2DC98', '#E2A044', '#995317'],
                     main=['#D8822E', '#B04A18', '#611F0A'])),
}
LEVEL_W = {4: 1.0, 5: 1.22, 6: 1.45}   # body thickness
LEVEL_M = {4: 1.0, 5: 1.18, 6: 1.37}   # mouth, tip and impact
GLOW = {4: 0.40, 5: 0.47, 6: 0.53}

_pieces = {}


def piece(take, name):
    key = (take, name)
    if key not in _pieces:
        im = Image.open(BJ + f'pieces/{take}/{name}.png')
        _pieces[key] = im
    return _pieces[key]


def centre_row(alpha_img, x0f, x1f):
    a = np.asarray(alpha_img.getchannel('A')).astype(np.float32)
    w = a.shape[1]
    sl = a[:, int(w * x0f):max(int(w * x0f) + 1, int(w * x1f))]
    ys = np.arange(a.shape[0])[:, None]
    s = sl.sum()
    return float((sl * ys).sum() / s) if s > 0 else a.shape[0] / 2


class Canvas:
    def __init__(self, rgb):
        self.a = np.asarray(rgb.convert('RGB')).astype(np.float32) / 255
        self.h, self.w = self.a.shape[:2]

    def layer(self, rgba, at=(0, 0)):
        """Normal-blend an RGBA PIL image at `at` (top-left, canvas px)."""
        src = np.asarray(rgba).astype(np.float32) / 255
        x, y = int(round(at[0])), int(round(at[1]))
        h, w = src.shape[:2]
        x0, y0, x1, y1 = max(0, x), max(0, y), min(self.w, x + w), min(self.h, y + h)
        if x1 <= x0 or y1 <= y0:
            return
        s = src[y0 - y:y1 - y, x0 - x:x1 - x]
        al = s[..., 3:4]
        self.a[y0:y1, x0:x1] = self.a[y0:y1, x0:x1] * (1 - al) + s[..., :3] * al

    def paint(self, alpha, colour, opacity, mode='normal'):
        al = (alpha * opacity)[..., None]
        if mode == 'add':
            self.a = np.clip(self.a + colour * al, 0, 1)
        else:
            self.a = self.a * (1 - al) + colour * al

    def image(self):
        return Image.fromarray((np.clip(self.a, 0, 1) * 255).astype(np.uint8), 'RGB')


def place(canvas, pim, pivot, P, angle, sx, sy, crop=None):
    """The piece's alpha laid into canvas space: pivot (piece px) at P, rotated by angle, scaled sx along x, sy across."""
    if crop:
        pim = pim.crop(crop)
    c, s = math.cos(angle), math.sin(angle)
    a, b = c / sx, s / sx
    d, e = -s / sy, c / sy
    data = (a, b, pivot[0] - (a * P[0] + b * P[1]), d, e, pivot[1] - (d * P[0] + e * P[1]))
    al = pim.getchannel('A').transform((canvas.w, canvas.h), Image.AFFINE, data, resample=Image.BICUBIC)
    return np.asarray(al).astype(np.float32) / 255


def fire_map(a, pal, hot):
    """Fire colours by stroke strength: faint wisps the deep main red, then orange, gold, and the palest core
    only where the stroke is solid (a gradient map baked per look; `hot` lifts the mouth and the burst)."""
    stops = [(0.0, hexc(pal['main'][2])), (0.50, hexc(pal['main'][1])), (0.84, hexc(pal['core'][1])),
             (1.0, hexc(pal['core'][0]))]
    x = np.clip(a * (1.0 + 0.25 * hot) * (0.82 if pal.get('classic') else 1.0), 0, 1)
    out = np.zeros(a.shape + (3,), np.float32)
    for (x0, c0), (x1, c1) in zip(stops, stops[1:]):
        m = (x >= x0) & (x <= x1)
        t = ((x - x0) / (x1 - x0))[..., None]
        out[m] = (c0 * (1 - t) + c1 * t)[m]
    return out


def lay(canvas, pim, pivot, P, angle, sx, sy, pal, which, look, glow, crop=None, ramp=1, opacity=1.0):
    """One take-B stroke: ink copy (larger, dark) under the stroke, normal blend; Modern adds a soft glow."""
    ink = place(canvas, pim, pivot, P, angle, sx * 1.06, sy * 1.14, crop)
    inkimg = Image.fromarray((ink * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3))
    ink = np.asarray(inkimg).astype(np.float32) / 255
    canvas.paint(ink, hexc(pal['ink'][ramp]), 0.92 * opacity)
    core = place(canvas, pim, pivot, P, angle, sx, sy, crop)
    hot = 1.0 if which in ('mouth', 'impact') else 0.0
    col = fire_map(core, pal, hot)
    al = np.clip(core * 1.3, 0, 1) * opacity
    canvas.a = canvas.a * (1 - al[..., None]) + col * al[..., None]
    if look == 'modern':
        canvas.paint(core * core, hexc(pal['main'][0]), glow * opacity, 'add')


def jet(canvas, take, M, T, scale, level, look, body='body-a', scroll=0.25, behind=None):
    """The whole jet at its hold, from mouth M to target T (canvas px); scale = canvas px per world px.
    behind: a callable drawing Korath, used for a hidden mouth (the root is drawn first, then him over it)."""
    D = DIRS[take]
    pal = D[look]
    glow = GLOW[level]
    dx, dy = T[0] - M[0], T[1] - M[1]
    d0 = math.hypot(dx, dy)
    near = min(14 * scale, d0 * 0.25)
    T = (T[0] - dx / d0 * near, T[1] - dy / d0 * near)
    dx, dy = T[0] - M[0], T[1] - M[1]
    dist = math.hypot(dx, dy)
    ang = math.atan2(dy, dx)
    u = (dx / dist, dy / dist)
    Lw = dist / scale
    wm, mm = LEVEL_W[level], LEVEL_M[level]
    Lm, Hm = D['mouth'][0] * mm, D['mouth'][1] * mm
    Lt, Ht = D['tip'][0] * mm, D['tip'][1] * mm
    Di = D['impact'] * mm
    Hb = D['body'] * wm
    # point blank: squeeze mouth and tip so flare, tip and burst do not pile up
    need = Lm * 0.6 + Lt * 0.6 + 8
    k = max(0.55, min(1.0, Lw / need)) if need > 0 else 1
    Lm, Lt = Lm * k, Lt * k

    def at(dw):
        return (M[0] + u[0] * dw * scale, M[1] + u[1] * dw * scale)

    root_layer = []
    # mouth flare
    mp = piece(take, 'mouth')
    mw, mh = mp.size
    pivot = (mw * 0.06, centre_row(mp, 0.0, 0.2))
    mouth_args = (mp, pivot, M, ang, Lm * scale / mw, Hm * scale / mh, pal, 'mouth', look, glow)
    # body: an uncut stretch of the long band, as long as the gap between mouth and tip
    b0 = Lm * 0.45
    b1 = Lw - (Lt * 0.55 if not D['lance'] else Di * 0.2)
    bp = piece(take, body)
    bw, bh = bp.size
    sy = Hb * scale / bh
    seg = (b1 - b0) * scale / sy
    body_args = None
    if b1 - b0 > 4:
        x0 = int(bw * scroll)
        seg_px = min(seg, bw - x0)
        sx = (b1 - b0) * scale / seg_px
        crop = (x0, 0, int(x0 + seg_px), bh)
        # soften both cut ends so a cut never shows a hard edge
        cimg = bp.crop(crop)
        al = np.asarray(cimg.getchannel('A')).astype(np.float32)
        n = al.shape[1]
        ramp = np.ones(n, np.float32)
        f = max(2, int(n * 0.10))
        ramp[:f] = np.linspace(0, 1, f)
        ramp[-f:] = np.linspace(1, 0.15, f)
        cimg.putalpha(Image.fromarray((al * ramp[None, :]).astype(np.uint8)))
        piv = (0, centre_row(cimg, 0, 1))
        body_args = (cimg, piv, at(b0), ang, sx, sy, pal, 'body', look, glow)
    # tip (Lance / Whip: a head at the front; Torch: a thin core lance from mouth to target)
    tp = piece(take, 'tip')
    tw, th = tp.size
    if D['lance']:
        pivot_t = (tw * 0.98, centre_row(tp, 0.85, 1.0))
        tip_args = (tp, pivot_t, at(Lw - Di * 0.05), ang, (Lw - Lm * 0.2) * scale / tw, Ht * scale / th, pal, 'tip', look, glow)
    else:
        pivot_t = (tw * 0.98, centre_row(tp, 0.85, 1.0))
        tip_args = (tp, pivot_t, at(Lw - Di * 0.1), ang, Lt * scale / tw, Ht * scale / th, pal, 'tip', look, glow)
    ip = piece(take, 'impact')
    iw, ih = ip.size
    imp_args = (ip, (iw / 2, ih / 2), at(Lw), ang, Di * scale / max(iw, ih), Di * scale / max(iw, ih), pal, 'impact', look, glow)

    if behind:
        lay(canvas, *mouth_args)
        if body_args:
            lay(canvas, *body_args)
        behind()
        # the first stretch of the jet now sits under his body; draw the rest over him from a third of the way
        if body_args:
            pass
    else:
        lay(canvas, *mouth_args)
        if body_args:
            lay(canvas, *body_args)
    lay(canvas, *tip_args)
    lay(canvas, *imp_args)
    # slag (Whip, Torch) from level 5: solid painted bits flung past the flyer
    if D['slag'] and level >= 5:
        sp = Image.open(BJ + f'pieces/t4-slag/{D["slag"]}-{look}.png')
        n = 1 if level == 5 else 2
        for i in range(n):
            size = (7 if D['slag'] == 'glob' else 9) * scale * (1 + 0.15 * i)
            s = size / max(sp.size)
            rot = sp.rotate(-math.degrees(ang), expand=True, resample=Image.BICUBIC)
            rot = rot.resize((max(1, int(rot.width * s)), max(1, int(rot.height * s))), Image.LANCZOS)
            off = (Di * (0.45 + 0.2 * i)) * scale
            side = (-u[1], u[0])
            sgn = 1 if i == 0 else -1
            p = (T[0] + u[0] * off + side[0] * sgn * 6 * scale, T[1] + u[1] * off + side[1] * sgn * 6 * scale)
            canvas.layer(rot, (p[0] - rot.width / 2, p[1] - rot.height / 2))


# ---------------------------------------------------------------- scenes

def grass(look, w, h, z=1):
    """The yard's own autumn ground tile (server/public/assets/yardbg/autumn, as in the stills), tiled at z x."""
    src = Image.open(ASSETS + '../yardbg/autumn/' + ('layer1@2x.webp' if z == 2 else 'layer1.webp')).convert('RGB')
    out = Image.new('RGB', (w, h))
    for y in range(0, h, src.height):
        for x in range(0, w, src.width):
            out.paste(src, (x, y))
    return out


def korath_cell(level, look, col, frame, z=1):
    """His cell at z x world size: the Modern 3D sheet's own @2x/@3x copy, the Flash sheet enlarged (as the game does)."""
    s = SHEETS[level]
    im, k = cell(level, look, col, s['atk'][0] + frame)
    w, h = round(im.width * z / k), round(im.height * z / k)
    if (w, h) != im.size:
        im = im.resize((w, h), Image.LANCZOS)
    return im, (s['ax'] * z, s['ay'] * z)


def fomor_cell(look, col, z=1):
    f, k = ('fly_6.png', 1) if look == 'classic' else ('fly_6-3d@4x.png', 4)
    im = Image.open(ASSETS + f).convert('RGBA')
    im = im.crop((col * 124 * k, 105 * k, (col + 1) * 124 * k, 210 * k))  # row 1: wings beating
    if k != z:
        im = im.resize((124 * z, 105 * z), Image.LANCZOS)
    return im, (58 * z, 98 * z)


def heading_col(angle_deg):
    d = (angle_deg - 45) % 360
    return int(d // 22.5) % 16


# four aims, world px from Korath's feet: (Korath's column, attack frame, Fomor ground offset, Fomor altitude)
AIMS = [
    ('short', 3, 0, (-48, 22), 55, (250, 205)),
    ('medium', 5, 0, (-130, -10), 90, (300, 225)),
    ('long', 13, 6, (235, -55), 100, (85, 240)),
    ('steep up, mouth hidden', 10, 0, (12, -70), 120, (195, 262)),
]


def sprite_scene(take, level, look, aim, scale=1):
    """scale 1 = the game at 100% zoom; 2 = at 200% (sprites from their high-resolution copies, jet drawn sharp)."""
    name, col, frame, (gx, gy), alt, F = aim
    z = scale
    W, H = 400 * z, 270 * z
    canvas = Canvas(grass(look, W, H, z))
    kim, (ax, ay) = korath_cell(level, look, col, frame, z)
    F = (F[0] * z, F[1] * z)
    G = (F[0] + gx * z, F[1] + gy * z)
    fang = math.degrees(math.atan2(F[1] - G[1], F[0] - G[0]))
    fim, (fx, fy) = fomor_cell(look, heading_col(fang), z)
    fpos = (G[0] - fx, G[1] - fy - alt * z)
    # Fomor's ground shadow, as the game draws one under a flyer (a soft dark ellipse here)
    sh = Image.new('RGBA', (60 * z, 20 * z), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse((0, 0, 60 * z - 1, 20 * z - 1), fill=(0, 0, 0, 70))
    canvas.layer(sh.filter(ImageFilter.GaussianBlur(3 * z)), (G[0] - 30 * z, G[1] - 10 * z))
    mouth = ANCHORS[str(level)][look][str(col)]['frames'][frame]
    hidden = ANCHORS[str(level)][look][str(col)]['hidden']
    M = (F[0] + mouth[0] * z, F[1] + mouth[1] * z)
    T = (G[0] + 2 * z, G[1] - (alt + 45) * z)
    draw_korath = lambda: canvas.layer(kim, (F[0] - ax, F[1] - ay))  # noqa: E731
    if hidden:
        canvas.layer(fim, fpos)
        jet(canvas, take, M, T, scale, level, look, behind=draw_korath)
    else:
        draw_korath()
        canvas.layer(fim, fpos)
        jet(canvas, take, M, T, scale, level, look)
    img = canvas.image()
    d = ImageDraw.Draw(img)
    d.text((4, 4), f'L{level} {look} - {name}', fill=(255, 255, 255))
    d.text((4, H - 14), 'COMPOSITE (game sprites + painted jet)', fill=(230, 230, 230))
    return img


# real stills: (file, mouth, target) in still px; Korath L6 at 208%
STILL_SCENES = {
    'modern': [('modern-korath-vs-fomor-200-stills-b1-f03', (590, 372), (680, 378), (380, 200, 880, 520), 'Korath attacks a caged Fomor (short)'),
               ('modern-fomor-vs-korath-200-stills-b1-f00', (662, 368), (482, 398), (300, 220, 820, 560), 'Korath defends, Fomor flying (medium)')],
    'classic': [('classic-korath-vs-fomor-200-stills-b1-f00', None, None, (380, 200, 880, 520), 'Korath attacks a caged Fomor (short)'),
                ('classic-fomor-vs-korath-200-stills-b1-f00', (664, 468), (488, 405), (300, 220, 820, 560), 'Korath defends, Fomor flying (medium)')],
}


def still_scene(take, look, idx, level=6):
    f, M, T, box, label = STILL_SCENES[look][idx]
    canvas = Canvas(Image.open(STILLS + f + '.png'))
    if M:
        jet(canvas, take, M, T, 2.08, level, look)
    img = canvas.image().crop(box)
    d = ImageDraw.Draw(img)
    d.text((6, 6), f'{look} L{level} - {label}', fill=(255, 255, 255))
    d.text((6, img.height - 16), 'COMPOSITE over a real in-game still (208%)', fill=(235, 235, 235))
    return img


def grid(tiles, cols, gap=6, bg=(20, 20, 20)):
    w, h = tiles[0].size
    rows = (len(tiles) + cols - 1) // cols
    out = Image.new('RGB', (cols * w + (cols - 1) * gap, rows * h + (rows - 1) * gap), bg)
    for i, t in enumerate(tiles):
        out.paste(t, ((i % cols) * (w + gap), (i // cols) * (h + gap)))
    return out


if __name__ == '__main__':
    takes = sys.argv[1:] or list(DIRS)
    for take in takes:
        out = BJ + f'composites/{take}/'
        os.makedirs(out, exist_ok=True)
        for look in ('modern', 'classic'):
            tiles = [sprite_scene(take, L, look, aim) for L in (4, 5, 6) for aim in AIMS]
            grid(tiles, 4).save(out + f'levels-{look}.jpg', quality=90)
            st = [still_scene(take, look, i) for i in range(len(STILL_SCENES[look])) if STILL_SCENES[look][i][1]]
            if st:
                grid(st, len(st)).save(out + f'stills-{look}.jpg', quality=90)
            # 2x crop of level 6, medium aim
            sprite_scene(take, 6, look, AIMS[1], scale=2).save(out + f'L6-medium-{look}-2x.jpg', quality=90)
            grid([sprite_scene(take, L, look, AIMS[1], scale=2).crop((300, 100, 800, 500)) for L in (4, 5, 6)], 3).save(out + f'levels-medium-{look}-2x.jpg', quality=90)
        print('composited', take)
