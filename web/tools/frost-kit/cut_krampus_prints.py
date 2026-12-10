"""Krampus's hoof prints for Frostmaw's scene 2, laid as a two-legged walk. No pixel painted here.

Source: the cloven-hooves trail Codex painted for frost-chain-art (prints take 1, c1 Classic / m1 Modern,
cell row 1 col 2), lifted off its grey ground by lift_prints.py's colour-to-alpha, the staff's holes (the
shaman's) erased, cut into its five single hooves (each with its dewclaws / heel pad).

Codex painted those five hooves on ONE straight line, all the same foot, all pointing ~40 deg left of the
walk (owner, 10 Dec 2026: "Hoofs are almost in 1 line"). So the cut hooves are re-laid, not used where they
were painted:
  - SIX prints along the painted walk's own direction, --step apart (an even count, so the game's copies of
    the trail, laid end to end a step apart, keep alternating left, right across the seam);
  - left prints (1st, 3rd, 5th: painted hooves 1, 3, 5) sit gap/2 to the walker's left of the walk's centre
    line, right prints (2nd, 4th, 6th: painted hooves 2, 4 and 1 again) gap/2 to its right;
  - every hoof is turned to point along the walk (Codex's hooves point HOOF_AXIS), then its toe out by --toe
    degrees (a left hoof to the walker's left);
  - a right print is its painted hoof laid as a left one, then mirrored across the walk line: the other foot,
    the two rows each other's mirror image (--no-mirror: the right hoof only turned, toe out to the right);
  - turns and mirrors (not the gap: it is square to the walk on screen, as the game measures steps) are
    worked on the ground seen from above (the painting un-squashed by GROUND_Y) and squashed back, so a
    turned hoof keeps the painting's slant (plain screen turns made the left hooves look lying down and the
    mirrored right ones standing up);
  - each print's middle (its box's, as the game measures) sits on its spot, so the steps are even.
The json's "walk" is the centre line (trail px, @2x): the game walks it rather than first-to-last print,
which with an even count would lean across the two rows (frostChain.ts trailLayout).
Built into the game (helper krampus-hooves, 10 Dec 2026, for the owner's OK): the defaults, --gap 12 --step 42
--toe 15, option F of the comparison sheet. The walk runs at -29 deg on screen, so on the painted 32 px step a
wide gap (B, 18 px; options A-C: --step 0 --gap 12 / 18 / 24) laid each left hoof and the next right one level,
side by side: three pairs of feet, a hop (lead's vet). A step of 42 with a 12 px gap tilts that leg up ~13 deg, reads as a
walk, and the six prints' 210 px are walked at 48.6 px/s, the art's own 48 (D/E: --gap 18 --step 40 / 46).

    python3 cut_krampus_prints.py <out root: server/public/assets/frostmaw/prints> [--gap 12] [--step 42] [--toe 15] [--no-mirror]

--gap is the distance between the two rows' centre lines, across the walk on screen, in game (world) px; one
print is PRINT_W wide.
"""
import argparse, importlib.util, json, math, os
from PIL import Image, ImageDraw
here = os.path.dirname(os.path.abspath(__file__))  # lift_prints.py (frost-chain-art) sits beside this file
spec = importlib.util.spec_from_file_location("lp", os.path.join(here, "lift_prints.py")); lp = importlib.util.module_from_spec(spec); spec.loader.exec_module(lp)
SRC = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/frost-chain-art/art-samples/frost-chain/prints/"
# staff holes in the lifted, cropped trail: (x, y, r)
LOOKS = {"classic": ("c1/prints-c.png", [(255, 290, 15), (548, 117, 15)]),
         "modern": ("m1/prints-m.png", [(228, 292, 22), (530, 122, 23)])}
PRINT_W = 24  # one print's in-game width, px
ORDER = [0, 1, 2, 3, 4, 0]  # painted hoof for each laid print, bottom-left first; even indexes the left foot
# where Codex's hooves point (dewclaws / heel pad to toe tips), screen degrees, y down; measured by eye on the
# lifted hooves of both looks (they point up and a little right, much steeper than their -29 deg walk)
HOOF_AXIS = -68
# Codex painted the trail seen at a slant: its ground squashed to this much of its height. The yard's iso grid
# is 0.5, but at 0.5 turned hooves came out stretched long; 0.75 keeps their painted proportions (by eye).
GROUND_Y = 0.75


def cut_hooves(look):
    """The lifted trail's single hooves, bottom-left first: (image, its box in the trail)."""
    f, holes = LOOKS[look]
    sheet = Image.open(SRC + f).convert("RGB")
    cell = sheet.crop((768, 0, 1536, 512))
    g = lp.ground_colour(cell)
    dec = lp.lift(cell, g)
    dec = dec.crop(dec.getbbox())
    mask = Image.new("L", dec.size, 255); d = ImageDraw.Draw(mask)
    for x, y, r in holes: d.ellipse((x - r, y - r, x + r, y + r), fill=0)
    a = Image.composite(dec, Image.new("RGBA", dec.size, (0, 0, 0, 0)), mask)
    a = a.crop(a.getbbox())
    # pieces: each hoof (big) with its dewclaws (small pieces) joined to the nearest hoof
    parts = lp.pieces(a, min_px=40)
    def area(b): return (b[2] - b[0]) * (b[3] - b[1])
    def mid(b): return ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)
    big_parts = [b for b in parts if area(b) > 4000]
    groups = {b: [b] for b in big_parts}
    for b in parts:
        if b in groups: continue
        c = mid(b)
        near = min(big_parts, key=lambda h: (mid(h)[0] - c[0]) ** 2 + (mid(h)[1] - c[1]) ** 2)
        groups[near].append(b)
    hooves = []
    for hoof, members in groups.items():
        box = (min(m[0] for m in members), min(m[1] for m in members), max(m[2] for m in members), max(m[3] for m in members))
        im = a.crop(box)
        # only this hoof's own pieces (a neighbour's corner may reach into its box)
        keep = Image.new("L", im.size, 0); kd = ImageDraw.Draw(keep)
        for m in members: kd.rectangle((m[0] - box[0], m[1] - box[1], m[2] - box[0], m[3] - box[1]), fill=255)
        im = Image.composite(im, Image.new("RGBA", im.size, (0, 0, 0, 0)), keep)
        hooves.append((im, box))
    hooves.sort(key=lambda h: (h[1][0] + h[1][2]) / 2 - (h[1][1] + h[1][3]) / 2)
    return hooves, g


def mat(*rows): return [list(r) for r in rows]
def mul(p, q): return [[sum(p[i][k] * q[k][j] for k in range(2)) for j in range(2)] for i in range(2)]
def rot(deg):  # clockwise on screen (y down)
    t = math.radians(deg); return mat((math.cos(t), -math.sin(t)), (math.sin(t), math.cos(t)))
def refl(deg):  # across the line at `deg`
    f = math.radians(2 * deg); return mat((math.cos(f), math.sin(f)), (math.sin(f), -math.cos(f)))
def ground_angle(dx, dy): return math.degrees(math.atan2(dy / GROUND_Y, dx))  # a screen direction's, on the ground


def turned(im, m):
    """The hoof through the screen matrix `m` (about its middle), centred in a square big enough for any turn."""
    side = math.ceil(math.hypot(*im.size) / GROUND_Y) + 4
    pad = Image.new("RGBA", (side, side), (0, 0, 0, 0)); pad.alpha_composite(im, ((side - im.width) // 2, (side - im.height) // 2))
    det = m[0][0] * m[1][1] - m[0][1] * m[1][0]
    inv = [[m[1][1] / det, -m[0][1] / det], [-m[1][0] / det, m[0][0] / det]]  # PIL wants out -> in
    c = side / 2
    return pad.transform(pad.size, Image.AFFINE, (inv[0][0], inv[0][1], c - inv[0][0] * c - inv[0][1] * c,
                                                  inv[1][0], inv[1][1], c - inv[1][0] * c - inv[1][1] * c), Image.BICUBIC)


def build(look, gap, toe, mirror, step_px=None):
    """The laid trail at @2x game size: (trail image, [(single image, its top left)], json meta)."""
    hooves, g = cut_hooves(look)
    s = 2 * PRINT_W / sorted(h[1][2] - h[1][0] for h in hooves)[len(hooves) // 2]  # source px -> @2x px
    mids = [((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) for _, b in hooves]
    dx, dy = mids[-1][0] - mids[0][0], mids[-1][1] - mids[0][1]
    span = math.hypot(dx, dy); u = (dx / span, dy / span)
    step = span / (len(mids) - 1) if not step_px else step_px * 2 / s  # source px from one print to the next
    # turns, mirrors and the gap are on the ground (top down), then squashed back to the picture's view
    walk = ground_angle(*u)
    # the rows sit square to the walk on screen, as the game measures its steps along it (trailLayout)
    left = (u[1], -u[0])  # the walker's left on screen (y down)
    half = gap / 2 * 2 / s  # half the gap, source px (gap is world px, @2x is 2 per world px)
    axis = ground_angle(math.cos(math.radians(HOOF_AXIS)), math.sin(math.radians(HOOF_AXIS)))
    turn = rot(walk - toe - axis)
    layers = []
    for k, src in enumerate(ORDER):
        im = hooves[src][0]
        is_left = k % 2 == 0
        side = 1 if is_left else -1
        # the hoof pointed along the walk, its toe out to the walker's left; a right foot is that left hoof
        # mirrored across the walk line (--no-mirror: as painted, turned toe out to the right)
        g_m = turn if is_left else (mul(refl(walk), turn) if mirror else rot(walk + toe - axis))
        piece = turned(im, mul(mat((1, 0), (0, GROUND_Y)), mul(g_m, mat((1, 0), (0, 1 / GROUND_Y)))))
        cx = mids[0][0] + u[0] * step * k + left[0] * half * side
        cy = mids[0][1] + u[1] * step * k + left[1] * half * side
        # the print's middle (its box's, as the game measures it: frostChain.ts trailLayout) on its spot, so the
        # game's step from print to print, and across its copies' seams, is the walk's own
        b = piece.getbbox()
        layers.append((piece, cx - (b[0] + b[2]) / 2, cy - (b[1] + b[3]) / 2))
    x0 = min(x for _, x, _ in layers); y0 = min(y for _, _, y in layers)
    x1 = max(x + p.width for p, x, _ in layers); y1 = max(y + p.height for p, _, y in layers)
    W, H = math.ceil((x1 - x0) * s) + 2, math.ceil((y1 - y0) * s) + 2
    trail = Image.new("RGBA", (W, H), (0, 0, 0, 0)); singles = []
    for piece, x, y in layers:
        sw, sh = round(piece.width * s), round(piece.height * s)
        small = piece.resize((sw, sh), Image.LANCZOS)
        px, py = round((x - x0) * s), round((y - y0) * s)
        box = small.getbbox()
        single = small.crop(box)
        at = (px + box[0], py + box[1])
        trail.alpha_composite(single, at)
        singles.append((single, at))
    bb = trail.getbbox()
    trail = trail.crop(bb)
    singles = [(im, (at[0] - bb[0], at[1] - bb[1])) for im, at in singles]
    # the walk's centre line through the first and last print's places, @2x trail px
    def centre(k): return ((mids[0][0] + u[0] * step * k - x0) * s - bb[0], (mids[0][1] + u[1] * step * k - y0) * s - bb[1])
    f = LOOKS[look][0]
    meta = {"trail": list(trail.size), "ground": list(g),
            "from": f"frost-chain-art prints take 1 ({f}), cloven hooves, staff holes erased; re-laid by cut_krampus_prints.py "
                    f"as a two-legged walk: gap {gap} px, step {step * s / 2:.0f} px, toe-out {toe} deg, right foot {'mirrored' if mirror else 'as painted'}, ground {GROUND_Y}",
            "walk": {"from": [round(v, 1) for v in centre(0)], "to": [round(v, 1) for v in centre(len(ORDER) - 1)]},
            "prints": []}
    return trail, singles, meta


def write(out_root, look, gap, toe, mirror, step=None):
    trail, singles, meta = build(look, gap, toe, mirror, step)
    out = os.path.join(out_root, look); os.makedirs(out, exist_ok=True)
    base = f"prints-K.{look}"
    for old in os.listdir(out):  # a fewer-print build must not leave older single prints behind
        if old.startswith(f"{base}-p") and old.endswith("@2x.png"): os.remove(os.path.join(out, old))
    trail.save(os.path.join(out, f"{base}-trail@2x.png"))
    for k, (im, at) in enumerate(singles):
        name = f"{base}-p{k + 1}@2x.png"
        im.save(os.path.join(out, name))
        meta["prints"].append({"file": name, "at": list(at), "size": list(im.size)})
    json.dump(meta, open(os.path.join(out, f"{base}.json"), "w"), indent=1)
    print(base, "trail", trail.size, "prints", len(singles))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("out_root")
    ap.add_argument("--gap", type=float, default=12, help="world px between the left and right rows' centre lines, across the walk")
    ap.add_argument("--toe", type=float, default=15, help="each hoof's toe-out on the ground, degrees")
    ap.add_argument("--ground-y", type=float, default=GROUND_Y, help="how squashed the painting's ground is")
    ap.add_argument("--no-mirror", action="store_true", help="right hooves as painted, not mirrored")
    ap.add_argument("--step", type=float, default=42, help="world px along the walk from one print to the next (0: the painting's, ~31-32)")
    ap.add_argument("--looks", default="classic,modern")
    a = ap.parse_args()
    GROUND_Y = a.ground_y
    for look in a.looks.split(","):
        write(a.out_root, look, a.gap, a.toe, not a.no_mirror, a.step)
