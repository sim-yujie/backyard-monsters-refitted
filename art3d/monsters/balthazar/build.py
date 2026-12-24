"""IC5. Dimensions are in battle pixels, with the origin under the feet.

The kit turns the root after posing each row. Drivers use the resulting angle
to ease between wing sweeps and to reproduce the painted foreshortening.
The pose table controls the full stroke independently of that viewing angle.
"""

from math import cos, pi, radians, sin, tau

import bpy
from mathutils import Vector

from paint import skin


def colour(h):
    return tuple(((v / 255 + 0.055) / 1.055) ** 2.4 for v in bytes.fromhex(h))


def wash(name, light, middle, dark):
    mat = skin(name, colour(light), colour(middle), colour(dark), mottling=0.105, crease=0.94)
    # Restrict the warm wash to the high planes. Keep the deep red in the folds.
    for n in mat.node_tree.nodes:
        if n.type == "MAP_RANGE" and abs(n.inputs["From Min"].default_value - 0.48) < 0.001:
            n.inputs["From Min"].default_value = 0.69
        if n.type == "VECT_MATH" and n.operation == "DOT_PRODUCT":
            n.inputs[1].default_value = (-0.54, -0.42, 0.73)
    # Let the rim light pick out the leading bones and worn high ridges.
    if name in {"Bone", "Horn", "Hide", "Tooth", "Crest"}:
        shader = mat.node_tree.nodes["Principled BSDF"]
        shader.inputs["Specular IOR Level"].default_value = 0.065
        shader.inputs["Roughness"].default_value = 0.74
    return mat


def joint(name, parent=None, at=(0, 0, 0), data=None):
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = at
    return obj


def mesh(parent, mat, verts, faces, sub=1):
    if batch is not None:
        batch.append((mat, verts, faces, sub))
        return
    data = bpy.data.meshes.new(mat.name)
    data.from_pydata(verts, [], faces)
    data.materials.append(mat)
    data.polygons.foreach_set("use_smooth", [True] * len(faces))
    obj = joint(mat.name, parent, data=data)
    if sub:
        mod = obj.modifiers.new("Smooth", "SUBSURF")
        mod.levels = mod.render_levels = sub
    return obj


def loft(parent, mat, rings, sub=1):
    n = len(rings[0])
    verts = [v for ring in rings for v in ring]
    faces = []
    for i in range(len(verts) - n):
        following = i + 1 if (i + 1) % n else i + 1 - n
        faces.append((i, following, following + n, i + n))
    faces.extend([tuple(reversed(range(n))), tuple(range(len(verts) - n, len(verts)))])
    return mesh(parent, mat, verts, faces, sub)


def oval(parent, mat, pos, size):
    x, y, z = pos
    a, b, c = size
    return loft(
        parent,
        mat,
        [
            [(x + a * cos(t) * cos(i * tau / 16), y + b * cos(t) * sin(i * tau / 16), z + c * sin(t)) for i in range(16)]
            for t in [j * pi / 10 for j in range(-5, 6)]
        ],
    )


def tube(parent, mat, path, sub=1):
    pts = [Vector(p[:3]) for p in path]
    rings = []
    for i, (p, q) in enumerate(zip(pts, path)):
        tangent = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if i == 0:
            u = Vector((1, 0, 0)) if batch is not None else tangent.orthogonal().normalized()
        u = (u - tangent * u.dot(tangent)).normalized()
        v = tangent.cross(u)
        rings.append([p + q[3] * (cos(j * tau / 10) * u + sin(j * tau / 10) * v) for j in range(10)])
    return loft(parent, mat, rings, sub)


# Record the same indexed geometry in each sweep before making the
# left and right meshes. The shape keys must have identical vertex order.
batch = None


# Each entry gives the wrist, trailing edge, tip and claw for front near,
# front far, rear near and rear far. The two fans open independently.
SPREAD = [
    ((-4, 9, 25), (-6, 13.8, 13.7), (-3, 18.6, 12.2), (-2, 19.5, 6)),
    ((-4, 11, 24.5), (-3.8, 14, 16), (-2, 19.7, 11), (-1, 20, 5.6)),
    ((-3, 10, 21), (-3.5, 12, 14), (-1, 21, 14), (0, 22, 9)),
    ((-5, 7.4, 23.5), (-5.8, 12.5, 16), (-6, 18.8, 15), (-5, 19, 11)),
]
UPSTROKE = [
    ((-5, 9, 35), (-4, 12, 25), (-3, 18, 32), (-1, 19, 28)),
    ((-3, 11, 27), (-2, 14, 24), (-1, 19, 25), (0, 21, 22)),
    ((-4, 10, 35), (-4, 12, 30), (-3, 20, 40), (-2, 22, 39)),
    ((-3, 5.8, 32.2), (-4, 9, 23), (-5, 16, 29), (-4.5, 17, 27)),
]
STRIKE = [
    ((-8, 10, 22), (-8, 14, 15), (-9, 18, 12), (-8, 20, 7)),
    ((-7, 12, 19), (-5, 15, 11), (-5, 20, 9), (-4, 22, 6)),
    ((-6, 9, 22), (-6, 14, 12.5), (-6, 21.5, 15), (-4, 23, 12)),
    ((-4, 7, 17), (-6, 10, 5), (-8, 12, 4), (-9, 13, 1)),
]


def oblique_fan(index, lift, sweep):
    if lift > 6:
        profile, bow = UPSTROKE, (-1.2, 1, 2.2)
    elif sweep < -4:
        profile, bow = STRIKE, (-1.8, 1.4, 1.7)
    else:
        profile, bow = SPREAD, (-1.8, 2.1, 1.8)
    arm, edge, tip, nail = map(Vector, profile[index])
    if profile is SPREAD:
        if lift < 0:
            # Cup the fan in the downstroke.
            for p in (edge, tip, nail):
                p.y += 0.74 * lift
                p.z -= 0.78 * lift
        for p, weight in [(arm, 0.6), (edge, 0.85), (tip, 1), (nail, 1.2)]:
            p.z += lift * weight * (1.8 if index in (0, 2) else 1.25)
            p.x += sweep * weight
    return arm, edge, tip, nail, arm.lerp(tip, 0.5) + Vector(bow)


def fan(view, lift, sweep, perched):
    if view >= 4:
        return oblique_fan(view - 4, lift, sweep)

    def point(profile, travel=(0, 0, 0)):
        x, y, z = profile[view]
        a, b, c = travel
        return Vector((x + a, y + b, z + c))

    recovery = view == 3
    if recovery:
        view = 0
    lift *= (0.46, 1.27, 1.92)[view]
    arm = point([(-6.3, 7.5, 26), (-7.1, 8.6, 24), (-6, 7.6, 26.6)], (0, 0, lift * 0.64))
    tip = point([(-17.55, 13, 22), (-6, 18.52, 9.4), (-7, 18.5, 15.95)], (sweep, -abs(lift) * 0.15, lift))
    nail = point([(-18.52, 14, 16.6), (-4, 18, 4), (-6, 18.5, 10.4)], (sweep * 1.4, -abs(lift) * 0.2, lift * 1.15))
    edge = point([(-10.5, 10, 21.4), (-8, 13, 13.3), (-6, 12, 18.6)], (sweep * 0.55, -abs(lift) * 0.12, lift * 0.8))
    if view == 2 and lift > 6:
        edge.z -= 3
        arm.z += 0.9
        tip.z -= 1.5
    if perched:
        arm = Vector((-7, 10.22, 23.82 + lift * 0.7))
        tip = Vector((3.33, 10.3 + lift, 7.4 + lift))
        nail = Vector((4.23, 8.28 + lift, 2.57 + lift * 0.35))
        edge = Vector((-2.33, 9.05 + lift * 0.5, 8.5 + lift))
    if not perched and lift < 0:
        tip += Vector((0, 0.33 * lift, -0.25 * lift))
        nail += Vector((0, 0.67 * lift, -0.62 * lift))
    if not perched and lift > 0:
        tip.y += 0.084 * lift
        nail.y += 0.13 * lift
        edge.y += 0.066 * lift
    arc = arm.lerp(tip, 0.54) + Vector((-1.25, 1.63, 2.09))
    if perched:
        arc = arm.lerp(tip, 0.52) + Vector((2.1, 2.14, 0.08))
    if recovery and lift < 0:
        arm = Vector((-8.1, 8.36, 24.2))
        tip = Vector((-6.73, 13.3, 11.74))
        nail = Vector((-3.7, 12.2, 8.5))
        edge = Vector((-2.32, 11.5, 15.1))
        arc = Vector((-9.7, 12.28, 18.23))
    elif recovery:
        # Carry the leading edge over the horn. Curl the last digit forward.
        arm = Vector((-1.6, 9.7, 35.8))
        tip = Vector((7.51, 14.8, 34.49))
        nail = Vector((10.21, 14.5, 30.35))
        edge = Vector((1.9, 12, 31.85))
        arc = Vector((4.76, 12.45, 36.61))
    elif sweep < -4:
        # The membranes trail horizontally behind the bite.
        arm += Vector((0, 0, [-2.6, -4.25, -7.5][view]))
        tip += Vector((0, 1.1, [-7.1, -5.2, -9.5][view]))
        edge += Vector((0, 0.5, [-4.1, -5, -9][view]))
        nail += Vector((1, 1, [-2.9, -0.3, -8.4][view]))
        if view == 0:
            arm.y = 6.3
            tip.y = nail.y = 6.6
            edge.y = 7.7
            nail.z = tip.z - 2
        arc = arm.lerp(tip, 0.5) + Vector((-1.68, 1.4, 2.1))
    return arm, edge, tip, nail, arc


def wing(view, lift, sweep, perched):
    arm, edge, tip, nail, arc = fan(view, lift, sweep, perched)
    shoulder = Vector((-5, 2.5, 18.5))
    # A radial fan. All fingers and the membrane share the same bent rays.
    elbow = shoulder.lerp(arm, 0.48) + Vector((-1.36, 0.53, -0.62))
    outer = edge.lerp(tip, 0.54) + Vector((-0.76, 0.67, 0.22))
    inner = shoulder.lerp(edge, 0.63) + Vector((-0.35, 0.56, -0.48))
    if view == 3 and lift > 0:
        inner += Vector((-3.8, -0.2, 0.5))
    ends = [shoulder, inner, edge, outer, tip]
    bows = [
        elbow - shoulder.lerp(arm, 0.48),
        Vector((-0.65, 0.09, -0.18)),
        Vector((-0.78, 0.65, 0.32)),
        Vector((-0.91, 1.16, 1.09)),
        arc - arm.lerp(tip, 0.54),
    ]

    def ray(i, t):
        return arm.lerp(ends[i], t) + bows[i] * (4 * t * (1 - t))

    def membrane(u, t):
        i = min(int(u), 3)
        f = u - i
        rise = sin(f * pi)
        r = t - (0.12 + 0.023 * i) * rise * t**3
        p = ray(i, r).lerp(ray(i + 1, r), f)
        p.x -= 0.62 * rise * sin(r * 2.68)
        return p

    verts = [membrane(i / 6, 0.025 + 0.975 * j / 12) for j in range(13) for i in range(25)]
    faces = [(i, i + 1, i + 26, i + 25) for i in range(300) if i % 25 != 24]
    mesh(body, web, verts, faces)
    for i in range(5):
        r = [1.06, 0.46, 0.52, 0.46, 0.83][i]
        path = [(*ray(i, j / 10), r * (1 - 0.38 * j / 10 + 0.13 * cos(j * pi / 3))) for j in range(11)]
        if i == 0:
            path += [(-6.12, 0.12, 16, 1.24)]
        tube(body, red, path)
        if i > 0:
            nail_end = nail if i == 4 else ends[i] + (nail - tip) * (0.39 if i == 3 else 0.18)
            hook = ends[i].lerp(nail_end, 0.56) + Vector((-0.5, 0.56, 0)) * (r / 0.8)
            tube(body, ivory, [(*ray(i, 0.974), r * 0.78), (*ends[i], r), (*hook, r * 0.59), (*nail_end, 0.02)])
    oval(body, red, arm, (1.12, 1.03, 1.09))
    tube(
        body,
        ivory,
        [(*arm, 0.72), (*(arm + Vector((0.24, -0.34, 0.84))), 0.56), (*(arm + Vector((1.04, -1.12, 1.6))), 0.04)],
    )
    for t in [0.34, 0.72, 0.96]:
        oval(body, red, ray(4, t), (0.76, 0.69, 0.7))


def make_wings(lift, sweep, perched):
    global batch
    sets = []
    for view in range(1 if perched else 8):
        batch = []
        wing(view, lift, sweep, perched)
        sets.append(batch)
    batch = None
    for side in (-1, 1):
        for i, (mat, verts, faces, sub) in enumerate(sets[0]):

            def mirror(points, side=side):
                return [(x, y * side, z) for x, y, z in points]

            if side < 0:
                faces = [tuple(reversed(f)) for f in faces]
            obj = mesh(body, mat, mirror(verts), faces, sub)
            if i == 0:
                obj.modifiers.new("Leather", "SOLIDIFY").thickness = 0.25
            wings.append(obj)
            if perched:
                continue
            obj.shape_key_add(name="Sweep")
            def sweep_key(name, index, expr):
                key = obj.shape_key_add(name=name)
                key.data.foreach_set("co", [v for p in mirror(sets[index][i][1]) for v in p])
                bind(key.driver_add("value").driver, expr)

            # Interpolate between the side, three-quarter and axial fans.
            sweep_key("Front", 1, "min(0,sin(a))**2*cos(2*a)**2")
            sweep_key("Back", 2, "max(0,sin(a))**2*cos(2*a)**2")
            for sign, label, index in [(-1, "Near", 4), (1, "Far", 5)]:
                sweep_key("Forward " + label, index, f"max(0,{-sign*side}*sin(2*a))**2*(sin(a)<0)")
                sweep_key("Rear " + label, index + 2, f"max(0,{sign*side}*sin(2*a))**2*(sin(a)>0)")
            if lift > 6 or lift < 0:
                sweep_key("Recovery", 3, f"max(0,{-side}*cos(a))**4*cos(2*a)**2")


def sections(parent, mat, profile):
    """Horizontal sections, specified from chin to crown."""
    rings = []
    for z, x, a, b in profile:
        rings.append([(x + a * cos(tau * j / 24), b * sin(tau * j / 24), z) for j in range(24)])
    return loft(parent, mat, rings, 2)


def skull():
    global eyes
    eyes = []
    sections(
        head,
        tan,
        [
            (15.5, 4, 1.6, 3.5),
            (16, 3, 4.8, 4.4),
            (19, 2.2, 5.4, 4.6),
            (22.2, 2, 4.9, 4.4),
            (23.1, 1.8, 4.6, 3.9),
            (23.35, 1.7, 3.4, 2.8),
        ],
    )
    # Broad, shallow nose pad. The folds fan down the snout to the upper lip.
    sections(
        head,
        tan,
        [
            (15.75, 8.15, 2.17, 3.85),
            (16.5, 7.5, 3.22, 4.86),
            (17.4, 7, 2.72, 3.45),
            (19.5, 6.3, 2, 1.56),
            (21, 5, 2.26, 1.91),
        ],
    )
    oval(head, tan, (7.82, 0, 19.16), (0.87, 1.52, 0.76))
    for x, z, w in [(8.43, 19.72, 1.29), (8.81, 19.22, 1.48)]:
        tube(head, tan, [
            (x - 0.75 * t*t, w * t, z - 0.31 * abs(t) + 0.14 * sin(abs(t)*tau), 0.33 - 0.26 * t*t)
            for t in [i / 6 for i in range(-6, 7)]
        ])
    for s in (-1, 1):
        tube(head, umber, [
            (9.16, 0.34*s, 18.62, 0.04), (9.09, 0.68*s, 18.73, 0.19),
            (8.96, 1.02*s, 18.71, 0.22), (8.68, 1.32*s, 18.4, 0.04),
        ])
        for i in range(2):
            tube(head, tan, [
                (8.6 - 0.4*i, (0.33 + i)*s, 19.2, 0.21),
                (9.12 - 0.29*i, (0.33 + 1.13*i)*s, 18.23, 0.33),
                (9.91 - 0.43*i, (0.48 + 1.36*i)*s, 17.35, 0.25),
                (10.48 - 0.76*i, (0.64 + 1.63*i)*s, 16.47, 0.38),
            ])
        # Eyes sit on angled planes to show the near orbit in profile.
        orbit = joint("Orbit", head, (5.6, s * 3.17, 20.15))
        orbit.rotation_euler = (0, -0.12, s * 0.53)
        oval(orbit, umber, (-0.55, 0, 0), (1.84, 2.82, 2.65))
        globe = joint("Lid", orbit, (0.49, 0, 0))
        eyes.append(globe)
        oval(globe, black, (0, 0, 0), (1.83, 1.99, 2.04))
        tube(
            orbit,
            tan,
            [
                (0.25, -s * 2.44, 1.37, 0.65),
                (0.8, -s * 1.6, 2, 0.58),
                (0.62, s * 0.16, 2.48, 0.76),
                (0.25, s * 2, 2.16, 0.69),
                (-0.08, s * 2.85, 0.4, 0.67),
                (0.03, s * 2.64, -1.63, 0.7),
                (0.28, s * 1.44, -2.52, 0.64),
                (0.37, -s * 0.5, -2.67, 0.41),
                (0.3, -s * 2, -1.55, 0.22),
            ],
            2,
        )
        tube(
            orbit,
            edge,
            [
                (0.75, -s * 2.54, 1.07, 0.14),
                (1.26, -s * 1.7, 1.77, 0.34),
                (1.3, -s * 0.24, 2.28, 0.32),
                (0.98, s * 1.1, 2.45, 0.15),
                (0.29, s * 2.2, 2, 0.04),
            ],
        )
        tube(
            head,
            tan,
            [
                (6.7, 0, 22, 0.76),
                (5, 1.1 * s, 22.85, 0.83),
                (2.5, 3.6 * s, 22.95, 0.76),
                (-1.4, 5.3 * s, 22.3, 0.6),
                (0, 4.25 * s, 19, 0.45),
            ],
        )
        tube(
            head, tan, [(2.9, 5 * s, 20, 1.45), (3.3, 5.45 * s, 18, 1.4), (5, 5 * s, 16, 1.2), (5.5, 4.42 * s, 15, 0.83)]
        )
        # Three shorter incisors on each side, then the corner sabre.
        for i, (x, y, length) in enumerate([(9.1, 0.75, 2.7), (8.96, 2.1, 2.1), (8.38, 3.35, 1.95), (7.36, 4.45, 5)]):
            x += 1.04 - 0.1 * i
            z = 16.25 - 0.15 * i
            oval(head, tan, (x - 0.39, y * s, z + 0.36), (0.94, 0.92, 0.84))
            r = 0.7 if i < 3 else 0.84
            tube(
                head,
                ivory,
                [
                    (x - 0.18, y * s, z + 0.5, r * 0.87),
                    (x, y * s, z, r),
                    (x + 0.32, (y + 0.14) * s, z - length * 0.38, r * 0.69),
                    (x + 0.57, (y + 0.15) * s, z - length * 0.76, r * 0.36),
                    (x + 0.53, y * s, z - length, 0.015),
                ],
                2,
            )
        # Banded horn emerging from the temple.
        tube(
            head,
            horn,
            [
                (1.12, 4.32 * s, 21.4, 2.07),
                (1.22, 6 * s, 21.55, 2.21),
                (1.21, 7.75 * s, 22.2, 1.58),
                (0.84, 9.25 * s, 23.48, 1.09),
                (0.02, 10 * s, 24.74, 0.57),
                (-1.2, 10.85 * s, 26.12, 0.04),
            ],
            2,
        )
        for j in range(4):
            r = 2.31 - j * 0.23
            y = 5.8 + 0.72 * j
            x, z = 1.21 - 0.03 * j, 21.55 + 0.085 * j * j
            tube(
                head,
                horn,
                [
                    (x + 0.18, (y - 0.24) * s, z - 0.12, r * 0.86),
                    (x, y * s, z, r * 1.13),
                    (x - 0.25, (y + 0.25) * s, z + 0.2, r * 0.89),
                ],
            )
        tube(
            head,
            horn,
            [
                (1.83, 4.88 * s, 21, 1.47),
                (0.63, 5.35 * s, 23.39, 1.07),
                (-0.33, 4.5 * s, 23.4, 0.87),
                (-1.41, 2.84 * s, 23.5, 0.88),
                (-2, 0, 23.55, 1.22),
            ],
        )
    for x, y, z, h, r in [
        (0.75, 0, 23.4, 6.9, 1.04),
        (-2.4, 0, 23.3, 3.55, 0.84),
        (-4.5, 0, 22.62, 2.65, 0.66),
        (-1.28, 2.85, 22.8, 2.43, 0.68),
        (-1.28, -2.85, 22.8, 2.43, 0.68),
    ]:
        oval(head, horn, (x, y, z), (r * 1.73, r * 1.8, r * 1.31))
        tube(
            head,
            ivory,
            [
                (x, y, z, r),
                (x - 0.24, y, z + h * 0.45, 0.84 * r),
                (x, y * 1.09, z + h * 0.8, 0.38 * r),
                (x + 0.66, y * 1.12, z + h, 0.018),
            ],
            2,
        )


def mouth():
    # Inside of the scream. The side walls roll forward at both corners.
    rings = []
    for z, x, w, d in [
        (-9, 4.5, 2.5, 1),
        (-8, 3.6, 2.75, 1.96),
        (-6, 2.65, 3.16, 2.75),
        (-2, 2.76, 4.23, 3.25),
        (-0.4, 3, 4.54, 3.87),
        (1, 5, 4.52, 2.32),
    ]:
        ring = []
        for j in range(25):
            t = (j - 12) * pi / 24
            ring.append((x + d * (1 - cos(t)), w * sin(t), z))
        rings.append(ring)
    faces = [(i, i + 1, i + 26, i + 25) for i in range(125) if i % 25 != 24]
    inside = mesh(jaw, throat, [v for ring in rings for v in ring], faces, 2)
    inside.modifiers.new("Lip", "SOLIDIFY").thickness = 0.47
    # A continuous cheek membrane closes the gap to the neck in profile.
    sections(jaw, throat, [
        (-8.88, 2.9, 2.05, 2.25), (-7, 2.4, 2.1, 3.03),
        (-4, 2.33, 1.74, 3.67), (-1, 2, 2.12, 4.46), (0, 2, 2.68, 4.6),
    ])
    oval(jaw, throat, (1.43, 0, -5.53), (2.4, 2.75, 3.22))
    oval(jaw, deep, (2.83, 0, -2.55), (1.53, 2.96, 3.64))
    oval(jaw, gum, (4.36, 0, -7.97), (1.93, 2.47, 0.84))
    oval(chin, tan, (4.5, 0, 0), (2.84, 3.2, 1.19))
    for s in (-1, 1):
        tube(
            jaw,
            tan,
            [
                (4.1, 5.04 * s, 1.54, 1.46),
                (5.62, 4.44 * s, 0.03, 1.02),
                (5.08, 3.38 * s, -3.72, 0.66),
                (4.93, 3.1 * s, -7.38, 0.84),
                (5.45, 2 * s, -9, 0.97),
            ],
            2,
        )
        tube(
            jaw,
            gum,
            [
                (6.35, 4.49 * s, 0.8, 0.48),
                (5.61, 3.96 * s, -2, 0.44),
                (5.45, 3.11 * s, -5, 0.38),
                (5.76, 2.27 * s, -8.62, 0.6),
            ],
        )
        for k in range(2):
            tube(
                jaw,
                gum,
                [
                    (2, 2.82 * s, -1, 0.22),
                    (2.9, (2.66 + k * 0.61) * s, -4, 0.33),
                    (4.1, (1.93 + k * 0.45) * s, -6, 0.36),
                    (5.25, 1.24 * s, -7.84, 0.21),
                ],
            )
        tube(
            chin,
            tan,
            [
                (4.8, 2.88 * s, 0.83, 0.59),
                (6.14, 2.46 * s, 0.08, 0.77),
                (6.57, 1.35 * s, -0.4, 0.67),
                (6.88, 0.03 * s, -0.87, 0.44),
            ],
        )
        for y, h in [(2.23, 1.78), (0.97, 0.92), (0.29, 0.66)]:
            x = 6.66 if y > 2 else 6.85
            r = 0.66 if y > 2 else 0.38
            tube(
                chin,
                ivory,
                [
                    (x - 0.86, y * s, 0.08, r * 0.9),
                    (x, y * s, 0.51, r),
                    (x + h * 0.77, y * 1.15 * s, 0.55 + h * 0.4, r * 0.63),
                    (x + h * 1.53, y * 1.19 * s, 0.46 + h, 0.02),
                ],
            )


def trunk():
    global legs
    legs = []
    # Roll each fold up from the spine towards the cheeks. The recessed
    # front leaves clearance behind the throat as the jaw stretches.
    rings = []
    for z, back, front, width in [
        (5.4, 0.45, 2.7, 1.5), (6, -1.3, 3, 2),
        (7.7, -2.1, 2.86, 2.54), (10.3, -2.45, 1.64, 3.12),
        (13.3, -4.07, 1.54, 3.9), (16.25, -6.5, 1.73, 4.65),
        (19.3, -7.49, 3.7, 5.01), (21.8, -6.24, 3.74, 4.1),
        (23.4, -5.8, 2.99, 3.89), (24.3, -3.6, 2.09, 2.72),
        (24.5, -2, 0.85, 1.4),
    ]:
        folds = [(0, 0)] if z < 7 or z > 21 else [(-0.69, 0.28), (-0.2, -0.38), (0.15, -0.29), (0.66, 0.54)]
        for dz, swell in folds:
            ring = []
            for i in range(40):
                t = tau*i/40
                u, v = cos(t), sin(t)
                ridge = swell * (1 - max(0, u)**2) + 0.18 * cos(8*t)
                x = (front+back)/2 + u*((front-back)/2 + ridge)
                rise = (1.4*abs(v) - 0.34*cos(4*t)) * min(1, (z-5)/6, (25-z)/5)
                ring.append((x, (width+ridge)*v, z+dz+rise))
            rings.append(ring)
    loft(body, red, rings, 2)
    oval(body, tan, (-2.62, 0, 23.3), (3.37, 3.33, 1.14))
    for s in (-1, 1):
        tube(body, red, [
            (-2.95, 0, 10.5, 0.24), (-5, 0.51*s, 14, 0.91),
            (-7.53, 1.16*s, 17.86, 1.04), (-6.9, 2.7*s, 19.55, 1.18),
            (-5.12, 3.83*s, 21, 0.76), (-2.73, 4.26*s, 22, 0.26),
        ])
        leg = joint("Ankle", body, (0, 1.76 * s, 7.1))
        legs.append(leg)
        tube(
            leg,
            tan,
            [(-0.72, 0, 1.25, 1.38), (-1, 0, -1.12, 1.05), (0.4, 0, -2.42, 1.08), (1.77, 0.15 * s, -3.36, 1.35)],
        )
        for k in (-1, 0, 1):
            l = 1 - abs(k) * 0.24
            tube(
                leg,
                tan,
                [
                    (0.64, 0, -2.61, 0.86),
                    (1.85, k * 0.57, -3.53, 0.72),
                    (3.54 * l, k * 0.99, -3.3 - l * 1.12, 0.66),
                    (4 * l, k * 1.13, -3.5 - l * 1.04, 0.43),
                ],
            )
            tube(
                leg,
                ivory,
                [
                    (3.32 * l, k * 0.92, -3.1 - l * 1.17, 0.5),
                    (4.37 * l, k * 1.16, -3.38 - l * 1.24, 0.41),
                    (5.46 * l, k * 1.29, -3.67 - l * 1.86, 0.024),
                ],
            )


def build():
    global root, body, head, jaw, chin, wings, red, ivory, tan, black, throat, gum, deep, edge, umber, horn, web
    root = joint("Flight")
    root.scale = (0.05,) * 3
    body = joint("Trunk", root)
    head = joint("Skull", body)
    head.scale.y = 0.91
    jaw = joint("Gape", head, (-0.7, 0, 16))
    chin = joint("Chin", head, (-1.53, 0, 7))
    wings = []
    red = wash("Hide", "c87855", "722317", "2a0d07")
    web = wash("Leather", "be5f46", "7e2d20", "421109")
    horn = wash("Horn", "a87055", "602e1c", "310f05")
    ivory = wash("Tooth", "fff1cd", "ceb085", "865535")
    tan = wash("Bone", "ecc799", "7b4c2c", "2e170a")
    edge = wash("Crest", "ffd699", "94613b", "371707")
    umber = wash("Orbit", "784b31", "472211", "220e09")
    deep = wash("Hollow", "340d0b", "1c0504", "100405")
    throat = wash("Throat", "571814", "330909", "240604")
    gum = wash("Gum", "943832", "762824", "3e0c09")
    black = bpy.data.materials.new("Obsidian")
    shader = black.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (0.005, 0.002, 0.001, 1)
    shader.inputs["Roughness"].default_value = 0.2
    skull()
    mouth()
    trunk()
    return root


def driver(obj, prop, axis, expression):
    f = obj.driver_add(prop, axis).driver
    bind(f, expression)


def bind(f, expression):
    # driver_add returns an existing curve on the next row.
    while f.variables:
        f.variables.remove(f.variables[0])
    var = f.variables.new()
    var.name = "a"
    var.targets[0].id = root.parent
    var.targets[0].data_path = "rotation_euler[2]"
    f.expression = expression


# Wing height, sweep, body rise, advance, pitch, jaw extension, ankle pitch.
FLIGHT = [
    (1, 0, 0.22, 0, 0, 1, -0.15),
    (4, -0.5, -0.2, 0, 1, 1.03, -0.18),
    (10, 0, -0.65, -0.24, -2, 0.96, -0.06),
    (0.3, 1, 0.53, 0, 1, 1, -0.1),
    (-5, 2.7, 1.3, 0.33, 3, 0.94, -0.25),
    (1.6, 0.38, 0.6, 0.08, 1, 1, -0.21),
]
BITE = [
    (3, 1, 1.47, -1, -7, 0.59, -0.35),
    (10, 0, 1.83, -0.8, -10, 1.07, -0.3),
    (2.2, -6, -0.15, 1.85, 20, 1.13, -0.46),
    (1.1, -5.3, -1.41, 3.5, 16, 0.47, -0.32),
    (1.6, 0, 0, 0.33, 3, 0.94, -0.12),
]


def pose(name, phase):
    perched = name == "perch"
    turn = 0
    blink = 1
    lean = 0
    if perched:
        i = round(phase * 8)
        breath = sin(phase * tau)
        lift, sweep, rise, advance, pitch, gape, ankle = (
            0.73 * breath,
            0,
            -0.23 + 0.59 * breath,
            0,
            0,
            [0.61, 0.7, 0.73, 0.66, 0.43, 0.49, 0.79, 0.68][i],
            0.38,
        )
        turn = radians([0, 7, 16, 19, 6, -9, -13, -6][i])
        blink = 0.075 if i == 4 else 1
        lean = 0.45 * sin(phase * tau + 0.4)
    elif name == "walk":
        lift, sweep, rise, advance, pitch, gape, ankle = FLIGHT[round(phase * 6)]
    elif name == "attack":
        lift, sweep, rise, advance, pitch, gape, ankle = BITE[round(phase * 5)]
    else:
        lift, sweep, rise, advance, pitch, gape, ankle = 0, 0, 0, 0, 0, 1, -0.15

    # Keep the hanging feet under the bite through the turn.
    pitch = radians(pitch)
    body.rotation_euler.y = pitch
    dive = sweep < -4
    if dive:
        height = "1-.065*sin(a)**2-.2*max(0,sin(a))**2-.17*sin(2*a)**2*(sin(a)>0)"
        altitude = "-3.25*sin(a)**2+2.3*max(0,sin(a))**2+6.65*sin(2*a)**2*(sin(a)>0)"
    else:
        height = "1-.12*sin(a)**2-.07*max(0,sin(a))**2"
        altitude = "-2*sin(a)**2+1.27*max(0,sin(a))**2"
        if lift < 6:
            altitude += "-1.5*sin(2*a)**2*(sin(a)>0)"
        else:
            altitude += "+.8*max(0,sin(a))**2"
            if pitch < -0.1:
                height += "+.085*sin(2*a)**2*(sin(a)>0)"
                altitude += "-3.6*sin(2*a)**2*(sin(a)>0)"
    driver(body, "scale", 2, height)
    yaw = f"{turn}-.09*cos(a)-.2*cos(a)*min(0,sin(a))**2"
    tuck = 1.19 if dive or lift > 6 else 0.53
    driver(head, "rotation_euler", 2, yaw + f"+{tuck}*cos(a)*max(0,sin(a))**2")
    driver(head, "scale", 0, ".86+.105*sin(a)**2")

    # Move the flight path across the cell in the diagonal views. Ease
    # the lateral travel through the front and rear to keep turns smooth.
    front = 3.6 if dive else 2.25
    rear = -1.95 if dive else 0.1 if pitch < -0.1 else 0.9
    offset = f"({front}*min(0,sin(a))+{rear}*max(0,sin(a))+3.05*sin(2*a)**2*sin(a))*sin(2*a)"
    x = f"{advance - 15 * sin(pitch) - 0.5}-{offset}*cos(a)"
    y = f"-(3.2-8.9*max(0,sin(a)))*sin(2*a)*sin(a)+.5*sin(a)**2+{offset}*sin(a)"
    z = f"{rise + 15 * (1 - cos(pitch))}{altitude}"
    if dive:
        z += "+.58*cos(a)**3"
        x += "-1.2*cos(a)**4"
    driver(body, "location", 0, "0" if perched else x)
    driver(body, "location", 1, str(lean) if perched else y)
    driver(body, "location", 2, str(rise) if perched else z)
    ankle_pitch = f"{ankle}+.52*max(0,sin(a))**2"
    if lift > 6 or dive:
        ankle_pitch += "+.38*sin(2*a)**2*(sin(a)>0)"
    for side, leg in zip((-1, 1), legs):
        leg.rotation_euler.x = side * (0.24 if gape > 1.09 else 0.02)
        leg.parent = root if perched else body
        driver(leg, "rotation_euler", 1, str(ankle) if perched else ankle_pitch)
        leg.location.z = 7.02 if perched else 6.6
        driver(leg, "scale", 2, "1+.56*min(0,sin(a))**4" if gape > 1.09 else "1")
    gape *= 1.13
    jaw.scale.z = gape
    chin.location.z = 16 - 8.92 * gape
    # Tilt the upper skull back at impact so the open bite clears the chin.
    head.rotation_euler.y = -0.12 - pitch * (0.22 if dive else 0.47)
    reach = 2.36 + pitch * (4.8 if dive else 9)
    driver(head, "location", 0, f"{reach}-{1.4 if dive or lift > 6 else 0}*sin(2*a)**2*(sin(a)>0)")
    head.location.z = 0.86 - pitch * 1.45
    for eye in eyes:
        eye.scale.z = blink

    for obj in wings:
        data = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.meshes.remove(data)
    wings.clear()
    make_wings(lift, sweep, perched)
