"""The comparison sheet from two in-game shots (shoot.mjs ... sheet): python sheet.py <shots dir> <out.jpg>"""
import sys
from PIL import Image, ImageDraw, ImageFont
font = lambda n: ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", n)
BOX = (390, 330, 2690, 1230)
W, H, T, L = BOX[2] - BOX[0], BOX[3] - BOX[1], 84, 56
out = Image.new("RGB", (W, T + 2 * (L + H)), (236, 232, 222))
d = ImageDraw.Draw(out)
d.text((20, 18), "Christmas present: three designs in the real yard, at game scale (2x screen)", (30, 26, 20), font(40))
for i, look in enumerate(("modern", "classic")):
    y = T + i * (L + H)
    out.paste(Image.open(f"{sys.argv[1]}/sheet-{look}.png").convert("RGB").crop(BOX), (0, y + L))
    for x, t in ((270, look.upper() + ": Town Hall 10"), (740, "Trojan Horse"), (1210, "A Big box (picked)"), (1660, "B On wheels"), (2100, "C Wrapped ball")):
        d.text((x, y + 12), t, (30, 26, 20), font(28), anchor="ma")
    d.text((420, y + L + 560), "Top: closed\nBottom: after unwrapping", (255, 255, 255), font(32), stroke_width=3, stroke_fill=(20, 20, 20))
out.save(sys.argv[2], quality=90)
