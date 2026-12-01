"""Round 2 of the breath-jet composites: neon's two picks (B Blister Whip, A Furnace Lance) with its round-2 fixes
(neon/r2/neon-out-r2.md) and the repainted pieces (sol/t5-whip-r2, sol/t6-lance-r2), plus a timeline strip.

  uv run --no-project --with numpy --with pillow --with scipy python -I kit/jet2.py

Writes composites/r2/<kit>/... Every picture is a COMPOSITE (real game sprites or a real in-game still, with the
painted jet laid on as the game would lay it); the game code comes in phase 2.
"""
import os, sys, math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from compose import (BJ, ANCHORS, Canvas, place, centre_row, hexc, grass, korath_cell, fomor_cell,  # noqa: E402
                     heading_col, AIMS, STILL_SCENES, STILLS, grid)

# Classic ramps from neon round 3: fire at full strength, vermilion outside, gold core (round 2's cream core
# stop at 0.62 bleached it to parchment; the core stop is back at 0.84).
CLASSIC = dict(classic=True, ink=['#2A0805'] * 3, core=['#FFF0A8', '#FFBC2E', '#FF6A14'],
               main=['#C8220A', '#F55A10', '#FF8C1A'])
KITS = {
    'B-whip': dict(
        name='B  Blister Whip', bands=[('t2-whip', 'body-b'), ('t2-whip', 'body-c')], body=22 * 1.22,
        taper=(1.05, 1.15), mouth=[('t5-whip-r2', 'mouth-a'), ('t5-whip-r2', 'mouth-b'), ('t5-whip-r2', 'mouth-c')],
        mouth_size=(40, 34), mouth_xy=(0.82, 0.62), tuck=4, body_in=14, mouth_feather=(0.32, 0.35),
        tip=('t2-whip', 'tip'), tip_size=(54, 30),
        impact=[('t5-whip-r2', 'impact-a'), ('t5-whip-r2', 'impact-b')], impact_size=34,
        impact_l={4: 0.72, 5: 0.88, 6: 1.05}, impact_near=(0.55, 0.90), impact_cap=0.58, impact_op=0.55,
        embers=('t5-whip-r2', 'embers'), ember_k=1.35, ember_op=0.85,
        ribbon=dict(k=0.55, modern=('core', 0.30), classic=('#FF7A18', 0.55)),
        core_stop={'modern': 0.76, 'classic': 0.84}, ink={'modern': 0.55, 'classic': 0.58},
        modern=dict(ink=['#240804'] * 3, core=['#FFF3B8', '#FFCC33', '#F0640A'], main=['#FFA21A', '#E84B0C', '#A81B08']),
        classic=CLASSIC, lands=120, hold_to=330, dies=465),
    'A-lance': dict(
        name='A  Furnace Lance', bands=[('t1-lance', 'body-a'), ('t1-lance', 'body-b')], body=18 * 1.25,
        taper=(0.95, 1.10), mouth=[('t1-lance', 'mouth'), ('t6-lance-r2', 'mouth-b')],
        mouth_size=(36, 28), mouth_xy=(0.92, 0.66), tuck=4, body_in=14, mouth_feather=(0.22, 0.30),
        tip=('t1-lance', 'tip'), tip_size=(48, 24),
        impact=[('t6-lance-r2', 'impact-a'), ('t6-lance-r2', 'impact-b')], impact_size=34,
        impact_l={4: 0.85, 5: 1.05, 6: 1.28}, impact_near=(0.75, 1.0), impact_cap=0.88,
        impact_underlay=('#F55A10', 1.08, 0.70),
        embers=('t6-lance-r2', 'embers'), ember_k=1.0, ember_op=1.0,
        ribbon=dict(k=0.62, modern=('core', 0.35), classic=('#FF9424', 0.65)),
        core_stop={'modern': 0.84, 'classic': 0.84}, ink={'modern': 0.55, 'classic': 0.68},
        modern=dict(ink=['#240804'] * 3, core=['#FFFBE0', '#FFE270', '#FF9B1A'], main=['#FFC130', '#FF730A', '#C72A06']),
        classic=CLASSIC, lands=115, hold_to=310, dies=450),
}
# neon round 2 (Q4): growth L4 -> L6; the Modern glow is capped at take B's 0.55
BODY_L = {4: 0.85, 5: 1.10, 6: 1.40}
MOUTH_L = {4: 0.80, 5: 1.00, 6: 1.25}
IMPACT_L = {4: 0.85, 5: 1.05, 6: 1.28}
GLOW_L = {4: 0.38, 5: 0.50, 6: 0.55}
INK = {'modern': 0.55, 'classic': 0.68}

_cache = {}


def pc(ref):
    if ref not in _cache:
        path = BJ + f'pieces/{ref[0]}/{ref[1]}.png'
        im = Image.open(path) if os.path.exists(path) else None
        _cache[ref] = im
    return _cache[ref]


def fire_map(a, pal, hot, core_at):
    stops = [(0.0, hexc(pal['main'][2])), (min(0.5, core_at - 0.12), hexc(pal['main'][1])), (core_at, hexc(pal['core'][1])),
             (1.0, hexc(pal['core'][0]))]
    x = np.clip(a * (1.0 + 0.25 * hot), 0, 1)
    out = np.zeros(a.shape + (3,), np.float32)
    for (x0, c0), (x1, c1) in zip(stops, stops[1:]):
        m = (x >= x0) & (x <= x1)
        t = ((x - x0) / (x1 - x0))[..., None]
        out[m] = (c0 * (1 - t) + c1 * t)[m]
    return out


def lay(cv, pim, pivot, P, ang, sx, sy, pal, look, glow, hot=0.0, op=1.0, ink=True, kit=None):
    """Take B: a dark ink copy a little larger under the stroke (normal blend), the stroke in fire colours
    (normal blend), and in Modern a soft additive glow of the same painting."""
    if op <= 0.003:
        return
    if ink:
        a = place(cv, pim, pivot, P, ang, sx * 1.04, sy * 1.08)
        cv.paint(a, hexc(pal['ink'][1]), (KITS[kit]['ink'][look] if kit else INK[look]) * op)
    core = place(cv, pim, pivot, P, ang, sx, sy)
    col = fire_map(core, pal, hot, KITS[kit]['core_stop'][look] if kit else 0.84)
    al = np.clip(core * 1.3, 0, 1) * op
    cv.a = cv.a * (1 - al[..., None]) + col * al[..., None]
    if look == 'modern':
        cv.paint(core * core, hexc(pal['main'][0]), glow * op, 'add')


_feathered = {}


def feathered(im, inner, outer):
    """The mouth flare with its root (inner) and its far end (outer) faded, so it melts into jaw and body."""
    key = (id(im), inner, outer)
    if key not in _feathered:
        al = np.asarray(im.getchannel('A')).astype(np.float32)
        n = al.shape[1]
        x = np.linspace(0, 1, n)
        r = np.ones(n, np.float32)
        if inner > 0:
            r *= np.clip(x / inner, 0, 1) ** 0.7
        if outer > 0:
            q = np.clip((1 - x) / outer, 0, 1)
            r *= q * q * (3 - 2 * q)
        out = im.copy()
        out.putalpha(Image.fromarray((al * r[None, :]).astype(np.uint8)))
        _feathered[key] = out
    return _feathered[key]


def smooth(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


def jet(cv, kit, M, T, scale, level, look, t_ms=None, frame=0, behind=None, hidden=False):
    """The jet from mouth M to flyer T (canvas px; scale = canvas px per world px) at t_ms after the swing
    (None = the moment it lands, everything at full strength). frame picks the flicker frames."""
    K = KITS[kit]
    pal = K[look]
    glow = GLOW_L[level]
    lands, hold_to, dies = K['lands'], K['hold_to'], K['dies']
    t = lands + 40 if t_ms is None else t_ms
    dx, dy = T[0] - M[0], T[1] - M[1]
    d0 = math.hypot(dx, dy)
    near = min(14 * scale, d0 * 0.25)  # meet the flyer at its near side
    T = (T[0] - dx / d0 * near, T[1] - dy / d0 * near)
    if hidden:  # the root sits a little lower, behind his shoulders
        M = (M[0], M[1] + 5 * scale)
    dx, dy = T[0] - M[0], T[1] - M[1]
    dist = math.hypot(dx, dy)
    ang = math.atan2(dy, dx)
    u = (dx / dist, dy / dist)
    L = dist / scale
    # point blank (neon r2 Q5): below 90 world px everything shrinks toward 28 px
    near_t = min(1.0, max(0.0, (L - 28) / 62))
    mouth_k = 0.55 + 0.45 * near_t
    mouth_op = 0.45 if L < 45 else 1.0
    lo, hi = K['impact_near']
    imp_k = lo + (hi - lo) * near_t if L < 90 else 1.0
    imp_cap = K['impact_cap'] if L < 90 else 1.0

    Lm = K['mouth_size'][0] * MOUTH_L[level] * K['mouth_xy'][0] * mouth_k * (1.15 if hidden else 1.0)
    Hm = K['mouth_size'][1] * MOUTH_L[level] * K['mouth_xy'][1] * mouth_k * (1.15 if hidden else 1.0)
    Lt, Ht = K['tip_size'][0] * MOUTH_L[level] * mouth_k, K['tip_size'][1] * MOUTH_L[level]
    Di = K['impact_size'] * K['impact_l'][level] * imp_k
    Hb = K['body'] * BODY_L[level]

    def at(w):
        return (M[0] + u[0] * w * scale, M[1] + u[1] * w * scale)

    # timeline (neon r1): the mouth snaps open, the front races out, lands, holds at full, then the mouth cuts
    # off first and the rest shreds into the flyer
    front = L * smooth((t - 25) / max(1, lands - 25))
    tail = L * smooth((t - hold_to) / max(1, dies - hold_to)) if t > hold_to else 0.0
    mouth_op *= smooth(t / 25) * (1 - smooth((t - hold_to) / 45))
    death = 1 - smooth((t - (dies - 80)) / 80)
    squash = 1 - 0.75 * smooth((t - hold_to) / max(1, dies - hold_to))

    def draw_root():
        if mouth_op > 0:
            mp = feathered(pc(K['mouth'][frame % len(K['mouth'])]) or pc(K['mouth'][0]), *K['mouth_feather'])
            mw, mh = mp.size
            piv = (mw * 0.06, centre_row(mp, 0.0, 0.2))
            lay(cv, mp, piv, at(-K['tuck']), ang, Lm * scale / mw, Hm * scale / mh, pal, look, glow, hot=1, op=mouth_op, kit=kit)
        b0 = max(tail, Lm * 0.45 - K['body_in'])
        travel = front < L
        b1 = (front - Lt * 0.5) if travel else L - Lt * 0.5
        if b1 - b0 > 3:
            band = pc(K['bands'][frame % len(K['bands'])])
            bw, bh = band.size
            flip = frame % 2 == 1
            # crop the band (never squash it): one uncut stretch as long as the jet's body, in up to 3 parts
            # whose thickness tapers from root to tip
            sy0 = Hb * scale / bh
            seg_px = (b1 - b0) * scale / sy0
            x0 = int(bw * 0.18)
            if seg_px > bw - x0:
                x0 = max(0, int(bw - seg_px))
            seg_px = min(seg_px, bw - x0)
            parts = 3
            for i in range(parts):
                fa, fb = i / parts, (i + 1) / parts
                taper = K['taper'][0] + (K['taper'][1] - K['taper'][0]) * (fa + fb) / 2
                crop = band.crop((int(x0 + seg_px * fa), 0, int(x0 + seg_px * fb) + 2, bh))
                if flip:
                    crop = crop.transpose(Image.FLIP_TOP_BOTTOM)
                al = np.asarray(crop.getchannel('A')).astype(np.float32)
                n = al.shape[1]
                ramp = np.ones(n, np.float32)
                f = max(2, int(n * 0.12))
                if i == 0:
                    ramp[:f] = np.linspace(0, 1, f)
                if i == parts - 1:
                    lead = max(f, int(n * 0.18 * parts)) if travel else f
                    lead = min(lead, n)
                    ramp[-lead:] = np.linspace(1, 0.0 if travel else 0.2, lead)
                crop.putalpha(Image.fromarray((al * ramp[None, :]).clip(0, 255).astype(np.uint8)))
                piv = (0, centre_row(crop, 0, 1))
                sx = ((b1 - b0) * scale * (fb - fa)) / max(1, n - 2)
                sy = sy0 * taper * squash
                P = at(b0 + (b1 - b0) * fa)
                if K['ribbon']:  # a hot under-strip of the same painting, thinner, under the stroke
                    rb = K['ribbon']
                    sub = place(cv, crop, piv, P, ang, sx, sy * rb['k'])
                    if look == 'modern':
                        cv.paint(sub, hexc(pal['core'][1]), rb['modern'][1] * death, 'add')
                    else:
                        cv.paint(sub, hexc(rb['classic'][0]), rb['classic'][1] * death)
                lay(cv, crop, piv, P, ang, sx, sy, pal, look, glow, op=death, kit=kit)

    def draw_front():
        if front <= 2 or t > dies:
            return
        tp = pc(K['tip'])
        tw, th = tp.size
        pv = (tw * 0.98, centre_row(tp, 0.85, 1.0))
        lay(cv, tp, pv, at(min(front, L) - Di * 0.1), ang, Lt * scale / tw, Ht * scale / th * squash, pal, look, glow, op=death, kit=kit)
        if t >= lands:
            ip = pc(K['impact'][frame % len(K['impact'])])
            iw, ih = ip.size
            iop = min(imp_cap, K.get('impact_op', 1.0)) * (1 - smooth((t - hold_to - 20) / 90))
            pop = 1.12 - 0.12 * smooth((t - lands) / 40)
            s_ = Di * scale * pop / max(iw, ih)
            if look == 'classic' and K.get('impact_underlay'):  # Classic: an inkless vermilion underlay
                hx, k_, a_ = K['impact_underlay']
                cv.paint(place(cv, ip, (iw * 0.4, ih / 2), at(L), ang, s_ * k_, s_ * k_), hexc(hx), a_ * iop)
            lay(cv, ip, (iw * 0.4, ih / 2), at(L), ang, s_, s_, pal, look, glow, hot=1, op=iop, kit=kit)
            # embers (level 5 and 6): the painted streaks, inkless, flung past the flyer
            if level >= 5 and pc(K['embers']) is not None:
                ep = pc(K['embers'])
                ew, eh = ep.size
                n = 1 if level == 5 else 2
                fly = smooth((t - lands) / 260)
                for k in range(n):
                    side = (-u[1], u[0])
                    sgn = 1 if k == 0 else -1
                    w = L + (10 + 30 * fly) * (1 + 0.3 * k)
                    off = 8 + 8 * k
                    P = (M[0] + u[0] * w * scale + side[0] * sgn * off * scale, M[1] + u[1] * w * scale + side[1] * sgn * off * scale)
                    s_ = 22 * K['ember_k'] * scale / ew
                    lay(cv, ep, (ew / 2, eh / 2), P, ang + sgn * 0.25, s_, s_, pal, look, glow, hot=1,
                        op=K['ember_op'] * (1 - smooth((t - lands - 150) / 150)), ink=False, kit=kit)

    if behind:
        draw_root()
        behind()
    else:
        draw_root()
    draw_front()


def sprite_scene(kit, level, look, aim, scale=1, t_ms=None, frame=0, label=True):
    name, col, fr, (gx, gy), alt, F = aim
    z = scale
    W, H = 400 * z, 270 * z
    cv = Canvas(grass(look, W, H, z))
    kim, (ax, ay) = korath_cell(level, look, col, fr, z)
    F = (F[0] * z, F[1] * z)
    G = (F[0] + gx * z, F[1] + gy * z)
    fang = math.degrees(math.atan2(F[1] - G[1], F[0] - G[0]))
    fim, (fx, fy) = fomor_cell(look, heading_col(fang), z)
    fpos = (G[0] - fx, G[1] - fy - alt * z)
    sh = Image.new('RGBA', (60 * z, 20 * z), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse((0, 0, 60 * z - 1, 20 * z - 1), fill=(0, 0, 0, 70))
    cv.layer(sh.filter(ImageFilter.GaussianBlur(3 * z)), (G[0] - 30 * z, G[1] - 10 * z))
    a = ANCHORS[str(level)][look][str(col)]
    mouth = a['frames'][fr]
    M = (F[0] + mouth[0] * z, F[1] + mouth[1] * z)
    T = (G[0] + 2 * z, G[1] - (alt + 45) * z)
    draw_k = lambda: cv.layer(kim, (F[0] - ax, F[1] - ay))  # noqa: E731
    if a['hidden']:
        cv.layer(fim, fpos)
        jet(cv, kit, M, T, z, level, look, t_ms, frame, behind=draw_k, hidden=True)
    else:
        draw_k()
        cv.layer(fim, fpos)
        jet(cv, kit, M, T, z, level, look, t_ms, frame)
    img = cv.image()
    if label:
        d = ImageDraw.Draw(img)
        d.text((4, 4), f'{KITS[kit]["name"]}   L{level} {look} - {name}', fill=(255, 255, 255))
        d.text((4, H - 14), 'COMPOSITE: game sprites + painted jet', fill=(235, 235, 235))
    return img


def still_scene(kit, look, idx, level=6):
    f, M, T, box, label = STILL_SCENES[look][idx]
    cv = Canvas(Image.open(STILLS + f + '.png'))
    jet(cv, kit, M, T, 2.08, level, look)
    img = cv.image().crop(box)
    d = ImageDraw.Draw(img)
    d.text((6, 6), f'{KITS[kit]["name"]}   {look} L{level} - {label}', fill=(255, 255, 255))
    d.text((6, img.height - 16), 'COMPOSITE over a real in-game still (208%)', fill=(235, 235, 235))
    return img


# ---------------------------------------------------------------- pick sheets at today's real distances
# The flyer-shots stills give the jet's span today (Korath L6 vs Fomor, measured on the stills): caged attack about
# 43 world px (mouth -> flyer +43, +3) and defending about 88 (-87, +14). Medium (~150) and long (~260) are for a
# longer reach, if the reach test brings one.
REAL_AIMS = [
    # name, column, frame, flyer ground offset from his feet, flyer altitude, his feet on the 400x270 canvas
    ('caged, ~45 px (today)', 14, 0, (75, 54), 40, (130, 190)),
    ('defending, ~90 px (today)', 5, 0, (-119, 91), 60, (300, 160)),
    ('medium, ~150 px', *AIMS[1][1:]),
]


def scene_box(level, look, aim, z=2, w=500, h=400):
    name, col, fr, (gx, gy), alt, F = aim
    m = ANCHORS[str(level)][look][str(col)]['frames'][fr]
    M = (F[0] + m[0], F[1] + m[1])
    T = (F[0] + gx, F[1] + gy - alt - 45)
    cx, cy = (M[0] + T[0]) / 2 * z, (M[1] + T[1]) / 2 * z
    x0 = int(min(max(0, cx - w / 2), 400 * z - w))
    y0 = int(min(max(0, cy - h / 2), 270 * z - h))
    return (x0, y0, x0 + w, y0 + h)


def near_white(img):
    hsv = np.asarray(img.convert('HSV')).astype(np.int32)
    return float(((hsv[..., 2] > 229) & (hsv[..., 1] < 38)).mean())


def pick_sheets(kit):
    out = BJ + f'composites/r2/{kit}/'
    rows = []
    whites = {}
    for look in ('modern', 'classic'):
        for aim in REAL_AIMS:
            tiles = []
            for L in (4, 5, 6):
                box = scene_box(L, look, aim)
                im = sprite_scene(kit, L, look, aim, scale=2, label=False).crop(box)
                bare = sprite_scene(kit, L, look, aim, scale=2, label=False, t_ms=-1000).crop(box)
                whites[(look, aim[0], L)] = near_white(im) - near_white(bare)
                ImageDraw.Draw(im).text((6, 6), f'{look}  L{L}  {aim[0]}', fill=(255, 255, 255))
                tiles.append(im)
            rows.append(grid(tiles, 3))
    sheet = grid(rows, 1, gap=10)
    head = Image.new('RGB', (sheet.width, 22), (18, 18, 18))
    ImageDraw.Draw(head).text((8, 5), f'{KITS[kit]["name"]}: Korath L4 / L5 / L6 vs Fomor at 200%, frozen as the jet lands. '
                              'COMPOSITE: game sprites + painted jet.', fill=(255, 255, 255))
    full = Image.new('RGB', (sheet.width, sheet.height + 22), (18, 18, 18))
    full.paste(head, (0, 0)); full.paste(sheet, (0, 22))
    full.save(out + 'pick-sheet.jpg', quality=88)
    return whites


TIMES = (20, 70, 140, 250, 400, 470)

if __name__ == '__main__':
    kits = sys.argv[1:] or list(KITS)
    for kit in kits:
        out = BJ + f'composites/r2/{kit}/'
        os.makedirs(out, exist_ok=True)
        for look in ('modern', 'classic'):
            grid([sprite_scene(kit, L, look, aim) for L in (4, 5, 6) for aim in AIMS], 4).save(out + f'levels-{look}.jpg', quality=90)
            st = [still_scene(kit, look, i) for i in range(len(STILL_SCENES[look])) if STILL_SCENES[look][i][1]]
            grid(st, len(st)).save(out + f'stills-{look}.jpg', quality=90)
            grid([sprite_scene(kit, L, look, AIMS[1], scale=2).crop((300, 100, 800, 500)) for L in (4, 5, 6)], 3).save(
                out + f'levels-medium-{look}-2x.jpg', quality=90)
            # the timeline: one swing at level 6, medium aim, 200%
            strip = []
            for i, tm in enumerate(TIMES):
                im = sprite_scene(kit, 6, look, AIMS[1], scale=2, t_ms=tm, frame=i, label=False).crop((300, 100, 800, 500))
                ImageDraw.Draw(im).text((6, 6), f'{tm} ms' + ('  (lands)' if tm == 140 else ''), fill=(255, 255, 255))
                strip.append(im)
            grid(strip, 6).save(out + f'timeline-L6-{look}-2x.jpg', quality=90)
        w = pick_sheets(kit)
        print('composited', kit, 'near-white share added by the jet (200% crop):',
              ' '.join(f'{k[0][0]}/{k[1].split(",")[0]}/L{k[2]}={v * 100:.1f}%' for k, v in w.items()))
