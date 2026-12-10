"""Krampus's hoof prints for Frostmaw's scene 2: the cloven-hooves trail Codex painted for
frost-chain-art (prints take 1, c1 Classic / m1 Modern, cell row 1 col 2), lifted off its grey
ground by lift_prints.py's colour-to-alpha, the staff's holes (the shaman's) erased, cut into
single prints. No pixel painted here.
    python3 cut_krampus_prints.py <out root: server/public/assets/frostmaw/prints>"""
import importlib.util, json, os, sys
from PIL import Image, ImageDraw
here = os.path.dirname(os.path.abspath(__file__))  # lift_prints.py (frost-chain-art) sits beside this file
spec = importlib.util.spec_from_file_location("lp", os.path.join(here, "lift_prints.py")); lp = importlib.util.module_from_spec(spec); spec.loader.exec_module(lp)
SRC = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/frost-chain-art/art-samples/frost-chain/prints/"
# staff holes in the lifted, cropped trail: (x, y, r)
LOOKS = {"classic": ("c1/prints-c.png", [(255, 290, 15), (548, 117, 15)]),
         "modern": ("m1/prints-m.png", [(228, 292, 22), (530, 122, 23)])}
PRINT_W = 24  # one print's in-game width, px
out_root = sys.argv[1]
for look, (f, holes) in LOOKS.items():
    sheet = Image.open(SRC + f).convert("RGB")
    cell = sheet.crop((768, 0, 1536, 512))
    g = lp.ground_colour(cell)
    dec = lp.lift(cell, g)
    dec = dec.crop(dec.getbbox())
    mask = Image.new("L", dec.size, 255); d = ImageDraw.Draw(mask)
    for x, y, r in holes: d.ellipse((x - r, y - r, x + r, y + r), fill=0)
    a = Image.composite(dec, Image.new("RGBA", dec.size, (0, 0, 0, 0)), mask)
    a = a.crop(a.getbbox())
    # pieces: each hoof (big) with its dewclaws (small pieces) joined to the nearest hoof
    parts = lp.pieces(a, min_px=40)
    def area(b): return (b[2] - b[0]) * (b[3] - b[1])
    big_parts = [b for b in parts if area(b) > 4000]
    groups = {b: list(b) for b in big_parts}
    for b in parts:
        if b in groups: continue
        cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
        near = min(big_parts, key=lambda h: ((h[0] + h[2]) / 2 - cx) ** 2 + ((h[1] + h[3]) / 2 - cy) ** 2)
        g2 = groups[near]; groups[near] = [min(g2[0], b[0]), min(g2[1], b[1]), max(g2[2], b[2]), max(g2[3], b[3])]
    boxes = sorted((tuple(v) for v in groups.values()), key=lambda b: (b[0] + b[2]) / 2 - (b[1] + b[3]) / 2)
    widths = sorted(b[2] - b[0] for b in boxes)
    s = 2 * PRINT_W / widths[len(widths) // 2]
    big = a.resize((round(a.width * s), round(a.height * s)), Image.LANCZOS)
    out = os.path.join(out_root, look); os.makedirs(out, exist_ok=True)
    base = f"prints-K.{look}"
    big.save(os.path.join(out, f"{base}-trail@2x.png"))
    meta = {"trail": list(big.size), "ground": list(g), "from": f"frost-chain-art prints take 1 ({f}), cloven hooves, staff holes erased", "prints": []}
    for k, b in enumerate(boxes):
        bb = [round(v * s) for v in b]
        big.crop(bb).save(os.path.join(out, f"{base}-p{k + 1}@2x.png"))
        meta["prints"].append({"file": f"{base}-p{k + 1}@2x.png", "at": bb[:2], "size": [bb[2] - bb[0], bb[3] - bb[1]]})
    json.dump(meta, open(os.path.join(out, f"{base}.json"), "w"), indent=1)
    print(base, "trail", big.size, "prints", len(boxes))
