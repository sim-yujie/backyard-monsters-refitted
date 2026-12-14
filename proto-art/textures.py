"""Notice Board prototype textures, made in code (Codex image calls were out of credit, 14 Dec 2026).
python3 textures.py <out dir>  -> cork / frame / planks / paper / felt, -modern and -classic, .webp, 512 px tiles."""
import random, sys
from PIL import Image, ImageFilter, ImageOps, ImageChops, ImageDraw, ImageEnhance

OUT = sys.argv[1]
S = 512

def tiled_resize(small, size):
    """Upscale a small noise image so the result tiles: pad by wrapping, resize, crop the middle."""
    w, h = small.size
    big = Image.new("L", (w * 3, h * 3))
    for i in range(3):
        for j in range(3):
            big.paste(small, (i * w, j * h))
    big = big.resize((size[0] * 3, size[1] * 3), Image.BICUBIC)
    return big.crop((size[0], size[1], size[0] * 2, size[1] * 2))

def noise(w, h, seed):
    random.seed(seed)
    im = Image.new("L", (w, h))
    im.putdata([random.randint(0, 255) for _ in range(w * h)])
    return im

def fbm(size, cells, seed, octaves=4):
    acc = None
    amp = 1.0
    total = 0
    for o in range(octaves):
        c = (max(1, cells[0] * 2 ** o), max(1, cells[1] * 2 ** o))
        layer = tiled_resize(noise(*c, seed + o), size)
        if acc is None:
            acc = layer
        else:
            acc = Image.blend(acc, layer, amp / (total + amp))
        total += amp
        amp *= 0.5
    return ImageOps.autocontrast(acc, cutoff=1)

def rings(gray, bands, sharp=0.6):
    lut = []
    for v in range(256):
        t = (v / 255.0 * bands) % 1.0
        # a soft sawtooth: dark late-wood line, light early wood
        x = t ** (1.0 + sharp * 3)
        lut.append(int(255 * (1 - x)))
    return gray.point(lut)

def colorize(gray, dark, mid, light):
    return ImageOps.colorize(gray, black=dark, mid=mid, white=light).convert("RGB")

def grain(img, amount, seed):
    random.seed(seed)
    n = Image.effect_noise((img.width, img.height), 40).convert("L")
    n = ImageOps.colorize(n, (0, 0, 0), (255, 255, 255)).convert("RGB")
    return Image.blend(img, ImageChops.overlay(img, n), amount)

def wood(seed, dark, mid, light, bands=7, size=(S, S), streak=(6, 128)):
    """Horizontal grain: streaks long in x, short in y, bent into growth rings."""
    base = fbm(size, (2, 3), seed, 3)
    streaks = fbm(size, streak, seed + 10, 3)
    mixed = Image.blend(base, streaks, 0.35)
    r = rings(mixed, bands)
    fine = tiled_resize(noise(4, 256, seed + 20), size)
    gray = Image.blend(r, fine, 0.25)
    return colorize(gray, dark, mid, light)

def planks(seed, dark, mid, light, gap, rows=4, nails=True, size=(S, S)):
    img = Image.new("RGB", size)
    ph = size[1] // rows
    for r in range(rows):
        p = wood(seed + r * 7, dark, mid, light, bands=5 + r % 3, size=(size[0], ph))
        tone = 0.9 + 0.2 * random.Random(seed + r).random()
        p = ImageEnhance.Brightness(p).enhance(tone)
        img.paste(p, (0, r * ph))
    d = ImageDraw.Draw(img)
    rnd = random.Random(seed)
    for r in range(rows):
        y = r * ph
        d.rectangle((0, y, size[0], y + 2), fill=gap)
        d.line((0, y + 3, size[0], y + 3), fill=tuple(min(255, c + 40) for c in light), width=1)
        # one butt joint per plank, staggered
        x = int((rnd.random() * 0.6 + 0.2) * size[0])
        d.rectangle((x, y, x + 2, y + ph), fill=gap)
        if nails:
            for nx in (x - 14, x + 16):
                for ny in (y + ph * 0.28, y + ph * 0.72):
                    d.ellipse((nx - 4, ny - 4, nx + 4, ny + 4), fill=(58, 52, 48))
                    d.ellipse((nx - 3, ny - 3, nx + 1, ny + 1), fill=(150, 140, 128))
    return img

def cork(seed, base, tones, blur=0.7):
    rnd = random.Random(seed)
    img = Image.new("RGB", (S, S), base)
    low = fbm((S, S), (4, 4), seed, 3)
    img = Image.composite(img, ImageEnhance.Brightness(img).enhance(0.8), low)
    d = ImageDraw.Draw(img)
    for _ in range(26000):
        x, y = rnd.random() * S, rnd.random() * S
        rx, ry = rnd.uniform(0.8, 3.2), rnd.uniform(0.8, 2.6)
        c = rnd.choice(tones)
        for ox in (-S, 0, S):
            for oy in (-S, 0, S):
                if -4 < x + ox < S + 4 and -4 < y + oy < S + 4:
                    d.ellipse((x + ox - rx, y + oy - ry, x + ox + rx, y + oy + ry), fill=c)
    # little dark pits
    for _ in range(1600):
        x, y = rnd.random() * S, rnd.random() * S
        d.ellipse((x - 1, y - 1, x + 1.2, y + 1.2), fill=tuple(int(c * 0.45) for c in base))
    return img.filter(ImageFilter.GaussianBlur(blur))

def paper(seed, base, stain):
    img = Image.new("RGB", (S, S), base)
    low = fbm((S, S), (3, 3), seed, 4)
    st = Image.new("RGB", (S, S), stain)
    img = Image.composite(st, img, low.point(lambda v: max(0, v - 150) * 2))
    return grain(img, 0.18, seed)

def felt(seed, base):
    img = Image.new("RGB", (S, S), base)
    low = fbm((S, S), (5, 5), seed, 3)
    img = Image.composite(ImageEnhance.Brightness(img).enhance(1.15), img, low)
    return grain(img, 0.35, seed).filter(ImageFilter.GaussianBlur(0.4))

def save(img, name):
    img.save(f"{OUT}/{name}.webp", quality=86, method=6)
    print("wrote", name)

# MODERN: clean honey wood, warm cork, crisp
save(cork(1, (190, 132, 76), [(206, 148, 88), (170, 112, 60), (222, 170, 108), (150, 98, 52), (196, 140, 80)]), "cork-modern")
save(wood(2, (52, 28, 14), (104, 60, 30), (150, 92, 48), bands=6), "frame-modern")
save(planks(3, (110, 66, 32), (176, 118, 62), (214, 160, 96), (44, 24, 10)), "planks-modern")
save(paper(4, (246, 234, 206), (222, 196, 150)), "paper-modern")
save(felt(5, (28, 58, 46)), "felt-modern")
# CLASSIC: dustier, darker, more grain (Flash refreshed)
c = cork(11, (150, 106, 66), [(160, 116, 72), (128, 88, 52), (176, 132, 86), (112, 76, 44), (146, 104, 64)], blur=0.9)
save(grain(c, 0.25, 11), "cork-classic")
save(grain(wood(12, (34, 20, 12), (78, 48, 28), (116, 76, 44), bands=6), 0.3, 12), "frame-classic")
save(grain(planks(13, (78, 50, 28), (128, 90, 54), (160, 120, 78), (28, 16, 8)), 0.3, 13), "planks-classic")
save(paper(14, (226, 212, 178), (190, 162, 112)), "paper-classic")
save(felt(15, (34, 44, 34)), "felt-classic")
