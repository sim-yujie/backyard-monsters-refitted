"""The owner's sheet: the three looks large, then between real Modern towers on the game's grass (real tile, shadows, offsets)."""
import glob, os, random
from PIL import Image, ImageChops, ImageDraw, ImageFont
H=os.path.dirname(os.path.abspath(__file__)); R=H+"/../.."; B=R+"/server/public/assets/buildings/"
def font(s):
    return ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",s)
LOOKS=[("harpoon-winch","A  Harpoon Winch"),("iron-maw","B  Iron Maw"),("collar-totem","C  Collar Totem")]
W=1800; sheet=Image.new("RGB",(W,1965),(236,232,222)); d=ImageDraw.Draw(sheet)
def text(x,y,t,s,anchor="mm"): d.text((x,y),t,font=font(s),fill=(35,30,25),anchor=anchor)
text(W/2,48,"Shackle Tower: pick a look",50)
for i,(n,l) in enumerate(LOOKS):
    im=Image.open(f"{H}/out/{n}.full.png"); cx=300+600*i
    d.rounded_rectangle((cx-285,95,cx+285,995),18,fill=(122,140,92))
    k=min(860/im.height,540/im.width); k=min(k,1.15); im=im.resize((round(im.width*k),round(im.height*k)),Image.LANCZOS)
    sheet.paste(im,(cx-im.width//2,975-im.height),im); text(cx,1033,l,42)

# (label, picture @2x, x offset, y offset, shadow, sx, sy); offsets from buildingArtTiers.ts, 1x px
T=[("Cannon","cannontower",-33,-33,-31,17),("A","harpoon-winch",),("Sniper","snipertower",-40,-75,-37,2),("B","iron-maw"),
   ("Tesla","lightningtower",-35,-85,-31,-1),("C","collar-totem"),("Laser","lasertower",-33,-76,-31,2)]
def strip(z):
    """The yard at z times game size: 900x240 game px, towers 128 px apart"""
    w,h=900*z,230*z; g=Image.new("RGB",(w,h),(90,120,50)); random.seed(4)
    # as YardGround.ts: each grass image tiled plainly, then blended over the first through soft noise
    for k,p in enumerate(q for q in sorted(glob.glob(R+"/server/public/assets/yardbg/grass/*.png")) if "isograss4" not in q):
        t=Image.open(p).convert("RGB"); t=t.resize((200*z,100*z),Image.LANCZOS); lay=Image.new("RGB",(w,h))
        for y in range(0,h,t.height):
            for x in range(0,w,t.width): lay.paste(t,(x,y))
        n=Image.new("L",(12,5)); n.putdata([random.choice((0,60,200)) for _ in range(60)])
        g.paste(lay,(0,0),n.resize((w,h),Image.BICUBIC) if k else None)
    for i,e in enumerate(T):
        ox,oy=66+128*i,150
        real=len(e)>2
        if real: im=Image.open(f"{B}{e[1]}/top.t2@2x.webp").convert("RGBA"); x,y=e[2],e[3]; sh=(e[1],e[4],e[5])
        else:
            im=Image.open(f"{H}/out/{e[1]}@2x.png"); x,y=-im.width/4,56-im.height/2; sh=("snipertower",-37,4)
        s=Image.open(f"{B}{sh[0]}/shadow.t2.jpg").convert("RGB"); s=s.resize((s.width*z,s.height*z),Image.LANCZOS)
        p=(round((ox+sh[1])*z),round((oy+sh[2])*z)); box=(*p,p[0]+s.width,p[1]+s.height)
        g.paste(ImageChops.multiply(g.crop(box),s),box)
        if z==1: im=im.resize((im.width//2,im.height//2),Image.LANCZOS)
        g.paste(im,(round((ox+x)*z),round((oy+y)*z)),im)
    return g
text(W/2,1098,"Beside the real towers, twice game size",38)
sheet.paste(strip(2),(0,1130))
for i,e in enumerate(T): text((66+128*i)*2,1618,e[0],38)
text(W/2,1680,"Real game size",38); sheet.paste(strip(1),(450,1712))
text(430,1830,"A, B and C stand\nbetween Cannon,\nSniper, Tesla, Laser",30,"rm")
sheet.save(H+"/shackle-tower-looks.jpg",quality=93); print(sheet.size)
