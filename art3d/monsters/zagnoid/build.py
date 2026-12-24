"""Zagnoid. Sculpt in native pixel units, with the sole on z=0."""
from math import sin, cos, tau
import bpy
from mathutils import Vector as V
import paint


def empty(name, parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    return obj


def build():
    global root, head, locks, parts, gold, red, lamp, straw, mouth
    parts = {}
    root = empty("Foot")
    root.scale = (.1,)*3
    head = empty("Skull", root)
    # The fringe at the nape rests on the neck as the face turns.
    locks = [empty("Parting", root) for _ in range(2)]
    for lock, follow in zip(locks, (.49, .1)):
        driver = lock.driver_add("rotation_euler",2).driver
        var = driver.variables.new()
        var.name = "yaw"
        var.targets[0].id = head
        var.targets[0].data_path = "rotation_euler[2]"
        driver.expression = f"yaw*{follow}"
    global ivory, spit, claw, gum, tongue
    # Swatches in display RGB, converted before mixing the three washes.
    def wash(name, shade, mid, lit, wet=0, crease=.82):
        def linear(rgb):
            return tuple(((v/255+.055)/1.055)**2.4 for v in bytes.fromhex(rgb))
        m = paint.skin(name, linear(lit), linear(mid), linear(shade),
                       mottling=.09, crease=crease, crease_color=linear("461321"))
        tree = m.node_tree
        shader = tree.nodes["Principled BSDF"]
        shader.inputs["Roughness"].default_value = .265 if wet else .66
        shader.inputs["Specular IOR Level"].default_value = wet or .085
        if wet:
            bump = tree.nodes.new("ShaderNodeBump")
            bump.inputs["Strength"].default_value = .24
            bump.inputs["Distance"].default_value = .014
            tree.links.new(tree.nodes["Noise Texture"].outputs["Fac"], bump.inputs["Height"])
            tree.links.new(bump.outputs["Normal"], shader.inputs["Normal"])
        return m
    gold = wash("Honey", "602005","956809","ecd432",.13)
    gold.node_tree.nodes["Principled BSDF"].inputs["Specular Tint"].default_value = (1, .80, .22, 1)
    # Only small patches of slime reflect the rim sharply.
    tree = gold.node_tree
    grain = tree.nodes["Noise Texture.001"].outputs["Fac"]
    bump = tree.nodes["Bump"]
    bump.inputs["Strength"].default_value = .43
    bump.inputs["Distance"].default_value = .023
    tree.links.new(grain, bump.inputs["Height"])
    shader = tree.nodes["Principled BSDF"]
    gloss = tree.nodes.new("ShaderNodeMapRange")
    gloss.interpolation_type = 'SMOOTHSTEP'
    gloss.inputs["From Min"].default_value = .51
    gloss.inputs["From Max"].default_value = .61
    gloss.inputs["To Min"].default_value = .58
    gloss.inputs["To Max"].default_value = .38
    tree.links.new(grain, gloss.inputs["Value"])
    tree.links.new(gloss.outputs[0], shader.inputs["Roughness"])
    red = wash("Coral", "410b19","83101d","dc655c")
    straw = wash("Straw", "562009","a46915","f2cc64",.24)
    lamp = wash("Lantern", "e76c13","ffcc30","fffdbc",.76,.25)
    mouth = wash("Throat", "220914","350b1a","65262b")
    gum = wash("Gums", "4d0e13","902522","de7556")
    claw = wash("Hooks", "360a10","72211b","bf5842")
    tongue = wash("Tongue", "611425","cc535a","f09d85",.42)
    ivory = wash("Enamel", "997377","fff5d8","ffffff",.52,.32)
    spit = wash("Saliva", "8b6e61","cfbfb3","ffffff",.82,.3)
    return root


def loft(name, mat, rings, parent=None, creases=None):
    n = len(rings[0])
    points = [tuple(p) for ring in rings for p in ring]
    if name in parts:
        mesh = parts[name]
        mesh.vertices.foreach_set("co", [c for p in points for c in p])
        if creases:
            mesh.attributes['crease'].data.foreach_set('value',creases)
        mesh.update()
        return
    faces = []
    for i in range(0, len(points)-n, n):
        for j in range(n):
            k = i + (j+1)%n
            faces.append((i+j,k,k+n,i+j+n))
    faces.extend([tuple(reversed(range(n))), tuple(range(len(points)-n,len(points)))])
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.polygons.foreach_set("use_smooth", [True]*len(faces))
    mesh.materials.append(mat)
    if creases:
        field = mesh.attributes.new("crease", "FLOAT", "POINT")
        field.data.foreach_set("value",creases)
    mesh.update()
    parts[name] = mesh
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent or root


def spline(data, steps=4):
    for i in range(len(data)-1):
        for j in range(steps):
            t = j/steps
            a,b,c,d = (data[max(0,min(len(data)-1,k))] for k in range(i-1,i+3))
            yield tuple(y+.5*t*(z-x+t*(2*x-5*y+4*z-w+t*(3*(y-z)+w-x)))
                        for x,y,z,w in zip(a,b,c,d))
    yield data[-1]


def angles(n):
    return [tau*i/n for i in range(n)]


def tube(name, mat, path, parent=None, n=16, scales=False):
    pts = list(spline(path,12 if scales else 4))
    rings = []
    u = None
    for i,(x,y,z,r) in enumerate(pts):
        t = (V(pts[min(i+1,len(pts)-1)][:3])-V(pts[max(i-1,0)][:3])).normalized()
        if u is None:
            u = V((0,1,0)) if abs(t.y)<.9 else V((1,0,0))
        v = t.cross(u).normalized()
        u = v.cross(t)
        if scales:
            f = min(1,i/15)
            r += f*(.19*cos(i*.77)+.075*sin(i*1.54))
        rings.append([V((x,y,z))+max(.015,r)*(u*cos(a)+v*sin(a)) for a in angles(n)])
    shade = None
    if name.startswith("Lock"):
        shade = [.51*(i/(len(pts)-1))**3 for i in range(len(pts)) for _ in range(n)]
    if scales:
        shade = [.44*max(0,-cos(i*.77))**2 for i in range(len(pts)) for _ in range(n)]
    loft(name, mat, rings, parent, shade)


def oval(name, mat, pos, size, parent=None):
    x,y,z = pos
    rx,ry,rz = size
    loft(name,mat,[[(x+rx*cos(a)*cos(b), y+ry*sin(a)*cos(b), z+rz*sin(b))
                    for a in angles(24)] for b in [(i/14-.5)*3.13 for i in range(15)]],parent)


def pose(row_name, phase):
    wave = tau*phase
    rear = thrust = 0
    lift = 0
    if row_name == 'attack':
        rear,thrust,lift = [(.57,0,.45),(1,0,-.3),(0,.81,.46),(0,1,-1.8),(0,.12,1)][round(phase*5)]
    if row_name == 'walk':
        lift = -1.1*cos(2*wave-.4)
    walk = row_name == 'walk'
    idle = row_name == 'idle'
    pulse = sin(wave) if walk or idle else 0
    breathe = pulse*(.56 if idle else .27)
    lift += breathe
    twitch = max(0,-pulse)**4 if idle else 0
    sway = (.65*sin(wave-1.1) if walk else .45*pulse) + rear - 1.2*thrust
    # Ease foreshortening at the two end-on views.
    root["stretch"] = float(thrust)
    root.update_tag()
    if root.animation_data is None:
        driver = root.driver_add("location", 2).driver
        var = driver.variables.new()
        var.name = "turn"
        var.targets[0].id = root.parent
        var.targets[0].data_path = "rotation_euler[2]"
        driver.expression = "0.22*max(0,sin(turn))"
        driver = root.driver_add("scale", 2).driver
        for name, obj, path in [("turn",root.parent,"rotation_euler[2]"),("reach",root,'["stretch"]')]:
            var = driver.variables.new()
            var.name = name
            var.targets[0].id = obj
            var.targets[0].data_path = path
        driver.expression = "0.1*(1-0.099*reach*sin(turn))"
    hx = 8.3-7.9*rear+6.6*thrust-.58*lift+.62*twitch
    hz = 22.85+3.05*rear-3.75*thrust+lift
    head.location = hx,pulse*.8,hz
    head.rotation_euler.y = -.17-.24*rear+.06*thrust+.055*twitch
    head.rotation_euler.x = .072*pulse-.12*twitch
    for lock in locks:
        lock.location = head.location
        lock.rotation_euler.x = head.rotation_euler.x
        lock.rotation_euler.y = head.rotation_euler.y
    shoulder = 2.2-1.2*rear+2.6*thrust
    mantle(hx, hz, shoulder, rear, thrust, wave, walk, pulse, breathe)
    face(rear, thrust, twitch, sway, pulse)
    limbs(shoulder, rear, thrust, wave, walk, idle, pulse, twitch)


def mantle(hx, hz, shoulder, rear, thrust, wave, walk, pulse, breathe):
    # The five section coordinates are centre X and Z, radii and forward tilt.
    # Pull back above the shoulders, then roll forward under the skull.
    # Straighten the arch as the head darts out.
    bend = .65-3.15*rear+7.15*thrust
    sections = [
        (0,0,9,8,0), (0,.65,11.6,10.1,0), (0,2.9,11.85,10,0),
        (-.4,5.6,11,9.3,0), (-1,8,9.55,7.6,0),
        (1,10,7,6,0), (shoulder+.34,11.9,4.06,4.65,-.09+.39*thrust),
        (bend,16+rear*2-2*thrust,3.19,3.82,.16+.7*thrust),
        (bend+.25*(hx-bend),hz-3.12,3.02,3.52,.62+.23*thrust),
        (hx-2.4,hz-.48,2.94,3.35,1.02),
        (hx,hz+.22,2.88,3.28,1.32)]
    # Displace successive rings across the grain of the foot. The ripples
    # turn up around the arms and narrow to a chevron across the throat.
    skin = []
    folds = []
    profile = list(spline(sections,10))
    for i,(x,z,rx,ry,t) in enumerate(profile):
        # Round the bend without softening the folds at the base.
        radius = min(6, i-50, len(profile)-1-i)
        if radius > 0:
            window = profile[i-radius:i+radius+1]
            x,z,rx,ry,t = (sum(values)/len(window) for values in zip(*window))
        ring = []
        for a in angles(112):
            f = min(1,i/9)
            q = min(1,max(0,(i-44)/16))
            flutes = .58*cos(7*a+.45*sin(a*3))+.29*sin(4*a+i*.1)
            beat = i*.39+(wave if walk else .38*pulse)-1.05*flutes+.38*sin(i*.3+a*3)
            ripple = (.55*sin(beat)+.10*sin(2*beat)+.17*cos(4*a))*f
            throat = .12*sin(i*.65+1.2*cos(a*2))+.09*sin(7*a+i*.23)
            r = (1-q)*ripple+q*throat+.48*breathe*f
            valley = (1-q)*max(0,-sin(beat+.1)) + q*max(0,-sin(i*.65+1.2*cos(a*2)))
            folds.append(.46*max(0,1-i/17)+.31*valley**2)
            w = (1-q)*flutes*f*.6
            ring.append((x+(rx+r)*cos(a)*cos(t),(ry+r)*sin(a)+q*pulse*.72,z+w-(rx+r)*cos(a)*sin(t)))
        skin.append(ring)
    loft("Mantle",gold,skin,creases=folds)
    for s in (-1,1):
        for k,(i,j,size) in enumerate([(29,34,.69),(33,32,.4),(44,19,.48),(60,26,.56),(63,24,.29)]):
            oval(f"Blister{s}{k}",gold,skin[i][s*j],(size,size,size*1.13))
    for j,i in enumerate([62,70,76,82]):
        p = V(skin[i][56])
        tangent = V(skin[i+4][56])-V(skin[i-4][56])
        out = V((-1,0,.4*tangent.x/max(1,tangent.z)+.42*thrust)).normalized()
        def thorn(d,h,r):
            return (*tuple(p+out*d+V((0,0,h))),r)
        tube(f"Nape{j}", red, [thorn(-1,0,1.19),thorn(.5,0,1.13),
                               thorn(1.66,.15,.84),thorn(2.38,.55,.1)])
    tube("Curl",gold,[(-5,0,6,5),(-8.65,0,7.25,3.98),(-12,-.9,8.1+.45*pulse,2.85),
                      (-15.08,1.25+pulse,9.15+.6*pulse,1.84),(-15.36,2.35+pulse,11.82+pulse,1.23),
                      (-13.21,-.55+pulse,14+pulse,.68),(-13.86,-2.1+pulse,15+pulse,.04)],n=24)
    for j,(x,y,z,r) in enumerate([(-15.82,1.95,12.67,.59),(-16.35,1.62,11.78,.44),(-16.48,2.26,11.05,.41)]):
        oval(f"Roe{j}",red,(x,y+pulse,z+pulse),(r,r,r*1.07))


def face(rear, thrust, twitch, sway, pulse):
    # Head turns just enough to show the near tusk in three-quarter rear views.
    if head.animation_data is None:
        driver = head.driver_add("rotation_euler",2).driver
        var = driver.variables.new()
        var.name = "turn"
        var.targets[0].id = root.parent
        var.targets[0].data_path = "rotation_euler[2]"
        driver.expression = "-cos(turn)*(.37+.63*max(0,sin(turn)))"
    oval("Crown",gold,(.5,0,1.6),(4.88,5.27,3.8),head)
    oval("Chin",gold,(2.1,0,-3.38),(2.85,3.9,1.32),head)
    oval("Gape",mouth,(2.85,0,-1.28),(2.6,4.85,3.1),head)
    oval("Tongue",tongue,(4.37,0,-3.13),(1.34,2.55,.74),head)
    tube("Lip",gold,[(3.1,-4.3,-1.3,.85),(4.2,-3.6,-3.48,.77),(5,0,-4.1,.76),
                     (4.2,3.6,-3.48,.77),(3.1,4.3,-1.3,.85)],head)
    tube("Gum",gum,[(4.8-2.3*(i/5)**2,i,1.4-1.72*(i/5)**2,.78) for i in range(-5,6)],head)
    for i in range(-3,4):
        j = abs(i)
        y = i*1.45
        x = 5.15-2.37*(j/3)**2
        z = 1.54-1.48*(j/3)**2
        l = [2.92,4.32,3.13,2.66][j]
        tube(f"Fang{i}",ivory,[(x,y,z+.27,.65),(x+.55,y,z-.47,.72),
                               (x+1,y*.99,z-l*.5,.52),(x+.88,y*.92,z-l*.8,.38),
                               (x+.56,y*.84,z-l,.045)],head,n=16)
    for s in (-1,1):
        for j in range(2):
            x,y,z = 5.15-.65*j,s*(2.64+j*.98),-3.55+j*.63
            tube(f"Needle{s}{j}",ivory,[(x-.4,y,z-.32,.52),(x,y,z,.55),
                                       (x+.48,y*.94,z+1.57-.32*j,.04)],head)
        for i,a in enumerate([.13,.41,.71,1.04,1.38]):
            # Paired, swept locks, short at the part, long over the cheeks.
            length = [4.0,4.84,6.12,7.8,8.6][i]
            length += 1.18*twitch*max(0,1-i*.26)+.28*thrust
            def lock(d,b,z,r):
                return (d*cos(b),s*d*sin(b),z,r)
            tube(f"Lock{s}{i}",straw,[lock(1.7,a*.87,4.75,.68),lock(3.8,a-.12,3.89,1.24),
                 lock(5.26,a-.06,2.88-.22*(length-4),1.25),lock(5.92+.19*cos(i*5),a+.13,5-length*.76,1.01),
                 lock(6.72+.45*sin(i*5),a+.19,5-length+.39*sin(i*2),.04)],head,n=16)
        # Sweep the side locks down the neck, leaving the spine exposed.
        # Stagger both tips and partings so the two sides break differently.
        for i, path in enumerate([
            [(-.6,1.8,4.74,.75),(-1,3.8,3.85,1.23),(-1.27,5.17,1.72,1.13),
             (-1.68,5.79,-.31,.88),(-1.42,6.1,-1.86+.32*s,.04)],
            [(-1.32,1.43,4.6,.73),(-2.36,2.89,3.81,1.24),(-3.18,4.1,1.31,1.17),
             (-4.64,4.65,-1.34+.23*s,.86),(-5.54,4.31,-4.03+.61*s,.04)],
            [(-1.77,.51,4.56,.67),(-3.38,1.33,3.89,1.04),(-4.71,2.24,2.36,1.12),
             (-5.57,2.61,1.09+.29*s,.72),(-6.6,2.8,-.48+.59*s,.04)]
        ]):
            tube(f"LockBack{s}{i}",straw,[(x,s*y,z,r) for x,y,z,r in path],head if i == 0 else locks[i-1])
    for i,(x,y,z,length) in enumerate([(4.85,-2.72,-3.55,7.6),(5.1,1.53,-3.23,5.5),(5.99,-1.34,-1.84,3.95)]):
        length *= 1+.15*pulse-.28*rear
        tube(f"Drip{i}",spit,[(x,y,z,.22),(x+.1,y,z-.9,.18),(x+.14,y,z-length*.68,.098),
                             (x+.06+sway*.37,y,z-length+.7,.29),(x+sway*.55,y,z-length,.45),(x+sway*.57,y,z-length-.54,.02)],head)
    for i in range(-2,3):
        k = abs(i)
        x,y,z = [(1.1,0,9.72),(-2.14+i*.63,i*5.1,8.22),(-5.22+i*.15,i*3.79,5.7)][k]
        u,v,w = x*.49,y*.51,4.92-k*.93
        x += sway*(1-.15*k)
        y += (.34+.19*k)*pulse
        z -= .68*rear + twitch*.68
        tube(f"Socket{i}",gold,[(u*.72,v*.74,w-1.23,1.67),(u,v,w,1.52),(u*1.08,v*1.08,w+.43,1.09)],head)
        tube(f"Stem{i}",red,[(u,v,w-.36,1.23),(u*1.1,v*1.1,w+.6,1.06),
                             ((u+x)/2-.35,(v+y)/2,(w+z)/2,.66),
                             (x*.94,y*.94,z-.76,.91),(x,y,z,1.12)],head)
        oval(f"Bulb{i}",lamp,(x,y,z),(1.17,1.17,1.15),head)


def limbs(shoulder, rear, thrust, wave, walk, idle, pulse, twitch):
    rake = max(0,thrust-.81)*5
    for s in [-1,1]:
        px = 13.06-(9.38-5.26*s)*rear+2.1*thrust-.43*rake
        py = 9.08+1.5*rear+.25*thrust-2.74*rake
        pz = 11.98+7.85*rear-2.23*thrust+.18*rake
        if walk:
            px += 1.18*s*pulse
            py += .5*s*cos(wave)
            pz += 1.06*s*cos(wave)
        elif idle:
            pz += (.65+s*.51)*pulse + (2*twitch if s<0 else 0)
            px += .65*s*pulse
        start = V((shoulder,s*3.16,10.2+2*rear))
        elbow = V((7.4-(3.1-2.12*s)*rear,s*7.1,10.85+5.4*rear))
        wrist = V((px,s*py,pz))
        upper = (elbow-start).normalized()

        tube(f"Cuff{s}",gold,[(*start,3.18),(*(start+upper*1.65),3.21),
                              (*(start+upper*2.6),2.55),(*(start+upper*2.95),1.85)],n=24)
        arm = [(*start,2.32),(*(start+upper*2.6),2.37),(*elbow,1.87),
               (*(elbow.lerp(wrist,.59)+V((0,0,.58))),1.79),(*wrist,2.12)]
        tube(f"Arm{s}",red,arm,n=24,scales=True)
        # Three splayed digits with two raised scales above each hook.
        for j in [-1,0,1]:
            reach = 1-.23*abs(j)
            digit = V((1-(.56-.16*s)*rear,s*(.86*j+.21*rear-1.06*rake),-.14+.36*rear-.19*thrust+.47*rake)).normalized()
            joint = wrist+digit*(2.72*reach)+V((0,s*.76*j,.18*j))
            tip = joint+digit*1.13+V((0,s*j*.18,-.75))
            tube(f"Knuckle{s}{j}",red,[(*(wrist-digit*.76),1.23),
                 (*wrist.lerp(joint,.55),1.39),(*joint,1.19),(*tip,1.02),
                 (*(tip+digit*.22+V((0,0,-.41))),.74)],n=18)
            up = V((0,-s*j*.21,1)).normalized()
            oval(f"Spot{s}{j}",gum,joint+up*1.11,(.27,.24,.25))
            oval(f"Stud{s}{j}",red,joint+up*1.04+digit*.47,(.34,.3,.3))
            tube(f"Hook{s}{j}",claw,[(*tip,.86),(*(tip+digit*.63+V((0,0,-.66))),.81),
                 (*(tip+digit*.86+V((0,-s*j*.42,-1.76))),.53),
                 (*(tip+digit*.32+V((-.99,-s*j*.95,-2.38-.93*thrust+1.51*rake))),.03)],n=16)
        for j,a in enumerate([.62,1.42,2.25,2.83]):
            def toe(d,t,z,r):
                t += .03*(sin(wave+2*j+s) if walk else pulse*.36)*max(0,d-12)
                return (d*cos(t),s*.87*d*sin(t),z,r)
            tube(f"Collar{s}{j}",gold,[toe(9,a,2.6,2.4),toe(11.25,a,2.13,2.02),
                                      toe(12.23,a,1.86,1.94),toe(12.84,a,1.72,1.25)],n=20)
            tube(f"Foot{s}{j}",red,[toe(11,a,2.12,1.23),toe(13,a,1.57,1.32),
                                    toe(14.65,a-.075,.84,.83),toe(15.33,a-.16,.68,.56),
                                    toe(15.48,a-.24,1.31,.035)],n=16)
