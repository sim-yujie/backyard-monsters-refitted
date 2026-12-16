"""How far a Classic repaint moved from its Modern original: best scale + shift (grey, 1/8 size).
python3 align.py modern.png classic.png"""
import sys
from PIL import Image, ImageChops, ImageStat
a = Image.open(sys.argv[1]).convert('L'); b = Image.open(sys.argv[2]).convert('L')
W, H = 136, 181
A = a.resize((W, H)); best = None
for s in [0.94 + 0.01 * i for i in range(13)]:
    bw, bh = round(W * s), round(H * s); B = b.resize((bw, bh))
    for dx in range(-8, 9):
        for dy in range(-8, 9):
            c = Image.new('L', (W, H), 0); c.paste(B, ((W - bw) // 2 + dx, (H - bh) // 2 + dy))
            d = ImageStat.Stat(ImageChops.difference(A.crop((12, 12, W - 12, H - 12)), c.crop((12, 12, W - 12, H - 12)))).mean[0]
            if best is None or d < best[0]: best = (d, s, dx, dy)
d, s, dx, dy = best
print(f"{sys.argv[2][-40:]}: classic drawn at {s:.2f}x of modern, shifted {dx / W * 100:+.1f}% x {dy / H * 100:+.1f}% y (diff {d:.1f})")
