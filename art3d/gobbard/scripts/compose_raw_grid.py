#!/usr/bin/env python3
"""Stitch 4-angle raw check renders into a single contact sheet per seed."""
import os
import sys
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
IN_DIR = os.path.join(BASE, "work", "raw_check")
names = sys.argv[1:]
angles = ["FL", "FR", "BL", "BR"]

rows = []
for name in names:
    imgs = [Image.open(os.path.join(IN_DIR, f"{name}_{a}.png")).convert("RGB") for a in angles]
    w, h = imgs[0].size
    row = Image.new("RGB", (w * 4, h + 32), (30, 30, 34))
    draw = ImageDraw.Draw(row)
    for i, (im, a) in enumerate(zip(imgs, angles)):
        row.paste(im, (i * w, 32))
        draw.text((i * w + 10, 8), f"{name} - {a}", fill=(240, 240, 240))
    rows.append(row)

if rows:
    W = rows[0].width
    H = sum(r.height for r in rows)
    out = Image.new("RGB", (W, H), (30, 30, 34))
    y = 0
    for r in rows:
        out.paste(r, (0, y))
        y += r.height
    dst = os.path.join(IN_DIR, "raw_comparison.png")
    out.save(dst)
    print("WROTE", dst)
