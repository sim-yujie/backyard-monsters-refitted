"""Valgos. Local measurements in native pixels, nose along X."""

from math import cos, pi, radians, sin, tau

import bpy
import numpy as np
import paint
from mathutils import Vector as V

parts = []
mats = {}


def rgb(hex_value):
    return tuple((v / 255) ** 2.2 for v in bytes.fromhex(hex_value))


def palette():
    # Lit, midtone, shadow. Keep the throat and sockets warm even at full depth.
    tones = {
        "hide": "eab671 b76d36 54231c",
        "cuff": "eac08b b06e3a 63251b",
        "lip": "f09e7f 963e30 4b1216",
        "gum": "ffc3aa b36758 671c1c",
        "throat": "ac4934 681513 2b0609",
        "deep": "601714 37070b 200309",
        "stalk": "994c4a 541524 2f050e",
        "eye": "ffb54e f34502 6f0b02",
        "horn": "fffbe1 ecd99d 966335",
        "claw": "d1909e 681a2d 2b0a19",
        "spike": "91d3ef 327999 072940",
    }
    for name, ramp in tones.items():
        mat = paint.skin(name, *map(rgb, ramp.split()), mottling=0.09, crease=0.88)
        mats[name] = mat
        tree = mat.node_tree
        shader = tree.nodes["Principled BSDF"]
        if name == "eye":
            shader.inputs["Roughness"].default_value = 0.24
            shader.inputs["Specular IOR Level"].default_value = 0.85
            shader.inputs["Emission Strength"].default_value = 0.91
        node, mix = paint._brushes(tree)
        # Deepen the terminator and break the highlights into narrow planes.
        for ramp in list(tree.nodes):
            if ramp.type != "MAP_RANGE":
                continue
            low = ramp.inputs["From Min"]
            if abs(low.default_value + 0.62) < 0.001:
                low.default_value = -0.23
                ramp.inputs["From Max"].default_value = 0.44
            elif abs(low.default_value - 0.48) < 0.001:
                low.default_value = 0.63
                ramp.inputs["From Max"].default_value = 0.99
        if name == "spike":
            # Worn blue crest above a dark root, visible even from behind.
            crest = node("Attribute", {}, "Fac", attribute_name="crest")
            color = shader.inputs["Emission Color"].links[0].from_socket
            tree.links.new(mix(color, (*rgb("8ed0e6"), 1), crest), shader.inputs["Emission Color"])
        if name == "hide":
            # Blue patches with ragged margins, and little sunlit scales.

            coords = node("Attribute", {}, "Vector", attribute_name="rest")
            field = node("Attribute", {}, "Fac", attribute_name="blue")
            noise = node("TexNoise", {"Vector": coords, "Scale": 1.55, "Detail": 2})
            mask = node("Math", {0: field, 1: noise}, operation="ADD")
            mask = node("MapRange", {"Value": mask, "From Min": 0.9, "From Max": 1.05})
            dots = node("TexVoronoi", {"Vector": coords, "Scale": 1.45})
            dots = node(
                "MapRange",
                {"Value": dots, "From Min": 0.24, "From Max": 0.44, "To Min": 1.28, "To Max": 0.96},
            )
            color = shader.inputs["Emission Color"].links[0].from_socket
            azure = mix(color, (0.17, 1.48, 5.62, 1), 1, "MULTIPLY")
            color = mix(mix(color, azure, mask), dots, 1, "MULTIPLY")
            tree.links.new(color, shader.inputs["Emission Color"])
            tree.links.new(mix(color, (0.24, 0.24, 0.24, 1), 1, "MULTIPLY"), shader.inputs["Base Color"])


def smooth(path, steps=3):
    """Catmull-Rom samples through a sequence of section centres and radii."""
    p = np.asarray([path[0], *path, path[-1]], float)
    out = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        for t in np.arange(steps) / steps:
            out.append(
                b + 0.5 * t * ((c - a) + t * ((2 * a - 5 * b + 4 * c - d) + t * (3 * b - a - 3 * c + d)))
            )
    return out + [p[-1]]


def loft(group, color, rings, bands=None, creases=None):
    n, k = len(rings[0]), len(rings)
    verts = np.asarray(rings, dtype=float).reshape(-1, 3)
    faces = []
    for j in range(k - 1):
        a, b = j * n, (j + 1) * n
        for i in range(n):
            h = (i + 1) % n
            faces.append((a + i, a + h, b + h, b + i))
    faces.extend([tuple(reversed(range(n))), tuple(range(n * (k - 1), n * k))])
    mesh = bpy.data.meshes.new(group)
    mesh.from_pydata(verts.tolist(), [], faces)
    mesh.materials.append(mats[color])
    if bands:
        for start, end, name in bands:
            mesh.materials.append(mats[name])
            for i in range(start * n, end * n):
                mesh.polygons[i].material_index = len(mesh.materials) - 1
    if color in ("spike", "horn", "claw", "lip", "gum", "stalk") and creases is None:
        height, angle = np.mgrid[0:k, 0:n]
        t = height / (k - 1)
        if color in ("lip", "gum", "stalk"):
            creases = 0.64 * (1 - t) ** 2 + 0.28 * np.maximum(np.cos(10 * angle * tau / n), 0) ** 3
        else:
            creases = 0.68 * np.clip(1 - 1.5 * t, 0, 1)
            creases += (0.32 if color == "spike" else 0.15) * np.maximum(
                np.cos((6 if color == "spike" else 9) * angle * tau / n + 0.5 * t), 0
            ) ** 3
    if color in ("hide", "cuff"):
        x, y, z = verts.T
        creases = 0.35 * np.clip((3.25 - z) / 3.25, 0, 1)
        if group == "body":
            creases += 0.25 * np.exp(-(((x + 10) / 0.5) ** 2))
            creases += 0.2 * np.exp(-(((x + 13) / 0.35) ** 2))
        elif group.startswith("hand"):
            creases += 0.21 * np.exp(-(((x - 0.98) / 0.27) ** 2))
        else:
            creases += 0.18 * np.exp(-(((x + 9.4) / 0.27) ** 2))
    if color == "spike":
        crest = np.clip((t - 0.47) * 1.45, 0, 1) ** 2
        crest *= 0.84 + 0.16 * np.cos(angle * tau / n * 4)
        mesh.attributes.new("crest", "FLOAT", "POINT").data.foreach_set("value", crest.astype("f").ravel())
    if creases is not None:
        mesh.attributes.new("crease", "FLOAT", "POINT").data.foreach_set(
            "value", np.array(creases, "f").ravel()
        )
    if color == "hide":
        x, y, z = verts.T
        if group == "body":
            blue = (z - 4.4 - 0.38 * x - 5.5) - abs(y) * 0.68
            blue = np.maximum(blue, (z - 1.6) - abs(y) * 0.4 - np.maximum(0, x + 19) * 0.68)
        elif group.startswith("hand"):
            blue = np.maximum(
                2.6 - ((x - 3) / 2) ** 2 - ((abs(y) - 8) / 1.6) ** 2,
                1.55 - ((x - 7.4) / 1.35) ** 2 - ((abs(y) - 8) / 2.6) ** 2,
            )
            blue = np.minimum(blue, z - 2)
        else:
            blue = z - 6.5 - (x + 7) ** 2 * 0.18
        mesh.attributes.new("blue", "FLOAT", "POINT").data.foreach_set(
            "value", np.clip(blue, -0.3, 1.2).astype("f")
        )
        mesh.attributes.new("rest", "FLOAT_VECTOR", "POINT").data.foreach_set(
            "vector", verts.astype("f").ravel()
        )
    mesh.polygons.foreach_set("use_smooth", np.ones(len(faces), dtype=bool))
    obj = bpy.data.objects.new(group, mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = root
    parts.append((group, mesh, verts))


def angles(n):
    return [tau * i / n for i in range(n)]


def tube(group, color, path, n=20, flutes=0):
    rings = []
    path = smooth(path)
    p = [V(r[:3]) for r in path]
    for i, (q, r) in enumerate(zip(p, path)):
        w = (p[min(i + 1, len(p) - 1)] - p[max(0, i - 1)]).normalized()
        if i == 0:
            u = w.orthogonal().normalized()
        v = w.cross(u).normalized()
        u = v.cross(w)
        rings.append(
            [q + float(r[3]) * (1 + 0.046 * sin(flutes * t)) * (u * cos(t) + v * sin(t)) for t in angles(n)]
        )
    loft(group, color, rings)


def oval(group, color, p, r):
    x, y, z = p
    a, b, c = r
    loft(
        group,
        color,
        [
            [(x + a * cos(s) * cos(t), y + b * cos(s) * sin(t), z + c * sin(s)) for t in angles(24)]
            for s in [pi * (i / 16 - 0.5) * 0.999 for i in range(17)]
        ],
    )


def back():
    rings = []
    for x, w, z, h in smooth(
        [
            (-24, 0.06, 1.6, 0.06),
            (-22, 0.72, 1.24, 0.62),
            (-19, 1.55, 2.15, 1.31),
            (-15, 3.2, 3.7, 3),
            (-12, 4.45, 4.8, 4.3),
            (-9, 6.1, 5.9, 5.6),
            (-5, 7.35, 7.2, 7),
            (-2, 7.64, 8, 7.75),
            (0, 6.8, 8.1, 7.4),
            (0.7, 4, 8.6, 5),
        ]
    ):
        rings.append([(x, w * cos(t), z + h * sin(t)) for t in angles(48)])
    loft("body", "hide", rings)
    # Overlapping swept scutes, tall in the middle, splayed along the sides.
    for i, (x, z, r) in enumerate(
        [
            (-0.85, 15.4, 2.16),
            (-3.8, 14.15, 2.15),
            (-6.85, 12, 1.88),
            (-10.1, 9.65, 1.56),
            (-13, 7.5, 1.31),
            (-15.9, 5.55, 1.01),
            (-18.6, 3.72, 0.79),
            (-21, 2.25, 0.54),
        ]
    ):
        for s in [0, -1, 1] if i < 4 else [0]:
            y = s * r * 1.52
            b = z - abs(s) * 1.15
            rings = []
            for lean, rise, w in smooth(
                [
                    (-0.12, -0.84, 0.34),
                    (-0.07, -0.05, 1.13),
                    (-0.51, 0.54, 1.11),
                    (-1.11, 1.26, 0.86),
                    (-1.67, 1.84, 0.47),
                    (-2.04, 2.64, 0.012),
                ]
            ):
                rings.append(
                    [
                        (
                            x + r * (0.10 + lean + 0.81 * w * cos(t)),
                            y * (1 + 0.13 * rise) + r * w * sin(t) * (1 + 0.08 * cos(4 * t)),
                            b
                            + r
                            * (
                                rise * (1 - 0.24 * abs(s) - 0.037 * i)
                                + w * (0.32 * cos(t) - 0.36 * abs(sin(t)))
                            ),
                        )
                        for t in angles(24)
                    ]
                )
            loft("body", "spike", rings)


def legs(s):
    fore, rear = "hand" + str(s), "hip" + str(s)
    oval(fore, "hide", (-2.72, s * 6, 5.25), (4.15, 3.7, 4.98))
    # Shoulder, elbow pleats, forearm and palm share a continuous surface.
    rings = []
    for x, y, z, w, h in smooth(
        [
            (-4, 7, 4, 2, 3),
            (-2, 7.45, 3.4, 2.9, 3.25),
            (-0.5, 7.8, 3, 2.75, 2.85),
            (0.13, 7.9, 2.85, 2.46, 2.6),
            (0.44, 7.9, 2.8, 2.53, 2.65),
            (1, 8, 2.57, 2.29, 2.39),
            (2.85, 8, 2.21, 2.43, 2.18),
            (5, 8, 1.95, 2.16, 1.86),
            (6.8, 8.25, 1.8, 3.82, 1.76),
            (8.5, 8.3, 1.45, 3.73, 1.43),
            (9.6, 8.3, 1.4, 2.1, 1.1),
        ]
    ):
        rings.append([(x, s * y + w * cos(t), z + h * sin(t)) for t in angles(30)])
    loft(fore, "hide", rings)
    for i in (-1.5, -0.5, 0.5, 1.5):
        x, y = 10.68 - 0.89 * i * i, s * (8.32 + i * 2.16)
        tube(
            fore,
            "cuff",
            [
                (x - 2, y - s * i * 0.35, 1.52, 1.38),
                (x - 0.69, y, 1.36, 1.05),
                (x - 0.25, y + s * i * 0.09, 1.33, 1.16),
                (x + 0.11, y + s * i * 0.21, 1.32, 0.88),
            ],
        )
        tube(
            fore,
            "claw",
            [
                (x - 0.42, y, 1.24, 0.81),
                (x + 0.45, y + s * i * 0.32, 1.36, 0.86),
                (x + 1.41, y + s * i * 0.66, 1, 0.57),
                (x + 2.18, y + s * i * 0.84, 0.04, 0.026),
            ],
            24,
            5,
        )
    oval(rear, "hide", (-8, s * 5.1, 4.34), (4.14, 3.78, 4.24))
    tube(
        rear,
        "hide",
        [
            (-7, s * 5, 4.3, 3.1),
            (-8.6, s * 6.8, 3.4, 3),
            (-9.6, s * 7.22, 2.8, 2.45),
            (-10.5, s * 7.65, 2.57, 2.25),
        ],
    )
    tube(
        rear,
        "cuff",
        [
            (-9.4, s * 7, 2.8, 2),
            (-10.45, s * 7.6, 2.42, 2.45),
            (-11.35, s * 7.97, 2.1, 2.26),
            (-11.79, s * 8.08, 2, 1.65),
        ],
    )
    tube(
        rear,
        "claw",
        [
            (-10.6, s * 7.8, 2.25, 1.62),
            (-12.22, s * 8.44, 1.63, 1.64),
            (-13.55, s * 9.5, 1.25, 1.25),
            (-14.82, s * 10.85, 1.06, 0.74),
            (-15.88, s * 11.84, 1.95, 0.025),
        ],
        28,
        6,
    )


def rim(t, r, x=0):
    a, b = sin(t), cos(t)
    notch = max(0, -b) ** 6 * cos(t * 6)
    return V(
        (
            9.15 - 4.32 * a * a - 1.05 * b + x,
            r * a * (1 - 0.061 * b),
            11.6 + r * b + 0.56 * notch * min(1, r / 6),
        )
    )


def face():
    # One continuous funnel from the oesophagus over the rolled lip to the neck.
    rings, folds = [], []
    profile = [(0.04, 1.8, 0, 0.55), (2.4, 2.2, 0, 0.32), (3.16, 2.43, 0, 0.12)]
    for i in range(4):
        r = 3.5 + 0.57 * i
        for dr, x, dark in [(0, 0, 0.56), (0.035, 0.32, 0.02), (0.24, 0.45, 0)]:
            profile.append((r + dr, 2.66 + 0.24 * i + x - 4.83 * (0.13 + 0.206 * i), 0.13 + 0.206 * i, dark))
    edge = len(profile) - 1
    profile.extend(
        [
            (5.74, -0.83, 1, 0.18),
            (5.93, -0.18, 1, 0.12),
            (6.16, 0.48, 1, 0),
            (6.68, 0.76, 1, 0),
            (7.11, 0.54, 1, 0),
            (7.35, -0.04, 1, 0.45),
            (7.57, 0.05, 1, 0.06),
            (7.94, -0.26, 1, 0),
            (8.08, -1, 1, 0.29),
            (8.51, -1.9, 1, 0.02),
            (8.64, -3, 1, 0.03),
            (8.37, -4.15, 1, 0.35),
            (8.12, -4.81, 1, 0),
            (7.47, -5.92, 1, 0),
            (6, -6.64, 1, 0.19),
            (3, -8, 1, 0.2),
            (0.03, -9, 1, 0.1),
        ]
    )
    for j, (r, x, f, dark) in enumerate(smooth(profile, 2)):
        ring, shade = [], []
        for t in angles(144):
            wave = (0.5 + 0.5 * cos(34 * t + 0.55 * sin(8 * t))) ** 4
            groove = wave if 2 * edge + 4 < j < 2 * edge + 12 else 0
            p = rim(t, r - 0.11 * groove)
            p.x = x + f * p.x - 0.17 * groove + max(0, -cos(t)) ** 3 * f * min(1, r / 6) * 1.12
            if j >= 2 * edge + 27:
                blend = min(1, (j - 2 * edge - 27) / 4)
                p.x = (1 - blend) * p.x + blend * (-2 + 0.22 * r)
            p.z += 0.072 * cos(13 * t + 0.31 * j) * min(1, r / 3)
            ring.append(p)
            shade.append(max(0, dark + 0.26 * groove))
        rings.append(ring)
        folds.append(shade)
    loft(
        "face",
        "lip",
        rings,
        [(0, 7, "deep"), (7, edge * 2 + 2, "throat"), (edge * 2 + 2, edge * 2 + 12, "gum")],
        folds,
    )
    for s in (-1, 1):
        tube(
            "lower",
            "horn",
            [
                (8.83, s * 3.38, 5.3, 0.9),
                (9.48, s * 3.45, 6.35, 1.68),
                (10.08, s * 3.45, 7.41, 1.48),
                (10.45, s * 3.36, 9.13, 0.73),
                (10.22, s * 3.02, 11.19, 0.04),
            ],
            36,
            9,
        )
        for d in (89, 103, 116):
            p = rim(radians(s * d), 5.77, -0.26)
            tube(
                "face",
                "horn",
                [
                    (p.x - 0.17, p.y + 0.46 * s, p.z, 0.37),
                    (*p, 0.61),
                    (p.x + 0.29, p.y - 0.59 * s, p.z + 0.17, 0.1),
                ],
                16,
            )
        for i, d in enumerate((25, 52, 78, 104)):
            t = radians(s * d)
            p = rim(t, 7.78, -2.71)
            normal = V((0.43, 0.92 * sin(t), 0.92 * cos(t))).normalized()

            def along(a, r, p=p, normal=normal):
                return (*p.lerp(p + normal, a), r)

            tube("face", "lip", [along(-1.34, 1.31), along(-0.62, 1.99), along(0.26, 2.1), along(0.79, 1.45)])
            tube("face", "gum", [along(0.54, 1.71), along(0.84, 1.82), along(1.24, 1.53), along(1.25, 1.18)])
            tube(
                "face",
                "stalk",
                [
                    along(0.98, 1.2),
                    along(1.3, 1.18),
                    along(1.5, 0.79),
                    along(1.87, 0.68),
                    along(2.24, 0.49),
                    along(2.58, 0.61),
                    along(3, 0.44),
                ],
            )
            oval("eye" + str(i), "eye", p + normal * 3.18, (1.31,) * 3)
    tube(
        "upper",
        "lip",
        [
            (6, 0, 18.32, 2.36),
            (7.45, 0, 18.36, 2.37),
            (8.22, 0, 18.21, 2.04),
            (8.79, 0, 18.12, 2.22),
            (9.39, 0, 17.86, 1.8),
        ],
        32,
        8,
    )
    tube(
        "upper",
        "horn",
        [
            (8.77, 0, 18.07, 1.56),
            (9.85, 0, 17.7, 1.89),
            (11.44, 0, 16.8, 1.58),
            (12.44, 0, 15.5, 0.95),
            (12.84, 0, 13.45, 0.035),
        ],
        36,
        9,
    )


def build():
    global root
    root = bpy.data.objects.new("Valgos", None)
    root.scale = (0.096, 0.094, 0.093)
    bpy.context.collection.objects.link(root)
    palette()
    back()
    legs(1)
    legs(-1)
    face()
    # A small look towards the camera keeps the near tusk visible as the
    # shoulder turns away. Pivot at the centre of the neck, behind the lips.
    neck = bpy.data.objects.new("Neck", None)
    bpy.context.collection.objects.link(neck)
    neck.parent = root
    neck.location.x = 4.2
    for obj in list(root.children):
        if obj.type == "MESH" and not obj.name.startswith(("body", "hand", "hip")):
            obj.parent = neck
            obj.location.x = -4.2

    def look(scene):
        a = root.parent.rotation_euler.z
        neck.rotation_euler.z = -cos(a) * (0.103 + 0.31 * max(0, sin(a)))

    bpy.app.handlers.render_pre.append(look)
    return root


def pose(row_name, phase):
    # Travel, lift, pitch, jaw aperture. The third drawing is the impact.
    t = tau * phase
    walk = row_name == "walk"
    idle = row_name == "idle"
    sway = roll = blink = 0
    if walk:
        dx, dz, pitch, gape = -0.34, 0.51 + 0.49 * cos(2 * t), 3 + 3 * cos(2 * t), 0.95 + 0.046 * sin(2 * t)
        roll, sway = 0.073 * cos(t), 0.97 * sin(t + 0.6)
    elif idle:
        breath = sin(t)
        gesture = max(0, -breath) ** 3
        dx, dz = 0.36 * breath, 0.68 * breath
        pitch, gape = 3 * breath, 1 + 0.038 * breath - 0.13 * gesture
        roll, sway = 0.078 * gesture, 0.48 * (1 - cos(t))
        blink = max(0, -cos(t)) ** 8
    else:
        dx, dz, pitch, gape = [
            (-1.38, 1.15, 6, 0.63),
            (-1.38, 3.28, 20, 1.095),
            (1.83, -0.92, -7, 1.065),
            (1.5, -3.74, -8, 0.345),
            (-0.5, 0.95, 5, 0.96),
        ][round(phase * 5)]

    for group, mesh, rest in parts:
        xyz = rest.copy()
        x, y, z = xyz.T
        if group == "body":
            # Bend from the hips, with a counter-swing that builds to the tip.
            f = np.clip((x + 14) / 15, 0, 1) * np.clip(z / 8, 0, 1)
            tail = np.clip((-x - 8) / 16, 0, 1)
            y += sway * f + tail**1.5 * (3.6 * sin(t - 0.8) if walk else 1.95 * sin(t))
            x += f * (min(dx, 0.42) - pitch * 0.007 * z)
            z += f * (dz + (gape - 1) * 2 + roll * y)
            z += tail * (0.45 * (1 - cos(t)) if walk or idle else 0.35 * abs(dx))
        elif group.startswith(("hand", "hip")):
            side = -1 if "-" in group else 1
            front = group.startswith("hand")
            weight = np.clip((x + 3) / 10 if front else (-x - 6) / 6, 0, 1)
            upper = np.clip(z / 9, 0, 1) * (1 - weight)
            if walk:
                stride = t + (pi if (side == 1) == front else 0)
                step = max(0, sin(stride + 0.51))
                x -= weight * (3.16 if front else 1.77) * cos(stride + 0.51)
                y += side * weight * step
                z += (1.66 if front else 1.15) * weight * step
            x += upper * dx * 0.46
            y += upper * sway * 0.7
            z += upper * (dz * 0.64 + roll * y)
        else:
            if group in ("upper", "lower"):
                if group == "lower":
                    y *= 1 - 0.25 * max(0, 0.84 - gape)
                z += (1 if group == "upper" else -1) * 5.05 * (gape - 1)
            elif group.startswith("eye"):
                # Blink by drawing the bright surface into the socket.
                centre = rest.mean(axis=0)
                z[:] = (
                    11.6
                    + (centre[2] - 11.6) * (gape + 0.42 * max(0, 0.92 - gape))
                    + (z - centre[2]) * (1 - 0.92 * blink)
                )
                x -= 0.51 * blink
                y *= 1 - 0.075 * blink
                z -= (centre[2] - 11.6) * 0.086 * blink
            else:
                # The inner rim closes first, pushing the thick cheek outward.
                squash = max(0, 0.92 - gape)
                outer = np.clip((np.hypot(z - 11.6, y) - 5.5) / 3, 0, 1)
                corner = np.exp(-(((abs(y) - 4.7) / 1.9) ** 2))
                z[:] = 11.6 + (z - 11.6) * (
                    gape + 0.42 * squash * outer - 0.28 * squash * corner * (1 - outer)
                )
            a = radians(pitch)
            x[:], z[:] = (
                5.45 + dx + (x - 6) * cos(a) - (z - 11.6) * sin(a),
                11.6 + dz + (x - 6) * sin(a) + (z - 11.6) * cos(a),
            )
            y[:], z[:] = (
                sway + y * cos(roll) - (z - 11.6) * sin(roll),
                11.6 + y * sin(roll) + (z - 11.6) * cos(roll),
            )
        mesh.vertices.foreach_set("co", xyz.astype("f").ravel())
        mesh.update()
