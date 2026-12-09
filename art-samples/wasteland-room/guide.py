# Layout guides for Codex: the snowflake's paths and the 43 clearings, drawn where the game will put the yards.
# python3 guide.py  -> guide-wide.png (1536x1024, the 3/4 view for wide screens) and guide-tall.png (1024x1536, a
# steeper camera for upright phones, so the snowflake is about as tall as it is wide). Geometry = web/src/game/wasteland/mapRoom.ts.
import json
from PIL import Image, ImageDraw
Y = json.load(open("yards.json"))
BY = {y["baseid"]: y for y in Y}
GUIDES = {  # canvas, centre x, centre y, radius x, radius y (image px)
    "wide": ((1536, 1024), 768, 530, 600, 375),
    "tall": ((1024, 1536), 512, 780, 452, 400),
}
SIZE = {"leaf": 24, "junction": 36, "throne": 80}
for name, (canvas, cx, cy, rx, ry) in GUIDES.items():
    im = Image.new("RGB", canvas, (92, 96, 104))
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
        width = {"leaf": 3, "junction": 4, "throne": 5}[y["kind"]]
        d.ellipse([x - s, yy - s * k, x + s, yy + s * k], fill=(250, 250, 250), outline=(40, 40, 40), width=width)
    im.save(f"guide-{name}.png")
    print(name)
