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
    if name in ("Pleat", "Mantle", "Arm", "Brow", "Socket", "Pout", "Bead"):
        # Darken the recess under the lip, the pools between the folds,
        # and the point where each arm emerges from its socket.
        wash = {"Mantle": [0, .29, .4, .16, 0, .87, .43, 0, 0, .32, .41, .24, .11, .08, .12, .16, .22, .42],
                "Arm": [.81, .62, .27, .08, 0, 0, 0, 0, 0, 0, 0],
                "Pout": [.22]*len(rings),
                "Bead": [.56*unit(1-j/8) for j in range(len(rings))],
                "Socket": [.36]*len(rings),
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
    motion.parts.append((obj, name, np.array(verts)*10, n))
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
    pink = skin("Pearl", (.98, .674, .5), (.295, .132, .105), (.059, .024, .025), mottling=.09)
    white = skin("Sclera", (1.17, .965, .78), (.9, .52, .37), (.31, .124, .088), crease=.55)
    enamel = skin("Enamel", (1.5, 1.4, 1.25), (1, .94, .84), (.55, .31, .21))
    tongue = skin("Tongue", (.012, .252, .205), (.004, .092, .084), (.001, .004, .011))
    red = skin("Vermilion", (1, .07, .016), (.75, .019, .008), (.14, .002, .007))
    black = skin("Throat", (.005, .027, .028), (.001, .008, .009), (.001, .002, .002))
    for mat, gloss, spec in [(blue, .33, .29), (white, .22, .43), (red, .25, .32), (pink, .45, .4)]:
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
            shader.inputs["Emission Strength"].default_value = .69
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
                (-6.4, -10, .3, 0, .045), (4.28, -8.8, -2.3, 1.15, .13), (-1.04, 8.35, 7.64, 1.22, -.064),
                (-6.8, 8.85, 6.73, 0, -.028), (.48, .68, .4, 0, .025)][self.strike]
            self.sway = 0
        elif self.walk:
            self.rise = .48+.64*sin(2*t-.3)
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
    def crown(self):
        return V((6.1+self.lean, self.sway, 23.15+self.rise))

    def deform(self, p, name, j):
        if name.startswith("Eye"):
            return self.crown+p
        if name == "Mantle" and j >= 11:
            # Carry the whole section with the bite, then bend toward the eyes.
            t = (0, .21, .42, .62, .79, .91, 1)[j-11]
            base = V((1.68+.53*self.reach, .58*self.sway, 14.8+.58*self.rise+1.52*self.gape))
            return p+base.lerp(self.crown, t)-V((1.1*sin(pi*t), 0, 0))
        x, y, z = p
        arm = name in ("Arm", "Socket")
        w = unit((z-3)/15.5)
        # Keep the roots embedded while letting tips bend independently.
        base = unit((14.8-sqrt(x*x+y*y))/4.2) if arm else 1
        if name == "Arm":
            base = 1-unit((j-2)/5)
        if arm:
            w = min(.13, w)*base
        stretch = unit((z-1)/7)*base
        # Taper from the shoulders down to the trailing arm sockets.
        tail = unit(-x/10)*base
        z *= 1-.21*tail
        y *= 1-.09*tail
        x -= 1.95*tail
        pitch = self.pitch*x*stretch
        x += stretch*(2.32*unit(x/5)+1.54*w)
        if self.strike in (2, 3):
            weight = unit((z+2)/9) if not arm else .68
            x += self.reach*base*(.32+.68*unit((x+9)/16))*weight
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
    for s in (-1, 1):
        eye(V((0, 2.6*s, 0)), s)
    for i in range(8):
        arm(i)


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
    rings = [[] for _ in range(18)]
    bands = []
    for i, a in enumerate(angles(80)):
        u = V((cos(a), sin(a), 0))
        lo, hi = lip(a), lip(a, True)
        front = max(0, (cos(a)-.32)/.68)**.5
        line = [(4, 1), (7.9, 1.4), (9.1, 3.5), (9.15, 5.6), (8.8, 6.6)]
        pts = [V(((r+.6)*cos(a)-.42, .89*r*sin(a), z)) for r, z in line]
        pts += [lo-.75*u-V((0, 0, .9)), lo, lo-(.65+4*motion.gape)*front*u, hi-(.65+4*motion.gape)*front*u, hi,
                V((6.5*cos(a)-.15, 5.9*sin(a), 10.7+(2.4+4.5*motion.gape)*front))]
        # A single continuous surface from the mantle through the neck.
        # Only the two cups immediately under the eyes part at the top.
        for rx, ry, z in [(6.35, 6.13, 0), (4.18, 4.65, 0), (3.23, 4.16, 0),
                          (2.96, 4.08, 0), (2.82, 4.42, -.16), (2.55, 5, -.5), (1.9, 4.5, -.6)]:
            pts.append(V((rx*cos(a), ry*sin(a), z-.46*cos(a))))
        blend = min(1, max(0, (cos(a)-.08)/.31))
        for j in range(5, 11):
            r = [8.5, 8.35, 8.1, 7.85, 7.4, 6.75][j-5]
            back = V((r*cos(a)-.64, .96*r*sin(a), 7.4+1.12*(j-5)))
            pts[j] = back.lerp(pts[j], blend)
        for j, (ring, p) in enumerate(zip(rings, pts)):
            # Rounded rolls on the mantle, separated by narrow runnels.
            b = a+.12*sin(1.3*p.z+a)
            roll = (.5+.5*cos(7*b))**.35
            depth = (.85+.26*cos(3*b))*(roll-.3)+.16*cos(15*b+p.z)
            p += u * depth * (1-.85*blend)*min(1, j/3)*unit((17-j)/6)
            if j >= 11:
                # Pinched channels wander up the shared trunk and fade under the lids.
                b = a+.135*sin(1.53*j+3*a)
                rib = (.5+.5*cos(12*b))**.5
                p += u*(rib-.59)*(1.1+.24*cos(5*a))*unit((17-j)/2)
                p.z += .18*sin(5*a+j)
            ring.append(p)
        if cos(a+pi/80) > .38:
            for j in [6, 7, 8]:
                bands.append((j, i, black))
    mount("Mantle", rings, blue, 2, bands)
    for k in range(7):
        a = pi+(k-3)*(.56-.048*motion.gape)
        path = []
        for d, z, w in [(4, 9, .48), (8.47, 6.4, 1.46), (7.42, 8.4, 1.78), (6.36, 11.8, 2.38),
                            (5.1, 13.6, 1.92), (3.2, 14.1, 1.24), (1, 13, .45)]:
            b = a+.13*sin(.93*z+k)
            path.append(((d*cos(b)-.55, .89*d*sin(b), z-.6*cos(k*4)), w*(1+.16*cos(k*4))))
        tube("Pleat", path, blue, 16, (0, 1, 0))
    # Clusters of unequal blisters on the mantle and tail.
    for a, z, d, r in [(3.49, 11.65, 7.2, 2.7), (2.74, 10.4, 8.03, 2.28),
                       (3.12, 7.8, 9.22, 1.55), (1.96, 11.4, 7.5, 1.99),
                       (4.42, 10.8, 7.77, 1.82), (3.83, 7.7, 8.78, 1.55),
                       (2.94, 13.42, 5.85, 1.82), (4.03, 13, 6.49, 1.45)]:
        for offset, dz, dr, size in [(0, 0, 0, 1), (.25, -.53, 1.02, .53), (-.23, .89, 1.02, .34)]:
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
            a = side*(.25+.29*i)
            p = lip(a, True)
            tube("Brow", [((1.8, side*1.64, 14), 1.2), ((3.12, side*(1.13+1.25*i), 15.25-i*.9+motion.gape*2.8), 1.06),
                          ((5.3*cos(a), 6.5*sin(a), 13.86-.75*i+motion.gape*3.66), 1.02),
                          (p-V((2.1*cos(a), .56*sin(a), -.4)), .69), (p-V((.4, 0, 0)), .29)], blue)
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
    # A rolled cup under each eye leaves the warm globe visible over the back.
    up = V((.46, .036*s, 1)).normalized()
    across = V((-up.y, up.x, 0)).normalized()
    back = up.cross(across)
    lid = []
    for angle, radius in [(.04, 2.59), (.43, 2.62), (.79, 2.61), (1.06, 2.59),
                          (1.22, 2.56), (1.33, 2.74), (1.44, 2.68), (1.49, 2.31)]:
        ring = []
        for a in angles(40):
            theta = angle+.12*sin(a)*unit((angle-.6)*1.5)+.044*sin(5*a)
            normal = (cos(a)*across+sin(a)*back)*sin(theta)-up*cos(theta)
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
    path = [(6.1, 0, 4.36, 2.4), (9.1, 0, 4, 2.65), (10.8, -.3, 3.32, 2.41),
            (12.13, -1.58, 2.2, 1.96), (13.64, -1.59, 1.8, 1.72),
            (14.66, .98, 1.55, 1.49), (15.7, 2.63, 1.31, 1.18),
            (17.04, 2.32, 1.12, .95), (18.1, -.38, 1.15, .8),
            (19.45, -2.3, 1, .51), (20.61, -.25, .68, .09)]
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
        d -= (1.15+1.16*abs(cos(a)))*tip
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
        if motion.strike == 2 and i in (1, 6):
            p.x += 7*tip
            z += 10.8*tip
        if motion.strike == -1:
            z += max(0, p.length-20.2)*.29
        if motion.strike != 1 or i not in (1, 6):
            z += 1.48*sin(pi*tip)-.52*tip
        curl.append((p+V((0, 0, z)), radius))
    tube("Arm", curl, pink)


def turn_pose(scene):
    """Repose from the authored mesh each time, including out-of-order renders."""
    heading = (-root.parent.rotation_euler.z) % tau
    front = sin(heading)
    # Counter foreshortening as the head comes toward the camera.
    lift = 2.1*front-1.18*front**2
    if motion.strike == 1:
        lift = -.4+.18*front
    elif motion.strike in (2, 3):
        lift = 4.2*front+(.9 if motion.strike == 3 else 5.4)*max(front, 0)**5
    yaw = -.59*cos(heading)*max(-1, min(1, 4.3*front))
    for obj, name, rest, n in motion.parts:
        points = rest.copy()
        x, y, z = points.T
        if name == "Mantle" or name.startswith("Eye"):
            # Twist about each section's centre, keeping the two eyes together.
            if name == "Mantle":
                neck = points.reshape(-1, n, 3)[11:]
                a = yaw*np.linspace(0, 1, len(neck))[:, None]
                axis = neck.mean(axis=1, keepdims=True)
            else:
                neck = points
                a = yaw
                axis = np.array(motion.crown)
            dx, dy, _ = np.moveaxis(neck-axis, -1, 0)
            neck[..., 0] = axis[..., 0]+dx*np.cos(a)-dy*np.sin(a)
            neck[..., 1] = axis[..., 1]+dx*np.sin(a)+dy*np.cos(a)
        if name not in ("Arm", "Socket"):
            z += lift*(1 if name.startswith("Eye") else
                       np.clip((z-4)/(motion.crown.z-5), 0, 1))
        # A little breadth across the cheeks, tapering back to the neck.
        if not name.startswith("Eye"):
            breadth = .05+.075*front
            if motion.strike == 2:
                breadth += .09*max(0, front)**5
            y *= 1+breadth*np.clip((motion.crown.z+lift-z-3)/5, 0, 1)
        x *= .92
        obj.data.vertices.foreach_set("co", (points*.1).astype(np.float32).ravel())
        obj.data.update()
