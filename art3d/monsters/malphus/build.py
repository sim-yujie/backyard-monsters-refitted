"""Malphus. Dimensions below are in native battle pixels."""
from math import cos, sin, tau, radians, pi
import bpy
from mathutils import Vector as V, Matrix
import paint


def joint(name, parent=None, at=(0, 0, 0)):
    o = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(o)
    o.parent = parent
    o.location = at
    return o


def pigment(name, shade, middle, light, gain=.68):
    def linear(h):
        return tuple(gain*((n/255+.055)/1.055)**2.4 for n in bytes.fromhex(h))
    mat = paint.skin(name, linear(light), linear(middle), linear(shade), mottling=.095, crease=.93)
    # Tight highlights on the ridges, broad shaded flanks.
    for node in mat.node_tree.nodes:
        if node.type == 'AMBIENT_OCCLUSION':
            node.inputs["Distance"].default_value = .32
        if node.type == 'MAP_RANGE':
            low = node.inputs["From Min"]
            if abs(low.default_value-.48) < .001:
                low.default_value = .66
            elif abs(low.default_value+.62) < .001:
                low.default_value = -.34
                node.inputs["From Max"].default_value = .57
    return mat


def palette():
    global olive, fur, ember, ivory, rose
    global gum, magenta, throat, red, crest
    global plum
    plum = pigment("Fringe", "1d0624", "38173c", "734483")
    gum = pigment("Gums", "400e18", "893039", "e18877")
    magenta = pigment("War paint", "520d2b", "ab2456", "f885a7")
    throat = pigment("Maw", "100407", "240910", "552029")
    red = pigment("Iris", "9c0610", "fe1323", "ff6250", 1.05)
    crest = pigment("Ridges", "392908", "766533", "d2c67c", .93)
    olive = pigment('Hide', '241504', '584613', 'b8ac61', .77)
    fur = pigment('Mane', '160419', '2b102c', '653a67')
    ember = pigment('Amber', '7b2c10', 'b25c21', 'efaa4a', .95)
    ivory = pigment('Bone', '837157', 'dfcea9', 'fff5d9', .94)
    rose = pigment('Web', '63221c', 'a34749', 'e38b87', 1.18)


# Collect each moving part in one mesh.
def surface(parent, mat, rings):
    verts, faces, slots, indices = parts.setdefault(parent, ([], [], [], []))
    if mat not in slots:
        slots.append(mat)
    n = len(rings[0])
    base = len(verts)
    for j, ring in enumerate(rings):
        verts.extend(ring)
        if j:
            for i in range(n):
                a = base+j*n+i
                b = base+j*n+(i+1)%n
                faces.append((a-n, b-n, b, a))
    faces.extend([tuple(reversed(range(base, base+n))), tuple(range(len(verts)-n, len(verts)))])
    indices.extend([slots.index(mat)]*(len(faces)-len(indices)))


def finish(plates, hackles):
    for parent, (verts, faces, slots, indices) in parts.items():
        mesh = bpy.data.meshes.new(parent.name)
        mesh.from_pydata(verts, [], faces, shade_flat=False)
        for mat in slots:
            mesh.materials.append(mat)
        mesh.polygons.foreach_set('material_index', indices)
        obj = bpy.data.objects.new(parent.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.parent = parent
        if parent == torso:
            rear_shape(obj, plates, hackles)


def rear_shape(obj, plates, hackles):
    """Part the mane over the spine without changing the profile or front."""
    global rear, tip_lights
    obj.shape_key_add(name="Basis")
    rear = obj.shape_key_add(name="Rear shoulders")
    # Pinch the waist and build up the muscles on either side of the spine.
    for v in rear.data[plates]:
        x, y, z = v.co
        back = max(0, min(1, (-x-1.7)/2.5))
        v.co.y *= 1 - back*.13*max(0, 1-abs(z-4)/5)
        v.co.z += back*(.34-.33*abs(y))
        v.co.x -= back*.62*max(0, 1-abs(abs(y)-1.6)/1.6)
        v.co.x += max(0, -x-5.3)*.32

    tips = obj.data.attributes.new("tips", "FLOAT", "POINT")
    for index, (section, sides) in enumerate(hackles):
        rings = (section.stop-section.start)//sides if sides else 0
        # Each swept ring travels further out from the part as it falls.
        for i, v in enumerate(rear.data[section]):
            x, y, z = v.co
            t = (i//sides)/(rings-1) if rings else 0
            side = abs(y)/8
            nape = max(0, min(1, (-x-3)/4))
            v.co.x += nape*(.35 + .97*side + .72*t*t)
            # Keep the underlying shoulder inside the locks.
            if not rings:
                v.co.y *= .85
                v.co.x += .5*nape
            v.co.y *= .96 - .035*max(0, z-14) + t*t*nape*(.19 - .38*side)
            v.co.z += 1.4*nape*max(0, 1-abs(y)/4) - 1.1*side**2 - .35
            v.co.z += t*t*(.78*sin(4.1*index) - .46 + 1.35*side**4)
            # Let the central points hang clear of the raised chevrons.
            v.co.x -= nape*max(0, 1-abs(y)/3)*t*t*1.35
            tips.data[section.start+i].value = t**2

    tip_lights = []
    for mat in (fur, plum):
        tree = mat.node_tree
        node, mix = paint._brushes(tree)
        color = tree.nodes["Principled BSDF"].inputs["Emission Color"]
        tip = node("Attribute", {}, "Fac", attribute_name="tips")
        fade = node("Math", {0: tip, 1: 0}, operation="MULTIPLY")
        tip_lights.append(fade.node.inputs[1])
        light = mix(color.links[0].from_socket, (2.6, 2.5, 2.85, 1), fade, "MULTIPLY")
        tree.links.new(light, color)


def oval(parent, mat, p, r, rot=(0, 0, 0), n=16):
    from mathutils import Euler
    basis = Euler(tuple(map(radians, rot))).to_matrix() @ Matrix.Diagonal(V(r))
    rings = []
    for j in range(11):
        a = (j/10-.5)*3.12
        rings.append([V(p)+basis@V((cos(t)*cos(a), sin(t)*cos(a), sin(a))) for t in angles(n)])
    surface(parent, mat, rings)


def angles(n):
    return [tau*i/n for i in range(n)]


def build():
    global stance, root, hips, torso, head, legs, arms, parts
    parts = {}
    palette()
    root = joint('Malphus')
    root.scale = (.1,)*3
    hips = joint('Pelvis', root)
    torso = joint('Spine', hips)
    head = joint('Head', torso, (3.95, 0, 13.56))
    stance = joint("Stance", root)
    head.scale = (.93,)*3
    plates, hackles = trunk()
    face()
    arms, legs = {}, {}
    for s in (-1, 1):
        upper = joint('Upper', torso)
        fore = joint('Fore', torso)
        hand = joint('Hand', torso)
        arms[s] = upper, fore, hand
        arm(s, upper, fore, hand)
        for d in (-1, 1):
            thigh = joint('Thigh', stance)
            shin = joint('Shin', stance)
            foot = joint('Foot', stance)
            legs[s, d] = thigh, shin, foot, joint('Web', stance)
            leg(thigh, shin, foot)
    pose('idle', 0)
    finish(plates, hackles)
    return root


def bone(obj, a, b, size, width=1):
    v = V(b)-V(a)
    obj.location = a
    obj.rotation_mode = 'QUATERNION'
    obj.rotation_quaternion = v.to_track_quat('Z', 'Y')
    obj.scale = width, width, v.length/size


def pose(row_name, phase):
    t = phase*tau
    walk = row_name == 'walk'
    # Bias only the rear obliques towards profile. Spread the legs in
    # projection so the near knee doesn't cover the hanging abdomen.
    if root.parent and not head.animation_data:
        turn_with_view(head, "-.41*sin(2*angle)*max(0,sin(angle))")
        turn_with_view(stance, ".134*sin(2*angle)")
        # With the five-degree bias only columns 19–26 clear .54.
        weight = "min(1,max(0,5*(sin(angle)-.54)))"
        view_driver(rear.driver_add("value").driver, weight)
        for light in tip_lights:
            view_driver(light.driver_add("default_value").driver, weight)
        view_driver(head.driver_add("location", 2).driver, f"{head.location.z}+.85*{weight}")

    pitch = lift = raise_arm = breath = glance = 0
    if walk:
        lift = 1.44+.7*cos(2*t)
        pitch = 3*sin(t)
    if row_name == 'idle':
        breath = sin(t)
        lift = .46*breath
        glance = (1-cos(t))**2/4
        pitch = -2.5*breath
    if row_name == 'attack':
        pitch, lift, raise_arm = [(-4, .65, .36), (-20, 1.55, 1), (18, .05, -.83),
                                (28, -.38, -1), (4, .4, 0)][round(phase*5)]
    h = 7.0+lift
    # Bring both turns to neutral on impact, keeping hands clear of knees.
    hips["bias"] = max(0, 1+1.6*min(0, raise_arm))
    hips.location.z = h
    torso.scale = 1, 1+.025*breath, 1+.024*breath
    torso.rotation_euler.y = radians(pitch)
    torso.rotation_euler.x = radians(2.4*glance)
    head.rotation_euler.x = radians(-10*glance)
    head.rotation_euler.y = radians(5-pitch*.46+4*breath-8*glance)
    for eye in eyes:
        eye.scale.z = .09 if row_name == 'idle' and phase == .625 else 1
    up, down = max(0, raise_arm), max(0, -raise_arm)
    for s, (upper, fore, hand) in arms.items():
        swing = s*cos(t) if walk else .4*breath+.73*glance*s
        shoulder = (-1.55, 5.35*s, 11)
        elbow = (.1+swing*1.6+3.0*down, (9.71-1.05*down+1.49*up)*s, 7.25+1.06*up+.66*swing+3.9*down)
        palm = (5.52+swing*1.67+7.43*down+4.77*up,
                (7.79+3.2*up-2.39*down)*s, 9.0+3.83*up-1.72*down+7*down*(1-down)+.35*swing)
        bone(upper, shoulder, elbow, 6)
        bone(fore, elbow, palm, 6)
        hand.location = palm
        hand.rotation_euler.y = radians(-14-38*up-pitch*.65+10*down-2*swing)
        hand.rotation_euler.z = radians(s*(-8+28*up+17*down))
    for (s, d), (thigh, shin, foot, web) in legs.items():
        step = -s*d*cos(t) if walk else 0
        hop = max(0, s*d*sin(t)) if walk else 0
        size = 1 if d == 1 else .91
        hip = ((1.48*d-1.04), 2.1*s, h+.08)
        knee = ((6.77-.57*down)*d+1.9*step, s*(7.04+2.36*down)*size, h+2.6+.66*hop-.72*down)
        toe = (9.33*d+4.1*step, s*9.94*size, 3.3*hop)
        bone(thigh, hip, knee, 7.3, size)
        bone(shin, knee, V(toe)+V((0, 0, 2.45)), 8.1, size)
        foot.location = toe
        foot.rotation_euler.z = s*(.81 if d == 1 else 2.33)
        foot.scale = (size, size, 1)
        membrane(web, hip, knee, toe)


def membrane(web, hip, knee, toe):
    """Fan the web between hip and toe with the knee as its pivot."""
    a, b = V(hip)-V(knee), V(toe)-V(knee)
    side = a.cross(b).normalized()
    rings = []
    for j in range(13):
        u = j/12
        ring = []
        for t in angles(16):
            f = (.46+.54*sin(t))*(1-.18*sin(pi*u))
            ring.append(V(knee)+a*((1-u)*f)+b*(u*f*.82)+side*((.61+.14*cos(f*18))*cos(t)))
        rings.append(ring)
    if web.children:
        mesh = web.children[0].data
        for vert, p in zip(mesh.vertices, (v for ring in rings for v in ring)):
            vert.co = p
        mesh.update()
    else:
        surface(web, rose, rings)


def sweep(obj, mat, points, n=12, flutes=0):
    """Transport a fluted cross-section along a Catmull-Rom centreline."""
    path = []
    keys = [V(p) for p in points]
    for i in range(len(keys)-1):
        a, b, c, d = keys[max(i-1, 0)], keys[i], keys[i+1], keys[min(i+2, len(keys)-1)]
        for k in range(3):
            u = k/3
            path.append(b+.5*u*(c-a+u*(2*a-5*b+4*c-d+u*(3*b-a-3*c+d))))
    path.append(keys[-1])
    rings = []
    for i, p in enumerate(path):
        z = (path[min(i+1, len(path)-1)]-path[max(i-1, 0)]).xyz.normalized()
        if not i:
            x = z.orthogonal()
        y = z.cross(x).normalized()
        x = y.cross(z)
        rings.append([p.xyz+(x*cos(t)+y*sin(t))*max(.012, p.w)*(1+flutes*cos(5*t))
                      for t in angles(n)])
    surface(obj, mat, rings)


def shell(obj, mat, profile, warp=lambda a: 0):
    surface(obj, mat, [[(x+rx*cos(a), ry*sin(a), z+warp(a)) for a in angles(36)]
                      for z, x, rx, ry in profile])


def face():
    global eyes
    eyes = []
    # The lip line climbs steeply towards the hinge on either side.
    arc = lambda a: 1.02-1.05*cos(a)
    shell(head, olive, [(-3.9, 0, 1.2, 1.6), (-3.55, .1, 4.1, 4.5), (-3.18, 0, 4.65, 5.24),
                      (-2.75, 0, 4.65, 5.3), (-2.3, 0, 4.2, 4.95), (-1.8, 0, 2.5, 3)], arc)
    shell(head, throat, [(-3, 0, 3.6, 4.6), (-2.4, 0, 4.38, 5.04), (-1, 0, 4.58, 5.08),
                       (.25, 0, 4.53, 5.13), (.6, 0, 3, 3)], arc)
    shell(head, olive, [(-.4, 0, 3.8, 4.4), (.1, 0, 4.9, 5.35), (.65, 0, 4.8, 5.54),
                      (1.35, -.35, 4.4, 5), (2.4, -.7, 3.3, 4.3), (3.1, -.6, 2, 2.6),
                      (3.48, -.5, .5, .7)], lambda a: arc(a)*.62)
    oval(head, olive, (-2.45, 0, .3), (2.72, 4.95, 3.65))
    for z, r, col in [(-2.46, .38, gum), (-2.97, .25, crest), (.08, .53, gum), (.54, .39, olive)]:
        sweep(head, col, [(4.72*cos(a), 5.4*sin(a), z+arc(a), r) for a in
                        [(i-10)*.175 for i in range(21)]])
    for s in (-1, 1):
        def line(mat, *pts):
            sweep(head, mat, [(x, s*y, z, r) for x, y, z, r in pts])
        # Lower canines staggered between the upper teeth.
        for j in range(8):
            for top in (True, False):
                a = (j+(.48 if top else .92))*.206
                z = arc(a)+(.13 if top else -2.5)
                h = (1.56+.25*cos(j*2.3)) if top else -1.05
                x, y = 4.81*cos(a), 5.52*sin(a)
                line(ivory, (x, y, z, .54 if top else .39),
                     (x+.12, y*1.035, z-.45*h, .37 if top else .32),
                     (x+.28, y*1.04, z-h, .035))
        line(olive, (.6, 4.57, -1.7, .61), (-1.67, 5.01, -.65, .93), (-2.1, 4.71, 1.84, .81),
             (-1, 4.15, 2.55, .71))
        line(olive, (-1.45, 3.7, 1.83, 1.34), (-1.81, 4.63, 2.72, 1), (-1.9, 5.15, 3.02, .89))
        line(ivory, (-1.86, 4.92, 2.88, .84), (-2.08, 5.61, 3.21, .64), (-2.39, 6.34, 3.92, .04))
        # Sockets, hooded lids and forward-outward gaze.
        oval(head, gum, (1.92, s*2.38, 2.6), (1.76, 1.98, 1.58))
        eye = joint('Eye', head, (2.34, s*2.43, 2.88))
        eyes.append(eye)
        oval(eye, ivory, (0, 0, 0), (1.77, 1.99, 1.57))
        oval(eye, red, (1.34, s*.88, .37), (.55, .87, .9), (0, -10, s*31))
        oval(eye, throat, (1.72, s*1.14, .48), (.21, .37, .6), (0, -10, s*31))
        oval(eye, ivory, (1.79, s*1.05, .89), (.22, .25, .25))
        line(olive, (3.93, .55, 2.33, .77), (3.36, 1.12, 3.53, .76), (1.7, 2.33, 4.52, .52),
             (.56, 3.52, 4.01, .42), (-.45, 4.35, 2.02, .42))
        line(magenta, (3.56, .44, 2.61, .16), (3.98, .54, 2.95, .52), (3.62, 1.27, 3.83, .49),
             (2.12, 2.27, 4.58, .29), (1.43, 2.71, 4.5, .06))
        line(magenta, (4.2, .64, 1.94, .54), (3.96, 2.35, 2.13, .51), (2.65, 3.86, 2.44, .49),
             (1.43, 4.57, 2.92, .41), (.01, 4.46, 2.53, .22))
        line(crest, (4.46, 1.35, 1.29, .52), (3.92, 3.1, 1.45, .57),
             (2.54, 4.42, 2.12, .46), (.75, 5.23, 2.05, .33), (-.57, 5.29, 1.54, .12))
        # Flared nostril and sabre socket.
        oval(head, olive, (4.39, s*1.37, .87), (1.61, 1.69, 1.32))
        oval(head, magenta, (4.84, 1.85*s, .17), (1.37, 1.49, .97))
        oval(head, throat, (5.83, s*1.08, 1.41), (.26, .72, .41), (s*25, -28, 0))
        line(crest, (6.05, .28, 1.24, .32), (5.87, 1.03, 1.95, .34), (5.51, 1.68, 1.94, .26),
             (5.11, 2.18, 1.4, .16))
        line(ivory, (5.3, 1.88, .12, 1.07), (5.71, 2.19, -.75, 1.19),
             (6.23, 2.53, -2.55, .88), (6.43, 2.76, -4.43, .49), (6.24, 2.88, -6.05, .033))
    oval(head, olive, (4.23, 0, 1.17), (1.95, 1.6, 1.48))
    for x, z in [(4.64, 2.23), (3.35, 2.86), (.34, 4.01), (-1.67, 4.24), (-3.25, 3.94), (-4.56, 3.14)]:
        sweep(head, magenta, [(x-.66, i*.94, z-.38, .28) if abs(i) == 2 else
                           (x-.13*i*i, i*.94, z+.22-.23*i*i, .36) for i in range(-2, 3)])


def trunk():
    # Curved ventral plates, inset shadow between adjacent bands.
    oval(hips, gum, (.52, 0, 0), (4.77, 3.27, 3.94))
    for bottom, top, lo, hi in [(-4.78, -2.46, 1.51, 3.77), (-2.58, 0, 3.7, 4.5),
                              (-.12, 2.17, 4.45, 4.06), (2.04, 4.5, 4.06, 2.51)]:
        shell(hips, ember, [(z, .57+.19*z, r*1.3, .91*r) for z, r in [
            (bottom-.22, lo*.79), (bottom, lo*.96), (bottom+.26, lo+.05),
            ((bottom+top)*.5, (lo+hi)/2+.35), (top-.2, hi+.07), (top, hi*.97),
            (top+.3, hi*.77)]], lambda a: .09*cos(3*a)-.16*cos(a))
    shell(torso, olive, [(-.35, -1.36, 2.76, 3.16), (2, -.78, 4.02, 4.12),
                       (4, -.98, 3.88, 4.11), (6, -1.23, 4.25, 4.41),
                       (9, -1.56, 4.67, 5.52), (11.6, -1.31, 4.31, 6.41),
                       (13, -.86, 3.79, 5.41), (14, -.5, 2.76, 3.65)])
    vertices = parts[torso][0]
    start = len(vertices)
    # Raised chevrons across the spine.
    for j, w in enumerate([3.63, 4.05, 4.24, 4.52, 4.83, 5.31, 5.8]):
        z = -.63+j*1.78
        x = -1.63-.019*j
        shell(torso, olive, [(z+h, x, r*w, r*w*1.025) for h, r in [
            (-.55, .76), (-.12, .97), (0, 1), (.45, 1.02), (1.28, .975), (2, .89), (2.5, .74)]],
              lambda a: 1.34*(1-abs(sin(a))**.79)-.57*cos(a))
    plates = slice(start, len(vertices))
    hackles = []

    def tuft(mat, path, flutes):
        start = len(vertices)
        sides = 15
        sweep(torso, mat, path, sides, flutes)
        hackles.append((slice(start, len(vertices)), sides))

    def cushion(center, radii):
        start = len(vertices)
        oval(torso, fur, center, radii)
        hackles.append((slice(start, len(vertices)), 0))

    # Hackles overlap at the nape, breaking up the central parting.
    cushion((-6.05, 0, 13.68), (1.58, 3.55, 2.87))
    for i in range(-2, 3):
        y = .95*i
        tuft(plum if i%2 else fur, [(-5.45, y, 15.17, .62), (-7, y, 14.35, .91),
              (-7.67, y*1.41, 13.02, 1), (-8.01, y*1.77, 11.46-abs(y)*.94, .02)], .135)
    for i in range(-3, 4):
        y = i*1.04
        tuft(fur if i%2 else plum, [(-3, y, 15.01, .87), (-5.13, y, 15.79, 1.06),
               (-6.7, y, 14.27, 1.35), (-7.3, y*1.6, 13.84+.53*cos(i*4), .94),
               (-7.88, y*1.86, 12.79-abs(y)*.91+.62*sin(5*i), .025)], .12)
    for s in (-1, 1):
        oval(torso, olive, (1.5, s*2.87, 9.23), (2.68, 3.13, 2.83), (s*18, 0, s*17))
        for j in range(3):
            oval(torso, olive, (2.16, s*1.96, 4.36+1.55*j), (1.38, 2.5, 1.01),
                 (s*19, 0, -s*17))
        cushion((-2.24, 3.5*s, 12.26), (4.66, 4.25, 3.89))
        for layer in range(3):
            for i in range(10):
                a = -.44+i*.41+layer*.17
                z = 15.64-layer*1.32+.4*sin(3*a)
                x, y = -2.14, 3.07*s
                dx, dy = cos(a), s*sin(a)
                r = [1.98, 3.03, 3.37][layer]
                length = 2.26+.77*cos(i*13.75+layer*3)
                tuft(plum if (i+layer)%4 == 1 else fur, [
                    (x+dx*(r-1), y+dy*(r-1), z-.33, .68),
                    (x+dx*r, y+dy*r, z, .99),
                    (x+dx*(r+.92)-.22, y+dy*(r+.86), z-.89, 1.05),
                    (x+dx*(r+1.37)-.65, y+dy*(r+1.33), z-length*.75, .62),
                    (x+dx*(r+1.88)-1, y+dy*(r+1.8), z-length-.6, .019)], .13)
        for j in range(4):
            y = s*(3-j*.7)
            z = 11.37-j*.91
            sweep(torso, fur, [(3.2, y, z, 1.45), (4.42, y*.93, z-.57, 1.23),
                  (4.43, y*.81, z-2, .86), (4.49, y*.66, z-3.67, .02)], 15, .12)
    sweep(torso, plum, [(3.45, 0, 10, 1.67), (4.98, 0, 9, 1.24), (4.84, 0, 6.8, .76),
                       (5.04, 0, 4, .01)], 15, .11)
    return plates, hackles


def arm(s, upper, fore, hand):
    sweep(upper, olive, [(0, 0, -1.23, .68), (0, 0, .3, 2.26), (0, .18, 2, 1.98),
                       (0, .31, 3.57, 1.73), (0, 0, 5.7, 1.47), (0, 0, 6.97, .49)])
    oval(upper, crest, (0, 1.11, 2.96), (1.31, 1.25, 2.47), (9, 0, 0))
    sweep(fore, olive, [(0, 0, -1.46, .31), (0, 0, -.4, 1.66), (0, 0, 1.4, 1.98),
                      (0, 0, 3.45, 1.51), (0, 0, 5.45, 1.2), (0, 0, 6.25, .86)])
    for j in range(8):
        a = j*.74
        x, y = s*(1.12+.63*cos(a)), .93+sin(a)
        sweep(fore, plum if j%3 == 0 else fur, [(x*.68, y*.66, 4, .42),
            (x, y, 3, .81), (x*1.25, y*1.12, 1.22, .84),
            (x*1.53, y*1.33, -.33+.52*sin(j), .01)], 15, .11)
    oval(hand, olive, (0, 0, 0), (1.55, 1.96, 1.21))
    for i in (-1, 1):
        sweep(hand, olive, [(.17, i*.77, -.13, .99), (.87, i*1.14, .24, .96),
                          (1.35, i*1.35, -.23, .8)])
        sweep(hand, ember, [(1.16, i*1.35, .01, .74), (1.88, i*1.54, -.32, .77),
                          (2.46, i*1.62, -1.29, .56), (2.66, i*1.59, -2.24, .26),
                          (2.58, i*1.52, -3.14, .013)])


def leg(thigh, shin, foot):
    sweep(thigh, olive, [(0, 0, -1.1, 1.46), (0, 0, .55, 1.91), (0, 0, 1.9, 1.88),
                       (0, 0, 4.6, 1.45), (0, 0, 6.85, 1.76), (0, 0, 7.85, 1.24)])
    for x in (-1, 1):
        sweep(thigh, crest, [(x*.78, .77, .51, .79), (x*1.17, .81, 2.48, .57),
                           (x*.92, .78, 4.58, .44), (x*1.12, .89, 6.7, .67)])
    for z, r in [(1.1, 2.19), (1.86, 1.96), (6.45, 1.91), (7.18, 2.06)]:
        oval(thigh, olive, (0, 0, z), (r, r, .69))
    sweep(shin, olive, [(0, 0, -1.69, .35), (0, 0, -.77, 1.56), (0, 0, .55, 1.96),
                       (0, 0, 2.7, 1.74), (0, 0, 5.35, 1.21), (0, 0, 7.37, 1.43),
                       (0, 0, 8.4, 1.28), (0, 0, 9.12, .35)])
    sweep(shin, olive, [(0, .6, -.75, 1.25), (0, 1.15, 1.33, 1.21),
                      (0, 1.33, 2.44, .97), (0, 1.11, 4.72, .11)])
    for z in (0, .79):
        sweep(shin, crest, [(1.85*sin(t), 2.04*cos(t), z-.64*cos(t), .32)
                          for t in (k*.3 for k in range(-6, 7))])
    for z, r in [(4.96, 1.61), (5.85, 1.64), (6.84, 1.57)]:
        oval(shin, olive, (0, 0, z), (r, r, .7))
    sweep(foot, ember, [(0, 0, 3.02, 1.04), (.27, 0, 2.46, 1.36),
                      (.71, 0, 1.24, 1.06), (.74, 0, .51, .57), (.63, 0, .05, .08)])


def turn_with_view(part, expression):
    driver = part.driver_add("rotation_euler", 2).driver
    view_driver(driver, "bias*"+expression)
    factor = driver.variables.new()
    factor.name = "bias"
    factor.type = "SINGLE_PROP"
    factor.targets[0].id = hips
    factor.targets[0].data_path = '["bias"]'


def view_driver(driver, expression):
    var = driver.variables.new()
    var.name = "angle"
    var.type = "SINGLE_PROP"
    target = var.targets[0]
    target.id = root.parent
    target.data_path = "rotation_euler[2]"
    driver.expression = expression
