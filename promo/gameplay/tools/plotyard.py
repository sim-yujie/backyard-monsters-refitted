"""plotyard.py in.json out.png : top-down iso plot of a buildingdata map (walls grey, others labelled by type)."""
import json, sys
from PIL import Image, ImageDraw
d = json.load(open(sys.argv[1]))
bd = d[0]["buildingdata"] if isinstance(d, list) else d
im = Image.new("RGB", (1600, 1000), (40, 70, 30)); g = ImageDraw.Draw(im)
def iso(x, y): return 800 + (x - y) * 0.75, 500 + (x + y) * 0.375
for k, b in bd.items():
    x, y = iso(b["X"], b["Y"]); t = b["t"]
    if t == 17: g.rectangle((x-3, y-2, x+3, y+2), fill=(120, 120, 120))
    else:
        col = {14:(255,215,0),21:(255,80,80),25:(80,160,255),23:(255,0,255),115:(0,255,255),22:(255,140,0),129:(255,255,255),132:(255,60,0),24:(150,100,50),117:(150,100,50)}.get(t,(220,220,220))
        g.ellipse((x-4, y-4, x+4, y+4), fill=col); g.text((x+5, y-6), f"{t}", fill=col)
im.save(sys.argv[2])
