"""The Classic giant: Flash's own 24x21 cells redrawn 16 times as big from their pixels (crisp outline, eyes and pupils; smooth skin)."""
import os
import numpy as np
from PIL import Image
R=os.path.join(os.path.dirname(os.path.abspath(__file__)),"../../../")
N=16; P=3
sheet=np.asarray(Image.open(R+"server/public/assets/monsters/sprite.1.v1.png").convert("RGBA")).astype("float32")/255
cells=[np.pad(sheet[:,h*24:h*24+24],((P,P),(P,P),(0,0))) for h in range(30)]
def up(x):
    im=Image.fromarray(x.astype("float32"),"F")
    im=im.resize((x.shape[1]*N,x.shape[0]*N),Image.BICUBIC)
    return np.asarray(im)
def gauss(x,s):
    r=int(3*s); k=np.exp(-np.arange(-r,r+1)**2/(2*s*s)); k/=k.sum()
    x=np.apply_along_axis(lambda v:np.convolve(np.pad(v,r,mode="edge"),k,"valid"),0,x)
    return np.apply_along_axis(lambda v:np.convolve(np.pad(v,r,mode="edge"),k,"valid"),1,x)
step=lambda x,c,w:np.clip((x-c)/w+.5,0,1)
def fill(v,known):
    cur=np.where(known,v,0); m=known.astype("float32")
    for _ in range(30):
        s=np.zeros_like(cur);n=np.zeros_like(m)
        for dy in(-1,0,1):
            for dx in(-1,0,1): s+=np.roll(np.roll(cur*m,dy,0),dx,1);n+=np.roll(np.roll(m,dy,0),dx,1)
        new=(m==0)&(n>0);cur[new]=s[new]/n[new];m[new]=1
    return cur
# the shadow: a soft oval, measured off the sheet (x 11.7, y 15.8, 6.9 x 3.1 px, half black)
cx,cy,hw,hh,top=11.7+P,15.8+P,6.9,3.1,.5
def oval(n):
    Y,X=np.mgrid[0:27*n,0:30*n]; X=(X+.5)/n-.5; Y=(Y+.5)/n-.5
    return np.clip((1-np.hypot((X-cx)/hw,(Y-cy)/hh))/.55+.5,0,1)*top
SH=oval(1); OVAL=oval(N); OVAL=OVAL*OVAL*(3*top-2*OVAL)/top**2
def big(h):
    c=cells[h]; a=c[...,3]; r,g,b=c[...,0],c[...,1],c[...,2]
    ab=np.clip((a-SH)/(1-SH),0,1); dark=(c[...,:3].max(-1)<.23)&(a<=.53); low=np.zeros_like(dark); low[P+10:]=True
    ab[dark&low]=0; ab[ab<.05]=0
    ok=ab>.02; core=ab>.6
    t=np.where(ok,np.clip((c[...,:3]*a[...,None]).transpose(2,0,1)/np.maximum(ab,.02),0,1),0); r,g,b=t
    # how pink (1) or grey (0) a pixel is; eyes and teeth are grey, pupils dark
    mx=np.maximum(r,b); chroma=np.where(mx>.08,(mx-g)/np.maximum(mx,.08),0)
    pink=fill(np.clip(chroma,0,1),core); lum=fill(np.maximum(mx,g),core)
    A=step(gauss(up(ab),3),.5,.10)
    white=1-up(pink); white=step(gauss(white,3),.5,.12)
    rows=np.arange(len(a))[:,None]<P+8  # no pupils down by the teeth
    pup=step(gauss(up(np.where((pink<.55)&rows,1-lum,0)),3),.5,.14)
    solid=ok&(pink>.75)&(ab>.8)
    tone=np.stack([gauss(up(fill(v,solid)),5) for v in (r,g,b)],-1)
    # the skin's lights and darks as soft-edged patches, as Flash filled them
    l=tone[...,0]; mean=gauss(l,34); d=l-mean
    patch=step(d,.035,.05)-step(-d,.035,.05)
    skin=np.clip(np.stack([gauss(tone[...,k],22) for k in range(3)],-1)+patch[...,None]*np.array([.085,.02,.085]),0,1)
    grey=gauss(up(fill(lum,core&(pink<.35)&(lum>.55))) if (core&(pink<.35)&(lum>.55)).any() else np.ones_like(A),8)
    col=skin*(1-white[...,None])+grey[...,None].clip(0,1)*np.array([1,1,1.])*white[...,None]
    col=col*(1-pup[...,None])+np.array([.04,.04,.05])*pup[...,None]
    sh=OVAL
    oa=A+sh*(1-A); oc=col*(A/np.maximum(oa,1e-3))[...,None]
    o=(np.dstack([oc.clip(0,1),oa])*255).round().astype("uint8")[P*N:-P*N,P*N:-P*N]
    return Image.fromarray(o,"RGBA")
