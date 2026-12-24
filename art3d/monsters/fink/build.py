"""Fink. Coordinates in native battle pixels, z up."""
from math import cos, sin, pi, tau, radians
import bpy
from mathutils import Vector as V
from mathutils.kdtree import KDTree
import paint


def empty(name, parent=None, xyz=(0, 0, 0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = xyz
    return obj


def rgb(code):
    return tuple((v / 255)**2.2 for v in bytes.fromhex(code))


def skin(name, bright, mid, low):
    mat = paint.skin(name, rgb(bright), rgb(mid), rgb(low), mottling=.10, crease=.88)
    # The model is in pixel units. Extend contact shadow into the grooves.
    for node in mat.node_tree.nodes:
        if node.type == "AMBIENT_OCCLUSION":
            node.inputs["Distance"].default_value = 1.15
        if node.type == "MAP_RANGE" and abs(node.inputs["From Min"].default_value + .62) < .01:
            node.inputs["From Min"].default_value = -.16
            node.inputs["From Max"].default_value = .63
    return mat


def palette():
    global gold, amber, rose, wine, violet, green, mint, bone, blue, cyan
    gold = skin('Honey', 'ffc14c', 'aa5e1a', '532009')
    amber = skin('Underfold', 'daa13e', '753617', '300e20')
    rose = skin('Gill', 'ffb2be', 'f05f82', '811436')
    wine = skin('Throat', '511532', '260c20', '130719')
    violet = skin('Plum', '622184', '330748', '150422')
    green = skin('Malachite', '76b96b', '144729', '041322')
    mint = skin('Cuff', 'b6df94', '38723d', '104134')
    bone = skin('Horn', 'f1e6b5', 'a4965f', '4c491d')
    blue = skin('Deep sea', '2789a2', '053453', '030e24')
    cyan = skin('Edge', '39c5e4', '056f8f', '061e41')
    wash(cyan, 'glaze', '88ffff')


def surface(parent, name, mat, rings, n, closed=False, caps=True):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    faces = []
    for j in range(rings if closed else rings-1):
        a, b = j*n, (j+1)%rings*n
        for i in range(n):
            k = (i+1)%n
            faces.append((a+i, a+k, b+k, b+i))
    if not closed and caps:
        faces.extend([tuple(reversed(range(n))), tuple(range((rings-1)*n, rings*n))])
    mesh.from_pydata([(0,0,0)]*(rings*n), [], faces)
    mesh.materials.append(mat)
    mesh.polygons.foreach_set('use_smooth', [True]*len(faces))
    return obj


def fill(obj, vertices):
    obj.data.vertices.foreach_set('co', [a for v in vertices for a in v])
    obj.data.update()
    return obj


def pod(parent, mat, xyz, size, name='Lobe', flutes=0):
    n, m = 32, 20
    obj = surface(parent, name, mat, m+1, n)
    obj.location = xyz
    pts = []
    for j in range(m+1):
        a = (j/m-.5)*(pi-.01)
        for i in range(n):
            t = tau*i/n
            r = cos(a)*(1+.075*cos(flutes*t+.6*sin(a))*cos(a) if flutes else 1)
            pts.append((size[0]*r*cos(t), size[1]*r*sin(t), size[2]*sin(a)))
    return fill(obj, pts)


def spline(controls, steps):
    knots = [V(c) for c in controls]
    path = [knots[0]] + knots + [knots[-1]]
    out = []
    for i in range(1,len(knots)):
        a,b,c,d = path[i-1:i+3]
        for j in range(steps):
            t = j/steps
            out.append(b + .5*t*((c-a)+t*((2*a-5*b+4*c-d)+t*(3*b-a-3*c+d))))
    return out + knots[-1:]


def tube(parent, mat, count, name='Fold', axis=(0,1,0), flat=1, n=16, steps=4, ribs=0):
    obj = surface(parent, name, mat, (count-1)*steps+1, n)
    def shape(path):
        line = spline(path, steps)
        pts = []
        side = V(axis)
        for i, p in enumerate(line):
            tangent = (line[min(i+1,len(line)-1)]-line[max(i-1,0)]).xyz.normalized()
            u = tangent.cross(side).normalized()
            side = u.cross(tangent).normalized()
            for k in range(n):
                a = tau*k/n
                radius = max(.012,p.w)*(1+.11*cos(a*ribs) if ribs else 1)
                pts.append(p.xyz + radius*(side*(cos(a)*flat) + u*sin(a)))
        return fill(obj, pts)
    return shape


def sweep(parent, mat, path, **kw):
    return tube(parent, mat, len(path), **kw)(path)


def shade(obj, values):
    attr = obj.data.attributes.new('crease','FLOAT','POINT')
    attr.data.foreach_set('value', values)


def wash(mat, name, color):
    """Blend a local pigment field into both parts of the matte skin shader."""
    tree = mat.node_tree
    shader = tree.nodes['Principled BSDF']
    field = tree.nodes.new('ShaderNodeAttribute')
    field.attribute_name = name
    for key, strength in [('Base Color',.24), ('Emission Color',1)]:
        socket = shader.inputs[key]
        mix = tree.nodes.new('ShaderNodeMixRGB')
        mix.inputs[2].default_value = (*(c*strength for c in rgb(color)),1)
        tree.links.new(field.outputs['Fac'], mix.inputs[0])
        tree.links.new(socket.links[0].from_socket, mix.inputs[1])
        tree.links.new(mix.outputs[0], socket)


def pigment(obj, name, values):
    attr = obj.data.attributes.new(name,'FLOAT','POINT')
    attr.data.foreach_set('value', values)


def furrows():
    # Winding channels in a flattened map of the dome. Short branches end
    # inside longer hairpins so the intervening folds wrap around each other.
    lines = [
        [(-1,-1),(0,-2),(1,-1),(0,1),(1,2)],
        [(-11,0),(-8,1),(-7,3),(-5,3),(-4,1),(-2,1),(-1,3),(1,4),(0,6),(-2,6)],
        [(-10,-2),(-7,-1),(-6,1),(-5,-1),(-3,-1),(-2,-3),(0,-4),(0,-6),(-3,-6),(-4,-8)],
        [(-9,5),(-7,6),(-6,5),(-3,5),(-3,3)],
        [(-6,9),(-5,7),(-2,8),(1,8),(3,6),(3,4),(5,4),(6,6),(5,8)],
        [(0,11),(4,10),(7,8),(8,5),(7,3),(8,2),(11,2)],
        [(-9,-5),(-7,-3),(-5,-4),(-4,-3)],
        [(-7,-8),(-6,-6),(-5,-6)],
        [(-3,-10),(-1,-8),(2,-8),(2,-4),(4,-4),(5,-6)],
        [(2,-11),(5,-9),(7,-6),(6,-4),(7,-3),(10,-4)],
        [(10,0),(9,-1),(11,-2)],
    ]
    points = [p for line in lines for p in spline([(x,y,0) for x,y in line],24)]
    tree = KDTree(len(points))
    for i,p in enumerate(points):
        tree.insert(p,i)
    tree.balance()
    return tree


def carapace():
    # An annulus lofted from a recessed opening to a scalloped edge.
    n, m = 256, 108
    def ring(t, f, height):
        bump = .33*sin(10*t+.75)+.22*sin(19*t)
        x = 3.2-4.7*f + (3.08+f*(6.15+bump))*cos(t)
        y = (3.49+f*(5.89+bump))*sin(t)
        z = height + f*(.29*sin(10*t)+.16*cos(19*t))
        return V((x,y,z))

    channels = furrows()
    shell = skin('Ochre', 'e69c32', '914914', '502009')
    wash(shell, 'ridge', 'ffd25c')
    wash(shell, 'valley', '55200b')
    mantle = surface(body,'Labyrinth',shell,m+1,n,caps=False)
    pts, dark, pale = [], [], []
    for j in range(m+1):
        f = 1-j/m
        for i in range(n):
            t = tau*i/n
            p = ring(t,f,0)
            # Follow the scallops at the skirt and flatten the front socket.
            x,y = p.x+1.5,p.y
            rim = ring(t,1,0)
            radius2 = (x*x+y*y)/((rim.x+1.5)**2+rim.y**2)
            lift = max(0,1-radius2)**.61
            scale = 1.23-.24*lift
            distance = channels.find((scale*x,scale*y,0))[2]
            fold = 1 - max(0,1-distance/1.38)**2
            shoulder = min(1,f*(4.6-1.7*cos(t)))
            shoulder = shoulder**2*(3-2*shoulder)
            blend = shoulder*min(1,(1-f)*25)
            crown = .78 + 6.77*lift + blend*(.89*fold-.45)
            p.z += (4.48-1.21*cos(t))*(1-shoulder) + shoulder*crown
            pts.append(p)
            dark.append(.93*blend*(1-fold))
            pale.append(.61*blend*fold**4*(.54+.46*lift))
    pigment(fill(mantle, pts),'valley',dark)
    pigment(mantle,'ridge',pale)

    for name,mat,profile in [
        ('Lip',gold,[(.9,.52),(.967,1.38),(1.02,1.29),(1.055,.84),(1.02,.23),(.91,.12)]),
        ('Skirt',amber,[(.97,.95),(1,.1),(.95,-1.27),(.75,-2.25),(.35,-2.75),(-.12,-2.62)]),
        ('Well',wine,[(.37,-.47),(.97,1.6),(.98,3.8),(.86,4.43),(.76,3.96),(.59,2.42)]),
        ('Collar',gold,[(1,3.98),(1.11,4.47),(1,4.96),(.87,4.97),(.8,4.55),(.87,4.15)])]:
        socket = name in ('Well','Collar')
        if not socket:
            profile = list(reversed(profile))
        obj = surface(body,name,mat,len(profile),n,closed=name != "Skirt")
        pts = []
        for f,z in profile:
            for i in range(n):
                t = tau*i/n
                height = z+.13*sin(7*t)
                if socket:
                    pts.append((3.2+3.08*f*cos(t),3.49*f*sin(t),height-1.21*f*cos(t)))
                else:
                    pts.append(ring(t,f,height))
        fill(obj,pts)
    for i in range(18):
        t = tau*i/18
        h = (1.36-.51*cos(t))*(1 if i%2 else .72)
        d = V((cos(t),sin(t),0))
        p = ring(t,.995,.9)
        sweep(body,gold,[(*p,.54*h),(*(p+V((0,0,.39*h))),.43*h),
                         (*(p+d*.19*h+V((0,0,.94*h))),.2*h),
                         (*(p+d*.69*h+V((0,0,1.42*h))),.015)],name='Thorn')
    # Shorter row along the high back edge, clear of the legs.
    for i in range(7):
        t = pi+(i-3)*.38
        h = 1.78+.39*cos(3*i)
        d = V((cos(t),sin(t),0))
        p = V((-1.5,0,5.3))+d*6.09
        sweep(body,gold,[(*p,.84),(*(p+V((0,0,.42*h))),.64),
                         (*(p+d*.33+V((0,0,.81*h))),.31),
                         (*(p+d*.56+V((0,0,1.25*h))),.014)],name='Spine')
    pod(body,amber,(-1,0,-1.2),(7.6,8,2.41),flutes=12)


def face():
    shadow = skin('Brow shadow','a0652e','5c311b','2b0d19')
    # A fluted skull and trailing cheeks enclosing the gill fan.
    # Wind the occipital ridges around the temple lobes.
    pod(head,gold,(-.59,0,.73),(3.63,3.96,2.04),flutes=7)
    for s in (-1,1):
        for i in range(3):
            a = .32 + i*.49
            path = []
            for j in range(9):
                b = -.22+j*.209
                t = a+.106*sin(6*b+i)
                path.append((-.59-3.56*cos(t)*cos(b),s*3.9*sin(t)*cos(b),
                             .73+2.04*sin(b),(.49+.14*cos(5*b+i))*min(1,(j+.5)/2,(9-j)/2)))
            sweep(head,gold,path,axis=(0,1,0),name='Cranial fold')
    for i in range(4):
        pod(head,rose,(-1.03,0,-2.58+.53*i),(2.82+i*.34,2.9+i*.53,.65),flutes=6)
    pod(head,shadow,(2.93,0,-1.52),(1.59,1.89,2.12))
    pod(head,cavity,(4.06,0,-2.1),(.54,1.23,1.21))
    for s in (-1,1):
        sweep(head,gold,[(-2.1,0,1.7,.72),(-1,s*1.18,2.26,.98),(1.4,s*1.49,2.05,.81),
                         (2.66,s*1.04,2,.65),(3.28,0,1.86,.44)],axis=(0,0,1))
        for i in range(4):
            t = .22+.39*i
            pod(head,gold,(-3.42*sin(t)-.5,s*3.54*cos(t),.27),(.84,.86,1.16))
        for x,y,z,r,t in [(3,1.38,1.05,1.12,.35),(.69,3.69,1.27,1.02,1.43)]:
            socket = empty('Brow',head,(x,s*y,z))
            socket.rotation_euler.z = s*t
            pod(socket,shadow,(.08*r,0,0),(.97*r,1.36*r,1.35*r))
            sweep(socket,gold,[(0,r*1.2,-.29*r,.19*r),(0,1.12*r,.68*r,.34*r),
                               (.39*r,0,1.25*r,.50*r),(0,-1.03*r,.68*r,.31*r),
                               (0,-1.25*r,-.34*r,.19*r)],axis=(1,0,0))
            blink = empty('Lid',socket,(.49*r,0,.05*r))
            eyes.append(blink)
            pod(blink,violet,(0,0,0),(.89*r,r,.96*r))
            for dy,dz,k in [(-.34,.41,.12),(.08,.58,.078)]:
                pod(blink,shine,(.73*r,dy*r,dz*r),(r*k,r*k,r*k))
        sweep(head,gold,[(2.12,s*3.08,.85,.44),(2.61,s*2.89,-.09,.6),
                         (2.8,s*1.89,-.74,.61),(3.33,s*1.62,-1.88,.72),
                         (3.35,s*1.81,-2.89,.84),(3.29,s*1.81,-3.18,.66)],axis=(1,0,0))
        sweep(head,bone,[(3.4,s*1.8,-2.96,.62),(3.54,s*1.86,-3.66,.5),(3.85,s*1.68,-4.63,.026)])
        sweep(head,rose,[(4.17,0,-.97,.25),(4.27,s*.92,-1.35,.22),(4.27,s*1.16,-2.39,.19),
                         (4.15,s*.71,-3.14,.23),(4.1,0,-3.22,.18)],axis=(1,0,0))
        for y,z,k in [(.33,-1.11,-1),(.82,-1.46,-1),(.56,-3.08,1)]:
            sweep(head,bone,[(4.36,s*y,z,.21),(4.52,s*y,z+.23*k,.15),(4.61,s*y*.88,z+.54*k,.01)])
        tongues.append((s,tube(head,rose,7,'Tongue'),tube(head,rose,3,'Fork')))
    sweep(head,gold,[(2.46,0,.89,.85),(3.46,0,.53,.66),(3.89,0,-.21,.68),(3.99,0,-.84,.37)])


def build():
    global root, body, head, neck, eyes, feet, blades, tongues, shine, cavity
    root = empty('Fink')
    body = empty('Mantle',root)
    head = empty('Mask',root)
    # The parent heading is set by the sheet renderer after each row pose.
    bpy.app.handlers.render_pre.append(set_view)
    palette()
    cavity = skin('Mouth','481330','22091c','120318')
    shine = skin('Glint','ffffff','ffefef','b488e9')
    violet.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .21
    violet.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = .46
    eyes, feet, blades, tongues = [], [], [], []
    carapace()
    face()
    tendon = skin('Tendons','ffe08f','ad6e3b','4c1022')
    wash(tendon,'root','480e2d')
    neck = tube(root, tendon, 5, 'Stalk', ribs=9,n=72,steps=7)
    stalk = neck([(.01,0,z,1) for z in range(5)])
    pigment(stalk, 'root', [max(0, min(.97,(12-i//72)/6)) for i in range(29*72)])
    shade(stalk,
          [1.02*(.5-.5*cos(tau*i/8))**1.5 for i in range(29*72)])
    for s in (-1,1):
        for i in range(3):
            def segment(material, count, name, ribs=0):
                return tube(root,material,count,name,axis=(0,0,1),ribs=ribs,n=24)
            feet.append((s,i,segment(green,7,'Greave'),segment(bone,4,'Talon'),
                         [segment(mint,5,'Cuff') for _ in range(3)]))
        for i in range(2):
            blades.append((s,i,tube(root,blue,7,'Arm',n=24,ribs=3),
                           tube(root,cyan,6,'Sickle',axis=(0,0,1),flat=.87,n=24),
                           [tube(root,blue,3,'Barb') for _ in range(3)],
                           tube(root,blue,5,'Knuckle',n=24),
                           pod(root,blue,(0,0,0),(.96,.99,.99),'Hinge')))
    return root


def mount(point):
    return body.location + body.rotation_euler.to_matrix() @ V(point)


def legs(walk, brace, yaw, attack):
    for s,i,shin,claw,cuffs in feet:
        x,y = [(7.9,10.54),(-2.55,15.14),(-12.25,8.47)][i]
        cycle = walk + pi*i + (pi if s<0 else 0) if walk is not None else 0
        stride = 2.9*cos(cycle) if walk is not None else 0
        up = 2.15*max(0,-sin(cycle)) if walk is not None else 0
        # Fan the far claws beyond the shell in profile.
        far = max(0,s*cos(yaw))**5
        near = max(0,-s*cos(yaw))**4
        dx = [4.2*far,0,-3.46*far+1.54*near][i]
        if i == 0:
            dx -= .98*far*max(0,stride)
        if i == 2:
            dx -= .98*far*min(0,stride)
        if i == 0:
            y += 1.22+1.19*far
            if attack in (2,3):
                dx = -3.82
        toe = V((x+dx+stride+brace,s*y,.04+up))
        d = V((x+1,s*y,0))
        hip = mount(V((-1,0,-.42))+.36*d)
        if i == 0:
            hip.x -= 1.58
            hip.z -= .57
        ankle = toe-.142*d+V((0,0,3.32))
        knee = hip.lerp(ankle,.79+(.13*far if i == 0 else 0))
        knee.z = max(ankle.z+1.15,6.51+.41*up+.25*(hip.z-6))
        p,q = hip.lerp(knee,.53),hip.lerp(knee,.8)
        if i == 0:
            p.x = hip.x+.3*(knee.x-hip.x)
            p.y = hip.y+.67*(knee.y-hip.y)
            q = p.lerp(knee,.6)
        if i == 1:
            p.z -= .49
        shin([(*hip,1.61),(*p,1.81),(*q,1.87),(*knee,1.66),
              (*knee.lerp(ankle,.51),1.24),(*ankle,1.18),
              (*(ankle+(ankle-knee)*.14),1.08)])
        for cuff,(origin,target,r) in zip(cuffs,[(p,knee,2.03 if i == 0 else 2.19),(q,knee,2.19),
                                               (knee.lerp(ankle,.84),ankle,1.41)]):
            v = (target-origin).normalized()
            cuff([(*(origin+v*b),r*scale) for b,scale in [(-.55,.74),(-.25,.96),(.08,1),(.29,.89),(.34,.68)]])
        claw([(*ankle,.99),(*(toe-.043*d+V((0,0,2.16))),.82),
              (*(toe+V((0,0,1.12))),.53),(*toe,.018)])


def arms(bob, swing, attack, yaw):
    # The outer pair folds up from the sides of the shell on the wind-up.
    def raised(x, depth, z):
        return V((x*cos(yaw)+depth*sin(yaw), depth*cos(yaw)-x*sin(yaw), z))

    for s,i,arm,blade,barbs,knuckle,hinge in blades:
        y = s*(2.16+3.66*i)
        anchor = mount((5.24,y*.88,-.37))
        elbow = V((10.7-i*1.65,s*(3.65+4.72*i),4.25+bob*.31))
        joint = V((10.3-i*1.65+swing,s*(2.42+3.73*i),12.62-i*1.02+bob+s*swing))
        points = [V((x+swing,s*lat,z+bob)) for x,lat,z in (
            [(11.7,3.55,12.23),(14.45,4.68,8.8),(15.88,4.66,3.9),(15.58,3.32,.55)] if not i else
            [(9.78,7.55,11.31),(11.84,9.73,7.96),(13.04,10.17,3.24),(12.94,9,.54)])]
        # Let the far outer sickle reach past its partner in three-quarter views.
        if attack not in (1,2,3):
            fan = max(0,s*cos(yaw))*max(0,-sin(yaw))*(.82 if i else -.93)
            joint.x += 1.46*fan
            elbow.x += 1.46*fan
            for j,point in enumerate(points):
                point.x += (1.82+.55*j)*fan
                point.y += s*.62*fan
        if attack == 1 and i:
            anchor = raised(s*5.68-1.4*cos(yaw), 1.34-1.4*sin(yaw), 8.78+1.15*s*cos(yaw))
            elbow = raised(s*8.61, .4, 10.48)
            joint = raised(s*9.52, .1, 16.36)
            points = [raised(s*x, depth, z) for x,depth,z in
                      [(11.12,-.38,16.51),(13.42,-.93,15.5),(15.32,-1.48,13.18),(16.64,-1.64,10.16)]]
            front = max(0,-sin(yaw))
            joint.z -= 2*front
            for point in points:
                point.z -= 2*front
        elif attack == 1:
            elbow = V((8.8,y,3.18+bob*.31))
            joint = V((9.8,3.92*s,12.56))
            points = [V((x,s*lat,z)) for x,lat,z in
                      [(11.18,5.47,12.12),(12.62,6.18,9.32),(13.2,5.77,5.9),(13.02,3.48,2.14)]]
        elif attack in (2,3):
            reach = attack-2
            elbow = V((7.38-i*.9,y+s*i*.28,2.52))
            joint = V((8.02+.79*reach-i*.65,s*(4.96+i*1.9),9.45-2.84*i-.55*reach))
            points = [joint+V((x,s*lat,z)) for x,lat,z in
                      [(1.71,.34,-.07),(4.17,.12,-.86),(6.92,-.67,-3.1),(8.58,-2.32,-7.74)]]
            if i:
                points[-1].z += 1.99
        points[-1].z = max(.32,points[-1].z)
        hinge.location = joint
        direction = (points[0]-joint).normalized()
        v = (joint-elbow).normalized()
        bicep = anchor.lerp(elbow,.6)
        if attack == 1 and i:
            bicep += raised(s*.34,0,.22)
        arm([(*anchor,1.08),(*bicep,1.05),(*elbow,1.11),
             (*(elbow+v*1.24),.89),(*elbow.lerp(joint,.55),.72),
             (*(joint-direction*.58-v*.64),.77),(*joint,.79)])
        knuckle([(*(elbow+v*z),r*.79) for z,r in [(.25,1.05),(.61,1.37),(.87,1.42),(1.1,1.29),(1.32,.98)]])
        path = [(*(joint-direction*.56),.76),(*joint,.94)] + [
            (*p,r) for p,r in zip(points,[1,.88,.54,.018])]
        surface_obj = blade(path)
        if 'crease' not in surface_obj.data.attributes:
            shade(surface_obj,[.66*(.5-.5*cos(tau*k/24))**2 for k in range(21*24)])
            pigment(surface_obj,'glaze',[.8*max(0,cos(tau*k/24))**18 for k in range(21*24)])
        line = spline(path,4)
        for j,barb in zip((9,12,15),barbs):
            p = line[j].xyz
            tangent = (line[j+1]-line[j-1]).xyz.normalized()
            inward = V((tangent.z,-.87*s,-tangent.x))
            if attack == 1 and i:
                local = tangent.x*cos(yaw)-tangent.y*sin(yaw)
                inward = raised(tangent.z*s,-.38,-s*local)
            barb([(*p,.47),(*(p+inward*1.04+tangent*.21),.32),(*(p+inward*1.87-tangent*.17),.016)])


def pose(row_name, phase):
    global current
    current = row_name, phase
    set_view(None)


def set_view(scene):
    row_name, phase = current
    yaw = root.parent.rotation_euler.z if root.parent else 0
    # Ease the sweeping arc through the rear headings on the two extended poses.
    offset = .11*max(0,sin(yaw))**2
    if row_name == 'attack' and round(phase*5) in (2,3):
        offset = .19*max(0,sin(yaw))**2 + .105*sin(2*yaw)*max(0,sin(yaw))
    root.rotation_euler.z = offset
    yaw += offset
    # Keep a clear profile, then turn the cheek toward the rear approaches.
    head.rotation_euler.z = -.03*cos(yaw) - .73*sin(2*yaw)*max(0,sin(yaw))**2
    head.scale = (.92,.84,.91)

    # The painting lets the face lead the turn into and out of the back view.
    rear = max(0,sin(yaw))
    lean = 3.3*rear*cos(yaw)**2
    look = 2.1*rear**3
    wave = tau*phase
    walk, attack = None, None
    rise = drift = brace = blink = roll = 0
    tilt, nod = 6, 4
    torso = 0
    if row_name == 'walk':
        walk = wave
        drift = .48*sin(wave)
        rise = .43*cos(2*wave)
        bob, swing = .76*cos(2*wave+.5), .55*cos(wave)
        target = (5.14+lean+1.26*cos(wave),1.38*sin(wave)+look,20.77-1.24*sin(yaw)+rise+.49*sin(wave))
        roll = 6*sin(wave)
        nod += 4*cos(2*wave)
    elif row_name == 'attack':
        attack = round(phase*5)
        # Torso travel and pitch, independent neck reach, jaw angle, blades and stance.
        torso,rise,tilt,x,z,nod,bob,swing,brace = [
            (-.45,-1.1,17,4.36,16.99,2,-1.1,.15,0),
            (-1,.78,-9,-.94,23.3,-27,1.7,.18,-.58),
            (-1.74,-1.21,16,11.25,14.64,-3,0,0,.28),
            (-1.31,-1.44,17,13.72,13.1,-3,0,0,.66),
            (.28,-.26,14,3.89,19.64,-3,-.6,.28,.14)
        ][attack]
        if attack == 1:
            z += 1.35*rear-.64*max(0,-sin(yaw))
        if attack in (2,3):
            # Lead the stroke with the muzzle. Keep a little room for the tongue curl.
            head.scale = (.89,1,.91)
            head.rotation_euler.z *= .62
            x += .86*sin(yaw)**2 - .44*max(0,-cos(yaw))**4
        target = (x,0,z)
        if attack in (2,3):
            lift = (3.84 if attack == 2 else .74)*max(0,-sin(yaw))**5
            target = (x, -2.78*sin(2*yaw)+look, z-1.24*sin(yaw)+lift)
    else:
        # Inhale, tilt to listen, blink, and taste the air.
        rise = .5*sin(wave)
        drift = .43*(1-cos(wave))
        perk = max(0,-sin(wave))**3
        bob, swing = .62*sin(wave)+.58*perk, .43*sin(wave)
        target = (4.94+lean+.82*sin(wave),1.43*drift-1.16*perk+look,20.46-1.44*sin(yaw)+rise*2.06+.56*perk)
        roll = 9*drift-12*perk
        nod -= 9*perk
        blink = max(0,cos(wave-pi))**12
    body.location = (torso,drift,5.42+rise+.32*max(0,-sin(yaw)))
    body.rotation_euler = (radians(-drift*4+5*cos(yaw)),radians(tilt+5*sin(yaw)),0)
    head.location = target
    head.rotation_euler.x = radians(roll)
    head.rotation_euler.y = radians(nod)
    for eye in eyes:
        eye.scale.z = 1-.96*blink
    base = mount((3.2,0,1.41))
    stem = mount((3.2,0,4.88))
    top = V(target)
    curve = V((-1.11,0,.15))
    if attack in (0,2,3):
        curve = V((-.48,0,2.26))
    elif attack == 1:
        curve = V((.61,0,0))
    shoulder = stem.lerp(top,.39)+curve
    bend = stem.lerp(top,.74)+curve*.62
    if attack in (2,3):
        stem += V((.76,0,.59))
        shoulder = V((stem.x+1.68,top.y*.29,top.z-1.26))
        bend = V((top.x-3.19,top.y*.7,top.z+.56))
    neck([(*base,2.2),(*stem,1.84),(*shoulder,1.27),(*bend,1.41),(*top,1.92)])
    for s,tongue,fork in tongues:
        flick = .88*sin(wave*2+s*.45)
        if attack in (2,3):
            end = V((5.03,s*1.93,-3.14+.41*s))
            tongue([(4.18,s*.46,-2.2,.3),(4.62,s*.77,-2.14,.32),
                    (4.9,s*1.17,-2.14+.29*s,.29),(5.11,s*1.69,-2.53+.38*s,.24),
                    (*end,.21),(*(end+V((-.52,s*.47,-1.13))),.16),
                    (*(end+V((-.85,s*.35,-2.26))),.025)])
            fork([(*end,.18),(*(end+V((-.08,s*.71,-.75))),.13),
                  (*(end+V((-.27,s*.98,-1.58))),.014)])
            continue
        end = V((6.89,s*(2.95+.5*sin(wave)),-2.13+s*.44+.79*flick))
        tongue([(4.18,s*.46,-2.2,.27),(5,s*.72,-2.1,.29),(5.92,s*1.6,-2+s*.6,.25),
                (6.42,s*2.6,-1.89+s*.52+.42*flick,.21),(*end,.16),
                (*(end+V((.12,0,-1.04))),.12),(*(end+V((.34,-s*.35,-1.64))),.015)])
        fork([(*end,.15),(*(end+V((.54,s*.36,-.69))),.095),(*(end+V((.68,s*.56,-1.32))),.014)])
    legs(walk,brace,yaw,attack)
    arms(bob,swing,attack,yaw)
