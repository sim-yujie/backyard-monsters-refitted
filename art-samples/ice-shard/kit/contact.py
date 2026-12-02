"""A contact sheet of a job's pieces on game-like olive ground: python -I kit/contact.py <job> <out.png>"""
import sys, os
from PIL import Image
d = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + f'/pieces/{sys.argv[1]}/'
ims = [Image.open(d + f) for f in sorted(os.listdir(d)) if f.endswith('.png')]
W = 1600; x = y = row = 0; place = []
for im in ims:
    im.thumbnail((300, 300))
    if x + im.width > W: x, y, row = 0, y + row + 10, 0
    place.append((im, x, y)); x += im.width + 10; row = max(row, im.height)
bg = Image.new('RGBA', (W, y + row), (92, 84, 40, 255))
for im, x, y in place: bg.alpha_composite(im.convert('RGBA'), (x, y))
bg.convert('RGB').save(sys.argv[2])
