"""Large still beside the real cells of the 4x sheet: before, now, now with a crisper finish. Run from art3d/monsters after
`--hero` and `--draft --clean --rows 0 9 --cols 3 8`."""
import sys; sys.path.insert(0,"kit")
from PIL import Image,ImageDraw,ImageFont,ImageFilter,ImageEnhance
from common import Monster
from compare import grass
from pack import shadow
m=Monster("pokey"); D="pokey/work/pokey-3d/"; N=Image.Resampling.NEAREST
old=Image.open("pokey/sheets/pokey-3d@4x.png").convert("RGBA"); print("body px at 4x", Image.open(D+"draft/r00-c08.png").getchannel("A").point(lambda a:255*(a>120)).getbbox())
def before(r,c): return old.crop((c*144,r*116,c*144+144,r*116+116))
def now(r,c,crisp):
    b=Image.open(D+f"draft/r{r:02d}-c{c:02d}.png").convert("RGBA"); s=b.convert("RGB")
    if crisp: s=ImageEnhance.Brightness(ImageEnhance.Contrast(ImageEnhance.Color(s).enhance(1.1)).enhance(1.1)).enhance(1.16)
    s=s.filter(ImageFilter.UnsharpMask(radius=.85,percent=95 if crisp else 24,threshold=2 if crisp else 4))
    b.paste(s,mask=b.getchannel("A").point(lambda a:255 if a==255 else 0))
    return Image.alpha_composite(shadow(m,4,r>0),b)
f=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",22)
W=Image.new("RGB",(2120,1210),(38,50,32)); d=ImageDraw.Draw(W)
h=Image.open(D+"hero/r00-c08.png").convert("RGBA"); h=h.crop(h.getbbox()); h.thumbnail((500,500)); W.paste(h,(10,60),h); d.text((10,12),"Large still",fill="white",font=f)
for j,(name,get) in enumerate((("Before",before),("Now, today's sheet finish",lambda r,c:now(r,c,0)),("Now, crisper and lighter finish",lambda r,c:now(r,c,1)))):
    x=530+j*530; d.text((x,12),name,fill="white",font=f)
    for y,r in ((45,0),(690,9)):
        a=get(r,8); g=grass(a.size,4); g.paste(a,(0,0),a); W.paste(g.crop((22,10,122,116)).resize((500,530),N),(x,y))
    for n,(r,c) in enumerate(((0,3),(0,8),(9,8))):
        a=get(r,c); g=grass(a.size,4); g.paste(a,(0,0),a); W.paste(g.crop((0,8,144,108)),(x+n*160,582))
d.text((10,600),"Small row: real pixels of the\n4x sheet, the game's largest.\nBig squares: the same,\nenlarged 5 times.",fill="white",font=f)
W.save("pokey/review/large-vs-game-size.png")
