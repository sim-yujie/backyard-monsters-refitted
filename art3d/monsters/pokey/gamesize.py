"""Large still beside the real cells of the 4x sheet. Run from art3d/monsters after `--hero`:
`python pokey/gamesize.py <an older pokey-3d@4x.png>` -> pokey/review/large-vs-game-size.png"""
import sys
sys.path.insert(0, "kit")
from PIL import Image, ImageDraw, ImageFont
from compare import grass

def cell(sheet, row, col):
    a = sheet.crop((col*144, row*116, col*144+144, row*116+116)); g = grass(a.size, 4); g.paste(a, (0, 0), a); return g

f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 22)
W = Image.new("RGB", (2120, 1210), (38, 50, 32)); d = ImageDraw.Draw(W)
for y, r in ((60, 0), (720, 9)):
    h = Image.open(f"pokey/work/pokey-3d/hero/r{r:02d}-c08.png").convert("RGBA"); h = h.crop(h.getbbox()); h.thumbnail((500, 480)); W.paste(h, (10, y), h)
d.text((10, 12), "Large still", fill="white", font=f)
painted = "../../server/public/assets/monsters/pokey-anim@4x.png"
for j, (name, path) in enumerate((("Today's painting", painted), ("3D last night", sys.argv[1]), ("3D now", "pokey/sheets/pokey-3d@4x.png"))):
    sheet = Image.open(path).convert("RGBA"); x = 530+j*530; d.text((x, 12), name, fill="white", font=f)
    for y, r in ((45, 0), (690, 9)): W.paste(cell(sheet, r, 8).crop((22, 10, 122, 116)).resize((500, 530), Image.Resampling.NEAREST), (x, y))
    for n, (r, c) in enumerate(((0, 3), (0, 8), (9, 8))): W.paste(cell(sheet, r, c).crop((0, 8, 144, 108)), (x+n*160, 582))
d.text((10, 590), "Small row: real pixels of the 4x\nsheet, the game's largest. Big\nsquares: the same, 5 times larger.", fill="white", font=f)
W.save("pokey/review/large-vs-game-size.png")
