# One comparison sheet per size: columns today | A | B | C, rows the views.
# python3 sheet.py   (reads ../raw, writes ../sheet-pc.jpg, ../sheet-phone.jpg)
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
RAW = HERE.parent / "raw"
OUT = HERE.parent
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"

LOOKS = [("today", "TODAY (orange tin plate)"), ("a", "A  NAME CARD"), ("b", "B  TITLE RIBBON"), ("c", "C  BILLING + MEDAL")]
ROWS = [
    ("own", "yardtester: own profile"),
    ("picker", "yardtester: title picker"),
    ("settings", "yardtester: Settings > Account"),
    ("other", "agenttester views yardtester: common title"),
    ("rare:other", "agenttester views yardtester: rare title"),
    ("chat", "agenttester: chat strip (tap name)"),
]


def font(size):
    try:
        return ImageFont.truetype(FONT, size)
    except OSError:
        return ImageFont.load_default()


def build(size, col_w):
    gap, label_w, head_h = 24, 440, 90
    cells = {}
    row_h = {}
    for key, _ in ROWS:
        h = 0
        for look, _ in LOOKS:
            prefix, _, view = key.rpartition(":")
            path = RAW / f"{size}{'-' + prefix if prefix else ''}-{look}-{view}-crop.png"
            im = Image.open(path).convert("RGB") if path.exists() else Image.new("RGB", (40, 40), (26, 28, 32))
            if im.width > col_w:
                im = im.resize((col_w, round(im.height * col_w / im.width)), Image.LANCZOS)
            cells[(key, look)] = im
            h = max(h, im.height)
        row_h[key] = h
    width = label_w + len(LOOKS) * (col_w + gap) + gap
    height = head_h + sum(row_h.values()) + gap * (len(ROWS) + 1)
    sheet = Image.new("RGB", (width, height), (26, 28, 32))
    draw = ImageDraw.Draw(sheet)
    for i, (_, title) in enumerate(LOOKS):
        x = label_w + gap + i * (col_w + gap)
        draw.text((x, 28), title, font=font(40), fill=(255, 200, 90) if i else (200, 200, 200))
    y = head_h + gap
    for key, label in ROWS:
        words = label.split(": ")
        draw.text((20, y + 10), words[0], font=font(26), fill=(230, 230, 230))
        if len(words) > 1:
            draw.text((20, y + 46), words[1], font=font(22), fill=(170, 170, 170))
        for i, (look, _) in enumerate(LOOKS):
            x = label_w + gap + i * (col_w + gap)
            sheet.paste(cells[(key, look)], (x, y))
        y += row_h[key] + gap
    path = OUT / f"sheet-{size}.jpg"
    sheet.save(path, quality=88)
    print(path, sheet.size)


build("pc", 1000)
build("phone", 780)
