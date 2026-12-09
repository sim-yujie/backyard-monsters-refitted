"""crop_inspect.py : Art-check rule 8 — crop key joint, rune, crystal & base regions
across tiers 1/2/3 at 100% full 4x resolution to verify zero clipping, zero floating parts,
and strict tier alignment.

Usage:
  python3 crop_inspect.py
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
RENDERS = HERE.parent / "renders"
REVIEW = HERE.parent / "review"

# Full 4x render is 600x720 with ground at (300, 585).
CROPS = {
    "spire":  [
        ("front_bone_plinth", (175, 455, 425, 655)),
        ("collars_crest_rune", (165, 210, 435, 510)),
    ],
    "beacon": [
        ("legs_greaves_shields", (150, 410, 450, 650)),
        ("rim_crown_crystals",   (150, 220, 450, 480)),
    ],
    "hush":   [
        ("chest_crystal_runes", (155, 360, 445, 620)),
        ("mask_horns_halo",     (120, 160, 480, 430)),
    ],
}


def get_font(sz=14):
    for p in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",):
        if Path(p).exists():
            return ImageFont.truetype(p, sz)
    return ImageFont.load_default()


def main():
    f = get_font(14)
    for item, regions in CROPS.items():
        rows = []
        for rname, box in regions:
            row_ims = []
            for t in (1, 2, 3):
                im = Image.open(RENDERS / item / f"{item}-t{t}.png").convert("RGBA")
                bg = Image.new("RGBA", im.size, (46, 54, 64, 255))
                bg.alpha_composite(im)
                c = bg.crop(box)
                # Draw subtle registration crosshair at ground x=300 to verify tier alignment!
                d = ImageDraw.Draw(c)
                cx = 300 - box[0]
                d.line([(cx, 0), (cx, c.height)], fill=(255, 80, 80, 120), width=1)
                row_ims.append((f"{item} T{t} — {rname}", c))
            rows.append(row_ims)

        pad = 16
        bar = 28
        cw = max(im.width for row in rows for _, im in row)
        ch = max(im.height for row in rows for _, im in row)
        W = 3 * (cw + pad) + pad
        H = len(rows) * (ch + bar + pad) + pad
        out = Image.new("RGB", (W, H), (30, 36, 44))
        d = ImageDraw.Draw(out)
        for ri, row in enumerate(rows):
            y0 = pad + ri * (ch + bar + pad)
            for ci, (lbl, im) in enumerate(row):
                x0 = pad + ci * (cw + pad)
                d.text((x0 + 4, y0 + 2), lbl, fill=(240, 245, 250), font=f)
                out.paste(im.convert("RGB"), (x0, y0 + bar))
        p_out = REVIEW / f"{item}-crops.png"
        out.save(p_out, optimize=True)
        print("WROTE", p_out, out.size)


if __name__ == "__main__":
    main()
