#!/usr/bin/env python3
"""The 8-step sheet: the TikTok frame (from neon's A sheet) left, an in-game still right (crop, 2x).

Usage: python3 step_sheet.py --steps <json> --out <png>
   or: python3 step_sheet.py --run <film json from wire/arena.mjs> --out <png>  (picks the still nearest each step's
       moment, by the live shot's logged age, and crops round Krampus and the flyer)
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


# (label, TikTok row, effect age ms): the moments the step sheet shows
STEPS = [
    ("Step 1: Charge up", 0, 100),
    ("Step 2: Spikes pop out", 1, 210),
    ("Step 3: Each bigger", 2, 310),
    ("Step 4: Fan out", 3, 395),
    ("Step 5: Crack the floor", 4, 450),
    ("Step 6: Big finish", 5, 525),
    ("Step 7a: Melt from the top", 6, 700),
    ("Step 7b: Break into shards", 6, 860),
    ("Step 8: Snow, mist, sparkles", 7, 1040),
]


def pick(run: Path) -> list:
    d = json.loads(run.read_text())
    out_dir = run.parent
    name = run.stem
    stills = d["stillsAt"]

    def age(i: int):
        a, b = stills[i][1], stills[i][2]
        if not a or not b or b[0] < a[0]:
            return None
        return (a[0] + b[0]) / 2

    rows = []
    for label, tik, want in STEPS:
        best = min((i for i in range(len(stills)) if age(i) is not None), key=lambda i: abs(age(i) - want))
        where = stills[best][3]
        k = where.get("G6", [480, 400])
        f = where.get("G3", [600, 320])
        # Krampus's body and the flyer's (their sprites' corners), down to the ground under the flyer
        box = [int(min(k[0], f[0]) - 30), int(min(k[1], f[1]) - 95), int(max(k[0], f[0]) + 170), int(max(k[1] + 140, f[1] + 200))]
        lo, hi = stills[best][1][0], stills[best][2][0]
        rows.append({"label": label, "tik": tik, "still": str(out_dir / f"{name}-{best}.png"), "age": f"{lo}-{hi}", "box": box, "note": f"aimed at {want} ms"})
    return rows


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--steps", default="")
    ap.add_argument("--run", default="")
    ap.add_argument("--out", required=True)
    ap.add_argument("--title", default="Krampus ice spikes in game (Modern) vs the TikTok")
    args = ap.parse_args()
    rows = json.loads(Path(args.steps).read_text()) if args.steps else pick(Path(args.run))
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
        d.text((LEFT[1] - LEFT[0] + 24, y + 6), f"In game 100%, shown 2x | {row['age']} ms", fill=(235, 240, 250), font=font(16))
        sheet.paste(tiks[row.get("tik", min(7, i))], (6, y + 34))
        sheet.paste(crop, (LEFT[1] - LEFT[0] + 18, y + 34))
    sheet.save(args.out)
    print(args.out, sheet.size)


if __name__ == "__main__":
    main()
