"""Breath of Fire, painting round 2 (the lead's bar: a heavy molten dragon-breath cone, colour baked per look).

Pieces are colour paintings (pieces/<job>/, cut by kit/cut3.py), drawn as they are with normal blend: code only
places, turns, scales and fades them. A take = a Modern job and a Classic job with the same layout.

  uv run --no-project --with numpy --with pillow --with scipy python -I kit/jet3.py <take> [<take> ...]

Writes composites/p2/<take>/: pick-sheet.jpg (L4/L5/L6 at 200% at today's caged and defending spans and medium,
Modern then Classic, plus a row at real 100%), timeline-<look>.jpg (one L6 swing), stills-<look>.jpg (over real
in-game stills). All are COMPOSITES: game sprites or real screenshots with the painted jet laid on.
"""
import os, sys, math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from compose import BJ, ANCHORS, Canvas, grass, korath_cell, fomor_cell, heading_col, STILL_SCENES, STILLS, grid  # noqa: E402
from jet2 import REAL_AIMS, scene_box, smooth  # noqa: E402

# Take definitions: which jobs hold the pieces, how the jet is built, and the far-end width per level (world px).
TAKES = {
    'torrent': dict(name='Magma Furnace Torrent', jobs={'modern': 'm7-torrent', 'classic': 'c7-torrent'}, build='cone',
                    far={4: 34, 5: 42, 6: 51}),
    'lava': dict(name='Molten Torrent', jobs={'modern': 'm10-torrent-lava', 'classic': 'c10-torrent-lava'}, build='cone',
                 far={4: 34, 5: 42, 6: 51}),
    'belch': dict(name='Pyroclastic Belch', jobs={'modern': 'm8-belch', 'classic': 'c8-belch'}, build='billows',
                  far={4: 30, 5: 39, 6: 47}),
    'wedge': dict(name='Cinder-Wedge', jobs={'modern': 'm9-wedge', 'classic': 'c9-wedge'}, build='cone',
                  far={4: 34, 5: 46, 6: 58}, cone_by_level={4: 'cone4', 5: 'cone6', 6: 'cone6'}),
}
EXTRA = {4: dict(billows=2, smoke=2, embers=1, mouth=0.9, splash=0.85),
         5: dict(billows=3, smoke=3, embers=2, mouth=1.0, splash=1.0),
         6: dict(billows=4, smoke=4, embers=2, mouth=1.2, splash=1.18)}
LANDS, HOLD_TO, DIES = 120, 300, 450
MAX_SQUASH = 1.6

_pc = {}


def pc(job, name):
    key = (job, name)
    if key not in _pc:
        p = BJ + f'pieces/{job}/{name}.png'
        _pc[key] = Image.open(p).convert('RGBA') if os.path.exists(p) else None
    return _pc[key]


def put(cv, im, pivot, P, ang, sx, sy, op=1.0):
    """Normal-blend a colour piece: pivot (piece px) at P, turned by ang, scaled sx along its x and sy across."""
    if im is None or op <= 0.003:
        return
    c, s = math.cos(ang), math.sin(ang)
    a, b = c / sx, s / sx
    d, e = -s / sy, c / sy
    data = (a, b, pivot[0] - (a * P[0] + b * P[1]), d, e, pivot[1] - (d * P[0] + e * P[1]))
    t = im.transform((cv.w, cv.h), Image.AFFINE, data, resample=Image.BICUBIC)
    src = np.asarray(t).astype(np.float32) / 255
    al = src[..., 3:4] * op
    cv.a = cv.a * (1 - al) + src[..., :3] * al


def mid_row(im, x0f, x1f):
    a = np.asarray(im.getchannel('A')).astype(np.float32)
    sl = a[:, int(a.shape[1] * x0f):max(int(a.shape[1] * x0f) + 1, int(a.shape[1] * x1f))]
    ys = np.arange(a.shape[0])[:, None]
    return float((sl * ys).sum() / max(1.0, sl.sum()))


def faded_left(im, frac):
    al = np.asarray(im.getchannel('A')).astype(np.float32)
    n = al.shape[1]
    r = np.ones(n, np.float32)
    f = max(2, int(n * frac))
    r[:f] = np.linspace(0, 1, f) ** 0.8
    out = im.copy()
    out.putalpha(Image.fromarray((al * r[None, :]).astype(np.uint8)))
    return out


def rnd(seed):
    x = math.sin(seed * 12.9898) * 43758.5453
    return x - math.floor(x)


def jet(cv, take, look, M, T, scale, level, t_ms=None, frame=0, behind=None):
    D = TAKES[take]
    job = D['jobs'][look]
    E = EXTRA[level]
    t = LANDS + 50 if t_ms is None else t_ms
    dx, dy = T[0] - M[0], T[1] - M[1]
    d0 = math.hypot(dx, dy)
    near = min(10 * scale, d0 * 0.2)  # meet the flyer on its near side
    T = (T[0] - dx / d0 * near, T[1] - dy / d0 * near)
    dx, dy = T[0] - M[0], T[1] - M[1]
    dist = math.hypot(dx, dy)
    ang = math.atan2(dy, dx)
    u = (dx / dist, dy / dist)
    nrm = (-u[1], u[0])
    L = dist / scale
    far = D['far'][level]
    front = smooth(t / LANDS)                       # 0 -> 1 as the jet reaches the flyer
    death = 1 - smooth((t - HOLD_TO) / (DIES - HOLD_TO))
    thin = 1 - 0.6 * smooth((t - HOLD_TO) / (DIES - HOLD_TO))
    fr = frame % 2

    def at(w, side=0.0):
        return (M[0] + (u[0] * w + nrm[0] * side) * scale, M[1] + (u[1] * w + nrm[1] * side) * scale)

    def draw_root():
        # mouth flare
        mp = pc(job, 'mouth')
        if mp is not None and t < HOLD_TO + 60:
            k = 22 * E['mouth'] * min(1.0, 0.6 + L / 110) / max(mp.size)
            mop = smooth(t / 20) * (1 - smooth((t - HOLD_TO) / 60))
            put(cv, mp, (mp.width * 0.12, mid_row(mp, 0, 0.3)), at(-2), ang, k * scale, k * scale, mop)
        if D['build'] == 'cone':
            name = D.get('cone_by_level', {}).get(level, 'cone')
            cp = pc(job, f'{name}-{"ab"[fr]}') or pc(job, f'{name}-a')
            Wc, Hc = cp.size
            reach = max(4.0, L * front)
            # never squash the painting more than MAX_SQUASH along its length: a short jet shows the cone's
            # wide front part only, its cut end faded under the mouth flare
            want = reach / far                       # drawn length : far width
            crop_len = min(Wc, MAX_SQUASH * want * Hc)
            crop = faded_left(cp.crop((int(Wc - crop_len), 0, Wc, Hc)), 0.18 if crop_len < Wc else 0.04)
            sx = reach * scale / crop.width
            sy = far * scale / Hc * thin
            put(cv, crop, (0, mid_row(crop, 0, 0.15)), at(0), ang, sx, sy, death)
        else:  # billows chained from the mouth, growing toward the flyer
            n = max(3, min(6, int(round(L / 22)) + 2))
            for i in range(n):
                f = (i + 0.5) / n
                if f > front + 0.05:
                    break
                nm = ('core-a', 'core-b')[i % 2] if f < 0.4 else ('billow-a', 'billow-b')[i % 2]
                bp = pc(job, nm)
                if bp is None:
                    continue
                size = far * (0.5 + 0.8 * f)
                k = size / max(bp.size) * scale
                wob = (rnd(i * 7 + frame) - 0.5) * 0.25 * size
                put(cv, bp, (bp.width * 0.5, bp.height * 0.5), at(L * f, wob), ang + (rnd(i + frame) - 0.5) * 0.25, k, k * thin, death)

    def draw_front():
        # billows rolling on the cone's far half and smoke curling off its edges, then the burst and embers
        if D['build'] == 'cone' and front > 0.3:
            for i in range(E['billows']):
                f = 0.45 + 0.5 * (i + 0.5) / E['billows'] * front
                bp = pc(job, ('billow-a', 'billow-b')[(i + frame) % 2])
                if bp is None:
                    break
                size = far * (0.45 + 0.35 * f)
                k = size / max(bp.size) * scale
                side = (rnd(i * 3 + frame) - 0.5) * 0.5 * far * f
                put(cv, bp, (bp.width / 2, bp.height / 2), at(L * f * front, side), ang, k, k, death * 0.95)
        for i in range(E['smoke']):
            sp = pc(job, ('smoke-a', 'smoke-b')[i % 2])
            if sp is None or t < 40:
                break
            age = smooth((t - 40 - 25 * i) / 380)
            f = 0.35 + 0.6 * (i + 0.5) / E['smoke']
            side = (1 if i % 2 == 0 else -1) * (0.38 * far * (0.4 + f)) * (1 + 0.4 * age)
            size = far * (0.35 + 0.2 * f) * (1 + 0.5 * age)
            k = size / max(sp.size) * scale
            sop = smooth((t - 40 - 25 * i) / 60) * (1 - smooth((t - 380) / 120))
            put(cv, sp, (sp.width / 2, sp.height / 2), at(min(L * f, L * front) - 4 * age, side), ang * 0.3 - 0.2, k, k, sop)
        if t >= LANDS - 10:
            sp_ = pc(job, ('splash-a', 'splash-b')[fr]) or pc(job, 'splash-a')
            if sp_ is not None:
                size = 30 * E['splash'] * (0.75 if L < 60 else 1.0)
                pop = 1.1 - 0.1 * smooth((t - LANDS) / 40)
                k = size * pop / max(sp_.size) * scale
                sop = smooth((t - LANDS + 10) / 25) * (1 - smooth((t - HOLD_TO) / 100))
                put(cv, sp_, (sp_.width * 0.42, sp_.height / 2), at(L - 3), ang, k, k, sop)
            ep = pc(job, 'embers')
            if ep is not None:
                for i in range(E['embers']):
                    fly = smooth((t - LANDS) / 250)
                    k = (16 + 4 * i) / max(ep.size) * scale
                    side = (6 + 6 * i) * (1 if i % 2 == 0 else -1)
                    put(cv, ep, (ep.width / 2, ep.height / 2), at(L + 4 + 26 * fly, side * (0.6 + fly)),
                        ang + (0.3 if i % 2 == 0 else -0.3), k, k, 1 - smooth((t - LANDS - 160) / 160))

    if behind:
        draw_root()
        behind()
    else:
        draw_root()
    draw_front()


def sprite_scene(take, level, look, aim, scale=2, t_ms=None, frame=0):
    name, col, fr, (gx, gy), alt, F = aim
    z = scale
    W, H = 400 * z, 270 * z
    cv = Canvas(grass(look, W, H, z))
    kim, (ax, ay) = korath_cell(level, look, col, fr, z)
    F = (F[0] * z, F[1] * z)
    G = (F[0] + gx * z, F[1] + gy * z)
    fim, (fx, fy) = fomor_cell(look, heading_col(math.degrees(math.atan2(F[1] - G[1], F[0] - G[0]))), z)
    sh = Image.new('RGBA', (60 * z, 20 * z), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse((0, 0, 60 * z - 1, 20 * z - 1), fill=(0, 0, 0, 70))
    cv.layer(sh.filter(ImageFilter.GaussianBlur(3 * z)), (G[0] - 30 * z, G[1] - 10 * z))
    a = ANCHORS[str(level)][look][str(col)]
    m = a['frames'][fr]
    M = (F[0] + m[0] * z, F[1] + m[1] * z)
    T = (G[0] + 2 * z, G[1] - (alt + 45) * z)
    draw_k = lambda: cv.layer(kim, (F[0] - ax, F[1] - ay))  # noqa: E731
    fpos = (G[0] - fx, G[1] - fy - alt * z)
    if a['hidden']:
        cv.layer(fim, fpos)
        jet(cv, take, look, M, T, z, level, t_ms, frame, behind=draw_k)
    else:
        draw_k()
        cv.layer(fim, fpos)
        jet(cv, take, look, M, T, z, level, t_ms, frame)
    return cv.image()


def still_scene(take, look, idx):
    f, M, T, box, label = STILL_SCENES[look][idx]
    cv = Canvas(Image.open(STILLS + f + '.png'))
    jet(cv, take, look, M, T, 2.08, 6)
    img = cv.image().crop(box)
    d = ImageDraw.Draw(img)
    d.text((6, 6), f'{TAKES[take]["name"]}   {look} L6 - {label}', fill=(255, 255, 255))
    d.text((6, img.height - 16), 'COMPOSITE over a real in-game still (208%)', fill=(235, 235, 235))
    return img


def labelled(im, text):
    ImageDraw.Draw(im).text((6, 6), text, fill=(255, 255, 255))
    return im


def pick_sheet(take, out):
    rows = []
    for look in ('modern', 'classic'):
        for aim in REAL_AIMS:
            rows.append(grid([labelled(sprite_scene(take, L, look, aim).crop(scene_box(L, look, aim)),
                                       f'{look}  L{L}  {aim[0]}  (200%)') for L in (4, 5, 6)], 3))
    # real 100%: the caged and defending spans, L4/L5/L6, both looks, NOT enlarged
    small = []
    for look in ('modern', 'classic'):
        for aim in REAL_AIMS[:2]:
            for L in (4, 5, 6):
                x0, y0, x1, y1 = scene_box(L, look, aim, z=1, w=250, h=170)
                small.append(labelled(sprite_scene(take, L, look, aim, scale=1).crop((x0, y0, x1, y1)), f'{look[0].upper()} L{L} 100%'))
    rows.append(grid(small[:6], 6, gap=2))
    rows.append(grid(small[6:], 6, gap=2))
    wmax = max(r.width for r in rows)
    sheet = Image.new('RGB', (wmax, sum(r.height for r in rows) + 10 * len(rows) + 22), (18, 18, 18))
    ImageDraw.Draw(sheet).text((8, 5), f'{TAKES[take]["name"]}: Korath L4/L5/L6 vs Fomor, frozen as the jet lands. Rows 1-3 Modern '
                               '200%, 4-6 Classic 200% (caged ~45 px, defending ~90 px, medium ~150 px), last two rows at real 100%. '
                               'COMPOSITE: game sprites + painted jet.', fill=(255, 255, 255))
    y = 22
    for r in rows:
        sheet.paste(r, (0, y))
        y += r.height + 10
    sheet.save(out + 'pick-sheet.jpg', quality=88)


TIMES = (15, 60, 120, 220, 340, 420)

if __name__ == '__main__':
    for take in sys.argv[1:] or list(TAKES):
        out = BJ + f'composites/p2/{take}/'
        os.makedirs(out, exist_ok=True)
        looks = [lk for lk in ('modern', 'classic') if os.path.isdir(BJ + f'pieces/{TAKES[take]["jobs"][lk]}')]
        if looks == ['modern', 'classic']:
            pick_sheet(take, out)
        for look in looks:
            aim = REAL_AIMS[1]
            tl = [labelled(sprite_scene(take, 6, look, aim, t_ms=tm, frame=i).crop(scene_box(6, look, aim)),
                           f'{look} L6  {tm} ms' + ('  (lands)' if tm == LANDS else '')) for i, tm in enumerate(TIMES)]
            grid(tl, 6).save(out + f'timeline-{look}.jpg', quality=88)
            st = [still_scene(take, look, i) for i in range(len(STILL_SCENES[look])) if STILL_SCENES[look][i][1]]
            grid(st, len(st)).save(out + f'stills-{look}.jpg', quality=88)
            # Modern-only quick look while the Classic sheet is not painted yet
            rows = [grid([labelled(sprite_scene(take, L, look, a).crop(scene_box(L, look, a)), f'{look} L{L} {a[0]}')
                          for L in (4, 5, 6)], 3) for a in REAL_AIMS]
            grid(rows, 1, gap=10).save(out + f'levels-{look}.jpg', quality=88)
        print('composited', take, looks)
