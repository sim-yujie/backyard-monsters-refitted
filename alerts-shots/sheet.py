# Builds one comparison sheet per size: today | A | B (closed, opened) | C, top of list over scrolled list.
import sys
from PIL import Image, ImageDraw, ImageFont
raw = "raw"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
def font(n):
    try: return ImageFont.truetype(FONT, n)
    except Exception: return ImageFont.load_default()
for size, kind in (("1280x720", "card"), ("390x844", "full")):
    cols = [("Today", "today", "today"), ("A  Picture strip", "a", "a"), ("B  Collapsed", "b", "bopen"), ("C  Digest", "c", "c")]
    tiles = []
    for label, top, scrolled in cols:
        t = Image.open(f"{raw}/{top}-{size}-{kind}.png")
        sname = f"{raw}/{scrolled}-{size}-{kind}-scrolled.png"
        s = Image.open(sname)
        tiles.append((label, t, s, "B: one row opened" if top == "b" else ""))
    if size == "1280x720":
        # B: also the opened 26-repair row on top
        pass
    scale = 0.75 if kind == "full" else 1.0
    def sc(im): return im.resize((int(im.width * scale), int(im.height * scale))) if scale != 1 else im
    tiles = [(l, sc(t), sc(s), n) for l, t, s, n in tiles]
    extra = None
    if size:
        b_open = sc(Image.open(f"{raw}/bopen-{size}-{kind}.png"))
    colw = max(max(t.width, s.width) for _, t, s, _ in tiles)
    pad, head = 30, 90
    cols_n = 5
    H = head + max(t.height + s.height for _, t, s, _ in tiles) + pad * 3 + 50
    W = pad + cols_n * (colw + pad)
    sheet = Image.new("RGB", (W, H), (40, 32, 24))
    d = ImageDraw.Draw(sheet)
    d.text((pad, 20), f"Notice Board > Today > Alerts  |  {size}  |  yardtester, Modern  |  top: list top, bottom: list scrolled to the 15 h repairs", fill=(255, 240, 200), font=font(30))
    order = [tiles[0], tiles[1], ("B  closed / opened", sc(Image.open(f"{raw}/b-{size}-{kind}.png")), b_open, ""), ("B  scrolled", tiles[2][2], None, ""), tiles[3]]
    for i, (label, t, s, _) in enumerate(order):
        x = pad + i * (colw + pad)
        d.text((x, head - 10), label, fill=(255, 220, 120), font=font(34))
        y = head + 40
        sheet.paste(t, (x, y))
        if s is not None:
            sheet.paste(s, (x, y + t.height + pad))
    sheet.save(f"sheet-{size}.png")
    print("sheet", size, sheet.size)
