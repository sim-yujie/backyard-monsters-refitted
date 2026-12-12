"""Small tone fixes on cut pieces, no Codex (neon-out-r2.md section 1: gamma, saturation, highlight ceiling).

    python3 tools/tone.py <name>[,<name>...] [lum=38] [gain=0.92] [sat=0.88] [cap=86]

For each name, rewrites cut/<name>.png and cut/<name>.game@2x.png in place (re-run the cut to undo):
lum=N  a power curve so the mean brightness (artlib.stats) lands on N %; gain=G instead scales brightness by G
       through a power curve; sat=S scales saturation round each pixel's grey; cap=C soft-compresses
       highlights above C-10 % so the brightest pixel is about C %.
"""
import sys

sys.path.insert(0, "/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts")
import artlib  # noqa: E402
from PIL import Image, ImageEnhance  # noqa: E402
from pathlib import Path  # noqa: E402

HERE = Path(__file__).resolve().parent.parent


def power(im, k):
    lut = [round(255 * (i / 255) ** k) for i in range(256)]
    r, g, b, a = im.split()
    return Image.merge("RGBA", (r.point(lut), g.point(lut), b.point(lut), a))


def apply(path, ops):
    im = Image.open(path).convert("RGBA")
    small = artlib.scale(im, min(1.0, 200 / max(im.size)))  # measure on a small copy (fast)
    if "lum" in ops or "gain" in ops:
        target = ops["lum"] if "lum" in ops else artlib.stats(small)[0] * ops["gain"]
        lo, hi = 0.3, 3.0
        for _ in range(16):
            k = (lo + hi) / 2
            if artlib.stats(power(small, k))[0] > target:
                lo = k
            else:
                hi = k
        im = power(im, (lo + hi) / 2)
    if "sat" in ops:
        a = im.getchannel("A")
        im = ImageEnhance.Color(im.convert("RGB")).enhance(ops["sat"]).convert("RGBA")
        im.putalpha(a)
    if "cap" in ops:
        cap = ops["cap"] / 100 * 255
        knee = cap - 25
        lut = [round(i if i <= knee else knee + (i - knee) * (cap - knee) / (255 - knee)) for i in range(256)]
        r, g, b, a = im.split()
        im = Image.merge("RGBA", (r.point(lut), g.point(lut), b.point(lut), a))
    im.save(path)


def main():
    names = sys.argv[1].split(",")
    ops = {k: float(v) for k, v in (x.split("=") for x in sys.argv[2:])}
    for n in names:
        for p in (HERE / "cut" / f"{n}.png", HERE / "cut" / f"{n}.game@2x.png"):
            before = artlib.stats(artlib.scale(Image.open(p), 0.5)) if "game" in p.name else None
            apply(p, ops)
            if before:
                print(n, "before", before, "after", artlib.stats(artlib.scale(Image.open(p), 0.5)))


if __name__ == "__main__":
    main()
