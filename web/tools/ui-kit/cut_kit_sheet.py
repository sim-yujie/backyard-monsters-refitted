# Cuts the approved Modern kit sheet (worktrees/win-mockups/art-mockups/round2/M-kit-raw.png, copied to cut/)
# into transparent parts (cut/raw/*.png): each part a rounded-rectangle mask on its box, trimmed by the
# painted edge. Run from a scratch folder: uv run --with numpy --with scipy --with pillow python cut_kit_sheet.py
# Then make_kit.py writes the game files (web/public/ui/kit/scrap/*.webp).
from PIL import Image, ImageDraw, ImageFilter
import numpy as np
from scipy import ndimage
src=Image.open('cut/M-kit-raw.png').convert('RGB')
im=np.asarray(src).astype(float)
mx=im.max(-1); mn=im.min(-1); sat=(mx-mn)/np.maximum(mx,1); lum=im.mean(-1)
# name: box, radius
parts={'bg-plate':((47,697,19,321),3),'panel-plate':((744,1497,32,315),46),'card':((1069,1264,362,633),16),'card-on':((1309,1505,362,633),16),
'slot-on':((577,818,374,626),30),'slot-wood':((310,551,376,626),22),'slot':((33,275,377,626),30),'badge':((843,1045,437,557),24),'stepper':((1375,1505,689,816),20),
'heading':((27,406,693,816),30),'switch':((439,846,695,811),22),'button-second':((880,1342,696,811),30),'plate-red':((888,1508,867,995),32),'pill':((26,501,868,995),62),'tag':((563,823,868,992),26)}
import os; os.makedirs('cut/raw',exist_ok=True)
S=4
for name,((x0,x1,y0,y1),r) in parts.items():
  w=x1-x0; h=y1-y0
  big=Image.new('L',(w*S,h*S),0); ImageDraw.Draw(big).rounded_rectangle((S*1,S*1,w*S-S*1-1,h*S-S*1-1),radius=r*S,fill=255)
  rr=np.asarray(big.resize((w,h),Image.LANCZOS)).astype(float)/255
  # threshold mask, to trim where the painted edge is inside the rounded rect
  m=(sat[y0:y1,x0:x1]>0.18)|(np.abs(lum[y0:y1,x0:x1]-123)>30)
  inner=ndimage.binary_erosion(rr>0.5,iterations=6)
  keep=ndimage.binary_closing(m|inner,iterations=2)
  keep=ndimage.gaussian_filter(keep.astype(float),0.7)
  a=np.minimum(rr,np.clip(keep*1.6,0,1))
  out=np.dstack([im[y0:y1,x0:x1],a*255]).astype(np.uint8)
  Image.fromarray(out,'RGBA').save(f'cut/raw/{name}.png'); print(name,w,h)
W=1600; H=1100
for bgc,fn in [((255,0,255),'prev-mag.png'),((40,50,60),'prev-dark.png')]:
  pv=Image.new('RGB',(W,H),bgc); x=y=10; rowh=0
  for name in parts:
    o=Image.open(f'cut/raw/{name}.png')
    if x+o.width>W: x=10; y+=rowh+10; rowh=0
    pv.paste(o,(x,y),o); x+=o.width+10; rowh=max(rowh,o.height)
  pv.save('cut/'+fn)
