"""Writes the Christmas present's giant Pokey (web/src/game/gift/giantPokey.ts): one 4x3 grid of the 12 frames
for each of the 30 Modern headings, one 6x5 grid of the 30 Classic headings, all @16x and cropped to CROP.
  MODEL=... SHEET=... python web/tools/giant-pokey-kit/build.py   (needs torch, spandrel, numpy, Pillow)"""
import os
import classic, modern
from PIL import Image
OUT=os.path.join(classic.R,"server/public/assets/monsters/giant-pokey"); os.makedirs(OUT,exist_ok=True)
N=16
def grid(cells,cols,crop,name):
    x,y,w,h=(v*N for v in crop); rows=-(-len(cells)//cols); g=Image.new("RGBA",(cols*w,rows*h))
    for k,c in enumerate(cells):
        b=c.getchannel("A").point(lambda a:255 if a>6 else 0).getbbox()
        assert b[0]>=x and b[1]>=y and b[2]<=x+w and b[3]<=y+h,(name,k,b)
        g.paste(c.crop((x,y,x+w,y+h)),(k%cols*w,k//cols*h))
    g.save(os.path.join(OUT,name),quality=84,alpha_quality=90,method=6)
MODERN=[[modern.big(h,r) for r in range(12)] for h in range(30)]
import sys
u=[c.getchannel("A").point(lambda a:255 if a>6 else 0).getbbox() for f in MODERN for c in f]
box=(min(b[0] for b in u)//N,min(b[1] for b in u)//N,-(-max(b[2] for b in u)//N),-(-max(b[3] for b in u)//N)); print("content",box)
CROP=(box[0],box[1],box[2]-box[0],box[3]-box[1])
for h,f in enumerate(MODERN): grid(f,4,CROP,f"modern-{h:02d}@16x.webp")
grid([classic.big(h) for h in range(30)],6,(0,0,24,21),"classic@16x.webp")
