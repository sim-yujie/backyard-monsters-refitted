"""Lays Fomor's bolt pieces over a real game still the way the game lays take-B light pieces
(docs/labfx-style-b.md, web/src/game/attack/labFx/abilities/C4.ts): an ink copy (tinted `ink`, normal blend,
~12% wider and ~25% taller than the stroke), the stroke on top (tinted `core`, normal blend), and in Modern
only a soft additive glow (the stroke tinted `main`, alpha 0.25). No blur, no light of our own: assembly only.

A STILL MOCK-UP for the lead and neon, not the game: the wiring helper does this in Pixi.
Pillow only (no numpy).
"""
import math
import os

from PIL import Image, ImageChops

CELL = 192
FIT = 176

# Ramps: (birth, death). Fomor's own hot magenta (today's FOMOR_BODY #FF5AD2 / GLOW #D23CFF / TAIL #A03CE6),
# kept off Bandito's lilac. Cores stay out of whiteout.py's near-white cut (saturation >= 0.15).
PALETTES = {
    # neon round 1 (1 Dec): deeper magenta, less white-pink; Classic darker plum, no glow, core at 0.9.
    "modern": {
        "ink": ("#220220", "#3E063B"),
        "core": ("#F064D0", "#C428B4"),
        "main": ("#D926B8", "#8F1FE6"),
        "coreAlpha": 1.0,
        "glow": 0.25,
    },
    "classic": {
        "ink": ("#22051F", "#3C0D36"),
        "core": ("#E28AD0", "#BA5EA8"),
        "coreAlpha": 1.0,  # neon asked 0.9; style-b: Classic is never toned down
        "glow": 0.0,
    },
}

INK_X, INK_Y = 1.12, 1.25


def hexrgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))


def ramp(pair, t):
    a, b = hexrgb(pair[0]), hexrgb(pair[1])
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def frames(cut_dir, part):
    out = []
    i = 0
    while os.path.exists(os.path.join(cut_dir, "frames", f"{part}-{i}.png")):
        out.append(Image.open(os.path.join(cut_dir, "frames", f"{part}-{i}.png")).convert("RGBA"))
        i += 1
    return out


def _tinted(tile, colour, alpha):
    a = tile.getchannel("A")
    if alpha < 1:
        a = a.point(lambda v: round(v * alpha))
    img = Image.new("RGBA", tile.size, colour + (0,))
    img.putalpha(a)
    return img


def _shape(img, sx, sy, angle):
    w, h = max(1, round(img.width * sx)), max(1, round(img.height * sy))
    img = img.resize((w, h), Image.LANCZOS)
    if angle:
        img = img.rotate(-angle, resample=Image.BICUBIC, expand=True)
    return img


def place(base, tile, look, size, at, angle=0.0, t=0.5, alpha=1.0, ink=True):
    """Lays one piece on `base` (RGB, changed in place) centred at `at` (screen px), its painted extent
    (FIT px of the cell) drawn `size` px across, turned `angle` degrees clockwise (screen y is down).
    `t` is the piece's life share for the colour ramps."""
    pal = PALETTES[look]
    k = size / FIT
    layers = []
    if ink:
        layers.append(("normal", _shape(_tinted(tile, ramp(pal["ink"], t), alpha), k * INK_X, k * INK_Y, angle)))
    core = _shape(_tinted(tile, ramp(pal["core"], t), alpha * pal["coreAlpha"]), k, k, angle)
    layers.append(("normal", core))
    if pal["glow"] > 0:
        layers.append(("add", _shape(_tinted(tile, ramp(pal["main"], t), alpha * pal["glow"]), k, k, angle)))
    for mode, img in layers:
        x, y = round(at[0] - img.width / 2), round(at[1] - img.height / 2)
        if mode == "normal":
            layer = Image.new("RGBA", base.size)
            layer.alpha_composite(img, (max(0, x), max(0, y)), (max(0, -x), max(0, -y)))
            merged = base.convert("RGBA")
            merged.alpha_composite(layer)
            base.paste(merged.convert("RGB"))
        else:
            # Additive: colour times alpha, added.
            a = img.getchannel("A")
            rgb = Image.merge("RGB", [ImageChops.multiply(c, a) for c in img.convert("RGB").split()])
            layer = Image.new("RGB", base.size)
            layer.paste(rgb, (x, y))
            base.paste(ImageChops.add(base, layer))
    return base


# Timing assumed for the wiring (the game's tick is 12.5 ms, 80 a second; Fomor's shot flies
# PROJECTILE_TICKS 16 = 200 ms and he swings every ~9 ticks at L6).
TICK_MS = 12.5
FLIGHT_TICKS = 16
BOLT_FPS = 30          # the flight loop
LAUNCH_FPS = 42        # 6 frames = 143 ms
IMPACT_FPS = 30        # 6 frames = 200 ms
# Drawn sizes at 100% zoom, screen px = world px at scale 1 (the painted extent across).
SIZES = {"bolt": 28, "launch": 18, "impact": 32}
ARC = 12
# The launch flash is drawn this share of its size ahead of the mouth, along the path, so its back half
# does not cover Fomor's face (the painted flash spreads behind its root too).
LAUNCH_LEAD = 0.2


def flight_point(a, b, age, flight=FLIGHT_TICKS, arc=ARC):
    t = max(0.0, min(1.0, age / flight))
    x = a[0] + (b[0] - a[0]) * t
    y = a[1] + (b[1] - a[1]) * t - math.sin(t * math.pi) * arc
    return x, y


def flight_angle(a, b, age, flight=FLIGHT_TICKS, arc=ARC):
    p = flight_point(a, b, age - 0.25, flight, arc)
    q = flight_point(a, b, age + 0.25, flight, arc)
    return math.degrees(math.atan2(q[1] - p[1], q[0] - p[0]))


def frame_at(ms, fps, n, loop=False):
    i = int(ms / (1000 / fps))
    if loop:
        return i % n
    return i if i < n else None


def lay_shot(base, kit, look, a, b, age, scale=1.0, sizes=SIZES):
    """Everything one shot draws `age` ticks after the swing: the launch flash at `a`, the bolt in flight,
    the impact burst at `b` from landing. `kit` maps part -> frames."""
    ms = age * TICK_MS
    path = math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
    i = frame_at(ms, LAUNCH_FPS, len(kit["launch"]))
    if i is not None:
        d = sizes["launch"] * scale * LAUNCH_LEAD
        at0 = (a[0] + math.cos(math.radians(path)) * d, a[1] + math.sin(math.radians(path)) * d)
        place(base, kit["launch"][i], look, sizes["launch"] * scale, at0, path, t=i / max(1, len(kit["launch"]) - 1))
    if age < FLIGHT_TICKS:
        j = frame_at(ms, BOLT_FPS, len(kit["bolt"]), loop=True)
        at = flight_point(a, b, age)
        place(base, kit["bolt"][j], look, sizes["bolt"] * scale, at, flight_angle(a, b, age), t=age / FLIGHT_TICKS)
    else:
        k = frame_at(ms - FLIGHT_TICKS * TICK_MS, IMPACT_FPS, len(kit["impact"]))
        if k is not None:
            place(base, kit["impact"][k], look, sizes["impact"] * scale, b, 0, t=k / max(1, len(kit["impact"]) - 1))
    return base
