"""Round 2: cuts the root towers and the two root pieces to transparent PNGs in out-r2/."""
import os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd
H=os.path.dirname(os.path.abspath(__file__)); os.makedirs(H+"/out-r2",exist_ok=True)
# name, sheet, box, in-game height, boxes (sheet px) whose violet must not be touched
ITEMS=[("bog-maw","r2-c1",(0,0,518,1024),118,[]),("mangrove-stalker","r2-c4",(0,0,1024,1536),122,[]),
       ("strangler-vine","r2-c1",(1024,0,1536,1024),126,[(1310,545,1450,700)]),
       ("roots-back","r2-c2",(800,0,1536,520),0,[]),("roots-front","r2-c2",(740,540,1536,1024),0,[])]
for name,job,(x0,y0,x1,y1),h,keep in ITEMS:
    a=np.asarray(Image.open(f"{H}/{job}/sheet.png").convert("RGB")).astype(float)[y0:y1,x0:x1]
    ys,xs=np.mgrid[y0:y1,x0:x1]; guard=np.zeros(xs.shape,bool)
    for bx in keep: guard|=(xs>=bx[0])&(xs<bx[2])&(ys>=bx[1])&(ys<bx[3])
    m=np.minimum(a[...,0],a[...,2])-a[...,1]
    ground=m>150; near=nd.distance_transform_edt(~ground)<=4
    alpha=np.where(near,np.clip((150-m)/110,0,1),1.0); alpha[ground]=0
    lab,n=nd.label(alpha>.15); sizes=nd.sum(alpha>.15,lab,range(1,n+1))
    alpha[~np.isin(lab,1+np.flatnonzero(sizes>sizes.max()*.004))]=0
    dist=nd.distance_transform_edt(alpha>.15)
    core=nd.distance_transform_edt(alpha>.98)>3
    idx=nd.distance_transform_edt(~core,return_distances=False,return_indices=True)
    rim=~core&(dist<=4); rgb=a.copy(); rgb[rim]=a[idx[0],idx[1]][rim]
    ex=np.clip(np.minimum(rgb[...,0],rgb[...,2])-rgb[...,1]-4,0,None)*(~guard)*(dist<=30)
    rgb[...,0]-=ex; rgb[...,2]-=ex
    im=Image.fromarray(np.dstack([rgb,alpha*255]).round().astype("uint8"),"RGBA")
    im=im.crop(im.getchannel("A").point(lambda v:255 if v>20 else 0).getbbox()); im.save(f"{H}/out-r2/{name}-r2.full.png")
    if h:
        for z,s in((1,""),(2,"@2x")): im.resize((round(im.width*h*z/im.height),h*z),Image.LANCZOS).save(f"{H}/out-r2/{name}-r2{s}.png")
    print(name,im.size,"game",round(im.width*(h or 0)/im.height),"x",h)
