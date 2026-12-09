# Writes the map room's game files to server/public/assets/wasteland/room/<look>/ from the paintings and cuts here.
# python3 game_files.py [modern classic badges]
import os, sys
from PIL import Image
ROOT = "../../server/public/assets/wasteland/room"
# Each look: its wide and tall paintings, the sea tile round them, its cut camps.
LOOKS = {
    "modern": {"wide": "jobs/a-bg/a-bg.png", "tall": "jobs/tall/tall.png", "tile": "jobs/a-tile/a-tile.png", "cut": "cut-a"},
    "classic": {"wide": "jobs/k-bg/k-bg.png", "tall": "jobs/k-tall/k-tall.png", "tile": "jobs/k-tile/k-tile.png", "cut": "cut-k"},
}
def save(im, path, q=86):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path, "WEBP", quality=q, method=6); print(path, im.size, os.path.getsize(path) // 1024, "KB")
def fit(im, h):
    return im if im.height <= h else im.resize((round(im.width * h / im.height), h), Image.LANCZOS)
def feather(bg, F=56):
    """The painting's edge fades into the tile round it."""
    mask = Image.new("L", bg.size, 255)
    px = mask.load()
    for y in range(bg.height):
        for x in range(bg.width):
            d = min(x, y, bg.width - 1 - x, bg.height - 1 - y)
            if d < F:
                px[x, y] = int(255 * (d / F) ** 1.5)
    bg.putalpha(mask)
    return bg
for what in sys.argv[1:] or ["modern", "classic", "badges"]:
    if what == "badges":
        for n in ["open", "locked", "waiting", "call", "cleared", "throne"]:
            save(Image.open(f"cut-badges/{n}.full.png").convert("RGBA").resize((96, 96), Image.LANCZOS), f"{ROOT}/badge-{n}.webp", 90)
        continue
    look = LOOKS[what]
    out = f"{ROOT}/{what}"
    for frame in ["wide", "tall"]:
        if os.path.exists(look[frame]):
            save(feather(Image.open(look[frame]).convert("RGBA")), f"{out}/{frame}.webp", 84)
    if os.path.exists(look["tile"]):
        t = Image.open(look["tile"]).convert("RGB").resize((1024, 1024), Image.LANCZOS)
        m = Image.new("RGB", (2048, 2048))
        m.paste(t, (0, 0)); m.paste(t.transpose(Image.FLIP_LEFT_RIGHT), (1024, 0))
        m.paste(t.transpose(Image.FLIP_TOP_BOTTOM), (0, 1024)); m.paste(t.transpose(Image.ROTATE_180), (1024, 1024))
        save(m.resize((1536, 1536), Image.LANCZOS), f"{out}/tile.webp", 76)
    if os.path.isdir(look["cut"]):
        for n in ["drift", "hollow", "gate", "keep", "throne", "flag"]:
            save(fit(Image.open(f"{look['cut']}/{n}.full.png").convert("RGBA"), 360 if n == "throne" else 260), f"{out}/{n}.webp", 88)
