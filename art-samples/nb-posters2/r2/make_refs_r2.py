"""Round-2 reference sheets from the game's real art (run from r2/): refs/krallen-3d-ref.png,
refs/korath-3d-ref.png, refs/korath-poster-ref.png, refs/worker-yard-ref.png."""
from PIL import Image, ImageDraw, ImageFont
Image.MAX_IMAGE_PIXELS = None
R = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/nb-posters2"
M = f"{R}/server/public/assets/monsters"
BG = (226, 224, 218, 255)
F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 30)
FS = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 24)

def cell(sheet, cols, rows, k, packed_cols=None):
    cw, ch = sheet.width // (packed_cols or cols), sheet.height // rows
    r, c = divmod(k, packed_cols or cols)
    f = sheet.crop((c * cw, r * ch, c * cw + cw, r * ch + ch))
    return f.crop(f.getbbox())

def fit(img, h):
    return img.resize((max(1, round(img.width * h / img.height)), h), Image.LANCZOS)

def layout(rows, title, out, width=2048):
    """rows: list of (height, [(img, label)])"""
    H = 70 + sum(h + 60 for h, _ in rows)
    sheet = Image.new("RGBA", (width, H), BG); d = ImageDraw.Draw(sheet)
    d.text((20, 18), title, font=F, fill=(30, 30, 30))
    y = 70
    for h, items in rows:
        tiles = [(fit(i, h), lab) for i, lab in items]
        total = sum(t.width for t, _ in tiles); gap = max(10, (width - total) // (len(tiles) + 1))
        if total + gap * (len(tiles) + 1) > width:
            s = (width - 20 * (len(tiles) + 1)) / total; tiles = [(fit(i, int(h * s)), lab) for i, lab in items]; gap = 20
        x = gap
        for t, lab in tiles:
            sheet.alpha_composite(t, (x, y)); d.text((x, y + h + 8), lab, font=FS, fill=(40, 40, 40)); x += t.width + gap
        y += h + 60
    sheet.convert("RGB").save(out); print(out, sheet.size)

# Krallen: the in-game 3D model, level 3 (the event's Krallen; knobbly bumps + second pair of arms)
ks = Image.open(f"{M}/krallen_3-3d@4x.png").convert("RGBA")
kv = lambda r, d: cell(ks, 16, 16, r * 16 + d)
front = kv(0, 2)
face = front.crop((int(front.width * 0.22), int(front.height * 0.45), int(front.width * 0.78), front.height))
side = kv(0, 6)
sface = side.crop((0, int(side.height * 0.15), int(side.width * 0.38), int(side.height * 0.75)))
layout([
    (560, [(kv(0, 4), "3D model, 3/4 front"), (side, "3D model, side"), (front, "3D model, front")]),
    (400, [(kv(0, 1), "3D, left"), (kv(0, 10), "3D, back"), (kv(0, 13), "3D, 3/4 back"), (kv(12, 3), "3D, attack")]),
    (420, [(face, "FACE close-up (front): smooth, no fur, no mane"), (sface, "FACE close-up (side)")]),
], "KRALLEN - the game's in-game 3D model (copy exactly: smooth sculpted body, no fur, no mane)", "refs/krallen-3d-ref.png")

# Korath: the new 3D model, level 6 (armoured; the one on the original poster)
k6 = Image.open(f"{M}/korath_6-3d@2x.png").convert("RGBA")
kc = lambda r, d: cell(k6, 16, 24, r * 16 + d, packed_cols=20)
kfront = kc(0, 2)
kface = kfront.crop((int(kfront.width * 0.2), int(kfront.height * 0.25), int(kfront.width * 0.8), int(kfront.height * 0.8)))
layout([
    (560, [(kc(0, 4), "3D model, 3/4 front"), (kfront, "3D model, front"), (kc(0, 6), "3D model, side")]),
    (420, [(kc(0, 0), "3D, 3/4 other side"), (kc(0, 10), "3D, back"), (kc(14, 3), "3D, attack (rearing)"), (kface, "FACE close-up")]),
], "KORATH - the game's NEW in-game 3D model (copy exactly)", "refs/korath-3d-ref.png")

# Korath poster: today's Monster Madness poster (the composition to copy) + the live breath (Take C stills)
old = Image.open(f"{R}/web/public/events/monster-madness-banner.jpg").convert("RGBA")
st = Image.open("refs/breath-c-stills.png").convert("RGBA"); w, h = st.size
b1 = st.crop((0, 0, w // 2 - 10, h // 2 - 10)); b2 = st.crop((w // 2 + 10, 0, w, h // 2 - 10))
layout([
    (560, [(old, "TODAY'S poster: Korath breathing fire (copy this composition and idea; ignore its lettering)")]),
    (420, [(b1, "The game's fire breath, early"), (b2, "The game's fire breath, full")]),
], "MONSTER MADNESS: the original poster + Korath's in-game fire breath", "refs/korath-poster-ref.png")

# Worker: the yard worker sprite (monsters/worker.png, 27x27 cells; row 1 = with hard hat), enlarged
ws = Image.open(f"{M}/worker.png").convert("RGBA")
def wcell(r, c):
    f = ws.crop((c * 27, r * 27, c * 27 + 27, r * 27 + 27))
    g = Image.new("RGBA", (27, 27), (0, 0, 0, 0)); g.alpha_composite(f)
    return g
hat = [(wcell(1, c), "") for c in (2, 3, 4, 0, 6, 8)]
nohat = [(wcell(0, c), "") for c in (2, 3, 6)]
def big(img, s=12):
    return img.resize((img.width * s, img.height * s), Image.LANCZOS)
GR = (132, 178, 96, 255)
def ongrass(img):
    g = Image.new("RGBA", img.size, GR); g.alpha_composite(img); return g
layout([
    (380, [(ongrass(big(i)), lab) for i, lab in hat[:3]]),
    (300, [(ongrass(big(i)), lab) for i, lab in hat[3:]] + [(ongrass(big(i)), "") for i, _ in nohat[:1]]),
], "THE WORKER as the game shows him in the yard (tiny sprite enlarged 12x; blurry only from enlarging)", "refs/worker-yard-ref.png")
