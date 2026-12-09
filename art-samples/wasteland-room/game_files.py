# Writes the map room's game files to server/public/assets/wasteland/room/ from the paintings and cuts here.
# python3 game_files.py [a b c badges]
import os, sys
from PIL import Image
OUT = "../../server/public/assets/wasteland/room"
os.makedirs(OUT, exist_ok=True)
def save(im, name, q=86):
    im.save(f"{OUT}/{name}", "WEBP", quality=q, method=6); print(name, im.size, os.path.getsize(f"{OUT}/{name}") // 1024, "KB")
def fit(im, h):
    return im if im.height <= h else im.resize((round(im.width * h / im.height), h), Image.LANCZOS)
for what in sys.argv[1:] or ["a", "b", "c", "badges"]:
    if what == "badges":
        for n in ["open", "locked", "waiting", "call", "cleared", "throne"]:
            save(Image.open(f"cut-badges/{n}.full.png").convert("RGBA").resize((96, 96), Image.LANCZOS), f"badge-{n}.webp", 90)
        continue
    if os.path.exists(f"jobs/{what}-bg/{what}-bg.png"):
        bg = Image.open(f"jobs/{what}-bg/{what}-bg.png").convert("RGBA")
        if os.path.exists(f"jobs/{what}-tile/{what}-tile.png"):
            # Feather the painting's edge into the tile round it.
            F = 56
            mask = Image.new("L", bg.size, 255)
            px = mask.load()
            for y in range(bg.height):
                for x in range(bg.width):
                    d = min(x, y, bg.width - 1 - x, bg.height - 1 - y)
                    if d < F:
                        px[x, y] = int(255 * (d / F) ** 1.5)
            bg.putalpha(mask)
            t = Image.open(f"jobs/{what}-tile/{what}-tile.png").convert("RGB").resize((1024, 1024), Image.LANCZOS)
            if what == "c":
                # Critique r3: the mirrored land round C read as a kaleidoscope; a snow mist quiets it.
                from PIL import ImageFilter
                t = Image.blend(t.filter(ImageFilter.GaussianBlur(1.5)), Image.new("RGB", t.size, (196, 214, 232)), 0.25)
            m = Image.new("RGB", (2048, 2048))
            m.paste(t, (0, 0)); m.paste(t.transpose(Image.FLIP_LEFT_RIGHT), (1024, 0))
            m.paste(t.transpose(Image.FLIP_TOP_BOTTOM), (0, 1024)); m.paste(t.transpose(Image.ROTATE_180), (1024, 1024))
            save(m.resize((1536, 1536), Image.LANCZOS), f"{what}-tile.webp", 76)
        save(bg, f"{what}-bg.webp", 84)
    if os.path.isdir(f"cut-{what}"):
        for n in ["drift", "hollow", "gate", "keep", "throne", "flag"]:
            save(fit(Image.open(f"cut-{what}/{n}.full.png").convert("RGBA"), 360 if n == "throne" else 260), f"{what}-{n}.webp", 88)
