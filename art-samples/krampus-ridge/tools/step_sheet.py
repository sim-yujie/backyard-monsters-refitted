#!/usr/bin/env python3
"""The 8-step sheet: the TikTok frame (from neon's A sheet) left, an in-game still right (crop, 2x).

Usage: python3 step_sheet.py --steps <json> --out <png>
<json>: [{"label": "Step 1: Charge up", "still": "<png>", "age": 90, "box": [x0, y0, x1, y1]}, ...] (8 rows, in order;
box = the crop in the still, 100% zoom, shown 2x).
"""
import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve()
REPO = HERE.parents[3]
NEON = REPO / "art-samples/krampus-spikes-3d/refs/neon-A-steps.png"
ROW0, ROW_H, HEAD = 46, 453, 34
LEFT = (15, 518)


def font(size: int):
    for p in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf"):
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--steps", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--title", default="Krampus ice spikes in game (Modern) vs the TikTok")
    args = ap.parse_args()
    rows = json.loads(Path(args.steps).read_text())
    neon = Image.open(NEON).convert("RGB")
    tik_h = 420
    tiks = []
    for i in range(8):
        y0 = ROW0 + ROW_H * i + HEAD
        tiks.append(neon.crop((LEFT[0], y0, LEFT[1], y0 + tik_h)))
    right_w = 0
    crops = []
    for row in rows:
        im = Image.open(row["still"]).convert("RGB")
        x0, y0, x1, y1 = row["box"]
        c = im.crop((x0, y0, x1, y1)).resize(((x1 - x0) * 2, (y1 - y0) * 2), Image.NEAREST)
        crops.append(c)
        right_w = max(right_w, c.width)
    row_h = max(tik_h, max(c.height for c in crops)) + 34
    W = (LEFT[1] - LEFT[0]) + 12 + right_w + 24
    H = 44 + row_h * len(rows)
    sheet = Image.new("RGB", (W, H), (14, 18, 26))
    d = ImageDraw.Draw(sheet)
    d.text((12, 10), args.title, fill=(235, 240, 250), font=font(22))
    for i, (row, crop) in enumerate(zip(rows, crops)):
        y = 44 + i * row_h
        d.rectangle((0, y, W, y + 30), fill=(24, 34, 48))
        d.text((12, y + 6), f"{row['label']}  |  TikTok", fill=(170, 225, 255), font=font(16))
        d.text((LEFT[1] - LEFT[0] + 24, y + 6), f"In game, 100% zoom shown 2x  |  {row['age']} ms after the swing ({row.get('note', '')})", fill=(235, 240, 250), font=font(16))
        sheet.paste(tiks[min(7, i)], (6, y + 34))
        sheet.paste(crop, (LEFT[1] - LEFT[0] + 18, y + 34))
    sheet.save(args.out)
    print(args.out, sheet.size)


if __name__ == "__main__":
    main()
