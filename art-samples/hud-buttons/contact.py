# Contact sheet of real game pictures on a grey ground: python3 contact.py out.png maxside file...
import sys
from PIL import Image, ImageDraw
out, side, files = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
ims = []
for f in files:
    im = Image.open(f).convert("RGBA")
    s = side / max(im.size)
    ims.append((f.split("/")[-1], im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)))
cols = min(4, len(ims)); rows = (len(ims) + cols - 1) // cols
cell = side + 24
sheet = Image.new("RGBA", (cols * cell, rows * (cell + 14)), (70, 70, 70, 255))
d = ImageDraw.Draw(sheet)
for i, (n, im) in enumerate(ims):
    x, y = (i % cols) * cell, (i // cols) * (cell + 14)
    sheet.alpha_composite(im, (x + (cell - im.width) // 2, y + (cell - im.height) // 2))
    d.text((x + 4, y + cell), n[:30], fill=(230, 230, 230, 255))
sheet.convert("RGB").save(out)
print(sheet.size)
