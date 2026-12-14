"""Contact sheet per look: python3 sheet.py <look> -> proto-shots/look-<x>-sheet.png, plus 1x copies of the 2x shots."""
import sys, os
from PIL import Image, ImageDraw, ImageFont

WT = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/notice-board"
RAW = f"{WT}/proto-shots/raw"
OUT = f"{WT}/proto-shots"
NAMES = {"a": "A  Cork board", "b": "B  Yard board on posts", "c": "C  Framed board, one poster at a time"}
FONT = f"{WT}/web/public/fonts/titan-one"


def font(size):
    return ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", size)


def load(name, w=None, h=None):
    im = Image.open(f"{RAW}/{name}.png").convert("RGB")
    if w:
        im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    elif h:
        im = im.resize((round(im.width * h / im.height), h), Image.LANCZOS)
    return im


def sheet(look):
    rows = [
        [(f"{look}-desk-today", "Today 1366x768 Modern", 660), (f"{look}-desk-events", "Events 1366x768 Modern", 660), (f"{look}-desk-news", "News 1366x768 Modern", 660)],
        [(f"{look}-desk-today-new", "Today, new player 1366x768", 660), (f"{look}-deskc-today", "Today 1366x768 Classic", 660), (f"{look}-deskc-events", "Events 1366x768 Classic", 660)],
        [(f"{look}-phone-today", "Today, phone", 230), (f"{look}-phone-today-swipe", "Mid-swipe", 230), (f"{look}-phonec-today", "Classic", 230),
         (f"{look}-phone-events", "Events", 230), (f"{look}-phone-today-new-starter", "New: checklist", 230), (f"{look}-desk-crop-bruk", "Poster 2x crop", None)],
        [(f"{look}-side-events", "Events 844x390 (phone on its side)", 660), (f"{look}-side-today", "Today 844x390", 660), (f"{look}-desk-crop-claim", "Poster 2x crop", None)],
    ]
    pad, label = 16, 34
    f = font(22)
    built = []
    for row in rows:
        ims = []
        for name, text, w in row:
            if not os.path.exists(f"{RAW}/{name}.png"):
                continue
            ims.append((load(name, w=w) if w else None, name, text))
        hmax = max((i.height for i, _, _ in ims if i), default=300)
        ims = [(i if i else load(n, h=hmax), n, t) for i, n, t in ims]
        built.append(ims)
    width = max(sum(i.width for i, _, _ in r) + pad * (len(r) + 1) for r in built)
    height = 70 + sum(max(i.height for i, _, _ in r) + label + pad for r in built) + pad
    out = Image.new("RGB", (width, height), (32, 26, 20))
    d = ImageDraw.Draw(out)
    d.text((pad, 18), f"Notice Board prototype, look {NAMES[look]}", font=font(36), fill=(255, 226, 150))
    y = 70
    for r in built:
        x = pad
        for im, _, text in r:
            d.text((x, y + 4), text, font=f, fill=(240, 230, 210))
            out.paste(im, (x, y + label))
            x += im.width + pad
        y += max(i.height for i, _, _ in r) + label + pad
    out.save(f"{OUT}/look-{look}-sheet.png")
    print("sheet", look, out.size)


def full_copies(look):
    """1x full-screen copies of the 2x shots (crops stay 2x)."""
    os.makedirs(f"{OUT}/{look}", exist_ok=True)
    for f in sorted(os.listdir(RAW)):
        if not f.startswith(f"{look}-"):
            continue
        im = Image.open(f"{RAW}/{f}")
        if "-desk-" in f and "crop" not in f and im.width > 1366:
            im = im.resize((1366, 768), Image.LANCZOS)
        if "-phone-" in f and im.width > 390:
            im = im.resize((390, 844), Image.LANCZOS)
        im.save(f"{OUT}/{look}/{f}")


for look in sys.argv[1:]:
    full_copies(look)
    sheet(look)
