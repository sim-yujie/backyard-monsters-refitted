"""Composite Take C pieces (breath_pieces.json) into stills, 3x, on a dark ground: refs/breath-c-stills.png."""
import json, math
from PIL import Image, ImageChops
R = "/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/nb-posters2"
atlas = json.load(open(f"{R}/web/src/game/attack/breath/breath3d_c_atlas.json"))
sheet = Image.open(f"{R}/server/public/assets/fx/korath-breath3d/c.modern.webp").convert("RGBA")
data = json.load(open("breath_pieces.json"))
S = 3; W, H = 460 * S, 260 * S; ox, oy = 60 * S, 70 * S
tiles = []
for age, pieces in data.items():
    canvas = Image.new("RGBA", (W, H), (34, 30, 36, 255))
    for p in pieces:
        x, y, w, h = atlas["cells"][p["cell"]][:4]
        cell = sheet.crop((x, y, x + w, y + h))
        sx, sy = abs(p["scaleX"]) * S, abs(p["scaleY"]) * S
        nw, nh = max(1, round(w * sx)), max(1, round(h * sy))
        img = cell.resize((nw, nh), Image.LANCZOS)
        if p["scaleX"] < 0: img = img.transpose(Image.FLIP_LEFT_RIGHT)
        if p["scaleY"] < 0: img = img.transpose(Image.FLIP_TOP_BOTTOM)
        px, py = p["pivotX"] * sx, p["pivotY"] * sy
        # rotate about pivot: pad so pivot is centre
        pad = int(math.hypot(nw, nh)) + 2
        big = Image.new("RGBA", (pad * 2, pad * 2), (0, 0, 0, 0))
        big.paste(img, (int(pad - px), int(pad - py)))
        big = big.rotate(-math.degrees(p["rotation"]), resample=Image.BICUBIC)
        a = big.getchannel("A").point(lambda v: int(v * p["alpha"]))
        big.putalpha(a)
        dx, dy = int(ox + p["x"] * S - pad), int(oy + p["y"] * S - pad)
        if p["add"]:
            layer = Image.new("RGBA", (W, H), (0, 0, 0, 0)); layer.alpha_composite(big, (max(dx,0) if dx>=0 else 0, 0) if False else (0,0)) if False else None
            tmp = Image.new("RGB", (W, H), (0, 0, 0))
            rgb = Image.new("RGB", big.size, (0, 0, 0)); rgb.paste(big.convert("RGB"), mask=big.getchannel("A"))
            tmp.paste(rgb, (dx, dy))
            canvas = Image.merge("RGBA", (*ImageChops.add(canvas.convert("RGB"), tmp).split(), canvas.getchannel("A")))
        else:
            canvas.alpha_composite(big, (0, 0), (0, 0)) if False else None
            layer = Image.new("RGBA", (W, H), (0, 0, 0, 0)); layer.paste(big, (dx, dy)); canvas.alpha_composite(layer)
    tiles.append(canvas)
out = Image.new("RGB", (W * 2 + 20, H * 2 + 20), (20, 20, 20))
for i, t in enumerate(tiles): out.paste(t.convert("RGB"), ((i % 2) * (W + 20), (i // 2) * (H + 20)))
out.save("refs/breath-c-stills.png")
print(out.size, {k: len(v) for k, v in data.items()})
