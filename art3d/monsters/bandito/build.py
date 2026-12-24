"""Bandito. Construction dimensions in battle pixels, facing +X."""
from math import cos, sin, pi, tau
import bpy
from mathutils import Vector as V
import paint

X, Y, Z = V((1, 0, 0)), V((0, 1, 0)), V((0, 0, 1))


def rgb(code):
    return tuple((v / 255)**2.2 for v in bytes.fromhex(code))


def build():
    global root, head, tail, mats
    root = bpy.data.objects.new("Bandito", None)
    root.scale.z = .918
    bpy.context.scene.collection.objects.link(root)
    head = bpy.data.objects.new("Neck", None)
    bpy.context.scene.collection.objects.link(head)
    head.parent = root
    tail = bpy.data.objects.new("Haunch", None)
    bpy.context.scene.collection.objects.link(tail)
    tail.parent = root
    mats = {}

    def wash(name, tones, strength=.97, *, form=None):
        mat = paint.skin(name, *map(rgb, tones.split()), crease=strength,
                         mottling=.055, crease_color=rgb('082019') if form else None)
        mats[name] = mat
        if form:
            model_light(mat, *form)

    # Portrait forearm shadow, midtone and light, with the higher values
    # compressed less than in the portrait for the small battle cells.
    wash('leaf', 'c9d86c 506c26 0b241d')
    wash('muscle', 'dfe76a 587322 081f1c', form=(.94,.48,-.055))
    wash('joint', '9fb246 3d5419 091b17', form=(.83,.42,-.16))
    wash('thigh', 'abc049 4a611d 091d18', form=(.93,.45,-.11))
    wash('back', '8ea640 36501b 0a211a', form=(.71,.39,-.2))
    wash('tail', 'aac047 405c1e 0b261e', form=(.53,.74,-.11))
    wash('belly', 'f6e0aa b4855a 46261d', form=(.92,.24,.025))
    wash('scute', 'cbd862 4d6621 0a231d', form=(.94,.4,-.12))
    wash('sinew', 'd6e484 778e38 17301f', form=(.83,.40,.14))
    wash('hide', 'abc14b 38511b 0e2415')
    wash('rib', 'ffefae d49b51 824221')
    wash('bone', 'fff5cf ffe5ac ab6334', .4)
    wash('fin', 'e667cb 901a76 350334')
    wash('gold', 'ffea2a ff9800 f55e00', .1)
    wash('dark', '33162a 140716 0b0310')
    wash('moss', 'abc051 3f5b28 0e281b')
    wash('fold', '7f953c 36481b 11200e')
    wash('socket', '825027 482215 250e12')
    wash('gums', 'ff8470 a81c22 5e0c16')
    wash('gleam', 'ffffff ffffff ffffda', 0)
    wash('throat', 'ff5a34 c82417 5b0c10', .48)
    for mat in mats.values():
        for node in mat.node_tree.nodes:
            if node.bl_idname == "ShaderNodeTexNoise":
                node.inputs["Scale"].default_value *= 5
    return root


def model_light(mat, key, gradient, bias):
    """Combine the kit key with a signed height painted on each muscle.

    Modify the light coordinate before the three washes so the kit's contact
    shade and grazing-angle glaze still darken the edges of the lit planes.
    """
    tree = mat.node_tree
    node, _ = paint._brushes(tree)
    light = next(n for n in tree.nodes if n.bl_idname == "ShaderNodeVectorMath"
                 and n.operation == "DOT_PRODUCT").outputs["Value"]
    target = light.links[0].to_socket
    height = node("Attribute", {}, "Fac", attribute_name="plane")
    wash = node("Math", {0: height, 1: gradient, 2: bias}, operation="MULTIPLY_ADD")
    tree.links.new(node("Math", {0: light, 1: key, 2: wash}, operation="MULTIPLY_ADD"), target)
    # Roll off the colour sooner across the flanks of each muscle.
    for n in tree.nodes:
        if n.bl_idname == "ShaderNodeLayerWeight":
            edge = n.outputs["Facing"].links[0].to_node
            edge.inputs["From Min"].default_value = .09
            edge.inputs["From Max"].default_value = .78


class Sculpt:
    def __init__(self):
        self.v, self.f, self.m, self.c, self.plane = [], [], [], [], []

    def finish(self, parent, name):
        mesh = bpy.data.meshes.new(parent.name)
        mesh.from_pydata(self.v, [], self.f)
        for mat in mats.values():
            mesh.materials.append(mat)
        mesh.polygons.foreach_set('material_index', self.m)
        mesh.polygons.foreach_set('use_smooth', [True]*len(self.f))
        mesh.attributes.new('crease', 'FLOAT', 'POINT').data.foreach_set('value', self.c)
        mesh.attributes.new('plane', 'FLOAT', 'POINT').data.foreach_set('value', self.plane)
        if name in bpy.data.objects:
            obj = bpy.data.objects[name]
            old, obj.data = obj.data, mesh
            bpy.data.meshes.remove(old)
        else:
            obj = bpy.data.objects.new(name, mesh)
            bpy.context.scene.collection.objects.link(obj)
            obj.parent = parent
        return obj

    def sweep(self, mat, rings, ref=Y, n=16, lobes=0, depth=0, scales=0, belly=False, top=None):
        # Each ring specifies a centre, two radii and optional stain.
        start = len(self.v)
        slot = list(mats).index(mat)
        for i, (p, a, b, *tone) in enumerate(rings):
            t = (rings[min(i+1, len(rings)-1)][0]-rings[max(0, i-1)][0]).normalized()
            v = t.cross(ref).normalized()
            u = v.cross(t)
            for j in range(n):
                angle = tau*j/n
                groove = (.5-.5*cos(lobes*angle))**3
                d = (u*(a*cos(angle)) + v*(b*sin(angle)))*(1-depth*groove)
                # For a bent spine use the local dorsal direction. For a
                # muscle blend axial height with the roll across its surface.
                plane = 0
                if scales:
                    plane = sin(angle)
                    # Stagger rows of shields along the dorsal surface.
                    a1 = cos(angle*scales + pi*(i/3))
                    a2 = cos(angle*scales - pi*(i/3))
                    border = (.5+.5*max(a1,a2))**5
                    # Roll the ventral plates up onto the visible lip.
                    if not belly or sin(angle) > -.4:
                        d *= 1.016-.037*border
                        groove += 3.6*border
                    else:
                        d *= 1.025-.031*cos(tau*i/8)
                        groove += (.5+.5*cos(tau*i/8))**4*3
                elif top is not None:
                    plane = .72*top[i]+.52*d.normalized().z
                self.plane.append(plane)
                self.v.append(tuple(.1*(p+d)))
                stain = (tone[0] if tone else 0)+depth*groove*2
                if mat in ('muscle', 'scute', 'joint', 'thigh'):
                    # Glaze insertions and the shadowed lip of each bundle.
                    stain += .35*max(0, -plane)**2 + .17*abs(2*i/(len(rings)-1)-1)**4
                if mat == 'belly':
                    stain += .53*cos(angle)**4
                self.c.append(min(1,stain))
                if i:
                    k = start+i*n+j
                    l = start+i*n+(j+1)%n
                    self.f.append((k-n, l-n, l, k))
                    plate = belly and sin(angle+pi/n) < -.36-.64*max(0,(27-i)/18)
                    self.m.append(list(mats).index('rib') if plate else slot)
        end = len(self.v)
        self.f.extend((tuple(reversed(range(start,start+n))), tuple(range(end-n,end))))
        self.m.extend((slot,slot))

    def oval(self, mat, p, r, axis=Z, ref=X, **kw):
        rings = []
        count = 12
        for i in range(count+1):
            a = pi*((i+.04)/(count+.08)-.5)
            rings.append((V(p)+axis.normalized()*r[2]*sin(a), r[0]*cos(a), r[1]*cos(a)))
        sign = 1 if axis.z >= 0 else -1
        self.sweep(mat, rings, ref, top=[sign*sin(pi*(i/count-.5)) for i in range(count+1)], **kw)

    def hook(self, mat, p, mid, end, w, h, ref=Y, **kw):
        rings = []
        for i in range(10):
            t = i/9
            r = (1.01-t)**.74*(.84+.65*sin(pi*t)**.7)
            rings.append((V(p)*(1-t)**2+V(mid)*(2*t*(1-t))+V(end)*t*t, w*r, h*r))
        self.sweep(mat, rings, ref, **kw)


def arc(b, mat, controls, width, ref=X, **kw):
    # Rounded ridge, tapering at both ends
    rings = []
    for i,p in enumerate(controls):
        r = width*(.23+.77*sin(pi*i/(len(controls)-1))**.48)
        rings.append((V(p), r, r))
    sign = 1 if rings[-1][0].z > rings[0][0].z else -1
    b.sweep(mat, rings, ref, n=12, top=[sign*(2*i/(len(rings)-1)-1) for i in range(len(rings))], **kw)


def mask(b, blink, gape):
    o, h = b.oval, b.hook
    o('hide', (-.25,0,0), (2.96,3.12,3.11), n=28)
    o('leaf', (.95,0,.12),(2,3,2.68), n=32)
    # Recessed orbit, warm sclera and a domed amber lens. Wrap the slit onto
    # the dome so it keeps contact even at grazing angles.
    eye = .98-blink*.91
    o('socket', (1.97,0,.24), (1.37,2.55,1.71), n=36)
    o('rib', (2.26,0,.21), (1.37,2.37,1.48*eye), n=36)
    o('gold', (2.5,0,.21), (1.39,1.91,1.49*eye), n=36)
    slit = []
    for i in range(17):
        a = (i/16-.5)*2.21
        slit.append((V((2.5+1.38*cos(a),0,.21+1.41*sin(a)*eye)),
                     .53*(1.01-(a/1.11)**2)**.69, .128))
    b.sweep('dark', slit, Y, n=20)
    if blink < .6:
        o('gleam', (3.76,-.54,.81*eye),(.23,.33,.31))
    # Eyelid folds and frown, swept down in the centre
    for i in range(3):
        pts = []
        for j in range(-12,13):
            t = j/12
            z = 1.39 + i*.59 + .39*sin(t*t*pi*1.45) - blink*(1.16-i*.24)
            x = 3.27-i*.65-1.97*t*t
            pts.append((x,t*(2.91-.32*i),z))
        arc(b, 'leaf' if i!=1 else 'hide', pts, [.52+blink*.24,.45,.42][i])
    arc(b,'leaf',[(3.04-1.6*(j/10)**2,2.81*j/10,
                   -1.17+1.36*(j/10)**2+.54*blink) for j in range(-10,11)], .36)
    if blink:
        o('leaf',(2.26,0,.79),(1.28,2.48,1.22*blink))
    if gape:
        o('socket',(.57,0,-2.67-gape),(1.66,2.22,1.45+gape))
        o('throat',(1.21,0,-2.57-gape),(1.38,1.93,1.26+gape))
        o('dark',(1.61,0,-2.47-gape),(.99,1.51,.73+gape*.8))
        o('gums',(2.21,0,-2.61-1.85*gape),(.73,1.22,.67))
        o('hide',(.96,0,-3.57-2*gape),(1.76,2.13,.76))
        o('throat',(1.69,0,-3.04-2*gape),(1.12,1.78,.59))
        for i in (-1.35,-.68,0,.68,1.35):
            p = V((2.37-.23*i*i,i,-3.34-2*gape))
            h('bone',p,p+Z*.68,p+Z*1.12,.27,.32)
    o('hide', (1.95,0,-1.7), (1.43,2.17,1.17))
    o('leaf',(3,0,-1.85),(.67,1.17,.75))
    h('fin', (.41,0,2.26), (-.21,0,4.24), (-1.53,0,5.15), .58,1.16,
      lobes=6,depth=.09,n=30)
    for s in (-1,1):
        y = Y*s
        horn = V((.9,1.98*s,1.92))
        o('fold',horn,(.93,.93,.75))
        h('bone', horn, horn+X*.53+y*.93+Z*1.16, horn+y*1.03+Z*2.08,.61,.64,X)
        for i in range(2):
            p = V((.65,(2.75-i*.21)*s,.16-i*.83))
            h('fin' if i==0 else 'rib', p,p+y*.76,p+y*1.31+Z*.81-X*.36,.48,.46,X)
        arc(b,'leaf',[(1.13,2.81*s,.12),(1.73,s*2.72,-.37),
                      (2.48,s*2.05,-.88),(2.94,s*1.49,-1.32),
                      (3,s*1.11,-2.17),(2.97,s*.82,-2.82)],.38)
        o('fold',(3.57,.46*s,-1.84),(.17,.28,.5), Z-.33*y)
        o('socket',(3.67,.46*s,-1.88),(.09,.166,.37),Z-.33*y)
        o('moss',(1.81,2.21*s,-1.26),(1.18,1,.78))
        h('bone', (1.9,s*2.26,-1.28), (2.91,s*3.27,-3.64),
          (2.32,s*2.19,-7.87), .92,1.02, n=32,lobes=8,depth=.031)
        h('bone', (2.66,s*.65,-2.35), (3.07,s*.65,-3.4), (2.91,s*.69,-4.23), .39,.46)


def smooth(path, f):
    i = min(int(f),len(path)-2)
    t = f-i
    a,b,c,d = [path[min(max(0,j),len(path)-1)] for j in range(i-1,i+3)]
    return b+.5*t*((c-a)+t*((2*a-5*b+4*c-d)+t*(3*(b-c)+d-a)))


def spine(b, chest, face, hip, wag, rake):
    # The same spline locates the scales and fins. Its fourth coordinate is radius.
    def knot(p,r):
        return V((*p,r))

    # Sweep down out of the hips and flatten into a long ground curve.
    # Only the last few joints turn back up and in.
    sweep = Sculpt()
    span = 7.25 if rake else 9.32
    path = [knot(V((hip.x-span*x, y+.33*wag*w, z+wag*.58*w)),r)
            for x,y,z,w,r in [
                (.78,-.92,11.92,1,.018),(.96,-.64,9.94,.94,.85),
                (1,-.38,7.38,.79,1.36),(.91,-.16,5.06,.6,1.85),
                (.75,-.02,3.9,.4,2.24),(.52,0,3.59,.19,2.49),
                (.26,0,4.09,0,2.65)]]
    path += [knot(hip,2.82),knot(hip.lerp(chest,.5),3.7),
             knot(chest,4.47),knot(chest.lerp(face,.44),3.88),knot(face,2)]
    rings = []
    for i in range(111):
        p = smooth(path,i/10)
        rings.append((p.xyz,p.w,p.w))
    # Overlap the two sweeps at the mobile hip joint.
    sweep.sweep('tail',rings[:71],Y,n=96,scales=17,lobes=4,depth=.065,belly=True)
    b.sweep('back',rings[68:],Y,n=128,scales=23,depth=.055)
    # Shingled back muscles framing the crest, tapered into the haunches.
    for f, width in [(7.28,.87),(7.93,1.04),(8.54,1.18),(9.08,1.12)]:
        p = smooth(path,f)
        t = (smooth(path,f+.1)-smooth(path,f-.1)).xyz.normalized()
        up = t.cross(Y).normalized()
        for s in (-1,1):
            normal = up*.72+s*Y*.69
            centre = p.xyz+normal*(p.w-.56)
            b.oval('scute',centre,(width,.88,1.73),t+normal*.21,t.cross(normal),n=24)
    for f,w in [(.74,.32),(1.54,.46),(2.4,.54),(3.36,.56),(4.44,.64),
                (5.51,.75),(6.43,.83),(7.21,.94),(7.98,1.08),(8.58,1.1),
                (9.18,1.18),(9.89,.97)]:
        p = smooth(path,f)
        t = (smooth(path,f+.1)-smooth(path,f-.1)).xyz.normalized()
        normal = t.cross(Y).normalized()
        skin = sweep if f<7 else b
        q = p.xyz+normal*p.w
        side = t.cross(normal)
        skin.oval('fold', q-.22*normal*w,(.85*w,.53*w,1.34*w),t,side)
        skin.hook('fin',q-normal*.58*w,q+(normal*1.27-t*.19)*w,
               q+(normal*2.02-t*1.6)*w, .65*w,.94*w,side,n=30,lobes=6,depth=.132)
        if f>5:
            for s in (-1,1):
                skin.oval('hide', q+side*(1.04*w*s)-normal*.42,(.51*w,.56*w,.96*w),t,side)
    tail.location = hip*.1
    sweep.v = [tuple(V(p)-tail.location) for p in sweep.v]
    sweep.finish(tail, "Hook")
    under = V((chest.z-hip.z,0,hip.x-chest.x)).normalized()
    for i in range(7):
        t = i/6
        p = hip.lerp(chest,t)+under*(2.18+t*1.88)
        b.oval('belly',p,(2.93+.65*t,1.57,1.43),chest-hip,Y,n=24)
    # Raised throat bridging shoulder girdle and chin
    for i in range(2):
        p = chest.lerp(face,.58+.24*i)-Z*(3.63-i*.62)
        b.oval('belly',p,(1.96,2.79,1.53))


def digits(b,p,scale,aim,lift,bank=0):
    up = Z*cos(lift)-X*sin(lift)
    fwd = X*cos(lift)+Z*sin(lift)
    side = Y*cos(aim)-fwd*sin(aim)
    fwd = fwd*cos(aim)+Y*sin(aim)
    side, up = side*cos(bank)+up*sin(bank), up*cos(bank)-side*sin(bank)
    b.oval('hide',p,(2.17*scale,2.18*scale,1.44*scale),up,fwd)
    for j in (-1,0,1):
        d = (fwd*cos(j*.94)+side*sin(j*.94))*scale
        q = p-up*.32*scale
        rings = [(q+d*t,r*scale,r*scale,c) for t,r,c in [
            (.31,.62,0),(1,1,0),(1.55,.93,.1),(1.79,1.12,0),
            (2.03,1.08,0),(2.22,.89,.44),(2.43,1.1,0),(2.65,1.06,0),(2.76,.75,.27)]]
        b.sweep('leaf',rings,up)
        b.hook('bone',q+d*2.56,q+d*3.89+up*.42*scale,
               q+d*4.21-up*1.16*scale,.83*scale,.89*scale,up,n=20,lobes=5,depth=.047)


def arm(b,cap,elbow,wrist,s,aim,lift,strike=False):
    y = s*Y
    up = (cap-elbow).normalized()
    across = y.cross(up).normalized()*s
    reach = (wrist-elbow).normalized()
    b.oval('joint', (cap+elbow)*.5,(2.43,2.26,(cap-elbow).length*.5+1.32),up,across)
    for side in (-1,1):
        b.oval('muscle',(cap+elbow)*.5+across*1.07*side+y*.68-up*.58,
               (1.42,1.69,2.68),up+.24*side*across, across)
    b.oval('scute',cap,(3.02,2.99,3.33),up,across,n=42,lobes=5,depth=.06)
    for j in (-1,0,1):
        v = across*sin(j*.93)+y*cos(j*.93)
        b.oval('muscle',cap+v*2.07,(1.51,1.55,2.92-.31*abs(j)),
               up+v*.18,v,n=32,lobes=3,depth=.044)
        if j:
            d = y*.84+across*.54*j
            arc(b,'sinew',[cap+d*r+up*z+across*j*.22*sin(z) for z,r in
                          [(-2.64,1.56),(-1.86,2.54),(-1.1,2.97),(-.46,3.09),
                           (.23,3.11),(1,2.87),(1.83,2.38)]],.14,up.cross(d))
    for j in range(4):
        p = cap+2.92*up+across*(j-1.5)*.84
        b.oval('joint',p,(.58,.72,.42),up,across)
    b.oval('joint',elbow,(1.96,1.96,1.82),reach, Y)
    b.sweep('joint', [(elbow.lerp(wrist,t),r,r*.93,c) for t,r,c in [
        (-.18,.55,.3),(-.09,1.7,.06),(.14,2.25,0),(.41,2.18,0),
        (.67,1.59,0),(.74,1.34,.24),(.8,1.9,0),(.84,1.91,0),
        (.88,1.4,.76),(.92,1.82,0),(.96,1.82,0),(1,1.31,.28)]],
        lobes=5,depth=.105,n=30,
        top=[1,.88,.73,.46,-.41,-.56,-.08,-.15,-.7,-.12,-.25,-.75])
    forward = reach.cross(Y).normalized()
    flank = forward.cross(reach).normalized()*s
    for j in range(6):
        a = tau*j/6
        v = flank*cos(a)+forward*sin(a)
        ridge = [(elbow.lerp(wrist,t)+v*r+forward*.29*sin(t*tau)) for t,r in
                 [(0,1.35),(.12,1.76),(.33,1.86),(.51,1.71),(.66,1.42),(.77,1.22)]]
        arc(b,'muscle',ridge,.65,reach.cross(v))
        if j%2 == 0:
            tendon = [p+v*(.59*sin(pi*i/5)) for i,p in enumerate(ridge)]
            arc(b,'sinew',tendon,.18,reach.cross(v))
    digits(b,wrist-.39*Z,1.1 if strike else 1.03,aim,lift,1.07*s if strike else 0)


def follow_turn(driver):
    angle = driver.variables.new()
    angle.name = "turn"
    angle.type = "TRANSFORMS"
    angle.targets[0].id = root.parent
    angle.targets[0].transform_type = "ROT_Z"


# The painted turn dips low on the right and rises on the left.
# Bend from the haunches, keeping the mask and the planted toes rigid.
ARCH = "max(0,cos(turn-2.62))**4"
DIP = "max(0,cos(turn-.52))**3"
LIFT = "max(0,cos(turn+2.22))**10"


def bend(obj, walk):
    if not obj.data.shape_keys:
        obj.shape_key_add(name="Rest")
    key = obj.shape_key_add(name="Arch")
    key.slider_min = -1
    for point in key.data:
        x,y,z = point.co
        w = min(1,max(0,(z-.52)/.93))*min(1,max(0,(x+.58)/.62))
        point.co.z += .22*w
        # Tuck the hind legs under the belly as the torso lowers.
        if not walk:
            point.co.x -= .083*min(1,max(0,-x*5))*min(1,max(0,(.51-z)/.27))
    drive = key.driver_add("value").driver
    follow_turn(drive)
    drive.expression = f".67*{ARCH}+.68*{LIFT}-.98*{DIP}-.40*max(0,cos(turn+1.16))**32"


def plant(parts, rotation, step):
    """Keep the nearest sole on the same scanline as the feet trade places.

    Project the low vertices through the 15 degree camera at intervals around
    the turn. The support changes with heading. Ease the correction out above
    the wrists and ankles so the shoulders can still bob independently.
    """
    soles = []
    for obj in parts:
        keys = obj.data.shape_keys.key_blocks
        front = keys.get("Front", keys[0])
        for base, spread in zip(keys[0].data, front.data):
            if base.co.z < .18:
                soles.append((*base.co, spread.co.y-base.co.y))

    slope = sin(pi/12)
    vertical = cos(pi/12)*root.scale.z
    samples = []
    for i in range(-120,61):
        angle = i*pi/60
        # The arms flare outward over the last few degrees of the front view.
        flare = max(0,-sin(angle))**6
        dx, dy = slope*sin(angle), slope*cos(angle)
        floor = min(x*dx+(y+flare*spread)*dy+z*vertical for x,y,z,spread in soles)
        # Project the forward shift as well. Keep contact just inside
        # the 37th pixel after the sheets are filtered down to 1x.
        # Broad heels filter more strongly than a single claw tip.
        contact = .294-.018*max(0,sin(angle))+.024*max(0,cos(angle-.16))**10
        contact += .011*max(0,-sin(angle))**4 + .009*max(0,cos(angle+.55))**12
        if step in (1,2):  # near wrist off the ground on the left turn
            contact += .026*max(0,cos(angle+2.2))**20
        if step == 5:
            contact -= .018*max(0,cos(angle-2.55))**14
        samples.append((angle, (contact+.077*dx+floor)/vertical))

    for obj in parts:
        key = obj.shape_key_add(name="Plant")
        key.slider_min = -1
        for point in key.data:
            point.co.z -= min(1,max(0,(.66-point.co.z)/.36))
        curve = key.driver_add("value")
        follow_turn(curve.driver)
        curve.driver.expression = f"turn+({rotation})"
        for modifier in list(curve.modifiers):
            curve.modifiers.remove(modifier)
        curve.keyframe_points.add(len(samples))
        for point, sample in zip(curve.keyframe_points,samples):
            point.co = sample
            point.interpolation = 'LINEAR'
        curve.update()


def pose(row_name, phase):
    if not head.animation_data:
        driver = head.driver_add("rotation_euler", 2).driver
        follow_turn(driver)
        # Ease into the frontal silhouette without altering the profile.
        for axis in range(3):
            size = head.driver_add("scale", axis).driver
            follow_turn(size)
            size.expression = "1+.092*max(0,-sin(turn))**6"
        fan = tail.driver_add("rotation_euler", 2).driver
        follow_turn(fan)
        fan.expression = "-.76*sin(2*turn)*(1+5.5*max(0,sin(turn))**24)"
        length = tail.driver_add("scale", 0).driver
        follow_turn(length)
        length.expression = f"1+.235*{ARCH}+.11*max(0,sin(turn))**6-.108*{DIP}-.15*max(0,cos(turn+.22))**10"
    chest = V((1.86,0,11.45))
    face = V((6.13,0,13.68))
    hip = V((-3.78,0,5.75))
    attack = row_name == 'attack'
    walk = row_name == 'walk'
    step = round(phase*(5 if attack else 6 if walk else 8))
    blink = gape = wag = roll = 0
    if attack:
        # Compress, rock onto the haunches, fall forward on frame two,
        # pull the claws across and recover.
        chest,face,hip = map(V,[
            ((2.4,0,9.05),(7,0,10.76),(-4.1,0,5.29)),
            ((-.42,0,14.67),(4.17,0,16.54),(-3.59,0,6.65)),
            ((5.86,0,12.45),(9.09,0,15.15),(-3.12,0,6.31)),
            ((6.26,0,11.58),(9.3,0,13.75),(-3.31,0,6.08)),
            ((2.72,0,11.58),(7.24,0,13.71),(-3.89,0,6.08)),
        ][step])
        wag = [.38,-.85,.52,1.23,.8][step]
        gape = [0,0,1.86,1.58,0][step]
        roll = [0,.28,.11,-.05,0][step]
    elif walk:
        f = step%3
        chest += V(([-.28,.25,-.41][f],0,[-.58,-1.2,1.19][f]))
        face += V(([-.35,.31,-.55][f],0,[-.83,-1.51,1.16][f]))
        hip += V(([-.62,.22,.34][f],0,[-.72,-.54,.98][f]))
        wag = 1.37*sin(tau*phase+.7)
        roll = [-.07,-.09,.1][f]
    else:
        breath = sin(tau*phase)
        glance = [0,0,0,.32,1,.66,.29,.12][step]
        blink = [0,0,0,0,0,0,1,0][step]
        chest += V((-.21*breath,.49*breath,.71*breath))
        face += V((-.38*breath,.73*breath,.87*breath+.66*glance))
        hip += V((0,-.29*breath,.29*breath))
        wag = 1.22*breath
        roll = .2*glance
    rake = attack and step in (2,3)
    # Give the thrust the spare space on the right of the off-centre anchor.
    thrust = root.driver_add("location", 0).driver
    if not thrust.variables:
        follow_turn(thrust)
    if attack and step == 2:
        thrust.expression = "-.185-.23*max(0,-cos(turn))-.184*max(0,-sin(2*turn))**2-.074*max(0,sin(2*turn))**2"
    else:
        thrust.expression = "-.29+.154*max(0,cos(turn))" if rake else ".077"
    root.location.y = 0
    angle = root.driver_add("rotation_euler", 2).driver
    if not angle.variables:
        follow_turn(angle)
    angle.expression = "0" if attack else (
        "-.29*max(0,cos(turn-.80))**8+.14*max(0,-cos(turn))**6"
        "+.15*max(0,cos(turn+1.22))**20")
    # The painted feet track the same shadow even as the near foot changes.
    # Compensate for foreshortening at the back and on hind-leg poses.
    pitch = root.driver_add("location", 2).driver
    if not pitch.variables:
        follow_turn(pitch)
    if walk:
        pitch.expression = "0"
    elif rake:
        pitch.expression = "-.106*max(0,-sin(turn))**4+.034*max(0,sin(turn))**2"
    elif attack and step == 1:
        pitch.expression = "-.16*max(0,-sin(turn))**3"
    else:
        pitch.expression = ".018" if attack else (
            "-.014-.164*max(0,sin(turn))**3+.022*max(0,cos(turn-1.3))**24-.079*max(0,cos(turn-.44))**8"
            "+.041*max(0,cos(turn+2.76))**12-.047*max(0,cos(turn-2.72))**10")
    yaw = head.animation_data.drivers.find("rotation_euler", index=2).driver
    yaw.expression = "-.78*cos(turn)*(1+.35*sin(turn))" if rake else "-.55*cos(turn)*(1+.57*sin(turn))"
    head.location.x = face.x*.1
    centre = head.driver_add("location", 1).driver
    if not centre.variables:
        follow_turn(centre)
    centre.expression = f"{face.y*.1}-.49*cos(turn)*max(0,-sin(turn))**6"
    rise = head.driver_add("location", 2).driver
    if not rise.variables:
        follow_turn(rise)
    if attack:
        rise.expression = f"{face.z*.1}+.174*max(0,-sin(turn))**6"
    else:
        rise.expression = (
            f"{face.z*.1}+.282*max(0,-sin(turn))**6+.047*max(0,cos(turn+.66))**8"
            f"+.07*max(0,sin(turn))**6+.125*{ARCH}+.138*{LIFT}-.224*{DIP}"
            "-.076*max(0,cos(turn+1.18))**28+.041*max(0,cos(turn))**14")
    head.rotation_euler.y = -roll
    head.rotation_euler.x = .15*glance if not (attack or walk) else 0
    b = Sculpt()
    spine(b,chest,face,hip,wag,rake)
    limbs = []
    for s in (-1,1):
        knee = V((-1.85,3.72*s,4.23))
        heel = V((-4.45,4.15*s,1.11))
        cap = chest+V((.23,5.03*s,.73))
        elbow = V((-.45,7.85*s,7.48))
        wrist = V((3.65,6.02*s,1.89))
        aim, lift = s*.18, 0
        if walk:
            k = (step+(3 if s>0 else 0))%6
            dx,z = [(4.92,0),(2.27,0),(-.36,0),(-3.32,0),(-2.08,3.15),(2.16,5.01)][k]
            wrist += V((dx,0,z))
            elbow += V((dx*.68+z*.51,0,[.54,-.52,.71,-.58,-1.14,1.03][k]))
            cap += X*(dx*.34)
            lift = -.21 if z else .14
            dx,z = [(2.8,0),(.33,0),(-1.94,0),(-3.12,0),(-3.24,1.1),(.37,2.47)][(k+3)%6]
            heel += V((dx,0,z))
            knee += V((dx*.61,0,z*.47))
        elif attack:
            ex,ey,ez,wx,wy,wz,aim,lift = [
                (-1.15,7.31,5.2,4.18,6.58,2.07,.18,0),
                (-3.42,8.61,15.69,-.69,9.59,20.47,-.25,.93),
                (10.1,7.36,10.64,14.92,5.24,9.23,-.16,-.18),
                (9.6,7.89,8.43,13.36,4.61,9.21,-.39,.006),
                (.32,6.67,7.62,5.19,6.6,2.32,.12,-.02),
            ][step]
            aim *= s
            elbow = V((ex,ey*s,ez))
            wrist = V((wx,wy*s,wz))
            heel += V(([.55,1.23,1.54,1.41,-.53][step],s*1.46,0))
            knee += V(([.55,.63,0,0,.3][step],s*1.01,[0,.81,.36,.49,.11][step]))
        else:
            elbow += V((-.85*breath,.38*breath,.43*breath))
            cap += Y*s*.23*breath

        thigh = hip+Y*s*1.79
        b.oval('thigh',(thigh+knee)*.5,(2.09,2.02,(knee-thigh).length*.5+1.47),
               knee-thigh,n=24,lobes=4,depth=.11)
        b.oval('thigh',(heel+knee)*.5,(1.38,1.33,(heel-knee).length*.5+.81),
               knee-heel,n=24,lobes=3,depth=.13)
        digits(b,heel,.76,s*.64,.12 if walk else 0)
        arms = Sculpt()
        if rake:
            # The two endpoint poses share topology. Cross-fade the reach
            # across the front and back of the turn to favour the near hand.
            arm(arms,cap,V((3.03,8.3*s,7.7)),V((5.12,6.21*s,1.89)),s,.18*s,0)
        else:
            arm(arms,cap,elbow,wrist,s,aim,lift)
        obj = arms.finish(root, "Arm%d" % s)
        if not attack:
            # Straighten the grounded arms only from the front. Leave the
            # shoulders fixed and flare the wrist away from the sabres.
            obj.shape_key_add(name="Stance")
            key = obj.shape_key_add(name="Front")
            for point in key.data:
                z = point.co.z
                offset = .106*max(0, 1-z/.77) - .071*max(0,1-abs(z-.84)/.34)
                offset += (.042+.47*max(0,.68-s*point.co.y))*max(0,1-abs(z-.94)/.4)
                point.co.y += s*offset
            drive = key.driver_add("value").driver
            follow_turn(drive)
            drive.expression = "max(0,-sin(turn))**6"
            bend(obj, walk)
            limbs.append(obj)
        if rake:
            strike = Sculpt()
            arm(strike,cap,elbow,wrist,s,aim,lift,True)
            obj.shape_key_add(name="Brace")
            key = obj.shape_key_add(name="Rake")
            key.data.foreach_set('co',[x for v in strike.v for x in v])
            drive = key.driver_add("value").driver
            follow_turn(drive)
            drive.expression = f"min(1,max(0,.5-({s})*1.11*cos(turn-.47)))"
    hide = b.finish(root, "Hide")
    if not attack:
        bend(hide, walk)
    if walk:
        plant([hide, *limbs], angle.expression, step)
    b = Sculpt()
    mask(b,blink,gape)
    b.finish(head, "Mask")
