"""Grokus. Sculpt coordinates in native pixels."""
from math import sin, cos, pi, tau, radians
import bpy
from mathutils import Vector as V, Matrix
import paint


def link(name, parent, data=None):
    o = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(o)
    o.parent = parent
    return o


def mesh(name, parent, verts, faces, mat, smooth=True):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.materials.append(mat)
    if smooth:
        for p in data.polygons:
            p.use_smooth = True
    data.update()
    return link(name, parent, data)


def rings(name, parent, loops, mat, smooth=True):
    n = len(loops[0])
    faces = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j)
             for i in range(len(loops) - 1) for j in range(n)]
    faces.extend([tuple(reversed(range(n))), tuple(range(n * (len(loops) - 1), n * len(loops)))])
    return mesh(name, parent, sum(loops, []), faces, mat, smooth)


def ball(parent, pos, radii, mat, angle=0, slope=0, n=20):
    basis = Matrix.Rotation(angle, 3, 'Z') @ Matrix.Rotation(slope, 3, 'X')
    loops = []
    for i in range(1, n//2):
        a = pi * (i / n * 2 - .5)
        loops.append([V(pos) + basis @ V((radii[0] * cos(a) * cos(t * tau / n),
                                     radii[1] * cos(a) * sin(t * tau / n), radii[2] * sin(a))) for t in range(n)])
    return rings(mat.name, parent, loops, mat)


def rgb(h):
    return tuple((int(h[i:i + 2], 16) / 255)**2.2 for i in (0, 2, 4))


def skin(name, tones):
    mat = paint.skin(name, *(rgb(h) for h in tones.split()), mottling=.059)
    # Confine the light wash to ridges, leaving the broad planes in half-tone.
    for node in mat.node_tree.nodes:
        if node.type == 'MAP_RANGE' and abs(node.inputs['From Min'].default_value - .48) < .001:
            node.inputs['From Min'].default_value = .68
    return mat


def sample(knots, count=5):
    k = [V(p) for p in [knots[0], *knots, knots[-1]]]
    path = []
    for a, b, c, d in zip(k, k[1:], k[2:], k[3:]):
        for j in range(count):
            t = j / count
            path.append(b + .5 * t * ((c - a) + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))))
    return path + [k[-2]]


def tube(parent, knots, mat):
    path = sample(knots)
    loops = []
    axis = V((0, 1, 0))
    for i, v in enumerate(path):
        tangent = (path[min(i + 1, len(path) - 1)] - path[max(0, i - 1)]).xyz.normalized()
        axis = tangent.cross(axis).cross(tangent).normalized()
        other = tangent.cross(axis)
        loops.append([v.xyz + v.w * (axis * cos(t * tau / 16) + other * sin(t * tau / 16)) for t in range(16)])
    return rings(mat.name, parent, loops, mat)


def mirror(path, s):
    return [(x, s * y, z, r) for x, y, z, r in path]


def arm_paths(row):
    """Knots (x, y, height, radius) from the centre pair around to the rear."""
    hook = [(3.35, 4.5, 14.5, 2), (5.1, 6.35, 11.8, 2.25), (3.6, 7.91, 7.64, 2.33), (3.8, 8.95, 3.5, 2.32),
            (5.3, 10.5, 2.21, 2.24), (6.3, 11.8, 4.18, 2.09),
            (6.35, 12.1, 8.04, 1.82), (8.21, 14.12, 9.86, 1.57), (11.75, 17.6, 7.84, .1)]
    if row == 8:
        hook = [(3.35, 4.5, 14.5, 2), (4.9, 6, 11.6, 2.15), (5.7, 8.9, 8.1, 2.5), (8, 11, 7.6, 2.4),
                (9, 12.6, 10.9, 2.28), (7.55, 12.1, 15, 2.19), (7.37, 12.3, 17.8, 1.99), (9.9, 11.7, 20.12, 1.74), (14.2, 10.1, 18.4, .14)]
    if row in (9, 10):
        hook = [(3.35, 4.5, 14.5, 2), (4.9, 6, 11.6, 2.15), (5.15, 10, 8.6, 2.26), (6, 12, 4.8, 2.5),
                (9, 12, 2, 2.4), (12, 11, 2, 2.35), (15, 10, 3.9, 2.25), (17.8, 9, 4.21, 1.86), (21.7, 7.1, 1.35, .15)]
    return [
        [(5.2, 1.94, 16.4, 1.93), (7.13, 2.28, 13.8, 2.28), (7.96, 2.34, 10, 2.34), (6.4, 2.28, 6.1, 2.22),
         (7.9, 2.28, 2.6, 2.23), (10.6, 2, 2, 2), (13, 2.4, 2.7, 1.8), (14.8, 4.1, 3.7, 1.39), (16, 6.9, 1.4, .15)],
        hook,
        [(-2, 5, 13, 2.4), (-.81, 7.2, 9, 2.5), (-2.94, 8.25, 6.8, 2.46), (-4.68, 9.02, 3.4, 2.48),
         (-7.12, 10.55, 2.49, 2.41), (-9.55, 11.36, 4.42, 2.26), (-11.23, 11.6, 5.32, 2.14), (-13.25, 12.45, 3.35, 1.74), (-15.7, 11.55, 2, .14)],
        [(-6, 2.4, 13, 2.4), (-7.92, 2.65, 8.2, 2.63), (-9.42, 2.71, 5.85, 2.7), (-10.65, 4.05, 3.74, 2.6),
         (-12.6, 4.08, 2.63, 2.47), (-14.2, 3.27, 2.5, 2.25), (-15.58, 2.66, 2.21, 1.92), (-16.3, 5.02, 1.74, 1.54), (-14.9, 7.9, 1, .14)]
    ]


def glaze(name, color, strength=1):
    m = bpy.data.materials.new(name)
    bs = m.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value = (*rgb(color), 1)
    bs.inputs['Roughness'].default_value = .64
    bs.inputs['Specular IOR Level'].default_value = .12
    bs.inputs['Emission Color'].default_value = (*rgb(color), 1)
    bs.inputs['Emission Strength'].default_value = strength
    m.cycles.emission_sampling = "NONE"
    return m


def paint_parts():
    global scale, jade, membrane, plum, web, ridge, brow, cup, tooth, iris, pupil, ruby, belly
    jade = skin('Verdigris', 'b4dcd9 384d58 1b1326')
    belly = skin('Orchid', 'bf75a4 692055 2e0c26')
    scale = [skin('Mulberry', 'bf9bcc 5b305f 240f31'),
             skin('Hyacinth', 'b8add4 4e3964 251d3b'),
             skin('Slate', '96b7de 434264 241d3a')]
    membrane = skin('Feelers', 'daaade 974990 311540')
    plum = skin('Socket', '905d88 4f264d 1d0a26')
    web = skin('Opal', 'b6d8df 677db7 524170')
    ridge = skin('Spines', '92a8d4 454871 201633')
    brow = skin('Brow', 'c1dada 556987 22182f')
    cup = skin('Suckers', 'f69cc7 9f5883 410e34')
    tooth = skin('Ivory', 'fffaeb e7bbac 964a55')
    iris = glaze('Gold', 'ffb320', .79)
    pupil = skin('Slit', '3f2134 190920 0d0510')
    ruby = [glaze('Ruby', color, .34) for color in
            ('260612', '4a0816', '74091b', '9c0c1a', 'c9283a', 'ff9a94')]


def crown(x, y, z, r):
    # Broken facets on a leaning spear, dark at the foot.
    verts, faces, colors = [], [], []
    n = 7
    for j, (h, w) in enumerate([(0, .45), (.74, 1), (1.7, .84), (2.85, .015)]):
        for i in range(n):
            t = i * tau / n + .3 * j + .07 * y
            f = r * w * (1 + .09 * sin(i * 4 + j))
            verts.append((x - r * h * .43 + f * cos(t), y + f * sin(t), z + r * (h + .16 * sin(i * 3 + j) * w)))
            if j:
                a = n * (j - 1) + i
                b = n * (j - 1) + (i + 1) % n
                faces.extend([(a, b, b + n), (a, b + n, a + n)])
                colors.extend([(i * 2 + j) % 3 + j - 1, min(5, (i * 5 + j) % 4 + j - 1 + (i == 0 and j == 3))])
    o = mesh('Spear', head, verts, faces, ruby[0], False)
    for m in ruby[1:]:
        o.data.materials.append(m)
    for p, c in zip(o.data.polygons, colors):
        p.material_index = c
    bevel = o.modifiers.new('Cut', 'BEVEL')
    bevel.width = .025 * r
    bevel.segments = 2


def mantle():
    center = V((-2.1, 0, 17.15))
    size = V((8.74, 6.94, 8.65))
    ball(head, center, size, scale[1], n=40)
    for j in range(-5, 6):
        a = j * .201
        n = round(23 * cos(a))
        for i in range(n):
            t = (i + .5 * (j % 2)) * tau / n + pi
            if cos(t) > .56 and j < 5:
                continue
            normal = V((cos(t) * cos(a), sin(t) * cos(a), sin(a)))
            pos = center + normal * size
            width = 1.36 + .12 * cos(t * 4)
            o = ball(head, (0, 0, 0), (width, 1.25, .58), scale[0 if j < 0 else 1 if j < 2 else 2], n=14)
            o.location = pos
            o.rotation_euler = normal.to_track_quat('Z', 'Y').to_euler()
    crown(4, 0, 21, 3.61)
    for s in (-1, 1):
        crown(.2, 4.65 * s, 21.7, 2.01)
        crown(-5, 3 * s, 22.6, 1.94)


def fan(s):
    pivot = link('Gills', head)
    fins.append((s, pivot))
    pivot.location = (.6, s * 5.8, 17)
    rays = [V((-6, 4.25 * s, 6.8)), V((-7.9, 5.5 * s, .4)), V((-5.7, 3.8 * s, -6.4))]
    # A bowed, scalloped membrane under three tapered rays.
    for a, b in zip(rays, rays[1:]):
        verts, faces = [], []
        for i in range(13):
            u = i / 12
            for j in range(13):
                v = j / 12
                f = sin(pi * v)
                p = a.lerp(b, v) * (.07 + u * (.89 - .20 * f))
                p += V((.34, .57 * s, 0)) * sin(pi * u) * f
                verts.append(p)
                k = i * 13 + j
                if i * j:
                    faces.append((k - 14, k - 1, k, k - 13))
        o = mesh('Sail', pivot, verts, faces, web)
        o.modifiers.new('Web', 'SOLIDIFY').thickness = .21
        o.modifiers.new('Fold', 'SUBSURF').levels = 2
    for ray in rays:
        tube(pivot, [(-.2, 0, 0, 1.16), (*(.37 * ray + V((.25, .35 * s, .1))), .71),
                    (*(.77 * ray), .41), (*ray, .045)], ridge)
    # Flared siphon with a recessed throat.
    pos = V((1.7, 6.06 * s, 16.05))
    d = V((.46, .87 * s, -.23)).normalized()
    u = d.cross(V((0, 0, 1))).normalized()
    v = d.cross(u)
    loops = [[pos + d * h + r * (cos(i * tau / 24) * u + sin(i * tau / 24) * v) for i in range(24)]
           for h, r in [(-1.1, 1.56), (.65, 1.23), (1.5, 1.48), (1.8, 1.24), (1.7, .95), (1.02, .65)]]
    o = rings('Siphon', head, loops, brow)
    o.data.materials.append(pupil)
    for p in list(o.data.polygons)[96:]:
        p.material_index = 1


def face(s):
    pivot = link('Glare', head)
    pivot.location = (4.79, s * 3.73, 18.86)
    pivot.rotation_euler = (s * .44, -.18, s * .72)
    ball(pivot, (0, 0, 0), (1.57, 3.13, 1.9), plum)
    lid = link('Lids', pivot)
    eyes.append(lid)
    ball(lid, (.85, 0, 0), (1.12, 2.54, 1.19), iris, n=32)
    ball(lid, (1.9, -.31 * s, 0), (.19, .28, .75), pupil)
    ball(lid, (2.02, -.47 * s, .35), (.16, .21, .21), tooth, n=14)
    tube(pivot, mirror([(1.1, -2.3, .02, .14), (1.13, -1, -1.05, .28), (1.11, 1, -1.16, .28),
                       (.86, 2.3, -.52, .4), (.12, 2.9, .45, .13)], s), scale[1])
    arch = mirror([(6.76, 0, 19.85, 1.05), (6.24, 2.6, 20.42, 1.14), (4.1, 5, 21.8, 1.19),
                 (2.1, 5.7, 22.7, .83), (.4, 6.2, 24, .08)], s)
    tube(head, arch, ridge)
    for v in sample(arch, 2)[:7]:
        if not v.y and s < 0:
            continue
        ball(head, v.xyz, (v.w * 1.29, v.w * 1.04, v.w * 1.22), brow, .13 * v.y, s * .28, n=16)
    tube(head, mirror([(6.55, 0, 20.4, .4), (5.64, 2, 21.96, .46), (3.16, 3.6, 24, .48),
                      (-.4, 3.3, 25.5, .07)], s), scale[2])
    tube(head, mirror([(6.6, 0, 16.9, .65), (6.2, 2, 17, .64), (4.3, 4, 16.3, .64),
                      (3.3, 5.3, 15, .28)], s), scale[1])


def build():
    global root, head, arms, eyes, fins, trunk
    arms, eyes, fins = [], [], []
    root = link('Grokus', None)
    root.scale = (.1,) * 3
    head = link('Mantle', root)
    paint_parts()
    mantle()
    for s in (-1, 1):
        fan(s)
        face(s)
    trunk = ball(root, (-1, 0, 8), (6, 6, 6.7), plum)
    return root


def section_frames(path, normal):
    # Parallel transport the underside from the arch, even round a curled tip.
    mid = len(path) * 3//4
    tangent = [(path[min(i + 1, len(path) - 1)] - path[max(0, i - 1)]).xyz.normalized()
               for i in range(len(path))]
    frames = [None] * len(path)
    for span in (range(mid, -1, -1), range(mid, len(path))):
        side = V(normal)
        for i in span:
            d = tangent[i]
            inner = side.cross(d).normalized()
            side = d.cross(inner)
            frames[i] = (inner, side, d)
    return frames


def sucker(v, outward, d, fang):
    # Cupped collar with either a hollow centre or inset ivory barb.
    base = v.xyz + outward * (v.w * .92)
    u = d.cross(outward)
    r = v.w * .32
    profile = [(-.45, .83), (.49, 1), (.75, .74), (.63, .47), (.09, .32)]
    if fang:
        profile = [(-.4, .97), (.3, 1), (.55, .8), (.48, .63), (1.27, .47), (2.18, .02)]
    loops = [[base + r * (outward * h - d * .17 * h * h + f * (u * cos(i * tau / 10) + d * sin(i * tau / 10)))
              for i in range(10)] for h, f in profile]
    for loop in loops:
        for point in loop:
            point.z = max(.015, point.z)
    o = rings('Barb' if fang else 'Cup', root, loops, cup)
    o.data.materials.append(tooth if fang else plum)
    for p in list(o.data.polygons)[30:]:
        p.material_index = 1
    arms.append(o)


def limb(knots, k, s, row):
    path = sample(knots, 7)
    forward = [(1, .46 * s), (.63, .81 * s), (-.55, .8 * s), (-1, 0)][k]
    if k == 1 and row in (9, 10):
        # The striking pair straightens and rolls its pads down on impact.
        forward = (1, -.14 * s)
    frames = section_frames(path, (-forward[1], forward[0], 0))
    loops, folds = [], []
    for i, (v, (inner, side, d)) in enumerate(zip(path, frames)):
        t = i / (len(path) - 1)
        loop = []
        for j in range(24):
            a = tau * j / 24
            u = cos(a)
            raised = max(0, -u)
            # Chevron plates emerge along the backs of the tips.
            furrow = (.5 + .5 * cos(t * tau * 13 + 1.6 * u))**3 * raised * min(1, .14 + t**4 * 4)
            seam = max(0, 1 - abs(u - .5) * 6)
            radius = v.w * (1 - .135 * furrow - .04 * seam)
            p = v.xyz + radius * (inner * u + side * sin(a))
            p.z = max(.04, p.z)
            loop.append(p)
            folds.append(.70 * furrow + .41 * seam + .13 * (1 - t))
        loops.append(loop)
        if i in range(22, 54, 4):
            for sign in (-1, 1):
                sucker(v, inner * .8 + side * (sign * .6), d, i >= 35)
    o = rings('Arm', root, loops, jade)
    field = o.data.attributes.new('crease', 'FLOAT', 'POINT')
    field.data.foreach_set('value', folds)
    o.data.materials.append(belly)
    for p in o.data.polygons:
        if (p.index + 4) % 24 < 8:
            p.material_index = 1
    arms.append(o)


def pose(name, phase):
    for o in arms:
        data = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.meshes.remove(data)
    arms.clear()
    row = 7 + round(phase * 5) if name == 'attack' else 0
    t = tau * phase
    walk = name == 'walk'
    idle = name == 'idle'
    sway = sin(t)
    gesture = (.5 - .5 * cos(t))**3 if idle else 0
    dx, dy, dz, pitch, yaw, fan_angle = 0, 0, 0, 0, 0, 0
    if walk:
        dx = .54 * cos(t)
        dy = .77 * sway
        dz = .42 * cos(2 * t)
        pitch = -3.4 * cos(t)
        yaw = 4.5 * sway
        fan_angle = 8 * sin(t + .6)
    elif idle:
        dx = .51 * sway
        dy = .62 * (1 - cos(t))
        dz = .86 * sway
        pitch = -3 * sway + 5 * gesture
        yaw = 9 * gesture
        fan_angle = 7 * sway - 5 * gesture
    else:
        # Draw in, rear, drive forward, flatten and recover.
        dx, dz, pitch, fan_angle = {
            7: (-.89, .35, -5, 6),
            8: (-.3, 1.24, -10, -6),
            9: (.25, .15, 10, -10),
            10: (1.1, -1.18, 5, 8),
            11: (.18, -.39, -2, 4)
        }[row]
    dz -= .45
    center = V((-1, 0, 17))
    rot = Matrix.Rotation(radians(yaw), 3, 'Z') @ Matrix.Rotation(radians(pitch), 3, 'Y')
    offset = V((dx, dy, dz)) + center - rot @ center
    head.rotation_euler = rot.to_euler()
    head.location = offset
    trunk.location = (dx * .52, dy * .5, dz * .21)
    trunk.scale = (1 - .02 * dz, 1 - .035 * dz, 1 + .036 * dz)
    trunk.rotation_euler.y = radians(.3 * pitch)
    for s, o in fins:
        o.rotation_euler.z = -s * radians(fan_angle)
    for eye in eyes:
        eye.scale.z = .05 if idle and phase == .625 else 1 - .25 * gesture
    for m in ruby:
        glow = m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength']
        glow.default_value = {8: .67, 9: 2.6, 10: .8}.get(row, .3)

    def carry(p, weight):
        v = V(p[:3])
        return v.lerp(rot @ v + offset, weight)

    for k, path in enumerate(arm_paths(row)):
        for s in (-1, 1):
            knots = []
            for j, p in enumerate(mirror(path, s)):
                f = j / 8
                v = carry(p, max(0, 1 - j / 4))
                if walk:
                    wave = t - k * 1.28 + .48 * s - 3.2 * f
                    reach = cos(wave)
                    v.x += f * (2.36 * reach + 1.07 * sin(t - s * .4))
                    v.y += s * f * .91 * sin(wave)
                    v.z += f * f * (1.78 * sin(wave) + .4)
                    # Reach ahead on the first beat and trail on the fourth.
                    # Only the lifted ends uncoil. Keep the supporting pads planted.
                    lead = max(0, cos(t))**2
                    trail = max(0, -cos(t))**2
                    end = max(0, (f - .42) / .58)
                    if k == 0:
                        v.x += f * f * 1.85 * cos(t) + 5.3 * end * lead
                        v.z += f * f * 1.6 * cos(t) + (3.6 - 2.7 * end + .5 * s) * end * lead
                        v.y -= s * 2 * end * lead
                    elif k == 1:
                        v.z -= 4.3 * f * f * max(0, cos(t - .5 * s))
                        v.x += f * f * 2.3 * cos(t - .5 * s) + 3.3 * lead * end
                        v.y -= s * 4.2 * lead * end
                    elif k == 2:
                        v.y += s * f * 1.68 * cos(t)
                        v.x -= 4.8 * trail * end
                        v.z += 3.3 * trail * end
                    else:
                        v.y += .7 * sin(t - 2 * f) - s * 3.1 * trail * end
                        v.x -= 4.6 * trail * end
                        v.z += 1.55 * trail * end
                elif idle:
                    wave = t - .61 * k + s
                    v.x += f * .89 * (sin(wave) - sin(wave - t))
                    v.y += f * .55 * sway
                    v.z += f * f * (.79 * sway + gesture * (2.45 if k == 1 and s == 1 else -.43))
                elif row == 7:
                    v.x -= f * 1.8
                    v.y -= s * f * .9
                    v.z += f * f * (1.8 if k == 1 else .45)
                elif row == 8 and k != 1:
                    v.x += 1.25 * f
                    v.y += s * f * (.8 if k == 0 else -.95)
                    v.z += f * f * 1.45
                elif row in (9, 10):
                    v.x += f * (1.5 if row == 10 else .62)
                    if k == 0:
                        v.y -= s * 2.9 * f**3
                    v.z -= f * f * (2.42 if row == 10 else .53)
                elif row == 11:
                    v.x += f * 1.1
                    v.z -= f * f * (2.7 if k == 1 else .24)
                # Paired locks wind together; carry the bend down to the toe.
                if k in (0, 3):
                    sign = 1 if k == 0 else -1
                    wave = sin(f * tau * 1.52 + (t if walk else .4 * sway))
                    v.y += sign * wave * min(1, j * .75) * (1.27 if k == 0 else 1.26)
                    if row == 8:
                        v.y += .85 * sin(10 * f)
                # Keep the curled feet inside a circular footprint on diagonals.
                if j >= 4 and k != 3:
                    radius = v.xy.length
                    limit = 16 if k == 1 else 14
                    if radius > limit:
                        v.xy *= 1 - .43 * (radius - limit) / radius
                knots.append((*v.xy, max(p[3] * .9 + .17, v.z), p[3]))
            limb(knots, k, s, row)
    for s in (-1, 1):
        for i, path in enumerate([
            [(5, 4, 14.4, .8), (8.37, 5.57, 12, .87), (9.35, 5.66, 10, .83), (7.92, 5.58, 7.6, .69),
             (7.28, 5.8, 5.9, .51), (8.7, 6.15, 4.71, .34), (9.35, 6.2, 3.46, .025)],
            [(1, 6, 13, .78), (2.6, 7.4, 11, .77), (2.1, 8.2, 9, .72), (1.4, 8.9, 7, .5),
             (2.3, 9.5, 5.7, .33), (2.9, 10, 4, .03)]]):
            knots = []
            for j, p in enumerate(mirror(path, s)):
                f = j / (len(path) - 1)
                v = carry(p, 1 - .72 * f)
                v.y += s * .66 * f * (sin(t - 4 * f) - sin(-4 * f))
                v.x += f * (.86 * sway + gesture * 1.4 + dx * .6)
                if i == 0:
                    v.y += sin(6 * f + (t if walk else .4 * sway)) * min(1, j) * 1.26
                v.z += f * (2 if row == 8 else .7 * sway)
                knots.append((*v, p[3]))
            arms.append(tube(root, knots, membrane))
