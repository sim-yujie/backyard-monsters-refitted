"""Fang. Coordinates in battle pixels, with X through the nose."""
from math import atan2, cos, exp, sin, pi, tau, radians
import bpy
from mathutils import Vector, Matrix
import paint


def color(hexcode):
    return tuple(((c/255+.055)/1.055)**2.4 for c in bytes.fromhex(hexcode))


def wash(name, light, mid, dark):
    m = paint.skin(name, color(light), color(mid), color(dark), mottling=.09)
    for n in m.node_tree.nodes:
        if n.type == 'AMBIENT_OCCLUSION':
            n.inputs['Distance'].default_value = .95
    return m


def link(name, parent, data=None):
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    return obj


def mesh(name, parent, mat, verts, faces, smooth=0):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.materials.append(mat)
    data.polygons.foreach_set('use_smooth', [True]*len(faces))
    obj = link(name, parent, data)
    if smooth:
        sub = obj.modifiers.new("Round", 'SUBSURF')
        sub.render_levels = smooth
    return obj


def oval(parent, name, mat, pos, scale, deform=None, density=1):
    verts, faces = [], []
    n = 36*density
    for i in range(20*density+1):
        b = pi*(i/(20*density)-.5)
        for j in range(n):
            a = tau*j/n
            v = (cos(b)*cos(a), cos(b)*sin(a), sin(b))
            verts.append(deform(*v) if deform else v)
            if i:
                k = i*n+j
                l = i*n+(j+1)%n
                faces.append((k-n,l-n,l,k))
    obj = mesh(name, parent, mat, verts, faces)
    obj.location, obj.scale = pos, scale
    return obj


def sweep(parent, name, mat, path, axis=(0,1,0), profile=None, smooth=2):
    """Sections normal to the spine. First radius runs along the projected axis."""
    if profile is None:
        profile = [(cos(tau*j/12),sin(tau*j/12)) for j in range(12)]
    points = [Vector(p[:3]) for p in path]
    verts, faces = [], []
    n = len(profile)
    u = Vector(axis)
    for i, (p, section) in enumerate(zip(points,path)):
        t = (points[min(i+1,len(points)-1)]-points[max(i-1,0)]).normalized()
        v = t.cross(u).normalized()
        u = v.cross(t)
        for j, (a,b) in enumerate(profile):
            verts.append(p+u*(a*section[3])+v*(b*section[-1]))
            if i:
                k = i*n+j
                l = i*n+(j+1)%n
                faces.append((k-n,l-n,l,k))
    faces.extend([tuple(reversed(range(n))),tuple(range(len(verts)-n,len(verts)))])
    return mesh(name, parent, mat, verts, faces, smooth)


def silver():
    # Reflections of the sky, earth and a hard strip of direct light across the blade.
    m = paint.paint('Honed steel',color('43414e'),color('666271'),metal=.63,
                    streak=3,wear=.04,roughness=.45)
    node, mix = paint._brushes(m.node_tree)
    shader = m.node_tree.nodes['Principled BSDF']
    normal = node('NewGeometry', {}, 'Normal')
    angle = node('VectorMath',{0:normal,1:(-.24,-.23,.94)},'Value',operation='DOT_PRODUCT')
    factor = node('MapRange',{'Value':angle,'From Min':-1})
    bands = node('ValToRGB',{0:factor})
    ramp = bands.node.color_ramp
    ramp.elements.remove(ramp.elements[-1])
    ramp.elements[0].color = (*color('191322'),1)
    for p,c in [(.36,'201b30'),(.44,'646478'),(.48,'242036'),(.53,'a5a4ae'),
                (.61,'dfded6'),(.735,'595969'),(.79,'fffdeb'),(.837,'a8aab2'),
                (.92,'87899b'),(1,'ebe8de')]:
        ramp.elements.new(p).color = (*color(c),1)
    # Keep the narrow reflection brighter than the brushed flats after reduction.
    flash = node('MapRange', {'Value':factor,'From Min':.736,'From Max':.803})
    fade = node('MapRange', {'Value':factor,'From Min':.848,'From Max':.809})
    stripe = node('Math',{0:flash,1:fade},operation='MULTIPLY')
    m.node_tree.links.new(mix(bands,(2.3,2.2,2.1,1),stripe),shader.inputs['Emission Color'])
    shader.inputs['Emission Strength'].default_value = .68
    return m


def features():
    def back(x,y,z,record=False):
        # Pinch the valleys between the lobes and carry the folds down the sides.
        ridge = cos(9*x+1.9*z+1.4*sin(5*y))
        groove = exp(-5*(ridge+1))*max(0,min(1,z+.76))
        h = (1+.031*ridge+.042*cos(9*y+3*x)*sin(6*z-4*x)
             +.018*cos(15*x+2*y)*cos(12*y-z)-.036*groove)
        if record:
            creases.append(.54*groove)
        return (x*h,y*(1+.15*x)*h,z*(1+.08*x)*h)
    creases = []
    haunch = oval(head,'Haunch',red,(-1.14,0,0),(6.86,6.1,4.73),lambda *v: back(*v,record=True),density=3)
    haunch.data.attributes.new('crease','FLOAT','POINT').data.foreach_set('value',creases)
    spine_tip = wash('Spur','976749','472229','240f1a')
    for s in [-1,1]:
        for a,b,r in [(.41,.24,.45),(.83,.56,.38),(1.17,.19,.41),
                      (.54,.91,.42),(1.06,.89,.32)]:
            direction = Vector((-sin(b)*cos(a),s*sin(a),cos(a)*cos(b)))
            start = Vector(haunch.location)+Vector(haunch.scale)*Vector(back(*direction))
            normal = (direction+Vector((-.31,0,.3))).normalized()
            oval(head,'Knob',red,start-normal*.23,(1.62*r,1.3*r,1.32*r))
            sweep(head,'Spur',spine_tip,[(*(start+normal*d*r),w*r) for d,w in
                  [(-.39,.88),(.39,1.03),(1.18,.74),(2.58,.018)]],(1,0,0))
    oval(head,'Cavern',maw,(4,0,-.04),(2.12,4.92,3.15))
    oval(jaw,'Chin',red,(4.51,0,-2.82),(2.65,4.88,2.07),
         lambda x,y,z:(x-.13*y*y-.08*cos(8*y),y,z+.14*cos(7*y)))
    lip = [(6.97-.055*i*i,i,-1.97+.74*cos(i*.73),.78) for i in range(-5,6)]
    sweep(jaw,'Pout',red,lip,(1,0,0))
    for i in range(-2,3):
        y = i*1.21
        x = 6.91-.055*y*y
        z = -1.92+.74*cos(y*.73)
        t = .24*sin(2*i+.8)
        sweep(jaw,'Tooth',ivory,[(x,y,z,.56),(x+.12,y,z+.94,.45),(x+.08,y,z+1.67+t,.22),
                                  (x+.24,y+t,z+2.2+t,.02)])
    oval(head,'Bridge',red,(5.03,0,2.22),(2.41,3.56,2.57))
    oval(head,'Snout',red,(6.77,0,2.19),(1.65,2.27,1.47),
         lambda x,y,z:(x-.16*cos(9*y)*max(0,z),y,z+.23*y*y))
    for s in [-1,1]:
        oval(head,'Nostril',fold,(8.05,.56*s,3),(.24,.2,.36)).rotation_euler.y = -.56
        sweep(jaw,'Fang',ivory,[(5.93,3.9*s,-2.79,.97),(6.4,4.03*s,-1.25,.74),
                                 (6.72,4.29*s,-.3,.38),(6.67,4.22*s,.84,.025)])
        oval(head,'Jowl',red,(3.56,4.31*s,-.67),(2.14,1.85,2.65))
        eye = link('Eye',head)

        eye.location = (4.36,4.39*s,2.13)
        eye.rotation_euler = (0,-.16,s*.59)
        oval(eye,'Socket',red,(-.71,0,.02),(2.45,2.85,2.78))
        oval(eye,'Socket hollow',fold,(.23,0,-.06),(1.7,2.51,2.35))
        lid = link('Blink',eye)
        eyes.append(lid)
        oval(lid,'White',white,(.55,0,0),(1.82,2.12,1.98))
        oval(lid,'Pupil',black,(2.28,-s*.36,.14),(.24,.72,.72))
        oval(lid,'Catchlight',white,(2.467,-s*.51,.46),(.086,.18,.18))
        sweep(eye,'Lower lid',red,[(1,-s*1.82,-1,.15),(1.12,-s*1.25,-2,.4),
              (.95,s*.9,-2.53,.49),(.73,2.73*s,-1.22,.43),(.6,2.63*s,.86,.16)],(1,0,0))
        for x,y,z,r in [(6.48,1.69,3.86,.5),(4.25,5.32,4.06,.59),
                        (3,6.01,3.52,.38),(1.72,4.37,3.3,.33)]:
            sweep(head,'Thorn',horn,[(x,s*y,z-.24,r),(x,s*y,z+.54*r,r*.83),
                                     (x-.54*r,s*(y+.69*r),z+2.85*r,.016)])
    path = [(7.23,0,1.82,1.21,1.05),(7.07,1.4,1.89,1.16,1.03),
            (6.62,3.8,3.91,.88,.76),(5.33,5.62,4.49,.86,.68),
            (3.92,6.73,3.52,.71),(3.6,6.89,2.25,.4)]
    sweep(head,'Brow',red,[(x,-y,*r) for x,y,*r in path[:0:-1]]+path,(1,0,0))


def blade(s,i):
    # Shoulder, stance and crest of each sickle, from rump to chin.
    x,y,tx,ty,h = [(-4.38,4.2,-9.1,9.6,1.12),
                   (-.86,5.6,-1.15,12.25,1.89),
                   (2.86,5.54,5.72,7.54,.07)][i+1]
    dx,dy = tx-x,ty-y
    mount = Vector((x,s*y,-1.68))
    oval(head,'Hip',fold,mount,(1.37,1.06,1.24))
    oval(head,'Flange',red,mount+Vector((0,s*.36,0)),(1.24,1.03,1.13))
    path = [(x,s*y,-1.66,.83,.69),
            (x+dx*.14,s*(y+dy*.14),h-.07,1.07,.71),
            (x+dx*.41,s*(y+dy*.41),h+1,1.16,.76),
            (x+dx*.83,s*(y+dy*.83),h-1,1.09,.72),
            (x+dx*1.07,s*(y+dy*1.07),-4.08,.95,.61),
            (x+dx*1.08,s*(y+dy*1.08),-7.32,.53,.34),
            (tx,s*ty,-9.25,.03,.04)]
    profile = [(1,0),(.94,.63),(.79,.87),(0,1.02),(-.79,.87),(-.94,.63),(-1,0),
               (-.94,-.62),(-.77,-.86),(0,-1),(.77,-.86),(.94,-.62)]
    obj = sweep(body,'Scythe',steel,path,(dy,-s*dx,0),profile)
    obj.data.materials.append(edge)
    for f in obj.data.polygons:
        if f.index%12 in (0,5,6,11):
            f.material_index=1
    legs.append((obj,s,i,[v.co.copy() for v in obj.data.vertices]))


REST = [(-5.7,0,-.85),(-7.35,0,.31),(-8.56,0,2.16),(-9.04,0,4.27),
        (-9.52,.31,6.09),(-9.33,.88,7.38),(-8.66,1.58,8.2),(-7.72,2.47,8.73),
        (-6.52,3.37,8.98)]


def tail():
    for i in range(8):
        r = 3.53-.413*i
        rings.append(sweep(body,'Ring',orange,[(f,0,0,r*w) for f,w in
              [(-.33,.66),(-.08,.88),(.06,1.01),(.24,1.025),(.64,.95),(.96,.74),(1.25,.61)]]))
        pigment = rings[-1].data.attributes.new('crease','FLOAT','POINT')
        for k,point in enumerate(pigment.data):
            point.value = (.64,.34,0,0,.14,.68,.85)[k//12]
    oval(star,'Heart',orange,(0,0,0),(.91,1.23,1.23))
    for i in range(6):
        finger = link('Claw',star)
        finger.rotation_euler.x = i*tau/6
        oval(finger,'Knuckle',gold,(.55,1.05,0),(.66,.57,.56))
        sweep(finger,'Hook',gold,[(.04,.83,0,.52),(.2,1.8,0,.56),(.83,2.64,0,.37),
                                    (1.78,2.65,.28,.27),(2.18,2.16,.57,.015)],(0,0,1))


def curl(path):
    for ring,a,b in zip(rings,path,path[1:]):
        ring.location = a
        ring.rotation_euler = (b-a).to_track_quat('X','Z').to_euler()
        ring.scale.x = (b-a).length
        ring.scale.y = ring.scale.z = max(.72, min(1, 1.33-.17*ring.scale.x))
    star.location = path[-1]
    aim = path[-1]-path[-2]
    if striking:
        aim.z -= 1.55
    else:
        a = -root.parent.rotation_euler.z-root.rotation_euler.z
        aim = aim*.46 + Vector((sin(a),-cos(a),.1))*1.82
    star.rotation_euler = aim.to_track_quat('X','Z').to_euler()


# Foot spread in the ground plane. Keep the three arcs staggered as the
# shoulder turns edge-on. Angles run from far side through profile to far side.
FAN = [
    (-180, (12,8.7,-10)), (-150, (12.9,9.4,-10.6)), (-135, (12,8.5,-6)),
    (-120, (12,8.4,0)), (-110, (11.8,8,3)), (-99, (6.7,9.7,12.2)),
    (-90, (6.7,9.7,12.2)),
    (-60, (4.1,8,11.8)), (-30, (-3,2.2,6.8)), (0, (-7,-2,3)),
    (25, (-8.2,-3.2,2)), (60, (-12,-8.6,-4.1)), (90, (-12.2,-9.6,-7)),
    (95, (-12.2,-9.6,-7)), (101, (-7,-9.6,-12.2)), (120, (0,-9,-12)), (140, (7,-8.6,-11.6)),
    (155, (12.5,-7.4,-10)), (170, (12,3,-10)), (180, (12,8.7,-10))]


def interpolate(keys,angle):
    for (a,u),(b,v) in zip(keys,keys[1:]):
        if angle <= b:
            f = (angle-a)/(b-a)
            return [x+(y-x)*f for x,y in zip(u,v)]
    return keys[-1][1]


def fan(a):
    across = Vector((cos(a),sin(a),0))
    toward = Vector((sin(a),-cos(a),0))
    for obj,s,i,base in legs:
        angle = atan2(sin(a),-s*cos(a))*180/pi
        reach = interpolate(FAN,angle)[i+1]
        near = max(0,-s*cos(a))
        # The painted left and right profiles stagger different feet.
        if s > 0:
            reach -= (.56,1.47,3.21)[i+1]*max(0,1-abs(angle-24)/26)
            reach += (2.41,2.3,.68)[i+1]*max(0,1-abs(angle+30)/30)
        elif angle>90:
            reach += max(0,1-abs(angle-155)/25)*(-1.45,-1.6,-1.25)[i+1]
        delta = -s*reach-across.dot(base[-1])
        for k,(v,co) in enumerate(zip(obj.data.vertices,posed_legs[obj])):
            section = k//12
            arc = (0,.11,.54,1,.91,.36,0)[section]
            if s>0:
                arc += (0,.34,1.25,1.86,1.85,1.39,0)[section]*max(0,sin(a))*(1.08+.68*i)
                arc -= 1.91*max(0,1-abs(angle+30)/30)*sin(pi*section/6)
            v.co = co + across*(delta*(0,.15,.39,.77,.96,1,1)[section]+s*near*arc)
            # Foreshorten the far stride to show more of the blade below the jaw.
            v.co += toward*max(0,s*cos(a))*4.2*(section/6)**2
        obj.data.update()


def register(scene):
    # Match the small perspective shift around the fixed ground shadow.
    a = -root.parent.rotation_euler.z
    # Screen offset, lift and the resting tail's lateral swing, bow and drop.
    # Interpolate between the painted views, including the wrap through profile.
    offset, lift, drift, bend, drop = interpolate([
        (0,  (-2.28,-.49, -1,3,.7)),
        (24, (-2.06,-2.25, -1.3,2.6,.63)),
        (46, (-4.28,-2.68, -3,2.1,1)),
        (64, (-3.32,-2.66, -4,-.9,1)),
        (79, (-1.13,-2.74, -6,0,.7)),
        (94, (.82,-2.67, -.6,2,.5)),
        (116,(2.62,-2.37, -1,1,.75)),
        (134,(3.65,-1.98, -2,.8,1)),
        (156,(2.83,-1.14, -3.2,-.93,.1)),
        (182,(2.93,-.4, 4,2,.55)),
        (212,(1.69,1.13, 3.2,1.06,0)),
        (228,(1.31,1.83, 2.16,.91,0)),
        (245,(1.07,2.44, 1,.7,0)),
        (262,(.49,2.89, .24,.3,0)),
        (278,(-.91,2.84, -.18,.39,0)),
        (295,(-1.66,2.66, -.6,1.1,-.1)),
        (312,(-2.02,2, -.87,1.7,-.2)),
        (328,(-1.38,1.42, -1.1,2.34,-.3)),
        (360,(-2.28,-.49, -1,3,.7))
    ], a*180/pi%360)
    if striking:
        # Ease the vertical change as the extended tail turns away.
        lift -= .54*max(0,-sin(a))**2
    root.rotation_euler.z = -.16*cos(a)*max(0,-sin(a))**2
    root.location = (offset*cos(a),offset*sin(a),lift)
    angle = a-root.rotation_euler.z
    fan(angle)
    path = [p.copy() for p in spine]
    across = Vector((cos(angle),sin(angle),0))
    for i,p in enumerate(path):
        f = i/8
        if striking:
            # Swing past the far brow in three-quarter views.
            forward = max(0, sin(a))
            p.y += f*f*15.4*cos(a)*forward**2
            p.z += f*f*5.7*abs(cos(a))*forward**4
            p.z += (5.31*max(0,sin(a))**6+3.18*max(0,-sin(a))**1.28)*sin(f*pi*.66)
        else:
            p.y += f*f*(-2.1*cos(a) - 2.7 + 4.18*max(0,sin(a))**10)
            p.x += f**4*(1.05-2.16*cos(a))
            p.y += (5.6*sin(f*pi)-1.72*f)*max(0,sin(a))**3
            p.z += f*(1.62-.48*cos(a)+.44*cos(a)**4)
            p.x += sin(pi*f)*(2.46*cos(a)**2)
            p += across*(drift*f*f + bend*sin(pi*f)*(.78+.38*f))
            p.z -= f*drop
    curl(path)
    root.scale = (.947+.087*sin(a)-.032*max(0,-sin(2*a))*max(0,sin(a)),)*3


def build():
    global root, body, head, jaw, star, eyes, rings, legs
    global red, ivory, white, black, maw, steel, orange, edge, horn, fold, gold
    root = link('Fang',None)
    body = link('Carapace',root)
    head = link('Mask',body)
    jaw = link('Jaw',head)
    star = link('Star',body)
    eyes, rings, legs = [], [], []
    red = wash('Carmine','ed463f','b7121c','500718')
    fold = wash('Fold','b12221','82101a','4d0712')
    horn = wash('Horn','c8966f','834b36','411820')
    ivory = wash('Dentine','fffde9','f2e5d3','a76d59')
    white = wash('Sclera','fffffc','fff8ee','b98779')
    black = wash('Ink','1c1217','09050c','100511')
    maw = wash('Gullet','551012','360708','20030b')
    steel = silver()
    edge = wash('Bevel','fffef1','a4a9b9','464559')
    orange = wash('Amber','fc8626','b23602','531103')
    gold = wash('Pincers','ffa744','c05716','762205')
    features()
    for s in [-1,1]:
        for i in [-1,0,1]:
            blade(s,i)
    tail()
    bpy.app.handlers.render_pre.append(register)
    return root


# The tail doubles back tight in the crouch, then telescopes past the brow.
COIL = [(-4,0,0),(-6.4,0,.6),(-8,0,2),(-8.9,0,3.9),(-8.7,.2,5.43),
        (-8,.4,6.78),(-7,.5,7.54),(-5.8,.7,7.97),(-4.53,.8,8.11)]
REAR = [(-4,0,-.5),(-6.5,0,1),(-8.25,0,3.17),(-8.62,0,5.83),(-8.15,.3,8.1),
        (-7.51,.73,9.88),(-6.45,1,11.22),(-4.95,1.4,12),(-3.27,1.7,12.16)]
HIT = [(-4,0,.5),(-6.35,0,2.82),(-5.85,0,5.4),(-3.75,0,7.33),(-.5,0,7.85),
       (2.63,0,7.58),(5.7,0,7.04),(8.57,0,6.33),(11.5,0,5.53)]
DOWN = [(-4,0,.5),(-6,0,2.6),(-5,0,4.86),(-2.66,.3,6.36),(.49,1,6.86),
        (3.62,1.12,6.63),(6.65,1.32,5.8),(9.54,.66,5.0),(13.0,.28,4.3)]


def pose(row_name,phase):
    t = phase*tau
    dx = dy = roll = yaw = gape = blink = spread = 0
    height, pitch, stretch = 8.72, 5, 1
    path = list(map(Vector,REST))
    if row_name == 'attack':
        frame = round(phase*5)
        dx,height,pitch,gape,stretch,spread,path = [
            (-.55,6.05,1,.05,.84,.23,COIL),
            (-.9,9.04,23,1,1.1,-.28,REAR),
            (1.5,7.91,-4,.17,.93,-.12,HIT),
            (1.57,7.1,-5,.08,.89,-.36,DOWN),
            (.38,8.12,3,.1,.97,.3,REST)][frame]
        path = list(map(Vector,path))
    elif row_name == 'walk':
        height += .55*cos(2*t)-.32
        dy = .55*sin(t)
        dx = .26*cos(2*t)
        pitch += 4*cos(t)
        roll = 4*sin(t)
        yaw = 4*cos(t)
        for i,p in enumerate(path):
            p.y += (i/8)**2*1.73*sin(t-i*.16)
            p.z += i*.082*cos(t-i*.18)
    else:
        height += .4*sin(t)
        stretch += .045*sin(t)
        roll = 2.5*sin(t)
        dy = .26*sin(t)
        yaw = 7*max(0,-sin(t))
        blink = max(0,1-abs(phase-.375)*8)
        for i,p in enumerate(path):
            p.y += (i/8)**2*1.65*sin(t)
            p.x += (i/8)**2*.87*(1-cos(t))
            p.z += i*.089*sin(t)
    body.location = (dx,dy,height)
    head.rotation_euler = (radians(roll), -radians(pitch), radians(yaw))
    head.scale = (1.082,1.02-.02*stretch,stretch)
    jaw.rotation_euler.y = .48*gape
    jaw.location = (1.52*gape,0,-.21*gape)
    for eye in eyes:
        eye.scale.z = 1-.97*blink
    global spine, striking
    spine = path
    striking = row_name == "attack" and frame in (2,3)
    body.location.z -= 1.24 if not striking else 1.04

    # Pin tips to the ground through squash and pitch. The two tripods alternate.
    turn = head.rotation_euler.to_matrix() @ Matrix.Diagonal(head.scale)
    # Keep the gait independent of heading when rendering several views per pose.
    global posed_legs
    posed_legs = {}
    for obj,s,i,base in legs:
        travel, lift = 0,0
        if row_name == 'walk':
            step = t + (pi if (s>0) != (i==0) else 0) + i*.25
            travel = -1.56*cos(step)
            lift = 2.16*max(0,sin(step))
        if i == 1 and striking:
            travel, lift = 4.18, .32
        tip = Vector((travel-dx+spread*i,s*spread-dy,9.25-body.location.z+lift))
        for k,(v,co) in enumerate(zip(obj.data.vertices,base)):
            w = (0,.04,.19,.43,.7,.91,1)[k//12]
            v.co = (turn @ co).lerp(co+tip,w)
            if i == 1:
                v.co.y += s*(0,.72,1.32,1.27,.83,.36,0)[k//12]
                v.co.z -= (0,.32,.51,.43,.23,.08,0)[k//12]
                if striking:
                    v.co.z -= (0,.59,.78,.69,.36,.12,0)[k//12]
        obj.data.update()
        posed_legs[obj] = [v.co.copy() for v in obj.data.vertices]
