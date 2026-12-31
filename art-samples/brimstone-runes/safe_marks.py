"""Redraw the Brimstone rune rings with no letters on them.

uv run --no-project --with pillow --with numpy python safe_marks.py <old dir> <out dir>

Codex painted marks that look like old Norse letters. Hate groups use several
of those letters, so no ring may carry letters of any alphabet (owner, 31 Dec
2026). Only the four diamonds and the loose embers outside the ring are kept
from the painting. The ring lines are drawn again, and between them stand
flame drops, dots and small circles: plain shapes that are no letter, cross or
bent arm whichever way they are turned. They are drawn here, not by an image
model, so none can come back as a letter.

<old dir> holds the painted rings (git show 5b6663cc0:server/public/assets/
buildings/brimstonerunes/). Writes sigil<N>-<s|l>.<look>.v2@2x.webp.
"""

import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

W, H, UP = 832, 416, 4
#: Left, right, front left and front right diamond of each painted ring, px in the 832x416 picture.
DIAMONDS = {
    ("classic", 1): [(110, 208), (735, 208), (276, 345), (568, 345)],
    ("classic", 2): [(110, 204), (755, 202), (281, 342), (583, 339)],
    ("classic", 3): [(108, 206), (747, 204), (276, 339), (575, 339)],
    ("classic", 4): [(108, 208), (728, 208), (271, 339), (562, 339)],
    ("modern", 1): [(105, 209), (734, 209), (248, 335), (593, 335)],
    ("modern", 2): [(105, 211), (736, 211), (249, 332), (595, 332)],
    ("modern", 3): [(105, 211), (754, 212), (252, 332), (606, 332)],
    ("modern", 4): [(103, 212), (729, 212), (245, 331), (588, 331)],
}
#: The ring lines, outer to inner, as shares of the outer one.
LINES = {1: [1.0], 2: [1.0, 0.83], 3: [1.0, 0.85, 0.73], 4: [1.0, 0.86, 0.75, 0.65]}
#: Marks per band. Kept off numbers that hate groups use as codes (14, 18, 88).
MARKS = {1: [20], 2: [24], 3: [24, 32], 4: [24, 32, 36]}
STYLE = {
    "modern": {"glow": (255, 60, 0), "core": (255, 205, 70), "line": 3.0, "rough": 0.0},
    "classic": {"glow": (215, 72, 0), "core": (244, 152, 30), "line": 2.6, "rough": 0.0025},
}


def shape(kind: str) -> list[tuple[float, float]]:
    """An outline in (along the ring, outward), about -0.5 to 0.5."""
    if kind == "flame":
        pts = []
        for i in range(40):
            t = 2 * math.pi * i / 40
            pts.append((0.30 * math.sin(t) * math.sin(t / 2) ** 1.6, 0.5 * math.cos(t)))
        return pts
    r = {"dot": 0.13, "circle": 0.24, "hole": 0.13}[kind]
    return [(r * math.cos(2 * math.pi * i / 32), r * math.sin(2 * math.pi * i / 32)) for i in range(32)]


def ring(look: str, level: int, painted: Image.Image) -> Image.Image:
    style = STYLE[look]
    spots = DIAMONDS[look, level]
    (lx, ly), (rx, ry) = spots[0], spots[1]
    cx, cy, a, b = (lx + rx) / 2, (ly + ry) / 2, (rx - lx) / 2, 172.0
    rng = np.random.default_rng(level)
    waves = [(k, rng.uniform(0, 6.28)) for k in (7, 13, 23, 41)]

    def at(angle: float, r: float) -> tuple[float, float]:
        r += style["rough"] * sum(math.sin(k * angle + p) for k, p in waves) / 2
        return (cx + a * r * math.cos(angle)) * UP, (cy + b * r * math.sin(angle)) * UP

    mask = Image.new("L", (W * UP, H * UP))
    draw = ImageDraw.Draw(mask)
    lines = LINES[level] if not (look == "classic" and level == 1) else [1.0, 0.83]
    for i, share in enumerate(lines):
        points = [at(2 * math.pi * k / 720, share) for k in range(721)]
        draw.line(points, fill=255 if i == 0 else 215, width=round(style["line"] * (1 if i == 0 else 0.75) * UP), joint="curve")

    edges = lines + [0.83] if len(lines) == 1 else lines
    for band, count in enumerate(MARKS[level]):
        outer, inner = edges[band], edges[band + 1]
        mid, tall = (outer + inner) / 2, (outer - inner) * 0.78
        for i in range(count):
            # Half a step off the front, so the pattern is the same left and right.
            angle = math.pi / 2 + 2 * math.pi * (i + 0.5) / count
            px, py = at(angle, mid)
            if any(abs(px / UP - x) + abs(py / UP - y) < 66 for x, y in spots):
                continue
            step = min(i, count - 1 - i)
            kinds = ["flame"] if step % 2 == 0 else (["circle", "hole"] if step % 4 == 1 else ["dot"])
            for kind in kinds:
                draw.polygon([at(angle + u * tall / mid, mid + v * tall) for u, v in shape(kind)], fill=0 if kind == "hole" else 255)

    mask = mask.resize((W, H), Image.Resampling.LANCZOS)
    glow = ImageChops.add(mask.filter(ImageFilter.GaussianBlur(3)), mask.filter(ImageFilter.GaussianBlur(9)).point(lambda v: v // 2))
    black = Image.new("RGB", (W, H))
    drawn = ImageChops.lighter(
        Image.composite(Image.new("RGB", (W, H), style["glow"]), black, glow.point(lambda v: min(255, round(v * 1.7)))),
        Image.composite(Image.new("RGB", (W, H), style["core"]), black, mask),
    )

    # The painted embers: what lies well outside the ring.
    yy, xx = np.mgrid[0:H, 0:W]
    far = np.hypot((xx - cx) / a, (yy - cy) / b)
    outside = Image.fromarray((np.clip((far - 1.07) / 0.03, 0, 1) * 255).astype("uint8"))
    drawn = ImageChops.lighter(drawn, Image.composite(painted, black, outside))

    # The painted diamonds, over the lines, with a soft light round the lit ones.
    for i, (x, y) in enumerate(spots):
        order = [0, 2, 3, 1].index(i)
        cut = Image.new("L", (W * UP, H * UP))
        hw, hh = 39, 42 if look == "classic" else 38
        ImageDraw.Draw(cut).polygon([((x - hw) * UP, y * UP), (x * UP, (y - hh) * UP), ((x + hw) * UP, y * UP), (x * UP, (y + hh) * UP)], fill=255)
        cut = cut.resize((W, H), Image.Resampling.LANCZOS)
        if order < level:
            halo = cut.filter(ImageFilter.GaussianBlur(9)).point(lambda v: round(v * 0.7))
            drawn = ImageChops.lighter(drawn, Image.composite(Image.new("RGB", (W, H), style["glow"]), black, halo))
        drawn = Image.composite(painted, drawn, cut)
    return drawn


def main() -> None:
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    for look, level in DIAMONDS:
        pic = ring(look, level, Image.open(src / f"sigil{level}-l.{look}@2x.webp").convert("RGB"))
        for name, size in {"l": (W, H), "s": (W // 2, H // 2)}.items():
            pic.resize(size, Image.Resampling.LANCZOS).save(out / f"sigil{level}-{name}.{look}.v2@2x.webp", lossless=True, quality=100, method=6)


if __name__ == "__main__":
    main()
