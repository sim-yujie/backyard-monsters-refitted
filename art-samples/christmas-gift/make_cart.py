"""The final present (owner, 24 Dec 2026: design B on the cart, but properly gift-wrapped): python make_cart.py
Cuts m3 (Modern) and c4 (Classic), closed left and open right, and writes the game files into
server/public/assets/buildings/christmasgift/ under design A's names. Prints the offsets for christmasGiftArt.ts."""
from pathlib import Path
import numpy as np
from PIL import Image
from cut import key
from make_files import FOOT, crop_even, shadow

HERE = Path(__file__).parent
GAME = HERE.parents[1] / "server/public/assets/buildings/christmasgift"
SCALE = 0.23                        # sheet px -> game px: about 156 high, as the Trojan Horse (152)
CORNER = (380, 871.5)               # sheet px in each half: under the box's front corner, on the front wheel's ground line
# the cart's outline on the ground in game px from there (its wheels), and how far the shadow reaches to the right
GROUND = [(14, -1), (-62, -32), (-56, -40), (8, -66), (66, -30), (58, -20)]
REACH = {"closed": 52, "open": 38}


def place(cell, k):
    """The cut-out at k px per game px on a 320-unit canvas whose middle is the building's origin."""
    s, pad = SCALE * k, 900
    big = Image.new("RGBa", (768 + 2 * pad, 1024 + 2 * pad))
    big.paste(cell.convert("RGBa"), (pad, pad))
    left, top = CORNER[0] - 160 * k / s + pad, CORNER[1] - (160 + FOOT) * k / s + pad
    return big.resize((320 * k, 320 * k), Image.LANCZOS, box=(left, top, left + 320 * k / s, top + 320 * k / s)).convert("RGBA")


for i, state in enumerate(("closed", "open")):
    sh, sx, sy = shadow(GROUND, REACH[state])
    sh.save(GAME / f"{state}-shadow.jpg", quality=95, subsampling=0)
    print(state, "shadow", [sx, sy], sh.size)
    for sheet, stem, ext in (("c4", state, "png"), ("m3", f"{state}.modern", "webp")):
        rgb = np.array(Image.open(HERE / sheet / "sheet.png").convert("RGB"))
        two, x, y = crop_even(place(Image.fromarray(key(rgb[:, i * 768:(i + 1) * 768]), "RGBA"), 2))
        w, h = two.width // 2, two.height // 2
        for k, tag in ((2, "@2x"), (1.5, "@1.5x"), (1, "@1x")):
            if k == 1.5 and ext == "png":
                continue
            im = two if k == 2 else two.convert("RGBa").resize((int(w * k), int(h * k)), Image.LANCZOS).convert("RGBA")
            im.save(GAME / f"{stem}{tag}.{ext}", **({"optimize": True} if ext == "png" else {"quality": 92, "method": 6}))
        print(stem, "top", [x, y], "size", [w, h])
