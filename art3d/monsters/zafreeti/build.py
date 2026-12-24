"""Zafreeti. Coordinates are nominal sprite pixels in the unrotated body frame."""

from math import cos, pi, radians, sin, sqrt, tau

import bpy
import paint
from mathutils import Vector as V


def rgb(h):
    return tuple((int(h[i : i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4))


def mat(h):
    m = bpy.data.materials.new(h)
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*rgb(h), 1)
    return m


def link(name, data=None, parent=None):
    o = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(o)
    o.parent = parent
    return o


def mesh(name, vs, fs, m, parent, smooth=True):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vs, [], fs)
    data.materials.append(m)
    data.update()
    if smooth:
        data.polygons.foreach_set("use_smooth", [True] * len(fs))
    return link(name, data, parent)


def loft(name, rings, m, parent, smooth=True):
    n = len(rings[0])
    fs = []
    for j in range(len(rings) - 1):
        for i in range(n):
            a = j * n + i
            b = j * n + (i + 1) % n
            fs.append((a, b, b + n, a + n))
    last = n * (len(rings) - 1)
    fs += [tuple(reversed(range(n))), tuple(range(last, last + n))]
    return mesh(name, [p for ring in rings for p in ring], fs, m, parent, smooth)


def angles(n):
    return [tau * i / n for i in range(n)]


def bulb(parent, loc, size, m, name="Lobe"):
    rings = []
    for j in range(7 if name == "Spark" else 17):
        b = pi * (j / (6 if name == "Spark" else 16) - 0.5) * 0.999
        rings.append(
            [(cos(a) * cos(b), sin(a) * cos(b), sin(b)) for a in angles(8 if name == "Spark" else 28)]
        )
    o = loft(name, rings, m, parent)
    o.location = loc
    o.scale = size
    return o


def path(nodes, steps=4):
    p = [V(x) for x in nodes]
    out = []
    for i in range(len(p) - 1):
        a, b, c, d = p[max(0, i - 1)], p[i], p[i + 1], p[min(i + 2, len(p) - 1)]
        for j in range(steps):
            u = j / steps
            out.append(b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a))))
    return out + [p[-1]]


def tube(parent, nodes, m, name="Fold", n=12, steps=4):
    seq = path(nodes, steps)
    rings = []
    axis = None
    for i, q in enumerate(seq):
        t = (seq[min(i + 1, len(seq) - 1)] - seq[max(i - 1, 0)]).xyz.normalized()
        axis = t.orthogonal().normalized() if axis is None else (axis - t * axis.dot(t)).normalized()
        b = t.cross(axis)
        rings.append([q.xyz + q.w * (axis * cos(a) + b * sin(a)) for a in angles(n)])
    return loft(name, rings, m, parent)


# X, height, lateral and radial half axes. Origin at the centre of the arch.
spine = [
    (18, -2, 4, 3),
    (14, 1, 10, 7),
    (9, 4, 14, 10),
    (1, 5, 16, 11),
    (-7, 6, 14, 10),
    (-15, 5, 11, 8),
    (-21, 1, 8, 6),
    (-22, -6, 5.8, 4),
    (-18, -12, 4.3, 3.1),
    (-11, -16, 3.8, 3),
    (-4, -18, 3, 2.5),
    (1, -19, 2.5, 2),
]


def section(i):
    q = profile[i]
    v = profile[min(len(profile) - 1, i + 1)] - profile[max(0, i - 1)]
    up = V((v.y, 0, -v.x)).normalized()
    return V((q.x, 0, q.y)), up, q.z, q.w


def wash(name, tones):
    # Grade the shadow, mid and light swatches for the warm key and cool rim.
    shade, mid, lit = map(rgb, tones.split())
    shade, mid, lit = [(0.738 * x, y * 1.015, z * 1.105) for x, y, z in (shade, mid, lit)]
    return paint.skin(
        name, lit, mid, shade, mottling=0.105, crease=0.9, crease_color=tuple(0.4 * x for x in shade)
    )


def glow(name, h, strength=1):
    m = mat(h)
    shader = m.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = tuple(x * 0.14 for x in rgb(h)) + (1,)
    shader.inputs["Emission Color"].default_value = (*rgb(h), 1)
    shader.inputs["Emission Strength"].default_value = strength
    shader.inputs["Roughness"].default_value = 0.35
    return m


def palette():
    global brown, bronze, copper, ivory, purple, plum, beet, cord, amber, fire, ice, pearl
    global horn, leather
    brown = wash("Burnt shell", "290f1c 622622 c95b37")
    leather = wash("Carapace plates", "280f19 722b25 dc7047")
    horn = wash("Ivory spine", "5e3030 d99f7b ffe4bf")
    bronze = wash("Growth lip", "371225 84352d f1925a")
    copper = wash("Belly", "200e22 51222c 954831")
    ivory = wash("Horn", "4a2532 a37564 ffd5ac")
    purple = wash("Iris", "271333 643464 c477b1")
    plum = wash("Violet hood", "1c0f30 452551 89538f")
    beet = wash("Gills", "350e23 8b1929 f55a42")
    cord = wash("Silk", "221328 512235 9d5145")
    amber = glow("Amber", "ff6d13", 1.65)
    fire = glow("Heart", "ffda62", 2.1)
    ice = [glow("Ice", h) for h in ["203880", "2158c0", "2e82de", "46bbff", "62ccf2", "9fe6fa", "673ba7"]]
    pearl = glow("Star", "a2ffff", 1.65)


def gem(parent, start, end, width, normal, depth, name="Scale", point=False):
    # Chevron-shaped cross sections, alternating transparent-looking shoulders.
    t = (end - start).normalized()
    lateral = t.cross(normal).normalized()
    u = lateral.cross(t)
    rings = []
    for d, k, h in [
        (0, 0.82, 0.55),
        (0.15, 1, 1),
        (0.56 if point else 0.78, 0.58 if point else 0.94, 0.60 if point else 0.89),
        (1, 0.01 if point else 0.84, 0.08 if point else 0.48),
    ]:
        ring = []
        for x, z in [
            (0, 1),
            (0.8, 0.56),
            (1, 0.16),
            (0.86, -0.56),
            (0, -0.82),
            (-0.86, -0.56),
            (-1, 0.16),
            (-0.8, 0.56),
        ]:
            p = start.lerp(end, d) + u * (depth * z * h) + lateral * (width * k * x)
            ring.append(p + t * ((1 - abs(x)) * width * 0.43 * k))
        rings.append(ring)
    o = loft(name, rings, ice[0], parent, False)
    for m in ice[1:]:
        o.data.materials.append(m)
    for j, f in enumerate(o.data.polygons):
        f.material_index = [
            [4, 2, 0, 1, 0, 1, 4, 5],
            [3, 1, 2, 3, 2, 1, 3, 2],
            [2, 4, 2, 1, 0, 1, 2, 4],
            [1, 3],
        ][j // 8][j % 8]
    # Split the shoulders into facets and alternate glints across the ridge.
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(o.data)
    facets = list(bm.faces)
    for idx, tone in [(8, 4), (15, 1), (11, 4), (12, 1)]:
        facet = facets[idx]
        cuts = bmesh.ops.triangulate(bm, faces=[facet], quad_method="FIXED")
        cuts["faces"][0].material_index = tone
    bm.to_mesh(o.data)
    bm.free()
    b = o.modifiers.new("Cut edges", "BEVEL")
    b.width = 0.13 if not point else 0.04
    b.use_clamp_overlap = False
    b.material = 5
    b.segments = 1
    return o


def mount(parent, p, n, back, r, length):
    # A recurved tip and a raised lip around the darker root.
    t = n.normalized()

    def node(h, w, sweep=0):
        return (*(p + t * h + back * (length * sweep)), r * w)

    tube(
        parent,
        [node(-0.9, 0.9), node(0.24, 1.29), node(0.84, 1.13), node(0.92, 0.82)],
        bronze, "Socket", 16, 3,
    )
    tube(
        parent,
        [
            node(0.44, 0.99),
            node(length * 0.38, 0.84, 0.04),
            node(length * 0.71, 0.46, 0.23),
            node(length * 0.91, 0.018, 0.59),
        ],
        horn, "Spine", 16, 4,
    )


def plates(s):
    # Each strip tucks under its neighbour and curls back at the free edge.
    v = V((0, s, 0))
    # Fraction across the plate, relief, crease strength.
    steps = [
        (0, -0.22, 0.86),
        (0.24, 0.36, 0.48),
        (0.61, 0.79, 0.02),
        (0.90, 1.22, 0),
        (1, 1.05, 0.11),
        (1.03, 0.46, 0.61),
        (1, -0.15, 0.9),
    ]
    n = len(steps)
    for band in range(3):
        verts, faces, lip, creases = [], [], [], []
        for i in range(3, 40):
            p, u, w, h = section(i)
            k = min(1, (i - 3) / 4, (39 - i) / 8)
            a = 0.29 + 0.54 * band + 0.13 * cos(0.26 * i) + 0.07 * sin(0.68 * i + band) + 0.016 * sin(1.89 * i)
            for j, (f, depth, shadow) in enumerate(steps):
                theta = a + 0.63 * f
                relief = k * depth * (1 + 0.16 * cos(i + band)) - 0.48 * (1 - k)
                point = p + u * ((h + relief) * cos(theta)) + v * ((w + relief) * sin(theta))
                idx = len(verts)
                if i > 3 and j:
                    quad = (idx - n - 1, idx - n, idx, idx - 1)
                    faces.append(quad if s > 0 else quad[::-1])
                verts.append(point)
                creases.append(shadow)
                if j == 3:
                    lip.append((*point, 0.31 * k + 0.025))
        o = mesh("Mantle", verts, faces, leather, body)
        crease = o.data.attributes.new("crease", "FLOAT", "POINT")
        crease.data.foreach_set("value", creases)
        tube(body, lip, bronze, "Rolled edge", 10, 2)


def shell():
    rings = []
    for i in range(len(profile)):
        p, u, w, h = section(i)
        rings.append([p + u * (h * cos(a)) + V((0, w * sin(a), 0)) for a in angles(40)])
    loft("Arch", rings, brown, body)

    def crown(i):
        p, u, _, h = section(i)
        return p + u * (h + 0.32)

    for i, j in [
        (0, 4),
        (4, 7),
        (7, 10),
        (10, 13),
        (13, 16),
        (16, 19),
        (19, 22),
        (22, 25),
        (25, 28),
        (28, 31),
        (31, 35),
        (35, 39),
        (39, 44),
    ]:
        p, u, w, h = section((i + j) // 2)
        size = min(4.7, w * 0.57)
        a, b = crown(i), crown(j)
        gem(
            body, a.lerp(b, -0.16), b.lerp(a, -0.07), size, u, min(3.04, size * (0.47 if i >= 31 else 0.88))
        )
    for s in (-1, 1):
        plates(s)
        v = V((0, s, 0))
        for i, length in [
            (5, 4.6), (8, 6.5), (11, 6.5), (14, 7.6), (17, 6.8),
            (20, 6.7), (23, 6), (26, 5), (29, 4.2), (32, 3.1), (35, 2.3),
        ]:
            p, u, w, h = section(i)
            a = min(1.01, 8.45 / w)
            back = V((-u.z, 0, u.x))
            base = p + u * (h * cos(a)) + v * (w * sin(a))
            mount(body, base + 0.6 * u, u + v * 0.53, back, length * 0.254, length)
        # Stagger a smaller outer rank above and behind the orb.
        for i, a, length in [
            (6, 1.1, 4.3), (10, 0.99, 5.7), (14, 1.08, 4.6),
            (18, 1.14, 5.3), (22, 1.28, 4.1), (26, 1.45, 3.1),
        ]:
            p, u, w, h = section(i)
            base = p + u * (h * cos(a)) + v * (w * sin(a))
            mount(body, base + 0.63 * v, 0.66 * u + v, V((-u.z, 0, u.x)), length * 0.266, length)
        for i in range(22, 43, 4):
            nodes = []
            for j in range(9):
                p, u, w, h = section(i + round(1.3 * sin(pi * j / 8)))
                a = 0.54 + j * 0.32
                nodes.append(
                    (*(p + u * (h * cos(a)) + V((0, s * w * sin(a), 0))), 0.12 + 0.31 * sin(pi * j / 8))
                )
            tube(body, nodes, copper, "Rib")


def vortex():
    global orb_shader
    m = glow("Aurora", "132c58")
    tree = m.node_tree
    orb_shader = tree.nodes["Principled BSDF"]
    attr = tree.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "eddy"
    rim = tree.nodes.new("ShaderNodeLayerWeight")
    tint = tree.nodes.new("ShaderNodeMixRGB")
    tint.blend_type = "ADD"
    tint.inputs[2].default_value = (0.006, 0.045, 0.068, 1)
    tree.links.new(rim.outputs["Facing"], tint.inputs[0])
    tree.links.new(attr.outputs["Color"], tint.inputs[1])
    edge = tree.nodes.new("ShaderNodeMixRGB")
    edge.blend_type = "ADD"
    edge.inputs[1].default_value = (0.002, 0.07, 0.085, 1)
    tree.links.new(tint.outputs[0], edge.inputs[2])
    # A second bloom follows the viewing angle on the spherical surface.
    bloom = tree.nodes.new("ShaderNodeMixRGB")
    bloom.blend_type = "MIX"
    bloom.inputs[1].default_value = (0.0, 0.10, 0.10, 1)
    tree.links.new(edge.outputs[0], bloom.inputs[2])
    blend = tree.nodes.new("ShaderNodeMapRange")
    blend.inputs["To Min"].default_value = 0.7
    blend.inputs["From Max"].default_value = 0.37
    tree.links.new(rim.outputs["Facing"], blend.inputs["Value"])
    tree.links.new(blend.outputs["Result"], bloom.inputs[0])
    tree.links.new(bloom.outputs[0], orb_shader.inputs["Emission Color"])
    edge.inputs[0].default_value = 0.82
    orb_shader.inputs["Roughness"].default_value = 0.25
    return m


def lens(s, orb):
    from math import atan2, exp
    from random import Random

    frame = link("Oculus", None, body)
    frame.location = (3.6, s * 11.6, 0.32)
    frame.rotation_euler.z = -s * 0.13
    bulb(frame, (0, -s * 2, -0.3), (10, 5.8, 10.2), brown)
    for j, (r, y, thick) in enumerate([(8.34, 1.62, 1.26), (7.99, 2.46, 0.53), (9.18, 0.96, 0.55)]):
        nodes = [
            (r * cos(a), s * y, r * 0.96 * sin(a), thick * (1 + 0.17 * sin(4 * a))) for a in angles(36)
        ]
        tube(frame, nodes + nodes[:1], [copper, bronze, bronze][j], "Bezel")
    rings = []
    colors = []

    def spot(d, a):
        return V((8.29 * sin(d) * cos(a), s * (1.36 + 7.91 * cos(d)), 7.93 * sin(d) * sin(a)))

    for j in range(58):
        d = 0.002 + 1.83 * j / 57
        ring = []
        for a in angles(108):
            a *= s
            ring.append(spot(d, a))
            x = sin(d) * cos(a) - 0.11
            z = sin(d) * sin(a) - 0.08
            r = sqrt(x * x + z * z)
            arm = (0.5 + 0.5 * cos(2 * atan2(z, x) - 13 * r)) ** 9
            v = exp(-3.1 * r * r)
            light = (
                arm * exp(-6 * (r - 0.47) ** 2) * 0.38
                + 0.054 * sin(19 * x + 2 * sin(z * 11)) * cos(14 * z) * v
            )
            colors.append(
                (0.001 + 0.02 * v * v + light * 0.3, 0.02 + 0.34 * v + 0.5 * v * v + light * 1.6, 0.03 + 0.31 * v + 0.36 * v * v + light * 1.35, 1)
            )
        rings.append(ring)
    o = loft("Healing light", rings, orb, frame)
    attr = o.data.color_attributes.new(name="eddy", domain="POINT", type="FLOAT_COLOR")
    attr.data.foreach_set("color", [c for color in colors for c in color])
    rng = Random(37)
    for j in range(34):
        p = spot(rng.uniform(0.18, 1.21), rng.random() * tau)
        r = rng.uniform(0.055, 0.215)
        bulb(frame, p, (r, r, 1.25 * r), pearl, "Spark")
    for x, y, z, r in [(-6, 0.8, 6, 1.9), (2, 0.8, 9, 1.55), (7, 0.42, 6, 1.5), (-8, 0.5, 2, 1.3)]:
        bulb(frame, (x, s * y, z), (r, r, r * 0.85), bronze, "Boss")
    for a in [0.56, 1.86, 3.94, 5.42]:
        x, z = cos(a), sin(a)
        tube(
            frame,
            [
                (9 * x, s * 1.9, 8.7 * z, 1),
                (8 * x, s * 3.7, 7.7 * z, 0.82),
                (6.63 * x, s * 6.25, 6.36 * z, 0.04),
            ],
            ivory,
            "Clasp",
        )


def mask():
    bulb(face, (0, 0, 0), (5.2, 8, 6.2), plum)
    gem(face, V((2, 0, 7.6)), V((5, 0, 3.4)), 3.35, V((1, 0, 1)), 1.95)
    tube(
        face,
        [
            (4, -6, 3.8, 0.14),
            (5.96, -4, 4.36, 0.5),
            (6.34, 0, 3.93, 0.5),
            (5.96, 4, 4.36, 0.5),
            (4, 6, 3.8, 0.14),
        ],
        plum,
        "Brow band",
    )
    for s in (-1, 1):
        gem(face, V((1, s * 5, 6)), V((3, s * 5.8, 2)), 2, V((1, s, 1)), 1.52)
        tube(
            face,
            [
                (5, 0, 3.55, 1),
                (4.65, s * 4, 4.05, 1.2),
                (3, s * 6.8, 3.2, 1.2),
                (2, s * 8, 0, 0.9),
                (1, s * 7.4, -2, 0.5),
            ],
            purple,
            "Cowl",
        )
        tube(
            face,
            [
                (5.6, s * 0.35, 0.52, 0.8),
                (5.5, s * 2, 1.4, 1.35),
                (4.3, s * 4.4, 2.1, 1.2),
                (3.7, s * 6, 0.6, 0.72),
            ],
            purple,
            "Scowl",
        )
        for i in range(3):
            x = 6.56 - 0.5 * i
            y = s * (1.25 + i * 1.45)
            z = 1.36 + i * 0.45
            tube(
                face,
                [(x - 0.54, y, z - 0.68, 0.55), (x, y, z, 0.74), (x - 0.7, y, z + 1.2, 0.12)],
                plum,
                "Brow ridge",
            )
        eye = link("Eye", None, face)
        eyes.append(eye)
        eye.location = (4.65, s * 3.27, -0.26)
        eye.rotation_euler = (s * 0.39, -0.1, s * 0.48)
        bulb(eye, (-0.35, 0, 0), (1.12, 2.94, 1.85), plum)
        bulb(eye, (0.36, 0, 0), (0.88, 2.17, 1.17), amber)
        bulb(eye, (0.95, 0, 0), (0.38, 1.28, 0.77), fire)
        tube(
            face,
            [
                (4.86, s * 1.45, -2.3, 0.35),
                (4.15, s * 4.6, -2.33, 0.81),
                (3.3, s * 6.6, -1, 0.89),
                (2.5, s * 7.25, -0.64, 0.22),
            ],
            purple,
        )
        tube(face, [(1, s * 6, -2, 1.36), (2.6, s * 7.8, -3, 1), (4, s * 9.4, -6, 0.04)], ivory, "Tusk")
    tube(face, [(4.8, 0, -1.1, 0.94), (5.9, 0, -3.35, 1.49), (6.4, 0, -6.6, 0.05)], plum, "Beak")


def pendant(s, i, x, y, length):
    p = link("Gills", None, body)
    p.location = (x, s * y, -9)
    p.rotation_euler.z = -s * (0.73 - i * 0.54)
    bulb(p, (0, 0, 1), (3.95, 3.1, 4.6), beet)
    for z in [-1.5, 0.22, 1.94]:
        tube(
            p,
            [
                (-3.6, s * 1, z + 1, 0.18),
                (-2, s * 2.58, z, 0.65),
                (0, s * 2.91, z - 0.54, 0.72),
                (2, s * 2.6, z, 0.65),
                (3.6, s * 1, z + 1, 0.18),
            ],
            beet,
            "Gill",
        )
    c = link("Pendulum", None, body)
    c.location = (x, s * y, -10.5)
    cords.append((c, s, i))
    k = length * 0.52
    tube(
        c,
        [(0, 0, 1, 1.84), (0.4, s * 0.5, -3, 1.14), (-0.45, s, -k * 0.7, 0.82), (0, s, -k - 2, 0.9)],
        cord,
        "Thread",
    )
    tube(
        c,
        [(0, s, -k, 1), (0, s, -k - 3, 1.63), (0, s, -k - 6, 1.36), (0.4, s, -length + 1.5, 0.04)],
        copper,
        "Weight",
        16,
    )
    for a in angles(5):
        tube(
            c,
            [
                (cos(a), s + sin(a), -k, 0.23),
                (1.46 * cos(a), s + 1.46 * sin(a), -k - 3, 0.35),
                (0.4 + 0.39 * cos(a), s + 0.39 * sin(a), -length + 4, 0.04),
            ],
            bronze,
            "Flute",
            8,
        )
    for j, m in enumerate([ice[4], ice[6]]):
        z = -k + 1.2 - 1.48 * j
        tube(c, [(0, s, z + 0.66, 1.19), (0, s, z, 1.64), (0, s, z - 0.66, 1.28)], m, "Cuff")


def tail_key():
    # Rear views show the strike with the whole tail extended. Use the same
    # loft and ornaments at both extremes to keep the plates on the shell.
    global profile, flex
    rest = list(body.children)
    profile = path(
        spine[:5]
        + [
            (-13, 3.5, 12, 8.7),
            (-18, 0.8, 10, 7.4),
            (-22, -2, 8.2, 6.1),
            (-25, -4.5, 7, 5.1),
            (-28, -6.7, 5.8, 4.2),
            (-31, -8.8, 4.6, 3.5),
            (-34, -11, 3, 2.6),
        ]
    )
    shell()
    flex = []
    targets = [o for o in body.children if o not in rest]
    for a, b in zip(rest, targets, strict=True):
        assert len(a.data.vertices) == len(b.data.vertices)
        a.shape_key_add(name="Coil")
        key = a.shape_key_add(name="Extend")
        flex.append(key)
        for src, dst in zip(b.data.vertices, key.data):
            dst.co = src.co + b.location - a.location
        bpy.data.objects.remove(b, do_unlink=True)
    profile = path(spine)


def build():
    global root, body, face, blade, cords, beard, eyes, profile
    root = link("Hover")
    root.scale = (0.1,) * 3
    body = link("Carapace", None, root)
    profile = path(spine)
    palette()
    shell()
    tail_key()
    eyes = []
    face = link("Mask", None, body)
    face.location = (18, 0, -4)
    mask()
    blade = link("Sting", None, body)
    blade.location = (0, 0, -18)
    for a, b, w, d in [
        ((-2, 0, 1), (3, 0, -6), 4.05, 3.5),
        ((2, 0, -3), (5, 0, -10), 3.94, 3.55),
        ((4, 0, -8), (7, 0, -18), 3.5, 3),
    ]:
        gem(blade, V(a), V(b), w, V((1, 0, 0)), d, "Blade", b[2] == -18)
    cords = []
    beard = []
    orb = vortex()
    for s in [-1, 1]:
        lens(s, orb)
        for i, (x, y, length) in enumerate([(10.7, 9.8, 32), (2, 12, 30), (-4, 13.8, 24)]):
            pendant(s, i, x, y, length)
        for i in range(4):
            b = link("Barbel", None, face)
            b.location = (3.7 - 1.16 * i, s * (1.26 + i * 1.8), -3)

            length = [16, 18, 13, 10][i]
            radius = [1.54, 1.43, 1.14, 0.85][i]
            tip = tube(
                b,
                [
                    (0, 0, 1, radius),
                    (1.35, s * 1, -3.3, radius),
                    (1, s * (0.23 + i * 0.28), -length * 0.48, radius * 0.84),
                    (-0.64 + i * 0.58, s * (1.45 + 0.59 * i), -length * 0.74, radius * 0.61),
                    (0.65, s * (1.65 + i * 0.56), -length * 0.94, radius * 0.29),
                    (1.58, s * (0.08 + i * 0.5), -length, 0.04),
                ],
                purple,
                "Tendril",
                16,
            )
            # The wave travels out towards the tapered end on the hit.
            tip.shape_key_add(name="Rest")
            key = tip.shape_key_add(name="Ripple")
            for v in key.data:
                u = max(0, -v.co.z / length)
                v.co.x += u * 1.46 * sin(8.6 * u + i * 0.55)
                v.co.y += s * u * 1.16 * sin(8.7 * u + 1.3)
            beard.append((b, s, i, key))
    return root


def pose(row_name, phase):
    """Absolute pose. Phase zero of idle is also the stand and the loop seam."""
    pitch = lift = offset = swing = flare = tuck = 0
    breath = blink = curl = spread = extend = 0
    wave = tau * phase
    pulse = 1
    if row_name == "idle":
        breath = sin(wave)
        lift = 1.56 * breath
        offset = 0.65 * sin(2 * wave)
        pitch = 2.6 * sin(wave)
        blink = sin(wave / 2) ** 32
        swing = 5 * sin(wave) - 2.7 * sin(2 * wave)
        pulse = 1 + 0.41 * sin(wave)
        curl = (0.5 - 0.5 * cos(wave)) ** 2
        spread = 4 * curl
        tuck = -6 * curl
    if row_name == "walk":
        lift = -2.45 * sin(wave)
        pitch = 3 * cos(wave - 0.7)
        swing = 9 + 20 * sin(wave - 0.13)
        spread = 3 + 5 * sin(wave - 0.7)
        curl = 0.23 + 0.17 * cos(wave)
        tuck = 15 * sin(wave - 1.55)
        pulse = 1 + 0.19 * sin(wave)
    if row_name == "attack":
        pitch, lift, offset, swing, flare, tuck = [
            (4, 2, -1, 2, 0.04, 41),
            (8, -2, -1, -23, 0.88, -5),
            (-12, -3, -3.7, 35, 1, 22),
            (-15, -3.7, -3.8, 42, 0.92, 26),
            (5, -2, 0, 10, 0.55, 0),
        ][round(5 * phase)]
        extend = [0, 0.05, 1, 1, 0.14][round(5 * phase)]
        pulse = [1.22, 1.27, 2.41, 1.43, 1.15][round(5 * phase)]
        if phase == 0:
            spread = -5
            curl = 0.8
    for eye in eyes:
        eye.scale.z = 1 - 0.94 * blink
    body.scale.y = 0.975 + 0.026 * breath + 0.031 * flare
    face.rotation_euler.y = radians(-4 - 6 * curl - pitch * 0.42)
    face.location.z = -4 + 0.65 * breath
    body.location = (offset, 0, 41 + lift)
    body.rotation_euler.y = radians(pitch)
    blade.delta_rotation_euler.y = radians(swing * 0.8 + tuck)
    blade.rotation_euler.z = radians(7 * breath + spread)
    for c, s, i in cords:
        delay = (i - 1) * (flare * 6 - 2.8 * breath + spread)
        c.scale = (0.88, 0.88, 0.96 - 0.20 * curl if row_name == "attack" else 0.96)
        c.rotation_euler = (
            s * radians(flare * (13 + i * 7) + spread + (i - 1) * 2),
            radians(swing - pitch + delay),
            0,
        )
    for b, s, i, key in beard:
        key.value = (
            [0.25, 0.82, 1, 0.38, 0.15][round(5 * phase)]
            if row_name == "attack"
            else 0.45 * curl + 0.25 * abs(breath)
        )
        b.scale = (1 + 0.18 * flare, 1 + 0.14 * flare, 1 + flare * (0.085 + i * 0.145) - 0.06 * curl)
        b.rotation_euler = (
            s * radians(flare * (2 + i * 17) + curl * (3 + 4 * i) + spread * 0.5),
            radians(-flare * (36 + i * 18) - pitch * 0.52 - curl * (6 + 4 * i) + s * breath * 4),
            radians(s * curl * (18 + 8 * i)),
        )
    if not body.animation_data:
        # Unroll the shell as it turns away. Follow its tip with the blade.
        bend = "(e*min(1,max(0,1.50*sin(a)+.20)))"
        dive = "(d*max(0,sin(a)))"
        rear = f"pow({dive},6)"
        quarter = f"(e*{dive}*sin(2*a)**2)"
        weights = []
        for c, s, i in cords:
            # Stagger the trailing weights so they separate in the dive.
            trail = f"{0.61 - 0.22 * i}*{bend}-.81*e*{dive}**5+{1.14 - 0.39 * i}*(1-e)*{dive}"
            weights.extend([
                (c, "delta_rotation_euler", 1, trail),
                (c, "delta_rotation_euler", 0, f"{-s * (0.13 + 0.17 * i)}*{dive}-({s}*.09)*e*{rear}"),
                (c, "delta_rotation_euler", 2, f"{s * (1.05 - 0.16 * i)}*{quarter}"),
            ])
        for obj, prop, axis, expression in [
            *[(key, "value", -1, bend) for key in flex],
            (blade, "location", 0, f"-34*{bend}"),
            (blade, "location", 2, f"-18+7*{bend}"),
            (blade, "rotation_euler", 1, f".79*{bend}+1.82*(1-e)*{dive}+.1*e*{rear}"),
            (blade, "scale", 2, f"1-.20*{bend}+.20*{quarter}"),
            *weights,
            (body, "delta_rotation_euler", 1, f".11*{bend}+.24*e*{rear}-(.1-.1*cos(a))*{quarter}"),
            (body, "delta_rotation_euler", 2, f"(.42+e*(.11-.21*cos(a)))*cos(a)*{dive}"),
            (body, "delta_location", 0, f"3.4*{bend}-1.25*d+3.3*e*{dive}-4*cos(a)*{quarter}"),
            (body, "delta_location", 2, f"(1.1+1.5*e)*{rear}-2.7*{quarter}"),
            (body, "scale", 2, f"1-.095*f*max(0,sin(a))-.045*f*abs(cos(a))-.04*{rear}"),
            (body, "scale", 0, f".916+.14*max(0,-sin(a))-.074*f+.10*f*max(0,-sin(a))**2-.1*(1-e)*{dive}"),
            (face, "rotation_euler", 2, "-.41*cos(a)"),
            (face, "scale", 1, "1+.08*abs(cos(a))"),
            (blade, "rotation_euler", 0, ".16*f*cos(a)"),
        ]:
            d = (obj.driver_add(prop, axis) if axis >= 0 else obj.driver_add(prop)).driver
            for name, target, key in [
                ("a", root.parent, "rotation_euler[2]"),
                ("f", root, '["flare"]'),
                ("d", root, '["dive"]'),
                ("e", root, '["extend"]'),
            ]:
                var = d.variables.new()
                var.name = name
                var.type = "SINGLE_PROP"
                var.targets[0].id = target
                var.targets[0].data_path = key
            d.expression = expression
    orb_shader.inputs["Emission Strength"].default_value = pulse
    root["dive"] = int(row_name == "attack" and round(5 * phase) in (1, 2))
    root["extend"] = extend
    root["flare"] = flare
    root.update_tag()
