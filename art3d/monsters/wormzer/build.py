"""Wormzer. Local dimensions in battle pixels, +X towards the bite."""
from math import pi, tau, sin, cos, radians
import bpy
from mathutils import Vector as V
import paint


def link(name, parent=None, mesh=None):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    return obj


def rgb(h):
    return tuple((v / 255)**2.2 for v in bytes.fromhex(h))


def skin(name, high, mid, low):
    mat = paint.skin(name, rgb(high), rgb(mid), rgb(low), mottling=.085, crease=.93)
    # Narrow lights along the ridges; keep the flanks in the middle wash.
    for node in mat.node_tree.nodes:
        if node.type == 'MAP_RANGE' and abs(node.inputs['From Min'].default_value-.48)<.001:
            node.inputs['From Min'].default_value = .59
            node.inputs['From Max'].default_value = 1.04
    if name in ('Rose','Hood','Socket rim','Horn','Tongue','Enamel'):
        tree = mat.node_tree
        brush, mix = paint._brushes(tree)
        normal = brush("NewGeometry", {}, "Normal")
        light = brush("VectorMath", {0:normal,1:(-.33,-.79,.514)}, "Value", operation="DOT_PRODUCT")
        mark = brush("MapRange", {"Value":light,"From Min":.934,"From Max":.998},
                     interpolation_type="SMOOTHSTEP")
        grain = brush("TexNoise", {"Scale":19,"Detail":2})
        broken = brush("MapRange", {"Value":grain,"From Min":.35,"From Max":.65,
                                   "To Min":.06,"To Max":1.08})
        fleck = brush("Math",{0:mark,1:broken},operation="MULTIPLY")
        channel = tree.nodes["Principled BSDF"].inputs["Emission Color"]
        color = channel.links[0].from_socket
        tint = (1,.87,.56,1) if name in ('Horn','Enamel') else (1,.56,.56,1)
        tree.links.new(mix(color,tint,fleck,"ADD"),channel)
    return mat


def loft(name, parent, material, sections, n=40, smooth=1):
    verts, faces, dents = [], [], []
    for j, section in enumerate(sections):
        for i in range(n):
            p, crease = section(tau*i/n)
            verts.append(p)
            dents.append(crease)
            if j:
                a = (j-1)*n+i
                b = (j-1)*n+(i+1)%n
                faces.append((a, b, b+n, a+n))
    k = len(verts)-n
    faces.extend([tuple(reversed(range(n))), tuple(range(k, k+n))])
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(material)
    mesh.attributes.new('crease', 'FLOAT', 'POINT').data.foreach_set('value', dents)
    mesh.polygons.foreach_set('use_smooth', [True]*len(faces))
    obj = link(name, parent, mesh)
    if smooth:
        obj.modifiers.new('Soften', 'SUBSURF').levels = smooth
        obj.modifiers[-1].render_levels = smooth
    return obj


def spike(name, parent, a, b, r, mat):
    start, d = V(a), V(b)-V(a)
    u = d.cross(V((0,1,0))).normalized()
    v = d.normalized().cross(u)
    def ring(t, w):
        return lambda f: (start+t*d+r*w*(u*cos(f)+v*sin(f)), max(0,.35-t))
    if mat.name == "Horn" and name != "Neck scale":
        def rim(t,w,dent):
            def roll(f):
                bulge = w+.067*cos(11*f)
                if name == "Chin":
                    bulge *= 1-.37*cos(f)**2
                return (start+t*d+r*bulge*(u*cos(f)+v*sin(f)),dent)
            return roll
        loft("Horn socket",parent,collar,[rim(*p) for p in [
            (-.42,.6,.18),(-.17,1.29,0),(-.07,1.32,0),(-.02,1.16,.8),
            (.04,1.24,.08),(.13,1.19,0),(.175,.93,.43)]],48,1)
    return loft(name, parent, mat, [ring(*p) for p in
        [(-.1,.6),(.02,.99),(.22,1),(.62,.69),(.96,.14),(1,.035)]], 20)


def trunk(length, arch, lift, sway, width, curl=0, wave=0):
    def section(t, w, crease):
        x = -length*t + .54*sin(pi*t)*sin(wave-5*t) if wave else -length*t
        z = -4.4*t+arch*sin(pi*t)-lift*(1-cos(pi*t))/2
        y = sway*t*t
        def ring(f):
            # Pleated seams curl up the flanks, with dimples at the pinches.
            pinch = (.5+.5*sin(9*f+14*t))**4
            r = w*width*(1+.26*max(0,lift/5)*max(0,1-t*2))*(1+.026*cos(4*f+10*t)-.14*pinch*(.2+crease))
            u = x+.22*sin(3*f+3*t)+.43*sin(f+4*t)+.09*cos(7*f+9*t)
            return ((u,y+r*cos(f),z+r*sin(f)),crease+.16*pinch)
        return ring

    sections = [section(.058,2,.5),section(.122,4.86,.18)]
    for i,w in enumerate([5.49,5.56,4.63,3.68]):
        for k, scale, crease in [(0,.8,.87),(.06,.88,.36),(.25,1.02,0),
                                 (.58,1.065,0),(.9,.93,.14)]:
            sections.append(section((1+i+k)/5,w*scale,crease))

    def hook(dx,dz,angle,w,dent):
        a = radians(angle)
        p = V((-length-dx,sway-.24*dx,-4.4-lift+dz))
        def ring(f):
            v = V((sin(a)*sin(f),cos(f),cos(a)*sin(f)))
            return (p+w*v,dent)
        return ring
    for args in [(0,0,8,2.6,.8),(.4,.06,15,2.84,.1),(1.32,.5,32,2.35,0),
                 (1.72,.98,50,1.48,.83),(2.08,1.22,54,1.8,.05),(2.6,2,73,1.43,0),
                 (2.79,2.52,80,.84,.65),(2.81,2.86,88,1.06,.04),
                 (2.78,3.88+curl,98,.64,0),(2.32,4.83+curl,117,.12,.06)]:
        sections.append(hook(*args))
    return list(reversed(sections))


def fold(name, parent, mat, path):
    """Sweep a tapered roll. The radius can swell independently at each knot."""
    points = [V(p[:3]) for p in path]
    sections = []
    for i, (p, knot) in enumerate(zip(points, path)):
        d = (points[min(i+1,len(path)-1)]-points[max(0,i-1)]).normalized()
        if not i:
            u = d.orthogonal().normalized()
        v = d.cross(u).normalized()
        u = v.cross(d)
        sections.append(lambda f, p=p, u=u, v=v, r=knot[3]:
                        (p+r*(cos(f)*u+sin(f)*v), 0))
    return loft(name,parent,mat,sections,14,1)


def pad(name, parent, mat, center, size, angle=0):
    def ring(t):
        return lambda f: ((sin(t),cos(t)*cos(f),cos(t)*sin(f)),0)
    obj = loft(name,parent,mat,[ring(i*pi/12) for i in range(-6,7)],24)
    obj.location = center
    obj.scale = size
    obj.rotation_euler.z = radians(angle)
    return obj


def mouth(f):
    # Flatten the bottom of the opening and pull its corners back
    # to wrap the lip around the head.
    y = 5.12*cos(f)*(1-.24*sin(f))
    z = -.48+3.78*sin(f)*(1+(.18 if sin(f)>0 else .63)*cos(f)**2)
    return V((5.24-.087*y*y,y,z))


def face(plum, gold):
    global eyes, tongue
    wine = skin("Gums","a33539","68132a","2d050b")
    throat = skin("Gullet","480e1a","21050a","120308")
    ivory = skin("Enamel","fff6c9","e7c18c","794225")
    berry = skin("Tongue","ff93a6","cc314c","710d27")
    socket = skin("Socket","682040","3e0922","220716")
    amber = skin("Ember","fff696","ff8e05","e33603")
    amber.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 1.25
    core = skin("Gold","ffffcd","fff791","ffba24")
    core.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 2.5
    def hood(x,w,h,dent):
        def ring(f):
            r = 1+.018*cos(10*f+x)+.014*sin(7*f-x)
            return ((x,w*r*cos(f)*(1-.22*sin(f)),h*r*sin(f)),dent)
        return ring

    def lip(dx, scale, dent, groove=0):
        def ring(f):
            x,y,z = mouth(f)
            k = scale+groove*cos(22*f+.7*sin(9*f))
            return ((x+dx,y*k,z*k),dent)
        return ring
    skull = [hood(*p) for p in [
        (-4,3,3,0),(-3.1,6.25,5.8,.3),(-2.65,6.97,6.5,0),
        (-2.15,6.7,6.1,.65),(-1.4,7.23,6.85,.08),(.4,7.21,7,0),
        (1.6,6.75,6.62,.18),(2.9,5.5,6.4,0)]]
    skull += [lip(*p) for p in [
        (-1.1,1.29,.4),(-.42,1.31,0,.032),(.02,1.26,.1,.022),
        (-.17,1.18,.74),(.16,1.15,.08,.018),(.23,1.06,0,.014),
        (.18,1,.27),(-.12,.98,.25),(-.6,.94,.24),(-1.3,.95,.12)]]
    skull += [hood(1.36,4.6,3.65,.15),hood(1.24,3,2,.2),hood(1.1,.7,.55,.4)]
    obj = loft("Hood and throat",head,plum,skull,88,1)
    obj.data.materials.append(wine)
    obj.data.materials.append(throat)
    for p in obj.data.polygons:
        if p.index >= 16*96:
            p.material_index = 2
        elif p.index >= 14*96:
            p.material_index = 1

    # Stagger tooth heights and angles in both jaws.
    for s, heights in [(1,[1.18,1.7,1.54,1.98,1.5,1.92,1.45,1.24]),
                       (-1,[1.8,1.39,1.49,1.63,1.4,1.7,1.46,1.9])]:
        for i,h in enumerate(heights):
            f = pi/2*s+(i-3.5)*(.342 if s>0 else .272)
            x,y,z = mouth(f)
            base = (x-.64,y,z+s*.19)
            tip = (x+.06,y*.95+.12*sin(i*4),z-s*h)
            spike("Fang",head,base,tip,.597,ivory)
    def tongue_ring(x, w, h, z):
        return lambda f: ((x,w*cos(f),z+h*sin(f)-.34*sin(f)**2*max(0,1-6*cos(f)**2)),0)
    tongue = loft("Tongue",head,berry,[tongue_ring(*p) for p in [
        (.95,2,.55,-2.35),(2,3.55,1.35,-2.24),(3.7,3.54,1.88,-2),
        (4.4,2.72,1.4,-1.85),(4.58,1.1,.7,-2)]],48,1)
    eyes = []
    for s in (-1,1):
        def cheek(path):
            fold("Fold",head,plum,[(x,s*y,z,r) for x,y,z,r in path])
        cheek([(.3,1.4,5.8,.35),(1.6,3.3,5.27,1.25),
               (1.59,5.35,3.5,1.1),(.35,6.74,1,.96),(-.15,6.8,-2.9,.75)])
        cheek([(3.3,2.25,4.4,.28),(3.36,3.62,3.78,.75),
               (3.35,4.94,2.15,.66),(2.23,5.94,-.16,.6),(1.57,6,-2.8,.35)])
        pad("Eye hollow",head,socket,(3.62,s*2.08,4.33),(.87,1.49,1.11),s*24)
        eye = link("Blink",head)
        eye.location = (4.28,s*2.31,4.38)
        eye.rotation_euler.z = radians(s*24)
        eyes.append(eye)
        pad("Fire",eye,amber,(0,0,0),(.56,1.02,.73))
        pad("Glint",eye,core,(.5,0,.04),(.16,.38,.26))
        cheek([(4.26,.26,4.61,.24),(4.52,.86,4.85,.57),
               (4.37,1.56,5.12,.76),(3.66,2.78,5.57,.71),(2.5,3.69,4.12,.35)])
        cheek([(4.48,1.18,4.04,.14),(4.3,2.13,3.54,.34),
               (3.95,2.9,3.62,.28),(3.31,3.38,4.08,.15)])
        cheek([(4.53,.32,4.81,.32),(4.89,.51,4.05,.43),(5,.75,3.37,.2)])
        cheek([(2.51,5.31,-4.03,.33),(2.83,4.25,-5.48,.84),
               (3.29,2.14,-5.93,.72),(3.42,0,-5.91,.38)])
    for i in range(-6,7):
        f = pi/2+i*.235
        y,z = cos(f)*(1-.21*sin(f)),sin(f)
        spike("Neck scale",head,(-2.13,6.51*y,6.42*z),
              (-3.89,7.68*y,7.24*z),.79-.033*abs(i),gold)


def build():
    global root, body, head, rings, collar
    root = link("Wormzer")
    offset = link("Lift", root)
    body = link("Spine", offset)
    body.scale = (.1,)*3
    head = link("Hood", body)
    pink = skin("Rose", "ff95be","ce3288","760950")
    plum = skin("Hood", "e06eae","931d6d","490940")
    collar = skin("Socket rim","dc80a4","77255b","3b083a")
    gold = skin("Horn", "ffe5a1","c67e38","74321b")
    rings = loft("Rings", body, pink, trunk(18,1,0,-2,1))
    face(plum,gold)
    spike("Crown",head,(0,0,6.34),(-.55,0,9.9),2.1,gold)
    spike("Chin",head,(3.45,0,-6.13),(6.35,0,-9.39),2.09,gold)
    for s in [-1,1]:
        spike("Tusk",head,(1.06,s*6.62,-3.18),(2.2,s*9.7,-6.5),1.85,gold)
    return root


def drive(obj, channel, axis, expression):
    driver = obj.driver_add(channel, axis).driver
    var = driver.variables.new()
    var.name = 'a'
    var.type = 'SINGLE_PROP'
    var.targets[0].id = root.parent
    var.targets[0].data_path = 'rotation_euler[2]'
    driver.expression = expression



def heading(obj, points, channel='rotation_euler', axis=2):
    # A smooth cyclic curve through the key views. The face leads the turn
    # while the hind segments trail behind, as in the painted rotation.
    drive(obj, channel, axis, '-a')
    curve = obj.animation_data.drivers[-1]
    for mod in list(curve.modifiers):
        curve.modifiers.remove(mod)
    curve.keyframe_points.clear()
    for c, correction in points:
        curve.keyframe_points.insert(radians(c*12), radians(correction) if channel == "rotation_euler" else correction/10)
    curve.update()


def pose(row_name, phase):
    if not root.animation_data:
        root["lift"] = 0.0
        heading(root, [(-2,-6),(0,-29),(4,-4),(8,38),(10,57),(11,57),(12,48.5),(13,39.5),(14,34),(15,28),
                       (19,37),(21,26),(23,16),(26,2),(28,-6),(30,-29),(34,-4)])
        heading(head, [(-2,-11),(0,-14),(4,-15),(8,-28),(10,-25),(11,-9),(12,-8),(13,-3),(15,11),
                       (19,12),(22,7),(24,0),(27,-6),(30,-14),(34,-15)])
        offset = body.parent
        # The painted heads sit higher in the forward-facing cells.
        shifts = [(-2,.8,.2),(0,-1.7,.25),(3,-4,2.5),(5,-3.6,4.1),(8,-2.6,5.25),
                  (10,-1.8,5.2),(11,-.1,5.1),(12,.9,4.9),(13,2.6,4.1),(15,2.65,1.6),(18,2.2,.3),
                  (20,1.9,1.2),(21,3,1.45),(22,4.4,2),(23,3.2,2),(25,-.65,1.8),(27,.6,.7),
                  (28,.8,.2),(30,-1.7,.25),(33,-4,2.5)]
        heading(root, [(c,x*cos(radians(c*12))) for c,x,z in shifts], 'location', 0)
        heading(root, [(c,x*sin(radians(c*12))) for c,x,z in shifts], 'location', 1)
        heading(root, [(c,z) for c,x,z in shifts], 'location', 2)
        # A foreshortened lunge still shows the long side of the body.
        root["strike"] = 0.0
        def action(channel, axis, expression, key):
            drive(offset,channel,axis,expression)
            var = offset.animation_data.drivers[-1].driver.variables.new()
            var.name = key
            var.type = 'SINGLE_PROP'
            var.targets[0].id = root
            var.targets[0].data_path = f'["{key}"]'
        action("location",2,"lift*(0.38+0.62*max(0,-sin(a))-0.4*max(0,sin(a)))","lift")
        # Raise the stretched pose to allow for its deeper footprint.
        action("delta_location",2,
               "strike*(.225*max(0,sin(a+.14))**2+.104*max(0,-sin(a+.79))**4)",
               "strike")
        action("rotation_euler",1,"-strike*.078*max(0,sin(a+.42))**4","strike")
        action("rotation_euler",2,"strike*.205*max(0,sin(a+.25))**6","strike")
        action("location",1,"-strike*.425*max(0,sin(a+.25))**6","strike")
        drive(body,'rotation_euler',1,'-0.066*max(0,sin(a))')
    x,z,length,arch,tilt,width = 5.6,8.3,18.95,1.53,11,1
    gape,blink,sway,curl,roll,wave = 1,1,-.7,0,0,0
    root["lift"] = 0.0
    root["strike"] = 0.0
    t = tau*phase
    if row_name == "idle":
        breath = sin(t)
        lean = 1-cos(t)
        z += .48*breath
        x -= .29*lean
        arch += .57*breath
        width += .041*breath
        length -= .55*lean
        sway += 1.22*lean
        gape += .034*breath
        tilt += 4*breath+1.6*lean
        roll = 3.7*lean
        blink = (.07 if phase == .625 else .76 if phase == .75 else 1)
        curl = .8*sin(2*t)
    elif row_name == "walk":
        # Two pulses per stride, alternating the side carrying the weight.
        wave = 2*t+.3
        x,z,length,arch,tilt,width = [
            (6.15,8.25,21,.25,10,.94),
            (5.51,8.44,17.35,2.53,14,1.05),
            (5.84,8.19,19.65,1.55,9,.98)][round(phase*6)%3]
        roll = 4*cos(t)
        sway += 1.55*cos(t)
        gape = .97+.045*cos(2*t)
        curl = .62*sin(wave)
    else:
        # Gather, lift the whole forebody, strike, follow through and recoil.
        x,z,length,arch,tilt,width,gape,sway = [
            (4.84,7.7,18.2,.84,5,1,.89,-.8),
            (5,13.06,17.46,-1.97,34,1,1.19,-2.2),
            (9.82,8.48,23.95,.52,9,.87,.96,-1.42),
            (8.68,8.72,25.14,.58,13,.87,1.04,-.94),
            (5.24,8.04,19.56,1.03,8,.97,.97,.21)][round(phase*5)]
        if phase == .2:
            root["lift"] = -.35
            curl = .2
        elif phase in (.4,.6):
            root["strike"] = 1.0
            curl = -.4
    root.update_tag()
    for eye in eyes:
        eye.scale.z = blink
    tongue.location.z = .31*sin(t)+.06*roll
    head.scale = (1,.97,gape)
    head.rotation_euler.x = radians(roll)
    body.location = (x*.1,0,z*.1)
    head.rotation_euler.y = -radians(tilt)
    sections = trunk(length,arch,z-8.3-root["strike"]*1.13,sway,width,curl,wave)
    points = [fn(tau*i/40)[0] for fn in sections for i in range(40)]
    for vert,co in zip(rings.data.vertices,points):
        vert.co = co
    rings.data.update()
