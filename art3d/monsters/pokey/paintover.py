"""Run once: turns the Locker portrait into paint, alpha and height for the hide, and a seamless tile for the sides and back (paint/)."""
import sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd

here = Path(__file__).parent
CX, CY, R, UP = 590, 365, 300, 3
img = Image.open(here.parent/"refs/C1/portrait.png").convert("RGB")
img = img.resize((img.width*UP, img.height*UP), Image.Resampling.LANCZOS)
a = np.asarray(img, float)/255
a = nd.gaussian_filter(a, (1.2, 1.2, 0))                      # hide the picture's own compression blocks
h, s, v = np.moveaxis(np.asarray(Image.fromarray((np.clip(a, 0, 1)*255).astype("u1")).convert("HSV"), float)/255, -1, 0)
yy, xx = np.mgrid[:a.shape[0], :a.shape[1]]
rad = np.hypot(xx/UP-CX, yy/UP-CY)/R
hue = h*360
blue = (hue > 195) & (hue < 235) & (s > .35)
horn = (hue > 265) & (hue < 328) & (s < .62) & (v < .85) | (rad > 1.0) & (s > .2) & (hue > 250)
ivory = (s < .33) & (rad < .95) & (v > .3)
hide = ((hue > 325) | (hue < 12)) & (s > .42) & (v > .28) & (rad < .97)
sockets = nd.binary_dilation(nd.binary_opening(blue & (rad < 1), iterations=4), iterations=16*UP//2)
for x, y in ((462, 294), (633, 300)):                          # the red irises would pass for hide
    sockets |= np.hypot(xx/UP-x, yy/UP-y) < 42
hide &= ~sockets
mouth = (yy/UP > 340) & (yy/UP < 540)
other = nd.binary_dilation(nd.binary_opening(ivory & mouth, iterations=9), iterations=36)
other |= nd.binary_dilation(nd.binary_opening(horn & (rad > .88), iterations=5), iterations=12)
# The small painted spikes on the brow: root centre, half-width and tip, in portrait pixels.
for x, y, r, tx, ty in [(497, 122, 24, 494, 92), (641, 128, 22, 650, 98), (408, 160, 32, 385, 118), (757, 160, 28, 775, 122),
                        (576, 85, 58, 576, 0), (716, 100, 55, 770, 25), (815, 545, 48, 875, 590), (498, 640, 48, 488, 720), (680, 640, 42, 715, 700)]:
    for t in np.linspace(0, 1, 12):
        other |= np.hypot(xx/UP-(x+(tx-x)*t), yy/UP-(y+(ty-y)*t)) < (r+4)*(1-t)+3
hide &= ~other
out = here/"paint"
out.mkdir(exist_ok=True)
lin = lambda c: np.where(c < .04045, c/12.92, ((c+.055)/1.055)**2.4)
srgb = lambda c: np.where(c < .0031308, c*12.92, 1.055*np.clip(c, 0, None)**(1/2.4)-.055)


def blur(x, m, sg):
    w = nd.gaussian_filter(m.astype(float), sg)+1e-4
    return (nd.gaussian_filter(x*m[..., None], (sg, sg, 0)))/w[..., None]


def texture(name, mask, delight, sigma):
    """Paint with its even light taken out, fading to nothing (alpha) where the picture shows something else."""
    holes = nd.label(~mask)
    size = np.bincount(holes[0].ravel())
    mask = (mask | (size < 5000)[holes[0]]) & ~other & ~sockets      # brow highlights belong to the hide
    mask = nd.binary_opening(mask, iterations=5)
    alpha = np.clip((nd.distance_transform_edt(mask)-4)/22, 0, 1)
    alpha = alpha*alpha*(3-2*alpha)
    full = lin(a)
    # Where the picture shows a tooth, spike or eye, spread the hide around it inward, near first, then ever wider.
    fill, need = np.zeros_like(full), np.ones(mask.shape)[..., None]
    for sg in (8, 16, 32, 64, 128, 256):
        w = nd.gaussian_filter(mask.astype(float), sg)[..., None]
        part = nd.gaussian_filter(full*mask[..., None], (sg, sg, 0))/np.maximum(w, 1e-6)
        take = np.clip(w*4-.15, 0, 1)*need
        fill += part*take
        need = need-take
    fill += part*need
    full = fill+(full-fill)*alpha[..., None]
    lum = full @ [.3, .59, .11]
    low = np.maximum(nd.gaussian_filter(lum, sigma), .01)
    flat = full*np.minimum((lum[mask].mean()/low)**delight, 2)[..., None]
    rgba = np.clip(srgb(flat), 0, 1)
    Image.fromarray((rgba*255).astype("u1")).save(out/f"paint-{name}.png")
    Image.fromarray((alpha*255).astype("u1")).save(out/f"alpha-{name}.png")
    band = np.log(lum+.01)
    height = nd.gaussian_filter(band, 2)-nd.gaussian_filter(band, 26)
    Image.fromarray((np.clip(.5+height*.45*alpha, 0, 1)*255).astype("u1")).save(out/f"height-{name}.png")
    return mask, full, lum


mask, full, lum = texture("hide", hide, .45, 60)


# The sides and back: overlap random real patches of the painted hide, detail only, seamless.
detail = full/np.maximum(nd.gaussian_filter(full, (34, 34, 0)), .004)
rng = np.random.default_rng(3)
P, T = 132, 1056
ok = nd.binary_erosion(mask, structure=np.ones((3, 3)), iterations=P//2-6)
busy = nd.uniform_filter(np.abs(np.log(lum+.01)-nd.gaussian_filter(np.log(lum+.01), 20)), P)
ok &= busy < np.quantile(busy[ok], .45)                       # calm hide only, no folds
spots = np.argwhere(ok)
print("patch centres", len(spots))
acc, wt = np.zeros((T, T, 3)), np.zeros((T, T, 1))
w = np.clip(1.25-np.hypot(*np.mgrid[-1:1:P*1j, -1:1:P*1j]), 0, 1)[..., None]**3
if len(spots):
    for gy in range(0, T, P//2):
        for gx in range(0, T, P//2):
            cy, cx = spots[rng.integers(len(spots))]
            q = np.rot90(detail[cy-P//2:cy+P//2, cx-P//2:cx+P//2], rng.integers(4))
            ys, xs = (np.arange(P)+gy) % T, (np.arange(P)+gx) % T
            acc[np.ix_(ys, xs)] += q*w; wt[np.ix_(ys, xs)] += w
    tile = acc/wt
    tile = 1+(tile-tile.mean((0, 1)))*1.7                     # averaging softens, so lift it again
    Image.fromarray((np.clip(tile*.5, 0, 1)*255).astype("u1")).save(out/"tile.png")
