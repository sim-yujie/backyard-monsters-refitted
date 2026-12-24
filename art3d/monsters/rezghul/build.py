"""Rezghul. Dimensions in battle pixels, +X toward the bite."""

from itertools import pairwise
from math import acos, cos, exp, pi, radians, sin, tau

import bpy
import paint
from mathutils import Vector as V

pieces = {}
# Foreshorten just the hit in profile, about the shoulder, keeping the claws full size.
REACH = "1-strike*(.155*cos(turn)**4-.12*max(0,-cos(turn))**24)"


def mesh(name, rings, mat, closed=True, caps=True):
    n = len(rings[0])
    points = [p for ring in rings for p in ring]
    if name in pieces:
        obj = pieces[name]
        obj.data.vertices.foreach_set("co", [a for p in points for a in p])
        obj.data.update()
        return obj
    faces = []
    for i in range(len(rings) - 1):
        for j in range(n if closed else n - 1):
            a, b = i * n + j, i * n + (j + 1) % n
            faces.append((a, b, b + n, a + n))
    if closed and caps:
        faces.extend([tuple(reversed(range(n))), tuple(range(len(points) - n, len(points)))])
    data = bpy.data.meshes.new(name)
    data.from_pydata(points, [], faces)
    data.materials.append(mat)
    data.polygons.foreach_set("use_smooth", [True] * len(faces))
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = mount
    pieces[name] = obj
    return obj


def angles(n):
    return [tau * i / n for i in range(n)]


def tube(name, path, mat, n=18, steps=4):
    path = spline(path, steps)
    rings = []
    pts = [V(p[:3]) for p in path]
    up = V((0, 1, 0))
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(0, i - 1)]).normalized()
        if abs(d.dot(up)) > 0.99:
            up = V((1, 0, 0)) if abs(d.x) < 0.9 else V((0, 0, 1))
        v = d.cross(up).normalized()
        up = v.cross(d)
        r = max(0.008, path[i][3])
        rings.append([p + r * (cos(a) * up + sin(a) * v) for a in angles(n)])
    return mesh(name, rings, mat)


def oval(name, p, r, mat):
    return mesh(
        name,
        [
            [
                (p[0] + r[0] * cos(t) * cos(a), p[1] + r[1] * cos(t) * sin(a), p[2] + r[2] * sin(t))
                for a in angles(24)
            ]
            for t in [(i / 12 - 0.5) * 3.13 for i in range(13)]
        ],
        mat,
    )


def spline(path, steps):
    # Cardinal spline through centres and radii together.
    points = [V(p) for p in path]
    out = []
    for i, (a, b) in enumerate(pairwise(points)):
        m = (b - points[max(i - 1, 0)]) * 0.5
        n = (points[min(i + 2, len(points) - 1)] - a) * 0.5
        for j in range(steps):
            t = j / steps
            out.append(a.lerp(b, t * t * (3 - 2 * t)) + t * (1 - t) * ((1 - t) * m - t * n))
    return out + [points[-1]]


def rgb(code):
    return tuple((v / 255) ** 2.2 for v in bytes.fromhex(code))


def skin(name, light, mid, shade, crease=0.76):
    mottling = 0.15 if name == "Back" else 0.11
    mat = paint.skin(name, rgb(light), rgb(mid), rgb(shade), mottling=mottling, crease=crease)
    for node in mat.node_tree.nodes:
        if node.type == "AMBIENT_OCCLUSION":
            node.inputs["Distance"].default_value = 0.32
        if node.type == "MAP_RANGE" and abs(node.inputs["From Min"].default_value - 0.48) < 0.001:
            node.inputs["From Min"].default_value = {"Copper": .81, "Back": .63}.get(name, .76)
            node.inputs["From Max"].default_value = 1.1 if name == "Copper" else 1.02
    # A narrow warm plane on the shaded side breaks up the larger masses.
    if name in ("Copper", "Fold", "Horn", "Back"):
        tree = mat.node_tree
        node, mix = paint._brushes(tree)
        shader = tree.nodes["Principled BSDF"]
        color = shader.inputs["Emission Color"].links[0].from_socket
        normal = node("NewGeometry", {}, "Normal")
        reflected = node("VectorMath", {0: normal, 1: (0.81, 0.29, 0.51)}, "Value", operation="DOT_PRODUCT")
        edge = node("MapRange", {"Value": reflected, "From Min": 0.71, "From Max": 1})
        warm = (.29, .095, .036, 1) if name == "Back" else (.16, .079, .036, 1)
        tree.links.new(mix(color, warm, edge, "ADD"), shader.inputs["Emission Color"])
    return mat


def magic(mat, whirlpool):
    """Paint the vortex onto the solid belly. As in the sheet, it turns to face
    the observer. Crackle is in object space and reaches out onto the webs."""
    global center, spin, surge
    tree = mat.node_tree
    node, mix = paint._brushes(tree)
    shader = tree.nodes["Principled BSDF"]
    color = shader.inputs["Emission Color"].links[0].from_socket

    def math(op, a, b=0):
        return node("Math", {0: a, 1: b}, operation=op)

    def add(a, b):
        return math("ADD", a, b)

    def mul(a, b):
        return math("MULTIPLY", a, b)

    def ramp(x, a, b):
        return node("MapRange", {"Value": x, "From Min": a, "From Max": b}, interpolation_type="SMOOTHSTEP")

    pos = node("TexCoord", {}, "Object")
    noise = node("TexNoise", {"Vector": pos, "Scale": 0.83, "Detail": 3})
    offset = node("VectorMath", {0: noise.node.outputs["Color"], 1: (1.6,) * 3}, operation="MULTIPLY")
    cracked = node("VectorMath", {0: pos, 1: offset}, operation="ADD")
    forks = node("TexVoronoi", {"Vector": cracked, "Scale": 0.145}, feature="DISTANCE_TO_EDGE")
    bolt = mul(ramp(forks, 0.047, 0.002), ramp(noise, 0.38, 0.64))
    glow = (0.085, 1.97, 0.90, 1)
    if whirlpool:
        rel = node("VectorMath", {0: pos}, operation="SUBTRACT")
        center = rel.node.inputs[1]
        view = node(
            "VectorTransform", {0: rel}, vector_type="VECTOR", convert_from="OBJECT", convert_to="CAMERA"
        )
        x = node("SeparateXYZ", {0: view}, "X")
        y = x.node.outputs["Y"]
        r = mul(10, math("SQRT", add(mul(x, x), mul(y, y))))
        theta = math("ARCTAN2", y, x)
        phase = add(theta, 0)
        spin = phase.node.inputs[1]
        whirl = add(mul(phase, 3), mul(r, 2.94))
        ridge = math("SINE", add(whirl, mul(noise, 4.2)))
        eddy = add(r, add(mul(ridge, 0.51), mul(noise, 1.38)))
        band = mul(ramp(eddy, 2.7, 4.6), ramp(eddy, 6.72, 4.54))
        band = mul(band, add(0.52, mul(0.48, math("SINE", add(mul(whirl, 2), mul(noise, 6.2))))))
        power = add(band, mul(bolt, 0.88))
        intensity = mul(power, 1)
        surge = intensity.node.inputs[1]
        color = mix(color, glow, intensity, "ADD")
        color = mix((0.0005, 0.003, 0.003, 1), color, ramp(eddy, 2.47, 4.18))
    else:
        color = mix(color, glow, mul(bolt, 0.63), "ADD")
    tree.links.new(color, shader.inputs["Emission Color"])
    tree.links.new(mix(color, (0.2, 0.2, 0.2, 1), 1, "MULTIPLY"), shader.inputs["Base Color"])


def empty(name, parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    return obj


def build():
    pieces.clear()
    global root, mount, skull, hide, rust, ivory, horn, gums, pit, eye, green, web, dusk, bead, glint
    global arms, wrists, back, bone, spur, dorsal
    root = mount = empty("Float")
    arms = {s: empty("Reach", root) for s in [-1, 1]}
    wrists = {s: empty("Wrist", arms[s]) for s in arms}
    root.scale = (0.1,) * 3
    skull = empty("Bite", root)
    dorsal = empty("Dorsal", root)
    hide = skin("Copper", "fb813b", "642514", "240610")
    back = skin("Back", "ff884f", "af3408", "480416", .94)
    tree = back.node_tree
    node, mix = paint._brushes(tree)
    fringe = node("Attribute", {}, "Fac", attribute_name="fringe")
    emission = tree.nodes["Principled BSDF"].inputs["Emission Color"]
    # Broken highlights on the convex skin planes.
    normal = node("NewGeometry", {}, "Normal")
    sheen = node("VectorMath", {0: normal, 1: (-.29, -.84, .46)}, "Value", operation="DOT_PRODUCT")
    gloss = node("MapRange", {"Value": sheen, "From Min": .955, "From Max": 1})
    lit = mix(emission.links[0].from_socket, (.48, .18, .09, 1), gloss, "ADD")
    tint = mix((0.002, 0.038, 0.032, 1), (0.03, 1.16, 0.65, 1), fringe)
    tree.links.new(mix(lit, tint, fringe), emission)
    spur = skin("Spur", "fffae1", "f4d8a0", "9b6440", .62)
    bone = skin("Spine", "fff5c9", "cc925b", "683220", 0.41)
    rust = skin("Fold", "952f19", "3a0e11", "1c0510")
    ivory = skin("Ivory", "fff7cf", "e6c18b", "886342", 0.36)
    horn = skin("Horn", "f1bf83", "945832", "532519", 0.54)
    gums = skin("Palate", "983932", "541115", "180408")
    pit = skin("Throat", "2a0b11", "120407", "060304")
    eye = skin("Eye", "492416", "1c0807", "060305")
    glint = skin("Glint", "ffffdd", "ffe592", "fc822c", 0.1)
    green = skin("Apparition", "38efab", "059e69", "012623", 0.55)
    web = skin("Membrane", "31ab85", "046551", "051a21")
    dusk = skin("Abyss", "278478", "103541", "0c0c24")
    bead = skin("Obsidian", "615078", "211632", "080616")
    magic(green, True)
    magic(web, False)
    return root


def face(opening, blink):
    # Loft the skull into the turned lip and fold it back inside the mouth.
    # Curving the corners back around the cheeks exposes both combs in profile.
    def rim(a):
        u, v = cos(a), sin(a)
        y = abs(u) ** 0.69 * (1 if u > 0 else -1)
        z = abs(v) ** 0.69 * (1 if v > 0 else -1)
        return V(
            (6.4 - 5.05 * y * y + 0.56 * z, 5.6 * y, -0.5 + z * (3.54 + 0.4 * sin(pi * y) ** 2) * opening)
        )

    arc = [rim(a) for a in angles(80)]

    def loop(f, depth=0, flatten=1, lift=0):
        return [(x * flatten + depth, y * f, z * f + lift) for x, y, z in arc]

    cheeks = [
        loop(0.22, -5, 0, 1),
        loop(0.78, -3.8, 0.04, 0.7),
        loop(1, -2, 0.07, 0.45),
        loop(1.07, -1, 0.56, 0.18),
        loop(1.05, -0.47, 0.88),
        loop(1.035, 0.08),
        loop(0.99, 0.26),
        loop(0.937, 0.03),
        loop(0.91, -0.44),
    ]
    mesh("Jowls", cheeks, hide, caps=False)
    mesh(
        "Mouth",
        [
            cheeks[-1],
            loop(0.88, -0.47, 0.89),
            loop(0.83, -0.34, 0.74),
            loop(0.77, -0.42, 0.65),
            loop(0.69, -0.2, 0.51),
        ],
        gums,
        caps=False,
    )
    mesh(
        "Gullet",
        [
            loop(0.69, -0.2, 0.51),
            loop(0.57, -0.29, 0.41),
            loop(0.5, -0.12, 0.33),
            loop(0.35, -0.23, 0.22),
            loop(0.001, 0.34, 0),
        ],
        pit,
        caps=False,
    )
    # Gum line to inward-curved needle tip.
    for side in [-1, 1]:
        for j in range(10):
            y = (j - 4.5) * 0.202
            a = side * acos(abs(y) ** (1 / 0.69) * (1 if y > 0 else -1))
            x, w, h = rim(a)
            h *= 0.91
            x -= 0.58
            w *= 0.924
            length = (
                (2.04 + 1.07 * abs(y) + 0.37 * cos(5 * j) - 1.34 * (abs(y) > 0.9))
                * (1 if side > 0 else 0.84)
                * min(1, opening)
            )
            shape = [
                (-0.038, -0.16, 0.275),
                (0.08, 0, 0.405),
                (0.4, 0.16, 0.335),
                (0.74, 0.12, 0.195),
                (1, -0.08, 0.01),
            ]
            tube(
                f"Fang {side} {j}",
                [(x + bow, w * (1 - 0.025 * t), h - side * length * t, r) for t, bow, r in shape],
                ivory,
            )
    high = 3.42 * opening - 0.5
    oval("Crown", (1, 0, high + 1.02), (4.77, 4.68, 2.33), hide)
    for s in (-1, 1):

        def feature(label, points, mat, s=s):
            tube(label + str(s), [(x, s * y, z + high, r) for x, y, z, r in points], mat)

        def dot(label, x, y, z, r, mat, s=s):
            oval(label + str(s), (x, y * s, z + high), r, mat)

        feature(
            "Ear",
            [
                (0, 3.2, 0.3, 1.54),
                (-0.12, 4.95, 0.6, 1.32),
                (-1.5, 6.8, 1.42, 0.62),
                (-2.44, 7.58, 2.16, 0.02),
            ],
            rust,
        )
        feature("Ear fold", [(1, 3.7, 0.32, 0.63), (0.78, 5.36, 0.91, 0.52), (-1.45, 6.94, 1.65, 0.06)], hide)
        feature("Horn root", [(-0.7, 2, 1.44, 1.5), (-1.4, 2.66, 2.44, 1.26), (-2, 2.82, 2.91, 0.84)], rust)
        feature(
            "Horn",
            [
                (-1.48, 2.63, 2.51, 1),
                (-2.36, 2.99, 3.43, 0.85),
                (-3.59, 3.52, 5.26, 0.53),
                (-5.15, 4.03, 6.53, 0.02),
            ],
            horn,
        )
        dot("Socket", 4.52, 2.13, 0.96, (1.14, 1.48, 1.26), rust)
        dot("Eye", 5.11, 2.26, 1.18, (0.94, 1.17, 0.97 * blink), eye)
        dot("Iris", 5.86, 2.49, 1.1, (0.36, 0.52, 0.47 * blink), glint)
        dot("Pupil", 6.18, 2.58, 1.09, (0.12, 0.17, 0.34 * blink), eye)
        feature(
            "Brow",
            [
                (5.88, 0.24, 0.48, 0.39),
                (5.78, 1.14, 1.09, 0.66),
                (4.99, 2.71, 2.04, 0.64),
                (3.8, 3.88, 1.68, 0.46),
                (2.54, 4.23, 0.75, 0.25),
            ],
            hide,
        )
        feature("Sneer", [(6.01, 0.24, 0.49, 0.25), (5.92, 0.74, 0.88, 0.26), (5.64, 1.1, 0.76, 0.12)], rust)
        for i in range(3):
            dot("Scale" + str(i), 3.46 - i * 1.11, 1.22 + 0.18 * i, 2.54 + 0.28 * i, (0.45,) * 3, rust)
    tube(
        "Crest",
        [
            (5.56, 0, high + 0.4, 0.3),
            (4, 0, high + 2.35, 0.8),
            (1.8, 0, high + 3, 0.71),
            (-1, 0, high + 3.85, 0.02),
        ],
        hide,
    )


def spine(body):
    def ridge(name, path, mat):
        origin = body(*path[0][:3])
        obj = tube(name, [(*body(*p[:3]) - origin, p[3]) for p in path], mat, 16)
        obj.location = origin
        data = obj.data
        if mat == spur and "crease" not in data.attributes:
            depth = [max(0, 1 - (v.index // 16) / 7) for v in data.vertices]
            data.attributes.new("crease", "FLOAT", "POINT").data.foreach_set("value", depth)

    def marked(name, rings, crease, fringe=None):
        data = mesh(name, rings, back, closed=fringe is None).data
        if "crease" not in data.attributes:
            data.attributes.new("crease", "FLOAT", "POINT").data.foreach_set("value", crease)
            if fringe:
                data.attributes.new("fringe", "FLOAT", "POINT").data.foreach_set("value", fringe)

    # Loft the whole back from the narrow waist into the nape. The
    # blades wrap the rib cage, outside the two long spinal muscles.
    rings, crease = [], []
    for x, width, bottom, top in spline([
        (-13.8, .2, 18.8, 19.2),
        (-12, 2.35, 19.65, 22),
        (-9, 4.25, 20.7, 25.7),
        (-6, 6.15, 21.6, 28.4),
        (-3, 7.25, 22, 30.1),
        (0, 7.25, 21.9, 31.25),
        (2, 6.4, 21.7, 31.1),
        (5, 4, 23, 29.6),
        (6, 1, 25, 27),
    ], 12):
        ring = []
        for a in angles(128):
            u, v = cos(a), sin(a)
            y = width * u
            d = abs(y)
            upper = max(0, v)
            z = bottom + (top - bottom) * (.53 + .47 * (1.12 * upper**.7 + min(v, 0)))
            taper = min(1, width / 3.8) * min(1, max(0, v + .65))
            # The cords converge towards the waist. Sink a crease outside
            # each cord and roll the scapula into the oblique below it.
            channel = exp(-(d / .9)**2)
            axis = min(2.12, .41 * width)
            cord = exp(-((d - axis) / 1.03)**2)
            valley = exp(-((d - axis - 1.23) / .45)**2) * upper
            sweep = x + 5.5 - .55*d
            blade = exp(-(sweep / 3.17)**2 - ((d - 5.25) / 2.71)**2)
            flank = exp(-((sweep + 4.45) / 1.61)**2 - ((d - 4.4) / 2.4)**2)
            fold = exp(-((sweep + 2.84) / .58)**2) + .65 * exp(-((sweep - 2.95) / .5)**2)
            fold *= min(1, max(0, d - axis))
            # Short, irregular compression lines die out on the high planes.
            wrinkle = sin(5.95 * sweep + .8 * sin(1.9*d + .3*x) + .35*y)
            pinch = (fold + valley + .34 * cord + .45 * blade) * max(0, wrinkle)**2
            relief = 2.23 * blade + 1.06 * flank + upper * (.98 * cord - .86 * channel)
            relief -= .48 * valley + .62 * fold + .21 * pinch
            ring.append(body(x, y + u * taper * relief, z + v * taper * relief))
            shadow = min(.73, max(0, (-x - 5) * .09))
            crease.append(shadow + taper * (channel + .74*valley + .68*fold + .6*pinch))
        rings.append(ring)
    marked("Back", rings, crease)

    # The hide turns under in one strip. Each tear has an offset lip
    # and a short return, with green reflected up from inside the hem.
    edge = [
        (-1, 6.9, 24, .1), (-3.1, 7.1, 24, 2.9), (-4, 6.9, 23.7, 2.4),
        (-4.8, 6.5, 23.5, .6), (-5.4, 6.4, 23.3, 3.6), (-6.6, 6, 23, 4.2),
        (-7.4, 5.4, 22.8, 1.1), (-8, 5, 22.6, 2.9), (-9, 4.3, 22.3, 2.45),
        (-10, 3.4, 21.8, 1), (-10.8, 1.95, 21.55, 2.4), (-11.7, 1, 21.3, 3.6),
    ]
    edge.append((-12, 0, 20.8, 3.1))
    edge += [(x, -y, z, h) for x, y, z, h in edge[-2::-1]]
    strips, crease, fringe = [], [], []
    for t, curl, light in [(0, -1, 0), (.36, -.21, 0), (.77, .23, .22), (1, .13, .76),
                            (.95, -.12, .97), (.7, -.34, .85), (0, -1.4, .47)]:
        strip = []
        for x, y, z, h in reversed(edge):
            drop = h * (1 + .16*sin(2.7*y))
            roll = curl + .15 * sin(2*y)
            strip.append(body(x - t * (drop + .9) - roll, y * (1 + .13*roll), z + 1.3*(1-t) - t * drop))
            crease.append(.55 + .43*t + .24*(h < 1.5))
            fringe.append(light)
        strips.append(strip)
    marked("Hem", strips, crease, fringe)
    for s in (-1, 1):
        for i, (x, y, z, r) in enumerate([
            (.6, 3.95, 31.18, .61), (-3.4, 5.45, 30.59, .7),
        ]):
            ridge(f"Barb {s} {i}", [
                (x + .4, s*y, z - 1.6, r),
                (x, s*(y + .38*r), z + .52*r, .84*r),
                (x - .8*r, s*(y + 1.6*r), z + 1.6*r, .52*r),
                (x - 2*r, s*(y + 2.8*r), z + 2.1*r, .01),
            ], spur)
    for i, (x, z, r) in enumerate([
        (2, 30.8, .82), (-1.4, 30.85, 1.03), (-5.3, 28.4, 1.03),
        (-8.5, 25.6, .88), (-10.7, 23.2, .76), (-12.7, 20.9, .56),
        (-13.9, 19.7, .46),
    ]):
        ridge(f"Root {i}", [
            (x + .6, 0, z - 1.6*r, 1.4*r), (x, 0, z, 1.32*r), (x - .4*r, 0, z + .69*r, .8*r)
        ], rust)
        ridge(f"Spur {i}", [
            (x, 0, z, 1.1*r),
            (x - .42*r, 0, z + .94*r, .86*r),
            (x - 1.44*r, 0, z + 1.92*r, .39*r),
            (x - 2.95*r, 0, z + 2.56*r, .01),
        ], spur)

    # Raise the main spur clear of the horns as the neck turns away.
    crown = pieces["Spur 0"]
    if not crown.animation_data:
        turn_driver(crown, "scale", 2, "1+2.14*min(1,(1.44-.57*strike)*max(0,sin(turn)))", "strike")


def limb(s, a, b, c, rear, grip):
    global mount

    def stroke(name, path, mat=hide):
        tube(name + str(s), [(*p, r) for p, r in path], mat)

    out = V((0, s, 0))
    up = V((0, 0, 1))
    stroke("Upper", [(a, 2.37), (a.lerp(b, 0.22), 3.15), (a.lerp(b, 0.61), 2.24), (b, 1.84)])
    stroke("Biceps", [(a, 1), (a.lerp(b, 0.48) + V((1.62, 0, -0.65)), 1.94), (b, 1.16)])
    stroke(
        "Deltoid",
        [
            (a - out * 2, 1.95),
            (a + 1.14 * up, 3.09),
            (a.lerp(b, 0.34) + 1.43 * up, 2.36),
            (a.lerp(b, 0.68), 0.62),
        ],
    )
    stroke("Forearm", [(b, 1.87), (b.lerp(c, 0.27), 2.17), (b.lerp(c, 0.75), 1.41), (c, 1.13)])
    for i in (-1, 1):
        stroke(
            "Sinew" + str(i),
            [
                (b, 0.68),
                (b.lerp(c, 0.31) + out * 1.69 + i * 0.65 * up, 0.81),
                (b.lerp(c, 0.65) + out * 1.38 + i * 0.42 * up, 0.58),
                (c, 0.43),
            ],
        )
    oval("Joint" + str(s), b, (2.07, 2.04, 1.98), hide)
    stroke("Elbow", [(b, 1.56), (b + out * 1.47, 1), (b + out * 2.5 + V((-1, 0, 0.36)), 0.05)], rust)
    stroke(
        "Triceps",
        [(a - out, 1), (a.lerp(b, 0.44) + V((-1.72, 0, 0.22)), 1.61), (b - up * 0.46, 1.25), (b - up, 0.5)],
    )
    for k, (distance, offset, size) in enumerate(
        ((0.26, 1.14, 0.57), (0.36, 0.68, 0.35), (0.26, 0.28, 0.44))
    ):
        p = a.lerp(b, distance) + out * offset + up * 3.04 + V((1.45, 0, 0.01))
        oval(f"Knob {s} {k}", p, (size,) * 3, rust)
    for i, (p, direction, size) in enumerate((
        (a + 2.92 * up + out, up + .78 * out, .94),
        (a.lerp(b, .34) + 2.7 * up + 1.32 * out, up + 1.42 * out, .64),
        (b + 1.46 * out, .44 * up + out, .81),
        (b.lerp(c, .27) + 1.57 * out + 1.15 * up, 1.4 * up + out, .72),
        (b.lerp(c, .56) + 1.29 * out + .95 * up, 1.3 * up + out, .52),
    )):
        ray = direction.normalized() * size
        hook = V((-size, 0, 0))
        stroke(f"Burr {i}", [(p - .5*ray, size), (p + .64*ray, .85*size), (p + ray, .57*size)], rust)
        stroke(f"Quill {i}", [
            (p + .5*ray, .75*size), (p + 1.6*ray + .32*hook, .58*size),
            (p + 2.45*ray + hook, .32*size), (p + 3*ray + 1.9*hook, .01),
        ], bone)
    # Fan the claws up in rear views so the forearm doesn't hide the hand.
    mount = wrists[s]
    mount.location = c
    if not mount.animation_data:
        turn_driver(mount, "scale", 0, f"1/({REACH})", "strike")
        for axis, expr in [
            (1, f"(-1.03*max(0,sin(turn))+.36*max(0,{s}*cos(turn))**6)*flex"),
            (2, f"{s * 0.49}*max(0,sin(turn))*flex"),
        ]:
            turn_driver(mount, "rotation_euler", axis, expr, "flex")
    c = V()
    forward = V((s * 0.48, 0, 1) if rear else (1, -s * 0.21, 0.03)).normalized()
    spread = V((0, s, 0.0) if rear else (0, s * 0.94, 0.78))
    stroke(
        "Palm", [(c - forward * 2, 1.33), (c, 2.04), (c + forward * 1.2, 1.74), (c + forward * 1.88, 0.44)]
    )
    for i in [-1, 0, 1]:
        v = i * spread
        bend = V((-s, 0, 0)) if rear else V((0, 0, -1))
        angle = forward * (1 if i == 0 else 0.76)
        knuckle = c + angle * 1.78 + v * 1.84
        mid = c + angle * (3.32 - 0.7 * grip) + v * (3.42 - 0.86 * grip) - bend * (1.02 - grip)
        tip = c + angle * (4.53 - grip) + v * (4.23 - 1.4 * grip) + bend * (0.16 + grip)
        stroke("Finger" + str(i), [(c, 1.11), (knuckle, 1.08), (mid, 0.81), (tip, 0.69)], hide)
        stroke("Nail bed" + str(i), [(mid.lerp(tip, 0.62), 0.79), (tip, 0.68)], rust)
        stroke(
            "Talon" + str(i),
            [
                (tip - 0.21 * angle, 0.55),
                (tip + angle * 0.82 + bend * 0.39, 0.55),
                (tip + angle * (1.84 - grip) + bend * 1.56 - out * 0.46, 0.34),
                (tip + angle * (1.77 - 2 * grip) + bend * 3.08 - out * (1.11 if not rear else 0.65), 0.01),
            ],
            ivory,
        )

    mount = arms[s]


def drape(s, rib, a, b, c, rear, hit):
    cloth = []
    for j in range(10):
        v = j / 9
        strip = []
        for i in range(57):
            t = i / 56
            attach = a.lerp(b, t * 2) if t < 0.5 else b.lerp(c, (t - 0.5) * 2)
            drop = sin(t * pi)
            fray = 0.85 * sin(44 * t) + 0.44 * sin(94 * t) + 1.5 * max(0, sin(31 * t)) ** 9
            trail = 0 if rear else -6.28
            if hit:
                trail -= 2.8 * fray + 9 * (1 - t)
                fray += 1.8 * max(0, sin(31 * t)) ** 6 - 1.65
            flare = 4.7 if hit else 1.96
            edge = rib.lerp(c, t) + V((trail * drop, flare * s * drop, -drop * (0.66 + fray + 4.6 * t**2)))
            strip.append(
                attach.lerp(edge, v)
                + V((0.6 * sin(t * 22) * v, -s * 0.4 * sin(24 * t + v), 0.4 * sin(17 * t) * v))
            )
        cloth.append(strip)
    obj = mesh("Tatters" + str(s), cloth, web, False)
    if not obj.modifiers:
        thick = obj.modifiers.new("Hem", "SOLIDIFY")
        thick.thickness = 0.19


def tail(body, wave):
    # The strong bands diminish where the tail joins the belly.
    path = [
        (-19, 0, 5.47, 1.35),
        (-15.7, 0, 4.94, 2),
        (-12, 0, 5.5, 2.8),
        (-9, 0, 7.38, 3.52),
        (-6, 0, 10, 4.43),
        (-4, 0, 13, 5.4),
        (-2, 0, 16, 6.4),
        (0, 0, 19, 7.1),
        (0, 0, 22, 7.27),
        (0, 0, 24, 6.66),
        (0, 0, 26, 5.35),
        (0, 0, 28, 0.51),
    ]
    parts = []
    for x, y, z, r in path:
        y = wave(x)
        # Lift the lowest coils with the lateral swing to clear the cell edge.
        z += .28 * max(0, -6 - y)
        p = V((x, y, z)).lerp(body(x, y, z), min(1, max(0, (z - 7) / 13)))
        parts.append((*p, r))
    rings = []
    for i, (x, y, z, r) in enumerate(spline(parts, 10)):
        band = max(0, 1 - i / 89)
        r *= 1 + band * (0.092 * sin(i * 0.94) - 0.111 * max(0, cos(i * 0.94)) ** 4)
        rings.append((x, y, z, r))
    surface = []
    for i, (x, y, z, r) in enumerate(rings):
        tilt = max(0, min(1, (i - 14) / 52)) * pi * 0.5
        slope = wave(x - 0.5) - wave(x + 0.5)
        course = V((cos(tilt), -slope * cos(tilt), sin(tilt))).normalized()
        v = course.cross(V((0, 1, 0))).normalized()
        u = v.cross(course)
        loop = []
        for a in angles(52):
            roll = 0.13 * sin(a * 3 + i * 0.67) + 0.09 * sin(a * 7 - i * 0.34)
            edge = 1 + 0.02 * sin(a * 5 + 0.32 * i) + 0.011 * cos(11 * a - i * 0.22)
            loop.append(V((x, y, z)) + (cos(a) * u + sin(a) * v) * (r * edge) + roll * course)
        surface.append(loop)
    # Swing the tip across the view on the rear turn. Bend the middle
    # in the opposite direction so the coil clears the belly in projection.
    lift = "max(0,min(1,(sin(turn)+.4*cos(turn)-.27)*1.33))"
    swing = "max(0,min(1,(sin(turn)-.15)*2.05))*max(0,.27+1.05*cos(turn))"
    offsets = (
        ("Sweep", V((-2, -5.2, 3.33)), lift),
        ("Across", V((16, 0, 0)), f"{swing}*cos(turn)"),
        ("Around", V((0, -16, 0)), f"{swing}*sin(turn)"),
    )
    obj = mesh("Tail", surface, green)
    if not obj.data.shape_keys:
        obj.shape_key_add(name="Basis")
        for name, _, expression in offsets:
            key = obj.shape_key_add(name=name)
            key.slider_min = -1
            turn_driver(key, "value", -1, expression)
    basis, *keys = obj.data.shape_keys.key_blocks
    for i, ring in enumerate(surface):
        amount = max(0, 1 - i / 63) ** 1.35
        bend = max(0, 1 - i / 54)
        sweep = bend ** 1.65 - .04 * sin(pi * bend) + .045 * sin(tau * bend)
        for j, p in enumerate(ring):
            index = i * len(ring) + j
            point = p + V((0, 0, -1.36 * amount))
            basis.data[index].co = point
            for key, (_, offset, _), weight in zip(keys, offsets, (amount, sweep, sweep)):
                key.data[index].co = point + offset * weight
    base = V(parts[0][:3])
    oval("Bead", V(), (1.9,) * 3, bead)
    curl = [
        (0, 0, 0, 1),
        (-1.2, -0.66, 2, 0.93),
        (-1, -0.9, 4.98, 0.85),
        (0.85, 0.0, 6, 0.74),
        (2.51, 1, 4.85, 0.65),
        (2.21, 0.83, 3.6, 0.57),
        (1.32, 0.36, 3.58, 0.44),
        (1, 0.2, 4.45, 0.06),
    ]
    tube("Curl", curl, dusk)

    for key in ["Bead", "Curl"]:
        part = pieces[key]
        part.delta_location = base
        if not part.animation_data:
            turn_driver(part, "rotation_euler", 2, "1.65*max(0,sin(turn)+.45*cos(turn))")
            for axis in range(3):
                terms = [f"{v[axis]:g}*({expr})" for _, v, expr in offsets if v[axis]]
                if axis == 2:
                    terms.append("-1.36")
                turn_driver(part, "location", axis, "+".join(terms))


def turn_driver(obj, prop, axis, expression, *controls):
    driver = obj.driver_add(prop, axis).driver
    turn = driver.variables.new()
    turn.name = "turn"
    turn.targets[0].id = root.parent
    turn.targets[0].data_path = "rotation_euler[2]"
    for name in controls:
        var = driver.variables.new()
        var.name = name
        var.targets[0].id = root
        var.targets[0].data_path = f'["{name}"]'
    driver.expression = expression


def pose(row_name, phase):
    global mount
    walk = row_name == "walk"
    idle = row_name == "idle"
    t = tau * phase
    breath = sin(t) if idle else 0
    sweep = sin(t) if walk else 0
    frame = round(phase * 5) if row_name == "attack" else -1
    rear = frame == 1
    hit = frame == 2
    root["strike"] = float(hit)
    root["flex"] = 0.0 if rear else 1.0
    root.update_tag()
    angle = radians([7, -32, 16, 12, 3][frame] if frame >= 0 else 3 * sweep - 2.5 * breath)
    if frame >= 0:
        shift = V([(-1, 0, -1), (-1, 0, 0), (3, 0, 1.05), (2, 0, 0.32), (0.5, 0, -0.32)][frame])
    else:
        shift = V(
            (0.32 * breath, 0.43 * breath + 0.73 * sweep, 0.79 * breath + (0.78 * cos(2 * t) if walk else 0))
        )

    def body(x, y, z):
        return shift + V(
            (x * cos(angle) + (z - 20) * sin(angle), y, 20 + (z - 20) * cos(angle) - x * sin(angle))
        )

    # Increase clearance as the tail comes toward the camera. Side and
    # front headings hang lower, following the original screen footprint.
    if not root.animation_data:
        turn_driver(root, "scale", 2, ".1+.004*max(0,sin(turn))**4-.005*max(0,cos(turn))**5")
        # The left profile in the hit painting is foreshortened.
        turn_driver(root, "scale", 0, ".1-.009*max(0,-cos(turn))**6*strike", "strike")
        turn_driver(root, "location", 2, "-.12+.12*sin(turn)-.055*max(0,sin(turn))**4")
        # Give the extended claws clearance as the far hand swings right.
        turn_driver(
            root, "location", 0,
            "-.18*max(0,sin(turn))**2*cos(turn)-.41*(sin(2*turn)**2)**.675*max(0,cos(turn))*strike",
            "strike",
        )
        turn_driver(root, "location", 1, ".18*max(0,sin(turn))**3")

    def wave(x):
        amount = min(1, max(0, (-x - 2) / 16))
        ripple = 3.6 * sin(t - 2.8 * amount) if walk else 1.9 * breath if idle else [1, 3, 1, -1, 0][frame]
        return (-6 + ripple) * amount

    center.default_value = body(-2.16, 0, 14.27)
    spin.default_value = phase * tau
    surge.default_value = 2.45 if hit else 1.05
    mount = root
    tail(body, wave)

    # Let the waist trail with the lateral swing of the tail. Foreshorten
    # it as the arm comes across it in the opposite three-quarter view.
    # Keep its full depth in the wind-up to cover the rearing belly.
    mount = dorsal
    if not mount.animation_data:
        turn_driver(
            mount, "scale", 0,
            "1+max(0,sin(turn))*max(-flex,sin(2*turn))*(.4+.25*cos(turn))", "flex",
        )
    spine(body)
    mount = skull
    skull.location = body(8, 0, 26.85 if hit else 26)
    skull.rotation_euler.y = angle * 0.35 - radians(10)
    if not skull.animation_data:
        turn_driver(skull, "rotation_euler", 2, "-.41*cos(turn)")
    gape = [0.77, 1.17, 1.21, 0.91, 0.94][frame] if frame >= 0 else 1 + 0.06 * breath + 0.056 * sweep
    face(gape, 0.105 if idle and phase == 0.5 else 1)
    mount = root
    for s in [-1, 1]:
        shoulder = body(2, 6 * s, 26)
        elbow = body(-2, 11.5 * s, 22.25)
        hand = body(9, 14.35 * s, 19.62)
        grip = 0
        if walk:
            paw = cos(t) * s
            elbow += V((paw, 0, s * sweep))
            hand += V((2.35 * paw, -1.55 * s * paw, 3.98 * s * sweep - 0.44))
            grip = 0.25 + 0.24 * paw
        elif idle:
            beckon = max(0, -breath) ** 2 if s == -1 else 0
            hand += V((0.8 * breath, -0.62 * s * breath, 0.81 * s * breath + 3.33 * beckon))
            grip = beckon * 0.85
        elif frame == 0:
            elbow = body(1, 10.2 * s, 20)
            hand = body(9, 8 * s, 21)
            grip = 1.32
        elif rear:
            elbow = V((-10 if s < 0 else 2, 11 * s, 22))
            hand = V((-14 if s < 0 else 12, 15 * s, 29))
        elif hit:
            elbow = V((13.45, 12.6 * s, 22.1))
            hand = V((22.5, 11.5 * s, 22.25))
        elif frame == 3:
            elbow = body(5, 11 * s, 22)
            hand = body(13, 9 * s, 17)
            grip = 0.44
        mount = arms[s]
        if not mount.animation_data:
            # Broader stance from behind. Pivot at the shoulder, keeping
            # the wrist, web and elbow in the same local frame.
            turn_driver(mount, "scale", 1, "1+.16*max(0,sin(turn))**2")
            turn_driver(mount, "location", 1, f"{-0.8 * s}*max(0,sin(turn))**2")
            # Shorten the thrust in profile to leave room for the claws.
            turn_driver(mount, "scale", 0, REACH, "strike")
            # Keep the hands up in the foreshortened front view of the strike.
            pitch = "-.34*max(0,-sin(turn))**5*strike"
            turn_driver(mount, "rotation_euler", 1, pitch, "strike")
            turn_driver(mount, "location", 2, f"6*sin({pitch})", "strike")
            # Fan the raised arms out when looking between the hands.
            fan = "max(0,sin(2*turn))**2*(1-flex)"
            yaw = f"{0.74 if s == 1 else 0.46}*{fan}"
            turn_driver(mount, "rotation_euler", 2, yaw, "flex")
            offset = f"{6 * s}*sin({yaw})-26*sin({pitch})+6.57*(1-({REACH}))"
            turn_driver(mount, "location", 0, offset, "flex", "strike")
        limb(s, shoulder, elbow, hand, rear, grip)
        drape(s, body(-8 if hit else -4, 4 * s, 20 if hit else 18.7), shoulder, elbow, hand, rear, hit)
