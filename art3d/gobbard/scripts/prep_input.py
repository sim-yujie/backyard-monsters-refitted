#!/usr/bin/env python3
"""Normalize the clean Gobbard L1 concept input to exact 1024x1024 RGB PNG on pure white (#FFFFFF)."""
import os
import sys
from PIL import Image

SRC = sys.argv[1] if len(sys.argv) > 1 else "/home/yujiesim/.gemini/antigravity-cli/brain/e680b52e-2693-42c9-b0c6-34618ea2954f/gobbard_l1_clean_gen_1797123286717.jpg"
HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
DST = os.path.join(BASE, "inputs", "gobbard-L1-clean.png")
os.makedirs(os.path.dirname(DST), exist_ok=True)

im = Image.open(SRC).convert("RGB")
if im.size != (1024, 1024):
    im = im.resize((1024, 1024), Image.LANCZOS)

px = im.load()
w, h = im.size
white_cnt = 0
for y in range(h):
    for x in range(w):
        r, g, b = px[x, y]
        if r >= 248 and g >= 248 and b >= 248:
            px[x, y] = (255, 255, 255)
            white_cnt += 1

im.save(DST, format="PNG")
print(f"WROTE {DST} size={im.size} white_frac={white_cnt / (w * h):.3f}")
