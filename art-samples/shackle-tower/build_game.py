"""Strangler Vine: cuts the six final paintings (f-m1..3 Modern, f-c1..3 Classic) and writes the game's files.
server/public/assets/buildings/stranglervine/  tower, both looks (t1 Modern, c1 Classic)
server/public/assets/fx/stranglervine/         the vines that hold a monster, both looks
Prints rows.json (offsets from the building's origin, 1x px). Needs numpy, scipy, Pillow."""
import importlib.util, json, os
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter
from scipy import ndimage as nd
H=os.path.dirname(os.path.abspath(__file__)); R=os.path.abspath(H+"/../..")
OUT=R+"/server/public/assets/buildings/stranglervine/"; FX=R+"/server/public/assets/fx/stranglervine/"
for p in(OUT,FX): os.makedirs(p,exist_ok=True)
S=.17                     # sheet px -> game px
FOOT=(280,955)            # the stump's foot (middle, bottom) in the sheet
BOTTOM=56                 # the foot stands this far below the origin, as the Sniper's
HOLLOW=(285,530)          # where the tendrils' cut stems stand inside the stump
BASES=[(268,412),(767,412),(1248,412),(268,879),(767,835),(1248,879)]  # each pose's stem foot in its sheet
RIM=[(150,486),(180,482),(191,497),(194,504),(210,493),(235,494),(241,508),(255,507),(281,509),(284,503),(310,495),(326,503),(329,505),(347,496),(361,502),(364,489),(379,465),(400,465)]

def key(path,box,guard=()):
    a=np.asarray(Image.open(path).convert("RGB")).astype(float)
    x0,y0,x1,y1=box; a=a[y0:y1,x0:x1]; ys,xs=np.mgrid[y0:y1,x0:x1]; g=np.zeros(xs.shape,bool)
    for b in guard: g|=(xs>=b[0])&(xs<b[2])&(ys>=b[1])&(ys<b[3])
    m=np.minimum(a[...,0],a[...,2])-a[...,1]; ground=m>150; near=nd.distance_transform_edt(~ground)<=4
    al=np.where(near,np.clip((150-m)/110,0,1),1.); al[ground]=0
    lab,n=nd.label(al>.15); sz=nd.sum(al>.15,lab,range(1,n+1)); al[~np.isin(lab,1+np.flatnonzero(sz>sz.max()*.004))]=0
    d=nd.distance_transform_edt(al>.15); core=nd.distance_transform_edt(al>.98)>3
    i=nd.distance_transform_edt(~core,return_distances=False,return_indices=True); rim=~core&(d<=4)
    c=a.copy(); c[rim]=a[i[0],i[1]][rim]
    ex=np.clip(np.minimum(c[...,0],c[...,2])-c[...,1]-4,0,None)*(~g)*(d<=30); c[...,0]-=ex; c[...,2]-=ex
    return np.dstack([c,al*255])            # float RGBA, not premultiplied
def img(a): return Image.fromarray(np.clip(a,0,255).round().astype("uint8"),"RGBA")
def shrink(im,box,w,h):
    """box of im (float sheet px) drawn at w x h, colour weighted by alpha"""
    a=np.asarray(im.convert("RGBA")).astype(float); a[...,:3]*=a[...,3:]/255
    ch=[Image.fromarray(a[...,k].astype("float32"),"F").resize((w,h),Image.LANCZOS,box=box) for k in range(4)]
    o=np.dstack([np.asarray(c) for c in ch]); al=np.clip(o[...,3:],0,255); o[...,:3]=np.where(al>0,o[...,:3]*255/np.maximum(al,1),0); o[...,3:]=al
    return img(o)
def save3(im2,path,cell=None):
    """@2x, @1.5x and @1x copies; a strip is shrunk cell by cell so that nothing bleeds into the next cell"""
    im2.save(path+"@2x.webp",quality=92,method=6,exact=False)
    for z in(1.5,1):
        if cell:
            w,h=cell; n=im2.width//(w*2); cw,chh=round(w*z),round(h*z); o=Image.new("RGBA",(cw*n,chh))
            for k in range(n): o.paste(shrink(im2.crop((k*w*2,0,(k+1)*w*2,h*2)),(0,0,w*2,h*2),cw,chh),(k*cw,0))
        else: o=shrink(im2,(0,0,*im2.size),round(im2.width/2*z),round(im2.height/2*z))
        o.save(f"{path}@{z:g}x.webp",quality=92,method=6)

PAD=700   # a big shared canvas in sheet px: the origin of the tower's foot is at (PAD, 1000)
CW,CHH=1400,1100
def place(a,sx,sy,tx,ty):
    """painting `a` with its point (sx,sy) put on canvas point (tx,ty)"""
    c=np.zeros((CHH,CW,4)); x,y=int(round(tx-sx)),int(round(ty-sy)); h,w=a.shape[:2]
    x0,y0=max(0,x),max(0,y); x1,y1=min(CW,x+w),min(CHH,y+h); c[y0:y1,x0:x1]=a[y0-y:y1-y,x0-x:x1-x]; return c
def over(b,t):
    ab,at=b[...,3:]/255,t[...,3:]/255; o=at+ab*(1-at)
    return np.dstack([np.where(o>0,(t[...,:3]*at+b[...,:3]*ab*(1-at))/np.maximum(o,1e-6),0),o*255])
def gbox(a_list):
    """the smallest even game-px box (x,y,w,h from the origin) round everything drawn"""
    m=np.max([a[...,3] for a in a_list],axis=0)>20; ys,xs=np.where(m)
    l=int(np.floor((xs.min()-PAD)*S))-1; r=int(np.ceil((xs.max()+1-PAD)*S))+1; t=int(np.floor((ys.min()-1000)*S))+BOTTOM-1; b=int(np.ceil((ys.max()+1-1000)*S))+BOTTOM
    w,h=r-l,b-t; w+=w%2; t-=h%2; h+=h%2; return l,t,w,h
def render(a,box):
    l,t,w,h=box; sx,sy=PAD+l/S,1000+(t-BOTTOM)/S; return shrink(img(a),(sx,sy,sx+w/S,sy+h/S),w*2,h*2)
def warp(a,fx,fy):
    """moves pixels by (fx,fy)(x from the stem, height above it)"""
    ys,xs=np.mgrid[0:CHH,0:CW].astype(float); ox=PAD+HOLLOW[0]-FOOT[0]; oy=1000+HOLLOW[1]-FOOT[1]
    X,Y=xs-ox,oy-ys; dx,dy=fx(X,Y),fy(X,Y); p=a.copy(); p[...,:3]*=p[...,3:]/255
    o=np.dstack([nd.map_coordinates(p[...,k],[ys+dy,xs-dx],order=1) for k in range(4)]); al=o[...,3:]
    o[...,:3]=np.where(al>0,o[...,:3]*255/np.maximum(al,1e-3),0); return o
def glow(a,g):
    """brightens (g>0) or dims the bulb's yellow-green core"""
    r,gr,b=a[...,0],a[...,1],a[...,2]; w=np.clip((np.minimum(r,gr)-b-95)/60,0,1)*np.clip((gr-110)/50,0,1)
    w=nd.gaussian_filter(nd.grey_opening(w,5),2)[...,None]; o=a.copy()
    o[...,:3]=a[...,:3]+w*g*(np.array([255,255,150])-a[...,:3] if g>0 else a[...,:3]); return o
def shadow(a,name):
    """ground shadow in the Modern towers' way: flat mid grey, soft edge, leaning right, short; multiplied by the game"""
    al=img(a).getchannel("A"); w,h=170,80; ax,ay=60,64      # game px, foot at (ax,ay)
    sh,sq=.30,.30
    m=al.transform((w*4,h*4),Image.AFFINE,(1/(4*S),sh/sq/(4*S),PAD-(ax+ay*sh/sq)/S, 0,1/(sq*S*4),1000-ay/(sq*S)-10),Image.BILINEAR)
    m=m.filter(ImageFilter.GaussianBlur(5)).resize((w,h),Image.LANCZOS); im=Image.eval(m,lambda v:255-round(v*(255-140)/255))
    bb=m.point(lambda v:255 if v>8 else 0).getbbox(); bb=(bb[0]-2,bb[1]-2,bb[2]+2,min(h,bb[3]+2)); im=im.crop(bb).convert("RGB"); im.save(OUT+name,quality=92)
    return [name,bb[0]-ax,bb[1]-ay+BOTTOM],im.size

rows={}
LOOK={"t1":("f-m","modern"),"c1":("f-c","classic")}
IDLE_CELLS,IDLE_TICKS=24,4
STRIKE_TICKS=[3,2,2,3,3,2,3,2]
for tag,(job,look) in LOOK.items():
    p=f"{H}/{job}"
    lift=(lambda a:a) if tag=="t1" else (lambda a:np.dstack([255*(np.clip(a[...,:3],0,255)/255)**.86,a[...,3]]))  # Classic a touch lighter for the dark swamp
    g1=[(350,600,480,740)]; g2=[(850,660,970,730)]
    stump=lift(key(p+"1/sheet.png",(0,0,524,1024),g1)); hurt=lift(key(p+"1/sheet.png",(524,0,1015,1024),g2)); dead=lift(key(p+"1/sheet.png",(1015,0,1536,1024)))
    body=place(stump,*FOOT,PAD,1000); dam=place(hurt,768-524,955,PAD,1000); des=place(dead,1263-1015,952,PAD,1000)
    # the tendrils, their stems hidden behind the stump's front splinters
    rx=[q[0]-FOOT[0]+PAD for q in RIM]; ry=[q[1]-FOOT[1]+1000 for q in RIM]; ys,xs=np.mgrid[0:CHH,0:CW]
    hx,hy=PAD+HOLLOW[0]-FOOT[0],1000+HOLLOW[1]-FOOT[1]
    hide=(ys>=np.interp(xs,rx,ry))&(abs(xs-hx)<=112); hide=1-nd.gaussian_filter(hide.astype(float),.8)
    def behind(a): o=a.copy(); o[...,3]*=hide; return o
    pose=[]
    for k,(bx,by) in enumerate(BASES):
        c,r=k%3,k//3; x0,y0=c*512,r*(470 if r else 0) ; box=(x0,470 if r else 0,x0+512,1024 if r else 470)
        pose.append(place(lift(key(p+"2/sheet.png",box)),bx-box[0],by-box[1],hx,hy))
    zero=lambda X,Y:0*X
    soft=lambda Y:np.clip(Y/330,0,1.2)**1.6
    def sway(t):
        ph=2*np.pi*t
        side=lambda X:np.tanh(X/70.)                      # -1 left tendril, 0 bulb, 1 right tendril
        return warp(pose[0],lambda X,Y:soft(Y)*(20*np.sin(ph-.9*abs(side(X)))+10*side(X)*np.sin(ph+1.1)),
                            lambda X,Y:soft(Y)*(-8*np.cos(ph+1.2*side(X))+8*np.cos(1.2*side(X))))
    idle=[behind(glow(sway(i/IDLE_CELLS),.28*np.sin(2*np.pi*i/IDLE_CELLS)**2)) for i in range(IDLE_CELLS)]
    st=lambda k,sx,sy:warp(pose[k],lambda X,Y:X*(1-1/sx),lambda X,Y:np.where(Y>0,Y*(1-1/sy),0)*1.)
    strike=[behind(q) for q in(st(0,.93,1.06),pose[2],glow(pose[3],.25),glow(pose[4],.75),glow(st(4,1.04,.95),.5),glow(st(3,.97,1.03),.15),pose[5],st(0,1.02,.98))]
    top=over(body,idle[0])
    r={"look":look}
    for n,a in(("top",top),("body",body)):
        bx=gbox([top]); save3(render(a,bx),f"{OUT}{n}.{tag}"); r[n]=[f"{n}.{tag}@2x.webp",bx[0],bx[1]]; r[n+"_size"]=bx[2:]
    for n,l in(("anim",idle),("fire",strike)):
        bx=gbox(l); s=Image.new("RGBA",(bx[2]*2*len(l),bx[3]*2))
        for i,a in enumerate(l): s.paste(render(a,bx),(i*bx[2]*2,0))
        save3(s,f"{OUT}{n}.{tag}",bx[2:]); r[n]=[f"{n}.{tag}@2x.webp",*bx,len(l)]
    for n,a in(("damaged",dam),("destroyed",des)):
        bx=gbox([a]); save3(render(a,bx),f"{OUT}top.{tag}.{n}"); r[n]=[f"top.{tag}.{n}@2x.webp",bx[0],bx[1]]; r[n+"_size"]=bx[2:]
    if tag=="t1":
        for n,a in(("shadow.t1.jpg",top),("shadow.t1.damaged.jpg",dam),("shadow.t1.destroyed.jpg",des)): rows[n],rows[n+" size"]=shadow(a,n)
    # icon: the head of the tower on a dark swamp disc
    N=256; ic=Image.new("RGBA",(N*2,N*2)); d=ImageDraw.Draw(ic); g=np.hypot(*(np.mgrid[0:N*2,0:N*2]-N*.92))/(N*1.05); g=np.clip(1-g,0,1)[...,None]
    disc=img(np.dstack([np.array([26,28,14])+g*(np.array([112,124,48])-np.array([26,28,14])),np.full((N*2,N*2),255.)]))
    m=Image.new("L",ic.size,0); ImageDraw.Draw(m).ellipse((8,8,N*2-9,N*2-9),fill=255)
    f=img(top); l,t,wh=PAD-232,1000-812,478; f=shrink(f,(l,t,l+wh,t+wh),N*2,N*2); disc.alpha_composite(f); ic.paste(disc,(0,0),m)
    ImageDraw.Draw(ic).ellipse((8,8,N*2-9,N*2-9),outline=(98,66,40,255) if tag=="t1" else (62,50,36,255),width=22); ImageDraw.Draw(ic).ellipse((26,26,N*2-27,N*2-27),outline=(20,16,8,255),width=5)
    ic.resize((128,128),Image.LANCZOS).save(f"{OUT}icon.{tag}.webp",quality=92); r["icon"]=[f"icon.{tag}.webp",128,128]
    # the hold: 10 cells = grow 0-5, squeeze 6-9; sink back plays 5..0
    FS=.25   # sheet px -> game px at size 1 (the full piece is 105 px wide)
    for row,part,line,cw,ch,ay in((0,"back",482,112,78,72),(1,"front",900,112,30,24)):
        cells=[lift(key(p+"3/sheet.png",(c*512,row*512,c*512+512,row*512+512))) for c in range(3)]
        def hold(k,sy,sx=1.):
            z=FS*2; a=img(cells[k]); mid=[267,762,1266][k]-k*512
            w=cw/FS/sx; hh=ch/FS/sy; y0=(line-row*512)-(ay/FS)/sy
            pad=Image.new("RGBA",(1512,1512)); pad.paste(a,(500,500)); b=(500+mid-w/2,500+y0,500+mid+w/2,500+y0+hh)
            return shrink(pad,b,cw*2,ch*2)
        seq=[(0,.55),(0,1),(1,.72),(1,1),(2,.86),(2,1.05),(2,1),(2,.97,.985),(2,.94,.97),(2,.97,.985)]
        s=Image.new("RGBA",(cw*2*len(seq),ch*2))
        for i,q in enumerate(seq): s.paste(hold(*q),(i*cw*2,0))
        save3(s,f"{FX}hold-{part}.{look}",(cw,ch)); r["hold-"+part]=[f"hold-{part}.{look}@2x.webp",-cw//2,-ay,cw,ch,len(seq)]
    rows[tag]=r
json.dump(rows,open(H+"/rows.json","w"),indent=1,default=lambda o:o.item()); print(json.dumps(rows,default=lambda o:o.item()))
