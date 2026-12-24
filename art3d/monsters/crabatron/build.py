"""Crabatron. Local dimensions are in battle pixels."""
from math import exp, sin, cos, pi, tau, radians
import bpy
from mathutils import Vector as V
import paint


def obj(name, parent, loc=(0, 0, 0), data=None):
    o = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(o)
    o.parent = parent
    o.location = loc
    return o


def skin(name, light, mid, dark):
    def rgb(c):
        return tuple((x / 255) ** 2.2 for x in bytes.fromhex(c))
    mat = paint.skin(name, rgb(light), rgb(mid), rgb(dark), mottling=.1, crease=.96)
    if name == 'Lapis':
        return mat
    # Narrow broken strokes on the high planes and a cooler wash on the rim.
    tree = mat.node_tree
    shader = tree.nodes['Principled BSDF']
    node, mix = paint._brushes(tree)
    normal = node('NewGeometry', {}, 'Normal')
    uv = node('TexCoord', {}, 'Generated')
    grain = node('TexNoise', {'Vector':uv, 'Scale':13, 'Detail':3})
    def stroke(direction, start):
        dot = node('VectorMath', {0:normal, 1:direction}, 'Value', operation='DOT_PRODUCT')
        fuzz = node('Math', {0:grain, 1:.12}, operation='MULTIPLY')
        value = node('Math', {0:dot, 1:fuzz}, operation='ADD')
        return node('MapRange', {'Value':value, 'From Min':start, 'From Max':1.06},
                    interpolation_type='SMOOTHSTEP')
    slot = shader.inputs['Emission Color']
    base = slot.links[0].from_socket
    light = stroke((-.33,-.74,.585),.996)
    rim = stroke((.81,.06,.58),.92)
    color = mix(base, (.66,.45,.38,1), light, 'ADD')
    color = mix(color, (.19,.13,.23,1), rim, 'ADD')
    if name == 'Sponge':
        # Keep the wet flecks on raised edges and out of the dark pits.
        ridge = node('Attribute', {}, 'Fac', attribute_name='ridge')
        basin = node('Attribute', {}, 'Fac', attribute_name='crease')
        wear = node('Math', {0:ridge, 1:grain}, operation='MULTIPLY')
        color = mix(color, (.63,.34,.14,1), wear, 'ADD')
        glint = node('Math', {0:stroke((-.45,-.54,.71),1.035), 1:ridge}, operation='MULTIPLY')
        color = mix(color, (1.3,1.17,.98,1), glint, 'ADD')
        color = mix(color, (.038,.006,.003,1), basin)
    tree.links.new(color,slot)
    return mat


def mesh(parent, mat, verts, faces):
    data = bpy.data.meshes.new(mat.name)
    data.from_pydata(verts, [], faces)
    data.materials.append(mat)
    for p in data.polygons:
        p.use_smooth = True
    return obj(mat.name, parent, data=data)


def oval(parent, mat, loc, radii):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=14)
    o = bpy.context.object
    o.parent = parent
    o.location, o.scale = loc, radii
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def rings(parent, mat, verts, n, creases=None):
    faces = []
    for a in range(0, len(verts)-n, n):
        for j in range(n):
            k = (j+1) % n
            faces.append((a+j, a+k, a+k+n, a+j+n))
    faces += [tuple(reversed(range(n))), tuple(range(len(verts)-n, len(verts)))]
    o = mesh(parent, mat, verts, faces)
    if creases:
        o.data.attributes.new('crease', 'FLOAT', 'POINT').data.foreach_set('value', creases)
    return o


def sweep(parent, mat, knots, normal=(0,0,1), flat=1, n=14):
    """Cubic spine and radius profile. Transport a frame along the spine."""
    points = [V(p) for p in knots]
    path = []
    for i in range(len(points)-1):
        a,b = points[i:i+2]
        m = (b-points[max(0,i-1)])*.5
        k = (points[min(len(points)-1,i+2)]-a)*.5
        for t in (0, .25, .5, .75):
            path.append(a+(b-a)*t*t*(3-2*t)+t*(1-t)*((1-t)*m-t*k))
    path.append(points[-1])
    verts = []
    u = V(normal)
    for i, p in enumerate(path):
        tangent = (path[min(i+1,len(path)-1)] - path[max(i-1,0)]).xyz.normalized()
        v = tangent.cross(u).normalized()
        u = v.cross(tangent)
        for j in range(n):
            a = j*tau/n
            verts.append(p.xyz + max(.014,p.w)*(flat*u*cos(a)+v*sin(a)))
    return rings(parent, mat, verts, n)


def carapace(mat):
    # Displace the crown in shell coordinates. Each pit has a steep wall,
    # a dark basin and a low raised lip catching the key.
    pits = [(4.55,0,1.32), (1.6,-.35,.56),(-4.9,0,1.06),(-2,.1,.72),
            (2.74,.25,.31),(-.36,.36,.33),(-3.42,-.49,.36),(6.35,-.27,.29)]
    for s in [-1,1]:
        pits += [(x,s*y,r) for x,y,r in [
            (3.65,3,1.05),(2.55,1.66,.44),(5.6,1.6,.41),(.6,4.35,.81),
            (-1.28,3.65,.51),(-2.82,2.49,.96),(-4.59,1.93,.49),
            (-1.13,1.46,.34),(1.85,3.85,.32),(-2.86,3.87,.34),
            (1.56,2.88,.42),(3.05,4.42,.34),(4.3,4.31,.27),(5.39,3.03,.31),
            (-.34,3.12,.35),(-1.55,4.79,.31),(-4.26,3.14,.35),(-5.78,1.29,.3)]]
    verts, crease, ridges = [], [], []
    n = 288
    for i in range(112):
        a = -.44 + 2*i/111
        r = cos(a)
        for j in range(n):
            b = j*tau/n
            x = 7.55*r*cos(b)
            y = 6.24*r*sin(b)*(1+.052*x)
            z = 1 + 3.72*sin(a) - .031*x*x + .075*x
            edge = r**8
            wave = cos(16*b+.7*sin(3*b))
            lip = edge*(.28*wave + .13*cos(31*b)) * min(1, max(0, (6-x)*.8))
            x += lip*cos(b)
            y += lip*sin(b)
            z += lip*.65 + .092*sin(3*x+sin(y))*cos(3*y) + .11*sin(2*y+x)
            if x > 4:
                x -= max(0, 1.3-z)*.23*(x-4)
                z += edge*(.3-.95*exp(-y*y*1.5))
            ink = max(0, -sin(a))
            ridge = 0
            if a > 0:
                pock = sin(4*x+sin(3*y))*cos(4*y+.6*x) + .53*sin(6*y-3*x)
                z += .105*pock
                ridge = .32*max(0,pock)
                for px,py,size in pits:
                    d = ((x-px)**2+(y-py)**2)/size**2
                    if d < 2.5:
                        d *= 1+.11*pock
                        well = 1/(1+(d/.72)**5)
                        rim = exp(-8*(d-1.14)**2)
                        z += size*(.35*rim-1.15*well)
                        ink = max(ink, well)
                        ridge = max(ridge, rim*(.63+.21*pock))
            # Carry the front of the shield up behind the raised brow.
            arch = max(0,(x-4.2)/3.35)**2
            x += 1.02*arch
            z += 1.6*arch
            verts.append((x,y,z))
            crease.append(ink)
            ridges.append(ridge)
    crown = rings(shell,mat,verts,n,crease)
    crown.data.attributes.new('ridge','FLOAT','POINT').data.foreach_set('value',ridges)
    for j in range(3,22):
        b = j*tau/24
        x,y = 6.72*cos(b),5.55*sin(b)*(1+.23*cos(b))
        z = 2-.031*x*x+.075*x
        size = 1.08 if j%2 else .68
        sweep(shell,mat,[(x,y,z-.7,.9*size),(x,y,z,.79*size),
                         (x+.22*cos(b),y+.22*sin(b),z+.8*size,.49*size),
                         (x+.91*cos(b)-.32,y+.75*sin(b),z+1.73*size,.018)],(0,1,0))


def eye_material():
    mat = skin('Lapis','0c2cce','060762','04032e')
    tree = mat.node_tree
    shader = tree.nodes['Principled BSDF']
    shader.inputs['Roughness'].default_value = .2
    shader.inputs['Specular IOR Level'].default_value = .38
    # Painted pin light follows the normal through all thirty views.
    dot = tree.nodes.new('ShaderNodeVectorMath')
    dot.operation = 'DOT_PRODUCT'
    tree.links.new(tree.nodes.new('ShaderNodeNewGeometry').outputs['Normal'],dot.inputs[0])
    dot.inputs[1].default_value = (-.24,-.78,.578)
    shine = tree.nodes.new('ShaderNodeValToRGB')
    shine.color_ramp.elements[0].position = .94
    shine.color_ramp.elements[1].position = .998
    shine.color_ramp.elements[1].color = (1.7,3,4,1)
    shine.color_ramp.elements.new(.979).color = (.03,.28,1.4,1)
    tree.links.new(dot.outputs['Value'],shine.inputs[0])
    add = tree.nodes.new('ShaderNodeMixRGB')
    add.blend_type = 'ADD'
    add.inputs[0].default_value = 1
    socket = shader.inputs['Emission Color']
    tree.links.new(socket.links[0].from_socket, add.inputs[1])
    tree.links.new(shine.outputs[0],add.inputs[2])
    tree.links.new(add.outputs[0],socket)
    return mat


def face(side, s):
    half = obj('Muzzle',side,(1.12,0,1.68))
    sweep(half,clay,[(7.52,.91,-3.85,.17),(7.19,1.41,-2.85,1.19),
                          (6.29,1.88,-1.8,1.89),(5.42,2.28,-.64,1.95),
                          (5.13,2.17,.6,1.49),(4.7,2,1.3,.24)],(1,0,0),.91)
    # Cant the orbit around the side and pinch the inside corner under the brow.
    orbit = obj('Scowl',half,(6.7,2.33,-.27))
    orbit.rotation_euler = .29,-.22,.56
    oval(orbit,socket,(-.2,0,0),(1.04,2.14,1.35))
    eye = oval(orbit,blue,(.28,0,0),(1.33,1.97,1.23))
    for v in eye.data.vertices:
        v.co.z *= 1+.18*v.co.y
    # Blend the V into the crown, including the outer corner in profile.
    sweep(half,orange,[(7.16,0,.59,.56),(6.83,1.07,.99,.81),
                       (6.19,2.32,1.31,1.02),(5.52,3.47,1.15,.87),
                       (4.15,4.51,1.08,.48)],(1,0,0),1.18)
    sweep(half,orange,[(7.62,0,.11,.28),(7.62,.65,.59,.59),(7.18,2,1.55,.74),
                       (6.11,3.55,1.76,.65),(4.23,4.74,1.44,.26)])
    sweep(half,clay,[(7.6,.42,-1.28,.16),(7.89,1.55,-1.58,.22),
                     (7.5,2.78,-1.39,.22),(6.13,3.76,-.65,.1)])
    tuft = obj('Whiskers',half,(4.88,0,-2.1))
    for i in range(3):
        y = .56+i*1.13
        sweep(tuft,red,[(.35,y,0,.35),(.73,y,-1.69,.23),(1.48,y+.11,-3.1+i*.29,.22),
                        (2.22,y,-3.7+i*.41,.35),(2.68,y-.12,-3.47+i*.44,.26),
                        (2.87,y-.18,-2.81+i*.43,.016)],(0,1,0))
    stalk = obj('Lookout',side,(.16,1.94,3.45))
    sweep(stalk,orange,[(0,0,-.25,.91),(0,0,.59,.79),(-.19,.11,1.43,.42),
                        (-.32,.15,2.37,.35),(-.54,.1,2.7,.49),(-.89,.02,3.04,.31),
                        (-1.49,-.14,3.82,.24),(-1.48,-.32,4.59,.23),(-.76,-.46,5.7,.44)],(0,1,0))
    cup = obj('Cup',stalk,(-.65,-.5,6.55))
    cup.rotation_euler.y = -.28
    # Low, flared socket leaves the glint visible from the back.
    lip = [(-1.5,.23),(-1.28,.93),(-.86,1.27),(-.54,1.4),(-.39,1.33),(-.51,1.1)]
    rings(cup,orange,[(r*cos(j*tau/32),r*sin(j*tau/32),z) for z,r in lip for j in range(32)],32)
    oval(cup,blue,(0,0,0),(1.31,1.31,1.31))
    stalks[s] = stalk, eye, tuft


def segment(parent, mat, profile, bend=0):
    pivot = obj('Joint',parent)
    sweep(pivot,mat,[(bend*sin(pi*t),0,6*t,r) for t,r in profile],(0,1,0))
    return pivot


def span(o, start, end):
    axis = V(end)-V(start)
    o.location = start
    o.scale.z = axis.length/6
    o.rotation_euler = axis.to_track_quat('Z', 'Y').to_euler()


def leg(side):
    thigh = segment(side,purple,[(-.09,.47),(.03,1.14),(.22,1.16),(.41,.83),
                                (.73,.69),(.92,.94),(1,.8),(1.1,.15)],.13)
    shin = segment(side,purple,[(0,.58),(.09,.94),(.22,.76),(.6,.64),(.86,.81),
                               (.95,.86),(1,.48)],-.35)
    toe = segment(side,plum,[(-.08,.2),(.02,.93),(.23,.92),(.44,.6),(.77,.25),(1,.02)],.39)
    oval(toe,rose,(0,0,.35),(1.01,1.01,.56))
    cap = oval(side,purple,(0,0,0),(1.06,1.06,1.13))
    oval(thigh,clay,(0,0,.47),(1.29,1.29,.72))
    return thigh,shin,toe,cap


def claw(side):
    shoulder = obj('Shoulder',side)
    arm = segment(shoulder,plum,[(-.1,.5),(.04,1.64),(.4,1.44),(.78,1.21),(1,1.28),(1.07,.4)],1.03)
    muscle = arm.children[0]
    muscle.shape_key_add(name='Bent')
    straight = muscle.shape_key_add(name='Straight')
    for v in straight.data:
        v.co.x -= 1.03*sin(pi*v.co.z/6)
    for z,r in [(.72,1.63),(5.48,1.52)]:
        oval(arm,clay,(0,0,z),(r,r,.64))
    for i in range(3):
        oval(arm,rose,(.79,1.11,1.56+1.4*i),(.68,.76,.81))
    hand = obj('Pincer',shoulder)
    sweep(hand,purple,[(-.28,0,0,.91),(.42,0,0,1.38),(1.75,0,0,1.92),
                       (2.93,-.09,0,1.67),(3.4,-.02,0,1),(3.74,.2,0,.62)],flat=.87)
    for sign in [-1,1]:
        plate = oval(hand,olive,(1.52,sign*1.2,.93),(1.53,.87,.76))
        plate.rotation_euler = -.52*sign,0,.17*sign
    # Fixed sickle and a separate toothed finger pivoting on the wrist.
    sweep(hand,purple,[(2.57,.18,0,.74),(3.52,.57,0,1.31),(4.86,.88,0,1.83),
                       (6.2,.54,0,1.71),(7.33,-.39,0,1.29),(8.21,-1.77,.06,.68),
                       (8.78,-3.59,.24,.02)],flat=1.04,n=24)
    for x,y in [(5,-.51),(6.29,-.85),(7.22,-1.58)]:
        sweep(hand,plum,[(x,y+.41,0,.49),(x,y,0,.53),(x-.32,y-.72,0,.03)])
    finger = obj('Moving finger',hand,(2.62,-1.34,0))
    sweep(finger,purple,[(-.36,.39,0,.7),(.45,.01,0,.91),(1.78,-.21,0,.86),
                         (3.14,-.06,0,.54),(4.41,.46,.08,.02)])
    for x in (1.36,2.44):
        sweep(finger,plum,[(x,.13,0,.39),(x,.44,0,.45),(x+.1,.8,0,.04)])
    return shoulder,arm,straight,hand,finger


def follow_turn(o, prop, index, base, offset):
    driver = o.driver_add(prop, index).driver
    heading = driver.variables.new()
    heading.name = 'heading'
    heading.targets[0].id = shell.parent.parent
    heading.targets[0].data_path = 'rotation_euler.z'
    driver.expression = f'{base} + ({offset})'


def build():
    global shell, legs, arms, stalks, orange, purple, plum, rose, blue, clay, socket, red, olive
    root = obj('Crabatron', None)
    root.scale = (.1,)*3
    shell = obj('Mantle', root)
    shell.scale = (1.12,1.16,1)
    orange = skin('Sponge','ff972c','c44306','762005')
    purple = skin('Amethyst','b166b5','521e5b','1c0a21')
    plum = skin('Plum','a36591','582e53','261126')
    rose = skin('Knot','ed9a9e','8d405f','481f3c')
    clay = skin('Terracotta','d77f55','954732','481520')
    socket = skin('Orbit','78371e','47121b','2c0e1a')
    olive = skin('Olive','b5ab88','74684a','3c2830')
    red = skin('Coral','ff8261','cb3237','70122b')
    blue = eye_material()
    carapace(orange)
    oval(shell,clay,(0,0,-.76),(6.91,5.37,2.8))
    # Recess the dark mouth between the two halves of the jaw.
    mouth = paint.skin('Gullet',(.044,.011,.006),(.02,.003,.003),(.006,.001,.002))
    sweep(shell,mouth,[(8.07,0,-1.92,.78),(8.14,0,-1.3,.85),
                       (8.36,0,-.67,.52),(8.49,0,.06,.14)],(1,0,0),.48)
    legs, arms, stalks = {}, {}, {}
    for s in [-1,1]:
        side = obj('Side', root)
        side.scale.y = s
        half = obj('Cheek', shell)
        half.scale.y = s
        face(half,s)
        for i in range(3):
            legs[s,i] = leg(side)
        arms[s] = claw(side)
    return root


# Body position, pitch, wrist position, yaw, elevation, roll, gape and stalk sweep.
STAND = (1.6,7.25,-5,  9.6,8.55,4.3, -7,-10,2,50,22)
ATTACK = [
    (.8,6.35,-12,   8.3,7.55,3.89, -13,-6,2,52,27),
    (1.6,7.25,-2,    7.5,11.4,12.3,  0,84,0,55,40),
    (4.1,6.55,-6, 14.3,4.38,5.4,  -3,-8,0,13,29),
    (3.8,6.45,-7, 14,4.38,5.25,  -3,-8,0,13,32),
    (1.94,7.3,-5,   9.3,7.24,4.2, -13,-7,-3,49,10),
]


def pose(row_name, phase):
    hit = round(phase*5) if row_name == 'attack' else -1
    x,z,pitch,wx,wy,wz,yaw,lift,roll,gape,sway = ATTACK[hit] if hit >= 0 else STAND
    strike = hit in (2,3)
    t = tau*phase
    walk = row_name == 'walk'
    breathe = sin(t) if row_name == 'idle' else 0
    wave = sin(t) if walk else 0
    bob = cos(2*t) if walk else 0
    z += .49*breathe - .47*bob + .32*walk
    pitch += 2.2*breathe + 3.3*wave
    shell.location = x, .52*wave+.27*breathe, z
    shell.rotation_euler = radians(5*wave+2*breathe),radians(-pitch),radians(-4*wave)
    rot = shell.rotation_euler.to_matrix()
    if shell.parent.parent:
        root = shell.parent
        # Ease through the painted profile crouch and the higher head-on stance.
        yaw_bias = ('.22*cos(heading) - .15*max(0,cos(heading))**2' if strike
                    else '-.12*max(0,-cos(heading))**2')
        # Ease the faster quarter turn as the open claw comes around the rim.
        yaw_bias += ' - .205*sin(heading)*(.5+.5*cos(heading))'
        if hit == 1:
            # Slow the broad windup through the receding view.
            yaw_bias += ' + cos(heading)*(.13 + .27*max(0,sin(heading))**3)'
        follow_turn(root, 'rotation_euler', 2, radians(-5), yaw_bias)
        shift = '-.07*cos(heading)**2 - .10*max(0,-cos(heading))**2'
        if strike:
            shift += ' - .23*max(0,-cos(heading))**2 - .16*max(0,sin(heading))'
        follow_turn(root, 'location', 0, 0, shift)
        follow_turn(root, 'location', 1, 0, '.04 + .13*max(0,sin(heading))**2')
        rise = ('.216*sin(heading)**2 + .208*max(0,-sin(heading))**6'
                ' + .26*max(0,sin(heading))*cos(heading)**2 + .054*cos(heading) - .076')
        if hit == 1 or walk:
            rise += ' + .055*cos(heading)**2'
        if strike:
            rise += ' + .26*max(0,sin(heading))*cos(heading)**2 - .08*max(0,-sin(heading))**2 + .06*cos(heading)**2'
        follow_turn(root, 'location', 2, 0, rise)
        crouch = '-.96*sin(heading) - 1.51*max(0,-cos(heading))**4'
        if hit == 1:
            crouch += ' - 1.45*max(0,-sin(heading))**2'
        # Let the face clear the striking forearms in profile.
        lift_face = ' + (.99+.4*cos(heading))*cos(heading)**6' if strike else ''
        follow_turn(shell, 'location', 2, z, crouch + lift_face)
        follow_turn(shell, 'rotation_euler', 1, radians(-pitch), '.04 - .155*sin(heading)**2 - .07*sin(heading)')

    def mount(a,b,c):
        p = rot @ (V((a,b*s,c)) * shell.scale) + shell.location
        p.y *= s
        return p

    for s in [-1,1]:
        stalk, eye, tuft = stalks[s]
        blink = row_name == 'idle' and phase == .625
        eye.scale.z = .11 if blink else 1.23
        stalk.scale.z = 1.11 if strike else 1.18
        stalk.rotation_euler = (radians(7*breathe+s*8*wave),
                                radians(sway + s*10*wave + (6+6*s)*breathe),0)
        if shell.parent.parent:
            follow_turn(stalk,'rotation_euler',1,stalk.rotation_euler.y,'-.32*max(0,-sin(heading))**2')
        tuft.rotation_euler.y = radians(12*wave+8*breathe+(-19 if hit==1 else 0))
        for i in range(3):
            hip = mount(1.05-3*i,4.35-i*.44,-1)
            knee = V(((3.5,-1.75,-7.25)[i],(8.85,8.7,5.2)[i],(9.5,10.9,11.5)[i]+(z-7.25)*.7))
            foot = V(((2.7,-4.85,-12.1)[i],(12.78,11.7,5.45)[i],0))
            if walk:
                step = t + i*pi + (pi if s<0 else 0)
                foot.x += 3.3*cos(step)
                foot.z = 2.65*max(0,-sin(step))
                knee.x += 1.9*cos(step)
                knee.z += .59*foot.z
            if hit == 1:
                if i == 0:
                    foot.x = 11
                    foot.z = .6
                    knee.x = 7.5
                    knee.y = 7.45
                knee.z -= 1.4
            if strike:
                knee.z += .3
                knee.x += .5
                foot.x -= 1
                foot.z = 1.1 if hit == 2 and i else 0
            ankle = foot.lerp(knee,.24)
            ankle.z = 4.9+.7*foot.z + .27*(z-7.7)
            thigh,shin,toe,cap = legs[s,i]
            span(thigh,hip,knee)
            span(shin,knee,ankle)
            span(toe,ankle,foot)
            cap.location = knee
        shoulder, arm, straight, hand, finger = arms[s]
        beckon = max(0,breathe) if s == 1 else 0
        wrist = (wx+.79*s*wave, wy+.48*s*wave, wz+.53*s*wave+.31*abs(breathe)+.89*beckon)
        shoulder.location = mount(4.12,4.58,-1.74)
        hand.location = V(wrist) - shoulder.location
        span(arm,(0,0,0),hand.location)
        straight.value = float(strike)
        hand.scale = (1.16,1.27,1.26) if strike else (1.12,1.17,1.18)
        if hit == 1:
            hand.scale = (1.28,1.44,1.43)
        finger.scale.x = 1.32 if strike else 1
        angles = radians(roll),radians(-lift-9*beckon),radians(yaw+s*wave*6)
        hand.rotation_euler = angles
        pinch = radians(-gape + 20*s*wave + 24*beckon + 5*breathe)
        finger.rotation_euler.z = pinch
        if not shell.parent.parent:
            continue

        # Rotate the whole arm about the shoulder to clear the far rim.
        rear = 'max(0,(sin(heading)+.35)/1.35)'
        near = f'({-s}*cos(heading))'
        follow_turn(shoulder,'location',2,shoulder.location.z,crouch)
        reach = f'-.60*{rear}*(.62+{near})' if strike else f'-.21*{rear}'
        front = 'max(0,-sin(heading))'
        if strike:
            # Lift the wrists head-on, then curl the tips down into the hit.
            reach += f' + .35*max(0,cos(heading))**3 - .09*{front}**5'
            # Keep the hooked tips above the ground through both profiles.
            reach += f' - .16*min(0,{near})*max(0,-cos(heading))**4 - .25*cos(heading)**6'
        if hit == 1:
            reach = f'-.43*{near}*(1-{rear}) - .24*{front} + .25*{rear} + .34*max(0,-cos(heading))**4'
        follow_turn(shoulder,'rotation_euler',1,0,reach)
        spread = f'(.08+.12*{near})*{rear}' if strike else f'-.38*{rear}'
        if strike:
            # Lead with one arm in the directly receding view.
            spread += f' - {s}*.18*{rear}**3 + .16*{front}*cos(heading)**2'
        follow_turn(shoulder,'rotation_euler',2,0,spread)
        if hit == 1:
            # Roll the open jaws towards the viewer on either quarter.
            tilt = f'.55*max(0,-{near}) - .08*{front} - .5*max(0,-cos(heading))**4*{near}'
            turn = f'(1.48-1.1*{rear})*{near}', tilt, '0'
        elif strike:
            turn = (f'.55*{near}*{front}-.56*{rear}', f'.12*{rear} + .26*{front}**6',
                    f'.38*{rear}+.32*{front}*cos(heading)**2')
        else:
            turn = f'-.22*{near}-.82*{rear}', f'.14*{rear}', f'.81*{rear}'
        for i,angle in enumerate(angles):
            follow_turn(hand,'rotation_euler',i,angle,turn[i])
        # Foreshorten the raised hands where they recede behind the shell.
        for i,size in enumerate(tuple(hand.scale)):
            follow_turn(hand,'scale',i,size,f'-.16*{rear}' if strike or hit == 1 else '0')
