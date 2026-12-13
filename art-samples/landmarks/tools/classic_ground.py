"""classic_ground.py : seats the Classic landmarks on the ground (owner, desk landmarks-r2, 13 Dec 2026: "not sure why
they are floating in classic view").

Why they floated: the Classic shadows came from the game-art skill's make_game_files.py, which casts a shadow from
the picture's outline squashed to 28% of its height about the picture's BOTTOM ROW. That suits a tree or a statue
standing on one spot, but a landmark stands on a whole ground diamond: the squashed copy of the building and its slab
landed as a flat band below the slab's front corner, with lit grass between the slab and its shadow, so the slab
read as a tile hovering above its own shadow. The build buttons used the same cast.

The fix, as the Taj Mahal and the other Wonders do: the Classic look uses the shadow the 3D model really casts
(the Blender shadow pass, render/<name>/shadow-wide.png via gamefiles.py --shadow), the same file and offsets as
the Modern look. The Classic paint is a paint of that same model at the same camera (its slab corners sit within
~3 px of the render's), so the shadow starts at the walls and runs off the slab's right edges onto the grass.
Stonehenge's paint was centred on its own bounding box, 4.5 px right of the model's lawn: it is padded on the right
so it lines up and stays centred on the origin.

Writes, for the four in the shop (238-241): server/public/assets/buildings/decorations/landmarks/<slug>-shadow.jpg,
the Modern shadow beside it, and buildingbuttons/<type>.jpg; for the redo four (242-245, not in the shop):
game/classic/<slug>-shadow.jpg, game/classic/<type>.jpg and game/classic/offsets.json. Prints the art rows.

    python tools/classic_ground.py      (a Python with numpy and Pillow; run gamefiles.py --shadow first)
"""
import json
import shutil
from pathlib import Path

from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parent.parent
REPO = ROOT.parent.parent
PUB = REPO / "server" / "public" / "assets"
LIVE = PUB / "buildings" / "decorations" / "landmarks"
REDO = ROOT / "game" / "classic"
# name (render folder), slug (game files), type, in the shop
SET = [("colosseum", "colosseum", 238, True), ("stonehenge", "stonehenge", 239, True),
       ("stbasil", "st-basils", 240, True), ("angkor", "angkor-wat", 241, True),
       ("pisa", "pisa-tower", 242, False), ("parthenon", "parthenon", 243, False),
       ("himeji", "himeji-castle", 244, False), ("templeheaven", "temple-of-heaven", 245, False)]
PAD_RIGHT = {"stonehenge": (176, 8)}   # painted @2x width, 1x px of transparent margin added on the right (above)
BUTTON_SHADOW = 0.8               # the build buttons' shadow a little lighter than the yard's, as Flash's


def button(pic, tx, ty, shadow, sx, sy, path):
    """120x160 white JPEG as make_game_files.flash_button lays it out (fitted into 80x96, bottom at y 128), with the
    cast shadow at the picture's own scale and place."""
    scale = min(80 / pic.width, 96 / pic.height)
    big = pic.resize((max(1, round(pic.width * scale)), max(1, round(pic.height * scale))), Image.LANCZOS)
    out = Image.new("RGB", (120, 160), (255, 255, 255))
    bx, by = (120 - big.width) // 2 - 4, 128 - big.height
    k = scale * 2                                  # the picture is @2x: game px -> button px
    sh = shadow.resize((max(1, round(shadow.width * k)), max(1, round(shadow.height * k))), Image.LANCZOS)
    sh = sh.point(lambda v: round(255 - (255 - v) * BUTTON_SHADOW))
    layer = Image.new("RGB", out.size, (255, 255, 255))
    layer.paste(sh, (bx + round((sx - tx) * k), by + round((sy - ty) * k)))
    out = ImageChops.multiply(out, layer)
    out.paste(big, (bx, by), big)
    out.save(path, quality=92)


def main():
    rows, redo = [], {}
    for name, slug, typ, live in SET:
        offs = json.loads((ROOT / "game" / name / "offsets.json").read_text())
        mshadow = ROOT / "game" / name / f"{name}.modern-shadow.jpg"
        sx, sy = offs["shadow"]
        folder = LIVE if live else REDO
        pic_path = folder / f"{slug}@2x.png"
        pic = Image.open(pic_path).convert("RGBA")
        was, pad = PAD_RIGHT.get(name, (0, 0))
        if pad and pic.width == was:                                    # once only: 176 -> 192 (@2x)
            wide = Image.new("RGBA", (pic.width + 2 * pad, pic.height), (0, 0, 0, 0))
            wide.paste(pic, (0, 0))
            wide.save(pic_path, optimize=True)
            pic = wide
        tx, ty = -(pic.width // 4), offs["top"][1]  # centred on the origin, the Modern picture's bottom line
        shutil.copyfile(mshadow, folder / f"{slug}-shadow.jpg")
        if live:
            shutil.copyfile(mshadow, LIVE / f"{slug}.modern-shadow.jpg")
            btn = PUB / "buildingbuttons" / f"{typ}.jpg"
        else:
            btn = REDO / f"{typ}.jpg"
        button(pic, tx, ty, Image.open(mshadow).convert("L"), sx, sy, btn)
        row = dict(type=typ, top=[f"{slug}@2x.png", tx, ty], shadow=[f"{slug}-shadow.jpg", sx, sy],
                   modern_top=[f"{slug if live else name}.modern@2x.webp", *offs["top"]],
                   modern_shadow=[f"{slug if live else name}.modern-shadow.jpg", sx, sy])
        rows.append(row)
        if not live:
            redo[typ] = row
        print(json.dumps(row))
    (REDO / "offsets.json").write_text(json.dumps(redo, indent=1))


if __name__ == "__main__":
    main()
