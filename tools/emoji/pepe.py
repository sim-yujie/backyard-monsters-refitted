"""The Pepe emojis (beta 13), from the owner's downloads: python3 tools/emoji/pepe.py <folder with the files> <repo>.
Each becomes web/public/emoji/pepe/<code>.webp, 128 px at most; a moving one keeps
moving and gets <code>-still.webp for players who asked for less motion."""
import sys, os
from PIL import Image, ImageDraw, ImageSequence
SRC, REPO = sys.argv[1:3]
OUT = os.path.join(REPO, "web/public/emoji/pepe"); os.makedirs(OUT, exist_ok=True)
FILES = {
 "pepelove": "pepelove.png", "pepehearts": "pepe-heartsq.png", "pepelaugh": "pepe_laugh.gif", "pepeez": "ez_pepe.png",
 "pepesad": "sadpepe.png", "pepehands": "pepehands.jpg", "peperain": "peperain.gif", "pepeheartbreak": "pepe_heart_breakq.png",
 "pepeangry": "angry_pepe.png", "pepewhy": "pepewhy.png", "pepewtf": "pepe-wtf.png", "pepeew": "8884_pepe_ewq.png",
 "pepeblush": "pepe_blushing.gif", "pepecute": "cutepepe.png", "pepebored": "pepe_bored.png", "pepeevil": "evilpepeq.png",
 "pepeplusone": "pepe_1.png", "pepetrue": "pepe_true.png", "pepeclap": "pepeclap.gif", "pepedance": "pepedance.gif",
 "pepeparty": "pepe_dance.gif", "pepebunny": "bunnypepedq.gif", "pepepopcorn": "pepe_popcorn.gif", "pepesip": "pepe_sip.png",
 "pepewatch": "pepe.jpg", "peperich": "pepe-rich.gif", "pepetank": "pepe2ware.gif", "pepepat": "pepe-pat.gif",
 "pepesmash": "idiotpepesmash.gif", "pepebye": "pepe-bye.gif",
}
WHITE = {"pepehands", "pepedance", "pepesmash"}  # drawn on a white card: cut away from the edges in

def cut(im):
    rgb = im.convert("RGB"); mark = (255, 0, 254)
    w, h = im.size
    for x, y in [(x, y) for x in range(w) for y in (0, h - 1)] + [(x, y) for y in range(h) for x in (0, w - 1)]:
        if min(rgb.getpixel((x, y))) > 225 and rgb.getpixel((x, y)) != mark: ImageDraw.floodfill(rgb, (x, y), mark, thresh=60)
    out = im.convert("RGBA"); src, dst = rgb.load(), out.load()
    for y in range(h):
        for x in range(w):
            if src[x, y] == mark: dst[x, y] = (0, 0, 0, 0)
    return out

total = 0
for code, name in FILES.items():
    im = Image.open(os.path.join(SRC, name)); frames, times = [], []
    for f in ImageSequence.Iterator(im):
        times.append(max(20, f.info.get("duration", 100) or 100)); r = f.convert("RGBA")
        frames.append(cut(r) if code in WHITE else r)
    to = os.path.join(OUT, code + ".webp")
    if len(frames) == 1: frames[0].save(to, "WEBP", quality=85, method=6)
    else:
        frames[0].save(to, "WEBP", save_all=True, append_images=frames[1:], duration=times, loop=0, quality=70, method=6, minimize_size=False)
        frames[len(frames) // 2].save(os.path.join(OUT, code + "-still.webp"), "WEBP", quality=85, method=6)
    n = os.path.getsize(to); total += n
    back = Image.open(to); print(code, im.size, len(frames), "->", getattr(back, "n_frames", 1), n)
print("total", total)
