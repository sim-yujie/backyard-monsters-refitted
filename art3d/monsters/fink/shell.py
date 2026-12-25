"""Fink's shell: the painted folds of the portrait, unrolled (`unroll.py`), raised as real relief and laid on as colour. The portrait shows
one half; the other half is the same chart, bent a little so the two sides are not twins."""
from pathlib import Path
import numpy as np
from numpy import pi, sin, cos
import flesh
from flesh import xyz, wash
import sculpt
from sculpt import sat, grid, curve, sweep, tint

_data = np.load(Path(__file__).parent/"paint/shell.npz")
RGB, HEIGHT = _data["rgb"]/255/4, _data["height"]/127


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
    p = flesh.Pigment("Shell", .34, .36)
    rest = p.node("Attribute", {}, "Vector", attribute_name="rest")
    grain = p.node("TexNoise", {"Vector": rest, "Scale": 26, "Detail": 3})
    cloud = p.node("TexNoise", {"Vector": rest, "Scale": 5, "Detail": 2})
    color = p.mix((*tint("9c7a2c"), 1), (*tint("e3bd63"), 1), p.field("light"))
    color = p.mix(color, p.node("Attribute", {}, "Color", attribute_name="paint"), p.field("painted"))
    color = p.mix(color, p.ramp(cloud, .25, .78, .86, 1.12), 1, "MULTIPLY")
    height = flesh.math_node(p, "ADD", p.field("relief"), p.ramp(grain, .23, .77, -.1, .1))
    color = flesh.relief(p, color, height, tint("35121b"), tint("f0cf7a"), amount=.72, rough=.35, bump=.007)
    color = p.mix(color, (*tint("2b0f16"), 1), p.field("shade"))
    occlusion = p.node("AmbientOcclusion", {"Distance": 1.3}, "AO", samples=6)
    color = p.mix(color, p.ramp(occlusion, .15, .9, .3, 1), 1, "MULTIPLY")
    return p.finish(color)


def carapace(body):
    shell = material()
    t, a = grid(560, 1200)
    f, z, radius = curve([(0, -.8, .63), (0, 1.3, .76), (0, 3.76, .85),
                          (0, 4.53, .84), (0, 4.93, .92), (0, 4.97, 1.03),
                          (.065, 4.72, 1), (.178, 4.8, 1), (.32, 4.7, 1),
                          (.47, 4.5, 1), (.62, 4.16, 1), (.76, 3.68, 1),
                          (.842, 3.24, 1), (.923, 2.62, 1), (.964, 2.2, 1),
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
    fold = sample(HEIGHT, chart, turn)
    paint = sample(RGB, chart, turn)
    on = sat((seam-5.5)*1.6)*sat((16.6-seam)*.9)
    rim, lip = wash(seam-15.5, 1.1), wash(seam-4.45, 1.3)
    knob = .55*cos(23*a+.73*sin(8*a))+.3*sin(37*a-.8)+.26*sin(14*a)
    ring = .5*cos(17*a+1.1*sin(5*a))+.35*cos(29*a+sin(3*a))
    swell = .33*sin(8*a+.33)+.23*cos(13*a+f)
    mouth = sat(22-seam)*(1-f)*(.09*sin(7*a)+.06*sin(13*a)+.09*lip*ring)
    edge = f*(swell+rim*(.18*knob+.2*fold*on))
    x = 3.2-4.55*f+(3.46*radius+5.86*f+mouth+edge)*cos(a)
    y = (3.9*radius+5.74*f+mouth+edge)*sin(a)
    outer = sat((seam-6)/5)*sat((22-seam)/4)
    z = z-1.18*cos(a)*(1-f)*sat(23-seam)+outer*swell*.3+.13*rim*knob+.12*lip*ring
    z -= .71*sat(seam-6)*sat((20-seam)/6)
    # A saddle of broad lumps under the folds, then the folds.
    broad = .3*sin(5*f*pi+2*cos(2*a))*sin(3*a+.7)+.2*cos(4*a-6*f)
    z += on*(.36*broad+.44*fold+.05)+.32*lip
    belt = wash(seam-19.18, .25)+.66*wash(seam-19.86, .18)
    x += .28*belt*cos(a)
    y += .28*belt*sin(a)
    inside = sat((4.2-seam)*1.1)
    shade = inside+.95*sat((seam-16.6)*.45)*(.72+.28*sin(4*seam))+.6*wash(seam-5.75, .4)+.5*wash(seam-17.6, .5)
    light = .75*lip*(.75+.25*ring)+.55*rim+.2*belt
    points = xyz(x, y, z)
    # The hole swallows the chart: paint only the top, so the lip and skirt take the plain shell colour.
    body.patch("Mantle", shell, points, reverse=True, shade=sat(shade)*(1-.9*on), light=sat(light),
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
            out, up = 1-lift, lift
            lean = .3*sin(2.9*i+seed0)
            path = [(*(p+h*(q*(out*d+up*xyz(0, 0, 1))+lean*q*q*side+bend*xyz(0, 0, 1))), r*h)
                    for q, bend, r in [(-.35, 0, .5), (0, .0, .43), (.35, .05, .27), (.75, .17, .12), (1.12, .36, .006)]]
            sweep(body, f"{name}{i}", shell, path, rows=40, cols=28, seed=i, profile=thorn)

    horns("Thorn", 21, 15.6, (.95, .38), .42, 0)
    horns("Crest", 9, 13.2, (1.25, .4), .72, 2)
