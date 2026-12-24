"""Octo-ooze. Local dimensions are in native sprite pixels."""
from math import cos, sin, pi, tau, sqrt, exp
import bpy
import numpy as np
from mathutils import Vector as V
from paint import skin, _brushes


def mount(name, rings, mat, sub=1, bands=None, closed=False):
    """Join successive cross sections and optionally paint selected quads."""
    n = len(rings[0])
    verts = [motion.deform(V(p), name, j)*.1 for j, ring in enumerate(rings) for p in ring]
    mesh = bpy.data.meshes.new(name)
    faces = [(j*n+i, j*n+(i+1)%n, (j+1)*n+(i+1)%n, (j+1)*n+i)
             for j in range(len(rings)-1) for i in range(n)]
    if closed:
        end = len(verts)-n
        faces.extend((end+i, end+(i+1)%n, (i+1)%n, i) for i in range(n))
    else:
        faces.extend([tuple(reversed(range(n))), tuple(range(len(verts)-n, len(verts)))])
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(mat)
    if bands:
        slots = {mat: 0}
        indices = [0]*len(faces)
        for j, i, other in bands:
            if other not in slots:
                slots[other] = len(slots)
                mesh.materials.append(other)
            indices[j*n+i] = slots[other]
        mesh.polygons.foreach_set("material_index", indices)
    if name in ("Pleat", "Mantle", "Arm", "Brow", "Stalk", "Socket", "Pout", "Bead"):
        # Darken the recess under the lip, the pools between the folds,
        # and the point where each arm emerges from its socket.
        wash = {"Mantle": [0, .29, .4, .16, 0, .87, .43, 0, 0, .32, .41, .29, .1],
                "Arm": [.81, .62, .27, .08, 0, 0, 0, 0, 0, 0, 0],
                "Pout": [.22]*len(rings),
                "Bead": [.56*unit(1-j/8) for j in range(len(rings))],
                "Socket": [.36]*len(rings),
                "Stalk": [.28, .29, .16, .09, .11, .39, .38, .08, .24, .42],
                "Brow": [.3, .15, .1, .12, .26],
                "Pleat": [0, .67, .22, .025, .1, .32, 0]}[name]
        crease = mesh.attributes.new("crease", "FLOAT", "POINT")
        crease.data.foreach_set("value", [value for value in wash for _ in range(n)])
    mesh.shade_smooth()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = root
    if sub:
        obj.modifiers.new("Smooth", "SUBSURF").render_levels = sub
    obj.hide_render = name == "Nodule"
    motion.parts.append((obj, name, np.array(verts), np.array(rings).reshape((-1, 3)), n))
    return obj


def angles(n):
    return [tau*i/n for i in range(n)]


def oval(name, p, size, mat, n=24):
    x, y, z = size
    return mount(name, [[V(p)+V((x*cos(a)*cos(b), y*sin(a)*cos(b), z*sin(b)))
                         for a in angles(n)] for b in [(i/12-.5)*3.1 for i in range(13)]], mat)


def tube(name, path, mat, n=16, axis=(0, 0, 1)):
    # Transport a local frame along the curve to avoid flips at a bend.
    rings = []
    v = V(axis)
    for j, (p, r) in enumerate(path):
        t = (V(path[min(j+1, len(path)-1)][0])-V(path[max(j-1, 0)][0])).normalized()
        u = v.cross(t).normalized()
        v = t.cross(u)
        rings.append([V(p)+r*(u*cos(a)+v*sin(a)) for a in angles(n)])
    return mount(name, rings, mat)


def build():
    global root, blue, pink, white, red, black, enamel, tongue
    root = bpy.data.objects.new('Ooze', None)
    bpy.context.collection.objects.link(root)
    blue = skin("Lagoon", (.042, .831, .935), (.009, .098, .151), (.001, .014, .01), mottling=.09)
    pink = skin("Pearl", (.895, .669, .606), (.235, .131, .149), (.048, .02, .037), mottling=.09)
    white = skin("Sclera", (1.17, .965, .78), (.9, .52, .37), (.31, .124, .088), crease=.55)
    enamel = skin("Enamel", (1.5, 1.4, 1.25), (1, .94, .84), (.55, .31, .21))
    tongue = skin("Tongue", (.012, .252, .205), (.004, .092, .084), (.001, .004, .011))
    red = skin("Vermilion", (1, .07, .016), (.75, .019, .008), (.14, .002, .007))
    black = skin("Throat", (.005, .027, .028), (.001, .008, .009), (.001, .002, .002))
    for mat, gloss, spec in [(blue, .33, .29), (white, .22, .43), (red, .25, .32), (pink, .61, .42)]:
        tree = mat.node_tree
        shader = tree.nodes["Principled BSDF"]
        shader.inputs["Roughness"].default_value = gloss
        shader.inputs["Specular IOR Level"].default_value = spec
        node, mix = _brushes(tree)
        xyz = node("TexCoord", {}, "Generated")
        color = shader.inputs["Emission Color"].links[0].from_socket
        if mat == blue:
            shader.inputs["Specular Tint"].default_value = (.26, 1., 1., 1.)
            water = node("TexNoise", {"Vector": xyz, "Scale": 17, "Detail": 2})
            bump = node("Bump", {"Height": water, "Strength": .26, "Distance": .027})
            tree.links.new(bump, shader.inputs["Normal"])
            for scale in (5, 13):
                dots = node("TexVoronoi", {"Vector": xyz, "Scale": scale})
                mask = node("MapRange", {"Value": dots, "From Min": .06, "From Max": .185,
                                         "To Min": .68, "To Max": 0})
                color = mix(color, (.32, 1., 1., 1), mask)
        if mat == pink:
            # Fine folds and the nacre sheen on the thicker part.
            flex = node("TexNoise", {"Vector": xyz, "Scale": 12, "Detail": 2, "Distortion": .65})
            swell = node("MapRange", {"Value": flex, "From Min": .38, "From Max": .62,
                                      "To Min": .74, "To Max": 1.09})
            color = mix(color, swell, 1, "MULTIPLY")
            bump = node("Bump", {"Height": flex, "Strength": .21, "Distance": .024})
            tree.links.new(bump, shader.inputs["Normal"])
        if mat == white:
            fine = node("TexNoise", {"Vector": xyz, "Scale": 4, "Distortion": .36, "Detail": 3})
            vein = node("Math", {0: fine, 1: .43}, operation="SUBTRACT")
            vein = node("Math", {0: vein}, operation="ABSOLUTE")
            mask = node("MapRange", {"Value": vein, "From Max": .019, "To Min": .65, "To Max": 0})
            color = mix(color, (.83, .137, .116, 1), mask)
        tree.links.new(color, shader.inputs["Emission Color"])
    bpy.app.handlers.render_pre.append(turn_pose)
    return root


def unit(t):
    return min(1, max(0, t))


class Motion:
    """Stretch above the planted skirt. Let the eyes lag behind the shoulders."""
    def __init__(self, action, phase):
        self.parts = []
        self.t = t = phase*tau
        self.walk = action == "walk"
        self.strike = round(phase*5) if action == "attack" else -1
        self.blink = self.glance = self.gape = self.pitch = 0
        if self.strike >= 0:
            # Squeeze, open, throw the mass forward, collapse, recover.
            self.rise, self.lean, self.reach, self.gape, self.pitch = [
                (-6.4, -10, .3, 0, .045), (4.28, -11.6, -2.3, 1.15, .13), (-1.04, 11.25, 7.64, 1.22, -.064),
                (-7.7, 10.3, 6.73, 0, -.028), (.48, .68, .4, 0, .025)][self.strike]
            self.sway = 0
        elif self.walk:
            self.rise = .95*sin(2*t-.3)
            self.sway = 1.38*sin(t-.7)
            self.reach = .76*sin(t+.7)
            self.lean = 1.15*sin(t-.6)
            self.pitch = .059*cos(2*t)
        else:
            self.rise = .9*sin(t)
            self.lean = -.69*sin(t)+.46*sin(2*t)
            self.reach = .29*sin(t)
            self.sway = .98*sin(t)
            self.glance = .37*sin(t)*max(0, sin(t))
            self.blink = round(phase*8) == 5

    @property
    def head_advance(self):
        return 4.55+self.lean

    def deform(self, p, name, j):
        x, y, z = p
        neck = name.startswith(("Stalk", "Eye"))
        eye = name.startswith("Eye")
        arm = name in ("Arm", "Socket")
        w = 1 if eye else unit((z-3)/15.5)
        # Keep the roots embedded while letting tips bend independently.
        base = unit((14.8-sqrt(x*x+y*y))/4.2) if arm else 1
        if name == "Arm":
            base = 1-unit((j-2)/5)
        if arm:
            w = min(.13, w)*base
        stretch = unit((z-1)/7)*base
        if neck:
            x += self.head_advance*w**1.32
            z += (self.rise+1.76)*w
        else:
            # Lengthen the skirt towards the tail and draw the nape up and
            # forward. The upper jaw and chin project past the planted feet.
            tail = unit(-x/10)*base
            z *= 1-.37*tail
            y *= 1-.14*tail
            x -= 3.22*tail
            pitch = self.pitch*x*stretch
            x += stretch*(2.32*unit(x/5)+1.54*w)
            if self.strike in (2, 3):
                # Forward shear increases from the trailing skirt to the bite.
                weight = unit((z+2)/9) if not arm else .68
                x += self.reach*base*(.26+.74*unit((x+9)/16))*weight
            else:
                x += self.reach*stretch*(.68+.34*unit(x/7))
            if self.strike in (0, 3):
                w *= .68
            z += (self.rise+1.25)*w + pitch
        y *= 1-.022*self.rise*min(1, w*2)*(1-w)
        if self.strike == 2:
            z += .45
        return V((x, y+self.sway*w, z))


def pose(row_name, phase):
    global motion
    motion = Motion(row_name, phase)
    old = list(root.children_recursive)
    if old:
        bpy.data.batch_remove(old+[obj.data for obj in old if obj.data])
    root.location.x = .082+{2: .097, 3: .085}.get(motion.strike, 0)
    body()
    yaw = bpy.data.objects.new("Look", None)
    bpy.context.collection.objects.link(yaw)
    yaw.parent = root
    yaw.location.x = .094*motion.head_advance
    motion.yaw = yaw
    # Keep both pupils legible in profile. Cosine is continuous at the turn seam.
    driver = yaw.driver_add("rotation_euler", 2).driver
    var = driver.variables.new()
    var.name = "turn"
    var.type = 'TRANSFORMS'
    var.targets[0].id = root
    var.targets[0].transform_type = 'ROT_Z'
    driver.expression = "-.59*cos(turn)"
    for s in [-1, 1]:
        stalk(s)
    for obj in root.children:
        if obj.name.startswith(("Stalk", "Eye")):
            obj.parent = yaw
            obj.location.x = -yaw.location.x
    for i in range(8):
        arm(i)
    motion.base_light = pink.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"]
    motion.base_light.default_value = .74


def lip(a, upper=False):
    c = cos(a)
    h = max(0, (c-.32)/.68)
    z = 8.2+3.63*h + .32*cos(10*a)*h
    g = motion.gape
    z += g*(1.5-4.91*h)
    z += upper*(.06+1.47*sqrt(h)+g*7.13*sqrt(h))
    return V(((8.05+1.8*h)*c-g*h*(.73 if upper else 0), 7.25*sin(a), z))


def body():
    # Rings 6 to 9 fold inside the face to form the throat. On the back
    # the same rings fan out into the uninterrupted slope of the mantle.
    rings = [[] for _ in range(13)]
    bands = []
    for i, a in enumerate(angles(80)):
        u = V((cos(a), sin(a), 0))
        lo, hi = lip(a), lip(a, True)
        front = max(0, (cos(a)-.32)/.68)**.5
        line = [(4, 1), (7.9, 1.4), (9.1, 3.5), (9.15, 5.6), (8.8, 6.6)]
        pts = [V(((r+.6)*cos(a)-.42, .89*r*sin(a), z)) for r, z in line]
        pts += [lo-.75*u-V((0, 0, .9)), lo, lo-(.65+4*motion.gape)*front*u, hi-(.65+4*motion.gape)*front*u, hi,
                V((6.5*cos(a)-.15, 5.9*sin(a), 10.7+(2.4+4.5*motion.gape)*front)),
                V((4.4*cos(a)-.3, 4.3*sin(a), 13.5+motion.gape*2.88*front)), V((1.5*cos(a), 1.7*sin(a), 14.8))]
        blend = min(1, max(0, (cos(a)-.08)/.31))
        for j in range(5, 11):
            r = [8.25, 7.95, 7.65, 7.3, 6.9, 6.2][j-5]
            back = V((r*cos(a)-.64, .91*r*sin(a), 7.4+.85*(j-5)))
            pts[j] = back.lerp(pts[j], blend)
        for j, (ring, p) in enumerate(zip(rings, pts)):
            # Rounded rolls on the mantle, separated by narrow runnels.
            b = a+.12*sin(1.3*p.z+a)
            roll = (.5+.5*cos(7*b))**.35
            depth = (.85+.26*cos(3*b))*(roll-.3)+.16*cos(15*b+p.z)
            p += u * depth * (1-.85*blend)*min(1, j/3)
            ring.append(p)
        if cos(a+pi/80) > .38:
            for j in [6, 7, 8]:
                bands.append((j, i, black))
    mount("Mantle", rings, blue, 2, bands)
    # Extra round bulges nest inside the flank until the back turns into view.
    for x, y, z, radius in [(-5, -2, 10.8, 3.5), (-4.4, 3.2, 10.3, 3.12),
                             (-7.7, 1.4, 7.4, 2.35), (-6.1, -4.7, 7.6, 2.12),
                             (-1.8, -5.6, 9.4, 1.9), (-1.3, 5.9, 8.9, 2.15),
                             (-4.1, 1.1, 13.2, 1.55), (-6.7, -3.8, 9.7, 1.23)]:
        oval("Nodule", (x, y, z), (radius, radius, radius), blue, 18)
    for k in range(7):
        a = pi+(k-3)*.574
        path = []
        for d, z, w in [(4, 9, .48), (8.47, 6.4, 1.46), (7.42, 8.4, 1.78), (6.14, 10.8, 2.18),
                            (4.8, 12.6, 1.5), (3.2, 13.5, 1.13), (1, 13, .45)]:
            b = a+.13*sin(.93*z+k)
            path.append(((d*cos(b)-.55, .89*d*sin(b), z-.6*cos(k*4)), w*(1+.21*cos(k*4))))
        tube("Pleat", path, blue, 16, (0, 1, 0))
    # Clusters of unequal blisters on the mantle and tail.
    for a, z, d, r in [(3.55, 10.8, 7.24, 2.19), (2.74, 9.5, 7.88, 1.82),
                       (3.21, 7.1, 9.22, 1.48), (1.96, 10.9, 6.92, 1.48),
                       (4.42, 9.8, 7.31, 1.68), (3.83, 7.2, 8.6, 1.31)]:
        for offset, dz, dr, size in [(0, 0, 0, 1), (.18, -.51, .81, .47), (-.14, .69, .74, .3)]:
            b = a+offset
            p = ((d+dr)*cos(b)-.6, .9*(d+dr)*sin(b), z+dz)
            oval("Bead", p, (size*r, size*r, size*r), blue, 16)
    for k in range(6):
        a = pi+(k-2.5)*.574
        for offset, z, r, d in [(0, 7.2, 1.06, 8.55), (.13, 8.35, .65, 7.89), (-.1, 6.45, .51, 8.73)]:
            oval("Bead", (d*cos(a+offset)-.6, .9*d*sin(a+offset), z),
                 (r, r, r*1.11), blue, 12)
    for side in (-1, 1):
        for i in range(3):
            a = side*(.25+.34*i)
            p = lip(a, True)
            tube("Brow", [((.5, side*1.64, 13), 1.2), ((2.4, side*(1.2+1.45*i), 14.3-i*.9+motion.gape*2.8), .91),
                          ((5*cos(a), 5.47*sin(a), 13.86-.92*i+motion.gape*3.66), 1.02),
                          (p-V((2.4*cos(a), sin(a), -.4)), .69), (p-V((.4, 0, 0)), .29)], blue)
    aa = [-1.22+i*.061 for i in range(41)]
    tube("Pout", [(lip(a), .71+.14*cos(16*a)) for a in aa], blue)
    for sign in (-1, 1):
        corner = lip(sign*1.19)
        edge = lip(sign*1.155, True)
        tube("Pout", [(corner-V((.46, .76*sign, .5)), .64), (corner, .77),
                      (edge, .58), (edge+V((.39, -.58*sign, .5)), .32)], blue, 12, (0, 1, 0))
    if motion.gape:
        oval("Tongue", (6.77, 0, 9.54), (2.48, 3.54, 1.48), tongue)
        tube("Snarl", [(lip(a, True), .53+.08*cos(13*a)) for a in aa], blue)
        for i, a in enumerate([-.92, -.5, -.14, .22, .61, .98]):
            p = lip(a, True)
            h = 1.68+.45*cos(3*i)
            mount("Canine", [[p+V((.7*f*cos(t)+.28*b, .7*f*sin(t), -b*h))
                             for t in angles(12)] for b, f in [(1, .04), (.8, .36), (.4, .9), (0, 1)]], enamel)
    fangs = [(-.99, 2.51, .76), (-.68, 1.79, .57), (-.32, 2.64, .79), (.03, 1.81, .51),
             (.44, 2.39, .75), (.81, 1.87, .61), (1.04, 2.35, .63)]
    for a, h, r in fangs:
        p = lip(a)
        mount("Fang", [[p+V((r*f*cos(t)+.65*b, r*f*sin(t)+.36*b*sin(a), b*h+.27))
                       for t in angles(12)] for b, f in [(0, 1), (.4, .91), (.8, .4), (1, .04)]], enamel)


def stalk(s):
    y = 2.71*s
    path = [(-1, 9, 3.7), (-.72, 12.4, 3.3), (-.55, 13.8, 2.87), (-.48, 15.2, 2.29),
            (.22, 16.8, 1.86), (.94, 18.05, 1.88), (1.64, 18.66, 2.38),
            (2.14, 19.35, 2.58), (2.32, 19.73, 2.4), (2.32, 19.75, 1.91)]
    rings = []
    for j, (x, z, r) in enumerate(path):
        ring = []
        for a in angles(56):
            flutes = .36*sin(7*a+.98*sin(z)+s)+.12*cos(12*a+.7*z)
            d = r+flutes*(1 if j < 7 else .27)
            ring.append((x+d*cos(a), y*min(1, .77+.055*(z-14))+d*sin(a),
                         z-.51*cos(a)-.12*sin(4*a)))
        rings.append(ring)
    mount("Stalk", rings, blue)
    for i in range(3):
        a = s*(1.72+.61*i)
        ridge = []
        for j in range(1, 7):
            x, z, d = path[j]
            b = a+.23*sin(z*1.44+i)
            ridge.append(((x+(d-.25)*cos(b), y*min(1, .77+.055*(z-14))+(d-.25)*sin(b),
                           z-.49*cos(b)), [0, .65, .79, .52, .48, .31, .22][j]))
        tube("Stalk fold", ridge, blue, 12, (1, 0, 0))
    eye(V((2.5, y, 20.48)), s)


def eye(p, s):
    # Elliptical meridians carry the red margin and the narrow dark pupil.
    if motion.blink:
        oval("Eye lid", p-V((0, 0, .82)), (2.44, 2.44, 1.31), blue)
        tube("Eye crease", [(p+V((2.38*cos(a), 2.38*sin(a), -.86-.34*cos(a))), .205)
                           for a in [j*.16 for j in range(-10, 11)]], blue)
        return
    f = V((1, .036*s+motion.glance, .26)).normalized()
    u = V((-f.y, f.x, 0)).normalized()
    v = f.cross(u)
    rings, bands = [], []
    steps = [.01, .27, .55, .87, 1.13, 1.37, pi/2, 1.8,
             2., 2.19, 2.35, 2.46, 2.56, 2.68, 2.89, 3.13]
    for j, t in enumerate(steps):
        ring = []
        for i, a in enumerate(angles(40)):
            b = max(0, min(1, (t-1.95)/.48))
            x = sin(t)*cos(a)*(1-.47*b)
            y = sin(t)*sin(a)*(1+.11*b)
            if j >= 12:
                x *= .62
            z = sqrt(max(0, 1-x*x-y*y))*(1 if t>pi/2 else -1)
            ring.append(p+2.51*(x*u+y*v+z*f))
            if 10 <= j<15:
                bands.append((j, i, red if j<12 else black))
        rings.append(ring)
    # Fleshy cup covering the back two thirds with a rolled wet rim.
    lid = []
    for angle, radius in [(.04, 2.46), (.47, 2.51), (.97, 2.55), (1.42, 2.55),
                          (1.77, 2.49), (1.9, 2.63), (2.0, 2.58), (2.05, 2.29)]:
        ring = []
        for a in angles(40):
            theta = angle-(.135+.39*sin(a))*unit(angle-.8)+.047*sin(5*a)
            normal = (cos(a)*u+sin(a)*v)*sin(theta)-f*cos(theta)
            ring.append(p+1.035*radius*normal)
        lid.append(ring)
    mount("Eye hood", lid, blue)
    globe = mount("Eye", rings, white, 1, bands)
    globe.data.polygons[-1].material_index = globe.data.materials.find(black.name)
    oval("Eye spark", p+f*2.4+v*.67-u*.28, (.21, .23, .22), enamel, 12)


def arm(i):
    a = (i+.5)*pi/4
    u, v = V((cos(a), sin(a), 0)), V((-sin(a), cos(a), 0))
    # Long and short curls alternate around the foot. Distances are
    # measured along the radial axis, then offset across the arm.
    path = [(6.1, 0, 4.36, 2.4), (9.1, 0, 4, 2.52), (10.8, -.3, 3.32, 2.27),
            (12.13, -1.58, 2.2, 1.96), (13.64, -1.59, 1.8, 1.72),
            (14.66, .98, 1.55, 1.49), (15.7, 2.63, 1.31, 1.18),
            (17.04, 2.32, 1.12, .95), (18.1, -.38, 1.06, .75),
            (19.5, -1.66, .94, .47), (20.88, -.59, .56, .055)]
    # Rolled socket around the base of each arm.
    path_rim = []
    d = 8.48+1.08*abs(cos(a))-.39*cos(a)
    for t in angles(32):
        out = v*cos(t)+V((0, 0, sin(t)))
        p = u*(d-.12*sin(t))+out*2.29+V((0, 0, 4))
        radius = .55+.12*cos(3*t+i)
        path_rim.append([p+radius*(u*cos(a)+out*sin(a)) for a in angles(12)])
    mount("Socket", path_rim, blue, closed=True)
    curl = []
    for j, (d, k, z, radius) in enumerate(path):
        tip = unit((j-1)/9)
        sweep = (-1, 1, 1, -1, 1, -1, -1, 1)[i]
        d += tip*(.84*sin(4*i)-.66*cos(i))
        k = k*sweep*(1+.15*sin(i*5)) + tip*1.24*sin(4.1*i)
        p = d*u+k*v
        if motion.walk:
            # Leading edge lifts, extends, plants, then drags the body over it.
            phase = motion.t-2*a-.21*j
            p += tip*(3.2*cos(phase)*V((1, 0, 0))+1.65*sin(phase)*v)
            z += unit(2*tip)*max(0, -sin(phase))**2*(2.6+tip*1.74)
            z += max(0, p.length-19.45)*.305
        elif motion.strike in (0, 1):
            if i in (1, 6):
                # The two leading arms brace outwards then rise by the cheeks.
                side = 1 if i == 1 else -1
                up = motion.strike == 1
                target = V((5.6-9.65*tip+1.64*sin(j*.87),
                            side*(12.77+1.82*sin(1.2*j)), 0))
                p = p.lerp(target, unit((j-1)/4))
                z += (19.05 if up else 15.1)*tip
            else:
                p -= (4.78 if motion.strike == 0 else 1.12)*tip*u
                z += (1.05 if motion.strike == 0 else 1.4+.88*sin(1.2*j))*tip
        elif motion.strike in (2, 3):
            if i in (0, 7):
                # Front pair splay out as the jaw overtakes the planted toes.
                p.y += (1 if i == 0 else -1)*(6.16*tip+1.57*sin(j*1.34)*tip)
                p.x += tip*(1.68*sin(j*.83)-1.49)
            else:
                p.x -= (6.3 if motion.strike == 2 else 5.3)*tip*unit(.61+.52*cos(a))
                p.y += tip*(1 if sin(a)>0 else -1)*sin(j*.67)
            z += (.65+1.76*abs(sin(a)))*tip
            if i in (0, 7):
                z -= .75*tip*sin(tip*pi)
                z += .4*tip
        else:
            p += (sin(motion.t+2*a-.55*j)-sin(2*a-.55*j))*tip*1.18*v
            z += .74*tip*(1-cos(motion.t))
        if motion.strike == -1:
            z += max(0, p.length-20.2)*.29
        curl.append((p+V((0, 0, z)), radius))
    tube("Arm", curl, pink)


def smooth(value):
    t = unit(value)
    return t*t*(3-2*t)


def pivot_z(points, angle):
    x, y = points[:, 0].copy(), points[:, 1].copy()
    points[:, 0] = x*cos(angle)-y*sin(angle)
    points[:, 1] = y*cos(angle)+x*sin(angle)


def turn_pose(scene):
    """Repose from the authored mesh each time, including out-of-order renders."""
    heading = (-root.parent.rotation_euler.z) % tau
    away = heading - 1.5*pi
    side = 1 if away < 0 else -1
    # The kit adds its heading bias before this callback. The visible range
    # here begins past the last approved profile at 159 degrees.
    arc = 110.9 - abs(away)*180/pi
    rear = smooth(arc/49)
    center = smooth((arc-61)/46)
    look = smooth(arc/37)
    if not rear and not getattr(motion, "reset", False):
        return
    motion.reset = bool(rear)
    motion.base_light.default_value = .74+.25*rear
    # Differential twist lets the eyes lead the mouth around the corner.
    corner = .46+.58*smooth((arc-39)/39)
    jaw = side*look*corner*(1-center**4)
    if motion.gape:
        jaw += side*.32*smooth((arc-57)/27)*(1-center**5)
    aim = side*(.92+.86*smooth((arc-28)/58))*look*(1-.57*center**5)
    old_yaw = -.59*cos(heading)
    pivot = .94*motion.head_advance
    for obj, name, rest, raw, n in motion.parts:
        points = rest.copy()*10
        x, y, z = points.T
        if name == "Nodule":
            obj.hide_render = rear == 0
            if not rear:
                continue
            # Grow out of the mass, never above it.
            points *= .62+.38*rear
            z += rear*.73
        if name.startswith(("Stalk", "Eye")):
            eye = name.startswith("Eye")
            s = 1 if raw[:, 1].mean() > 0 else -1
            upper = np.clip((raw[:, 2]-10)/8.5, 0, 1) if not eye else 1
            # Rebuild the centreline independently from the fluted profile.
            cx = (2.5+motion.head_advance if eye else
                  np.interp(raw[:, 2], [9, 12.4, 13.8, 15.2, 16.8, 18.05, 19.75],
                            [-1, -.72, -.55, -.48, .22, .94, 2.32]) +
                  motion.head_advance*np.clip((raw[:, 2]-3)/15.5, 0, 1)**1.32)
            cy = s*2.71+motion.sway
            cz = 22.24+motion.rise+(.45 if motion.strike == 2 else 0)
            # Bend about each socket instead of swinging one stalk through
            # the other when the character looks back over its shoulder.
            x -= cx
            y -= cy
            if eye:
                z -= cz
                tilt = .78*center**3
                x[:], z[:] = x*cos(tilt)-z*sin(tilt), x*sin(tilt)+z*cos(tilt)
                z += cz
                pivot_z(points, aim-old_yaw*look)
            else:
                slim = 1-rear*(.44-.39*np.clip((raw[:, 2]-17)/2.5, 0, 1))
                x *= slim
                y *= slim
            # Counter the stock yaw where the pair would overlap in profile.
            x += cx-pivot
            y += cy
            pivot_z(points, old_yaw)
            x += pivot
            axis = side*(-1.02+.96*center)
            offset = -s*3.14
            reach = 1.35+motion.lean*.25
            if motion.strike == 2:
                reach += 2.1*(1-center)
            tx = reach*upper-offset*sin(axis)
            ty = motion.sway+offset*cos(axis)
            separate = smooth(arc/34)
            if motion.strike in (2, 3):
                separate *= .68+.32*rear
            x += separate*(tx-(cx-pivot)*cos(old_yaw)+cy*sin(old_yaw)-pivot)
            y += separate*(ty-(cx-pivot)*sin(old_yaw)-cy*cos(old_yaw))
            drop = 1.06+1.16*center
            if motion.strike in (0, 3):
                drop *= .4
            z -= rear*(drop*upper+2.7*(1-upper))
            if motion.strike in (2, 3):
                z += 1.35*(1-center)*look*upper
            x -= pivot
            pivot_z(points, -old_yaw)
            x += pivot
        elif name in ("Arm", "Socket"):
            # Broaden the footprint and separate the two near arms.
            y *= 1+.095*rear
            if name == "Arm":
                tip = np.repeat(np.linspace(0, 1, 11), n)
                y += np.sign(raw[:, 1].mean())*rear*tip*np.clip(-x/8, 0, 1)*1.78
                z += np.maximum(0, np.hypot(x, y)-20.7)*.32*rear
        else:
            if name == "Pleat":
                # Retract the lengthwise ridges into the back.
                x *= 1-.42*rear
                y *= 1-.42*rear
                z *= 1-.42*rear
            y *= 1+.095*rear
            # Drop the shoulders into a low dome, keeping the outer fangs.
            shrink = .235+.084*center
            if motion.strike == 1:
                shrink -= .058
            if motion.strike in (2, 3):
                shrink += .16*(1-rear)
            if motion.strike in (0, 3):
                shrink *= .73
            z -= rear*shrink*np.maximum(0, z-4)
            # Preserve the socket belt. Compress depth only above the arm roots.
            height = np.clip((raw[:, 2]-4)/4, 0, 1)
            x *= 1-rear*(.135+.29*center)*height*np.clip((x+9)/8, .16, 1)
            if name in ("Mantle", "Pout", "Brow", "Fang", "Snarl", "Tongue", "Canine"):
                twist = jaw*np.clip((raw[:, 2]-4)/4, 0, 1)*np.clip((raw[:, 0]+1)/4, 0, 1)
                a, b = np.cos(twist), np.sin(twist)
                x[:], y[:] = a*x-b*y, b*x+a*y
        obj.data.vertices.foreach_set("co", (points*.1).astype(np.float32).ravel())
        obj.data.update()
