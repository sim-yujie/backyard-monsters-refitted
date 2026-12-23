"""Cuts the chosen paintings to transparent PNGs. The 3 px rim takes its colour from just inside the object,
so no magenta tint is left on moss tips and steel."""
import os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd
H=os.path.dirname(os.path.abspath(__file__))
# name, sheet, column range, in-game height
ITEMS=[("harpoon-winch","c2",(0,540),97),("iron-maw","c3",(0,808),112),("collar-totem","c3",(808,1536),118)]
os.makedirs(H+"/out",exist_ok=True)
for name,job,(x0,x1),h in ITEMS:
    a=np.asarray(Image.open(f"{H}/{job}/sheet.png").convert("RGB")).astype(float)[:,x0:x1]
    m=np.minimum(a[...,0],a[...,2])-a[...,1]
    alpha=np.clip((150-m)/110,0,1)
    lab,n=nd.label(alpha>.15); sizes=nd.sum(alpha>.15,lab,range(1,n+1)); alpha[lab!=1+int(np.argmax(sizes))]=0
    core=nd.distance_transform_edt(alpha>.98)>3
    idx=nd.distance_transform_edt(~core,return_distances=False,return_indices=True)
    rim=~core&(nd.distance_transform_edt(alpha>.15)<=4)
    rgb=a.copy(); rgb[rim]=a[idx[0],idx[1]][rim]
    # hanging moss tips the magenta turned yellow-orange go back to moss green (not on the totem: its gold collar)
    if name!="collar-totem":
        r,g,b=rgb[...,0],rgb[...,1],rgb[...,2]; near=nd.distance_transform_edt(alpha>.15)<=22
        moss=near&(r>g*.9)&(r<g*1.45)&(b<g*.42); rgb[...,0][moss]=np.minimum(r[moss],g[moss]*1.08)
    # last pink in the outer 8 px: red and blue never both above green
    edge=nd.distance_transform_edt(alpha>.15)<=8; ex=np.clip(np.minimum(rgb[...,0],rgb[...,2])-rgb[...,1]-8,0,None)*edge
    rgb[...,0]-=ex; rgb[...,2]-=ex
    im=Image.fromarray(np.dstack([rgb,alpha*255]).round().astype("uint8"),"RGBA")
    im=im.crop(im.getchannel("A").point(lambda v:255 if v>20 else 0).getbbox())
    im.save(f"{H}/out/{name}.full.png")
    for z,s in((1,""),(2,"@2x")): im.resize((round(im.width*h*z/im.height),h*z),Image.LANCZOS).save(f"{H}/out/{name}{s}.png")
    b=np.asarray(im).astype(int); k=(b[...,3]>40)&(np.minimum(b[...,0],b[...,2])-b[...,1]>25)
    print(name,im.size,"pinkish px",k.sum(),"game width",round(im.width*h/im.height))
