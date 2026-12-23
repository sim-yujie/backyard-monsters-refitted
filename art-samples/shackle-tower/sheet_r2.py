"""The owner's round 2 sheet: three root towers large, on the game's Swamp ground beside the real towers and beside
the yard's trees and mushrooms, at real game size, and a rooted monster."""
import os, random
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFont
H=os.path.dirname(os.path.abspath(__file__)); R=H+"/../.."; A=R+"/server/public/assets/"; B=A+"buildings/"
def font(s): return ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",s)
LOOKS=[("bog-maw","A  Bog Maw"),("mangrove-stalker","B  Mangrove Stalker"),("strangler-vine","C  Strangler Vine")]
W=1800; HT=2730; sheet=Image.new("RGB",(W,HT),(236,232,222)); d=ImageDraw.Draw(sheet)
def text(x,y,t,s,anchor="mm"): d.text((x,y),t,font=font(s),fill=(35,30,25),anchor=anchor,align="center")

def octave(w,h,cw,ch,rnd):
    c,r=max(2,round(w/cw)),max(2,round(h/ch)); L=np.array([[rnd.random() for _ in range(c)] for _ in range(r)])
    fx,fy=np.arange(w)/w*c,np.arange(h)/h*r; i,j=fx.astype(int),fy.astype(int); s=lambda t:t*t*(3-2*t); tx,ty=s(fx-i)[None],s(fy-j)[:,None]
    at=lambda b,a:L[np.ix_(b%r,a%c)]
    return (at(j,i)*(1-tx)+at(j,i+1)*tx)*(1-ty)+(at(j+1,i)*(1-tx)+at(j+1,i+1)*tx)*ty
def swamp():
    """One 800 x 400 block at 2x, blended as YardGround.ts and groundNoise.ts do it."""
    out=None
    for k,ramp in enumerate((None,(.35,.6),None,(.45,.65))):
        t=Image.open(f"{A}yardbg/swamp/layer{k+1}@2x.webp").convert("RGB"); lay=np.tile(np.asarray(t).astype(float),(2,2,1))
        if out is None: out=lay; continue
        h,w=lay.shape[:2]; n=k+1; cw,ch=50*n*2,25*n*2
        v=octave(w,h,cw,ch,random.Random(n))*2/3+octave(w,h,cw/2,ch/2,random.Random(n*7+13))/3
        if ramp: v=np.clip((v-ramp[0])/(ramp[1]-ramp[0]),0,1); v=v*v*(3-2*v)
        out=out*(1-v[...,None])+lay*v[...,None]
    return Image.fromarray(out.round().astype("uint8"))
BLOCK=swamp()
def ground(w,h,oy=0):
    g=Image.new("RGB",(w,h))
    for y in range(-oy,h,BLOCK.height):
        for x in range(0,w,BLOCK.width): g.paste(BLOCK,(x,y))
    return g
def shade(g,s,x,y): box=(x,y,x+s.width,y+s.height); g.paste(ImageChops.multiply(g.crop(box),s),box)
REAL={"Cannon":("cannontower",-33,-33,-31,17),"Sniper":("snipertower",-40,-75,-37,2),"Tesla":("lightningtower",-35,-85,-31,-1),"Laser":("lasertower",-33,-76,-31,2)}
OURS={"A":"bog-maw","B":"mangrove-stalker","C":"strangler-vine"}
YARD={"Oak":"decorations/plants/oak-tree.modern@2x.webp","Mango tree":"decorations/plants/mango-tree.modern@2x.webp",
      "Maple":"decorations/autumn/autumn-maple.modern@2x.webp","Mushrooms":"mushrooms/modern-1@2x.webp"}
def strip(names,h,oy,off):
    """A row at 2x: 900 x h game px, 128 px apart, origin line oy"""
    g=ground(1800,h*2,off)
    for i,n in enumerate(names):
        ox=66+128*i
        if n in REAL: p,x,y,sx,sy=REAL[n]; im=Image.open(f"{B}{p}/top.t2@2x.webp"); s=(p,sx,sy)
        elif n in OURS: im=Image.open(f"{H}/out-r2/{OURS[n]}-r2@2x.png"); x,y=-im.width/4,56-im.height/2; s=("snipertower",-37,4)
        else:
            im=Image.open(B+YARD[n]); x,y=-im.width/4,50-im.height/2; s=None
            if n!="Mushrooms":  # the mushroom pictures carry their own shadow
                sh=Image.open((B+YARD[n]).replace("@2x.webp","-shadow.jpg")).convert("RGB"); sh=sh.resize((sh.width*2,sh.height*2),1); shade(g,sh,round((ox-12)*2),round((oy+50)*2)-sh.height+6)
        if s:
            sh=Image.open(f"{B}{s[0]}/shadow.t2.jpg").convert("RGB"); sh=sh.resize((sh.width*2,sh.height*2),1); shade(g,sh,round((ox+s[1])*2),round((oy+s[2])*2))
        im=im.convert("RGBA"); g.paste(im,(round((ox+x)*2),round((oy+y)*2)),im)
    return g

text(W/2,48,"Root Tower, round 2: pick a look",50)
for i,(n,l) in enumerate(LOOKS):
    im=Image.open(f"{H}/out-r2/{n}-r2.full.png"); cx=300+600*i
    p=ground(570,900,i*130); m=Image.new("L",p.size,0); ImageDraw.Draw(m).rounded_rectangle((0,0,569,899),18,fill=255); sheet.paste(p,(cx-285,95),m)
    k=min(850/im.height,535/im.width); im=im.resize((round(im.width*k),round(im.height*k)),1)
    sheet.paste(im,(cx-im.width//2,975-im.height),im); text(cx,1033,l,42)
y=1098
rows=[("Beside the real towers, twice game size",["Cannon","A","Sniper","B","Tesla","C","Laser"],225,150),
      ("Beside the yard's trees and mushrooms, twice game size",["Oak","A","Maple","B","Mushrooms","C","Mango tree"],205,138)]
for k,(t,names,h,oy) in enumerate(rows):
    text(W/2,y,t,38); s=strip(names,h,oy,k*300); sheet.paste(s,(0,y+32))
    if k==0: small=s.resize((900,h),1)
    for i,n in enumerate(names): text((66+128*i)*2,y+32+h*2+28,n,34)
    y+=32+h*2+98
text(480,y,"Real game size",38); sheet.paste(small,(30,y+40))
text(480,y+40+225+60,"All on the Swamp ground\nof the Brukkarg yards",34,"ma")
# the rooted monster: Fang's own picture between the two painted root pieces
text(1375,y,"A monster held by the roots",38); g=ground(790,HT-y-70,500); gw,gh=g.size
mon=Image.open(A+"monsters/C7-150.png").convert("RGBA"); mon=mon.resize((round(mon.width*3.1),round(mon.height*3.1)),1)
back=Image.open(H+"/out-r2/roots-back-r2.full.png"); back=back.resize((round(back.width*.74),round(back.height*.74)),1)
front=Image.open(H+"/out-r2/roots-front-r2.full.png"); front=front.resize((round(front.width*.52),round(front.height*.52)),1)
fx,fy=gw//2,gh-75
g.paste(back,(fx-back.width//2,fy-75-back.height),back); g.paste(mon,(fx-mon.width//2+5,fy-0-mon.height),mon); g.paste(front,(fx-front.width//2-5,fy-front.height+62),front)
sheet.paste(g,(980,y+40))
sheet.save(H+"/shackle-tower-looks-r2.jpg",quality=93); print(sheet.size,y,g.size)
