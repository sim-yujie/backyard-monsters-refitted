"""Game files of the Christmas present from cut/ (see cut.py): python make_files.py
Writes to files/ all three designs in both looks, closed and open, as <name>@2x and @1x with a shadow JPEG, and rows.json
(art-table offsets, game units, from the building's origin). Design a goes to the game folder with export_game.py."""
import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).parent
OUT = HERE / "files"
SCALE = 0.375                     # sheet px -> game px: the closed box is 150 high, as the Trojan Horse (152)
FOOT = 82                         # the front corner stands this far below the origin (the horse's feet: 87; footprint 100)
SHEET = {"modern": "m1", "classic": "c1"}
# sheet px of the front (lowest) ground corner, and a further zoom for the open picture so its box is as wide as the closed one
PLACE = {
    "a": {"closed": (255, 454.5, 1.0), "open": (250, 454.5, 1.045)},
    "b": {"closed": (276, 454.5, 1.0), "open": (276, 454.5, 1.0)},
    "c": {"closed": (256, 420, 1.0), "open": (256, 400, 1.0)},
}
# ground outline in game px from the front corner, and how far its shadow reaches to the right
GROUND = {
    "a": {"closed": ([(0, 0), (-65, -33), (0, -65), (62, -33)], 56), "open": ([(0, 0), (-65, -33), (0, -65), (62, -33)], 34)},
    "b": {"closed": ([(10, 0), (-62, -36), (0, -68), (62, -30)], 50), "open": ([(10, 0), (-62, -36), (0, -68), (62, -30)], 32)},
    "c": {"closed": ([(0, 4), (-34, -4), (-42, -20), (-20, -36), (20, -36), (42, -20), (34, -4)], 62),
          "open": ([(0, 2), (-44, -8), (-62, -30), (-30, -52), (30, -52), (62, -30), (44, -6)], 16)},
}


def picture(design, state, look, k):
    """The picture at k px per game px, on a canvas whose origin is the building's origin; returns it cropped, with its offset."""
    im = Image.open(HERE / "cut" / f"{SHEET[look]}-{design}-{state}.png").convert("RGBa")
    fx, fy, zoom = PLACE[design][state]
    s = SCALE * zoom * k                                       # canvas px per sheet px
    size, ox, oy = 320 * k, 160 * k, 160 * k
    # reduce first (LANCZOS), then place: the source window is chosen so the corner lands on (0, FOOT)
    left, top = fx - ox / s, fy - (oy + FOOT * k) / s
    pad = 700
    big = Image.new("RGBa", (512 + 2 * pad, 512 + 2 * pad))
    big.paste(im, (pad, pad))
    out = big.resize((size, size), Image.LANCZOS, box=(left + pad, top + pad, left + pad + size / s, top + pad + size / s))
    return out.convert("RGBA")


def crop_even(two):
    """Crop a 2x canvas so the 1x size is even (the 1.5x copy then has whole pixels). Returns picture, x, y in game px."""
    l, t, r, b = two.getchannel("A").point(lambda v: 255 if v > 3 else 0).getbbox()
    x0, y0 = l // 2, t // 2
    w, h = -(-(r - 2 * x0) // 2), -(-(b - 2 * y0) // 2)
    w, h = w + w % 2, h + h % 2
    return two.crop((2 * x0, 2 * y0, 2 * (x0 + w), 2 * (y0 + h))), x0 - 160, y0 - 160


def shadow(design, state):
    """Soft shadow on white, falling to the right and a little down, as the horse's and the Town Hall's do."""
    pts, reach = GROUND[design][state]
    N, S = 400, 4
    pts = [(p[0] + 200, p[1] + FOOT + 160) for p in pts]

    def poly(points, blur):
        m = Image.new("L", (N * S, N * S), 0)
        ImageDraw.Draw(m).polygon([(x * S, y * S) for x, y in points], fill=255)
        return np.asarray(m.resize((N, N), Image.BOX).filter(ImageFilter.GaussianBlur(blur)), float) / 255

    total = np.zeros((N, N))
    steps = 14                                                 # the shape slid along the light: darker and sharper near the box
    for i in range(steps):
        t = i / (steps - 1)
        total = np.maximum(total, poly([(x + reach * t, y + 5 * t) for x, y in pts], 2.0 + 7 * t) * (0.72 - 0.34 * t))
    v = np.clip(255 * (1 - total), 0, 255)
    v[v > 252] = 255
    im = Image.fromarray(v.round().astype(np.uint8), "L")
    l, t, r, b = im.point(lambda q: 255 if q < 255 else 0).getbbox()
    l, t, r, b = l - 4, t - 4, r + 4, b + 4                    # a white rim, so JPEG leaves no box edge
    return im.crop((l, t, r, b)).convert("RGB"), l - 200, t - 160


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    rows = {}
    for d in "abc":
        for st in ("closed", "open"):
            sh, sx, sy = shadow(d, st)
            sh.save(OUT / f"{d}-{st}-shadow.jpg", quality=95, subsampling=0)
            for look in SHEET:
                two, x, y = crop_even(picture(d, st, look, 2))
                name = f"{d}-{st}-{look}"
                two.save(OUT / f"{name}@2x.png", optimize=True)
                w, h = two.width // 2, two.height // 2
                rows[name] = {"top": [x, y], "size": [w, h], "shadow": [sx, sy], "shadowSize": list(sh.size)}
                print(name, rows[name])
    (HERE / "rows.json").write_text(json.dumps(rows, indent=1) + "\n")
