"""Extract real Inferno monster frames (Classic Flash sheet, Modern anim@4x) at one heading."""
from PIL import Image
import os, sys
A = os.path.join(os.path.dirname(__file__), '../../../server/public/assets/monsters')
# name: (flash file, fw, fh, modern file, mfw, mfh, cols)
SP = {
 'IC1 Spurtz':      ('spurtz.png', 24, 28, 'spurtz-anim@4x.png', 36, 42, 32),
 'IC2 Zagnoid':     ('zagnoid.png', 1933/30, 46, 'zagnoid-anim@4x.png', 76, 58, 30),
 'IC3 Malphus':     ('malphus.png', 51, 35, 'malphus-anim@4x.png', 63, 47, 30),
 'IC4 Valgos':      ('valgos.png', 55, 32, 'valgos-anim@4x.png', 67, 44, 30),
 'IC5 Balthazar':   ('balthazar.png', 56, 37, 'balthazar-anim@4x.png', 68, 65, 30),
 'IC6 Grokus':      ('grokus.v2.png', 57, 39, 'grokus-anim@4x.png', 68, 51, 30),
 'IC7 Sabnox':      ('sabnox.png', 42, 34, 'sabnox-anim@4x.png', 58, 48, 30),
 'IC8 King Wormzer':('wormzer.png', 58, 42, 'kingwormzer-anim@4x.png', 68, 56, 30),
}
def trim(im):
    bb = im.getchannel('A').getbbox()
    return im.crop(bb) if bb else im
def classic(name, col):
    f, fw, fh, *_ = SP[name]
    im = Image.open(os.path.join(A, f)).convert('RGBA')
    x = round(col * fw)
    return trim(im.crop((x, 0, round(x + fw), fh)))
def modern(name, col, scale=1):
    *_, mf, mw, mh, cols = SP[name]
    im = Image.open(os.path.join(A, mf)).convert('RGBA')
    c = im.crop((col*mw*4, 0, (col+1)*mw*4, mh*4))
    c = trim(c)
    if scale != 4:
        c = c.resize((max(1, round(c.width*scale/4)), max(1, round(c.height*scale/4))), Image.LANCZOS)
    return c
