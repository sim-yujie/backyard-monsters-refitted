"""The Modern giant: the painted Pokey sheet (4x, before it was cut to 256 colours) enlarged 4 times by Real-ESRGAN x4plus,
its body and its shadow apart. MODEL is RealESRGAN_x4plus.safetensors (BSD-3), SHEET the output of
`git show 80430de86:server/public/assets/monsters/pokey-anim@4x.png`."""
import os,warnings,torch,spandrel,numpy as np
from PIL import Image, ImageFilter
D=os.environ.get("DEVICE","cuda:1")
M=spandrel.ModelLoader(device=D).load_from_file(os.environ["MODEL"]).eval()
def net(rgb):  # float HxWx3 0..1 -> 4x
    t=torch.from_numpy(rgb.astype("float32")).permute(2,0,1)[None].to(D)
    with torch.no_grad(): return M(t)[0].permute(1,2,0).clamp(0,1).cpu().numpy()
def bleed(rgb,a):  # spread solid colours outward so no dark fringe
    c=rgb*a[...,None]; w=a.copy(); out=c.copy(); ww=w.copy()
    im=rgb.copy(); known=a>0.9
    cur=np.where(known[...,None],rgb,0); m=known.astype("float32")
    for _ in range(24):
        s=np.zeros_like(cur); n=np.zeros_like(m)
        for dy in(-1,0,1):
            for dx in(-1,0,1):
                s+=np.roll(np.roll(cur*m[...,None],dy,0),dx,1); n+=np.roll(np.roll(m,dy,0),dx,1)
        new=(m==0)&(n>0); cur[new]=s[new]/n[new][:,None]; m[new]=1
    cur[m==0]=rgb[known].mean(0) if known.any() else 0
    return cur
CW,CH=144,116
sheet=np.asarray(Image.open(os.environ["SHEET"]).convert("RGBA")).astype("float32")/255
cell=lambda h,r: sheet[r*CH:r*CH+CH,h*CW:h*CW+CW]
# the shadow is the same in every heading: per pixel, the darkest-only median of alpha where no body stands
def shadow(rows):
    st=[]
    for h in range(30):
        for r in rows:
            c=cell(h,r); body=(c[...,3]>.02)&(c[...,:3].max(-1)>.30)
            near=np.asarray(Image.fromarray((body*255).astype("uint8")).filter(ImageFilter.MaxFilter(5)))>0
            st.append(np.where(near,np.nan,c[...,3]))
    with np.errstate(all="ignore"):
        warnings.simplefilter("ignore"); m=np.nanmedian(np.array(st),0)
    return np.nan_to_num(m)
SH0=shadow([0]); SH=shadow(range(1,12))
SC=np.median(np.array([cell(5,1)[92:100,60:80,:3].reshape(-1,3)]),axis=(0,1))
def holes(ab):  # tiny see-through specks inside the body (keying faults)
    open_=ab<.6; lab=np.zeros(ab.shape,int); n=0; out=ab.copy()
    H,W=ab.shape
    for y in range(H):
        for x in range(W):
            if open_[y,x] and not lab[y,x]:
                n+=1; q=[(y,x)]; lab[y,x]=n; edge=False; cells=[]
                while q:
                    a,b=q.pop(); cells.append((a,b))
                    for dy,dx in((1,0),(-1,0),(0,1),(0,-1)):
                        p,s=a+dy,b+dx
                        if not(0<=p<H and 0<=s<W): edge=True; continue
                        if open_[p,s] and not lab[p,s]: lab[p,s]=n; q.append((p,s))
                if not edge and len(cells)<=14:
                    for a,b in cells: out[a,b]=1
    return out
def big(h,r):
    c=cell(h,r); a=c[...,3]; s=SH0 if r==0 else SH
    ab=np.clip((a-s)/np.maximum(1-s,1e-3),0,1)
    dark=(c[...,:3].max(-1)<.25)&(a<.9); ab[dark&(ab<.35)]=0; ab[ab<.04]=0
    filled=holes(ab)
    cb=np.where(ab[...,None]>.02,(c[...,:3]*a[...,None]-SC*(s*(1-ab))[...,None])/np.maximum(ab,.02)[...,None],0).clip(0,1)
    rgb=bleed(np.where((s<.02)[...,None],c[...,:3],cb),np.where(ab>.55,1,0).astype("float32"))
    y=net(rgb); al=net(np.repeat(filled[...,None],3,2)).mean(-1); al=np.clip((al-.06)/.88,0,1)
    sb=np.asarray(Image.fromarray(s,"F").resize((CW*4,CH*4),Image.BICUBIC)).clip(0,1)
    oa=al+sb*(1-al); oc=(y*al[...,None]+SC*(sb*(1-al))[...,None])/np.maximum(oa,1e-3)[...,None]
    return Image.fromarray((np.dstack([oc.clip(0,1),oa])*255).round().astype("uint8"),"RGBA")
