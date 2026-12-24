"""Sabnox. Profiles are in native pixels, with +X towards the muzzle."""
from math import sin, cos, pi, tau
import bpy
from mathutils import Vector as V
import paint


def rgb(h):
    return tuple(((int(h[i:i+2], 16)/255+.055)/1.055)**2.4 for i in (0, 2, 4))


def build():
    global root, mats, heat, skull
    parts.clear()
    root = bpy.data.objects.new("Sabnox", None)
    bpy.context.scene.collection.objects.link(root)
    root.scale = (.096, .1, .1)
    mats = {}
    # sRGB washes based on light, midtone and shadow samples from the portrait.
    palette = {
        'hide': 'ac5282 62193d 2e0419',
        'arm': 'c86298 741b40 340416',
        'face': 'c96687 72203f 37081d',
        'lip': 'df85a7 9d3b5e 470c22',
        'fin': 'ee8c5b b5442c 64151a',
        'belly': 'dc8a69 934025 56150b',
        'ivory': 'fff5ce e0b483 754233',
        'socket': '69253d 461127 250619',
        'gullet': '53111a 300819 160309',
        'tongue': 'e1786f 9b3242 591521',
        'whisker': 'eea376 a54243 662638',
        'eye': 'fff999 ffc51b e76b0c',
        'pupil': '531309 2d0707 120207',
    }
    for name, tones in palette.items():
        mat = paint.skin(name, *map(rgb, tones.split()), mottling=.1, crease=.86)
        shader = mat.node_tree.nodes['Principled BSDF']
        # Reserve the brightest wash for upward planes and pick out a
        # broken ridge of wear along them. Keep the underside in cool shade.
        tree = mat.node_tree
        for node in tree.nodes:
            if node.type == 'VECT_MATH' and node.operation == 'DOT_PRODUCT':
                node.inputs[1].default_value = (-.29, -.30, .909)
            if node.type == 'MAP_RANGE' and node.inputs['From Min'].default_value < -.6:
                node.inputs['From Min'].default_value = -.18
                node.inputs['From Max'].default_value = .50
        if name not in ('eye', 'pupil', 'gullet', 'socket'):
            shader.inputs['Roughness'].default_value = .66
            shader.inputs['Specular IOR Level'].default_value = .04
            # Narrow painted highlights above the broader satin midtone.
            light = next(n for n in tree.nodes if n.type == 'MATH' and n.operation == 'ADD')
            highlight = tree.nodes.new('ShaderNodeMapRange')
            tree.links.new(light.outputs[0], highlight.inputs['Value'])
            highlight.inputs['From Min'].default_value = .93
            highlight.inputs['From Max'].default_value = 1.065
            highlight.inputs['To Max'].default_value = .34
            wash = tree.nodes.new('ShaderNodeMixRGB')
            wash.inputs[2].default_value = (1, .53, .61, 1) if name not in ('fin', 'ivory', 'belly') else (1, .74, .42, 1)
            color = shader.inputs['Emission Color']
            tree.links.new(color.links[0].from_socket, wash.inputs[1])
            tree.links.new(highlight.outputs[0], wash.inputs[0])
            tree.links.new(wash.outputs[0], color)
        if name == 'gullet':
            hot = tree.nodes.new('ShaderNodeMixRGB')
            # Paint the heat from the base of the throat towards the lips.
            depth = tree.nodes.new('ShaderNodeAttribute')
            depth.attribute_name = 'ember'
            fire = tree.nodes.new('ShaderNodeValToRGB')
            tree.links.new(depth.outputs['Fac'], fire.inputs[0])
            ramp = fire.color_ramp
            ramp.elements[0].color = (.18, .005, .002, 1)
            ramp.elements[1].color = (2.98, .83, .044, 1)
            ramp.elements.new(.49).color = (1.3, .053, .001, 1)
            tree.links.new(fire.outputs[0], hot.inputs[2])
            heat = hot.inputs[0]
            color = shader.inputs['Emission Color']
            tree.links.new(color.links[0].from_socket, hot.inputs[1])
            tree.links.new(hot.outputs[0], color)
        if name == 'eye':
            shader.inputs['Emission Strength'].default_value = 1.52
            shader.inputs['Roughness'].default_value = .35
        mats[name] = mat
    skull = bpy.data.objects.new("Gaze", None)
    bpy.context.scene.collection.objects.link(skull)
    skull.parent = root
    return root


parts = {}


def surface(name, rings, mat, crease=None, parent=None, cap=True):
    """Allocate once. Later poses only replace positions and painted creases."""
    width = len(rings[0])
    points = [v for ring in rings for v in ring]
    if name in parts:
        mesh = parts[name]
        mesh.vertices.foreach_set("co", [x for p in points for x in p])
        if crease:
            mesh.attributes["crease"].data.foreach_set("value", crease)
        mesh.update()
        return
    faces = []
    for i in range(len(rings)-1):
        for j in range(width):
            a, b = i*width+j, i*width+(j+1)%width
            faces.append((a, b, b+width, a+width))
    if cap:
        faces.extend((tuple(reversed(range(width))), tuple(range(len(points)-width, len(points)))))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    if crease:
        mesh.attributes.new("crease", "FLOAT", "POINT").data.foreach_set("value", crease)
    mesh.materials.append(mats[mat])
    mesh.polygons.foreach_set("use_smooth", [True]*len(faces))
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent or root
    parts[name] = mesh


def spline(nodes, steps):
    path = [nodes[0], *nodes, nodes[-1]]
    for i in range(len(nodes)-1):
        for j in range(steps):
            t = j/steps
            yield tuple(b + .5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)+d-a)))
                        for a, b, c, d in zip(*path[i:i+4]))
    yield nodes[-1]


def frames(nodes, steps, axis):
    """Cross sections normal to the tangent, with a consistent lateral axis."""
    samples = list(spline(nodes, steps))
    line = [V(p[:3]) for p in samples]
    for i, p in enumerate(line):
        tangent = (line[min(i+1, len(line)-1)]-line[max(i-1, 0)]).normalized()
        up = tangent.cross(V(axis)).normalized()
        side = up.cross(tangent)
        yield p, side, up, samples[i][3:]


def tube(name, nodes, mat='hide', axis=(0, 1, 0), n=12, steps=4, parent=None):
    rings = []
    for p, y, z, r in frames(nodes, steps, axis):
        rings.append([p + y*(r[0]*cos(tau*j/n)) + z*(r[-1]*sin(tau*j/n)) for j in range(n)])
    surface(name, rings, mat, parent=parent)


def spine(rear, strike, sway, breath):
    return [
        (-19.11, 2.48+sway*3, 1.59, .045), (-19.44, .42+sway*2.64, 4.43, .89),
        (-17.35, -.74+sway*1.4, 7.3, 1.52), (-13.85, -sway, 5.79, 2.19),
        (-10, -sway, 3.55, 3.07), (-6, 0, 3.34, 3.41), (-2, 0, 3.37, 3.52),
        (1+rear-strike, 0, 6, 3.06),
        (1+rear*1.3-strike*2.5, 0, 10+rear, 2.94+breath*.1),
        (1-rear*2-strike*2, 0, 14+rear*2+breath*.4, 3.03),
        (3-rear*4-strike*1.3, 0, 17.6+rear*4+breath*.85, 3.19),
        (6.5-rear*4, 0, 18.5+rear*6+breath, 3.36),
        (9.45-rear*4+strike, 0, 17.5+rear*7+breath, 3.06),
        (10.98-rear*3.45+strike, 0, 15.6+rear*7.5+breath, 3.0)]


def back(nodes):
    # Carry stripes and folds with the spine. Ventral scutes have raised,
    # overlapping leading edges and narrow furrows on the trailing side.
    trail = list(frames(nodes, 14, (0, 1, 0)))
    skin, stripes, belly, folds = [], [], [], []
    for i, (p, y, z, (r,)) in enumerate(trail):
        t = i/14
        ring = []
        for j in range(48):
            a = tau*j/48
            phase = tau*(t*1.87+.082*cos(a*3+t*2)+.08*sin(a*6-t*3))
            band = max(0, cos(phase))**.66
            seam = max(0, cos(phase-.85))**8
            delta = .025*sin(phase)-.024*seam+.023*sin(a*8+t)
            ring.append(p + (y*cos(a)+z*sin(a))*r*(1+delta))
            stripes.append(.66*band+.23*seam+.1*max(0, sin(2*phase))**4)
        skin.append(ring)
        if i < 9 or i > 170:
            continue
        ring = []
        for j in range(23):
            a = (j-11)/11
            phase = tau*(t*1.92+.09*a*a)
            valley = (.5+.5*cos(phase))**5
            angle = a*min(.94, max(.22, (t-2)*.41))
            h = 1.103-.054*valley-.165*a**10-.19*max(0, min(1, 3.8-t))
            ring.append(p+(y*sin(angle)-z*cos(angle))*r*h)
            folds.append(.84*valley+.19*a**6)
        belly.append(ring)
    surface("Tiger bands", skin, 'hide', stripes)
    surface("Belly shields", belly, 'belly', folds)

    # Fin grows from a broad fleshy foot to a swept, fluted knife edge.
    sail, grooves = [], []
    for i in range(108, 176):
        p, y, z, (r,) = trail[i]
        t = (i-108)/67
        h = 3.08*sin(pi*t)**.74*(.77+.4*t)
        tangent = y.cross(z)
        ring = []
        for j in range(32):
            a = tau*j/32
            v = (1+sin(a))*.5
            wave = tau*(9*t+.26*v)
            groove = (.5+.5*cos(wave))**5
            thick = 1.24*cos(a)*(1.2-v)*(.96-.21*groove)*(.2+.8*sin(pi*t)**.5)
            height = r-.58+(h+.48)*v*(1-.14*groove)
            ring.append(p+y*thick+z*height-tangent*(v*v*h*.84))
            grooves.append(.68*groove+.22*(1-v))
        sail.append(ring)
    surface("Sail", sail, "fin", grooves)


def head(base, tilt, gape, blink, twitch):
    skull.location = base
    skull.rotation_euler.y = tilt
    skull.scale = (.99, 1, .945)

    def form(name, points, mat='face', axis=(0, 1, 0)):
        tube(name, points, mat, axis, n=16, parent=skull)

    form('Crown', [(-3.8, 0, 1.6, 1.2), (-1.7, 0, .85, 3.71, 2.48), (.5, 0, .3, 4.45, 3.17),
                  (2.75, 0, .16, 3.86, 2.28), (4.1, 0, -.25, 2.95, 1.55), (4.65, 0, -.65, 1, .7)])

    # A recessed, flared mouth. The lower half rotates out from the hinge.
    def rim(a):
        s, c = sin(a), cos(a)
        return V((3.92+1.47*s-2.05*c*c, 3.64*c, -4.29+3.28*s+gape*min(0, s)))

    for label, mat in [('Gums', 'face'), ('Maw', 'gullet')]:
        rings = []
        for depth, scale in [(-3, .001), (-2.7, .59), (-1.65, .9), (-.82, 1), (-.22, 1.01), (0, 1)]:
            if label == 'Gums':
                depth -= .19
                scale *= 1.09
            rings.append([V((3.1+depth, 0, -3.72))+(rim(tau*j/48)-V((3.1, 0, -3.72)))*scale
                          for j in range(48)])
        if label == 'Maw':
            rings.reverse()
        # Leave the opening uncapped.
        surface(label, rings, mat, parent=skull, cap=False)
        if label == 'Maw' and 'ember' not in parts[label].attributes:
            field = parts[label].attributes.new('ember', 'FLOAT', 'POINT')
            field.data.foreach_set('value', [v for v in (0, .12, .28, .56, .86, 1) for _ in range(48)])
    arc = [(*rim(tau*j/48), .51+.23*max(0, sin(tau*j/48))) for j in range(49)]
    tube('Lip', arc, 'lip', axis=(1, 0, 0), steps=2, parent=skull)
    form('Tongue', [(1.15, 0, -4.85, .39), (1.74, 0, -5.89-gape*.64, 1.03, .38),
                   (2.15, 0, -6.44-gape*.88, .81, .35), (2.79, 0, -6.96-gape, .18, .09)], 'tongue')

    for s in [-1, 1]:
        def side(name, points, mat='face', axis=(0, 1, 0)):
            form(name+str(s), [(x, s*y, z, *r) for x, y, z, *r in points], mat, axis)

        side('Cheek', [(-2, 2.4, .53, 1.02), (-.12, 3.65, -.42, 1.16),
                      (1.5, 3.76, -1.6, .83), (2.54, 3.86, -2.84, .63)])
        side('Fold', [(-1, 3.55, .32, .09), (.42, 4.47, -.54, .34),
                     (1.7, 4.22, -1.38, .4), (2.47, 4.02, -2.14, .1)], 'arm')
        # Flatten the eye into its oblique socket. The ridge above it
        # overhangs the inside corner, leaving the side of the iris exposed.
        normal = V((.73, s*.68, 0))
        across = V((-.68, s*.73, 0))
        up = V((0, 0, 1))
        center = V((3.48, s*2.65, .36))
        for label, mat, x, w, h, d in [('Orbit', 'socket', 0, 1.91, 1.44, .7),
                                  ('Iris', 'eye', .42, 1.18, .89, .56),
                                  ('Slit', 'pupil', .91, .2, .74, .095)]:
            rings = []
            for i in range(13):
                angle = pi*(i+.01)/12.02
                ring = []
                for j in range(24):
                    a = tau*j/24
                    v = cos(a)*sin(angle)
                    z = h*sin(a)*sin(angle)+.39*v
                    if label != 'Orbit':
                        z *= blink
                    ring.append(center + normal*(x-d*cos(angle)) + across*w*v + up*z)
                rings.append(ring[::s])
            surface(label+str(s), rings, mat, parent=skull)
        side('Lid', [(4.41, 1.26, .14, .18), (4.24, 2.49, -.49, .28),
                    (3.41, 3.58, -.52, .34), (2.66, 4.04, .13, .31), (2.5, 3.97, 1.24, .13)], 'arm')
        side('Brow', [(-1, 2.4, 2, .37), (.7, 3.45, 1.92, .82), (2.59, 3.78, 1.84, .9),
                     (3.74, 2.68, 1.66, .86), (4.57, 1.06, .97, .91), (4.56, .32, .52, .49)])
        side('Brow fold', [(-.45, 1.57, 1.58, .17), (1, 1.91, 2.51, .51),
                          (3, 1.52, 2.22, .47), (4.46, .56, 1.15, .15)], 'arm')
        side('Jowl', [(1.44, 3.17, -2.36, .86), (2, 3.78, -3.05, .97), (2.53, 4.12, -3.42, .84)])
        side('Tusk', [(2.33, 3.97, -3.42, .79), (2.99, 4.79, -3.49, .84),
                     (3.35, 5.51, -4.03, .65), (3.44, 5.88, -4.86, .38),
                     (3.21, 5.81, -5.6, .03)], 'ivory', (1, 0, 0))
        for k, a in enumerate([.44, .87, 1.32]):
            x, y, z = rim(a)
            length = [1.08, 1.48, 2.21][k]
            side('Fang'+str(k), [(x-.04, y, z, .51), (x+.12, y*.96, z-.69, .45),
                                 (x-.09, y*.82, z-length, .022)], 'ivory')
        for k, a in enumerate([-.44, -.92]):
            x, y, z = rim(a)
            side('Tooth'+str(k), [(x, y, z, .4), (x+.32, y*.9, z+.45, .31),
                                  (x+.63, y*.69, z+.88, .03)], 'ivory')
        side('Barbel', [(1.94, 3.54, -4.35, .24), (2.94, 4.24, -5.92, .19),
                       (4.01, 5.52, -7.12, .155), (4.51, 6.94, -6.57+twitch*s, .123),
                       (4.9, 7.37, -4.14+twitch*s, .095), (5.16, 7.14, -2.04+twitch*s, .078),
                       (5.07, 6.37, -1.64+twitch*s, .034)], 'whisker', (1, 0, 0))


def arm(s, nodes, reach, lift, brace):
    x, _, z, _ = nodes[8]
    u = 8.12 + reach

    def limb(name, points, mat='arm'):
        tube(name+str(s), [(a, s*b, c, *r) for a, b, c, *r in points], mat)
    elbow = x+.82+reach*.49-.7*brace
    wrist = 2.58+lift
    e = 4.51+lift*.35-.13*reach-1.08*brace
    # Keep the biceps and forearm on the same sweep through the elbow.
    # Its outer fold stays rounded even when the arm draws fully back.
    span = u-elbow
    limb('Arm', [(x-.33, 1.91, z+.44, .62),
                (x-.17, 2.98, z-.31, 1.34),
                (x+.05, 3.68, z-1.4, 1.23),
                (x+.16, 4.14, z-2.51, 1.05),
                (elbow-.17, 4.7, e+1.05, .91),
                (elbow+.27, 4.94, e+.12, .87),
                (elbow+span*.25, 5.07, .73*e+.27*wrist, .89),
                (elbow+span*.51, 5.23, .44*e+.56*wrist, 1.02),
                (u-.56, 5.3, wrist+.12, .72),
                (u+.02, 5.3, wrist, .46)])
    limb('Tendon', [(elbow+.15, 5.27, e+.41, .19),
                   (elbow+span*.34, 5.86, .68*e+.32*wrist, .32),
                   (elbow+span*.61, 5.92, .43*e+.57*wrist, .24),
                   (u-.45, 5.62, wrist+.17, .13)])
    # Broad palm fans into the three separate knuckles.
    palm = []
    for dx, dz, rx, ry in spline([(-.12, .78, .16, .17), (-.03, .47, .61, .77),
                               (.23, -.25, .84, .95), (.78, -.95, .88, 1.75),
                               (1.13, -1.38, .64, 1.7), (1.22, -1.56, .26, .68)], 4):
        palm.append([V((u+dx+rx*cos(a*tau/16), s*5.3-ry*sin(a*tau/16), wrist+dz))
                     for a in range(16)])
    surface('Palm'+str(s), palm, 'arm')
    for j in [-1, 0, 1]:
        y = 5.3+j*1.91
        tip = u+2.01-.4*abs(j)
        limb('Digit'+str(j), [(u-.05, 5.3+j*.36, wrist+.26, .36),
                             (u+.56, 5.3+j*.89, wrist-.35, .57),
                             (tip-.46, y-.26*j, 1.68+lift, .58),
                             (tip, y, 1.43+lift, .69), (tip+.49, y, 1.31+lift, .46)])
        limb('Claw'+str(j), [(tip+.22, y, 1.46+lift, .4), (tip+.79, y+j*.27, 1.35+lift, .49),
                            (tip+1.22, y+j*.56, .83+lift, .34), (tip+1.41, y+j*.73, lift+.01, .035)], 'ivory')


def camera_pose():
    # Track the painted change of perspective. The far view sits higher
    # over the cast shadow, and the rearing neck foreshortens head-on.
    def bind(obj, prop, expression, rearing=False, axis=2):
        driver = obj.driver_add(prop, axis).driver

        def variable(name, target, key):
            v = driver.variables.new()
            v.name = name
            v.type = 'SINGLE_PROP'
            v.targets[0].id = target
            v.targets[0].data_path = key

        variable('turn', root.parent, 'rotation_euler[2]')
        if rearing:
            variable('rear', root, '["rear"]')
        driver.expression = expression

    bind(root, 'rotation_euler', '-.12*cos(turn)*(1-max(0,sin(turn))*1.46)')
    bind(skull, 'rotation_euler', '-cos(turn)*(.363+.58*max(0,sin(turn)))')
    bind(root, 'rotation_euler', '-.046*max(0,sin(turn))', axis=1)
    bind(root, 'location', '0.37*max(0,sin(turn))**1.1')
    bind(root, 'scale', '.1*(.935+.025*rear-.18*rear*max(0,-sin(turn))**2-.075*rear*max(0,sin(turn)))', True)


def pose(row_name, phase):
    t = phase*tau
    rear = strike = sway = breath = twitch = lean = pitch = gape = glow = 0
    blink = 1
    if row_name == 'attack':
        f = round(phase*5)
        rear = [.46, 1, 0, 0, .04][f]
        strike = [0, 0, 1, .67, 0][f]
        gape = [-1, .29, 1.32, .49, 0][f]
        glow = [0, .019, .9, .009, 0][f]
        sway = [.18, .33, -.25, -.17, .09][f]
        pitch = [-.12, -.22, .03, .11, 0][f]
        twitch = [.32, .71, -.79, -.41, .22][f]
    elif row_name == 'walk':
        sway = .92*cos(t+.48)
        breath = .7*sin(t*2+.48)
        lean = .61*sin(t)
        twitch = .84*cos(t)
        pitch = .057*sin(t*2-.6)
        gape = .23*cos(t*2)
    else:
        breath = .78*sin(t)
        lean = .43*sin(t)
        sway = .42*sin(t)
        twitch = .82*sin(t)+.4*sin(2*t)
        gape = .28*sin(t)-.44*sin(t)**4
        pitch = .07*sin(t)+.035*sin(2*t)
        blink = [1, 1, 1, .88, .048, .83, 1, 1][round(phase*8)%8]

    root['rear'] = float(rear)
    if not parts:
        camera_pose()
    root.update_tag()
    heat.default_value = glow
    nodes = spine(rear, strike, sway, breath)
    for i, (x, y, z, r) in enumerate(nodes):
        upper = max(0, i-8)/5
        y += lean*upper
        if i <= 4 and row_name == 'walk':
            y += .68*sin(t-.65*i)
            z += .54*cos(t-.79*i)
        x += strike*(.52*upper-.98*sin(pi*upper))
        z -= strike*(.91*upper+1.46*sin(pi*upper))
        nodes[i] = x, y, z, r
    back(nodes)
    head(V(nodes[-1][:3]), -.28+pitch, gape, blink, twitch)
    for s in [-1, 1]:
        reach = -.92*strike-.54*rear
        lift = 0
        if row_name == 'walk':
            # Plant forward, drag for three beats, then lift and reach.
            step = (round(phase*6)+(0 if s == -1 else 3))%6
            reach = [-4.12, -3.04, -1.05, 3.64, 1.81, .04][step]
            lift = [0, 3.13, 2.13, .86, 0, 0][step]
        arm(s, nodes, reach, lift, strike+rear*.4)
