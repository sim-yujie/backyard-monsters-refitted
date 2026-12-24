"""Spurtz. Unit radius, facing +X."""
from math import pi, tau, sin, cos
import bpy
import numpy as np
import paint

# Mesh tag is the index of a flame or a non-flame deformation group.
STATIC, LIDS = -1, -2
parts = []


def mesh(name, points, material, kind=STATIC):
    n, m, _ = points.shape
    faces = [(i*m+j, i*m+(j+1)%m, (i+1)*m+(j+1)%m, (i+1)*m+j)
             for i in range(n-1) for j in range(m)]
    faces.extend((tuple(reversed(range(m))), tuple(range((n-1)*m, n*m))))
    data = bpy.data.meshes.new(name)
    data.from_pydata(points.reshape(-1, 3).tolist(), [], faces)
    data.materials.append(material)
    data.polygons.foreach_set('use_smooth', np.ones(len(faces), dtype=bool))
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.parent = root
    parts.append((data, points, kind))
    return data


def grid(n, m):
    return np.meshgrid(np.linspace(0, 1, n), np.arange(m)*tau/m, indexing='ij')


def xyz(x, y, z):
    return np.stack(np.broadcast_arrays(x, y, z), axis=-1)


def smooth(x):
    t = np.clip(x, 0, 1)
    return t*t*(3-2*t)


def radius(z):
    # A shallow bowl, round cheeks and a longer taper towards the crown.
    return 1.017*np.sqrt(np.maximum(.0001, 1-((z-.92)/np.where(z<.92, .92, 1.17))**2))


def linear(code):
    return tuple((v/255)**2.2 for v in bytes.fromhex(code))


def wash(name, colors, crease=.14, glow=.8):
    # Keep the three-tone matte lighting, modulate it by the painted heat map.
    mat = paint.skin(name, *(linear(c) for c in colors), mottling=.09, crease=crease)
    tree = mat.node_tree
    bsdf = tree.nodes['Principled BSDF']
    attr = tree.nodes.new('ShaderNodeAttribute')
    attr.attribute_name = 'ember_wash'
    for channel in ('Emission Color', 'Base Color'):
        inp = bsdf.inputs[channel]
        node = tree.nodes.new('ShaderNodeVectorMath')
        node.operation = 'MULTIPLY'
        tree.links.new(inp.links[0].from_socket, node.inputs[0])
        tree.links.new(attr.outputs['Color'], node.inputs[1])
        tree.links.new(node.outputs[0], inp)
    bsdf.inputs['Emission Strength'].default_value = glow
    return mat


def tint(data, value, stops):
    colors = np.array([linear(c) for _, c in stops])
    keys = [v for v, _ in stops]
    rgb = [np.interp(value, keys, channel) for channel in colors.T]
    field = data.color_attributes.new(name='ember_wash', type='FLOAT_COLOR', domain='POINT')
    field.data.foreach_set('color', np.stack([*rgb, np.ones_like(value)], -1).astype('f').ravel())


def shell():
    t, a = grid(112, 192)
    z = .92 + np.where(t<.5, .92, 1.17)*(-np.cos(pi*t))
    side = smooth((.70-np.cos(a))/.5)
    # Fluting follows the curls of rising fire, narrowing into bright filaments.
    u = a + .23*np.sin(4.8*z + 2*np.cos(a)) + .07*np.sin(8*z-2*a)
    wave = np.sin(9*u + z) + .46*np.sin(15*u-2*z) + .28*np.sin(25*u)
    ridge = smooth((z-.18)*1.8)*side
    # Carry narrow tongues down into the brow crease, without obscuring the eyes.
    fork = a+.082*np.sin(14*z)
    channel = np.cos(16*fork)+.55*np.sin(29*fork)
    brow = (1-side)*smooth((z-1.34-.44*np.abs(np.sin(a)))*5)
    r = radius(z)*(1+.031*wave*ridge+.037*channel*brow)
    body = mesh('Ember cup', xyz(r*np.cos(a), r*np.sin(a), z), fire)
    heat = z + ridge*(.19*wave+.06*np.sin(40*u)) - .52*(1-side)*smooth((z-.6)*3)*smooth((1.95-z)*3)
    heat += brow*(.22*channel+.14)
    tint(body, heat, [(0, '880606'), (.24, 'be0909'), (.40, 'dd1215'), (.56, 'e73105'),
                      (.82, 'f63401'), (1.26, 'ff7602'), (1.78, 'ffac02'), (2.15, 'ffed32')])


def tongues():
    for i in range(7):
        t, a = grid(56, 48)
        b = (i-.5)*tau/6 + (.23 if i==1 else -.23 if i==6 else 0)
        h = (2.36+.15*cos(2*b)+.045*sin(b)) if i else 2.88
        z = 1.08+(h-1.08)*t
        d = (.24+.46*smooth((t-.08)*1.4)) if i else 0
        r = (.49 if i else .67)*(1-t)**.95 + .001
        u = a + np.sin(4*t+b)
        wave = np.sin(3*u)+.55*np.sin(5*u+2*t)
        r *= 1+.085*wave+.1*np.sin(16*t+b)
        data = mesh('Crest', xyz(d*cos(b)+r*np.cos(a), d*sin(b)+r*np.sin(a), z), fire, i)
        tint(data, t+.142*wave*(1-t**5), [(0, 'f64006'), (.31, 'ff6b02'), (.59, 'ffa202'),
                                            (.75, 'ffea1f'), (.9, 'fff26a'), (1, 'fffec3')])


def strip(name, angle, z, depth, mat, kind=STATIC):
    r = radius(z)+depth
    return mesh(name, xyz(r*np.cos(angle), r*np.sin(angle), z), mat, kind)


def eyes():
    for sign in (-1, 1):
        t, a = grid(52, 28)
        f = np.maximum(.0001, np.sin(t*pi))**.62*(.68+.66*t)
        # Lid and luminous core share a sloping hinge line.
        for socket in (True, False):
            theta = .072+.90*t if socket else .122+.743*t
            height = .214 if socket else .144
            z = 1.208+.34*theta-sign*height*f*np.sin(a)
            depth = (.01 if socket else .048)*smooth(f*4)+(.076 if socket else .073)*f*np.cos(a)
            if socket:
                shade = strip('Eye recess', sign*theta, z, depth, fire, LIDS)
                tint(shade, -sign*np.sin(a), [(-1, 'ed5306'), (-.5, '981700'), (.5, '871400'), (1, 'f56800')])
            else:
                eye = strip('Incandescent eye', sign*theta, z, depth, light, LIDS)
                tint(eye, f*np.cos(a), [(0, 'ffb72e'), (.42, 'ffeb71'), (.79, 'fffa9a'), (1, 'fffed5')])
        # Pinched brow arcing into the temple.
        theta = .034+.99*t
        z = 1.253+.37*theta+f*.174-sign*.07*np.sin(a)*f
        brow = strip('Furrow', sign*theta, z, .105*f*np.cos(a), fire)
        tint(brow, -sign*np.sin(a), [(-1, 'bf3705'), (-.4, 'ff8000'), (.38, 'ffbf1d'), (1, 'ff9d02')])


def nose():
    t, a = grid(60, 64)
    z = 1.10-.157*np.cos(t*pi)
    f = np.sin(pi*t)**.95
    y = .218*f*np.sin(a)
    fold = np.cos(58*(z-.34*abs(y)))
    x = 1.004+(.19+.014*fold)*f*np.cos(a)
    nostril = np.exp(-((abs(y)-.139)/.038)**2 - ((z-1.056)/.024)**2)
    x -= .029*nostril
    data = mesh('Crinkled snout', xyz(x, y, z+.035*(y/.23)**2), fire)
    tint(data, t+.14*fold-.51*nostril, [(0, '9d1904'), (.3, 'd33703'), (.5, 'ff6d04'), (.72, 'ffae27'), (1, 'eb5700')])


def smile():
    t, a = grid(201, 28)
    theta = 2.16*(t-.5)
    x = abs(theta)/1.08
    f = smooth((1-x)/.23)**.48
    # Stagger the notches across the two edges like the broken lip of a coal.
    top = np.interp(x, [0, .18, .26, .36, .47, .55, .63, .69, .76, .84, .91, 1],
                       [.94, .91, .98, .87, .98, .94, 1.11, 1, 1.1, 1.22, 1.15, 1.39])
    low = np.interp(x, [0, .16, .29, .34, .44, .53, .61, .73, .77, .83, .89, 1],
                       [.70, .66, .57, .64, .58, .62, .56, .76, .67, .86, .83, 1.18])
    low -= .085*(1-x)**2
    top += .039*x
    for lip in (True, False):
        z = .5*(top+low)-(.5*(top-low)+(.061 if lip else 0))*f*np.sin(a)
        depth = (.075*f*np.cos(a) if lip else .043*smooth(f*5)+.077*f*np.cos(a))
        if lip:
            data = strip('Lip', theta, z, depth, fire)
            tint(data, np.sin(a), [(-1, 'd43e04'), (0, '9e1404'), (1, 'eb220c')])
        else:
            data = strip('Grin', theta, z, depth, light)
            tint(data, f*np.cos(a), [(0, 'ffac16'), (.55, 'ffc422'), (.88, 'ffea4d'), (1, 'fffdb8')])


def build():
    global root, fire, light
    root = bpy.data.objects.new('Ember', None)
    bpy.context.collection.objects.link(root)
    fire = wash('Fire', ('ffffff', 'fff1da', 'e1beac'))
    light = wash('White heat', ('ffffff', 'fffffe', 'fffbed'), .01, .87)
    shell()
    tongues()
    smile()
    eyes()
    nose()
    bpy.app.handlers.render_pre.append(foreshorten)
    return root


def foreshorten(scene):
    # The kit changes the turn pivot between cells after posing the row.
    if action == 'attack' and round(beat*5) in (2, 3):
        angle = -root.parent.rotation_euler.z
        # Show the length of the comet on the diagonals.
        deform(action, beat, sin(angle))
        root.rotation_euler.z = .22*sin(2*angle) if sin(angle) > 0 else 0


def pose(row, phase):
    global action, beat
    action, beat = row, phase
    deform(row, phase, 0)


def deform(row, phase, view):
    sx, sy, sz, rise, advance, sweep = 1, 1, 1, 0, 0, 0
    blink = 0
    sway = 0
    clock = phase*tau
    if row == 'idle':
        # A sideways chuckle and a quick squeeze of both lids at the bottom.
        breath = sin(clock)
        sx = sy = 1-.041*breath
        sz = 1+.056*breath
        rise = .068*(1-cos(clock))
        sway = .094*sin(clock*2)
        blink = max(0, cos(clock-5*pi/4))**10
        root.rotation_euler.z = .135*breath
    else:
        root.rotation_euler.z = 0
    if row == 'walk':
        sx, sy, sz, rise, sweep = [(1.22, 1.22, .8, 0, .12), (.92, .97, 1.066, .13, .15),
                                   (1, 1, .96, .38, .52)][round(phase*6)%3]
    elif row == 'attack':
        sx, sy, sz, advance, sweep = [
            (1.2, 1.23, .79, -.06, .24), (1.1, 1.13, 1.083, 0, .21),
            (1, 1, 1, 0, 0), (1.04, 1.21, .97, .55, .45),
            (1.02, 1.03, 1.044, 0, .08)][round(phase*5)]
        blink = .48 if phase == 0 else 0
        # Painter swings the plume over the far shoulder as the charge turns away.
        if round(phase*5) == 2:
            back = (.16-view)/.64
            swing = smooth(back)
            rise = .052*view*(1-view**4)
            sweep = (1.56-2.94*swing)*(1-.36*view**6)
            advance = (.33-.70*swing)*(1-view**4)
            sz = .82+.068*view**2+.10*swing
            sy = 1.16-.16*swing
            sx = 1.31-.17*swing
        if round(phase*5) == 3:
            # In the follow-through the painted ball recedes sharply as it
            # goes straight away, while the rear diagonals still show its flank.
            away = smooth((-view-.59)/.41)
            flank = smooth(-view/.63)*(1-away)
            advance = .51*(1-view**2)-.52*flank
            sweep = .72-2.22*flank-1.29*away
            sx = 1.08+.14*abs(view)+.16*flank
            sy = 1.21+.28*view+.30*flank-.08*away
            sz = .92+.16*view-.04*view**2+.075*flank-.076*away
    sx *= .953
    sy *= .972
    for data, points, kind in parts:
        x, y, z = points.transpose(2, 0, 1)
        if kind >= 0:
            t = np.linspace(0, 1, len(z))[:, None]
            k = kind*2.4
            # Travelling bends and alternating tip lengths, anchored at the roots.
            z = z + .106*t**2*(sin(2*clock+k)+.5*sin(clock-k))
            z = z+.028*sweep*t*np.cos(14*t+k-clock)
            curl = t*(1-.16*abs(sweep))
            x = x+.095*curl*np.sin(14*t+k-clock+1.5)
            y = y+.108*curl*np.cos(14*t+k*.75-clock)
        if kind == LIDS:
            hinge = 1.208+.34*np.abs(np.arctan2(y, x))
            closed = hinge+(z-hinge)*(1-.94*blink)
            depth = 1+(radius(closed)-radius(z))/np.hypot(x, y)
            x, y, z = x*depth, y*depth, closed
        p = xyz(advance + sx*x - sweep*np.maximum(0, (z-.72)/2.14)**1.4,
                sy*y+sway*z*.65, sz*z + rise + .035)
        data.vertices.foreach_set('co', p.astype('f').ravel())
        data.update()
