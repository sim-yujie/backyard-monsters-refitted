# Side-by-side sheets and diff pictures: python3 compare.py <outdir>
# For each size and view: sw | 5070 | 3070 in a row, and diffs 5070-sw, 3070-sw, 3070-5070.
import sys, os, json
from PIL import Image, ImageChops, ImageDraw
import numpy as np

out = sys.argv[1]
sheets = os.path.join(out, "sheets"); os.makedirs(sheets, exist_ok=True)
report = {}
for size in ["desktop", "phone"]:
    for view in ["yard", "yard-after", "hatchery", "noticeboard"]:
        imgs = {}
        for s in ["sw", "5070", "3070"]:
            p = os.path.join(out, f"{s}-{size}-{view}.png")
            if os.path.exists(p): imgs[s] = Image.open(p).convert("RGB")
        if len(imgs) < 2: continue
        w, h = next(iter(imgs.values())).size
        scale = 640 / w
        tw, th = int(w * scale), int(h * scale)
        sheet = Image.new("RGB", (tw * 3 + 20, th + 30), "white")
        d = ImageDraw.Draw(sheet)
        for i, s in enumerate(["sw", "5070", "3070"]):
            if s in imgs:
                sheet.paste(imgs[s].resize((tw, th)), (i * (tw + 10), 30))
            d.text((i * (tw + 10) + 5, 8), {"sw": "software (SwiftShader)", "5070": "RTX 5070 Ti", "3070": "RTX 3070"}[s], fill="black")
        sheet.save(os.path.join(sheets, f"{size}-{view}-side.png"))
        for a, b in [("5070", "sw"), ("3070", "sw"), ("3070", "5070")]:
            if a not in imgs or b not in imgs: continue
            x = np.asarray(imgs[a]).astype(int); y = np.asarray(imgs[b]).astype(int)
            diff = np.abs(x - y).max(axis=2)
            big = diff > 40
            report[f"{size}-{view} {a}-vs-{b}"] = {
                "meanAbs": round(float(np.abs(x - y).mean()), 2),
                "pctOver16": round(float((diff > 16).mean() * 100), 2),
                "pctOver40": round(float(big.mean() * 100), 2),
            }
            vis = Image.fromarray(np.clip(diff * 4, 0, 255).astype("uint8"))
            vis.save(os.path.join(sheets, f"{size}-{view}-diff-{a}-{b}.png"))
json.dump(report, open(os.path.join(sheets, "diff.json"), "w"), indent=1)
for k, v in report.items(): print(k, v)
