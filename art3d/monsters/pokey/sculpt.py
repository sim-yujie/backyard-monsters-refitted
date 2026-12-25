"""Pokey. Sculpt in body radii, with +X forward, +Y right and +Z up."""
from math import pi
import bpy
import numpy as np
from numpy import sin, cos, sqrt, exp
import flesh
from flesh import xyz, wash


def palette():
    return dict(hide=flesh.skin("Berry", (1, .303, .531), (.622, .013, .087), (.322, .004, .031)),
                socket=flesh.socket(), gum=flesh.gum(), eye=flesh.eye_ball(),
                tooth=flesh.ivory(), spike=flesh.horn())


def mass(points):
    """Weight the lower face, pinch the waist of the cheeks and break the round outline."""
    d, x, z = np.moveaxis(points, -1, 0)
    front = np.clip(.51+d, 0, 1)
    jowl = wash(abs(x)-.821, .241)*wash(z+.299+.037*x, .261)*front
    chin = wash(x+.094, .489)*wash(z+.78, .282)*front
    cheek = wash(abs(x+.091)-.58, .243)*wash(z+.056-.065*x, .133)*front
    back = np.clip(.35-d, 0, 1)
    fold = (.027*cos(8*z+1.8*x)+.023*sin(7*x-4*d))*back
    width = (.076+.013*x)*jowl-.018*wash(z-.019, .126)*front+.043*chin+fold
    return xyz(d+.113*jowl+.102*chin+.071*cheek+d*fold, x*(1+width),
               z-.086*chin-.04*jowl+.022*cheek+z*fold)


def secondary(x, z):
    """Expression lines fade into the cheeks and fork off the main brow folds."""
    detail = np.zeros_like(x)
    for side, cx, cz, width in [(-1, -.495, .193, .196), (1, .202, .187, .23)]:
        h = side*(x-cx)/width
        # Two soft bags turn up at the outer corner, below the thin lower lid.
        arch = z-cz+.213-.141*h*h-.049*h
        fade = exp(-(h/.93)**6)
        detail += .65*flesh.wrinkle(arch, .016)*fade
        detail += .36*flesh.wrinkle(arch+.049+.015*h, .012)*fade*wash(h-.35, .61)
        for i in range(3):
            tip = (cx+side*(width+.183-.024*i), cz+.128-i*.103+.017*side)
            detail += .551*flesh.stroke(x, z, (cx+side*width, cz+.031-i*.021),
                                       tip, .0105, bow=-.021*side, wave=.004, phase=i)
        # Grin pushes up the lower cheek against the eye.
        a = (-.167+side*.106, -.031)
        b = (-.167+side*(.51+.094*side), -.223+.033*side)
        detail += .48*flesh.stroke(x, z, a, b, .019, bow=.01*side, wave=.007)
        for i in range(2):
            detail += (.549-.139*i+.053*side)*flesh.stroke(
                x, z, (-.141+side*(.195+.124*i), .514-.056*i),
                (-.143+side*(.364+.125*i), .597-.063*i),
                .012, bow=.021*side, wave=.006, phase=side+i)
    return detail


def skin_marks(p):
    """Place branching vessels, healed cuts, loose rolls and clustered warts on the hide."""
    detail = np.zeros(p.shape[:-1])
    # Local tangent planes let the marks cross the back seam.
    for i, axis in enumerate([(.768, .574, .29), (.298, -.912, .177), (.533, .674, -.499),
                              (.563, -.677, -.487), (-.241, .91, .317), (-.421, -.875, -.16),
                              (-.801, -.062, .56), (-.867, .418, -.234), (-.639, .589, .452),
                              (-.142, -.059, .988), (.156, .975, .252)]):
        zone, u, v = flesh.tangent_patch(p, axis, .415)
        flip = (-1)**i
        u *= flip
        v += u*(.54*sin(i*4.6))+.014*sin(17*u+2*i)
        path = ((-.14, -.168), (.121, .18))
        curve = dict(bow=.033, wave=.019, phase=i)
        # Broad shoulders carry the vessel's shadow in small cells.
        width = .024 if i < 4 else .032
        branch = .67*flesh.stroke(u, v, *path, width, flesh.vein, **curve)
        branch += .37*flesh.stroke(u, v, *path, width*1.68, flesh.vein, **curve)
        fork = flesh.branch_point(*path, .306, **curve)
        branch += .71*flesh.stroke(u, v, fork, (-.172, .18), .016,
                                   flesh.vein, bow=-.038, wave=.014, phase=i*.6)
        fork = flesh.branch_point(*path, .61, **curve)
        branch += .637*flesh.stroke(u, v, fork, (.149, .127), .014,
                                   flesh.vein, bow=.017, wave=.009, phase=i)
        detail[zone] += (.735 if i < 4 else .841)*branch

    for i, axis in enumerate([(.62, .742, -.295), (.571, -.578, .583), (-.92, -.271, .265)]):
        zone, u, v = flesh.tangent_patch(p, axis, .31)
        cut = flesh.stroke(u, v, (-.142, .136), (.167, -.169), .023 if i == 2 else .015,
                           flesh.scar, bow=.028, wave=.008, phase=i)
        cut += .51*flesh.stroke(u, v, (-.103, .153), (.025, -.008), .009,
                                 flesh.scar, wave=.007)
        detail[zone] += .692*cut

    for i, axis in enumerate([(.426, .897, .153), (.316, -.807, -.358), (.441, .36, .818),
                              (.718, -.247, -.641), (-.112, -.856, .428), (-.342, .721, -.574),
                              (-.686, -.654, -.22), (-.872, .431, .204), (-.694, .18, -.693)]):
        zone, u, v = flesh.tangent_patch(p, axis, .182)
        for j in range(5):
            a = 2.4*j+3.61*i
            r = .057*sqrt(j)
            size = (.028+.004*sin(i*12+j))/(1+.418*j)
            detail[zone] += (.764-.061*j)*flesh.wart(np.hypot((u-r*cos(a))*(1+.203*sin(a+i)), v-r*sin(a)), size)

    for i, axis in enumerate([(-.928, 0, -.386), (-.179, .958, -.189),
                              (-.345, -.931, .153), (-.83, .108, .574)]):
        zone, u, v = flesh.tangent_patch(p, axis, .557)
        for j in range(3):
            t = (j-1)*.104
            detail[zone] += .7*flesh.stroke(u, v, (-.415, t), (.393, t+.083*sin(i)), .035,
                                              bow=.089*cos(i+1), wave=.029, phase=i)
    return detail


def deform(points, side):
    """Stretch both jaws, easing the pull out toward the cheeks and back."""
    d, x, z = np.moveaxis(points, -1, 0)
    weight = opening*np.clip(d*2, 0, 1)*np.clip(1-((x+.025)/.833)**4, 0, 1)
    weight *= np.clip(1-(z+.26)**2*.74, 0, 1)
    return mass(points)+xyz((.254 if side>0 else .182)*weight, .114*x*weight,
                      (.569 if side>0 else -.697)*weight)


def quills():
    """Rings staggered across the silhouette, crown, temples and rear hemisphere."""
    # Angle around the rim, depth, root radius and height.
    for angle, d, r, h in [
        (13, -.13, .065, .158), (41, .13, .07, .17), (90, .24, .14, .339),
        (109, .145, .07, .157), (147, -.12, .066, .15), (176, -.1, .069, .16),
        (213, .05, .074, .163), (235, .305, .141, .33),
        (255, .05, .076, .165), (281, .1, .078, .169), (331, -.215, .13, .33),
        (345, -.04, .066, .15)
    ]:
        a = np.radians(angle)
        yield xyz(d, sqrt(1-d*d)*sin(a), sqrt(1-d*d)*cos(a)), r, h
    for x, z, r, h in [
        (-.045, .888, .155, .414), (.434, .825, .144, .364),
        (-.307, .756, .069, .159), (.178, .74, .062, .15),
        (-.594, .687, .072, .163), (.574, .649, .068, .154),
        (.798, .425, .134, .33), (-.765, .501, .129, .347),
        (.774, -.559, .128, .33), (-.30, -.907, .139, .343),
        (.305, -.904, .125, .33)
    ]:
        yield xyz(sqrt(1-x*x-z*z), x, z), r, h
    # Keep a few small roots just behind the large side and crown points.
    for d, angle in [(-.196, 196), (-.203, 124)]:
        a = np.radians(angle)
        yield xyz(d, sqrt(1-d*d)*sin(a), sqrt(1-d*d)*cos(a)), .066, .155
    # Stagger long and short quills between the crown and rear cap.
    for i, angle in enumerate([13, 41, 62, 90, 125, 163, 196, 234, 256, 282, 303, 331]):
        a = np.radians(angle)
        d = -.47-.047*cos(2*a)-(.132 if i in (2, 10) else 0)
        small = i in (0, 1, 5, 8, 9, 11)
        yield xyz(d, sqrt(1-d*d)*sin(a), sqrt(1-d*d)*cos(a)), (.07 if small else .137), (.159 if small else .339)
    for d, count, offset, small in [(-.726, 9, .215, False), (-.89, 5, .305, True),
                                     (-1, 1, 0, False)]:
        for i in range(count):
            # Offset the two roots opposite the broad temple spines.
            depth, a = d, 2*pi*i/count+offset
            if count == 9 and i in (1, 7):
                depth, a = (-.853, .927) if i == 1 else (-.786, -1.401)
            radius = sqrt(1-depth*depth)
            axis = xyz(depth, radius*sin(a), radius*cos(a))
            short = small or (count == 9 and i in (2, 6))
            yield axis, (.068 if short else .134), (.158 if short else .332+.01*cos(3*a))


def eyes():
    for side, cx, cz, ix, iz, rx in [(-1, -.495, .193, -.416, .249, .196),
                                     (1, .202, .187, .15, .238, .23)]:
        yield flesh.eye(surface, "Eye"+str(side), colors["eye"], deform, (cx, cz),
                        (rx, .132), (ix, iz, .109), side, blink, .028*side*taunt)


def sculpt(x, z, lids):
    """Low muzzle, nostril pits, arched brows, horizontal and vertical pinches."""
    u = x+.172
    nose = wash(u, .162)*wash(z+.017, .126)
    pits = np.hypot((abs(u)-.048+.34*z)/.024, z/.038)
    height = .054*nose-.04*wash(pits, .89)+.009*wash(pits-1.3, .45)
    shade = np.clip((1.17-pits)*1.66, 0, 1)
    flush = .912*nose+.34*wash(pits-1.31, .46)
    socket = np.clip((.739-pits)*3.4, 0, 1)
    furrow = np.zeros_like(x)
    for lid in lids:
        bump, shadow, light, mask, valley = lid(x, z)
        furrow += valley
        height += bump
        shade = np.maximum(shade, shadow)
        flush += light
        socket = np.maximum(socket, mask)
    # Asymmetric rolls. The concave trough has a crisp lower bank.
    w = x+.148
    flush += .452*wash(w, .3)*wash(z-.684, .108)
    for base, depth, spread, span, strength in [
        (.665, .099, .162, .38, .039),
        (.574, .151, .21, .469, .048),
        (.53, .236, .222, .55, .036),
    ]:
        line = base-depth*wash(w, spread)-.145*wash(abs(w)-.641, .131)-.011*sin(8*w)
        y = z-line+.009*sin(x*24+base*12)+.004*sin(16*w+base*17)+.004*cos(48*x+base*31)+.005*sin(31*x-14*z)
        fade = exp(-(w/span)**8)
        if base < .54:
            fade *= 1-.84*wash(w, .095)
        groove = wash(y, np.where(y > 0, .035, .018))*fade
        roll = wash(y+.054, .044)*fade
        height += strength*(roll-.58*groove)
        furrow += .845*groove
        flush += (.203 if base < .54 else .438)*roll
    # Warm the shadow within the upper roll and taper it over the temples.
    flush += .158*wash(z-.388, .065)*wash(abs(w)-.315, .117)
    flush *= 1-.98*wash(abs(w)-.641, .107)*wash(z-.48, .22)
    # Two short bunches of skin above the paired nostrils.
    pinch = wash(z-.234, .079)*wash(u, .097)
    shade *= 1-.91*pinch
    for i, dx in enumerate([-.046, .014, .072]):
        line = u-dx+(.011+.006*i)*cos((z-.233)*31)-.08*i*(z-.235)
        groove = wash(line, .011)*wash(z-.224, .057+.008*i)
        roll = wash(line+.022, .017)*wash(z-.225, .071)
        flush += .722*roll
        height += .031*roll-.019*groove
        furrow += .277*groove
    furrow += .646*wash(z-.157, .021)*wash(u, .097)
    for level in [.079, .118]:
        arc = z-level+3*u*u
        fold = wash(arc, .009)*wash(u, .075)
        height -= .009*fold
        furrow += .53*fold
    return height, shade, flush, socket, furrow


# Position, half-width, length, drift toward the tip and bow of each canine.
FANGS = [(-.781, .056, .232, -.054, -.012), (-.663, .098, .447, .022, -.028),
         (-.523, .048, .216, .012, -.005), (-.352, .049, .209, .031, -.009),
         (.004, .052, .186, .008, .014), (.196, .043, .149, .042, .01),
         (.293, .071, .242, .062, .024), (.493, .112, .498, .004, .035),
         (.699, .08, .317, .035, .023)]


LOWER = [-.517, -.293, -.097, .097, .355, .651]


def smile(x):
    """Interpolate the uneven rise from the trough to the two cheek dimples."""
    knots = [-.86, -.8, -.68, -.51, -.345, -.18, .085, .292, .51, .72, .81]
    levels = [-.161, -.129, -.187, -.272, -.343, -.365, -.333, -.255, -.17, -.111, -.115]
    values = np.array(levels)
    slopes = np.gradient(values, knots)
    slopes[[0, -1]] = 0
    i = np.clip(np.searchsorted(knots, x)-1, 0, len(knots)-2)
    a, b = np.array(knots)[i], np.array(knots)[i+1]
    t = np.clip((x-a)/(b-a), 0, 1)
    return (values[i]+(values[i+1]-values[i])*t*t*(3-2*t)
            +(b-a)*t*(1-t)*((1-t)*slopes[i]-t*slopes[i+1]))


def edges(x):
    ends = np.clip(1-((x+.025)/.835)**8, 0, 1)
    gap = sqrt(ends)*(.022+.129*wash(x-.708, .306)+.062*wash(x+.763, .16))
    scallop = sum((.023+.081*r)*wash(x-u, r*.87) for u, r, *_ in FANGS)
    return smile(x)+gap+(scallop-.01)*ends, smile(x)-gap-scallop*.57*ends


def teeth():
    for i, (x, radius, length, across, hook) in enumerate(FANGS):
        z = edges(x)[0]+.009+.011*exp(-(x/.4)**4)-.017*(abs(x)>.69)
        depth = sqrt(1-x*x-z*z)-radius*(.846+.254*(abs(x)>.69))
        flesh.tooth(surface, "Canine"+str(i), colors["tooth"], deform,
                    (depth, x, z), radius, length, (.056+radius*.65, across, hook))
    for i, x in enumerate(LOWER):
        z = edges(x)[1]-.048
        inset = .108 if i == 5 else .36
        depth = sqrt(1-x*x-z*z)-inset*(1-opening)-.055*opening
        flesh.tooth(surface, "Lower"+str(i), colors["tooth"], deform,
                    (depth, x, z), .059+.006*sin(i*2), .207 if i == 5 else .189+.016*cos(i*3.5),
                    (.072, -.018*x, .011*sin(i+1)), -1)


def rest_detail(unit, collars):
    """Cache stationary collar and relief fields only. Moving lids mask them per pose."""
    depth, x, z = np.moveaxis(unit, -1, 0)
    height = np.zeros_like(z)
    shade = np.zeros_like(z)
    flush = np.zeros_like(z)
    clear = np.ones_like(z)
    relief = np.zeros_like(z)
    for axis, r, collar in collars:
        # Bound the distance calculation to a cap around each root.
        col = np.flatnonzero(abs(x[0]-axis[1]) < 2.35*r)
        sl = slice(col[0], col[-1]+1)
        roll, contact, light, puckers = collar(unit[:, sl])
        relief[:, sl] += puckers
        if axis[0] > 0 and axis[2] > .35:
            delta = np.sum((unit[:, sl]-axis)**2, axis=-1)
            clear[:, sl] *= np.clip((delta/r**2-1.08)/.916, 0, 1)
        flush[:, sl] += light
        height[:, sl] += roll
        shade[:, sl] = np.maximum(shade[:, sl], contact)
    field = skin_marks(unit)
    face = depth > .17
    field[face] += secondary(x[face], z[face])*np.clip((depth[face]-.17)*6, 0, 1)
    return height, shade, flush, clear, relief, field


def shell(lids, collars):
    """Run meridians from the back through the lips and throat, welding the cheeks."""
    start, count, steps, lining = 140, 536, 474, 52
    u = np.concatenate([np.linspace(-pi/2, np.arcsin(-.86), start, endpoint=False),
                        np.linspace(np.arcsin(-.86), np.arcsin(.81), count+1),
                        np.linspace(np.arcsin(.81), pi/2, start+1)[1:]])[None, :]
    x = sin(u)
    t = np.linspace(0, 1, steps+1)[:, None]
    # Concentrate vertices around the moving features.
    dist = .491*t+.509*t**2.42
    top, bottom = edges(x)
    sides = []
    for sign, edge in [(-1, bottom), (1, top)]:
        v0 = np.arcsin(np.clip(edge/np.maximum(cos(u), .001), -.55, .55))
        v = v0+(sign*pi-v0)*dist
        z = cos(u)*sin(v)
        unit = xyz(cos(v)*cos(u), x, z)
        if sign not in marks:
            marks[sign] = rest_detail(unit, collars)
        height, contact, rim, clear, puckers, field = marks[sign]
        shade, flush, relief = contact.copy(), rim.copy(), puckers.copy()
        points = unit*(1+height[..., None])
        face = unit[..., 0] > .17
        fade = np.clip((unit[..., 0]-.17)*5, 0, 1)
        fade = fade**2*(3-2*fade)
        furrow = np.zeros_like(z)
        socket = np.zeros_like(z)
        xx, zz = np.broadcast_to(x, z.shape)[face], z[face]
        rise, stain, light, mask, folds = sculpt(xx, zz, lids)
        blend = (clear*fade)[face]
        rise *= blend
        light *= blend
        stain *= fade[face]
        furrow[face] = folds*blend
        sensitive = wash(z, .12)*wash(x+.163, .163)*face
        carved = field*clear*(1-sensitive)
        carved[face] *= 1-np.minimum(1, stain*1.32)
        points += unit*(.022*carved)[..., None]
        relief += carved
        # Roll the exposed skin back into the wet line at the boundary.
        y = (v-v0)*sign*cos(u)
        end = abs(x+.025)-.835
        # Use an elliptical distance as the upper and lower folds meet.
        radius = np.where(x > 0, .113, .079)
        corner = np.hypot((end+radius), z-smile(x))-radius
        blend = np.clip(1+end/.069, 0, 1)*face
        lip = y+(np.maximum(0, corner)-y)*blend
        crease = wash(lip, .016)
        ridge = wash(lip-.023, .025)
        fold = wash(lip-.059, .021)
        strength = np.clip((.084-end)/.093, 0, 1)
        crinkles = .374*flesh.wrinkle(lip-.063-.006*sin(x*38), .011)
        crinkles += .308*sin(93*x+8*sin(9*x))*wash(lip-.027, .023)
        crinkles *= strength*(.78+.22*cos(x*19))
        relief += crinkles
        points[..., 0] += .016*crinkles
        points[..., 0] += (.03*ridge-.029*crease-.009*fold)*strength
        shade += (.94*crease+.19*fold)*strength
        flush += .652*ridge*strength*(.73+.237*cos(x*23)+.162*sin(x*61))
        cheek = wash(end-.022, .023)*wash(y-.036, .104)
        points[..., 0] -= .034*cheek
        shade += .39*cheek
        shade += .059*wash(x-.766, .161)*wash(z-.177, .521)*fade
        shade += .107*wash(z+.746, .259)*wash(x+.143, .729)*fade
        shade += .225*wash(x+.12, .411)*wash(z+.214, .081)*face
        gloss = .591*wash(z+.572, .116)*wash(x+.133, .437)*face
        if sign < 0:
            cleft = z+.443+.553*(x+.166)**2
            short = wash(x+.166, .13)*face
            points[..., 0] += short*(.023*wash(cleft-.022, .023)-.016*wash(cleft, .012))
            furrow += .795*short*wash(cleft, .015)
            flush += .362*short*wash(cleft-.021, .015)
        flush += .015*gloss+.036*wash(x+.231, .172)*wash(z+.567, .057)*face
        bounce = (.323*wash(x+.839, .167)*wash(z-.118, .376)
                  +.339*wash(x-.519, .15)*wash(z-.493, .162))*fade
        points[..., 0][face] += rise
        shade[face] += stain
        flush[face] += light
        socket[face] = mask
        blush = .748*wash(z+.62, .133)*wash(x+.13, .63)*np.clip(unit[..., 0]*2, 0, 1)
        warm = np.maximum(sensitive, .64*wash(lip, .099)*strength)
        warm[face] += .43*stain
        wet = (.817+.175*sin(53*x))*wash(lip-.019, .032)*strength
        coarse = np.clip(.82-.72*fade+.79*wash(z-.687, .296)+.395*wash(z+.586, .265), 0, 1)
        coarse *= 1-.87*warm
        sides.append(dict(points=deform(points, sign), crease=shade, flush=flush,
                          liner=socket, blush=blush, furrow=furrow, gloss=gloss, bounce=bounce,
                          rest=unit, relief=relief, wet=wet, coarse=np.clip(coarse, 0, 1),
                          warmth=.327*warm))
    lo, hi = sides
    f = np.linspace(0, 1, lining+1)[1:-1, None]
    wall = lo["points"][0]+(hi["points"][0]-lo["points"][0])*f[..., None]
    recess = sin(f*pi)**.78*sqrt(np.maximum(0, 1-((x+.025)/.835)**4))
    wall[..., 0] -= (.142+.56*opening)*recess
    wall[..., 1] *= 1-.49*opening*recess
    wall[..., 0] += (.077*wash(f-.874, .115)+.052*wash(f-.119, .091))*recess
    # Let the gum gather around each emerging crown.
    ridges = np.zeros_like(wall[..., 0])
    for u0, width, *_ in FANGS:
        rim = wash(x-u0, width)
        wall[..., 2] -= .039*rim*wash(f-.819, .142)*recess
        wall[..., 0] += .107*rim*wash(f-.809, .112)*recess

        arch = f-.825-.074*rim
        ridges += .85*flesh.wrinkle(arch, .037)*wash(x-u0, width*1.09)
    for u0 in LOWER:
        base = wash(x-u0, .076)
        ridges += flesh.wrinkle(f-.127+.056*base, .027)*base
    wall[..., 0] += .024*ridges*recess
    # Curl the floor into a two-lobed tongue above the lower gums.
    tongue = opening*exp(-((f-.246)/.103)**4-(x/.431)**4)
    wall[..., 0] += .325*tongue
    wall[..., 2] += .13*tongue*(1-.42*wash(x, .054))
    wet = tongue*(1-.45*wash(x, .059))
    throat = np.clip(sin(pi*f)*2.24-.446*wash(f-.112, .039)*opening, 0, 1)

    def join(field, middle=0):
        a, b = lo[field], hi[field]
        return np.concatenate([a[::-1], np.broadcast_to(middle, (lining-1,)+a.shape[1:]), b])

    points = join("points", wall)
    fields = {k: join(k) for k in ("gloss", "bounce", "blush", "wet", "coarse", "warmth", "liner")}
    for k in ("crease", "flush", "furrow"):
        fields[k] = np.clip(join(k), 0, 1)
    fields["relief"] = join("relief", ridges)
    fields["rest"] = join("rest", wall)
    # Mouth-only masks are zero outside the lining.
    for k, values in [("recess", np.clip(throat-.186*ridges, 0, 1)), ("tongue", wet)]:
        fields[k] = np.zeros(points.shape[:2], dtype="f")
        fields[k][steps+1:steps+lining] = values
    faces = None
    if "Hide" not in surface.parts:
        grid = np.arange(points.shape[0]*x.size).reshape(-1, x.size)
        outside = abs(x[0]+.025) >= .835-1e-7
        grid[steps+lining, outside] = grid[steps, outside]
        grid[steps:steps+lining, start] = grid[steps, start]
        grid[steps:steps+lining, start+count] = grid[steps, start+count]
        grid[-1] = grid[0]
        grid[:, 0] = grid[0, 0]
        grid[:, -1] = grid[0, -1]
        faces = np.stack([grid[:-1, :-1], grid[:-1, 1:], grid[1:, 1:], grid[1:, :-1]], -1)
        keep = np.ones(faces.shape[:2], bool)
        keep[steps:steps+lining] = False
        keep[steps:steps+lining, start:start+count] = True
        faces = faces[keep]
    mesh = surface.patch("Hide", colors["hide"], points, faces=faces, **fields)
    if len(mesh.materials) == 1:
        mesh.materials.append(colors["socket"])
        mesh.materials.append(colors["gum"])
    indices = (fields["liner"][:-1, :-1] >= .999).astype(np.int32)
    indices[steps:steps+lining] = 2
    mesh.polygons.foreach_set("material_index", np.concatenate([
        indices[:steps].ravel(), indices[steps:steps+lining, start:start+count].ravel(),
        indices[steps+lining:].ravel()]))


def sculpt_pose():
    collars = []
    for i, (axis, r, length) in enumerate(quills()):
        length *= 1+.086*sin(i*4.611)
        r *= 1+.074*cos(i*3.692)
        crest = max(0, axis[2])**2
        bend = xyz(-.041-.31*opening, .085*opening*axis[1]*crest, .303*opening*crest)
        collar = flesh.spike(surface, "Quill"+str(i), colors["spike"], deform, axis,
                             r, length, bend*length/.36)
        collars.append((axis, r, collar))
    shell(list(eyes()), collars)
    teeth()


def pose(row_name, phase):
    """Pose the local face surfaces before scaling and tipping the whole ball."""
    global opening, blink, taunt
    opening = blink = taunt = 0
    bank = yaw = 0
    shift = .093
    if row_name == "walk":
        sx, sy, sz, height, pitch = [
            (1.24, 1.20, .686, .933, .226),
            (.817, .847, 1.162, 1.797, .325),
            (.982, .969, 1.018, 1.345, .275),
        ][round(phase*6)%3]
        bank = .052*sin(phase*2*pi)
    elif row_name == "attack":
        sx, sy, sz, height, pitch, shift, opening = [
            (1.18, 1.12, .673, .903, .212, -.14, 0),
            (1.16, 1.105, 1.113, 1.493, .189, -.186, .105),
            (1.107, 1.127, .949, 1.272, .048, .422, 1),
            (1.151, 1.138, .819, 1.131, .038, .48, .841),
            (.978, .976, 1.055, 1.397, .292, .084, .043),
        ][round(phase*5)]
    else:
        breath = sin(phase*2*pi)
        index = round(phase*8)%8
        blink = [0, 0, 0, 0, .145, .946, .027, 0][index]
        taunt = [0, .32, .93, .72, .185, 0, 0, 0][index]
        sx = sy = 1-.037*breath
        sz = 1+.063*breath
        height = 1.31*sz
        pitch = .29+.054*breath
        yaw = .089*breath
        bank = .101*taunt
        shift += .048*breath
    root.location = (shift, 0, height)
    root.scale = (sx, sy, sz)
    ball.rotation_euler = (bank, -pitch, yaw)
    sculpt_pose()


def build():
    global root, ball, surface, colors, marks
    marks = {}
    root = bpy.data.objects.new("Hop", None)
    ball = bpy.data.objects.new("Pokey", None)
    for obj in [root, ball]:
        bpy.context.scene.collection.objects.link(obj)
    ball.parent = root
    colors = palette()
    # Align the sculpt plane with the portrait heading in the neutral pose.
    from mathutils import Matrix
    turn = pi*8/15+np.radians(16)*cos(pi*8/15)
    frame = bpy.data.objects.new("Face", None)
    bpy.context.scene.collection.objects.link(frame)
    frame.parent = ball
    frame.rotation_euler = (Matrix.Rotation(.29, 3, "Y") @ Matrix.Rotation(turn-pi/2, 3, "Z")
                            @ Matrix.Rotation(-pi/12, 3, "Y")).to_euler()
    surface = flesh.Surface(frame)
    pose("idle", 0)
    return root
