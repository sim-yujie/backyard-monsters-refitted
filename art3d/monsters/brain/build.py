"""C9. Dimensions are in nominal battle pixels before scaling the root."""

from math import cos, sin, pi, tau, radians, sqrt
import bpy
from mathutils import Vector as V
import paint


def link(parent, name, pos=(0, 0, 0), data=None):
    ob = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent
    ob.location = pos
    return ob


def surface(parent, mat, verts, faces, crease=None):
    mesh = bpy.data.meshes.new(mat.name)
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(mat)
    mesh.polygons.foreach_set('use_smooth', [True]*len(faces))
    if crease:
        mesh.attributes.new('crease', 'FLOAT', 'POINT').data.foreach_set('value', crease)
    return link(parent, mat.name, data=mesh)


def rings(n, m):
    return [(i*n+j, i*n+(j+1)%n, (i+1)*n+(j+1)%n, (i+1)*n+j)
            for i in range(m-1) for j in range(n)]


def oval(parent, mat, pos, scale, tilt=0, roll=0):
    n = 24
    verts = []
    for i in range(17):
        a = pi*(i/16-.5)
        for j in range(n):
            b = tau*j/n
            verts.append((cos(a)*cos(b), cos(a)*sin(b), sin(a)))
    ob = surface(parent, mat, verts, rings(n, 17))
    ob.scale = scale
    ob.location = pos
    ob.rotation_euler = (radians(roll), radians(tilt), 0)
    return ob


def interpolate(keys, steps):
    pts = [V(k) for k in keys]
    for i in range(len(pts)-1):
        b, c = pts[i:i+2]
        u = (c-pts[max(i-1, 0)])*.5
        v = (pts[min(i+2, len(pts)-1)]-b)*.5
        for j in range(steps):
            t = j/steps
            yield b+(c-b)*(3-2*t)*t*t+(u*(1-t)-v*t)*t*(1-t)
    yield pts[-1]


def strand(parent, mat, keys, n=12, steps=4):
    path = list(interpolate(keys, steps))
    verts = []
    axis = None
    for i, p in enumerate(path):
        d = (path[min(len(path)-1, i+1)]-path[max(0, i-1)]).xyz.normalized()
        if axis is None:
            axis = d.orthogonal()
        side = d.cross(axis).normalized()
        axis = side.cross(d)
        for j in range(n):
            a = tau*j/n
            verts.append(p.xyz+max(.002, p.w)*(cos(a)*axis+sin(a)*side))
    faces = rings(n, len(path))
    faces.extend((tuple(reversed(range(n))), tuple(range(len(verts)-n, len(verts)))))
    return surface(parent, mat, verts, faces)


def wash(name, colors):
    def rgb(s):
        return tuple(((v/255+.055)/1.055)**2.4 for v in bytes.fromhex(s))
    mat = paint.skin(name, *(rgb(s) for s in colors.split()), mottling=.10)
    if name == 'Mask':
        # Bounce a little firelight onto the underside of the cheek and jaw.
        tree = mat.node_tree
        node, mix = paint._brushes(tree)
        normal = node('VectorTransform', {'Vector': node('NewGeometry', {}, 'Normal')},
                      vector_type='NORMAL', convert_from='WORLD', convert_to='OBJECT')
        rear = node('VectorMath', {0: normal, 1: (-.92, 0, -.39)}, 'Value', operation='DOT_PRODUCT')
        bounce = node('MapRange', {'Value': rear, 'From Min': .22, 'From Max': .88})
        socket = tree.nodes['Principled BSDF'].inputs['Emission Color']
        tree.links.new(mix(socket.links[0].from_socket, (.52, .093, .006, 1), bounce, 'ADD'), socket)
    if name in ('Cortex', 'Folds', 'Shell', 'Moss', 'Talon'):
        # A broken stroke of pale pigment on the ridges facing the key.
        tree = mat.node_tree
        node, mix = paint._brushes(tree)
        normal = node('NewGeometry', {}, 'Normal')
        key = (-.42, -.61, .673) if name in ('Cortex', 'Folds') else (-.42, -.77, .48)
        light = node('VectorMath', {0: normal, 1: key}, 'Value', operation='DOT_PRODUCT')
        stroke = node('MapRange', {'Value': light, 'From Min': .959, 'From Max': 1.0},
                    interpolation_type='SMOOTHSTEP')
        socket = tree.nodes['Principled BSDF'].inputs['Emission Color']
        pigment = socket.links[0].from_socket
        if name == 'Folds':
            highlight = (.55, .16, .45, 1)
        elif name == 'Cortex':
            dorsal = node('VectorMath', {0: normal, 1: (-.18, -.21, .96)}, 'Value', operation='DOT_PRODUCT')
            ao = node('AmbientOcclusion', {'Distance': .15}, 'AO', samples=4)
            stroke = node('Math', {0: stroke, 1: ao}, operation='MULTIPLY')
            glow = node('MapRange', {'Value': dorsal, 'From Min': .78, 'From Max': 1.0},
                        interpolation_type='SMOOTHSTEP')
            pigment = mix(pigment, (.088, .019, .099, 1), glow, 'ADD')
            highlight = (.8, .51, .81, 1)
        else:
            highlight = (.38, .28, .39, 1)
        tree.links.new(mix(pigment, highlight, stroke, 'ADD'), socket)
    return mat


# Unroll each half from the forehead (+u) over the crown to the nape (-u).
# v runs out from the central fissure and around the temple.
GYRI = [
    [(12.4, 1.6), (9.3, 1.42), (6, 1.91), (3.6, 1.51), (1.7, 1.78),
     (-1.1, 1.51), (-3.5, 1.94), (-6.7, 1.47), (-9.6, 1.44), (-11, 1.94),
     (-11.42, 3.29), (-10.38, 4.24), (-8, 4.06), (-6.6, 3.83)],
    [(13, 4.1), (10, 4.07), (7, 4.54), (4.3, 3.96), (2.6, 4.36),
     (1.15, 4.16), (.31, 5.1), (1.1, 6.48), (3.2, 6.86), (5.3, 6.24)],
    [(-4.32, 4.36), (-2.6, 4.14), (-2, 5.12), (-3.1, 6.29),
     (-6.4, 6.61), (-8.5, 6.17), (-10.65, 6.55), (-13, 6.31)]
]

# Across the temple use (x, z) instead, where the meridians converge.
TEMPORAL = [
    [(3.88, -2.2), (4.49, -.83), (4.65, .45), (3.65, .89),
     (2.67, .14), (1.4, -.72), (-.2, -.56), (-1.9, -.98), (-3.71, -.23)],
    [(-5.03, -1.8), (-3.73, -2.56), (-1.74, -2.91), (.2, -2.49), (1.91, -2.67)]
]


def dome_point(x, y, z):
    # Taper toward the forehead. The cleft and both banks bend together.
    p = V((7.62*x, 7.05*y*(1-.07*x), (4.76-.42*x)*z))
    p.y += .26*sin(.92*p.x+.38*p.z)
    return p


def project(u, v, s, temple):
    if temple:
        x, z = u/7.62, v/4.76
        y = sqrt(1-x*x-z*z)
    else:
        a = u*(.123+.0034*abs(u))
        b = v*(.132+.0026*abs(v))
        x, y, z = sin(a)*cos(b), sin(b), cos(a)*cos(b)
    y *= s
    normal = V((x/7.62, y/7.05, z/4.76)).normalized()
    return dome_point(x, y, z), normal


def cortex(parent, mat):
    crown = link(parent, 'Hemispheres', (-.65, 0, 0))
    crown.rotation_euler.y = radians(7)
    cleft = wash('Plum', '772c82 481351 23072e')
    # Sink the bed of the central groove below both banks.
    verts = []
    for i in range(41):
        b = pi*(i/40-.5)
        depth = 1-.2*max(0, 1-abs(sin(b))*6)**2
        for j in range(64):
            a = tau*j/64
            x, z = depth*cos(b)*sin(a), depth*cos(b)*cos(a)
            verts.append(dome_point(x, sin(b), z))
    surface(crown, cleft, verts, rings(64, 41))
    for s in (-1, 1):
        for k, keys in enumerate(GYRI+TEMPORAL):
            path = []
            length = 0
            previous = None
            for u, v in interpolate(keys, 10):
                center, normal = project(u, v, s, k >= len(GYRI))
                if previous is not None:
                    length += (center-previous).length
                previous = center
                wave = .96*length+1.8*k+.4*s
                center = center+normal*(.12+.19*sin(wave))
                radius = 1.23+.12*cos(1.4*wave)+.046*sin(2.67*wave)
                path.append((center, radius, normal))
            coil(crown, mat, path)


def coil(parent, mat, path):
    # Follow the dome normal so the plum wash stays on the buried flanks.
    n = 20
    verts, shadows = [], []
    for i, (p, radius, normal) in enumerate(path):
        # Average the tangent through the hairpins.
        d = (path[min(i+6, len(path)-1)][0]-path[max(i-6, 0)][0]).normalized()
        side = d.cross(normal).normalized()
        axis = side.cross(d)
        start = -6 if i == 0 else 0
        end = 6 if i == len(path)-1 else 0
        for j in range(start, end+1):
            a = pi*j/12
            center = p+radius*sin(a)*d
            for q in range(n):
                b = tau*q/n
                radial = cos(b)*axis+sin(b)*side
                verts.append(center+radius*cos(a)*radial)
                shadows.append(max(0, .66-cos(a)*cos(b)))
    ob = surface(parent, mat, verts, rings(n, len(verts)//n), shadows)
    soften = ob.modifiers.new('Round the turns', 'SMOOTH')
    soften.factor = .55
    soften.iterations = 3


def skull(body):
    global eyes, face, neck
    eyes = []
    neck = link(body, 'Neck', (6.1, 0, -1.54))
    face = link(neck, 'Howl', (2.24, 0, 0))
    face.scale = (1.33,)*3
    oval(face, red, (-.34, 0, -.29), (1.93, 3.82, 2.10))
    strand(face, purple, [(.85, 0, .16, .19), (1, 0, 1.12, .84), (.12, 0, 2.22, 1), (-1.1, 0, 2.4, .4)], 18)
    # Bell-shaped funnel with a high arched lower lip.
    for s in (-1, 1):
        strand(face, red, [(-.6, s*3.1, .15, .88), (.25, s*3, -1.12, .63),
                         (.67, s*1.64, -1.85, .53), (1.15, s*1.37, -3.7, .38),
                         (1.4, s*1.52, -5.05, .35), (1.48, s*1.37, -5.36, .05)])
        strand(face, amber, [(1.3, s*.36, -.32, .38), (.94, s*1.7, -1, .36),
                           (.44, s*2.79, -.96, .31), (.05, s*3.47, -.4, .08)])
        eye = link(face, 'Scowl', (.89, s*1.91, .21))
        eye.rotation_euler.z = radians(28*s)
        eye.rotation_euler.x = radians(23*s)
        oval(eye, burn, (0, 0, 0), (.8, 1.96, 1.21))
        iris = oval(eye, fire, (.42, 0, .06), (.7, 1.56, .89))
        eyes.append(iris)
        strand(eye, purple, [(.72, -s*1.73, .31, .24), (.73, -s*.95, .88, .59),
                           (.37, s*.21, 1.16, .76), (-.04, s*1.6, .82, .72), (-.8, s*2, .07, .25)], 16)
        strand(face, red, [(1.35, s*1.3, -4.78, .24), (1.5, s*1.32, -5.48, .17),
                         (1.56, s*1.29, -5.97+.16*s, .25), (1.59, s*1.31, -6.23+.16*s, .01)])
    oval(face, dark, (1.15, 0, -3.08), (.52, 1.36, 1.98), 11)
    strand(face, red, [(1.45, -1.48, -4.9, .29), (1.64, 0, -4.37, .4), (1.45, 1.48, -4.9, .29)])
    oval(face, red, (1.43, 0, -1), (.56, .87, .88))
    for s in (-1, 1):
        oval(face, dark, (1.9, s*.29, -1.12), (.12, .19, .46), 0, 29*s)
        for k in (0, 1):
            y = s*(.25+.53*k)
            for z, d in ((-1.63, -1), (-4.21, 1)):
                x = 1.76-.09*k+.06*d
                strand(face, bone, [(x, y, z, .22), (x+.05, y, z+.31*d, .18), (x+.08, y, z+(.65+.22*k)*d, .005)])


def build():
    global root, body, dome, purple, blue, green, red, amber, fire, dark, burn, bone
    root = link(None, 'Brain')
    root.scale = (.087,)*3
    body = link(root, 'Mantle')
    dome = link(body, 'Crown')
    purple = wash('Cortex', 'c95bbd 671670 1f062a')
    blue = wash('Shell', '7395e1 212355 0f0a24')
    green = wash('Moss', '75aa64 1d4e2d 07171d')
    red = wash('Mask', 'ff9e47 d73b14 621009')
    amber = wash('Ochre', 'ffda83 f07829 79240c')
    burn = wash('Socket', '9e3215 58100c 35050d')
    fire = wash('Fire', 'ffffa9 ffbe1d fe5311')
    fire.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = 2.4
    dark = wash('Void', '501123 27040a 150309')
    bone = wash('Fangs', 'fffcc0 ffd170 9e431c')
    cortex(dome, wash('Folds', 'c832b4 821274 3a0a40'))
    global ink, tip, legs, arms, fringe, belly
    belly = link(body, 'Underside')
    ink = wash('Indigo', '796bb3 32275a 130e28')
    tip = wash('Talon', 'b5d488 335b3c 0d2023')
    oval(belly, blue, (-1.18, 0, -2.82), (8.31, 7.15, 3.18), 1)
    skull(body)
    legs = {}
    arms = {}
    fringe = []
    # The paired roots end in a small orange nerve knot under the tail.
    oval(belly, red, (-7.86, 0, -4.23), (2.06, 1.89, 1.9), -18)
    for s in (-1, 1):
        strand(belly, red, [(-8.11, s*.54, -4.1, .8), (-8.6, s*.74, -5, .49),
                         (-8.31, s*1.09, -6.23, .3), (-8.7, s*1.47, -7.14, .01)])
        for f in (-1, 1):
            legs[s, f] = leg(s)
        arms[s] = arm(s)
        for i in range(9):
            a = .41+i*.326
            x, y = 7.16*cos(a)-1.15, 6.43*sin(a)
            z = -3.26+.025*x
            strand(belly, blue, [(x-.3, s*y, z+1, .6), (x+.42, s*y*1.06, z, .82),
                              (x+.2, s*y, z-.94, .7), (x*.82, s*y*.78, z-1.71, .51)])
            tuft = link(belly, 'Fringe', (x*.91, s*y*.91, z-1.26))
            fringe.append(tuft)
            tuft.scale.z = 1.32+.3*cos(i*8.5+s)
            strand(tuft, ink, [(0, 0, 0, .46), (-.3, s*.2, -.87, .32), (.16, s*.48, -1.48, .24),
                             (-.21, s*.34, -2.2, .17), (-.7, s*.54, -2.63, .005)])
    return root


def segment(name, mat, length, profile):
    ob = link(root, name)
    strand(ob, mat, [(a*length, b, c, r) for a, b, c, r in profile], 16)
    return ob, length


def connect(segment, start, end):
    ob, length = segment
    vec = end-start
    ob.location = start
    ob.rotation_euler = vec.to_track_quat('X', 'Z').to_euler()
    ob.scale.x = vec.length/length


def leg(s):
    thigh = segment('Upper stilt', blue, 6, [(0, 0, 0, 1.03), (.22, 0, 0, .86),
        (.4, 0, .08, .88), (.87, 0, .16, .86), (1, 0, 0, .73)])
    for j in range(4):
        x = 1.6+j*.76
        strand(thigh[0], ink, [(x, 0, -.37, .36), (x+.18, 0, -1, .26), (x+.62, 0, -1.31, .01)])
    shin = segment('Calf', blue, 10, [(0, 0, 0, .71), (.19, 0, .7, .88), (.53, 0, 1.14, .87),
        (.83, 0, .3, .64), (.89, 0, .18, .98), (.96, 0, .07, .53), (1, 0, 0, .52)])
    oval(shin[0], blue, (0, 0, 0), (1.16, 1.16, 1.12))
    strand(shin[0], blue, [(1, 0, .47, .55), (3, 0, 1.35, .54), (6, 0, 1.58, .23), (7.3, 0, 1.66, .01)])
    foot = link(root, 'Hock')
    strand(foot, blue, [(0, 0, .22, .55), (0, s*.18, -.53, .94), (0, s*.48, -.95, .63)])
    for q in (-1, 1):
        strand(foot, blue, [(0, s*.4, -.85, .57), (q*.78, s*.63, -.75, .71),
                          (q*1.22, s*1, -.54, .52), (q*1.56, s*1.12, -.69, .67)])
        strand(foot, ink, [(q*1.4, s*1, -.66, .53), (q*1.96, s*1.27, -1.07, .57),
                         (q*2.41, s*1.68, -1.76, .36), (q*2.54, s*1.98, -2.66, .005)])
        strand(foot, blue, [(q, s*.68, -.72, .46), (q*1.21, s*.64, .21, .005)])
    thigh[0].scale = (1, .69, .69)
    shin[0].scale = (1, .80, .80)
    stance = link(root, 'Stance')
    for part in (thigh[0], shin[0], foot):
        part.parent = stance
    return thigh, shin, foot, stance


def arm(s):
    upper = segment('Upper arm', green, 4, [(0, 0, 0, 1.1), (.3, 0, 0, 1.21),
        (.77, 0, .06, .77), (.88, 0, 0, .97), (1, 0, 0, .88)])
    lower = segment('Forearm', green, 4.8, [(0, 0, 0, .86), (.22, 0, -.18, .95),
        (.54, 0, -.15, 1.13), (.74, 0, -.13, .97), (.84, 0, -.1, 1.24), (1, 0, 0, .97)])
    oval(lower[0], green, (0, 0, 0), (.93, .93, .94))
    palm = link(root, 'Rake')
    oval(palm, green, (.32, 0, 0), (1.63, 1.59, 1.18))
    digits = []
    for q in (-1, 0, 1):
        finger = link(palm, 'Digit', (.73, s*q*.82, .13*q))
        digits.append(finger)
        finger.scale.x = 1 if not q else .79
        strand(finger, green, [(0, 0, 0, .81), (1.07, 0, .27, .75), (1.57, 0, .33, 1.02),
            (2.13, 0, .26, .61), (3.14, 0, .07, .74), (3.62, 0, -.03, 1.03),
            (4.11, 0, -.31, .52), (4.45, 0, -.46, .64), (4.62, 0, -.57, .51)], 16)
        for x, z in [(1.4, .47), (3.55, .15)]:
            strand(finger, green, [(x, 0, z, .54), (x-.37, s*.46, z+.52, .33),
                                 (x-.7, s*.66, z+.73, .01)])
        strand(finger, tip, [(4.45, 0, -.49, .49), (5.52, -q*s*.11, -.83, .72),
               (6.53, -q*s*.46, -1.58, .49), (7.28, -q*s*.89, -2.89, .005)], 16)
    return upper, lower, palm, digits


# Offsets in the body frame, wrist targets in the fixed ground frame.
# The second beat raises the entire skull, the third drives the rake.
#       surge lift pitch squash  wrist X   Y     Z  pitch fan  knee lift
ATTACK = [
    (-1.04, -1.12,   1, .82,    6.45,  6.57, 4.16,   6, -11, -1.85),
    (-1.62,  3.32, -26, 1.14,   3.48, 10.74, 14.91, -84, 66, -2.51),
    ( 1.81,   .71,  20, .94,   12.45,  6.41, 3.16,   1,   1,  -.72),
    ( 2.12,  -.47,  22, .71,   12.51,  6.61, 3.15,   1,   1, -1.54),
    (  .79,  -.29,   3, .92,    9.32,  6.05, 4.14,   6,   0,  -.71),
]


def pose(row, phase):
    def heading_driver(target, prop, axis, expression, rearing=False):
        driver = target.driver_add(prop, axis).driver
        angle = driver.variables.new()
        angle.name = 'a'
        angle.targets[0].id = root.parent
        angle.targets[0].data_path = 'rotation_euler[2]'
        if rearing:
            up = driver.variables.new()
            up.name = 'up'
            up.targets[0].id = root
            up.targets[0].data_path = '["rearing"]'
        driver.expression = expression

    if not neck.animation_data:
        # Bias the profiles toward the visible cheek, then ease out across the back.
        heading_driver(root, 'rotation_euler', 2, '.12*sin(a)-.18*cos(a)**3+.1*max(0,sin(a))')
        # Turn the mask a little farther around the cheek at grazing angles.
        heading_driver(neck, 'rotation_euler', 2, '-.89*cos(a)*max(0.0, .65+sin(a))')
        # The painting shows more crown from head-on than in profile.
        # Ease the foreshortening of the high rake in three-quarter views.
        root['rearing'] = 0.0
        heading_driver(root, 'scale', 2,
            '.087*(.974+.06*min(0,sin(a))**2-.045*max(0,sin(a))**2'
            '-up*(.135+.105*sin(a))*sin(2*a)**2)', rearing=True)
        heading_driver(dome, 'delta_scale', 2,
            '1+(.21+.23*up)*max(0,-sin(a))**4', rearing=True)
        # Foreshorten the far stride around the hip, keeping all toes on the floor.
        for (s, f), (_, _, _, stance) in legs.items():
            side = f'max(0.0, {s}*cos(a))'
            near = f'max(0.0, {-s}*cos(a))'
            front = 'max(0,-sin(a))'
            if f > 0:
                # Let the far foreleg show beside the cheek in three-quarter views.
                amount = (f'(.19*{side}**4+.29*{front}**6+.12*{near}**2'
                          f'-.85*{side}**2*{front}**2)')
                heading_driver(stance, 'scale', 2, f'1-.21*{side}**2')
                heading_driver(stance, 'location', 0, f'(11-9*up)*{side}**2*{front}', rearing=True)
            else:
                amount = f'(.43*max(0,sin(a))**3+.29*{near}**2+.18*{side}**2)'
                heading_driver(stance, 'scale', 2,
                    f'1+.075*{near}**2-.32*{side}**2-.13*{front}**2-.18*{side}*{front}')
                heading_driver(stance, 'location', 0, f'.84*{near}**3-.8*{side}**3')
            heading_driver(stance, 'scale', 1, f'1-{amount}')
            heading_driver(stance, 'location', 1, f'{s*3.2}*{amount}')
    t = tau*phase
    walking = row == 'walk'
    idle = row == 'idle'
    attack = row == 'attack'
    index = round(phase*5)
    surge = lift = pitch = roll = sway = knee_lift = lag = 0
    wx, wy, wz, reach, fan = 9.42, 6.86, 3.85, 5, -4
    squash = 1
    if walking:
        sway = .46*sin(t)
        roll = 4*sin(t+.2)
        lift = .81 + 1.03*cos(2*t+1.7)
        pitch = 2.8*sin(2*t)
        knee_lift = lift*.63
        lag = sin(2*t-1)
        squash = 1+.083*lag
    elif idle:
        lift = .55*sin(t)
        pitch = 1.7*sin(t)
        sway = .33*sin(t)
        roll = 2.4*sin(t)
        squash = 1+.047*sin(t)
        knee_lift = .26*sin(t)
    elif attack:
        surge, lift, pitch, squash, wx, wy, wz, reach, fan, knee_lift = ATTACK[index]
        lag = [-.2, -.9, 1, -.4, .35][index]

    slam = attack and index in (2, 3)
    raised = attack and index == 1
    root['rearing'] = float(raised)
    root.location.x = .087*(-.64 if slam else 1.35 if raised else .96)

    rest = 10.48 if not attack else 10.89 if raised else 11.52
    body.location = (surge+(1.1 if attack else 1.32), sway, rest+lift)
    body.rotation_euler = (radians(roll), radians(pitch), 0)
    dome.scale = (1.13*(1-.33*(squash-1)), 1.12*(1-.4*(squash-1)), .85*squash)
    dome.rotation_euler = (radians(-roll*.48), radians(3*lag), 0)
    dome.location = (-.22*lag-.48, -.34*sway, .25*lag-.78)
    if slam:
        # Keep the crown over the shoulders as the skull drives down.
        dome.rotation_euler.y -= radians(21)
        dome.scale *= .89
        dome.location.x += .67
        knee_lift -= 1.47
    if raised:
        dome.scale.x *= .86
        dome.scale.z *= 1.25
        dome.scale.y *= 1.12
        knee_lift += 1.15
    # Let the underside settle with the crown while the face pitches into the rake.
    belly.rotation_euler.y = radians(-.85*pitch if slam else 0)
    belly.location.z = -.95 if slam else 0
    face.rotation_euler.y = radians(-pitch*.62 if not raised else -5)
    # Compress the hanging jaw against the ground on impact.
    face.scale.z = 1.33 * ([.90, 1, .85, .76, .97][index] if attack else 1)
    for eye in eyes:
        eye.scale.z = .09 if idle and phase == .625 else .89
    for i, tuft in enumerate(fringe):
        drag = 22*sin(t-i*.41-1.2) if walking else 13*sin(t-i*.41-.9)
        if attack:
            drag += [7, -25, 34, -18, 9][index]
        tuft.rotation_euler = (radians(11*cos(t-i*.7)), radians(drag), 0)

    def mount(x, y, z):
        return body.location + body.rotation_euler.to_matrix() @ V((x, y, z))

    for (s, f), (thigh, shin, foot, _) in legs.items():
        x = -3.42+f*3.87
        hip = mount(-2.15+f*3.19, s*4.63, -4.16)
        step = height = 0
        if walking:
            # Diagonal pairs lift in succession, stagger the rear contacts.
            beat = (phase+(.5 if s*f < 0 else 0)+(.125 if f < 0 else 0))%1
            if beat < .66:
                step = 3.5-7.0*beat/.66
            else:
                u = (beat-.66)/.34
                step = -3.5*cos(pi*u)
                height = 2.15*sin(pi*u)
        knee = V((x-.27+.45*step+.4*surge, s*(11.86-.48*f)+sway,
                12.34-1.14*f+knee_lift+.54*height+.05*s*roll))
        foot.location = (x-1.08+step, s*(13.36-.34*f+.24*height), 2.66+height)
        if slam:
            # Extend the back pair and brace the front pair off the shoulder.
            foot.location.x -= 1.88 if f < 0 else 1.35
            knee.x = foot.location.x+(.96 if f < 0 else .18)
            knee.z += 1.16 if f < 0 else -2.4
        if raised:
            foot.scale = (1.21, 1.45, 1)
            foot.location.y *= .92
            knee.y *= .92
        else:
            foot.scale = (.89, 1.25, 1)
        if raised and f > 0:
            foot.location.x += 3.81
            knee.x += 1.58
            knee.z -= 2.3
        foot.rotation_euler.z = radians(s*(21 if f < 0 else 14))
        foot.rotation_euler.y = radians(-height*5)
        connect(thigh, hip, knee)
        connect(shin, knee, foot.location)
    for s, (upper, lower, palm, digits) in arms.items():
        paw = wave = curl = 0
        if walking:
            paw = 1.28*cos(t)*s
            wave = .56-.69*sin(t)*s
            curl = 7*sin(t)*s
        elif idle:
            wave = .32*sin(t)+max(0, -sin(t))**3*(1.77 if s == 1 else .27)
            paw = -.63*wave
            curl = wave*8
        elbow = V((3.49 if raised else 7.49 if slam else 6.48+surge+.24*paw, s*(8.11 if raised else 6.1)+sway,
                 11.55 if raised else 3.9 if slam else 4.08+lift*.45+wave*.5))
        palm.location = (wx+paw, s*wy, wz+wave)
        palm.rotation_euler = (radians(-18*s if raised else 0), radians(reach-curl*.47), radians(fan*s))
        palm.scale = (1, 1.24, 1.2) if raised else (1, 1, 1) if attack else (1.04, 1.11, 1.13)
        connect(upper, mount(3.59, s*4.68, -2.47), elbow)
        connect(lower, elbow, palm.location)
        for q, digit in zip((-1, 0, 1), digits):
            spread = (32 if raised else 39 if slam else 21)-curl*.41
            if attack and not raised and not slam:
                digit.scale.x = .85 if not q else .71
            else:
                digit.scale.x = 1 if not q else .91 if slam else .85
            bend = 0 if slam else -q*7-7*abs(q)+curl*.33
            digit.rotation_euler = (0, radians(bend), radians(q*s*spread))
