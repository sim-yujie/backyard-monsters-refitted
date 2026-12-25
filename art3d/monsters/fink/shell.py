"""Fink's shell: a low dome under broad winding folds (`folds.py`, grown from the portrait's own), tinted with the portrait's unrolled paint
(`unroll.py`). The collar closes round the neck."""
from pathlib import Path
import numpy as np
from numpy import pi, sin, cos
import flesh
from common import part
from flesh import xyz, wash
import sculpt
from sculpt import sat, grid, curve, sweep, tint

_data = np.load(Path(__file__).parent/"paint/shell.npz")
RGB = _data["rgb"]/255/4
_folds = np.load(Path(__file__).parent/"paint/folds.npz")
FOLD, HALF = _folds["fold"]/65535, float(_folds["half"])


def winding(x, y):
    """The fold map at a point of its plan, in battle units. It repeats without a seam."""
    n = len(FOLD)
    u, v = (np.asarray(q)/(2*HALF)*n % n for q in (x, y))
    i, j = v.astype(int) % n, u.astype(int) % n
    p, q = v-np.floor(v), u-np.floor(u)
    k, m = (i+1) % n, (j+1) % n
    return (1-p)*((1-q)*FOLD[i, j]+q*FOLD[i, m])+p*((1-q)*FOLD[k, j]+q*FOLD[k, m])


def sample(field, c, turn):
    """Bilinear look-up: c 0..1 from the hole to the rim, turn 0..pi from front to back."""
    h, w = field.shape[:2]
    y, x = sat(c)*(h-1.001), sat(turn/pi)*(w-1.001)
    i, j = y.astype(int), x.astype(int)
    u, v = y-i, x-j
    if field.ndim == 3:
        u, v = u[..., None], v[..., None]
    return (1-u)*((1-v)*field[i, j]+v*field[i, j+1])+u*((1-v)*field[i+1, j]+v*field[i+1, j+1])


def material():
    p = flesh.Pigment("Shell", .42, .27)
    rest = p.node("Attribute", {}, "Vector", attribute_name="rest")
    grain = p.node("TexNoise", {"Vector": rest, "Scale": 26, "Detail": 3})
    cloud = p.node("TexNoise", {"Vector": rest, "Scale": 5, "Detail": 2})
    color = p.mix((*tint("8f6c2c"), 1), (*tint("c9a65a"), 1), p.field("light"))
    color = p.mix(color, p.node("Attribute", {}, "Color", attribute_name="paint"), p.field("painted"))
    color = p.mix(color, p.ramp(cloud, .25, .78, .84, 1.14), 1, "MULTIPLY")
    height = flesh.math_node(p, "ADD", p.field("relief"), p.ramp(grain, .23, .77, -.08, .08))
    color = flesh.relief(p, color, height, tint("4a2118"), tint("d9b868"), amount=.5, rough=.43, bump=.006)
    color = p.mix(color, (*tint("3a1714"), 1), p.field("shade"))
    occlusion = p.node("AmbientOcclusion", {"Distance": 1.3}, "AO", samples=6)
    color = p.mix(color, p.ramp(occlusion, .15, .9, .42, 1), 1, "MULTIPLY")
    return p.finish(color)


def carapace(body):
    shell = material()
    t, a = grid(560, 1200)
    f, z, radius = curve([(0, -.8, .63), (0, 1.3, .76), (0, 3.76, .85),
                          (0, 4.53, .84), (0, 4.93, .92), (0, 4.97, 1.03),
                          (.065, 4.86, 1), (.178, 5.24, 1), (.32, 5.36, 1),
                          (.47, 5.2, 1), (.62, 4.76, 1), (.76, 4.08, 1),
                          (.842, 3.5, 1), (.923, 2.72, 1), (.964, 2.22, 1),
                          (1.006, 2.45, 1), (1.047, 1.93, 1), (1.012, 1.43, 1),
                          (.94, 1.19, 1), (.863, .03, 1), (.698, -1.18, 1),
                          (.5, -2.07, 1), (.22, -2.48, 1), (0, -2.5, 0)],
                         t[:, 0]).T[:, :, None]
    seam = t*23
    arc = np.arctan2(sin(a), cos(a))
    other = arc < 0
    turn = abs(arc)
    # The unseen half: the same folds, pushed along and across by a slow wave.
    chart = f/1.035
    turn = turn+np.where(other, sin(turn)*(.17*sin(2.3*turn+.6)+.05*sin(7*chart+2*turn)), 0)
    chart = np.where(other, chart+.05*sin(3*turn+1)*sin(pi*sat(chart)), chart)
    plan = 3.2-4.55*f+(2.95+6.37*f)*cos(a), (3.3+6.34*f)*sin(a)
    calm = part("calm", 0)                                      # battle sheets: fewer, shallower, paler folds
    back = winding(*(p*(1-.45*calm) for p in plan))                                       # 0 in a valley, 1 on a fold's back
    # Each fold is a round roll: steep into the valley, broad on top.
    roll = np.sqrt(1-(1-back)**2)
    uneven = .8+.45*winding(plan[1]*.45+3, plan[0]*.45-2)       # some folds fat and high, some low
    fold = (roll-.62)*uneven*(1-.6*calm)
    # Colour: ochre on the backs, red-brown in the valleys, and the painter's own shifts of hue over it.
    ochre, deep = np.array(tint("a5823a")), np.array(tint("4d1a10"))
    tone = 1-(1-roll)*(1-.7*calm)
    k = (tone**2)[..., None]
    paint = .62*(deep+(ochre-deep)*k)+.38*sample(RGB, chart, turn)*(.3+.75*k)
    on = sat((seam-5.5)*1.6)*sat((16.6-seam)*.9)
    rim, lip = wash(seam-15.5, 1.1), wash(seam-4.45, 1.3)
    knob = .55*cos(23*a+.73*sin(8*a))+.3*sin(37*a-.8)+.26*sin(14*a)
    ring = .5*cos(17*a+1.1*sin(5*a))+.35*cos(29*a+sin(3*a))
    swell = .33*sin(8*a+.33)+.23*cos(13*a+f)
    mouth = sat(22-seam)*(1-f)*(.09*sin(7*a)+.06*sin(13*a)+.09*lip*ring)
    edge = f*(swell+rim*(.3+.3*knob))+.75*f**3*fold*on
    x = 3.2-4.55*f+(2.95*radius+6.37*f+mouth+edge)*cos(a)
    y = (3.3*radius+6.34*f+mouth+edge)*sin(a)
    outer = sat((seam-6)/5)*sat((22-seam)/4)
    z = z-1.18*cos(a)*(1-f)*sat(23-seam)+outer*swell*.3+.34*rim*(1+.8*knob)+.12*lip*ring
    z -= .71*sat(seam-6)*sat((20-seam)/6)
    # A saddle of broad lumps under the folds, then the folds.
    broad = .3*sin(5*f*pi+2*cos(2*a))*sin(3*a+.7)+.2*cos(4*a-6*f)
    z += on*(.3*broad+1.05*fold+.1)+.42*lip
    belt = wash(seam-19.18, .25)+.66*wash(seam-19.86, .18)
    x += .28*belt*cos(a)
    y += .28*belt*sin(a)
    inside = sat((4.2-seam)*1.1)
    shade = inside+.95*sat((seam-16.6)*.45)*(.72+.28*sin(4*seam))+.6*wash(seam-5.75, .4)+.5*wash(seam-17.6, .5)
    light = .75*lip*(.75+.25*ring)+.55*rim+.2*belt
    points = xyz(x, y, z)
    # The hole swallows the chart: paint only the top, so the lip and skirt take the plain shell colour.
    body.patch("Mantle", shell, points, reverse=True, shade=sat(shade)*(1-.9*on)+on*.75*(1-tone), light=sat(light),
               relief=on*fold*.8+.5*(lip*ring+rim*knob*(1-on))+.46*belt, paint=paint, painted=on)

    def thorn(t, a, seed):
        ridge = .2*cos(4*a+seed+t)+.2*cos(7*a-2*t)
        return 1+.05*ridge, 0, .05+.9*t**1.3, .8*wash(t, .3), ridge*.6

    row = lambda s: round(s/23*559)
    def horns(name, count, level, sizes, lift, seed0):
        for i in range(count):
            k = int((i+.31*sin(4.1*i+seed0))*1200/count) % 1200
            p = points[row(level), k]
            d = xyz(cos(a[0, k]), sin(a[0, k]), 0)
            side = xyz(-sin(a[0, k]), cos(a[0, k]), 0)
            h = sizes[0]+sizes[1]*sin(4.3*i+seed0)
            lean = .22*sin(2.9*i+seed0)
            # Short, wide at the foot, with a rounded tip.
            path = [(*(p+h*(q*((1-lift)*d+lift*xyz(0, 0, 1))+lean*q*q*side+bend*xyz(0, 0, 1))), r*h)
                    for q, bend, r in [(-.3, 0, .3), (0, .0, .45), (.36, .05, .33), (.74, .14, .19), (1.06, .25, .085), (1.12, .27, .004)]]
            sweep(body, f"{name}{i}", shell, path, rows=48, cols=28, seed=i, profile=thorn)

    horns("Thorn", 24, 14.9, (1.05, .3), .5, 0)
    horns("Crest", 7, 13.4, (1.0, .25), .8, 2)
