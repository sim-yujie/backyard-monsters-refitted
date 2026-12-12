"""grid.py OUT.png W H KIND NAME... : the KIND (plain/styled) renders of several landmarks in one grid on grass (looking only)."""
import sys
from PIL import Image
out, W, H, kind, names = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4], sys.argv[5:]
cols = min(5, len(names))
rows = (len(names) + cols - 1) // cols
s = Image.new("RGB", (W * cols, H * rows), (112, 148, 70))
for i, n in enumerate(names):
    im = Image.open(f"render/{n}/{kind}.png").convert("RGBA")
    im.thumbnail((W, H))
    t = Image.new("RGBA", (W, H), (112, 148, 70, 255))
    t.alpha_composite(im, ((W - im.width) // 2, H - im.height))
    s.paste(t.convert("RGB"), ((i % cols) * W, (i // cols) * H))
s.save(out)
