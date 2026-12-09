"""Review sheets (layout and labels only): new pictures at in-game size x2 between the real buildings, on grass and snow.

    python3 tools/sheets.py takes      # sheets/takes-th.png, sheets/takes-silo.png: Classic takes vs real Classic + Modern pick
    python3 tools/sheets.py damage     # sheets/damage-<piece>-<look>.png: intact | damaged | destroyed beside the real ones
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parents[1]
ROOT = HERE.parents[1]
B = ROOT / "server/public/assets/buildings"
GRASS, SNOW = (98, 140, 64, 255), (226, 234, 240, 255)
WIDTH = {"th": 154, "silo": 68}
# The Classic picks stand a little narrower (their takes are taller): frost_files.py WIDTH.
CLASSIC_WIDTH = {"th": 150, "silo": 66}


def font(size=16):
    try:
        return ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", size)
    except OSError:
        return ImageFont.load_default()


def game2x(path, width=None, k=None):
    """A picture at in-game size x2: a real @2x file as it is, a real 1x Flash png doubled, a cut scaled to `width` (or by `k`)."""
    im = Image.open(path).convert("RGBA")
    name = Path(path).name
    if "@2x" in name:
        return im
    if width is None and k is None:
        return im.resize((im.width * 2, im.height * 2), Image.LANCZOS)
    k = k if k is not None else width / im.width
    return im.convert("RGBa").resize((round(im.width * k * 2), round(im.height * k * 2)), Image.LANCZOS).convert("RGBA")


def row(items, bg, title=""):
    gap, lab = 36, 30
    h = max(i.height for _, i in items) + lab + 40
    w = sum(i.width for _, i in items) + gap * (len(items) + 1)
    c = Image.new("RGBA", (w, h + (40 if title else 0)), bg)
    d = ImageDraw.Draw(c)
    top = 0
    if title:
        d.text((gap, 8), title, fill=(0, 0, 0), font=font(22))
        top = 40
    x = gap
    for label, im in items:
        c.alpha_composite(im, (x, top + h - lab - im.height))
        d.text((x, top + h - lab + 4), label, fill=(0, 0, 0), font=font(15))
        x += im.width + gap
    return c


def stack(rows):
    w = max(r.width for r in rows)
    c = Image.new("RGBA", (w, sum(r.height for r in rows)), (40, 40, 40, 255))
    y = 0
    for r in rows:
        c.alpha_composite(r, (0, y))
        y += r.height
    return c.convert("RGB")


def takes():
    out = HERE / "sheets"
    out.mkdir(exist_ok=True)
    th = [("REAL Classic TH 8", game2x(B / "townhall/top.8.png")), ("REAL Classic TH 10", game2x(B / "townhall/top.10.png"))]
    th += [(f"Classic take {n}", game2x(HERE / f"cut/th-c{n}.png", WIDTH["th"])) for n in (1, 2, 3)]
    th += [("Modern (approved)", game2x(HERE / "r1/th-a-m.png", WIDTH["th"]))]
    stack([row(th, GRASS, "Frost Town Hall A, Classic takes (in-game size x2)"), row(th, SNOW)]).save(out / "takes-th.png")
    si = [("REAL Classic Silo", game2x(B / "storagesilo/top.3.png"))]
    si += [(f"Classic take {n}", game2x(HERE / f"cut/silo-c{n}.png", WIDTH["silo"])) for n in (1, 2, 3)]
    si += [("Modern (approved)", game2x(HERE / "r1/silo-c-m.png", WIDTH["silo"])), ("REAL Modern Silo", game2x(B / "storagesilo/top.3d1@2x.webp"))]
    stack([row(si, GRASS, "Frost Silo C, Classic takes (in-game size x2)"), row(si, SNOW)]).save(out / "takes-silo.png")


def damage():
    out = HERE / "sheets"
    real = {
        ("th", "m"): [("REAL Modern Under Hall", B / "itownhall/top.c3@2x.webp"), ("damaged", B / "itownhall/top.c3.damaged@2x.webp"),
                      ("destroyed", B / "itownhall/top.c3.destroyed@2x.webp")],
        ("th", "c"): [("REAL Classic TH 10", B / "townhall/top.10.png"), ("damaged", B / "townhall/top.10.damaged.png"),
                      ("destroyed", B / "townhall/top.10.destroyed.png")],
        ("silo", "m"): [("REAL Modern Silo", B / "storagesilo/top.3d1@2x.webp"), ("damaged", B / "storagesilo/top.3d1.damaged@2x.webp"),
                        ("destroyed", B / "storagesilo/top.3d1.destroyed@2x.webp")],
        ("silo", "c"): [("REAL Classic Silo", B / "storagesilo/top.3.png"), ("damaged", B / "storagesilo/top.3.damaged.png"),
                        ("destroyed", B / "storagesilo/top.3.destroyed.png")],
    }
    for (piece, look), reals in real.items():
        ref = HERE / f"cut/{piece}-{look}-ref.png"
        if not ref.exists():
            continue
        width = WIDTH[piece] if look == "m" else CLASSIC_WIDTH[piece]
        k = width / Image.open(ref).width
        new = [("NEW intact", game2x(HERE / f"cut/{piece}-{look}-intact.png", width))]
        new += [(f"NEW {s}", game2x(HERE / f"cut/{piece}-{look}-{s}.png", k=k)) for s in ("damaged", "destroyed")]
        old = [(n, game2x(p)) for n, p in reals]
        name = f"Frost {'Town Hall' if piece == 'th' else 'Silo'} {'Modern' if look == 'm' else 'Classic'}: intact | damaged | destroyed"
        stack([row(new + old, GRASS, name), row(new + old, SNOW)]).save(out / f"damage-{piece}-{look}.png")


if __name__ == "__main__":
    {"takes": takes, "damage": damage}.get(sys.argv[1], lambda: None)()


def soft():
    """sheets/takes-soft.png: each Classic take at its @2x crispness, and as a 1x picture doubled (as the real Flash
    pictures are drawn), beside the real Classic Town Hall 10 and Silo, doubled the same way."""
    out = HERE / "sheets"

    def one_x(im):
        small = im.convert("RGBa").resize((im.width // 2, im.height // 2), Image.LANCZOS)
        return small.resize((small.width * 2, small.height * 2), Image.LANCZOS).convert("RGBA")

    rows = []
    for piece, real in (("th", B / "townhall/top.10.png"), ("silo", B / "storagesilo/top.3.png")):
        items = [("REAL Classic", game2x(real))]
        for n in (1, 2, 3):
            two = game2x(HERE / f"cut/{piece}-c{n}.png", WIDTH[piece])
            items += [(f"take {n} @2x", two), (f"take {n} 1x", one_x(two))]
        rows.append(row(items, GRASS))
    stack(rows).save(out / "takes-soft.png")


if __name__ == "__main__" and sys.argv[1] == "soft":
    soft()
