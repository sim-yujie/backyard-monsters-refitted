"""Builds web/public/ui/kit/scrap/*.webp from the approved kit sheet cuts (cut/raw) and the Codex paintings."""
from PIL import Image, ImageOps, ImageFilter
import numpy as np
from scipy import ndimage
import os
OUT='/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/hatch-kit/web/public/ui/kit/scrap'
os.makedirs(OUT,exist_ok=True)
R='cut/raw/'
def save(im,name,q=86):
  im.save(f'{OUT}/{name}.webp','WEBP',quality=q,method=6,alpha_quality=95); print(name,im.size,os.path.getsize(f'{OUT}/{name}.webp')//1024,'KB')
def mirror_join(im,x0,x1,keep='left'):
  """Keeps im[x0:x1] as one end and its mirror as the other: a symmetric part."""
  part=im.crop((x0,0,x1,im.height))
  flip=ImageOps.mirror(part)
  out=Image.new('RGBA',(part.width*2,im.height))
  if keep=='left': out.paste(part,(0,0)); out.paste(flip,(part.width,0))
  else: out.paste(flip,(0,0)); out.paste(part,(part.width,0))
  return out
for n in ['panel-plate','slot','slot-on','badge','button-second','stepper','tag','plate-red']:
  save(Image.open(R+n+'.png'),n)
# Cards: the silver strip under the picture window darkened (astra: the names sit on it), wood and cream kept.
for n in ['card','card-on']:
  c=np.asarray(Image.open(R+n+'.png').convert('RGBA')).astype(float)
  r,g,b=c[...,0],c[...,1],c[...,2]
  rows=np.zeros(c.shape[0],bool); rows[150:210]=True
  silver=(np.abs(r-b)<20)&(c[...,:3].mean(-1)>85)&rows[:,None]
  c[...,:3][silver]*=0.6
  save(Image.fromarray(c.astype(np.uint8),'RGBA'),n)
save(Image.open(R+'heading.png'),'sign')
sw=Image.open(R+'switch.png')
save(mirror_join(sw,0,150,'left'),'seg-on')
save(mirror_join(sw,sw.width-150,sw.width,'right'),'seg-off')
pill=Image.open(R+'pill.png')
save(mirror_join(pill,pill.width-200,pill.width,'right'),'pill')
# Codex: window background (opaque) and the wooden rack (magenta key)
bg=Image.open('codex/out/window-bg.png').convert('RGB')
save(bg,'window-bg',q=80)
if os.path.exists('codex/out/window-bg-tall.png'):
  save(Image.open('codex/out/window-bg-tall.png').convert('RGB'),'window-bg-tall',q=80)
rk=np.asarray(Image.open('codex/out/rack.png').convert('RGB')).astype(float)
r,g,b=rk[...,0],rk[...,1],rk[...,2]
mag=(r>200)&(b>200)&(g<90)
m=ndimage.binary_fill_holes(~mag)
lab,n=ndimage.label(m); sizes=ndimage.sum(m,lab,range(1,n+1)); m=lab==(1+int(np.argmax(sizes)))
m=ndimage.binary_erosion(m,iterations=2)
a=np.clip(ndimage.gaussian_filter(m.astype(float),0.8)*1.4-0.2,0,1)
img=Image.fromarray(np.dstack([rk,a*255]).astype(np.uint8),'RGBA'); img=img.crop(img.getbbox())
save(img,'rack')
# The window frame with its slate middle taken out, so the scrap background shows through.
fr=Image.open('/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/hatch-kit/web/public/ui/skin/scrap/frame.webp').convert('RGBA')
f=np.asarray(fr).astype(float); h,w=f.shape[:2]
yy,xx=np.mgrid[0:h,0:w]
inner=(xx>=44)&(xx<w-44)&(yy>=44)&(yy<h-44)
slate=(f[...,2]>=f[...,0]-4)&(f[...,:3].mean(-1)<130)
cut=inner&slate
cut=ndimage.binary_opening(cut,iterations=1)
cut=ndimage.binary_fill_holes(cut)|(inner&ndimage.binary_erosion(inner,iterations=14))
keep=1-ndimage.gaussian_filter(cut.astype(float),0.8)
f[...,3]=f[...,3]*np.clip(keep*1.3,0,1)
save(Image.fromarray(f.astype(np.uint8),'RGBA'),'frame-open',q=90)
