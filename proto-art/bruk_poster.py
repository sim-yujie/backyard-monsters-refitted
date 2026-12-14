"""Brukkarg War poster put together from the game's own painted art (banner horde + Brukkarg portrait),
because the Codex image calls were out of credit (14 Dec 2026). Lettering is added by the game (CSS).
python3 bruk_poster.py <web/public> <out dir>"""
import sys, math
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance, ImageChops

PUB, OUT = sys.argv[1], sys.argv[2]
W, H = 720, 960

def sky(top, mid, glow):
    img = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(img)
    for y in range(H):
        t = y / H
        c = tuple(int(top[i] * (1 - t) + mid[i] * t) for i in range(3))
        d.line((0, y, W, y), fill=c)
    g = Image.new("L", (W, H), 0)
    gd = ImageDraw.Draw(g)
    gd.ellipse((W * 0.05, H * 0.2, W * 0.95, H * 0.85), fill=200)
    g = g.filter(ImageFilter.GaussianBlur(110))
    img = Image.composite(Image.new("RGB", (W, H), glow), img, g)
    return img

def make(look):
    classic = look == "classic"
    banner = Image.open(f"{PUB}/events/brukwar-banner.jpg").convert("RGB")
    if classic:
        base = sky((40, 8, 6), (22, 12, 8), (150, 40, 18))
    else:
        base = sky((70, 16, 20), (28, 18, 22), (236, 96, 36))
    # far swamp: the banner's right side (no lettering there), blurred and dimmed, as a backdrop
    far = banner.crop((560, 0, 1200, 300)).resize((W, 338), Image.BICUBIC).filter(ImageFilter.GaussianBlur(5))
    far = ImageEnhance.Brightness(far).enhance(0.55)
    mask = Image.linear_gradient("L").resize((W, 338))
    base.paste(far, (0, H - 338 - 120), mask)
    # Brukkarg
    boss = Image.open(f"{PUB}/tribes/brukkarg-{look}.webp").convert("RGBA")
    bw = 640
    boss = boss.resize((bw, int(boss.height * bw / boss.width)), Image.LANCZOS)
    shadow = Image.new("RGBA", boss.size, (0, 0, 0, 0))
    shadow.putalpha(boss.getchannel("A").point(lambda a: a * 0.6).filter(ImageFilter.GaussianBlur(14)))
    bx, by = (W - bw) // 2 + 10, int(H * 0.21)
    rim = Image.new("RGBA", boss.size, (255, 140, 60, 0))
    rim.putalpha(boss.getchannel("A").filter(ImageFilter.GaussianBlur(10)).point(lambda a: int(a * 0.55)))
    base.paste(rim, (bx, by - 6), rim)
    base.paste(shadow, (bx + 10, by + 16), shadow)
    base.paste(boss, (bx, by), boss)
    # the horde in front: the banner's march (x 262-860), no lettering in that strip
    horde = banner.crop((262, 140, 860, 300)).resize((W, 193), Image.LANCZOS)
    hm = Image.new("L", horde.size, 255)
    hd = ImageDraw.Draw(hm)
    for y in range(40):
        hd.line((0, y, W, y), fill=int(255 * y / 40))
    base.paste(horde, (0, H - 193), hm)
    # bottom fade for the date line, top fade for the title
    fade = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fade)
    for y in range(90):
        fd.line((0, H - 90 + y, W, H - 90 + y), fill=(10, 4, 2, int(170 * y / 90)))
    for y in range(160):
        fd.line((0, y, W, y), fill=(10, 4, 2, int(120 * (1 - y / 160))))
    base = Image.alpha_composite(base.convert("RGBA"), fade).convert("RGB")
    if classic:
        base = ImageEnhance.Color(base).enhance(0.75)
        noise = Image.effect_noise((W, H), 30).convert("RGB")
        base = Image.blend(base, ImageChops.overlay(base, noise), 0.2)
    else:
        base = ImageEnhance.Contrast(base).enhance(1.05)
    base.save(f"{OUT}/poster-brukkarg-{look}.webp", quality=88, method=6)
    print("wrote", look)

make("modern")
make("classic")
