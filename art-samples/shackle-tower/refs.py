"""Reference sheets from the game's own art: refs/ref-towers.png, refs/ref-brukkarg.png"""
import os
from PIL import Image
H=os.path.dirname(os.path.abspath(__file__)); R=os.path.join(H,"../..")
B=R+"/server/public/assets/buildings/"
def tow(l,out,cols,z=2):
    ims=[Image.open(B+p).convert("RGBA") for p in l]
    ims=[i.resize((i.width*z,i.height*z),Image.LANCZOS) for i in ims]
    cw=max(i.width for i in ims)+40; ch=max(i.height for i in ims)+40; rows=-(-len(ims)//cols)
    s=Image.new("RGB",(cw*cols,ch*rows),(128,128,128))
    for k,i in enumerate(ims): s.paste(i,(k%cols*cw+(cw-i.width)//2,k//cols*ch+ch-20-i.height),i)
    s.save(H+"/refs/"+out); print(out,s.size)
tow([f"{t}/top.t2@2x.webp" for t in("cannontower","snipertower","lightningtower","lasertower")]+["spurtztower/top.t1@2x.webp","icannontower/top.t2@2x.webp"],"ref-towers.png",6)
p=Image.open(R+"/web/public/tribes/brukkarg-modern.webp").convert("RGBA"); b=Image.open(R+"/web/public/events/brukwar-banner.jpg")
s=Image.new("RGB",(1200,920),(128,128,128)); s.paste(b,(0,0)); s.paste(p,(0,310),p)
q=Image.open(R+"/web/public/tribes/brukkarg-classic.webp").convert("RGBA").resize((560,570)); s.paste(q,(620,330),q); s.save(H+"/refs/ref-brukkarg.png")
tow([f"decorations/plants/{t}.modern@2x.webp" for t in("oak-tree","mango-tree")]+["decorations/autumn/autumn-maple.modern@2x.webp","mushrooms/modern-1@2x.webp"],"ref-not-these.png",4)
