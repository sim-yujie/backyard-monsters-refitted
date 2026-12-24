"""King Wormzer. Dimensions below are in native battle pixels."""
from math import sin, cos, pi, tau, radians
import random

import bpy
from mathutils import Vector as V
import paint


def rgb(s):
    return tuple((v/255)**2.2 for v in bytes.fromhex(s))


def link(name, parent, at, data=None):
    o = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(o)
    o.parent = parent
    o.location = at
    return o


def mesh(parent, name, mat, verts, faces):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.materials.append(mat)
    data.polygons.foreach_set("use_smooth", [True]*len(faces))
    return link(name, parent, (0,0,0), data)


def sample(points, n):
    # Interpolate the spine and both section radii together.
    for i in range(len(points)-1):
        for j in range(n):
            t = j/n
            yield tuple(b+.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)+d-a)))
                        for a,b,c,d in zip(points[max(i-1,0)], points[i], points[i+1],
                                           points[min(i+2,len(points)-1)]))
    yield points[-1]


def loft(parent, mat, path, axis=(0,1,0), sides=24, steps=4, closed=False):
    path = [(*p,p[-1]) if len(p)==4 else p for p in path]
    rings = list(sample(path,steps))
    if closed:
        rings.pop()
    centers = [V(p[:3]) for p in rings]
    verts, faces = [], []
    for i, (c, p) in enumerate(zip(centers,rings)):
        before = centers[i-1 if i or closed else 0]
        after = centers[(i+1)%len(rings) if closed else min(i+1,len(rings)-1)]
        t = (after-before).normalized()
        b = t.cross(V(axis)).normalized()
        a = b.cross(t)
        for j in range(sides):
            u = tau*j/sides
            k = len(verts)
            verts.append(c+a*(max(.01,p[3])*cos(u))+b*(max(.01,p[4])*sin(u)))
            if i:
                l = k+1 if j+1<sides else k+1-sides
                faces.append((k-sides,l-sides,l,k))
    if closed:
        for j in range(sides):
            k = (j+1)%sides
            faces.append((len(verts)-sides+j,len(verts)-sides+k,k,j))
    else:
        faces.extend([tuple(reversed(range(sides))),tuple(range(len(verts)-sides,len(verts)))])
    return mesh(parent,"Fold",mat,verts,faces)


def oval(parent, mat, at, size, tilt=0):
    o = loft(parent,mat,[(0,0,-cos(pi*i/16),sin(pi*i/16)) for i in range(17)], steps=1)
    o.location, o.scale = at, size
    o.rotation_euler.y = radians(tilt)
    return o


def tones(name, light, mid, dark, variation=.085):
    mat = paint.skin(name, rgb(light), rgb(mid), rgb(dark), mottling=variation,
                      crease=.92, crease_color=rgb("130609"))
    # Deepen occlusion in the overlapping rolls and reserve the light
    # wash for upward-facing planes.
    tree = mat.node_tree
    for node in list(tree.nodes):
        if node.type == 'AMBIENT_OCCLUSION':
            node.inputs["Distance"].default_value = .32
            link_out = node.outputs["AO"].links[0].to_socket
            glaze = tree.nodes.new("ShaderNodeMath")
            glaze.operation = 'POWER'
            glaze.inputs[1].default_value = 3
            tree.links.new(node.outputs["AO"],glaze.inputs[0])
            tree.links.new(glaze.outputs[0],link_out)
        if node.type == "MAP_RANGE":
            low = node.inputs["From Min"]
            if abs(low.default_value+.62)<.001:
                low.default_value = -.22
                node.inputs["From Max"].default_value = .53
            elif abs(low.default_value-.48)<.001:
                low.default_value = .70
    return mat


def palette():
    global hide, muscle, belly, lip, bone, thorn, throat, flesh, silver, red, stained, iron, gold, eye, green, soot
    hide = tones("Russet", "cb824e","6b2b14","2a0a07")
    muscle = tones("Sienna", "f3a969","783a1a","3e1109")
    belly = tones("Ochre", "d59b5b","7e451e","34150a")
    lip = tones("Muzzle", "ebac74","96512c","4c1c0e")
    bone = tones("Ivory", "ffebbd","d69962","824828")
    thorn = tones("Briar", "aa7161","58272a","1b0d12")
    throat = tones("Maw", "4c1018","24050d","0e0306")
    flesh = tones("Tongue", "eb5760","9a0a25","690718")
    silver = paint.paint("Silver",rgb("a59c98"),rgb("54454a"),scale=6,
                         streak=2, wear=.45, metal=.42, roughness=.39)
    red = tones("Vermilion", "b0241c","640a0c","3a040a")
    stained = smeared(silver)
    iron = paint.paint("Hematite",rgb("49434a"),rgb("302324"),wear=.12,metal=.55)
    gold = paint.rust()
    soot = tones("Recess", "251b21","10090c","07060a")
    eye = glow("Ice","39fffc",1.19)
    green = glow("Trace","54ff36",1.1)


def smeared(steel):
    """The drills' steel with irregular dark red stains instead of a clean stripe."""
    mat = steel.copy()
    mat.name = "Stained steel"
    tree = mat.node_tree
    base = tree.nodes["Principled BSDF"].inputs["Base Color"]
    place = tree.nodes.new("ShaderNodeTexCoord")
    noise = tree.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = .34
    noise.inputs["Detail"].default_value = 5
    noise.inputs["Distortion"].default_value = 1.3
    edge = tree.nodes.new("ShaderNodeMapRange")
    edge.inputs["From Min"].default_value, edge.inputs["From Max"].default_value = .49, .55
    edge.inputs["To Max"].default_value = .92
    mix = tree.nodes.new("ShaderNodeMixRGB")
    mix.inputs[2].default_value = (.19, .008, .006, 1)
    tree.links.new(place.outputs["Object"], noise.inputs["Vector"])
    tree.links.new(noise.outputs["Fac"], edge.inputs["Value"])
    tree.links.new(edge.outputs[0], mix.inputs[0])
    if base.links:
        tree.links.new(base.links[0].from_socket, mix.inputs[1])
    else:
        mix.inputs[1].default_value = base.default_value
    tree.links.new(mix.outputs[0], base)
    return mat


def glow(name, color, strength):
    mat = bpy.data.materials.new(name)
    bs = mat.node_tree.nodes["Principled BSDF"]
    bs.inputs["Base Color"].default_value = (*rgb(color),1)
    bs.inputs["Emission Color"].default_value = (*rgb(color),1)
    bs.inputs["Emission Strength"].default_value = strength
    if name == "Ice":
        tree = mat.node_tree
        edge = tree.nodes.new("ShaderNodeLayerWeight")
        ramp = tree.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].color = (.055,1,1,1)
        ramp.color_ramp.elements[1].color = (.002,.067,.064,1)
        ramp.color_ramp.elements.new(.27).color = (0,.75,.7,1)
        tree.links.new(edge.outputs["Facing"],ramp.inputs[0])
        for slot in ("Base Color","Emission Color"):
            tree.links.new(ramp.outputs[0],bs.inputs[slot])
    return mat


def mount(parent, start, end, name):
    o = link(name,parent,start)
    o.rotation_euler = (V(end)-V(start)).to_track_quat('Z','Y').to_euler()
    return o


def collar(parent, mat, z, radius, depth):
    loft(parent,mat,[(0,0,z+depth*a,b*radius) for a,b in
                     [(-.5,.86),(-.4,.99),(.35,1),(.5,.87)]],steps=2)


def auger(parent, start, end, radius, turns, tip=False):
    shaft = mount(parent,start,end,"Axle")
    length = (V(end)-V(start)).length
    collar(shaft,iron,-.3,radius,1.45)
    collar(shaft,gold,-.63,radius*1.04,.48)
    if not tip:
        for i in range(12):
            a = tau*i/12
            oval(shaft,iron,(radius*1.04*cos(a),radius*1.04*sin(a),-.63),(.21,)*3)
    collar(shaft,silver,-.12,radius*1.04,.48)
    bit = link("Bit",shaft,(0,0,0))
    verts, faces, bands = [], [], []
    # Machine a continuous helical land with a raised cutting lip.
    n, m = 48, 96
    for i in range(m+1):
        u = i/m
        for j in range(n):
            a = tau*(j/n+turns*u)
            h = (-j/n)%1
            ridge = max(0,1-abs(h-.38)/.19)
            r = radius*((1-u)**.86*(.896+.173*ridge)+.005)
            verts.append((r*cos(a),r*sin(a),length*u))
            if i:
                k = i*n+j
                l = i*n+(j+1)%n
                faces.append((k-n,l-n,l,k))
                bands.append(int(.04<h<.2))
    faces.extend([tuple(reversed(range(n))),tuple(range(n*m,n*(m+1)))])
    blade = mesh(bit,"Flute",stained,verts,faces)
    blade.data.materials.append(iron)
    blade.data.polygons.foreach_set("material_index",bands+[0,1])
    return bit


def arc(parent, mat, x, z, width, height, tube, start=0, stop=tau):
    points = []
    for i in range(41):
        a = start+(stop-start)*i/40
        points.append((x-.52*sin(a)-.44*cos(a)**2,width*cos(a),z+height*sin(a),tube if 0<i<40 or stop-start==tau else .05))
    return loft(parent,mat,points,(1,0,0),sides=12,steps=1,closed=stop-start==tau)


def face():
    global tongue, lids
    oval(head,hide,(0,0,.35),(5,5.7,5.15))
    auger(head,(.54,0,4.26),(-3.7,0,11.12),3.95,2.35)
    oval(head,throat,(4.55,0,-.55),(1.35,4.83,4.16),-10)
    arc(head,lip,5.22,-.56,4.94,4.15,.86)
    arc(head,belly,4.56,-.62,5.37,4.82,.45,2.75,6.65)
    tongue = link("Loll",head,(5.5,0,-1.34))
    loft(tongue,flesh,[(0,0,0,1.6,.9),(1.28,0,.16,2.15,1.22),
                       (2.54,-.22,-.34,1.98,1.12),(3.34,-.37,-1.75,1.62,1),
                       (3.37,-.42,-2.76,1.17,.76),(3.22,-.4,-3.37,.03)])
    oval(head,lip,(5.53,0,2.44),(1.06,1.14,.95))
    lids = []
    for s in (-1,1):
        # Tusk curls inward over the dark corner of the mouth.
        loft(head,bone,[(5.43,s*3.22,-3.52,.85),(6.12,s*3.72,-2.32,.91),
                        (6.54,s*3.72,-.94,.61),(6.44,s*3.13,.25,.015)])
        loft(head,bone,[(6,s*2.23,-3.94,.63),(6.39,s*2.39,-3,.53),
                        (6.6,s*2.52,-2.09,.02)])
        for j in range(3):
            y = .72+1.37*j
            x = 5.94-.07*y*y
            z = 1.92-.048*y*y
            loft(head,bone,[(x-.58,s*y,z+.64,.69),(x+.3,s*y,z+.15,.68),
                            (x+.67,s*(y+.08),z-(1.46 if j==1 else 1.03),.02)])
        socket = link("Orbit",head,(4.37,s*2.24,3.57))
        socket.rotation_euler.z = s*.5
        oval(socket,thorn,(0,0,0),(1.27,2.35,1.8))
        oval(socket,soot,(.52,0,0),(1,2.04,1.53))
        lids.append(oval(socket,eye,(1.3,0,-.04),(.6,1.22,1.04)))
        loft(socket,bone,[(1.44,-s*2.17,-.15,.23),(1.6,-s*1.36,.65,.51),
                          (1.3,s*.93,1.53,.54),(.35,s*2.87,.54,.11)],axis=(0,0,1))
        loft(socket,lip,[(1.59,-s*1.52,-.52,.17),(1.47,s*.14,-1.04,.33),
                         (.38,s*2.31,-.47,.26)],axis=(0,0,1))
        oval(head,soot,(6.42,s*.36,2.62),(.26,.23,.44))
        loft(head,lip,[(3,s*3.8,3.52,.92),(1.4,s*5.2,3,.78),
                       (-.56,s*5.68,3.34,.69),(-2.4,s*5,4.52,.06)])



def stud(parent, point, r, mat=None):
    return oval(parent, mat or gold, point,(r*.7,r,r))


def block(parent,mat,at,dims,edge):
    bpy.ops.mesh.primitive_cube_add()
    obj = bpy.context.object
    obj.parent = parent
    obj.location = at
    for v in obj.data.vertices:
        for i in range(3):
            v.co[i] *= dims[i]*.5
    obj.data.materials.append(mat)
    mod = obj.modifiers.new("Rolled corners","BEVEL")
    mod.width = edge
    mod.segments = 4
    return obj


def engine():
    box = link("Gauge",torso,(9.84,0,.58))
    box.rotation_euler.y = -.14
    block(box,iron,(1.33,0,-1.37),(1.47,6.47,1.94),.47)
    block(box,iron,(0,0,0),(3.08,7.48,4.82),.88)
    block(box,gold,(1,0,.73),(1.47,7.22,3.18),.68)
    block(box,soot,(1.64,0,.71),(.63,6.26,2.44),.29)
    pulse = [(-2.66,0),(-1.44,0),(-1,.48),(-.57,-.51),(0,.71),(.47,-.26),
             (.91,.34),(1.26,0),(2.66,0)]
    loft(box,green,[(1.99,y,.73+z,.188) for y,z in pulse],(1,0,0),sides=10)
    for s in (-1,1):
        for y in (1.41,2.65):
            stud(box,(2.04,s*y,-1.44),.43,silver)
        for z in (-.73,.58):
            stud(box,(.68,s*3.74,z),.46)
    port = mount(box,(1.42,0,-1.42),(2.48,0,-1.7),"Vent")
    collar(port,gold,.64,1,1.34)
    collar(port,soot,1.33,.67,.06)


def spike(parent, start, end, r):
    socket = mount(parent,start,end,"Barb")
    socket.location += (V(end)-V(start)).normalized()*.64
    length = (V(end)-V(start)).length
    oval(socket,hide,(0,0,0),(1.47*r,1.47*r,.96*r))
    collar(socket,thorn,.45*r,1.1*r,.42*r)
    loft(socket,thorn,[(0,0,.34*r,r),(0,0,length*.57,.6*r),
                       (-.35*r,0,length,.02)],sides=14)


def shoulders():
    loft(torso,hide,[(0,0,-4,6,6),(0,0,-1,9.6,8.7),(.22,0,3,10.3,9.15),
                     (.66,0,6.7,10,8.8),(1,0,9,8,6.8),(1.3,0,11,5,5),
                     (1.4,0,12.34,.2)])
    for s in (-1,1):
        # Paired sweep from the spine to the scapulae.
        for i in range(3):
            z = .24+2.58*i
            loft(torso,muscle if i else belly,
                 [(-7.6,0,z-.65,.54),(-8.08+.27*i,s*3,z,1.9,1.61),
                  (-6+.39*i,s*6,z+.7,2.43,1.91),(-2,s*8,z+.91,2.2),
                  (2,s*7,z+1,.5)],(0,0,1))
        loft(torso,muscle,[(-6,0,7.32,1.5),(-4.2,s*3,8.25,3.28),
                           (-2.4,s*6,8,3.07),(1.8,s*8.3,6.91,2.73),(4,s*8,5,.3)])
        loft(torso,belly,[(8.67,0,1.8,1.26),(8,s*4.5,2.24,2.06),
                          (5,s*7.45,3.39,1.92),(1,s*8.47,3.17,.3)],(0,0,1))
        spike(torso,(-2.65,s*3.5,10.45),(-3.93,s*4.44,14.5),1.15)
        spike(torso,(-2.16,s*6.85,10),(-3.22,s*8.48,13.13),.96)
        spike(torso,(-5.32,s*5.25,8.33),(-8.26,s*6.42,11.44),1.01)
        spike(torso,(-7.1,s*2.25,7.5),(-10.24,s*2.67,9.77),.87)
        loft(torso,hide,[(-6.4,s*1.3,8.63,.83),(-4.5,s*2,10.31,1.19),
                         (-2.8,s*1.95,11.25,1.34),(-.5,s*2,11.23,.83)])


def limb(s):
    arm = link("Arm",torso,(1,s*8,6))
    loft(arm,muscle,[(0,0,3.4,1.8),(0,0,1,3.68),(.27,s*.43,-1.7,3.51),
                     (1.52,s,-3.9,3.09),(4,s*1.62,-4.96,2.94),(7,s*1.7,-5,2.8)])
    cap = oval(arm,muscle,(.4,s*1.5,1.28),(4.08,3.49,3.2),27)
    oval(arm,muscle,(2.45,s*2.26,-1.38),(2.67,2.69,3.51),-31)
    oval(arm,hide,(-.66,s*2.14,-1.36),(2.63,2.28,3.38),-29)
    for i in range(2):
        loft(arm,belly if i else muscle,
             [(1,s*2.48,-4.2,.73),(3,s*3.57,-4.1-1.6*i,1.47),
              (5,s*3.62,-4.4-1.64*i,1.08),(7,s*3.5,-4.74-i*1.22,.66)])
    spike(arm,(-.88,s*3,3.38),(-2.09,s*4.37,5.98),.85)
    loft(arm,muscle,[(-.5,s*2.68,2.68,.5),(1.71,s*4.22,1.95,.73),
                     (3.38,s*3.47,.48,.48),(3.71,s*2.49,-1.32,.13)])
    for u,v,r in [(.1,.16,.09),(.31,.09,.04),(-.02,.31,.052),(.6,-.11,.054)]:
        oval(cap,hide,(u,s*(1-u*u-v*v)**.5,v),(r,.042,r*.84))
    drill = auger(arm,(7.1,s*1.7,-5),(18.55,s*2.32,-6.93),3.86,2.54)
    # Flexible supply line, updated at the wrist on each frame.
    data = bpy.data.curves.new("Hose","CURVE")
    data.dimensions = "3D"
    data.bevel_depth = .58
    data.bevel_resolution = 3
    data.materials.append(iron)
    curve = data.splines.new("BEZIER")
    curve.bezier_points.add(3)
    for p in curve.bezier_points:
        p.handle_left_type = p.handle_right_type = 'AUTO'
    hose = link("Hose",torso,(0,0,0),data)
    # Keep the last two control points in the rotating forearm's space.
    for point, co in zip(curve.bezier_points,[(10.57,s*3,1),(11.43,s*4.7,-.34),
                                             (6.45,-s*1,-7.9),(6.17,s*.36,-7.11)]):
        point.co = co
    hook = hose.modifiers.new("Cuff","HOOK")
    hook.object = arm
    hook.vertex_indices_set(list(range(6,12)))
    arms.append((s,arm,drill))


def abdomen():
    global rolls, tail
    rolls = []
    rump = loft(body,hide,[(10,0,6,.1),(9,0,6,5,4),(6,0,6.5,9,6.4),
                           (0,0,6.9,11.2,7.2),(-6,0,7,10,7),(-10,0,7.4,7,6),
                           (-13,0,8.5,4,4),(-14,0,9,.1)],sides=64,steps=16)
    # Folds converge towards the tail and pinch into darker seams.
    d = rump.data
    rng = random.Random(8)
    creases = d.attributes.new("crease","FLOAT","POINT")
    for v in d.vertices:
        x,y,z = v.co
        a = tau*(v.index%64)/64
        t = (x+.47*z+.46*cos(3*a))*1.48
        pinch = (.5+.5*cos(t))**6
        weight = min(1,max(0,(6-x)*.26),max(0,(x+14)*.33),max(0,z*.52))
        v.co += V((0,cos(a),-sin(a)))*weight*(.32-.63*pinch+.08*sin(5*a+t))
        creases.data[v.index].value = .66*pinch*weight
    d.update()
    for i in range(175):
        v = d.vertices[rng.randint(36,94)*64+rng.randrange(64)]
        if v.co.z<3 or v.co.z>12.4:
            continue
        r = .12+.48*rng.random()**3
        spot = oval(body,thorn if i%5 else muscle,v.co,(r,r*.78,.42*r))
        spot.rotation_euler = v.normal.to_track_quat('Z','Y').to_euler()
    for s in (-1,1):
        for i in range(3):
            z = 2.89+3.23*i
            o = loft(body,belly,[(7.78,0,z,.72),(8.52-.38*i,s*1.86,z,2.24,2.96-.32*i),
                                 (7.41,s*5.07,z+.2,2.23,2.61),(4.35,s*8,z+.77,1.98),
                                 (1,s*9,z+1,.6)],axis=(0,0,1))
            rolls.append((o,i,s))
    tail = link("Curl",body,(-11.28,0,8))
    path = [(0,0,-1,4.29),(-1.75,0,.8,3.66),(-2.72,0,3.79,2.73),
            (-2.68,0,6.4,2.1),(-2.64,0,8.55,1.69),(-3.32,0,10.34,1.39),
            (-4.44,0,11.53,1.23)]
    loft(tail,hide,[(x,y,z,r*.86) for x,y,z,r in path])
    for i,(a,b) in enumerate(zip(path,path[1:])):
        x,y,z,r = a
        p,q,h,w = b
        loft(tail,belly if i>1 else muscle,
             [(x,y,z,.92*r),(.55*x+.45*p,0,.55*z+.45*h,.55*r+.55*w),(p,q,h,w*.92)])
    auger(tail,path[-1][:3],(-8.55,0,15.27),1.57,1.84,True)


def build():
    global torso, head, body, arms
    root = link("Worm",None,(0,0,0))
    root.scale = (.1,)*3
    body = link("Base",root,(0,0,0))
    torso = link("Spine",root,(0,0,10))
    head = link("Skull",torso,(3.38,0,9))
    palette()
    abdomen()
    shoulders()
    face()
    engine()
    arms = []
    for s in (-1,1):
        limb(s)
    return root


def drive(obj, index, expression):
    driver = obj.driver_add("delta_rotation_euler",index).driver
    var = driver.variables.new()
    var.name = "view"
    var.targets[0].id = torso.parent.parent
    var.targets[0].data_path = 'rotation_euler[2]'
    driver.expression = expression


def pose(name, phase):
    walk = name == "walk"
    attack = name == "attack"
    t = tau*phase
    f = round(phase*5) if attack else 4
    wave = sin(2*t) if walk else 0 if attack else sin(t)
    shift = sin(t) if walk else 0 if attack else .54*sin(t)
    tilt = [-6,-16,9,16,0][f] + (4 if walk else 1.7)*wave
    torso.rotation_euler = (radians(4*shift), radians(tilt), radians(5*shift))
    torso.location = ([0,.48,.61,1.07,0][f],.38*shift,
                      10+[.26,.84,.07,-1.1,0][f]+.59*wave)
    torso.scale.y = .968
    torso.scale.z = 1+.022*wave-[0,0,.025,.09,0][f]
    body.scale = (1-.028*wave,1+.018*wave,1+.042*wave)
    tail.rotation_euler = (.17*shift+.068,.085*wave+[.04,.03,.01,-.03,0][f],0)
    for roll,i,s in rolls:
        pulse = sin((2 if walk else 1)*t-.98*i)
        strength = .61 if walk else .25 if not attack else 0
        roll.location = (strength*pulse,.16*shift, strength*.72*wave)
    head.rotation_euler = (0,radians(-tilt*.31-2.4*wave),
                           .08*shift if walk else .19*shift)
    tongue.rotation_euler = (.33*shift,.22*wave+[0,-.27,.16,-.14,0][f],-.26*shift)
    for lid in lids:
        lid.scale.z = .055 if name=="idle" and phase==.625 else 1.04
    torso["lift"] = [.36,1.,0.,0.,0.][f]
    if not head.animation_data:
        drive(head,2,"-.275*cos(view)")
    for s, arm, drill in arms:
        pump = s*shift*(10 if walk else 6)
        arm.rotation_euler.y = radians([12,22,6,-1,0][f]+pump-2*wave)
        # The painted anticipation has both drills high at the two axial
        # views. Ease into it over the turn, retaining a low side wind-up.
        if not arm.animation_data:
            drive(arm,1,"-(1.20-.14*sin(view))*sin(view)**10*lift")
            var = arm.animation_data.drivers[0].driver.variables.new()
            var.name = "lift"
            var.targets[0].id = torso
            var.targets[0].data_path = '["lift"]'
        arm.location.x = 1+[-.54,-1.15,1.17,1.64,0][f]+.52*pump/10
        arm.rotation_euler.z = s*radians([3,1,-3,-3,0][f])
        drill.rotation_euler.z = s*(t if walk else f*pi*.5 if attack else .43*wave)
