# Layout guides for Codex: the snowflake's paths and the 43 clearings, drawn where the game will put the yards.
# python3 guide.py  -> guide-a.png, guide-b.png, guide-c.png (1536x1024). Geometry = web/src/game/wasteland/roomConcepts.ts.
import json
from PIL import Image, ImageDraw
Y = json.load(open("yards.json"))
BY = {y["baseid"]: y for y in Y}
CONCEPTS = {  # centre x, centre y, radius x, radius y (image px)
    "a": (768, 530, 600, 375),
    "b": (768, 512, 450, 450),
    "c": (768, 520, 560, 440),
}
SIZE = {"leaf": 24, "junction": 36, "throne": 80}
for name, (cx, cy, rx, ry) in CONCEPTS.items():
    im = Image.new("RGB", (1536, 1024), (92, 96, 104))
    d = ImageDraw.Draw(im)
    at = lambda y: (cx + y["point"]["x"] * rx, cy + y["point"]["y"] * ry)
    k = ry / rx
    for y in Y:
        for f in y["fedBy"]:
            a, b = at(BY[f]), at(y)
            w = 30 if y["kind"] == "throne" or BY[f]["kind"] == "junction" and y["kind"] == "junction" else 22
            d.line([a, b], fill=(235, 240, 245), width=w)
    for y in Y:
        x, yy = at(y)
        s = SIZE[y["kind"]]
        if y["kind"] == "leaf":
            d.ellipse([x - s, yy - s * k, x + s, yy + s * k], fill=(250, 250, 250), outline=(40, 40, 40), width=3)
        elif y["kind"] == "junction":
            d.ellipse([x - s, yy - s * k, x + s, yy + s * k], fill=(250, 250, 250), outline=(40, 40, 40), width=4)
        else:
            d.ellipse([x - s, yy - s * k, x + s, yy + s * k], fill=(250, 250, 250), outline=(40, 40, 40), width=5)
    im.save(f"guide-{name}.png")
    print(name)
