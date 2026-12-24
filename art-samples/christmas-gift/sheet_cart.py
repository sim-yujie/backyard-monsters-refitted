"""The final present's sheet from two in-game shots (shoot.mjs ... cart): python sheet_cart.py <shots dir> <out.jpg>"""
import sys
from PIL import Image, ImageDraw, ImageFont
font = lambda n: ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", n)
BOX = (350, 500, 2700, 1130)
W, H, L = BOX[2] - BOX[0], BOX[3] - BOX[1], 56
out = Image.new("RGB", (W, 2 * (L + H)), (236, 232, 222))
d = ImageDraw.Draw(out)
for i, look in enumerate(("modern", "classic")):
    y = i * (L + H)
    out.paste(Image.open(f"{sys.argv[1]}/cart-{look}.png").convert("RGB").crop(BOX), (0, y + L))
    for x, t in ((315, look.upper() + ": Town Hall 10"), (865, "Trojan Horse"), (1490, "Present, closed"), (2045, "After unwrapping")):
        d.text((x, y + 12), t, (30, 26, 20), font(28), anchor="ma")
out.save(sys.argv[2], quality=90)
