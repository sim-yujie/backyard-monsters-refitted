"""grid.py video out.jpg cols t1 t2 ... : frames at the given times, tiled, timestamped (desk sheets)."""
import subprocess, sys, os, tempfile
from PIL import Image, ImageDraw, ImageFont
v, out, cols = sys.argv[1], sys.argv[2], int(sys.argv[3]); ts = [float(t) for t in sys.argv[4:]]
font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 26)
tiles = []
with tempfile.TemporaryDirectory() as d:
    for i, t in enumerate(ts):
        p = os.path.join(d, f"{i}.png")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t:.3f}", "-i", v, "-frames:v", "1", "-vf", "scale=640:360", p], check=True)
        im = Image.open(p).convert("RGB"); g = ImageDraw.Draw(im)
        g.rectangle((0, 0, 120, 34), fill=(0, 0, 0)); g.text((6, 3), f"{t:.2f} s", font=font, fill=(255, 255, 255)); tiles.append(im)
rows = (len(tiles) + cols - 1) // cols
o = Image.new("RGB", (cols * 640, rows * 360))
for i, im in enumerate(tiles): o.paste(im, ((i % cols) * 640, (i // cols) * 360))
o.save(out, quality=88); print(out)
