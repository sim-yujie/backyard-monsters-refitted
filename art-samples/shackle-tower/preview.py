"""The owner's final sheet and the film, drawn from the game files themselves (needs build_game.py first)."""
import json, os, subprocess, sys
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFont
H=os.path.dirname(os.path.abspath(__file__)); R=H+"/../.."; A=R+"/server/public/assets/"
src=open(H+"/sheet_r2.py").read(); a=src.index("def octave"); b=src.index("REAL={")
import random; exec(src[a:b])      # the Swamp ground, blended as YardGround.ts does
B=A+"buildings/stranglervine/"; FX=A+"fx/stranglervine/"; M=A+"monsters/"; ROW=json.load(open(H+"/rows.json"))
C={}
def load(p):
    if p not in C: C[p]=Image.open(p).convert("RGBA")
    return C[p]
def at(g,im,ox,oy,x,y,z,s=1.):
    """im is a @2x picture whose corner is (x,y) game px from (ox,oy); z = screen px a game px"""
    f=z/2*s
    if f!=1: im=im.resize((max(1,round(im.width*f)),max(1,round(im.height*f))),Image.LANCZOS)
    g.paste(im,(round((ox+x*s)*z),round((oy+y*s)*z)),im)
def cell(p,k,w,h): return load(p).crop((k*w*2,0,(k+1)*w*2,h*2))
def shade(g,row,ox,oy,z):
    s=Image.open(B+row[0]).convert("RGB"); s=s.resize((round(s.width*z),round(s.height*z)),Image.LANCZOS); x,y=round((ox+row[1])*z),round((oy+row[2])*z)
    bx=(x,y,x+s.width,y+s.height); g.paste(ImageChops.multiply(g.crop(bx),s),bx)
def tower(g,look,ox,oy,z,state="top",anim=None):
    r=ROW[look]; shade(g,ROW[{"damaged":"shadow.t1.damaged.jpg","destroyed":"shadow.t1.destroyed.jpg"}.get(state,"shadow.t1.jpg")],ox,oy,z)
    q=r["body"] if anim else r[state]; at(g,load(B+q[0]),ox,oy,q[1],q[2],z)
    if anim: f,x,y,w,h,n=r[anim[0]]; at(g,cell(B+f,anim[1],w,h),ox,oy,x,y,z)
# name: (file, cell w, cell h, column, anchor x, anchor y, walk rows, hold size, champion, px per game px)
MON={"t1":{"Pokey":("pokey-anim@2x.png",36,29,3,14,18,4,.30,0,2),"Fang":("fang-anim@2x.png",46,42,12,22,25,4,.44,0,2),"Gorgo":("ape_6-3d@2x.png",140,120,0,53,79,7,.92,1,2)},
     "c1":{"Pokey":("sprite.1.v1.png",24,21,3,8,14,1,.30,0,1),"Fang":("fang.png",34,31,3,16,19,1,.44,0,1),"Gorgo":("ape_6.png",140,120,0,46,80,7,.92,1,1)}}
def monster(g,look,name,x,y,z,step=0,hold=None,bar=True):
    f,w,h,c,ax,ay,rows,s,ch,px=MON[look][name]; r=ROW[look]; row=(step%rows)+(1 if ch and step else 0)
    im=load(M+f).crop((c*w*px,row*h*px,(c+1)*w*px,(row+1)*h*px))
    if px==1: im=im.resize((w*2,h*2),Image.LANCZOS)
    for part,dy in(("hold-back",11),("hold-front",28)):
        if part=="hold-front": at(g,im,x,y,-ax,-ay,z)
        if hold is not None: p,hx,hy,hw,hh,n=r[part]; at(g,cell(FX+p,hold,hw,hh),x,y+dy*s,hx,hy,z,s)
    if bar:
        bw,bh=(40,5) if ch else (18,3); bb=im.getchannel("A").point(lambda v:255 if v>150 else 0).getbbox(); top=y-ay+bb[1]/2; d=ImageDraw.Draw(g)
        q=lambda x0,y0,x1,y1,col:d.rectangle((round(x0*z),round(y0*z),round(x1*z)-1,round(y1*z)-1),fill=col)
        yy=top-(8 if ch else 5); q(x-bw/2,yy,x+bw/2,yy+bh,(107,22,22)); q(x-bw/2,yy,x+bw*.2,yy+bh,(255,210,74) if ch else (94,224,106))
STRIKE=[3,2,2,3,3,2,3,2]
def strike_cell(t):
    for k,n in enumerate(STRIKE):
        if t<n: return k
        t-=n
    return None
def hold_cell(t,length=120):
    """tick since the hit -> cell; None when over"""
    if t<0 or t>=length+12: return None
    if t<12: return t//2
    if t>=length: return 5-(t-length)//2
    return 6+(t-12)//6%4
def font(s): return ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",s)

def film():
    z=2; w,h=320,360; tmp=sys.argv[2]; os.makedirs(tmp,exist_ok=True); T=280; HIT=80
    bg=ground(w*2,h*2)
    paths={"Pokey":(-62,96,.42),"Fang":(66,78,.30),"Gorgo":(-6,152,.22)}
    for f in range(T*30//40):
        t=f*40/30; full=Image.new("RGB",(1280,720))
        for i,look in enumerate(("t1","c1")):
            g=bg.copy(); ox,oy=160,130
            k=strike_cell(int(t)-70) if t>=70 else None
            hc=hold_cell(int(t)-HIT); go=[(n,)+paths[n] for n in paths]
            m=t if t<HIT else HIT if t<HIT+132 else t-132
            tower(g,look,ox,oy,z,anim=("fire",k) if k is not None else ("anim",int(t)//4%24))
            for n,x,y,v in sorted(go,key=lambda q:q[2]):
                dd=(m-HIT)*v; held=HIT<=t<HIT+132
                monster(g,look,n,ox+x+dd,oy+y+dd*.5,z,step=0 if held else 1+int(t)//6,hold=hc)
            d=ImageDraw.Draw(g); d.text((320,26),"Modern" if i==0 else "Classic",font=font(28),fill=(240,234,210),anchor="mm",stroke_width=3,stroke_fill=(20,18,8))
            full.paste(g,(i*640,0))
        ImageDraw.Draw(full).line((640,0,640,720),fill=(20,18,8),width=4); full.save(f"{tmp}/{f:04d}.png")
    subprocess.run(["ffmpeg","-y","-loglevel","error","-framerate","30","-i",tmp+"/%04d.png","-an","-c:v","libx264","-crf","17","-pix_fmt","yuv420p","-movflags","+faststart",H+"/strangler-vine.mp4"],check=True)

def sheet():
    W=1800; S=Image.new("RGB",(W,3300),(236,232,222)); d=ImageDraw.Draw(S); t=lambda x,y,s,z,an="mm":d.text((x,y),s,font=font(z),fill=(35,30,25),anchor=an)
    t(W/2,46,"Strangler Vine: finished art",50); y=90
    def pan(x,y,w,h): p=ground(w,h,(x+y)%300); return p,(x,y)
    for i,look in enumerate(("t1","c1")):
        x=20+i*890; t(x+435,y+22,"Modern" if i==0 else "Classic",38); g,p=pan(x,y+50,870,440)
        for k,s in enumerate(("top","damaged","destroyed")): tower(g,look,52+k*97,85,3,s)
        S.paste(g,p)
        for k,s in enumerate(("Whole","Damaged","Destroyed")): t(x+156+k*291,y+518,s,30)
    y=665; t(W/2,y,"Idle: a slow sway",38); y+=30
    for look in("t1","c1"):
        g,p=pan(0,y,W,300)
        for k in range(8): tower(g,look,56+k*112.5,86,2,anim=("anim",k*3))
        S.paste(g,p); y+=304
    y+=30; t(W/2,y,"Strike: half a second, 8 pictures",38); y+=30
    for look in("t1","c1"):
        g,p=pan(0,y,W,300)
        for k in range(8): tower(g,look,56+k*112.5,86,2,anim=("fire",k))
        S.paste(g,p); y+=304
    y+=30; t(W/2,y,"Hold: grows in, squeezes, sinks back (twice game size)",38); y+=30
    for look in("t1","c1"):
        g,p=pan(0,y,W,280)
        for k,(n,x,c) in enumerate((("Pokey",40,0),("Pokey",85,2),("Pokey",130,4),("Pokey",175,6),("Fang",240,0),("Fang",300,2),("Fang",360,4),("Fang",420,6),("Gorgo",505,0),("Gorgo",612,2),("Gorgo",719,4),("Gorgo",830,6))): monster(g,look,n,x,80,2,hold=c)
        S.paste(g,p); y+=284
    y+=30; t(480,y,"Real game size",38); t(1380,y,"Icons",38); y+=30
    for i,look in enumerate(("t1","c1")):
        g,p=pan(20+i*465,y,455,230); tower(g,look,70,85,1,anim=("fire",4))
        for n,mx,my in(("Pokey",150,70),("Fang",215,100),("Gorgo",330,120)): monster(g,look,n,mx,my,1,hold=6)
        S.paste(g,p)
        for s,ix,iy in((180,1010+i*400,20),(64,1210+i*400,45),(40,1300+i*400,57)):
            ic=load(B+ROW[look]["icon"][0]).resize((s,s),Image.LANCZOS); S.paste(ic,(ix,y+iy),ic)
        t(1130+i*400,y+215,"Modern" if i==0 else "Classic",26)
    y+=245; S.crop((0,0,W,y)).save(H+"/strangler-vine-final.jpg",quality=93); print(y)
film() if sys.argv[1]=="film" else sheet()
