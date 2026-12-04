"""sheets.py : the Gold Spurtz Cannon's sample sheets: plain | Gold | Black, each drawn as the yard draws it (Flash shadow,
then the base and the turret's first cell in Classic; the 3D still in Modern), on real yard grass.

    uv run --with numpy --with pillow python -I art-samples/gold-spurtz/sheets.py <worktree> <samples folder>

<samples folder> holds classic-A/B/C (recolour.py) and modern-A/B/C-full4x.png (spurtz3d.py `3 full 5`, SPURTZ_GOLD=A/B/C,
LOOK3D_NO_LINE=1). Writes overview.png (every direction in both looks), sheet-A/B/C.png (one direction, both looks, the
damaged and destroyed looks too) into the samples folder.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

REPO = Path(sys.argv[1]).resolve()
SAMPLES = Path(sys.argv[2]).resolve()
A = REPO / "server" / "public" / "assets" / "buildings"
GRASS = REPO / "server" / "public" / "assets" / "yardbg" / "grass" / "2174_isograss1_isograss1.png"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"

# The Flash rows (buildingArtData.ts 136, 137): base, damaged, destroyed, shadow, the turret strips' first cell.
FLASH = {
    "plain": dict(base=(-39, -35), destroyed=(-39, -13), shadow=(-31, 10), top=(-27, -57, 51, 43)),
    "black": dict(base=(-39, -35), destroyed=(-39, -13), shadow=(-31, 10), top=(-27, -57, 54, 42)),
}
# The Modern stills (buildingArtTiers.ts 136, 137) and where a 4x render's ground pixel stands (spurtzpost.py GROUND).
MODERN_TOP = {"plain": (-38, -48), "black": (-40, -47)}
GROUND_4X, GROUND = (320, 430), {"plain": (-1.5, 33.0), "bell": (-1.5, 36.0)}
SHAPE = {"A": "plain", "B": "plain", "C": "bell"}
NAMES = {"A": "A  gold plate", "B": "B  gold and black", "C": "C  gold bell"}
NOTES = {"A": "plain's body, all gold; hose a deeper gold, canisters paler",
         "B": "plain's body in gold; the hose and pipe the Black's black",
         "C": "the Black's taller bell and rivets, all gold"}
W2, H2, OX, OY = 280, 280, 120, 150          # a 2x cell: the building's origin at (OX, OY)


def rgba(p):
    return Image.open(p).convert("RGBA")


def resize_pm(im, size):
    a = np.asarray(im.convert("RGBA")).astype(np.float32) / 255
    a[..., :3] *= a[..., 3:4]
    ch = [Image.fromarray(a[..., i]).resize(size, Image.LANCZOS) for i in range(4)]
    b = np.stack([np.asarray(c) for c in ch], -1).clip(0, 1)
    b[..., :3] /= np.maximum(b[..., 3:4], 1e-6)
    return Image.fromarray((b * 255 + 0.5).clip(0, 255).astype(np.uint8), "RGBA")


def multiply(dst, shadow_rgb, at):
    """A Flash shadow JPEG drawn with a multiply blend (BFOUNDATION.as:1108)."""
    sh = shadow_rgb.convert("RGB")
    x, y = at
    box = (x, y, x + sh.width, y + sh.height)
    region = dst.crop(box)
    m = np.asarray(region).astype(float)
    s = np.asarray(sh).astype(float) / 255
    m[..., :3] *= s
    dst.paste(Image.fromarray(m.round().astype(np.uint8), "RGBA"), box)


def cell(kind, draw):
    """One tower at 2x on grass, as the yard draws it; draw(cell) adds the pictures."""
    g = grass((W2, H2))
    draw(g)
    return g


def grass(size):
    t = rgba(GRASS)
    g = Image.new("RGBA", size)
    for y in range(0, size[1], t.height):
        for x in range(0, size[0], t.width):
            g.alpha_composite(t, (x, y))
    return g


def at2(xy):
    return OX + 2 * xy[0], OY + 2 * xy[1]


def up2(im):
    return im.resize((im.width * 2, im.height * 2), Image.LANCZOS)


def classic(folder, rows, state="normal"):
    def draw(g):
        multiply(g, up2(Image.open(folder / "normal_damaged_shadow.jpg").convert("RGB")), at2(rows["shadow"]))
        if state == "destroyed":
            g.alpha_composite(up2(rgba(folder / "destroyed_base.png")), at2(rows["destroyed"]))
            return
        base = "damaged_base.png" if state == "damaged" else "normal_base.png"
        g.alpha_composite(up2(rgba(folder / base)), at2(rows["base"]))
        x, y, w, h = rows["top"]
        strip = "top-damaged-anim.v2.png" if state == "damaged" else "top-normal-anim.v2.png"
        g.alpha_composite(up2(rgba(folder / strip).crop((0, 0, w, h))), at2((x, y)))
    return cell("classic", draw)


def modern_shipped(folder, top):
    def draw(g):
        multiply(g, up2(Image.open(folder / "normal_damaged_shadow.jpg").convert("RGB")), at2((-31, 10)))
        g.alpha_composite(rgba(folder / "top.t1@2x.webp"), at2(top))
    return cell("modern", draw)


def modern_render(path, shape):
    """A 4x render halved to 2x, its ground pixel on the shape's ground."""
    def draw(g):
        multiply(g, up2(Image.open(A / "spurtztower" / "normal_damaged_shadow.jpg").convert("RGB")), at2((-31, 10)))
        r = rgba(path)
        r2 = resize_pm(r, (r.width // 2, r.height // 2))
        gx, gy = GROUND[shape]
        g.alpha_composite(r2, (round(OX + 2 * gx - GROUND_4X[0] / 2), round(OY + 2 * gy - GROUND_4X[1] / 2)))
    return cell("modern", draw)


def crop_all(cells, pad=6):
    """Every cell cut to the same box: what any of them covers over the grass."""
    return cells  # the cells are already the same size; the grass shows the yard's own scale


def sheet(rows, scale, title, out, sub=None):
    """rows: [(label, [(caption, cell 2x), ...])], each cell shown at scale x game size (scale/2 of the 2x)."""
    f, fs, fl = ImageFont.truetype(FONT, 26), ImageFont.truetype(FONT, 18), ImageFont.truetype(FONT, 22)
    cw, ch = int(W2 * scale / 2), int(H2 * scale / 2)
    gap, lab, head, side = 10, 30, 70 if sub else 48, 150
    ncol = max(len(r[1]) for r in rows)
    g = Image.new("RGBA", (side + ncol * (cw + gap) + gap, head + len(rows) * (ch + lab + gap) + gap), (24, 26, 30, 255))
    d = ImageDraw.Draw(g)
    d.text((gap, 10), title, fill=(255, 255, 255), font=f)
    if sub:
        d.text((gap, 42), sub, fill=(200, 200, 210), font=fs)
    for i, (label, cells) in enumerate(rows):
        y = head + i * (ch + lab + gap)
        d.text((gap, y + lab + ch // 2 - 12), label, fill=(255, 255, 255), font=fl)
        for j, (cap, c) in enumerate(cells):
            x = side + j * (cw + gap)
            gold = cap.startswith("Gold")
            d.text((x + 4, y + 4), cap, fill=(255, 214, 90) if gold else (230, 230, 230), font=fs)
            g.alpha_composite(c.resize((cw, ch), Image.LANCZOS), (x, y + lab))
    g.convert("RGB").save(out, optimize=True)
    print("wrote", out, g.size)


def main():
    plain_c, black_c = A / "spurtztower", A / "blackspurtztower"
    pc, bc = classic(plain_c, FLASH["plain"]), classic(black_c, FLASH["black"])
    pm, bm = modern_shipped(plain_c, MODERN_TOP["plain"]), modern_shipped(black_c, MODERN_TOP["black"])
    gc = {k: classic(SAMPLES / f"classic-{k}", FLASH["black" if k == "C" else "plain"]) for k in "ABC"}
    gm = {k: modern_render(SAMPLES / f"modern-{k}-full4x.png", SHAPE[k]) for k in "ABC"}
    lv = "levels 1-5"
    # the overview: every direction between plain and Black, both looks, 3x game size
    sheet([("Classic", [("Spurtz", pc)] + [(f"Gold {k}", gc[k]) for k in "ABC"] + [("Black", bc)]),
           ("Modern", [("Spurtz", pm)] + [(f"Gold {k}", gm[k]) for k in "ABC"] + [("Black", bm)])],
          3, "Gold Spurtz Cannon: three directions, between plain and Black",
          SAMPLES / "overview.png", sub="3x game size; one look for all five levels (level 1 = level 5), as plain and Black")
    # one sheet per direction: plain | Gold | Black at level 1 and level 5, both looks, 4x; then Classic damaged/destroyed
    for k in "ABC":
        rows_ = FLASH["black" if k == "C" else "plain"]
        gold_dir = SAMPLES / f"classic-{k}"
        sheet([("Classic", [("Spurtz L1", pc), (f"Gold {k} L1", gc[k]), ("Black L1", bc),
                            ("Spurtz L5", pc), (f"Gold {k} L5", gc[k]), ("Black L5", bc)]),
               ("Modern", [("Spurtz L1", pm), (f"Gold {k} L1", gm[k]), ("Black L1", bm),
                           ("Spurtz L5", pm), (f"Gold {k} L5", gm[k]), ("Black L5", bm)]),
               ("Classic\nhit", [("Spurtz damaged", classic(plain_c, FLASH["plain"], "damaged")),
                                 (f"Gold {k} damaged", classic(gold_dir, rows_, "damaged")),
                                 ("Black damaged", classic(black_c, FLASH["black"], "damaged")),
                                 ("Spurtz destroyed", classic(plain_c, FLASH["plain"], "destroyed")),
                                 (f"Gold {k} destroyed", classic(gold_dir, rows_, "destroyed")),
                                 ("Black destroyed", classic(black_c, FLASH["black"], "destroyed"))])],
              3, f"Gold Spurtz Cannon, direction {NAMES[k]}", SAMPLES / f"sheet-{k}.png",
              sub=f"{NOTES[k]}. 3x game size; {lv} share one look (as plain and Black)")


main()
