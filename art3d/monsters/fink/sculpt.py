"""Fink surfaces in local battle units. X forward, Y across, Z up."""
from math import pi, tau
import numpy as np
from numpy import sin, cos, exp, sqrt
from mathutils import Vector
import flesh
from common import part
from flesh import xyz, wash, stroke, vein, wrinkle


def sat(v):
    return np.clip(v, 0, 1)


def tint(code):
    return tuple((x/255)**2.2 for x in bytes.fromhex(code))


def glaze(name, mid, dark, high, rough=.38, spec=.26, accent=None, mottle=1):
    p = flesh.Pigment(name, rough, spec)
    rest = p.node("Attribute", {}, "Vector", attribute_name="rest")
    cloud = p.node("TexNoise", {"Vector": rest, "Scale": 6, "Detail": 2})
    grain = p.node("TexNoise", {"Vector": rest, "Scale": 31, "Detail": 2})
    height = flesh.math_node(p, "ADD", p.field("relief"), p.ramp(grain, .23, .77, -.121, .121))
    base = (*tint(mid), 1)
    if accent:                                                  # a second hue in broad, soft clouds
        wide = p.node("TexNoise", {"Vector": rest, "Scale": 2.6, "Detail": 1})
        base = p.mix(base, (*tint(accent), 1), p.ramp(wide, .42, .62))
    color = p.mix(base, (*tint(high), 1), p.field("light"))
    color = p.mix(color, p.ramp(cloud, .23, .79, 1-.19*mottle, 1+.16*mottle), 1, "MULTIPLY")
    color = flesh.relief(p, color, height, tint(dark), tint(high),
                         amount=.67, rough=rough, bump=.007)
    color = p.mix(color, (*tint(dark), 1), p.field("shade"))
    occlusion = p.node("AmbientOcclusion", {"Distance": 1.57}, "AO", samples=5)
    color = p.mix(color, p.ramp(occlusion, .19, .98, .19, 1), 1, "MULTIPLY")
    edge = p.node("LayerWeight", {}, "Facing")
    shadow = .68 if name == "Skin" else .88
    return p.finish(p.mix(color, (*tint(dark), 1), p.ramp(edge, .05, .72, 0, shadow)))


def palette():
    global skin, chitin, blade, neck, pink, throat, eye, ivory
    skin = glaze("Skin", "8f6d2a", "38141b", "d8bb68", .43, .24, "80632a", .35)
    global claw
    chitin = glaze("Chitin", "14472a", "050c18", "a5cc52", .27, .5, "125048")
    claw = glaze("Chitin.Talon", "2c4420", "060e10", "b6c77a", .28, .45, "1b3a2c")
    blade = glaze("Blade", "13627c", "1a1240", "8cf2dc", .25, .5, "14527c")
    neck = glaze("Neck", "86692f", "3d1230", "d2b56a", .42, .26, "7a5530")
    global gill
    gill = glaze("Skin.Fan", "ed3575", "750c32", "ffafba", .36)
    pink = glaze("Skin.Gill", "c75070", "420928", "ffadb0", .31)
    throat = flesh.socket("Skin.Throat", (.012, .001, .009))
    eye = flesh.Pigment("Skin.Eye", .21, .098)
    color = eye.mix((.016, .0006, .031, 1), (.102, .007, .176, 1), eye.field("reflection"))
    eye = eye.finish(eye.mix(color, (1.5, 1.21, 1.68, 1), eye.field("glint")))
    ivory = flesh.ivory("Skin.Enamel")
    tree = ivory.node_tree
    base = tree.nodes["Principled BSDF"].inputs["Base Color"]
    _, mix = flesh._brushes(tree)
    tree.links.new(mix(base.links[0].from_socket,(1.12,.99,.68,1),1,"MULTIPLY"),base)


class Part(flesh.Surface):
    """Freeze material coordinates on the first pose, including moving appendages."""
    def patch(self, name, mat, points, **fields):
        if name not in self.parts:
            low, high = points.min((0, 1)), points.max((0, 1))
            fields["rest"] = (2*points-low-high)/max(high-low)
        return super().patch(name, mat, points, **fields)


def grid(rows, cols):
    return np.linspace(0, 1, rows)[:, None], tau*np.arange(cols)[None, :]/cols


def curve(path, t):
    """Cubic interpolant, with one row per longitudinal station."""
    p = np.array(path)
    w = t*(len(path)-1)
    j = np.minimum(w.astype(int), len(path)-2)
    u = (w-j)[:, None]
    p = np.vstack((2*p[0]-p[1], p, 2*p[-1]-p[-2]))
    a, b, c, d = (p[j+k] for k in range(4))
    return b+.5*u*(c-a+u*(2*a-5*b+4*c-d+u*(3*(b-c)+d-a)))


def unit(v):
    return v/np.maximum(1e-8, np.linalg.norm(v, axis=-1, keepdims=True))


def sweep(part, name, mat, path, axis=(0, 1, 0), rows=61, cols=40, flat=1,
          profile=None, seed=0):
    """Carry a ribbed cross section around bends without spinning the stroke."""
    t, a = grid(rows, cols)
    line = curve(path, t[:, 0])
    spine = line[:, :3]
    tangent = unit(np.gradient(spine, axis=0))
    u = np.empty_like(spine)
    side = np.array(axis, dtype=float)
    if abs(side @ tangent[0]) > .99:
        side = np.eye(3)[np.argmin(abs(tangent[0]))]
    for j, d in enumerate(tangent):
        side = side-d*(side @ d)
        side /= max(1e-8, np.linalg.norm(side))
        u[j] = side
    v = np.cross(tangent, u)
    r = np.maximum(.002, line[:, 3:4])
    wobble = .032*sin(3*a+seed+4*t)+.023*cos(5*a+2*t)+.014*sin(4*a-11*t+seed)
    scale, slide, light, shade, relief = profile(t, a, seed) if profile else (1, 0, 0, 0, 0)
    radial = (flat*cos(a)[..., None]*u[:, None]+sin(a)[..., None]*v[:, None])
    pts = spine[:, None]+(r*scale*(1+wobble))[..., None]*radial
    pts += np.asarray(slide)[..., None]*tangent[:, None]
    part.patch(name, mat, pts, relief=np.asarray(relief+wobble*1.4),
               light=sat(light), shade=sat(shade))
    return line


def skull(u, z, offset):
    """Continuous face chart. Gather the chin forward under the wide brow."""
    a = u/4.46
    cap = sqrt(sat(1-(np.maximum(z-1.38, 0)/1.69)**2))
    jaw = sqrt(sat(1-(np.minimum(z+.98, 0)/3.03)**2))
    width = 4.47-1.03*wash(z+1.71, .91)-2.11*sat((-z-.31)/2.55)
    chin = sat((.21-z)/3.36)
    radius = cap*jaw
    return xyz((3.21*radius+offset)*cos(a)+1.47*chin**2-.48+.45*chin,
               (width*radius+offset)*sin(a), z)


def mask(head, blink):
    t, a = grid(291, 672)
    z = -4.01+7.08*t
    u = (a-pi)*4.46
    h = abs(u)
    # Temple lobes descend in a row behind the small eye.
    lobe = wash(z+.045-.074*cos(h*3), .62)*sat((h-3.5)*2)
    gather = abs(sin(h*1.75+.6*sin(h*1.3+1)+z*.45))**.55         # broad, soft lobes, not a fringe
    gather = gather*(.78+.22*cos(h*2.3+u*.4))
    height = lobe*(-.3+.66*gather)+.08*sin(2*u+.32)*wash(z-2.36, .65)*sat((13.6-h)/3)
    relief = lobe*(gather-.61)
    shade = .27*sat(-z)+.64*lobe*(1-gather)
    light = .31*wash(z-2.25, .52)+.76*lobe*gather
    # Loose, lumpy folds on the crown and down the back of the skull, as on the portrait's temples.
    import shell
    flat = skull(u, z, 0)
    crown = sat((z-1.1)/1.1)
    lump = (1-crown)*shell.winding(u*2*26/28.02, z*1.5+4)+crown*shell.winding(flat[..., 0]*1.4+6, flat[..., 1]*1.4-5)
    lump = np.sqrt(1-(1-lump)**2)
    hind = sat((h-4.9)/1.3)
    zone = np.maximum(hind, .55*sat((z-2.45)/.45))*(1-lobe)*sat((z+1.2)*1.5)
    height += zone*(.6*lump-.36)
    relief += zone*(lump-.5)*1.1
    shade += zone*.7*(1-lump)
    light += zone*.3*lump
    for s in (-1, 1):
        for temple, (cx, cz, rx, rz) in enumerate([(1.64, 1.09, 1.123, .827),
                                                   (4.14, 1.48, .753, .556)]):
            def contour(x, y):
                j = (s*x-cx)/rx
                k = (y-cz-.09*j+.082*j*j)/rz
                return j, k
            j, k = contour(u, z)
            d = np.hypot(j, (k+.23*blink)/(1-.955*blink))
            wide = np.hypot(j, k)
            upper = sat(.5+k*2)
            scale = .69 if temple else 1
            bank = wash(wide-1.47, .51)
            fold = wash(d-1.128, .142)
            dark = sat((1.109-d)*10)
            height += scale*(.14*bank+.225*fold-.3*dark+.23*upper*bank)
            height += .66*blink*wash(wide, 1.15)
            shade = np.maximum(shade, dark+.87*wash(d-1.31, .115))
            light += .58*fold+.27*bank*upper
            bag = (k+1.69-.46*j*j+.09*j)
            if not temple:
                field = (wrinkle(bag, .112)+.71*wrinkle(bag+.39-.07*j, .092))*wash(j, .83)
                height += .122*field
                shade += .43*wash(bag, .129)*wash(j,.86)
                for i in range(3):
                    track = stroke(u,z, (s*2.52,.81-.13*i),(s*(3.41+.093*i),.76-.36*i),
                                   .045, bow=-.087*s, wave=.013, phase=s*i)
                    height += .042*track
                    relief += .45*track
                relief += .82*field
            # A shallow violet dome shares the face chart, falling behind the lid.
            if f"Eye{s}{temple}" not in head.parts:
                r, angle = grid(59, 144)
                ex = 1.22*r*cos(angle)
                ez = 1.22*r*sin(angle)
                x = s*(cx+rx*ex)
                y = cz+rz*ez+.09*ex-.082*ex*ex
                reflex = .74*wash(ez+.63, .17)*wash(ex, .77)+.36*wash(ex-.63, .22)*wash(ez, .61)
                spot = wash(np.hypot(s*ex+.39, ez-.34), .151)+.33*wash(np.hypot(s*ex-.03, ez-.42), .076)
                head.patch(f"Eye{s}{temple}", eye, skull(x, y, scale*(.43-.49*(1.22*r)**2)),
                           reverse=s>0, reflection=reflex, glint=spot)
    arch = z-2.33+.47*wash(u,.93)+.13*sin(2.1*h+.7)
    brow = wash(arch,.42)*wash(u,4.75)
    crease = wash(arch-.46,.192)*wash(u,3.38)
    height += .61*brow-.083*crease
    shade += .66*crease
    light += .43*brow+.32*wash(z-2.96,.22)
    bridge = wash(u, .61)
    for i in range(4):
        line = z-.3-.305*i+.13*u*u-.03*sin(4*u+i)
        field = bridge*wrinkle(line, .069)
        relief += .53*field
        height += .08*field
    height += .53*bridge*wash(z-1.88, .6)
    nose = wash(u, .706)*wash(z+.82, .87)
    height += 1.18*nose+.31*wash(u,.35)*wash(z+1.13,.49)
    light += .74*nose
    for s in (-1, 1):
        roll = stroke(u,z,(s*.15,-.31),(s*1.73,-1.73),.52,wash,bow=.34*s)
        height += .456*roll
        relief += .51*roll
    height += .51*wash(u, 2.16)*wash(z+2.34, 1.3)
    lip = np.hypot(u/1.35, (z+2.56)/1.22)
    height -= .54*wash(lip, .84)
    shade += .81*wash(lip, 1.14)
    height *= sat((3.07-z)*2.6)*sat((z+4.01)*3)
    points = skull(u, z, height)
    # Lift two uneven arches and the soft mound behind them on the existing cap.
    x, y = points[...,0], points[...,1]
    crown = wash(y-.18,1.24)*wash(x+.43,1.47)
    crest = wash(abs(y)-1.64,.91)*wash(x-1.42,1.21)
    dip = wash(y,.86)*wash(x-1.53,.78)
    points[...,2] += sat((z-2.26)*1.7)*(.23*crown+.24*crest-.24*dip)
    light += sat((z-2.26)*1.7)*(.35*crown+.26*crest)
    head.patch("Mask", skin, points, shade=sat(shade),
               light=sat(light), relief=relief)


def face(head):
    mask(head, 0)
    t, a = grid(122, 256)
    # Four pleats flaring back and up from the throat, beneath the jaw.
    pleat = sin(8*pi*t+.29*cos(5*a)+.22*sin(3*a))
    r = (1.86+2.45*t+(.34+.09*sin(5*a+2))*pleat+.12*sin(6*a+3*t)+.07*sin(13*a+9*t))*sat(23*t)*sat(23*(1-t))
    gills = xyz(-.78+.81*r*cos(a), r*sin(a),
                -3.72+3.44*t-.57*cos(a)+.075*sin(a*7+2*t))
    head.patch("Gills", gill, gills, light=sat(.52+pleat*.47), shade=sat(.09-.53*pleat),
               relief=.43*pleat+.12*sin(26*a+3*sin(4*a)))
    # The mouth turns back into a dark bowl just behind the edge of the lips.
    t, a = grid(73, 168)
    r, d = curve([(.005, 3.49), (.52, 3.55), (.79, 3.74), (.85, 4.02),
                  (1.029, 4.16), (1.206, 3.98), (1.31, 3.51), (1.17, 2.66)], t[:, 0]).T[:, :, None]
    folds = (.69*cos(9*a+.56)+.29*sin(17*a-7*t))*wash(t-.52, .24)
    head.patch("Maw", pink, xyz(d+.1*folds, r*cos(a)*.9, -2.64+r*sin(a)*1.05+.066*folds),
               reverse=True, relief=folds*.61, shade=sat(1.52-2.85*t), light=wash(t-.55, .117)*.62)
    t, a = grid(16, 128)
    head.patch("Throat", throat, xyz(3.81-.19*t*t, .816*t*cos(a), -2.64+.953*t*sin(a)), reverse=True)
    for s in (-1, 1):
        def cheek(t, a, seed):
            roll = t-.76+.045*cos(2*a+.47*seed)
            field = wrinkle(roll+.092, .03)+.48*wrinkle(roll-.126, .02)
            field += .45*wrinkle(t-.412+.026*sin(3*a), .028)
            field += .53*wrinkle(t-.528-.031*cos(a+seed), .022)
            field += .32*wrinkle(t-.279+.037*sin(4*a+seed), .016)
            cuff = wash(roll, .071)
            return (1+.076*field+.11*cuff, 0, .22+.17*cos(a*3)+.32*cuff,
                    .73*wash(t-.966, .103)+.39*wash(roll+.074,.035), .76*field)
        sweep(head, f"Jowl{s}", skin,
              [(2.63,s*.42,-.28,.51),(3.17,s*.94,-.88,.636),(3.45,s*1.38,-1.74,.706),
               (3.57,s*1.66,-2.75,.748),(3.56,s*1.98,-3.64+.11*s,.91),
               (3.47,s*2.02,-4.03+.1*s,.726),(3.46,s*2,-4.07+.1*s,.018)],
              profile=cheek, rows=98, cols=80, seed=s)
        sweep(head, f"Temple{s}", skin, [(1.23,3.46*s,.05,.304),(1.69,3.06*s,-.61,.448),
               (2.11,2.56*s,-.84,.38),(2.24,2.21*s,-1.42,.443),(2.84,1.51*s,-1.94,.34)],
               axis=(1,0,0), seed=2*s)
        def tooth(name, pos, r, length, bend, side=1):
            flesh.tooth(head, f"{name}{s}", ivory, lambda p,*args:p, pos, r, length, bend, side)
        tooth("Tusk", (3.49, s*2, -3.52+.091*s), .677, 2.19+.071*s, (.33, -.14*s, .127*s))
        tooth("Upper", (4, .246*s, -1.59), .159, .506+.056*s, (.132, -.04*s, .045*s))
        tooth("Outer", (3.98, .569*s, -1.85), .126, .48+.03*s, (.14, -.05*s, .035*s))
        tooth("Lower", (4, .39*s, -3.6), .158, .458-.038*s, (.12, -.037*s, .024*s), -1)


def column(parts, path, mount):
    """One soft neck: a few deep flutes and slack wrinkles, opening at the foot into roots that grow out of the shell's collar."""
    t, a = grid(170, 288)
    line = curve(path, t[:, 0])
    spine = line[:, :3]
    tangent = unit(np.gradient(spine, axis=0))
    side = np.array([1., 0, 0])
    u = np.empty_like(spine)
    for j, d in enumerate(tangent):
        side = unit(side-d*(side @ d))
        u[j] = side
    v = np.cross(tangent, u)
    # Six flutes of uneven width, slowly winding round.
    phase = 3*a+.5*sin(2*a+.7)+.42*sin(a-1)+.9*t+.17*sin(6*t+a)
    flute = abs(sin(phase))**.72
    fine = abs(sin(2*phase+.6*sin(5*t)))**.7
    foot = sat(1-t/.4)
    foot = foot*foot*(3-2*foot)
    slack = sum(k*wash(t-c-.02*sin(2*a+q)-.012*sin(5*a), .016) for c, k, q in
                ((.5, .7, 0), (.57, 1, 2), (.66, .6, 4), (.77, .8, 1), (.85, .9, 3)))
    slack = slack*(.55+.45*sin(a*2+9*t))
    r = line[:, 3:4]*(.74+.34*flute+.03*fine-.05*slack)
    column = spine[:, None]+r[..., None]*(cos(a)[..., None]*u[:, None]+sin(a)[..., None]*v[:, None])
    # The foot in the shell's own space: from under the collar's lip, up and inward.
    m = np.array(mount((0, 0, 0)))
    turn = np.stack([np.array(mount(e))-m for e in ((1, 0, 0), (0, 1, 0), (0, 0, 1))])
    q = sat(t/.4)
    wide = 1.02-.52*q**.62+.075*(flute-.6)*(1-.4*q)
    root = xyz(3.2+2.95*wide*cos(a), 3.3*wide*sin(a), 4.15+2.7*q**1.35-1.1*(1-.6*q)*cos(a)+.3*flute*sat(1-q*1.6))
    root = m+root @ turn
    pts = column+(root-column)*foot[..., None]
    plum = sat((.66-t)/.5)
    parts.patch("Neck", neck, pts, light=sat(.8*flute**5*(1-.45*plum)-.1*slack),
                shade=sat(.62*(1-flute)*(.6+.6*plum)+.88*plum*(1.1-.42*flute)+.16*slack+.3*wash(t-1, .09)),
                relief=.4*flute-.22+.1*fine-.2*slack)


def tongue(parts, s, flick, wave, strike):
    end = 2.25+.41*sin(wave)
    path = [(3.77,s*.32,-2.76,.192),(4.25,s*.49,-2.67,.241),
            (4.98,s*.94,-3.05+.14*s,.218),(5.42,s*1.38,-3.72+.39*flick,.189),
            (5.66,s*1.28,-4.81+.49*flick,.158),(5.72,s*.48,-5.93+.72*flick,.146),
            (5.51,s*1.56,-6.93+.65*flick,.013)]
    if s < 0:
        path[2:] = [(5.15,-1.14,-3.19,.211),(5.62,-end,-3.63+.27*flick,.193),
                    (5.91,-end-.23,-4.32+.39*flick,.186),(6,-end+.17,-5.54+.56*flick,.141),
                    (6.22,-end-.26,-6.41+.69*flick,.012)]
    if strike:
        path = [(x-.54*j/6, y+s*.65*j/6, z+.81*j/6, r) for j,(x,y,z,r) in enumerate(path)]
    def wet(t, a, seed):
        line = wash(sin(a+.35*seed+t), .42)
        return 1-.06*line, 0, .21+.41*line, .89*wash(t, .22), .17*line
    sweep(parts, f"Taste{s}", pink, path, axis=(0,1,0), seed=s, flat=.92, profile=wet)


def plate(parts, name, start, end, radius, seed, basal=False):
    """A bevelled armour plate with a recessed underside and a raised leading edge."""
    t, a = grid(64, 80)
    axis = unit(np.array(end-start))
    side = unit(np.cross(axis, [0.,0.,1.]))
    up = np.cross(side, axis)
    # Unequal flattened faces and small bevels around a broad dorsal panel.
    angle = a+.081*sin(seed)+.05*sin(3*a+seed)
    planes = np.arange(8)*pi/4
    distance = np.stack([cos(angle-b) for b in planes])
    polygon = .94/np.sum(np.maximum(0,distance)**64,axis=0)**(1/64)
    corner = .5+.5*cos(4*angle+seed*.34)
    if basal:
        profile = [(-.36,.42),(-.22,.82),(.07,1),(.27,1.03),(.34,.96),
                   (.37,.72),(.48,.73),(.55,.965),(.81,1),(.94,.997),
                   (1,.93),(1,.71),(.91,.52),(.87,.01)]
    else:
        profile = [(-.29,.01),(-.17,.55),(.02,.74),(.3,.847),(.55,.79),
                   (.71,.857),(.8,.92),(.85,1.051),(.94,1.065),(.99,1.042),
                   (1,.936),(.997,.802),(.901,.73),(.89,.008)]
    length, width = curve(profile,t[:,0]).T[:,:,None]
    bevel = wash(t-9.65/13,.053)
    rim = wash(t-.679,.166)
    cut = .14*cos(3*angle+seed)+.3*corner**2-.09*cos(angle+seed)
    radial = radius*width*polygon*(1+.034*sin(3*a+seed)+.027*cos(5*a+seed)+.05*rim*corner)
    advance = length*(end-start).length+rim*cut*(.41 if basal else min(1, ((end-start).length/3.4)**2))
    pts = np.array(start)+advance[...,None]*axis
    pts = pts + radial[...,None]*(cos(a)[...,None]*up*.88+sin(a)[...,None]*side)
    top = sat(.35+.7*cos(a))
    shade = .96*sat((t-.766)*14)+.9*wash(t,.159)
    if basal:
        shade += .91*wash(t-.42,.07)
        bevel += .66*wash(t-.26,.041)
    edge = (.84+.16*cos(a*3+seed))*bevel
    light = .43*top**2*(.7+.24*sin(6*t+seed))+.74*edge
    relief = .53*edge+.17*top-.51*wash(t-.467,.028)*rim
    parts.patch(name,chitin,pts,light=sat(light),shade=sat(shade),relief=relief)


def greave(parts, s, i, hip, knee, ankle, toe, d):
    seed = 3*i+s*.71
    lip = hip+d*1.22
    lip.z = hip.z+.11
    fat = part("legs")
    plate(parts,f"Base{s}.{i}",hip-d*.31,lip,(1.83-.115*i)*fat,seed,True)
    plate(parts,f"Barrel{s}.{i}",lip-d*.28,knee,(1.586+.079*sin(seed))*fat,seed+1.13)
    # A shin seen nearly end-on still needs a plate of some length, or its rim folds over itself.
    shin = ankle-knee+d*.33
    top = ankle-shin*max(1, 2.0/shin.length)
    # The knee itself, so no plate shows an open end from any side.
    t, a = grid(28, 40)
    parts.patch(f"Knee{s}.{i}", chitin, np.array(knee-d*.5)+.78*xyz(sin(pi*t)*cos(a), sin(pi*t)*sin(a), cos(pi*t)),
                light=0*t, shade=.8+0*t, relief=0*t)
    plate(parts,f"Plate{s}.{i}",top,ankle,(1.339+.096*cos(seed))*fat,seed+2.39)

    def talon(t,a,seed):
        ridge = wash(sin(a+.106*sin(seed+t)),.24)
        grain = flesh.growth_lines(a,t,seed,rings=False)
        return (1+.083*cos(3*a+seed)+.093*ridge, 0, (.119+.41*ridge)*sin(pi*t),
                .85*wash(t,.29)+.46*wash(t-1,.21), .24*ridge+.34*grain)
    path = [(*(ankle+(knee-ankle)*.19),.346), (*ankle,.768), (*((toe+ankle)*.5+vertical(.49)+d*.19),.623),
            (*(toe-d*.29+vertical(.67)),.319), (*toe,.008)]
    sweep(parts, f"Claw{s}.{i}", claw, [(x,y,z,r*part("claws")) for x,y,z,r in path], axis=(0,0,1), profile=talon,
          flat=1.12, seed=seed)


def vertical(z):
    return Vector((0, 0, z))


def sickle(parts, s, i, anchor, bicep, elbow, joint, points, inward):
    seed = 3*i+s
    def sheen(t,a,seed):
        ridge = cos(3*a+.21*sin(8*t+seed))
        streak = wash(sin(2*a+.42+seed*.18), .28)
        navy = sat(1.74-t*3.22)
        bend = wash(t-.608,.074)
        light = (.02+.62*streak+.25*bend)*(1-navy)
        fold = wrinkle(t-.256+.015*cos(3*a),.011)
        muscle = wash(t-.141,.072)*(.54+.46*cos(3*a+5*t))
        swell = .31*muscle+.17*wash(t-.228,.032)+.087*fold
        shade = .78*navy+.22*wash(t-.47,.136)-.31*streak*navy
        return ((1+.071*ridge+swell)*(1+.065*sin(seed*2.7)), 0, light, shade,
                ridge*.16+.56*fold+.22*streak+.37*muscle)
    v = (joint-elbow).normalized()
    w = (points[0]-joint).normalized()
    # Rounded wrist carried continuously into a tapered cutting edge.
    path = [(*anchor,1.13),(*bicep,1.49),(*elbow,1.21),
            (*(elbow+v*1.04),1.04),(*elbow.lerp(joint,.49),.696),
            (*(joint-v*1.29-w*.37),.633),(*joint,.73)]
    path += [(*p,r) for p,r in zip(points,(.658,.497,.278,.013))]
    # The blade thickens fully, the forearm a third of it, or the folded arms close into a wall from the front.
    path = [(x,y,z,r*(1+(part("blades")-1)*(0,.15,.3,.3,.35,.6,1,1,1,1,1)[j])) for j,(x,y,z,r) in enumerate(path)]
    line = sweep(parts, f"Scythe{s}.{i}", blade, path, rows=231, cols=56,
                 profile=sheen, seed=seed, flat=.89)
    def barb(t,a,seed):
        ridge = .39*cos(3*a+t+seed)
        return 1+.12*ridge, 0, .27+.25*sin(2*a), .31*wash(t,.23), ridge

    for k,station in enumerate((161,176,191,205)):
        j = station+2*i+2*s
        p = Vector(line[j,:3])
        tangent = Vector(line[j+1,:3]-line[j-1,:3]).normalized()
        hook = inward(tangent).normalized()*(1.83+.24*sin(k+seed))
        r = .565-.075*k
        sweep(parts, f"Hook{s}.{i}.{k}", blade, [(*p,r*.54),(*(p+hook*.115),r*.88),(*(p+hook*.381+tangent*.17),r*.638),
              (*(p+hook*.71+tangent*.27),r*.385),(*(p+hook+tangent*(.51+.27*cos(k*2+seed))),.004)],
              rows=32, cols=26, seed=k+seed, profile=barb)
