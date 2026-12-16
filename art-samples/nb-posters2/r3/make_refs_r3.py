"""Round-3 reference sheets from the game's real art (run from r3/):
refs/krallen-l5-ref.png (Krallen's LEVEL 5 in-game 3D model, owner 16 Dec: "why level 3 and not level 5?"),
refs/classic-look-ref.png (the two shipped posters in both looks: what the Classic look does to a Modern poster)."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "r2"))
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
os.chdir(os.path.dirname(os.path.abspath(__file__)))
import importlib.util
R = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/nb-posters2"
M = f"{R}/server/public/assets/monsters"
from PIL import ImageDraw, ImageFont
BG = (226, 224, 218, 255)
F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 30)
FS = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 24)

def fit(img, h):
    return img.resize((max(1, round(img.width * h / img.height)), h), Image.LANCZOS)

def layout(rows, title, out, width=2048, bg=BG, ink=(30, 30, 30)):
    H = 70 + sum(h + 60 for h, _ in rows)
    sheet = Image.new("RGBA", (width, H), bg); d = ImageDraw.Draw(sheet)
    d.text((20, 18), title, font=F, fill=ink)
    y = 70
    for h, items in rows:
        tiles = [(fit(i, h), lab) for i, lab in items]
        total = sum(t.width for t, _ in tiles)
        if total + 20 * (len(tiles) + 1) > width:
            s = (width - 20 * (len(tiles) + 1)) / total; tiles = [(fit(i, int(h * s)), lab) for i, lab in items]
            total = sum(t.width for t, _ in tiles)
        gap = max(10, (width - total) // (len(tiles) + 1)); x = gap
        for t, lab in tiles:
            sheet.alpha_composite(t.convert("RGBA"), (x, y)); d.text((x, y + h + 8), lab, font=FS, fill=ink); x += t.width + gap
        y += h + 60
    sheet.convert("RGB").save(out); print(out, sheet.size)

ks = Image.open(f"{M}/krallen_5-3d@4x.png").convert("RGBA")
cw, ch = ks.width // 16, ks.height // 16
def kv(r, d):
    f = ks.crop((d * cw, r * ch, d * cw + cw, r * ch + ch)); return f.crop(f.getbbox())
front = kv(0, 2)
face = front.crop((int(front.width * 0.12), int(front.height * 0.42), int(front.width * 0.88), front.height))
q = kv(0, 4)
qface = q.crop((0, int(q.height * 0.3), int(q.width * 0.5), int(q.height * 0.98)))
layout([
    (560, [(q, "3D model, 3/4 front"), (kv(0, 6), "3D model, side"), (front, "3D model, front")]),
    (400, [(kv(0, 1), "3D, left"), (kv(0, 10), "3D, back"), (kv(0, 13), "3D, 3/4 back"), (kv(12, 3), "3D, attack")]),
    (460, [(face, "FACE close-up (front): 2 long curved maroon TUSKS"), (qface, "FACE close-up (3/4)")]),
], "KRALLEN LEVEL 5 - the game's in-game 3D model (copy exactly: maroon spikes all over, 2 tusks, no fur, no mane)", "refs/krallen-l5-ref.png")

NB = f"{R}/web/public/noticeboard"
P = lambda n, l: Image.open(f"{NB}/poster-{n}-{l}.webp").convert("RGBA")
z = lambda n, l, b: P(n, l).crop(b)
layout([
    (640, [(P("brukkarg", "modern"), "MODERN"), (P("brukkarg", "classic"), "CLASSIC (same poster)"),
           (P("frostmaw", "modern"), "MODERN"), (P("frostmaw", "classic"), "CLASSIC (same poster)")]),
    (480, [(z("brukkarg", "modern", (150, 250, 550, 650)), "MODERN, close-up"), (z("brukkarg", "classic", (150, 250, 550, 650)), "CLASSIC, close-up"),
           (z("frostmaw", "modern", (300, 150, 700, 550)), "MODERN, close-up"), (z("frostmaw", "classic", (300, 150, 700, 550)), "CLASSIC, close-up")]),
], "Our two shipped posters in BOTH looks: Modern, then the same poster in the CLASSIC look", "refs/classic-look-ref.png",
   bg=(32, 30, 28, 255), ink=(240, 230, 200))

# The Classic (Flash, 2009) yard buildings, for the buildings in a Classic poster's background.
B = f"{R}/server/public/assets/buildings"
def top(d, f):
    im = Image.open(f"{B}/{d}/{f}").convert("RGBA"); return im.crop(im.getbbox())
GRASS = (110, 128, 70, 255)
def ongrass(im):
    g = Image.new("RGBA", (im.width + 20, im.height + 20), GRASS); g.alpha_composite(im, (10, 10)); return g
fl = [("townhall", "top.3.png", "Town Hall"), ("hatchery", "top.3.png", "Hatchery"), ("academy", "top.2.png", "Academy"),
      ("maproom", "top.1.png", "Map Room"), ("cannontower", "top.3.png", "Cannon Tower"), ("storagesilo", "top.3.png", "Storage Silo"),
      ("flinger", "top.3.png", "Flinger"), ("radiotower", "top.1.png", "Radio Tower")]
tiles = [(ongrass(fit(top(d, f), top(d, f).height * 3)), lab) for d, f, lab in fl]
layout([(360, tiles[:4]), (360, tiles[4:])],
       "CLASSIC look: the REAL yard buildings of the 2009 Flash game (3x): gritty pre-rendered 3D, dusty, muted, dark shade", "refs/flash-yard-ref.png")
