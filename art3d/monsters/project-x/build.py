"""Project X. Dimensions in battle pixels, Z up, +X forward."""
from math import sin, cos, pi, tau, sqrt, radians

import bpy
from mathutils import Vector as V, Matrix
import paint

Z = V((0, 0, 1))
X = V((1, 0, 0))
Y = V((0, 1, 0))
materials = {}
objects = {}
geometry = {}


def radial(a):
    return V((cos(a), sin(a), 0))


def linear(code):
    return tuple(((v / 255 + .055) / 1.055)**2.4 for v in bytes.fromhex(code))


def palette():
    # Portrait samples, with expanded highlights to survive the reduction.
    for key, colors in {
        'bulb': '69c219 376b09 0b2905',
        'bud': 'c6fa37 71a31a 1d480b',
        'arm': 'ac70ff 602bab 200e46',
        'sole': 'fae472 b09b49 624b21',
        'vine': 'b5c623 697419 2a3007',
        'thorn': 'f5e9b1 ccb16b 685327',
        'white': 'fffef5 f5e6ca a57d67',
        'cuff': 'ffbbb0 ce5049 6c2124',
        'leaf': 'b7e05e 619233 223917',
    }.items():
        materials[key] = paint.skin(key, *map(linear, colors.split()), mottling=.10,
                                    crease=.76, crease_color=linear('140d26'))
        # Dry-brush a smaller patch of light over the broad wash.
        tree = materials[key].node_tree
        shader = tree.nodes['Principled BSDF']
        node, mix = paint._brushes(tree)
        normal = node('NewGeometry', {}, 'Normal')
        facing = node('VectorMath', {0: normal, 1: (-.44,-.65,.62)},
                      'Value', operation='DOT_PRODUCT')
        dab = node('MapRange', {'Value': facing, 'From Min': .895, 'From Max': 1,
                                'To Max': .94 if key == 'white' else .115})
        color = shader.inputs['Emission Color'].links[0].from_socket
        glaze = mix(color, (1,.91,.69,1), dab, 'ADD')
        if key in ('arm', 'bud', 'vine'):
            fleck = node('MapRange', {'Value': facing, 'From Min': .976, 'From Max': 1,
                                      'To Max': .30})
            glaze = mix(glaze, (1,.96,.84,1), fleck, 'ADD')
        tree.links.new(glaze, shader.inputs['Emission Color'])
    for key, color in [('iris', None), ('glint', (1, 1, 1, 1))]:
        mat = bpy.data.materials.new(key)
        tree = mat.node_tree
        shader = tree.nodes['Principled BSDF']
        shader.inputs['Base Color'].default_value = (0, 0, 0, 1)
        shader.inputs['Specular IOR Level'].default_value = .015
        shader.inputs['Emission Strength'].default_value = 1.6 if color else 1
        if color:
            shader.inputs['Emission Color'].default_value = color
        else:
            field = tree.nodes.new('ShaderNodeAttribute')
            field.attribute_name = 'pigment'
            tree.links.new(field.outputs['Color'], shader.inputs['Emission Color'])
        materials[key] = mat


def surface(key, rings, recess=None):
    """Join transverse sections into a smooth skin. Batch by material per pose."""
    points, faces, folds = geometry.setdefault(key, ([], [], []))
    n = len(rings[0])
    for j, ring in enumerate(rings):
        i = len(points)
        points.extend(ring)
        folds.extend([recess[j] if recess else 0]*n)
        if j:
            for k in range(n):
                a, b = i+k, i+(k+1)%n
                faces.append((a-n, b-n, b, a))


def flush():
    for key, obj in objects.items():
        obj.hide_render = key not in geometry
    for key, (points, faces, folds) in geometry.items():
        if key not in objects:
            mesh = bpy.data.meshes.new(key)
            obj = bpy.data.objects.new(key, mesh)
            obj.parent = gaze if key in ('iris', 'glint') else root
            bpy.context.collection.objects.link(obj)
            mesh.materials.append(materials[key])
            objects[key] = obj
        mesh = objects[key].data
        for name in ('crease', 'pigment'):
            if name in mesh.attributes:
                mesh.attributes.remove(mesh.attributes[name])
        mesh.clear_geometry()
        mesh.from_pydata(points, [], faces, shade_flat=False)
        if key == 'iris':
            field = mesh.attributes.new('pigment', 'FLOAT_COLOR', 'POINT')
            field.data.foreach_set('color', pigment)
        elif any(folds):
            field = mesh.attributes.new('crease', 'FLOAT', 'POINT')
            field.data.foreach_set('value', folds)
        mesh.update()


def lathe(key, center, axis, profile, n=16):
    u = axis.orthogonal().normalized()
    v = axis.cross(u)
    rim = [u*cos(tau*i/n) + v*sin(tau*i/n) for i in range(n)]
    surface(key, [[center + axis*z + p*r for p in rim] for r, z in profile])


def oval(key, center, radius, depth, axis=Z, n=16):
    angles = [pi*(j/n*2-.5) for j in range(n//2+1)]
    lathe(key, center, axis, [(radius*cos(a), depth*sin(a)) for a in angles], n)


def tube(key, path, size, steps=24, n=16, up=Z):
    centers = [path(i/steps) for i in range(steps+1)]
    rows = []
    for i, p in enumerate(centers):
        t = i/steps
        d = (centers[min(steps,i+1)] - centers[max(0,i-1)]).normalized()
        u = up.cross(d).normalized()
        v = d.cross(u)
        rows.append([p + (u*cos(tau*j/n)+v*sin(tau*j/n))*size(t) for j in range(n)])
    surface(key, rows)


def build():
    global root, gaze
    root = bpy.data.objects.new('Project X', None)
    root.scale = (1/16,)*3
    bpy.context.collection.objects.link(root)
    gaze = bpy.data.objects.new('Gaze', None)
    bpy.context.collection.objects.link(gaze)
    gaze.parent = root
    # Preserve the profile read of the iris as the body turns away.
    driver = gaze.driver_add('rotation_euler', 2).driver
    var = driver.variables.new()
    var.name = 'yaw'
    var.type = 'TRANSFORMS'
    var.targets[0].id = root
    var.targets[0].transform_type = 'ROT_Z'
    driver.expression = '-.72*cos(yaw)*(1+.90*sin(yaw))'
    palette()
    return root


pigment = []


def eyeball(eye, blink):
    gaze.location = eye
    gaze.rotation_euler.y = radians(-16)
    # At the blink apex two rounded lids meet along a recessed curved fold.
    if blink:
        rings, groove = [], []
        for j in range(-24, 25):
            h = pi*j/48
            pinch = max(0, 1-abs(j)*.56)
            r = 4.09 + .18*max(0, 1-abs(abs(j)-2)*.4) - .25*pinch
            rings.append([eye + radial(i*pi/32)*r*cos(h)
                          + Z*(3.35*sin(h)-.32*cos(h)**2) for i in range(64)])
            groove.append(pinch)
        surface('leaf', rings, groove)
        return
    oval('white', eye, 4.06, 4.06, n=64)
    # A convex iris with a burnt umber limbus, radial amber fibres and inky pupil.
    rings = []
    pigment.clear()
    for r, code in [(2.69, '92471e'), (2.6, '501502'), (2.42, '762202'),
                    (2.28, 'dc5302'), (1.82, 'ff8811'), (1.32, 'ffad17'),
                    (1.20, 'ed630b'), (1.13, '170617'), (.99, '080311'), (0, '05020e')]:
        row = []
        for j in range(128):
            a = tau*j/128
            fibre = .2*sin(39*a+r) + .12*cos(18*a-r) + .1*sin(55*a)
            light = (1 - .36*sin(a) + fibre) if r > 1.15 else 1
            pigment.extend([*(x*light for x in linear(code)), 1])
            row.append(V((sqrt(4.34**2-r*r)-.19, cos(a)*r, sin(a)*r)))
        rings.append(row)
    surface('iris', rings)
    oval('glint', V((3.94, -.87, 1.02)), .57, .18, V((4,-1,1)).normalized())
    oval('glint', V((3.82, -1.59, .22)), .19, .09, V((4,-1,0)).normalized())


def crown(eye, flick):
    cuff = eye - Z*4.28
    oval('cuff', cuff, 2.17, .89, n=32)
    for i in range(6):
        a = tau*i/6+pi/6
        out = radial(a)
        side = Z.cross(out)
        oval('cuff', cuff + out*1.51, 1.21, .89, (Z+out*.29).normalized())
        rings = []
        for j in range(25):
            t = j/24
            p = cuff + out*(2+6.7*t) + side*(.85*sin(t*pi))
            p += Z*(.40 + t*.6 + (3.7+.65*(-1)**i+flick)*t**3)
            w = (1-t)**.78*(1.0+.4*sin(pi*t))
            ring = []
            for k in range(16):
                u = tau*k/16
                ring.append(p + side*(w*cos(u)) + Z*w*(.36*sin(u)+.30*abs(cos(u))))
            rings.append(ring)
        surface('leaf', [[cuff + out*1.5]*16] + rings)


def stalk(center, axis, eye, bend):
    base = center + axis*4.6
    tip = eye - Z*4.22

    def spline(t):
        return base.lerp(tip, t) + X*(bend*sin(pi*t))

    def spoke(t, a):
        d = (spline(t+.01)-spline(t-.01)).normalized()
        return Y.cross(d).normalized()*cos(a) + Y*sin(a)

    tube('vine', spline, lambda t:1.04 + .45*(1-t)**5, up=Y)
    for i in range(5):
        def vine(t):
            return spline(t) + spoke(t, i*tau/5 + 2.55*t)*(1.07 + .57*(1-t)**7 - .36*t**6)

        tube('vine', vine, lambda t:.67 + .18*(1-t)**6, up=Y)
        for j in range(3):
            t = .21 + .26*j + .09*(i%2)
            direction = spoke(t, i*tau/5 + 2.55*t)
            pos = vine(t) + direction*.29
            tube('thorn', lambda f:pos+direction*(1.73*f)-axis*(.62*f*(1-f)+.27*f),
                 lambda f:.68*(1-f)**1.42, steps=10, n=12)


def bulb(center, tilt, radius, depth):
    axis = tilt@Z
    rings, wash = [], []
    for j in range(33):
        h = pi*(j/32-.5)
        rings.append([center + axis*depth*sin(h)
                      + tilt@radial(i*pi/32)*radius*cos(h)*(1+.012*sin(i*pi*3/16))
                      for i in range(64)])
        wash.append(.54*max(0,.64-sin(h)))
    surface('bulb', rings, wash)
    for i in range(6):
        out = tilt@radial((i+.5)*pi/3)
        p = center + out*(radius-1.31) - axis*1.1
        lip = [(3.58,-.8), (3.43,.0), (3.29,.68), (3.06,1.17), (2.78,1.36),
               (2.53,1.16), (2.38,.81), (2.25,-.23)]
        u = axis.cross(out)
        rows = []
        for r, h in lip:
            rows.append([p + out*h + (axis*sin(a*pi/24)+u*cos(a*pi/24))
                         *r*(1+.04*cos(a*pi/2)) for a in range(48)])
        surface('bulb', rows, [0,.12,.2,.1,.06,.32,.6,.7])
    # The large warts fall between adjacent arm sockets.
    for i in range(6):
        for da, h, r in [(0, .05, 1.09), (.06, -.43, .69), (.29, .56, .86),
                         (-.13, .51, .56), (.56, .65, .54), (-.24, .85, .83),
                         (.19, .93, .47)]:
            out = tilt@radial(i*pi/3+da)
            p = center + out*radius*cos(h) + axis*depth*sin(h)
            normal = (out*cos(h)/radius + axis*sin(h)/depth).normalized()
            oval('bud', p-normal*.15, r, r*.92, normal)
    for i in range(16):
        out = tilt@radial(tau*i/16)
        oval('bud', center+axis*(depth-.61)+out*3.12, .74, .86, axis, 12)


def tentacle(path, side, sign, width):
    # Keep the row of suction cups on the inside of the turn.
    def frame(t):
        d = (path(t+.001)-path(t-.001)).normalized()
        d = side.cross(Z).lerp(d, .31+.69*t**1.5).normalized()
        v = d.cross(side).normalized()
        u = v.cross(d)
        twist = sign*(.12+.56*sin(pi*t))
        return u*cos(twist)+v*sin(twist), v*cos(twist)-u*sin(twist)

    def size(t):
        return width*(1-t)**.74*(1-.18*(1-t)**12)+.14

    rings, sole, folds = [], [], []
    for j in range(91):
        t = 1 - (1-j/90)**1.09
        p = path(t)
        u, v = frame(t)
        groove = (.5+.5*cos(tau*j/10))**2
        radius = size(t)*(1.045-.15*groove)
        folds.append(.57*groove + .43*(1-t)**4)
        rings.append([p + radius*(u*cos(k*pi/12)+v*sin(k*pi/12)) for k in range(24)])
        sole.append([p + radius*(u*.63*cos(k*pi/8)+v*(.37*sin(k*pi/8)-.70))
                     for k in range(16)])
    rings.append([path(1)]*24)
    surface('arm', rings, folds+[0])
    surface('sole', sole, folds)
    # On the inside of a bend the sole is shorter than the centre line.
    # Size each cup against the space left at the rim by its two neighbours.
    cups = []
    for j in range(7):
        t = 1 - (1-(j+1.5)/9)**1.09
        u, v = frame(t)
        p = path(t) - v*size(t)*1.03
        s = min(.85, size(t)*.50)
        cups.append((p, v, s))
    rims = [p - v*(.37*s) for p, v, s in cups]
    for i, (p, v, s) in enumerate(cups):
        gap = min((rims[i]-rims[j]).length for j in (i-1, i+1) if 0 <= j < len(cups))
        s = min(s, .46*gap)
        profile = [(.74,-.22), (1,.25), (.93,.49), (.67,.57), (.46,.38), (.44,.13), (0,.10)]
        lathe('sole', p, -v, [(r*s,h*s) for r,h in profile])


def pose(row_name, phase):
    geometry.clear()
    angle = tau*phase
    hit = round(5*phase) if row_name == 'attack' else -1
    walk = row_name == 'walk'
    idle = row_name == 'idle'
    breath = sin(angle) if idle else 0
    sway = breath**3
    bob = .94*sin(2*angle) if walk else .48*breath
    z, pitch, reach, height, span = 10, 0, 0, 17.5, 1
    if hit >= 0:
        # Bulb height and pitch, eye offset and rise, arm extension. Hit on index 2.
        z, pitch, reach, height, span = [
            (8.8, -9, -5.2, 15.4, .61),
            (9.2, -20, -5, 22.2, .73),
            (11.6, 19, 9.8, 17.0, 1.01),
            (10.6, 26, 13.6, 15, 1.09),
            (10, 4, 1, 17.6, 1.06)
        ][hit]
    if walk:
        pitch = 4.5*cos(2*angle)
        reach = 1.1 + 1.15*cos(2*angle-.9)
        height += .52*sin(2*angle-.85)
    center = Z*(z + bob) + Y*(.52*sin(angle) if walk else .48*sway)
    # The eye hesitates, leans to one side, blinks and perks back up.
    glance = (0, .24, 1, .75, 0, -.34, -.2, -.06)[round(phase*8)] if idle else 0
    squash = (.80, .94, 1.06, 1.01, .96)[hit] if hit >= 0 else 1+.047*bob
    tilt = Matrix.Rotation(radians(pitch), 3, 'Y')
    bulb(center, tilt, 8.18/sqrt(squash), 5.95*squash)
    eye = center + X*(reach+.8*breath) + Z*(height+.68*breath)
    eye += Y*(-1.45*glance - (.8*cos(angle) if walk else 0))
    stalk(center, tilt@Z, eye, 1.94 if hit == 1 else -.31+.48*breath)
    crown(eye, .8*glance)
    eyeball(eye, idle and phase == .5)
    for i in range(6):
        a = radians(30 + i*60)
        out, side = radial(a), radial(a+pi/2)
        sign = (-1)**i
        start = center + tilt@(out*(7 / sqrt(squash))-Z*1.1)

        def path(t):
            drift = (-.78, 2.9, -.72, -.13, -.72, -.18)[i]
            ripple = angle if walk else .33*breath
            wave = sin(6.65*t + drift - ripple)*t
            r = 7+(12.55 if i not in (1,4) else 10.7)*span*t
            if walk:
                r -= 4.8*(max(0,cos(2*angle-2.1)))**2*t**2
            y = (2.15,-5.9,-4.75,-2.65,3.4,-.58)[i]*t*t
            if idle:
                y += .96*t*t*sin(angle+i*pi/3)
            elif walk:
                y += 1.7*sign*t*t*sin(angle)
            lift = (0, 3.55, 3.55, 2.5, 0, 0)[i]
            h = 9 + (lift-1.7)*t + 3.45*wave + .4*t**6
            if hit == 0:
                r += 2.05*sin(pi*t) - 1.4*t**5
                y = sign*5.2*t*t
                h = 8.4 - 2*t + .78*wave + 1.4*t**5
            if hit in (2, 3):
                h = 9 + t*(2.05-6.15*cos(a)) + 1.5*wave + .8*t**6 + 2.0*sin(a)*t
                y *= .67
                if i in (2, 3):
                    h -= (3.8 if i == 3 else 2.5)*t*t
                if i in (1, 4):
                    h += 1.85*t
                r += .65*sin(pi*t)
            if hit == 1:
                h = 9 - 2.5*sin(pi*t) + (10.2+sign*3.2)*t*t + 1.3*wave
                r += 3.4*sin(pi*t) - 3.55*t**7
                y = (4.9 if i in (1,4) else 3.4)*sign*t*t
                h += (0, 0, 2, 2, -1.6, 0)[i]*t
                h += 1.2*sin(2*pi*t) - 4.6*t**12
            # Ease through the low point to keep the tips inside the cell.
            floor = 5.88
            p = r*out + y*side + Z*(floor + .5*(h-floor+sqrt((h-floor)**2+.55)))
            if walk:
                p += X*(sign*1.65*cos(angle)*t)
            return p + (start - (7*out+Z*9))*(1-t)**2

        tentacle(path, side, sign, 3.11 if hit in (1, 2) else 2.87)

    flush()
