"""peek.py OUT.png IMG [IMG ...] : the pictures side by side on the yard's grass colour (for looking only)."""
import sys
from PIL import Image
ims = [Image.open(p).convert("RGBA") for p in sys.argv[2:]]
H = max(i.height for i in ims)
s = Image.new("RGBA", (sum(i.width for i in ims) + 10 * len(ims), H), (112, 148, 70, 255))
x = 0
for i in ims:
    s.alpha_composite(i, (x, H - i.height))
    x += i.width + 10
s.convert("RGB").save(sys.argv[1])
