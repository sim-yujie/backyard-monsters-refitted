"""Soft tissue and keratin. Coordinates are (depth, right, up), in body units."""
from math import pi
import bpy
import numpy as np
from numpy import sin, cos, exp, sqrt
from paint import _brushes


def xyz(x, y, z):
    """Stack broadcast coordinates in the last dimension."""
    return np.stack(np.broadcast_arrays(x, y, z), axis=-1)


def wash(d, width):
    """Gaussian falloff from a curve or a point."""
    return exp(-(d/width)**2)


def tangent_patch(positions, normal, extent):
    """Return a spherical cap mask and local coordinates, independent of the UV seam."""
    n = np.array(normal, dtype=float)
    n /= np.linalg.norm(n)
    right = np.cross([0, 0, 1] if abs(n[2]) < .999 else [0, 1, 0], n)
    right /= np.linalg.norm(right)
    d, x, z = np.moveaxis(positions, -1, 0)
    selected = d*n[0]+x*n[1]+z*n[2] > 1-extent**2/2
    region = positions[selected]
    return selected, region @ right, region @ np.cross(n, right)


def wrinkle(distance, width):
    """Pinch a signed distance field between two unequal raised banks."""
    u = distance/width
    return .53*wash(u-1.52, 1.22)+.28*wash(u+1.54, 1.15)-wash(u, .89)


def vein(distance, width):
    """Rounded vessel with shallow valleys alongside."""
    u = distance/width
    return wash(u, 1)-.28*wash(abs(u)-1.58, .73)


def scar(distance, width):
    """A healed cut with slightly raised margins."""
    u = distance/width
    return .76*wash(abs(u)-1.05, .61)-.84*wash(u, .62)


def wart(distance, radius):
    """Low dome with a folded base and a soft central dimple."""
    r = distance/radius
    return exp(-r**3)-.31*wash(r-1.23, .31)-.21*wash(r, .19)


def branch_point(start, end, t, *, bow=0, wave=0, phase=0):
    """Sample the bent centreline of a stroke so a branch starts on its parent."""
    dx, dy = end[0]-start[0], end[1]-start[1]
    bend = 4*t*(1-t)*(bow+wave*sin(9*t+phase))/np.hypot(dx, dy)
    return start[0]+t*dx-dy*bend, start[1]+t*dy+dx*bend


def stroke(x, y, start, end, width, profile=wrinkle, *, bow=0, wave=0, phase=0):
    """Taper a curved stroke in local skin coordinates, with width in mesh units."""
    dx, dy = end[0]-start[0], end[1]-start[1]
    length = np.hypot(dx, dy)
    u, v = x-start[0], y-start[1]
    t = np.clip((u*dx+v*dy)/length**2, 0, 1)
    envelope = 4*t*(1-t)
    offset = (v*dx-u*dy)/length-envelope*(bow+wave*sin(9*t+phase))
    return envelope*profile(offset, width*(.61+.39*envelope))


def growth_lines(angle, t, seed, rings=True):
    """Keratin striations and irregular raised growth rings in cylindrical coordinates."""
    a = angle+.039*sin(6*angle+9*t+seed)+.078*t
    grain = .115*cos(22*a+seed)+.092*sin(41*a-2*t)+.058*cos(15*a+3*t)
    if rings:
        age = t+.011*sin(6*a+seed)+.005*cos(11*a)
        grain += (.389*wrinkle(age-.211-.015*sin(seed), .016)+.265*wrinkle(age-.273+.026*cos(seed), .012)
                  +.143*wrinkle(age-.327-.017*sin(seed), .011))* (.74+.26*cos(4*a))
    return grain*(1-t**2)


class Pigment:
    """Principled surface with scalar paint fields supplied by the sculpt."""
    def __init__(self, name, rough, specular, scatter=0):
        self.mat = bpy.data.materials.new(name)
        self.tree = self.mat.node_tree
        self.shader = self.tree.nodes["Principled BSDF"].inputs
        self.shader["Roughness"].default_value = rough
        self.shader["Specular IOR Level"].default_value = specular
        if scatter:
            self.shader["Subsurface Weight"].default_value = scatter
            self.shader["Subsurface Scale"].default_value = .025
        self.node, self.mix = _brushes(self.tree)

    def field(self, name):
        return self.node("Attribute", {}, "Fac", attribute_name=name)

    def ramp(self, value, a, b, lo=0, hi=1):
        return self.node("MapRange", {"Value": value, "From Min": a, "From Max": b,
                         "To Min": lo, "To Max": hi}, interpolation_type="SMOOTHSTEP")

    def connect(self, value, target):
        self.tree.links.new(value, self.shader[target])

    def finish(self, color):
        self.connect(color, "Base Color")
        return self.mat


def math_node(p, op, a, b):
    """Combine two height signals in the material graph."""
    return p.node("Math", {0: a, 1: b}, operation=op)


def pores(p, position, scale):
    """Tile irregular leather cells with recessed seams and sparse follicle pits."""
    values = {"Vector": position, "Scale": scale, "Randomness": .92}
    edge = p.node("TexVoronoi", values, "Distance", feature="DISTANCE_TO_EDGE")
    pit = p.node("TexVoronoi", values, "Distance")
    walls = p.ramp(edge, 0, .169, -.316, .176)
    return math_node(p, "ADD", walls, p.ramp(pit, .025, .205, -.89, 0))


def relief(p, color, height, dark, light, *, amount, rough, bump=0, wet=None):
    """Use the same signed height for cavity colour, edge tint, gloss and optional bump."""
    shadow = p.ramp(height, -.82, 0, amount, 0)
    crest = p.ramp(height, 0, .74, 0, amount*.57)
    color = p.mix(p.mix(color, (*dark, 1), shadow), (*light, 1), crest)
    finish = p.ramp(height, -.7, .71, rough+.093, rough-.106)
    if wet is not None:
        finish = p.mix(finish, (.205,)*4, wet)
    p.connect(finish, "Roughness")
    if bump:
        normal = p.node("Bump", {"Distance": bump, "Height": height, "Strength": .61})
        p.connect(normal, "Normal")
    return color


def skin(name, lit, middle, shade, *, crease=(.04, .001, .021), mottling=.114):
    """Three diffuse washes with soft sheen and painted crease and flush fields."""
    p = Pigment(name, .57, .137, .086)
    uv = p.node("Attribute", {}, "Vector", attribute_name="rest")
    cloud = p.node("TexNoise", {"Vector": uv, "Scale": 4.2, "Detail": 2})
    freckles = p.node("TexNoise", {"Vector": uv, "Scale": 18.5, "Detail": 1.5})
    z = p.node("MapRange", {"Value": p.node("SeparateXYZ", {0: uv}, "Z"), "From Min": -1})
    base = p.mix((*shade, 1), (*middle, 1), p.ramp(z, .077, .347))
    base = p.mix(base, (*lit, 1), p.ramp(z, .59, .909, 0, .178))
    radial = p.node("VectorTransform", {0: uv}, vector_type="NORMAL",
                    convert_from="OBJECT", convert_to="WORLD")
    edge = p.node("LayerWeight", {"Normal": radial}, "Facing")
    base = p.mix(base, (*shade, 1), p.ramp(edge, .13, .583, 0, .916))
    # Alternate warm and cool washes without turning the belly pastel.
    base = p.mix(base, (*middle, 1), p.field("blush"))
    base = p.mix(base, (*lit, 1), p.field("flush"))
    base = p.mix(base, p.ramp(cloud, .26, .74, 1-mottling, 1+mottling), 1, "MULTIPLY")
    base = p.mix(base, (.72, .009, .104, 1), p.field("gloss"))
    base = p.mix(base, (.792, 1.049, 1, 1), p.ramp(z, .699, .858), "MULTIPLY")
    base = p.mix(base, (.251, .011, .072, 1), p.field("furrow"))
    base = p.mix(base, (.844, .064, .376, 1), p.field("bounce"))
    base = p.mix(base, (.305, .043, .195, 1), p.ramp(edge, .53, .97, 0, .289))
    base = p.mix(base, p.ramp(freckles, .28, .72, .921, 1.08), 1, "MULTIPLY")
    base = p.mix(base, (.72, .008, .065, 1), p.field("warmth"))
    warp = p.node("TexNoise", {"Vector": uv, "Scale": 11, "Detail": 2}, "Color")
    cell = p.node("VectorMath", {0: warp, "Scale": .039}, operation="SCALE")
    cell = p.node("VectorMath", {0: uv, 1: cell}, operation="ADD")
    grain = p.mix(pores(p, cell, 69), pores(p, cell, 32), p.field("coarse"))
    grain = math_node(p, "MULTIPLY", grain, p.ramp(cloud, .23, .73, .284, .699))
    height = math_node(p, "ADD", p.field("relief"), grain)
    base = relief(p, base, height, (.112, .002, .037), (.989, .281, .426),
                  amount=.57, rough=.549, bump=.00179, wet=p.field("wet"))
    base = p.mix(base, (*crease, 1), p.field("crease"))
    return p.finish(p.mix(base, (*SOCKET_COLOR, 1), p.field("liner")))


SOCKET_COLOR = (.033, .004, .036)


def socket(name="Socket", color=SOCKET_COLOR):
    """Low-reflectance tissue around the eye."""
    p = Pigment(name, .91, 0)
    p.shader["Base Color"].default_value = (*color, 1)
    return p.mat


def gum(name="Gum"):
    """Wet tissue darkening to a throat with increasing depth."""
    p = Pigment(name, .241, .285, .045)
    color = p.mix((.436, .045, .074, 1), (.039, .0005, .005, 1), p.field("recess"))
    color = p.mix(color, (.664, .064, .15, 1), p.field("tongue"))
    return p.finish(relief(p, color, p.field("relief"), (.091, .003, .02), (.701, .13, .214),
                           amount=.45, rough=.264, bump=.0013))


def eye_ball(name="Cornea", blue=(.079, .303, .819), iris=(.731, .011, .067)):
    """Soft blue globe with a ringed iris, pupil and one diffuse catchlight."""
    p = Pigment(name, .274, .036)
    body = p.mix((*blue, 1), (.018, .054, .19, 1), p.ramp(p.field("edge"), .46, 1.03))
    radius = p.field("iris")
    rim = (.057, .001, .034, 1)
    red = p.mix(rim, (*iris, 1), p.field("ruby"))
    red = p.mix(red, p.field("fibres"), 1, "MULTIPLY")
    red = p.mix(red, rim, p.ramp(radius, .68, .974))
    red = p.mix((.026, .0004, .009, 1), red, p.ramp(radius, .45, .56))
    color = p.mix(red, body, p.ramp(radius, .99, 1.05))
    color = p.mix(color, (.549, .65, 1, 1), p.field("reflection"))
    # The catchlight is a reflection, so it should not bounce onto the lid.
    camera = p.node("LightPath", {}, "Is Camera Ray")
    glint = p.node("Math", {0: camera, 1: p.ramp(p.field("glint"), .7, 1.23, 1, 0)}, operation="MULTIPLY")
    return p.finish(p.mix(color, (1.9, 1.9, 1.9, 1), glint))


def wear(angle, t, phase, *, horn):
    """Irregular cuts in a tapered surface. Return height and exposed fibres."""
    detail = growth_lines(angle, t, phase, rings=horn)
    cuts = np.zeros_like(detail)
    for j in range(4 if horn else 2):
        start = phase*.61+2.4*j
        level = .39+.257*sin(start*3)
        if horn:
            d = (t-level-.166*sin(angle-start))
            mark = wash(d, .013)*wash(1-cos(angle-start), .172)
        else:
            # A fine longitudinal fissure wanders out from the base of the tooth.
            direction = 1.571+.71*sin(start)+.14*sin(t*15+phase)+.047*sin(t*56)
            mark = wash(sin((angle-direction)*.5), .018)*wash(t-level, .155)
        cuts += mark
    return detail-.775*cuts, cuts


def _keratin(p, color, dry):
    uv = p.node("Attribute", {}, "Vector", attribute_name="grain")
    strands = p.node("TexNoise", {"Vector": uv, "Scale": 6.5, "Detail": 2})
    grain = p.ramp(strands, .24, .75, -.172, .186)
    height = math_node(p, "ADD", p.field("relief"), grain)
    color = p.mix(color, (.219, .075, .048, 1), p.field("stain"))
    return relief(p, color, height, (.023, .002, .019) if dry else (.133, .055, .039),
                  (.427, .262, .417) if dry else (.92, .857, .725),
                  amount=.52 if dry else .349, rough=.487 if dry else .33,
                  bump=.00175 if dry else .00089)


def ivory(name="Ivory"):
    """Streaked enamel with a grey-brown root."""
    p = Pigment(name, .3, .39, .09)
    color = p.mix((.27, .19, .15, 1), (.67, .655, .59, 1), p.ramp(p.field("length"), .01, .2))
    edge = p.node("LayerWeight", {}, "Facing")
    color = p.mix(color, (.146, .075, .076, 1), p.ramp(edge, .041, .578, 0, .97))
    color = p.mix(color, (.29, .153, .129, 1), p.ramp(p.field("length"), .6, 1, 0, .66))
    color = p.mix(color, (.994, .802, .603, 1), p.field("secondary"))
    color = p.mix(color, (1, 1, .981, 1), p.field("wet"))
    # Keep the contact shadow at the gum, letting light through the thin tips.
    p.finish(_keratin(p, color, False))
    output = p.tree.nodes["Material Output"].inputs["Surface"]
    bsdf = output.links[0].from_socket
    shadow = p.node("LightPath", {}, "Is Shadow Ray")
    thin = p.ramp(p.field("length"), .09, .34, 0, .94)
    transmission = p.node("Math", {0: shadow, 1: thin}, operation="MULTIPLY")
    mix = p.node("MixShader", {0: transmission, 1: bsdf, 2: p.node("BsdfTransparent", {})})
    p.tree.links.new(mix, output)
    return p.mat


def horn(name="Horn"):
    """Dusty plum horn with a mauve lit side and a broken stroke up the grain."""
    p = Pigment(name, .3, .27)
    normal = p.node("NewGeometry", {}, "Normal")
    light = p.node("VectorMath", {0: normal, 1: (-.43, -.75, .50)}, "Value", operation="DOT_PRODUCT")
    color = p.mix((.072, .004, .051, 1), (.173, .047, .139, 1), p.ramp(light, .39, 1))
    color = p.mix((.038, .001, .022, 1), color, p.ramp(p.field("length"), .045, .24))
    radial = p.node("Attribute", {}, "Vector", attribute_name="radial")
    radial = p.node("VectorTransform", {0: radial}, vector_type="NORMAL",
                    convert_from="OBJECT", convert_to="WORLD")
    axis = p.node("Attribute", {}, "Vector", attribute_name="axis")
    axis = p.node("VectorTransform", {0: axis}, vector_type="NORMAL",
                  convert_from="OBJECT", convert_to="WORLD")
    key = (-.34, -.893, .331)
    projection = p.node("VectorMath", {0: key, 1: axis}, operation="PROJECT")
    crosslight = p.node("VectorMath", {0: key, 1: projection}, operation="SUBTRACT")
    crosslight = p.node("VectorMath", {0: crosslight}, operation="NORMALIZE")
    across = p.node("VectorMath", {0: radial, 1: crosslight}, "Value", operation="DOT_PRODUCT")
    gleam = p.ramp(across, .851, 1)
    band = p.node("Math", {0: gleam, 1: 5}, operation="POWER")
    spot = p.node("Math", {0: band, 1: p.field("spot")}, operation="MULTIPLY")
    color = p.mix(color, (.364, .024, .153, 1), p.field("bounce"))
    color = p.mix(color, (.877, .752, 1, 1), spot)
    color = p.mix(color, (.367, .155, .253, 1), p.field("scuff"))
    return p.finish(_keratin(p, color, True))


class Surface:
    """Reusable smooth grid. Update coordinates and point fields on each pose."""
    def __init__(self, parent):
        self.parent = parent
        self.parts = {}

    def patch(self, name, mat, points, *, reverse=False, faces=None, **fields):
        """Create or pose a wrapped grid, optionally with custom quad indices."""
        rows, cols, _ = points.shape
        mesh = self.parts.get(name)
        if mesh is None:
            mesh = bpy.data.meshes.new(name)
            if faces is None:
                k = np.arange((rows-1)*cols).reshape(-1, cols)
                j = np.roll(k, -1, axis=1)
                faces = np.stack([k, j, j+cols, k+cols], axis=2)
                faces = faces.reshape(-1, 4)
            if reverse:
                faces = faces[:, ::-1]
            # A grid may collapse to a fan at poles or the corners of a slit.
            fans = np.flatnonzero(np.any(faces == np.roll(faces, 1, axis=1), axis=1))
            polygons = faces.tolist()
            for i in fans:
                polygons[i] = list(dict.fromkeys(polygons[i]))
            mesh.from_pydata(points.reshape(-1, 3).tolist(), [], polygons)
            mesh.polygons.foreach_set("use_smooth", np.ones(len(faces), dtype=bool))
            mesh.materials.append(mat)
            obj = bpy.data.objects.new(name, mesh)
            bpy.context.scene.collection.objects.link(obj)
            obj.parent = self.parent
            self.parts[name] = mesh
        else:
            mesh.vertices.foreach_set("co", np.ascontiguousarray(points, dtype="f").ravel())
        for field, values in fields.items():
            vector = values.ndim == 3
            attr = mesh.attributes.get(field) or mesh.attributes.new(
                field, "FLOAT_VECTOR" if vector else "FLOAT", "POINT")
            values = np.broadcast_to(values, points.shape if vector else points.shape[:2])
            attr.data.foreach_set("vector" if vector else "value", np.ascontiguousarray(values, dtype="f").ravel())
        mesh.update()
        return mesh


def eye(surface, name, mat, deform, center, size, iris, side, blink, lift):
    """Build a recessed globe. Return a displacement field for both moving lids."""
    cx, cz = center
    rx, rz = size
    ix, iz, radius = iris

    def contour(x, z, close):
        h = side*(x-cx)/rx
        k = (z-cz-.056*h-lift-.008*h*h+.014*wash(h+.878, .359))/rz
        # Round outside, pinched inside. Upper lid travels farther on a blink.
        k = (k+.39*close)/(1-.96*close)
        k -= .344*h*wash(h, .87)
        k /= np.clip(1+.165*h, .48, 1.35)
        return h, k, np.hypot(h, k)

    a = np.arange(192)[None, :]*pi/96
    t = np.linspace(.0001, 1, 84)[:, None]
    x = cx+rx*1.48*t*cos(a)
    z = cz+rz*1.56*t*sin(a)
    h, k, edge = contour(x, z, 0)
    depth = sqrt(1-x*x-z*z)-.001-.033*edge**2-.14*blink**8
    points = deform(xyz(depth, x, z), 1)
    iris_distance = np.hypot(x-ix, z-iz)/radius
    reflection = .431*wash(edge-.734, .132)*wash(h-.74, .34)*wash(k-.09, .58)
    reflection += .228*wash(edge-.725, .173)*wash(k+.691, .314)
    reflection *= np.clip((iris_distance-.9)*6, 0, 1)
    ruby = np.clip(.246+.828*(iz-z)/radius, 0, 1)
    ray = np.arctan2(z-iz, x-ix)+.062*sin(11*iris_distance)
    fibres = 1+.172*sin(34*ray)*sin(21*ray+4.7)+.084*cos(15*ray)
    surface.patch(name, mat, points, reverse=True, edge=edge, iris=iris_distance, fibres=fibres,
                  reflection=reflection, ruby=ruby,
                  glint=np.hypot(x-ix+.026, z-iz-.011)/.02)

    def lids(x, z):
        h, k, d = contour(x, z, blink)
        rim = d-1
        upper = .5+.5*np.tanh(k*2.8)
        deep = np.clip((1.13-d)*5, 0, 1)
        height = -.078*deep + .019*wash(rim-.229, .157)
        height += .109*upper*wash(rim-.481, .326)
        # A narrow contact band, then a lighter lower lid and a swollen upper roll.
        stain = np.clip((.256-rim)*10, 0, 1)
        stain += .33*wash(rim-.323, .078)*(1-upper)
        flush = upper*wash(rim-.567, .219)*(.68+.241*cos(h*4.76))
        flush += .167*(1-upper)*wash(rim-.517, .089)
        valley = .813*upper*wash(rim-.303, .15)
        liner = np.clip((1.157-d)*18, 0, 1)
        return height*(1-.84*blink**5), stain, flush, liner, valley
    return lids


def tooth(surface, name, mat, deform, root, radius, length, bend, side=1):
    """Sweep a curved, round-shouldered canine from its embedded root."""
    a = np.arange(96)[None, :]*pi/48
    t = np.linspace(0, 1, 67)[:, None]
    phase = root[1]*36.3+length*31
    height, cuts = wear(a, t, phase, horn=False)
    # Ease the last part of the taper into a rounded tip.
    r = radius*(1-t)**.877*sqrt(1-(1-t)**10)*1.318
    r *= 1+.53*wash(1-t, .107)
    r = r*(1+.061*cos(3*a+phase+t)+.024*height)
    d, x, z = root
    forward, across, hook = bend
    chip = .096*max(0, cos(phase))**4
    along = t*(1-chip*(.88+.117*cos(a+phase)*(1-t**28)))
    r = np.maximum(r, radius*chip*1.1*np.clip((1-t)*45, 0, 1))
    points = xyz(d+forward*sin(along*pi*.78)+r*sin(a)*(.827+.079*cos(phase)),
                 x+across*along+hook*along*(1-along)*4+r*cos(a), z-length*along*side)
    stain = (.485+.202*sin(phase))*wash(t-.181+.038*cos(7*a), .153)+.23*cuts
    surface.patch(name, mat, deform(points, side), reverse=side<0,
                  grain=xyz(cos(a), sin(a), t*.59), length=t, stain=stain, relief=height,
                  secondary=(.75 if side < 0 else 0)*wash(t-.65, .415),
                  wet=.48*wash(t-.356, .162)*wash(cos(a)+.24, .24))


def spike(surface, name, mat, deform, axis, radius, length, bend):
    """Plant a concave horn and return the skin roll and dark root fields."""
    a = np.arange(96)[None, :]*pi/48
    t = np.linspace(0, 1, 75)[:, None]
    tangent = np.cross([0, 0, 1] if abs(axis[2]) < .99 else [0, 1, 0], axis)
    tangent /= np.linalg.norm(tangent)
    ring = cos(a)[..., None]*tangent + sin(a)[..., None]*np.cross(axis, tangent)
    phase = 17*axis[0]+21*axis[1]+9*axis[2]
    height, _ = wear(a, t, phase, horn=True)
    chip = .23*max(0, sin(phase*1.72))**3
    # A flaked edge exposes lighter fibres along one side.
    flake = wash(1-cos(a-phase), .229)*wash(t-.742, .061)*max(0, cos(phase))
    # Resample instead of folding all the cut rings back onto the same plane.
    along = t*(1-chip*(.91+.106*sin(2*a+phase)*(1-t**23)))
    r = radius*(1-along)**(1.398+.119*cos(phase))*(1-.26*exp(-(t/.084)**2))*1.31
    r *= (1+.039*cos(5*a+2*t)+.024*sin(3*a+12*t)+.047*height-.461*flake)*np.clip(65*(1-t), 0, 1)
    embed = min(.05, length*.146)
    lean = tangent*(.128*sin(phase)) + np.cross(axis, tangent)*(.118*cos(phase*2))
    points = (axis*(1-embed+(length+embed)*along)[..., None]+ring*r[..., None]
              +bend*(t**2)[..., None]+lean*length*(t**1.59)[..., None])
    side = 1 if axis[2] > 0 else -1
    first = .358+.088*sin(phase)+.031*sin(4*a+phase)
    second = first+.178+.041*cos(phase+3*a)
    spot = 1.02*wash(t-first, .054)+(.772+.168*cos(phase))*wash(t-second, .079)
    spot *= .81+.19*sin(10*a+phase+16*t)
    surface.patch(name, mat, deform(points, side), grain=xyz(cos(a), sin(a), t*.668), length=t, relief=height,
                  radial=ring, axis=axis[None, None, :], spot=spot,
                  scuff=.7*flake+chip*3.8*wash(t-1, .031)*(1+.09*cos(8*a)),
                  bounce=.27*wash(t-.215, .082)*(.7+.3*cos(a+phase)))

    def collar(unit):
        distance = sqrt(np.maximum(0, 2-2*np.sum(unit*axis, axis=-1)))/radius
        local = distance < 2.34
        patch = unit[local]
        az = np.arctan2(patch @ np.cross(axis, tangent), patch @ tangent)
        radial = distance[local]
        folds = sin(10*az+.72*sin(3*az)+phase+radial*1.65)
        folds *= .79+.36*cos(3*az-phase)
        ripple = np.zeros_like(distance)
        ripple[local] = (folds-.29*cos(17*az+phase))*wash(radial-1.453, .518)
        rim = wash(distance-1.221+.044*ripple, .182)
        bank = wash(distance-1.55, .19)
        form = .139*rim-.062*bank+.058*ripple
        return radius*form, .969*wash(distance-1.023, .145), .129*rim, form*3.39
    return collar
