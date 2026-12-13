#!/usr/bin/env python3
"""Build side-by-side 1x (plus 4x nearest-enlarged) comparison of Round 3 Modern & Classic
Gobbard game-sheet cells (col 11, row 0, WITH baked soft shadow) right beside real Inferno
monsters (Grokus, Sabnox, King Wormzer) on the Inferno lava yard ground."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
BASE = HERE.parent
REPO = BASE.parents[1]
REFS = BASE / "refs" / "inferno-sprites"
GAME = BASE / "sheets" / "game"
LAVA = REPO / "server/public/assets/yardbg/lava/2169_inferno_lava1_inferno_lava1.png"
OUT = BASE / "work" / "r3_vs_inferno_inspect.png"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def make_lava(w, h):
    t = Image.open(LAVA).convert("RGBA")
    g = Image.new("RGBA", (w, h))
    for y in range(0, h, t.height):
        for x in range(0, w, t.width):
            g.alpha_composite(t, (x, y))
    return g


def main():
    # Load col 11 row 0 from our Modern & Classic 1x game sheets (64x56 cells)
    g_mod1 = Image.open(GAME / "gobbard-anim.png").convert("RGBA").crop((11 * 64, 0, 12 * 64, 56))
    g_cls1 = Image.open(GAME / "gobbard.png").convert("RGBA").crop((11 * 64, 0, 12 * 64, 56))
    grokus = Image.open(REFS / "grokus-heading6@1x.png").convert("RGBA")
    sabnox = Image.open(REFS / "sabnox-heading6@1x.png").convert("RGBA")
    wormz = Image.open(REFS / "kingwormzer-heading6@1x.png").convert("RGBA")

    items = [
        ("Grokus", grokus),
        ("King Wormzer", wormz),
        ("Gobbard Mod", g_mod1),
        ("Gobbard Cls", g_cls1),
        ("Sabnox", sabnox),
    ]

    # Row 1: True 1x game size; Row 2: 4x nearest-neighbor enlarged
    fnt = ImageFont.truetype(FONT, 20)
    pad = 16
    w_row1 = sum(im.width for _, im in items) + pad * (len(items) + 1)
    h_row1 = max(im.height for _, im in items) + 2 * pad
    r1 = make_lava(w_row1, h_row1)
    x = pad
    for _, im in items:
        r1.alpha_composite(im, (x, h_row1 - pad - im.height))
        x += im.width + pad

    items4 = [(lbl, im.resize((im.width * 4, im.height * 4), Image.NEAREST)) for lbl, im in items]
    w_row4 = sum(im.width for _, im in items4) + pad * (len(items4) + 1)
    h_row4 = max(im.height for _, im in items4) + 2 * pad + 34
    r4 = make_lava(w_row4, h_row4)
    d = ImageDraw.Draw(r4)
    x = pad
    for lbl, im in items4:
        r4.alpha_composite(im, (x, h_row4 - 34 - pad - im.height))
        d.text((x + im.width // 2, h_row4 - 8), lbl, font=fnt, fill=(245, 240, 230), anchor="ms", stroke_width=2, stroke_fill=(0, 0, 0))
        x += im.width + pad

    W = max(r1.width, r4.width)
    out = Image.new("RGBA", (W, r1.height + r4.height + 16), (38, 34, 32, 255))
    out.alpha_composite(r1, ((W - r1.width) // 2, 0))
    out.alpha_composite(r4, (0, r1.height + 16))
    out.convert("RGB").save(OUT)
    print(f"WROTE {OUT} size={out.size}")


if __name__ == "__main__":
    main()
